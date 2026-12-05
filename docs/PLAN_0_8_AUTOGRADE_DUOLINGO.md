# Kế hoạch 0.8: tự động nhờ Claude chấm từ app, giao diện kiểu Duolingo

Trạng thái: đã duyệt theo đề xuất (05/12/2026). **A1, A2 xong** (phát hành 0.7.1). **D0 xong**: số đo ở
[design/reference-tokens-duolingo.md](design/reference-tokens-duolingo.md). **D1–D6 bỏ** (05/12/2026): app được gộp
vào Nhịp và theo giao diện Nhịp, xem kế hoạch v4 `docs/ke-hoach-v4-gop-noi-viet.md` và ADR-006 trong thư mục Nhịp
(`E:\english-journal-main\english-journal-main\docs\`); sau phase G1 hai file này nằm trong repo này. Bản 0.7.0 đã lưu (tag
`v0.7.0`, bộ cài `dist/TOEIC-Speaking-Setup-0.7.0.exe`); 0.8 làm trên nhánh `feat/0.8-autograde-duolingo`.

Quyết định (mục E, "Duyệt theo đề xuất"): E1 làm chấm qua Claude Code, giữ hai cách cũ bên dưới; E2 nút
xanh đậm `#2f7a00`, liên kết `#1077b0`; E3 tải Nunito (OFL) đóng kèm app; E4 chữ nút viết thường như câu;
E5 làm A trước D; E6 làm trang đề hai lựa chọn, trạng thái chấm, "Luyện lại câu này", điểm mục tiêu, trang
trống có lời dẫn; **không** làm (a) bản sửa + câu trả lời mẫu, (b) chuỗi ngày luyện, (c) gợi ý làm lại sau
vài ngày.

A1 lệch so với A3: Claude Code 2.1.330 có nhận `--max-turns` nhưng không liệt kê trong `--help`; app thêm
`--no-session-persistence` (không lưu bản ghi phiên) và `--setting-sources project` (không nạp hook, plugin
của bạn); lời nhắn gửi qua stdin, là đúng nội dung prompt `grade_session` / `grade_writing` của server
(tách thành hàm `grading_prompt` dùng chung).

Yêu cầu: "nghiên cứu cách tự động yêu cầu chấm từ giao diện, tôi muốn giao diên doulingo, giao diện này
xấu quá trời, kích thước cũng".

## A. Tự động nhờ Claude chấm từ app

### A1. Hiện trạng

- **Claude Desktop / Claude Code:** học viên bấm "Chép lời nhắn", dán vào Claude rồi gửi. Miễn phí theo gói,
  nhưng phải tự chuyển cửa sổ và dán.
- **Claude API:** bấm "Chấm ngay qua API" là chấm luôn trong app, nhưng tính phí theo token và cần API key.

### A2. Các cách đã tìm (đọc tài liệu chính thức ngày 05/12/2026)

| Cách | Tự động hết? | Dùng gói Claude có sẵn? | Ghi chú |
|---|---|---|---|
| **Claude Code chạy ngầm** (`claude -p`) | Có: app chạy, chờ, đọc kết quả | Có (gói Pro/Max đang đăng nhập) | Cách duy nhất vừa tự động vừa không cần API key. Máy bạn đã có Claude Code 2.1.330, đăng nhập bằng gói Max. |
| Link `claude://` mở Claude Desktop, điền sẵn lời nhắn | Không: bạn vẫn phải bấm Gửi; app không đọc được trả lời | Có | Trang hỗ trợ của Anthropic có nhắc; tôi mới đọc đoạn trích, chưa thử. Chỉ đỡ được bước dán. |
| Claude Agent SDK | Có | **Không**: tài liệu yêu cầu API key, không cho app bên thứ ba dùng đăng nhập claude.ai | Không khác chế độ API đang có. |
| Claude API (đang có) | Có | Không: tính phí | Giữ nguyên. |

Nguồn: code.claude.com/docs/en/headless, …/cli-reference, …/authentication, …/legal-and-compliance,
…/agent-sdk/overview; support.claude.com/en/articles/14729294-open-claude-desktop-with-a-link.

### A3. Đề xuất: nút "Chấm tự động (Claude Code)"

Ở trang Xem lại (Speaking và Writing), thêm cách chấm thứ ba, đặt lên đầu khi máy có Claude Code đã đăng nhập:

1. **Kiểm tra:** app chạy `claude --version` và `claude auth status --text` (nhanh, không tốn lượt). Không có
   Claude Code thì nút ẩn, kèm dòng hướng dẫn cài.
2. **Chạy:** app chạy `claude -p "<lời nhắn chấm bài, như bản chép hiện nay>"` trong một thư mục tạm của app,
   với:
   - `--strict-mcp-config --mcp-config <file JSON chỉ có server toeic-speaking của app>`: chỉ nạp server của
     app, không nạp server hay hook nào khác;
   - `--allowedTools` chỉ các tool đọc bằng chứng và gửi điểm của app (`mcp__toeic-speaking__…`),
     `--permission-mode dontAsk`: tool khác bị từ chối, không bao giờ đứng chờ hỏi quyền;
   - `--output-format stream-json --verbose`: app đọc từng bước để hiện tiến độ ("Đã chấm 4/11 câu");
   - `--max-turns` có giới hạn, và nút Dừng (tắt tiến trình).
   - Nếu máy có biến `ANTHROPIC_API_KEY`, Claude Code sẽ dùng key đó (tính phí) thay cho gói. App bỏ biến này
     khỏi môi trường của tiến trình để luôn dùng gói.
3. **Kết quả:** điểm vẫn đi qua các tool MCP hiện có (`submit_item_grade`, `submit_session_summary`…), nên vẫn
   qua đúng bộ kiểm tra của app; khoảng điểm vẫn do app tính. Xong thì trang Xem lại tự tải lại.
4. **Màn hình nói rõ thứ gì được gửi đi** (SPEC 14.2): giống cách dán vào Claude, tức là chữ và số đo của bài
   nói (hoặc bài viết và tranh) được gửi lên Claude; bản ghi âm không rời máy.

Giới hạn cần biết:
- Mỗi lần chấm tốn lượt dùng của gói Max như khi bạn tự dán vào Claude. Chấm nhiều liên tục có thể chạm
  giới hạn của gói.
- Tài liệu của Anthropic cho phép người dùng đăng nhập gói của mình vào **bản Claude Code gốc**. App chỉ gọi
  bản `claude` đã cài trên máy bạn, cho chính bạn dùng. Nếu sau này đem app cho người khác dùng, tài liệu
  hướng về API key: nên hỏi Anthropic trước.
- Phải thử một lần cú pháp `--allowedTools` cho tool MCP trên bản Claude Code của máy (tài liệu chỉ có ví dụ
  gần giống).

## B. Giao diện kiểu Duolingo

### B1. Số đo (đo trên duolingo.com bằng computed style, màn 1024 px, ngày 05/12/2026)

| Vai trò | Giá trị Duolingo | Chỗ dùng |
|---|---|---|
| Chữ chính | `#4b4b4b` (tương phản 8,7:1 trên trắng) | tiêu đề, chữ thường |
| Chữ phụ | `#777777` (4,5:1) | mô tả |
| Xanh lá chính | `#58cc02`, vệt đáy `#58a700` | nút chính, chữ nhấn |
| Xanh dương | `#1cb0f6` | nút phụ (chữ), liên kết |
| Viền | `#e5e5e5`, 2 px | thẻ, nút phụ |
| Nền khối nhạt | `#ddf4ff` | khối thông tin |
| Nút chính | cao 50 px, bo 12 px, chữ 15 px đậm 700, IN HOA, giãn chữ 0,8 px, đệm ngang 16 px, nền `#58cc02` + bóng đặc `0 4px 0 #58a700` | |
| Nút phụ | nền trắng, viền 2 px `#e5e5e5` + bóng `0 2px 0 #e5e5e5`, chữ xanh dương, bo 12 px | |
| Tiêu đề trang | 32 px, đậm 700 | |
| Chữ thường | 17 px, dòng 24 px | |
| Font | Feather (tiêu đề) và "duolingo-sans": font riêng của Duolingo, không dùng được | thay bằng **Nunito** (giấy phép OFL, có tiếng Việt, cùng dáng chữ tròn) |

Chưa đo được: phần học sau đăng nhập (thanh bên, thẻ bài học, thanh tiến độ), vì trang `/learn` đòi đăng
nhập; trạng thái nhấn/hover của nút, vì stylesheet của họ chặn đọc từ trang khác. Theo thói quen của
Duolingo, khi nhấn, nút lún xuống 4 px và mất vệt đáy; tôi sẽ làm vậy và ghi rõ là không đo.

### B2. Kích thước (so với bây giờ)

| | Bây giờ (GOV.UK) | Đề xuất (Duolingo) |
|---|---|---|
| Chữ thường | 19 px | 17 px |
| Tiêu đề trang | 36 px | 32 px |
| Tiêu đề khối | 24 px | 22 px |
| Nút | 44 px, góc vuông | 50 px nút chính / 44 px nút trong danh sách, bo 12 px |
| Thẻ | viền 1 px, góc vuông | viền 2 px `#e5e5e5`, bo 16 px |
| Khung nội dung | 960 px | 1056 px; trang chủ có cột phụ bên phải như Duolingo (việc tiếp theo, chuỗi ngày luyện) |

### B3. Cách làm (theo quy trình 7 bước bạn đưa trước đây)

- D0: ghi số đo vào `docs/design/reference-tokens-duolingo.md` (bảng trên, thêm số đo nếu bạn đăng nhập
  Duolingo trong khung trình duyệt để tôi đo phần học).
- D1: thay `DESIGN.md` và token trong `app.css` (màu, chữ, bo góc, bóng); tự host Nunito.
- D2: dựng lại component ở `/styleguide.html`: nút 3D, thẻ, nhãn, ô nhập, ô đánh dấu, tab, mở rộng.
- D3–D6: dựng lại từng trang: thanh đầu và điều hướng → trang chủ → Luyện câu → Xem lại → Cài đặt và các trang
  phụ. Mỗi trang: chụp ở 1366 px và 1920 px, so với số đo, chạy `impeccable detect`, sửa đến khi khớp.
- **Màn thi không đổi** (giữ giống máy thi ETS).

### B4. Lệch có chủ đích so với Duolingo

- Chữ trắng trên `#58cc02` chỉ đạt **2,1:1**, dưới mức 4,5:1 mà app đang bắt buộc (test chặn). Đề xuất: nút
  chính dùng xanh đậm hơn `#2f7a00` (5,4:1) với vệt đáy tối hơn; `#58cc02` giữ cho chữ nhấn lớn, dấu tích,
  thanh tiến độ. Tương tự, chữ liên kết dùng `#1077b0` (4,9:1) thay `#1cb0f6` (2,4:1).
- Duolingo viết hoa chữ trên nút. Tiếng Việt viết hoa có dấu khó đọc hơn, nên đề xuất viết thường như câu.

## C. Tham khảo các trang luyện thi TOEIC ở Việt Nam, và UX dễ dùng

### C1. Đã xem gì (05/12/2026)

- **STUDY4** (study4.com): mở trực tiếp thư viện đề TOEIC, TOEIC SW và trang một đề Speaking.
- **Prep** (prepedu.com): mở trang bộ đề "Real tests Speaking & Writing" và bài giới thiệu phòng luyện 4 kỹ
  năng. Phần làm bài và trang kết quả đòi đăng nhập, nên tôi chưa xem tận mắt; phần dưới về kết quả của Prep là
  theo lời họ tự mô tả.
- **ZIM, IIG Việt Nam:** chỉ tìm thấy bài viết và bài mẫu, không thấy phòng luyện SW công khai để xem.
- Chỉ học **cách tổ chức**, không chép hình ảnh, logo hay chữ của các trang này.

### C2. Mẫu đáng học

| Thấy ở đâu | Họ làm gì | Áp vào app |
|---|---|---|
| STUDY4, trang một đề | Hai tab **"Luyện tập"** (đánh dấu phần muốn làm, chọn giới hạn giờ, để trống là không giới hạn) và **"Làm full test"**. Có dòng nhắc: chỉ full test mới quy ra thang điểm thật. | Đúng cách 0.7 đã làm (bài luyện không có khoảng 0–200), nên giữ. Gộp thêm: bấm vào một đề mở **một trang đề** có hai lựa chọn "Thi cả đề" / "Luyện từng câu", thay vì phải sang trang "Luyện câu" rồi tìm lại đề. Trang "Luyện câu" vẫn giữ cho việc luyện nối nhiều đề. |
| STUDY4, thẻ đề | Mỗi thẻ: tên, thời lượng, số phần, số câu, số người đã làm, nhãn kỹ năng, một nút. | Thẻ đề ở trang chủ thêm "đã làm N lần, lần gần nhất …" và chỉ một nút chính. |
| STUDY4 | Chọn **giao diện làm bài**: "Mặc định" hoặc giống máy thi ("TOEIC Speaking v2"). | App chỉ có giao diện giống máy thi ETS, đúng ý bạn; giữ nguyên, không thêm lựa chọn. |
| STUDY4, nhãn | Mỗi phần có nhãn dạng câu (ví dụ "câu hỏi hàm ý") để luyện theo dạng. | Để sau; bộ đề hiện chưa có dữ liệu chủ đề. |
| Prep, trang bộ đề | Danh sách đề đánh số, mỗi dòng: tên, nhãn Speaking/Writing, nút "Làm ngay →". | Giống danh sách đề hiện nay; chỉ làm gọn theo B. |
| Prep, kết quả (theo lời Prep) | Chấm theo **từng tiêu chí của IIG**, **nhận xét song ngữ Anh–Việt**, **bản sửa giữ nguyên ý của học viên**, **bài mẫu điểm cao**. | App đã chấm theo tiêu chí. Có thể thêm "bản sửa giữ ý của bạn" và "câu trả lời mẫu" cho từng câu: phải sửa lời nhắn chấm và tool MCP (thêm trường), nên hỏi bạn ở E6. |
| Bình luận trên STUDY4 (trang Speaking Test 1) | Nhiều người kêu: không nộp được bài, không bấm dừng ghi âm được, không biết bài nói có được chấm không, không có bài mẫu. | Ba bài học: (1) mỗi câu ghi xong là lưu ngay (app đã làm), nói rõ "đã lưu"; (2) mỗi bài làm luôn có **trạng thái chấm** rõ ràng: Chưa chấm / Đang chấm 4/11 / Đã chấm; (3) có bài mẫu (E6). |
| Khắp các trang | Người học nói bằng **điểm mục tiêu** ("aim 310+"). | Thêm **điểm mục tiêu** ở Cài đặt; trang chủ hiện khoảng điểm gần nhất so với mục tiêu. |

### C3. Nguyên tắc "dễ dùng" cho app (từ ui-ux-pro-max và cách học có cơ sở)

Tra bộ hướng dẫn UX của ui-ux-pro-max (`--domain ux`): có kết quả cho **tiến độ nhiều bước** ("Bước 2/4") và
**trang trống** (luôn có lời dẫn và một việc để bấm). Câu tra về động lực học, chuỗi ngày luyện thì không có kết
quả; phần đó dưới đây là kiến thức chung về cách học (luyện bằng cách làm bài, luyện giãn cách, phản hồi cụ thể
ngay sau khi làm), không lấy từ cơ sở dữ liệu nào.

1. **Mỗi trang một việc chính, một nút chính.** Trang chủ: "Việc nên làm tiếp". Trang đề: "Bắt đầu". Trang Xem
   lại: "Chấm bài" khi chưa chấm, "Luyện lại câu yếu nhất" khi đã chấm.
2. **Luôn biết mình đang ở đâu:** tiến độ "Câu 3/11" khi thi (đã có), "Đã chấm 4/11" khi chấm tự động (A),
   "Phần luyện 2/3" khi luyện nối (đã có).
3. **Từ kết quả đi thẳng tới luyện:** ở trang Xem lại, mỗi câu có nút "Luyện lại câu này" mở thẳng
   `exam.html?exam=…&q=…`. Trang chủ gợi ý phần có điểm thấp nhất trong các bài gần đây.
4. **Luyện giãn cách, nhẹ nhàng:** gợi ý làm lại một câu yếu sau vài ngày; không ép, không thông báo.
5. **So với chính mình:** ở trang Xem lại, nghe lại lần trước của cùng câu đó để so.
6. **Trang trống có lời dẫn:** chưa có đề thì chỉ cách thêm đề; chưa có bài thì một nút "Làm đề đầu tiên".
7. **Không khoe thứ không có:** không đặt huy hiệu, bảng xếp hạng hay chuỗi ngày kiểu trò chơi khi chưa có dữ liệu
   thật để hiện; "chuỗi ngày luyện" ở B2 chỉ làm nếu bạn muốn (E6).

## D. Các phase

| Phase | Việc | Kiểm tra |
|---|---|---|
| A1 | Backend: kiểm tra Claude Code, chạy `claude -p` có giới hạn, đọc stream-json thành tiến độ, nút Dừng | Test với một "claude" giả (script) trả stream-json mẫu; một lần chấm thật bài Writing có sẵn |
| A2 | Nút "Chấm tự động" ở hai trang Xem lại, thanh tiến độ, dòng nói rõ thứ gì được gửi | e2e với Claude giả |
| D0–D6 | Giao diện Duolingo như B3 | ảnh trước/sau ở 1366 và 1920 px, `impeccable detect`, e2e |
| U | Những việc ở C2–C3 bạn chọn ở E6 (trang đề hai lựa chọn, trạng thái chấm, "Luyện lại câu này", điểm mục tiêu…), làm cùng lúc với trang tương ứng ở D3–D6 | e2e cho từng luồng, ảnh ở 1366 và 1920 px |
| R | 0.8.0: README, CHANGELOG, LICENSES (Nunito, OFL), test, commit, merge, đóng gói, cài thử | cả bộ test qua, bộ cài chạy |

## E. Cần bạn quyết

1. **Chấm tự động qua Claude Code** như A3 (dùng gói Max, tốn lượt của gói)? Có giữ hai cách cũ (chép lời
   nhắn, API) không? Đề xuất: làm, và giữ cả hai cách cũ bên dưới.
2. **Màu theo B4:** dùng xanh đậm hơn cho nút để đủ tương phản (đề xuất), hay giữ đúng `#58cc02` dù chữ khó
   đọc và phải bỏ quy tắc 4,5:1?
3. **Font Nunito:** cho phép tải bộ font Nunito (giấy phép SIL OFL 1.1, khoảng 200–400 KB, từ Google Fonts /
   kho GitHub của font) để đóng kèm app? Nếu không, dùng font hệ thống (Segoe UI) với cùng màu và hình khối.
4. **Chữ trên nút:** viết thường như câu (đề xuất) hay IN HOA như Duolingo?
5. **Làm phần nào trước:** A (chấm tự động) rồi mới D (giao diện) (đề xuất, vì A nhỏ và dùng được ngay), hay
   ngược lại?
6. **Việc nào ở C2–C3 đưa vào 0.8?** Đề xuất làm: trang đề có hai lựa chọn "Thi cả đề / Luyện từng câu",
   trạng thái chấm ở mỗi bài, nút "Luyện lại câu này", điểm mục tiêu, trang trống có lời dẫn. Cần bạn quyết
   riêng: (a) thêm "bản sửa giữ ý của bạn" và "câu trả lời mẫu" vào kết quả chấm (sửa lời nhắn chấm và tool
   MCP, mỗi lần chấm dài hơn); (b) chuỗi ngày luyện ở trang chủ; (c) gợi ý làm lại câu yếu sau vài ngày.
