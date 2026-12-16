# Prompt chạy G5 bằng swarm (Antigravity)

Cách dùng:
1. Mở `E:\TOEIC_GRADER` trong Antigravity và mở một cuộc trò chuyện mới, chọn model **Gemini 4 Carbon**.
2. Chạy task mẫu ở `docs/swarm/thu-nghiem/` một lần trước.
3. Dán từng prompt dưới đây, mỗi lần một bước. Sửa dòng "Duyệt" cho đúng ý bạn.

Chia việc theo kế hoạch v4 mục 11:
- Mỗi bước là một lần chạy swarm.
- Trong một bước, 5 sub-agent làm song song trên các tệp khác nhau: @code viết mã; @test viết test từ spec cùng lúc;
  @security, @ui, @docs vào cuộc khi có diff.
- Bước sau chỉ bắt đầu khi bạn đã duyệt bước trước.

## Bước 1: G5a (nền móng)

```
/swarm Làm G5a theo docs/luu-tru/ke-hoach-v4-gop-noi-viet.md mục 10.2, chỉ G5a, theo docs/swarm/SPEC.md.
Duyệt Q12–Q16: theo đề xuất ở mục 10.5.
Bạn là @coordinator: chỉ chia việc, quyết, tổng hợp. Ghim model: @code @test @security @docs @ui = Gemini 4 Neon; @exec-1 = Gemini 4 Hydrogen.
Lane:
- @code owns js/core/sw.js, js/domain/sw.js, js/features/sw.js, css/sw.css, js/core/icons.js, index.html
- @test owns tools/tests/sw.test.mjs, mảng FILES trong tools/test.mjs
- @docs owns AGENTS.md (bản đồ), README.md
- @security chỉ đọc js/core/sw.js
- @ui chỉ đọc, chụp #/sw ở 1366 và 1920 px, sáng và tối, khi bộ máy chạy và khi bộ máy tắt
Done: @exec-1 chạy lại node --test tools/tests/sw.test.mjs rồi npm run check, cả hai thoát 0 (dòng cuối "✔ check đạt"); ảnh của @ui không còn lỗi mức cao. Không xoá assertion.
Tiết kiệm: đọc đúng tệp trong brief; báo cáo ≤ 15 dòng; log dài để @exec-1 tóm tắt; npm run check chỉ chạy một lần ở cuối; tối đa 2 vòng sửa mỗi lane.
Không push, không merge, không tag. Xong: tổng hợp, git diff --stat, nháp mô tả PR, ghi docs/swarm/BO-NHO.md, rồi dừng chờ tôi duyệt.
```

## Bước 2: G5b, thư viện đề và thêm đề (sau khi tôi duyệt G5a)

```
/swarm Làm G5b theo docs/luu-tru/ke-hoach-v4-gop-noi-viet.md mục 10.2, theo docs/swarm/SPEC.md. Đọc docs/swarm/BO-NHO.md trước.
Ghim model: @code @test @security @docs @ui = Gemini 4 Neon; @exec-1 = Gemini 4 Hydrogen.
Lane:
- @code owns js/features/sw-library.js, js/features/sw-writing-edit.js, css/sw.css, index.html
- @test owns engine/tests/e2e/test_nhip_sw_library.py (fixture chạy node tools/server.mjs --data <thư-mục-tạm>), tools/tests/sw-library.test.mjs; viết test từ spec song song với @code
- @security chỉ đọc phần tải tệp lên và hiển thị dữ liệu từ bộ máy
- @ui chỉ đọc, chụp thư viện, thêm đề, sửa đề Writing
- @docs owns huong-dan.html, AGENTS.md (bản đồ)
Done: @exec-1 chạy lại test của G5b rồi npm run check -- --engine, đều thoát 0. Không xoá assertion.
Tiết kiệm như bước 1. Không push, không merge. Xong: tổng hợp, ghi BO-NHO.md, dừng chờ tôi.
```

## Bước 3: G5c, bài đã làm và xem lại (sau khi tôi duyệt G5b)

```
/swarm Làm G5c theo docs/luu-tru/ke-hoach-v4-gop-noi-viet.md mục 10.2, theo docs/swarm/SPEC.md. Đọc docs/swarm/BO-NHO.md trước.
Ghim model: @code @test @security @docs @ui = Gemini 4 Neon; @exec-1 = Gemini 4 Hydrogen.
Lane:
- @code owns js/features/sw-attempts.js, js/features/sw-review.js, js/features/sw-writing-review.js, js/domain/sw.js, css/sw.css, index.html
- @test owns engine/tests/e2e/test_nhip_sw_review.py, tools/tests/sw-review.test.mjs; bài làm mẫu dựng bằng helper của engine/tests/
- @security chỉ đọc phần hiển thị lời nhận dạng, nhận xét (không innerHTML) và phần phát âm thanh qua proxy
- @ui chỉ đọc, chụp danh sách bài làm, xem lại Speaking, xem lại Writing
- @docs owns huong-dan.html
Done: @exec-1 chạy lại test của G5c rồi npm run check -- --engine, đều thoát 0. Không xoá assertion.
Tiết kiệm như bước 1. Không push, không merge. Xong: tổng hợp, ghi BO-NHO.md, dừng chờ tôi.
```

## Bước 4: G5d, chấm và cài đặt (sau khi tôi duyệt G5c)

```
/swarm Làm G5d theo docs/luu-tru/ke-hoach-v4-gop-noi-viet.md mục 10.2, theo docs/swarm/SPEC.md. Đọc docs/swarm/BO-NHO.md trước.
Ghim model: @code @test @security @docs @ui = Gemini 4 Neon; @exec-1 = Gemini 4 Hydrogen.
Lane:
- @code owns js/features/sw-grade.js, phần Nói & Viết trong js/features/settings.js
- @test owns e2e chấm tự động với engine/tests/fake_claude.py
- @security soát khoá Claude API (không ở dạng chữ thường, không vào log) và các cờ của claude -p
- @docs owns huong-dan.html, README.md, engine/CHANGELOG.md
- @ui chụp khối chấm tự động và trang Cài đặt
Done: @exec-1 chạy lại npm run check -- --engine, thoát 0; có test bảo đảm không lộ khoá. Không push, không merge.
Xong: tổng hợp, bảng đối chiếu tính năng các trang cũ (mục 10.2, "Cuối G5"), ghi BO-NHO.md, dừng chờ tôi.
```

## Muốn nhanh hơn (tốn thêm)

- G5b và G5c không dùng chung tệp mã, trừ `index.html` và `css/sw.css`. Muốn chạy song song thì thêm `@code-2`
  (Neon) trong một working copy riêng, giao trọn G5c.
- Cách này vượt cấu trúc 5 sub-agent và tốn khoảng gấp đôi phần token của `@code`, chỉ nên dùng khi cần xong sớm.
- `index.html` và `css/sw.css` khi đó chỉ `@code` sửa; `@code-2` nhờ qua board.
