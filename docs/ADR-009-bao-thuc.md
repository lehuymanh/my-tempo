# ADR-009: Báo thức học: tiến trình riêng và cửa sổ thông báo nhỏ vẽ bằng WPF

**Status:** Accepted (2026-12-26). Người học yêu cầu: "cho phép tích hợp vào window notification nhé hoặc như thông báo
telegram, hiện góc dưới màn hình, hiển thị linh vật thôi là được".
**Deciders:** người học (chủ dự án).
**Liên quan:** ADR-001 (web tĩnh, không dependency), ADR-004 (gói cài), ADR-008 (linh vật), `tools/lib/alarm.mjs` (lõi, cấu hình, quyết định),
`tools/lib/alarm-task.mjs` (lịch Windows), `tools/alarm.mjs` + `tools/lib/alarm-window.mjs` (tài liệu này).

## Context

Nhịp là web tĩnh: khi trình duyệt đóng thì không có gì chạy, nên giờ hẹn phải do Windows gọi (Task Scheduler). Việc đến giờ là gọi một tiến
trình Node ngắn hạn (`tools/alarm.mjs`) hiện một cửa sổ nhắc, không phụ thuộc Nhịp đang mở hay không. Cửa sổ ấy phải:

- hiện ở góc phải dưới như thông báo của hệ thống, chỉ có linh vật và một bóng lời nhỏ, không có khung cửa sổ;
- KHÔNG cướp bàn phím của người đang gõ ở chương trình khác (người học có thể đang viết bài);
- chạy được cả khi Nhịp chưa mở và không cần cài thêm gì (Windows 10 trở lên, Windows PowerShell 5.1 có sẵn);
- có tiếng nhạc 60 giây theo con vật đã chọn, nhưng tắt được bằng một cú bấm.

## Hai cách đã thử trên Windows thật (Windows Server 2022, 2025, Windows 11; Edge)

### Cách 1: cửa sổ Edge `--app` (bỏ)

Tiến trình báo thức tự phục vụ trang HTML trên 127.0.0.1 (cổng ngẫu nhiên), mở Edge `--app` bằng `CreateProcessW`, hồ sơ riêng, đặt góc và
luôn trên cùng bằng PowerShell.

| Thử | Kết quả |
|---|---|
| `STARTF_USESHOWWINDOW` với `wShowWindow = 4` (SW_SHOWNOACTIVATE) | Không cướp bàn phím: gõ 94–96 phím, ô đang gõ nhận đủ |
| `wShowWindow = 7` (thu nhỏ) | CƯỚP bàn phím. Không dùng |
| `SetWindowPos(HWND_TOPMOST, …, SWP_NOACTIVATE \| SWP_SHOWWINDOW)` | Lên trên cùng, đúng góc phải dưới |
| Một Edge khác đang mở và đang được dùng (1 trong 3 máy) | Mất cờ trên cùng, bị che, trang thành `hidden`, nhạc không phát; phải đặt lại trên cùng nhiều lần và thêm `--disable-features=CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows` |
| `--autoplay-policy=no-user-gesture-required` | `audio.play()` chạy ngay |
| Thời gian tới khi thấy cửa sổ | Hồ sơ đã có 0,3–0,6 giây; hồ sơ mới 1,6–3,1 giây |

Vì sao bỏ: cắt thanh tiêu đề của Edge để lại vết xấu (không có cách bỏ viền sạch của cửa sổ `--app`), phải giữ một máy chủ HTTP, một hồ
sơ trình duyệt và một đống cờ để chống Edge khác; Edge còn có thể lấy tiêu điểm khi người dùng đang rảnh tay.

### Cách 2: cửa sổ WPF trong suốt (chọn)

| Thử (Windows PowerShell 5.1) | Kết quả |
|---|---|
| `WindowStyle=None AllowsTransparency=True Background=Transparent Topmost=True ShowActivated=False ShowInTaskbar=False` | Hiện góc phải dưới, nền trong suốt, KHÔNG lấy tiêu điểm (gõ 35–36 phím, ô đang gõ nhận đủ) |
| Khung hình dựng sẵn từ SVG (PNG 256 màu, 240 px, 37 khung một vòng 1,84 giây), đổi khung theo đồng hồ thật | Khoảng 20 khung mỗi giây trên máy ảo; vòng khép mượt; 160–250 KB một dáng |
| Từ lúc PowerShell chạy tới lúc thấy hình | Khoảng 4–5 giây trên máy ảo |
| `MediaPlayer` mở mp3 trên máy không có loa | `MediaFailed` 0xC00D11BA (lỗi thiết bị âm thanh): đọc được tệp, chỉ thiếu loa. Phải bắt sự kiện này, không được chết |
| Lịch Windows gọi `conhost.exe --headless node.exe tệp.mjs` | Không có cửa sổ đen; tiến trình con tách ra vẫn sống sau khi tiến trình đầu thoát. Gọi thẳng `node.exe` thì có cửa sổ đen |
| `SHQueryUserNotificationState` | Gọi được, nhanh. 5 và 6 là bình thường |

## Decision

**Cửa sổ báo thức là một cửa sổ WPF trong suốt do một tiến trình PowerShell 5.1 sống suốt lượt reo vẽ; Node điều khiển nó qua stdin/stdout.**
Không máy chủ HTTP, không trình duyệt.

### Tiến trình

`tools/alarm.mjs [--thu] [--data <thư mục>]`: tiến trình đầu gọi chính nó với `--con` (tách hẳn, ẩn, thư mục làm việc là thư mục tạm) rồi
thoát mã 0 ngay. Tiến trình con giữ khoá `.alarm.lock`, đọc cấu hình, hỏi `decide()` (tools/lib/alarm.mjs), chạy vòng reo (`ringCycle`).
`ringCycle` nhận mọi phụ thuộc qua tham số (đồng hồ, ngủ, cửa sổ, trạng thái Windows, nhật ký, mở Nhịp, khoá) nên được test bằng đồng hồ giả.
Trần một lượt 2,5 giờ; thêm một đồng hồ canh ngoài cùng.

Vòng reo (máy bật lại muộn: quá 3 phút kể từ giờ hẹn thì reo muộn, không nhạc; quá 75 phút (`MAX_LATE_MS`, chừa chỗ cho Windows chạy bù chậm) kể từ giờ hẹn thì không reo, ghi `qua-muon`; 60 phút ở dưới là thời gian chờ và giữ của một vòng đã bắt đầu):

1. Trước mỗi lần hiện hỏi `SHQueryUserNotificationState`: 1 (khoá máy) luôn chờ; 2, 3, 4, 7 (toàn màn hình, trình chiếu) chờ trừ khi bật
   "Vẫn reo khi toàn màn hình". 30 giây hỏi một lần; hết bận thì hiện IM TIẾNG; quá 60 phút kể từ giờ hẹn mà vẫn bận thì thôi (`qua-muon`).
2. Hiện cửa sổ: bóng lời (câu nhắc; dòng "Hẹn lúc 20:00, giờ là 20:14" khi muộn), nút **Học ngay**, nút phụ **10 phút nữa** (sau 3 lần là
   **Để mai**), ✕ = **Hôm nay thôi**, nút loa **Tắt nhạc**. Linh vật ở bên phải; bấm vào linh vật tắt nhạc, bấm lần nữa mở/thu bóng lời;
   kéo được; chuột phải: Học ngay, Báo lại 5/10/15 phút, Tắt nhạc, Hôm nay thôi, Cài đặt báo thức.
3. Nhạc 60 giây (lặp trong khoảng `giay` của bản nhạc), to dần 5 giây đầu, nhỏ dần 3 giây cuối, độ to theo `gainOf(volume)`. Bấm nút
   nào nhạc cũng tắt. Hết nhạc: bóng lời thu lại, chỉ còn linh vật ngủ ở góc; rê chuột vào hoặc bấm thì bóng lời hiện lại.
4. 10 phút không ai bấm: tự báo lại một lần (cửa sổ đóng trong lúc chờ); vẫn không ai bấm: linh vật ngủ im ở góc tới hết 60 phút kể từ giờ
   hẹn rồi đóng (`khong-bam`). "Báo lại" đã bấm thì luôn giữ lời kể cả qua mốc 60 phút.
5. **Học ngay**: chạy `tools/launch.mjs --trang on-nhanh` (danh sách cho phép `on-nhanh` → `#/review?quick=1`, `hom-nay` → `#/`,
   `bao-thuc` → `#/settings#bao-thuc`; tên lạ không bao giờ vào địa chỉ), linh vật ăn mừng, chữ "Đang mở Nhịp…", đóng khi thấy cửa sổ
   có tiêu đề "Nhịp — …" hoặc sau 8 giây. Script gọi `AllowSetForegroundWindow` ngay trong cú bấm để cửa sổ Nhịp được lên trước. Trình mở
   khoá chống bấm đúp: lượt `--trang` đến sau khoá chờ máy chủ sẵn sàng rồi tự mở trang, không mất lần mở.
6. Giảm chuyển động (`motion` là `subtle`/`off`, hay Windows tắt hiệu ứng: `SystemParameters.ClientAreaAnimation`): một khung đứng yên, không trượt.

### Cửa sổ và giao thức

`tools/lib/alarm-window.mjs` gom mọi thứ chạm cửa sổ; `tools/lib/alarm-window.ps1` là script WPF (chỉ ASCII). Node chạy một đoạn mồi ngắn
(`-EncodedCommand`) nạp tệp `.ps1` qua biến môi trường: đoạn WPF + C# dài hơn nhiều giới hạn 32.767 ký tự của dòng lệnh nếu mã hoá hết.
Hai chiều nói chuyện bằng từng dòng, toàn ASCII (chữ có dấu thoát `\uXXXX`), nên không phụ thuộc bảng mã của ống:

- Node → script: JSON một dòng `{"c": "hien" | "dang" | "chu" | "nut" | "nhac" | "thu-gon" | "doi-nhip" | "hoi" | "dong" | "thoat", …}`.
- Script → Node: `san-sang`, `hien-xong`, `bam:<nút>`, `tuong-tac`, `tb:<số>`, `nhac-xong`, `nhac-loi:<b64>`, `nhip-hien`, `dong-xong`, `dong`,
  `loi:<ngữ cảnh>:<b64>`.

Câu nhắc của người học chỉ đi qua JSON rồi gán `TextBlock.Text`; không bao giờ ghép vào mã lệnh. Node chết thì stdin đóng: script tự đóng cửa
sổ và thoát (thêm một lần dò PID của Node mỗi 2 giây); script chết thì Node thấy sự kiện thoát và ghi `loi`.

Dáng và màu theo token của Nhịp (sáng, tối theo giao diện Nhịp lần cuối ghi ở `.alarm-today.json`). Phông Segoe UI (Be Vietnam Pro không cài trên
máy; WPF không đọc woff2). Chữ ≥ 14 px, nút cao ≥ 40 px, `AutomationProperties.Name` cho từng nút, Tab theo thứ tự Học ngay → nút phụ → ✕ →
loa, Esc = ✕. Tên cửa sổ "Nhịp TOEIC: báo thức 20:00".

### Khung hình linh vật

WPF không vẽ được SVG + CSS của linh vật, nên hình được dựng sẵn: `tools/linh-vat-khung.py` (Playwright + Pillow trong nhóm dev của `engine/`,
không vào gói: `tools/package.mjs` DEV_ONLY) chụp từng khung bằng cách đặt `currentTime` cho mọi hoạt ảnh CSS rồi xếp thành tấm PNG 256 màu:
`assets/bao-thuc/khung/<ma>-<dang>.png` (dáng `ring`, `sleep`, `cheer`, `snooze`) và `khung.json` (cỡ, cột, `b` lúc dựng, từng dáng: số khung,
độ dài vòng, khung bắt đầu đoạn lặp, độ khép `khep`, bảng bpm và độ dài vòng lặp của tám bản nhạc). Chọn độ dài vòng sao cho nhiều hoạt ảnh
chia hết nó nhất; hoạt ảnh lệch nhịp được chỉnh thời lượng không quá 30 %, quá chậm thì đứng yên; sau đó đo độ lệch giữa khung kế tiếp và khung
đầu (`khep`, 0–255) và từ chối nếu quá 3. Hình chạm mép (cánh Két khi nhảy) thì thu nhỏ cả con cùng một tỉ lệ cho mọi dáng. Tốc độ chạy theo
nhịp bản nhạc đang chọn (tỉ lệ bpm so với bản mặc định của con, chặn 0,6–1,6). Tổng dung lượng ≤ 6 MB (test canh).

### Hộp dự phòng

Hỏng WPF (không nạp được, hay 25 giây không báo `san-sang`, hay lỗi dựng cửa sổ) thì dùng `tools/lib/alarm-window-forms.ps1`: một hộp WinForms
nhỏ, cùng giao thức, chỉ chữ và nút, tiếng hệ thống, không cướp bàn phím (`ShowWithoutActivation`, `WS_EX_NOACTIVATE`). Vẫn hỏng thì ghi `loi`
kèm lý do vào `nhat-ky/bao-thuc.jsonl` và chi tiết vào `nhat-ky/bao-thuc.log`.

## Hệ quả

- Không còn máy chủ HTTP, hồ sơ trình duyệt, cổng, Edge hay Chrome trong đường báo thức. Báo thức không đụng mạng.
- Mỗi lần hiện tốn 4–5 giây khởi động PowerShell (nạp WPF, biên dịch C#); chấp nhận được cho một lời nhắc. `prepare()` khởi động sớm, trước cả
  lúc chờ Windows hết bận.
- Tiến trình PowerShell + Node sống suốt lượt reo (tối đa 2,5 giờ); chết cùng nhau.
- ASCII hết trong `.ps1` và C# 5 (Windows PowerShell 5.1 chỉ hiểu C# 5): `tools/tests/bao-thuc-cua-so.test.mjs` kiểm tĩnh hai điều đó, XAML đủ thẻ,
  lệnh và sự kiện khớp hai phía. `tools/bao-thuc-e2e.mjs` chạy thật trên Windows của GitHub.

## Chưa kiểm chứng trên Windows thật (khi viết)

- Cả script WPF: máy dựng không có Windows, nên mới kiểm được cú pháp (PowerShell 7 phân tích, C# 5 qua Roslyn, XAML qua XML), chưa chạy. Bài
  `tools/bao-thuc-e2e.mjs` là cách kiểm.
- Alt+Tab: `ShowInTaskbar=False` thường cũng làm cửa sổ không hiện trong Alt+Tab; người dùng bàn phím vào được qua Esc/Tab chỉ khi cửa sổ đang
  có tiêu điểm (sau khi họ bấm vào). Trình đọc màn hình thấy qua UI Automation.
- Màn hình nhiều màn: cửa sổ đặt ở màn hình chính, theo vùng làm việc.
- DPI: gọi `SetProcessDPIAware` trước khi dựng cửa sổ; chưa đo ở 150 %, 200 %.
- Nhạc: chưa nghe được trên máy không có loa; chỉ biết lỗi thiết bị không làm chết báo thức.
- Phát hiện cửa sổ Nhịp bằng tiêu đề "Nhịp — …" (`<title>` của index.html): đổi tiêu đề trang thì sửa `NHIP_WINDOW` trong
  `tools/lib/alarm-window.mjs`; không thấy thì đóng sau 8 giây.
