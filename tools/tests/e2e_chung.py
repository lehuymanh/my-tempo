"""Cờ trình duyệt và môi trường máy chủ thử cho các script e2e."""

from __future__ import annotations

import os
import re
from pathlib import Path

# Thiếu cờ này, mỗi lần mở Edge ẩn là một lần đăng nhập Windows sai.
CO_TRINH_DUYET = ["--disable-features=AutofillAiWalletPrivatePasses"]

# Nguồn chuẩn độ phân giải PC (Windows/macOS) dùng chung cho mọi script kiểm thử giao diện.
# Nhịp là ứng dụng PC nên KHÔNG đưa kích thước điện thoại (375×812, 360×740, 320 px...).
# Mỗi mục: (tên, width_css, height_css, device_scale_factor)
DESKTOP_VIEWPORTS: tuple[tuple[str, int, int, float], ...] = (
    # Zoom trợ năng & cửa sổ PC thu gọn / nửa màn hình
    ("1366x768@200%", 683, 384, 2.0),     # Laptop HD Zoom 200%
    ("800x600", 800, 600, 1.0),           # Cửa sổ PC thu nhỏ / 4:3
    ("1366x768@150%", 911, 512, 1.5),     # Laptop HD Zoom 150%
    ("960x1080", 960, 1080, 1.0),         # Nửa màn hình Full HD (Windows Snap 50%)
    ("1024x768", 1024, 768, 1.0),         # Màn hình 4:3 / cửa sổ PC gọn
    ("1080x1920", 1080, 1920, 1.0),       # Màn hình PC 24" FHD xoay dọc (portrait)
    # Laptop & màn hình văn phòng phổ thông (kèm Windows DPI / Retina)
    ("1920x1080@150%", 1280, 720, 1.5),   # Laptop 13–14" FHD Scale 150%
    ("1280x800", 1280, 800, 1.0),         # Laptop 13" 16:10
    ("1280x1024", 1280, 1024, 1.0),       # Màn hình văn phòng 19" 5:4
    ("1280x1440", 1280, 1440, 1.0),       # Nửa màn hình 2K QHD (Windows Snap 50%)
    ("1366x768", 1366, 768, 1.0),         # Laptop 14–15.6" HD phổ thông
    ("1440x900", 1440, 900, 1.0),         # MacBook Air 13" / 19" 16:10
    ("1512x982@2x", 1512, 982, 2.0),      # MacBook Pro 14" Retina
    ("1920x1080@125%", 1536, 864, 1.25),  # Laptop Windows 11 FHD Scale 125% mặc định
    ("1600x900", 1600, 900, 1.0),         # Màn hình 20" HD+ / laptop 17"
    ("1680x1050", 1680, 1050, 1.0),       # Màn hình 22" 16:10
    ("1728x1117@2x", 1728, 1117, 2.0),    # MacBook Pro 16" Retina
    # Màn hình PC Full HD, 16:10, 2K QHD, Ultrawide, 4K UHD & 32:9
    ("1920x1080", 1920, 1080, 1.0),       # PC 24–27" Full HD 16:9
    ("1920x1200", 1920, 1200, 1.0),       # PC 24" WUXGA 16:10
    ("2560x1440@125%", 2048, 1152, 1.25), # PC 27" 2K QHD Scale 125%
    ("2560x1080", 2560, 1080, 1.0),       # PC 29" Ultrawide 21:9 FHD
    ("2560x1440", 2560, 1440, 1.0),       # PC 27" 2K QHD (tương đương 4K @ 150%)
    ("2560x1600@2x", 2560, 1600, 2.0),    # Laptop/màn 16" WQXGA 16:10 Retina
    ("3440x1440", 3440, 1440, 1.0),       # PC 34" Ultrawide 21:9 QHD
    ("3840x2160", 3840, 2160, 1.0),       # PC 27–32" 4K UHD 100%
    ("5120x1440", 5120, 1440, 1.0),       # PC 49" Super Ultrawide 32:9
)

DESKTOP_CORE_NAMES: tuple[str, ...] = (
    "960x1080",
    "1366x768",
    "1920x1080@125%",
    "1920x1080",
    "2560x1440",
    "3440x1440",
)
DESKTOP_CORE_VIEWPORTS: tuple[tuple[str, int, int, float], ...] = tuple(
    vp for vp in DESKTOP_VIEWPORTS if vp[0] in DESKTOP_CORE_NAMES
)
DESKTOP_MOTION_VIEWPORTS: frozenset[str] = frozenset({"960x1080", "1366x768", "1920x1080", "2560x1440"})
DESKTOP_SHOT_VIEWPORTS: tuple[str, ...] = ("960x1080", "1366x768", "1920x1080", "2560x1440", "3440x1440")
E2E_DESKTOP_VIEWPORTS: tuple[tuple[str, int, int], ...] = (
    ("960x1080", 960, 1080),
    ("1366x768", 1366, 768),
    ("1920x1080", 1920, 1080),
    ("2560x1440", 2560, 1440),
)
DESKTOP_NARROW_WIDTHS: tuple[int, ...] = (683, 800, 960, 1024, 1280, 1920, 2560)
DESKTOP_ROOM_WIDTHS: tuple[int, ...] = (683, 800, 960, 1366)

_VP_BY_NAME = {vp[0]: vp for vp in DESKTOP_VIEWPORTS}
_VP_RE = re.compile(r"^(\d{3,5})x(\d{3,5})(?:@(\d+(?:\.\d+)?)(x|%)?)?$")


def parse_desktop_viewports(spec: str) -> list[tuple[str, int, int, float]]:
    """Đọc danh sách viewport PC (tên trong DESKTOP_VIEWPORTS hoặc WxH / WxH@DPR); chặn bề rộng < 640 px."""
    out: list[tuple[str, int, int, float]] = []
    for raw in str(spec or "").split(","):
        tok = raw.strip()
        if not tok:
            continue
        if tok in _VP_BY_NAME:
            out.append(_VP_BY_NAME[tok])
            continue
        m = _VP_RE.match(tok)
        if not m:
            raise ValueError(f"Viewport không hợp lệ: {tok!r} (dùng tên trong DESKTOP_VIEWPORTS hoặc WxH[@DPR])")
        w, h = int(m.group(1)), int(m.group(2))
        if w < 640:
            raise ValueError(f"Viewport {tok!r} có bề rộng {w} < 640 px (Nhịp chỉ kiểm thử màn hình PC)")
        if h < 300:
            raise ValueError(f"Viewport {tok!r} có chiều cao {h} < 300 px")
        dpr = 1.0
        if m.group(3):
            scale = float(m.group(3))
            unit = m.group(4) or ""
            dpr = scale / 100.0 if unit == "%" else scale
            if dpr <= 0 or dpr > 4.0:
                raise ValueError(f"Tỷ lệ DPR/Zoom không hợp lệ trong {tok!r}")
        out.append((tok, w, h, dpr))
    if not out:
        raise ValueError("Danh sách viewport PC trống")
    return out


def moi_truong_rieng(noi: Path, them: dict[str, str] | None = None) -> dict[str, str]:
    """Biến môi trường cho máy chủ thử: thư mục người dùng giả trong `noi`.

    Nút "Tự cài" trợ lý AI ghi vào cấu hình Claude Desktop, Codex theo các biến này (tools/lib/setup-ai.mjs), nên máy chủ thử
    không bao giờ được thấy thư mục thật của người chạy.
    """
    goc = Path(noi).resolve() / "nguoi-dung-gia"
    bien = {
        "APPDATA": goc / "AppData" / "Roaming",
        "LOCALAPPDATA": goc / "AppData" / "Local",
        "CODEX_HOME": goc / ".codex",
        "XDG_CONFIG_HOME": goc / ".config",
        "USERPROFILE": goc,
        "HOME": goc,
    }
    for ten, thu_muc in bien.items():
        if ten != "CODEX_HOME":  # có thư mục .codex là Nhịp coi như máy đã cài Codex
            thu_muc.mkdir(parents=True, exist_ok=True)
    return {**os.environ, **{k: str(v) for k, v in bien.items()}, **(them or {})}
