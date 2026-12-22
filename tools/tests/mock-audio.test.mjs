/**
 * Thêm tệp nghe cho đề đã dựng (`mock audio`) và mốc câu từ khoảng lặng (`mock cues`), docs/luu-tru/ke-hoach-v3.md §C2, §C3: hàm thuần của
 * tools/lib/mock-cues.mjs, audioMock, cuesMock (băng WAV sinh bằng mã: tiếng xen khoảng lặng), lệnh `mock audio`, `mock cues` trên bản
 * sao tạm của dự án, và trường `cuesSource` của schema, validator. Không cần ffmpeg: băng đều là WAV PCM (đọc thẳng).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as M from '../lib/mock.mjs';
import * as C from '../lib/mock-cues.mjs';
import { tmpDir, tmpProject, cliAt, outsideSpot, silentWav, speechWav, readJSON } from './mock-env.mjs';
import { loadDomain } from '../lib/domain-loader.mjs';
import { decodePcm } from '../lib/dictation.mjs';

const TA = loadDomain(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/toeic.js', 'js/domain/exam.js']);
const X = TA.exam;
const clone = (o) => JSON.parse(JSON.stringify(o));
/** Giải mã chỉ WAV (đọc thẳng): tệp khác báo không giải mã được như máy không có ffmpeg lẫn WinRT; test không gọi ffmpeg, PowerShell. */
const wavOnly = (file, o) => (fs.readFileSync(file).subarray(0, 4).toString('latin1') === 'RIFF'
  ? decodePcm(file, o) : { skip: `không giải mã được ${path.basename(file)}: không có ffmpeg; không phải Windows` });

function mkRoot() {
  const dir = tmpDir('nhip-mock-audio-');
  for (const d of ['content/sessions', 'content/_inbox', 'tai-lieu', 'src']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  return { dir, root: dir, src: path.join(dir, 'src'), rm: () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) };
}
/** Tệp nghe im lặng trong src/ (độ dài khác nhau thì nội dung khác nhau: attach, copyAsset gộp tệp giống hệt). */
function plainFiles(env, names, base = 3) {
  return names.map((n, k) => { const f = path.join(env.src, n); fs.writeFileSync(f, silentWav(base + k * 0.25)); return f; });
}
const sessionJson = (env, id) => readJSON(path.join(env.root, 'content', 'sessions', id, 'session.json'));
const examOf = (env, id) => sessionJson(env, id).exercises[0];
const listing = (env, id) => clone(examOf(env, id).exam.listening);
const baseName = (u) => path.posix.basename(u);
/** Đề nghe 100 câu (Part 1–4) chưa có tệp nghe. */
const listeningExam = (env, extra = {}) => M.createMock({ root: env.root, date: '2026-10-12', title: 'Đề nghe', parts: 'L', ...extra });

// ---------- hàm thuần: tools/lib/mock-cues.mjs ----------
const sil = (a, b) => ({ start: a, end: b, dur: Math.round((b - a) * 1000) / 1000, mid: (a + b) / 2 });

test('mock-cues: đoạn tiếng giữa các khoảng lặng (bỏ tiếng lách cách), khớp kiểu mỗi màn một đoạn hoặc mỗi câu một đoạn, bỏ đoạn hướng dẫn, lệch thì không có mốc', () => {
  const silences = [sil(0, 2), sil(5, 7), sil(10, 12), sil(15, 17), sil(20, 22)];
  const { segments, dropped } = C.speechSegments(silences, 22);
  assert.deepEqual([segments.map((s) => [s.start, s.end]), dropped], [[[2, 5], [7, 10], [12, 15], [17, 20]], 0]);
  // khoảng lặng đầu băng ngắn hơn ngưỡng không tính: đoạn tiếng đầu bắt đầu từ 0; khoảng lặng giữa ngắn hơn ngưỡng không tách
  assert.deepEqual(C.speechSegments([sil(0, 0.5), sil(3, 4), sil(8, 10)], 12).segments.map((s) => [s.start, s.end]), [[0, 8], [10, 12]]);
  assert.equal(C.speechSegments([sil(0, 0.5), sil(3, 4), sil(8, 10)], 12, { minSilence: 0.9 }).segments.length, 3);
  // tiếng lách cách ngắn hơn 0,3 s giữa hai khoảng lặng: bỏ và đếm
  const blip = C.speechSegments([sil(0, 2), sil(2.2, 5)], 8);
  assert.deepEqual([blip.segments.map((s) => [s.start, s.end]), blip.dropped], [[[5, 8]], 1]);
  // không có khoảng lặng nào: cả băng là một đoạn
  assert.deepEqual(C.speechSegments([], 7).segments, [{ start: 0, end: 7 }]);

  const part2 = [{ part: '2', units: [7, 8, 9, 10].map((no) => ({ no, count: 1 })) }];
  const m = C.matchSegments(segments, part2);
  assert.deepEqual([m.ok, m.pattern, m.cues.map((c) => [c.no, c.start, c.seg])], [true, 'unit', [[7, 2, 0], [8, 7, 1], [9, 12, 2], [10, 17, 3]]]);
  // Part 3: hai màn, mỗi màn ba câu: một đoạn mỗi màn, hoặc một đoạn mỗi câu (băng ETS), mốc là đoạn đầu của màn
  const part3 = [{ part: '3', units: [{ no: 32, count: 3 }, { no: 35, count: 3 }] }];
  assert.deepEqual(C.expectedCounts(part3), { unit: 2, question: 6 });
  const six = Array.from({ length: 6 }, (_, k) => ({ start: k * 10, end: k * 10 + 4 }));
  assert.deepEqual(C.matchSegments(six, part3).cues.map((c) => [c.no, c.start]), [[32, 0], [35, 30]]);
  assert.equal(C.matchSegments(six, part3).pattern, 'question');
  assert.equal(C.matchSegments(six.slice(0, 2), part3).pattern, 'unit');
  // skip: số đoạn hướng dẫn trước mỗi Part; nhiều Part trong một băng liền
  assert.deepEqual(C.expectedCounts([...part2, ...part3], { skip: 1 }), { unit: 8, question: 12 });
  const withIntro = C.matchSegments(six.slice(0, 5), part2, { skip: 1 });
  assert.deepEqual([withIntro.ok, withIntro.cues.map((c) => c.start)], [true, [10, 20, 30, 40]]);
  const both = C.matchSegments(Array.from({ length: 12 }, (_, k) => ({ start: k, end: k + 0.5 })), [...part2, ...part3], { skip: 1 });
  assert.deepEqual(both.cues.map((c) => [c.part, c.no, c.start]), [['2', 7, 1], ['2', 8, 2], ['2', 9, 3], ['2', 10, 4], ['3', 32, 6], ['3', 35, 9]]);
  // lệch: không có mốc nào, nói số tìm thấy và số cần có
  const bad = C.matchSegments(six.slice(0, 5), part2);
  assert.deepEqual([bad.ok, bad.found, bad.expected, 'cues' in bad], [false, 5, { unit: 4, question: 4 }, false]);
  assert.equal(C.matchSegments(six.slice(0, 4), part3).ok, false);
  // mốc ghi vào session.json: lùi 0,2 s, tròn 0,1 s, không âm, tăng dần
  assert.deepEqual(C.finalCues([{ no: 1, start: 0.1 }, { no: 2, start: 5.04 }, { no: 3, start: 5.1 }]), [{ no: 1, start: 0 }, { no: 2, start: 4.8 }, { no: 3, start: 4.9 }]);
});

test('mock-cues: gợi ý ngưỡng khoảng lặng và số đoạn hướng dẫn cho số đoạn tiếng khớp', () => {
  // 4 màn; có khoảng lặng ngắn (1,0 s) trong đoạn đầu và ở cuối băng, ba khoảng lặng dài (3 s) giữa các màn
  const silences = [sil(0, 0.5), sil(3, 4), sil(6, 9), sil(12, 15), sil(18, 21), sil(24, 25)];
  const parts = [{ part: '2', units: [7, 8, 9, 10].map((no) => ({ no, count: 1 })) }];
  assert.equal(C.speechSegments(silences, 25, { minSilence: 0.8 }).segments.length, 5, 'ngưỡng thấp: tách thừa một đoạn');
  const sug = C.suggestThresholds(silences, 25, parts, { skips: [0, 1] });
  assert.deepEqual(sug.map((s) => [s.skip, s.count, s.pattern]), [[0, 4, 'unit'], [1, 5, 'unit']]);
  assert.deepEqual([sug[0].from, sug[0].to, sug[0].value], [1, 3, 2], 'skip 0: ngưỡng trong (1,0; 3,0] cho đúng 4 đoạn');
  assert.ok(sug[1].value > sug[1].from && sug[1].value <= sug[1].to);
  // dùng ngưỡng gợi ý thì khớp
  assert.equal(C.matchSegments(C.speechSegments(silences, 25, { minSilence: sug[0].value }).segments, parts).ok, true);
  assert.equal(C.matchSegments(C.speechSegments(silences, 25, { minSilence: sug[1].value }).segments, parts, { skip: 1 }).ok, true);
  // không ngưỡng nào khớp
  assert.deepEqual(C.suggestThresholds([sil(3, 5)], 10, [{ part: '2', units: Array.from({ length: 9 }, (_, k) => ({ no: 7 + k, count: 1 })) }]), []);
  assert.deepEqual(C.suggestThresholds([], 10, parts), []);
});

// ---------- mock audio ----------
test('mock audio: thêm băng theo Part dần dần (một tệp part3.mp3 theo tên khi bài đã có băng); cùng kết quả với mock new --audio; tệp chép như attach; dryRun không ghi, không chép', () => {
  const env = mkRoot();
  try {
    const names = ['part1.mp3', 'Part_2.mp3', 'p3.mp3', 'LC-Part-4.mp3'];
    const files = plainFiles(env, names);
    const r = listeningExam(env);
    assert.ok(!('listening' in examOf(env, r.sessionId).exam), 'dựng không kèm tệp nghe: chưa có exam.listening');
    const folder = path.join(env.root, 'tai-lieu', r.sessionId);
    const call = (more) => M.audioMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, ...more });
    const before = fs.readFileSync(path.join(env.root, 'content', 'sessions', r.sessionId, 'session.json'), 'utf8');
    const dry = call({ audio: files.slice(0, 2), dryRun: true });
    assert.deepEqual([dry.dryRun, dry.layout, dry.files.map((f) => f.copied), dry.changes.map((c) => c.ref)], [true, 'tapes', [null, null], ['Part 1', 'Part 2']]);
    assert.equal(fs.readFileSync(path.join(env.root, 'content', 'sessions', r.sessionId, 'session.json'), 'utf8'), before, 'dryRun không ghi');
    assert.ok(!fs.existsSync(folder), 'dryRun không chép tệp');
    // hai băng đầu, rồi từng tệp một theo tên
    let res = call({ audio: files.slice(0, 2) });
    assert.deepEqual([res.layout, res.files.map((f) => f.copied), res.changes.map((c) => c.replaced)], ['tapes', [true, true], [false, false]]);
    assert.deepEqual(listing(env, r.sessionId), { tapes: [{ part: '1', audio: `tai-lieu/${r.sessionId}/part1.mp3` }, { part: '2', audio: `tai-lieu/${r.sessionId}/part-2.mp3` }] });
    assert.ok(res.warnings.some((w) => /chưa có băng cho Part 3, 4/.test(w)));
    res = call({ audio: [files[2]] });
    assert.equal(res.layout, 'tapes', 'một tệp có tên p3: băng Part 3, không phải cả phần nghe');
    res = call({ audio: [files[3]] });
    assert.deepEqual(res.warnings, [], 'đủ bốn băng: không còn gì để nhắc');
    // cùng cấu trúc với mock new --audio bốn tệp
    const r2 = M.createMock({ root: env.root, date: '2026-10-13', title: 'Đề nghe', parts: 'L', audio: files });
    const norm = (id, l) => JSON.parse(JSON.stringify(l).split(id).join('<id>'));
    assert.deepEqual(norm(r.sessionId, listing(env, r.sessionId)), norm(r2.sessionId, listing(env, r2.sessionId)));
    assert.deepEqual(fs.readdirSync(folder).sort(), ['lc-part-4.mp3', 'p3.mp3', 'part-2.mp3', 'part1.mp3'], 'tên ASCII như attach');
    assert.ok(!sessionJson(env, r.sessionId).resources.length, 'tệp nghe không vào resources (như mock new)');
    // phòng thi đọc đúng lịch: bốn băng theo thứ tự Part
    const plan = X.listeningPlan(clone(examOf(env, r.sessionId)));
    assert.deepEqual(clone(plan.entries.map((e) => [e.kind, e.part, baseName(e.src)])), [['tape', '1', 'part1.mp3'], ['tape', '2', 'part-2.mp3'], ['tape', '3', 'p3.mp3'], ['tape', '4', 'lc-part-4.mp3']]);
    // tệp giống hệt đã ở tai-lieu/<id>/: không chép lại (như attach)
    const again = call({ audio: [path.join(folder, 'part1.mp3')], overwrite: true });
    assert.deepEqual(again.files.map((f) => f.copied), [false]);
    // tệp theo câu, đoạn, hướng dẫn: cùng kết quả với mock new --audio (câu có audio, đoạn p3-32-34 và directions-1, passage của câu)
    const cf = plainFiles(env, ['directions1.mp3', 'q1.mp3', '07.mp3', 'p3-32-34.mp3', '71-73.mp3'], 5);
    const c1 = M.createMock({ root: env.root, date: '2026-10-14', title: 'Theo câu new', parts: 'L', audio: cf });
    const c2 = listeningExam(env, { date: '2026-10-15', title: 'Theo câu audio' });
    const res2 = M.audioMock({ root: env.root, sessionId: c2.sessionId, exerciseId: c2.exerciseId, audio: cf });
    assert.deepEqual([res2.layout, res2.changes.map((c) => c.kind)], ['clips', ['directions', 'question', 'question', 'passage', 'passage']]);
    const part = (id) => { const e = examOf(env, id); return norm(id, { exam: e.exam, passages: e.passages, questions: e.questions }); };
    assert.deepEqual(part(c2.sessionId), part(c1.sessionId));
    assert.equal(X.listeningPlan(clone(examOf(env, c2.sessionId))).kind, 'clips');
  } finally { env.rm(); }
});

test('mock audio: từ chối khi Part, câu, đoạn đã có tệp (liệt kê hết, không chép gì); --overwrite thay và bỏ mốc cues của băng cũ; kiểu phát khác cũng cần --overwrite', () => {
  const env = mkRoot();
  try {
    const f = plainFiles(env, ['part1.mp3', 'part2.mp3', 'part2-moi.mp3', 'q7.mp3', 'p3-32-34.mp3', 'toan-bo.mp3', 'part4.mp3', 'q8.mp3', 'directions1.mp3'], 3);
    const at = (n) => f[['part1.mp3', 'part2.mp3', 'part2-moi.mp3', 'q7.mp3', 'p3-32-34.mp3', 'toan-bo.mp3', 'part4.mp3', 'q8.mp3', 'directions1.mp3'].indexOf(n)];
    const r = listeningExam(env);
    const jf = path.join(env.root, 'content', 'sessions', r.sessionId, 'session.json');
    const folder = path.join(env.root, 'tai-lieu', r.sessionId);
    const call = (names, more = {}) => M.audioMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, audio: names.map(at), ...more });
    call(['part1.mp3', 'part2.mp3']);
    // thêm mốc tay cho hai băng, để kiểm tra mốc bị bỏ khi thay băng
    const j = readJSON(jf);
    j.exercises[0].exam.listening.tapes[0].cues = [{ no: 1, start: 1 }, { no: 2, start: 9 }];
    j.exercises[0].exam.listening.tapes[1].cues = [{ no: 7, start: 3 }];
    j.exercises[0].exam.listening.tapes[1].cuesSource = 'silence';
    fs.writeFileSync(jf, JSON.stringify(j, null, 2));
    const snapshot = () => [fs.readFileSync(jf, 'utf8'), fs.readdirSync(folder).sort().join()];
    const frozen = snapshot();
    const refuse = (names, re, more = {}) => {
      assert.throws(() => call(names, more), (e) => e instanceof M.MockError && re.test(e.message) && /--overwrite/.test(e.message) && e.code === 'EXISTS', `${names}`);
      assert.deepEqual(snapshot(), frozen, 'từ chối thì không ghi, không chép');
    };
    refuse(['part2-moi.mp3'], /Part 2 đã có băng \("tai-lieu\/[^"]+part2\.mp3"\)/);   // một tệp tên part2-moi: băng Part 2
    refuse(['part1.mp3', 'part2-moi.mp3'], /Part 1 đã có băng[\s\S]*Part 2 đã có băng/);
    refuse(['q7.mp3'], /bài đang dùng băng theo Part: tệp theo câu, đoạn sẽ không được phát/);
    assert.throws(() => call(['toan-bo.mp3']), /không nhận dạng được tên tệp nghe "toan-bo\.mp3"; bài đang dùng băng theo Part[\s\S]*Muốn thay toàn bộ bằng một tệp nghe liền mạch .*: thêm --overwrite/);
    assert.deepEqual(snapshot(), frozen, 'tên lạ: không ghi, không chép');
    // thay băng Part 2 (--overwrite): mốc cues và cuesSource của băng đó bỏ, băng Part 1 giữ nguyên mốc
    const res = call(['part2-moi.mp3'], { overwrite: true });
    assert.deepEqual(res.changes.map((c) => [c.ref, c.replaced]), [['Part 2', true]]);
    assert.ok(res.warnings.some((w) => /mốc câu \(cues\) của băng cũ đã bỏ cùng băng/.test(w)));
    const after = listing(env, r.sessionId);
    assert.deepEqual(after.tapes.map((t) => [t.part, baseName(t.audio), t.cues ? t.cues.length : 0, t.cuesSource ?? null]), [['1', 'part1.mp3', 2, null], ['2', 'part2-moi.mp3', 0, null]]);
    // tên tuỳ ý + --overwrite: thay cả băng theo Part bằng một tệp nghe liền mạch (cues của băng cũ không còn)
    const whole = call(['toan-bo.mp3'], { overwrite: true });
    assert.deepEqual([whole.layout, whole.changes[0].replaced], ['single', true]);
    assert.deepEqual(listing(env, r.sessionId), { audio: `tai-lieu/${r.sessionId}/toan-bo.mp3` });
    assert.ok(whole.warnings.some((w) => /băng theo Part cũ đã bỏ khỏi bài/.test(w)));
    // đã có một tệp liền: băng theo Part và tệp một tệp khác đều xung đột
    assert.throws(() => call(['part4.mp3', 'part1.mp3']), /đã có một tệp nghe liền mạch \("tai-lieu\/[^"]+toan-bo\.mp3"\), không trộn với băng theo Part/);
    assert.throws(() => call(['part4.mp3']), /bài đã có một tệp nghe liền mạch \("tai-lieu\/[^"]+toan-bo\.mp3"\)[\s\S]*--overwrite/, 'một tệp khác khi đã có tệp liền: thay thì cần --overwrite');
    // tệp liền thay tệp liền: bỏ cues của tệp cũ
    const j2 = readJSON(jf);
    j2.exercises[0].exam.listening.cues = [{ no: 1, start: 0 }];
    j2.exercises[0].exam.listening.cuesSource = 'silence';
    fs.writeFileSync(jf, JSON.stringify(j2, null, 2));
    const repl = M.audioMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, audio: [at('part4.mp3'), at('part1.mp3')], overwrite: true });
    assert.equal(repl.layout, 'tapes');
    assert.ok(repl.warnings.some((w) => /mốc câu \(cues\) của băng cũ đã bỏ cùng băng/.test(w)), 'tệp liền cũ có cues: nhắc mốc đã bỏ');
    assert.ok(repl.warnings.some((w) => /một tệp nghe liền mạch cũ đã bỏ khỏi bài/.test(w)));
    assert.deepEqual(listing(env, r.sessionId).tapes.map((t) => t.part), ['1', '4'], 'tệp liền cũ bỏ, băng mới thay');
    assert.ok(!('cues' in listing(env, r.sessionId)) && !('audio' in listing(env, r.sessionId)));
    // tệp theo câu, đoạn: thêm dần, xung đột theo từng câu, đoạn
    const e2 = M.createMock({ root: env.root, date: '2026-10-14', title: 'Theo câu', parts: 'L' });
    const call2 = (names, more = {}) => M.audioMock({ root: env.root, sessionId: e2.sessionId, exerciseId: e2.exerciseId, audio: names.map(at), ...more });
    call2(['q7.mp3', 'p3-32-34.mp3']);
    call2(['q8.mp3']);                         // một tệp tên q8: câu 8 (bài đã có tệp theo câu)
    call2(['directions1.mp3']);
    const ex2 = examOf(env, e2.sessionId);
    const q = (no) => ex2.questions.find((x) => x.no === no);
    assert.deepEqual([baseName(q(7).audio), baseName(q(8).audio), q(32).passage, q(34).passage, q(35).passage], ['q7.mp3', 'q8.mp3', 'p3-32-34', 'p3-32-34', undefined]);
    assert.deepEqual(clone(ex2.passages.map((p) => [p.id, baseName(p.audio)])), [['p3-32-34', 'p3-32-34.mp3'], ['directions-1', 'directions1.mp3']]);
    assert.ok(!('listening' in ex2.exam));
    assert.throws(() => call2(['q7.mp3', 'q8.mp3']), /câu 7 đã có tệp nghe[\s\S]*câu 8 đã có tệp nghe/);
    assert.throws(() => call2(['p3-32-34.mp3', 'directions1.mp3']), /đoạn p3-32-34 đã có tệp nghe[\s\S]*hướng dẫn Part 1 đã có tệp nghe/);
    assert.throws(() => call2(['part1.mp3', 'part2.mp3']), /bài đang dùng tệp theo câu, đoạn, không trộn với băng theo Part/);
    // thay một tệp theo câu; rồi băng theo Part thay tệp theo câu (tệp theo câu giữ lại, có nhắc)
    call2(['q7.mp3'], { overwrite: true });
    const swap = call2(['part1.mp3', 'part2.mp3'], { overwrite: true });
    assert.ok(swap.warnings.some((w) => /bài còn tệp nghe theo câu, đoạn .*không phát khi đã có băng/.test(w)));
    assert.deepEqual(listing(env, e2.sessionId).tapes.map((t) => t.part), ['1', '2']);
    assert.ok(examOf(env, e2.sessionId).questions.find((x) => x.no === 7).audio, 'tệp theo câu vẫn ở đó (không phát khi còn băng)');
    // cuối cùng: tệp theo câu thay băng theo Part thì bỏ exam.listening, có nhắc
    const back = call2(['q8.mp3'], { overwrite: true });
    assert.ok(back.warnings.some((w) => /băng theo Part cũ đã bỏ khỏi bài/.test(w)));
    assert.ok(!('listening' in examOf(env, e2.sessionId).exam));
  } finally { env.rm(); }
});

test('mock audio: một tệp duy nhất là cả phần nghe khi bài chưa có âm thanh (có nhắc nếu tên giống băng Part); câu, đoạn, Part không có trong bài, bài không có câu nghe, tệp ngoài dự án, đuôi lạ', () => {
  const env = mkRoot();
  try {
    const f = plainFiles(env, ['part3.mp3', 'q150.mp3', 'q7.mp3', 'nghe.mp3', 'q8.txt']);
    fs.writeFileSync(f[4], 'không phải âm thanh');
    const r = listeningExam(env);
    const call = (audio, more = {}) => M.audioMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, audio, ...more });
    const one = call([f[0]]);
    assert.equal(one.layout, 'single', 'như mock new: một tệp duy nhất là cả phần nghe, kể cả khi tên là part3');
    assert.ok(one.warnings.some((w) => /tệp duy nhất "part3\.mp3" có tên của băng Part 3 nhưng được coi là cả phần nghe/.test(w)));
    assert.deepEqual(listing(env, r.sessionId), { audio: `tai-lieu/${r.sessionId}/part3.mp3` });
    assert.throws(() => call([f[3]]), /đã có một tệp nghe liền mạch/);
    // câu 150 (tệp nghe chỉ nhận câu 1–100), tên lạ, đuôi lạ; câu có tên đúng nhưng bài không có (bài thiếu câu 8)
    const e2 = listeningExam(env, { date: '2026-10-13', title: 'Đề nghe hai' });
    const call2 = (audio, more = {}) => M.audioMock({ root: env.root, sessionId: e2.sessionId, exerciseId: e2.exerciseId, audio, ...more });
    assert.throws(() => call2([f[2], f[1]]), /không nhận dạng được tên tệp nghe: "q150\.mp3"/);
    assert.throws(() => call2([f[3], f[2]]), /không nhận dạng được tên tệp nghe: "nghe\.mp3"/, 'tên lạ: dừng, liệt kê các mẫu');
    assert.throws(() => call2([f[3], f[4]]), /đuôi \.txt/);
    const jf2 = path.join(env.root, 'content', 'sessions', e2.sessionId, 'session.json');
    const j2 = readJSON(jf2);
    j2.exercises[0].questions = j2.exercises[0].questions.filter((q) => q.no !== 8);
    fs.writeFileSync(jf2, JSON.stringify(j2, null, 2));
    fs.writeFileSync(path.join(env.src, 'q8.mp3'), silentWav(9));
    assert.throws(() => call2([f[2], path.join(env.src, 'q8.mp3')]), /tệp "q8\.mp3" là của câu 8 mà bài không có câu 8/);
    assert.deepEqual(fs.readdirSync(path.join(env.root, 'tai-lieu')).filter((d) => d === e2.sessionId), [], 'lỗi thì không chép gì');
    // bài chỉ phần đọc: không có câu nghe
    const rr = M.createMock({ root: env.root, date: '2026-10-14', title: 'Chỉ đọc', parts: 'R' });
    assert.throws(() => M.audioMock({ root: env.root, sessionId: rr.sessionId, exerciseId: rr.exerciseId, audio: [f[3]] }), /không có câu nghe \(Part 1–4\)/);
    // thiếu tệp, thiếu đối số, buổi, bài
    assert.throws(() => call2([path.join(env.src, 'khong-co.mp3')]), /không có tệp/);
    assert.throws(() => call2([]), /cần ít nhất một tệp nghe/);
    assert.throws(() => M.audioMock({ root: env.root, sessionId: '2026-01-01-khong-co', exerciseId: 'x', audio: [f[3]] }), /không có buổi "2026-01-01-khong-co"/);
    assert.throws(() => M.audioMock({ root: env.root, sessionId: r.sessionId, exerciseId: 'khong-co', audio: [f[3]] }), /không có bài "khong-co"; các bài: /);
  } finally { env.rm(); }
});

// ---------- mock cues ----------
/** Bốn băng nghe giả đúng số câu của đề 100 câu: Part 1 (6 câu), 2 (25), 3 (13 màn × 3 đoạn tiếng), 4 (10 màn × 3). Mốc 0,1 s cho dễ so. */
function fourTapes(env, { intro2 = 0, gap = 1.2 } = {}) {
  const make = (name, speech, opts = {}) => { const t = speechWav(speech, { gap, ...opts }); fs.writeFileSync(path.join(env.src, name), t.wav); return t; };
  const eight = (n, a, b) => Array.from({ length: n }, (_, u) => [a, b, b]).flat();
  return {
    t1: make('part1.mp3', Array(6).fill(0.6)),
    t2: make('part2.mp3', [...(intro2 ? [intro2] : []), ...Array(25).fill(0.5)]),
    t3: make('part3.mp3', eight(13, 2, 0.5)),     // đoạn hội thoại + câu 1, câu 2, câu 3 (kiểu băng ETS)
    t4: make('part4.mp3', eight(10, 2.5, 0.5)),
  };
}
const cuesOf = (env, id) => examOf(env, id).exam.listening;
const r1 = (x) => Math.round(x * 10) / 10;
/** Mốc ghi vào session.json từ lúc bắt đầu nói: lùi 0,2 s, tròn 0,1 s, không âm. */
const cueAt = (s) => Math.max(0, r1(s - 0.2));

test('mock cues: băng theo Part → cues đúng cấu trúc phòng thi đọc (câu đầu mỗi màn), cuesSource "silence"; Part 3–4 kiểu mỗi câu một đoạn; lệch thì không ghi, có cờ và gợi ý; --skip-intro; đã có cues thì giữ', () => {
  const env = mkRoot();
  try {
    const T = fourTapes(env, { intro2: 3 });
    const r = listeningExam(env, { audio: ['part1.mp3', 'part2.mp3', 'part3.mp3', 'part4.mp3'].map((n) => path.join(env.src, n)) });
    const jf = path.join(env.root, 'content', 'sessions', r.sessionId, 'session.json');
    const call = (more = {}) => M.cuesMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, minSilence: 1, ...more });
    const frozen = fs.readFileSync(jf, 'utf8');
    // xem trước: không ghi
    const dry = call({ dryRun: true });
    assert.deepEqual(dry.targets.map((t) => [t.part, t.status]), [['Part 1', 'ok'], ['Part 2', 'mismatch'], ['Part 3', 'ok'], ['Part 4', 'ok']]);
    assert.deepEqual([dry.written, dry.layout, dry.minSilence, dry.skipIntro], [[], 'tapes', 1, 0]);
    assert.equal(fs.readFileSync(jf, 'utf8'), frozen, 'dryRun không ghi');
    // thật: Part 1, 3, 4 khớp; Part 2 lệch (băng mở đầu bằng 3 s hướng dẫn: 26 đoạn cho 25 câu)
    const res = call();
    assert.deepEqual(res.written, ['1', '3', '4']);
    const m2 = res.targets[1];
    assert.equal(m2.status, 'mismatch');
    assert.match(m2.message, /tìm thấy 26 đoạn tiếng \(khoảng lặng ≥ 1 s\), cần 25; đề có 25 màn, 25 câu: lệch, không ghi mốc/);
    assert.ok(m2.hints.some((h) => /--skip-intro 1: 26 đoạn khớp/.test(h)), m2.hints.join(' | '));
    assert.ok(m2.hints.some((h) => /đoạn tiếng đầu dài 3 s, dài hơn hẳn các đoạn sau .*--skip-intro 1/.test(h)));
    const L = cuesOf(env, r.sessionId);
    assert.deepEqual(L.tapes.map((t) => [t.part, !!t.cues, t.cuesSource ?? null]), [['1', true, 'silence'], ['2', false, null], ['3', true, 'silence'], ['4', true, 'silence']], 'băng lệch: không ghi gì');
    // Part 1: mỗi câu một mốc, lùi 0,2 s so với lúc bắt đầu nói
    assert.deepEqual(L.tapes[0].cues, T.t1.starts.map((s, k) => ({ no: k + 1, start: cueAt(s) })));
    // Part 3 (ETS: mỗi câu một đoạn tiếng): 13 mốc, câu đầu của màn (32, 35, …); mốc là đoạn đầu của màn
    assert.deepEqual(L.tapes[2].cues.map((c) => c.no), Array.from({ length: 13 }, (_, k) => 32 + 3 * k));
    assert.deepEqual(L.tapes[2].cues.map((c) => c.start), Array.from({ length: 13 }, (_, k) => cueAt(T.t3.starts[3 * k])));
    assert.deepEqual(L.tapes[3].cues.map((c) => c.no), Array.from({ length: 10 }, (_, k) => 71 + 3 * k));
    assert.equal(res.targets[2].pattern, 'question');
    // --skip-intro 1 cho Part 2: bỏ đoạn hướng dẫn đầu; băng đã có cues thì không đụng
    const two = call({ tape: '2', skipIntro: 1 });
    assert.deepEqual([two.written, two.targets[0].status], [['2'], 'ok']);
    assert.deepEqual(cuesOf(env, r.sessionId).tapes[1].cues, Array.from({ length: 25 }, (_, k) => ({ no: 7 + k, start: cueAt(T.t2.starts[k + 1]) })));
    assert.ok(two.targets[0].warnings.some((w) => /bỏ 1 đoạn tiếng đầu mỗi Part làm hướng dẫn/.test(w)));
    const keep = call();
    assert.deepEqual(keep.targets.map((t) => t.status), ['exists', 'exists', 'exists', 'exists']);
    assert.match(keep.targets[0].message, /đã có 6 mốc \(cues, nguồn silence\); giữ nguyên, thay bằng --overwrite/);
    assert.deepEqual(keep.written, []);
    // --overwrite tính lại; cuesSource vẫn "silence"
    const over = call({ tape: '1', overwrite: true, minSilence: 0.8 });
    assert.deepEqual([over.written, over.targets[0].status], [['1'], 'ok']);
    // phòng thi: mọi băng đều có mốc thì tự chuyển màn theo băng; mốc đúng số câu của từng Part
    const ex = examOf(env, r.sessionId);
    const plan = X.listeningPlan(clone(ex));
    assert.equal(plan.kind, 'tapes');
    assert.equal(X.audioDriven(plan), true);
    assert.deepEqual(clone(plan.entries.map((e) => [e.part, e.cues.length])), [['1', 6], ['2', 25], ['3', 13], ['4', 10]]);
    const items = X.items(clone(ex));
    assert.equal(items[plan.entries[2].cues[1].idx].no, 35, 'mốc của màn 35–37 trỏ đúng câu');
    assert.equal(X.cueIndexAt(plan, ex.exam.listening.tapes[2].cues[1].start + 0.1, 2), 1, 'tới mốc thứ hai của băng Part 3 thì hiện màn 35–37');
    assert.ok(ex.exam.listening.tapes.every((t) => t.cuesSource === 'silence'));
  } finally { env.rm(); }
});

test('mock cues: băng Part 3–4 mỗi đoạn một đoạn tiếng (kiểu "unit"); lệch số đoạn với mọi ngưỡng thì gợi ý nhập tay; không giải mã được, băng im lặng, thiếu tệp báo rõ; --tape sai; tuỳ chọn không hợp lệ', () => {
  const env = mkRoot();
  try {
    // Part 3 chỉ một đoạn tiếng mỗi màn (13), Part 4 có 31 đoạn (lệch cả hai kiểu 10 và 30)
    const t3 = speechWav(Array(13).fill(1), { gap: 1.2 });
    fs.writeFileSync(path.join(env.src, 'part3.mp3'), t3.wav);
    fs.writeFileSync(path.join(env.src, 'part4.mp3'), speechWav(Array(31).fill(0.5), { gap: 1.2 }).wav);
    fs.writeFileSync(path.join(env.src, 'part1.mp3'), silentWav(8));
    fs.writeFileSync(path.join(env.src, 'part2.mp3'), 'đây không phải âm thanh');
    const r = listeningExam(env, { audio: ['part1.mp3', 'part2.mp3', 'part3.mp3', 'part4.mp3'].map((n) => path.join(env.src, n)) });
    const call = (more = {}) => M.cuesMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, minSilence: 1, decode: wavOnly, ...more });
    const res = call();
    assert.deepEqual(res.targets.map((t) => [t.part, t.status]), [['Part 1', 'error'], ['Part 2', 'error'], ['Part 3', 'ok'], ['Part 4', 'mismatch']]);
    assert.match(res.targets[0].message, /băng gần như im lặng/);
    assert.match(res.targets[1].message, /không giải mã được/);
    assert.equal(res.targets[2].pattern, 'unit');
    assert.deepEqual(cuesOf(env, r.sessionId).tapes[2].cues.map((c) => c.no), Array.from({ length: 13 }, (_, k) => 32 + 3 * k));
    assert.match(res.targets[3].message, /tìm thấy 31 đoạn tiếng .*cần 10 \(mỗi màn một đoạn\) hoặc 30 \(mỗi câu một đoạn\)/);
    assert.ok(res.targets[3].hints.some((h) => /không có ngưỡng nào cho số đoạn khớp|thử --min-silence/.test(h)));
    assert.deepEqual(res.written, ['3']);
    // decode giả: không giải mã được thì báo lý do của hàm giải mã
    const bad = call({ tape: '4', decode: () => ({ skip: 'không giải mã được part4.mp3: không có ffmpeg' }) });
    assert.deepEqual([bad.targets[0].status, bad.targets[0].message, bad.written], ['error', 'không giải mã được part4.mp3: không có ffmpeg', []]);
    // tệp bị xoá
    fs.rmSync(path.join(env.root, 'tai-lieu', r.sessionId, 'part4.mp3'));
    assert.match(call({ tape: '4' }).targets[0].message, /không có tệp tai-lieu\/.*part4\.mp3/);
    // --tape: Part khác, Part không có băng, dùng với băng liền
    assert.throws(() => call({ tape: '7' }), /--tape phải là Part 1–4/);
    assert.deepEqual(call({ tape: 'Part 3', overwrite: true }).targets.map((t) => t.part), ['Part 3']);
    const e2 = listeningExam(env, { date: '2026-10-13', title: 'Một tệp', audio: [path.join(env.src, 'part3.mp3')] });
    assert.throws(() => M.cuesMock({ root: env.root, sessionId: e2.sessionId, exerciseId: e2.exerciseId, tape: '3' }), /--tape chỉ dùng với băng theo Part/);
    // tuỳ chọn, bài chưa có tệp nghe
    assert.throws(() => call({ minSilence: 0.1 }), /--min-silence phải từ 0,3 đến 30 giây/);
    assert.throws(() => call({ skipIntro: 1.5 }), /--skip-intro phải là số nguyên 0–5/);
    const e3 = listeningExam(env, { date: '2026-10-14', title: 'Chưa có băng' });
    assert.throws(() => M.cuesMock({ root: env.root, sessionId: e3.sessionId, exerciseId: e3.exerciseId }), /chưa có tệp nghe liền mạch .*mock audio 2026-10-14/);
    const e4 = M.createMock({ root: env.root, date: '2026-10-15', title: 'Đọc', parts: 'R' });
    assert.throws(() => M.cuesMock({ root: env.root, sessionId: e4.sessionId, exerciseId: e4.exerciseId }), /chưa có tệp nghe/);
    const tapesOnly = listeningExam(env, { date: '2026-10-16', title: 'Hai băng', audio: ['part1.mp3', 'part4.mp3'].map((n) => path.join(env.src, n)) });
    assert.throws(() => M.cuesMock({ root: env.root, sessionId: tapesOnly.sessionId, exerciseId: tapesOnly.exerciseId, tape: '2' }), /bài không có băng Part 2 \(các băng: Part 1, Part 4\)/);
  } finally { env.rm(); }
});

test('mock cues: đoạn tiếng dài hoặc ngắn khác hẳn các đoạn cùng Part (kiểu mỗi màn một đoạn) được nhắc nghe thử; mốc vẫn ghi', () => {
  const env = mkRoot();
  try {
    fs.writeFileSync(path.join(env.src, 'part1.mp3'), speechWav(Array(6).fill(0.6), { gap: 1.2 }).wav);
    fs.writeFileSync(path.join(env.src, 'part2.mp3'), speechWav([...Array(24).fill(0.5), 6], { gap: 1.2 }).wav);
    const r = listeningExam(env, { audio: ['part1.mp3', 'part2.mp3'].map((n) => path.join(env.src, n)) });
    const res = M.cuesMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, tape: '2', minSilence: 1 });
    assert.deepEqual([res.targets[0].status, res.written], ['ok', ['2']]);
    const odd = res.targets[0].warnings.filter((w) => /dài hoặc ngắn khác hẳn các đoạn khác cùng Part/.test(w));
    assert.equal(odd.length, 1);
    assert.match(odd[0], /^đoạn tiếng của câu 31 \(6 s\) dài hoặc ngắn khác hẳn/);
    assert.equal(cuesOf(env, r.sessionId).tapes[1].cues.length, 25);
    // băng đều đặn thì không nhắc
    const even = M.cuesMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, tape: '1', minSilence: 1 });
    assert.ok(!even.targets[0].warnings.some((w) => /khác hẳn/.test(w)));
  } finally { env.rm(); }
});

test('mock cues: một tệp nghe liền mạch cho cả phần nghe (Part 1–4 trong một băng): mốc xuyên các Part, --skip-intro là đoạn hướng dẫn trước mỗi Part, cues ở exam.listening.cues', () => {
  const env = mkRoot();
  try {
    // Mỗi Part: một đoạn hướng dẫn rồi các đoạn tiếng (Part 1–2 mỗi câu một đoạn, Part 3–4 mỗi câu một đoạn: 39 và 30)
    const counts = [6, 25, 39, 30];
    const speech = [];
    const unitStart = []; // chỉ số đoạn tiếng của câu đầu mỗi màn
    counts.forEach((n, k) => {
      speech.push(2.5); // hướng dẫn
      for (let i = 0; i < n; i++) { if (k < 2 || i % 3 === 0) unitStart.push(speech.length); speech.push(k < 2 ? 0.5 : i % 3 === 0 ? 1.5 : 0.5); }
    });
    const t = speechWav(speech, { gap: 1.2, lead: 1.5 });
    fs.writeFileSync(path.join(env.src, 'toan-bo.mp3'), t.wav);
    const r = listeningExam(env, { audio: [path.join(env.src, 'toan-bo.mp3')] });
    const call = (more = {}) => M.cuesMock({ root: env.root, sessionId: r.sessionId, exerciseId: r.exerciseId, minSilence: 1, ...more });
    // không --skip-intro: thừa 4 đoạn hướng dẫn → lệch, gợi ý --skip-intro 1
    const miss = call({ dryRun: true });
    assert.equal(miss.layout, 'single');
    assert.equal(miss.targets[0].status, 'mismatch');
    assert.match(miss.targets[0].message, /tìm thấy 104 đoạn tiếng .*cần 54 \(mỗi màn một đoạn\) hoặc 100 \(mỗi câu một đoạn\)/);
    assert.ok(miss.targets[0].hints.some((h) => /--skip-intro 1/.test(h)));
    const res = call({ skipIntro: 1 });
    assert.deepEqual([res.written, res.targets[0].part, res.targets[0].pattern], [['all'], 'Cả phần nghe', 'question']);
    const L = cuesOf(env, r.sessionId);
    assert.equal(L.cuesSource, 'silence');
    assert.ok(!('tapes' in L));
    const nos = [...Array.from({ length: 6 }, (_, k) => 1 + k), ...Array.from({ length: 25 }, (_, k) => 7 + k), ...Array.from({ length: 13 }, (_, k) => 32 + 3 * k), ...Array.from({ length: 10 }, (_, k) => 71 + 3 * k)];
    assert.deepEqual(L.cues.map((c) => c.no), nos);
    assert.deepEqual(L.cues.map((c) => c.start), unitStart.map((i) => cueAt(t.starts[i])));
    assert.ok(L.cues.every((c, k) => k === 0 || c.start > L.cues[k - 1].start), 'tăng dần');
    // phòng thi: một băng liền có cues → tự chuyển màn
    const plan = X.listeningPlan(clone(examOf(env, r.sessionId)));
    assert.deepEqual([plan.kind, plan.cues.length, X.audioDriven(plan)], ['track', 54, true]);
    assert.equal(X.cueIndexAt(plan, L.cues[7].start + 0.05), 7);
    // thiếu một đoạn tiếng (băng cụt) thì lệch, không ghi (băng đã có mốc nên cần --overwrite để tính lại)
    const over = call({ skipIntro: 1, overwrite: true, dryRun: true });
    assert.equal(over.targets[0].status, 'ok');
    const j = readJSON(path.join(env.root, 'content', 'sessions', r.sessionId, 'session.json'));
    delete j.exercises[0].exam.listening.cues;
    delete j.exercises[0].exam.listening.cuesSource;
    fs.writeFileSync(path.join(env.root, 'content', 'sessions', r.sessionId, 'session.json'), JSON.stringify(j, null, 2));
    fs.writeFileSync(path.join(env.src, 'cut.mp3'), speechWav(speech.slice(0, -1), { gap: 1.2, lead: 1.5 }).wav);
    const e2 = listeningExam(env, { date: '2026-10-13', title: 'Băng cụt', audio: [path.join(env.src, 'cut.mp3')] });
    const cut = M.cuesMock({ root: env.root, sessionId: e2.sessionId, exerciseId: e2.exerciseId, minSilence: 1, skipIntro: 1 });
    assert.deepEqual([cut.targets[0].status, cut.written], ['mismatch', []]);
    assert.match(cut.targets[0].message, /tìm thấy 103 đoạn tiếng .* kể 1 đoạn hướng dẫn trước mỗi Part/);
    assert.ok(!('cues' in cuesOf(env, e2.sessionId)));
  } finally { env.rm(); }
});

// ---------- schema, validator: cuesSource ----------
test('Schema, validator: cuesSource "silence" hợp lệ (băng liền, từng băng theo Part); giá trị lạ là lỗi; cuesSource không có cues, hoặc ngoài tapes là lưu ý; mẫu examples sạch', () => {
  const p = tmpProject('nhip-mock-cues-');
  try {
    const cli = cliAt(p.root);
    const src = path.join(p.root, 'src');
    fs.mkdirSync(src);
    ['part1.mp3', 'part2.mp3'].forEach((n, k) => fs.writeFileSync(path.join(src, n), silentWav(3 + k)));
    let r = cli(['mock', 'new', '--date', '2026-10-12', '--title', 'Cues', '--parts', 'L', '--audio', 'src/part1.mp3', 'src/part2.mp3']);
    assert.equal(r.status, 0, r.stderr);
    const id = '2026-10-12-de-thi-cues';
    const jf = path.join(p.root, 'content', 'sessions', id, 'session.json');
    const edit = (fn) => { const j = readJSON(jf); fn(j.exercises[0].exam.listening); fs.writeFileSync(jf, JSON.stringify(j, null, 2)); return cli(['validate']); };
    const msgs = (out) => out.split('\n').filter((l) => /cuesSource/.test(l));
    r = edit((L) => { L.tapes[0].cues = [{ no: 1, start: 0 }, { no: 2, start: 2.5 }]; L.tapes[0].cuesSource = 'silence'; });
    assert.equal(r.status, 0, r.stdout);
    assert.deepEqual(msgs(r.stdout), [], 'đúng cấu trúc: không lỗi, không lưu ý về cuesSource');
    r = edit((L) => { L.tapes[0].cuesSource = 'doan-bua'; });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /cuesSource/);
    r = edit((L) => { L.tapes[0].cuesSource = 'silence'; delete L.tapes[0].cues; });
    assert.equal(r.status, 0, r.stdout);
    assert.match(msgs(r.stdout).join('\n'), /"cuesSource" ghi mà băng không có "cues"/);
    r = edit((L) => { delete L.tapes[0].cuesSource; L.cuesSource = 'silence'; });
    assert.equal(r.status, 0, r.stdout);
    assert.match(msgs(r.stdout).join('\n'), /"cuesSource" nằm ngoài "tapes"/);
    // một tệp liền: cues + cuesSource hợp lệ; cuesSource không có cues là lưu ý
    r = edit((L) => { delete L.tapes; delete L.cuesSource; L.audio = `tai-lieu/${id}/part1.mp3`; L.cues = [{ no: 1, start: 0 }]; L.cuesSource = 'silence'; });
    assert.equal(r.status, 0, r.stdout);
    assert.deepEqual(msgs(r.stdout), []);
    r = edit((L) => { delete L.cues; });
    assert.match(msgs(r.stdout).join('\n'), /"cuesSource" ghi mà không có "cues"/);
    r = cli(['validate', '--examples']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /0 lỗi · 0 lưu ý/);
  } finally { p.rm(); }
});

// ---------- lệnh trên bản sao tạm của dự án ----------
test('CLI mock audio, mock cues: dựng đề không tệp nghe → thêm băng → mốc từ khoảng lặng; in bảng, cờ, gợi ý; --dry-run, --json, mã thoát; tệp ngoài dự án cần --ngoai-du-an; validate, build sạch', () => {
  const p = tmpProject('nhip-mock-cues-cli-');
  try {
    const cli = cliAt(p.root);
    const inbox = path.join(p.root, 'content', '_inbox', '2026-10-12');
    fs.mkdirSync(inbox, { recursive: true });
    const t1 = speechWav(Array(6).fill(0.6), { gap: 1.2 });
    const t2 = speechWav([3, ...Array(25).fill(0.5)], { gap: 1.2 });
    fs.writeFileSync(path.join(inbox, 'part1.mp3'), t1.wav);
    fs.writeFileSync(path.join(inbox, 'part2.mp3'), t2.wav);
    const id = '2026-10-12-de-thi-cli-cues';
    const eid = 'de-thi-cli-cues';
    let r = cli(['mock', 'new', '--date', '2026-10-12', '--title', 'CLI cues', '--parts', 'L']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /thêm tệp nghe sau: node tools\/content\.mjs mock audio 2026-10-12-de-thi-cli-cues de-thi-cli-cues <tệp…>/);
    // mock audio: xem trước, thật, --json
    r = cli(['mock', 'audio', id, eid, 'content/_inbox/2026-10-12/part1.mp3', 'content/_inbox/2026-10-12/part2.mp3', '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Xem trước \(chưa ghi gì\): thêm 2 tệp nghe \(băng theo Part\) vào bài "de-thi-cli-cues"/);
    assert.match(r.stdout, /Part 1: tai-lieu\/2026-10-12-de-thi-cli-cues\/part1\.mp3 \(sẽ chép\)/);
    assert.ok(!fs.existsSync(path.join(p.root, 'tai-lieu', id)));
    r = cli(['mock', 'audio', id, eid, 'content/_inbox/2026-10-12/part1.mp3', 'content/_inbox/2026-10-12/part2.mp3']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /✔ Thêm 2 tệp nghe \(băng theo Part\)/);
    assert.match(r.stdout, /Tiếp theo: mốc câu tự động \(tuỳ chọn\): node tools\/content\.mjs mock cues /);
    assert.ok(fs.existsSync(path.join(inbox, 'part1.mp3')), 'tệp trong hộp thư giữ nguyên (chép, không di chuyển)');
    r = cli(['mock', 'audio', id, eid, 'content/_inbox/2026-10-12/part2.mp3']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Part 2 đã có băng[\s\S]*--overwrite/);
    r = cli(['mock', 'audio', id, eid, 'content/_inbox/2026-10-12/part2.mp3', '--overwrite', '--json']);
    assert.equal(r.status, 0, r.stderr);
    const aj = JSON.parse(r.stdout);
    assert.deepEqual([aj.layout, aj.overwrite, aj.changes[0].replaced, aj.files[0].copied], ['tapes', true, true, false]);
    // mock cues: Part 1 khớp, Part 2 lệch (hướng dẫn 3 s)
    r = cli(['mock', 'cues', id, eid, '--min-silence', '1', '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Xem trước \(chưa ghi gì\): mốc câu của bài "de-thi-cli-cues" \(băng theo Part; khoảng lặng ≥ 1 s\)/);
    assert.match(r.stdout, /✔ Part 1 · tai-lieu\/.*part1\.mp3 · 0:\d\d,\d \(wav\): 6 mốc từ 6 đoạn tiếng/);
    assert.match(r.stdout, /câu 1 0:00,0 · câu 2 0:01,6/);
    assert.match(r.stdout, /✖ Part 2 .*tìm thấy 26 đoạn tiếng \(khoảng lặng ≥ 1 s\), cần 25; đề có 25 màn, 25 câu/);
    assert.match(r.stdout, /▲ thử --min-silence [\d,]+ --skip-intro 1: 26 đoạn khớp/);
    assert.match(r.stdout, /▲ đoạn tiếng đầu dài 3 s.*--skip-intro 1/);
    r = cli(['mock', 'cues', id, eid, '--min-silence', '1']);
    assert.equal(r.status, 0, 'Part 1 ghi được: mã thoát 0 dù Part 2 lệch');
    assert.match(r.stdout, /đã ghi cues và cuesSource "silence"/);
    r = cli(['mock', 'cues', id, eid, '--tape', '2', '--min-silence', '1']);
    assert.equal(r.status, 1, 'không đặt được mốc nào: mã thoát 1');
    assert.match(r.stderr, /Không đặt được mốc nào/);
    assert.deepEqual(readJSON(path.join(p.root, 'content', 'sessions', id, 'session.json')).exercises[0].exam.listening.tapes.map((t) => !!t.cues), [true, false]);
    r = cli(['mock', 'cues', id, eid, '--tape', '2', '--min-silence', '1', '--skip-intro', '1', '--json']);
    assert.equal(r.status, 0, r.stderr);
    const cj = JSON.parse(r.stdout);
    assert.deepEqual([cj.written, cj.targets[0].status, cj.targets[0].cues[0], cj.targets[0].cues.length], [['2'], 'ok', { no: 7, start: cueAt(t2.starts[1]) }, 25]);
    r = cli(['mock', 'cues', id, eid, '--tape', '1']);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /▲ Part 1 .*đã có 6 mốc \(cues, nguồn silence\); giữ nguyên, thay bằng --overwrite/);
    // cờ sai
    assert.match(cli(['mock', 'cues', id, eid, '--min-silence', 'abc']).stderr, /--min-silence phải là số; nhận "abc"/);
    assert.match(cli(['mock', 'cues', id, eid, '--tape', '9']).stderr, /--tape phải là Part 1–4/);
    assert.match(cli(['mock', 'cues', id]).stderr, /Dùng:[\s\S]*mock cues <session-id> <exercise-id>/);
    assert.match(cli(['mock', 'audio', id, eid]).stderr, /Dùng:[\s\S]*mock audio <session-id> <exercise-id>/);
    assert.match(cli(['help']).stdout, /mock cues <session-id> <exercise-id> \[--tape <part>\] \[--min-silence 1\.5\]/);
    assert.match(cli(['help']).stdout, /mock audio <session-id> <exercise-id> <tệp nghe…>/);
    // băng im lặng (không có gì để tách): mã thoát 1, nói rõ; không có mốc nào được ghi
    fs.writeFileSync(path.join(inbox, 'im-lang.mp3'), silentWav(8));
    r = cli(['mock', 'new', '--date', '2026-10-13', '--title', 'Băng im lặng', '--parts', 'L', '--audio', 'content/_inbox/2026-10-12/im-lang.mp3']);
    assert.equal(r.status, 0, r.stderr);
    r = cli(['mock', 'cues', '2026-10-13-de-thi-bang-im-lang', 'de-thi-bang-im-lang']);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /✖ Cả phần nghe .*băng gần như im lặng/);
    assert.match(r.stderr, /Không đặt được mốc nào/);
    // validate, build sạch
    r = cli(['validate']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    r = cli(['build']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(fs.readFileSync(path.join(p.root, 'data', 'content.js'), 'utf8').includes('"cuesSource": "silence"'));
  } finally { p.rm(); }
});

test('CLI mock audio: tệp ngoài dự án (và ngoài thư mục tạm của máy) cần --ngoai-du-an như mock new; du-lieu/ cũng thế; cờ lạ', () => {
  const p = tmpProject('nhip-mock-audio-cli-');
  try {
    const cli = cliAt(p.root);
    // outsideSpot: tệp ngoài dự án và ngoài thư mục tạm của máy, đúng cả khi dự án đang chạy test nằm trong thư mục tạm (bản sao eval)
    const away = outsideSpot(p.dir);
    fs.writeFileSync(path.join(away.dir, 'part1.mp3'), silentWav(3));
    let r = cli(['mock', 'new', '--date', '2026-10-12', '--title', 'Ngoài', '--parts', 'L']);
    assert.equal(r.status, 0, r.stderr);
    const id = '2026-10-12-de-thi-ngoai';
    r = cli(['mock', 'audio', id, 'de-thi-ngoai', path.join(away.dir, 'part1.mp3')], { env: away.env });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /nằm ngoài dự án.*--ngoai-du-an/);
    assert.ok(!fs.existsSync(path.join(p.root, 'tai-lieu', id)), 'từ chối thì không chép');
    r = cli(['mock', 'audio', id, 'de-thi-ngoai', path.join(away.dir, 'part1.mp3'), '--ngoai-du-an'], { env: away.env });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(fs.existsSync(path.join(p.root, 'tai-lieu', id, 'part1.mp3')));
    // du-lieu/ là dữ liệu học của người học: như tệp ngoài dự án
    r = cli(['mock', 'new', '--date', '2026-10-13', '--title', 'Du lieu', '--parts', 'L']);
    assert.equal(r.status, 0, r.stderr);
    const id2 = '2026-10-13-de-thi-du-lieu';
    fs.mkdirSync(path.join(p.root, 'du-lieu'));
    fs.writeFileSync(path.join(p.root, 'du-lieu', 'part2.mp3'), silentWav(3.5));
    r = cli(['mock', 'audio', id2, 'de-thi-du-lieu', 'du-lieu/part2.mp3']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /trong du-lieu\/.*--ngoai-du-an/);
    r = cli(['mock', 'audio', id2, 'de-thi-du-lieu', 'du-lieu/part2.mp3', '--ngoai-du-an']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /tai-lieu\/2026-10-13-de-thi-du-lieu\/part2\.mp3/);
    assert.match(cli(['mock', 'audio', id, 'de-thi-ngoai', 'part3.mp3', '--xyz']).stderr, /không hiểu --xyz/);
    assert.ok(fs.existsSync(path.join(away.dir, 'part1.mp3')), 'tệp nguồn giữ nguyên');
  } finally { p.rm(); }
});
