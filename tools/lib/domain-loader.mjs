/**
 * Nạp các script cổ điển của ứng dụng (js/core, js/domain: IIFE tự đăng ký vào window.TA) vào một ngữ cảnh `vm` của Node,
 * để công cụ dòng lệnh dùng CHÍNH mã của ứng dụng thay vì chép lại (như loadApp trong tools/test.mjs).
 *
 *   const TA = loadDomain();                               // lõi chép chính tả: TA.dictation
 *   const TA = loadDomain(['js/core/namespace.js', …]);    // tệp khác, theo đúng thứ tự trong index.html
 *
 * Kết quả trả về là đối tượng của ngữ cảnh vm: mảng, đối tượng khác "realm" với Node nên đừng dùng instanceof; khi cần
 * ghi ra tệp thì JSON.parse(JSON.stringify(x)).
 *
 * Bộ đệm theo gốc dự án + danh sách tệp + dấu của từng tệp (mtimeMs và cỡ, một lần fs.statSync mỗi tệp mỗi lần gọi):
 * không tệp nào đổi thì mọi lần gọi trả CÙNG một đối tượng (không nạp lại, không làm chậm test); có tệp js/ được sửa thì
 * lần gọi kế tiếp nạp lại và trả đối tượng mới. Nhờ vậy máy chủ chạy lâu (MCP, Nhip.cmd) thấy mã ứng dụng mới mà không
 * cần khởi động lại; nơi còn giữ đối tượng cũ vẫn dùng mã cũ cho tới lần gọi sau. Hạn chế: hệ tệp có độ chia thời gian
 * thô (FAT: 2 giây) mà tệp được sửa không đổi cỡ trong khoảng đó thì chưa thấy; lúc ấy khởi động lại là đủ.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from './content.mjs';

/** Tệp tối thiểu cho lõi chép chính tả (js/domain/dictation-engine.js chỉ cần namespace; utils để dùng chung TA.util). */
export const DICTATION_FILES = ['js/core/namespace.js', 'js/core/utils.js', 'js/domain/dictation-engine.js'];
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
