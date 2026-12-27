/**
 * Cảnh nền có sẵn cho màn Cài đặt (lớp .canh và .che; cả hai ẩn khi linh vật đi dạo). Mỗi cảnh trả { svg, che, css }:
 *   svg  nội dung lớp .canh (trời, đồi, mặt đất, vài chi tiết chuyển động rất chậm)
 *   che  nội dung lớp .che (vài ngọn cỏ ở hai góc dưới, vẽ đè lên chân con vật; không che thân)
 *   css  quy tắc và keyframes (đã tiền tố theo mã); chuyển động nhẹ, chu kỳ ≥ 4 giây, không nhấp nháy
 * Mặt đất nằm dưới y = 250; chân linh vật ở y = 344.
 */

const grad = (id, a, b, y2 = 0.6) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="${y2}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;

const co = (x, y, s = 1, mau = '#fff', op = 0.9) => `<g transform="translate(${x} ${y}) scale(${s})" fill="${mau}" opacity="${op}"><path d="M-30 8c-12 0-14-16-2-19 2-13 22-14 27-3 10-6 24 2 22 12 8 0 10 10 2 10z"/></g>`;
const cay = (x, y, s, la, la2, than = '#8a6a4a') => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-5" y="-6" width="10" height="34" rx="4" fill="${than}"/><circle cy="-26" r="30" fill="${la}"/><circle cx="-14" cy="-18" r="18" fill="${la2}"/><circle cx="16" cy="-14" r="20" fill="${la}"/></g>`;
const thong = (x, y, s, la, la2) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-4" y="14" width="8" height="18" fill="#8a6a4a"/><path d="M0-40L-24 0H24z" fill="${la}"/><path d="M0-22L-30 16H30z" fill="${la2}"/></g>`;
const co_tuft = (x, y, s, a, b) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-10 0Q-12-16-18-24Q-6-18-2 0z" fill="${b}"/><path d="M-3 0Q-3-24 2-34Q8-22 5 0z" fill="${a}"/><path d="M4 0Q10-14 20-20Q14-6 11 0z" fill="${b}"/></g>`;
const hoa = (x, y, mau, r = 6) => `<g transform="translate(${x} ${y})"><circle cx="0" cy="-${r}" r="${r * 0.7}" fill="${mau}"/><circle cx="${r}" cy="0" r="${r * 0.7}" fill="${mau}"/><circle cx="0" cy="${r}" r="${r * 0.7}" fill="${mau}"/><circle cx="-${r}" cy="0" r="${r * 0.7}" fill="${mau}"/><circle r="${r * 0.55}" fill="#ffe27a"/></g>`;

export const CANH_TEN = Object.freeze(['dong', 'rung', 'ao', 'tuyet', 'dem', 'bien']);

export function canh(kind, ma) {
  const P = `.${ma}`;
  const K = (t) => `${ma}-${t}`;
  const kf = {
    nang: `@keyframes ${K('nang')}{50%{transform:scale(1.1)}}`,
    may: `@keyframes ${K('may')}{50%{transform:translateX(-22px)}}`,
    lan: `@keyframes ${K('lan')}{0%,100%{transform:translateX(-7px);opacity:.5}50%{transform:translateX(9px);opacity:1}}`,
    sao: `@keyframes ${K('sao')}{0%,100%{opacity:.35}50%{opacity:1}}`,
    tuyet: `@keyframes ${K('tuyet')}{0%{transform:translate(0,-12px)}100%{transform:translate(10px,56px)}}`,
    song: `@keyframes ${K('song')}{50%{transform:translateX(14px)}}`,
    la: `@keyframes ${K('la')}{50%{transform:translate(4px,5px) rotate(4deg)}}`,
    cay: `@keyframes ${K('cay')}{0%,100%{transform:rotate(-2deg)}50%{transform:rotate(3deg)}}`,
  };
  const base = `${P} .nang{transform-origin:74px 120px;animation:${K('nang')} 5s ease-in-out infinite}${P} .may{animation:${K('may')} 15s ease-in-out infinite}${P} .gl path{animation:${K('lan')} 4.2s ease-in-out infinite}`
    + `${P} .sao circle{animation:${K('sao')} 4.4s ease-in-out infinite}${P} .sao circle:nth-child(2n){animation-delay:-1.6s}${P} .sao circle:nth-child(3n){animation-delay:-3s}`
    + `${P} .tu circle{animation:${K('tuyet')} 6s linear infinite}${P} .tu circle:nth-child(2n){animation-duration:7.5s;animation-delay:-2s}${P} .tu circle:nth-child(3n){animation-delay:-4s}`
    + `${P} .song{animation:${K('song')} 6s ease-in-out infinite}${P} .noi{animation:${K('la')} 5s ease-in-out infinite}${P} .che .co{transform-origin:50% 100%;animation:${K('cay')} 5.2s ease-in-out infinite}`
    + `${P} .canh :nth-child(2n){animation-delay:-1.7s}${P} .canh :nth-child(3n){animation-delay:-3.2s}`;
  const defs = (a, b) => grad(K('troi'), a, b);
  const troi = () => `<rect width="400" height="400" fill="url(#${K('troi')})"/>`;
  const mat = (a, b, y) => `<rect y="${y}" width="400" height="${400 - y}" fill="${a}"/><path d="M0 ${y + 40}C70 ${y + 30} 130 ${y + 46} 200 ${y + 40}S330 ${y + 32} 400 ${y + 44}V400H0z" fill="${b}"/>`;
  const sun = (x, y, mau = '#ffcf6b') => `<g class="nang"><circle cx="${x}" cy="${y}" r="58" fill="#ffe3a0" opacity=".35"/><circle cx="${x}" cy="${y}" r="42" fill="#ffdc8c" opacity=".5"/></g><circle cx="${x}" cy="${y}" r="28" fill="${mau}"/>`;
  const gl = (d) => `<g class="gl" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" opacity=".7">${d}</g>`;
  const C = { svg: '', che: '', css: base };
  const need = [];
  switch (kind) {
    case 'rung':
      C.defs = defs('#cfe9d8', '#f5f0c6');
      C.svg = `${troi()}${sun(320, 96, '#ffd778')}${co(96, 60, 0.8)}`
        + `<path d="M0 170C40 130 80 150 120 168C170 138 230 140 270 166C320 140 370 150 400 166V230H0z" fill="#9cc9a2"/>`
        + `${thong(46, 186, 1.2, '#4c9a6a', '#5fb07c')}${thong(350, 182, 1.3, '#4c9a6a', '#5fb07c')}${thong(112, 200, 0.9, '#5fae80', '#74c293')}${thong(296, 204, 0.95, '#5fae80', '#74c293')}`
        + `${mat('#b6dc9e', '#a3d08e', 236)}<rect y="262" width="400" height="138" fill="#9fcf8c"/>`
        + `<g class="noi"><g transform="translate(66 300)"><path d="M-14 0Q-14-16 0-16Q14-16 14 0z" fill="#e8574a"/><circle cx="-5" cy="-9" r="2.4" fill="#fff"/><circle cx="5" cy="-6" r="2" fill="#fff"/><rect x="-4" y="0" width="8" height="12" rx="3" fill="#fbeedd"/></g></g>`
        + `${hoa(334, 312, '#f7a9c2')}${hoa(40, 350, '#fff')}${hoa(360, 366, '#ffd75e', 5)}`;
      C.che = `<g class="co" transform="translate(30 400)">${co_tuft(0, 0, 1.4, '#6fbe6a', '#58a85a')}</g><g class="co" transform="translate(372 400)">${co_tuft(0, 0, 1.3, '#6fbe6a', '#58a85a')}</g>`;
      break;
    case 'ao':
      C.defs = defs('#c6ece6', '#fff0cd');
      C.svg = `${troi()}${sun(74, 128)}${co(310, 62, 1)}${co(120, 44, 0.7, '#fff', 0.7)}`
        + `<path d="M0 160C34 138 74 142 108 156C150 134 204 132 246 152C290 130 352 134 400 154V196H0z" fill="#c6e8cf"/><path d="M0 176C22 160 44 162 60 172C84 160 112 164 130 174C166 166 210 166 250 174C276 160 306 160 326 172C350 158 380 162 400 172V198H0z" fill="#a9dabb"/>`
        + `<rect y="184" width="400" height="216" fill="#bfeadf"/><path d="M0 236C60 228 110 240 170 234S300 228 400 238V400H0z" fill="#a8dfd3"/><path d="M0 296C70 288 130 300 200 294S330 290 400 298V400H0z" fill="#90d3c6"/>`
        + gl('<path d="M282 206h26M316 206h8"/><path d="M116 262h22"/><path d="M262 250h14M284 250h30"/><path d="M96 316h10M114 316h20"/>')
        + `<g class="noi"><g transform="translate(58 286)"><ellipse rx="44" ry="14" fill="#6fbd8c" transform="translate(0 3)"/><ellipse rx="44" ry="14" fill="#93d3a2"/><circle cx="4" cy="-14" r="10" fill="#f59dbb"/><circle cx="4" cy="-14" r="5" fill="#fbc3d5"/></g></g>`
        + `<g class="noi"><g transform="translate(344 282) scale(1.1)"><ellipse rx="44" ry="14" fill="#6fbd8c" transform="translate(0 3)"/><ellipse rx="44" ry="14" fill="#93d3a2"/></g></g>`
        + `<path d="M18 300C16 240 20 190 34 132" fill="none" stroke="#79bd8f" stroke-width="5" stroke-linecap="round"/><rect x="27" y="104" width="13" height="42" rx="6.5" fill="#c08a58" transform="rotate(10 34 125)"/>`
        + `<path d="M384 300C386 236 378 184 366 128" fill="none" stroke="#79bd8f" stroke-width="5" stroke-linecap="round"/><rect x="357" y="98" width="13" height="42" rx="6.5" fill="#c08a58" transform="rotate(-12 364 119)"/>`;
      C.che = `<g class="noi"><g transform="translate(46 384) scale(1.4)"><ellipse rx="44" ry="14" fill="#6fbd8c" transform="translate(0 3)"/><ellipse rx="44" ry="14" fill="#93d3a2"/></g></g>`;
      break;
    case 'tuyet':
      C.defs = defs('#d9e8f7', '#f7fafc');
      C.svg = `${troi()}<circle cx="320" cy="84" r="26" fill="#fff6d8"/>${co(100, 64, 0.9, '#fff', 0.95)}`
        + `<path d="M0 170C50 138 100 150 140 166C190 134 250 142 290 164C330 144 370 150 400 160V220H0z" fill="#e2edf8"/>`
        + `${thong(54, 190, 1.2, '#5f9a86', '#74b09a')}${thong(344, 188, 1.3, '#5f9a86', '#74b09a')}${thong(116, 204, 0.85, '#74b09a', '#88c2ac')}`
        + `<rect y="226" width="400" height="174" fill="#f4f8fc"/><path d="M0 260C70 250 130 266 200 258S330 252 400 262V400H0z" fill="#e6eef8"/><path d="M0 330C80 322 140 336 210 330S340 324 400 334V400H0z" fill="#dbe6f4"/>`
        + `<g class="tu" fill="#fff">${[[40, 40], [110, 120], [180, 50], [250, 140], [320, 40], [370, 130], [70, 190], [280, 210], [150, 230], [350, 240]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.4"/>`).join('')}</g>`;
      C.che = `<g class="co"><ellipse cx="34" cy="398" rx="46" ry="14" fill="#fff"/><ellipse cx="372" cy="400" rx="50" ry="14" fill="#fff"/></g>`;
      break;
    case 'dem':
      C.defs = defs('#1c2048', '#3d4382');
      C.svg = `${troi()}<g class="nang"><circle cx="318" cy="92" r="52" fill="#fff6d8" opacity=".18"/><circle cx="318" cy="92" r="38" fill="#fff6d8" opacity=".25"/></g><circle cx="318" cy="92" r="26" fill="#fff2c2"/><circle cx="308" cy="86" r="5" fill="#f0dc9a"/>`
        + `<g class="sao" fill="#fff">${[[40, 40, 2.4], [96, 90, 2], [150, 36, 2.6], [210, 80, 1.8], [250, 30, 2.2], [380, 150, 2], [60, 150, 1.8], [190, 140, 2.2], [270, 130, 1.8]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>`
        + `<path d="M0 180C50 150 100 164 150 178C200 150 260 154 310 178C350 160 380 166 400 176V240H0z" fill="#2a3263"/>`
        + `${thong(48, 200, 1.2, '#233a5a', '#2d4a70')}${thong(352, 198, 1.3, '#233a5a', '#2d4a70')}`
        + `<rect y="238" width="400" height="162" fill="#37447a"/><path d="M0 270C70 262 130 276 200 270S330 264 400 272V400H0z" fill="#2f3b6e"/>`
        + `<g class="gl" fill="none" stroke="#ffe9a8" stroke-width="3.5" stroke-linecap="round" opacity=".7"><path d="M92 300h6M300 290h6M60 340h6M330 350h6"/></g>`;
      C.che = `<g class="co" transform="translate(30 400)">${co_tuft(0, 0, 1.3, '#3d5a86', '#33507a')}</g><g class="co" transform="translate(372 400)">${co_tuft(0, 0, 1.3, '#3d5a86', '#33507a')}</g>`;
      break;
    case 'bien':
      C.defs = defs('#bfe9f7', '#fff1d0');
      C.svg = `${troi()}${sun(320, 100, '#ffd36a')}${co(90, 60, 0.9)}`
        + `<rect y="168" width="400" height="92" fill="#6fcbe0"/><g class="song" fill="none" stroke="#e8fbff" stroke-width="3.5" stroke-linecap="round" opacity=".85"><path d="M30 190q10-8 20 0t20 0M250 200q10-8 20 0t20 0M150 222q10-8 20 0t20 0M330 238q10-8 20 0t20 0"/></g>`
        + `<path d="M0 248C70 238 130 252 200 246S330 238 400 250V400H0z" fill="#f6e1ae"/><rect y="270" width="400" height="130" fill="#f3dca8"/><path d="M0 330C80 322 140 336 210 330S340 324 400 334V400H0z" fill="#ead29a"/>`
        + `<g class="noi"><g transform="translate(70 300)"><path d="M-14 0Q-14-18 0-18Q14-18 14 0z" fill="#f29bb5"/><path d="M-8 0V-12M0 0V-16M8 0V-12" stroke="#d97a98" stroke-width="2"/></g><g transform="translate(336 322)"><path d="M0 0l-9-14l9-6l9 6z" fill="#f2687c"/><path d="M0 0l-9-14l9-6l9 6z" fill="#fff" opacity=".18"/></g></g>`;
      C.che = `<g class="co"><ellipse cx="34" cy="400" rx="44" ry="12" fill="#f6e1ae"/><ellipse cx="372" cy="402" rx="48" ry="12" fill="#f6e1ae"/></g>`;
      break;
    default: // dong
      C.defs = defs('#bfe6f5', '#fff3d1');
      C.svg = `${troi()}${sun(74, 120)}${co(300, 70, 1)}${co(150, 48, 0.7, '#fff', 0.75)}`
        + `<path d="M0 176C60 140 120 150 170 170C230 138 300 148 340 168C370 156 390 160 400 164V226H0z" fill="#bde5b8"/><path d="M0 196C50 176 110 186 160 196C220 176 290 184 340 198C370 188 390 190 400 194V230H0z" fill="#a6d9a3"/>`
        + `${mat('#9fd496', '#8fca8a', 232)}<rect y="262" width="400" height="138" fill="#8fca8a"/>`
        + `<g class="noi">${hoa(60, 296, '#f7a9c2', 7)}${hoa(338, 302, '#ffd75e', 7)}${hoa(112, 330, '#fff', 6)}${hoa(300, 356, '#f7a9c2', 6)}${hoa(36, 372, '#ffd75e', 5)}</g>`
        + gl('<path d="M282 262h26M316 262h8"/><path d="M96 316h10M114 316h20"/>');
      C.che = `<g class="co" transform="translate(30 400)">${co_tuft(0, 0, 1.5, '#72c46c', '#5db25e')}</g><g class="co" transform="translate(372 400)">${co_tuft(0, 0, 1.4, '#72c46c', '#5db25e')}</g>`;
  }
  void need;
  C.css += Object.values(kf).join('');
  return C;
}
