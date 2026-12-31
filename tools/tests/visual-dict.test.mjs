/**
 * Kiểm thử Từ điển Hình ảnh "4800 Visual TOEIC Words" (js/domain/visual-dict.js, js/features/visual-dict.js,
 * tích hợp V.cardImage, dict-view, và ranh giới riêng tư tools/package.mjs).
 * Chạy hoàn toàn offline trong vm, không phụ thuộc việc máy có sẵn tai-lieu/visual-toeic/ hay không.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';
import { collect, assertClean } from '../package.mjs';
import { assessVisualizability } from '../lib/image-pick.mjs';
import { scoreExample, rankExamples } from '../lib/dict.mjs';

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const srvMod = sqliteOk ? await import('../server.mjs') : null;

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function loadDomain({ catalog = null } = {}) {
  const window = { addEventListener() {}, TA_VISUAL_DICT: catalog };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout,
    localStorage: { getItem: () => null, setItem() {} },
  });
  for (const f of [
    'js/core/namespace.js',
    'js/core/utils.js',
    'js/core/html.js',
    'js/core/icons.js',
    'js/core/events.js',
    'js/core/registry.js',
    'js/domain/toeic.js',
    'js/domain/srs.js',
    'js/domain/vocab.js',
    'js/domain/visual-dict.js',
    'js/domain/dict-rank.js',
    'js/features/shared/views.js',
    'js/features/shared/dict-view.js',
    'js/features/shared/dict-engine.js',
  ]) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  return { TA: window.TA, window };
}

/** Thẻ kết quả của hộp Thêm/Sửa cho một từ, chỉ có phần trên máy. */
function entryHtml(TA, word) {
  const E = TA.dictEngine;
  const p = E.panel({ mode: 'dialog' });
  p.set(E.build(null, word, { vd: TA.visualDict.findWord(word) }));
  return String(E.entry(p));
}

const SAMPLE_CATALOG = {
  version: 1,
  source: '4800 Visual TOEIC Words',
  totalPages: 281,
  stages: [
    { stage: 1, title: 'Đô thị, Giao thông & Du lịch', pageStart: 2, pageEnd: 25, localizedPages: 24, wordCount: 4 },
  ],
  units: [
    { stage: 1, code: '001', title: 'Khu phố ①', pageStart: 3, pageEnd: 4 },
    { stage: 1, code: '007', title: 'Đường sắt', pageStart: 15, pageEnd: 16 },
  ],
  crops: {
    s01_p003_inter: {
      id: 's01_p003_inter', page: 3, unit: '001', unitTitle: 'Khu phố ①',
      caption: 'Ngã tư & vỉa hè', src: 'tai-lieu/visual-toeic/crops/s01_p003_inter.webp',
    },
    s01_p016_train: {
      id: 's01_p016_train', page: 16, unit: '007', unitTitle: 'Đường sắt',
      caption: 'Khoang tàu điện', src: 'tai-lieu/visual-toeic/crops/s01_p016_train.webp',
    },
  },
  pages: {
    '3': {
      page: 3, bookPage: 2, stage: 1, unit: '001', unitTitle: 'Khu phố ①', kind: 'content',
      sections: ['Toàn cảnh', 'Lòng đường'], w: 1165, h: 1654,
      origSrc: 'tai-lieu/visual-toeic/pages/p003.webp',
      viSrc: 'tai-lieu/visual-toeic/vi/p003.webp',
      localized: true, wordIds: ['p003_w01', 'p003_w02'], cropIds: ['s01_p003_inter'],
    },
    '16': {
      page: 16, bookPage: 15, stage: 1, unit: '007', unitTitle: 'Đường sắt', kind: 'content',
      sections: ['Đi tàu hỏa'], w: 1165, h: 1654,
      origSrc: 'tai-lieu/visual-toeic/pages/p016.webp',
      viSrc: 'tai-lieu/visual-toeic/vi/p016.webp',
      localized: true, wordIds: ['p016_w01', 'p016_w02'], cropIds: ['s01_p016_train'],
    },
  },
  words: [
    {
      id: 'p003_w01', word: 'curb', key: 'curb', ipa: '/kɜːrb/', pos: 'n', vi: 'lề đường',
      example: '', note: 'Dễ nhầm với curve (khúc cua)', stage: 1, unit: '001', unitTitle: 'Khu phố ①',
      page: 3, bookPage: 2, bbox: [0.08, 0.64, 0.13, 0.05], meaningBbox: [0.085, 0.67, 0.12, 0.018],
      cropId: 's01_p003_inter',
    },
    {
      id: 'p003_w02', word: 'crossing/junction', key: 'crossing/junction', ipa: '/ˈkrɔːsɪŋ/', pos: 'n', vi: 'giao lộ, ngã tư',
      example: '', note: '', stage: 1, unit: '001', unitTitle: 'Khu phố ①',
      page: 3, bookPage: 2, bbox: [0.37, 0.41, 0.21, 0.08], meaningBbox: [0.38, 0.47, 0.19, 0.02],
      cropId: 's01_p003_inter', aliases: ['intersection'],
    },
    {
      id: 'p016_w01', word: '(hand)rail', key: '(hand)rail', ipa: '/ˈhændreɪl/', pos: 'n', vi: 'tay vịn trên tàu',
      example: '', note: '', stage: 1, unit: '007', unitTitle: 'Đường sắt',
      page: 16, bookPage: 15, bbox: [0.13, 0.80, 0.14, 0.05], meaningBbox: [0.135, 0.83, 0.13, 0.018],
      cropId: 's01_p016_train',
    },
    {
      id: 'p016_w02', word: 'vacant[empty] seat', key: 'vacant[empty] seat', ipa: '/ˈveɪkənt siːt/', pos: 'n', vi: 'ghế trống',
      example: 'Is this seat taken?', note: '', stage: 1, unit: '007', unitTitle: 'Đường sắt',
      page: 16, bookPage: 15, bbox: [0.27, 0.56, 0.22, 0.06], meaningBbox: [0.28, 0.60, 0.20, 0.018],
      cropId: '',
    },
  ],
};

test('TA.visualDict: tra từ chính xác gồm dạng ngoặc đơn, ngoặc vuông, gạch chéo, alias và số nhiều', () => {
  const { TA } = loadDomain({ catalog: SAMPLE_CATALOG });
  assert.equal(TA.visualDict.isLoaded(), true);

  const curb = TA.visualDict.findWord('curbs');
  assert.equal(curb?.word, 'curb');
  assert.equal(curb?.crop?.src, 'tai-lieu/visual-toeic/crops/s01_p003_inter.webp');

  assert.equal(TA.visualDict.findWord('handrail')?.id, 'p016_w01');
  assert.equal(TA.visualDict.findWord('rail')?.id, 'p016_w01');
  assert.equal(TA.visualDict.findWord('junction')?.id, 'p003_w02');
  assert.equal(TA.visualDict.findWord('intersection')?.id, 'p003_w02');
  assert.equal(TA.visualDict.findWord('vacant seat')?.id, 'p016_w02');
  assert.equal(TA.visualDict.findWord('empty seat')?.id, 'p016_w02');
  assert.equal(TA.visualDict.findWord('nonexistent-xyz'), null);
});

test('TA.visualDict: tìm kiếm không dấu tiếng Việt, lật trang liền kề và đường dẫn trang sách', () => {
  const { TA } = loadDomain({ catalog: SAMPLE_CATALOG });
  const hits = TA.visualDict.search('le duong');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].word, 'curb');

  assert.deepEqual({ ...TA.visualDict.neighbors(3) }, { prev: null, next: 16 });
  assert.deepEqual({ ...TA.visualDict.neighbors(16) }, { prev: 3, next: null });
  assert.equal(TA.visualDict.firstPage(1), 3);
  assert.equal(TA.visualDict.pageHref(hits[0]), '#/visual-dict?page=3&word=p003_w01');
  assert.equal(TA.visualDict.summary().cropsCount, 2);
});

test('TA.visualDict.search: từ gõ đúng đứng đầu, đếm đủ số khớp dù chỉ trả về vài từ', () => {
  const w = (id, word, vi, example = '', extra = {}) => ({ id, word, key: word, vi, example, note: '', stage: 1, unit: '001', unitTitle: 'Khu phố ①', page: 3, bookPage: 2, bbox: [0, 0, 0.1, 0.1], ...extra });
  const cat = {
    ...SAMPLE_CATALOG,
    words: [
      ...Array.from({ length: 50 }, (_, i) => w(`p003_e${i}`, `word${i}`, 'từ khác', 'Ask the office manager.')),
      w('p003_a', 'manager\'s desk', 'bàn của quản lý'),
      w('p003_b', 'general manager', 'tổng giám đốc'),
      w('p003_c', 'manager★', 'người quản lý, giám đốc'),
      w('p003_d', 'boss', 'sếp', '', { aliases: ['manager'] }),
    ],
  };
  const { TA } = loadDomain({ catalog: cat });
  const hits = TA.visualDict.search('Manager', { limit: 6 });
  assert.deepEqual(Array.from(hits, (x) => x.id), ['p003_c', 'p003_d', 'p003_a', 'p003_b', 'p003_e0', 'p003_e1']);
  assert.equal(hits.total, 54);
  assert.deepEqual(Array.from(TA.visualDict.search('giam doc'), (x) => x.id), ['p003_c', 'p003_b'], 'đúng cả một nghĩa đứng trước nghĩa có chứa');
  assert.equal(TA.visualDict.search('zzz').total, 0);
  // Gõ có dấu: nghĩa Việt đúng dấu đứng trước từ tiếng Anh chỉ trùng khi bỏ dấu
  const ten = loadDomain({ catalog: { ...SAMPLE_CATALOG, words: [w('a', 'ten', 'mười'), w('b', 'tenant', 'người thuê nhà'), w('c', 'first name', 'tên'), w('d', 'signature', 'chữ ký, tên ký')] } }).TA.visualDict;
  assert.deepEqual(Array.from(ten.search('tên'), (x) => x.id), ['c', 'd', 'a', 'b']);
  assert.deepEqual(Array.from(ten.search('ten'), (x) => x.id).slice(0, 2), ['a', 'c']);
  // Dạng viết gộp trong sách: "vacant[empty] seat", "(hand)rail", "crossing/junction"
  const s = loadDomain({ catalog: SAMPLE_CATALOG }).TA.visualDict;
  assert.equal(s.search('handrail')[0]?.word, '(hand)rail');
  assert.equal(s.search('empty seat')[0]?.word, 'vacant[empty] seat');
});

test('TA.visualDict.ensure: fallback êm ái khi máy chưa có tai-lieu/visual-toeic/catalog.js', async () => {
  const { TA } = loadDomain({ catalog: null });
  assert.equal(TA.visualDict.isLoaded(), false);
  const fakeDoc = {
    head: {
      appendChild(el) {
        setTimeout(() => el.onerror && el.onerror(), 0);
      },
    },
    createElement() {
      return { setAttribute() {}, parentNode: { removeChild() {} } };
    },
  };
  const res = await TA.visualDict.ensure({ doc: fakeDoc });
  assert.equal(res, null);
  assert.equal(TA.visualDict.isUnavailable(), true);
  assert.equal(TA.visualDict.findWord('curb'), null);
});

test('V.cardImage & TA.dictView: tự gắn tranh cắt 4800 Visual TOEIC theo đúng thứ tự ưu tiên (và review.js không lộ mặt trước)', () => {
  const { TA } = loadDomain({ catalog: SAMPLE_CATALOG });
  // Ưu tiên 1: ảnh người học tự tải lên
  const htmlUser = String(TA.views.cardImage({ word: 'curb', imageFile: 'user_img_1' }));
  assert.match(htmlUser, /data-file="user_img_1"/);
  assert.doesNotMatch(htmlUser, /s01_p003_inter/);

  // Ưu tiên 3: ảnh cắt từ sách khi thẻ chưa có ảnh riêng
  const htmlBook = String(TA.views.cardImage({ word: 'curb' }));
  assert.match(htmlBook, /tai-lieu\/visual-toeic\/crops\/s01_p003_inter\.webp/);
  assert.match(htmlBook, /#\/visual-dict\?page=3&amp;word=p003_w01/);

  // Thẻ từ điển cũng hiển thị dải minh hoạ cục bộ
  const htmlDict = entryHtml(TA, 'curb');
  assert.match(htmlDict, /dict-visual/);
  assert.match(htmlDict, /lề đường/);

  // review.js chỉ gọi V.cardImage trong backFace, không bao giờ trong frontFace
  const reviewSrc = read('js/features/review.js');
  const frontBlock = reviewSrc.slice(reviewSrc.indexOf('function frontFace'), reviewSrc.indexOf('function backFace'));
  const backBlock = reviewSrc.slice(reviewSrc.indexOf('function backFace'), reviewSrc.indexOf('function cardScreen'));
  assert.doesNotMatch(frontBlock, /cardImage/);
  assert.match(backBlock, /cardImage/);
});

test('Ranh giới bản quyền & đóng gói: tai-lieu/visual-toeic/ không bao giờ lọt vào gói phát hành', () => {
  const names = collect(ROOT);
  const leaked = names.filter((n) => n.startsWith('tai-lieu/visual-toeic/'));
  assert.deepEqual(leaked, [], `Tệp sách cục bộ lọt vào danh sách đóng gói: ${leaked.join(', ')}`);

  assert.throws(() => assertClean(['index.html', 'tai-lieu/visual-toeic/catalog.js']), /riêng tư/);
  assert.throws(() => assertClean(['index.html', 'tai-lieu/visual-toeic/vi/p003.webp']), /riêng tư/);
  assert.throws(() => assertClean(['index.html', 'tai-lieu/visual-toeic/crops/s01_p003_inter.webp']), /riêng tư/);
});

test('assessVisualizability: nhận diện đúng từ cụ thể cần ảnh và tự bỏ qua từ trừu tượng / chức năng', () => {
  assert.equal(assessVisualizability({ word: 'hydrant', meaning: 'trụ nước cứu hỏa', pos: 'n' }).visualizable, true);
  assert.equal(assessVisualizability({ word: 'crane', meaning: 'cần cẩu', pos: 'n' }).visualizable, true);
  assert.equal(assessVisualizability({ word: 'windshield', meaning: 'kính chắn gió', pos: 'n' }).visualizable, true);

  for (const item of [
    { word: 'however', meaning: 'tuy nhiên', pos: 'adv' },
    { word: 'reimburse', meaning: 'hoàn trả chi phí', pos: 'v' },
    { word: 'mandatory', meaning: 'bắt buộc', pos: 'adj' },
    { word: 'subsequently', meaning: 'sau đó', pos: 'adv' },
    { word: 'eligibility', meaning: 'sự đủ điều kiện', pos: 'n' },
    { word: 'although', meaning: 'mặc dù', pos: 'conj' },
  ]) {
    const r = assessVisualizability(item);
    assert.equal(r.visualizable, false, `Kỳ vọng bỏ qua từ trừu tượng: ${item.word}`);
    assert.ok(r.reason.length > 10);
  }
});

test('scoreExample & rankExamples: ưu tiên câu TOEIC thực tế hoàn chỉnh, đẩy mảnh cụt và văn cổ xuống cuối (khớp Node & trình duyệt)', () => {
  const samples = [
    'a sharp curb',
    'Thou shalt heed the curb.',
    'Please wait by the curb until the airport shuttle arrives at Terminal 2.',
  ];
  const rankedNode = rankExamples(samples, 'curb');
  assert.equal(rankedNode[0], samples[2]);
  assert.ok(scoreExample(samples[2], 'curb') > scoreExample(samples[0], 'curb'));
  assert.ok(scoreExample(samples[2], 'curb') > scoreExample(samples[1], 'curb'));

  // Kiểm tra đồng nhất giữa tools/lib/dict.mjs và js/domain/dict.js
  const window = { addEventListener() {} };
  const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/domain/dict.js']) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  const rankedApp = window.TA.dict.rankExamples(samples, 'curb');
  assert.deepEqual([...rankedApp], rankedNode);
});

test('Thẻ từ điển: ví dụ TOEIC & cụm từ của 4800 Visual TOEIC hiện kèm nút dùng khi có sẵn', () => {
  const richCat = JSON.parse(JSON.stringify(SAMPLE_CATALOG));
  richCat.words[0].collocation = 'park along the curb';
  richCat.words[0].example = 'Please wait by the curb until the airport shuttle arrives.';
  richCat.words[0].exampleVi = 'Vui lòng chờ ở lề đường cho đến khi xe trung chuyển sân bay tới.';
  const { TA } = loadDomain({ catalog: richCat });
  const out = entryHtml(TA, 'curb');
  assert.match(out, /data-dict-vd-example="p003_w01"/);
  assert.match(out, /data-dict-vd-colloc="p003_w01"/);
  assert.match(out, /airport shuttle arrives/);
});

test('server.mjs: /tai-lieu/visual-toeic/catalog.js trả 200 text/javascript khi máy cài mới chưa nhập PDF (không gây 404/MIME error)', { skip: sqliteOk ? false : 'Node chưa có node:sqlite' }, async () => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-vd-srv-'));
  const dataDir = path.join(dir, 'du-lieu');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
  const probe = net.createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => r(p)); }));
  const app = await srvMod.createServer({ root: dir, dataDir, port, log: () => {} });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  try {
    const res = await fetch(`http://127.0.0.1:${port}/tai-lieu/visual-toeic/catalog.js`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /text\/javascript/);
    const body = await res.text();
    assert.match(body, /window\.TA_VISUAL_DICT\s*=\s*null/);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('TA.visualDict: sách thứ hai (Oxford, Stage có book "oxford") có nhãn, dòng nguồn, tag và số trang sách riêng; 4800 giữ nhãn cũ', () => {
  const cat = JSON.parse(JSON.stringify(SAMPLE_CATALOG));
  cat.stages.push({ stage: 11, book: 'oxford', title: 'Phần 1 · Ngôn ngữ hằng ngày', pageStart: 1002, pageEnd: 1003, localizedPages: 2, wordCount: 1 });
  cat.units.push({ stage: 11, code: '028', title: 'Nhà bếp – A Kitchen', pageStart: 1002, pageEnd: 1003 });
  cat.pages['1002'] = { page: 1002, bookPage: 2, stage: 11, unit: '028', unitTitle: 'Nhà bếp – A Kitchen', kind: 'content', sections: [], w: 1024, h: 1331,
    origSrc: 'tai-lieu/visual-toeic/pages/p1002.webp', viSrc: 'tai-lieu/visual-toeic/pages/p1002.webp', localized: false, wordIds: ['p1002_w01'], cropIds: [] };
  const ox = { id: 'p1002_w01', word: 'refrigerator', key: 'refrigerator', ipa: '/rɪˈfrɪdʒəreɪtər/', pos: 'n', vi: 'tủ lạnh', collocation: '', example: 'Put the milk back in the refrigerator.', exampleVi: '', note: '', stage: 11, unit: '028', unitTitle: 'Nhà bếp – A Kitchen', page: 1002, bookPage: 2, bbox: null, meaningBbox: null, cropId: '' };
  cat.words.push(ox);
  const { TA } = loadDomain({ catalog: cat });
  const V = TA.visualDict;
  const w48 = cat.words.find((w) => w.stage === 1 && w.unit);
  assert.equal(V.bookOf(w48).id, '4800');
  assert.equal(V.stageLabel(1), 'Stage 01');
  assert.equal(V.sourceLine(w48), `4800 Visual TOEIC · Unit ${w48.unit}${w48.unitTitle ? ` (${w48.unitTitle})` : ''}`);
  assert.equal(V.bookOf(ox).tag, 'oxford-pd');
  // Mỗi Phần có tên riêng; tên đầy đủ không lặp "Phần 1"
  assert.equal(V.stageLabel(11), 'Oxford · Phần 1');
  assert.equal(V.stageName(11), 'Oxford · Phần 1 · Ngôn ngữ hằng ngày');
  assert.equal(V.stageName(1), 'Stage 01 · Đô thị, Giao thông & Du lịch');
  assert.equal(V.importLabel(11), 'Nhập Phần');
  assert.equal(V.importLabel(1), 'Nhập Stage');
  assert.equal(V.unitLabel(ox), 'Chủ đề 28');
  assert.equal(V.sourceLine(ox), 'Oxford Picture Dictionary · Chủ đề 28 (Nhà bếp – A Kitchen)');
  assert.equal(V.bookPageOf(1002), 2);
  assert.equal(V.bookPageOf(3), cat.pages['3'] ? cat.pages['3'].bookPage ?? 2 : 2);
  assert.equal(V.books().map((b) => b.id).join(','), '4800,oxford');
  assert.equal(V.findWord('refrigerator').id, 'p1002_w01');
});

test('Nút nghe trong Từ điển Hình ảnh gọi TA.ui.speak (Kokoro rồi giọng hệ thống), không gọi hàm TA.speech.speak không tồn tại', () => {
  const src = read('js/features/visual-dict.js');
  assert.doesNotMatch(src, /TA\.speech\.speak\(/, 'TA.speech không có hàm speak: nút nghe sẽ im lặng');
  assert.match(src, /'\[data-vd-speak\]'[\s\S]{0,200}TA\.ui\.speak\(/, 'nút data-vd-speak phải đi qua TA.ui.speak');
  assert.match(src, /data-vd-speak="\$\{selected\.example\}" data-kind="sentence"/, 'câu ví dụ đọc theo kiểu câu');
});
