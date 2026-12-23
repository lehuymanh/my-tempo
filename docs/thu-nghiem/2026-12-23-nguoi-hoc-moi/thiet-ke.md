# Thiết kế đợt kiểm thử "người học mới tải Nhịp về", 23/12/2026

- **Trạng thái:** đã qua một lượt đọc phản biện, chờ chủ dự án duyệt. Chưa chạy gì theo bản này.
- **Bản được kiểm:** nhánh `main`, commit `35e1789` (2.7.2 cộng mục "Chưa phát hành").
- **Đợt trước để đối chiếu:** `docs/thu-nghiem/2026-12-16-persona/` (62 lỗi). Đợt đó chạy bằng DOM giả, không có mô hình giọng nói.

Mục nào ghi *(tôi chọn)* là do người viết quyết, chủ dự án chưa nói; đổi được.

## 1. Vì sao làm

Bản sắp phát hành vừa gộp nhiều thay đổi và chủ yếu dành cho **người học khác tải về**. Các bộ kiểm tra tự động hiện chưa trả lời được
câu hỏi "người mới có dùng được không":

- `tools/features-e2e.py` chạy độc lập báo đạt, nhưng bỏ qua chép chính tả và thi thử vì không có dữ liệu mẫu, còn Nói & Viết chỉ mở trang
  trong khi bộ máy báo lỗi.
- `npm run check` đang không đạt: 5 test cuối của `tools/tests/v8-c2-speech.test.mjs` bị huỷ giữa chừng. Chưa rõ lỗi ở ứng dụng hay ở test.
- Chưa có lần nào chạy Nói & Viết bằng trình duyệt thật kèm mô hình Whisper và Kokoro thật ở máy cloud.

## 2. Mục tiêu

1. Biết trạng thái của **mọi nút** trong phạm vi: đã bấm và phản hồi đúng, có lỗi, hoặc chưa bấm kèm lý do.
2. Biết người mới đi trọn từng luồng được không, vướng ở đâu.
3. Có danh sách lỗi mà người khác tái hiện được, xếp theo mức.
4. Có đánh giá UI/UX của từng mảng, nêu vấn đề lớn nhất trước.

**Phạm vi, ba mảng:**
1. Ghi chép: trang Ghi chép, ghi chú Cornell trong buổi học, sơ đồ.
2. Chép chính tả và shadowing (mục "Đọc theo").
3. Luyện đề: nghe và đọc (Part 1–7, thi thử, tạo đề, sổ lỗi sai) và Nói & Viết.

**Không làm:**
- Không sửa `js/`, `css/`, `engine/`, `index.html`. Đợt này chỉ tìm lỗi; sửa là việc riêng sau khi chủ dự án xem kết quả.
- Không kiểm thử an toàn.
- Không kiểm riêng từ vựng, Từ điển Hình ảnh, lịch, tiến độ, cài đặt; chỉ đi qua khi một luồng trong phạm vi dẫn tới.

**Coi là hỏng dù đã chạy xong nếu:**
- Báo "đạt" cho thứ chưa chạy. Mỗi kịch bản chỉ có ba kết quả: *Đạt*, *Lỗi*, *Chưa chạy (lý do)*.
- Danh sách dài nhưng nhiều lỗi vặt, lỗi trùng, lỗi không tái hiện được.
- Đụng vào dữ liệu học thật hoặc để lại tệp lạ trong dự án.

## 3. Các cách đã cân nhắc

| | Cách làm | Được | Mất |
| --- | --- | --- | --- |
| A | Mỗi persona một agent (6), tự dùng ứng dụng | Giống người thật nhất | Tốn nhất, báo trùng, dễ sót nút |
| B | Script bấm hết, 2 agent đọc kết quả | Rẻ nhất, đủ nút, chạy lại được | Chỉ bắt lỗi rõ; không biết người mới bối rối ở đâu |
| **C** | Script bấm nút, 5 agent làm phần cần phán đoán | Đủ nút và có góc nhìn người học | Tốn hơn B |

**Chủ dự án chọn C.** Mã của các trang trong phạm vi có khoảng 370 nút (Ghi chép 56, Chép chính tả 71, Nghe & đọc 98, Nói & Viết 151); để agent
bấm tay từng nút thì phí, còn chỉ dùng script thì không thấy chỗ khó hiểu.

## 4. Người học đóng vai

Chủ dự án chọn người học khác là chính, kèm một người dùng lâu ngày để bắt lỗi mất dữ liệu. Năm vai lấy lại từ đợt 16/12 để so được kết quả,
"Long" là vai mới *(tôi chọn)*.

| Vai | Hoàn cảnh | Dữ liệu lúc bắt đầu | Mảng |
| --- | --- | --- | --- |
| **Lan** | Mới học, nghe yếu (~300), lần đầu mở Nhịp | Trống | Ghi chép, chép chính tả, shadowing |
| **Long** | Đã dùng 3 tháng, hay mở hai tab, hay bỏ dở | Dùng lâu | Ghi chép, chép chính tả |
| **Hùng** | Thi sau 5 ngày, làm trọn đề có bấm giờ | Trống, rồi dữ liệu mẫu | Nghe & đọc |
| **Khoa** | Chỉ dùng bàn phím và trình đọc màn hình | Dữ liệu mẫu | Nghe & đọc |
| **Mai** | 15 phút mỗi ngày, hay bị gọi giữa chừng | Dữ liệu mẫu | Nói & Viết |
| **Minh** | Laptop yếu, mạng chập chờn, micro hay bị chặn | Trống | Nói & Viết |

Khoa kiểm bằng cây trợ năng và vị trí tiêu điểm của trình duyệt, không phải NVDA thật; ghi rõ điều này trong kết quả.

## 5. Các bước

```
0. Dựng máy thử ──> 1. Script bấm nút ──┬─> 2. Ba agent đi luồng ──┐
                                        └─> 3. Agent UI/UX ────────┴─> 4. Agent kiểm chứng ──> 5. Báo cáo
```

**Bước 0. Dựng máy thử** (người điều phối làm). Xong khi: ứng dụng mở được, bộ máy Nói & Viết báo sẵn sàng, micro giả ghi được tiếng, `npm run check`
đã chạy trên bản sao sạch để lấy mốc so sánh. Không tải được mô hình hoặc bộ máy không chạy thì **dừng và báo chủ dự án**, không âm thầm bỏ phần Nói & Viết.

**Bước 1. Script bấm nút** (không tốn agent). Với mỗi màn hình ở mục 6, liệt kê mọi nút, liên kết, ô nhập, menu đang hiện, bấm từng cái từ một
trạng thái sạch, rồi ghi lại điều xảy ra. Màn hình mở ra sau khi bấm (hộp thoại, menu, bước kế) cũng được quét.
- **Coi là đáng ngờ:** lỗi console hoặc lỗi trang; HTTP ≥ 400; trang trắng; không có phản hồi nào (trang, địa chỉ, tiêu điểm, yêu cầu mạng, âm thanh,
  tệp tải về, hộp chọn tệp đều không đổi); bấm đúp tạo hai bản ghi; nút không có tên; vùng bấm dưới 24 × 24 px; tràn ngang; tiêu điểm rơi mất.
- **Lượt chạy:** đầy đủ ở 1366 × 768 nền sáng; các lượt nền tối, 375 × 812 và mất mạng chỉ bấm lại và so khác biệt.
- **Không bấm, ghi lý do:** nút cài hoặc cập nhật trình tải YouTube, nút tải phụ đề hay video YouTube, `setup-ai`, nút chấm bằng Claude (có lượt riêng
  ở kịch bản V5). Liên kết ra ngoài chỉ kiểm địa chỉ, không mở hàng loạt.
- **Ra:** bảng độ phủ (nút, màn hình, kết quả), danh sách đáng ngờ, một bộ ảnh chụp dùng chung cho các bước sau.

**Bước 2. Ba agent đi luồng**, chạy song song. Mỗi agent đóng hai vai, nhận danh sách đáng ngờ của phần mình, đi các kịch bản ở mục 7 trên trình
duyệt thật. Ba phần chia lại theo khối lượng *(tôi chọn, khác lời đề xuất ban đầu là mỗi mảng một agent)*, vì mảng luyện đề chiếm hai phần ba số nút:
- Agent 1: Ghi chép, chép chính tả, shadowing (Lan, Long).
- Agent 2: Nghe & đọc (Hùng, Khoa).
- Agent 3: Nói & Viết (Mai, Minh).

**Bước 3. Agent UI/UX**, chạy cùng lúc bước 2, đọc bộ ảnh chụp chung và mở ứng dụng khi cần xem chuyển động. Tiêu chí ở mục 8.

**Bước 4. Agent kiểm chứng.** Nhận các bước tái hiện của mọi lỗi P0, P1 và lấy mẫu P2, **không nhận lời chẩn đoán**, tự chạy lại từ đầu. Không tái hiện được
thì hạ thành "chưa xác nhận", không xoá. Gộp lỗi trùng và đối chiếu 62 lỗi cũ: mới, đã biết và vẫn còn, hay tái phát.

**Bước 5. Báo cáo** (người điều phối làm), gồm cả việc tìm hiểu 5 test giọng đọc bị huỷ.

### Giữ chi phí thấp
- Agent chạy model Sonnet (đã đặt sẵn trong môi trường); tổng cộng 5 agent, không agent nào gọi thêm agent.
- Bộ công cụ mở ứng dụng, nạp dữ liệu, giả micro, chụp ảnh được viết một lần ở bước 0 và dùng chung.
- Agent trả danh sách có cấu trúc, không dán nhật ký dài. Ảnh nào cần phán đoán mới mở.
- Kịch bản đã có script kết luận rõ thì agent không làm lại.
- Agent bị kẹt vì môi trường thì ghi *Chưa chạy (lý do)* và đi tiếp.

## 6. Màn hình phải quét

- **Ghi chép:** danh sách trống, danh sách có dữ liệu và bộ lọc; trang ghi chú ở chế độ Đọc và Sửa; hộp sơ đồ (Mã, Nhánh nhanh, phóng to);
  tab Ghi chú Cornell của buổi học, kể cả xem trước.
- **Chép chính tả:** trang danh sách; các bước tạo bài mới từ tệp và từ YouTube; màn giới thiệu bài; màn chép (trước và sau khi kiểm); màn kết quả;
  mục Đọc theo; màn đánh dấu câu; tab Chép chính tả của buổi học.
- **Nghe & đọc:** Đề & sách (ba tab); bài tập từng câu (giới thiệu, đang làm, kết quả); phòng thi (trước giờ, phần Nghe, phần Đọc, tạm rời, nộp, xem lại);
  tạo đề mới; Sổ lỗi sai và Ôn xoáy; tab Bài tập của buổi học.
- **Nói & Viết:** ba tab của trang chính khi bộ máy chưa cài, đang khởi động, sẵn sàng, báo lỗi; phòng luyện Nói; xem lại bài Nói; phòng luyện Viết;
  xem lại bài Viết; sửa đề Viết; đánh mốc video.

## 7. Kịch bản

Danh sách này là khung; bước chi tiết và điều mong đợi viết trong `README.md` cùng thư mục **trước khi chạy**.

**Đúng hay sai dựa vào đâu.** Không lấy mã đang chạy làm chuẩn, nếu không thì chấm sai cũng thành "đúng". Dùng theo thứ tự:
1. Điều ứng dụng hứa với người học: chữ trên màn hình, `huong-dan.html`, `README.md`, `CHANGELOG.md`.
2. Tài liệu của dự án: C3 theo `docs/agent/chep-chinh-ta.md` (chấm theo từ, không bắt dấu câu hay viết hoa); giờ thi theo `timings.py` và cấu trúc ETS.
3. Đáp án soạn sẵn: N4 dùng đề mẫu `content/examples/2026-10-12-vi-du-de-thi-thu` (10 câu, đủ đáp án) và một đề 100 câu tự sinh có khoá; script tự đếm số câu đúng.
4. S5: bài im lặng, ồn hay quá ngắn phải được nói là không đủ bằng chứng; có điểm cao, lời khen, hoặc lời chép không có trong bản ghi là lỗi.
5. Không nguồn nào nói tới thì ghi *Đề xuất* hoặc P2 "gây bối rối", không ghi P1.

### Ghi chép
| Mã | Vai | Việc | Mong đợi |
| --- | --- | --- | --- |
| G1 | Lan | Mở Ghi chép lần đầu, tạo ghi chú đầu tiên, tải lại trang | Trang trống chỉ rõ bước tiếp theo; chữ còn nguyên |
| G2 | Lan | Ghi chú Cornell trong buổi học: hai cột, kiểu giấy, xem trước | Gõ, xem, đổi giấy không mất chữ, không lệch dòng |
| G3 | Long | 300 ghi chú: lọc, tìm không dấu, sắp xếp | Kết quả đúng; gõ tìm không khựng |
| G4 | Long | Đang viết thì đổi ghi chú, đổi trang, bấm Quay lại, tải lại | Chữ được giữ, hoặc được hỏi trước |
| G5 | Long | Sửa cùng một ghi chú ở hai tab | Không âm thầm ghi đè |
| G6 | Lan | Thêm ảnh: chọn tệp, dán, kéo thả, tệp quá lớn, tệp sai loại | Ảnh còn sau tải lại; tệp sai báo lỗi dễ hiểu |
| G7 | Long | Sơ đồ: mẫu, mã sai, nhập tệp, sửa, xoá, phóng to | Mã sai có lời chỉ dẫn; sửa đúng khối đã chọn |
| G8 | Long | Checklist, tạo thẻ từ ghi chú, xoá ghi chú | Lưu ngay; xoá có hỏi hoặc hoàn tác |

### Chép chính tả và shadowing
| Mã | Vai | Việc | Mong đợi |
| --- | --- | --- | --- |
| C1 | Lan | Tạo bài từ tệp nghe không có phụ đề (tách lời bằng Whisper) | Có tiến độ; sửa được lời thoại; tạo xong chép được ngay |
| C2 | Lan | Tạo bài từ tệp nghe kèm phụ đề; phụ đề sai mã, lệch mốc, trống | Báo rõ sai gì, sửa thế nào |
| C3 | Lan | Chép: nghe lại, nghe chậm, gợi ý, hiện đáp án, bỏ qua, kiểm tra | Chấm khớp bộ câu soạn sẵn (dạng rút gọn, số, viết tắt, dấu câu, lỗi gõ) |
| C4 | Long | Bỏ dở rồi quay lại; câu đến hạn; làm lại câu sai; ghi vào Sổ lỗi sai | Về đúng câu; không đếm đôi |
| C5 | Long | Đánh dấu câu bằng phím, lưu, bỏ mốc | Mốc mới dùng được, bản gốc giữ nguyên |
| C6 | Lan | Bài YouTube: xin phép, dán lời thoại, video không phát được | Luôn có lối làm tiếp hoặc lời giải thích |
| B1 | Lan | Tự tìm ra chỗ luyện shadowing khi không ai chỉ | Ghi số lần bấm và chỗ lạc |
| B2 | Lan | Đọc theo: nghe câu, ghi âm, nghe lại, ghi lại; micro bị chặn hoặc không có | Nghe được bản ghi; lỗi micro có cách xử lý |
| B3 | Lan | Rời trang khi đang ghi; bấm ghi câu khác khi câu trước chưa dừng | Micro tắt; bản ghi không lẫn câu |
| B4 | Lan | So mục Đọc theo với cách luyện shadowing thông thường | Khoảng trống ghi thành *Đề xuất*, không tính là lỗi |

### Nghe & đọc
| Mã | Vai | Việc | Mong đợi |
| --- | --- | --- | --- |
| N1 | Hùng | Máy trống, muốn làm một đề ngay | Biết lấy đề ở đâu, không gặp ngõ cụt |
| N2 | Hùng | Bài Part 5–7: làm, sai vài câu, Sổ lỗi sai, Ôn xoáy | Chấm đúng khoá đáp án; lỗi vào sổ đủ và đúng |
| N3 | Hùng | Bài nghe Part 1–4: phát, lặp đoạn, đổi tốc độ, tệp nghe hỏng | Phát đúng đoạn; tệp hỏng báo rõ |
| N4 | Hùng | Thi thử trọn đề, hết giờ tự nộp | Số câu đúng khớp cách đếm tay; hết giờ không mất đáp án |
| N5 | Hùng | Tạo đề từ PDF, tệp nghe, bảng đáp án; nhập và xuất gói đề | Thiếu gì báo nấy; đề tạo xong làm được |
| N6 | Hùng | Đóng tab giữa lúc thi rồi mở lại | Đúng câu, đúng giờ còn lại |
| N7 | Hùng | Luyện theo Part | Dễ tìm; chấm riêng phần đó |
| N8 | Khoa | Làm trọn một bài và một đề chỉ bằng bàn phím | Không kẹt tiêu điểm; trạng thái câu và kết quả đọc được |
| N9 | Hùng | Bôi đen từ, tạo thẻ, mở từ điển trực tuyến | Đúng từ, đúng địa chỉ; mất mạng có lời báo |

### Nói & Viết
| Mã | Vai | Việc | Mong đợi |
| --- | --- | --- | --- |
| S1 | Minh | Mở Nói & Viết khi chưa cài bộ máy | Biết cần làm gì, đúng hệ điều hành |
| S2 | Mai | Làm trọn đề Nói mẫu 11 câu | Giờ đúng chuẩn ETS trong `timings.py`; đủ bản ghi |
| S3 | Minh | Micro bị chặn, không có, mất giữa chừng | Lời báo chỉ cách xử lý; không treo |
| S4 | Mai | Đóng tab ở câu 5, mở lại | Bản ghi còn; biết làm tiếp thế nào |
| S5 | Mai | Nộp bản ghi tốt, im lặng, ồn, quá ngắn | Nhận xét khớp bản ghi, không khen bài im lặng |
| S6 | Mai | Xem lại: nghe từng từ, tua, luyện lại câu yếu, tự chấm | Nghe đúng chỗ; tự chấm được lưu |
| S7 | Minh | Tải mô hình giọng đọc và nhận dạng: tiến độ, huỷ, đứt mạng giữa chừng | Tải lại được; không để tệp hỏng được coi là xong |
| S8 | Mai | Đề Nói từ video tự dựng: nhập, đánh mốc, làm thử | Từng bước rõ; lỗi có lời báo |
| V1 | Mai | Làm trọn đề Viết mẫu 8 câu | Đồng hồ, đếm từ, lưu nháp đúng |
| V2 | Mai | Đóng tab, hoặc Nhịp bị tắt, khi đang viết bài luận | Chữ còn nguyên sau khi mở lại |
| V3 | Mai | Chế độ Thi thật, thanh công cụ soạn thảo | Chặn đúng phím đã nói; thanh công cụ vẫn dùng được |
| V4 | Mai | Thêm đề Viết từ tệp Word và ảnh tự soạn, rồi sửa đề | Nhận đủ câu; thiếu gì báo nấy |
| V5 | Mai, Minh | Chấm bằng Claude: một bài Nói, một bài Viết; và khi không có Claude | Điểm có căn cứ; không có Claude thì chỉ sang tự chấm |

### Mạng
Nhịp chạy trên máy người học, nên "mất mạng" có hai nghĩa khác nhau. Bộ kiểm thử cũ chỉ ngắt cả hai cùng lúc.

| Mã | Tình huống | Cách giả lập | Áp cho |
| --- | --- | --- | --- |
| M1 | Mất Internet, Nhịp vẫn chạy | Chặn mọi địa chỉ ngoài 127.0.0.1 ở trình duyệt; máy chủ và bộ máy đi qua proxy hỏng | Cả ba mảng |
| M2 | Nhịp bị tắt khi đang dùng | Tắt máy chủ thử rồi mở lại | G4, C4, N6, V2 |
| M3 | Mạng chậm, chập chờn | Làm chậm và ngắt giữa lúc tải | S7, N9, C1 |

Khi có mạng, chỉ gửi ra ngoài từ tiếng Anh thông dụng và yêu cầu tải mô hình; không gửi tên, email hay nội dung nào của chủ dự án.

## 8. Đánh giá UI/UX

Mỗi mảng (tách Nghe & đọc và Nói & Viết) có: điều đang làm tốt, tối đa 5 vấn đề xếp từ nặng nhất, ảnh minh hoạ, hướng sửa bằng lời. Không vẽ lại giao diện.

Tiêu chí, theo thứ tự ưu tiên khi mâu thuẫn:
1. Chuẩn của dự án: `docs/agent/sua-ma.md`, mục Giao diện.
2. WCAG 2.2 AA: tương phản, vùng bấm, tiêu điểm, nhãn.
3. Phần dành cho **ứng dụng làm việc** của taste-skill (chủ dự án yêu cầu): vào thẳng việc cần làm, nút nằm cạnh kết quả, cỡ chữ đọc được, chữ dễ hiểu,
   bớt trang trí thừa. Bỏ phần dành cho trang giới thiệu (số mục tối thiểu, ảnh mở đầu).

Gợi ý của taste-skill trái chuẩn dự án thì ghi riêng để chủ dự án quyết, không tính là lỗi. Cả hai nền sáng, tối và cả 1366, 375 px đều được xem.

## 9. Mức lỗi và cách ghi

Dùng lại thang của đợt 16/12: **P0** mất dữ liệu, không mở được, không làm tiếp được; **P1** tính năng chính hỏng hoặc sai kết quả; **P2** gây bối rối,
phải thử nhiều lần; **P3** đánh bóng. Thêm **Đề xuất** cho tính năng còn thiếu.

Mỗi lỗi có: mã, mức, vai, kịch bản, bước tái hiện, mong đợi, thực tế, bằng chứng (ảnh hoặc dòng lỗi), chỗ trong mã nếu tìm được, và *mới / đã biết / tái phát*.

## 10. Môi trường và ràng buộc

- Mọi thứ chạy trên **một bản sao của dự án** ở thư mục tạm, với `--data` riêng cho từng vai. Không chạy máy chủ từ thư mục dự án gốc, không đụng `du-lieu/`.
- Bộ máy Nói & Viết cài trong bản sao theo `engine/uv.lock`, gồm nhóm `dev` (có Playwright) và phần `youtube`. Tải Whisper `small` (~486 MB) và Kokoro FP16
  (~158 MB), chỉ nằm trên máy cloud, đã được duyệt cùng cách C. Đợt 16/12 huggingface.co bị chặn; ngày 23/12 đã tải thử 1 MB của từng mô hình, được.
- Trình duyệt: Chromium có sẵn ở `/opt/pw-browsers/chromium`, truyền qua biến `NHIP_E2E_CHROMIUM`. `tools/ui-smoke.py` và `tools/features-e2e.py` đã chạy được
  trên máy này theo cách đó (23/12). Script mới dùng cùng cách dò trình duyệt, nên chạy được cả trên Windows.
- Micro giả: Chromium phát một tệp ghi âm vào micro. Tiếng nói mẫu tạo bằng Kokoro, kèm bản im lặng, bản ồn, bản quá ngắn.
- Dữ liệu: **Trống**; **Mẫu** (năm buổi trong `content/examples/`); **Dùng lâu** (khoảng 60 buổi, 300 ghi chú, 1.500 từ, 40 bài chép, 20 lượt thi, tự sinh).
  Đề, âm thanh, video, ảnh đều tự soạn, không dùng đề ETS hay sách có bản quyền.
- Chấm bằng Claude tính vào hạn mức của chủ dự án: tối đa một bài Nói và một bài Viết. Dùng `claude` có sẵn trên máy cloud, tức tài khoản của chủ dự án; không gọi được thì ghi *Chưa chạy*.
- Agent không chạy `yt-dlp`, không bấm nút tải phụ đề, tải video hay cài trình tải YouTube (`docs/agent/noi-viet.md`).
- Không thêm dependency cho dự án.

**Không kiểm được ở máy cloud, giao chủ dự án tự thử theo danh sách ngắn:** video và phụ đề YouTube thật (khung nhúng hiện ra nhưng không phát, YouTube từ chối
yêu cầu phụ đề), cài đặt trên Windows và macOS, micro và tai nghe thật, NVDA hay VoiceOver thật.

## 11. Kết quả giao lại

Cùng thư mục này:
- `README.md`: vai, kịch bản chi tiết, dùng lại được cho đợt sau.
- `ket-qua.md`: mở đầu bằng kết luận "người mới dùng được chưa" cho từng mảng, rồi bảng lỗi P0–P3, đề xuất, đánh giá UI/UX, bảng độ phủ nút,
  những gì chưa chạy và lý do.
- `tu-thu-tren-may.md`: danh sách ngắn cho chủ dự án tự thử.

Ngoài ra:
- `tools/nut-bam-e2e.py`: script bấm nút, giữ lại để chạy trước mỗi bản phát hành *(tôi chọn)*. Theo kiểu `tools/ui-smoke.py`, không vào `npm run check`.
- Một trang riêng tư trong tài khoản Claude của chủ dự án, có ảnh chụp các lỗi giao diện, vì ảnh không nên nằm trong kho *(tôi chọn)*.
- Một dòng trong bảng Trạng thái của `docs/ke-hoach.md`, theo quy định của tệp đó.
- Tất cả được chép từ bản sao về nhánh `claude/clever-curie-rn21sy` và đẩy lên; không mở PR khi chưa được yêu cầu.

**Xong khi:**
- [ ] Mọi nút ở mục 6 có trong bảng độ phủ, kèm kết quả hoặc lý do không bấm.
- [ ] Mọi kịch bản ở mục 7 có một trong ba kết quả.
- [ ] Mọi lỗi P0, P1 đã được agent kiểm chứng tái hiện, hoặc ghi "chưa xác nhận".
- [ ] `git diff` không có thay đổi nào ở `js/`, `css/`, `engine/`, `index.html`.
- [ ] `npm run check` không trượt thêm so với mốc đo ở bước 0 (lần đo 23/12 trên máy cloud Linux: 1.425 đạt, 34 bỏ qua, 5 bị huỷ, đều ở `v8-c2-speech.test.mjs`);
  `node tools/content.mjs clean` đã chạy.

## 12. Người thực hiện tự quyết

Cấu trúc bên trong của script và bộ công cụ chung, số trình duyệt chạy song song, cách sinh dữ liệu "Dùng lâu", cách rút ngắn đồng hồ khi thử hết giờ, định dạng
trao đổi giữa các agent, thứ tự kịch bản trong một mảng.
