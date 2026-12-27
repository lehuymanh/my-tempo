/**
 * Lõi của `tao` và `bo`: kiểm mô tả, sinh hình, ghi tệp, cập nhật danh sách, dựng khung báo thức, chạy kiem, dựng ảnh xem.
 * Mọi đường dẫn tính từ `goc` (mặc định kho này; --ra đặt thư mục khác để thử mà không đụng sản phẩm).
 */
import fs from 'node:fs';
import path from 'node:path';
import { docDs, ghiDs, GOC, DS_JSON } from '../lib/linh-vat-ds.mjs';
import { kiemMoTa, chuanHoaMoTa } from './luoc-do.mjs';
import { sinhHinh } from './sinh.mjs';
import { dungTieng } from './tieng.mjs';
import { trinhDuyet, chayPy, DUNG_PY, KHUNG_PY } from './trinh.mjs';

const ghi = (f, d) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, d); };
const kb = (b) => `${(b / 1024).toFixed(1)} KB`;

/** Đảm bảo gốc `goc` có danh-sach.json (thư mục thử thì chép từ kho này) và trả danh sách. */
export function nhapGoc(goc) {
  const f = path.join(goc, DS_JSON);
  if (!fs.existsSync(f)) {
    if (path.resolve(goc) === path.resolve(GOC)) throw new Error(`thiếu ${DS_JSON}`);
    ghiDs(goc, docDs(GOC));
    // chép luôn hình, CSS, tiếng kêu của con vẽ tay để kiểm và dựng khung trong thư mục thử đủ dữ liệu
    for (const sub of ['hinh', 'keu']) {
      const from = path.join(GOC, 'assets', 'linh-vat', sub);
      for (const n of fs.readdirSync(from)) {
        const dst = path.join(goc, 'assets', 'linh-vat', sub, n);
        if (!fs.existsSync(dst)) { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(path.join(from, n), dst); }
      }
    }
  }
  return docDs(goc);
}

/** Danh sách để kiểm mô tả: của thư mục thử nếu đã có, không thì của kho này (chỉ đọc, chưa ghi gì). */
function dsDoc(goc) {
  return fs.existsSync(path.join(goc, DS_JSON)) ? docDs(goc) : docDs(GOC);
}

export function ctxKiem(ds, choGhiDe) {
  return { nhac: ds.nhac.map((n) => n.ma), con: ds.con.map((c) => c.ma), keuCo: ds.con.filter((c) => /\.mp3$/.test(c.keu)).map((c) => c.ma), choGhiDe };
}

/**
 * Tạo (hoặc dựng lại) một con. opts: { goc, khung: bool, anh: bool, ghiDe: bool }.
 * → { ok, ma, loi, canhBao, tep: [..], khung, anh, ghiChu }  (chưa chạy kiem: lệnh gọi lo)
 */
export function tao(raw, opts = {}) {
  const goc = path.resolve(opts.goc || GOC);
  const ds0 = dsDoc(goc);
  const cu = raw && typeof raw === 'object' ? ds0.con.find((c) => c.ma === raw.ma) : null;
  const choGhiDe = !!cu && cu.kieu === 'xuong';
  const r = kiemMoTa(raw, ctxKiem(ds0, choGhiDe || !!opts.ghiDe));
  if (cu && cu.kieu === 'rieng') r.loi.push({ duong: 'ma', mot: `"${cu.ma}" là con vẽ tay, không ghi đè được`, goi: `${cu.ma}2`, chu: `ma: "${cu.ma}" là con vẽ tay, không ghi đè được. Gần đúng nhất: "${cu.ma}2"` });
  if (r.loi.length) return { ok: false, ma: raw && raw.ma, loi: r.loi, canhBao: r.canhBao, tep: [] };
  const ds = nhapGoc(goc);   // chỉ tới đây mới chép dữ liệu nền vào thư mục thử
  const mt = r.mt;
  const ma = mt.ma;
  const h = sinhHinh(mt);
  const dir = path.join(goc, 'assets', 'linh-vat');
  const tep = [];
  const w = (rel, d) => { ghi(path.join(goc, rel), d); tep.push({ tep: rel.split(path.sep).join('/'), byte: Buffer.byteLength(d) }); };
  w(path.join('assets', 'linh-vat', 'hinh', `${ma}.js`), h.js);
  w(path.join('assets', 'linh-vat', 'hinh', `${ma}.css`), h.css);
  w(path.join('assets', 'linh-vat', 'mo-ta', `${ma}.json`), `${JSON.stringify(chuanHoaMoTa(mt), null, 2)}\n`);
  let keu;
  if (typeof mt.keu === 'string') keu = ds.con.find((c) => c.ma === mt.keu).keu;
  else { keu = `keu-${ma}.wav`; const wav = dungTieng(mt.keu); ghi(path.join(dir, 'keu', keu), wav); tep.push({ tep: `assets/linh-vat/keu/${keu}`, byte: wav.length }); }
  const muc = { ma, ten: mt.ten, loai: mt.loai, ta: mt.ta, nhac: mt.nhac, keu, kieu: 'xuong', nhan: mt.nhan, mat: '.mo', ve: mt.ve, giay_phep: mt.giay_phep };
  const i = ds.con.findIndex((c) => c.ma === ma);
  if (i >= 0) ds.con[i] = muc; else ds.con.push(muc);
  ghiDs(goc, ds);
  tep.push({ tep: DS_JSON.split(path.sep).join('/'), byte: 0 }, { tep: 'assets/linh-vat/danh-sach.js', byte: 0 });
  const out = { ok: true, ma, loi: [], canhBao: r.canhBao, tep, so_con: ds.con.length, khung: null, anh: null };
  const td = trinhDuyet();
  if (opts.khung !== false) {
    if (!td.py) out.khung = { dung: false, vi: `chưa dựng khung báo thức: ${td.vi}` };
    else {
      const k = chayPy(td.py, [KHUNG_PY, '--goc', goc, '--con', ma], { timeout: 900000 });
      out.khung = k.ok ? { dung: true, ra: 'assets/bao-thuc/khung/' } : { dung: false, vi: `dựng khung lỗi: ${(k.err || k.out).split('\n').filter(Boolean).slice(-2).join(' ')}` };
    }
  }
  if (opts.anh !== false) out.anh = xem(ma, { goc });
  return out;
}

/** Dựng ảnh xem (8 dáng × nhiều thời điểm, nền sáng và tối, ba cỡ thật). → { ra } hoặc { vi } khi không có Chromium. */
export function xem(ma, opts = {}) {
  const goc = path.resolve(opts.goc || GOC);
  const td = trinhDuyet();
  if (!td.py) return { dung: false, vi: `chưa dựng ảnh xem: ${td.vi}` };
  // kho này: .tmp/linh-vat/<mã>/xem.png; thư mục thử (--ra): <thư mục>/xem/<mã>.png (đường dẫn ngắn, không lồng .tmp)
  const ra = path.resolve(goc) === path.resolve(GOC) ? path.join(goc, '.tmp', 'linh-vat', ma, 'xem.png') : path.join(goc, 'xem', `${ma}.png`);
  const r = chayPy(td.py, [DUNG_PY, 'xem', '--goc', goc, '--con', ma, '--ra', ra], { timeout: 300000 });
  return r.ok ? { dung: true, ra: path.relative(process.cwd(), ra) || ra, tuyet_doi: ra } : { dung: false, vi: `dựng ảnh lỗi: ${(r.err || r.out).split('\n').filter(Boolean).slice(-2).join(' ')}` };
}

/** Gỡ một con do công cụ tạo: xoá hình, CSS, mô tả, tiếng kêu riêng, khung báo thức; bỏ khỏi danh sách. Con vẽ tay: từ chối. */
export function bo(ma, opts = {}) {
  const goc = path.resolve(opts.goc || GOC);
  if (!fs.existsSync(path.join(goc, DS_JSON))) return { ok: false, loi: `${goc} không có ${DS_JSON}: chưa tạo con nào ở đó` };
  const ds = docDs(goc);
  const c = ds.con.find((x) => x.ma === ma);
  if (!c) return { ok: false, loi: `không có con "${ma}" (hiện có: ${ds.con.map((x) => x.ma).join(', ')})` };
  if (c.kieu !== 'xuong') return { ok: false, loi: `"${ma}" là con vẽ tay: công cụ chỉ gỡ con do chính nó tạo (kieu "xuong")` };
  if (ds.con[0].ma === ma) return { ok: false, loi: `"${ma}" là con đầu danh sách (mặc định của Cài đặt), không gỡ được` };
  const xoa = [];
  const rm = (rel) => { const f = path.join(goc, rel); if (fs.existsSync(f)) { fs.rmSync(f); xoa.push(rel.split(path.sep).join('/')); } };
  rm(path.join('assets', 'linh-vat', 'hinh', `${ma}.js`));
  rm(path.join('assets', 'linh-vat', 'hinh', `${ma}.css`));
  rm(path.join('assets', 'linh-vat', 'mo-ta', `${ma}.json`));
  if (c.keu === `keu-${ma}.wav`) rm(path.join('assets', 'linh-vat', 'keu', c.keu));
  for (const p of ['ring', 'sleep', 'cheer', 'snooze']) rm(path.join('assets', 'bao-thuc', 'khung', `${ma}-${p}.png`));
  const kj = path.join(goc, 'assets', 'bao-thuc', 'khung', 'khung.json');
  if (fs.existsSync(kj)) {
    // sửa theo dòng (khung.json do tools/linh-vat-khung.py ghi, indent 1): bỏ đúng khối của con, giữ nguyên mọi byte còn lại
    const L = fs.readFileSync(kj, 'utf8').split('\n');
    const i0 = L.findIndex((x) => x === `  "${ma}": {`);
    if (i0 >= 0) {
      let i1 = i0 + 1;
      while (i1 < L.length && !/^ {2}\}/.test(L[i1])) i1 += 1;
      const cuoi = !L[i1].endsWith(',');
      L.splice(i0, i1 - i0 + 1);
      if (cuoi && i0 > 0 && L[i0 - 1].endsWith(',')) L[i0 - 1] = L[i0 - 1].slice(0, -1);
      fs.writeFileSync(kj, L.join('\n'));
      xoa.push('assets/bao-thuc/khung/khung.json (bỏ mục)');
    }
  }
  const md = path.join(goc, 'assets', 'linh-vat', 'mo-ta');
  if (fs.existsSync(md) && !fs.readdirSync(md).length) fs.rmdirSync(md);
  const tmp = path.join(goc, '.tmp', 'linh-vat', ma);
  if (fs.existsSync(tmp)) { fs.rmSync(tmp, { recursive: true }); xoa.push(`.tmp/linh-vat/${ma}/`); }
  const xemThu = path.join(goc, 'xem', `${ma}.png`);
  if (fs.existsSync(xemThu)) { fs.rmSync(xemThu); xoa.push(`xem/${ma}.png`); }
  ds.con = ds.con.filter((x) => x.ma !== ma);
  ghiDs(goc, ds);
  xoa.push('assets/linh-vat/danh-sach.json, danh-sach.js (bỏ mục)');
  return { ok: true, ma, da_xoa: xoa, so_con: ds.con.length };
}

export { kb };
