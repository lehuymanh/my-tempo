# Kế hoạch Nhịp `v2.2+` — Lộ trình v6 (Từ điển Hình ảnh 4800 TOEIC & Hoàn thiện L·R·S·W)

- **Ngày lập & chốt:** 2026-12-08 (cập nhật theo mốc `main` @ `352016f`, sau phát hành `v2.1.0`, P5, P6 Speaking và Audit UX máy tính PR #30).
- **Trạng thái các lộ trình trước:** v1–v2 hoàn tất, v3 đạt 95%, O1a–O1c hoàn tất, v4 (`G0–G9`) hoàn tất lõi tại `v2.0.0`, v5 (`P1–P4`) hoàn tất 100%, P5 phát hành `v2.1.0` (Windows + macOS) hoàn tất, P6 Speaking (YouTube, bài mẫu vừa giờ, số đo trôi chảy, kiểm thử đa góc nhìn) & Audit UX máy tính (#30) hoàn tất.
- **Cập nhật 2026-12-10:** V6-VD Đợt 1 và V6-C bước 1 đã phát hành ở `v2.2.0`. Các chặng còn mở (V6-A, V6-B, V6-C bước 2+) đã gộp vào `docs/luu-tru/ke-hoach-v7.md`; đọc tệp đó trước.

---

## 1. Thứ tự triển khai đã duyệt

```mermaid
flowchart LR
    V6VD1["1. V6-VD Đợt 1\nTừ điển Hình ảnh 4800 TOEIC\nHạ tầng + #/visual-dict\n+ Trọn Stage 01 (24 trang)"] --> V6A["2. V6-A · Ổn định & Phủ E2E\nDọn doc drift + Restart engine\nFix Volume phòng thi\nPhủ Playwright E2E #/sw/*"]
    V6A --> V6VD2["3. V6-VD Đợt 2+\nCuốn chiếu Stage 02 → 10\n(257 trang còn lại)"]
    V6A --> V6B["4. V6-B · Luyện sâu S&W\nHàng đợi #/sw/practice\nPhát âm 5-PA + 3 mức hiệu ứng"]
    V6B --> V6C["5. V6-C · L&R & FSRS\nTSL/NGSL/BSL/NAWL\nDự báo FSRS 14 ngày\nPacing Coach P5–6 + Sổ ETS"]
```

---

## 2. Chặng V6-VD — Từ điển Hình ảnh `4800 Visual TOEIC` (Giữ nguyên cốt lõi tranh gốc)

### Nguyên tắc thiết kế cốt lõi
- **Giữ nguyên 100% hình ảnh minh hoạ sinh động & thiết kế chuẩn của sách gốc** (`4800 VISUAL TOEIC WORDS.pdf`): nét vẽ đen trắng, mũi tên chấm đỏ chỉ từ, bố cục sổ tay gáy xoắn, từ tiếng Anh và phiên âm IPA gốc. Không dùng AI vẽ lại ảnh, không thay trang sách bằng thẻ chữ rời rạc.
- **Bản quyền & riêng tư (`AGENTS.md`):** tuyệt đối không đưa PDF, ảnh trang sách, ảnh Việt hoá hay ảnh cắt vào git hoặc gói `Nhip-*.zip`. Toàn bộ dữ liệu trích từ sách lưu cục bộ tại `tai-lieu/visual-toeic/` (đã nằm trong `.gitignore`, bị `tools/package.mjs` chặn khỏi gói phát hành, và đọc trực tiếp được trên cả `Nhip.cmd` lẫn `file://`).
- **Kiến trúc 3 lớp trên cùng 1 nguồn dữ liệu JSON:**
  1. **Lớp 1 — Trang sách đã Việt hoá phần chữ Hàn (`tai-lieu/visual-toeic/vi/pXXX.webp`):** dùng Pillow cục bộ lấy màu nền khớp quanh từng thanh mục hồng, huy hiệu đỏ (`암기`, `어법`, `혼동주의`, `유의어`, `의미`, `복수형`, `어휘 강화`), tiêu đề Unit, câu dịch và bìa Stage để vẽ chữ tiếng Việt Unicode sắc nét, không đụng vào tranh vẽ hay chữ Anh/IPA.
  2. **Lớp 2 — Trình đọc Sách Tranh Tương tác (`#/visual-dict`):** hiển thị trang sách ở trung tâm; công tắc **Bản Việt hoá / Bản gốc**; công tắc **"Tấm lọc đỏ" (Hiện / Ẩn nghĩa Việt trong ô từ)** tận dụng đúng khoảng trắng lọc mực đỏ của sách để tự nhớ chủ động; bấm bất kỳ từ nào trên trang để nghe phát âm Mỹ/Anh/0,6×, xem nghĩa theo ngữ cảnh tranh + ghi chú ngữ pháp và bấm **`+ Thêm vào FSRS`** 1 chạm.
  3. **Lớp 3 — Tranh minh hoạ cắt gọn (`crops/*.webp`) gắn tự động vào Từ điển & Thẻ FSRS:** hiện ở chi tiết từ (`#/vocab`), kết quả tra từ điển (`dict-view.js`), và **chỉ ở mặt sau thẻ ôn `#/review`** (không lộ đáp án ở mặt trước), kèm liên kết mở đúng trang sách chứa từ đó.

### Cuốn chiếu theo đợt
- **Đợt 1 (nhánh `feat/v6-visual-dict-stage1`):**
  - Công cụ cục bộ `tools/visual-dict.mjs` + `tools/lib/visual-dict-render.py` (trích 281 trang WebP, nhận diện vùng màu/thẻ từ theo pixel, kết xuất trang Việt hoá & ảnh cắt, xuất `tai-lieu/visual-toeic/catalog.js`).
  - Việt hoá trọn **Stage 01** (`24` trang: bìa `Stage 01` + Unit `001–011` + `Bài kiểm tra`, ~466 từ) kèm kiểm tra trực quan từng trang kết xuất.
  - Giao diện `js/domain/visual-dict.js`, `js/features/visual-dict.js`, nối vào `views.js`, `vocab.js`, `review.js`, `dict-view.js`, `palette.js`, `index.html`, `css/pages.css`, `huong-dan.html`, và bộ test `tools/tests/visual-dict.test.mjs`.
- **Đợt 2+:** sau khi chốt chất lượng Stage 01, cuốn chiếu Stage 02 → Stage 10 (mỗi đợt 2–3 Stage song song).

---

## 3. Chặng V6-A — Ổn định, Dọn lệch Tài liệu & Phủ kín E2E

1. **Vá vận hành:** thêm `POST /api/sw-restart` và nút **Khởi động lại bộ máy** trên `#/sw`; đảm bảo tắt sạch `claude -p` khi đóng máy chủ; giữ nguyên thanh Volume trong `exam.js` `patchCurrent`; mở rộng MCP `nhip_create_dictation` hỗ trợ YouTube.
2. **Dọn lệch tài liệu:** đồng bộ các tài liệu cũ với thực tế sau `v2.1.0` & P6.
3. **Phủ Playwright E2E:** mở rộng `tools/ui-smoke.py` mặc định phủ trọn các trang chính (gồm `#/visual-dict`, `#/settings`, `#/sw`, `#/practice`, `#/calendar`) và bổ sung bộ E2E cho Speaking, Writing, Video Marker và chấm tự động `fake_claude.py`.

---

## 4. Chặng V6-B — Luyện sâu Nói & Viết, Phát âm 5-PA & Chuyển động

1. **Hàng đợi luyện nối nhiều đề (`#/sw/practice`):** ghép câu lẻ từ nhiều đề S&W, sắp xếp thứ tự, hiện tổng thời gian dự kiến và chạy nối tiếp liền mạch.
2. **Phát âm mức âm vị cục bộ (`5-PA`):** hiện trạng thái & hướng dẫn nạp model `wav2vec2-xlsr-53` INT8 trong `#/settings#noi-viet`, tổng hợp Top âm vị hay sai xuyên suốt nhiều bài Speaking kèm lối mở luyện lại.
3. **Chế độ Hiệu ứng 3 mức (`đầy đủ / nhẹ / tắt`):** chọn trong `#/settings` (`settings.motion`, giữ `SCHEMA = 4`, tôn trọng `prefers-reduced-motion` và giữ phòng thi `Thi thật` tĩnh tuyệt đối).

---

## 5. Chặng V6-C — Trí thông minh Tự học L&R, Từ điển & FSRS

1. **Làm giàu lõi từ điển offline (`data/tu-dien-loi.js`) & Từ điển học tập TOEIC có cấu trúc (`data/tu-dien-hoc-tap.js`):**
   - **Đã hoàn tất Bước 1 (PR hiện tại):** nạp đủ **TSL 1.2, NGSL 1.2, BSL 1.20, NAWL 1.2** (CC BY-SA 4.0 / CC BY 3.0) vào `data/tu-dien-loi.js` (11.990 lemma, 3,83 MB); vá 3 lỗi parser Wiktionary (`tools/lib/dict.mjs`); nâng cấp bộ chấm điểm `scoreExample` theo chuẩn GDEX-TOEIC; nâng cấp giao diện `dict-view.js` theo cấu trúc học tập hợp nhất (Nghĩa → Giải thích → Ví dụ song ngữ + nút *Ẩn ví dụ* + *Cụm từ & cấu trúc* + *Lưu ý sử dụng* + trích câu từ chính bài học `tai-lieu` + dải *Tra thêm* hợp pháp Cambridge / Oxford / YouGlish); dựng công cụ kiểm định GDEX `tools/learner-dict.mjs` và hoàn thiện **Pilot 100 từ TSL đầu tiên** vào `data/tu-dien-hoc-tap.js`.
   - **Cuốn chiếu tiếp theo (sau khi duyệt Pilot):** mở rộng `data/tu-dien-hoc-tap.js` bằng dây chuyền `flash` 3 lớp theo 3 đợt có checkpoint: **1.200 từ TSL → 2.900 từ (+BSL) → 4.000 từ (+NGSL/CEFR B1–B2)**.
2. **Dự báo FSRS 14 ngày, True Retention % & Tiến độ 10 Stage:** bổ sung trên `#/progress` và hộp *Bộ từ 4800 TOEIC* ở `#/vocab`.
3. **Pacing Coach Part 5–6, `Ctrl K` mở rộng & Sổ điểm thi thật ETS:** huấn luyện tốc độ Part 5–6 trong chế độ Luyện của `#/quiz`; tìm thêm Ghi chú, Chép chính tả và Đề S&W trong `Ctrl K`; sổ ghi điểm thi thật ETS đối chiếu với điểm ước tính/AI.
