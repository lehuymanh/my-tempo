// Mở Nhịp bằng cửa sổ ứng dụng riêng: chọn lệnh theo hệ điều hành, không mở cửa sổ thật (seam spawnFn, exists, env).
import test from 'node:test';
import path from 'node:path';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { appCommand, openApp } from '../launch.mjs';

const URL_ = 'http://127.0.0.1:5180/';
const PF86 = 'C:/Program Files (x86)', PF = 'C:/Program Files', LA = 'C:/Users/a/AppData/Local';
const env = { 'ProgramFiles(x86)': PF86, ProgramFiles: PF, LOCALAPPDATA: LA };
const edge = (r) => path.win32.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe');
const chrome = (r) => path.win32.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe');
const only = (...ps) => (p) => ps.includes(p);
const win = (exists, e = env) => appCommand(URL_, { platform: 'win32', env: e, exists, dataDir: 'D:/d/du-lieu' });
const START = ['/c', 'start', '', URL_];

test('Windows: Edge ở từng vị trí → msedge --app', () => {
  for (const r of [PF86, PF, LA]) {
    const c = win(only(edge(r)));
    assert.equal(c.cmd, edge(r));
    assert.deepEqual(c.args, [`--app=${URL_}`]);
    assert.deepEqual(c.fallback, { cmd: 'cmd', args: START });
  }
});

test('Windows: Edge đứng trước Chrome; chỉ có Chrome → chrome --app', () => {
  assert.equal(win(only(edge(LA), chrome(PF86))).cmd, edge(LA));
  const c = win(only(chrome(PF)));
  assert.equal(c.cmd, chrome(PF));
  assert.deepEqual(c.args, [`--app=${URL_}`]);
});

test('Windows: không có trình duyệt nào → cmd start', () => {
  const c = win(() => false);
  assert.deepEqual([c.cmd, c.args], ['cmd', START]);
});

test('Windows: thiếu biến môi trường không gây lỗi', () => {
  assert.equal(win(() => true, {}).cmd, 'cmd');
});

test('tắt cửa sổ ứng dụng: NHIP_MO_TAB=1 hoặc tệp du-lieu/.mo-bang-tab → cmd start', () => {
  assert.equal(win(() => true, { ...env, NHIP_MO_TAB: '1' }).cmd, 'cmd');
  const marker = (p) => p.endsWith('.mo-bang-tab') || p === edge(PF);
  const c = win(marker);
  assert.deepEqual([c.cmd, c.args], ['cmd', START]);
  assert.equal(win(only(edge(PF)), { ...env, NHIP_MO_TAB: '0' }).cmd, edge(PF));
});

test('macOS: Chrome, Edge (cả ~/Applications), không có → open', () => {
  const mac = (exists) => appCommand(URL_, { platform: 'darwin', env: {}, exists, home: '/Users/a', dataDir: '/x/du-lieu' });
  let c = mac(only('/Applications/Google Chrome.app'));
  assert.deepEqual([c.cmd, c.args], ['open', ['-na', '/Applications/Google Chrome.app', '--args', `--app=${URL_}`]]);
  c = mac(only('/Applications/Microsoft Edge.app'));
  assert.deepEqual(c.args, ['-na', '/Applications/Microsoft Edge.app', '--args', `--app=${URL_}`]);
  c = mac(only('/Users/a/Applications/Google Chrome.app'));
  assert.equal(c.args[1], '/Users/a/Applications/Google Chrome.app');
  c = mac(() => false);
  assert.deepEqual([c.cmd, c.args], ['open', [URL_]]);
  assert.deepEqual(c.fallback, { cmd: 'open', args: [URL_] });
  c = appCommand(URL_, { platform: 'darwin', env: { NHIP_MO_TAB: '1' }, exists: () => true, home: '/h', dataDir: '/d' });
  assert.deepEqual([c.cmd, c.args], ['open', [URL_]]);
});

test('Linux: xdg-open', () => {
  const c = appCommand(URL_, { platform: 'linux', env: {}, exists: () => true, dataDir: '/d' });
  assert.deepEqual([c.cmd, c.args], ['xdg-open', [URL_]]);
});

test('URL là đúng một phần tử argv, không qua shell', () => {
  const u = 'http://127.0.0.1:5180/?a=1&b=2 c';
  const c = appCommand(u, { platform: 'win32', env, exists: only(edge(PF)), dataDir: 'D:/d/du-lieu' });
  assert.deepEqual(c.args, [`--app=${u}`]);
  const f = appCommand(u, { platform: 'win32', env, exists: () => false, dataDir: 'D:/d/du-lieu' });
  assert.equal(f.args.filter((a) => a === u).length, 1);
});

function fakeSpawn(failFirst) {
  const calls = [];
  const fn = (cmd, args, opts) => {
    const ch = new EventEmitter();
    ch.unref = () => {};
    calls.push({ cmd, args, opts });
    if (failFirst && calls.length === 1) queueMicrotask(() => ch.emit('error', new Error('ENOENT')));
    return ch;
  };
  return { fn, calls };
}
const opts = (spawnFn) => ({ spawnFn, platform: 'win32', env, exists: only(edge(PF)), dataDir: 'D:/d/du-lieu' });

test('openApp: chạy lệnh chính, tách hẳn; KHÔNG ẩn cửa sổ Edge (windowsHide đặt SW_HIDE, cửa sổ đầu tiên có thể bị ẩn)', async () => {
  const s = fakeSpawn(false);
  openApp(URL_, opts(s.fn));
  await new Promise((r) => setImmediate(r));
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0].cmd, edge(PF));
  assert.deepEqual(s.calls[0].opts, { detached: true, stdio: 'ignore', windowsHide: false });
});

test("openApp: spawn báo 'error' → dùng lệnh dự phòng cmd start, ẩn cửa sổ dòng lệnh", async () => {
  const s = fakeSpawn(true);
  openApp(URL_, opts(s.fn));
  await new Promise((r) => setImmediate(r));
  assert.equal(s.calls.length, 2);
  assert.deepEqual([s.calls[1].cmd, s.calls[1].args], ['cmd', START]);
  assert.equal(s.calls[1].opts.windowsHide, true);
});

test('openApp: spawn ném lỗi đồng bộ → dùng lệnh dự phòng', () => {
  const calls = [];
  const fn = (cmd, args) => { calls.push(cmd); if (calls.length === 1) throw new Error('boom'); return { once() {}, unref() {} }; };
  openApp(URL_, opts(fn));
  assert.deepEqual(calls, [edge(PF), 'cmd']);
});
