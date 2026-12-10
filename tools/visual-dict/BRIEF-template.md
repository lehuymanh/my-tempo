> MẪU brief giao cho agent dựng từng unit (bản đã dùng cho Stage 03). Khi dùng cho stage khác, thay:
> đường dẫn SP, chỉ tiêu theo unit (hiệu các bộ đếm "여기까지의 표제어 수" ở trang chẵn), tiền tố crop `sNN_`,
> ví dụ trang/unit đầu, và tên lệnh công cụ (preview.py/validate.py trong thư mục này nhận `--out`, `--stage`, `--targets`).
> Quy tắc đếm chuẩn: tách mục gộp bằng "/" (validate.py in cả hai cách đếm).

# Brief: dựng dữ liệu Stage 03 "4800 Visual TOEIC Words" (từng unit)

Thư mục làm việc (gọi là SP): `C:/Users/OMNIBOOK 7/AppData/Local/Temp/claude/c250e428d92f22a3/34b0f36d-48c4-4173-9945-c49ae0e83068/scratchpad/s3` (chú ý: thư mục con s3)
Python: `/e/ocar/engine/.venv/Scripts/python.exe -I <script>` (luôn `-I`; script đã tự đặt stdout utf-8). Trong Bash, shell reset cwd sau mỗi lệnh → luôn `cd "$SP"` đầu lệnh.

## Bối cảnh
Người học có sách tranh (PDF của chính họ). Ứng dụng Nhịp hiển thị trang sách, đè chữ Việt lên chữ Hàn (patches), bấm ô từ để xem nghĩa/ví dụ, cắt tranh minh hoạ (crops) gắn vào thẻ ôn. Stage 01 và 02 đã xong: `E:/ocar/tai-lieu/visual-toeic/data/stage-02.json` là KHUÔN MẪU gần nhất (và stage-01.json) — đọc kỹ vài trang trước khi viết (vd. trang 27, 43, 51, 54). Ảnh trang gốc: `E:/ocar/tai-lieu/visual-toeic/pages/pNNN.webp` (1165×1654, đọc bằng Read). Ảnh Việt hoá Stage 01 để so: `E:/ocar/tai-lieu/visual-toeic/vi/p008.webp`.

KHÔNG ghi gì vào `E:/ocar/` (kể cả tai-lieu). KHÔNG gọi mạng. Chỉ ghi vào SP.

## Đầu ra của bạn
Mỗi unit một tệp `SP/units/uNNN.json` = MẢNG 2 đối tượng trang (trang lẻ = trang đầu unit, trang chẵn kế tiếp). Đối tượng trang:
```
{"page": 61, "bookPage": 60, "unit": "028", "unitTitle": "Quảng bá ①", "kind": "content",
 "sections": ["<tên các thanh mục hồng, tiếng Việt, theo thứ tự>"],
 "patches": [...], "crops": [...], "words": [...]}
```
bbox mọi nơi = [x, y, w, h] tỉ lệ 0–1 theo bề rộng/cao trang (làm tròn 3–4 số lẻ).

### words — mỗi ô từ in đậm trên trang = 1 mục
- `word`: đúng chữ in trong ô (giữ ~, [ ], ( ) như sách). Ô có 2–3 từ xếp chồng (vd `bloom` / `blossom`, `lawn` / `turf`) → MỘT mục `"word": "bloom / blossom"`, `"aliases": ["bloom","blossom"]`, `ipa` "/bluːm/, /ˈblɑːsəm/". Cụm ghép bằng ★ (`bare ★ tree`) là 1 từ "bare tree".
- `ipa`: IPA Mỹ chuẩn trong dấu /…/ (theo từ điển, không chép phiên âm kiểu sách).
- `pos`: n | v | adj | adv | phr | prep | conj.
- `vi`: nghĩa Việt ngắn gọn, đúng ngữ cảnh tranh (≤ ~30 ký tự nếu được).
- `example`: câu tiếng Anh TỰ VIẾT, văn phong TOEIC (Part 1 tả tranh / công sở / mua sắm…), 8–18 từ. TUYỆT ĐỐI KHÔNG chép câu ví dụ/câu ▶/câu 암기 in trong sách.
- `exampleVi`: dịch câu trên, tự nhiên.
- `collocation`: cụm in cạnh ô sau ▶ (vd "leafy tree", "bonfire"), nếu có; nhiều cụm nối " / ". Không có thì "".
- `note`: ghi chú Việt ngắn tóm ý huy hiệu/ghi chú ※ liên quan (số nhiều, đồng nghĩa, dễ nhầm, ngữ pháp…), không có thì "".
- `bbox`: khung NGOÀI của ô từ (viền xám). Lấy từ bộ dò ô (xem Công cụ); ô bộ dò bỏ sót thì ước theo lưới.
- `meaningBbox`: dải trắng sát đáy trong ô: `[x+0.003, y+h-0.019, w-0.006, 0.017]` (tính từ bbox; có thể bỏ trống, tôi sẽ tự tính khi gộp nếu thiếu).
- `cropId`: id tranh cắt minh hoạ từ đó (nếu từ được mũi tên chỉ vào tranh đã cắt), không có thì "".
- Thứ tự mục: trên→dưới, trái→phải theo bố cục.

### QUY TẮC ĐẾM (đã kiểm: Stage 02: Unit 012 có 62 = đúng số sách)
Số từ đầu mục của sách = số ô từ in đậm, mỗi từ xếp chồng trong ô tính riêng (tức đếm theo aliases). KHÔNG tính: cụm sau ▶, từ sau huy hiệu 유의어/복수형, dòng ※, cụm trong khung 연어 — trừ khi bộ đếm cho thấy phải tính. Chỉ tiêu theo sách (hiệu số "여기까지의 표제어 수" ở góc trên trang chẵn):
028:50 029:68 030:40 031:37 032:20 033:51 034:43 035:49 036:45 037:37 038:28 (tổng 468; bộ đếm trang chẵn 62…82: 1.205, 1.273, 1.313, 1.350, 1.370, 1.421, 1.464, 1.513, 1.558, 1.595, 1.623).
Nếu đếm ô in đậm mà lệch chỉ tiêu: xem lại có ô nào sót (ô nhỏ, ô cạnh tranh, ô trong khung tím/hồng), rồi mới xét cụm 연어/※ có in đậm như từ đầu mục không. Vẫn lệch thì giữ đúng những gì in trên trang và GHI RÕ chênh lệch + lý do trong báo cáo (không bịa mục để đủ số).

### patches — đè chữ Việt lên MỌI chữ Hàn trên trang (chữ Anh, IPA, tranh giữ nguyên)
Kiểu (style) và cách lấy bbox:
- `unit` (trang lẻ, băng hồng trên cùng): `{"bbox": <textBbox từ detect>, "text": "<tên unit Việt>", "style": "unit"}`.
- `counter` (trang chẵn, góc trên phải): `{"bbox": [0.66,0.028,0.252,0.03], "text": "Tổng từ đến đây: 1.205 từ", "style": "counter"}` (đọc số trên trang; kiểm bbox trùng chữ Hàn trên ảnh, chỉnh nếu lệch).
- `pill` (thanh mục hồng ● 전경…): bbox = textBbox của pill từ detect; text Việt ngắn.
- `badge` (huy hiệu đỏ nhỏ): bbox = bbox badge từ detect. Bảng dịch thống nhất với Stage 01: 암기→"Ghi nhớ", 어법→"Ngữ pháp", 혼동주의→"Dễ nhầm", 연어→"Cụm từ", 의미→"Nghĩa", 유의어→"Đồng nghĩa", 복수형→"Số nhiều", 반의어→"Trái nghĩa", 어휘 강화→"Mở rộng từ", 파생어→"Từ phái sinh", 참고→"Tham khảo", 발음→"Phát âm", 단어→"Từ vựng", 구문→"Cấu trúc". Huy hiệu khác: dịch ngắn ≤ 12 ký tự.
- `note` (giải thích tiếng Hàn, dòng ※, nghĩa Hàn trong khung 연어…): `"bg": "white"` (hoặc `"sample"` nếu nền hồng/xám), bbox phủ VỪA KHÍT phần chữ Hàn (không đè chữ Anh/mũi tên; nếu dòng lẫn Anh–Hàn thì phủ cả dòng và viết lại cả câu bằng tiếng Việt kèm từ Anh trong đó). Dài 2 dòng → `"multiline": true`. Có thể thêm `"align": "left"`, `"maxSize": 13`.
- `sentence` (câu dịch tiếng Hàn dưới câu 암기 tiếng Anh): `"bg": "sample"`, text = bản dịch Việt câu Anh đó.
Chữ ※ trong text sách → giữ "※" hoặc "*" đều được. Không được còn ký tự Hangul nào trong text.
Sau khi đè, bản Việt phải đọc được (font tự co theo bbox — bbox quá thấp làm chữ bé; cao ≥ 0.016 cho 1 dòng).

### crops — tranh minh hoạ cắt gọn (1–5 mỗi trang, tranh có ý nghĩa)
`{"id": "s03_p061_<slug_tiếng_anh_thường>", "bbox": [...], "caption": "<chú thích Việt ngắn, có thể kèm từ Anh trong ngoặc>"}`. bbox ôm sát tranh (không lấy ô từ, không lấy chữ), cạnh ≥ 0.05. Gán `cropId` cho các từ có mũi tên chỉ vào tranh đó. Bao trùm cả trang tranh lớn thì cắt thành 2–4 cảnh con hợp lý thay vì 1 khung khổng lồ.

## Công cụ (trong SP)
- Bộ dò ô từ đã chạy sẵn cho trang 61–82: `SP/bx/bNNN.png` (ảnh có lưới 0.05/0.1 + ô xanh đánh số) và `SP/bx/bNNN.json` (danh sách `{n, bbox}`; bbox đã nới ra viền ngoài). Bộ dò bỏ sót ô bị chữ watermark chéo cắt ngang và đôi khi bắt nhầm mảng trắng trong tranh — đối chiếu ảnh.
- Thanh hồng/huy hiệu/băng unit tự dò: `SP/detect.json` (khoá là số trang; `unitBanners[].textBbox`, `pills[].textBbox`, `badges[].bbox`, `counterBox`). Lưới tham chiếu: `SP/grid/pNNN_grid.jpg`.
- Xem trước: `python -I SP/preview.py SP/units/u029.json` → `SP/prev/pNNN.png` (bản Việt hoá + viền xanh lá = bbox từ có số thứ tự, đỏ = meaningBbox, xanh dương = crop). PHẢI mở xem từng trang, sửa bbox/patch lệch rồi chạy lại.
- Kiểm tra: `python -I SP/validate.py SP/units/u029.json ...` → lỗi khuôn, chữ Hàn sót, số từ / chỉ tiêu theo unit. Phải 0 lỗi.
- Đo chính xác một vùng: tự viết script nhỏ PIL cắt/zoom vùng ra SP/tmp_*.png rồi Read.

## Quy trình mỗi unit
1. Read ảnh gốc 2 trang + bx/bNNN.png. Liệt kê ô từ, đếm, so chỉ tiêu.
2. Viết `SP/units/uNNN.json` (Write tool; JSON UTF-8 hợp lệ).
3. validate → preview → Read prev/pNNN.png từng trang → sửa đến khi bbox khớp ô, chữ Việt phủ hết chữ Hàn, đọc rõ.
4. Sang unit sau.

## Báo cáo cuối (ngắn, tiếng Việt)
Bảng: unit | từ sách ghi | từ đã có (tách /) | số crop | ghi chú chênh lệch (nếu có, kèm lý do). Liệt kê chỗ còn nghi ngờ (chữ Hàn khó đọc, ô ước lượng tay).

## Bài học từ Stage 02 (BẮT BUỘC làm theo)
- **Nghĩa tiếng Hàn in TRONG ô từ** (nhiều trang có dòng "명 …" dưới từ/IPA): KHÔNG đè patch lên đó; ứng dụng vẽ ô nghĩa Việt nền đặc đúng `meaningBbox`. Vì vậy `meaningBbox` phải PHỦ TRỌN dòng(chữ) Hàn (cả mép trên lẫn mép dưới, 2 dòng thì phủ cả 2) và TUYỆT ĐỐI KHÔNG lấn vào từ tiếng Anh hay phiên âm IPA (người học yêu cầu: phiên âm để nguyên). Ô không có chữ Hàn: `meaningBbox` là dải trắng dưới IPA, không chạm IPA. Kiểm bằng ảnh phóng (preview vẽ viền đỏ).
- **Bảng** (cột Từ / Nghĩa / Ví dụ): `bbox` = ô cột Từ, `meaningBbox` = ô cột Nghĩa cùng hàng; cột ví dụ lẫn Anh–Hàn thì phủ patch note viết lại "cụm Anh = nghĩa Việt". Hàng tiêu đề nền xám: `"bg": [r,g,b], "fg": [255,255,255]`.
- **Bộ đếm trang chẵn**: bbox mặc định thường cao hơn chữ; kiểm và chỉnh (Stage 02 hay dùng ~[0.64, 0.033–0.038, 0.272, 0.028]). Số viết "1.205".
- **Crop** cắt từ ảnh GỐC (còn chữ Hàn): khung crop KHÔNG được chứa chữ Hàn; tránh ô từ nếu có thể.
- **Chữ đỏ bị mất khi scan** (ô/khung trống chỗ lẽ ra có nghĩa): chỉ điền nghĩa Việt khi chắc; chỗ đoán phải liệt kê trong báo cáo.
- Huy hiệu thêm: 해설→"Giải thích", 활용→"Dạng chia", 표현→"Diễn đạt", 단어형성→"Cấu tạo từ", 정원 (hình tròn)→ dịch ngắn.
- Đếm: từ có ngoặc kiểu `(river)bank` có thể tính 2 (aliases) khi cần khớp số — tiền lệ Stage 01/02; từ in 2 lần trong unit có thể sách chỉ đếm 1 — giữ cả hai, ghi rõ.
- **Tránh đè tệp của agent khác**: mọi script/tệp phụ của bạn để trong `SP/w<unit-đầu>/` (vd. `SP/w028/`); chỉ ghi ra ngoài các tệp `SP/units/uNNN.json` của unit được giao. Không sửa validate.py/preview.py/boxes*.py.
