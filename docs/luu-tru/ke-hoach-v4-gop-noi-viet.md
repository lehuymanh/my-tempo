# Kế hoạch v4: gộp TOEIC Grader (Nói & Viết) vào Nhịp, giao diện sống động

**Trạng thái:** đã duyệt theo đề xuất (2026-12-05): Q1–Q11 lấy đúng cột "Đề xuất" ở mục 8. **G0 xong:**
[ADR-006-gop-noi-viet.md](../ADR-006-gop-noi-viet.md). **G1 xong** (nhánh `feat/2.0-nhip` của repo `TOEIC_GRADER`): Nhịp
ở gốc, Grader ở `engine/` (giữ lịch sử git); test engine 417 qua; test Nhịp qua hết trừ 3 test harness cần
`.claude/settings.json` (xem dưới). **G2 xong:** `toeic-app serve --engine` (chỉ API, cổng tự chọn, dòng JSON
sẵn sàng, khoá `X-Engine-Key` từ biến môi trường `TOEIC_ENGINE_KEY`, từ chối `Origin` và `Host` lạ); API hiện có đã đủ
cho mọi màn (mọi yêu cầu của giao diện cũ đều qua `/api`, trừ tệp AudioWorklet sẽ theo màn ghi âm sang Nhịp ở G6).
**G3 xong:** `tools/lib/engine.mjs` + `tools/server.mjs`: máy chủ Nhịp chạy `serve --engine --exit-on-stdin-close`
bằng Python của `engine/.venv`, khoá mới mỗi lần, chờ dòng sẵn sàng (tối đa 120 giây), chuyển tiếp `/api/sw/<x>` →
`/api/<x>` sau mọi kiểm tra Host/Origin/cookie/`X-Nhip` của Nhịp (không chuyển cookie, Origin, Referer; HTML hay SVG từ
bộ máy được trả kèm `Content-Security-Policy: sandbox`); `GET /api/sw-status` → `{state, message, version}` với
`state` là `missing | stopped | starting | ready | error`, chưa sẵn sàng thì `/api/sw/*` trả 503 kèm trạng thái. Bộ máy
chết khi đang chạy thì khởi động lại sau 1 giây, tối đa một lần mỗi 10 phút; chết lúc khởi động, treo, dòng lạ thì báo
lỗi. Tắt máy chủ: đóng stdin, quá 8 giây thì giết. Máy chủ Nhịp chết bất ngờ thì bộ máy tự tắt (đo thật: 0,7 giây sau
`taskkill /F` tiến trình Node). Dữ liệu, cấu hình của bộ máy: `<thư mục dữ liệu Nhịp>/noi-viet/` (theo Q9).
**G4 xong** (theo bốn câu trả lời của bạn ngày 2026-12-05):
- `.claude/`: chỉ `settings.json`, `launch.json`, `skills/them-bai-hoc/` vào git (`.gitignore`); `settings.json` bạn tự
  chép từ Nhịp.
- `npm run check` chạy pytest của engine khi `engine/` có thay đổi chưa commit, khi gõ `--engine`, hoặc trên CI; dòng
  cuối thêm `engine: …`.
- MCP `toeic-speaking` khai trong `.mcp.json`, dùng `du-lieu/noi-viet/` như bộ máy của máy chủ; không thêm skill, hook.
- AGENTS.md có Nói & Viết (vẫn ≤ 110 dòng); quy trình agent `docs/agent/noi-viet.md`.
- CI `.github/workflows/kiem-tra.yml`: PR vào `main` và chạy tay, máy Windows, Python qua uv.
- Bản sao eval không chép `engine/` (7,6 GB gồm `.venv`, `build`, `dist`), `du-lieu/`, `dist/`.
- Đã merge vào `main` (PR #2, #3); CI lần đầu qua: Nhịp 715/729, engine 422 (phần còn lại bỏ qua có lý do).
**G5: kế hoạch chi tiết ở [mục 10](#10-g5-chi-tiết-trang-nói--viết-trong-nhịp), chạy bằng swarm Antigravity theo
[mục 11](#11-chạy-g5-bằng-swarm-antigravity); chờ duyệt.**

Lệch so với kế hoạch ở G3:
- Đường trạng thái là `/api/sw-status` (không phải `/api/sw/status`) để không lẫn với API của bộ máy.
- Chưa có nút "Thử lại" khi bộ máy lỗi: khởi động lại Nhịp; nút sẽ đi cùng màn Nói & Viết ở G5.
- Còn mở: bộ máy tắt không chủ động dừng lượt chấm `claude -p` đang chạy; chưa kiểm lượt đó kết thúc thế nào khi
  bộ máy thoát (điểm từng câu đã gửi thì đã lưu).

Lệch so với kế hoạch ở G1:
- Tài liệu của Grader nằm ở `engine/docs/` (không phải `docs/engine/`) để giữ nguyên các liên kết tương đối trong
  `engine/README.md` và các kế hoạch cũ.
- `.claude/settings.json` của Nhịp (hook, danh sách quyền) **người học tự chép** vào repo, vì nó nới quyền của Claude;
  có nó thì 3 test harness qua (đã thử trên bản sao). Việc đưa `.claude/` vào git quyết ở G4 (trước đây người học dặn
  không commit `.claude/`).
- Chạy test Nhịp với stdin đã đóng (`npm run check < /dev/null` hoặc từ PowerShell bình thường): khi stdin là một
  ống không bao giờ đóng, một test trong `tools/test.mjs` chờ mãi.
**Dữ kiện:** [nghien-cuu-gop-toeic-grader.md](../nghien-cuu-gop-toeic-grader.md) (gọi tắt "NC", trích `tệp:dòng`).
**Thay thế:** phần D (giao diện kiểu Duolingo, D1–D6) của `E:\TOEIC_GRADER\docs\PLAN_0_8_AUTOGRADE_DUOLINGO.md`.
Phần A (chấm tự động qua Claude Code) đã phát hành ở TOEIC Grader 0.7.1 và được giữ.

**Yêu cầu của người học (nguyên văn):** "gộp vào chương trình này nhé, tái cấu trúc toàn bộ chương trình cũ này,
xây dựng bao quanh harness và architect mới nhưng giao diện theo hơi hướng này, tôi chỉ cần tinh chỉnh lại sao cho
mượt mà, chuyển động hiệu ứng đẹp, sinh động như game ý".

Cách hiểu dùng trong kế hoạch: **Nhịp là chương trình chính** (harness, kiến trúc tầng, giao diện); TOEIC Grader
được tái cấu trúc thành phần **Nói & Viết** nằm trong Nhịp; sau đó tinh chỉnh toàn bộ cho mượt, có chuyển động kiểu
game. Câu Q1 ở mục 8 xác nhận lại cách hiểu này.

## 1. Kết quả cuối, nhìn từ người học

- Mở **một** chương trình (lối tắt "Nhịp"), **một** cửa sổ trình duyệt, **một** thanh điều hướng: Hôm nay, Buổi học,
  Từ vựng, Luyện đề (L&R), **Nói & Viết** (mới), Tiến độ, Cài đặt.
- Nói & Viết có đủ những gì TOEIC Grader 0.7.1 làm được: thư viện đề, thi Speaking 11 câu và Writing 8 câu đúng
  thời gian ETS, luyện câu lẻ và luyện nối nhiều đề, xem lại từng câu, chấm tự động qua Claude Code hoặc dán lời nhắn.
- Trang Tiến độ và trang chủ gộp cả hai thang điểm: L&R 10–990 (của Nhịp) và S&W 0–200 dạng khoảng (của Grader),
  so với điểm mục tiêu.
- Giao diện theo Nhịp (sáng, giấy kẻ ô, xanh mòng két, Be Vietnam Pro) nhưng **sống động hơn**: chuyển trang mượt,
  phản hồi đúng/sai có nảy, điểm đếm lên, hoàn thành bài có hiệu ứng mừng nhẹ. **Màn thi vẫn tĩnh** như máy thi thật.
- Giọng nói không rời máy, như hiện nay ở cả hai chương trình.

## 2. Kiến trúc đề xuất: Nhịp là vỏ, Grader thành "bộ máy Nói & Viết" chạy ngầm

Dựa trên NC §5 (phương án 1, biến thể 1b) nhưng viết lại giao diện theo Nhịp.

```
Trình duyệt (trang Nhịp, script cổ điển, window.TA)
   │  cùng origin 127.0.0.1:5180, giữ nguyên kiểm Host/Origin/cookie/X-Nhip (AGENTS.md:77)
   ▼
tools/server.mjs (Node)  ── /api/... của Nhịp (như cũ)
   │  /api/sw/*  → chuyển tiếp máy chủ-tới-máy chủ, kèm khoá bí mật sinh mỗi lần chạy
   ▼
engine (Python, TOEIC Grader đã bỏ giao diện web): 127.0.0.1:<cổng ngẫu nhiên>, chỉ nhận yêu cầu có khoá
   ├─ pipeline âm thanh (faster-whisper, pyin, webrtcvad, ONNX phát âm): giữ nguyên, giữ hiệu chỉnh
   ├─ chấm: MCP `toeic-speaking`, Claude Code `claude -p`, (Claude API: Q7)
   └─ SQLite riêng của engine (vị trí: Q9)
```

**Vì sao chọn hướng này (tóm tắt NC §5.5):**

| Phương án | Lý do không chọn |
| --- | --- |
| 2. Đưa Nhịp vào FastAPI | Phải viết lại ~21 nghìn dòng công cụ Node và API đồng bộ của Nhịp; mất harness L3, L5 (NC §5.2) |
| 3. Viết lại Grader bằng Node | Không có bản Node của pyin, webrtcvad; whisper khác engine; mất toàn bộ hiệu chỉnh đã nghiệm thu; phá luật 0 dependency (NC §5.3) |
| 4. Hai app ghép lỏng | Không thành "một chương trình" như bạn muốn (NC §5.4) |

**Những luật của Nhịp được giữ:** không thêm gói npm; mã giao diện là script cổ điển, không ES modules
(`AGENTS.md:87`); không nới kiểm tra Host/Origin/cookie (`AGENTS.md:77`), vì trình duyệt chỉ nói chuyện với máy chủ
Nhịp; dữ liệu và giọng nói không gửi ra ngoài (`AGENTS.md:86`).

**Một ngoại lệ phải ghi thành ADR-006:** engine là một runtime Python đi kèm (`AGENTS.md:77` coi thêm dependency
là việc phải hỏi). Ngoại lệ chỉ áp cho thư mục `engine/`; phần Nhịp vẫn 0 dependency. Màn Nói & Viết chỉ chạy khi mở
bằng `Nhip.cmd` (ghi âm cần máy chủ và AudioWorklet), không chạy ở `file://` (Q5).

**Đổi tên để tránh nhầm:** "session" của Grader (một lần làm bài) trùng tên "session" của Nhịp (buổi học)
(NC §4.2). Trong giao diện gọi là **bài làm**; trong mã Nhịp đặt dưới `TA.sw.*`, đường API `/api/sw/attempts/...`.

## 3. Bố cục mã sau khi gộp (đề xuất, theo Q8)

```
<repo>/
  AGENTS.md, CLAUDE.md          bản đồ của Nhịp, thêm mục engine/ và Nói & Viết
  index.html, js/, css/, content/, data/, tools/   Nhịp (thêm js/features/sw-*.js, js/domain/sw-*.js, css/sw.css)
  engine/                       Python: pyproject.toml, uv.lock, src/toeic_grader/ (bỏ web/static), tests/
  docs/                         ADR + kế hoạch của Nhịp; docs/engine/ chứa SPEC, PLAN, LICENSES của Grader
  .claude/                      settings, hook, skill của Nhịp + skill của Grader (real-mic-exam-check, claude-code-grading-run…)
  build/                        dựng bộ cài (Q9)
```

## 4. Harness sau khi gộp

| Lớp (theo `docs/harness.html:212`) | Thêm gì |
| --- | --- |
| L1 Ngữ cảnh | `AGENTS.md`: mục "engine/ (Python)", lệnh chạy, luật riêng (thời gian ETS là nguồn sự thật, không gửi âm thanh, không LLM cục bộ, không GPL/NC khi chưa duyệt) |
| L2 Quy trình | `docs/agent/noi-viet.md`: thêm đề S&W, sửa engine, chấm thử, kiểm mic thật; ADR-006 |
| L3 Công cụ | `tools/content.mjs sw ...` gọi engine (nhập đề, liệt kê bài làm); skill của Grader chuyển sang |
| L4 Hàng rào | quyền deny cho thư mục dữ liệu engine; hook chạy ruff khi sửa `engine/` |
| L5 Đo lường | `npm run check` gọi thêm `pytest` của engine (bằng Python kèm gói, báo rõ nếu thiếu); e2e Playwright (đang có ở Grader) chạy trên trang Nhịp; eval chấm bằng mã cho luồng chấm S&W với `claude` giả (`tests/fake_claude.py` đã có) |

CI Windows (`.github/workflows/dong-goi-windows.yml`) thêm bước dựng Python và chạy test engine.

## 5. Giao diện và chuyển động "như game"

Nền tảng có sẵn, không thêm thư viện (NC §6): CSS transitions/keyframes, Web Animations API (`Element.animate`, gọi
được từ script cổ điển), View Transitions cùng tài liệu (`document.startViewTransition`, có nhánh dự phòng),
`prefers-reduced-motion`.

**5.1 Hệ chuyển động** (một nơi: `css/tokens.css` + `js/core/motion.js` = `TA.motion`):

- Token mới cạnh `--ease-out`, `--ease-spring`, `--dur-1..3` có sẵn (`css/tokens.css:120-125`): thêm `--dur-4` cho
  hiệu ứng mừng, `--ease-bounce` cho nảy, và quy ước khoảng cách trượt.
- `TA.motion.play(el, preset)`: các preset `pop`, `shake`, `rise`, `count-up`, `fill`, `celebrate`; tự kiểm
  `matchMedia('(prefers-reduced-motion: reduce)')` và cài đặt "Hiệu ứng: đầy đủ / nhẹ / tắt" của người học (luật CSS
  giảm chuyển động không chặn được Web Animations, NC §6.1).
- Chỉ hoạt ảnh `transform` và `opacity` cho mượt; hiệu ứng dài nhất ≤ 1,2 s; không chặn thao tác.

**5.2 Chỗ dùng:**

| Khoảnh khắc | Hiệu ứng |
| --- | --- |
| Chuyển trang (hash router) | View Transition: trang cũ mờ trượt ra, trang mới trượt vào; thẻ đề "bay" từ danh sách sang trang đề |
| Trả lời đúng / sai (bài tập, ôn thẻ, chép chính tả) | đúng: nảy + dấu tích vẽ nét; sai: rung ngang nhẹ, không đỏ chói |
| Xong một thẻ ôn, một buổi | thẻ bay ra; thanh tiến độ chạy tới vạch mới |
| Có điểm (xem lại bài S&W, kết quả L&R) | khoảng điểm đếm lên; vòng tiến độ tới mục tiêu chạy dần |
| Hoàn thành một bài thi hoặc đạt mốc mục tiêu | hiệu ứng mừng nhẹ bằng phần tử DOM (không canvas, không âm thanh), một lần |
| Nút, thẻ | nhấn lún xuống, rê nổi lên (đã có một phần, `css/components.css:26-31`, `:119-120`), làm đều cho mọi nút |
| Chấm tự động đang chạy | thanh tiến độ "Đã chấm 4/11 câu" chạy mượt, câu vừa chấm sáng lên |

**5.3 Hiệu năng** (người học chọn 2026-12-05: "BỎ impeccable, DÙNG /vercel-react-best-practices /vercel-optimize";
giữ script cổ điển, đo hiệu năng cục bộ):

- Không dùng skill impeccable nữa; hook của nó đã tắt cho dự án (`.impeccable/config.json`, `hook.enabled: false`).
- Theo các quy tắc không phụ thuộc React của bộ Vercel React Best Practices: chạy song song việc độc lập
  (`async-parallel`), nạp tính năng khi mở tới (`bundle-conditional`), `content-visibility` cho danh sách dài, listener
  cuộn thụ động, gom thay đổi DOM/CSS qua class, dời việc phụ sang `requestIdleCallback`, `defer` cho thẻ script.
- `vercel-optimize` cần một dự án đã deploy lên Vercel nên không áp được (app chạy cục bộ). Thay bằng đo trên máy ở G8:
  thời gian tải từng trang, trace hiệu năng của trình duyệt, khung hình khi chạy hiệu ứng; chỉ sửa chỗ số đo chỉ ra.

**5.4 Không làm:** hoạt ảnh trong màn thi L&R và S&W (`css/exam.css:7-8`, giữ giống máy thi); huy hiệu, XP, bảng xếp
hạng (Q3); hiệu ứng nhấp nháy nhanh.

## 6. Dữ liệu và MCP

- Engine giữ SQLite riêng (mô hình bài làm, điểm từng câu khác hẳn mô hình bài tập của Nhịp, NC §4.2). Nhịp đọc tóm
  tắt qua `/api/sw/summary` để vẽ trang chủ, Tiến độ.
- Chuyển dữ liệu cũ: bản cài mới tìm `%LOCALAPPDATA%\toeic-grader` (đề, bản ghi, điểm) và **chép** sang chỗ mới (Q9),
  giữ nguyên bản cũ cho tới khi bạn xoá.
- MCP: khai cả `nhip` và `toeic-speaking` trong `.mcp.json`; `nhip_learner_insights` thêm phần S&W (chỉ đọc).
- Chấm tự động qua Claude Code giữ các cờ đã chốt (`--strict-mcp-config`, `dontAsk`, `--setting-sources project`,
  `--no-session-persistence`, không `ANTHROPIC_API_KEY`).

## 7. Các phase

Mỗi phase dừng chờ duyệt. Ước lượng là thô.

| Phase | Việc | Kiểm tra | Cỡ |
| --- | --- | --- | --- |
| G0 | Bạn trả lời mục 8; ghi ADR-006 (kiến trúc gộp, ngoại lệ engine) | ADR được duyệt | nhỏ |
| G1 | Dựng repo gộp (Q8): Nhịp ở gốc, Grader vào `engine/`; giữ lịch sử git của Grader; chạy `npm run check` và `pytest` như cũ | cả hai bộ test qua, chưa đổi hành vi | vừa |
| G2 | Engine không giao diện: bỏ phụ thuộc vào `web/static`, thêm chế độ `serve --engine` chỉ nhận khoá bí mật; API JSON đủ cho mọi màn | pytest; test từ chối yêu cầu thiếu khoá | vừa |
| G3 | `tools/server.mjs` khởi động, theo dõi, tắt engine; chuyển tiếp `/api/sw/*`; trạng thái "Bộ máy Nói & Viết đang khởi động / lỗi" | test Node cho chuyển tiếp và vòng đời; giữ nguyên kiểm Origin | vừa |
| G4 | Harness: AGENTS.md, `docs/agent/noi-viet.md`, skill, hook, `npm run check` gọi pytest, CI | `npm run check` một lệnh chạy hết; eval cũ vẫn qua | vừa |
| G5 | Trang Nói & Viết trong Nhịp (script cổ điển, registry): thư viện đề, nhập đề, luyện câu, danh sách bài làm, xem lại, chấm tự động, cài đặt Claude Code | e2e Playwright trên trang Nhịp; `ui-polish` không màu cứng | lớn |
| G6 | Màn thi Speaking, Writing trong phòng thi của Nhịp: ghi âm AudioWorklet, thời gian ETS, Directions, ô soạn Writing; không hoạt ảnh | e2e luồng thi (đang có ở Grader) chuyển sang; thử mic thật | lớn |
| G7 | Trang chủ, Tiến độ gộp hai thang điểm và điểm mục tiêu; `nhip_learner_insights` có S&W | test domain; ảnh màn hình | vừa |
| G8 | Hệ chuyển động (mục 5): token, `TA.motion`, View Transitions, các khoảnh khắc ở 5.2, cài đặt Hiệu ứng | ảnh/clip trước-sau; kiểm giảm chuyển động; không giật (chỉ transform/opacity) | vừa |
| G9 | Đóng gói (Q9), chuyển dữ liệu cũ, gỡ giao diện web cũ của Grader, README, CHANGELOG, giấy phép; phát hành | cài thử trên máy; mở bài cũ thấy đủ | vừa |

Trong G1–G6, giao diện cũ của Grader vẫn chạy được để không mất tính năng; chỉ gỡ ở G9 khi màn mới đã qua e2e.

## 8. Cần bạn quyết

| # | Câu hỏi | Đề xuất |
| --- | --- | --- |
| Q1 | Chiều gộp: Nhịp nhận Grader (Nhịp là chương trình chính)? | **Có**, đúng cách hiểu ở đầu file |
| Q2 | "Giao diện theo hơi hướng này" là giao diện Nhịp; bỏ kế hoạch Duolingo D1–D6? | **Có**: theo Nhịp, bỏ D1–D6 (D0 giữ làm tư liệu) |
| Q3 | Mức "như game" | Chuyển động ở chuyển trang và mọi khoảnh khắc phản hồi (mục 5.2); **không** XP, huy hiệu, bảng xếp hạng; chuỗi ngày giữ như Nhịp đang có |
| Q4 | Màn thi L&R và S&W giữ tĩnh như máy thi thật? | **Có** |
| Q5 | Nói & Viết chỉ chạy khi mở bằng `Nhip.cmd` (không chạy ở `file://`)? | **Chấp nhận** (ghi âm cần máy chủ) |
| Q6 | Nhập video đề từ YouTube (yt-dlp) trái luật Nhịp (`AGENTS.md:86`) | **Bỏ tải YouTube**; vẫn nhận tệp video bạn tự đưa vào. *Đổi ở P6.1 (2026-12-08): tải khi bạn tự dán link, `docs/luu-tru/ke-hoach-p6-speaking.md`* |
| Q7 | Chấm qua Claude API trả phí | **Giữ** nhưng để trong Cài đặt, mặc định ẩn; cách chính là Claude Code tự động, rồi dán lời nhắn |
| Q8 | Repo chung đặt ở đâu | **Repo private `lehuymanh/TOEIC_GRADER`**, tái cấu trúc theo bố cục mục 3 (mã Grader chưa có giấy phép, FFmpeg GPL chỉ duyệt phạm vi "bạn và người quen", NC §4.4); repo Nhịp công khai (nếu có) giữ nguyên |
| Q9 | Bộ cài và chỗ để dữ liệu | **Một bộ cài Inno Setup** (Node + Nhịp + Python + model, khoảng 900 MB, chỉ phạm vi bạn và người quen); dữ liệu cả hai phần ở `%LOCALAPPDATA%\Nhip\du-lieu`, ngoài thư mục cài để cài đè không mất |
| Q10 | Kiểm thử giao diện | **PC/laptop (1366, 1920 px) và chế độ tối**; bỏ kiểm 375 px theo dặn dò trước của bạn |
| Q11 | Tên và phiên bản | **"Nhịp TOEIC" 2.0.0**; TOEIC Grader dừng ở 0.7.1 |

## 9. Rủi ro

- **Tiến trình kép:** engine chết hoặc chậm khởi động (nạp model khoảng vài giây). Cách giảm: G3 có trạng thái rõ,
  tự khởi động lại một lần, Nói & Viết báo lỗi chứ không làm hỏng phần còn lại của Nhịp.
- **Viết lại màn thi:** dễ lệch thời gian ETS. Cách giảm: chuyển nguyên bộ e2e thời gian của Grader (log pha từng
  câu) sang chạy trên màn mới trước khi gỡ màn cũ.
- **Kích thước:** gói khoảng 900 MB vì Python và model; Nhịp hiện ~38 MB (NC §1.7).
- **Giấy phép:** chỉ phát hành trong phạm vi đã duyệt (A1) cho tới khi bạn quyết khác.
- **Chuyển động quá tay:** gây mất tập trung (ngược `docs/khoa-hoc-hoc-tap.md:18`). Cách giảm: cài đặt Hiệu ứng ba
  mức, tôn trọng giảm chuyển động của hệ điều hành, chế độ tập trung giữ yên tĩnh.

## 10. G5 chi tiết: trang Nói & Viết trong Nhịp

**Mục tiêu.** Mở Nhịp bằng `Nhip.cmd` là có mục **Nói & Viết** làm được mọi việc của TOEIC Grader 0.7.1, trừ màn thi:
- xem thư viện đề, thêm đề;
- xem bài đã làm và xem lại từng câu;
- chấm tự động.

Màn thi, ghi âm và luyện câu ở G6.

**Hiện trạng (đếm từ mã ở `main`, 2026-12-05).**
- Giao diện cũ của Grader có 13 trang HTML và 31 tệp JS (6.598 dòng), cộng `app.css` 1.429 dòng.
- Bộ máy có 65 route API; tất cả đã gọi được qua `/api/sw/*` từ G3.
- Nhịp đăng ký trang qua `TA.registry.page`. Thanh điều hướng xếp theo `nav.order`: Trang chủ 10, Lịch học 20, Ôn tập 30, Từ vựng 40, Bài tập 50, Lỗi sai 60, Tiến độ 70, Gửi tài liệu 75.
- `js/core/icons.js` chưa có biểu tượng micro.

**10.1 Trang cũ đi đâu**

| Trang cũ (`engine/src/toeic_grader/web/static/`) | Trong Nhịp | Phase |
| --- | --- | --- |
| `index.html` (`home.js`, `video-import.js`, `writing-import.js`, `menu.js`) | `#/sw`: Thư viện đề, Bài đã làm, Thêm đề | G5b, G5c |
| `writing-edit.html` | `#/sw/writing/:id/edit` | G5b |
| `review.html` (`review.js`, `claude-ask.js`, `claude-code-grade.js`, `claude-api.js`) | `#/sw/review/:id` | G5c, G5d |
| `writing-review.html` | `#/sw/writing-review/:id` | G5c, G5d |
| `settings.html` (`claude-connect.js`, …) | các mục trong trang Cài đặt của Nhịp | G5d |
| `practice.html`, `practice-queue.js` | `#/sw/practice` | G6, cần màn thi (Q13) |
| `exam.html`, `video-exam.html`, `writing-exam.html`, `mic-check.html`, `recorder*.js` | phòng thi Nói & Viết | G6 |
| `marker.html` (1.056 dòng) | `#/sw/marker/:id` | G6 (Q13) |
| `stability.html`, `styleguide.html` | bỏ (công cụ phát triển) | G9 |
| Nhập đề từ YouTube | bỏ (Q6); có lại ở P6.1 (bạn tự dán link) | – |

**10.2 Các bước.** Mỗi bước dừng lại báo cáo và chờ duyệt (Q16).

*G5a: Nền móng (cỡ nhỏ đến vừa).*
- `js/core/sw.js` → `TA.sw.api`:
  - `get`, `post`, `put`, `del` tới `/api/sw/*`, cookie cùng nguồn, `X-Nhip: 1` cho lệnh ghi;
  - lỗi JSON của bộ máy đổi thành câu tiếng Việt;
  - `TA.sw.status()` đọc `/api/sw-status`;
  - chỉ bật khi trang có `meta nhip-server`, như `js/core/remote.js`.
- `js/domain/sw.js`, hàm thuần, test được: khoảng điểm 0–200 và cấp ETS; trạng thái bài làm (đang phân tích, chờ chấm, đã chấm); gom bài theo ngày; tên dạng câu.
- `js/features/sw.js`: trang `#/sw` "Nói & Viết" (nav `order: 55`, sau Bài tập; Q14) và lệnh trong bảng Ctrl K. Thẻ trạng thái bộ máy theo từng trường hợp:
  - đang khởi động: tự hỏi lại mỗi 2 giây, tối đa 2 phút;
  - lỗi: thông điệp lỗi kèm "mở lại Nhịp";
  - chưa cài: `cd engine; uv sync`;
  - mở bằng `file://`: "Mở bằng Nhip.cmd để dùng Nói & Viết" (Q5).
- Thêm biểu tượng micro vào `js/core/icons.js`.
- `css/sw.css` chỉ dùng token.
- `index.html`: thêm thẻ script đúng tầng; thêm tệp core và domain vào `FILES` của `tools/test.mjs`.
- Kiểm tra:
  - `tools/tests/sw.test.mjs`: client dựng đúng URL và header, xử lý 503/401; các hàm định dạng.
  - `ui-polish` tự quét `css/sw.css`.
  - Xem trang ở 1366 và 1920 px, sáng và tối, cả khi bộ máy chạy lẫn khi bộ máy tắt.

*G5b: Thư viện đề và thêm đề (cỡ lớn).*
- Thư viện: đề Speaking (gói ảnh và âm thanh, video) và đề Writing lấy từ `GET /exams`.
  - Thẻ đề có tên, loại, đủ 11 hay 8 câu chưa, nguồn.
  - Lọc theo loại, tìm theo tên; danh sách dài dùng `content-visibility`.
- Thao tác: đổi tên, xoá vào thùng rác và khôi phục, xuất gói (`/exam/export`), tách đề từ video (`/exam/split`, có tiến độ).
- Thêm đề:
  - Tải video lên (`POST /videos/upload`, theo luồng qua máy chủ Nhịp, có thanh tiến độ và nút huỷ); bộ máy tự đánh mốc nếu video có tiếng bíp.
  - Đề Writing từ Word, PDF hoặc ảnh (`POST /writing/import`), rồi màn sửa đề Writing (`/writing/draft`, `/writing/source`, ảnh).
  - Không có YouTube.
- Đề video thiếu mốc: hiện cách nhờ Claude đánh mốc (prompt MCP `mark_video_exam`) cho tới khi màn đánh mốc sang Nhịp ở G6.
- Kiểm tra: bộ e2e Playwright đầu tiên trên trang Nhịp. Fixture mới chạy `node tools/server.mjs --data <thư-mục-tạm>` với bộ máy thật trong `engine/.venv`. Kịch bản: tải một video tự sinh (`engine/tests/video_gen.py`) và một đề Writing mẫu, thấy hai đề trong thư viện, rồi đổi tên, xoá, khôi phục.

*G5c: Bài đã làm và xem lại (cỡ lớn).*
- Danh sách bài làm Speaking và Writing (`GET /sessions`, `GET /writing/sessions`): ngày, đề, phần đã làm, trạng thái, khoảng điểm. Xoá thì hỏi xác nhận.
- Xem lại Speaking, theo từng câu:
  - nghe lại bản ghi (`/sessions/{id}/audio/{q}`, tua được qua máy chủ);
  - đề (ảnh, chữ), lời nhận dạng, số đo (tốc độ, ngắt nghỉ, phát âm);
  - phản hồi âm vị: đánh dấu "đúng rồi" hoặc hoàn tác (`/phone-feedback`);
  - điểm và nhận xét từng câu; tổng kết, khoảng điểm, cấp ETS;
  - nút phân tích lại (`/analyze`).
- Xem lại Writing: câu hỏi, bài viết, số từ, điểm, nhận xét, tổng kết.
- Kiểm tra: e2e mở bài làm mẫu (dựng sẵn trong thư mục dữ liệu tạm bằng helper của `engine/tests/`); test domain cho cách hiện điểm.

*G5d: Chấm và cài đặt (cỡ vừa).*
- Khối "Chấm tự động (Claude Code)" ở hai trang xem lại:
  - trạng thái Claude Code, nói rõ gửi đi những gì (không gửi bản ghi âm);
  - bắt đầu, tiến độ "Đã chấm 4/11 câu", nút dừng;
  - chưa dùng được thì chỉ còn một dòng hướng dẫn, cùng cách "Chép lời nhắn" như cũ.
- Chấm qua Claude API (trả phí) chỉ hiện khi bật trong Cài đặt (Q7).
- Trang Cài đặt của Nhịp (Q15):
  - mục "Trợ lý AI" sẵn có thêm phần kết nối `toeic-speaking` với Claude Desktop, cạnh `nhip`;
  - mục mới "Nói & Viết": nơi lưu dữ liệu, mở thư mục, khoá Claude API (ẩn mặc định; khoá lưu như hiện nay, không bao giờ ở dạng chữ thường);
  - phần thu âm sang G6.
- Kiểm tra: e2e chấm tự động trọn vòng từ trang Nhịp với `claude` giả (`engine/tests/fake_claude.py`); test bảo đảm không lộ khoá.

*Cuối G5.*
- Cập nhật `huong-dan.html` (hướng dẫn người học), bản đồ trong AGENTS.md (`js/features/sw*.js`), README, CHANGELOG.
- `npm run check` đạt.
- Ảnh chụp ở 1366 và 1920 px, sáng và tối.
- PR kèm bảng đối chiếu từng tính năng của các trang cũ, để không sót.

**10.3 Không làm ở G5.**
- Màn thi, ghi âm, luyện câu, đánh mốc video: G6.
- Trang chủ và Tiến độ: G7.
- Hiệu ứng: G8. G5 chỉ dựng sẵn class để G8 gắn vào.
- Gỡ giao diện cũ: G9.

**10.4 Rủi ro.**
- Viết lại khoảng 3.000 dòng JS cũ dễ sót tính năng. Cách giảm: bảng đối chiếu ở cuối G5; giao diện cũ vẫn chạy được cho tới G9.
- Video lớn đi qua proxy trong một yêu cầu, không chia khúc. Với máy cục bộ là đủ; nếu chậm, G6 chuyển sang giao thức tải chia khúc của Nhịp.
- Dữ liệu thử chưa thật (Q12).

**10.5 Cần bạn quyết (G5)**

| # | Câu hỏi | Đề xuất |
| --- | --- | --- |
| Q12 | Dữ liệu để thử G5 | **Dữ liệu giả tự sinh** cho mọi test. Chỉ khi bạn cho phép mới xem thêm một lần bằng bản sao dữ liệu TOEIC Grader cũ (`%LOCALAPPDATA%\toeic-grader`) chép vào `.tmp/` |
| Q13 | Luyện câu và màn đánh mốc video chuyển sang G6 cùng màn thi? | **Có**: chúng chỉ chạy được khi Nhịp đã có màn thi |
| Q14 | Vị trí trên thanh điều hướng | **Mục mới "Nói & Viết" sau "Bài tập"** (`order: 55`) |
| Q15 | Cài đặt Nói & Viết để ở đâu? | **Gộp vào trang Cài đặt của Nhịp** (mục Trợ lý AI và mục Nói & Viết), không làm trang cài đặt riêng |
| Q16 | Duyệt từng bước G5a–G5d hay cả G5 một lần? | **Từng bước**, mỗi bước dừng báo cáo |

**10.6 Việc còn treo từ G1–G4** (không nằm trong G5, làm khi bạn muốn).
- Eval với agent thật (S1, S4) sau lần sửa AGENTS.md ở G4.
- Kiểm xem lượt chấm `claude -p` đang chạy kết thúc ra sao khi bộ máy tắt (G3).
- Các mục harness ở mục 4 chưa làm: `tools/content.mjs sw …`, hook ruff khi sửa `engine/`, quy tắc deny cho thư mục dữ liệu của bộ máy, eval chấm Nói & Viết với `claude` giả.
- Cấu hình Claude Desktop của bạn: nếu `toeic-speaking` còn trỏ vào `E:\TOEIC_GRADER`, đổi thành `…\engine`.

## 11. Chạy G5 bằng swarm (Antigravity)

Thêm ngày 2026-12-05: phiên sau dùng Google Antigravity với swarm ba lớp theo PDF "Gemini 4 Neon" (17 trang) bạn gửi.

**Tệp.** Spec `docs/swarm/SPEC.md`; cấu hình từng agent `.agents/agents/*.md`; quy tắc tool `docs/swarm/QUY-TAC-TOOL.md`;
bộ nhớ chung `docs/swarm/BO-NHO.md`; prompt từng bước `docs/swarm/PROMPT-G5.md`; task mẫu `docs/swarm/thu-nghiem/`.

**Ba lớp.**
- `@coordinator` (Gemini 4 Carbon, một): chia việc, quyết, tổng hợp; không tự viết mã.
- Năm sub-agent Gemini 4 Neon: `@code`, `@test`, `@security`, `@docs`, `@ui`.
- `@exec-<n>` (Gemini 4 Hydrogen): lint, test hẹp, tóm tắt log; chạy lại mọi kiểm tra mà sub-agent báo đạt, nên mỗi
  kết quả được một model khác kiểm.

**Luật 6–10** (cách thực thi ở `SPEC.md` mục 3): mỗi task một chủ (`OWNS`, `MUST NOT TOUCH` trong brief); tool theo
`QUY-TAC-TOOL.md`; bằng chứng là lệnh, mã thoát, dòng tóm tắt; mọi agent đọc cùng `AGENTS.md`, spec, bộ nhớ chung; không
push, merge, tag: `@coordinator` tổng hợp, bạn duyệt và quyết.

**Thứ tự.**
1. Chạy thử `docs/swarm/thu-nghiem/TASK-000.md` trên repo nhỏ `E:\swarm-thu`, chấm bằng `CHAM-DIEM.md`, ghi quota đã tốn.
2. G5a → G5b → G5c → G5d, mỗi bước một lần `/swarm`, dừng chờ duyệt (Q16).

**Chia việc trong một bước.** Song song theo tệp, không theo bước nối tiếp: `@code` viết mã trong khi `@test` viết test
từ spec; `@security`, `@ui`, `@docs` vào khi có diff; `@exec-1` kiểm cuối.

| Lane | G5a | G5b | G5c | G5d |
| --- | --- | --- | --- | --- |
| `@code` | `js/core/sw.js`, `js/domain/sw.js`, `js/features/sw.js`, `css/sw.css`, biểu tượng | `sw-library.js`, `sw-writing-edit.js` | `sw-attempts.js`, `sw-review.js`, `sw-writing-review.js` | `sw-grade.js`, phần Nói & Viết của `settings.js` |
| `@test` | `tools/tests/sw.test.mjs` | e2e thư viện, thêm đề | e2e xem lại | e2e chấm với `claude` giả |
| `@security` | client `/api/sw` | tải tệp lên, dữ liệu từ bộ máy | lời nhận dạng, nhận xét, âm thanh | khoá Claude API, cờ `claude -p` |
| `@docs` | bản đồ AGENTS.md, README | `huong-dan.html` | `huong-dan.html` | `huong-dan.html`, README, CHANGELOG |
| `@ui` | `#/sw` | thư viện, thêm đề | bài làm, xem lại | khối chấm, Cài đặt |

`index.html` và `css/sw.css` mỗi bước chỉ `@code` sửa. Muốn G5b và G5c chạy cùng lúc thì thêm `@code-2` trong working
copy riêng (`PROMPT-G5.md`, mục cuối); cách này tốn khoảng gấp đôi token của lane mã.

**Chi phí.** Swarm tốn khoảng 4–5 lần một agent đơn (PDF). Giữ thấp bằng cách:
- brief chỉ ghi đúng tệp cần đọc;
- báo cáo ≤ 15 dòng, vì token ra đắt gấp 5 lần token vào;
- log dài giao `@exec` tóm tắt;
- `npm run check` chỉ chạy một lần cuối bước; pytest engine chỉ chạy khi `engine/` đổi;
- tối đa 2 vòng sửa mỗi lane;
- gỡ thành viên đã xong.

**Cần kiểm khi mở Antigravity.** Tên trường frontmatter và tên tool trong `.agents/agents/*.md` lấy theo PDF. Đối chiếu
với bản Antigravity đang dùng: tên tool sai có thể làm agent treo. Model Neon, Hydrogen không ghim được trong
frontmatter (chỉ có `inherit`, `flash`, `pro`), nên `@coordinator` ghim lúc chia việc; xem lại ở tab Members.
