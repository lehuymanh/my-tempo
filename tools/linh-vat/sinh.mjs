/**
 * Dựng hình linh vật từ mô tả đã kiểm: một chuỗi SVG (lớp canh, con, che) và một CSS (bộ chuyển động chung). Thuần, không ngẫu nhiên,
 * không đọc đồng hồ: cùng mô tả cho ra đúng từng byte.
 */
import { bangMau } from './mau.mjs';
import { boCuc, n } from './xuong.mjs';
import { canh as veCanh } from './canh.mjs';
import { sinhCss } from './chuyen-dong.mjs';
import {
  ve_bong, ve_duoi, ve_hoa_van_sau, ve_mai_truoc, ve_than, ve_chan, ve_tay, ve_phu_kien_co, ve_gai_dau, ve_tai, ve_dau, ve_mat, ve_ma, ve_mom, ve_phu_kien_dau, ve_hieu_ung,
} from './bo-phan.mjs';

export function sinhHinh(mt) {
  const ma = mt.ma;
  const L = boCuc(mt);
  const C = bangMau(mt.mau);
  const X = { mt, L, C, ma, defs: [], id: (t) => `${ma}-${t}` };
  const cn = veCanh(mt.canh, ma);
  const dau = `<g class="dau">${ve_gai_dau(X)}${ve_tai(X)}${ve_dau(X)}${ve_mat(X)}${ve_ma(X)}${ve_mom(X)}${ve_phu_kien_dau(X)}</g>`;
  const sau = ve_duoi(X) + ve_hoa_van_sau(X);
  const nen = `<g class="nen">${sau}${ve_than(X)}${ve_mai_truoc(X)}${ve_chan(X)}${ve_tay(X)}${ve_phu_kien_co(X)}${dau}</g>`;
  const k = mt.kich_co;
  const trong = `${ve_bong(X)}<g class="treo"><g class="ga">${nen}</g></g>${ve_hieu_ung(X)}`;
  const con = `<g class="con">${k !== 1 ? `<g transform="translate(200 344) scale(${n(k)}) translate(-200 -344)">${trong}</g>` : trong}</g>`;
  const nhan = mt.nhan.replace(/"/g, '&quot;');
  const svg = `<svg class="thu ${ma}" viewBox="0 0 400 400" data-s="idle" role="img" aria-label="${nhan}"><defs>${cn.defs}${X.defs.join('')}</defs><g class="canh">${cn.svg}</g>${con}<g class="che">${cn.che}</g></svg>`;
  const css = sinhCss(mt, L, ma) + cn.css.replace(/\n?$/, '\n').replace(/^/, `/* cảnh nền (${mt.canh}) */\n`);
  const js = `/* Hình ${ma} của linh vật Nhịp (${mt.ve}; sinh bởi tools/linh-vat.mjs, KHÔNG SỬA TAY). Script cổ điển, nạp bằng <script> nên chạy được cả ở file://. */\n`
    + `(window.TA = window.TA || {}).hinhLinhVat = window.TA.hinhLinhVat || {};\nwindow.TA.hinhLinhVat[${JSON.stringify(ma)}] = ${JSON.stringify(svg)};\n`;
  return { svg, css, js, L };
}
