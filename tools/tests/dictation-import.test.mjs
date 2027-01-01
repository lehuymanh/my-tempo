/**
 * Bài chép chính tả từ video + phụ đề: lệnh `dictation import`/`check`, thời lượng WebM/MKV, đối chiếu `verify`,
 * MCP (nhip_create_dictation, nhip_save_draft), gói tệp cục bộ, .gitignore, và đảm bảo không gọi mạng.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import vm from 'node:vm';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT, PATHS, readJSON } from '../lib/content.mjs';
import { wavBytes, mediaDuration, webmDuration } from '../lib/media-info.mjs';
import { loadDomain, SUBTITLE_FILES } from '../lib/domain-loader.mjs';
import { collect, assertClean } from '../package.mjs';
import { outsideSpot } from './mock-env.mjs';

const tmpDir = (p) => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), p));
const put = (root, rel, data) => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); return f; };
const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
const sjson = (root, id) => readJSON(path.join(root, 'content', 'sessions', id, 'session.json'));

// ---------- Dữ liệu thử ----------
const ts = (x) => {
  const ms = Math.round(x * 1000);
  const p = (n, w) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000), 2)}:${p(Math.floor(ms / 60000) % 60, 2)}:${p(Math.floor(ms / 1000) % 60, 2)},${p(ms % 1000, 3)}`;
};
/** SRT từ danh sách câu (chuỗi: tự đặt mốc theo ~14 ký tự/giây, nghỉ 0,35 s) hoặc [bắt đầu, kết thúc, chữ]. */
function srtOf(lines, { start = 1, gap = 0.35, cps = 14 } = {}) {
  let t = start;
  return lines.map((x, i) => {
    const text = Array.isArray(x) ? x[2] : x;
    const s = Array.isArray(x) ? x[0] : t;
    const e = Array.isArray(x) ? x[1] : s + Math.max(1.5, text.length / cps);
    t = e + gap;
    return `${i + 1}\n${ts(s)} --> ${ts(e)}\n${text}\n`;
  }).join('\n');
}
const TALK = [
  'Good morning, everyone, and welcome to the quarterly planning meeting.', 'Today I want to talk about three things.',
  'First, our sales numbers for the last quarter.', 'Second, the new office layout that starts next month.',
  'And third, how we will train the new team.', "Let's begin with the sales figures.", 'Overall, revenue grew by twelve percent.',
  'The biggest increase came from our online store.', 'However, shipping costs also went up.', 'We are talking to two new suppliers about that.',
  'Now, about the office.', 'The move is scheduled for the first of November.', 'Please pack your desks by Friday afternoon.',
  'Facilities will label every box.', 'If you have questions, ask Maria in operations.', 'Finally, the training program.',
  'Each new employee will have a mentor.', 'Mentors meet with them every week for two months.', 'We believe this will help people settle in faster.',
  'I also want to thank the whole team.', 'You worked very hard this year.', 'Because of you, we reached our goal early.',
  'Are there any questions so far?', "If not, let's take a short break.", 'We will meet again at ten thirty.',
];
const wav = (seconds, rate = 1000) => wavBytes(new Float32Array(Math.round(rate * seconds)), rate);

// ---------- Bản sao tạm của dự án ----------
const made = [];
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
/** tools (không evals, tests) + js (mã dùng chung với ứng dụng) + schema + buổi/ tài liệu rỗng; media trong content/_inbox/<ngày>/. */
function tmpProject() {
  const dir = tmpDir('nhip-ctv-');
  made.push(dir);
  const root = path.join(dir, 'app');
  const skip = (p) => !/(^|[\\/])(evals|tests)([\\/]|$)/.test(path.relative(ROOT, p));
  fs.cpSync(path.join(ROOT, 'tools'), path.join(root, 'tools'), { recursive: true, filter: skip });
  fs.cpSync(path.join(ROOT, 'js'), path.join(root, 'js'), { recursive: true });
  fs.mkdirSync(path.join(root, 'content', 'schema'), { recursive: true });
  fs.copyFileSync(PATHS.schema, path.join(root, 'content', 'schema', 'session.schema.json'));
  fs.mkdirSync(path.join(root, 'content', 'sessions'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs', 'agent'), { recursive: true });
  for (const f of ['them-bai-hoc.md', 'chep-chinh-ta.md']) if (fs.existsSync(path.join(ROOT, 'docs', 'agent', f))) fs.copyFileSync(path.join(ROOT, 'docs', 'agent', f), path.join(root, 'docs', 'agent', f));
  return { dir, root };
}
const cliAt = (root) => (args, { input, env = {}, node = [] } = {}) => spawnSync(process.execPath, [...node, path.join(root, 'tools', 'content.mjs'), ...args], {
  cwd: root, encoding: 'utf8', input, env: { ...process.env, NHIP_TODAY: '2026-10-02', NHIP_NO_SPELL: '1', NO_COLOR: '1', ...env },
});
/** Buổi mới (lệnh `new`) và tệp media, phụ đề trong content/_inbox/<ngày>/; trả về id và đường dẫn tương đối. */
function setup(root, { date = '2026-10-02', title = 'Chép chính tả từ video', seconds = 120, media = 'Team Meeting.wav', sub = 'team-meeting.srt', srt = srtOf(TALK) } = {}) {
  const cli = cliAt(root);
  const r = cli(['new', '--date', date, '--title', title, '--parts', 'L']);
  assert.equal(r.status, 0, r.stderr);
  const id = fs.readdirSync(path.join(root, 'content', 'sessions')).find((x) => x.startsWith(`${date}-`));
  const rel = (n) => `content/_inbox/${date}/${n}`;
  if (media) put(root, rel(media), wav(seconds));
  if (sub) put(root, rel(sub), srt);
  return { id, cli, media: media && rel(media), sub: sub && rel(sub), file: path.join(root, 'content', 'sessions', id, 'session.json') };
}
const idsOf = (root, id) => (sjson(root, id).dictations || []).map((d) => d.id);

// ---------- Thời lượng WebM, MKV ----------
/** Phần tử EBML: id (byte thô) + kích thước 1 byte + thân. */
const el = (idHex, body) => Buffer.concat([Buffer.from(idHex, 'hex'), Buffer.from([0x80 | body.length]), body]);
function webmOf({ ms = 5230, scale = 1000000, withDuration = true, double = true, unknownSegment = true } = {}) {
  const dur = Buffer.alloc(double ? 8 : 4);
  if (double) dur.writeDoubleBE(ms); else dur.writeFloatBE(ms);
  const scaleBuf = Buffer.alloc(4);
  scaleBuf.writeUInt32BE(scale);
  const info = el('1549A966', Buffer.concat([el('2AD7B1', scaleBuf), ...(withDuration ? [el('4489', dur)] : []), el('4D80', Buffer.from('nhip'))]));
  const header = el('1A45DFA3', Buffer.concat([el('4282', Buffer.from('webm')), el('EC', Buffer.alloc(3))]));
  const body = Buffer.concat([el('EC', Buffer.alloc(5)), info, el('1F43B675', Buffer.alloc(8))]);
  const size = unknownSegment ? Buffer.from('01ffffffffffffff', 'hex') : Buffer.from([0x80 | body.length]);
  return Buffer.concat([header, Buffer.from('18538067', 'hex'), size, body]);
}

test('webmDuration: Segment → Info → Duration × TimecodeScale (float 64 và 32 bit, Segment chưa biết kích thước); không có Duration thì null', () => {
  assert.ok(Math.abs(webmDuration(webmOf()) - 5.23) < 1e-9);
  assert.ok(Math.abs(webmDuration(webmOf({ double: false, ms: 1500 })) - 1.5) < 1e-6);
  assert.ok(Math.abs(webmDuration(webmOf({ scale: 500000, ms: 4000 })) - 2) < 1e-9, 'TimecodeScale khác mặc định');
  assert.ok(Math.abs(webmDuration(webmOf({ unknownSegment: false })) - 5.23) < 1e-9, 'Segment có kích thước');
  assert.equal(webmDuration(webmOf({ withDuration: false })), null, 'tệp ghi trực tiếp (MediaRecorder) không có Duration');
  assert.equal(webmDuration(Buffer.from('RIFFxxxxWAVE')), null);
  assert.equal(webmDuration(Buffer.alloc(0)), null);
  assert.equal(webmDuration(webmOf().subarray(0, 30)), null, 'cắt cụt giữa Info');
  const dir = tmpDir('nhip-webm-');
  try {
    for (const name of ['clip.webm', 'clip.mkv']) {
      fs.writeFileSync(path.join(dir, name), webmOf({ ms: 61500 }));
      assert.ok(Math.abs(mediaDuration(path.join(dir, name)) - 61.5) < 1e-9, name);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- dictation import ----------
test('import --dry-run: in bảng nhóm, không ghi gì (session.json, tai-lieu/ giữ nguyên)', () => {
  const { root } = tmpProject();
  const s = setup(root);
  const before = fs.readFileSync(s.file, 'utf8');
  const r = s.cli(['dictation', 'import', s.id, s.media, s.sub, '--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Xem trước \(chưa ghi gì\)/);
  assert.match(r.stdout, /SubRip \(\.srt\) · UTF-8 · 25 cue sau khi dọn → 25 câu trong 3 nhóm/);
  assert.match(r.stdout, /ct-team-meeting-1 /);
  assert.equal(fs.readFileSync(s.file, 'utf8'), before, '--dry-run không ghi session.json');
  assert.ok(!fs.existsSync(path.join(root, 'tai-lieu')), '--dry-run không chép tệp');
});

test('import: tạo bài theo nhóm, chép phương tiện và phụ đề gốc, id ổn định; validate, check, verify sạch; chạy lại không trùng', () => {
  const { root } = tmpProject();
  const s = setup(root);
  let r = s.cli(['dictation', 'import', s.id, s.media, s.sub]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /✔ Thêm 3 bài chép chính tả/);
  const j = sjson(root, s.id);
  assert.deepEqual(j.dictations.map((d) => d.id), ['ct-team-meeting-1', 'ct-team-meeting-2', 'ct-team-meeting-3']);
  assert.equal(j.dictations.reduce((n, d) => n + d.segments.length, 0), 25, 'đủ 25 câu, không mất, không lặp');
  const texts = j.dictations.flatMap((d) => d.segments.map((x) => x.text));
  assert.deepEqual(texts, TALK, 'text là nguyên văn phụ đề, đúng thứ tự');
  for (const d of j.dictations) {
    assert.equal(d.source, 'tai-lieu');
    assert.equal(d.media.path, `tai-lieu/${s.id}/audio/team-meeting.wav`, 'tên ASCII, bỏ dấu cách; WAV vào audio/');
    assert.ok(['de', 'vua', 'kho'].includes(d.level));
    assert.match(d.title, /^Team Meeting · phần \d\/3$/, 'tiêu đề lấy từ tên tệp');
    d.segments.forEach((x, k) => { assert.ok(x.start < x.end); if (k) assert.ok(x.start >= d.segments[k - 1].end - 0.2); assert.ok(x.confidence > 0 && x.confidence <= 1); });
  }
  assert.deepEqual(fs.readdirSync(path.join(root, 'tai-lieu', s.id)).sort(), ['audio', 'phu-de']);
  assert.equal(fs.readFileSync(path.join(root, 'tai-lieu', s.id, 'audio', 'team-meeting.wav')).length, wav(120).length);
  assert.equal(fs.readFileSync(path.join(root, 'tai-lieu', s.id, 'phu-de', 'team-meeting.srt'), 'utf8'), read(root, s.sub), 'bản gốc phụ đề được giữ nguyên');
  assert.ok(fs.existsSync(path.join(root, s.media)), 'không di chuyển tệp của người học');
  r = s.cli(['validate']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /0 lỗi/);
  r = s.cli(['dictation', 'check', s.id]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /3 bài chép · 0 lỗi · 0 lưu ý/);
  r = s.cli(['verify', s.id]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /0 lỗi cấu trúc · 0 lưu ý · khớp nguyên văn 25/);

  // Chạy lại: đã có, không thêm bài trùng, không ghi lại tệp
  const before = fs.readFileSync(s.file, 'utf8');
  r = s.cli(['dictation', 'import', s.id, s.media, s.sub]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Thêm 0 bài/);
  assert.match(r.stdout, /đã có tệp giống hệt/);
  assert.equal((r.stdout.match(/ đã có/g) || []).length, 3, 'ba hàng nhóm đều ghi đã có');
  assert.equal(fs.readFileSync(s.file, 'utf8'), before, 'chạy lại không đổi session.json');
  assert.deepEqual(fs.readdirSync(path.join(root, 'tai-lieu', s.id, 'audio')), ['team-meeting.wav']);
});

test('import: không bao giờ ghi đè bài đã có, kể cả text đã sửa tay; --slug mở id mới', () => {
  const { root } = tmpProject();
  const s = setup(root);
  assert.equal(s.cli(['dictation', 'import', s.id, s.media, s.sub, '--group', '5']).status, 0);
  const j = sjson(root, s.id);
  assert.equal(j.dictations.length, 5);
  // Người học (hoặc trợ lý) sửa text ở bài 2, thêm tóm tắt
  j.dictations[1].segments[0].text = 'Second sentence, edited by hand.';
  j.dictations[1].summary = 'Tóm tắt do tay.';
  fs.writeFileSync(s.file, JSON.stringify(j, null, 2));
  const before = fs.readFileSync(s.file, 'utf8');
  const r = s.cli(['dictation', 'import', s.id, s.media, s.sub, '--group', '5']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ct-team-meeting-2 .*trùng id/);
  assert.match(r.stdout, /ct-team-meeting-2 đã có trong session\.json với nội dung khác: giữ nguyên, không ghi đè/);
  assert.equal(fs.readFileSync(s.file, 'utf8'), before, 'không đổi một byte');
  // Cùng media, nhóm khác cỡ: id ct-…-1 đã dùng cho nội dung khác → không thêm; --slug cho phép làm tiếp dưới id khác
  const r2 = s.cli(['dictation', 'import', s.id, s.media, s.sub, '--group', '10', '--slug', 'ban-hai']);
  assert.equal(r2.status, 0, r2.stderr);
  assert.deepEqual(idsOf(root, s.id).filter((x) => x.startsWith('ct-ban-hai')), ['ct-ban-hai-1', 'ct-ban-hai-2', 'ct-ban-hai-3']);
  assert.equal(sjson(root, s.id).dictations[1].segments[0].text, 'Second sentence, edited by hand.');
  assert.equal(s.cli(['dictation', 'import', s.id, s.media, s.sub, '--slug', 'Hoa Thuong']).status, 1, '--slug sai bị từ chối');
});

test('import: --group, --min-words, --select, --offset, --title', () => {
  const { root } = tmpProject();
  const s = setup(root);
  let r = s.cli(['dictation', 'import', s.id, s.media, s.sub, '--group', '5', '--select', '2,4-5', '--title', 'Cuộc họp quý']);
  assert.equal(r.status, 0, r.stderr);
  let j = sjson(root, s.id);
  assert.deepEqual(j.dictations.map((d) => d.id), ['ct-team-meeting-2', 'ct-team-meeting-4', 'ct-team-meeting-5']);
  assert.deepEqual(j.dictations.map((d) => d.title), ['Cuộc họp quý · phần 2/5', 'Cuộc họp quý · phần 4/5', 'Cuộc họp quý · phần 5/5']);
  assert.deepEqual(j.dictations[0].segments.map((x) => x.text), TALK.slice(5, 10));
  assert.match(r.stdout, / 1 +ct-team-meeting-1 .*không chọn/);
  // Nhóm còn lại làm sau: cùng id ổn định, không chạm bài đã có
  r = s.cli(['dictation', 'import', s.id, s.media, s.sub, '--group', '5', '--select', '1,3']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(idsOf(root, s.id), ['ct-team-meeting-2', 'ct-team-meeting-4', 'ct-team-meeting-5', 'ct-team-meeting-1', 'ct-team-meeting-3']);
  // --select ngoài phạm vi, --group ngoài 5–20, --offset không phải số
  for (const bad of [['--select', '9'], ['--select', '3-1'], ['--select', 'a'], ['--group', '4'], ['--group', '21'], ['--min-words', '-1'], ['--offset', 'x'], ['--title', 'ab']]) {
    r = s.cli(['dictation', 'import', s.id, s.media, s.sub, '--dry-run', ...bad]);
    assert.equal(r.status, 1, `${bad.join(' ')} bị từ chối`);
    assert.match(r.stderr, /✖/);
  }
  // --offset: mốc lệch đúng ± giây, không âm
  const a = setup(root, { date: '2026-10-03', sub: 'a.srt' });
  const b = setup(root, { date: '2026-10-04', sub: 'b.srt' });
  const c = setup(root, { date: '2026-10-05', sub: 'c.srt' });
  assert.equal(a.cli(['dictation', 'import', a.id, a.media, a.sub]).status, 0);
  assert.equal(b.cli(['dictation', 'import', b.id, b.media, b.sub, '--offset', '-0.4']).status, 0);
  assert.equal(c.cli(['dictation', 'import', c.id, c.media, c.sub, '--offset=2.5']).status, 0);
  const s0 = sjson(root, a.id).dictations[0].segments, s1 = sjson(root, b.id).dictations[0].segments, s2 = sjson(root, c.id).dictations[0].segments;
  assert.ok(Math.abs(s0[0].start - 1) < 1e-9 && Math.abs(s1[0].start - 0.6) < 1e-9 && Math.abs(s2[0].start - 3.5) < 1e-9, `${s0[0].start} ${s1[0].start} ${s2[0].start}`);
  assert.ok(Math.abs(s1[3].end - (s0[3].end - 0.4)) < 1e-9);
  j = sjson(root, c.id);
  assert.match(c.cli(['dictation', 'import', c.id, c.media, c.sub, '--offset=2.5', '--dry-run']).stdout, /lệch 2,5 s/);
});

test('import: câu ngắn bị bỏ hoặc gộp (--min-words), thẻ âm thanh bị bỏ, người nói tách, [inaudible] có cờ', () => {
  const { root } = tmpProject();
  const lines = [
    [1, 3.5, 'Welcome back to the show.'], [3.9, 5.5, '[Applause]'], [5.9, 7.5, 'Thank you.'], [7.9, 11, 'MAYA: Today we talk about the budget.'],
    [11.4, 14.5, 'LEO: I think it is too high.'], [14.9, 19, 'We will [inaudible] it again next week.'],
  ];
  const s = setup(root, { srt: srtOf(lines) });
  let r = s.cli(['dictation', 'import', s.id, s.media, s.sub, '--dry-run', '--json']);
  assert.equal(r.status, 0, r.stderr);
  let out = JSON.parse(r.stdout);
  assert.equal(out.dryRun, true);
  assert.equal(out.subtitle.format, 'srt');
  assert.ok(out.flags.some((f) => f.code === 'inaudible'), 'có cờ [inaudible]');
  assert.deepEqual(out.groups.map((g) => [g.id, g.status]), [['ct-team-meeting-1', 'new']]);
  r = s.cli(['dictation', 'import', s.id, s.media, s.sub]);
  assert.equal(r.status, 0, r.stderr);
  const segs = sjson(root, s.id).dictations[0].segments;
  assert.ok(!segs.some((x) => /Applause/.test(x.text)), 'thẻ [Applause] bị bỏ');
  assert.deepEqual(segs.filter((x) => x.speaker).map((x) => [x.speaker, x.text]), [['MAYA', 'Today we talk about the budget.'], ['LEO', 'I think it is too high.'], ['LEO', 'We will it again next week.']], 'người nói giữ cho tới khi đổi; thẻ [inaudible] bị bỏ khỏi chữ (có cờ)');
  assert.ok(sjson(root, s.id).flags.some((f) => /inaudible/.test(f.why)), 'cờ ghi vào "flags" của buổi');
  // --min-words 0: giữ cả câu "Thank you."
  const k = setup(root, { date: '2026-10-03', srt: srtOf(lines) });
  assert.equal(k.cli(['dictation', 'import', k.id, k.media, k.sub, '--min-words', '0']).status, 0);
  assert.ok(sjson(root, k.id).dictations[0].segments.some((x) => /Thank you/.test(x.text)));
  assert.ok(!segs.some((x) => x.text === 'Thank you.'), 'mặc định không để câu dưới 3 từ đứng riêng');
});

test('import: cờ cue chồng lấn, câu quá dài, chữ không phải tiếng Anh, phụ đề rút gọn; --json có đủ trường; validator chỉ nhắc, không lỗi', () => {
  const { root } = tmpProject();
  const lines = [
    [1, 4, 'We open the doors at nine every morning.'], [3.2, 6, 'Then the first customers come in.'],
    [6.4, 9, 'Buenos días a todos los presentes en esta reunión.'], [9.4, 33, 'We will meet again tomorrow morning in the main conference room downstairs.'],
    [33.4, 40, 'And that is everything for today.'], [40.4, 41.9, 'Thanks a lot for coming along tonight.'],
  ];
  const s = setup(root, { srt: srtOf(lines) });
  const r = s.cli(['dictation', 'import', s.id, s.media, s.sub, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.ok, true);
  assert.deepEqual(out.added, ['ct-team-meeting-1']);
  assert.equal(out.media.kind, 'audio');
  assert.equal(out.media.path, `tai-lieu/${s.id}/audio/team-meeting.wav`);
  assert.ok(Math.abs(out.media.seconds - 120) < 0.01);
  assert.ok(out.subtitle.cues >= 6 && out.subtitle.sentences >= 6);
  const codes = new Set(out.flags.map((f) => f.code));
  for (const want of ['overlap', 'nonenglish', 'long', 'slow']) assert.ok(codes.has(want), `cờ ${want} (có ${[...codes]})`);
  const f0 = out.flags.find((f) => f.code === 'nonenglish');
  assert.match(f0.text, /Buenos/);
  assert.ok(f0.sentence >= 1 && Number.isFinite(f0.start));
  const j = sjson(root, s.id);
  assert.ok(j.flags.length >= 4 && j.flags.length <= 30);
  for (const f of j.flags) { assert.match(f.where, /^\/dictations\/0(\/segments\/\d+)?$/); assert.ok(f.why.length > 10 && f.why.length <= 500); }
  const v = s.cli(['validate']);
  assert.equal(v.status, 0, v.stdout + v.stderr);
  assert.match(v.stdout, /0 lỗi/);
  assert.match(v.stdout, /cờ chưa xử lý/, 'validator nhắc người học duyệt cờ');
  // Bản in thường có dòng "▲ cờ …" cho từng loại
  const t = setup(root, { date: '2026-10-03', srt: srtOf(lines) });
  const text = t.cli(['dictation', 'import', t.id, t.media, t.sub, '--dry-run']).stdout;
  assert.match(text, /▲ cờ overlap/);
  assert.match(text, /▲ cờ nonenglish/);
});

test('import: phụ đề không có mốc (dán lời thoại qua stdin) chia theo độ dài chữ trên thời lượng tệp, confidence 0,3; cần thời lượng', () => {
  const { root } = tmpProject();
  const s = setup(root, { sub: null, seconds: 60 });
  const speech = 'Hello, and welcome. Today we are going to talk about travel plans.\nFirst, choose a destination.\nThen, book the flights early to save money.';
  const r = s.cli(['dictation', 'import', s.id, s.media, '-'], { input: speech });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /không có mốc thời gian: chia theo độ dài chữ trên thời lượng 1:00 \(confidence 0,3\)/);
  const d = sjson(root, s.id).dictations[0];
  assert.deepEqual(d.segments.map((x) => x.text), ['Hello, and welcome.', 'Today we are going to talk about travel plans.', 'First, choose a destination.', 'Then, book the flights early to save money.']);
  for (const x of d.segments) assert.equal(x.confidence, 0.3);
  assert.ok(d.segments[0].start >= 0 && d.segments[3].end <= 60 + 1e-6);
  for (let k = 1; k < d.segments.length; k++) assert.ok(d.segments[k].start >= d.segments[k - 1].end - 1e-6);
  const kept = fs.readdirSync(path.join(root, 'tai-lieu', s.id, 'phu-de'));
  assert.equal(kept.length, 1);
  assert.match(kept[0], /^loi-thoai-[0-9a-f]{8}\.txt$/);
  assert.equal(fs.readFileSync(path.join(root, 'tai-lieu', s.id, 'phu-de', kept[0]), 'utf8'), speech, 'lời thoại gốc được lưu');
  assert.equal(s.cli(['verify', s.id]).status, 0);
  // Tệp không đọc được thời lượng (tên .mkv nhưng nội dung không phải EBML): bắt buộc --duration
  const odd = setup(root, { date: '2026-10-03', sub: null, media: 'lec.mkv' });
  put(root, odd.media, Buffer.from('không phải video'));
  let e = odd.cli(['dictation', 'import', odd.id, odd.media, '-'], { input: speech });
  assert.equal(e.status, 1);
  assert.match(e.stderr, /--duration <giây>/);
  e = odd.cli(['dictation', 'import', odd.id, odd.media, '-', '--duration', '45'], { input: speech });
  assert.equal(e.status, 0, e.stderr);
  assert.equal(sjson(root, odd.id).dictations[0].media.path, `tai-lieu/${odd.id}/video/lec.mkv`, 'video vào video/');
});

test('import: MicroDVD cần --fps; VTT; bảng mã cũ; định dạng lạ bị từ chối rõ ràng', () => {
  const { root } = tmpProject();
  const sub = '{25}{100}Good morning, everyone.\n{125}{200}Welcome to the meeting today.\n{225}{300}Please take a seat.\n';
  const s = setup(root, { sub: 'p.sub', srt: sub });
  let r = s.cli(['dictation', 'import', s.id, s.media, s.sub, '--dry-run']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--fps/);
  r = s.cli(['dictation', 'import', s.id, s.media, s.sub, '--fps', '25']);
  assert.equal(r.status, 0, r.stderr);
  const segs = sjson(root, s.id).dictations[0].segments;
  assert.deepEqual(segs.map((x) => [x.start, x.end, x.text]), [[1, 4, 'Good morning, everyone.'], [5, 8, 'Welcome to the meeting today.'], [9, 12, 'Please take a seat.']]);
  assert.match(r.stdout, /25 khung\/giây/);
  // VTT có <v Người nói> và thẻ
  const v = setup(root, { date: '2026-10-03', sub: 'v.vtt', srt: 'WEBVTT\n\n00:01.000 --> 00:04.000\n<v Anna>Good <i>morning</i>, everyone.\n\n00:04.500 --> 00:08.000\n<v Anna>Welcome to the meeting today.\n' });
  assert.equal(v.cli(['dictation', 'import', v.id, v.media, v.sub]).status, 0);
  assert.deepEqual(sjson(root, v.id).dictations[0].segments.map((x) => [x.speaker, x.text]), [['Anna', 'Good morning, everyone.'], ['Anna', 'Welcome to the meeting today.']]);
  // cp1252: dấu nháy cong và dấu ba chấm đọc đúng, lưu ý bảng mã
  const w = setup(root, { date: '2026-10-04', sub: 'w.srt', srt: '' });
  put(root, w.sub, Buffer.from('1\n00:00:01,000 --> 00:00:04,000\nIt\x92s a \x93good\x94 plan for everyone\x85\n', 'latin1'));
  r = w.cli(['dictation', 'import', w.id, w.media, w.sub]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(sjson(root, w.id).dictations[0].segments[0].text, 'It’s a “good” plan for everyone…');
  assert.match(r.stdout, /bảng mã Windows-1252|bảng mã.*1252/i);
  // Không phải phụ đề
  const x = setup(root, { date: '2026-10-05', sub: 'x.bin', srt: '' });
  put(root, x.sub, Buffer.from([0, 1, 2, 3, 0, 255, 254, 0, 9, 9, 0, 0]));
  r = x.cli(['dictation', 'import', x.id, x.media, x.sub]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /✖/);
  assert.deepEqual(sjson(root, x.id).dictations || [], []);
});

test('import: tệp ngoài dự án cần --ngoai-du-an; --no-copy chỉ nhận tệp đã nằm trong tai-lieu/; đuôi không hỗ trợ; buổi không có', () => {
  const { dir, root } = tmpProject();
  const s = setup(root, { media: null, sub: null });
  const outside = path.join(path.dirname(dir), `nhip-ngoai-${path.basename(dir)}`);
  fs.mkdirSync(outside, { recursive: true });
  made.push(outside);
  fs.writeFileSync(path.join(outside, 'clip.wav'), wav(30));
  fs.writeFileSync(path.join(outside, 'clip.srt'), srtOf(TALK.slice(0, 6)));
  // Thư mục tạm của hệ điều hành được coi là an toàn như các lệnh khác (tests tạo tệp ở đó): thử bằng đường dẫn ngoài cả hai.
  // outsideSpot: đúng cả khi dự án đang chạy test nằm trong thư mục tạm (bản sao eval), nơi .tmp/ của nó cũng là "trong thư mục tạm"
  const away = outsideSpot(dir);
  fs.writeFileSync(path.join(away.dir, 'clip.wav'), wav(30));
  fs.writeFileSync(path.join(away.dir, 'clip.srt'), srtOf(TALK.slice(0, 6)));
  let r = s.cli(['dictation', 'import', s.id, path.join(away.dir, 'clip.wav'), path.join(away.dir, 'clip.srt'), '--dry-run'], { env: away.env });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /nằm ngoài dự án/);
  assert.match(r.stderr, /--ngoai-du-an/);
  r = s.cli(['dictation', 'import', s.id, path.join(outside, 'clip.wav'), path.join(outside, 'clip.srt'), '--dry-run']);
  assert.equal(r.status, 0, 'thư mục tạm của hệ điều hành được phép như các lệnh attach, read');
  r = s.cli(['dictation', 'import', s.id, path.join(away.dir, 'clip.wav'), path.join(away.dir, 'clip.srt'), '--ngoai-du-an', '--group', '5'], { env: away.env });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(sjson(root, s.id).dictations[0].media.path, `tai-lieu/${s.id}/audio/clip.wav`);
  // --no-copy: tệp phải nằm sẵn trong tai-lieu/
  const t = setup(root, { date: '2026-10-03' });
  r = t.cli(['dictation', 'import', t.id, t.media, t.sub, '--no-copy']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--no-copy.*tai-lieu/);
  put(root, `tai-lieu/${t.id}/video/talk.mp4`, Buffer.concat([Buffer.from([0, 0, 0, 20]), Buffer.from('ftypisom'), Buffer.alloc(8)]));
  put(root, `tai-lieu/${t.id}/phu-de/talk.srt`, srtOf(TALK.slice(0, 8)));
  r = t.cli(['dictation', 'import', t.id, `tai-lieu/${t.id}/video/talk.mp4`, `tai-lieu/${t.id}/phu-de/talk.srt`, '--no-copy', '--duration', '30']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(sjson(root, t.id).dictations[0].media.path, `tai-lieu/${t.id}/video/talk.mp4`);
  assert.deepEqual(fs.readdirSync(path.join(root, 'tai-lieu', t.id, 'video')), ['talk.mp4'], '--no-copy không chép gì');
  // Đuôi không hỗ trợ, buổi không có, thiếu tệp
  put(root, 'content/_inbox/2026-10-03/clip.avi', 'x');
  r = t.cli(['dictation', 'import', t.id, 'content/_inbox/2026-10-03/clip.avi', t.sub]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /\.avi chưa hỗ trợ/);
  assert.equal(t.cli(['dictation', 'import', '2026-01-01-khong-co', t.media, t.sub]).status, 1);
  assert.equal(t.cli(['dictation', 'import', t.id, 'content/_inbox/khong-co.wav', t.sub]).status, 1);
  assert.equal(t.cli(['dictation', 'import', t.id, t.media]).status, 1, 'thiếu phụ đề');
  assert.match(t.cli(['dictation', 'import']).stderr, /Dùng: node tools\/content\.mjs dictation import/);
  assert.match(t.cli(['dictation', 'khac']).stderr, /dictation check/);
});

// ---------- dictation check ----------
test('check: mốc tăng dần, không chồng lấn quá 0,2 s, tệp có thật, không mốc nào vượt thời lượng', () => {
  const { root } = tmpProject();
  const s = setup(root, { media: null, sub: null });
  const seg = (start, end, text) => ({ start, end, text });
  const media = `tai-lieu/${s.id}/audio/b.wav`;
  put(root, media, wav(20));
  const j = readJSON(s.file);
  j.dictations = [
    { id: 'tot', title: 'Bài tốt cả', source: 'tai-lieu', media: { path: media }, segments: [seg(0, 5, 'One two three.'), seg(5, 10, 'Four five six.')] },
    { id: 'xau', title: 'Bài nhiều lỗi', source: 'tai-lieu', media: { path: media }, segments: [seg(0, 6, 'One two three.'), seg(5, 10, 'Four five six.'), seg(2, 4, 'Back in time.'), seg(15, 25, 'Past the end.')] },
    { id: 'mat', title: 'Tệp mất tích', source: 'tai-lieu', media: { path: `tai-lieu/${s.id}/audio/khong-co.wav` }, segments: [seg(0, 5, 'Missing file.')] },
    { id: 'tts', title: 'Giọng máy đọc', source: 'tts', media: { tts: true }, segments: [{ text: 'Read by a machine.' }] },
  ];
  fs.writeFileSync(s.file, JSON.stringify(j, null, 2));
  const r = s.cli(['dictation', 'check', s.id]);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /✔ tot · 2 câu/);
  assert.match(r.stdout, /✖ xau · 4 câu/);
  assert.match(r.stdout, /câu 2: chồng lấn câu trên 1 s/);
  assert.match(r.stdout, /câu 3: bắt đầu ở 0:02, trước câu trên \(0:05\)/);
  assert.match(r.stdout, /câu 4: kết thúc ở 0:25, vượt thời lượng tệp \(0:20\)/);
  assert.match(r.stdout, /không có tệp tai-lieu\/.*khong-co\.wav/);
  assert.match(r.stdout, /✔ tts · 1 câu · giọng máy/);
  assert.match(r.stdout, /✖ 4 bài chép · 4 lỗi · 0 lưu ý|✖ 4 bài chép · \d+ lỗi/);
  assert.equal(s.cli(['dictation', 'check', '2026-01-01-khong-co']).status, 1);
  assert.equal(s.cli(['dictation', 'check']).status, 1);
  const empty = setup(root, { date: '2026-10-09', media: null, sub: null });
  assert.match(empty.cli(['dictation', 'check', empty.id]).stdout, /chưa có bài chép chính tả/);
});

test('check: thời lượng WebM, MKV đọc được; tệp không đọc được thời lượng chỉ là lưu ý', () => {
  const { root } = tmpProject();
  const s = setup(root, { media: null, sub: null });
  put(root, `tai-lieu/${s.id}/video/a.webm`, webmOf({ ms: 12000 }));
  put(root, `tai-lieu/${s.id}/video/b.mkv`, Buffer.from('không đọc được'));
  const seg = (a, b, t) => ({ start: a, end: b, text: t });
  const j = readJSON(s.file);
  j.dictations = [
    { id: 'web', title: 'WebM mười hai giây', source: 'tai-lieu', media: { path: `tai-lieu/${s.id}/video/a.webm` }, segments: [seg(0, 6, 'One two three.'), seg(6, 13, 'Four five six.')] },
    { id: 'mkv', title: 'MKV không rõ giờ', source: 'tai-lieu', media: { path: `tai-lieu/${s.id}/video/b.mkv` }, segments: [seg(0, 6, 'One two three.')] },
  ];
  fs.writeFileSync(s.file, JSON.stringify(j, null, 2));
  const r = s.cli(['dictation', 'check', s.id]);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /✖ web · 2 câu.*\(0:12\)/);
  assert.match(r.stdout, /câu 2: kết thúc ở 0:13, vượt thời lượng tệp \(0:12\)/);
  assert.match(r.stdout, /▲ mkv · 1 câu/);
  assert.match(r.stdout, /không đọc được thời lượng của tai-lieu\/.*b\.mkv/);
});

// ---------- verify: text là nguyên văn phụ đề ----------
test('verify: text khớp nguyên văn phụ đề (khác dấu câu, hoa thường vẫn khớp); sửa chữ thì có ▲; video/ không bao giờ bị đọc; từ vựng lấy từ phụ đề được nhận', () => {
  const { root } = tmpProject();
  const s = setup(root);
  assert.equal(s.cli(['dictation', 'import', s.id, s.media, s.sub]).status, 0);
  put(root, `tai-lieu/${s.id}/video/phim-lon.mkv`, Buffer.alloc(3 * 1024 * 1024, 7));
  const j = readJSON(s.file);
  j.dictations[0].segments[1].text = 'today i want to talk about three things';          // chỉ khác hoa thường, dấu câu: khớp
  j.dictations[0].segments[2].text = 'First, our sales figures for the last quarter.';    // đổi chữ (numbers → figures): ▲
  j.dictations[1].segments[0].text = 'Overall revenue grew by 12 percent.';              // 12 ≠ twelve: ▲
  j.vocab = [{ word: 'quarterly', pos: 'adj', meaning: 'hằng quý' }, { word: 'mentor', pos: 'n', meaning: 'người hướng dẫn' }, { word: 'blockchain', pos: 'n', meaning: 'chuỗi khối' }];
  fs.writeFileSync(s.file, JSON.stringify(j, null, 2));
  const r = s.cli(['verify', s.id]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const warn = r.stdout.split('\n').filter((l) => l.startsWith('▲'));
  assert.equal(warn.filter((l) => /bài chép/.test(l)).length, 2, r.stdout);
  assert.match(r.stdout, /▲ bài chép ct-team-meeting-1 câu 3: chữ của câu không có trong phụ đề gốc/);
  assert.match(r.stdout, /gần nhất, team-meeting\.srt: "[^"]*sales numbers/);
  assert.match(r.stdout, /▲ bài chép ct-team-meeting-2 câu 1: chữ của câu không có trong phụ đề gốc/);
  assert.match(r.stdout, /"text" phải là nguyên văn phụ đề/);
  assert.ok(!/bài chép ct-team-meeting-1 câu 2/.test(r.stdout), 'chỉ khác hoa thường, dấu câu thì khớp');
  assert.match(r.stdout, /▲ từ "blockchain": từ không có trong tài liệu/);
  assert.ok(!/từ "quarterly"|từ "mentor"/.test(r.stdout), 'từ có trong phụ đề được nhận');
  assert.ok(!/phim-lon/.test(r.stdout), 'thư mục video/ không phải nguồn chữ, không bị đọc');
  const js = JSON.parse(s.cli(['verify', s.id, '--json']).stdout);
  assert.deepEqual(js.sources, [`tai-lieu/${s.id}/phu-de/team-meeting.srt`]);
  assert.equal(js.flags.filter((f) => f.kind === 'provenance' && /bài chép/.test(f.where)).length, 2);
  assert.ok(js.flags.find((f) => /bài chép/.test(f.where)).path.startsWith('/dictations/'));
});

test('verify: không có phụ đề gốc (dán lời thoại với --no-copy, hoặc bài chép nhập tay) thì chỉ ghi chú, không báo lỗi', () => {
  const { root } = tmpProject();
  const s = setup(root, { sub: null });
  put(root, `tai-lieu/${s.id}/audio/a.wav`, wav(30));
  const j = readJSON(s.file);
  j.dictations = [{ id: 'tay', title: 'Bài nhập tay', source: 'tai-lieu', media: { path: `tai-lieu/${s.id}/audio/a.wav` }, segments: [{ start: 0, end: 5, text: 'Typed by hand.' }] }];
  fs.writeFileSync(s.file, JSON.stringify(j, null, 2));
  const r = s.cli(['verify', s.id, '--json']);
  assert.equal(r.status, 0, r.stdout);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.errors, []);
  assert.ok(out.info.some((x) => /chưa đối chiếu được "text" với phụ đề gốc/.test(x.why)), JSON.stringify(out.info));
});

// ---------- MCP ----------
function mcpClient(root, env = {}) {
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
  const req = (method, params = {}) => new Promise((res) => { const n = ++id; pend.set(n, res); p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`); });
  const call = async (name, args = {}) => (await req('tools/call', { name, arguments: args })).result;
  return { req, call, close: () => new Promise((r) => { p.on('exit', r); p.stdin.end(); }) };
}

test('MCP nhip_create_dictation: xem trước, tạo, chạy lại không trùng, chỉ nhận tệp trong inbox, tai-lieu; lời thoại dán; tuỳ chọn', { timeout: 120000 }, async () => {
  const { root } = tmpProject();
  const s = setup(root);
  const c = mcpClient(root);
  try {
    await c.req('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    const tools = (await c.req('tools/list')).result.tools;
    const tool = tools.find((t) => t.name === 'nhip_create_dictation');
    assert.ok(tool, 'có nhip_create_dictation');
    assert.deepEqual(tool.inputSchema.required, ['sessionId', 'media', 'subtitle']);
    assert.equal(tool.annotations.destructiveHint, false, 'không phải công cụ xoá');
    assert.ok(!tools.some((t) => /delete|xoa|remove/.test(t.name)));
    const before = fs.readFileSync(s.file, 'utf8');
    let r = await c.call('nhip_create_dictation', { sessionId: s.id, media: s.media, subtitle: s.sub, options: { dryRun: true } });
    assert.ok(!r.isError, r.content[0].text);
    assert.equal(JSON.parse(r.content[0].text).message, r.structuredContent.message, 'text là đúng JSON của structuredContent');
    assert.equal(r.structuredContent.dryRun, true);
    assert.deepEqual(r.structuredContent.groups.map((g) => g.id), ['ct-team-meeting-1', 'ct-team-meeting-2', 'ct-team-meeting-3']);
    assert.equal(fs.readFileSync(s.file, 'utf8'), before, 'dryRun không ghi gì');
    assert.ok(!fs.existsSync(path.join(root, 'tai-lieu')));

    r = await c.call('nhip_create_dictation', { sessionId: s.id, media: s.media, subtitle: s.sub, options: { group: 10, title: 'Họp quý' } });
    assert.ok(!r.isError, r.content[0].text);
    assert.deepEqual(r.structuredContent.added, ['ct-team-meeting-1', 'ct-team-meeting-2', 'ct-team-meeting-3']);
    assert.equal(r.structuredContent.subtitle.sentences, 25);
    assert.equal(r.structuredContent.media.path, `tai-lieu/${s.id}/audio/team-meeting.wav`);
    assert.ok(r.structuredContent.next.some((x) => /KHÔNG sửa text/.test(x)));
    assert.deepEqual(sjson(root, s.id).dictations.map((d) => d.title), ['Họp quý · phần 1/3', 'Họp quý · phần 2/3', 'Họp quý · phần 3/3']);
    const after = fs.readFileSync(s.file, 'utf8');
    r = await c.call('nhip_create_dictation', { sessionId: s.id, media: s.media, subtitle: s.sub, options: { group: 10 } });
    assert.ok(!r.isError, r.content[0].text);
    assert.deepEqual(r.structuredContent.added, [], 'chạy lại không tạo trùng');
    assert.equal(fs.readFileSync(s.file, 'utf8'), after);

    // Chỉ nhận tệp trong content/_inbox/ hoặc tai-lieu/; buổi phải có
    for (const bad of ['../x.wav', 'du-lieu/nhip.db', 'tools/content.mjs', 'C:/Windows/win.ini', '/etc/passwd', 'content/_inbox/khong-co.wav']) {
      r = await c.call('nhip_create_dictation', { sessionId: s.id, media: bad, subtitle: s.sub });
      assert.ok(r.isError, `từ chối media ${bad}`);
      r = await c.call('nhip_create_dictation', { sessionId: s.id, media: s.media, subtitle: bad });
      assert.ok(r.isError, `từ chối phụ đề ${bad}`);
    }
    assert.ok((await c.call('nhip_create_dictation', { sessionId: '2026-01-01-khong-co', media: s.media, subtitle: s.sub })).isError);
    assert.ok((await c.call('nhip_create_dictation', { sessionId: s.id, media: s.media, subtitle: { text: '   ' } })).isError, 'lời thoại trống');
    assert.ok((await c.call('nhip_create_dictation', { sessionId: s.id, media: s.media, subtitle: s.sub, options: { select: '9' } })).isError, '--select ngoài phạm vi');
    assert.deepEqual(idsOf(root, s.id), ['ct-team-meeting-1', 'ct-team-meeting-2', 'ct-team-meeting-3'], 'các lần lỗi không ghi gì');

    // Lời thoại dán vào (không có mốc), --offset âm, --select
    const t = setup(root, { date: '2026-10-03', sub: null, seconds: 40 });
    r = await c.call('nhip_create_dictation', { sessionId: t.id, media: t.media, subtitle: { text: 'Hello, and welcome. Today we are going to talk about travel plans.\nFirst, choose a destination.' } });
    assert.ok(!r.isError, r.content[0].text);
    assert.equal(sjson(root, t.id).dictations[0].segments[0].confidence, 0.3);
    const u = setup(root, { date: '2026-10-04' });
    r = await c.call('nhip_create_dictation', { sessionId: u.id, media: u.media, subtitle: u.sub, options: { group: 5, select: '2', offset: -0.4, slug: 'hop-quy' } });
    assert.ok(!r.isError, r.content[0].text);
    assert.deepEqual(r.structuredContent.added, ['ct-hop-quy-2']);
    assert.ok(Math.abs(sjson(root, u.id).dictations[0].segments[0].start - (1 + (TALK.slice(0, 5).reduce((n, x) => n + Math.max(1.5, x.length / 14) + 0.35, 0)) - 0.4)) < 0.01, 'mốc lệch -0,4 s');
  } finally { await c.close(); }
});

test('MCP nhip_save_draft: bài chép mới được thêm; bài đã có chỉ được bổ sung, không bao giờ đổi text, mốc, media', { timeout: 120000 }, async () => {
  const { root } = tmpProject();
  const s = setup(root);
  assert.equal(s.cli(['dictation', 'import', s.id, s.media, s.sub, '--group', '10']).status, 0);
  const c = mcpClient(root);
  try {
    await c.req('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    const before = sjson(root, s.id).dictations;
    const first = before[0];
    let r = await c.call('nhip_save_draft', {
      sessionId: s.id,
      dictations: [
        {
          id: first.id, title: 'Tiêu đề bị bỏ qua', summary: 'Cuộc họp quý: doanh số, văn phòng mới, đào tạo.', focus: [0, 2], tags: ['họp', 'công sở'], level: 'kho',
          media: { path: 'tai-lieu/khac.mp4' }, source: 'tts',
          segments: [{ note: 'quarterly = hằng quý' }, { text: 'Câu đã bị sửa lại.', note: 'giữ nguyên bản đã có' }, { start: 99, end: 100, text: first.segments[2].text, note: 'mốc không đổi' }],
        },
        { id: 'ct-giong-may', title: 'Câu giọng máy', source: 'tts', media: { tts: true }, segments: [{ text: 'Please read this sentence aloud.' }] },
      ],
    });
    assert.ok(!r.isError, r.content[0].text);
    assert.deepEqual(r.structuredContent.dictationsAdded, ['ct-giong-may']);
    assert.deepEqual(r.structuredContent.dictationsEnriched, [first.id]);
    assert.deepEqual(r.structuredContent.dictationTextKept, [`${first.id} câu 2`]);
    assert.match(r.structuredContent.message, /chép chính tả 1 mới \+ 1 bổ sung/);
    assert.match(r.structuredContent.message, /▲ 1 câu chép có "text" khác bản đã có/);
    let d = sjson(root, s.id).dictations;
    assert.equal(d.length, 4);
    const f = d[0];
    assert.equal(f.title, first.title, 'tiêu đề đã có giữ nguyên');
    assert.equal(f.source, 'tai-lieu');
    assert.deepEqual(f.media, first.media);
    assert.equal(f.summary, 'Cuộc họp quý: doanh số, văn phòng mới, đào tạo.');
    assert.deepEqual(f.focus, [0, 2]);
    assert.deepEqual(f.tags, ['họp', 'công sở']);
    assert.equal(f.level, first.level, 'level có sẵn (do import đặt) giữ nguyên');
    assert.deepEqual(f.segments.map((x) => x.text), first.segments.map((x) => x.text), 'text không đổi');
    assert.deepEqual(f.segments.map((x) => [x.start, x.end]), first.segments.map((x) => [x.start, x.end]), 'mốc không đổi');
    assert.deepEqual(f.segments.slice(0, 3).map((x) => x.note), ['quarterly = hằng quý', undefined, 'mốc không đổi'], 'câu gửi kèm text khác bản đã có thì bỏ cả chú giải');
    // Lần hai: không ghi đè phần đã có (summary, note)
    r = await c.call('nhip_save_draft', { sessionId: s.id, dictations: [{ id: first.id, summary: 'Tóm tắt khác.', segments: [{ note: 'Chú giải khác.' }] }] });
    assert.ok(!r.isError, r.content[0].text);
    assert.deepEqual(r.structuredContent.dictationsEnriched, []);
    d = sjson(root, s.id).dictations;
    assert.equal(d[0].summary, 'Cuộc họp quý: doanh số, văn phòng mới, đào tạo.');
    assert.equal(d[0].segments[0].note, 'quarterly = hằng quý');
    // Bài chép sai cấu trúc: không ghi gì
    const jsonBefore = fs.readFileSync(s.file, 'utf8');
    r = await c.call('nhip_save_draft', { sessionId: s.id, dictations: [{ id: 'hong', title: 'Hỏng', source: 'tai-lieu', segments: [{ start: 5, end: 2, text: 'Ngược mốc.' }] }] });
    assert.ok(r.isError, 'bài hỏng bị từ chối');
    assert.equal(fs.readFileSync(s.file, 'utf8'), jsonBefore, 'session.json giữ nguyên');
  } finally { await c.close(); }
});

test('MCP nhip_status: gói tệp chép chính tả trong inbox được nhận ra (kind, title) và gợi ý đúng công cụ', { timeout: 120000 }, async () => {
  const { root } = tmpProject();
  const dir = 'content/_inbox/2026-10-02';
  put(root, `${dir}/talk.mp4`, 'x');
  put(root, `${dir}/talk.srt`, srtOf(TALK.slice(0, 3)));
  put(root, `${dir}/_meta.json`, JSON.stringify({ date: '2026-10-02', files: [
    { name: 'talk.mp4', size: 1, note: 'Video buổi họp', kind: 'dictation', title: 'Họp quý' },
    { name: 'talk.srt', size: 10, note: '', kind: 'dictation', title: 'Họp quý' },
    { name: 'kind-la.bin', kind: 'Dictation!' },
  ] }));
  const st = JSON.parse(cliAt(root)(['status', '--json']).stdout);
  const f = st.inbox.files.find((x) => x.name.endsWith('talk.mp4'));
  assert.equal(f.kind, 'dictation');
  assert.equal(f.learnerTitle, 'Họp quý');
  assert.equal(f.learnerNote, 'Video buổi họp');
  assert.match(cliAt(root)(['status']).stdout, /gói chép chính tả "Họp quý"/);
  const c = mcpClient(root);
  try {
    await c.req('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    const r = await c.call('nhip_status');
    assert.ok(!r.isError, r.content[0].text);
    assert.ok(r.structuredContent.next.some((x) => /nhip_create_dictation/.test(x) && /gói chép chính tả/.test(x)), JSON.stringify(r.structuredContent.next));
    assert.ok(!r.structuredContent.next.some((x) => /them_bai_hoc/.test(x)), 'chỉ có gói chép chính tả: không gợi ý quy trình thêm bài học');
  } finally { await c.close(); }
});

// ---------- Máy chủ cục bộ: kind, title của gói tệp ----------
let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const srv = sqliteOk ? await import('../server.mjs') : null;
const freePort = () => new Promise((r) => { const probe = net.createServer(); probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => r(p)); }); });

test('Máy chủ: POST /api/inbox và tải chia khúc ghi kind, title vào _meta.json; GET /api/inbox trả lại', { skip: sqliteOk ? false : 'Node chưa có node:sqlite' }, async () => {
  const { dir, root } = tmpProject();
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  const port = await freePort();
  const home = path.join(dir, 'khong-co');
  const app = await srv.createServer({ root, dataDir: path.join(dir, 'du-lieu'), port, log: () => {}, setupEnv: { env: { APPDATA: home, LOCALAPPDATA: home }, home } });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  try {
    const base = `http://127.0.0.1:${port}`;
    const page = await fetch(`${base}/`);
    const cookie = (page.headers.get('set-cookie') || '').split(';')[0];
    await page.text();
    const W = { Cookie: cookie, 'X-Nhip': '1' };
    let r = await fetch(`${base}/api/inbox?${new URLSearchParams({ date: '2026-10-02', name: 'talk.mp4', note: 'Video buổi họp', kind: 'dictation', title: '  Họp   quý  ' })}`, { method: 'POST', headers: { ...W, 'Content-Type': 'video/mp4' }, body: Buffer.from('video') });
    assert.equal(r.status, 200, await r.text());
    // Tệp thứ hai qua phiên chia khúc: cùng kind, title
    const sub = Buffer.from(srtOf(TALK.slice(0, 3)));
    r = await fetch(`${base}/api/upload`, { method: 'POST', headers: { ...W, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'talk.srt', size: sub.length, type: 'application/x-subrip', target: 'inbox', date: '2026-10-02', note: '', kind: 'dictation', title: 'Họp quý' }) });
    assert.equal(r.status, 201);
    const { id } = await r.json();
    r = await fetch(`${base}/api/upload/${id}`, { method: 'PATCH', headers: { ...W, 'Upload-Offset': '0', 'Content-Type': 'application/offset+octet-stream' }, body: sub });
    assert.equal(r.status, 204);
    r = await fetch(`${base}/api/upload/${id}/finish`, { method: 'POST', headers: W });
    assert.equal(r.status, 200, await r.text());
    // Loại không hợp lệ không được lưu; tệp thường không có kind
    r = await fetch(`${base}/api/inbox?${new URLSearchParams({ date: '2026-10-02', name: 'khac.txt', kind: 'Dictation!', title: '' })}`, { method: 'POST', headers: { ...W, 'Content-Type': 'text/plain' }, body: 'x' });
    assert.equal(r.status, 200);
    const meta = readJSON(path.join(root, 'content', '_inbox', '2026-10-02', '_meta.json'));
    assert.equal(meta.date, '2026-10-02');
    assert.deepEqual(meta.files.map((f) => [f.name, f.kind, f.title, f.note]), [['talk.mp4', 'dictation', 'Họp quý', 'Video buổi họp'], ['talk.srt', 'dictation', 'Họp quý', ''], ['khac.txt', undefined, undefined, '']]);
    r = await fetch(`${base}/api/inbox`, { headers: { Cookie: cookie } });
    assert.equal(r.status, 200);
    const list = await r.json();
    const row = (n) => list.files.find((x) => x.name.endsWith(n));
    assert.deepEqual([row('talk.mp4').kind, row('talk.mp4').title, row('talk.mp4').note], ['dictation', 'Họp quý', 'Video buổi họp']);
    assert.deepEqual([row('talk.srt').kind, row('talk.srt').title], ['dictation', 'Họp quý']);
    assert.deepEqual([row('khac.txt').kind, row('khac.txt').title], ['', '']);
  } finally { await app.close(); }
});

// ---------- .gitignore, gói Windows ----------
test('.gitignore chặn tai-lieu/**/video/; gói Windows không bao giờ mang video, phụ đề, tệp inbox', () => {
  assert.match(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8'), /^tai-lieu\/\*\*\/video\/$/m);
  const dir = tmpDir('nhip-pkg-ct-');
  made.push(dir);
  for (const f of ['index.html', 'js/app.js', 'tools/content.mjs', 'content/schema/session.schema.json', 'tai-lieu/README.md', 'content/_inbox/README.md']) put(dir, f, 'x');
  const bad = ['tai-lieu/2026-10-02-x/video/clip.mp4', 'tai-lieu/2026-10-02-x/phu-de/talk.srt', 'tai-lieu/2026-10-02-x/audio/a.wav', 'content/_inbox/2026-10-02/clip.mp4', 'content/_inbox/2026-10-02/_meta.json', 'content/sessions/2026-10-02-x/session.json'];
  for (const f of bad) put(dir, f, 'x');
  const names = collect(dir);
  for (const f of bad) assert.ok(!names.includes(f), f);
  for (const f of ['index.html', 'tai-lieu/README.md', 'content/_inbox/README.md']) assert.ok(names.includes(f), f);
  assert.ok(assertClean(names));
  for (const f of bad.slice(0, 5)) assert.throws(() => assertClean(['index.html', f]), /riêng tư/, f);
  const real = collect(ROOT);
  assert.ok(real.every((n) => !/^(tai-lieu|content\/_inbox|content\/sessions)\//.test(n) || /\/README\.md$/.test(n)), 'gói thật chỉ có README giữ chỗ');
});

// ---------- Không gọi mạng ----------
test('Không gọi mạng: import, check, verify và MCP chạy với fetch, http, https, net, dns giả (ghi lại mọi lần gọi)', { timeout: 120000 }, async () => {
  const { dir, root } = tmpProject();
  const log = path.join(dir, 'mang.log');
  const preload = put(dir, 'khong-mang.mjs', [
    "import fs from 'node:fs'; import http from 'node:http'; import https from 'node:https'; import net from 'node:net'; import tls from 'node:tls'; import dns from 'node:dns'; import dgram from 'node:dgram';",
    'const hit = (what) => { fs.appendFileSync(process.env.NET_LOG, `${what}\\n`); throw new Error(`gọi mạng: ${what}`); };',
    'globalThis.fetch = (...a) => hit(`fetch ${String(a[0])}`);',
    "for (const [m, n] of [[http, 'http'], [https, 'https']]) for (const k of ['request', 'get']) m[k] = () => hit(`${n}.${k}`);",
    "net.connect = net.createConnection = () => hit('net.connect'); net.Socket.prototype.connect = () => hit('socket.connect'); tls.connect = () => hit('tls.connect');",
    "for (const k of ['lookup', 'resolve', 'resolve4', 'resolve6']) dns[k] = () => hit(`dns.${k}`);",
    "dgram.createSocket = () => hit('dgram');",
    '',
  ].join('\n'));
  const env = { NET_LOG: log, NODE_OPTIONS: `--import=${pathToFileURL(preload).href}` };
  // Thử chính bộ chặn: một lần gọi mạng giả phải ghi được vào nhật ký
  const probe = spawnSync(process.execPath, ['-e', "try { fetch('http://127.0.0.1:9/'); } catch { /* bộ chặn ném lỗi */ }"], { env: { ...process.env, ...env }, encoding: 'utf8' });
  assert.equal(probe.status, 0, probe.stderr);
  assert.match(fs.readFileSync(log, 'utf8'), /fetch http:\/\/127\.0\.0\.1:9/, 'bộ chặn mạng hoạt động');
  fs.rmSync(log);
  const s = setup(root);
  const run = (args, opts = {}) => { const r = s.cli(args, { env, ...opts }); assert.equal(r.status, 0, `${args.join(' ')}: ${r.stdout}${r.stderr}`); return r; };
  run(['dictation', 'import', s.id, s.media, s.sub, '--dry-run']);
  run(['dictation', 'import', s.id, s.media, s.sub]);
  run(['dictation', 'check', s.id]);
  run(['verify', s.id]);
  run(['status']);
  const c = mcpClient(root, env);
  try {
    await c.req('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    const t = setup(root, { date: '2026-10-03' });
    const r = await c.call('nhip_create_dictation', { sessionId: t.id, media: t.media, subtitle: t.sub });
    assert.ok(!r.isError, r.content[0].text);
  } finally { await c.close(); }
  assert.ok(!fs.existsSync(log), `không có lần gọi mạng nào${fs.existsSync(log) ? `: ${fs.readFileSync(log, 'utf8')}` : ''}`);
  // Mã nguồn mới cũng không chứa lời gọi mạng
  for (const f of ['js/domain/subtitles.js', 'tools/lib/dictation.mjs']) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), 'utf8'), /\bfetch\s*\(|XMLHttpRequest|https?\.request|WebSocket|navigator\.sendBeacon/, `${f} không gọi mạng`);
});

// ---------- Trang #/dictation/new và trình phát video (vm, không có DOM thật) ----------
const PAGE_FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js', 'js/core/upload.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js',
  'js/domain/seed.js', 'js/domain/dictation-engine.js', 'js/domain/subtitles.js',
  'js/features/shared/views.js', 'js/features/session/dictation.js', 'js/features/dictation.js', 'js/features/dictation-new.js',
];
const blobs = [];
class FakeBlob { constructor(parts, o = {}) { this.parts = parts; this.type = o.type || ''; blobs.push(this); } }
function fakeDocument() {
  const made = [];
  const create = (tag) => {
    const e = {
      tagName: String(tag).toUpperCase(), children: [], attrs: {}, listeners: {}, style: {}, paused: true, currentTime: 0, src: '', preload: '', className: '',
      setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; if (k === 'src') this.src = ''; }, load() {}, remove() { this.removed = true; },
      appendChild(c) { this.children.push(c); c.parentNode = this; return c; }, addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }, removeEventListener() {},
      play: async () => {}, pause() {}, canPlayType: () => 'maybe',
    };
    if (e.tagName === 'TRACK') e.track = { mode: 'disabled' };
    made.push(e);
    return e;
  };
  return { createElement: create, made, addEventListener() {}, removeEventListener() {}, querySelector: () => null };
}
/** Nạp ứng dụng trong vm: protocol 'file:' (index.html) hoặc 'http:' (máy chủ); fetch giả ghi lại mọi lần gọi. */
function loadWizard({ protocol = 'file:' } = {}) {
  const fetched = [], revoked = [];
  const document = fakeDocument();
  class FakeURL extends URL { static createObjectURL(b) { return `blob:fake/${blobs.indexOf(b)}`; } static revokeObjectURL(u) { revoked.push(u); } }
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URLSearchParams, setTimeout, clearTimeout, Blob: FakeBlob, URL: FakeURL, document, Uint8Array, Float32Array,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { hash: '', protocol },
    fetch: (u) => { fetched.push(String(u)); return Promise.reject(new Error('không được fetch')); },
  });
  for (const f of PAGE_FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const T = window.TA;
  const toasts = [];
  T.ui = { toast: (m) => toasts.push(m), announce() {}, confirm: async () => true };
  const state = T.store.defaults();
  T.store.get = () => state;
  T.store.update = (fn) => fn(state);
  return { T, state, fetched, revoked, toasts, document, ctx, window };
}
const stripTags = (s) => String(s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const fileLike = (name, data, type = '') => {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
  return { name, size: buf.length, type, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) };
};
const plainJ = (o) => JSON.parse(JSON.stringify(o));

test('Trang #/dictation/new đứng trước #/dictation/:id; có nút vào từ danh sách bài chép và tab buổi học', () => {
  const { T, state } = loadWizard();
  const pages = T.registry.pages();
  const match = (p) => pages.find((x) => x.path && new RegExp(`^${x.path.replace(/\/:([\w]+)/g, '/([^/]+)')}/?$`).test(p));
  assert.equal(match('/dictation/new').id, 'dictation-new');
  assert.equal(match('/dictation/d_abc123').id, 'dictation');
  assert.equal(match('/dictation').id, 'dictations');
  const hub = stripTags(pages.find((p) => p.id === 'dictations').render({ state, params: {}, query: {} }));
  assert.match(hub, /Có video hoặc âm thanh/);
  assert.match(String(pages.find((p) => p.id === 'dictations').render({ state, params: {}, query: {} })), /href="#\/dictation\/new"/);
  const ses = T.sessions.create(state, { date: '2026-10-09', title: 'Part 3: Chép chính tả' });
  const tab = T.registry.sessionSections().find((x) => x.id === 'dictation');
  assert.match(String(tab.render({ state, session: ses })), new RegExp(`href="#/dictation/new\\?session=${ses.id}"`));
  assert.ok(T.registry.commands().some((c) => c.id === 'dictation-new'), 'có lệnh trong bảng lệnh');
});

test('Trang #/dictation/new (vm, mở bằng index.html): chọn tệp, nhận SRT, tách nhóm, chọn nhóm, sửa chữ, tạo đúng số bài vào IndexedDB; không fetch', async () => {
  const { T, state, fetched, toasts, ctx } = loadWizard();
  const N = T.dictationNew;
  const page = T.registry.pages().find((p) => p.id === 'dictation-new');
  const stored = [];
  N.deps.probe = async () => ({ duration: 120, width: 640, height: 360, canPlay: 'maybe' });
  N.deps.filesAvailable = async () => true;
  N.deps.putFile = async (f) => { const meta = { id: `file_t${stored.length + 1}`, name: f.name }; stored.push(meta); return meta; };
  N.deps.removeFile = async () => { throw new Error('không được xoá tệp khi tạo thành công'); };
  const c = { params: {}, query: {}, get state() { return state; } };

  // Bước 1: tệp phương tiện
  let out = stripTags(page.render(c));
  assert.match(out, /1\. Chọn video hoặc âm thanh/);
  assert.match(out, /Khi bạn bấm Tạo bài, tệp được lưu trong trình duyệt \(IndexedDB\)/);
  assert.match(String(page.render(c)), /data-media-input/);
  assert.equal(N.go(2), false, 'chưa có tệp thì chưa sang bước 2');
  assert.equal(await N.setMedia(fileLike('clip.avi', 'x', 'video/x-msvideo')), false);
  assert.match(N.state().mediaError, /Chưa hỗ trợ tệp \.avi/);
  assert.match(stripTags(page.render(c)), /Chưa hỗ trợ tệp \.avi.*MP4 \(H\.264 \+ AAC\)/);
  assert.equal(await N.setMedia(fileLike('Team Meeting.mp4', Buffer.alloc(5000), 'video/mp4')), true);
  assert.equal(N.state().mediaError, '');
  assert.equal(N.state().media.kind, 'video');
  out = stripTags(page.render(c));
  assert.match(out, /Team Meeting\.mp4/);
  assert.match(out, /Có thể phát được/);
  assert.match(out, /2 phút 0 giây/);

  // Bước 2: phụ đề SRT
  assert.equal(N.go(2), true);
  assert.match(stripTags(page.render(c)), /2\. Phụ đề hoặc lời thoại/);
  assert.equal(N.go(3), false, 'chưa có phụ đề thì chưa sang bước 3');
  assert.equal(await N.setSubtitleFile(fileLike('team-meeting.srt', srtOf(TALK), 'application/x-subrip')), true);
  out = stripTags(page.render(c));
  assert.match(out, /Đã nhận: SubRip \(\.srt\) · UTF-8 · 25 cue → 25 câu trong 3 nhóm/);
  assert.match(out, /Bỏ thẻ âm thanh/);
  assert.match(out, /Good morning, everyone, and welcome to the quarterly planning meeting\./, 'xem trước cue');
  assert.equal((String(page.render(c)).match(/<tr><td class="num nowrap">/g) || []).length, 10, 'xem trước 10 cue đầu');
  assert.equal(N.state().title, 'Team meeting');
  N.setOptions({ group: 5 });
  assert.equal(N.state().analysis.sets.length, 5);
  N.setOptions({ group: 10 });
  assert.equal(N.state().analysis.sets.length, 3);
  N.setOptions({ merge: false });
  assert.equal(N.state().analysis.segments.length, 25, 'mỗi cue một câu');
  N.setOptions({ merge: true, offset: '-0,4' });
  assert.equal(N.state().opts.offset, -0.4);
  assert.ok(Math.abs(N.state().analysis.segments[0].start - 0.6) < 1e-9, 'lệch -0,4 s');
  N.setOptions({ offset: 0 });

  // Bước 3: chọn nhóm, nghe, sửa chữ
  assert.equal(N.go(3), true);
  out = stripTags(page.render(c));
  assert.match(out, /3\. Chọn đoạn muốn chép/);
  assert.match(out, /25 câu trong 3 nhóm/);
  assert.match(out, /Phần 1 · 0:01–/);
  assert.match(out, /Phần 3 · /);
  assert.match(out, /Tiếp: đặt tên \(3 nhóm\)/);
  N.pickGroup(2, false);
  assert.match(stripTags(page.render(c)), /Tiếp: đặt tên \(2 nhóm\)/);
  N.state().open.add(1);
  const opened = String(page.render(c));
  assert.match(stripTags(opened), /Good morning, everyone, and welcome to the quarterly planning meeting\./, 'nhóm mở ra thì hiện câu');
  assert.match(opened, /data-play-sent="1:0"/);
  assert.match(opened, /data-edit-sent="1:0"/);
  N.editText('Good morning, everyone, and welcome to the quarterly planning meeting.', 'Good morning everyone, welcome to the quarterly planning meeting.');
  assert.match(stripTags(page.render(c)), /đã sửa chữ/);
  const plan = N.plan();
  assert.deepEqual(plainJ(plan.map((p) => p.k)), [1, 3]);
  assert.deepEqual(plainJ(plan[0].overrides), { 0: { text: 'Good morning everyone, welcome to the quarterly planning meeting.' } });
  assert.equal(plan[0].segments[0].text, 'Good morning, everyone, and welcome to the quarterly planning meeting.', 'text gốc không đổi');

  // Bước 4: tạo
  assert.equal(N.go(4), true);
  N.state().title = 'Họp quý';
  out = stripTags(page.render(c));
  assert.match(out, /4\. Đặt tên và tạo bài/);
  assert.match(out, /Sẽ tạo 2 bài chép \(\d+ câu\) từ Team Meeting\.mp4 ?, 1 câu có chữ bạn sửa/);
  assert.doesNotMatch(out, /Nhờ trợ lý làm giàu/, 'mở bằng index.html không có nút gửi cho trợ lý');
  const ses = T.sessions.create(state, { date: '2026-10-02', title: 'Buổi chép video' });
  N.state().sessionId = ses.id;
  const made = await N.create();
  assert.equal(made.length, 2);
  assert.equal(stored.length, 1, 'tệp phương tiện chỉ lưu một lần');
  assert.equal(state.dictations.length, 2);
  const [d1, d3] = state.dictations;
  assert.deepEqual([d1.title, d3.title], ['Họp quý · phần 1/3', 'Họp quý · phần 3/3']);
  for (const d of state.dictations) {
    assert.deepEqual([d.source.kind, d.media.kind, d.media.fileId, d.sessionId], ['file', 'video', 'file_t1', ses.id]);
    assert.ok(['de', 'vua', 'kho'].includes(d.level));
    d.segments.forEach((s) => { assert.ok(s.start < s.end); assert.ok(s.confidence > 0); });
  }
  assert.deepEqual(plainJ(d1.segments.map((s) => s.text)), TALK.slice(0, d1.segments.length), 'text là nguyên văn phụ đề');
  assert.deepEqual(plainJ(d1.overrides), { 0: { text: 'Good morning everyone, welcome to the quarterly planning meeting.' } });
  assert.equal(d3.segments.at(-1).text, TALK.at(-1));
  assert.equal(N.state().media, null, 'tạo xong thì trang về trạng thái đầu');
  assert.equal(ctx.location.hash, `/dictation/${d1.id}`, 'mở bài đầu tiên');
  assert.match(toasts.at(-1), /Đã tạo 2 bài chép chính tả/);
  assert.deepEqual([d1.cluster.id, d1.cluster.title, d1.cluster.pos, d3.cluster.pos], [d3.cluster.id, 'Họp quý', 0, 1], 'mặc định: các nhóm vào chung một cụm');
  assert.equal(fetched.length, 0, 'mở bằng index.html: không fetch ở bất kỳ bước nào');
  const idb = T.sessions.dictationsOf(state, ses);
  assert.equal(idb.length, 2, 'bài gắn vào buổi học hiện ở tab Chép chính tả');
});

test('Trang #/dictation/new, bước 3: cờ của câu hiện bằng chữ tiếng Việt của TA.subtitles.FLAG_TEXT, không hiện mã tiếng Anh (overlap, nonenglish…)', async () => {
  const { T } = loadWizard();
  const N = T.dictationNew;
  const page = T.registry.pages().find((p) => p.id === 'dictation-new');
  const c = { params: {}, query: {}, state: T.store.get() };
  N.deps.probe = async () => ({ duration: 60, width: 0, canPlay: 'probably' });
  assert.equal(await N.setMedia(fileLike('talk.mp3', Buffer.alloc(100), 'audio/mpeg')), true);
  const srt = srtOf([
    [0, 5, 'First part of the story goes here today.'],
    [3, 7, 'Second part continues right after that.'],            // chồng lấn cue trước: overlap
    [8, 12, 'Me gusta mucho esta canción de la banda.'],           // không phải tiếng Anh: nonenglish
    [13, 18, 'And this one is plain English with no problem.'],    // không cờ
  ]);
  assert.equal(await N.setSubtitleFile(fileLike('talk.srt', srt)), true);
  N.go(2);
  assert.equal(N.go(3), true);
  const segs = N.state().analysis.segments;
  assert.deepEqual(plainJ(segs.map((s) => s.flags || [])), [[], ['overlap'], ['nonenglish'], []]);
  for (const set of N.state().analysis.sets) N.state().open.add(set.k);
  const F = T.subtitles.FLAG_TEXT;
  const html = String(page.render(c));
  const chips = [...html.matchAll(/<span class="chip chip--warn xs dict-new__flag">([^<]*)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(chips, [F.overlap, F.nonenglish], 'mỗi cờ một chip, chữ tiếng Việt');
  assert.match(F.overlap, /chồng lấn/);
  assert.match(F.nonenglish, /không phải tiếng Anh/);
  for (const code of ['overlap', 'nonenglish', 'slow', 'long', 'lowconf', 'inaudible', 'badtime']) {
    assert.doesNotMatch(html, new RegExp(`<span class="chip[^"]*">${code}</span>`), `không hiện mã cờ "${code}"`);
  }
  assert.doesNotMatch(html, /dict-new__flag"[^>]*title=/, 'chữ đã hiện đủ nên không cần title');
  assert.ok(stripTags(html).includes('2 cờ cần xem'), 'dòng tổng kết vẫn đếm cờ');
  assert.match(read(ROOT, 'css/dictation.css'), /\.dict-new__flag \{[^}]*white-space: normal/, 'chip cờ được xuống dòng (chữ dài hơn một dòng)');
});

test('Trang #/dictation/new: dán lời thoại (YouTube transcript, chữ thường cần thời lượng), MicroDVD cần fps, mã hoá cũ, lỗi rõ ràng', async () => {
  const { T } = loadWizard();
  const N = T.dictationNew;
  const page = T.registry.pages().find((p) => p.id === 'dictation-new');
  const c = { params: {}, query: {}, state: T.store.get() };
  N.deps.probe = async () => ({ duration: 90, width: 0, canPlay: 'probably' });
  assert.equal(await N.setMedia(fileLike('talk.mp3', Buffer.alloc(100), 'audio/mpeg')), true);
  assert.equal(N.state().media.kind, 'audio');
  // Bảng "Show transcript" của YouTube
  assert.equal(N.setSubtitleText('0:01 Hello and welcome everyone.\n0:05 Today we talk about travel plans for the summer.\n0:11 First choose a destination.\n0:16 Then book the flights early.'), true);
  N.go(2);
  assert.match(stripTags(page.render(c)), /Đã nhận: Bảng "Show transcript" của YouTube|Đã nhận: .*YouTube/);
  assert.equal(N.state().analysis.segments.length, 4);
  // Lời thoại thường: chia theo thời lượng tệp, độ tin cậy 0,3
  assert.equal(N.setSubtitleText('Hello and welcome everyone.\nToday we talk about travel plans for the summer.\nFirst choose a destination.'), true);
  assert.deepEqual(plainJ(N.state().analysis.segments.map((s) => s.confidence)), [0.3, 0.3, 0.3]);
  assert.ok(N.state().analysis.segments.at(-1).end <= 90 + 1e-6);
  assert.match(stripTags(page.render(c)), /Lời thoại không có mốc thời gian: chia theo độ dài chữ/);
  // Không đọc được thời lượng thì không chia được
  N.state().media.duration = null;
  N.analyze();
  assert.equal(N.state().analysis, null);
  assert.match(N.state().subError, /cần biết thời lượng của tệp phương tiện/);
  assert.equal(N.go(3), false);
  N.state().media.duration = 90;
  // Ô trống, định dạng lạ, MicroDVD
  assert.equal(N.setSubtitleText('   '), false);
  assert.match(N.state().subError, /Chưa có chữ nào/);
  assert.equal(await N.setSubtitleFile(fileLike('x.bin', Buffer.from([0, 1, 2, 0, 255, 254, 0, 9, 9, 0, 0, 0]))), false);
  assert.match(N.state().subError, /x\.bin/);
  assert.equal(await N.setSubtitleFile(fileLike('p.sub', '{25}{100}Good morning, everyone.\n{125}{200}Welcome to the meeting today.\n{225}{300}Please take a seat.\n')), false);
  assert.match(N.state().subError, /số khung hình\/giây/);
  assert.match(String(page.render(c)), /name="fps"/, 'hiện ô số khung hình/giây');
  N.setOptions({ fps: '25' });
  assert.equal(N.state().subError, '');
  assert.deepEqual(plainJ(N.state().analysis.segments.map((s) => [s.start, s.end])), [[1, 4], [5, 8], [9, 12]]);
  // Mã hoá cũ: chọn lại bảng mã
  assert.equal(await N.setSubtitleFile(fileLike('w.srt', Buffer.from('1\n00:00:01,000 --> 00:00:04,000\nIt\x92s a \x93good\x94 plan for everyone\x85\n', 'latin1'))), true);
  assert.equal(N.state().analysis.segments[0].text, 'It’s a “good” plan for everyone…');
  assert.match(stripTags(page.render(c)), /Windows-1252/);
});

test('Trang #/dictation/new (vm, mở bằng Nhip.cmd): tệp vào kho tệp của máy chủ, nhờ trợ lý làm giàu chép vào hộp thư với kind, title; lỗi không để lại tệp mồ côi', async () => {
  const { T, state, fetched } = loadWizard({ protocol: 'http:' });
  const N = T.dictationNew;
  const page = T.registry.pages().find((p) => p.id === 'dictation-new');
  const sent = [];
  N.deps.server = () => true;
  N.deps.probe = async () => ({ duration: 120, width: 1280, canPlay: 'probably' });
  N.deps.upload = async (f, o) => { sent.push({ name: f.name, size: f.size, text: f.text, ...o }); return { ok: true, id: o.id || null }; };
  const removed = [];
  N.deps.removeFile = async (id) => { removed.push(id); };
  const c = { params: {}, query: {}, get state() { return state; } };
  await N.setMedia(fileLike('Team Meeting.mkv', Buffer.alloc(2000), 'video/x-matroska'));
  await N.setSubtitleFile(fileLike('team.srt', srtOf(TALK)));
  N.go(4);
  N.state().title = 'Họp quý';
  let out = stripTags(page.render(c));
  assert.match(out, /Nhờ trợ lý làm giàu/);
  assert.match(out, /Gửi video, phụ đề cho trợ lý/);
  const inbox = await N.sendToAssistant();
  assert.deepEqual(sent.map((s) => s.name), ['Team Meeting.mkv', 'team.srt', 'hop-quy-cau.json']);
  for (const s of sent) assert.deepEqual([s.target, s.kind, s.title, s.date], ['inbox', 'dictation', 'Họp quý', T.util.todayISO()]);
  assert.match(sent[0].note, /Bài chép chính tả "Họp quý": 3 nhóm \(25 câu\)/);
  const manifest = JSON.parse(sent[2].text);
  assert.equal(manifest.groups.length, 3);
  assert.equal(manifest.groups[0].sentences[0].text, TALK[0]);
  assert.match(inbox.prompt, /content\/_inbox\/.*docs\/agent\/chep-chinh-ta\.md/);
  assert.match(inbox.prompt, /không sửa/);
  out = stripTags(page.render(c));
  assert.match(out, /Đã gửi 3 tệp vào content\/_inbox\//);
  assert.match(out, /Sao chép lời nhắn/);
  assert.equal(state.dictations.length, 0, 'gửi cho trợ lý không tạo bài trong ứng dụng');
  assert.equal(fetched.length, 0, 'không gọi fetch trực tiếp: gửi tệp qua TA.upload');
  sent.length = 0;

  // Tạo bài: tệp vào kho tệp của máy chủ với id mới (target files), bài trỏ tới id đó
  const made = await N.create();
  assert.equal(made.length, 3);
  assert.deepEqual(sent.map((s) => [s.name, s.target]), [['Team Meeting.mkv', 'files']]);
  assert.match(sent[0].id, /^file_/);
  assert.ok(made.every((d) => d.media.fileId === sent[0].id && d.media.kind === 'video'));
  assert.deepEqual(removed, []);

  // Gửi hỏng: không tạo bài nào
  state.dictations.length = 0;
  await N.setMedia(fileLike('b.mp4', Buffer.alloc(100), 'video/mp4'));
  await N.setSubtitleFile(fileLike('b.srt', srtOf(TALK.slice(0, 8))));
  N.go(4);
  N.deps.upload = async () => { throw new Error('ổ đĩa đầy'); };
  assert.equal(await N.create(), null);
  assert.match(N.state().error, /Không tạo được bài: ổ đĩa đầy/);
  assert.equal(state.dictations.length, 0);
  assert.equal(N.state().busy, null);
  // Lưu xong mà ghi bài hỏng: tệp vừa gửi bị gỡ
  N.deps.upload = async (f, o) => ({ ok: true, id: o.id });
  const real = T.store.update;
  T.store.update = () => { throw new Error('bộ nhớ đầy'); };
  assert.equal(await N.create(), null);
  T.store.update = real;
  assert.equal(removed.length, 1, 'dọn tệp đã gửi khi không tạo được bài');
  assert.match(removed[0], /^file_/);
});

test('Trang #/dictation/new: cả video trong 1 bài thì câu đánh số liền, mỗi nhóm một phần; bỏ chọn cụm thì các bài rời', async () => {
  const { T, state } = loadWizard();
  const N = T.dictationNew;
  const page = T.registry.pages().find((p) => p.id === 'dictation-new');
  N.deps.probe = async () => ({ duration: 120, width: 640, height: 360, canPlay: 'maybe' });
  N.deps.filesAvailable = async () => true;
  N.deps.putFile = async (f) => ({ id: 'file_t1', name: f.name });
  const ready = async () => { await N.setMedia(fileLike('Hop.mp4', Buffer.alloc(100), 'video/mp4')); await N.setSubtitleFile(fileLike('hop.srt', srtOf(TALK))); N.go(4); };
  const show = () => stripTags(page.render({ params: {}, query: {}, state }));
  await ready();
  assert.match(show(), /Tạo cụm cho các nhóm đã chọn/);
  assert.match(show(), /Cả video trong 1 bài/);
  N.editText(TALK[12], 'Sửa câu 13.');
  N.state().oneLesson = true;
  assert.match(show(), /Sẽ tạo 1 bài chép \(25 câu\)/);
  const [one] = await N.create();
  assert.equal(state.dictations.length, 1);
  assert.deepEqual(plainJ(one.segments.map((s) => s.i)), TALK.map((_, i) => i));
  assert.deepEqual(plainJ(one.segments.map((s) => s.text)), TALK);
  assert.deepEqual(plainJ(one.overrides), { 12: { text: 'Sửa câu 13.' } });
  assert.equal(one.chapters.length, 3);
  assert.equal(T.dictations.split(state, one.id).length, 3);
  state.dictations.length = 0;
  await ready();
  N.state().cluster = false;
  const loose = await N.create();
  assert.deepEqual([loose.length, loose.some((d) => d.cluster)], [3, false]);
});

test('Trang #/dictation/new (Nhip.cmd): video gửi dở được máy chủ giữ thì gửi tiếp: bài trỏ tới id máy chủ trả về (id của lần gửi đầu), người học thấy thông báo tiếp tục từ bao nhiêu phần trăm', async () => {
  const { T, state, toasts } = loadWizard({ protocol: 'http:' });
  const N = T.dictationNew;
  N.deps.server = () => true;
  N.deps.probe = async () => ({ duration: 120, width: 1280, canPlay: 'probably' });
  const calls = [];
  // TA.upload.send khi còn phiên dở: onResume báo chỗ gửi tiếp, kết quả mang id đã khai ở lần gửi đầu (không phải id vừa sinh)
  N.deps.upload = async (f, o) => { calls.push({ name: f.name, ...o }); o.onProgress(0, 10); o.onResume(5, 10); o.onProgress(10, 10); return { ok: true, id: 'file_lan_dau', size: 10 }; };
  N.deps.removeFile = async () => { throw new Error('không được xoá tệp khi tạo thành công'); };
  await N.setMedia(fileLike('Họp quý.mp4', Buffer.alloc(100), 'video/mp4'));
  await N.setSubtitleFile(fileLike('hop.srt', srtOf(TALK)));
  N.go(4);
  const made = await N.create();
  assert.equal(made.length, 3);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].target, 'files');
  assert.notEqual(calls[0].id, 'file_lan_dau', 'id mới sinh ở lần chọn lại khác id của phiên dở');
  assert.ok(made.every((d) => d.media.fileId === 'file_lan_dau'), 'bài trỏ tới id máy chủ trả về');
  assert.equal(state.dictations.length, 3);
  assert.ok(toasts.includes('Tiếp tục gửi "Họp quý.mp4" từ 50%: phần đã gửi lần trước được giữ lại'), JSON.stringify(toasts));
});

test('Trình phát (vm): bài có fileId phát qua /api/files/<id> (máy chủ) hoặc URL blob IndexedDB; video preload=metadata, không #t=; revoke khi rời; ẩn hình, phụ đề, lệch mốc, xoá bài', async () => {
  const { T, state, revoked, document, toasts } = loadWizard({ protocol: 'http:' });
  const P = T.dictationPage;
  const mk = (media) => T.dictations.add(state, {
    title: 'Bài từ video', source: { kind: 'file' }, media, segments: [{ start: 1, end: 3.5, text: 'Hello there, everyone.' }, { start: 4, end: 7, text: 'Welcome to the show.' }, { start: 7.5, end: 10, text: 'Please sit down.' }],
  });
  // Máy chủ: /api/files/<id>
  T.storage.mode = 'server';
  const a = mk({ kind: 'video', fileId: 'file_abc' });
  assert.equal(P.playable(a), true);
  const el = P.player.ensure(a);
  assert.equal(el.tagName, 'VIDEO');
  assert.equal(el.preload, 'metadata');
  assert.equal(await P.player.ready, true);
  assert.equal(el.src, '/api/files/file_abc');
  assert.ok(!/#t=/.test(el.src));
  assert.equal(P.player.ensure(a), el, 'dùng lại phần tử');
  P.player.dispose();
  assert.equal(el.removed, true);
  // IndexedDB: URL blob, revoke khi bỏ
  delete T.storage.mode;
  T.storage.files.objectURL = async (id) => `blob:fake/${id}`;
  const b = mk({ kind: 'audio', fileId: 'file_idb' });
  const ael = P.player.ensure(b);
  assert.equal(ael.tagName, 'AUDIO');
  assert.equal(ael.preload, 'auto');
  assert.equal(await P.player.ready, true);
  assert.equal(ael.src, 'blob:fake/file_idb');
  P.player.dispose();
  assert.deepEqual(revoked, ['blob:fake/file_idb'], 'URL blob được revoke khi rời trang');
  // Kho tệp mất tệp: báo lỗi, không treo
  T.storage.files.objectURL = async () => null;
  const lost = mk({ kind: 'audio', fileId: 'file_mat' });
  const errors = [];
  P.player.listeners.add((k) => errors.push(k));
  P.player.ensure(lost);
  assert.equal(await P.player.ready, false);
  assert.ok(errors.includes('error'));
  assert.equal(await P.player.play(1, 3, 1), false);
  P.player.dispose();
  P.player.listeners.clear();

  // Màn giới thiệu và màn chép của bài video
  T.storage.mode = 'server';
  const page = T.registry.pages().find((p) => p.id === 'dictation');
  const c = { params: { id: a.id }, query: {}, get state() { return state; } };
  let out = String(page.render(c));
  assert.doesNotMatch(stripTags(out), /kho tệp của ứng dụng, chưa chép được/, 'bài có fileId chép được');
  assert.match(out, /data-action="mark"/);
  assert.match(out, /data-shift-all="-0\.5"/);
  assert.match(out, /data-action="delete"/);
  assert.match(out, /name="showVideo"/, 'tuỳ chọn Hiện hình');
  assert.ok(P.begin(a, 'all'));
  out = String(page.render({ ...c, query: { i: '0' } }));
  assert.match(out, /class="dict-player" data-player/, 'hình ẩn mặc định');
  assert.match(out, /data-action="toggle-video"[^>]*aria-pressed="false"[^>]*>.*Hiện hình/s);
  assert.match(out, /class="dict-nudge"/);
  assert.match(out, /data-nudge="start:-0\.2"/);
  assert.doesNotMatch(out, /Nghe lại, hiện phụ đề/, 'chưa kiểm tra thì chưa có nút phụ đề');
  P.setTyped('hello there everyone');
  P.check(a);
  out = String(page.render({ ...c, query: { i: '0' } }));
  assert.match(out, /Nghe lại, hiện phụ đề/);

  // Phụ đề WebVTT: dựng từ chữ đã sửa; tắt khi chưa kiểm tra; revoke khi bỏ
  const aep = P.player.ensure(a);
  T.dictations.setOverride(state, a.id, 0, { text: 'Hello there, dear everyone.' });
  assert.equal(P.player.setTrack(a, true), true);
  const vtt = blobs.at(-1).parts.join('');
  assert.match(vtt, /^WEBVTT/);
  assert.match(vtt, /00:00:01\.000 --> 00:00:03\.500\nHello there, dear everyone\./);
  const tr = aep.children.find((x) => x.tagName === 'TRACK');
  assert.deepEqual([tr.kind, tr.srclang, tr.track.mode], ['subtitles', 'en', 'showing']);
  P.player.setTrack(a, false);
  assert.equal(tr.track.mode, 'disabled');
  P.player.dispose();
  assert.ok(revoked.some((u) => u.startsWith('blob:fake/')), 'URL phụ đề được revoke');

  // Lệch mốc: cả bài, từng câu (ghi vào overrides, mốc gốc giữ nguyên)
  assert.equal(P.shiftAll(a, -0.5), 0);
  assert.deepEqual(plainJ(state.dictations.find((d) => d.id === a.id).overrides[0]), { text: 'Hello there, dear everyone.', start: 0.5, end: 3 });
  assert.equal(state.dictations.find((d) => d.id === a.id).segments[0].start, 1, 'mốc gốc không đổi');
  assert.equal(P.shiftAll(a, 0.5), 0);
  assert.deepEqual(plainJ(state.dictations.find((d) => d.id === a.id).overrides[0]), { text: 'Hello there, dear everyone.' }, 'về mốc gốc thì bỏ phần sửa mốc');
  assert.equal(P.nudge(a, 1, 'end', 0.2), true);
  assert.equal(state.dictations.find((d) => d.id === a.id).overrides[1].end, 7.2);
  assert.equal(P.nudge(a, 1, 'start', -0.2), true);
  assert.deepEqual(plainJ(state.dictations.find((d) => d.id === a.id).overrides[1]), { start: 3.8, end: 7.2 });
  assert.equal(P.nudge(a, 0, 'start', 5), false, 'đầu không được sau cuối');
  assert.equal(P.nudge(a, 0, 'start', -5), true, 'mốc không âm');
  assert.equal(state.dictations.find((d) => d.id === a.id).overrides[0].start, 0);

  // Xoá bài: tệp trong kho tệp bị xoá khi không còn bài nào dùng
  const removedFiles = [];
  T.storage.files.remove = async (id) => { removedFiles.push(id); };
  const twin = mk({ kind: 'video', fileId: 'file_abc' });
  P.removeRecord(twin);
  assert.deepEqual(removedFiles, [], 'còn bài khác dùng tệp này');
  P.removeRecord(a);
  assert.deepEqual(removedFiles, ['file_abc']);
  assert.ok(!state.dictations.some((d) => d.id === a.id || d.id === twin.id));
  assert.equal(toasts.length, 0);
});

// ---------- Gắn sự kiện (mount) với root, ctx giả: gọi thẳng các hàm xử lý, không cần DOM thật ----------
function fakeCtx(state, { params = {}, query = {} } = {}) {
  const handlers = [], cleanups = [];
  const ctx = {
    params, query, get state() { return state; }, rerenders: 0, navigated: null, handlers, cleanups,
    on(ev, sel, fn, opts) { handlers.push({ ev, sel, fn, opts }); },
    cleanup(fn) { cleanups.push(fn); },
    rerender() { ctx.rerenders += 1; },
    navigate(p) { ctx.navigated = p; },
    setQuery(o) { ctx.q = o; },
    fire(ev, sel, el = {}) {
      const hs = handlers.filter((x) => x.ev === ev && x.sel === sel);
      assert.ok(hs.length, `có xử lý ${ev} ${sel}`);
      for (const h of hs) h.fn({ target: el, preventDefault() {} }, el);
    },
  };
  return ctx;
}
const fakeRoot = (map = {}) => ({ querySelector: (s) => map[s] || null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, contains: () => true });
const settle = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

test('Trang #/dictation/new: mọi nút gắn đúng hàm xử lý (mount với root giả)', async () => {
  const { T, state } = loadWizard();
  const N = T.dictationNew;
  const page = T.registry.pages().find((p) => p.id === 'dictation-new');
  N.deps.probe = async () => ({ duration: 60, width: 0, canPlay: 'probably' });
  N.deps.filesAvailable = async () => true;
  N.deps.putFile = async () => ({ id: 'file_m1' });
  const ses = T.sessions.create(state, { date: '2026-10-02', title: 'Buổi thử' });
  const paste = { value: '' };
  const c = fakeCtx(state, { query: { session: ses.id } });
  const mountAt = (extra = {}) => { c.handlers.length = 0; page.mount(fakeRoot({ '[data-paste]': paste, ...extra }), c); };
  mountAt();
  assert.equal(N.state().sessionId, ses.id, 'buổi chọn sẵn từ ?session=');
  // bước 1: chọn tệp; bước 2: tệp phụ đề, dán, tuỳ chọn
  c.fire('change', '[data-media-input]', { files: [fileLike('talk.mp3', Buffer.alloc(500), 'audio/mpeg')], value: 'x' });
  await settle();
  assert.equal(N.state().media.name, 'talk.mp3');
  c.fire('click', '[data-step]', { dataset: { step: '2' } });
  assert.equal(N.state().step, 2);
  c.fire('change', '[data-sub-input]', { files: [fileLike('talk.srt', srtOf(TALK))], value: 'x' });
  await settle();
  assert.equal(N.state().analysis.segments.length, 25);
  paste.value = '0:01 Hello and welcome everyone.\n0:05 Today we talk about travel plans for the summer.';
  c.fire('input', '[data-paste]', paste);
  c.fire('click', '[data-use-paste]');
  assert.equal(N.state().sub.src.name, 'lời thoại dán');
  c.fire('change', '[data-sub-input]', { files: [fileLike('talk.srt', srtOf(TALK))], value: 'x' });
  await settle();
  const form = { __form: true };
  T.ui.formValues = () => ({ merge: true, dropSound: true, speakers: true, dropShort: true, group: '5', offset: '0,5', encoding: '' });
  c.fire('change', '[data-opts]', form);
  assert.deepEqual([N.state().opts.group, N.state().opts.offset, N.state().analysis.sets.length], [5, 0.5, 5]);
  c.fire('click', '[data-nudge]', { dataset: { nudge: '-0.1' } });
  assert.equal(N.state().opts.offset, 0.4);
  // bước 3
  c.fire('click', '[data-step]', { dataset: { step: '3' } });
  c.fire('click', '[data-toggle-group]', { dataset: { toggleGroup: '2' } });
  assert.ok(N.state().open.has(2));
  c.fire('click', '[data-toggle-group]', { dataset: { toggleGroup: '2' } });
  assert.ok(!N.state().open.has(2));
  c.fire('change', '[data-pick]', { dataset: { pick: '1' }, checked: false });
  assert.deepEqual([...N.state().selected].sort(), [2, 3, 4, 5]);
  c.fire('click', '[data-pick-all]', { dataset: { pickAll: '0' } });
  assert.equal(N.state().selected.size, 0);
  c.fire('click', '[data-pick-all]', { dataset: { pickAll: '1' } });
  assert.equal(N.state().selected.size, 5);
  c.fire('click', '[data-play-sent]', { dataset: { playSent: '1:0' } });   // không có phần tử phát (không có khung xem trước): im lặng
  c.fire('click', '[data-edit-sent]', { dataset: { editSent: '1:0' } });
  assert.equal(N.state().editing, '1:0');
  const area = { value: 'Good morning all, welcome to the quarterly planning meeting.', focus() {} };
  mountAt({ '[data-edit-input="1:0"]': area });
  c.fire('click', '[data-edit-save]', { dataset: { editSave: '1:0' } });
  assert.equal(N.state().editing, null);
  assert.equal(N.state().edits.get(T.subtitles.segKey(N.state().analysis.segments[0])), 'Good morning all, welcome to the quarterly planning meeting.');
  c.fire('click', '[data-edit-reset]', { dataset: { editReset: '1:0' } });
  assert.equal(N.state().edits.size, 0);
  c.fire('click', '[data-edit-cancel]');
  // bước 4: tên, buổi, tạo; nhờ trợ lý không có ở index.html
  c.fire('click', '[data-step]', { dataset: { step: '4' } });
  c.fire('input', '[data-title]', { value: 'Bài thử' });
  c.fire('change', '[data-session]', { value: ses.id });
  assert.deepEqual([N.state().title, N.state().sessionId], ['Bài thử', ses.id]);
  c.fire('click', '[data-action="assist"]');
  await settle();
  assert.equal(N.state().assist, null);
  c.fire('click', '[data-action="create"]');
  await settle(10);
  assert.equal(state.dictations.length, 5);
  assert.equal(state.dictations[0].title, 'Bài thử · phần 1/5');
  assert.equal(c.navigated, `/dictation/${state.dictations[0].id}`, 'mở bài đầu tiên');
  assert.equal(N.state().media, null);
  // Bắt đầu lại, huỷ không có việc gì chạy
  c.fire('click', '[data-action="cancel"]');
  c.fire('click', '[data-action="reset"]');
  await settle();
  assert.equal(N.state().step, 1);
  assert.ok(c.rerenders > 10);
  // unmount trả bộ nhớ, không lỗi
  assert.doesNotThrow(() => page.unmount());
});

test('Màn chép của bài video: nút Hiện hình, nhích mốc, phụ đề, dịch mốc, xoá bài gắn đúng hàm xử lý', async () => {
  const { T, state, document, toasts } = loadWizard({ protocol: 'http:' });
  const P = T.dictationPage;
  T.storage.mode = 'server';
  const rec = T.dictations.add(state, {
    title: 'Bài từ video', source: { kind: 'file' }, media: { kind: 'video', fileId: 'file_abc' },
    segments: [{ start: 1, end: 3.5, text: 'Hello there, everyone.' }, { start: 4, end: 7, text: 'Welcome to the show.' }],
  });
  const page = T.registry.pages().find((p) => p.id === 'dictation');
  // Màn giới thiệu: dịch mọi mốc, bỏ mốc, xoá bài
  let c = fakeCtx(state, { params: { id: rec.id } });
  page.mount(fakeRoot(), c);
  c.fire('click', '[data-shift-all]', { dataset: { shiftAll: '-0.5' } });
  assert.deepEqual([state.dictations[0].overrides[0].start, state.dictations[0].overrides[0].end], [0.5, 3]);
  assert.equal(c.rerenders, 1);
  c.fire('click', '[data-shift-reset]');
  await new Promise((r) => setTimeout(r, 0));   // hộp hỏi trước khi bỏ mốc
  assert.deepEqual(plainJ(state.dictations[0].overrides), {});
  // Màn một câu
  assert.ok(P.begin(rec, 'all'));
  c = fakeCtx(state, { params: { id: rec.id }, query: { i: '0' } });
  const box = { isConnected: true, appendChild() {}, classList: { on: false, toggle(cls, v) { this.on = v; }, add() { this.on = true; } } };
  const btn = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, innerHTML: '' };
  page.mount(fakeRoot({ '[data-player]': box, '[data-typed]': { value: '', addEventListener() {} } }), c);
  c.fire('click', '[data-action="toggle-video"]', btn);
  assert.equal(state.settings.dictation.showVideo, true, 'nhớ lựa chọn trong Cài đặt');
  assert.equal(box.classList.on, true);
  assert.equal(btn.attrs['aria-pressed'], 'true');
  assert.match(btn.innerHTML, /Ẩn hình/);
  c.fire('click', '[data-action="toggle-video"]', btn);
  assert.equal(state.settings.dictation.showVideo, false);
  assert.equal(c.rerenders, 0, 'đổi hình ẩn, hiện không vẽ lại (phần đang phát không bị ngắt)');
  c.fire('click', '[data-nudge]', { dataset: { nudge: 'end:0.2' } });
  assert.equal(state.dictations[0].overrides[0].end, 3.7);
  assert.equal(c.rerenders, 1);
  assert.equal(P.run.autoplay, true, 'câu chưa kiểm tra: nghe lại ngay sau khi nhích');
  c.fire('click', '[data-nudge]', { dataset: { nudge: 'start:5' } });
  assert.match(toasts.at(-1), /Mốc đầu phải trước mốc cuối/);
  c.fire('click', '[data-nudge-reset]');
  assert.deepEqual(plainJ(state.dictations[0].overrides), {});
  c.fire('click', '[data-action="replay-sub"]');
  assert.equal(box.classList.on, true);
  c.fire('toggle', '.dict-nudge', { open: true });
  assert.equal(P.run.nudgeOpen, true);
  assert.ok(c.handlers.find((h) => h.sel === '.dict-nudge').opts === true, 'toggle không nổi bọt: bắt ở pha capture');
  // Xoá bài từ màn giới thiệu
  P.run = null;
  c = fakeCtx(state, { params: { id: rec.id } });
  page.mount(fakeRoot(), c);
  const gone = [];
  T.storage.files.remove = async (id) => { gone.push(id); };
  c.fire('click', '[data-action="delete"]');
  await settle();
  assert.equal(state.dictations.length, 0);
  assert.deepEqual(gone, ['file_abc']);
  assert.equal(c.navigated, '/dictation');
  assert.ok(document.made.some((e) => e.tagName === 'VIDEO'));
});

test('Trang #/dictation/new: tuỳ chọn cỡ câu mục tiêu maxWords (15/20/25/30, mặc định 25) ở bước 2 truyền vào analyze', async () => {
  const { T, state } = loadWizard();
  const N = T.dictationNew;
  const page = T.registry.pages().find((p) => p.id === 'dictation-new');
  N.deps.probe = async () => ({ duration: 30, width: 0, canPlay: 'probably' });
  await N.setMedia(fileLike('talk.mp3', Buffer.alloc(100), 'audio/mpeg'));
  assert.equal(N.state().opts.maxWords, 25);
  const s21 = 'The regional sales manager announced yesterday that our new branch office near the central station will open early next Monday morning.';
  const srt = srtOf([[0, 8, s21]]);
  await N.setSubtitleFile(fileLike('s21.srt', srt));
  N.go(2);
  const html2 = String(page.render({ params: {}, query: {}, state }));
  assert.match(html2, /name="maxWords"/);
  for (const n of [15, 20, 25, 30]) assert.match(html2, new RegExp(`value="${n}"`));
  N.setOptions({ maxWords: 20 });
  assert.equal(N.state().opts.maxWords, 20);
  assert.equal(N.state().analysis.segments.length, 1, '21 từ kết thúc dấu chấm vẫn giữ nguyên nhờ nới mềm từ 20 → 24');
  N.setOptions({ maxWords: 15 });
  assert.equal(N.state().opts.maxWords, 15);
  assert.equal(N.state().analysis.segments.length, 2, '21 từ vượt softWordLimit(15)=18 nên tách ở liên từ "that"');
});
