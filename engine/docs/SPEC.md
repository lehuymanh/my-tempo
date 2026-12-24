# Prompt dựng chương trình: TOEIC Speaking Grader (laptop không GPU, share RAM. Claude chấm qua MCP hoặc API)

> **Cách dùng:** tạo một thư mục trống, lưu file này thành `docs/SPEC.md`, mở Claude Code trong thư mục đó và gõ:
> `Đọc docs/SPEC.md. Bật plan mode, lập kế hoạch cho Giai đoạn 0 rồi chờ tôi duyệt.`
> Mỗi giai đoạn xong, Claude Code phải chạy test, báo kết quả và dừng lại chờ duyệt.
>
> Thông tin kỹ thuật trong file được kiểm tra ngày 24/11/2026. Mục 15 có nguồn.

---

## 0. Vai trò và cách làm việc

Bạn là kỹ sư phần mềm cấp cao, xây một ứng dụng desktop luyện thi TOEIC Speaking cho người Việt. Quy tắc làm việc:

1. Làm theo từng giai đoạn ở mục 13. Không nhảy giai đoạn, không gộp giai đoạn.
2. Trước khi code, viết kế hoạch ngắn gồm file sẽ tạo, thư viện sẽ dùng và cách kiểm thử. Chờ tôi duyệt.
3. Hết mỗi giai đoạn: chạy toàn bộ test, cập nhật `README.md` và `CHANGELOG.md`, liệt kê tiêu chí nghiệm thu nào đã đạt hoặc chưa đạt, rồi dừng.
4. Gặp một quyết định trong mục 14.1 thì hỏi tôi, không tự chọn.
5. Không bịa API hay tham số. Nếu một thư viện, SDK hay dịch vụ có thể đã đổi so với file này, đọc tài liệu chính thức mới nhất trước khi dùng và ghi lại phiên bản đã dùng.
6. Code, tên biến và comment viết bằng tiếng Anh. Giao diện và nhận xét cho người học viết bằng tiếng Việt.

---

## 1. Mục tiêu sản phẩm

Người học bật đề (video hoặc gói đề), trả lời đủ 11 câu như thi thật, và app ghi âm từng câu. Phần nặng về AI do Claude làm; laptop chỉ lo những việc nhẹ chạy được trên CPU. Có hai cách cho Claude chấm:

- **Chế độ MCP (mặc định, không tốn phí API):** app chạy một MCP server cục bộ. Người học mở Claude Desktop và nhắn "chấm bài thi hôm nay". Claude gọi tool để lấy bằng chứng, chấm theo rubric rồi ghi điểm ngược lại vào app. Chế độ này dùng gói Claude sẵn có của người học.
- **Chế độ API (tự động):** người học bấm nút "Chấm" trong app, app gọi Claude Messages API và hiển thị kết quả ngay. Chế độ này cần API key và tính phí theo token.

Máy mục tiêu: laptop Windows 10/11 (macOS là phụ), CPU Core i5/Ryzen 5, RAM 8 GB, không có card đồ họa rời.

**Không phải mục tiêu:** sao chép engine chấm của ETS, cấp chứng chỉ, hay chạy LLM cục bộ.

---

## 2. Sự thật kỹ thuật đã xác minh (không được giả định khác)

1. **Claude không nhận đầu vào âm thanh.** Claude API nhận text, ảnh và PDF; tất cả model hiện hành nhận text và ảnh. Vì vậy app phải tự biến bài nói thành bằng chứng dạng text và số: transcript có mốc thời gian, chỉ số trôi chảy, chỉ số ngữ điệu, kết quả phát âm. Claude chỉ chấm trên bằng chứng đó và không được giả vờ "nghe" được giọng.
2. **Không có GPU vẫn chạy được phần âm thanh.** ASR (faster-whisper small/base INT8) và trích đặc trưng âm thanh chạy được trên CPU. Thứ duy nhất không chạy nổi trên máy này là LLM chấm, và phần đó giao cho Claude.
3. **MCP:** spec hiện hành là bản 2026-07-28, phi trạng thái (stateless), không còn bước `initialize` và không còn session. Trạng thái giữa các lần gọi được truyền bằng định danh rõ ràng làm tham số tool, ví dụ `session_id`.
   - MCP Python SDK v2 (`pip install mcp`) hỗ trợ bản 2026-07-28 và vẫn phục vụ client đời 2025. Lớp `FastMCP` đã đổi tên thành `MCPServer`.
   - Claude Desktop chạy MCP server cục bộ qua stdio. Bản phân phối một-cú-nhấp là file `.mcpb` (MCP Bundle): một file zip gồm server và `manifest.json`, hỗ trợ `server.type = "uv"` để Claude Desktop tự quản lý môi trường Python.
   - MCP Apps (giao diện tương tác trong khung chat, tài nguyên `ui://`) được Claude Desktop hỗ trợ. Trong app này đây là tùy chọn.
4. **MCP connector của Messages API chỉ gọi được server công khai qua HTTP, không gọi được server stdio cục bộ.** Vì vậy chế độ API không dùng MCP connector: app gọi thẳng Messages API và tự gửi bằng chứng trong request.
5. **Structured outputs:** đặt schema ở `output_config.format` với `"type": "json_schema"`, không cần beta header. Giới hạn của schema:
   - Mọi object phải có `additionalProperties: false`.
   - Không hỗ trợ `minimum`, `maximum`, `minLength`, `maxLength` và `oneOf` (thay bằng `anyOf`). `minItems` chỉ được 0 hoặc 1.
   - `enum` chỉ nhận giá trị vô hướng.
   - Các ràng buộc không hỗ trợ phải tự kiểm tra trong code.
   - Có thể dùng `strict: true` cho tool.
6. **Model và giá (USD / 1 triệu token, input/output):**
   - `claude-haiku-5-5`: từ 0,10 / 0,50
   - `claude-sonnet-5-5`: 2 / 10
   - `claude-opus-5-5`: 4 / 20
   - `claude-fable-5-2`: 8 / 40

   Batch API giảm 50%. Đọc cache prompt chỉ tốn một phần nhỏ giá input. Model ID phải đặt trong file cấu hình, không hard-code, và kiểm tra lại bằng Models API khi khởi động.
7. **Azure Pronunciation Assessment (tùy chọn, dùng cho phát âm câu 1–2):**
   - Có chế độ chấm theo văn bản đọc (scripted) và nói tự do (unscripted).
   - Audio dài hơn 30 giây phải dùng chế độ continuous của Speech SDK. Ở chế độ này không có `EnableMiscue`, nên phải tự so với văn bản đề để tìm từ bị bỏ hoặc thêm.
   - Chấm ngữ điệu (prosody) chỉ có cho en-US.
   - Giá khoảng 1 USD/giờ audio, cộng 0,30 USD/giờ khi bật prosody. Kiểm tra lại giá trước khi bật.

---

## 3. Cấu trúc đề và rubric (TOEIC Speaking hiện hành)

| Câu | Dạng | Chuẩn bị | Trả lời | Thang |
|---|---|---|---|---|
| 1–2 | Read a text aloud | 45 s | 45 s | 2 điểm 0–3: phát âm; ngữ điệu & trọng âm |
| 3–4 | Describe a picture | 45 s | 30 s | 0–3 |
| 5–7 | Respond to questions | 3 s + tiếng bíp | 15 / 15 / 30 s | 0–3 |
| 8–10 | Respond using information provided | 45 s đọc tài liệu, rồi 3 s + bíp mỗi câu | 15 / 15 / 30 s; câu 10 nghe hai lần | 0–3 |
| 11 | Express an opinion | 45 s | 60 s | 0–5 |

Một lượt thi cho 13 điểm thành phần. Tổng thời gian nói là 330 giây. Thang báo cáo của ETS là 0–200 (bước 10), nhưng ETS **không công bố** trọng số hay bảng quy đổi.

Hướng dẫn chấm của ETS (diễn đạt lại, dùng làm căn cứ cho prompt chấm ở mục 10):

- **Câu 1–2, phát âm:**
  - 3: rất dễ hiểu, có thể còn lỗi nhỏ hoặc ảnh hưởng nhẹ của tiếng mẹ đẻ.
  - 2: nhìn chung dễ hiểu, còn một số lỗi.
  - 1: chỉ đôi lúc dễ hiểu; tiếng mẹ đẻ cản trở rõ.
  - 0: không trả lời, không phải tiếng Anh, hoặc hoàn toàn không liên quan.
- **Câu 1–2, ngữ điệu & trọng âm:** chấm việc nhấn, ngắt và lên xuống giọng có hợp với văn bản không. Thang 3 / 2 / 1 / 0 tương tự trên. Đoạn đọc thường dài 40–60 từ, có một câu phức, một danh sách ba mục và một từ chuyển ý.
- **Câu 3–4:**
  - 3: tả được các đặc điểm chính; cần chút công sức nghe nhưng nhìn chung dễ hiểu; từ vựng và cấu trúc đủ để diễn đạt mạch lạc.
  - 2: có liên quan đến tranh nhưng có chỗ khó hiểu.
  - 1: năng lực tạo câu rất hạn chế.
  - 0: như trên.
- **Câu 5–10:**
  - 3: trả lời đầy đủ, đúng trọng tâm, phù hợp ngữ cảnh. Với câu 8–10, thông tin phải đúng với tài liệu.
  - 2: trả lời một phần, chưa đủ, chưa thật phù hợp hoặc chưa thật chính xác.
  - 1: không trả lời được câu hỏi; từ vựng có thể chỉ lặp lại đề.
  - 0: như trên.
- **Câu 11:**
  - 5: nêu rõ quan điểm; lập luận mạch lạc, có lý do và ví dụ; nhịp nói đều.
  - 4: quan điểm rõ, lập luận đủ nhưng chưa phát triển trọn.
  - 3: có quan điểm nhưng lập luận hạn chế; người nghe phải cố vì phát âm không rõ, ngữ điệu gượng hoặc nhịp giật cục.
  - 2: có quan điểm nhưng thiếu lập luận; ngắt dài và ngập ngừng nhiều.
  - 1: chỉ đọc lại đề, hoặc không nêu được quan điểm dễ hiểu, hoặc chỉ là từ rời rạc hay pha tiếng mẹ đẻ.
  - 0: như trên.

**Quy tắc chặn (rút từ bản phản biện kiến trúc trước, bắt buộc tuân theo):**

- Không trả lời, không phải tiếng Anh hoặc hoàn toàn không liên quan thì cho **0**, không phải 1.
- Quy tắc "chỉ đọc lại đề cho 1" **chỉ áp cho câu 11**.
- Ở câu 1–2 việc trùng chữ với đề là đúng yêu cầu. Ở câu 8–10 việc dùng lại thông tin trong tài liệu cũng là bình thường.
- Không phạt "học thuộc mẫu câu" bằng luật cứng. Để Claude đánh giá câu trả lời có thực sự đáp vào đề không.
- Từ câu 3 trở đi, mức hoàn thành nhiệm vụ là yếu tố quyết định chính. Sau đó mới đến cách nói (rõ, trôi, dễ hiểu), rồi đến độ rộng và độ chính xác của từ vựng, ngữ pháp. Phát âm và độ trôi chảy từ câu 3 trở đi là một phần của tiêu chí "cách nói", không phải điểm riêng.

**Bản quyền đề:** không sao chép đề thật hay đề mẫu của ETS vào app. Người dùng tự soạn đề theo đúng định dạng.

---

## 4. Kiến trúc

```
┌──────────────────────── Laptop người học (CPU) ────────────────────────┐
│  Web UI cục bộ (trình duyệt, 127.0.0.1)                                │
│   phát đề / đếm giờ / bíp → ghi âm 16 kHz mono → upload WAV            │
│                     │                                                  │
│  Backend Python (FastAPI)                                              │
│   ├─ Kho đề: item manifest JSON + media, hoặc video + sidecar thời gian│
│   ├─ Pipeline bằng chứng: chất lượng tín hiệu → VAD → ASR → trôi chảy  │
│   │   → ngữ điệu → phát âm (tùy chọn) → đối chiếu nội dung → evidence  │
│   ├─ SQLite + thư mục data/sessions/<id>/                              │
│   ├─ Grader API mode ──────────── HTTPS ───────► Claude Messages API   │
│   └─ MCP server (stdio) ◄── Claude Desktop (chế độ MCP)                │
│                                                                        │
│  Tùy chọn cloud: Azure Speech (phát âm câu 1–2; ASR cho máy quá yếu)   │
└────────────────────────────────────────────────────────────────────────┘
```

Một package Python có ba entry point dùng chung code lõi:

- `toeic-app`: web UI và backend.
- `toeic-mcp`: MCP server stdio, đọc và ghi cùng SQLite và thư mục dữ liệu.
- `toeic-grade`: CLI chấm theo chế độ API cho một session; UI cũng gọi cùng hàm này.

Luồng chấm:

1. Ghi xong mỗi câu, pipeline bằng chứng chạy nền cho câu đó.
2. Mặc định pipeline chạy ngay. Có tùy chọn "xử lý sau khi nộp bài" cho máy yếu hoặc khi quạt ồn.
3. Xong 11 câu, session chuyển trạng thái `analyzed`.
4. Chấm theo một trong hai chế độ. Điểm được lưu ở cùng một định dạng (mục 11) và UI hiển thị báo cáo.

---

## 5. Stack và giấy phép

- Python 3.12, quản lý bằng `uv`; `ruff` để lint, `pytest` để test; dùng type hint toàn bộ.
- Backend dùng FastAPI và uvicorn, chỉ bind `127.0.0.1`. UI là HTML/JS thuần hoặc Svelte nhẹ, không cần Electron hay Tauri ở bản đầu. Ghi âm bằng `getUserMedia` + AudioWorklet, resample 16 kHz mono PCM, lưu WAV.
- ASR: `faster-whisper` (MIT) dùng model `small.en` hoặc `small`, `compute_type="int8"`, `word_timestamps=True`. Máy yếu dùng `base`. Model được tải về ở lần chạy đầu, không đóng vào bộ cài.
- Cao độ (F0): `librosa.pyin` (ISC). Không dùng Praat/parselmouth (GPL-3.0) để giữ khả năng phát hành thương mại.
- VAD: `webrtcvad`. Nếu muốn dùng Silero VAD, phải hỏi tôi trước vì README của nó ghi hai giấy phép mâu thuẫn nhau (MIT và CC BY-NC).
- Đếm âm tiết: `pyphen` hoặc CMUdict (`cmudict`).
- MCP: `mcp` v2 (`MCPServer`) và `@anthropic-ai/mcpb` để đóng gói.
- Claude: SDK `anthropic` chính thức. API key lưu bằng `keyring` (Windows Credential Manager), không ghi vào file.
- Azure (tùy chọn): `azure-cognitiveservices-speech`, key cũng lưu bằng `keyring`.
- Tạo `LICENSES.md` liệt kê giấy phép của mọi dependency và mọi model weights. Không đưa vào thứ gì có giấy phép GPL hoặc NC nếu tôi chưa duyệt.

---

## 6. Định dạng đề

### 6.1 Gói đề (mặc định)

`tests/<test_id>/manifest.json`, kèm media trong cùng thư mục:

```json
{
  "test_id": "mock-001",
  "title": "Đề luyện số 1",
  "items": [
    {"q": 1, "task": "read_aloud", "intro_media": "q1_intro.mp4",
     "reference_text": "…",
     "annotations": {"list_items": ["…", "…", "…"], "question_sentences": [],
                     "phrase_breaks": [12, 25]},
     "prep_s": 45, "resp_s": 45},
    {"q": 3, "task": "describe_picture", "image": "q3.jpg",
     "scene_notes": {"main_features": ["…"], "plausible_details": ["…"],
                     "must_not_claim": ["…"]},
     "prep_s": 45, "resp_s": 30},
    {"q": 5, "task": "respond_questions", "context": "…", "question_text": "…",
     "question_audio": "q5.mp3", "prep_s": 3, "resp_s": 15},
    {"q": 8, "task": "respond_info", "document_image": "agenda.png",
     "document_data": {"…": "…"}, "question_text": "…",
     "expected_facts": [{"label": "time", "values": ["9:30", "nine thirty"]}],
     "false_premise": false, "prep_s": 3, "resp_s": 15},
    {"q": 11, "task": "express_opinion", "question_text": "…", "prep_s": 45, "resp_s": 60}
  ]
}
```

Viết thêm `schemas/manifest.schema.json` và một lệnh `toeic-app validate-test <dir>`.

### 6.2 Chế độ video tự do

Người học có sẵn một video đề thi trọn bộ. Kèm video là file `<video>.timing.json`, ghi mốc thời gian bắt đầu và kết thúc cửa sổ trả lời của từng câu, cùng phần text của câu (đọc to, câu hỏi, tài liệu).

- App phát video trong UI và tự mở mic đúng các cửa sổ trả lời.
- Có màn hình "đánh dấu mốc" để người học tự tạo file timing bằng phím tắt khi xem video lần đầu.
- Nếu video không có text đề, bằng chứng nội dung sẽ yếu hơn và báo cáo phải ghi rõ điều đó.

Mic chỉ mở trong cửa sổ trả lời và đóng khi đang phát đề, để tránh thu lại tiếng loa.

---

## 7. Pipeline bằng chứng (chạy trên CPU)

Mỗi câu tạo ra `evidence/q<n>.json`. Mọi con số phải ghi rõ đơn vị, cách tính và phiên bản công cụ, và phải có trường `measurement_limits` liệt kê những gì máy không đo được.

1. **Chất lượng tín hiệu (Stage 0):**
   - Các chỉ số: thời lượng, RMS dBFS, tỉ lệ clipping, SNR ước lượng (năng lượng đoạn có tiếng so với đoạn lặng), tỉ lệ có tiếng nói.
   - Cờ cảnh báo: `too_quiet`, `clipping`, `noisy`, `no_speech`.
   - Không khử nhiễu bằng AI trên luồng dùng để đo phát âm và F0. Nếu cần, chỉ áp lọc thông cao 80 Hz.
2. **VAD và mốc thời gian:**
   - Độ trễ từ tiếng bíp đến lúc bắt đầu nói (`response_latency_s`).
   - Tỉ lệ thời gian trả lời đã dùng.
   - Danh sách khoảng lặng: start, end, độ dài.
3. **ASR:**
   - Transcript có mốc thời gian và xác suất (`probability`) của từng từ.
   - `language` và `language_probability`, dùng để gắn cờ khi người học nói tiếng Việt. Chỉ model đa ngôn ngữ (`small`, `base`) mới phát hiện được ngôn ngữ. Nếu dùng `small.en`, phải chạy thêm bước nhận diện ngôn ngữ bằng `base` đa ngôn ngữ trên 10 giây đầu, hoặc gắn cờ khi phần lớn từ có độ tin cậy thấp.
   - Dùng `initial_prompt` gợi ý giữ từ đệm ("um, uh…"), nhưng ghi trong `measurement_limits` rằng số từ đệm chỉ là cận dưới, vì Whisper bỏ sót nhiều.
4. **Độ trôi chảy:**
   - `speech_rate_wpm`: số từ chia cho thời gian từ lúc bắt đầu nói đến khi dứt lời.
   - `articulation_rate_sps`: số âm tiết chia cho thời gian phát âm thực.
   - `mean_length_of_run_words`: số từ trung bình giữa các lần ngừng từ 0,25 s trở lên.
   - `pause_count`, `long_pause_count` (từ 1,0 s trở lên), `pause_ratio`.
   - `mid_clause_pauses`: số lần ngừng không rơi vào dấu câu hay ranh giới mệnh đề.
   - `filled_pause_count_lower_bound`, `repetitions`, `self_corrections`.
   - Ngưỡng phải là tham số cấu hình, và báo cáo ghi rõ là ngưỡng tạm, chưa hiệu chỉnh.
5. **Ngữ điệu:**
   - Đường F0 (pyin) đổi sang semitone so với trung vị của người nói.
   - Mỗi câu: hướng cao độ cuối câu (độ dốc trong 300 ms cuối), dải cao độ p10–p90.
   - Cờ `possible_monotone` khi dải cao độ dưới ngưỡng cấu hình; không gắn khi bản ghi có cờ `noisy` hoặc ASR không nghe ra từ nào.
   - Câu 1–2: so chỗ ngắt thực tế với `phrase_breaks` và dấu câu (precision và recall); kiểm tra ngữ điệu danh sách ba mục và ngữ điệu câu hỏi nếu đề có đánh dấu.
   - Ghi rõ trong `measurement_limits`: đây là chỉ báo thô, chưa kiểm chứng với điểm của giám khảo; trọng âm từ không đo được tin cậy.
6. **Phát âm:**
   - Câu 1–2: căn transcript với `reference_text` để có từ đúng, sai, bị bỏ hay thêm vào, kèm mốc thời gian, cùng tỉ lệ khớp. Đây là chỉ báo gián tiếp cho mức dễ hiểu. Kèm danh sách từ ASR nghe kém tin cậy. Nếu bật Azure, thêm điểm accuracy theo từ và âm vị, fluency, completeness và prosody.
   - Câu 3–11: chỉ có độ tin cậy ASR trung bình và danh sách từ nghe kém tin cậy. Không được bịa lỗi âm vị.
   - Thêm gợi ý lỗi hay gặp của người Việt (rụng âm cuối, -s/-ed, /θ/ /ð/, /ʃ/, cụm phụ âm, /iː/–/ɪ/) **chỉ khi** bằng chứng chỉ vào đúng từ đó.
7. **Đối chiếu nội dung:**
   - Câu 8–10: so `expected_facts` với transcript (chuẩn hóa số, giờ, tên), ghi fact nào tìm thấy, thiếu hoặc sai; xử lý trường hợp đề có tiền đề sai (`false_premise`).
   - Câu 3–4: gửi chính bức ảnh cho Claude (Claude đọc được ảnh) kèm `scene_notes`. Phần so khớp ngữ nghĩa do Claude làm, không dùng đếm từ khóa.
   - Câu 5–7 và 11: chỉ chuyển transcript và đề sang. Không có luật cứng.

---

## 8. MCP server (`toeic-mcp`)

Dùng MCP Python SDK v2 (`MCPServer`), transport stdio, đặt tên `toeic-speaking`. Mọi tool phải có mô tả rõ, `inputSchema`, `outputSchema` và trả `structuredContent` kèm một bản text tóm tắt. Tool chỉ đọc được đánh dấu `readOnlyHint: true`. Không lưu trạng thái ẩn: mọi tool nhận `session_id` hoặc `learner_id` làm tham số.

**Tools:**

| Tool | Chỉ đọc | Mô tả |
|---|---|---|
| `list_sessions(learner_id?, status?, limit=10)` | có | Danh sách session: id, ngày, đề, trạng thái `recorded / analyzed / graded`. |
| `get_session_overview(session_id)` | có | Đề, 11 câu kèm trạng thái và cờ chất lượng, thời lượng từng câu. |
| `get_item_evidence(session_id, q)` | có | Toàn bộ `evidence/q<n>.json` của câu đó cùng đề bài. Câu 3–4 kèm ảnh (MCP image content); câu 8–10 kèm ảnh hoặc dữ liệu tài liệu. Kết quả phải gọn (dưới khoảng 8.000 token). |
| `get_rubric(task)` | có | Rubric diễn đạt lại của dạng câu đó cùng quy tắc chặn. |
| `get_grading_guide(kind, session_id?)` | có | Văn bản prompt `grade_session` (`kind=speaking`) hoặc `grade_writing` (`kind=writing`), giống hệt văn bản app gửi Claude Code; có `session_id` thì dòng cuối ghi các câu đã chấm. Lời nhắn dán gọi tool này đầu tiên. |
| `submit_item_grade(session_id, q, grade)` | không | Kiểm tra `grade` theo schema ở mục 11, kể cả các ràng buộc thang điểm theo dạng câu mà schema không diễn đạt được. Sai thì trả lỗi rõ ràng để Claude sửa. Đúng thì lưu lại. |
| `submit_session_summary(session_id, summary)` | không | Kiểm tra và lưu tổng kết, rồi trả về khoảng điểm quy đổi do app tính (mục 12). |
| `get_learner_history(learner_id, limit=10)` | có | Điểm các lần trước, để Claude nhận xét tiến bộ. |

**Resources:**

- `toeic://rubric/{task}`
- `toeic://sessions/{id}/report` (báo cáo Markdown đã chấm)

**Prompt MCP** `grade_session(session_id, feedback_language="vi")`:

- Nạp prompt chấm ở mục 10 kèm hướng dẫn quy trình: gọi `get_session_overview`, rồi với từng câu gọi `get_item_evidence` và `submit_item_grade`, cuối cùng gọi `submit_session_summary`.
- Người học chọn prompt này trong Claude Desktop, hoặc chỉ cần nhắn "chấm bài thi gần nhất".

**Tùy chọn (Giai đoạn 5):** MCP App `ui://toeic/report` hiển thị bảng điểm và đường cao độ ngay trong khung chat. App phải vẫn chạy bình thường khi host không hỗ trợ giao diện.

**Đóng gói và kết nối:**

- `.mcpb` dùng `server.type = "uv"`, khai báo `compatibility` cho win32 và darwin. `user_config` gồm thư mục dữ liệu và học viên mặc định.
- Viết README hướng dẫn hai cách: cài `.mcpb` bằng cách kéo thả vào Claude Desktop, hoặc khai báo thủ công trong `claude_desktop_config.json`.
- Thêm cách thử bằng Claude Code: `claude mcp add toeic -- uv run toeic-mcp`.
- Kiểm thử bằng MCP Inspector.
- Lưu ý: Claude trên web và điện thoại không kết nối được server stdio cục bộ.

---

## 9. Chế độ API (`toeic-grade`)

- Mỗi câu một request lên Messages API, chạy song song tối đa 3 request. Model đọc từ cấu hình, mặc định `claude-sonnet-5-5`; có lựa chọn `claude-haiku-5-5` (rẻ) và `claude-opus-5-5` (kỹ).
- **System prompt:** prompt chấm ở mục 10 cùng rubric của dạng câu, đánh dấu `cache_control` để dùng prompt caching.
- **User content:** evidence JSON, đề bài và ảnh (câu 3–4, 8–10).
- **Output:** `output_config.format` với schema `ItemGrade` (mục 11). Sau khi nhận về, kiểm tra thêm các ràng buộc thang điểm bằng code. Nếu sai, gửi lại một lần kèm thông báo lỗi; vẫn sai thì đánh dấu câu đó `needs_review`.
- Cuối cùng gửi một request tổng kết theo schema `SessionSummary`. Khoảng điểm quy đổi do app tính, không để model tự đặt.
- Xử lý lỗi: retry có backoff cho lỗi 429 và 5xx; có timeout; chạy lại cho câu bị lỗi.
- Ghi log số token và chi phí ước tính cho mỗi session. Chi phí ước tính cho một lượt thi (khoảng 30 nghìn token input, 5–6 nghìn token output) là:
  - Sonnet 5.5: khoảng 0,10–0,15 USD
  - Haiku 5.5: dưới 0,01 USD
  - Opus 5.5: khoảng 0,25 USD

  Đây là ước tính; phải đo lại từ log thật. Có tùy chọn dùng Batch API (giảm 50%) khi không cần kết quả ngay.
- Thêm nút "Gửi sang Claude Desktop": xuất `session_<id>_evidence.md` để người học không có API key vẫn dán được vào Claude.

---

## 10. Prompt chấm (đặt ở `prompts/grader_system.md`, dùng chung cho cả MCP và API)

Prompt viết bằng tiếng Anh để bám sát thuật ngữ rubric của ETS. Nhận xét đầu ra viết bằng tiếng Việt.

```text
You are an experienced TOEIC Speaking rater-trainer helping a Vietnamese learner practise.
You grade ONE response at a time using the paraphrased ETS scoring guide supplied for its task type.

What you can and cannot know:
- You cannot hear audio. You only see machine evidence: an ASR transcript with word timings and
  confidences, fluency metrics, rough pitch/pause indicators, optional pronunciation-assessment
  scores, signal-quality flags, and the prompt materials (text and images).
- Treat every metric as an imperfect measurement. Read each item's `measurement_limits`.
- Never invent pronunciation errors, sounds, or intonation details that the evidence does not show.
  If pronunciation or intonation evidence is weak or missing, say so, lower your confidence, and
  base the delivery judgement on what is measured (pausing, pace, ASR intelligibility proxies).
- ASR mistakes are possible, especially for Vietnamese speakers. Low-confidence words are possibly
  mispronounced OR possibly mis-recognised; describe them as "có thể".

How to score:
- Scores are integers on the ETS scale for this task: Q1–2 give two scores (pronunciation 0–3,
  intonation_stress 0–3); Q3–10 give one holistic score 0–3; Q11 gives one holistic score 0–5.
- Score 0 only for no response, no English, or a response completely unrelated to the task.
- Q11 only: a response that merely reads the prompt, states no intelligible opinion, or is isolated
  words / mixed with Vietnamese scores 1.
- Q1–2: overlap with the reference text is expected. Judge intelligibility (pronunciation) and
  whether pauses, emphasis and rising/falling pitch fit the text (intonation_stress).
- Q3–11: task appropriateness is the driving consideration; then delivery (clear, smooth,
  intelligible, consistent); then range and accuracy of vocabulary and grammar.
- Q8–10: use the fact-match results; inaccurate or missing key information caps the score at 2 or
  lower according to the guide. Handle false-premise questions as the guide describes.
- Q3–4: compare the transcript with the actual picture you are shown; reward accurate main features,
  do not penalise accurate details that are not in the notes, and note any claim the picture
  contradicts.
- Do not penalise a memorised-sounding phrase by itself; judge whether the response actually
  addresses the prompt.
- Choose the score whose description fits best overall. If the evidence sits between two bands,
  pick the lower band only when the deciding evidence is reliable; otherwise pick the band the
  stronger evidence supports and set confidence to "low".

Feedback (Vietnamese, concise, specific):
- 1–3 strengths and 1–3 most important issues. Each issue cites evidence (a quote from the
  transcript, a timestamp, or a metric) and gives one concrete fix.
- For Q3–11, give an improved model answer in English at the learner's next level, within the
  time limit of the task.
- Never claim this is an official ETS score.

Output: only the JSON object required by the ItemGrade schema.
```

---

## 11. Schema kết quả (`schemas/item_grade.schema.json`, tương thích structured outputs)

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["q", "task", "scores", "rationale", "evidence_used", "confidence",
               "limitations", "feedback_vi", "improved_answer_en"],
  "properties": {
    "q": {"type": "integer", "enum": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]},
    "task": {"type": "string", "enum": ["read_aloud", "describe_picture", "respond_questions",
                                         "respond_info", "express_opinion"]},
    "scores": {
      "type": "array", "minItems": 1,
      "items": {
        "type": "object", "additionalProperties": false,
        "required": ["criterion", "score"],
        "properties": {
          "criterion": {"type": "string", "enum": ["pronunciation", "intonation_stress", "holistic"]},
          "score": {"type": "integer", "enum": [0, 1, 2, 3, 4, 5]}
        }
      }
    },
    "rationale": {
      "type": "object", "additionalProperties": false,
      "required": ["task_appropriateness", "delivery", "language_use"],
      "properties": {
        "task_appropriateness": {"type": "string"},
        "delivery": {"type": "string"},
        "language_use": {"type": "string"}
      }
    },
    "evidence_used": {"type": "array", "items": {"type": "string"}},
    "confidence": {"type": "string", "enum": ["low", "medium", "high"]},
    "limitations": {"type": "array", "items": {"type": "string"}},
    "feedback_vi": {
      "type": "object", "additionalProperties": false,
      "required": ["strengths", "issues", "practice"],
      "properties": {
        "strengths": {"type": "array", "items": {"type": "string"}},
        "issues": {
          "type": "array",
          "items": {
            "type": "object", "additionalProperties": false,
            "required": ["timestamp_s", "quote", "problem", "fix"],
            "properties": {
              "timestamp_s": {"type": ["number", "null"]},
              "quote": {"type": "string"},
              "problem": {"type": "string"},
              "fix": {"type": "string"}
            }
          }
        },
        "practice": {"type": "array", "items": {"type": "string"}}
      }
    },
    "improved_answer_en": {"type": ["string", "null"]}
  }
}
```

**Ràng buộc kiểm tra bằng code** (schema không diễn đạt được):

- Câu 1–2 phải có đúng hai mục `pronunciation` và `intonation_stress`, mỗi mục 0–3.
- Câu 3–10 có đúng một mục `holistic` 0–3; câu 11 có đúng một mục `holistic` 0–5.
- `task` phải khớp với `q`.
- `improved_answer_en` bằng `null` với câu 1–2.

**`schemas/session_summary.schema.json`** gồm:

- `overall_strengths` và `top_priorities`: mảng chuỗi tiếng Việt, tối đa 3 mục, kiểm tra bằng code.
- `study_plan_7_days`: mảng chuỗi.
- `confidence_note`: chuỗi.
- `items_needing_human_review`: mảng số câu.

Mọi object đều có `additionalProperties: false`.

---

## 12. Quy đổi điểm và cách hiển thị

- ETS không công bố bảng quy đổi. App tính tổng điểm thô (tối đa 41 = 4 × 3 + 8 × 3 + 5) rồi quy đổi tạm sang 0–200 bằng một hàm trong `scoring/scale.py` (bản đầu là tuyến tính, có thể thay).
- Hiển thị dưới dạng **khoảng**, ví dụ 130–150, rộng 20 điểm quanh điểm giữa (±10, xấp xỉ sai số chuẩn khoảng 11 điểm của chính bài thi ETS; trước đây là tối thiểu ±15, đổi theo quyết định ngày 03/12/2026). Kèm cấp độ ETS tương ứng.
- Nhãn trên giao diện: "Ước tính luyện tập, chưa hiệu chỉnh, không phải điểm ETS."
- Có màn hình "nhập điểm thi thật" để sau này hiệu chỉnh hàm quy đổi bằng hồi quy isotonic, khi đã có đủ dữ liệu (tôi sẽ quyết định ngưỡng).
- Báo cáo cho người học gồm:
  - 13 điểm thành phần, mỗi điểm có độ tin cậy.
  - Nhận xét từng câu kèm mốc thời gian, có nút nghe lại đúng đoạn.
  - Đường cao độ của câu 1–2.
  - Ba ưu tiên luyện tập.
  - Danh sách câu cần giáo viên xem lại.

---

## 13. Lộ trình và tiêu chí nghiệm thu

**Giai đoạn 0: khung dự án.**
- Repo `uv`, cấu trúc thư mục, `ruff`, `pytest`, cấu hình `config.toml`, SQLite migration, `LICENSES.md`.
- *Đạt khi:* `uv run pytest` xanh, `uv run toeic-app --help` chạy.

**Giai đoạn 1: thi và ghi âm.**
- Gói đề và chế độ video tự do, đồng hồ và tiếng bíp đúng mục 3, kiểm tra mic trước khi thi, lưu WAV 16 kHz mono.
- Kèm một đề mẫu tự soạn và lệnh `validate-test`.
- *Đạt khi:* thi trọn 11 câu trên Chrome hoặc Edge (Windows); thời lượng file khớp cửa sổ trả lời ±0,2 s; mic đóng khi đang phát đề.

**Giai đoạn 2: pipeline bằng chứng.**
- Đủ các bước ở mục 7, có tham số cấu hình và test đơn vị.
- Test dùng audio mẫu tự tạo bằng TTS và một vài file thật do tôi cung cấp.
- *Đạt khi:*
  - Evidence JSON qua kiểm tra schema.
  - Có số đo thời gian xử lý thật cho 330 giây audio trên máy tôi (ghi vào README: CPU, RAM, model, thời gian từng bước).
  - Pipeline không dùng GPU.
  - RAM đỉnh dưới 2,5 GB.

**Giai đoạn 3: MCP server.**
- Đủ tool, resource và prompt ở mục 8; đóng gói `.mcpb`; hướng dẫn cài.
- *Đạt khi:*
  - MCP Inspector gọi được mọi tool.
  - Trong Claude Desktop, câu "chấm bài thi gần nhất" chạy hết quy trình và lưu đủ 11 điểm câu cùng tổng kết.
  - Grade sai schema bị từ chối với thông báo rõ ràng.

**Giai đoạn 4: chế độ API và báo cáo.**
- Mục 9 và mục 12 trong UI, lưu key bằng keyring, log chi phí.
- *Đạt khi:*
  - Chấm một session thật thành công với Sonnet 5.5.
  - Chi phí thật được ghi lại.
  - Mất mạng giữa chừng thì chạy lại được các câu lỗi.

**Giai đoạn 5 (tùy chọn, làm theo thứ tự tôi chọn):**
- Azure Pronunciation Assessment cho câu 1–2.
- MCP App hiển thị báo cáo trong Claude Desktop.
- Màn hình hiệu chỉnh bằng điểm thi thật.
- Đóng gói bộ cài Windows (PyInstaller hoặc tương đương).
- Chấm phát âm local bằng mô hình âm vị (wav2vec2 ONNX INT8 + GOP). Nếu làm phần này, bắt buộc hiệu chỉnh ngưỡng trên đúng file INT8 sẽ phát hành.

---

## 14. Quyết định, ràng buộc và những việc không làm

### 14.1 Hỏi tôi trước khi quyết định

- Dùng `small` hay `small.en` làm ASR mặc định (cần đo WER trên giọng Việt trước).
- Bật Azure hay không, chọn region nào.
- Dùng Silero VAD hay không.
- Hàm quy đổi điểm và ngưỡng dữ liệu để bật hiệu chỉnh.
- Làm UI bằng HTML thuần hay Svelte.
- Có phát hành thương mại hay không (ảnh hưởng lựa chọn giấy phép).

### 14.2 Ràng buộc

- Mọi dữ liệu giọng nói ở lại trên máy. Chỉ gửi lên cloud khi người học bật chế độ API hoặc Azure, và màn hình phải nói rõ thứ gì được gửi đi.
- Có nút xóa session.
- Server chỉ lắng nghe `127.0.0.1` và kiểm tra header `Origin`.
- Không lưu API key dạng văn bản thường. Không ghi transcript vào log ứng dụng.

### 14.3 Không làm

- Không chạy LLM cục bộ.
- Không dùng thư viện GPL hoặc NC khi chưa được duyệt.
- Không sao chép đề ETS.
- Không hiển thị điểm 0–200 như điểm chính thức.
- Không để Claude tự tính khoảng điểm quy đổi.

---

## 15. Nguồn

- Claude không nhận audio; đầu vào gồm text, ảnh, PDF: https://platform.claude.com/docs/en/models/overview và https://iamtypist.dev/blog/can-claude-transcribe-audio
- Model, giá, Batch, cache: https://platform.claude.com/docs/en/models/overview và https://platform.claude.com/docs/en/about-claude/pricing
- Structured outputs: https://platform.claude.com/docs/en/build-with-claude/structured-outputs
- MCP connector (chỉ server HTTP công khai): https://platform.claude.com/docs/en/agents-and-tools/mcp-connector
- MCP spec 2026-07-28: https://modelcontextprotocol.io/specification/2026-07-28/changelog và https://blog.modelcontextprotocol.io/posts/2026-07-28/
- MCP Python SDK v2 (`MCPServer`): https://py.sdk.modelcontextprotocol.io/whats-new/ và https://pypi.org/project/mcp/2.0.0/
- MCP Bundles `.mcpb`: https://claude.com/docs/connectors/building/mcpb và https://github.com/modelcontextprotocol/mcpb
- Cài MCP server cục bộ trên Claude Desktop: https://support.claude.com/en/articles/10949351
- MCP Apps: https://modelcontextprotocol.io/extensions/apps/overview
- Azure Pronunciation Assessment: https://learn.microsoft.com/en-us/azure/ai-services/speech-service/how-to-pronunciation-assessment
- Cấu trúc đề và hướng dẫn chấm TOEIC Speaking: https://www.ets.org/toeic/about/speaking-writing.html, ETS Score User Guide (https://www.ca.ets.org/content/dam/ets-org/pdfs/toeic/toeic-speaking-writing-score-user-guide.pdf), ETS Global Examinee Handbook 08/2025 (https://www.de.ets.org/content/dam/ets-org/de/pdfs/toeic/toeic-4-skills-tests-examinee-handbook.pdf)
- faster-whisper: https://github.com/SYSTRAN/faster-whisper
