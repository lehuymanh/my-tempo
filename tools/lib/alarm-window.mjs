/**
 * Cửa sổ báo thức (docs/ADR-009-bao-thuc.md): một thông báo nhỏ kiểu Telegram ở góc phải dưới màn hình Windows, chỉ có linh vật và
 * một bóng lời. Vẽ bằng WPF trong suốt, KHÔNG lấy tiêu điểm bàn phím (ShowActivated = False), không máy chủ, không trình duyệt.
 *
 * Tệp này gom mọi thứ chạm tới "cửa sổ" của tools/alarm.mjs để vòng reo chỉ nói chuyện với một đối tượng (createWindowManager) và
 * test được bằng bản giả:
 *   - hàm thuần: hm, windowTitle, lateLine, isNotifyBusy, cmdLine / parseWinLine (giao thức), buildShowCmd / poseCmd / songCmd;
 *   - createPsHost: chạy một script PowerShell sống lâu, nói chuyện từng dòng;
 *   - createWindowManager: WPF (tools/lib/alarm-window.ps1) → không nạp được thì hộp WinForms nhỏ (alarm-window-forms.ps1).
 *
 * Giao thức (ASCII hết, nên không phụ thuộc bảng mã của ống):
 *   Node → script, stdin, mỗi dòng một JSON {"c": "<lệnh>", …} (chữ có dấu thoát \uXXXX):
 *     hien (dựng và hiện cửa sổ), dang (đổi dáng linh vật), chu (đổi câu, ẩn nút), nut (đổi nhãn nút), nhac (phát / tắt), thu-gon
 *     (thu / mở bóng lời), doi-nhip (báo khi cửa sổ Nhịp hiện), hoi (SHQueryUserNotificationState), dong (đóng cửa sổ, giữ tiến trình),
 *     thoat (kết thúc tiến trình).
 *   script → Node, stdout, mỗi dòng một sự kiện:
 *     san-sang · hien-xong · bam:<nút> (hoc, lai, lai5, lai10, lai15, de-mai, thoi, cai-dat, tat-nhac) · tuong-tac · tb:<số> ·
 *     nhac-xong · nhac-loi:<b64> · nhip-hien · dong-xong · dong (người dùng đóng cửa sổ) · loi:<ngữ cảnh>:<b64 UTF-8>
 * Node chết thì stdin đóng: script tự đóng cửa sổ và thoát (thêm một lần dò PID của Node mỗi 2 giây). Script chết thì Node thấy
 * sự kiện thoát. Câu nhắc của người học chỉ đi qua JSON rồi gán TextBlock.Text / Label.Text, không bao giờ ghép vào mã lệnh.
 */
import fs from 'node:fs';
import path from 'node:path';
import { startPs } from './ps.mjs';

/** Tiền tố tiêu đề cửa sổ: "Nhịp TOEIC: báo thức 20:00". */
export const TITLE = 'Nhịp TOEIC: báo thức';
/** 25 giây không báo sẵn sàng (hay không hiện được cửa sổ) thì chuyển sang hộp dự phòng. */
export const SHOW_TIMEOUT_MS = 25000;
/** Từ lúc bấm Học ngay tới lúc thôi chờ Nhịp hiện. */
export const OPEN_WAIT_MS = 8000;

/**
 * Tiêu đề cửa sổ Nhịp để biết "Học ngay" đã mở được: có chữ `part`, không có `not` (chính cửa sổ báo thức). js/core/router.js đặt
 * tiêu đề "<tên trang> · Nhịp TOEIC" ngay khi vẽ trang; <title> tĩnh của index.html chỉ thoáng qua lúc tải.
 */
export const NHIP_WINDOW = Object.freeze({ part: '· Nhịp TOEIC', not: 'báo thức' });

export const MASCOT_CODES = Object.freeze(['ket', 'mun', 'corgi', 'tho', 'canhcut', 'capy', 'ech', 'gautruc']);
export const TUNE_CODES = Object.freeze(['lonton', 'phodem', 'dieuhanh', 'vuon', 'chuongtuyet', 'suoiquyt', 'daomua', 'rungtre']);
export const POSES = Object.freeze(['ring', 'sleep', 'cheer', 'snooze']);

const pad = (n) => String(n).padStart(2, '0');
/** "20:05" theo giờ máy. */
export const hm = (d) => { const t = new Date(d); return `${pad(t.getHours())}:${pad(t.getMinutes())}`; };
export const windowTitle = (due) => `${TITLE} ${hm(due)}`;
/** Dòng khi muộn: "Hẹn lúc 20:00, giờ là 20:14". */
export const lateLine = (due, now) => `Hẹn lúc ${hm(due)}, giờ là ${hm(now)}`;

/** Chữ trên cửa sổ (một nơi, để test và chỉnh giọng). Giọng ấm, ngắn, không trách móc. */
export const TEXT = Object.freeze({
  learn: 'Học ngay',
  snooze: (min) => `${min} phút nữa`,
  tomorrow: 'Để mai',
  today: 'Hôm nay thôi',
  mute: 'Tắt nhạc',
  settings: 'Cài đặt báo thức',
  snoozeMenu: (min) => `Báo lại ${min} phút`,
  goodbye: 'Ừ, mai gọi lại',
  opening: 'Đang mở Nhịp…',
  autoSnooze: (at) => `Mình báo lại lúc ${at} nhé`,
  windowName: (due) => windowTitle(due),
});

/**
 * SHQueryUserNotificationState: 1 khoá máy, 2 bận (toàn màn hình), 3 Direct3D toàn màn hình, 4 trình chiếu, 5 bình thường,
 * 6 giờ yên tĩnh, 7 ứng dụng UWP toàn màn hình. 1 luôn phải chờ; 2, 3, 4, 7 chờ trừ khi người học bật "vẫn reo khi toàn màn hình".
 * 5, 6 và mọi giá trị lạ (kể cả -1: không hỏi được) là bình thường: không để một lần hỏi hỏng làm mất báo thức.
 */
export function isNotifyBusy(state, ringFullscreen = false) {
  if (state === 1) return true;
  if ([2, 3, 4, 7].includes(state)) return !ringFullscreen;
  return false;
}

// ---------- Giao thức ----------

/** JSON một dòng, toàn ký tự ASCII (mọi ký tự ngoài 0x20–0x7E thoát \uXXXX): chữ có dấu không phụ thuộc bảng mã của ống. */
export function cmdLine(obj) {
  const s = JSON.stringify(obj).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return `${s}\n`;
}

/**
 * Một dòng stdout của script → sự kiện của cửa sổ, hoặc null khi không phải sự kiện (dòng rác của PowerShell):
 *   { type: 'san-sang' | 'hien-xong' | 'nhac-xong' | 'tuong-tac' | 'nhip-hien' | 'dong-xong' | 'dong' }
 *   { type: 'nut', nut: 'hoc' | 'bao-lai' | 'de-mai' | 'thoi' | 'cai-dat', phut? }   { type: 'tat-nhac' }
 *   { type: 'tb', state }   { type: 'nhac-loi' | 'loi', where?, message }
 */
export function parseWinLine(line) {
  const t = String(line || '').trim();
  if (!t) return null;
  if (['san-sang', 'hien-xong', 'nhac-xong', 'tuong-tac', 'nhip-hien', 'dong-xong', 'dong'].includes(t)) return { type: t };
  let m = /^bam:([a-z0-9-]{1,16})$/.exec(t);
  if (m) {
    const id = m[1];
    if (id === 'hoc' || id === 'thoi' || id === 'de-mai' || id === 'cai-dat') return { type: 'nut', nut: id };
    if (id === 'lai') return { type: 'nut', nut: 'bao-lai' };
    const s = /^lai(5|10|15)$/.exec(id);
    if (s) return { type: 'nut', nut: 'bao-lai', phut: Number(s[1]) };
    if (id === 'tat-nhac') return { type: 'tat-nhac' };
    return null;
  }
  m = /^tb:(-?\d{1,4})$/.exec(t);
  if (m) return { type: 'tb', state: Number(m[1]) };
  const dec = (b) => { try { return Buffer.from(b, 'base64').toString('utf8'); } catch { return ''; } };
  m = /^nhac-loi:([A-Za-z0-9+/=]*)$/.exec(t);
  if (m) return { type: 'nhac-loi', message: dec(m[1]) };
  m = /^loi:([a-z0-9-]{1,16}):([A-Za-z0-9+/=]*)$/.exec(t);
  if (m) return { type: 'loi', where: m[1], message: dec(m[2]) };
  return null;
}

// ---------- Khung hình và nhạc ----------

/** Đọc assets/bao-thuc/khung/khung.json (dựng bằng tools/linh-vat-khung.py). Thiếu hay hỏng → null. */
export function loadFrames(root, { fsm = fs } = {}) {
  try {
    const j = JSON.parse(fsm.readFileSync(path.join(root, 'assets', 'bao-thuc', 'khung', 'khung.json'), 'utf8'));
    return j && j.v === 1 && j.con ? j : null;
  } catch { return null; }
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/**
 * Tốc độ chạy hình theo nhịp bản nhạc đang chọn: khung dựng theo nhịp của bản nhạc mặc định của con, chọn bản khác thì chạy nhanh
 * hay chậm theo tỉ lệ nhịp (bpm). Không có thông tin thì 1.
 */
export function playbackRate(frames, mascot, tune) {
  const built = frames && frames.con && frames.con[mascot] && Number(frames.con[mascot].bpm);
  const want = frames && frames.nhac && tune && frames.nhac[tune] && Number(frames.nhac[tune].bpm);
  return built > 0 && want > 0 ? clamp(want / built, 0.6, 1.6) : 1;
}

/**
 * Lệnh đổi dáng: tấm khung (tệp, cột, cỡ), số khung, khung bắt đầu đoạn lặp, thời gian mỗi khung (ms, đã nhân tốc độ theo nhịp),
 * khung đứng yên khi giảm chuyển động. null khi không có khung hình của con/dáng này.
 */
export function poseCmd({ frames, root, mascot, pose, tune = null, still = false }) {
  const d = frames && frames.con && frames.con[mascot] && frames.con[mascot].dang && frames.con[mascot].dang[pose];
  if (!d) return null;
  const loop = Math.max(1, d.n - d.tu);
  const rate = playbackRate(frames, mascot, tune);
  return {
    c: 'dang', dang: pose, tep: path.join(root, 'assets', 'bao-thuc', 'khung', d.tep), cot: frames.cols, px: frames.px,
    n: d.n, tu: d.tu, buoc: Math.round((d.vong / loop / rate) * 100) / 100, tinh: !!still,
  };
}

/** Lệnh phát nhạc: tệp mp3, độ to (gainOf), vòng lặp (giây), tổng, to dần / nhỏ dần. null khi im tiếng hay không có tệp. */
export function songCmd({ root, tune, gain, frames, total = 60, fadeIn = 5, fadeOut = 3, exists = fs.existsSync }) {
  if (!tune || !TUNE_CODES.includes(tune)) return null;
  const mp3 = path.join(root, 'assets', 'linh-vat', 'nhac', `${tune}.mp3`);
  if (!exists(mp3)) return null;
  const loop = (frames && frames.nhac && frames.nhac[tune] && Number(frames.nhac[tune].giay)) || 0;
  return { c: 'nhac', mp3, gain: Math.min(1, Math.max(0, Number(gain) || 0)), giay: loop, tong: total, vao: fadeIn, ra: fadeOut };
}

/** Các mục của menu chuột phải trên linh vật. */
export function menuItems({ snoozeLeft, playing }) {
  const items = [{ id: 'hoc', chu: TEXT.learn }];
  if (snoozeLeft > 0) for (const m of [5, 10, 15]) items.push({ id: `lai${m}`, chu: TEXT.snoozeMenu(m) });
  else items.push({ id: 'de-mai', chu: TEXT.tomorrow });
  if (playing) items.push({ id: 'tat-nhac', chu: TEXT.mute });
  items.push({ id: 'thoi', chu: TEXT.today }, { id: 'cai-dat', chu: TEXT.settings });
  return items;
}

/**
 * Lệnh "hien" từ trạng thái của vòng reo (view, xem makeView ở tools/alarm.mjs). Chữ chỉ là dữ liệu: script gán vào .Text.
 * `still` (giảm chuyển động hoặc motion off): một khung đứng yên, không trượt.
 */
export function buildShowCmd(view, { frames, root, pose = 'ring' } = {}) {
  const still = view.motion !== 'full';
  const playing = !view.silent && !!view.tune;
  return {
    c: 'hien',
    titulo: view.title,
    cau: view.line,
    muon: view.lateLine || '',
    hoc: TEXT.learn,
    phu: view.snoozeLeft > 0 ? { id: 'lai', chu: TEXT.snooze(view.snoozeMin) } : { id: 'de-mai', chu: TEXT.tomorrow },
    thoi: TEXT.today,
    loa: TEXT.mute,
    silent: !!view.silent || !view.tune,   // hộp WinForms dự phòng chỉ kêu khi lượt này có nhạc
    menu: menuItems({ snoozeLeft: view.snoozeLeft, playing }),
    theme: view.theme === 'dark' ? 'dark' : 'light',
    tinh: still,
    dang: poseCmd({ frames, root, mascot: view.mascot, pose, tune: view.tune, still }),
  };
}

// ---------- Tiến trình PowerShell ----------

/**
 * Script mồi (-EncodedCommand ngắn): đọc tệp .ps1 theo đường dẫn trong biến môi trường rồi chạy như một khối lệnh; lỗi nạp thì báo một dòng
 * rồi thoát. Không dùng `& <tệp>`: máy công ty, trường học hay đặt "chỉ chạy tệp .ps1 đã ký", khi đó cả hai cửa sổ cùng không hiện; và `&`
 * hiểu dấu [ ] trong đường dẫn là ký tự đại diện. Mọi lời gọi PowerShell khác của Nhịp cũng không chạy tệp (tools/lib/ps.mjs).
 */
export const PS_BOOT = [
  "$ErrorActionPreference = 'Stop'",
  'try { & ([ScriptBlock]::Create([IO.File]::ReadAllText($env:NHIP_AW_FILE, [Text.Encoding]::UTF8))) } catch { [Console]::Out.WriteLine(\'loi:nap:\' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$_))); [Console]::Out.Flush(); exit 3 }',
].join('; ');

export const scriptPath = (root, kind) => path.join(root, 'tools', 'lib', kind === 'forms' ? 'alarm-window-forms.ps1' : 'alarm-window.ps1');

/**
 * Chạy một script PowerShell sống lâu, nói chuyện từng dòng. spawnPs thay startPs (kiểm thử). onEvent(ev) mỗi dòng hợp lệ;
 * onExit({ code, signal, error, stderr }) đúng một lần khi tiến trình hết.
 */
export function createPsHost({ file, env = {}, spawnPs = startPs, onEvent = () => {}, onExit = () => {} } = {}) {
  let alive = true;
  let buf = '';
  let stderr = '';
  let exited = false;
  let proc = null;
  const done = (info) => { if (exited) return; exited = true; alive = false; onExit({ stderr: stderr.slice(-1500), ...info }); };
  try {
    proc = spawnPs(PS_BOOT, { env: { NHIP_AW_FILE: file, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (e) {
    alive = false;
    queueMicrotask(() => done({ code: null, signal: null, error: e.message }));
    return { get alive() { return false; }, send: () => false, close: () => {}, proc: null };
  }
  proc.stdout?.setEncoding?.('utf8');
  proc.stdout?.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const ev = parseWinLine(buf.slice(0, i));
      buf = buf.slice(i + 1);
      if (ev) { try { onEvent(ev); } catch { /* lỗi người nghe */ } }
    }
  });
  proc.stderr?.setEncoding?.('utf8');
  proc.stderr?.on('data', (d) => { stderr = (stderr + d).slice(-3000); });
  proc.stdin?.on?.('error', () => { /* EPIPE: tiến trình đã thoát */ });
  proc.once('error', (e) => done({ code: null, signal: null, error: e.message }));
  proc.once('exit', (code, signal) => done({ code, signal }));
  return {
    get alive() { return alive; },
    proc,
    send(obj) {
      if (!alive || !proc.stdin || proc.stdin.destroyed) return false;
      try { proc.stdin.write(cmdLine(obj)); return true; } catch { return false; }
    },
    /** Đóng ống (script thấy hết dữ liệu thì tự dọn rồi thoát); sau ms mà chưa thoát thì kill. */
    close(ms = 3000) {
      if (!alive) return;
      try { proc.stdin?.end(); } catch { /* bỏ */ }
      const t = setTimeout(() => { try { proc.kill(); } catch { /* bỏ */ } }, ms);
      t.unref?.();
    },
  };
}

// ---------- Quản lý cửa sổ ----------

const defer = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
const timeoutAfter = (ms, setT = setTimeout) => { let t; const p = new Promise((r) => { t = setT(() => r('het-gio'), ms); }); return { p, cancel: () => clearTimeout(t) }; };

/**
 * Quản lý cửa sổ cho vòng reo (tools/alarm.mjs ringCycle). Giao diện (bản giả trong test theo đúng hình dạng này):
 *   prepare()                khởi động PowerShell sớm (nạp WPF và biên dịch C# mất vài giây)
 *   notifyState() → số       SHQueryUserNotificationState (5 khi không phải Windows; -1 khi không hỏi được)
 *   show(view) → { ok, kind: 'wpf' | 'forms', why? }   dựng và hiện cửa sổ, chờ tới khi thấy
 *   onEvent(fn)              { type: 'nut', nut, phut? } | { type: 'dong', why, crash? } | tuong-tac | tat-nhac | nhac-xong | nhac-loi | nhip-hien | loi
 *   send(cmd)                lệnh cho cửa sổ; { c: 'dang', dang: 'cheer' } được bổ sung tấm khung theo con đang hiện
 *   song()                   phát nhạc của lần hiện này (nếu có)
 *   close() / shutdown() / killNow() / isOpen()
 */
export function createWindowManager({
  root, platform = process.platform, spawnPs = startPs, log = () => {}, showTimeoutMs = SHOW_TIMEOUT_MS, ackMs = 2500,
  nodePid = process.pid, frames = loadFrames(root), exists = fs.existsSync, setT = setTimeout,
} = {}) {
  const listeners = new Set();
  const emit = (ev) => { for (const fn of [...listeners]) { try { fn(ev); } catch { /* người nghe lỗi */ } } };
  const hosts = { wpf: null, forms: null };
  const state = { wpf: { up: defer(), dead: false, failed: false }, forms: { up: defer(), dead: false, failed: false } };
  let kind = '';
  let open = false;
  let closing = false;
  let shown = defer();
  let notifyWait = null;
  let ack = null;
  let last = { view: null, mascot: 'ket', tune: null, still: false };

  const winGone = (why, crash = false) => { if (!open || closing) return; open = false; emit({ type: 'dong', why, crash }); };

  function onEv(which) {
    return (ev) => {
      switch (ev.type) {
        case 'san-sang': state[which].up.resolve('ok'); break;
        case 'hien-xong': if (which === kind || kind === '') shown.resolve('ok'); break;
        case 'tb': notifyWait?.resolve(ev.state); break;
        case 'dong-xong': ack?.resolve('ok'); break;
        case 'dong': if (which === kind) winGone('cửa sổ bị đóng'); break;
        case 'loi':
          log(`Cửa sổ (${which}) báo lỗi ở "${ev.where}": ${ev.message}`);
          if (ev.where === 'nap' || ev.where === 'sta') { state[which].failed = true; state[which].up.resolve('loi'); shown.resolve('loi'); }
          if (ev.where === 'hien') shown.resolve('loi');
          emit(ev);
          break;
        case 'nut': case 'tat-nhac': case 'tuong-tac': if (open && !closing && which === kind) emit(ev); break;
        default: emit(ev); break;
      }
    };
  }
  const onExit = (which) => (info) => {
    state[which].dead = true;
    state[which].up.resolve('chet');
    log(`PowerShell (${which}) đã thoát: mã ${info.code ?? '?'}${info.error ? `, ${info.error}` : ''}${info.stderr ? `, stderr: ${info.stderr.trim().slice(0, 300)}` : ''}`);
    ack?.resolve('chet');
    notifyWait?.resolve(-1);
    if (which === kind) { shown.resolve('chet'); winGone('tiến trình PowerShell đã thoát', true); }
  };

  function ensureHost(which) {
    if (hosts[which] && hosts[which].alive) return hosts[which];
    state[which] = { up: defer(), dead: false, failed: false };
    hosts[which] = createPsHost({
      file: scriptPath(root, which), env: { NHIP_AW_NODE_PID: String(nodePid) }, spawnPs, onEvent: onEv(which), onExit: onExit(which),
    });
    return hosts[which];
  }
  async function hostUp(which, ms) {
    const t = timeoutAfter(ms, setT);
    const r = await Promise.race([state[which].up.promise, t.p]);
    t.cancel();
    return r;
  }
  const cur = () => (kind ? hosts[kind] : null);

  async function tryShow(which, cmd) {
    kind = which;
    const h = ensureHost(which);
    const up = await hostUp(which, showTimeoutMs);
    if (up !== 'ok') return { ok: false, kind: which, why: up === 'het-gio' ? `PowerShell (${which}) không báo sẵn sàng sau ${Math.round(showTimeoutMs / 1000)} giây` : `PowerShell (${which}) không chạy được` };
    shown = defer();
    open = false;
    if (!h.send(cmd)) return { ok: false, kind: which, why: 'không gửi được lệnh hiện cửa sổ' };
    const t = timeoutAfter(showTimeoutMs, setT);
    const r = await Promise.race([shown.promise, t.p]);
    t.cancel();
    if (r === 'ok') return { ok: true, kind: which };
    return { ok: false, kind: which, why: r === 'het-gio' ? `cửa sổ ${which} không hiện sau ${Math.round(showTimeoutMs / 1000)} giây` : `cửa sổ ${which} báo lỗi khi hiện` };
  }

  async function dropHost(which) {
    const h = hosts[which];
    if (h && h.alive) { h.send({ c: 'thoat' }); h.close(1500); }
    hosts[which] = null;
  }

  const api = {
    onEvent(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    isOpen: () => open,
    get kind() { return kind; },
    async prepare() {
      if (platform !== 'win32') return;
      if (!state.wpf.failed) ensureHost('wpf');
    },
    async notifyState() {
      if (platform !== 'win32') return 5;
      const which = kind || (state.wpf.failed ? 'forms' : 'wpf');
      const h = ensureHost(which);
      const up = await hostUp(which, showTimeoutMs);
      if (up !== 'ok') return -1;
      notifyWait = defer();
      if (!h.send({ c: 'hoi' })) return -1;
      const t = timeoutAfter(5000, setT);
      const r = await Promise.race([notifyWait.promise, t.p]);
      t.cancel();
      return typeof r === 'number' ? r : -1;
    },
    async show(view) {
      closing = false;
      if (platform !== 'win32') return { ok: false, why: 'Không phải Windows' };
      const still = view.motion !== 'full';
      last = { view, mascot: view.mascot, tune: view.tune, still };
      const cmd = buildShowCmd(view, { frames, root });
      let result = { ok: false, why: 'chưa thử' };
      if (!state.wpf.failed) {
        result = await tryShow('wpf', cmd);
        if (!result.ok) {
          log(`Cửa sổ WPF không hiện: ${result.why}. Chuyển sang hộp dự phòng.`);
          state.wpf.failed = true;
          await dropHost('wpf');
        }
      }
      if (!result.ok) {
        result = await tryShow('forms', { ...cmd, c: 'hien' });
        if (!result.ok) { log(`Hộp dự phòng cũng không hiện: ${result.why}`); await dropHost('forms'); }
      }
      open = !!result.ok;
      if (open) api.song();
      return result;
    },
    /** Phát nhạc của lần hiện này (im tiếng hay không có tệp thì thôi). */
    song() {
      const v = last.view;
      if (!v || v.silent || kind !== 'wpf') return false;
      const cmd = songCmd({ root, tune: v.tune, gain: v.gain, frames, exists });
      return cmd ? !!cur()?.send(cmd) : false;
    },
    send(cmd) {
      const h = cur();
      if (!h || !cmd) return false;
      if (cmd.c === 'dang' && !cmd.tep) {
        const p = poseCmd({ frames, root, mascot: last.mascot, pose: cmd.dang, tune: last.tune, still: last.still });
        if (!p) return false;
        return h.send(p);
      }
      return h.send(cmd);
    },
    /** Đóng cửa sổ hiện tại (giữ tiến trình PowerShell cho lần hiện sau). */
    async close() {
      closing = true;
      open = false;
      const h = cur();
      if (h && h.alive) {
        ack = defer();
        h.send({ c: 'dong' });
        const t = timeoutAfter(ackMs, setT);
        await Promise.race([ack.promise, t.p]);
        t.cancel();
      }
    },
    /** Kết thúc hẳn: đóng cửa sổ và các tiến trình PowerShell. Gọi được nhiều lần. */
    async shutdown() {
      await api.close();
      for (const w of ['wpf', 'forms']) await dropHost(w);
    },
    /** Dọn đồng bộ lúc tiến trình sắp thoát (process.on('exit')): đóng ống, script thấy sẽ tự dọn cửa sổ. */
    killNow() {
      for (const w of ['wpf', 'forms']) { try { hosts[w]?.proc?.stdin?.end(); } catch { /* bỏ */ } }
    },
  };
  return api;
}
