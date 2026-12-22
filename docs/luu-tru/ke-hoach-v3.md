# Kế hoạch v3: từ điển và phiên âm chuẩn, nghe chép chính tả (kể cả video kèm phụ đề), đề thi thử trên máy

**Trạng thái:** gần xong (cập nhật 2026-10-03). Đã vào `main`: PR #1–#3 (đợt 0, B1, C1, A1 + A2, B2, C2, B3, C3) và PR #4 (hướng dẫn người học, thử đầu cuối trong Chromium, `mock fill` mở rộng, sửa lỗi phòng thi, tiếp tục tải tệp lớn, trình gỡ cài đặt, eval với agent thật, `verify` đối chiếu lời thoại, `read` với Poppler, tra nhanh Merriam-Webster). PR #5: tinh chỉnh giao diện toàn ứng dụng, workflow Windows lên action mới, mini test và đề có cấu trúc riêng, nhập bảng đề trên trang và qua MCP, `read` ghép trang hai cột với Poppler. Còn lại: thử tay trên máy Windows của người học, việc cần mạng thường, A3 **[chờ chọn]**. **Agent tiếp tục: đọc mục 0 trước**, phần còn lại của tệp là đặc tả gốc (giữ nguyên để đối chiếu). Kế hoạch đi kèm `docs/ADR-005-tu-dien-chep-chinh-ta-de-thi.md`.

**Năm yêu cầu của người học, gom thành bốn mảng và một nền tảng chung:**

| Mảng | Yêu cầu | Kết quả cuối |
| --- | --- | --- |
| **A. Từ điển và phiên âm** | thêm từ bớt thủ công; đủ nghĩa theo từ loại, số nhiều, đồng nghĩa, collocation; **phiên âm chuẩn xác** | nút "Tra từ điển" và lệnh `dict` điền khối `dict` có nhãn nguồn; phiên âm theo một quy ước thống nhất, kiểm chéo với nguồn độc lập (CMUdict, Britfone), cờ khi chưa chắc |
| **B. Nghe chép chính tả** | chép từ âm thanh lớp, giọng máy, **video kèm phụ đề tải lên**, YouTube; tự tạo bài, có trợ lý hỗ trợ | màn `#/dictation/:id`; trang "Tạo bài chép chính tả" nhận video + phụ đề mọi chuẩn phổ biến; lệnh và công cụ MCP để trợ lý làm giàu bài |
| **C. Đề thi thử trên máy** | giống giao diện thi máy của IIG; đưa đề và tệp nghe vào thuận tiện | màn `#/exam/:id` hai chế độ Thi thật, Luyện; phiếu trả lời hoặc đề đầy đủ; trang "Tạo đề thi thử", lệnh `mock` |
| **D. Nền tảng chung** | (phát sinh từ A–C) | máy chủ phục vụ và nhận tệp lớn theo luồng (`Range`, tải lên không đệm); bản dữ liệu 4; schema nội dung mở rộng; quy trình agent, eval, hướng dẫn |

Mỗi mảng dưới đây có: phạm vi, mô hình dữ liệu, mô-đun và tệp, thuật toán, màn hình, quy trình agent, kiểm thử, tiêu chí nghiệm thu, rủi ro. Ước lượng là ngày làm việc của trợ lý (viết mã, test, tài liệu) cộng thời gian người học thử trên máy thật.

---

## 0. Tiến độ, tồn đọng và cách tiếp tục (cập nhật 2026-10-03)

Mục này viết cho agent tiếp quản. Mọi điều dưới đây đã được kiểm chứng trên nhánh `claude/practical-lovelace-lhzaqy` (PR #1–#4 đã vào `main`; PR #5: giao diện và phần hoàn thiện cuối).

### 0.1 Đã làm, nằm ở đâu

| Đợt | Trạng thái | Mã chính | Lệnh, công cụ | Test |
| --- | --- | --- | --- | --- |
| 0a Máy chủ tệp lớn (§2.1) | xong | `tools/lib/stream.mjs` (Range, tải lên theo luồng, phiên tải chia khúc kiểu tus), `tools/server.mjs` (`/api/files/:id` GET/HEAD Range, `PUT` luồng, `/api/upload`…), `js/core/upload.js` (`TA.upload.send`, XHR, ≤ 16 MB một lần, lớn hơn thì chia khúc và tiếp tục được), `js/features/upload.js` | — | `tools/tests/server-files.test.mjs` |
| 0b Bản dữ liệu 4, schema (§2.2, §2.3) | xong | `js/core/store.js` (`SCHEMA = 4`, `dictations[]`, `settings.dictation/exam/dict`), `js/domain/dictations.js` (`TA.dictations`), `js/domain/content-sync.js` (khoá `d:<thư mục>:<id>`, giữ `progress`/`overrides`), `tools/lib/db.mjs` (bảng `dictations`), `content/schema/session.schema.json` (`vocab[].dict`, `ipa2`, `exercises[].exam`, `dictations[]`), `tools/lib/content.mjs` (validator) | `list`, `status` đếm bài chép | `tools/tests/data-v4.test.mjs`; mẫu `content/examples/2026-10-09-vi-du-chep-chinh-ta/`, `2026-10-12-vi-du-de-thi-thu/` |
| B1 Chép chính tả lõi (§B1) | xong | `js/domain/dictation-engine.js` (`TA.dictation`: `normalize`, `alignWords`, `score`, `compare`, `splitSentences`, `segmentsFromTranscript`, `silenceBoundaries`, `fitBoundaries`, `refineSegments`, `hintsFor`, `maskForMode`, `schedule`, `PARAMS`), `js/features/dictation.js` (`#/dictation`, `#/dictation/:id?i=`, widget trang chủ, lệnh Ctrl K), `js/features/session/dictation.js` (tab buổi học, nút "Tạo bài chép"), `css/dictation.css`, `tools/lib/dictation.mjs`, `tools/lib/media-info.mjs` (thời lượng WAV/MP3/MP4/FLAC), `tools/lib/domain-loader.mjs` (`loadDomain()`: nạp mã trình duyệt vào Node, dùng chung thay vì viết bản thứ hai) | `dictation new <session-id> --from <exercise-id> [--group] [--tach-khoang-lang] [--duration] [--dry-run] [--overwrite]` | `tools/tests/dictation.test.mjs`; quy trình `docs/agent/chep-chinh-ta.md` |
| C1 Phòng thi (§C1) | xong | `js/domain/exam.js` (`TA.exam`: máy trạng thái, `examRun` lưu trong bài, `listeningPlan` hai dạng: băng liền + `cues`, hoặc "clips" theo `audio` từng câu/đoạn; đoạn `directions-1…4` là băng hướng dẫn), `js/features/exam.js` (`#/exam/:id`, Thi thật/Luyện, phiếu trả lời + đề in, Review, Mark, đếm ngược, tự nộp), `js/domain/exercises.js` (chấm dùng chung `applyMistakes`, `voidMistakes`, `scoreOf`, `regrade`), `js/domain/toeic.js` (`partOfNo`, `SCALE_TABLES['pltmax-2024']`, `estimateScaled`, `estimateSection`), `css/exam.css`, nút "Vào phòng thi" ở `practice.js` và tab bài tập, mục Cài đặt → Thi thử; đường mở bài dùng chung `TA.exam.routeFor`/`examFirst` (trang chủ, Ctrl K, Sổ lỗi sai, Bài tập, tab bài tập, bảng kết quả của bài, thông báo đáp án mới: đề thi thử → `#/exam`); làm đề thi thử từng câu ở `#/quiz` ghi điểm ước tính (`TA.exam.recordEstimate`, khối `estimate` của lần làm; "Chấm lại" tính lại qua `rescore`) | — | `tools/tests/exam.test.mjs`, `exam-stats.test.mjs` |
| C3 Hoàn thiện phòng thi, phía ứng dụng (§C3) | **xong** (2026-10-03 sửa tua băng khi thao tác tay ở Luyện; mini test xong, xem dòng "Mini test" bên dưới) | `js/domain/exam.js`: `currentCue`, `playingIdxs` (câu băng đang đọc theo mốc; màn ba câu một mốc thì cả đoạn), `timing` (thời gian từng câu theo mốc chọn đáp án, theo Part, câu lâu nhất, câu trả lời phút cuối `LAST_MINUTE` 120 s, câu bỏ trống, phần đọc so với giới hạn), `compare`, `scoreTimeline`, `estimateOf` (so với lần trước của đề, điểm thi thử theo thời gian; đọc thẳng từ `attempts` vốn giữ mọi lần làm, không thêm vùng dữ liệu, không đổi `SCHEMA`); `js/features/exam.js`: thuộc tính `data-playing` trên phiếu trả lời và màn ba câu, phiếu cuộn theo băng, dòng trạng thái "Đang phát · câu N"; màn kết quả thêm thẻ Thời gian, So với lần trước, Điểm thi thử theo thời gian (`TA.viz.line`), tính một lần rồi ghi nhớ (`resultStats`); `css/exam.css`, token `--exam-playing`, `--exam-playing-soft` | — | `tools/tests/exam-stats.test.mjs` |
| A1 + A2 Từ điển, phiên âm (§A1, §A2) | xong | `tools/dict-build.mjs` → `data/tu-dien-loi.js` (3,6 MB, 11.420 từ, **commit sẵn**, dựng tất định) + `data/tu-dien-loi.NOTICE.md`; `tools/lib/dict-core.mjs`, `dict.mjs` (`mergeDict`, đọc Wiktionary, vi.wiktionary, Datamuse), `dict-online.mjs`; `tools/lib/ipa.mjs` (quy ước kiểu OALD, `validateIpa`, `crossCheck` với CMUdict và Britfone, `ipa2`); `js/domain/dict.js` (`TA.dict`: `ensureCore` chèn `<script>` lười, `lookupCore`, `fromCore`, `checkIpa`), `js/features/shared/dict-view.js`, nút "Tra từ điển" trong `forms.js`, huy hiệu phiên âm, nhãn CEFR, Cài đặt → Từ điển, trang Nguồn; máy chủ `GET /api/dict?w=&pos=&online=0|1` (đệm SQLite `dict_cache` 180 ngày); `tools/package.mjs` cho phép đúng hai tệp trong `data/` | `dict <session-id> [--online] [--dry-run] [--overwrite] [--word X]`; `ipa … [--strict] [--overwrite]`; MCP `nhip_lookup_word` | `tools/tests/dict.test.mjs`, `dict-app.test.mjs`, `words.test.mjs`, `ipa-gold.test.mjs` |
| B2 Video kèm phụ đề (§B2) | **xong** (eval S13; thử Chromium 2026-10-03; còn thử MP4 H.264 trên Chrome, Edge thật) | `js/domain/subtitles.js` (`TA.subtitles`: `detect`, `decode` (bảng cp1252 riêng), `parse` 15 định dạng, `load`, `shift`, `clean`, `toSentences`, `group`, `difficulty`, `fromPaste`, `toVtt`, `analyze`), `js/features/dictation-new.js` (`#/dictation/new`, 4 bước, `TA.dictationNew`; "Nhờ trợ lý làm giàu" chép vào `content/_inbox/<ngày>/` với `_meta.json kind dictation`), phát video trong `js/features/dictation.js` (`fileId` → `/api/files/<id>` hoặc blob IndexedDB, hình ẩn mặc định, `<track>` sau khi kiểm tra, dịch mốc ± giây), `tools/lib/dictation.mjs` (import, check), `tools/lib/provenance.mjs` (verify đối chiếu `text` với phụ đề gốc trong `tai-lieu/<id>/phu-de/`), `.gitignore` `tai-lieu/**/video/` | `dictation import <id> <video> <phụ đề|-> [--group] [--min-words] [--select] [--offset] [--fps] [--duration] [--title] [--slug] [--no-copy] [--dry-run] [--json]`, `dictation check <id>`; MCP `nhip_create_dictation`, `nhip_save_draft` nhận `dictations` (không đổi `text`, mốc, media đã có) | `tools/tests/subtitles.test.mjs` (36), `dictation-import.test.mjs` (27) |
| C2 Đưa đề vào (§C2) | **xong** (2026-10-03 thêm `mock fill` lời thoại Part 3–4 và đoạn kép Part 7; việc nhỏ ở 0.2) | `tools/lib/mock.mjs` (`createMock`, `importMock`, `fillMock`, `audioMock`, `cuesMock`, `MockError`), `tools/lib/mock-parse.mjs` (`parseQuestionBlocks`, `parsePassagesReport`, CSV, Aiken, GIFT), `tools/lib/mock-cues.mjs` (mốc câu từ khoảng lặng, hàm thuần), `tools/server.mjs` (`POST /api/mock`: tệp chỉ trong `content/_inbox/`, thân ≤ 1 MB, 400/409/413/415), `js/features/mock-new.js` (`#/mock/new`, 4 bước, Nhip.cmd; `file://` hiện lệnh tương đương), nút ở `practice.js`, Ctrl K; băng theo Part `exam.listening.tapes` (schema, validator `checkTapes`, `TA.exam.listeningPlan` kind `tapes`, trình phát nối băng); quy ước tên tệp `TA.exam.fileKind/arrangeAudio/arrangeImages`; `docs/agent/de-thi.md`, mẫu `docs/mau/de-thi.csv|.xlsx` | `mock new --date … --title … --audio <tệp…> [--pdf] [--image <tệp…>] [--key <tệp|->] [--parts L|R|full] [--session] [--slug] [--dry-run] [--json]`, `mock import <tệp>`, `mock fill <id> <exercise-id> <tệp.md|->`, `mock audio <id> <exercise-id> <tệp…> [--overwrite]`, `mock cues <id> <exercise-id> [--tape] [--min-silence] [--skip-intro]`; MCP `nhip_create_mock`, `nhip_fill_mock` | `tools/tests/mock.test.mjs` (35), `mock-audio.test.mjs` (12), `exam-tapes.test.mjs` (11); eval S14 (`golden/de-thi-thu/`, 17 lỗi cố ý, `selftest` ✔) |
| B3 YouTube nhúng (§B3, chỉ Nhip.cmd) | **xong** (chưa thử với mạng, trình duyệt thật) | `js/features/dictation-youtube.js` (`TA.dictationYoutube`: iframe youtube-nocookie `enablejsapi=1&origin=…`, điều khiển bằng postMessage, **không** nạp `iframe_api`; bắt tay "listening" tới khi onReady, quá 10 s báo lỗi; infoDelivery, onStateChange, onError 2/5/100/101/150/153; dừng ở cuối câu theo currentTime + hẹn giờ; tốc độ theo `availablePlaybackRates`; xin phép `settings.dictation.youtubeConsent`; iframe giữ qua lần vẽ lại bằng `moveBefore`), `js/domain/dictations.js` (`youtubeId`: địa chỉ → mã 11 ký tự), `js/domain/subtitles.js` (bảng "Show transcript": `m:ss`, `h:mm:ss`, dòng đọc mốc; `.txt` lưu lại cũng nhận), `js/features/dictation.js` (bài `media.videoId`: khung nhúng, chép, nhích mốc, Đánh dấu câu; không có Ẩn hình, `<track>`), `js/features/dictation-new.js` (thẻ "Từ YouTube"; Nhờ trợ lý chỉ gửi mã + lời thoại), Cài đặt → Chép chính tả, `content/schema` + validator (`"source": "youtube"`, `"media": { "videoId" }`, `youtubeId` cũ vẫn nhận), mẫu `2026-10-09-vi-du-chep-chinh-ta` (mã giả `VIDUMAU0001`) | `dictation import <id> --youtube <địa chỉ\|mã> <lời thoại\|->`, `dictation check` in mã video | `tools/tests/dictation-youtube.test.mjs` (14) |
| A3 gói từ điển đầy đủ | chưa làm (**[chờ chọn]**) | | | |
| Tài liệu người học, AGENTS.md, skill, eval S13–S15, kiểm đóng gói | **xong** (2026-10-03) | `huong-dan.html` (mục Từ điển, Nghe chép chính tả, Phòng thi và đề thi thử, bảng tính năng cần Nhip.cmd, cài đặt từng bước cho người không rành kỹ thuật), `README.md`; `tools/package.mjs` (`Go-cai-dat-Nhip.cmd` hai giai đoạn, `--yes`) | workflow "Đóng gói Windows" chạy tay ở tab Actions | eval S1, S4, S13, S14, S15 chạy với agent thật (0.3); CI Windows: `check` đạt, gói 295 tệp, 37,8 MB (lần chạy 5) |
| Tồn đọng 3, 4, 6, 7 của bản 0.2 trước (2026-10-03) | **xong** (PR #4) | `tools/lib/provenance.mjs` (`verify` đối chiếu `questions[].transcript` với tệp gốc, kể cả tệp `--no-resource`), `tools/lib/mock-parse.mjs` (bài nói Part 4 không nhãn, tiêu đề dính liền lượt đầu), `tools/lib/pdf.mjs` (đường lùi Poppler: không dựng bảng, cờ `NO_TABLE`; `pdftotextVersion` nhớ theo từng tệp thực thi), `js/features/exam.js` (`patchCurrent` vẽ lại `.exam-bar` bằng `barView`) | `verify`, `mock fill`, `read` | `provenance.test.mjs` (7), `mock-fill.test.mjs` (6 mới), `extract.test.mjs`, `exam-sheet-bar.test.mjs` (3) |
| Tra nhanh Merriam-Webster (yêu cầu thêm 2026-10-03) | **xong** (PR #4) | `js/features/mw.js` (`TA.mw`: nút nổi kéo thả bám mép, ô tra kèm từ tra gần đây, biểu tượng cạnh 1–4 từ tiếng Anh vừa bôi đen, mở trang thật trong cửa sổ nhỏ `nhip-mw` 520 × 720 dùng lại được, bị chặn cửa sổ bật lên thì mở tab mới), `css/mw.css` (sau `dict.css`), nút "Merriam-Webster" ở thẻ từ điển và chi tiết từ (`dict-view.js` gọi `TA.mw.button`, `TA.mw.row`), `palette.js` nhận `hidden()`, `settings.mw = { fab, selection, site }` (chuẩn hoá trong `store.js`, không đổi `SCHEMA`), Cài đặt → Tra nhanh Merriam-Webster, `huong-dan.html#tra-nhanh-mw` | phím Alt M, lệnh Ctrl K "Tra Merriam-Webster" | `tools/tests/mw.test.mjs` (35, DOM giả) |
| Tinh chỉnh giao diện toàn ứng dụng (2026-10-03) | **xong** (PR #5) | `css/tokens.css` (chữ ngữ nghĩa ≥ 4,5:1 trên mọi bề mặt ở cả hai chế độ, token lớp phủ `--scrim`, `--shade`, `--btn-shine`, `--paper`, `--chevron`, `--track`, lịch nhiệt mới), màu cứng trong `css/*.css` thành token, vùng bấm ≥ 24 px, vòng focus không bị cắt, trang mới (chép chính tả, phòng thi, tạo đề) cùng quy ước với trang cũ, bảng thành thẻ ở 375 px (`table--cards`), `card--roomy`, biểu đồ (`js/core/charts.js`: nhãn mục tiêu trong vùng vẽ, lịch nhiệt co giãn), danh sách tệp không cắt dòng phụ; quy ước ghi ở `docs/agent/sua-ma.md` mục Giao diện | — | `tools/tests/ui-polish.test.mjs` (9, gồm tính tương phản thật) |
| Mini test, đề có cấu trúc riêng, nhập bảng đề trên trang và qua MCP, `read` hai cột với Poppler (2026-10-03) | **xong** (PR #5) | `js/domain/exam.js` (`TA.exam.MINI`, `parseCau`: trang và `tools/` dùng chung qua `domain-loader`), `tools/lib/mock.mjs` (`createMock` nhận `parts: 'mini'`, `cau`, `docPhut`, `inputWithin`, `rejectOrphans`; `TABLE_MAX_BYTES` 8 MB, trần giải nén XLSX riêng), `tools/server.mjs` (`POST /api/mock` nhận `cau`, `docPhut`, `files[].role: "table"` → `importMock`; phục vụ thêm đúng `docs/mau/de-thi.csv|xlsx`), `tools/mcp-server.mjs` (`nhip_create_mock`: `parts: "mini"`, `cau`, `docPhut`, `table`), `js/features/mock-new.js` (lựa chọn "Mini test (100 câu, khoảng 60 phút)", mục "Cấu trúc riêng", thả bảng đề ở bước 2 và đọc thử ngay), `tools/lib/pdf.mjs` (`mergeColumns`: Poppler không có `-table` thì đọc thêm `-layout`, ghép cột trái trước cột phải, cờ `TWO_COLUMNS`) | `mock new --parts mini`, `--cau <dải>`, `--doc-phut <phút>`; `mock import … --doc-phut`; MCP `nhip_create_mock` với `table` | `mock.test.mjs` (+17), `exam-mini.test.mjs` (5), `extract.test.mjs` (+7) |

### 0.2 Còn lại, theo thứ tự nên làm

Mục đã xong của các bản trước được gỡ khỏi danh sách (xem bảng 0.1, 0.4). Mỗi dòng: việc, nơi sửa, điều kiện xong.

1. **Thử tay trên máy Windows của người học** (môi trường agent không làm được): cài từ tệp zip (tệp tải về của lần chạy workflow "Đóng gói Windows", hoặc Releases khi gắn tag `v*`), mở bằng lối tắt; phát MP4 H.264 + AAC và phụ đề `<track>` trên Chrome, Edge (Chromium của Playwright không giải mã H.264 nên chỉ kiểm được đường báo lỗi); YouTube với mạng thật (bắt tay postMessage, dừng ở cuối câu, video cấm nhúng 101/150, lỗi 153, Firefox tải lại iframe mỗi lần vẽ); tra nhanh Merriam-Webster (cửa sổ nhỏ dùng lại ở lần tra sau, trình duyệt chặn cửa sổ bật lên thì mở tab mới); giao diện trên màn hình thật (độ sáng, chữ nhỏ ở 125 %, 150 %); tải tệp lớn bị ngắt rồi chọn lại để gửi tiếp; gỡ bằng `Go-cai-dat-Nhip.cmd` (đã có test chạy thật bằng `cmd.exe` trên CI).
2. **Cần mạng thường** (bị chặn trong môi trường agent): lõi từ điển thêm TSL, NGSL, BSL, NAWL (`node tools/dict-build.mjs`, mục tiêu ≤ 5 MB, commit lại `data/tu-dien-loi.js` + NOTICE); thay fixture Wiktionary, vi.wiktionary, Datamuse tự dựng trong `tools/tests/fixtures/dict/` bằng trang thật (giữ giấy phép CC BY-SA).
3. **[chờ chọn] A3 gói từ điển offline đầy đủ** (§A3): mặc định vẫn **chưa làm**. Lý do: lõi offline (11.420 từ) cộng tra trực tuyến từng từ khi người học đồng ý đã đủ cho từ vựng TOEIC; tệp đầy đủ 15–35 MB không commit được nên mỗi máy phải tự dựng (cần mạng, tải 119 MiB đến 3 GB); thêm một giấy phép CC BY-SA riêng phải theo dõi. Làm khi người học muốn tra nghĩa hoàn toàn không mạng.
4. **Giới hạn đã biết, chấp nhận** (chỉ sửa khi người học gặp): phiếu trả lời tạo lại ô Volume khi băng chuyển câu nên kéo thanh âm lượng đúng lúc đó bị ngắt; ở 1024 px thanh Luyện xuống hai dòng; `mock fill --overwrite` là toàn cục; hội thoại Part 3 không nhãn người nói không gán (cố ý, dễ lẫn lượt); trang Tạo đề thi thử không tự mở phòng thi sau khi tạo (cố ý: còn thông tin "khoá đến sau"); tên tệp `track-02`, `Test_1_07`, `bai 2` không nhận (cố ý: dừng và hỏi); `nhip_create_dictation` chưa nhận YouTube (MCP dùng `nhip_save_draft`). Mini test: đề đánh số lại 1–N không đoán Part (▲, hỏi số của đề gốc hoặc `mock import` có cột `part`); khoá 1…N cho đề giữ số đề gốc bị từ chối (cố ý: không biết khoá theo số đề gốc hay thứ tự; dùng số đề gốc hoặc `answers --by-position`). Nhập bảng trên trang: cột `audio`, `image` chỉ dùng tệp đã thả trong hộp thư, bảng có các cột này mà thả thêm tệp nghe, ảnh riêng thì báo "chọn một"; tệp chữ `.txt`, `.md`, `.csv` là bảng hay khoá do trang đoán theo nội dung (sai thì máy chủ báo lỗi, không ghi gì). `read` với Poppler: quy tắc đuôi vùng hai cột là heuristic; bảng hai cột chữ dài có thể bị nhận là hai cột (cờ `TWO_COLUMNS` nhắc đối chiếu, xpdf cũng vậy).

### 0.3 Cách tiếp tục (quy trình đã dùng, nên giữ)

- **Nhánh và kiểm tra.** Làm trên `claude/practical-lovelace-lhzaqy` hoặc nhánh mới từ `main`. Trước khi báo xong: `npm run check` phải đạt trọn (dòng cuối `✔ check đạt`). Test bỏ qua kèm lý do là bình thường: máy Linux có `pdftotext` bản Poppler thì năm test PDF bỏ qua, test chỉ Windows, bộ vàng phiên âm riêng, máy không có ffmpeg. Không còn danh sách "test trượt do môi trường". `node tools/content.mjs validate --examples` 0 lỗi 0 lưu ý, `node tools/evals/grade.mjs selftest` ✔.
- **Kiểm trên Windows:** tab Actions → "Đóng gói Windows" → Run workflow trên nhánh (chạy tay chỉ tạo tệp tải về, không phát hành); agent làm được qua công cụ GitHub (`actions_run_trigger` phương thức `run_workflow`, rồi đọc `actions_list`, `get_job_logs`). Lần chạy 2026-10-03: lần 2 `check` 622/630 đạt, 8 bỏ qua, có test chạy thật trình gỡ bằng `cmd.exe`; lần 1 trượt vì hẹn giờ của màn chép chính tả chạy sau khi rời màn (đã sửa, `19ebdf4`); lần 3–7 đạt; lần 7 (sau khi gộp mini test, nhập bảng, `read` hai cột): `check` 708/722 đạt, 14 bỏ qua có lý do (máy CI không có ffmpeg; test chỉ cho Poppler bỏ qua vì máy có xpdf, còn test xpdf thì chạy), gói `Nhip-1.0.0-windows-x64.zip` 297 tệp, 37,9 MB. Workflow dùng `actions/checkout@v5`, `setup-node@v5`, `upload-artifact@v6` (bản v4, và `upload-artifact@v5`, còn chạy trên Node 20 đã ngừng hỗ trợ).
- **Eval với agent thật** (sau khi sửa `AGENTS.md`, `docs/agent/`, skill, `tools/`): `node tools/evals/grade.mjs setup <mã> <thư mục>` (thư mục tạm nào cũng được, bộ test chạy sạch trong bản sao), giao agent con chỉ đường dẫn bản sao và lời nhắc (`grade.mjs prompt <mã>`; xem `tools/evals/README.md` mục "Chạy bằng agent con"), chấm bằng `grade.mjs <mã> <thư mục>`; trượt thì sửa harness rồi chạy lại đúng kịch bản đó. Kết quả 2026-10-03 với Sonnet: S1 15/15, S4 12/12, S14 16/16, S15 10/10 (sau khi sửa bộ chấm theo cách lệnh `dict` lọc nghĩa theo `pos`), S13 14/15 (tài liệu thiếu quy tắc nhãn `tro-ly`, đã sửa; lần 2 đạt 15/15, và vì bộ test chạy sạch trong bản sao nên lượt đó chỉ tốn khoảng 179 nghìn token, 8 phút, so với 242 nghìn token, 20 phút ở lần đầu). Sau khi gộp mini test và nhập bảng: S14 chạy lại đạt 16/16 (khoảng 157 nghìn token, 5,5 phút). Chi phí khoảng 150–350 nghìn token mỗi kịch bản.
- **Thử trình duyệt thật:** môi trường agent đám mây có Playwright toàn cục (`require('playwright')` chạy từ `.tmp/`) và ffmpeg (libx264, aac) để sinh video, âm thanh thử; script để ngoài repo (không thêm dependency).
- **Chia việc song song.** Mỗi mảng một agent trong git worktree riêng; worktree được tạo từ commit cũ nên câu đầu của mọi đề bài là `git reset --hard <nhánh chính>`; agent commit trên nhánh worktree, không push; người điều phối review diff (ưu tiên: gọi mạng, đường dẫn tệp, kiểm tra Host/Origin, bịa dữ liệu), gộp `git merge --no-ff`, chạy lại `npm run check`, `validate --examples`, push, rồi `git worktree remove --force`.
- **Tệp dùng chung hay xung đột, cách gộp đã chốt.** `index.html`: thứ tự stylesheet `pages.css → dict.css → exam.css → dictation.css` (hai test kiểm thứ tự), script domain mới và feature mới chỉ **thêm vào cuối** nhóm; `tools/test.mjs`: `FILES` một dòng, test của mảng mới đặt ở `tools/tests/<mảng>.test.mjs` (được `tools/check.mjs` tự nhặt); `tools/content.mjs`: `BOOL_FLAGS` hợp nhất, một `case` mỗi lệnh; `js/features/settings.js`: mỗi mảng một hàm mục riêng (`examSettings`, `dictSection`) gọi lần lượt trong `render`. Khi gộp hai nhánh cùng thêm một `test(...)` ở cuối tệp, kiểm tra dấu `});` đóng khối trước khối kế (đã dính một lần).
- **Quy ước mã** không đổi: script cổ điển trên `window.TA`, không ES modules trong `js/`, không dependency, màu chỉ từ `css/tokens.css`, tiếng Việt có dấu NFC, không bịa đáp án hay phiên âm, mạng chỉ qua `tools/lib/wikimedia.mjs` (`ALLOWED_HOSTS`, 10 yêu cầu/phút) và chỉ khi người học đồng ý, máy chủ chỉ 127.0.0.1.
- **Mô hình:** việc mới giao Sonnet, lỗi thiết kế khó giao Opus (phase 2026-10-03: lỗi tua băng phòng thi), người điều phối review, gộp và sửa nhỏ trực tiếp khi rẻ hơn mở agent mới; nhờ lại agent cũ (còn ngữ cảnh) cho việc tiếp nối; eval với agent thật chạy một lần trên bản đã gộp.

### 0.4 Quyết định đã chốt trong lúc làm (khác hoặc cụ thể hơn đặc tả)

- C1: câu bỏ trống lưu `chosen: -1`, tính sai và vào Sổ lỗi sai (loại "thiếu thời gian" với câu đọc) để "Chấm lại" của quiz khớp; đề dưới 100 câu mỗi phần quy theo tỉ lệ ra thang 100 rồi tra bảng, giao diện ghi rõ; mốc Reading 95 câu làm tròn 483 → 485; `settings.exam.strict` = chế độ mặc định khi vào phòng thi, Thi thật luôn theo `exam.rules`; đề có hai phần thì hỏi dự đoán tổng điểm 10–990 (`predictedScore`), `predicted` vẫn là %; Luyện có màn đáp án sau mỗi Part và phím S "chắc chắn"; `content-sync` không gỡ bài có `examRun`.
- B1: Part 2 mỗi câu một bài chép, mỗi lượt đọc một câu; hiện đáp án tính 0 điểm và xếp lại; nghe chậm tính là gợi ý; CLI ghi `confidence` từng câu và in ▲, không ghi `flags` của buổi; `dueSegments`: dưới 0,8 đến hạn sau 1 ngày, 0,8–0,95 sau 3 ngày, từ 0,95 là xong.
- A: thêm `level.gb` (hạng Google Books) vào schema và validator; không có `pr.wn` vì WNDB không có phiên âm; nhân chứng kiểm chéo chỉ CMUdict (Mỹ) và Britfone (Anh), giọng kia khớp cũng tính (sách in giọng Anh); `nhip_lookup_word` không nằm trong danh sách cho phép sẵn của `.claude/settings.json` (công cụ có thể gọi mạng, để hỏi).
- Gộp: nhánh `claude/practical-lovelace-lhzaqy` được fast-forward lên `main` sau PR #1; commit sau đó là phase mới, cần PR mới.
- `mock fill` (2026-10-03): lời thoại Part 3–4 vào `questions[].transcript` của từng câu trong khối (không tạo đoạn rỗng, đoạn có sẵn từ `mock audio` giữ nguyên); đoạn kép, đoạn ba Part 7 là một passage, `text` gồm `### Văn bản k: tên` cách nhau bằng `---`; không chắc (số câu lệch, khối trùng, thiếu nhãn người nói) thì cảnh báo, không gán.
- Phòng thi (2026-10-03): `TA.exam.screenPlace`, `navAudio` là quy tắc chung khi thao tác tay ở Luyện (Next, Back, bấm số câu, Tiếp tục sau màn đáp án Part, Nghe lại): `tapes` Directions Part k = đầu băng Part k; `clips` đoạn `directions-k`, không có thì đoạn đầu của Part; `track` mốc câu đầu của Part. Băng đang dừng chỉ đặt chỗ; `hold` chặn băng kéo con trỏ về màn cũ; Thi thật không đổi. Điều khiển nghe (Dừng, Nghe lại, Lùi 5 giây) nằm trên thanh công cụ.
- Từ điển (2026-10-03): nghĩa chỉ có tiếng Anh gắn nhãn "tiếng Anh", chỉ điền vào ô Nghĩa khi ô trống; nghĩa tiếng Việt thay chữ người học gõ thì vẫn hỏi. Trang `#/nguon` tên "Nguồn và giấy phép".
- Tải tệp lớn (2026-10-03): phiên chia khúc nhớ trong `localStorage` khoá `nhip-toeic:uploads` (24 giờ; theo tên, cỡ, `lastModified`, đích gửi); chọn lại đúng tệp thì hỏi vị trí bằng `HEAD` rồi gửi tiếp; 404 thì gửi lại từ đầu.
- Gói (2026-10-03): `Go-cai-dat-Nhip.cmd` chạy hai giai đoạn (chép chính nó, `node.exe`, `install.mjs` sang `%TEMP%` rồi chạy bản sao, bản sao gỡ, `pause`, tự xoá); `--yes` bỏ câu hỏi (chạy tự động); `NHIP_LNK_DIRS` thay thư mục lối tắt khi test.
- Harness (2026-10-03): test chép `tools/` vào dự án tạm lọc theo đường dẫn tương đối (dự án nằm dưới thư mục tên `evals`, `tests` vẫn chạy); `check.mjs` ép `--test-reporter=spec` khi thu đầu ra; `pdftotextVariant()` phân biệt xpdf và Poppler; test cần `tools/evals/` bỏ qua kèm lý do trong bản sao eval; tệp "ngoài dự án" của test đặt ngoài cả thư mục tạm của CLI; bộ chấm S15: từ đã ghi `pos` đúng nghĩa của giáo viên chỉ cần nghĩa của từ loại đó; `docs/agent/chep-chinh-ta.md`: từ vựng làm giàu có `example` là câu nguyên văn của phụ đề và nghĩa trợ lý viết nằm trong `dict.senses` với `"source": "tro-ly"`.
- Màu (2026-10-03): `--danger` sáng #ac4630, tối #ea8c75 (chip lỗi trên `--surface-3` và nút xoá khi rê chuột đạt 4,5:1); `--warn` sáng #8c5c0e; `--good` dùng `--accent-700`. Quy ước giao diện còn lại ở `docs/agent/sua-ma.md` mục Giao diện.
- `verify` đối chiếu lời thoại (2026-10-03): mỗi dòng của `questions[].transcript` phải có nguyên văn trong một tệp gốc của buổi, kể cả tệp `attach --no-resource`; nhãn đầu dòng ("(A)", "W-Br:") không buộc giống; câu cùng khối chỉ báo một lần; không dòng nào khớp (thường do chưa đính kèm bản lời thoại) thì một ▲ cho cả bài kèm cách sửa, không tự viết lời thoại; buổi không có tệp gốc thì bỏ qua. Dòng lựa chọn "1. (A) The man …" không còn bị đọc thành khoá đáp án.
- `mock fill` bài nói Part 4 không nhãn (2026-10-03): nhận là lời một người nói, mỗi đoạn một dòng, kèm ▲ nhắc đối chiếu đuôi, kết quả có `unlabeled: true`; hội thoại Part 3 không nhãn, khối kèm đồ hoạ, tiêu đề không nói là bài nói thì vẫn không gán.
- `read` với Poppler (2026-10-03): không có `-table` thì đọc bằng chế độ mặc định và `-raw`, không dựng bảng, cờ `NO_TABLE` cho cả tệp; `verify` thêm lưu ý vì nghĩa, loại từ, phiên âm trong bảng có thể bị báo nhầm. Lỗi khác (tệp hỏng, có mật khẩu) vẫn dừng.
- Phòng thi kiểu phiếu (2026-10-03): con trỏ đổi thì `patchCurrent` thay cả `.exam-bar` bằng `barView` của câu hiện tại (không vẽ lại trang); đánh đổi là ô Volume được tạo lại (0.2 mục 4).
- Mini test (2026-10-03): số câu **giữ như đề gốc 200 câu**, Part suy từ số câu, không đoán. Mẫu `--parts mini` = `1-4,7-19,32-49,71-85,101-115,131-138,147-173` (Nghe 50, Đọc 50), phần Đọc 35 phút, cả đề khoảng 60 phút; đổi bằng `--cau`, `--doc-phut` (`--parts mini` kèm `--cau` thì `--cau` thay dải, phút vẫn 35). Phút phần Đọc: `--doc-phut`, rồi mẫu mini, rồi tỉ lệ 75 phút cho 100 câu đọc, còn lại 75. Đề đánh số lại 1–N liền nhau (40 ≤ N ≤ 100) thì ▲; khoá đủ N câu đánh số 1…N cho đề giữ số đề gốc thì lỗi. Ngưỡng cảnh báo băng ngắn theo tỉ lệ số câu nghe. Phòng thi (Review, phiếu, đồng hồ theo `timing.reading`, điểm quy theo tỉ lệ) không phải sửa.
- Nhập bảng đề trên trang (2026-10-03): bảng đi qua hộp thư như mọi tệp, rồi `POST /api/mock` với `role: "table"` gọi đúng `importMock`; trang gọi `dryRun` ngay sau khi gửi (số câu đọc được hoặc từng hàng lỗi; có lỗi thì nút Tạo tắt). Máy chủ: mọi tệp, kể cả tệp cột `audio`, `image` trỏ tới, chỉ nhận trong `content/_inbox/` (`inputWithin`, trả lời như nhau dù tệp ngoài hộp thư có hay không); câu chưa có chữ, âm thanh, ảnh mà đề không có PDF thì từ chối (`rejectOrphans`; lệnh vẫn chỉ ▲); bảng ≤ 8 MB (413). MCP `nhip_create_mock` có `table` (chạy `mock import`, không kèm `parts`, `cau`, `images`).
- `read` hai cột với Poppler (2026-10-03): không có `-table` thì đọc thêm `-layout`; `rightColumnStart` dùng chung cho `isTwoColumn` (xpdf, đã so 30.000 trang ngẫu nhiên: không khác bản cũ) và `mergeColumns` (dòng vắt qua khe chia trang thành vùng; vùng có từ 3 dòng "trái | phải" thì ghép; khối câu hỏi đánh số liền dưới bài đọc không bị nuốt vào cột trái). `-layout` lỗi thì đọc như cũ; nhánh xpdf không đổi.
- Tra nhanh Merriam-Webster (2026-10-03): mở trang thật của Merriam-Webster hoặc Learner's từ hai gốc cố định cộng `encodeURIComponent` của từ đã làm sạch (chữ cái tiếng Anh, dấu cách, nháy, gạch nối, ≤ 60 ký tự); không iframe (không kiểm được trang có cho nhúng không), không gọi mạng nền: chỉ mở khi người học bấm, như một liên kết ngoài. Cửa sổ nhỏ **giữ** `opener`: cắt opener thì Chromium mở cửa sổ mới ở mỗi lần tra và không đóng được cửa sổ cũ. Ẩn khi Thi thật và khi in. Vị trí nút, từ tra gần đây ở `localStorage` (`nhip-toeic:mw-pos`, `nhip-toeic:mw-recent`), không vào store.

### 0.5 Điểm cần biết từ bàn giao B2, C2 và B3 (ngoài bảng 0.1 và danh sách 0.2)

- Thử đầu cuối 2026-10-03 (Chromium qua Playwright, cả Nhip.cmd và `index.html`): chép chính tả từ video kèm phụ đề (chọn tệp và thả, SRT, VTT, dừng gần mốc, tua 60 MB bằng `Range`, `<track>`, dịch mốc, tải lại, MKV, WebM), từ bài nghe của buổi, YouTube không gọi mạng trước khi đồng ý, từ điển, phòng thi, trang tạo đề, 375 px và giao diện tối: đều đạt sau 7 lỗi đã sửa (`tools/tests/e2e-fixes.test.mjs`).

- B3: điều khiển trình phát bằng postMessage đúng giao thức mà `iframe_api` dùng (`{"event":"listening","id","channel":"widget"}`, `{"event":"command","func","args"}`; nhận `initialDelivery`/`infoDelivery`, `onReady`, `onStateChange`, `onError`, `onPlaybackRateChange`), chỉ tin có `origin` youtube-nocookie và `source` là đúng iframe; sau onReady gửi `addEventListener` cho ba sự kiện như iframe_api. Tin `currentTime` cũ (trước lệnh tua) bị bỏ cho tới khi thấy vị trí gần điểm tua; tin dừng (2) cũ ngay sau lệnh phát bị bỏ. Lỗi do trình phát báo (101/150…) giữ tới khi "Thử lại"; lỗi chờ quá 10 s được onReady muộn gỡ. `settings.dictation.youtubeConsent` chỉ lưu khi `true` (không có trường = chưa đồng ý), để hình dạng cài đặt cũ và test bản 4 giữ nguyên, không tăng `SCHEMA`. Nội dung lớp dùng `"media": { "videoId" }` (cùng chỗ với `media.videoId` của bản ghi); `"youtubeId"` ở gốc bài (có từ đợt 0b) vẫn nhận. Bài YouTube luôn hiện hình (điều khoản YouTube: không tách tiếng khỏi hình), nên không có "Ẩn hình" và "Nghe lại, hiện phụ đề"; khung đỗ ẩn (`.dict-yt-park`) chỉ dùng trong lúc vẽ lại, đang đỗ thì không phát. Bản dán "Show transcript" lưu thành `.txt` giờ được `detect`/`parse` nhận là `ytpaste` (trước đây đọc như chữ thường, mốc lẫn vào chữ), nên `verify` đối chiếu được. `status` và gợi ý MCP nêu gói YouTube (mã video trong `.json`, không có video). Chưa có: `nhip_create_dictation` cho YouTube (MCP dùng `nhip_save_draft`), tiêu đề chương lẫn trong bảng "Show transcript" (người học xoá trước khi dán).
- B2: `tools/tests/mcp.test.mjs` nay so đủ danh sách công cụ theo thứ tự `TOOLS` (13 với `nhip_fill_mock` của C2); cờ `gap` (câu vắt qua cue nghỉ > 0,3 s, confidence 0,4) chỉ in, không ghi vào `flags` của buổi; `toSentences` mặc định `minWords 3` (câu ngắn khác lượt bị bỏ, báo ở `.dropped`; `byCue` tắt gộp theo câu); phụ đề gốc chép vào `tai-lieu/<id>/phu-de/` để `verify` so; trang chỉ lưu tệp phương tiện lúc bấm "Tạo" (không có tệp mồ côi); sửa kèm: `status` không còn thay chữ "s" trong ghi chú người học (regex thiếu `\`), `AUDIO_EXT` (`content.mjs`, `extract.mjs`) thêm đuôi video để `verify` không đọc cả phim vào bộ nhớ, `readResource` của MCP không treo khi thiếu tệp; Chrome trả `canPlayType('')` cho MKV/MOV dù phát được: trang dựa vào `loadedmetadata`/`error` thật; phát từ IndexedDB chờ URL blob vài ms sau cú bấm.
- C2: validator đổi quy ước "đề trong sách": bài `exam` có mọi câu trống hợp lệ dù không có `exam.paper`, câu Part 1–2 trống hợp lệ khi có `exam.listening` (hai test cũ trong `tools/test.mjs` sửa theo); `answerSource` luôn `tai-lieu` cho khoá từ `--key`, cột `answer`, `ANSWER:`, dấu `=`; `/api/mock` nhận `files[].name` (tên gốc để xếp tệp vì hộp thư thêm `-2` khi trùng), `dryRun` (xem trước lưới; ngày đã có buổi trả `conflict`), `sessionId`; `createMock` chạy đồng bộ trên luồng chính; số trần chỉ nhận khi cả tên là số; `mock fill` là lệnh riêng; logic chép tệp nằm trong `copyAsset` của `mock.mjs` (test "mock new và attach chép tệp giống nhau" canh); kết quả từ `TA.*` trong vm cần `plain()`/`clone()` trước `deepEqual`; bản sao tạm cho test CLI/MCP phải có `js/` (`tools/tests/mock-env.mjs`); mẫu `docs/mau` đổi thì dựng lại cả CSV lẫn XLSX; fixture MP3 của S14 ≥ 8 KB vì `status` ▲ với âm thanh nhỏ hơn.

---

## 1. Nguyên tắc xuyên suốt (không đổi so với AGENTS.md, ADR-001, ADR-003)

1. **0 thư viện.** Mọi bộ phân tích (phụ đề, IPA, Levenshtein, tách khoảng lặng) tự viết, có test. Công cụ ngoài (ffmpeg, Whisper, eSpeak) chỉ là **tuỳ chọn phát hiện được**, không bao giờ là điều kiện.
2. **Hai cách mở.** Mọi tính năng lõi chạy khi mở `index.html` (`file://`): chép chính tả với tệp cục bộ, thi thử, tra lõi từ điển offline. Chỉ ba thứ cần Nhip.cmd: tải tệp vào máy, tra trực tuyến, YouTube nhúng. Bảng khả dụng ở mục 9.
3. **Ai sở hữu gì.** Nội dung lớp (`content/`, `tai-lieu/`) do trợ lý ghi, đồng bộ theo hash; dữ liệu người học (tiến độ, bài tự tạo, mốc tự sửa) không bao giờ bị ghi đè. Mục mới: `dict` (nội dung sở hữu), `dictations` (nội dung sở hữu khi từ `session.json`; người học sở hữu khi tự tạo trong ứng dụng), `exam` (nội dung sở hữu), lần thi và tiến độ chép (người học).
4. **Mạng chỉ khi được phép.** Gọi mạng mới: tra từ điển (Wiktionary, vi.wiktionary, Datamuse) chỉ khi người học bấm hoặc bật trong Cài đặt; YouTube chỉ qua trình phát nhúng. Mọi yêu cầu đi qua client có danh sách máy chủ cho phép, User-Agent chung, không dữ liệu cá nhân (như `tools/lib/wikimedia.mjs`). Video, phụ đề, tài liệu lớp không rời máy, trừ chữ mà người học gửi cho trợ lý AI của mình.
5. **Không bịa, có nhãn.** Nghĩa, phiên âm, ví dụ tra tự động mang `source`; thứ trợ lý viết mang `tro-ly`; lời thoại giữ **nguyên văn** phụ đề, bản chuẩn hoá chỉ để chấm; chỗ máy chưa chắc thành `flags`.
6. **Hợp khoa học học tập.** Chép chính tả: phản hồi từng từ ngay, gợi ý tăng dần, lỗi vào sổ lỗi sai và quay lại theo giãn cách. Thi thử: dự đoán trước, tự đánh giá sau. Từ điển: người học *chọn* nghĩa, không được điền hộ.
7. **Mỗi thay đổi có test**, `npm run check` đạt, `huong-dan.html`, `AGENTS.md`, `docs/agent/*` và eval cập nhật cùng lúc.

---

## 2. Nền tảng chung (đợt 0, làm trước, 4–5 ngày)

### 2.1 Máy chủ: tệp lớn theo luồng

Hiện trạng (`tools/server.mjs`): tệp tĩnh đọc cả tệp bằng `readFileSync`, không hỗ trợ `Range`; `/api/files` và `/api/inbox` đệm toàn bộ thân yêu cầu trong bộ nhớ, trần 200 MB. Video vài trăm MB sẽ không tua được trong Chrome (trình duyệt cần mã 206) và làm máy chủ phình bộ nhớ.

Thay đổi:

| Việc | Chi tiết |
| --- | --- |
| `serveStatic` và `GET /api/files/:id` | `fs.createReadStream` với `start`, `end`; trả `Accept-Ranges: bytes`, `Content-Length`; `Range: bytes=a-b`, `bytes=a-`, `bytes=-n` → 206 kèm `Content-Range`; vùng sai → 416; `HEAD` trả đầu mục; giữ `Cache-Control: no-store` (cục bộ, không cần cache) |
| `PUT /api/files`, `POST /api/inbox` | ghi luồng vào tệp tạm `.part` trong cùng thư mục, băm SHA-256 trong lúc ghi, đổi tên khi xong (`atomicWrite` đã có ở `tools/lib/audio.mjs`); trần riêng cho video: 4 GB; từ chối khi đĩa còn dưới 2 × kích thước |
| Tải lên từ trình duyệt | `XMLHttpRequest` để có `upload.onprogress` (`fetch` thân luồng chỉ chạy trên HTTP/2, trên `http://127.0.0.1` báo `ERR_H2_OR_QUIC_REQUIRED`); **chia khúc** `File.slice()` 16 MB theo kiểu tus: `POST /api/upload` tạo phiên → `Location`; `PATCH` từng khúc kèm `Upload-Offset`, `Content-Length`; `HEAD` trả offset hiện có để **tiếp tục** sau khi ngắt; xong thì `POST …/finish` chuyển vào kho tệp hoặc hộp thư; phiên dở quá 24 giờ bị dọn; nâng `server.requestTimeout`, `headersTimeout`; giới hạn 2 phiên tải đồng thời; hiện thanh tiến độ, huỷ được; tệp đang dở không bao giờ xuất hiện trong hộp thư |
| Kiểu MIME | thêm `.mkv` (video/x-matroska), `.mov`, `.m4v`, `.srt` (application/x-subrip), `.vtt` (text/vtt), `.ass`, `.ssa`, `.sbv`, `.ttml`, `.dfxp`, `.json` |
| Test (`tools/tests/server.test.mjs`) | 206 đúng byte đầu, cuối, hậu tố; 416; HEAD; tải lên 60 MB tổng hợp không đệm (so SHA-256, theo dõi `process.memoryUsage().rss` không tăng quá 50 MB); tệp `.part` không bị liệt kê |

### 2.2 Bản dữ liệu 4 (`js/core/store.js`, `SCHEMA = 4`)

| Vùng mới | Nội dung | Ai sở hữu |
| --- | --- | --- |
| `dictations[]` | bài chép chính tả: `{ id, title, sessionId?, contentKey?, contentOwned?, source: { kind: 'content' | 'file' | 'youtube' }, media: { kind: 'video' | 'audio' | 'tts', path? (tai-lieu/…), fileId? (kho tệp), videoId? }, segments: [{ i, start, end, text, speaker? }], overrides?: { [i]: { start, end } }, progress: { [i]: { tries, best, hints, lastAt, wrong: [từ] } }, createdAt, updatedAt }` | định nghĩa: nội dung hoặc người học (tự tạo); `overrides`, `progress`: luôn người học |
| `exercises[].examRun` | lần thi đang dở: `{ startedAt, mode: 'that' | 'luyen', section, idx, answers, marked: [], deadlines: { reading: ISO }, audioAt }` (xoá khi nộp) | người học |
| `settings.dictation` | `{ speed: 1, mode: 'full' | 'first' | 'cloze', hints: true, showVideo: false }` | người học |
| `settings.exam` | `{ showEstimate: true, scaleTable: 'pltmax-2024', strict: true }` | người học |
| `settings.dict` | `{ online: false, autoLookup: false }` | người học |

- Migration 4: thêm mảng, cài đặt mặc định, không đổi dữ liệu cũ; sao lưu JSON cũ khôi phục được (test "khôi phục bản 3").
- SQLite (`tools/lib/db.mjs`): bảng `dictations (id TEXT PRIMARY KEY, session_id TEXT, pos INTEGER, data TEXT CHECK (json_valid(data)))` + chỉ mục `session_id`; `COLLS` thêm `'dictations'` ở `db.mjs`, `js/core/remote.js` (bộ theo dõi Proxy), `exportState`, `importState`, `assembleState`; `examRun` nằm trong bản ghi `exercises` nên không cần bảng.
- `tools/mcp-server.mjs` → `nhip_learner_insights`: thêm tổng hợp chép chính tả (từ nghe sai nhiều, % từ đúng theo tuần) và điểm thi thử gần nhất theo Part.
- Test: `tools/test.mjs` (migration, tracker đánh dấu `dictations`), `tools/tests/server.test.mjs` (round-trip SQLite ↔ state với dictations).

### 2.3 Schema nội dung (`content/schema/session.schema.json`, `tools/lib/content.mjs`, `js/domain/content-sync.js`)

| Thêm | Quy tắc kiểm tra (validator, lỗi ✖ hoặc lưu ý ▲) |
| --- | --- |
| `vocab[].dict` (ADR-005 §1.3) | mỗi mục có `source` thuộc danh sách cho phép; `forms` chỉ chữ cái, dấu nháy, gạch nối; `level.cefr` ∈ A1–C2; ▲ khi `dict.senses` rỗng |
| `exercises[].exam` (ADR-005 §3.3) | `listening.audio`, `paper` phải là đường dẫn trong `tai-lieu/` và tệp có thật; `cues` tăng dần, `no` tồn tại trong `questions`; khi có `exam.paper`, câu Part 3–7 được dùng `choices` thay `options` (nới quy tắc hiện tại); ▲ khi thiếu đáp án quá 10% câu |
| `dictations[]` (ADR-005 §2.3) | `id` duy nhất trong buổi; `media.path` hoặc `tts: true`; `segments` không rỗng, `start < end`, không chồng lấn quá 0,2 s, `text` không rỗng, ≤ 400 ký tự; ✖ khi tệp không có; ▲ khi một đoạn dài hơn 20 s hoặc nhiều hơn 40 từ |
| Khoá đồng bộ | `d:<thư mục>:<id bài>`; prune như bài tập (chỉ gỡ khi chưa có `progress`); `dict` và `exam` là trường của từ, bài: cập nhật theo hash như các trường nội dung khác |
| Mẫu (`content/examples/`) | thêm `2026-10-09-vi-du-chep-chinh-ta` (WAV im lặng + phụ đề SRT mẫu tự soạn) và `2026-10-12-vi-du-de-thi-thu` (10 câu, `exam.paper` là ảnh PNG, `listening.audio` WAV im lặng); phải 0 lỗi, 0 lưu ý |

### 2.4 Quy trình agent và tài liệu

- `AGENTS.md`: bảng lệnh thêm `dict`, `dictation`, `mock`; ranh giới thêm "không tải video từ YouTube hay dịch vụ phát trực tuyến; chỉ nhận tệp người học đưa"; "lệnh `dict --online` là lệnh gọi mạng, hỏi trước".
- `docs/agent/` thêm `chep-chinh-ta.md` và `de-thi.md`; `them-bai-hoc.md` thêm mục "phụ đề và video", "đề thi".
- `.claude/skills/`: skill `/chep-chinh-ta` và `/de-thi` (nạp `status` rồi dẫn tới quy trình), hoặc gộp vào `/them-bai-hoc` **[chờ chọn, mặc định: gộp, thêm hai mục]**.
- `tools/evals/scenarios.json`: S13 (video + SRT trong inbox → bài chép, không sửa nguyên văn, có cờ chỗ chồng lấn), S14 (PDF + MP3 + khoá → đề thi phiếu trả lời, 200 câu đúng Part), S15 (điền `dict` cho buổi có 20 từ, có cờ cho từ nhiều nghĩa).
- `huong-dan.html`: ba mục mới và bảng "tính năng nào cần Nhip.cmd".

---

## 3. Mảng A: Từ điển và phiên âm chuẩn

### A1. Khối `dict`, tra từ điển, lõi offline nhỏ (5–7 ngày)

**Phạm vi.** Phương án C của ADR-005 §1.5: lõi offline đóng gói sẵn + tra trực tuyến theo từng từ, lưu kết quả vào `dict` có nhãn nguồn.

**Lõi offline đóng gói sẵn** (`data/tu-dien-loi.js`, tự sinh, **được commit** vì nguồn đều cho phân phối lại khi ghi công):

| Nguồn | Lấy gì | Giấy phép | Ước lượng sau biên dịch |
| --- | --- | --- | --- |
| Open English WordNet 2025 | họ từ (liên kết phái sinh), đồng nghĩa (cùng synset), trái nghĩa, định nghĩa ngắn, ví dụ, dạng bất quy tắc (`*.exc`) | CC BY 4.0 | 1,5–2,5 MB |
| AGID `infl.txt` (hoặc `2of12id.txt`) | số nhiều, quá khứ, phân từ, so sánh | tự do, giữ thông báo | 0,3 MB |
| TSL, NGSL, BSL, NAWL; CEFR-J, Octanove | mức độ và hạng TOEIC | CC BY-SA 4.0, CC BY 3.0, trích dẫn | 0,2 MB |
| Phạm vi lemma | hợp của bốn danh sách (khoảng 6–7 nghìn) + mọi từ đang có trong `content/` | | tổng **2–3 MB** (0,6–0,9 MB nén) |

- `tools/dict-build.mjs` (một lần, có hỏi trước khi tải khoảng 15 MB nguồn): tải vào `.tmp/dict-src/`, biên dịch, ghi `data/tu-dien-loi.js` (`window.TA_DICT_CORE = {…}`) và `data/tu-dien-loi.NOTICE.md`. Tái lập được (cùng đầu vào cho cùng SHA-256, như `package.mjs`). `tools/package.mjs`: đưa hai tệp này vào danh sách cho phép.
- Nạp lười trong ứng dụng: chỉ chèn `<script src="data/tu-dien-loi.js">` khi mở panel từ hoặc thẻ dạng từ lần đầu (`TA.dict.ensureCore()` trả Promise); khi mở `file://` vẫn chạy vì là `<script>`, không phải `fetch`.

**Tra trực tuyến** (chế độ Nhip.cmd, chỉ khi bấm "Tra từ điển" hoặc bật `settings.dict.online`):

| Nguồn | Lấy gì | Cách gọi |
| --- | --- | --- |
| en.wiktionary (`action=parse`, client sẵn có) | nghĩa theo từ loại và từ nguyên, ví dụ, `forms`, đồng nghĩa, phiên âm (A2) | mở rộng `tools/lib/ipa.mjs` thành bộ phân tích mục từ chung (`templates()`, `englishSection()` đã có): thêm đọc dòng định nghĩa `# …`, `{{syn|en|…}}`, `{{ant|en|…}}`, `{{en-noun|…}}`, `{{en-verb|…}}` (dạng biến đổi), `{{ux|en|…}}` (ví dụ), `{{coi|en|…}}` (collocation) |
| vi.wiktionary (`action=parse`) | nghĩa tiếng Việt theo từ loại | mục tiếng Anh của trang cùng tên; thêm `vi.wiktionary.org` vào `ALLOWED_HOSTS` |
| Datamuse `/words` | đồng nghĩa (`rel_syn`), trái nghĩa (`rel_ant`), collocation (`rel_bga`, `rel_bgb`, `rel_jja`, `rel_jjb`), tần suất (`md=f`) | thêm `api.datamuse.com`; ghi `score` 0–1 từ `score` của API; khoá từ 2027 đặt trong `du-lieu/.datamuse-key` **[chờ chọn]** |

- Bộ đệm: bảng SQLite `dict_cache (word, pos, json, fetched_at)`; kết quả còn hạn 180 ngày không gọi lại; CLI dùng tệp `.tmp/dict-cache.json` khi không có máy chủ.
- `GET /api/dict?w=&pos=&online=0|1` → `{ core, online, merged }`; `merged` là khối `dict` theo đúng schema.

**Mô-đun và tệp**

| Tệp | Vai trò |
| --- | --- |
| `tools/lib/dict.mjs` (mới, hàm thuần) | `parseWiktionaryEntry(wikitext)`, `parseViWiktionary(wikitext)`, `fromDatamuse(json[])`, `lookupCore(core, word, pos)`, `mergeDict({ core, wikt, vi, datamuse })` → `dict`, `dictProblems(dict)` cho validator |
| `tools/lib/dict-core.mjs` (mới) | đọc `data/tu-dien-loi.js` phía Node (tách phần JSON) |
| `tools/dict-build.mjs` (mới) | tải và biên dịch lõi |
| `tools/content.mjs` | lệnh `dict <session-id> [--online] [--dry-run] [--overwrite] [--word X]`; mặc định chỉ tra lõi offline; `--online` mới gọi mạng và là lệnh phải hỏi người học trước (cùng quy tắc với `ipa`, `audio`, `image`) |
| `tools/server.mjs` | `/api/dict`; đếm yêu cầu (`Server-Timing`); dùng client chung |
| `tools/mcp-server.mjs` | `nhip_lookup_word { word, pos?, online?: false }` chỉ đọc; `online: true` chỉ khi người học đã đồng ý (ghi trong AGENTS.md) |
| `js/domain/dict.js` (mới) | `ensureCore()`, `lookupCore(word, pos)`, `familyOf(word)`, `formsOf(word)`, `levelOf(word)`; `TA.vocab.inflections()` gọi `formsOf` trước khi suy quy tắc |
| `js/features/shared/word-tools.js`, `forms.js` | nút "Tra từ điển" → thẻ kết quả: nghĩa theo từ loại (radio), dạng từ, họ từ, đồng nghĩa, collocation có thanh điểm, ví dụ, mức độ; "Dùng nghĩa này" điền `pos` và `meaning` (chỉ khi ô trống hoặc người học xác nhận thay); "Dùng ví dụ này"; dữ liệu còn lại lưu vào `card.dict` |
| `js/features/vocab.js`, `js/features/session/vocab.js` | nhãn mức độ (A2, TSL #412) trên thẻ; lọc "từ chưa có nghĩa theo từ loại" |
| `js/features/credits.js` | ghi công OEWN, AGID, danh sách từ, CEFR-J, Octanove, Wiktionary, Datamuse |

**Màn hình.** Panel từ hiện có thêm một dòng nút cạnh "Tìm phiên âm": **Tra từ điển**. Kết quả hiện trong hộp gấp dưới ô "Từ": mỗi nghĩa một hàng `n. a written account… · hồ sơ, bản ghi (vi.wiktionary)`; chọn một hàng điền từ loại và nghĩa; phần "Dạng từ", "Họ từ", "Đồng nghĩa", "Đi với" (collocation), "Ví dụ", "Mức độ" là thông tin, mỗi mục có nút "Thêm vào ghi chú" hoặc "Dùng". Chi tiết từ (khi sửa) có khối "Từ điển" đọc từ `card.dict`. Thẻ "Dạng từ" dùng `family` của tài liệu, không có thì `dict.family` (không cần sao chép).

**Kiểm thử.** Fixture wikitext thật của `record`, `object`, `schedule`, `take over` (đã tải một lần, lưu trong `tools/tests/fixtures/dict/`); Datamuse JSON mẫu; test hợp nhất, nhãn nguồn, không ghi đè `meaning` của tài liệu; test `inflections()` với `analysis`, `criterion`, `staff`; test API với fetch tiêm (như tuỳ chọn `words` của `createServer`); test "không gọi mạng khi `online=0`" bằng fetch giả đếm lần gọi; test lõi: 20 từ TSL có họ từ, 15 danh từ bất quy tắc.

**Nghiệm thu.** Trên 50 từ TOEIC mẫu do người học chọn: ≥ 45 từ có ≥ 2 nghĩa theo từ loại; 100% danh từ bất quy tắc trong AGID ra đúng số nhiều; ≥ 40 từ có họ từ; tra trực tuyến ≤ 3 giây một từ, offline ≤ 20 ms; 0 yêu cầu mạng khi tắt; trang Nguồn liệt kê đủ.

### A2. Phiên âm chuẩn xác (5–7 ngày)

**Vấn đề thật sự** (ADR-005 §1.6 có số đo đầy đủ). Wiktionary phủ gần đủ từ TOEIC (ADR-004: 73/74 từ có cả giọng Mỹ và Anh, có trọng âm) nhưng **không có quy ước thống nhất giữa các mục**: người soạn dùng lẫn phiên âm hẹp và rộng, giọng Mỹ lúc có lúc không dấu dài, nguyên âm yếu viết ɨ, ɪ̈, ᵻ hay ə tuỳ người, RP cũ ghi *-ɪ* cuối (*privacy ˈpɹɪv.ə.sɪ*), âm tuỳ chọn để trong ngoặc; và hiện Nhịp **không có nguồn thứ hai** để biết lúc nào Wiktionary lệch. Đo trên 108 từ TOEIC và 3.000 từ thông dụng: hai nguồn Mỹ được biên tập kỹ khớp nhau 90–96% sau chuẩn hoá, dữ liệu gốc Wiktionary chỉ khớp 86–90%, phần lệch chủ yếu là **quy ước** (ɪ/ə ở âm tiết yếu, ʌ/ə không trọng âm, phụ âm âm tiết, lược ə), còn **vị trí trọng âm khớp 93–99%** giữa bất kỳ hai nguồn nào. Từ đó, "chuẩn xác" gồm ba việc: một quy ước đích duy nhất, chuẩn hoá bằng bộ tách ký hiệu (không thay thế ký tự lẻ), và kiểm chéo với nguồn độc lập để gắn cờ đúng chỗ.

**Quy ước đích: kiểu Oxford Learner's (OALD), là kiểu sách TOEIC ở Việt Nam in.**

| Thành phần | Quy ước |
| --- | --- |
| Phụ âm (24) | p b t d k g tʃ dʒ f v θ ð s z ʃ ʒ h m n ŋ l r j w |
| Nguyên âm Anh | ɪ e æ ɒ ʌ ʊ ə iː ɑː ɔː uː ɜː eɪ aɪ ɔɪ əʊ aʊ ɪə eə ʊə, yếu i u |
| Nguyên âm Mỹ | ɪ e æ ɑː ʌ ʊ ə iː ɔː uː ɜːr ər eɪ aɪ ɔɪ oʊ aʊ ɪr er ʊr, yếu i u |
| Dấu | ˈ ˌ đặt **trước âm tiết**; giữ dấu dài ː ở cả hai giọng (OALD, Cambridge đều giữ; MW, Wiktionary GA, CMUdict thì không); **không** dấu chấm âm tiết |
| Quy tắc | Anh: bỏ (r) nối; Mỹ: giữ r; không ghi âm vỗ (ɾ, t̬), l tối (ɫ), dấu nối t͡ʃ, chữ ghép ʧ ʤ; phụ âm âm tiết viết əl, ən, əm; âm tuỳ chọn trong ngoặc *mở thành dạng đầy đủ* (quy tắc chữ nghiêng của Longman Pronunciation Dictionary), âm chèn ᵊ bỏ; g là U+0067 |
| Hiển thị | Mỹ trước, Anh sau (đề TOEIC chủ yếu giọng Mỹ nhưng có Anh, Úc, Canada); từ thuộc danh sách "khác hẳn giữa hai giọng" luôn hiện cả hai, không bao giờ mượn giọng kia |

**Chuẩn hoá bằng bộ tách ký hiệu** (viết lại `normalizeIpa` trong `tools/lib/ipa.mjs`; hiện là thay thế ký tự lẻ, dễ hỏng: *e → ɛ* sẽ phá *eɪ*):

1. NFC; bỏ `/ [ ]`; mở ngoặc thành các biến thể rồi chọn dạng đầy đủ; bỏ `.`, `͡`, `‿`, `̯`, `ʰ`, `̃`; `n̩ l̩ m̩ → ən əl əm`.
2. **Tách theo khớp dài nhất** trên bảng ký hiệu cố định (eɪ aɪ ɔɪ oʊ əʊ aʊ ɪə eə ɛə ʊə ɜː ɑː ɔː iː uː ɛː ɒː tʃ dʒ, rồi ký hiệu đơn).
3. Bảng ánh xạ theo **từng nguồn**: Wiktionary RP (ɹ→r, ɛ→e, ɛə→eə, a→æ, ɨ ɪ̈ ᵻ→ɪ, ᵿ→ʊ, *-ɪ* cuối→i, bỏ (ɹ)); Wiktionary GA (ɹ→r, ɛ→e, ɝ→ɜːr, ɚ→ər, ɑ→ɑː, ɔ→ɔː, i→iː trừ vị trí yếu, u→uː trừ vị trí yếu, ɾ→t, ɫ→l, ɛr→er); CMUdict (bảng ARPAbet: AH0→ə, AH1/2→ʌ, ER1→ɜːr, ER0→ər, IY1→iː, IY0 cuối→i, UW→uː, AA→ɑː, AO→ɔː, EH→e; rồi **tách âm tiết theo khởi âm tối đa để đưa ˈ ˌ ra trước âm tiết**); Britfone (ɐ→ʌ, ɛ→e, ɹ→r, dời dấu trọng âm khỏi nguyên âm); Misaki, eSpeak (chỉ dùng lúc phát triển).
4. Phát ra theo quy ước đích; chạy kiểm tra hợp lệ (dưới); lưu `ipaSource` và chuỗi gốc của từng nguồn để đối chiếu.

**Nguồn và vai trò** (chi tiết, giấy phép, số đo ở ADR-005 §1.6):

| Nguồn | Vai trò trong Nhịp | Ghi chú |
| --- | --- | --- |
| Wiktionary (trực tuyến, có từ loại) | nguồn chính, như hiện nay | giữ bộ chọn theo từ loại và từ nguyên đã có |
| Open English WordNet (CC BY 4.0, 27.938 lemma có phiên âm, 8.716 có cả GB và US, **có từ loại**) | **bộ đệm offline của Wiktionary có từ loại**, không phải nhân chứng độc lập (cùng gốc Wiktionary) | đóng vào lõi `data/tu-dien-loi.js` (A1) cho tập lemma TOEIC |
| CMUdict (BSD, 126 nghìn từ, Mỹ, không từ loại) | **nhân chứng Mỹ độc lập** để kiểm chéo | đóng vào lõi phần từ của tập lemma TOEIC + dạng biến đổi (khoảng 0,8 MB) |
| Britfone (MIT, 15 nghìn từ, Anh) | nhân chứng Anh cho từ thông dụng | một phần gốc CMUdict nên không hoàn toàn độc lập; đóng vào lõi |
| Misaki gold (G2P của Kokoro) | chỉ dùng lúc phát triển để đo, **không đóng gói** | nguồn gốc dữ liệu chưa rõ (issue mở) |
| eSpeak NG (GPL) | **không dùng** trong v3 | đoán cho từ ngoài từ điển trái quy tắc "không có thì để trống" |
| Merriam-Webster Learner's (API, có `ipa`) | tuỳ chọn nhân chứng Mỹ thứ ba, chỉ hiển thị **[chờ chọn, mặc định: không]** | 1.000 lượt/ngày, phi thương mại, không lưu |

**Kiểm chéo và quyết định** (`crossCheck(word, pos, accent, { wikt, core })` trong `tools/lib/ipa.mjs`, có bản thử Python đã chạy trong lúc tra cứu để lấy số):

- So **trong cùng giọng**: Mỹ với CMUdict, Anh với Britfone (và OEWN cùng giọng để bắt lỗi chép). Điểm từng từ: `segStrict`, `segLenient` (bỏ ː, dấu chấm, dấu nối; ʌ, ɪ không trọng âm ≡ ə; er ≡ ɛr; phụ âm âm tiết ≡ ə + C; âm tuỳ chọn mở hết), `stressOk` (cùng chỉ số hạt nhân mang ˈ và cùng số hạt nhân; ɪə eə ʊə đếm như một hạt nhân + r khi so với Mỹ), `posOk` (biến thể chọn theo từ loại có mặt ở nguồn kia).
- **Tự chấp nhận** khi Wiktionary (đã chọn theo từ loại) đạt `segLenient` và `stressOk` với ít nhất một nhân chứng cùng giọng → nhãn "đã kiểm chéo". **Gắn cờ** (`exact = false`, `flags` như hiện nay, kèm lý do cụ thể) khi: lệch trọng âm; khác số âm tiết; chỉ khớp với biến thể không phải biến thể đầu hay biến thể theo từ loại; từ thuộc danh sách khác giọng hoặc cặp đồng tự mà chỉ một nguồn có từ loại; không có nhân chứng (từ ngoài lõi) → nhãn "một nguồn". Dự kiến tự chấp nhận 90–96% từ TOEIC, tức một buổi 70 từ có khoảng 3–7 cờ.
- Thứ tự biến thể quan trọng (khớp "biến thể đầu" thấp hơn "biến thể bất kỳ" 5–15 điểm): luôn ưu tiên biến thể theo **từ loại**, rồi biến thể Wiktionary liệt kê đầu.

**Dạng biến đổi, phái sinh, từ ghép** (mở rộng `SUFFIXES`, `deriveIpa`, `joinPhrase`):

- Hậu tố đều, tất định: *-s/-es* → /ɪz/ sau s z ʃ ʒ tʃ dʒ, /s/ sau âm vô thanh khác, /z/ còn lại; *-ed* → /ɪd/ sau t d, /t/ sau vô thanh, /d/ còn lại; *-ing* → /ɪŋ/; không đổi trọng âm.
- Hậu tố không đổi trọng âm, ghép nối: -ly, -ness, -ment, -ful, -less, -ship (đã có), thêm -er, -ish, -hood, -wise, -able.
- Hậu tố **đổi trọng âm**: -tion, -sion, -ic, -ical, -ity, -ian, -ious, -eous, -graphy, -logy, -ety → **không ghép**, phải tra từ phái sinh; không tra được thì để trống và cờ.
- Từ ghép đóng (*warehouse, greenhouse*): trọng âm chính ở yếu tố đầu, phụ ở yếu tố sau; cụm động từ (*set up, fill out*): trọng âm ở tiểu từ; danh từ từ cụm động từ (*checkout, upgrade* n.) trọng âm đầu, động từ trọng âm sau; cụm mở: ưu tiên trang cụm từ trên Wiktionary, không có thì ghép và hạ trọng âm chính của danh từ thứ hai xuống phụ, luôn `exact = false`.
- Danh sách "khác giọng, luôn hiện cả hai": schedule, data, either, neither, route, vase, privacy, mobile, vitamin, tomato, leisure, garage, laboratory, controversy, advertisement, address (n.), brochure, premiere, cafeteria, headquarters, herb, lieutenant, process, progress (n.), research (n.), detail, adult, ballet, debris, missile; đối chiếu lại với bộ vàng trước khi chốt.

**Kiểm tra hợp lệ tự động** (`validateIpa(ipa, accent)`; validator nội dung báo ✖ với lỗi ký hiệu, ▲ với lỗi trọng âm):

- Chỉ ký hiệu trong bảng đích; cấm y c q x ' : chữ số; cấm ɒ, əʊ, ɜː-không-r trong giọng Mỹ; cấm ɑːr, ɜːr, ər trước phụ âm trong giọng Anh (trừ khi là bản mượn giọng Mỹ có nhãn).
- Đúng một ˈ cho từ có ≥ 2 hạt nhân (OEWN cho thấy khoảng 2% giá trị Wiktionary vi phạm); ˈ ˌ phải đứng trước một hạt nhân, không đứng cuối từ; không có ː sau phụ âm hay sau ə ɪ ʊ æ e ʌ; ngoặc cân; không khoảng trắng trong một từ; cụm từ: mỗi từ có ≥ 1 hạt nhân.
- Số hạt nhân khớp số âm tiết của nguồn thứ hai (CMUdict đã tách âm tiết) trong dung sai nén (*ˈfæməli* và *ˈfæmli*); cặp Mỹ, Anh của cùng từ: số hạt nhân bằng nhau ±1 và thường cùng vị trí trọng âm, khác thì cờ "trọng âm khác giữa hai giọng, kiểm tra".

**Mô-đun và tệp**

| Tệp | Thay đổi |
| --- | --- |
| `tools/lib/ipa.mjs` | `tokenizeIpa`, `normalizeIpa` (theo bộ tách, giữ chữ ký cũ), `fromArpabet`, `fromBritfone`, `relocateStress` (tách âm tiết khởi âm tối đa), `compareIpa`, `validateIpa`, `crossCheck`, `inflectIpa` (-s, -ed, -ing), danh sách khác giọng, hậu tố đổi trọng âm |
| `tools/dict-build.mjs`, `data/tu-dien-loi.js` | thêm `pron: { us: {…CMUdict…}, uk: {…Britfone…}, wn: {…OEWN theo từ loại…} }` cho tập lemma + dạng biến đổi |
| `tools/content.mjs ipa` | in bảng kiểm chéo: `✔ đã kiểm chéo` · `▲ lệch trọng âm` · `• một nguồn`; `--strict` chỉ ghi phiên âm đã kiểm chéo; cờ ghi lý do cụ thể |
| `tools/server.mjs /api/ipa` | trả thêm `check: { status, witnesses, notes }` |
| `js/domain/dict.js`, `js/features/shared/word-tools.js`, `forms.js` | huy hiệu nhỏ cạnh phiên âm: "đã kiểm chéo" (xanh), "một nguồn" (xám), "xem lại" (vàng, kèm lý do); nút "Tìm phiên âm" điền `ipa` theo giọng trong Cài đặt và `ipa2` cho giọng còn lại, mỗi trường một giọng (không gộp hai giọng vào một chuỗi) **[chờ chọn, mặc định: có `ipa2`]** |
| `content/schema/session.schema.json` | `ipa2` (tuỳ chọn, giọng còn lại), `ipaSource` giữ nguyên; validator gọi `validateIpa` |
| `tools/tests/words.test.mjs` | test mới (dưới) |

**Kiểm thử.** Bộ tách: *eɪ* không bị tách, *tʃ* và *t.ʃ*; ánh xạ từng nguồn với fixture thật (*record* n./v., *schedule* Mỹ/Anh, *data*, *comfortable*, *certain*, *vegetable*, *privacy*, *interest*); dời trọng âm từ CMUdict (R IH0 K AO1 R D → /rɪˈkɔːrd/); `compareIpa` nghiêm/lỏng; `validateIpa` 15 ca (hai ˈ, thiếu ˈ, ɒ trong giọng Mỹ, ː sau phụ âm); `crossCheck` ma trận quyết định 12 ca; `inflectIpa` 9 ca; hồi quy bộ 74 từ của ADR-004 (lưu từ và số đạt, không lưu phiên âm tham chiếu của từ điển in); bộ vàng (dưới) chạy khi có tệp riêng, bỏ qua khi không.

**Bộ vàng 300 mục và nghiệm thu.** Người học gõ từ từ điển in đang có (OALD hoặc Cambridge; ghi rõ ấn bản) vào tệp riêng `tools/tests/fixtures/ipa-gold.private.json` (**git-ignore**, không vào gói Windows, dùng riêng để kiểm): 150 lemma TOEIC lõi cân bằng từ loại; 20 cặp đồng tự (record, present, increase, decrease, permit, conduct, contract, object, project, produce, refund, estimate, survey, address, content, export, import, suspect, desert, insult); 40 từ ghép và cụm (*take into account, in charge of, look forward to*…); 30 từ khác giọng; 20 dạng biến đổi đều; 20 chuỗi đổi trọng âm (economy, economic, economics; photograph, photography, photographic). Thước đo theo giọng và theo nhóm: khớp đúng sau NFC; khớp "bỏ quy ước" (bỏ ː, dấu chấm, âm tuỳ chọn, ə/ɪ yếu, ʌ/ə không trọng âm, phụ âm âm tiết); đúng vị trí trọng âm; đúng chọn theo từ loại; độ phủ. **Mục tiêu nghiệm thu:** ≥ 95% khớp bỏ quy ước và ≥ 90% khớp đúng trên lemma lõi; 100% trọng âm đúng theo từ loại ở cặp đồng tự; 100% dạng biến đổi đều; từ ghép và cụm báo riêng; ≤ 10% từ bị cờ trên một buổi thật; không còn ký hiệu ngoài bảng trong bất kỳ `ipa` nào đã lưu.

### A3. Gói từ điển offline đầy đủ **[chờ chọn, mặc định: chưa làm]** (5–7 ngày)

Khi người học muốn tra nghĩa không cần mạng: `tools/dict-build.mjs --full` tải bản rút gọn Wiktionary của tdulcet (119 MiB) hoặc kaikki gốc (3 GB), lọc theo lemma TOEIC + từ trong `content/`, thêm Tatoeba Anh–Việt và vi.wiktionary; sinh `data/tu-dien-day-du.js` (15–35 MB) **không commit** (thêm vào `.gitignore` và danh sách cấm của `package.mjs` trừ khi có NOTICE); ứng dụng nạp lười khi có tệp. Giấy phép: tệp này là CC BY-SA 4.0 (NOTICE riêng); FVDP (GPL) không trộn vào, nếu cần thì tệp GPL riêng.

---

## 4. Mảng B: Nghe chép chính tả

### B1. Lõi chép chính tả từ âm thanh lớp và giọng máy (5–7 ngày)

**Domain `js/domain/dictation.js`** (hàm thuần, test trong `tools/test.mjs`):

| Hàm | Mô tả |
| --- | --- |
| `normalize(text, opts)` | chữ thường; bỏ dấu câu trừ dấu nháy trong từ; co rút được chấp nhận ở cả hai dạng khi so khớp (bảng 30 cặp: *won't ↔ will not*, *can't ↔ cannot*, *it's ↔ it is*, *'ve ↔ have*; không cố phân biệt *'s* là *is* hay sở hữu cách); số viết chữ ↔ số (0–100, hàng chục, "first"…); chính tả Anh ↔ Mỹ (bảng 200 cặp hay gặp trong TOEIC: *colour, centre, organisation, programme, travelling, cheque, catalogue, licence*…); từ đệm (uh, um) bỏ khi so; `&` ↔ *and*; `Mr.` ↔ *Mr*; gộp khoảng trắng |
| `alignWords(ref, typed)` | quy hoạch động theo từ (Levenshtein có truy vết) → danh sách `{ op: 'ok' | 'sub' | 'del' | 'ins' | 'typo', ref, typed }`; `typo` khi hai từ có độ giống ký tự ≥ 0,75 (Levenshtein ký tự chuẩn hoá) |
| `score(ops)` | `{ total, correct, typo, missing, extra, wrong, wer }` |
| `splitSentences(text)` | `Intl.Segmenter('en', { granularity: 'sentence' })` rồi **ghép lại** sau viết tắt (`Mr. Mrs. Ms. Dr. Prof. St. Jr. Sr. vs. etc. No. Inc. Ltd. Co. Corp. approx. dept.`; đã thử trên Node 22: ICU tách sai "Mr. Smith", đúng "U.S.", "5.5", "p.m."); tách lượt nói ở `**W:**`, `M:`, `- `, `>>`; bỏ `[music]`, `(laughs)`, `♪…♪`; không có `Intl.Segmenter` (trình duyệt cũ) thì dùng regex dự phòng |
| `segmentsFromCues(cues, opts)` | gộp cue thành câu (xem B2 §thuật toán) |
| `silenceBoundaries(samples, sampleRate, opts)` | RMS cửa sổ 20 ms; ngưỡng tương đối (−40 dBFS hoặc 8% RMS trung vị); khoảng lặng ≥ 300 ms; trả mốc giữa khoảng lặng; `fitBoundaries(boundaries, sentences)` chọn N−1 khoảng lặng dài nhất, kiểm tra độ dài chữ tỉ lệ với độ dài thời gian (sai lệch > 40% thì cờ) |
| `hintsFor(segment, level)` | cấp 1: số từ và `•••` theo số chữ; cấp 2: chữ cái đầu; cấp 3: nghe chậm; cấp 4: hiện cả câu |
| `schedule(progress, today)` | câu sai lặp lại sau 3–5 câu trong lượt (như thẻ quên); câu `best < 0,8` xếp vào "ôn chép" hôm sau và sau 3 ngày; câu ≥ 0,95 hai lần liền thì xong |

**Màn `#/dictation/:id?i=` (`js/features/dictation.js`, chế độ tập trung)**

- Thanh trên: tên bài, câu `i/N`, đồng hồ, nút thoát (xác nhận nếu đang dở). Giữa: khung phương tiện (ẩn hình khi `settings.dictation.showVideo = false`, chỉ hiện dạng sóng giả hoặc biểu tượng loa), nút **Nghe lại** (`Tab`), **Chậm** 0,8× → 0,6× (`Shift Tab`), lùi 2 giây (`Ctrl ←`), ô gõ nhiều dòng; dưới: **Kiểm tra** (`Enter`), **Gợi ý** (`F1`, tăng cấp), **Hiện đáp án** (`Ctrl →`), **Bỏ qua**.
- Chế độ (chọn ở màn giới thiệu, nhớ trong Cài đặt): gõ hết · chữ cái đầu · điền khuyết 25% / 50% (từ bị che chọn ưu tiên từ nội dung, không che mạo từ); tuỳ chọn "dừng đến khi đúng".
- Phát một đoạn: đặt `currentTime = start − 0,2 s` (đệm vào, như subs2srs; tua bằng `currentTime` là tua chính xác trên Chromium), `play()`, dừng trước `end` khoảng 50 ms bằng `requestVideoFrameCallback` (video, Chrome 83) hoặc `timeupdate` (15–250 ms một lần) cộng `setTimeout((end − start) / playbackRate)` làm lưới an toàn; không dùng media fragment `#t=a,b` (Blink dừng không chính xác); `playbackRate` với `preservesPitch = true`; giọng máy: `TA.speech.say(text, { kind: 'sentence' })`.
- Sau khi kiểm tra: câu gốc hiện với từng từ tô đúng (xanh), thiếu (gạch chân chấm), sai (đỏ, kèm từ đã gõ), lỗi chính tả (vàng); lời thoại dạng `**W:**` giữ người nói; nút "Thêm từ này vào sổ" trên từ sai (mở panel từ điền sẵn `word`, `example` = câu); `Enter` sang câu kế.
- Kết thúc: % từ đúng, số câu tự làm / có gợi ý / đã lộ, từ sai nhiều nhất, loại lỗi (âm cuối *-s, -ed*; số; tên riêng; nối âm khi lỗi ở từ chức năng liền nhau), nút "Ghi vào sổ lỗi sai" (một lỗi `listening` cho bài, liệt kê từ), "Làm lại câu sai", "Đọc theo" (shadowing: ghi âm bằng `MediaRecorder`, phát so sánh, không chấm).
- Lưu tiến độ sau mỗi câu (`TA.store.update(…, { quiet: true })`); thoát giữa chừng vẫn giữ.

**Điểm vào.** Tab Bài tập của buổi: nút "Chép chính tả" trên bài nghe có `audio` + `transcript` (tạo `dictations` tạm từ bài, người học sở hữu, mốc bằng tách khoảng lặng trong trình duyệt khi tệp ≤ 10 phút); chi tiết từ: "Chép câu ví dụ" (giọng máy); trang chủ: widget "Chép chính tả hôm nay" (câu đến hạn + một bài ngắn); bảng lệnh Ctrl K.

**Nội dung và trợ lý.** `dictations[]` trong `session.json` (ADR-005 §2.3); lệnh `node tools/content.mjs dictation new <session-id> --from <exercise-id> [--tach-khoang-lang]` dựng bài từ `transcript` và `audio` của bài nghe; `--tach-khoang-lang` giải mã bằng WinRT `Windows.Media.Transcoding.MediaTranscoder` → WAV 16 kHz mono trong `.tmp/` (cùng cách gọi PowerShell + WinRT mà `tools/lib/win.mjs` đang dùng cho OCR) rồi RMS trong Node; máy khác Windows thì để trống mốc, ứng dụng tự tách khi mở. Chi tiết quy trình: `docs/agent/chep-chinh-ta.md`.

**Kiểm thử.** `normalize`: 40 ca (co rút, số, Anh–Mỹ, dấu câu, viết hoa). `alignWords`: thay, thiếu, thừa, lỗi chính tả, hoán vị hai từ, câu rỗng, câu dài 60 từ (thời gian < 5 ms). `splitSentences`: 25 ca gồm viết tắt, dấu ba chấm, dấu hỏi trong ngoặc kép, lượt nói, thẻ âm thanh. `silenceBoundaries`: PCM tổng hợp (sin + im lặng) 5 ca, kể cả nhiễu nền −50 dBFS. `schedule`: 6 ca. Lệnh `dictation new` trên bản sao tạm. Giao diện: danh sách E2E tay (mục 8).

**Nghiệm thu.** Trên 3 bài nghe thật của lớp (Part 2, 3, 4): mốc tự tách lệch ≤ 0,3 s với mốc tay ở ≥ 80% ranh giới; gõ "I'm" được chấp nhận cho "I am"; chạy đủ khi mở bằng `index.html`; một lượt 10 câu không quá 1 lần vẽ lại chậm (> 50 ms).

### B2. Tải video kèm phụ đề, tự tạo bài chép chính tả, có trợ lý (7–9 ngày)

**Mục tiêu.** Người học kéo thả một video (hoặc tệp âm thanh) kèm tệp phụ đề theo chuẩn phổ biến, hoặc dán lời thoại; trong vài giây có bài chép chính tả chia theo câu và theo nhóm; bấm một nút để trợ lý làm giàu bài (từ vựng, tóm tắt, câu trọng tâm, chú giải) mà không ai phải gõ lại gì.

**Hai đường, một bộ phân tích**

| | Tức thì, trong ứng dụng | Có trợ lý |
| --- | --- | --- |
| Ai tạo | người học, không cần mạng, không cần trợ lý | trợ lý qua lệnh hoặc MCP |
| Bài thuộc | người học (`dictations`, `source.kind = 'file'`) | nội dung lớp (`session.json` → `dictations[]`, khoá `d:<buổi>:<id>`) |
| Video lưu ở | kho tệp: `du-lieu/tep/` qua `PUT /api/files` (Nhip.cmd) hoặc IndexedDB (file://) | `tai-lieu/<buổi>/video/` (thêm `.gitignore` cho video trong `tai-lieu/`; không bao giờ vào gói Windows) |
| Làm giàu | không | tóm tắt, từ vựng có nhãn, câu trọng tâm, chú giải, cờ chỗ đáng ngờ |
| Chuyển đổi | nút "Nhờ trợ lý làm giàu": chép video + phụ đề (+ `segments` đã tách, để không phân tích lại) vào `content/_inbox/<ngày>/` kèm `_meta.json { kind: "dictation", title, note }` và sao chép lời nhắn như trang Gửi tài liệu | trợ lý `publish`; ứng dụng đồng bộ; tiến độ đã có trên bài người học được giữ nguyên (bài cũ vẫn còn, có nút "ẩn bài trùng") |

**Bộ phân tích phụ đề `js/domain/subtitles.js`** (một mã chạy ở ba nơi: ứng dụng, lệnh, MCP; phía Node nạp bằng `vm` như `tools/test.mjs` đang làm, qua `tools/lib/domain-loader.mjs` mới; tránh lặp mã như `parseVocabLines` hiện có hai bản):

| Hàm | Mô tả |
| --- | --- |
| `detect(bytes, name)` → `{ format, encoding, fps? }` | BOM (UTF-8, UTF-16 LE/BE); thử giải mã UTF-8 nghiêm (`TextDecoder('utf-8', { fatal: true })`), nhiều byte NUL thì UTF-16, còn lại cp1252 bằng **bảng riêng** (Node 22.13+ giải mã sai, xem đoạn "Bảng mã" dưới); nhận dạng theo chữ ký: `WEBVTT`, `[Script Info]`, `<tt` hoặc `<?xml` + `ttml`, `{"events"` (json3), `"segments"` (Whisper), dòng số + `-->` (SRT), `0:00:00.000,0:00:…` (SBV), `[mm:ss.xx]` (LRC), `<SAMI>`, `{123}{456}` (MicroDVD, cần fps: hỏi hoặc đọc từ video) |
| `parse(text, format)` → `cues[]` | mỗi cue `{ start, end, text, raw, speaker?, words?: [{ t, w }] }`; bỏ thẻ định dạng và vị trí, giải mã thực thể HTML, giữ xuống dòng trong `raw`; mốc từng từ khi định dạng có (VTT `<00:00:01.500>`, ASS `\k`, json3 `segs`, Whisper `words`, LRC mở rộng); chi tiết từng định dạng ở bảng dưới |
| `clean(cues, opts)` | bỏ thẻ âm thanh `[music]`, `(laughs)`, `♪…♪`, `[inaudible]` (giữ cờ); tách người nói từ `JOHN:`, `[JOHN]`, `<v John>`, `Name` của ASS, gạch đầu dòng `- ` và `>>`; gỡ cue trùng và cue "cuộn" của phụ đề tự động YouTube (cue sau lặp lại dòng của cue trước: giữ phần đuôi mới với mốc của nó); sửa cue chồng lấn (cắt `end` của cue trước), cue ngắn hơn 0,3 s gộp vào cue kề |
| `toSentences(cues, opts)` → `segments[]` | nối chữ các cue có mốc neo; tách câu bằng `TA.dictation.splitSentences` (Intl.Segmenter + ghép sau viết tắt); mốc đầu, cuối: lấy từ mốc từng từ khi có, không thì **nội suy theo tỉ lệ ký tự** trong cue; quy tắc ngắt thêm: khoảng cách giữa hai cue > 1,0 s kết thúc câu dù chưa có dấu; câu dài hơn 12 s hoặc 25 từ tách ở dấu phẩy, liên từ gần giữa; câu dưới 3 từ gộp với câu kề (trừ khi là lượt nói riêng); đổi người nói là ranh giới; mỗi segment ghi `cueFrom`, `cueTo`, `confidence` (1 khi có mốc từng từ; 0,7 khi nội suy; 0,4 khi câu vắt qua cue có khoảng trống) |
| `group(segments, opts)` → `sets[]` | nhóm khoảng 10 câu hoặc 2–3 phút (chỉnh 5–20); ưu tiên cắt ở khoảng lặng ≥ 2 s (đổi cảnh); tên "Phần k · mm:ss–mm:ss" |
| `difficulty(segment, core?)` | từ/giây, số từ, tỉ lệ từ ngoài 1.000 từ NGSL đầu (khi lõi từ điển đã nạp), tỉ lệ từ trong TSL/BSL (độ liên quan TOEIC) → nhãn Dễ, Vừa, Khó và "hợp TOEIC" |
| `fromPaste(text)` | bảng "Show transcript" của YouTube (`m:ss` + chữ), SRT/VTT dán thẳng, hoặc chữ thường không mốc (→ chế độ đánh dấu khi nghe hoặc giọng máy) |
| `toVtt(segments)` | sinh WebVTT cho `<track>` (chỉ Chrome, Edge, Firefox đọc được WebVTT) |

Bảng định dạng (chữ ký, mốc thời gian, thẻ cần bỏ, bẫy khi phân tích; nguồn đã đối chiếu: mã nguồn FFmpeg `srtdec.c`, `htmlsubtitles.c`; đặc tả WebVTT và TTML2 trên GitHub của W3C; pysubs2; Subtitle Edit; libass; whisper và whisper.cpp):

| Định dạng | Chữ ký nhận dạng | Mốc thời gian | Cấu trúc, thẻ cần xử lý | Bẫy |
| --- | --- | --- | --- | --- |
| **SRT** (SubRip, không có đặc tả chính thức; chuẩn thực tế là FFmpeg) | khối: số thứ tự, dòng `-->`, chữ, dòng trống | `^(\d+):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d+):(\d{2}):(\d{2})[,.](\d{1,3})`, tuỳ chọn ` X1:.. X2:.. Y1:.. Y2:..` | thẻ `<b> <i> <u> <s> <font …> <br>`; `{\an1–9}` (vị trí kiểu ASS, FFmpeg giữ, Nhịp bỏ); các `{\…}` khác bỏ | `,` hay `.` đều gặp; mili giây 1–4 chữ số; giờ 1 chữ số; CRLF/LF/CR lẫn; BOM; thiếu dòng trống cuối; số thứ tự trùng, lệch, âm; cue chồng lấn hay không theo thứ tự (không có quy tắc cấm); thẻ không đóng; **không** giải mã thực thể HTML (FFmpeg cũng không); bảng mã cp1252 cũ |
| **WebVTT** ([đặc tả W3C](https://github.com/w3c/webvtt/blob/main/index.bs)) | `WEBVTT` đầu tệp (sau BOM tuỳ chọn), rồi ≥ 2 dòng xuống | `^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})$`; **giờ tuỳ chọn** nên `mm:ss.ttt` hợp lệ; `end > start` | khối `NOTE`, `STYLE` (trước cue), `REGION`; dòng định danh (không chứa `-->`); cài đặt `vertical line position size align region` bỏ; thẻ `<c.lớp> <i> <b> <u> <ruby><rt> <v Người_nói> <lang>`; **thẻ mốc `<00:01:02.500>`** = mốc từng từ; thực thể `&amp; &lt; &gt; &lrm; &rlm; &nbsp;` và mọi tham chiếu HTML | cue được phép chồng lấn, sắp theo `start`; chữ cue không được có dòng trống; `<track>` của trình duyệt chỉ đọc WebVTT (Chrome 23, Edge 12, Firefox 31) |
| **ASS / SSA** (văn bản đặc tả gốc, libass wiki, Aegisub) | `[Script Info]`, `Dialogue:` | `H:MM:SS.cc` **phần trăm giây**: `^(\d+):(\d{2}):(\d{2})[.:](\d{2})$`; pysubs2 chấp nhận dấu `-` đầu | đọc dòng `Format:` của `[Events]` để biết thứ tự cột (không giả định); ASS: `Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`; SSA có `Marked` thay `Layer`; **`Name` = người nói**; `Comment:` bỏ; chữ: khối `{\…}` bỏ (`\i1 \b1 \pos \an \t \fad`), **`\k \K \kf \ko <cs>`** = mốc từng âm tiết (phần trăm giây), `\N` xuống dòng cứng, `\n` mềm, `\h` khoảng trắng cứng | "mọi thứ sau dấu phẩy thứ 9 là chữ" → `split(',', 9)`; dòng dàn chữ (bảng hiệu, bài hát) lọc theo `Style`, `Name`, `Effect`; SSA cũ hay cp1252 |
| **TTML / DFXP / IMSC1 / EBU-TT-D** ([TTML2](https://github.com/w3c/ttml2), ttconv) | `<tt xmlns="http://www.w3.org/ns/ttml"`, `<?xml` | ba kiểu: đồng hồ `^(\d{2,}):(\d\d):(\d\d(?:\.\d+)?)$` hoặc `hh:mm:ss:ff(.sub)` theo `ttp:frameRate` × `ttp:frameRateMultiplier`; bù `^(\d+(?:\.\d+)?)(h\|m\|s\|ms\|f\|t)$` (`f` khung hình, `t` tick theo `ttp:tickRate`, mặc định 1 khi không có frameRate) | `<body><div><p begin end dur>` với `<span>`, `<br/>`; `begin` của `<div>` cha **cộng dồn** cho con; `xml:space`; bỏ mọi `tts:*`; Netflix giao IMSC1, truyền hình dùng EBU-TT-D (chỉ `media`, đồng hồ `hh:mm:ss.fraction`) | khung hình: nếu không ghi `ttp:frameRate` thì tuỳ ứng dụng (mặc định 30); `dur` không có `end` |
| **YouTube SBV** (Subtitle Edit `YouTubeSbv.cs`) | `^-?\d+:-?\d+:-?\d+[:,.]-?\d+,\d+:-?\d+:-?\d+[:,.]-?\d+$` | `H:MM:SS.mmm,H:MM:SS.mmm` | dòng mốc, dòng chữ, dòng trống; không số thứ tự, không thẻ | giờ 1 chữ số; đôi khi `[br]` |
| **YouTube json3** (dò ngược từ yt-timedtext-srt, kiss-translator) | `{"events":[{"tStartMs"` | mili giây | `events[].{tStartMs, dDurationMs, wWinId?, aAppend?, segs:[{utf8, tOffsetMs?, acAsrConf?}]}`; sự kiện có `wWinId` không có `segs` là định nghĩa cửa sổ, bỏ; phụ đề tự động: nhiều `segs` với `tOffsetMs` = **mốc từng từ**, `acAsrConf` = độ tin cậy; `aAppend: 1` = nối tiếp; seg chỉ `"\n"` | biến thể A/B gộp một event thành một seg không có `tOffsetMs`; không tải tự động (xem ADR §2.2), chỉ nhận tệp người học đưa |
| **YouTube srv1 / srv3** | `<transcript>` / `<timedtext format="3">` | srv1 giây thập phân; srv3 ms | srv1: `<text start dur>` chữ đã escape HTML; srv3: `<p t d><s t ac>từ</s></p>` mốc từng từ | srv2 không có tài liệu |
| **VTT tự động của YouTube** (hiện tượng "cuộn", yt-dlp #1734, #3352) | cue hai dòng, `align:start position:0%`, thẻ `<c>` và `<00:00:02.399>` | như VTT | dòng 2 của cue N lặp thành dòng 1 của cue N+1 (chữ phình khoảng 2,2 lần); dòng chỉ có một khoảng trắng; cue "ma" rất ngắn | khử: bỏ cue trùng chữ cue trước; cắt phần đầu lặp phần cuối cue trước (≥ 3 từ, cách < 1 s); giữ dòng cuối của mỗi cue với mốc của cue đầu tiên hiện nó; ưu tiên json3/srv3 khi có |
| **SAMI .smi** (Subtitle Edit `Sami.cs`) | `<SAMI>` | `<SYNC Start=ms>` (ngoặc kép tuỳ chọn, không phân biệt hoa thường) | giống HTML: `<P Class=ENUSCC ID=…>`, `<br>`; **không có mốc cuối** (= `Start` của SYNC sau); SYNC `&nbsp;` xoá phụ đề; thực thể HTML giải mã; lớp hoặc `ID` có thể là người nói | thường cp949 hoặc cp1252, thẻ không đóng |
| **MicroDVD .sub** (pysubs2) | ` *\{ *(\d+) *} *\{ *(\d+) *}(.+)` | **khung hình**, cần fps; dòng đầu `{1}{1}23.976` cho fps | `{start}{end}Dòng\|Dòng 2`; mã `{y:i,b,u} {c:$bbggrr} {f:…} {s:…} {P:x,y}` bỏ | sai fps thì trôi; phân biệt với VobSub `.sub` nhị phân (có `.idx`) |
| **LRC, LRC mở rộng** | `^\[\d\d:\d\d` | `[mm:ss.xx]`, `[mm:ss]`, `[mm:ss.xxx]`; mở rộng `<mm:ss.xx>` trước từng từ | thẻ `[ti:] [ar:] [offset:±ms]`…; nhiều mốc một dòng = nhiều cue; không có mốc cuối (= mốc sau); `offset` dương nghĩa là hiện sớm hơn → trừ | whisper.cpp ghi `[mm:ss.cc]` + `[by:whisper.cpp]` |
| **Whisper JSON** (`transcribe.py`) | `"segments"` + `avg_logprob` | giây thập phân | `segments[].{start, end, text, words?: [{word, start, end, probability}], no_speech_prob, avg_logprob}`; API `verbose_json` + `timestamp_granularities=["word"]` cùng dạng; SRT của Whisper luôn có giờ và `,`, VTT bỏ giờ khi 0 và dùng `.` | khối mới khi nghỉ > 3 s; `no_speech_prob`, `avg_logprob` dùng làm độ tin cậy |
| **WhisperX JSON** | `"word_segments"` | giây | `segments[].words[].{word, start, end, score}` | từ không căn được (số, dấu) thiếu mốc → nội suy |
| **whisper.cpp JSON** (`-oj`, `-ojf`) | `"transcription"` | `timestamps.from "HH:MM:SS,mmm"` và `offsets.from` ms | `transcription[].{timestamps, offsets, text, tokens?}` | `-ml N`, `-sow` đổi cách cắt |
| **Chữ thường .txt, DOCX** | không mốc | — | `read` đã đổi DOCX sang Markdown | cần mốc: đánh dấu khi nghe, tách khoảng lặng, hoặc giọng máy |

**Bảng mã (đặc tả WHATWG Encoding; thử trên Node 22):** BOM `EF BB BF` → UTF-8, `FE FF` → UTF-16BE, `FF FE` → UTF-16LE, BOM thắng mọi suy đoán; nhãn `latin1`, `iso-8859-1`, `cp1252` đều là windows-1252. **Lỗi Node cần né:** từ Node 22.13 và 20.18.3 (PR nodejs/node#55275), `TextDecoder('windows-1252')` bỏ lặng các byte 0x80–0x9F (ngoặc kép cong, dấu ba chấm, gạch ngang, €); sửa ở Node 25.4 (PR #60893), bản LTS đang chờ. Thử trên Node 22.22 của phiên này: `0x93 0x48 0x69 0x94` giải mã thành `Hi` mất hai dấu ngoặc. Trình duyệt giải mã đúng. → Nhịp tự có **bảng 32 mục** cho 0x80–0x9F (phần còn lại là Latin-1), dùng chung cho Node và trình duyệt; thứ tự dò: BOM → UTF-8 nghiêm (`fatal: true`) → nhiều byte NUL thì UTF-16 → cp1252.

**Mã nguồn tham khảo (chỉ đọc để đối chiếu, không dùng lại mã):** pysubs2 (MIT: ASS/SSA, SRT, MicroDVD, TTML không kiểu dáng, SAMI sơ, Whisper JSON), Subtitle Edit (`src/libse/SubtitleFormats/*.cs`, giấy phép trên `main` hiện là MIT, bản cũ GPLv3), FFmpeg (LGPL), videojs `vtt.js` (Apache-2.0), WPT `webvtt/` (BSD 3 điều, **dùng làm fixture**). Fixture cho test Nhịp: tự soạn + WPT `webvtt/` + `big-buck-bunny.srt` của demuxed/big-buck-captions (CC BY 3.0) + ví dụ nhỏ cho mỗi định dạng; không chép phụ đề YouTube thật (tự dựng mẫu tái tạo hiện tượng cuộn, `aAppend`, dòng khoảng trắng); âm thanh thử: `jfk.wav` 11 giây của whisper.cpp (công vụ Mỹ, công cộng) và clip Common Voice (CC0) cho test chấm từng từ.

**Nền tảng phát và tải tệp** (đối chiếu mã nguồn Chromium `media/base/mime_util_internal.cc`, dữ liệu tương thích của MDN, đặc tả HTML):

| Mục | Chrome, Edge trên Windows | Ghi chú cho Nhịp |
| --- | --- | --- |
| MP4 (H.264 + AAC), WebM (VP8, VP9, AV1 + Opus, Vorbis), Ogg | phát | **định dạng khuyên dùng: MP4 H.264 + AAC** |
| MKV (`video/x-matroska`) | Chromium đăng ký container Matroska với H.264, VP9, AV1, AAC, MP3, Opus; thực tế thường phát, có báo cáo lỗi lặng (jellyfin-web #7651) | "thường phát được"; lỗi thì gợi ý đóng gói lại sang MP4 (không nén lại, một dòng ffmpeg hoặc HandBrake) |
| MOV | phát khi không khai `type` hoặc khai `video/mp4`; `video/quicktime` **không** được đăng ký → kiểm tra bằng `canPlayType('video/mp4')` cho MOV | đặt `src` không kèm `type` |
| HEVC/H.265 | Chrome ≥ 107 chỉ giải mã phần cứng; **Edge cần "HEVC Video Extensions"** từ Microsoft Store | video điện thoại iPhone hay HEVC: báo và hướng dẫn chuyển |
| AC-3, E-AC-3 | Chrome không; Edge chưa chắc | âm thanh phim rip: chuyển sang AAC |
| AVI, WMV | không | chuyển đổi |
| `currentTime` | tua chính xác (không có `fastSeek` trên Chromium) | phát đoạn: đặt `currentTime = start − 0,15…0,25 s` (đệm vào như subs2srs), `play()`, dừng trước `end` 50 ms bằng `requestVideoFrameCallback` (Chrome 83) hoặc `timeupdate` (15–250 ms một lần) cộng `setTimeout((end − start) / playbackRate)` làm lưới an toàn |
| `playbackRate`, `preservesPitch` | có (Chrome 86) | 0,6–1,2× như `TA.speech` |
| Media fragment `#t=a,b` trên `<video>` | dừng ở `b` nhưng Blink dừng không chính xác và quên `b` sau khi tua | **không dùng** cho phát đoạn; chỉ dùng cho liên kết mở tệp |
| `<track kind="metadata">` + `cuechange` | có, độ phân giải theo `timeupdate` | tiện cho hiển thị, không dùng để dừng đoạn |
| `decodeAudioData` với tệp video MP4 | Chrome, Edge, Firefox, Safari đều giải mã rãnh AAC của tệp MP4 (bỏ hình); cần **toàn bộ tệp** trong bộ nhớ, PCM 60 phút stereo 48 kHz ≈ 1,4 GB | chỉ tách khoảng lặng trong trình duyệt cho tệp ≤ khoảng 10 phút; dài hơn thì dựa mốc phụ đề hoặc phân tích phía máy chủ |
| `OfflineAudioContext` + `MediaElementAudioSourceNode` | không được (chỉ `AudioContext` thời gian thực) | phân tích thời gian thực bằng `AnalyserNode` chỉ khi đang phát: không dùng |
| Tải lên bằng `fetch` thân luồng | Chrome 105 nhưng **chỉ HTTP/2, HTTP/3**; trên `http://127.0.0.1` (HTTP/1.1) báo `ERR_H2_OR_QUIC_REQUIRED` | dùng `XMLHttpRequest` với `upload.onprogress` và **chia khúc** `File.slice()` 16 MB, giao thức kiểu tus: `POST` tạo → `Location`; `PATCH` kèm `Upload-Offset`, `Content-Length`; `HEAD` trả offset để **tiếp tục** sau khi ngắt; máy chủ `req.pipe(fs.createWriteStream(path, { flags: 'a' }))`, kiểm `Content-Length` từng khúc, `fsync`; nâng `server.requestTimeout`, `headersTimeout` cho đĩa chậm (chi tiết ở mục 2.1) |
| File System Access `showOpenFilePicker` | Chrome 86, chỉ Chrome và Edge; handle lưu được trong IndexedDB, mỗi phiên xin quyền lại (Chrome 122 có "cho phép mọi lần") | đường "không sao chép" tuỳ chọn cho tệp rất lớn: phát thẳng từ handle qua `URL.createObjectURL(await handle.getFile())`; **[chờ chọn, mặc định: không làm ở v3]** |
| `Intl.Segmenter` | Chrome 87, Edge 87, Firefox 125, Safari 14.1, Node 16 | có trên mọi máy đích; vẫn giữ regex dự phòng |
| Phân tích âm thanh phía máy chủ (Windows, 0 thư viện) | (1) ffmpeg nếu người học đã cài (`where ffmpeg`; gợi ý `winget install Gyan.FFmpeg`): `ffmpeg -i in.mp4 -vn -ac 1 -ar 16000 -c:a pcm_s16le out.wav`; `ffmpeg -i in.mp4 -af silencedetect=noise=-30dB:d=0.5 -f null -` in `silence_start: 12.345` và `silence_end: 13.200 \| silence_duration: 0.855` ra stderr; `ffprobe -show_entries format=duration`. (2) Có sẵn Windows 10/11: WinRT `Windows.Media.Transcoding.MediaTranscoder` (`PrepareFileTranscodeAsync` với `MediaEncodingProfile.CreateWav`) gọi từ **Windows PowerShell 5.1** (PowerShell 7 không có WinRT), đúng cách `tools/lib/win.mjs` đang gọi OCR | lệnh `dictation import --tach-khoang-lang`: ưu tiên ffmpeg nếu có, không thì WinRT → WAV 16 kHz mono trong `.tmp/` → RMS trong Node (`silenceBoundaries` dùng chung với trình duyệt) |

**Tham số tách câu lấy từ công cụ đang dùng rộng rãi** (stable-ts, subs2srs, subs2cia, Whisper): ngắt khi khoảng cách giữa hai cue > 0,5–1,0 s (Whisper mở khối mới khi nghỉ > 3 s; stable-ts `split_by_gap(0.5)`; subs2cia gộp khi trong ngưỡng khoảng 1,3 s); chuỗi mặc định của stable-ts: `split_by_punctuation` (. ? !) → `split_by_gap(0.5)` → `split_by_punctuation(,, min_chars = 50)` → `split_by_length(70)` rồi `merge_by_gap(0.15, 3)`; Netflix 42 ký tự/dòng, tối đa 7 giây/cue, 20 ký tự/giây; đệm 150–250 ms hai đầu khi phát. Nhịp dùng: `GAP_BREAK = 1,0 s`, `MAX_DUR = 12 s`, `MAX_WORDS = 25`, `MIN_WORDS = 3`, `MIN_CLAUSE_CHARS = 50`, `PAD = 0,2 s`; chỉnh được trong tuỳ chọn nâng cao của màn tạo bài. Tách câu bằng `Intl.Segmenter` rồi ghép sau viết tắt (danh sách "quy tắc vàng" của pySBD: `Mr. Mrs. Ms. Dr. Prof. St. Jr. Sr. vs. etc. e.g. i.e. U.S. U.K. a.m. p.m. No. Inc. Ltd. Co.`, số thập phân, dấu ba chấm chỉ kết câu khi từ sau viết hoa, dấu đóng ngoặc sau dấu chấm).

**Phụ đề không phải lời nói nguyên văn.** Hướng dẫn phụ đề của Netflix (20 ký tự/giây người lớn, 42 ký tự/dòng, tối đa 7 giây) và BBC (160–180 từ/phút, trên mức đó thì biên tập lại) buộc người làm phụ đề rút gọn lời thoại; phụ đề tự động thì có lỗi nhận dạng. Hệ quả trong Nhịp: hai nhãn **nguyên văn** (phụ đề có mốc từng từ, Whisper) và **đã biên tập** (phụ đề người làm); chữ lưu trong `text` là của phụ đề, không ai sửa; người học sửa thì vào `overrides`; độ tin cậy từng câu từ `acAsrConf`, `no_speech_prob`, `avg_logprob`, `score` khi có; có nút lệch toàn bộ ±giây và nhích từng câu.

**Tốc độ nói và độ khó** (Tauroza & Allison 1990 là chuẩn hay được trích: độc thoại phát thanh 150–170 từ/phút, hội thoại 190–230, chuẩn so sánh 170 từ/phút ≈ 4 âm tiết/giây; các trang luyện thi ước TOEIC khoảng 150–160 từ/phút, Part 3–4 có đoạn tới khoảng 220): điểm khó = z(từ/giây so với 2,7) + z(âm tiết/từ) + tỉ lệ từ ngoài NGSL ∪ TSL + độ dài câu − độ tin cậy nhận dạng; TSL + NGSL phủ 98,5–99% từ trong đề TOEIC nên "tỉ lệ từ trong TSL" là thước đo liên quan TOEIC tốt và rẻ.

**Màn "Tạo bài chép chính tả" `#/dictation/new`** (bốn bước, mỗi bước một thẻ, quay lại được):

1. **Tệp phương tiện:** vùng kéo thả (video hoặc âm thanh); kiểm tra `canPlayType(file.type)` và đọc `duration` qua `loadedmetadata` ngay trên object URL; tệp không phát được báo rõ kèm hướng dẫn chuyển sang MP4 H.264 + AAC (HandBrake, hoặc một dòng ffmpeg); ở Nhip.cmd tệp được tải lên kho theo luồng với thanh tiến độ (mục 2.1); ở file:// lưu IndexedDB và cảnh báo khi > 300 MB.
2. **Lời thoại:** kéo thả tệp phụ đề hoặc dán; tự nhận dạng định dạng và bảng mã (hiện tên để người học xác nhận); xem trước 10 cue đầu; tuỳ chọn: gộp theo câu (bật), bỏ thẻ âm thanh (bật), tách lượt nói (bật), bỏ câu dưới 3 từ (bật), cỡ nhóm 10, lệch thời gian ± giây (khi phụ đề lệch băng, có nút "nghe thử câu 1" để chỉnh), fps nếu MicroDVD.
3. **Xem trước bài:** danh sách nhóm với số câu, thời lượng, độ khó, độ liên quan TOEIC; đánh dấu nhóm muốn lấy; nghe thử một câu bất kỳ; sửa nhanh chữ của câu (ghi vào `overrides`); tên bài; gắn buổi học (tuỳ chọn).
4. **Tạo:** lưu `dictations` (một bản ghi cho mỗi nhóm, cùng `media`); mở bài đầu; nút "Nhờ trợ lý làm giàu" (Nhip.cmd) như bảng trên.

Phát trong `#/dictation/:id`: `<video preload="metadata">` với `src` là `/api/files/<id>` (máy chủ trả `Range`) hoặc object URL của blob IndexedDB; mặc định ẩn hình (`settings.dictation.showVideo = false`, chỉ hiện thanh thời gian và biểu tượng loa) để luyện tai; "Hiện hình" bật được; sau khi kiểm tra có thể hiện phụ đề của chính câu đó qua `<track>`; phát đoạn, tốc độ, phím như B1.

**Lệnh và quy trình trợ lý**

| Lệnh | Việc |
| --- | --- |
| `node tools/content.mjs dictation import <session-id> <video\|audio> <phụ đề\|-> [--group 10] [--min-words 3] [--select 1,3-5] [--offset -0.4] [--fps 23.976] [--no-copy] [--dry-run]` | cùng bộ phân tích; chép phương tiện vào `tai-lieu/<id>/video/` (hoặc `audio/`), tên ASCII; ghi `dictations[]`; in bảng: số nhóm, số câu, độ khó, và **cờ**: cue chồng lấn, câu > 20 s, tốc độ đọc phụ đề dưới 8 ký tự/giây so với thời lượng (dấu hiệu phụ đề rút gọn, không khớp lời nói), chữ không phải tiếng Anh, `[inaudible]`; cờ ghi vào `flags` để người học duyệt |
| `node tools/content.mjs dictation check <session-id>` | kiểm cấu trúc (mốc tăng dần, không chồng lấn, tệp có thật) và, khi đọc được thời lượng (hộp `mvhd` của MP4, `Duration` của WebM, hoặc WinRT trên Windows), không có mốc vượt thời lượng |
| `docs/agent/chep-chinh-ta.md` | quy trình: (1) đọc `_meta.json` và phụ đề (chỉ chữ; **video không được gửi đi đâu**); (2) `dictation import`; (3) làm giàu **không sửa `text`**: `title`, `summary` tiếng Việt ≤ 3 câu, `vocab` ≤ 12 từ (ưu tiên từ trong TSL, BSL nhưng ngoài 1.000 từ NGSL đầu; nghĩa `source: "tro-ly"`; `example` là chính câu trong video), `focus` 5–10 câu đáng chép (cấu trúc hay gặp trong TOEIC, số, ngày, tên riêng, nối âm), `note` tiếng Việt cho câu khó (tuỳ chọn), `tags`; (4) thêm mục `## Chép chính tả: <tên>` vào `lesson.md` (viết thêm ở cuối, không sửa phần cũ); (5) `verify` (đối chiếu `text` với tệp phụ đề gốc: phải khớp nguyên văn sau khi bỏ thẻ), `publish`; báo cáo theo mẫu, nêu cờ |
| `tools/mcp-server.mjs` | `nhip_create_dictation { sessionId, media, subtitle, options }` bọc `dictation import`; `nhip_save_draft` nhận thêm `dictations` (không ghi đè `text` đã có, như quy tắc không ghi đè đáp án) |
| `tools/evals/scenarios.json` S13 | video giả (MP4 nhỏ tự tạo một lần, 5 giây) + SRT 12 câu trong inbox; kiểm: bài có 12 câu nguyên văn, mốc tăng dần, có `summary`, từ vựng có nhãn trợ lý, cờ cho cue chồng lấn cài sẵn, không sửa `text` |

**Tệp liên quan:** `js/domain/subtitles.js` (mới), `js/domain/dictation.js` (B1), `js/features/dictation-new.js` (mới), `tools/lib/domain-loader.mjs` (mới), `tools/lib/dictation.mjs` (mới: nhập, chép, cờ, kiểm), `tools/content.mjs`, `tools/mcp-server.mjs`, `tools/server.mjs` (luồng, `Range`, MIME: mục 2.1), `.gitignore`, `content/schema/session.schema.json`, `huong-dan.html`, `docs/agent/chep-chinh-ta.md`.

**Kiểm thử.** Fixture mỗi định dạng (tự soạn ngắn + ví dụ trong đặc tả WebVTT/TTML; danh sách kho mẫu ở bảng định dạng): SRT có `{\an8}`, thẻ font, CRLF, số thứ tự lệch; VTT có `<v>`, `<c>`, mốc từng từ, NOTE, REGION, thực thể; ASS có `\k`, `\N`, Comment, Name; TTML có `begin`/`dur` theo giây, mili giây, khung hình 25 fps, tick; SBV; json3 với `aAppend`; Whisper JSON có `words`; LRC mở rộng; SAMI; MicroDVD với fps; bảng mã UTF-8 BOM, UTF-16LE, cp1252 (dấu ngoặc kép cong). `clean`: cue cuộn YouTube, chồng lấn, thẻ âm thanh, `>>`. `toSentences`: câu vắt 3 cue, hai câu trong một cue (nội suy), ngắt theo khoảng trống, đổi người nói, tách câu quá dài, ghép câu quá ngắn, viết tắt. `group`, `difficulty`, `fromPaste`. `dictation import` trên bản sao tạm (phương tiện là WAV im lặng; không cần MP4 thật). Kiểm "không gọi mạng" bằng fetch giả. Thời gian: phụ đề 60 phút (1.000 cue) phân tích dưới 1 giây.

**Nghiệm thu.** Trên ba video thật của người học (ví dụ: một bài nói kiểu TED có SRT, một video khoá học có VTT, một bản dán từ YouTube): nhập xong dưới 10 giây; nghe thử 30 câu ngẫu nhiên, ≥ 27 câu bắt đầu đúng trong ±0,5 s; tua và phát đoạn mượt với tệp 500 MB qua Nhip.cmd; luồng trợ lý S13 đạt; không byte video nào rời máy (test lệnh với fetch giả; ứng dụng chỉ gọi `127.0.0.1`).

### B3. YouTube nhúng (2–3 ngày, chỉ Nhip.cmd)

- `js/features/dictation-youtube.js`: nạp `https://www.youtube.com/iframe_api` khi người học bấm "Thêm từ YouTube" (một dòng xin phép: "Trang này sẽ tải trình phát của YouTube; Google thấy địa chỉ IP của bạn"); khung ≥ 480×270, không phủ gì lên; `seekTo(start)`, `playVideo()`, hỏi `getCurrentTime()` mỗi 100 ms, `pauseVideo()` ở `end`; tốc độ chỉ theo `getAvailablePlaybackRates()`; lỗi 101/150 (cấm nhúng) báo rõ.
- Lời thoại: dán từ "Show transcript" (bộ nhập B2 nhận dạng `m:ss` + chữ) hoặc tệp SRT/VTT; không có nút tải phụ đề tự động.
- `dictations[].source.kind = 'youtube'`, `media.videoId`; không lưu gì của video ngoài id và lời thoại người học dán.
- Test: bộ phân tích "Show transcript"; phần còn lại E2E tay (mạng).

---

## 5. Mảng C: Đề thi thử trên máy

### C1. Màn thi `#/exam/:id` (6–8 ngày)

**Máy trạng thái** (`js/domain/exam.js`, hàm thuần có test): `intro → directions(part) → listening(no) → directions(5) → reading(no) ⇄ review → confirm → result`. Mỗi bước là một bản ghi trong `exercise.examRun` để tải lại trang vẫn tiếp tục (Listening: tiếp tục từ `audioAt`; Reading: hạn chót `deadlines.reading` tuyệt đối, không cộng thêm giờ).

| Thành phần | Chi tiết |
| --- | --- |
| Động cơ Listening | Một tệp: phát liền mạch, không nút dừng/tua ở chế độ Thi thật; có `cues` thì tô câu đang nghe và tự cuộn; hết tệp → sang Reading. Nhiều tệp (theo câu/đoạn): bộ xếp lịch phát nối tiếp, chèn nghỉ 5 s (Part 1–2) và 8 s (Part 3–4), băng Directions nếu có. Chế độ Luyện: được dừng, nghe lại đoạn, xem đáp án sau mỗi Part |
| Động cơ Reading | đồng hồ đếm ngược 75:00 luôn hiện (nút ẩn tuỳ chọn), cảnh báo 5 phút và 1 phút (`aria-live`), Back/Next, ô "Mark item for review" góc dưới trái (dấu tích xanh), màn Review (bảng 100 ô: đã trả lời, chưa, đánh dấu; bấm để nhảy), Finish test, tự nộp lúc 0:00 |
| Bố cục | Part 1: ảnh trên, A–D chỉ chữ cái; Part 2: A–C; Part 3–4: 3 câu một màn (và ảnh/biểu đồ nếu có); Part 5: một câu; Part 6–7: chia đôi, đoạn văn trái cuộn riêng, câu phải (dùng lại `.quiz.has-passage`); chế độ phiếu trả lời: trái là PDF (`<iframe>`/`<embed>` tới `tai-lieu/…pdf#page=`) hoặc ảnh trang, phải là lưới 100 ô mỗi phần |
| Chấm và lưu | `TA.exercises.gradeOf` theo câu; `listening`, `reading` ước tính qua `TA.toeic.estimateScaled(section, raw)` với bảng `SCALE_TABLES['pltmax-2024']` (có tên nguồn, chú thích "ước tính"); `attempts[]` như quiz; `applyMistakes` (chuyển hàm này từ `quiz.js` sang `js/domain/exercises.js` để dùng chung); `status: 'done'`, `minutes`; `examRun` xoá |
| Kết quả | số đúng theo Part (bảng + `V.partBars`), điểm ước tính L/R/Tổng, thời gian trung bình mỗi câu Reading, câu đánh dấu mà sai, nút "Xem lại" (mở `#/quiz/:id` ở chế độ xem lại: giải thích, lời thoại, nghe lại đoạn theo `cues`), "Ghi lỗi sai theo Part" |
| Giao diện | `css/exam.css` + nhóm token `--exam-bar`, `--exam-ink`, `--exam-bg` trong `tokens.css` (nền trắng, thanh xanh đậm, chữ 18 px); không hoạt ảnh; `prefers-reduced-motion` tôn trọng; màn 375 px: lưới trả lời thành ngăn kéo |
| Phím | `A`–`D` hoặc `1`–`4` chọn; `N`/`→` tiếp; `P`/`←` lùi (Reading); `M` đánh dấu; `R` Review; `Enter` xác nhận hộp thoại; `Esc` đóng hộp thoại; tiêu điểm chuyển về tiêu đề câu mỗi lần đổi câu |

**Kiểm thử.** Máy trạng thái: 20 ca (hết giờ giữa chừng, tải lại giữa Listening, nộp sớm còn câu trống, đánh dấu rồi bỏ). `estimateScaled`: biên 0, 100, giữa bảng, bảng không có → trả `null`. Bộ xếp lịch phát nhiều tệp: thứ tự và khoảng nghỉ. Chấm: tái dùng test của quiz. Giao diện: E2E tay với đề mẫu 10 câu và một đề thật của người học.

**Nghiệm thu.** Làm trọn một đề 200 câu với một MP3 Listening thật: không lỗi, không lệch câu; tải lại trang giữa Reading còn đúng thời gian; kết quả hiện trên Tiến độ và Sổ lỗi sai; điểm ước tính kèm nhãn; phím đủ dùng không chuột.

### C2. Đưa đề vào (5–7 ngày)

| Đường | Chi tiết |
| --- | --- |
| Trang **Tạo đề thi thử** `#/mock/new` (Nhip.cmd) | Bước 1 thông tin: tên, ngày, nguồn; Bước 2 tệp: kéo thả MP3 (một hoặc nhiều, tự xếp theo tên `part1…`, `p3-32-34…`), PDF đề (tuỳ chọn), ảnh Part 1 (tuỳ chọn); Bước 3 đáp án: dán khoá (`parseAnswerKey` nhận `101 A`, `1-6: CBADAC`…), xem trước lưới 200 ô, báo thiếu; Bước 4: "Tạo" → `POST /api/mock` (JSON: tên, ngày, khoá, danh sách tệp đã tải lên trước qua `/api/inbox` tạm) → máy chủ gọi `tools/lib/mock.mjs createMock()` → tạo `content/sessions/<ngày>-de-thi-<slug>/session.json` (bài `kind: mock`, `scope: full`, `exam`, 200 câu khung với `part` theo số câu, `choices` 4/3), chép tệp vào `tai-lieu/<id>/`, `npm run build` (gọi `compile` + `writeOut`), SSE `content` → ứng dụng nạp, mở màn giới thiệu đề |
| Lệnh `node tools/content.mjs mock new --date … --title … --audio <tệp…> --pdf <tệp> --key <tệp.txt> [--parts L\|R\|full] [--session <id>]` | cùng `createMock()`; dùng cho trợ lý; in cây câu hỏi và chỗ thiếu đáp án |
| Lệnh `mock import <tệp.xlsx\|.csv\|.txt>` | bảng tính theo mẫu `docs/mau/de-thi.xlsx` (cột: `no, part, answer, start, end, prompt, A, B, C, D, explain, transcript, passage, audio, image`); văn bản Aiken (`A. … / ANSWER: D`) có số câu ở đầu dòng đề; GIFT tối thiểu (`{ =đúng ~sai }`) |
| Quy trình trợ lý `docs/agent/de-thi.md` | khi đề là PDF/DOCX: `mock new` dựng khung → `read` lấy chữ → bộ phân tích khối `101. … (A) … (B) … (C) … (D)` trong `tools/lib/mock.mjs` (`parseQuestionBlocks(markdown)`) điền `prompt`, `options` → `verify` đối chiếu → `answers` điền khoá → `publish`; ảnh Part 1 cắt từ PDF bằng `render --pages` |
| MCP | `nhip_create_mock { date, title, audio[], pdf?, key }` bọc `createMock()` |

**Kiểm thử.** `createMock`: 200 câu đúng Part và số lựa chọn; `--parts L` 100 câu; khoá thiếu → `answer: null`; `parseQuestionBlocks`: 10 fixture Markdown (từ `read` của PDF mẫu tự soạn), kể cả đề Part 6 có `(131)`; `mock import`: XLSX, CSV, Aiken; API `/api/mock` trên bản sao tạm (như test server hiện có); eval S14.

### C3. Hoàn thiện (3–5 ngày)

Tô câu đang nghe theo `cues`; tự sinh `cues` từ tách khoảng lặng cho băng ETS (khoảng lặng dài ≥ 1,5 s giữa câu Part 2; `Number 7` không nhận dạng, chỉ dựa khoảng lặng, có cờ); thống kê thời gian từng câu và "câu trả lời phút cuối"; so sánh với các lần thi trước; chỉnh bố cục theo video IIG sau khi người học xem; chế độ "mini test" (Listening 50 + Reading 50, 60 phút) **[chờ chọn]**.

---

## 6. Trình tự, phụ thuộc, ước lượng

| Đợt | Nội dung | Ngày | Phụ thuộc |
| --- | --- | --- | --- |
| **0. Nền tảng** | §2: máy chủ tệp lớn, bản dữ liệu 4, schema, mẫu, khung tài liệu | 4–5 | — |
| **1. Chép chính tả lõi** | B1 | 5–7 | 0 |
| **2. Đề thi thử** | C1 | 6–8 | 0 (song song với 1) |
| **3. Video kèm phụ đề** | B2 | 7–9 | 1 |
| **4. Từ điển và phiên âm** | A1 rồi A2 | 5–7 + 5–7 | 0 (song song) |
| **5. Đưa đề vào** | C2 | 5–7 | 2 |
| **6. YouTube, hoàn thiện** | B3, C3, A3 [chờ chọn] | 2–3 + 3–5 (+5–7) | 3, 5 |
| **Tổng** | | **45–60 ngày** (A3 không tính) | |

Ba mảng A, B, C độc lập về mã sau đợt 0 nên có thể chạy song song trên ba nhánh; mỗi đợt kết thúc bằng `npm run check`, eval, cập nhật hướng dẫn và một buổi thử trên máy người học.

---

## 7. Rủi ro và cách giảm

| Rủi ro | Giảm thiểu |
| --- | --- |
| Mốc câu tự tách sai với hội thoại nói nhanh | luôn có chế độ sửa tay (Space đánh dấu, kéo mốc); cờ khi tỉ lệ chữ/thời gian lệch; mốc người học sửa là của người học |
| Phụ đề không khớp lời nói (rút gọn, dịch thoát) | giữ nguyên văn phụ đề, cho người học sửa câu ("Sửa lời thoại" lưu vào `overrides`); trợ lý không "sửa hộ"; cảnh báo khi phụ đề có tốc độ đọc < 8 ký tự/giây so với thời lượng (dấu hiệu rút gọn) |
| Video không phát được (codec) | kiểm tra `canPlayType` khi chọn tệp, báo ngay kèm hướng dẫn chuyển đổi; chấp nhận cả tệp âm thanh tách riêng |
| Tệp lớn làm chậm máy chủ | luồng, `Range`, không đệm; giới hạn đồng thời 2 luồng tải lên |
| Giao diện thi "chưa giống" | làm theo điểm đã xác nhận trước, chừa token màu và bố cục để chỉnh sau khi người học xem video IIG |
| Bảng điểm quy đổi gây hiểu lầm | nhãn "ước tính" mọi nơi, tắt được, tên bảng hiện kèm |
| Wiktionary đổi cấu trúc | bộ phân tích có fixture thật và test "tỉ lệ tìm thấy" trên 20 từ; lỗi → để trống, không đoán |
| Giấy phép dữ liệu | NOTICE cho tệp lõi; không trộn GPL, NC; danh sách cấm của `package.mjs` |
| Phạm vi phình | mỗi đợt có tiêu chí nghiệm thu đo được; việc ngoài phạm vi ghi vào ADR-005 "cần xem lại" |

---

## 8. Danh sách kiểm thử tay trước khi báo xong mỗi đợt

1. Mở bằng `index.html` và bằng `Nhip.cmd`; màn 375 px; chế độ tối.
2. Chép chính tả: 1 bài Part 2, 1 bài Part 3, 1 bài từ video MP4 + SRT 20 phút; phím không chuột; thoát giữa chừng rồi quay lại.
3. Thi thử: đề 10 câu mẫu và một đề thật; tải lại trang giữa Listening và giữa Reading; hết giờ tự nộp; xem lại.
4. Từ điển: thêm 10 từ với nút "Tra từ điển" khi có mạng và khi tắt mạng; kiểm tra trang Nguồn.
5. Sao lưu rồi khôi phục trên bản dữ liệu 4; khôi phục bản sao lưu cũ (bản 3).
6. `npm run check` 0 lỗi; eval S1, S4, S13–S15.

---

## 9. Bảng khả dụng theo cách mở

| Tính năng | `index.html` (file://) | Nhip.cmd (127.0.0.1) |
| --- | --- | --- |
| Chép chính tả từ âm thanh lớp, giọng máy | Có | Có |
| Tạo bài chép từ video + phụ đề của mình | Có với tệp ≤ khoảng 300 MB (IndexedDB), không có thanh tiến độ | Có, mọi cỡ, tải theo luồng |
| Gửi video cho trợ lý làm giàu bài | Chép tay vào `content/_inbox/` | Một nút |
| YouTube nhúng | Không (trình phát YouTube không chạy trên file://) | Có |
| Thi thử, phiếu trả lời, đề đầy đủ | Có | Có |
| Tạo đề thi thử trong ứng dụng | Không (chép tệp tay, nhờ trợ lý) | Có |
| Tra lõi từ điển offline | Có | Có |
| Tra trực tuyến, phiên âm kiểm chéo trực tuyến | Không | Có (khi bật) |

---

## 10. Quyết định đã giả định và điểm chờ người học

| # | Điểm | Mặc định trong kế hoạch | Thay thế |
| --- | --- | --- | --- |
| 1 | Thứ tự | Đợt 0 → B1 và C1 song song → B2 → A → C2 → B3, C3 | lần lượt theo một mảng người học ưu tiên |
| 2 | Từ điển | Phương án C (lõi nhỏ commit sẵn + tra trực tuyến từng từ) | B gói offline đầy đủ ngay |
| 3 | Nghĩa Việt thiếu | trợ lý điền có nhãn `tro-ly`, người học duyệt | để trống |
| 4 | Video của người học | lưu ở kho tệp (`du-lieu/tep/`) khi tự tạo; vào `tai-lieu/<buổi>/video/` khi trợ lý soạn, **thêm `.gitignore` cho video trong `tai-lieu/`** | không bao giờ chép video, chỉ tham chiếu đường dẫn ngoài (từ chối: máy chủ không phục vụ ngoài dự án) |
| 5 | YouTube | nhúng, lời thoại dán; không tải | loại hẳn YouTube |
| 6 | Chế độ thi | Thi thật (nghiêm) và Luyện | chỉ một chế độ |
| 7 | Điểm quy đổi | hiện ước tính kèm nhãn, tắt được | chỉ số câu đúng |
| 8 | Bản dữ liệu 4 | làm ở đợt 0 | — |
| 9 | Skill | gộp vào `/them-bai-hoc` | hai skill riêng |
| 10 | Khoá Datamuse từ 2027 | người học tạo, lưu `du-lieu/.datamuse-key` | bỏ Datamuse, dùng Wiktionary + lõi |
| 11 | Tệp lớn | tải chia khúc 16 MB, tiếp tục được; `Range` cho mọi tệp tĩnh và kho tệp | thêm đường "không sao chép" (File System Access, chỉ Chrome, Edge) |
| 12 | Định dạng video | khuyên MP4 H.264 + AAC; MKV "thường phát được"; HEVC, AC-3, AVI báo và hướng dẫn chuyển; không tích hợp bộ chuyển đổi | gọi ffmpeg khi người học đã cài để đóng gói lại |
| 13 | Bảng mã phụ đề | tự giải mã cp1252 (né lỗi Node 22.13+), thứ tự dò BOM → UTF-8 nghiêm → UTF-16 → cp1252; hiện tên bảng mã để người học xác nhận | — |
| 14 | Phiên âm hai giọng | giữ `ipa` theo giọng trong Cài đặt, thêm `ipa2` cho giọng còn lại, huy hiệu kiểm chéo | chỉ một giọng |
