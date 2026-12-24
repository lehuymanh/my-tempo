/**
 * Từ điển Hình ảnh, phần Node thuần: `catalog` (dựng catalog.js không cần Python) và `words-merge` (gộp lô từ của
 * Stage chỉ có từ). Fixture tạm, không đụng tai-lieu/ thật. Đối chiếu với catalog.js do Python dựng chỉ chạy khi
 * đặt VD_PARITY_ROOT (thư mục visual-toeic có data/, pages/, vi/ và catalog.js).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseCatalogJs, buildCatalogJs } from '../lib/visual-dict-pack.mjs';
import { buildCatalog, normWordKey, planMerge, mergeWords } from '../lib/visual-dict-words.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(ROOT, 'tools', 'visual-dict.mjs');
const tmp = () => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-vdw-'));
const rm = (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
const wj = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 2)); };
const webp = Buffer.from('RIFF\x08\x00\x00\x00WEBPx', 'latin1');

/** Thư mục visual-toeic có Stage 01 dựng tay (bbox), 1 trang Việt hoá. */
function makeRoot() {
  const root = tmp();
  const pages = {};
  for (let n = 1; n <= 30; n++) pages[n] = { w: 1165, h: 1654 };
  pages[5] = { w: 1000, h: 1400 };
  wj(path.join(root, 'pages', 'manifest.json'), { totalPages: 281, pages });
  fs.mkdirSync(path.join(root, 'vi'), { recursive: true });
  fs.writeFileSync(path.join(root, 'vi', 'p002.webp'), webp);
  wj(path.join(root, 'data', 'stage-01.json'), {
    stage: 1, title: 'Một', subtitle: 'Unit 001',
    units: [{ code: '001', title: 'U1', pageStart: 2, pageEnd: 3 }],
    pages: [
      { page: 2, bookPage: 1, unit: '001', unitTitle: 'U1', kind: 'content', sections: ['A'], patches: [], crops: [{ id: 'c1', caption: 'Tranh' }],
        words: [{ word: '  Don’t   STOP ', ipa: '/x/', pos: 'v', vi: 'dừng', aliases: ['Ain’t  It'], bbox: [0.1, 0.1, 0.2, 0.05], meaningBbox: [0.1, 0.2, 0.2, 0.02], cropId: 'c1' }] },
      { page: 3, bookPage: null, unit: '001', unitTitle: 'U1', kind: 'content', words: [{ id: 'custom_id', word: 'plain' }] },
    ],
  });
  return root;
}

test('normWordKey: cắt khoảng trắng, chữ thường, nháy cong → nháy thẳng, gộp khoảng trắng', () => {
  assert.equal(normWordKey('  Don’t   STOP '), "don't stop");
  assert.equal(normWordKey('‘Quote’'), "'quote'");
});

test('buildCatalog: hình dạng và ngữ nghĩa giống bước cuối của render.py (Việt hoá theo vi/pNNN.webp, mặc định bookPage, khoá, alias)', () => {
  const root = makeRoot();
  try {
    const c = buildCatalog(root, { now: new Date('2026-01-02T03:04:05Z') });
    assert.equal(c.version, 1);
    assert.equal(c.generatedAt, '2026-01-02T03:04:05.000Z');
    assert.equal(c.totalPages, 281);
    assert.deepEqual(c.stages, [{ stage: 1, title: 'Một', subtitle: 'Unit 001', pageStart: 2, pageEnd: 3, localizedPages: 2, wordCount: 2 }]);
    assert.deepEqual(c.units, [{ stage: 1, code: '001', title: 'U1', pageStart: 2, pageEnd: 3 }]);
    const p2 = c.pages['2'];
    assert.equal(p2.localized, true);
    assert.equal(p2.viSrc, 'tai-lieu/visual-toeic/vi/p002.webp');
    assert.equal(p2.origSrc, 'tai-lieu/visual-toeic/pages/p002.webp');
    assert.deepEqual(p2.cropIds, ['c1']);
    assert.deepEqual(p2.wordIds, ['p002_w01']);
    assert.equal(p2.kind, 'content');
    assert.deepEqual(p2.sections, ['A']);
    const p3 = c.pages['3'];
    assert.equal(p3.localized, false);
    assert.equal(p3.viSrc, 'tai-lieu/visual-toeic/pages/p003.webp', 'chưa Việt hoá: viSrc rơi về ảnh gốc');
    assert.equal(p3.bookPage, null, 'bookPage null được giữ (như dict.get của Python)');
    assert.deepEqual(p3.wordIds, ['custom_id']);
    assert.deepEqual(c.crops.c1, { id: 'c1', page: 2, unit: '001', unitTitle: 'U1', caption: 'Tranh', src: 'tai-lieu/visual-toeic/crops/c1.webp' });
    const [w1, w2] = c.words;
    assert.equal(w1.key, "don't stop");
    assert.deepEqual(w1.aliases, ["ain't it"]);
    assert.deepEqual(w1.bbox, [0.1, 0.1, 0.2, 0.05]);
    assert.equal(w1.cropId, 'c1');
    assert.equal(w2.bbox, null);
    assert.equal(w2.meaningBbox, null);
    assert.equal(w2.cropId, '');
    assert.ok(!('aliases' in w2));
    assert.equal(c.pages['5'], undefined);
  } finally { rm(root); }
});

test('catalog (CLI): ghi tệp window.TA_VISUAL_DICT qua --out, qua được cổng kiểm của gói sách, không đụng catalog.js trong root', () => {
  const root = makeRoot();
  const out = path.join(root, 'out', 'cat.js');
  try {
    const r = spawnSync(process.execPath, [CLI, 'catalog', '--root', root, '--out', out], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /1 Stage · 2 trang · 2 từ/);
    const cat = parseCatalogJs(fs.readFileSync(out, 'utf8'));
    assert.equal(cat.words.length, 2);
    assert.ok(!fs.existsSync(path.join(root, 'catalog.js')));
    const r2 = spawnSync(process.execPath, [CLI, 'catalog', '--root', root], { encoding: 'utf8' });
    assert.equal(r2.status, 0, r2.stderr);
    assert.ok(fs.existsSync(path.join(root, 'catalog.js')));
    const bad = spawnSync(process.execPath, [CLI, 'catalog', '--root', path.join(root, 'khong-co')], { encoding: 'utf8' });
    assert.equal(bad.status, 1);
  } finally { rm(root); }
});

test('catalog: trùng khít catalog.js do Python dựng (trừ generatedAt) khi đặt VD_PARITY_ROOT', { skip: process.env.VD_PARITY_ROOT ? false : 'đặt VD_PARITY_ROOT để đối chiếu với dữ liệu thật' }, () => {
  const root = path.resolve(process.env.VD_PARITY_ROOT);
  const expected = parseCatalogJs(fs.readFileSync(path.join(root, 'catalog.js'), 'utf8'));
  const got = parseCatalogJs(buildCatalogJs(buildCatalog(root)));
  delete expected.generatedAt; delete got.generatedAt;
  assert.deepStrictEqual(got, expected);
});

// ----------------------------------------------------------------------------------------------------------------
const word = (w, o = {}) => ({ word: w, ipa: '/wɜːrd/', pos: 'n', vi: 'nghĩa', collocation: '', example: `Use ${w} here.`, exampleVi: 'Dùng ở đây.', note: '', section: 'Mục A', uncertain: false, ...o });
const content = (page, unit, words, o = {}) => ({ page, bookPage: page - 1, kind: 'content', stage: null, unit, unitTitle: `Tiêu đề ${unit}`, words, ...o });
function goodBatches() {
  return [
    { batch: 'p010-012', pages: [
      { page: 10, bookPage: 9, kind: 'divider', stage: 4, stageTitle: 'Nhân sự', units: [{ code: '039', titleKo: '고용', title: 'Tuyển dụng ①' }, { code: '040', titleKo: '연수', title: 'Đào tạo ②' }], words: [] },
      content(11, '039', [word('employ'), word('hire', { uncertain: true, note: 'chữ mờ', section: 'Mục B' })]),
      content(12, '039', [word('resign')]),
    ] },
    { batch: 'p013-016', pages: [
      content(13, '040', [word('train', { pos: 'v' })]),
      { page: 14, bookPage: 13, kind: 'quiz', stage: null, words: [] },
      { page: 15, bookPage: 14, kind: 'divider', stage: 5, stageTitle: 'Tài chính', units: [{ code: '055', titleKo: 'x', title: 'Ngân hàng' }], words: [] },
      content(16, '055', [word('loan')]),
    ] },
  ];
}
function setup(batches) {
  const inDir = tmp(); const root = tmp();
  batches.forEach((b, i) => wj(path.join(inDir, `${b.batch || `b${i}`}.json`), b));
  return { inDir, root, done: () => { rm(inDir); rm(root); } };
}

test('words-merge: điền stage từ trang bìa, nhóm theo stage, dựng khuôn stage-NN.json và catalog nhận được', () => {
  const t = setup(goodBatches());
  try {
    const r = mergeWords({ inDir: t.inDir, root: t.root });
    assert.deepEqual(r.errors, []);
    assert.equal(r.written.length, 2);
    const s4 = JSON.parse(fs.readFileSync(path.join(t.root, 'data', 'stage-04.json'), 'utf8'));
    assert.equal(s4.stage, 4);
    assert.equal(s4.title, 'Nhân sự');
    assert.equal(s4.subtitle, 'Unit 039–040 · Tuyển dụng, Đào tạo');
    assert.deepEqual(s4.pages.map((p) => [p.page, p.kind]), [[10, 'divider'], [11, 'content'], [12, 'content'], [13, 'content'], [14, 'quiz']]);
    assert.deepEqual(s4.units, [
      { code: '', title: 'Mục lục Stage 04', pageStart: 10, pageEnd: 10 },
      { code: '039', title: 'Tuyển dụng ①', pageStart: 11, pageEnd: 12 },
      { code: '040', title: 'Đào tạo ②', pageStart: 13, pageEnd: 13 },
      { code: 'test', title: 'Bài kiểm tra Stage 04', pageStart: 14, pageEnd: 14 },
    ]);
    const p11 = s4.pages[1];
    assert.deepEqual(p11.sections, ['Mục A', 'Mục B']);
    assert.deepEqual(p11.crops, []);
    assert.deepEqual(p11.patches, []);
    assert.equal(p11.words[0].id, 'p011_w01');
    assert.equal(p11.words[1].id, 'p011_w02');
    assert.equal(p11.words[1].uncertain, true);
    assert.ok(!('uncertain' in p11.words[0]));
    assert.ok(!('bbox' in p11.words[0]));
    assert.equal(r.uncertain.length, 1);
    assert.equal(r.uncertain[0].word, 'hire');
    const s5 = JSON.parse(fs.readFileSync(path.join(t.root, 'data', 'stage-05.json'), 'utf8'));
    assert.equal(s5.pages[1].words[0].word, 'loan');
    // gộp xong dựng được catalog: stage mới có trang chưa Việt hoá, từ không bbox
    wj(path.join(t.root, 'pages', 'manifest.json'), { totalPages: 281, pages: {} });
    const c = buildCatalog(t.root);
    assert.deepEqual(c.stages.map((s) => s.stage), [4, 5]);
    assert.equal(c.pages['11'].localized, false);
    assert.equal(c.words.find((w) => w.id === 'p011_w01').bbox, null);
    parseCatalogJs(buildCatalogJs(c));   // qua cổng kiểm hình dạng của gói sách
  } finally { t.done(); }
});

const errs = (batches, o) => { const t = setup(batches); try { return planMerge(t.inDir, t.root, o).errors.join('\n'); } finally { t.done(); } };

test('words-merge: bắt lỗi bắt buộc (pos, nghĩa, ví dụ, IPA, chữ Hàn, NFC, trang trùng, trang thiếu trong Stage, thiếu bìa)', () => {
  let b = goodBatches();
  b[0].pages[1].words[0].pos = 'noun';
  b[0].pages[1].words[0].vi = ' ';
  b[0].pages[1].words[0].example = '';
  b[0].pages[1].words[0].ipa = 'wɜːrd';
  assert.match(errs(b), /pos "noun" không hợp lệ/);
  assert.match(errs(b), /thiếu nghĩa "vi"/);
  assert.match(errs(b), /thiếu câu ví dụ/);
  assert.match(errs(b), /ipa "wɜːrd" phải nằm trong dấu gạch chéo/);

  b = goodBatches(); b[0].pages[2].words[0].note = 'nghĩa 고용';
  assert.match(errs(b), /chữ Hàn còn sót trong note/);
  b = goodBatches(); b[0].pages[1].unitTitle = 'Tuyển 고용';
  assert.match(errs(b), /chữ Hàn còn sót trong unitTitle/);
  b = goodBatches(); b[0].pages[0].stageTitle = 'Nhân 사';
  assert.match(errs(b), /chữ Hàn còn sót trong stageTitle/);

  b = goodBatches(); b[0].pages[1].words[0].vi = 'é';   // NFD
  assert.match(errs(b), /chưa chuẩn NFC/);

  b = goodBatches(); b[1].pages[0].page = 12;
  assert.match(errs(b), /Trang 12 xuất hiện hai lần/);

  b = goodBatches(); b[1].pages.shift();   // thiếu trang 13: nằm trong phạm vi Stage 04 (10–14)
  assert.match(errs(b), /Stage 04: thiếu trang 13 nằm trong phạm vi 10–14/);

  b = goodBatches(); b[0].pages.shift();   // mất bìa Stage 04
  assert.match(errs(b), /chưa có trang bìa Stage đứng trước/);

  b = goodBatches(); delete b[0].pages[1].unit;
  assert.match(errs(b), /thiếu "unit"/);

  b = goodBatches(); b[0].pages[0].words = [word('x')];
  assert.match(errs(b), /trang divider không được có từ/);
});

test('words-merge: dòng bài kiểm tra không mã trong units của trang bìa được bỏ qua (cảnh báo); unit khác thiếu mã vẫn là lỗi', () => {
  const b = goodBatches();
  b[0].pages[0].units.push({ code: '', titleKo: '확인테스트', title: 'Bài kiểm tra' });
  const t = setup(b);
  try {
    const r = planMerge(t.inDir, t.root);
    assert.deepEqual(r.errors, []);
    assert.ok(r.warnings.some((w) => /bỏ qua dòng bài kiểm tra không mã/.test(w)));
    assert.deepEqual(r.stages.get(4).units.map((u) => u.code), ['', '039', '040', 'test']);
    assert.equal(r.stages.get(4).subtitle, 'Unit 039–040 · Tuyển dụng, Đào tạo');
  } finally { t.done(); }
  const b2 = goodBatches();
  b2[0].pages[0].units.push({ code: '', titleKo: '기타', title: 'Mục lạ' });
  assert.match(errs(b2), /thiếu code hoặc title/);
});

test('words-merge: lô một phần (chỉ Stage 04) vẫn đạt; trang thiếu giữa các Stage chỉ là cảnh báo; không ghi khi có lỗi', () => {
  const only4 = goodBatches(); only4[1].pages = only4[1].pages.slice(0, 2);   // 13, 14; bỏ Stage 05
  const t = setup(only4);
  try {
    const r = planMerge(t.inDir, t.root);
    assert.deepEqual(r.errors, []);
    assert.deepEqual([...r.stages.keys()], [4]);
  } finally { t.done(); }

  const b = goodBatches(); b[1].pages[2].page = 20; b[1].pages[3].page = 21;   // Stage 05 từ trang 20: hở 15–19
  const t2 = setup(b);
  try {
    const r = planMerge(t2.inDir, t2.root);
    assert.deepEqual(r.errors, []);
    assert.ok(r.warnings.some((w) => /Chưa có trang 15–19 \(giữa Stage 04 và Stage 05\)/.test(w)), r.warnings.join('|'));
  } finally { t2.done(); }

  const bad = goodBatches(); bad[1].pages[3].words[0].pos = 'zzz';   // lỗi ở Stage 05: Stage 04 cũng không được ghi
  const t3 = setup(bad);
  try {
    const r = mergeWords({ inDir: t3.inDir, root: t3.root });
    assert.ok(r.errors.length);
    assert.deepEqual(r.written, []);
    assert.ok(!fs.existsSync(path.join(t3.root, 'data')));
  } finally { t3.done(); }
});

test('words-merge: từ chối ghi đè stage đã có (kể cả --force với stage có bbox); --dry-run không ghi; --force thay bản chỉ có từ', () => {
  const t = setup(goodBatches());
  try {
    let r = mergeWords({ inDir: t.inDir, root: t.root, dryRun: true });
    assert.deepEqual(r.errors, []);
    assert.deepEqual(r.written, []);
    assert.ok(!fs.existsSync(path.join(t.root, 'data')));
    r = mergeWords({ inDir: t.inDir, root: t.root });
    assert.equal(r.written.length, 2);
    r = mergeWords({ inDir: t.inDir, root: t.root });
    assert.match(r.errors.join('\n'), /stage-04\.json đã có: không ghi đè/);
    assert.deepEqual(r.written, []);
    r = mergeWords({ inDir: t.inDir, root: t.root, force: true });
    assert.deepEqual(r.errors, []);
    assert.equal(r.written.length, 2);
    // stage dựng tay (có bbox): --force cũng không đè
    wj(path.join(t.root, 'data', 'stage-04.json'), { stage: 4, pages: [{ page: 1, words: [{ word: 'a', bbox: [0, 0, 1, 1] }] }] });
    r = mergeWords({ inDir: t.inDir, root: t.root, force: true });
    assert.match(r.errors.join('\n'), /có toạ độ ô từ/);
  } finally { t.done(); }
});

test('words-merge (CLI): báo cáo tiếng Việt, mã thoát 2 khi có lỗi và 0 khi đạt; liệt kê mục chưa chắc', () => {
  const t = setup(goodBatches());
  try {
    const ok = spawnSync(process.execPath, [CLI, 'words-merge', '--in', t.inDir, '--root', t.root, '--dry-run'], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /Stage 04 · Nhân sự · trang 10–14/);
    assert.match(ok.stdout, /Unit 039 · Tuyển dụng ①: 3 từ/);
    assert.match(ok.stdout, /Mục chưa chắc \(1\)/);
    assert.match(ok.stdout, /"hire": chữ mờ/);
    assert.match(ok.stdout, /--dry-run: chưa ghi/);
    const b = goodBatches(); b[0].pages[1].words[0].pos = 'x';
    const t2 = setup(b);
    try {
      const bad = spawnSync(process.execPath, [CLI, 'words-merge', '--in', t2.inDir, '--root', t2.root], { encoding: 'utf8' });
      assert.equal(bad.status, 2);
      assert.match(bad.stdout, /LỖI \(1\), không ghi gì/);
    } finally { t2.done(); }
    const noIn = spawnSync(process.execPath, [CLI, 'words-merge'], { encoding: 'utf8' });
    assert.equal(noIn.status, 1);
  } finally { t.done(); }
});

// ----------------------------------------------------------------------------------------------------------------
// Giao diện: trang chỉ có từ (localized:false, từ không bbox/meaningBbox)
import vm from 'node:vm';

function wordOnlyCatalog() {
  const P = 'tai-lieu/visual-toeic';
  const mkWord = (id, word, page, stage, extra = {}) => ({
    id, word, key: word, ipa: '/ˈtɛst/', pos: 'n', vi: `nghĩa ${word}`, collocation: '', example: `A ${word} sentence.`, exampleVi: '',
    note: '', stage, unit: stage === 4 ? '039' : '001', unitTitle: 'Tuyển dụng', page, bookPage: page - 1, bbox: null, meaningBbox: null, cropId: '', ...extra,
  });
  const pg = (page, stage, kind, wordIds, localized) => ({
    page, bookPage: page - 1, stage, unit: kind === 'content' ? (stage === 4 ? '039' : '001') : '', unitTitle: kind === 'content' ? 'Tuyển dụng' : 'Mục lục', kind,
    sections: [], w: 1165, h: 1654, origSrc: `${P}/pages/p${String(page).padStart(3, '0')}.webp`,
    viSrc: localized ? `${P}/vi/p${String(page).padStart(3, '0')}.webp` : `${P}/pages/p${String(page).padStart(3, '0')}.webp`,
    localized, wordIds, cropIds: [],
  });
  return {
    version: 1, source: '4800 Visual TOEIC Words', totalPages: 281,
    stages: [
      { stage: 1, title: 'Một', subtitle: '', pageStart: 3, pageEnd: 3, localizedPages: 1, wordCount: 1 },
      { stage: 4, title: 'Nhân sự', subtitle: '', pageStart: 10, pageEnd: 11, localizedPages: 2, wordCount: 2 },
    ],
    units: [{ stage: 1, code: '001', title: 'U1', pageStart: 3, pageEnd: 3 }, { stage: 4, code: '039', title: 'Tuyển dụng', pageStart: 11, pageEnd: 11 }],
    crops: {},
    pages: {
      3: pg(3, 1, 'content', ['p003_w01'], true),
      10: pg(10, 4, 'divider', [], false),
      11: pg(11, 4, 'content', ['p011_w01', 'p011_w02'], false),
    },
    words: [
      mkWord('p003_w01', 'curb', 3, 1, { bbox: [0.08, 0.64, 0.13, 0.05], meaningBbox: [0.085, 0.67, 0.12, 0.018] }),
      mkWord('p011_w01', 'employ', 11, 4),
      mkWord('p011_w02', 'hire', 11, 4, { cropId: 'khong-co' }),
    ],
  };
}

function loadFeature(catalog) {
  const window = { addEventListener() {}, TA_VISUAL_DICT: catalog };
  const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {} } });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js',
    'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/vocab.js', 'js/domain/visual-dict.js', 'js/features/shared/views.js', 'js/features/shared/dict-view.js',
    'js/features/visual-dict.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const TA = window.TA;
  TA.ui = TA.ui || { canSpeak: () => false, toast() {} };   // chỉ để dựng khung chi tiết từ
  const render = (query) => String(TA.registry.pages().find((p) => p.id === 'visual-dict').render({ state: { notes: [], vocab: [] }, query }));
  return { TA, render };
}

test('Từ điển Hình ảnh: trang chỉ có từ hiện ảnh gốc, không lớp bấm, có ghi chú trung thực và vẫn liệt kê từ; không văng lỗi với bbox null', () => {
  const { TA, render } = loadFeature(wordOnlyCatalog());
  // Stage mới có trong ô chọn Stage
  const first = render({});
  assert.match(first, /<option value="4"[^>]*>Stage 04 · Nhân sự/);
  const out = render({ stage: '4', page: '11' });
  assert.match(out, /Trang này chưa Việt hoá trên tranh; danh sách từ ở bên cạnh\./);
  assert.match(out, /src="tai-lieu\/visual-toeic\/pages\/p011\.webp"/, 'viSrc rơi về ảnh gốc');
  assert.doesNotMatch(out, /vd-hotspot/);
  assert.doesNotMatch(out, /class="vd-meaning/);
  assert.match(out, /data-vd-select="p011_w01"/, 'từ vẫn nằm trong danh sách bên cạnh');
  assert.match(out, /data-vd-select="p011_w02"/);
  assert.match(out, /Chọn một từ trong danh sách/);
  assert.doesNotMatch(out, /undefined|NaN|null/);
  // Chế độ Bản gốc, chọn từ (cropId trỏ tới tranh không có), tìm kiếm: không lỗi
  assert.doesNotThrow(() => render({ stage: '4', page: '11', word: 'p011_w02' }));
  assert.match(render({ stage: '4', page: '11', word: 'p011_w01' }), /nghĩa employ/);
  assert.doesNotThrow(() => render({ stage: '4', page: '11', q: 'hire' }));
  // Trang bìa chỉ có từ: không ghi chú "chưa Việt hoá" (không có từ nào), vẫn dựng được
  const cover = render({ stage: '4', page: '10' });
  assert.doesNotMatch(cover, /data-vd-wordonly/);
  // Trang đã Việt hoá có bbox giữ nguyên hành vi cũ
  const old = render({ stage: '1', page: '3' });
  assert.match(old, /class="vd-hotspot/);
  assert.doesNotMatch(old, /data-vd-wordonly/);
  // Tổng quan phân biệt trang đã Việt hoá và trang chỉ có danh sách từ
  const sum = TA.visualDict.summary();
  assert.equal(sum.localizedPages, 1);
  assert.equal(sum.wordOnlyPages, 2);
  assert.match(first, /1 trang đã Việt hoá · 2 trang chỉ có danh sách từ/);
});

test('oxford-merge: gộp bản chép từng trang thành Stage có book "oxford" (trang 1000 + trang sách, ghi chú nghĩa in trong sách); thiếu trang thì không ghi gì', async () => {
  const { mergeOxford } = await import('../visual-dict/oxford-merge.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-oxford-'));
  try {
    for (const d of ['data', 'pages', 'work/oxford/trang']) fs.mkdirSync(path.join(root, d), { recursive: true });
    fs.writeFileSync(path.join(root, 'pages', 'manifest.json'), JSON.stringify({ totalPages: 281, pages: { 1002: { w: 1024, h: 1331 }, 1003: { w: 1024, h: 1331 } } }));
    fs.writeFileSync(path.join(root, 'work/oxford/chu-de.json'), JSON.stringify({
      parts: [{ stage: 11, no: 1, en: 'Everyday Language', vi: 'Ngôn ngữ hằng ngày', pageStart: 2, pageEnd: 3 }],
      topics: [{ code: '001', en: 'A Classroom', vi: 'Lớp học', viSach: 'Lớp Học', pageStart: 2, pageEnd: 3 }],
    }));
    const word = (o) => ({ no: '1', word: 'chalkboard', viSach: 'bảng', vi: 'bảng', pos: 'n', ipa: '/ˈtʃɔkbɔrd/', example: 'The teacher wrote on the chalkboard.', exampleVi: 'Cô viết lên bảng.', section: '', note: '', ...o });
    const put = (b, words) => fs.writeFileSync(path.join(root, `work/oxford/trang/b00${b}.json`), JSON.stringify({ bookPage: b, printedPage: b, topic: '001', words }));
    put(2, [word(), word({ no: 'A', word: 'raise your hand', viSach: 'Giơ tay lên.', vi: 'giơ tay', pos: 'phr', ipa: '/reɪz jʊr hænd/' })]);

    let plan = mergeOxford({ root });
    assert.ok(plan.errors.some((e) => /Trang 3 .*chưa có bản chép/.test(e)), plan.errors.join('\n'));
    assert.equal(fs.existsSync(path.join(root, 'data', 'stage-11.json')), false);

    put(3, [word({ no: '8', word: 'airport', viSach: 'phi trường', vi: 'sân bay' })]);
    plan = mergeOxford({ root });
    assert.deepEqual(plan.errors, []);
    const st = JSON.parse(fs.readFileSync(path.join(root, 'data', 'stage-11.json'), 'utf8'));
    assert.equal(st.book, 'oxford');
    assert.equal(st.title, 'Phần 1 · Ngôn ngữ hằng ngày');
    assert.deepEqual(st.units, [{ code: '001', title: 'Lớp học – A Classroom', pageStart: 1002, pageEnd: 1003 }]);
    assert.deepEqual(st.pages.map((p) => [p.page, p.bookPage, p.words.length]), [[1002, 2, 2], [1003, 3, 1]]);
    assert.equal(st.pages[0].words[0].note, '');                       // nghĩa sách = nghĩa hiện đại: không ghi chú
    assert.equal(st.pages[0].words[1].note, '');                       // chỉ khác viết hoa/dấu chấm: không ghi chú
    assert.equal(st.pages[1].words[0].note, 'Sách in: phi trường');

    const c = buildCatalog(root);
    assert.equal(c.stages.find((s) => s.stage === 11).book, 'oxford');
    assert.equal(c.pages['1002'].bookPage, 2);
    assert.equal(c.pages['1002'].localized, false);
    assert.deepEqual(st.pages[0].words.map((w) => [w.id, w.no]), [['ox2_1', '1'], ['ox2_a', 'A']], 'giữ số trên tranh, id ổn định theo số');
    assert.deepEqual([c.words[0].id, c.words[0].no], ['ox2_1', '1']);
    parseCatalogJs(buildCatalogJs(c));

    // Gộp lại: thiếu --force thì không ghi đè; có --force thì ghi; Stage của sách khác thì không bao giờ
    const before = fs.readFileSync(path.join(root, 'data', 'stage-11.json'), 'utf8');
    put(3, [word({ no: '8', word: 'airport', viSach: 'phi trường', vi: 'sân bay' }), word({ no: '9', word: 'gate', viSach: 'cổng', vi: 'cổng' })]);
    plan = mergeOxford({ root });
    assert.ok(plan.errors.some((e) => /stage-11\.json đã có: không ghi đè/.test(e)), plan.errors.join('\n'));
    assert.equal(fs.readFileSync(path.join(root, 'data', 'stage-11.json'), 'utf8'), before);
    plan = mergeOxford({ root, force: true });
    assert.deepEqual(plan.errors, []);
    const st2 = JSON.parse(fs.readFileSync(path.join(root, 'data', 'stage-11.json'), 'utf8'));
    assert.deepEqual(st2.pages[1].words.map((w) => w.id), ['ox3_8', 'ox3_9']);
    assert.equal(st2.pages[0].words[0].id, 'ox2_1', 'thêm từ ở trang sau không đổi id từ cũ');
    assert.deepEqual(fs.readdirSync(path.join(root, 'data')).filter((f) => f.endsWith('.tmp')), [], 'không để lại tệp tạm');
    fs.writeFileSync(path.join(root, 'data', 'stage-11.json'), JSON.stringify({ stage: 11, title: '4800', pages: [] }));
    plan = mergeOxford({ root, force: true });
    assert.ok(plan.errors.some((e) => /sách khác: không bao giờ ghi đè/.test(e)), plan.errors.join('\n'));

    // Trùng số trên một trang: cảnh báo, id theo vị trí
    put(2, [word(), word({ word: 'board' })]);
    const p2 = (await import('../visual-dict/oxford-merge.mjs')).planOxford((await import('../visual-dict/oxford-merge.mjs')).readOxfordInput(root));
    assert.ok(p2.warnings.some((w) => /trùng số trên tranh/.test(w)));
    assert.equal(p2.stages.get(11).pages[0].words[1].id, undefined);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Từ điển Hình ảnh: "đã có trong sổ" theo luật chung sameWord (từ + loại từ), khối "Cũng có ở" liệt kê cùng từ ở chỗ khác và nút thêm nghĩa khi thẻ thiếu nghĩa này', () => {
  const cat = wordOnlyCatalog();
  const mkWord = (id, word, page, stage, extra = {}) => ({ ...cat.words[1], id, word, key: word, page, stage, unit: stage === 4 ? '039' : '001', bookPage: page - 1, ...extra });
  cat.pages[11].wordIds.push('p011_w03', 'p011_w04');
  cat.pages[3].wordIds.push('p003_w02');
  cat.words.push(
    mkWord('p011_w03', 'check-in', 11, 4, { pos: 'n', vi: 'quầy làm thủ tục' }),
    mkWord('p011_w04', 'trunk', 11, 4, { pos: 'n', vi: 'cốp xe' }),
    mkWord('p003_w02', 'trunk', 3, 1, { pos: 'n', vi: 'thân cây' }),
  );
  const { TA } = loadFeature(cat);
  const page = TA.registry.pages().find((p) => p.id === 'visual-dict');
  const vocab = [
    { id: 'c1', word: 'check in', pos: 'v', meaning: 'làm thủ tục' },
    { id: 'c2', word: 'Trunk', pos: 'n', meaning: 'thân cây' },
  ];
  const out = (word) => String(page.render({ state: { notes: [], vocab }, query: { stage: '4', page: '11', word } }));
  // check in (động từ) không phải check-in (danh từ): chưa có trong sổ
  assert.match(out('p011_w03'), /data-vd-add="p011_w03"/);
  // trunk đã có (khác hoa thường), thẻ thiếu nghĩa "cốp xe" → có nút thêm nghĩa; có khối cùng từ ở trang khác
  const t = out('p011_w04');
  assert.match(t, /Đã có trong lịch ôn/);
  assert.match(t, /data-vd-add-sense="p011_w04"/);
  assert.match(t, /Cũng có ở 1 chỗ khác/);
  assert.match(t, /thân cây/);
  // Thẻ đã có đủ nghĩa thì không hiện nút
  vocab[1].meaning = 'thân cây; cốp xe';
  assert.doesNotMatch(out('p011_w04'), /data-vd-add-sense/);
  assert.equal(TA.visualDict.occurrences(TA.visualDict.wordById('p011_w03')).length, 0);
});
