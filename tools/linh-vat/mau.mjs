/**
 * Bảng màu theo vai và phép tính màu đậm nhạt cho bộ dựng linh vật (tools/linh-vat.mjs).
 * Vai: chinh (lông chính), phu (lông phụ: hoa văn, chân, mặt sau tai), bung (bụng, mõm sáng), nhan (điểm nhấn: khăn, nơ, mỏ, hoa),
 * vien (nét viền), ma (má hồng), mat (mắt), la (lá). Chỉ cần "chinh"; các vai còn lại tự tính. Mọi phép tính thuần, không ngẫu nhiên.
 */

const HEX3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;
const HEX6 = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

/** Tên màu tiếng Việt không dấu cho model chưa quen mã hex. */
export const TEN_MAU = Object.freeze({
  trang: '#fbf7ef', kem: '#f6e7c8', vang: '#f5c542', cam: '#ee8a2b', do: '#d9473b', hong: '#f29bb5', tim: '#8b6bd0',
  xanh_duong: '#4f8fd9', xanh_la: '#62b957', xanh_ngoc: '#3fb7a6', nau: '#9a6a3f', xam: '#8e949c', den: '#2f2a3a', be: '#d9bf94',
});

export function parseMau(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  let m = HEX6.exec(s);
  if (m) return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
  m = HEX3.exec(s);
  if (m) return [parseInt(m[1] + m[1], 16), parseInt(m[2] + m[2], 16), parseInt(m[3] + m[3], 16)];
  return null;
}

const h2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
export const toHex = ([r, g, b]) => `#${h2(r)}${h2(g)}${h2(b)}`;

export function rgb2hsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  let h = 0; let s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

export function hsl2rgb([h, s, l]) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0; let g = 0; let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/** Pha hai màu (t = 0 giữ a, t = 1 lấy b). */
export function tron(a, b, t) {
  const A = parseMau(a); const B = parseMau(b);
  return toHex(A.map((v, i) => v + (B[i] - v) * t));
}

/** Đậm hơn: giảm sáng, tăng nhẹ độ bão hoà (t = 1 là một bậc đậm). */
export function dam(c, t = 1) {
  const [h, s, l] = rgb2hsl(parseMau(c));
  return toHex(hsl2rgb([h, Math.min(1, s * (1 + 0.1 * t)), Math.max(0.04, l * (1 - 0.26 * t))]));
}

/** Nhạt hơn: tăng sáng, giảm nhẹ bão hoà. */
export function nhat(c, t = 1) {
  const [h, s, l] = rgb2hsl(parseMau(c));
  return toHex(hsl2rgb([h, s * (1 - 0.08 * t), Math.min(0.97, l + (1 - l) * 0.34 * t)]));
}

/** Độ sáng tương đối WCAG (0–1). */
export function sang([r, g, b]) {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/**
 * Bảng màu đầy đủ từ mô tả (mau.chinh bắt buộc; vai nào người dùng đặt thì giữ, vai nào thiếu thì tính):
 *   phu  = chinh đậm hai bậc · bung = chinh pha kem · nhan = màu xoay 160° trên vòng màu · vien = chinh rất đậm
 *   ma   = hồng má · mat = gần đen ngả màu chinh · la = xanh lá
 * Mỗi vai kèm bản đậm (.d, dùng cho lớp dưới) và nhạt (.l, dùng cho điểm sáng).
 */
export function bangMau(m) {
  const chinh = m.chinh;
  const [h, s, l] = rgb2hsl(parseMau(chinh));
  const phu = m.phu || dam(chinh, 1.7);
  const bung = m.bung || tron(chinh, '#fff4dc', 0.8);
  const nhan = m.nhan || toHex(hsl2rgb([h + 160, 0.62, 0.56]));
  // viền: đủ đậm để nổi trên nền sáng nhưng không tối hơn độ sáng 0,06 (WCAG) để vẫn thấy trên nền tối của Nhịp
  let vl = Math.min(0.26, l * 0.42);
  let vien = toHex(hsl2rgb([h, Math.min(0.5, s * 0.7 + 0.1), vl]));
  while (!m.vien && sang(parseMau(vien)) < 0.06 && vl < 0.6) { vl += 0.02; vien = toHex(hsl2rgb([h, Math.min(0.5, s * 0.7 + 0.1), vl])); }
  if (m.vien) vien = m.vien;
  const ma = m.ma || '#f59cb0';
  const mat = m.mat || toHex(hsl2rgb([h, 0.3, 0.13]));
  const la = m.la || '#62b957';
  const out = {};
  for (const [k, v] of Object.entries({ chinh, phu, bung, nhan, vien, ma, mat, la })) {
    out[k] = v;
    out[`${k}D`] = dam(v, 1);
    out[`${k}L`] = nhat(v, 1);
  }
  return out;
}
