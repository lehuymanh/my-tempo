#!/bin/bash
# Cài Nhịp trên macOS (Cai-dat-Nhip.command trong gói gọi tệp này):
#   bash Cai-dat-Nhip.command        (hoặc nhấp đúp Cai-dat-Nhip.command)
# 1. Node.js: dùng runtime/node của gói nếu có; không thì tải Node.js 24 LTS mới nhất từ nodejs.org (đúng chip Apple Silicon
#    hay Intel), kiểm mã SHA-256 theo SHASUMS256.txt của nodejs.org; không tải được thì dùng Node.js trên máy (>= 22.13).
# 2. Chạy tools/install.mjs: cài vào ~/Nhip, tạo ứng dụng "Nhịp TOEIC" và "Gỡ cài đặt Nhịp TOEIC" trong ~/Applications, mở Nhịp.
# Tham số được chuyển nguyên cho tools/install.mjs (vd. --target <thư mục>, --no-open).
set -euo pipefail
GOI="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$GOI"
if [ ! -f tools/install.mjs ]; then
  echo "Không thấy tools/install.mjs: hãy giải nén cả gói Nhịp rồi chạy lại Cai-dat-Nhip.command trong thư mục Nhip."
  exit 1
fi

node_ok() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' >/dev/null 2>&1; }

tai_node() {
  local arch base tmp line sum name dir
  case "$(uname -m)" in
    arm64) arch=arm64 ;;
    x86_64) arch=x64 ;;
    *) echo "Chip $(uname -m) chưa được hỗ trợ."; return 1 ;;
  esac
  base="https://nodejs.org/dist/latest-v24.x"
  tmp="$(mktemp -d)"
  if ! curl -fsSL "$base/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt"; then rm -rf "$tmp"; return 1; fi
  line="$(grep -E "node-v24\.[0-9]+\.[0-9]+-darwin-$arch\.tar\.gz\$" "$tmp/SHASUMS256.txt" | head -n 1 || true)"
  if [ -z "$line" ]; then echo "Không thấy bản Node.js 24 cho darwin-$arch."; rm -rf "$tmp"; return 1; fi
  sum="${line%% *}"
  name="${line##* }"
  echo "Đang tải $name từ nodejs.org…"
  if ! curl -fL --progress-bar "$base/$name" -o "$tmp/$name"; then rm -rf "$tmp"; return 1; fi
  if [ "$(shasum -a 256 "$tmp/$name" | cut -d ' ' -f 1)" != "$sum" ]; then
    echo "Mã SHA-256 không khớp: tệp tải về bị hỏng hoặc bị thay đổi. Không dùng tệp này."
    rm -rf "$tmp"; return 1
  fi
  tar -xzf "$tmp/$name" -C "$tmp"
  dir="$tmp/${name%.tar.gz}"
  mkdir -p runtime
  cp "$dir/bin/node" runtime/node
  cp "$dir/LICENSE" runtime/LICENSE
  chmod 755 runtime/node
  rm -rf "$tmp"
  echo "Đã tải $name (mã SHA-256 khớp)."
}

NODE=""
if [ -x runtime/node ] && node_ok runtime/node; then NODE="runtime/node"; fi
if [ -z "$NODE" ] && tai_node && node_ok runtime/node; then NODE="runtime/node"; fi
if [ -z "$NODE" ] && command -v node >/dev/null 2>&1 && node_ok "$(command -v node)"; then
  NODE="$(command -v node)"
  echo "Không tải được Node.js: dùng Node.js trên máy ($NODE)."
fi
if [ -z "$NODE" ]; then
  echo "Không tải được Node.js. Kiểm tra kết nối mạng rồi chạy lại, hoặc cài Node.js 24 LTS từ https://nodejs.org"
  exit 1
fi
exec "$NODE" tools/install.mjs "$@"
