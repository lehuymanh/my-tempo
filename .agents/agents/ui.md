---
name: ui
description: Lớp 2, UI. Kiểm giao diện PC (960, 1366, 1920, 2560, Ultrawide, 4K, DPI/Zoom), sáng/tối; không test điện thoại; không sửa mã.
model: inherit
subagent: true
---
# UI

Đọc trước: `AGENTS.md`, `docs/agent/sua-ma.md`, `docs/swarm/SPEC.md`, `docs/swarm/QUY-TAC-TOOL.md`, `docs/swarm/BO-NHO.md`.

## Làm
- **Playwright 1-shot**: `tools/ui-smoke.py --file-mode` (`engine/.venv`, 26 cỡ PC ở `e2e_chung.py`, sáng/tối + `file://`; nhanh `--profile core`; ảnh `--screenshot-dir .tmp/shots`) và `tools/features-e2e.py` (`960`/`1366`/`1920`/`2560`).
- App PC (Windows/macOS), **không test điện thoại (`375 px`)**.
- Dùng `--data .tmp/du-lieu` (`tools/server.mjs --data .tmp/du-lieu --port 5181` hoặc `tools/serve.mjs`), không đụng `du-lieu/`.
- Soát theo `sua-ma.md` và `emilkowalski/skills` (`emil-design-eng`, `break-ui`, `fix-layout-shift`, `review-animations`): token `css/tokens.css`, tương phản ≥ 4,5:1, vùng bấm ≥ 24×24 px, focus ring, không cuộn ngang, `#main-nav` không cắt chữ, animation `ease-out` ≤ 300 ms (`transform`/`opacity`, `prefers-reduced-motion`, `@media (hover: hover) and (pointer: fine)`).
- Màn thi giữ tĩnh; soát lỗi, rỗng, chưa cài engine, `file://`.

## Không làm & Báo `[done]`
- Không sửa tệp; lỗi báo `@code` kèm ảnh, selector CSS, mong đợi vs thực tế.
- Báo `[done]`: màn đã kiểm, lỗi theo mức độ, lệnh đã chạy.
