#!/bin/bash
# Cài bộ máy Nói & Viết (Python 3.12, engine/.venv) trên macOS; Cai-dat-Noi-Viet.command trong thư mục Nhịp gọi tệp này.
# Như Cai-dat-Noi-Viet.cmd của Windows: chưa có uv thì tải uv bản ghim từ bản phát hành chính thức trên GitHub, kiểm SHA-256
# rồi mới dùng (không chạy script tải từ mạng), rồi `uv sync --locked --no-dev --extra youtube` trong engine/ (uv tự tải
# Python 3.12; phần youtube: yt-dlp, deno, P6.1). Xong quay lại Nhịp, bấm "Kiểm tra lại" ở mục Nói & Viết.
set -euo pipefail
NHIP="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
if [ ! -f "$NHIP/engine/pyproject.toml" ]; then
  echo "Không thấy thư mục engine/ trong thư mục Nhịp ($NHIP)."
  exit 1
fi

# Thư viện trong engine/uv.lock (onnxruntime, numba, llvmlite) chỉ có bản cho Mac chip Apple chạy macOS 14 trở lên: báo ngay,
# không để uv tải Python rồi mới hỏng ở bước giải phụ thuộc với lỗi khó hiểu.
check_mac() {
  local m; m="$(uname -m)"
  if [ "$m" = "x86_64" ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = "1" ]; then m="arm64"; fi
  if [ "$m" != "arm64" ]; then
    echo "Bộ máy Nói & Viết cần Mac chip Apple (M1 trở lên). Máy này là $m (Mac Intel): thư viện chấm phát âm chưa có bản cho Mac Intel."
    echo "Các phần khác của Nhịp vẫn dùng bình thường."
    return 1
  fi
  local v; v="$(sw_vers -productVersion 2>/dev/null || echo 0)"
  local major="${v%%.*}"
  case "$major" in ''|*[!0-9]*) major=0 ;; esac
  if [ "$major" -lt 14 ]; then
    echo "Bộ máy Nói & Viết cần macOS 14 (Sonoma) trở lên; máy đang chạy macOS $v. Cập nhật macOS rồi chạy lại."
    return 1
  fi
}
if [ "${NHIP_BO_QUA_KIEM_MAY:-}" != "1" ]; then check_mac || exit 1; fi

# uv được ghim và SHA-256 từng tệp, đối chiếu từ tệp .sha256 của bản phát hành và API GitHub (giống Cai-dat-Noi-Viet.cmd)
UV_VERSION="0.12.20"
UV_SHA256_ARM64="848fdeb602ff1a1baacd4f6c8b7bdc6cf1ad026a6d9cf59475fda17c179743ca"
UV_SHA256_X64="ac54283d211fd77cdc152b67606dbaf6406ff4ab03f3af4ae99468fa8e887141"

find_uv() {
  UV=""
  for c in "$(command -v uv 2>/dev/null || true)" "$HOME/.local/bin/uv" "$HOME/.cargo/bin/uv" /opt/homebrew/bin/uv /usr/local/bin/uv; do
    if [ -n "$c" ] && [ -x "$c" ]; then UV="$c"; return; fi
  done
}

install_uv() {
  local target sha
  local m; m="$(uname -m)"
  # Terminal chạy qua Rosetta thì uname báo x86_64 dù máy là Apple Silicon
  if [ "$m" = "x86_64" ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = "1" ]; then m="arm64"; fi
  case "$m" in
    arm64) target="aarch64-apple-darwin"; sha="$UV_SHA256_ARM64" ;;
    x86_64) target="x86_64-apple-darwin"; sha="$UV_SHA256_X64" ;;
    *) echo "Máy $m chưa có bản uv ghim sẵn."; return 1 ;;
  esac
  local tmp; tmp="$(mktemp -d)" || { echo "Không tạo được thư mục tạm."; return 1; }
  local name="uv-$target.tar.gz"
  echo "Chưa có uv: đang tải uv $UV_VERSION từ GitHub và kiểm SHA-256…"
  if ! curl -fsSL --connect-timeout 20 --max-time 900 --retry 2 "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/$name" -o "$tmp/$name"; then rm -rf "$tmp"; return 1; fi
  local got; got="$(shasum -a 256 "$tmp/$name" | awk '{print $1}')"
  if [ "$got" != "$sha" ]; then
    echo "SHA-256 không khớp ($got), không dùng tệp tải về."
    rm -rf "$tmp"; return 1
  fi
  # set -e không có tác dụng trong hàm gọi từ "|| true": mỗi bước tự kiểm tra
  tar -xzf "$tmp/$name" -C "$tmp" || { echo "Không giải nén được $name."; rm -rf "$tmp"; return 1; }
  mkdir -p "$HOME/.local/bin" || { echo "Không tạo được $HOME/.local/bin."; rm -rf "$tmp"; return 1; }
  install -m 755 "$tmp/uv-$target/uv" "$tmp/uv-$target/uvx" "$HOME/.local/bin/" || { echo "Không chép được uv vào $HOME/.local/bin."; rm -rf "$tmp"; return 1; }
  rm -rf "$tmp"
  echo "Đã cài uv vào $HOME/.local/bin (SHA-256 khớp)."
}

find_uv
if [ -z "$UV" ]; then
  install_uv || true
  find_uv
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
