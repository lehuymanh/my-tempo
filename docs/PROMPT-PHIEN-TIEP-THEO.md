# Prompt sẵn dùng cho phiên tiếp theo (Nhịp v5)

Tài liệu này gom sẵn các mẫu prompt để bắt đầu ngay từng chặng trong `docs/ke-hoach-v5-hoan-thien-thuc-te.md`. Chỉ cần sao chép đúng khối prompt của chặng muốn làm vào phiên mới.

---

## 1. Checklist bắt buộc cho mọi phiên làm việc

- Luôn đọc `AGENTS.md`, `docs/ke-hoach-v5-hoan-thien-thuc-te.md` và `docs/swarm/BO-NHO.md` trước khi lên kế hoạch.
- Tuân thủ `docs/agent/sua-ma.md` (script cổ điển `window.TA`, không ES modules/dependency mới, chuẩn UI `emilkowalski/skills` tập con Web/CSS/UX ưu tiên `AGENTS.md` & `sua-ma.md`, dùng `TA.motion` và `ctx.guard`, giữ sáng mặc định, `375 px` không cuộn ngang) và `docs/agent/noi-viet.md` khi chạm `engine/` hoặc `/api/sw/*`.
- Mọi lệnh `node --test`, `npm run check`, `git push`, `gh` trên bash phải kèm `< /dev/null` để tránh treo chờ stdin.
- Mọi test chạm SQLite tạm trên máy phải đóng kết nối trước khi xoá thư mục tạm (`try { ... } finally { h?.db?.close(); }`) để không lỗi `EBUSY` trên CI `windows-latest`.
- Nếu thay đổi giao diện (`js/`, `css/`, `index.html`), mặc định kiểm chứng bằng **Playwright 1-shot** (`engine/.venv/Scripts/python.exe tools/ui-smoke.py --file-mode` hoặc kịch bản Playwright trong `.tmp/`): sáng & tối ở `1366×768`, `1920×1080`, `375×812` (0 tràn ngang, 0 lỗi console/HTTP). Chỉ dùng `agent-browser` khi cần tự khám phá giao diện chưa rõ selector.
- Kết thúc phiên: `node tools/content.mjs clean < /dev/null`, `npm run check < /dev/null` (và pytest `engine/` nếu có sửa `engine/`), mở PR, chờ CI `Kiểm tra` trên `windows-latest` đạt xanh rồi merge và kéo `main` về sạch.

---

## 2. Chặng P1a — Hoàn thiện phòng luyện & chấm điểm Nói & Viết (`G5c + G5d`)

### 2A. Mẫu dùng với luồng 1 agent (Plan → Execute)

```text
Đọc `AGENTS.md`, `docs/ke-hoach-v5-hoan-thien-thuc-te.md` (mục P1a), `docs/ke-hoach-v4-gop-noi-viet.md` (G5c và G5d), `docs/agent/sua-ma.md`, `docs/agent/noi-viet.md` và `docs/swarm/BO-NHO.md`.

Thực hiện trọn vẹn Chặng P1a (`G5c + G5d`) trên nhánh mới tạo từ `main`:
1. `G5c` — Phòng luyện Nói & Viết trong `#/sw`:
   - Speaking (`Q1–Q11`): hiển thị đề, phát audio/video theo mốc thời gian nếu có, đồng hồ chuẩn bị & ghi âm theo từng câu, nộp bài qua `/api/sw/*` (giữ nguyên mọi kiểm tra `Host`, `Origin`, `X-Engine-Key`).
   - Writing (`Q1–Q8`): đồng hồ theo part, đếm từ, lưu nháp cục bộ qua `ctx.guard` và nộp bài vào bộ máy Python.
2. `G5d` — Lịch sử & màn xem chấm điểm rubric:
   - Danh sách các lượt đã nộp theo đề, trạng thái chờ chấm / đã chấm qua MCP `toeic-speaking`, màn chi tiết từng câu + điểm rubric + nhận xét.
3. Kiểm chứng:
   - Viết/cập nhật test JS (`tools/tests/`) và Python (`engine/tests/` nếu chạm engine); nhớ đóng `h?.db?.close()` trước khi dọn thư mục tạm để qua Windows CI.
   - Chạy `npm run check < /dev/null` (và `npm run check -- --engine < /dev/null` nếu có sửa `engine/`).
   - Khởi động máy chủ cục bộ `node tools/server.mjs` và kiểm tra bằng `agent-browser` (sáng/tối, `1366×768`, `1920×1080`, và smoke không cuộn ngang ở `375×812`).
4. Cập nhật `huong-dan.html` (nếu đổi thao tác), ghi nối vào `docs/swarm/BO-NHO.md`, dọn `.tmp/` bằng `node tools/content.mjs clean < /dev/null`, commit, mở PR, theo dõi CI `Kiểm tra` (`windows-latest`) tới khi xanh rồi merge về `main` và báo cáo ngắn gọn bằng tiếng Việt.
```

### 2B. Mẫu dùng với `/swarm`

```text
/swarm Đọc `AGENTS.md`, `docs/swarm/SPEC.md`, `docs/swarm/QUY-TAC-TOOL.md`, `docs/swarm/BO-NHO.md`, `docs/ke-hoach-v5-hoan-thien-thuc-te.md` (P1a) và `docs/ke-hoach-v4-gop-noi-viet.md` (G5c, G5d).

Triển khai Chặng P1a (`G5c + G5d`) trên nhánh mới từ `main` và điều phối các thành viên theo đúng `QUY-TAC-TOOL.md` (dùng `rg` qua `run_command`, tuyệt đối không gọi `grep_search`):
- `@code`: hoàn thiện phòng luyện Speaking (`Q1–Q11`), Writing (`Q1–Q8`) và màn lịch sử + xem điểm rubric `#/sw/...` đúng chuẩn `window.TA`, `TA.motion`, `ctx.guard`, giữ nguyên kiểm tra `Host`/`Origin`/`X-Engine-Key`.
- `@test`: bổ sung test JS (nhớ `h?.db?.close()` trên Windows) và test E2E/API tương ứng; mọi lệnh CLI kèm `< /dev/null`.
- `@security`: rà soát tuyến `/api/sw/*`, đường dẫn tệp ghi âm/ảnh và không lộ token/bí mật.
- `@ui`: kiểm tra giao diện thật qua `agent-browser` ở chế độ sáng & tối (`1366`, `1920` và smoke không cuộn ngang `375×812`).
- `@docs`: cập nhật `huong-dan.html` nếu cần và ghi nối kết quả vào `docs/swarm/BO-NHO.md`.
- `@exec`: chạy `npm run check < /dev/null` và `node tools/content.mjs clean < /dev/null`.

Chỉ báo cáo hoàn tất sau khi `npm run check` đạt, mở PR, CI `Kiểm tra` trên `windows-latest` xanh và đã merge về `main`.
```

---

## 3. Chặng P1b — Tự học Nói & Viết không cần AI (`G6`)

```text
Đọc `AGENTS.md`, `docs/ke-hoach-v5-hoan-thien-thuc-te.md` (mục P1b — G6), `docs/ke-hoach-v4-gop-noi-viet.md`, `docs/agent/sua-ma.md`, `docs/agent/noi-viet.md` và `docs/swarm/BO-NHO.md`.

Thực hiện Chặng P1b (`G6`) trên nhánh mới từ `main`:
1. Bổ sung chế độ tự luyện Nói & Viết không cần bật trợ lý AI: hiển thị gợi ý khung trả lời, cụm từ trọng tâm và bài mẫu đối chiếu theo câu trong phòng luyện `#/sw`.
2. Thêm bảng tự đánh giá theo rubric TOEIC SW (checklist từng tiêu chí) và lưu kết quả tự đánh giá vào SQLite (`du-lieu/` phía runtime) để người học theo dõi trước/sau khi nhờ chấm lại.
3. Thêm nút "Luyện lại câu vừa làm chưa tốt" giữ nguyên ngữ cảnh đề và câu đó.
4. Thêm test JS/Python (nhớ `h?.db?.close()`), chạy `npm run check < /dev/null`, duyệt giao diện `agent-browser` (sáng/tối, `1366`/`1920`/`375`), cập nhật `docs/swarm/BO-NHO.md`, mở PR, chờ CI Windows xanh rồi merge về `main`.
```

---

## 4. Chặng P2 — Nâng cấp vòng lặp tự học hằng ngày (Listening · Reading · Từ vựng)

```text
Đọc `AGENTS.md`, `docs/ke-hoach-v5-hoan-thien-thuc-te.md` (mục P2), `docs/agent/sua-ma.md` (gồm chuẩn UI `emilkowalski/skills`), `docs/agent/dong-bo.md` và `docs/swarm/BO-NHO.md`.

Thực hiện Chặng P2 trên nhánh mới từ `main` (giữ tương thích cả `Nhip.cmd` lẫn mở trực tiếp `index.html` qua `file://`, không gọi mạng nền, không tăng `SCHEMA`, giữ parity `parseVocabLines` app ↔ CLI):
1. **P2.1 — Mistake Drill (`mistakes`)**: lọc theo Part / loại lỗi / "rất chắc mà sai" / "chưa ôn lại" và chạy phiên ôn 5 hoặc 10 câu ngay tại chỗ (câu trắc nghiệm thật nếu có `m.qid` + `options`, thẻ tự nhớ nếu ghi tay); lưu `drillStreak`/`drillLastAt`/`drillCount` trên lỗi sai, đúng 2 lần ở 2 ngày khác nhau mới đánh dấu `fixed = true`.
2. **P2.2 — Phủ rộng `TA.selCard` & ghi chú 1 dòng**: bảo đảm bôi đen tạo thẻ (`js/features/shared/selection-card.js`, `TA.selCard.placePill`) mượt ở màn xem lại đáp án bài tập/thi thử, transcript chép chính tả và bài mẫu/transcript SW (ẩn khi Thi thật và khi in); thêm ghi chú 1 dòng gắn câu lưu vào `state.notes[]` qua `ref` và hiện ngược lại trong `#/notes`.
3. **P2.3 — Bộ từ gốc TOEIC offline & Nhập CSV/TSV/Anki trên UI**: giữ nguyên `parseVocabLines`, thêm nhập tệp/dán CSV/TSV/Anki (`parseDelimited`) kèm xem trước cột & đổi ánh xạ trước khi lưu, không ghi đè mất tiến độ FSRS đang học; thêm 3 bộ từ khởi động TOEIC offline (`js/domain/vocab-packs.js`) tự làm giàu IPA + `dict` từ lõi `data/tu-dien-loi.js` (0 gọi mạng nền).
4. **P2.4 — Audio Loop A–B (`0,75× / 1× / 1,15×`)**: thanh lặp đoạn A–B dùng chung cho chép chính tả, bài tập nghe (`quiz`) và màn Xem lại đề thi thử (`exam?view=review`), tuyệt đối giữ tĩnh màn Thi thật `exam` (Q4).
5. Bổ sung unit test (`tools/tests/p2-daily-loop.test.mjs`, đóng `h?.db?.close()` nếu chạm SQLite), chạy `npm run check < /dev/null`, duyệt bằng Playwright 1-shot (`tools/ui-smoke.py`) theo chuẩn `emilkowalski/skills` (sáng/tối, `1366`/`1920`/`375`, `break-ui`, không layout shift), cập nhật `huong-dan.html` & `docs/swarm/BO-NHO.md`, mở PR, chờ CI Windows xanh rồi merge về `main`.
```
