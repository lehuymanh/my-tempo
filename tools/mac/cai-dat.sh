#!/bin/bash
# Cài Nhịp trên macOS (Cai-dat-Nhip.command trong gói gọi tệp này):
#   bash Cai-dat-Nhip.command        (hoặc nhấp đúp Cai-dat-Nhip.command)
# 1. Node.js: dùng runtime/node của gói nếu chạy được; không thì tải Node.js 24 LTS mới nhất từ nodejs.org (đúng chip Apple
#    Silicon hay Intel; Node.js 24 cần macOS 13.5 trở lên), kiểm mã SHA-256 theo SHASUMS256.txt của nodejs.org; không tải
#    được hay tải về mà không chạy được thì dùng Node.js trên máy (>= 22.13). runtime/node không chạy được thì bị xoá, để
#    trình cài không chép nó vào bản cài và gắn vào ứng dụng.
# 2. Chạy tools/install.mjs: cài vào ~/Nhip, tạo ứng dụng "Nhịp TOEIC" và "Gỡ cài đặt Nhịp TOEIC" trong ~/Applications, mở Nhịp.
# Tham số được chuyển nguyên cho tools/install.mjs (vd. --target <thư mục>, --no-open).
# Lưu ý: bash bỏ `set -e` trong hàm gọi từ if/&&/||, nên mỗi bước quan trọng trong hàm tự kiểm tra `|| { …; return 1; }`.
set -euo pipefail

MSG_QUYEN="Terminal chưa được phép đọc thư mục này (thường gặp khi gói nằm trong Downloads, Desktop hay Documents).
Mở Cài đặt hệ thống → Quyền riêng tư & Bảo mật → Tệp và thư mục (Files and Folders), cho Terminal truy cập thư mục đó,
hoặc chuyển thư mục Nhip ra khỏi Downloads (vd. vào ~/Nhip-goi) rồi chạy lại."

GOI="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." 2>/dev/null && pwd)" || { echo "Không vào được thư mục của gói Nhịp."; echo "$MSG_QUYEN"; exit 1; }
cd "$GOI" || { echo "Không vào được $GOI."; echo "$MSG_QUYEN"; exit 1; }
if [ ! -f tools/install.mjs ] || [ ! -r tools/install.mjs ]; then
  # Có thư mục mà không đọc được tệp trong đó: thiếu quyền, không phải gói bị thiếu
  if { [ -e tools/install.mjs ] && [ ! -r tools/install.mjs ]; } || { [ -d tools ] && ! ls tools >/dev/null 2>&1; } || ! ls "$GOI" >/dev/null 2>&1; then
    echo "Không đọc được tools/install.mjs trong $GOI."
    echo "$MSG_QUYEN"
  else
    echo "Không thấy tools/install.mjs: hãy giải nén lại cả gói Nhịp rồi chạy lại Cai-dat-Nhip.command trong thư mục Nhip."
  fi
  exit 1
fi

node_ok() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' >/dev/null 2>&1; }

# Chip để chọn bản Node.js: arm64 hoặc x64. Terminal chạy qua Rosetta thì uname báo x86_64 dù máy là Apple Silicon.
chon_arch() {
  local m; m="$(uname -m)"
  if [ "$m" = "x86_64" ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = "1" ]; then m="arm64"; fi
  case "$m" in
    arm64) echo arm64 ;;
    x86_64) echo x64 ;;
    *) return 1 ;;
  esac
}

# macOS từ 13.5 trở lên (Node.js 24 không chạy trên bản cũ hơn). Không đọc được phiên bản thì coi là đủ.
macos_du() {
  local v maj min
  v="$(sw_vers -productVersion 2>/dev/null || true)"
  [ -n "$v" ] || return 0
  maj="${v%%.*}"; min="${v#*.}"; min="${min%%.*}"
  [ "$min" != "$v" ] || min=0
  case "$maj$min" in *[!0-9]*|"") return 0 ;; esac
  [ "$maj" -gt 13 ] || { [ "$maj" -eq 13 ] && [ "$min" -ge 5 ]; }
}

# TAI_LOI: vì sao tai_node thất bại, để báo đúng nguyên nhân (mang | sha | khac)
TAI_LOI="mang"
tai_node() {
  local arch base tmp line sum name dir
  TAI_LOI="mang"
  arch="$(chon_arch)" || { TAI_LOI="khac"; echo "Chip $(uname -m) chưa được hỗ trợ."; return 1; }
  base="https://nodejs.org/dist/latest-v24.x"
  tmp="$(mktemp -d)" || { TAI_LOI="khac"; echo "Không tạo được thư mục tạm."; return 1; }
  if ! curl -fsSL --connect-timeout 20 --max-time 120 --retry 2 "$base/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt"; then rm -rf "$tmp"; return 1; fi
  line="$(grep -E "node-v24\.[0-9]+\.[0-9]+-darwin-$arch\.tar\.gz\$" "$tmp/SHASUMS256.txt" | head -n 1 || true)"
  if [ -z "$line" ]; then TAI_LOI="khac"; echo "Không thấy bản Node.js 24 cho darwin-$arch."; rm -rf "$tmp"; return 1; fi
  sum="${line%% *}"
  name="${line##* }"
  echo "Đang tải $name từ nodejs.org…"
  if ! curl -fL --progress-bar --connect-timeout 20 --max-time 900 --retry 2 "$base/$name" -o "$tmp/$name"; then rm -rf "$tmp"; return 1; fi
  if [ "$(shasum -a 256 "$tmp/$name" | cut -d ' ' -f 1)" != "$sum" ]; then
    TAI_LOI="sha"
    echo "Mã SHA-256 không khớp: tệp tải về bị hỏng hoặc bị thay đổi. Không dùng tệp này."
    rm -rf "$tmp"; return 1
  fi
  tar -xzf "$tmp/$name" -C "$tmp" || { TAI_LOI="khac"; echo "Không giải nén được $name."; rm -rf "$tmp"; return 1; }
  dir="$tmp/${name%.tar.gz}"
  mkdir -p runtime || { TAI_LOI="khac"; echo "Không tạo được thư mục runtime."; rm -rf "$tmp"; return 1; }
  if ! { cp "$dir/bin/node" runtime/node && cp "$dir/LICENSE" runtime/LICENSE && chmod 755 runtime/node; }; then
    TAI_LOI="khac"
    echo "Không chép được Node.js vào thư mục runtime."
    rm -f runtime/node runtime/LICENSE; rm -rf "$tmp"; return 1
  fi
  rm -rf "$tmp"
  echo "Đã tải $name (mã SHA-256 khớp)."
}

# runtime/node có sẵn mà không chạy được (hỏng, sai chip, macOS quá cũ): xoá, để không bị chép vào bản cài
bo_runtime() { rm -f runtime/node runtime/LICENSE; }

NODE=""
LOI=""   # "mang" (không tải được) | "sha" (tải về sai mã) | "khac" | "khong-chay" (tải về mà không chạy được trên macOS này) | "macos-cu"
if [ -e runtime/node ] || [ -L runtime/node ]; then
  if [ -x runtime/node ] && node_ok runtime/node; then NODE="runtime/node"
  else echo "runtime/node không chạy được trên máy này: bỏ nó và thử cách khác."; bo_runtime; fi
fi
if [ -z "$NODE" ]; then
  if macos_du; then
    if tai_node; then
      if node_ok runtime/node; then NODE="runtime/node"
      else bo_runtime; LOI="khong-chay"; echo "Node.js vừa tải (đã kiểm SHA-256) không chạy được trên macOS $(sw_vers -productVersion 2>/dev/null || echo '?'); đã bỏ nó."; fi
    else LOI="$TAI_LOI"; fi
  else
    LOI="macos-cu"
    echo "macOS $(sw_vers -productVersion 2>/dev/null || echo '?') cũ hơn 13.5: Node.js 24 (bản trình cài tự tải) cần macOS 13.5 trở lên."
    echo "Có thể cài Node.js 22.13 trở lên tự chọn từ https://nodejs.org rồi chạy lại; trình cài sẽ dùng nó."
  fi
fi
if [ -z "$NODE" ] && command -v node >/dev/null 2>&1; then
  if node_ok "$(command -v node)"; then
    NODE="$(command -v node)"
    case "$LOI" in
      mang) echo "Không tải được Node.js (lỗi mạng): dùng Node.js trên máy ($NODE)." ;;
      sha|khac) echo "Không dùng được bản Node.js tải về (lý do ở trên): dùng Node.js trên máy ($NODE)." ;;
      khong-chay) echo "Dùng Node.js trên máy ($NODE) thay cho bản tải về." ;;
      *) echo "Dùng Node.js trên máy ($NODE)." ;;
    esac
  else
    echo "Node.js trên máy ($(command -v node)) quá cũ hoặc không chạy được: cần Node.js 22.13 trở lên."
  fi
fi
if [ -z "$NODE" ]; then
  case "$LOI" in
    mang) echo "Không tải được Node.js do lỗi mạng. Kiểm tra kết nối rồi chạy lại, hoặc cài Node.js 24 LTS từ https://nodejs.org" ;;
    sha) echo "Tệp Node.js tải về không đúng mã SHA-256 (hỏng hoặc bị thay đổi) nên không được dùng. Chạy lại sau ít phút, hoặc cài Node.js 24 LTS từ https://nodejs.org" ;;
    khac) echo "Không cài được Node.js tải về (lý do ở trên). Cài Node.js 24 LTS từ https://nodejs.org rồi chạy lại." ;;
    khong-chay) echo "Mạng không có vấn đề, nhưng Node.js 24 không chạy được trên macOS này. Cài Node.js 22.13 trở lên (bản hợp với macOS của bạn) từ https://nodejs.org rồi chạy lại." ;;
    macos-cu) echo "Cần macOS 13.5 trở lên cho Node.js 24, hoặc Node.js 22.13 trở lên cài sẵn (https://nodejs.org) rồi chạy lại." ;;
    *) echo "Không tìm được Node.js dùng được. Cài Node.js 24 LTS từ https://nodejs.org rồi chạy lại." ;;
  esac
  exit 1
fi
exec "$NODE" tools/install.mjs "$@"
