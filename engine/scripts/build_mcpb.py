"""Build `dist/toeic-speaking.mcpb` (MCP Bundle for Claude Desktop), PLAN_PHASE_3 §9.

The bundle uses `server.type = "uv"`: Claude Desktop installs the dependencies listed in the
bundle's own pyproject.toml. That file lists only what the MCP server needs (mcp, pydantic,
jsonschema, platformdirs, plus numpy and PyAV for the video-frame tool), not the app's whole
dependency set (faster-whisper, librosa...), and the bundle carries a copy of the app code
without the web UI and the audio pipeline.

Usage:
    uv run python scripts/build_mcpb.py            # stage, validate and pack
    uv run python scripts/build_mcpb.py --no-pack  # stage only (build/mcpb)

Packing runs `npx --yes @anthropic-ai/mcpb@2.1.2` (MIT, needs Node.js); nothing is installed
globally.
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STAGE = ROOT / "build" / "mcpb"
DIST = ROOT / "dist"
MCPB_CLI = "@anthropic-ai/mcpb@2.1.2"
# Parts of the package the MCP server never imports.
SKIP_DIRS = {"web", "pipeline", "sample_exams", "__pycache__"}

sys.path.insert(0, str(ROOT / "src"))
from toeic_grader import __version__  # noqa: E402

DEPENDENCIES = [
    "mcp>=2.3.0",
    "pydantic>=2.14.4",
    "jsonschema>=4.26.0",
    "platformdirs>=4.14.8",
    "numpy>=2.1",
    "av>=19.0.2",
]

TOOLS = [
    ("list_sessions", "Danh sách bài đã làm và trạng thái chấm"),
    ("get_session_overview", "Tổng quan một bài: 11 câu, trạng thái, cờ chất lượng"),
    ("get_item_evidence", "Bằng chứng đo được của một câu, kèm ảnh đề"),
    ("get_rubric", "Rubric diễn đạt lại của một dạng câu"),
    ("get_grading_guide", "Quy tắc và các bước chấm, giống prompt grade_session / grade_writing"),
    ("submit_item_grade", "Kiểm tra và lưu điểm một câu"),
    ("submit_session_summary", "Lưu tổng kết, trả khoảng điểm do app tính"),
    ("get_learner_history", "Kết quả các lần trước"),
    ("list_video_exams", "Đề video và phần chữ còn thiếu"),
    ("get_video_exam_draft", "Mốc và chữ đề của một đề video"),
    ("get_video_frame", "Khung hình của đề video lúc đề hiện trên màn hình"),
    ("save_exam_texts", "Ghi chữ đề cho một câu của đề video"),
]


def manifest() -> dict[str, object]:
    return {
        "manifest_version": "0.4",
        "name": "toeic-speaking",
        "display_name": "TOEIC Speaking Grader",
        "version": __version__,
        "description": "Cho Claude chấm bài luyện TOEIC Speaking đã ghi âm trong app trên máy bạn.",
        "long_description": (
            "Kết nối Claude với app luyện TOEIC Speaking chạy trên máy. Claude đọc bằng chứng đo "
            "được (transcript, độ trôi chảy, ngữ điệu), chấm theo rubric và lưu điểm vào app. "
            "Bản ghi âm không rời khỏi máy; chỉ chữ và số đo được gửi cho Claude. Điểm là ước tính "
            "luyện tập, không phải điểm ETS."
        ),
        "author": {"name": "TOEIC Speaking Grader"},
        "server": {
            "type": "uv",
            "entry_point": "server/main.py",
            "mcp_config": {
                "command": "uv",
                "args": ["run", "--directory", "${__dirname}", "server/main.py"],
                "env": {"TOEIC_DATA_DIR": "${user_config.data_dir}"},
            },
        },
        "tools": [{"name": n, "description": d} for n, d in TOOLS],
        "prompts_generated": True,
        "compatibility": {
            "platforms": ["win32", "darwin"],
            "runtimes": {"python": ">=3.12,<3.13"},
        },
        "user_config": {
            "data_dir": {
                "type": "directory",
                "title": "Thư mục dữ liệu của app",
                "description": (
                    "Thư mục chứa toeic.sqlite3, sessions và exams. Để trống để dùng thư mục "
                    "mặc định của app (giống toeic-app)."
                ),
                "required": False,
            }
        },
    }


PYPROJECT = """[project]
name = "toeic-speaking-mcp"
version = "{version}"
description = "MCP server of the TOEIC Speaking Grader (bundle for Claude Desktop)"
requires-python = ">=3.12,<3.13"
dependencies = [
{deps}
]

[tool.uv]
package = false
"""

MAIN = '''"""Entry point of the bundled MCP server: the app code sits next to this file."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from toeic_grader.cli.mcp import main  # noqa: E402

main()
'''


def stage() -> Path:
    if STAGE.exists():
        shutil.rmtree(STAGE)
    server = STAGE / "server"
    server.mkdir(parents=True)
    shutil.copytree(
        ROOT / "src" / "toeic_grader",
        server / "toeic_grader",
        ignore=lambda d, names: [n for n in names if n in SKIP_DIRS or n.endswith(".pyc")],
    )
    (server / "main.py").write_text(MAIN, encoding="utf-8")
    deps = "\n".join(f'    "{d}",' for d in DEPENDENCIES)
    (STAGE / "pyproject.toml").write_text(
        PYPROJECT.format(version=__version__, deps=deps), encoding="utf-8"
    )
    (STAGE / ".mcpbignore").write_text(".venv/\n__pycache__/\n*.pyc\nuv.lock\n", encoding="utf-8")
    (STAGE / "manifest.json").write_text(
        json.dumps(manifest(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    return STAGE


def npx(*args: str) -> None:
    exe = shutil.which("npx")
    if exe is None:
        raise SystemExit("npx not found: install Node.js to pack the bundle")
    subprocess.run([exe, "--yes", MCPB_CLI, *args], check=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--no-pack", action="store_true")
    args = parser.parse_args()
    folder = stage()
    print(f"staged {folder}")
    if args.no_pack:
        return
    npx("validate", str(folder / "manifest.json"))
    DIST.mkdir(exist_ok=True)
    out = DIST / "toeic-speaking.mcpb"
    npx("pack", str(folder), str(out))
    print(f"packed {out}")


if __name__ == "__main__":
    main()
