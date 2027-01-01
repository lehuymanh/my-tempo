/** Linh vật đi dạo (TA.linhVatUI): DOM, kéo thả, menu, Web Audio; tự nấp khi thi thật/ghi âm/in, không đọc dữ liệu học. */
(function (TA) {
  'use strict';

  const LV = TA.linhVat;
  const { html, attr } = TA.h;

  const KEY = 'nhip-toeic:linh-vat';             // localStorage (theo máy): chỗ đã thả { x, y, ngoi }
  const KEY_BAO = 'nhip-toeic:linh-vat:da-bao';  // đã báo một lần cách thả con vật ra
  const DIR = 'assets/linh-vat/';
  const DAT_NGU_MS = 9000;                       // ngồi yên bấy lâu thì ngủ gật
  const LONG_PRESS_MS = 560;

  // Thẻ thật của trang mà con vật đậu lên mép trên
  const LEDGE_SEL = '#app-main :is(.card, .hero, .today-item, .score-card, .habit-bar, .skill-tile, .digest-box, .roi-item, .cal, .table-wrap, .stat-row, .callout, .settings-section)';
  // Phần tử bấm được hoặc nhập được: khung con vật không được đè lên khi tự chọn chỗ
  const CLICKABLE = 'a[href], button, input, select, textarea, summary, label, [role="button"], [role="menuitem"], [role="tab"], [role="switch"], [contenteditable=""], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
  // Nút đang tắt có pointer-events: none (css/components.css) nên elementsFromPoint không thấy: đo bằng khung
  const NUT_TAT = ':is(button, input, select, textarea):disabled, [aria-disabled="true"]';
  const TEXT_INPUT = /^(?:text|search|email|url|tel|password|number|date|datetime-local|month|time|week)$/i;

  // ---------- Nạp hình và CSS của từng con khi cần (script cổ điển: chạy được ở file://, không fetch) ----------
  const dangNap = Object.create(null);
  const hong = Object.create(null);              // mã con → lúc nạp lỗi gần nhất: không thử lại mỗi lần đổi trang/cài đặt
  const THU_LAI_MS = 5 * 60 * 1000;

  /** Nạp assets/linh-vat/hinh/<ma>.css và .js (một lần), trả hình SVG; lỗi thì null (con vật chỉ không hiện, app vẫn chạy). */
  function napCon(ma) {
    if (!LV.conOf(ma)) return Promise.resolve(null);
    if (TA.hinhLinhVat && TA.hinhLinhVat[ma]) return Promise.resolve(TA.hinhLinhVat[ma]);
    if (dangNap[ma]) return dangNap[ma];
    if (hong[ma] && Date.now() - hong[ma] < THU_LAI_MS) return Promise.resolve(null);   // vừa lỗi: vài phút sau mới thử lại
    dangNap[ma] = new Promise((xong) => {
      try {
        if (!document.getElementById(`lv-css-${ma}`)) {
          const l = document.createElement('link');
          l.rel = 'stylesheet';
          l.id = `lv-css-${ma}`;
          l.href = `${DIR}hinh/${ma}.css`;
          document.head.appendChild(l);
        }
        const s = document.createElement('script');
        s.src = `${DIR}hinh/${ma}.js`;
        s.onload = () => { delete hong[ma]; xong((TA.hinhLinhVat && TA.hinhLinhVat[ma]) || null); };
        s.onerror = () => { delete dangNap[ma]; hong[ma] = Date.now(); s.remove(); xong(null); };
        document.head.appendChild(s);
      } catch { delete dangNap[ma]; hong[ma] = Date.now(); xong(null); }
    });
    return dangNap[ma];
  }

  // ---------- Cài đặt, nơi lưu ----------
  function cai() {
    let st = null;
    try { st = TA.store.get(); } catch { /* kho chưa nạp */ }
    return LV.sach(st && st.settings && st.settings.linhVat);
  }

  /** Ghi một phần cài đặt qua kho (lặng lẽ: không vẽ lại trang đang soạn); kho chuẩn hoá lại khi lưu. */
  function luuCai(patch) {
    TA.store.update((s) => { s.settings.linhVat = LV.sach({ ...LV.sach(s.settings.linhVat), ...patch }); }, { quiet: true, reason: 'linh-vat' });
  }

  let memViTri = null;
  function docViTri() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return LV.sachViTri(JSON.parse(raw));
    } catch { /* bị chặn hoặc JSON hỏng: dùng bản trong trang */ }
    return memViTri;
  }
  function ghiViTri(v) {
    memViTri = LV.sachViTri(v);
    try { localStorage.setItem(KEY, JSON.stringify(memViTri)); } catch { /* bỏ qua */ }
  }
  function daBao() {
    try { return localStorage.getItem(KEY_BAO) === '1'; } catch { return true; }
  }
  function datDaBao() {
    try { localStorage.setItem(KEY_BAO, '1'); } catch { /* bỏ qua */ }
  }

  // ---------- Trạng thái con vật ----------
  const ui = { root: null, lat: null, choi: null, bat: null, svg: null, menu: null, ma: '', on: false, nap: 0, muc: '', co: 0 };
  const P = { x: 0, y: 0, vx: 0, vy: 0, huong: 1, viec: 'dung', goc: 0, vgoc: 0, gt: 0, ngoi: false, ngu: false, the: null, lech: 0, meps: null, mepAt: 0, tha: false, di: 0, b0: 0, u: 0, chia: null, tuan: null };
  const CHU_KY_BAM = ['mung', 'bieu-dien', 'dua', 'dao'];
  const ACT_NGAN = { dao: 'Dạo', 'bieu-dien': 'Diễn', mung: 'Mừng', dua: 'Đùa', ngu: 'Ngủ' };
  let bamIdx = 0;
  let bamCuoi = 0;
  let raf = 0;
  let tm = 0;
  let tmNgu = 0;
  let tmNguBuoc = 0;       // nhịp chuyển sleep -> snooze của hành động Ngủ trưa
  let tmAct = 0;           // thu dọn dáng/act khi đang ngồi yên hoặc xem thử ngủ
  let tmPet = 0;           // thu dọn hiệu ứng nhấn vuốt ve ngắn
  let tmKiem = 0;
  let tmDem = 0;
  let truoc = 0;
  let gio = 0;
  let gan = '';
  let keo = null;
  let moBoiPhim = null;
  let quanSat = null;
  let doKich = null;
  let daGan = false;
  let daThoat = false;

  const rongKhung = () => window.innerWidth || document.documentElement.clientWidth || 1024;
  const caoKhung = () => window.innerHeight || document.documentElement.clientHeight || 768;
  const muc = () => (TA.motion && TA.motion.level ? TA.motion.level() : 'full');
  const che = () => LV.cheDo(muc(), rongKhung());
  const coThuc = () => LV.coThuc(cai().co, rongKhung());

  function dangGo() {
    const a = document.activeElement;
    if (!a || a === document.body) return false;
    if (a.isContentEditable) return true;
    if (a.tagName === 'TEXTAREA') return true;
    return a.tagName === 'INPUT' && TEXT_INPUT.test(a.type || 'text');
  }
  const tinh = () => !che().diLai || P.ngoi || dangGo() || document.hidden;

  // Chỉ ép reflow chạy lại hoạt ảnh khi gán trùng dáng để không giật khung khi đổi dáng
  const dat = (v, s) => {
    if (!v) return;
    if (v.dataset.s === s) { v.dataset.s = ''; void v.getBoundingClientRect(); }
    v.dataset.s = s;
  };
  const datAct = (el, act) => {
    if (!el) return;
    if (!act) { delete el.dataset.act; return; }
    if (el.dataset.act === act) { el.dataset.act = ''; void el.getBoundingClientRect(); }
    el.dataset.act = act;
  };
  /** Gắn dáng đi của loài (data-di, nhịp --di) lên hình; null thì gỡ. */
  const datDi = (choi, svg, d) => {
    for (const el of [choi, svg]) {
      if (!el) continue;
      if (d) el.dataset.di = d.id; else delete el.dataset.di;
    }
    if (choi && d) choi.style.setProperty('--di', `${d.chuKy}s`);
    else if (choi) choi.style.removeProperty('--di');
  };
  const dang = (s) => { if (!ui.svg) return; datDi(ui.choi, ui.svg, null); if (gan !== s) { gan = s; dat(ui.svg, s); } };
  /** Dáng đi: nền là dáng hop (mặt nhìn sang bên), CSS của từng con đổi bước chân; luôn chạy lại từ đầu chu kỳ cho khớp với buoc(). */
  const dangBuoc = () => { if (!ui.svg) return; datDi(ui.choi, ui.svg, LV.dangDi(ui.ma)); gan = 'hop'; dat(ui.svg, 'hop'); };

  function ve() {
    if (!ui.root) return;
    const c = ui.co;
    ui.root.style.transform = `translate3d(${(P.x - c / 2).toFixed(1)}px, ${(P.y - c * LV.CHAN).toFixed(1)}px, 0)`;
    ui.lat.style.transform = `rotate(${P.goc.toFixed(2)}deg) scaleX(${P.huong})`;
  }

  // ---------- Mép và chỗ đậu ----------
  function sanY() {
    const tb = document.getElementById('tabbar');
    if (tb && tb.offsetHeight > 0) {
      const r = tb.getBoundingClientRect();
      if (r.top > 0 && r.top < caoKhung()) return r.top - 2;     // đứng trên thanh điều hướng dưới
    }
    return caoKhung() - 6;
  }
  function dauTrang() {
    const h = document.querySelector('.app-header');
    if (!h) return 0;
    const r = h.getBoundingClientRect();
    return r.height > 0 ? Math.max(0, r.bottom) : 0;
  }
  /** Mép dưới cùng và mép trên của các thẻ đang nhìn thấy (toạ độ khung nhìn). */
  function dsMep() {
    const w = rongKhung();
    const san = sanY();
    const ds = [{ x1: 6, x2: w - 6, y: san, san: true }];
    const hb = dauTrang();
    let list = [];
    try { list = document.querySelectorAll(LEDGE_SEL); } catch { list = []; }
    for (const el of list) {
      const r = el.getBoundingClientRect();
      if (r.width < 140 || r.height < 36) continue;
      if (r.top < hb + 6 || r.top > san - 48 || r.right < 24 || r.left > w - 24) continue;
      const m = { x1: Math.max(6, r.left + 4), x2: Math.min(w - 6, r.right - 4), y: r.top + 1, el };
      if (ds.some((o) => Math.abs(o.y - m.y) < 2 && Math.abs(o.x1 - m.x1) < 2 && Math.abs(o.x2 - m.x2) < 2)) continue;
      ds.push(m);
    }
    return ds;
  }
  /** Mép đang đứng, đo lại theo thẻ thật mỗi lần gọi (thẻ cuộn thì mép cuộn theo). */
  function mepHienTai() {
    if (P.the && P.the.isConnected) {
      const r = P.the.getBoundingClientRect();
      const w = rongKhung();
      return { x1: Math.max(6, r.left + 4), x2: Math.min(w - 6, r.right - 4), y: r.top + 1, el: P.the };
    }
    return { x1: 6, x2: rongKhung() - 6, y: sanY(), san: true };
  }
  /** Thân con vật đứng tại chân (x, y) có đè lên nút, ô nhập đang tắt mà vẫn nhìn thấy không. */
  function deNutTat(x, y, c) {
    for (const el of document.querySelectorAll(NUT_TAT)) {
      if (el.closest('.linh-vat, .linh-vat__menu')) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.right > x - c * 0.34 && r.left < x + c * 0.34 && r.bottom > y - c * 0.78 && r.top < y - c * 0.12) return true;
    }
    return false;
  }
  /** Khung con vật đứng tại chân (x, y) có đè lên phần tử bấm được, ô nhập không (vài điểm trên thân)? true = chỗ trống. */
  function libre(x, y, c) {
    if (typeof document.elementsFromPoint !== 'function') return true;
    const pts = [[0, -0.12], [-0.2, -0.2], [0.2, -0.2], [-0.34, -0.3], [0.34, -0.3], [0, -0.42], [-0.18, -0.62], [0.18, -0.62], [0, -0.78]];
    for (const [dx, dy] of pts) {
      const px = x + dx * c;
      const py = y + dy * c;
      if (px < 0 || py < 0 || px >= rongKhung() || py >= caoKhung()) continue;
      for (const el of document.elementsFromPoint(px, py)) {
        if (el.closest('.linh-vat, .linh-vat__menu')) continue;
        if (el.matches(CLICKABLE) || el.closest(CLICKABLE)) return false;
      }
    }
    return !deNutTat(x, y, c);
  }

  /** Con vật đứng tại (x, y) không che chữ nào của trang. */
  function khongCheChu(x, y, c) {
    if (typeof document.elementsFromPoint !== 'function') return true;
    const x1 = x - c * 0.34, x2 = x + c * 0.34, y1 = y - c * 0.72, y2 = y + c * 0.02;   // kể cả cánh, tay dang ra
    const xem = new Set();
    for (const dy of [0, 0.15, 0.3, 0.45, 0.6, 0.7]) {
      for (const dx of [-0.32, -0.16, 0, 0.16, 0.32]) {
        const px = x + dx * c, py = y - dy * c;
        if (px < 0 || py < 0 || px >= rongKhung() || py >= caoKhung()) continue;
        for (const el of document.elementsFromPoint(px, py)) {
          if (el.id === 'app-main') break;
          if (!el.closest('.linh-vat, .linh-vat__menu')) xem.add(el);
        }
      }
    }
    const g = document.createRange();
    for (const el of xem) {
      for (const n of el.childNodes) {
        if (n.nodeType !== 3 || !n.data.trim()) continue;
        g.selectNodeContents(n);
        for (const q of g.getClientRects()) if (q.width && q.right > x1 && q.left < x2 && q.bottom > y1 && q.top < y2) return false;
      }
    }
    return true;
  }
  const choDep = (x, y, c) => libre(x, y, c) && khongCheChu(x, y, c);

  /**
   * Chỗ người học thả (hoặc chỗ tự đứng) không được che nút tra từ .mw-fab: vùng bắt chuột của con vật nằm trên nút nên bấm nút
   * thành bấm con vật. Đè lên nút thì dạt ngang sang trái, sát mép nút. true = đã dạt.
   */
  function tranhNutTra() {
    const f = document.querySelector('.mw-fab');
    if (!f || f.hidden || !ui.co) return false;
    const r = f.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const c = ui.co;
    const lech = LV.lechKhoiNut({ x: P.x, y: P.y }, c, { x1: r.left, y1: r.top, x2: r.right, y2: r.bottom });
    if (!lech) return false;
    P.x = Math.max(c * 0.3, Math.min(rongKhung() - c * 0.3, lech.x));
    if (P.the) P.lech = P.x - P.the.getBoundingClientRect().left;
    ve();
    return true;
  }

  /** Sau khi trang vẽ lại: nếu con vật đứng tự do đè lên nút thì dời sang chỗ trống gần nhất (trạng thái ngồi yên chỉ tránh nút tra từ). */
  function henKiem() {
    clearTimeout(tmKiem);
    tmKiem = setTimeout(kiemChoDau, 150);
  }
  function kiemChoDau() {
    tmKiem = 0;
    if (!ui.on || keo || ui.nap || ['cam', 'bay', 'lay-da'].includes(P.viec)) return;
    if (tranhNutTra() && P.ngoi) ghiViTri({ x: P.x / rongKhung(), y: P.y / caoKhung(), ngoi: true });
    if (P.ngoi || P.viec === 'di') return;
    const c = ui.co;
    if (choDep(P.x, P.y, c)) return;
    const meps = dsMep();
    // Trang kín chữ, không còn chỗ trống hẳn: ít nhất không đứng trên nút
    const cho = LV.chonChoTrong(meps, P, (m, x) => choDep(x, m.y, c))
      || (libre(P.x, P.y, c) ? null : LV.chonChoTrong(meps, P, (m, x) => libre(x, m.y, c)));
    if (!cho) return;
    const cungMep = Math.abs(cho.y - P.y) < 3;
    if (che().diLai && !tinh() && cungMep) {
      P.tuan = null;
      batDauDi(cho.x);
    } else if (che().diLai && che().roi && !tinh()) {
      gio = performance.now();
      batDauNhay(cho, meps);
    } else {
      P.x = cho.x;
      datLenMep(cho.mep);
      P.vx = 0; P.vy = 0;
      ve();
      tranhNutTra();
    }
  }

  function datLenMep(m) {
    P.the = m && m.el ? m.el : null;
    if (P.the) P.lech = P.x - P.the.getBoundingClientRect().left;
    P.y = m ? m.y : sanY();
  }
  /** Đặt thẳng xuống mép bên dưới (không bay): chuyển động Nhẹ/Tắt, khôi phục chỗ đã nhớ. */
  function snapXuong() {
    const c = ui.co;
    P.x = Math.max(c * 0.3, Math.min(rongKhung() - c * 0.3, P.x));
    datLenMep(LV.mepDuoi(dsMep(), P.x, P.y));
    P.vx = 0; P.vy = 0;
    ve();
    tranhNutTra();
  }
  /** Thẻ đang đậu không còn (đổi trang, ra khỏi màn hình): rơi êm xuống mép khác, không giật về góc. */
  function roi() {
    P.the = null;
    P.tuan = null;
    P.meps = null;
    P.tha = false;
    if (che().roi && !document.hidden) {
      clearTimeout(tm); tm = 0;
      P.viec = 'bay';
      P.vx = 0; P.vy = 0;
      dang('hop');
      batLoop();
    } else {
      snapXuong();
      dung(600);
    }
  }
  /** Cache mép đang đi tối đa 100 ms để tránh đọc getBoundingClientRect gây tính lại bố cục liên tục khi SVG chạy hoạt ảnh. */
  let mepDiNho = null;
  function mepDangDi() {
    const t = performance.now();
    if (mepDiNho && mepDiNho.el === P.the && t - mepDiNho.t < 100) return mepDiNho;
    let k;
    if (P.the && P.the.isConnected) {
      const r = P.the.getBoundingClientRect();
      const w = rongKhung();
      k = { m: { x1: Math.max(6, r.left + 4), x2: Math.min(w - 6, r.right - 4), y: r.top + 1, el: P.the }, trai: r.left, khuat: theKhuat(r) };
    } else if (P.the) {
      k = { m: mepHienTai(), trai: 0, khuat: true };
    } else {
      k = { m: mepHienTai(), trai: 0, khuat: false };
    }
    mepDiNho = { ...k, el: P.the, t };
    return mepDiNho;
  }

  /** Thẻ (khung r) đã trôi ra khỏi màn hình hoặc quá bé để đứng: con vật phải rời thẻ. */
  const theKhuat = (r) => r.width < 100 || r.top < dauTrang() + 2 || r.top > sanY() - 30 || r.bottom < 30;
  /** Theo thẻ khi trang cuộn, đổi kích cỡ, vẽ lại. Không bám vào vòng requestAnimationFrame: ngồi yên vẫn theo được. */
  function theoDoi() {
    if (!ui.on || ui.nap || P.viec === 'bay' || P.viec === 'cam' || P.viec === 'lay-da') return;
    mepDiNho = null;
    const c = ui.co;
    if (P.viec === 'di' && !P.the) return;      // đang đi trên mép dưới khung: buoc() lo toạ độ
    if (!P.the) {
      const y = sanY();
      const x = Math.max(c * 0.3, Math.min(rongKhung() - c * 0.3, P.x));
      if (Math.abs(P.y - y) > 0.5 || x !== P.x) { P.y = y; P.x = x; ve(); }
      return;
    }
    if (!P.the.isConnected) { roi(); return; }
    const r = P.the.getBoundingClientRect();
    if (theKhuat(r)) { roi(); return; }
    if (P.viec === 'di') return;                // đang đi: buoc() lo toạ độ ngang, ở đây chỉ kiểm thẻ còn trong màn hình
    P.x = Math.min(r.right - 6, Math.max(r.left + 6, r.left + P.lech));
    P.y = r.top + 1;
    ve();
  }

  // ---------- Vòng chuyển động (chỉ chạy khi đang đi, bay, bị kéo) ----------
  function batLoop() {
    if (raf || !ui.on || document.hidden) return;
    gio = performance.now();
    truoc = gio;
    raf = requestAnimationFrame(vong);
  }
  function vong(t) {
    raf = 0;
    if (!ui.on) return;
    const dt = Math.max(0, Math.min(0.033, (t - truoc) / 1000));
    truoc = t;
    gio = t;
    buoc(dt);
    if (P.viec !== 'dung' || Math.abs(P.goc) > 0.05) raf = requestAnimationFrame(vong);
    else { P.goc = 0; ve(); }   // ngồi yên: không còn requestAnimationFrame nào
  }
  const dung = (ms) => { P.viec = 'dung'; hen(ms); };
  function hen(ms) {
    clearTimeout(tm);
    tm = 0;
    if (!ui.on || tinh()) return;
    tm = setTimeout(nghiViec, ms);
  }
  /** Sau một sự kiện làm hết lý do ngồi yên (gõ xong, tab hiện lại, đổi cài đặt): tiếp tục tự đi sau một lúc. */
  function tiepTuc() {
    if (ui.on && P.viec === 'dung' && !tm && !tinh()) hen(700 + Math.random() * 1500);
  }
  function nguGat() {
    clearTimeout(tmNgu);
    tmNgu = 0;
    if (!P.ngoi) return;
    tmNgu = setTimeout(() => {
      tmNgu = 0;
      if (ui.on && P.ngoi && P.viec === 'dung') { P.ngu = true; datAct(ui.choi, 'ngu'); dang('sleep'); }
    }, DAT_NGU_MS);
  }

  function nghiViec() {
    tm = 0;
    if (!ui.on) return;
    if (tinh()) { datAct(ui.choi, P.ngu ? 'ngu' : ''); dang(P.ngu ? 'sleep' : 'idle'); return; }
    theoDoi();
    if (P.viec !== 'dung') return;
    if (tiepTuan()) return;
    gio = performance.now();
    const meps = dsMep();
    const khac = meps.some((m) => Math.abs(m.y - P.y) > 8);
    const act = LV.chonHanhDong(Math.random(), khac);
    chayHanhDong(act, { keu: false, tuDong: true });
  }

  /** Bước tới x trên mép đang đứng, bằng dáng đi của loài. */
  function batDauDi(x) {
    clearTimeout(tm); tm = 0;
    P.di = x;
    P.huong = x < P.x ? -1 : 1;
    P.viec = 'di';
    gio = performance.now();
    P.b0 = gio;
    P.u = 0;
    P.chia = LV.chiaBuoc(LV.dangDi(ui.ma), Math.abs(x - P.x), ui.co);
    datAct(ui.choi, 'dao');
    dangBuoc();
    batLoop();
  }
  /** Đi tuần: quay đầu đi lượt kế. Hết lượt, trang đổi chỗ hoặc đầu kia bị che thì thôi (trả false). */
  function tiepTuan() {
    const t = P.tuan;
    P.tuan = null;
    if (!t || t.luot < 1 || t.the !== P.the) return false;
    const c = ui.co;
    const m = mepHienTai();
    const dich = Math.abs(P.x - t.trai) > Math.abs(P.x - t.phai) ? t.trai : t.phai;
    const x = Math.max(m.x1 + 30, Math.min(m.x2 - 30, dich));
    if (Math.abs(x - P.x) < c * 0.3 || !choDep(x, m.y, c)) return false;
    P.tuan = { ...t, luot: t.luot - 1 };
    batDauDi(x);
    return true;
  }

  /** Thu dọn dáng/act sau thời lượng hành động khi đang ở chế độ tĩnh (hoặc khi xem thử hành động Ngủ trưa). */
  function henKetThuc(ms, { xoaNgu = false } = {}) {
    clearTimeout(tmAct);
    tmAct = 0;
    if (xoaNgu || tinh()) {
      tmAct = setTimeout(() => {
        tmAct = 0;
        if (!ui.on || P.viec !== 'dung') return;
        if (xoaNgu) P.ngu = false;
        datAct(ui.choi, P.ngu ? 'ngu' : '');
        dang(P.ngu ? 'sleep' : 'idle');
        if (xoaNgu && !tinh()) hen(900);
      }, ms);
    } else {
      hen(ms);
    }
  }

  /** Chạy một trong 5 hành động trên linh vật đang hiện; âm thanh chỉ phát khi người dùng chủ động gọi. */
  function chayHanhDong(id, { keu: coKeu = true, tuDong = false } = {}) {
    if (!LV.hanhDongOf(id)) return false;
    if (!ui.on) return false;
    if (P.viec === 'cam' || P.viec === 'bay' || P.viec === 'lay-da') return false;
    if (coKeu && !tuDong) amThanh.phatHanhDong(cai().con, id);
    clearTimeout(tmNguBuoc); tmNguBuoc = 0;
    clearTimeout(tmAct); tmAct = 0;
    clearTimeout(tm); tm = 0;
    P.tuan = null;
    if (id === 'dao') {
      P.ngu = false;
      gio = performance.now();
      const c = ui.co;
      const meps = dsMep();
      const khac = meps.some((m) => Math.abs(m.y - P.y) > 8);
      datAct(ui.choi, 'dao');
      if (!P.ngoi && che().diLai && !document.hidden && khac && Math.random() < 0.28) {
        const cho = LV.chonCho(meps, P, Math.random, (m, x) => choDep(x, m.y, c));
        if (cho) { batDauNhay(cho, meps); return true; }
      }
      if (!P.ngoi && che().diLai && !document.hidden) {
        const m = mepHienTai();
        const t = LV.chonTuan(m, P.x, c, LV.dangDi(ui.ma), Math.random, (x) => choDep(x, m.y, c));
        if (t) {
          P.tuan = { ...t, the: P.the, luot: t.luot - 1 };
          batDauDi(t.phai - P.x < c * 0.3 || (P.x - t.trai >= c * 0.3 && Math.random() < 0.5) ? t.trai : t.phai);
          return true;
        }
        for (let i = 0; i < 4; i += 1) {         // chỗ đứng chật: dời hẳn sang chỗ khác trên cùng mép
          const x = LV.diemDi(m, Math.random());
          if (choDep(x, m.y, c)) { batDauDi(x); return true; }
        }
      }
      if (P.viec === 'di') P.viec = 'dung';
      dangBuoc();
      henKetThuc(1100);
      return true;
    }
    if (P.viec === 'di') P.viec = 'dung';
    if (id === 'bieu-dien') {
      P.ngu = false;
      dang('ring');
      datAct(ui.choi, 'bieu-dien');
      henKetThuc(tuDong ? 3400 : 3800);
    } else if (id === 'mung') {
      P.ngu = false;
      dang('cheer');
      datAct(ui.choi, 'mung');
      henKetThuc(2100);
    } else if (id === 'dua') {
      P.ngu = false;
      dang('idle');
      datAct(ui.choi, 'dua');
      henKetThuc(2000);
    } else {
      P.ngu = true;
      dang('sleep');
      datAct(ui.choi, 'ngu');
      tmNguBuoc = setTimeout(() => {
        tmNguBuoc = 0;
        if (ui.on && P.ngu && P.viec === 'dung') dang('snooze');
      }, 2200);
      if (tuDong) hen(6200);
      else henKetThuc(6000, { xoaNgu: true });
    }
    return true;
  }

  /** Nhảy sang chỗ đậu `cho` (từ LV.chonCho / LV.chonChoTrong): ngồi xuống lấy đà 150 ms rồi bay. */
  function batDauNhay(cho, meps) {
    const j = LV.nhay(P, cho);
    P.vx = j.vx; P.vy = j.vy;
    P.huong = j.vx < 0 ? -1 : 1;
    P.the = null;
    P.tuan = null;
    P.meps = meps; P.mepAt = gio;
    P.viec = 'lay-da';
    P.het = gio + 150;
    P.tha = false;
    clearTimeout(tm); tm = 0;
    dang('land');
    batLoop();
  }

  function buoc(dt) {
    const c = ui.co;
    if (P.viec === 'cam') {
      P.vgoc += (-P.goc * 70 - P.vgoc * 7 + P.gt * 1.1) * dt;
      P.gt = 0;
      P.goc = Math.max(-48, Math.min(48, P.goc + P.vgoc * dt));
      ve();
      return;
    }
    P.goc += (0 - P.goc) * Math.min(1, dt * 14);
    if (P.viec === 'di') {
      const k = mepDangDi();
      if (k.khuat) { roi(); return; }   // thẻ trôi khỏi màn hình lúc đang đi
      const m = k.m;
      const d = LV.dangDi(ui.ma);
      const u = Math.max(P.u, (gio - P.b0) / (d.chuKy * 1000));
      const hetMep = P.huong < 0 ? P.x < m.x1 + 16 : P.x > m.x2 - 16;
      // Dời ngang theo pha bước chân để chân không trượt; đủ số bước đã chia thì thôi, nên đáp đúng đích
      if (!hetMep) P.x += P.huong * P.chia.he * (LV.quangDi(d, Math.min(u, P.chia.chuKy)) - LV.quangDi(d, Math.min(P.u, P.chia.chuKy)));
      P.u = u;
      P.y = m.y;
      if (P.the) P.lech = P.x - k.trai;
      const het = hetMep || u >= P.chia.chuKy || (P.di - P.x) * P.huong <= 0.5;
      if ((tinh() || het) && LV.chamDat(d, u % 1)) {
        datAct(ui.choi, '');
        dang('idle');
        dung(P.tuan && P.tuan.luot > 0 ? d.nghi[0] + Math.random() * (d.nghi[1] - d.nghi[0]) : 900 + Math.random() * 2600);
      }
    } else if (P.viec === 'lay-da') {
      if (gio > P.het) { P.viec = 'bay'; dang('hop'); }
    } else if (P.viec === 'bay') {
      if (!P.meps || gio - P.mepAt > 120) { P.meps = dsMep(); P.mepAt = gio; }
      const lucRoi = Math.min(1, Math.max(0.35, Math.abs(P.vy) / 1100));
      const r = LV.buocBay(P, dt, { meps: P.meps, rong: rongKhung(), c });
      P.x = r.x; P.y = r.y; P.vx = r.vx; P.vy = r.vy;
      if (r.lat) P.huong *= -1;
      if (r.ha) danh(r, lucRoi);
    }
    ve();
  }

  /** Đáp xuống một mép. */
  function danh(r, lucRoi = 0.65) {
    P.viec = 'dung';
    datLenMep(r.mep);
    datAct(ui.choi, '');
    dang('land');
    const lamTha = P.tha;
    P.tha = false;
    tranhNutTra();
    if (lamTha) {
      if (r.manh) keu('dap', lucRoi);
      P.ngoi = true;
      P.ngu = false;
      ghiViTri({ x: P.x / rongKhung(), y: P.y / caoKhung(), ngoi: true });
      nguGat();
      baoThaMotLan();
    }
    hen(P.ngoi ? 1500 : 760);
  }

  function baoThaMotLan() {
    if (daBao()) return;
    datDaBao();
    TA.ui.toast(`${LV.conOf(cai().con).ten} ngồi yên ở chỗ bạn thả. Bấm chuột phải vào nó rồi chọn “Đi dạo tiếp” để thả nó ra (hoặc vào Cài đặt → Linh vật).`, { type: 'info', timeout: 8000 });
  }

  // ---------- Bộ tổng hợp âm thanh Web Audio (0 fetch, chạy ở file://, né hook play của alarm.js) ----------
  const HO_SO_AM = {
    ket: { base: 659.3, wave: 'triangle', harm: 0.24, harmRatio: 2, cut: 2700, scale: [0, 4, 7, 12], timbre: 'chirp' },
    mun: { base: 392.0, wave: 'triangle', harm: 0.28, harmRatio: 3, cut: 1700, scale: [0, 3, 7, 10], timbre: 'meow' },
    corgi: { base: 440.0, wave: 'triangle', harm: 0.26, harmRatio: 1.5, cut: 2150, scale: [0, 4, 7, 12], timbre: 'yip' },
    tho: { base: 587.3, wave: 'sine', harm: 0.24, harmRatio: 2, cut: 2900, scale: [0, 2, 4, 7], timbre: 'hop' },
    canhcut: { base: 784.0, wave: 'sine', harm: 0.22, harmRatio: 3, cut: 3800, scale: [0, 4, 7, 11], timbre: 'bell' },
    capy: { base: 293.7, wave: 'triangle', harm: 0.18, harmRatio: 2, cut: 1280, scale: [0, 2, 5, 7], timbre: 'wood' },
    ech: { base: 523.3, wave: 'sine', harm: 0.22, harmRatio: 2, cut: 2050, scale: [0, 4, 7, 10], timbre: 'pluck' },
    gaunau: { base: 246.9, wave: 'triangle', harm: 0.25, harmRatio: 2, cut: 1280, scale: [0, 2, 4, 7], timbre: 'wood' },
  };
  const luKeu = Object.create(null);

  const amThanh = (() => {
    let ac = null;
    let master = null;
    let delay = null;
    const hz = (base, st, jitter) => base * (2 ** (st / 12)) * jitter;
    const hoSo = (ma) => {
      if (HO_SO_AM[ma]) return HO_SO_AM[ma];
      let h = 2166136261;
      const s = String(ma || 'pet');
      for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
      const pent = [261.6, 293.7, 329.6, 392.0, 440.0, 523.3, 587.3, 659.3];
      return { base: pent[(h >>> 0) % pent.length], wave: 'sine', harm: 0.22, harmRatio: 2, cut: 1900 + ((h >>> 4) % 900), scale: [0, 2, 4, 7] };
    };
    function moCtx() {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!ac || ac.state === 'closed') {
        ac = new Ctx();
        master = ac.createGain();
        master.gain.value = 0.26;
        master.connect(ac.destination);
        delay = ac.createDelay(0.2);
        delay.delayTime.value = 0.055;
        const dFilt = ac.createBiquadFilter();
        dFilt.type = 'lowpass';
        dFilt.frequency.value = 2200;
        const wet = ac.createGain();
        wet.gain.value = 0.125; // -18 dB vang ấm ngắn
        delay.connect(dFilt);
        dFilt.connect(wet);
        wet.connect(master);
      }
      if (ac.state === 'suspended' && typeof ac.resume === 'function') ac.resume().catch(() => {});
      return ac;
    }
    function not(ctx, o) {
      const t0 = o.t;
      const dur = Math.max(0.05, o.dur);
      const att = Math.min(o.att ?? 0.012, dur * 0.45);
      const rel = Math.min(o.rel ?? dur * 0.5, dur - att);
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      const filt = ctx.createBiquadFilter();
      const env = ctx.createGain();
      osc1.type = o.wave || 'sine';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(o.f0, t0);
      osc2.frequency.setValueAtTime(o.f0 * (o.harmRatio || 2), t0);
      if (o.f1 && o.f1 !== o.f0) {
        osc1.frequency.exponentialRampToValueAtTime(Math.max(40, o.f1), t0 + dur * 0.85);
        osc2.frequency.exponentialRampToValueAtTime(Math.max(40, o.f1 * (o.harmRatio || 2)), t0 + dur * 0.85);
      }
      g2.gain.value = o.harm ?? 0.2;
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(o.cut || 2200, t0);
      filt.Q.value = o.q ?? 0.9;
      const peak = Math.max(0.001, o.amp ?? 0.7);
      const sus = peak * (o.sus ?? 0.45);
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(peak, t0 + att);
      env.gain.exponentialRampToValueAtTime(Math.max(0.0002, sus), t0 + Math.max(att + 0.005, dur - rel));
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc1.connect(filt);
      osc2.connect(g2);
      g2.connect(filt);
      filt.connect(env);
      env.connect(master);
      env.connect(delay);
      osc1.start(t0);
      osc2.start(t0);
      osc1.stop(t0 + dur + 0.025);
      osc2.stop(t0 + dur + 0.025);
    }
    function duPhongAudio(ten, to = 0.8) {
      try {
        const a = new Audio(`${DIR}keu/${LV.tiengTep(ten)}`);
        a.volume = to;
        const p = a.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch { /* không có Audio */ }
    }
    function duocPhat(key) {
      if (!cai().keu || khoaThi()) return false;
      const now = Date.now();
      if (luKeu[key] && now - luKeu[key] < 280) return false;
      luKeu[key] = now;
      return true;
    }
    function phatHanhDong(ma, act = 'mung', vol = 0.85) {
      if (!duocPhat(`${ma}:${act}`)) return;
      try {
        const ctx = moCtx();
        if (!ctx) { duPhongAudio(ma, vol); return; }
        const p = hoSo(ma);
        const s = p.scale;
        const j = 1 + (Math.random() * 2 - 1) * 0.04;
        const t = ctx.currentTime + 0.01;
        const a = Math.max(0.15, Math.min(1, vol));
        if (act === 'dao') {
          not(ctx, { ...p, t, dur: 0.085, f0: hz(p.base, s[0], j), f1: hz(p.base, s[1], j), amp: 0.5 * a, att: 0.008, rel: 0.05 });
          not(ctx, { ...p, t: t + 0.095, dur: 0.11, f0: hz(p.base, s[1], j), f1: hz(p.base, s[2], j), amp: 0.44 * a, att: 0.008, rel: 0.065 });
        } else if (act === 'bieu-dien') {
          [0, 1, 2, 3].forEach((k, i) => {
            const f = hz(p.base, s[k], j);
            const rel = p.timbre === 'bell' ? 0.24 : (i === 3 ? 0.2 : 0.075);
            const att = p.timbre === 'flute' ? 0.025 : 0.01;
            not(ctx, { ...p, t: t + i * 0.12, dur: i === 3 ? 0.3 : 0.145, f0: f, amp: (i === 3 ? 0.64 : 0.52) * a, att, rel });
          });
        } else if (act === 'dua') {
          if (p.timbre === 'meow') {
            not(ctx, { ...p, t, dur: 0.19, f0: hz(p.base, s[0], j), f1: hz(p.base, s[2] + 1, j), amp: 0.54 * a, att: 0.02, rel: 0.08 });
            not(ctx, { ...p, t: t + 0.18, dur: 0.21, f0: hz(p.base, s[2] + 1, j), f1: hz(p.base, s[1], j), amp: 0.48 * a, att: 0.018, rel: 0.12 });
          } else if (p.timbre === 'yip') {
            not(ctx, { ...p, t, dur: 0.09, f0: hz(p.base, s[0], j), f1: hz(p.base, s[2], j), amp: 0.58 * a, att: 0.006, rel: 0.045 });
            not(ctx, { ...p, t: t + 0.1, dur: 0.11, f0: hz(p.base, s[1], j), f1: hz(p.base, s[3], j), amp: 0.6 * a, att: 0.006, rel: 0.065 });
          } else {
            not(ctx, { ...p, t, dur: 0.115, f0: hz(p.base, s[0], j), f1: hz(p.base, s[2], j), amp: 0.56 * a, att: 0.009, rel: 0.06 });
            not(ctx, { ...p, t: t + 0.125, dur: 0.125, f0: hz(p.base, s[2], j), f1: hz(p.base, s[0], j), amp: 0.5 * a, att: 0.009, rel: 0.065 });
            not(ctx, { ...p, t: t + 0.26, dur: 0.16, f0: hz(p.base, s[1], j), f1: hz(p.base, s[3], j), amp: 0.58 * a, att: 0.008, rel: 0.095 });
          }
        } else if (act === 'ngu') {
          not(ctx, { ...p, t, dur: 0.44, f0: hz(p.base, s[1], j), f1: hz(p.base, s[0], j), cut: p.cut * 0.62, harm: p.harm * 0.52, amp: 0.34 * a, att: 0.05, rel: 0.3 });
          not(ctx, { ...p, t: t + 0.38, dur: 0.52, f0: hz(p.base, s[0], j), f1: hz(p.base, s[0] - 2, j), cut: p.cut * 0.52, harm: p.harm * 0.42, amp: 0.28 * a, att: 0.06, rel: 0.38 });
        } else { // mung
          const step = p.timbre === 'wood' ? 0.1 : p.timbre === 'yip' ? 0.072 : 0.082;
          const att = p.timbre === 'flute' ? 0.022 : p.timbre === 'pluck' ? 0.005 : 0.009;
          [0, 1, 2, 3].forEach((k, i) => {
            const rel = p.timbre === 'bell' && i === 3 ? 0.28 : (i === 3 ? 0.22 : 0.08);
            not(ctx, { ...p, t: t + i * step, dur: i === 3 ? 0.34 : 0.145, f0: hz(p.base, s[k], j), amp: (i === 3 ? 0.66 : 0.5) * a, att, rel });
          });
        }
      } catch { duPhongAudio(ma, vol); }
    }
    function phatPhu(ten, luc = 0.6) {
      if (!duocPhat(`phu:${ten}`)) return;
      try {
        const ctx = moCtx();
        if (!ctx) { duPhongAudio(ten, luc); return; }
        const p = hoSo(cai().con);
        const j = 1 + (Math.random() * 2 - 1) * 0.04;
        const t = ctx.currentTime + 0.006;
        const v = Math.max(0.2, Math.min(1, luc));
        if (ten === 'nhac') {
          not(ctx, { wave: 'sine', harm: 0.18, harmRatio: 2, cut: 2400, t, dur: 0.14, f0: p.base * 0.78 * j, f1: p.base * 1.28 * j, amp: 0.48 * v, att: 0.01, rel: 0.08 });
        } else { // dap: âm đệm êm theo lực rơi
          not(ctx, { wave: 'sine', harm: 0.15, harmRatio: 1.5, cut: 420, t, dur: 0.16, f0: 148 * j, f1: 68 * j, amp: 0.75 * v, att: 0.006, rel: 0.11 });
        }
      } catch { duPhongAudio(ten, luc); }
    }
    return { phatHanhDong, phatPhu };
  })();

  function keu(ten, to = 0.8) {
    if (ten === 'nhac' || ten === 'dap') amThanh.phatPhu(ten, to);
    else amThanh.phatHanhDong(ten, 'mung', to);
  }

  // ---------- Kéo thả (bám tay 1:1; thả có đà) ----------
  function buildEl(tag, cls, attrs = {}) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  }

  function dung_() {
    if (ui.root) return;
    ui.root = buildEl('div', 'linh-vat', { id: 'lv-than', 'aria-hidden': 'true', hidden: '' });
    ui.lat = buildEl('div', 'linh-vat__lat');
    ui.choi = buildEl('div', 'linh-vat__choi');
    ui.bat = buildEl('div', 'linh-vat__bat', { tabindex: '-1' });
    ui.lat.appendChild(ui.choi);
    ui.root.append(ui.lat, ui.bat);
    document.body.appendChild(ui.root);
    ui.bat.addEventListener('pointerdown', onDown);
    ui.bat.addEventListener('pointermove', onMove);
    ui.bat.addEventListener('pointerup', onUp);
    ui.bat.addEventListener('pointercancel', onUp);
    ui.bat.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      moMenu(e.clientX || (P.x), e.clientY || (P.y - ui.co / 2));
    });
  }

  function onDown(e) {
    if (e.button && e.button !== 0) return;
    dongMenu();
    // Đang đi thì đứng lại dưới ngón tay: chạm giữ 560 ms mà con vật bỏ đi thì menu mở sai chỗ và click giả rơi vào trang
    clearTimeout(tm); tm = 0;
    clearTimeout(tmAct); tmAct = 0;
    P.tuan = null;
    if (P.viec === 'di') { P.viec = 'dung'; dang('idle'); }
    try { ui.bat.setPointerCapture(e.pointerId); } catch { /* bỏ qua */ }
    keo = { id: e.pointerId, x: e.clientX, y: e.clientY, px: P.x, py: P.y, lx: e.clientX, ly: e.clientY, t: performance.now(), vx: 0, vy: 0, cam: false, menu: false };
    if (e.pointerType !== 'mouse') {
      keo.lau = setTimeout(() => {
        if (keo && !keo.cam) { keo.menu = true; moMenu(keo.x, keo.y); }
      }, LONG_PRESS_MS);
    }
  }
  function onMove(e) {
    if (!keo || e.pointerId !== keo.id) return;
    const d = Math.hypot(e.clientX - keo.x, e.clientY - keo.y);
    if (!keo.cam && d > 5 && !keo.menu) {
      keo.cam = true;
      clearTimeout(keo.lau);
      clearTimeout(tm); tm = 0;
      clearTimeout(tmAct); tmAct = 0;
      clearTimeout(tmNgu); tmNgu = 0;
      clearTimeout(tmNguBuoc); tmNguBuoc = 0;
      P.viec = 'cam'; P.gt = 0; P.vgoc = 0; P.ngu = false; P.the = null; P.meps = null;
      datAct(ui.choi, '');
      ui.root.classList.add('is-dragging');
      dang('held');
      keu('nhac', 0.5);
      batLoop();
    }
    if (!keo.cam) return;
    const t = performance.now();
    const dt = Math.max(8, t - keo.t);
    const dx = e.clientX - keo.lx;
    keo.vx = keo.vx * 0.6 + (dx / dt) * 400;
    keo.vy = keo.vy * 0.6 + ((e.clientY - keo.ly) / dt) * 400;
    P.gt += -dx * 42;
    keo.lx = e.clientX; keo.ly = e.clientY; keo.t = t;
    const k = LV.kepToaDo(keo.px + e.clientX - keo.x, keo.py + e.clientY - keo.y, ui.co, rongKhung(), caoKhung());
    P.x = k.x; P.y = k.y;
    ve();   // bám tay ngay trong sự kiện, không chờ khung hình kế
  }
  function onUp(e) {
    if (!keo || (e && e.pointerId !== keo.id)) return;
    clearTimeout(keo.lau);
    const k = keo;
    keo = null;
    try { ui.bat.releasePointerCapture(k.id); } catch { /* bỏ qua */ }
    ui.root.classList.remove('is-dragging');
    if (k.menu) {
      // Nhấc ngón sau chạm giữ: trình duyệt phát mousedown/click giả và chuyển tiêu điểm; không để chúng đóng menu vừa mở
      boQuaTieuDiem = performance.now() + 600;
      if (P.viec === 'dung') hen(1500);
      return;
    }
    if (k.cam) {
      P.ngu = false;
      P.ngoi = true;
      if (che().roi) {
        if (performance.now() - k.t > 90) { k.vx = 0; k.vy = 0; }   // dừng tay trước khi thả thì không ném
        P.vx = Math.max(-900, Math.min(900, k.vx));
        P.vy = Math.max(-1000, Math.min(700, k.vy));
        P.viec = 'bay';
        P.tha = true;
        P.meps = null;
        batLoop();
      } else {
        // Nhẹ/Tắt: đặt thẳng xuống mép bên dưới, không bay
        P.tha = true;
        snapXuong();
        danh({ mep: LV.mepDuoi(dsMep(), P.x, P.y), manh: false });
      }
    } else {
      // Bấm: luân phiên mung -> bieu-dien -> dua -> dao; bấm đúp nhanh kích dua
      const now = performance.now();
      let act;
      if (bamCuoi && now - bamCuoi < 380) {
        act = 'dua';
        bamCuoi = 0;
      } else {
        act = CHU_KY_BAM[bamIdx % CHU_KY_BAM.length];
        bamIdx = (bamIdx + 1) % CHU_KY_BAM.length;
        bamCuoi = now;
      }
      P.ngu = false;
      if (ui.choi) {
        clearTimeout(tmPet);
        ui.choi.classList.remove('is-pet');
        void ui.choi.getBoundingClientRect();
        ui.choi.classList.add('is-pet');
        tmPet = setTimeout(() => { tmPet = 0; if (ui.choi) ui.choi.classList.remove('is-pet'); }, 340);
      }
      chayHanhDong(act, { keu: true });
      if (P.ngoi && act !== 'dao') nguGat();
    }
  }

  // ---------- Menu chuột phải (kiểu .menu của app) ----------
  let truocMenu = null;
  let boQuaTieuDiem = 0;   // tới lúc này thì mọi lần đổi tiêu điểm là do chạm giữ (cảm ứng), chưa phải người học đi nơi khác
  function buildMenu() {
    if (ui.menu) return ui.menu;
    ui.menu = buildEl('div', 'menu linh-vat__menu', { role: 'menu', 'aria-label': 'Linh vật', hidden: '' });
    ui.menu.addEventListener('click', (e) => {
      const act = e.target.closest('[data-lv-thu-act]');
      if (act) {
        const id = act.dataset.lvThuAct;
        dongMenu({ tra: false });
        chayHanhDong(id, { keu: true });
        return;
      }
      const b = e.target.closest('[data-lv-menu]');
      if (!b) return;
      const id = b.dataset.lvMenu;
      dongMenu({ tra: false });
      hanhDong(id);
    });
    ui.menu.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dongMenu({ tra: true }); }
    });
    document.body.appendChild(ui.menu);
    return ui.menu;
  }
  function moMenu(x, y) {
    const m = buildMenu();
    truocMenu = document.activeElement;
    const con = LV.conOf(cai().con);
    const acts = LV.HANH_DONG.map((a) => `<button type="button" class="linh-vat__menu-act" role="menuitem" data-lv-thu-act="${a.id}" title="${a.moTa}">${a.ten}</button>`).join('');
    const cmds = LV.menuMuc(P.ngoi).map((it) => `<button type="button" class="menu__item" role="menuitem" data-lv-menu="${it.id}">${it.nhan}</button>`).join('');
    m.innerHTML = `<div class="linh-vat__menu-nhan">${con ? `${con.ten} · ` : ''}5 hành động</div><div class="linh-vat__menu-acts">${acts}</div>${cmds}`;
    m.hidden = false;
    boQuaTieuDiem = 0;
    const w = m.offsetWidth;
    const h = m.offsetHeight;
    m.style.left = `${Math.max(8, Math.min(x, rongKhung() - w - 8))}px`;
    m.style.top = `${Math.max(8, Math.min(y, caoKhung() - h - 8))}px`;
    document.addEventListener('pointerdown', ngoaiMenu, true);
    const dau = m.querySelector('[role="menuitem"]');
    if (dau) dau.focus({ preventScroll: true });
    document.addEventListener('focusin', ngoaiTieuDiem, true);
  }
  /** Bảng lệnh, hộp thoại mở ra (lấy tiêu điểm) thì menu linh vật đóng, không nằm chờ phía sau. */
  function ngoaiTieuDiem(e) {
    if (!ui.menu || ui.menu.hidden) return;
    const t = e.target;
    if (performance.now() < boQuaTieuDiem) return;
    if (t && t.closest && (ui.menu.contains(t) || t.closest('.linh-vat'))) return;
    dongMenu({ tra: false });
  }
  function ngoaiMenu(e) {
    if (ui.menu && !ui.menu.contains(e.target)) dongMenu({ tra: false });
  }
  function dongMenu({ tra = false } = {}) {
    if (!ui.menu || ui.menu.hidden) return;
    ui.menu.hidden = true;
    document.removeEventListener('pointerdown', ngoaiMenu, true);
    document.removeEventListener('focusin', ngoaiTieuDiem, true);
    const t = truocMenu;
    truocMenu = null;
    if (tra && t && t.isConnected && typeof t.focus === 'function') { try { t.focus({ preventScroll: true }); } catch { /* bỏ qua */ } }
  }

  /** Lệnh chung của menu chuột phải và mục Cài đặt (cùng một đường để hai nơi luôn khớp). */
  function hanhDong(id) {
    const c = cai();
    const con = LV.conOf(c.con);
    clearTimeout(tmAct); tmAct = 0;
    P.tuan = null;
    if (id === 'ngoi') {
      P.ngoi = !P.ngoi;
      P.ngu = false;
      clearTimeout(tmNgu); tmNgu = 0;
      clearTimeout(tmNguBuoc); tmNguBuoc = 0;
      const vt = docViTri();
      if (ui.on) {
        ghiViTri({ x: vt ? vt.x : P.x / rongKhung(), y: vt ? vt.y : P.y / caoKhung(), ngoi: P.ngoi });
        datAct(ui.choi, '');
        dang('idle');
        if (P.ngoi) { if (P.viec === 'di') dung(300); nguGat(); } else { P.viec = P.viec === 'bay' ? 'bay' : 'dung'; hen(500); }
      } else {
        ghiViTri({ x: vt ? vt.x : 0.5, y: vt ? vt.y : 0.95, ngoi: P.ngoi });
      }
    } else if (id === 'ngu') {
      P.ngoi = true; P.ngu = true;
      clearTimeout(tm); tm = 0;
      clearTimeout(tmNguBuoc); tmNguBuoc = 0;
      if (P.viec === 'di') P.viec = 'dung';
      datAct(ui.choi, 'ngu');
      dang('sleep');
      tmNguBuoc = setTimeout(() => {
        tmNguBuoc = 0;
        if (ui.on && P.ngu && P.viec === 'dung') dang('snooze');
      }, 2200);
      const vt = docViTri();
      ghiViTri({ x: vt ? vt.x : P.x / rongKhung(), y: vt ? vt.y : P.y / caoKhung(), ngoi: true });
    } else if (id === 'doi') {
      const i = LV.CON.findIndex((x) => x.ma === c.con);
      const tiep = LV.CON[(i + 1) % LV.CON.length].ma;
      luuCai({ con: tiep });
      setTimeout(() => keu(tiep), 80);
    } else if (id === 'an') {
      luuCai({ anToi: LV.anToiNgayMai() });
      TA.ui.toast(`${con.ten} đi chơi, mai về. Muốn gọi lại ngay thì vào Cài đặt → Linh vật.`, {
        type: 'info', timeout: 7000, action: { label: 'Hoàn tác', run: () => luuCai({ anToi: '' }) },
      });
    } else if (id === 'tat') {
      luuCai({ bat: false });
      TA.ui.toast('Đã tắt linh vật. Bật lại ở Cài đặt → Linh vật.', {
        type: 'info', timeout: 7000, action: { label: 'Hoàn tác', run: () => luuCai({ bat: true }) },
      });
    }
    TA.bus.emit('linh-vat:doi', { id });
  }

  // ---------- Khi nào nấp ----------
  function khoaThi() {
    try {
      if (TA.router && typeof TA.router.isExamLocked === 'function' && TA.router.isExamLocked()) return true;
      // Đang ôn thẻ hoặc làm bài: con vật hay đứng đúng chỗ nút chấm và nuốt cú bấm
      if (document.body.classList.contains('is-focus')) return true;
      return !!document.querySelector('[data-shadow-rec][aria-pressed="true"]');   // đang ghi âm ở Chép chính tả
    } catch { return false; }
  }

  function an() {
    ++ui.nap;                                   // huỷ lần nạp hình đang chờ: nạp xong cũng không được hiện lại (tắt, ẩn, vào phòng thi)
    if (!ui.on) return;
    ui.on = false;
    P.tuan = null;
    if (P.viec === 'di') P.viec = 'dung';
    datDi(ui.choi, ui.svg, null);
    if (gan === 'hop' && P.viec === 'dung') dang('idle');   // ẩn giữa lúc đang đi: hiện lại thì đứng yên, không trượt
    clearTimeout(tmKiem); tmKiem = 0;
    clearTimeout(tm); tm = 0;
    clearTimeout(tmAct); tmAct = 0;
    clearTimeout(tmPet); tmPet = 0;
    clearTimeout(tmNgu); tmNgu = 0;
    clearTimeout(tmNguBuoc); tmNguBuoc = 0;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (keo) { clearTimeout(keo.lau); keo = null; }
    dongMenu();
    datAct(ui.choi, '');
    if (ui.choi) ui.choi.classList.remove('is-pet');
    if (ui.root) { ui.root.classList.remove('is-dragging'); ui.root.hidden = true; }
  }

  /** Đưa con vật về đúng cài đặt và hoàn cảnh: hiện, ẩn, đổi con, đổi cỡ, đổi mức chuyển động. */
  function capNhat() {
    if (!daGan) return;
    let st = null;
    try { st = TA.store.get(); } catch { /* chưa nạp */ }
    if (!st) return;
    if (daThoat) { an(); return; }
    const c = cai();
    ganQuanSat(c.bat);
    henNuaDem(c);
    if (!LV.dangHien(c) || khoaThi()) { an(); return; }
    dung_();
    const lanNap = ++ui.nap;
    const dungCon = ui.ma === c.con && ui.svg && ui.svg.isConnected;
    if (!dungCon) {
      napCon(c.con).then((svg) => {
        if (lanNap !== ui.nap) return;
        if (!svg) { an(); return; }
        ui.nap = 0;
        if (!LV.dangHien(cai()) || khoaThi()) return;   // trong lúc chờ nạp, cài đặt hoặc hoàn cảnh đã đổi
        ui.ma = c.con;
        ui.choi.innerHTML = svg;
        ui.svg = ui.choi.querySelector('svg');
        gan = '';
        datAct(ui.choi, '');
        // Khung .linh-vat__choi dùng lại cho con mới: gỡ dáng đi của loài cũ
        datDi(ui.choi, ui.svg, null);
        P.tuan = null;
        if (P.viec === 'di') P.viec = 'dung';   // đổi con giữa lúc đang đi: con mới đứng lại, không trượt ở dáng đứng
        hienRa(c);
      });
    } else if (!ui.on) { ui.nap = 0; hienRa(c); }
    else { ui.nap = 0; doiCo(); doiMuc(); henKiem(); }
  }

  /** "Ẩn tới ngày mai" hết hiệu lực lúc 00:00 dù Nhịp mở xuyên đêm và không có sự kiện nào: hẹn đúng nửa đêm để hiện lại. */
  function henNuaDem(c) {
    clearTimeout(tmDem);
    tmDem = 0;
    if (!c.bat || !LV.dangAn(c)) return;
    const n = new Date();
    const ms = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 1).getTime() - n.getTime();
    tmDem = setTimeout(() => { tmDem = 0; capNhat(); }, Math.max(1000, Math.min(ms, 2147483000)));
  }

  function doiCo() {
    const c = coThuc();
    if (c === ui.co) return;
    ui.co = c;
    ui.root.style.setProperty('--lv-c', `${c}px`);
    if (!P.the) P.y = sanY();
    ve();
  }
  function doiMuc() {
    const m = muc();
    if (m === ui.muc) { tiepTuc(); return; }
    ui.muc = m;
    ui.root.dataset.m = m;
    if (!che().diLai) {
      P.tuan = null;
      if (P.viec === 'di') { datAct(ui.choi, ''); dang('idle'); dung(0); }
      clearTimeout(tm); tm = 0;
    }
    if (che().hep && !P.the && P.viec === 'dung') { P.y = sanY(); ve(); }
    tiepTuc();
  }

  /** Hiện con vật (lần đầu, hoặc sau khi nấp / đổi con). */
  function hienRa(c) {
    const luc = !ui.on;
    ui.co = 0;
    doiCo();
    ui.muc = '';
    ui.root.dataset.m = muc();
    ui.muc = muc();
    ui.on = true;
    ui.root.hidden = false;
    if (luc) {
      ui.root.classList.add('is-fading');
      requestAnimationFrame(() => requestAnimationFrame(() => ui.root.classList.remove('is-fading')));
    }
    if (!ui.vaoRoi) {
      ui.vaoRoi = true;
      datBanDau();
    } else {
      dang(P.ngu ? 'sleep' : 'idle');
      theoDoi();
      ve();
      if (P.viec !== 'dung') batLoop(); else hen(P.ngoi ? 1500 : 900);
    }
    if (luc && P.ngoi) nguGat();
    ui.root.style.setProperty('--lv-c', `${ui.co}px`);
    ve();
    dang(P.ngu ? 'sleep' : (gan || 'idle'));
  }

  function datBanDau() {
    const vt = docViTri();
    const w = rongKhung();
    const c = ui.co;
    P.huong = 1;
    if (vt) {
      P.x = vt.x * w; P.y = vt.y * caoKhung(); P.ngoi = vt.ngoi;
      snapXuong();
      dang(P.ngoi ? 'idle' : 'idle');
      if (P.ngoi) nguGat(); else hen(1200);
    } else if (che().hep || !che().roi) {
      P.x = Math.max(c * 0.8, Math.min(w - c * 0.8, w * 0.2));
      P.y = sanY(); P.the = null;
      ve();
      dang('idle');
      hen(1200);
    } else {
      // Lần đầu ở cửa sổ rộng: thả từ trên xuống, đáp lên thẻ hoặc mép dưới
      P.x = w * 0.5; P.y = Math.max(dauTrang(), 0) + 20; P.viec = 'bay'; P.vx = 0; P.vy = 0; P.the = null; P.meps = null;
      dang('hop');
      ve();
      batLoop();
    }
  }

  // Nấp ngay khi bắt đầu ghi âm chép chính tả: nút ghi đổi aria-pressed, trang vẽ lại
  function ganQuanSat(bat) {
    if (!bat) { if (quanSat) { quanSat.disconnect(); quanSat = null; } return; }
    if (quanSat || typeof MutationObserver !== 'function') return;
    const main = document.getElementById('app-main');
    if (!main) return;
    let t = 0;
    quanSat = new MutationObserver(() => { clearTimeout(t); t = setTimeout(capNhat, 200); });
    quanSat.observe(main, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed'] });
  }

  // ---------- Sự kiện chung (một lần cho cả ứng dụng) ----------
  function gan_() {
    if (daGan) return;
    daGan = true;
    const sau = () => { if (ui.on) { theoDoi(); henKiem(); } };
    window.addEventListener('scroll', sau, { capture: true, passive: true });
    window.addEventListener('resize', () => { dongMenu(); capNhat(); sau(); });
    document.addEventListener('focusout', () => setTimeout(tiepTuc, 0));
    document.addEventListener('focusin', () => { if (ui.on && dangGo() && P.viec === 'dung') { clearTimeout(tm); tm = 0; } });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { if (raf) { cancelAnimationFrame(raf); raf = 0; } clearTimeout(tm); tm = 0; return; }
      if (ui.on) { if (P.viec !== 'dung') batLoop(); else tiepTuc(); theoDoi(); }
      capNhat();
    });
    window.addEventListener('beforeprint', () => { dongMenu(); });
    try {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      if (mq.addEventListener) mq.addEventListener('change', capNhat);
    } catch { /* bỏ qua */ }
    if (typeof ResizeObserver === 'function') {
      const main = document.getElementById('app-main');
      if (main) { doKich = new ResizeObserver(() => { if (ui.on) theoDoi(); }); doKich.observe(main); }
    }
    TA.bus.on('route:change', () => {
      dongMenu();
      capNhat();
      theoDoi();
      setTimeout(theoDoi, 80);
      setTimeout(theoDoi, 420);
    });
    TA.bus.on('store:change', capNhat);
    TA.bus.on('server:exit', (d) => { if (d && d.phase === 'bye') { daThoat = true; an(); } });
  }

  // Router phát route:change ngay sau khi vẽ trang đầu: lúc đó kho đã nạp. Gắn sớm để không lỡ.
  gan_();
  if (TA.router && TA.router.current) capNhat();

  // ---------- Mục Linh vật trong Cài đặt ----------
  const CO_NHAN = [[84, 'Nhỏ'], [116, 'Vừa'], [150, 'Lớn']];

  function settingsSection(state) {
    const c = LV.sach(state && state.settings && state.settings.linhVat);
    const dangAn = LV.dangAn(c);
    return html`<section class="settings-section" id="linh-vat">
      <div><h2>Linh vật</h2>
        <p class="muted">Một con vật nhỏ đi dạo và nhảy trong khung Nhịp cho đỡ buồn. Kéo thả nó sang chỗ khác để tập trung học; bấm chuột phải vào nó để xem lệnh. Con vật chỉ để vui, không tính điểm và không thúc giục việc học. Nó tự nấp khi vào Thi thật, phòng Nói &amp; Viết, lúc ghi âm chép chính tả và khi in.</p></div>
      <div class="stack">
        <label class="check"><input type="checkbox" data-lv-bat${attr('checked', c.bat)}> Cho linh vật đi dạo trong Nhịp</label>
        <p class="field__hint" data-lv-an${attr('hidden', !(c.bat && dangAn))}>Đang ẩn tới hết hôm nay (hiện lại ngày ${dangAn ? TA.util.fmtDate(c.anToi) : ''}). <button type="button" class="link-btn" data-lv-hien>Hiện lại ngay</button></p>
        <div class="field"><span class="field__label" id="lv-co-label">Cỡ con vật</span>
          <div class="segmented" role="group" aria-labelledby="lv-co-label">${CO_NHAN.map(([v, l]) => html`<button type="button" data-lv-co="${v}" aria-pressed="${c.co === v}">${l}</button>`)}</div>
          <span class="field__hint">Cửa sổ hẹp hơn 720 px luôn dùng cỡ Nhỏ và con vật ngồi yên ở mép dưới.</span></div>
        <label class="check"><input type="checkbox" data-lv-keu${attr('checked', c.keu)}> Kêu khi chạm vào</label>
        <div class="field"><span class="field__label" id="lv-act-label">Lệnh nhanh</span>
          <div class="lv-hanhdong" role="group" aria-labelledby="lv-act-label">
            <button type="button" class="btn btn--sm" data-lv-act="ngoi">${P.ngoi ? 'Đi dạo tiếp' : 'Ngồi yên ở đây'}</button>
            <button type="button" class="btn btn--sm" data-lv-act="ngu">Ngủ đi</button>
            <button type="button" class="btn btn--sm" data-lv-act="an">Ẩn tới ngày mai</button>
          </div>
          <span class="field__label" id="lv-thu-label">Thử 5 hành động</span>
          <div class="lv-hanhdong" role="group" aria-labelledby="lv-thu-label">
            ${LV.HANH_DONG.map((a) => html`<button type="button" class="btn btn--sm" data-lv-thu-act="${a.id}" title="${a.moTa}">${a.ten}</button>`)}
          </div>
          <span class="field__hint">Giống menu chuột phải vào con vật. Chuyển động Nhẹ hoặc Tắt (Giao diện) thì con vật ngồi yên, không tự đi.</span></div>
        <div class="field"><span class="field__label" id="lv-chon-label">Chọn bạn đồng hành</span>
          <div class="lv-gal" data-lv-gal role="group" aria-labelledby="lv-chon-label">${LV.CON.map((x) => html`<article class="lv-con" data-lv-con="${x.ma}" aria-current="${c.con === x.ma}">
            <div class="lv-con__hinh" data-lv-hinh><div class="lv-cho">Đang tải hình…</div></div>
            <div class="lv-con__than"><div><h3 class="lv-con__ten">${x.ten}</h3><p class="lv-con__ta">${x.ta}</p></div>
              <div class="lv-con__acts" role="group" aria-label="Xem trước ${x.ten}">${LV.HANH_DONG.map((a) => html`<button type="button" class="lv-con__act" data-lv-card-act="${a.id}" title="${a.ten}: ${a.moTa}">${ACT_NGAN[a.id] || a.ten}</button>`)}</div>
              <button type="button" class="btn btn--sm" data-lv-chon="${x.ma}" aria-pressed="${c.con === x.ma}">${c.con === x.ma ? 'Đang chọn' : 'Chọn'}</button></div>
          </article>`)}</div></div>
      </div>
    </section>`;
  }

  function mountSettings(root, ctx) {
    const sec = root.querySelector('#linh-vat');
    if (!sec) return;
    const cardTimers = Object.create(null);
    const cardDi = Object.create(null);
    const cardHet = Object.create(null);
    /** Dừng mọi thẻ đang diễn cảnh đi và trả về dáng đứng (vẽ lại thẻ, đổi mức chuyển động, rời trang). */
    function dungDiThe() {
      for (const ma of Object.keys(cardDi)) {
        (cardTimers[ma] || []).forEach(clearTimeout);
        cardTimers[ma] = [];
        cardDi[ma].cancel();
        delete cardDi[ma];
        if (cardHet[ma]) cardHet[ma]();
      }
    }
    const veLai = () => {
      dungDiThe();
      const c = cai();
      const dangAn = LV.dangAn(c);
      sec.querySelector('[data-lv-bat]').checked = c.bat;
      sec.querySelector('[data-lv-keu]').checked = c.keu;
      const ghiAn = sec.querySelector('[data-lv-an]');
      ghiAn.hidden = !(c.bat && dangAn);
      if (dangAn) ghiAn.firstChild.textContent = `Đang ẩn tới hết hôm nay (hiện lại ngày ${TA.util.fmtDate(c.anToi)}). `;
      sec.querySelectorAll('[data-lv-co]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.lvCo) === c.co)));
      sec.querySelectorAll('[data-lv-con]').forEach((a) => {
        const on = a.dataset.lvCon === c.con;
        a.setAttribute('aria-current', String(on));
        const b = a.querySelector('[data-lv-chon]');
        b.setAttribute('aria-pressed', String(on));
        b.textContent = on ? 'Đang chọn' : 'Chọn';
      });
      const hoat = c.bat && !dangAn;
      const ngoi = sec.querySelector('[data-lv-act="ngoi"]');
      ngoi.textContent = P.ngoi ? 'Đi dạo tiếp' : 'Ngồi yên ở đây';
      sec.querySelectorAll('[data-lv-act]').forEach((b) => { b.disabled = !hoat && b.dataset.lvAct !== 'an' ? true : (b.dataset.lvAct === 'an' && !c.bat); });
      sec.querySelectorAll('[data-lv-thu-act]').forEach((b) => { b.disabled = !hoat; });
    };
    /** Thẻ xem trước: con vật đi qua lại trong cảnh của nó (chỉ nhóm .con dời, cảnh đứng yên). → ms, 0 khi không dời. */
    function quaLai(ma, s, d) {
      const con = s.querySelector('.con');
      if (muc() !== 'full' || !con || typeof con.animate !== 'function') return 0;
      const k = LV.khungTuan(d, 46);
      const ms = k.giay * 1000;
      cardDi[ma] = con.animate(k.khung.map((f) => ({
        offset: f.offset,
        transform: `translateX(${(200 + f.x).toFixed(1)}px) scaleX(${f.huong}) translateX(-200px)`,
      })), { duration: ms });
      return ms;
    }
    const chayThe = (card, act) => {
      const ma = card && card.dataset.lvCon;
      const choi = card && card.querySelector('.linh-vat__choi');
      const s = choi && choi.querySelector('svg');
      if (!ma || !s) return;
      (cardTimers[ma] || []).forEach(clearTimeout);
      cardTimers[ma] = [];
      if (cardDi[ma]) { cardDi[ma].cancel(); delete cardDi[ma]; }
      const d = act === 'dao' ? LV.dangDi(ma) : null;
      datDi(choi, s, d);
      const setPressed = (activeId) => {
        card.querySelectorAll('[data-lv-card-act]').forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.lvCardAct === activeId)));
      };
      setPressed(act);
      const dangMap = { dao: 'hop', 'bieu-dien': 'ring', mung: 'cheer', dua: 'idle', ngu: 'sleep' };
      dat(s, dangMap[act] || 'cheer');
      datAct(choi, act);
      amThanh.phatHanhDong(ma, act);
      const het = cardHet[ma] = () => { delete cardDi[ma]; if (s.isConnected) { datAct(choi, ''); datDi(choi, s, null); dat(s, 'idle'); setPressed(''); } };
      if (act === 'ngu') {
        cardTimers[ma].push(setTimeout(() => { if (s.isConnected) dat(s, 'snooze'); }, 2200));
        cardTimers[ma].push(setTimeout(het, 5200));
      } else {
        cardTimers[ma].push(setTimeout(het, (d && quaLai(ma, s, d)) || (act === 'bieu-dien' ? 3200 : 2200)));
      }
    };
    veLai();
    ctx.on('change', '[data-lv-bat]', (e, el) => { luuCai(el.checked ? { bat: true, anToi: '' } : { bat: false }); veLai(); });
    ctx.on('change', '[data-lv-keu]', (e, el) => { luuCai({ keu: el.checked }); });
    ctx.on('click', '[data-lv-co]', (e, b) => { luuCai({ co: Number(b.dataset.lvCo) }); veLai(); });
    ctx.on('click', '[data-lv-hien]', () => { luuCai({ anToi: '' }); veLai(); });
    ctx.on('click', '[data-lv-chon]', (e, b) => { luuCai({ con: b.dataset.lvChon, bat: true, anToi: '' }); veLai(); keu(b.dataset.lvChon); });
    ctx.on('click', '[data-lv-act]', (e, b) => { hanhDong(b.dataset.lvAct); setTimeout(veLai, 0); });
    ctx.on('click', '[data-lv-thu-act]', (e, b) => { chayHanhDong(b.dataset.lvThuAct, { keu: true }); setTimeout(veLai, 0); });
    ctx.on('click', '[data-lv-card-act]', (e, b) => { chayThe(b.closest('[data-lv-con]'), b.dataset.lvCardAct); });
    ctx.on('click', '[data-lv-hinh] svg', (e, s) => { chayThe(s.closest('[data-lv-con]'), 'mung'); });

    let napXong = false;
    const napTatCa = () => {
      if (napXong) return;
      napXong = true;
      LV.CON.forEach((x) => {
        napCon(x.ma).then((svg) => {
          const o = sec.querySelector(`[data-lv-con="${x.ma}"] [data-lv-hinh]`);
          if (!o || !o.isConnected) return;
          o.innerHTML = svg ? `<div class="linh-vat__choi">${svg}</div>` : '<div class="lv-cho">Không nạp được hình</div>';
        });
      });
    };
    const gal = sec.querySelector('[data-lv-gal]');
    let io = null;
    if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { napTatCa(); } }), { rootMargin: '240px' });
      io.observe(sec);
      // Ngoài màn hình thì hình đứng im (đỡ tốn máy)
      const dung_io = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle('lv-ngung', !e.isIntersecting)), { rootMargin: '60px' });
      gal.querySelectorAll('.lv-con').forEach((a) => dung_io.observe(a));
      ctx.cleanup(() => { dung_io.disconnect(); });
    } else napTatCa();
    let mq = null;
    try { mq = window.matchMedia('(prefers-reduced-motion: reduce)'); } catch { /* bỏ qua */ }
    if (mq && mq.addEventListener) mq.addEventListener('change', dungDiThe);
    const off = TA.bus.on('store:change', () => { if (sec.isConnected) veLai(); });
    const off2 = TA.bus.on('linh-vat:doi', () => { if (sec.isConnected) setTimeout(veLai, 0); });
    ctx.cleanup(() => {
      Object.values(cardTimers).forEach((list) => list.forEach(clearTimeout));
      dungDiThe();
      if (mq && mq.removeEventListener) mq.removeEventListener('change', dungDiThe);
      sec.querySelectorAll('[data-lv-card-act][aria-pressed="true"]').forEach((btn) => btn.setAttribute('aria-pressed', 'false'));
      if (io) io.disconnect();
      if (typeof off === 'function') off();
      if (typeof off2 === 'function') off2();
    });
  }

  TA.registry.command({
    id: 'linh-vat-an', label: 'Ẩn linh vật tới ngày mai', icon: 'eye', group: 'Giao diện', keywords: 'linh vat an che chu tam an ngay mai',
    hidden: () => !cai().bat,
    run: () => hanhDong('an'),
  });
  TA.registry.command({
    id: 'linh-vat-bat-tat', label: 'Bật hoặc tắt linh vật', icon: 'spark', group: 'Giao diện', keywords: 'linh vat bat tat hien',
    run: () => (cai().bat ? hanhDong('tat') : (luuCai({ bat: true, anToi: '' }), TA.bus.emit('linh-vat:doi', { id: 'bat' }))),
  });

  TA.linhVatUI = {
    settingsSection, mountSettings, hanhDong, chayHanhDong, napCon, capNhat,
    debug: () => ({ x: P.x, y: P.y, viec: P.viec, ngoi: P.ngoi, ngu: P.ngu, dangDay: P.the ? 'the' : 'san', hien: ui.on, co: ui.co, ma: ui.ma, raf: !!raf, tm: !!tm, s: gan, act: ui.choi ? ui.choi.dataset.act || '' : '', di: ui.choi ? ui.choi.dataset.di || '' : '', huong: P.huong, tuan: P.tuan ? { ...P.tuan, the: undefined } : null }),
  };
})(window.TA);
