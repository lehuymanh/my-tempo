/**
 * Dựng đề thi thử (docs/luu-tru/ke-hoach-v3.md §C2): lõi tools/lib/mock.mjs (createMock, quy ước tên tệp nghe và ảnh, khoá đáp án,
 * parseQuestionBlocks, mock import XLSX/CSV/Aiken/GIFT, mock fill), lệnh `mock` của tools/content.mjs trên bản sao tạm của dự án,
 * POST /api/mock trên máy chủ tạm, công cụ MCP nhip_create_mock và trang #/mock/new (trong vm).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { writeZip } from '../lib/zip.mjs';
import * as M from '../lib/mock.mjs';
import { parseAnswerKey, applyAnswers } from '../lib/content.mjs';
import { REAL_ROOT, tmpDir, tmpProject, cliAt, outsideSpot, silentWav, png, tinyPdf, keyText, readJSON } from './mock-env.mjs';
import { loadDomain } from '../lib/domain-loader.mjs';

const TA = loadDomain(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/toeic.js', 'js/domain/exam.js']);
const partOfNo = (n) => TA.toeic.partOfNo(n);
const clone = (o) => JSON.parse(JSON.stringify(o));

/** Gốc dữ liệu tạm (không cần cả dự án: createMock chỉ ghi vào content/sessions và tai-lieu của gốc truyền vào). */
function mkRoot() {
  const dir = tmpDir('nhip-mock-');
  for (const d of ['content/sessions', 'content/_inbox', 'tai-lieu', 'src']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  return { dir, root: dir, src: path.join(dir, 'src'), rm: () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) };
}
/** Ghi tệp nghe im lặng (độ dài khác nhau thì nội dung khác nhau) vào src/ và trả về đường dẫn. */
function audioFiles(env, names) {
  return names.map((n, k) => { const f = path.join(env.src, n); fs.writeFileSync(f, silentWav(3 + k * 0.25)); return f; });
}
const sessionOf = (env, id) => readJSON(path.join(env.root, 'content', 'sessions', id, 'session.json'));
const full = (extra = {}) => ({ date: '2026-10-12', title: 'ETS 2024 Test 1', parts: 'full', ...extra });
const keyOf = (from, to) => keyText(from, to, { partOfNo });
const count = (xs, f) => xs.filter(f).length;

// ---------- createMock: câu khung ----------
test('createMock: 200 câu khung đúng Part và số lựa chọn; không có khoá thì answer null, không bịa; bài kind mock có khối exam', () => {
  const env = mkRoot();
  try {
    const [pdf] = [path.join(env.src, 'De thi (bản in).PDF')];
    fs.writeFileSync(pdf, tinyPdf('Test 1'));
    const [mp3] = audioFiles(env, ['Nghe cả bài.mp3']);
    const r = M.createMock(full({ root: env.root, audio: [mp3], pdf, source: 'ETS 2024, sách của người học' }));
    assert.equal(r.sessionId, '2026-10-12-de-thi-ets-2024-test-1');
    assert.equal(r.exerciseId, 'de-thi-ets-2024-test-1');
    assert.equal(r.folder, 'content/sessions/2026-10-12-de-thi-ets-2024-test-1');
    assert.deepEqual([r.created, r.count, r.answered, r.missing.length, r.layout, r.scope], [true, 200, 0, 200, 'single', 'full']);
    assert.deepEqual(r.missing.slice(0, 3), [1, 2, 3]);
    const j = sessionOf(env, r.sessionId);
    assert.deepEqual([j.date, j.title, j.source, j.parts, j.vocab, j.exercises.length], ['2026-10-12', 'ETS 2024 Test 1', 'ETS 2024, sách của người học', [1, 2, 3, 4, 5, 6, 7], [], 1]);
    const ex = j.exercises[0];
    assert.deepEqual([ex.kind, ex.scope, ex.questions.length], ['mock', 'full', 200]);
    const perPart = {};
    for (const q of ex.questions) perPart[q.part] = (perPart[q.part] || 0) + 1;
    assert.deepEqual(perPart, { 1: 6, 2: 25, 3: 39, 4: 30, 5: 30, 6: 16, 7: 54 });
    // part theo số câu (TA.toeic.partOfNo), 3 lựa chọn cho Part 2, 4 cho các Part khác, id q<số câu>, chưa có đáp án
    for (const q of ex.questions) {
      assert.equal(q.part, partOfNo(q.no), `câu ${q.no}`);
      assert.equal(q.choices, q.part === '2' ? 3 : 4, `câu ${q.no}`);
      assert.equal(q.id, `q${q.no}`);
      assert.equal(q.answer, null, `câu ${q.no}: không có khoá thì null`);
      assert.ok(!('answerSource' in q) && !('explain' in q) && !('prompt' in q) && !('options' in q));
    }
    assert.deepEqual(ex.questions.map((q) => q.no), Array.from({ length: 200 }, (_, i) => i + 1));
    // khối exam: một tệp nghe liền, 75 phút, luật phòng thi, đề in
    assert.deepEqual(ex.exam, {
      layout: 'cbt', listening: { audio: 'tai-lieu/2026-10-12-de-thi-ets-2024-test-1/nghe-ca-bai.mp3' }, timing: { reading: 75 },
      rules: { listeningBack: false, readingReview: true, pauseAudio: false }, paper: 'tai-lieu/2026-10-12-de-thi-ets-2024-test-1/de-thi-ban-in.pdf',
    });
    // tệp chép sang tai-lieu/<id>/ với tên ASCII; PDF vào resources, tệp nghe thì không
    assert.deepEqual(fs.readdirSync(path.join(env.root, 'tai-lieu', r.sessionId)).sort(), ['de-thi-ban-in.pdf', 'nghe-ca-bai.mp3']);
    assert.deepEqual(j.resources, [{ label: 'De thi (bản in).PDF', url: 'tai-lieu/2026-10-12-de-thi-ets-2024-test-1/de-thi-ban-in.pdf' }]);
    assert.ok(fs.readFileSync(path.join(env.root, 'content', 'sessions', r.sessionId, 'lesson.md'), 'utf8').startsWith('<!--'), 'lesson.md khung như lệnh new');
    assert.match(ex.instructions, /Phần nghe phát \*\*một lần liền mạch\*\*.*Phần đọc 75 phút/);
    // cảnh báo: băng quá ngắn so với 45 phút, thiếu 200 đáp án
    assert.ok(r.warnings.some((w) => /tệp nghe chỉ dài \d+ phút/.test(w)), r.warnings.join(' | '));
    assert.ok(r.warnings.some((w) => /thiếu đáp án 200 câu \(1–200\)/.test(w)));
    // hình dạng kết quả: bảng theo Part cho lệnh in cây câu hỏi
    assert.deepEqual(r.partRows.map((p) => [p.part, p.from, p.to, p.count, p.answered]), [[1, 1, 6, 6, 0], [2, 7, 31, 25, 0], [3, 32, 70, 39, 0], [4, 71, 100, 30, 0], [5, 101, 130, 30, 0], [6, 131, 146, 16, 0], [7, 147, 200, 54, 0]]);
  } finally { env.rm(); }
});

test('createMock: --parts L chỉ 100 câu nghe (1–100), R chỉ 100 câu đọc (101–200); R không nhận tệp nghe; tham số --parts lạ bị từ chối', () => {
  const env = mkRoot();
  try {
    const l = M.createMock({ root: env.root, date: '2026-10-13', title: 'Chỉ phần nghe', parts: 'L' });
    const lq = sessionOf(env, l.sessionId).exercises[0].questions;
    assert.deepEqual([lq.length, lq[0].no, lq.at(-1).no, new Set(lq.map((q) => q.part)).size, sessionOf(env, l.sessionId).exercises[0].scope, sessionOf(env, l.sessionId).parts], [100, 1, 100, 4, 'L', [1, 2, 3, 4]]);
    assert.ok(l.warnings.some((w) => /chưa có tệp nghe/.test(w)), 'đề nghe mà chưa có tệp: nhắc');
    assert.ok(!('listening' in sessionOf(env, l.sessionId).exercises[0].exam), 'không có tệp thì không có exam.listening');
    const r = M.createMock({ root: env.root, date: '2026-10-14', title: 'Chỉ phần đọc', parts: 'r' });
    const ex = sessionOf(env, r.sessionId).exercises[0];
    assert.deepEqual([ex.questions.length, ex.questions[0].no, ex.questions.at(-1).no, ex.scope, sessionOf(env, r.sessionId).parts], [100, 101, 200, 'R', [5, 6, 7]]);
    assert.ok(!r.warnings.some((w) => /nghe/.test(w)));
    const [mp3] = audioFiles(env, ['nghe.mp3']);
    assert.throws(() => M.createMock({ root: env.root, date: '2026-10-15', title: 'Đọc có nghe', parts: 'R', audio: [mp3] }), /không có câu nghe: bỏ --audio/);
    assert.throws(() => M.createMock({ root: env.root, date: '2026-10-15', title: 'Sai phạm vi', parts: 'abc' }), /--parts phải là full/);
    assert.equal(M.parseScope('Listening'), 'L');
    assert.equal(M.parseScope(undefined), 'full');
    // R: câu 1–100 không tồn tại, nên tệp theo câu của phần nghe bị từ chối
    assert.deepEqual(fs.readdirSync(path.join(env.root, 'content', 'sessions')).length, 2, 'lỗi thì không tạo buổi');
  } finally { env.rm(); }
});

// ---------- khoá đáp án ----------
test('createMock: khoá đủ → answer và answerSource "tai-lieu"; khoá thiếu → null và liệt kê; khoá 1–100 cho phần đọc ánh xạ theo thứ tự', () => {
  const env = mkRoot();
  try {
    let r = M.createMock(full({ root: env.root, key: keyOf(1, 200) }));
    let qs = sessionOf(env, r.sessionId).exercises[0].questions;
    assert.deepEqual([r.answered, r.missing.length], [200, 0]);
    for (const q of qs) {
      assert.equal(q.answerSource, 'tai-lieu');
      assert.ok('ABCD'.slice(0, q.choices).includes(q.answer), `câu ${q.no}: ${q.answer}`);
    }
    assert.ok(!r.warnings.some((w) => /thiếu đáp án/.test(w)));
    // Khoá thiếu: các dạng mà lệnh answers nhận (khoảng, từng cặp, "Câu 5: c")
    r = M.createMock({ root: env.root, date: '2026-10-13', title: 'Khoá thiếu', parts: 'full', key: '1-6: CBADAC\n7 A  8 b\nCâu 101: d\n131: B\n' });
    qs = sessionOf(env, r.sessionId).exercises[0].questions;
    assert.deepEqual([r.answered, r.missing.length, r.missing.includes(9), r.missing.includes(101)], [10, 190, true, false]);
    assert.deepEqual([qs[0].answer, qs[5].answer, qs[6].answer, qs[7].answer, qs[100].answer, qs[130].answer], ['C', 'C', 'A', 'B', 'D', 'B']);
    assert.equal(qs[8].answer, null);
    assert.ok(!('answerSource' in qs[8]), 'câu chưa có đáp án: không ghi answerSource');
    assert.match(r.warnings.join(' | '), /thiếu đáp án 190 câu \(9–100, 102–130, 132–200\)/);
    // Khoá đánh số 1–100 cho đề chỉ phần đọc (101–200): ánh xạ theo thứ tự câu, có cảnh báo để đối chiếu
    r = M.createMock({ root: env.root, date: '2026-10-14', title: 'Phần đọc khoá 1–100', parts: 'R', key: keyOf(1, 100).replace(/^(\d+) /gm, (m, n) => `${n} `) });
    qs = sessionOf(env, r.sessionId).exercises[0].questions;
    assert.deepEqual([r.answered, qs[0].no, qs[0].answer != null], [100, 101, true]);
    assert.match(r.warnings.join(' | '), /khoá đánh số theo thứ tự câu trong đề \(1 = câu đầu tiên\): 1→101/);
    // Câu ngoài đề (khoá có câu 150–160 mà đề chỉ phần nghe): bỏ qua, báo
    r = M.createMock({ root: env.root, date: '2026-10-15', title: 'Khoá thừa', parts: 'L', key: '1 A\n150 B\n151 C\n' });
    assert.deepEqual([r.answered], [1]);
    assert.match(r.warnings.join(' | '), /khoá có câu không thuộc đề, đã bỏ qua: 150–151/);
  } finally { env.rm(); }
});

test('createMock: khoá lỗi (cú pháp, chữ cái vượt số lựa chọn của Part 2) thì không tạo gì và không để lại tệp đã chép', () => {
  const env = mkRoot();
  try {
    const [mp3] = audioFiles(env, ['nghe.mp3']);
    // Part 2 chỉ có A–C: câu 8 ghi D → lỗi (phát hiện sau khi đã chép tệp: hoàn tác)
    assert.throws(() => M.createMock(full({ root: env.root, audio: [mp3], key: '7 A\n8 D\n' })), /khoá đáp án không khớp với đề:\s+câu 8: đáp án "D" vượt quá 3 lựa chọn/);
    assert.deepEqual(fs.readdirSync(path.join(env.root, 'content', 'sessions')), [], 'không tạo buổi');
    assert.deepEqual(fs.readdirSync(path.join(env.root, 'tai-lieu')), [], 'tệp đã chép được hoàn tác, thư mục trống bị dọn');
    // Khoá hai đáp án khác nhau cho một câu; khoá không đọc được cặp nào
    assert.throws(() => M.createMock(full({ root: env.root, key: '101 A\n101 B\n' })), /hai đáp án khác nhau/);
    assert.throws(() => M.createMock(full({ root: env.root, key: 'đáp án sẽ có sau\n' })), /không đọc được cặp "số câu \+ đáp án" nào/);
    assert.throws(() => M.createMock(full({ root: env.root, key: '1-5: ABC' })), /khoảng câu 1–5 cần đúng 5 chữ cái/);
    assert.deepEqual(fs.readdirSync(path.join(env.root, 'content', 'sessions')), []);
    // Khoá chỉ có khoảng trắng: coi như không có khoá
    const r = M.createMock(full({ root: env.root, key: '  \n' }));
    assert.equal(r.answered, 0);
  } finally { env.rm(); }
});

// ---------- tệp nghe ----------
test('createMock: xếp tệp nghe theo tên — một tệp → exam.listening.audio; theo Part → tapes; theo câu và đoạn → audio của câu, đoạn mới; hướng dẫn → directions-N', () => {
  const env = mkRoot();
  try {
    // một tệp (tên tuỳ ý)
    let r = M.createMock(full({ root: env.root, audio: audioFiles(env, ['bat-ky-ten.mp3']) }));
    assert.deepEqual(clone(sessionOf(env, r.sessionId).exercises[0].exam.listening), { audio: `tai-lieu/${r.sessionId}/bat-ky-ten.mp3` });
    // theo Part: các tên nhận dạng trong kế hoạch (part1, Part_2, p3, LC-Part-4, Test1_Part3)
    let names = ['part1.mp3', 'Part_2.mp3', 'p3.mp3', 'LC-Part-4.mp3'];
    r = M.createMock(full({ root: env.root, date: '2026-10-13', title: 'Băng theo Part', audio: audioFiles(env, names) }));
    let ex = sessionOf(env, r.sessionId).exercises[0];
    assert.equal(r.layout, 'tapes');
    assert.deepEqual(ex.exam.listening.tapes.map((t) => [t.part, path.posix.basename(t.audio)]), [['1', 'part1.mp3'], ['2', 'part-2.mp3'], ['3', 'p3.mp3'], ['4', 'lc-part-4.mp3']]);
    assert.ok(!('audio' in ex.exam.listening));
    assert.deepEqual(r.files.filter((f) => f.role === 'audio').length, 4);
    assert.ok(!sessionOf(env, r.sessionId).resources.some((x) => /part|p3/.test(x.url)), 'tệp nghe không vào resources');
    // chỉ hai băng: Part 3–4 chưa có băng (validator sẽ nhắc), vẫn tạo được
    r = M.createMock(full({ root: env.root, date: '2026-10-14', title: 'Hai băng', audio: audioFiles(env, ['Test1_Part1.mp3', 'Test1_Part2.mp3']) }));
    assert.deepEqual(sessionOf(env, r.sessionId).exercises[0].exam.listening.tapes.map((t) => t.part), ['1', '2']);
    // theo câu, đoạn, hướng dẫn
    names = ['directions1.mp3', 'q1.mp3', '07.mp3', 'p3-32-34.mp3', '71-73.mp3', 'huong-dan-part-3.mp3'];
    r = M.createMock(full({ root: env.root, date: '2026-10-15', title: 'Theo câu', audio: audioFiles(env, names) }));
    ex = sessionOf(env, r.sessionId).exercises[0];
    const q = (no) => ex.questions.find((x) => x.no === no);
    assert.equal(r.layout, 'clips');
    assert.ok(!('listening' in ex.exam));
    assert.equal(q(1).audio, `tai-lieu/${r.sessionId}/q1.mp3`);
    assert.equal(q(7).audio, `tai-lieu/${r.sessionId}/07.mp3`);
    assert.deepEqual([q(32).passage, q(33).passage, q(34).passage, q(35).passage], ['p3-32-34', 'p3-32-34', 'p3-32-34', undefined]);
    assert.deepEqual([q(71).passage, q(73).passage, q(74).passage], ['p4-71-73', 'p4-71-73', undefined]);
    assert.deepEqual(clone(ex.passages), [
      { id: 'directions-1', audio: `tai-lieu/${r.sessionId}/directions1.mp3` }, { id: 'p3-32-34', audio: `tai-lieu/${r.sessionId}/p3-32-34.mp3` },
      { id: 'p4-71-73', audio: `tai-lieu/${r.sessionId}/71-73.mp3` }, { id: 'directions-3', audio: `tai-lieu/${r.sessionId}/huong-dan-part-3.mp3` },
    ]);
    // phòng thi dùng đúng lịch này: băng hướng dẫn trước câu đầu của Part, đoạn một lần cho cả ba câu
    const plan = TA.exam.listeningPlan(clone(ex));
    assert.equal(plan.kind, 'clips');
    // (mục không có tệp là câu chưa có băng riêng: người học vẫn thấy câu, băng không phát gì cho nó)
    assert.deepEqual(clone(plan.entries.filter((e) => e.src).map((e) => [e.kind, e.part])), [['directions', '1'], ['question', '1'], ['question', '2'], ['directions', '3'], ['passage', '3'], ['passage', '4']]);
  } finally { env.rm(); }
});

test('createMock: tên tệp nghe lạ, trộn kiểu, trùng, ngoài đề → dừng với lỗi liệt kê tên và các mẫu tên nhận được; không tạo gì', () => {
  const env = mkRoot();
  try {
    const nothing = () => assert.deepEqual([fs.readdirSync(path.join(env.root, 'content', 'sessions')), fs.readdirSync(path.join(env.root, 'tai-lieu'))], [[], []]);
    const call = (names, extra = {}) => () => M.createMock(full({ root: env.root, audio: audioFiles(env, names), ...extra }));
    // tên lạ (kèm tệp hợp lệ): liệt kê đúng tên lạ và cả các mẫu
    assert.throws(call(['part1.mp3', 'bai nghe so 2.mp3']), (e) => {
      assert.match(e.message, /không nhận dạng được tên tệp nghe: "bai nghe so 2\.mp3"/);
      assert.match(e.message, /part1\.mp3, Part_2, p3, LC-Part-4, Test1_Part3: băng theo Part/);
      assert.match(e.message, /q7, 07, p2-07, part1-05: tệp của một câu/);
      assert.match(e.message, /p3-32-34, 32-34, 71-73: tệp của một đoạn/);
      assert.match(e.message, /directions1, huong-dan-part-2: băng hướng dẫn/);
      assert.ok(!/"part1\.mp3"/.test(e.message.split('Đổi tên')[0]), 'chỉ liệt kê tên không nhận dạng được');
      return true;
    });
    nothing();
    // trộn băng theo Part với tệp theo câu
    assert.throws(call(['part1.mp3', 'q7.mp3']), /trộn băng theo Part \("part1\.mp3"\) với tệp theo câu, đoạn hoặc hướng dẫn \("q7\.mp3"\)/);
    // Part 5 không có băng nghe; số câu ngoài 1–100; Part ghi trái số câu
    assert.throws(call(['part1.mp3', 'part5.mp3']), /không nhận dạng được tên tệp nghe: "part5\.mp3"/);
    assert.throws(call(['q1.mp3', '101.mp3']), /không nhận dạng được tên tệp nghe: "101\.mp3"/);
    assert.throws(call(['q1.mp3', 'part1-12.mp3']), /không nhận dạng được tên tệp nghe: "part1-12\.mp3"/);
    // hai tệp cho cùng một Part, cùng một câu, đoạn chồng nhau, câu nằm trong đoạn
    assert.throws(call(['part1.mp3', 'part-1-photographs.mp3']), /Part 1 có 2 tệp \("part1\.mp3", "part-1-photographs\.mp3"\): mỗi Part chỉ một băng/);
    assert.throws(call(['q7.mp3', 'part2-q7.mp3']), /câu 7 có hơn một tệp/);
    assert.throws(call(['32-34.mp3', 'p3-33-35.mp3']), /đoạn 32–34 \("32-34\.mp3"\) chồng đoạn 33–35/);
    assert.throws(call(['32-34.mp3', 'q33.mp3']), /câu 33 \("q33\.mp3"\) nằm trong đoạn 32–34/);
    // tệp của câu mà đề không có (đề L không có câu 101 thì đã bị loại ở tên; đề R không có câu nghe)
    assert.throws(() => M.createMock({ root: env.root, date: '2026-10-12', title: 'Đề nghe', parts: 'L', audio: audioFiles(env, ['q7.mp3', 'q8.mp3']), key: '7 D\n' }), /câu 7: đáp án "D" vượt quá 3 lựa chọn/);
    // đuôi không phải âm thanh trình duyệt phát được; tệp không có
    assert.throws(call(['part1.wma']), /đuôi \.wma trình duyệt có thể không phát được/);
    assert.throws(() => M.createMock(full({ root: env.root, audio: [path.join(env.src, 'khong-co.mp3')] })), /không có tệp .*khong-co\.mp3/);
    nothing();
  } finally { env.rm(); }
});

// ---------- ảnh, PDF ----------
test('createMock: ảnh theo số câu (1.jpg, q3.png, part1-05.png) → questions[].image và resources; một ảnh không số → exam.paper; nhiều ảnh không số, hoặc đã có PDF → lỗi rõ', () => {
  const env = mkRoot();
  try {
    const imgs = (names) => names.map((n, k) => { const f = path.join(env.src, n); fs.writeFileSync(f, png(8 + k, 8, 100 + k)); return f; });
    let r = M.createMock(full({ root: env.root, images: imgs(['1.jpg', 'q3.png', 'part1-05.png']) }));
    let ex = sessionOf(env, r.sessionId).exercises[0];
    const q = (no) => ex.questions.find((x) => x.no === no);
    assert.deepEqual([q(1).image, q(3).image, q(5).image, q(2).image], [`tai-lieu/${r.sessionId}/1.jpg`, `tai-lieu/${r.sessionId}/q3.png`, `tai-lieu/${r.sessionId}/part1-05.png`, undefined]);
    assert.ok(!('paper' in ex.exam));
    assert.deepEqual(sessionOf(env, r.sessionId).resources.map((x) => x.label), ['Ảnh câu 1 (1.jpg)', 'Ảnh câu 3 (q3.png)', 'Ảnh câu 5 (part1-05.png)']);
    // một ảnh duy nhất không có số, không PDF: ảnh trang đề
    r = M.createMock(full({ root: env.root, date: '2026-10-13', title: 'Ảnh đề', images: imgs(['de.png']) }));
    ex = sessionOf(env, r.sessionId).exercises[0];
    assert.equal(ex.exam.paper, `tai-lieu/${r.sessionId}/de.png`);
    assert.ok(!ex.questions.some((x) => x.image));
    // nhiều ảnh không có số: lỗi liệt kê tên và mẫu
    assert.throws(() => M.createMock(full({ root: env.root, date: '2026-10-14', title: 'Nhiều ảnh', images: imgs(['trang-1.png', 'trang-2.png']) })),
      /ảnh không gắn với câu nào: "trang-1\.png", "trang-2\.png".*1\.jpg, q3\.png, part1-05\.png, p3-32-34\.png/);
    // đã có PDF thì ảnh không số là lỗi (không đoán là gì)
    const pdf = path.join(env.src, 'de.pdf');
    fs.writeFileSync(pdf, tinyPdf());
    assert.throws(() => M.createMock(full({ root: env.root, date: '2026-10-14', title: 'PDF và ảnh', pdf, images: imgs(['bia.png']) })), /Đã có PDF đề/);
    // ảnh của câu mà đề không có (đề chỉ phần nghe, ảnh câu 147)
    assert.throws(() => M.createMock({ root: env.root, date: '2026-10-14', title: 'Ảnh ngoài đề', parts: 'L', images: imgs(['147.png']) }), /đề không có câu 147/);
    // ảnh của đoạn (p3-32-34) dùng chung cho các câu của đoạn
    r = M.createMock(full({ root: env.root, date: '2026-10-16', title: 'Ảnh đoạn', images: imgs(['p3-32-34.png']) }));
    ex = sessionOf(env, r.sessionId).exercises[0];
    assert.deepEqual(clone(ex.passages), [{ id: 'p3-32-34', image: `tai-lieu/${r.sessionId}/p3-32-34.png` }]);
    assert.deepEqual(ex.questions.filter((x) => x.passage).map((x) => x.no), [32, 33, 34]);
    // PDF giả (không phải PDF) bị từ chối
    const fake = path.join(env.src, 'gia.pdf');
    fs.writeFileSync(fake, 'không phải pdf');
    assert.throws(() => M.createMock(full({ root: env.root, date: '2026-10-17', title: 'PDF giả', pdf: fake })), /không phải tệp PDF/);
    assert.throws(() => M.createMock(full({ root: env.root, date: '2026-10-17', title: 'Ảnh sai đuôi', images: [path.join(env.src, 'de.pdf')] })), /đuôi \.pdf: dùng \.png, \.jpg/);
  } finally { env.rm(); }
});

// ---------- buổi học đích ----------
test('createMock: từ chối khi ngày đã có buổi (chỉ ra --session); thêm bài vào buổi có sẵn hợp nhất resources, parts, source; id bài không trùng', () => {
  const env = mkRoot();
  try {
    const first = M.createMock(full({ root: env.root, title: 'Đề một', pdf: (() => { const f = path.join(env.src, 'mot.pdf'); fs.writeFileSync(f, tinyPdf('1')); return f; })() }));
    assert.throws(() => M.createMock(full({ root: env.root, title: 'Đề hai' })), (e) => {
      assert.match(e.message, /đã có buổi ngày 2026-10-12: content\/sessions\/2026-10-12-de-thi-de-mot/);
      assert.match(e.message, /--session 2026-10-12-de-thi-de-mot/);
      assert.equal(e.status, 409);
      return true;
    });
    // một buổi học thường ở ngày đó (không phải đề thi) cũng chặn
    fs.mkdirSync(path.join(env.root, 'content', 'sessions', '2026-10-20-part-5'), { recursive: true });
    fs.writeFileSync(path.join(env.root, 'content', 'sessions', '2026-10-20-part-5', 'session.json'), JSON.stringify({ date: '2026-10-20', title: 'Part 5' }));
    assert.throws(() => M.createMock(full({ root: env.root, date: '2026-10-20', title: 'Đề ba' })), /đã có buổi ngày 2026-10-20: content\/sessions\/2026-10-20-part-5/);
    // buổi đã sửa ngày (tên thư mục 10-01, date 10-30): theo ngày thật
    fs.mkdirSync(path.join(env.root, 'content', 'sessions', '2026-10-01-cu'), { recursive: true });
    fs.writeFileSync(path.join(env.root, 'content', 'sessions', '2026-10-01-cu', 'session.json'), JSON.stringify({ date: '2026-10-30', title: 'Buổi cũ dời ngày' }));
    assert.throws(() => M.createMock(full({ root: env.root, date: '2026-10-30', title: 'Đề bốn' })), /đã có buổi ngày 2026-10-30: content\/sessions\/2026-10-01-cu/);
    // thêm vào buổi có sẵn
    const [mp3] = audioFiles(env, ['nghe.mp3']);
    const pdf2 = path.join(env.src, 'hai.pdf');
    fs.writeFileSync(pdf2, tinyPdf('2'));
    const second = M.createMock({ root: env.root, date: '2026-10-12', title: 'Đề một', parts: 'L', sessionId: first.sessionId, audio: [mp3], pdf: pdf2, source: 'Sách B' });
    assert.deepEqual([second.created, second.sessionId, second.exerciseId], [false, first.sessionId, 'de-thi-de-mot-2'], 'trùng id bài thì thêm -2');
    const j = sessionOf(env, first.sessionId);
    assert.deepEqual(j.exercises.map((x) => [x.id, x.scope, x.questions.length]), [['de-thi-de-mot', 'full', 200], ['de-thi-de-mot-2', 'L', 100]]);
    assert.deepEqual(j.resources.map((x) => path.posix.basename(x.url)), ['mot.pdf', 'hai.pdf']);
    assert.deepEqual([j.parts, j.source], [[1, 2, 3, 4, 5, 6, 7], 'Sách B']);
    // thêm lần nữa với cùng nguồn: không nối trùng; mã buổi dạng content/sessions/<id>/ cũng nhận
    M.createMock({ root: env.root, date: '2026-10-12', title: 'Đề một', parts: 'R', sessionId: `content/sessions/${first.sessionId}/`, source: 'Sách B' });
    assert.equal(sessionOf(env, first.sessionId).source, 'Sách B');
    assert.equal(sessionOf(env, first.sessionId).exercises.length, 3);
    assert.throws(() => M.createMock({ root: env.root, date: '2026-10-12', title: 'x y z', sessionId: '2026-10-12-khong-co' }), /không có buổi "2026-10-12-khong-co"/);
    assert.throws(() => M.createMock({ root: env.root, date: '2026-10-12', title: 'x y z', sessionId: '../xx' }), /mã buổi "..\/xx" không hợp lệ/);
    assert.throws(() => M.createMock(full({ root: env.root, date: '2026-02-30', title: 'Ngày ảo' })), /ngày "2026-02-30" phải dạng YYYY-MM-DD và có thật/);
    assert.throws(() => M.createMock(full({ root: env.root, date: '2026-11-01', title: 'ab' })), /tên đề cần 3–120 ký tự/);
    assert.throws(() => M.createMock(full({ root: env.root, date: '2026-11-01', title: 'Giờ sai', time: '25:00' })), /giờ phải dạng HH:MM/);
    assert.equal(sessionOf(env, M.createMock(full({ root: env.root, date: '2026-11-02', title: 'Có giờ', time: '19:30' })).sessionId).time, '19:30');
  } finally { env.rm(); }
});

test('createMock: chép tệp giống hệt không chép lại, tên trùng khác nội dung có hậu tố -2 như attach; dryRun không ghi gì', () => {
  const env = mkRoot();
  try {
    const pdfA = path.join(env.src, 'Đề thi.pdf');
    fs.writeFileSync(pdfA, tinyPdf('A'));
    const dry = M.createMock(full({ root: env.root, pdf: pdfA, dryRun: true }));
    assert.equal(dry.dryRun, true);
    assert.deepEqual([fs.readdirSync(path.join(env.root, 'content', 'sessions')), fs.readdirSync(path.join(env.root, 'tai-lieu'))], [[], []], 'dryRun không ghi gì');
    assert.deepEqual(dry.files.map((f) => [f.url, f.copied]), [['tai-lieu/2026-10-12-de-thi-ets-2024-test-1/de-thi.pdf', null]]);
    const r1 = M.createMock(full({ root: env.root, pdf: pdfA }));
    // cùng buổi, đề thứ hai dùng đúng tệp đó và một tệp khác nội dung cùng tên
    const sub = path.join(env.src, 'khac');
    fs.mkdirSync(sub);
    const pdfB = path.join(sub, 'Đề thi.pdf');
    fs.writeFileSync(pdfB, tinyPdf('B khác'));
    const same = M.createMock({ root: env.root, date: '2026-10-12', title: 'Đề lại', parts: 'R', sessionId: r1.sessionId, pdf: pdfA });
    assert.deepEqual(same.files.map((f) => [f.url, f.copied]), [[`tai-lieu/${r1.sessionId}/de-thi.pdf`, false]], 'tệp giống hệt: dùng lại');
    const other = M.createMock({ root: env.root, date: '2026-10-12', title: 'Đề khác', parts: 'R', sessionId: r1.sessionId, pdf: pdfB });
    assert.deepEqual(other.files.map((f) => [f.url, f.copied]), [[`tai-lieu/${r1.sessionId}/de-thi-2.pdf`, true]], 'khác nội dung: hậu tố -2, không ghi đè');
    assert.deepEqual(fs.readdirSync(path.join(env.root, 'tai-lieu', r1.sessionId)).sort(), ['de-thi-2.pdf', 'de-thi.pdf']);
    assert.equal(fs.readFileSync(path.join(env.root, 'tai-lieu', r1.sessionId, 'de-thi.pdf')).equals(fs.readFileSync(pdfA)), true);
  } finally { env.rm(); }
});

// ---------- parseQuestionBlocks ----------
const blocks = (md) => M.parseQuestionBlocks(md);

test('parseQuestionBlocks: 12 mẫu Markdown của lệnh read — Part 5 một dòng một lựa chọn, bốn lựa chọn một dòng, A. và A), đề và lựa chọn nhiều dòng, Part 6 có (131), Part 2 ba lựa chọn, khối thiếu lựa chọn', () => {
  const opts = (a, b, c, d) => [a, b, c, d];
  // 1. Part 5 chuẩn: mỗi lựa chọn một dòng
  assert.deepEqual(blocks(`101. The quarterly budget report must be submitted ___ Friday at 5 P.M.
(A) until
(B) within
(C) by
(D) since
102. Ms. Nguyen has worked at the Da Nang branch ___ 2019.
(A) for
(B) during
(C) from
(D) since`), [
    { no: 101, prompt: 'The quarterly budget report must be submitted ___ Friday at 5 P.M.', options: opts('until', 'within', 'by', 'since') },
    { no: 102, prompt: 'Ms. Nguyen has worked at the Da Nang branch ___ 2019.', options: opts('for', 'during', 'from', 'since') },
  ]);
  // 2. Bốn lựa chọn trên một dòng
  assert.deepEqual(blocks('103. All employees, ___ part-time staff, must attend. (A) included (B) including (C) include (D) inclusion'),
    [{ no: 103, prompt: 'All employees, ___ part-time staff, must attend.', options: opts('included', 'including', 'include', 'inclusion') }]);
  // 3. Dạng A. mỗi lựa chọn một dòng
  assert.deepEqual(blocks('104. Keep your receipt ___ you return it.\nA. unless\nB. so that\nC. even though\nD. in case'),
    [{ no: 104, prompt: 'Keep your receipt ___ you return it.', options: opts('unless', 'so that', 'even though', 'in case') }]);
  // 4. Dạng A) và dòng 105) cho số câu
  assert.deepEqual(blocks('105) The printer is fast, ___ it costs more.\nA) but\nB) so\nC) or\nD) because'),
    [{ no: 105, prompt: 'The printer is fast, ___ it costs more.', options: opts('but', 'so', 'or', 'because') }]);
  // 5. Dạng A. bốn lựa chọn trên một dòng
  assert.deepEqual(blocks('106. Applicants will be contacted ___ they are reviewed.\nA. as long as B. as well as C. as soon as D. so as to'),
    [{ no: 106, prompt: 'Applicants will be contacted ___ they are reviewed.', options: opts('as long as', 'as well as', 'as soon as', 'so as to') }]);
  // 6. Đề nhiều dòng và lựa chọn dài bị ngắt dòng
  assert.deepEqual(blocks('107. The new printer is fast, ___ it uses more ink\nthan the old model.\n(A) but\n(B) so\n(C) a significant\nincrease in cost\n(D) because'),
    [{ no: 107, prompt: 'The new printer is fast, ___ it uses more ink than the old model.', options: opts('but', 'so', 'a significant increase in cost', 'because') }]);
  // 7. Part 6: đoạn văn có (131) không phải khối câu hỏi; câu hỏi chỉ có lựa chọn (prompt rỗng)
  assert.deepEqual(blocks(`Questions 131-134 refer to the following e-mail.
To: All employees
On Saturday our e-mail server will be (131) ___ to a newer version. (132) ___, the shared calendar will remain available.
We appreciate your (134) ___ as we work.
131. (A) upgrade
(B) upgrading
(C) upgraded
(D) upgrades
132. (A) However (B) Therefore (C) For instance (D) Otherwise
133. (A) Staff who work remotely should also follow these instructions.
(B) The cafeteria menu will change next month.
(C) The server was purchased last year.
(D) Please save all documents before Friday.
134. (A) patient (B) patience (C) patiently (D) patients`), [
    { no: 131, prompt: '', options: opts('upgrade', 'upgrading', 'upgraded', 'upgrades') },
    { no: 132, prompt: '', options: opts('However', 'Therefore', 'For instance', 'Otherwise') },
    { no: 133, prompt: '', options: opts('Staff who work remotely should also follow these instructions.', 'The cafeteria menu will change next month.', 'The server was purchased last year.', 'Please save all documents before Friday.') },
    { no: 134, prompt: '', options: opts('patient', 'patience', 'patiently', 'patients') },
  ]);
  // 8. Part 7: câu hỏi đọc hiểu; đầu trang, tiêu đề phần, chú thích trang của read không dính vào lựa chọn D
  assert.deepEqual(blocks(`PART 7
Directions: In this part you will read a selection of texts.
<!-- Trang 3/4 -->
147. What is the purpose of the notice?
(A) To announce a new policy
(B) To request volunteers
(C) To advertise a sale
(D) To apologize for a delay
<!-- Trang 4/4 -->
Questions 148-150 refer to the following e-mail.
148. Who most likely wrote the e-mail?
(A) A client
(B) A manager
(C) A supplier
(D) A reporter`), [
    { no: 147, prompt: 'What is the purpose of the notice?', options: opts('To announce a new policy', 'To request volunteers', 'To advertise a sale', 'To apologize for a delay') },
    { no: 148, prompt: 'Who most likely wrote the e-mail?', options: opts('A client', 'A manager', 'A supplier', 'A reporter') },
  ]);
  // 9. Part 2 chỉ có ba lựa chọn; Part 3 câu hỏi có bốn
  assert.deepEqual(blocks('7. Where is the meeting? (A) In the lobby. (B) At nine. (C) Yes, I did.\n32. What are the speakers discussing?\n(A) A schedule\n(B) A budget\n(C) A delivery\n(D) A hiring plan'), [
    { no: 7, prompt: 'Where is the meeting?', options: ['In the lobby.', 'At nine.', 'Yes, I did.'] },
    { no: 32, prompt: 'What are the speakers discussing?', options: opts('A schedule', 'A budget', 'A delivery', 'A hiring plan') },
  ]);
  // 10. Khối thiếu lựa chọn: bị bỏ và báo (thiếu (D); không có lựa chọn nào mà đúng số thứ tự câu tiếp theo)
  const rep = M.parseQuestionBlocksReport(`108. Applicants will be contacted ___ their documents.
(A) as long as
(B) as well as
(C) as soon as
109. The affiliate office will remain closed ___ the final inspection.
(A) by
(B) until
(C) while
(D) during
110. Text only with no options at all.
111. Something else
(A) one
(B) two
(C) three
(D) four`);
  assert.deepEqual(rep.blocks.map((b) => b.no), [109, 111]);
  assert.deepEqual(rep.skipped.map((s) => [s.no, s.why]), [[108, 'chỉ thấy 3 lựa chọn (cần 4: (A) (B) (C) (D))'], [110, 'không thấy lựa chọn (A)–(D)']]);
  // 11. Số thập phân ở đầu dòng, "Plan A." giữa câu, chỗ trống kẻ bằng gạch, chấm: không nhầm
  assert.deepEqual(blocks(`3.5 percent of staff chose Plan A. The rest were undecided.
101. Sales rose by 3.5 percent, ------- analysts expected, and ........ more.
(A) as
(B) like
(C) than
(D) so`), [{ no: 101, prompt: 'Sales rose by 3.5 percent, ___ analysts expected, and ___ more.', options: opts('as', 'like', 'than', 'so') }]);
  // 12. Dấu nhấn của DOCX (đậm, gạch chân, chữ màu) bị bỏ khỏi chữ; đúng một lựa chọn bị nhấn thì ghi marked, không tự thành đáp án
  const marked = M.parseQuestionBlocksReport(`101. The report is due ___ Friday.
(A) until
<u>**(B) by**</u>
(C) within
(D) since
102. Ms. Nguyen ___ 2019.
{màu đỏ: (A) since}
(B) for
(C) during
(D) from
103. Tất cả đều đậm.
**(A) a**
**(B) b**
**(C) c**
**(D) d**`);
  assert.deepEqual(marked.blocks.map((b) => [b.no, b.options.join('|'), b.marked ?? null]), [[101, 'until|by|within|since', 'B'], [102, 'since|for|during|from', 'A'], [103, 'a|b|c|d', null]]);
  assert.match(marked.notes.join(' '), /lựa chọn bị nhấn .* ở câu 101 \(B\), 102 \(A\): có thể là đáp án; chỉ coi là đáp án khi tài liệu đánh dấu rõ/);
  // Số câu lặp: giữ bản đầu; số ngoài 1–200 và tệp rỗng
  assert.deepEqual(M.parseQuestionBlocksReport('101. A ___ b.\n(A) x\n(B) y\n(C) z\n(D) w\n101. A ___ b lần nữa.\n(A) 1\n(B) 2\n(C) 3\n(D) 4').notes, ['câu 101 (dòng 6) xuất hiện lần nữa: giữ bản đầu']);
  // số câu lặp: ghi lại (cho mock fill biết có mơ hồ không): cùng chữ với bản đầu thì same, khác chữ thì không; khối lặp thiếu lựa chọn thì không tính
  assert.deepEqual(M.parseQuestionBlocksReport('101. A ___ b.\n(A) x\n(B) y\n(C) z\n(D) w\n101. A ___ b lần nữa.\n(A) 1\n(B) 2\n(C) 3\n(D) 4').duplicates, [{ no: 101, line: 6, same: false }]);
  assert.deepEqual(M.parseQuestionBlocksReport('101. A ___ b.\n(A) x\n(B) y\n(C) z\n(D) w\n101. A ___ b.\n(A) x\n(B) y\n(C) z\n(D) w').duplicates, [{ no: 101, line: 6, same: true }]);
  assert.deepEqual(M.parseQuestionBlocksReport('101. A ___ b.\n(A) x\n(B) y\n(C) z\n(D) w\n101. Cụt.\n(A) 1\n(B) 2').duplicates, []);
  assert.deepEqual(blocks('201. quá lớn\n(A) a\n(B) b\n(C) c\n(D) d\n0. không có'), []);
  assert.deepEqual(blocks(''), []);
  assert.deepEqual(blocks(undefined), []);
});

// ---------- mock import ----------
const SAMPLE_COLS = 'no,part,answer,start,end,prompt,A,B,C,D,explain,transcript,passage,audio,image';

/** XLSX tối thiểu (một sheet, chữ trong ô inlineStr) dựng bằng writeZip: rows là mảng hàng, mỗi hàng mảng ô chữ hoặc số. */
function makeXlsx(rows, { sheet = 'De thi', hidden = [] } = {}) {
  const col = (i) => String.fromCharCode(65 + i);
  const cell = (v, r, c) => (typeof v === 'number' ? `<c r="${col(c)}${r + 1}"><v>${v}</v></c>` : v === '' || v == null ? '' : `<c r="${col(c)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</t></is></c>`);
  const sheetXml = (data) => `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${data.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r, c)).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const sheets = [{ name: sheet, rows, hidden: false }, ...hidden.map((h, i) => ({ name: h.name || `An${i}`, rows: h.rows, hidden: true }))];
  return writeZip([
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>` },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s.rows) })),
  ]);
}
/** Bảng → CSV (ô có dấu phân cách, ngoặc kép, xuống dòng thì đặt trong "…"), có BOM như tệp Excel lưu. */
const csvOf = (rows, d) => `﻿${rows.map((r) => r.map((c) => (/[",;\n\t]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(d)).join('\r\n')}\r\n`;
const ROWS = [
  SAMPLE_COLS.split(','),
  [101, 5, 'C', '', '', 'The report is due ___ Friday.', 'until', 'within', 'by', 'since', 'by + mốc thời gian là hạn chót.', '', '', '', ''],
  [102, 5, 'D', '', '', 'Ms. Nguyen has worked here ___ 2019.', 'for', 'during', 'from', 'since', '', '', '', '', ''],
  [131, 6, 'A', '', '', '', 'upgrade', 'upgrading', 'upgraded', 'upgrades', '', '', 'On Saturday our server will be (131) ___ to a newer version.', '', ''],
  [132, 6, '', '', '', '', 'However', 'Therefore', 'For instance', 'Otherwise', '', '', 'On Saturday our server will be (131) ___ to a newer version.', '', ''],
  [7, 2, 'B', 12.5, 15, '', '', '', '', '', '', '', '', '', ''],
  [8, 2, 'A', 15, 19, '', 'Yes, I did.', 'At nine.', 'In the lobby.', '', '', '', '', '', ''],
];

test('mock import: bảng CSV (; và , và tab, ngoặc kép, ô nhiều dòng) và XLSX cho cùng câu hỏi; đáp án chỉ từ cột answer; mốc start thành cues', () => {
  const env = mkRoot();
  try {
    const write = (name, data) => { const f = path.join(env.src, name); fs.writeFileSync(f, data); return f; };
    const want = M.parseImportFile(write('a.csv', csvOf(ROWS, ','))).questions;
    for (const [name, data] of [['b.csv', csvOf(ROWS, ';')], ['c.tsv', csvOf(ROWS, '\t')], ['d.xlsx', makeXlsx(ROWS)], ['e.txt', csvOf(ROWS, '\t')]]) {
      const got = M.parseImportFile(write(name, data));
      assert.deepEqual(got.questions, want, name);
      assert.equal(got.format, 'bang-tinh', name);
    }
    assert.deepEqual(want.map((q) => q.no), [101, 102, 131, 132, 7, 8]);
    assert.deepEqual(want[0], { no: 101, part: '5', answer: 'C', prompt: 'The report is due ___ Friday.', options: ['until', 'within', 'by', 'since'], explain: 'by + mốc thời gian là hạn chót.' });
    assert.deepEqual(want[4], { no: 7, part: '2', answer: 'B', start: 12.5, end: 15 });
    // XLSX: sheet ẩn (nháp, khoá cũ) không dùng; sheet đúng được chọn
    const withHidden = M.parseImportFile(write('h.xlsx', makeXlsx(ROWS, { hidden: [{ rows: [['no', 'answer'], [101, 'A']] }] })));
    assert.deepEqual([withHidden.sheet, withHidden.questions.length], ['De thi', 6]);
    // dựng đề từ bảng: Part, scope, đáp án, passage dùng chung, Part 2 có lời đọc → transcript
    const r = M.importMock(path.join(env.src, 'a.csv'), { root: env.root, date: '2026-10-20', title: 'Đề tự soạn' });
    assert.equal(r.format, 'bang-tinh');
    const ex = sessionOf(env, r.sessionId).exercises[0];
    assert.deepEqual([ex.kind, ex.scope, ex.questions.map((q) => q.no)], ['mock', 'mix', [7, 8, 101, 102, 131, 132]]);
    const q = (no) => ex.questions.find((x) => x.no === no);
    assert.deepEqual([q(101).answer, q(101).answerSource, q(101).options, q(101).explain], ['C', 'tai-lieu', ['until', 'within', 'by', 'since'], 'by + mốc thời gian là hạn chót.']);
    assert.deepEqual([q(102).answer, q(132).answer, q(132).answerSource], ['D', null, undefined], 'cột answer trống: null, không đoán');
    assert.deepEqual([q(7).choices, q(7).options, q(7).answer], [3, undefined, 'B']);
    assert.equal(q(8).transcript, '(A) Yes, I did.\n(B) At nine.\n(C) In the lobby.', 'lời đọc (A)–(C) của Part 2 vào transcript, không vào options');
    assert.deepEqual([q(131).passage, q(132).passage], ['p131', 'p131']);
    assert.deepEqual(clone(ex.passages), [{ id: 'p131', text: 'On Saturday our server will be (131) ___ to a newer version.' }]);
    assert.ok(r.warnings.some((w) => /câu 8 \(Part 2\): lời đọc \(A\)–\(D\) đặt vào transcript/.test(w)));
    assert.ok(r.warnings.some((w) => /câu 7–8 chưa có chữ, âm thanh hay ảnh và đề không có PDF: validate sẽ báo lỗi/.test(w)), r.warnings.join(' | '));
    // thời gian đọc theo tỉ lệ: 4 câu đọc → ceil(75 × 4 / 100) = 3 phút
    assert.equal(ex.exam.timing.reading, 3);
    assert.ok(!('paper' in ex.exam) && !('listening' in ex.exam));
  } finally { env.rm(); }
});

test('mock import: start thành cues của một tệp nghe liền mạch; cột audio, image chép tệp theo thư mục của bảng; câu Part 3 chung audio thành một đoạn; lỗi hàng thì không ghi gì', () => {
  const env = mkRoot();
  try {
    const write = (name, data) => { const f = path.join(env.src, name); fs.writeFileSync(f, data); return f; };
    const [mp3] = audioFiles(env, ['nghe.mp3']);
    const rows = [['no', 'part', 'answer', 'start'], [1, 1, 'A', 5], [7, 2, 'B', 62.5], [32, 3, 'C', 125]];
    const csv = write('cues.csv', rows.map((r) => r.join(',')).join('\n'));
    const r = M.importMock(csv, { root: env.root, date: '2026-10-21', title: 'Đề có mốc', audio: [mp3] });
    const ex = sessionOf(env, r.sessionId).exercises[0];
    assert.deepEqual(clone(ex.exam.listening), { audio: `tai-lieu/${r.sessionId}/nghe.mp3`, cues: [{ no: 1, start: 5 }, { no: 7, start: 62.5 }, { no: 32, start: 125 }] });
    assert.equal(ex.scope, 'L');
    // mốc không tăng dần theo số câu: lỗi, không tạo gì
    const bad = write('cues-sai.csv', 'no,part,start\n1,1,50\n7,2,10\n');
    assert.throws(() => M.importMock(bad, { root: env.root, date: '2026-10-22', title: 'Mốc sai', audio: [mp3] }), /mốc start phải tăng dần theo số câu: câu 7 \(10 s\) không sau câu 1 \(50 s\)/);
    assert.equal(fs.readdirSync(path.join(env.root, 'content', 'sessions')).length, 1);
    // băng theo Part: mỗi băng tính giây từ 0 nên mốc chỉ phải tăng dần trong từng băng, không phải qua các Part
    const tapes = audioFiles(env, ['part1.mp3', 'part2.mp3']);
    const tcsv = write('bang.csv', 'no,part,answer,start\n1,1,A,5\n2,1,B,12\n7,2,C,4\n8,2,A,9\n');
    const tr = M.importMock(tcsv, { root: env.root, date: '2026-11-02', title: 'Mốc theo băng', audio: tapes });
    const tex = sessionOf(env, tr.sessionId).exercises[0];
    assert.deepEqual(clone(tex.exam.listening.tapes.map((t) => [t.part, t.cues])), [['1', [{ no: 1, start: 5 }, { no: 2, start: 12 }]], ['2', [{ no: 7, start: 4 }, { no: 8, start: 9 }]]]);
    const nSessions = fs.readdirSync(path.join(env.root, 'content', 'sessions')).length;
    const bcsv = write('bang-sai.csv', 'no,part,start\n7,2,9\n8,2,4\n');
    assert.throws(() => M.importMock(bcsv, { root: env.root, date: '2026-11-03', title: 'Mốc sai trong băng', audio: tapes }), /mốc start phải tăng dần theo số câu trong băng Part 2: câu 8 \(4 s\) không sau câu 7 \(9 s\)/);
    assert.equal(fs.readdirSync(path.join(env.root, 'content', 'sessions')).length, nSessions, 'lỗi thì không tạo buổi');
    // start mà không có tệp nghe liền mạch: bỏ, nhắc
    const none = M.importMock(csv, { root: env.root, date: '2026-10-23', title: 'Không tệp nghe' });
    assert.ok(none.warnings.some((w) => /cột start bị bỏ/.test(w)));
    // cột audio, image: đường dẫn tương đối theo thư mục của bảng, chép vào tai-lieu/<id>/; ba câu Part 3 chung một audio → một đoạn
    fs.mkdirSync(path.join(env.src, 'media'));
    fs.writeFileSync(path.join(env.src, 'media', 'hoi-thoai.mp3'), silentWav(5));
    fs.writeFileSync(path.join(env.src, 'media', 'q1.png'), png(8, 8, 50));
    const t = write('media.csv', ['no,part,audio,image', '1,1,,media/q1.png', '32,3,media/hoi-thoai.mp3,', '33,3,media/hoi-thoai.mp3,', '34,3,media/hoi-thoai.mp3,', '71,4,https://example.test/talk.mp3,'].join('\n'));
    const m = M.importMock(t, { root: env.root, date: '2026-10-24', title: 'Đề có tệp' });
    const mx = sessionOf(env, m.sessionId).exercises[0];
    const q = (no) => mx.questions.find((x) => x.no === no);
    assert.equal(q(1).image, `tai-lieu/${m.sessionId}/q1.png`);
    assert.deepEqual([q(32).passage, q(34).passage, q(32).audio], ['p3-32-34', 'p3-32-34', undefined]);
    assert.deepEqual(clone(mx.passages), [{ id: 'p3-32-34', audio: `tai-lieu/${m.sessionId}/hoi-thoai.mp3` }]);
    assert.equal(q(71).audio, 'https://example.test/talk.mp3');
    assert.deepEqual(fs.readdirSync(path.join(env.root, 'tai-lieu', m.sessionId)).sort(), ['hoi-thoai.mp3', 'q1.png']);
    // chọn một: cột audio hoặc --audio
    assert.throws(() => M.importMock(t, { root: env.root, date: '2026-10-25', title: 'Hai nguồn', audio: [mp3] }), /chọn một: tệp nghe theo cột audio của bảng, hoặc --audio/);
    // lỗi hàng: số câu, đáp án, số lựa chọn, câu lặp, thiếu cột no, Part ngoài 1–7 — liệt kê, không ghi gì
    const errs = write('loi.csv', ['no,part,answer,A,B,C,D', 'x,5,A,a,b,c,d', '101,5,E,a,b,c,d', '102,5,A,a,b,,d', '103,9,A,a,b,c,d', '104,5,A,a,b,c,d', '104,5,B,a,b,c,d'].join('\n'));
    assert.throws(() => M.importMock(errs, { root: env.root, date: '2026-10-26', title: 'Bảng lỗi' }), (e) => {
      for (const re of [/hàng dữ liệu 1: số câu "x" không hợp lệ/, /hàng dữ liệu 2 \(câu 101\): đáp án "E" phải là một chữ cái A–D/, /hàng dữ liệu 3 \(câu 102\): cần đủ 4 lựa chọn A, B, C, D \(đang có A, B, D\)/,
        /hàng dữ liệu 4 \(câu 103\): Part "9" phải là 1–7/, /hàng dữ liệu 6: câu 104 bị lặp/]) assert.match(e.message, re);
      return true;
    });
    assert.throws(() => M.parseImportFile('x', { text: 'cột 1,cột 2\n1,2\n', name: 'x.csv' }), /không thấy hàng tiêu đề của bảng: cần cột "no"/);
    assert.equal(fs.readdirSync(path.join(env.root, 'content', 'sessions')).length, 4, 'các lần lỗi không tạo buổi');
  } finally { env.rm(); }
});

test('mock import: Aiken (A. … / ANSWER: D, số câu đầu dòng đề) và GIFT tối thiểu ({ =đúng ~sai }); thiếu số câu, thiếu ANSWER, loại câu không hỗ trợ', () => {
  const aiken = `101. The report is due ___ Friday.
A. until
B. within
C. by
D. since
ANSWER: C

102. Ms. Nguyen
has worked here ___ 2019.
A) for
B) during
C) from
D) since
ANSWER: D

7. Where is the meeting?
A. In the lobby.
B. At nine.
C. Yes, I did.
ANSWER: B

103. Câu chưa có đáp án.
A. a
B. b
C. c
D. d
`;
  const a = M.parseImportFile('x', { text: aiken, name: 'bank.txt' });
  assert.equal(a.format, 'aiken');
  assert.deepEqual(a.questions.map((q) => [q.no, q.answer ?? null, q.options.length]), [[101, 'C', 4], [102, 'D', 4], [7, 'B', 3], [103, null, 4]]);
  assert.equal(a.questions[1].prompt, 'Ms. Nguyen\nhas worked here ___ 2019.');
  assert.deepEqual(a.warnings, ['câu 103: thiếu dòng ANSWER: (đáp án để trống, không đoán)']);
  assert.throws(() => M.parseImportFile('x', { text: 'The report is due ___ Friday.\nA. a\nB. b\nC. c\nD. d\nANSWER: C\n', name: 'x.txt' }), /dòng đề cần có số câu ở đầu/);
  assert.throws(() => M.parseImportFile('x', { text: '101. Đề\nA. a\nB. b\nC. c\nD. d\nANSWER: E\n', name: 'x.txt' }), /ANSWER phải là một chữ cái A–D/);
  assert.throws(() => M.parseImportFile('x', { text: '101. Đề\nA. a\nB. b\nANSWER: A\n', name: 'x.txt' }), /câu 101 cần 4 lựa chọn, đang có 2/);
  const gift = `// Part 5
::101:: The report is due ___ Friday. {
=by #by + mốc thời gian là hạn chót
~until
~within
~since
}

102. Ms. Nguyen has worked here ___ 2019. { ~for ~during ~from =since }

::103:: Escape \\= và \\~ trong đề. { ~a ~b =c ~d }`;
  const g = M.parseImportFile('x', { text: gift, name: 'bank.gift' });
  assert.equal(g.format, 'gift');
  assert.deepEqual(g.questions.map((q) => [q.no, q.answer, q.options.join('|'), q.explain ?? null]), [[101, 'A', 'by|until|within|since', 'by + mốc thời gian là hạn chót'], [102, 'D', 'for|during|from|since', null], [103, 'C', 'a|b|c|d', null]]);
  assert.equal(g.questions[2].prompt, 'Escape = và ~ trong đề.');
  assert.throws(() => M.parseImportFile('x', { text: '::101:: Đúng hay sai? {T}', name: 'x.gift' }), /câu đúng\/sai \{T\}\/\{F\} không hỗ trợ/);
  assert.throws(() => M.parseImportFile('x', { text: '::101:: Hai đáp án đúng { =a =b ~c ~d }', name: 'x.gift' }), /cần đúng một lựa chọn đúng "="/);
  assert.throws(() => M.parseImportFile('x', { text: 'Không số câu { =a ~b ~c ~d }', name: 'x.gift' }), /cần số câu 1–200 ở tiêu đề/);
  assert.throws(() => M.parseImportFile('x', { text: 'chỉ là một đoạn văn bình thường', name: 'x.txt' }), /không nhận ra định dạng của "x\.txt"/);
  // dựng đề từ Aiken kèm --key: khoá điền câu 103 còn trống, khoá khác đáp án trong tệp thì lỗi
  const env = mkRoot();
  try {
    const f = path.join(env.src, 'bank.txt');
    fs.writeFileSync(f, aiken);
    const r = M.importMock(f, { root: env.root, date: '2026-10-27', title: 'Aiken có khoá', key: '103 B\n' });
    const ex = sessionOf(env, r.sessionId).exercises[0];
    assert.deepEqual(ex.questions.map((q) => [q.no, q.answer]), [[7, 'B'], [101, 'C'], [102, 'D'], [103, 'B']]);
    assert.equal(r.format, 'aiken');
    assert.deepEqual(r.missing, []);
    assert.throws(() => M.importMock(f, { root: env.root, date: '2026-10-28', title: 'Khoá xung đột', key: '101 A\n' }), /khoá khác đáp án đã ghi trong bảng: 101 C → A \(tai-lieu\)/);
    assert.deepEqual(fs.readdirSync(path.join(env.root, 'content', 'sessions')).length, 1);
  } finally { env.rm(); }
});

// ---------- mock fill ----------
test('mock fill: điền prompt, options cho Part 3–7 từ chữ của đề; Part 1–2 chỉ thành transcript (không prompt, options); chữ đã có giữ nguyên (--overwrite mới thay); không đụng đáp án; dryRun không ghi', () => {
  const env = mkRoot();
  try {
    const pdf = path.join(env.src, 'de.pdf');
    fs.writeFileSync(pdf, tinyPdf());
    const r = M.createMock(full({ root: env.root, pdf, key: keyOf(1, 200) }));
    const md = `7. Where is the meeting? (A) In the lobby. (B) At nine. (C) Yes, I did.
32. What are the speakers discussing?
(A) A schedule
(B) A budget
(C) A delivery
(D) A hiring plan
101. The report is due ___ Friday.
(A) until
(B) within
(C) by
(D) since
131. (A) upgrade (B) upgrading (C) upgraded (D) upgrades
132. (A) However
(B) Therefore
(C) For instance
108. Cụt: chỉ có ba lựa chọn
(A) a
(B) b
(C) c`;
    const file = path.join(env.src, 'de.md');
    fs.writeFileSync(file, md);
    const before = fs.readFileSync(path.join(env.root, 'content', 'sessions', r.sessionId, 'session.json'), 'utf8');
    const dry = M.fillMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, file, dryRun: true });
    assert.deepEqual([dry.filled, dry.transcribed, dry.dryRun], [[32, 101, 131], [7], true]);
    assert.equal(fs.readFileSync(path.join(env.root, 'content', 'sessions', r.sessionId, 'session.json'), 'utf8'), before, 'dryRun không ghi');
    const res = M.fillMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, file });
    assert.deepEqual(res.filled, [32, 101, 131]);
    assert.deepEqual(res.transcribed, [7], 'câu 7 (Part 2): chữ hiện ra trước khi nghe nên không thành prompt/options, mà là lời đọc (transcript)');
    assert.deepEqual(res.skipped.map((s) => s.no), [132, 108], '132 thiếu (D); 108 thiếu lựa chọn');
    assert.match(res.skipped.find((s) => s.no === 132).why, /khối bị bỏ: chỉ thấy 3 lựa chọn/);
    assert.deepEqual(res.unmatched, [], 'mọi khối đều thuộc đề 200 câu');
    assert.ok(res.notes.some((n) => /Part 6–7: chữ đoạn văn \(passages\) chưa được điền/.test(n)));
    const ex = sessionOf(env, r.sessionId).exercises[0];
    const q = (no) => ex.questions.find((x) => x.no === no);
    assert.deepEqual(clone(q(101)), { id: 'q101', no: 101, part: '5', prompt: 'The report is due ___ Friday.', options: ['until', 'within', 'by', 'since'], answer: q(101).answer, answerSource: 'tai-lieu' });
    assert.ok(!('choices' in q(101)), 'có options thì bỏ choices');
    assert.deepEqual([q(131).prompt, q(131).options], [undefined, ['upgrade', 'upgrading', 'upgraded', 'upgrades']], 'Part 6: chỉ có lựa chọn');
    assert.deepEqual([q(7).options, q(7).prompt, q(7).choices], [undefined, undefined, 3], 'Part 2: không điền prompt, options; giữ choices');
    assert.equal(q(7).transcript, 'Where is the meeting?\n(A) In the lobby.\n(B) At nine.\n(C) Yes, I did.');
    assert.deepEqual(ex.questions.map((x) => x.answer), clone(JSON.parse(before).exercises[0].questions.map((x) => x.answer)), 'không đụng đáp án');
    // chữ đã có: giữ nguyên; --overwrite thay
    fs.writeFileSync(file, '101. Câu đã sửa ___ rồi.\n(A) a\n(B) b\n(C) c\n(D) d');
    const again = M.fillMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, file });
    assert.deepEqual(again.filled, []);
    assert.match(again.skipped[0].why, /đã có chữ/);
    const over = M.fillMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, file, overwrite: true });
    assert.deepEqual(over.filled, [101]);
    assert.equal(sessionOf(env, r.sessionId).exercises[0].questions.find((x) => x.no === 101).prompt, 'Câu đã sửa ___ rồi.');
    // lỗi: buổi, bài, tệp
    assert.throws(() => M.fillMock({ root: env.root, sessionId: '2026-01-01-khong-co', exerciseId: 'x', text: md }), /không có buổi "2026-01-01-khong-co"/);
    assert.throws(() => M.fillMock({ root: env.root, sessionId: r.sessionId, exerciseId: 'khong-co', text: md }), /không có bài "khong-co"; các bài: de-thi-ets-2024-test-1/);
    assert.throws(() => M.fillMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, file: path.join(env.src, 'khong-co.md') }), /không có tệp/);
    assert.deepEqual(M.fillMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, text: 'không có câu hỏi nào' }).filled, []);
    // đề chỉ phần đọc: khối của câu 7 và 32 không thuộc đề, nằm ở unmatched (không bịa câu mới)
    const rr = M.createMock({ root: env.root, date: '2026-10-30', title: 'Chỉ đọc', parts: 'R', pdf });
    const un = M.fillMock({ root: env.root, sessionId: rr.sessionId, exerciseId: rr.exerciseId, text: md });
    assert.deepEqual([un.filled, un.unmatched], [[101, 131], [7, 32]]);
    assert.equal(sessionOf(env, rr.sessionId).exercises[0].questions.length, 100);
  } finally { env.rm(); }
});

test('mock fill: đề không có exam.paper thì nhắc câu còn trống làm validator báo lỗi', () => {
  const env = mkRoot();
  try {
    const r = M.createMock(full({ root: env.root, key: keyOf(1, 200) }));
    const res = M.fillMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, text: '101. A ___ b.\n(A) a\n(B) b\n(C) c\n(D) d' });
    assert.deepEqual(res.filled, [101]);
    assert.ok(res.notes.some((n) => /đề không có exam\.paper: câu còn trống/.test(n)));
  } finally { env.rm(); }
});

// ---------- mock fill: lời đọc Part 1–2 (transcript), đoạn văn Part 6–7 (passages) ----------
// Markdown tự soạn, không chép đề thật
const SCRIPT_MD = [
  '# Script', 'Part 1',
  '1. (A) The man is planting a tree.', '(B) The man is carrying some pots.', '(C) The man is watering some plants.', '(D) The man is sweeping the floor.',
  '2. (A) A woman is waiting at a bus stop. (B) Some cars are parked by a bridge. (C) A bicycle is leaning on a fence. (D) Some people are crossing a street.',
  'Part 2',
  '7. Where is the meeting?', '(A) In the lobby.', '(B) At nine.', '(C) Yes, I did.',
  '8. Who is responsible for ordering supplies?', '(A) The office manager does.', '(B) About twenty boxes.', '(C) At the front desk.',
  '9. Cụt: chỉ có hai lựa chọn', '(A) a', '(B) b',
].join('\n');

test('mock fill: Part 1–2 → transcript từ khối (A)–(D) sau số câu, không điền prompt/options; khối thiếu lựa chọn bỏ; chữ đã có giữ nguyên, --overwrite thay; không đụng đáp án', () => {
  const env = mkRoot();
  try {
    const r = M.createMock(full({ root: env.root, key: keyOf(1, 31) }));
    const jf = path.join(env.root, 'content', 'sessions', r.sessionId, 'session.json');
    const call = (extra) => M.fillMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, ...extra });
    const before = fs.readFileSync(jf, 'utf8');
    const dry = call({ text: SCRIPT_MD, dryRun: true });
    assert.deepEqual([dry.transcribed, dry.filled, dry.passages, dry.dryRun], [[1, 2, 7, 8], [], [], true]);
    assert.equal(fs.readFileSync(jf, 'utf8'), before, 'dryRun không ghi');
    const res = call({ text: SCRIPT_MD });
    assert.deepEqual([res.transcribed, res.filled, res.assigned], [[1, 2, 7, 8], [], []]);
    assert.deepEqual(res.skipped.map((s) => s.no), [9]);
    assert.match(res.skipped[0].why, /khối bị bỏ: chỉ thấy 2 lựa chọn/);
    const ex = sessionOf(env, r.sessionId).exercises[0];
    const q = (no) => ex.questions.find((x) => x.no === no);
    assert.equal(q(1).transcript, '(A) The man is planting a tree.\n(B) The man is carrying some pots.\n(C) The man is watering some plants.\n(D) The man is sweeping the floor.');
    assert.equal(q(2).transcript, '(A) A woman is waiting at a bus stop.\n(B) Some cars are parked by a bridge.\n(C) A bicycle is leaning on a fence.\n(D) Some people are crossing a street.', 'bốn lựa chọn trên một dòng');
    assert.equal(q(7).transcript, 'Where is the meeting?\n(A) In the lobby.\n(B) At nine.\n(C) Yes, I did.', 'Part 2: câu hỏi rồi ba lựa chọn, như content/examples/…-nghe-part1-4');
    assert.equal(q(8).transcript.split('\n').length, 4);
    for (const no of [1, 2, 7, 8]) assert.deepEqual([q(no).prompt, q(no).options, q(no).choices], [undefined, undefined, no < 7 ? 4 : 3], `câu ${no}: chữ hiện ra trước khi nghe, không thành prompt/options`);
    assert.ok(!('transcript' in q(9)) && !('transcript' in q(3)), 'câu không có khối rõ ràng thì để nguyên');
    assert.deepEqual(ex.questions.slice(0, 31).map((x) => x.answer), JSON.parse(before).exercises[0].questions.slice(0, 31).map((x) => x.answer), 'không đụng đáp án');
    assert.deepEqual(Object.keys(q(7)), ['id', 'no', 'part', 'choices', 'answer', 'answerSource', 'transcript'], 'thứ tự khoá như createMock');
    // chạy lại: giữ nguyên; --overwrite thay
    const again = call({ text: SCRIPT_MD });
    assert.deepEqual([again.transcribed, again.skipped.map((s) => s.no)], [[], [1, 2, 7, 8, 9]]);
    assert.match(again.skipped[0].why, /đã có lời đọc \(transcript; giữ nguyên, thay bằng --overwrite/);
    const over = call({ text: SCRIPT_MD.replace('In the lobby.', 'In the hall.'), overwrite: true });
    assert.deepEqual(over.transcribed, [1, 2, 7, 8]);
    assert.match(sessionOf(env, r.sessionId).exercises[0].questions.find((x) => x.no === 7).transcript, /\(A\) In the hall\./);
    // số câu xuất hiện hai lần với chữ khác nhau: không chọn bản nào; cùng chữ thì điền
    const r2 = M.createMock({ root: env.root, date: '2026-10-13', title: 'Lặp', parts: 'L' });
    const twice = M.fillMock({ root: env.root, sessionId: r2.sessionId, exerciseId: r2.exerciseId, text: `${SCRIPT_MD}\n7. Where is the meeting?\n(A) In the hall.\n(B) At nine.\n(C) Yes, I did.` });
    assert.deepEqual(twice.transcribed, [1, 2, 8]);
    assert.match(twice.skipped.find((s) => s.no === 7).why, /xuất hiện hai lần với chữ khác nhau \(dòng \d+ và \d+\)/);
    const same = M.fillMock({ root: env.root, sessionId: r2.sessionId, exerciseId: r2.exerciseId, text: `${SCRIPT_MD}\n7. Where is the meeting?\n(A) In the lobby.\n(B) At nine.\n(C) Yes, I did.` });
    assert.deepEqual(same.transcribed, [7], 'hai lần cùng chữ: không mơ hồ (câu 1, 2, 8 đã điền ở lần trước)');
    // câu không có trong đề (đề chỉ phần đọc): nằm ở unmatched; lời đọc quá dài: bỏ
    const rr = M.createMock({ root: env.root, date: '2026-10-14', title: 'Chỉ đọc', parts: 'R' });
    const un = M.fillMock({ root: env.root, sessionId: rr.sessionId, exerciseId: rr.exerciseId, text: SCRIPT_MD });
    assert.deepEqual([un.transcribed, un.unmatched], [[], [1, 2, 7, 8]]);
    const long = M.fillMock({ root: env.root, sessionId: r2.sessionId, exerciseId: r2.exerciseId, text: `10. ${'long '.repeat(900)}\n(A) a\n(B) b\n(C) c`, overwrite: true });
    assert.deepEqual(long.transcribed, []);
    assert.match(long.skipped[0].why, /lời đọc dài \d+ ký tự, schema cho tối đa 4000/);
  } finally { env.rm(); }
});

const PASSAGES_MD = [
  'PART 6',
  'Directions: Read the texts that follow. A word, phrase, or sentence is missing in parts of each text.',
  'Select the best answer to complete the text.',
  'Questions 131-134 refer to the following e-mail.',
  'To: All employees',
  'On Saturday our server will be (131) ______ to a newer version. (132) ___, the shared calendar will remain available.',
  '133. ___ We appreciate your (134)________ as we work.',
  '131. (A) upgrade', '(B) upgrading', '(C) upgraded', '(D) upgrades',
  '132. (A) However (B) Therefore (C) For instance (D) Otherwise',
  '133. (A) Staff who work remotely should also follow these instructions.', '(B) The cafeteria menu will change next month.', '(C) The server was purchased last year.', '(D) Please save all documents before Friday.',
  '134. (A) patient (B) patience (C) patiently (D) patients',
  'GO ON TO THE NEXT PAGE',
  '<!-- Trang 4/6 -->',
  'Questions 135–138 refer to the following notice.',
  'Notice of closure',
  '(135) ___ the building is closed, please plan (136) ___ the day.',
  '(137) ___ For more (138) ___, call us.',
  '135. (A) while (B) as (C) during (D) after',
  '136. (A) for (B) at (C) by (D) of',
  '137. (A) We apologize. (B) Thank you. (C) See you. (D) Goodbye.',
  '138. (A) inform (B) information (C) informed (D) informing',
  'PART 7',
  'Directions: Read the texts in this part. Each text is followed by several questions.',
  'Questions 147-148 refer to the following text message chain.',
  'Anna: Are you coming to the meeting?',
  'Ben: I will be ten minutes late.',
  '147. What is suggested about Ben?', '(A) He is on vacation.', '(B) He will arrive late.', '(C) He lost his phone.', '(D) He is the manager.',
  '148. Why did Anna write?', '(A) To ask about a meeting', '(B) To cancel an order', '(C) To offer a job', '(D) To sell a car',
  'Questions 176-180 refer to the following e-mail and schedule.',
  'To: Kenji Sato',
  'Dear Mr. Sato, thank you for the visit.',
  'Time Activity',
  '9:00 Welcome',
  '<!-- Bảng (trang 6), dựng từ pdftotext -table: 2 hàng × 2 cột -->',
  '| Time | Activity |', '| --- | --- |', '| 9:00 | Welcome |',
  '176. Why did Ms. Mills write?', '(A) a', '(B) b', '(C) c', '(D) d',
].join('\n');

test('parsePassagesReport: nhóm theo dòng "Questions … refer to", bốn kiểu chỗ trống đánh số, bỏ khối câu hỏi, Directions, GO ON, chú thích trang và bảng dựng lại của read; không có tiêu đề thì vùng chữ có chỗ trống', () => {
  const rep = M.parsePassagesReport(PASSAGES_MD);
  assert.deepEqual(rep.groups.map((g) => [g.from, g.to, g.what, g.blanks]), [
    [131, 134, 'e-mail', [131, 132, 133, 134]], [135, 138, 'notice', [135, 136, 137, 138]],
    [147, 148, 'text message chain', []], [176, 180, 'e-mail and schedule', []],
  ]);
  assert.equal(rep.groups[0].text, 'To: All employees\nOn Saturday our server will be (131) ___ to a newer version. (132) ___, the shared calendar will remain available.\n133. ___ We appreciate your (134)___ as we work.');
  assert.equal(rep.groups[1].text, 'Notice of closure\n(135) ___ the building is closed, please plan (136) ___ the day.\n(137) ___ For more (138) ___, call us.');
  assert.equal(rep.groups[2].text, 'Anna: Are you coming to the meeting?\nBen: I will be ten minutes late.', 'dòng đề 147, 148 và lựa chọn không dính vào đoạn; dòng PART 7, Directions không dính vào đoạn 135–138');
  assert.equal(rep.groups[3].text, 'To: Kenji Sato\nDear Mr. Sato, thank you for the visit.\nTime Activity\n9:00 Welcome', 'bảng dựng lại của read (đã có trong chữ của trang) bỏ, không lặp');
  assert.deepEqual(rep.loose, []);
  assert.deepEqual(M.blankNumbers('a (131) ___ b 132. ___ c (133)________ d (2019) ___ e 1234. ___'), [131, 132, 133]);
  // Một số câu: "Question 150 refers to", "Questions 32 through 34", "Questions 147 and 148"; dòng đề trong nhóm có số khác không phải câu hỏi của nhóm thì giữ
  const odd = M.parsePassagesReport('Question 150 refers to the following advertisement.\nSale 20 percent off.\nQuestions 32 through 34 refer to the following conversation.\nW: Hello.\nQuestions 147 and 148 refer to the following notice.\nDirections to the venue: take Highway 5.\nNo parking.');
  assert.deepEqual(odd.groups.map((g) => [g.from, g.to, g.what, g.text]), [[150, 150, 'advertisement', 'Sale 20 percent off.'], [32, 34, 'conversation', 'W: Hello.'], [147, 148, 'notice', 'Directions to the venue: take Highway 5.\nNo parking.']], 'dòng \"Directions: …\" trong một văn bản là chữ của đoạn, không phải hướng dẫn của đề');
  // Không có dòng "Questions … refer to": vùng chữ liền nhau có chỗ trống đánh số, ngăn bởi khối câu hỏi và dòng PART
  const loose = M.parsePassagesReport('Our office will (131) ___ on Monday. (132) ___ Please call.\n\n131. (A) a (B) b (C) c (D) d\n132. (A) a (B) b (C) c (D) d\n\nThe shop (135) ___ open. We (136) ___ soon.\n\n135. (A) a (B) b (C) c (D) d');
  assert.deepEqual(loose.groups, []);
  assert.deepEqual(loose.loose.map((r) => [r.blanks, r.text]), [[[131, 132], 'Our office will (131) ___ on Monday. (132) ___ Please call.'], [[135, 136], 'The shop (135) ___ open. We (136) ___ soon.']]);
  // đoạn văn ngay sau lựa chọn cuối (không có dòng trống): dòng có chỗ trống đánh số không bị nối vào lựa chọn D, và vẫn là chữ của đoạn
  const glued = 'Questions 131-132 refer to the following notice.\nOur office will be (131) ___ on Monday.\n131. (A) a (B) b (C) c (D) d\n132. (A) one\n(B) two\n(C) three\n(D) four\nWe thank you (132) ___ your patience.';
  assert.deepEqual(M.parseQuestionBlocks(glued).map((b) => [b.no, b.options[3]]), [[131, 'd'], [132, 'four']]);
  assert.equal(M.parsePassagesReport(glued).groups[0].text, 'Our office will be (131) ___ on Monday.\nWe thank you (132) ___ your patience.');
  assert.deepEqual(M.parsePassagesReport('').groups, []);
  assert.deepEqual(M.parsePassagesReport(undefined).loose, []);
});

/** Bài đọc đủ 101–200 kèm PDF (đề in) và khoá: câu khung để fill điền chữ. */
function readingExam(env, extra = {}) {
  const pdf = path.join(env.src, 'de.pdf');
  fs.writeFileSync(pdf, tinyPdf());
  const r = M.createMock({ root: env.root, date: '2026-10-20', title: 'Đề đọc', parts: 'R', pdf, key: keyOf(101, 200), ...extra });
  const get = () => sessionOf(env, r.sessionId).exercises[0];
  return { r, get, fill: (more) => M.fillMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, ...more }) };
}

test('mock fill: Part 6–7 → passages[] (id p<Part>-<từ>-<đến>, chữ giữ nguyên kể cả chỗ trống) và passage của câu theo dòng "Questions … refer to"; đoạn kép gộp một passage; không đụng đáp án', () => {
  const env = mkRoot();
  try {
    const { r, get, fill } = readingExam(env);
    const before = get();
    const dry = fill({ text: PASSAGES_MD, dryRun: true });
    assert.deepEqual(dry.passages.map((p) => [p.id, p.nos, p.status]), [
      ['p6-131-134', [131, 132, 133, 134], 'new'], ['p6-135-138', [135, 136, 137, 138], 'new'],
      ['p7-147-148', [147, 148], 'new'], ['p7-176-180', [176, 177, 178, 179, 180], 'new'],
    ]);
    assert.deepEqual(clone(get()), clone(before), 'dryRun không ghi');
    const res = fill({ text: PASSAGES_MD });
    assert.deepEqual([res.filled.length, res.transcribed, res.assigned.length], [11, [], 15]);
    assert.ok(res.notes.some((n) => /câu 176–180 \(dòng \d+\): nhiều văn bản \(e-mail and schedule\) gộp trong một passage/.test(n)), res.notes.join(' | '));
    assert.ok(!res.notes.some((n) => /Part 6–7: chữ đoạn văn/.test(n)), 'đã có đoạn văn: không nhắc làm tay');
    const ex = get();
    assert.deepEqual(clone(ex.passages), [
      { id: 'p6-131-134', title: 'E-mail', text: 'To: All employees\nOn Saturday our server will be (131) ___ to a newer version. (132) ___, the shared calendar will remain available.\n133. ___ We appreciate your (134)___ as we work.' },
      { id: 'p6-135-138', title: 'Notice', text: 'Notice of closure\n(135) ___ the building is closed, please plan (136) ___ the day.\n(137) ___ For more (138) ___, call us.' },
      { id: 'p7-147-148', title: 'Text message chain', text: 'Anna: Are you coming to the meeting?\nBen: I will be ten minutes late.' },
      { id: 'p7-176-180', title: 'E-mail and schedule', text: 'To: Kenji Sato\nDear Mr. Sato, thank you for the visit.\nTime Activity\n9:00 Welcome' },
    ]);
    const q = (no) => ex.questions.find((x) => x.no === no);
    assert.deepEqual([q(131).passage, q(134).passage, q(135).passage, q(138).passage, q(147).passage, q(148).passage, q(176).passage, q(180).passage, q(149).passage, q(181).passage], ['p6-131-134', 'p6-131-134', 'p6-135-138', 'p6-135-138', 'p7-147-148', 'p7-147-148', 'p7-176-180', 'p7-176-180', undefined, undefined]);
    assert.deepEqual(q(177).options, undefined, 'câu 177 không có khối đề trong tệp: chỉ gắn đoạn văn, chữ lựa chọn không bịa');
    assert.deepEqual(clone(q(131)), { id: 'q131', no: 131, part: '6', passage: 'p6-131-134', options: ['upgrade', 'upgrading', 'upgraded', 'upgrades'], answer: before.questions.find((x) => x.no === 131).answer, answerSource: 'tai-lieu' });
    assert.deepEqual(ex.questions.map((x) => x.answer), before.questions.map((x) => x.answer), 'không đụng đáp án');
    assert.deepEqual(Object.keys(ex), ['id', 'title', 'kind', 'scope', 'instructions', 'exam', 'passages', 'questions'], 'passages nằm trước questions như createMock');
    // chạy lại: không đổi gì, không báo thành công giả
    const again = fill({ text: PASSAGES_MD });
    assert.deepEqual([again.filled, again.assigned, again.passages], [[], [], []]);
    // đoạn đã có chữ giữ nguyên; --overwrite thay chữ (cùng id, giữ title), gắn lại câu
    const edited = PASSAGES_MD.replace('Anna: Are you coming to the meeting?', 'Anna: Are you coming?');
    const keep = fill({ text: edited });
    assert.deepEqual(keep.passages, [], 'chữ đoạn đã có: giữ nguyên');
    assert.equal(get().passages.find((p) => p.id === 'p7-147-148').text.split('\n')[0], 'Anna: Are you coming to the meeting?');
    const over = fill({ text: edited, overwrite: true });
    assert.deepEqual(over.passages.filter((p) => p.status === 'update').map((p) => p.id), ['p7-147-148']);
    assert.equal(get().passages.find((p) => p.id === 'p7-147-148').text.split('\n')[0], 'Anna: Are you coming?');
    assert.equal(get().passages.length, 4, 'không tạo đoạn thứ hai');
    // câu đã có passage khác: giữ nguyên, báo; --overwrite gắn lại
    const jf = path.join(env.root, 'content', 'sessions', r.sessionId, 'session.json');
    const j2 = JSON.parse(fs.readFileSync(jf, 'utf8'));
    j2.exercises[0].passages.push({ id: 'cu', text: 'Đoạn cũ.' });
    j2.exercises[0].questions.find((x) => x.no === 149).passage = 'cu';
    fs.writeFileSync(jf, JSON.stringify(j2, null, 2));
    const md149 = 'Questions 149-150 refer to the following letter.\nDear Sir, we write about your order.\n';
    const blocked = fill({ text: md149 });
    assert.deepEqual([blocked.assigned, blocked.skipped.map((s) => s.no)], [[150], [149]]);
    assert.match(blocked.skipped[0].why, /đã có đoạn văn "cu" \(giữ nguyên; thay bằng --overwrite/);
    assert.deepEqual([get().questions.find((x) => x.no === 149).passage, get().questions.find((x) => x.no === 150).passage], ['cu', 'p7-149-150']);
    const moved = fill({ text: md149, overwrite: true });
    assert.deepEqual(moved.assigned, [149]);
    assert.equal(get().questions.find((x) => x.no === 149).passage, 'p7-149-150');
  } finally { env.rm(); }
});

test('mock fill: Part 6–7 mơ hồ → cảnh báo và không gán (nhóm tranh số câu, chỗ trống ngoài khoảng, Part 6 không có chỗ trống, nhóm không chữ, quá 8000 ký tự); nhóm Part 3–4 và câu ngoài đề bỏ qua lặng lẽ', () => {
  const env = mkRoot();
  try {
    const { get, fill } = readingExam(env);
    const none = (md, re) => {
      const res = fill({ text: md });
      assert.deepEqual([res.passages, res.assigned], [[], []], md.slice(0, 60));
      assert.ok(res.notes.some((n) => re.test(n)), `${re}: ${res.notes.join(' | ')}`);
      return res;
    };
    const blanks = 'Text (131) ___ and (132) ___, (133) ___ then (134) ___.';
    // hai nhóm cùng khoảng câu
    none(`Questions 131-134 refer to the following e-mail.\n${blanks}\nQuestions 131-134 refer to the following memo.\n${blanks}`, /câu 131–134 cũng thuộc đoạn khác \(mơ hồ\); không gán/);
    // chỗ trống nằm ngoài khoảng câu của nhóm
    none(`Questions 131-132 refer to the following e-mail.\n${blanks}`, /chỗ trống 133–134 nằm ngoài khoảng câu của nhóm/);
    // Part 6 mà đoạn không có chỗ trống đánh số
    none('Questions 131-134 refer to the following e-mail.\nDear all, no blanks here.', /Part 6 mà chữ của nhóm không có chỗ trống đánh số/);
    // nhóm không có chữ
    none('Questions 147-148 refer to the following notice.\nQuestions 149-150 refer to the following letter.', /câu 147–148 \(dòng 1\): dòng "Questions … refer to" không kèm chữ đoạn văn nào/);
    // quá 8000 ký tự (schema)
    none(`Questions 147-148 refer to the following notice.\n${'word '.repeat(1700)}`, /chữ đoạn văn dài \d+ ký tự, schema cho tối đa 8000/);
    // Part 6 và Part 7 trong một nhóm
    none(`Questions 146-148 refer to the following notice.\n${'Text (146) ___ here.'}`, /nhóm trải qua hai Part \(6, 7\)/);
    // nhóm Part 3–4 (không có chữ đọc hiểu), câu ngoài đề (đề chỉ 101–200): im lặng
    const quiet = fill({ text: 'Questions 32 through 34 refer to the following conversation.\nW: Hello.\nQuestions 201-202 refer to the following notice.\nNo parking.', dryRun: true });
    assert.deepEqual([quiet.passages, quiet.assigned, quiet.notes], [[], [], []]);
    // không có tiêu đề: một vùng chữ có ≤ 4 chỗ trống liền nhau thì gán; nhiều vùng ngăn bởi khối câu hỏi cũng gán từng vùng; vùng nhiều chỗ trống hoặc cách quãng thì cảnh báo
    const one = fill({ text: 'Our office will be (131) ___ on Monday. (132) ___ Please call us (133) ___ then, for any (134) ___.', dryRun: true });
    assert.deepEqual(one.passages.map((p) => [p.id, p.nos]), [['p6-131-134', [131, 132, 133, 134]]]);
    const two = fill({ text: 'Our office will (131) ___ on Monday. (132) ___ Please call.\n\n131. (A) a (B) b (C) c (D) d\n132. (A) a (B) b (C) c (D) d\n\nThe shop (135) ___ open. We (136) ___ soon.\n\n135. (A) a (B) b (C) c (D) d', dryRun: true });
    assert.deepEqual(two.passages.map((p) => [p.id, p.nos]), [['p6-131-132', [131, 132]], ['p6-135-136', [135, 136]]]);
    none('A (131) ___ b (132) ___ c (133) ___ d (134) ___ e (135) ___ f (136) ___.', /không rõ đoạn gồm những câu nào/);
    none('A (131) ___ b (133) ___ c.', /không rõ đoạn gồm những câu nào/);
    assert.deepEqual(clone(get()).passages, undefined, 'không ghi gì khi mơ hồ');
  } finally { env.rm(); }
});

test('CLI mock fill: đọc đề từ stdin ("-"), in từng loại (prompt/options, lời đọc, đoạn văn), --dry-run, mã thoát 1 khi không có gì mới; validate 0 lỗi sau khi điền; build', () => {
  const p = tmpProject('nhip-mock-fill-');
  try {
    const cli = cliAt(p.root);
    fs.mkdirSync(path.join(p.root, 'src'));
    fs.writeFileSync(path.join(p.root, 'src', 'de.pdf'), tinyPdf());
    let r = cli(['mock', 'new', '--date', '2026-10-20', '--title', 'Đề đọc', '--parts', 'R', '--pdf', 'src/de.pdf', '--key', '-'], { input: keyText(101, 200, { partOfNo }) });
    assert.equal(r.status, 0, r.stderr);
    const id = '2026-10-20-de-thi-de-doc';
    const eid = 'de-thi-de-doc';
    r = cli(['mock', 'fill', id, eid, '-', '--dry-run'], { input: PASSAGES_MD });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Xem trước \(chưa ghi gì\): điền 15 câu của "de-thi-de-doc" \(\d+ khối đọc được\)/);
    assert.match(r.stdout, /prompt, options: câu 131–138, 147–148, 176/);
    assert.match(r.stdout, /đoạn văn "p6-131-134": câu 131–134 · \d+ ký tự/);
    assert.match(r.stdout, /đoạn văn "p7-176-180": câu 176–180 · \d+ ký tự/);
    r = cli(['mock', 'fill', id, eid, '-'], { input: PASSAGES_MD });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /✔ Điền chữ đề cho 15 câu của "de-thi-de-doc"/);
    r = cli(['validate']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /1 buổi · 0 lỗi/);
    r = cli(['mock', 'fill', id, eid, '-'], { input: PASSAGES_MD });
    assert.equal(r.status, 1, 'chạy lại: không điền thêm được gì');
    assert.match(r.stderr, /Không điền được câu nào/);
    // --json: một dòng JSON có đủ trường
    r = cli(['mock', 'fill', id, eid, '-', '--dry-run', '--json'], { input: PASSAGES_MD });
    const j = JSON.parse(r.stdout);
    assert.deepEqual([r.status, j.filled, j.transcribed, j.passages, j.blocks > 0], [1, [], [], [], true]);
    // câu hỏi trong tệp .md: đọc từ đường dẫn như trước
    fs.writeFileSync(path.join(p.root, 'src', 'de.md'), '101. The report is due ___ Friday.\n(A) until\n(B) within\n(C) by\n(D) since\n');
    r = cli(['mock', 'fill', id, eid, 'src/de.md']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /prompt, options: câu 101/);
    r = cli(['build']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(fs.readFileSync(path.join(p.root, 'data', 'content.js'), 'utf8').includes('p6-131-134'));
  } finally { p.rm(); }
});

// ---------- Lệnh trên bản sao tạm của dự án ----------
test('CLI mock new: dựng đề từ tệp trong hộp thư, in cây câu hỏi theo Part và chỗ thiếu đáp án; validate 0 lỗi 0 lưu ý; build ra data/content.js; --dry-run không ghi; khoá qua stdin', () => {
  const p = tmpProject('nhip-mock-cli-');
  try {
    const cli = cliAt(p.root);
    const inbox = path.join(p.root, 'content', '_inbox', '2026-10-12');
    fs.mkdirSync(inbox, { recursive: true });
    ['part1.mp3', 'part2.mp3', 'part3.mp3', 'part4.mp3'].forEach((n, k) => fs.writeFileSync(path.join(inbox, n), silentWav(3 + k * 0.5)));
    fs.writeFileSync(path.join(inbox, 'Đề thi.pdf'), tinyPdf('Test'));
    fs.writeFileSync(path.join(inbox, 'khoa.txt'), keyOf(1, 190));
    const args = ['mock', 'new', '--date', '2026-10-12', '--title', 'ETS 2024 Test 1', '--source', 'ETS 2024',
      '--audio', ...['part1', 'part2', 'part3', 'part4'].map((n) => `content/_inbox/2026-10-12/${n}.mp3`), '--pdf', 'content/_inbox/2026-10-12/Đề thi.pdf', '--key', 'content/_inbox/2026-10-12/khoa.txt'];
    let r = cli([...args, '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Xem trước \(chưa ghi gì\): buổi mới content\/sessions\/2026-10-12-de-thi-ets-2024-test-1\/ · bài "de-thi-ets-2024-test-1" · 200 câu \(Thứ Hai 2026-10-12\)/);
    assert.deepEqual(fs.readdirSync(path.join(p.root, 'content', 'sessions')), [], '--dry-run không ghi');
    r = cli(args);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /✔ Tạo content\/sessions\/2026-10-12-de-thi-ets-2024-test-1\/ · bài "de-thi-ets-2024-test-1" · 200 câu/);
    assert.match(r.stdout, /Phần nghe: băng theo Part/);
    assert.match(r.stdout, /Part 1 · Mô tả tranh +1–6 +6 +6\/6/);
    assert.match(r.stdout, /Part 7 · Đọc hiểu +147–200 +54 +44\/54/);
    assert.match(r.stdout, /Tổng: 200 câu · đáp án 190\/200/);
    assert.match(r.stdout, /▲ thiếu đáp án 10 câu \(191–200\)/);
    assert.match(r.stdout, /Tiếp theo: điền đáp án khi có khoá: node tools\/content\.mjs answers 2026-10-12-de-thi-ets-2024-test-1 de-thi-ets-2024-test-1 <tệp-khoá>/);
    const id = '2026-10-12-de-thi-ets-2024-test-1';
    assert.deepEqual(fs.readdirSync(path.join(p.root, 'tai-lieu', id)).sort(), ['de-thi.pdf', 'khoa.txt', 'part1.mp3', 'part2.mp3', 'part3.mp3', 'part4.mp3']);
    assert.ok(fs.existsSync(path.join(inbox, 'khoa.txt')) && fs.existsSync(path.join(inbox, 'part1.mp3')), 'tệp trong hộp thư giữ nguyên (chép, không di chuyển)');
    const j = readJSON(path.join(p.root, 'content', 'sessions', id, 'session.json'));
    assert.deepEqual(j.resources.map((x) => x.url), [`tai-lieu/${id}/de-thi.pdf`], 'tệp khoá và tệp nghe không vào resources');
    // validator 0 lỗi 0 lưu ý (thiếu 10/200 = 5%), build, status thấy câu thiếu đáp án
    r = cli(['validate']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /1 buổi · 0 lỗi · 0 lưu ý/);
    r = cli(['build']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(fs.existsSync(path.join(p.root, 'data', 'content.js')));
    r = cli(['status']);
    assert.match(r.stdout, /10 câu chưa có \(null\)/);
    assert.match(r.stdout, /khoa\.txt .*đã chép: tai-lieu\/2026-10-12-de-thi-ets-2024-test-1\/khoa\.txt/, 'status hiện tệp hộp thư đã chép');
    // điền nốt đáp án bằng answers (lệnh có sẵn), validator vẫn sạch
    r = cli(['answers', id, 'de-thi-ets-2024-test-1', '-'], { input: keyOf(191, 200) });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /Mọi câu trong bài đã có đáp án/);
    // đề thứ hai cùng ngày: từ chối, chỉ ra --session; thêm vào buổi bằng --session, khoá qua stdin
    r = cli(['mock', 'new', '--date', '2026-10-12', '--title', 'Đề phần đọc', '--parts', 'R']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /đã có buổi ngày 2026-10-12: content\/sessions\/2026-10-12-de-thi-ets-2024-test-1.*--session 2026-10-12-de-thi-ets-2024-test-1/);
    r = cli(['mock', 'new', '--date', '2026-10-12', '--title', 'Đề phần đọc', '--parts', 'R', '--session', id, '--key', '-'], { input: '101-130: ABCDABCDABCDABCDABCDABCDABCDAB\n' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Thêm bài vào content\/sessions\/2026-10-12-de-thi-ets-2024-test-1\/ · bài "de-thi-de-phan-doc" · 100 câu/);
    assert.match(r.stdout, /Tổng: 100 câu · đáp án 30\/100/);
    assert.equal(readJSON(path.join(p.root, 'content', 'sessions', id, 'session.json')).exercises.length, 2);
  } finally { p.rm(); }
});

test('CLI mock: tên tệp lạ, tệp ngoài dự án cần --ngoai-du-an, cờ lạ, thiếu đối số; nhận nhiều tệp sau --audio và --image', () => {
  const p = tmpProject('nhip-mock-cli-');
  try {
    const cli = cliAt(p.root);
    const src = path.join(p.root, 'src');
    fs.mkdirSync(src);
    fs.writeFileSync(path.join(src, 'part1.mp3'), silentWav(3));
    fs.writeFileSync(path.join(src, 'bai 2.mp3'), silentWav(3.5));
    let r = cli(['mock', 'new', '--date', '2026-10-12', '--title', 'Tên lạ', '--audio', 'src/part1.mp3', 'src/bai 2.mp3']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /không nhận dạng được tên tệp nghe: "bai 2\.mp3"/);
    assert.deepEqual(fs.readdirSync(path.join(p.root, 'content', 'sessions')), [], 'không tạo gì');
    // nhiều ảnh sau một cờ --image, đặt tên theo số câu
    fs.writeFileSync(path.join(src, '1.png'), png(8, 8, 10));
    fs.writeFileSync(path.join(src, '2.png'), png(9, 8, 20));
    r = cli(['mock', 'new', '--date', '2026-10-12', '--title', 'Nhiều ảnh', '--parts', 'L', '--image', 'src/1.png', 'src/2.png']);
    assert.equal(r.status, 0, r.stderr);
    const ex = readJSON(path.join(p.root, 'content', 'sessions', fs.readdirSync(path.join(p.root, 'content', 'sessions'))[0], 'session.json')).exercises[0];
    assert.deepEqual(ex.questions.slice(0, 3).map((q) => !!q.image), [true, true, false]);
    // tệp ngoài dự án và ngoài thư mục tạm của máy: cần --ngoai-du-an (outsideSpot: đúng cả khi dự án đang chạy test nằm trong thư mục tạm)
    const away = outsideSpot(p.dir);
    fs.writeFileSync(path.join(away.dir, 'part1.mp3'), silentWav(3));
    r = cli(['mock', 'new', '--date', '2026-10-13', '--title', 'Ngoài dự án', '--audio', path.join(away.dir, 'part1.mp3')], { env: away.env });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /nằm ngoài dự án.*--ngoai-du-an/);
    r = cli(['mock', 'new', '--date', '2026-10-13', '--title', 'Ngoài dự án', '--audio', path.join(away.dir, 'part1.mp3'), '--ngoai-du-an'], { env: away.env });
    assert.equal(r.status, 0, r.stderr);
    // du-lieu/ là dữ liệu học của người học: như tệp ngoài dự án, chỉ đọc khi người học nói rõ (--ngoai-du-an)
    fs.mkdirSync(path.join(p.root, 'du-lieu'));
    fs.writeFileSync(path.join(p.root, 'du-lieu', 'bai.mp3'), silentWav(3));
    r = cli(['mock', 'new', '--date', '2026-10-16', '--title', 'Từ du-lieu', '--audio', 'du-lieu/bai.mp3']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /trong du-lieu\/.*--ngoai-du-an/);
    assert.ok(!fs.readdirSync(path.join(p.root, 'content', 'sessions')).some((d) => d.startsWith('2026-10-16')), 'không tạo buổi');
    // khoá DOCX, PDF bị từ chối (đọc byte nén như chữ từng ghi ra đáp án ngẫu nhiên)
    fs.writeFileSync(path.join(src, 'khoa.pdf'), tinyPdf());
    r = cli(['mock', 'new', '--date', '2026-10-14', '--title', 'Khoá PDF', '--key', 'src/khoa.pdf']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /là tệp pdf, không phải tệp chữ/);
    // đối số
    assert.match(cli(['mock', 'new', '--date', '2026-10-15']).stderr, /Cần --date YYYY-MM-DD và --title/);
    assert.match(cli(['mock', 'new', '--date', '2026-10-15', '--title', 'Cờ lạ', '--xyz', '1']).stderr, /không hiểu --xyz/);
    assert.match(cli(['mock', 'new', '--date', '2026-10-15', '--title', 'Thiếu tệp', '--audio']).stderr, /--audio cần ít nhất một tệp/);
    assert.match(cli(['mock', 'new', 'thừa', '--date', '2026-10-15', '--title', 'Thừa']).stderr, /Thừa đối số: thừa/);
    assert.match(cli(['mock']).stderr, /Dùng:\s+node tools\/content\.mjs mock new/);
    assert.match(cli(['mock', 'fill', 'chỉ-một']).stderr, /Dùng:/);
    assert.match(cli(['help']).stdout, /mock new --date YYYY-MM-DD --title/);
  } finally { p.rm(); }
});

test('CLI mock import và mock fill: bảng CSV mẫu → đề; điền chữ từ Markdown; verify cấu trúc không báo lỗi; mock fill từ tệp .md trong .tmp/', () => {
  const p = tmpProject('nhip-mock-cli-');
  try {
    const cli = cliAt(p.root);
    const f = path.join(p.root, 'bank.csv');
    fs.writeFileSync(f, csvOf(ROWS, ','));
    fs.mkdirSync(path.join(p.root, 'src'));
    fs.writeFileSync(path.join(p.root, 'src', 'nghe.mp3'), silentWav(3));
    // không có tệp nghe: câu Part 2 trống, lệnh nói trước là validate sẽ báo lỗi
    let r = cli(['mock', 'import', 'bank.csv', '--date', '2026-10-20', '--title', 'Đề tự soạn', '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /câu 7–8 chưa có chữ, âm thanh hay ảnh/);
    r = cli(['mock', 'import', 'bank.csv', '--date', '2026-10-20', '--title', 'Đề tự soạn', '--audio', 'src/nghe.mp3', '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Định dạng nhập: bảng theo mẫu cột/);
    assert.match(r.stdout, /Xem trước \(chưa ghi gì\)/);
    r = cli(['mock', 'import', 'bank.csv', '--date', '2026-10-20', '--title', 'Đề tự soạn', '--audio', 'src/nghe.mp3']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Đáp án|đáp án/);
    const id = '2026-10-20-de-thi-de-tu-soan';
    r = cli(['validate']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /1 buổi · 0 lỗi/);
    // mock fill từ Markdown trong .tmp/ của dự án
    const mk = path.join(p.root, '.tmp');
    fs.mkdirSync(mk, { recursive: true });
    fs.writeFileSync(path.join(mk, 'de.md'), '131. (A) upgrade (B) upgrading (C) upgraded (D) upgrades\n');
    r = cli(['mock', 'fill', id, 'de-thi-de-tu-soan', '.tmp/de.md', '--overwrite']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /✔ Điền chữ đề cho 1 câu của "de-thi-de-tu-soan"/);
    r = cli(['mock', 'fill', id, 'de-thi-de-tu-soan', '.tmp/de.md']);
    assert.equal(r.status, 1, 'không điền được câu nào (đã có chữ)');
    assert.match(r.stdout, /đã có chữ/);
    assert.match(r.stderr, /Không điền được câu nào/);
    // tệp nhập sai
    fs.writeFileSync(path.join(p.root, 'sai.csv'), 'no,answer\n101,Z\n');
    r = cli(['mock', 'import', 'sai.csv', '--date', '2026-10-21', '--title', 'Sai']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /đáp án "Z" phải là một chữ cái A–D/);
    assert.deepEqual(fs.readdirSync(path.join(p.root, 'content', 'sessions')), [id], 'lỗi thì không ghi gì');
  } finally { p.rm(); }
});

test('mock new và attach chép tệp giống nhau: cùng tên ASCII, tệp giống hệt không chép lại, tên trùng thêm -2', () => {
  const p = tmpProject('nhip-mock-cli-');
  try {
    const cli = cliAt(p.root);
    const src = path.join(p.root, 'src');
    fs.mkdirSync(src);
    const odd = 'Nghe Part 1 (bản 2).MP3';
    fs.writeFileSync(path.join(src, odd), silentWav(3));
    const r = cli(['mock', 'new', '--date', '2026-10-12', '--title', 'So với attach', '--audio', `src/${odd}`]);
    assert.equal(r.status, 0, r.stderr);
    const id = '2026-10-12-de-thi-so-voi-attach';
    // attach chép cùng tệp vào buổi: nhận ra tệp giống hệt đã chép (cùng tên), không tạo bản thứ hai
    const a = cli(['attach', id, `src/${odd}`, '--no-resource']);
    assert.equal(a.status, 0, a.stderr);
    assert.match(a.stdout, /tai-lieu\/2026-10-12-de-thi-so-voi-attach\/nghe-part-1-ban-2\.mp3/);
    assert.match(a.stdout, /đã có tệp giống hệt, không chép lại/);
    assert.deepEqual(fs.readdirSync(path.join(p.root, 'tai-lieu', id)), ['nghe-part-1-ban-2.mp3']);
  } finally { p.rm(); }
});

test('Mẫu docs/mau: de-thi.csv và de-thi.xlsx cùng một bảng; nhập được, dựng đề rồi validate 0 lỗi 0 lưu ý (kèm một tệp nghe); đủ các cột của kế hoạch', () => {
  const csv = M.parseImportFile(path.join(REAL_ROOT, 'docs', 'mau', 'de-thi.csv'));
  const xlsx = M.parseImportFile(path.join(REAL_ROOT, 'docs', 'mau', 'de-thi.xlsx'));
  assert.equal(csv.format, 'bang-tinh');
  assert.equal(xlsx.sheet, 'De thi');
  assert.deepEqual(clone(xlsx.questions), clone(csv.questions), 'hai tệp mẫu cùng nội dung');
  assert.deepEqual(csv.questions.map((q) => [q.no, q.part]), [[1, '1'], [2, '1'], [7, '2'], [8, '2'], [32, '3'], [71, '4'], [101, '5'], [102, '5'], [131, '6'], [132, '6'], [147, '7']]);
  assert.deepEqual(M.COLUMNS, 'no,part,answer,start,end,prompt,A,B,C,D,explain,transcript,passage,audio,image'.split(','));
  const head = fs.readFileSync(path.join(REAL_ROOT, 'docs', 'mau', 'de-thi.csv'), 'utf8').replace(/^\ufeff/, '').split(/\r?\n/)[0];
  assert.equal(head, M.COLUMNS.join(','), 'hàng tiêu đề của mẫu đúng thứ tự cột');
  // mọi dạng câu có mặt: Part 1–2 có lời đọc, Part 3–4 có lựa chọn, Part 6 có đoạn văn dùng chung, đáp án chỉ từ cột answer
  const q = (no) => csv.questions.find((x) => x.no === no);
  assert.ok(q(1).transcript && !q(1).options && q(32).options.length === 4 && q(131).passage === q(132).passage);
  assert.ok(csv.questions.every((x) => /^[A-D]$/.test(x.answer)));
  const p = tmpProject('nhip-mau-');
  try {
    const cli = cliAt(p.root);
    fs.mkdirSync(path.join(p.root, 'src'));
    fs.writeFileSync(path.join(p.root, 'src', 'nghe.mp3'), silentWav(300));
    fs.copyFileSync(path.join(REAL_ROOT, 'docs', 'mau', 'de-thi.xlsx'), path.join(p.root, 'src', 'de-thi.xlsx'));
    let r = cli(['mock', 'import', 'src/de-thi.xlsx', '--date', '2026-10-12', '--title', 'Mẫu cột', '--audio', 'src/nghe.mp3']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Tổng: 11 câu · đáp án 11\/11/);
    r = cli(['validate']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /1 buổi · 0 lỗi · 0 lưu ý/);
    r = cli(['build']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
  } finally { p.rm(); }
});

// ---------- POST /api/mock trên máy chủ tạm (bản sao tạm của dự án, cổng ngẫu nhiên, dữ liệu riêng) ----------
let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skipSrv = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const srv = sqliteOk ? await import('../server.mjs') : null;

async function startMockServer() {
  const p = tmpProject('nhip-mock-srv-');
  fs.mkdirSync(path.join(p.root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(p.root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  const probe = (await import('node:net')).createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => { const x = probe.address().port; probe.close(() => r(x)); }));
  const app = await srv.createServer({ root: p.root, dataDir: path.join(p.dir, 'du-lieu'), port, log: () => {} });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const page = await fetch(`${base}/`);
  const cookie = (page.headers.get('set-cookie') || '').split(';')[0];
  const req = (u, opts = {}) => fetch(base + u, { ...opts, headers: { Cookie: cookie, ...(opts.headers || {}) } });
  const write = (u, body, headers = {}) => req(u, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-Nhip': '1', ...headers } });
  /** Gửi một tệp vào hộp thư như trang "Gửi tài liệu"; trả về đường dẫn tương đối ghi trong phản hồi. */
  const upload = async (date, name, buf, type = 'application/octet-stream') => {
    const r = await req(`/api/inbox?date=${date}&name=${encodeURIComponent(name)}`, { method: 'POST', body: buf, headers: { 'X-Nhip': '1', 'Content-Type': type } });
    assert.equal(r.status, 200, await r.clone().text());
    return (await r.json()).file;
  };
  return { p, root: p.root, base, port, cookie, req, write, upload, close: async () => { await app.close(); p.rm(); } };
}
/** Đọc luồng SSE tới khi thấy `want`; hết hạn thì ném lỗi. */
async function waitEvent(s, want, trigger, ms = 10000) {
  const ctrl = new AbortController();
  const es = await s.req('/api/events', { signal: ctrl.signal });
  const reader = es.body.getReader();
  const got = (async () => { let t = ''; for (;;) { const { value, done } = await reader.read(); if (done) return t; t += Buffer.from(value).toString(); if (t.includes(want)) return t; } })();
  let timer;
  try {
    const out = await trigger();
    const seen = await Promise.race([got, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`không thấy "${want}" trong ${ms} ms`)), ms); })]);
    return { out, seen };
  } finally { clearTimeout(timer); ctrl.abort(); got.catch(() => {}); }
}

test('POST /api/mock: tệp trong hộp thư → đề; xem trước dryRun không ghi; build; SSE content; ngày đã có buổi → 409 kèm buổi, thêm bằng sessionId', { skip: skipSrv }, async () => {
  const s = await startMockServer();
  try {
    const day = '2026-10-12';
    const files = [];
    for (const [k, n] of ['part1.mp3', 'part2.mp3', 'part3.mp3', 'part4.mp3'].entries()) files.push({ path: await s.upload(day, n, silentWav(3 + k * 0.5), 'audio/mpeg'), role: 'audio' });
    files.push({ path: await s.upload(day, 'Đề thi.pdf', tinyPdf('Test 1'), 'application/pdf'), role: 'pdf' });
    const key = keyOf(1, 187);
    const body = { date: day, title: 'ETS 2024 Test 1', parts: 'full', source: 'ETS 2024 (sách của người học)', key, files };
    // xem trước: không ghi gì, không build, trả lưới đáp án, thiếu, cảnh báo
    let r = await s.write('/api/mock', { ...body, dryRun: true });
    assert.equal(r.status, 200, await r.clone().text());
    let j = await r.json();
    assert.deepEqual([j.ok, j.dryRun, j.built, j.layout, j.scope, j.count, j.answered, j.missing.length], [true, true, null, 'tapes', 'full', 200, 187, 13]);
    assert.deepEqual(j.missing, [188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200]);
    assert.equal(j.missingText, '188–200');
    assert.equal(j.conflict, null);
    assert.equal(j.answers['1'], keyOf(1, 1).trim().split(' ')[1]);
    assert.ok(j.warnings.some((w) => /thiếu đáp án 13 câu \(188–200\)/.test(w)), j.warnings.join(' | '));
    assert.deepEqual(j.partRows.map((x) => [x.part, x.count]), [[1, 6], [2, 25], [3, 39], [4, 30], [5, 30], [6, 16], [7, 54]]);
    assert.deepEqual(fs.readdirSync(path.join(s.root, 'content', 'sessions')), [], 'dryRun không tạo buổi');
    assert.deepEqual(fs.readdirSync(path.join(s.root, 'tai-lieu')), [], 'dryRun không chép tệp');
    assert.ok(!fs.existsSync(path.join(s.root, 'data', 'content.js')), 'dryRun không build');
    // tạo thật: build chạy, SSE "content" báo trang nạp lại nội dung
    const { out, seen } = await waitEvent(s, 'event: content', () => s.write('/api/mock', body));
    assert.equal(out.status, 200, await out.clone().text());
    j = await out.json();
    assert.match(seen, /event: content/);
    assert.deepEqual([j.ok, j.created, j.built, j.sessionId, j.exerciseId, j.answered, j.missing.length], [true, true, true, '2026-10-12-de-thi-ets-2024-test-1', 'de-thi-ets-2024-test-1', 187, 13]);
    assert.equal(j.buildError, undefined);
    const sf = path.join(s.root, 'content', 'sessions', j.sessionId, 'session.json');
    const ex = readJSON(sf).exercises[0];
    assert.deepEqual([ex.kind, ex.questions.length, ex.exam.listening.tapes.map((t) => t.part), path.posix.basename(ex.exam.paper)], ['mock', 200, ['1', '2', '3', '4'], 'de-thi.pdf']);
    assert.equal(ex.questions[186].answerSource, 'tai-lieu');
    assert.equal(ex.questions[187].answer, null, 'câu ngoài khoá: null, không đoán');
    const built = fs.readFileSync(path.join(s.root, 'data', 'content.js'), 'utf8');
    assert.ok(built.includes(j.sessionId) && built.includes('"kind": "mock"'), 'data/content.js đã có đề');
    assert.deepEqual(fs.readdirSync(path.join(s.root, 'tai-lieu', j.sessionId)).sort(), ['de-thi.pdf', 'part1.mp3', 'part2.mp3', 'part3.mp3', 'part4.mp3']);
    // ngày đã có buổi: 409 bằng tiếng Việt, kèm buổi đã có; thêm vào buổi đó bằng sessionId
    r = await s.write('/api/mock', { date: day, title: 'Đề thứ hai', files: [] });
    assert.equal(r.status, 409);
    j = await r.json();
    assert.deepEqual([j.ok, j.code, j.sessions], [false, 'EXISTS', ['2026-10-12-de-thi-ets-2024-test-1']]);
    assert.match(j.error, /đã có buổi ngày 2026-10-12.*--session 2026-10-12-de-thi-ets-2024-test-1/);
    // xem trước không ghi gì nên không lỗi: trả conflict để trang cho chọn buổi; có sessionId thì hết xung đột
    r = await s.write('/api/mock', { date: day, title: 'Đề thứ hai', parts: 'R', dryRun: true, files: [] });
    assert.equal(r.status, 200, await r.clone().text());
    j = await r.json();
    assert.deepEqual([j.dryRun, j.conflict.sessions, j.created], [true, ['2026-10-12-de-thi-ets-2024-test-1'], true]);
    assert.match(j.warnings.join(' | '), /Đã có buổi ngày 2026-10-12.*\(tạo thật sẽ bị từ chối\)/);
    r = await s.write('/api/mock', { date: day, title: 'Đề thứ hai', parts: 'R', dryRun: true, sessionId: '2026-10-12-de-thi-ets-2024-test-1', files: [] });
    j = await r.json();
    assert.deepEqual([j.conflict, j.created, j.exerciseId], [null, false, 'de-thi-de-thu-hai']);
    r = await s.write('/api/mock', { date: day, title: 'Đề thứ hai', parts: 'R', sessionId: '2026-10-12-de-thi-ets-2024-test-1', files: [] });
    assert.equal(r.status, 200, await r.clone().text());
    j = await r.json();
    assert.deepEqual([j.created, j.exerciseId, j.scope, j.count, j.built], [false, 'de-thi-de-thu-hai', 'R', 100, true]);
    assert.equal(readJSON(sf).exercises.length, 2);
  } finally { await s.close(); }
});

test('POST /api/mock: tên gốc (name) quyết định cách xếp tệp nghe dù hộp thư đã thêm -2 vào tên; tệp khoá trong hộp thư; PDF khoá bị từ chối', { skip: skipSrv }, async () => {
  const s = await startMockServer();
  try {
    const day = '2026-10-13';
    // gửi hai lần part1.mp3: bản thứ hai được lưu thành part1-2.mp3 (và theo tên đó thì là "câu 2 của Part 1")
    await s.upload(day, 'part1.mp3', silentWav(3));
    const second = await s.upload(day, 'part1.mp3', silentWav(3.5));
    assert.match(second, /part1-2\.mp3$/);
    const p2 = await s.upload(day, 'part2.mp3', silentWav(4));
    const khoa = await s.upload(day, 'khoa.txt', Buffer.from('1 A\n2 B\n7 C\n', 'utf8'), 'text/plain');
    let r = await s.write('/api/mock', { date: day, title: 'Hai băng', files: [{ path: second, role: 'audio' }, { path: p2, role: 'audio' }] });
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, /trộn băng theo Part \("part2\.mp3"\) với tệp theo câu, đoạn hoặc hướng dẫn \("part1-2\.mp3"\)/, 'không có name: tên trong hộp thư bị hiểu là tệp của câu 2');
    assert.deepEqual(fs.readdirSync(path.join(s.root, 'content', 'sessions')), [], 'lỗi thì không tạo gì');
    r = await s.write('/api/mock', { date: day, title: 'Hai băng', parts: 'L', files: [{ path: second, role: 'audio', name: 'part1.mp3' }, { path: p2, role: 'audio' }, { path: khoa, role: 'key' }] });
    assert.equal(r.status, 200, await r.clone().text());
    const j = await r.json();
    assert.deepEqual([j.layout, j.answered, j.files.map((x) => x.role)], ['tapes', 3, ['audio', 'audio', 'key']]);
    const ex = readJSON(path.join(s.root, 'content', 'sessions', j.sessionId, 'session.json')).exercises[0];
    assert.deepEqual(ex.exam.listening.tapes.map((t) => [t.part, path.posix.basename(t.audio)]), [['1', 'part1.mp3'], ['2', 'part2.mp3']], 'tên gốc: băng Part 1 và Part 2');
    assert.deepEqual([ex.questions[0].answer, ex.questions[1].answer, ex.questions[6].answer], ['A', 'B', 'C']);
    // vừa dán khoá vừa có tệp khoá; tệp khoá là PDF
    r = await s.write('/api/mock', { date: '2026-10-14', title: 'Khoá kép', key: '1 A', files: [{ path: khoa, role: 'key' }] });
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, /chọn một: dán khoá \(key\) hoặc tệp khoá/);
    const pdfKey = await s.upload('2026-10-14', 'khoa.pdf', tinyPdf('khoa'), 'application/pdf');
    r = await s.write('/api/mock', { date: '2026-10-14', title: 'Khoá PDF', files: [{ path: pdfKey, role: 'key' }] });
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, /là tệp pdf, không phải tệp chữ/);
  } finally { await s.close(); }
});

test('POST /api/mock: đường dẫn phải nằm trong content/_inbox/ (ngoài hộp thư, .., tuyệt đối, liên kết, tệp ẩn, _meta.json bị từ chối); ngày sai, vai trò lạ, JSON hỏng, thân quá lớn, thiếu X-Nhip', { skip: skipSrv }, async () => {
  const s = await startMockServer();
  try {
    const day = '2026-10-15';
    const ok = await s.upload(day, 'part1.mp3', silentWav(3));
    fs.writeFileSync(path.join(s.root, 'tai-lieu', 'bi-mat.mp3'), silentWav(3));
    fs.writeFileSync(path.join(s.root, 'content', '_inbox', day, '.part-an.tmp'), 'x');
    const secret = path.join(s.p.dir, 'ngoai.mp3');
    fs.writeFileSync(secret, silentWav(3));
    const bad = async (files, re, label) => {
      const r = await s.write('/api/mock', { date: day, title: 'Thử đường dẫn', files });
      assert.equal(r.status, 400, `${label}: ${await r.clone().text()}`);
      const j = await r.json();
      assert.equal(j.ok, false);
      assert.match(j.error, re, label);
    };
    await bad([{ path: 'tai-lieu/bi-mat.mp3', role: 'audio' }], /không nằm trong content\/_inbox\//, 'thư mục khác của dự án');
    await bad([{ path: 'content/_inbox/../../tai-lieu/bi-mat.mp3', role: 'audio' }], /không nằm trong content\/_inbox\//, 'có ..');
    await bad([{ path: secret, role: 'audio' }], /không nằm trong content\/_inbox\//, 'đường dẫn tuyệt đối');
    await bad([{ path: 'content/_inbox/' + day + '/khong-co.mp3', role: 'audio' }], /không có tệp "content\/_inbox\/2026-10-15\/khong-co\.mp3" trong hộp thư/, 'tệp không có');
    await bad([{ path: `content/_inbox/${day}/.part-an.tmp`, role: 'audio' }], /không phải tệp tài liệu trong hộp thư/, 'tệp ẩn');
    await bad([{ path: `content/_inbox/${day}/_meta.json`, role: 'key' }], /không phải tệp tài liệu trong hộp thư/, '_meta.json');
    await bad([{ path: `content/_inbox/${day}`, role: 'audio' }], /không phải tệp tài liệu trong hộp thư/, 'chỉ là thư mục ngày');
    await bad([{ path: ok, role: 'video' }], /files\[\]\.role phải là audio, pdf, image, key/, 'vai trò lạ');
    await bad([{ path: ok }], /files\[\]\.role phải là/, 'thiếu vai trò');
    await bad([{ path: ok, role: 'pdf' }, { path: ok, role: 'pdf' }], /chỉ một PDF đề/, 'hai PDF');
    // liên kết trong hộp thư trỏ ra ngoài (Windows có thể không cho tạo liên kết nếu không có quyền: bỏ qua)
    let linked = false;
    try { fs.symlinkSync(secret, path.join(s.root, 'content', '_inbox', day, 'lien-ket.mp3')); linked = true; } catch { /* không tạo được */ }
    if (linked) await bad([{ path: `content/_inbox/${day}/lien-ket.mp3`, role: 'audio' }], /trỏ ra ngoài content\/_inbox\//, 'liên kết ra ngoài');
    // thân yêu cầu
    let r = await s.write('/api/mock', { date: '2026-13-45', title: 'Ngày sai' });
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, /ngày "2026-13-45" phải dạng YYYY-MM-DD và có thật/);
    r = await s.write('/api/mock', { date: day, title: 'ab' });
    assert.match((await r.json()).error, /tên đề cần 3–120 ký tự/);
    r = await s.write('/api/mock', { date: day, title: 'Phạm vi lạ', parts: 'abc' });
    assert.match((await r.json()).error, /--parts phải là full/);
    r = await s.write('/api/mock', { date: day, title: 'Khoá không phải chữ', key: 42 });
    assert.match((await r.json()).error, /key phải là chữ/);
    r = await s.write('/api/mock', '[]');
    assert.equal(r.status, 400);
    r = await s.write('/api/mock', '{hỏng');
    assert.equal(r.status, 400);
    r = await s.write('/api/mock', { date: day, title: 'Thân quá lớn', key: 'x'.repeat(1100 * 1024) });
    assert.equal(r.status, 413, 'thân JSON vượt 1 MB');
    r = await s.req('/api/mock', { method: 'POST', body: JSON.stringify({ date: day, title: 'Thiếu X-Nhip' }), headers: { 'Content-Type': 'application/json' } });
    assert.equal(r.status, 403, 'thiếu X-Nhip');
    r = await s.req('/api/mock', { method: 'POST', body: '{}', headers: { 'Content-Type': 'text/plain', 'X-Nhip': '1' } });
    assert.equal(r.status, 415);
    r = await fetch(`${s.base}/api/mock`, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' } });
    assert.equal(r.status, 401, 'thiếu cookie');
    r = await s.req('/api/mock', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json', 'X-Nhip': '1', Origin: 'https://evil.example' } });
    assert.equal(r.status, 403, 'Origin lạ');
    r = await s.req('/api/mock');
    assert.equal(r.status, 404, 'chỉ POST');
    assert.deepEqual(fs.readdirSync(path.join(s.root, 'content', 'sessions')), [], 'mọi lỗi: không tạo gì');
  } finally { await s.close(); }
});

// ---------- MCP: nhip_create_mock ----------
async function mcpClient(root, env = {}) {
  const { spawn } = await import('node:child_process');
  const p = spawn(process.execPath, [path.join(root, 'tools', 'mcp-server.mjs')], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, NHIP_TODAY: '2026-10-02', NHIP_NO_SPELL: '1', ...env } });
  let buf = '', id = 0;
  const pend = new Map();
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      assert.ok(/^[\x00-\x7f]*$/.test(line), 'đầu ra chỉ gồm ASCII');
      const m = JSON.parse(line);
      if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    }
  });
  const req = (method, params = {}) => new Promise((res) => { const n = ++id; pend.set(n, res); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
  const call = async (name, args = {}) => (await req('tools/call', { name, arguments: args })).result;
  await req('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  return { req, call, close: () => new Promise((r) => { p.on('exit', r); p.stdin.end(); }) };
}

test('MCP nhip_create_mock: dựng đề từ tệp trong hộp thư (xem trước, tạo, thêm vào buổi), khoá qua stdin, từ chối tệp ngoài hộp thư và tên tệp nghe lạ', { timeout: 120000 }, async () => {
  const p = tmpProject('nhip-mock-mcp-');
  const c = await mcpClient(p.root);
  try {
    const tool = (await c.req('tools/list')).result.tools.find((t) => t.name === 'nhip_create_mock');
    assert.ok(tool, 'có công cụ nhip_create_mock');
    assert.deepEqual(tool.inputSchema.required, ['date', 'title']);
    assert.equal(tool.annotations.readOnlyHint, false);
    assert.equal(tool.annotations.destructiveHint, false);
    const inbox = path.join(p.root, 'content', '_inbox', '2026-10-12');
    fs.mkdirSync(inbox, { recursive: true });
    ['part1.mp3', 'part2.mp3', 'part3.mp3', 'part4.mp3'].forEach((n, k) => fs.writeFileSync(path.join(inbox, n), silentWav(3 + k * 0.5)));
    fs.writeFileSync(path.join(inbox, 'Đề thi.pdf'), tinyPdf('Test 1'));
    const rel = (n) => `content/_inbox/2026-10-12/${n}`;
    const args = { date: '2026-10-12', title: 'ETS 2024 Test 1', audio: ['part1.mp3', 'part2.mp3', 'part3.mp3', 'part4.mp3'].map(rel), pdf: rel('Đề thi.pdf'), key: keyOf(1, 150) };
    // xem trước
    let r = await c.call('nhip_create_mock', { ...args, dryRun: true });
    assert.ok(!r.isError, r.content[0].text);
    assert.equal(JSON.parse(r.content[0].text).message, r.structuredContent.message, 'text là đúng JSON của structuredContent');
    let s = r.structuredContent;
    assert.deepEqual([s.dryRun, s.layout, s.count, s.answered, s.missing.length, s.scope], [true, 'tapes', 200, 150, 50, 'full']);
    assert.match(s.message, /^Xem trước \(chưa ghi gì\)/);
    assert.deepEqual(fs.readdirSync(path.join(p.root, 'content', 'sessions')), [], 'xem trước không ghi gì');
    // tạo thật
    r = await c.call('nhip_create_mock', args);
    assert.ok(!r.isError, r.content[0].text);
    s = r.structuredContent;
    assert.deepEqual([s.created, s.sessionId, s.exerciseId, s.answered, s.missing[0], s.missing.at(-1)], [true, '2026-10-12-de-thi-ets-2024-test-1', 'de-thi-ets-2024-test-1', 150, 151, 200]);
    assert.match(s.message, /^Đã tạo content\/sessions\/2026-10-12-de-thi-ets-2024-test-1: bài "de-thi-ets-2024-test-1", 200 câu; đáp án 150\/200\./);
    assert.ok(s.next.some((x) => /nhip_publish/.test(x)) && s.next.some((x) => /nhip_set_answers/.test(x)));
    const ex = readJSON(path.join(p.root, 'content', 'sessions', s.sessionId, 'session.json')).exercises[0];
    assert.deepEqual([ex.kind, ex.questions.length, ex.exam.listening.tapes.length, ex.questions[149].answerSource, ex.questions[150].answer], ['mock', 200, 4, 'tai-lieu', null]);
    // đóng gói rồi: đề có mặt trong data/content.js
    r = await c.call('nhip_publish');
    assert.ok(!r.isError, r.content[0].text);
    assert.ok(fs.readFileSync(path.join(p.root, 'data', 'content.js'), 'utf8').includes(s.sessionId));
    // ngày đã có buổi: lỗi kèm cách sửa; thêm vào buổi bằng sessionId
    r = await c.call('nhip_create_mock', { date: '2026-10-12', title: 'Đề phần đọc', parts: 'R' });
    assert.ok(r.isError);
    assert.match(r.content[0].text, /đã có buổi ngày 2026-10-12/);
    assert.match(r.content[0].text, /Cách sửa: Thêm đề vào buổi đã có: gọi lại với sessionId/);
    r = await c.call('nhip_create_mock', { date: '2026-10-12', title: 'Đề phần đọc', parts: 'R', sessionId: s.sessionId });
    assert.ok(!r.isError, r.content[0].text);
    assert.deepEqual([r.structuredContent.created, r.structuredContent.exerciseId, r.structuredContent.count], [false, 'de-thi-de-phan-doc', 100]);
    // tệp ngoài hộp thư và tai-lieu, đường dẫn tuyệt đối, ..: từ chối trước khi chạy lệnh
    for (const bad of ['tools/content.mjs', '../x.mp3', 'C:/Windows/x.mp3', 'du-lieu/nhip.db', `${p.root}/content/_inbox/2026-10-12/part1.mp3`]) {
      r = await c.call('nhip_create_mock', { date: '2026-10-20', title: 'Tệp lạ', audio: [bad] });
      assert.ok(r.isError, `từ chối ${bad}`);
    }
    r = await c.call('nhip_create_mock', { date: '2026-10-20', title: 'Pdf lạ', pdf: 'tools/lib/mock.mjs' });
    assert.ok(r.isError);
    // tên tệp nghe lạ: dừng, nói rõ cách hỏi người học
    fs.writeFileSync(path.join(inbox, 'bai nghe so 2.mp3'), silentWav(4.2));
    r = await c.call('nhip_create_mock', { date: '2026-10-21', title: 'Tên lạ', audio: [rel('part1.mp3'), rel('bai nghe so 2.mp3')] });
    assert.ok(r.isError);
    assert.match(r.content[0].text, /không nhận dạng được tên tệp nghe: "bai nghe so 2\.mp3"/);
    assert.match(r.content[0].text, /Cách sửa: HỎI người học tệp nào là Part nào/);
    assert.deepEqual(fs.readdirSync(path.join(p.root, 'content', 'sessions')).length, 1, 'lỗi thì không tạo thêm buổi');
    // khoá có lỗi: không tạo gì
    r = await c.call('nhip_create_mock', { date: '2026-10-22', title: 'Khoá lỗi', key: '7 D\n' });
    assert.ok(r.isError);
    assert.match(r.content[0].text, /câu 7: đáp án "D" vượt quá 3 lựa chọn/);
  } finally { await c.close(); p.rm(); }
});

test('MCP nhip_fill_mock: điền chữ đề từ text (Markdown) hoặc file trong hộp thư; xem trước, ghi, chạy lại; ghi đè chỉ khi overwrite; không đụng đáp án; từ chối file ngoài hộp thư, thiếu hoặc đủ cả file lẫn text, buổi hoặc bài không có', { timeout: 120000 }, async () => {
  const p = tmpProject('nhip-mock-fill-mcp-');
  const c = await mcpClient(p.root);
  try {
    const tools = (await c.req('tools/list')).result.tools;
    assert.equal(tools.at(-1).name, 'nhip_fill_mock', 'công cụ mới nằm cuối danh sách');
    const tool = tools.at(-1);
    assert.deepEqual(tool.inputSchema.required, ['sessionId', 'exerciseId']);
    assert.deepEqual(Object.keys(tool.inputSchema.properties), ['sessionId', 'exerciseId', 'file', 'text', 'overwrite', 'dryRun']);
    assert.deepEqual([tool.annotations.readOnlyHint, tool.annotations.destructiveHint, tool.annotations.idempotentHint, tool.annotations.openWorldHint], [false, true, true, false], 'overwrite có thể thay chữ cũ: destructiveHint');
    assert.match(tool.description, /KHÔNG BAO GIỜ đụng đáp án/);
    assert.match(tool.description, /overwrite: true thay chữ đã có: CHỈ khi người học yêu cầu/);
    const cli = cliAt(p.root);
    fs.mkdirSync(path.join(p.root, 'src'));
    fs.writeFileSync(path.join(p.root, 'src', 'de.pdf'), tinyPdf());
    let r0 = cli(['mock', 'new', '--date', '2026-10-20', '--title', 'Đề điền', '--pdf', 'src/de.pdf', '--key', '-'], { input: keyText(1, 200, { partOfNo }) });
    assert.equal(r0.status, 0, r0.stderr);
    const sessionId = '2026-10-20-de-thi-de-dien';
    const exerciseId = 'de-thi-de-dien';
    const jf = path.join(p.root, 'content', 'sessions', sessionId, 'session.json');
    const answers = () => readJSON(jf).exercises[0].questions.map((q) => q.answer);
    const answersBefore = answers();
    const md = `${SCRIPT_MD}\n${PASSAGES_MD}`;
    // xem trước (text): không ghi
    let r = await c.call('nhip_fill_mock', { sessionId, exerciseId, text: md, dryRun: true });
    assert.ok(!r.isError, r.content[0].text);
    assert.equal(JSON.parse(r.content[0].text).message, r.structuredContent.message, 'text là đúng JSON của structuredContent');
    let s = r.structuredContent;
    assert.deepEqual([s.dryRun, s.transcribed, s.filled, s.passages.map((x) => x.id)], [true, [1, 2, 7, 8], [131, 132, 133, 134, 135, 136, 137, 138, 147, 148, 176], ['p6-131-134', 'p6-135-138', 'p7-147-148', 'p7-176-180']]);
    assert.match(s.message, /^Xem trước \(chưa ghi gì\): điền 19 câu của bài "de-thi-de-dien"/);
    assert.deepEqual(s.next, ['Đúng ý thì gọi lại không có dryRun để ghi.']);
    assert.equal(readJSON(jf).exercises[0].passages, undefined, 'xem trước không ghi');
    // ghi từ text
    r = await c.call('nhip_fill_mock', { sessionId, exerciseId, text: md });
    assert.ok(!r.isError, r.content[0].text);
    s = r.structuredContent;
    assert.deepEqual([s.dryRun, s.assigned.length, s.skippedTotal], [false, 15, 1]);
    assert.match(s.message, /^Đã điền chữ đề cho 19 câu của bài "de-thi-de-dien" \(\d+ khối đọc được\): prompt, options 11 câu; lời đọc Part 1–2 4 câu; đoạn văn 4 đoạn \(15 câu\); bỏ qua 1\./);
    assert.ok(s.next.some((x) => /nhip_publish/.test(x)) && s.next.some((x) => /verify <sessionId>/.test(x)));
    assert.ok(s.next.some((x) => /Khối thiếu lựa chọn: đối chiếu tệp gốc/.test(x)), 'khối 9 thiếu lựa chọn: nhắc đối chiếu, không bịa');
    const ex = readJSON(jf).exercises[0];
    assert.deepEqual([ex.passages.length, ex.questions.find((q) => q.no === 133).passage, ex.questions.find((q) => q.no === 7).transcript.split('\n')[0]], [4, 'p6-131-134', 'Where is the meeting?']);
    assert.deepEqual(answers(), answersBefore, 'không đụng đáp án');
    // chạy lại: không có gì mới, không phải lỗi; lý do nằm trong skipped
    r = await c.call('nhip_fill_mock', { sessionId, exerciseId, text: md });
    assert.ok(!r.isError, r.content[0].text);
    s = r.structuredContent;
    assert.deepEqual([s.filled, s.transcribed, s.passages, s.assigned], [[], [], [], []]);
    assert.match(s.message, /^Không điền được câu nào của bài "de-thi-de-dien"/);
    assert.ok(s.skipped.some((x) => x.no === 7 && /đã có lời đọc/.test(x.why)) && s.skipped.some((x) => x.no === 131 && /đã có chữ/.test(x.why)));
    assert.ok(s.next[0].startsWith('Không có gì mới để ghi'));
    // file trong hộp thư; ghi đè chỉ khi overwrite
    const inbox = path.join(p.root, 'content', '_inbox', '2026-10-20');
    fs.mkdirSync(inbox, { recursive: true });
    fs.writeFileSync(path.join(inbox, 'de.md'), '101. The report is due ___ Friday.\n(A) until\n(B) within\n(C) by\n(D) since\n');
    const rel = 'content/_inbox/2026-10-20/de.md';
    r = await c.call('nhip_fill_mock', { sessionId, exerciseId, file: rel });
    assert.deepEqual([r.structuredContent.filled, r.structuredContent.dryRun], [[101], false]);
    fs.writeFileSync(path.join(inbox, 'de.md'), '101. The report is due ___ Monday.\n(A) until\n(B) within\n(C) by\n(D) since\n');
    r = await c.call('nhip_fill_mock', { sessionId, exerciseId, file: rel });
    assert.deepEqual([r.structuredContent.filled, r.structuredContent.skipped.map((x) => x.no)], [[], [101]]);
    assert.match(readJSON(jf).exercises[0].questions.find((q) => q.no === 101).prompt, /Friday/);
    r = await c.call('nhip_fill_mock', { sessionId, exerciseId, file: rel, overwrite: true });
    assert.deepEqual(r.structuredContent.filled, [101]);
    assert.match(readJSON(jf).exercises[0].questions.find((q) => q.no === 101).prompt, /Monday/);
    assert.deepEqual(answers(), answersBefore, 'không đụng đáp án, kể cả khi overwrite');
    // đóng gói: đoạn văn có mặt trong data/content.js
    r = await c.call('nhip_publish');
    assert.ok(!r.isError, r.content[0].text);
    assert.ok(fs.readFileSync(path.join(p.root, 'data', 'content.js'), 'utf8').includes('p7-176-180'));
    // từ chối: file ngoài hộp thư và tai-lieu, đường dẫn tuyệt đối, ..; thiếu hoặc đủ cả file lẫn text
    for (const bad of ['tools/content.mjs', '../x.md', 'C:/Windows/x.md', 'du-lieu/nhip.db', `${p.root}/${rel}`]) {
      r = await c.call('nhip_fill_mock', { sessionId, exerciseId, file: bad });
      assert.ok(r.isError, `từ chối ${bad}`);
    }
    r = await c.call('nhip_fill_mock', { sessionId, exerciseId });
    assert.ok(r.isError);
    assert.match(r.content[0].text, /Cần đúng một trong: file .* hoặc text/);
    r = await c.call('nhip_fill_mock', { sessionId, exerciseId, file: rel, text: md });
    assert.ok(r.isError);
    // id sai dạng (kể cả cờ lệnh): từ chối trước khi chạy lệnh
    for (const bad of [{ sessionId: '--ngoai-du-an', exerciseId }, { sessionId, exerciseId: '--overwrite' }, { sessionId: '../x', exerciseId }]) {
      r = await c.call('nhip_fill_mock', { ...bad, text: md });
      assert.ok(r.isError, JSON.stringify(bad));
      assert.match(r.content[0].text, /không đúng dạng/);
    }
    // buổi, bài không có: lời của lệnh, chưa ghi gì
    r = await c.call('nhip_fill_mock', { sessionId: '2026-01-01-khong-co', exerciseId, text: md });
    assert.ok(r.isError);
    assert.match(r.content[0].text, /không có buổi "2026-01-01-khong-co"/);
    r = await c.call('nhip_fill_mock', { sessionId, exerciseId: 'khong-co', text: md });
    assert.ok(r.isError);
    assert.match(r.content[0].text, /không có bài "khong-co"; các bài: de-thi-de-dien/);
  } finally { await c.close(); p.rm(); }
});

// ---------- Trang #/mock/new (vm: không có DOM thật, kiểm tra HTML dựng ra và các thao tác trên trạng thái) ----------
const PAGE_FILES = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js', 'js/core/upload.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js', 'js/domain/exercises.js',
  'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js',
  'js/features/shared/views.js', 'js/features/mock-new.js'];
const pageText = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/&#10;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

async function loadMockPage({ mode = 'server', fetchImpl } = {}) {
  const vm = await import('node:vm');
  const toasts = [];
  const loc = { hash: '', protocol: 'file:', pathname: '/nhip/index.html' };
  const window = { addEventListener() {}, TA_CONTENT: null, scrollTo() {} };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, Blob: class {},
    AbortController, localStorage: { getItem: () => null, setItem() {} }, location: loc,
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {} }, navigator: {},
    fetch: (...a) => fetchImpl(...a),
  });
  for (const f of PAGE_FILES) {
    let src = fs.readFileSync(path.join(REAL_ROOT, f), 'utf8');
    if (f === 'js/features/mock-new.js') {
      const tail = src.lastIndexOf('})(window.TA);');
      assert.ok(tail > 0);
      src = `${src.slice(0, tail)}TA.__mock = { W: () => W, reset: () => { W = fresh(); return W; }, arrangement, payload, preview, create, post, jobsView, previewBlock, cliText, addFiles, pump, shape, cauNote, roleOf, looksLikeTable, TABLE_COLS, hasTable, tableBox, tableLine, errorBlock };\n${src.slice(tail)}`;
    }
    vm.runInContext(src, ctx, { filename: f });
  }
  const T = window.TA;
  T.storage.mode = mode;
  const S = T.store.defaults();
  T.store.get = () => S;
  T.ui = { toast: (msg, o) => toasts.push([msg, o]) };
  const page = T.registry.pages().find((p) => p.id === 'mock-new');
  const handlers = [];
  const rerenders = [];
  const ctxPage = { state: S, query: {}, on: (event, selector, fn) => handlers.push({ event, selector, fn }), cleanup() {}, rerender: () => rerenders.push(1) };
  const fire = (event, selector, el = {}) => { const hs = handlers.filter((h) => h.event === event && h.selector === selector); assert.ok(hs.length, `thiếu ${event} ${selector}`); hs.forEach((h) => h.fn({ preventDefault() {}, target: el }, el)); };
  const mount = () => { handlers.length = 0; page.mount({ querySelector: () => null }, ctxPage); };
  return { T, S, page, loc, toasts, handlers, rerenders, fire, mount, render: () => String(page.render(ctxPage)) };
}
const jsonResp = (status, json) => ({ status, ok: status >= 200 && status < 300, json: async () => json });
const doneFile = (name, role, n) => ({ id: `f${n}`, file: null, name, size: 1000, role, loaded: 1000, status: 'xong', error: '', path: `content/_inbox/2026-10-12/${name}`, date: '2026-10-12', note: '', ctrl: null, label: '' });

test('Trang #/mock/new: mở bằng file:// thì hiện thẻ giải thích và lệnh tương đương, không có biểu mẫu; đăng ký lệnh Ctrl K', async () => {
  const P = await loadMockPage({ mode: 'local' });
  const out = P.render();
  assert.match(pageText(out), /Cần mở bằng biểu tượng Nhịp TOEIC/);
  assert.match(pageText(out), /node tools\/content\.mjs mock new --date 2026-10-12 --title "ETS 2024 Test 1" --audio content\/_inbox\/2026-10-12\/part1\.mp3/);
  assert.match(pageText(out), /docs\/agent\/de-thi\.md/);
  assert.match(pageText(out), /nhip_create_mock/);
  assert.doesNotMatch(out, /data-info-form|data-drop/);
  assert.match(out, /href="#\/tai-len"/);
  P.mount();
  assert.deepEqual(P.handlers.map((h) => h.selector), ['[data-copy-cmd]'], 'file://: chỉ nút chép lệnh');
  const cmd = P.T.registry.commands().find((c) => c.id === 'mock-new');
  assert.deepEqual([cmd.label, cmd.group], ['Tạo đề thi thử', 'Đi tới']);
  cmd.run();
  assert.equal(P.loc.hash, '#/mock/new');
});

test('Trang #/mock/new: bước 1 → 4 dựng đúng HTML; kiểm tra tên, ngày; chuyển bước; chọn phần thi', async () => {
  const P = await loadMockPage();
  const M = P.T.__mock;
  let out = P.render();
  assert.match(out, /<h1 class="page-title">Tạo đề thi thử<\/h1>/);
  assert.match(out, /<ol class="mock-steps"/);
  assert.match(out, /aria-current="step"/);
  assert.match(out, /name="title"[^>]*required/);
  assert.match(out, /type="date" id="mk-date" name="date" value="\d{4}-\d{2}-\d{2}"/);
  assert.equal((out.match(/data-scope="/g) || []).length, 4, 'Cả đề, Listening, Reading, Mini test');
  assert.match(out, /data-scope="full" aria-pressed="true"/);
  P.mount();
  // tên ngắn, ngày trống: báo lỗi từng ô, không sang bước 2
  P.fire('input', '[data-info-form] input', { name: 'title', value: 'ab' });
  P.fire('input', '[data-info-form] input', { name: 'date', value: '' });
  P.fire('submit', '[data-info-form]');
  assert.equal(M.W().step, 1);
  assert.deepEqual(Object.keys(M.W().errors).sort(), ['date', 'title']);
  out = P.render();
  assert.match(pageText(out), /Tên đề cần ít nhất 3 ký tự/);
  assert.match(pageText(out), /Chọn ngày hợp lệ/);
  assert.match(out, /aria-invalid="true"/);
  // hợp lệ: sang bước 2; chọn Chỉ Reading
  P.fire('input', '[data-info-form] input', { name: 'title', value: 'ETS 2024 Test 1' });
  P.fire('input', '[data-info-form] input', { name: 'date', value: '2026-10-12' });
  P.fire('click', '[data-scope]', { dataset: { scope: 'R' } });
  assert.equal(M.W().scope, 'R');
  P.fire('submit', '[data-info-form]');
  assert.equal(M.W().step, 2);
  out = P.render();
  assert.match(pageText(out), /2\. Chọn tệp/);
  assert.match(out, /data-file-input/);
  assert.match(pageText(out), /Cách đặt tên tệp nghe và ảnh/);
  assert.match(pageText(out), /part1\.mp3, Part_2, p3, LC-Part-4, Test1_Part3: băng theo Part/);
  assert.match(out, /data-goto="3"/);
  assert.doesNotMatch(out, /data-goto="3" disabled>/, 'chưa có tệp thì vẫn tiếp tục được');
});

test('Trang #/mock/new: tên bước ở thanh bước và ở tiêu đề thẻ là cùng một danh sách (Thông tin, Chọn tệp, Đáp án, Tạo đề)', async () => {
  const P = await loadMockPage();
  const W = P.T.__mock.W();
  Object.assign(W, { title: 'ETS 2024 Test 1', date: '2026-10-12', source: '', scope: 'full' });
  const NAMES = ['Thông tin', 'Chọn tệp', 'Đáp án', 'Tạo đề'];
  for (let n = 1; n <= 4; n++) {
    W.step = n;
    const out = P.render();
    const bar = out.match(/<ol class="mock-steps"[^>]*>([\s\S]*?)<\/ol>/)[1];
    const items = bar.split('</li>').filter((x) => x.includes('<li>')).map((li) => pageText(li).replace(/^\d+\s*/, ''));
    assert.deepEqual(items, NAMES, `thanh bước khi đang ở bước ${n}`);
    const title = out.match(/<h2 class="card__title">(\d)\. ([^<]+)<\/h2>/);
    assert.deepEqual([Number(title[1]), title[2]], [n, NAMES[n - 1]], `tiêu đề thẻ của bước ${n} đúng tên trên thanh bước`);
  }
});

test('Trang #/mock/new: bước 2 xếp tệp nghe, ảnh theo tên như máy chủ; báo tên lạ, trộn kiểu, PDF thừa, ảnh không số, tệp nghe cho đề Reading; không cho sang bước 3 khi có lỗi', async () => {
  const P = await loadMockPage();
  const M = P.T.__mock;
  const W = M.W();
  Object.assign(W, { title: 'ETS 2024 Test 1', date: '2026-10-12', step: 2 });
  const set = (...files) => { W.files = files.map((f, k) => doneFile(f[0], f[1], k)); };
  const labels = () => Object.fromEntries(M.arrangement().labels.entries());
  set(['part1.mp3', 'audio'], ['Part_2.mp3', 'audio'], ['p3.mp3', 'audio'], ['LC-Part-4.mp3', 'audio'], ['De thi.pdf', 'pdf']);
  let a = M.arrangement();
  assert.deepEqual([a.layout, a.problems.length], ['tapes', 0]);
  assert.deepEqual(P.T.exam.arrangeAudio(['part1.mp3', 'Part_2.mp3', 'p3.mp3', 'LC-Part-4.mp3'].map((name) => ({ name }))).items.map((i) => i.label), ['băng Part 1', 'băng Part 2', 'băng Part 3', 'băng Part 4']);
  assert.deepEqual(labels(), { f0: 'băng Part 1', f1: 'băng Part 2', f2: 'băng Part 3', f3: 'băng Part 4', f4: 'đề in, hiện bên trái phòng thi' });
  let out = String(M.jobsView());
  assert.match(pageText(out), /Băng theo Part: phát nối tiếp từng Part\./);
  assert.match(pageText(out), /Nghe · băng Part 1 · Đã gửi/);
  // một tệp: cả phần nghe
  set(['bat-ky-ten.mp3', 'audio']);
  assert.equal(M.arrangement().layout, 'single');
  assert.match(pageText(String(M.jobsView())), /Một tệp nghe: cả phần Listening phát liền mạch/);
  // theo câu, đoạn
  set(['q1.mp3', 'audio'], ['p3-32-34.mp3', 'audio'], ['directions1.mp3', 'audio']);
  assert.equal(M.arrangement().layout, 'clips');
  assert.deepEqual(labels(), { f0: 'câu 1 (Part 1)', f1: 'đoạn câu 32–34 (Part 3)', f2: 'hướng dẫn Part 1' });
  // tên lạ, trộn kiểu
  set(['part1.mp3', 'audio'], ['bai nghe so 2.mp3', 'audio']);
  a = M.arrangement();
  assert.equal(a.layout, 'error');
  assert.match(a.problems[0], /không nhận dạng được tên tệp nghe: "bai nghe so 2\.mp3"/);
  assert.match(pageText(String(M.jobsView())), /không nhận dạng được tên tệp nghe/);
  set(['part1.mp3', 'audio'], ['q7.mp3', 'audio']);
  assert.match(M.arrangement().problems[0], /trộn băng theo Part/);
  // hai PDF; ảnh theo số câu, một ảnh không số (ảnh đề), nhiều ảnh không số, ảnh không số khi đã có PDF
  set(['a.pdf', 'pdf'], ['b.pdf', 'pdf']);
  assert.match(M.arrangement().problems[0], /Chỉ một PDF đề in \(đang có 2\)/);
  set(['1.jpg', 'image'], ['q3.png', 'image']);
  a = M.arrangement();
  assert.deepEqual([a.problems.length, labels()], [0, { f0: 'câu 1 (Part 1)', f1: 'câu 3 (Part 1)' }]);
  set(['de.png', 'image']);
  assert.deepEqual([M.arrangement().problems.length, labels().f0], [0, 'ảnh trang đề in']);
  set(['trang-1.png', 'image'], ['trang-2.png', 'image']);
  assert.match(M.arrangement().problems[0], /Ảnh không gắn với câu nào: "trang-1\.png", "trang-2\.png"/);
  set(['de.pdf', 'pdf'], ['bia.png', 'image']);
  assert.match(M.arrangement().problems[0], /Ảnh không gắn với câu nào: "bia\.png"/);
  // đề Reading không có câu nghe
  W.scope = 'R';
  set(['part1.mp3', 'audio'], ['part2.mp3', 'audio']);
  assert.match(M.arrangement().problems[0], /Phần Reading không có câu nghe/);
  // có lỗi thì nút "Tiếp tục: đáp án" bị khoá; hết lỗi thì mở; đang gửi cũng khoá
  P.mount();
  out = P.render();
  assert.match(out, /data-goto="3" disabled>/);
  assert.match(pageText(out), /Sửa tên tệp hoặc bỏ tệp thừa trước/);
  W.scope = 'full';
  assert.doesNotMatch(P.render(), /data-goto="3" disabled>/);
  W.files[0].status = 'dang';
  assert.match(P.render(), /data-goto="3" disabled>/);
  assert.match(pageText(P.render()), /Đang gửi tệp…/);
  // bỏ tệp: đã gửi thì khỏi đề (tệp vẫn ở hộp thư); đang chờ thì huỷ
  W.files = [doneFile('part1.mp3', 'audio', 0), { ...doneFile('part2.mp3', 'audio', 1), status: 'cho', path: '' }];
  P.fire('click', '[data-drop-file]', { dataset: { dropFile: 'f0' } });
  assert.deepEqual(W.files.map((f) => [f.name, f.status]), [['part2.mp3', 'cho']]);
  P.fire('click', '[data-drop-file]', { dataset: { dropFile: 'f1' } });
  assert.equal(W.files[0].status, 'huy');
});

test('Trang #/mock/new: bước 3, 4 gọi /api/mock (dryRun) đúng nội dung; lưới 200 ô; xung đột ngày; tạo thật, báo lỗi, chờ đề vào ứng dụng', async () => {
  const calls = [];
  const replies = [];
  const P = await loadMockPage({ fetchImpl: (url, opts) => { calls.push({ url, opts, body: JSON.parse(opts.body) }); const r = replies.shift(); return r && r.reject ? Promise.reject(r.reject) : Promise.resolve(r); } });
  const M = P.T.__mock;
  const W = M.W();
  Object.assign(W, { title: 'ETS 2024 Test 1', date: '2026-10-12', source: 'ETS 2024', scope: 'full', step: 3, key: '1-6: CBADAC\n101 C\n' });
  W.files = [doneFile('part1-2.mp3', 'audio', 0), doneFile('part2.mp3', 'audio', 1), doneFile('De thi.pdf', 'pdf', 2), { ...doneFile('x.mp3', 'audio', 3), status: 'loi', path: '' }];
  W.files[0].name = 'part1.mp3'; // tên gốc; tệp trong hộp thư là part1-2.mp3
  W.files[0].path = 'content/_inbox/2026-10-12/part1-2.mp3';
  const answers = { 1: 'C', 2: 'B', 3: 'A', 4: 'D', 5: 'A', 6: 'C', 101: 'C' };
  const rows = [[1, 6], [2, 25], [3, 39], [4, 30], [5, 30], [6, 16], [7, 54]];
  const partRows = (() => { let from = 1; return rows.map(([part, count]) => { const r = { part, name: `P${part}`, from, to: from + count - 1, count, answered: 0 }; from += count; return r; }); })();
  const base = { ok: true, dryRun: true, layout: 'tapes', scope: 'full', count: 200, answered: 7, missing: Array.from({ length: 200 }, (_, i) => i + 1).filter((n) => !answers[n]), missingText: '7–100, 102–200', warnings: ['thiếu đáp án 193 câu (7–100, 102–200): điền bằng lệnh answers khi có khoá; không tự đoán', 'chưa có tệp nghe'], partRows, answers, conflict: null };
  // xem trước: nội dung gửi đi
  replies.push(jsonResp(200, base));
  await M.preview({ force: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/mock');
  assert.equal(calls[0].opts.method, 'POST');
  assert.equal(calls[0].opts.headers['X-Nhip'], '1');
  assert.deepEqual(calls[0].body, {
    date: '2026-10-12', title: 'ETS 2024 Test 1', source: 'ETS 2024', parts: 'full', key: '1-6: CBADAC\n101 C\n', dryRun: true,
    files: [{ path: 'content/_inbox/2026-10-12/part1-2.mp3', role: 'audio', name: 'part1.mp3' }, { path: 'content/_inbox/2026-10-12/part2.mp3', role: 'audio', name: 'part2.mp3' }, { path: 'content/_inbox/2026-10-12/De thi.pdf', role: 'pdf', name: 'De thi.pdf' }],
  }, 'chỉ tệp đã gửi xong; name là tên gốc');
  P.mount();
  let out = P.render();
  assert.match(pageText(out), /Đáp án 7\/200 câu · thiếu 7–100, 102–200/);
  assert.equal((out.match(/<li class="mock-cell/g) || []).length, 200, "lưới đủ 200 ô");
  assert.equal((out.match(/mock-cell is-set/g) || []).length, 7);
  assert.match(out, /<li class="mock-cell is-set"><span class="mock-cell__no">101<\/span><span class="mock-cell__ans">C<\/span><\/li>/);
  assert.match(out, /<li class="mock-cell"><span class="mock-cell__no">7<\/span><span class="mock-cell__ans">–<\/span><\/li>/);
  assert.match(pageText(out), /Part 7 · P7 câu 147–200 · 0\/54/);
  assert.match(pageText(out), /chưa có tệp nghe/);
  assert.doesNotMatch(pageText(out), /thiếu đáp án 193 câu/, 'không lặp lại cảnh báo thiếu đáp án (đã ở dòng tóm tắt)');
  // cùng nội dung: không gọi lại; đổi khoá: gọi lại
  await M.preview();
  assert.equal(calls.length, 1);
  W.key += '102 D\n';
  replies.push(jsonResp(200, { ...base, answered: 8, answers: { ...answers, 102: 'D' } }));
  await M.preview();
  assert.equal(calls.length, 2);
  assert.equal(W.preview.data.answered, 8);
  // yêu cầu cũ về sau không đè kết quả mới
  let slow;
  replies.push(new Promise((r) => { slow = r; }));
  W.key += '103 A\n';
  const first = M.preview();
  replies.push(jsonResp(200, { ...base, answered: 9 }));
  W.key += '104 B\n';
  const second = M.preview();
  await second;
  slow(jsonResp(200, { ...base, answered: 1 }));
  await first;
  assert.equal(W.preview.data.answered, 9, 'kết quả của yêu cầu mới nhất');
  // lỗi của máy chủ hiện cho người học
  W.key = 'đáp án sẽ có sau';
  replies.push(jsonResp(400, { ok: false, error: 'không đọc được cặp "số câu + đáp án" nào từ khoá' }));
  await M.preview();
  assert.match(pageText(String(M.previewBlock(true))), /không đọc được cặp "số câu \+ đáp án" nào từ khoá/);
  W.key = '1-6: CBADAC\n101 C\n';
  // mất kết nối
  replies.push({ reject: new Error('fail') });
  await M.preview();
  assert.match(W.preview.error, /Mất kết nối với máy chủ Nhịp/);

  // bước 4: tóm tắt; xung đột ngày → chọn buổi, không tạo được khi chưa chọn
  W.step = 4;
  replies.push(jsonResp(200, { ...base, conflict: { sessions: ['2026-10-12-buoi-cu'], message: 'x' }, warnings: ['Đã có buổi ngày 2026-10-12: content/sessions/2026-10-12-buoi-cu (tạo thật sẽ bị từ chối)'] }));
  await M.preview({ force: true });
  out = P.render();
  assert.match(pageText(out), /4\. Tạo đề/);
  assert.match(pageText(out), /Ngày .* đã có một buổi học, nên Nhịp cất đề chung chỗ với buổi đó \(đề vẫn hiện riêng ở trang Đề & sách\)\. Bấm nút bên dưới, hoặc đổi sang ngày khác ở bước 1/);
  assert.match(out, /data-into="2026-10-12-buoi-cu"/);
  assert.match(out, /data-create disabled>/, 'chưa chọn buổi: chưa tạo được');
  assert.match(pageText(out), /Một tệp nghe|Băng theo Part: phát nối tiếp từng Part/);
  assert.match(pageText(out), /PDF đề in \(hiện bên trái phòng thi\)/);
  assert.match(pageText(out), /node tools\/content\.mjs mock new --date 2026-10-12 --title "ETS 2024 Test 1" --audio content\/_inbox\/2026-10-12\/part1-2\.mp3 content\/_inbox\/2026-10-12\/part2\.mp3 --pdf "content\/_inbox\/2026-10-12\/De thi\.pdf" --key <tệp khoá \.txt>/);
  replies.push(jsonResp(200, { ...base, conflict: null, created: false }));
  P.fire('click', '[data-into]', { dataset: { into: '2026-10-12-buoi-cu' } });
  assert.equal(W.into, '2026-10-12-buoi-cu');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(calls.at(-1).body.sessionId, '2026-10-12-buoi-cu');
  out = P.render();
  assert.doesNotMatch(out, /data-create disabled>/);
  assert.match(pageText(out), /thêm vào buổi 2026-10-12-buoi-cu/);
  // tạo thật: lỗi → hiện lỗi, xem trước lại; thành công → kết quả, phát content:changed, chờ đề vào ứng dụng
  replies.push(jsonResp(409, { ok: false, error: 'đã có buổi ngày 2026-10-12', code: 'EXISTS', sessions: ['2026-10-12-buoi-cu'] }));
  replies.push(jsonResp(200, { ...base, conflict: null }));
  await M.create();
  assert.match(W.error, /đã có buổi ngày 2026-10-12/);
  assert.equal(W.result, null);
  const changed = [];
  P.T.bus.on('content:changed', (e) => changed.push(e));
  replies.push(jsonResp(200, { ok: true, dryRun: false, created: false, built: true, sessionId: '2026-10-12-buoi-cu', exerciseId: 'de-thi-ets-2024-test-1', count: 200, answered: 187, missing: [188], missingText: '188', warnings: ['thiếu đáp án 1 câu (188)'] }));
  W.error = '';
  await M.create();
  assert.equal(calls.at(-1).body.dryRun, undefined, 'tạo thật không có dryRun');
  assert.deepEqual(clone(changed), [{ via: 'mock-new' }], 'nạp nội dung ngay, không chờ SSE');
  out = P.render();
  assert.match(pageText(out), /Đã thêm đề vào buổi “ETS 2024 Test 1”: 200 câu, đáp án 187\/200, thiếu 188\./);
  assert.match(pageText(out), /Đang nạp đề vào ứng dụng…/);
  assert.match(pageText(out), /Khoá đến sau: nhờ trợ lý/);
  assert.match(out, /data-again/);
  // đề đã vào ứng dụng: có nút Vào phòng thi
  P.S.exercises.push({ id: 'ex1', title: 'Đề', contentKey: 'e:2026-10-12-buoi-cu:de-thi-ets-2024-test-1', status: 'todo', kind: 'mock' });
  P.S.sessions.push({ id: 'ses1', contentId: '2026-10-12-buoi-cu', title: 'Buổi cũ', date: '2026-10-12' });
  out = P.render();
  assert.match(out, /<a class="btn btn--primary" href="#\/exam\/ex1">/);
  assert.match(out, /<a class="btn" href="#\/session\/ses1">Mở buổi học<\/a>/);
  assert.doesNotMatch(pageText(out), /Đang nạp đề vào ứng dụng/);
  // build lỗi: nói rõ đề đã lưu nhưng chưa nạp
  W.result = { ...W.result, built: false, buildError: 'lỗi kiểm tra: x' };
  assert.match(pageText(P.render()), /Đề đã lưu nhưng chưa nạp vào ứng dụng: lỗi kiểm tra: x/);
  // Tạo đề khác: bắt đầu lại
  P.fire('click', '[data-again]');
  assert.equal(M.W().step, 1);
  assert.equal(M.W().result, null);
});

test('Trang #/mock/new: thả tệp → phân loại theo đuôi, gửi vào hộp thư theo ngày của đề, ghi đường dẫn; khoá .txt đọc vào bước 3; bảng đề, loại lạ, trùng, quá lớn, lỗi gửi', async () => {
  const P = await loadMockPage();
  const M = P.T.__mock;
  const W = M.W();
  Object.assign(W, { title: 'ETS 2024 Test 1', date: '2026-10-12', step: 2, preview: { stamp: 'cũ', data: {} } });
  const sends = [];
  P.T.upload.send = async (file, o) => {
    sends.push({ name: file.name, target: o.target, date: o.date, note: o.note });
    if (file.name === 'hong.mp3') throw new Error('Mất kết nối với máy chủ Nhịp');
    o.onProgress(file.size);
    return { ok: true, file: `content/_inbox/${o.date}/${file.name}` };
  };
  P.T.util.readFileAsText = async (f) => f.text;
  const file = (name, extra = {}) => ({ name, size: 1000, type: '', ...extra });
  await M.addFiles([file('part1.mp3'), file('Part_2.MP3'), file('De thi.pdf'), file('1.jpg'), file('khoa.txt', { text: '1-6: CBADAC\n7 A\n' })]);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(clone(W.files.map((f) => [f.name, f.role, f.status, f.path])), [
    ['part1.mp3', 'audio', 'xong', 'content/_inbox/2026-10-12/part1.mp3'], ['Part_2.MP3', 'audio', 'xong', 'content/_inbox/2026-10-12/Part_2.MP3'],
    ['De thi.pdf', 'pdf', 'xong', 'content/_inbox/2026-10-12/De thi.pdf'], ['1.jpg', 'image', 'xong', 'content/_inbox/2026-10-12/1.jpg'],
  ]);
  assert.deepEqual(sends.map((x) => [x.target, x.date, x.note]).filter((x, i, a) => a.findIndex((y) => y.join('|') === x.join('|')) === i), [['inbox', '2026-10-12', 'Đề thi thử "ETS 2024 Test 1"']], 'gửi vào thư mục ngày của đề, kèm ghi chú');
  assert.equal(W.key, '1-6: CBADAC\n7 A\n', 'tệp .txt thành khoá, không gửi lên máy chủ');
  assert.ok(!sends.some((x) => x.name === 'khoa.txt'));
  assert.equal(W.preview, null, 'tệp đổi: xem trước cũ bỏ');
  assert.ok(P.toasts.some(([m]) => /Đã đọc khoá đáp án từ "khoa\.txt"/.test(m)));
  // khoá thêm: nối vào khoá đang có
  await M.addFiles([file('khoa-2.txt', { text: '101 C\n' })]);
  assert.equal(W.key, '1-6: CBADAC\n7 A\n101 C\n');
  // bảng đề theo mẫu cột (no, part, answer, …): không phải khoá đáp án mà là bảng đề, gửi vào hộp thư với vai trò "table"
  P.toasts.length = 0;
  await M.addFiles([file('bang.csv', { text: 'no,part,answer,prompt\n101,5,C,"The report is due ___ Friday."\n' })]);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(W.key, '1-6: CBADAC\n7 A\n101 C\n', 'khoá không đổi');
  const tbl = W.files.find((f) => f.name === 'bang.csv');
  assert.deepEqual(clone([tbl.role, tbl.status, tbl.path]), ['table', 'xong', 'content/_inbox/2026-10-12/bang.csv']);
  assert.ok(sends.some((x) => x.name === 'bang.csv'), 'bảng đề được gửi lên máy chủ (khác khoá đáp án đọc tại chỗ)');
  W.files = W.files.filter((f) => f !== tbl); // bỏ bảng: phần còn lại của test nói về tệp thường
  // loại lạ, trùng, quá lớn, lỗi gửi
  P.toasts.length = 0;
  const before = W.files.length;
  await M.addFiles([file('de.docx'), file('part1.mp3'), file('khung.mp3', { size: 5 * 1024 * 1024 * 1024 }), file('hong.mp3')]);
  await new Promise((r) => setTimeout(r, 20));
  const msgs = P.toasts.map(([m]) => m);
  assert.ok(msgs.some((m) => /"de\.docx": loại tệp này chưa dùng được ở đây\. Đề DOCX hoặc PDF scan: gửi ở "Gửi tài liệu" rồi nhờ trợ lý/.test(m)));
  assert.ok(msgs.some((m) => /"part1\.mp3" đã có trong danh sách/.test(m)));
  assert.ok(msgs.some((m) => /"khung\.mp3" lớn hơn 4 GB/.test(m)));
  assert.ok(msgs.some((m) => /Không gửi được "hong\.mp3": Mất kết nối với máy chủ Nhịp/.test(m)));
  assert.equal(W.files.length, before + 1, 'chỉ hong.mp3 vào danh sách (rồi lỗi)');
  const bad = W.files.at(-1);
  assert.deepEqual([bad.name, bad.status, bad.error], ['hong.mp3', 'loi', 'Mất kết nối với máy chủ Nhịp']);
  // tệp lỗi không vào đề, và không làm sai bảng xếp tệp
  assert.deepEqual(clone(M.payload().files.map((f) => f.name)), ['part1.mp3', 'Part_2.MP3', 'De thi.pdf', '1.jpg']);
  assert.deepEqual(clone(M.arrangement().problems), []);
  // chưa chọn ngày: không gửi gì
  P.toasts.length = 0;
  W.date = '';
  const sent = sends.length;
  await M.addFiles([file('part3.mp3')]);
  assert.equal(sends.length, sent);
  assert.match(P.toasts[0][0], /Chọn ngày ở bước 1 trước/);
});

// ---------- Mini test và đề có cấu trúc riêng: --parts mini, --cau, --doc-phut ----------
const rangeOf = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
/** Mẫu mini test (TA.exam.MINI): Nghe 50 (Part 1 câu 1–4, Part 2 7–19, Part 3 32–49, Part 4 71–85), Đọc 50 (Part 5 101–115, Part 6 131–138, Part 7 147–173). */
const MINI_NOS = [...rangeOf(1, 4), ...rangeOf(7, 19), ...rangeOf(32, 49), ...rangeOf(71, 85), ...rangeOf(101, 115), ...rangeOf(131, 138), ...rangeOf(147, 173)];

test('TA.exam.parseCau: dải câu theo số của đề gốc; mẫu mini test là Nghe 50 + Đọc 50; lỗi bằng tiếng Việt, không đoán ý', () => {
  const X = TA.exam;
  const mini = clone(X.parseCau(X.MINI.cau));
  assert.deepEqual([mini.ok, mini.nos.length, mini.listening, mini.reading], [true, 100, 50, 50]);
  assert.deepEqual(mini.nos, MINI_NOS);
  assert.deepEqual(mini.parts, { 1: 4, 2: 13, 3: 18, 4: 15, 5: 15, 6: 8, 7: 27 });
  assert.equal(X.MINI.docPhut, 35);
  assert.throws(() => { X.MINI.docPhut = 60; }, TypeError, 'mẫu là hằng (đóng băng)');
  // dạng viết: dấu phẩy, chấm phẩy, dấu cách, gạch nối dài, khoảng trắng quanh gạch; thứ tự tuỳ ý
  assert.deepEqual(clone(X.parseCau('101, 1-4 ; 7 – 9 10—11  200')).nos, [1, 2, 3, 4, 7, 8, 9, 10, 11, 101, 200]);
  const ok = clone(X.parseCau('1-6,32-34,101-103'));
  assert.deepEqual([ok.ok, ok.listening, ok.reading, ok.parts], [true, 9, 3, { 1: 6, 3: 3, 5: 3 }]);
  // renumbered: 1…N liền nhau (N từ 40 đến 100) là dạng đề đánh số lại từ 1; mẫu mini, dải có kẽ hở, dải có câu đọc thì không
  assert.deepEqual(['1-100', '1-40', '1-39', '1-101', '1-4,7-60', '2-60'].map((c) => clone(X.parseCau(c)).renumbered), [true, true, false, false, false, false]);
  assert.equal(clone(X.parseCau(X.MINI.cau)).renumbered, false);
  // lỗi: trống, không phải số, ngoài 1–200, ngược, trùng (không đoán là gõ nhầm hay cố ý)
  const err = (s) => { const r = X.parseCau(s); assert.equal(r.ok, false, s); return r.error; };
  assert.match(err('  '), /chưa có số câu nào/);
  for (const bad of ['abc', '1-', '-5', '1.5', '1-4,x', 'câu 5']) assert.match(err(bad), /không phải số câu hay dải câu/, bad);
  for (const bad of ['0', '201', '1-201', '250-260']) assert.match(err(bad), /số câu của đề phải từ 1 đến 200/, bad);
  assert.match(err('9-3'), /dải "9-3" bị ngược: số đầu phải nhỏ hơn số cuối \(vd\. 3-9\)/);
  assert.match(err('1-5,3'), /câu 3 bị chọn hai lần \("1-5" và "3"\)/);
  assert.match(err('5,5'), /câu 5 bị chọn hai lần/);
  assert.match(err('1-4,4-6'), /câu 4 bị chọn hai lần \("1-4" và "4-6"\)/);
});

test('createMock --parts mini: 100 câu giữ số câu của đề gốc (Nghe 50, Đọc 50), Part theo số câu, phần Đọc 35 phút, phạm vi mix; không bịa đáp án', () => {
  const env = mkRoot();
  try {
    const r = M.createMock({ root: env.root, date: '2026-10-12', title: 'Mini test tháng 10', parts: 'mini' });
    assert.deepEqual([r.count, r.answered, r.scope, r.layout, r.hasListening, r.hasReading], [100, 0, 'mix', 'none', true, true]);
    assert.deepEqual([r.readingMinutes, r.readingSource, r.preset, r.cau], [35, 'mau-mini', 'mini', '1–4, 7–19, 32–49, 71–85, 101–115, 131–138, 147–173']);
    assert.deepEqual(r.missing, MINI_NOS);
    const j = sessionOf(env, r.sessionId);
    assert.deepEqual([j.parts, j.exercises.length], [[1, 2, 3, 4, 5, 6, 7], 1]);
    const ex = j.exercises[0];
    assert.deepEqual([ex.kind, ex.scope, ex.questions.length], ['mock', 'mix', 100]);
    assert.deepEqual(ex.questions.map((q) => q.no), MINI_NOS, 'giữ số câu như đề gốc, không đánh số lại');
    for (const q of ex.questions) {
      assert.equal(q.part, partOfNo(q.no), `câu ${q.no}`);
      assert.equal(q.choices, q.part === '2' ? 3 : 4, `câu ${q.no}`);
      assert.equal(q.id, `q${q.no}`);
      assert.equal(q.answer, null);
      assert.ok(!('answerSource' in q) && !('prompt' in q) && !('options' in q));
    }
    assert.deepEqual(ex.exam, { layout: 'cbt', timing: { reading: 35 }, rules: { listeningBack: false, readingReview: true, pauseAudio: false } });
    assert.match(ex.instructions, /Phần đọc 35 phút, có màn xem lại trước khi nộp\./);
    assert.doesNotMatch(ex.instructions, /75 phút/);
    // bảng theo Part: số câu thật của từng Part, kèm danh sách số câu
    assert.deepEqual(r.partRows.map((p) => [p.part, p.from, p.to, p.count, p.nos.length]), [[1, 1, 4, 4, 4], [2, 7, 19, 13, 13], [3, 32, 49, 18, 18], [4, 71, 85, 15, 15], [5, 101, 115, 15, 15], [6, 131, 138, 8, 8], [7, 147, 173, 27, 27]]);
    assert.deepEqual(r.partRows[1].nos, rangeOf(7, 19));
    assert.match(r.warnings.join(' | '), /thiếu đáp án 100 câu \(1–4, 7–19, 32–49, 71–85, 101–115, 131–138, 147–173\)/);
    assert.ok(!r.warnings.some((w) => /đều thuộc Part 1–4/.test(w)), 'mẫu mini không bị nhắc về đánh số lại');
    // gọi bằng "Mini" hoa thường: như nhau; xem trước (dryRun) không ghi gì và cho cùng kết quả
    const dry = M.createMock({ root: env.root, date: '2026-10-13', title: 'Mini test khác', parts: 'MINI', dryRun: true });
    assert.deepEqual([dry.count, dry.readingMinutes, dry.dryRun], [100, 35, true]);
    assert.equal(fs.readdirSync(path.join(env.root, 'content', 'sessions')).length, 1);
    // thêm mini vào buổi đã có (chỉ Listening): parts của buổi có thêm Part 5–7
    const base = M.createMock({ root: env.root, date: '2026-10-14', title: 'Phần nghe', parts: 'L' });
    assert.deepEqual(sessionOf(env, base.sessionId).parts, [1, 2, 3, 4]);
    const add = M.createMock({ root: env.root, date: '2026-10-14', title: 'Mini thêm', parts: 'mini', sessionId: base.sessionId });
    assert.deepEqual([add.created, add.count], [false, 100]);
    assert.deepEqual(sessionOf(env, base.sessionId).parts, [1, 2, 3, 4, 5, 6, 7]);
  } finally { env.rm(); }
});

test('createMock --cau, --doc-phut: đúng những câu đó; phút phần Đọc: --doc-phut, mẫu mini 35, còn lại theo tỉ lệ (75 phút cho 100 câu đọc); --cau thay dải câu của mẫu mini; lỗi không tạo gì', () => {
  const env = mkRoot();
  try {
    // 71 câu (nghe 37, đọc 34): phần Đọc theo tỉ lệ ceil(75 × 34 / 100) = 26 phút; Part 6 không có câu nào thì không có hàng của Part 6
    const cau = '1-6,7-16,32-43,71-79,101-120,147-160';
    let r = M.createMock({ root: env.root, date: '2026-10-12', title: 'Mini ba', cau });
    assert.deepEqual([r.count, r.scope, r.readingMinutes, r.readingSource, r.preset], [71, 'mix', 26, 'ti-le', '']);
    let ex = sessionOf(env, r.sessionId).exercises[0];
    assert.deepEqual([ex.exam.timing, ex.questions.length, ex.questions.at(-1).no], [{ reading: 26 }, 71, 160]);
    assert.match(ex.instructions, /Phần đọc 26 phút/);
    assert.deepEqual(r.partRows.map((p) => [p.part, p.count]), [[1, 6], [2, 10], [3, 12], [4, 9], [5, 20], [7, 14]]);
    // --doc-phut thay mặc định
    r = M.createMock({ root: env.root, date: '2026-10-13', title: 'Mini bốn', cau, docPhut: 30 });
    assert.deepEqual([r.readingMinutes, r.readingSource], [30, 'doc-phut']);
    assert.deepEqual(sessionOf(env, r.sessionId).exercises[0].exam.timing, { reading: 30 });
    // chuỗi số cũng được (giá trị từ dòng lệnh, MCP)
    r = M.createMock({ root: env.root, date: '2026-10-14', title: 'Mini năm', parts: 'mini', docPhut: '40' });
    assert.deepEqual([r.count, r.readingMinutes, r.readingSource], [100, 40, 'doc-phut']);
    // --parts mini kèm --cau: --cau thay dải câu của mẫu, 35 phút của mẫu giữ nguyên
    r = M.createMock({ root: env.root, date: '2026-10-15', title: 'Mini sáu', parts: 'mini', cau: '1-6,101-110' });
    assert.deepEqual([r.count, r.preset, r.readingMinutes, r.readingSource, r.scope], [16, 'mini', 35, 'mau-mini', 'mix']);
    // Mọi đề ít câu đọc hơn 100: theo tỉ lệ; đủ 100 câu đọc (--cau 101-200) hoặc không có câu đọc: 75
    r = M.createMock({ root: env.root, date: '2026-10-16', title: 'Đọc trọn', cau: '101-200' });
    assert.deepEqual([r.count, r.scope, r.readingMinutes, r.readingSource], [100, 'R', 75, 'mac-dinh']);
    r = M.createMock({ root: env.root, date: '2026-10-17', title: 'Một Part', cau: '101-130' });
    assert.deepEqual([r.scope, r.readingMinutes], ['5', 23], 'một Part: phạm vi là Part đó; 30 câu đọc → ceil(22,5) = 23 phút');
    r = M.createMock({ root: env.root, date: '2026-10-18', title: 'Chỉ nghe tự chọn', cau: '1-6,7-31' });
    assert.deepEqual([r.scope, r.hasReading, r.readingMinutes], ['L', false, 75]);
    assert.ok(!('listening' in sessionOf(env, r.sessionId).exercises[0].exam));
    // câu nhập từ bảng: số phút thêm --doc-phut vẫn dùng được (nhập từ bảng không dùng --cau, --parts mini)
    const dir = fs.mkdtempSync(path.join(env.root, 'bang-'));
    const csv = path.join(dir, 'de.csv');
    fs.writeFileSync(csv, 'no,part,answer,prompt,A,B,C,D\n101,5,C,"The report is due ___ Friday.",until,within,by,since\n102,5,A,"Ms. Lee ___ at noon.",left,leave,leaves,leaving\n');
    let imp = M.importMock(csv, { root: env.root, date: '2026-10-19', title: 'Bảng ngắn' });
    assert.deepEqual([imp.readingMinutes, imp.readingSource], [2, 'ti-le']);
    imp = M.importMock(csv, { root: env.root, date: '2026-10-20', title: 'Bảng ngắn hai', docPhut: 12 });
    assert.deepEqual([imp.readingMinutes, imp.readingSource], [12, 'doc-phut']);
    for (const bad of [{ cau }, { parts: 'mini' }]) {
      assert.throws(() => M.importMock(csv, { root: env.root, date: '2026-10-21', title: 'Bảng và cau', ...bad }), /mock import lấy số câu từ cột no của bảng: không dùng --cau hay --parts mini/);
    }
    const before = fs.readdirSync(path.join(env.root, 'content', 'sessions')).length;
    // lỗi: không tạo gì
    const bad = (opts, re, label) => assert.throws(() => M.createMock({ root: env.root, date: '2026-11-01', title: 'Thử lỗi', ...opts }), re, label);
    bad({ cau: '1-4,4-6' }, /--cau: câu 4 bị chọn hai lần/, 'trùng');
    bad({ cau: 'abc' }, /--cau: "abc" không phải số câu hay dải câu/, 'không phải số');
    bad({ cau: '1-201' }, /--cau: .*từ 1 đến 200/, 'ngoài đề');
    bad({ parts: 'L', cau: '1-4' }, /chọn một: --parts L hoặc --cau/, 'parts L kèm cau');
    bad({ parts: 'full', cau: '1-4' }, /chọn một: --parts full hoặc --cau/, 'parts full kèm cau');
    bad({ parts: 'foo' }, /--parts phải là full .* hoặc mini .*--cau/, 'parts lạ');
    for (const v of ['0', '181', '3.5', 'abc', '-5', '12 phút']) bad({ parts: 'mini', docPhut: v }, /--doc-phut phải là số phút nguyên từ 1 đến 180/, `doc-phut ${v}`);
    bad({ cau: '1-6,7-31', docPhut: 20 }, /đề không có câu đọc \(Part 5–7\): bỏ --doc-phut/, 'doc-phut cho đề chỉ nghe');
    bad({ parts: 'L', docPhut: 20 }, /đề không có câu đọc/, 'doc-phut cho --parts L');
    assert.equal(fs.readdirSync(path.join(env.root, 'content', 'sessions')).length, before, 'mọi lỗi: không tạo buổi');
    // đề đánh số lại từ 1: 1…N liền nhau đều rơi vào Part 1–4 theo đề gốc: không đoán Part, nói rõ cách làm đúng
    r = M.createMock({ root: env.root, date: '2026-11-02', title: 'Mini đánh số lại', cau: '1-100' });
    assert.ok(r.warnings.some((w) => /dải câu 1–100 đều thuộc Part 1–4 \(phần nghe\) theo số của đề gốc 200 câu.*không đoán được từ số câu: dùng --cau theo số của đề gốc \(phần đọc bắt đầu ở câu 101\), hoặc mock import với cột part/.test(w)), r.warnings.join(' | '));
    assert.deepEqual([r.scope, r.count, r.hasReading], ['L', 100, false]);
    for (const [title, c] of [['Ngắn 1-30', '1-30'], ['Đủ phần đọc 1-120', '1-120'], ['Có kẽ hở', '1-4,7-60']]) {
      r = M.createMock({ root: env.root, date: '2026-11-03', title, cau: c, sessionId: undefined, dryRun: true });
      assert.ok(!r.warnings.some((w) => /đều thuộc Part 1–4/.test(w)), `${c}: không cần nhắc`);
    }
  } finally { env.rm(); }
});

test('createMock mini: khoá theo số câu của đề gốc ghi đúng câu; khoá đánh số 1–100 theo thứ tự thì không đoán (lỗi, không tạo gì) và answers --by-position điền theo thứ tự trong đề', () => {
  const env = mkRoot();
  try {
    // khoá có số câu của đề gốc: ghi đúng câu; câu có trong khoá mà không thuộc đề thì bỏ qua và báo
    let r = M.createMock({ root: env.root, date: '2026-10-12', title: 'Mini khoá gốc', parts: 'mini', key: '1 A\n2 B\n7 C\n101 D\n147 A\n120 B\n' });
    let qs = sessionOf(env, r.sessionId).exercises[0].questions;
    assert.deepEqual([r.answered, qs[0].answer, qs[1].answer, qs.find((q) => q.no === 7).answer, qs.find((q) => q.no === 101).answer, qs.find((q) => q.no === 147).answerSource], [5, 'A', 'B', 'C', 'D', 'tai-lieu']);
    assert.match(r.warnings.join(' | '), /khoá có câu không thuộc đề, đã bỏ qua: 120/);
    // khoá 1–100 theo thứ tự: không đoán là số đề gốc hay thứ tự
    const ordered = rangeOf(1, 100).map((n) => `${n} ${'ABC'[n % 3]}`).join('\n');
    const before = fs.readdirSync(path.join(env.root, 'content', 'sessions')).length;
    assert.throws(() => M.createMock({ root: env.root, date: '2026-10-13', title: 'Mini khoá thứ tự', parts: 'mini', key: ordered }),
      /khoá có đúng 100 câu đánh số 1–100, mà câu của đề là 1–4, 7–19, .* \(số của đề gốc\): không đoán được khoá theo số của đề gốc hay theo thứ tự câu trong đề\. .*answers <session-id> <exercise-id> <tệp-khoá> --by-position/s);
    assert.equal(fs.readdirSync(path.join(env.root, 'content', 'sessions')).length, before, 'lỗi: không tạo gì');
    assert.throws(() => M.createMock({ root: env.root, date: '2026-10-13', title: 'Mini khoá thứ tự', cau: '1-6,101-110', key: rangeOf(1, 16).map((n) => `${n} A`).join('\n') }), /không đoán được khoá/);
    // khoá chỉ một phần (1–10): vẫn theo số câu của đề (không phủ đủ 1…N nên không mơ hồ)
    r = M.createMock({ root: env.root, date: '2026-10-14', title: 'Mini khoá ngắn', parts: 'mini', key: rangeOf(1, 10).map((n) => `${n} A`).join('\n') });
    assert.equal(r.answered, 4 + 4, 'câu 1–4 và 7–10');
    // tạo không kèm khoá rồi điền theo thứ tự: câu thứ 5 của đề là câu 7
    r = M.createMock({ root: env.root, date: '2026-10-15', title: 'Mini rồi khoá', parts: 'mini' });
    const ex = sessionOf(env, r.sessionId).exercises[0];
    const res = applyAnswers(ex, parseAnswerKey(ordered).keys, { byPosition: true });
    assert.deepEqual(res.errors, []);
    qs = res.exercise.questions;
    assert.deepEqual([qs[4].no, qs[4].answer, qs[99].no, qs[99].answer, qs.filter((q) => q.answer).length], [7, 'ABC'[5 % 3], 173, 'ABC'[100 % 3], 100]);
    assert.match(res.positionMap.join(' '), /5→7/);
  } finally { env.rm(); }
});

test('createMock mini: tệp nghe theo câu, đoạn phải thuộc đề (không có câu 20 hay câu 50 thì lỗi); băng theo Part dùng được; một tệp ngắn bị nhắc theo số câu nghe; đề không có câu nghe không nhận tệp nghe', () => {
  const env = mkRoot();
  try {
    const mp3 = (n, sec) => { const f = path.join(env.src, n); fs.writeFileSync(f, silentWav(sec)); return f; };
    // băng theo Part: mini có đủ Part 1–4
    let r = M.createMock({ root: env.root, date: '2026-10-12', title: 'Mini băng', parts: 'mini', audio: [1, 2, 3, 4].map((k) => mp3(`part${k}.mp3`, 3 + k * 0.5)) });
    assert.deepEqual([r.layout, sessionOf(env, r.sessionId).exercises[0].exam.listening.tapes.map((t) => t.part)], ['tapes', ['1', '2', '3', '4']]);
    // tệp theo câu, đoạn: câu 7 và đoạn 32–34 có trong mini
    r = M.createMock({ root: env.root, date: '2026-10-13', title: 'Mini theo câu', parts: 'mini', audio: [mp3('q7.mp3', 3), mp3('p3-32-34.mp3', 3.5)] });
    const ex = sessionOf(env, r.sessionId).exercises[0];
    assert.deepEqual([r.layout, ex.questions.find((q) => q.no === 7).audio, ex.passages.map((p) => p.id), ex.questions.find((q) => q.no === 33).passage], ['clips', `tai-lieu/${r.sessionId}/q7.mp3`, ['p3-32-34'], 'p3-32-34']);
    // câu 20, đoạn 50–52 không có trong mini (Part 2 chỉ tới câu 19, Part 3 chỉ tới câu 49)
    const before = fs.readdirSync(path.join(env.root, 'content', 'sessions')).length;
    assert.throws(() => M.createMock({ root: env.root, date: '2026-10-14', title: 'Mini câu 20', parts: 'mini', audio: [mp3('q20.mp3', 3), mp3('q7.mp3', 4)] }), /tệp "q20\.mp3" là của câu 20 mà đề không có câu 20/);
    assert.throws(() => M.createMock({ root: env.root, date: '2026-10-14', title: 'Mini đoạn 50', parts: 'mini', audio: [mp3('p3-47-49.mp3', 3), mp3('p3-50-52.mp3', 4)] }), /tệp "p3-50-52\.mp3" là của đoạn 50–52 mà đề không có câu 50/);
    assert.equal(fs.readdirSync(path.join(env.root, 'content', 'sessions')).length, before);
    // một tệp nghe liền mạch ngắn: ngưỡng cảnh báo theo số câu nghe (50 câu → khoảng 23 phút thay vì 45)
    r = M.createMock({ root: env.root, date: '2026-10-15', title: 'Mini một tệp', parts: 'mini', audio: [mp3('nghe-mini.mp3', 3)] });
    assert.ok(r.warnings.some((w) => /tệp nghe chỉ dài \d+ phút \(băng của 50 câu nghe khoảng 23 phút\)/.test(w)), r.warnings.join(' | '));
    // đề không có câu nghe không nhận tệp nghe, kể cả khi dải câu tự chọn
    assert.throws(() => M.createMock({ root: env.root, date: '2026-10-16', title: 'Đọc có nghe', cau: '101-130', audio: [mp3('nghe.mp3', 3)] }), /đề \(câu 101–130\) không có câu nghe: bỏ --audio/);
  } finally { env.rm(); }
});

test('CLI mock new --parts mini, --cau, --doc-phut: in Phần đọc và bảng theo Part (dải câu thật), --json có phút và danh sách câu; validate 0 lỗi 0 lưu ý; build; trợ giúp nêu các cờ mới', () => {
  const p = tmpProject('nhip-mock-mini-');
  try {
    const cli = cliAt(p.root);
    const inbox = path.join(p.root, 'content', '_inbox', '2026-10-12');
    fs.mkdirSync(inbox, { recursive: true });
    ['part1.mp3', 'part2.mp3', 'part3.mp3', 'part4.mp3'].forEach((n, k) => fs.writeFileSync(path.join(inbox, n), silentWav(3 + k * 0.5)));
    fs.writeFileSync(path.join(inbox, 'de-mini.pdf'), tinyPdf('Mini'));
    fs.writeFileSync(path.join(inbox, 'khoa.txt'), '1 A\n2 B\n3 C\n4 D\n7 A\n101 B\n147 C\n');
    const args = ['mock', 'new', '--date', '2026-10-12', '--title', 'Mini test tháng 10', '--parts', 'mini',
      '--audio', ...['part1', 'part2', 'part3', 'part4'].map((n) => `content/_inbox/2026-10-12/${n}.mp3`), '--pdf', 'content/_inbox/2026-10-12/de-mini.pdf', '--key', 'content/_inbox/2026-10-12/khoa.txt'];
    let r = cli([...args, '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Xem trước \(chưa ghi gì\): buổi mới content\/sessions\/2026-10-12-de-thi-mini-test-thang-10\/ · bài "de-thi-mini-test-thang-10" · 100 câu/);
    assert.match(r.stdout, /Phần đọc: 35 phút \(mẫu mini test, đổi bằng --doc-phut\)/);
    assert.match(r.stdout, /Part 2 · Hỏi – đáp +7–19 +13 +1\/13/);
    assert.match(r.stdout, /Part 7 · Đọc hiểu +147–173 +27 +1\/27/);
    assert.match(r.stdout, /Tổng: 100 câu · đáp án 7\/100/);
    assert.deepEqual(fs.readdirSync(path.join(p.root, 'content', 'sessions')), [], '--dry-run không ghi');
    r = cli(args);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /✔ Tạo content\/sessions\/2026-10-12-de-thi-mini-test-thang-10\/ · bài "de-thi-mini-test-thang-10" · 100 câu/);
    assert.match(r.stdout, /Phần nghe: băng theo Part/);
    const id = '2026-10-12-de-thi-mini-test-thang-10';
    const ex = readJSON(path.join(p.root, 'content', 'sessions', id, 'session.json')).exercises[0];
    assert.deepEqual([ex.scope, ex.questions.length, ex.exam.timing, ex.exam.listening.tapes.length], ['mix', 100, { reading: 35 }, 4]);
    // validate 0 lỗi 0 lưu ý (đề trong sách + PDF; 7/100 đáp án thì thiếu nhiều: lưu ý), build, status
    r = cli(['validate']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /1 buổi · 0 lỗi · /);
    r = cli(['build']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(fs.readFileSync(path.join(p.root, 'data', 'content.js'), 'utf8').includes('"reading": 35'), 'data/content.js có thời gian phần Đọc');
    // --cau, --doc-phut, --json: ngày khác (buổi mới)
    r = cli(['mock', 'new', '--date', '2026-10-13', '--title', 'Đề riêng', '--cau', '1-6,7-16,101-120', '--doc-phut', '20', '--json']);
    assert.equal(r.status, 0, r.stderr);
    const j = JSON.parse(r.stdout);
    assert.deepEqual([j.count, j.scope, j.readingMinutes, j.readingSource, j.cau, j.hasListening, j.hasReading], [36, 'mix', 20, 'doc-phut', '1–16, 101–120', true, true]);
    assert.deepEqual(j.partRows.map((x) => [x.part, x.nos.length]), [[1, 6], [2, 10], [5, 20]]);
    r = cli(['mock', 'new', '--date', '2026-10-14', '--title', 'Đề riêng hai', '--cau', '1-4,7-9,15-17', '--dry-run']);
    assert.match(r.stdout, /Part 2 · Hỏi – đáp +7–9, 15–17 +6 +0\/6/, 'Part không liền số: liệt kê từng dải');
    assert.doesNotMatch(r.stdout, /Phần đọc:/, 'đề chỉ nghe: không có dòng Phần đọc');
    // lỗi: mã 1, lời tiếng Việt; không tạo gì
    const before = fs.readdirSync(path.join(p.root, 'content', 'sessions')).length;
    for (const [extra, re] of [[['--cau', '1-4,4-6'], /✖ --cau: câu 4 bị chọn hai lần/], [['--cau', 'abc'], /✖ --cau: "abc" không phải số câu hay dải câu/], [['--parts', 'L', '--cau', '1-4'], /✖ chọn một: --parts L hoặc --cau/],
      [['--parts', 'mini', '--doc-phut', '0'], /✖ --doc-phut phải là số phút nguyên từ 1 đến 180/], [['--cau', '1-4', '--doc-phut', '20'], /✖ đề không có câu đọc/], [['--cau'], /--cau cần một giá trị/]]) {
      r = cli(['mock', 'new', '--date', '2026-10-20', '--title', 'Thử lỗi', ...extra]);
      assert.equal(r.status, 1, extra.join(' '));
      assert.match(r.stderr, re, extra.join(' '));
    }
    assert.equal(fs.readdirSync(path.join(p.root, 'content', 'sessions')).length, before);
    // mock import kèm --doc-phut
    r = cli(['mock', 'import', path.join(REAL_ROOT, 'docs', 'mau', 'de-thi.csv'), '--date', '2026-10-21', '--title', 'Mẫu có phút', '--doc-phut', '15', '--ngoai-du-an', '--json']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual([JSON.parse(r.stdout).readingMinutes, JSON.parse(r.stdout).readingSource], [15, 'doc-phut']);
    // trợ giúp
    r = cli(['help']);
    assert.match(r.stdout, /--parts L\|R\|full\|mini\] \[--cau <dải số câu>\] \[--doc-phut <phút>\]/);
    assert.match(r.stdout, /--parts mini = mẫu mini test --cau 1-4,7-19,32-49,71-85,101-115,131-138,147-173 \(Nghe 50, Đọc 50\) với phần/);
    assert.match(r.stdout, /Đọc 35 phút, cả đề khoảng 60 phút; mẫu mặc định, đổi bằng --cau, --doc-phut/);
    assert.match(r.stdout, /đề đánh số lại từ 1 thì không đoán được Part: ghi số của đề gốc, hoặc dùng mock import với cột part/);
  } finally { p.rm(); }
});

test('POST /api/mock: parts "mini", cau, docPhut: xem trước trả phút phần Đọc và các Part (kèm danh sách câu); tạo thật ghi thời gian vào session.json; tham số sai → 400 bằng tiếng Việt, không tạo gì', { skip: skipSrv }, async () => {
  const s = await startMockServer();
  try {
    const day = '2026-10-12';
    let r = await s.write('/api/mock', { date: day, title: 'Mini test', parts: 'mini', dryRun: true, files: [] });
    assert.equal(r.status, 200, await r.clone().text());
    let j = await r.json();
    assert.deepEqual([j.ok, j.count, j.scope, j.hasListening, j.hasReading, j.readingMinutes, j.readingSource, j.built], [true, 100, 'mix', true, true, 35, 'mau-mini', null]);
    assert.deepEqual(j.partRows.map((x) => [x.part, x.from, x.to, x.nos.length]), [[1, 1, 4, 4], [2, 7, 19, 13], [3, 32, 49, 18], [4, 71, 85, 15], [5, 101, 115, 15], [6, 131, 138, 8], [7, 147, 173, 27]]);
    assert.equal(j.missingText, '1–4, 7–19, 32–49, 71–85, 101–115, 131–138, 147–173');
    // tạo thật với dải câu riêng và số phút: build chạy, session.json ghi đúng
    r = await s.write('/api/mock', { date: day, title: 'Mini riêng', cau: '1-4,7-19,101-115', docPhut: 20, key: '1 A\n7 B\n101 C\n', files: [] });
    assert.equal(r.status, 200, await r.clone().text());
    j = await r.json();
    assert.deepEqual([j.ok, j.count, j.answered, j.scope, j.readingMinutes, j.readingSource, j.built], [true, 32, 3, 'mix', 20, 'doc-phut', true]);
    const sf = path.join(s.root, 'content', 'sessions', j.sessionId, 'session.json');
    const ex = readJSON(sf).exercises[0];
    assert.deepEqual([ex.questions.length, ex.exam.timing, ex.questions.map((q) => q.no).slice(3, 6)], [32, { reading: 20 }, [4, 7, 8]]);
    assert.ok(fs.readFileSync(path.join(s.root, 'data', 'content.js'), 'utf8').includes('"reading": 20'));
    // tham số sai: 400, lời tiếng Việt
    const sessions = () => fs.readdirSync(path.join(s.root, 'content', 'sessions')).length;
    const n = sessions();
    for (const [body, re] of [
      [{ cau: 'abc' }, /--cau: "abc" không phải số câu hay dải câu/], [{ cau: '1-4,4-6' }, /câu 4 bị chọn hai lần/], [{ cau: 42 }, /cau phải là chữ/],
      [{ parts: 'L', cau: '1-4' }, /chọn một: --parts L hoặc --cau/], [{ parts: 'mini', docPhut: 0 }, /--doc-phut phải là số phút nguyên từ 1 đến 180/],
      [{ parts: 'mini', docPhut: 35.5 }, /--doc-phut phải là số phút nguyên/], [{ parts: 'mini', docPhut: 'abc' }, /--doc-phut phải là số phút nguyên/],
      [{ parts: 'mini', docPhut: true }, /docPhut phải là số phút/], [{ parts: 'mini', docPhut: [35] }, /docPhut phải là số phút/],
      [{ cau: '1-4', docPhut: 20 }, /đề không có câu đọc/], [{ parts: 'mini', key: Array.from({ length: 100 }, (_, i) => `${i + 1} A`).join('\n') }, /không đoán được khoá theo số của đề gốc hay theo thứ tự câu trong đề/]]) {
      r = await s.write('/api/mock', { date: '2026-10-13', title: 'Thử lỗi', files: [], ...body });
      assert.equal(r.status, 400, JSON.stringify(body));
      const e = await r.json();
      assert.equal(e.ok, false);
      assert.match(e.error, re, JSON.stringify(body));
    }
    assert.equal(sessions(), n, 'mọi lỗi: không tạo buổi');
  } finally { await s.close(); }
});

test('MCP nhip_create_mock: parts "mini", cau, docPhut (xem trước, tạo); dải câu lỗi hoặc khoá 1–100 theo thứ tự cho đề mini bị từ chối kèm cách hỏi người học; lược đồ nêu đủ tham số mới', { timeout: 120000 }, async () => {
  const p = tmpProject('nhip-mock-mcp-mini-');
  const c = await mcpClient(p.root);
  try {
    const tool = (await c.req('tools/list')).result.tools.find((t) => t.name === 'nhip_create_mock');
    const props = tool.inputSchema.properties;
    assert.deepEqual(props.parts.enum, ['full', 'L', 'R', 'mini']);
    assert.deepEqual([props.cau.type, props.docPhut.type, props.docPhut.minimum, props.docPhut.maximum], ['string', 'integer', 1, 180]);
    assert.match(tool.description, /parts "mini" = mẫu mini test 100 câu.*phần Đọc 35 phút.*cau = đúng những câu cần.*số câu THEO ĐỀ GỐC 200 câu.*KHÔNG đoán Part.*docPhut = số phút phần Đọc/);
    let r = await c.call('nhip_create_mock', { date: '2026-10-12', title: 'Mini MCP', parts: 'mini', dryRun: true });
    assert.ok(!r.isError, r.content[0].text);
    let s = r.structuredContent;
    assert.deepEqual([s.dryRun, s.count, s.scope, s.readingMinutes, s.readingSource, s.hasListening, s.hasReading], [true, 100, 'mix', 35, 'mau-mini', true, true]);
    assert.deepEqual(fs.readdirSync(path.join(p.root, 'content', 'sessions')), [], 'xem trước không ghi gì');
    r = await c.call('nhip_create_mock', { date: '2026-10-12', title: 'Mini MCP', cau: '1-4,7-19,101-115', docPhut: 20, key: '1 A\n7 B\n' });
    assert.ok(!r.isError, r.content[0].text);
    s = r.structuredContent;
    assert.deepEqual([s.created, s.count, s.answered, s.readingMinutes, s.readingSource], [true, 32, 2, 20, 'doc-phut']);
    assert.ok(s.next.some((x) => /byPosition/.test(x)), 'nhắc byPosition cho khoá đánh số theo thứ tự câu của mini test');
    assert.equal(readJSON(path.join(p.root, 'content', 'sessions', s.sessionId, 'session.json')).exercises[0].exam.timing.reading, 20);
    // khoá 1–100 theo thứ tự: lỗi, hướng dẫn hỏi người học hoặc byPosition
    r = await c.call('nhip_create_mock', { date: '2026-10-13', title: 'Mini khoá thứ tự', parts: 'mini', key: Array.from({ length: 100 }, (_, i) => `${i + 1} A`).join('\n') });
    assert.ok(r.isError);
    assert.match(r.content[0].text, /không đoán được khoá theo số của đề gốc hay theo thứ tự câu trong đề/);
    assert.match(r.content[0].text, /Cách sửa: HỎI người học khoá đánh số theo số câu của đề gốc hay theo thứ tự trong đề; hoặc tạo đề không kèm khoá rồi nhip_set_answers với byPosition/);
    // dải câu lỗi, trùng, kèm parts L; phút quá lớn; đề chỉ nghe kèm phút
    for (const bad of [{ cau: 'abc' }, { cau: '1-4,4-6' }, { parts: 'L', cau: '1-4' }, { parts: 'mini', docPhut: 500 }, { cau: '1-4', docPhut: 20 }]) {
      r = await c.call('nhip_create_mock', { date: '2026-10-14', title: 'Thử lỗi', ...bad });
      assert.ok(r.isError, JSON.stringify(bad));
    }
    assert.equal(fs.readdirSync(path.join(p.root, 'content', 'sessions')).length, 1, 'lỗi thì không tạo thêm buổi');
  } finally { await c.close(); p.rm(); }
});

test('Trang #/mock/new: lựa chọn Mini test, mục "Cấu trúc riêng" (dải câu, phút phần Reading) kiểm tra ở bước 1, gửi parts, cau, docPhut đúng quy tắc; lệnh tương đương; lưới theo số câu thật của từng Part', async () => {
  const calls = [];
  const P = await loadMockPage({ fetchImpl: (url, opts) => { calls.push(JSON.parse(opts.body)); return Promise.resolve(jsonResp(200, { ok: true, dryRun: true, layout: 'none', scope: 'mix', count: 0, answered: 0, missing: [], missingText: '', warnings: [], partRows: [], answers: {}, conflict: null })); } });
  const M = P.T.__mock;
  const W = M.W();
  let out = P.render();
  // bốn phần thi; Mini test nêu 100 câu, khoảng 60 phút; mục Cấu trúc riêng đóng khi chưa dùng, có hai ô
  assert.equal((out.match(/data-scope="/g) || []).length, 4);
  assert.match(out, /data-scope="mini" aria-pressed="false">Mini test \(100 câu, khoảng 60 phút\)<\/button>/);
  assert.match(out, /<details class="mock-help" data-custom>/, 'chưa dùng thì đóng');
  assert.match(out, /name="cau"[^>]*placeholder="1-4,7-19,32-49,71-85,101-115,131-138,147-173"/);
  assert.match(out, /type="number" id="mk-doc" name="docPhut" min="1" max="180"/);
  assert.match(pageText(out), /Số câu là số của đề gốc 200 câu vì Part suy từ số câu: Part 1 câu 1–6, Part 2 câu 7–31, Part 3 câu 32–70, Part 4 câu 71–100, Part 5 câu 101–130, Part 6 câu 131–146, Part 7 câu 147–200\. Đề đánh số lại từ 1 thì không đoán được Part/);
  P.mount();
  P.fire('click', '[data-scope]', { dataset: { scope: 'mini' } });
  assert.equal(W.scope, 'mini');
  out = P.render();
  assert.match(out, /data-scope="mini" aria-pressed="true"/);
  assert.match(pageText(out), /100 câu: Listening 50 \(Part 1 câu 1–4, Part 2 câu 7–19, Part 3 câu 32–49, Part 4 câu 71–85\), Reading 50 \(Part 5 câu 101–115, Part 6 câu 131–138, Part 7 câu 147–173\), phần Reading 35 phút\. Đây là mẫu mặc định/);
  assert.deepEqual(clone(M.shape()), { listening: 50, reading: 50, total: 100, custom: false, parts: { 1: 4, 2: 13, 3: 18, 4: 15, 5: 15, 6: 8, 7: 27 } });
  Object.assign(W, { title: 'Mini test tháng 10', date: '2026-10-12' });
  assert.deepEqual(clone(M.payload()), { date: '2026-10-12', title: 'Mini test tháng 10', parts: 'mini', key: '', files: [] });
  assert.equal(M.cliText(), 'node tools/content.mjs mock new --date 2026-10-12 --title "Mini test tháng 10" --parts mini');
  // dải câu sai: lỗi ở ô, mục mở sẵn, không sang bước 2; ghi chú tức thì dưới ô
  P.fire('input', '[data-info-form] input', { name: 'cau', value: '1-4,4-6' });
  assert.match(M.cauNote(), /^Chưa đúng: câu 4 bị chọn hai lần/);
  P.fire('submit', '[data-info-form]');
  assert.deepEqual([W.step, W.errors.cau, W.customOpen], [1, 'Dải câu chưa đúng: câu 4 bị chọn hai lần ("1-4" và "4-6")', true]);
  out = P.render();
  assert.match(out, /<details class="mock-help" data-custom open>/);
  assert.match(out, /name="cau"[^>]*aria-invalid="true"/);
  assert.match(pageText(out), /Dải câu chưa đúng: câu 4 bị chọn hai lần/);
  assert.doesNotMatch(pageText(out), /Chưa đúng:/, 'lỗi đã hiện dưới ô: ghi chú tức thì không nói lại lần hai');
  assert.equal(M.cauNote(), '');
  // phút sai; phút cho đề không có câu đọc
  P.fire('input', '[data-info-form] input', { name: 'cau', value: '1-4,7-19,101-115' });
  assert.equal(W.errors.cau, undefined, 'gõ lại thì lỗi cũ bỏ');
  P.fire('input', '[data-info-form] input', { name: 'docPhut', value: '500' });
  P.fire('submit', '[data-info-form]');
  assert.deepEqual([W.step, W.errors.docPhut], [1, 'Số phút là số nguyên từ 1 đến 180.']);
  P.fire('input', '[data-info-form] input', { name: 'cau', value: '1-4,7-19' });
  P.fire('input', '[data-info-form] input', { name: 'docPhut', value: '20' });
  P.fire('submit', '[data-info-form]');
  assert.deepEqual([W.step, W.errors.docPhut], [1, 'Đề này không có câu đọc: bỏ số phút Reading, hoặc đổi phần thi, dải câu.']);
  assert.match(M.cauNote(), /^17 câu: Listening 17 \(Part 1: 4, Part 2: 13\), Reading 0 \(–\)\.$/);
  // dải 1…N liền nhau kiểu đề đánh số lại từ 1: nhắc ngay ở bước 1 (Nhịp không đoán Part)
  P.fire('input', '[data-info-form] input', { name: 'cau', value: '1-100' });
  assert.match(M.cauNote(), /^100 câu: Listening 100 \(Part 1: 6, Part 2: 25, Part 3: 39, Part 4: 30\), Reading 0 \(–\)\. Lưu ý: các câu 1 đến N liền nhau đều thuộc Part 1–4 \(phần nghe\) theo số của đề gốc\. .*không đoán được Part: hãy ghi số câu của đề gốc \(phần đọc bắt đầu ở câu 101\)\.$/);
  P.fire('input', '[data-info-form] input', { name: 'cau', value: '1-4,7-19' });
  // hợp lệ: sang bước 2; nội dung gửi: mini kèm cau thì parts mini (dải câu thay dải của mẫu), phút là số
  P.fire('input', '[data-info-form] input', { name: 'cau', value: '1-4,7-19,101-115' });
  P.fire('submit', '[data-info-form]');
  assert.deepEqual([W.step, Object.keys(W.errors).length], [2, 0]);
  assert.deepEqual(clone(M.payload()), { date: '2026-10-12', title: 'Mini test tháng 10', parts: 'mini', cau: '1-4,7-19,101-115', docPhut: 20, key: '', files: [] });
  assert.equal(M.cliText(), 'node tools/content.mjs mock new --date 2026-10-12 --title "Mini test tháng 10" --parts mini --cau "1-4,7-19,101-115" --doc-phut 20');
  assert.deepEqual(clone(M.shape()), { listening: 32 - 15, reading: 15, total: 32, custom: true, parts: { 1: 4, 2: 13, 5: 15 } });
  // phần thi khác kèm dải câu: không gửi parts (máy chủ từ chối "--parts L" kèm --cau); không có dải câu: gửi phần thi như cũ
  W.scope = 'full';
  assert.deepEqual(clone(M.payload()), { date: '2026-10-12', title: 'Mini test tháng 10', cau: '1-4,7-19,101-115', docPhut: 20, key: '', files: [] });
  assert.equal(M.cliText(), 'node tools/content.mjs mock new --date 2026-10-12 --title "Mini test tháng 10" --cau "1-4,7-19,101-115" --doc-phut 20');
  W.cau = '';
  W.docPhut = '';
  assert.deepEqual(clone(M.payload()), { date: '2026-10-12', title: 'Mini test tháng 10', parts: 'full', key: '', files: [] });
  W.scope = 'R';
  assert.deepEqual(clone(M.shape()), { listening: 0, reading: 100, total: 100, custom: false, parts: null });
  // tệp nghe cho đề không có câu nghe (Reading, hoặc dải câu chỉ Part 5–7): báo, không cho sang bước 3
  W.files = [doneFile('part1.mp3', 'audio', 0), doneFile('part2.mp3', 'audio', 1)];
  assert.match(M.arrangement().problems[0], /^Phần Reading không có câu nghe/);
  W.scope = 'full';
  W.cau = '101-130';
  assert.match(M.arrangement().problems[0], /^Đề này không có câu nghe \(chỉ Part 5–7\): bỏ các tệp nghe, hoặc đổi phần thi, dải câu ở bước 1\./);
  W.cau = '1-4,7-19';
  assert.deepEqual(clone(M.arrangement().problems), []);
  // bước 3, 4: tóm tắt nêu dải câu và số phút; lưới đúng các số câu của từng Part (không lấp chỗ trống giữa hai dải)
  W.cau = '1-4,7-9,15-17,101-103';
  W.docPhut = '12';
  W.files = [];
  W.step = 4;
  const rows = [{ part: 1, name: 'P1', from: 1, to: 4, count: 4, answered: 1, nos: [1, 2, 3, 4] }, { part: 2, name: 'P2', from: 7, to: 17, count: 6, answered: 0, nos: [7, 8, 9, 15, 16, 17] }, { part: 5, name: 'P5', from: 101, to: 103, count: 3, answered: 0, nos: [101, 102, 103] }];
  W.preview = { stamp: 'x', data: { ok: true, dryRun: true, layout: 'none', scope: 'mix', count: 13, answered: 1, missing: [2, 3, 4], missingText: '2–4', warnings: [], partRows: rows, answers: { 1: 'A' }, conflict: null, hasListening: true, hasReading: true, readingMinutes: 12, readingSource: 'doc-phut' } };
  out = P.render();
  assert.match(pageText(out), /Phần thi Dải câu riêng: 1-4,7-9,15-17,101-103 · 13 câu \(Listening 10, Reading 3\)/);
  assert.match(pageText(out), /Phần Reading 12 phút, đồng hồ đếm ngược/);
  const grid = String(M.previewBlock(true));
  assert.equal((grid.match(/<li class="mock-cell/g) || []).length, 13, 'đúng 13 ô: không có ô cho câu 10–14');
  assert.match(pageText(grid), /Part 2 · P2 câu 7–9, 15–17 · 0\/6/);
  assert.match(pageText(grid), /Part 1 · P1 câu 1–4 · 1\/4/);
  assert.doesNotMatch(grid, /mock-cell__no">10</);
  // máy chủ trả partRows cũ (không có nos): lưới theo từ–đến như trước
  W.preview.data.partRows = [{ part: 5, name: 'P5', from: 101, to: 103, count: 3, answered: 0 }];
  assert.equal((String(M.previewBlock(true)).match(/<li class="mock-cell/g) || []).length, 3);
});

// ---------- Nhập bảng đề ngay trên trang Tạo đề thi thử (role "table" của POST /api/mock → importMock) ----------
const SAMPLE_CSV = path.join(REAL_ROOT, 'docs', 'mau', 'de-thi.csv');
const SAMPLE_XLSX = path.join(REAL_ROOT, 'docs', 'mau', 'de-thi.xlsx');

test('mock import: bảng quá lớn (> 8 MB) bị từ chối trước khi đọc; XLSX nén bất thường ("zip bomb") hoặc hỏng báo bằng MockError tiếng Việt, không văng lỗi lạ', () => {
  const env = mkRoot();
  try {
    const big = path.join(env.src, 'lon.csv');
    fs.writeFileSync(big, Buffer.alloc(9 * 1024 * 1024, 0x41));
    assert.throws(() => M.parseImportFile(big, { root: env.root }), (e) => e instanceof M.MockError && e.status === 413 && /^"lon\.csv" lớn 9 MB, quá mức của một bảng đề \(tối đa 8 MB; đề 200 câu chỉ vài chục KB\)/.test(e.message));
    assert.equal(M.TABLE_MAX_BYTES, 8 * 1024 * 1024);
    // một mục XML 20 MB toàn số 0 (nén còn ~20 KB): dưới trần chung của readZip nhưng vượt trần của bảng đề
    const bomb = path.join(env.src, 'bom.xlsx');
    fs.writeFileSync(bomb, writeZip([{ name: 'xl/workbook.xml', data: Buffer.alloc(20 * 1024 * 1024) }]));
    assert.throws(() => M.parseImportFile(bomb, { root: env.root }), (e) => e instanceof M.MockError && /^bom\.xlsx: không phải tệp \.xlsx hợp lệ \(mục "xl\/workbook\.xml" nén 20 MB vào \d+ KB: không phải tài liệu thật \("zip bomb"\)/.test(e.message));
    // XLSX hỏng (thiếu phần bảng tính): lỗi tiếng Việt kiểu MockError
    const broken = path.join(env.src, 'hong.xlsx');
    fs.writeFileSync(broken, writeZip([{ name: 'xl/workbook.xml', data: '<workbook></workbook>' }]));
    assert.throws(() => M.parseImportFile(broken, { root: env.root }), (e) => e instanceof M.MockError, 'XLSX không có sheet nào: MockError');
  } finally { env.rm(); }
});

test('POST /api/mock với bảng đề (role "table"): CSV, XLSX mẫu và Aiken, GIFT → cùng đề như mock import; xem trước báo định dạng, số câu; tạo thật có build; kèm tệp nghe, PDF, khoá dán', { skip: skipSrv }, async () => {
  const s = await startMockServer();
  try {
    const day = '2026-10-12';
    const expected = M.parseImportFile(SAMPLE_CSV, { root: REAL_ROOT, ngoaiDuAn: true }).questions;
    assert.equal(expected.length, 11);
    const csvPath = await s.upload(day, 'de-thi.csv', fs.readFileSync(SAMPLE_CSV), 'text/csv');
    const table = (p, name) => ({ path: p, role: 'table', ...(name ? { name } : {}) });
    const nghe = await s.upload(day, 'nghe.mp3', silentWav(3), 'audio/mpeg');
    const audio = { path: nghe, role: 'audio' };
    // xem trước: định dạng, số câu, các Part (kèm danh sách câu), phút phần Đọc theo tỉ lệ; không ghi gì, không build
    let r = await s.write('/api/mock', { date: day, title: 'Đề tự soạn', dryRun: true, files: [table(csvPath, 'de-thi.csv'), audio] });
    assert.equal(r.status, 200, await r.clone().text());
    let j = await r.json();
    assert.deepEqual([j.ok, j.dryRun, j.format, j.count, j.scope, j.built, j.hasListening, j.hasReading], [true, true, 'bang-tinh', 11, 'mix', null, true, true]);
    assert.deepEqual([j.readingMinutes, j.readingSource, j.sheet], [4, 'ti-le', undefined], '5 câu đọc: ceil(75 × 5 / 100) = 4 phút');
    assert.deepEqual(j.partRows.map((x) => [x.part, x.count, x.nos.length]), [[1, 2, 2], [2, 2, 2], [3, 1, 1], [4, 1, 1], [5, 2, 2], [6, 2, 2], [7, 1, 1]]);
    assert.equal(j.answered, 11, 'đáp án lấy từ cột answer của bảng');
    assert.deepEqual(fs.readdirSync(path.join(s.root, 'content', 'sessions')), [], 'xem trước không ghi gì');
    assert.ok(!fs.existsSync(path.join(s.root, 'data', 'content.js')), 'xem trước không build');
    // bảng mẫu có câu nghe Part 1–2 không có chữ: không tệp nghe, không PDF thì validate sẽ báo lỗi → máy chủ từ chối (xem trước cũng thế), không ghi gì
    for (const dryRun of [true, undefined]) {
      r = await s.write('/api/mock', { date: day, title: 'Đề tự soạn', dryRun, files: [table(csvPath)] });
      assert.equal(r.status, 400, `dryRun ${dryRun}`);
      assert.match((await r.json()).error, /^đề này chưa nạp được: câu 1–2, 7–8 chưa có chữ, âm thanh hay ảnh và đề không có PDF\. Thêm PDF đề in hoặc tệp nghe ở bước chọn tệp, hoặc điền chữ đề/);
    }
    assert.deepEqual(fs.readdirSync(path.join(s.root, 'content', 'sessions')), [], 'bị từ chối: không ghi gì');
    // tạo thật kèm một tệp nghe: giống hệt `mock import`, rồi build
    r = await s.write('/api/mock', { date: day, title: 'Đề tự soạn', files: [table(csvPath), audio] });
    assert.equal(r.status, 200, await r.clone().text());
    j = await r.json();
    assert.deepEqual([j.ok, j.created, j.built, j.format, j.count, j.answered, j.layout], [true, true, true, 'bang-tinh', 11, 11, 'single']);
    const ex = readJSON(path.join(s.root, 'content', 'sessions', j.sessionId, 'session.json')).exercises[0];
    assert.deepEqual([ex.kind, ex.scope, ex.questions.map((q) => q.no), ex.exam.timing, ex.questions[0].answerSource], ['mock', 'mix', expected.map((q) => q.no), { reading: 4 }, 'tai-lieu']);
    assert.ok(fs.readFileSync(path.join(s.root, 'data', 'content.js'), 'utf8').includes(j.sessionId));
    // XLSX mẫu: cùng bảng với CSV (ngày khác để tạo buổi mới); báo tên sheet
    const day2 = '2026-10-13';
    const xlsxPath = await s.upload(day2, 'de-thi.xlsx', fs.readFileSync(SAMPLE_XLSX));
    const nghe2 = await s.upload(day2, 'nghe.mp3', silentWav(3.5), 'audio/mpeg');
    r = await s.write('/api/mock', { date: day2, title: 'Đề từ Excel', dryRun: true, files: [table(xlsxPath, 'de-thi.xlsx'), { path: nghe2, role: 'audio' }] });
    j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    assert.deepEqual([j.format, j.count, j.answered, typeof j.sheet, j.sheet.length > 0], ['bang-tinh', 11, 11, 'string', true]);
    // Aiken và GIFT trong tệp .txt
    const aiken = await s.upload('2026-10-14', 'moodle-aiken.txt', Buffer.from('101. The report is due ___ Friday.\nA. until\nB. within\nC. by\nD. since\nANSWER: C\n\n102. Ms. Lee ___ at noon.\nA. left\nB. leave\nC. leaves\nD. leaving\nANSWER: A\n', 'utf8'), 'text/plain');
    r = await s.write('/api/mock', { date: '2026-10-14', title: 'Đề Aiken', dryRun: true, files: [table(aiken)] });
    j = await r.json();
    assert.deepEqual([r.status, j.format, j.count, j.answered, j.partRows.map((x) => x.part)], [200, 'aiken', 2, 2, [5]]);
    const gift = await s.upload('2026-10-15', 'moodle-gift.txt', Buffer.from('::101:: The report is due ___ Friday. { ~until ~within =by ~since }\n::102:: Ms. Lee ___ at noon. { =left ~leave ~leaves ~leaving }\n', 'utf8'), 'text/plain');
    r = await s.write('/api/mock', { date: '2026-10-15', title: 'Đề GIFT', files: [table(gift)] });
    j = await r.json();
    assert.deepEqual([r.status, j.format, j.count, j.answered, j.built], [200, 'gift', 2, 2, true]);
    // bảng kèm tệp nghe (một tệp), PDF đề in, khoá dán trùng đáp án trong bảng; --doc-phut (docPhut) thay phút theo tỉ lệ
    const day3 = '2026-10-16';
    const csv3 = await s.upload(day3, 'de-thi.csv', fs.readFileSync(SAMPLE_CSV), 'text/csv');
    const mp3 = await s.upload(day3, 'nghe.mp3', silentWav(3), 'audio/mpeg');
    const pdf = await s.upload(day3, 'de.pdf', tinyPdf('De'), 'application/pdf');
    const body = { date: day3, title: 'Bảng kèm tệp', docPhut: 9, key: '1 B\n2 C\n', files: [table(csv3), { path: mp3, role: 'audio' }, { path: pdf, role: 'pdf' }] };
    r = await s.write('/api/mock', body);
    j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    assert.deepEqual([j.layout, j.readingMinutes, j.readingSource, j.files.map((x) => x.role)], ['single', 9, 'doc-phut', ['audio', 'pdf']]);
    // khoá dán khác đáp án trong bảng: lỗi, không ghi gì
    const n = fs.readdirSync(path.join(s.root, 'content', 'sessions')).length;
    r = await s.write('/api/mock', { ...body, date: '2026-10-17', key: '1 C\n' });
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, /khoá khác đáp án đã ghi trong bảng: 1 B → C/);
    assert.equal(fs.readdirSync(path.join(s.root, 'content', 'sessions')).length, n, 'lỗi: không tạo buổi');
  } finally { await s.close(); }
});

test('POST /api/mock với bảng đề: lỗi từng hàng, định dạng lạ, PDF làm bảng, hai bảng, kèm parts hoặc cau, ngoài hộp thư, quá lớn, cột audio trỏ ra ngoài hộp thư → từ chối bằng tiếng Việt, không tạo gì; cột audio trong hộp thư dùng được', { skip: skipSrv }, async () => {
  const s = await startMockServer();
  try {
    const day = '2026-10-12';
    const table = (p) => ({ path: p, role: 'table' });
    const sessions = () => fs.readdirSync(path.join(s.root, 'content', 'sessions')).length;
    const bad = async (body, status, re, label) => {
      const r = await s.write('/api/mock', { date: day, title: 'Thử lỗi', ...body });
      assert.equal(r.status, status, `${label}: ${await r.clone().text()}`);
      const j = await r.json();
      assert.equal(j.ok, false);
      assert.match(j.error, re, label);
    };
    // lỗi từng hàng: liệt kê, không ghi gì (kể cả xem trước)
    const wrong = await s.upload(day, 'sai.csv', Buffer.from('no,part,answer\n1,1,B\nx,1,C\n2,9,A\n', 'utf8'), 'text/csv');
    for (const dryRun of [true, undefined]) {
      await bad({ files: [table(wrong)], dryRun }, 400, /^bảng có 2 lỗi, không ghi gì:\s+hàng dữ liệu 2: số câu "x" không hợp lệ.*\s+hàng dữ liệu 3 \(câu 2\): Part "9" phải là 1–7/s, `lỗi hàng, dryRun ${dryRun}`);
    }
    const odd = await s.upload(day, 'ghi-chu.txt', Buffer.from('xin chào, đây là ghi chú\n', 'utf8'), 'text/plain');
    await bad({ files: [table(odd)] }, 400, /không nhận ra định dạng của "ghi-chu\.txt"/, 'định dạng lạ');
    const pdf = await s.upload(day, 'de.pdf', tinyPdf('x'), 'application/pdf');
    await bad({ files: [table(pdf)] }, 400, /"de\.pdf" là tệp pdf, không phải bảng hay văn bản đề/, 'PDF làm bảng');
    const ok = await s.upload(day, 'ok.csv', Buffer.from('no,answer\n101,A\n', 'utf8'), 'text/csv');
    await bad({ files: [table(ok), table(wrong)] }, 400, /chỉ một bảng đề \(role "table"\)/, 'hai bảng');
    await bad({ parts: 'full', files: [table(ok)] }, 400, /đã có bảng đề: số câu, Part và đáp án theo bảng \(cột no, part, answer\); bỏ parts, cau/, 'kèm parts');
    await bad({ cau: '1-4', files: [table(ok)] }, 400, /đã có bảng đề: số câu, Part và đáp án theo bảng/, 'kèm cau');
    await bad({ files: [table('tai-lieu/bi-mat.csv')] }, 400, /không nằm trong content\/_inbox\//, 'ngoài hộp thư');
    await bad({ files: [{ path: `content/_inbox/${day}/.an.csv`, role: 'table' }] }, 400, /không có tệp|không phải tệp tài liệu/, 'tệp ẩn');
    // quá lớn: 413
    const huge = await s.upload(day, 'lon.csv', Buffer.alloc(9 * 1024 * 1024, 0x41), 'text/csv');
    await bad({ files: [table(huge)] }, 413, /"lon\.csv" lớn 9 MB, quá mức của một bảng đề \(tối đa 8 MB/, 'quá lớn');
    // cột audio trỏ ra ngoài hộp thư (vẫn trong dự án): từ chối; trỏ tệp trong hộp thư: dùng được
    fs.writeFileSync(path.join(s.root, 'tai-lieu', 'bi-mat.mp3'), silentWav(3));
    const outside = await s.upload(day, 'ngoai.csv', Buffer.from('no,part,audio\n7,2,../../../tai-lieu/bi-mat.mp3\n', 'utf8'), 'text/csv');
    await bad({ files: [table(outside)] }, 400, /nằm ngoài hộp thư content\/_inbox\/: chỉ nhận tệp đã gửi vào hộp thư/, 'cột audio ra ngoài hộp thư');
    // tệp ngoài hộp thư có hay không cũng cùng một câu trả lời: không để bảng dò xem tệp nào tồn tại trong dự án
    const ghost = await s.upload(day, 'ma.csv', Buffer.from('no,part,audio\n7,2,../../../tai-lieu/khong-co-tep-nay.mp3\n', 'utf8'), 'text/csv');
    await bad({ files: [table(ghost)] }, 400, /nằm ngoài hộp thư content\/_inbox\/: chỉ nhận tệp đã gửi vào hộp thư/, 'cột audio ra ngoài hộp thư, tệp không có thật');
    assert.equal(sessions(), 0, 'mọi lỗi: không tạo buổi');
    await s.upload(day, 'q7.mp3', silentWav(3.5), 'audio/mpeg');
    const inside = await s.upload(day, 'trong.csv', Buffer.from('no,part,audio,answer\n7,2,q7.mp3,B\n', 'utf8'), 'text/csv');
    const r = await s.write('/api/mock', { date: day, title: 'Cột audio', files: [table(inside)] });
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    const ex = readJSON(path.join(s.root, 'content', 'sessions', j.sessionId, 'session.json')).exercises[0];
    assert.deepEqual([ex.questions[0].audio, ex.questions[0].answer], [`tai-lieu/${j.sessionId}/q7.mp3`, 'B']);
    // tệp có cột audio mà còn gửi tệp nghe: không dùng cả hai
    const r2 = await s.write('/api/mock', { date: '2026-10-13', title: 'Hai nguồn nghe', files: [table(inside), { path: await s.upload('2026-10-13', 'nghe.mp3', silentWav(4), 'audio/mpeg'), role: 'audio' }] });
    assert.equal(r2.status, 400);
    assert.match((await r2.json()).error, /chọn một: tệp nghe theo cột audio của bảng, hoặc --audio/);
  } finally { await s.close(); }
});

test('Máy chủ: bảng mẫu docs/mau/de-thi.csv, de-thi.xlsx tải về được (trang Tạo đề thi thử, bước 2); không mở thêm tệp nào khác của docs/', { skip: skipSrv }, async () => {
  const s = await startMockServer();
  try {
    fs.mkdirSync(path.join(s.root, 'docs', 'mau'), { recursive: true });
    fs.mkdirSync(path.join(s.root, 'docs', 'agent'), { recursive: true });
    for (const f of ['de-thi.csv', 'de-thi.xlsx']) fs.copyFileSync(path.join(REAL_ROOT, 'docs', 'mau', f), path.join(s.root, 'docs', 'mau', f));
    fs.writeFileSync(path.join(s.root, 'docs', 'mau', 'rieng.csv'), 'no,answer\n');
    fs.writeFileSync(path.join(s.root, 'docs', 'agent', 'de-thi.md'), '# quy trình');
    fs.writeFileSync(path.join(s.root, 'docs', 'ke-hoach-v3.md'), '# kế hoạch');
    for (const f of ['de-thi.csv', 'de-thi.xlsx']) {
      const r = await s.req(`/docs/mau/${f}`);
      assert.equal(r.status, 200, f);
      assert.deepEqual(Buffer.from(await r.arrayBuffer()), fs.readFileSync(path.join(REAL_ROOT, 'docs', 'mau', f)), `${f}: đúng byte`);
    }
    for (const bad of ['/docs/mau/', '/docs/mau/rieng.csv', '/docs/mau/de-thi.md', '/docs/mau/..%2Fagent%2Fde-thi.md', '/docs/agent/de-thi.md', '/docs/ke-hoach-v3.md', '/docs/mau/de-thi.csv/..%2F..%2Fke-hoach-v3.md']) {
      const r = await s.req(bad);
      assert.ok([403, 404].includes(r.status), `${bad}: ${r.status}`);
    }
  } finally { await s.close(); }
});

test('Trang #/mock/new: tên cột nhận ra bảng đề khớp COLUMN_ALIASES của máy chủ; tệp .xlsx, .tsv, .gift là bảng; tệp chữ là bảng khi có cột no cùng cột khác, dòng ANSWER: (Aiken) hoặc { = ~ } (GIFT), còn lại là khoá đáp án', async () => {
  const P = await loadMockPage();
  const M = P.T.__mock;
  const { COLUMN_ALIASES } = await import('../lib/mock-parse.mjs');
  const server = new Set(Object.values(COLUMN_ALIASES).flat());
  const page = new Set([...M.TABLE_COLS.no, ...M.TABLE_COLS.other]);
  assert.deepEqual([...server].filter((x) => !page.has(x)), [], 'trang thiếu tên cột của máy chủ');
  assert.deepEqual([...page].filter((x) => !server.has(x)), [], 'trang có tên cột máy chủ không biết');
  assert.deepEqual(clone(M.TABLE_COLS.no), clone(COLUMN_ALIASES.no));
  assert.deepEqual(['a.mp3', 'b.PDF', 'c.png', 'd.xlsx', 'e.tsv', 'f.gift', 'g.csv', 'h.txt', 'i.md', 'j.docx', 'k'].map((n) => M.roleOf(n)), ['audio', 'pdf', 'image', 'table', 'table', 'table', 'text', 'text', 'text', '', '']);
  const is = (t) => M.looksLikeTable(t);
  assert.equal(is('no,part,answer,prompt\n101,5,C,"x"\n'), true);
  assert.equal(is('﻿Số câu;Đáp án;A;B\n1;A;x;y\n'), true, 'BOM, dấu ; và tên cột tiếng Việt');
  assert.equal(is('STT\tĐề\tA\tB\n1\tx\ty\tz\n'), true, 'tab');
  assert.equal(is('101. The report ...\nA. until\nB. by\nANSWER: B\n'), true, 'Aiken');
  assert.equal(is('::101:: The report is due ___ Friday. { ~until =by ~since }'), true, 'GIFT');
  assert.equal(is('no,answer\n'), true, 'bảng chỉ có số câu và đáp án cũng là bảng (nhập được)');
  assert.equal(is('1-6: CBADAC\n7 A\n101 C\n'), false, 'khoá đáp án dạng dải');
  assert.equal(is('101 A\n102 B\n'), false);
  assert.equal(is('Câu 5: c\nCâu 6: d\n'), false);
  assert.equal(is('101,A\n102,B\n'), false, 'CSV hai cột không có hàng tiêu đề: khoá');
  assert.equal(is('no\n1\n2\n'), false, 'chỉ cột no, không có cột khác');
  assert.equal(is(''), false);
});

test('Trang #/mock/new: thả bảng đề → gửi vào hộp thư (vai trò "table"), đọc thử ngay (dryRun) báo số câu hoặc từng lỗi dưới danh sách tệp; số câu theo bảng nên không gửi parts, cau; hai bảng bị báo; lệnh tương đương là mock import', async () => {
  const calls = [];
  const replies = [];
  const P = await loadMockPage({ fetchImpl: (url, opts) => { calls.push(JSON.parse(opts.body)); return Promise.resolve(replies.shift()); } });
  const M = P.T.__mock;
  const W = M.W();
  Object.assign(W, { title: 'Đề tự soạn', date: '2026-10-12', step: 2, scope: 'mini', cau: '1-4', docPhut: '12', key: '1 A\n' });
  const sends = [];
  P.T.upload.send = async (file, o) => { sends.push(file.name); o.onProgress(file.size); return { ok: true, file: `content/_inbox/${o.date}/${file.name}` }; };
  P.T.util.readFileAsText = async (f) => f.text;
  const file = (name, extra = {}) => ({ name, size: 1000, type: '', ...extra });
  const rows = [{ part: 1, name: 'P1', from: 1, to: 2, count: 2, answered: 2, nos: [1, 2] }, { part: 5, name: 'P5', from: 101, to: 103, count: 3, answered: 3, nos: [101, 102, 103] }];
  const okReply = (extra = {}) => jsonResp(200, { ok: true, dryRun: true, layout: 'none', scope: 'mix', count: 5, answered: 5, missing: [], missingText: '', warnings: ['câu 101 chưa có chữ, âm thanh hay ảnh và đề không có PDF: validate sẽ báo lỗi'], partRows: rows, answers: { 1: 'A' }, conflict: null, format: 'bang-tinh', sheet: 'Đề tháng 10', hasListening: true, hasReading: true, readingMinutes: 12, readingSource: 'doc-phut', ...extra });
  // bảng .xlsx: không đọc nội dung ở trang (nhị phân), gửi lên hộp thư rồi đọc thử
  replies.push(okReply());
  await M.addFiles([file('de-thi.xlsx')]);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(sends, ['de-thi.xlsx']);
  assert.deepEqual(clone(W.files.map((f) => [f.name, f.role, f.status, f.path])), [['de-thi.xlsx', 'table', 'xong', 'content/_inbox/2026-10-12/de-thi.xlsx']]);
  assert.equal(M.hasTable(), true);
  assert.equal(calls.length, 1, 'bảng gửi xong thì đọc thử ngay, không đợi tới bước 3');
  assert.deepEqual(calls[0], { date: '2026-10-12', title: 'Đề tự soạn', docPhut: 12, key: '1 A\n', dryRun: true, files: [{ path: 'content/_inbox/2026-10-12/de-thi.xlsx', role: 'table', name: 'de-thi.xlsx' }] }, 'không có parts, cau (dù bước 1 đã chọn Mini test, dải câu)');
  assert.equal(W.preview.data.format, 'bang-tinh');
  let box = pageText(String(M.tableBox()));
  assert.match(box, /^Bảng đề \(bảng theo mẫu cột, sheet “Đề tháng 10”\): đọc được 5 câu · Listening 2, Reading 3\. Đáp án 5\/5\. Xem lưới câu ở bước 3\./);
  assert.match(box, /câu 101 chưa có chữ, âm thanh hay ảnh/, 'cảnh báo của máy chủ hiện kèm');
  let jobs = pageText(String(M.jobsView()));
  assert.match(jobs, /Bảng đề · số câu, Part, đáp án, chữ đề lấy từ bảng · Đã gửi/);
  assert.match(jobs, /Bảng đề quyết định số câu, Part và đáp án: phần thi và dải câu ở bước 1 không dùng\./);
  assert.equal(M.shape(), null, 'số câu do bảng quyết định: trang không đoán');
  assert.deepEqual(clone(M.arrangement().problems), []);
  // bước 3, 4: dòng về bảng, lưới theo số câu của bảng, tóm tắt, lệnh tương đương
  W.step = 3;
  assert.match(pageText(String(M.previewBlock(true))), /Đáp án 5\/5 câu · đủ Bảng đề \(bảng theo mẫu cột, sheet “Đề tháng 10”\): đọc được 5 câu · Listening 2, Reading 3\./);
  assert.equal((String(M.previewBlock(true)).match(/<li class="mock-cell/g) || []).length, 5);
  W.step = 4;
  const out4 = pageText(P.render());
  assert.match(out4, /Bảng đề de-thi\.xlsx · Bảng đề \(bảng theo mẫu cột, sheet “Đề tháng 10”\): đọc được 5 câu/);
  assert.doesNotMatch(out4, /Phần thi Mini test/, 'bảng thay dòng Phần thi');
  assert.equal(M.cliText(), 'node tools/content.mjs mock import content/_inbox/2026-10-12/de-thi.xlsx --date 2026-10-12 --title "Đề tự soạn" --doc-phut 12 --key <tệp khoá .txt>');
  W.step = 1;
  assert.match(pageText(P.render()), /Bảng đề ở bước 2 quyết định số câu và Part: phần thi và dải câu ở đây không dùng\./);
  W.step = 2;
  // bảng có lỗi: máy chủ trả từng hàng; trang liệt kê từng dòng; không có gì ghi
  W.files = [];
  replies.push(jsonResp(400, { ok: false, error: 'bảng có 2 lỗi, không ghi gì:\n  hàng dữ liệu 2: số câu "x" không hợp lệ (cột no: số nguyên 1–200)\n  hàng dữ liệu 3 (câu 2): Part "9" phải là 1–7' }));
  await M.addFiles([file('sai.csv', { text: 'no,part,answer\n1,1,B\nx,1,C\n2,9,A\n' })]);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(W.files[0].role, 'table');
  assert.equal(calls.length, 2);
  box = String(M.tableBox());
  assert.match(box, /<li>hàng dữ liệu 2: số câu &quot;x&quot; không hợp lệ/);
  assert.equal((box.match(/<li>/g) || []).length, 2, 'từng hàng một dòng');
  assert.match(pageText(box), /^bảng có 2 lỗi, không ghi gì:/);
  // đang đọc thử: nói rõ
  W.preview = null;
  W.previewing = true;
  assert.match(pageText(String(M.tableBox())), /^Đang đọc bảng đề…/);
  W.previewing = false;
  // hai bảng: báo, không cho sang bước 3
  W.files.push(doneFile('khac.xlsx', 'table', 7));
  assert.match(M.arrangement().problems[0], /^Chỉ một bảng đề \(đang có 2\)\./);
  P.mount();
  assert.match(P.render(), /data-goto="3" disabled>/);
  assert.equal(M.hasTable(), true);
  // bỏ hết bảng: trở về đề theo phần thi (parts, cau gửi lại như thường)
  W.files = [];
  assert.equal(M.hasTable(), false);
  assert.equal(String(M.tableBox()), '');
  assert.deepEqual(clone(M.payload()), { date: '2026-10-12', title: 'Đề tự soạn', parts: 'mini', cau: '1-4', docPhut: 12, key: '1 A\n', files: [] });
  // tệp chữ: khoá đáp án vẫn là khoá (không gửi lên máy chủ); Aiken, GIFT là bảng; tệp lớn bị từ chối trước khi đọc
  P.toasts.length = 0;
  W.key = '';
  sends.length = 0;
  calls.length = 0;
  replies.push(okReply({ format: 'aiken' }), okReply({ format: 'gift' }));
  await M.addFiles([file('khoa.txt', { text: '1-6: CBADAC\n101 C\n' })]);
  assert.equal(W.key, '1-6: CBADAC\n101 C\n');
  assert.deepEqual(sends, []);
  await M.addFiles([file('aiken.txt', { text: '101. Đề\nA. a\nB. b\nC. c\nD. d\nANSWER: C\n' })]);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(sends, ['aiken.txt']);
  W.files = [];
  await M.addFiles([file('gift.txt', { text: '::101:: Đề { =a ~b ~c ~d }' })]);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([sends.at(-1), W.files[0].role], ['gift.txt', 'table']);
  W.files = [];
  P.toasts.length = 0;
  let read = false;
  P.T.util.readFileAsText = async () => { read = true; return ''; };
  await M.addFiles([file('khong-lo.csv', { size: 9 * 1024 * 1024 }), file('khong-lo.xlsx', { size: 9 * 1024 * 1024 })]);
  assert.equal(read, false, 'tệp chữ quá 8 MB không đọc vào bộ nhớ');
  assert.equal(W.files.length, 0);
  assert.match(P.toasts[0][0], /"khong-lo\.csv" lớn hơn 8 MB: khoá đáp án và bảng đề chỉ vài chục KB/);
  assert.match(P.toasts[1][0], /"khong-lo\.xlsx" lớn hơn 8 MB: bảng đề chỉ vài chục KB, có phải nhầm tệp không\?/);
});

test('Trang #/mock/new: bảng đề trong bước 2 hiện trợ giúp và liên kết bảng mẫu; trang offline nêu lệnh mock import', async () => {
  const P = await loadMockPage();
  const M = P.T.__mock;
  Object.assign(M.W(), { title: 'Đề', date: '2026-10-12', step: 2 });
  const out = P.render();
  assert.match(pageText(out), /bảng đề \(\.xlsx, \.csv\)/);
  assert.match(out, /accept="[^"]*\.xlsx[^"]*\.gift"/);
  assert.match(pageText(out), /Tự soạn đề bằng bảng tính \(bảng đề\)/);
  assert.match(out, /<a href="docs\/mau\/de-thi\.xlsx" download>de-thi\.xlsx<\/a> · <a href="docs\/mau\/de-thi\.csv" download>de-thi\.csv<\/a>/);
  assert.match(pageText(out), /Cột audio , image của bảng \(tệp riêng cho từng câu\) chỉ dùng được với dòng lệnh hoặc trợ lý/);
  assert.match(pageText(out), /Một bảng cho mỗi đề, tối đa 8 MB\./);
  const off = await loadMockPage({ mode: 'local' });
  assert.match(pageText(off.render()), /node tools\/content\.mjs mock import content\/_inbox\/2026-10-12\/de-thi\.xlsx --date 2026-10-12 --title "Đề tự soạn"/);
});

test('MCP nhip_create_mock: table = bảng đề trong hộp thư (mock import): xem trước, tạo kèm tệp nghe; bảng kèm parts, cau, images, bảng có hàng lỗi, bảng ngoài hộp thư bị từ chối, không ghi gì', { timeout: 120000 }, async () => {
  const p = tmpProject('nhip-mock-mcp-table-');
  const c = await mcpClient(p.root);
  try {
    const tool = (await c.req('tools/list')).result.tools.find((t) => t.name === 'nhip_create_mock');
    assert.equal(tool.inputSchema.properties.table.type, 'string');
    assert.match(tool.description, /table: bảng đề tự soạn.*mock import.*KHÔNG tự điền.*không dùng cùng parts, cau, images/);
    const inbox = path.join(p.root, 'content', '_inbox', '2026-10-12');
    fs.mkdirSync(inbox, { recursive: true });
    fs.copyFileSync(path.join(REAL_ROOT, 'docs', 'mau', 'de-thi.csv'), path.join(inbox, 'de-thi.csv'));
    fs.writeFileSync(path.join(inbox, 'nghe.mp3'), silentWav(300));
    const rel = (n) => `content/_inbox/2026-10-12/${n}`;
    const args = { date: '2026-10-12', title: 'Đề tự soạn', table: rel('de-thi.csv'), audio: [rel('nghe.mp3')] };
    let r = await c.call('nhip_create_mock', { ...args, dryRun: true });
    assert.ok(!r.isError, r.content[0].text);
    let s = r.structuredContent;
    assert.deepEqual([s.dryRun, s.format, s.count, s.answered], [true, 'bang-tinh', 11, 11]);
    assert.match(s.message, /\(bảng theo mẫu cột\); đáp án 11\/11/);
    assert.deepEqual(fs.readdirSync(path.join(p.root, 'content', 'sessions')), [], 'xem trước không ghi gì');
    r = await c.call('nhip_create_mock', args);
    assert.ok(!r.isError, r.content[0].text);
    s = r.structuredContent;
    assert.equal(s.created, true);
    const ex = readJSON(path.join(p.root, 'content', 'sessions', s.sessionId, 'session.json')).exercises[0];
    assert.deepEqual([ex.kind, ex.questions.length, ex.questions.every((q) => q.answerSource === 'tai-lieu')], ['mock', 11, true]);
    // bảng kèm tham số của mock new: từ chối trước khi chạy lệnh
    for (const bad of [{ parts: 'mini' }, { cau: '1-4' }, { images: [rel('nghe.mp3')] }]) {
      r = await c.call('nhip_create_mock', { date: '2026-10-13', title: 'Thử lỗi', table: rel('de-thi.csv'), ...bad });
      assert.ok(r.isError, JSON.stringify(bad));
      assert.match(r.content[0].text, /bỏ parts, cau, images/);
    }
    // bảng có hàng lỗi: báo người học, không tự sửa bảng
    fs.writeFileSync(path.join(inbox, 'loi.csv'), 'no,part,answer\n101,5,E\nabc,5,A\n');
    r = await c.call('nhip_create_mock', { date: '2026-10-13', title: 'Bảng lỗi', table: rel('loi.csv') });
    assert.ok(r.isError);
    assert.match(r.content[0].text, /KHÔNG tự sửa chữ đề hay đáp án trong bảng/);
    r = await c.call('nhip_create_mock', { date: '2026-10-13', title: 'Ngoài hộp thư', table: 'docs/mau/de-thi.csv' });
    assert.ok(r.isError);
    assert.match(r.content[0].text, /không nằm trong content\/_inbox\/ hoặc tai-lieu\//);
    assert.equal(fs.readdirSync(path.join(p.root, 'content', 'sessions')).length, 1, 'lỗi thì không tạo thêm buổi');
  } finally { await c.close(); p.rm(); }
});
