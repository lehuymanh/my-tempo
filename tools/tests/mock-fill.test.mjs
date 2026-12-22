/**
 * `mock fill` mở rộng (docs/luu-tru/ke-hoach-v3.md mục 0.2 việc 2; docs/agent/de-thi.md mục 4): lời thoại Part 3–4 từ bản lời thoại (khối
 * "Questions 32-34 refer to the following conversation." rồi các lượt nói; mỗi câu của khối nhận cùng một `transcript`), và đoạn kép,
 * đoạn ba Part 7 tách bằng tiêu đề "### Văn bản 1", "### Văn bản 2" (một passage, đúng quy ước schema). Kiểm: bộ phân tích thuần
 * (parseConversation, parsePassagesReport), fillMock (gán, cảnh báo và không gán khi mơ hồ, không ghi đè), lệnh trên bản sao tạm của dự án
 * (validate 0 lỗi 0 lưu ý, verify không báo nhầm) và công cụ MCP nhip_fill_mock. Chữ trong test là chữ tự soạn, không chép đề thật.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import * as M from '../lib/mock.mjs';
import { writeZip } from '../lib/zip.mjs';
import { tmpDir, tmpProject, cliAt, silentWav, tinyPdf, keyText, readJSON } from './mock-env.mjs';
import { loadDomain } from '../lib/domain-loader.mjs';

const TA = loadDomain(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/toeic.js', 'js/domain/exam.js']);
const partOfNo = (n) => TA.toeic.partOfNo(n);
const clone = (o) => JSON.parse(JSON.stringify(o));

function mkRoot() {
  const dir = tmpDir('nhip-mock-fill-');
  for (const d of ['content/sessions', 'content/_inbox', 'tai-lieu', 'src']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  return { dir, root: dir, src: path.join(dir, 'src'), rm: () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) };
}
const sessionOf = (env, id) => readJSON(path.join(env.root, 'content', 'sessions', id, 'session.json'));

/** Đề đủ 200 câu khung (có PDF làm đề in như đề thật) và các hàm gọi tiện. */
function fullExam(env, { parts = 'full', key = true, ...extra } = {}) {
  const pdf = path.join(env.src, 'de.pdf');
  fs.writeFileSync(pdf, tinyPdf());
  const from = parts === 'R' ? 101 : 1;
  const r = M.createMock({ root: env.root, date: '2026-10-12', title: 'Đề thử', parts, pdf, ...(key ? { key: keyText(from, parts === 'L' ? 100 : 200, { partOfNo }) } : {}), ...extra });
  const get = () => sessionOf(env, r.sessionId).exercises[0];
  const q = (no) => get().questions.find((x) => x.no === no);
  const fill = (text, more = {}) => M.fillMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, text, ...more });
  return { r, get, q, fill, jf: path.join(env.root, 'content', 'sessions', r.sessionId, 'session.json') };
}

// ---------- Bản lời thoại tự soạn ----------
const DIRECTIONS_3 = 'Directions: You will hear some conversations between two or more people. You will be asked to answer three questions about what the speakers say in each conversation. Select the best response to each question and mark the letter (A), (B), (C), or (D) on your answer sheet. The conversations will not be printed in your test book and will be spoken only one time.';
const DIRECTIONS_4 = 'Directions: You will hear some talks given by a single speaker. You will be asked to answer three questions about what the speaker says in each talk. Select the best response to each question and mark the letter (A), (B), (C), or (D) on your answer sheet. The talks will not be printed in your test book and will be spoken only one time.';

const T32 = [
  "M-Au: Hi, Daniel. Did you get a chance to look at the catering quotes for the client dinner?",
  "W-Br: I did. The quote from Harbor Kitchen is the lowest, but they can't deliver before six o'clock.",
  "M-Au: That's too late. What about the other company?",
  'W-Br: Green Table can come at five. Could you call them this afternoon?',
  "M-Au: Sure, I'll do that right after lunch.",
];
const T41 = ['W-Am: Good morning, and welcome to the team.', "M-Cn: Thanks. I'm glad to be here.", "W-Br: Let me show you around. Here's the break room.", 'M-Au: And the supply closet is next door.'];
const T71 = 'W-Am: Attention, shoppers. Our store will close in fifteen minutes. Please bring your items to the register.';

/** Bản lời thoại như lệnh read in ra từ PDF: lượt nói bị ngắt dòng, số trang, hướng dẫn, dòng đề không kèm lựa chọn. */
const SCRIPT_MD = [
  '# Audio script', 'PART 3', DIRECTIONS_3, '',
  'Questions 32 through 34 refer to the following conversation.',
  'M-Au: Hi, Daniel. Did you get a chance to look at the', 'catering quotes for the client dinner?',
  "W-Br: I did. The quote from Harbor Kitchen is the lowest, but they can't", "deliver before six o'clock.", '', '17',
  ...T32.slice(2),
  '32. What are the speakers discussing?', '33. What problem does the woman mention?', '34. What will the man do next?', '',
  'Questions 41 through 43 refer to the following conversation with three speakers.', ...T41,
  'GO ON TO THE NEXT PAGE',
  'PART 4', DIRECTIONS_4,
  'Questions 71 through 73 refer to the following announcement.', 'W-Am: Attention, shoppers. Our store will close in', 'fifteen minutes. Please bring your items', 'to the register.',
  'Questions 74 through 76 refer to the following telephone message.', 'M-Au: Hello, this is Ben from the front desk.', 'Please call me back.',
].join('\n');

// ---------- parseConversation ----------
test('parseConversation: nhãn người nói (M, W, M-Au, M1, Man, Woman 2, Speaker A, tên riêng, Ms. Lee); lượt bị ngắt dòng nối lại; bỏ số trang, dòng trống, dấu nhấn của read; dòng đầu không có nhãn thì không phải lời thoại', () => {
  const p = (s) => clone(M.parseConversation(s));
  assert.deepEqual(p('M: Hi.\nW: Hello.'), { lines: ['M: Hi.', 'W: Hello.'], turns: 2, speakers: ['M', 'W'], labeled: true });
  for (const label of ['M', 'W', 'M-Au', 'W-Br', 'M-Cn', 'W-Am', 'M1', 'W 2', 'Man', 'Woman', 'Woman 2', 'Men', 'Speaker A', 'Speaker 1', 'Tom', 'Ms. Lee', 'Dr. Park Min', 'Customer', 'Mary Ann']) {
    assert.equal(p(`${label}: Hello there.`).labeled, true, label);
    assert.deepEqual(p(`${label}: Hello there.`).speakers, [label]);
  }
  // "M:Hi" không có dấu cách: nhận với nhãn kiểu đề thi (M, W, M-Au, Speaker A), không nhận với tên riêng
  assert.deepEqual(p('M:Hi.\nW-Br:Hello.\nSpeaker B:Fine.').lines, ['M:Hi.', 'W-Br:Hello.', 'Speaker B:Fine.']);
  assert.equal(p('Tom:Hi.').labeled, false);
  // không phải nhãn: chữ thường đứng đầu, câu thường có dấu hai chấm, giờ, địa chỉ, số câu, quá ba từ
  for (const text of ['note that: hello', 'Meeting at 9:30 am tomorrow', 'https://example.com: x', 'Please note that: we close', 'Questions 32 through 34 refer to the following conversation.', 'one two three four five six: x', 'Hello']) {
    assert.equal(p(text).labeled, false, text);
  }
  assert.deepEqual(p('Hello.\nM: Hi.'), { lines: ['Hello.', 'M: Hi.'], turns: 0, speakers: [], labeled: false }, 'dòng đầu không có nhãn');
  assert.deepEqual(p('  \n\n'), { lines: [], turns: 0, speakers: [], labeled: false });
  assert.equal(M.parseConversation(undefined).labeled, false);
  // ngắt dòng của bản in: nối bằng một dấu cách; sau gạch nối cuối dòng thì nối liền; chữ giữ nguyên
  assert.deepEqual(p('M-Au: Did you get a chance to look at the\ncatering quotes   for the client dinner?\nW-Br: Yes.\nI sent the full-\ntime schedule and the deliv-\nery list.').lines, [
    'M-Au: Did you get a chance to look at the catering quotes for the client dinner?',
    'W-Br: Yes. I sent the full-time schedule and the deliv-ery list.',
  ]);
  // số trang, đường kẻ, dòng trống bỏ; gạch đầu dòng, dấu nhấn (đậm, gạch chân) của read bỏ; nhãn ở dạng đậm vẫn là nhãn
  assert.deepEqual(p('- **M:** Hi.\n\n17\n- 18 -\nPage 19\n---\n> **W:** <u>Hello</u>.\nTrang 20\nHow are you?').lines, ['M: Hi.', 'W: Hello. How are you?']);
  // nhãn trên một dòng riêng: chữ ở dòng sau thuộc lượt đó
  assert.deepEqual(p('M:\nHello there.\nW: Hi.').lines, ['M: Hello there.', 'W: Hi.']);
  // một người nói (Part 4): nhiều dòng thành một lượt
  assert.deepEqual(p('W-Am: Attention, shoppers.\n\nOur store will close soon.').lines, ['W-Am: Attention, shoppers. Our store will close soon.']);
  // mọi lượt đều được giữ nguyên chữ (không sửa lỗi của bản lời thoại)
  assert.deepEqual(p("M: i dont know\nW: Me neither , sorry").lines, ['M: i dont know', 'W: Me neither , sorry']);
});

// ---------- parsePassagesReport: khối lời thoại, tiêu đề Văn bản k ----------
test('parsePassagesReport: khối Part 3–4 (cả "and graphic", tiêu đề mở bằng ##) là nhóm có chữ; đoạn kép dựng theo quy ước schema, tiêu đề sai thì splitProblem', () => {
  const rep = M.parsePassagesReport(SCRIPT_MD);
  assert.deepEqual(rep.groups.map((g) => [g.from, g.to, g.what]), [[32, 34, 'conversation'], [41, 43, 'conversation with three speakers'], [71, 73, 'announcement'], [74, 76, 'telephone message']]);
  assert.ok(!rep.groups[0].text.includes('Directions') && !rep.groups[0].text.includes('What are the speakers discussing'), 'hướng dẫn, dòng đề không dính vào lời thoại');
  assert.ok(rep.groups.every((g) => !g.parts && !g.splitProblem), 'không có tiêu đề Văn bản: không tách');
  const heading = M.parsePassagesReport('## Questions 32-34 refer to the following conversation.\nM: Hi.\n### Questions 35–37 refer to the following talk.\nW: Hello.');
  assert.deepEqual(heading.groups.map((g) => [g.from, g.to, g.what, g.text]), [[32, 34, 'conversation', 'M: Hi.'], [35, 37, 'talk', 'W: Hello.']]);

  const two = M.parsePassagesReport([
    'Questions 176-180 refer to the following e-mail and invoice.',
    '### Văn bản 1: E-mail', 'To: Kenji Sato', 'Dear Mr. Sato,', '', 'Thank you.', '',
    '---', '## VĂN BẢN 2 - Invoice', '', '| Item | Qty |', '| --- | --- |', '| Chairs | 4 |',
    '176. Why did she write? (A) a (B) b (C) c (D) d',
  ].join('\n')).groups[0];
  assert.equal(two.text, '### Văn bản 1: E-mail\n\nTo: Kenji Sato\nDear Mr. Sato,\n\nThank you.\n\n---\n\n### Văn bản 2: Invoice\n\n| Item | Qty |\n| --- | --- |\n| Chairs | 4 |');
  assert.deepEqual(clone(two.parts), [{ n: 1, title: 'E-mail', chars: 41 }, { n: 2, title: 'Invoice', chars: 43 }]);
  assert.equal(two.chars, two.text.length);
  // chạy lại trên chữ đã dựng: cùng chữ (đường kẻ tự đặt không nhân đôi)
  assert.equal(M.parsePassagesReport(`Questions 176-180 refer to the following e-mail and invoice.\n${two.text}\n`).groups[0].text, two.text);
  // không có tiêu đề: giữ chữ như trước, không parts
  const plain = M.parsePassagesReport('Questions 176-180 refer to the following e-mail and invoice.\nDear Mr. Sato.\n---\nInvoice 12').groups[0];
  assert.deepEqual([plain.parts, plain.splitProblem, plain.text], [undefined, undefined, 'Dear Mr. Sato.\n---\nInvoice 12']);
  // tiêu đề sai: không đoán chỗ tách, giữ chữ gốc
  const bad = (body) => M.parsePassagesReport(`Questions 176-180 refer to the following e-mail and invoice.\n${body}`).groups[0];
  assert.match(bad('### Văn bản 1: E-mail\nText.').splitProblem, /chỉ có một tiêu đề "### Văn bản 1"/);
  assert.match(bad('### Văn bản 1\nA.\n### Văn bản 3\nB.').splitProblem, /phải đánh số 1, 2, 3… liên tục theo thứ tự \(đang có 1, 3\)/);
  assert.match(bad('### Văn bản 2\nA.\n### Văn bản 1\nB.').splitProblem, /đang có 2, 1/);
  assert.match(bad('### Văn bản 1\nA.\n### Văn bản 1\nB.').splitProblem, /đang có 1, 1/);
  assert.match(bad('Chữ đứng trước tiêu đề.\n### Văn bản 1\nA.\n### Văn bản 2\nB.').splitProblem, /có chữ trước "### Văn bản 1" \("Chữ đứng trước tiêu đề\."\)/);
  assert.match(bad('### Văn bản 1\n### Văn bản 2\nB.').splitProblem, /"### Văn bản 1" không có chữ/);
  assert.match(bad('### Văn bản 1\nA.\n### Văn bản 2').splitProblem, /"### Văn bản 2" không có chữ/);
  assert.equal(bad('### Văn bản 1\nA.\n### Văn bản 3\nB.').text, '### Văn bản 1\nA.\n### Văn bản 3\nB.', 'sai thì giữ chữ gốc');
});

test('parseConversation { monologue }: bài nói không nhãn là lời một người nói, mỗi đoạn (ngăn bởi dòng trống) một dòng, dòng bị ngắt nối lại; có nhãn ở dòng đầu thì như hội thoại; nhãn lẫn ở dòng sau thì không chắc; không bật monologue thì không nhận', () => {
  const p = (s, o) => clone(M.parseConversation(s, o));
  const talk = 'Good morning, everyone. Today we will review the\nsafety rules for the new full-\ntime staff.\n\nFirst, please wear your badge at all times.\n\n17\n\n- Second, report any spill to a supervisor.\n---\n\n\nThank you.';
  assert.deepEqual(p(talk, { monologue: true }), {
    lines: ['Good morning, everyone. Today we will review the safety rules for the new full-time staff.', 'First, please wear your badge at all times.', 'Second, report any spill to a supervisor.', 'Thank you.'],
    turns: 4, speakers: [], labeled: false, monologue: true,
  });
  // không bật monologue: như trước (dòng đầu không nhãn thì không phải lời thoại, lines là các dòng có chữ)
  const plain = p(talk);
  assert.deepEqual([plain.labeled, plain.turns, plain.monologue, plain.lines.length], [false, 0, undefined, 6]);
  // một đoạn nhiều dòng ngắt: một dòng; không có dòng trống nào: cả khối một đoạn
  assert.deepEqual(p('Attention, shoppers.\nOur store will close\nin fifteen minutes.', { monologue: true }).lines, ['Attention, shoppers. Our store will close in fifteen minutes.']);
  // dòng đầu có nhãn: như hội thoại (labeled), dù bật monologue; đoạn sau không nhãn nối vào lượt trước như cũ
  assert.deepEqual(p('W-Am: Attention, shoppers.\n\nOur store will close soon.', { monologue: true }), { lines: ['W-Am: Attention, shoppers. Our store will close soon.'], turns: 1, speakers: ['W-Am'], labeled: true });
  // dòng đầu không nhãn mà dòng sau có nhãn: chữ lạ lẫn vào hoặc không phải bản lời thoại, không chắc: không nhận
  for (const text of ['Track 40\nW-Am: Attention, shoppers.', 'Good morning.\n\nTom: Welcome.', 'Good morning.\n\nWhat is the talk about?\n(A) A sale\n(B) A closing']) {
    const r = p(text, { monologue: true });
    assert.deepEqual([r.labeled, r.monologue, r.turns], [false, undefined, 0], text);
  }
  // trống, chỉ số trang: không có gì để nhận
  for (const text of ['', '  \n\n', '17\n---']) assert.deepEqual(p(text, { monologue: true }), { lines: [], turns: 0, speakers: [], labeled: false }, JSON.stringify(text));
  // dấu nhấn của read bỏ, chữ giữ nguyên (cả lỗi của bản lời thoại)
  assert.deepEqual(p('**Good** morning , everyone.\n\n<u>i dont</u> know', { monologue: true }).lines, ['Good morning , everyone.', 'i dont know']);
});

test('parsePassagesReport: chữ dính liền câu tiêu đề trên cùng dòng ("…conversation. M: Hello…", dòng in đậm của DOCX) là dòng đầu của khối, loại khối (what) không lẫn chữ; chú thích (Track 40), Page 17 thì bỏ', () => {
  const rep = M.parsePassagesReport([
    'Questions 32 through 34 refer to the following conversation. M-Au: Hi, Daniel.',
    'W-Br: Hello.',
    '**Questions 35 through 37 refer to the following conversation and graphic.** M: Which room?',
    'W: Room two.',
    'Questions 71-73 refer to the following talk: Good morning, everyone.',
    'Please take a seat.',
    'Questions 74-76 refer to the following telephone message. (Track 40)',
    'Hello, this is Ben.',
    'Questions 77-79 refer to the following advertisement. Page 17',
    'Visit our store.',
    'Questions 89-91 refer to the following report. 18',
    'Sales rose.',
    'Questions 80-82 refer to the following excerpt from a meeting.   ',
    '',
    'Welcome back.',
    'Questions 83-85 refer to the following announcement',
    'Attention, shoppers.',
    'Questions 86-88 refer to this talk. Welcome.',
    'Hello.',
  ].join('\n'));
  assert.deepEqual(rep.groups.map((g) => [g.from, g.to, g.what, g.text]), [
    [32, 34, 'conversation', 'M-Au: Hi, Daniel.\nW-Br: Hello.'],
    [35, 37, 'conversation and graphic', 'M: Which room?\nW: Room two.'],
    [71, 73, 'talk', 'Good morning, everyone.\nPlease take a seat.'],
    [74, 76, 'telephone message', 'Hello, this is Ben.'],
    [77, 79, 'advertisement', 'Visit our store.'],
    [89, 91, 'report', 'Sales rose.'],
    [80, 82, 'excerpt from a meeting', 'Welcome back.'],
    [83, 85, 'announcement', 'Attention, shoppers.'],
    [86, 88, '', 'Hello.'],
  ]);
  // dòng trống ngay sau tiêu đề dính chữ: ranh giới đoạn (DOCX: mỗi đoạn một dòng)
  const para = M.parsePassagesReport('Questions 71-73 refer to the following talk. Good morning.\n\nSecond paragraph.\n\nThird.').groups[0];
  assert.equal(para.text, 'Good morning.\n\nSecond paragraph.\n\nThird.');
  // tiêu đề sạch như trước (không chữ dính liền): không đổi gì
  const clean = M.parsePassagesReport('Questions 71-73 refer to the following talk.\nGood morning.').groups[0];
  assert.deepEqual([clean.what, clean.text], ['talk', 'Good morning.']);
  // Part 7 cũng nhận chữ dính liền (dòng đầu của đoạn) và vẫn tách đoạn kép theo tiêu đề Văn bản
  const p7 = M.parsePassagesReport('Questions 147-148 refer to the following text-message chain. Hi Anna, are you free?\nYes, at noon.').groups[0];
  assert.deepEqual([p7.what, p7.text], ['text-message chain', 'Hi Anna, are you free?\nYes, at noon.']);
});

// ---------- fillMock: lời thoại Part 3–4 ----------
test('mock fill: Part 3 hai người, Part 3 ba người, Part 4 bài nói (announcement, telephone message) → transcript của từng câu trong khối, mỗi lượt một dòng; không đụng prompt, options, đáp án, đoạn; dryRun không ghi', () => {
  const env = mkRoot();
  try {
    const { r, get, q, fill, jf } = fullExam(env);
    const before = fs.readFileSync(jf, 'utf8');
    const dry = fill(SCRIPT_MD, { dryRun: true });
    assert.deepEqual([dry.scripted, dry.dryRun, dry.filled, dry.transcribed, dry.passages, dry.assigned], [[32, 33, 34, 41, 42, 43, 71, 72, 73, 74, 75, 76], true, [], [], [], []]);
    assert.equal(fs.readFileSync(jf, 'utf8'), before, 'dryRun không ghi');
    const res = fill(SCRIPT_MD);
    assert.deepEqual(res.scripted, [32, 33, 34, 41, 42, 43, 71, 72, 73, 74, 75, 76]);
    assert.deepEqual(res.dialogues.map((d) => [d.part, d.from, d.to, d.nos.length, d.turns, d.speakers, d.status]), [
      ['3', 32, 34, 3, 5, ['M-Au', 'W-Br'], 'new'],
      ['3', 41, 43, 3, 4, ['W-Am', 'M-Cn', 'W-Br', 'M-Au'], 'new'],
      ['4', 71, 73, 3, 1, ['W-Am'], 'new'],
      ['4', 74, 76, 3, 1, ['M-Au'], 'new'],
    ]);
    assert.equal(res.blocks, 4, 'bốn khối lời thoại đọc được, không có khối câu hỏi');
    assert.deepEqual(res.dialogues.map((d) => d.last), [T32.at(-1), T41.at(-1), `…${T71.slice(-89)}`, 'M-Au: Hello, this is Ben from the front desk. Please call me back.'], 'last: đuôi (≤ 90 ký tự) của lượt cuối từng khối, chỗ chữ lạ của trang dễ bị nối vào');
    assert.deepEqual(res.skipped, []);
    // mỗi lượt một dòng, chữ nguyên văn (ngắt dòng của bản in nối lại, số trang, dòng đề, hướng dẫn bỏ)
    const want32 = T32.join('\n');
    for (const no of [32, 33, 34]) assert.equal(q(no).transcript, want32, `câu ${no}`);
    assert.deepEqual([41, 42, 43].map((no) => q(no).transcript), [T41.join('\n'), T41.join('\n'), T41.join('\n')]);
    assert.equal(q(72).transcript, T71, 'bài nói một người: ba dòng ngắt thành một lượt');
    assert.equal(q(76).transcript, 'M-Au: Hello, this is Ben from the front desk. Please call me back.');
    assert.ok(!('transcript' in q(35)) && !('transcript' in q(44)) && !('transcript' in q(77)), 'câu ngoài khối để nguyên');
    // không đụng prompt, options, đáp án, đoạn; thứ tự khoá như createMock; chữ lời thoại là khoá cuối
    const after = get();
    assert.deepEqual(after.questions.map((x) => x.answer), clone(JSON.parse(before).exercises[0].questions.map((x) => x.answer)), 'không đụng đáp án');
    assert.deepEqual(Object.keys(q(32)), ['id', 'no', 'part', 'choices', 'answer', 'answerSource', 'transcript']);
    assert.deepEqual([q(32).prompt, q(32).options, q(32).passage, after.passages], [undefined, undefined, undefined, undefined], 'lời thoại không vào passage (text hiện trước khi trả lời), không tạo đoạn rỗng');
    assert.equal(after.questions.filter((x) => x.transcript).length, 12);
    // lời thoại Part 3–4 không phải lời đọc Part 1–2: transcribed chỉ cho Part 1–2
    assert.deepEqual(res.transcribed, []);
    // kết quả có mặt cho ghi chú: câu Part 3–4 còn lại chưa có lời thoại (khối thiếu) được liệt kê, không bịa
    assert.ok(res.notes.some((n) => /^Part 3–4: câu 35–40, 44–70, 77–100 chưa có lời thoại/.test(n)), res.notes.join(' | '));
    assert.ok(!res.notes.some((n) => /đồ hoạ/.test(n)));
    // chạy lại: giữ nguyên, lý do ở skipped, không báo thành công giả
    const again = fill(SCRIPT_MD);
    assert.deepEqual([again.scripted, again.dialogues, again.assigned], [[], [], []]);
    assert.equal(again.skipped.length, 12);
    assert.match(again.skipped[0].why, /đã có lời thoại \(transcript; giữ nguyên, thay bằng --overwrite khi người học yêu cầu\)/);
    assert.equal(r.count, 200);
  } finally { env.rm(); }
});

test('mock fill: một bản lời thoại có cả Part 1–2 (khối (A)–(D)) lẫn Part 3–4 (khối hội thoại): mỗi phần vào đúng chỗ, không lẫn nhau', () => {
  const env = mkRoot();
  try {
    const { q, fill } = fullExam(env, { parts: 'L' });
    const md = [
      'PART 1', '1. (A) The man is planting a tree.', '(B) The man is carrying some pots.', '(C) The man is watering some plants.', '(D) The man is sweeping the floor.',
      'PART 2', '7. Where is the meeting?', '(A) In the lobby.', '(B) At nine.', '(C) Yes, I did.',
      'PART 3', 'Questions 32 through 34 refer to the following conversation.', ...T32.slice(0, 2),
      'PART 4', 'Questions 71 through 73 refer to the following talk.', T71,
    ].join('\n');
    const res = fill(md);
    assert.deepEqual([res.transcribed, res.scripted, res.filled], [[1, 7], [32, 33, 34, 71, 72, 73], []]);
    assert.equal(q(7).transcript, 'Where is the meeting?\n(A) In the lobby.\n(B) At nine.\n(C) Yes, I did.');
    assert.equal(q(34).transcript, T32.slice(0, 2).join('\n'), 'hai lượt đầu, không lẫn khối Part 2 phía trên');
    assert.equal(q(73).transcript, T71);
    assert.ok(!('prompt' in q(32)) && !('options' in q(32)) && !('options' in q(1)));
  } finally { env.rm(); }
});

/** DOCX tối thiểu: mỗi mục là một đoạn; { b: true } là chữ đậm (nhãn người nói, dòng "Questions …" đậm như bản lời thoại thật). */
function miniDocx(paragraphs) {
  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const run = (t, b) => `<w:r>${b ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
  const body = paragraphs.map((runs) => `<w:p>${[].concat(runs).map((r) => (typeof r === 'string' ? run(r) : run(r.t, r.b))).join('')}</w:p>`).join('');
  return writeZip([
    { name: '[Content_Types].xml', data: `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>` },
    { name: '_rels/.rels', data: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: 'word/document.xml', data: `${XML}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>` },
  ]);
}

test('mock fill: bản lời thoại là tệp DOCX (nhãn người nói và dòng "Questions …" in đậm) đọc thẳng bằng file: dấu đậm của read không lọt vào lời thoại', () => {
  const env = mkRoot();
  try {
    const { q, fill } = fullExam(env, { parts: 'L' });
    const turn = (label, text) => [{ t: `${label}:`, b: true }, ` ${text}`];
    const docx = path.join(env.src, 'loi-thoai.docx');
    fs.writeFileSync(docx, miniDocx([
      [{ t: 'PART 3', b: true }], ['Directions: You will hear some conversations between two or more people. Select the best response to each question and mark the letter (A), (B), (C), or (D) on your answer sheet.'],
      [{ t: 'Questions 32 through 34 refer to the following conversation.', b: true }],
      turn('M-Au', 'Hi, Daniel. Did you get a chance to look at the catering quotes?'), turn('W-Br', "I did. They can't deliver before six o'clock."), turn('M-Au', 'That is too late.'),
      [{ t: 'Questions 71 through 73 refer to the following announcement.', b: true }],
      turn('W-Am', 'Attention, shoppers. Our store will close in fifteen minutes.'),
    ]));
    const res = fill(undefined, { file: docx, text: undefined });
    assert.deepEqual([res.scripted, res.dialogues.map((d) => [d.from, d.turns])], [[32, 33, 34, 71, 72, 73], [[32, 3], [71, 1]]]);
    assert.equal(q(33).transcript, "M-Au: Hi, Daniel. Did you get a chance to look at the catering quotes?\nW-Br: I did. They can't deliver before six o'clock.\nM-Au: That is too late.");
    assert.ok(!/\*\*/.test(q(72).transcript), q(72).transcript);
    assert.equal(q(72).transcript, 'W-Am: Attention, shoppers. Our store will close in fifteen minutes.');
    assert.ok(res.notes.some((n) => /đã đọc loi-thoai\.docx bằng read/.test(n)));
  } finally { env.rm(); }
});

test('mock fill: tiêu đề "refer to the following …" đủ kiểu (talk, announcement, broadcast, excerpt from a meeting, with three speakers, and graphic); nhãn người nói đủ kiểu (M:, W:, Man:, Woman:, tên riêng); khối kèm đồ hoạ thì nhắc kiểm tra', () => {
  const env = mkRoot();
  try {
    const { q, fill } = fullExam(env);
    const md = [
      'Questions 35 through 37 refer to the following conversation.', 'M: Hi, Anna.', 'W: Hello, Tom.', 'M: Ready for the demo?',
      'Questions 38 to 40 refer to the following conversation and graphic.', 'Man: Where is the room?', 'Woman: Floor three, next to the lobby.', 'Man: Thanks.',
      'Question 41 and 42 refer to the following conversation.', 'Tom: Is the printer fixed?', 'Anna: Not yet.',
      'Questions 71-73 refer to the following talk.', 'Anna: Good morning, everyone.',
      'Questions 74–76 refer to the following excerpt from a meeting.', 'M: Let us begin.',
      'Questions 77 – 79 refer to the following broadcast.', 'W: And now the news.',
    ].join('\n');
    const res = fill(md);
    assert.deepEqual(res.dialogues.map((d) => [d.from, d.to, d.turns]), [[35, 37, 3], [38, 40, 3], [41, 42, 2], [71, 73, 1], [74, 76, 1], [77, 79, 1]]);
    assert.equal(q(38).transcript, 'Man: Where is the room?\nWoman: Floor three, next to the lobby.\nMan: Thanks.');
    assert.equal(q(42).transcript, 'Tom: Is the printer fixed?\nAnna: Not yet.');
    assert.equal(q(79).transcript, 'W: And now the news.');
    const g = res.notes.filter((n) => /đồ hoạ/.test(n));
    assert.equal(g.length, 1);
    assert.match(g[0], /^câu 38–40 \(conversation and graphic\): khối kèm đồ hoạ; lời thoại lấy từ các lượt có nhãn người nói/);
  } finally { env.rm(); }
});

test('mock fill: lời thoại mơ hồ → cảnh báo và không gán (số câu không khớp đề, khác Part, quá dài, đoạn nghe lệch, khối thiếu, không có nhãn người nói, quá 4000 ký tự); khối ngoài đề bỏ qua lặng lẽ', () => {
  const env = mkRoot();
  try {
    const { q, get, fill } = fullExam(env, { parts: 'L' });
    const none = (md, re) => {
      const res = fill(md);
      assert.deepEqual([res.scripted, res.dialogues], [[], []], md.slice(0, 70));
      assert.ok(res.notes.some((n) => re.test(n)), `${re}: ${res.notes.join(' | ')}`);
      return res;
    };
    // số câu không khớp đề: câu 101 không có trong đề nghe 1–100
    none('Questions 99 through 101 refer to the following talk.\nW: Hello.', /câu 99–101 \(dòng 1\): câu 101 không có trong bài \(số câu không khớp đề\); không gán lời thoại/);
    // nhóm trải qua hai Part (69–70 là Part 3, 71 là Part 4)
    none('Questions 69 through 71 refer to the following conversation.\nW: Hello.', /nhóm trải qua nhiều Part \(3, 4\); không gán lời thoại/);
    // khối dài quá (gõ nhầm số câu)
    none('Questions 32 through 37 refer to the following conversation.\nM: Hi.\nW: Hello.', /khối dài 6 câu .*không gán lời thoại/);
    // khối thiếu: dòng "Questions … refer to" không kèm lời thoại (hoặc chỉ kèm dòng đề, hướng dẫn)
    none('Questions 32 through 34 refer to the following conversation.\nQuestions 35 through 37 refer to the following conversation.\n32. What is it?\n(A) a (B) b (C) c (D) d', /câu 32–34 \(dòng 1\): dòng "Questions … refer to" không kèm lời thoại nào \(khối thiếu\); không gán lời thoại/);
    // chữ không mở đầu bằng nhãn người nói: có thể là chữ của đồ hoạ, hoặc tệp không phải bản lời thoại
    none('Questions 32 through 34 refer to the following conversation and map.\nLibrary Bank Park\nM: Hello.', /không mở đầu bằng nhãn người nói \(M:, W:, Man:, M-Au:, tên riêng như Tom:\).*không gán lời thoại/);
    // quá 4000 ký tự
    none(`Questions 32 through 34 refer to the following conversation.\nM: ${'long '.repeat(900)}`, /lời thoại dài \d+ ký tự, schema cho tối đa 4000; không gán lời thoại/);
    // hai khối tranh nhau câu: cả hai không gán
    const clash = none('Questions 32 through 34 refer to the following conversation.\nM: First.\nQuestions 33 through 35 refer to the following conversation.\nW: Second.', /câu 33–34 cũng thuộc khối ở dòng 3 \(khối trùng, chữ khác nhau hoặc khoảng câu lệch\); không gán lời thoại/);
    assert.ok(clash.notes.some((n) => /câu 33–35 \(dòng 3\): câu 33–34 cũng thuộc khối ở dòng 1/.test(n)));
    none('Questions 32 through 34 refer to the following conversation.\nM: First.\nQuestions 32 through 34 refer to the following conversation.\nW: Another text.', /cũng thuộc khối ở dòng 3/);
    // chữ đã có không bị đụng bởi những lần chạy hỏng
    assert.equal(get().questions.filter((x) => x.transcript).length, 0);
    // khối nằm ngoài đề (đề chỉ phần nghe: câu 131–134 là Part 6 không có trong bài; câu 201+): lặng lẽ, không ghi chú
    const quiet = fill('Questions 131 through 133 refer to the following conversation.\nM: Hello.\nQuestions 201 through 203 refer to the following talk.\nW: Hi.\nQuestions 7 through 9 refer to the following conversation.\nW: Hello.', { dryRun: true });
    assert.deepEqual([quiet.scripted, quiet.dialogues, quiet.notes, quiet.blocks], [[], [], [], 0]);
    // khối của đề đọc (đề chỉ phần đọc, không có câu nghe nào): lặng lẽ
    const rd = fullExam(env, { parts: 'R', date: '2026-10-13' });
    assert.deepEqual([rd.fill(SCRIPT_MD, { dryRun: true }).scripted, rd.fill(SCRIPT_MD, { dryRun: true }).notes], [[], []]);
    // một khối hợp lệ cạnh khối hỏng: chỉ khối hỏng bị bỏ
    const mixed = fill('Questions 32 through 34 refer to the following conversation.\nM: Hi.\nW: Hello.\nQuestions 99 through 101 refer to the following talk.\nW: Hello.\nQuestions 41 through 43 refer to the following conversation.\nHello without label.');
    assert.deepEqual(mixed.scripted, [32, 33, 34]);
    assert.equal(mixed.notes.filter((n) => /không gán lời thoại/.test(n)).length, 2);
    assert.equal(q(32).transcript, 'M: Hi.\nW: Hello.');
    assert.ok(!('transcript' in q(41)));
  } finally { env.rm(); }
});

test('mock fill: bài nói Part 4 không ghi nhãn người nói (talk, announcement, telephone message, broadcast, advertisement, report, tour information, excerpt from a meeting, introduction, speech) → một người nói, mỗi đoạn một dòng, chữ nguyên văn, kèm ghi chú; không đụng đoạn nghe, đáp án', () => {
  const env = mkRoot();
  try {
    const { get, q, fill } = fullExam(env, { parts: 'L' });
    const kinds = ['talk', 'announcement', 'telephone message', 'broadcast', 'advertisement', 'report', 'tour information', 'excerpt from a meeting', 'introduction', 'speech'];
    const block = (what, from) => `Questions ${from} through ${from + 2} refer to the following ${what}.\nParagraph one of the ${what}. It has a second\nsentence on a wrapped line.\n\nParagraph two of the ${what}.\n\n17\n\nLast paragraph.`;
    const md = ['PART 4', DIRECTIONS_4, ...kinds.map((what, k) => block(what, 71 + 3 * k))].join('\n');
    const res = fill(md);
    assert.deepEqual(res.scripted, Array.from({ length: 30 }, (_, i) => 71 + i));
    assert.equal(res.dialogues.length, 10);
    assert.ok(res.dialogues.every((d) => d.part === '4' && d.unlabeled === true && d.speakers.length === 0 && d.turns === 3 && d.status === 'new'), JSON.stringify(res.dialogues[0]));
    kinds.forEach((what, k) => {
      const want = `Paragraph one of the ${what}. It has a second sentence on a wrapped line.\nParagraph two of the ${what}.\nLast paragraph.`;
      for (let no = 71 + 3 * k; no <= 73 + 3 * k; no++) assert.equal(q(no).transcript, want, `câu ${no} (${what})`);
    });
    assert.equal(res.dialogues[0].last, 'Last paragraph.');
    // một ghi chú gộp các khối không nhãn; không phải cảnh báo "không gán"
    const un = res.notes.filter((n) => /bài nói không có nhãn người nói/.test(n));
    assert.equal(un.length, 1, res.notes.join(' | '));
    assert.match(un[0], /^câu 71–73 \(talk\); câu 74–76 \(announcement\); câu 77–79 \(telephone message\); .*câu 98–100 \(speech\): bài nói không có nhãn người nói; nhận cả khối là lời của một người nói \(mỗi đoạn một dòng, chữ giữ nguyên\); đối chiếu tệp gốc/);
    assert.ok(!res.notes.some((n) => /không gán lời thoại/.test(n)), res.notes.join(' | '));
    // không đụng prompt, options, đáp án, đoạn; chữ chỉ vào transcript của câu
    const ex = get();
    assert.equal(ex.questions.filter((x) => x.transcript).length, 30);
    assert.deepEqual([q(71).prompt, q(71).options, q(71).passage, ex.passages, q(71).answer === null], [undefined, undefined, undefined, undefined, false]);
    // chạy lại: giữ nguyên, không ghi chú
    const again = fill(md);
    assert.deepEqual([again.scripted, again.dialogues, again.notes.filter((n) => /không có nhãn/.test(n))], [[], [], []]);
  } finally { env.rm(); }
});

test('mock fill: bài nói không nhãn chỉ nhận khi chắc là bài nói Part 4: hội thoại Part 3 không nhãn, khối Part 3 tiêu đề "talk", khối Part 4 tiêu đề "conversation", "talk and graphic", có dòng mang nhãn lẫn vào, tiêu đề không có "following" → cảnh báo như cũ, không gán', () => {
  const env = mkRoot();
  try {
    const { q, fill } = fullExam(env, { parts: 'L' });
    const none = (md, re) => {
      const res = fill(md);
      assert.deepEqual([res.scripted, res.dialogues], [[], []], md);
      assert.ok(res.notes.some((n) => re.test(n)), `${re}: ${res.notes.join(' | ')}`);
    };
    const noLabel = /không mở đầu bằng nhãn người nói \(M:, W:, Man:, M-Au:, tên riêng như Tom:\).*không gán lời thoại/;
    // hội thoại Part 3 không nhãn: như cũ (không chắc lượt nào của ai)
    none('Questions 32 through 34 refer to the following conversation.\nHello there.\n\nHi, how are you?', noLabel);
    none('Questions 32 through 34 refer to the following conversation with three speakers.\nHello there.', noLabel);
    // tiêu đề nói bài nói mà số câu là Part 3: mâu thuẫn, không đoán
    none('Questions 32 through 34 refer to the following talk.\nGood morning, everyone.', noLabel);
    // số câu Part 4 mà tiêu đề nói hội thoại: không đoán
    none('Questions 71 through 73 refer to the following conversation.\nHello there.', noLabel);
    // có đồ hoạ: chữ của đồ hoạ lẫn vào không phân biệt được
    none('Questions 71 through 73 refer to the following talk and graphic.\nLibrary Bank Park\n\nGood morning, everyone.', noLabel);
    // dòng đầu không nhãn mà dòng sau có nhãn: chữ lạ lẫn vào, không chắc
    none('Questions 71 through 73 refer to the following talk.\nTrack 40\nW-Am: Good morning.', noLabel);
    none('Questions 71 through 73 refer to the following talk.\nGood morning, everyone.\n\nTom: Welcome.', noLabel);
    // tiêu đề không có "following <loại>": không biết là bài nói
    none('Questions 71 through 73 refer to this.\nGood morning, everyone.', noLabel);
    // khối thiếu chữ vẫn là khối thiếu
    none('Questions 71 through 73 refer to the following talk.\nQuestions 74 through 76 refer to the following talk.', /câu 71–73 \(dòng 1\): dòng "Questions … refer to" không kèm lời thoại nào \(khối thiếu\)/);
    assert.equal(q(71).transcript, undefined);
    // cạnh khối hỏng, khối bài nói không nhãn hợp lệ vẫn được gán
    const mixed = fill('Questions 71 through 73 refer to the following conversation.\nHello without label.\nQuestions 74 through 76 refer to the following talk.\nGood morning, everyone.\nQuestions 32 through 34 refer to the following conversation.\nM: Hi.\nW: Hello.');
    assert.deepEqual(mixed.scripted, [32, 33, 34, 74, 75, 76]);
    assert.deepEqual(mixed.dialogues.map((d) => [d.from, !!d.unlabeled]), [[74, true], [32, false]], 'theo thứ tự khối trong tệp');
    assert.equal(q(75).transcript, 'Good morning, everyone.');
    assert.equal(q(34).transcript, 'M: Hi.\nW: Hello.');
    assert.ok(!('transcript' in q(71)));
  } finally { env.rm(); }
});

test('mock fill: dòng tiêu đề dính liền lượt nói đầu ("…conversation. M: Hello…", dòng in đậm của DOCX) tách đúng: lượt đầu không mất, loại khối không lẫn chữ; DOCX bài nói không nhãn mỗi đoạn một dòng; (Track 40) sau tiêu đề bỏ', () => {
  const env = mkRoot();
  try {
    const { q, fill } = fullExam(env, { parts: 'L' });
    const turn = (label, text) => [{ t: `${label}:`, b: true }, ` ${text}`];
    const docx = path.join(env.src, 'loi-thoai.docx');
    fs.writeFileSync(docx, miniDocx([
      [{ t: 'PART 3', b: true }],
      [{ t: 'Questions 32 through 34 refer to the following conversation. ', b: true }, ...turn('M-Au', 'Hi, Daniel. Did you get a chance to look at the catering quotes?')],
      turn('W-Br', "I did. They can't deliver before six o'clock."),
      [{ t: 'Questions 35 through 37 refer to the following conversation and graphic.', b: true }, ' ', ...turn('M', 'Which room is free?')],
      turn('W', 'Room two.'),
      [{ t: 'PART 4', b: true }],
      [{ t: 'Questions 71 through 73 refer to the following talk. ', b: true }, 'Good morning, everyone. Today we review the safety rules.'],
      ['First, please wear your badge at all times.'],
      [{ t: 'Questions 74 through 76 refer to the following telephone message. (Track 40)', b: true }],
      ['Hello, this is Ben from the front desk.'],
      ['Please call me back.'],
    ]));
    const res = fill(undefined, { file: docx, text: undefined });
    assert.deepEqual(res.scripted, [32, 33, 34, 35, 36, 37, 71, 72, 73, 74, 75, 76]);
    assert.equal(q(33).transcript, "M-Au: Hi, Daniel. Did you get a chance to look at the catering quotes?\nW-Br: I did. They can't deliver before six o'clock.", 'lượt đầu dính tiêu đề không mất');
    assert.equal(q(36).transcript, 'M: Which room is free?\nW: Room two.', 'khối kèm đồ hoạ: tiêu đề tách đúng');
    assert.equal(q(72).transcript, 'Good morning, everyone. Today we review the safety rules.\nFirst, please wear your badge at all times.', 'bài nói không nhãn: mỗi đoạn một dòng, câu đầu dính tiêu đề được giữ');
    assert.equal(q(75).transcript, 'Hello, this is Ben from the front desk.\nPlease call me back.', '(Track 40) sau tiêu đề không vào lời thoại');
    assert.deepEqual(res.dialogues.map((d) => [d.from, d.turns, !!d.unlabeled]), [[32, 2, false], [35, 2, false], [71, 2, true], [74, 2, true]]);
    assert.ok(res.notes.some((n) => /đồ hoạ/.test(n)) && res.notes.some((n) => /^câu 71–73 \(talk\); câu 74–76 \(telephone message\): bài nói không có nhãn người nói/.test(n)), res.notes.join(' | '));
  } finally { env.rm(); }
});

test('mock fill: lời thoại đã có giữ nguyên (--overwrite mới thay); câu thiếu trong khối vẫn được điền; khối lặp cùng chữ giữ bản đầu', () => {
  const env = mkRoot();
  try {
    const { get, q, fill, jf } = fullExam(env);
    const one = (t) => `Questions 32 through 34 refer to the following conversation.\n${t}`;
    // câu 33 đã có lời thoại: giữ; 32 và 34 điền
    const j = JSON.parse(fs.readFileSync(jf, 'utf8'));
    j.exercises[0].questions.find((x) => x.no === 33).transcript = 'W: Tôi đã sửa tay.';
    fs.writeFileSync(jf, JSON.stringify(j, null, 2));
    const res = fill(one('M: Hi.\nW: Hello.'));
    assert.deepEqual(res.scripted, [32, 34]);
    assert.deepEqual(res.skipped, [{ no: 33, why: 'đã có lời thoại (transcript; giữ nguyên, thay bằng --overwrite khi người học yêu cầu)' }]);
    assert.deepEqual([q(32).transcript, q(33).transcript, q(34).transcript], ['M: Hi.\nW: Hello.', 'W: Tôi đã sửa tay.', 'M: Hi.\nW: Hello.']);
    // chữ khác: không ghi đè
    const keep = fill(one('M: Different.\nW: Text.'));
    assert.deepEqual([keep.scripted, keep.skipped.map((s) => s.no)], [[], [32, 33, 34]]);
    assert.equal(q(32).transcript, 'M: Hi.\nW: Hello.');
    // --overwrite thay cả ba, báo thay chữ cũ
    const over = fill(one('M: Different.\nW: Text.'), { overwrite: true });
    assert.deepEqual([over.scripted, over.dialogues.map((d) => d.status)], [[32, 33, 34], ['update']]);
    assert.deepEqual([32, 33, 34].map((n) => q(n).transcript), ['M: Different.\nW: Text.', 'M: Different.\nW: Text.', 'M: Different.\nW: Text.']);
    // khối lặp lại cùng chữ: giữ bản đầu, ghi chú; chạy trên đề trống
    const env2 = fullExam(env, { date: '2026-10-14' });
    const dup = env2.fill(`${one('M: Same.\nW: Text.')}\n${one('M: Same.\nW: Text.')}`);
    assert.deepEqual([dup.scripted, dup.dialogues.length], [[32, 33, 34], 1]);
    assert.ok(dup.notes.some((n) => /câu 32–34 \(dòng 4\): lặp lại khối ở dòng 1 \(cùng chữ\); giữ bản đầu/.test(n)), dup.notes.join(' | '));
    assert.equal(env2.q(34).transcript, 'M: Same.\nW: Text.');
    assert.equal(get().questions.filter((x) => x.transcript).length, 3, 'đề đầu chỉ có 3 câu có lời thoại');
  } finally { env.rm(); }
});

test('mock fill: đề đã có đoạn nghe p3-32-34 (mock audio): lời thoại vào transcript của câu, đoạn giữ audio và không có text; đoạn có sẵn mà câu chưa nối thì nối; đoạn lệch khoảng câu thì không gán', () => {
  const env = mkRoot();
  try {
    const wavs = [['p3-32-34.wav', 3], ['p3-35-37.wav', 3.25]].map(([n, sec]) => { const f = path.join(env.src, n); fs.writeFileSync(f, silentWav(sec)); return f; });
    const { get, q, fill, r, jf } = fullExam(env, { parts: 'L' });
    M.audioMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, audio: wavs });
    assert.deepEqual([q(32).passage, q(34).passage, q(35).passage, q(37).passage, q(38).passage], ['p3-32-34', 'p3-32-34', 'p3-35-37', 'p3-35-37', undefined]);
    const res = fill('Questions 32 through 34 refer to the following conversation.\nM: Hi.\nW: Hello.');
    assert.deepEqual(res.scripted, [32, 33, 34]);
    const ex = get();
    assert.deepEqual(ex.passages.map((p) => Object.keys(p)), [['id', 'audio'], ['id', 'audio']], 'đoạn nghe chỉ có audio: không text, không transcript; không tạo đoạn mới');
    assert.deepEqual([q(32).passage, q(33).passage, q(34).passage, q(33).transcript, q(35).transcript], ['p3-32-34', 'p3-32-34', 'p3-32-34', 'M: Hi.\nW: Hello.', undefined]);
    // đoạn nghe có sẵn gồm câu 32–34: khối 33–35 lệch khoảng câu → không gán (cả khi --overwrite)
    const skew = fill('Questions 33 through 35 refer to the following conversation.\nM: Different.\nW: Text.', { overwrite: true });
    assert.deepEqual(skew.scripted, []);
    assert.ok(skew.notes.some((n) => /câu 33–35 \(dòng 1\): câu của khối thuộc đoạn nghe "p3-32-34" \(câu 32–34\), khác khoảng câu của khối \(số câu không khớp đề\); không gán lời thoại/.test(n)), skew.notes.join(' | '));
    assert.equal(q(33).transcript, 'M: Hi.\nW: Hello.');
    assert.equal(q(35).transcript, undefined);
    // đoạn có sẵn, câu chưa nối: nối (không tạo đoạn mới)
    const j = JSON.parse(fs.readFileSync(jf, 'utf8'));
    j.exercises[0].passages.push({ id: 'p4-71-73' });
    fs.writeFileSync(jf, JSON.stringify(j, null, 2));
    assert.equal(q(72).passage, undefined);
    const link = fill('Questions 71 through 73 refer to the following talk.\nW: Hello, everyone.');
    assert.deepEqual(link.scripted, [71, 72, 73]);
    assert.deepEqual([q(71).passage, q(72).passage, q(73).passage], ['p4-71-73', 'p4-71-73', 'p4-71-73']);
    assert.equal(get().passages.length, 3);
    // đoạn có tên riêng (như mẫu hoi-thoai-1) cũng so theo tập câu: đúng tập thì gán, lệch thì không
    const j2 = JSON.parse(fs.readFileSync(jf, 'utf8'));
    j2.exercises[0].passages.push({ id: 'hoi-thoai-3', title: 'Hội thoại 3' });
    for (const n of [38, 39, 40]) j2.exercises[0].questions.find((x) => x.no === n).passage = 'hoi-thoai-3';
    fs.writeFileSync(jf, JSON.stringify(j2, null, 2));
    const off = fill('Questions 39 through 41 refer to the following conversation.\nM: Off.');
    assert.deepEqual(off.scripted, []);
    assert.ok(off.notes.some((n) => /thuộc đoạn nghe "hoi-thoai-3" \(câu 38–40\)/.test(n)), off.notes.join(' | '));
    const named = fill('Questions 38 through 40 refer to the following conversation.\nM: Fine.');
    assert.deepEqual(named.scripted, [38, 39, 40], 'đoạn tên riêng gồm đúng câu 38–40: khớp');
    assert.deepEqual([q(38).passage, get().passages.length], ['hoi-thoai-3', 4]);
  } finally { env.rm(); }
});

// ---------- fillMock: đoạn kép, đoạn ba Part 7 ----------
const P7_MD = [
  'PART 7', 'Directions: Read the texts in this part. Each text or set of texts is followed by several questions. Select the best answer for each question and mark the letter (A), (B), (C), or (D) on your answer sheet.',
  'Questions 176-180 refer to the following e-mail and invoice.',
  '### Văn bản 1: E-mail', 'To: Kenji Sato', 'From: Laura Mills', 'Dear Mr. Sato,', 'Thank you for the visit.', '',
  '### Văn bản 2: Invoice', '| Item | Qty |', '| --- | --- |', '| Chairs | 4 |',
  '176. Why did Ms. Mills write the e-mail?', '(A) To cancel a visit', '(B) To arrange a visit', '(C) To request a list', '(D) To hire a person',
  'Questions 186-190 refer to the following e-mail, form, and letter.',
  '### Văn bản 1', 'First text.', '### Văn bản 2', 'Second text.', '### Văn bản 3: Letter', 'Third text.',
  'Questions 196-200 refer to the following notice and memo.', 'Notice about parking.', 'Memo about parking.',
].join('\n');

test('mock fill: đoạn kép, đoạn ba Part 7 → một passage, các văn bản tách biệt bằng "### Văn bản k" và --- (đúng quy ước schema); chạy lại không đổi; không đánh dấu thì giữ nguyên chữ như trước và nhắc cách đánh dấu', () => {
  const env = mkRoot();
  try {
    const { get, q, fill } = fullExam(env, { parts: 'R' });
    const dry = fill(P7_MD, { dryRun: true });
    assert.deepEqual(dry.passages.map((p) => [p.id, p.status, p.texts]), [['p7-176-180', 'new', 2], ['p7-186-190', 'new', 3], ['p7-196-200', 'new', undefined]]);
    assert.equal(get().passages, undefined, 'dryRun không ghi');
    const res = fill(P7_MD);
    assert.deepEqual(res.passages.map((p) => p.id), ['p7-176-180', 'p7-186-190', 'p7-196-200']);
    assert.deepEqual(res.filled, [176], 'khối câu 176 có trong tệp');
    const ex = get();
    const text = (id) => ex.passages.find((p) => p.id === id).text;
    assert.equal(text('p7-176-180'), '### Văn bản 1: E-mail\n\nTo: Kenji Sato\nFrom: Laura Mills\nDear Mr. Sato,\nThank you for the visit.\n\n---\n\n### Văn bản 2: Invoice\n\n| Item | Qty |\n| --- | --- |\n| Chairs | 4 |');
    assert.equal(text('p7-186-190'), '### Văn bản 1\n\nFirst text.\n\n---\n\n### Văn bản 2\n\nSecond text.\n\n---\n\n### Văn bản 3: Letter\n\nThird text.');
    assert.equal(text('p7-196-200'), 'Notice about parking.\nMemo about parking.', 'nhóm không có tiêu đề: chữ như trước');
    assert.deepEqual(ex.passages.map((p) => p.title), ['E-mail and invoice', 'E-mail, form, and letter', 'Notice and memo']);
    assert.deepEqual([q(176).passage, q(180).passage, q(186).passage, q(190).passage, q(196).passage], ['p7-176-180', 'p7-176-180', 'p7-186-190', 'p7-186-190', 'p7-196-200']);
    // nhóm không đánh dấu mà có nhiều văn bản: nhắc cách đánh dấu; nhóm đã đánh dấu: không nhắc
    assert.ok(res.notes.some((n) => /câu 196–200 \(dòng \d+\): nhiều văn bản \(notice and memo\) gộp trong một passage; đánh dấu chỗ tách bằng dòng "### Văn bản 1", "### Văn bản 2"/.test(n)), res.notes.join(' | '));
    assert.ok(!res.notes.some((n) => /câu 176–180|câu 186–190/.test(n)), 'đã đánh dấu: không nhắc');
    // chạy lại: không đổi gì
    const again = fill(P7_MD);
    assert.deepEqual([again.passages, again.assigned, again.filled], [[], [], []]);
    // chữ đã dựng đưa lại vào Markdown cho cùng kết quả (đường kẻ và tiêu đề tự đặt không nhân đôi), kể cả với --overwrite
    const back = fill(`Questions 176-180 refer to the following e-mail and invoice.\n${text('p7-176-180')}\n`, { overwrite: true });
    assert.deepEqual(back.passages, [], 'cùng chữ: giữ nguyên');
    assert.equal(get().passages.find((p) => p.id === 'p7-176-180').text, text('p7-176-180'));
    // đánh dấu thêm cho đoạn đã điền (chữ cũ giữ nguyên; --overwrite thay)
    const marked = P7_MD.replace('Notice about parking.', '### Văn bản 1: Notice\nNotice about parking.').replace('Memo about parking.', '### Văn bản 2: Memo\nMemo about parking.');
    const keep = fill(marked);
    assert.deepEqual(keep.passages, [], 'đoạn đã có chữ: giữ nguyên, không tự đổi');
    assert.ok(keep.notes.some((n) => /đoạn "p7-196-200" đã có chữ khác bản đã tách "### Văn bản k" \(giữ nguyên\); muốn thay thì chạy lại với --overwrite/.test(n)), keep.notes.join(' | '));
    assert.ok(!fill(P7_MD).notes.some((n) => /đã có chữ khác bản đã tách/.test(n)), 'cùng chữ: không nhắc');
    const over = fill(marked, { overwrite: true });
    assert.deepEqual(over.passages.map((p) => [p.id, p.status, p.texts]), [['p7-196-200', 'update', 2]]);
    assert.equal(get().passages.find((p) => p.id === 'p7-196-200').text, '### Văn bản 1: Notice\n\nNotice about parking.\n\n---\n\n### Văn bản 2: Memo\n\nMemo about parking.');
    assert.equal(get().passages.length, 3, 'không tạo đoạn thứ tư');
  } finally { env.rm(); }
});

test('mock fill: tiêu đề Văn bản sai → cảnh báo và không gán đoạn (một tiêu đề, số không liên tục, chữ trước tiêu đề, văn bản rỗng); đường kẻ tự đặt, tiêu đề viết khác (##, Van ban, dấu - hoặc .) vẫn nhận', () => {
  const env = mkRoot();
  try {
    const { get, fill } = fullExam(env, { parts: 'R' });
    const grp = (body) => `Questions 176-180 refer to the following e-mail and invoice.\n${body}`;
    const none = (md, re) => {
      const res = fill(md);
      assert.deepEqual([res.passages, res.assigned], [[], []], md);
      assert.ok(res.notes.some((n) => re.test(n)), `${re}: ${res.notes.join(' | ')}`);
    };
    none(grp('### Văn bản 1: E-mail\nOnly one.'), /câu 176–180 \(dòng 1\): chỉ có một tiêu đề "### Văn bản 1".*; không gán đoạn văn/);
    none(grp('### Văn bản 1\nA.\n### Văn bản 3\nB.'), /đánh số 1, 2, 3… liên tục theo thứ tự \(đang có 1, 3\); không gán đoạn văn/);
    none(grp('Dear Mr. Sato.\n### Văn bản 1\nA.\n### Văn bản 2\nB.'), /có chữ trước "### Văn bản 1" \("Dear Mr\. Sato\."\)/);
    none(grp('### Văn bản 1\n### Văn bản 2\nB.'), /"### Văn bản 1" không có chữ/);
    assert.equal(get().passages, undefined, 'mơ hồ: không ghi gì');
    const res = fill(grp(['---', '## Van ban 1 - E-mail', 'Dear Mr. Sato.', '', '---', '', '### VĂN BẢN 2. Invoice', 'Invoice 12', '---'].join('\n')));
    assert.deepEqual(res.passages.map((p) => [p.id, p.texts]), [['p7-176-180', 2]]);
    assert.equal(get().passages[0].text, '### Văn bản 1: E-mail\n\nDear Mr. Sato.\n\n---\n\n### Văn bản 2: Invoice\n\nInvoice 12');
  } finally { env.rm(); }
});

test('mock fill: tệp lạ (một lượt dài hàng chục nghìn dòng, hàng nghìn khối lặp hoặc chồng nhau, hàng nghìn tiêu đề Văn bản) chạy trong thời gian hợp lý', () => {
  const env = mkRoot();
  try {
    const { fill } = fullExam(env);
    const ms = (f) => { const t = performance.now(); const r = f(); return [r, performance.now() - t]; };
    const lim = 3000; // đo thực tế dưới 200 ms: giới hạn rộng gấp nhiều lần để máy chậm vẫn đạt
    let [c, t] = ms(() => M.parseConversation(`M: x\n${'word word\n'.repeat(60000)}`));
    assert.deepEqual([c.turns, c.lines[0].length > 500000], [1, true]);
    assert.ok(t < lim, `một lượt dài: ${Math.round(t)} ms`);
    [c, t] = ms(() => M.parseConversation(Array.from({ length: 30000 }, (_, i) => `N${i.toString(36).replace(/[0-9]/g, 'x')}a: hi`).join('\n')));
    assert.ok(t < lim, `nhiều nhãn: ${Math.round(t)} ms`);
    const heading = 'Questions 32 through 34 refer to the following conversation.\n';
    let [res, t2] = ms(() => fill(`${heading}M: hi\nW: hello\n`.repeat(4000), { dryRun: true }));
    assert.deepEqual([res.scripted, res.notes.filter((n) => /lặp lại khối/.test(n)).length], [[32, 33, 34], 3999]);
    assert.ok(t2 < lim, `khối lặp: ${Math.round(t2)} ms`);
    let i = 0;
    [res, t2] = ms(() => fill(Array.from({ length: 4000 }, () => `${heading}M: hi ${i++}\n`).join(''), { dryRun: true }));
    assert.deepEqual(res.scripted, []);
    assert.ok(t2 < lim, `khối trùng chữ khác: ${Math.round(t2)} ms`);
    [res, t2] = ms(() => fill(Array.from({ length: 4000 }, (_, k) => `Questions ${32 + (k % 30)} through ${34 + (k % 30)} refer to the following talk.\nM: hi ${k}\n`).join(''), { dryRun: true }));
    assert.deepEqual(res.scripted, []);
    assert.ok(t2 < lim, `khối chồng nhau: ${Math.round(t2)} ms`);
    [res, t2] = ms(() => fill(`Questions 176-180 refer to the following e-mail and invoice.\n${Array.from({ length: 3000 }, (_, k) => `### Văn bản ${k + 1}\nText ${k}.\n`).join('')}`, { dryRun: true }));
    assert.deepEqual(res.passages, [], 'quá 8000 ký tự: không gán');
    assert.ok(t2 < lim, `tiêu đề Văn bản: ${Math.round(t2)} ms`);
  } finally { env.rm(); }
});

// ---------- Lệnh trên bản sao tạm của dự án: validate, build, verify ----------
/** Khung đề nhập từ bảng: chỉ số câu, Part, đáp án, lời giải; chữ đề, lời thoại, đoạn văn do `mock fill` điền từ SRC_MD. */
const BANK_CSV = [
  'no,part,answer,explain',
  ...[[32, 3, 'D'], [33, 3, 'A'], [34, 3, 'A'], [71, 4, 'B'], [72, 4, 'B'], [73, 4, 'C'], [176, 7, 'B'], [177, 7, 'B'], [178, 7, 'D']].map(([no, part, a]) => `${no},${part},${a},Câu mẫu tự soạn.`),
].join('\n');

const block = (no, prompt, options) => [`${no}. ${prompt}`, ...options.map((o, i) => `(${'ABCD'[i]}) ${o}`)];
/** Bản lời thoại kèm chữ đề và đoạn văn, làm cả đầu vào của fill lẫn tệp gốc để verify đối chiếu (cùng chữ nên không có gì để báo). */
const SRC_MD = [
  '# Bản lời thoại và đề', 'PART 3', DIRECTIONS_3,
  'Questions 32 through 34 refer to the following conversation.', ...T32,
  ...block(32, 'What are the speakers discussing?', ['A schedule', 'A budget', 'A delivery', 'A hiring plan']),
  ...block(33, 'What problem does the woman mention?', ['A late order', 'A broken car', 'A closed shop', 'A wrong price']),
  ...block(34, 'What will the man do next?', ['Call a company', 'Send a report', 'Book a room', 'Order lunch']),
  'PART 4', DIRECTIONS_4,
  'Questions 71 through 73 refer to the following announcement.', 'W-Am: Attention, shoppers. Our store will close in fifteen minutes.', 'Please bring your items to the register.',
  ...block(71, 'What is being announced?', ['A sale', 'A closing', 'A delay', 'A contest']),
  ...block(72, 'Who is the speaker?', ['A guard', 'A clerk', 'A pilot', 'A cook']),
  ...block(73, 'What are listeners asked to do?', ['Pay', 'Leave', 'Wait', 'Sing']),
  'PART 7',
  'Questions 176-178 refer to the following e-mail and invoice.',
  '### Văn bản 1: E-mail', 'To: Kenji Sato', 'Dear Mr. Sato,', 'Thank you for the visit.', '',
  '### Văn bản 2: Invoice', 'Item: Chairs', 'Qty: 4',
  ...block(176, 'Why did Ms. Mills write the e-mail?', ['To cancel a visit', 'To arrange a visit', 'To request a list', 'To hire a person']),
  ...block(177, 'What is indicated about the invoice?', ['It is late', 'It lists chairs', 'It is paid', 'It is wrong']),
  ...block(178, 'What will Mr. Sato do?', ['Visit', 'Pay', 'Write', 'Call']),
].join('\n');

test('CLI mock fill trên bản sao tạm: lời thoại Part 3–4 và đoạn kép Part 7 (stdin và tệp), in từng loại; validate 0 lỗi 0 lưu ý; build; verify không báo nhầm; --json; mã thoát 1 khi không có gì mới', () => {
  const p = tmpProject('nhip-mock-fill-cli-');
  try {
    const cli = cliAt(p.root);
    fs.mkdirSync(path.join(p.root, 'src'));
    fs.writeFileSync(path.join(p.root, 'src', 'bank.csv'), BANK_CSV);
    fs.writeFileSync(path.join(p.root, 'src', 'loi-thoai.md'), SRC_MD);
    let r = cli(['mock', 'import', 'src/bank.csv', '--date', '2026-10-20', '--title', 'Đề thử lời thoại']);
    assert.equal(r.status, 0, r.stderr);
    const id = '2026-10-20-de-thi-de-thu-loi-thoai', eid = 'de-thi-de-thu-loi-thoai';
    r = cli(['attach', id, 'src/loi-thoai.md', '--no-resource']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    // xem trước, rồi ghi
    r = cli(['mock', 'fill', id, eid, 'src/loi-thoai.md', '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Xem trước \(chưa ghi gì\): điền 9 câu của "de-thi-de-thu-loi-thoai" \(11 khối đọc được\)/);
    assert.equal(readJSON(path.join(p.root, 'content', 'sessions', id, 'session.json')).exercises[0].passages, undefined);
    r = cli(['mock', 'fill', id, eid, '-'], { input: SRC_MD });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /✔ Điền chữ đề cho 9 câu của "de-thi-de-thu-loi-thoai" \(11 khối đọc được\)/);
    assert.match(r.stdout, /prompt, options: câu 32–34, 71–73, 176–178/);
    assert.match(r.stdout, /lời thoại Part 3 \(transcript\): câu 32–34 · 5 lượt, 2 người nói · \d+ ký tự/);
    assert.match(r.stdout, /lời thoại Part 4 \(transcript\): câu 71–73 · 1 lượt · \d+ ký tự/);
    assert.match(r.stdout, /đoạn văn "p7-176-178": câu 176–178 · \d+ ký tự · 2 văn bản/);
    const ex = readJSON(path.join(p.root, 'content', 'sessions', id, 'session.json')).exercises[0];
    assert.deepEqual(ex.questions.filter((q) => q.transcript).map((q) => q.no), [32, 33, 34, 71, 72, 73]);
    assert.equal(ex.passages.length, 1);
    assert.equal(ex.passages[0].text.split('\n').filter((l) => /^###|^---$/.test(l)).join('|'), '### Văn bản 1: E-mail|---|### Văn bản 2: Invoice');
    // validate 0 lỗi 0 lưu ý (đoạn nghe không có text; đoạn kép đúng quy ước), build
    r = cli(['validate']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /1 buổi · 0 lỗi · 0 lưu ý/);
    r = cli(['build']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const built = fs.readFileSync(path.join(p.root, 'data', 'content.js'), 'utf8');
    assert.ok(built.includes('p7-176-178') && built.includes('Văn bản 2: Invoice') && built.includes('Attention, shoppers.'));
    // verify: tiêu đề "### Văn bản k" và đường kẻ không bị coi là chữ của đề; mọi dòng của đoạn có trong tệp gốc
    r = cli(['verify', id, '--json']);
    const v = JSON.parse(r.stdout);
    assert.deepEqual([r.status, v.errors, v.flags, v.notes], [0, [], [], []], r.stdout);
    assert.ok(v.sources.some((s) => /loi-thoai\.md/.test(s)));
    r = cli(['verify', id]);
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, /✔ 0 lỗi cấu trúc · 0 lưu ý/);
    // đối chứng: sửa một dòng của đoạn văn thì verify bắt (không phải đạt vì không kiểm gì)
    const jf = path.join(p.root, 'content', 'sessions', id, 'session.json');
    const orig = fs.readFileSync(jf, 'utf8');
    fs.writeFileSync(jf, orig.replace('Thank you for the visit.', 'Thanks for visiting us.'));
    r = cli(['verify', id, '--json']);
    const tampered = JSON.parse(r.stdout);
    assert.deepEqual(tampered.flags.map((f) => f.path), ['/exercises/0/passages/0/text'], r.stdout);
    fs.writeFileSync(jf, orig);
    // chạy lại: không điền được gì → mã 1; --json một dòng đủ trường mới
    r = cli(['mock', 'fill', id, eid, '-'], { input: SRC_MD });
    assert.equal(r.status, 1, 'chạy lại: không điền thêm được gì');
    assert.match(r.stderr, /Không điền được câu nào/);
    assert.match(r.stdout, /▲ câu 32: đã có lời thoại/);
    r = cli(['mock', 'fill', id, eid, '-', '--dry-run', '--json'], { input: SRC_MD });
    const j = JSON.parse(r.stdout);
    assert.deepEqual([r.status, j.scripted, j.dialogues, j.passages, j.blocks], [1, [], [], [], 11]);
    // --overwrite: thay lời thoại; mã thoát 0
    r = cli(['mock', 'fill', id, eid, '-', '--overwrite'], { input: SRC_MD.replace('Sure, I\'ll do that', 'Sure, I will do that') });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /lời thoại Part 3 \(transcript\): câu 32–34 .*\(thay chữ cũ\)/);
    r = cli(['validate']);
    assert.match(r.stdout, /1 buổi · 0 lỗi · 0 lưu ý/);
  } finally { p.rm(); }
});

test('CLI mock fill: bài nói Part 4 không nhãn in "đoạn, không có nhãn người nói" kèm ▲ ghi chú, --json có unlabeled; validate 0 lỗi 0 lưu ý; verify đối chiếu từng đoạn với bản lời thoại đã attach --no-resource', () => {
  const p = tmpProject('nhip-mock-fill-talk-');
  try {
    const cli = cliAt(p.root);
    fs.mkdirSync(path.join(p.root, 'src'));
    fs.writeFileSync(path.join(p.root, 'src', 'bank.csv'), ['no,part,answer,explain', ...[71, 72, 73].map((no) => `${no},4,B,Câu mẫu tự soạn.`)].join('\n'));
    const SCRIPT_TALK = [
      'PART 4', DIRECTIONS_4,
      'Questions 71 through 73 refer to the following talk. Good morning, everyone. Today we will review the',
      'safety rules for the warehouse.', '',
      'First, please wear your badge at all times.', '',
      '17', '',
      'Last, report any spill to a supervisor.',
    ].join('\n');
    fs.writeFileSync(path.join(p.root, 'src', 'loi-thoai.md'), SCRIPT_TALK);
    let r = cli(['mock', 'import', 'src/bank.csv', '--date', '2026-10-21', '--title', 'Bài nói không nhãn']);
    assert.equal(r.status, 0, r.stderr);
    const id = '2026-10-21-de-thi-bai-noi-khong-nhan', eid = 'de-thi-bai-noi-khong-nhan';
    r = cli(['attach', id, 'src/loi-thoai.md', '--no-resource']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    r = cli(['mock', 'fill', id, eid, 'src/loi-thoai.md']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /lời thoại Part 4 \(transcript\): câu 71–73 · 3 đoạn, không có nhãn người nói \(một người nói\) · \d+ ký tự/);
    assert.match(r.stdout, /▲ câu 71–73 \(talk\): bài nói không có nhãn người nói; nhận cả khối là lời của một người nói/);
    const ex = readJSON(path.join(p.root, 'content', 'sessions', id, 'session.json')).exercises[0];
    assert.equal(ex.questions.find((q) => q.no === 72).transcript, 'Good morning, everyone. Today we will review the safety rules for the warehouse.\nFirst, please wear your badge at all times.\nLast, report any spill to a supervisor.');
    r = cli(['validate']);
    assert.match(r.stdout, /1 buổi · 0 lỗi · 0 lưu ý/, r.stdout);
    r = cli(['verify', id, '--json']);
    const v = JSON.parse(r.stdout);
    assert.deepEqual([r.status, v.errors, v.flags, v.notes], [0, [], [], []], r.stdout);
    // --json: cờ unlabeled cho công cụ MCP; chạy lại không còn gì để điền
    r = cli(['mock', 'fill', id, eid, 'src/loi-thoai.md', '--dry-run', '--json']);
    assert.equal(r.status, 1);
    assert.deepEqual(JSON.parse(r.stdout).scripted, []);
    r = cli(['mock', 'fill', id, eid, 'src/loi-thoai.md', '--overwrite', '--json']);
    const j = JSON.parse(r.stdout);
    assert.deepEqual([r.status, j.scripted, j.dialogues.map((d) => [d.part, d.from, d.to, d.turns, d.speakers, d.unlabeled, d.status])], [0, [71, 72, 73], [['4', 71, 73, 3, [], true, 'update']]]);
  } finally { p.rm(); }
});

// ---------- MCP ----------
async function mcpClient(root, env = {}) {
  const proc = spawn(process.execPath, [path.join(root, 'tools', 'mcp-server.mjs')], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, NHIP_TODAY: '2026-10-02', NHIP_NO_SPELL: '1', ...env } });
  let buf = '', id = 0;
  const pend = new Map();
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      assert.ok(/^[\x00-\x7f]*$/.test(line), 'đầu ra chỉ gồm ASCII');
      const m = JSON.parse(line);
      if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    }
  });
  const req = (method, params = {}) => new Promise((res) => { const n = ++id; pend.set(n, res); proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
  const call = async (name, args = {}) => (await req('tools/call', { name, arguments: args })).result;
  await req('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  return { req, call, close: () => new Promise((res) => { proc.on('exit', res); proc.stdin.end(); }) };
}

test('MCP nhip_fill_mock: lời thoại Part 3–4 và đoạn kép Part 7 qua text hoặc file trong hộp thư; kết quả có scripted, dialogues; nhắc đúng việc khi mơ hồ; không bịa, không ghi đè', { timeout: 120000 }, async () => {
  const p = tmpProject('nhip-mock-fill-mcp-');
  const c = await mcpClient(p.root);
  try {
    const tool = (await c.req('tools/list')).result.tools.find((t) => t.name === 'nhip_fill_mock');
    assert.deepEqual(Object.keys(tool.inputSchema.properties), ['sessionId', 'exerciseId', 'file', 'text', 'overwrite', 'dryRun'], 'tham số chuyển thẳng: không cần tham số mới');
    assert.match(tool.description, /Part 3–4: lời thoại \(transcript của từng câu\)/);
    assert.match(tool.description, /"Questions 32-34 refer to the following conversation\."/);
    assert.match(tool.description, /"### Văn bản 1", "### Văn bản 2: …"/);
    assert.match(tool.description, /KHÔNG BAO GIỜ tự viết lời thoại/);
    const cli = cliAt(p.root);
    fs.mkdirSync(path.join(p.root, 'src'));
    fs.writeFileSync(path.join(p.root, 'src', 'de.pdf'), tinyPdf());
    const r0 = cli(['mock', 'new', '--date', '2026-10-20', '--title', 'Đề điền', '--pdf', 'src/de.pdf', '--key', '-'], { input: keyText(1, 200, { partOfNo }) });
    assert.equal(r0.status, 0, r0.stderr);
    const sessionId = '2026-10-20-de-thi-de-dien', exerciseId = 'de-thi-de-dien';
    const jf = path.join(p.root, 'content', 'sessions', sessionId, 'session.json');
    const answers = () => readJSON(jf).exercises[0].questions.map((q) => q.answer);
    const answersBefore = answers();
    const md = `${SCRIPT_MD}\n${P7_MD}`;
    // xem trước: không ghi
    let r = await c.call('nhip_fill_mock', { sessionId, exerciseId, text: md, dryRun: true });
    assert.ok(!r.isError, r.content[0].text);
    assert.equal(JSON.parse(r.content[0].text).message, r.structuredContent.message, 'text là đúng JSON của structuredContent');
    let s = r.structuredContent;
    assert.deepEqual([s.dryRun, s.scripted.length, s.dialogues.length, s.passages.map((x) => x.id)], [true, 12, 4, ['p7-176-180', 'p7-186-190', 'p7-196-200']]);
    assert.match(s.message, /^Xem trước \(chưa ghi gì\): điền 27 câu của bài "de-thi-de-dien" \(\d+ khối đọc được\): prompt, options 1 câu; lời đọc Part 1–2 0 câu; lời thoại Part 3–4 12 câu \(4 khối\); đoạn văn 3 đoạn \(15 câu\); bỏ qua 0\./);
    assert.deepEqual(s.next, ['Đúng ý thì gọi lại không có dryRun để ghi.']);
    assert.equal(readJSON(jf).exercises[0].passages, undefined, 'xem trước không ghi');
    // ghi từ text
    r = await c.call('nhip_fill_mock', { sessionId, exerciseId, text: md });
    assert.ok(!r.isError, r.content[0].text);
    s = r.structuredContent;
    assert.deepEqual([s.dryRun, s.scripted, s.dialogues.map((d) => d.from)], [false, [32, 33, 34, 41, 42, 43, 71, 72, 73, 74, 75, 76], [32, 41, 71, 74]]);
    assert.match(s.message, /^Đã điền chữ đề cho 27 câu của bài "de-thi-de-dien"/);
    assert.ok(s.next.some((x) => /nhip_publish/.test(x)));
    assert.ok(s.next.some((x) => /Đoạn kép, đoạn ba Part 7 đang gộp một mạch: .*### Văn bản 1.*### Văn bản 2/.test(x)), 'nhóm 196–200 chưa đánh dấu: nhắc cách đánh dấu');
    const ex = readJSON(jf).exercises[0];
    assert.equal(ex.questions.find((q) => q.no === 33).transcript, T32.join('\n'));
    assert.match(ex.passages.find((x) => x.id === 'p7-176-180').text, /^### Văn bản 1: E-mail\n\nTo: Kenji Sato[^]*\n\n---\n\n### Văn bản 2: Invoice\n\n\| Item/);
    assert.deepEqual(answers(), answersBefore, 'không đụng đáp án');
    // chạy lại: không có gì mới
    r = await c.call('nhip_fill_mock', { sessionId, exerciseId, text: md });
    assert.ok(!r.isError, r.content[0].text);
    assert.deepEqual([r.structuredContent.scripted, r.structuredContent.dialogues, r.structuredContent.passages], [[], [], []]);
    assert.match(r.structuredContent.message, /^Không điền được câu nào của bài "de-thi-de-dien"/);
    assert.ok(r.structuredContent.skipped.some((x) => x.no === 32 && /đã có lời thoại/.test(x.why)));
    // bài nói Part 4 không nhãn: nhận là một người nói, mỗi đoạn một dòng; kết quả có unlabeled, ghi chú và nhắc đối chiếu đuôi
    r = await c.call('nhip_fill_mock', { sessionId, exerciseId, text: 'Questions 77 through 79 refer to the following talk.\nGood morning, everyone.\n\nPlease take a seat.' });
    assert.ok(!r.isError, r.content[0].text);
    s = r.structuredContent;
    assert.deepEqual([s.scripted, s.dialogues.map((d) => [d.from, d.turns, d.speakers, d.unlabeled])], [[77, 78, 79], [[77, 2, [], true]]]);
    assert.ok(s.notes.some((x) => /^câu 77–79 \(talk\): bài nói không có nhãn người nói; nhận cả khối là lời của một người nói/.test(x)), s.notes.join(' | '));
    assert.ok(s.next.some((x) => /Bài nói Part 4 không nhãn đã được nhận là lời một người nói .*dialogues\[\]\.last/.test(x)), s.next.join(' | '));
    assert.ok(!s.next.some((x) => /Lời thoại Part 3–4 chưa gán được/.test(x)));
    assert.equal(readJSON(jf).exercises[0].questions.find((q) => q.no === 78).transcript, 'Good morning, everyone.\nPlease take a seat.');
    assert.match(tool.description, /bài nói Part 4 \(talk, announcement, telephone message, broadcast, advertisement, report, tour information, excerpt from a meeting, introduction, speech\) không ghi nhãn người nói thì nhận là một người nói/);
    // file trong hộp thư: lời thoại hỏng (không nhãn người nói) → nhắc đối chiếu, không bịa; ghi đè chỉ khi overwrite
    const inbox = path.join(p.root, 'content', '_inbox', '2026-10-20');
    fs.mkdirSync(inbox, { recursive: true });
    fs.writeFileSync(path.join(inbox, 'loi-thoai.md'), 'Questions 38 through 40 refer to the following conversation.\nHello without label.\n');
    r = await c.call('nhip_fill_mock', { sessionId, exerciseId, file: 'content/_inbox/2026-10-20/loi-thoai.md' });
    assert.ok(!r.isError, r.content[0].text);
    assert.deepEqual([r.structuredContent.scripted, r.structuredContent.dialogues], [[], []]);
    assert.ok(r.structuredContent.notes.some((x) => /không mở đầu bằng nhãn người nói/.test(x)));
    assert.ok(r.structuredContent.next.some((x) => /Lời thoại Part 3–4 chưa gán được .*KHÔNG tự viết lời thoại/.test(x)));
    fs.writeFileSync(path.join(inbox, 'loi-thoai.md'), 'Questions 32 through 34 refer to the following conversation.\nM: A new text.\n');
    r = await c.call('nhip_fill_mock', { sessionId, exerciseId, file: 'content/_inbox/2026-10-20/loi-thoai.md' });
    assert.deepEqual(r.structuredContent.scripted, [], 'đã có lời thoại: giữ nguyên');
    assert.equal(readJSON(jf).exercises[0].questions.find((q) => q.no === 32).transcript, T32.join('\n'));
    r = await c.call('nhip_fill_mock', { sessionId, exerciseId, file: 'content/_inbox/2026-10-20/loi-thoai.md', overwrite: true });
    assert.deepEqual(r.structuredContent.scripted, [32, 33, 34]);
    assert.equal(readJSON(jf).exercises[0].questions.find((q) => q.no === 32).transcript, 'M: A new text.');
    assert.deepEqual(answers(), answersBefore, 'không đụng đáp án, kể cả khi overwrite');
    // đóng gói: lời thoại và đoạn kép có mặt trong data/content.js
    r = await c.call('nhip_publish');
    assert.ok(!r.isError, r.content[0].text);
    const built = fs.readFileSync(path.join(p.root, 'data', 'content.js'), 'utf8');
    assert.ok(built.includes('Văn bản 2: Invoice') && built.includes('A new text.'));
  } finally { await c.close(); p.rm(); }
});
