# Kế hoạch Giai đoạn 5-PA: chấm phát âm local

Ngày 26/11/2026. Theo thứ tự bạn chọn ngày 25/11 (`PLAN_NEXT_PHASES.md` mục 7.1, câu A): 2b → 3 → **5-PA** → 4.
Giai đoạn 2b, 3 và thiết kế lại giao diện (R1–R5, menu ⋯) đã xong phần code. Tài liệu này dựa trên
`PLAN_NEXT_PHASES.md` mục 3 và 10, đã kiểm tra lại nguồn ngày 26/11.

## 1. Mục tiêu

Chỉ ra **âm nào có thể chưa chuẩn, ở từ nào**, chạy hoàn toàn trên máy (không GPU, không gửi giọng lên mạng),
để:
- trang Xem lại tô âm nghi sai trong từ, bấm để nghe đúng đoạn đó;
- Claude nhận thêm bằng chứng `pronunciation.phone_level` có độ tin cậy, nên chấm câu 1–2 (và phần phát âm của
  các câu khác) bớt dựa vào đoán.

App **không** hiện một con số "điểm phát âm" (độ tương quan với giám khảo người còn thấp, xem mục 3).

## 2. Việc phải xong trước (cần bạn)

| Việc | Vì sao | Ai làm |
|---|---|---|
| Ghi 10–20 câu `x.wav` + `x.txt` (lời thật sự nói), chạy `toeic-app asr-eval` | Chốt `small` hay `small.en`; 5-PA căn âm vị theo transcript nên cần ASR ổn trước | Bạn ghi, tôi chạy và đọc kết quả |
| Thi thử một bài bằng mic thật trên bản mới (khởi động lại server 8765) | Xác nhận tiếng bíp không lọt vào bản ghi, đồng hồ đúng, giọng đọc Directions | Bạn |

## 3. Kiểm tra lại nguồn (26/11)

- **wav2vec2 âm vị** (`facebook/wav2vec2-xlsr-53-espeak-cv-ft`, `-lv-60-espeak-cv-ft`): giấy phép
  Apache-2.0 trên trang model. Không cần chạy espeak (GPL) vì app tự tạo âm vị chuẩn từ từ điển CMU.
- **Sửa một chỗ trong `PLAN_NEXT_PHASES.md` mục 10:** con số PCC 0,44–0,46 của GOP MaxLogit là đo trên bộ
  giọng trẻ em **MPC**, không phải speechocean762. Trên speechocean762 bài báo ghi MaxLogit tách tốt hơn nhưng
  độ chồng lấn tăng, kết quả dao động hơn. Nghĩa là: chưa có con số đáng tin cho giọng người lớn; phải tự đo.
- Hai hướng mới đáng thử khi đo (không thêm thư viện): thống kê nhiều mặt trên logit (ROCLING 2025) và GOP
  không cần căn đoạn (segmentation-free, 2025). Cả hai viết được bằng numpy.
- **ZIPA (xác nhận 26/11):** README của repo gốc `lingjzhu/zipa` (code MIT) ghi weights các bản `zipa-*-crctc-*`
  là CC BY 4.0; chỉ các bản `ns` là CC BY-NC-SA. Bản dùng: `anyspeech/zipa-small-crctc-500k` (64M tham số, có
  sẵn `model.int8.onnx` 71 MB). Ghi công tác giả trong LICENSES theo CC BY. Đoạn dưới là ghi chú trước khi
  xác nhận.
- ZIPA (ghi chú cũ): bài báo (ACL 2025) hứa phát hành model với giấy phép thoáng. Bản ONNX INT8 tìm thấy trên Hugging
  Face là bản sao, **thẻ model không ghi giấy phép**. Phải đọc file LICENSE trong repo gốc `lingjzhu/zipa` và
  chỉ dùng bản có giấy phép rõ ràng (tránh các bản `ns`, CC BY-NC-SA). Chưa rõ thì không dùng.

## 4. Các bước (mỗi bước dừng lại báo kết quả)

**PA0. Đo thử, không đụng vào app** (script trong `scripts/`, nhóm phụ thuộc `dev`):
- Xuất wav2vec2 sang ONNX bằng torch (chỉ trên máy dev), lượng tử INT8 phần nhân ma trận.
- Đo trên bài thi thật của bạn và 300–500 câu speechocean762 (CC BY 4.0):
  - tỉ lệ sai âm vị;
  - thời gian cho 60 s audio;
  - RAM đỉnh;
  - kích thước file;
  - PCC mức âm vị của 3 cách GOP (MaxLogit, margin, thống kê logit).
- *Đạt khi:* có bảng số đo thật. Nếu INT8 lệch nhiều so với fp32, ghi lại và hỏi bạn.

**PA1. Âm vị chuẩn** (xong 26/11/2026: `pronunciation/lexicon.py`, `phoneset.py`, tra được 98,3 % số từ trong
bài thi của bạn; phần không tra được chỉ là chữ số và từ lạ như "vlog"):
- `pronunciation/lexicon.py`: từ điển CMU (ARPAbet, lấy lại bản đầy đủ từ cùng nguồn của Giai đoạn 2, vì
  bản cũ chỉ lưu số âm tiết). Bảng ánh xạ ARPAbet sang ký hiệu của model nằm ở `phoneset.py`, viết tay và có test.
- Từ không có trong từ điển thì ghi "không đo", không đoán (đúng quy tắc không đoán của bạn).

**PA2. Căn âm và GOP** (xong 26/11/2026, kết quả ở mục 6c; `pronunciation/gop.py`, numpy):
- Căn Viterbi trên logit CTC theo chuỗi âm chuẩn của **transcript Whisper** (câu 1–2 thì so thêm với đoạn văn
  của đề).
- Tính GOP cho từng âm và âm nghe được thay thế (ví dụ "/θ/ có thể nghe thành /t/").
- Ngưỡng chọn theo hướng **ít báo sai**: tối đa 3–5 âm mỗi câu, xếp theo độ chắc.

**PA3. Nối vào pipeline** (xong 26/11/2026, kết quả ở mục 6d):
- Chạy sau Whisper. Model âm vị được nạp khi cần và giải phóng sau đó; mục tiêu RAM đỉnh vẫn dưới 2,5 GB.
- Evidence có thêm `pronunciation.phone_level` (sửa `evidence.schema.json` và prompt chấm). Claude chỉ được dùng
  như bằng chứng có độ tin cậy, không thay giám khảo.
- Model tải về lần đầu vào `<data_dir>/models` như Whisper, có báo tiến độ.

**PA4. Hiển thị** (xong 26/11/2026):
- Trang Xem lại tô âm nghi sai trong từ, chữ "có thể", âm đúng / âm nghe được, bấm để nghe đúng đoạn.
- Nút **"Âm này đúng"** lưu lại chỗ máy báo sai, dùng để chỉnh ngưỡng sau này.

**PA5. Hiệu chỉnh và tài liệu:**
- PCC thật đo được ghi vào README.
- Ngưỡng hiệu chỉnh trên **đúng file INT8** phát hành (SPEC 13).
- LICENSES ghi model và speechocean762.

## 5. Tiêu chí nghiệm thu đề xuất

- Chạy offline. App chạy thật không cần torch, chỉ onnxruntime + numpy.
- 60 s audio được xử lý dưới 10 s trên máy bạn (sẽ chỉnh theo số đo PA0). RAM đỉnh cả pipeline dưới 2,5 GB.
- Evidence qua kiểm tra schema. Từ không có trong từ điển hiện "không đo".
- Mỗi câu báo tối đa 5 âm. Trên bộ có nhãn, độ chính xác của các âm báo sai (precision) đạt mức bạn chốt sau
  PA0.
- README có bảng số đo thật (PCC, tốc độ, RAM).

## 6. Quyết định

**Đã duyệt theo đề xuất ngày 26/11/2026:**
- **E1:** wav2vec2 là model chính. Chỉ thêm ZIPA khi xác nhận được giấy phép.
- **E2:** không dùng L2-ARCTIC.
- **E3:** torch chỉ dùng lúc phát triển.
- **E4:** ưu tiên ít báo sai.
- **E5:** bạn ghi bộ câu, giáo viên đánh dấu lỗi.
- **E6:** giữ thứ tự 5-PA rồi mới đến Giai đoạn 4.

Bảng dưới là câu hỏi và đề xuất lúc trình duyệt.


Các câu E1–E5 hỏi ngày 25/11 chưa có trả lời:

| Câu | Nội dung | Đề xuất |
|---|---|---|
| E1 | Chọn wav2vec2 + GOP theo logit làm chính, ZIPA làm ý kiến thứ hai? | wav2vec2 làm chính. ZIPA chỉ thêm khi xác nhận được giấy phép (mục 3); chưa rõ thì làm một model trước |
| E2 | Dùng L2-ARCTIC (NC) chỉ để tự đánh giá nội bộ? | Không dùng, cho chắc về giấy phép; đánh giá bằng speechocean762 và bộ của bạn |
| E3 | torch chỉ dùng lúc phát triển? | Đồng ý |
| E4 | Ưu tiên ít báo sai (chấp nhận bỏ sót)? | Đồng ý (bài học: giám khảo bác 54% số từ máy đánh dấu) |
| E5 | Ai thu bộ 50–100 câu có giáo viên đánh dấu lỗi? | Bạn ghi; giáo viên đánh dấu trên bản in transcript. Không có bộ này thì ngưỡng chỉ dựa vào speechocean762 (giọng Trung Quốc) |

Thêm một câu:
- **E6.** Muốn giữ thứ tự 5-PA → 4, hay làm **Giai đoạn 4 (chấm bằng API)** trước? Chọn 4 trước nếu bạn muốn bấm
  "Chấm" ngay trong app mà không cần Claude Desktop (có phí API, khoảng 0,10–0,15 USD một bài với Sonnet 5.5
  theo ước tính trong SPEC).

## 6b. Kết quả PA0 (26/11/2026)

**Cách đo:**
- **Máy:** Intel Core Ultra 7 255H, RAM 31,4 GB, chỉ dùng CPU, onnxruntime 1.32.
- **Dữ liệu:** 300 câu đọc của người lớn (từ 16 tuổi) trong tập test speechocean762, chọn đều. Có 6.446 âm
  có điểm chuyên gia; 5 % trong số đó là lỗi rõ (điểm dưới 1 trên thang 0–2).
- **Đo thêm tốc độ** trên câu 11 (60 giây) của bạn.
- **Script và số liệu:** `scripts/pa0_measure.py`; số liệu thô ở `dev-cache/pa0/`.

| Model | Kích thước | 60 s xử lý mất | RAM đỉnh (60 s một lần) | GOP tốt nhất: PCC | Độ chính xác khi báo 5 % số âm |
|---|---|---|---|---|---|
| wav2vec2-xlsr-53 fp32 | 1.264 MB | 5,0 s | 3,5 GB | 0,494 (posterior) | 0,44 |
| **wav2vec2-xlsr-53 INT8** | **356 MB** | **3,2 s** | 2,2 GB | **0,486** (posterior) | **0,42** |
| wav2vec2-lv-60 fp32 | 1.264 MB | 4,9 s | 3,5 GB | 0,465 | 0,42 |
| wav2vec2-lv-60 INT8 | 356 MB | 3,4 s | 2,2 GB | 0,470 | 0,42 |
| ZIPA-CR small fp32 | 260 MB | 1,2 s | 1,9 GB | 0,407 (maxlogit) | 0,28 |
| ZIPA-CR small INT8 | 71 MB | 1,0 s | 1,8 GB | 0,398 (maxlogit) | 0,27 |

**Nhận xét:**
- **INT8 gần như không mất gì.** Điểm GOP của bản INT8 tương quan 0,99 với bản fp32, PCC chỉ giảm khoảng 0,01.
  File nhỏ còn khoảng 1/4 và chạy nhanh gấp 1,5 lần.
- **GOP theo xác suất (posterior) tốt hơn MaxLogit** với cả hai model wav2vec2 (0,49 so với 0,45). Kết quả
  này khớp với chỗ đã sửa ở mục 3: con số MaxLogit trước đây đo trên giọng trẻ em. Hai cách "margin" kém hơn
  (0,40).
- **ZIPA làm ý kiến thứ hai không giúp gì.** Ở cùng một tỉ lệ báo, quy tắc "chỉ báo khi wav2vec2 và ZIPA
  cùng cho là lệch" chính xác ngang việc chỉ siết ngưỡng của wav2vec2:
  - báo 1,6 % số âm: 0,56 so với 0,55;
  - báo 4,5 % số âm: 0,44 so với khoảng 0,43.

  Gộp hai model wav2vec2 tăng thêm khoảng 0,02–0,05 nhưng gấp đôi dung lượng và thời gian.
- **Mức tin cậy của các âm được báo:**

  | Báo bao nhiêu % số âm | Đúng là lỗi | Bắt được bao nhiêu % lỗi |
  |---|---|---|
  | 2 % | 55 % | 22 % |
  | 5 % | 42 % | 42 % |
  | 10 % | 33 % | 65 % |

  Đoán ngẫu nhiên chỉ đúng 5 %. Như vậy máy chỉ ra được chỗ đáng nghi, nhưng khoảng một nửa số âm bị báo vẫn
  là âm đúng. Đây là lý do app chỉ ghi "có thể" và báo ít.
- **RAM:** nạp nguyên 60 giây một lần thì RAM đỉnh lên 2,2 GB (lớp attention tốn bộ nhớ theo bình phương độ
  dài). Cắt thành đoạn 15 giây thì còn **1,09 GB**, và 60 giây xử lý mất 2,7 giây.
- **Độ lệch âm vị** (giải mã tự do so với phiên âm chuẩn) khoảng 43–47 % ở cả 6 bản. Lý do: mỗi model có
  quy ước IPA riêng (ví dụ ɐ/ʌ, nguyên âm dài), và người học có lỗi thật. Vì vậy app không dùng con số này
  để chấm, chỉ dùng GOP sau khi căn âm.

**Đề xuất cho các bước sau** (chờ bạn duyệt):
1. Chỉ dùng **wav2vec2-xlsr-53 INT8** (356 MB, tải lần đầu như model Whisper), tính GOP theo posterior.
   **Bỏ ZIPA** vì nó không làm giảm báo sai. Vẫn ghi lại kết quả ở đây để sau này xem lại.
2. Cắt câu trả lời dài thành đoạn tối đa khoảng 15 giây, theo chỗ ngừng do VAD tìm ra.
3. Ngưỡng mặc định ở mức báo khoảng 2–3 % số âm (khoảng 1 âm trên 40), **tối đa 3 âm mỗi câu**. Ngưỡng sẽ
   chỉnh lại khi có bộ câu của người Việt do giáo viên đánh dấu (E5). Bộ đó cần thiết vì speechocean762 là
   giọng người Trung Quốc.

## 6c. Kết quả PA2 (26/11/2026)

**Code mới:**
- `pronunciation/gop.py`: căn âm CTC Viterbi; từ "không đo" thành một ô nhận mọi âm; chọn cách đọc khớp
  nhất cho từ có nhiều cách đọc; GOP theo posterior; ghi âm nghe được thay thế.
- `pronunciation/acoustic.py`: chạy model ONNX, cắt đoạn dài tối đa 15 giây ở chỗ im nhất.
- `phoneset.py`: thêm các biến thể bình thường của tiếng Anh nói liền và ký hiệu gộp của espeak.
  - Biến thể bình thường: /t/ lướt hoặc nuốt (ɾ, ʔ), bật hơi, nguyên âm rút gọn, độ dài nguyên âm, cot–caught,
    /l/ tối.
  - Ký hiệu gộp của espeak: ɑːɹ, ɛɹ, ɪɹ, əl…
  - Cố ý **không** cho /t/ thay /θ/, /d/ thay /ð/, /s/ thay /z/, vì đó là lỗi cần chỉ ra.
- **Ngưỡng hiệu chỉnh:** trên 600 câu tập train của speechocean762 (người lớn), kiểm tra độc lập trên 300
  câu tập test (`scripts/pa2_calibrate.py`, `resources/gop_calibration.json`). Mỗi câu báo tối đa 3 âm.

**Kết quả** (mỗi cách báo khoảng 2,2 % số âm):

| Cách chấm | Đúng là lỗi (test) | Bắt được bao nhiêu lỗi (test) |
|---|---|---|
| GOP, chỉ ký hiệu chuẩn | 52,4 % | 23 % |
| **GOP + biến thể (chọn)** | **56,9 %** | **24 %** |
| So mỗi âm với chính nó (z) + biến thể | 54,8 % (train 64,6 %: khớp quá sát) | 25 % |

**Trên bài thi của bạn** (11 câu, 330 s):
- Chạy hết trong 14 s.
- Báo 32 trên 1.586 âm (2,0 %).
- Hay gặp nhất:
  - /ð/ nghe thành /z/ hoặc /t/ ("the", "that", "these");
  - âm cuối /k/, /ŋ/ nghe thành /t/ ("like", "pointing");
  - và **/r/ sau nguyên âm** (12/32: "start", "our", "more", "where", "harbor").

**P1 (bạn đã duyệt ngày 26/11):** /r/ sau nguyên âm thành không bắt buộc. Đã hiệu chỉnh lại; độ chính xác trên
tập test tăng từ 56,9 % lên 59,1 %, bắt được 25 % số lỗi. Câu hỏi lúc đó: bỏ /r/ sau nguyên âm là giọng Anh–Anh, và ETS chấm phát âm theo mức dễ hiểu, không bắt
một giọng. Đề xuất: coi /r/ sau nguyên âm là **không bắt buộc** (căn âm được phép bỏ qua nó), để không báo
lỗi ở giọng Anh. Cần hiệu chỉnh lại sau khi đổi.

## 6d. Kết quả PA3 (26/11/2026)

**Đã nối vào app:**
- `pronunciation/engine.py`: tìm model, kiểm tra SHA-256 khớp bảng hiệu chỉnh, nạp khi cần, tự giải phóng
  khi rảnh.
- `pipeline/evidence.py`: chạy model sau Whisper; có thêm `pronunciation.phone_level` và giới hạn đo tương
  ứng. Model lỗi hay thiếu không làm hỏng phân tích.
- **Cấu hình:** `[pronunciation] enabled`, `model_dir`. Lệnh `toeic-app models phone --from <file>`.
- **Prompt chấm:** dùng âm bị báo như bằng chứng "có thể", không hạ điểm vì một âm, không suy ra phát âm tốt
  khi không có âm nào bị báo.

**Đo trên bài thi của bạn** (11 câu, 330 s; cả pipeline chạy trên bản sao dữ liệu):

| Mục | Số đo |
|---|---|
| Model âm vị | 15,2 s |
| Tổng cả pipeline | 76,1 s, tức 0,23 lần thời lượng (trước đây 55,5 s) |
| RAM đỉnh | 1.877 MB, dưới 2,5 GB |
| Âm bị báo | 28 trên 1.590 âm. /ð/ 8 lần, /s/ 4, /r/ 3 (trước khi /r/ thành không bắt buộc: 12) |

**P2 (bạn chọn ngày 26/11: "đóng gói lại"):** đóng gói kèm bộ cài từ bản 0.5.0. Câu hỏi lúc đó: phát hành file
model thế nào?
- Không có nguồn tải chính thức cho đúng file INT8 đã hiệu chỉnh. Các bản ONNX trên Hugging Face do người khác
  tải lên, không rõ nguồn, và không phải file đã hiệu chỉnh.
- Đề xuất: **đóng gói kèm bộ cài** giống model Whisper. Bộ cài nặng thêm khoảng 330 MB, thành khoảng 1 GB.
- Cách khác: bạn tải file lên một repo Hugging Face của bạn, app tải về lần đầu. Cách này cần tài khoản của
  bạn và là việc công khai.

## 7. Sau 5-PA: Giai đoạn 4 (khung, theo SPEC 9 và 12)

Nút "Chấm" trong app gọi Messages API:
- mỗi câu một request, tối đa 3 request song song;
- prompt chấm và rubric có `cache_control`;
- kết quả ép theo schema ItemGrade, kiểm tra thêm bằng code;
- retry khi lỗi 429/5xx;
- key lưu bằng keyring;
- log token và chi phí thật;
- chạy lại được các câu lỗi khi mất mạng;
- màn hình nhập điểm thi thật (chuẩn bị cho hiệu chỉnh).

Kế hoạch chi tiết làm sau khi 5-PA xong.

## 8. Nguồn (tra ngày 26/11/2026)

- wav2vec2-xlsr-53-espeak-cv-ft: https://huggingface.co/facebook/wav2vec2-xlsr-53-espeak-cv-ft
- wav2vec2-lv-60-espeak-cv-ft: https://huggingface.co/facebook/wav2vec2-lv-60-espeak-cv-ft
- Logit-based GOP (Interspeech 2025): https://arxiv.org/abs/2506.12067
- Thống kê logit nhiều mặt (ROCLING 2025): https://aclanthology.org/2025.rocling-main.35
- Segmentation-free GOP: https://arxiv.org/abs/2507.16838
- ZIPA (ACL 2025): https://aclanthology.org/2025.acl-long.961 và https://arxiv.org/abs/2505.23170
