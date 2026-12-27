/**
 * Báo thức học, phần lõi (tools/lib/alarm.mjs) và API máy chủ (/api/alarm*): cấu hình rác, quyết định reo theo bảng tình huống
 * (đồng hồ giả), giờ hẹn, câu nhắc, nhật ký, và lệnh ghi cần X-Nhip. Máy chủ dùng bộ đặt lịch GIẢ, không chạm lịch thật.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import * as A from '../lib/alarm.mjs';

const tmp = () => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-bt-'));
const rm = (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
const at = (s) => new Date(s); // giờ máy: '2026-12-26T20:00:00' không có Z
const cfgOn = (o = {}) => A.cleanConfig({ on: true, times: ['20:00'], ...o });
const today = (o = {}) => ({ day: '2026-12-26', done: false, busyUntil: 0, activeAt: 0, theme: 'light', motion: 'full', ...o });

test('cleanConfig: rác thành cấu hình hợp lệ, không ném lỗi', () => {
  for (const raw of [null, undefined, 5, 'x', [], {}, { times: 'x', days: 'y', volume: 'to', lines: 7, task: 3 }]) {
    const c = A.cleanConfig(raw);
    assert.equal(c.v, 1);
    assert.deepEqual(c.times, ['20:00']);
    assert.deepEqual(c.days, [0, 1, 2, 3, 4, 5, 6]);
    assert.equal(c.mascot, 'ket');
    assert.equal(c.tune, 'lonton');
    assert.equal(c.volume, 55);
    assert.equal(c.snoozeMin, 10);
    assert.equal(c.on, false);
    assert.deepEqual(c.lines, []);
    assert.equal(c.task.state, 'none');
  }
  const c = A.cleanConfig({ on: true, times: ['7:5', '25:00', '21:30', '21:30', '06:15'], days: [1, 1, 9, -1, 3, '4'], mascot: 'rong', motion: 'x', tune: 'khong', volume: 500, snoozeMin: 7,
    lines: ['  Một\u0007 câu\n', '', 'x'.repeat(300), 'a', 'b', 'c', 'd', 'e'], skipDay: '2026-13-40', changedAt: 'hôm qua', machine: 'abc' });
  assert.deepEqual(c.times, ['06:15', '21:30']);
  assert.deepEqual(c.days, [1, 3]);
  assert.equal(c.mascot, 'ket');
  assert.equal(c.motion, 'theo-nhip');
  assert.equal(c.tune, 'khong');
  assert.equal(c.volume, 100);
  assert.equal(c.snoozeMin, 10);
  assert.equal(c.lines.length, 5);
  assert.equal(c.lines[0], 'Một câu');
  assert.equal(c.lines[1].length, 120);
  assert.equal(c.skipDay, null);
  assert.equal(c.changedAt, null);
  assert.equal(c.machine, null);
  assert.equal(A.cleanConfig({ volume: 3 }).volume, 10);
  assert.equal(A.cleanConfig({ days: [] }).days.length, 7);
  assert.ok(Object.isFrozen(A.DEFAULTS));
  // danh sách linh vật có thể dài thêm khi tạo con mới bằng tools/linh-vat.mjs: kiểm theo danh-sach.json, không gắn cứng số con
  const ds = JSON.parse(fs.readFileSync(new URL('../../assets/linh-vat/danh-sach.json', import.meta.url), 'utf8'));
  assert.deepEqual([...A.MASCOTS], ds.con.map((c) => c.ma));
  assert.deepEqual([...A.TUNES], ds.nhac.map((n) => n.ma));
  assert.ok(A.MASCOTS.length >= 8 && A.TUNES.length >= 8);
});

test('readConfig/writeConfig: tệp thiếu hay hỏng ra mặc định và không bị ghi đè', () => {
  const d = tmp();
  try {
    assert.deepEqual(A.readConfig(d), A.cleanConfig({}));
    fs.writeFileSync(path.join(d, A.CONFIG_NAME), '{hỏng');
    assert.equal(A.readConfig(d).on, false);
    assert.equal(fs.readFileSync(path.join(d, A.CONFIG_NAME), 'utf8'), '{hỏng');
    A.writeConfig(d, { on: true, volume: 80 });
    const back = A.readConfig(d);
    assert.equal(back.on, true);
    assert.equal(back.volume, 80);
    assert.deepEqual(fs.readdirSync(d).filter((f) => f.endsWith('.part')), []);
  } finally { rm(d); }
});

test('mergeConfig: chỉ nhận trường người học đổi; đặt changedAt, xoá skipDay khi đổi bật/giờ/ngày', () => {
  const now = at('2026-12-26T10:00:00');
  const cur = A.cleanConfig({ on: true, times: ['20:00'], skipDay: '2026-12-26', changedAt: '2026-12-01T00:00:00.000Z', machine: 'a1b2c3d4e5f6', task: { name: 'T', state: 'ok' } });
  const same = A.mergeConfig(cur, { volume: 70, lines: ['Chào'] }, now);
  assert.equal(same.volume, 70);
  assert.equal(same.skipDay, '2026-12-26');
  assert.equal(same.changedAt, cur.changedAt);
  const t = A.mergeConfig(cur, { times: ['21:00'] }, now);
  assert.deepEqual(t.times, ['21:00']);
  assert.equal(t.skipDay, null);
  assert.equal(t.changedAt, now.toISOString());
  assert.equal(A.mergeConfig(cur, { days: [1, 2] }, now).changedAt, now.toISOString());
  assert.equal(A.mergeConfig(cur, { on: false }, now).changedAt, now.toISOString());
  // đặt lại đúng giá trị cũ không phải là đổi
  assert.equal(A.mergeConfig(cur, { times: ['20:00'], on: true }, now).changedAt, cur.changedAt);
  // trang không được tự viết trạng thái lịch, dấu máy, mốc đổi
  const evil = A.mergeConfig(cur, { task: { state: 'none', name: 'khác' }, machine: 'ffffffffffff', changedAt: null, v: 9, volume: 20 }, now);
  assert.equal(evil.task.name, 'T');
  assert.equal(evil.machine, 'a1b2c3d4e5f6');
  assert.equal(evil.changedAt, cur.changedAt);
  assert.equal(evil.volume, 20);
  assert.equal(A.mergeConfig(cur, { skipDay: '2026-12-27' }, now).skipDay, '2026-12-27');
  assert.equal(A.mergeConfig(cur, 'rác', now).volume, cur.volume);
});

test('readToday/writeToday: busy → busyUntil +90 giây; ngày cũ không đè ngày mới; sang ngày thì đặt lại', () => {
  const d = tmp();
  const now = at('2026-12-26T19:00:00').getTime();
  try {
    assert.equal(A.readToday(d).done, false);
    A.writeToday(d, { day: '2026-12-26', busy: true, active: true, theme: 'dark', motion: 'subtle' }, now);
    let t = A.readToday(d);
    assert.equal(t.busyUntil, now + 90_000);
    assert.equal(t.activeAt, now);
    assert.equal(t.theme, 'dark');
    assert.equal(t.motion, 'subtle');
    A.writeToday(d, { day: '2026-12-26', busy: false, done: true }, now + 1000);
    t = A.readToday(d);
    assert.equal(t.busyUntil, 0);
    assert.equal(t.done, true);
    assert.equal(t.activeAt, now);
    // trang mở từ hôm qua gửi muộn: bỏ qua
    A.writeToday(d, { day: '2026-12-25', done: false, busy: true }, now + 2000);
    assert.equal(A.readToday(d).done, true);
    assert.equal(A.readToday(d).busyUntil, 0);
    // sang ngày mới: done, activeAt đặt lại
    A.writeToday(d, { day: '2026-12-27', active: true }, now + 86_400_000);
    t = A.readToday(d);
    assert.equal(t.day, '2026-12-27');
    assert.equal(t.done, false);
    // rác
    A.writeToday(d, { day: 'x', done: 'có', theme: 'đỏ', motion: 9 }, now);
    assert.equal(A.readToday(d).day, '2026-12-27');
    assert.ok(['light', 'dark'].includes(A.readToday(d).theme));
    fs.writeFileSync(path.join(d, A.TODAY_NAME), 'hỏng');
    assert.equal(A.readToday(d).done, false);
  } finally { rm(d); }
});

test('putTest/takeTest: hết hạn sau 60 giây, lấy một lần', () => {
  const d = tmp();
  const now = at('2026-12-26T19:00:00').getTime();
  try {
    assert.equal(A.takeTest(d, now), false);
    A.putTest(d, now);
    assert.equal(A.takeTest(d, now + 30_000), true);
    assert.equal(A.takeTest(d, now + 31_000), false);
    A.putTest(d, now);
    assert.equal(A.takeTest(d, now + 61_000), false);
    assert.equal(fs.existsSync(path.join(d, A.TEST_NAME)), false);
    fs.writeFileSync(path.join(d, A.TEST_NAME), 'hỏng');
    assert.equal(A.takeTest(d, now), false);
  } finally { rm(d); }
});

test('lastDue: lần hẹn gần nhất ≤ now + 60 giây, theo giờ × ngày', () => {
  const c = cfgOn({ times: ['08:00', '20:00'], days: [1, 2, 3, 4, 5] }); // T2–T6
  // 2026-12-26 là Thứ bảy
  assert.equal(A.lastDue(c, at('2026-12-26T21:00:00')).getTime(), at('2026-12-25T20:00:00').getTime());
  assert.equal(A.lastDue(c, at('2026-12-25T19:59:30')).getTime(), at('2026-12-25T20:00:00').getTime(), 'trong 60 giây trước giờ hẹn vẫn tính là tới hạn');
  assert.equal(A.lastDue(c, at('2026-12-25T19:58:00')).getTime(), at('2026-12-25T08:00:00').getTime());
  assert.equal(A.lastDue(c, at('2026-12-28T00:10:00')).getTime(), at('2026-12-25T20:00:00').getTime());
  assert.ok(A.lastDue(c, at('2026-12-26T10:00:00')) instanceof Date);
});

test('nextDue: tắt thì null; bỏ qua skipDay; học đủ thì sang mai; lần đầu sau khi đổi thì luôn tính', () => {
  const now = at('2026-12-26T10:00:00');
  assert.equal(A.nextDue(A.cleanConfig({ on: false }), now, today()), null);
  const c = cfgOn();
  assert.equal(A.nextDue(c, now, today()).getTime(), at('2026-12-26T20:00:00').getTime());
  assert.equal(A.nextDue({ ...c, skipDay: '2026-12-26' }, now, today()).getTime(), at('2026-12-27T20:00:00').getTime());
  assert.equal(A.nextDue(c, now, today({ done: true })).getTime(), at('2026-12-27T20:00:00').getTime());
  assert.equal(A.nextDue({ ...c, skipWhenDone: false }, now, today({ done: true })).getTime(), at('2026-12-26T20:00:00').getTime());
  // vừa đổi lúc 09:00: lần hẹn đầu tiên luôn reo dù đã học đủ
  assert.equal(A.nextDue({ ...c, changedAt: at('2026-12-26T09:00:00').toISOString() }, now, today({ done: true })).getTime(), at('2026-12-26T20:00:00').getTime());
  // chỉ ngày thứ Hai
  assert.equal(A.nextDue(cfgOn({ days: [1] }), now, today()).getTime(), at('2026-12-28T20:00:00').getTime());
  // sau giờ hẹn: mai
  assert.equal(A.nextDue(c, at('2026-12-26T21:00:00'), today()).getTime(), at('2026-12-27T20:00:00').getTime());
});

test('decide: thứ tự thử → tắt → ngày → bỏ qua → đã reo → quá muộn → học đủ → bận → học → reo', () => {
  const due = at('2026-12-26T20:00:00');
  const base = { cfg: cfgOn({ changedAt: '2026-12-20T00:00:00.000Z' }), today: today(), now: new Date(due.getTime() + 20_000), due, kind: 'lich', lastRung: null };
  const run = (o) => A.decide({ ...base, ...o });
  assert.deepEqual(run({}), { ring: 'co', why: '', late: false });
  // thử: reo ngay kể cả khi tắt, bận, đã học đủ
  assert.deepEqual(run({ kind: 'thu', cfg: A.cleanConfig({ on: false }), today: today({ done: true, busyUntil: due.getTime() + 999999 }) }).ring, 'co');
  assert.equal(run({ cfg: A.cleanConfig({ on: false }) }).ring, 'khong');
  assert.equal(run({ cfg: A.cleanConfig({ on: false }) }).why, '');
  assert.equal(run({ cfg: cfgOn({ days: [1, 2], changedAt: '2026-12-20T00:00:00.000Z' }) }).ring, 'khong'); // thứ bảy không có trong ngày
  assert.equal(run({ cfg: cfgOn({ skipDay: '2026-12-26', changedAt: '2026-12-20T00:00:00.000Z' }) }).why, 'im-bo-qua');
  assert.equal(run({ lastRung: due.toISOString() }).ring, 'khong');
  assert.equal(run({ lastRung: new Date(due.getTime() + 5000).toISOString() }).ring, 'khong', 'đồng hồ lùi: lượt đã xử lý không reo lại');
  assert.equal(run({ lastRung: at('2026-12-25T20:00:00').toISOString() }).ring, 'co');
  // muộn
  const late = run({ now: new Date(due.getTime() + 10 * 60_000) });
  assert.deepEqual(late, { ring: 'co-im', why: '', late: true });
  assert.equal(run({ now: new Date(due.getTime() + 74 * 60_000) }).ring, 'co-im');
  assert.deepEqual(run({ now: new Date(due.getTime() + 76 * 60_000) }), { ring: 'khong', why: 'qua-muon', late: true });
  // học đủ
  assert.equal(run({ today: today({ done: true }) }).why, 'im-hoc-du');
  assert.equal(run({ today: today({ done: true }), cfg: cfgOn({ skipWhenDone: false, changedAt: '2026-12-20T00:00:00.000Z' }) }).ring, 'co');
  assert.equal(run({ today: today({ day: '2026-12-25', done: true }) }).ring, 'co', 'học đủ của ngày khác không tính');
  // qua nửa đêm: lần hẹn 23:50 của ngày 26, now là 00:10 ngày 27, trang báo đã học đủ ngày 26
  const d2 = at('2026-12-26T23:50:00');
  const cfg2 = cfgOn({ times: ['23:50'], changedAt: '2026-12-20T00:00:00.000Z' });
  assert.equal(run({ due: d2, cfg: cfg2, now: at('2026-12-27T00:05:00'), today: today({ day: '2026-12-26', done: true }) }).why, 'im-hoc-du');
  assert.equal(run({ due: d2, cfg: cfg2, now: at('2026-12-27T00:05:00'), today: today({ day: '2026-12-27', done: true }) }).ring, 'co-im');
  // bận, đang học
  assert.equal(run({ today: today({ busyUntil: base.now.getTime() + 1000 }) }).why, 'im-dang-ban');
  assert.equal(run({ today: today({ busyUntil: base.now.getTime() - 1 }) }).ring, 'co');
  assert.equal(run({ today: today({ activeAt: base.now.getTime() - 60_000 }) }).why, 'im-dang-hoc');
  assert.equal(run({ today: today({ activeAt: base.now.getTime() - 10 * 60_000 }) }).ring, 'co', 'thao tác từ lâu không phải đang học');
  // thứ tự: học đủ đi trước bận; bận đi trước đang học; quá muộn đi trước học đủ
  assert.equal(run({ today: today({ done: true, busyUntil: base.now.getTime() + 1000 }) }).why, 'im-hoc-du');
  assert.equal(run({ today: today({ busyUntil: base.now.getTime() + 1000, activeAt: base.now.getTime() }) }).why, 'im-dang-ban');
  assert.equal(run({ now: new Date(due.getTime() + 80 * 60_000), today: today({ done: true }) }).why, 'qua-muon');
  // lần hẹn đầu sau changedAt: bỏ qua học đủ và đang học, vẫn tôn trọng đang bận
  const fresh = cfgOn({ changedAt: at('2026-12-26T19:00:00').toISOString() });
  assert.equal(run({ cfg: fresh, today: today({ done: true, activeAt: base.now.getTime() }) }).ring, 'co');
  assert.equal(run({ cfg: fresh, today: today({ busyUntil: base.now.getTime() + 1000 }) }).why, 'im-dang-ban');
  // đã có một lần hẹn khác sau changedAt: không còn là lần đầu
  const old = cfgOn({ changedAt: at('2026-12-24T19:00:00').toISOString() });
  assert.equal(run({ cfg: old, today: today({ done: true }) }).why, 'im-hoc-du');
  // bài kiểm trong thiết kế: đặt giờ sau 1 phút, ngồi yên ở Cài đặt (activeAt 0) → reo
  const soon = cfgOn({ times: ['10:01'], changedAt: at('2026-12-26T10:00:00').toISOString() });
  const d3 = at('2026-12-26T10:01:00');
  assert.equal(A.decide({ cfg: soon, today: today(), now: new Date(d3.getTime() + 15_000), due: d3, kind: 'lich', lastRung: null }).ring, 'co');
});

test('messageFor: xoay theo ngày, rỗng thì 8 câu có sẵn, không trách móc', () => {
  const due = at('2026-12-26T20:00:00');
  const c = cfgOn({ lines: ['A', 'B', 'C'] });
  const seen = new Set();
  for (let i = 0; i < 6; i++) seen.add(A.messageFor(c, new Date(due.getTime() + i * 86_400_000)));
  assert.deepEqual([...seen].sort(), ['A', 'B', 'C']);
  assert.equal(A.messageFor(c, due), A.messageFor(c, new Date(due.getTime() + 3 * 3600_000)), 'cùng ngày cùng câu');
  const def = new Set();
  for (let i = 0; i < 8; i++) def.add(A.messageFor(cfgOn(), new Date(due.getTime() + i * 86_400_000)));
  assert.equal(def.size, 8);
  assert.ok(def.has('Vài phút thôi cũng được, mình ôn nhé?'));
  for (const m of def) assert.ok(!/mất chuỗi|điểm thưởng|lười|bỏ lỡ|trễ|phạt/i.test(m), m);
});

test('nhật ký: giữ 200 dòng, lastRung là lần hẹn mới nhất đã xử lý bởi lịch', () => {
  const d = tmp();
  try {
    assert.deepEqual(A.readLog(d, 7), []);
    assert.equal(A.lastRung(d), null);
    for (let i = 0; i < 205; i++) A.appendLog(d, { at: `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}.000Z`, due: new Date(2026, 0, 1 + (i % 28), 20).toISOString(), kind: 'lich', result: 'hoc', detail: String(i) });
    const lines = fs.readFileSync(path.join(d, A.LOG_FILE), 'utf8').trim().split('\n');
    assert.equal(lines.length, 200);
    assert.equal(JSON.parse(lines[0]).detail, '5');
    assert.equal(A.readLog(d, 7).length, 7);
    assert.equal(A.readLog(d, 7)[0].detail, '204', 'mới nhất đứng đầu');
    A.appendLog(d, { at: '2026-02-01T00:00:00.000Z', due: '2026-02-01T13:00:00.000Z', kind: 'thu', result: 'hoc' });
    A.appendLog(d, { at: '2026-02-01T00:00:00.000Z', due: '2026-01-03T13:00:00.000Z', kind: 'lich', result: 'thoi' });
    assert.equal(A.lastRung(d), new Date(2026, 0, 28, 20).toISOString(), 'bỏ dòng thử, lấy lần hẹn lớn nhất');
    fs.appendFileSync(path.join(d, A.LOG_FILE), 'rác không phải json\n');
    assert.ok(A.readLog(d, 3).length >= 1);
  } finally { rm(d); }
});

test('machineId, gainOf', () => {
  assert.match(A.machineId(), /^[0-9a-f]{12}$/);
  assert.equal(A.machineId(), A.machineId());
  assert.ok(!A.machineId().includes(os.hostname()));
  assert.ok(Math.abs(A.gainOf(100) - 1) < 1e-9);
  assert.ok(A.gainOf(100) > A.gainOf(55) && A.gainOf(55) > A.gainOf(10));
  assert.ok(Math.abs(A.gainOf(55) - 10 ** (-45 * 0.36 / 20)) < 1e-12);
});

// ---------- API máy chủ ----------
let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : 'cần node:sqlite (Node ≥ 22.13)';
const { createServer } = sqliteOk ? await import('../server.mjs') : {};

const freePort = () => new Promise((r) => { const p = net.createServer(); p.listen(0, '127.0.0.1', () => { const n = p.address().port; p.close(() => r(n)); }); });
async function boot(alarm) {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>t</title>');
  const port = await freePort();
  const app = await createServer({ dataDir: dir, root: dir, port, log() {}, alarm, engine: { status: () => ({ state: 'stopped' }), start() {}, probe() {}, ready: () => false, busy: async () => false, stop: async () => {} } });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${port}`;
  const cookie = (await fetch(`${origin}/`)).headers.getSetCookie?.().map((c) => c.split(';')[0]).join('; ') || '';
  const call = (p, { method = 'GET', body, nhip = true } = {}) => fetch(origin + p, { method, headers: { Cookie: cookie, ...(nhip ? { 'X-Nhip': '1' } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { dir, app, call, close: async () => { await app.close(); rm(dir); } };
}
function fakeAlarm(over = {}) {
  const calls = [];
  const a = {
    calls,
    schedulable: () => ({ ok: true }),
    setTask: async (p) => { calls.push(['setTask', p.cfg.times.join(',')]); return { ok: true, name: 'Nhip TOEIC bao thuc 12345678', fingerprint: 'fp', nextRunAt: '2026-12-26T13:00:00.000Z', error: null }; },
    readTask: async () => ({ exists: true, enabled: true, nextRunAt: null, fingerprint: 'fp', target: '' }),
    removeTask: async (p) => { calls.push(['removeTask', p.name]); return { ok: true }; },
    runTask: async (p) => { calls.push(['runTask', p.name]); return { ok: true }; },
    reconcile: async () => { calls.push(['reconcile']); return { name: '', root: '', fingerprint: '', state: 'none', error: null, nextRunAt: null }; },
    spawnTest: (p) => { calls.push(['spawnTest']); return { pid: 1 }; },
    ...over,
  };
  return a;
}

test('API: không có alarm thì supported false, không đặt được; ghi cần X-Nhip', { skip }, async () => {
  const s = await boot(null);
  try {
    const g = await (await s.call('/api/alarm')).json();
    assert.equal(g.ok, true);
    assert.equal(g.supported, false);
    assert.ok(g.reason.length > 5);
    assert.equal(g.config.on, false);
    assert.equal(g.next, null);
    assert.deepEqual(g.recent, []);
    assert.equal((await s.call('/api/alarm', { method: 'POST', body: { on: true }, nhip: false })).status, 403);
    const p = await (await s.call('/api/alarm', { method: 'POST', body: { on: true, volume: 80 } })).json();
    assert.equal(p.config.on, false, 'không đặt được lịch thì không bật');
    assert.equal(p.config.volume, 80);
    assert.equal((await s.call('/api/alarm/test', { method: 'POST', body: {} })).status, 409);
  } finally { await s.close(); }
});

test('API: bật đặt lịch, đổi giờ đặt lại, đổi âm lượng thì không; Windows từ chối thì on về false', { skip }, async () => {
  const al = fakeAlarm();
  const s = await boot(al);
  try {
    const g = await (await s.call('/api/alarm')).json();
    assert.equal(g.supported, true);
    al.calls.length = 0;
    const on = await (await s.call('/api/alarm', { method: 'POST', body: { on: true } })).json();
    assert.equal(on.config.on, true);
    assert.equal(on.config.task.state, 'ok');
    assert.match(on.config.machine, /^[0-9a-f]{12}$/);
    assert.ok(on.next, 'có lần reo tới');
    assert.deepEqual(al.calls.filter((c) => c[0] === 'setTask').length, 1);
    await s.call('/api/alarm', { method: 'POST', body: { volume: 70 } });
    assert.equal(al.calls.filter((c) => c[0] === 'setTask').length, 1, 'đổi âm lượng không đặt lại lịch');
    await s.call('/api/alarm', { method: 'POST', body: { times: ['21:15'] } });
    assert.deepEqual(al.calls.filter((c) => c[0] === 'setTask').map((c) => c[1]), ['20:00', '21:15']);
    const off = await (await s.call('/api/alarm', { method: 'POST', body: { on: false } })).json();
    assert.equal(off.config.on, false);
    assert.equal(off.next, null);
    assert.ok(al.calls.some((c) => c[0] === 'removeTask'));
    // Windows từ chối
    al.setTask = async () => ({ ok: false, name: '', fingerprint: '', nextRunAt: null, error: 'Access denied' });
    const bad = await (await s.call('/api/alarm', { method: 'POST', body: { on: true } })).json();
    assert.equal(bad.config.on, false);
    assert.equal(bad.config.task.state, 'error');
    assert.match(bad.config.task.error, /Access denied/);
    assert.equal(bad.next, null);
    // setTask ném lỗi
    al.setTask = async () => { throw new Error('PowerShell hỏng'); };
    const thrown = await (await s.call('/api/alarm', { method: 'POST', body: { on: true } })).json();
    assert.equal(thrown.config.on, false);
    assert.equal(thrown.config.task.state, 'error');
    // rác
    assert.equal((await s.call('/api/alarm', { method: 'POST', body: [1] })).status, 400);
  } finally { await s.close(); }
});

test('Dịch vụ: lần hẹn đã qua mà nhật ký trống thì báo missed (không đoán là máy tắt)', { skip }, async () => {
  const d = tmp();
  let t = at('2026-12-26T21:00:00').getTime();
  try {
    const svc = A.createAlarmService({ alarm: fakeAlarm(), dataDir: d, root: d, now: () => t });
    A.writeConfig(d, { on: true, times: ['20:00'], changedAt: at('2026-12-20T00:00:00').toISOString(), task: { state: 'ok', name: 'X' } });
    assert.equal((await svc.get()).missed, at('2026-12-26T20:00:00').toISOString());
    A.appendLog(d, { at: at('2026-12-26T20:00:05').toISOString(), due: at('2026-12-26T20:00:00').toISOString(), kind: 'lich', result: 'thoi' });
    assert.equal((await svc.get()).missed, null);
    t = at('2026-12-26T20:03:00').getTime();
    assert.equal((await svc.get()).missed, null, 'mới qua 3 phút: còn đang chờ lượt');
  } finally { rm(d); }
});

test('API: máy khác (dữ liệu chép sang) để tắt và hỏi; Bật trên máy này đặt lịch và đổi dấu máy', { skip }, async () => {
  const dir2 = tmp();
  fs.writeFileSync(path.join(dir2, A.CONFIG_NAME), JSON.stringify({ v: 1, on: true, machine: 'aaaaaaaaaaaa', task: { state: 'ok', name: 'X', root: 'C:\\Nhip' } }));
  const al2 = fakeAlarm();
  fs.writeFileSync(path.join(dir2, 'index.html'), '<!doctype html><title>t</title>');
  const port2 = await freePort();
  const app = await createServer({ dataDir: dir2, root: dir2, port: port2, log() {}, alarm: al2, engine: { status: () => ({ state: 'stopped' }), start() {}, probe() {}, ready: () => false, busy: async () => false, stop: async () => {} } });
  await new Promise((r) => app.server.listen(port2, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${port2}`;
  try {
    const cookie = (await fetch(`${origin}/`)).headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const call = (p, body) => fetch(origin + p, { method: body === undefined ? 'GET' : 'POST', headers: { Cookie: cookie, 'X-Nhip': '1', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }).then((r) => r.json());
    await new Promise((r) => setTimeout(r, 50));
    let g = await call('/api/alarm');
    assert.equal(g.config.task.state, 'other-machine');
    assert.equal(g.config.on, false);
    assert.equal(g.next, null);
    assert.equal(al2.calls.filter((c) => c[0] === 'reconcile').length, 0, 'máy khác: không đặt lịch');
    const adopt = await call('/api/alarm', { on: true, redo: true });
    assert.equal(adopt.config.on, true);
    assert.equal(adopt.config.task.state, 'ok');
    assert.equal(adopt.config.machine, A.machineId());
    assert.ok(adopt.next);
    // bản sao: lịch thuộc thư mục khác; "Chuyển về bản này" gỡ lịch cũ rồi đặt lại
    const f = path.join(dir2, A.CONFIG_NAME);
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), task: { state: 'copy', name: 'Nhip TOEIC bao thuc aaaaaaaa', root: 'D:\\Nhip-cu' } }));
    al2.calls.length = 0;
    const moved = await call('/api/alarm', { redo: true });
    assert.equal(moved.config.task.state, 'ok');
    assert.deepEqual(al2.calls.map((c) => c[0]), ['removeTask', 'setTask']);
    // bị tắt tay trong Windows: GET ?check=1 báo disabled, redo bật lại
    al2.readTask = async () => ({ exists: true, enabled: false, nextRunAt: null, fingerprint: 'fp', target: '' });
    g = await call('/api/alarm?check=1');
    assert.equal(g.config.task.state, 'disabled');
    assert.equal(g.next, null);
    const back = await call('/api/alarm', { redo: true });
    assert.equal(back.config.task.state, 'ok');
    al2.readTask = async () => ({ exists: false, enabled: false });
    g = await call('/api/alarm?check=1');
    assert.equal(g.config.task.state, 'error');
    assert.equal(g.config.on, true, 'lịch mất thì báo lỗi, không tự đổi ý người học');
  } finally { await app.close(); rm(dir2); }
});

test('API: reo thử (lịch có sẵn → putTest + runTask; chưa có → chạy thẳng), bỏ qua hôm nay, tin hôm nay', { skip }, async () => {
  const al = fakeAlarm();
  const s = await boot(al);
  try {
    // chưa có lịch: chạy thẳng
    let r = await (await s.call('/api/alarm/test', { method: 'POST', body: {} })).json();
    assert.equal(r.ok, true);
    assert.equal(r.mode, 'thang');
    assert.ok(al.calls.some((c) => c[0] === 'spawnTest'));
    // chặn bấm dồn
    assert.equal((await s.call('/api/alarm/test', { method: 'POST', body: {} })).status, 429);
  } finally { await s.close(); }
  const al2 = fakeAlarm();
  const s2 = await boot(al2);
  try {
    await s2.call('/api/alarm', { method: 'POST', body: { on: true } });
    const r = await (await s2.call('/api/alarm/test', { method: 'POST', body: {} })).json();
    assert.equal(r.mode, 'lich');
    assert.ok(al2.calls.some((c) => c[0] === 'runTask'));
    assert.ok(fs.existsSync(path.join(s2.dir, A.TEST_NAME)));
    // bỏ qua
    const day = new Date().toISOString().slice(0, 10);
    let k = await (await s2.call('/api/alarm/skip', { method: 'POST', body: { day } })).json();
    assert.equal(k.config.skipDay, day);
    k = await (await s2.call('/api/alarm/skip', { method: 'POST', body: { day: null } })).json();
    assert.equal(k.config.skipDay, null);
    assert.equal((await s2.call('/api/alarm/skip', { method: 'POST', body: { day: 'mai' } })).status, 400);
    assert.equal((await s2.call('/api/alarm/skip', { method: 'POST', body: { day: '1999-01-01' } })).status, 400);
    assert.equal((await s2.call('/api/alarm/skip', { method: 'POST', body: { day }, nhip: false })).status, 403);
    // tin hôm nay
    const t = await (await s2.call('/api/alarm/today', { method: 'POST', body: { day, done: true, busy: true, active: true, theme: 'dark', motion: 'off' } })).json();
    assert.equal(t.ok, true);
    const saved = A.readToday(s2.dir);
    assert.equal(saved.done, true);
    assert.ok(saved.busyUntil > Date.now());
    assert.equal(saved.theme, 'dark');
    assert.equal((await s2.call('/api/alarm/today', { method: 'POST', body: { day }, nhip: false })).status, 403);
    assert.equal((await s2.call('/api/alarm/today', { method: 'POST', body: 'x' })).status, 400);
  } finally { await s2.close(); }
});
