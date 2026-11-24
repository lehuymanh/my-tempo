"""`toeic-mcp`: stdio MCP server for Claude Desktop. Implemented in Phase 3."""

from __future__ import annotations

import sys

from toeic_grader.cli import ensure_utf8_stdio


def main() -> None:
    ensure_utf8_stdio()
    print("toeic-mcp: chưa triển khai (Giai đoạn 3).", file=sys.stderr)


if __name__ == "__main__":
    main()
