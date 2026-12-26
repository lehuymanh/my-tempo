/**
 * luyen-diem, phòng thi (vm, <audio> giả): băng theo câu.
 *   - luyen-chep-4: hết Part ở Luyện thì băng của Part sau đứng im trong màn đáp án, phát khi bấm Tiếp tục.
 *   - luyen-chep-7: Lùi, Tiến 5 giây có ở đề tệp theo câu và chạy trong tệp đang phát; đang nghỉ giữa hai tệp thì không làm gì.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.LUYEN_DIEM_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];

class FakeAudio {
  static all = [];
  constructor() { this.attrs = {}; this.on = {}; this._t = 0; this.paused = true; this.volume = 1; this.duration = 20; this.playbackRate = 1; this.defaultPlaybackRate = 1; FakeAudio.all.push(this); }
  addEventListener(ev, fn) { (this.on[ev] ||= []).push(fn); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  set src(v) { this.attrs.src = v; }
  get src() { return this.attrs.src || ''; }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  load() {}
  get currentTime() { return this._t; }
  set currentTime(v) { this._t = v; }
  fire(ev) { for (const f of this.on[ev] || []) f(); }
}

const T0 = Date.parse('2026-10-12T12:00:00.000Z');

function room() {
  FakeAudio.all.length = 0;
  const clock = { now: T0 };
  class FakeDate extends Date { static now() { return clock.now; } }
  const timers = [];
  const window = { addEventListener() {}, removeEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date: FakeDate, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Blob: class {}, Audio: FakeAudio,
    setInterval: (fn) => { timers.push(fn); return timers.length; }, clearInterval(id) { timers[id - 1] = null; },
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {}, removeEventListener() {} },
  });
  for (const f of [...CORE, ...DOMAIN, 'js/features/shared/views.js', 'js/features/shared/audio-loop.js', 'js/features/exam.js']) {
    let src = read(f);
    if (f === 'js/features/exam.js') {
      const tail = src.lastIndexOf('})(window.TA);');
      src = `${src.slice(0, tail)}  TA.__exam = { attach(id) { ui = fresh(id); ui.attached = true; } };\n${src.slice(tail)}`;
    }
    vm.runInContext(src, ctx, { filename: f });
  }
  const T = window.TA;
  const q = (no, part) => ({ id: `q${no}`, no, part, choices: part === '2' ? 3 : 4, answer: 'A', answerSource: 'tai-lieu', audio: `tai-lieu/de/c${no}.mp3` });
  const ex = { id: 'bang', title: 'Đề băng theo câu', kind: 'mock', scope: 'full', exam: { layout: 'cbt' },
    questions: [q(1, '1'), q(2, '1'), q(7, '2'), q(8, '2'), { id: 'q101', no: 101, part: '5', choices: 4, answer: 'A', prompt: 'x', options: ['a', 'b', 'c', 'd'] }] };
  const s = T.store.defaults();
  s.exercises.push(ex);
  T.store.get = () => s;
  T.store.update = (fn) => { fn(s); };
  const page = T.registry.pages().find((p) => p.id === 'exam');
  const handlers = {};
  const root = { querySelector: () => null, querySelectorAll: () => [] };
  const cx = { state: s, params: { id: ex.id }, query: {}, on: (ev, sel, fn) => { handlers[`${ev} ${sel}`] = fn; }, cleanup() {}, navigate() {}, setQuery() {}, guard() {}, rerender: () => page.mount(root, cx) };
  ex.examRun = T.exam.begin(ex, { mode: 'luyen', now: T0, parts: ['1', '2'] });
  T.__exam.attach(ex.id);
  page.mount(root, cx);
  const click = (sel, dataset = {}) => handlers[`click ${sel}`]({}, { dataset, closest: () => null, setAttribute() {} });
  const out = () => String(page.render({ state: s, params: { id: ex.id }, query: {} }));
  /** Cho đồng hồ chạy `sec` giây: gọi các hẹn giờ nghỉ. */
  const tick = (sec) => { clock.now += sec * 1000; for (const f of timers.slice()) if (f) f(); };
  const aud = () => FakeAudio.all[FakeAudio.all.length - 1];
  return { T, ex, s, click, out, tick, aud, handlers };
}

test('luyen-chep-7: đề tệp theo câu có Lùi, Tiến 5 giây; tua trong tệp đang phát, đang nghỉ giữa hai tệp thì bỏ qua', () => {
  const R = room();
  const out = R.out();
  assert.match(out, /data-action="audio-back"[^>]*>Lùi 5 giây/);
  assert.match(out, /data-action="audio-fwd"[^>]*>Tiến 5 giây/);
  const el = R.aud();
  assert.equal(el.getAttribute('src'), 'tai-lieu/de/c1.mp3');
  el.currentTime = 8;
  R.click('[data-action="audio-fwd"]');
  assert.equal(el.currentTime, 13);
  R.click('[data-action="audio-back"]');
  assert.equal(el.currentTime, 8);
  R.click('[data-action="audio-back"]');
  R.click('[data-action="audio-back"]');
  assert.equal(el.currentTime, 0, 'không lùi quá đầu tệp');
  // tệp hết: khoảng nghỉ giữa hai câu, bấm tua không làm gì
  el.currentTime = 20;
  el.fire('ended');
  R.click('[data-action="audio-back"]');
  assert.equal(el.currentTime, 20, 'đang nghỉ: không tua');
  R.click('[data-action="audio-fwd"]');
  assert.equal(el.currentTime, 20);
});

test('luyen-chep-4: hết Part 1 thì màn đáp án hiện, băng câu đầu Part 2 không tự phát; bấm Tiếp tục mới phát từ đầu tệp của câu đó', () => {
  const R = room();
  const el = R.aud();
  R.click('[data-answer]', { answer: 'q1', opt: '0' });
  // băng hết câu 1 → nghỉ → câu 2 (cùng Part 1): vẫn phát
  el.fire('ended'); R.tick(6);
  assert.equal(el.getAttribute('src'), 'tai-lieu/de/c2.mp3');
  assert.equal(el.paused, false);
  // hết câu 2 → nghỉ → câu 7 (Part 2): màn đáp án Part 1 hiện, băng im
  el.fire('ended'); R.tick(6);
  assert.equal(R.ex.examRun.phase, 'partcheck', 'màn đáp án Part 1');
  assert.equal(el.getAttribute('src'), 'tai-lieu/de/c7.mp3', 'đã chuẩn bị tệp câu đầu Part 2');
  assert.equal(el.paused, true, 'băng im trong màn đáp án');
  assert.equal(el.currentTime, 0);
  assert.match(R.out(), /Đáp án Part 1/);
  assert.match(R.out(), /Đã dừng|data-exam-status-text>Đã dừng/);
  // bấm Tiếp tục: sang Part 2 và băng phát từ đầu câu 7
  R.click('[data-cmd]', { cmd: 'next' });
  assert.equal(R.ex.examRun.phase === 'partcheck', false);
  assert.equal(el.getAttribute('src'), 'tai-lieu/de/c7.mp3');
  assert.equal(el.paused, false, 'phát sau khi bấm Tiếp tục');
  assert.equal(FakeAudio.all.filter((a) => !a.paused).length, 1, 'chỉ một băng phát');
});
