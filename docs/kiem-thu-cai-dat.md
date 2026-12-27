# Kiểm thử bộ cài Nhịp trên Windows và macOS

Bảng này liệt kê mọi tình huống cài đặt cần giữ được, cái nào máy tự kiểm (ở đâu, trên máy nào) và cái nào phải kiểm tay
trước khi phát hành. Lỗi đã biết của bộ cài: `docs/thu-nghiem/2026-12-16-persona/ket-qua.md`, mục Bộ cài.

## Ba lớp kiểm thử

| Lớp | Chạy khi nào | Máy | Tệp |
| --- | --- | --- | --- |
| 1. `npm run check` | Mọi PR (`kiem-tra.yml`) và trên máy người phát triển | Ubuntu, Windows | `tools/tests/install*.test.mjs`, `tools/tests/cai-dat-tinh-huong.test.mjs`; sau đó Windows chạy thật bốn test PowerShell, Thùng rác, tên 8.3, OCR (`NHIP_TEST_WINDOWS=1`), Ubuntu chạy `tools/ui-smoke.py` và `tools/features-e2e.py` |
| 2. Máy thật trên GitHub Actions | PR vào main đổi phần cài đặt, đóng gói, máy chủ, Nói & Viết; hoặc chạy tay (`kiem-thu-cai-dat.yml`) | Windows Server 2022, 2025, Windows 11 ARM64; macOS 15, 26 (Apple Silicon), macOS 15 Intel | job `cai-dat`: `tools/install-e2e.mjs` (luồng chính); job `tinh-huong`: `tools/install-cases-e2e.mjs`; job `trinh-cai-mot-tep`: `tools/setup-e2e.mjs` |
| 2b. Báo thức chạy thật | PR vào main đổi phần báo thức; hoặc chạy tay (`bao-thuc-windows.yml`) | Windows Server 2022, 2025, Windows 11 ARM64 | `tools/bao-thuc-e2e.mjs`: đặt lịch, reo, không cướp bàn phím, bấm nút, Học ngay, gỡ lịch. Máy không có loa nên không nghe được nhạc |
| 3. Kiểm tay | Trước mỗi bản phát hành, trên máy người dùng thật | Windows 10, Windows 11, Mac Apple Silicon, Mac Intel | Danh sách cuối trang |

Job `cai-dat` (luồng chính, mỗi máy): đóng gói, giải nén bằng công cụ của hệ điều hành, cài như nhấp đúp, mở bằng lối tắt hay
ứng dụng, kiểm tính năng qua trình duyệt thật, cài Nói & Viết, cài đè khi đang mở, cập nhật, gỡ, cài lại, gỡ sạch.

Job `tinh-huong` (mỗi máy, mã tình huống trong ngoặc): gói tải từ mạng (`tai-ve`), Node.js cũ trên PATH (`node-cu`), `node.cmd` trên PATH (`node-cmd`, Windows), nâng cấp từ
bản phát hành trước (`nang-cap`), cài đầu dừng giữa chừng (`cai-do`), ổ gần đầy (`o-nho`), proxy (`proxy`), tài khoản thường
(`khong-quan-tri`), máy chưa hỗ trợ Nói & Viết (`noi-viet-chip`).

## Bảng tình huống

Ký hiệu: **tự động** (lớp 1 hoặc 2), **tay** (lớp 3), ▲ lỗi đã biết (máy vẫn chạy, báo khi đã sửa). CAI-1, CAI-2, CAI-4, CAI-5 đã sửa ở PR #60 (bản 2.5.0). Phần còn lại của CAI-1 (gỡ thư mục cài dở kiểu cũ) đã sửa ở PR #63, cũng vào bản 2.5.0.

| Tình huống | Windows | macOS | Tự động ở đâu | Kiểm tay |
| --- | --- | --- | --- | --- |
| Cài lần đầu từ gói zip | tự động | tự động | `cai-dat` trên mọi máy | Nhấp đúp thật trong Explorer, Finder (máy CI chạy lệnh thay cho nhấp đúp) |
| Mở bằng lối tắt Desktop, Start Menu / ứng dụng trong ~/Applications | tự động | tự động | `cai-dat`, `tinh-huong tai-ve` | Biểu tượng hiện đúng, ghim Taskbar, Dock |
| Cập nhật lên bản mới, cài đè khi Nhịp đang mở | tự động | tự động | `cai-dat` | |
| Nâng cấp từ bản phát hành trước, dữ liệu học còn | tự động | tự động | `tinh-huong nang-cap` (nhánh `release/*` mới nhất) | Nâng cấp từ bản rất cũ người dùng còn giữ |
| Cập nhật bị dừng giữa chừng (mất điện, ổ đầy) | tự động | tự động | `cai-dat-tinh-huong.test.mjs` | |
| Cài lần đầu bị dừng giữa chừng, chạy lại trình cài | tự động | tự động | `cai-dat-tinh-huong.test.mjs`, `cai-dat-sua-loi.test.mjs`, `tinh-huong cai-do` | Thư mục cài dở do trình cài 2.4.0 trở về trước để lại: trình gỡ nhận và gỡ được (PR #63), chạy lại trình cài cũng cài tiếp được |
| Gỡ giữ dữ liệu, gỡ sạch (dữ liệu vào Thùng rác), cài lại | tự động | tự động | `cai-dat`; Nhip-Setup.exe: `trinh-cai-mot-tep` | Gỡ từ Cài đặt → Ứng dụng (Windows) |
| Gỡ khi tệp đang bị khoá | tự động | không áp dụng | `trinh-cai-mot-tep` | |
| Gỡ lịch báo thức khỏi Windows: sau khi tắt Nhịp, trước khi xoá tệp; cả khi thư mục cài không còn; chỉ lịch trỏ đúng thư mục này; dọn hồ sơ trình duyệt của báo thức | tự động | không áp dụng | `bao-thuc-lich.test.mjs` (Task Scheduler giả), `setup-iss.test.mjs`; Windows thật: `setup-e2e.mjs`, `install-e2e.mjs` đặt lịch thật rồi gỡ, kiểm không còn lịch | Cài đè và `--chi-tat` không gỡ lịch. Gỡ dở rồi mở Nhịp: lịch tự đặt lại. Chưa thử tay: ngôn ngữ Windows khác tiếng Anh |
| Cổng 5180 đang bị chương trình khác giữ | tự động | tự động | `cai-dat-sua-loi.test.mjs` (máy chủ thật gặp cổng bận, trình mở thử cổng kế) | Mở Nhịp bằng lối tắt khi cổng 5180 bận: Nhịp tự dùng cổng kế (5181–5189), không đòi --port |
| Báo thức học: tới giờ linh vật hiện ở góc phải dưới, bấm được nút, mở đúng trang | tự động | không áp dụng | `bao-thuc-windows.yml` | Nghe nhạc bằng loa thật; tài khoản thường; màn hình phóng 150–200 %, nhiều màn hình; máy ngủ rồi mở lại |
| Tài khoản thường, không quyền quản trị | tự động | tự động | `tinh-huong khong-quan-tri` (tạo tài khoản thử thật) | Máy công ty có chính sách nhóm (GPO) chặn chạy `.cmd`, PowerShell |
| Thư mục có dấu cách, chữ Việt (NFC và NFD) | tự động | tự động | `cai-dat-tinh-huong.test.mjs`; `cai-dat` windows-2025 (gói trong "Tải về thử"); `tinh-huong tai-ve` ("Người dùng thử/Nhịp") | Tên tài khoản Windows có dấu (`C:\Users\Nguyễn Văn Minh`) |
| Ổ đĩa gần đầy | tự động | tự động | `tinh-huong o-nho` (ổ ảo 200 MB: diskpart, hdiutil) | Ổ C thật gần đầy khi cài Nói & Viết |
| Không có mạng | tự động một phần | tự động một phần | `tinh-huong proxy` (proxy chặn: báo lỗi mạng, không cài dở) | Tắt Wi-Fi rồi cài. Windows: gói kèm Node.js cài được; macOS chưa có Node.js: báo cần mạng. Nói & Viết không mạng: báo rõ |
| Proxy | tự động (proxy hệ thống) | tự động (`HTTPS_PROXY`) | `tinh-huong proxy` | Proxy công ty có mật khẩu, tệp PAC; Windows chỉ đặt `HTTPS_PROXY` (ghi chú CAI-3) |
| Gói tải từ mạng: SmartScreen, Gatekeeper, chưa ký | tự động một phần | tự động một phần | Bản cài không mang dấu tải về (Zone.Identifier, com.apple.quarantine): `cai-dat-tinh-huong.test.mjs`, `tinh-huong tai-ve` | Hộp SmartScreen khi nhấp đúp `Cai-dat-Nhip.cmd`, `Nhip-Setup.exe` tải bằng Edge, Chrome; Gatekeeper chặn `Cai-dat-Nhip.command` lần đầu, "Vẫn mở" trong Cài đặt hệ thống |
| Phần mềm diệt virus | tự động một phần | không áp dụng | Defender bật sẵn trên máy CI Windows; trình cài thử lại khi tệp bị khoá | Diệt virus bên thứ ba (BKAV, Kaspersky, Avast) quét `node.exe`, chặn `.cmd` |
| Chip: Apple Silicon và Intel | không áp dụng | tự động | `tinh-huong` trên macos-15, macos-26 (Apple Silicon) và macos-15-intel: tải đúng Node.js, Nói & Viết từ chối rõ trên Intel | Mac Intel thật; Terminal chạy qua Rosetta |
| Phiên bản macOS | không áp dụng | 15, 26 tự động | `cai-dat`, `tinh-huong` | macOS 14 (bản thấp nhất chạy Nói & Viết; GitHub đã ngừng máy macos-14), macOS 13.5 (bản thấp nhất Node.js 24 chạy), macOS 13.0–13.4 và 12: trình cài phải báo rõ |
| Windows 10, 11 x64 | tự động một phần | không áp dụng | Windows Server 2022 (cùng gốc Windows 10 21H2), 2025 (cùng gốc Windows 11 24H2) | Windows 10 22H2 và Windows 11 Home thật (giao diện, SmartScreen, hộp thoại) |
| Windows ARM64 | tự động | không áp dụng | `tinh-huong` trên windows-11-arm: cài, mở, Nói & Viết từ chối rõ | Gói phát hành kèm `node.exe` x64 chạy giả lập trên máy ARM64 thật |
| Node.js có sẵn trên máy: cũ, đủ mới, không có | tự động | tự động | `tinh-huong node-cu` (Node.js 16 trên PATH); `tinh-huong proxy` (không có Node.js); `cai-dat` (Node.js 24 có sẵn) | |
| "node" trên PATH là tệp bọc `node.cmd`, `node.bat` | tự động | không áp dụng | `tinh-huong node-cmd`, `cai-dat-sua-loi.test.mjs` (cmd.exe thật) | |
| Python, uv cho Nói & Viết | tự động | tự động | `cai-dat` (Windows: `--uv-tu-cai`, trình cài tự tải uv) | Máy không có Python; uv sau proxy |
| Dữ liệu học giữ nguyên qua cập nhật, gỡ | tự động | tự động | `cai-dat`, `tinh-huong nang-cap`, `cai-dat-tinh-huong.test.mjs` | |
| Trình cài một tệp Nhip-Setup.exe | tự động | không áp dụng | `trinh-cai-mot-tep` | SmartScreen với tệp chưa ký |
| Trình đọc màn hình đọc được trình cài | tay | tay | | NVDA với cửa sổ `.cmd`, Nhip-Setup.exe; VoiceOver với Terminal |

## Chạy trên máy của bạn

```
node tools/install-cases-e2e.mjs
```

Chế độ mặc định an toàn: chỉ ghi vào `.tmp/install-cases`, lối tắt và ứng dụng macOS giả trong thư mục đó, bỏ qua tình huống phải
đổi máy (tạo tài khoản, ổ ảo, đổi proxy hệ thống). Chạy một vài tình huống: `--chi tai-ve,node-cu`. Thêm tình huống nâng cấp:
`--ban-cu <thư mục mã nguồn bản trước>` (vd. `git worktree add ../ban-cu origin/release/v2.3.3`).
`--ci` chỉ dùng trên máy dùng một lần (`CI=true`).
Trên Windows, chế độ an toàn cài không tạo lối tắt (trình cài chưa theo `NHIP_LNK_DIRS`, ghi chú CAI-6), nên hai tình huống
`tai-ve`, `node-cu` mở Nhịp bằng trình mở thay cho lối tắt; `--ci` tạo lối tắt thật rồi xoá khi xong.

## Phát hành bản đóng gói (`dong-goi-windows.yml`)

Gắn tag `v*` (hoặc bấm Publish một bản phát hành mới trên trang Releases) thì workflow đóng gói rồi gắn tệp vào bản phát hành;
trang đã có thì chỉ gắn tệp. Bước phát hành chờ test cài đặt trên macOS đã đạt **ở đúng cây tệp** của commit gắn tag (so cây,
không so SHA, vì commit gộp có SHA mới mà cây tệp y hệt commit đầu PR đã kiểm): `tra-mac` tìm lượt `kiem-thu-cai-dat.yml` đã đạt,
chưa có thì `kiem-mac` chạy test macOS ngay trong lần phát hành. Máy Mac bị huỷ vì hết máy thì không mất gì: bấm "Re-run failed jobs"
(gói đã dựng được giữ). GitHub mãi không cấp máy Mac: Actions → "Đóng gói Windows" → Run workflow, chọn đúng tag, tick `bo-qua-mac`
(chỉ khi đã tự thử bản cài trên máy Mac thật). Chạy tay trên nhánh chỉ tạo tệp tải về, không phát hành.
Lưu ý: `kiem-mac` tự đóng gói từ mã nguồn trên máy Mac (cùng cây tệp), không kiểm đúng tệp `macos.zip` do Windows dựng và gắn vào bản phát hành.

Chạy `tools/features-e2e.py` trên bản sạch: `content/sessions/` và `data/content.js` không nằm trong git, phải chép
`content/examples/*` vào `content/sessions/` rồi `npm run build` trước (`kiem-tra.yml` đã làm sẵn).

## Đọc kết quả trên GitHub Actions

- Bảng kết quả của mỗi máy ở trang tóm tắt của lượt chạy; nhật ký trình cài ở mục Artifacts (`kiem-thu-cai-dat-<máy>`,
  `kiem-thu-tinh-huong-<máy>`).
- ✅ đạt, ❌ trượt (job đỏ), ⚠️ lỗi đã biết (job vẫn xanh), ➖ bỏ qua (kèm lý do, vd. máy không hỗ trợ).
- Khi một lỗi đã biết được sửa, bảng ghi "có vẻ đã sửa": bỏ mã đó khỏi `KNOWN` trong `tools/install-cases-e2e.mjs` và bỏ `todo`
  ở test tương ứng trong `tools/tests/cai-dat-tinh-huong.test.mjs`.

## Kiểm tay trước khi phát hành

Windows 10 22H2 và Windows 11 (x64), tài khoản thường, tên tài khoản có dấu:
- [ ] Tải gói zip bằng Edge → Extract All → nhấp đúp `Cai-dat-Nhip.cmd`: hộp SmartScreen (nếu có) ghi gì, bấm "Run anyway" được.
- [ ] Nhấp đúp `Nhip-Setup.exe` tải từ mạng: SmartScreen, cài, mở, gỡ trong Cài đặt → Ứng dụng.
- [ ] Biểu tượng "Nhịp TOEIC" trên Desktop và Start Menu mở được; ghim Taskbar mở được.
- [ ] Tắt Wi-Fi: cài gói kèm Node.js được; Nói & Viết báo cần mạng rõ ràng.
- [ ] Máy có diệt virus bên thứ ba: cài, mở, cập nhật không bị chặn hay báo nhầm.
- [ ] Ổ C gần đầy: cài Nói & Viết báo thiếu chỗ rõ ràng.
- [ ] NVDA đọc được các dòng trong cửa sổ trình cài và hộp thoại gỡ.

Mac Apple Silicon và Mac Intel (macOS 13.5 trở lên):
- [ ] Tải gói zip bằng Safari → nhấp đúp `Cai-dat-Nhip.command`: Gatekeeper chặn, "Vẫn mở" trong Cài đặt hệ thống → Quyền riêng tư & Bảo mật, cài xong.
- [ ] Gói để trong Downloads: Terminal xin quyền đọc thư mục; từ chối thì trình cài báo đúng cách cấp quyền.
- [ ] "Nhịp TOEIC" trong ~/Applications mở bằng Launchpad, Spotlight; ghim Dock được.
- [ ] Mac Intel: Nói & Viết từ chối rõ, Nhịp vẫn dùng được; Terminal Rosetta trên Mac Apple Silicon tải đúng Node.js arm64.
- [ ] Mac macOS 14 (máy CI không còn bản này): cài Nhịp, cài và dùng Nói & Viết.
- [ ] Mac macOS 13.5–13.x: Nhịp cài, mở được; Nói & Viết từ chối rõ (cần macOS 14).
- [ ] Mac macOS 13.0–13.4 (nếu còn máy): trình cài báo cần macOS 13.5.
- [ ] VoiceOver đọc được Terminal của trình cài.
