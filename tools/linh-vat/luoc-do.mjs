/**
 * Lược đồ mô tả linh vật (đầu vào của `node tools/linh-vat.mjs tao`): mọi lựa chọn, giá trị mặc định, chuẩn hoá, kiểm tra và câu lỗi
 * nói rõ sửa gì (kèm giá trị gần đúng nhất). Một nguồn duy nhất: `mo-ta` in lược đồ từ bảng LUOC_DO này, `tao` kiểm bằng chính nó.
 *
 * Khoá và giá trị liệt kê đều là chữ thường không dấu, nối bằng gạch dưới (vd. "mo_vit"). Công cụ nhận cả "Mỏ vịt", "mỏ vịt" và
 * chuẩn hoá về "mo_vit" (báo lại trong canh_bao); sai hẳn thì báo giá trị gần đúng nhất.
 */
import { TEN_MAU, parseMau, toHex, sang } from './mau.mjs';
import { LOP_CLASS } from './xuong.mjs';
import { MAU_SAN } from './mau-san.mjs';
import { lamSachBoPhan } from './svg-an-toan.mjs';

export const CANH = Object.freeze(['dong', 'rung', 'ao', 'tuyet', 'dem', 'bien']);
export const TAI = Object.freeze(['nhon', 'tron', 'dai', 'cup', 'sung', 'khong']);
export const MAT = Object.freeze(['tron', 'hat', 'oval', 'to']);
export const MOM = Object.freeze(['meo', 'cho', 'heo', 'mo_vit', 'mo_nhon', 'voi', 'khong']);
export const DUOI = Object.freeze(['xu', 'dai', 'ngan', 'tron', 'xoan', 'khong']);
export const TAY = Object.freeze(['tay', 'canh', 'vay', 'khong']);
export const CHAN = Object.freeze(['tron', 'banh', 'vit', 'mong', 'khong']);
export const THAN = Object.freeze(['tron', 'trung', 'bau', 'cao', 'beo']);
export const DAU = Object.freeze(['tron', 'rong', 'cao', 'nhon', 'bau']);
export const HOA_VAN = Object.freeze(['dom', 'soc', 'bung_sang', 'mat_na', 'mai_rua', 'gai']);
export const PHU_KIEN = Object.freeze(['khan', 'no', 'mu_len', 'hoa', 'kinh', 'la']);
export const VAI = Object.freeze(['chinh', 'phu', 'bung', 'nhan', 'vien', 'ma', 'mat', 'la']);
export const BO_PHAN_RIENG = Object.freeze(['tai', 'mat', 'mom', 'duoi', 'tay', 'chan', 'than', 'dau', 'hoa_van', 'phu_kien']);
export const KIEU_KEU = Object.freeze(['chiu', 'cuc', 'meo', 'tu', 'gru', 'boc']);
export const MA_CAM = Object.freeze(['con', 'aux', 'nul', 'prn', 'khong', 'idle', 'ring', 'sleep', 'snooze', 'cheer', 'hop', 'held', 'land',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9', 'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9']);

/**
 * Bảng lược đồ. Mỗi mục: t (kiểu), mac (mặc định), v (giá trị cho phép) hoặc min/max, mota (một câu), vd (ví dụ).
 * Mục lồng nhau nằm trong `f`.
 */
export const LUOC_DO = {
  ma: { t: 'ma', bat: true, mota: 'mã con: 2–12 ký tự a–z, 0–9, bắt đầu bằng chữ; dùng làm tên tệp, class, id (không trùng con có sẵn)', vd: 'cao' },
  ten: { t: 'chuoi', bat: true, min: 1, max: 16, mota: 'tên gọi thân mật hiện trong Cài đặt', vd: 'Lửa' },
  loai: { t: 'chuoi', bat: true, min: 2, max: 40, mota: 'loài, viết thường', vd: 'cáo đỏ' },
  ta: { t: 'chuoi', bat: true, min: 10, max: 160, mota: 'một hai câu tả tính cách, giọng ấm, không trách móc', vd: 'Cáo đỏ tinh nghịch, đuôi xù, thích rúc đầu vào khăn.' },
  mau_san: { t: 'v', v: Object.keys(MAU_SAN), mota: 'chọn sẵn một loài (điền sẵn dáng, màu, bộ phận); các khoá khác trong mô tả ghi đè lên', vd: 'cao' },
  nhac: { t: 'nhac', mota: 'mã một trong các bản nhạc có sẵn (mo-ta in danh sách); mặc định chọn theo mã con' },
  keu: { t: 'keu', mota: 'tiếng kêu: mã con có sẵn (dùng lại tiếng đó) hoặc { "kieu": một trong chiu|cuc|meo|tu|gru|boc, "cao": 200–2400 (Hz) } (công cụ dựng tiếng mới bằng mã)', vd: { kieu: 'chiu', cao: 900 } },
  canh: { t: 'v', v: CANH, mac: 'dong', mota: 'cảnh nền ở màn Cài đặt (ẩn khi đi dạo)' },
  than: { t: 'o', f: {
    dang: { t: 'v', v: THAN, mac: 'tron', mota: 'dáng thân: tron, trung (trứng), bau (lê), cao, beo (tròn bè)' },
    rong: { t: 'so', min: 0.8, max: 1.3, mac: 1, mota: 'tỉ lệ bề ngang' },
    cao: { t: 'so', min: 0.8, max: 1.25, mac: 1, mota: 'tỉ lệ chiều cao' },
  } },
  dau: { t: 'o', f: {
    dang: { t: 'v', v: DAU, mac: 'tron', mota: 'dáng đầu: tron, rong (bè), cao, nhon (cằm thon), bau (má phúng)' },
    co: { t: 'so', min: 0.85, max: 1.2, mac: 1, mota: 'cỡ đầu (đầu to thì dễ thương hơn)' },
    rong: { t: 'so', min: 0.9, max: 1.15, mac: 1, mota: 'tỉ lệ bề ngang của đầu' },
  } },
  tai: { t: 'o', f: {
    dang: { t: 'v', v: TAI, mac: 'tron', mota: 'nhon (mèo, cáo), tron (gấu), dai (thỏ), cup (chó, voi), sung (hươu: tai nhỏ và gạc), khong' },
    co: { t: 'so', min: 0.5, max: 1.8, mac: 1, mota: 'cỡ tai (voi: dang cup, co 1.6–1.8)' },
    mau: { t: 'v', v: ['chinh', 'phu', 'bung'], mac: 'chinh', mota: 'tai tô màu vai nào (gấu trúc: phu)' },
    trong: { t: 'v', v: ['ma', 'bung', 'phu', 'khong'], mota: 'màu lòng tai; bỏ trống thì tự chọn theo dang' },
  } },
  mat: { t: 'o', f: {
    dang: { t: 'v', v: MAT, mac: 'tron', mota: 'tron (to, long lanh), hat (mắt hạt nhỏ), oval, to (mắt ếch: tròng trắng, đồng tử)' },
    co: { t: 'so', min: 0.7, max: 1.5, mac: 1, mota: 'cỡ mắt' },
    rong: { t: 'so', min: 0.7, max: 1.4, mac: 1, mota: 'khoảng cách hai mắt' },
    cao: { t: 'so', min: -0.1, max: 0.12, mac: 0, mota: 'dời mắt lên (âm) hoặc xuống (dương), theo tỉ lệ cao đầu' },
  } },
  mom: { t: 'o', f: {
    dang: { t: 'v', v: MOM, mac: 'meo', mota: 'meo (mũi hồng, ria), cho (mõm sáng, mũi đen), heo (mõm tròn, hai lỗ mũi), mo_vit, mo_nhon, voi (vòi), khong' },
  } },
  duoi: { t: 'o', f: {
    dang: { t: 'v', v: DUOI, mac: 'ngan', mota: 'xu (xù lớn, chóp sáng), dai (mảnh như mèo), ngan (cục nhỏ), tron (cục tròn lớn), xoan (xoắn như heo), khong' },
    co: { t: 'so', min: 0.5, max: 1.8, mac: 1, mota: 'cỡ đuôi' },
    mau: { t: 'v', v: ['chinh', 'phu', 'bung'], mac: 'chinh', mota: 'màu đuôi' },
  } },
  tay: { t: 'o', f: {
    dang: { t: 'v', v: TAY, mac: 'tay', mota: 'tay (chân trước ngắn), canh (cánh chim), vay (vây, chân chèo), khong' },
    co: { t: 'so', min: 0.7, max: 1.4, mac: 1, mota: 'cỡ tay' },
    mau: { t: 'v', v: ['chinh', 'phu', 'bung', 'nhan'], mac: 'chinh', mota: 'màu tay' },
  } },
  chan: { t: 'o', f: {
    dang: { t: 'v', v: CHAN, mac: 'tron', mota: 'tron (bàn chân tròn), banh (bàn chân bè, ngón), vit (chân vịt, cam), mong (móng guốc), khong' },
    co: { t: 'so', min: 0.7, max: 1.4, mac: 1, mota: 'cỡ chân' },
    mau: { t: 'v', v: ['chinh', 'phu', 'bung', 'nhan', 'vien'], mac: 'chinh', mota: 'màu chân' },
  } },
  hoa_van: { t: 'ds', v: HOA_VAN, mota: 'dom (đốm), soc (sọc), bung_sang (bụng sáng), mat_na (mặt dưới sáng), mai_rua (mai), gai (gai nhọn sau lưng)' },
  phu_kien: { t: 'ds', v: PHU_KIEN, mota: 'khan, no (nơ cổ), mu_len, hoa, kinh, la (mầm lá). mu_len nên đi với tai khong hoặc cup' },
  mau: { t: 'o', f: {
    chinh: { t: 'mau', bat: true, mota: 'lông chính: mã #rrggbb hoặc tên (trang, kem, vang, cam, do, hong, tim, xanh_duong, xanh_la, xanh_ngoc, nau, xam, den, be)' },
    phu: { t: 'mau', mota: 'lông phụ (hoa văn, chân, mặt sau tai); bỏ trống thì tự tính (chính đậm hơn)' },
    bung: { t: 'mau', mota: 'bụng, mõm sáng; bỏ trống thì tự tính (chính pha kem)' },
    nhan: { t: 'mau', mota: 'điểm nhấn: khăn, nơ, mỏ, hoa; bỏ trống thì tự tính (màu đối)' },
    vien: { t: 'mau', mota: 'nét viền; bỏ trống thì tự tính (chính rất đậm)' },
    ma: { t: 'mau', mota: 'má hồng' },
    mat: { t: 'mau', mota: 'màu mắt' },
    la: { t: 'mau', mota: 'màu lá' },
  } },
  kich_co: { t: 'so', min: 0.8, max: 1.15, mac: 1, mota: 'cỡ cả con quanh bàn chân (cân với các con khác)' },
  nhan: { t: 'chuoi', min: 4, max: 120, mota: 'nhãn trợ năng (aria-label); mặc định "<ten>, chú <loai>"' },
  ve: { t: 'chuoi', min: 2, max: 80, mac: 'bộ dựng tools/linh-vat.mjs', mota: 'người hoặc công cụ vẽ (hiện ở danh sách, không ghi tên máy hay tài khoản)' },
  giay_phep: { t: 'chuoi', min: 2, max: 40, mac: 'MIT', mota: 'giấy phép của hình' },
  bo_phan_rieng: { t: 'bpr', mota: 'thay một bộ phận bằng đoạn SVG riêng: khoá là một trong tai, mat, mom, duoi, tay, chan, than, dau, hoa_van, phu_kien. Đoạn bị kiểm chặt (xem mo-ta)' },
};

// ---------- Chuẩn hoá chữ, khoảng cách sửa ----------
export function khongDau(s) {
  return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}
export const chuanKhoa = (s) => khongDau(s).trim().toLowerCase().replace(/[\s-]+/g, '_');

function khoang(a, b) {
  const m = a.length; const k = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(k).fill(0)]);
  for (let j = 0; j <= k; j += 1) d[0][j] = j;
  for (let i = 1; i <= m; i += 1) for (let j = 1; j <= k; j += 1) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][k];
}
/** Giá trị gần đúng nhất trong danh sách (hoặc null nếu xa quá). */
export function gan(x, ds) {
  const s = chuanKhoa(x);
  let best = null; let bd = 99;
  for (const v of ds) {
    const dd = khoang(s, v) - (v.startsWith(s) || s.startsWith(v) ? 2 : 0);
    if (dd < bd) { bd = dd; best = v; }
  }
  return best && bd <= Math.max(3, Math.ceil(best.length / 2)) ? best : null;
}

const lech = (loi, duong, mot, goi, chon) => loi.push({ duong, mot, goi: goi ?? null, chon: chon ?? null,
  chu: `${duong}: ${mot}${goi != null ? `. Gần đúng nhất: ${JSON.stringify(goi)}` : ''}${chon ? `. Chọn một trong: ${chon.join(', ')}` : ''}` });

const laObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

function nhatMau(v, duong, loi, cb) {
  if (typeof v !== 'string') { lech(loi, duong, 'cần chuỗi màu (#rrggbb hoặc tên)', null, null); return null; }
  const k = chuanKhoa(v);
  if (TEN_MAU[k]) { cb.push(`${duong}: tên màu "${v}" đổi thành ${TEN_MAU[k]}`); return TEN_MAU[k]; }
  const p = parseMau(v);
  if (!p) { lech(loi, duong, `màu "${v}" không hợp lệ (dùng #rrggbb, ví dụ #ee8a2b, hoặc tên: ${Object.keys(TEN_MAU).join(', ')})`, gan(v, Object.keys(TEN_MAU))); return null; }
  return toHex(p);
}

/** Kiểm một giá trị theo mục lược đồ; trả về giá trị sạch hoặc undefined (kèm lỗi). */
function kiemMuc(spec, v, duong, loi, cb) {
  switch (spec.t) {
    case 'chuoi': {
      if (typeof v !== 'string') { lech(loi, duong, `cần chuỗi chữ, nhận ${JSON.stringify(v)}`); return undefined; }
      const s = v.normalize('NFC').trim().replace(/\s+/g, ' ');
      if (s.length < spec.min || s.length > spec.max) { lech(loi, duong, `dài ${s.length} ký tự, cần ${spec.min}–${spec.max}`); return undefined; }
      if (/[<>&"\\`\u0000-\u001f]/.test(s)) { lech(loi, duong, 'không dùng ký tự < > & " \\ ` hay ký tự điều khiển (dùng dấu nháy đơn \' nếu cần trích)'); return undefined; }
      return s;
    }
    case 'so': {
      let x = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
      if (typeof x !== 'number' || !Number.isFinite(x)) { lech(loi, duong, `cần số trong khoảng ${spec.min}–${spec.max}, nhận ${JSON.stringify(v)}`); return undefined; }
      if (x < spec.min || x > spec.max) { const f = Math.min(spec.max, Math.max(spec.min, x)); lech(loi, duong, `${x} ngoài khoảng ${spec.min}–${spec.max}; dùng ${f}`, f); return undefined; }
      x = Math.round(x * 100) / 100;
      return x;
    }
    case 'v': {
      if (typeof v !== 'string') { lech(loi, duong, `cần một chuỗi trong danh sách, nhận ${JSON.stringify(v)}`, null, spec.v); return undefined; }
      const k = chuanKhoa(v);
      if (spec.v.includes(k)) { if (k !== v) cb.push(`${duong}: "${v}" chuẩn hoá thành "${k}"`); return k; }
      lech(loi, duong, `giá trị ${JSON.stringify(v)} không có trong danh sách`, gan(v, spec.v), spec.v);
      return undefined;
    }
    case 'mau': return nhatMau(v, duong, loi, cb) ?? undefined;
    default: return v;
  }
}

function kiemDoiTuong(spec, raw, duong, loi, cb) {
  const out = {};
  if (typeof raw === 'string' && spec.f.dang) { cb.push(`${duong}: viết gọn "${raw}" hiểu là { "dang": "${raw}" }`); raw = { dang: raw }; }
  if (!laObj(raw)) { lech(loi, duong, `cần một đối tượng { … }, ví dụ ${duong}: ${JSON.stringify(spec.f.dang ? { dang: spec.f.dang.mac } : {})}`); return out; }
  for (const k of Object.keys(raw)) {
    if (!spec.f[k]) lech(loi, `${duong}.${k}`, 'khoá lạ', gan(k, Object.keys(spec.f)), Object.keys(spec.f));
  }
  for (const [k, sub] of Object.entries(spec.f)) {
    const p = `${duong}.${k}`;
    if (raw[k] === undefined || raw[k] === null) {
      if (sub.bat) lech(loi, p, 'bắt buộc nhưng thiếu');
      else if (sub.mac !== undefined) out[k] = sub.mac;
      continue;
    }
    const v = kiemMuc(sub, raw[k], p, loi, cb);
    if (v !== undefined) out[k] = v;
    else if (sub.mac !== undefined) out[k] = sub.mac;
  }
  return out;
}

/** Trộn sâu: b ghi đè a (đối tượng thì trộn từng khoá, mảng và giá trị thì thay). */
export function tronSau(a, b) {
  if (!laObj(a) || !laObj(b)) return b === undefined ? a : b;
  const o = { ...a };
  for (const k of Object.keys(b)) o[k] = laObj(a[k]) && laObj(b[k]) ? tronSau(a[k], b[k]) : b[k];
  return o;
}

const bam = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

/**
 * Kiểm một mô tả thô. ctx: { nhac: [mã…], con: [mã đã có], keuCo: [mã con có tiếng], choGhiDe: bool }.
 * Trả { mt, loi: [{duong, mot, goi, chon, chu}], canhBao: [chữ] }. mt chỉ đáng tin khi loi rỗng.
 */
export function kiemMoTa(raw0, ctx) {
  const loi = []; const cb = [];
  if (!laObj(raw0)) { lech(loi, '(gốc)', 'mô tả phải là một đối tượng JSON { … }'); return { mt: null, loi, canhBao: cb }; }
  let raw = raw0;
  if (raw.mau_san !== undefined) {
    const k = typeof raw.mau_san === 'string' ? chuanKhoa(raw.mau_san) : '';
    if (!MAU_SAN[k]) lech(loi, 'mau_san', `loài chọn sẵn ${JSON.stringify(raw.mau_san)} không có`, typeof raw.mau_san === 'string' ? gan(raw.mau_san, Object.keys(MAU_SAN)) : null, Object.keys(MAU_SAN));
    else raw = tronSau(structuredClone(MAU_SAN[k].mo_ta), (({ mau_san, ...r }) => r)(raw));
  }
  const topKeys = new Set(Object.keys(LUOC_DO));
  for (const k of Object.keys(raw)) if (!topKeys.has(k) && k !== 'mau_san') lech(loi, k, 'khoá lạ', gan(k, [...topKeys]), null);

  const mt = {};
  // ma
  const maRaw = raw.ma;
  if (maRaw === undefined) lech(loi, 'ma', 'bắt buộc nhưng thiếu');
  else {
    const m = typeof maRaw === 'string' ? khongDau(maRaw).toLowerCase() : '';
    if (!/^[a-z][a-z0-9]{1,11}$/.test(m)) lech(loi, 'ma', `mã ${JSON.stringify(maRaw)} không hợp lệ: 2–12 ký tự a–z hoặc 0–9, bắt đầu bằng chữ (không dấu, không gạch)`, typeof maRaw === 'string' ? (khongDau(maRaw).toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^[0-9]+/, '').slice(0, 12).padEnd(2, 'x') || null) : null);
    else if (MA_CAM.includes(m) || LOP_CLASS.includes(m)) lech(loi, 'ma', `mã "${m}" trùng tên dành riêng (tên thiết bị Windows, dáng hay tên lớp của hình); đổi mã khác`, `${m}x`);
    else {
      if (m !== maRaw) cb.push(`ma: "${maRaw}" chuẩn hoá thành "${m}"`);
      mt.ma = m;
      if (ctx.con.includes(m) && !ctx.choGhiDe) lech(loi, 'ma', `mã "${m}" đã có trong danh sách; đổi mã hoặc dùng --ghi-de (chỉ ghi đè được con do công cụ tạo)`);
    }
  }
  for (const k of ['ten', 'loai', 'ta']) {
    if (raw[k] === undefined) lech(loi, k, 'bắt buộc nhưng thiếu');
    else { const v = kiemMuc(LUOC_DO[k], raw[k], k, loi, cb); if (v !== undefined) mt[k] = v; }
  }
  for (const k of ['nhan', 've', 'giay_phep']) {
    if (raw[k] === undefined || raw[k] === null) { if (LUOC_DO[k].mac !== undefined) mt[k] = LUOC_DO[k].mac; continue; }
    const v = kiemMuc(LUOC_DO[k], raw[k], k, loi, cb); if (v !== undefined) mt[k] = v;
  }
  if (mt.ten && mt.loai && !mt.nhan) mt.nhan = `${mt.ten}, chú ${mt.loai}`;
  // canh, kích cỡ
  for (const k of ['canh', 'kich_co']) {
    if (raw[k] === undefined || raw[k] === null) { mt[k] = LUOC_DO[k].mac; continue; }
    const v = kiemMuc(LUOC_DO[k], raw[k], k, loi, cb); mt[k] = v !== undefined ? v : LUOC_DO[k].mac;
  }
  // nhạc
  if (raw.nhac === undefined || raw.nhac === null) mt.nhac = ctx.nhac[mt.ma ? bam(mt.ma) % ctx.nhac.length : 0];
  else {
    const k = typeof raw.nhac === 'string' ? chuanKhoa(raw.nhac) : '';
    if (ctx.nhac.includes(k)) mt.nhac = k;
    else { lech(loi, 'nhac', `bản nhạc ${JSON.stringify(raw.nhac)} không có`, typeof raw.nhac === 'string' ? gan(raw.nhac, ctx.nhac) : null, ctx.nhac); mt.nhac = ctx.nhac[0]; }
  }
  // tiếng kêu
  if (raw.keu === undefined || raw.keu === null) mt.keu = { kieu: KIEU_KEU[bam(mt.ma || 'x') % KIEU_KEU.length], cao: 600 + (bam(mt.ma || 'x') % 12) * 100 };
  else if (typeof raw.keu === 'string') {
    const k = chuanKhoa(raw.keu);
    if (ctx.keuCo.includes(k)) mt.keu = k;
    else { lech(loi, 'keu', `tiếng kêu ${JSON.stringify(raw.keu)} không phải mã con có sẵn`, gan(raw.keu, ctx.keuCo), ctx.keuCo); mt.keu = { kieu: 'chiu', cao: 900 }; }
  } else if (laObj(raw.keu)) {
    for (const k of Object.keys(raw.keu)) if (!['kieu', 'cao'].includes(k)) lech(loi, `keu.${k}`, 'khoá lạ', gan(k, ['kieu', 'cao']), ['kieu', 'cao']);
    const kieu = kiemMuc({ t: 'v', v: KIEU_KEU }, raw.keu.kieu ?? 'chiu', 'keu.kieu', loi, cb);
    const cao = kiemMuc({ t: 'so', min: 200, max: 2400 }, raw.keu.cao ?? 900, 'keu.cao', loi, cb);
    mt.keu = { kieu: kieu ?? 'chiu', cao: cao ?? 900 };
  } else { lech(loi, 'keu', 'cần mã con có sẵn hoặc { "kieu": …, "cao": … }'); mt.keu = { kieu: 'chiu', cao: 900 }; }
  // bộ phận
  for (const k of ['than', 'dau', 'tai', 'mat', 'mom', 'duoi', 'tay', 'chan']) mt[k] = kiemDoiTuong(LUOC_DO[k], raw[k] === undefined ? {} : raw[k], k, loi, cb);
  for (const k of ['hoa_van', 'phu_kien']) {
    mt[k] = [];
    if (raw[k] === undefined || raw[k] === null) continue;
    if (typeof raw[k] === 'string') { cb.push(`${k}: viết gọn "${raw[k]}" hiểu là ["${raw[k]}"]`); raw = { ...raw, [k]: [raw[k]] }; }
    if (!Array.isArray(raw[k])) { lech(loi, k, 'cần một danh sách [ … ], ví dụ ["dom"]', null, LUOC_DO[k].v); continue; }
    raw[k].forEach((x, i) => { const v = kiemMuc({ t: 'v', v: LUOC_DO[k].v }, x, `${k}[${i}]`, loi, cb); if (v !== undefined && !mt[k].includes(v)) mt[k].push(v); });
  }
  // tai.trong mặc định theo dang
  if (!mt.tai.trong) mt.tai.trong = { nhon: 'ma', tron: 'bung', dai: 'ma', cup: 'khong', sung: 'phu', khong: 'khong' }[mt.tai.dang];
  // màu
  mt.mau = {};
  if (typeof raw.mau === 'string') { cb.push(`mau: viết gọn "${raw.mau}" hiểu là { "chinh": "${raw.mau}" }`); raw = { ...raw, mau: { chinh: raw.mau } }; }
  if (!laObj(raw.mau)) lech(loi, 'mau', 'bắt buộc: { "chinh": "#rrggbb" } (hoặc "mau_san")');
  else {
    const o = kiemDoiTuong(LUOC_DO.mau, raw.mau, 'mau', loi, cb);
    for (const [k, v] of Object.entries(o)) mt.mau[k] = v;
  }
  // bộ phận riêng
  mt.bo_phan_rieng = {};
  if (raw.bo_phan_rieng !== undefined && raw.bo_phan_rieng !== null) {
    if (!laObj(raw.bo_phan_rieng)) lech(loi, 'bo_phan_rieng', 'cần một đối tượng { "tai": "<path …/>", … }');
    else {
      for (const [k, v] of Object.entries(raw.bo_phan_rieng)) {
        if (!BO_PHAN_RIENG.includes(k)) { lech(loi, `bo_phan_rieng.${k}`, 'bộ phận không có', gan(k, BO_PHAN_RIENG), BO_PHAN_RIENG); continue; }
        const r = lamSachBoPhan(v, `bo_phan_rieng.${k}`);
        if (r.loi.length) for (const e of r.loi) lech(loi, e.duong, e.mot, e.goi ?? null, e.chon ?? null);
        else mt.bo_phan_rieng[k] = r.svg;
      }
    }
  }
  // cảnh báo hợp lý
  if (mt.phu_kien?.includes('mu_len') && ['nhon', 'dai', 'sung'].includes(mt.tai?.dang)) cb.push('phu_kien "mu_len" sẽ che gốc tai nhọn/dài; nên đặt tai.dang là "khong" hoặc "cup"');
  if (mt.mom?.dang === 'voi' && mt.mom && mt.phu_kien?.includes('kinh')) cb.push('kính đè lên vòi; nên bỏ "kinh" với mom "voi"');
  if (mt.hoa_van?.includes('mai_rua') && mt.tay?.dang === 'canh') cb.push('mai rùa và cánh cùng có thì cánh bị che bớt');
  if (mt.hoa_van?.includes('mai_rua') && (mt.than.rong < 1.15 || mt.dau.co > 0.95)) cb.push('mai rùa nhìn thẳng từ trước dễ bị đầu che nên trông như đội mũ: đặt than.rong 1.25, than.cao 1.1, dau.co 0.9, kich_co 1.15 (hoặc "mau_san": "rua" đã điền sẵn)');
  if (mt.mau.vien && parseMau(mt.mau.vien) && sang(parseMau(mt.mau.vien)) < 0.04) cb.push('mau.vien quá tối: nền tối của Nhịp sẽ khó thấy viền; thử màu sáng hơn hoặc bỏ trống để tự tính');
  return { mt: loi.length ? null : mt, loi, canhBao: cb };
}

/** Mô tả chuẩn hoá (khoá theo thứ tự cố định) để ghi ra assets/linh-vat/mo-ta/<ma>.json: chạy lại ra đúng từng byte. */
export function chuanHoaMoTa(mt) {
  const o = {};
  for (const k of ['ma', 'ten', 'loai', 'ta', 'nhac', 'keu', 'canh', 'than', 'dau', 'tai', 'mat', 'mom', 'duoi', 'tay', 'chan', 'hoa_van', 'phu_kien', 'mau', 'kich_co', 'nhan', 've', 'giay_phep']) o[k] = mt[k];
  if (Object.keys(mt.bo_phan_rieng || {}).length) o.bo_phan_rieng = mt.bo_phan_rieng;
  return o;
}
