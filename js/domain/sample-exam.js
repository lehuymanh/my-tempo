/**
 * Đề mẫu ngắn cho người chưa có đề nào: 15 câu Reading tự soạn (Part 5, 6, 7) kèm lời giải, để làm quen phòng thi, chấm điểm
 * và Sổ lỗi sai ngay lần đầu mở Nhịp. Câu lấy từ bài mẫu của dự án (content/examples/), không trích từ sách hay đề có bản quyền.
 *
 *   TA.sampleExam.add(state, { sample }) → bài đã có hoặc vừa thêm (thuộc về người học: sửa, xoá như mọi đề khác)
 */
(function (TA) {
  'use strict';

  const KEY = 'nhip-de-mau-1';
  const TITLE = 'Đề mẫu ngắn: Reading';
  const INSTRUCTIONS = 'Đề mẫu tự soạn để làm quen phòng thi, không phải đề ETS và không dùng để ước tính điểm TOEIC.';

  const PASSAGES = [
    { id: "memo", title: "Memo", text: "**To:** All employees\n**From:** Human Resources\n**Subject:** New time-tracking system\n\nStarting next month, all employees will record their working hours in a new online system. The system (131) ___ the paper timesheets that we have used for many years.\n\nTraining sessions will be held in Room 204 on October 20 and 21. Each session lasts about one hour. (132) ___, employees who cannot attend may watch a recorded version on the company intranet.\n\nPlease sign up for a session by October 15. (133) ___. If you have any questions, contact Ms. Rivera in the HR office. We appreciate your (134) ___ during this transition." },
    { id: "email-lich", title: "E-mail và lịch trình", text: "### Văn bản 1: E-mail\n\n**To:** Kenji Sato\n**From:** Laura Mills\n**Subject:** Warehouse visit\n\nDear Mr. Sato,\n\nThank you for agreeing to host our team at your warehouse next week. As discussed, four of us will arrive on Tuesday morning. We would especially like to see the new packing line. I have attached our draft schedule for your review.\n\nBest regards,\nLaura Mills\n\n---\n\n### Văn bản 2: Lịch trình\n\n| Time | Activity | Location |\n| --- | --- | --- |\n| 9:00 A.M. | Welcome and safety briefing | Main office |\n| 10:00 A.M. | Tour of the new packing line | Building B |\n| 11:30 A.M. | Lunch with the logistics team | Staff cafeteria |\n| 1:00 P.M. | Review of delivery routes | Meeting Room 3 |" },
  ];

  const QUESTIONS = [
    { id: "q101", no: 101, part: "5", prompt: "The quarterly report must be submitted ___ Friday at 5 p.m.", options: ["by", "until", "within", "since"], answer: "A", errorType: "grammar", explain: "**by + mốc thời gian** = hạn chót, không muộn hơn mốc đó. *until* diễn tả hành động kéo dài liên tục đến mốc." },
    { id: "q102", no: 102, part: "5", prompt: "Ms. Tran has worked at the Hanoi branch ___ 2019.", options: ["for", "since", "during", "from"], answer: "B", errorType: "grammar", explain: "**since + mốc thời điểm**, dùng với thì hoàn thành. *for* đi với khoảng thời gian." },
    { id: "q103", no: 103, part: "5", prompt: "___ the heavy rain, the outdoor product launch went ahead as planned.", options: ["Although", "Despite", "Because", "However"], answer: "B", errorType: "grammar", explain: "Sau chỗ trống là **cụm danh từ** → giới từ **Despite**. *Although* là liên từ, cần mệnh đề phía sau." },
    { id: "q104", no: 104, part: "5", prompt: "The new printer is fast, ___ it uses more ink than the old model.", options: ["but", "so", "or", "because"], answer: "A", errorType: "vocab", explain: "Hai vế trái ngược (in nhanh nhưng tốn mực hơn) → **but**. *so* chỉ kết quả, *because* chỉ nguyên nhân, *or* chỉ lựa chọn: đều không hợp nghĩa." },
    { id: "q105", no: 105, part: "5", prompt: "Please keep your receipt ___ you need to return the item.", options: ["unless", "in case", "so that", "even though"], answer: "B", errorType: "vocab", explain: "**in case** = phòng khi. *unless* = trừ khi, không hợp nghĩa." },
    { id: "q106", no: 106, part: "5", prompt: "The conference room is located ___ the second floor, next to the elevators.", options: ["in", "at", "on", "by"], answer: "C", errorType: "grammar", explain: "Tầng của toà nhà dùng **on** (*on the second floor*). *in* dùng cho phòng, toà nhà, thành phố; *at* cho một điểm cụ thể (*at the entrance*); *by* = bên cạnh, không đi với số tầng." },
    { id: "q107", no: 107, part: "5", prompt: "Applicants will be contacted ___ their documents have been reviewed.", options: ["as soon as", "as long as", "as well as", "so as to"], answer: "A", errorType: "grammar", explain: "**as soon as + mệnh đề** = ngay khi: xét hồ sơ xong thì liên hệ. *as long as* = miễn là (điều kiện), *as well as* = cũng như (nối hai danh từ), *so as to* + động từ nguyên mẫu, không đi với mệnh đề." },
    { id: "q108", no: 108, part: "5", prompt: "All employees, ___ part-time staff, must attend the safety training.", options: ["including", "included", "include", "inclusion"], answer: "A", errorType: "grammar", explain: "**including** là giới từ (= bao gồm) đứng trước cụm danh từ *part-time staff*. *include* là động từ, *inclusion* là danh từ, *included* là phân từ (đứng sau danh từ: *part-time staff included*): không đứng được trước cụm danh từ ở chỗ trống này." },
    { id: "q131", no: 131, part: "6", passage: "memo", options: ["replace", "will replace", "replacing", "was replaced"], answer: "B", errorType: "grammar", explain: "*Starting next month* → việc sắp xảy ra, cần thì tương lai **will replace**. (D) bị động và quá khứ, sai cả hai." },
    { id: "q132", no: 132, part: "6", passage: "memo", options: ["Therefore", "For example", "Alternatively", "Similarly"], answer: "C", errorType: "reading", explain: "Câu sau đưa ra **cách khác** cho người không dự được buổi đào tạo → **Alternatively**. *Therefore* cần quan hệ nguyên nhân–kết quả." },
    { id: "q133", no: 133, part: "6", passage: "memo", options: ["The link to the sign-up form is attached to this memo.", "The cafeteria will be closed for renovations.", "Paper timesheets were introduced last year.", "Room 204 is the largest meeting room on the floor."], answer: "A", errorType: "reading", explain: "Câu trước nói *sign up for a session* → câu chèn nói tiếp về **cách đăng ký**. (C) mâu thuẫn với *used for many years*." },
    { id: "q134", no: 134, part: "6", passage: "memo", options: ["cooperate", "cooperative", "cooperatively", "cooperation"], answer: "D", errorType: "grammar", explain: "Sau tính từ sở hữu **your** cần danh từ → **cooperation**. *cooperate* là động từ, *cooperative* là tính từ, *cooperatively* là trạng từ." },
    { id: "q176", no: 176, part: "7", passage: "email-lich", prompt: "Why did Ms. Mills write the e-mail?", options: ["To cancel a visit", "To arrange details of a visit", "To request a price list", "To introduce a new employee"], answer: "B", errorType: "reading", explain: "E-mail cảm ơn việc *host our team*, báo số người, ngày đến và gửi kèm lịch → sắp xếp chi tiết chuyến thăm." },
    { id: "q177", no: 177, part: "7", passage: "email-lich", prompt: "Where will the visitors most likely see the new packing line?", options: ["In the main office", "In Meeting Room 3", "In Building B", "In the staff cafeteria"], answer: "C", errorType: "reading", explain: "E-mail nói đoàn muốn xem *the new packing line*; lịch trình ghi *Tour of the new packing line* ở **Building B**." },
    { id: "q178", no: 178, part: "7", passage: "email-lich", prompt: "What is indicated about Ms. Mills's team?", options: ["It will arrive on Tuesday.", "It includes five people.", "It has visited the warehouse before.", "It will stay for two days."], errorType: "reading", answer: "A", explain: "E-mail viết *four of us will arrive on Tuesday morning* → đoàn đến **thứ Ba**. (B) sai vì đoàn có bốn người; (C) và (D) không được nhắc tới." },
  ];

  const find = (state) => state.exercises.find((e) => e.sampleKey === KEY) || null;

  function add(state, { sample = false, date = '' } = {}) {
    const had = find(state);
    if (had) return had;
    const copy = (v) => JSON.parse(JSON.stringify(v));
    const ex = TA.exercises.add(state, { title: TITLE, kind: 'mock', scope: 'R', total: QUESTIONS.length, date });
    Object.assign(ex, { sampleKey: KEY, instructions: INSTRUCTIONS, questions: copy(QUESTIONS), passages: copy(PASSAGES), exam: { timing: { reading: Math.ceil((75 * QUESTIONS.length) / 100) } } });
    if (sample) ex.sample = true;
    return ex;
  }

  TA.sampleExam = { KEY, COUNT: QUESTIONS.length, add, find };
})(window.TA);
