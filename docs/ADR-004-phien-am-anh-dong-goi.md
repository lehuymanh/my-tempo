# ADR-004: Phiên âm và chính tả tự động, ảnh sát nghĩa an toàn, gói cài cho Windows

**Status:** Accepted (2026-09-26). Người học yêu cầu: "Nghiên cứu tạo phiên âm tự động cho từ, check chính tả từ mới. Tiếp theo là đóng gói phần mềm tự động, dùng cho người dùng Windows. Cuối cùng là lấy ảnh, tự động lấy ảnh phù hợp sát nghĩa nhất, nghiên cứu cách tải ảnh phù hợp (an toàn)."
**Deciders:** người học (chủ dự án).
**Liên quan:** ADR-003 (giọng đọc, lệnh `audio`, `image`, máy chủ SQLite).

Mọi số liệu dưới đây đo trên laptop của người học (Windows 11, Node 24.19, Chrome 153) ngày 25–26/9/2026 bằng từ TOEIC tự chọn. Không tải tệp nào ngoài dữ liệu API dạng chữ (JSON), trừ phần tự kiểm tra đã nêu.

## 1. Phiên âm IPA tự động

### Bối cảnh

Phiên âm trong tài liệu lớp thường thiếu. Luật của dự án: không bịa phiên âm gán cho giáo viên; phiên âm phải có trọng âm (người học cần biết *reˈcord* khác *ˈrecord*).

### Phương án và số đo

| Phương án | Trọng âm | Theo loại từ | Mạng | Kết quả đo |
| --- | --- | --- | --- | --- |
| Giọng Microsoft trên máy (System.Speech, sự kiện âm vị SAPI) | Không | Không (đọc riêng một từ luôn ra dạng danh từ) | Không | 41/69 từ khớp Wiktionary kể cả khi bỏ qua trọng âm (59%); 70 từ trong 6,2 giây |
| Bộ nhận dạng giọng nói Windows (`RecognizedWordUnit.Pronunciation`) | Không | Không | Không | Ký hiệu lạ (ɻ), mất âm r ("record" → ɻɛkəd) |
| Từ điển phát âm SAPI (`SpLexicon`) | — | — | Không | Rỗng trên máy này |
| CMUdict / ipa-dict (tải một lần ~3,5 MB, BSD/MIT) | Có | Không (nhiều cách đọc, không ghi loại từ) | Tải một lần | Không làm: cần người học đồng ý tải tệp; vẫn sai với cặp danh/động từ |
| **Wiktionary** (trang mà lệnh `audio` đã đọc, 50 từ mỗi yêu cầu) | Có | Có (nhãn loại từ, khối từ nguyên, quy tắc trọng âm danh/động từ) | Có | 73/74 mục có IPA cả giọng Mỹ lẫn Anh, 100% có trọng âm; 15/15 cặp danh/động từ đúng (1 cặp đánh dấu cần xem: *content* tính từ); 70 từ trong 2 yêu cầu, 8 giây |

### Quyết định

- **Wiktionary** là nguồn tự động (`tools/lib/ipa.mjs`). Bộ phân tích đọc nhãn giọng (RP, GA, "RP,GA,CA"; giọng vùng như "Southern US" bị bỏ), nhãn loại từ trên dòng hoặc dòng cha, khối "Etymology N", rồi chuẩn hoá về cách ghi của Cambridge/Oxford (ɹ → r, ɛ → e, bỏ dấu tách âm tiết). Không có trang của từ: ghép từ gốc + hậu tố không đổi trọng âm (*quarterly* = *quarter* + *-ly*, đánh dấu cần xem). Cụm từ: ghép từng từ, từ chức năng không mang trọng âm. Không tìm được: để trống, không đoán.
- Nguồn được ghi rõ: `"ipaSource": "wiktionary"` trong `session.json`; ứng dụng gạch chấm phiên âm tự lấy và ghi công (CC BY-SA 4.0) ở trang Nguồn và giấy phép. **Không bao giờ** thay phiên âm của tài liệu; chỗ chưa chắc thành `flags` để người học duyệt.
- Lệnh `node tools/content.mjs ipa <session-id>` (gọi mạng: hỏi trước). Trong ứng dụng (mở bằng Nhip.cmd): nút "Tìm phiên âm" và tuỳ chọn "Tự tìm phiên âm khi thêm từ" (tắt sẵn, vì gửi từ tiếng Anh ra mạng).
- Giọng Windows **không** dùng để điền phiên âm (thiếu trọng âm, sai 41% âm).

## 2. Kiểm tra chính tả từ mới

### Phương án và số đo

| Phương án | Offline | Cài đặt | Kết quả đo |
| --- | --- | --- | --- |
| **Windows Spell Checking API** (`ISpellCheckerFactory`, có từ Windows 8), gọi qua C# trong PowerShell | Có | Không (có sẵn tiếng Anh Mỹ) | Bắt 6/6 lỗi thử (recieve, itinirary, reimbursment, acommodation, acount, lỗi OCR "Despire" → Despite), 0 báo nhầm trên từ đúng (itinerary, warehouse, colleague, e-mail); chạy theo lô 1,3 giây (C# biên dịch một lần rồi giữ); tiến trình sống lâu 4–10 ms mỗi lần hỏi |
| Word COM (`CheckSpelling`) | Có | Cần Office, mở Word chậm | Không chọn |
| Từ điển Hunspell | Có | Tải thêm | Không chọn |
| Thuộc tính `spellcheck` của trình duyệt | Tuỳ | Tuỳ ngôn ngữ đã bật trong Chrome | Không chắc có tiếng Anh |

### Quyết định

- `tools/lib/spell.mjs`: `checkWords` (lệnh `vocab` tự kiểm tra từ vừa thêm, lệnh `spell`, công cụ MCP `nhip_save_draft`) và `createSpellWorker` (máy chủ Nhịp: `GET /api/spell`, gợi ý "Có phải …?" dưới ô "Từ" khi gõ). Chỉ báo ▲ kèm gợi ý, không tự sửa: tên riêng, từ chuyên ngành có thể bị báo nhầm. Máy khác Windows: bỏ qua im lặng.

## 3. Ảnh sát nghĩa, tải an toàn

### Bối cảnh

Lệnh `image` (ADR-003) tìm ảnh theo chữ trên Commons: từ nhiều nghĩa ra ảnh sai. Đo trên 18 từ, tìm theo chữ ra ảnh đầu tiên sai nghĩa ở *crane* (hạc giấy, không phải cần cẩu), *bank* (bờ sông), *plant* (cây cỏ).

### Phương án đã đo

- **Khái niệm theo nghĩa tiếng Việt (chọn):** tìm từ tiếng Anh và nghĩa tiếng Việt trên Wikidata; mục có nhãn/bí danh tiếng Việt khớp nghĩa của giáo viên là khái niệm đúng; lấy ảnh đại diện (P18) của khái niệm. Kết quả sau khi chỉnh: 18/18 phân loại đúng.
  - 13 từ cụ thể ra đúng khái niệm, gồm *crane* "cần cẩu" → cần trục, *mouse* "chuột máy tính", *bank* "ngân hàng", *plant* "nhà máy".
  - 3 từ không đủ căn cứ (*receipt*, *podium*, *conveyor belt*) thì không đoán, chuyển sang cho người chọn.
  - 2 từ trừu tượng (*itinerary*, *colleague*) không có ảnh đại diện nên không lấy ảnh.
  - Lưu ý: quy tắc được chỉnh trên chính bộ 18 từ này, nên con số lạc quan. Vì vậy chỉ tự chọn khi chắc chắn, còn lại có bảng ảnh để xem.
- **Hai lỗi đã sửa trong lúc đo:**
  - So nghĩa phải **giữ dấu**: bỏ hết dấu thì "biển Lại Hộ" (biển Seto) khớp nhầm "biên lai". Nay chỉ chuẩn hoá vị trí dấu thanh ("hoá" = "hóa").
  - Khớp một phần ("băng chuyền" ⊂ "băng chuyền giỏ hàng") chỉ nhận khi tên tiếng Anh cũng khớp.
- Ảnh "mô tả khái niệm" trên Commons (P180): lẫn nhiều ảnh chỉ có khái niệm ở hậu cảnh; dùng làm ứng viên phụ, không tự chọn.
- Mô hình nhìn ảnh (CLIP…): cần Python và tải mô hình khoảng 150 MB; không làm. Thay bằng bảng ảnh đánh số để trợ lý AI (đọc được ảnh) hoặc người học chọn.

### Quyết định

- `tools/lib/image-pick.mjs` (hàm thuần, có test) và `tools/lib/images.mjs`. Ba chế độ của `image`: `--auto` (tự chọn khi khái niệm chắc chắn **và** ứng viên đầu là ảnh đại diện sạch), `--xem` (tải ứng viên vào `.tmp/xem-anh/`, ghép bảng ảnh đánh số bằng System.Drawing), `--pick`.
- **An toàn khi tải:**
  1. Giấy phép: chỉ PD, CC0, CC BY, CC BY-SA, có ghi công (như cũ).
  2. Nội dung: bỏ ảnh có tiêu đề, chuyên mục hoặc mô tả gợi nội dung người lớn, bạo lực, xác chết; Openverse gọi với `mature=false`; trừ điểm logo, bản đồ, sơ đồ, ảnh chụp màn hình.
  3. Tệp: chỉ nhận JPEG, PNG; kiểm tra cấu trúc từng đoạn (JPEG) và CRC từng khối (PNG); **xoá EXIF (có thể chứa GPS), XMP, IPTC, chú thích, tEXt** trước khi lưu, giữ hồ sơ màu ICC; ảnh dưới 80 KB.
  4. Mạng: chỉ https tới danh sách máy chủ cho phép (thêm `www.wikidata.org`), chuyển hướng cũng kiểm tra; User-Agent chung, không dữ liệu cá nhân; tối đa 10 yêu cầu mỗi phút.
- Nghĩa tiếng Việt trong `vocab.meaning` quyết định khái niệm: nghĩa sai thì ảnh sai. Quy trình cho agent nhắc điều này.

## 4. Gói cài cho người dùng Windows

### Phương án

| Phương án | Không cần cài thêm | Công cụ ngoài | Ghi chú |
| --- | --- | --- | --- |
| Node SEA (một tệp .exe) | Có | Cần `postject` (thư viện npm) | Dữ liệu và tài liệu vẫn phải nằm ngoài tệp exe |
| IExpress (tự giải nén, có sẵn Windows) | Có | Không | Không giữ thư mục con; phần mềm diệt virus hay báo nhầm |
| MSIX, Inno Setup, NSIS, WiX | Có | Có, MSIX cần chữ ký số | Không chọn |
| **Zip kèm Node.js + trình cài riêng cho người dùng (chọn)** | Có | Không | Minh bạch, không cần quyền quản trị |

### Quyết định và số đo

- `npm run package` (`tools/package.mjs`) → `dist/Nhip-<phiên bản>-windows-x64.zip` kèm `.sha256`.
  - Nội dung: ứng dụng, công cụ, hướng dẫn cho trợ lý AI, `runtime\node.exe` (Node.js, giấy phép MIT) cùng `LICENSE`, `Cai-dat-Nhip.cmd`, `Go-cai-dat-Nhip.cmd`.
  - Đo: 183 tệp, 35,5 MB, đóng gói khoảng 7 giây.
  - Tái lập được: đóng hai lần ra cùng SHA-256, vì ngày giờ trong zip cố định và không ghi giờ đóng gói.
- **Riêng tư:**
  - Chỉ chép theo danh sách cho phép.
  - `du-lieu/`, `content/sessions/`, `content/_inbox/`, `tai-lieu/` (trừ README giữ chỗ), `settings.local.json` không bao giờ vào gói; có kiểm tra lần hai trước khi ghi.
  - `data/content.js` được dựng lại rỗng.
- **Trình cài** (`tools/install.mjs`), đo trên máy này:
  - Cài vào `%LOCALAPPDATA%\Programs\Nhip`, không đụng registry hay PATH: 2,9 giây trên môi trường không có Node trong PATH.
  - Cài đè giữ nguyên dữ liệu học và bài học, dựng lại `data/content.js` từ bài của người dùng; đang mở Nhịp thì nhắc đóng trước.
  - Máy không có Node trong PATH thì trỏ cấu hình MCP tới Node kèm gói.
  - Lối tắt "Nhịp TOEIC" có biểu tượng, cửa sổ máy chủ thu nhỏ.
  - Gỡ cài đặt giữ dữ liệu học.
- **Lối tắt qua IShellLinkW:** `WScript.Shell` ghi đường dẫn bằng bảng mã ANSI, nên tài khoản Windows có tên tiếng Việt ("Nguyễn") sẽ nhận lối tắt hỏng. Lỗi này do test phát hiện.
- **Tự động:** `.github/workflows/dong-goi-windows.yml` chạy khi gắn tag `v*` (kiểm tra → đóng gói → phát hành kèm zip) hoặc chạy tay.
- **Chưa có chữ ký số:** Windows SmartScreen hỏi lần đầu ("More info" → "Run anyway"). Chứng chỉ ký mã tốn phí hằng năm; hướng dẫn và tệp `.sha256` giải thích cách kiểm tra.

## Hệ quả

- Dễ hơn: thêm từ có phiên âm chuẩn và bắt lỗi đánh máy/OCR ngay; ảnh đúng nghĩa cho từ nhiều nghĩa; người học khác cài Nhịp bằng một tệp zip.
- Khó hơn: thêm ba lệnh gọi mạng cần người học đồng ý (ipa, audio, image); Wikidata/Wiktionary có thể đổi cấu trúc: bộ phân tích có test với mẫu đúng cấu trúc thật, cần xem lại khi tỉ lệ tìm thấy giảm.
- Cần xem lại: chữ ký số cho gói; offline hoàn toàn cho phiên âm (CMUdict + Britfone, nếu người học đồng ý tải); đo lại chọn ảnh trên bộ từ mới (không phải bộ đã dùng để chỉnh).

## Việc đã làm

1. [x] `tools/lib/ipa.mjs`, lệnh `ipa`, `ipaSource` (schema, đồng bộ, giao diện, ghi công), nút "Tìm phiên âm", tuỳ chọn tự tìm; test `tools/tests/words.test.mjs`.
2. [x] `tools/lib/spell.mjs`, lệnh `spell`, kiểm tra trong `vocab` và `nhip_save_draft`, `GET /api/spell`, gợi ý trong ô nhập; test.
3. [x] `tools/lib/image-pick.mjs`, `image --auto`, `--xem`, làm sạch ảnh; test `tools/tests/media.test.mjs`.
4. [x] `tools/package.mjs`, `tools/install.mjs`, `assets/nhip.ico`, `Nhip.cmd` dùng Node kèm gói, workflow đóng gói; test `tools/tests/package.test.mjs`; thử thật: giải nén bằng tar của Windows → cài → chạy máy chủ bằng Node kèm gói → cài đè → gỡ.
5. [ ] Chạy thật `ipa`, `image --auto/--xem` trên buổi học có từ vựng (gọi mạng, tải ảnh): chờ người học đồng ý.
