/**
 * Rà soát điểm treo (hang) vòng 1: mỗi test tái hiện một chỗ chương trình có thể chờ mãi hoặc chạy rất lâu trên dữ liệu lạ,
 * và đo thời gian sau khi sửa (giới hạn trong test rộng gấp nhiều lần số đo để máy chậm vẫn đạt). Lỗi bảo mật nằm ở
 * tools/tests/security.test.mjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const APP = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js',
  'js/domain/seed.js', 'js/domain/dict.js',
  'js/features/shared/views.js', 'js/features/shared/word-tools.js',
];
/** Ứng dụng trong vm (như tools/tests/dict-app.test.mjs), kho giả. */
function loadApp(globals = {}) {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} }, ...globals,
  });
  for (const f of APP) vm.runInContext(read(f), ctx, { filename: f });
  const TA = window.TA;
  const st = TA.store.defaults();
  TA.store.get = () => st;
  TA.ui = { canSpeak: () => false };
  return TA;
}

test('Treo: tra phiên âm, từ điển, chính tả qua máy chủ có hạn chờ (AbortSignal.timeout); quá hạn thì báo lỗi, nút trở lại', async () => {
  // Máy chủ không bao giờ trả lời (đang chờ Wiktionary, tiến trình chính tả kẹt): trước khi sửa, fetch chờ mãi
  const seen = [];
  const fetch = (url, opts = {}) => new Promise((resolve, reject) => {
    seen.push({ url: String(url), signal: !!opts.signal });
    if (opts.signal) opts.signal.addEventListener('abort', () => reject(opts.signal.reason));
  });
  const TA = loadApp({ fetch, AbortSignal });
  const W = TA.wordTools;
  TA.storage.mode = 'server';
  W.LIMIT.net = 80;
  W.LIMIT.spell = 40;
  // Hẹn giờ của AbortSignal.timeout trong Node không giữ vòng sự kiện (unref): giữ bằng một hẹn giờ thường trong lúc chờ
  const keep = setInterval(() => {}, 1000);
  try {
    let t0 = performance.now();
    await assert.rejects(W.ipa('record'), /quá 0 giây chưa có trả lời/);
    const ipaMs = performance.now() - t0;
    assert.ok(ipaMs < 1500, `phiên âm: ${Math.round(ipaMs)} ms`);
    t0 = performance.now();
    await assert.rejects(W.dict('record', 'n', { online: true }), /chưa có trả lời/);
    assert.ok(performance.now() - t0 < 1500);
    t0 = performance.now();
    assert.equal(await W.spell('recieve'), null, 'chính tả quá hạn: không kiểm tra được (null), không ném');
    assert.ok(performance.now() - t0 < 1500);
  } finally { clearInterval(keep); }
  assert.ok(seen.length === 3 && seen.every((x) => x.signal), 'mọi yêu cầu đều có signal');
  // Trả lời bình thường vẫn như cũ
  const ok = (body) => async () => ({ ok: true, status: 200, json: async () => body });
  const TA2 = loadApp({ fetch: ok({ ipa: '/ˈrekərd/', accent: 'us' }), AbortSignal });
  TA2.storage.mode = 'server';
  assert.equal((await TA2.wordTools.ipa('record')).ipa, '/ˈrekərd/');
});

/** Tên các phần tử con (bỏ chữ) để so cây XML. */
const shape = (n) => (typeof n === 'string' ? null : { [n.name]: n.children.map(shape).filter(Boolean) });

test('Treo: XML trong DOCX, XLSX, PPTX có thẻ đóng không khớp (</w:x> sau 50.000 <w:p>) đọc trong thời gian tuyến tính; cây như cũ', async () => {
  const { parseXml } = await import('../lib/docx.mjs');
  // 537 KB: trước khi sửa 38,8 giây (mỗi thẻ đóng quét cả ngăn xếp), nay ~0,1 giây
  const n = 50000;
  const t0 = performance.now();
  const root = parseXml(`<w:document><w:body>${'<w:p>'.repeat(n)}${'</w:x>'.repeat(n)}</w:body></w:document>`);
  const ms = performance.now() - t0;
  assert.ok(ms < 2000, `${Math.round(ms)} ms`);
  assert.equal(root.children[0].name, 'w:document');
  // Cây của tài liệu bình thường và tài liệu hỏng nhẹ (thẻ đóng thừa, thẻ đóng gộp nhiều cấp) giữ nguyên như trước
  assert.deepEqual(shape(parseXml('<a><b><c></x></b><d/>t</a>')), { '#root': [{ a: [{ b: [{ c: [] }] }, { d: [] }] }] });
  assert.deepEqual(shape(parseXml('<a><b><c>x</a><e/>')), { '#root': [{ a: [{ b: [{ c: [] }] }] }, { e: [] }] });
  assert.deepEqual(shape(parseXml('<a><a><b></a><c/></a><d/>')), { '#root': [{ a: [{ a: [{ b: [] }] }, { c: [] }] }, { d: [] }] });
});

test('Treo: lời thoại dán thành một đoạn không dấu câu (4.000 từ, một cue) tách câu trong thời gian tuyến tính; không mất chữ', async () => {
  const { loadDomain, SUBTITLE_FILES } = await import('../lib/domain-loader.mjs');
  const S = loadDomain(SUBTITLE_FILES).subtitles;
  const words = 'so today we are going to talk about the quarterly report and how the sales team can improve their numbers next month because the manager said that'.split(' ');
  const text = Array.from({ length: 4000 }, (_, i) => words[i % words.length]).join(' ');
  // Trước khi sửa: một cue khổng lồ không được cắt trước bộ tách câu O(n²): 8,4 giây (16.000 từ: hơn 2 phút); nay ~0,2 giây
  const t0 = performance.now();
  const p = S.fromPaste(text);
  const r = S.analyze(p.cues, { duration: 1600 });
  const ms = performance.now() - t0;
  assert.ok(ms < 3000, `${Math.round(ms)} ms`);
  assert.equal(p.cues.length, 1);
  assert.ok(r.segments.length > 200 && r.segments.every((s) => s.text.split(' ').length <= 25), `${r.segments.length} câu`);
  assert.equal([...r.segments, ...r.dropped].sort((a, b) => a.start - b.start).map((s) => s.text).join(' '), text, 'nguyên văn không mất chữ');
  // Đoạn có dấu câu: cắt ở cuối câu, câu không bị chẻ đôi
  const sents = Array.from({ length: 300 }, (_, i) => `Sentence number ${i} is about the quarterly report.`).join(' ');
  const r2 = S.analyze(S.fromPaste(sents).cues, { duration: 900 });
  assert.equal(r2.segments.length, 300);
  assert.ok(r2.segments.every((s) => /^Sentence number \d+ is about the quarterly report\.$/.test(s.text)));
});

test('Treo: phụ đề TTML, SAMI hỏng hoặc độc ("<" liên tục, thẻ thiếu ">", chú thích không đóng, thẻ đóng không khớp) đọc trong thời gian tuyến tính', async () => {
  const { loadDomain, SUBTITLE_FILES } = await import('../lib/domain-loader.mjs');
  const S = loadDomain(SUBTITLE_FILES).subtitles;
  const enc = new TextEncoder();
  const ttml = (junk) => enc.encode(`<tt xmlns="http://www.w3.org/ns/ttml"><body><div><p begin="1s" end="2s">Hello there.</p>${junk}</div></body></tt>`);
  // Số đo trước khi sửa (máy dựng): "<" 32 KB 8,5 s; "<a\n" 64 KB 15 s, 256 KB 281 s; "<a b=c " 256 KB 100 s; "<?" 32 KB
  // 0,4 s. Nay mỗi ca ≤ 0,2 s.
  const cases = [['<', 64], ['<a\n', 256], ['<a b=c ', 256], ['<?', 64], ['<!--', 64], ['<![CDATA[', 64]];
  for (const [unit, kb] of cases) {
    const t0 = performance.now();
    const d = S.load(ttml(unit.repeat(Math.floor(kb * 1024 / unit.length))), 'a.ttml');
    const ms = performance.now() - t0;
    assert.ok(ms < 2500, `${JSON.stringify(unit)} × ${kb} KB: ${Math.round(ms)} ms`);
    assert.equal(d.cues[0].text, 'Hello there.', `${JSON.stringify(unit)}: cue hợp lệ trước phần hỏng vẫn đọc được`);
  }
  // Lồng 2.000 cấp (sâu tới ~5.000 thì đệ quy của findNode báo lỗi, không treo) rồi 150.000 thẻ đóng không khớp
  const t0 = performance.now();
  const d = S.load(ttml(`${'<span>'.repeat(2000)}${'</x>'.repeat(150000)}`), 'a.ttml');
  assert.ok(performance.now() - t0 < 2500, `${Math.round(performance.now() - t0)} ms`);
  assert.equal(d.cues[0].text, 'Hello there.');
  // SAMI (HTML lỏng) cùng bộ phân tích
  const t1 = performance.now();
  S.load(enc.encode(`<SAMI><BODY><SYNC Start=1000><P>Hello.${'<a\n'.repeat(60000)}</SAMI>`), 'a.smi');
  assert.ok(performance.now() - t1 < 2500, `SAMI ${Math.round(performance.now() - t1)} ms`);
});

test('Treo: Markdown (lesson.md, ghi chú) với "[" hay "[a](" lặp lại vẽ trong thời gian tuyến tính; liên kết vẫn như cũ', async () => {
  const { loadDomain } = await import('../lib/domain-loader.mjs');
  const TA = loadDomain(['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js']);
  const R = (s) => String(TA.markdown.render(s));
  // 64 KB: trước khi sửa "[" 4,8 giây, "[a](" 1,4 giây (mỗi "[" dò tới cuối đoạn); nay ~1 ms
  for (const unit of ['[', '[a](', '[a]', '](a']) {
    const t0 = performance.now();
    R(unit.repeat(Math.floor(64 * 1024 / unit.length)));
    const ms = performance.now() - t0;
    assert.ok(ms < 1000, `${JSON.stringify(unit)}: ${Math.round(ms)} ms`);
  }
  assert.equal(R('[Đề 1](tai-lieu/buoi-5/de.pdf#page=4)'), '<p><a href="tai-lieu/buoi-5/de.pdf#page=4">Đề 1</a></p>');
  assert.equal(R('Xem [bài](https://a.com/b?c=d&e=f) nhé'), '<p>Xem <a href="https://a.com/b?c=d&amp;e=f" target="_blank" rel="noopener">bài</a> nhé</p>');
  assert.equal(R('[a](x.pdf) và [b](y.pdf)'), '<p><a href="x.pdf">a</a> và <a href="y.pdf">b</a></p>');
});

// Tệp thưa 2 GB không tốn đĩa trên Linux, macOS; trên NTFS (Windows) thì chiếm thật 2 GB mỗi tệp
const noSparse = process.platform === 'win32' ? 'tệp thưa 2 GB chiếm thật dung lượng trên NTFS: chỉ chạy trên Linux, macOS' : false;
test('Sập: status không sập khi hộp thư có video > 2 GB và tai-lieu/ có tệp cùng cỡ (băm theo luồng, so 64 KB đầu trước)', { skip: noSparse }, async () => {
  const { tmpProject, cliAt } = await import('./mock-env.mjs');
  const p = tmpProject('nhip-treo-to-');
  try {
    const cli = cliAt(p.root);
    const size = 2 * 2 ** 30 + 2 ** 20;
    const inbox = path.join(p.root, 'content', '_inbox', 'bai-giang.mp4');
    const other = path.join(p.root, 'tai-lieu', '2026-10-02-video', 'video', 'bai-khac.mp4');
    fs.mkdirSync(path.dirname(other), { recursive: true });
    for (const [f, b] of [[inbox, 1], [other, 2]]) { const fd = fs.openSync(f, 'w'); fs.writeSync(fd, Buffer.from([b])); fs.closeSync(fd); fs.truncateSync(f, size); }
    // Trước khi sửa: sha1 bằng readFileSync ném ERR_FS_FILE_TOO_LARGE, `status` thoát mã 1 (trang "Gửi tài liệu": không đọc được hộp thư)
    let r = cli(['status', '--json']);
    assert.equal(r.status, 0, r.stderr);
    let f = JSON.parse(r.stdout).inbox.files.find((x) => x.name === 'bai-giang.mp4');
    assert.deepEqual(f.attached, []);
    fs.rmSync(inbox);
    fs.rmSync(other);
    // Bản sao giống hệt vẫn được nhận ra; cùng cỡ khác nội dung thì không
    const a = Buffer.alloc(3 * 1024 * 1024, 7);
    fs.writeFileSync(path.join(p.root, 'content', '_inbox', 'nghe.mp3'), a);
    fs.writeFileSync(path.join(p.root, 'tai-lieu', '2026-10-02-video', 'nghe.mp3'), a);
    const b = Buffer.from(a); b[b.length - 1] = 8;
    fs.writeFileSync(path.join(p.root, 'tai-lieu', '2026-10-02-video', 'khac.mp3'), b);
    r = cli(['status', '--json']);
    assert.equal(r.status, 0, r.stderr);
    f = JSON.parse(r.stdout).inbox.files.find((x) => x.name === 'nghe.mp3');
    assert.deepEqual(f.attached, ['tai-lieu/2026-10-02-video/nghe.mp3']);
  } finally { p.rm(); }
});

test('Treo: nhập đề GIFT (mock import) có phần chữ dài không có câu hỏi, ngoặc lẻ đọc trong thời gian tuyến tính; câu hợp lệ như cũ', async () => {
  const { parseGift } = await import('../lib/mock-parse.mjs');
  const q = '::101:: The report is due ___ Friday. { =by #hạn chót ~until ~within ~since }\n\n102. Ms. Nguyen has worked here ___ 2019. { ~for ~during ~from =since }';
  // 64 KB chữ không có "{" sau câu cuối (hướng dẫn, chép nhầm): trước khi sửa mỗi vị trí dò lại tới cuối tệp, 8,4 giây; nay vài ms
  for (const tail of ['a '.repeat(32 * 1024), 'ngoặc lẻ } '.repeat(5000), '1\n'.repeat(32 * 1024)]) {
    const t0 = performance.now();
    const r = parseGift(`${q}\n\n${tail}`);
    const ms = performance.now() - t0;
    assert.ok(ms < 1000, `${Math.round(ms)} ms`);
    assert.deepEqual(r.questions.map((x) => [x.no, x.answer, x.options.join('|'), x.explain ?? null]), [[101, 'A', 'by|until|within|since', 'hạn chót'], [102, 'D', 'for|during|from|since', null]]);
  }
  // Ngoặc lẻ giữa hai câu: câu sau vẫn đọc được (như trước)
  assert.equal(parseGift(`${q.split('\n\n')[0]}\nchữ thừa }\n${q.split('\n\n')[1]}`).questions.length, 2);
});
