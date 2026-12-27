/**
 * Bộ chuyển động chung của linh vật sinh bằng tools/linh-vat.mjs: một bộ keyframes cho đủ tám dáng
 * (idle, ring, sleep, snooze, cheer, hop, held, land), chạy cho mọi loài; chỉ biên độ đổi theo bộ phận của con.
 *
 * Luật (docs/ADR-008-linh-vat.md):
 *   --b là một phách (giây); dáng ring chạy theo phách (chu kỳ b hoặc 2b). Bàn chân ở 86 % (y = 344).
 *   hop: một chu kỳ 0,52 giây; 0 % là lúc chạm đất; phần bay 22–80 % (ga = 0 ngoài khoảng đó).
 *   .canh và .che ẩn khi đi dạo (css/linh-vat.css). Mọi class bị giới hạn dưới .<mã>; id, keyframes mang tiền tố <mã>-.
 *   transform-box: view-box (css/linh-vat.css) nên transform-origin tính bằng px của khung 400 × 400.
 * Cái hồn nằm ở chỗ: nảy và ép dẹt theo phách, đầu trễ hơn thân, tai và đuôi trễ hơn đầu (tay đối pha), mắt chớp lệch nhịp thở,
 * vài cử động nhỏ hiếm (giật tai, vẫy đuôi một tràng, liếc mắt), mỗi bộ phận một chu kỳ riêng nên không lặp máy móc.
 */
import { n } from './xuong.mjs';

/** Hệ số biên độ theo bộ phận của con. */
export function bienDo(mt) {
  const sq = (x) => Math.sqrt(x);
  return {
    tai: ({ nhon: 1, tron: 0.55, dai: 1.45, cup: 1.1, sung: 0.6, khong: 0 })[mt.tai.dang] * sq(mt.tai.co),
    duoi: ({ xu: 1, dai: 1.25, ngan: 0.55, tron: 0.6, xoan: 0.8, khong: 0 })[mt.duoi.dang],
    tay: ({ tay: 1, canh: 1.35, vay: 1.15, khong: 0 })[mt.tay.dang],
    voi: mt.mom.dang === 'voi',
    mo: mt.mom.dang === 'mo_vit' || mt.mom.dang === 'mo_nhon',
    khan: mt.phu_kien.includes('khan'),
    chan: mt.chan.dang !== 'khong',
  };
}

const rd = (deg) => `rotate(calc(var(--d) * ${n(deg)}deg))`;   // quay "ra ngoài" cho vật chỉ lên (tai): bên phải dương
const rn = (deg) => `rotate(calc(var(--d) * ${n(-deg)}deg))`;  // quay "ra ngoài" cho vật rủ xuống (tay, chân)
const r = (deg) => `rotate(${n(deg)}deg)`;
const ty = (y) => `translateY(${n(y)}px)`;
const tr = (x, y) => `translate(${n(x)}px,${n(y)}px)`;
const sc = (a, b) => (b === undefined ? `scale(${n(a)})` : `scale(${n(a)},${n(b)})`);

export function sinhCss(mt, L, ma) {
  const A = bienDo(mt);
  const P = `.${ma}`;
  const nm = (t) => `${ma}-${t}`;
  const B = 'var(--b,.46s)';
  const U = 'calc(var(--b,.46s)*2)';
  const out = [];
  const kfs = [];
  const nx = L.than.top;

  /** Khai báo keyframes: steps = [[mốc, giá trị transform, easing?], …]; x là phần tĩnh (đặt trước mọi giá trị). */
  const K = (ten, x, steps, extra = {}) => {
    const body = steps.map(([m, v, e]) => `${m}{transform:${[x, v === 'none' ? '' : v].filter(Boolean).join(' ') || 'none'}${e ? `;animation-timing-function:${e}` : ''}${extra.op && m in extra.op ? `;opacity:${extra.op[m]}` : ''}}`).join('');
    kfs.push(`@keyframes ${nm(ten)}{${body}}`);
    return nm(ten);
  };
  const rule = (sel, x, anim) => out.push(`${sel}{${x ? `transform:${x};` : ''}${anim ? `animation:${anim}` : ''}}`.replace(';}', '}'));

  // ---------- gốc: gốc xoay, hiện ẩn ----------
  const D = L.dau;
  const neck = `200px ${n(D.bot - 20)}px`;
  out.push(`${P}{--o:cubic-bezier(.23,1,.32,1);--in:cubic-bezier(.5,0,.85,.4)}`);
  out.push(`${P} .T{--d:-1}${P} .P{--d:1}`);
  out.push(`${P} .con g{transition:transform .42s var(--o)}`);
  out.push(`${P} .nen,${P} .bong{transform-origin:200px 344px}`);
  out.push(`${P} .treo{transform-origin:200px ${n(D.top)}px}`);
  out.push(`${P} .tm{transform-origin:200px ${n(nx)}px}`);
  out.push(`${P} .dau{transform-origin:${neck}}`);
  if (mt.tai.dang !== 'khong' || mt.bo_phan_rieng.tai) {
    const p = X_tai(L, mt);
    out.push(`${P} .tai.T{transform-origin:${n(400 - p.ax)}px ${n(p.ay)}px}${P} .tai.P{transform-origin:${n(p.ax)}px ${n(p.ay)}px}`);
  }
  if (mt.duoi.dang !== 'khong' || mt.bo_phan_rieng.duoi) out.push(`${P} .duoi{transform-origin:${n(L.duoi.x)}px ${n(L.duoi.y)}px}`);
  if (mt.tay.dang !== 'khong' || mt.bo_phan_rieng.tay) out.push(`${P} .tay.T{transform-origin:${n(L.vai.T.x)}px ${n(L.vai.T.y)}px}${P} .tay.P{transform-origin:${n(L.vai.P.x)}px ${n(L.vai.P.y)}px}`);
  if (A.chan) out.push(`${P} .chan.T{transform-origin:${n(L.chan.T.x)}px ${n(L.chan.T.y - 6)}px}${P} .chan.P{transform-origin:${n(L.chan.P.x)}px ${n(L.chan.P.y - 6)}px}`);
  out.push(`${P} .mat,${P} .mo,${P} .nham,${P} .vui{transform-origin:200px ${n(L.mat.y)}px}`);
  out.push(`${P} .mom{transform-origin:${n(L.mom.x)}px ${n(L.mom.y - 4)}px}`);
  const ny = L.co.y + 6; const nw = L.than.w(0.12) * 0.98 + 6;
  if (A.khan) out.push(`${P} .kd{transform-origin:${n(200 + nw * 0.46)}px ${n(ny + 22)}px}`);
  out.push(`${P} .zz>g{transform-origin:0 0}${P} .ba>g>g{transform-origin:0 0}${P} .tg .cp{transform-origin:0 0}`);
  out.push(`${P} .nham,${P} .vui,${P} .ham,${P} .zz,${P} .ba,${P} .gr,${P} .tg,${P} .bui{display:none}`);
  out.push(`${P}[data-s^=s] .mo,${P}[data-s=cheer] .mo{display:none}`);
  out.push(`${P}[data-s=sleep] .nham,${P}[data-s=snooze] .nham,${P}[data-s=sleep] .zz,${P}[data-s=snooze] .zz,${P}[data-s=cheer] .vui,${P}[data-s=cheer] .tg,${P}[data-s=ring] .ba,${P}[data-s=ring] .gr,${P}[data-s=land] .bui{display:inline}`);
  out.push(`${P}[data-s=ring] .ms,${P}[data-s=cheer] .ms,${P}[data-s=held] .ms{display:none}`);
  out.push(`${P}[data-s=ring] .ham,${P}[data-s=cheer] .ham,${P}[data-s=held] .ham{display:inline}`);
  out.push(`${P}[data-s=held] .ham{transform:scale(.62,.72);transform-origin:0 14px}`);

  const S = (pose, sel) => `${P}[data-s=${pose}] ${sel}`;
  const any = (sel, pose) => S(pose, sel);

  // ================= IDLE: thở, nghiêng đầu, chớp mắt, giật tai, vẫy đuôi (mỗi bộ phận một chu kỳ) =================
  rule(any('.nen', 'idle'), '', `${K('i-nen', '', [['0%,100%', 'none'], ['50%', sc(1.02, 0.974)]])} 3.4s ease-in-out infinite`);
  rule(any('.bong', 'idle'), '', `${K('i-bong', '', [['0%,100%', 'none'], ['50%', sc(1.03, 1)]])} 3.4s ease-in-out infinite`);
  rule(any('.dau', 'idle'), '', `${K('i-dau', '', [['0%,3%,42%,54%,92%,100%', 'none'], ['13%,32%', `${tr(-3, 2)} ${r(-4.5)}`], ['64%,82%', `${tr(3, 1)} ${r(4.5)}`]])} 6.8s ease-in-out infinite`);
  rule(any('.ng', 'idle'), '', `${K('i-ng', '', [['0%,2%,42%,54%,92%,100%', 'none'], ['8%,34%', tr(-3, 1)], ['60%,84%', tr(3, -1)]])} 6.8s ease-in-out infinite`);
  rule(any('.mo', 'idle'), '', `${K('i-chop', '', [['0%,40%,46%,78%,84%,100%', 'none'], ['43%,81%', 'scaleY(.07)']])} 4.6s linear infinite`);
  if (A.tai) {
    const a = A.tai;
    rule(any('.tai.T', 'idle'), '', `${K('i-taiT', '', [['0%,100%', 'none'], ['16%,32%', rd(-4 * a)], ['44%', rd(9 * a)], ['46.5%', rd(-3 * a)], ['49%', rd(8 * a)], ['53%', 'none'], ['64%,82%', rd(5 * a)]])} 6.8s ease-in-out infinite`);
    rule(any('.tai.P', 'idle'), '', `${K('i-taiP', '', [['0%,100%', 'none'], ['16%,32%', rd(-4 * a)], ['64%,82%', rd(5 * a)]])} 6.8s ease-in-out .07s infinite`);
  }
  if (A.tay) {
    const a = A.tay;
    rule(any('.tay', 'idle'), '', `${K('i-tay', '', [['0%,100%', rn(1.5 * a)], ['50%', rn(4.5 * a)]])} 3.4s ease-in-out .12s infinite`);
  }
  if (A.duoi) {
    const a = A.duoi;
    rule(any('.duoi', 'idle'), '', `${K('i-duoi', '', [['0%,100%', r(-5 * a)], ['30%', r(8 * a)], ['60%', r(-6 * a)], ['66%', r(15 * a)], ['70%', r(-8 * a)], ['74%', r(13 * a)], ['80%', r(-4 * a)]])} 5.2s ease-in-out infinite`);
  }
  if (A.voi) rule(any('.mom', 'idle'), '', `${K('i-mom', '', [['0%,100%', r(-3)], ['50%', r(4)]])} 4.2s ease-in-out infinite`);
  if (A.mo) rule(any('.mom', 'idle'), '', `${K('i-mom', '', [['0%,40%,50%,100%', 'none'], ['44%', sc(1, 0.93)], ['47%', 'none']])} 4.6s ease-in-out infinite`);
  if (A.khan) rule(any('.kd', 'idle'), '', `${K('i-kd', '', [['0%,100%', r(2)], ['50%', r(-5)]])} 3.4s ease-in-out .15s infinite`);

  // ================= RING: nảy và ép dẹt theo phách b; đầu, tai, đuôi, tay theo 2b =================
  rule(any('.nen', 'ring'), '', `${K('r-nen', '', [['0%,100%', sc(1.07, 0.92), 'ease-out'], ['45%', sc(0.96, 1.06), 'ease-in']])} ${B} linear infinite`);
  rule(any('.ga', 'ring'), '', `${K('r-ga', '', [['0%,100%', 'none', 'ease-out'], ['38%', ty(-9), 'ease-in']])} ${B} linear infinite`);
  rule(any('.bong', 'ring'), '', `${K('r-bong', '', [['0%,100%', sc(1.04, 1), 'ease-out'], ['38%', sc(0.86, 1), 'ease-in']])} ${B} linear infinite`);
  rule(any('.dau', 'ring'), '', `${K('r-dau', '', [['0%,100%', `${ty(6)} ${r(8)}`], ['25%', `${ty(-7)} ${r(1)}`], ['50%', `${ty(6)} ${r(-8)}`], ['75%', `${ty(-7)} ${r(-1)}`]])} ${U} ease-in-out infinite`);
  rule(any('.mat', 'ring'), sc(1.07), '');
  if (A.tai) { const a = A.tai; rule(any('.tai', 'ring'), '', `${K('r-tai', '', [['0%,100%', rd(-12 * a)], ['50%', rd(16 * a)]])} ${U} ease-in-out .06s infinite`); }
  if (A.tay) { const a = A.tay; rule(any('.tay', 'ring'), '', `${K('r-tay', '', [['0%,100%', rn(18 * a)], ['50%', rn(64 * a)]])} ${U} ease-in-out infinite`); out.push(`${S('ring', '.tay.P')}{animation-delay:calc(var(--b,.46s)*-1)}`); }
  if (A.duoi) { const a = A.duoi; rule(any('.duoi', 'ring'), '', `${K('r-duoi', '', [['0%,100%', r(-22 * a)], ['50%', r(24 * a)]])} ${U} ease-in-out .08s infinite`); }
  if (A.chan) { rule(any('.chan', 'ring'), '', `${K('r-chan', '', [['0%,50%,100%', 'none'], ['25%', ty(-6)]])} ${U} ease-in-out infinite`); out.push(`${S('ring', '.chan.P')}{animation-delay:calc(var(--b,.46s)*-1)}`); }
  if (A.voi) rule(any('.mom', 'ring'), '', `${K('r-mom', '', [['0%,100%', r(-13)], ['50%', r(13)]])} ${U} ease-in-out infinite`);
  if (A.mo) rule(any('.mom', 'ring'), '', `${K('r-mom', '', [['0%,100%', sc(1, 0.82)], ['30%', sc(1, 1.1)]])} ${B} ease-in-out infinite`);
  if (A.khan) rule(any('.kd', 'ring'), '', `${K('r-kd', '', [['0%,100%', r(-10)], ['50%', r(12)]])} ${U} ease-in-out .1s infinite`);
  for (const i of [1, 2, 3]) rule(any(`.a${i}`, 'ring'), '', `${K(`r-ba${i}`, '', [['0%', `${sc(0.55, 0.15)}`, 'ease-out'], ['30%', sc(1, 1), 'ease-in'], ['70%', sc(1.15, 0.8)], ['100%', sc(1.2, 0.3)]], { op: { '0%': 0, '30%': 1, '70%': 0.8, '100%': 0 } })} ${B} linear ${n((i - 1) * 0.1)}s infinite`);
  rule(any('.g1', 'ring'), '', `${K('r-g1', '', [['0%', ty(10)], ['100%', ty(-70)]], { op: { '0%': 0, '15%': 1, '80%': 1, '100%': 0 } })} ${U} ease-out infinite`);
  rule(any('.g2', 'ring'), '', `${K('r-g2', '', [['0%', ty(10)], ['100%', ty(-70)]], { op: { '0%': 0, '15%': 1, '80%': 1, '100%': 0 } })} ${U} ease-out calc(var(--b,.46s)*-1) infinite`);

  // ================= SLEEP và SNOOZE: thở chậm, gật gù (sleep), vùi sâu hơn (snooze) =================
  const zA = `${nm('z')} 3.6s linear infinite`;
  out.push(`${P}[data-s^=s] .zz .z1{animation:${zA}}${P}[data-s^=s] .zz .z2{animation:${zA} -1.2s}${P}[data-s^=s] .zz .z3{animation:${zA} -2.4s}`);
  kfs.push(`@keyframes ${nm('z')}{0%{transform:translate(0,14px) rotate(-12deg) scale(.4);opacity:0}14%{opacity:1}40%{transform:translate(14px,-18px) rotate(8deg) scale(.8)}70%{transform:translate(8px,-50px) rotate(-8deg) scale(1.15);opacity:1}100%{transform:translate(26px,-84px) rotate(10deg) scale(1.5);opacity:0}}`);
  for (const [pose, s] of [['sleep', { ga: ty(6), nen: '', dau: `${ty(10)} ${r(6)}`, tai: 14, tay: 5, nenA: [1.03, 0.96] }], ['snooze', { ga: ty(17), nen: sc(1.04, 0.92), dau: `${tr(4, 15)} ${r(10)}`, tai: 20, tay: 28, nenA: [1.035, 0.955] }]]) {
    rule(any('.ga', pose), s.ga, '');
    rule(any('.nen', pose), s.nen, `${K(`${pose}-nen`, s.nen, [['0%,100%', 'none'], ['50%', sc(s.nenA[0], s.nenA[1])]])} 3.6s ease-in-out infinite`);
    rule(any('.bong', pose), '', `${K(`${pose}-bong`, '', [['0%,100%', 'none'], ['50%', sc(1.04, 1)]])} 3.6s ease-in-out infinite`);
    if (pose === 'sleep') {
      rule(any('.dau', pose), s.dau, `${K('sleep-dau', s.dau, [['0%,100%', r(-10)], ['46%', `${tr(1, 3)} ${r(3)}`, 'ease-out'], ['57%', `${ty(-6)} ${r(-14)}`], ['70%', `${ty(-1)} ${r(-8)}`]])} 3.6s ease-in-out infinite`);
    } else {
      rule(any('.dau', pose), s.dau, `${K('snooze-dau', s.dau, [['0%,100%', 'none'], ['50%', `${ty(2)} ${r(2)}`]])} 3.6s ease-in-out infinite`);
    }
    if (A.tai) rule(any('.tai', pose), rd(s.tai * A.tai), `${K(`${pose}-tai`, rd(s.tai * A.tai), [['0%,100%', 'none'], ['50%', rd(3 * A.tai)], ['57%', rd(-6 * A.tai)]])} 3.6s ease-in-out .1s infinite`);
    if (A.tay) rule(any('.tay', pose), rn(s.tay * A.tay), `${K(`${pose}-tay`, rn(s.tay * A.tay), [['0%,100%', 'none'], ['50%', rn(2.5)]])} 3.6s ease-in-out .15s infinite`);
    if (A.duoi) rule(any('.duoi', pose), r(pose === 'sleep' ? 4 : 10), `${K(`${pose}-duoi`, r(pose === 'sleep' ? 4 : 10), [['0%,100%', 'none'], ['50%', r(5 * A.duoi)]])} 3.6s ease-in-out .2s infinite`);
    if (A.voi) rule(any('.mom', pose), r(12), `${K(`${pose}-mom`, r(12), [['0%,100%', 'none'], ['50%', r(-3)]])} 3.6s ease-in-out infinite`);
    if (A.chan) rule(any('.chan', pose), '', '');
    if (A.khan) rule(any('.kd', pose), r(4), `${K(`${pose}-kd`, r(4), [['0%,100%', 'none'], ['50%', r(-4)]])} 3.6s ease-in-out .2s infinite`);
  }

  // ================= CHEER: màn mở đầu 1,5 giây (hai cú nhảy), rồi nhún 0,7 giây =================
  const ci = '1.5s ease-in-out both';
  const cl = '.7s ease-in-out 1.6s infinite';
  rule(any('.ga', 'cheer'), '', `${K('c-ga', '', [['0%', 'none'], ['17%', ty(5), 'ease-out'], ['42%', ty(-40), 'ease-in'], ['61%,84%', 'none', 'ease-out'], ['73%', ty(-17), 'ease-in'], ['91%', ty(-6)], ['98%,100%', 'none']])} ${ci}, ${K('c-ga2', '', [['0%,100%', 'none'], ['50%', ty(-8)]])} ${cl}`);
  rule(any('.nen', 'cheer'), '', `${K('c-nen', '', [['0%,100%', 'none'], ['15%', sc(1.17, 0.78), 'ease-out'], ['27%', sc(0.92, 1.08)], ['42%', sc(1.02, 0.98)], ['58%', sc(0.93, 1.08)], ['64%', sc(1.2, 0.78)], ['74%', sc(0.95, 1.05)], ['85%', sc(1.09, 0.9)], ['93%', sc(0.985, 1.02)]])} ${ci}, ${K('c-nen2', '', [['0%,100%', sc(1.01, 0.99)], ['50%', sc(0.985, 1.02)]])} ${cl}`);
  rule(any('.bong', 'cheer'), '', `${K('c-bong', '', [['0%,100%', 'none'], ['16%', sc(1.14, 1)], ['42%', sc(0.62, 1)], ['64%', sc(1.18, 1)], ['74%', sc(0.84, 1)], ['85%', sc(1.08, 1)]])} ${ci}`);
  rule(any('.dau', 'cheer'), '', `${K('c-dau', '', [['0%', 'none'], ['17%', ty(9)], ['32%', `${ty(-4)} ${r(-4)}`], ['48%', r(7)], ['66%', ty(11)], ['77%', `${ty(-4)} ${r(-5)}`], ['88%', ty(4)], ['100%', r(-3)]])} ${ci}, ${K('c-dau2', r(-3), [['0%,100%', 'none'], ['50%', `${ty(2)} ${r(6)}`]])} ${cl}`);
  // tay, cánh giơ chếch ra ngoài (cánh khoảng 95–100 độ, tay không quá 125 độ): giơ thẳng đứng thì nằm gọn sau đầu, không ai thấy
  if (A.tay) { const a = mt.tay.dang === 'canh' ? 0.72 : Math.min(A.tay, 0.88); const x = rn(132 * a); rule(any('.tay', 'cheer'), x, `${K('c-tay', '', [['0%', rn(20 * a)], ['16%', rn(60 * a)], ['28%', rn(120 * a)], ['36%', rn(95 * a)], ['44%', rn(140 * a)], ['52%', rn(100 * a)], ['62%', rn(142 * a)], ['72%', rn(110 * a)], ['100%', x]])} ${ci}, ${K('c-tay2', x, [['0%,100%', 'none'], ['50%', rn(-18 * a)]])} ${cl}`); }
  if (A.tai) { const a = A.tai; rule(any('.tai', 'cheer'), '', `${K('c-tai', '', [['0%,100%', 'none'], ['17%', rd(10 * a)], ['30%', rd(-22 * a)], ['44%', rd(16 * a)], ['66%', rd(22 * a)], ['78%', rd(-14 * a)], ['90%', rd(6 * a)]])} ${ci}, ${K('c-tai2', '', [['0%,100%', rd(-3 * a)], ['50%', rd(8 * a)]])} ${cl}`); }
  if (A.duoi) { const a = A.duoi; rule(any('.duoi', 'cheer'), '', `${K('c-duoi', '', [['0%,100%', 'none'], ['15%', r(-10 * a)], ['27%', r(16 * a)], ['45%', r(-18 * a)], ['57%', r(22 * a)], ['66%', r(-24 * a)], ['76%', r(18 * a)], ['88%', r(-9 * a)]])} ${ci}, ${K('c-duoi2', '', [['0%,100%', r(-14 * a)], ['50%', r(16 * a)]])} .35s ease-in-out 1.6s infinite`); }
  if (A.chan) rule(any('.chan', 'cheer'), '', `${K('c-chan', '', [['0%,17%,63%,84%,100%', 'none'], ['40%', `${ty(-10)} ${rn(-8)}`], ['73%', ty(-5)]])} ${ci}`);
  if (A.voi) rule(any('.mom', 'cheer'), '', `${K('c-mom', '', [['0%,100%', 'none'], ['22%', r(18)], ['36%', r(-16)], ['50%', r(14)], ['64%', r(-12)], ['78%', r(8)]])} ${ci}, ${K('c-mom2', '', [['0%,100%', r(-8)], ['50%', r(10)]])} ${cl}`);
  if (A.mo) rule(any('.mom', 'cheer'), '', `${K('c-mom', '', [['0%,100%', 'none'], ['30%', sc(1, 1.14)], ['50%', sc(1, 0.8)], ['70%', sc(1, 1.12)]])} ${ci}`);
  if (A.khan) rule(any('.kd', 'cheer'), '', `${K('c-kd', '', [['0%,100%', 'none'], ['29%', r(14)], ['44%', r(-24)], ['66%', r(20)], ['80%', r(-10)]])} ${ci}`);
  out.push(`${S('cheer', '.tg .cp')}{animation:${nm('c-conf')} 1.3s cubic-bezier(.2,.7,.3,1) .3s both;animation-delay:calc(.3s + var(--k,0)*.02s)}`);
  kfs.push(`@keyframes ${nm('c-conf')}{0%{transform:translate(0,-30px) scale(.2) rotate(0);opacity:0}8%,76%{opacity:1}100%{transform:translate(0,${n(120)}px) scale(1) rotate(300deg);opacity:0}}`);

  // ================= HOP: một chu kỳ 0,52 giây; 0 % chạm đất; bay 22–80 % =================
  const H = '.52s ease-in-out infinite';
  rule(any('.ga', 'hop'), '', `${K('h-ga', '', [['0%,22%', 'none', 'cubic-bezier(.2,.7,.3,1)'], ['51%', ty(-40), 'cubic-bezier(.7,0,.8,.3)'], ['80%,100%', 'none']])} ${H.replace('ease-in-out ', '')}`);
  rule(any('.nen', 'hop'), '', `${K('h-nen', '', [['0%', sc(1.1, 0.88)], ['12%', sc(1.14, 0.84), 'ease-out'], ['22%', sc(0.95, 1.07)], ['51%', sc(0.98, 1.03)], ['80%', sc(0.93, 1.08)], ['100%', sc(1.1, 0.88)]])} ${H}`);
  rule(any('.bong', 'hop'), '', `${K('h-bong', '', [['0%,22%,80%,100%', sc(1.06, 1)], ['51%', sc(0.62, 1)]])} ${H}`);
  rule(any('.dau', 'hop'), '', `${K('h-dau', '', [['0%,100%', `${ty(3)} ${r(2)}`], ['11%', `${ty(8)} ${r(4)}`], ['30%', `${ty(2)} ${r(-3)}`], ['51%', `${ty(-5)} ${r(-6)}`], ['80%', `${ty(-3)} ${r(1)}`]])} ${H}`);
  rule(any('.ng', 'hop'), tr(2, -1), '');
  if (A.tai) { const a = A.tai; rule(any('.tai', 'hop'), '', `${K('h-tai', '', [['0%,100%', rd(-4 * a)], ['11%', rd(-10 * a)], ['30%', rd(24 * a)], ['51%', rd(14 * a)], ['72%', rd(-16 * a)], ['88%', rd(10 * a)]])} ${H}`); }
  if (A.tay) { const a = A.tay; rule(any('.tay', 'hop'), '', `${K('h-tay', '', [['0%,100%', rn(12 * a)], ['11%', rn(-4 * a)], ['30%', rn(40 * a)], ['51%', rn(58 * a)], ['72%', rn(36 * a)], ['88%', rn(24 * a)]])} ${H}`); }
  if (A.duoi) { const a = A.duoi; rule(any('.duoi', 'hop'), '', `${K('h-duoi', '', [['0%,100%', r(12 * a)], ['11%', r(18 * a)], ['30%', r(-20 * a)], ['51%', r(-14 * a)], ['80%', r(6 * a)]])} ${H}`); }
  if (A.chan) rule(any('.chan', 'hop'), '', `${K('h-chan', '', [['0%,22%,80%,100%', 'none'], ['40%', `${ty(-9)} ${rn(-10)}`], ['60%', `${ty(-7)} ${rn(8)}`]])} ${H}`);
  if (A.voi) rule(any('.mom', 'hop'), '', `${K('h-mom', '', [['0%,100%', r(4)], ['30%', r(-18)], ['51%', r(-24)], ['80%', r(10)]])} ${H}`);
  if (A.khan) rule(any('.kd', 'hop'), '', `${K('h-kd', '', [['0%,100%', r(10)], ['40%', r(-26)], ['70%', r(16)]])} ${H}`);

  // ================= HELD: con lắc quanh đỉnh đầu, thân giãn dài, chân tay đung đưa trễ pha =================
  const W = '1.3s ease-in-out infinite';
  rule(any('.treo', 'held'), '', `${K('n-treo', '', [['0%,100%', r(10)], ['50%', r(-10)]])} ${W}`);
  rule(any('.tm', 'held'), sc(0.9, 1.2), '');
  rule(any('.dau', 'held'), `${ty(-2)} ${sc(0.97, 1.03)}`, `${K('n-dau', `${ty(-2)} ${sc(0.97, 1.03)}`, [['0%,100%', r(6)], ['50%', r(-6)]])} ${W} .08s`);
  rule(any('.mat', 'held'), sc(1.14), '');
  rule(any('.ng', 'held'), tr(0, 2), '');
  if (A.tai) { const a = A.tai; rule(any('.tai', 'held'), '', `${K('n-tai', '', [['0%,100%', rd(-24 * a)], ['50%', rd(20 * a)]])} ${W} .12s`); }
  if (A.tay) { const a = A.tay; rule(any('.tay', 'held'), '', `${K('n-tay', rn(0), [['0%,100%', rn(-16 * a)], ['50%', rn(22 * a)]])} ${W} .2s`); }
  if (A.duoi) { const a = A.duoi; rule(any('.duoi', 'held'), '', `${K('n-duoi', '', [['0%,100%', r(16 * a)], ['50%', r(-16 * a)]])} ${W} .22s`); }
  if (A.chan) { rule(any('.chan', 'held'), ty(14), `${K('n-chan', ty(14), [['0%,100%', rn(-14)], ['50%', rn(14)]])} ${W} .26s`); }
  if (A.voi) rule(any('.mom', 'held'), '', `${K('n-mom', '', [['0%,100%', r(10)], ['50%', r(-10)]])} ${W} .1s`);
  if (A.khan) rule(any('.kd', 'held'), '', `${K('n-kd', '', [['0%,100%', r(18)], ['50%', r(-18)]])} ${W} .2s`);

  // ================= LAND: một lần 0,62 giây, ép dẹt khi chạm, nảy lại, định vị =================
  const Ld = '.62s ease-in-out both';
  rule(any('.nen', 'land'), '', `${K('l-nen', '', [['0%', `${ty(-8)} ${sc(0.94, 1.08)}`, 'ease-in'], ['14%', sc(1.25, 0.72)], ['25%', sc(1.22, 0.75)], ['46%', `${ty(-16)} ${sc(0.91, 1.13)}`], ['66%', sc(1.08, 0.92)], ['84%', sc(0.98, 1.025)], ['100%', 'none']])} ${Ld}`);
  rule(any('.dau', 'land'), '', `${K('l-dau', '', [['0%', ty(-4)], ['14%', ty(15)], ['26%', `${ty(12)} ${r(-3)}`], ['46%', `${ty(-9)} ${r(4)}`], ['66%', `${ty(5)} ${r(-3)}`], ['100%', 'none']])} ${Ld}`);
  rule(any('.bong', 'land'), '', `${K('l-bong', '', [['0%', sc(0.8, 1)], ['14%', sc(1.3, 1)], ['46%', sc(0.86, 1)], ['66%', sc(1.08, 1)], ['100%', 'none']])} ${Ld}`);
  rule(any('.mo', 'land'), '', `${K('l-chop', '', [['0%,10%,48%,76%,92%,100%', 'none'], ['16%,34%,84%', 'scaleY(0)']])} ${Ld}`);
  // mắt mở ép về 0 lúc người bẹp xuống thì hiện nét mắt nhắm, để mắt không biến mất
  kfs.push(`@keyframes ${nm('l-nham')}{0%,12%,42%,79%,89%,100%{opacity:0}14%,38%,81%,87%{opacity:1}}`);
  out.push(`${P}[data-s=land] .nham{display:inline;opacity:0;animation:${nm('l-nham')} ${Ld}}`);
  if (A.tai) { const a = A.tai; rule(any('.tai', 'land'), '', `${K('l-tai', '', [['0%', rd(-14 * a)], ['16%', rd(28 * a)], ['42%', rd(-16 * a)], ['64%', rd(10 * a)], ['82%', rd(-4 * a)], ['100%', 'none']])} ${Ld}`); }
  if (A.tay) { const a = A.tay; rule(any('.tay', 'land'), '', `${K('l-tay', '', [['0%', rn(40 * a)], ['18%', rn(70 * a)], ['40%', rn(-5 * a)], ['58%', rn(34 * a)], ['78%', rn(-6 * a)], ['100%', 'none']])} ${Ld}`); }
  if (A.duoi) { const a = A.duoi; rule(any('.duoi', 'land'), '', `${K('l-duoi', '', [['0%', sc(1, 1.3)], ['16%', `${r(-28 * a)} ${sc(1, 0.7)}`], ['42%', `${r(16 * a)} ${sc(1, 1.25)}`], ['64%', r(-14 * a)], ['82%', r(7 * a)], ['100%', 'none']])} ${Ld}`); }
  if (A.voi) rule(any('.mom', 'land'), '', `${K('l-mom', '', [['0%', r(-20)], ['16%', r(14)], ['46%', r(-10)], ['70%', r(5)], ['100%', 'none']])} ${Ld}`);
  if (A.khan) rule(any('.kd', 'land'), '', `${K('l-kd', '', [['0%', r(20)], ['30%', r(-18)], ['60%', r(10)], ['100%', 'none']])} ${Ld}`);
  out.push(`${S('land', '.bui .u')}{animation:${nm('l-bui')} .7s ease-out both;transform-origin:200px 344px}${S('land', '.bui .u2')}{animation-name:${nm('l-bui2')}}`);
  kfs.push(`@keyframes ${nm('l-bui')}{0%,10%{transform:scale(.3);opacity:0}18%{opacity:.9}80%,100%{transform:translate(-46px,-14px) scale(1.2);opacity:0}}`);
  kfs.push(`@keyframes ${nm('l-bui2')}{0%,10%{transform:scale(.3);opacity:0}18%{opacity:.9}80%,100%{transform:translate(46px,-14px) scale(1.2);opacity:0}}`);

  return `/* ${mt.ten} (${ma}): sinh bởi tools/linh-vat.mjs từ assets/linh-vat/mo-ta/${ma}.json; KHÔNG SỬA TAY. --b là một phách, .p một lớp, T trái, P phải */\n${out.join('\n')}\n${kfs.join('\n')}\n`;
}

// vị trí gốc tai (dùng chung với bo-phan.mjs; tránh vòng nhập lẫn)
import { taiViTri } from './bo-phan.mjs';
function X_tai(L, mt) { return taiViTri(L, mt); }
