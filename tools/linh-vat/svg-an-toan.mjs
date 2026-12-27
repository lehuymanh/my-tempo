/**
 * Kiểm chặt đoạn SVG riêng ("bo_phan_rieng") do agent khác viết. Chỉ chấp nhận một danh sách thẻ, thuộc tính và giá trị hẹp;
 * đoạn được đọc bằng bộ phân tích riêng rồi GHI LẠI từ cây đã kiểm (không bao giờ chép nguyên văn), nên không còn chỗ cho
 * <script>, on…=, liên kết ngoài, @import, url(), thực thể (&…;), CDATA hay chú thích.
 *
 * Được dùng: g, path, circle, ellipse, rect, line, polyline, polygon.
 * Màu (fill, stroke): none, #rgb, #rrggbb, hoặc tên vai kèm bậc: chinh, phu, bung, nhan, vien, ma, mat, la; thêm "-d" (đậm) hoặc "-l" (nhạt),
 * vd. fill="chinh-d". Tên vai được thay bằng màu thật khi dựng hình, nên đoạn riêng tự theo bảng màu của con.
 * Toạ độ: số trong [-200, 600]. Tối đa 40 phần tử, sâu 4 cấp, 6000 ký tự.
 */

export const THE_CHO_PHEP = Object.freeze(['g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon']);
const SO_ATTR = Object.freeze(['cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'width', 'height', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity']);
const ATTR_THE = Object.freeze({
  g: ['transform', 'opacity', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'],
  path: ['d', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'transform', 'opacity', 'fill-opacity', 'stroke-opacity'],
  circle: ['cx', 'cy', 'r', 'fill', 'stroke', 'stroke-width', 'transform', 'opacity', 'fill-opacity', 'stroke-opacity'],
  ellipse: ['cx', 'cy', 'rx', 'ry', 'fill', 'stroke', 'stroke-width', 'transform', 'opacity', 'fill-opacity', 'stroke-opacity'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry', 'fill', 'stroke', 'stroke-width', 'transform', 'opacity', 'fill-opacity', 'stroke-opacity'],
  line: ['x1', 'y1', 'x2', 'y2', 'stroke', 'stroke-width', 'stroke-linecap', 'transform', 'opacity', 'stroke-opacity'],
  polyline: ['points', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'transform', 'opacity'],
  polygon: ['points', 'fill', 'stroke', 'stroke-width', 'stroke-linejoin', 'transform', 'opacity', 'fill-opacity', 'stroke-opacity'],
});
export const VAI_MAU = Object.freeze(['chinh', 'phu', 'bung', 'nhan', 'vien', 'ma', 'mat', 'la']);
const MAX_KY_TU = 6000; const MAX_PHAN_TU = 40; const MAX_SAU = 4;
const NUM = /^-?(?:\d+\.?\d*|\.\d+)$/;

const lam = (v) => { const r = Math.round(v * 10) / 10; return String(Object.is(r, -0) ? 0 : r); };
const trongKhoang = (x) => x >= -200 && x <= 600;

function gan1(x, ds) {
  let best = null; let bd = 99;
  for (const v of ds) {
    let d = 0; for (let i = 0; i < Math.max(v.length, x.length); i += 1) if (v[i] !== x[i]) d += 1;
    if (d < bd) { bd = d; best = v; }
  }
  return bd <= 4 ? best : null;
}

function chuanSo(v, duong, ten, loi) {
  if (!NUM.test(v)) { loi.push({ duong, mot: `thuộc tính ${ten}="${v}" cần một số (vd. 12 hoặc -3.5)` }); return null; }
  const x = Number(v);
  if (!trongKhoang(x) && ten !== 'opacity' && !ten.endsWith('-opacity')) { loi.push({ duong, mot: `thuộc tính ${ten}=${v} ngoài khoảng -200…600 của khung 400 × 400`, goi: String(Math.min(600, Math.max(-200, x))) }); return null; }
  if ((ten === 'opacity' || ten.endsWith('-opacity')) && (x < 0 || x > 1)) { loi.push({ duong, mot: `${ten}=${v} cần trong 0…1`, goi: String(Math.min(1, Math.max(0, x))) }); return null; }
  if ((ten === 'r' || ten === 'rx' || ten === 'ry' || ten === 'width' || ten === 'height' || ten === 'stroke-width') && x < 0) { loi.push({ duong, mot: `${ten} không âm` }); return null; }
  return lam(x);
}

function chuanMau(v, duong, ten, loi) {
  const s = v.trim().toLowerCase();
  if (s === 'none') return 'none';
  if (/^#[0-9a-f]{3}$/.test(s) || /^#[0-9a-f]{6}$/.test(s)) return s;
  const m = /^([a-z]+)(-d|-l)?$/.exec(s);
  if (m && VAI_MAU.includes(m[1])) return s;
  loi.push({ duong, mot: `${ten}="${v}" không hợp lệ: dùng none, #rrggbb hoặc tên vai (${VAI_MAU.join(', ')}) kèm -d hoặc -l`, goi: m ? gan1(m[1], VAI_MAU) : null });
  return null;
}

function chuanD(v, duong, loi) {
  if (v.length > 2000) { loi.push({ duong, mot: `đường d dài ${v.length} ký tự, tối đa 2000` }); return null; }
  const re = /([MmLlHhVvCcSsQqTtAaZz])|(-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?)|([\s,]+)/gy;
  let out = []; let m; let end = 0;
  while ((m = re.exec(v)) !== null) {
    end = re.lastIndex;
    if (m[1]) out.push(m[1]);
    else if (m[2]) {
      const x = Number(m[2]);
      if (!Number.isFinite(x) || !trongKhoang(x)) { loi.push({ duong, mot: `số ${m[2]} trong d ngoài khoảng -200…600` }); return null; }
      out.push(lam(x));
    }
    if (end >= v.length) break;
  }
  if (end !== v.length || !out.length) { loi.push({ duong, mot: `đường d chứa ký tự không phải lệnh hay số (vị trí ${end}): chỉ dùng M L H V C S Q T A Z và số` }); return null; }
  if (!/^[Mm]/.test(out[0])) { loi.push({ duong, mot: 'đường d phải bắt đầu bằng M' }); return null; }
  return out.join(' ').replace(/ ?([MmLlHhVvCcSsQqTtAaZz]) ?/g, '$1').replace(/([a-zA-Z])-/g, '$1-');
}

function chuanDiem(v, duong, loi) {
  const toks = v.trim().split(/[\s,]+/);
  if (toks.length < 4 || toks.length % 2 || toks.length > 120 || !toks.every((t) => NUM.test(t) && trongKhoang(Number(t)))) {
    loi.push({ duong, mot: 'points cần các cặp số "x,y x,y …" (4 đến 120 số, trong -200…600)' }); return null;
  }
  return toks.map((t) => lam(Number(t))).join(' ');
}

function chuanBienDoi(v, duong, loi) {
  const re = /^\s*((?:translate|rotate|scale)\(\s*-?[\d.]+(?:[\s,]+-?[\d.]+){0,2}\s*\)\s*)+$/;
  if (!re.test(v)) { loi.push({ duong, mot: 'transform chỉ nhận translate(x y), rotate(độ [x y]), scale(k [k]) với số' }); return null; }
  const parts = [...v.matchAll(/(translate|rotate|scale)\(([^)]*)\)/g)].map((m) => `${m[1]}(${m[2].trim().split(/[\s,]+/).map((t) => lam(Number(t))).join(' ')})`);
  return parts.join(' ');
}

/** Phân tích đoạn thành cây (từng ký tự một, không dùng regex lớn). */
function phanTich(s, duong, loi) {
  let i = 0; const root = { the: '#', con: [] }; const ngan = [root]; let dem = 0;
  const skipWs = () => { while (i < s.length && /\s/.test(s[i])) i += 1; };
  while (i < s.length) {
    skipWs();
    if (i >= s.length) break;
    if (s[i] !== '<') { loi.push({ duong, mot: `chữ lạ "${s.slice(i, i + 12)}…": đoạn chỉ gồm thẻ, không có chữ hay thực thể` }); return null; }
    if (s.startsWith('<!', i) || s.startsWith('<?', i)) { loi.push({ duong, mot: 'không dùng chú thích, CDATA hay <! … >' }); return null; }
    if (s[i + 1] === '/') {
      const j = s.indexOf('>', i);
      const ten = s.slice(i + 2, j).trim().toLowerCase();
      const top = ngan[ngan.length - 1];
      if (j < 0 || top.the !== ten || ngan.length < 2) { loi.push({ duong, mot: `thẻ đóng </${ten}> không khớp thẻ mở` }); return null; }
      ngan.pop(); i = j + 1; continue;
    }
    // thẻ mở
    let j = i + 1;
    while (j < s.length && /[A-Za-z0-9:_-]/.test(s[j])) j += 1;
    const ten = s.slice(i + 1, j).toLowerCase();
    if (!ten) { loi.push({ duong, mot: 'thẻ rỗng "<>"' }); return null; }
    if (!THE_CHO_PHEP.includes(ten)) { loi.push({ duong, mot: `thẻ <${ten}> không được phép`, goi: gan1(ten, THE_CHO_PHEP), chon: THE_CHO_PHEP.slice() }); return null; }
    const attrs = {}; let tuDong = false;
    for (;;) {
      while (j < s.length && /\s/.test(s[j])) j += 1;
      if (j >= s.length) { loi.push({ duong, mot: `thẻ <${ten}> chưa đóng ">"` }); return null; }
      if (s[j] === '>') { j += 1; break; }
      if (s[j] === '/' && s[j + 1] === '>') { tuDong = true; j += 2; break; }
      let k = j;
      while (k < s.length && /[A-Za-z0-9:_-]/.test(s[k])) k += 1;
      const ak = s.slice(j, k).toLowerCase();
      if (!ak) { loi.push({ duong, mot: `ký tự lạ "${s[j]}" trong thẻ <${ten}>` }); return null; }
      if (s[k] !== '=' || (s[k + 1] !== '"' && s[k + 1] !== "'")) { loi.push({ duong, mot: `thuộc tính ${ak} của <${ten}> cần dạng ${ak}="giá trị"` }); return null; }
      const q = s[k + 1]; const e = s.indexOf(q, k + 2);
      if (e < 0) { loi.push({ duong, mot: `thuộc tính ${ak} thiếu dấu nháy đóng` }); return null; }
      const val = s.slice(k + 2, e);
      if (/[<>&]/.test(val)) { loi.push({ duong, mot: `giá trị của ${ak} chứa ký tự < > & không được phép` }); return null; }
      if (ak.startsWith('on')) { loi.push({ duong, mot: `thuộc tính sự kiện ${ak} không được phép` }); return null; }
      if (!ATTR_THE[ten].includes(ak)) { loi.push({ duong, mot: `thuộc tính ${ak} không được phép trên <${ten}>`, goi: gan1(ak, ATTR_THE[ten]), chon: ATTR_THE[ten].slice() }); return null; }
      if (attrs[ak] !== undefined) { loi.push({ duong, mot: `thuộc tính ${ak} lặp lại trong <${ten}>` }); return null; }
      attrs[ak] = val; j = e + 1;
    }
    dem += 1;
    if (dem > MAX_PHAN_TU) { loi.push({ duong, mot: `quá ${MAX_PHAN_TU} phần tử; rút gọn đoạn` }); return null; }
    const nut = { the: ten, attrs, con: [] };
    ngan[ngan.length - 1].con.push(nut);
    if (!tuDong) {
      if (ten !== 'g') { loi.push({ duong, mot: `thẻ <${ten}> phải tự đóng: viết <${ten} … />` }); return null; }
      ngan.push(nut);
      if (ngan.length - 1 > MAX_SAU) { loi.push({ duong, mot: `lồng quá ${MAX_SAU} cấp` }); return null; }
    }
    i = j;
  }
  if (ngan.length !== 1) { loi.push({ duong, mot: `thẻ <${ngan[ngan.length - 1].the}> chưa đóng` }); return null; }
  return root;
}

function ghi(nut) {
  const o = ATTR_THE[nut.the];
  const kv = o.filter((k) => nut.attrs[k] !== undefined).map((k) => `${k}="${nut.attrs[k]}"`).join(' ');
  if (nut.the === 'g') return `<g${kv ? ` ${kv}` : ''}>${nut.con.map(ghi).join('')}</g>`;
  return `<${nut.the}${kv ? ` ${kv}` : ''}/>`;
}

/** → { svg: chuỗi đã chuẩn hoá (vẫn dùng tên vai), loi: [{duong, mot, goi?, chon?}] }. */
export function lamSachBoPhan(v, duong = 'bo_phan_rieng') {
  const loi = [];
  if (typeof v !== 'string') { loi.push({ duong, mot: 'cần một chuỗi SVG, ví dụ "<path d=\\"M0 0L10 10\\" fill=\\"chinh\\"/>"' }); return { svg: '', loi }; }
  if (v.length > MAX_KY_TU) { loi.push({ duong, mot: `dài ${v.length} ký tự, tối đa ${MAX_KY_TU}` }); return { svg: '', loi }; }
  if (!v.trim()) { loi.push({ duong, mot: 'đoạn rỗng' }); return { svg: '', loi }; }
  const goc = phanTich(v.normalize('NFC'), duong, loi);
  if (!goc) return { svg: '', loi };
  const xet = (nut) => {
    for (const [k, val] of Object.entries(nut.attrs)) {
      if (SO_ATTR.includes(k)) { const r = chuanSo(val, duong, k, loi); if (r !== null) nut.attrs[k] = r; }
      else if (k === 'fill' || k === 'stroke') { const r = chuanMau(val, duong, k, loi); if (r !== null) nut.attrs[k] = r; }
      else if (k === 'd') { const r = chuanD(val, duong, loi); if (r !== null) nut.attrs[k] = r; }
      else if (k === 'points') { const r = chuanDiem(val, duong, loi); if (r !== null) nut.attrs[k] = r; }
      else if (k === 'transform') { const r = chuanBienDoi(val, duong, loi); if (r !== null) nut.attrs[k] = r; }
      else if (k === 'stroke-linecap' && !['round', 'butt', 'square'].includes(val)) loi.push({ duong, mot: `stroke-linecap="${val}" không hợp lệ`, chon: ['round', 'butt', 'square'] });
      else if (k === 'stroke-linejoin' && !['round', 'miter', 'bevel'].includes(val)) loi.push({ duong, mot: `stroke-linejoin="${val}" không hợp lệ`, chon: ['round', 'miter', 'bevel'] });
    }
    if (nut.the === 'path' && nut.attrs.d === undefined) loi.push({ duong, mot: '<path> thiếu d' });
    nut.con.forEach(xet);
  };
  goc.con.forEach(xet);
  if (!goc.con.length) loi.push({ duong, mot: 'không có thẻ nào' });
  if (loi.length) return { svg: '', loi };
  return { svg: goc.con.map(ghi).join(''), loi };
}

/** Thay tên vai (chinh, phu-d, …) bằng màu thật theo bảng màu C (đoạn đã qua lamSachBoPhan). */
export function bienBoPhan(svg, C) {
  return svg.replace(/(fill|stroke)="([a-z]+)(-d|-l)?"/g, (all, k, vai, bac) => {
    if (!VAI_MAU.includes(vai)) return all;
    return `${k}="${C[vai + (bac === '-d' ? 'D' : bac === '-l' ? 'L' : '')]}"`;
  });
}
