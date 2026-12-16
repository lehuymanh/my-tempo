# Kế hoạch: nâng cấp giao diện, MCP, trang Cài đặt và lời nhắn chép sang Claude

Trạng thái: **đã duyệt cả 4 đề xuất** (03/12/2026). Phần giao diện nối tiếp
[PLAN_UI_REDESIGN.md](PLAN_UI_REDESIGN.md) (hệ màu, chữ, nguyên tắc đã chốt 26/11 giữ nguyên).

Yêu cầu gốc: "upgrade giao diện nhé, đồng thời nghiên cứu phần mcp, tôi thấy cần tăng khả năng làm
việc của claude cũng như độ chính xác, phần cài đặt cũng cần hiển thị rõ hơn, hướng dẫn dễ hiểu hơn,
cấu hình lưu ở đâu hay thực hiện như nào. Phần prompt copy từ web để đưa vào claude code cũng cần tối
ưu để hoạt động chính xác".

Ràng buộc: không đụng màn thi (phải giống đề thật); giữ nguyên thay đổi đang dở của phiên chính (bỏ
From/To ở email Writing trong `writing-edit.js`, `writing-review.js`, `writing-runner.js`,
`server.py`, `writing_import.py`). Không thêm thư viện mới.

---

## 1. Hiện trạng (đã đọc code và chạy app thật ở cổng 8797)

### 1.1 MCP server (`mcp_server/server.py`, SDK `mcp` 2.3.0, lớp `MCPServer`)

Đã tốt: tool có `title`, annotations read-only/ghi, `outputSchema` + `structuredContent`, lỗi trả bằng
`ToolError` (thành kết quả `isError`, Claude đọc được và tự sửa), ảnh đề gửi kèm dạng image content,
overview có `next_step`, có hai prompt `grade_session` / `grade_writing`.

Chỗ làm Claude chậm hoặc sai:

| # | Vấn đề | Hậu quả |
|---|---|---|
| M1 | `submit_item_grade`, `submit_writing_grade` và hai tool tổng kết nhận `grade: dict[str, Any]`. inputSchema chỉ nói "object bất kỳ"; cấu trúc thật nằm trong `schemas/*.schema.json`, Claude không thấy. | Claude đoán tên trường từ docstring, bị từ chối rồi gửi lại 2–3 lần mỗi câu; tốn lượt, dễ bỏ dở giữa chừng. |
| M2 | Không có prompt cho **điền đề Writing** và **đánh dấu đề video**; quy trình chỉ nằm trong một đoạn `INSTRUCTIONS` dài. | Lời nhắn "Điền đề Writing writing:…" bắt Claude tự suy ra các bước; hay quên cắt tranh hoặc chép sai chữ. |
| M3 | Lỗi Writing gộp thành một chuỗi (`Fix it: {exc}`), không liệt kê từng lỗi như Speaking. | Khó sửa đúng chỗ. |
| M4 | `INSTRUCTIONS` không nói: id luôn lấy từ tool `list_*`, mã đề Writing dạng `writing:<thư mục>`, trả lời người học bằng tiếng Việt. | Claude đôi khi dùng tên đề thay cho id, gặp lỗi "No exam". |
| M5 | Prompt chưa có gợi ý điền (completion) cho `session_id` / `exam_id`. | Chọn prompt trong Claude Desktop phải tự gõ id. |
| M6 | Không biết Claude đã thực sự gọi được app hay chưa (chỉ biết file cấu hình đã được ghi). | Không phân biệt được "chưa khởi động lại Claude" với "kết nối hỏng". |

### 1.2 Lời nhắn chép sang Claude

| Nút | Đang chép | Vấn đề |
|---|---|---|
| Xem lại bài Speaking, "Chấm bằng Claude" (`review.js`) | `Chấm bài thi <id>` | Không nói dùng server nào, tool nào, phải có tổng kết; trong Claude Code dễ bị hiểu thành việc sửa code. |
| Xem lại bài Writing (`writing-review.js`) | `Chấm bài Writing <id>` | Như trên. |
| Sửa đề Writing, "Nhờ Claude điền đề" (`writing-edit.js`) | `Điền đề Writing writing:<id>` | Không nhắc: đọc nguồn, chép nguyên văn, Q6–7 không có From/To, cắt tranh Q1–5, báo lại lỗi còn sót. |

Người dùng không thấy trước câu sẽ được chép; khi Claude chưa kết nối thì chỉ trang Speaking có nhắc.

### 1.3 Trang Cài đặt

Chỉ có 4 thẻ: Mic, Độ ổn định, "Chấm bằng Claude" (một nút kết nối), API key. Thiếu:

- Dữ liệu nằm ở đâu: thư mục dữ liệu (`%LOCALAPPDATA%\toeic-grader`), đề thi, CSDL `toeic.sqlite3`,
  file `config.toml` (có hay chưa, đang dùng giá trị mặc định nào), thư mục mô hình.
- File cấu hình Claude Desktop nào được ghi, nội dung mục `toeic-speaking`, bản sao lưu ở đâu.
- API key cất ở đâu: Windows Credential Manager, mục `toeic-grader` / `anthropic-api-key`.
- Cách dùng với **Claude Code** (chưa có gì).
- Hướng dẫn theo bước, mỗi bước có trạng thái; hiện chỉ là một đoạn văn và một nút.

Trên máy thật, thẻ Claude báo "đang dùng toeic-speaking của một bản app khác (…\Programs\TOEIC
Speaking\python\python.exe …)". Thông báo đúng, nhưng người dùng không biết bản nào là bản nào và nên
chọn bản nào.

### 1.4 Giao diện chung

- Tên app trên thanh trên vẫn là "Luyện TOEIC Speaking" dù đã có Writing.
- Khối "Chấm bằng Claude" ở hai trang xem lại: hai cách chấm (Claude Desktop theo gói, API tính phí)
  đứng ngang nhau, chưa nói rõ khác nhau ở đâu.
- Các trang ngoài màn thi (trang chủ, xem lại, sửa đề, Cài đặt) chưa được audit bằng impeccable.

---

## 2. Đề xuất

Bốn phần. Mỗi phần chạy test xong mới sang phần sau.

### P1. MCP: Claude làm đúng ngay lần đầu

1. **Cho Claude thấy schema thật của tham số** (M1): gắn JSON Schema có sẵn trong `schemas/` vào tham
   số bằng `Annotated[dict[str, Any], WithJsonSchema(...)]` (Pydantic, đã có). inputSchema của
   `submit_item_grade` / `submit_writing_grade` / `submit_session_summary` /
   `submit_writing_summary` sẽ có đủ trường bắt buộc, enum, min/max. Validation phía server giữ nguyên
   làm chốt chặn. Các file schema này không dùng `$ref`, gắn thẳng được. Test đọc `list_tools` để
   kiểm tra.
2. **Lỗi Writing liệt kê từng dòng** (M3), cùng mẫu với Speaking: "rejected, nothing saved. Fix and
   resubmit:\n- …", kèm đường dẫn trường (`feedback_vi.issues[0].quote`).
3. **Hai prompt mới** (M2): `fill_writing_exam(exam_id)` và `mark_video_exam(exam_id)`, nội dung ở
   `prompts/fill_writing_exam.md` và `prompts/mark_video_exam.md`: các bước gọi tool, quy tắc chép
   nguyên văn, Q6–7 chỉ có `subject/sent/body` + `directions`, cắt tranh bằng `{source, crop}`, cuối
   cùng báo các `problems` còn lại. Rút `INSTRUCTIONS` gọn lại thành mục lục trỏ tới 4 prompt.
4. **Ghi rõ quy ước vào INSTRUCTIONS** (M4): id lấy từ tool `list_*`, không tự đặt; mã đề Writing dạng
   `writing:<thư mục>`; nhận xét bằng tiếng Việt; khoảng 0–200 lấy nguyên từ app.
5. **Completion cho prompt** (M5): `@mcp.completion()` gợi ý `session_id` (bài đã phân tích / đã nộp)
   và `exam_id` (đề Writing chưa sẵn sàng, đề video) theo phần đã gõ. Kiểm tra chữ ký API trong SDK
   2.3.0 trước khi viết; nếu SDK không hỗ trợ completion cho prompt thì bỏ mục này và ghi lại.
6. **Ghi lần gọi gần nhất** (M6, *cần bạn duyệt*, câu hỏi 2): mỗi lần một tool chạy, server ghi
   `<data_dir>/mcp_last_call.json` `{at, tool}`. Trang Cài đặt hiện "Claude gọi app lần cuối: 10:42,
   tool list_sessions". Không ghi nội dung tham số.
7. Test: inputSchema có trường bắt buộc; prompt mới render đủ; lỗi Writing nhiều dòng; completion.

Không làm: đổi tên tool hiện có (Claude Desktop của bạn đang dùng), gộp tool, thêm tool đọc lại điểm
(overview và `get_writing_test` đã có cờ `graded`).

### P2. Lời nhắn chép sang Claude

Một module chung `js/claude-ask.js` dựng lời nhắn, ba trang dùng lại. Lời nhắn chạy được cả trong
Claude Desktop lẫn Claude Code: nêu tên server, id chính xác, các bước và kết quả cần báo lại. Ví dụ:

```
Dùng MCP server toeic-speaking để chấm bài TOEIC Speaking, session_id = "2026-12-03-1015-ab12".
Làm theo prompt grade_session của server: get_session_overview → get_rubric (mỗi loại câu một lần)
→ get_item_evidence rồi submit_item_grade cho đủ Q1–11 → submit_session_summary.
Nhận xét bằng tiếng Việt. Khoảng điểm 0–200 lấy nguyên từ submit_session_summary.
Nếu không thấy tool toeic-speaking, dừng lại và báo tôi kiểm tra trang Cài đặt của app.
```

Writing (`grade_writing`, Q1–8) và điền đề (`fill_writing_exam`, mã `writing:<id>`, chép nguyên
văn, không From/To, cắt tranh, báo lỗi còn sót) viết theo cùng mẫu.

Giao diện nút: câu sẽ chép hiện sẵn trong một khung mở ra được (`<details>` "Xem lời nhắn"), nút "Chép
lời nhắn", và một dòng trạng thái kết nối (Claude Desktop đã/chưa kết nối, link Cài đặt) ở cả ba
trang. Ở `writing-edit.js` / `writing-review.js` chỉ thay khối nút này, giữ nguyên phần From/To đang
sửa.

### P3. Trang Cài đặt: thấy rõ, làm theo bước

API mới `GET /api/setup` (chỉ đọc, chỉ nhận từ localhost như các API khác) trả về đường dẫn và trạng
thái; `claude_desktop.py` thêm hàm tạo lệnh cho Claude Code. Trang chia 5 khu:

1. **Kết nối Claude Desktop** (miễn phí theo gói Claude):
   - Bước 1: cài Claude Desktop (đã thấy / chưa thấy).
   - Bước 2: bấm "Kết nối" (file nào được ghi, có sao lưu).
   - Bước 3: thoát hẳn Claude Desktop rồi mở lại.
   - Bước 4: thử, bằng nút chép lời nhắn kiểm tra "Dùng toeic-speaking gọi list_sessions và cho tôi
     xem 3 bài gần nhất".

   Mỗi bước có dấu xong/chưa. Khi Claude Desktop đang trỏ tới bản app khác, nói rõ đó là "bản cài
   đặt" hay "bản phát triển" (dựa vào `bundle_root()`) và nên chọn bản nào. Mục mở rộng "Cấu hình thủ
   công" hiện đoạn JSON `mcpServers.toeic-speaking` để tự dán.
2. **Dùng với Claude Code**: lệnh điền sẵn đường dẫn, có nút chép:
   `claude mcp add --scope user toeic-speaking -- "<python.exe>" -m toeic_grader.cli.mcp --config "<config.toml>"`
   (cú pháp đã kiểm bằng `claude mcp add --help`), kèm lệnh kiểm tra `claude mcp list`.
3. **Chấm qua Claude API (tính phí)**: các bước tạo key ở console.anthropic.com, dán key, chọn model
   mặc định. Ghi rõ "Key cất trong Windows Credential Manager, mục toeic-grader, không ghi ra file" và
   cách xóa.
4. **Dữ liệu và cấu hình nằm ở đâu**: bảng gồm thư mục dữ liệu, đề thi, CSDL, bài đã làm, mô hình,
   file `config.toml` (đang dùng, hoặc chưa có thì app dùng mặc định; biến môi trường
   `TOEIC_DATA_DIR`, `TOEIC_CONFIG` nếu đang đặt), file cấu hình Claude Desktop, API key. Mỗi dòng có
   nút "Chép đường dẫn" và "Mở thư mục" (*cần duyệt*, câu hỏi 1; server chỉ mở theo khóa trong một
   danh sách cố định, không nhận đường dẫn tùy ý).
5. **Thu âm**: thẻ Mic và Độ ổn định chuyển xuống cuối.

CLI: `toeic-app config show` in thêm phần "Nằm ở đâu" (file config, thư mục dữ liệu, CSDL);
`connect-claude` in thêm lệnh cho Claude Code. README: viết lại mục "Kết nối Claude" theo các bước
trên.

### P4. Nâng cấp giao diện (impeccable)

1. Chạy `impeccable` (critique + audit) trên trang chủ, Cài đặt, xem lại Speaking, xem lại Writing,
   sửa đề Writing; giữ hệ màu và chữ đã chốt ở PLAN_UI_REDESIGN.
2. Sửa các lỗi P0–P1 mà audit tìm ra; P2–P3 ghi lại để bạn chọn.
3. Đổi tên trên thanh trên thành "Luyện TOEIC" (*cần duyệt*, câu hỏi 3); thêm mục "Writing" vào thanh
   điều hướng nếu audit thấy khó tìm.
4. Khối "Chấm điểm" ở hai trang xem lại: hai thẻ cạnh nhau, "Claude Desktop / Claude Code: miễn phí
   theo gói của bạn" và "Claude API: chấm ngay trong app, tính phí"; mỗi thẻ có một câu nói thứ gì
   được gửi đi (SPEC 14.2).
5. Không đụng `exam.html`, `video-exam.html`, `writing-exam.html`, `marker.html`.

---

## 3. Cần bạn quyết

1. **Nút "Mở thư mục"** trong bảng "nằm ở đâu" (mở Explorer qua `os.startfile`, chỉ với các thư mục cố
   định của app)? Đề xuất: **có**. Nếu không, chỉ có nút chép đường dẫn.
2. **Ghi "lần cuối Claude gọi app"** (`mcp_last_call.json`, chỉ giờ và tên tool)? Đề xuất: **có**. Đây
   là cách duy nhất để trang Cài đặt nói chắc chắn "đã kết nối được".
3. **Đổi tên app trên giao diện** thành "Luyện TOEIC" (tên bộ cài và thư mục cài vẫn giữ "TOEIC
   Speaking" để bản đã cài không bị vỡ)? Đề xuất: **có**.
4. **Lời nhắn chép sang Claude viết bằng tiếng Việt, giữ tên tool tiếng Anh** như ví dụ ở P2? Đề xuất:
   **có**.

Không có quyết định nào thuộc SPEC 14.1.

## 4. Kiểm tra cuối mỗi phần

- `.venv/Scripts/python.exe -m pytest -q`; e2e với
  `TOEIC_E2E_CHROMIUM="C:/Program Files/Google/Chrome/Application/chrome.exe"`.
- Xem tận mắt trong trình duyệt: Cài đặt, hai trang xem lại, sửa đề (cổng 8797, dữ liệu thật, chỉ xem).
- P1: gọi `list_tools` qua client MCP trong test để xác nhận inputSchema; nếu bạn muốn thì thử một lượt
  chấm Writing thật qua Claude Desktop (không bắt buộc).
- Cập nhật CHANGELOG mục "Chưa phát hành" và README; LICENSES không đổi (không thêm thư viện).
- Không commit trừ khi bạn bảo; không commit `.claude/`.

## 5. Thứ tự và phối hợp với phiên chính

Phiên chính đang sửa `writing-edit.js`, `writing-review.js`, `writing-runner.js` và `server.py`; P1 và
P2 đụng đúng các file đó. Vì vậy làm P3 trước (file riêng: `settings.*`, `claude-connect.js`,
`claude-api.js`, `claude_desktop.py`, `web/api.py`, `cli/app.py`), rồi P1, P2, P4. Trước khi sửa một
file dùng chung, đọc lại bản hiện tại và chỉ thay đúng khối cần đổi.
