// Synthetic TOEIC handout used as GROUND TRUTH for every extraction test (self-written, not ETS content).
// Deliberate "teacher typos" that a faithful extractor must keep: Q106 "then" (for than), Part 6 "recieve".
export const HEADER = {
  center: 'TRUNG TÂM ANH NGỮ ÁNH DƯƠNG · LỚP TOEIC 650+',
  title: 'BÀI TẬP VỀ NHÀ – BUỔI 12 (25/09/2026)',
  note: 'Lưu ý của cô: Làm trong 10 phút, không dùng từ điển. Nhìn phía sau chỗ trống trước khi chọn: cụm danh từ → giới từ; mệnh đề (S + V) → liên từ.',
};

// layout: line = (A)…(D) on one line; grid = two per line; stack = one per line
export const PART5 = {
  title: 'PART 5 — Incomplete Sentences',
  directions: 'Directions: Choose the best answer to complete each sentence.',
  questions: [
    { no: 101, stem: 'The quarterly budget report must be submitted ------- Friday at 5 P.M.', options: ['until', 'within', 'by', 'since'], layout: 'line' },
    { no: 102, stem: 'Ms. Nguyen has worked at the Da Nang branch _____ 2019.', options: ['for', 'during', 'from', 'since'], layout: 'line' },
    { no: 103, stem: '……… the heavy rain, the outdoor product launch went ahead as planned.', options: ['Although', 'Despite', 'Because', 'However'], layout: 'line' },
    { no: 104, stem: 'Please keep your receipt ........ you need to return the item.', options: ['unless', 'so that', 'even though', 'in case'], layout: 'line' },
    { no: 105, stem: 'All employees, ------- part-time staff, must attend the safety training.', options: ['included', 'including', 'include', 'inclusion'], layout: 'grid' },
    { no: 106, stem: 'The new printer is fast, _____ it uses more ink then the old model.', options: ['but', 'so', 'or', 'because'], layout: 'grid' },
    { no: 107, stem: 'Applicants will be contacted ------- their documents have been reviewed.', options: ['as long as', 'as well as', 'as soon as', 'so as to'], layout: 'stack' },
    { no: 108, stem: 'The affiliate office will remain closed _____ the final inspection is complete.', options: ['by', 'until', 'while', 'during'], layout: 'stack' },
  ],
};

export const PART6 = {
  title: 'PART 6 — Text Completion',
  intro: 'Questions 131–134 refer to the following e-mail.',
  head: ['To: All employees', 'From: IT Support Team', 'Date: September 21', 'Subject: Scheduled system upgrade'],
  paras: [
    'On Saturday, September 26, our e-mail server will be [131] ------- to a newer version. The upgrade is expected to take about six hours. During this time, you will not be able to send or recieve messages. [132] -------, the shared calendar and file storage will remain available.',
    'To avoid losing any work, please save all open documents before leaving the office on Friday. [133] -------. If you experience any problems after the upgrade, contact the help desk at extension 4410. We appreciate your [134] ------- as we work to improve our services.',
  ],
  questions: [
    { no: 131, options: ['upgrade', 'upgrading', 'upgraded', 'upgrades'] },
    { no: 132, options: ['However', 'Therefore', 'For instance', 'Otherwise'] },
    { no: 133, options: ['Staff who work remotely should also follow these instructions.', 'The cafeteria menu will change next month.', 'The server was purchased ten years ago.', 'Parking permits must be renewed annually.'] },
    { no: 134, options: ['patient', 'patiently', 'patience', 'patients'] },
  ],
};

export const PART7 = {
  title: 'PART 7 — Reading Comprehension',
  intro: 'Questions 147–149 refer to the following article.',
  headline: 'Riverside Library to Extend Opening Hours',
  paras: [
    'RIVERSIDE (September 18) — Starting next month, the Riverside Public Library will stay open until 9 P.M. on weekdays, two hours later than its current closing time. The change follows a survey in which more than 60 percent of members asked for evening access.',
    '“Many of our members work during the day, so evenings are the only time they can visit,” said head librarian Carla Mendes. “We want the library to be a place that fits into their schedules.”',
    'To support the longer hours, the library will hire four part-time assistants and introduce a self-checkout station near the main entrance. The upgrade is funded by a grant from the Riverside Community Foundation.',
    'The library will also launch a weekly study club for adults preparing for professional certification exams. Sessions will be held every Thursday from 6 P.M. to 8 P.M. in the second-floor reading room. Registration opens on October 1 and is free for all members.',
  ],
  questions: [
    { no: 147, stem: 'Why is the library changing its hours?', options: ['To reduce its operating costs', 'To prepare for a building renovation', 'To respond to requests from members', 'To match the hours of a nearby library'] },
    { no: 148, stem: 'What is NOT mentioned as a change at the library?', options: ['A new café on the first floor', 'Additional part-time staff', 'A self-checkout station', 'A weekly study club'] },
    { no: 149, stem: 'The word “fits” in paragraph 2 is closest in meaning to', options: ['suits', 'repairs', 'exercises', 'equips'] },
  ],
};

export const VOCAB = {
  title: 'TỪ VỰNG BUỔI 12',
  columns: ['Từ', 'Từ loại', 'Phiên âm (IPA)', 'Nghĩa tiếng Việt', 'Ví dụ'],
  rows: [
    ['shipment', 'n', '/ˈʃɪpmənt/', 'lô hàng, chuyến hàng', 'The shipment will arrive at the warehouse on Friday.'],
    ['punctually', 'adv', '/ˈpʌŋktʃuəli/', 'đúng giờ', 'Ms. Park always submits her reports punctually.'],
    ['renovation', 'n', '/ˌrenəˈveɪʃn/', 'sự cải tạo, tu sửa', 'The renovation of the lobby took two weeks.'],
    ['considerable', 'adj', '/kənˈsɪdərəbl/', 'đáng kể', 'Sales have increased by a considerable amount since May.'],
    ['efficient', 'adj', '/ɪˈfɪʃnt/', 'hiệu quả, năng suất', 'The new office layout is more efficient.'],
    ['affiliate', 'n', '/əˈfɪliət/', 'công ty liên kết, chi nhánh', 'Our affiliate in Osaka handles all overseas orders.'],
    ['reimburse', 'v', '/ˌriːɪmˈbɜːs/', 'hoàn trả (chi phí)', 'The company will reimburse your travel expenses.'],
    ['quarterly', 'adj', '/ˈkwɔːtəli/', 'hằng quý', 'The quarterly meeting is held in the main hall.'],
    ['deadline', 'n', '/ˈdedlaɪn/', 'hạn chót', 'The deadline for applications is October 15.'],
    ['in charge of', 'phr', '', 'phụ trách, chịu trách nhiệm', 'Mr. Lee is in charge of the flight arrangements.'],
  ],
};

export const KEY = {
  title: 'ĐÁP ÁN',
  lines: [
    '101 C   102 D   103 B   104 D   105 B   106 A   107 C   108 B',
    '131 C   132 A   133 A   134 C',
    '147 C   148 A   149 A',
  ],
  map: { 101: 'C', 102: 'D', 103: 'B', 104: 'D', 105: 'B', 106: 'A', 107: 'C', 108: 'B', 131: 'C', 132: 'A', 133: 'A', 134: 'C', 147: 'C', 148: 'A', 149: 'A' },
};

export const NOTES = {
  title: 'Ghi chú của cô',
  items: [
    'Câu 103: “Despite” + cụm danh từ; “Although” + mệnh đề. Đừng nhầm!',
    'Câu 134: sau tính từ sở hữu “your” cần một danh từ → patience.',
    'Hạn nộp: thứ Hai, 28/09/2026. Nộp ảnh chụp bài làm qua nhóm lớp.',
    'Học viên cần ôn lại bảng từ loại: danh từ, động từ, tính từ, trạng từ; luyện đọc hiểu mỗi ngày ít nhất 15 phút.',
  ],
};

export const WHITEBOARD = [
  'Part 5 – mẹo nhanh',
  'despite / in spite of + N / V-ing',
  'although / even though + S + V',
  'by + mốc thời gian = hạn chót',
  'until = kéo dài đến mốc',
  'BTVN: sách trang 40, câu 1–20',
  'Nộp: thứ Hai 28/9',
];

export const L = ['A', 'B', 'C', 'D'];
/** Blank written in the handout → app convention "___". */
export const toAppBlank = (s) => s.replace(/\[(\d{3})\]\s*-{3,}/g, '($1) ___').replace(/-{4,}|_{3,}|…+|\.{4,}/g, '___');
