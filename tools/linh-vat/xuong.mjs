/**
 * Bộ xương chuẩn của linh vật sinh bằng tools/linh-vat.mjs: khung 400 × 400, bàn chân ở 86 % (y = 344), khớp có toạ độ chuẩn,
 * thứ tự lớp, tám dáng. Mọi con xuong dùng cùng khung này nên cùng một bộ chuyển động (chuyen-dong.mjs) chạy được cho mọi loài.
 *
 *   Toạ độ: viewBox 0 0 400 400, gốc ở góc trên trái, y hướng xuống. Trái / phải theo màn hình (hậu tố T / P).
 *   Gốc đất G = (200, 344). Thân đứng trên G; đầu chồng lên đỉnh thân. Mọi tham số chỉ đổi cỡ và dáng, không đổi G.
 */

export const KHUNG = Object.freeze({ rong: 400, cao: 400, x: 200, dat: 344, chan: 0.86 });

/** Tám dáng, cùng tên với TA.linhVat.DANG (data-s trên <svg class="thu">). */
export const DANG = Object.freeze(['idle', 'ring', 'sleep', 'snooze', 'cheer', 'hop', 'held', 'land']);

/**
 * Thứ tự lớp từ sau ra trước (con xuong luôn vẽ đúng thứ tự này; lớp nào không dùng thì bỏ qua).
 * canh và che nằm ngoài con: ẩn khi đi dạo (css/linh-vat.css).
 */
export const LOP = Object.freeze([
  'canh', 'con>bong', 'duoi', 'gai-than', 'mai', 'than', 'hoa-van-than', 'chan', 'tay', 'khan', 'dau>gai-dau', 'dau>tai', 'dau>mat-dau', 'dau>hoa-van-dau',
  'dau>mat', 'dau>mh', 'dau>mom', 'dau>phu-kien', 'hieu-ung', 'che',
]);

/** Tên lớp (class) mà mã con không được trùng (class gốc của con là mã con). */
export const LOP_CLASS = Object.freeze([
  'thu', 'canh', 'con', 'che', 'bong', 'treo', 'ga', 'nen', 'duoi', 'gai', 'mai', 'tm', 'chan', 'tay', 'khan', 'kd', 'dau', 'tai', 'mat', 'mo', 'ng',
  'nham', 'vui', 'mh', 'mom', 'ms', 'ham', 'pk', 'pom', 'zz', 'ba', 'gr', 'tg', 'bui', 'hv', 'T', 'P',
]);

export const n = (v) => {
  const r = Math.round(v * 10) / 10;
  return String(Object.is(r, -0) ? 0 : r);
};

/** Đường cong mượt khép kín qua các điểm (Catmull-Rom → Bézier bậc ba). */
export function muot(pts, k = 1) {
  const m = pts.length;
  let d = `M${n(pts[0][0])} ${n(pts[0][1])}`;
  for (let i = 0; i < m; i += 1) {
    const p0 = pts[(i - 1 + m) % m]; const p1 = pts[i]; const p2 = pts[(i + 1) % m]; const p3 = pts[(i + 2) % m];
    const c1 = [p1[0] + ((p2[0] - p0[0]) / 6) * k, p1[1] + ((p2[1] - p0[1]) / 6) * k];
    const c2 = [p2[0] - ((p3[0] - p1[0]) / 6) * k, p2[1] - ((p3[1] - p1[1]) / 6) * k];
    d += `C${n(c1[0])} ${n(c1[1])} ${n(c2[0])} ${n(c2[1])} ${n(p2[0])} ${n(p2[1])}`;
  }
  return `${d}z`;
}

const TS = [0, 0.05, 0.13, 0.26, 0.4, 0.55, 0.7, 0.83, 0.93, 1];

/** Hình đối xứng qua x = cx, cho bởi hàm nửa rộng w(t), t = 0 (đỉnh) → 1 (đáy). */
export function hinhDoiXung(cx, top, bot, w) {
  const right = TS.map((t) => [cx + w(t), top + t * (bot - top)]);
  const left = TS.slice(1, -1).reverse().map((t) => [cx - w(t), top + t * (bot - top)]);
  return muot([...right, ...left]);
}

const sup = (t, a, p) => a * Math.max(0, 1 - Math.abs(2 * t - 1) ** p) ** (1 / p);

/** Dáng đầu: tron · rong · cao · nhon (cằm thon) · bau (má phúng). rx, ry là nửa rộng, nửa cao. */
export const DAU_DANG = Object.freeze({
  tron: { rx: 84, ry: 74, w: (t, a) => sup(t, a, 2.2) },
  rong: { rx: 92, ry: 66, w: (t, a) => sup(t, a, 2.55) },
  cao: { rx: 74, ry: 84, w: (t, a) => sup(t, a, 2.25) },
  nhon: { rx: 86, ry: 72, w: (t, a) => sup(t, a, 2.1) * (t > 0.5 ? 1 - 0.46 * ((t - 0.5) * 2) ** 1.5 : 1) },
  bau: { rx: 80, ry: 72, w: (t, a) => sup(t, a, 2.3) * (0.9 + 0.2 * t) },
});

/** Dáng thân: tron · trung (trứng, đầu thon) · bau (lê, đáy rộng) · cao · beo (tròn bè). */
export const THAN_DANG = Object.freeze({
  tron: { a: 58, h: 100, w: (t, a) => sup(t, a, 2.3) },
  trung: { a: 58, h: 104, w: (t, a) => sup(t, a, 2.3) * (0.66 + 0.34 * t ** 0.75) },
  bau: { a: 56, h: 100, w: (t, a) => sup(t, a, 2.4) * (0.6 + 0.4 * t ** 0.7) },
  cao: { a: 50, h: 116, w: (t, a) => sup(t, a, 2.3) },
  beo: { a: 66, h: 90, w: (t, a) => sup(t, a, 2.15) },
});

/**
 * Bố cục từ tham số: tính đầu, thân và mọi khớp. Chỉ phụ thuộc than.{dang,rong,cao}, dau.{dang,co,rong}, mat.{rong,cao}.
 * Trả về toạ độ tuyệt đối trong khung 400 × 400.
 */
export function boCuc(mt) {
  const T = THAN_DANG[mt.than.dang];
  const D = DAU_DANG[mt.dau.dang];
  const a = T.a * mt.than.rong;
  const h = T.h * mt.than.cao;
  const bot = 336;
  const top = bot - h;
  const wT = (t) => T.w(t, a);
  const co = mt.dau.co;
  const rx = D.rx * co * mt.dau.rong;
  const ry = D.ry * co;
  const hBot = top + 24;
  const cy = hBot - ry;
  const hTop = cy - ry;
  const wD = (t) => D.w(t, rx);
  const yD = (t) => hTop + t * 2 * ry;
  const mx = 200;
  const eyeY = cy + ry * (0.1 + mt.mat.cao);
  const eyeDx = rx * 0.4 * mt.mat.rong;
  const vaiY = top + 30;
  const aV = wT(0.3);
  return {
    dat: KHUNG.dat,
    than: { cx: mx, top, bot, a, h, w: wT, y: (t) => top + t * h, d: hinhDoiXung(mx, top, bot, wT) },
    dau: { cx: mx, cy, rx, ry, top: hTop, bot: hBot, w: wD, y: yD, d: hinhDoiXung(mx, hTop, hBot, wD) },
    co: { x: mx, y: top + 4 },
    vai: { T: { x: mx - aV + 4, y: vaiY }, P: { x: mx + aV - 4, y: vaiY } },
    chan: { T: { x: mx - a * 0.55, y: 329 }, P: { x: mx + a * 0.55, y: 329 } },
    mat: { y: eyeY, dx: eyeDx, x: mx },
    mom: { x: mx, y: eyeY + ry * 0.3 },
    duoi: { x: mx + a * 0.74, y: top + h * 0.72 },
    kichCo: mt.kich_co,
  };
}
