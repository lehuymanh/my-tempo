/**
 * Điều hướng 5 nhóm, Bản đồ Hành trình, 4 Mạch Nation, Nếu–Thì và nhịp 5 phút.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));

const CORE = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js',
  'js/core/icons.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
  'js/core/registry.js', 'js/core/router.js', 'js/core/ui.js', 'js/core/motion.js',
  'js/core/speech.js', 'js/core/upload.js', 'js/core/sw.js',
];
const DOMAIN = [
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js',
  'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/notes.js',
  'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js', 'js/domain/seed.js',
  'js/domain/exam.js', 'js/domain/sw.js', 'js/domain/principles.js',
];
const FEATURES = [
  'js/features/shared/nav.js', 'js/features/shared/views.js', 'js/features/shared/forms.js',
  'js/features/dashboard.js', 'js/features/review.js', 'js/features/vocab.js',
  'js/features/notes.js', 'js/features/practice.js', 'js/features/sw.js',
  'js/features/progress.js', 'js/features/calendar.js', 'js/features/mistakes.js',
  'js/features/upload-ai.js', 'js/features/upload-find.js', 'js/features/upload.js',
];

function load(extra = FEATURES, { inject = null } = {}) {
  const window = { addEventListener() {}, TA_CONTENT: null, matchMedia: () => ({ matches: false }) };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams,
    setTimeout, clearTimeout, setInterval, clearInterval,
    AbortController, FormData: class { append() {} }, Blob: class {},
    requestAnimationFrame: (fn) => fn(),
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: {
      documentElement: { setAttribute() {}, removeAttribute() {}, classList: { remove() {} } },
      createElement: () => ({ className: '', style: {}, setAttribute() {}, appendChild() {}, querySelector: () => null, remove() {} }),
      querySelector: () => null, querySelectorAll: () => [], getElementById: () => null,
      body: { appendChild() {}, append() {}, style: {} },
      addEventListener() {}, removeEventListener() {},
    },
  });
  for (const f of [...CORE, ...DOMAIN, ...extra]) {
    let src = read(f);
    if (inject && inject[f]) {
      const tail = src.lastIndexOf('})(window.TA);');
      assert.ok(tail > 0, `${f} phải kết thúc bằng })(window.TA);`);
      src = `${src.slice(0, tail)}${inject[f]}\n${src.slice(tail)}`;
    }
    vm.runInContext(src, ctx, { filename: f });
  }
  return window.TA;
}

test('Điều hướng: 5 nhóm, mỗi trang có mục thuộc đúng một nhóm; Lịch, Sổ lỗi sai, Gửi tài liệu không còn nằm sau ⋯', () => {
  const TA = load();
  assert.deepEqual(clone(TA.nav.sections().map((s) => s.label)), ['Hôm nay', 'Luyện', 'Kho', 'Tiến độ', 'Khác']);
  const bySection = (id) => clone(TA.nav.pagesOf(id).map((p) => p.id));
  assert.deepEqual(bySection('hom-nay'), ['home', 'calendar']);
  assert.deepEqual(bySection('luyen'), ['review', 'practice', 'sw', 'mistakes']);
  assert.deepEqual(bySection('kho'), ['vocab', 'notes']);   // visual-dict.js không nạp trong test này
  assert.deepEqual(bySection('tien-do'), ['progress']);
  assert.deepEqual(bySection('khac'), ['upload']);           // method.js, settings.js không nạp trong test này
  assert.equal(TA.registry.navItems().find((p) => p.id === 'sw').nav.order, 55);

  const html = read('index.html');
  assert.doesNotMatch(html, /id="menu-more"/, 'không còn menu ⋯ giấu Lịch học, Sổ lỗi sai');
  assert.match(html, /id="menu-add"[\s\S]*href="#\/tai-len"/);
});

test('Store normalize: điền mặc định settings.habit cho dữ liệu v4 cũ, cắt khoảng trắng/độ dài và đưa minMinutes lạ về 5', () => {
  const TA = load([]);
  const migrated = TA.store.migrate({
    version: 4,
    settings: {
      habit: {
        cue: `  ${'a'.repeat(180)}  `,
        action: '  Ôn 15 thẻ  ',
        minMinutes: 99,
        reason: ` ${'b'.repeat(240)} `,
      },
    },
  });
  assert.equal(migrated.settings.habit.cue.length, 160);
  assert.equal(migrated.settings.habit.action, 'Ôn 15 thẻ');
  assert.equal(migrated.settings.habit.minMinutes, 5);
  assert.equal(migrated.settings.habit.reason.length, 200);

  const empty = TA.store.migrate({ version: 4, settings: {} });
  assert.deepEqual(clone(empty.settings.habit), { cue: '', action: '', minMinutes: 5, reason: '' });
});

test('TA.stats.todayProgress: ngày trống trả done=false; ngày có ôn + chép chính tả + bài tập tính đúng minutes và quickCards = minMinutes * 3', () => {
  const TA = load([]);
  const s = TA.store.defaults();
  const today = '2026-10-12';
  const empty = TA.stats.todayProgress(s, today);
  assert.equal(empty.done, false);
  assert.equal(empty.minutes, 0);
  assert.equal(empty.minMinutes, 5);
  assert.equal(empty.quickCards, 15);

  s.settings.habit.minMinutes = 10;
  s.daily[today] = { rv: 18, ag: 1, nw: 0, sec: 240 };
  TA.dictations.add(s, {
    title: 'Part 2', media: { path: 'tai-lieu/b1/p2.mp3' },
    segments: [{ start: 0, end: 2, text: 'Where is the meeting room?' }],
  });
  s.dictations[0].progress[0] = { tries: 1, best: 92, lastAt: `${today}T10:15:00` };
  TA.exercises.add(s, { title: 'Part 5', scope: '5', total: 20, correct: 16, status: 'done', date: today, doneAt: today });

  const active = TA.stats.todayProgress(s, today);
  assert.equal(active.done, true);
  assert.equal(active.reviews, 18);
  assert.equal(active.dictations, 1);
  assert.equal(active.exercises, 1);
  assert.equal(active.quickCards, 30);
  assert.equal(active.hitMin, true);
  assert.ok(active.minutes >= 15);
});

test('TA.stats.fourStrands: sổ trống trả 0%; sổ có hoạt động luôn tổng 100% và gợi ý đúng mạch yếu nhất', () => {
  const TA = load([]);
  const today = '2026-10-12';
  const s = TA.store.defaults();
  const empty = TA.stats.fourStrands(s, { days: 14, today });
  assert.equal(empty.total, 0);
  assert.deepEqual(clone(empty.strands.map((x) => x.pct)), [0, 0, 0, 0]);
  assert.equal(empty.suggestion, null);

  // Chỉ có Đầu vào (Part 7 + buổi học), Học chủ đích (ôn thẻ + Part 5), Trôi chảy (thi thử) → thiếu Đầu ra (0)
  TA.exercises.add(s, { title: 'Part 7', scope: '7', total: 30, correct: 24, status: 'done', date: today, doneAt: today });
  TA.exercises.add(s, { title: 'Part 5', scope: '5', total: 30, correct: 25, status: 'done', date: today, doneAt: today });
  TA.exercises.add(s, { title: 'Mock 1', kind: 'mock', scope: 'full', total: 200, correct: 150, status: 'done', date: today, doneAt: today });
  s.daily[today] = { rv: 45, ag: 0, nw: 0, sec: 300 };

  const fsRes = TA.stats.fourStrands(s, { days: 14, today });
  assert.ok(fsRes.total > 0);
  assert.equal(fsRes.strands.reduce((a, x) => a + x.pct, 0), 100);
  assert.equal(fsRes.weakest, 'output');
  assert.equal(fsRes.suggestion.strand, 'output');
  assert.equal(fsRes.suggestion.href, '#/notes?new=journal');
});

test('TA.stats.journey: phản ánh đúng 5 chặng và 4 cột mốc', () => {
  const TA = load([]);
  const today = '2026-10-12';
  const s = TA.store.defaults();
  s.settings.targetScore = 750;
  let j = TA.stats.journey(s, today);
  assert.equal(j.stage.index, 1);
  assert.equal(j.milestones.every((m) => !m.done), true);

  s.settings.habit = { cue: '20:00', action: 'Ôn 15 thẻ', minMinutes: 5, reason: '' };
  for (let i = 0; i < 7; i++) s.daily[`2026-10-0${i + 1}`] = { rv: 10, ag: 0, nw: 0, sec: 60 };
  j = TA.stats.journey(s, today);
  assert.equal(j.stage.index, 2);
  assert.equal(j.milestones[0].done, true);
  assert.equal(j.milestones[1].done, true);

  TA.exercises.add(s, { title: 'Mock', kind: 'mock', scope: 'full', date: today, doneAt: today, status: 'done', listening: 390, reading: 370 });
  j = TA.stats.journey(s, today);
  assert.equal(j.stage.index, 5);
  assert.equal(j.milestones[3].done, true);
});

test('Ngày làm Nói & Viết tính cả ở ô Tuần này và chặng hành trình, khớp chuỗi ngày ở đầu trang', () => {
  const TA = load(FEATURES);
  const s = TA.store.defaults();
  const today = TA.util.todayISO();
  const start = TA.util.startOfWeek(today);
  const days = Array.from({ length: 7 }, (_, i) => TA.util.addDays(today, -i));
  const inWeek = days.filter((d) => d >= start).length;
  const j = TA.stats.journey(s, today, days);
  assert.deepEqual([j.activeWeek, j.activeTotal], [inWeek, 7]);
  assert.equal(j.milestones.find((m) => m.id === 'rhythm').done, true);
  assert.equal(TA.stats.journey(s, today).activeTotal, 0, 'không truyền swDays thì như cũ');

  TA.vocab.add(s, { word: 'invoice', meaning: 'hoá đơn', date: today }); // sổ trống thì trang chủ là màn bắt đầu, chưa có ô Tuần này
  s.vocab[0].date = '2020-01-01';
  TA.sw = { ...TA.sw, activityDays: () => days };
  const htmlHome = String(TA.registry.pages().find((p) => p.id === 'home').render({ state: s, query: {} }));
  assert.equal((htmlHome.match(/class="week-dot is-active/g) || []).length, inWeek);
  assert.match(htmlHome, new RegExp(`data-week-count>${inWeek}</span>/7 ngày tuần này`));
  assert.match(htmlHome, /7 ngày liên tục/);
});

test('Dashboard, Ôn nhanh 5 phút (review.js) và thanh nhóm Luyện: Đề & sách ↔ Sổ lỗi sai', () => {
  const TA = load(FEATURES, {
    inject: {
      'js/features/review.js': '  TA.__review = { start, getRun: () => run };',
    },
  });
  const s = TA.store.defaults();
  const today = TA.util.todayISO();
  for (let i = 0; i < 20; i++) {
    TA.vocab.add(s, { word: `term${i}`, meaning: `nghia ${i}`, date: today });
  }
  s.settings.dailyNewLimit = 20;
  s.settings.habit = { cue: 'Sau bữa tối', action: 'Ôn 15 thẻ', minMinutes: 5, reason: 'Mục tiêu công việc' };

  const home = TA.registry.pages().find((p) => p.id === 'home');
  const homeHtml = String(home.render({ state: s, query: {} }));
  assert.match(homeHtml, /Chặng \d\/5/);
  assert.match(homeHtml, /Khi Sau bữa tối, tôi sẽ Ôn 15 thẻ/);
  assert.match(homeHtml, /Cân bằng 4 mạch học/);
  assert.match(homeHtml, /href="#\/review\?quick=1"/);

  TA.store.get = () => s;
  TA.store.update = (fn) => { fn(s); };
  const reviewPage = TA.registry.pages().find((p) => p.id === 'review');
  const reviewHtml = String(reviewPage.render({ state: s, query: { quick: '1' } }));
  assert.match(reviewHtml, /Nhịp nhanh 5 phút \(15 thẻ\)/);

  TA.__review.start({ state: s, query: {}, rerender() {} }, { limit: 15 });
  // 15 thẻ được hỏi; từ mới có thêm màn làm quen đứng trước
  const items = TA.__review.getRun().items;
  assert.equal(items.filter((x) => !x.intro).length, 15);
  assert.equal(items.filter((x) => x.intro).length, 15);
  assert.equal(TA.__review.getRun().quick, true);

  const page = (id) => TA.registry.pages().find((p) => p.id === id);
  const practiceBar = String(TA.nav.subnav(page('practice'), s));
  const mistakesBar = String(TA.nav.subnav(page('mistakes'), s));
  assert.match(practiceBar, /href="#\/de-sach" aria-current="page"[\s\S]*href="#\/mistakes"/);
  assert.match(mistakesBar, /href="#\/de-sach">[\s\S]*href="#\/mistakes" aria-current="page"/);
  // Trang không còn tự vẽ thanh chuyển mục riêng (thanh chung do app.js đặt đầu trang)
  assert.doesNotMatch(String(page('practice').render({ state: s, query: {} })), /class="subnav"/);
});
