/**
 * Thư viện bộ phận SVG có tham số (tô hai lớp, cắt theo hình). Dùng chung tên lớp với chuyen-dong.mjs.
 */
import { n, muot, KHUNG } from './xuong.mjs';
import { bienBoPhan } from './svg-an-toan.mjs';
import { tron } from './mau.mjs';

const SW = 4;
export const f = (...a) => a.map(n).join(' ');
const tf = (x, y, rot = 0, s = 1, mirror = false) => `translate(${f(x, y)})${mirror ? ' scale(-1 1)' : ''}${rot ? ` rotate(${n(rot)})` : ''}${s !== 1 ? ` scale(${n(s)})` : ''}`;

/** Một hình tô hai lớp: viền + lớp dưới đậm, lớp trên sáng dịch lên trái (cắt theo hình), điểm sáng, nét thêm trong hình. */
export function hinh(X, ten, d, vai, o = {}) {
  const id = X.id(ten);
  X.defs.push(`<path id="${id}" d="${d}"/>`);
  X.defs.push(`<clipPath id="${id}-c"><use href="#${id}"/></clipPath>`);
  const C = X.C;
  const dx = o.dx ?? 2.5; const dy = o.dy ?? 4;
  let s = `<use href="#${id}" fill="${C[`${vai}D`]}" stroke="${o.vien || C.vien}" stroke-width="${o.sw ?? SW}" stroke-linejoin="round"/>`;
  s += `<g clip-path="url(#${id}-c)"><use href="#${id}" fill="${C[vai]}" transform="translate(${f(-dx, -dy)})"/>`;
  if (o.hi) s += `<ellipse cx="${n(o.hi[0])}" cy="${n(o.hi[1])}" rx="${n(o.hi[2])}" ry="${n(o.hi[3])}" transform="rotate(${n(o.hi[4] || 0)} ${f(o.hi[0], o.hi[1])})" fill="${C[`${vai}L`]}" opacity=".62"/>`;
  if (o.trong) s += o.trong;
  s += '</g>';
  return s;
}

/** Hình đơn giản một lớp có viền (bộ phận nhỏ). */
const don = (d, fill, o = {}) => `<path d="${d}" fill="${fill}"${o.vien ? ` stroke="${o.vien}" stroke-width="${o.sw ?? 3}" stroke-linejoin="round"` : ''}${o.op ? ` opacity="${o.op}"` : ''}/>`;
const net = (d, mau, w, o = {}) => `<path d="${d}" fill="none" stroke="${mau}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o.op ? ` opacity="${o.op}"` : ''}/>`;
const elip = (cx, cy, rx, ry, fill, o = {}) => `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}" fill="${fill}"${o.vien ? ` stroke="${o.vien}" stroke-width="${o.sw ?? 3}"` : ''}${o.op ? ` opacity="${o.op}"` : ''}${o.rot ? ` transform="rotate(${n(o.rot)} ${f(cx, cy)})"` : ''}/>`;

/** Màu theo tên vai ('chinh' | 'phu' | 'bung' | 'nhan' | 'vien'). */
const vaiMau = (X, v) => (['chinh', 'phu', 'bung', 'nhan', 'vien'].includes(v) ? v : 'chinh');

// ---------- Tai ----------
const TAI_HINH = {
  nhon: { len: 66, tilt: 17, o: 'M-20 4C-22 -22 -8 -48 6 -66C18 -46 28 -24 24 4Z', i: 'M-9 0C-10 -18 -2 -36 6 -48C13 -34 17 -16 14 0Z', hi: [-6, -34, 5, 13, 18] },
  tron: { len: 42, tilt: 6, o: 'M-24 -16A26 25 0 1 1 28 -16A26 25 0 1 1 -24 -16Z', i: 'M-11 -16A14 13 0 1 1 15 -16A14 13 0 1 1 -11 -16Z', hi: [-8, -26, 7, 4, -30] },
  dai: { len: 94, tilt: 13, o: 'M-16 4C-24 -30 -14 -70 2 -92C16 -70 24 -30 16 4Z', i: 'M-7 0C-12 -28 -6 -58 2 -76C10 -58 13 -28 8 0Z', hi: [-8, -52, 4, 22, 8] },
  cup: { len: 64, tilt: -16, o: 'M-6 -4C16 -6 34 8 36 32C38 54 22 70 8 66C-4 62 -10 40 -12 20C-12 8 -10 -2 -6 -4Z', i: 'M-1 5C12 5 24 14 26 32C27 46 18 56 9 53C0 50 -4 36 -6 22Z', hi: [10, 14, 9, 5, 30] },
  sung: { len: 40, tilt: 40, o: 'M-12 2C-16 -14 -6 -30 6 -38C14 -26 18 -10 14 2Z', i: 'M-5 0C-7 -10 -1 -20 6 -26C10 -18 12 -8 9 0Z', hi: [-4, -22, 3, 8, 15] },
};
export const TAI_DAI = Object.fromEntries(Object.entries(TAI_HINH).map(([k, v]) => [k, v.len]));

/** Vị trí gốc tai trên đầu và hệ số thu nhỏ cho khỏi tràn khung. */
export function taiViTri(L, mt) {
  const dang = mt.tai.dang;
  const te = dang === 'cup' ? 0.24 : dang === 'tron' ? 0.15 : 0.17;
  const wx = L.dau.w(te) * (dang === 'cup' ? 0.9 : 0.86);
  const ax = 200 + wx; const ay = L.dau.y(te) + (dang === 'cup' ? 4 : 2);
  const H = TAI_HINH[dang];
  let co = mt.tai.co;
  if (dang !== 'cup' && H) co = Math.min(co, (ay - 24) / (H.len * Math.cos((H.tilt * Math.PI) / 180)));
  return { ax, ay, co: Math.max(0.35, co), ay0: ay };
}

export function ve_tai(X) {
  const { mt, L, C } = X;
  const dang = mt.tai.dang;
  if (dang === 'khong' && !mt.bo_phan_rieng.tai) return '';
  const p = taiViTri(L, mt);
  X.taiP = p;
  let out = '';
  for (const [lop, mirror] of [['T', true], ['P', false]]) {
    const ax = mirror ? 400 - p.ax : p.ax;
    let thanTai;
    if (mt.bo_phan_rieng.tai) thanTai = bienBoPhan(mt.bo_phan_rieng.tai, C);
    else {
      const H = TAI_HINH[dang];
      const vai = vaiMau(X, mt.tai.mau);
      const trong = mt.tai.trong;
      const inner = trong === 'khong' ? '' : trong === 'ma' ? don(H.i, tron(C.ma, C.bung, 0.35)) : don(H.i, trong === 'phu' ? C.phu : C.bung);
      thanTai = hinh(X, `tai${lop}`, H.o, vai, { hi: H.hi, trong: inner, dx: 2, dy: 3 });
      if (dang === 'sung') {
        const gac = 'M-16 0C-22 -26 -20 -46 -30 -66M-21 -26C-30 -30 -38 -40 -40 -52M-25 -48C-22 -58 -18 -66 -14 -72';
        thanTai = net(gac, C.vien, 15) + net(gac, tron(C.nhan, '#fff', 0.1), 8.5) + thanTai;
      }
    }
    out += `<g class="tai ${lop}"><g transform="${tf(ax, p.ay, TAI_HINH[dang] ? TAI_HINH[dang].tilt : 0, p.co, mirror)}">${thanTai}</g></g>`;
  }
  return out;
}

// ---------- Mắt ----------
function mat1(X, dang, co) {
  const { C } = X;
  const hl = (cx, cy, r, op = 1) => `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="#fff"${op < 1 ? ` opacity="${op}"` : ''}/>`;
  const iris = (cx, cy, rx, ry) => `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}" fill="${C.nhanL}" opacity=".42"/>`;
  switch (dang) {
    case 'hat': return `<g transform="scale(${n(co)})"><circle r="7.6" fill="${C.mat}"/>${hl(2.4, -2.6, 2.7)}</g>`;
    case 'oval': return `<g transform="scale(${n(co)})"><ellipse rx="10.5" ry="15" fill="${C.mat}"/>${iris(0, 7.6, 6.2, 4.2)}${hl(3.6, -6, 4.8)}${hl(-3.2, 6.2, 2.2, 0.92)}${hl(4.8, 1.5, 1.2, 0.85)}</g>`;
    case 'to': return `<g transform="scale(${n(co)})"><circle r="19" fill="#fffdf5" stroke="${C.vien}" stroke-width="3.2"/><circle cx="1.5" cy="2" r="11.5" fill="${C.mat}"/>${iris(1.5, 7.2, 6.8, 3.6)}${hl(5.4, -3, 4.8)}${hl(-2.4, 6.6, 2.1, 0.92)}${hl(6.2, 3.5, 1.2, 0.85)}</g>`;
    default: return `<g transform="scale(${n(co)})"><circle r="13.5" fill="${C.mat}"/>${iris(0, 6.6, 7.4, 4.2)}${hl(4.6, -5, 5.4)}${hl(-4.2, 5.4, 2.5, 0.92)}${hl(5.8, 1.8, 1.3, 0.85)}</g>`;
  }
}

export function ve_mat(X) {
  const { mt, L, C } = X;
  const { y, dx } = L.mat;
  const co = mt.mat.co;
  const pos = (s) => `<g transform="translate(${f(200 + s * dx, y)})">`;
  let mo = '';
  let nham = '';
  let vui = '';
  const rieng = mt.bo_phan_rieng.mat ? bienBoPhan(mt.bo_phan_rieng.mat, C) : null;
  for (const s of [-1, 1]) {
    mo += `${pos(s)}${rieng || mat1(X, mt.mat.dang, co)}</g>`;
    const w = (mt.mat.dang === 'to' ? 15 : mt.mat.dang === 'hat' ? 8 : 11) * co;
    nham += `${pos(s)}${net(`M${f(-w, 0)}Q0 ${n(w * 0.85)} ${f(w, 0)}`, C.mat, 3.8)}</g>`;
    vui += `${pos(s)}${net(`M${f(-w, w * 0.4)}Q0 ${n(-w * 0.95)} ${f(w, w * 0.4)}`, C.mat, 3.8)}</g>`;
  }
  return `<g class="mat"><g class="mo"><g class="ng">${mo}</g></g><g class="nham">${nham}</g><g class="vui">${vui}</g></g>`;
}

export function ve_ma(X) {
  const { L, C, mt } = X;
  const x = L.mat.dx + 26 * mt.mat.co;
  const y = L.mat.y + 19 * mt.mat.co;
  const lx = 200 - x; const rx = 200 + x;
  const ticks = `M${f(lx - 4, y + 2)}l2.5 -4M${f(lx + 3, y + 2)}l2.5 -4M${f(rx - 4, y + 2)}l2.5 -4M${f(rx + 3, y + 2)}l2.5 -4`;
  return `<g class="mh">${elip(lx, y, 13.5, 8.2, C.ma, { op: '.76' })}${elip(rx, y, 13.5, 8.2, C.ma, { op: '.76' })}${net(ticks, C.maL, 1.8, { op: '.85' })}</g>`;
}

// ---------- Mõm ----------
const HAM = (cy, rx = 10.5, ry = 8.5) => `<g class="ham"><ellipse cx="0" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}" fill="#5e2330" stroke="#3b1621" stroke-width="2"/><ellipse cx="0" cy="${n(cy + ry * 0.55)}" rx="${n(rx * 0.6)}" ry="${n(ry * 0.48)}" fill="#f27d92"/></g>`;

export function ve_mom(X) {
  const { mt, L, C } = X;
  const mm = L.mom;
  const open = (inner) => `<g class="mom"><g transform="translate(${f(mm.x, mm.y)})">${inner}</g></g>`;
  if (mt.bo_phan_rieng.mom) return open(bienBoPhan(mt.bo_phan_rieng.mom, C));
  const mat = C.mat;
  switch (mt.mom.dang) {
    case 'cho':
      return open(`${elip(0, 9, 28, 20, C.bungD, { vien: C.vien, sw: 3.4 })}${elip(-1.5, 7, 26.5, 18.5, C.bung)}${elip(0, -3, 10, 7, C.vien)}${elip(-2.8, -5.4, 3.2, 1.9, '#fff', { op: '.7' })}`
        + `<g class="ms">${net('M0 4V10M0 10Q-8 17 -15 11.5M0 10Q8 17 15 11.5', mat, 3)}</g>${HAM(17)}`);
    case 'heo':
      return open(`${elip(0, 9, 25, 18, C.maL, { vien: C.vien, sw: 3.4 })}${elip(-1.5, 7.5, 23, 15.5, tron(C.maL, '#fff', 0.35), { op: '.8' })}${elip(-8.5, 9, 3.4, 5.6, C.vien)}${elip(8.5, 9, 3.4, 5.6, C.vien)}`
        + `<g class="ms">${net('M-9 31Q0 38 9 31', mat, 3.2)}</g>${HAM(33, 9.5, 7.5)}`);
    case 'mo_vit':
      return open(`<g transform="translate(0 4)">${hinh(X, 'mom', 'M-31 -2C-31 -15 31 -15 31 -2C31 13 17 23 0 23C-17 23 -31 13 -31 -2Z', 'nhan', { hi: [-10, -5, 11, 4, -5], sw: 3.4 })}${net('M-25 4Q0 11 25 4', C.vien, 2.6, { op: '.8' })}${elip(-9, -6, 2.1, 1.5, C.vien)}${elip(9, -6, 2.1, 1.5, C.vien)}</g>`);
    case 'mo_nhon':
      return open(`<g transform="translate(0 2)">${hinh(X, 'mom', 'M-17 -2Q0 -14 17 -2Q10 15 0 22Q-10 15 -17 -2Z', 'nhan', { hi: [-4, -2, 8, 3, -8], sw: 3.4 })}${net('M-12 5Q0 11 12 5', C.vien, 2.4, { op: '.75' })}</g>`);
    case 'voi': {
      const d = 'M0 -6C4 24 1 48 -20 66';
      return `<g class="mom"><g transform="translate(${f(mm.x, mm.y)})">${net(d, C.vien, 41)}${net(d, C.chinhD, 33)}<g transform="translate(-2.6 -1)">${net(d, C.chinh, 27)}</g>${net('M-8 6C-5 26 -9 44 -22 60', C.chinhL, 5.5, { op: '.6' })}`
        + `${net('M-14 22q9 4 16 0M-15 34q9 4 15 -1M-20 46q8 3 14 -2', C.chinhD, 2.6, { op: '.85' })}${elip(-21, 66, 6.5, 4.4, C.vien)}</g></g>`;
    }
    case 'meo':
      return open(`<g class="ms">${net('M0 5V9M0 9Q-5.5 14.5 -11 9.5M0 9Q5.5 14.5 11 9.5', mat, 3)}</g>${don('M-6.6 -2.6Q0 -6.4 6.6 -2.6Q3.6 3.6 0 5.2Q-3.6 3.6 -6.6 -2.6Z', C.maD, { vien: C.vien, sw: 2 })}`
        + `${net('M-27 0L-58 -5M-28 7L-60 8M-27 14L-55 20M27 0L58 -5M28 7L60 8M27 14L55 20', C.bungL, 2.2, { op: '.9' })}${HAM(13, 9.5, 8)}`);
    default:
      return open(`<g class="ms">${net('M-9 2Q0 12 9 2', mat, 3.4)}</g>${HAM(7, 9.5, 8)}`);
  }
}

// ---------- Đuôi ----------
export function ve_duoi(X) {
  const { mt, L, C } = X;
  if (mt.duoi.dang === 'khong' && !mt.bo_phan_rieng.duoi) return '';
  const { x, y } = L.duoi;
  const co = mt.duoi.co;
  const vai = vaiMau(X, mt.duoi.mau);
  let inner;
  if (mt.bo_phan_rieng.duoi) inner = bienBoPhan(mt.bo_phan_rieng.duoi, C);
  else {
    switch (mt.duoi.dang) {
      case 'xu': {
        const d = 'M-6 8C30 8 74 -14 72 -64C70 -86 56 -98 46 -94C54 -76 44 -58 28 -48C12 -38 -2 -34 -14 -22Z';
        const tip = 'M40 -104L90 -104L90 -44C70 -56 60 -70 52 -86Z';
        inner = hinh(X, 'duoi', d, vai, { hi: [34, -30, 8, 24, 40], trong: `<path d="M44 -110L96 -110L96 -58C76 -62 58 -64 38 -74Z" fill="${C.bung}"/>` });
        void tip;
        break;
      }
      case 'dai': {
        const d = 'M0 4C44 10 66 -22 58 -66';
        inner = `${net(d, C.vien, 21)}${net(d, C[`${vai}D`], 15)}<g transform="translate(-1.6 -1.6)">${net(d, C[vai], 11.5)}</g>`;
        break;
      }
      case 'tron':
        inner = hinh(X, 'duoi', 'M-18 4A24 24 0 1 1 30 4A24 24 0 1 1 -18 4Z', vai === 'chinh' ? 'bung' : vai, { hi: [-4, -14, 8, 5, -30] });
        inner = `<g transform="translate(14 -6)">${inner}</g>`;
        break;
      case 'xoan': {
        const d = 'M0 4C18 -2 30 12 18 20C10 24 4 16 11 12';
        inner = `${net(d, C.vien, 11)}${net(d, C[vai], 6.5)}`;
        break;
      }
      default:
        inner = hinh(X, 'duoi', 'M-8 6C-10 -10 6 -22 22 -16C34 -10 32 8 16 12C6 14 -4 14 -8 6Z', vai === 'chinh' ? 'bung' : vai, { hi: [10, -8, 6, 3, -20] });
    }
  }
  return `<g class="duoi"><g transform="${tf(x, y, 0, co)}">${inner}</g></g>`;
}

// ---------- Tay ----------
const TAY_HINH = {
  tay: { o: 'M-9 -2C-13 14 -11 30 -5 37C1 42 11 38 12 29C13 17 11 5 9 -2Z', hi: [-3, 13, 3, 8, 8], rot: -9 },
  canh: { o: 'M-6 -4C14 -2 28 14 26 40C25 56 20 70 14 78C10 66 4 52 -2 38C-8 24 -10 6 -6 -4Z', hi: [2, 22, 4, 16, 10], rot: -7, line: 'M6 24Q15 38 13 56M0 20Q6 34 4 50' },
  vay: { o: 'M-10 -2C-26 10 -38 32 -30 52C-24 62 -12 56 -6 46C2 32 8 14 10 -2Z', hi: [-12, 22, 4, 14, 20], rot: -16 },
};
export function ve_tay(X) {
  const { mt, L, C } = X;
  if (mt.tay.dang === 'khong' && !mt.bo_phan_rieng.tay) return '';
  const co = mt.tay.co;
  const H = TAY_HINH[mt.tay.dang] || TAY_HINH.tay;
  const vai = vaiMau(X, mt.tay.mau);
  let out = '';
  for (const [lop, mirror] of [['T', true], ['P', false]]) {
    const s = L.vai[lop];
    let inner;
    if (mt.bo_phan_rieng.tay) inner = bienBoPhan(mt.bo_phan_rieng.tay, C);
    else inner = hinh(X, `tay${lop}`, H.o, vai, { hi: H.hi, trong: H.line ? net(H.line, C[`${vai}D`], 2.6, { op: '.8' }) : '' });
    out += `<g class="tay ${lop}"><g transform="${tf(s.x, s.y, H.rot, co, mirror)}">${inner}</g></g>`;
  }
  return out;
}

// ---------- Chân ----------
export function ve_chan(X) {
  const { mt, L, C } = X;
  if (mt.chan.dang === 'khong' && !mt.bo_phan_rieng.chan) return '';
  const co = mt.chan.co;
  const vaiM = vaiMau(X, mt.chan.mau);
  const vai = mt.chan.dang === 'vit' && mt.chan.mau === 'chinh' ? 'nhan' : vaiM;
  let out = '';
  for (const [lop, mirror] of [['T', true], ['P', false]]) {
    const s = L.chan[lop];
    let inner;
    if (mt.bo_phan_rieng.chan) inner = bienBoPhan(mt.bo_phan_rieng.chan, C);
    else if (mt.chan.dang === 'banh') inner = hinh(X, `chan${lop}`, 'M-28 0C-28 -14 28 -14 28 0C28 12 14 15 0 15C-14 15 -28 12 -28 0Z', vai, { hi: [-9, -5, 9, 3.4, -8], trong: net('M-9 4V11M0 5V12.4M9 4V11', C[`${vai}D`], 2.4, { op: '.9' }) });
    else if (mt.chan.dang === 'vit') inner = hinh(X, `chan${lop}`, 'M-27 6C-25 -9 -8 -11 0 -10C8 -11 25 -9 27 6C16 16 8 10 0 13C-8 10 -16 16 -27 6Z', vai, { hi: [-8, -4, 8, 3, -8], trong: net('M-9 0V8M9 0V8', C[`${vai}D`], 2.2) });
    else if (mt.chan.dang === 'mong') inner = hinh(X, `chan${lop}`, 'M-19 -7Q0 -14 19 -7L22 8Q0 15 -22 8Z', mt.chan.mau === 'chinh' ? 'vien' : vai, { hi: [-8, -3, 7, 2.6, -6], sw: 3 });
    else inner = hinh(X, `chan${lop}`, 'M-25 0C-25 -13 25 -13 25 0C25 11 12 14 0 14C-12 14 -25 11 -25 0Z', vai, { hi: [-8, -5, 8, 3, -8] });
    out += `<g class="chan ${lop}"><g transform="translate(${f(s.x * (mirror ? 1 : 1), s.y)}) scale(${n(co)})">${inner}</g></g>`;
  }
  return out;
}

// ---------- Thân, đầu, hoa văn ----------
export function ve_than(X) {
  const { L, C, mt } = X;
  const T = L.than;
  const clipId = `${X.id('than')}-c`;
  let body;
  if (mt.bo_phan_rieng.than) body = bienBoPhan(mt.bo_phan_rieng.than, C);
  else {
    const pat = ve_hoa_van_than(X, clipId);
    body = hinh(X, 'than', T.d, 'chinh', { hi: [200 - T.a * 0.42, T.top + T.h * 0.3, T.a * 0.2, T.h * 0.14, -30], trong: pat });
  }
  return `<g class="tm">${body}</g>`;
}

function ve_hoa_van_than(X) {
  const { L, C, mt } = X;
  const T = L.than;
  let s = '';
  const hv = mt.hoa_van;
  if (hv.includes('bung_sang')) {
    s += `<ellipse cx="200" cy="${n(T.top + T.h * 0.64)}" rx="${n(T.a * 0.54)}" ry="${n(T.h * 0.42)}" fill="${C.bungD}"/><ellipse cx="198.6" cy="${n(T.top + T.h * 0.62)}" rx="${n(T.a * 0.52)}" ry="${n(T.h * 0.4)}" fill="${C.bung}"/>`;
  }
  if (hv.includes('dom')) {
    for (const [dx, t, rx, ry] of [[-34, 0.3, 9, 7], [32, 0.46, 10, 8], [-28, 0.74, 8, 6], [12, 0.2, 6, 5], [38, 0.78, 7, 5.5]]) {
      s += elip(200 + dx * (T.a / 58), T.top + T.h * t, rx, ry, C.phu, { op: '.85' });
    }
  }
  if (hv.includes('soc')) {
    for (const t of [0.26, 0.46, 0.66]) {
      const y = T.top + T.h * t; const w = T.w(t);
      s += net(`M${f(200 - w - 4, y)}Q${f(200 - w + 14, y - 5)} ${f(200 - w + 32, y + 3)}M${f(200 + w + 4, y)}Q${f(200 + w - 14, y - 5)} ${f(200 + w - 32, y + 3)}`, C.phu, 9.5);
    }
  }
  return s;
}

export function ve_hoa_van_sau(X) {
  const { L, C, mt } = X;
  const T = L.than;
  let s = '';
  if (mt.hoa_van.includes('gai')) {
    const cx = 200; const cy = T.top + T.h * 0.45;
    let sp = '';
    for (let i = 0; i < 9; i += 1) {
      const ang = (Math.PI * (0.78 + (i * 1.44) / 8)) ; // quanh lưng, từ trái dưới qua đỉnh tới phải dưới
      const rr = T.a + 14; const ry = T.h * 0.55 + 14;
      const bx = cx + rr * Math.cos(ang); const by = cy + ry * Math.sin(ang);
      const tx = cx + (rr + 36) * Math.cos(ang); const ty = cy + (ry + 34) * Math.sin(ang);
      const nx = -Math.sin(ang) * 13; const ny = Math.cos(ang) * 13;
      sp += `<path d="M${f(bx - nx, by - ny)}L${f(tx, ty)}L${f(bx + nx, by + ny)}Z" fill="${C.phu}" stroke="${C.vien}" stroke-width="3.4" stroke-linejoin="round"/>`;
    }
    s += `<g class="gai">${sp}</g>`;
  }
  return s;
}

/** Mai rùa vẽ ĐÈ lên thân (nhìn từ phía trước hơi cao): mái vòm có sáu cạnh và viền sáng ở đáy. Đặt giữa thân và chân. */
export function ve_mai_truoc(X) {
  const { L, C, mt } = X;
  if (!mt.hoa_van.includes('mai_rua')) return '';
  const T = L.than;
  const yT = T.top + 6; const yB = T.bot - 8; const wS = T.a + 12; const h = yB - yT;
  const d = `M${f(200 - wS, yB)}C${f(200 - wS - 6, yT + h * 0.34)} ${f(200 - wS * 0.58, yT)} ${f(200, yT)}C${f(200 + wS * 0.58, yT)} ${f(200 + wS + 6, yT + h * 0.34)} ${f(200 + wS, yB)}Q${f(200, yB + 14)} ${f(200 - wS, yB)}Z`;
  const hex = (cx, cy, r) => { const p = [0, 1, 2, 3, 4, 5].map((i) => [cx + r * Math.cos((Math.PI / 3) * i + Math.PI / 6), cy + r * 0.86 * Math.sin((Math.PI / 3) * i + Math.PI / 6)]); return `M${p.map((q) => f(q[0], q[1])).join('L')}Z`; };
  const r0 = Math.min(26, wS * 0.3);
  const lines = net(hex(200, yT + h * 0.46, r0), C.phuD, 3.4, { op: '.9' })
    + net(hex(200 - r0 * 1.78, yT + h * 0.5, r0 * 0.86), C.phuD, 3.4, { op: '.8' }) + net(hex(200 + r0 * 1.78, yT + h * 0.5, r0 * 0.86), C.phuD, 3.4, { op: '.8' })
    + net(hex(200 - r0 * 0.9, yT + h * 0.46 + r0 * 1.5, r0 * 0.7), C.phuD, 3.2, { op: '.7' }) + net(hex(200 + r0 * 0.9, yT + h * 0.46 + r0 * 1.5, r0 * 0.7), C.phuD, 3.2, { op: '.7' });
  const vanh = `<path d="M${f(200 - wS + 1, yB - 9)}Q${f(200, yB + 4)} ${f(200 + wS - 1, yB - 9)}L${f(200 + wS, yB)}Q${f(200, yB + 14)} ${f(200 - wS, yB)}Z" fill="${C.bung}" opacity=".92"/>`;
  return `<g class="mai">${hinh(X, 'mai', d, 'phu', { hi: [200 - wS * 0.42, yT + h * 0.22, wS * 0.2, 7, -24], trong: lines + vanh, dy: 5 })}</g>`;
}

export function ve_dau(X) {
  const { L, C, mt } = X;
  const D = L.dau;
  if (mt.bo_phan_rieng.dau) return bienBoPhan(mt.bo_phan_rieng.dau, C);
  let trong = '';
  const hv = mt.hoa_van;
  if (hv.includes('mat_na')) {
    const cyy = D.cy + D.ry * 0.5;
    const el = (dx, y, rx, ry, k) => `<ellipse cx="${n(200 + dx - k)}" cy="${n(y - k)}" rx="${n(rx)}" ry="${n(ry)}"/>`;
    const grp = (k, fill) => `<g fill="${fill}">${el(-D.rx * 0.48, cyy, D.rx * 0.62, D.ry * 0.5, k)}${el(D.rx * 0.48, cyy, D.rx * 0.62, D.ry * 0.5, k)}${el(0, D.cy + D.ry * 0.62, D.rx * 0.5, D.ry * 0.42, k)}</g>`;
    trong += grp(0, C.bungD) + grp(1.6, C.bung);
  }
  if (hv.includes('dom')) {
    for (const [dx, t, rx, ry] of [[-30, 0.2, 7, 5.5], [24, 0.16, 6, 5], [-4, 0.1, 5, 4]]) trong += elip(200 + dx * (D.rx / 84), D.y(t), rx, ry, C.phu, { op: '.85' });
  }
  if (hv.includes('soc')) {
    trong += net(`M200 ${n(D.top - 2)}V${n(D.top + 30)}M${f(174, D.top + 4)}Q${f(172, D.top + 18)} ${f(178, D.top + 30)}M${f(226, D.top + 4)}Q${f(228, D.top + 18)} ${f(222, D.top + 30)}`, C.phu, 9);
    trong += net(`M${f(200 - D.rx - 2, D.cy + 4)}h26M${f(200 - D.rx - 2, D.cy + 22)}h24M${f(200 + D.rx + 2, D.cy + 4)}h-26M${f(200 + D.rx + 2, D.cy + 22)}h-24`, C.phu, 8.5);
  }
  return hinh(X, 'dau', D.d, 'chinh', { hi: [200 - D.rx * 0.42, D.top + D.ry * 0.3, D.rx * 0.26, D.ry * 0.13, -22], trong });
}

export function ve_gai_dau(X) {
  const { L, C, mt } = X;
  if (!mt.hoa_van.includes('gai')) return '';
  const D = L.dau;
  let sp = '';
  for (let i = 0; i < 7; i += 1) {
    const ang = Math.PI * (1.12 + (i * 0.76) / 6);
    const bx = 200 + (D.rx - 2) * Math.cos(ang); const by = D.cy + (D.ry - 2) * Math.sin(ang);
    const tx = 200 + (D.rx + 30) * Math.cos(ang); const ty = D.cy + (D.ry + 28) * Math.sin(ang);
    const nx = -Math.sin(ang) * 12; const ny = Math.cos(ang) * 12;
    sp += `<path d="M${f(bx - nx, by - ny)}L${f(tx, ty)}L${f(bx + nx, by + ny)}Z" fill="${C.phu}" stroke="${C.vien}" stroke-width="3.4" stroke-linejoin="round"/>`;
  }
  return sp;
}

// ---------- Phụ kiện ----------
export function ve_phu_kien_co(X) {
  const { L, C, mt } = X;
  const pk = mt.phu_kien;
  let s = '';
  const ny = L.co.y + 6;
  const nw = L.than.w(0.12) * 0.98 + 6;
  if (pk.includes('khan')) {
    const band = `M${f(200 - nw, ny - 6)}Q${f(200, ny + 16)} ${f(200 + nw, ny - 6)}L${f(200 + nw + 2, ny + 16)}Q${f(200, ny + 38)} ${f(200 - nw - 2, ny + 16)}Z`;
    s += hinh(X, 'khan', band, 'nhan', { hi: [200 - nw * 0.4, ny + 8, nw * 0.3, 4, 8], trong: net(`M${f(200 - nw * 0.62, ny + 14)}Q${f(200 - nw * 0.62, ny + 26)} ${f(200 - nw * 0.62 + 2, ny + 34)}M${f(200 + nw * 0.62, ny + 14)}Q${f(200 + nw * 0.62, ny + 26)} ${f(200 + nw * 0.62 - 2, ny + 34)}`, C.nhanL, 3.4, { op: '.7' }) });
    const dau = 'M0 0C8 14 11 36 5 62L-19 58C-15 36 -17 16 -22 4Z';
    s += `<g class="kd"><g transform="translate(${f(200 + nw * 0.46, ny + 22)}) rotate(-6)">${hinh(X, 'khan2', dau, 'nhan', { hi: [-8, 22, 3, 12, 6], trong: net('M-17 40L3 44M-18 50L4 54', C.nhanL, 3, { op: '.8' }) })}</g></g>`;
  }
  if (pk.includes('no')) {
    const cy = ny + 14;
    const w = 'M0 0C-14 -17 -36 -15 -36 0C-36 15 -14 17 0 0Z';
    s += `<g class="pk"><g transform="translate(${f(200, cy)})">${hinh(X, 'noT', w, 'nhan', { hi: [-24, -4, 8, 3, 10], sw: 3.4 })}<g transform="scale(-1 1)">${hinh(X, 'noP', w, 'nhan', { hi: [-24, -4, 8, 3, 10], sw: 3.4 })}</g>`
      + `${hinh(X, 'noK', 'M-9 -8Q0 -12 9 -8L10 7Q0 11 -10 7Z', 'nhan', { sw: 3.2, hi: [-3, -3, 3, 2, 0] })}<circle cx="-3" cy="-3.5" r="2" fill="#fff" opacity=".65"/></g></g>`;
  }
  return s;
}

export function ve_phu_kien_dau(X) {
  const { L, C, mt } = X;
  const pk = mt.phu_kien;
  const D = L.dau;
  let s = '';
  if (pk.includes('kinh')) {
    const r = 21 * mt.mat.co + 6;
    const y = L.mat.y; const dx = L.mat.dx;
    s += `<g class="pk">${net(`M${f(200 - dx + r, y)}Q200 ${n(y - 6)} ${f(200 + dx - r, y)}`, C.vien, 3.4)}`
      + `<circle cx="${n(200 - dx)}" cy="${n(y)}" r="${n(r)}" fill="#fff" fill-opacity=".22" stroke="${C.vien}" stroke-width="4"/><circle cx="${n(200 + dx)}" cy="${n(y)}" r="${n(r)}" fill="#fff" fill-opacity=".22" stroke="${C.vien}" stroke-width="4"/>`
      + `${net(`M${f(200 - dx - r, y)}L${f(200 - D.w(0.5) + 2, y - 2)}M${f(200 + dx + r, y)}L${f(200 + D.w(0.5) - 2, y - 2)}`, C.vien, 3.2)}</g>`;
  }
  if (pk.includes('mu_len')) {
    const tb = 0.34;
    const yb = D.y(tb); const wb = D.w(tb) + 3;
    const dome = `M${f(200 - wb, yb)}C${f(200 - wb - 4, yb - D.ry * 0.74)} ${f(200 + wb + 4, yb - D.ry * 0.74)} ${f(200 + wb, yb)}Z`;
    const brim = `M${f(200 - wb - 6, yb - 4)}Q${f(200 - wb - 8, yb + 16)} ${f(200 - wb + 8, yb + 17)}L${f(200 + wb - 8, yb + 17)}Q${f(200 + wb + 8, yb + 16)} ${f(200 + wb + 6, yb - 4)}Z`;
    const zig = net(`M${f(200 - wb + 8, yb - 14)}l8 -9l8 9l8 -9l8 9l8 -9l8 9l8 -9l8 9l8 -9l8 9l8 -9`, C.nhanL, 3.2, { op: '.9' });
    const top = D.top - D.ry * 0.08 + 6;
    s += `<g class="pk">${hinh(X, 'mu', dome, 'nhan', { hi: [200 - wb * 0.4, yb - D.ry * 0.36, wb * 0.2, 9, -20], trong: zig })}${hinh(X, 'vanh', brim, 'nhan', { sw: 3.6 })}`
      + `<g class="pom"><circle cx="200" cy="${n(top - 4)}" r="13" fill="${C.bungD}" stroke="${C.vien}" stroke-width="3.4"/><circle cx="198" cy="${n(top - 6)}" r="11" fill="${C.bung}"/></g></g>`;
  }
  if (pk.includes('hoa')) {
    const x = 200 + D.w(0.2) * 0.62; const y = D.y(0.16);
    let p = '';
    for (let i = 0; i < 5; i += 1) { const a = (Math.PI * 2 * i) / 5 - Math.PI / 2; p += `<circle cx="${n(x + 10.5 * Math.cos(a))}" cy="${n(y + 10.5 * Math.sin(a))}" r="8.2" fill="${C.nhan}" stroke="${C.vien}" stroke-width="2.6"/>`; }
    s += `<g class="pk">${p}<circle cx="${n(x)}" cy="${n(y)}" r="6" fill="#ffe27a" stroke="${C.vien}" stroke-width="2.4"/><circle cx="${n(x - 2)}" cy="${n(y - 2)}" r="2" fill="#fff" opacity=".82"/></g>`;
  }
  if (pk.includes('la')) {
    const y = D.top + 6;
    const la = 'M0 0C-18 -4 -30 -16 -30 -34C-12 -34 -2 -22 0 0Z';
    s += `<g class="pk"><g transform="translate(200 ${n(y)})">${hinh(X, 'laT', la, 'la', { sw: 3.2, hi: [-18, -22, 3, 8, 40] })}<g transform="scale(-1 1)">${hinh(X, 'laP', la, 'la', { sw: 3.2, hi: [-18, -22, 3, 8, 40] })}</g><circle cx="-18" cy="-21" r="2.6" fill="#fff" opacity=".78"/></g></g>`;
  }
  if (mt.bo_phan_rieng.phu_kien) s += `<g class="pk">${bienBoPhan(mt.bo_phan_rieng.phu_kien, C)}</g>`;
  if (mt.bo_phan_rieng.hoa_van) s += bienBoPhan(mt.bo_phan_rieng.hoa_van, C);
  return s;
}

// ---------- Bóng, hiệu ứng ----------
export function ve_bong(X) {
  const { C } = X;
  return `<g class="bong"><ellipse cx="200" cy="344" rx="${n(78 * Math.min(1.25, X.mt.than.rong))}" ry="9" fill="${C.vien}" opacity=".22"/></g>`;
}

const duo = (d, mau, w, X) => `${net(d, X.C.vien, w + 4)}${net(d, mau, w)}`;

export function ve_hieu_ung(X) {
  const { L, C } = X;
  const D = L.dau;
  const zx = 200 + D.rx * 0.62; const zy = D.top + 4;
  const z = (s) => `<path d="M0 0H${n(14 * s)}L0 ${n(15 * s)}H${n(14 * s)}" fill="none" stroke="${C.vien}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M0 0H${n(14 * s)}L0 ${n(15 * s)}H${n(14 * s)}" fill="none" stroke="${C.nhanL}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`;
  const zz = `<g class="zz" transform="translate(${f(zx, zy)})"><g class="z1">${z(1)}</g><g class="z2">${z(1)}</g><g class="z3">${z(1)}</g></g>`;
  const arcs = (s) => `<g transform="translate(${f(200 + s * (D.rx + 8), D.cy - 6)}) scale(${s} 1)">`
    + [0, 1, 2].map((i) => `<g class="a${i + 1}">${net(`M${n(8 + i * 11)} ${n(-12 - i * 5)}Q${n(18 + i * 11)} 0 ${n(8 + i * 11)} ${n(12 + i * 5)}`, C.vien, 9)}${net(`M${n(8 + i * 11)} ${n(-12 - i * 5)}Q${n(18 + i * 11)} 0 ${n(8 + i * 11)} ${n(12 + i * 5)}`, C.nhanL, 4.6)}</g>`).join('') + '</g>';
  const ba = `<g class="ba">${arcs(-1)}${arcs(1)}</g>`;
  const nt = (x) => `<g class="n" transform="translate(${n(x)} ${n(D.top - 6)})"><path d="M0 0V-26L13 -22" fill="none" stroke="${C.vien}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/><path d="M0 0V-26L13 -22" fill="none" stroke="${C.nhanL}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/><ellipse cx="-4" cy="1" rx="7.5" ry="5.6" fill="${C.nhanL}" stroke="${C.vien}" stroke-width="3"/></g>`;
  const gr = `<g class="gr"><g class="g1">${nt(200 - D.rx * 0.5)}</g><g class="g2">${nt(200 + D.rx * 0.45)}</g></g>`;
  const mau = ['#f2687c', '#f5c542', '#4fb3d9', '#7cc96b', '#b07be0'];
  let tg = '';
  for (let i = 0; i < 14; i += 1) {
    const a = (i / 14) * Math.PI * 2; const r = 62 + (i % 3) * 14;
    const x = 200 + Math.cos(a) * r * 1.35; const y = D.cy - 34 + Math.sin(a) * r * 0.78;
    tg += `<g class="c" style="--k:${i}" transform="translate(${f(x, y)})"><rect class="cp" x="-4.5" y="-3" width="9" height="6" rx="1.6" fill="${mau[i % 5]}" stroke="${C.vien}" stroke-width="1.8"/></g>`;
  }
  const bui = `<g class="bui"><g class="u"><circle cx="150" cy="336" r="11" fill="#e6dfd2" stroke="${C.vien}" stroke-opacity=".35" stroke-width="2"/><circle cx="134" cy="340" r="7" fill="#e6dfd2"/></g><g class="u u2"><circle cx="250" cy="336" r="11" fill="#e6dfd2" stroke="${C.vien}" stroke-opacity=".35" stroke-width="2"/><circle cx="266" cy="340" r="7" fill="#e6dfd2"/></g></g>`;
  void duo; void KHUNG; void muot;
  return zz + ba + gr + `<g class="tg">${tg}</g>` + bui;
}
