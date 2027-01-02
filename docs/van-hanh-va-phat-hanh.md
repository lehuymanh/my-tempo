# Vận hành, Kiểm thử & Phát hành — Nhịp

Hướng dẫn thao tác (**How-to**) cho người duy trì dự án và AI agent. Kiến trúc tổng thể: [`ARCHITECTURE.md`](../ARCHITECTURE.md). Chi tiết bộ cài: [`docs/kiem-thu-cai-dat.md`](kiem-thu-cai-dat.md).

## 1. Chạy phát triển cục bộ

- **Yêu cầu:** Node.js **≥ 22.13** cho chế độ máy chủ SQLite (`tools/server.mjs`), **≥ 18** cho CLI (`tools/content.mjs`); Python 3.12 + `uv` nếu chạy/kiểm bộ máy Nói & Viết (`engine/`).
- **Chế độ máy chủ (cách ly dữ liệu cá nhân):** `node tools/server.mjs --data .tmp/du-lieu --port 5181`
- **Chế độ web tĩnh xem nhanh:** `node tools/serve.mjs` (http://localhost:5173) hoặc mở trực tiếp `index.html` (`file://`).
- **Cài môi trường `engine/`:** `cd engine; uv sync --locked` (Windows người học: `Cai-dat-Noi-Viet.cmd`; macOS: `tools/mac/cai-noi-viet.sh`).

## 2. Ma trận kiểm thử (từ nhanh tới đầy đủ)

| Cấp độ | Lệnh / Workflow | Khi nào chạy |
| --- | --- | --- |
| Lặp nhanh | `node --test tools/tests/<tệp>.test.mjs` · `node --test tools/test.mjs` | Trong lúc sửa mã/test |
| Đồng bộ Spec | `node --test tools/tests/spec.test.mjs` | Khi sửa tài liệu Khu 1, `server.mjs`, `js/core/` |
| Cổng bắt buộc | `npm run check` (`npm run check -- --engine` khi sửa `engine/`) | Kết thúc mọi PR/sửa mã (CI đặt `CI=true` nên luôn chạy pytest + ruff) |
| Giao diện PC (26 cỡ) | Đủ bộ: Windows `engine/.venv/Scripts/python.exe tools/ui-smoke.py --file-mode` · macOS/Linux `engine/.venv/bin/python tools/ui-smoke.py --file-mode` *(nhanh: `--profile core`)* · `tools/features-e2e.py`. **Nhẹ (chỉ `playwright` + `greenlet`, không tải `librosa`/Whisper):** PowerShell `$env:UV_PROJECT_ENVIRONMENT='../.tmp/venv-ui'; uv sync --project engine --locked --only-group ui; $ok = $LASTEXITCODE -eq 0; Remove-Item Env:UV_PROJECT_ENVIRONMENT; if ($ok) { .tmp/venv-ui/Scripts/python.exe tools/ui-smoke.py --file-mode }` · bash `UV_PROJECT_ENVIRONMENT=../.tmp/venv-ui uv sync --project engine --locked --only-group ui && .tmp/venv-ui/bin/python tools/ui-smoke.py --file-mode` *(không chạy `--only-group ui` đè vào `engine/.venv` để tránh xoá `fastapi`/`pytest` của Nói & Viết; máy chưa có Chrome/Edge chạy thêm `-m playwright install chromium`; `node tools/content.mjs clean` xoá `.tmp/` nên sau khi `clean` cần `uv sync` lại)* | Khi sửa `js/`, `css/`, `index.html` *(bản sạch chưa có `content/sessions/` thì chép `content/examples/*` vào `content/sessions/` rồi `npm run build` trước)* |
| Eval harness | `node tools/evals/grade.mjs selftest` + kịch bản mù `S1`/`S4`/`S7` ([`tools/evals/README.md`](../tools/evals/README.md)) | Sau khi sửa `AGENTS.md`, `docs/agent/`, skill, `tools/content.mjs` |
| Bộ cài & báo thức | `node tools/install-cases-e2e.mjs` (an toàn trong `.tmp/install-cases`) · [`kiem-thu-cai-dat.yml`](../.github/workflows/kiem-thu-cai-dat.yml) · [`bao-thuc-windows.yml`](../.github/workflows/bao-thuc-windows.yml) | Đổi bộ cài, đóng gói, máy chủ, Nói & Viết hoặc báo thức |

CI chính cho PR vào `main`: [`.github/workflows/kiem-tra.yml`](../.github/workflows/kiem-tra.yml) (Windows + Ubuntu: `npm run check`, 4 test thật trên Windows, `ui-smoke.py` **không kèm `--file-mode`** và `features-e2e.py` trên Ubuntu).

## 3. Quy trình phát hành (Release)

1. Cập nhật đồng bộ **4 tệp phiên bản** (canh bởi `tools/tests/version.test.mjs`):
   - [`package.json`](../package.json) (`version`)
   - [`js/core/namespace.js`](../js/core/namespace.js) (`TA.version`)
   - [`CHANGELOG.md`](../CHANGELOG.md) (mục `## [x.y.z]`)
   - [`docs/ke-hoach.md`](ke-hoach.md) (bảng Phiên bản & Trạng thái)
2. Chạy `npm run check` đạt trên nhánh việc, mở PR theo [`.github/pull_request_template.md`](../.github/pull_request_template.md) và gộp vào `main`.
3. **Kiểm tay TRƯỚC khi gắn tag công bố:** dựng gói thử bằng *Run workflow* trên nhánh (hoặc gắn tag Pre-release `vX.Y.Z-rc.1`) rồi thực hiện danh sách kiểm tay tại [`docs/kiem-thu-cai-dat.md`](kiem-thu-cai-dat.md#kiểm-tay-trước-khi-phát-hành) *(đẩy tag `vX.Y.Z` sẽ tạo GitHub Release công khai ngay, không có `--draft`)*.
4. Gắn và đẩy tag `vX.Y.Z`:
   - [`.github/workflows/dong-goi-windows.yml`](../.github/workflows/dong-goi-windows.yml) chạy `npm run check`, đóng gói `Nhip-Setup-*.exe`, `Nhip-*-windows-x64.zip`, `Nhip-*-macos.zip` + 3 tệp `.sha256`, rồi chạy `tools/setup-e2e.mjs`.
   - Cổng macOS: `tra-mac` tìm lượt `kiem-thu-cai-dat.yml` đã đạt **cùng cây tệp (`.tree.sha`)**; nếu chưa có thì `kiem-mac` chạy `tools/install-e2e.mjs` trên `macos-15`.
   - `phat-hanh` tạo hoặc gắn các gói vào GitHub Release tương ứng.

## 4. Năm ca xử lý sự cố thường gặp

1. **Cổng `5180` đang bận:** `tools/launch.mjs` tự dò dải `5180..5189`. Khi chạy bản dev thủ công, truyền `--port 5181`.
2. **Lỗi `EPERM` trên Windows khi xoá thư mục SQLite trong test:** luôn gọi `h?.db?.close()` trong `finally` trước khi `fs.rmSync(..., { recursive: true, force: true, maxRetries })`.
3. **PowerShell 5.1 làm hỏng tiếng Việt UTF-8 hoặc mất đối số `claude -p`:** chạy `tools/content.mjs` và `tools/evals/grade.mjs` qua Git Bash, hoặc truyền dữ liệu qua stdin (`-`) / tệp tạm.
4. **`engine/.venv` thiếu `pytest`/`ruff` (khi cài bằng `--no-dev`) hoặc môi trường chưa đồng bộ:** cần kết nối mạng tới PyPI lần đầu rồi chạy `cd engine; uv sync --locked --inexact --group dev`.
5. **`kiem-mac` bị huỷ vì GitHub hết runner macOS:** mở trang lượt chạy và bấm **Re-run failed jobs** (`gh run rerun <id> --failed`, gói đã dựng được giữ trong artifact). Chỉ dùng input `bo-qua-mac` khi đã tự thử bản cài trên máy Mac thật.
