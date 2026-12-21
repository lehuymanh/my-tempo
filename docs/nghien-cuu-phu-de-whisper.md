# Nghiên cứu trích xuất phụ đề chính xác cao bằng Whisper offline

Tài liệu kỹ thuật và thực tiễn cho người học lẫn lập trình viên của **Nhịp**, tổng hợp cách tách phụ đề tiếng Anh chính xác, ổn định và riêng tư từ video bằng công cụ **miễn phí, chạy hoàn toàn trên máy (offline)**, **không giấy phép GPL/LGPL/NC** và **không gửi video ra ngoài**.

---

## 1. Mục tiêu và nguyên tắc thiết kế

- **Quyền riêng tư:** video và âm thanh của người học không rời khỏi máy tính; toàn bộ bước tách âm thanh, nhận dạng giọng nói và lọc câu chạy cục bộ trong `engine/`.
- **Giấy phép an toàn:** chỉ dùng thư viện MIT, Apache-2.0, BSD hoặc Unlicense (không GPL/LGPL/NC). Riêng `yt-dlp` cài không kèm extra `[default]` vì extra đó kéo theo `mutagen` (GPL-2.0+).
- **Tối ưu CPU phổ thông:** chạy `faster-whisper 1.2.1` (nền `CTranslate2`) với `device="cpu"`, `compute_type="int8"` trên máy Windows không cần GPU.
- **Tách bạch hai bài toán trong cùng `AsrEngine`:**
  - **Speaking (`AsrEngine.transcribe()`):** cần giữ nguyên ngập ngừng, từ đệm (*um, uh, er*), khoảng nghỉ để chấm độ trôi chảy → giữ nguyên `vad_filter=False`, `condition_on_previous_text=False`, `initial_prompt="Um, uh, er, hmm... I mean, like, you know."`.
  - **Chép chính tả (`AsrEngine.transcribe_dictation()`):** cần câu văn sạch, viết hoa và dấu câu chuẩn, loại nhạc nền/ảo giác, tách câu vừa sức gõ → cấu hình riêng hoàn toàn như mục 4.

---

## 2. Thứ tự ưu tiên nguồn phụ đề

Không phải lúc nào cũng cần chạy Whisper. Thứ tự chất lượng và tốc độ thực tế:

| Ưu tiên | Nguồn phụ đề | Cách lấy trong Nhịp | Chất lượng chữ & dấu câu | Mốc từng từ | Ghi chú |
| --- | --- | --- | --- | --- | --- |
| 1 | **Phụ đề thủ công YouTube** | `yt-dlp` (`skip_download=True`, không cookie) ưu tiên `json3` → `srv3` → `vtt` | Rất cao (người biên tập kiểm duyệt, ít sai tên riêng) | Có ở `json3`/`srv3` (tuỳ track) | Đôi khi rút gọn ý để dễ đọc trên màn hình (cờ `slow`) |
| 2 | **Phụ đề nhúng trong video** | PyAV demux stream phụ đề sang WebVTT (`extract_embedded_vtt`) | Cao nếu tệp gốc có phụ đề chuẩn; cực nhanh, offline | Thường chỉ có mốc cue | Bỏ qua được khi video không chứa stream phụ đề chữ |
| 3 | **Phụ đề tự động YouTube** | `yt-dlp` (`skip_download=True`, không cookie) lấy `automatic_captions` | Trung bình–khá; hay thiếu dấu câu, dạng cue "cuộn" | Có ở `json3`/`srv3` | `TA.subtitles` khử trùng lặp cuộn và tách theo khoảng nghỉ |
| 4 | **Whisper offline (`faster-whisper`)** | Giải mã 16 kHz mono → tiền xử lý → `transcribe_dictation` → lọc ảo giác & tách câu | Tốt (có dấu câu, viết hoa, chịu được giọng đa dạng) | Có (`word_timestamps=True`, kèm `probability`) | Dùng được cho mọi video/âm thanh trên máy, không cần mạng sau khi đã có model |

Nguyên tắc của `POST /api/dictation/extract-subtitles` là thử **phụ đề nhúng (PyAV)** trước (`mode=auto`), không có mới rơi về **Whisper offline**.

---

## 3. Tiền xử lý âm thanh (`preprocess_dictation_audio`)

Âm thanh lấy từ video thực tế (YouTube, bài giảng, phim ngắn, quay màn hình) thường có tiếng ù trầm, độ lớn chênh lệch mạnh hoặc nhiễu DC. Tiền xử lý giúp Silero VAD và Whisper ổn định hơn mà không cần thêm dependency mới:

1. **Tách âm thanh 16 kHz mono float32** bằng PyAV (`av.AudioResampler(format="flt", layout="mono", rate=16000)`). Đây là tần số lấy mẫu gốc của Whisper.
2. **Khử DC offset:** trừ giá trị trung bình toàn đoạn (`x = x - np.mean(x)`) để sóng cân quanh 0, tránh làm lệch bước lọc và ước lượng RMS.
3. **Lọc thông cao Butterworth 80 Hz:** dùng `scipy.signal.butter(..., btype="highpass", output="sos")` kết hợp `scipy.signal.sosfiltfilt` (lọc hai chiều không lệch pha). Ngưỡng 80 Hz loại tiếng ù nguồn điện 50/60 Hz, tiếng gió, va chạm bàn/mic mà giữ trọn năng lượng giọng nói người lớn (tần số cơ bản thường từ ~85–255 Hz trở lên).
4. **Chuẩn hoá RMS về `-20 dBFS` (trần tăng `+24 dB`):** đưa video nói nhỏ lẫn video nói to về cùng dải động dễ nhận dạng. Giới hạn tăng tối đa `+24 dB` để không khuếch đại tiếng xì nền ở đoạn rất nhỏ hoặc im lặng thành tín hiệu giả.
5. **Limiter `<= 0.95`:** chặn biên độ đỉnh vượt quá `0.95` chống cắt ngọn (clipping), trả mảng `np.float32`, đảm bảo không sinh `NaN`/`Inf` và xử lý an toàn với mảng rỗng/rất ngắn/im lặng hoàn toàn.

---

## 4. Cấu hình `faster-whisper 1.2.1` cho Chép chính tả

### 4.1. So sánh với cấu hình Speaking

| Tham số | Speaking (`transcribe`) | Chép chính tả (`transcribe_dictation`) | Lý do khác biệt |
| --- | --- | --- | --- |
| `language` | `"en"` | `"en"` | Bài chép chính tả là tiếng Anh, không tốn thời gian đoán ngôn ngữ |
| `vad_filter` | `False` | `True` (Silero VAD) | Cắt khoảng lặng dài và nhạc nền để giảm mạnh ảo giác Whisper và tăng tốc CPU |
| `condition_on_previous_text` | `False` | `True` | Giữ mạch ngữ cảnh, tên riêng, thì động từ và dấu câu nhất quán xuyên suốt bài |
| `initial_prompt` | `"Um, uh, er, hmm..."` | `DICTATION_INITIAL_PROMPT` (câu tiếng Anh sạch có dấu câu) | Dẫn dắt mô hình xuất văn bản sạch, viết hoa đúng và có dấu `.`, `,`, `?`, không tự chèn từ đệm giả |
| `word_timestamps` | `True` | `True` | Bắt buộc để tách câu theo khoảng nghỉ và lưu mốc/xác suất từng từ |
| `hallucination_silence_threshold` | mặc định (`None`) | Có bật (giá trị dương theo preset) | Bỏ qua đoạn giải mã nghi ảo giác sau khoảng lặng dài |
| `compression_ratio_threshold` | mặc định (`2.4`) | Có kiểm soát | Nhận diện và thử lại đoạn bị lặp vô nghĩa (tỉ lệ nén văn bản cao bất thường) |
| `log_prob_threshold` | mặc định (`-1.0`) | Có kiểm soát | Hạ điểm / kích hoạt fallback khi xác suất log trung bình quá thấp |
| `no_speech_threshold` | mặc định (`0.6`) | Có kiểm soát | Kết hợp với VAD để bỏ đoạn không có lời nói thật |
| `temperature` | mặc định (`0.0` → fallback tuple) | Tuple fallback (vd. `(0.0, 0.2, 0.4)`) | Giữ giải mã tất định ở `0.0` trước; chỉ tăng nhiệt độ khi đoạn đó trượt ngưỡng nén hoặc xác suất |

> **Lưu ý về cấu trúc trả về:** mỗi phần tử trong `result.segments` của `transcribe_dictation` giữ thêm khoá `"text"` bên cạnh `start`, `end`, `avg_logprob`, `no_speech_prob`, `compression_ratio` để bước lọc ảo giác và tách câu làm việc trực tiếp.

### 4.2. Ba mức chất lượng (preset)

Người học chọn ngay ở bước 2 trang `#/dictation/new` (`data-sub-quality`), gửi kèm `FormData` trường `quality`:

| Preset | Mục đích sử dụng | Đánh đổi tốc độ / độ chính xác | `beam_size` |
| --- | --- | --- | --- |
| `fast` | Thử nhanh video dài hoặc máy yếu | Nhanh nhất trên CPU, độ chính xác câu khó/giọng lạ thấp hơn một chút | Thấp nhất (`fast` ≤ `standard`) |
| `standard` (mặc định) | Đa số video luyện nghe hằng ngày | Cân bằng tốt giữa thời gian chờ và độ sạch phụ đề | Trung bình |
| `accurate` | Bài quan trọng, tốc độ nói nhanh, giọng pha tạp | Chậm hơn rõ rệt trên CPU nhưng bám từ và dấu câu chắc nhất | Cao nhất (`accurate` ≥ `standard`) |

Giá trị `quality` không thuộc `{"fast", "standard", "accurate"}` bị từ chối với `ValueError` (API trả HTTP `400`).

---

## 5. Lọc ảo giác (hallucination)

Whisper được huấn luyện trên nhiều dữ liệu phụ đề web nên dễ tự bịa câu ở đoạn im lặng, nhạc nền hoặc cuối video. Các quy tắc lọc chính trong `split_whisper_sentences`:

1. **Chuỗi rác quen thuộc cuối video / đoạn không lời:** loại bỏ các câu kiểu `"Thanks for watching"`, `"Subscribe"`, `"Please like and subscribe"`, `"Thank you for watching this video"`… khi `no_speech_prob` cao hoặc độ tin cậy thấp. (Không tự xoá cứng mọi câu có chữ `"thank you"` nếu người nói thực sự đang nói rõ ràng.)
2. **Đoạn lặp vô nghĩa:** loại segment hoặc câu có hiện tượng lặp lại cùng một cụm/câu nhiều lần liên tiếp do vòng lặp giải mã tự hồi quy (khi `condition_on_previous_text=True`).
3. **Bằng chứng xác suất theo segment & từ:** kết hợp `no_speech_prob`, `avg_logprob`, `compression_ratio` và xác suất từng từ (`probability` / `p`) để quyết định bỏ câu rác hay giữ kèm cờ `lowconf` cho người học kiểm tra lại.

---

## 6. Tách câu tối ưu cho bài Chép chính tả (`split_whisper_sentences`)

Một câu dài 40 từ khiến người học gõ mệt và khó nhớ lại toàn bộ, còn một cue ngắn 2 từ lại cắt vụn ngữ cảnh. Thuật toán tách câu dựa trên mốc từng từ với ba tiêu chí:

- **Dấu kết câu:** ngắt câu ngay sau từ kết thúc bằng `.`, `?` hoặc `!`.
- **Khoảng nghỉ (`pause_s=0.7` giây):** ngắt khi khoảng lặng giữa `end` của từ trước và `start` của từ sau `>= 0.7 s`, giúp xử lý cả đoạn Whisper quên dấu chấm.
- **Trần độ dài (`max_words=22` từ):** khi câu chưa có dấu kết câu nhưng vượt 22 từ, ưu tiên tách ở ranh giới tự nhiên (dấu phẩy/khoảng nghỉ nhẹ) hoặc đúng ngưỡng trần để giữ mỗi câu vừa sức chép.
- **Giữ nguyên metadata từ:** từng từ đầu ra bảo toàn `start`, `end` và `probability` để giao diện hiển thị câu nghi ngờ, chỉnh mốc từng câu và hỗ trợ chấm bài/gắn cờ `lowconf`.

---

## 7. Đánh đổi mô hình Whisper trên CPU `int8` (Windows phổ thông)

| Mô hình | Ngôn ngữ | Dung lượng xấp xỉ | Tốc độ CPU `int8` | Chất lượng cho Chép chính tả TOEIC | Vai trò trong Nhịp |
| --- | --- | --- | --- | --- | --- |
| `base` / `base.en` | Đa / Anh | Nhỏ (~75–150 MB tải) | Rất nhanh | Hay nhầm từ gần âm, tên riêng và đuôi `-s`/`-ed` | Chỉ dự phòng cho máy rất yếu |
| `small` | Đa ngôn ngữ | Trung bình (~460–500 MB) | Vừa phải | Tốt; giữ được khả năng phân biệt tiếng Việt/Anh cho Speaking | **Mặc định hiện tại của dự án** |
| `small.en` | Chỉ tiếng Anh | Tương đương `small` | Tương đương / hơi nhanh hơn `small` | Thường chuẩn hơn một chút ở giọng Mỹ/Anh chuẩn và cụm thương mại | Lựa chọn thay thế nhẹ nếu chỉ dùng tiếng Anh |
| `medium.en` | Chỉ tiếng Anh | Lớn (~1,5 GB) | Chậm hơn rõ rệt | Cao hơn đáng kể với người nói nhanh, nối âm dày, nhiễu nền nhẹ | Hướng nâng cấp tuỳ chọn cho máy RAM ≥ 16 GB |
| `large-v3-turbo` | Đa ngôn ngữ | Rất lớn | Chậm trên CPU thuần (phù hợp máy có nhiều nhân mạnh / RAM dư) | Rất cao, ít ảo giác hơn đời cũ | Hướng nâng cấp tuỳ chọn khi phần cứng cho phép |

> **Lưu ý:** các mô tả tốc độ/dung lượng ở trên mang tính định hướng trên CPU `int8` Windows phổ thông (không có GPU rời), phụ thuộc số nhân CPU, xung nhịp và mật độ lời nói trong video. Trước khi đổi mô hình mặc định, nên đo WER thực tế bằng `jiwer` (đã có trong nhóm `dev` của `engine/pyproject.toml`) trên tập clip đại diện giọng Mỹ, Anh, Úc và Canada.

---

## 8. Giới hạn hiện tại & hướng nâng cấp tiếp theo

### Giới hạn hiện tại

- **Mốc từng từ từ cross-attention của Whisper** đủ tốt cho chép chính tả từng câu, nhưng ở video nói cực nhanh hoặc có tiếng cười/nhạc nền có thể lệch nhẹ ~0,1–0,3 s so với biên âm vị thật (người học vẫn chỉnh nhanh bằng **Đánh dấu câu** hoặc nhích ±0,2 s).
- **Nhạc nền lớn / nhiều người nói đè nhau:** Silero VAD lọc tốt khoảng lặng nhưng không tách riêng giọng nói khi nhạc nền và giọng nói trùng thời điểm.
- **Thuật ngữ chuyên ngành & tên riêng:** một số tên công ty, địa danh lạ trong đề TOEIC vẫn có thể bị viết sai chính tả nếu chỉ dựa vào `initial_prompt` chung.

### Hướng nâng cấp khả thi (giữ nguyên nguyên tắc offline, 0 GPL/LGPL/NC)

1. **Căn gióng từ chính xác hơn (forced alignment):** kết hợp mô hình CTC âm vị như Wav2Vec2 (Apache-2.0) hoặc pipeline kiểu WhisperX (BSD-2-Clause, **kiểm kỹ dependency phụ trước khi cài** để tránh kéo GPL/LGPL hoặc gói nặng không cần thiết).
2. **Tách giọng khỏi nhạc nền (tuỳ chọn):** nghiên cứu mô hình nhẹ chạy ONNX CPU (giấy phép MIT/Apache-2.0) chỉ kích hoạt khi tỉ lệ SNR thấp.
3. **Từ điển thuật ngữ TOEIC trong `initial_prompt` / `hotwords`:** tận dụng tham số `hotwords` của `faster-whisper` (hoặc ghép danh sách thuật ngữ ngắn vào `initial_prompt`) lấy từ từ vựng của buổi học/người học để tăng tỉ lệ viết đúng danh từ riêng và cụm văn phòng TOEIC.
4. **Đánh giá định lượng định kỳ:** xây tập mẫu nhỏ (không đưa video có bản quyền vào git) để so sánh WER giữa `small`, `small.en`, `fast`/`standard`/`accurate` trước mỗi lần nâng cấp.

---

## 9. Tham chiếu kỹ thuật & giấy phép

- `engine/src/toeic_grader/pipeline/asr.py` — wrapper `faster-whisper 1.2.1` (MIT), `AsrEngine.transcribe` & `AsrEngine.transcribe_dictation`.
- `engine/src/toeic_grader/exams/subtitles.py` — `fetch_youtube_subtitles`, `extract_embedded_vtt`, `preprocess_dictation_audio`, `split_whisper_sentences`, `transcribe_video_to_whisper_json`.
- `engine/src/toeic_grader/exams/video_tools.py` — giải mã âm thanh 16 kHz mono float32 qua PyAV (BSD-3-Clause; kiểm `LICENSES.md` cho bản FFmpeg đi kèm wheel).
- `docs/agent/chep-chinh-ta.md` — quy trình chép chính tả cho agent và mô tả luồng trong ứng dụng.
- Thành phần cốt lõi khác: `CTranslate2` (MIT), `Silero VAD` (MIT), `SciPy` (BSD-3-Clause), `NumPy` (BSD-3-Clause), `yt-dlp` (Unlicense, cài không kèm extra GPL).
