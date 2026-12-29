"""Dùng chung cho script kiểm thử qua trình duyệt (tools/*-e2e.py, tools/ui-smoke.py): cờ trình duyệt và môi trường máy chủ thử."""

from __future__ import annotations

import os
from pathlib import Path

# Thiếu cờ này, mỗi lần mở Edge ẩn là một lần đăng nhập Windows sai; đủ 10 lần trong 10 phút thì tài khoản bị khoá.
CO_TRINH_DUYET = ["--disable-features=AutofillAiWalletPrivatePasses"]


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
