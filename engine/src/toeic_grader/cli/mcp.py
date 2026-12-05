"""`toeic-mcp`: stdio MCP server `toeic-speaking` for Claude Desktop / Claude Code (Phase 3).

Usage: `toeic-mcp [--config PATH]`. The client starts this process and talks over stdin/stdout,
so nothing else may be printed to stdout.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from toeic_grader.cli import ensure_utf8_stdio


def main(argv: list[str] | None = None) -> None:
    ensure_utf8_stdio()
    parser = argparse.ArgumentParser(
        prog="toeic-mcp",
        description="Ứng dụng luyện TOEIC Speaking: MCP server stdio 'toeic-speaking' cho Claude.",
    )
    parser.add_argument(
        "--config", type=Path, default=None, help="file config.toml (mặc định: thư mục cấu hình)"
    )
    args = parser.parse_args(argv)

    from toeic_grader.config import ConfigError, load_config
    from toeic_grader.mcp_server.server import build_server

    try:
        config = load_config(args.config)
    except ConfigError as exc:
        print(f"toeic-mcp: {exc}", file=sys.stderr)
        raise SystemExit(2) from exc
    build_server(config).run()


if __name__ == "__main__":
    main()
