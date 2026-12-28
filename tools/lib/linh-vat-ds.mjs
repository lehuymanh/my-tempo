/**
 * Nguồn duy nhất của danh sách linh vật (assets/linh-vat/danh-sach.json) và bản sinh danh-sach.js cho trình duyệt (TA.dsLinhVat, chạy cả file://).
 * Vào gói phát hành (báo thức cần); tools/linh-vat/ thì không.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const GOC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DS_JSON = path.join('assets', 'linh-vat', 'danh-sach.json');
export const DS_JS = path.join('assets', 'linh-vat', 'danh-sach.js');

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
  if (d.doi_ma && Object.keys(d.doi_ma).length) lines.push(`  "doi_ma": ${j1(d.doi_ma)},`);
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
