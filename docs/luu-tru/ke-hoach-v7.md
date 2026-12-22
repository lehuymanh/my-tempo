# Kế hoạch Nhịp `v2.2.2 → v2.4` — Lộ trình v7 (Chỉn chu cho cộng đồng)

- **Ngày lập:** 2026-12-10, trên `main` @ `f132f92` (sau phát hành `v2.2.0`).
- **Thay thế:** các chặng còn mở của `docs/luu-tru/ke-hoach-v6.md` (V6-A, V6-B, V6-C bước 2+) được gộp vào đây. V6-VD (Từ điển Hình ảnh từ PDF của chính người học) giữ nguyên là việc riêng trên máy người học, không phát hành.
- **Căn cứ:** 4 cuộc điều tra ngày 2026-12-10: (1) chạy thật ứng dụng tìm chỗ mất dữ liệu, bộ từ, ví dụ/ảnh, chuyển động; (2) rà chuỗi chấm Speaking/Writing, chạy 66 test chấm (đạt); (3) nghiên cứu nhận diện phát âm; (4) nghiên cứu giọng đọc. Các phát hiện then chốt đã được phiên chính đối chiếu lại với mã (ghi `đã xác minh`); số liệu từ web chưa đọc được nguồn gốc ghi `chưa xác minh`.
- **Thước đo "chỉn chu":** người học không mất chữ đã gõ hay tác vụ đang chạy; con số nào hiện ra cũng nói đúng sự thật (400 từ là 400 từ; điểm 0–200 là ước tính có căn cứ); chấm bài cho cùng kết quả dù đi đường nào; phát âm chỉ báo lỗi khi đủ chắc; mọi thứ chạy offline, không gửi giọng nói ra ngoài.
- **Ghi chú phiên bản:** số `v2.2.1` đã dùng cho bản sửa rà soát bảo mật & pentest (`docs/bao-cao-pentest-2026-12-10.md`), nên v7-0 phát hành là `v2.2.2`.

> [!NOTE]
> **Cập nhật trạng thái (2026-12-14, nền `v2.4.0`):**
> - **Đã hoàn thành (`v2.2.2 → v2.4.0`):** `v7-0` (`v2.2.2`), `v7-3` (Kokoro-82M ONNX offline + CMUdict G2P thuần Python), `v7-5` (chuyển động 3 mức), phần lớn `v7-6` (`/api/sw-restart`, giữ âm lượng `exam.js`, `tools/ui-smoke.py`, `tools/features-e2e.py`).
> - **Đã gộp vào lộ trình v8:** các mục còn mở (`v7-1`, `v7-2`, `v6-B`, phần còn lại của `v7-6`) được hợp nhất cùng kết quả audit toàn bộ mã nguồn và các nâng cấp Phát âm Từ vựng + Luyện đề/Listening/Transcript tại [`docs/ke-hoach-v8-hoan-thien-toan-dien.md`](./ke-hoach-v8-hoan-thien-toan-dien.md).
> - **Tách riêng sau `v2.5.0`:** `v7-4` (~4.000 từ học tập có nghĩa Việt + 2 ví dụ; hiện có 100 từ) chuyển sang giai đoạn mở rộng nội dung riêng.

---

## 1. Thứ tự triển khai đề xuất

```mermaid
flowchart LR
    A["v7-0 · Bản vá 2.2.2\nKhông mất dữ liệu khi đổi tab\nNhãn trung thực, chấm qua dán prompt"] --> B["v7-1 · Chấm bài đáng tin\nBộ mẫu vàng, kiểm trong mã\nmột nguồn quy tắc, thang 0–200"]
    A --> E["v7-5 · Chuyển động\nHiệu ứng 3 mức, lật thẻ\nđếm số, View Transitions"]
    A --> F["v7-6 · Ổn định & E2E\nKhởi động lại bộ máy\nPlaywright #/sw/*"]
    B --> C["v7-2 · Phát âm\nGOP thứ hai, âm cuối\nhiệu chuẩn bộ chấm tay"]
    F --> D["v7-3 · Giọng đọc tự nhiên\nKokoro-82M offline\n(thử nghiệm trước)"]
    D --> G["v7-4 · Bộ từ TOEIC ~4.000\nnghĩa Việt + 2 ví dụ\nảnh, giọng đọc, cuốn chiếu"]
```

| Bản | Chặng | Cỡ | Cần người học quyết trước |
| --- | --- | --- | --- |
| `v2.2.2` | v7-0 | S–M | Không |
| `v2.3.0` | v7-1, v7-5, v7-6 | M–L | Thang 0–200 (mục 3.6) |
| `v2.3.x` | v7-2 (cần bộ ghi âm chấm tay), v7-3 thử nghiệm | M–L | Thêm thư viện + tải model (mục 5) |
| `v2.4.0+` | v7-4 cuốn chiếu 1.200 → 2.416 → ~4.000 từ | L–XL | Nội dung do trợ lý soạn, giấy phép (mục 6) |

---

## 2. Chặng v7-0 — Bản vá `2.2.2`: không mất dữ liệu, nhãn trung thực (S–M)

### 2.1 Mất chữ đang gõ / tác vụ khi đổi tab (đã xác minh)

Gốc rễ: `js/core/router.js:160-190` vẽ lại cả trang bằng `root.innerHTML` khi đổi route **và** khi có `store:change` không quiet (`router.js:323-334`); chỉ khôi phục tiêu điểm, không khôi phục giá trị ô. Tab con của `#/sw` gắn lại panel và chạy dọn dẹp (`js/features/sw.js:306-332`). Chỉ 5 trang có `ctx.guard`. Đổi sang tab trình duyệt khác rồi quay lại **không** làm mất gì (chế độ máy chủ không vẽ lại khi hiện tab).

| # | Chỗ | Hiện trạng | Sửa |
| --- | --- | --- | --- |
| 1 | Tải video Speaking lên (`#/sw` → Thư viện & Thêm đề) | **Bị huỷ** khi đổi tab con hay rời trang: `ctx.cleanup` gọi `cancelUpload()` (`js/features/sw-library.js:522-529`). Tệp lớn phải tải lại từ đầu, không cảnh báo | Giữ XHR ở biến cấp module (mẫu `jobs` của `js/features/upload.js:25-27`), gắn lại tiến độ khi quay lại; `ctx.guard` khi rời `#/sw` lúc đang tải |
| 2 | Ô link YouTube, tên đề + hàng tệp Writing (`writingFiles` cục bộ, `sw-library.js:505`) | **Mất** khi đổi tab con, khi `store.update`, khi rời rồi quay lại | Trạng thái gõ dở ở biến module (mẫu `W` của `js/features/dictation-new.js:77`) |
| 3 | Gửi link YouTube rồi rời trang trước khi máy chủ trả `job_id` | `if (!alive) return` (`sw-library.js:944`): việc tải chạy ngầm không ai theo dõi; dán lại tạo việc trùng | Lưu `job_id` vào `sessionStorage` ngay khi nhận, kể cả lúc `!alive` |
| 4 | Nhập đề Writing đang gửi rồi rời trang | Đề lặng lẽ xuất hiện trong thư viện (`sw-library.js:1116`) | Toast "Đã thêm đề …" với liên kết |
| 5 | Panel "Nhập nhiều từ" | Esc đóng ngay, mất chữ dán (chỉ panel "Thêm từ" có `askClose`, `js/features/shared/forms.js:629`; `bulkVocab` ở `:684` không có) | Dùng lại đúng `askClose` cho `bulkVocab` |
| 6 | `#/tai-len` ô "Ghi chú cho trợ lý" | Mất khi vẽ lại (`upload.js:23` chỉ nhớ ngày) | Đưa vào biến module như `chosen` |
| 7 | Ô tìm của `#/vocab` | Còn khi Back (`?q=`), mất khi bấm thanh điều hướng | Giữ như cũ (đúng kỳ vọng), không sửa |

Test: mỗi dòng 1–6 một test vm (đổi tab → quay lại → giá trị/tiến độ còn). Bổ sung kịch bản Playwright "gõ dở → đổi tab → quay lại" vào bộ E2E của v7-6.

### 2.2 Nhãn trung thực về bộ từ (đã xác minh)

- `js/domain/vocab-packs.js` có **10 Stage × 40 = 400 từ**, mỗi từ chỉ `[từ, loại, nghĩa ngắn]`, không ảnh, không ví dụ riêng. Nút ghi **"Bộ từ 4800 TOEIC"** (`js/features/vocab.js:57, 88`) là nguồn hiểu nhầm "4000 từ"; "4.000 từ" chỉ là mục tiêu lộ trình (`docs/luu-tru/ke-hoach-v6.md` §5), chưa làm.
- Ảnh không có vì gói từ không mang ảnh; ảnh chỉ gắn khi máy người học có catalog trích từ PDF "4800 Visual TOEIC Words" (sách có bản quyền, chỉ Stage 01, không phát hành).
- Sửa: đổi nhãn thành **"Bộ từ gốc TOEIC (400 từ)"** ở `vocab.js`, `forms.js:964`, `README.md`, `huong-dan.html`, `js/domain/stats.js:566`; ghi rõ "4800 Visual TOEIC" là sách riêng của người học. Bộ ~4.000 từ thật làm ở v7-4.

### 2.3 Ví dụ, câu mẫu, ảnh: có nhưng khó thấy (đã thử thật)

- **Tra offline:** chạy, nhưng chỉ **100 từ** (từ điển học tập `data/tu-dien-hoc-tap.js`) có nghĩa Việt + 2 ví dụ song ngữ; ~5.500 từ còn lại của TSL/BSL/NGSL/NAWL chỉ có định nghĩa Anh WordNet (nhiều nghĩa sai ngữ cảnh TOEIC, ví dụ văn chương); lõi `data/tu-dien-loi.js` **không có nghĩa tiếng Việt**.
- **Tra trực tuyến:** chạy (Wiktionary Anh + Việt), phải bấm tay, chỉ khi mở qua máy chủ.
- **Tìm ảnh:** chạy (Wikidata/Commons/Openverse, chỉ PD/CC0/CC BY/CC BY-SA), nhưng nút nằm trong mục "thêm" đang **thu gọn** (`forms.js:108, 421-478`) nên dễ tưởng không có; lỗi mạng chỉ hiện `err.message`.
- Sửa (S): đưa "Tìm ảnh" ra cạnh "Tra từ điển"; kết quả tra ghi rõ phạm vi ("Từ này chưa có ví dụ chuẩn; 100 từ đã có, đang mở rộng"); lỗi mạng nói bằng tiếng Việt và gợi ý thử lại.

### 2.4 Chấm bài qua "Sao chép lời nhắn" bỏ sót quy tắc chấm (đã xác minh, P0)

- Lời nhắn dán vào Claude Desktop chỉ nói "Làm theo prompt grade_session của server" (`js/domain/sw.js:562-582`). Claude không có công cụ nào để lấy prompt MCP, nên `grader_system.md`, `grade_writing.md` (quy tắc hạ mức khi phân vân, cách đọc cờ âm vị, gợi ý trước đáp án, quy tắc câu Writing) **không đến được** người chấm; chỉ phần lược đồ và giới hạn số từ được kiểm.
- Sửa (S): thêm công cụ MCP `get_grading_guide(kind)` trả về đúng `grading_prompt()` mà Claude Code và API đang dùng (`engine/src/toeic_grader/mcp_server/server.py:132-151`); lời nhắn dán gọi nó đầu tiên. Test: lời nhắn nhắc tên công cụ; công cụ trả văn bản trùng `grading_prompt()`.

### 2.5 Hai lỗi chấm nhỏ đi kèm (đã xác minh)

- **Câu 8 Writing mâu thuẫn:** `rubrics/opinion_essay.md:26-27` đòi "dàn ý (không phải bài đầy đủ)", `grade_writing.md:22-23` đòi "bài đầy đủ khoảng 300 từ". Chốt một (đề xuất: bài mẫu đầy đủ ~300 từ, vì người học cần thấy độ dài thật) và sửa chỗ còn lại.
- **Thử lại chấm lại từ đầu:** khi Claude Code dừng giữa chừng (hết lượt dùng), giao diện hứa "câu đã chấm được giữ" (`js/features/sw-grade.js:263`) nhưng prompt bảo chấm "từng câu của bài, theo thứ tự" (`prompts/grade_session.md:6`). Sửa: dòng đích ghi "đã chấm: […], chỉ chấm phần còn lại"; `CodeJob` chụp trạng thái điểm lúc bắt đầu để không đếm điểm cũ là tiến độ (`grading/claude_code.py:283-289, 377`).

**Hoàn thành v7-0 khi:** 6 chỗ mất dữ liệu có test trượt trên mã cũ và đạt trên mã mới; không còn chữ "4800" trên nút; lời nhắn dán gọi `get_grading_guide`; `npm run check -- --engine` đạt.

---

## 3. Chặng v7-1 — Chấm bài đáng tin (M–L)

Hiện trạng (đã xác minh): đường ống ổn định (mỗi lỗi để lại trạng thái rõ và đường thử lại; 66 test chấm đạt), thang điểm đúng ETS (Speaking Q1–2 phát âm 0–3 + ngữ điệu 0–3, Q3–10 0–3, Q11 0–5; Writing Q1–5 0–3, Q6–7 0–4, Q8 0–5), chống bịa đủ ("bạn không nghe được âm thanh", id chỉ lấy từ công cụ liệt kê, không tự tính 0–200). Thiếu: **không có gì đo độ đúng và độ ổn định của điểm**.

1. **Bộ mẫu vàng (M):** 20–30 tệp bằng chứng cố định (Speaking + Writing, đủ mức 1–3/1–5) → khoảng điểm mong đợi. Chạy giả lập model trong CI; chạy thật (tuỳ chọn, `--live`) với dung sai ±1 mức.
2. **Kiểm trong mã (S):** `quote` của mỗi lỗi phải là chuỗi con (không phân biệt hoa thường) của lời nói/bài viết; `timestamp_s` nằm trong độ dài câu trả lời; Q3–11 phải có câu mẫu; độ dài bài mẫu Writing (thư 100–150 từ, Q8 ~300); nhận xét phải có dấu tiếng Việt. Hiện quote sai chỉ lặng lẽ không tô sáng (`js/domain/sw.js:507-530`).
3. **Một nguồn cho giới hạn số từ (S):** đang chép ở 5 nơi (`grading/validate.py:27-31`, `grader_system.md:60-64`, 4 rubric, docstring `server.py`). Sinh bảng trong prompt từ `WORD_BUDGETS` hoặc thêm test đối chiếu. Sửa nhãn giây trên giao diện (`js/domain/sw.js:209-212`, 118 từ/phút) cho khớp: mức trần 35/68/135 từ đang bị ghi "khoảng 18/35/69 giây" cho khung 15/30/60 giây.
4. **Một khoá mỗi bài (S):** API, Claude Code và chat MCP hiện có thể chấm cùng một bài cùng lúc (ai ghi sau thắng). Thu âm lại một câu thì xoá điểm và tổng kết cũ của câu đó.
5. **Lỗi nói đúng tên (S):** hết giờ (40 phút) báo "hết thời gian" thay vì "dừng giữa chừng"; máy chủ MCP không khởi động được (đọc `mcp_servers[].status` trong sự kiện `init`) báo lý do tiếng Việt. Thêm chế độ hết giờ, hết lượt, MCP lỗi, Writing cho `engine/tests/fake_claude.py`.
6. **Thang 0–200 (M, cần người học duyệt):** `engine/src/toeic_grader/grading/scale.py` cộng tuyến tính `raw/41` (Writing `raw/28`), đúng như tài liệu ghi là tạm. So với cách quy đổi theo mốc mô tả ETS của skill `toeic-coach`, cùng bộ điểm cho kết quả cao hơn 20–40 điểm (ví dụ toàn 3, Q11 = 2: 180–200, chạm mức 7–8; theo mốc ETS: 140–170). Nguyên nhân: Q1–2 chiếm 12/41 điểm thô, Q11 chỉ 5. Đề xuất: dùng chung bảng mốc với `toeic-coach` (một nguồn), thêm test ghim mốc ("toàn 3, Q11 = 3 không được tới mức 8"). Vẫn hiện "ước tính, không phải điểm ETS".
7. **Độ ổn định (M):** chấm cùng bằng chứng hai lần (API nhiệt độ 0 và Claude Code), báo tỉ lệ trùng khớp và lệch một mức theo từng loại câu; dùng làm cổng trước khi phát hành.
8. **Thống nhất với `toeic-coach` (S):** ba chỗ lệch (Q5–10 "lặp lại đề → 1"; Q8–10 "đọc như ghi chú → 2"; Q1–2 không chấm từ chữ). Đối chiếu bản hướng dẫn ETS chính thức, chọn một, ghi rõ trong `grade_session.md`.
9. **Gắn cờ "cần xem lại" cho câu Speaking độ tin thấp (S)**, như Writing đã làm; dịch thông báo từ chối của bộ kiểm khi hiện cho người học.
10. **Hiệu chuẩn (sau v7-2):** khi có bộ chấm tay (mục 4.4), đo độ lệch Claude ↔ người chấm và hiệu chuẩn đơn điệu (`scale.py` đã chừa chỗ).

**Hoàn thành v7-1 khi:** bộ mẫu vàng chạy trong `npm run check`; bốn đường chấm (dán, Claude Code, API, MCP) dùng cùng một văn bản quy tắc (có test); thang 0–200 mới đã được duyệt và ghim bằng test.

---

## 4. Chặng v7-2 — Nhận diện phát âm (M–L)

Hiện trạng: mô hình âm vị INT8 (`wav2vec2-xlsr-53-espeak-cv-ft`, Apache-2.0, 356 MB) chạy ~0,23× thời gian thực (câu 30–60 giây mất 4–11 giây, dưới 2 GB RAM); dùng CMUdict + bảng âm thay cho espeak (GPL), đúng. Đo trên lỗi thật: **~59% cờ báo là lỗi thật, bắt được ~25% lỗi**; độ chính xác là điểm yếu.

1. **Giữ mô hình hiện tại.** Đổi sang mô hình lớn hơn không có lợi rõ, tốn CPU hơn.
2. **Tín hiệu thứ hai: CTC GOP không cần căn chỉnh (M)** (Cao và cộng sự, Interspeech 2024, có mã mở; chưa xác minh giấy phép mã). Chỉ báo một âm khi **cả hai** tín hiệu cùng đồng ý → giảm báo nhầm. Không thêm mô hình, chỉ xử lý sau.
3. **Bộ phát hiện âm cuối và cụm phụ âm (S–M), làm trước:** lỗi được nghiên cứu nhiều nhất ở người Việt (bỏ, nuốt hoặc thêm "ơ" sau /s z t d k p/ và cụm). Dựa trên so chuỗi âm sẵn có: âm cuối mong đợi vắng mặt hoặc xác suất thấp. Kèm /θ/ → /t/, /ð/ → /d, z/.
4. **Trọng âm từ và ngữ điệu câu (M), chỉ là "gợi ý":** pyin (đã có) + độ dài, năng lượng theo âm tiết. Nghiên cứu cho thấy đây là phần khó nhất (tương quan với người chấm ~0,3), nên ghi "có thể" và không trừ điểm.
5. **Độ dễ hiểu cho Q1–2 (S):** dùng độ tin cậy từng từ của Whisper (tỉ lệ lỗi từ trên đoạn đọc to) làm thước đo "dễ hiểu", đúng tinh thần mô tả ETS (pronunciation = intelligibility). Chỉ hiện 3 mức (rõ / nhìn chung rõ / khó nghe) + danh sách âm cần xem, ghi "ước tính". **Không bao giờ** quy âm vị ra điểm 0–200.
6. **Hiệu chuẩn — P6.4 bước 2 (L, cần người học):** 150–300 đoạn ghi âm người Việt, 2–3 người chấm (đánh dấu âm sai + mức ETS 1–3 phát âm, ngữ điệu); đo Cohen's kappa giữa người chấm, tương quan mô hình ↔ người; chỉnh ngưỡng theo nhóm âm (âm cuối, cụm, /θ ð/) trên 70%, kiểm trên 30%. Nút "Âm này đúng" (bảng `phone_feedback`) là nguồn nhãn thứ hai. Không dùng speechocean762 (người nói tiếng Trung) để chốt ngưỡng.
7. **Mục tiêu sau hiệu chuẩn (ước đoán, phải đo lại):** cờ âm cuối và /θ ð/ đúng 70–80%, bắt được dưới 50%; tương quan mức âm vị với người chấm 0,5–0,65.

Bối cảnh thị trường (đã đọc tài liệu công khai): Azure Pronunciation Assessment chấm độ chính xác, trôi chảy, đầy đủ, ngữ điệu tới mức âm vị nhưng phải gửi giọng nói lên mây (loại khỏi bản phát hành; chỉ có thể là tuỳ chọn ẩn với khoá riêng của người học). ELSA dùng nhận dạng tự huấn luyện trên giọng bản ngữ và phi bản ngữ, chia âm thành đúng / gần đúng / sai (chi tiết chưa xác minh). eJOY, DOL, ZIM: **không tìm được** thông tin công nghệ chấm.

**Hoàn thành v7-2 khi:** báo cáo hiệu chuẩn trên bộ chấm tay có con số thật; độ chính xác cờ âm cuối ≥ 70% trên phần kiểm; giao diện chỉ hiện cờ qua ngưỡng đã hiệu chuẩn.

---

## 5. Chặng v7-3 — Giọng đọc tự nhiên, chạy trên máy (thử nghiệm trước, M)

Hiện trạng: phát âm từ và câu bằng giọng của trình duyệt/hệ điều hành (Web Speech) + bản ghi người thật từ Wikimedia Commons khi tra.

**Các ứng dụng người học nhắc tới dùng gì?** eJOY, DOL, ZIM, VDict đều **không công bố** nguồn âm thanh (chưa xác minh; ZIM gắn nhãn "AI" cạnh nút tập phát âm). Cách chắc nhất để biết: mở tab Network của trình duyệt khi bấm nghe trên từng trang, xem tên máy chủ trả âm thanh (~5 phút mỗi trang). Chuẩn chất lượng thực tế của nhóm này nhiều khả năng là âm thanh từ điển có bản quyền (Oxford bán bộ ghi âm) hoặc giọng neural trên mây; cả hai không dùng được trong ứng dụng offline, miễn phí.

**So sánh lựa chọn offline, giấy phép mở (2026):**

| Lựa chọn | Giấy phép mã / trọng số | Cỡ | Ghi chú |
| --- | --- | --- | --- |
| **Kokoro-82M** (bản ONNX) | MIT / Apache-2.0 | int8 ~92 MB, fp16 ~163 MB | Chất lượng mở tốt nhất tìm được (xếp hạng Artificial Analysis ~#4 trong mô hình mở); ~1,6–2× thời gian thực trên CPU máy bàn (chưa đo trên laptop); chạy bằng onnxruntime (engine đã có), không cần PyTorch; có giọng Mỹ và Anh |
| Piper | **GPL-3.0** (bản mới, nhúng espeak-ng) | — | Loại |
| F5-TTS | Trọng số **CC-BY-NC** | — | Loại |
| Coqui XTTS | **CPML** (phi thương mại) | — | Loại |
| StyleTTS 2, MeloTTS, Matcha | Mã MIT; trọng số/phụ thuộc chưa rõ hoặc cần espeak | — | Không ưu tiên |

**Rủi ro giấy phép phải kiểm ở bước thử nghiệm:** gói `kokoro-onnx` mặc định phiên âm bằng espeak-ng (GPL) (chưa xác minh trong pyproject). Cách tránh: phiên âm bằng `misaki` (Apache-2.0, có từ điển tiếng Anh, tắt espeak dự phòng) hoặc bằng CMUdict sẵn có, rồi gọi thẳng mô hình ONNX bằng onnxruntime. Không đưa espeak-ng/phonemizer vào gói.

Kế hoạch:
1. **Thử nghiệm (S):** script trong `.tmp/` đo thời gian và nghe thử 50 từ TOEIC + 20 câu ví dụ, giọng Mỹ và Anh; liệt kê đủ phụ thuộc và giấy phép. Kết quả ghi vào ADR mới.
2. **Nếu đạt:** mô hình là **tải thêm tuỳ chọn** (kiểm SHA-256, như đang làm với Node.js và mô hình âm vị), không vào gói zip; chưa tải thì dùng Web Speech như hiện nay.
3. **Âm thanh dựng sẵn cho bộ từ (v7-4):** dựng một lần lúc build cho ~4.000 từ + câu ví dụ (ước ~11 giờ âm thanh, ~5–6 giờ CPU, ~120 MB Opus; ước tính, chưa đo), phát hành thành gói tải riêng có SHA-256. Bản ghi người thật Lingua Libre (CC BY-SA, 111.776 tệp tiếng Anh trên Commons) là lớp "giọng người thật" tuỳ chọn, cần danh sách ghi công từng tệp.
4. Câu người học tự gõ: dựng tại máy khi đã có mô hình (~0,5–2 giây mỗi câu).

**Cần người học duyệt (AGENTS.md: thêm thư viện, dịch vụ mạng):** thêm thư viện Python (`onnxruntime` đã có; thêm `misaki` hoặc tương đương) và việc tải mô hình ~92–163 MB từ GitHub Releases/Hugging Face.

---

## 6. Chặng v7-4 — Bộ từ TOEIC ~4.000 từ có nghĩa Việt, ví dụ, ảnh, giọng đọc (L–XL, cuốn chiếu)

Dữ liệu sẵn có (đã đếm): lõi `data/tu-dien-loi.js` 11.990 lemma (CC BY-SA 4.0): TSL 1.247, BSL 1.744, NGSL 2.809, NAWL 957; TSL ∪ BSL = 2.416; thêm NGSL = 5.225. Lõi không có nghĩa Việt; ví dụ WordNet không đạt chuẩn TOEIC. Từ điển học tập: 100 mục đạt chuẩn (95 thuộc TSL).

1. **Danh sách từ (S):** TSL ∪ BSL (2.416) + NGSL lọc theo CEFR B1–B2 và tần suất cho đủ ~4.000; chốt cứng trong repo. Không dùng danh sách của sách "4800 Visual TOEIC" (bản quyền).
2. **Nghĩa Việt + giải thích + 2 ví dụ song ngữ + cụm từ + lưu ý (L):** dây chuyền sẵn có `tools/learner-dict.mjs` (cổng `check` GDEX-TOEIC), theo đợt có điểm dừng duyệt: **1.200 (TSL) → 2.416 (+BSL) → ~4.000**. Nội dung do trợ lý soạn, ghi rõ nguồn "trợ lý soạn" (không gán cho giáo viên), người học duyệt mẫu ngẫu nhiên mỗi đợt.
3. **Ảnh (M):** chỉ cho từ dễ hình dung (~25–35%; `assessVisualizability` đã loại từ trừu tượng), từ Wikimedia Commons/Openverse (PD, CC0, CC BY, CC BY-SA) kèm ghi công, thu nhỏ ≤ 150 KB (~1,5–2 MB mỗi 100 ảnh), gói tải riêng. Dùng lại `content.mjs image --auto` và `/api/word-image`.
4. **Giọng đọc:** từ v7-3.
5. **Giao diện:** "Bộ từ gốc TOEIC" thành bộ theo chủ đề/đợt, nhập vào FSRS một chạm như 10 Stage hiện nay; ảnh chỉ ở mặt sau thẻ ôn.

**Cần người học duyệt:** nội dung do trợ lý soạn phát hành CC BY-SA cho cộng đồng; ảnh CC BY-SA kèm ghi công; kích thước gói tải thêm.

---

## 7. Chặng v7-5 — Chuyển động & cảm giác (M)

Hiện trạng (đã xác minh): `js/core/motion.js` có `pulse`, `stagger`, `countUp`, nhưng chỉ `pulse` được dùng; chưa có View Transitions; chưa có công tắc hiệu ứng dù ADR-006 và kế hoạch v6 đã hứa; PR #30 rút bớt chuyển động để giao diện máy tính mượt, nên phần còn lại gần như chỉ là hiện dần trang và panel. Luật giữ nguyên: ease-out, ≤ 300 ms, chỉ `transform`/`opacity`, không XP/huy hiệu/xếp hạng, phòng thi tĩnh tuyệt đối, tắt trên thao tác lặp bằng phím.

1. **Công tắc Hiệu ứng: đầy đủ / nhẹ / tắt (M):** `settings.motion` (giữ `SCHEMA = 4`), gắn `data-motion` vào `<html>`, đọc trong `TA.motion.reduced()`; tôn trọng `prefers-reduced-motion`.
2. **Ôn thẻ:** lật thẻ nhẹ (opacity + translateY, 120–180 ms) chỉ khi bấm chuột, không khi dùng phím; nút Đúng/Sai có độ nảy nhỏ (S).
3. **Số và thanh tiến độ:** `countUp` cho số thống kê trang chủ, tiến độ, điểm 0–200 trang xem lại (hàm có sẵn); thanh `.meter` đổi từ `width` sang `transform: scaleX` (S–M).
4. **Thêm từ vào bộ:** `pulse` nút + thẻ mới `motion-in` khi "Thêm từ", "+ Thẻ", nhập Stage (S).
5. **Mốc trong ngày:** xong lượt ôn hôm nay, giữ chuỗi ngày: một nhịp pop + đếm lên, không huy hiệu (S–M).
6. **Đổi trang bằng View Transitions:** cross-fade 150–200 ms, giữ cách cũ khi trình duyệt không hỗ trợ, tắt ở chế độ tập trung và khi giảm chuyển động (M).
7. `stagger` cho danh sách lần đầu vào trang; xoá chú thích chết về `countUp` ở đầu `sw-review.js`, `sw-writing-review.js` (S).

**Cấm:** màn Thi thật L&R, phòng thi Speaking/Writing, đồng hồ, `sw-marker`, mọi phím tắt lặp, `.exam *`, mọi thuộc tính gây tính lại bố cục.

---

## 8. Chặng v7-6 — Ổn định & phủ E2E (từ V6-A, M)

1. `POST /api/sw-restart` + nút **Khởi động lại bộ máy** trên `#/sw`; giữ thanh âm lượng phòng thi trong `exam.js` `patchCurrent`.
2. Playwright E2E cho mọi trang `#/sw/*` (Speaking, Writing, đánh mốc video, chấm tự động bằng `fake_claude.py`) + kịch bản "gõ dở → đổi tab → quay lại" của v7-0; chạy trong CI Windows.
3. Dọn lệch tài liệu (`huong-dan.html`, `README.md`, `docs/agent/*`) theo `v2.2.0`.
4. Bốn việc chờ người học quyết từ đợt thử 17 chân dung (PR #34): múi giờ khi bay về phía tây; Nói & Viết có tính vào chuỗi ngày, ngày hoạt động, 4 kỹ năng không; sao lưu/khôi phục đủ bài Nói & Viết (bản ghi âm hàng trăm MB); rủi ro phát lại hộp thư đi cũ ghi đè bản sửa mới hơn.

---

## 9. Quyết định cần người học

| # | Câu hỏi | Đề xuất |
| --- | --- | --- |
| Q1 | Đổi thang 0–200 sang mốc mô tả ETS (dùng chung với `toeic-coach`)? Điểm luyện sẽ thấp hơn 20–40 điểm so với hiện nay | Đồng ý |
| Q2 | Thử nghiệm Kokoro-82M (thêm thư viện Python, tải mô hình ~92–163 MB tuỳ chọn)? | Đồng ý thử nghiệm, quyết phát hành sau khi nghe thử |
| Q3 | Bộ ~4.000 từ: nghĩa Việt, ví dụ do trợ lý soạn (ghi rõ nguồn), phát hành CC BY-SA, ảnh Commons kèm ghi công? | Đồng ý, cuốn chiếu 1.200 từ trước |
| Q4 | Ghi 150–300 đoạn phát âm và nhờ 2–3 người chấm tay để hiệu chuẩn? | Cần cho v7-2; không có thì v7-2 dừng ở mức "gợi ý" |
| Q5 | Câu 8 Writing: bài mẫu đầy đủ ~300 từ hay chỉ dàn ý? | Bài đầy đủ |
| Q6–Q9 | Bốn việc chờ của PR #34 (mục 8.4) | Xem PR #34 |

## 10. Không làm (và lý do)

- Không dùng API chấm hay giọng đọc trên mây trong bản phát hành (giọng nói người học không rời máy; ứng dụng miễn phí).
- Không phát hành bất cứ thứ gì trích từ sách "4800 Visual TOEIC Words" (ảnh, trang, danh sách từ kèm nghĩa).
- Không dùng thư viện GPL/LGPL/phi thương mại (Piper, espeak-ng, phonemizer, F5-TTS, XTTS).
- Không quy điểm âm vị ra điểm 0–200; không tuyên bố ETS chấm TOEIC bằng SpeechRater (tài liệu ETS chỉ nói về TOEFL).
