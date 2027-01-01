/** Thẻ đang nghỉ và từ chờ khám trong Sổ từ và chi tiết từ: nhãn, bộ lọc, đếm đến hạn, nút "Ôn lại". */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js', 'js/core/router.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/notes.js', 'js/domain/dict.js', 'js/domain/dict-rank.js', 'js/domain/vocab-packs.js',
  'js/features/shared/views.js', 'js/features/shared/word-tools.js', 'js/features/shared/dict-view.js', 'js/features/shared/dict-engine.js',
  'js/features/shared/forms.js', 'js/features/vocab.js',
];

function load() {
  const window = { addEventListener() {}, removeEventListener() {}, TA_CONTENT: null };
  const document = { activeElement: null };
  const ctx = vm.createContext({ window, document, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Blob: class {}, localStorage: { getItem: () => null, setItem() {} } });
  for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const TA = window.TA;
  const st = TA.store.defaults();
  TA.store.get = () => st;
  TA.store.update = (fn) => { fn(st); };
  const rec = { panels: [], toasts: [] };
  TA.ui = { canSpeak: () => false, panel: (o) => rec.panels.push(o), toast: (m) => rec.toasts.push(m), confirm: async () => true, formValues: () => ({}) };
  TA.media = { bindPicker: () => () => {}, hydrate() {} };
  TA.speech = { env: () => ({ localVoice: false }), NAME: {}, slowLabel: () => '0,7×' };
  return { TA, st, rec };
}

/** Ba thẻ đều quá hạn: thường, đang nghỉ, hay quên đang chờ khám. */
function seed(TA, st) {
  const today = TA.util.todayISO();
  const make = (word) => {
    const c = TA.vocab.add(st, { word, meaning: 'nghĩa', date: '2026-01-01' });
    c.srs = { ...c.srs, reps: 3, interval: 10, last: TA.util.addDays(today, -15), due: TA.util.addDays(today, -5), stability: 10, difficulty: 5 };
    return c;
  };
  const ok = make('invoice'), rest = make('refund'), sick = make('agenda');
  rest.suspended = true;
  sick.leech = { flaggedAt: today, note: '', clinicCount: 0, paused: true };
  return { ok, rest, sick };
}

const vocabPage = (TA, st, status = '') => String(TA.registry.pages().find((p) => p.id === 'vocab').render({ state: st, query: { status } }));
const cardsIn = (markup) => [...markup.matchAll(/data-word="([^"]+)"/g)].map((m) => m[1]);
const cardOf = (markup, id) => markup.slice(markup.indexOf(`data-word="${id}"`)).split('</article>')[0];

test('Sổ từ: thẻ nghỉ ghi "Đang nghỉ", từ chờ khám ghi "Chờ khám", không ghi "Đến hạn ôn" và không đếm vào đến hạn hôm nay', () => {
  const { TA, st } = load();
  const { ok, rest, sick } = seed(TA, st);
  const page = vocabPage(TA, st);
  assert.match(cardOf(page, ok.id), /Đến hạn ôn/);
  for (const [c, label] of [[rest, 'Đang nghỉ'], [sick, 'Chờ khám']]) {
    assert.match(cardOf(page, c.id), new RegExp(label));
    assert.doesNotMatch(cardOf(page, c.id), /Đến hạn ôn/);
  }
  assert.match(page, /Từ đến hạn hôm nay<\/span><span class="stat__value">1</);
  assert.deepEqual(cardsIn(vocabPage(TA, st, 'due')), [ok.id]);
});

test('Sổ từ: bộ lọc "Đang nghỉ" chỉ liệt kê thẻ đã cho nghỉ', () => {
  const { TA, st } = load();
  const { rest } = seed(TA, st);
  assert.match(vocabPage(TA, st), /data-filter="rest"[^>]*>Đang nghỉ</);
  assert.deepEqual(cardsIn(vocabPage(TA, st, 'rest')), [rest.id]);
});

/** Phần tử giả đủ cho onMount của panel chi tiết từ. */
class FakeEl {
  constructor() { Object.assign(this, { value: '', hidden: false, textContent: '', innerHTML: '', isConnected: true, dataset: {}, on: {}, kids: {} }); }
  addEventListener(ev, fn) { (this.on[ev] ||= []).push(fn); }
  removeEventListener() {}
  querySelector(sel) { return (this.kids[sel] ||= new FakeEl()); }
  querySelectorAll() { return []; }
  focus() {}
}

test('Chi tiết từ: thẻ đang nghỉ có nút "Ôn lại"; bấm thì bật lại, giữ nguyên lịch FSRS và vào lại hàng ôn', async () => {
  const { TA, st, rec } = load();
  const { ok, rest } = seed(TA, st);
  TA.forms.vocab({ card: ok });
  assert.doesNotMatch(String(rec.panels[0].body), /data-resume-card/);
  TA.forms.vocab({ card: rest });
  const body = String(rec.panels[1].body);
  assert.match(body, /Đang nghỉ/);
  assert.match(body, /data-resume-card[^>]*>[\s\S]*?Ôn lại<\/button>/);
  assert.doesNotMatch(body, /Đến hạn ôn/);

  const el = new FakeEl();
  const form = el.querySelector('form');
  for (const k of ['word', 'meaning', 'ipa', 'pos', 'example', 'collocations', 'note', 'date', 'sessionId']) form[k] = new FakeEl();
  TA.dict.ensureCore = () => Promise.resolve();
  TA.dict.ensureLearner = () => Promise.resolve();
  TA.router.focusKey = () => null;
  TA.router.findByKey = () => null;
  rec.panels[1].onMount(el, { close() {} });
  const before = JSON.parse(JSON.stringify(rest.srs));
  const box = el.querySelector('[data-detail-box]');
  for (const fn of box.on.click) await fn({ target: { closest(sel) { return sel === '[data-resume-card]' ? this : null; } } });
  assert.equal(rest.suspended, false);
  assert.deepEqual(JSON.parse(JSON.stringify(rest.srs)), before);
  assert.match(rec.toasts.at(-1), /Đã bật lại “refund”/);
  assert.doesNotMatch(box.innerHTML, /data-resume-card|Đang nghỉ/);
  assert.match(box.innerHTML, /Đến hạn ôn/);
  assert.ok(Array.from(TA.srs.buildQueue(st, { today: TA.util.todayISO() }).due, (c) => c.id).includes(rest.id));
});
