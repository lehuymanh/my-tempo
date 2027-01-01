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
| yt-dlp-ejs | 0.9.0 | Unlicense AND MIT AND ISC | Bộ giải thử thách JavaScript của YouTube |
| deno | 2.9.8 | MIT | Bản Deno chính thức đóng gói cho pip; trình chạy JavaScript yt-dlp cần cho YouTube |
| brotli | 1.2.1 | MIT | yt-dlp |
| pycryptodomex | 3.24.2 | BSD-2-Clause, Public Domain | yt-dlp |
| websockets | 17.4 | BSD-3-Clause | yt-dlp |
| requests, urllib3, certifi | (đã có) | Apache-2.0, MIT, MPL-2.0 | yt-dlp |

**Không** dùng `yt-dlp[default]`, vì nhóm đó kéo theo **mutagen (GPL-2.0-or-later)**, chỉ dùng để ghi
thẻ và ảnh bìa vào file, app không cần. Các gói còn lại của nhóm đó được liệt kê riêng trong
`pyproject.toml`.

### Thêm ở Giai đoạn 3 (MCP server `toeic-mcp`)

| Gói | Phiên bản | Giấy phép | Ghi chú |
|---|---|---|---|
| mcp | 2.3.0 | MIT | MCP Python SDK (`MCPServer`), bạn duyệt ngày 25/11/2026 |
| mcp-types | 2.3.0 | MIT | mcp |
| sse-starlette | 3.7.1 | BSD-3-Clause | mcp (transport HTTP, app chỉ dùng stdio) |
| PyJWT | 2.15.1 | MIT | mcp (xác thực transport HTTP, app không dùng) |
| cryptography | 50.0.2 | Apache-2.0 OR BSD-3-Clause | PyJWT; wheel kèm OpenSSL (Apache-2.0) |
| pywin32 | 312 | PSF-2.0 | mcp, chỉ trên Windows |
| anyio, starlette, httpx2, pydantic, jsonschema, uvicorn, python-multipart, opentelemetry-api | (đã có) | (xem trên) | mcp |

Công cụ chỉ dùng khi đóng gói và thử, không phát hành kèm app: `@anthropic-ai/mcpb` (npm, MIT) để tạo file
`.mcpb`, và MCP Inspector (chạy qua `npx`) để gọi thử tool.

Chỉ dùng để đo thử ở Giai đoạn 5-PA (nhóm `pa` và `scripts/pa0_*`). Không có trong bộ cài, không chép vào repo:

| Thành phần | Giấy phép | Ghi chú |
|---|---|---|
| torch, torchaudio | BSD-3-Clause, BSD-2-Clause | Xuất model sang ONNX, tính fbank cho ZIPA khi đo |
| transformers | Apache-2.0 | Nạp model wav2vec2 để xuất |
| onnx | Apache-2.0 | Lượng tử INT8 (qua onnxruntime) |
| `facebook/wav2vec2-xlsr-53-espeak-cv-ft`, `facebook/wav2vec2-lv-60-espeak-cv-ft` | Apache-2.0 | Model âm vị được đo |
| `anyspeech/zipa-small-crctc-500k` (ZIPA, Zhu và cộng sự, ACL 2025) | CC BY 4.0 (code MIT) | Model âm vị thứ hai; không dùng các bản `ns` (CC BY-NC-SA) |
| speechocean762 (openslr.org/101) | CC BY 4.0 | Câu đọc có điểm chuyên gia theo từng âm, chỉ dùng để đo |

Từ bản 0.5.0, bộ cài kèm bản INT8 của `wav2vec2-xlsr-53-espeak-cv-ft` (xem bảng phát hành ở trên). ZIPA và
wav2vec2-lv-60 chỉ dùng để so sánh, không phát hành.

### Thêm ở Giai đoạn W (TOEIC Writing, docs/luu-tru/PLAN_WRITING.md)

| Gói | Phiên bản | Giấy phép | Ghi chú |
|---|---|---|---|
| pypdf | 7.2.0 | BSD-3-Clause | Đọc chữ và ảnh trong file PDF đề Writing (bạn duyệt câu B ngày 2/12/2026); không kéo thêm gói nào |
| anthropic | 2.16.0 | Apache-2.0 | SDK chính thức gọi Claude Messages API ở chế độ chấm qua API (bạn duyệt câu A ngày 2/12/2026). Kế hoạch ghi MIT, kiểm tra lại thì là Apache-2.0, vẫn là giấy phép thoáng |
| keyring | 25.7.0 | MIT | Cất API key trong Windows Credential Manager |
| docstring-parser | 0.18.0 | MIT | anthropic |
| jiter | 0.19.0 | MIT | anthropic (đọc JSON khi stream) |
| sniffio | 1.3.1 | MIT OR Apache-2.0 | anthropic |
| jaraco.classes, jaraco.context, jaraco.functools | 3.4.0, 6.1.2, 4.6.0 | MIT | keyring |
| more-itertools | 11.2.1 | MIT | keyring |
| pywin32-ctypes | 0.2.3 | BSD-3-Clause | keyring, chỉ trên Windows |
| anyio, httpx2, pydantic, opentelemetry-api, typing-extensions | (đã có) | (xem trên) | anthropic |

App không dùng `page.images` của pypdf vì hàm đó cần Pillow (bản wheel trên Windows kèm cả thành phần
LGPL). App tự lấy ảnh JPEG trong PDF như nguyên bản, và chuyển ảnh RGB/xám nén Flate sang PNG bằng bộ mã
hóa PNG có sẵn của app. File Word (.docx) đọc bằng thư viện chuẩn của Python (zipfile, xml).

### Thành phần LGPL/GPL đã được duyệt (PLAN_PHASE_2 mục 6 và 11)

- **soxr, libsndfile (LGPL-2.1+)**: bạn duyệt ngày 24/11/2026 (quyết định b). Là thư viện liên kết
  động, thay thế được. Nếu phát hành thương mại: giữ dạng file riêng, kèm giấy phép và cách thay thế.
- **FFmpeg trong PyAV: đã quyết định A1 (25/11/2026, PLAN_PACKAGING mục 10).** Bộ cài Windows chỉ cài
  cho bạn và người quen, miễn phí; kèm FFmpeg như hiện tại theo GPL v3. Bộ cài có
  `licenses\FFMPEG-NOTICE.txt` (thành phần, đường dẫn mã nguồn tương ứng) và `licenses\GPL-3.0.txt`.
  Phát hành công khai hay thương mại thì phải quyết lại (A2/A3). Ghi chú cũ (quyết định c):
  - `av.library_meta` báo libavcodec "LGPL version 3 or later", nhưng script build chính thức
    (`PyAV-Org/pyav-ffmpeg`) bật `--enable-version3`, `--enable-libx264`, `--enable-libx265`. x264/x265
    là GPL, nên bản đóng kèm thực chất chứa thành phần GPL.
  - App dùng PyAV ở hai chỗ: faster-whisper luôn import `av` (app tự đọc WAV, không dùng PyAV để giải
    mã bản ghi), và công cụ tạo đề từ video dùng PyAV để tách tiếng của video. Test dùng PyAV để tạo
    video thử.
  - Giai đoạn 2b xác nhận thêm: FFmpeg trong PyAV 19.0.2 có bộ mã hóa `libx264` và `libx265` (GPL).
    App **không** dùng bộ mã hóa nào: nhập video chỉ đóng gói lại (stream copy), codec không phát được
    thì từ chối. Chỉ một test dùng `libx264` để tạo file `.mkv` mẫu (test tự bỏ qua nếu thiếu).
  - Phương án thay thế (bản FFmpeg chỉ LGPL) đã ghi ở PLAN_PHASE_2 mục 6.
- File model Silero VAD (`faster_whisper/assets/silero_vad_v6.onnx`) có sẵn trong wheel faster-whisper
  nhưng **không bao giờ được nạp** (`vad_filter=False`). LICENSE ghi MIT nhưng README ghi CC BY-NC 4.0.
  **Bộ cài Windows không chứa file này:** `scripts/build_windows.py` xóa nó và dừng lại nếu còn sót.

### Bộ cài Windows (Giai đoạn 5, PLAN_PACKAGING đã duyệt ngày 25/11/2026)

Bộ cài chứa đúng các gói lúc chạy ở trên (gồm nhóm `youtube`), không chứa nhóm dev, cộng thêm:

| Thành phần | Phiên bản | Giấy phép | Ghi chú |
|---|---|---|---|
| CPython (bản python-build-standalone mà uv dùng) | 3.12.14 | PSF-2.0; phần build: MIT | Bỏ Tcl/Tk, IDLE, bộ test. Văn bản: `licenses\python-LICENSE.txt` |
| Microsoft Visual C++ Redistributable (x64) | 14.52 | Giấy phép Microsoft, cho phép phân phối lại bộ cài này | Chỉ chạy khi máy thiếu runtime 14.44+ (ctranslate2, numba, soxr cần `msvcp140.dll`). Tải từ `aka.ms/vs/18/release/vc_redist.x64.exe`, kiểm tra chữ ký Microsoft lúc dựng; không nằm trong repo |
| Model `Systran/faster-whisper-small` | | MIT | Đi kèm sẵn trong `models\` |

Mỗi gói Python có thư mục giấy phép riêng trong `licenses\` của bản cài (chép từ `*.dist-info`).

Công cụ chỉ dùng lúc dựng, không vào bộ cài:
- **Inno Setup 6.7** (Inno Setup License; miễn phí cả khi dùng thương mại, từ bản 6.5 tác giả đề nghị
  người dùng thương mại mua license). Phần trình cài và trình gỡ do Inno Setup tạo nằm trong file setup
  theo giấy phép đó. Bản dịch tiếng Việt `scripts/installer/Vietnamese.isl` do dự án viết.
- Pillow (đã có trong nhóm dev) để vẽ biểu tượng app.

Giao diện web không dùng thư viện JavaScript nào. Mọi file trong `src/toeic_grader/web/static/` do dự án
viết, trừ phần dữ liệu biểu tượng trong `js/icons.js`:

| Thành phần | Phiên bản | Giấy phép | Ghi chú |
|---|---|---|---|
| Lucide icons (`lucide-static`) | 1.80.0 | ISC | 22 biểu tượng SVG chép vào `js/icons.js` (thiết kế lại giao diện R1, 26/11/2026) |
| Feather icons (qua Lucide) | — | MIT | `chevron-right`, `info`, `log-out`, `trash-2`, `upload`, `x`, `circle-help` (help-circle), `circle-x` (x-circle), `triangle-alert` (alert-triangle) bắt nguồn từ Feather |

Nguyên văn hai thông báo giấy phép, theo yêu cầu của cả hai:

```text
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

```text
The MIT License (MIT) (for the Lucide icons derived from Feather)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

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
| `Systran/faster-whisper-medium` | MIT | Bản chuyển đổi CTranslate2 của Whisper. Tùy chọn (~1,5 GB), chỉ tải khi người dùng chọn; không nằm trong repo hay bộ cài. |
| `dropbox-dash/faster-whisper-large-v3-turbo` | MIT | Bản chuyển đổi CTranslate2 của Whisper large-v3-turbo. Tùy chọn (~1,6 GB), chỉ tải khi người dùng chọn; không nằm trong repo hay bộ cài. |
| `onnx-community/Kokoro-82M-v1.0-ONNX` (giọng đọc offline) | Apache-2.0 | Bản ONNX của `hexgrad/Kokoro-82M`: `q8f16` (mặc định, ~86 MB), `fp16`, `int8` và các tệp giọng. Tải từ commit cố định `1939ad2a`, kiểm SHA-256, chỉ khi người dùng bấm tải; không nằm trong repo hay bộ cài. |
| CMU Pronouncing Dictionary (`cmusphinx/cmudict`, `cmudict.dict`, commit `74790861`) | BSD-2-Clause | Số âm tiết của mỗi từ (`cmudict_syllables.tsv.gz`) và mọi cách đọc theo ARPAbet có dấu nhấn (`cmudict_phones.tsv.gz`, Giai đoạn 5-PA), cả hai ở `src/toeic_grader/pipeline/resources/`, kèm `CMUDICT_LICENSE`. Không dùng gói `cmudict` trên PyPI (GPL-3.0). |
| Bảng ký hiệu của model `facebook/wav2vec2-xlsr-53-espeak-cv-ft` (`vocab.json`) | Apache-2.0 | Chép vào `src/toeic_grader/pronunciation/resources/xlsr53_espeak_vocab.json` để đối chiếu bảng ánh xạ ARPAbet → IPA mà không cần tải model. Bảng ánh xạ do app tự viết; app không chạy espeak-ng (GPL-3.0). |
| Model âm vị trong bộ cài: `models/phone-xlsr53-int8/model.int8.onnx` (bản ONNX INT8 do dự án tự xuất và lượng tử từ `facebook/wav2vec2-xlsr-53-espeak-cv-ft`) | Apache-2.0 | Bộ cài kèm `NOTICE-model.txt` (nguồn, bài báo, thay đổi) và toàn văn giấy phép `LICENSE.txt`. Chỉ dùng đúng file đã hiệu chỉnh (mã SHA-256 ghi trong bảng hiệu chỉnh). Model được huấn luyện trên nhãn do espeak-ng tạo ra, nhưng app không kèm và không chạy espeak-ng. |
| Bảng hiệu chỉnh `src/toeic_grader/pronunciation/resources/gop_calibration.json` | Số liệu rút ra từ speechocean762 (CC BY 4.0; J. Zhang và cộng sự, "speechocean762: An Open-Source Non-native English Speech Corpus for Pronunciation Assessment", Interspeech 2021) | Chỉ chứa ngưỡng và tỉ lệ lỗi theo khoảng điểm, không chứa âm thanh hay câu chữ của bộ dữ liệu. Dựng bằng `scripts/pa2_calibrate.py`. |

Không dùng: Praat/parselmouth (GPL), `num2words` (LGPL; app tự viết bộ đọc số), Silero VAD.

## Nội dung đề mẫu

`src/toeic_grader/sample_exams/mock-001` và `writing-001`: văn bản và hình do dự án tự soạn/vẽ, không lấy
từ đề ETS. Rubric Writing (`prompts/rubrics/write_sentence.md`, `respond_email.md`, `opinion_essay.md`) do
dự án tự diễn đạt lại theo hướng dẫn chấm của ETS, không chép nguyên văn.

## Kết luận

- Thành phần LGPL trong app: soxr, libsndfile (đã duyệt).
- FFmpeg trong PyAV có thành phần GPL: kèm theo GPL v3 trong bộ cài, phạm vi phát hành A1 (chỉ bạn và
  người quen, miễn phí).
- Không có thành phần NC nào được nạp; file Silero VAD (NC) bị loại khỏi bộ cài.

Giấy phép của chính dự án chưa chọn, vì còn chờ quyết định có phát hành thương mại hay không (SPEC 14.1).
