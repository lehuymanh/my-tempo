# Lưu trữ: kế hoạch cũ

Các tệp trong thư mục này (và trong `engine/docs/luu-tru/`) là kế hoạch, prompt bàn giao đã dùng xong. Chúng được giữ để tra vì sao mã được viết như vậy (chú thích trong mã còn trỏ tới các mục như "v3 §A1", "PLAN_WRITING W3"), **không phải việc cần làm**.

Kế hoạch hiện hành duy nhất: [`docs/ke-hoach.md`](../ke-hoach.md). Trạng thái, phiên bản đã phát hành và việc tiếp theo đều ở đó.

Quy ước:
- Không sửa nội dung các tệp lưu trữ, trừ khi sửa đường dẫn bị hỏng.
- Không làm theo dòng "Trạng thái", bảng phiên bản hay "việc tiếp theo" trong các tệp này: chúng đúng ở thời điểm viết, nay đã cũ. Ví dụ bảng phiên bản của kế hoạch v7 không khớp với các bản `2.3.0` đến `2.4.0` đã phát hành.
- Kế hoạch mới không tạo tệp mới: sửa `docs/ke-hoach.md`.

## Kế hoạch của Nhịp (`docs/luu-tru/`)

| Tệp | Nội dung |
| --- | --- |
| `ke-hoach-v3.md` | Từ điển, phiên âm, chép chính tả, đề thi thử trên máy |
| `ke-hoach-v4-gop-noi-viet.md` | Gộp TOEIC Grader (Nói & Viết) vào Nhịp |
| `ke-hoach-v5-hoan-thien-thuc-te.md` | Hoàn thiện thực tế cho người tự học |
| `ke-hoach-p5-phat-hanh-va-dung-that.md` | P5: phát hành bản cài `2.1.0` và dùng thật |
| `ke-hoach-p6-speaking.md` | P6: Speaking (đề từ YouTube, bài mẫu vừa giờ, độ trôi chảy) |
| `ke-hoach-v6.md` | v6: Từ điển Hình ảnh, hoàn thiện bốn kỹ năng |
| `ke-hoach-v7.md` | v7: chỉn chu cho cộng đồng; các chặng còn lại được thu nhỏ hoặc hoãn trong `docs/ke-hoach.md` |
| `PROMPT-PHIEN-TIEP-THEO.md` | Prompt mở phiên cho các chặng v5, P6 |

## Kế hoạch của TOEIC Grader trước khi gộp (`engine/docs/luu-tru/`)

| Tệp | Nội dung |
| --- | --- |
| `PLAN_PHASE_0.md` đến `PLAN_PHASE_3.md` | Giai đoạn 0 đến 3: khung dự án, thi và ghi âm, bằng chứng, MCP |
| `PLAN_PHASE_5PA.md` | Chấm phát âm trên máy |
| `PLAN_PACKAGING.md` | Bộ cài Windows riêng của Grader |
| `PLAN_NEXT_PHASES.md`, `PLAN_SPLIT_EXAM.md`, `PLAN_VIDEO_FIDELITY.md` | Nhập và tách đề video |
| `PLAN_WRITING.md` | Luyện và chấm Writing |
| `PLAN_0_7_PRACTICE.md`, `PLAN_0_8_AUTOGRADE_DUOLINGO.md` | Bản 0.7, 0.8 của Grader |
| `PLAN_UI_REDESIGN.md`, `PLAN_UX_MCP.md`, `PLAN_TASTE_UI.md` | Giao diện cũ của Grader (nay theo giao diện Nhịp) |
| `HANDOFF_PROMPT.md` | Prompt bàn giao khi Grader còn là repo riêng |

Đặc tả của Grader vẫn ở chỗ cũ: `engine/docs/SPEC.md`, `engine/docs/THIET_KE_KIEN_TRUC.html`.
