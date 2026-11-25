# Kế hoạch Giai đoạn 3: MCP server `toeic-mcp`

Trạng thái: **đã duyệt ngày 25/11/2026 theo đề xuất**: A dùng hàm quy đổi ở mục 7; B làm tool tách đề video; C làm bản
xem điểm tối giản trong app; D thêm `mcp` 2.3.0.

Ngày 25/11/2026. Theo SPEC mục 8, 10, 11, 12 và 13, cùng các quyết định ở `PLAN_NEXT_PHASES.md` (mục 2.2 và 9).

**Mục tiêu:** bạn mở Claude (Claude Desktop hoặc Claude Code), nhắn "chấm bài thi gần nhất". Claude gọi tool của
app để lấy bằng chứng, chấm theo rubric, rồi ghi điểm ngược lại vào app. Chế độ này dùng gói Claude sẵn có, không
tốn phí API.

**Đạt khi** (SPEC 13):
1. MCP Inspector gọi được mọi tool.
2. Trong Claude Desktop, câu "chấm bài thi gần nhất" chạy hết quy trình và lưu đủ 11 điểm câu cùng tổng kết.
3. Điểm sai schema bị từ chối, kèm thông báo nói rõ sai ở đâu.

**Chọn model:** model do ứng dụng Claude chọn, không phải app. Bạn chọn Sonnet 5.5 hoặc Haiku 5.5 ở ô chọn model của
Claude Desktop hay Claude Code. App ghi lại model đã chấm nếu Claude cho biết (tham số tùy chọn của
`submit_item_grade`).

## 1. Thư viện và phiên bản (đã tra tài liệu ngày 25/11/2026)

| Thành phần | Phiên bản | Giấy phép | Ghi chú |
|---|---|---|---|
| `mcp` (MCP Python SDK) | 2.3.0 (02/10/2026) | MIT | Hỗ trợ spec 2026-07-28 (không có `initialize`, không có session) và vẫn phục vụ client đời 2025. Lớp server là `MCPServer` (`from mcp.server import MCPServer`); `FastMCP` đã bị bỏ hẳn. |
| `@anthropic-ai/mcpb` (CLI đóng gói) | 2.1.2 | MIT | Chỉ dùng lúc đóng gói, cài bằng npm, không vào app. Máy bạn đã có Node 24. |
| MCP Inspector | chạy qua `npx` | (sẽ kiểm tra) | Chỉ để thử, không vào app. |

Những gì đã xác minh trong tài liệu SDK và sẽ dùng:
- Tool khai báo bằng `@mcp.tool(title=..., annotations=ToolAnnotations(read_only_hint=True, ...))`.
- Kiểu trả về (Pydantic model) chính là `outputSchema`. SDK tự tạo `structuredContent` kèm bản text, và tự kiểm tra
  dữ liệu trả về khớp schema.
- Ảnh trả về bằng `Image(data=..., format="png")` (`mcp.server.mcpserver`).
- Lỗi để Claude đọc và sửa: `raise ToolError("...")`, lỗi hiện ra với `isError`.
- Resource có tham số: `@mcp.resource("toeic://rubric/{task}")`. Prompt: `@mcp.prompt()`.
- Test trong bộ nhớ, không cần tiến trình riêng: `async with Client(server) as client`.
- Inspector: `uv run mcp dev <file>` (cần `npx`).

**Trước khi thêm vào `pyproject.toml`**, tôi sẽ liệt kê mọi gói phụ thuộc mà `mcp` kéo theo, kèm giấy phép, vào
`LICENSES.md`. Gặp gói GPL, LGPL hay NC thì dừng lại hỏi bạn.

## 2. Kiến trúc

- `toeic-mcp` là một tiến trình riêng, chạy qua stdio. Nó dùng chung `config.toml`, thư mục dữ liệu và
  `toeic.sqlite3` với web app. SQLite đã bật WAL, nên hai bên đọc ghi cùng lúc được.
- Code mới nằm trong `src/toeic_grader/mcp/` (server, tool) và `src/toeic_grader/grading/` (kiểm tra điểm, lưu
  điểm, quy đổi, báo cáo). Phần `grading/` dùng chung cho chế độ API ở Giai đoạn 4.
- **Không giữ trạng thái ẩn:** mọi tool nhận `session_id` hoặc `learner_id` (SPEC 8).
- **Tiến trình MCP không nạp các thư viện nặng** (faster-whisper, librosa, numpy). Một test sẽ kiểm tra điều này:
  import server xong thì các module đó vẫn chưa được nạp. Nhờ vậy Claude khởi động server nhanh và tốn ít RAM.
- **Trạng thái session:** `analyzed` → `graded` khi đủ 11 điểm câu và có tổng kết. Chấm lại thì ghi đè điểm cũ;
  điểm cũ được chép sang bảng lịch sử (mục 6) để không mất.
- **Server từ chối chấm session chưa phân tích xong.** Câu nào còn `pending` hay `failed` thì tool báo rõ câu nào,
  và gợi ý chạy `toeic-app analyze`.

## 3. Tool (SPEC 8)

Tất cả trả `structuredContent` kèm bản text ngắn. Tool chỉ đọc được đánh dấu `read_only_hint=True`.

| Tool | Chỉ đọc | Trả về |
|---|---|---|
| `list_sessions(learner_id?, status?, limit=10)` | có | Mã bài, ngày, tên đề, trạng thái `recorded / analyzed / graded`, số câu đã phân tích và đã chấm. |
| `get_session_overview(session_id)` | có | Đề, 11 câu kèm dạng câu, trạng thái, thời lượng so với cửa sổ trả lời, các cờ chất lượng. Kèm một lần bảng định nghĩa chỉ số (`metric_definitions`) để không phải gửi lại ở từng câu. |
| `get_item_evidence(session_id, q)` | có | Bằng chứng gọn của câu đó cùng đề bài. Câu 3–4 kèm ảnh tranh; câu 8–10 kèm ảnh tài liệu. Kèm `expected_facts` và `scene_notes` nếu đề có. |
| `get_rubric(task)` | có | Rubric diễn đạt lại của dạng câu đó cùng các quy tắc chặn (mục 4). |
| `submit_item_grade(session_id, q, grade, model?)` | không | Kiểm tra rồi lưu. Sai thì báo lỗi rõ để Claude sửa (mục 5). |
| `submit_session_summary(session_id, summary)` | không | Cần đủ 11 điểm câu. Kiểm tra và lưu tổng kết, rồi trả về tổng điểm thô và **khoảng điểm do app tính** (mục 7). |
| `get_learner_history(learner_id, limit=10)` | có | Điểm các lần trước (tổng thô, khoảng điểm, điểm từng câu), để Claude nhận xét tiến bộ. |

**Bằng chứng gọn cho `get_item_evidence`** (SPEC yêu cầu dưới khoảng 8.000 token). File evidence thật của câu 11
trong bài bạn đã làm nặng 26,7 KB, tức khoảng 7–8 nghìn token, nên phải rút gọn:
- bỏ `config`, `tools`, `stage_seconds` (Claude không cần);
- `metric_definitions` chuyển sang `get_session_overview` (gửi một lần);
- danh sách từ viết gọn thành `[từ, giây bắt đầu, độ tin cậy]`, giữ đủ mọi từ;
- giữ nguyên `measurement_limits`, cờ chất lượng, chỉ số trôi chảy, ngữ điệu, phát âm, đối chiếu nội dung.

Một test sẽ đo trên bài thật (nếu có trên máy) và trên bài giả dài nhất: phần JSON không quá 20.000 ký tự
(khoảng 5–6 nghìn token), để chừa chỗ cho ảnh.

**Ảnh:** lấy từ gói đề (`image`, `document_image`). Với đề video, lấy ảnh đã chụp trong file mốc (câu 3, 4, 8).
Không có ảnh thì ghi rõ trong kết quả, để Claude hạ độ tin cậy phần nội dung. Ảnh chụp từ video là PNG
1920×1080, khoảng 1,5 MB. Tôi sẽ thử xem Claude Desktop nhận cỡ này có ổn không. Nếu không, app thu nhỏ ảnh ngay lúc
chụp (trong web app, nơi đã có PyAV), không làm trong tiến trình MCP.

## 4. Prompt, rubric và skill `toeic-coach`

- `prompts/grader_system.md`: prompt chấm ở SPEC mục 10, dùng chung cho MCP và API.
- `prompts/rubrics/<task>.md`: rubric 5 dạng câu, **tự diễn đạt lại** theo hướng dẫn chấm của ETS. Không chép
  nguyên văn tài liệu ETS (SPEC 14.3).
- **Prompt MCP `grade_session(session_id, feedback_language="vi")`:** nạp prompt chấm và hướng dẫn quy trình:
  1. gọi `get_session_overview`;
  2. với từng câu: `get_rubric` (mỗi dạng một lần), `get_item_evidence`, rồi `submit_item_grade`;
  3. cuối cùng gọi `submit_session_summary` và trình bày kết quả bằng tiếng Việt.

  Bạn chọn prompt này trong Claude, hoặc chỉ cần nhắn "chấm bài thi gần nhất".
- **Skill `toeic-coach`:** bật cùng lúc trong Claude Desktop thì vẫn dùng được nguyên trạng. Prompt `grade_session`
  ghi rõ những điểm app ghi đè skill (đã thống nhất ở `PLAN_NEXT_PHASES.md` mục 9):
  - khoảng điểm 0–200 luôn lấy từ app, không dùng `estimate_scaled.py`;
  - "phân vân thì chọn thấp" chỉ dùng để hạ độ tin cậy, không hạ điểm;
  - bỏ luật "câu 5–10 lặp đề thì 1 điểm" và trần điểm cho câu trả lời theo mẫu;
  - chấm câu 1–2 từ bằng chứng đo được, với độ tin cậy thấp, thay cho nhãn "điểm trần";
  - lỗi phát âm chỉ nêu khi bằng chứng chỉ vào đúng từ đó.
- **Resource:** `toeic://rubric/{task}` và `toeic://sessions/{id}/report` (báo cáo Markdown của bài đã chấm).

## 5. Kiểm tra điểm (SPEC 11)

- `schemas/item_grade.schema.json` và `schemas/session_summary.schema.json` đúng như SPEC, mọi object có
  `additionalProperties: false`. Hai schema này cũng dùng cho structured outputs ở Giai đoạn 4.
- Ràng buộc kiểm tra bằng code:
  - câu 1–2 đúng hai mục `pronunciation` và `intonation_stress`, mỗi mục 0–3;
  - câu 3–10 đúng một mục `holistic` 0–3; câu 11 đúng một mục `holistic` 0–5;
  - `q` khớp tham số và `task` khớp `q`;
  - `improved_answer_en` là `null` ở câu 1–2;
  - tổng kết: `overall_strengths` và `top_priorities` tối đa 3 mục; `items_needing_human_review` chỉ chứa số 1–11.
- **Báo lỗi:** liệt kê từng lỗi kèm đường dẫn trường, ví dụ `scores[0].score: 4 is above the 0-3 range for Q5`.
  Lời báo lỗi viết bằng tiếng Anh vì người đọc là Claude, giống ngôn ngữ của prompt chấm. Không lưu gì khi có lỗi.

## 6. Cơ sở dữ liệu

Bảng `item_grades` và `session_summaries` đã có từ Giai đoạn 0. Thêm migration `0004_grading.sql`:
- bảng `grade_history` giữ điểm cũ khi chấm lại;
- cột `graded_at` cho `sessions`.

## 7. Quy đổi điểm (`grading/scale.py`) — cần bạn quyết (câu A)

SPEC 12: tổng thô tối đa 41, quy đổi tạm sang 0–200, hiển thị dạng **khoảng** rộng ít nhất ±15, kèm cấp độ ETS và
nhãn "Ước tính luyện tập, chưa hiệu chỉnh, không phải điểm ETS". SPEC 14.1 ghi hàm quy đổi là quyết định của bạn.

Đề xuất bản đầu:
- điểm giữa = tổng thô / 41 × 200, làm tròn tới bội số 10;
- khoảng = điểm giữa ± 15, làm tròn ra bội số 10 gần nhất (ví dụ 120–150), kẹp trong 0–200;
- khoảng nới thêm ±10 nếu có từ 3 câu trở lên ghi độ tin cậy `low` hoặc nằm trong danh sách cần xem lại;
- cấp độ ETS lấy theo điểm giữa, dùng bảng 8 cấp độ Speaking của ETS (sẽ ghi nguồn khi viết).

Hàm nằm riêng một file để sau này thay bằng hồi quy isotonic khi có điểm thi thật (SPEC 12).

## 8. Đề xuất thêm, ngoài SPEC — cần bạn quyết

**B. Tool tách đề video** (như bạn hỏi lần trước). Claude đọc ảnh rồi điền chữ đề, việc tôi vừa làm tay với MOCK
TEST 4:
- `list_video_exams()` (chỉ đọc): các đề video, đã có mốc chưa, còn thiếu chữ hay ảnh câu nào.
- `get_video_exam_draft(exam_id)` (chỉ đọc): mốc và chữ hiện có của 11 câu.
- `get_video_frame(exam_id, q, part)` (chỉ đọc): khung hình đúng lúc đề hiện trên màn hình (đoạn văn câu 1–2, câu
  hỏi câu 5–7 và 11, tranh, tài liệu).
- `save_exam_texts(exam_id, q, fields)`: ghi các ô chữ đề, có kiểm tra theo schema file mốc.

Việc nặng (gợi ý mốc, tách đề bằng Whisper) vẫn chạy trong app, vì một lần gọi tool không nên kéo dài vài phút.

**C. Xem điểm ngay trong app ở Giai đoạn 3.** Trang xem lại hiện điểm từng câu, nhận xét và khoảng điểm sau khi
Claude chấm xong. Báo cáo đầy đủ (đường cao độ, nghe lại đúng đoạn) vẫn để Giai đoạn 4 như SPEC. Không làm thì
bạn chỉ xem được kết quả trong khung chat của Claude.

## 9. Đóng gói và kết nối

Ba cách, theo thứ tự đề xuất:
1. **Claude Code:** `claude mcp add toeic -- uv --directory E:\TOEIC_GRADER run toeic-mcp`.
2. **Khai báo tay trong Claude Desktop:** thêm vào `claude_desktop_config.json` (`%APPDATA%\Claude\` theo tài liệu
   MCP; bản cài từ Microsoft Store có thể nằm chỗ khác, sẽ kiểm tra trên máy bạn) mục `mcpServers.toeic-speaking`
   chạy `uv --directory <thư mục dự án> run toeic-mcp`. Cách này dùng luôn môi trường Python đã có.
3. **File `.mcpb`** (`server.type = "uv"`, `compatibility.platforms = ["win32", "darwin"]`, `user_config` gồm
   thư mục dữ liệu và học viên mặc định):
   - Với kiểu `uv`, Claude Desktop tự cài các gói ghi trong `pyproject.toml` của bundle. Nếu dùng nguyên
     `pyproject.toml` của dự án, nó sẽ tải cả faster-whisper, librosa… (vài trăm MB) dù MCP không cần. Vì vậy
     bundle sẽ có một `pyproject.toml` riêng, chỉ gồm `mcp`, `pydantic`, `jsonschema`, `platformdirs`, cùng phần
     code app mà MCP cần.
   - Tài liệu `.mcpb` tự mâu thuẫn về `manifest_version` (ghi bản hiện hành là 0.3, nhưng ví dụ `uv` dùng 0.4). Tôi
     sẽ dùng 0.4 và kiểm tra bằng `mcpb validate`.
   - Sẽ thử cài thật trên Claude Desktop của bạn trước khi ghi vào README.

README thêm hướng dẫn cả ba cách, kèm lưu ý: Claude trên web và điện thoại không kết nối được server stdio chạy trên
máy (SPEC 8).

## 10. Kiểm thử

- **Test tự động** (không cần mạng, không cần Claude), dùng `Client(server)` trong bộ nhớ trên một session giả có
  đủ 11 file evidence:
  - mọi tool trả đúng schema; tool chỉ đọc có `readOnlyHint`;
  - `get_item_evidence` gọn dưới ngưỡng, có ảnh ở câu 3–4 và 8–10;
  - `submit_item_grade` từ chối từng loại lỗi ở mục 5 với thông báo đúng chỗ sai, và lưu khi đúng;
  - `submit_session_summary` từ chối khi thiếu câu; khi đủ thì session sang `graded` và trả khoảng điểm đúng;
  - chấm lại thì điểm cũ vào `grade_history`;
  - resource báo cáo và prompt `grade_session` trả nội dung đúng;
  - import server không nạp thư viện nặng;
  - các hàm quy đổi điểm ở mục 7.
- **Thử tay:**
  - MCP Inspector (`uv run mcp dev`) gọi từng tool;
  - Claude Desktop với bài thật của bạn: "chấm bài thi gần nhất" → đủ 11 điểm và tổng kết;
  - gửi cố ý một điểm sai (ví dụ 4 điểm cho câu 5) để thấy lời báo lỗi.

## 11. File sẽ tạo hoặc sửa

- Mới: `src/toeic_grader/mcp/{__init__,server,tools,evidence_view}.py`,
  `src/toeic_grader/grading/{__init__,validate,store,scale,report}.py`,
  `src/toeic_grader/schemas/{item_grade,session_summary}.schema.json`,
  `src/toeic_grader/prompts/grader_system.md`, `src/toeic_grader/prompts/rubrics/*.md`,
  `src/toeic_grader/db/migrations/0004_grading.sql`, `packaging/mcpb/` (manifest, pyproject riêng, `.mcpbignore`),
  `tests/test_mcp_*.py`, `tests/test_grading_*.py`.
- Sửa: `cli/mcp.py` (chạy server), `pyproject.toml` (thêm `mcp`), `LICENSES.md`, `README.md`, `CHANGELOG.md`;
  nếu duyệt câu C thì thêm `review.js`, `review.html` và endpoint đọc điểm.

## 12. Các bước

1. Thêm `mcp`, kiểm tra giấy phép các gói kéo theo, ghi `LICENSES.md`.
2. `grading/`: schema, kiểm tra điểm, lưu điểm, quy đổi, migration; kèm test.
3. `mcp/`: 7 tool, 2 resource, prompt; bằng chứng gọn; kèm test.
4. Prompt chấm và rubric 5 dạng câu.
5. (Nếu duyệt) tool tách đề; điểm trên trang xem lại.
6. Kết nối Claude Code và Claude Desktop, thử với bài thật; đóng gói `.mcpb`.
7. Chạy toàn bộ test, cập nhật README, CHANGELOG, đối chiếu tiêu chí đạt.

## 13. Cần bạn trả lời

- **A. Hàm quy đổi điểm** (SPEC 14.1): đồng ý bản đầu ở mục 7 không, hay muốn khác?
- **B. Tool tách đề video qua MCP** (mục 8): làm trong giai đoạn này, để sau, hay bỏ?
- **C. Xem điểm trong app ngay Giai đoạn 3** (mục 8): làm bản tối giản, hay đợi Giai đoạn 4?
- **D. Thêm `mcp` 2.3.0 (MIT) vào dependency:** đồng ý không? Nếu gói kéo theo có giấy phép lạ, tôi sẽ hỏi lại
  trước khi thêm.

Còn treo từ trước, không chặn giai đoạn này: thời gian chuẩn bị câu 11 (45 s hay theo video), đo WER để chốt
`small` hay `small.en`, và thi thử bằng mic thật để xác nhận đã chặn tiếng bíp.

## 14. Kết quả (25/11/2026)

| Tiêu chí | Trạng thái |
|---|---|
| 1. MCP Inspector gọi được mọi tool | **Đạt.** Đã gọi cả 11 tool, 2 resource và prompt bằng `@modelcontextprotocol/inspector --cli` trên bản sao dữ liệu của bạn (chấm đủ 11 câu, tổng kết ra khoảng 110–150). |
| 2. Trong Claude Desktop, "chấm bài thi gần nhất" chạy hết quy trình | **Chờ bạn thử.** Server chạy được qua stdio đúng như Claude khởi động (cả bản cài tay lẫn bundle `.mcpb` trong môi trường mới), nhưng phần trong Claude Desktop cần bạn mở app. |
| 3. Điểm sai schema bị từ chối, báo rõ | **Đạt** (test tự động và qua Inspector: "scores[0].score: 4 is above the 0-3 range for Q5"). |

Khác với kế hoạch:
- Thư mục code là `src/toeic_grader/mcp_server/` (không phải `mcp/`) để khỏi nhầm với gói `mcp` của SDK.
- `user_config` của `.mcpb` chỉ có thư mục dữ liệu. App hiện chỉ có một học viên (`default`), nên chưa cần ô
  "học viên mặc định".
- Ảnh gửi cho Claude giữ nguyên PNG của đề: ảnh đề mẫu khoảng 7 KB, nhưng ảnh của gói MOCK TEST 4 (chụp từ
  video 1080p) khoảng 1,5 MB mỗi ảnh. Khi bạn thử trong Claude Desktop sẽ biết cỡ này có ổn không; nếu không
  thì thu nhỏ lúc chụp. Khung hình do tool `get_video_frame` trả về đã được thu về rộng tối đa 1568 px.
- Bằng chứng gọn đo trên bài thật của bạn: lớn nhất 13,7 nghìn ký tự (câu 1), khoảng 3,5–4 nghìn token.
