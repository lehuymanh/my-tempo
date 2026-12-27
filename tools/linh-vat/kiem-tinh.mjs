/**
 * Cổng nghiệm thu, phần tĩnh (không cần trình duyệt): đọc tệp hình và CSS của một con rồi kiểm
 *   an toàn (không script, on…=, liên kết ngoài, @import, url() trong CSS; chỉ tham chiếu #id trong SVG),
 *   tiền tố (id, class gốc, mọi bộ chọn, keyframes theo mã), dung lượng, đủ dáng (bộ chọn data-s phủ mọi dáng), đủ lớp, nhãn trợ năng,
 *   khớp danh sách và tệp đi kèm, và với con xuong: sinh lại đúng từng byte từ mô tả, ring chạy theo --b, hop 0,52 giây.
 * Mỗi kiểm trả { id, ten, ok, mot, canh? }. canh: true = chỉ cảnh báo, không làm hỏng cổng.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { DANG } from './xuong.mjs';
import { kiemMoTa } from './luoc-do.mjs';
import { sinhHinh } from './sinh.mjs';

export const GIOI_HAN = Object.freeze({ js: 48 * 1024, css: 40 * 1024, tong: 80 * 1024 });

const doc = (f) => fs.readFileSync(f, 'utf8');

/** Tách chuỗi SVG từ tệp .js (script cổ điển): chạy trong vm với window giả, như trình duyệt. */
export function docSvg(file, ma) {
  const w = { TA: {} };
  vm.runInNewContext(doc(file), { window: w }, { filename: file, timeout: 2000 });
  const s = w.TA.hinhLinhVat && w.TA.hinhLinhVat[ma];
  return typeof s === 'string' ? s : null;
}

/** Bóc các khối của CSS: [{ chon: [..], noidung, atRule? }] ở cấp cao nhất, đi vào @media. */
export function phanTichCss(css) {
  const s = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = []; const keyframes = [];
  const quet = (str) => {
    let i = 0;
    while (i < str.length) {
      const j = str.indexOf('{', i);
      if (j < 0) break;
      const head = str.slice(i, j).trim();
      let depth = 1; let k = j + 1;
      while (k < str.length && depth) { if (str[k] === '{') depth += 1; else if (str[k] === '}') depth -= 1; k += 1; }
      const body = str.slice(j + 1, k - 1);
      if (/^@keyframes\b/i.test(head)) keyframes.push({ ten: head.replace(/^@keyframes\s+/i, '').trim(), body });
      else if (/^@(media|supports)\b/i.test(head)) quet(body);
      else if (head.startsWith('@')) rules.push({ at: head, chon: [], body });
      else rules.push({ chon: tachChon(head), body });
      i = k;
    }
  };
  quet(s);
  return { rules, keyframes };
}

function tachChon(h) {
  const out = []; let cur = ''; let d = 0;
  for (const c of h) {
    if (c === '(' || c === '[') d += 1; else if (c === ')' || c === ']') d -= 1;
    if (c === ',' && d === 0) { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Bộ chọn [data-s…] phủ những dáng nào. */
export function dangPhu(chons) {
  const phu = new Set();
  const re = /\[data-s\s*([\^$*~|]?)=\s*["']?([\w-]*)["']?\s*\]/g;
  for (const c of chons) {
    let m;
    while ((m = re.exec(c)) !== null) {
      for (const p of DANG) {
        const op = m[1]; const v = m[2];
        if ((op === '' && p === v) || (op === '~' && p === v) || (op === '^' && p.startsWith(v)) || (op === '$' && p.endsWith(v)) || (op === '*' && p.includes(v))) phu.add(p);
      }
    }
  }
  return phu;
}

const kt = (id, ten, ok, mot, canh = false) => ({ id, ten, ok, mot, canh });

/**
 * Kiểm tĩnh một con. goc: thư mục gốc chứa assets/linh-vat; con: mục trong danh-sach.json; ds: toàn danh sách.
 */
export function kiemTinh(goc, con, ds) {
  const ma = con.ma;
  const dir = path.join(goc, 'assets', 'linh-vat');
  const R = [];
  const fJs = path.join(dir, 'hinh', `${ma}.js`); const fCss = path.join(dir, 'hinh', `${ma}.css`);
  const co = fs.existsSync(fJs) && fs.existsSync(fCss);
  R.push(kt('tep', 'có tệp hình .js và .css', co, co ? `hinh/${ma}.js, hinh/${ma}.css` : `thiếu assets/linh-vat/hinh/${ma}.js hoặc .css`));
  if (!co) return R;
  let svg = null;
  try { svg = docSvg(fJs, ma); } catch (e) { R.push(kt('doc', 'đọc được hình', false, `chạy tệp .js lỗi: ${e.message}`)); return R; }
  if (!svg) { R.push(kt('doc', 'đọc được hình', false, `tệp .js không đặt TA.hinhLinhVat["${ma}"] thành chuỗi SVG`)); return R; }
  const css = doc(fCss); const js = doc(fJs);

  // --- an toàn
  const xau = [];
  if (/<script/i.test(svg)) xau.push('có <script>');
  if (/\son[a-z]+\s*=/i.test(svg)) xau.push('có thuộc tính sự kiện on…=');
  if (/<(foreignObject|iframe|object|embed|image|a|style|link|meta|animate|set)\b/i.test(svg)) xau.push('có thẻ không được phép (foreignObject, iframe, image, a, style…)');
  for (const m of svg.matchAll(/\b(?:xlink:)?href\s*=\s*"([^"]*)"/gi)) if (!m[1].startsWith('#')) xau.push(`liên kết ngoài href="${m[1].slice(0, 40)}"`);
  for (const m of svg.matchAll(/url\(\s*([^)]*)\)/gi)) if (!/^["']?#/.test(m[1].trim())) xau.push(`url(${m[1].slice(0, 30)}) không phải tham chiếu nội bộ`);
  if (/javascript:|data:|&#|<!\[CDATA|<!--/i.test(svg)) xau.push('có javascript:, data:, thực thể hay CDATA');
  if (/@import/i.test(css)) xau.push('CSS có @import');
  if (/url\s*\(/i.test(css)) xau.push('CSS có url()');
  if (/expression\s*\(|javascript:|behavior\s*:|-moz-binding/i.test(css)) xau.push('CSS có expression(), javascript:, behavior');
  if (/<\/?[a-z]/i.test(css)) xau.push('CSS chứa thẻ HTML');
  if (/\b(?:eval|document\.|fetch\(|XMLHttpRequest|import\()/.test(js.replace(/window\.TA\.hinhLinhVat/g, ''))) xau.push('tệp .js có mã động (eval, document, fetch…)');
  R.push(kt('an_toan', 'không script, on…=, liên kết ngoài, @import, url()', !xau.length, xau.length ? xau.join('; ') : 'sạch'));

  // --- tiền tố
  const sai = [];
  const rootCls = /<svg\b[^>]*\bclass="([^"]*)"/.exec(svg);
  if (!rootCls || !rootCls[1].split(/\s+/).includes(ma) || !rootCls[1].split(/\s+/).includes('thu')) sai.push(`<svg> phải có class "thu ${ma}"`);
  const ids = [...svg.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]);
  for (const id of ids) if (!id.startsWith(`${ma}-`)) sai.push(`id "${id}" thiếu tiền tố "${ma}-"`);
  const idSet = new Set(ids);
  for (const m of svg.matchAll(/(?:href\s*=\s*"|url\(\s*["']?)#([^"')]+)/g)) if (!idSet.has(m[1])) sai.push(`tham chiếu #${m[1]} không có id`);
  const pc = phanTichCss(css);
  const re = new RegExp(`^\\.${ma}(?![\\w-])`);
  const chons = pc.rules.flatMap((r) => r.chon);
  for (const r of pc.rules) if (r.at) sai.push(`at-rule lạ "${r.at.slice(0, 30)}"`);
  for (const c of chons) if (!re.test(c)) sai.push(`bộ chọn "${c.slice(0, 50)}" không bắt đầu bằng .${ma}`);
  for (const k of pc.keyframes) if (!k.ten.startsWith(`${ma}-`)) sai.push(`@keyframes ${k.ten} thiếu tiền tố "${ma}-"`);
  const kfTen = new Set(pc.keyframes.map((k) => k.ten));
  for (const m of css.matchAll(/animation(?:-name)?\s*:\s*([^;}]*)/g)) {
    for (const tok of m[1].split(/[\s,]+/)) if (tok.startsWith(`${ma}-`) && !kfTen.has(tok)) sai.push(`animation dùng ${tok} nhưng không có @keyframes`);
  }
  R.push(kt('tien_to', `id, class gốc, bộ chọn, keyframes mang tiền tố "${ma}"`, !sai.length, sai.length ? [...new Set(sai)].slice(0, 6).join('; ') : `${ids.length} id, ${chons.length} bộ chọn, ${pc.keyframes.length} keyframes`));

  // --- dung lượng
  const b = { js: Buffer.byteLength(js), css: Buffer.byteLength(css) };
  const dl = b.js <= GIOI_HAN.js && b.css <= GIOI_HAN.css && b.js + b.css <= GIOI_HAN.tong;
  R.push(kt('dung_luong', `dung lượng .js ≤ ${GIOI_HAN.js >> 10} KB, .css ≤ ${GIOI_HAN.css >> 10} KB`, dl, `${(b.js / 1024).toFixed(1)} KB + ${(b.css / 1024).toFixed(1)} KB`));

  // --- đủ dáng, đủ lớp, nhãn
  const phu = dangPhu(chons);
  const dangThieu = DANG.filter((p) => !phu.has(p) && !(p === 'idle' && /data-s="idle"/.test(svg)));
  R.push(kt('du_dang', `bộ chọn [data-s] phủ đủ ${DANG.length} dáng`, !dangThieu.length && /data-s="idle"/.test(svg), dangThieu.length ? `thiếu dáng: ${dangThieu.join(', ')}` : `${DANG.join(', ')}; <svg data-s="idle">`));
  const lop = [];
  if (!/\bclass="canh"/.test(svg)) lop.push('thiếu <g class="canh">');
  if (!/\bclass="con"/.test(svg)) lop.push('thiếu <g class="con">');
  if (con.kieu === 'xuong' && !/\bclass="che"/.test(svg)) lop.push('thiếu <g class="che">');
  if (!/viewBox="0 0 400 400"/.test(svg)) lop.push('viewBox phải là "0 0 400 400"');
  R.push(kt('du_lop', 'đủ lớp .canh, .con (và .che với con xuong), viewBox 400 × 400', !lop.length, lop.length ? lop.join('; ') : 'canh, con' + (/\bclass="che"/.test(svg) ? ', che' : '')));
  const al = /\brole="img"/.test(svg) ? (/\baria-label="([^"]*)"/.exec(svg) || [])[1] : null;
  const alOk = al && al.length >= 4 && con.nhan && al.replace(/&quot;/g, '"') === con.nhan;
  R.push(kt('nhan', 'nhãn trợ năng (role="img" và aria-label khớp danh-sach.json)', !!alOk, alOk ? `"${al}"` : al ? `aria-label "${al}" khác "nhan" trong danh-sach.json ("${con.nhan}")` : 'thiếu role="img" hoặc aria-label'));

  // --- danh sách và tệp đi kèm
  const kem = [];
  if (!ds.nhac.some((n) => n.ma === con.nhac)) kem.push(`nhạc "${con.nhac}" không có`);
  else if (!fs.existsSync(path.join(dir, 'nhac', `${con.nhac}.mp3`)) && goc === path.resolve(goc) && fs.existsSync(path.join(dir, 'nhac'))) kem.push(`thiếu nhac/${con.nhac}.mp3`);
  if (!con.keu || !fs.existsSync(path.join(dir, 'keu', con.keu))) kem.push(`thiếu tiếng kêu keu/${con.keu}`);
  if (!['rieng', 'xuong'].includes(con.kieu)) kem.push(`kieu "${con.kieu}" phải là rieng hoặc xuong`);
  for (const k of ['ten', 'loai', 'ta', 'nhan', 've', 'giay_phep']) if (!con[k]) kem.push(`thiếu "${k}"`);
  R.push(kt('danh_sach', 'có trong danh-sach.json đủ trường; nhạc, tiếng kêu có thật', !kem.length, kem.length ? kem.join('; ') : `nhạc ${con.nhac}, tiếng ${con.keu}`));

  // --- chỉ với con xuong
  if (con.kieu === 'xuong') {
    const fm = path.join(dir, 'mo-ta', `${ma}.json`);
    let khop = false; let mot = `thiếu mo-ta/${ma}.json`;
    if (fs.existsSync(fm)) {
      try {
        const raw = JSON.parse(doc(fm));
        const r = kiemMoTa(raw, { nhac: ds.nhac.map((n) => n.ma), con: ds.con.map((c) => c.ma), keuCo: ds.con.map((c) => c.ma), choGhiDe: true });
        if (r.loi.length) mot = `mô tả không còn hợp lệ: ${r.loi[0].chu}`;
        else {
          const h = sinhHinh(r.mt);
          khop = h.js === js && h.css === css;
          mot = khop ? 'sinh lại từ mo-ta cho ra đúng từng byte' : 'tệp hình khác bản sinh lại từ mo-ta (đã sửa tay hoặc bộ dựng đổi): chạy lại `node tools/linh-vat.mjs tao`';
        }
      } catch (e) { mot = `đọc mô tả lỗi: ${e.message}`; }
    }
    R.push(kt('sinh_lai', 'sinh lại đúng từng byte từ mô tả', khop, mot));
    const ring = pc.rules.filter((r) => r.chon.some((c) => /\[data-s=ring\]/.test(c)) && /animation\s*:/.test(r.body));
    const lech = [];
    for (const r of ring) {
      const a = /animation\s*:\s*([^;}]*)/.exec(r.body)[1];
      for (const part of a.split(/,(?![^()]*\))/)) if (!/var\(--b/.test(part)) lech.push(part.trim().slice(0, 40));
    }
    R.push(kt('ring_theo_phach', 'dáng ring chạy theo phách: mọi hoạt ảnh dùng --b', !lech.length && ring.length > 0, lech.length ? `không theo --b: ${lech.slice(0, 3).join(' | ')}` : `${ring.length} hoạt ảnh`));
    const hop = pc.rules.filter((r) => r.chon.some((c) => /\[data-s=hop\]/.test(c)) && /animation\s*:/.test(r.body));
    const hl = [];
    for (const r of hop) { const a = /animation\s*:\s*([^;}]*)/.exec(r.body)[1]; if (!/(^|\s)\.52s(\s|$)/.test(a)) hl.push(a.slice(0, 40)); }
    R.push(kt('hop_052', 'dáng hop: chu kỳ 0,52 giây', !hl.length && hop.length > 0, hl.length ? `không phải .52s: ${hl.join(' | ')}` : `${hop.length} hoạt ảnh`));
  }
  return R;
}
