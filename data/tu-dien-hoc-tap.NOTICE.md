# Từ điển học tập TOEIC có cấu trúc của Nhịp: nguồn và giấy phép

Tệp `data/tu-dien-hoc-tap.js` do `tools/learner-dict.mjs` kiểm định và đóng gói tự động.

- **Số mục từ hiện có:** 100 mục từ TOEIC cốt lõi (cập nhật 2026-12-10).
- **Nguồn gốc nội dung:** Toàn bộ định nghĩa dễ hiểu, câu ví dụ song ngữ Anh–Việt chuẩn GDEX-TOEIC, cụm từ/cấu trúc và lưu ý sử dụng đều được **biên soạn mới nguyên bản** cho dự án Nhịp — **không sao chép hay trích xuất** từ Oxford, Cambridge, DOL, Laban, VDict, FVDP (GPL) hay kho phụ đề phim.
- **Danh sách mục từ tham chiếu (giấy phép mở):** Chọn lọc từ danh sách từ công khai **TSL 1.2** (*TOEIC Service List*, CC BY-SA 4.0), **BSL 1.20** (*Business Service List*, CC BY-SA 4.0) và **NGSL 1.2** (*New General Service List*, CC BY 3.0) của Browne, Culligan & Phillips (https://www.newgeneralservicelist.com/), đối chiếu dạng biến đổi và từ loại với `data/tu-dien-loi.js`.
- **Cổng kiểm định chất lượng:** 100% câu ví dụ bắt buộc vượt qua `node tools/learner-dict.mjs check` (đúng hình thái từ mục tiêu, độ dài 8–20 từ, chuẩn Unicode NFC, không trùng lặp khuôn mẫu, chặn danh sách cụm dịch máy tiếng Việt).
