/**
 * Từ điển học tập TOEIC (data/tu-dien-hoc-tap.js), parser Wiktionary, GDEX-TOEIC, trích dẫn buổi học và thanh liên kết ngoài.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';
import { parseWiktionaryEntry, parseViWiktionary, scoreExample, rankExamples } from '../lib/dict.mjs';
import { loadCore } from '../lib/dict-core.mjs';
import { validateEntry, validateDataset, serializeLearner, parseLearner, loadLearner, LEARNER_FILE } from '../learner-dict.mjs';
import { collect, assertClean } from '../package.mjs';
import { isPublicPath } from '../lib/public.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js',
  'js/domain/seed.js', 'js/domain/dict.js', 'js/features/shared/views.js', 'js/features/shared/word-tools.js', 'js/features/shared/dict-view.js', 'js/domain/dict-rank.js', 'js/features/shared/dict-engine.js',
];

function loadUi({ locked = false, withMw = true } = {}) {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} },
  });
  for (const f of FILES) vm.runInContext(read(f), ctx, { filename: f });
  const TA = window.TA;
  const st = TA.store.defaults();
  TA.store.get = () => st;
  TA.ui = { canSpeak: () => false };
  if (withMw) {
    TA.mw = {
      locked: () => locked,
      urlFor: (w) => `https://www.merriam-webster.com/dictionary/${w}`,
      button: (w) => TA.h.html`<button type="button" data-mw-word="${w}">Merriam-Webster</button>`,
      row: (w) => TA.h.html`<div class="mw-row"><button type="button" data-mw-word="${w}">Merriam-Webster</button></div>`,
    };
  }
  return { TA, window, st };
}

test('Vá parser vi.wiktionary: không cắt cụt ở {{-adj-}}, {{-adv-}}, {{-ref-}}; đọc {{-tr-verb-}} và {{-intr-verb-}}; vẫn dừng ở {{-fra-}}', () => {
  const mandatoryWiki = [
    '{{-eng-}}',
    '{{-pron-}}',
    '* IPA: /ˈmæn.də.tɔːr.i/',
    '{{-adj-}}',
    '# [[bắt buộc|Bắt buộc]], có tính bắt buộc.',
    '# Thuộc về lệnh ủy trị.',
    '{{-ref-}}',
    '* {{R:FVDP}}',
    '{{-fra-}}',
    '{{-adj-}}',
    '# nghĩa tiếng Pháp không lấy',
  ].join('\n');
  const m = parseViWiktionary(mandatoryWiki);
  assert.deepEqual(m.senses, [
    { pos: 'adj', vi: 'Bắt buộc, có tính bắt buộc' },
    { pos: 'adj', vi: 'Thuộc về lệnh ủy trị' },
  ]);

  const reimburseWiki = [
    '{{-eng-}}',
    '{{-tr-verb-}}',
    '# [[hoàn lại|Hoàn lại]], bồi hoàn tiền.',
    '{{-intr-verb-}}',
    '# Trả lại chi phí.',
    '{{-adv-}}',
    '# Một cách thử nghiệm.',
  ].join('\n');
  const r = parseViWiktionary(reimburseWiki);
  assert.deepEqual(r.senses, [
    { pos: 'v', vi: 'Hoàn lại, bồi hoàn tiền' },
    { pos: 'v', vi: 'Trả lại chi phí' },
    { pos: 'adv', vi: 'Một cách thử nghiệm' },
  ]);
});

test('Vá parser en.wiktionary: đọc ví dụ sub-sense (##:) và vớt {{ux}} từ nghĩa sau SENSE_MAX khi từ loại còn thiếu ví dụ', () => {
  const wiki = [
    '==English==',
    '===Verb===',
    '{{en-verb}}',
    '# First sense without example.',
    '# Second sense without example.',
    '## Sub-sense detail.',
    '##: {{ux|en|The hotel can accommodate fifty conference guests.}}',
    '# Third sense without example.',
    '# Fourth sense without example.',
    '# Fifth sense beyond SENSE_MAX.',
    '#: {{ux|en|This venue accommodates three hundred people.}}',
  ].join('\n');
  const parsed = parseWiktionaryEntry(wiki, 'accommodate');
  assert.equal(parsed.senses.length, 6, 'đọc mọi nghĩa "#" và "##", không còn trần khi đọc');
  const allEx = parsed.senses.flatMap((s) => s.examples);
  assert.ok(allEx.includes('The hotel can accommodate fifty conference guests.'), 'đọc được sub-sense ##:');
  assert.ok(allEx.includes('This venue accommodates three hundred people.'), 'vớt được {{ux}} sau SENSE_MAX');
});

test('Bộ chấm điểm GDEX-TOEIC: ưu tiên đúng hình thái và collocation, phạt phái sinh lệch, tên Tatoeba và lệch miền; Node và app khớp nhau', () => {
  const { TA } = loadUi({ withMw: false });
  const good = 'Managers should delegate routine paperwork to junior coordinators before the audit.';
  const wrongDeriv = 'A trade delegation arrived at the airport early this morning.';
  const tatoebaNoise = 'Tom was murdered before parole.';
  const mathNoise = 'These operators commute with each other.';
  const forms = ['delegate', 'delegates', 'delegated', 'delegating'];

  assert.ok(scoreExample(good, 'delegate', { forms }) > scoreExample(wrongDeriv, 'delegate', { forms }) + 4);
  assert.ok(scoreExample(good, 'delegate', { forms }) > scoreExample(tatoebaNoise, 'delegate', { forms }) + 8);
  assert.ok(scoreExample('Employees commute to the downtown office by train every morning.', 'commute') > scoreExample(mathNoise, 'commute') + 5);

  const ranked = rankExamples([wrongDeriv, tatoebaNoise, good], 'delegate', { forms });
  assert.equal(ranked[0], good);
  // Đồng bộ Node ↔ Browser
  for (const s of [good, wrongDeriv, tatoebaNoise, mathNoise]) {
    assert.equal(TA.dict.scoreExample(s, 'delegate', { forms }), scoreExample(s, 'delegate', { forms }));
  }
});

test('Validator GDEX-TOEIC (tools/learner-dict.mjs): bắt lỗi lệch hình thái, độ dài, dịch máy, trùng lặp và đóng gói tất định', () => {
  const core = loadCore();
  const goodEntry = {
    s: [{
      p: 'v', t: 'tài chính · công sở',
      v: 'hoàn tiền; bồi hoàn chi phí',
      d: 'Trả lại cho nhân viên số tiền họ đã tự ứng trước cho chuyến công tác hoặc chi phí công việc.',
      x: [['The company will reimburse staff for approved hotel and travel expenses.', 'Công ty sẽ hoàn lại chi phí khách sạn và đi lại đã duyệt cho nhân viên.']],
    }],
    c: [['reimburse someone for something', 'hoàn tiền cho ai về khoản gì']],
    n: 'Danh từ hay gặp trong TOEIC là reimbursement; luôn đi với giới từ for, không dùng of.',
  };
  assert.deepEqual(validateEntry('reimburse', goodEntry, core), []);

  // Sai hình thái (delegation thay vì delegate)
  const badForm = {
    ...goodEntry,
    s: [{ ...goodEntry.s[0], x: [['The delegation attended the regional trade conference yesterday morning.', 'Phái đoàn đã tham dự hội nghị thương mại khu vực sáng hôm qua.']] }],
  };
  assert.ok(validateEntry('delegate', badForm, core).some((e) => /không chứa đúng hình thái/.test(e)));

  // Dịch máy tiếng Việt
  const badVi = {
    ...goodEntry,
    s: [{ ...goodEntry.s[0], x: [['Drivers are required to reimburse the parking fee before leaving.', 'Tài xế được yêu cầu hoàn trả phí đỗ xe một cách an toàn.']] }],
  };
  assert.ok(validateEntry('reimburse', badVi, core).some((e) => /dịch máy/.test(e)));

  // Đóng gói & đọc lại tất định
  const js = serializeLearner({ reimburse: goodEntry }, { updated: '2026-12-10' });
  const parsed = parseLearner(js);
  assert.deepEqual(parsed.w.reimburse, goodEntry);
  assert.equal(parsed.count, 1);

  // Phát hiện trùng lặp giữa 2 mục từ
  const dup = validateDataset({ reimburse: goodEntry, refund: { ...goodEntry, s: [{ ...goodEntry.s[0], x: [['The company will reimburse staff for approved hotel and travel refund.', 'Công ty sẽ hoàn tiền cho nhân viên về khoản chi đã duyệt.']] }] } }, core);
  assert.equal(dup.ok, false);
  assert.ok(dup.errors.some((e) => /gần trùng/.test(e)));
});

test('Kho từ điển học tập thật (data/tu-dien-hoc-tap.js): tồn tại, ≥ 100 từ TSL Pilot, đạt 0 lỗi GDEX-TOEIC, đủ các từ chốt kiểm', () => {
  const data = loadLearner(LEARNER_FILE);
  assert.ok(data && data.w, 'phải có data/tu-dien-hoc-tap.js');
  const core = loadCore();
  const rep = validateDataset(data.w, core);
  assert.equal(rep.ok, true, `Lỗi GDEX trong data/tu-dien-hoc-tap.js:\n${rep.errors.slice(0, 10).join('\n')}`);
  assert.ok(rep.words >= 100, `cần ít nhất 100 từ Pilot, hiện có ${rep.words}`);
  for (const w of ['intersection', 'reimburse', 'itinerary', 'mandatory', 'tentative', 'detour', 'delegate', 'complimentary']) {
    assert.ok(data.w[w], `thiếu từ chốt kiểm "${w}"`);
  }
});

test('Ứng dụng: TA.dict.lookupLearner tra qua cả dạng biến đổi, TA.dict.sessionExamples trích câu thật từ bài học, thẻ từ điển và khối chi tiết vẽ cấu trúc + extBar ẩn khi Thi thật', () => {
  const { TA, window, st } = loadUi({ locked: false, withMw: true });
  const core = loadCore();
  const learner = loadLearner(LEARNER_FILE);
  window.TA_DICT_CORE = core;
  window.TA_DICT_LEARNER = learner;

  // Tra dạng biến đổi (reimbursed → reimburse)
  const hit = TA.dict.lookupLearner('reimbursed', 'v');
  assert.ok(hit && hit.lemma === 'reimburse' && hit.senses.length >= 1 && hit.phrases.length >= 1 && hit.note);

  // Trích ngữ cảnh từ chính bài học / chép chính tả của người học (source: tai-lieu)
  st.dictations.push({
    id: 'd1', title: 'Part 4 Thông báo công tác',
    segments: [{ text: 'Please submit your itemized receipts by Friday so accounting can reimburse your travel expenses.' }],
  });
  const sessEx = TA.dict.sessionExamples('reimburse', st);
  assert.equal(sessEx.length, 1);
  assert.equal(sessEx[0].source, 'tai-lieu');
  assert.match(sessEx[0].en, /reimburse your travel expenses/);

  // Thẻ bốn tầng: nghĩa Nhịp TOEIC, cụm từ, lưu ý, câu từ bài học và liên kết ngoài ở "Mở rộng"
  const E = TA.dictEngine;
  const panel = E.panel({ mode: 'dialog' });
  panel.set(E.build(null, 'reimburse', { core: TA.dict.lookupCore('reimburse'), learner: hit, sessionEx: sessEx }));
  const htmlOut = String(E.entry(panel));
  assert.match(htmlOut, /Nhịp TOEIC/);
  assert.match(htmlOut, /<dt>Cụm từ<\/dt>/);
  assert.match(htmlOut, /<dt>Lưu ý sử dụng<\/dt>/);
  assert.match(htmlOut, /Từ bài học của bạn/);
  assert.match(htmlOut, /https:\/\/dictionary\.cambridge\.org\/dictionary\/english-vietnamese\/reimburse/);
  assert.match(htmlOut, /https:\/\/www\.oxfordlearnersdictionaries\.com\/definition\/english\/reimburse/);
  assert.match(htmlOut, /https:\/\/youglish\.com\/pronounce\/reimburse\/english/);
  // Chi tiết từ vẫn có khối cấu trúc TOEIC + nút Ẩn ví dụ
  const blk = String(TA.dictView.block({ word: 'reimburse', pos: 'v' }));
  assert.match(blk, /data-dict-learner-box/);
  assert.match(blk, /data-dict-toggle-ex[^>]*aria-pressed="false">Ẩn ví dụ</);
  assert.match(blk, /Cụm từ &amp; cấu trúc TOEIC/);
  assert.match(blk, /Lưu ý sử dụng:/);

  // extUrl từ chối đầu vào độc hại / không phải tiếng Anh
  assert.equal(TA.dictView.extUrl('../../etc/passwd', 'cambridge'), '');
  assert.equal(TA.dictView.extUrl('<script>alert(1)</script>', 'oxford'), '');
  assert.equal(TA.dictView.extUrl('buổi học', 'youglish'), '');
  assert.equal(TA.dictView.extUrl('take off', 'cambridge'), 'https://dictionary.cambridge.org/dictionary/english-vietnamese/take-off');

  // Thi thật: extBar bị ẩn hoàn toàn
  const lockedUi = loadUi({ locked: true, withMw: true });
  assert.equal(String(lockedUi.TA.dictView.extBar('reimburse')), '');
});

test('Đóng gói và máy chủ: data/tu-dien-hoc-tap.js và NOTICE nằm trong danh sách cho phép, không bị chặn như tệp riêng tư', () => {
  const names = collect(ROOT);
  assert.ok(names.includes('data/tu-dien-hoc-tap.js'), 'gói kèm data/tu-dien-hoc-tap.js');
  assert.ok(names.includes('data/tu-dien-hoc-tap.NOTICE.md'), 'gói kèm data/tu-dien-hoc-tap.NOTICE.md');
  assert.ok(assertClean(names));
  assert.ok(isPublicPath('data/tu-dien-hoc-tap.js'), 'máy chủ phục vụ data/tu-dien-hoc-tap.js (tools/lib/public.mjs)');
});
