/**
 * Bộ từ gốc TOEIC offline (10 Stage × 40 từ = 400 từ trọng tâm theo "4800 Visual TOEIC Words").
 * Dữ liệu tĩnh không gọi mạng; khi người học bấm nhập, `materialize()` làm giàu thêm IPA (Mỹ/Anh),
 * khối `dict` offline và ví dụ ngắn đầu tiên từ lõi `data/tu-dien-loi.js` (TA.dict).
 */
(function (TA) {
  'use strict';

  const U = TA.util;
  const SOURCE = '4800 Visual TOEIC Words';

  const PACKS = [
    {
      id: 'vt-s01',
      stage: 1,
      title: 'Stage 01 · Đô thị, Giao thông & Du lịch',
      units: '001–011',
      topics: 'Khu phố (001–002), Đường sá · Giao thông (003–004), Ô tô (005–006), Đường sắt (007), Máy bay (008), Du lịch (009–010), Khách sạn (011)',
      source: SOURCE,
      words: [
        ['accommodation', 'n', 'chỗ ở, nơi lưu trú'],
        ['aisle', 'n', 'lối đi (giữa các hàng ghế)'],
        ['altitude', 'n', 'độ cao (so với mực nước biển)'],
        ['awning', 'n', 'mái hiên, bạt che'],
        ['banquet', 'n', 'tiệc lớn, yến tiệc'],
        ['belongings', 'n', 'đồ đạc cá nhân, hành lý'],
        ['carry-on baggage', 'n', 'hành lý xách tay'],
        ['checkout', 'n', 'thủ tục trả phòng; quầy thanh toán'],
        ['commute', 'v', 'đi làm hằng ngày (bằng phương tiện)'],
        ['decorate', 'v', 'trang trí'],
        ['disembarkation card', 'n', 'tờ khai nhập cảnh'],
        ['destination', 'n', 'điểm đến'],
        ['duty-free shop', 'n', 'cửa hàng miễn thuế'],
        ['emergency exit', 'n', 'lối thoát hiểm'],
        ['fuel', 'n', 'nhiên liệu'],
        ['get a flat', 'phr', 'bị xịt lốp, nổ lốp xe'],
        ['gratuity', 'n', 'tiền boa, tiền thưởng dịch vụ'],
        ['head for', 'phr', 'đi về hướng, tiến tới'],
        ['honk a horn', 'phr', 'bấm còi xe'],
        ['hydrant', 'n', 'trụ nước cứu hỏa'],
        ['impassable', 'adj', 'không thể đi qua được'],
        ['itinerary', 'n', 'lịch trình chuyến đi'],
        ['lost and found', 'n', 'quầy đồ thất lạc'],
        ['mileage', 'n', 'quãng đường đi được (tính bằng dặm)'],
        ['on time', 'phr', 'đúng giờ'],
        ['overpass', 'n', 'cầu vượt'],
        ['parking lot', 'n', 'bãi đỗ xe'],
        ['path', 'n', 'lối đi, đường mòn'],
        ['receptionist', 'n', 'nhân viên lễ tân'],
        ['reconfirm', 'v', 'xác nhận lại'],
        ['reservation', 'n', 'sự đặt chỗ trước'],
        ['round-trip ticket', 'n', 'vé khứ hồi'],
        ['sightseeing', 'n', 'việc tham quan, ngắm cảnh'],
        ['souvenir', 'n', 'quà lưu niệm'],
        ['timetable', 'n', 'thời gian biểu, lịch tàu xe'],
        ['transport', 'v', 'vận chuyển'],
        ['travel agency', 'n', 'công ty du lịch, đại lý lữ hành'],
        ['turbulence', 'n', 'sự nhiễu loạn không khí'],
        ['waiting list', 'n', 'danh sách chờ'],
        ['windshield', 'n', 'kính chắn gió ô tô'],
      ],
    },
    {
      id: 'vt-s02',
      stage: 2,
      title: 'Stage 02 · Đời sống, Nhà cửa & Mua sắm',
      units: '012–027',
      topics: 'Công viên (012), Động tác (013), Ngoại hình nhân vật (014), Thiên nhiên (015), Kiến trúc (016), Công cụ · Thiết bị (017), Nhà cửa (018), Bồn rửa · Vệ sinh (019), Nhà ở · Bất động sản (020), Kinh doanh (021), Mua sắm (022), Giá cả (023), Phí · Thanh toán (024), Đặt hàng (025), Hàng hóa (026), Vận chuyển (027)',
      source: SOURCE,
      words: [
        ['architect', 'n', 'kiến trúc sư'],
        ['bare tree', 'n', 'cây trụi lá'],
        ['barrow', 'n', 'xe cút kít, xe đẩy tay'],
        ['beard', 'n', 'râu (quai nón, râu cằm)'],
        ['buyer', 'n', 'người mua, nhân viên thu mua'],
        ['cashier', 'n', 'nhân viên thu ngân'],
        ['ceiling', 'n', 'trần nhà'],
        ['customer', 'n', 'khách hàng'],
        ['delivery', 'n', 'sự giao hàng'],
        ['device', 'n', 'thiết bị, dụng cụ'],
        ['dig', 'v', 'đào, xới'],
        ['dock', 'n', 'bến tàu, bến cảng'],
        ['electric appliance', 'n', 'thiết bị điện gia dụng'],
        ['equipment', 'n', 'trang thiết bị'],
        ['faucet', 'n', 'vòi nước'],
        ['float', 'v', 'nổi trên mặt nước'],
        ['fountain', 'n', 'đài phun nước'],
        ['free of charge', 'phr', 'miễn phí'],
        ['handrail', 'n', 'tay vịn cầu thang'],
        ['hedge', 'n', 'hàng rào cây bụi'],
        ['by installment', 'phr', 'mua trả góp'],
        ['intact', 'adj', 'nguyên vẹn, không bị hư hại'],
        ['ladder', 'n', 'cái thang'],
        ['lean', 'v', 'dựa vào, nghiêng người'],
        ['lid', 'n', 'nắp đậy'],
        ['lucrative', 'adj', 'sinh lời cao, béo bở'],
        ['mortgage', 'n', 'khoản vay thế chấp'],
        ['order sheet', 'n', 'phiếu đặt hàng'],
        ['pour', 'v', 'rót, đổ'],
        ['refund', 'n', 'khoản tiền hoàn lại; sự hoàn tiền'],
        ['residence', 'n', 'nơi cư trú, nhà ở'],
        ['retail', 'n', 'bán lẻ'],
        ['row', 'v', 'chèo thuyền'],
        ['saw', 'n', 'cái cưa'],
        ['ship', 'v', 'vận chuyển, gửi hàng'],
        ['studio', 'n', 'căn hộ nhỏ; phòng thu, xưởng'],
        ['surcharge', 'n', 'phụ phí'],
        ['take stock', 'phr', 'kiểm kê hàng hóa'],
        ['transaction', 'n', 'giao dịch'],
        ['wheelchair', 'n', 'xe lăn'],
      ],
    },
    {
      id: 'vt-s03',
      stage: 3,
      title: 'Stage 03 · Tiếp thị, Kinh tế & Doanh nghiệp',
      units: '028–038',
      topics: 'Quảng bá (028–029), Kinh doanh · Tiếp đãi (030), Khiếu nại (031), Bồi thường · Bảo hiểm (032), Kinh tế (033), Hình thức công ty (034), Quản trị công ty (035), Tổ chức (036), Tuyển dụng (037), Tư cách · Chứng nhận (038)',
      source: SOURCE,
      words: [
        ['affiliate', 'n', 'chi nhánh, công ty liên kết'],
        ['applicant', 'n', 'ứng viên, người nộp đơn'],
        ['auditor', 'n', 'kiểm toán viên'],
        ['brochure', 'n', 'tờ gấp quảng cáo, sách giới thiệu'],
        ['certificate', 'n', 'giấy chứng nhận, chứng chỉ'],
        ['chip', 'n', 'vi mạch; mảnh sứt'],
        ['claim damages', 'phr', 'yêu cầu bồi thường thiệt hại'],
        ['colleague', 'n', 'đồng nghiệp'],
        ['competitive edge', 'n', 'lợi thế cạnh tranh'],
        ['competitor', 'n', 'đối thủ cạnh tranh'],
        ['consumer', 'n', 'người tiêu dùng'],
        ['defect', 'n', 'khiếm khuyết, lỗi sản phẩm'],
        ['diversify', 'v', 'đa dạng hóa'],
        ['establish', 'v', 'thành lập, thiết lập'],
        ['export', 'v', 'xuất khẩu'],
        ['farewell party', 'n', 'tiệc chia tay'],
        ['go bankrupt', 'phr', 'phá sản'],
        ['guarantee', 'v', 'bảo đảm, bảo hành'],
        ['headquarters', 'n', 'trụ sở chính'],
        ['insurance', 'n', 'bảo hiểm'],
        ['latest', 'adj', 'mới nhất'],
        ['merchandise', 'n', 'hàng hóa'],
        ['merger', 'n', 'sự sáp nhập (công ty)'],
        ['mutual', 'adj', 'lẫn nhau, chung'],
        ['name tag', 'n', 'thẻ tên'],
        ['opening', 'n', 'vị trí tuyển dụng; lễ khai trương'],
        ['organization', 'n', 'tổ chức, cơ quan'],
        ['plug', 'v', 'quảng bá; cắm phích điện'],
        ['public relations', 'n', 'quan hệ công chúng (PR)'],
        ['questionnaire', 'n', 'bảng câu hỏi khảo sát'],
        ['recall', 'v', 'thu hồi (sản phẩm); nhớ lại'],
        ['recession', 'n', 'suy thoái kinh tế'],
        ['recommend', 'v', 'đề xuất, giới thiệu'],
        ['recovery', 'n', 'sự phục hồi'],
        ['representative', 'n', 'người đại diện'],
        ['reputation', 'n', 'danh tiếng, uy tín'],
        ['subsidiary', 'n', 'công ty con'],
        ['superior', 'adj', 'vượt trội hơn; (n) cấp trên'],
        ['toll-free number', 'n', 'số điện thoại miễn cước'],
        ['want ad', 'n', 'mẩu tin tuyển dụng'],
      ],
    },
    {
      id: 'vt-s04',
      stage: 4,
      title: 'Stage 04 · Nhân sự, Văn phòng & Liên lạc',
      units: '039–054',
      topics: 'Tuyển dụng · Đào tạo (039), Điều chuyển nhân sự (040), Quản lý lao động (041), Lương · Thù lao · Thuế (042), Văn phòng (043), Nghề nghiệp · Nhiệm vụ (044), Hiệu suất · Quản lý thời gian (045), Thực hiện công việc (046), Văn phòng phẩm · Liên lạc (047–048), Văn bản · Email (049), Thư từ (050–051), Máy tính (052), Xử lý thông tin · Internet (053), Điện thoại (054)',
      source: SOURCE,
      words: [
        ['answering machine', 'n', 'máy trả lời điện thoại tự động'],
        ['assign', 'v', 'phân công, giao việc'],
        ['bulletin board', 'n', 'bảng thông báo'],
        ['carry out', 'phr', 'thực hiện, tiến hành'],
        ['commission', 'n', 'tiền hoa hồng; ủy ban'],
        ['concentrate', 'v', 'tập trung'],
        ['corporate tax', 'n', 'thuế doanh nghiệp'],
        ['deadline', 'n', 'hạn chót'],
        ['delete', 'v', 'xóa'],
        ['document', 'n', 'tài liệu, văn bản'],
        ['efficiency', 'n', 'hiệu suất, tính hiệu quả'],
        ['enclosure', 'n', 'tài liệu đính kèm (trong thư)'],
        ['extension', 'n', 'số máy lẻ; sự gia hạn'],
        ['full-time worker', 'n', 'nhân viên toàn thời gian'],
        ['HR department', 'n', 'phòng nhân sự'],
        ['liaison', 'n', 'người liên lạc, đầu mối phối hợp'],
        ['memo', 'n', 'bản ghi nhớ nội bộ'],
        ['mission', 'n', 'nhiệm vụ, sứ mệnh'],
        ['morale', 'n', 'tinh thần làm việc'],
        ['new recruit', 'n', 'nhân viên mới tuyển'],
        ['office supplies', 'n', 'văn phòng phẩm'],
        ['paid leave', 'n', 'nghỉ phép có lương'],
        ['paper jam', 'n', 'kẹt giấy (máy in)'],
        ['paycheck', 'n', 'phiếu lương, séc trả lương'],
        ['performance review', 'n', 'đánh giá hiệu suất làm việc'],
        ['postage', 'n', 'cước bưu điện'],
        ['promote', 'v', 'thăng chức; quảng bá'],
        ['prompt', 'adj', 'nhanh chóng, kịp thời'],
        ['punctual', 'adj', 'đúng giờ'],
        ['resign', 'v', 'từ chức, nghỉ việc'],
        ['responsibility', 'n', 'trách nhiệm'],
        ['retirement age', 'n', 'tuổi nghỉ hưu'],
        ['stationery', 'n', 'văn phòng phẩm'],
        ['supervisor', 'n', 'người giám sát, quản lý trực tiếp'],
        ['take over', 'phr', 'tiếp quản, đảm nhận thay'],
        ['trainee', 'n', 'thực tập sinh, học viên'],
        ['transfer', 'v', 'chuyển công tác, chuyển khoản'],
        ['travel allowance', 'n', 'phụ cấp công tác, đi lại'],
        ['unemployment', 'n', 'tình trạng thất nghiệp'],
        ['workshop', 'n', 'hội thảo chuyên đề, xưởng'],
      ],
    },
    {
      id: 'vt-s05',
      stage: 5,
      title: 'Stage 05 · Tài chính, Hợp đồng & Pháp lý',
      units: '055–064',
      topics: 'Tài chính · Kế toán (055), Thu chi · Tính toán (056), Ngân hàng · Tiền tệ (057–058), Chứng khoán · Đầu tư (059), Hợp đồng (060–061), Đàm phán (062–063), Tòa án · Pháp luật (064)',
      source: SOURCE,
      words: [
        ['approximately', 'adv', 'xấp xỉ, khoảng chừng'],
        ['balance', 'n', 'số dư tài khoản; sự cân bằng'],
        ['collaborate', 'v', 'hợp tác, cộng tác'],
        ['consignment sales', 'n', 'bán hàng ký gửi'],
        ['contract', 'n', 'hợp đồng'],
        ['deficit', 'n', 'thâm hụt, thiếu hụt'],
        ['deposit', 'n', 'tiền đặt cọc; tiền gửi ngân hàng'],
        ['donate', 'v', 'quyên góp, tài trợ'],
        ['enroll', 'v', 'đăng ký, ghi danh'],
        ['fiscal year', 'n', 'năm tài chính'],
        ['fund-raising', 'n', 'hoạt động gây quỹ'],
        ['investment', 'n', 'khoản đầu tư, sự đầu tư'],
        ['lawsuit', 'n', 'vụ kiện'],
        ['ledger', 'n', 'sổ cái kế toán'],
        ['legal', 'adj', 'hợp pháp, thuộc về pháp lý'],
        ['liabilities', 'n', 'nợ phải trả, nghĩa vụ tài chính'],
        ['listed company', 'n', 'công ty niêm yết'],
        ['mandatory', 'adj', 'bắt buộc'],
        ['negotiate', 'v', 'đàm phán, thương lượng'],
        ['net profit', 'n', 'lợi nhuận ròng'],
        ['overhead', 'n', 'chi phí quản lý chung'],
        ['patent right', 'n', 'quyền sáng chế'],
        ['pirate', 'v', 'sao chép lậu, vi phạm bản quyền'],
        ['press for', 'phr', 'thúc giục, đòi hỏi gấp'],
        ['procedure', 'n', 'quy trình, thủ tục'],
        ['quarterly', 'adj', 'hằng quý'],
        ['reduce', 'v', 'cắt giảm, giảm bớt'],
        ['register', 'v', 'đăng ký'],
        ['regulation', 'n', 'quy định, điều lệ'],
        ['reject', 'v', 'từ chối, bác bỏ'],
        ['remit', 'v', 'chuyển tiền, thanh toán'],
        ['renew', 'v', 'gia hạn'],
        ['safe', 'n', 'két sắt; (adj) an toàn'],
        ['signature', 'n', 'chữ ký'],
        ['stipulate', 'v', 'quy định rõ (trong hợp đồng)'],
        ['stockholder', 'n', 'cổ đông'],
        ['surplus', 'n', 'thặng dư, số dư thừa'],
        ['turnover', 'n', 'doanh thu; tỷ lệ luân chuyển nhân sự'],
        ['valid', 'adj', 'có hiệu lực, hợp lệ'],
        ['waste', 'n', 'rác thải; sự lãng phí'],
      ],
    },
    {
      id: 'vt-s06',
      stage: 6,
      title: 'Stage 06 · Hội họp, Trình bày & Nghiên cứu',
      units: '065–074',
      topics: 'Hội họp (065–066), Thảo luận (067), Kế hoạch · Phương châm (068), Phát ngôn · Phát biểu (069), Giải thích · Trình bày (070–071), Tư duy · Phán đoán (072), Logic · Đúng sai (073), Điều tra · Xem xét (074)',
      source: SOURCE,
      words: [
        ['admit', 'v', 'thừa nhận; cho phép vào'],
        ['adopt', 'v', 'thông qua, áp dụng (chính sách)'],
        ['agenda', 'n', 'chương trình nghị sự'],
        ['announcement', 'n', 'thông báo'],
        ['appropriate', 'adj', 'thích hợp, phù hợp'],
        ['attendance', 'n', 'sự có mặt, số người tham dự'],
        ['complicated', 'adj', 'phức tạp'],
        ['conference room', 'n', 'phòng hội nghị, phòng họp'],
        ['consent to', 'phr', 'đồng ý, chấp thuận'],
        ['correct', 'adj', 'chính xác; (v) sửa lại'],
        ['disclose', 'v', 'tiết lộ, công bố'],
        ['emphasize', 'v', 'nhấn mạnh'],
        ['ethics', 'n', 'đạo đức nghề nghiệp'],
        ['evident', 'adj', 'rõ ràng, hiển nhiên'],
        ['expression', 'n', 'cách diễn đạt, biểu cảm'],
        ['file a suit', 'phr', 'nộp đơn kiện'],
        ['hand in', 'phr', 'nộp (tài liệu, bài làm)'],
        ['handout', 'n', 'tài liệu phát tay'],
        ['indicate', 'v', 'chỉ ra, cho thấy'],
        ['infer', 'v', 'suy luận, rút ra kết luận'],
        ['inspect', 'v', 'kiểm tra, thanh tra'],
        ['interpret', 'v', 'giải thích, diễn giải; phiên dịch'],
        ['investigate', 'v', 'điều tra, xem xét kỹ'],
        ['lodge a complaint', 'phr', 'gửi đơn khiếu nại'],
        ['moderator', 'n', 'người điều phối cuộc họp'],
        ['object to', 'phr', 'phản đối'],
        ['objective', 'n', 'mục tiêu; (adj) khách quan'],
        ['optimistic', 'adj', 'lạc quan'],
        ['participate in', 'phr', 'tham gia vào'],
        ['pending', 'adj', 'đang chờ xử lý'],
        ['point out', 'phr', 'chỉ ra'],
        ['priority', 'n', 'sự ưu tiên'],
        ['scheme', 'n', 'kế hoạch, đề án'],
        ['strategy', 'n', 'chiến lược'],
        ['summarize', 'v', 'tóm tắt'],
        ['take place', 'phr', 'diễn ra, được tổ chức'],
        ['technical term', 'n', 'thuật ngữ chuyên ngành'],
        ['travel tips', 'n', 'mẹo du lịch, lời khuyên khi đi lại'],
        ['venue', 'n', 'địa điểm tổ chức'],
        ['vote', 'v', 'bỏ phiếu, biểu quyết'],
      ],
    },
    {
      id: 'vt-s07',
      stage: 7,
      title: 'Stage 07 · Truyền thông, Học thuật & Sản xuất',
      units: '075–085',
      topics: 'Báo chí (075), Phát thanh · Truyền hình (076), Sách · Xuất bản (077), Đại học (078), Nông lâm ngư nghiệp (079–080), Tài nguyên · Công nghiệp (081), Chế tạo · Sản xuất (082), Máy móc (083), Chất lượng (084), Nghiên cứu & Phát triển (085)',
      source: SOURCE,
      words: [
        ['agriculture', 'n', 'nông nghiệp'],
        ['allegedly', 'adv', 'được cho là (chưa kiểm chứng)'],
        ['anchor', 'n', 'người dẫn chương trình thời sự; mỏ neo'],
        ['artificial', 'adj', 'nhân tạo'],
        ['broadcast', 'v', 'phát sóng; (n) chương trình phát sóng'],
        ['chemistry', 'n', 'hóa học'],
        ['copyright', 'n', 'bản quyền'],
        ['dairy product', 'n', 'sản phẩm từ sữa'],
        ['disposable', 'adj', 'dùng một lần rồi bỏ'],
        ['durable', 'adj', 'bền, lâu hỏng'],
        ['electricity', 'n', 'điện năng'],
        ['emcee', 'n', 'người dẫn chương trình (MC)'],
        ['engineering', 'n', 'ngành kỹ thuật'],
        ['experiment', 'n', 'thí nghiệm, thử nghiệm'],
        ['fertilizer', 'n', 'phân bón'],
        ['genuine', 'adj', 'chính hãng, thật'],
        ['headline', 'n', 'tiêu đề bài báo'],
        ['improve', 'v', 'cải thiện, nâng cao'],
        ['lab', 'n', 'phòng thí nghiệm'],
        ['lecture', 'n', 'bài giảng'],
        ['librarian', 'n', 'thủ thư'],
        ['lumber', 'n', 'gỗ xẻ'],
        ['malfunction', 'n', 'sự trục trặc; (v) hoạt động sai'],
        ['manufacturer', 'n', 'nhà sản xuất'],
        ['marine product', 'n', 'hải sản'],
        ['MBA', 'n', 'bằng thạc sĩ quản trị kinh doanh'],
        ['output', 'n', 'sản lượng, đầu ra'],
        ['postgraduate', 'n', 'học viên sau đại học'],
        ['press release', 'n', 'thông cáo báo chí'],
        ['productivity', 'n', 'năng suất'],
        ['publish', 'v', 'xuất bản, công bố'],
        ['quality control', 'n', 'kiểm soát chất lượng (QC)'],
        ['R&D', 'n', 'nghiên cứu và phát triển'],
        ['reclaim', 'v', 'tái chế, khai hoang, đòi lại'],
        ['resource', 'n', 'tài nguyên, nguồn lực'],
        ['revise', 'v', 'chỉnh sửa, hiệu đính'],
        ['specs', 'n', 'thông số kỹ thuật'],
        ['transcript', 'n', 'bảng điểm học tập; bản ghi lời thoại'],
        ['tuition', 'n', 'học phí'],
        ['waterproof', 'adj', 'chống thấm nước'],
      ],
    },
    {
      id: 'vt-s08',
      stage: 8,
      title: 'Stage 08 · Cạnh tranh, Năng lực & Quan hệ logic',
      units: '086–100',
      topics: 'Cạnh tranh · Ưu thế (086), Đối đầu · Tổn hại (087), Khả năng · Thành công · Thất bại (088), Hạn chế · Cản trở (089), Soạn thảo · Sử dụng (090), Năng lực · Kỹ thuật (091), Mức độ · Phạm vi (092–093), Lượng · Chủng loại (094), Con số · Thước đo · Tỷ lệ (095), Bộ phận · Thay đổi (096), Liên quan · Phù hợp (097), Quan hệ nhân quả (098), Tồn tại · Phát sinh (099), Sở hữu · Duy trì (100)',
      source: SOURCE,
      words: [
        ['acquire', 'v', 'đạt được, mua lại (công ty)'],
        ['adapt', 'v', 'thích nghi, điều chỉnh cho phù hợp'],
        ['affect', 'v', 'ảnh hưởng, tác động đến'],
        ['alter', 'v', 'thay đổi, sửa đổi'],
        ['asset', 'n', 'tài sản, thế mạnh'],
        ['billion', 'n', 'một tỷ'],
        ['compete', 'v', 'cạnh tranh'],
        ['consecutive', 'adj', 'liên tiếp, nối tiếp nhau'],
        ['consequence', 'n', 'hậu quả, kết quả'],
        ['contingency', 'n', 'tình huống bất ngờ, phương án dự phòng'],
        ['creative', 'adj', 'sáng tạo'],
        ['disadvantage', 'n', 'bất lợi, điểm yếu'],
        ['discontinue', 'v', 'ngừng cung cấp, ngừng sản xuất'],
        ['excessive', 'adj', 'quá mức, thừa thãi'],
        ['experience', 'n', 'kinh nghiệm; trải nghiệm'],
        ['expertise', 'n', 'kiến thức chuyên môn, tay nghề cao'],
        ['extent', 'n', 'mức độ, phạm vi'],
        ['extreme', 'adj', 'cực độ, khắc nghiệt'],
        ['factor', 'n', 'yếu tố, nhân tố'],
        ['fall through', 'phr', 'thất bại, đổ bể (kế hoạch)'],
        ['include', 'v', 'bao gồm, tính cả'],
        ['intensive', 'adj', 'chuyên sâu, tập trung cao độ'],
        ['make use of', 'phr', 'tận dụng'],
        ['moderate', 'adj', 'vừa phải, ôn hòa'],
        ['obstacle', 'n', 'trở ngại, rào cản'],
        ['overcome', 'v', 'vượt qua (khó khăn)'],
        ['prohibit', 'v', 'nghiêm cấm'],
        ['prospect', 'n', 'triển vọng, khách hàng tiềm năng'],
        ['quantity', 'n', 'số lượng'],
        ['relationship', 'n', 'mối quan hệ'],
        ['replace', 'v', 'thay thế'],
        ['resist', 'v', 'chống lại, kháng cự'],
        ['restrict', 'v', 'hạn chế, giới hạn'],
        ['specific', 'adj', 'cụ thể, rõ ràng'],
        ['statistics', 'n', 'số liệu thống kê'],
        ['stimulate', 'v', 'kích thích, thúc đẩy'],
        ['sufficient', 'adj', 'đủ, đầy đủ'],
        ['temporary', 'adj', 'tạm thời'],
        ['thorough', 'adj', 'kỹ lưỡng, triệt để'],
        ['typical', 'adj', 'điển hình, tiêu biểu'],
      ],
    },
    {
      id: 'vt-s09',
      stage: 9,
      title: 'Stage 09 · Biến đổi, Hình thái, Thời gian & Tâm lý',
      units: '101–115',
      topics: 'Tăng giảm (101), Mở rộng (102), Thay đổi · Xấu đi (103), Biến dạng (104), Hình dạng sự vật (105–106), Quan hệ vị trí (107), Thứ tự (108), Địa lý · Khu vực (109), Thời tiết (110), Thời điểm (111), Tình huống · Vấn đề · Ký ức (112), Cảm xúc · Tâm lý (113–115)',
      source: SOURCE,
      words: [
        ['adjacent', 'adj', 'liền kề, ngay cạnh'],
        ['amaze', 'v', 'làm kinh ngạc'],
        ['anniversary', 'n', 'lễ kỷ niệm hằng năm'],
        ['annual', 'adj', 'hằng năm'],
        ['anxiety', 'n', 'sự lo âu, lo lắng'],
        ['city hall', 'n', 'tòa thị chính'],
        ['cold front', 'n', 'đợt không khí lạnh'],
        ['decade', 'n', 'thập kỷ (10 năm)'],
        ['domestic', 'adj', 'trong nước, nội địa'],
        ['empty', 'adj', 'trống rỗng'],
        ['encircle', 'v', 'bao quanh, vây quanh'],
        ['exclude', 'v', 'loại trừ, không bao gồm'],
        ['fascinate', 'v', 'làm say mê, cuốn hút'],
        ['geographical', 'adj', 'thuộc về địa lý'],
        ['horizontal', 'adj', 'nằm ngang'],
        ['immediately', 'adv', 'ngay lập tức'],
        ['increment', 'n', 'mức tăng thêm (lương, giá)'],
        ['initiate', 'v', 'khởi xướng, bắt đầu'],
        ['meanwhile', 'adv', 'trong lúc đó'],
        ['municipal library', 'n', 'thư viện thành phố'],
        ['offend', 'v', 'xúc phạm, làm phật ý'],
        ['offshore', 'adj', 'ngoài khơi; ở nước ngoài'],
        ['opportunity', 'n', 'cơ hội'],
        ['precede', 'v', 'xảy ra trước, đi trước'],
        ['precipitation', 'n', 'lượng mưa (mưa, tuyết)'],
        ['previously', 'adv', 'trước đây'],
        ['psychological', 'adj', 'thuộc về tâm lý'],
        ['remove', 'v', 'gỡ bỏ, di dời'],
        ['right away', 'phr', 'ngay lập tức'],
        ['ruin', 'v', 'làm hỏng, phá hủy'],
        ['sensitive', 'adj', 'nhạy cảm'],
        ['shrink', 'v', 'co lại, thu hẹp'],
        ['sincere', 'adj', 'chân thành'],
        ['so far', 'phr', 'cho đến nay'],
        ['steady', 'adj', 'ổn định, đều đặn'],
        ['substance', 'n', 'chất, vật chất; ý chính'],
        ['suburbs', 'n', 'vùng ngoại ô'],
        ['sultry', 'adj', 'oi bức, nóng ẩm'],
        ['the authorities', 'n', 'chính quyền, cơ quan chức năng'],
        ['vicious circle', 'n', 'vòng luẩn quẩn'],
      ],
    },
    {
      id: 'vt-s10',
      stage: 10,
      title: 'Stage 10 · Giao tiếp, Thái độ, Đời sống & Giới từ',
      units: '116–130',
      topics: 'Giao tiếp (116–117), Tính cách · Thái độ (118–119), Ứng xử với người khác (120), So sánh (121), Giá trị (122), Giải trí (123–124), Sức khỏe · Làm đẹp (125), Cơ thể · Y tế (126), Ăn uống · Nấu nướng (127–128), Trang phục · Dọn dẹp (129), Giới từ · Trạng từ quan trọng (130)',
      source: SOURCE,
      words: [
        ['acquaintance', 'n', 'người quen'],
        ['amusement park', 'n', 'công viên giải trí'],
        ['apology', 'n', 'lời xin lỗi'],
        ['appetite', 'n', 'sự ngon miệng, cảm giác thèm ăn'],
        ['at least', 'phr', 'ít nhất'],
        ['attitude', 'n', 'thái độ'],
        ['barely', 'adv', 'hầu như không, vừa đủ'],
        ['beverage', 'n', 'đồ uống'],
        ['bleed', 'v', 'chảy máu'],
        ['congratulate', 'v', 'chúc mừng'],
        ['conservative', 'adj', 'bảo thủ, thận trọng'],
        ['conversation', 'n', 'cuộc trò chuyện'],
        ['cover charge', 'n', 'phí vào cửa (nhà hàng, quán nhạc)'],
        ['despite', 'prep', 'mặc dù'],
        ['discrepancy', 'n', 'sự chênh lệch, không khớp'],
        ['disease', 'n', 'bệnh tật'],
        ['distinguish', 'v', 'phân biệt'],
        ['encourage', 'v', 'khuyến khích, động viên'],
        ['generous', 'adj', 'hào phóng, rộng rãi'],
        ['gratitude', 'n', 'lòng biết ơn'],
        ['hangover', 'n', 'cảm giác nôn nao sau khi say'],
        ['hesitate', 'v', 'do dự, ngập ngừng'],
        ['imperative', 'adj', 'cấp thiết, bắt buộc'],
        ['ingredient', 'n', 'nguyên liệu, thành phần'],
        ['intention', 'n', 'ý định'],
        ['intermission', 'n', 'giờ giải lao (buổi diễn)'],
        ['literally', 'adv', 'theo nghĩa đen; thực sự'],
        ['lose weight', 'phr', 'giảm cân'],
        ['mainly', 'adv', 'chủ yếu'],
        ['patient', 'adj', 'kiên nhẫn; (n) bệnh nhân'],
        ['perfume', 'n', 'nước hoa'],
        ['persist in', 'phr', 'kiên trì, khăng khăng'],
        ['polite', 'adj', 'lịch sự'],
        ['reliable', 'adj', 'đáng tin cậy'],
        ['reluctant', 'adj', 'miễn cưỡng, ngần ngại'],
        ['sew', 'v', 'may, khâu'],
        ['similar', 'adj', 'tương tự, giống nhau'],
        ['strict', 'adj', 'nghiêm khắc, chặt chẽ'],
        ['trivial', 'adj', 'tầm thường, không đáng kể'],
        ['warn', 'v', 'cảnh báo'],
      ],
    },
  ];

  // ---------- Bộ từ theo sách của người học (dữ liệu cục bộ của TA.visualDict, không đi kèm Nhịp) ----------
  const BOOK_PREFIX = 'sach-s';
  const BOOK_SOURCE_LABEL = 'Dữ liệu sách bạn tự dựng trên máy (tai-lieu/visual-toeic), không đi kèm Nhịp';
  const pad2 = (n) => String(n).padStart(2, '0');
  const bookIdOf = (stage) => `${BOOK_PREFIX}${pad2(stage)}`;
  const isBookId = (id) => typeof id === 'string' && id.startsWith(BOOK_PREFIX);

  const VD = () => (TA.visualDict && typeof TA.visualDict.current === 'function' ? TA.visualDict.current() : null);
  // Nhãn theo sách (4800 Visual TOEIC, Oxford Picture Dictionary…) do TA.visualDict quyết; thiếu module thì giữ nhãn 4800 cũ
  const VDX = () => (TA.visualDict && typeof TA.visualDict.bookOf === 'function' ? TA.visualDict : null);
  const stageLabelOf = (st, cat) => (VDX() ? VDX().stageLabel(st, cat) : `Stage ${pad2(st)}`);
  // Tên đầy đủ ("Oxford · Phần 2 · Nhà cửa") và nhãn nút ("Nhập Phần"); module cũ thiếu hàm thì giữ cách cũ
  const stageNameOf = (st, cat, title) => (VDX() && VDX().stageName ? VDX().stageName(st, cat) : `${stageLabelOf(st, cat)}${title ? ` · ${title}` : ''}`);
  const importLabelOf = (st, cat) => (VDX() && VDX().importLabel ? VDX().importLabel(st, cat) : 'Nhập Stage');
  const bookTagOf = (w, cat) => (VDX() ? VDX().bookOf(w, cat).tag : '4800-toeic');
  const sourceOf = (w, cat) => (VDX() ? VDX().sourceLine(w, cat) : (w.unit ? `4800 Visual TOEIC · Unit ${w.unit}${w.unitTitle ? ` (${w.unitTitle})` : ''}` : ''));
  const unitOf = (w, cat) => (VDX() ? VDX().unitLabel(w, cat) : (w.unit ? `Unit ${w.unit}` : ''));

  /** Các mục { word, pos } không trùng nhau theo luật sameWord (giữ mục đầu). */
  function uniqueOf(items) {
    const idx = TA.vocab.wordIndex([]);
    const out = [];
    for (const it of items) {
      if (idx.has(it.word, it.pos)) continue;
      idx.add(it);
      out.push(it);
    }
    return out;
  }

  // Mục từ sách theo Stage, dựng một lượt cho mỗi catalog (catalog nạp xong không đổi nữa)
  const BOOK_CACHE = new WeakMap();
  function bookIndex(cat) {
    if (!cat || !Array.isArray(cat.words)) return null;
    if (BOOK_CACHE.has(cat)) return BOOK_CACHE.get(cat);
    const byStage = new Map();
    for (const w of cat.words) {
      const st = Number(w && w.stage);
      if (!Number.isFinite(st) || st <= 0) continue;
      const word = String(w.word || '').replace(/[★*]/g, '').replace(/\s+/g, ' ').trim();
      if (!word) continue;
      if (!byStage.has(st)) byStage.set(st, []);
      byStage.get(st).push({ ...w, word, pos: TA.vocab.normPos(w.pos) });
    }
    const metaByStage = new Map();
    for (const s of Array.isArray(cat.stages) ? cat.stages : []) metaByStage.set(Number(s.stage), s);
    const stages = [...byStage.keys()].sort((a, b) => a - b);
    // Số từ DUY NHẤT mỗi Stage (cùng luật sameWord với stats / nhập): hai mục trùng trong một Stage chỉ nhập thành một thẻ
    const uniqueByStage = new Map();
    for (const [st, ws] of byStage) uniqueByStage.set(st, uniqueOf(ws));
    const built = { byStage, uniqueByStage, metaByStage, stages };
    BOOK_CACHE.set(cat, built);
    return built;
  }

  /** Các bộ theo sách (mỗi Stage có từ trong catalog một bộ; số Stage tuỳ catalog); [] khi chưa có dữ liệu sách. */
  function bookList(cat = VD()) {
    const idx = bookIndex(cat);
    if (!idx) return [];
    return idx.stages.map((st) => {
      const meta = idx.metaByStage.get(st) || {};
      return {
        id: bookIdOf(st),
        stage: st,
        kind: 'book',
        title: stageNameOf(st, cat, meta.title),
        label: stageLabelOf(st, cat),          // tên ngắn riêng từng bộ ("Stage 03", "Oxford · Phần 2") cho câu thông báo
        importLabel: importLabelOf(st, cat),
        subtitle: meta.subtitle || '',
        count: idx.uniqueByStage.get(st).length,
        source: BOOK_SOURCE_LABEL,
      };
    });
  }

  function bookWords(id, cat = VD()) {
    const idx = bookIndex(cat);
    const m = isBookId(id) ? /^sach-s(\d+)$/.exec(id) : null;
    return idx && m ? idx.byStage.get(Number(m[1])) || null : null;
  }

  function list() {
    return PACKS.map((p) => ({
      id: p.id,
      stage: p.stage,
      title: p.title,
      units: p.units,
      topics: p.topics,
      count: p.words.length,
    }));
  }

  function get(id) {
    return PACKS.find((p) => p.id === id) || null;
  }

  /** Các mục { word, pos } DUY NHẤT (luật sameWord) của một bộ, tĩnh hay theo sách; [] khi không có bộ. */
  function wordsOf(id, cat) {
    const pack = get(id);
    if (pack) return uniqueOf(pack.words.map((x) => ({ word: x[0], pos: x[1] })));
    const bw = bookWords(id, cat);
    return bw ? uniqueOf(bw) : [];
  }

  function stats(state, id, cat) {
    const words = wordsOf(id, cat);
    if (!words.length) return { total: 0, existing: 0, remaining: 0 };
    const have = TA.vocab.wordIndex(state && Array.isArray(state.vocab) ? state.vocab : []);
    let existing = 0;
    for (const w of words) if (have.has(w.word, w.pos)) existing += 1;
    return { total: words.length, existing, remaining: words.length - existing };
  }

  /** Giọng IPA chính theo cài đặt phát âm: uk → Anh; au → Anh (không đọc /r/ cuối âm, gần Anh hơn Mỹ); us, ca, rotate → Mỹ. */
  function accentOf(setting) {
    return setting === 'uk' || setting === 'au' ? 'uk' : 'us';
  }

  const shortExample = (dict) => {
    const ex = dict && Array.isArray(dict.examples) ? dict.examples : [];
    if (!ex.length) return '';
    const hit = ex.find((x) => x && x.en && x.en.length <= 160) || ex[0];
    return hit && hit.en ? hit.en : '';
  };

  /**
   * Chuẩn bị danh sách thẻ từ một bộ (id 'vt-sNN' tĩnh hoặc 'sach-sNN' theo sách), mỗi thẻ mang `packId`.
   * - Bộ tĩnh: làm giàu offline từ lõi `TA.dict` (IPA giọng chính/phụ, khối `dict`, ví dụ ngắn đầu tiên nếu có).
   * - Bộ sách: dùng nguyên các ô của sách (nghĩa, từ loại, IPA, ví dụ, cụm từ đi kèm); IPA trống thì lấy từ lõi.
   *   Không nhét khối `dict` vào từng thẻ (hàng nghìn thẻ sẽ phình bộ nhớ trình duyệt): "Tra từ điển" vẫn tra được khi cần.
   *   Bản dịch câu ví dụ và ghi chú đi vào ô "Ghi chú" (thẻ chưa có ô riêng), như nút "Thêm vào sổ" ở Từ điển Hình ảnh.
   * 0 gọi mạng.
   */
  function materialize(id, { core, accent = 'us', today = U.todayISO(), cat } = {}) {
    const D = TA.dict || null;
    const dictCore = core || (D && D.current()) || null;
    const a1 = accent === 'uk' ? 'uk' : 'us';
    const a2 = a1 === 'uk' ? 'us' : 'uk';
    const coreIpa = (word) => {
      if (!dictCore || !D) return { ipa: '', ipa2: '' };
      return { ipa: D.pronOf(word, a1, dictCore)[0] || '', ipa2: D.pronOf(word, a2, dictCore)[0] || '' };
    };

    const pack = get(id);
    if (pack) {
      return pack.words.map(([word, pos, meaning]) => {
        const { ipa, ipa2 } = coreIpa(word);
        let dict = null, example = '';
        if (dictCore && D) {
          dict = D.fromCore(word, pos, { today, core: dictCore });
          example = shortExample(dict);
        }
        return {
          word,
          pos,
          meaning,
          ...(ipa ? { ipa } : {}),
          ...(ipa2 ? { ipa2 } : {}),
          ...(dict ? { dict } : {}),
          ...(example ? { example } : {}),
          tags: ['4800-toeic', id],
          packId: id,
        };
      });
    }

    const bw = bookWords(id, cat);
    if (!bw) return [];
    const bookCat = cat || VD();
    let skippedNoMeaning = 0;
    // Nghĩa trống: lấy định nghĩa tiếng Anh ngắn từ lõi (có nhãn "(EN)"); không có thì bỏ từ (thẻ không nghĩa không vào ôn tập)
    const coreMeaning = (w) => {
      if (!dictCore || !D || typeof D.lookupCore !== 'function') return '';
      const hit = D.lookupCore(w.word, w.pos || '', dictCore);
      const en = hit && hit.senses && hit.senses[0] && hit.senses[0].en;
      const t = String(en || '').replace(/\s+/g, ' ').trim();
      return t ? `(EN) ${t.length > 120 ? `${t.slice(0, 119).trimEnd()}…` : t}` : '';
    };
    // Một thẻ cho mỗi nhóm mục "cùng từ" (luật sameWord) trong Stage: nghĩa của các mục gộp lại, không mất nghĩa thứ hai
    const groupIdx = TA.vocab.wordIndex([]);
    const groups = [];
    for (const w of bw) {
      let g = groupIdx.find(w.word, w.pos);
      if (!g) { g = { word: w.word, pos: w.pos, entries: [] }; groupIdx.add(g); groups.push(g); }
      g.entries.push(w);
    }
    const mergedDuplicates = bw.length - groups.length;
    const senseKey = (t) => U.fold(t).replace(/\s+/g, ' ').trim();
    const out = groups.map((g) => {
      const w = g.entries[0];
      const bookIpa = String(g.entries.map((e) => String(e.ipa || '').trim()).find(Boolean) || '');
      const fb = coreIpa(w.word);   // ipa = giọng chính theo cài đặt, ipa2 = giọng còn lại (từ lõi)
      // IPA của sách là kiểu Mỹ: giọng Mỹ → sách là chính, Anh của lõi là phụ; giọng Anh → Anh của lõi là chính (nếu có), sách là phụ
      let ipa, ipa2;
      if (!bookIpa) { ipa = fb.ipa; ipa2 = fb.ipa2; }
      else if (a1 === 'us') { ipa = bookIpa; ipa2 = fb.ipa2; }
      else { ipa = fb.ipa || bookIpa; ipa2 = ipa === bookIpa ? '' : bookIpa; }
      if (bookIpa && ipa2 === ipa) ipa2 = '';
      // Nghĩa: các nghĩa khác nhau của mọi mục trong nhóm, nối bằng "; " (nghĩa trùng nhau chỉ giữ một)
      const senses = [];
      const seen = new Set();
      for (const e of g.entries) {
        const m = String(e.vi || '').trim() || coreMeaning(e);
        for (const piece of m.split(';')) {
          const t = piece.trim();
          const k = senseKey(t);
          if (!k || seen.has(k)) continue;
          seen.add(k);
          senses.push(t);
        }
      }
      const meaning = senses.join('; ');
      if (!meaning) { skippedNoMeaning += 1; return null; }
      const noteParts = [];
      if (w.exampleVi) noteParts.push(`Dịch VD: ${w.exampleVi}`);
      if (w.note) noteParts.push(w.note);
      const src = sourceOf(w, bookCat);
      if (src) noteParts.push(src);
      // Mục gộp: cụm đi kèm và ghi chú của mục sau, ngắn gọn, ghi rõ Unit nguồn
      for (const e of g.entries.slice(1)) {
        const extra = [];
        if (e.collocation) extra.push(String(e.collocation).trim());
        if (e.note) extra.push(String(e.note).trim());
        if (!extra.length) continue;
        const text = extra.join(' · ');
        noteParts.push(`Nghĩa khác${unitOf(e, bookCat) ? ` (${unitOf(e, bookCat)})` : ''}: ${text.length > 160 ? `${text.slice(0, 159).trimEnd()}…` : text}`);
      }
      // Id các mục sách của nhóm: mặt sau thẻ tìm đúng hình, đúng sách (TA.visualDict.entryForCard)
      const vdRefs = g.entries.map((e) => e.id).filter(Boolean);
      return {
        word: w.word,
        pos: w.pos || '',
        meaning,
        ...(vdRefs.length ? { vdRefs } : {}),
        ...(ipa ? { ipa } : {}),
        ...(ipa2 ? { ipa2 } : {}),
        ...(w.example ? { example: w.example } : {}),
        ...(w.collocation ? { collocations: w.collocation } : {}),
        ...(noteParts.length ? { note: noteParts.join(' · ') } : {}),
        tags: [bookTagOf(w, bookCat), id],
        packId: id,
      };
    }).filter(Boolean);
    out.skippedNoMeaning = skippedNoMeaning;
    out.mergedDuplicates = mergedDuplicates;
    return out;
  }

  /**
   * Bộ theo sách: từ ĐÃ CÓ trong sổ trước khi nhập (thường do sách kia, hay Stage khác tạo) không bị bỏ qua lặng lẽ nữa.
   * Nghĩa của bộ mới được gộp vào thẻ như một nghĩa riêng, kèm dòng nguồn ở ghi chú và id mục sách (vdRefs); lịch ôn giữ
   * nguyên. `before` = các thẻ có trong sổ trước lượt nhập (Set id), để không gộp lại vào thẻ vừa tạo. Gọi trong
   * TA.store.update, sau importRows. Trả { merged: số thẻ có thêm nghĩa, senses: số nghĩa thêm }.
   */
  function mergeSenses(state, items, before, cat = VD()) {
    let merged = 0;
    let senses = 0;
    const idx = TA.vocab.wordIndex((state.vocab || []).filter((v) => before.has(v.id)));
    for (const it of items || []) {
      if (!it || !Array.isArray(it.vdRefs) || !it.meaning) continue;
      const hit = idx.find(it.word, it.pos);
      if (!hit) continue;
      const card = state.vocab.find((v) => v.id === hit.id);
      const entry = cat && TA.visualDict && TA.visualDict.wordById ? TA.visualDict.wordById(it.vdRefs[0], cat) : null;
      const n = TA.vocab.addSense(state, card, {
        vi: it.meaning,
        source: entry ? sourceOf(entry, cat) : '',
        ref: it.vdRefs[0],
        tags: (it.tags || []).slice(0, 1),
      });
      // Các mục còn lại của nhóm: chỉ ghi id (nghĩa đã gộp sẵn trong it.meaning)
      const allRefs = TA.vocab.refsOf([...(card.vdRefs || []), ...it.vdRefs]);
      if (allRefs.length !== (card.vdRefs || []).length) TA.vocab.update(state, card.id, { vdRefs: allRefs });
      if (n) { merged += 1; senses += n; }
    }
    return { merged, senses };
  }

  /** Những dòng trong `items` mà importRows (chế độ bỏ qua) sẽ TẠO MỚI: chưa có trong sổ, không trùng nhau trong lô. */
  function newItems(state, items) {
    const idx = TA.vocab.wordIndex(state && Array.isArray(state.vocab) ? state.vocab : []);
    const out = [];
    for (const it of items || []) {
      if (!it || !TA.vocab.wordKey(it.word) || idx.has(it.word, it.pos)) continue;
      idx.add(it);
      out.push(it);
    }
    return out;
  }

  /**
   * Tách các dòng  mà importRows (chế độ bỏ qua) không tạo mới thành hai loại, để câu thông báo không nói sai:
   * existing = từ đã có sẵn trong sổ; duplicates = mục lặp lại ngay trong lô (cùng từ + loại từ với một mục đứng trước).
   * Gọi TRƯỚC importRows (sau khi nhập, mọi từ của lô đều thành "đã có").
   */
  function skipBreakdown(state, items) {
    const idx = TA.vocab.wordIndex(state && Array.isArray(state.vocab) ? state.vocab : []);
    let existing = 0;
    let duplicates = 0;
    const seen = TA.vocab.wordIndex([]);
    for (const it of items || []) {
      if (!it || !TA.vocab.wordKey(it.word)) continue;
      if (idx.has(it.word, it.pos)) { existing += 1; continue; }
      if (seen.has(it.word, it.pos)) { duplicates += 1; continue; }
      seen.add(it);
    }
    return { existing, duplicates };
  }

  /** Hai đoạn thông báo bỏ qua, tách bạch: từ đã có trong sổ và mục trùng trong Stage (chuỗi rỗng khi bằng 0). */
  function skipNotes(skipped, breakdown) {
    const total = Math.max(0, Number(skipped) || 0);
    const merged = Math.min(total, Math.max(0, Number(breakdown && breakdown.duplicates) || 0));
    const already = total - merged;
    return {
      already: already ? `bỏ qua ${already} từ đã có trong sổ` : '',
      merged: merged ? `gộp ${merged} mục trùng trong Stage` : '',
    };
  }

  /** Số thẻ nhập mới có IPA, có ví dụ (cho câu thông báo trung thực sau khi nhập). */
  function summarize(items) {
    const list = Array.isArray(items) ? items : [];
    return {
      count: list.length,
      withIpa: list.filter((x) => x && x.ipa).length,
      withExample: list.filter((x) => x && x.example).length,
      withMeaning: list.filter((x) => x && x.meaning).length,
    };
  }

  /**
   * Thẻ có thể gỡ của một bộ: do chính bộ này tạo (có `packId`), CHƯA ôn lần nào (TA.srs.isNew) và chưa bị sửa
   * (updatedAt vẫn bằng createdAt, như lúc tạo). Thẻ đã ôn, đã sửa, hay thẻ của người học (kể cả bị gắn nhãn của bộ khi
   * bật "bổ sung từ đã có") không bao giờ bị gỡ. Thẻ nhập từ bản cũ chưa có `packId` thì không nhận ra được nên không gỡ.
   */
  function removalPlan(state, id) {
    const vocab = state && Array.isArray(state.vocab) ? state.vocab : [];
    const mine = vocab.filter((v) => v && v.packId === id);
    const ids = mine
      .filter((v) => TA.srs.isNew(v) && (!v.updatedAt || !v.createdAt || v.updatedAt === v.createdAt))
      .map((v) => v.id);
    return { total: mine.length, removable: ids.length, kept: mine.length - ids.length, ids };
  }

  /** Gỡ các thẻ của removalPlan khỏi `state.vocab` (gọi trong TA.store.update). Trả { removed, kept }. */
  function removePack(state, id) {
    const plan = removalPlan(state, id);
    if (!plan.removable) return { removed: 0, kept: plan.kept };
    const drop = new Set(plan.ids);
    state.vocab = state.vocab.filter((v) => !drop.has(v.id));
    return { removed: plan.removable, kept: plan.kept };
  }

  TA.vocabPacks = {
    PACKS, BOOK_SOURCE_LABEL, list, get, bookList, bookWords, isBookId, stats, materialize, mergeSenses, newItems, skipBreakdown, skipNotes, summarize,
    accentOf, removalPlan, remove: removePack,
  };
})(window.TA);
