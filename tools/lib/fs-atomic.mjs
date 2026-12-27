/**
 * Đổi tên và ghi tệp nguyên tử an toàn trên Windows (thử lại khi tệp đích tạm bị khoá EBUSY/EPERM).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const SLEEP_BUF = new Int32Array(new SharedArrayBuffer(4));

function sleepSync(ms) {
  if (ms > 0) Atomics.wait(SLEEP_BUF, 0, 0, ms);
}

/**
 * Đổi tên nguyên tử; thử lại ngắn khi tệp đích tạm bị khoá trên Windows (EBUSY/EPERM).
 * Không thử lại khi đích là thư mục (Windows trả EPERM khi ghi đè thư mục).
 */
export function renameAtomicSync(src, dest, { retries = 4, delayMs = 40 } = {}) {
  let lastErr = null;
  for (let i = 0; i <= retries; i++) {
    try {
      fs.renameSync(src, dest);
      return;
    } catch (err) {
      lastErr = err;
      const code = err && err.code;
      const retryable = (code === 'EBUSY' || code === 'EPERM') && i < retries;
      if (!retryable) throw err;
      if (code === 'EPERM') {
        try { if (fs.lstatSync(dest).isDirectory()) throw err; } catch (e) { if (e === err) throw err; }
      }
      sleepSync(delayMs * (i + 1));
    }
  }
  throw lastErr;
}

/** Ghi qua tệp tạm ẩn cùng thư mục rồi đổi tên nguyên tử; lỗi thì xoá tệp tạm. */
export function writeAtomicSync(file, data, opts) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const base = path.basename(file).slice(0, 60);
  const tmp = path.join(dir, `.${base}.${crypto.randomBytes(8).toString('hex')}.part`);
  const writeOpts = typeof opts === 'string' ? { encoding: opts, flag: 'wx' } : { flag: 'wx', ...(opts || {}) };
  try {
    fs.writeFileSync(tmp, data, writeOpts);
    renameAtomicSync(tmp, file);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* bỏ qua */ }
    throw err;
  }
}
