# Giấy phép của các thành phần bên thứ ba

Cập nhật: 24/11/2026 (Giai đoạn 1). Lấy từ metadata của các gói đã cài theo `uv.lock`, có kiểm tra tay.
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
| pillow | 13.0.0 | MIT-CMU | vẽ ảnh đề mẫu (`scripts/make_sample_assets.py`) |
| hatchling (build backend) | theo uv | MIT | build |

Công cụ ngoài, không phải dependency Python:
- `ffmpeg`/`ffprobe` (LGPL/GPL tùy bản build): chỉ dùng để tạo video thử trong test, và `validate-test` dùng `ffprobe` nếu máy có sẵn để đọc độ dài video. App không gọi, không phân phối ffmpeg. Không có ffprobe thì bước kiểm tra đó được bỏ qua kèm cảnh báo.
- Chromium của Playwright: chỉ dùng cho test.

## Model weights

Chưa có. faster-whisper và model Whisper sẽ được thêm ở Giai đoạn 2.

## Nội dung đề mẫu

`src/toeic_grader/sample_exams/mock-001`: văn bản và hình do dự án tự soạn/vẽ, không lấy từ đề ETS.

## Kết luận

Không có thành phần GPL, LGPL hay NC trong app.

Giấy phép của chính dự án chưa chọn, vì còn chờ quyết định có phát hành thương mại hay không (SPEC 14.1).
