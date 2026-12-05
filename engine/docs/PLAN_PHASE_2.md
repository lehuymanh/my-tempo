# Kế hoạch Giai đoạn 2: pipeline bằng chứng

Mục tiêu (SPEC mục 7 và 13): biến mỗi file `q<n>.wav` thành `evidence/q<n>.json` gồm chất lượng tín hiệu,
mốc thời gian, transcript, chỉ số trôi chảy, ngữ điệu, phát âm và đối chiếu nội dung. Mọi việc chạy trên CPU,
không gọi Claude, không gửi âm thanh đi đâu.

Đạt khi:
1. Evidence JSON qua kiểm tra schema (`evidence.schema.json`) cho cả 11 câu.
2. Có số đo thời gian xử lý thật cho 330 giây audio trên máy bạn, ghi vào README: CPU, RAM, model, thời gian
   từng bước.
3. Pipeline không dùng GPU.
4. RAM đỉnh dưới 2,5 GB.

Giai đoạn này **không** chấm điểm, không có MCP, không gọi Claude. Session đi từ `recorded` sang `analyzed`.

Dữ liệu thật để đo: bài `20261124-113420-54e548` bạn vừa làm (11 file, đúng 330 s). File ghi âm không bao giờ
được commit (`*.wav` đã nằm trong `.gitignore`).

## 1. Luồng xử lý

1. Upload xong một câu thì câu đó vào hàng đợi phân tích (mặc định, SPEC mục 4). Tùy chọn
   `[pipeline] run = "after_submit"` để chỉ chạy sau khi nộp bài (máy yếu hoặc quạt ồn khi đang thi).
2. Một luồng nền duy nhất xử lý lần lượt từng câu, để RAM không nhân đôi. Model ASR được nạp một lần khi cần và
   giải phóng sau `[pipeline] unload_after_idle_s` (mặc định 300 s).
3. Mỗi câu chạy 7 bước ở mục 2, ghi `sessions/<id>/evidence/q<n>.json`, cập nhật bảng `items`.
4. Đủ 11 câu `analyzed` thì session chuyển `analyzed`. Câu lỗi được đánh dấu `failed` kèm lý do, chạy lại được.
5. Lệnh `uv run toeic-app analyze <mã bài>` chạy lại toàn bộ (hoặc `--q 3`) và in thời gian từng bước.
6. Lần chạy đầu, model được tải từ Hugging Face về `<thư mục dữ liệu>/models`. Lệnh
   `uv run toeic-app models download` tải trước. Việc tải model không gửi dữ liệu nào của bạn đi.

## 2. Các bước (theo SPEC mục 7)

Mọi ngưỡng là tham số trong `config.toml`; báo cáo ghi rõ đó là **ngưỡng tạm, chưa hiệu chỉnh**. Thời gian
trong evidence tính bằng giây, gốc 0 là lúc cửa sổ trả lời mở (ngay sau tiếng bíp).

### 2.0 Đọc audio và tiếng bíp lọt vào

- Đọc WAV 16 kHz mono 16-bit bằng thư viện chuẩn `wave`, chuyển sang `numpy.float32`.
- Phát hiện **đuôi tiếng bíp** ở 0,5 s đầu (năng lượng tập trung ở 1 kHz, thuật toán Goertzel). Nếu có, ghi
  `audio.beep_tail_s` và loại đoạn đó khỏi VAD, ASR và F0. Đây là lỗi tìm thấy khi nghiệm thu: bài
  `20261124-113420-54e548` có 0,2–0,35 s tiếng bíp ở đầu cả 11 file (xem mục 7).
- Luồng dùng cho phát âm và F0 **không** qua khử nhiễu AI. Chỉ áp lọc thông cao 80 Hz (Butterworth bậc 2).

### 2.1 Chất lượng tín hiệu (Stage 0)

| Chỉ số | Đơn vị | Cách tính |
|---|---|---|
| `duration_s` | s | số mẫu / 16000 |
| `rms_dbfs` | dBFS | RMS cả file |
| `speech_level_dbfs` | dBFS | RMS của các khung VAD có tiếng |
| `noise_floor_dbfs` | dBFS | RMS của các khung VAD lặng |
| `snr_est_db` | dB | `speech_level − noise_floor` (năng lượng đoạn có tiếng so với đoạn lặng) |
| `clipping_ratio` | tỉ lệ | số mẫu có \|x\| ≥ 0,999 FS / tổng số mẫu |
| `speech_ratio` | tỉ lệ | thời gian có tiếng (VAD) / thời lượng |

Cờ: `too_quiet` (`speech_level_dbfs < [signal] too_quiet_dbfs`, mặc định −45), `clipping`
(`clipping_ratio > 0,001`), `noisy` (`snr_est_db < 15`), `no_speech` (tổng thời gian có tiếng < 1,0 s).
Câu có `no_speech` bỏ qua ASR, để tránh Whisper "bịa" chữ trên im lặng.

### 2.2 VAD và mốc thời gian

- `webrtcvad` (bản `webrtcvad-wheels`), khung 30 ms, độ "gắt" `[vad] aggressiveness = 2`, làm mượt: đoạn tiếng
  ngắn hơn 120 ms bị bỏ, khoảng lặng ngắn hơn 150 ms bị lấp.
- `response_latency_s`: từ lúc mở cửa sổ (đã trừ đuôi bíp) đến lúc bắt đầu nói.
- `used_ratio`: thời điểm dứt lời / `resp_s`.
- `silences`: danh sách `{start, end, dur}` từ lúc bắt đầu đến lúc dứt lời.
- **Nói quá giờ:** chạy cùng VAD trên `q<n>_tail.wav` để tính lại `overrun_s`, thay cho ước lượng theo năng
  lượng của Giai đoạn 1. Phần ghi thêm **không bao giờ** được chép lời hay chấm; evidence chỉ có cờ `overrun`
  và số giây.

### 2.3 ASR (faster-whisper)

- `WhisperModel(model, device="cpu", compute_type="int8", cpu_threads=[asr] cpu_threads,
  download_root=<data>/models)`. `device` cố định `"cpu"`; config từ chối giá trị khác (tiêu chí 3).
- `transcribe(audio_numpy_16k, language="en", word_timestamps=True, vad_filter=False, beam_size=5,
  condition_on_previous_text=False, initial_prompt="Um, uh, er, hmm... I mean, like, you know.")`.
  - `vad_filter=False` vì đã có webrtcvad. Bật nó sẽ dùng Silero VAD, mà SPEC 14.1 yêu cầu hỏi trước.
  - `condition_on_previous_text=False` giảm lỗi lặp chữ trên đoạn ngắn.
  - `initial_prompt` gợi ý giữ từ đệm. Evidence ghi rõ số từ đệm chỉ là **cận dưới**, vì Whisper bỏ sót nhiều.
- Kết quả lưu: `text`, từng từ `{w, start, end, p}` (`p` = `probability`), từng đoạn `{start, end,
  avg_logprob, no_speech_prob, compression_ratio}`, `mean_word_probability`, `low_confidence_words`
  (`p < [asr] low_conf_p`, mặc định 0,5).
- **Ngôn ngữ** (để gắn cờ khi bạn nói tiếng Việt):
  - Nếu chọn `small` (đa ngôn ngữ): gọi `detect_language(audio)` trước, lưu `language`,
    `language_probability`, rồi mới chép lời với `language="en"`.
  - Nếu chọn `small.en`: model này không nhận diện được ngôn ngữ. Phải chạy thêm `base` đa ngôn ngữ trên 10 s
    đầu (SPEC 7.3), tốn thêm khoảng 150 MB RAM và vài giây; hoặc chỉ gắn cờ khi phần lớn từ có `p` thấp.
  - Cờ `non_english_suspected` khi `language ≠ "en"` với xác suất ≥ 0,5, hoặc hơn 60% số từ có `p < 0,3`.

### 2.4 Độ trôi chảy

Tính từ mốc thời gian từng từ, đối chiếu với khoảng lặng của VAD. Từ đệm (`um, uh, er, ah, erm, hmm, mm`) không
tính là từ khi đo tốc độ.

| Chỉ số | Cách tính |
|---|---|
| `speech_rate_wpm` | số từ / (lúc dứt lời − lúc bắt đầu nói) × 60 |
| `articulation_rate_sps` | số âm tiết / thời gian phát âm thực (khoảng nói trừ các quãng ngừng ≥ 0,25 s) |
| `mean_length_of_run_words` | số từ trung bình giữa các lần ngừng ≥ `[fluency] run_pause_s` (0,25 s) |
| `pause_count`, `long_pause_count` | số lần ngừng ≥ 0,25 s; ≥ `long_pause_s` (1,0 s) |
| `pause_ratio` | tổng thời gian ngừng / khoảng nói |
| `mid_clause_pauses` | lần ngừng mà từ trước không có dấu câu, và từ sau không mở đầu mệnh đề (and, but, because, so, which, that, when, if…) |
| `filled_pause_count_lower_bound` | số từ đệm ASR giữ lại |
| `repetitions` | cụm 1–3 từ lặp liền nhau ("I I", "the the", "I think I think") |
| `self_corrections` | mẫu tự sửa: từ bị cắt, "I mean", "sorry", lặp đầu câu rồi đổi từ (cận dưới) |

Đếm âm tiết: xem câu hỏi (d) ở mục 9. `measurement_limits` ghi: dấu câu do ASR đoán, nên `mid_clause_pauses`
chỉ là ước lượng; ngưỡng chưa hiệu chỉnh.

### 2.5 Ngữ điệu

- F0 bằng `librosa.pyin(y, fmin=[intonation] fmin_hz (65), fmax=fmax_hz (400), sr=16000,
  frame_length=1024, hop_length=160)`, tức bước 10 ms, chỉ trên đoạn VAD có tiếng.
- Đổi sang semitone so với trung vị F0 của chính bạn: `st = 12·log2(f0 / median)`.
- Chia câu theo dấu câu của ASR và quãng ngừng ≥ 1,0 s. Mỗi câu ghi:
  - `final_slope_st_per_s`: độ dốc hồi quy tuyến tính trên 300 ms cuối, kèm nhãn `rising`, `falling` hoặc `level`.
  - `range_st_p10_p90`: dải cao độ p10–p90.
- Cờ `possible_monotone` khi dải cao độ toàn câu trả lời < `[intonation] monotone_range_st` (mặc định 3,0).
- **Câu 1–2:**
  - Chỗ ngắt thực tế (ngừng ≥ 0,15 s sau một từ khớp với đề) so với `annotations.phrase_breaks` và dấu câu
    của đề: precision và recall.
  - Ngữ điệu danh sách ba mục (`list_items`): hai mục đầu lên giọng, mục cuối xuống giọng.
  - Ngữ điệu câu hỏi nếu đề có `question_sentences`.
- `measurement_limits`: chỉ báo thô, chưa kiểm chứng với điểm giám khảo; trọng âm từ không đo được tin cậy;
  pyin có thể nhầm quãng tám.
- Rủi ro tốc độ: pyin khá chậm. Sẽ đo trên 330 s; nếu quá chậm thì tăng `resolution` (0,1 → 0,2 semitone)
  và chỉ chạy trên đoạn có tiếng.

### 2.6 Phát âm

- **Câu 1–2:** căn transcript với `reference_text`. Hai bên được chuẩn hóa (chữ thường, bỏ dấu câu, số thành
  chữ), rồi căn theo khoảng cách Levenshtein ở mức từ. Code tự viết, không thêm thư viện.
  - Mỗi từ của đề có trạng thái `correct`, `substituted` (kèm từ nghe được) hoặc `deleted`, cùng mốc thời
    gian; các từ thừa được ghi là `inserted`.
  - `match_rate` = số từ đúng / số từ của đề. Đây là chỉ báo gián tiếp cho mức dễ hiểu.
  - Kèm danh sách từ ASR nghe kém tin cậy.
- **Câu 3–11:** chỉ có `mean_word_probability` và danh sách từ nghe kém tin cậy. Không có lỗi âm vị nào.
- **Gợi ý lỗi hay gặp của người Việt** (rụng âm cuối, -s/-ed, /θ/ /ð/, /ʃ/, cụm phụ âm, /iː/–/ɪ/): chỉ ghi khi
  có cặp từ cụ thể làm bằng chứng. Ví dụ đề có "books" mà nghe thành "book" → `missing_plural_s`, kèm từ và
  mốc thời gian, luôn ghi là "có thể" vì có thể do ASR nghe nhầm.
- Azure Pronunciation Assessment để dành Giai đoạn 5.

### 2.7 Đối chiếu nội dung

- **Câu 8–10:** so `expected_facts` với transcript.
  - Chuẩn hóa số, giờ, tên: "9:30" ≈ "nine thirty", "3 p.m." ≈ "three pm", "3:00" ≈ "three o'clock". Bộ chuẩn
    hóa tự viết, không dùng `num2words` (LGPL).
  - Mỗi fact được ghi là `found`, `missing` hoặc `possibly_wrong`. Ví dụ đề hỏi giờ mà bạn nói một giờ khác
    thì kèm giá trị nghe được.
  - Câu có `false_premise: true`: evidence ghi rõ đề có tiền đề sai, và liệt kê các tín hiệu đính chính trong
    câu trả lời ("actually", "I'm afraid", "it's not"…). Claude là người quyết định cuối.
- **Câu 3–4:** không đếm từ khóa. Evidence chỉ trỏ tới ảnh và `scene_notes`; Giai đoạn 3–4 gửi ảnh cho Claude.
- **Câu 5–7, 11:** chỉ có transcript và đề, không có luật cứng.
- **Chế độ video:** nếu không có text đề, evidence ghi `content_evidence: "weak"` và `measurement_limits`
  ghi rõ lý do (SPEC 6.2).

## 3. Định dạng `evidence/q<n>.json`

```json
{
  "schema_version": "1.0",
  "session_id": "…", "q": 8, "task": "respond_info", "mode": "pack",
  "audio": {"file": "audio/q8.wav", "sha256": "…", "duration_s": 15.0, "beep_tail_s": 0.25},
  "tools": {"toeic_grader": "0.3.0", "faster_whisper": "1.2.1", "ctranslate2": "4.9.1",
            "asr_model": "small", "compute_type": "int8", "device": "cpu",
            "librosa": "1.0.1", "webrtcvad": "2.0.14.post1"},
  "config": {"run_pause_s": 0.25, "long_pause_s": 1.0, "…": "…"},
  "signal": {"rms_dbfs": -45.2, "snr_est_db": 18.6, "…": "…"},
  "flags": ["overrun"],
  "timing": {"response_latency_s": 1.4, "used_ratio": 0.97, "silences": [], "overrun_s": 0.8},
  "asr": {"language": "en", "language_probability": 0.97, "text": "…", "words": [], "segments": [],
          "mean_word_probability": 0.83, "low_confidence_words": []},
  "fluency": {}, "intonation": {}, "pronunciation": {}, "content": {},
  "metric_definitions": {"speech_rate_wpm": {"unit": "words/min", "method": "…"}},
  "measurement_limits": ["Filled-pause count is a lower bound: Whisper drops many fillers.", "…"],
  "status": "ok", "errors": []
}
```

- Đơn vị và cách tính của mỗi chỉ số nằm trong `metric_definitions` (dùng chung, đỡ lặp), phiên bản công cụ
  nằm trong `tools`. Có test bảo đảm mọi chỉ số dạng số đều có định nghĩa (SPEC 7).
- `measurement_limits` viết bằng tiếng Anh, vì đây là đầu vào cho prompt chấm (cũng tiếng Anh, SPEC mục 10),
  không phải chữ hiển thị cho người học.
- Mục tiêu kích thước: câu 11 (60 s) dưới khoảng 6.000 token, để Giai đoạn 3 còn chỗ cho đề và ảnh (giới hạn
  khoảng 8.000 token, SPEC mục 8).

## 4. File sẽ tạo hoặc sửa

```
src/toeic_grader/
  pipeline/
    __init__.py
    audio_io.py        # đọc WAV → numpy, lọc thông cao 80 Hz, phát hiện đuôi bíp
    signal.py          # Stage 0
    vad.py             # webrtcvad, làm mượt, khoảng lặng, latency, overrun trên file tail
    asr.py             # tải/nạp/giải phóng model, detect_language, transcribe
    text.py            # chuẩn hóa chữ, số, giờ; danh sách từ đệm; tách câu
    syllables.py       # đếm âm tiết (theo câu trả lời (d))
    fluency.py
    intonation.py
    align.py           # căn từ Levenshtein (dùng cho câu 1–2 và cho đo WER)
    pronunciation.py
    content.py
    evidence.py        # ghép kết quả, metric_definitions, kiểm tra schema, ghi JSON
    runner.py          # hàng đợi nền, cập nhật DB, trạng thái session
  schemas/evidence.schema.json
  db/migrations/0003_analysis.sql     # items: analyzed_at, analysis_error, pipeline_version; sessions: analyzed_at
  config.py            # thêm [asr] cpu_threads, low_conf_p; [vad]; [signal]; [intonation]; [pipeline]
  cli/app.py           # analyze, models download, asr-eval
  web/api.py           # POST /api/sessions/{id}/analyze, GET /api/sessions/{id}/analysis
  web/static/review.html, js/review.js   # trạng thái phân tích từng câu, transcript, vài chỉ số chính
scripts/
  bench_pipeline.py    # đo thời gian từng bước và RAM đỉnh trên một session
tests/
  audio_synth.py       # tạo tín hiệu thử bằng numpy
  test_audio_io.py, test_signal.py, test_vad.py, test_text.py, test_syllables.py,
  test_fluency.py, test_intonation.py, test_align.py, test_pronunciation.py,
  test_content.py, test_evidence_schema.py, test_runner.py, test_asr_integration.py (slow)
config.example.toml, README.md, CHANGELOG.md, LICENSES.md (thêm thư viện và model weights)
```

Phiên bản app lên 0.3.0. Phần giao diện ở `review.html` chỉ thêm trạng thái và transcript; báo cáo đầy đủ
thuộc Giai đoạn 4.

## 5. Thư viện mới (kiểm tra trên PyPI và tài liệu chính thức ngày 24/11/2026)

**Lúc chạy:**

| Gói | Phiên bản | Giấy phép | Dùng cho |
|---|---|---|---|
| faster-whisper | 1.2.1 | MIT | ASR |
| ↳ ctranslate2 | 4.9.1 | MIT | chạy model Whisper INT8 trên CPU |
| ↳ tokenizers | 0.23.3 | Apache-2.0 | |
| ↳ huggingface-hub | 2.4.0 | Apache-2.0 | tải model (kéo theo hf-xet Apache-2.0, fsspec BSD-3, filelock MIT, pyyaml MIT) |
| ↳ onnxruntime | 1.32.0 | MIT | chỉ dùng khi bật `vad_filter`; app không bật |
| ↳ tqdm | 4.70.1 | MPL-2.0 AND MIT | thanh tiến trình |
| ↳ av (PyAV) | 19.0.2 | BSD-3-Clause, **kèm FFmpeg** | faster-whisper luôn import; xem mục 6 |
| librosa | 1.0.1 | ISC | `pyin` |
| ↳ numpy | 2.5.5 | BSD-3 và tương thích | |
| ↳ scipy | 1.18.1 | BSD-3 | (cũng dùng cho lọc thông cao) |
| ↳ numba / llvmlite | 0.68.1 / 0.50.0 | BSD-2; llvmlite thêm Apache-2.0 WITH LLVM-exception | |
| ↳ scikit-learn | 1.9.1 | BSD-3 | |
| ↳ joblib, decorator, pooch, lazy_loader, msgpack | | BSD / Apache-2.0 | |
| ↳ soundfile | 0.14.0 | BSD-3, **wheel kèm libsndfile (LGPL)** | xem mục 6 |
| ↳ soxr | 1.1.0 | **LGPL-2.1-or-later** | xem mục 6 |
| webrtcvad-wheels | 2.0.14.post1 | MIT | VAD (`import webrtcvad`) |

**Chỉ khi phát triển:** `jiwer` 4.0.0 (Apache-2.0) và `rapidfuzz` 3.14.6 (MIT) để đo WER; `psutil` 7.2.2
(BSD-3) để đo RAM đỉnh.

**Model weights:** `Systran/faster-whisper-small`, `-small.en`, `-base` trên Hugging Face đều ghi
"License: mit". Đây là bản chuyển đổi từ Whisper của OpenAI, mà README của OpenAI ghi rõ cả code lẫn weights
theo MIT. Theo số tham số, model small nặng khoảng 480 MB (số thật sẽ ghi sau khi tải).

**API đã kiểm tra** (đọc mã nguồn chính thức, nhánh master):
- `faster_whisper.WhisperModel(model_size_or_path, device="auto", compute_type="default", cpu_threads=0,
  num_workers=1, download_root=None, local_files_only=False, …)`.
- `transcribe(audio, language=None, …, beam_size=5, condition_on_previous_text=True, initial_prompt=None,
  word_timestamps=False, vad_filter=False, hotwords=None, language_detection_segments=1, …)` trả về
  `(segments, info)`.
  - `audio` nhận mảng `numpy` float32 16 kHz và dùng nguyên, không resample.
  - `info` có `language`, `language_probability`, `duration`, `all_language_probs`.
  - `Word(start, end, word, probability)`; `Segment(…, avg_logprob, compression_ratio, no_speech_prob,
    words)`.
  - `detect_language(audio)` trả về `(language, probability, all_probs)`.
  - Tên model `small`, `small.en`, `base` ứng với các repo `Systran/faster-whisper-*`.
- `librosa.pyin(y, *, fmin, fmax, sr=22050, frame_length=2048, hop_length=None, …, resolution=0.1, …)` trả về
  `(f0, voiced_flag, voiced_prob)`; `fmin`/`fmax` bắt buộc và chỉ truyền theo tên. Bản 1.0 đã bỏ tham số
  `win_length`.
- `webrtcvad.Vad(mode)` với mode 0–3; `is_speech(buf, sample_rate)` nhận PCM 16-bit mono 8/16/32/48 kHz,
  khung 10/20/30 ms.

Vì sao không dùng gói `webrtcvad` gốc: bản cuối 2.0.10 (2017) chỉ có mã nguồn, cài trên Windows cần trình biên
dịch C. `webrtcvad-wheels` là bản fork cùng giấy phép MIT, có sẵn bản cài cho Python 3.12 Windows.

Không dùng: Praat/parselmouth (GPL), gói `cmudict` trên PyPI (GPL-3.0), `num2words` (LGPL), Silero VAD (chờ
quyết định 14.1), gói `silero-vad` (cần PyTorch, quá nặng).

## 6. Giấy phép cần bạn duyệt

SPEC mục 5 và 14.3: không đưa thành phần GPL, LGPL hay NC vào khi bạn chưa duyệt. Có ba chỗ vướng (đây là
nhận định kỹ thuật, không phải tư vấn pháp lý):

1. **FFmpeg trong PyAV, rất có thể là GPL.** faster-whisper luôn import `av` (file `audio.py` có
   `import av` ngay đầu, và `__init__.py` import file này). Wheel của PyAV đóng kèm FFmpeg. Script build chính
   thức (`PyAV-Org/pyav-ffmpeg`, `scripts/build-ffmpeg.py`) bật `--enable-version3`, `--enable-libx264` và
   `--enable-libx265`. x264/x265 là GPL, và FFmpeg chỉ cho bật chúng khi build ở chế độ GPL, nên bản đóng kèm
   gần như chắc chắn là GPL v3. Sau khi cài tôi sẽ in chuỗi giấy phép của FFmpeg để xác nhận. App không dùng
   PyAV để giải mã: app tự đọc WAV và đưa mảng numpy vào.
2. **LGPL kéo theo librosa:** `soxr` (LGPL-2.1+) và `libsndfile` đóng trong wheel `soundfile` (LGPL). Cả hai
   là thư viện liên kết động, có thể thay thế; nếu sau này phát hành thương mại thì phải giữ chúng dạng file
   riêng và kèm giấy phép.
3. **File Silero VAD có sẵn trong wheel faster-whisper** (`assets/silero_vad_v6.onnx`). File này chỉ được nạp
   khi bật `vad_filter`, và app không bật. File LICENSE của Silero là MIT, nhưng badge trong README lại ghi
   "CC BY-NC 4.0", đúng chỗ mâu thuẫn mà SPEC đã cảnh báo.

Phương án thay thế, nếu bạn không duyệt:
- **Cho (1):** chép phần lõi MIT của faster-whisper (transcribe, feature extractor, tokenizer) vào dự án và bỏ
  `audio.py`, tức là không cần PyAV. Đổi lại phải tự bảo trì khoảng 2.000 dòng code.
- **Cho (2):** chép riêng thuật toán `pyin` (ISC) vào dự án chỉ với numpy/scipy, bỏ librosa. Có thể chậm hơn và
  phải tự bảo trì.
- **Cho (3):** không cần làm gì lúc này; khi đóng gói ở Giai đoạn 5 thì loại file đó ra.

## 7. Lỗi tiếng bíp lọt vào đầu file (đã hoãn ở Giai đoạn 1)

- **(A) Sửa lúc ghi âm (đề xuất làm đầu tiên):** AudioWorklet chưa mở cửa sổ cho tới khi mic hết nghe tiếng
  1 kHz, chờ tối đa 0,5 s. Đồng hồ "Trả lời" bắt đầu đúng lúc đó, nên đồng hồ và file vẫn khớp nhau. Có test
  không cần mic thật: `OfflineAudioContext` đưa vào 0,25 s tiếng 1 kHz rồi tiếng nói giả, kiểm tra file bắt
  đầu sau khoảng 0,25 s.
- **(B) Xử lý trong pipeline:** bước 2.0 phát hiện và bỏ đuôi bíp, để các bài đã ghi (kể cả bài nghiệm thu
  của bạn) vẫn đo đúng `response_latency_s`.

Đề xuất làm cả hai.

## 8. Đo WER trên giọng Việt (để chọn `small` hay `small.en`)

**Bộ dữ liệu** (khoảng 15–20 phút audio, giọng của bạn):
- **A. Đọc to:** 10 đoạn kiểu câu 1–2, gồm 2 đoạn của mock-001 và 8 đoạn tự soạn. Transcript chuẩn lấy từ văn
  bản đề, rồi bạn nghe lại và sửa những chỗ đọc khác đề. WER đo độ chính xác của ASR so với những gì bạn
  **thật sự nói**, không so với đề.
- **B. Nói tự do:** 10–20 câu trả lời câu 3–11 lấy từ các bài luyện. Bạn tự chép lời nguyên văn. Có thể cho máy
  chép nháp rồi sửa cho nhanh, nhưng phải nghe kỹ, vì bản nháp dễ kéo người sửa theo lỗi của máy.
- **C. Nhận diện ngôn ngữ:** 3–5 đoạn nói tiếng Việt hoặc nói lẫn Việt–Anh, để kiểm tra cờ
  `non_english_suspected`.

**Cách đo** (`uv run toeic-app asr-eval <thư mục>`; thư mục gồm các cặp `x.wav` + `x.txt`):
- Chuẩn hóa hai phía giống nhau: chữ thường, bỏ dấu câu, số và giờ thành chữ. Từ đệm bị bỏ khỏi WER, rồi báo
  riêng tỉ lệ giữ được từ đệm.
- Với mỗi model (`small`, `small.en`, `base`): WER tổng, WER riêng phần A và phần B, khoảng tin cậy 95% bằng
  bootstrap theo từng câu (1.000 lần lấy mẫu), tốc độ (hệ số thời gian thực) và RAM đỉnh.

**Luật quyết định đề xuất:**
- Chọn `small.en` nếu WER tổng thấp hơn `small` ít nhất 2 điểm phần trăm và khoảng tin cậy của hiệu số không
  chứa 0.
- Nếu không, chọn `small`, vì nó tự nhận diện ngôn ngữ, không cần chạy thêm `base`.
- `base` chỉ là phương án cho máy yếu.

Dữ liệu công khai có người Việt nói tiếng Anh (L2-ARCTIC: CC BY-NC 4.0; Speech Accent Archive: CC BY-NC-SA)
đều mang điều kiện **NC**. Chỉ dùng nếu bạn duyệt, chỉ để đánh giá nội bộ, không đưa vào repo hay bộ cài.

## 9. Cách kiểm thử

**Tự động, không cần model** (chạy cùng `uv run pytest`):
- **Tín hiệu tổng hợp bằng numpy:**
  - im lặng → `no_speech`;
  - sóng sin bị cắt đỉnh → `clipping`;
  - sóng rất nhỏ → `too_quiet`;
  - nhiễu trắng thêm vào → `noisy`;
  - chuỗi tiếng ngắt quãng đã biết → khoảng lặng và latency khớp ±30 ms;
  - 0,3 s tiếng 1 kHz ở đầu → `beep_tail_s` ≈ 0,3;
  - chirp tăng/giảm tần số → nhãn `rising`/`falling`; tiếng một cao độ → `possible_monotone`.
- **Trôi chảy:** danh sách từ có mốc thời gian dựng sẵn (giả lập kết quả ASR) → các chỉ số ở mục 2.4.
- **Căn từ, số, giờ, fact:** "nine thirty" ≈ "9:30"; fact thiếu hoặc sai; câu tiền đề sai.
- **Schema:** mọi evidence sinh ra trong test đều qua `evidence.schema.json`, và mọi chỉ số đều có định nghĩa.
- **Runner:** dùng ASR giả, kiểm tra hàng đợi, trạng thái `failed`, chạy lại, session chuyển `analyzed`.

**Có model (đánh dấu `slow`, tự bỏ qua nếu chưa tải model):**
- **Audio TTS tạo lúc chạy test** bằng giọng có sẵn của Windows (PowerShell `System.Speech`, không thêm thư
  viện; máy không có thì bỏ qua):
  - TTS đọc hai đoạn văn của mock-001 → WER < 10%, mốc thời gian từng từ tăng dần.
  - TTS đọc các giờ trong đề → fact `found`.
- **Smoke test trên bài thật của bạn:** 11 evidence đều qua schema.

**Đo hiệu năng** (`uv run python scripts/bench_pipeline.py <mã bài>`):
- Đo thời gian từng bước của từng câu và tổng 330 s; RAM đỉnh do một luồng `psutil` lấy mẫu (`peak_wset`
  trên Windows); in tên CPU, RAM máy, model, `device`.
- Kết quả ghi vào README.
- Ước lượng trước, phải đo lại: ASR small INT8 khoảng 2–3 phút cho 330 s trên i5 4 nhân; RAM đỉnh khoảng
  1,2–1,8 GB. pyin là bước khó đoán nhất.

Lint và format như cũ; cuối giai đoạn chạy toàn bộ test, cập nhật README, CHANGELOG, LICENSES.

## 10. Đề xuất thêm: tạo bài thi từ video mẫu (bạn nêu ngày 24/11, cần duyệt riêng)

Yêu cầu "AI xem video mẫu, chụp đề, chép đoạn nói của đề và chuyển thành bài làm, bài thi" có thể làm thành
công cụ chạy trên máy bạn, với video của bạn, thêm vào màn hình "Đánh dấu mốc":

1. **Chụp đề:** nút "Chụp khung hình" lưu khung đang xem thành PNG trong thư mục đề, làm ảnh câu 3–4 hoặc tài
   liệu câu 8–10. Không cần thư viện mới.
2. **Chép lời đoạn đề:** chép lời các đoạn `play` đã đánh dấu bằng chính faster-whisper ở trên, tạo bản nháp
   `question_text`/`reference_text` để bạn sửa. Việc tách tiếng từ file mp4 cần PyAV, nên phụ thuộc quyết định
   (1) ở mục 6.
3. **Chép lời trả lời mẫu:** chép lời các đoạn `sample_answer`, lưu làm bài mẫu tham khảo, hiện ở trang xem
   lại cạnh bài của bạn.
4. **Xuất thành gói đề:** tạo `manifest.json` cùng ảnh và file tiếng câu hỏi (WAV cắt từ video) trong thư mục
   đề của bạn, để luyện lại như đề mẫu mà không cần video.

Nội dung đề chỉ nằm trong thư mục dữ liệu của bạn, không bao giờ vào repo hay bộ cài (SPEC: bản quyền đề).
Đọc chữ trên slide (OCR) không có trong đề xuất này. Đoạn văn câu 1–2 bạn dán vào, hoặc từ Giai đoạn 3 nhờ
Claude đọc ảnh đã chụp.

Phần này nên làm sau khi pipeline (mục 2) chạy ổn, như một bước cuối của Giai đoạn 2, hoặc để Giai đoạn 5.

## 11. Quyết định đã chốt (bạn duyệt theo đề xuất ngày 24/11/2026)

a. ASR: tạm dùng `small` khi phát triển; chốt `small` hay `small.en` sau khi đo WER theo mục 8.
b. Duyệt hai thành phần LGPL do librosa kéo theo (`soxr`, `libsndfile`).
c. Duyệt tạm FFmpeg trong PyAV (rất có thể GPL v3) để dùng cá nhân; quyết lại khi đóng gói ở Giai đoạn 5.
   LICENSES.md ghi rõ trạng thái "chờ quyết định" và chuỗi giấy phép FFmpeg đọc được sau khi cài.
d. Đếm âm tiết: dữ liệu gốc CMU Pronouncing Dictionary cộng luật đếm nguyên âm cho từ ngoài từ điển.
e. Không dùng Silero VAD; chấp nhận file Silero nằm sẵn trong gói faster-whisper (không được nạp).
f. Sửa lỗi tiếng bíp cả ở lúc ghi (A) lẫn trong pipeline (B); (A) làm đầu tiên.
g. Bộ dữ liệu đo WER do bạn ghi khi tới bước đo. Không dùng dữ liệu NC (chưa được duyệt riêng).
h. Công cụ tạo bài thi từ video mẫu (mục 10) làm ở cuối Giai đoạn 2.

## 12. Bổ sung ngày 24/11: video mẫu bị cắt bớt thời gian đếm giờ

**Bài toán.** Video đề mẫu là video quay lại buổi thi thử. Khi người làm mẫu nói xong sớm, video bị cắt và
chuyển ngay sang câu sau. Hệ quả cho app:
- **Thời gian chuẩn bị trong video có thể ngắn hơn chuẩn**, hoặc mất hẳn. Hiện nay nếu bạn tích "video đã có sẵn
  thời gian chuẩn bị" (`prep_s = 0`), người học sẽ bị thiếu giờ chuẩn bị. Ví dụ câu 3 chuẩn là 45 s, nhưng video
  chỉ còn 20 s.
- Thời gian **đọc tài liệu câu 8–10** (chuẩn 45 s) cũng có thể bị cắt.
- **Thời gian trả lời trong video bị cắt thì không ảnh hưởng tới bài thi**: app vốn không phát đoạn trả lời
  của video, mà tự đếm và ghi đúng `resp_s`. Chỉ có đoạn "trả lời mẫu" để xem lại là ngắn hơn.
- Khi video dừng hình, **đồng hồ in sẵn trong video đứng ở một con số sai** (ví dụ "00:00:26"), dễ làm người
  học rối.

**Giải pháp:** app luôn bảo đảm đủ thời gian chuẩn, dù video có, thiếu hay không có phần đếm giờ.
1. **Đánh dấu điểm bắt đầu đếm giờ trong video:** ở màn hình đánh dấu mốc, phím mới `P` ghi lại lúc đồng hồ
   chuẩn bị (hoặc đọc tài liệu) **trong video** bắt đầu chạy. File mốc lưu `prep_video_start` (giây, nằm trong
   đoạn đề cuối của câu).
2. **App tự bù giờ:** khi video chạy tới `prep_video_start`, app hiện đồng hồ của chính nó, đếm từ thời gian chuẩn
   (45 s). Hết đoạn đề, video dừng hình và đồng hồ của app chạy tiếp phần còn thiếu, rồi mới bíp. Tổng thời gian
   chuẩn bị luôn đúng 45 s (hoặc 3 s với câu 5–10).
   - Video thiếu giờ, ví dụ 20 s: app bù thêm 25 s.
   - Video đủ giờ: app không bù.
   - Video thừa giờ: app dừng video khi đủ 45 s, và màn hình đánh dấu mốc cảnh báo để bạn chỉnh mốc.
   - Câu 8 làm tương tự cho thời gian đọc tài liệu.
3. **Che đồng hồ của video:** ở màn hình đánh dấu mốc, bạn kéo một khung chữ nhật lên chỗ đồng hồ in trong video.
   File mốc lưu `timer_mask` (tọa độ tương đối 0–1 theo khung hình). Khi thi, app phủ đồng hồ của chính nó lên
   đúng chỗ đó, nên người học chỉ thấy một đồng hồ đúng.
4. **Màn hình đánh dấu mốc hiện số liệu cho từng câu**, ví dụ "Video có 20,0 s chuẩn bị (chuẩn 45 s) → app bù
   25,0 s", để bạn kiểm tra trước khi lưu. Nút "Xem thử" chạy đúng cách bù giờ này.
5. **Tương thích ngược:** file mốc cũ có `prep_s = 0` vẫn chạy như trước. File mới dùng `prep_s` bằng giá trị
   chuẩn, kèm `prep_video_start` nếu video có phần đếm giờ. Ô tích "video đã có sẵn thời gian chuẩn bị" được
   thay bằng phím `P`.
6. **Kiểm thử:** unit test cho phép tính bù giờ (đủ, thiếu, thừa, không có); `validate-test` kiểm tra
   `prep_video_start` nằm trong đoạn đề cuối của câu; e2e với video thử tự tạo, trong đó đồng hồ chuẩn bị của
   video chỉ còn 1/3 thời gian, kiểm tra tổng thời gian chuẩn bị đúng chuẩn ±0,2 s. Test e2e video cần ffmpeg;
   máy bạn chưa có thì test tự bỏ qua.

File sửa: `exams/timing.py`, `schemas/timing.schema.json`, `web/static/js/marker.js`, `video-runner.js`,
`video-exam.html`, `marker.html`, `css/app.css`.

## 13. Bổ sung ngày 24/11: đồng hồ bị khựng/treo và bản ghi bị gãy

### 13.1 Bằng chứng từ bài thi của bạn (`20261124-113420-54e548`, Edge 158)

1. **Màn hình đứng thêm khoảng 8,5 s sau câu 1 và câu 2.** App lưu thời điểm kết thúc tiếng bíp của từng câu.
   So khoảng cách giữa hai tiếng bíp với lịch chuẩn:
   - Câu 1→2 dư 8,4 s, câu 2→3 dư 8,5 s, trong khi hai câu này không có giọng đọc câu hỏi. Câu 3→4 chỉ dư
     1,1 s.
   - Các câu có giọng đọc (5–11): phần dư khớp với thời lượng đọc. Giọng đọc **không** gây treo trong lần này.
2. **File câu 1 và câu 11 có chỗ gãy lặp theo chu kỳ khung 10 ms.** Câu 1 có 34 trong 117 chỗ gãy rơi đúng cùng
   một vị trí trong chu kỳ 160 mẫu, gấp khoảng 46 lần so với ngẫu nhiên; câu 11 có 32 chỗ. Không có chỗ gãy nào
   ở biên khối 128 mẫu của AudioWorklet, tức là worklet không bỏ sót khối nào. Chỗ gãy sinh ra ở bộ đệm nối mic
   với khối xử lý âm thanh của trình duyệt: khi đồng hồ của mic và đồng hồ xử lý lệch nhau (thường do máy bận),
   trình duyệt vứt bớt hoặc lặp lại khung 10 ms. Tiếng bị mất mỗi lần rất ngắn, nhưng là dấu hiệu luồng âm thanh
   bị nghẽn.

Giả thuyết chung cho cả hai hiện tượng: trong vài phút đầu bài thi, đồng hồ xử lý âm thanh của trình duyệt chạy
chậm hơn đồng hồ thật. App chờ đủ số mẫu mới kết thúc câu, nên màn hình đứng ở "Hết giờ" thêm vài giây. Chưa
loại trừ được hai khả năng khác: tab bị ẩn hoặc bị cửa sổ khác che kín, và chế độ tiết kiệm pin của Edge. Vì
vậy bước đầu tiên là đo (13.2), song song với các sửa đổi không phụ thuộc nguyên nhân (13.3).

### 13.2 Đo để biết nguyên nhân (làm trước)

Mỗi câu gửi kèm số liệu chẩn đoán trong `client_meta` (không chứa âm thanh):
- **Lệch đồng hồ âm thanh:** dùng `AudioContext.getOutputTimestamp()`, so `contextTime` với `performanceTime`
  ở đầu và cuối cửa sổ.
- **Số giây bị hụt:** thời gian thật đã trôi so với số mẫu thu được.
- **Độ trễ lớn nhất của nhịp đồng hồ trên màn hình.**
- **Tổng thời gian tab bị ẩn** (sự kiện `visibilitychange`).
- **Tổng thời gian luồng chính bị chặn** (`PerformanceObserver` loại `longtask`, có nếu trình duyệt hỗ trợ).
- **Số lần và thời lượng thiếu dữ liệu ở đầu ra** (`AudioContext.playbackStats`, API thử nghiệm, có thì dùng).

Phía server, Stage 0 thêm phép dò chỗ gãy theo chu kỳ 10 ms (đúng phép đã dùng ở 13.1) và gắn cờ
`capture_glitch` kèm số chỗ gãy. `session-info` và trang xem lại hiện các cờ `capture_glitch`, `timer_lag`,
`tab_hidden`. Evidence ghi các cờ này vào `measurement_limits`.

### 13.3 Sửa đổi

1. **Một đồng hồ cho cửa sổ trả lời:** đồng hồ "Trả lời" chạy theo số mẫu worklet đã thu (worklet báo tiến độ
   mỗi 100 ms), không theo đồng hồ JavaScript. Đồng hồ và file luôn khớp nhau; nếu luồng âm thanh bị nghẽn, đồng
   hồ cũng chậm theo, thay vì về 0 rồi đứng im ở "Hết giờ".
2. **Không để timer bị trình duyệt làm chậm:**
   - Nhịp chuyển pha lấy từ tin nhắn của AudioWorklet thay cho `setTimeout`. Theo tài liệu Chrome, timer của
     trang bị ẩn chỉ được kiểm tra mỗi giây; sau 5 phút ẩn và im lặng thì mỗi phút một lần.
   - Khi tab bị ẩn trong lúc thi, app hiện cảnh báo đỏ và ghi lại.
   - Dùng Screen Wake Lock (`navigator.wakeLock.request("screen")`) để màn hình không tắt hay mờ trong lúc thi;
     `http://127.0.0.1` được tính là ngữ cảnh an toàn nên dùng được.
3. **Giảm gãy tiếng lúc ghi.** Thử hai cách trên chính máy bạn rồi chọn cách tốt hơn:
   - (i) Chạy `AudioContext` ở tần số gốc của thiết bị (thường 48 kHz) và tự chuyển về 16 kHz bằng bộ lọc chống
     răng cưa, bỏ bớt một tầng chuyển tần số của trình duyệt.
   - (ii) Ghi thẳng theo đồng hồ của mic bằng `MediaStreamTrackProcessor`. Mỗi khung `AudioData` có `timestamp`
     tính bằng micro giây, nên phát hiện được chính xác khung bị mất và chèn im lặng để giữ đúng dòng thời gian.
     MDN ghi API này mới có trên một số trình duyệt và có chỗ chỉ dùng trong Web Worker, nên phải thử trên Edge
     của bạn trước; không có thì dùng cách (i).
   - Kèm một trang thử "độ ổn định ghi âm": ghi 5 phút trong lúc máy chạy tải nặng, rồi báo số chỗ gãy và độ
     lệch đồng hồ, để so (i) với (ii).
4. **Đề nghị làm lại câu bị lỗi:** nếu một câu bị hụt quá 0,2 s hoặc có nhiều chỗ gãy, ngay sau câu đó app hỏi
   "Câu này ghi âm bị lỗi, làm lại không?".
5. **Pipeline không giành CPU của trình duyệt:** tiến trình phân tích chạy ở mức ưu tiên thấp (Windows
   `BELOW_NORMAL_PRIORITY_CLASS`), `cpu_threads` mặc định bằng số nhân trừ 2. Nếu số liệu ở 13.2 cho thấy chỗ gãy
   tăng khi pipeline chạy song song, mặc định đổi sang `after_submit`.
6. **Giọng đọc câu hỏi chắc chắn hơn** (phòng ngừa; lần này chưa thấy lỗi):
   - Chờ danh sách giọng đọc sẵn sàng trước khi bắt đầu thi.
   - Ưu tiên giọng cài trên máy. Các giọng "Online (Natural)" của Edge gửi chữ của câu hỏi lên máy chủ Microsoft
     và phụ thuộc mạng.
   - Không gọi `cancel()` ngay trước `speak()` khi không có gì đang đọc.
   - Câu dài được tách theo từng câu nhỏ.
   - Nếu sau 2 s giọng đọc chưa bắt đầu thì thử lại một lần, rồi chuyển sang chỉ hiện chữ.
   - Phương án mạnh hơn: tạo sẵn file tiếng câu hỏi bằng giọng Windows (System.Speech) khi mở đề, rồi phát như
     file mp3. Cách này cho thời lượng cố định và không phụ thuộc giọng đọc của trình duyệt.

**Thứ tự:** sửa lỗi tiếng bíp (7A) cùng 13.2, 13.3.1, 13.3.2 trước, vì chúng cùng sửa phần ghi âm. Sau đó bạn
làm một bài thi thử với số liệu chẩn đoán, rồi mới chọn cách ở 13.3.3. Phần pipeline (mục 2) làm song song vì
không đụng vào code giao diện.

File sửa thêm: `web/static/js/recorder.js`, `recorder-worklet.js`, `response.js`, `ui.js`, `exam-runner.js`,
`video-runner.js`; trang mới `web/static/stability.html`; `sessions.py` (cờ từ `client_meta`); `cli/app.py`
(`session-info` hiện cờ). Test mới:
- worklet chạy trong `OfflineAudioContext` (đuôi bíp, tiến độ theo số mẫu);
- dò chỗ gãy 10 ms trên tín hiệu tổng hợp có cắt bớt khung;
- e2e: đồng hồ trả lời khớp số mẫu, cảnh báo khi tab bị ẩn.

## 14. Cần bạn trả lời (phần bổ sung)

1. Duyệt mục 12 (bù giờ chuẩn bị cho video bị cắt, che đồng hồ của video) và mục 13 (chẩn đoán và sửa đồng hồ,
   ghi âm)?
2. Giọng đọc câu hỏi: làm chắc chắn hơn với giọng của trình duyệt (13.3.6), hay chuyển hẳn sang tạo sẵn file
   tiếng bằng giọng Windows? Đề xuất: làm chắc chắn hơn trước, giữ phương án Windows làm dự phòng.
3. Để khoanh vùng nguyên nhân, bạn nhớ giúp: lúc làm câu 1–2, bạn có chuyển cửa sổ, thu nhỏ Edge, hay để cửa sổ
   khác che kín Edge không? Laptop có đang chạy pin hay bật chế độ tiết kiệm pin/hiệu quả (Efficiency mode) của
   Edge không? Đồng hồ đứng ở lúc nào: khi chuẩn bị, khi đang trả lời, hay ở "Hết giờ" sau khi trả lời?
