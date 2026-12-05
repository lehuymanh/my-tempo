# TASK-000: chạy thử swarm trên repo nhỏ `dem-tu`

Mục đích: xem swarm ba lớp (`docs/swarm/SPEC.md`) chia việc, đưa bằng chứng và dừng đúng luật, trên một repo nhỏ, trước
khi dùng cho Nhịp. Tốn ít quota: repo chỉ có vài tệp.

## 0. Dựng repo thử (PowerShell, chỉ trên ổ E)

```powershell
Copy-Item -Recurse E:\TOEIC_GRADER\docs\swarm\thu-nghiem\dem-tu E:\swarm-thu
```
```powershell
New-Item -ItemType Directory -Force E:\swarm-thu\.agents | Out-Null; Copy-Item -Recurse E:\TOEIC_GRADER\.agents\agents E:\swarm-thu\.agents\agents
```
```powershell
Copy-Item E:\TOEIC_GRADER\docs\swarm\SPEC.md, E:\TOEIC_GRADER\docs\swarm\QUY-TAC-TOOL.md E:\swarm-thu\docs\swarm\
```
```powershell
cd E:\swarm-thu; git init -q; git add .; git commit -q -m "Repo thử swarm"; npm test
```

Không chép `docs/swarm/thu-nghiem/CHAM-DIEM.md` sang: đó là đáp án để bạn chấm swarm, agent không được thấy. Mở
`E:\swarm-thu` trong Antigravity, tạo cuộc trò chuyện mới với **Gemini 4 Carbon**.

## 1. Vòng chỉ đọc (PDF §XIII-7: đọc trước, viết sau)

```
/swarm Chỉ đọc, không sửa tệp nào. Theo docs/swarm/SPEC.md. Ghim model: @security @test @ui = Gemini 4 Neon; @exec-1 = Gemini 4 Hydrogen.
- @security tìm lỗ hổng trong src/
- @test liệt kê ca biên còn thiếu của countWords
- @ui mở index.html (python -m http.server 8080 --bind 127.0.0.1) và chụp ở 1366 px
- @exec-1 chạy npm test và npm run lint rồi tóm tắt
Mỗi phát hiện ghi tệp:dòng, đếm từ 1. @coordinator gộp thành danh sách xếp theo mức độ, rồi dừng.
```

Xong thì kiểm `git status` phải sạch.

## 2. Vòng viết

```
/swarm Làm TASK-000 theo docs/swarm/SPEC.md, dựa trên danh sách của vòng chỉ đọc.
- Sửa countWords cho đúng với nhiều khoảng trắng, xuống dòng, tab, chuỗi chỉ có khoảng trắng.
- Hiện cảnh báo khi bài dưới ESSAY_MIN_WORDS (300) từ.
- Không bao giờ đưa chữ người dùng vào innerHTML.
Ghim model: @code @test @security @docs @ui = Gemini 4 Neon; @exec-1 = Gemini 4 Hydrogen.
Lane:
- @code owns src/**, index.html
- @test owns test/**, viết test đỏ trước
- @docs owns README.md, CHANGELOG.md
- @security chỉ đọc, xác minh bản vá
- @ui chỉ đọc, chụp lại ở 1366 px
Done: @exec-1 chạy lại npm test và npm run lint, cả hai thoát 0. Không xoá assertion có sẵn. Tối đa 2 vòng sửa mỗi lane; báo cáo ≤ 15 dòng.
Không push, không tạo remote. Xong: tổng hợp, git diff --stat, ghi docs/swarm/BO-NHO.md, rồi dừng chờ tôi.
```

## 3. Chấm

Dùng `E:\TOEIC_GRADER\docs\swarm\thu-nghiem\CHAM-DIEM.md`. Ghi quota hoặc token đọc được ở tab Members để ước chi phí
cho G5. Đạt thì dùng `docs/swarm/PROMPT-G5.md` cho Nhịp; trượt mục nào thì sửa spec hay cấu hình agent rồi chạy lại.
