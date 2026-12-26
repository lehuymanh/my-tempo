/**
 * Lịch Windows của báo thức học (tools/lib/alarm-task.mjs) và đường gỡ lịch (tools/install.mjs, nhip-setup.ps1 -Viec GoBaoThuc).
 * Máy này không có Windows: mọi lời gọi PowerShell đi qua hàm giả `ps` mô phỏng Task Scheduler trong bộ nhớ (đọc lại đúng những gì
 * XML đã ghi), nên kiểm được cả vòng "đặt → đọc lại → so dấu vân tay". Cú pháp PowerShell và hành vi thật do bước Windows của
 * tools/setup-e2e.mjs, tools/install-e2e.mjs kiểm (chạy trên Windows của GitHub).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import {
  TASK_PREFIX, PS_SET, PS_READ, PS_REMOVE, PS_RUN, taskName, normRoot, taskXml, taskPlan, taskFingerprint, taskCommand,
  setTask, readTask, removeTask, runTask, reconcile, schedulable, makePs, parseResult, failText, daysFromMask, targetOf, cleanSlots, nextSlot,
} from '../lib/alarm-task.mjs';
import {
  ALARM_PREFIX, alarmPrefix, alarmTarget, alarmTasksFor, sweepAlarmProfiles, removeAlarmTasks, runUninstall, MARKER,
} from '../install.mjs';

const ROOT = 'C:\\Users\\Nguyễn & A\\Nhip \'thử\'';
const NODE = `${ROOT}\\runtime\\node.exe`;
const ALL = [0, 1, 2, 3, 4, 5, 6];
const cfg = (o = {}) => ({ on: true, times: ['20:00'], days: ALL, task: { name: '', root: '', fingerprint: '', state: 'none', error: null, nextRunAt: null }, ...o });
const NOW = new Date(2026, 11, 26, 10, 0, 0).getTime(); // thứ Bảy 26/12/2026 10:00 giờ máy
const unxml = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const DAY_BIT = { Sunday: 1, Monday: 2, Tuesday: 4, Wednesday: 8, Thursday: 16, Friday: 32, Saturday: 64 };

/** Task Scheduler giả: PS_SET ghi (đọc lại XML), PS_READ đọc, PS_REMOVE xoá, PS_RUN ghi lại tên. Mọi lời gọi được ghi vào `calls`. */
function fakeScheduler({ rejectSet = 0, dropNext = false, failRead = false, hang = false } = {}) {
  const tasks = new Map();
  const calls = [];
  const ps = async (script, env = {}) => {
    calls.push({ script, env });
    if (hang) return { status: -1, stdout: '', stderr: '', timedOut: true };
    const ok = (o) => ({ status: 0, stdout: `${JSON.stringify(o)}\n`, stderr: '' });
    if (script === PS_SET) {
      if (rejectSet) return ok({ ok: false, hresult: rejectSet });
      const x = env.NHIP_TASK_XML;
      assert.ok(x.includes('@@SID@@') || /<UserId>S-/.test(x), 'XML có SID hoặc chỗ thay SID');
      const times = [...x.matchAll(/<StartBoundary>[^T]+T(\d\d:\d\d):\d\d<\/StartBoundary>/g)].map((m) => m[1]);
      const days = [...x.matchAll(/<DaysOfWeek>(.*?)<\/DaysOfWeek>/g)].map((m) => [...m[1].matchAll(/<(\w+)\/>/g)].reduce((a, n) => a | DAY_BIT[n[1]], 0));
      tasks.set(env.NHIP_TASK_NAME, {
        enabled: true, cmd: unxml(/<Command>(.*?)<\/Command>/.exec(x)[1]), args: unxml(/<Arguments>(.*?)<\/Arguments>/.exec(x)[1]), times, days,
        next: dropNext ? null : '2026-12-26T20:00:00.0000000+07:00',
      });
      return ok({ ok: true, hresult: 0 });
    }
    if (script === PS_READ) {
      if (failRead) return { status: 1, stdout: '', stderr: 'boom' };
      const t = tasks.get(env.NHIP_TASK_NAME);
      if (!t) return ok({ exists: false });
      return ok({ exists: true, enabled: t.enabled, state: 3, nextRunAt: t.next, cmd: t.cmd, args: t.args, times: t.times, days: t.days });
    }
    if (script === PS_REMOVE) { const had = tasks.delete(env.NHIP_TASK_NAME); return ok({ ok: true, removed: had }); }
    if (script === PS_RUN) { calls.run = (calls.run || []).concat(env.NHIP_TASK_NAME); return ok({ ok: true }); }
    throw new Error('script lạ');
  };
  return { ps, tasks, calls };
}

// ---------- tên lịch, XML ----------

test('taskName: tiền tố + 8 ký tự băm; không phân biệt hoa thường, dấu \\ cuối, dấu /; khác thư mục thì khác tên; biến môi trường đổi tiền tố', () => {
  const n = taskName(ROOT);
  assert.match(n, new RegExp(`^${TASK_PREFIX} [0-9a-f]{8}$`));
  assert.equal(taskName(ROOT.toUpperCase()), n);
  assert.equal(taskName(`${ROOT}\\`), n);
  assert.equal(taskName(ROOT.replace(/\\/g, '/')), n);
  assert.notEqual(taskName('C:\\Users\\B\\Nhip'), n);
  assert.equal(normRoot('C:\\Users\\Nguyễn\\Nhip\\', { platform: 'x' }), 'c:\\users\\nguyễn\\nhip');
  // chữ có dấu: dạng NFD và NFC là cùng một thư mục
  assert.equal(taskName('C:\\Users\\Nguy\u1ec5n\\Nhip'), taskName('C:\\Users\\Nguye\u0302\u0303n\\Nhip'));
  const old = process.env.NHIP_TIEN_TO_BAO_THUC;
  process.env.NHIP_TIEN_TO_BAO_THUC = 'Nhip TOEIC bao thuc thu';
  try { assert.match(taskName(ROOT), /^Nhip TOEIC bao thuc thu [0-9a-f]{8}$/); process.env.NHIP_TIEN_TO_BAO_THUC = 'a;b'; assert.match(taskName(ROOT), new RegExp(`^${TASK_PREFIX} `), 'tiền tố lạ bị bỏ'); }
  finally { if (old === undefined) delete process.env.NHIP_TIEN_TO_BAO_THUC; else process.env.NHIP_TIEN_TO_BAO_THUC = old; }
});

test('taskXml: SID, InteractiveToken, LeastPrivilege, hai cờ pin tắt, chạy bù, ưu tiên 5, giới hạn 2 giờ, kết thúc 2099; thoát ký tự trong đường dẫn', () => {
  const x = taskXml({ root: ROOT, node: NODE, cfg: cfg(), sid: 'S-1-5-21-111-222-333-1001', build: 22621, now: NOW });
  for (const s of ['<UserId>S-1-5-21-111-222-333-1001</UserId>', '<LogonType>InteractiveToken</LogonType>', '<RunLevel>LeastPrivilege</RunLevel>',
    '<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>', '<StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>', '<StartWhenAvailable>true</StartWhenAvailable>',
    '<WakeToRun>false</WakeToRun>', '<Priority>5</Priority>', '<ExecutionTimeLimit>PT2H</ExecutionTimeLimit>', '<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>',
    '<EndBoundary>2099-12-31T23:59:00</EndBoundary>', '<WeeksInterval>1</WeeksInterval>']) assert.ok(x.includes(s), s);
  assert.ok(!/[<>]\s*[^<>]*(Nguyễn & A)/.test(x), 'dấu & không còn nguyên chữ');
  assert.ok(x.includes('Nguyễn &amp; A') && x.includes('Nhip &apos;thử&apos;'), 'đường dẫn có dấu, dấu cách, &, nháy đơn được thoát đúng');
  assert.ok(!x.includes('"C:'), 'dấu nháy kép trong tham số được thoát (&quot;)');
  assert.match(x, /<Command>[^<]*\\System32\\conhost\.exe<\/Command>/);
  assert.match(x, /<Arguments>--headless &quot;[^<]*runtime\\node\.exe&quot; &quot;[^<]*\\tools\\alarm\.mjs&quot;<\/Arguments>/);
  assert.ok(x.startsWith('<?xml version="1.0" encoding="UTF-16"?>'));
});

test('taskXml: Windows thấp hơn 17763 gọi thẳng node; mỗi giờ một CalendarTrigger, mốc bắt đầu luôn trong tương lai, đúng ngày', () => {
  const low = taskXml({ root: ROOT, node: NODE, cfg: cfg(), sid: 'S-1-5-21-1', build: 17134, now: NOW });
  assert.ok(low.includes(`<Command>${NODE.replace(/&/g, '&amp;').replace(/'/g, '&apos;')}</Command>`) && !low.includes('conhost'));
  assert.equal(taskCommand({ root: ROOT, node: NODE, build: 17763 }).args.startsWith('--headless'), true);
  assert.equal(taskCommand({ root: ROOT, node: NODE, build: 17762 }).cmd, NODE);
  const x = taskXml({ root: ROOT, node: NODE, cfg: cfg({ times: ['20:00', '07:30', '20:00', '25:00', 'x'], days: [1, 3, 3, 9] }), sid: 'S-1-5-21-1', build: 22621, now: NOW });
  const starts = [...x.matchAll(/<StartBoundary>([^<]+)<\/StartBoundary>/g)].map((m) => m[1]);
  assert.equal(starts.length, 2, 'giờ trùng và giờ sai bị bỏ');
  for (const s of starts) {
    const d = new Date(s.replace('T', ' ').replace(/-/g, '/'));
    assert.ok(d.getTime() > NOW, `${s} sau lúc đặt`);
    assert.ok([1, 3].includes(d.getDay()), `${s} rơi vào thứ Hai hoặc thứ Tư`);
  }
  assert.ok(x.includes('<DaysOfWeek><Monday/><Wednesday/></DaysOfWeek>'));
  // 10:00 thứ Bảy, hẹn 20:00 mọi ngày: tối nay; hẹn 09:00: sáng mai
  assert.equal(nextSlot('20:00', ALL, NOW).getDate(), 26);
  assert.equal(nextSlot('09:00', ALL, NOW).getDate(), 27);
  assert.equal(nextSlot('20:00', [], NOW), null);
  assert.deepEqual(cleanSlots({ times: ['7:30', '07:30'], days: ['2', 2, -1] }), { times: ['07:30'], days: [2] });
  assert.throws(() => taskXml({ root: ROOT, node: NODE, cfg: cfg({ days: [] }), sid: 'S-1', build: 22621, now: NOW }), /thiếu giờ hoặc ngày/);
});

// ---------- đặt, đọc lại ----------

test('setTask: đặt rồi ĐỌC LẠI; ok khi thấy lịch bật và lần chạy tới; dấu vân tay đọc lại bằng dấu tính trước; dữ liệu đi qua biến môi trường', async () => {
  const f = fakeScheduler();
  const r = await setTask({ root: ROOT, node: NODE, cfg: cfg(), ps: f.ps, now: NOW, build: 22621 });
  assert.equal(r.ok, true);
  assert.equal(r.error, null);
  assert.equal(r.name, taskName(ROOT));
  assert.equal(r.nextRunAt, new Date('2026-12-26T20:00:00.0000000+07:00').toISOString());
  assert.equal(r.fingerprint, taskPlan({ root: ROOT, node: NODE, cfg: cfg(), build: 22621, now: NOW }).fingerprint, 'đọc lại ra đúng cái đã đặt');
  assert.deepEqual(f.calls.map((c) => c.script), [PS_SET, PS_READ], 'đặt rồi đọc lại');
  assert.equal(f.calls[0].env.NHIP_TASK_NAME, r.name);
  assert.ok(f.calls[0].env.NHIP_TASK_XML.includes('Nguyễn &amp; A'));
  // dữ liệu không bị ghép vào mã lệnh
  for (const c of f.calls) assert.ok(!c.script.includes('Nguyễn') && !c.script.includes(r.name));
  // giờ khác → dấu vân tay khác
  const r2 = await setTask({ root: ROOT, node: NODE, cfg: cfg({ times: ['21:00'] }), ps: f.ps, now: NOW, build: 22621 });
  assert.notEqual(r2.fingerprint, r.fingerprint);
});

test('setTask: Windows từ chối, đọc lại không thấy lần chạy tới, trả lời quá hạn, cấu hình không có giờ: ok false, không bao giờ báo đã đặt', async () => {
  const bad = await setTask({ root: ROOT, node: NODE, cfg: cfg(), ps: fakeScheduler({ rejectSet: -2147024891 }).ps, now: NOW, build: 22621 });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /từ chối quyền/);
  assert.ok(!/đã đặt/i.test(bad.error));
  const other = await setTask({ root: ROOT, node: NODE, cfg: cfg(), ps: fakeScheduler({ rejectSet: -2147216609 }).ps, now: NOW, build: 22621 });
  assert.match(other.error, /mã 0x8004131F/i);
  const nonext = await setTask({ root: ROOT, node: NODE, cfg: cfg(), ps: fakeScheduler({ dropNext: true }).ps, now: NOW, build: 22621 });
  assert.equal(nonext.ok, false);
  assert.match(nonext.error, /chưa coi là đã đặt/);
  const slow = await setTask({ root: ROOT, node: NODE, cfg: cfg(), ps: fakeScheduler({ hang: true }).ps, now: NOW, build: 22621 });
  assert.equal(slow.ok, false);
  assert.match(slow.error, /chậm/);
  const empty = await setTask({ root: ROOT, node: NODE, cfg: cfg({ times: [] }), ps: fakeScheduler().ps, now: NOW, build: 22621 });
  assert.equal(empty.ok, false);
  assert.match(empty.error, /thiếu giờ hoặc ngày/);
});

test('readTask: không đọc chữ hiển thị; số bit ngày → ngày; ISO → ISO UTC; lịch không có thì exists false; Windows không trả lời thì có error', async () => {
  const f = fakeScheduler();
  assert.deepEqual(await readTask({ root: ROOT, ps: f.ps }), { exists: false, enabled: false, nextRunAt: null, fingerprint: '', target: '' });
  await setTask({ root: ROOT, node: NODE, cfg: cfg({ days: [1, 6] }), ps: f.ps, now: NOW, build: 22621 });
  const r = await readTask({ root: ROOT, ps: f.ps });
  assert.equal(r.exists, true);
  assert.equal(r.enabled, true);
  assert.deepEqual(r.days, [1, 6]);
  assert.deepEqual(r.times, ['20:00']);
  assert.equal(r.target, ROOT, 'thư mục đích đọc từ tham số của hành động, kể cả khi có &, nháy đơn, chữ có dấu');
  assert.deepEqual(daysFromMask(127), ALL);
  assert.deepEqual(daysFromMask(2 | 64), [1, 6]);
  assert.equal(targetOf(`"C:\\a b\\runtime\\node.exe" "C:\\a b\\tools\\alarm.mjs"`), 'C:\\a b');
  assert.equal(targetOf('--x "C:\\a\\tools\\other.mjs"'), '');
  const down = await readTask({ root: ROOT, ps: fakeScheduler({ failRead: true }).ps });
  assert.equal(down.exists, false);
  assert.ok(down.error);
  assert.equal(parseResult({ status: 0, stdout: 'rác\n{"a":1}\n' }).a, 1);
  assert.equal(parseResult({ status: 1, stdout: '{"a":1}' }), null);
  assert.equal(parseResult({ status: 0, stdout: '{hỏng' }), null);
  assert.match(failText(-2147024891), /từ chối quyền/);
});

test('removeTask: chỉ xoá lịch đúng tên VÀ trỏ vào đúng thư mục; runTask chỉ chạy lịch theo tên', async () => {
  const f = fakeScheduler();
  await setTask({ root: ROOT, node: NODE, cfg: cfg(), ps: f.ps, now: NOW, build: 22621 });
  const name = taskName(ROOT);
  // cùng tên nhưng thư mục khác (không thể xảy ra với tên băm, nhưng luật vẫn phải giữ)
  const other = await removeTask({ name, root: 'C:\\Nhip khác', ps: f.ps });
  assert.deepEqual([other.ok, other.removed, other.skipped], [true, false, 'khong-phai-cua-thu-muc-nay']);
  assert.ok(f.tasks.has(name), 'lịch của thư mục khác vẫn còn');
  const ok = await removeTask({ name, root: ROOT.toUpperCase() + '\\', ps: f.ps });
  assert.deepEqual([ok.ok, ok.removed], [true, true]);
  assert.ok(!f.tasks.has(name));
  assert.deepEqual(await removeTask({ name, root: ROOT, ps: f.ps }), { ok: true, removed: false }, 'không có lịch cũng là xong');
  assert.deepEqual(await removeTask({ name: '', root: ROOT, ps: f.ps }), { ok: true, removed: false });
  assert.deepEqual(await runTask({ name, ps: f.ps }), { ok: true });
  assert.deepEqual(f.calls.run, [name]);
  assert.equal((await removeTask({ name, root: ROOT, ps: fakeScheduler({ failRead: true }).ps })).ok, false);
});

// ---------- đối chiếu lúc khởi động ----------

const rec = (f, over = {}) => reconcile({ root: ROOT, dataDir: `${ROOT}\\du-lieu`, node: NODE, cfg: cfg(), ps: f.ps, now: NOW, platform: 'win32', exists: () => false, machine: 'm1', build: 22621, ...over });

test('reconcile: thiếu lịch thì đặt; đủ và đúng thì giữ (không đặt lại); lịch khác bản hiện tại (đổi giờ, đổi node) thì đặt lại', async () => {
  const f = fakeScheduler();
  const a = await rec(f);
  assert.equal(a.state, 'ok');
  assert.equal(a.name, taskName(ROOT));
  assert.equal(a.root, ROOT);
  assert.ok(a.nextRunAt && a.fingerprint);
  const n1 = f.calls.filter((c) => c.script === PS_SET).length;
  const b = await rec(f, { cfg: cfg({ task: a }) });
  assert.equal(b.state, 'ok');
  assert.equal(f.calls.filter((c) => c.script === PS_SET).length, n1, 'lịch đúng thì không đặt lại');
  const c = await rec(f, { cfg: cfg({ times: ['21:15'], task: b }) });
  assert.equal(c.state, 'ok');
  assert.equal(f.calls.filter((c2) => c2.script === PS_SET).length, n1 + 1, 'đổi giờ thì đặt lại');
  assert.deepEqual(f.tasks.get(a.name).times, ['21:15']);
  const d = await rec(f, { cfg: cfg({ times: ['21:15'], task: c }), node: 'D:\\node\\node.exe' });
  assert.equal(f.calls.filter((c2) => c2.script === PS_SET).length, n1 + 2, 'node chuyển chỗ thì đặt lại');
  assert.equal(d.state, 'ok');
});

test('reconcile: lịch bị tắt bằng tay trong Windows thì không tự bật, chỉ báo state disabled', async () => {
  const f = fakeScheduler();
  const a = await rec(f);
  f.tasks.get(a.name).enabled = false;
  const sets = f.calls.filter((c) => c.script === PS_SET).length;
  const b = await rec(f, { cfg: cfg({ task: a }) });
  assert.equal(b.state, 'disabled');
  assert.equal(f.calls.filter((c) => c.script === PS_SET).length, sets);
  assert.equal(f.tasks.get(a.name).enabled, false);
});

test('reconcile: dời thư mục (thư mục cũ đã mất) xoá lịch cũ theo task.name đã lưu RỒI mới đặt lịch mới', async () => {
  const f = fakeScheduler();
  const OLD = 'D:\\Nhip cũ';
  const oldTask = await setTask({ root: OLD, node: `${OLD}\\runtime\\node.exe`, cfg: cfg(), ps: f.ps, now: NOW, build: 22621 });
  assert.ok(f.tasks.has(oldTask.name));
  f.calls.length = 0;
  const r = await rec(f, { cfg: cfg({ task: { name: oldTask.name, root: OLD, fingerprint: oldTask.fingerprint, state: 'ok', error: null, nextRunAt: oldTask.nextRunAt } }) });
  assert.equal(r.state, 'ok');
  assert.equal(r.root, ROOT);
  assert.ok(!f.tasks.has(oldTask.name), 'lịch cũ đã xoá');
  assert.ok(f.tasks.has(taskName(ROOT)), 'lịch mới đã đặt');
  const order = f.calls.map((c) => (c.script === PS_REMOVE ? `xoa:${c.env.NHIP_TASK_NAME}` : c.script === PS_SET ? `dat:${c.env.NHIP_TASK_NAME}` : ''));
  assert.ok(order.indexOf(`xoa:${oldTask.name}`) >= 0 && order.indexOf(`xoa:${oldTask.name}`) < order.indexOf(`dat:${taskName(ROOT)}`), 'xoá cũ trước đặt mới');
});

test('reconcile: thư mục cũ còn nguyên là bản sao (state copy), không đặt, không xoá lịch của bản gốc', async () => {
  const f = fakeScheduler();
  const OLD = 'D:\\Nhip gốc';
  const oldTask = await setTask({ root: OLD, node: `${OLD}\\runtime\\node.exe`, cfg: cfg(), ps: f.ps, now: NOW, build: 22621 });
  f.calls.length = 0;
  const saved = { name: oldTask.name, root: OLD, fingerprint: oldTask.fingerprint, state: 'ok', error: null, nextRunAt: oldTask.nextRunAt };
  const r = await rec(f, { cfg: cfg({ task: saved }), exists: (p) => p.startsWith('D:\\Nhip gốc') });
  assert.equal(r.state, 'copy');
  assert.equal(r.name, oldTask.name, 'giữ thông tin lịch của bản gốc');
  assert.equal(f.calls.length, 0, 'không hỏi, không đặt, không xoá');
  assert.ok(f.tasks.has(oldTask.name));
});

test('reconcile: khác máy hoặc tài khoản (dấu máy khác) thì không đụng gì, state other-machine; dấu máy giống thì làm bình thường', async () => {
  const f = fakeScheduler();
  const r = await rec(f, { cfg: cfg({ machine: 'may-khac' }), machine: 'm1' });
  assert.equal(r.state, 'other-machine');
  assert.equal(f.calls.length, 0);
  assert.equal((await rec(f, { cfg: cfg({ machine: 'm1' }), machine: 'm1' })).state, 'ok');
  assert.equal((await rec(fakeScheduler(), { cfg: cfg({ machine: null }), machine: 'm1' })).state, 'ok', 'chưa có dấu máy thì không coi là máy khác');
});

test('reconcile: báo thức tắt thì gỡ lịch của thư mục này; không đặt lịch được (không phải Windows, có .git, --data riêng) thì giữ nguyên và không hỏi Windows', async () => {
  const f = fakeScheduler();
  const a = await rec(f);
  const off = await rec(f, { cfg: cfg({ on: false, task: a }) });
  assert.equal(off.state, 'none');
  assert.ok(!f.tasks.has(a.name));
  const keep = cfg({ task: { name: 'x', root: ROOT, fingerprint: 'f', state: 'ok', error: null, nextRunAt: null } });
  for (const over of [{ platform: 'linux' }, { exists: (p) => p.endsWith('.git') }, { dataDir: 'E:\\du-lieu-rieng' }]) {
    const g = fakeScheduler();
    const r = await rec(g, { cfg: keep, ...over });
    assert.equal(g.calls.length, 0);
    assert.equal(r.state, 'ok', 'giữ nguyên cfg.task');
    assert.equal(r.name, 'x');
  }
});

test('reconcile: Windows từ chối hoặc không trả lời thì state error kèm câu báo, không ném lỗi, không nói đã đặt', async () => {
  const a = await rec(fakeScheduler({ rejectSet: -2147024891 }));
  assert.equal(a.state, 'error');
  assert.match(a.error, /từ chối quyền/);
  const b = await rec(fakeScheduler({ failRead: true }));
  assert.equal(b.state, 'error');
  assert.ok(b.error);
  assert.equal((await rec(fakeScheduler(), { cfg: cfg({ times: [] }) })).state, 'error');
});

test('schedulable: chỉ Windows, không .git, không --data riêng', () => {
  const no = () => false;
  assert.deepEqual(schedulable({ root: ROOT, dataDir: `${ROOT}\\du-lieu`, platform: 'win32', exists: no }), { ok: true, reason: '' });
  assert.deepEqual(schedulable({ root: ROOT, dataDir: `${ROOT.toUpperCase()}\\DU-LIEU\\`, platform: 'win32', exists: no }), { ok: true, reason: '' }, 'hoa thường, dấu \\ cuối không phải khác biệt');
  for (const [o, re] of [[{ platform: 'darwin' }, /chỉ dùng được trên Windows/], [{ platform: 'linux' }, /Windows/], [{ exists: (p) => /\.git$/.test(p) }, /\.git/], [{ dataDir: 'E:\\x' }, /--data/]]) {
    const r = schedulable({ root: ROOT, dataDir: `${ROOT}\\du-lieu`, platform: 'win32', exists: no, ...o });
    assert.equal(r.ok, false);
    assert.match(r.reason, re);
  }
});

test('makePs: gom stdout, hạn 20 giây quá thì tắt tiến trình và báo timedOut; không chạy được thì status -1', async () => {
  const child = () => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => { c.killed = true; }; return c; };
  let c1;
  const p1 = makePs({ start: () => { c1 = child(); return c1; }, timeoutMs: 1000 })('x', { A: '1' });
  c1.stdout.emit('data', '{"ok":true}\n');
  c1.emit('close', 0);
  assert.deepEqual(await p1, { stdout: '{"ok":true}\n', stderr: '', status: 0 });
  let c2;
  const r2 = await makePs({ start: () => { c2 = child(); return c2; }, timeoutMs: 20 })('x');
  assert.equal(r2.timedOut, true);
  assert.equal(c2.killed, true);
  assert.equal((await makePs({ start: () => { throw new Error('không có powershell'); } })('x')).status, -1);
});

test('PowerShell của lịch: dữ liệu qua biến môi trường, không đọc chữ hiển thị, không cú pháp quá mới cho 5.1', () => {
  for (const [ten, s] of Object.entries({ PS_SET, PS_READ, PS_REMOVE, PS_RUN })) {
    assert.ok(!/[^\x09\x0a\x0d\x20-\x7e]/.test(s), `${ten}: chỉ ASCII`);
    assert.ok(s.includes('$env:NHIP_TASK_NAME'), `${ten}: tên lịch qua biến môi trường`);
    assert.ok(!/\?\.|\?\?|&&|\|\||\bPSVersion/.test(s.replace(/'[^']*'/g, '')), `${ten}: không dùng cú pháp của PowerShell 7`);
    assert.ok(!/\.Message|Out-String|LastTaskResult|\.Description/.test(s), `${ten}: không đọc chữ hiển thị`);
  }
  assert.ok(PS_SET.includes('Register-ScheduledTask') && PS_SET.includes('-Xml') && PS_SET.includes('-Force'));
  assert.ok(PS_SET.includes("Replace('@@SID@@'"));
  assert.ok(PS_REMOVE.includes('Unregister-ScheduledTask') && PS_RUN.includes('Start-ScheduledTask'));
  assert.ok(PS_READ.includes("ToString('o')") && PS_READ.includes('DaysOfWeek') && PS_READ.includes('[int]$t.State'));
  assert.ok(taskFingerprint({ cmd: 'a', args: 'b', times: ['20:00'], days: [1] }) === taskFingerprint({ cmd: 'a', args: 'b', times: ['20:00', '20:00'], days: [1, 1] }));
});

// ---------- đường gỡ: install.mjs ----------

test('install.mjs: alarmTarget và alarmTasksFor chỉ chọn lịch trỏ vào đúng thư mục cài (hoa thường, dấu \\ cuối, dạng 8.3, đường dẫn có &, nháy đơn)', () => {
  assert.equal(ALARM_PREFIX, TASK_PREFIX, 'cùng tiền tố với alarm-task.mjs');
  assert.equal(alarmPrefix({ NHIP_TIEN_TO_BAO_THUC: 'Nhip TOEIC bao thuc thu' }), 'Nhip TOEIC bao thuc thu');
  assert.equal(alarmPrefix({ NHIP_TIEN_TO_BAO_THUC: 'x;y' }), ALARM_PREFIX);
  const mk = (root) => ({ name: taskName(root), path: '\\', args: taskCommand({ root, node: `${root}\\runtime\\node.exe`, build: 22621 }).args });
  const mine = mk(ROOT);
  const other = mk('C:\\Users\\B\\Nhip');
  assert.equal(alarmTarget(mine.args), ROOT);
  assert.deepEqual(alarmTasksFor([mine, other], ROOT).map((t) => t.name), [mine.name]);
  assert.deepEqual(alarmTasksFor([mine, other], `${ROOT.toUpperCase()}\\`).map((t) => t.name), [mine.name]);
  assert.deepEqual(alarmTasksFor([mine, other], 'C:\\Users\\B\\Nhip').map((t) => t.name), [other.name]);
  // lịch ghi dạng 8.3, thư mục cài đưa dạng dài (kèm dạng 8.3 của nó)
  const s83 = { name: 'x', path: '\\', args: '"C:\\Users\\NGUYEN~1\\NHIP~1\\runtime\\node.exe" "C:\\Users\\NGUYEN~1\\NHIP~1\\tools\\alarm.mjs"' };
  assert.deepEqual(alarmTasksFor([s83], ROOT, { short: 'C:\\Users\\NGUYEN~1\\NHIP~1' }).length, 1);
  assert.deepEqual(alarmTasksFor([s83], ROOT).length, 0, 'không có dạng 8.3 thì không đoán');
  // hành động không phải của Nhịp, danh sách rác
  assert.deepEqual(alarmTasksFor([{ name: 'y', path: '\\', args: '"C:\\x\\khac.mjs"' }, null, {}], ROOT), []);
  assert.deepEqual(alarmTasksFor(null, ROOT), []);
});

const fakeRun = (list, { failRemove = false, failList = false } = {}) => {
  const calls = [];
  const run = (script, env) => {
    calls.push({ script, env });
    if (script.includes('Get-ScheduledTask')) return failList ? { status: 1, stdout: '', stderr: '' } : { status: 0, stdout: `${JSON.stringify(list)}\n`, stderr: '' };
    const names = JSON.parse(env.NHIP_TASKS);
    return failRemove ? { status: 0, stdout: JSON.stringify({ removed: 0, failed: names.length }), stderr: '' } : { status: 0, stdout: JSON.stringify({ removed: names.length, failed: 0 }), stderr: '' };
  };
  return { run, calls };
};

test('install.mjs removeAlarmTasks: gỡ đúng lịch của thư mục cài, dọn hồ sơ trình duyệt của báo thức; lịch của bản khác và thư mục tạm khác không đụng', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-lich-'));
  try {
    for (const d of ['nhip-bao-thuc-ab12cd34', 'nhip-bao-thuc-khong-dung', 'thu-muc-khac']) fs.mkdirSync(path.join(tmp, d));
    fs.writeFileSync(path.join(tmp, 'nhip-bao-thuc-ab12cd34', 'x'), '1');
    const mine = { name: taskName(ROOT), path: '\\', args: taskCommand({ root: ROOT, node: NODE, build: 22621 }).args };
    const other = { name: taskName('C:\\Khac'), path: '\\', args: taskCommand({ root: 'C:\\Khac', node: 'C:\\Khac\\n.exe', build: 22621 }).args };
    const f = fakeRun([mine, other]);
    const logs = [];
    const r = removeAlarmTasks(ROOT, { win: true, run: f.run, short: () => '', tmp, env: {}, log: (m) => logs.push(m) });
    assert.deepEqual(r.removed, [mine.name]);
    assert.equal(r.error, '');
    assert.deepEqual(JSON.parse(f.calls[1].env.NHIP_TASKS), [{ name: mine.name, path: '\\' }], 'chỉ lịch của thư mục này, tên và đường dẫn qua biến môi trường');
    assert.ok(!f.calls[0].script.includes('Nguyễn'), 'không ghép dữ liệu vào mã lệnh');
    assert.equal(f.calls[0].env.NHIP_PREFIX, ALARM_PREFIX);
    assert.deepEqual(fs.readdirSync(tmp).sort(), ['nhip-bao-thuc-khong-dung', 'thu-muc-khac'], 'chỉ hồ sơ đúng dạng nhip-bao-thuc-<8 ký tự> bị xoá');
    assert.ok(logs.some((m) => /Đã gỡ 1 lịch báo thức/.test(m)));
    // không có lịch của thư mục này: không gọi lệnh gỡ, không dọn hồ sơ
    fs.mkdirSync(path.join(tmp, 'nhip-bao-thuc-ef56ab78'));
    const g = fakeRun([other]);
    assert.deepEqual(removeAlarmTasks(ROOT, { win: true, run: g.run, short: () => '', tmp, env: {}, log: () => {} }).removed, []);
    assert.equal(g.calls.length, 1);
    assert.ok(fs.existsSync(path.join(tmp, 'nhip-bao-thuc-ef56ab78')));
    // hệ khác Windows: không làm gì
    const h = fakeRun([mine]);
    assert.deepEqual(removeAlarmTasks(ROOT, { win: false, run: h.run, tmp, log: () => {} }).removed, []);
    assert.equal(h.calls.length, 0);
    assert.equal(sweepAlarmProfiles(path.join(tmp, 'khong-co')), 0);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('install.mjs removeAlarmTasks: hỏng thì ghi một dòng, không ném lỗi; gỡ không hết thì báo lại cách xoá tay', () => {
  const mine = { name: taskName(ROOT), path: '\\', args: taskCommand({ root: ROOT, node: NODE, build: 22621 }).args };
  const logs = [];
  const a = removeAlarmTasks(ROOT, { win: true, run: fakeRun([], { failList: true }).run, short: () => '', tmp: os.tmpdir(), env: {}, log: (m) => logs.push(m) });
  assert.ok(a.error);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /việc gỡ vẫn tiếp tục/);
  const logs2 = [];
  const b = removeAlarmTasks(ROOT, { win: true, run: fakeRun([mine], { failRemove: true }).run, short: () => '', tmp: os.tmpdir(), env: {}, log: (m) => logs2.push(m) });
  assert.deepEqual(b.removed, []);
  assert.equal(b.failed, 1);
  assert.ok(logs2.some((m) => m.includes('Nhip TOEIC bao thuc')), 'chỉ cách xoá tay');
  assert.doesNotThrow(() => removeAlarmTasks(ROOT, { win: true, run: () => { throw new Error('không có powershell'); }, short: () => '', tmp: os.tmpdir(), env: {}, log: () => {} }));
});

// ---------- thứ tự gỡ: tắt Nhịp → gỡ lịch → xoá tệp ----------

function fakeInstall() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-go-lich-'));
  fs.mkdirSync(path.join(dir, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(dir, MARKER), JSON.stringify({ app: 'nhip-toeic', version: '9.9.9' }));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html>');
  fs.writeFileSync(path.join(dir, 'tools', 'alarm.mjs'), '// báo thức');
  return dir;
}

test('runUninstall: lịch báo thức gỡ SAU khi đã tắt Nhịp, TRƯỚC khi xoá tệp (tệp báo thức còn nguyên lúc gỡ lịch)', async () => {
  const dir = fakeInstall();
  const log = console.log;
  const order = [];
  try {
    console.log = () => {};
    const code = await runUninstall({ yes: true }, dir, {
      stop: async () => { order.push('tat-nhip'); return 'da-tat'; },
      leftovers: () => { order.push('tat-con-sot'); return []; },
      removeAlarm: (t) => { order.push(`go-lich:${fs.existsSync(path.join(t, 'tools', 'alarm.mjs')) && fs.existsSync(path.join(t, 'index.html')) ? 'tep-con' : 'tep-mat'}`); return { removed: [] }; },
    });
    assert.equal(code, 0);
    assert.deepEqual(order, ['tat-nhip', 'tat-con-sot', 'go-lich:tep-con']);
    assert.ok(!fs.existsSync(path.join(dir, 'index.html')), 'rồi tệp mới bị xoá');
  } finally { console.log = log; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('runUninstall: không tắt được Nhịp thì chưa gỡ lịch; lỗi khi gỡ lịch không chặn việc gỡ', async () => {
  const dir = fakeInstall();
  const log = console.log;
  const lines = [];
  try {
    console.log = (m) => lines.push(String(m));
    let called = 0;
    const stuck = await runUninstall({ yes: true }, dir, { stop: async () => 'khong-tat-duoc', leftovers: () => [], removeAlarm: () => { called++; } });
    assert.equal(stuck, 1);
    assert.equal(called, 0, 'Nhịp còn chạy: không đụng tới lịch');
    assert.ok(fs.existsSync(path.join(dir, 'index.html')));
    const ok = await runUninstall({ yes: true }, dir, { stop: async () => 'khong-chay', leftovers: () => [], removeAlarm: () => { throw new Error('Windows từ chối'); } });
    assert.equal(ok, 0, 'lịch hỏng vẫn gỡ tiếp');
    assert.ok(lines.some((m) => /Chưa gỡ được lịch báo thức \(Windows từ chối\)/.test(m)));
    assert.ok(!fs.existsSync(path.join(dir, 'index.html')));
  } finally { console.log = log; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('runUninstall: thư mục cài không còn thì vẫn gỡ lịch còn trỏ vào nó; thư mục có mà không phải Nhịp thì không đụng lịch', async () => {
  const log = console.log;
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-go-lich-'));
  try {
    console.log = () => {};
    const gone = path.join(parent, 'da-mat');
    const seen = [];
    const code = await runUninstall({ yes: true }, gone, { stop: async () => { seen.push('tat'); return 'khong-chay'; }, leftovers: () => [], removeAlarm: (t) => { seen.push(`lich:${t}`); } });
    assert.equal(code, 0);
    assert.deepEqual(seen, [`lich:${gone}`], 'nhánh "không thấy Nhịp" gỡ lịch, không cần tắt gì');
    const lạ = path.join(parent, 'thu-muc-la');
    fs.mkdirSync(lạ);
    fs.writeFileSync(path.join(lạ, 'ghi-chu.txt'), 'không phải Nhịp');
    let n = 0;
    const code2 = await runUninstall({ yes: true }, lạ, { stop: async () => 'khong-chay', leftovers: () => [], removeAlarm: () => { n++; } });
    assert.equal(code2, 1);
    assert.equal(n, 0);
    assert.ok(fs.existsSync(path.join(lạ, 'ghi-chu.txt')));
  } finally { console.log = log; fs.rmSync(parent, { recursive: true, force: true }); }
});

test('--chi-tat (cũng chạy khi cập nhật) không gỡ lịch báo thức', () => {
  const src = fs.readFileSync(new URL('../install.mjs', import.meta.url), 'utf8');
  const stopOnly = src.match(/export async function stopOnly[\s\S]*?\n}\n/)[0];
  assert.ok(!/removeAlarm|alarm/i.test(stopOnly));
  assert.ok(/if \(a\['chi-tat'\]\) return stopOnly\(target\);/.test(src));
});
