# Trình cài một tệp cho Windows (`Nhip-Setup-<bản>.exe`)

Thay cho cách giải nén zip rồi nhấp đúp `Cai-dat-Nhip.cmd` (rào cản đầu tiên trong `ADR-007-phan-phoi-cong-dong.md`). Gói zip vẫn
được dựng và vẫn dùng được; hai cách cài vào cùng thư mục, dùng chung dữ liệu học.

## Dựng, kiểm thử

| Việc | Lệnh |
| --- | --- |
| Dựng (cần Inno Setup 6: `winget install JRSoftware.InnoSetup`) | `npm run package -- --setup` → `dist/Nhip-Setup-<bản>.exe` (+ `.sha256`) |
| Bản thử (tên "Nhịp TOEIC (thử)", AppId và thư mục riêng) | `node tools/package.mjs --setup-thu --out .tmp/dist` |
| Chỉ dựng thư mục và script, không gọi ISCC | thêm `--iss-only` (script ở `.tmp/setup/nhip-setup.iss`) |
| Cài → mở → cài đè → gỡ khi tệp bị khoá → gỡ lại → cài lại → gỡ sạch | `node tools/setup-e2e.mjs --exe <tệp .exe>` (`--giao-dien`: đi đường hộp thoại); đặt một lịch báo thức thật của bản cài thử trước mỗi lần gỡ, gỡ xong phải không còn lịch |
| Test nội dung script | `tools/tests/setup-iss.test.mjs` (trong `npm run check`) |
| Lịch báo thức và hai đường gỡ lịch (giả lập Task Scheduler) | `tools/tests/bao-thuc-lich.test.mjs` (trong `npm run check`) |

Trên máy có bản cài thật, kiểm thử bằng bản thử: bản thật dùng chung tên lối tắt và mục Ứng dụng. `setup-e2e.mjs` luôn cài vào
thư mục tạm và đặt `LOCALAPPDATA` riêng cho trình cài (bước sau cài chép dữ liệu TOEIC Grader cũ ở `%LOCALAPPDATA%\toeic-grader`).
CI: `.github/workflows/dong-goi-windows.yml` (gắn tag) và job `trinh-cai-mot-tep` của `kiem-thu-cai-dat.yml` (PR đổi phần cài).

## Thiết kế

- **Nguồn**: `tools/lib/setup-iss.mjs` sinh `.iss` (chép cây tệp theo đúng danh sách cho phép của gói zip, bỏ hai tệp `.cmd`);
  `tools/setup/nhip-setup.ps1` (chỉ ASCII, ba việc: Thùng rác, báo cáo cuối, gỡ lịch báo thức) được nhúng nguyên văn vào `[Code]`. Tắt Nhịp đang
  chạy ở MỘT chỗ: `tools\install.mjs --chi-tat` (mã 0 đã tắt hoặc không chạy, 3 bản cũ có cửa sổ riêng, 4 không tắt được), so cả
  đường dẫn 8.3. Trình cài giải `install.mjs` của bản mới cùng các mô-đun nó nạp (`SELF_FILES`) ra `{tmp}\nhip-tat` (`dontcopy`,
  đứng đầu `[Files]`); trình gỡ chạy `{app}\runtime\node.exe {app}\tools\install.mjs`. Thiếu tệp thì bỏ qua, Restart Manager là dự phòng.
  Giao diện tiếng Việt: `engine/scripts/installer/Vietnamese.isl` (dùng chung với trình cài Nói & Viết) + `[Messages]` riêng.
- **Cài**: theo người dùng (`PrivilegesRequired=lowest`), `%LOCALAPPDATA%\Programs\Nhip`, kèm `runtime\node.exe`; lối tắt Start
  Menu, Desktop (ô đánh dấu sẵn). Cài đè: tắt Nhịp của đúng thư mục đó (`install.mjs --chi-tat`: `/api/shutdown`, rồi tắt tiến trình còn
  sót), xoá thư mục mã cũ (`[InstallDelete]`), không đụng `du-lieu`, `content\sessions`, `content\_inbox`, `tai-lieu`,
  `engine\.venv`. Sau khi chép chạy `tools\install.mjs --target {app} --no-shortcuts --no-open` tại chỗ (dấu nhận bản cài, dữ liệu
  Grader cũ, dựng lại `data\content.js`, MCP). Bản cài từ zip ở cùng thư mục: gỡ mục Ứng dụng cũ `NhipTOEIC` (chỉ khi
  `InstallLocation` trùng) và `Go-cai-dat-Nhip.cmd`. Ở trang kết thúc (`wpFinished`), hai ô "Mở Nhịp TOEIC ngay" (`launch.mjs`) và
  "Cài thêm Nói & Viết" (`Cai-dat-Noi-Viet.cmd`) tự bỏ chọn lẫn nhau (`RunListClickCheck`, `NextButtonClick`) để không chạy song
  song gây tranh chấp tệp. Mỗi lần `RunHelper` chạy xong đều xoá ngay `{tmp}\nhip-setup.ps1` trong khối `finally`.
- **Gỡ** (`unins000.exe`): hộp thoại "Gỡ, giữ dữ liệu học" / "Gỡ sạch (dữ liệu học vào Thùng rác)" / "Huỷ, chưa gỡ gì", không hẹn
  giờ, không có khiên UAC. Rồi chạy lại chính trình gỡ với `/SILENT /CHEDO=giu|sach /HOI=1` và thoát ngay, vì hai lý do:
  - Inno hỏi "có chắc gỡ" SAU `InitializeUninstall`, mà việc xoá phải làm TRONG `InitializeUninstall`: chỉ ở đó trả `False` mới
    huỷ được cả lượt gỡ.
  - Lượt hỏi không được chờ: nó giữ `unins000.dat`, lượt chạy lại báo "Lỗi 32".
- **Lượt chạy lại** làm theo thứ tự:
  1. Tắt Nhịp và tiến trình còn sót.
  2. Gỡ lịch báo thức của đúng thư mục cài khỏi Windows (`nhip-setup.ps1 -Viec GoBaoThuc`, xem dưới). Làm SAU khi tắt được Nhịp
     và TRƯỚC khi xoá tệp: lịch còn mà tệp đã mất là báo thức reo vào thư mục xoá dở. Không tắt được Nhịp thì chưa đụng lịch.
  3. Xoá tệp ứng dụng, kể cả `engine\.venv`; giữ dữ liệu học, dấu nhận bản cài và `unins000.*`.
  4. Còn tệp không xoá được: ghi báo cáo "Gỡ chưa xong: còn N tệp…" và trả `False`. Mục Ứng dụng, lối tắt, `unins000.exe` còn
     nguyên, nên gỡ lại được. Mã thoát khác 0. Lịch báo thức đã gỡ ở bước 2 thì mở Nhịp lên là tự được đặt lại.
  5. Gỡ sạch: chỉ sau khi tệp ứng dụng đã hết mới gom dữ liệu học vào một thư mục có dấu thời gian đến giây (`yyyy-mm-dd hh.mm.ss`,
     thêm hậu tố `-2…` nếu trùng tên) rồi chuyển vào Thùng rác.
- **Lịch báo thức** (`nhip-setup.ps1 -Viec GoBaoThuc -Target <thư mục cài>`, đặt ngay sau khối `BaoCao`, kết thúc bằng `exit`):
  không tính lại tên lịch mà liệt kê các lịch Task Scheduler có tên bắt đầu bằng `Nhip TOEIC bao thuc`, lấy thư mục đích của hành động
  (phần trước `\tools\alarm.mjs`), chuẩn hoá (chữ thường, dấu `\`, bỏ dấu `\` cuối, thêm dạng 8.3) rồi so với thư mục cài: chỉ gỡ lịch
  trỏ đúng thư mục này (bản cài thử, bản sao ở chỗ khác không bị đụng). Chỉ đọc thuộc tính đối tượng, không đọc chữ hiển thị, nên
  đúng trên mọi ngôn ngữ Windows. Gỡ được lịch thì dọn hồ sơ trình duyệt riêng của báo thức (`%TEMP%\nhip-bao-thuc-<8 ký tự>`).
  Làm cả ở nhánh "thư mục cài không còn" của `DoUninstall` (trước kiểm "có phải thư mục Nhịp"). Hỏng thì ghi một dòng vào nhật ký,
  không chặn việc gỡ. Không đặt trong `--chi-tat` (lệnh đó cũng chạy khi cập nhật). Trình gỡ của gói zip và macOS làm cùng việc
  trong `tools/install.mjs` (`removeAlarmTasks`, viết thẳng ở đó vì `SELF_FILES` chỉ có bốn tệp). `NHIP_TIEN_TO_BAO_THUC` đổi tiền
  tố tên lịch khi kiểm thử.
- **Báo cáo cuối** do một tiến trình PowerShell tách riêng hiện (`nhip-setup.ps1 -Viec BaoCao`). Hộp thoại của chính lượt im lặng
  tự đóng sau một hai giây khi Inno chuẩn bị thoát (Inno 6.7). Tiến trình báo cáo tự xoá `%TEMP%\Nhip-go-cai-dat.ps1` (và tệp báo
  cáo tạm) sau khi đọc; nếu `Exec` không chạy được thì `WriteReport` dọn ngay hai tệp này. Nhật ký: `%TEMP%\Nhip-go-cai-dat.log`.
- **Dòng lệnh**: `unins000.exe /VERYSILENT` gỡ, giữ dữ liệu học; thêm `/CHEDO=sach` để gỡ sạch.

## Thùng rác có thể xoá vĩnh viễn mà vẫn báo thành công

Khi làm thử, `SHFileOperation` (`FOF_ALLOWUNDO | FOF_WANTNUKEWARNING`, cùng cờ với `tools/lib/dialog.mjs`) gặp một thư mục lớn
(8 GB, có đường dẫn sâu). Nó xoá vĩnh viễn thư mục đó mà không hỏi, rồi vẫn trả 0. Vì vậy `nhip-setup.ps1` làm hai việc:

- **Kiểm trước** (`Test-Recyclable`): cỡ dữ liệu so với sức chứa Thùng rác của ổ đĩa (`BitBucket\Volume\{GUID}\MaxCapacity`),
  `NukeOnDelete`, độ dài đường dẫn sau khi vào `$Recycle.Bin`. Khi chuẩn hoá đường dẫn, duyệt tệp hoặc gom thư mục mà gặp
  `[System.IO.PathTooLongException]` (hoặc lỗi vượt giới hạn đường dẫn Windows qua `Test-PathTooLongError`), `nhip-setup.ps1` cũng
  bắt và trả mã thoát `6`. Không chắc an toàn thì không chuyển (mã `6`): dữ liệu nguyên chỗ, lượt gỡ dừng, báo người học.
- **Kiểm lại** (`Test-InBin`): sau khi chuyển, xem mục có thật trong Thùng rác không. Không thấy thì báo thật (mã `5`): "có thể đã bị
  xoá vĩnh viễn", không hứa "khôi phục được".

Trình gỡ của gói zip (`tools/install.mjs` → `trashUserData` → `dialog.mjs trash`) cũng đã áp dụng hai lớp kiểm tra này và đặt tên
thư mục gom kèm giây (`HH.mm.ss` + hậu tố `-2…` nếu trùng).

## Ổn định trình mở, cập nhật và gói cài

- **Chống bấm đúp & xác minh cổng (`tools/launch.mjs`):** tạo khoá tệp nguyên tử `du-lieu/.launch.lock` (`wx`, kiểm PID còn sống,
  tự coi là khoá cũ sau 90 giây) để hai lần nhấp đúp liên tiếp không khởi chạy hai máy chủ song song. Khi dò cổng 5180 (và các cổng
  kế tiếp), trình mở xác minh đúng chữ ký Nhịp (`X-Nhip-Server: 1` trên `/` hoặc `/api/sw-status`, `<meta name="nhip-server">`, JSON
  `/api/sw-status`, dự phòng 401 cho bản cũ) thay vì nhầm dịch vụ khác đang chiếm cổng.
- **Cập nhật & gỡ gói zip / macOS (`tools/install.mjs`, `tools/package.mjs`):** khi cài đè/cập nhật, `runInstall` gọi thêm
  `stopLeftoverProcesses(target)` (Windows và macOS) sau bước tắt mềm để dọn tiến trình còn sót trước khi chép tệp. Trong
  `Go-cai-dat-Nhip.cmd` (gói zip Windows), mọi lệnh `copy /y` sang `%TEMP%` đều kiểm `if errorlevel 1` để dừng an toàn nếu không
  chép được; trên macOS, `Go-cai-dat-Nhip.command` chạy `cd /tmp || true` trước khi gọi `install.mjs --uninstall` để không giữ thư
  mục cài làm thư mục làm việc hiện tại.
- **Cài thêm Nói & Viết (`Cai-dat-Noi-Viet.cmd`):** khi tự tải `uv` từ GitHub, ép TLS 1.2
  (`[Net.ServicePointManager]::SecurityProtocol`), đặt giới hạn thời gian `-TimeoutSec 60` và thử lại 2 lần (tối đa 3 lượt tải,
  nghỉ 3 giây giữa các lượt) trước khi chuyển sang `winget` và hướng dẫn kiểm tra mạng/VPN.

## Ký số (chưa làm)

Chưa ký thì SmartScreen hiện "Windows protected your PC" (More info → Run anyway) cho tới khi tệp đủ "danh tiếng". Thông tin dưới
đây theo hiểu biết đến giữa năm 2026; kiểm lại giá và điều kiện trước khi đăng ký.

| Lựa chọn | Chi phí | Điều kiện, ghi chú |
| --- | --- | --- |
| Azure Trusted Signing (Artifact Signing) | khoảng 10 USD/tháng (gói Basic) | Cần tài khoản Azure và xác minh danh tính. Cá nhân chỉ được ở một số nước (Mỹ, Canada), tổ chức cần lịch sử kinh doanh nhất định: người phát triển ở Việt Nam có thể không đủ điều kiện. Ký trong GitHub Actions bằng action chính thức; không cần token phần cứng. |
| SignPath Foundation | miễn phí | Chỉ cho dự án mã nguồn mở có repo công khai. Repo hiện riêng tư nên chưa dùng được. |
| Chứng chỉ OV truyền thống (Sectigo, DigiCert…) | khoảng 200–500 USD/năm | Từ 2023 khoá phải nằm trên token phần cứng hoặc HSM đám mây (thêm phí), khó ký tự động trong CI. EV không còn cho danh tiếng SmartScreen tức thì. |
| Không ký | 0 | Hướng dẫn người học bấm More info → Run anyway, kèm tệp `.sha256` để kiểm tệp tải về. Đây là cách hiện tại. |

Khi có chứng chỉ: ký `Nhip-Setup-<bản>.exe` sau bước ISCC. Có thể dùng `SignTool=` trong `[Setup]` để ký luôn `unins000.exe`;
việc này cần thêm một tham số dòng lệnh cho `buildSetup`.
