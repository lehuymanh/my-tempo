/**
 * v8-3 "Oxford trỏ ảnh" (lô 0, chỉ mã): toạ độ số trên tranh (marks) và vùng tranh (focus) của sách Oxford.
 *   1. khuôn + làm sạch: tools/lib/oxford-geo.mjs và js/domain/visual-dict.js cùng luật;
 *   2. kiểm tự động: mỗi số có chấm, không chấm mồ côi, vùng chứa chấm, bảng độ phủ (checkGeo, oxford-check.mjs);
 *   3. gộp (oxford-merge) đổi trang in sang trang catalog, catalog (Node) chép marks/focus;
 *   4. trang sách: nút số trên tranh, chọn từ khoanh số, Tấm lọc đỏ ẩn danh sách, công cụ lấy toạ độ không lưu gì;
 *   5. mặt sau thẻ ôn: đúng mục nguồn (vdRefs, nhãn sách), đúng tên sách, khung vùng tranh cắt bằng CSS;
 *   6. nhập bộ sách thứ hai gộp nghĩa vào thẻ đã có thay vì bỏ qua; nhãn "Nhập Phần", tên Phần; nhãn câu ví dụ trung thực.
 * Mọi dữ liệu là trang giả tự đặt (apple, banana…), không có chữ, ảnh hay toạ độ của sách thật.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cleanMark, cleanFocus, checkGeo, focusContains, fromBookRefs } from '../lib/oxford-geo.mjs';
import { buildCatalog } from '../lib/visual-dict-words.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));

// ---------- Catalog giả: trang 28–29 của một "sách tranh" (Phần 2), 4 từ đánh số, 1 từ trùng chính tả bên 4800 ----------
function fakeCatalog({ geo = true } = {}) {
  const w = (id, word, no, page, extra = {}) => ({
    id, word, key: word, ipa: '', pos: 'n', vi: `nghĩa ${word}`, collocation: '', example: `I like the ${word}.`, exampleVi: '', note: '',
    stage: page > 1000 ? 12 : 1, unit: page > 1000 ? '050' : '001', unitTitle: page > 1000 ? 'Trái cây – Fruit' : 'Khu phố',
    page, bookPage: page > 1000 ? page - 1000 : page - 1, bbox: null, meaningBbox: null, cropId: '', ...(no ? { no } : {}), ...extra,
  });
  const words = [
    w('ox28_1', 'apple', '1', 1028, geo ? { marks: [{ x: 0.2, y: 0.3 }], focus: { x: 0.1, y: 0.2, w: 0.2, h: 0.2 } } : {}),
    w('ox28_2', 'banana', '2', 1028, geo ? { marks: [{ x: 0.5, y: 0.5 }] } : {}),
    w('ox28_3', 'cherry', '3', 1028, geo ? { marks: [{ x: 7, y: 0.5 }], focus: { x: 0.9, y: 0.9, w: 0.5, h: 0.5 } } : {}),   // sai khuôn: bị bỏ
    w('ox29_4', 'pear', '4', 1029, geo ? { marks: [{ x: 0.8, y: 0.1, page: 1028 }] } : {}),                                  // số in ở trang đối diện
    w('ox29_x', 'plum', '', 1029, geo ? { marks: [{ x: 0.4, y: 0.4 }] } : {}),                                             // mồ côi: không có số
    w('p003_w01', 'trunk', '', 3, { pos: 'n', vi: 'cốp xe', cropId: 'c1' }),
    w('ox29_5', 'trunk', '5', 1029, { vi: 'thân cây', ...(geo ? { marks: [{ x: 0.3, y: 0.6 }], focus: { x: 0.2, y: 0.5, w: 0.3, h: 0.3 } } : {}) }),
  ];
  const pg = (page, stage, ids) => ({ page, bookPage: page > 1000 ? page - 1000 : page - 1, stage, unit: stage === 12 ? '050' : '001', unitTitle: stage === 12 ? 'Trái cây – Fruit' : 'Khu phố',
    kind: 'content', sections: [], w: 1000, h: 1300, origSrc: `tai-lieu/visual-toeic/pages/p${page}.webp`, viSrc: `tai-lieu/visual-toeic/pages/p${page}.webp`,
    localized: page < 1000, wordIds: ids, cropIds: [] });
  return {
    version: 1, source: 'fixture', totalPages: 10,
    stages: [
      { stage: 1, title: 'Đô thị', subtitle: '', pageStart: 3, pageEnd: 3, localizedPages: 1, wordCount: 1 },
      { stage: 12, book: 'oxford', title: 'Phần 2 · Trái cây giả', subtitle: '', pageStart: 1028, pageEnd: 1029, localizedPages: 2, wordCount: 6 },
    ],
    units: [{ stage: 1, code: '001', title: 'Khu phố', pageStart: 3, pageEnd: 3 }, { stage: 12, code: '050', title: 'Trái cây – Fruit', pageStart: 1028, pageEnd: 1029 }],
    pages: { 3: pg(3, 1, ['p003_w01']), 1028: pg(1028, 12, ['ox28_1', 'ox28_2', 'ox28_3']), 1029: pg(1029, 12, ['ox29_4', 'ox29_x', 'ox29_5']) },
    crops: { c1: { id: 'c1', page: 3, unit: '001', unitTitle: 'Khu phố', caption: '', src: 'tai-lieu/visual-toeic/crops/c1.webp' } },
    words,
  };
}

const BASE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/vocab.js', 'js/domain/vocab-packs.js', 'js/domain/visual-dict.js',
  'js/features/shared/views.js', 'js/features/shared/dict-view.js'];

function load(catalog, { feature = false } = {}) {
  const window = { addEventListener() {}, TA_VISUAL_DICT: catalog };
  const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {} } });
  for (const f of [...BASE, ...(feature ? ['js/features/visual-dict.js'] : [])]) vm.runInContext(read(f), ctx, { filename: f });
  const TA = window.TA;
  TA.ui = TA.ui || { canSpeak: () => false, toast() {} };
  const render = (query, state = { notes: [], vocab: [] }) => String(TA.registry.pages().find((p) => p.id === 'visual-dict').render({ state, query }));
  return { TA, render, ctx };
}

// ---------- 1. Khuôn và làm sạch ----------
test('oxford-geo: chấm, vùng hợp lệ được làm tròn 4 chữ số; sai khuôn, ngoài trang, trang không liền kề bị từ chối', () => {
  assert.deepEqual(cleanMark({ x: 0.123456, y: 0.5 }, 1028).value, { x: 0.1235, y: 0.5 });
  assert.deepEqual(cleanMark({ x: 0.1, y: 0.2, page: 1029 }, 1028).value, { x: 0.1, y: 0.2, page: 1029 });
  assert.deepEqual(cleanMark({ x: 0.1, y: 0.2, page: 1028 }, 1028).value, { x: 0.1, y: 0.2 }, 'trang của chính từ thì bỏ page');
  for (const bad of [null, [], { x: 1.2, y: 0 }, { x: '0.1', y: 0.1 }, { x: 0.1 }, { x: 0.1, y: 0.1, page: 1030 }, { x: 0.1, y: 0.1, page: 'a' }]) {
    assert.ok(cleanMark(bad, 1028).error, JSON.stringify(bad));
  }
  assert.deepEqual(cleanFocus({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, 1028).value, { x: 0.1, y: 0.2, w: 0.3, h: 0.4 });
  for (const bad of [{ x: 0.9, y: 0, w: 0.2, h: 0.1 }, { x: 0, y: 0, w: 0, h: 0.1 }, { x: 0, y: 0, w: 0.1 }, [0, 0, 1, 1]]) assert.ok(cleanFocus(bad, 1028).error, JSON.stringify(bad));
  assert.equal(focusContains({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, { x: 0.2, y: 0.2 }, 1028), true);
  assert.equal(focusContains({ x: 0.1, y: 0.1, w: 0.2, h: 0.2, page: 1029 }, { x: 0.2, y: 0.2 }, 1028), false, 'khác trang');
  assert.deepEqual(fromBookRefs({ x: 0.1, y: 0.2, bookPage: 29 }), { x: 0.1, y: 0.2, page: 1029 });
  assert.deepEqual(fromBookRefs({ x: 0.1, y: 0.2 }), { x: 0.1, y: 0.2 });
});

test('Làm sạch toạ độ: công cụ Node và ứng dụng (TA.visualDict.cleanMark/cleanFocus) nhận và từ chối như nhau', () => {
  const { TA } = load(fakeCatalog());
  const marks = [{ x: 0.5, y: 0.5 }, { x: 0.123456, y: 0.98765 }, { x: 0, y: 1 }, { x: -0.1, y: 0.2 }, { x: 0.2, y: 0.2, page: 1027 },
    { x: 0.2, y: 0.2, page: 1030 }, { x: NaN, y: 0 }, null, 'x', { x: 1, y: 1.0000001 }];
  for (const m of marks) assert.deepEqual(plain(TA.visualDict.cleanMark(m, 1028)), cleanMark(m, 1028).value ?? null, JSON.stringify(m));
  const focuses = [{ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, { x: 0.6, y: 0, w: 0.5, h: 0.1 }, { x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: -1, h: 1 },
    { x: 0.1, y: 0.1, w: 0.1, h: 0.1, page: 1029 }, { x: 0.1, y: 0.1, w: 0.1, h: 0.1, page: 1.5 }, {}];
  for (const f of focuses) assert.deepEqual(plain(TA.visualDict.cleanFocus(f, 1028)), cleanFocus(f, 1028).value ?? null, JSON.stringify(f));
});

// ---------- 2. Kiểm tự động ----------
test('checkGeo: số thiếu chấm, chấm mồ côi, vùng không chứa chấm, chấm sang trang không có, chấm trùng chỗ; bảng độ phủ từng trang', () => {
  const pages = [
    { page: 1028, bookPage: 28, words: [
      { no: '1', word: 'apple', marks: [{ x: 0.2, y: 0.3 }], focus: { x: 0.1, y: 0.2, w: 0.2, h: 0.2 } },
      { no: '2', word: 'banana' },                                                              // trang đang trỏ dở: thiếu chấm
      { no: '3', word: 'cherry', marks: [{ x: 0.6, y: 0.6 }], focus: { x: 0.1, y: 0.1, w: 0.1, h: 0.1 } }, // vùng không chứa chấm
      { word: 'plum', marks: [{ x: 0.4, y: 0.4 }] },                                            // mồ côi
      { no: '4', word: 'pear', marks: [{ x: 0.2005, y: 0.3 }] },                                // trùng chỗ số 1
    ] },
    { page: 1029, bookPage: 29, words: [{ no: '5', word: 'fig' }, { no: '6', word: 'kiwi', marks: [{ x: 0.5, y: 0.5, page: 1030 }] }] },
    { page: 1031, bookPage: 31, words: [{ no: '1', word: 'lime' }] },
  ];
  const r = checkGeo(pages);
  const has = (re) => r.errors.some((e) => re.test(e));
  assert.ok(has(/Tr\.28: 1 số chưa có chấm \(2\)/), r.errors.join('\n'));
  assert.ok(has(/Tr\.28 số \? "plum": .*mồ côi/));
  assert.ok(has(/Tr\.28 số 3 "cherry": vùng tranh không chứa chấm/));
  assert.ok(has(/kiwi.*trang 1030 không phải trang của từ \(1029\)|kiwi.*trang 1030/), 'chấm sang trang không liền kề / không có');
  assert.ok(r.warnings.some((w) => /pear.*trùng chỗ/.test(w)));
  assert.ok(!has(/Tr\.31/), 'trang chưa bắt đầu trỏ: chưa phải lỗi');
  const p28 = r.pages.find((p) => p.page === 1028);
  assert.deepEqual([p28.nos, p28.marked, p28.focus, p28.status], [4, 3, 2, 'do']);
  assert.equal(r.pages.find((p) => p.page === 1031).status, 'chua');
  assert.ok(checkGeo(pages, { strict: true }).errors.some((e) => /Tr\.31: 1 số chưa có chấm/.test(e)), '--strict: trang chưa trỏ cũng là lỗi');
  assert.ok(checkGeo(pages, { partial: 'warn' }).warnings.some((w) => /Tr\.28: 1 số chưa có chấm/.test(w)));
  // Trang đủ
  const ok = checkGeo([{ page: 1028, bookPage: 28, words: [{ no: '1', word: 'a', marks: [{ x: 0.5, y: 0.5 }], focus: { x: 0.4, y: 0.4, w: 0.2, h: 0.2 } }] }]);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.pages[0].status, 'du');
  assert.equal(ok.totals.pagesDone, 1);
});

test('oxford-check.mjs: đọc Stage Oxford, in độ phủ, lỗi thì mã 2; --trang đọc bản chép với trang in; không ghi tệp nào', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-oxcheck-'));
  try {
    fs.mkdirSync(path.join(root, 'data'), { recursive: true });
    fs.mkdirSync(path.join(root, 'work/oxford/trang'), { recursive: true });
    const stage = (words) => JSON.stringify({ stage: 12, book: 'oxford', title: 'Phần 2 · Giả', units: [], pages: [{ page: 1028, bookPage: 28, words }] });
    fs.writeFileSync(path.join(root, 'data/stage-12.json'), stage([{ no: '1', word: 'apple', marks: [{ x: 0.2, y: 0.2 }] }, { no: '2', word: 'banana', marks: [{ x: 0.5, y: 0.5 }] }]));
    fs.writeFileSync(path.join(root, 'data/stage-01.json'), JSON.stringify({ stage: 1, pages: [{ page: 3, words: [{ word: 'x', marks: [{ x: 9, y: 9 }] }] }] }));
    // readdirSync trả đường dẫn theo dấu tách của hệ điều hành (\ trên Windows): đổi về / để so
    const ls = () => fs.readdirSync(root, { recursive: true }).map((p) => p.split(path.sep).join('/')).sort();
    const before = ls();
    let r = spawnSync(process.execPath, [path.join(ROOT, 'tools/visual-dict/oxford-check.mjs'), '--root', root], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Tr\. 28\s+2\/2 .*100%.*đủ/);
    assert.match(r.stdout, /Tổng: 2\/2 số có chấm/);
    fs.writeFileSync(path.join(root, 'data/stage-12.json'), stage([{ no: '1', word: 'apple', marks: [{ x: 0.2, y: 0.2 }] }, { no: '2', word: 'banana' }]));
    r = spawnSync(process.execPath, [path.join(ROOT, 'tools/visual-dict/oxford-check.mjs'), '--root', root, '--json'], { encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.equal(JSON.parse(r.stdout).pages[0].missing[0], '2');
    // Bản chép trang: chấm ở trang đối diện ghi bookPage (trang in)
    fs.writeFileSync(path.join(root, 'work/oxford/trang/b028.json'), JSON.stringify({ bookPage: 28, words: [{ no: '1', word: 'apple', marks: [{ x: 0.2, y: 0.2 }] }] }));
    fs.writeFileSync(path.join(root, 'work/oxford/trang/b029.json'), JSON.stringify({ bookPage: 29, words: [{ no: '4', word: 'pear', marks: [{ x: 0.7, y: 0.1, bookPage: 28 }] }] }));
    r = spawnSync(process.execPath, [path.join(ROOT, 'tools/visual-dict/oxford-check.mjs'), '--root', root, '--trang'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Tổng: 2\/2 số có chấm/);
    assert.deepEqual(ls(), [...before, 'work/oxford/trang/b028.json', 'work/oxford/trang/b029.json'].sort());
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

// ---------- 3. Gộp và catalog ----------
test('oxford-merge: marks/focus theo trang in thành trang catalog; sai khuôn, mồ côi là lỗi (không ghi gì); catalog Node chép nguyên', async () => {
  const { mergeOxford } = await import('../visual-dict/oxford-merge.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-oxgeo-'));
  try {
    for (const d of ['data', 'pages', 'work/oxford/trang']) fs.mkdirSync(path.join(root, d), { recursive: true });
    fs.writeFileSync(path.join(root, 'pages', 'manifest.json'), JSON.stringify({ totalPages: 10, pages: { 1028: { w: 1000, h: 1300 }, 1029: { w: 1000, h: 1300 } } }));
    fs.writeFileSync(path.join(root, 'work/oxford/chu-de.json'), JSON.stringify({
      parts: [{ stage: 12, no: 2, en: 'Fake Fruit', vi: 'Trái cây giả', pageStart: 28, pageEnd: 29 }],
      topics: [{ code: '050', en: 'Fruit', vi: 'Trái cây', viSach: 'Trái cây', pageStart: 28, pageEnd: 29 }],
    }));
    const wd = (o) => ({ word: 'apple', viSach: 'táo', vi: 'táo', pos: 'n', ipa: '/ˈæpəl/', example: 'An apple a day.', exampleVi: '', ...o });
    const put = (b, words) => fs.writeFileSync(path.join(root, `work/oxford/trang/b0${b}.json`), JSON.stringify({ bookPage: b, topic: '050', words }));
    put(28, [wd({ no: '1', marks: [{ x: 0.2, y: 0.3 }], focus: { x: 0.1, y: 0.2, w: 0.2, h: 0.2 } }), wd({ no: '2', word: 'banana', marks: [{ x: 3, y: 0.5 }] })]);
    put(29, [wd({ no: '4', word: 'pear', marks: [{ x: 0.8, y: 0.1, bookPage: 28 }] }), wd({ word: 'plum', marks: [{ x: 0.4, y: 0.4 }] })]);
    let plan = mergeOxford({ root });
    assert.ok(plan.errors.some((e) => /banana.*0–1/.test(e)), plan.errors.join('\n'));
    assert.ok(plan.errors.some((e) => /plum.*mồ côi/.test(e)), plan.errors.join('\n'));
    assert.equal(fs.existsSync(path.join(root, 'data/stage-12.json')), false, 'có lỗi thì không ghi');

    put(28, [wd({ no: '1', marks: [{ x: 0.2, y: 0.3 }], focus: { x: 0.1, y: 0.2, w: 0.2, h: 0.2 } }), wd({ no: '2', word: 'banana' })]);
    put(29, [wd({ no: '4', word: 'pear', marks: [{ x: 0.8, y: 0.1, bookPage: 28 }] })]);
    plan = mergeOxford({ root });
    assert.deepEqual(plan.errors, []);
    assert.ok(plan.warnings.some((w) => /Tr\.28: 1 số chưa có chấm \(2\)/.test(w)), 'trang trỏ dở chỉ là cảnh báo khi gộp');
    const st = JSON.parse(fs.readFileSync(path.join(root, 'data/stage-12.json'), 'utf8'));
    assert.deepEqual(st.pages[0].words[0].marks, [{ x: 0.2, y: 0.3 }]);
    assert.deepEqual(st.pages[0].words[0].focus, { x: 0.1, y: 0.2, w: 0.2, h: 0.2 });
    assert.equal(st.pages[0].words[1].marks, undefined, 'từ chưa có chấm: không có trường marks');
    assert.deepEqual(st.pages[1].words[0].marks, [{ x: 0.8, y: 0.1, page: 1028 }], 'trang in 28 → trang catalog 1028');
    const cat = buildCatalog(root);
    assert.deepEqual(cat.words.find((w) => w.id === 'ox29_4').marks, [{ x: 0.8, y: 0.1, page: 1028 }]);
    assert.deepEqual(cat.words.find((w) => w.id === 'ox28_1').focus, { x: 0.1, y: 0.2, w: 0.2, h: 0.2 });
    assert.equal('marks' in cat.words.find((w) => w.id === 'ox28_2'), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('oxford-merge: khung nhãn bbox và ô nghĩa meaningBbox (đo từ OCR) được chép, làm tròn; sai khuôn là lỗi', async () => {
  const { mergeOxford } = await import('../visual-dict/oxford-merge.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-oxbbox-'));
  try {
    for (const d of ['data', 'pages', 'work/oxford/trang']) fs.mkdirSync(path.join(root, d), { recursive: true });
    fs.writeFileSync(path.join(root, 'pages', 'manifest.json'), JSON.stringify({ totalPages: 10, pages: { 1028: { w: 1000, h: 1300 } } }));
    fs.writeFileSync(path.join(root, 'work/oxford/chu-de.json'), JSON.stringify({
      parts: [{ stage: 12, no: 2, en: 'Fake Fruit', vi: 'Trái cây giả', pageStart: 28, pageEnd: 28 }],
      topics: [{ code: '050', en: 'Fruit', vi: 'Trái cây', viSach: '', pageStart: 28, pageEnd: 28 }],
    }));
    const wd = (o) => ({ word: 'apple', viSach: '', vi: 'táo', pos: 'n', ipa: '/ˈæpəl/', example: 'An apple a day.', exampleVi: '', ...o });
    const put = (words) => fs.writeFileSync(path.join(root, 'work/oxford/trang/b028.json'), JSON.stringify({ bookPage: 28, topic: '050', words }));
    put([wd({ no: '1', bbox: [0.1, 0.2, 1.3, 0.02] }), wd({ no: '2', word: 'pear', meaningBbox: 'dưới nhãn' })]);
    let plan = mergeOxford({ root });
    assert.ok(plan.errors.some((e) => /apple.*bbox phải là/.test(e)), plan.errors.join('\n'));
    assert.ok(plan.errors.some((e) => /pear.*meaningBbox phải là/.test(e)), plan.errors.join('\n'));
    assert.equal(fs.existsSync(path.join(root, 'data/stage-12.json')), false, 'có lỗi thì không ghi');

    put([wd({ no: '1', bbox: [0.123456, 0.2, 0.15, 0.02], meaningBbox: [0.15, 0.222, 0.14, 0.017] }), wd({ no: '2', word: 'pear' })]);
    plan = mergeOxford({ root });
    assert.deepEqual(plan.errors, []);
    const st = JSON.parse(fs.readFileSync(path.join(root, 'data/stage-12.json'), 'utf8'));
    assert.deepEqual(st.pages[0].words[0].bbox, [0.1235, 0.2, 0.15, 0.02]);
    assert.deepEqual(st.pages[0].words[0].meaningBbox, [0.15, 0.222, 0.14, 0.017]);
    assert.equal('bbox' in st.pages[0].words[1], false, 'từ chưa đo: không có trường bbox');
    const cat = buildCatalog(root);
    assert.deepEqual(cat.words.find((w) => w.id === 'ox28_1').meaningBbox, [0.15, 0.222, 0.14, 0.017]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('Python render chép marks/focus vào catalog như bản Node', () => {
  const py = read('tools/lib/visual-dict-render.py');
  assert.match(py, /entry\["marks"\] = w\["marks"\]/);
  assert.match(py, /entry\["focus"\] = w\["focus"\]/);
});

// ---------- 4. Ứng dụng: nạp, chấm trên trang, Tấm lọc đỏ, công cụ toạ độ ----------
test('TA.visualDict: toạ độ đã làm sạch khi nạp; sai khuôn và mồ côi bị bỏ; chấm trang đối diện; catalog không có toạ độ thì rỗng', () => {
  const { TA } = load(fakeCatalog());
  const V = TA.visualDict;
  assert.deepEqual(plain(V.wordById('ox28_1').marks), [{ x: 0.2, y: 0.3 }]);
  assert.deepEqual(plain(V.wordById('ox28_3').marks), [], 'x = 7 bị bỏ');
  assert.equal(V.wordById('ox28_3').focus, null);
  assert.deepEqual(plain(V.wordById('ox29_x').marks), [], 'chấm mồ côi bị bỏ');
  assert.equal(V.geoDropped(), 3);
  assert.deepEqual(plain(V.marksOn(1028)).map((m) => `${m.no}@${m.home}`), ['1@1028', '2@1028', '4@1029'], 'số 4 của trang 29 in ở trang 28');
  assert.deepEqual(plain(V.marksOn(1029)).map((m) => m.no), ['5']);
  assert.deepEqual(plain(V.wordById('p003_w01').marks), []);

  const bare = load(fakeCatalog({ geo: false })).TA.visualDict;
  assert.deepEqual(plain(bare.marksOn(1028)), []);
  assert.equal(bare.focusView(bare.wordById('ox28_1')), null);
  assert.equal(bare.geoDropped(), 0);
});

test('focusView: khung nhìn quanh vùng tranh (nới lề, kẹp trong trang), viền vùng và vòng chấm theo khung; chỉ có chấm thì lấy ô quanh chấm', () => {
  const { TA } = load(fakeCatalog());
  const V = TA.visualDict;
  const v = plain(V.focusView(V.wordById('ox28_1')));
  assert.equal(v.page, 1028);
  assert.equal(v.src, 'tai-lieu/visual-toeic/pages/p1028.webp');
  // vùng 0.2 × 0.2, lề 0.35 mỗi bên → 0.34 × 0.34, tâm (0.2, 0.3)
  assert.deepEqual(v.view, { x: 0.03, y: 0.13, w: 0.34, h: 0.34 });
  assert.deepEqual(v.box, { x: 0.2059, y: 0.2059, w: 0.5882, h: 0.5882 });
  assert.deepEqual(v.ring, { x: 0.5, y: 0.5 });
  assert.equal(v.aspect, Math.round((0.34 * 1000) / (0.34 * 1300) * 10000) / 10000);
  const m = plain(V.focusView(V.wordById('ox28_2')));
  assert.equal(m.box, null);
  assert.deepEqual(m.ring, { x: 0.5, y: 0.5 }, 'chỉ có chấm: chấm ở giữa khung');
  const edge = plain(V.focusView(V.wordById('ox29_4')));
  assert.equal(edge.page, 1028, 'chấm ở trang đối diện: khung lấy ảnh trang đó');
  assert.ok(edge.view.x + edge.view.w <= 1 && edge.view.y >= 0, 'khung kẹp trong trang');
});

test('Trang sách: nút số đúng chỗ trên tranh, chọn từ khoanh số và làm mờ số khác, số trang đối diện mở trang có từ; không có toạ độ thì không có nút', () => {
  const { render } = load(fakeCatalog(), { feature: true });
  const out = render({ page: '1028' });
  assert.match(out, /class="vd-mark" style="left:20\.00%;top:30\.00%" data-vd-mark-id="ox28_1" data-vd-select="ox28_1" aria-pressed="false" aria-label="Số 1: apple, nghĩa apple"/);
  assert.match(out, /class="vd-mark is-foreign"[^>]*data-vd-jump-page="1029" data-vd-jump-word="ox29_4"/);
  assert.doesNotMatch(out, /has-mark-sel/);
  assert.match(out, /data-vd-row="ox28_1"/, 'dòng danh sách mang id để rê chuột sáng số');
  const sel = render({ page: '1028', word: 'ox28_2' });
  assert.match(sel, /vd-canvas[^"]*has-mark-sel/);
  assert.match(sel, /class="vd-mark is-selected"[^>]*data-vd-mark-id="ox28_2"[^>]*aria-pressed="true"/);
  // Từ có vùng tranh nhưng không có ảnh cắt: ô chi tiết hiện khung cắt bằng CSS
  const withFocus = render({ page: '1028', word: 'ox28_1' });
  assert.match(withFocus, /class="vd-thumb"/);
  assert.match(withFocus, /vd-thumb__box/);
  // Từ mà số in ở trang đối diện: nút mở trang đó
  assert.match(render({ page: '1029', word: 'ox29_4' }), /data-vd-jump-page="1028" data-vd-jump-word="ox29_4"[^>]*>.*Số 4 ở trang bên \(tr\. 28\)/s);
  // Câu ví dụ ghi đúng là do trợ lý soạn
  assert.match(withFocus, /Ví dụ do trợ lý soạn/);
  assert.doesNotMatch(withFocus, /Ví dụ thực tế/);
  // Không có toạ độ: trang như cũ, không nút số, không khung
  const bare = load(fakeCatalog({ geo: false }), { feature: true }).render({ page: '1028', word: 'ox28_1' });
  assert.doesNotMatch(bare, /class="vd-mark|vd-thumb|has-mark-sel/);
  assert.match(bare, /data-vd-select="ox28_1"/);
  assert.doesNotMatch(out + sel + bare, /undefined|NaN/);
});

test('Tấm lọc đỏ ở trang Oxford: ẩn danh sách từ, chỉ còn số (trên tranh và lưới số); nút số không đọc ra từ; 4800 giữ cách cũ', () => {
  const { TA, render, ctx: vmCtx } = load(fakeCatalog(), { feature: true });
  const page = TA.registry.pages().find((p) => p.id === 'visual-dict');
  // Bật Tấm lọc đỏ bằng chính nút của trang (trạng thái đọc nằm trong module): mount với DOM giả tối thiểu
  const handlers = {};
  const root = { querySelector: () => null, querySelectorAll: () => [] };
  const ctx = { query: { page: '1028' }, state: { notes: [], vocab: [] }, on: (ev, sel, fn) => { handlers[`${ev} ${sel}`] = fn; }, cleanup() {}, guard() {}, rerender() {}, setQuery() {} };
  vmCtx.document = { addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  page.mount(root, ctx);
  handlers['click [data-vd-toggle-meanings]']();
  const masked = render({ page: '1028' });
  assert.match(masked, /data-vd-number-mask/);
  assert.match(masked, /class="vd-numgrid"/);
  assert.doesNotMatch(masked, /class="vd-wordlist"/, 'danh sách từ bị ẩn');
  assert.match(masked, /aria-label="Số 1"/);
  assert.doesNotMatch(masked, /aria-label="Số 1: apple/, 'nút số không đọc ra từ khi đang tự nhớ');
  assert.match(masked, /Hiện lại danh sách từ/);
  // Bấm số để kiểm tra: từ hiện ở ô chi tiết
  assert.match(render({ page: '1028', word: 'ox28_1' }), /vd-inspector__term" lang="en">apple/);
  // 4800: vẫn là danh sách có nghĩa bị che, không có lưới số
  const old = render({ page: '3' });
  assert.match(old, /class="vd-wordlist"/);
  assert.doesNotMatch(old, /vd-numgrid/);
  assert.match(old, /Hiện lại nghĩa Việt/);
});

test('Công cụ lấy toạ độ (?toado=1): toạ độ chuẩn hoá, khung kéo, đoạn JSON theo trang in; mã công cụ không ghi dữ liệu, không gọi mạng', () => {
  const { TA, render } = load(fakeCatalog(), { feature: true });
  const V = TA.visualDict;
  assert.deepEqual(plain(V.toNorm(150, 260, { left: 50, top: 0, width: 400, height: 520 })), { x: 0.25, y: 0.5 });
  assert.equal(V.toNorm(10, 10, { left: 50, top: 0, width: 400, height: 520 }), null, 'ngoài ảnh');
  assert.deepEqual(plain(V.rectFrom({ x: 0.5, y: 0.6 }, { x: 0.2, y: 0.1 })), { x: 0.2, y: 0.1, w: 0.3, h: 0.5 });
  assert.equal(V.rectFrom({ x: 0.5, y: 0.5 }, { x: 0.5001, y: 0.6 }), null, 'kéo quá ngắn');
  const snip = JSON.parse(V.geoSnippet({ no: '4', word: 'pear', bookPage: 29 }, { marks: [{ x: 0.8, y: 0.1, bookPage: 28 }], focus: { x: 0.1, y: 0.1, w: 0.2, h: 0.2, bookPage: 29 } }));
  assert.deepEqual(snip, { no: '4', word: 'pear', marks: [{ x: 0.8, y: 0.1, bookPage: 28 }], focus: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } });
  const out = render({ page: '1028', word: 'ox28_1', toado: '1' });
  assert.match(out, /data-vd-coord-canvas/);
  assert.match(out, /Lấy toạ độ \(công cụ soạn dữ liệu\)/);
  assert.match(out, /work\/oxford\/trang\/b028\.json/);
  assert.match(out, /data-vd-coord-out>\{&quot;no&quot;:&quot;1&quot;,&quot;word&quot;:&quot;apple&quot;\}</);
  assert.doesNotMatch(render({ page: '1028' }), /data-vd-coord-canvas|vd-coord/, 'chỉ hiện khi có ?toado=1');
  const src = read('js/features/visual-dict.js');
  const tool = src.slice(src.indexOf('Công cụ lấy toạ độ (?toado=1): bấm'), src.indexOf("ctx.on('click', '[data-vd-speak]'"));
  assert.ok(tool.length > 200);
  assert.doesNotMatch(tool, /TA\.store\.|fetch\(|XMLHttpRequest|localStorage|du-lieu/, 'công cụ không lưu, không gửi gì');
});

// ---------- 5. Mặt sau thẻ ôn ----------
test('Mặt sau thẻ: tra đúng mục nguồn (vdRefs, nhãn sách, nghĩa), không lấy mục đầu cùng chính tả; nhãn đúng tên sách; khung vùng Oxford', () => {
  const { TA } = load(fakeCatalog());
  const V = TA.visualDict;
  // Thẻ tạo từ Oxford có vdRefs: mục Oxford dù 4800 có "trunk" đứng trước và có ảnh cắt
  assert.equal(V.entryForCard({ word: 'trunk', pos: 'n', vdRefs: ['ox29_5'] }).id, 'ox29_5');
  // Thẻ cũ chưa có vdRefs: theo nhãn sách và nghĩa
  assert.equal(V.entryForCard({ word: 'trunk', pos: 'n', tags: ['oxford-pd'], meaning: 'thân cây' }).id, 'ox29_5');
  assert.equal(V.entryForCard({ word: 'trunk', pos: 'n', tags: ['4800-toeic'], meaning: 'cốp xe' }).id, 'p003_w01');
  assert.equal(V.entryForCard({ word: 'trunk', meaning: 'thân cây' }).id, 'ox29_5', 'không nhãn: theo nghĩa của thẻ');
  assert.equal(V.entryForCard({ word: 'apples' }).id, 'ox28_1', 'không mục cùng từ: vẫn tra theo chính tả (số nhiều)');
  assert.equal(V.entryForCard({ word: 'zzz' }), null);
  // Mã mục cũ trỏ sang từ khác (nhập bản sách mới, đánh số lại): bỏ mã, tra theo chữ của thẻ
  assert.equal(V.entryForCard({ word: 'trunk', pos: 'n', vdRefs: ['ox28_1'], meaning: 'thân cây' }).id, 'ox29_5');
  assert.equal(V.entryForCard({ word: 'Apple', vdRefs: ['ox28_1'] }).id, 'ox28_1', 'khác hoa thường vẫn là cùng từ');

  const oxHtml = String(TA.views.cardImage({ word: 'trunk', pos: 'n', vdRefs: ['ox29_5'] }));
  assert.match(oxHtml, /class="vd-thumb card-img"/);
  assert.match(oxHtml, /Oxford Picture Dictionary · Chủ đề 50 \(Trái cây – Fruit\)/);
  assert.doesNotMatch(oxHtml, /4800/);
  assert.match(oxHtml, /img data-media src="tai-lieu\/visual-toeic\/pages\/p1029\.webp"/);
  const old = String(TA.views.cardImage({ word: 'trunk', pos: 'n', tags: ['4800-toeic'], meaning: 'cốp xe' }));
  assert.match(old, /crops\/c1\.webp/);
  assert.match(old, /alt="Minh hoạ 4800 Visual TOEIC cho/);
  // Oxford chưa có toạ độ: không ảnh, không nhãn 4800 sai
  const bare = load(fakeCatalog({ geo: false })).TA;
  assert.equal(String(bare.views.cardImage({ word: 'trunk', pos: 'n', vdRefs: ['ox29_5'] })), '');
  // Khung vùng tranh bấm được: mở trang sách và tô sáng đúng từ
  assert.match(oxHtml, /<a class="vd-thumb__link" href="#\/visual-dict\?page=1029&(amp;)?word=ox29_5" aria-label="Mở trang sách, tô sáng “trunk”">/);
  assert.match(oxHtml, /Mở trang sách, tô sáng từ này<\/a>/);
  assert.match(old, /<a href="#\/visual-dict\?page=3&(amp;)?word=p003_w01" class="vd-thumb__link"/, 'ảnh cắt 4800 cũng bấm được');
  // Chưa có chấm số, vùng hình nhưng có khung chữ đã đo (bbox): khung quanh chỗ in từ trên trang, cũng bấm được
  const lab = fakeCatalog({ geo: false });
  lab.words.find((x) => x.id === 'ox29_5').bbox = [0.6, 0.4, 0.1, 0.02];
  const L = load(lab).TA;
  assert.equal(L.visualDict.focusView(L.visualDict.wordById('ox29_5')), null, 'mặc định (ô chi tiết trên trang sách) không lấy khung chữ');
  const lv = plain(L.visualDict.focusView(L.visualDict.wordById('ox29_5'), { label: true }));
  assert.equal(lv.kind, 'label');
  assert.equal(lv.page, 1029);
  assert.equal(lv.ring, null);
  assert.ok(lv.box && lv.box.x > 0 && lv.box.x + lv.box.w < 1, 'khung chữ nằm trong khung nhìn');
  const labHtml = String(L.views.cardImage({ word: 'trunk', pos: 'n', vdRefs: ['ox29_5'] }));
  assert.match(labHtml, /class="vd-thumb__link" href="#\/visual-dict\?page=1029&(amp;)?word=ox29_5"/);
  assert.match(labHtml, /alt="Chỗ in “trunk” trên trang Oxford Picture Dictionary"/);
});

// ---------- 6. Thẻ và bộ từ ----------
test('Thẻ ghi vdRefs; addSense gộp nghĩa mới như nghĩa riêng kèm nguồn, không lặp nghĩa đã có, giữ lịch ôn', () => {
  const { TA } = load(fakeCatalog());
  const s = { vocab: [] };
  const c = TA.vocab.add(s, { word: 'trunk', pos: 'n', meaning: 'cốp xe', vdRefs: ['p003_w01', 'p003_w01', 'bad id!'] });
  assert.deepEqual(plain(c.vdRefs), ['p003_w01']);
  assert.equal('vdRefs' in TA.vocab.add(s, { word: 'x' }), false, 'không có nguồn sách: không thêm trường');
  const srs = JSON.stringify(c.srs);
  assert.equal(TA.vocab.addSense(s, c, { vi: 'thân cây', source: 'Oxford Picture Dictionary · Chủ đề 50', ref: 'ox29_5', tags: ['oxford-pd'] }), 1);
  assert.equal(c.meaning, 'cốp xe; thân cây');
  assert.match(c.note, /Nghĩa “thân cây”: Oxford Picture Dictionary · Chủ đề 50/);
  assert.deepEqual(plain(c.vdRefs), ['p003_w01', 'ox29_5']);
  assert.ok(c.tags.includes('oxford-pd'));
  assert.equal(JSON.stringify(c.srs), srs, 'lịch ôn giữ nguyên');
  assert.equal(TA.vocab.addSense(s, c, { vi: 'Thân cây', ref: 'ox29_5' }), 0, 'nghĩa đã có: không thêm');
  assert.equal(c.meaning, 'cốp xe; thân cây');
});

test('Nhập bộ sách thứ hai: từ đã có (do sách kia tạo) nhận nghĩa mới như nghĩa riêng thay vì bị bỏ qua; nhập lại không nhân đôi', () => {
  const { TA } = load(fakeCatalog());
  const P = TA.vocabPacks;
  const s = { vocab: [] };
  const run = (id) => {
    const items = P.materialize(id, {});
    const before = new Set(s.vocab.map((v) => v.id));
    const res = TA.vocab.importRows(s, items, { duplicateMode: 'skip' });
    return { res, merged: P.mergeSenses(s, items, before) };
  };
  const a = run('sach-s01');
  assert.equal(a.res.added, 1);
  const trunk = s.vocab.find((v) => v.word === 'trunk');
  assert.deepEqual(plain(trunk.vdRefs), ['p003_w01']);
  const b = run('sach-s12');
  assert.equal(b.res.skipped, 1, 'importRows vẫn không tạo thẻ trùng');
  assert.deepEqual(plain(b.merged), { merged: 1, senses: 1 });
  assert.equal(s.vocab.filter((v) => v.word === 'trunk').length, 1);
  assert.equal(trunk.meaning, 'cốp xe; thân cây');
  assert.match(trunk.note, /Nghĩa “thân cây”: Oxford Picture Dictionary · Chủ đề 50 \(Trái cây – Fruit\)/);
  assert.deepEqual(plain(trunk.vdRefs), ['p003_w01', 'ox29_5']);
  assert.deepEqual(plain(run('sach-s12').merged), { merged: 0, senses: 0 }, 'nhập lại: không thêm gì');
  const apple = s.vocab.find((v) => v.word === 'apple');
  assert.deepEqual(plain(apple.vdRefs), ['ox28_1'], 'thẻ mới của bộ sách ghi id mục');
  // Hộp thoại nối bước gộp và dùng nhãn riêng từng bộ
  const forms = read('js/features/shared/forms.js');
  assert.match(forms, /P\.mergeSenses\(s, items, before, bookCat\(\)\)/);
  assert.match(forms, /p\.importLabel \|\| 'Nhập Stage'/);
  assert.match(forms, /p\.label \|\| String\(p\.title\)/);
});

test('Bộ theo sách: mỗi Phần Oxford có tên riêng và nút "Nhập Phần"; Stage 4800 giữ "Nhập Stage"', () => {
  const { TA } = load(fakeCatalog());
  const list = plain(TA.vocabPacks.bookList());
  const ox = list.find((p) => p.stage === 12);
  assert.equal(ox.title, 'Oxford · Phần 2 · Trái cây giả');
  assert.equal(ox.label, 'Oxford · Phần 2');
  assert.equal(ox.importLabel, 'Nhập Phần');
  const s1 = list.find((p) => p.stage === 1);
  assert.equal(s1.title, 'Stage 01 · Đô thị');
  assert.equal(s1.importLabel, 'Nhập Stage');
});

test('CSS trỏ ảnh: nút số đủ 24 px, có vòng focus, tôn trọng giảm chuyển động; màu lấy từ tokens', () => {
  const css = read('css/pages.css');
  const block = css.slice(css.indexOf('.vd-mark {'), css.indexOf('.vd-numgrid {'));
  assert.match(block, /width: clamp\(24px/);
  assert.match(block, /\.vd-mark:focus-visible/);
  assert.match(block, /prefers-reduced-motion: reduce[\s\S]*\.vd-mark \{ transition: none; \}/);
  assert.match(block, /:root\[data-motion="off"\] \.vd-mark/);
  assert.doesNotMatch(block, /#[0-9a-f]{3,6}\b|rgb\(/i);
  assert.match(read('css/tokens.css'), /--vd-mark-ink:/);
});
