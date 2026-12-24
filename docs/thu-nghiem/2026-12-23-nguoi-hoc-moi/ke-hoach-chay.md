# Kế hoạch chạy đợt kiểm thử "người học mới tải Nhịp về"

> **Cho agent thực hiện:** người điều phối tự làm Việc 1–4, 7 (superpowers:executing-plans); Việc 5, 6 giao cho agent con đúng như thiết kế. Đánh dấu `- [x]` khi xong.

**Mục tiêu:** biết trạng thái mọi nút trong ba mảng, biết người mới vướng ở đâu, và giao danh sách lỗi tái hiện được.

**Cách làm:** chạy trên gói tải về thật (do `tools/package.mjs` tạo, giải nén ở thư mục tạm). Một script bấm nút lo phần đếm được; năm agent lo phần cần phán đoán.

**Công cụ:** Node 22, Python 3.12 và Playwright của `engine/.venv` trong bản sao, Chromium có sẵn, Whisper small, Kokoro FP16.

**Thiết kế:** `thiet-ke.md` cùng thư mục (đã duyệt 23/12/2026). Người thực hiện đọc cả hai.

## Ràng buộc chung

- Không sửa `js/`, `css/`, `engine/`, `index.html`. Không chạy máy chủ từ thư mục dự án gốc, không đụng `du-lieu/`.
- `node tools/server.mjs` luôn kèm `--port` và `--data` trỏ vào thư mục tạm. Lệnh này không có `--help`: cờ lạ vẫn mở máy chủ thật.
- Không chạy `yt-dlp`, không bấm nút tải phụ đề, tải video hay cài trình tải YouTube.
- Chấm bằng Claude tối đa một bài Nói, một bài Viết.
- Kết quả kịch bản chỉ có: *Đạt*, *Lỗi*, *Chưa chạy (lý do)*.
- Mức lỗi: P0, P1, P2, P3, Đề xuất (thiết kế, mục 9).

## Điều dễ làm hỏng kết quả

Mỗi dòng có một phép thử ở Việc nêu trong ngoặc.

1. Script báo "phản hồi tốt" cho nút chết vì đồng hồ hay hoạt ảnh tự đổi trang → so với mức tự đổi khi không bấm (Việc 2).
2. Script báo "nút chết" cho nút chỉ phát tiếng, chép, mở hộp chọn tệp hay tải tệp → phải nhận ra các phản hồi đó (Việc 2).
3. Nút trước làm bẩn dữ liệu khiến nút sau sai → mỗi lần bấm bắt đầu từ trạng thái sạch (Việc 2).
4. Lỗi của máy thử bị ghi thành lỗi ứng dụng (thiếu micro, mạng cloud) → agent kiểm chứng tái hiện trên máy chủ mới (Việc 6).
5. Mã nguồn chạy được nhưng gói tải về thiếu tệp → chạy trên gói, không trên kho mã (Việc 1).

## Tệp

| Tệp | Trách nhiệm | Vào kho |
| --- | --- | --- |
| `tools/nut-bam-e2e.py` | Bấm mọi nút của các màn hình, ghi bảng độ phủ và điều đáng ngờ | Có |
| `<tạm>/bo/nhip_thu.py` | Bộ dùng chung: mở máy chủ theo vai, nạp dữ liệu, trình duyệt có micro giả, ba kiểu mất mạng, chụp ảnh | Không |
| `<tạm>/bo/du_lieu.py` | Tạo bộ dữ liệu Mẫu và Dùng lâu, tệp nghe, đề, video | Không |
| `README.md`, `ket-qua.md`, `tu-thu-tren-may.md` | Kịch bản, kết quả, danh sách tự thử | Có |

---

### Việc 1: Máy thử

**Giao ra:** `<tạm>/goi/` (gói đã giải nén, có `engine/.venv`), `<tạm>/goi-chua-cai/` (không có `.venv`), `<tạm>/models/`, mốc `npm run check`.

- [ ] Tải Whisper small và Kokoro FP16 vào `<tạm>/models`. Đạt: cả hai báo xong. Không tải được: dừng, báo chủ dự án.
- [ ] `npm run check` trên bản sao sạch, ghi số đạt, bỏ qua, trượt làm mốc.
- [ ] Đóng gói bằng `node tools/package.mjs --mac --out <tạm>/dist` trong bản sao, giải nén thành `goi` và `goi-chua-cai`; gắn `.venv` cho `goi`.
- [ ] Mở `goi` với dữ liệu trống. Đạt: trang chủ hiện, `/api/sw-status` là `ready`; `goi-chua-cai` là `missing`.
- [ ] Thêm dòng "Kiểm thử người học mới" vào bảng Trạng thái của `docs/ke-hoach.md`.

### Việc 2: Script bấm nút, `tools/nut-bam-e2e.py`

**Dùng:** cách dò trình duyệt và mở máy chủ tạm của `tools/ui-smoke.py`.
**Giao ra:** lệnh `python tools/nut-bam-e2e.py --url <địa chỉ> --man-hinh <tệp.json> --ra <thư mục> [--rong 1366x768] [--nen light|dark] [--mang co|mat-internet]`, và
`--tu-kiem`. Mỗi màn hình là `{ "ma", "mang", "dia_chi", "buoc": [mã JS chạy trước khi quét] }`. Ghi `nut.json`: mỗi nút một bản ghi
`{ man, nut, chon, ket_qua: "phan-hoi" | "khong-phan-hoi" | "loi" | "khong-bam", ly_do, bang_chung[] }`.

- [ ] Viết `--tu-kiem`: mở một trang tự dựng có đúng các nút sau và khẳng định kết quả từng nút: nút đổi chữ → `phan-hoi`; nút chết cạnh một đồng hồ đang chạy →
  `khong-phan-hoi`; nút ném lỗi → `loi`; nút phát tiếng, nút chép, nút mở chọn tệp, nút tải tệp → `phan-hoi`; nút không tên, nút 16 px → có cảnh báo; nút bị tắt → `khong-bam`;
  nút xoá dòng dữ liệu rồi nút đọc dòng đó → cả hai `phan-hoi`.
- [ ] Chạy `--tu-kiem` khi chưa có phần bấm: trượt. Viết phần bấm, chạy lại: đạt.
- [ ] Chạy thử một màn hình thật (Ghi chép trống). Đạt: số nút trong `nut.json` khớp số nút thấy trên trang.
- [ ] Commit.

### Việc 3: Dữ liệu và bộ dùng chung

**Giao ra** (`nhip_thu.py`):
- `mo(vai, du_lieu="trong"|"mau"|"lau", bo_may=True, internet=True) -> May` với `.url`, `.tat()`, `.mo_lai()`.
- `trinh_duyet(may, rong=(1366, 768), mic="tot"|"im-lang"|"on"|"ngan"|"chan"|"khong-co", internet=True) -> Page` (Playwright), kèm `page.loi` là danh sách lỗi console, lỗi trang, HTTP ≥ 400.
- `anh(page, ten) -> đường dẫn`; `trang_thai(may) -> dict` (`/api/state`).

- [ ] Bộ **Mẫu**: năm buổi của `content/examples/`, đủ bài tập, hai bài chép, đề 10 câu.
- [ ] Bộ **Dùng lâu**: 60 buổi, 300 ghi chú, 1.500 từ, 40 bài chép, 20 lượt thi, ngày rải trong 3 tháng.
- [ ] Tệp thử: 3 tệp nghe đọc bằng Kokoro kèm lời thoại đúng, phụ đề đúng, phụ đề sai mã, phụ đề lệch mốc, đề 100 câu có khoá, video 40 giây, tệp Word và ảnh cho đề Viết.
- [ ] Khẳng định: `mo("long", "lau")` rồi đọc `/api/state` thấy đủ số lượng; micro `tot` ghi được âm thanh có biên độ, `im-lang` thì không; `internet=False` thì trang vẫn mở, địa chỉ ngoài bị chặn.

### Việc 4: Kịch bản và lượt quét

- [ ] Viết `README.md`: bước và điều mong đợi của 43 kịch bản, nguồn của mỗi điều mong đợi (thiết kế, mục 7).
- [ ] Lập danh sách màn hình theo mục 6 của thiết kế, chạy lượt đầy đủ (1366, sáng), rồi ba lượt so khác biệt (tối; 375 px; mất Internet).
- [ ] Tự đọc danh sách đáng ngờ, bỏ báo động giả, chia theo ba phần. Tìm nguyên nhân 5 test giọng đọc bị huỷ.
- [ ] Commit kịch bản.

### Việc 5: Bốn agent chạy song song

Mỗi agent nhận: bản thiết kế, kịch bản của mình, bộ dùng chung, điều đáng ngờ của phần mình, bảng 62 lỗi cũ, cổng mạng và thư mục riêng.
Trả về `{ kich_ban: [{ ma, ket_qua, ghi_chu }], loi: [{ muc, vai, kich_ban, buoc, mong_doi, thuc_te, bang_chung, cho_trong_ma, moi }] }`, tối đa 25 lỗi, không dán nhật ký.

- [ ] Agent 1: G1–G8, C1–C6, B1–B4, M1 (Lan, Long).
- [ ] Agent 2: N1–N9, M1 (Hùng, Khoa).
- [ ] Agent 3: S1–S8, V1–V5, M1 (Mai, Minh).
- [ ] Agent 4: UI/UX theo mục 8 của thiết kế.
- [ ] Mọi kịch bản có kết quả; thiếu thì hỏi lại đúng agent đó.

### Việc 6: Kiểm chứng

- [ ] Agent 5 nhận bước tái hiện của mọi P0, P1 và một phần ba số P2, không nhận chẩn đoán; chạy trên máy chủ và dữ liệu mới. Trả `xac-nhan`, `khong-tai-hien` hoặc `khac-mo-ta` kèm bằng chứng.
- [ ] Người điều phối mở lại bằng chứng của mọi P0, P1 trước khi đưa vào báo cáo.

### Việc 7: Báo cáo

- [ ] `ket-qua.md`, `tu-thu-tren-may.md`, trang riêng tư có ảnh.
- [ ] Đối chiếu năm ô "Xong khi" của thiết kế, mục 11.
- [ ] `npm run check` và `node tools/content.mjs clean` ở dự án gốc; commit, đẩy lên `claude/clever-curie-rn21sy`.
