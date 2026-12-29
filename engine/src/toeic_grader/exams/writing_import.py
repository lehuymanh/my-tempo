"""Add a TOEIC Writing test from a Word file, a PDF, pictures of the paper, or a test video.

The uploaded files are read into "blocks" (text and pictures in reading order) and kept under
`<pack>/sources/` with `sources.json`. A first draft of writing.json is guessed from that text: the
"word / word" lines of Questions 1-5, the "From: / To: / Subject:" headers of the e-mails and the
question left at the end. Claude (MCP get_writing_sources / save_writing_exam) or the learner on
the edit screen completes it; until it validates, the test is listed as "Đề lỗi".
"""

from __future__ import annotations

import io
import json
import posixpath
import re
import shutil
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

import numpy as np

from toeic_grader.exams.common import ExamError, ValidationReport, safe_child, write_json_atomic
from toeic_grader.exams.importer import safe_slug, too_long_message, unique_folder
from toeic_grader.exams.writing import WRITING_NAME, validate_writing

MAX_FILE_BYTES = 25 * 1024 * 1024
MAX_FILES = 30
MAX_UNZIPPED = 150 * 1024 * 1024  # a .docx is a zip: refuse zip bombs
MAX_PDF_PAGES = 40
SOURCES = "sources"
SOURCES_NAME = "sources.json"

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
_R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
_V = "{urn:schemas-microsoft-com:vml}"
_PR = "{http://schemas.openxmlformats.org/package/2006/relationships}"
_CONTAINERS = {_W + "tbl", _W + "tr", _W + "tc", _W + "sdt", _W + "sdtContent", _W + "body"}


def image_ext(data: bytes) -> str | None:
    """File type of a picture from its first bytes (never from a client-supplied name)."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def _xml(data: bytes) -> ET.Element:
    if b"<!DOCTYPE" in data:  # no entity tricks in an Office file
        raise ExamError("File Word có cấu trúc lạ, không đọc được")
    try:
        return ET.fromstring(data)
    except ET.ParseError as exc:
        raise ExamError("File Word hỏng, không đọc được") from exc


def _paragraphs(node: ET.Element) -> Any:
    """Body paragraphs in reading order, tables included, each once."""
    for child in node:
        if child.tag == _W + "p":
            yield child
        elif child.tag in _CONTAINERS:
            yield from _paragraphs(child)


def docx_blocks(data: bytes) -> list[dict[str, Any]]:
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise ExamError("File Word hỏng hoặc không phải .docx") from exc
    with archive:
        if sum(i.file_size for i in archive.infolist()) > MAX_UNZIPPED:
            raise ExamError("File Word quá lớn khi giải nén")
        try:
            document = _xml(archive.read("word/document.xml"))
        except KeyError as exc:
            raise ExamError("Không phải file .docx (thiếu word/document.xml)") from exc
        rels: dict[str, str] = {}
        if "word/_rels/document.xml.rels" in archive.namelist():
            rel_xml = _xml(archive.read("word/_rels/document.xml.rels"))
            for rel in rel_xml.iter(_PR + "Relationship"):
                if rel.get("TargetMode") != "External" and rel.get("Id"):
                    rels[rel.get("Id", "")] = posixpath.normpath(
                        posixpath.join("word", rel.get("Target", ""))
                    )
        names = set(archive.namelist())
        blocks: list[dict[str, Any]] = []
        lines: list[str] = []

        def flush() -> None:
            text = "\n".join(lines).strip()
            if text:
                blocks.append({"text": text})
            lines.clear()

        body = document.find(_W + "body")
        for p in _paragraphs(body if body is not None else document):
            parts: list[str] = []
            pictures: list[str] = []
            for node in p.iter():
                if node.tag == _W + "t":
                    parts.append(node.text or "")
                elif node.tag == _W + "tab":
                    parts.append("\t")
                elif node.tag in (_W + "br", _W + "cr"):
                    parts.append("\n")
                elif node.tag == _A + "blip":
                    pictures.append(node.get(_R + "embed", ""))
                elif node.tag == _V + "imagedata":
                    pictures.append(node.get(_R + "id", ""))
            lines.append("".join(parts))
            for rid in pictures:
                target = rels.get(rid)
                if target not in names:
                    continue
                picture = archive.read(target)  # type: ignore[arg-type]
                ext = image_ext(picture)
                if ext:  # EMF/WMF drawings are skipped
                    flush()
                    blocks.append({"image": picture, "ext": ext})
        flush()
    return blocks


def pdf_blocks(data: bytes) -> list[dict[str, Any]]:
    """Text of each page (pypdf, BSD-3) and the JPEG/PNG pictures embedded in it."""
    from pypdf import PdfReader
    from pypdf.errors import PyPdfError

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted and not reader.decrypt(""):
            raise ExamError("File PDF có mật khẩu, không đọc được")
        blocks: list[dict[str, Any]] = []
        for page in reader.pages[:MAX_PDF_PAGES]:
            text = (page.extract_text() or "").strip()
            if text:
                blocks.append({"text": text})
            for picture in _page_images(page):
                blocks.append(picture)
    except (PyPdfError, ValueError, KeyError, TypeError) as exc:
        raise ExamError("File PDF hỏng, không đọc được") from exc
    return blocks


MAX_PDF_PIXELS = 40_000_000


def _channels(color_space: Any) -> int | None:
    cs = color_space.get_object() if hasattr(color_space, "get_object") else color_space
    if cs == "/DeviceRGB":
        return 3
    if cs == "/DeviceGray":
        return 1
    if isinstance(cs, list) and cs and cs[0] == "/ICCBased":
        n = cs[1].get_object().get("/N")
        return int(n) if n in (1, 3) else None
    return None


def _page_images(page: Any) -> list[dict[str, Any]]:
    """JPEG pictures as they are, 8-bit RGB/grey Flate pictures re-encoded as PNG. pypdf's own
    `page.images` needs Pillow, which the app does not ship.
    shortcut: other picture kinds (indexed colours, CMYK, JPEG 2000, pictures inside form
    XObjects) are skipped; the learner can still add a photo of the page."""
    from toeic_grader.exams.split_exam import encode_png

    resources = page.get("/Resources")
    resources = resources.get_object() if resources is not None else {}
    xobjects = resources.get("/XObject")
    xobjects = xobjects.get_object() if xobjects is not None else {}
    out = []
    for ref in xobjects.values():
        x = ref.get_object()
        if x.get("/Subtype") != "/Image":
            continue
        filters = x.get("/Filter")
        filters = filters.get_object() if hasattr(filters, "get_object") else filters
        last = filters[-1] if isinstance(filters, list) and filters else filters
        if last == "/DCTDecode":
            data = x.get_data()  # pypdf hands DCT streams over undecoded: a JPEG file
            if image_ext(data) == "jpg":
                out.append({"image": data, "ext": "jpg"})
            continue
        w, h = int(x.get("/Width", 0)), int(x.get("/Height", 0))
        channels = _channels(x.get("/ColorSpace"))
        if last != "/FlateDecode" or x.get("/BitsPerComponent") != 8 or not channels:
            continue
        if not 0 < w * h <= MAX_PDF_PIXELS:
            continue
        data = x.get_data()
        if len(data) < w * h * channels:
            continue
        px = np.frombuffer(data[: w * h * channels], np.uint8).reshape(h, w, channels)
        if channels == 1:
            px = np.repeat(px, 3, axis=2)
        out.append({"image": encode_png(np.ascontiguousarray(px)), "ext": "png"})
    return out


IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".gif", ".webp"}


def read_blocks(name: str, data: bytes) -> list[dict[str, Any]]:
    if len(data) > MAX_FILE_BYTES:
        raise ExamError(f"{name}: file quá lớn (tối đa 25 MB)")
    suffix = Path(name).suffix.lower()
    try:  # each message names the file: several files go in one import
        if suffix == ".docx":
            return docx_blocks(data)
        if suffix == ".pdf":
            return pdf_blocks(data)
    except ExamError as exc:
        raise ExamError(f"{name}: {exc}", exc.report) from exc
    ext = image_ext(data)
    if ext:
        return [{"image": data, "ext": ext}]
    if suffix in IMAGE_SUFFIXES:  # a picture by its name, not by its bytes
        raise ExamError(f"{name}: ảnh hỏng hoặc không đọc được (cần ảnh PNG, JPG, GIF hoặc WebP)")
    raise ExamError(f"{name}: chỉ nhận file Word (.docx), PDF hoặc ảnh PNG, JPG, GIF, WebP")


# --- first draft ----------------------------------------------------------------------------

_WORDS = re.compile(
    r"^\s*(?:(?:question\s*)?[1-5]\s*[.):-]\s*)?"
    r"([a-z][a-z'’ -]{0,40}?)\s*/\s*([a-z][a-z'’ -]{0,40}?)\s*$",
    re.IGNORECASE,
)
_HEADER = re.compile(r"^\s*(from|to|subject|sent|date)\s*:\s*(.*)$", re.IGNORECASE)
_DIRECTIONS = re.compile(r"^\s*directions?\s*:\s*(.*)$", re.IGNORECASE)
_QUESTION_MARK = re.compile(r"^\s*questions?\s+\d", re.IGNORECASE)


def _lines(blocks: list[dict[str, Any]]) -> list[str]:
    texts = [b["text"] for b in blocks if "text" in b]
    return [ln.strip() for t in texts for ln in t.splitlines() if ln.strip()]


def guess_items(blocks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Eight items filled as far as the text allows; unknown fields stay empty."""
    lines = _lines(blocks)
    found = [m for ln in lines if (m := _WORDS.match(ln))]
    words = [[m.group(1).strip(), m.group(2).strip()] for m in found][:5]
    pictures = [b["image"] for b in blocks if isinstance(b.get("image"), str)][:5]
    emails: list[dict[str, Any]] = []
    i = end = 0  # end: first line after the last e-mail, where the essay question is looked for
    while i < len(lines) and len(emails) < 2:
        head = _HEADER.match(lines[i])
        if not head or head.group(1).lower() != "from":
            i += 1
            continue
        email = {"subject": "", "sent": "", "body": ""}  # From/To are left out of the test screen
        keys, values = [], []
        while i < len(lines) and (head := _HEADER.match(lines[i])):
            keys.append("sent" if head.group(1).lower() == "date" else head.group(1).lower())
            values.append(head.group(2).strip())
            i += 1
        if not any(values):  # a Word table read column by column: all labels, then all values
            values = lines[i : i + len(keys)]
            i += len(keys)
        for key, value in zip(keys, values, strict=False):  # a short table leaves values missing
            if key in email:
                email[key] = value
        body: list[str] = []
        directions = ""
        while i < len(lines):
            if (d := _DIRECTIONS.match(lines[i])) or _QUESTION_MARK.match(lines[i]):
                if d:
                    directions = d.group(1).strip()
                    i += 1
                break
            if (h := _HEADER.match(lines[i])) and h.group(1).lower() == "from":
                break
            body.append(lines[i])
            i += 1
        email["body"] = "\n".join(body).strip()
        emails.append({"email": email, "directions": directions})
        end = i
    # The essay question: the longest remaining line that reads like one.
    rest = [
        ln
        for ln in lines[end if emails else i :]
        if not _DIRECTIONS.match(ln) and not _QUESTION_MARK.match(ln) and len(ln.split()) >= 6
    ]
    question = max(rest, key=lambda ln: ("?" in ln, len(ln)), default="")
    items: list[dict[str, Any]] = [
        {
            "q": q,
            "task": "write_sentence",
            "image": pictures[q - 1] if q <= len(pictures) else "",
            "words": words[q - 1] if q <= len(words) else ["", ""],
        }
        for q in range(1, 6)
    ]
    for q in (6, 7):
        found = (
            emails[q - 6]
            if q - 6 < len(emails)
            else {
                "email": {"subject": "", "sent": "", "body": ""},
                "directions": "",
            }
        )
        items.append({"q": q, "task": "respond_email", **found})
    items.append({"q": 8, "task": "opinion_essay", "question": question})
    return items


# --- packs ----------------------------------------------------------------------------------


def import_files(
    exams_dir: Path, files: list[tuple[str, bytes]], title: str | None = None
) -> tuple[str, ValidationReport]:
    """Make a Writing pack from the files. Returns (folder name, validation of the draft)."""
    if not files:
        raise ExamError("Chưa chọn file nào")
    if len(files) > MAX_FILES:
        raise ExamError(f"Tối đa {MAX_FILES} file mỗi lần")
    blocks = [b for name, data in files for b in read_blocks(name, data)]
    if not blocks:
        raise ExamError("Không đọc được chữ hay ảnh nào trong file")
    names = [Path(name.replace("\\", "/")).name for name, _ in files]
    return _create_draft(exams_dir, blocks, (title or "").strip() or Path(names[0]).stem, names)


def import_video(
    exams_dir: Path, video: Path, title: str, source: str, max_minutes: float = 60.0
) -> tuple[str, ValidationReport]:
    """Make a Writing draft from a test video: one picture per screen. Nothing is guessed:
    the first screens are directions, so Claude or the learner picks the question screens."""
    frames = video_frames(video, max_minutes)
    if not frames:
        raise ExamError("Không lấy được khung hình nào từ video")
    blocks = [{"image": png, "ext": "png", "at_s": t} for t, png in frames]
    return _create_draft(exams_dir, blocks, title, [source], guess=False)


def _create_draft(
    exams_dir: Path,
    blocks: list[dict[str, Any]],
    title: str,
    names: list[str],
    *,
    guess: bool = True,
) -> tuple[str, ValidationReport]:
    title = (title or "").strip()[:120] or "Đề Writing"
    slug = safe_slug(title)
    folder = unique_folder(exams_dir, "writing" if slug == "video" else slug)
    (folder / SOURCES).mkdir()
    stored: list[dict[str, Any]] = []
    for b in blocks:
        if "image" in b:
            name = f"{SOURCES}/img-{sum('image' in s for s in stored) + 1:02d}.{b['ext']}"
            (folder / name).write_bytes(b["image"])
            stored.append({"image": name, **({"at_s": b["at_s"]} if "at_s" in b else {})})
        else:
            stored.append({"text": b["text"]})
    write_json_atomic(folder / SOURCES / SOURCES_NAME, {"files": names, "blocks": stored})
    pack = {
        "test_id": folder.name[:64],
        "title": title,
        "source": ", ".join(names),
        "items": guess_items(stored if guess else []),
    }
    write_json_atomic(folder / WRITING_NAME, pack)
    return folder.name, validate_writing(folder)[0]


# --- video ----------------------------------------------------------------------------------

FRAME_STEP_S = 2.0
FRAME_WIDTH = 1280
MAX_VIDEO_FRAMES = 30
SCREEN_CHANGE = 8.0  # mean grey difference (0-255) of 64x36 thumbnails that makes a new screen


def video_frames(video: Path, max_minutes: float = 60.0) -> list[tuple[float, bytes]]:
    """(time, PNG) of each distinct screen. Samples every FRAME_STEP_S by seeking and decoding
    only the keyframe there (fast with any codec); a ticking countdown barely changes a screen.
    shortcut: a screen shown for less than the video's keyframe interval can be missed; a very
    busy video is thinned evenly to MAX_VIDEO_FRAMES. Upgrade to full decoding if that bites."""
    import av  # bundled with faster-whisper (FFmpeg; see LICENSES.md)

    picked: list[tuple[float, bytes]] = []
    try:
        with av.open(str(video)) as container:
            if not container.streams.video:
                raise ExamError("Video không có hình")
            if not container.duration:
                raise ExamError("Không đọc được độ dài video")
            duration = container.duration / av.time_base
            if duration > max_minutes * 60:
                raise ExamError(too_long_message(duration, max_minutes, note=""))
            stream = container.streams.video[0]
            last_pts, last_thumb = None, None
            screens: list[tuple[float, Any]] = []
            t = 0.0
            while t < duration:
                container.seek(int(t / stream.time_base), stream=stream, backward=True)
                frame = next(container.decode(stream), None)
                t += FRAME_STEP_S
                if frame is None or frame.pts == last_pts:
                    continue
                last_pts = frame.pts
                thumb = frame.reformat(width=64, height=36, format="gray").to_ndarray()
                thumb = thumb.astype(np.float32)
                if last_thumb is not None and np.abs(thumb - last_thumb).mean() < SCREEN_CHANGE:
                    continue
                last_thumb = thumb
                if frame.width > FRAME_WIDTH:
                    height = max(2, round(frame.height * FRAME_WIDTH / frame.width / 2) * 2)
                    frame = frame.reformat(width=FRAME_WIDTH, height=height)
                at_s = round(float(frame.time or 0.0), 1)
                screens.append((at_s, frame.to_ndarray(format="rgb24")))
                if len(screens) > MAX_VIDEO_FRAMES * 4:  # keep memory bounded on a busy video
                    screens = screens[::2]
    except av.error.FFmpegError as exc:
        raise ExamError("Video hỏng, không đọc được hình") from exc
    from toeic_grader.exams.split_exam import encode_png

    if len(screens) > MAX_VIDEO_FRAMES:
        step = len(screens) / MAX_VIDEO_FRAMES
        screens = [screens[int(i * step)] for i in range(MAX_VIDEO_FRAMES)]
    for at_s, rgb in screens:
        picked.append((at_s, encode_png(np.ascontiguousarray(rgb))))
    return picked


def sources(folder: Path) -> dict[str, Any]:
    path = folder / SOURCES / SOURCES_NAME
    if not path.is_file():
        return {"files": [], "blocks": []}
    data: dict[str, Any] = json.loads(path.read_text("utf-8"))
    return data


def raw_pack(folder: Path) -> dict[str, Any]:
    """writing.json as saved, valid or not (the edit screen shows a draft as it is)."""
    try:
        data = json.loads((folder / WRITING_NAME).read_text("utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ExamError("File writing.json đang lỗi, không mở được") from exc
    if not isinstance(data, dict):
        raise ExamError("File writing.json đang lỗi, không mở được")
    return data


def save_pack(folder: Path, data: Any) -> ValidationReport:
    """Store an edited pack (even an incomplete one) and return its validation."""
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        raise ExamError("Dữ liệu đề không hợp lệ")
    old = raw_pack(folder)
    data = {**data, "test_id": old.get("test_id") or folder.name[:64]}
    write_json_atomic(folder / WRITING_NAME, data)
    return validate_writing(folder)[0]


def _shipped_sample(name: str) -> Any | None:
    """The bundled sample folder called `name` (a Writing pack), or None."""
    from importlib import resources

    root = resources.files("toeic_grader") / "sample_exams" / name
    try:
        return root if root.is_dir() and (root / WRITING_NAME).is_file() else None
    except (OSError, FileNotFoundError):
        return None


def restore_sample(folder: Path) -> bool:
    """Put the shipped files back in a built-in Writing sample that was changed or lost files.

    The questions and pictures must equal the shipped ones; the title may differ (renaming is
    allowed) unless it is empty. Nothing else in the folder is touched, and the learner's attempts
    live in the database, so they stay. A pack that still passes validation but differs from the
    shipped one (edited in 2.9.0) is first copied to "(bản sao)" so the edit is not lost. Returns
    True when something was restored.
    """
    shipped = _shipped_sample(folder.name)
    if shipped is None:
        return False
    original = json.loads((shipped / WRITING_NAME).read_text("utf-8"))
    try:
        current = raw_pack(folder)
    except ExamError:
        current = None
    pictures = [e.name for e in shipped.iterdir() if e.is_file() and e.name != WRITING_NAME]
    stale = [
        name
        for name in pictures
        if not (folder / name).is_file()
        or (folder / name).read_bytes() != (shipped / name).read_bytes()
    ]
    same_pack = current is not None and {**current, "title": ""} == {**original, "title": ""}
    title_ok = current is not None and str(current.get("title") or "").strip() != ""
    if same_pack and title_ok and not stale:
        return False
    # Still valid but different from the shipped pack (2.9.0 allowed edits): keep the edit in a copy
    if current is not None and not same_pack and validate_writing(folder)[0].ok:
        try:
            copy_pack(folder.parent, folder)
        except (OSError, ValueError, ExamError) as exc:
            # No copy, no overwrite: the learner's edit would be lost without a word.
            raise OSError("không sao lưu được bản đã sửa, chưa khôi phục") from exc
    folder.mkdir(parents=True, exist_ok=True)
    for name in stale:
        (folder / name).write_bytes((shipped / name).read_bytes())
    title = str(current.get("title") or "").strip() if current else ""
    write_json_atomic(folder / WRITING_NAME, {**original, "title": title or original["title"]})
    return True


def copy_pack(exams_dir: Path, folder: Path) -> str:
    """A copy of a Writing pack the learner can edit. Returns the new folder name."""
    old = raw_pack(folder)
    base = re.sub(r"(?:\s*\(bản sao\))+\s*$", "", str(old.get("title") or "")).strip()
    title = f"{(base or 'Đề Writing')[:100]} (bản sao)"
    slug = safe_slug(title)
    target = unique_folder(exams_dir, "writing" if slug == "video" else slug)
    try:
        for e in folder.iterdir():
            if e.is_file() and e.name != WRITING_NAME:
                (target / e.name).write_bytes(e.read_bytes())
            elif e.is_dir() and e.name == SOURCES:
                shutil.copytree(e, target / e.name)
        write_json_atomic(
            target / WRITING_NAME, {**old, "test_id": target.name[:64], "title": title}
        )
    except BaseException:
        shutil.rmtree(target, ignore_errors=True)
        raise
    return target.name


def save_picture(folder: Path, q: int, data: bytes) -> str:
    """The cropped picture of question q (a PNG from the edit screen). Returns its file name."""
    if q not in range(1, 6):
        raise ExamError("Chỉ câu 1–5 có tranh")
    if len(data) > MAX_FILE_BYTES or image_ext(data) != "png":
        raise ExamError("Ảnh phải là PNG và nhỏ hơn 25 MB")
    name = f"q{q}.png"
    (folder / name).write_bytes(data)
    return name


def crop_picture(folder: Path, q: int, source: str, box: list[float]) -> str:
    """Cut question q's picture out of a source page; `box` is [left, top, right, bottom] as
    fractions of the width and height (what Claude gives after looking at the page)."""
    from toeic_grader.exams.split_exam import encode_png

    path = safe_child(folder, source)
    if path is None or not path.is_file():
        raise ExamError(f"Không có ảnh {source} trong đề")
    if len(box) != 4 or not 0 <= box[0] < box[2] <= 1 or not 0 <= box[1] < box[3] <= 1:
        raise ExamError("crop phải là [trái, trên, phải, dưới], mỗi số từ 0 đến 1")
    rgb = read_rgb(path)
    h, w, _ = rgb.shape
    part = rgb[
        int(box[1] * h) : max(int(box[3] * h), int(box[1] * h) + 1),
        int(box[0] * w) : max(int(box[2] * w), int(box[0] * w) + 1),
    ]
    return save_picture(folder, q, encode_png(np.ascontiguousarray(part)))


def read_rgb(path: Path) -> np.ndarray:
    """Decode a picture file to RGB with PyAV (already bundled; no Pillow)."""
    import av

    try:
        with av.open(str(path)) as container:
            frame = next(container.decode(video=0))
            return np.asarray(frame.to_ndarray(format="rgb24"))
    except (av.error.FFmpegError, StopIteration, OSError) as exc:
        raise ExamError(f"Không đọc được ảnh {path.name}") from exc
