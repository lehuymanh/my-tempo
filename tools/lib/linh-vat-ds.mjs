/**
 * Danh sách linh vật: nguồn duy nhất là assets/linh-vat/danh-sach.json (mã, tên, loài, tả, nhạc, tiếng kêu, kiểu, nhãn trợ năng,
 * người/công cụ vẽ, giấy phép; và tám bản nhạc). assets/linh-vat/danh-sach.js là bản sinh từ đó cho trình duyệt
 * (script cổ điển `TA.dsLinhVat`, chạy được ở file://, nạp trước mọi mã dùng danh sách).
 *
 * Mọi nơi trong mã Node đọc danh sách ở đây (tools/lib/alarm.mjs, tools/lib/alarm-window.mjs, tools/linh-vat-khung.py qua JSON,
 * tools/linh-vat.mjs). Không nơi nào chép tay danh sách mã. Tệp này vào gói phát hành (báo thức cần nó); bộ công cụ tạo linh vật
 * ở tools/linh-vat/ thì không.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const GOC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DS_JSON = path.join('assets', 'linh-vat', 'danh-sach.json');
export const DS_JS = path.join('assets', 'linh-vat', 'danh-sach.js');

/** Hai kiểu: "rieng" (vẽ tay, mỗi con một bộ class và keyframes) và "xuong" (sinh từ mô tả bằng tools/linh-vat.mjs). */
export const KIEU = Object.freeze(['rieng', 'xuong']);

/** Đọc danh sách (JSON) từ gốc `goc`. Ném lỗi có chữ nếu thiếu hoặc hỏng. */
export function docDs(goc = GOC) {
  const f = path.join(goc, DS_JSON);
  let j;
  try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { throw new Error(`không đọc được ${DS_JSON} ở ${goc}: ${e.message}`); }
  if (!j || !Array.isArray(j.con) || !Array.isArray(j.nhac)) throw new Error(`${DS_JSON}: thiếu "con" hoặc "nhac"`);
  return j;
}

let cache = null;
/** Bản đã nạp một lần cho kho này (đủ cho tiến trình ngắn của báo thức và máy chủ). */
export function ds() {
  if (!cache) cache = docDs(GOC);
  return cache;
}
export const maCon = (d = ds()) => d.con.map((c) => c.ma);
export const maNhac = (d = ds()) => d.nhac.map((n) => n.ma);

const j1 = (o) => JSON.stringify(o);

/** JSON gọn: mỗi con, mỗi bản nhạc một dòng (khác biệt trong git đọc được, sinh lại đúng từng byte). */
export function dinhDangDs(d) {
  const lines = [];
  lines.push('{');
  lines.push(`  "v": ${j1(d.v ?? 1)},`);
  lines.push('  "nhac": [');
  lines.push(d.nhac.map((n) => `    ${j1(n)}`).join(',\n'));
  lines.push('  ],');
  lines.push(`  "tieng_phu": ${j1(d.tieng_phu || [])},`);
  lines.push('  "con": [');
  lines.push(d.con.map((c) => `    ${j1(c)}`).join(',\n'));
  lines.push('  ]');
  lines.push('}');
  return `${lines.join('\n')}\n`;
}

/** Bản trình duyệt: `TA.dsLinhVat` (đóng băng ở js/domain/linh-vat.js). */
export function sinhDsJs(d) {
  return `/* TỰ SINH bởi tools/linh-vat.mjs từ assets/linh-vat/danh-sach.json — KHÔNG SỬA TAY. Script cổ điển, nạp trước js/core/store.js. */\n`
    + `(window.TA = window.TA || {}).dsLinhVat = ${JSON.stringify(d)};\n`;
}

/** Ghi cả hai tệp (JSON gọn và .js) vào gốc `goc`. */
export function ghiDs(goc, d) {
  fs.mkdirSync(path.join(goc, 'assets', 'linh-vat'), { recursive: true });
  fs.writeFileSync(path.join(goc, DS_JSON), dinhDangDs(d));
  fs.writeFileSync(path.join(goc, DS_JS), sinhDsJs(d));
}
