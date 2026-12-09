#!/bin/bash
# Cài bộ máy Nói & Viết (Python 3.12, engine/.venv) trên macOS; Cai-dat-Noi-Viet.command trong thư mục Nhịp gọi tệp này.
# Như Cai-dat-Noi-Viet.cmd của Windows: chưa có uv thì tự cài uv (https://astral.sh/uv/install.sh), rồi
# `uv sync --locked --no-dev --extra youtube` trong engine/ (uv tự tải Python 3.12; phần youtube: yt-dlp, deno, P6.1). Xong quay lại Nhịp, bấm "Kiểm tra lại" ở mục Nói & Viết.
set -euo pipefail
NHIP="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
if [ ! -f "$NHIP/engine/pyproject.toml" ]; then
  echo "Không thấy thư mục engine/ trong thư mục Nhịp ($NHIP)."
  exit 1
fi
UV=""
for c in "$(command -v uv 2>/dev/null || true)" "$HOME/.local/bin/uv" "$HOME/.cargo/bin/uv" /opt/homebrew/bin/uv /usr/local/bin/uv; do
  if [ -n "$c" ] && [ -x "$c" ]; then UV="$c"; break; fi
done
if [ -z "$UV" ]; then
  echo "Chưa có uv: đang tự cài uv…"
  curl -LsSf https://astral.sh/uv/install.sh | sh
  if [ -x "$HOME/.local/bin/uv" ]; then UV="$HOME/.local/bin/uv"; fi
fi
if [ -z "$UV" ]; then
  echo "Không tự cài được uv. Cài theo https://docs.astral.sh/uv/getting-started/installation/ rồi chạy lại."
  exit 1
fi
echo "Đang cài Python 3.12 và thư viện Nói & Viết (lần đầu mất 1–3 phút tuỳ mạng)…"
cd "$NHIP/engine"
"$UV" sync --locked --no-dev --extra youtube
if [ ! -x "$NHIP/engine/.venv/bin/python" ]; then
  echo "Không thấy engine/.venv/bin/python sau khi cài."
  exit 1
fi
echo "Xong! Bộ máy Nói & Viết đã sẵn sàng. Quay lại Nhịp, bấm \"Kiểm tra lại\" ở mục Nói & Viết."
