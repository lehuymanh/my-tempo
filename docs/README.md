# Bảng điều khiển Spec & Tài liệu (`docs/`)

Mục lục này phân loại toàn bộ tài liệu theo hai trục: **Normative vs. Historical** (tài liệu quy định trạng thái hiện tại tách khỏi bản ghi lịch sử bất biến — Michael Nygard / Martin Fowler) và **Diátaxis + Progressive Disclosure** (tách đặc tả, hướng dẫn thao tác và kho lưu trữ). **Chủ dự án chỉ cần quản lý & audit Khu 1**; không bao giờ làm theo tài liệu ở **Khu 4**. Bản cài phát hành chỉ kèm các tệp cốt lõi; tài liệu kho mã khác xem trên [GitHub](https://github.com/lehuymanh/my-tempo/tree/main/docs).

---

## Khu 1 — Spec sống (*Normative*: sự thật hiện tại, cập nhật cùng mã)

| Nhóm | Tài liệu | Ghi chú |
| --- | --- | --- |
| **Hiến pháp kiến trúc** | [`ARCHITECTURE.md`](../ARCHITECTURE.md) | Bản đồ tổng thể, 3 luồng dữ liệu sống và 10 bất biến |
| **Hợp đồng API & Lược đồ** | [`docs/api-may-chu.md`](api-may-chu.md) | Hợp đồng HTTP `/api/*` của `tools/server.mjs` |
| | [`content/schema/session.schema.json`](../content/schema/session.schema.json) | JSON Schema của `session.json` (nội dung lớp) |
| | [`engine/src/toeic_grader/schemas/`](../engine/src/toeic_grader/schemas/) | 7 JSON Schema chấm điểm Speaking/Writing |
| **Mẫu Spec mới** | [`docs/SPEC-MAU.md`](SPEC-MAU.md) | Mẫu Spec 1 trang (`REQ-*` + bảng đối chiếu Audit) |
| **Kế hoạch duy nhất** | [`docs/ke-hoach.md`](ke-hoach.md) | Nguồn trạng thái & lộ trình hiện hành duy nhất |
| **Đặc tả tính năng hiệu lực** | [`docs/dac-ta-nang-cap-hoc-tu-vung.md`](dac-ta-nang-cap-hoc-tu-vung.md) | Học từ vựng 3 tầng *(đã triển khai trong 2.14.0; mốc `b157420` ở đầu tệp là mốc lập đặc tả)* |
| | [`docs/dac-ta-tu-dien-va-them-tu.md`](dac-ta-tu-dien-va-them-tu.md) | Từ điển offline/online, câu báo và thêm từ nhanh *(đã triển khai trong 2.14.0–2.15.0; mốc `b157420` là mốc lập đặc tả)* |
| | [`docs/superpowers/specs/2026-12-24-sua-mindmap-tren-so-do-design.md`](superpowers/specs/2026-12-24-sua-mindmap-tren-so-do-design.md) | Sửa mindmap trực tiếp trên sơ đồ |
| | [`docs/trinh-cai-mot-tep.md`](trinh-cai-mot-tep.md) | Trình cài một tệp Windows (`Nhip-Setup.exe`) |
| | [`docs/khoa-hoc-hoc-tap.md`](khoa-hoc-hoc-tap.md) | Cơ sở khoa học học tập áp dụng trong Nhịp |
| **Bảo mật & Bản quyền** | [`SECURITY.md`](../SECURITY.md) | Cam kết bảo mật, bề mặt tấn công và kênh báo lỗi |
| | [`engine/LICENSES.md`](../engine/LICENSES.md) | Bảng giấy phép dependency `engine/` và các ngoại lệ đã duyệt |
| | [`data/tu-dien-loi.NOTICE.md`](../data/tu-dien-loi.NOTICE.md) | Nguồn & giấy phép từ điển lõi (`11.970` lemma) |
| | [`data/tu-dien-vi.NOTICE.md`](../data/tu-dien-vi.NOTICE.md) | Nguồn & giấy phép từ điển Anh–Việt (`7.682` mục, `4.318` cặp câu) |
| | [`data/tu-dien-hoc-tap.NOTICE.md`](../data/tu-dien-hoc-tap.NOTICE.md) | Nguồn & giấy phép từ điển học tập TOEIC (`150` mục) |

---

## Khu 2 — Nhật ký quyết định kiến trúc (*ADR — Historical / Append-Only*)

Các ADR là **bản ghi bất biến theo mốc thời gian** để tra cứu *vì sao*. Không sửa nội dung ADR đã chốt; nếu đổi quyết định thì lập ADR mới ghi `Supersedes`.

| Mã | Tệp | Trạng thái | Quyết định chính |
| --- | --- | --- | --- |
| ADR-001 | [`ADR-001-kien-truc.md`](ADR-001-kien-truc.md) | Accepted | Script cổ điển `window.TA`, offline-first, registry *(mở rộng bởi ADR-003, ADR-006)* |
| ADR-002 | [`ADR-002-du-lieu-va-ai.md`](ADR-002-du-lieu-va-ai.md) | Superseded | Superseded bởi `ADR-003` (2026-09-25); giữ để tra lập luận ban đầu |
| ADR-003 | [`ADR-003-nhip-v2.md`](ADR-003-nhip-v2.md) | Accepted một phần | Máy chủ SQLite cục bộ, giọng đọc, ôn từ và hình ảnh |
| ADR-004 | [`ADR-004-phien-am-anh-dong-goi.md`](ADR-004-phien-am-anh-dong-goi.md) | Accepted | Phiên âm, chính tả, ảnh an toàn và gói cài Windows |
| ADR-005 | [`ADR-005-tu-dien-chep-chinh-ta-de-thi.md`](ADR-005-tu-dien-chep-chinh-ta-de-thi.md) | Đang thực hiện | Từ điển tự động, chép chính tả và đề thi thử trên máy |
| ADR-006 | [`ADR-006-gop-noi-viet.md`](ADR-006-gop-noi-viet.md) | Accepted | Gộp TOEIC Grader thành phần Nói & Viết (`engine/`) |
| ADR-007 | [`ADR-007-phan-phoi-cong-dong.md`](ADR-007-phan-phoi-cong-dong.md) | Proposed | Phân phối cho cộng đồng: giữ kiến trúc, gỡ rào cản cài đặt |
| ADR-008 | [`ADR-008-linh-vat.md`](ADR-008-linh-vat.md) | Accepted | Linh vật đi dạo: không điểm thưởng, tự nấp khi thi |
| ADR-009 | [`ADR-009-bao-thuc.md`](ADR-009-bao-thuc.md) | Accepted | Báo thức học trên Windows (tiến trình riêng + WPF/WinForms) |
| ADR-010 | [`ADR-010-hoc-tu-nang-cap.md`](ADR-010-hoc-tu-nang-cap.md) | Accepted | Học từ 3 tầng tách lịch, `knownWords`, giữ `SCHEMA = 4` |

---

## Khu 3 — Quy trình vận hành & Harness cho AI Agent (*How-to / Progressive Disclosure*)

Chỉ nạp đúng tệp cần dùng cho công việc hiện tại (không nhồi vào ngữ cảnh gốc):

- **Bản đồ gốc:** [`AGENTS.md`](../AGENTS.md) · [`CLAUDE.md`](../CLAUDE.md)
- **Quy trình theo mảng (`docs/agent/`):** [`them-bai-hoc.md`](agent/them-bai-hoc.md) · [`dong-bo.md`](agent/dong-bo.md) · [`chep-chinh-ta.md`](agent/chep-chinh-ta.md) · [`de-thi.md`](agent/de-thi.md) · [`noi-viet.md`](agent/noi-viet.md) · [`tao-linh-vat.md`](agent/tao-linh-vat.md) · [`sua-ma.md`](agent/sua-ma.md)
- **Điều phối đa agent (`docs/swarm/`):** [`SPEC.md`](swarm/SPEC.md) · [`QUY-TAC-TOOL.md`](swarm/QUY-TAC-TOOL.md) · [`BO-NHO.md`](swarm/BO-NHO.md) *(append-only)*
- **Kiểm thử & Eval:** [`tools/evals/README.md`](../tools/evals/README.md) · [`docs/kiem-thu-cai-dat.md`](kiem-thu-cai-dat.md) · [`docs/van-hanh-va-phat-hanh.md`](van-hanh-va-phat-hanh.md)

---

## Khu 4 — Lưu trữ, Nghiên cứu & Báo cáo thử nghiệm (*Archive* — chỉ tra cứu, KHÔNG làm theo)

- **Kế hoạch cũ:** [`docs/luu-tru/`](luu-tru/) · [`engine/docs/luu-tru/`](../engine/docs/luu-tru/) · [`docs/ke-hoach-v8-hoan-thien-toan-dien.md`](ke-hoach-v8-hoan-thien-toan-dien.md) *(giữ nguyên đường dẫn để không gãy liên kết cũ từ `ke-hoach.md` và `BO-NHO.md`)*
- **Tài liệu bản standalone cũ (`engine/` trước khi gộp):** [`engine/docs/SPEC.md`](../engine/docs/SPEC.md) *(prompt dựng app ban đầu 24/11/2026)* · [`engine/DESIGN.md`](../engine/DESIGN.md) *(hệ giao diện GOV.UK cũ)* · [`engine/docs/design/`](../engine/docs/design/) · [`engine/docs/THIET_KE_KIEN_TRUC.html`](../engine/docs/THIET_KE_KIEN_TRUC.html)
- **Bản HTML kiến trúc/demo cũ:** [`docs/kien-truc.html`](kien-truc.html) *(bản cũ, thay bằng `ARCHITECTURE.md`)* · [`docs/harness.html`](harness.html) · [`docs/phat-trien-tiep.html`](phat-trien-tiep.html) · [`docs/thiet-ke-v2.html`](thiet-ke-v2.html) · [`docs/thiet-ke-hoc-tu-moi.html`](thiet-ke-hoc-tu-moi.html) · [`docs/demo-nang-cap-hoc-tu-vung.html`](demo-nang-cap-hoc-tu-vung.html) · [`docs/demo-tu-dien-va-them-tu.html`](demo-tu-dien-va-them-tu.html)
- **Thử nghiệm, đánh giá & pentest:** [`docs/thu-nghiem/`](thu-nghiem/) · [`docs/danh-gia/`](danh-gia/) · [`docs/bao-cao-pentest-2026-12-10.md`](bao-cao-pentest-2026-12-10.md) · [`docs/bao-cao-sua-loi-go-cai-dat-bo-tu-2026-12-11.md`](bao-cao-sua-loi-go-cai-dat-bo-tu-2026-12-11.md) · [`docs/kiem-thu-qa-qc.md`](kiem-thu-qa-qc.md) · [`docs/ke-hoach-kiem-thu-hoc-tu-vung.md`](ke-hoach-kiem-thu-hoc-tu-vung.md)
- **Nghiên cứu & bản nháp:** [`docs/nghien-cuu-gop-toeic-grader.md`](nghien-cuu-gop-toeic-grader.md) · [`docs/nghien-cuu-hoc-tu-chu-dong.md`](nghien-cuu-hoc-tu-chu-dong.md) · [`docs/nghien-cuu-on-tu-vung.md`](nghien-cuu-on-tu-vung.md) · [`docs/nghien-cuu-phu-de-whisper.md`](nghien-cuu-phu-de-whisper.md) · [`docs/thiet-ke-hoc-tu-moi.md`](thiet-ke-hoc-tu-moi.md) · [`docs/linh-vat/`](linh-vat/)
