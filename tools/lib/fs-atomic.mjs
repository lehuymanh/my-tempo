/**
 * Đổi tên tệp nguyên tử có thử lại trên Windows khi tệp đích tạm bị khoá (EBUSY/EPERM).
 */
import fs from 'node:fs';

const SLEEP_BUF = new Int32Array(new SharedArrayBuffer(4));

function sleepSync(ms) {
  if (ms > 0) Atomics.wait(SLEEP_BUF, 0, 0, ms);
}

/**
 * Đổi tên nguyên tử một lần; thử lại ngắn khi tệp đích tạm bị khoá trên Windows (EBUSY/EPERM).
 * Không thử lại khi đích là thư mục (EPERM trên Windows khi ghi đè thư mục).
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
