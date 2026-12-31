/** Nạp script cổ điển js/core, js/domain vào `vm` Node kèm cache theo mtimeMs/cỡ (đối tượng khác realm, đừng dùng instanceof). */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from './content.mjs';

/** Tệp tối thiểu cho lõi chép chính tả (js/domain/dictation-engine.js chỉ cần namespace; utils để dùng chung TA.util). */
export const DICTATION_FILES = ['js/core/namespace.js', 'js/core/utils.js', 'js/domain/brit-am.js', 'js/domain/dictation-engine.js'];
/** Thêm bộ phân tích phụ đề (js/domain/subtitles.js dùng TA.dictation.splitSentences và PARAMS): lệnh dictation import, MCP. */
export const SUBTITLE_FILES = [...DICTATION_FILES, 'js/domain/subtitles.js'];

const cache = new Map(); // khoá (gốc + danh sách) → { stamp, TA }

/** Dấu "có đổi không" của danh sách tệp: mtimeMs và cỡ từng tệp. Tệp thiếu thì '-' (nạp sẽ báo LoaderError rõ ràng). */
function stampOf(root, files) {
  return files.map((f) => {
    try { const st = fs.statSync(path.join(root, ...f.split('/'))); return `${st.mtimeMs}:${st.size}`; } catch { return '-'; }
  }).join('|');
}

/** Lỗi khi thiếu tệp của ứng dụng (vd. bản sao rút gọn chỉ có tools/): báo rõ thay vì ném ENOENT. */
export class LoaderError extends Error {}

export function loadDomain(files = DICTATION_FILES, { root = ROOT, globals = {} } = {}) {
  const key = `${root}\n${files.join('\n')}`;
  const cacheable = !Object.keys(globals).length;
  // Dấu tính TRƯỚC khi đọc tệp: tệp đổi giữa chừng thì lần gọi sau thấy dấu khác và nạp lại (không bao giờ bỏ sót)
  const stamp = cacheable ? stampOf(root, files) : '';
  const hit = cacheable ? cache.get(key) : null;
  if (hit && hit.stamp === stamp) return hit.TA;
  const window = { addEventListener() {}, removeEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { hash: '', protocol: 'file:' },
    ...globals,
  });
  for (const f of files) {
    const abs = path.join(root, ...f.split('/'));
    let src;
    try { src = fs.readFileSync(abs, 'utf8'); } catch (e) {
      throw new LoaderError(`thiếu ${f} (${e.code || e.message}): lệnh này dùng mã của ứng dụng, cần chạy trong thư mục dự án đầy đủ (có js/)`);
    }
    vm.runInContext(src, ctx, { filename: f });
  }
  const TA = window.TA;
  if (cacheable) cache.set(key, { stamp, TA });
  return TA;
}

/** Sao chép sâu một giá trị từ ngữ cảnh vm sang đối tượng Node thường (để ghi JSON, so sánh deepEqual). */
export const plain = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
