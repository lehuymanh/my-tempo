# Kế hoạch P5: Phát hành bản cài mới và dùng thật (Nhịp `v2.1.0`)

- **Ngày lập:** 2026-12-08
- **Mốc nền:** `main` tại `8e16ef5` (PR #21: cài, mở, gỡ đơn giản trên Windows và macOS). Bản phát hành mới nhất vẫn là `v2.0.0` (bản cũ: cửa sổ đen chạy suốt, chỉ có gói Windows).
- **Nối tiếp:** `docs/luu-tru/ke-hoach-v5-hoan-thien-thuc-te.md` (P1–P4). Liên quan: `docs/luu-tru/ke-hoach-v4-gop-noi-viet.md` (tồn đọng mục 10.6), `docs/agent/noi-viet.md`, `docs/agent/sua-ma.md`, `tools/install-e2e.mjs`, `.github/workflows/kiem-thu-cai-dat.yml`, `.github/workflows/dong-goi-windows.yml`.

---

## 1. Hiện trạng sau PR #21

| Phần | Trạng thái | Đã kiểm trên |
| --- | --- | --- |
| Cài Windows (`Cai-dat-Nhip.cmd`, gói kèm Node.js; thiếu thì tự tải, kiểm SHA-256) | xong | máy Windows của GitHub Actions |
| Cài macOS (`bash Cai-dat-Nhip.command`, tự tải Node.js, ứng dụng trong `~/Applications`) | xong | máy Mac chip Apple của GitHub Actions |
| Mở bằng biểu tượng, máy chủ ẩn, tự tắt khi đóng mọi trang (chờ bộ máy Nói & Viết rảnh) | xong | Windows, macOS, Linux |
| Gỡ: Cài đặt → Ứng dụng (Windows) hoặc ứng dụng gỡ (macOS); giữ dữ liệu học hoặc gỡ sạch vào Thùng rác | xong | Windows, macOS |
| Cài Nói & Viết | **còn thủ công**: nhấp đúp `Cai-dat-Noi-Viet.cmd`; trên Mac gõ lệnh trong Terminal | Windows, macOS |
| Phát hành bản mới cho người dùng | **chưa**: cần tag mới | — |
| Thử trên máy thật của người học | **chưa** | — |
| Mac chip Intel | **chưa kiểm** | — |

Còn sót từ trước: 6 nhánh đã merge trên GitHub chưa xoá (`claude/optimistic-gates-nus5j6`, `docs/swarm-antigravity`, `feat/g5a-noi-viet`, `feat/0.8-autograde-duolingo`, `feat/2.0-nhip`, `fix/ci-setup-uv`). Phiên agent không được phép xoá nhánh, nên người học xoá tay; nên bật **Settings → General → Automatically delete head branches** (hiện đang tắt) để GitHub tự xoá nhánh sau khi merge.

## 2. Mục tiêu P5

1. Người học tải được bản cài mới cho cả Windows lẫn macOS từ trang Releases.
2. Cài Nói & Viết bằng **một nút** trong ứng dụng, không còn tệp `.cmd` hay lệnh Terminal.
3. Các phần khác của ứng dụng không gặp lại hai loại lỗi PR #21 đã tìm ra (PowerShell nạp nhầm module, chạy dưới Rosetta).
4. Tài liệu kế hoạch, bộ nhớ swarm và prompt phiên sau khớp với thực tế.

## 3. Các chặng

### P5.0: Phát hành `v2.1.0` (làm ngay sau khi duyệt kế hoạch này)

**Vì sao `2.1.0`, không phải `2.0.1`:** PR #21 thêm tính năng mới (gói macOS, mở bằng biểu tượng, tự tắt, gỡ qua Cài đặt → Ứng dụng), không chỉ sửa lỗi. Theo quy ước phiên bản ngữ nghĩa, thêm tính năng thì tăng số giữa.

Việc làm (một PR nhỏ; CI xanh thì merge, rồi gắn tag):

1. `package.json`: `2.0.0` → `2.1.0` (tên gói đi theo phiên bản: `Nhip-2.1.0-windows-x64.zip`, `Nhip-2.1.0-macos.zip`).
2. `CHANGELOG.md`: đổi mục "Chưa phát hành" thành `## [2.1.0] — 2026-12-08`.
3. `README.md`: tiêu đề và mục "Điểm nổi bật" theo `v2.1.0`.
4. `tools/tests/p4-marker-backup-release.test.mjs`: bỏ so cứng `2.0.0`, thay bằng kiểm phiên bản trong `package.json` có mục tương ứng trong `CHANGELOG.md`, để lần phát hành sau không phải sửa test.
5. `.github/workflows/dong-goi-windows.yml`: nếu bản phát hành đã có (người học tạo tag qua trang Releases), tải gói lên bằng `gh release upload --clobber` thay vì báo lỗi ở `gh release create`. Nhờ vậy cả hai cách phát hành ở bước 7 đều ra đủ hai gói.
6. Kế hoạch này vào cùng PR, kèm liên kết từ `docs/luu-tru/ke-hoach-v5-hoan-thien-thuc-te.md` mục 3 và bảng "Đọc thêm" của `AGENTS.md`.
7. Gắn tag `v2.1.0` trên `main` → workflow chạy `npm run check`, đóng gói Windows (kèm Node.js) và macOS, tạo bản phát hành kèm tệp `.sha256`. Nếu phiên agent không được phép đẩy tag, người học bấm **Releases → Draft a new release → Choose a tag: gõ `v2.1.0` (Create new tag on publish), Target `main` → Publish release**; workflow tự gắn hai gói vào bản phát hành đó (nhờ bước 5).
8. Chạy tay workflow "Kiểm thử cài đặt" (`workflow_dispatch`) trên `main` sau khi merge, vì PR P5.0 không chạm đường dẫn nào trong bộ lọc của workflow đó.

**Tiêu chí xong:** trang Releases có `v2.1.0` với `Nhip-2.1.0-windows-x64.zip`, `Nhip-2.1.0-macos.zip` và hai tệp `.sha256`; `npm run check` xanh trên commit được gắn tag; "Kiểm thử cài đặt" xanh trên Windows và macOS.

**Ngay sau khi phát hành (người học):** cài thử một lần trên PC Windows và MacBook theo mục "Bắt đầu" của `huong-dan.html`. Gặp lỗi thì báo lại để vá thành `v2.1.1`. Muốn thử trước khi phát hành chính thức thì gắn tag `v2.1.0-rc.1`: workflow tự đánh dấu "Pre-release" cho tag có dấu `-`.

### P5.0b: Sửa lỗi audit Nói & Viết (bản `v2.1.1`)

Audit ngày 2026-12-08: chạy Nhịp thật kèm bộ máy trên dữ liệu thử, làm bài Speaking và Writing bằng micro giả, chấm một bài Writing qua MCP `toeic-speaking` theo prompt của ứng dụng và skill `toeic-coach`, kèm rà mã. Tám lỗi đã sửa (nhánh `claude/sua-noi-viet-*`, test `tools/tests/sw-sua-loi-audit.test.mjs` và pytest mới trong `engine/tests/`):

1. Bấm đúp "Bắt đầu" tạo hai lượt làm (Writing, Speaking).
2. Tải bản ghi Speaking lỗi thì mất bản ghi: thêm nút "Thử tải lại".
3. Câu phân tích hỏng làm bài kẹt "Đang phân tích" mãi: thêm trạng thái "Lỗi phân tích" (`failed_count`).
4. Trang xem lại dựng lại khối chấm mỗi lần vẽ lại, xoá lượt chấm tự động đang chạy.
5. Poll dừng hẳn sau một lần lỗi thoáng qua.
6. Lịch sử chỉ hiện 50 lượt.
7. Lời bộ chấm hiện "..".
8. Câu chữ "Mở bằng Nhip.cmd", "cửa sổ Nhip.cmd" còn sót sau khi đổi sang mở bằng biểu tượng.

Quyết định của người học trong đợt này:
- **Khi phân vân giữa hai mức điểm liền kề: chọn mức thấp hơn**, giống skill `toeic-coach` (trước đây ứng dụng giữ điểm và hạ độ tin cậy). Prompt Writing có thêm mục quy tắc ưu tiên hơn skill như prompt Speaking.
- **Giữ công thức quy đổi 0–200 của ứng dụng**, nhưng ghi đúng nguồn. Đã kiểm theo *TOEIC Speaking and Writing Score User Guide* (ETS, 2025): thang từng câu khớp ứng dụng; điểm báo cáo 0–200, bước 10; ETS không công bố bảng quy đổi, chỉ nói quy đổi từ "tổng điểm thô có trọng số" và câu khó đóng góp nhiều hơn, nên phép cộng tuyến tính chỉ là ước tính thô; sai số chuẩn khoảng 11 điểm (Speaking) và 15 điểm (Writing); Writing có bảng 9 cấp riêng. Trang IIG Việt Nam chỉ mô tả chung (thang 0–200, 8 và 9 cấp độ), không có cách tính. Cùng điểm từng câu, ứng dụng cho cao hơn bộ ước tính của skill khoảng 30–40 điểm (ví dụ Writing toàn điểm 3: 160–180 so với 120–150).

Để người học quyết sau: hiện bảng 9 cấp Writing (hiện chỉ Speaking có cấp); khoảng ±10 hẹp hơn sai số chuẩn của Writing (±15); hai điểm lệch còn lại với skill (luật "lặp đề thì 1 điểm" cho Q5–10; chấm phát âm Câu 1–2 khi chưa có mô hình âm vị).

### P5.1: Nút "Cài Nói & Viết" trong ứng dụng

**Hiện tại:** khi bộ máy chưa cài, trang `#/sw` chỉ có hướng dẫn và nút "Chép lệnh" (`js/features/sw.js`). Người học phải tự chạy `Cai-dat-Noi-Viet.cmd` hoặc `bash ~/Nhip/Cai-dat-Noi-Viet.command`.

**Thiết kế:**
- **Máy chủ:** `POST /api/sw-install`, qua đủ các kiểm tra Host, Origin, cookie và `X-Nhip` như mọi `/api/*`. Mỗi lúc chỉ chạy một lượt cài; đang cài thì trả 409. Máy chủ chạy đúng các tệp cài đã kiểm thử: Windows `Cai-dat-Noi-Viet.cmd` (cửa sổ ẩn, không chờ phím), macOS `tools/mac/cai-noi-viet.sh`, Linux `uv sync --locked --no-dev` trong `engine/`. Từng dòng tiến độ gửi qua kênh SSE `/api/events` (sự kiện `sw-install`); xong thì gọi `engine.probe()` để bộ máy tự khởi động. Nhật ký lưu ở `du-lieu/nhat-ky/cai-noi-viet.log`.
- **Giao diện `#/sw`:** nút **Cài Nói & Viết**, kèm dòng ghi rõ "tải uv và Python 3.12 từ Internet" cùng dung lượng và thời gian ước tính (đo trên CI khi làm). Có thanh tiến độ và vài dòng nhật ký cuối; lỗi thì hiện lý do và nút "Thử lại". Hướng dẫn thủ công cũ chuyển vào mục "Cách khác", cho máy chặn tải.
- **Tự tắt (`--tu-tat`):** lượt cài đang chạy tính là bận, máy chủ không tự tắt giữa chừng.

**An toàn:** chỉ chạy các tệp cài nằm trong thư mục Nhịp, đường dẫn cố định, không nhận tham số từ trang; không mở cổng ra mạng. Chỉ tải từ mạng khi người học bấm nút. `AGENTS.md` yêu cầu hỏi trước khi thêm dịch vụ mạng: duyệt mục này là đồng ý cho cách bấm-để-tải đó.

**Kiểm chứng:** test máy chủ với tệp cài giả (thành công, lỗi, bấm hai lần, thiếu cookie, thiếu `X-Nhip`, tự tắt chờ lượt cài); test giao diện trong `vm`; `tools/features-e2e.py` thêm bước bấm nút cài trên bản cài thật; workflow "Kiểm thử cài đặt" thay bước chạy `Cai-dat-Noi-Viet` bằng bấm nút, trên cả Windows và macOS; cập nhật `huong-dan.html` và lời dẫn trong ghi chú phát hành.

### P5.2: Bền vững với PowerShell và Mac chip Intel

- Ba chỗ còn gọi `powershell.exe` với nguyên biến môi trường thừa hưởng: `tools/lib/audio.mjs` (giọng Windows), `tools/lib/spell.mjs` (kiểm chính tả), `tools/lib/win.mjs` (chuyển tệp Office cũ). Cả ba dùng chung một hàm bỏ `PSModulePath`. Hàm này hiện được chép ở ba nơi (`tools/install.mjs`, `tools/lib/dialog.mjs`, `tools/install-e2e.mjs`); gom về `tools/lib/powershell.mjs` để chỉ còn một bản.
- Workflow "Kiểm thử cài đặt" thêm một lượt trên Mac chip Intel (nhãn máy Intel GitHub còn cung cấp, hiện là `macos-15-intel`; kiểm lại khi làm). Lượt này chỉ chạy tay hoặc khi gắn tag, không chạy mỗi PR: với kho riêng tư, mỗi phút máy Mac tính bằng 10 phút máy Linux.
- **Tiêu chí:** có test đơn vị cho hàm bỏ `PSModulePath`; trên CI Windows, kiểm chính tả và giọng Windows chạy được từ một tiến trình mở bằng PowerShell 7; "Kiểm thử cài đặt" xanh trên Mac Intel.

### P5.3: Đồng bộ tài liệu

- `docs/luu-tru/ke-hoach-v5-hoan-thien-thuc-te.md`: sửa dòng "Mốc nền" (P4 đã merge qua PR #20, không còn "trên nhánh `feat/p4-marker-backup-v2`"), thêm mục "Cài, mở, gỡ đơn giản (PR #21)".
- `docs/swarm/BO-NHO.md`: bỏ ghi chú "chưa đẩy tag `v2.0.0`"; thêm dòng nhật ký PR #21 và các bài học: `PSModulePath` thừa hưởng từ PowerShell 7, ứng dụng dạng script chạy dưới Rosetta, chờ tệp `.cong` biến mất rồi mới gỡ, `Expand-Archive` hỏng khi mở từ PowerShell 7.
- `docs/luu-tru/PROMPT-PHIEN-TIEP-THEO.md`: thêm prompt sẵn dùng cho P5.1–P5.4, bỏ phần đã xong.
- `docs/luu-tru/ke-hoach-v4-gop-noi-viet.md` mục 10.6: đánh dấu mục đã xong, chuyển mục còn lại sang P5.4.

### P5.4: Công cụ kiểm tra cho Nói & Viết (tồn đọng v4 mục 10.6)

- Eval chấm bài Nói & Viết với `claude` giả (`engine/tests/fake_claude.py` đã có): một kịch bản trong `tools/evals/` kiểm agent chấm đúng quy trình `docs/agent/noi-viet.md`.
- Hook `PostToolUse` chạy `ruff check` khi sửa tệp trong `engine/`, giống hook `content.mjs hook` cho `content/`.
- Kiểm lượt chấm `claude -p` đang chạy kết thúc ra sao khi máy chủ bị tắt hẳn (tắt máy, đóng tiến trình). Trường hợp tự tắt khi bận đã được chặn.

## 4. Để sau, cần người học quyết

| Việc | Lợi ích | Chi phí, lý do để sau |
| --- | --- | --- |
| Ký số gói cài (Windows Authenticode; Apple Developer ID kèm notarization) | Hết cảnh báo SmartScreen; trên Mac mở ứng dụng tải về không bị chặn | Chứng chỉ trả phí (Apple Developer 99 USD/năm; chứng chỉ ký mã Windows); phải giữ khoá bí mật trong GitHub Secrets |
| Hiệu ứng chuyển trang và cài đặt "Hiệu ứng" (G8, kế hoạch v4) | Giao diện mượt hơn | Ít giúp tăng điểm TOEIC |
| Gói từ điển offline đầy đủ (A3, kế hoạch v3) | Tra nghĩa hoàn toàn không cần mạng | Tệp 15–35 MB, mỗi máy tự dựng, thêm điều khoản giấy phép CC BY-SA |
| Báo "có bản mới" trong ứng dụng | Người học biết khi nào nên cập nhật | Phải gọi mạng; kho riêng tư nên không đọc được trang Releases nếu không đăng nhập |

## 5. Thứ tự và cách làm

1. **P5.0** ngay sau khi duyệt: một PR nhỏ → CI xanh → merge → tag `v2.1.0` (hoặc người học bấm Publish trên trang Releases).
2. Người học cài thử `v2.1.0` trên máy thật; có lỗi thì vá thành `v2.1.1` trước khi làm tiếp.
3. **P5.1** (một PR), rồi **P5.2 + P5.3** (một PR), rồi **P5.4**. Mỗi PR: `npm run check` (thêm `-- --engine` khi chạm `engine/`), `node tools/install-e2e.mjs` trên máy phát triển, workflow "Kiểm thử cài đặt" xanh trên Windows và macOS, chạy `node tools/content.mjs clean` trước khi báo xong.
4. Phát hành `v2.2.0` khi xong P5.1–P5.2, để người học dùng được nút cài Nói & Viết.

## 6. Cần người học duyệt

Đã duyệt ngày 2026-12-08 (người học trả lời "duyệt"):

- [x] Phiên bản `v2.1.0`.
- [x] Phát hành ngay sau P5.0, trước khi thử trên máy thật. Kiểm thử cài đặt macOS của PR #22 bị GitHub huỷ hai lần vì thiếu máy Mac; người học chọn merge và phát hành ngay (mã cài đặt giống hệt commit đã qua macOS), kiểm lại macOS trên `main` khi GitHub có máy.
- [x] P5.1: cho phép nút "Cài Nói & Viết" tải uv và Python từ Internet khi người học bấm.
- [x] Thứ tự P5.1 → P5.2 + P5.3 → P5.4.
