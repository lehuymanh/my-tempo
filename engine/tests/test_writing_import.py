"""Writing tests from Word files and pictures."""

from __future__ import annotations

import io
import json
import zipfile
from importlib import resources
from pathlib import Path

import pytest

from toeic_grader.exams.common import ExamError
from toeic_grader.exams.writing import load_writing
from toeic_grader.exams.writing_import import (
    crop_picture,
    docx_blocks,
    guess_items,
    import_files,
    import_video,
    read_rgb,
    save_pack,
    video_frames,
)

SAMPLE = Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001"))
PNG = (SAMPLE / "q1_bench.png").read_bytes()
W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"

TEXT = [
    "TOEIC Writing Practice Test",
    "Questions 1-5: Write a sentence based on a picture",
    "1. woman / bicycle",
    "2. book / while",
    "3) cars / parked",
    "4. menu / look at",
    "5. because / tired",
    "Question 6",
    "Directions: Read the e-mail below.",
    "From: Dana Wu",
    "To: All members",
    "Subject: Library volunteers",
    "Sent: June 4, 10:12 A.M.",
    "We need volunteers for the summer reading program.",
    "Please reply if you are interested.",
    "Directions: Respond to the e-mail as if you are a member. Ask TWO questions.",
    "Question 7",
    "From: Leo Hart",
    "To: Sales team",
    "Subject: New office",
    "Date: May 2",
    "We are moving next month.",
    "Directions: Reply and make THREE suggestions.",
    "Question 8",
    "Directions: Read the question below. You have 30 minutes.",
    "Do you agree or disagree that students should work part-time while studying? Give reasons.",
]


def make_docx(paragraphs: list[str | bytes], extra: dict[str, bytes] | None = None) -> bytes:
    """A minimal .docx: text paragraphs and, for bytes items, an inline picture."""
    body, rels, media = [], [], {}
    for i, p in enumerate(paragraphs):
        if isinstance(p, bytes):
            rid = f"rId{i}"
            media[f"word/media/image{i}.png"] = p
            rels.append(f'<Relationship Id="{rid}" Target="media/image{i}.png" Type="x"/>')
            body.append(
                "<w:p><w:r><w:drawing><a:blip "
                'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
                'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
                f'r:embed="{rid}"/></w:drawing></w:r></w:p>'
            )
        else:
            body.append(f"<w:p><w:r><w:t>{p}</w:t></w:r></w:p>")
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        if "word/document.xml" not in (extra or {}):
            doc = f'<w:document xmlns:w="{W}"><w:body>{"".join(body)}</w:body></w:document>'
            z.writestr("word/document.xml", doc)
        z.writestr(
            "word/_rels/document.xml.rels",
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + "".join(rels)
            + "</Relationships>",
        )
        for name, data in {**media, **(extra or {})}.items():
            z.writestr(name, data)
    return out.getvalue()


def test_docx_text_and_pictures_in_reading_order():
    blocks = docx_blocks(make_docx(["Intro", PNG, "1. woman / bicycle", "After"]))
    assert [list(b) for b in blocks] == [["text"], ["image", "ext"], ["text"]]
    assert blocks[0]["text"] == "Intro" and blocks[1]["ext"] == "png"
    assert blocks[2]["text"] == "1. woman / bicycle\nAfter"


def test_bad_files_are_refused():
    with pytest.raises(ExamError, match=r"không phải \.docx"):
        docx_blocks(b"not a zip")
    evil = make_docx(["x"], {"word/document.xml": b'<!DOCTYPE x [<!ENTITY a "a">]><x/>'})
    with pytest.raises(ExamError):
        docx_blocks(evil)
    with pytest.raises(ExamError, match="chỉ nhận"):
        import_files(Path("."), [("notes.txt", b"hello")])


def test_draft_is_guessed_from_the_text():
    items = guess_items([{"text": "\n".join(TEXT)}, {"image": "sources/img-01.png"}])
    assert [i["words"] for i in items[:5]] == [
        ["woman", "bicycle"],
        ["book", "while"],
        ["cars", "parked"],
        ["menu", "look at"],
        ["because", "tired"],
    ]
    assert items[0]["image"] == "sources/img-01.png" and items[1]["image"] == ""
    six, seven = items[5], items[6]
    assert six["email"] == {
        "subject": "Library volunteers",
        "sent": "June 4, 10:12 A.M.",
        "body": six["email"]["body"],
    }  # From/To are not kept
    body = six["email"]["body"]
    assert body.startswith("We need volunteers") and "Please reply" in body
    assert six["directions"].startswith("Respond to the e-mail")
    assert seven["email"]["sent"] == "May 2"
    assert seven["directions"] == "Reply and make THREE suggestions."
    assert items[7]["question"].startswith("Do you agree or disagree")


def test_email_header_from_a_word_table():
    """A table read column by column gives the four labels first, then the four values."""
    text = [
        "Câu 6.",
        "FROM:",
        "TO:",
        "SUBJECT:",
        "SENT:",
        "Piero Caggia",
        "artlesson@ikedasartstudio.com",
        "Art lesson",
        "August 17, 10:30 A.M.",
        "Hello,",
        "I saw your advertisement about art lessons.",
        "Directions: Respond to the e-mail as if you are the art instructor.",
    ]
    email = guess_items([{"text": "\n".join(text)}])[5]["email"]
    assert email == {
        "subject": "Art lesson",
        "sent": "August 17, 10:30 A.M.",
        "body": "Hello,\nI saw your advertisement about art lessons.",
    }


def test_import_then_complete_the_pack(tmp_path: Path):
    docx = make_docx([*TEXT[:7], PNG, PNG, *TEXT[7:]])
    name, report = import_files(tmp_path, [("De thi 1.docx", docx), ("p3.png", PNG)], "Đề thi số 1")
    folder = tmp_path / name
    assert name == "de-thi-so-1" and not report.ok  # Q3-5 have no picture yet
    sources = json.loads((folder / "sources" / "sources.json").read_text("utf-8"))
    assert sources["files"] == ["De thi 1.docx", "p3.png"]
    assert [b.get("image") for b in sources["blocks"] if "image" in b] == [
        "sources/img-01.png",
        "sources/img-02.png",
        "sources/img-03.png",
    ]
    data = json.loads((folder / "writing.json").read_text("utf-8"))
    for q in (3, 4, 5):
        box = [0.1, 0.2, 0.6, 0.9]
        data["items"][q - 1]["image"] = crop_picture(folder, q, "sources/img-03.png", box)
    assert save_pack(folder, data).ok
    pack = load_writing(folder)
    assert pack.title == "Đề thi số 1" and pack.item(3)["image"] == "q3.png"
    h, w, _ = read_rgb(folder / "q3.png").shape
    full_h, full_w, _ = read_rgb(SAMPLE / "q1_bench.png").shape
    assert (h, w) == (int(0.9 * full_h) - int(0.2 * full_h), int(0.6 * full_w) - int(0.1 * full_w))
    with pytest.raises(ExamError, match="crop"):
        crop_picture(folder, 3, "sources/img-03.png", [0.5, 0.5, 0.2, 0.9])
    with pytest.raises(ExamError, match="Không có ảnh"):
        crop_picture(folder, 3, "../outside.png", [0, 0, 1, 1])


def test_import_and_edit_through_the_api(tmp_path: Path):
    from fastapi.testclient import TestClient

    from helpers import fake_transcriber
    from toeic_grader.config import AppConfig, PathsConfig
    from toeic_grader.web.server import create_app

    base = "http://127.0.0.1:8765"
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    app = create_app(cfg, fake_transcriber())
    client = TestClient(app, base_url=base, headers={"Origin": base})
    docx = make_docx([*TEXT[:7], PNG, *TEXT[7:]])
    files = [
        ("files", ("de.docx", docx, "application/octet-stream")),
        ("files", ("trang2.png", PNG, "image/png")),
    ]
    res = client.post("/api/writing/import", files=files, data={"title": "Đề Word"})
    assert res.status_code == 200, res.text
    exam_id = res.json()["exam_id"]
    assert exam_id == "writing:de-word" and res.json()["ok"] is False

    row = next(e for e in client.get("/api/exams").json() if e["id"] == exam_id)
    assert row["kind"] == "writing" and row["ready"] is False

    draft = client.get("/api/writing/draft", params={"id": exam_id}).json()
    assert draft["data"]["items"][0]["words"] == ["woman", "bicycle"]
    assert [b["image"] for b in draft["sources"]["blocks"] if "image" in b] == [
        "sources/img-01.png",
        "sources/img-02.png",
    ]
    src = client.get("/api/writing/source", params={"id": exam_id, "name": "sources/img-02.png"})
    assert src.status_code == 200 and src.content == PNG
    other = client.get("/api/writing/source", params={"id": exam_id, "name": "writing.json"})
    assert other.status_code == 404

    for q in (2, 3, 4, 5):
        put = client.put(f"/api/writing/draft/picture?id={exam_id}&q={q}", content=PNG)
        assert put.json() == {"image": f"q{q}.png"}
        draft["data"]["items"][q - 1]["image"] = f"q{q}.png"
    picture = f"/api/writing/draft/picture?id={exam_id}"
    assert client.put(f"{picture}&q=6", content=PNG).status_code == 400
    assert client.put(f"{picture}&q=1", content=b"GIF89a..").status_code == 400

    saved = client.put(f"/api/writing/draft?id={exam_id}", json=draft["data"]).json()
    assert saved == {"ok": True, "errors": []}
    row = next(e for e in client.get("/api/exams").json() if e["id"] == exam_id)
    assert row["ready"] is True and row["title"] == "Đề Word"
    assert client.post("/api/writing/sessions", json={"exam_id": exam_id}).status_code == 200

    bad = client.post("/api/writing/import", files=[("files", ("x.txt", b"hi", "text/plain"))])
    assert bad.status_code == 400 and "chỉ nhận" in bad.json()["detail"]


def make_pdf(lines: list[str], rgb, jpeg: bytes) -> bytes:
    """One page: text lines, a Flate RGB picture and a JPEG picture (built with pypdf)."""
    from pypdf import PdfWriter
    from pypdf.generic import (
        DecodedStreamObject,
        DictionaryObject,
        NameObject,
        NumberObject,
    )

    def image(data: bytes, w: int, h: int, flate: bool):
        obj = DecodedStreamObject()
        obj.set_data(data)
        obj.update(
            {
                NameObject("/Type"): NameObject("/XObject"),
                NameObject("/Subtype"): NameObject("/Image"),
                NameObject("/Width"): NumberObject(w),
                NameObject("/Height"): NumberObject(h),
                NameObject("/ColorSpace"): NameObject("/DeviceRGB"),
                NameObject("/BitsPerComponent"): NumberObject(8),
            }
        )
        if not flate:
            obj[NameObject("/Filter")] = NameObject("/DCTDecode")
            return obj
        return obj.flate_encode()

    writer = PdfWriter()
    page = writer.add_blank_page(612, 792)
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        }
    )
    h, w, _ = rgb.shape
    page[NameObject("/Resources")] = DictionaryObject(
        {
            NameObject("/Font"): DictionaryObject({NameObject("/F1"): writer._add_object(font)}),
            NameObject("/XObject"): DictionaryObject(
                {
                    NameObject("/Im1"): writer._add_object(image(rgb.tobytes(), w, h, True)),
                    NameObject("/Im2"): writer._add_object(image(jpeg, 64, 40, False)),
                }
            ),
        }
    )
    esc = [ln.replace("(", r"\(").replace(")", r"\)") for ln in lines]  # PDF string literals
    text = "".join(f"1 0 0 1 72 {720 - 16 * i} Tm ({ln}) Tj\n" for i, ln in enumerate(esc))
    content = DecodedStreamObject()
    draw = "q 64 0 0 40 72 300 cm /Im1 Do Q\nq 64 0 0 40 200 300 cm /Im2 Do Q"
    content.set_data(f"BT /F1 11 Tf\n{text}ET\n{draw}".encode())
    page[NameObject("/Contents")] = writer._add_object(content)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def _jpeg(rgb) -> bytes:
    import av

    buf = io.BytesIO()
    with av.open(buf, "w", format="mjpeg") as c:
        st = c.add_stream("mjpeg")
        st.width, st.height, st.pix_fmt = rgb.shape[1], rgb.shape[0], "yuvj420p"
        frame = av.VideoFrame.from_ndarray(rgb, format="rgb24").reformat(format="yuvj420p")
        for pk in st.encode(frame):
            c.mux(pk)
        for pk in st.encode():
            c.mux(pk)
    return buf.getvalue()


def test_pdf_text_and_pictures(tmp_path: Path):
    import numpy as np

    from toeic_grader.exams.writing_import import pdf_blocks

    rgb = np.zeros((40, 64, 3), np.uint8)
    rgb[:, :32] = (200, 30, 30)
    jpeg = _jpeg(rgb)
    blocks = pdf_blocks(make_pdf(TEXT[2:7], rgb, jpeg))
    assert "woman / bicycle" in blocks[0]["text"] and "because / tired" in blocks[0]["text"]
    pics = [b for b in blocks if "image" in b]
    assert [p["ext"] for p in pics] == ["png", "jpg"] and pics[1]["image"] == jpeg
    # The Flate picture comes back pixel for pixel.
    path = tmp_path / "x.png"
    path.write_bytes(pics[0]["image"])
    assert (read_rgb(path) == rgb).all()

    name, _ = import_files(tmp_path, [("de.pdf", make_pdf(TEXT[2:7], rgb, jpeg))])
    items = json.loads((tmp_path / name / "writing.json").read_text("utf-8"))["items"]
    assert items[0]["words"] == ["woman", "bicycle"] and items[0]["image"] == "sources/img-01.png"
    with pytest.raises(ExamError, match="PDF"):
        pdf_blocks(b"%PDF-1.4 broken")


def _screens_video(path: Path, colors: list[tuple[int, int, int]], seconds: int = 6) -> None:
    """A test-like video: each colour is one screen shown `seconds` long, with a small countdown
    box that changes every second (keyframe every second, like a web video)."""
    import av
    import numpy as np

    fps = 10
    with av.open(str(path), "w", format="webm") as out:
        vs = out.add_stream("libvpx-vp9", rate=fps)
        vs.width, vs.height, vs.pix_fmt = 320, 180, "yuv420p"
        vs.options = {"deadline": "realtime", "cpu-used": "8", "g": str(fps)}
        i = 0
        for color in colors:
            for _ in range(seconds * fps):
                img = np.zeros((180, 320, 3), np.uint8)
                img[:] = color
                img[4:20, 280:316] = (i // fps) * 37 % 256  # the ticking clock
                frame = av.VideoFrame.from_ndarray(img, format="rgb24")
                frame.pts = i
                i += 1
                for pkt in vs.encode(frame):
                    out.mux(pkt)
        for pkt in vs.encode(None):
            out.mux(pkt)


def test_video_one_picture_per_screen(tmp_path):
    video = tmp_path / "writing-test.webm"
    _screens_video(video, [(240, 240, 240), (30, 60, 200), (200, 40, 40)])
    frames = video_frames(video)
    assert [round(t) for t, _ in frames] == [0, 6, 12]
    assert all(png[1:4] == b"PNG" for _, png in frames)

    name, report = import_video(tmp_path, video, "Video đề Writing", "https://youtu.be/x")
    folder = tmp_path / name
    src = json.loads((folder / "sources" / "sources.json").read_text("utf-8"))
    assert src["files"] == ["https://youtu.be/x"]
    assert [b["at_s"] for b in src["blocks"]] == [0.0, 6.0, 12.0]
    assert all((folder / b["image"]).is_file() for b in src["blocks"])
    pack = json.loads((folder / "writing.json").read_text("utf-8"))
    assert all(not i.get("image") for i in pack["items"])  # the first screens are directions
    assert not report.ok
    with pytest.raises(ExamError, match="vượt giới hạn"):
        video_frames(video, max_minutes=0.1)


def test_essay_question_after_a_single_email_is_kept():
    text = [
        "1. dog / park",
        "From: Alice",
        "Subject: Meeting update",
        "Sent: Monday 9 AM",
        "Can we move the meeting to Tuesday?",
        "Directions: Ask one question and give one reason.",
        "Do you agree that remote work improves employee happiness and productivity?",
    ]
    items = guess_items([{"text": "\n".join(text)}])
    assert items[5]["email"]["subject"] == "Meeting update"
    assert items[7]["question"] == text[-1]
