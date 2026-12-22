#!/usr/bin/env python3
"""
Công cụ cục bộ trích xuất, nhận diện bố cục và Việt hoá trang sách
"4800 Visual TOEIC Words" (chỉ lưu trong tai-lieu/visual-toeic/, không vào git).

Chế độ:
  extract --pdf <path> --out <dir> [--force]
  detect  --out <dir> --pages 2-25 --debug-dir <dir>
  render  --out <dir> [--stage 1] [--with-meanings]
"""
from __future__ import annotations

import argparse
import io
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from pypdf import PdfReader

# ---------------------------------------------------------------------------
# Phông chữ tiếng Việt Unicode có sẵn trên Windows / macOS / Linux
# ---------------------------------------------------------------------------
FONT_CANDIDATES = {
    "bold": [
        r"C:\Windows\Fonts\segoeuib.ttf",
        r"C:\Windows\Fonts\arialbd.ttf",
        r"C:\Windows\Fonts\tahomabd.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ],
    "semibold": [
        r"C:\Windows\Fonts\seguisb.ttf",
        r"C:\Windows\Fonts\segoeuib.ttf",
        r"C:\Windows\Fonts\arialbd.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ],
    "regular": [
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\arial.ttf",
        r"C:\Windows\Fonts\tahoma.ttf",
        "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ],
    "italic": [
        r"C:\Windows\Fonts\segoeuii.ttf",
        r"C:\Windows\Fonts\ariali.ttf",
        "/System/Library/Fonts/Supplemental/Arial Italic.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf",
    ],
}

_FONT_CACHE: dict[tuple[str, int], ImageFont.FreeTypeFont] = {}


def load_font(weight: str, size: int) -> ImageFont.FreeTypeFont:
    size = max(9, int(round(size)))
    key = (weight, size)
    if key in _FONT_CACHE:
        return _FONT_CACHE[key]
    for path in FONT_CANDIDATES.get(weight, FONT_CANDIDATES["regular"]):
        if os.path.exists(path):
            f = ImageFont.truetype(path, size)
            _FONT_CACHE[key] = f
            return f
    f = ImageFont.load_default()
    _FONT_CACHE[key] = f
    return f


def parse_page_spec(spec: str, max_page: int) -> list[int]:
    pages: set[int] = set()
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            lo = max(1, int(a))
            hi = min(max_page, int(b))
            pages.update(range(lo, hi + 1))
        else:
            p = int(part)
            if 1 <= p <= max_page:
                pages.add(p)
    return sorted(pages)


# ---------------------------------------------------------------------------
# 1. EXTRACT: tách 281 ảnh trang gốc từ PDF sang WebP sắc nét
# ---------------------------------------------------------------------------
def cmd_extract(args: argparse.Namespace) -> None:
    pdf_path = Path(args.pdf)
    if not pdf_path.exists():
        raise SystemExit(f"Không tìm thấy tệp PDF: {pdf_path}")
    out_dir = Path(args.out)
    pages_dir = out_dir / "pages"
    pages_dir.mkdir(parents=True, exist_ok=True)

    reader = PdfReader(str(pdf_path))
    total = len(reader.pages)
    # Sách thứ hai (vd. Oxford Picture Dictionary) nằm chung thư mục: --pages chọn trang PDF, --page-offset dời số trang
    # trong catalog (trang = trang PDF + offset) để không trùng sách đầu; khi đó ghi gộp vào manifest đang có.
    offset = int(getattr(args, "page_offset", 0) or 0)
    only = set(parse_page_spec(args.pages, total)) if getattr(args, "pages", "") else None
    manifest_path = pages_dir / "manifest.json"
    partial = only is not None or offset != 0
    now_iso = datetime.now(timezone.utc).isoformat()
    if partial and manifest_path.exists():
        manifest: dict[str, Any] = json.loads(manifest_path.read_text(encoding="utf-8"))
        manifest.setdefault("pages", {})
        extra = [s for s in manifest.get("extraSources", []) if s.get("sourceName") != pdf_path.name]
        extra.append({"sourceName": pdf_path.name, "pdfPages": args.pages or f"1-{total}", "pageOffset": offset, "extractedAt": now_iso})
        manifest["extraSources"] = extra
    else:
        manifest = {
            "sourceName": pdf_path.name,
            "totalPages": total,
            "extractedAt": now_iso,
            "pages": {},
        }

    extracted = 0
    skipped = 0
    for idx, page in enumerate(reader.pages, start=1):
        if only is not None and idx not in only:
            continue
        pno = idx + offset
        out_file = pages_dir / f"p{pno:03d}.webp"
        if out_file.exists() and not args.force:
            with Image.open(out_file) as im:
                w, h = im.size
            manifest["pages"][str(pno)] = {"w": w, "h": h}
            skipped += 1
            continue

        images = list(page.images)
        if not images:
            continue
        # Chọn ảnh lớn nhất trên trang (mỗi trang sách là 1 ảnh scan toàn trang)
        best = max(images, key=lambda item: len(item.data))
        with Image.open(io.BytesIO(best.data)) as im:
            rgb = im.convert("RGB")
            w, h = rgb.size
            rgb.save(out_file, "WEBP", quality=84, method=4)
        manifest["pages"][str(pno)] = {"w": w, "h": h}
        extracted += 1

    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(
        json.dumps(
            {
                "ok": True,
                "totalPages": total,
                "extracted": extracted,
                "skipped": skipped,
                "pagesDir": str(pages_dir),
            },
            ensure_ascii=False,
        )
    )


# ---------------------------------------------------------------------------
# 2. DETECT: nhận diện chính xác hộp hồng (Unit, Pill), huy hiệu đỏ & ô từ
# ---------------------------------------------------------------------------
def connected_components_2d(mask: np.ndarray, min_pixels: int = 80) -> list[tuple[int, int, int, int, int]]:
    """Tìm các vùng liên thông (4-connected) bằng BFS nhanh trên ảnh đã thu nhỏ."""
    h, w = mask.shape
    visited = np.zeros((h, w), dtype=np.uint8)
    ys, xs = np.nonzero(mask)
    comps: list[tuple[int, int, int, int, int]] = []
    for y0, x0 in zip(ys.tolist(), xs.tolist()):
        if visited[y0, x0]:
            continue
        stack = [(y0, x0)]
        visited[y0, x0] = 1
        min_x = max_x = x0
        min_y = max_y = y0
        count = 0
        while stack:
            cy, cx = stack.pop()
            count += 1
            if cx < min_x:
                min_x = cx
            if cx > max_x:
                max_x = cx
            if cy < min_y:
                min_y = cy
            if cy > max_y:
                max_y = cy
            if cy > 0 and mask[cy - 1, cx] and not visited[cy - 1, cx]:
                visited[cy - 1, cx] = 1
                stack.append((cy - 1, cx))
            if cy + 1 < h and mask[cy + 1, cx] and not visited[cy + 1, cx]:
                visited[cy + 1, cx] = 1
                stack.append((cy + 1, cx))
            if cx > 0 and mask[cy, cx - 1] and not visited[cy, cx - 1]:
                visited[cy, cx - 1] = 1
                stack.append((cy, cx - 1))
            if cx + 1 < w and mask[cy, cx + 1] and not visited[cy, cx + 1]:
                visited[cy, cx + 1] = 1
                stack.append((cy, cx + 1))
        if count >= min_pixels:
            comps.append((min_x, min_y, max_x - min_x + 1, max_y - min_y + 1, count))
    return comps


def detect_page_boxes(im: Image.Image) -> dict[str, Any]:
    """Nhận diện toạ độ chuẩn (0..1) của băng tiêu đề Unit, thanh mục hồng, huy hiệu đỏ,
    và các thẻ từ bo góc trên 1 trang sách."""
    W, H = im.size
    # Thu nhỏ 2× để nhận diện vùng liên thông siêu nhanh (~40ms/trang)
    sw, sh = W // 2, H // 2
    arr = np.asarray(im.resize((sw, sh), Image.Resampling.BILINEAR), dtype=np.int16)
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]

    # Màu hồng/san hô đặc trưng của sách: R cao (>195), chênh lệch R-G > 55, R-B > 45
    pink_mask = (r > 185) & ((r - g) > 52) & ((r - b) > 40) & (g < 165)
    # Bỏ viền ngoài lề xoắn / cạnh giấy
    pink_mask[:, : int(sw * 0.04)] = False
    pink_mask[:, int(sw * 0.96) :] = False
    pink_mask[: int(sh * 0.005), :] = False
    pink_mask[int(sh * 0.94) :, :] = False

    comps = connected_components_2d(pink_mask, min_pixels=70)

    unit_banners: list[dict[str, Any]] = []
    pills: list[dict[str, Any]] = []
    badges: list[dict[str, Any]] = []
    stage_panels: list[dict[str, Any]] = []

    for x, y, bw, bh, area in comps:
        nx, ny, nw, nh = x / sw, y / sh, bw / sw, bh / sh
        fill = area / max(1, bw * bh)
        # Bảng mục lục Stage lớn (như p002)
        if nw > 0.25 and nh > 0.35 and fill > 0.65:
            stage_panels.append({"bbox": [round(nx, 4), round(ny, 4), round(nw, 4), round(nh, 4)]})
            continue
        # Thanh tiêu đề Unit đầu trang (001 시가지 ① ... 011 호텔)
        if ny < 0.06 and nw > 0.30 and 0.04 < nh < 0.11 and fill > 0.45:
            # Hình tròn số Unit nằm ở bên trái thanh hồng (~11% bề rộng trang tính từ nx)
            text_x = round(nx + 0.115, 4)
            text_w = round(max(0.15, nw - 0.135), 4)
            unit_banners.append(
                {
                    "bbox": [round(nx, 4), round(ny, 4), round(nw, 4), round(nh, 4)],
                    "textBbox": [text_x, round(ny + 0.008, 4), text_w, round(nh - 0.016, 4)],
                }
            )
            continue
        # Thanh mục hồng (● 전경, ● 차도, ● 열차에 타다...)
        if 0.14 <= nw <= 0.36 and 0.018 <= nh <= 0.042 and fill > 0.45:
            # Chấm tròn trắng ● ở mép trái ~0.032 bề rộng trang
            pills.append(
                {
                    "bbox": [round(nx, 4), round(ny, 4), round(nw, 4), round(nh, 4)],
                    "textBbox": [
                        round(nx + 0.030, 4),
                        round(ny + 0.002, 4),
                        round(max(0.08, nw - 0.042), 4),
                        round(nh - 0.004, 4),
                    ],
                }
            )
            continue
        # Huy hiệu đỏ (암기, 어법, 혼동주의, 유의어, 의미, 복수형, 어휘 강화)
        if 0.032 <= nw <= 0.145 and 0.011 <= nh <= 0.030 and fill > 0.40:
            badges.append({"bbox": [round(nx, 4), round(ny, 4), round(nw, 4), round(nh, 4)]})

    # Sắp xếp từ trên xuống dưới, trái sang phải
    unit_banners.sort(key=lambda d: (d["bbox"][1], d["bbox"][0]))
    pills.sort(key=lambda d: (d["bbox"][1], d["bbox"][0]))
    badges.sort(key=lambda d: (d["bbox"][1], d["bbox"][0]))

    # Kiểm tra dòng đếm tổng từ góc trên phải (여기까지의 표제어 수 N 개)
    top_right = arr[int(sh * 0.025) : int(sh * 0.060), int(sw * 0.65) : int(sw * 0.92)]
    tr_dark = (top_right[:, :, 0] < 160) & (top_right[:, :, 1] < 160)
    tr_red = (top_right[:, :, 0] > 180) & ((top_right[:, :, 0] - top_right[:, :, 1]) > 50)
    has_counter = bool(tr_dark.sum() > 80 and tr_red.sum() > 25)
    counter_box = [0.660, 0.028, 0.252, 0.030] if has_counter else None

    return {
        "width": W,
        "height": H,
        "stagePanels": stage_panels,
        "unitBanners": unit_banners,
        "pills": pills,
        "badges": badges,
        "counterBox": counter_box,
    }


def draw_debug_overlay(im: Image.Image, info: dict[str, Any], out_path: Path) -> None:
    """Vẽ ảnh tham chiếu có lưới toạ độ 0.1..0.9 và mã số U1, P1, B1 giúp soạn dữ liệu chuẩn xác."""
    vis = im.copy()
    W, H = vis.size
    draw = ImageDraw.Draw(vis)
    f_grid = load_font("semibold", 16)
    f_tag = load_font("bold", 18)

    # Lưới 5% nhạt và nhãn 10%
    for step in range(1, 20):
        frac = step / 20.0
        gx = int(W * frac)
        gy = int(H * frac)
        col = (180, 210, 240) if step % 2 == 0 else (225, 236, 248)
        draw.line([(gx, 0), (gx, H)], fill=col, width=1)
        draw.line([(0, gy), (W, gy)], fill=col, width=1)
        if step % 2 == 0:
            lbl = f"{frac:.1f}"
            draw.rectangle([gx + 2, 2, gx + 34, 22], fill=(255, 255, 255))
            draw.text((gx + 4, 2), lbl, fill=(30, 80, 160), font=f_grid)
            draw.rectangle([2, gy + 2, 34, gy + 22], fill=(255, 255, 255))
            draw.text((4, gy + 2), lbl, fill=(30, 80, 160), font=f_grid)

    def box_tag(bbox: list[float], label: str, color: tuple[int, int, int]) -> None:
        x, y, bw, bh = bbox
        x0, y0, x1, y1 = int(x * W), int(y * H), int((x + bw) * W), int((y + bh) * H)
        draw.rectangle([x0, y0, x1, y1], outline=color, width=3)
        tw = draw.textlength(label, font=f_tag)
        draw.rectangle([x0, max(0, y0 - 22), x0 + int(tw) + 10, max(22, y0)], fill=color)
        draw.text((x0 + 5, max(0, y0 - 22)), label, fill=(255, 255, 255), font=f_tag)

    for i, u in enumerate(info["unitBanners"], 1):
        box_tag(u["textBbox"], f"U{i}", (0, 128, 96))
    for i, p in enumerate(info["pills"], 1):
        box_tag(p["textBbox"], f"P{i}", (0, 102, 204))
    for i, b in enumerate(info["badges"], 1):
        box_tag(b["bbox"], f"B{i}", (180, 60, 0))
    if info["counterBox"]:
        box_tag(info["counterBox"], "CNT", (128, 0, 160))

    vis.thumbnail((960, 1360), Image.Resampling.LANCZOS)
    vis.save(out_path, "JPEG", quality=82)


def cmd_detect(args: argparse.Namespace) -> None:
    out_dir = Path(args.out)
    pages_dir = out_dir / "pages"
    manifest = json.loads((pages_dir / "manifest.json").read_text(encoding="utf-8"))
    total = int(manifest["totalPages"])
    pages = parse_page_spec(args.pages, total)

    debug_dir = Path(args.debug_dir) if args.debug_dir else None
    if debug_dir:
        debug_dir.mkdir(parents=True, exist_ok=True)

    result: dict[str, Any] = {}
    for pno in pages:
        pfile = pages_dir / f"p{pno:03d}.webp"
        if not pfile.exists():
            continue
        with Image.open(pfile) as im:
            rgb = im.convert("RGB")
            info = detect_page_boxes(rgb)
            result[str(pno)] = info
            if debug_dir:
                draw_debug_overlay(rgb, info, debug_dir / f"p{pno:03d}_grid.jpg")

    if args.json_out:
        Path(args.json_out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.json_out).write_text(
            json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8"
        )
    print(json.dumps({"ok": True, "pagesDetected": len(result), "pages": pages}, ensure_ascii=False))


# ---------------------------------------------------------------------------
# 3. RENDER: Việt hoá ảnh trang (giữ 100% tranh vẽ & Anh/IPA gốc) + cắt crops + catalog.js
# ---------------------------------------------------------------------------
def sample_bg_color(arr: np.ndarray, x0: int, y0: int, x1: int, y1: int, style: str) -> tuple[int, int, int]:
    """Lấy màu nền khớp pixel thực tế quanh/trong hộp để phủ chữ Hàn cực mịn."""
    H, W, _ = arr.shape
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(W, max(x0 + 2, x1)), min(H, max(y0 + 2, y1))
    patch = arr[y0:y1, x0:x1]
    if patch.size == 0:
        return (255, 255, 255)

    if style in ("unit", "pill", "badge", "toc"):
        # Lấy màu hồng/đỏ chủ đạo (bỏ chữ trắng/sáng bên trong)
        r = patch[:, :, 0].astype(np.int16)
        g = patch[:, :, 1].astype(np.int16)
        b = patch[:, :, 2].astype(np.int16)
        colored = (r > 170) & ((r - g) > 45) & ((r - b) > 35)
        if colored.sum() > 20:
            med = np.median(patch[colored], axis=0)
            return (int(med[0]), int(med[1]), int(med[2]))
        return (239, 108, 120)

    # Nền sáng (câu dịch dưới 암기, khung 어법/의미, đếm tổng từ): lấy 75th percentile sáng ở viền quanh hộp
    top = arr[max(0, y0 - 3) : min(H, y0 + 2), x0:x1].reshape(-1, 3)
    bot = arr[max(0, y1 - 2) : min(H, y1 + 3), x0:x1].reshape(-1, 3)
    border = np.vstack([top, bot]) if top.size and bot.size else patch.reshape(-1, 3)
    # Chỉ lấy điểm sáng (tránh viền chấm đỏ/xám)
    lum = border.mean(axis=1)
    bright = border[lum > 210]
    if len(bright) > 10:
        med = np.median(bright, axis=0)
        return (int(med[0]), int(med[1]), int(med[2]))
    return (252, 252, 252)


def wrap_lines(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont, max_w: float) -> list[str]:
    lines: list[str] = []
    for para in text.split("\n"):
        words = para.split(" ")
        cur = ""
        for w in words:
            cand = w if not cur else f"{cur} {w}"
            if draw.textlength(cand, font=font) <= max_w or not cur:
                cur = cand
            else:
                lines.append(cur)
                cur = w
        if cur:
            lines.append(cur)
    return lines or [""]


def fit_text(
    draw: ImageDraw.ImageDraw,
    text: str,
    weight: str,
    max_w: float,
    max_h: float,
    multiline: bool = False,
    max_size: int = 44,
    min_size: int = 11,
) -> tuple[ImageFont.FreeTypeFont, list[str], float]:
    """Tự chỉnh cỡ chữ vừa khít hộp mà không tràn hay cắt dấu tiếng Việt."""
    hi = min(max_size, max(min_size, int(max_h * (0.78 if not multiline else 0.62))))
    for sz in range(hi, min_size - 1, -1):
        font = load_font(weight, sz)
        lines = wrap_lines(draw, text, font, max_w) if multiline else [text]
        widths = [draw.textlength(ln, font=font) for ln in lines]
        line_h = sz * 1.24
        total_h = line_h * len(lines)
        if max(widths, default=0) <= max_w and total_h <= max_h * 1.04:
            return font, lines, line_h
    font = load_font(weight, min_size)
    lines = wrap_lines(draw, text, font, max_w) if multiline else [text]
    return font, lines, min_size * 1.22


def grow_note_box(
    draw: ImageDraw.ImageDraw,
    arr: np.ndarray,
    text: str,
    weight: str,
    box: tuple[int, int, int, int],
    multiline: bool,
    max_size: int,
) -> int:
    """Chữ Việt dài hơn chữ Hàn nên ô ghi chú hẹp ép chữ nhỏ hơn các ô cùng cột (vd. "tủ ngăn kéo, tủ áo").
    Ở cỡ chữ tự nhiên của ô (theo chiều cao, như fit_text) mà một dòng không vừa: nới mép phải sang phần giấy
    trống của trang gốc (dừng ở cột có nét mực/viền màu đầu tiên, tối đa gấp đôi bề rộng ô). Trả về x1 mới."""
    x0, y0, x1, y1 = box
    if "\n" in text:  # ô đã xuống dòng sẵn: giữ nguyên khung
        return x1
    H, W, _ = arr.shape
    bw, bh = x1 - x0, y1 - y0
    pad_x = max(3, int(bw * 0.04))
    inner_h = max(10, bh - 2 * max(2, int(bh * 0.08)))
    size = min(max_size, max(11, int(inner_h * (0.62 if multiline else 0.78))))
    need = draw.textlength(text, font=load_font(weight, size)) + 2 * pad_x + 2
    if need <= bw:
        return x1
    nx1 = int(min(W - 2, x0 + min(need, bw * 2)))
    band = arr[max(0, y0):min(H, y1), x1:nx1].astype(np.int16)
    if band.size == 0:
        return x1
    paper = np.median(band.reshape(-1, 3), axis=0)
    ink = (np.abs(band - paper).max(axis=2) > 45).any(axis=0)
    if ink.any():
        nx1 = x1 + int(np.argmax(ink)) - 3
    return max(x1, nx1)


# Thay các ký tự CJK/biểu tượng không có trong Segoe UI bằng dạng ASCII/Unicode chuẩn để không bao giờ ra ô vuông □
RENDER_CHAR_MAP = str.maketrans({
    "①": "(1)",
    "②": "(2)",
    "③": "(3)",
    "④": "(4)",
    "⑤": "(5)",
    "⑥": "(6)",
    "※": "*",
    "▶": "›",
    "●": "•",
    "○": "o",
    "★": "*",
    "☆": "*",
})


def sanitize_render_text(text: str) -> str:
    return text.translate(RENDER_CHAR_MAP)


def fill_matched_bg(
    im: Image.Image,
    arr: np.ndarray,
    draw: ImageDraw.ImageDraw,
    x0: int,
    y0: int,
    x1: int,
    y1: int,
    style: str,
    bg_spec: Any,
) -> None:
    """Phủ nền khớp màu từng hàng (row-wise median) để giữ nguyên độ chuyển sắc/hạt giấy tự nhiên của bản scan."""
    H, W, _ = arr.shape
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(W, max(x0 + 2, x1)), min(H, max(y0 + 2, y1))
    radius = 0
    if style == "badge":
        radius = max(4, int((y1 - y0) * 0.28))
    elif style == "pill":
        radius = max(6, int((y1 - y0) * 0.42))

    if isinstance(bg_spec, list) and len(bg_spec) == 3:
        bg = (int(bg_spec[0]), int(bg_spec[1]), int(bg_spec[2]))
        if radius > 0:
            draw.rounded_rectangle([x0, y0, x1, y1], radius=radius, fill=bg)
        else:
            draw.rectangle([x0, y0, x1, y1], fill=bg)
        return
    if bg_spec == "white":
        draw.rectangle([x0, y0, x1, y1], fill=(255, 255, 255))
        return

    base_bg = sample_bg_color(arr, x0, y0, x1, y1, style)
    if style in ("unit", "toc") and radius == 0:
        # Bản scan các khung hồng lớn có dải sắc nhẹ từ trên xuống: khớp median từng hàng pixel hồng để không lộ mép chữ nhật
        patch = arr[y0:y1, x0:x1]
        r = patch[:, :, 0].astype(np.int16)
        g = patch[:, :, 1].astype(np.int16)
        b = patch[:, :, 2].astype(np.int16)
        colored = (r > 170) & ((r - g) > 45) & ((r - b) > 35)
        for dy in range(y1 - y0):
            row_mask = colored[dy]
            if row_mask.sum() > 12:
                med = np.median(patch[dy][row_mask], axis=0)
                col = (int(med[0]), int(med[1]), int(med[2]))
            else:
                col = base_bg
            draw.line([(x0, y0 + dy), (x1 - 1, y0 + dy)], fill=col, width=1)
        return

    if radius > 0:
        draw.rounded_rectangle([x0, y0, x1, y1], radius=radius, fill=base_bg)
    else:
        draw.rectangle([x0, y0, x1, y1], fill=base_bg)


def apply_patch(
    im: Image.Image,
    arr: np.ndarray,
    draw: ImageDraw.ImageDraw,
    patch: dict[str, Any],
) -> None:
    W, H = im.size
    x, y, bw, bh = patch["bbox"]
    x0 = int(round(x * W))
    y0 = int(round(y * H))
    x1 = int(round((x + bw) * W))
    y1 = int(round((y + bh) * H))

    style = patch.get("style", "note")
    bg_spec = patch.get("bg", "sample")
    text = sanitize_render_text(str(patch.get("text", "")).strip())
    if not text:
        fill_matched_bg(im, arr, draw, x0, y0, x1, y1, style, bg_spec)
        return

    # Chọn màu chữ và độ đậm tự nhiên theo từng thành phần của sách
    fg_spec = patch.get("fg")
    if isinstance(fg_spec, list) and len(fg_spec) == 3:
        fg = (int(fg_spec[0]), int(fg_spec[1]), int(fg_spec[2]))
    elif style in ("unit", "pill", "badge", "toc"):
        fg = (255, 255, 255)
    elif style == "meaning":
        fg = (196, 48, 66)
    elif style == "counter":
        fg = (68, 68, 72)
    else:
        fg = (42, 46, 52)

    weight = patch.get("weight") or (
        "bold"
        if style in ("unit", "pill", "badge")
        else "semibold"
        if style in ("toc", "meaning")
        else "regular"
    )
    align = patch.get("align") or (
        "center" if style in ("badge", "meaning") else "right" if style == "counter" else "left"
    )
    multiline = bool(patch.get("multiline", style in ("note", "sentence", "meaning", "toc")))
    max_sz = int(patch.get("maxSize") or (40 if style == "unit" else 28 if style == "pill" else 26 if style == "toc" else 18 if style == "badge" else 20))
    if style == "note" and align == "left" and patch.get("grow", True):
        x1 = grow_note_box(draw, arr, text, weight, (x0, y0, x1, y1), multiline, max_sz)
    fill_matched_bg(im, arr, draw, x0, y0, x1, y1, style, bg_spec)

    pad_x =max(3, int((x1 - x0) * (0.05 if style == "toc" else 0.04 if style != "badge" else 0.08)))
    pad_y = max(2, int((y1 - y0) * 0.08))
    inner_w = max(12, (x1 - x0) - 2 * pad_x)
    inner_h = max(10, (y1 - y0) - 2 * pad_y)

    font, lines, line_h = fit_text(draw, text, weight, inner_w, inner_h, multiline=multiline, max_size=max_sz)
    if style == "toc" and len(lines) > 1:
        # Giãn dòng thoáng cho trang mục lục Stage
        line_h = min(line_h * 1.42, inner_h / max(1, len(lines)))

    total_h = line_h * len(lines)
    # Căn giữa dọc chính xác theo bbox ký tự thực tế
    cur_y = y0 + pad_y + max(0.0, (inner_h - total_h) / 2.0)
    for ln in lines:
        bbox_t = draw.textbbox((0, 0), ln, font=font)
        tw = bbox_t[2] - bbox_t[0]
        if align == "center":
            tx = x0 + pad_x + (inner_w - tw) / 2.0 - bbox_t[0]
        elif align == "right":
            tx = x1 - pad_x - tw - bbox_t[0]
        else:
            tx = x0 + pad_x - bbox_t[0]
        draw.text((tx, cur_y - bbox_t[1] * 0.22), ln, fill=fg, font=font)
        cur_y += line_h


def norm_word_key(w: str) -> str:
    s = w.strip().lower()
    s = re.sub(r"[’‘]", "'", s)
    s = re.sub(r"\s+", " ", s)
    return s


def cmd_render(args: argparse.Namespace) -> None:
    out_dir = Path(args.out)
    pages_dir = out_dir / "pages"
    data_dir = out_dir / "data"
    vi_dir = out_dir / "vi"
    crops_dir = out_dir / "crops"
    vi_dir.mkdir(parents=True, exist_ok=True)
    crops_dir.mkdir(parents=True, exist_ok=True)

    manifest_path = pages_dir / "manifest.json"
    if not manifest_path.exists():
        raise SystemExit("Chưa trích xuất trang PDF. Chạy lệnh extract trước.")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    masks_path = data_dir / "crop-masks.json"
    crop_masks: dict[str, list] = {}
    if masks_path.exists():
        crop_masks = {k: v for k, v in json.loads(masks_path.read_text(encoding="utf-8")).items() if not k.startswith("_")}

    stage_files = sorted(data_dir.glob("stage-*.json"))
    if args.stage:
        stage_files = [f for f in stage_files if f.stem == f"stage-{int(args.stage):02d}"]

    # Gom toàn bộ stage hiện có vào catalog.js (luôn đọc tất cả stage-*.json để catalog đầy đủ)
    all_stage_files = sorted(data_dir.glob("stage-*.json"))

    rendered_pages = 0
    rendered_crops = 0
    for sf in stage_files:
        sdata = json.loads(sf.read_text(encoding="utf-8"))
        for p in sdata.get("pages", []):
            pno = int(p["page"])
            src = pages_dir / f"p{pno:03d}.webp"
            if not src.exists():
                continue
            with Image.open(src) as orig:
                rgb = orig.convert("RGB")
                W, H = rgb.size

                # Áp bản Việt hoá chữ Hàn lên trang gốc
                arr = np.asarray(rgb)
                draw = ImageDraw.Draw(rgb)
                for patch in p.get("patches", []):
                    apply_patch(rgb, arr, draw, patch)

                def print_meanings(img: Image.Image, d: ImageDraw.ImageDraw) -> None:
                    for w in p.get("words", []):
                        mb = w.get("meaningBbox")
                        if mb and w.get("vi"):
                            apply_patch(img, arr, d, {"bbox": mb, "text": w["vi"], "style": "meaning", "bg": "white",
                                                      "align": "center", "multiline": True, "maxSize": 17})

                # Tranh minh hoạ cắt rộng (có bối cảnh, nên dính cả ô từ quanh tranh): cắt từ trang đã Việt hoá có in
                # nghĩa Việt, không phải trang gốc còn chữ Hàn; chữ dính giữa cảnh thì che theo data/crop-masks.json.
                crops = p.get("crops", [])
                if crops:
                    csrc = rgb.copy()
                    cdraw = ImageDraw.Draw(csrc)
                    print_meanings(csrc, cdraw)
                    for crop in crops:
                        for mx, my, mw, mh in crop_masks.get(crop["id"], []):
                            cdraw.rectangle([int(mx * W), int(my * H), int((mx + mw) * W), int((my + mh) * H)], fill=(255, 255, 255))
                    for crop in crops:
                        cid = crop["id"]
                        cx, cy, cw, ch = crop["bbox"]
                        box = (
                            max(0, int(round(cx * W))),
                            max(0, int(round(cy * H))),
                            min(W, int(round((cx + cw) * W))),
                            min(H, int(round((cy + ch) * H))),
                        )
                        if box[2] - box[0] < 16 or box[3] - box[1] < 16:
                            continue
                        csrc.crop(box).save(crops_dir / f"{cid}.webp", "WEBP", quality=85, method=4)
                        rendered_crops += 1

                # Tuỳ chọn in luôn nghĩa Việt vào ô từ (chế độ tĩnh)
                if args.with_meanings:
                    print_meanings(rgb, draw)

                rgb.save(vi_dir / f"p{pno:03d}.webp", "WEBP", quality=86, method=4)
                rendered_pages += 1

    # Dựng tai-lieu/visual-toeic/catalog.js để cả Nhip.cmd và file:// nạp bằng <script>
    stages_out: list[dict[str, Any]] = []
    units_out: list[dict[str, Any]] = []
    pages_out: dict[str, Any] = {}
    crops_out: dict[str, Any] = {}
    words_out: list[dict[str, Any]] = []

    for sf in all_stage_files:
        sdata = json.loads(sf.read_text(encoding="utf-8"))
        st_num = int(sdata["stage"])
        st_pages = [int(p["page"]) for p in sdata.get("pages", [])]
        st_word_count = sum(len(p.get("words", [])) for p in sdata.get("pages", []))
        stages_out.append(
            {
                "stage": st_num,
                "title": sdata.get("title", f"Stage {st_num:02d}"),
                "subtitle": sdata.get("subtitle", ""),
                "pageStart": min(st_pages) if st_pages else None,
                "pageEnd": max(st_pages) if st_pages else None,
                "localizedPages": len(st_pages),
                "wordCount": st_word_count,
            }
        )
        if sdata.get("book"):  # sách thứ hai chung thư mục (vd. "oxford"); không có = 4800 Visual TOEIC
            stages_out[-1]["book"] = sdata["book"]
        for u in sdata.get("units", []):
            units_out.append({"stage": st_num, **u})
        for p in sdata.get("pages", []):
            pno = int(p["page"])
            dim = manifest.get("pages", {}).get(str(pno), {"w": 1165, "h": 1654})
            vi_exists = (vi_dir / f"p{pno:03d}.webp").exists()
            p_words = []
            for idx, w in enumerate(p.get("words", [])):
                wid = w.get("id") or f"p{pno:03d}_w{idx + 1:02d}"
                entry = {
                    "id": wid,
                    "word": w["word"],
                    "key": norm_word_key(w["word"]),
                    "ipa": w.get("ipa", ""),
                    "pos": w.get("pos", ""),
                    "vi": w.get("vi", ""),
                    "collocation": w.get("collocation", ""),
                    "example": w.get("example", ""),
                    "exampleVi": w.get("exampleVi", ""),
                    "note": w.get("note", ""),
                    "stage": st_num,
                    "unit": p.get("unit", ""),
                    "unitTitle": p.get("unitTitle", ""),
                    "page": pno,
                    "bookPage": p.get("bookPage", pno - 1),
                    "bbox": w.get("bbox"),
                    "meaningBbox": w.get("meaningBbox"),
                    "cropId": w.get("cropId") or "",
                }
                if w.get("aliases"):
                    entry["aliases"] = [norm_word_key(a) for a in w["aliases"]]
                if w.get("no") not in (None, ""):
                    entry["no"] = str(w["no"])
                if isinstance(w.get("marks"), list) and w["marks"]:
                    entry["marks"] = w["marks"]
                if isinstance(w.get("focus"), dict):
                    entry["focus"] = w["focus"]
                t = w.get("target")
                if isinstance(t, dict) and all(isinstance(t.get(k), (int, float)) for k in "xywh"):
                    if t["x"] >= 0 and t["y"] >= 0 and t["w"] > 0 and t["h"] > 0 and t["x"] + t["w"] <= 1 and t["y"] + t["h"] <= 1:
                        entry["target"] = {k: round(t[k], 4) for k in "xywh"}
                words_out.append(entry)
                p_words.append(wid)

            for c in p.get("crops", []):
                cid = c["id"]
                crops_out[cid] = {
                    "id": cid,
                    "page": pno,
                    "unit": p.get("unit", ""),
                    "unitTitle": p.get("unitTitle", ""),
                    "caption": c.get("caption", ""),
                    "src": f"tai-lieu/visual-toeic/crops/{cid}.webp",
                }
                # Khung hình trên trang (0–1): bboxGoc sát hình, bbox cắt rộng; ứng dụng tô sáng vùng này
                if c.get("bboxGoc") or c.get("bbox"):
                    crops_out[cid]["box"] = c.get("bboxGoc") or c.get("bbox")

            pages_out[str(pno)] = {
                "page": pno,
                "bookPage": p.get("bookPage", pno - 1),
                "stage": st_num,
                "unit": p.get("unit", ""),
                "unitTitle": p.get("unitTitle", ""),
                "kind": p.get("kind", "content"),
                "sections": p.get("sections", []),
                "w": dim["w"],
                "h": dim["h"],
                "origSrc": f"tai-lieu/visual-toeic/pages/p{pno:03d}.webp",
                "viSrc": f"tai-lieu/visual-toeic/vi/p{pno:03d}.webp" if vi_exists else f"tai-lieu/visual-toeic/pages/p{pno:03d}.webp",
                "localized": vi_exists,
                "wordIds": p_words,
                "cropIds": [c["id"] for c in p.get("crops", [])],
            }

    catalog = {
        "version": 1,
        "source": "4800 Visual TOEIC Words",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "totalPages": int(manifest.get("totalPages", 281)),
        "stages": stages_out,
        "units": units_out,
        "pages": pages_out,
        "crops": crops_out,
        "words": words_out,
    }
    catalog_js = (
        "/* TỰ SINH bởi tools/visual-dict.mjs — KHÔNG ĐƯA VÀO GIT (tai-lieu/visual-toeic/). */\n"
        f"window.TA_VISUAL_DICT = {json.dumps(catalog, ensure_ascii=False, separators=(',', ':'))};\n"
    )
    (out_dir / "catalog.js").write_text(catalog_js, encoding="utf-8")

    print(
        json.dumps(
            {
                "ok": True,
                "renderedPages": rendered_pages,
                "renderedCrops": rendered_crops,
                "totalCatalogWords": len(words_out),
                "totalCatalogPages": len(pages_out),
                "catalogBytes": len(catalog_js.encode("utf-8")),
            },
            ensure_ascii=False,
        )
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Visual TOEIC PDF extractor & localizer")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_ext = sub.add_parser("extract")
    p_ext.add_argument("--pdf", required=True)
    p_ext.add_argument("--out", required=True)
    p_ext.add_argument("--force", action="store_true")
    p_ext.add_argument("--pages", default="", help="chỉ trích các trang PDF này, vd. 12-179")
    p_ext.add_argument("--page-offset", type=int, default=0, help="trang trong catalog = trang PDF + offset (sách thứ hai)")

    p_det = sub.add_parser("detect")
    p_det.add_argument("--out", required=True)
    p_det.add_argument("--pages", required=True)
    p_det.add_argument("--debug-dir", default="")
    p_det.add_argument("--json-out", default="")

    p_ren = sub.add_parser("render")
    p_ren.add_argument("--out", required=True)
    p_ren.add_argument("--stage", default="")
    p_ren.add_argument("--with-meanings", action="store_true")

    args = parser.parse_args()
    if args.cmd == "extract":
        cmd_extract(args)
    elif args.cmd == "detect":
        cmd_detect(args)
    elif args.cmd == "render":
        cmd_render(args)


if __name__ == "__main__":
    main()
