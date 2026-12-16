# Kế hoạch P6: Speaking tốt hơn (nhập đề từ YouTube, bài mẫu tự nhiên vừa giờ, chấm độ trôi chảy)

- **Ngày lập:** 2026-12-08
- **Mốc nền:** `v2.1.0` (`main` `8058ee5`) và PR #23 (sửa 8 lỗi audit Nói & Viết, đã merge `0555045`).
- **Yêu cầu của người học:** chọn phương án B (bật lại nhập video đề Speaking từ link YouTube); rà soát toàn bộ phần Speaking; để AI nêu nhiều ví dụ hơn, nói tự nhiên, hay hơn và vừa thời gian thật; nghiên cứu cách chấm độ trôi chảy.
- **Cách làm:** đã rà soát và nghiên cứu (chạy thật luồng đề video trên máy chủ thử, ba lượt rà mã và tra cứu có dẫn nguồn). Kế hoạch này chờ người học duyệt mục 4 rồi mới sửa mã.

---

## 1. Kết quả rà soát Speaking

Đã đúng (chạy thử hoặc đối chiếu mã hai phía): thời gian từng câu khớp `exams/timings.py` (gói đề và video, 45 giây đọc ở câu 8–10, câu 10 phát hai lần); ghi âm WAV 16 kHz mono khớp bộ máy; thêm video đề, cảnh báo video ngắn, độ phân giải thấp, không có tiếng bíp; trang đánh mốc đủ 11 câu; trang xem lại đọc đúng các trường bằng chứng; câu im lặng không làm hỏng phân tích.

Lỗi mới (chưa có trong PR #23):

| # | Lỗi | Ảnh hưởng | Xác nhận |
|---|---|---|---|
| 9 | Ghi âm lại một câu khi bản cũ đang được phân tích: `AnalysisQueue.enqueue` bỏ qua vì câu đó còn trong hàng đợi (`runner.py:252`), phân tích cũ xong thì gắn bằng chứng cũ vào bản ghi mới | Bài mới không bao giờ được phân tích, điểm dựa trên bản ghi cũ | đọc mã |
| 10 | Bản ghi mới không có đoạn đuôi nhưng tệp `q*_tail.wav` của lần trước còn đó; phân tích dựa vào việc tệp có tồn tại | Báo "quá giờ" sai | đọc mã |
| 11 | Trang đánh mốc kiểm chưa đủ: bộ máy từ chối đoạn phát chồng sang câu trước hoặc chồng "trả lời mẫu", trang vẫn báo hợp lệ | Bấm Lưu mới thấy lỗi 422 | đọc mã |
| 12 | Luyện lẻ câu 9–10 bằng video, làm lại câu thì phải chờ lại 45 giây đọc | Mất thời gian | đọc mã |
| 13 | Khung "Đang chuẩn bị tách đề…" luôn hiện dù chưa tách (CSS `display:flex` đè thuộc tính `hidden`) | Tưởng đang chạy, chờ mãi | thấy trên trang |
| 14 | Danh sách "Cần sửa trước khi lưu (11)" chỉ hiện 8 mục, không ghi "và 3 mục khác" | Tưởng thiếu | thấy trên trang |

## 2. Các chặng

### P6.1: Nhập video đề Speaking từ link YouTube (phương án B)

Bộ máy đã có sẵn toàn bộ (từ TOEIC Grader): `exams/importer.py` (`yt-dlp`, chỉ nhận link một video, từ chối playlist, kênh, tên miền giả), API `/videos/capabilities`, `/videos/import-youtube`, `/videos/jobs/{id}` (tiến độ, huỷ), tự đánh mốc từ tiếng bíp và tách đề sau khi tải; test không gọi mạng. Thiếu: thư viện chưa được cài và giao diện Nhịp chưa có ô nhập.

Việc làm:
1. **Cài thư viện:** hai trình cài Nói & Viết (`Cai-dat-Noi-Viet.cmd`, `tools/mac/cai-noi-viet.sh`) thêm `--extra youtube`. Gói thêm: `yt-dlp` (Unlicense), `yt-dlp-ejs` (Unlicense, MIT, ISC), `deno` (MIT, khoảng 40 MB) và vài gói nhỏ (MIT, BSD, Apache, MPL); không có GPL, LGPL, NC (`engine/LICENSES.md`). Máy đã cài Nói & Viết thì chạy lại trình cài một lần; Nhịp báo rõ khi phần nhập YouTube chưa được cài.
2. **Giao diện** (thẻ "Thêm đề video Speaking" ở `#/sw`): ô dán link, chọn chất lượng (360p nhanh, hoặc tốt nhất tới 1080p), thanh tiến độ (MB đã tải), nút Huỷ, rồi dùng chung bước sau khi tải với tệp video (tự đánh mốc, mở trang đánh mốc). Hiện lời nhắc điều khoản: chỉ tải video bạn có quyền dùng, để luyện tập cá nhân. **Bỏ** tuỳ chọn đọc cookie trình duyệt (nhạy cảm về riêng tư).
3. **Luật và tài liệu:** `AGENTS.md` đổi luật "không tải YouTube" thành: chỉ trình nhập đề Speaking được tải, và chỉ khi người học tự dán link trong ứng dụng; agent không tự tải; chép chính tả giữ nguyên (chỉ nhúng). Cập nhật ADR-006 (mục 8), kế hoạch v4 (Q6), `huong-dan.html` (mục mới "Thêm đề từ YouTube"), README.
4. **Cập nhật `yt-dlp`:** YouTube hay đổi nên `yt-dlp` cần cập nhật thường xuyên. Khi tải lỗi kiểu "cần cập nhật", Nhịp hiện nút **Cập nhật trình tải YouTube** (chạy `uv sync --extra youtube --upgrade-package yt-dlp --upgrade-package yt-dlp-ejs` trong `engine/`, chỉ khi người học bấm).
5. **Test:** đảo test e2e đang cấm chữ "youtube" ở trang thư viện (`engine/tests/e2e/test_nhip_sw_library.py:176`); test giao diện cho ô nhập, tiến độ, huỷ, lỗi; test trình cài có `--extra youtube`.

Rủi ro: điều khoản YouTube không cho tải video nếu không được phép (giữ lời nhắc, mỗi lần một link, không tải hàng loạt); `yt-dlp` có thể hỏng khi YouTube đổi (nút cập nhật); bản 1080p có thể vài trăm MB.

### P6.2: Sửa lỗi 9–14

Sửa đúng sáu lỗi ở mục 1, mỗi lỗi một test (pytest cho 9–10, test JS cho 11–14). Lỗi 9: hàng đợi đánh dấu câu đang phân tích là "cần chạy lại" khi có bản ghi mới, và `_mark_done` chỉ ghi khi thời điểm ghi âm không đổi.

### P6.3: Bài mẫu và nhận xét: nhiều ví dụ, tự nhiên, vừa thời gian thật

Vấn đề: thang chấm đang đòi bài mẫu dài hơn thời gian nói được. Người học B2 nói khoảng 118 từ/phút, C1 khoảng 142 từ/phút (nghiên cứu L2 về tốc độ nói và ngắt nghỉ); 80 từ cho câu 30 giây cần khoảng 41 giây. Bài mẫu trong `sw-guide.js` cũng có chỗ quá giờ (câu 3–4: 75 từ; câu 5: 33 từ cho 15 giây; câu 11: 117 từ sát 60 giây) và viết theo văn viết.

Hạn mức số từ đề xuất (căn theo skill `toeic-coach`, chừa 1–2 giây):

| Câu | Thời gian nói | Mục tiêu | Tối đa (bộ máy từ chối nếu vượt) |
|---|---|---|---|
| 5, 6, 8, 9 | 15 giây | 25–30 từ | 35 |
| 3, 4, 7, 10 | 30 giây | 50–60 từ | 68 |
| 11 | 60 giây | 105–120 từ | 135 |

Việc làm:
1. **Prompt chấm** (`grader_system.md`, các rubric): bài mẫu viết như lời nói (câu ngắn theo cụm ý, nối bằng and, so, but, because; dùng dạng rút gọn it's, I'd; tối đa một từ đệm như Well, Actually; không dùng khuôn "In my opinion… First of all… For these reasons…"), giữ ít nhất hai ý của chính người học và ghi rõ đã đổi gì; nhận xét bắt đầu bằng lỗi làm mất điểm nhiều nhất, có câu gợi ý để người học tự sửa trước khi đưa câu đúng; nêu số từ đã nói và số giây đã dùng.
2. **Thêm ví dụ:** mỗi câu có 3 cụm diễn đạt thay thế (`alternative_phrases`: thay câu nào của bạn → nói thế nào, kèm ghi chú tiếng Việt) bám đúng câu của người học, không phải danh sách chung.
3. **Kiểm độ dài tự động:** `validate.py` đếm từ bài mẫu, vượt mức tối đa thì từ chối kèm lời dặn rút gọn; ngắn quá mức thì cảnh báo. Thêm trường tuỳ chọn trong schema (bài chấm cũ vẫn đọc được).
4. **Trang xem lại:** hiện bài mẫu kèm "khoảng N từ, nói trong khoảng X giây", nút nghe bài mẫu bằng giọng máy (đã có giọng đọc) để luyện nói theo, danh sách cụm thay thế.
5. **Sửa bài mẫu trong `sw-guide.js`** cho vừa giờ và đúng giọng nói; khuôn cụm từ đưa thành lựa chọn, kèm lưu ý đừng dùng hết trong một bài.

### P6.4: Chấm độ trôi chảy

Hiện bộ máy đã đo: tốc độ nói (từ/phút), tốc độ phát âm (âm tiết/giây), số lần ngắt và ngắt dài, độ dài chuỗi nói liền (từ), ngắt giữa mệnh đề, từ đệm (đếm tối thiểu vì Whisper hay bỏ sót), lặp lại, tự sửa, độ trễ bắt đầu, cao độ. Thiếu: tỉ lệ thời gian phát âm, số lần ngắt trên 100 từ và trên phút, từ đệm trên phút, ngắt cuối mệnh đề, và thang tham chiếu để AI hiểu "118 từ/phút" là ở mức nào. Nghiên cứu (ETS SpeechRater, Bosker 2013, de Jong 2012, Tavakoli) cho thấy **tốc độ và ngắt nghỉ** dự đoán độ trôi chảy tốt nhất, lặp và tự sửa ảnh hưởng ít.

- **Bước 1 (không thêm thư viện):** thêm các số đo còn thiếu ở trên; sửa lỗi gộp hai lần ngắt rơi vào cùng ranh giới từ (`fluency.py:51`); đưa thang tham chiếu có nguồn (khoảng 118 từ/phút ở B2, 142 ở C1; ngắt khoảng 14 và 11 lần trên 100 từ) vào định nghĩa số đo, ghi rõ "tham chiếu từ nghiên cứu, không phải ngưỡng ETS"; prompt dặn số đo trôi chảy chỉ để tham khảo, không tự quyết điểm. Trang xem lại hiện 3–4 dòng dễ hiểu: Tốc độ nói, Ngắt nghỉ giữa câu, Từ đệm (ước tính tối thiểu), Chuỗi nói liền dài nhất, kèm mức tham chiếu.
- **Bước 2 (không thêm thư viện mới, cần đo):** thử Silero VAD (MIT) có sẵn trong `faster-whisper` (`vad_filter`) thay `webrtcvad` để tìm khoảng lặng chính xác hơn; ước tính âm tiết bằng năng lượng tín hiệu (numpy) để kiểm chéo tốc độ phát âm. Chỉ đổi khi số đo khớp chấm tay tốt hơn trên bộ mẫu thử.
- **Không dùng:** Praat/parselmouth (GPL), whisper-timestamped (AGPL), CrisperWhisper (trọng số phi thương mại), dịch vụ đám mây (âm thanh không được rời máy). Bộ căn chỉnh nặng (WhisperX, khoảng 200 MB trở lên) để sau, chỉ khi bước 1–2 chưa đủ.
- **Kiểm chứng:** tệp mẫu tổng hợp có khoảng lặng và số âm tiết biết trước; 30–50 bài nói của người học được chấm tay (tốc độ, ngắt, từ đệm) để đo sai số trước khi đổi prompt.

## 3. Thứ tự

1. Merge PR #23 (8 lỗi audit), phát hành `v2.1.1` nếu người học muốn.
2. **P6.2** (sửa lỗi 9–14) cùng **P6.4 bước 1** (một PR, không thêm thư viện). *Đã làm 2026-12-09; chạy thật còn thấy lỗi 15 (nhãn pha "Đọc tài liệu" khi video câu 9 phát tiếp), sửa cùng.*
3. **P6.3** (bài mẫu, ví dụ, kiểm độ dài) (một PR). *Đã làm 2026-12-09; chấm thử qua MCP bài làm thật còn thấy lỗi 16 (chữ ảo "You" trong khoảng im lặng cuối làm tốc độ nói giảm một nửa), sửa cùng.*
4. **P6.1** (nhập YouTube) (một PR; cần cài thêm thư viện). *Đã làm 2026-12-09; thử link dài phát hiện bộ máy tải hết video rồi mới từ chối vì quá giờ (video 3 giờ tải hàng trăm MB): nay kiểm độ dài và luồng trực tiếp từ thông tin YouTube trước khi tải. Nút Cài/Cập nhật chạy `uv sync --inexact --no-dev --extra youtube --upgrade-package yt-dlp --upgrade-package yt-dlp-ejs` qua máy chủ Nhịp (`POST /api/sw-youtube-setup`), dừng bộ máy trong lúc cài.*
5. **P6.4 bước 2** sau khi có bộ mẫu chấm tay.
6. Phát hành `v2.2.0` khi xong 2–4.

Mỗi PR: `npm run check -- --engine`, `ruff`, test mới trượt trên mã cũ, chạy thật trên máy chủ thử, kiểm thử cài đặt Windows và macOS khi chạm trình cài.

## 4. Cần người học duyệt

Đã duyệt ngày 2026-12-08 (người học trả lời "gộp nhé"):

- [x] Đổi luật trong `AGENTS.md`: cho phép trình nhập đề Speaking tải video YouTube khi người học tự dán link; agent không tự tải; chép chính tả giữ nguyên.
- [x] Thêm thư viện `yt-dlp`, `yt-dlp-ejs`, `deno` (khoảng 40 MB) vào phần cài Nói & Viết; bỏ tuỳ chọn đọc cookie trình duyệt.
- [x] Bảng hạn mức số từ ở P6.3 (15 giây: 25–30, tối đa 35; 30 giây: 50–60, tối đa 68; 60 giây: 105–120, tối đa 135).
- [x] Thứ tự ở mục 3 (bước 1 đã xong: PR #23 merge).
