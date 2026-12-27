#!/usr/bin/env node
/**
 * Tiến trình báo thức (docs/ADR-009-bao-thuc.md). Lịch Windows gọi tệp này tới giờ hẹn (qua conhost --headless để không có cửa sổ đen):
 *   node tools/alarm.mjs [--thu] [--data <thư mục>]
 *
 * 1. Tiến trình đầu gọi chính nó với --con (tách hẳn, ẩn, thư mục làm việc là thư mục tạm) rồi thoát mã 0 ngay, để Windows coi lượt
 *    chạy xong còn tiến trình con tự sống tiếp (đã thử trên Windows Server 2022, 2025 và Windows 11).
 * 2. Tiến trình con: giữ khoá .alarm.lock (hai lượt không cùng reo; lượt thật giành chỗ lượt thử) → đọc cấu hình → decide() của
 *    tools/lib/alarm.mjs → vòng reo (ringCycle): chờ Windows hết bận, hiện cửa sổ (tools/lib/alarm-window.mjs: thông báo nhỏ ở góc phải
 *    dưới, linh vật và bóng lời, vẽ bằng WPF), chờ người học bấm, báo lại tối đa 3 lần. Hết nhạc (60 giây): bóng lời thu lại, linh vật ngủ
 *    ở góc. 10 phút không ai bấm: tự báo lại một lần; vẫn không thì linh vật ngủ im ở góc tới hết 60 phút kể từ giờ hẹn.
 *    Ghi một dòng vào nhat-ky/bao-thuc.jsonl khi xong; chi tiết kỹ thuật và mọi lỗi (kèm lý do) vào nhat-ky/bao-thuc.log.
 *
 * ringCycle nhận mọi phụ thuộc qua tham số (đồng hồ, ngủ, cửa sổ, trạng thái Windows, nhật ký, mở Nhịp, khoá) nên test bằng đồng hồ
 * giả được mọi tình huống (tools/tests/bao-thuc-cua-so.test.mjs). Tiến trình không bao giờ treo mãi: trần HARD_CAP_MS (2 giờ rưỡi),
 * thêm một đồng hồ canh ngoài cùng ép thoát nếu vòng reo bị kẹt.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeJsonAtomic } from './lib/stream.mjs';
import { createWindowManager, hm, isNotifyBusy, lateLine, windowTitle, MASCOT_CODES, TUNE_CODES, TEXT, NHIP_WINDOW, OPEN_WAIT_MS } from './lib/alarm-window.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Trần một lượt reo: khớp ExecutionTimeLimit 2 giờ của lịch Windows, cộng nửa giờ dự phòng. */
export const HARD_CAP_MS = 150 * 60_000;
/** Từ lúc bấm nút tới lúc đóng cửa sổ: đủ cho câu "Ừ, mai gọi lại" đọc được (một giây). */
export const CLOSE_MS = 1000;
/** Nhịp kiểm tra (khoá, nhường chỗ, trần) khi chờ. */
export const POLL_MS = 1000;
/** Hỏi lại trạng thái Windows mỗi ngần này khi đang bận. */
export const BUSY_POLL_MS = 30_000;
/** Ghi lại khoá mỗi ngần này; khoá quá FRESH_MS coi như bỏ. */
export const BEAT_MS = 5000;
export const FRESH_MS = 30_000;
/** Nhạc 60 giây: to dần 5 giây đầu, nhỏ dần 3 giây cuối. */
export const MUSIC_SEC = 60;
export const FADE_IN_S = 5;
export const FADE_OUT_S = 3;

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (d) => { const t = new Date(d); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };

// ---------- Nhật ký chi tiết (chữ) ----------

/** Ghi một dòng vào nhat-ky/bao-thuc.log (giữ khoảng 200 KB cuối). Không bao giờ ném lỗi: ghi nhật ký hỏng không được làm hỏng báo thức. */
export function makeLogger(dataDir, { now = Date.now, fsm = fs, maxBytes = 200 * 1024 } = {}) {
  const file = path.join(dataDir, 'nhat-ky', 'bao-thuc.log');
  return (msg) => {
    try {
      fsm.mkdirSync(path.dirname(file), { recursive: true });
      fsm.appendFileSync(file, `${new Date(now()).toISOString()} [${process.pid}] ${String(msg).replace(/\r?\n/g, ' ⏎ ')}\n`);
      if (fsm.statSync(file).size > maxBytes) {
        const t = fsm.readFileSync(file, 'utf8');
        fsm.writeFileSync(file, t.slice(-Math.floor(maxBytes / 2)).replace(/^[^\n]*\n/, ''));
      }
    } catch { /* bỏ */ }
  };
}

// ---------- Khoá ----------

const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

/**
 * Khoá .alarm.lock { pid, kind, at }. Hai lượt không cùng reo: lượt đến sau thoát. Ngoại lệ: lượt thật (lich) tới khi lượt thử (thu)
 * đang chạy thì ghi .alarm.lock.nhuong rồi chờ lượt thử tự đóng (nó thấy tệp trong một nhịp), và lấy chỗ.
 * Khoá quá FRESH_MS không được ghi lại, hay chủ đã chết, coi như bỏ.
 * Trả { ok, reason?, beat(), release(), yieldRequested() }.
 */
export async function acquireLock({ dataDir, lockName = '.alarm.lock', kind, now = Date.now, pid = process.pid, alive = isAlive, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), yieldWaitMs = 10_000, fsm = fs } = {}) {
  const file = path.join(dataDir, lockName);
  const nhuong = `${file}.nhuong`;
  fsm.mkdirSync(dataDir, { recursive: true });
  const read = () => {
    let info = null;
    let mtime = 0;
    try { info = JSON.parse(fsm.readFileSync(file, 'utf8')); } catch { info = null; }
    try { mtime = fsm.statSync(file).mtimeMs; } catch { /* đã mất */ }
    return { info, mtime };
  };
  const fresh = ({ info, mtime }) => {
    const at = Number(info && info.at) || mtime || 0;
    if (!(now() - at <= FRESH_MS)) return false;
    return !(info && Number(info.pid) && !alive(Number(info.pid)));
  };
  const mine = () => { const { info } = read(); return !!info && Number(info.pid) === pid; };
  const handle = () => ({
    ok: true,
    beat() { if (mine()) { try { writeJsonAtomic(file, { pid, kind, at: now() }); } catch { /* lần sau */ } } },
    release() { if (mine()) { try { fsm.rmSync(file, { force: true }); } catch { /* bỏ */ } } if (kind === 'thu') { try { fsm.rmSync(nhuong, { force: true }); } catch { /* bỏ */ } } },
    yieldRequested() { return kind === 'thu' && fsm.existsSync(nhuong); },
    /** Khoá không còn của mình: máy ngủ hay treo lâu, lượt khác coi khoá là cũ và đã lấy. */
    lost: () => !mine(),
  });
  let asked = false;
  const end = now() + yieldWaitMs;
  for (;;) {
    try {
      fsm.writeFileSync(file, JSON.stringify({ pid, kind, at: now() }), { flag: 'wx' });
      if (kind === 'lich') { try { fsm.rmSync(nhuong, { force: true }); } catch { /* bỏ */ } }
      return handle();
    } catch (e) {
      if (e.code !== 'EEXIST') return { ok: false, reason: `Không tạo được khoá: ${e.message}`, beat() {}, release() {}, yieldRequested: () => false };
    }
    const cur = read();
    if (!fresh(cur)) { try { fsm.rmSync(file, { force: true }); } catch { /* lượt khác vừa dọn */ } continue; }
    if (kind === 'lich' && cur.info && cur.info.kind === 'thu' && now() < end) {
      if (!asked) { asked = true; try { fsm.writeFileSync(nhuong, JSON.stringify({ pid, at: now() })); } catch { /* bỏ */ } }
      await sleep(250);
      continue;
    }
    return { ok: false, reason: `Đang có lượt reo khác (${(cur.info && cur.info.kind) || '?'}, pid ${(cur.info && cur.info.pid) || '?'})`, beat() {}, release() {}, yieldRequested: () => false };
  }
}

// ---------- Trạng thái cửa sổ cho trang ----------

/** Trạng thái một lần hiện cửa sổ (tools/lib/alarm-window.mjs buildShowCmd). Hàm thuần. */
export function makeView({ cfg, today, due, now, silent, snoozed, lib, maxSnooze }) {
  const mode = ['full', 'subtle', 'off'].includes(today && today.motion) ? today.motion : 'full';
  const motion = cfg.motion === 'theo-nhip' ? mode : (['full', 'subtle', 'off'].includes(cfg.motion) ? cfg.motion : mode);
  const late = snoozed === 0 && now - new Date(due).getTime() >= lib.LATE_MS;
  const gain = Number(lib.gainOf(cfg.volume));
  return {
    v: 1,
    title: windowTitle(due),
    line: String(lib.messageFor(cfg, due)),
    dueLabel: hm(due),
    lateLine: late ? lateLine(due, now) : '',
    silent: !!silent,
    mascot: MASCOT_CODES.includes(cfg.mascot) ? cfg.mascot : MASCOT_CODES[0],
    tune: TUNE_CODES.includes(cfg.tune) ? cfg.tune : null,
    volume: cfg.volume,
    gain: Number.isFinite(gain) ? gain : 0.1,
    motion,
    theme: today && today.theme === 'dark' ? 'dark' : 'light',
    snoozeMin: cfg.snoozeMin,
    snoozeLeft: Math.max(0, maxSnooze - snoozed),
    musicSec: MUSIC_SEC,
    fadeIn: FADE_IN_S,
    fadeOut: FADE_OUT_S,
  };
}

// ---------- Vòng reo ----------

class Stop extends Error {
  constructor(result, detail = '') { super(`${result}: ${detail}`); this.result = result; this.detail = detail; }
}

/**
 * Một lượt báo thức, từ quyết định tới khi đóng cửa sổ. Phụ thuộc (D):
 *   lib       tools/lib/alarm.mjs (hoặc bản giả đúng hợp đồng)
 *   dataDir   thư mục dữ liệu (kiểm thử dùng thư mục tạm)
 *   kind      'lich' | 'thu'
 *   now()     mili giây; sleep(ms) → Promise   (đồng hồ thật hoặc giả)
 *   win       quản lý cửa sổ (tools/lib/alarm-window.mjs): onEvent, prepare?, show, close, send, notifyState
 *   notifyState() → số của SHQueryUserNotificationState
 *   openApp(trang)  mở Nhịp ('on-nhanh', 'bao-thuc')
 *   lock?     { beat(), yieldRequested() }
 *   log(msg)  nhật ký chữ
 * Trả { rang, result, detail }. Lỗi bất ngờ → result 'loi' kèm lý do, không ném ra ngoài.
 */
export async function ringCycle(D) {
  const { lib, dataDir, kind, win, now, sleep, log } = D;
  const startedAt = now();
  const maxSnooze = lib.MAX_SNOOZE;
  let cfg = lib.readConfig(dataDir);
  let today = lib.readToday(dataDir);
  let due;
  if (kind === 'thu') due = new Date(startedAt);
  else {
    due = lib.lastDue(cfg, startedAt);
    if (!due) { log('Không có lần hẹn nào trong khoảng cho phép: không reo.'); return { rang: false, result: '', detail: '' }; }
  }
  const dueMs = due.getTime();
  const row = (result, detail = '') => ({ at: new Date(now()).toISOString(), due: due.toISOString(), kind, result, detail });
  const verdict = lib.decide({ cfg, today, now: startedAt, due, kind, lastRung: lib.lastRung(dataDir) });
  log(`Quyết định: ring=${verdict.ring} why=${verdict.why || '-'} late=${!!verdict.late} (hẹn ${due.toISOString()})`);
  if (verdict.ring === 'khong') {
    if (verdict.why) lib.appendLog(dataDir, row(verdict.why));
    return { rang: false, result: verdict.why || '', detail: '' };
  }

  const q = [];
  let wake = null;
  const off = win.onEvent((ev) => { q.push(ev); if (wake) { const w = wake; wake = null; w(); } });
  let silent = verdict.ring === 'co-im';
  let snoozed = 0;
  let autoDone = false;
  let lastBeat = startedAt;
  let soundNote = '';

  const tick = () => {
    const t = now();
    if (t - startedAt > HARD_CAP_MS) throw new Stop('loi', 'Quá 2 giờ rưỡi, báo thức tự dừng');
    if (D.lock && t - lastBeat >= BEAT_MS) {
      lastBeat = t;
      if (D.lock.lost && D.lock.lost()) throw new Stop('nhuong', 'Một lượt báo thức khác đã chạy trong lúc máy ngủ');
      D.lock.beat();
    }
    if (D.lock && D.lock.yieldRequested()) throw new Stop('nhuong', 'Nhường chỗ cho lượt báo thức thật');
  };
  /** Chờ tối đa ms (từng nhịp POLL_MS để canh khoá và trần). events: trả sớm khi cửa sổ có việc. */
  async function wait(ms, { events = false } = {}) {
    const end = now() + ms;
    for (;;) {
      tick();
      if (events && q.length) return q.shift();
      const left = end - now();
      if (left <= 0) return null;
      const parts = [sleep(Math.min(left, POLL_MS))];
      if (events) parts.push(new Promise((r) => { wake = r; }));
      await Promise.race(parts);
      wake = null;
    }
  }
  const ymd = dayOf(due);
  const canStillRing = () => snoozed > 0 || now() <= dueMs + lib.HOLD_MS;

  /** Chờ Windows hết bận (khoá máy, toàn màn hình, trình chiếu): hết bận thì hiện cửa sổ IM TIẾNG. Lượt thử không chờ. */
  async function waitWindowsFree() {
    if (kind === 'thu') return false;
    let waited = false;
    for (;;) {
      const st = await D.notifyState();
      if (!isNotifyBusy(st, cfg.ringFullscreen)) return waited;
      waited = true;
      silent = true;
      if (!canStillRing()) throw new Stop('qua-muon', `Máy bận (trạng thái ${st}) tới hết 60 phút kể từ giờ hẹn`);
      await wait(BUSY_POLL_MS);
    }
  }

  /**
   * Sau một quãng chờ (báo lại, hay chờ Windows hết bận): đọc lại cấu hình rồi quyết định lại (thiết kế mục 8): bị tắt, bỏ qua hôm nay,
   * học đủ hay đang thi trong lúc chờ thì không hiện nữa. `why` là cụm nói chuyện đã chờ, đưa vào nhật ký.
   */
  async function recheck(why, { snooze = false } = {}) {
    cfg = lib.readConfig(dataDir);
    today = lib.readToday(dataDir);
    if (kind === 'lich') {
      if (!cfg.on) throw new Stop('bi-tat', `Báo thức đã bị tắt trong lúc ${why}`);
      if (cfg.skipDay === ymd) throw new Stop('im-bo-qua', `Bạn đã chọn bỏ qua hôm nay trong lúc ${why}`);
      if (cfg.skipWhenDone && today.day === ymd && today.done) throw new Stop('im-hoc-du', `Hôm nay đã học đủ trong lúc ${why}`);
    }
    if (snooze && !canStillRing()) throw new Stop('khong-bam', 'Quá 60 phút kể từ giờ hẹn mà chưa ai bấm, không báo lại nữa');
    while (Number(today.busyUntil) > now()) {
      silent = true;
      if (!canStillRing()) throw new Stop('im-dang-ban', 'Đang thi, ghi âm hay phát băng tới hết 60 phút kể từ giờ hẹn');
      await wait(Math.min(BUSY_POLL_MS, Math.max(1000, Number(today.busyUntil) - now())));
      today = lib.readToday(dataDir);
    }
  }
  const afterSnooze = () => recheck('chờ báo lại', { snooze: true });
  /** "Hôm nay thôi", "Để mai": các giờ hẹn còn lại của hôm nay cũng im (như "Bỏ qua hôm nay" ở Cài đặt), mai tự reo lại. */
  function skipRestOfDay() {
    if (kind !== 'lich') return;
    try { lib.writeConfig(dataDir, { ...lib.readConfig(dataDir), skipDay: ymd }); } catch (e) { log(`Không ghi được skipDay: ${e.message}`); }
  }

  let outcome;
  try {
    await win.prepare?.();
    ring: for (;;) {
      cfg = lib.readConfig(dataDir);
      today = lib.readToday(dataDir);
      if (await waitWindowsFree()) await recheck('chờ Windows hết bận');
      q.length = 0;
      const view = makeView({ cfg, today, due, now: now(), silent, snoozed, lib, maxSnooze });
      const shown = await win.show(view);
      if (!shown || !shown.ok) {
        // Đường cuối: PowerShell bị chặn thì vẫn phải để người học biết. Mở Nhịp ở mục Báo thức, nơi có dòng lỗi và nút thử lại.
        if (kind === 'lich') D.openApp('bao-thuc');
        throw new Stop('loi', `Không hiện được cửa sổ báo thức: ${(shown && shown.why) || 'không rõ'}`);
      }
      log(`Đã hiện cửa sổ (${shown.kind || '?'})${silent ? ', im tiếng' : ''}, báo lại ${snoozed}/${maxSnooze}.`);
      let held = false;
      let calmed = false;
      let deadline = now() + lib.AUTO_REPEAT_MS;
      // Có nhạc thì hết nhạc là bóng lời thu lại (cửa sổ báo 'nhac-xong'; thêm một mốc dự phòng phòng khi không có tin)
      let calmAt = !silent && view.tune ? now() + (MUSIC_SEC + 3) * 1000 : Infinity;
      const calm = () => {
        if (calmed) return;
        calmed = true;
        calmAt = Infinity;
        win.send({ c: 'nhac', tat: true });
        win.send({ c: 'dang', dang: 'sleep' });
        win.send({ c: 'thu-gon' });
      };
      /** Chờ một loại sự kiện tối đa ms (bỏ qua các sự kiện khác). true khi thấy. */
      const waitFor = async (type, ms) => {
        const end = now() + ms;
        for (;;) {
          const left = end - now();
          if (left <= 0) return false;
          const e = await wait(left, { events: true });
          if (e === null) return false;
          if (e.type === type) return true;
        }
      };
      /** Bóng lời đổi câu, ẩn nút (cửa sổ sắp đóng hoặc đang chờ), linh vật đổi dáng. */
      const farewell = (cau, dang) => { win.send({ c: 'dang', dang }); win.send({ c: 'chu', cau, muon: '', nut: false }); };
      for (;;) {
        const ev = await wait(Math.max(0, Math.min(deadline, calmAt) - now()), { events: true });
        if (ev === null) {
          if (now() >= calmAt) { calm(); log('Hết nhạc: bóng lời thu lại, linh vật ngủ ở góc.'); continue; }
          if (held) throw new Stop('khong-bam', 'Không ai bấm tới hết 60 phút kể từ giờ hẹn');
          if (!autoDone) {
            autoDone = true;
            const at = hm(now() + cfg.snoozeMin * 60_000);
            win.send({ c: 'nhac', tat: true });
            farewell(TEXT.autoSnooze(at), 'snooze');
            log(`10 phút không ai bấm: tự báo lại lúc ${at}.`);
            await wait(CLOSE_MS);
            await win.close();
            await wait(cfg.snoozeMin * 60_000);
            await afterSnooze();
            continue ring;
          }
          held = true;
          calm();
          deadline = Math.max(now(), dueMs + lib.HOLD_MS);
          silent = true;
          log('Vẫn không ai bấm: linh vật ngủ im ở góc, giữ tới hết 60 phút kể từ giờ hẹn.');
          continue;
        }
        if (ev.type === 'nut') {
          if (ev.nut === 'hoc') {
            win.send({ c: 'doi-nhip', khop: NHIP_WINDOW.part, tru: NHIP_WINDOW.not });
            farewell(TEXT.opening, 'cheer');
            D.openApp('on-nhanh');
            const seen = await waitFor('nhip-hien', OPEN_WAIT_MS);
            log(seen ? 'Thấy cửa sổ Nhịp, đóng.' : `Chưa thấy cửa sổ Nhịp sau ${OPEN_WAIT_MS / 1000} giây, đóng.`);
            throw new Stop('hoc', snoozed ? `Sau ${snoozed} lần báo lại` : '');
          }
          if (ev.nut === 'cai-dat') {
            win.send({ c: 'doi-nhip', khop: NHIP_WINDOW.part, tru: NHIP_WINDOW.not });
            farewell(TEXT.opening, 'cheer');
            D.openApp('bao-thuc');
            await waitFor('nhip-hien', OPEN_WAIT_MS);
            throw new Stop('mo-cai-dat', 'Mở Cài đặt báo thức');
          }
          if (ev.nut === 'thoi') { skipRestOfDay(); farewell(TEXT.goodbye, 'snooze'); await wait(CLOSE_MS); throw new Stop('thoi'); }
          if (ev.nut === 'de-mai') { skipRestOfDay(); farewell(TEXT.goodbye, 'snooze'); await wait(CLOSE_MS); throw new Stop('het-bao-lai', `Đã báo lại ${snoozed} lần`); }
          if (ev.nut === 'bao-lai') {
            snoozed += 1;
            const phut = [5, 10, 15].includes(ev.phut) ? ev.phut : cfg.snoozeMin;
            const at = hm(now() + phut * 60_000);
            log(`Bấm Báo lại (${snoozed}/${maxSnooze}), ${phut} phút nữa.`);
            farewell(TEXT.autoSnooze(at), 'snooze');
            await wait(CLOSE_MS);
            await win.close();
            await wait(phut * 60_000);
            await afterSnooze();
            continue ring;
          }
          continue;
        }
        if (ev.type === 'dong') {
          if (ev.crash) throw new Stop('loi', `Cửa sổ báo thức tắt bất ngờ: ${ev.why || ''}`);
          throw new Stop('dong-cua-so', 'Đóng cửa sổ báo thức');
        }
        if (ev.type === 'tuong-tac' || ev.type === 'tat-nhac') { if (!held) deadline = now() + lib.AUTO_REPEAT_MS; continue; }
        if (ev.type === 'nhac-xong') { calm(); continue; }
        if (ev.type === 'nhac-loi') { soundNote = `Không phát được nhạc: ${ev.message || 'không rõ lý do'}`; log(soundNote); continue; }
        if (ev.type === 'loi') { log(`Cửa sổ báo lỗi ở "${ev.where || ''}": ${ev.message || ''}`); continue; }
      }
    }
  } catch (e) {
    outcome = e instanceof Stop ? e : new Stop('loi', `Lỗi bất ngờ: ${(e && e.stack) || e}`.slice(0, 600));
  } finally {
    off();
  }
  try { await win.close(); } catch (e) { log(`Đóng cửa sổ lỗi: ${e.message}`); }
  const detail = [outcome.detail, soundNote].filter(Boolean).join('. ').slice(0, 300);
  log(`Xong: ${outcome.result}${detail ? ` (${detail})` : ''}`);
  try { lib.appendLog(dataDir, row(outcome.result, detail)); } catch (e) { log(`Ghi nhật ký lỗi: ${e.message}`); }
  return { rang: true, result: outcome.result, detail };
}

// ---------- Tiến trình ----------

export function parseArgs(argv) {
  const out = { thu: false, con: false, data: '' };
  for (let i = 0; i < argv.length; i++) {
    const k = String(argv[i]);
    if (k === '--thu') out.thu = true;
    else if (k === '--con') out.con = true;
    else if (k === '--data') out.data = String(argv[++i] || '');
  }
  return out;
}

/** Mở Nhịp bằng trình mở (tools/launch.mjs --trang …), tách hẳn khỏi báo thức. */
export function launchNhip(trang, { root = ROOT, spawnFn = spawn, log = () => {} } = {}) {
  try {
    const c = spawnFn(process.execPath, [path.join(root, 'tools', 'launch.mjs'), '--trang', trang], { detached: true, stdio: 'ignore', windowsHide: true, cwd: os.tmpdir() });
    c.once?.('error', (e) => log(`Không chạy được trình mở Nhịp: ${e.message}`));
    c.unref?.();
    return true;
  } catch (e) {
    log(`Không chạy được trình mở Nhịp: ${e.message}`);
    return false;
  }
}

/**
 * Lượt hẹn đến sau gặp khoá còn tươi (lượt trước còn đang reo, hay giờ hẹn sát nhau) thì thoát: ghi một dòng 'bo-qua-dang-reo' để
 * mục "Gần đây" và "không có ghi chép" không báo nhầm là máy tắt. Chỉ lượt thật (lich); không có lần hẹn gần đây thì không ghi.
 */
export function noteLockBusy({ lib, dataDir, now = Date.now, reason = '' } = {}) {
  try {
    const t = now();
    const due = lib.lastDue(lib.readConfig(dataDir), t);
    if (!due || t - due.getTime() > lib.MAX_LATE_MS) return null;
    const row = { at: new Date(t).toISOString(), due: due.toISOString(), kind: 'lich', result: 'bo-qua-dang-reo', detail: String(reason).slice(0, 200) };
    lib.appendLog(dataDir, row);
    return row;
  } catch { return null; }
}

/** Tiến trình đầu: gọi chính nó với --con rồi thoát ngay. Trả mã thoát. */
export function forkChild(argv, { root = ROOT, spawnFn = spawn, log = () => {}, script = fileURLToPath(import.meta.url) } = {}) {
  try {
    const c = spawnFn(process.execPath, [script, '--con', ...argv.filter((a) => a !== '--con')], { detached: true, stdio: 'ignore', windowsHide: true, cwd: os.tmpdir() });
    c.once?.('error', (e) => log(`Không tách được tiến trình báo thức: ${e.message}`));
    c.unref?.();
    return 0;
  } catch (e) {
    log(`Không tách được tiến trình báo thức: ${e.message}`);
    return 1;
  }
}

async function runChild(a, { root = ROOT } = {}) {
  const dataDir = a.data ? path.resolve(a.data) : path.join(root, 'du-lieu');
  const log = makeLogger(dataDir);
  const guard = setTimeout(() => { log('Đồng hồ canh ngoài cùng: vòng reo bị kẹt quá giờ, ép thoát.'); process.exit(1); }, HARD_CAP_MS + 120_000);
  let win = null;
  try {
    const lib = await import(pathToFileURL(path.join(root, 'tools', 'lib', 'alarm.mjs')).href);
    let kind = a.thu ? 'thu' : 'lich';
    if (lib.takeTest(dataDir, Date.now())) kind = 'thu';
    const lock = await acquireLock({ dataDir, lockName: lib.LOCK_NAME, kind });
    if (!lock.ok) {
      log(lock.reason);
      if (kind === 'lich') noteLockBusy({ lib, dataDir, reason: lock.reason });
      return 0;
    }
    win = createWindowManager({ root, log });
    process.on('exit', () => { try { win.killNow(); } catch { /* bỏ */ } try { lock.release(); } catch { /* bỏ */ } });
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sig, () => { log(`Nhận ${sig}: dừng.`); win.shutdown().finally(() => { lock.release(); process.exit(0); }); });
    try {
      await ringCycle({
        lib, dataDir, kind, win, log, lock,
        now: () => Date.now(),
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        notifyState: () => win.notifyState(),
        openApp: (trang) => launchNhip(trang, { root, log }),
      });
    } finally {
      await win.shutdown().catch((e) => log(`Tắt cửa sổ lỗi: ${e.message}`));
      lock.release();
    }
    return 0;
  } catch (e) {
    log(`Lỗi không bắt được: ${(e && e.stack) || e}`);
    try { await win?.shutdown(); } catch { /* bỏ */ }
    return 1;
  } finally {
    clearTimeout(guard);
  }
}

export async function main(argv = process.argv.slice(2), opts = {}) {
  const a = parseArgs(argv);
  if (!a.con) return forkChild(argv, opts);
  return runChild(a, opts);
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]).toLowerCase() === real(fileURLToPath(import.meta.url)).toLowerCase()) {
  main().then((c) => { process.exit(c); }, () => { process.exit(1); });
}
