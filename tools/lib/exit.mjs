/**
 * "Thoát Nhịp": sao lưu bắt buộc rồi mới tắt máy chủ (POST /api/exit, GET /api/exit). Tách khỏi server.mjs để gọn và test riêng.
 *
 *   createExit({ h, dataDir, root, engine, aiCompose, aiFind, broadcast, endClients, onShutdown, closeWindows, log, delayMs, graceMs })
 *     → { status(), run({ force }), sealed() }
 *
 * status(): { busy: { engine, ai } } (cùng cách nhận biết bận với watchIdle của --tu-tat).
 * run({ force }): MỘT lượt duy nhất cho mọi lời gọi (hai lần bấm, hai cửa sổ cùng bấm trả cùng một kết quả):
 *   1. báo mọi cửa sổ qua SSE 'exiting', rồi chờ graceMs (400 ms) để mọi cửa sổ (cả cửa sổ ở trình duyệt/hồ sơ khác không nối
 *      được BroadcastChannel) lưu nốt phần đang gõ qua /api/tx;
 *   2. sao lưu: CSDL Nhịp, CSDL Nói & Viết (nếu có) vào du-lieu/sao-luu/ (bản "lúc thoát", giữ 14 bản mỗi loại, KHÔNG ghi đè bản
 *      hằng ngày), và thư mục đồng bộ đám mây nếu đã đặt (runCloudBackup force);
 *   3. phần trên máy hỏng (và không force) → KHÔNG tắt: { status: 500, body: { ok: false, failed: [{ part, error }], error } }, báo
 *      SSE 'exit-failed'; chỉ phần đám mây hỏng thì vẫn tắt, nói rõ trong kết quả;
 *   4. xong: sealed() = true: /api/health trả 503 (exiting) và /api/tx, /api/import bị từ chối 503 cho tới lúc tắt (bản "lúc thoát"
 *      không bị lệch với CSDL, nút "Mở lại Nhịp" không nhầm máy chủ sắp tắt là còn sống); SSE 'bye' (giờ sao lưu, tệp ở đâu, tiêu đề cửa sổ có mã ngẫu nhiên), trả lời, rồi sau delayMs đóng cửa sổ ứng dụng
 *      (Windows: closeWindows(title)) và gọi onShutdown('thoat') (đường tắt máy chủ sẵn có).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { backupTo, isEmpty, localISO } from './db.mjs';
import { renameAtomicSync } from './fs-atomic.mjs';
import { readSyncConfig, runCloudBackup, backupErrorReason, vacuumSqliteFile } from './cloud-backup.mjs';
import { startPs } from './ps.mjs';
import { clearTransient } from './alarm.mjs';

export const KEEP = 14;
const MAIN_RE = /^nhip-luc-thoat-\d{4}-\d{2}-\d{2}-\d{6}(?:-\d+)?\.db$/;
const SW_RE = /^noi-viet-luc-thoat-\d{4}-\d{2}-\d{2}-\d{6}(?:-\d+)?\.sqlite3$/;

/**
 * PowerShell 5.1 (C# 5: không `$""`, `?.`, thân hàm biểu thức): tìm cửa sổ cấp cao có tiêu đề ĐÚNG BẰNG $env:NHIP_CLOSE_TITLE
 * (so cả chuỗi: cửa sổ ứng dụng --app có tiêu đề đúng bằng tên trang, thẻ trong trình duyệt thường có thêm đuôi " - Edge" nên không khớp)
 * rồi gửi WM_CLOSE (0x0010). Dò tối đa 12 giây, gửi một lần.
 */
export const CLOSE_WINDOWS_PS = `
$ErrorActionPreference = 'Stop'
$src = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class NhipWin {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll")] static extern int GetWindowTextLengthW(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr w, IntPtr l);
  public static int CloseByTitle(string title) {
    List<IntPtr> hits = new List<IntPtr>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      int n = GetWindowTextLengthW(h);
      if (n != title.Length) return true;
      StringBuilder sb = new StringBuilder(n + 2);
      GetWindowTextW(h, sb, n + 2);
      if (String.Equals(sb.ToString(), title, StringComparison.Ordinal)) hits.Add(h);
      return true;
    }, IntPtr.Zero);
    foreach (IntPtr h in hits) PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero);
    return hits.Count;
  }
}
'@
Add-Type -TypeDefinition $src
$title = $env:NHIP_CLOSE_TITLE
if (-not $title) { exit 0 }
$deadline = (Get-Date).AddSeconds(12)
while ((Get-Date) -lt $deadline) {
  $n = [NhipWin]::CloseByTitle($title)
  if ($n -gt 0) { Start-Sleep -Milliseconds 500; break }
  Start-Sleep -Milliseconds 300
}
`;

/**
 * Đóng cửa sổ ứng dụng Nhịp có tiêu đề đúng `title` (chỉ Windows; nơi khác trả false và màn "Nhịp đã tắt" hướng dẫn tự đóng).
 * PowerShell chạy tách rời nên sống tiếp sau khi máy chủ thoát. Hỏng thì thôi.
 */
export function closeAppWindows(title, { platform = process.platform, start = startPs, log = () => {} } = {}) {
  if (platform !== 'win32' || !title) return false;
  try {
    const child = start(CLOSE_WINDOWS_PS, { env: { NHIP_CLOSE_TITLE: title }, detached: true, stdio: 'ignore' });
    if (child && typeof child.unref === 'function') child.unref();
    if (child && typeof child.on === 'function') child.on('error', () => {});
    return true;
  } catch (err) {
    log(`[nhip] không đóng được cửa sổ ứng dụng: ${err.message}`);
    return false;
  }
}

export function createExit({ h, dataDir, root, engine = null, aiCompose = null, aiFind = null, broadcast = () => {}, endClients = () => {},
  onShutdown = null, closeWindows = closeAppWindows, log = console.log, delayMs = 700, graceMs = 400, now = () => new Date() } = {}) {
  const backupDir = path.join(dataDir, 'sao-luu');
  let pending = null;
  let done = null;
  let sealed = false;

  /** Đường dẫn để hiện cho người học: tương đối với thư mục dự án; dữ liệu đặt ngoài dự án thì tính từ tên thư mục dữ liệu. */
  const shown = (p) => {
    const rel = path.relative(root, p);
    const out = rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : path.join(path.basename(dataDir), path.relative(dataDir, p));
    return out.split(path.sep).join('/');
  };
  const stamp = (d) => `${localISO(d)}-${d.toTimeString().slice(0, 8).replace(/:/g, '')}`;
  const free = (dir, base, ext) => {
    let dest = path.join(dir, `${base}${ext}`);
    for (let i = 2; fs.existsSync(dest); i++) dest = path.join(dir, `${base}-${i}${ext}`);
    return dest;
  };
  function rotate(re) {
    try {
      const old = fs.readdirSync(backupDir).filter((f) => re.test(f)).sort();
      for (const f of old.slice(0, Math.max(0, old.length - KEEP))) fs.rmSync(path.join(backupDir, f), { force: true });
    } catch (err) { log(`[nhip] không dọn được bản sao lưu cũ: ${err.message}`); }
  }

  /** Lý do dễ hiểu; thư mục sao lưu bị tệp thường chiếm chỗ (EEXIST, ENOTDIR) thì nói thẳng. */
  const reasonOf = (err) => (['EEXIST', 'ENOTDIR'].includes(String(err && err.code))
    ? 'thư mục du-lieu/sao-luu đang bị một tệp cùng tên chiếm chỗ, hãy đổi tên hay xoá tệp đó'
    : backupErrorReason(err));

  async function busyNow() {
    let eng = false;
    try { eng = !!(engine && typeof engine.busy === 'function' && await engine.busy()); } catch { eng = false; }
    const ai = [aiCompose, aiFind].some((x) => x && typeof x.busy === 'function' && x.busy());
    return { engine: eng, ai };
  }

  /** Sao lưu mọi phần. Trả { files, failed, cloud, empty }; không ném. */
  function backupAll(at) {
    const out = { files: [], failed: [], cloud: { state: 'none' }, empty: false };
    const tag = stamp(at);
    let any = false;
    // 1. CSDL Nhịp
    try {
      if (!isEmpty(h)) {
        any = true;
        const dest = free(backupDir, `nhip-luc-thoat-${tag}`, '.db');
        backupTo(h, dest);
        rotate(MAIN_RE);
        out.files.push({ label: 'Dữ liệu học', path: shown(dest) });
      }
    } catch (err) {
      log(`[nhip] sao lưu lúc thoát (Nhịp) lỗi: ${err.message}`);
      out.failed.push({ part: 'nhip', label: 'Dữ liệu học', error: reasonOf(err) });
    }
    // 2. CSDL Nói & Viết (cùng cách VACUUM INTO của sao lưu đồng bộ; engine có thể đang mở, VACUUM INTO chỉ đọc)
    const swSrc = path.join(dataDir, 'noi-viet', 'toeic.sqlite3');
    if (fs.existsSync(swSrc)) {
      any = true;
      let tmp = null;
      try {
        fs.mkdirSync(backupDir, { recursive: true });
        tmp = path.join(backupDir, `.${crypto.randomBytes(6).toString('hex')}.tmp`);
        const dest = free(backupDir, `noi-viet-luc-thoat-${tag}`, '.sqlite3');
        if (vacuumSqliteFile(swSrc, tmp, log)) {
          renameAtomicSync(tmp, dest);
          tmp = null;
          rotate(SW_RE);
          out.files.push({ label: 'Bài Nói & Viết', path: shown(dest) });
        } else out.failed.push({ part: 'noi-viet', label: 'Bài Nói & Viết', error: 'tệp dữ liệu Nói & Viết không đọc được' });
      } catch (err) {
        log(`[nhip] sao lưu lúc thoát (Nói & Viết) lỗi: ${err.message}`);
        out.failed.push({ part: 'noi-viet', label: 'Bài Nói & Viết', error: reasonOf(err) });
      } finally {
        if (tmp) fs.rmSync(tmp, { force: true });
      }
    }
    out.empty = !any;
    // 3. Thư mục đồng bộ đám mây (nếu đã đặt)
    try {
      const cfg = readSyncConfig(dataDir);
      if (cfg.dir) {
        const r = runCloudBackup({ h, dataDir, root, config: cfg, force: true, log });
        const name = path.basename(String(r.dir || cfg.dir).replace(/[\\/]+$/, '')) || 'thư mục đồng bộ';
        out.cloud = r.ok ? { state: 'ok', dirName: name, files: r.files || [] } : { state: 'error', dirName: name, error: r.error || 'không ghi được' };
      }
    } catch (err) {
      out.cloud = { state: 'error', dirName: '', error: backupErrorReason(err) };
    }
    return out;
  }

  const failText = (failed) => {
    const errors = [...new Set(failed.map((f) => f.error))];
    return `Chưa sao lưu được ${failed.map((f) => f.label.replace(/^D/, 'd').replace(/^B/, 'b')).join(' và ')}: ${errors.join('; ')}. Nhịp chưa tắt, dữ liệu vẫn nguyên.`;
  };

  async function execute(force) {
    const at = now();
    broadcast('exiting', { at: at.toISOString() });
    if (graceMs > 0) await new Promise((r) => setTimeout(r, graceMs));
    const r = backupAll(at);
    if (r.failed.length && !force) {
      broadcast('exit-failed', { failed: r.failed });
      return { status: 500, body: { ok: false, error: failText(r.failed), failed: r.failed, cloud: r.cloud } };
    }
    const title = `Nhịp đã tắt · ${crypto.randomBytes(5).toString('hex')}`;
    const body = { ok: true, at: at.toISOString(), title, files: r.files, cloud: r.cloud, empty: r.empty, skipped: r.failed };
    done = { status: 200, body };
    sealed = true;
    // Phiên vừa đóng không còn đang thi hay đang học: xoá tin "bận", "đang học" để lịch Windows kế tiếp không bị im oan
    try { clearTransient(dataDir); } catch { /* bỏ */ }
    broadcast('bye', body);
    setTimeout(() => endClients(), 50).unref?.();
    // Chờ các cửa sổ nhận 'bye' và đặt tiêu đề rồi mới tìm cửa sổ để đóng và tắt máy chủ
    const t = setTimeout(() => {
      try { closeWindows(title, { log }); } catch { /* hỏng thì thôi: màn "Nhịp đã tắt" vẫn hướng dẫn */ }
      if (typeof onShutdown === 'function') onShutdown('thoat');
    }, delayMs);
    t.unref?.();
    return done;
  }

  return {
    /** Đã chốt sao lưu thành công, chỉ còn chờ tắt: không nhận ghi nữa. */
    sealed: () => sealed,
    async status() { return { ok: true, busy: await busyNow(), exiting: !!(pending || done) }; },
    run({ force = false } = {}) {
      if (done) return Promise.resolve(done);
      if (pending) return pending;
      pending = execute(!!force).finally(() => { pending = null; });
      return pending;
    },
  };
}
