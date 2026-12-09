# AGENTS.md: Nhịp, sổ học TOEIC

Bản đồ cho agent lập trình (Claude Code, Codex, Cursor…). Tệp này ngắn; chi tiết nằm ở các tệp được trỏ tới, đọc khi cần.

## Dự án

- Web tĩnh, offline-first cho **một** người học TOEIC: lịch buổi học, bài học, từ vựng ôn giãn cách (FSRS-6; thẻ cũ SM-2 được chuyển), bài tập có chấm điểm, sổ lỗi sai, tiến độ. Mở bằng `Nhip.cmd` (máy chủ cục bộ `tools/server.mjs`, http://127.0.0.1:5180) hoặc nhấp đúp `index.html` (`file://`); vì chạy được cả `file://` nên mã là script cổ điển với namespace `window.TA`, không ES modules. Phần Nói & Viết (Speaking, Writing) là bộ máy Python `engine/` do máy chủ chạy ngầm, nên chỉ có khi mở bằng `Nhip.cmd`.
- Dữ liệu cá nhân: mở bằng `Nhip.cmd` thì nằm trong `du-lieu/nhip.db` (SQLite, `node:sqlite`; tệp đính kèm `du-lieu/tep/`, sao lưu hằng ngày `du-lieu/sao-luu/`, Nói & Viết `du-lieu/noi-viet/`); mở bằng `index.html` thì nằm trong trình duyệt (localStorage, IndexedDB). **Agent không đọc, không ghi `du-lieu/`**, trừ khi người học yêu cầu rõ.
- Agent đưa nội dung vào qua tầng nội dung: `content/sessions/` → `npm run build` → `data/content.js`. Người học mở lại ứng dụng thì nội dung được đồng bộ vào buổi học; bài đã làm mà có đáp án mới thì ứng dụng báo (nút "Mở bài", nhãn "Có đáp án mới") để người học bấm "Chấm lại theo đáp án mới".

## Việc thường gặp

**Thêm bài học, bài tập, từ vựng hoặc đáp án** người học gửi vào buổi học: làm theo `docs/agent/them-bai-hoc.md`, quy trình chuẩn duy nhất. Trong Claude Code: skill `/them-bai-hoc`. **Nói & Viết** (chấm bài làm Speaking, Writing; hoàn thiện đề Writing; đánh mốc video đề Speaking; sửa `engine/`): `docs/agent/noi-viet.md`.

## Lệnh

Node ≥ 18, không dependency. Không chạy `npm install`, không thêm thư viện. `node tools/content.mjs help` liệt kê mọi lệnh kèm ví dụ.

| Việc | Lệnh |
| --- | --- |
| Tổng quan: inbox (tệp đã xử lý ghi `đã chép`), buổi gần đây (ngày đã sửa ghi `(ngày …)`), câu thiếu đáp án, lỗi | `node tools/content.mjs status` (`--json`) |
| Đọc DOCX, PDF có chữ, XLSX, PPTX thành Markdown, kèm cờ (trang không có lớp chữ, sheet/slide ẩn, chỗ trống bị ngắt…); tệp tạm của agent chỉ đặt trong `.tmp/` | `node tools/content.mjs read <tệp> [--media <thư-mục>] [--out .tmp/<tên>.md]` |
| Tệp Office cũ (.doc, .xls, .ppt) → bản mới trong `.tmp/convert/` (Office trên máy) | `node tools/content.mjs convert <tệp>` |
| PDF scan, ảnh chụp, ảnh bảng viết → ảnh trang + OCR tiếng Anh trong `.tmp/render/<tên>/`; chép nguyên văn vào `.tmp/transcribe/<tên>-p<N>.txt` | `node tools/content.mjs render <tệp> [--pages 1,3]` |
| Đối chiếu mọi chữ AI ghi vào `session.json` với tệp gốc (và bản chép + OCR của trang ảnh), kiểm cấu trúc; **bắt buộc** trước khi báo xong khi có tệp gốc | `node tools/content.mjs verify <session-id>` |
| Tạo buổi học (từ chối nếu ngày đó đã có buổi) | `node tools/content.mjs new --date 2026-10-02 --title "Part 6: Câu nối" --parts 6 [--time 19:00]` |
| Chép tệp gốc vào `tai-lieu/<id>/`, thêm vào `resources` (tệp chỉ chứa đáp án hoặc lời thoại: `--no-resource`) | `node tools/content.mjs attach <session-id> <tệp…> [--label "…"] [--no-resource]` |
| Điền đáp án theo số câu (`101 A`, `1B 2C`, `101-105: ABCDA`, `101-105 B C D A C`); nguồn: `tai-lieu` (mặc định), `nguoi-hoc`, `tro-ly`. Đổi đáp án tài liệu/người học đang có cần `--overwrite`; khoá 1…N cho bài có số câu khác cần `--by-position` | `node tools/content.mjs answers <session-id> <exercise-id> <tệp-khoá> [--source <nguồn>] [--by-position]` |
| Thêm nhiều từ vựng (dòng, cột bảng tính, bảng Markdown, CSV; từ đã có thì bỏ qua); tự kiểm tra chính tả từ vừa thêm (bộ kiểm tra của Windows, offline: ▲ kèm gợi ý, đối chiếu tệp gốc); `spell` kiểm cả buổi | `node tools/content.mjs vocab <session-id> <tệp.txt>`, `node tools/content.mjs spell <session-id> [--examples]` |
| Phiên âm IPA còn thiếu (gọi mạng, Wiktionary; quy ước kiểu Oxford Learner's, có trọng âm, theo loại từ; `"ipaSource": "wiktionary"`; kiểm chéo với CMUdict và Britfone trong lõi từ điển, in bảng ✔ ▲ •; ghi thêm `ipa2` cho giọng còn lại; không thay phiên âm của tài liệu; chỗ chưa chắc thành `flags`; `--strict`: chỉ ghi bản đã kiểm chéo). Khối `dict` cho từ chưa có (nghĩa theo từ loại, dạng biến đổi, họ từ, đồng nghĩa, trái nghĩa, ví dụ, mức CEFR, hạng tần suất; mỗi mục có `source`): mặc định chỉ tra lõi offline `data/tu-dien-loi.js`; `--online` **gọi mạng** (Wiktionary, vi.wiktionary, Datamuse), chỉ khi người học đồng ý | `node tools/content.mjs ipa <session-id> [--giong us|uk] [--dry-run] [--overwrite] [--strict]`, `node tools/content.mjs dict <session-id> [--online] [--dry-run] [--overwrite] [--word X]` |
| Bài chép chính tả (`dictations[]`) từ transcript và tệp nghe của một bài nghe: Part 1–2 mỗi câu một bài, Part 3–4 mỗi đoạn một bài; `--tach-khoang-lang` căn mốc theo khoảng lặng (ffmpeg nếu có, không thì WinRT trên Windows); `dictation import`: video hoặc âm thanh + phụ đề (SRT, VTT, ASS, TTML, SBV, json3, Whisper JSON, LRC, SAMI, MicroDVD, hoặc `-` dán lời thoại) → bài chép, chép tệp vào `tai-lieu/<id>/video/` (không vào git), `text` là nguyên văn phụ đề; `--youtube <địa chỉ hoặc mã>` thay cho video: video YouTube nhúng, chỉ lưu mã video và lời thoại người học dán (phát khi mở bằng Nhip.cmd; không tải gì từ YouTube); `dictation check`: mốc, tệp, thời lượng; quy trình `docs/agent/chep-chinh-ta.md` | `node tools/content.mjs dictation new <session-id> --from <exercise-id> [--group 10] [--tach-khoang-lang] [--dry-run]`, `… dictation import <session-id> <video> <phụ-đề|-> [--group] [--select 1,3-5] [--offset] [--fps] [--dry-run]`, `… dictation import <session-id> --youtube <mã> <lời-thoại>`, `… dictation check <session-id>` |
| Đề thi thử trên máy (bài `kind: mock` với khối `exam`, 200 câu khung (mini test: `--parts mini` = 100 câu, Nghe 50 + Đọc 50, phần Đọc 35 phút, mẫu mặc định; đề khác kiểu: `--cau` dải số câu **của đề gốc 200 câu**, `--doc-phut`; đề đánh số lại từ 1 thì không đoán Part), khoá từ tệp, tệp nghe xếp theo tên: một tệp, theo Part `part1…`, theo câu `q7`, theo đoạn `p3-32-34`; đề PDF hoặc ảnh; `import` từ bảng CSV/XLSX theo mẫu `docs/mau/de-thi.csv`, Aiken, GIFT; `fill` điền prompt, options, lời đọc Part 1–2 (`transcript`), đoạn văn Part 6–7 (`passages`) từ Markdown của `read`, mơ hồ thì cảnh báo, không gán; `audio` thêm tệp nghe cho đề đã dựng, xếp theo tên như `new`, đã có tệp thì từ chối trừ `--overwrite`; `cues` mốc câu của băng từ khoảng lặng (`cuesSource: "silence"`), số đoạn tiếng phải khớp chính xác số câu, lệch thì không ghi, ngưỡng gợi ý kèm theo); quy trình `docs/agent/de-thi.md`; trong ứng dụng: trang Tạo đề thi thử (Nhip.cmd; nhận cả bảng đề CSV, XLSX, Aiken, GIFT như `import`) | `node tools/content.mjs mock new --date … --title … --audio <tệp…> [--pdf <tệp>] [--key <tệp|->] [--parts L|R|full|mini] [--cau <dải>] [--doc-phut <phút>] [--dry-run]`, `… mock import <tệp>`, `… mock fill <session-id> <exercise-id> <tệp.md|->`, `… mock audio <session-id> <exercise-id> <tệp…> [--overwrite] [--dry-run]`, `… mock cues <session-id> <exercise-id> [--tape <part>] [--min-silence 1.5] [--skip-intro 0] [--dry-run]` |
| Âm thanh từ vựng (gọi mạng): bản ghi người thật từ Wikimedia Commons (chỉ PD, CC0, CC BY, CC BY-SA) cho từ chưa có, tự ghi công; `--sapi`: giọng Windows cho giọng còn trống; `--dry-run`: chỉ tìm, không tải | `node tools/content.mjs audio <session-id> [--giong us,uk,au,ca] [--sapi] [--dry-run] [--overwrite]` |
| Ảnh cho từ cụ thể (gọi mạng): khái niệm theo từ + nghĩa tiếng Việt (Wikidata), ảnh đại diện lên đầu, lọc ảnh không phù hợp, xoá EXIF/GPS. `--auto` tự chọn khi chắc chắn; `--xem` ghép bảng ảnh đánh số trong `.tmp/xem-anh/` để xem rồi `--pick` | `node tools/content.mjs image <session-id> --auto`, `… image <session-id> --xem`, `… image <session-id> --pick <từ>=<File:…>` |
| Liệt kê buổi; kiểm tra nội dung (`content/examples/`: `node tools/content.mjs validate --examples`); đóng gói `data/content.js` | `npm run list`, `npm run validate`, `npm run build` |
| Build + toàn bộ test (dòng cuối là tóm tắt; pytest của `engine/` chỉ chạy khi `engine/` có thay đổi chưa commit, ép bằng `npm run check -- --engine`), rồi xoá `.tmp/` (tệp tạm của agent) trước khi báo xong | `npm run check` (**bắt buộc** trước khi báo xong), `node tools/content.mjs clean` |
| Chạy ứng dụng với dữ liệu SQLite; thử với dữ liệu tạm: `node tools/server.mjs --data .tmp/du-lieu`. Biểu tượng Nhịp TOEIC, `Nhip.cmd` chạy `tools/launch.mjs`: máy chủ ẩn `node tools/server.mjs --tu-tat` (tự tắt khi đóng mọi trang, chờ bộ máy Nói & Viết rảnh), `POST /api/shutdown` để trình cài, gỡ tắt nó | `node tools/server.mjs [--open] [--port 5180] [--data <thư-mục>] [--tu-tat [giây]]`, `node tools/launch.mjs` |
| Máy chủ MCP `nhip` (stdio; cấu hình sẵn trong `.mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`): 13 công cụ bọc đúng các lệnh trên (`nhip_status`, `nhip_list_sessions`, `nhip_get_session`, `nhip_read_material`, `nhip_create_session`, `nhip_save_draft`, `nhip_set_answers`, `nhip_publish`, `nhip_learner_insights`, `nhip_lookup_word` (gọi mạng khi `online`), `nhip_create_dictation`, `nhip_create_mock`, `nhip_fill_mock` (chữ đã có chỉ thay khi `overwrite`, người học yêu cầu)), không xoá, không ghi đè đáp án. `.mcp.json` còn khai `toeic-speaking` của bộ máy Nói & Viết (`docs/agent/noi-viet.md`) | `node tools/mcp-server.mjs` |
| Cài máy chủ MCP `nhip` cho Claude Desktop, Codex của người học (gộp vào tệp cấu hình của chúng, sao lưu tệp cũ). Sửa tệp ngoài dự án: không `--apply` thì chỉ xem; `--apply` chỉ khi người học đồng ý. Trong ứng dụng: Cài đặt → Trợ lý AI → Tự cài | `node tools/content.mjs setup-ai [--apply]` |
| Đóng gói: Windows `dist/Nhip-<phiên bản>-windows-x64.zip` kèm Node.js (`Cai-dat-Nhip.cmd`, gỡ qua Cài đặt → Ứng dụng); macOS `node tools/package.mjs --mac` → `Nhip-<phiên bản>-macos.zip` (`Cai-dat-Nhip.command` tự tải Node.js, ứng dụng trong `~/Applications`); chỉ chép theo danh sách cho phép (không bao giờ có `du-lieu/`, bài học, tài liệu lớp); tự động khi gắn tag `v*`. Kiểm thử cài → gỡ: `node tools/install-e2e.mjs` (workflow `kiem-thu-cai-dat.yml` chạy trên Windows, macOS) | `npm run package` (`node tools/package.mjs [--mac] [--no-runtime]`) |
| Chạy thử tĩnh (tắt cache, không SQLite) | `node tools/serve.mjs`, mở http://localhost:5173 |

`answers` và `vocab` nhận `-` thay cho tệp để đọc stdin. Tệp người học đưa bằng đường dẫn ngoài dự án: `read`, `attach`, `answers`, `vocab` cần thêm `--ngoai-du-an` (Claude Code hỏi người học trước khi chạy).

## Bản đồ thư mục

```
index.html               thứ tự <script> = thứ tự tầng: core → domain → data/content.js → features → app
huong-dan.html           hướng dẫn sử dụng cho người học (cập nhật khi đổi giao diện hoặc cách nhờ AI)
css/tokens.css           mọi màu, cỡ chữ, khoảng cách (sáng + tối)
js/core/                 namespace, utils, html``, markdown, motion, store (schema + migrations), remote (chế độ máy chủ), sw (Nói & Viết client /api/sw), speech, registry, router, ui
js/domain/               toeic, srs, fsrs, sessions, vocab, exercises, stats, backup, content-sync, seed, dictations + dictation-engine (chép chính tả), exam (phòng thi), dict (từ điển), sw + sw-guide (Nói & Viết), notes (ghi chú), principles
js/features/             mỗi trang hoặc tab là một tệp tự đăng ký qua TA.registry (notes.js: ghi chú & nhật ký; shared/selection-card.js; sw*.js: Nói & Viết #/sw — thư viện, phòng luyện Speaking/Writing, lịch sử, xem chấm điểm rubric & sửa đề)
content/sessions/<YYYY-MM-DD>-<slug>/   session.json + lesson.md (nguồn nội dung; agent làm việc ở đây)
content/examples/, content/schema/   mẫu chuẩn Part 1–7 (sao chép cấu trúc từ đây); session.schema.json
content/_inbox/          người học thả tài liệu thô vào đây; trang "Gửi tài liệu" ghi vào <ngày>/ kèm ghi chú _meta.json
tai-lieu/<session-id>/   tệp gốc (DOCX, PDF, audio, ảnh)
data/                    content.js TỰ SINH (npm run build); tu-dien-loi.js lõi từ điển offline, commit sẵn, TỰ SINH bởi `node tools/dict-build.mjs` (NOTICE đi kèm); không sửa tay
tools/                   content.mjs (CLI), server.mjs (máy chủ SQLite), mcp-server.mjs (MCP), package.mjs + install.mjs (gói Windows), dict-build.mjs (dựng lõi từ điển), lib/ (db, extract, pdf, stream, dictation, ipa, dict…), tests/, test.mjs, serve.mjs, evals/
Nhip.cmd                 nhấp đúp để mở Nhịp qua máy chủ cục bộ; Cai-dat-Noi-Viet.cmd cài uv/Python cho Nói & Viết
du-lieu/                 DỮ LIỆU HỌC của người học (không vào git, agent không đụng)
engine/                  bộ máy Nói & Viết (Python 3.12; ADR-006): tools/server.mjs chạy nó, chuyển tiếp /api/sw/*; luật ở docs/agent/noi-viet.md
docs/                    ADR, khoa học học tập; docs/agent/ là quy trình cho agent; docs/mau/ là bảng mẫu (đề thi)
```

## Ranh giới

Luôn:
- Chạy `npm run check` sau mọi thay đổi.
- Viết tiếng Việt có dấu (NFC); ngày dạng `YYYY-MM-DD`. Trả lời người học bằng tiếng Việt.
- Người học nói "hôm nay là …" thì dùng ngày đó, không dùng đồng hồ máy.

Hỏi trước:
- Sửa hoặc xoá nội dung cũ của `lesson.md` (viết thêm ở cuối thì được), sửa đề bài đã có, hoặc đổi một đáp án tài liệu/người học đã có (`answers` từ chối nếu thiếu `--overwrite`; đáp án trợ lý thì được thay, không cần hỏi).
- Xoá bất kỳ tệp nào của người học (`content/_inbox/`, `tai-lieu/`).
- Sửa `js/` hoặc `css/` khi nhiệm vụ chỉ là thêm nội dung.
- Thêm dependency (kể cả thư viện Python của `engine/`; không thành phần GPL, LGPL, NC), bước build hoặc dịch vụ mạng. Máy chủ Nhịp chỉ nghe 127.0.0.1; không mở ra mạng, không nới các kiểm tra Host, Origin, cookie của nó hay khoá `X-Engine-Key` của bộ máy.
- Chạy `setup-ai --apply` (sửa cấu hình Claude Desktop, Codex ngoài dự án).
- Chạy `ipa`, `audio`, `image`, `dict --online`: bốn lệnh gọi mạng (Wiktionary, vi.wiktionary, Datamuse, Wikidata, Wikimedia Commons, Openverse; chỉ qua `tools/lib/wikimedia.mjs`), chỉ chạy khi người học yêu cầu hoặc đồng ý. `dict` không có `--online` thì chỉ tra lõi trên máy, không hỏi.
- Không hỏi được (`claude -p`, agent con, tác vụ hẹn giờ): không làm các việc trên, ghi câu hỏi vào báo cáo (đầu `docs/agent/them-bai-hoc.md`).

Không bao giờ:
- Sửa tay `data/content.js`.
- Đổi tên thư mục buổi hoặc `id` bài, `id` câu sau khi đã build: đó là khoá đồng bộ. Sửa ngày thì chỉ sửa `date`: ứng dụng chuyển buổi cùng từ vựng và bài chưa làm sang ngày mới.
- **Bịa đáp án**, phiên âm hay câu ví dụ gán cho giáo viên. Không có đáp án thì `"answer": null`.
- Đăng tài liệu lớp lên mạng hoặc gửi ra ngoài; tài liệu chỉ lưu cục bộ. Video, âm thanh của người học không bao giờ được gửi đi đâu (tra từ điển, phiên âm chỉ gửi từ tiếng Anh cần tra). Agent không tự tải video hay phụ đề từ YouTube hoặc dịch vụ phát trực tuyến: chỉ nhận tệp người học đưa hoặc lời thoại người học dán (chép chính tả chỉ nhúng); riêng trang Thêm đề Speaking tải video YouTube khi người học tự dán link (yt-dlp, không đọc cookie trình duyệt).
- Chuyển mã sang ES modules hoặc framework.

## Hoàn thành khi

- [ ] `npm run check` đạt: 0 lỗi, 0 test trượt (test bỏ qua kèm lý do là bình thường)
- [ ] Mỗi lưu ý (▲) đã sửa, hoặc lý do giữ được nêu trong báo cáo
- [ ] Tệp gốc (nếu có) nằm trong `tai-lieu/<session-id>/` và có trong `resources`, trừ tệp chỉ chứa đáp án hoặc lời thoại (`--no-resource`)
- [ ] Không có đáp án bịa; đáp án trợ lý đề xuất có `"answerSource": "tro-ly"`
- [ ] Không còn tệp tạm của agent: đã chạy `node tools/content.mjs clean`, không có tệp lạ ở gốc dự án
- [ ] Đã báo cáo cho người học theo mẫu cuối `docs/agent/them-bai-hoc.md`

## Đọc thêm khi cần

| Khi | Đọc |
| --- | --- |
| Thêm hoặc cập nhật nội dung lớp | `docs/agent/them-bai-hoc.md` |
| Bài chép chính tả từ bài nghe của lớp, video kèm phụ đề hoặc video YouTube (mã + lời thoại người học dán); đề thi thử (dựng đề, băng nghe, phiếu trả lời) | `docs/agent/chep-chinh-ta.md`, `docs/agent/de-thi.md` |
| Đồng bộ content → trình duyệt: ai sở hữu trường nào, khoá, mục bị gỡ | `docs/agent/dong-bo.md` |
| Sửa mã ứng dụng (`js/`, `css/`, `index.html`) | `docs/agent/sua-ma.md` |
| Kiến trúc, vì sao không dùng ES modules | `docs/ADR-001-kien-truc.md` |
| Hướng phát triển: v2 (bóc tách, giọng đọc, dữ liệu học, MCP, FSRS, hình ảnh; thay ADR-002); phiên âm, chính tả, ảnh sát nghĩa, gói Windows; v3 đang thực hiện: từ điển và phiên âm chuẩn, nghe chép chính tả (kể cả video kèm phụ đề), đề thi thử trên máy | `docs/ADR-003-nhip-v2.md`, `docs/ADR-004-phien-am-anh-dong-goi.md`, `docs/ADR-005-tu-dien-chep-chinh-ta-de-thi.md`, kế hoạch chi tiết `docs/ke-hoach-v3.md` (**mục 0: tiến độ, tồn đọng, cách tiếp tục**), bản thử ở `docs/thu-nghiem/`; gộp Nói & Viết (v4): `docs/ADR-006-gop-noi-viet.md`, `docs/ke-hoach-v4-gop-noi-viet.md`; chạy G5 bằng swarm Antigravity (mục 11): `docs/swarm/SPEC.md`; lộ trình thực tế v5 (P1–P4) & prompt phiên tiếp theo: `docs/ke-hoach-v5-hoan-thien-thuc-te.md`, `docs/PROMPT-PHIEN-TIEP-THEO.md`; P5 (phát hành `v2.1.0`, dùng thật): `docs/ke-hoach-p5-phat-hanh-va-dung-that.md`; P6 (Speaking: nhập YouTube, bài mẫu vừa giờ, độ trôi chảy): `docs/ke-hoach-p6-speaking.md` |
| Thiết kế tính năng học tập | `docs/khoa-hoc-hoc-tap.md` |
| Sau khi sửa `AGENTS.md`, `docs/agent/`, skill hoặc `tools/` | `tools/evals/README.md` (chạy eval) |
