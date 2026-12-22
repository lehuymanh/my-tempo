/**
 * verify đối chiếu lời thoại (docs/luu-tru/ke-hoach-v3.md mục 0.2 việc 3; docs/agent/them-bai-hoc.md mục 7): questions[].transcript (lời đọc
 * "(A) …" của Part 1–2, lượt nói của Part 3–4) phải có nguyên văn trong một tệp gốc nào đó của buổi (kể cả tệp đính kèm bằng
 * `attach --no-resource`), cùng cách chuẩn hoá như đề và lựa chọn (khoảng trắng, xuống dòng, nháy cong). Buổi không có tệp gốc thì bỏ qua
 * như các trường khác; có tệp gốc mà không thấy thì ▲ kèm cách sửa. Chữ trong test là chữ tự soạn, không chép đề thật.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildCorpus, verifySession } from '../lib/provenance.mjs';
import { tmpProject, cliAt, readJSON } from './mock-env.mjs';

// ---------- Bản lời thoại tự soạn ----------
// Bản in của một bản lời thoại: lượt nói bị ngắt dòng, nháy cong, số trang xen giữa, nhãn người nói kiểu đề thi (M-Au, W-Br);
// Part 1 in "1. (A) …" ngay sau số câu (dòng này giống một dòng khoá "1 A": verify không được đọc nó thành khoá)
const SCRIPT = [
  'PART 1',
  '1. (A) The man is planting a tree.', '(B) The man is carrying some pots.', '(C) The man is watering some plants.', '(D) The man is sweeping the floor.',
  'PART 2',
  '7. When will the new printer be delivered?', '(A) On the second floor.', '(B) Sometime next week, I think.', '(C) Yes, it prints in color.',
  'PART 3',
  'Questions 32 through 34 refer to the following conversation.',
  'M-Au: Hi, Daniel. Did you get a chance to look at the', 'catering quotes for the client dinner?',
  "W-Br: I did. The quote from Harbor Kitchen is the lowest, but they can\u2019t", "deliver before six o\u2019clock.",
  '', '17', '',
  'M-Au: That\u2019s too late. What about the other company?',
  'W-Br: Green Table can come at five. Could you call them this afternoon?',
  'PART 4',
  'Questions 71 through 73 refer to the following announcement.',
  'W-Am: Attention, shoppers. Our store will close in fifteen minutes.', 'Please bring your items to the register.',
].join('\n');

const T1 = '(A) The man is planting a tree.\n(B) The man is carrying some pots.\n(C) The man is watering some plants.\n(D) The man is sweeping the floor.';
const T7 = 'When will the new printer be delivered?\n(A) On the second floor.\n(B) Sometime next week, I think.\n(C) Yes, it prints in color.';
const T32 = [
  'M-Au: Hi, Daniel. Did you get a chance to look at the catering quotes for the client dinner?',
  "W-Br: I did. The quote from Harbor Kitchen is the lowest, but they can't deliver before six o'clock.",
  "M-Au: That's too late. What about the other company?",
  'W-Br: Green Table can come at five. Could you call them this afternoon?',
].join('\n');
const T71 = 'W-Am: Attention, shoppers. Our store will close in fifteen minutes. Please bring your items to the register.';

const clone = (o) => JSON.parse(JSON.stringify(o));
const corpusOf = (...files) => buildCorpus(files.map(([file, text, kind = 'text']) => ({ file, page: 1, label: 'Tài liệu', kind, texts: [text] })));
const question = (no, part, transcript, extra = {}) => ({ id: `q${no}`, no, part, ...(part === '3' || part === '4' ? { options: ['a', 'b', 'c', 'd'] } : { choices: part === '2' ? 3 : 4 }), ...(transcript === undefined ? {} : { transcript }), ...extra });
const sessionOf = (...qs) => ({ date: '2026-10-12', title: 'Đề thử', exercises: [{ id: 'nghe', title: 'Nghe', scope: 'L', questions: qs }] });
// câu 1 có đáp án "tai-lieu" khác chữ A của dòng "1. (A) …" trong bản lời thoại: verify không được báo "khác khoá"
const goodSession = () => sessionOf(
  question(1, '1', T1, { answer: 'C', answerSource: 'tai-lieu' }), question(7, '2', T7),
  question(32, '3', T32), question(33, '3', T32), question(34, '3', T32),
  question(71, '4', T71), question(72, '4', T71), question(73, '4', T71),
);
const transcriptFlags = (r) => r.flags.filter((f) => /\/transcript$/.test(f.path || ''));
const total = (c) => Object.values(c).reduce((a, b) => a + b, 0);

// ---------- verifySession ----------
test('verify lời thoại: lượt nói và lời đọc có nguyên văn trong tệp gốc (ngắt dòng, nháy cong, số trang xen giữa, nhãn kiểu khác) thì không báo gì', () => {
  const corpus = corpusOf(['loi-thoai.txt', SCRIPT]);
  const r = verifySession(goodSession(), corpus);
  assert.deepEqual([r.errors, r.flags], [[], []], JSON.stringify([...r.errors, ...r.flags]));
  assert.equal(r.counts.missing, 0);
  assert.ok(r.counts.exact >= 13, `đã kiểm từng dòng của 4 bản lời thoại (4 + 4 + 4 + 1): ${JSON.stringify(r.counts)}`);

  // Markdown của trợ lý (nhãn in đậm, nhãn rút gọn M:/W:, nháy thẳng), xuống dòng kiểu Windows: không phải chữ được nói, không báo
  const md = sessionOf(question(32, '3', T32.replace(/M-Au:/g, '**M:**').replace(/W-Br:/g, '**W:**').replace(/\n/g, '\r\n')));
  assert.deepEqual(transcriptFlags(verifySession(md, corpus)), []);
  // lời đọc Part 1: tệp gốc không in "(A)", "(B)"… (chỉ có chữ): nhãn đầu dòng không buộc có
  const bare = corpusOf(['loi-thoai.txt', SCRIPT.replace(/\(([A-D])\) /g, '')]);
  assert.deepEqual(transcriptFlags(verifySession(sessionOf(question(1, '1', T1), question(7, '2', T7)), bare)), []);
  // chữ nằm ở một tệp khác trong số các tệp gốc của buổi (đề in một tệp, bản lời thoại một tệp)
  const two = corpusOf(['de-thi.txt', 'PART 5\n101. The report is ___ due.\n(A) quick (B) soon (C) fast (D) near'], ['loi-thoai.docx', SCRIPT]);
  assert.deepEqual(transcriptFlags(verifySession(goodSession(), two)), []);
});

test('verify lời thoại: sai một chữ thì ▲ một lần cho cả khối câu dùng chung lời thoại, kèm dòng sai và dòng gần nhất; đổi chữ được nói thì báo dù nhãn nào', () => {
  const corpus = corpusOf(['loi-thoai.txt', SCRIPT]);
  const bad = clone(goodSession());
  for (const q of bad.exercises[0].questions) if (q.no >= 32 && q.no <= 34) q.transcript = T32.replace('Harbor Kitchen', 'Harbour Kitchen');
  const r = verifySession(bad, corpus);
  const f = transcriptFlags(r);
  assert.equal(f.length, 1, `ba câu cùng khối: một lưu ý (${JSON.stringify(f.map((x) => x.where))})`);
  assert.equal(f[0].kind, 'provenance');
  assert.equal(f[0].where, 'bài nghe lời thoại câu 32–34');
  assert.equal(f[0].path, '/exercises/0/questions/2/transcript', 'trỏ tới câu đầu của khối');
  assert.match(f[0].why, /^1\/4 dòng của lời thoại không có trong tệp gốc: "W-Br: I did\. The quote from Harbour Kitchen/);
  assert.match(f[0].why, /gần nhất, loi-thoai\.txt: "[^"]*Harbor Kitchen/);
  assert.match(f[0].why, /chép lại đúng nguyên văn từ bản lời thoại, không sửa lỗi của tài liệu/);
  assert.equal(f[0].file, 'loi-thoai.txt');
  assert.equal(r.counts.missing, 1);
  assert.deepEqual(r.errors, []);
  // thêm một lượt nói không có trong tệp
  const edited = sessionOf(question(32, '3', `${T32}\nM-Au: Great, thanks a lot.`));
  assert.match(transcriptFlags(verifySession(edited, corpus))[0].why, /^1\/5 dòng .*"M-Au: Great, thanks a lot\."/);
  // nhãn khác (M: thay cho M-Au:) mà chữ được nói đổi ("firm" thay "company"): vẫn báo
  const relabeled = sessionOf(question(32, '3', "M: That's too late. What about the other firm?"));
  assert.equal(transcriptFlags(verifySession(relabeled, corpus)).length, 1);
  // chữ khác ở lời đọc Part 2
  const p2 = sessionOf(question(7, '2', T7.replace('next week', 'next month')));
  assert.match(transcriptFlags(verifySession(p2, corpus))[0].why, /^1\/4 dòng .*\(B\) Sometime next month, I think\./);
});

test('verify lời thoại: không dòng nào có trong tệp gốc (chưa đính kèm bản lời thoại) thì gộp một ▲ cho cả bài kèm cách sửa; mã buổi có trong lời nhắc; không có tệp gốc thì bỏ qua', () => {
  const pdfOnly = corpusOf(['de-thi.pdf', 'PART 5\n101. The report is ___ due.\n(A) quick (B) soon (C) fast (D) near']);
  const r = verifySession(goodSession(), pdfOnly, { id: '2026-10-12-de-thi-thu' });
  const f = transcriptFlags(r);
  assert.equal(f.length, 1, 'một lưu ý cho cả bài, không phải một lưu ý mỗi khối');
  assert.equal(f[0].where, 'bài nghe lời thoại câu 1, 7, 32–34, 71–73');
  assert.equal(f[0].path, '/exercises/0/questions/0/transcript');
  assert.match(f[0].why, /^lời thoại \(transcript\) của 4 khối câu không có trong tệp gốc nào của buổi \(đã tìm trong: de-thi\.pdf\)/);
  assert.match(f[0].why, /đính kèm bản lời thoại bằng "attach 2026-10-12-de-thi-thu <tệp> --no-resource" rồi chạy lại verify, hoặc chép lại đúng nguyên văn từ bản lời thoại/);
  assert.match(f[0].why, /không có bản lời thoại thì không tự viết lời thoại/);
  assert.deepEqual(r.errors, [], 'là lưu ý, không phải lỗi');
  assert.equal(r.counts.missing, 4 + 4 + 4 + 1, 'số dòng không thấy: 4 + 4 + 4 + 1');
  // không truyền mã buổi: chỗ giữ <session-id>
  assert.match(transcriptFlags(verifySession(goodSession(), pdfOnly))[0].why, /attach <session-id> <tệp> --no-resource/);
  // một khối: lời nhắc nói "khối câu này"
  const one = verifySession(sessionOf(question(71, '4', 'W-Am: A made-up announcement.')), pdfOnly);
  assert.match(transcriptFlags(one)[0].why, /^lời thoại \(transcript\) của khối câu này không có trong tệp gốc nào/);
  // lẫn: khối thiếu một dòng có lưu ý riêng (dòng đó), khối không có dòng nào vào lưu ý gộp (đứng sau)
  const part = verifySession(sessionOf(question(32, '3', T32.replace('too late', 'too soon')), question(71, '4', 'W-Am: A made-up announcement.')), corpusOf(['loi-thoai.txt', SCRIPT]));
  assert.deepEqual(transcriptFlags(part).map((x) => x.where), ['bài nghe lời thoại câu 32', 'bài nghe lời thoại câu 71']);
  assert.match(transcriptFlags(part)[0].why, /^1\/4 dòng/);
  assert.match(transcriptFlags(part)[1].why, /^lời thoại \(transcript\) của khối câu này không có trong tệp gốc nào/);
  // không có tệp gốc nào: bỏ qua như đề, lựa chọn (CLI báo "không có nguồn để đối chiếu")
  const none = verifySession(goodSession(), buildCorpus([]));
  assert.deepEqual([none.errors, transcriptFlags(none), none.counts.missing], [[], [], 0]);
  assert.deepEqual(transcriptFlags(verifySession(goodSession(), pdfOnly, { hasSources: false })), []);
});

test('verify lời thoại: câu không có lời thoại, lời thoại rỗng hoặc không phải chữ thì bỏ qua; hai câu cùng chữ (khác cách xuống dòng) chỉ kiểm một lần', () => {
  const corpus = corpusOf(['loi-thoai.txt', SCRIPT]);
  const s = sessionOf(question(1, '1', undefined), question(7, '2', ''), question(8, '2', '  \n '), question(32, '3', 12), question(33, '3', null));
  const r = verifySession(s, corpus);
  assert.deepEqual([r.errors, r.flags, r.counts.missing], [[], [], 0]);
  const same = sessionOf(question(32, '3', T32), question(41, '3', T32.replace(/\n/g, '\r\n')));
  const without = clone(same);
  for (const q of without.exercises[0].questions) delete q.transcript;
  assert.equal(total(verifySession(same, corpus).counts) - total(verifySession(without, corpus).counts), 4, 'bản trùng chữ: 4 dòng, kiểm một lần');
});

test('verify lời thoại: chữ OCR khác ở từ tiếng Anh thì ▲ (AI có thể đã sửa); bản chép của ảnh đối chiếu như chữ thường', () => {
  const line = 'M-Au: Hi, Daniel. Did you get a chance to look at the catering quotes for the client dinner?';
  const ocr = corpusOf(['trang-in.png', line, 'ocr']);
  assert.deepEqual(transcriptFlags(verifySession(sessionOf(question(32, '3', line)), ocr)), [], 'cùng chữ với OCR');
  const f = transcriptFlags(verifySession(sessionOf(question(32, '3', line.replace('quotes', 'quotas'))), ocr));
  assert.equal(f.length, 1);
  assert.match(f[0].why, /^lời thoại khác OCR ở từ: quotas≈"quotes"/);
  const transcribed = corpusOf(['trang-in.png', line, 'transcript']);
  assert.deepEqual(transcriptFlags(verifySession(sessionOf(question(32, '3', line)), transcribed)), []);
});

test('verify: dòng lựa chọn "1. (A) The man is …" của bản lời thoại không phải khoá "1 A"; khoá thật (kể cả "101 (B) vì …" có chữ Việt, "101 (A) 102 (B)") vẫn được đọc', () => {
  const key = (letter, src = 'tai-lieu') => question(1, '1', undefined, { answer: letter, answerSource: src });
  const script = corpusOf(['loi-thoai.txt', SCRIPT]);
  const lines = (r) => [...r.errors, ...r.flags].map((x) => x.why);
  assert.deepEqual(lines(verifySession(sessionOf(key('C')), script)), [], 'đáp án C khác chữ A của dòng lựa chọn: không báo');
  assert.ok(verifySession(sessionOf(key('C')), script).info.some((x) => /không tìm thấy khoá dạng "101 A"/.test(x.why)), 'chưa đối chiếu được chữ cái: nói rõ');
  // khoá thật trong tệp gốc: vẫn bị so (đáp án tai-lieu khác khoá là lỗi)
  for (const text of ['1 A\n2 B', '1. A', '(1) (A)', '1 (A) 2 (B) 3 (C)', '1. (A) vì sau giới từ cần danh từ', '1. (A) A', '1. (A) 2 3']) {
    const r = verifySession(sessionOf(key('C')), corpusOf(['khoa.txt', text]));
    assert.ok(r.errors.some((e) => /đáp án C \(tai-lieu\) khác khoá trong tài liệu: A/.test(e.why)), `${JSON.stringify(text)}: ${JSON.stringify(lines(r))}`);
  }
  // chữ tiếng Anh ba từ trở lên sau "(A)" là lựa chọn: Part 6 "131. (A) Please call us." cũng không phải khoá
  const p6 = { ...question(131, '6', undefined, { answer: 'B', answerSource: 'tai-lieu' }), passage: 'p6' };
  const s6 = { date: '2026-10-12', title: 'Đề thử', exercises: [{ id: 'p6', scope: '6', passages: [{ id: 'p6', text: 'Dear Sir, (131) ___ thanks.' }], questions: [p6] }] };
  assert.deepEqual(verifySession(s6, corpusOf(['de.txt', '131. (A) Please call us soon.\n(B) We will be late.'])).errors, []);
});

// ---------- Lệnh verify trên bản sao tạm của dự án ----------
const ID = '2026-10-12-de-thi-thu-loi-thoai';

/** Dự án tạm có một buổi nghe (lời thoại do "AI" ghi) và tệp gốc trong tai-lieu/<id>/. */
function setup(files) {
  const p = tmpProject('nhip-verify-loi-thoai-');
  const dir = path.join(p.root, 'content', 'sessions', ID);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'session.json'), JSON.stringify({ ...goodSession(), resources: [] }, null, 2));
  fs.writeFileSync(path.join(dir, 'lesson.md'), '');
  const up = path.join(p.root, 'tai-lieu', ID);
  fs.mkdirSync(up, { recursive: true });
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(up, name), text);
  return { ...p, cli: cliAt(p.root), jf: path.join(dir, 'session.json') };
}

test('CLI verify: lời thoại có trong tệp gốc (kể cả tệp --no-resource) thì sạch; chưa đính kèm bản lời thoại thì ▲ nói cách sửa, mã thoát 0; đính kèm rồi thì sạch; sửa một chữ thì ▲ có dòng gần nhất', () => {
  const s = setup({ 'de-thi.txt': 'PART 5\n101. The report is ___ due.\n(A) quick (B) soon (C) fast (D) near' });
  try {
    // chưa đính kèm bản lời thoại: tệp gốc duy nhất là đề in
    let r = s.cli(['verify', ID]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /▲ bài nghe lời thoại câu 1, 7, 32–34, 71–73: lời thoại \(transcript\) của 4 khối câu không có trong tệp gốc nào của buổi \(đã tìm trong: de-thi\.txt\)/);
    assert.match(r.stdout, new RegExp(`attach ${ID} <tệp> --no-resource`));
    assert.match(r.stdout, /▲ 0 lỗi cấu trúc · 1 lưu ý/);
    r = s.cli(['verify', ID, '--json']);
    const j = JSON.parse(r.stdout);
    assert.deepEqual([j.errors, j.flags.length, j.flags[0].kind, j.flags[0].path], [[], 1, 'provenance', '/exercises/0/questions/0/transcript']);
    // đính kèm bản lời thoại bằng attach --no-resource (lệnh thật): verify sạch, tệp không vào resources
    fs.mkdirSync(path.join(s.root, 'src'));
    fs.writeFileSync(path.join(s.root, 'src', 'loi thoai.txt'), SCRIPT);
    r = s.cli(['attach', ID, 'src/loi thoai.txt', '--no-resource']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(readJSON(s.jf).resources, [], 'bản lời thoại không liên kết (lộ lời thoại trước khi làm bài)');
    r = s.cli(['verify', ID, '--json']);
    const ok = JSON.parse(r.stdout);
    assert.deepEqual([r.status, ok.errors, ok.flags, ok.notes], [0, [], [], []], r.stdout);
    assert.ok(ok.sources.some((x) => /loi-thoai\.txt$/.test(x)), ok.sources.join(', '));
    r = s.cli(['verify', ID]);
    assert.match(r.stdout, /✔ 0 lỗi cấu trúc · 0 lưu ý/);
    // sửa một chữ của lời thoại: ▲ một lần cho khối, kèm dòng gần nhất của tệp gốc
    const orig = fs.readFileSync(s.jf, 'utf8');
    fs.writeFileSync(s.jf, orig.split('catering quotes').join('catering prices'));
    r = s.cli(['verify', ID]);
    assert.equal(r.status, 0, r.stdout);
    assert.equal(r.stdout.split('\n').filter((l) => /lời thoại câu/.test(l)).length, 1, r.stdout);
    assert.match(r.stdout, /▲ bài nghe lời thoại câu 32–34: 1\/4 dòng của lời thoại không có trong tệp gốc: "M-Au: Hi, Daniel\. Did you get a chance to look at the catering prices/);
    assert.match(r.stdout, /gần nhất, loi-thoai\.txt: "[^"]*catering quotes/);
    fs.writeFileSync(s.jf, orig);
    // buổi không có tệp gốc nào: chỉ kiểm cấu trúc, không báo lời thoại
    fs.rmSync(path.join(s.root, 'tai-lieu', ID), { recursive: true, force: true });
    r = s.cli(['verify', ID, '--json']);
    const bare = JSON.parse(r.stdout);
    assert.deepEqual([r.status, bare.errors, bare.sources, bare.flags.filter((f) => /transcript$/.test(f.path))], [0, [], [], []], r.stdout);
  } finally { s.rm(); }
});
