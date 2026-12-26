"""E2E Playwright trên Nhịp (#/sw): thư viện đề, thêm video/Writing, sửa/đổi tên/xoá/khôi phục."""

from __future__ import annotations

import http.cookiejar
import io
import json
import shutil
import socket
import subprocess
import time
import urllib.error
import urllib.request
import zipfile
from collections.abc import Iterator
from importlib import resources
from pathlib import Path

import pytest

import video_gen

pytestmark = pytest.mark.e2e

REPO_ROOT = Path(__file__).resolve().parents[3]
W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"

WRITING_PARAGRAPHS = [
    "TOEIC Writing E2E Test",
    "Questions 1-5: Write a sentence based on a picture",
    "1. woman / bicycle",
    "2. book / while",
    "3. cars / parked",
    "4. menu / look at",
    "5. because / tired",
    "Question 6",
    "Directions: Read the e-mail below.",
    "From: Dana Wu",
    "To: All members",
    "Subject: Library volunteers",
    "Sent: June 4, 10:12 A.M.",
    "We need volunteers for the summer reading program.",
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
    "Do you agree or disagree that students should work part-time while studying?",
]


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _make_sample_writing_docx(dest: Path) -> Path:
    """Tạo tệp .docx Writing tối thiểu dùng ảnh mẫu q1_bench.png."""
    sample_png = (
        Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001")) / "q1_bench.png"
    ).read_bytes()
    items: list[str | bytes] = [
        *WRITING_PARAGRAPHS[:7],
        *([sample_png] * 5),
        *WRITING_PARAGRAPHS[7:],
    ]
    body: list[str] = []
    rels: list[str] = []
    media: dict[str, bytes] = {}
    for i, item in enumerate(items):
        if isinstance(item, bytes):
            rid = f"rId{i}"
            media[f"word/media/image{i}.png"] = item
            rels.append(f'<Relationship Id="{rid}" Target="media/image{i}.png" Type="x"/>')
            body.append(
                "<w:p><w:r><w:drawing><a:blip "
                'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
                'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
                f'r:embed="{rid}"/></w:drawing></w:r></w:p>'
            )
        else:
            body.append(f"<w:p><w:r><w:t>{item}</w:t></w:r></w:p>")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(
            "word/document.xml",
            f'<w:document xmlns:w="{W_NS}"><w:body>{"".join(body)}</w:body></w:document>',
        )
        zf.writestr(
            "word/_rels/document.xml.rels",
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + "".join(rels)
            + "</Relationships>",
        )
        for name, data in media.items():
            zf.writestr(name, data)
    dest.write_bytes(buf.getvalue())
    return dest


def _wait_sw_ready(base_url: str, proc: subprocess.Popen[bytes], timeout_s: float = 60.0) -> None:
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    deadline = time.monotonic() + timeout_s
    has_cookie = False
    last_state = ""

    while time.monotonic() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f"tools/server.mjs exited early with code {proc.returncode}")
        try:
            if not has_cookie:
                with opener.open(f"{base_url}/", timeout=5) as res:
                    res.read()
                has_cookie = any(c.name.startswith("nhip_token") for c in jar)
            if has_cookie:
                with opener.open(f"{base_url}/api/sw-status", timeout=5) as res:
                    payload = json.loads(res.read().decode("utf-8"))
                last_state = str(payload.get("state") or "")
                if last_state == "ready":
                    return
                if last_state in ("missing", "error"):
                    raise RuntimeError(f"SW engine failed to start: {payload}")
        except (urllib.error.URLError, OSError, json.JSONDecodeError):
            pass
        time.sleep(0.5)

    raise TimeoutError(
        f"SW engine did not reach ready within {timeout_s}s (last state: {last_state!r})"
    )


@pytest.fixture
def nhip_server(tmp_path: Path) -> Iterator[str]:
    node = shutil.which("node")
    if node is None:
        pytest.skip("node not found")
    port = _free_port()
    data_dir = tmp_path / "du-lieu"
    proc = subprocess.Popen(
        [node, "tools/server.mjs", "--data", str(data_dir), "--port", str(port)],
        cwd=str(REPO_ROOT),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    base_url = f"http://127.0.0.1:{port}"
    try:
        _wait_sw_ready(base_url, proc, timeout_s=60.0)
        yield base_url
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=5)


def test_sw_library_upload_edit_filter_rename_delete_restore(
    nhip_server: str, page, tmp_path: Path
) -> None:
    docx_path = _make_sample_writing_docx(tmp_path / "de-writing-mau.docx")

    # 1. Vào #/sw, chờ thư viện hiện; P6.1: thẻ đề video có ô dán link YouTube (người học tự dán),
    #    không có tuỳ chọn đọc dữ liệu đăng nhập trình duyệt
    page.goto(f"{nhip_server}/#/sw")
    page.locator("[data-sw-library]").wait_for(timeout=20000)
    page_text = page.locator("[data-sw-body]").inner_text().lower()
    assert "cookie" not in page_text
    assert page.locator("[data-sw-video-import] input[data-sw-yt-url]").count() == 1
    assert page.locator("[data-sw-writing-import] input[placeholder*='youtube' i]").count() == 0

    # 2. Tải lên video tự sinh -> thấy đề video mới, badge thiếu chỗ bắt đầu câu, hộp nhờ trợ lý AI
    page.set_input_files("[data-sw-video-file]", str(video_gen.webm_clip()))
    video_card = page.locator('[data-sw-exam-list] [data-exam-kind="video"]').first
    video_card.wait_for(timeout=30000)
    assert video_card.locator(".chip--warn").count() >= 1
    mark_help = video_card.locator("[data-sw-mark-help]")
    mark_help.wait_for(timeout=10000)
    mark_help.locator("summary").click()
    mark_text = mark_help.inner_text()
    assert "mark_video_exam" in mark_text

    # 3. Tải lên .docx Writing -> trang sửa Writing -> 8 tab, nguồn gốc, sửa tiêu đề, lưu -> về #/sw
    page.set_input_files("[data-sw-writing-file]", str(docx_path))
    page.click("[data-sw-writing-submit]")
    page.wait_for_url("**/#/sw/writing/*/edit", timeout=20000)
    page.locator("[data-we-tab]").first.wait_for(timeout=10000)
    assert page.locator("[data-we-tab]").count() == 8
    page.locator("[data-we-sources]").wait_for(timeout=10000)

    page.fill("[data-we-title]", "Đề Writing E2E 01")
    with page.expect_response(
        lambda r: "/api/sw/writing/draft" in r.url and r.request.method == "PUT" and r.ok,
        timeout=15000,
    ):
        page.click("[data-we-save]")

    page.locator('a[href="#/sw"]').first.click()
    page.locator("[data-sw-library]").wait_for(timeout=15000)

    # 4. Thấy cả 2 đề; kiểm tra lọc theo loại và tìm theo tên
    writing_cards = page.locator('[data-sw-exam-list] [data-exam-kind="writing"]')
    video_cards = page.locator('[data-sw-exam-list] [data-exam-kind="video"]')
    writing_cards.first.wait_for(timeout=15000)
    video_cards.first.wait_for(timeout=15000)

    page.click('[data-sw-kind="writing"]')
    assert writing_cards.count() >= 1
    assert video_cards.count() == 0

    page.click('[data-sw-kind="video"]')
    assert video_cards.count() >= 1
    assert writing_cards.count() == 0

    page.click('[data-sw-kind=""]')
    assert writing_cards.count() >= 1
    assert video_cards.count() >= 1

    page.fill("[data-sw-search]", "de writing e2e 01")
    assert writing_cards.count() == 1
    assert video_cards.count() == 0
    page.fill("[data-sw-search]", "")
    assert video_cards.count() >= 1

    # 5. Đổi tên đề Writing -> reload #/sw -> tên mới vẫn giữ
    writing_card = page.locator(
        '[data-sw-exam-list] [data-exam-kind="writing"]', has_text="Đề Writing E2E 01"
    ).first
    writing_exam_id = writing_card.get_attribute("data-exam-id")
    assert writing_exam_id
    target_card = page.locator(f'[data-sw-exam-list] [data-exam-id="{writing_exam_id}"]')

    target_card.locator("[data-menu-toggle]").click()  # Đổi tên nằm trong menu Khác của thẻ đề
    target_card.locator("[data-sw-rename]").click()
    target_card.locator("[data-sw-rename-input]").fill("Đề Writing Đã Đổi Tên")
    target_card.locator("[data-sw-rename-save]").click()
    target_card.get_by_text("Đề Writing Đã Đổi Tên").wait_for(timeout=15000)

    page.reload()
    page.locator("[data-sw-library]").wait_for(timeout=15000)
    target_card.get_by_text("Đề Writing Đã Đổi Tên").wait_for(timeout=15000)

    # 6. Xoá đề Writing (có hỏi lại) -> biến mất -> bấm khôi phục -> quay lại danh sách
    target_card.locator("[data-menu-toggle]").click()  # Xoá đề nằm trong menu Khác của thẻ đề
    target_card.locator("[data-sw-delete]").click()
    page.get_by_role("dialog").get_by_role("button", name="Xoá đề").click()  # hộp hỏi trước khi xoá
    trash = page.locator(
        "[data-sw-trash-details]"
    )  # thùng rác là một dòng gập sẵn: mở ra rồi mới thấy
    trash.wait_for(timeout=15000)
    if trash.get_attribute("open") is None:
        trash.locator("summary").click()
    page.locator("[data-sw-restore]").wait_for(timeout=15000)
    target_card.wait_for(state="detached", timeout=15000)
    assert target_card.count() == 0

    page.click("[data-sw-restore]")
    target_card.get_by_text("Đề Writing Đã Đổi Tên").wait_for(timeout=15000)

    # 7. Không có lỗi JS nào trong suốt phiên
    assert page.js_errors == []  # type: ignore[attr-defined]
