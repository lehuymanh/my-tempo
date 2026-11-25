# Giấy phép của các thành phần bên thứ ba

Cập nhật: 25/11/2026 (Giai đoạn 2b). Lấy từ metadata của các gói đã cài theo `uv.lock`, có kiểm tra tay.
Quy tắc (SPEC mục 5, 14.3): không đưa vào thành phần GPL hoặc NC nếu chưa được duyệt.

## Phụ thuộc lúc chạy

| Gói | Phiên bản | Giấy phép | Kéo vào bởi |
|---|---|---|---|
| fastapi | 0.165.0 | MIT | trực tiếp |
| uvicorn | 0.54.0 | BSD-3-Clause | trực tiếp |
| python-multipart | 0.0.34 | Apache-2.0 | trực tiếp |
| jsonschema | 4.26.0 | MIT | trực tiếp |
| typer | 0.29.2 | MIT | trực tiếp |
| pydantic | 2.14.4 | MIT | trực tiếp |
| platformdirs | 4.14.8 | MIT | trực tiếp |
| starlette | 1.10.0 | BSD-3-Clause | fastapi |
| anyio | 4.16.0 | MIT | starlette |
| idna | 3.20 | BSD-3-Clause | anyio |
| opentelemetry-api | 1.45.2 | Apache-2.0 | fastapi |
| annotated-doc | 0.0.7 | MIT | fastapi, typer |
| h11 | 0.16.0 | MIT | uvicorn |
| click | 8.5.1 | BSD-3-Clause | uvicorn |
| attrs | 26.1.0 | MIT | jsonschema |
| jsonschema-specifications | 2025.9.1 | MIT | jsonschema |
| referencing | 0.37.0 | MIT | jsonschema |
| rpds-py | 2026.9.1 | MIT | jsonschema |
| pydantic-core | 2.50.5 | MIT | pydantic |
| annotated-types | 0.8.0 | MIT | pydantic |
| typing-inspection | 0.4.5 | MIT | pydantic |
| typing-extensions | 4.16.0 | PSF-2.0 | pydantic |
| rich | 15.0.0 | MIT | typer |
| markdown-it-py | 4.3.0 | MIT | rich |
| mdurl | 0.1.2 | MIT | markdown-it-py |
| pygments | 2.21.0 | BSD-2-Clause | rich |
| shellingham | 1.5.4 | ISC | typer |

### Thêm ở Giai đoạn 2 (pipeline bằng chứng)

| Gói | Phiên bản | Giấy phép | Kéo vào bởi |
|---|---|---|---|
| faster-whisper | 1.2.1 | MIT | trực tiếp (ASR) |
| librosa | 1.0.1 | ISC | trực tiếp (`pyin`) |
| webrtcvad-wheels | 2.0.14.post1 | MIT | trực tiếp (VAD, `import webrtcvad`) |
| numpy | 2.5.5 | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 | trực tiếp |
| scipy | 1.18.1 | BSD-3-Clause | trực tiếp (lọc thông cao), librosa |
| ctranslate2 | 4.9.1 | MIT | faster-whisper |
| tokenizers | 0.23.3 | Apache-2.0 | faster-whisper |
| huggingface-hub | 2.4.0 | Apache-2.0 | faster-whisper (tải model) |
| hf-xet | 1.8.0 | Apache-2.0 | huggingface-hub |
| fsspec | 2026.9.0 | BSD-3-Clause | huggingface-hub |
| filelock | 4.3.1 | MIT | huggingface-hub |
| pyyaml | 6.0.4 | MIT | huggingface-hub |
| httpx2, httpcore2 | 2.16.2 | BSD-3-Clause | huggingface-hub |
| truststore | 0.10.5 | MIT | httpx2 |
| requests | 2.34.2 | Apache-2.0 | pooch |
| urllib3 | 2.8.0 | MIT | requests |
| charset-normalizer | 3.5.3 | MIT | requests |
| certifi | 2026.11.20 | MPL-2.0 | requests (copyleft yếu theo từng file; dùng nguyên, không sửa) |
| onnxruntime | 1.32.0 | MIT | faster-whisper (chỉ dùng khi bật `vad_filter`; app không bật) |
| flatbuffers | 25.12.19 | Apache-2.0 | onnxruntime |
| protobuf | 7.36.2 | BSD-3-Clause | onnxruntime |
| tqdm | 4.70.1 | MPL-2.0 AND MIT | faster-whisper, huggingface-hub |
| colorama | 0.4.6 | BSD-3-Clause | tqdm (Windows) |
| **av (PyAV)** | 19.0.2 | BSD-3-Clause, **kèm FFmpeg 9.0.2**, xem dưới | faster-whisper |
| numba | 0.68.1 | BSD-2-Clause | librosa |
| llvmlite | 0.50.0 | BSD-2-Clause AND Apache-2.0 WITH LLVM-exception | numba |
| scikit-learn | 1.9.1 | BSD-3-Clause | librosa |
| joblib | 1.6.0 | BSD-3-Clause | librosa |
| threadpoolctl | 3.8.0 | BSD-3-Clause | scikit-learn |
| narwhals | 2.29.0 | MIT | scikit-learn |
| cloudpickle | 3.1.3 | BSD-3-Clause | joblib |
| decorator | 5.3.2 | BSD-2-Clause | librosa |
| lazy-loader | 0.6 | BSD-3-Clause | librosa |
| msgpack | 1.2.4 | Apache-2.0 | librosa |
| pooch | 1.9.0 | BSD-3-Clause | librosa |
| packaging | 26.4 | Apache-2.0 OR BSD-2-Clause | pooch |
| **soundfile** | 0.14.0 | BSD-3-Clause, **wheel kèm libsndfile (LGPL-2.1+)** | librosa |
| cffi | 2.1.1 | MIT-0 | soundfile |
| pycparser | 3.12 | BSD-3-Clause | cffi |
| **soxr** | 1.1.0 | **LGPL-2.1-or-later** | librosa |

### Thêm ở Giai đoạn 2b: nhóm tùy chọn `youtube` (`uv sync --extra youtube`)

| Gói | Phiên bản | Giấy phép | Ghi chú |
|---|---|---|---|
| yt-dlp | 2026.11.23 | Unlicense | Gói PyPI chỉ có code Unlicense. Bản `.exe` đóng gói sẵn của yt-dlp có kèm GPL, app không dùng |
| yt-dlp-ejs | 0.8.0 | Unlicense AND MIT AND ISC | Bộ giải thử thách JavaScript của YouTube |
| deno | 2.9.8 | MIT | Bản Deno chính thức đóng gói cho pip; trình chạy JavaScript yt-dlp cần cho YouTube |
| brotli | 1.2.1 | MIT | yt-dlp |
| pycryptodomex | 3.24.2 | BSD-2-Clause, Public Domain | yt-dlp |
| websockets | 17.4 | BSD-3-Clause | yt-dlp |
| requests, urllib3, certifi | (đã có) | Apache-2.0, MIT, MPL-2.0 | yt-dlp |

**Không** dùng `yt-dlp[default]`, vì nhóm đó kéo theo **mutagen (GPL-2.0-or-later)**, chỉ dùng để ghi
thẻ và ảnh bìa vào file, app không cần. Các gói còn lại của nhóm đó được liệt kê riêng trong
`pyproject.toml`.

### Thành phần LGPL/GPL đã được duyệt (PLAN_PHASE_2 mục 6 và 11)

- **soxr, libsndfile (LGPL-2.1+)**: bạn duyệt ngày 24/11/2026 (quyết định b). Là thư viện liên kết
  động, thay thế được. Nếu phát hành thương mại: giữ dạng file riêng, kèm giấy phép và cách thay thế.
- **FFmpeg trong PyAV: trạng thái "chờ quyết định"** (quyết định c, duyệt tạm để dùng cá nhân).
  - `av.library_meta` báo libavcodec "LGPL version 3 or later", nhưng script build chính thức
    (`PyAV-Org/pyav-ffmpeg`) bật `--enable-version3`, `--enable-libx264`, `--enable-libx265`. x264/x265
    là GPL, nên bản đóng kèm thực chất chứa thành phần GPL.
  - App dùng PyAV ở hai chỗ: faster-whisper luôn import `av` (app tự đọc WAV, không dùng PyAV để giải
    mã bản ghi), và công cụ tạo đề từ video dùng PyAV để tách tiếng của video. Test dùng PyAV để tạo
    video thử.
  - Giai đoạn 2b xác nhận thêm: FFmpeg trong PyAV 19.0.2 có bộ mã hóa `libx264` và `libx265` (GPL).
    App **không** dùng bộ mã hóa nào: nhập video chỉ đóng gói lại (stream copy), codec không phát được
    thì từ chối. Chỉ một test dùng `libx264` để tạo file `.mkv` mẫu (test tự bỏ qua nếu thiếu).
  - Cần quyết lại khi đóng gói ở Giai đoạn 5. Phương án thay thế đã ghi ở PLAN_PHASE_2 mục 6.
- File model Silero VAD (`faster_whisper/assets/silero_vad_v6.onnx`) có sẵn trong wheel faster-whisper
  nhưng **không bao giờ được nạp** (`vad_filter=False`). LICENSE ghi MIT nhưng README ghi CC BY-NC 4.0;
  sẽ loại khỏi bản đóng gói ở Giai đoạn 5.

Giao diện web không dùng thư viện JavaScript nào; mọi file trong `src/toeic_grader/web/static/` do dự án viết.

## Chỉ dùng khi phát triển, test hoặc tạo đề mẫu (không phát hành kèm app)

| Gói | Phiên bản | Giấy phép | Dùng cho |
|---|---|---|---|
| ruff | 0.17.6 | MIT | lint |
| pytest | 9.2.0 | MIT | test |
| pluggy | 1.7.0 | MIT | pytest |
| iniconfig | 2.3.1 | MIT | pytest |
| packaging | 26.4 | Apache-2.0 OR BSD-2-Clause | pytest |
| httpx2 | 2.16.2 | BSD-3-Clause | `TestClient` của FastAPI/Starlette |
| httpcore2 | 2.16.2 | BSD-3-Clause | httpx2 |
| truststore | 0.10.5 | MIT | httpx2 |
| playwright | 1.65.2 | Apache-2.0 | test e2e trên Chromium |
| greenlet | 3.5.6 | MIT AND PSF-2.0 | playwright |
| pillow | 13.0.0 | MIT-CMU | vẽ ảnh đề mẫu (`scripts/make_sample_assets.py`), test |
| jiwer | 4.0.0 | Apache-2.0 | dự phòng đối chiếu WER (app tự tính WER) |
| rapidfuzz | 3.14.6 | MIT | jiwer |
| psutil | 7.2.2 | BSD-3-Clause | đo RAM đỉnh (`scripts/bench_pipeline.py`) |
| hatchling (build backend) | theo uv | MIT | build |

Công cụ ngoài, không phải dependency Python:
- `ffmpeg`/`ffprobe` (LGPL/GPL tùy bản build): nếu máy có, test dùng `ffmpeg` để tạo video thử (không có thì dùng PyAV), và `validate-test` dùng `ffprobe` để đọc độ dài video. App không gọi, không phân phối ffmpeg. Không có ffprobe thì bước kiểm tra đó được bỏ qua kèm cảnh báo.
- Chromium của Playwright: chỉ dùng cho test.

## Model weights và dữ liệu

| Thành phần | Giấy phép | Ghi chú |
|---|---|---|
| `Systran/faster-whisper-small` (mặc định), `-small.en`, `-base`, `-base.en` | MIT | Bản chuyển đổi CTranslate2 của Whisper (OpenAI, code và weights MIT). Tải từ Hugging Face về `<thư mục dữ liệu>/models` khi chạy lần đầu hoặc bằng `toeic-app models download`; không nằm trong repo. Bản `small` chiếm 486 MB trên đĩa. |
| CMU Pronouncing Dictionary (`cmusphinx/cmudict`, `cmudict.dict`) | BSD-2-Clause | Chỉ giữ số âm tiết của mỗi từ, lưu ở `src/toeic_grader/pipeline/resources/cmudict_syllables.tsv.gz`, kèm `CMUDICT_LICENSE`. Không dùng gói `cmudict` trên PyPI (GPL-3.0). |

Không dùng: Praat/parselmouth (GPL), `num2words` (LGPL; app tự viết bộ đọc số), Silero VAD.

## Nội dung đề mẫu

`src/toeic_grader/sample_exams/mock-001`: văn bản và hình do dự án tự soạn/vẽ, không lấy từ đề ETS.

## Kết luận

- Thành phần LGPL trong app: soxr, libsndfile (đã duyệt).
- FFmpeg trong PyAV có thành phần GPL: duyệt tạm để dùng cá nhân, **chờ quyết định** ở Giai đoạn 5.
- Không có thành phần NC nào được nạp.

Giấy phép của chính dự án chưa chọn, vì còn chờ quyết định có phát hành thương mại hay không (SPEC 14.1).
