/**
 * Báo thức học, các lỗi tìm được khi soát: lõi (tools/lib/alarm.mjs), vòng reo (tools/alarm.mjs), cửa sổ dự phòng, phía trang
 * (js/features/alarm.js, thoat.js, linh-vat.js) và chữ ở Cài đặt, hướng dẫn. Mỗi bài khoá một lỗi đã tái hiện.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';
import * as A from '../lib/alarm.mjs';
import * as ALARM from '../alarm.mjs';
const { ringCycle, acquireLock } = ALARM;
const noteLockBusy = (...a) => ALARM.noteLockBusy(...a);
import { buildShowCmd, PS_BOOT } from '../lib/alarm-window.mjs';

const MIN = 60_000;
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const tmp = () => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-soat-'));
const rm = (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
const at = (s) => new Date(s);

// ---------- Lõi ----------

test('writeToday: đồng hồ máy từng sai (ngày tương lai) không làm nuốt tin của ngày thật', () => {
  const d = tmp();
  try {
    const now = at('2026-12-27T12:00:00').getTime();
    A.writeToday(d, { day: '2026-12-29', done: false }, now);
    const r = A.writeToday(d, { day: '2026-12-27', busy: true }, now + 1000);
    assert.ok(r.busyUntil > now, 'tin busy của ngày thật phải được nhận');
    assert.equal(r.day, '2026-12-27');
    // ngày tệp đã lưu nằm xa trong tương lai (lần ghi cũ) cũng không chặn
    fs.writeFileSync(path.join(d, A.TODAY_NAME), JSON.stringify({ day: '2027-03-01', done: true, busyUntil: 0, activeAt: 0 }));
    const r2 = A.writeToday(d, { day: '2026-12-27', active: true }, now + 2000);
    assert.ok(r2.activeAt > 0);
    assert.equal(r2.done, false, 'ngày lạ bị bỏ, không mang "học đủ" sang');
    // trang mang ngày cũ (mở từ hôm qua) vẫn bị bỏ như trước
    const r3 = A.writeToday(d, { day: '2026-12-26', busy: true }, now + 3000);
    assert.equal(r3.day, '2026-12-27');
  } finally { rm(d); }
});

function fakeAlarm(over = {}) {
  const calls = [];
  return {
    calls,
    schedulable: () => ({ ok: true }),
    setTask: async () => ({ ok: true, name: 'Nhip TOEIC bao thuc 12345678', fingerprint: 'fp', nextRunAt: '2026-12-27T13:00:00.000Z', error: null }),
    readTask: async () => ({ exists: true, enabled: true, nextRunAt: null, fingerprint: 'fp', target: '' }),
    removeTask: async (p) => { calls.push(['removeTask', p.name]); return { ok: true }; },
    ...over,
  };
}

test('get({check}): Windows trả lời hỏng hay chậm (readTask có error) thì giữ nguyên trạng thái, không kết luận "không còn lịch"', async () => {
  const d = tmp();
  try {
    A.writeConfig(d, { on: true, task: { state: 'ok', name: 'X', root: d } });
    const svc = A.createAlarmService({ alarm: fakeAlarm({ readTask: async () => ({ exists: false, error: 'Windows trả lời chậm quá' }) }), dataDir: d, root: d, log: () => {} });
    const g = await svc.get({ check: true });
    assert.equal(g.config.task.state, 'ok');
    assert.equal(A.readConfig(d).task.state, 'ok', 'tệp không bị ghi lỗi');
    const svc2 = A.createAlarmService({ alarm: fakeAlarm({ readTask: async () => ({ exists: false }) }), dataDir: d, root: d, log: () => {} });
    assert.equal((await svc2.get({ check: true })).config.task.state, 'error', 'không có error mà exists false: đúng là mất lịch');
  } finally { rm(d); }
});

test('post({on:false}): gỡ lịch thất bại thì nói và giữ tên lịch để lần sau gỡ lại, không báo "đã tắt" suông', async () => {
  const d = tmp();
  const logs = [];
  try {
    A.writeConfig(d, { on: true, task: { state: 'ok', name: 'X', root: d } });
    const svc = A.createAlarmService({ alarm: fakeAlarm({ removeTask: async () => ({ ok: false, removed: false, error: 'Windows từ chối quyền' }) }), dataDir: d, root: d, log: (m) => logs.push(m) });
    const v = await svc.post({ on: false });
    assert.equal(v.config.on, false);
    assert.equal(v.config.task.name, 'X', 'giữ tên để start() thử gỡ lại');
    assert.match(v.config.task.error, /Chưa gỡ được lịch/);
    assert.ok(logs.some((l) => /Windows từ chối quyền/.test(l)), 'có ghi log');
    // gỡ được thì sạch như cũ
    const ok = A.createAlarmService({ alarm: fakeAlarm(), dataDir: d, root: d, log: () => {} });
    const v2 = await ok.post({ on: true });
    assert.equal(v2.config.task.state, 'ok');
    const v3 = await ok.post({ on: false });
    assert.equal(v3.config.task.name, '');
    assert.equal(v3.config.task.state, 'none');
  } finally { rm(d); }
});

test('post({on:true}): Windows nhận lịch nhưng đọc lại không thấy lần chạy tới thì gỡ lịch vừa đặt, không để mồ côi', async () => {
  const d = tmp();
  try {
    const al = fakeAlarm({ setTask: async () => ({ ok: false, name: 'Nhip TOEIC bao thuc 12345678', fingerprint: '', nextRunAt: null, error: 'đọc lại không thấy' }) });
    const svc = A.createAlarmService({ alarm: al, dataDir: d, root: d, log: () => {} });
    const v = await svc.post({ on: true });
    assert.equal(v.config.task.state, 'error');
    assert.deepEqual(al.calls, [['removeTask', 'Nhip TOEIC bao thuc 12345678']]);
  } finally { rm(d); }
});

test('clearTransient: lúc thoát Nhịp xoá "đang bận", "đang học" của phiên đã đóng, giữ "học đủ" và giao diện', () => {
  const d = tmp();
  try {
    const now = at('2026-12-27T20:00:00').getTime();
    A.writeToday(d, { day: '2026-12-27', done: true, busy: true, active: true, theme: 'dark' }, now);
    const r = A.clearTransient(d);
    assert.equal(r.busyUntil, 0);
    assert.equal(r.activeAt, 0);
    assert.equal(r.done, true);
    assert.equal(r.theme, 'dark');
    assert.equal(A.readToday(d).busyUntil, 0);
    assert.doesNotThrow(() => A.clearTransient(path.join(d, 'khong-co')));
  } finally { rm(d); }
});

test('exit.mjs gọi clearTransient trước khi chốt "bye"', () => {
  const src = read('tools/lib/exit.mjs');
  assert.match(src, /clearTransient\(dataDir\)/);
  assert.ok(src.indexOf('clearTransient(dataDir)') < src.indexOf("broadcast('bye'"));
});

// ---------- Vòng reo ----------

function fakeLib(over = {}) {
  const st = {
    cfg: { on: true, times: ['20:00'], days: [0, 1, 2, 3, 4, 5, 6], mascot: 'ket', tune: 'lonton', volume: 55, snoozeMin: 10, skipWhenDone: true, ringFullscreen: false, skipDay: null, motion: 'theo-nhip', lines: [] },
    today: { day: '', done: false, busyUntil: 0, activeAt: 0, theme: 'light', motion: 'full' },
    log: [], verdict: { ring: 'co', why: '', late: false }, ...over,
  };
  return {
    st,
    LATE_MS: 3 * MIN, MAX_LATE_MS: 75 * MIN, MAX_SNOOZE: 3, AUTO_REPEAT_MS: 10 * MIN, HOLD_MS: 60 * MIN, LOCK_NAME: '.alarm.lock',
    readConfig: () => ({ ...st.cfg }), readToday: () => ({ ...st.today }),
    writeConfig: (_d, c) => { st.cfg = { ...c }; st.writes = (st.writes || 0) + 1; return st.cfg; },
    lastDue: (cfg, now) => new Date(Math.floor(now / MIN) * MIN),
    decide: () => st.verdict, lastRung: () => null, takeTest: () => false,
    messageFor: () => 'Vài phút thôi cũng được, mình ôn nhé?', gainOf: () => 0.3,
    appendLog: (_d, row) => st.log.push(row),
  };
}
function fakeClock(start = new Date(2026, 11, 26, 20, 0, 0).getTime()) {
  const c = { t: start, timers: [] };
  c.now = () => c.t;
  c.after = (ms, fn) => { c.timers.push({ at: c.t + ms, fn }); };
  c.sleep = async (ms) => {
    c.t += ms;
    for (const tm of c.timers.filter((x) => x.at <= c.t)) { c.timers.splice(c.timers.indexOf(tm), 1); tm.fn(); }
    await Promise.resolve();
  };
  return c;
}
function fakeWin(clock, { states = [] } = {}) {
  const w = { shows: [], sent: [], closes: [], handler: null };
  w.onEvent = (fn) => { w.handler = fn; return () => { w.handler = null; }; };
  w.prepare = async () => {};
  w.show = async (v) => { w.shows.push({ at: clock.t, v }); return { ok: true, kind: 'wpf' }; };
  w.send = (c) => { w.sent.push(c); return true; };
  w.close = async () => { w.closes.push(clock.t); };
  w.notifyState = async () => (states.length ? states.shift() : 5);
  w.emit = (ev) => w.handler && w.handler(ev);
  return w;
}
const run = async (lib, win, clock, over = {}) => {
  const dir = tmp();
  try { return await ringCycle({ lib, dataDir: dir, kind: 'lich', win, now: clock.now, sleep: clock.sleep, notifyState: () => win.notifyState(), openApp: () => {}, log: () => {}, ...over }); } finally { rm(dir); }
};

test('"Hôm nay thôi" và "Để mai" bỏ qua cả các giờ hẹn còn lại của hôm nay (skipDay); đóng cửa sổ bằng cách khác thì không', async () => {
  for (const nut of ['thoi', 'de-mai']) {
    const clock = fakeClock(); const lib = fakeLib(); const win = fakeWin(clock);
    clock.after(5_000, () => win.emit({ type: 'nut', nut }));
    await run(lib, win, clock);
    assert.equal(lib.st.cfg.skipDay, '2026-12-26', nut);
  }
  const clock = fakeClock(); const lib = fakeLib(); const win = fakeWin(clock);
  clock.after(5_000, () => win.emit({ type: 'dong', why: 'x' }));
  const r = await run(lib, win, clock);
  assert.equal(lib.st.cfg.skipDay, null);
  assert.equal(r.result, 'dong-cua-so');
});

test('mỗi chuyện một kết quả riêng: mở Cài đặt, bị tắt lúc chờ, nhường chỗ, đóng cửa sổ; chỉ nút ✕ mới là "thoi"', async () => {
  let clock = fakeClock(); let lib = fakeLib(); let win = fakeWin(clock);
  clock.after(5_000, () => win.emit({ type: 'nut', nut: 'cai-dat' }));
  clock.after(6_000, () => win.emit({ type: 'nhip-hien' }));
  assert.equal((await run(lib, win, clock)).result, 'mo-cai-dat');
  clock = fakeClock(); lib = fakeLib(); win = fakeWin(clock);
  clock.after(5_000, () => win.emit({ type: 'nut', nut: 'bao-lai', phut: 5 }));
  clock.after(5_000 + 3 * MIN, () => { lib.st.cfg.on = false; });
  assert.equal((await run(lib, win, clock)).result, 'bi-tat');
  clock = fakeClock(); lib = fakeLib(); win = fakeWin(clock);
  let yielded = false;
  clock.after(8_000, () => { yielded = true; });
  assert.equal((await run(lib, win, clock, { lock: { beat() {}, yieldRequested: () => yielded }, kind: 'thu' })).result, 'nhuong');
});

test('chờ Windows hết bận xong thì đọc lại cấu hình: tắt, học đủ hay đang thi trong lúc chờ thì không hiện cửa sổ', async () => {
  let clock = fakeClock(); let lib = fakeLib(); let win = fakeWin(clock, { states: [2, 2] });
  clock.after(40_000, () => { lib.st.cfg.on = false; });
  let r = await run(lib, win, clock);
  assert.equal(win.shows.length, 0);
  assert.equal(r.result, 'bi-tat');
  clock = fakeClock(); lib = fakeLib(); win = fakeWin(clock, { states: [2, 2] });
  clock.after(40_000, () => { lib.st.today = { ...lib.st.today, day: '2026-12-26', done: true }; });
  r = await run(lib, win, clock);
  assert.equal(win.shows.length, 0);
  assert.equal(r.result, 'im-hoc-du');
});

test('noteLockBusy: lượt hẹn sau gặp khoá còn tươi thì ghi một dòng nhật ký, để "không có ghi chép" không báo nhầm', () => {
  const d = tmp();
  try {
    A.writeConfig(d, { on: true, times: ['20:00', '20:05'] });
    const now = at('2026-12-26T20:05:10').getTime();
    const row = noteLockBusy({ lib: A, dataDir: d, now: () => now, reason: 'Đang có lượt reo khác' });
    assert.equal(row.result, 'bo-qua-dang-reo');
    const rows = A.readLog(d, 5);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].due, at('2026-12-26T20:05:00').toISOString());
    assert.equal(A.lastRung(d), at('2026-12-26T20:05:00').toISOString());
    // không có lần hẹn nào gần đây thì không ghi gì
    const d2 = tmp();
    try {
      A.writeConfig(d2, { on: true, times: ['07:00'] });
      assert.equal(noteLockBusy({ lib: A, dataDir: d2, now: () => at('2026-12-26T20:05:10').getTime(), reason: 'x' }), null);
    } finally { rm(d2); }
  } finally { rm(d); }
});

// ---------- Cửa sổ dự phòng ----------

test('buildShowCmd mang cờ silent (im tiếng hoặc không nhạc) và hộp WinForms dự phòng chỉ kêu khi không silent', () => {
  const base = { title: 't', line: 'x', lateLine: '', silent: false, mascot: 'ket', tune: 'lonton', gain: 0.5, motion: 'full', theme: 'light', snoozeMin: 10, snoozeLeft: 3 };
  const FR = { ket: { ring: { tep: 'a.png' } } };
  assert.equal(buildShowCmd(base, { frames: FR, root: ROOT }).silent, false);
  assert.equal(buildShowCmd({ ...base, silent: true }, { frames: FR, root: ROOT }).silent, true);
  assert.equal(buildShowCmd({ ...base, tune: null }, { frames: FR, root: ROOT }).silent, true, 'Không nhạc cũng im tiếng');
  assert.match(read('tools/lib/alarm-window-forms.ps1'), /if \(-not \[bool\]\$c\.silent\) \{[^}]*Asterisk\.Play\(\)/);
});

// ---------- Trang ----------

function loadAlarm({ extra = {}, info = null } = {}) {
  const posts = [];
  const handlers = {};
  const window = { addEventListener() {}, TA_CONTENT: null };
  const document = {
    documentElement: { getAttribute: () => 'light' },
    addEventListener: (t, fn) => { (handlers[t] = handlers[t] || []).push(fn); },
    visibilityState: 'visible', createElement: () => ({}), head: { appendChild() {} },
  };
  const intervals = []; const cleared = [];
  const fetch = async (url, init) => {
    if (init && init.method === 'POST') { posts.push({ url, body: JSON.parse(init.body) }); return { ok: true, json: async () => ({ ok: true, ...(info || {}) }) }; }
    return { ok: true, json: async () => ({ ok: true, ...(info || {}) }) };
  };
  const ctx = vm.createContext({
    window, document, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, fetch,
    setInterval: (fn, ms) => { const h = { fn, ms, unref() {} }; intervals.push(h); return h; }, clearInterval: (h) => cleared.push(h), ...extra,
  });
  for (const f of ['js/core/namespace.js', 'assets/linh-vat/danh-sach.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/events.js']) vm.runInContext(read(f), ctx, { filename: f });
  const TA = window.TA;
  TA.storage = { mode: 'server' };
  const commands = [];
  TA.registry = { widget() {}, command: (d) => commands.push(d) };
  TA.forms = { field: (label, control) => TA.h.html`<div class="field">${label}${control}</div>` };
  TA.icon = (n) => `<i data-i="${n}"></i>`;
  TA.views = { callout: () => '' };
  TA.router = { isExamLocked: () => true };
  TA.store = { get: () => ({ settings: { habit: { cue: 'Sau bữa tối lúc 19:30' } } }) };
  vm.runInContext(read('js/features/alarm.js'), ctx, { filename: 'js/features/alarm.js' });
  return { TA, posts, handlers, intervals, cleared, commands };
}
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const INFO_ON = { supported: true, config: { on: true, times: ['20:00'], days: [0, 1, 2, 3, 4, 5, 6], task: { state: 'ok' }, mascot: 'ket', tune: 'lonton', volume: 55, snoozeMin: 10, lines: [] }, next: null, recent: [] };

test('Reporter: sau khi Nhịp thoát ("bye") trang thôi gửi tin, dừng vòng 5 giây; "exiting" tạm dừng, "exit-failed" gửi lại', async () => {
  const w = loadAlarm({ info: INFO_ON });
  w.TA.bus.emit('route:change', { page: { id: 'exam' }, path: '/exam' });
  await tick();
  assert.ok(w.posts.some((p) => p.body.busy === true), 'trước khi thoát: đang thi thật nên gửi busy');
  const press = () => w.handlers.pointerdown.forEach((fn) => fn({}));
  w.posts.length = 0;
  w.TA.bus.emit('server:exit', { phase: 'exiting' });
  press();
  assert.equal(w.posts.length, 0, 'đang thoát: không gửi');
  w.TA.bus.emit('server:exit', { phase: 'exit-failed' });
  press();
  assert.ok(w.posts.some((p) => p.body.active === true), 'thoát hỏng: Nhịp còn mở, gửi lại bình thường');
  w.posts.length = 0;
  w.TA.bus.emit('server:exit', { phase: 'bye' });
  press();
  w.TA.bus.emit('server:exit', { phase: 'exit-failed' });
  press();
  assert.equal(w.posts.length, 0, 'đã tắt: không gửi nữa, kể cả khi có tin lạ');
  assert.ok(w.cleared.length >= 1, 'đã dừng vòng 5 giây');
});

test('Bật báo thức lần đầu: ô Giờ đổi theo giờ lấy từ lời hẹn (19:30), không còn 20:00 trong khi máy chủ đã đặt 19:30', async () => {
  const w = loadAlarm({ info: { ...INFO_ON, config: { ...INFO_ON.config, on: false, times: ['20:00'], changedAt: null } } });
  const clicks = {};
  const input = { value: '20:00' };
  const el = { isConnected: true, innerHTML: '', querySelector: (s) => (s === '[data-al-time]' ? input : null), querySelectorAll: () => [] };
  const root = { querySelector: () => el };
  const ctx = { cleanup() {}, on: (type, sel, fn) => { clicks[`${type} ${sel}`] = fn; } };
  w.TA.alarm.mount(root, ctx);
  await tick();
  clicks['click [data-al-switch]']({}, {});
  await tick();
  assert.equal(input.value, '19:30');
  assert.deepEqual(w.posts.at(-1).body.times, ['19:30']);
});

// ---------- Chữ ----------

test('chữ Cài đặt và hướng dẫn nói đúng: linh vật ở góc phải dưới có bóng lời và nhạc; mốc muộn khớp MAX_LATE_MS', () => {
  const js = read('js/features/alarm.js');
  const hd = read('huong-dan.html');
  const adr = read('docs/ADR-009-bao-thuc.md');
  const mins = A.MAX_LATE_MS / MIN;
  for (const [ten, s] of [['alarm.js', js], ['huong-dan.html', hd]]) {
    assert.doesNotMatch(s, /Windows mở một cửa sổ nhỏ/, `${ten}: không có khung cửa sổ`);
    assert.doesNotMatch(s, /Cửa sổ hiện sau vài giây/, `${ten}: reo thử`);
    assert.doesNotMatch(s, /khoảng 45 phút, Nhịp hiện/, `${ten}: mốc cũ`);
  }
  assert.match(js, /linh vật hiện ở góc phải dưới màn hình, có bóng lời và nhạc/);
  assert.match(hd, /linh vật hiện ở góc phải dưới màn hình, có bóng lời và nhạc/);
  // Hứa "khoảng một giờ": Windows chạy bù lịch lỡ có thể chậm 10 phút, nên mốc thật phải dài hơn lời hứa chừng ấy
  for (const s of [js, hd]) assert.match(s, /trong khoảng một giờ/);
  assert.ok(mins >= 60 + 10);
  assert.match(adr, new RegExp(`quá ${mins} phút \\(\x60MAX_LATE_MS\x60`));
});

test('xem trước hình dáng thật: mục Cài đặt có khung màn hình nhỏ, linh vật ở góc phải dưới kèm bóng lời', () => {
  const js = read('js/features/alarm.js');
  assert.match(js, /data-al-stage/);
  assert.match(js, /class="al-stage__bubble"/);
  assert.match(js, /data-al-stage-art/);
  const css = read('css/bao-thuc.css');
  assert.match(css, /\.al-stage\b/);
  assert.match(css, /\.al-stage__pet\s*\{[^}]*right:[^}]*bottom:/);
});

test('tĩnh: màn "Nhịp đã tắt" nhắc báo thức vẫn reo; linh vật dừng khi Nhịp đã thoát; bảng lệnh có Báo thức và Linh vật', () => {
  const thoat = read('js/features/thoat.js');
  assert.match(thoat, /Báo thức học vẫn reo đúng giờ khi Nhịp đã đóng/);
  const lv = read('js/features/linh-vat.js');
  assert.match(lv, /daThoat/);
  assert.match(lv, /TA\.bus\.on\('server:exit'/);
  assert.match(lv, /id: 'linh-vat-an'/);
  const al = read('js/features/alarm.js');
  assert.match(al, /id: 'alarm-settings'/);
  assert.match(al, /#\/settings#bao-thuc/);
});

test('không hiện được cửa sổ thì mở Nhịp ở mục Báo thức một lần (người học không mất lượt nhắc mà không hay); lượt thử thì chỉ báo lỗi', async () => {
  for (const [kind, mo] of [['lich', ['bao-thuc']], ['thu', []]]) {
    const clock = fakeClock(); const lib = fakeLib(); const win = fakeWin(clock);
    win.show = async () => ({ ok: false, why: 'PowerShell bị chính sách chặn' });
    const opened = [];
    const r = await run(lib, win, clock, { kind, openApp: (t) => opened.push(t) });
    assert.equal(r.result, 'loi', kind);
    assert.deepEqual(opened, mo, kind);
  }
});

test('máy ngủ lâu, lượt khác đã lấy khoá: tiến trình cũ tỉnh lại thì nhường, không hiện cửa sổ thứ hai', async () => {
  const clock = fakeClock(); const lib = fakeLib(); const win = fakeWin(clock);
  let mat = false;
  clock.after(5_000, () => win.emit({ type: 'nut', nut: 'bao-lai', phut: 10 }));
  clock.after(60_000, () => { mat = true; });
  const r = await run(lib, win, clock, { lock: { beat() {}, yieldRequested: () => false, lost: () => mat } });
  assert.equal(r.result, 'nhuong');
  assert.equal(win.shows.length, 1);
});

test('acquireLock: lost() đúng khi tệp khoá mang pid khác hoặc đã mất', async () => {
  const d = tmp();
  try {
    const k = await acquireLock({ dataDir: d, kind: 'lich', pid: process.pid });
    assert.equal(k.ok, true);
    assert.equal(k.lost(), false);
    fs.writeFileSync(path.join(d, '.alarm.lock'), JSON.stringify({ pid: process.pid + 1, kind: 'lich', at: Date.now() }));
    assert.equal(k.lost(), true);
    fs.rmSync(path.join(d, '.alarm.lock'));
    assert.equal(k.lost(), true);
  } finally { rm(d); }
});

test('script cửa sổ được đọc rồi chạy như khối lệnh: chính sách "chỉ chạy tệp .ps1 đã ký" và dấu [ ] trong đường dẫn không làm hỏng báo thức', () => {
  assert.doesNotMatch(PS_BOOT, /&\s*\$env:NHIP_AW_FILE/);
  assert.match(PS_BOOT, /\[IO\.File\]::ReadAllText\(\$env:NHIP_AW_FILE/);
  assert.match(PS_BOOT, /\[ScriptBlock\]::Create/);
  for (const f of ['alarm-window.ps1', 'alarm-window-forms.ps1']) assert.doesNotMatch(read(`tools/lib/${f}`), /PSScriptRoot|PSCommandPath|MyInvocation/, f);
});
