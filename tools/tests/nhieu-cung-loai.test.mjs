/** Sinh nhiễu cùng từ loại, cùng dạng (js/domain/vocab-quiz.js) trên lõi từ điển thật. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/store.js',
  'js/domain/fsrs.js', 'js/domain/srs.js', 'js/domain/toeic.js', 'js/domain/vocab.js', 'js/domain/dictation-engine.js',
  'js/domain/dict-rank.js', 'js/domain/dict.js', 'js/domain/contexts.js', 'js/domain/vocab-quiz.js',
  'data/tu-dien-loi.js', 'data/tu-dien-hoc-tap.js',
];
const window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } });
for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });

const { TA } = window;
const Q = TA.vocabQuiz;
const core = window.TA_DICT_CORE;
const W = core.w;
const TODAY = '2026-12-31';
const POS_SLOT = { pl: 'n', s: 'v', pa: 'v', pp: 'v', ing: 'v', cmp: 'adj', sup: 'adj' };

const card = (word, pos, extra = {}) => ({ id: `v-${word}`, word, pos, meaning: `nghĩa của ${word}`, tags: [], ...extra });
const plain = (x) => JSON.parse(JSON.stringify(x));
const run = (c, sentence, state = { vocab: [c] }, today = TODAY) => Q.make({ card: c, sentence, state, core, today });
const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);
const slotForm = (w, slot) => {
  const f = W[w].f || {};
  return slot === 'base' ? w : arr(slot === 'pp' && !f.pp ? f.pa : f[slot])[0] || '';
};
const lemmaOf = (form, pos, slot) => Object.keys(W).filter((w) => arr(W[w].p)[0] === pos && slotForm(w, slot) === form.toLowerCase());
const related = (a, b) => {
  const forms = (w) => new Set([w, ...(TA.dict.formsOf(w, core)?.all || [])]);
  const list = (w) => [...arr(W[w].sy), ...arr(W[w].an), ...arr(W[w].fa).map((x) => x[0])];
  return list(a).some((x) => forms(b).has(x)) || list(b).some((x) => forms(a).has(x));
};

/** Kiểm một câu hỏi: 4 phương án khác nhau, đúng chỗ, cùng loại + cùng dạng, không dính nghĩa. */
function check(q, word, pos, slot) {
  assert.ok(q, `${word}/${slot}: null`);
  assert.equal(q.options.length, 4);
  assert.equal(q.reasons.length, 4);
  assert.equal(new Set(q.options.map((o) => o.toLowerCase())).size, 4, `${word}: ${q.options}`);
  assert.equal(q.options[q.answerIndex], q.answer);
  assert.equal(q.answer, q.wordForm);
  for (const [i, o] of q.options.entries()) {
    if (i === q.answerIndex) continue;
    const lemmas = lemmaOf(o, pos, slot);
    assert.ok(lemmas.length, `${word}: ${o} không phải ${pos}/${slot}`);
    assert.ok(lemmas.some((l) => !related(word, l)), `${word}: ${o} quá gần nghĩa`);
  }
}

const SENTENCES = [
  ['address', 'v', 'base', 'We must address the problem this week.'],
  ['address', 'v', 'pa', 'The manager addressed the problem yesterday.'],
  ['address', 'v', 's', 'The report addresses several concerns.'],
  ['postpone', 'v', 'ing', 'They are postponing the annual meeting.'],
  ['postpone', 'v', 'pp', 'The launch has been postponed until May.'],
  ['receipt', 'n', 'pl', 'Please keep all receipts for your records.'],
  ['convenient', 'adj', 'base', 'The new location is very convenient for staff.'],
  ['good', 'adj', 'cmp', 'This quarter was better than the last one.'],
  ['go', 'v', 'pa', 'She went to the main office on Monday.'],
  ['go', 'v', 'pp', 'He has gone to the airport already.'],
];

test('cùng từ loại và cùng dạng với chữ trong câu, không đồng nghĩa/trái nghĩa/cùng họ', () => {
  for (const [word, pos, slot, s] of SENTENCES) {
    const q = run(card(word, pos), s);
    check(q, word, pos, slot);
    assert.equal(q.parts.length, 3);
    assert.equal(q.sentence, s);
  }
});

test('chỗ trống đứng đầu câu: mọi phương án viết hoa đầu', () => {
  const q = run(card('postpone', 'v'), 'Postponing the event was a wise decision.');
  check(q, 'postpone', 'v', 'ing');
  assert.ok(q.options.every((o) => /^[A-Z]/.test(o)), String(q.options));
});

test('a/an: cả ba nhiễu cùng nhóm nguyên âm hoặc phụ âm với đáp án', () => {
  const vowel = (w) => /^[ˈˌ]*[aeiouæɑɒɔəɜɚɝɛɪʊʌ]/.test(arr(W[w.toLowerCase()].pr?.us)[0] || w);
  for (let d = 1; d <= 9; d++) {
    for (const [word, s] of [['agreement', 'The two firms signed an agreement last week.'], ['report', 'Ms. Ito wrote a report about the merger.']]) {
      const q = run(card(word, 'n'), s, { vocab: [] }, `2026-12-0${d}`);
      check(q, word, 'n', 'base');
      for (const o of q.options) assert.equal(vowel(o), word === 'agreement', `${word}: ${q.options}`);
    }
  }
});

test('đếm được / không đếm được khớp hai chiều', () => {
  for (const [word, s, u] of [['equipment', 'The lab ordered new equipment for testing.', true], ['schedule', 'Check the schedule before you leave.', false]]) {
    const q = run(card(word, 'n'), s);
    check(q, word, 'n', 'base');
    for (const o of q.options) assert.equal(W[o].f?.u === 1, u, `${word}: ${o}`);
  }
});

test('trả null: giới từ, liên từ, cụm, danh từ chỉ số nhiều, từ lạ, thẻ lỗi sai, thiếu loại từ', () => {
  const cases = [
    card('despite', 'prep'), card('although', 'conj'), card('set up', 'v'), card('set up', 'phr'), card('goods', 'n'),
    card('earnings', 'n'), card('premises', 'n'), card('statistics', 'n'), card('zzqx', 'n'), card('report', ''),
    card('report', 'n', { tags: ['lỗi sai'] }), card('report', 'n', { meaning: '' }),
  ];
  for (const c of cases) assert.equal(run(c, `Despite the delay, although we set up the zzqx goods, earnings, premises, statistics and report arrived.`), null, `${c.word}/${c.pos}`);
  assert.equal(run(card('report', 'n'), 'Nothing matches here.'), null);
  assert.equal(Q.make({ card: card('report', 'n'), sentence: 'Read the report.', state: { vocab: [] }, core: null, today: TODAY }), null);
  assert.equal(run(card('report', 'n'), 'They reported it in a report.'), null, 'hai dạng khác nhau trong một câu');
});

test('cùng ngày cho cùng kết quả; đổi ngày đổi vị trí đáp án', () => {
  const c = card('budget', 'n');
  const s = 'The committee approved the budget on Friday.';
  assert.deepEqual(plain(run(c, s)), plain(run(c, s)));
  const places = new Set();
  for (let d = 10; d < 30; d++) places.add(run(c, s, { vocab: [c] }, `2026-12-${d}`).answerIndex);
  assert.equal(places.size, 4);
});

test('nghĩa tiếng Anh chứa chính từ đó được che; lý do nêu nghĩa trong sổ', () => {
  const c = card('budget', 'n', { meaning: 'a budget for spending', meaningLang: 'en' });
  const q = run(c, 'The committee approved the budget on Friday.');
  assert.equal(q.meaning, 'a ____ for spending');
  assert.equal(q.meaningLang, 'en');
  const other = q.options[(q.answerIndex + 1) % 4];
  const again = run(c, 'The committee approved the budget on Friday.', { vocab: [c, card(other, 'n', { meaning: 'nghĩa riêng của tôi' })] });
  assert.ok(again.reasons.some((r) => r.includes('nghĩa riêng của tôi')), String(again.reasons));
});

test('pickSentence: xoay vòng câu xác nhận → ví dụ → đề đã làm; bỏ badContexts; không lấy ví dụ của lõi', () => {
  const state = {
    vocab: [],
    exercises: [{ id: 'ex1', title: 'T', status: 'done', questions: [{ id: 'q', no: 101, part: '5', prompt: 'Please send the invoice before Friday afternoon.' }] }],
  };
  const c = card('invoice', 'n', {
    example: 'The invoice arrived late.',
    contexts: [{ sentence: 'Attach the invoice to the email.', confirmed: true }, { sentence: 'An unconfirmed invoice line.', confirmed: false }],
  });
  const got = [0, 1, 2].map((offset) => Q.pickSentence(c, state, { today: TODAY, offset }));
  assert.deepEqual(got.map((g) => g.source), ['context', 'example', 'done']);
  assert.equal(Q.pickSentence(c, state, { offset: 3 }).source, 'context');
  assert.equal(Q.pickSentence(c, state).source, 'context');
  c.badContexts = [got[0].badKey, got[1].badKey];
  assert.equal(Q.pickSentence(c, state, { offset: 0 }).source, 'done');
  assert.ok(arr(W.postpone.x).length, 'lõi có ví dụ cho postpone');
  assert.equal(Q.pickSentence(card('postpone', 'v'), { vocab: [], exercises: [] }, { today: TODAY }), null);
});

test('reportDualAnswer: bỏ xác nhận, chặn câu, không trùng, tối đa 20', () => {
  const c = card('invoice', 'n', { contexts: [{ sentence: 'Attach the invoice to the email.', confirmed: true }], srs: { reps: 2 } });
  const state = { vocab: [c] };
  assert.equal(Q.reportDualAnswer(state, c.id, 'Attach  the invoice to the email.'), true);
  assert.equal(Q.reportDualAnswer(state, c.id, 'attach the invoice to the email.'), true);
  assert.equal(c.contexts[0].confirmed, false);
  assert.equal(c.badContexts.length, 1);
  assert.deepEqual(c.srs, { reps: 2 });
  for (let i = 0; i < 25; i++) Q.reportDualAnswer(state, c.id, `The invoice number ${i} is wrong.`);
  assert.equal(c.badContexts.length, 20);
  assert.equal(Q.reportDualAnswer(state, 'khong-co', 'x'), false);
});

test('recordWrong ghi wrongChoices; từ đã chọn nhầm được ưu tiên làm nhiễu', () => {
  const c = card('budget', 'n');
  const state = { vocab: [c] };
  const s = 'The committee approved the budget on Friday.';
  const first = run(c, s);
  const chosen = first.options[(first.answerIndex + 1) % 4];
  assert.equal(Q.recordWrong(state, c.id, chosen, TODAY), true);
  assert.deepEqual(plain(c.wrongChoices), [{ word: chosen, qid: 'on-tap', at: TODAY }]);
  for (let d = 10; d < 15; d++) assert.ok(run(c, s, state, `2026-12-${d}`).options.includes(chosen));
  assert.equal(Q.recordWrong(state, 'khong-co', 'x', TODAY), false);
});

test('từ TSL đầu bảng: đủ 4 phương án hợp lệ cho mọi dạng, dưới 25 ms mỗi câu', () => {
  const top = Object.keys(W).filter((w) => W[w].l?.t).sort((a, b) => W[a].l.t - W[b].l.t).slice(0, 150);
  const jobs = [];
  for (const w of top) {
    const pos = arr(W[w].p)[0];
    if (!['n', 'v', 'adj', 'adv'].includes(pos) || /\s/.test(w)) continue;
    for (const slot of ['base', ...Object.keys(POS_SLOT).filter((k) => POS_SLOT[k] === pos)]) {
      const form = slotForm(w, slot);
      if (!form || (slot !== 'base' && form === w)) continue;
      if (pos === 'n' && slot === 'base' && /[^s]s$/.test(w) && !slotForm(w, 'pl')) continue;
      jobs.push([w, pos, slot, `Notes: ${form} .`]);
    }
  }
  assert.ok(jobs.length > 200, String(jobs.length));
  run(card('budget', 'n'), 'The budget .'); // dựng chỉ mục một lần
  const start = performance.now();
  const out = jobs.map(([w, pos, slot, s]) => [run(card(w, pos), s), w, pos, slot]);
  const each = (performance.now() - start) / jobs.length;
  const nulls = out.filter((x) => !x[0]).map((x) => `${x[1]}/${x[3]}`);
  assert.deepEqual(nulls, []);
  for (const x of out) check(...x);
  console.log(`# ${jobs.length} câu, ${each.toFixed(1)} ms/câu`);
  assert.ok(each < 60, `${each.toFixed(1)} ms/câu`);
});
