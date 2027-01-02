# Hợp đồng HTTP API — Máy chủ cục bộ Nhịp (`tools/server.mjs`)

Tài liệu tham chiếu sống (**Normative / Reference**) mô tả toàn bộ endpoint `/api/*` do [`tools/server.mjs`](../tools/server.mjs) phục vụ. Mọi route mới phải được khai báo ở đây (canh tự động bởi `tools/tests/spec.test.mjs` trong kho mã).

## Quy ước bảo vệ dùng chung

- **Địa chỉ:** chỉ nghe `127.0.0.1` (`DEFAULT_PORT = 5180`; dải cổng `5180..5189` do `tools/launch.mjs` dò). Không trả CORS header.
- **Kiểm tra yêu cầu:** `Host` phải là `127.0.0.1`/`localhost` đúng cổng (**421**); `/api/*` từ chối mọi `Origin` lạ và `Origin: null` (**403**); bắt buộc cookie phiên theo cổng `nhip_token_<cổng>` (`HttpOnly; SameSite=Strict`, vẫn nhận tên cũ `nhip_token`; thiếu/sai trả **401**).
- **Chống CSRF:** mọi phương thức ghi (`POST`/`PUT`/`PATCH`/`DELETE`) bắt buộc có header `X-Nhip: 1` (**403** nếu thiếu).
- **Khoá khi tắt ứng dụng:** chỉ sau khi `POST /api/exit` sao lưu xong (`exiter.sealed()`) — trong lúc đang chờ và sao lưu vẫn nhận ghi; `POST /api/shutdown` không đi qua `exiter.run()` nên không khoá — mọi route ghi trả **503**, trừ `/api/shutdown`, `/api/exit`, `/api/ai-soan/dung`, `/api/ai-tim/dung`.
- **Mã lỗi dùng chung:** `readJson` trả **415** (sai `Content-Type`), **413** (quá trần JSON), **400** (JSON hỏng); route hoặc method lạ trả **404**, riêng 6 route `/api/mw`, `/api/mw/audio`, `/api/press`, `/api/news`, `/api/news/status`, `/api/translate` trả **405** khi khác `GET`.

---

## 1. Vòng đời & Sức khoẻ

| Method & Path | Bảo vệ & Giới hạn | Mô tả |
| --- | --- | --- |
| `GET /api/health` | Cookie | Trả `{ ok, app, rev, empty, node }`; trả **503** khi `exiter.sealed()` |
| `POST /api/shutdown` | `X-Nhip: 1` | Tắt Nhịp chạy ẩn; **404** nếu máy chủ phát triển không truyền `onShutdown` |
| `GET /api/exit` | Cookie | Trạng thái quá trình thoát & sao lưu (`exiter.status()`); **404** nếu không truyền `onShutdown` |
| `POST /api/exit` | `X-Nhip: 1`, JSON ≤ 64 KB | Lưu nốt, sao lưu rồi thoát (`{ force?: boolean }`); **404** nếu không truyền `onShutdown`; **500** khi sao lưu lỗi (chưa tắt) |

## 2. Trạng thái, Giao dịch & Sao lưu

| Method & Path | Bảo vệ & Giới hạn | Mô tả |
| --- | --- | --- |
| `GET /api/state` | Cookie | Trả toàn bộ state từ `nhip.db` kèm `X-Rev` và `Server-Timing` (hoặc `{ empty: true }`) |
| `POST /api/tx` | `X-Nhip: 1`, `MAX_TX_JSON = 32 MB` | Áp `ops` nguyên tử (`baseRev`), trả **409 `knownWords-conflict`** khi đụng; phát SSE `change` |
| `POST /api/import` | `X-Nhip: 1`, `MAX_JSON = 256 MB` | Kiểm MIME, sao lưu trước nhập (`du-lieu/sao-luu/`, lỗi trả **500**), nhập state & tệp đính kèm |
| `POST /api/reset` | `X-Nhip: 1`, `MAX_RESET_JSON = 1 MB` | Xoá dữ liệu học (**409** khi bận, **400** nếu chọn xoá `content` trên repo `.git`, **500** nếu sao lưu lỗi) |
| `GET /api/export` | Cookie | Xuất bản sao lưu JSON (`Content-Disposition: attachment`) |
| `GET /api/backup` | Cookie | Trạng thái/lỗi của lần sao lưu tự động gần nhất |
| `POST /api/backup` | `X-Nhip: 1` | Chạy sao lưu hằng ngày ngay; khi lỗi vẫn trả **HTTP 200** kèm `{ ok: false, error }` (client không chỉ nhìn mã HTTP) |
| `GET /api/backup-sync` | Cookie | Đọc cấu hình thư mục sao lưu đám mây cục bộ + gợi ý |
| `POST /api/backup-sync` | `X-Nhip: 1`, JSON ≤ 64 KB | Lưu cấu hình `{ dir, autoDaily, keep }` (kiểm đường dẫn qua `validateSyncDir`) |
| `POST /api/backup-sync/run` | `X-Nhip: 1`, JSON ≤ 64 KB | Chép bản sao lưu sang thư mục đã cấu hình (`runCloudBackup` đồng bộ) |

## 3. Báo thức Windows

| Method & Path | Bảo vệ & Giới hạn | Mô tả |
| --- | --- | --- |
| `GET /api/alarm` | Cookie | Lấy cấu hình & trạng thái báo thức (`?check=1` kiểm lịch) |
| `POST /api/alarm` | `X-Nhip: 1`, JSON ≤ 64 KB | Lưu cấu hình báo thức |
| `POST /api/alarm/test` | `X-Nhip: 1` | Kích hoạt thử cửa sổ báo thức (**409** đang chạy / **429** quá tần suất) |
| `POST /api/alarm/skip` | `X-Nhip: 1`, JSON ≤ 4 KB | Bỏ qua một lượt báo thức |
| `POST /api/alarm/today` | `X-Nhip: 1`, JSON ≤ 4 KB | Đánh dấu/cập nhật trạng thái hôm nay |

## 4. Sự kiện thời gian thực & Tệp đính kèm

| Method & Path | Bảo vệ & Giới hạn | Mô tả |
| --- | --- | --- |
| `GET /api/events` | Cookie, SSE | Luồng sự kiện: `hello`, `change`, `content`, `exiting`, `exit-failed`, `bye` |
| `GET /api/files` | Cookie | Liệt kê metadata tệp đính kèm trong bảng `files` |
| `DELETE /api/files` | `X-Nhip: 1` | Xoá toàn bộ tệp đính kèm |
| `GET/HEAD /api/files/:id` | Cookie, `CSP: sandbox` | Trả tệp (chỉ MIME an toàn mới `inline`; HTML/SVG luôn tải về `attachment`) |
| `PUT /api/files/:id` | `X-Nhip: 1`, `admit` (200 MB / 4 GB media) | Lưu tệp theo luồng vào `du-lieu/tep/` (băm SHA-256; **413** quá cỡ, **507** thiếu chỗ) |
| `DELETE /api/files/:id` | `X-Nhip: 1` | Xoá một tệp đính kèm |

## 5. Từ điển, Báo, Dịch & Ảnh minh hoạ

| Method & Path | Bảo vệ & Giới hạn | Mô tả |
| --- | --- | --- |
| `GET /api/spell` | Cookie, nội bộ | Kiểm chính tả từ (`?w=`) bằng dữ liệu cục bộ |
| `GET /api/ipa` | Cookie, **chưa chặn `online-off` ở server** | Lấy phiên âm Wiktionary (`?w=&pos=&accent=`). *Hiện UI (`word-tools.js`) chỉ kiểm chế độ máy chủ, chưa kiểm `settings.dict.online`; tự tìm khi thêm từ cần `settings.speech.autoIpa` (`vocab.js`).* |
| `GET /api/dict` | Cookie, phản hồi ≤ 8192 byte | Tra offline `data/tu-dien-loi.js` (không nạp `data/tu-dien-vi.js`); phần `vi`/nguồn mạng chỉ chạy khi `?online=1` (không đọc `settings.dict.online`); **400** thiếu `?w=`, **502** lỗi mạng |
| `GET /api/mw` | Cookie, chỉ `GET`, **chưa chặn `online-off` ở server** | Chỉ gọi Merriam-Webster (`www.dictionaryapi.com`) bằng khoá riêng `.mw-key`/`.mw-key.txt`; không có `?w=` trả `{ hasKey }` |
| `GET /api/mw/audio` | Cookie, chỉ `GET`, **chưa chặn `online-off` ở server** | Phát âm thanh RAM-only (≤ 512 KB, TTL 60 s, giữ 10 mục; hỗ trợ `Range`/206/416, `Cache-Control: no-store`) |
| `GET /api/press` | Cookie, chỉ `GET`, **chưa chặn `online-off` ở server** | Trích câu báo GOV.UK (`fetchGovUk`, cache `dict_cache`). *`online()` ở `dict-engine.js` chỉ kiểm chế độ máy chủ và `navigator.onLine`; cổng `settings.dict.online` nằm ở nơi gọi (`lookup-card.js`, `forms.js`) hoặc người học tự bấm.* |
| `GET /api/news` | Cookie, chỉ `GET`, chặn **403 `online-off`** | Câu báo từ `VOA`/`Global Voices`/`Wikinews` (cache `dict_cache`) và `The Guardian` (**RAM-only ≤ 24 giờ**, tối đa 40 mục); yêu cầu `settings.dict.online === true` hoặc `?online=1` |
| `GET /api/news/status` | Cookie, chỉ `GET` | Trạng thái cấu hình nguồn báo (gồm khoá Guardian và cờ `online`) |
| `GET /api/translate` | Cookie, chỉ `GET`, chặn **403 `online-off`** | Dịch MyMemory ẩn danh (≤ 500 UTF-8 byte, không gửi email, cache `dict_cache`); yêu cầu `dict.online` hoặc `?online=1` (**400**, **429**) |
| `GET /api/word-image` | Cookie, **chưa chặn `online-off` ở server** | Tìm ảnh minh hoạ an toàn (Wikimedia Commons; gọi thêm Openverse khi có dưới 3 ứng viên) |
| `POST /api/word-image/pick` | `X-Nhip: 1`, JSON ≤ 64 KB, **chưa chặn `online-off` ở server** | Tải ảnh vào RAM ≤ 150 KB từ Wikimedia Commons hoặc `source: openverse` (kiểm giấy phép PD/CC0/CC BY/CC BY-SA), xoá EXIF, trả `dataUrl` base64 (**không ghi tệp xuống đĩa**) |

## 6. Đề thi, Gói sách & Gói đề

| Method & Path | Bảo vệ & Giới hạn | Mô tả |
| --- | --- | --- |
| `POST /api/mock` | `X-Nhip: 1`, `MAX_MOCK_JSON = 1 MB` | Dựng đề thi thử mới (≤ 400 tệp từ `content/_inbox/`, khoá ≤ 200.000 ký tự; **409 `EXISTS`** nếu trùng buổi/đề) |
| `POST /api/mock/fill` | `X-Nhip: 1`, `MAX_FILL_JSON = 2 MB` | Chỉ điền bổ sung chữ đề (`prompt`/`options`), `transcript`, lời thoại, đoạn văn (`passage`); không đụng đáp án hay `explain` |
| `POST /api/mock/transcribe` | `X-Nhip: 1`, JSON ≤ 8 KB | Máy chủ tự gọi `/api/sw/exam/transcribe-clip` (hàng đợi ≤ 4: **429 `queue_full`**, **409 `busy`/`has_transcript`**, **404**, **422**, **503** `engine_*`, **502** `engine_outdated`/`engine_error`) |
| `POST /api/packs/check` | `X-Nhip: 1`, JSON ≤ 4 MB | Kiểm phiên bản và tính hợp lệ gói đề / gói sách |
| `GET /api/packs/old` | Cookie | Liệt kê các bản cũ được giữ lại sau khi cập nhật gói |
| `POST /api/packs/old` | `X-Nhip: 1`, JSON ≤ 4 KB | Xoá một bản cũ (**409** nếu đang nhập gói) |
| `GET /api/packs/progress` | Cookie | Tiến độ tác vụ nhập gói hiện tại (`packJob`) |
| `POST /api/visual-dict/import` | `X-Nhip: 1`, `VD_ZIP_MAX = 300 MB` | Nhập gói sách Từ điển Hình ảnh (**409** bận, **413** quá cỡ, **507** thiếu chỗ) |
| `POST /api/exam-pack/import` | `X-Nhip: 1`, `EXAM_ZIP_MAX = 2 GB` | Nhập gói đề zip (**409** bận, **413** quá cỡ, **507** thiếu chỗ) |
| `POST /api/exam-pack/export` | `X-Nhip: 1`, JSON ≤ 4 KB | Xuất một buổi đề thành gói zip (**404** thiếu buổi, **409** bận) |
| `GET /api/exam-pack/export` | Cookie, `?t=<token>` | Tải tệp gói đề zip vừa xuất (**404** nếu token sai/hết hạn) |

## 7. Trợ lý AI & Cấu hình MCP

| Method & Path | Bảo vệ & Giới hạn | Mô tả |
| --- | --- | --- |
| `GET /api/setup-ai` | Cookie | Xem kế hoạch cấu hình MCP `nhip` (`setupAi.plan`) |
| `POST /api/setup-ai` | `X-Nhip: 1`, kế thừa `MAX_JSON = 256 MB` | Áp cấu hình MCP cho trợ lý AI trên máy (`setupAi.apply`, có sao lưu) |
| `GET /api/ai-soan` | Cookie | Kiểm trạng thái Claude Code và tác vụ soạn bài |
| `POST /api/ai-soan` | `X-Nhip: 1`, kế thừa `MAX_JSON = 256 MB`, ≤ 10 tệp, ảnh ≤ 10 MB | Nhờ Claude Code soạn bài từ `content/_inbox/` (yêu cầu `consent: true`; thành công **202**, **409** khi đang xoá dữ liệu, đang chạy lượt khác hoặc chưa có Claude Code) |
| `POST /api/ai-soan/dung` | `X-Nhip: 1` | Dừng tác vụ soạn bài đang chạy |
| `GET /api/ai-tim` | Cookie | Kiểm trạng thái Claude Code và tác vụ tìm đề |
| `POST /api/ai-tim` | `X-Nhip: 1`, kế thừa `MAX_JSON = 256 MB` | Nhờ Claude Code tìm gợi ý đề theo phần luyện & mục tiêu (yêu cầu **`consent: true`**, **400** nếu thiếu; thành công **202**, **409** khi đang chạy lượt khác hoặc chưa có Claude Code) |
| `POST /api/ai-tim/dung` | `X-Nhip: 1` | Dừng tác vụ tìm đề đang chạy |

## 8. Hộp thư & Tải lên chia khúc (kiểu tus)

| Method & Path | Bảo vệ & Giới hạn | Mô tả |
| --- | --- | --- |
| `GET /api/inbox` | Cookie | Liệt kê tệp trong `content/_inbox/` qua `content.mjs status` |
| `POST /api/inbox` | `X-Nhip: 1`, `safeName`, `admit` (200 MB / 4 GB media) | Ghi luồng tệp vào `content/_inbox/<YYYY-MM-DD>/` (**413** / **507**) |
| `POST /api/upload` | `X-Nhip: 1`, kế thừa `MAX_JSON = 256 MB`, kiểm ổ ≥ 2× (**507**) | Khởi tạo phiên tải lên chia khúc (**201**, `Location`, `Upload-Offset`) |
| `HEAD /api/upload/:id` | Cookie | Lấy `Upload-Offset` & `Upload-Length` hiện tại |
| `PATCH /api/upload/:id` | `X-Nhip: 1`, `application/offset+octet-stream` | Nối khúc byte kế tiếp (**204**, **409** lệch offset, **413**, **415**, **503** vượt `maxActive`, **507** thiếu chỗ) |
| `DELETE /api/upload/:id` | `X-Nhip: 1` | Huỷ phiên tải lên dở dang |
| `POST /api/upload/:id/finish` | `X-Nhip: 1` | Hoàn tất & chuyển tệp vào đích (`files` hoặc `inbox`) |

## 9. Nói & Viết (Proxy sang `engine/`)

| Method & Path | Bảo vệ & Giới hạn | Mô tả |
| --- | --- | --- |
| `GET /api/sw-status` | Cookie | Trạng thái tiến trình con `engine/` (trả header `X-Nhip-Server: 1`; không tự bật khi đang xoá/tắt) |
| `POST /api/sw-restart` | `X-Nhip: 1` | Khởi động lại `engine/` (**409** nếu đang cài yt-dlp, xoá dữ liệu hoặc bận chấm) |
| `POST /api/sw-youtube-setup` | `X-Nhip: 1` | Cài/cập nhật trình tải YouTube của bộ máy (**409** khi đang xoá dữ liệu) |
| `ALL /api/sw` & `/api/sw/*` | Cookie + `X-Nhip` (khi ghi) + allowlist `FORWARD` (`content-type`, `content-length`, `range`, `if-range`, `accept`) + `X-Engine-Key` | Proxy sang FastAPI `engine/` (**400** lỗi `%xx`, **502**/**504** lỗi phản hồi/hết giờ, **503** chưa sẵn sàng); chặn cứng `/api/sw/exam/transcribe-clip` kể cả dạng `%xx` (**404**) |
