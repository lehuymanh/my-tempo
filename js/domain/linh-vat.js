/**
 * Linh vật đi dạo (docs/ADR-008-linh-vat.md): dữ liệu tám con, tám bản nhạc, chuẩn hoá cài đặt, quy tắc "Ẩn tới ngày mai" và
 * hình học thuần (chọn mép, chọn chỗ đậu, bước vật lý). Không đụng DOM, không đọc giờ máy: chạy được trong Node (test) và
 * trình duyệt. Phần vẽ, kéo thả, menu nằm ở js/features/linh-vat.js (TA.linhVatUI).
 *
 *   TA.linhVat.CON / NHAC / CO                     danh sách con, nhạc, ba cỡ (px)
 *   TA.linhVat.macDinh()                           { bat: true, con: 'ket', co: 116, keu: true, anToi: '' }
 *   TA.linhVat.sach(raw)                           đưa cài đặt về giá trị hợp lệ (giữ giá trị đúng)
 *   TA.linhVat.anToiNgayMai(today?)                ngày mai theo ngày của Nhịp (YYYY-MM-DD)
 *   TA.linhVat.dangAn(cai, today?)                 true khi còn trong thời gian "Ẩn tới ngày mai"
 *   TA.linhVat.mepDuoi(meps, x, y)                 mép gần nhất bên dưới (x, y)
 *   TA.linhVat.chonCho(meps, p, rng, duocPhep)     chỗ đậu mới để nhảy tới (null nếu không có)
 *   TA.linhVat.chonChoTrong(meps, p, duocPhep)     chỗ trống gần nhất (con vật đang đứng đè lên nút thì dời tới đó)
 *   TA.linhVat.lechKhoiNut(p, c, r)                đè lên hình chữ nhật nút r thì trả { x } sát bên trái nút (nút tra từ), không thì null
 *   TA.linhVat.nhay(tu, den, g?)                   vận tốc đầu để nhảy theo đường cong tới một mép khác
 *   TA.linhVat.buocBay(p, dt, o)                   một bước vật lý (rơi, nhảy) và có chạm mép chưa
 *
 * Mép (mep): { x1, x2, y, el?, san? } toạ độ khung nhìn (viewport); `san` là mép dưới cùng, `el` là thẻ thật của trang.
 * Linh vật không có điểm thưởng, huy hiệu hay lời trách: không có hàm nào ở đây đếm hay đo việc học.
 */
(function (TA) {
  'use strict';

  /** Ba cỡ (px, cạnh khung vẽ): Nhỏ · Vừa (mặc định) · Lớn. */
  const CO = Object.freeze({ nho: 84, vua: 116, lon: 150 });
  const CO_LIST = Object.freeze([CO.nho, CO.vua, CO.lon]);
  /** Bàn chân nằm ở 86 % chiều cao hình (hình vẽ cố định như vậy). */
  const CHAN = 0.86;
  /** Cửa sổ hẹp hơn mức này thì cỡ Nhỏ, ngồi yên ở mép dưới, không đi lại. */
  const HEP = 720;
  const GRAVITY = 1900;

  // Mã con, tên, loài, tả, nhạc báo thức (luồng Báo thức dùng lại danh sách này). Hình ở assets/linh-vat/hinh/<ma>.js.
  const CON = Object.freeze([
    { ma: 'ket', ten: 'Két', loai: 'vịt mòng két', nhac: 'lonton', ta: 'Vịt mòng két ngoài ao sen. Ồn ào nhất nhóm, kêu xong lại rúc đầu ngủ.' },
    { ma: 'mun', ten: 'Mun', loai: 'mèo mun', nhac: 'phodem', ta: 'Mèo mun bên cửa sổ đêm. Tới giờ là gõ chân lên kính đòi học.' },
    { ma: 'corgi', ten: 'Bơ', loai: 'chó corgi', nhac: 'dieuhanh', ta: 'Chó corgi lắc mông. Vui với mọi thứ, nhất là khi bạn mở bài.' },
    { ma: 'tho', ten: 'Bông', loai: 'thỏ', nhac: 'vuon', ta: 'Thỏ đánh trống con trong vườn cà rốt.' },
    { ma: 'canhcut', ten: 'Tuyết', loai: 'cánh cụt', nhac: 'chuongtuyet', ta: 'Cánh cụt quàng khăn, lắc chuông trên băng.' },
    { ma: 'capy', ten: 'Bưởi', loai: 'capybara', nhac: 'suoiquyt', ta: 'Capybara ngâm suối nóng, quả quýt trên đầu. Không gì làm nó vội.' },
    { ma: 'ech', ten: 'Cốm', loai: 'ếch', nhac: 'daomua', ta: 'Ếch gảy đàn trên lá sen sau mưa.' },
    { ma: 'gautruc', ten: 'Măng', loai: 'gấu trúc', nhac: 'rungtre', ta: 'Gấu trúc gõ chuông tre, ngủ cũng ôm tre.' },
  ].map(Object.freeze));

  // Nhạc (assets/linh-vat/nhac/<ma>.mp3): giay = độ dài một vòng lặp liền; nhun = số phách mỗi nhịp nhún của con vật
  const NHAC = Object.freeze([
    { ma: 'lonton', ten: 'Lon ton', ta: 'Huýt sáo, ghi-ta và vỗ tay. Nhạc của Két.', giay: 14.54546485260771, bpm: 132, nhun: 1 },
    { ma: 'phodem', ten: 'Phố đêm', ta: 'Kèn clarinet lững thững, búng tay. Nhạc của Mun.', giay: 15.238095238095237, bpm: 126, nhun: 1 },
    { ma: 'dieuhanh', ten: 'Diễu hành', ta: 'Sáo, kèn tuba và tiếng sủa. Nhạc của Bơ.', giay: 15.483877551020408, bpm: 124, nhun: 1 },
    { ma: 'vuon', ten: 'Vườn cà rốt', ta: 'Đàn gõ nhún nhảy, chút chít. Nhạc của Bông.', giay: 12.97297052154195, bpm: 148, nhun: 1 },
    { ma: 'chuongtuyet', ten: 'Chuông tuyết', ta: 'Nhạc ba bước, lấp lánh, có lục lạc. Nhạc của Tuyết.', giay: 17.77777777777778, bpm: 162, nhun: 1.5 },
    { ma: 'suoiquyt', ten: 'Suối quýt', ta: 'Đàn tranh Nhật và nhịp chậm. Dịu nhất, nhạc của Bưởi.', giay: 20.86956916099773, bpm: 92, nhun: 1 },
    { ma: 'daomua', ten: 'Đảo mưa', ta: 'Trống thép vùng đảo, ếch kêu chen. Nhạc của Cốm.', giay: 16.271179138321994, bpm: 118, nhun: 1 },
    { ma: 'rungtre', ten: 'Rừng tre', ta: 'Sáo quạt, đàn ngón cái, tiếng gỗ. Nhạc của Măng.', giay: 17.77777777777778, bpm: 108, nhun: 1 },
  ].map(Object.freeze));

  /** Tiếng phụ ngoài tiếng kêu từng con: keu-nhac (bị nhấc lên), keu-dap (rơi mạnh). */
  const TIENG_PHU = Object.freeze(['nhac', 'dap']);

  /** Dáng của hình (data-s trên <svg class="thu">): đứng, reo, ngủ, báo lại, ăn mừng; ba dáng đi dạo: nhảy, bị nhấc, đáp. */
  const DANG = Object.freeze(['idle', 'ring', 'sleep', 'snooze', 'cheer', 'hop', 'held', 'land']);

  /** Năm nhỏ nhất của "Ẩn tới ngày mai": cùng giá trị ở js/core/store.js (anToi). */
  const NAM_MIN = 1970;
  const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
  const conOf = (ma) => CON.find((c) => c.ma === ma) || null;
  const nhacOf = (ma) => NHAC.find((n) => n.ma === ma) || null;

  function macDinh() {
    return { bat: true, con: 'ket', co: CO.vua, keu: true, anToi: '' };
  }

  /**
   * Cài đặt hợp lệ: bat/keu là true/false (khác kiểu thì về mặc định), con phải là một mã có thật, co một trong ba cỡ,
   * anToi là ngày YYYY-MM-DD thật hoặc ''. Trường lạ bị bỏ. store.js (tầng core) có bản chuẩn hoá cùng luật; test giữ hai bản khớp.
   */
  function sach(raw) {
    const d = macDinh();
    const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const co = Number(r.co);
    return {
      bat: typeof r.bat === 'boolean' ? r.bat : d.bat,
      con: typeof r.con === 'string' && conOf(r.con) ? r.con : d.con,
      co: CO_LIST.includes(co) ? co : d.co,
      keu: typeof r.keu === 'boolean' ? r.keu : d.keu,
      anToi: isoThat(r.anToi) ? r.anToi : '',
    };
  }

  function isoThat(s) {
    if (typeof s !== 'string' || !ISO_RE.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    if (y < NAM_MIN) return false;   // cùng luật với store.js: Date.UTC đổi năm 0..99 thành 1900..1999 nên không dùng để kiểm
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }

  const homNay = () => TA.util.todayISO();

  /** "Ẩn tới ngày mai": ngày đầu tiên linh vật hiện lại = ngày mai theo ngày của Nhịp (TA.util.todayISO, không phải giờ UTC). */
  function anToiNgayMai(today = homNay()) {
    return TA.util.addDays(today, 1);
  }

  /** Còn đang ẩn không: hôm nay chưa tới ngày `anToi`. Qua nửa đêm (hôm nay >= anToi) thì tự hiện lại, không cần xoá trường. */
  function dangAn(cai, today = homNay()) {
    const a = cai && cai.anToi;
    return isoThat(a) && today < a;
  }

  /** Có hiện không, theo cài đặt (chưa kể phòng thi, ghi âm, in: phần đó ở TA.linhVatUI). */
  function dangHien(cai, today = homNay()) {
    const c = sach(cai);
    return c.bat && !dangAn(c, today);
  }

  /** Cỡ thực dùng: cửa sổ hẹp luôn Nhỏ. */
  function coThuc(co, rong) {
    return rong < HEP ? CO.nho : (CO_LIST.includes(Number(co)) ? Number(co) : CO.vua);
  }

  /**
   * Cách hoạt động theo mức chuyển động (TA.motion.level()) và độ rộng cửa sổ:
   *   diLai: được tự đi dạo, nhảy (chỉ 'full' và cửa sổ đủ rộng); roi: thả ra thì rơi theo vật lý (cùng điều kiện 'full');
   *   thoDung: hình thở, chớp mắt ('full' và 'subtle'); 'off' đứng yên hẳn.
   */
  function cheDo(muc, rong) {
    const full = muc === 'full';
    return { diLai: full && rong >= HEP, roi: full, thoDung: muc !== 'off', hep: rong < HEP };
  }

  // ---------- Mép và chỗ đậu ----------

  /**
   * Mép gần nhất bên dưới (x, y): mép có x1 <= x <= x2 và y của mép >= y - 2, chọn y nhỏ nhất. Không mép nào hợp thì lấy mép
   * dưới cùng (san, hoặc mép có y lớn nhất). Không có mép nào: null.
   */
  function mepDuoi(meps, x, y) {
    if (!Array.isArray(meps) || !meps.length) return null;
    let best = null;
    for (const m of meps) {
      if (x >= m.x1 && x <= m.x2 && m.y >= y - 2 && (!best || m.y < best.y)) best = m;
    }
    return best || meps.reduce((a, m) => (m.y > a.y ? m : a), meps[0]);
  }

  /**
   * Chỗ đậu mới để nhảy tới: một mép khác (cao hơn hoặc thấp hơn 8 px trở lên so với p.y) và một x trong mép, chừa lề 34 px.
   * rng() ∈ [0,1) (truyền vào để test); duocPhep(mep, x) → false để bỏ chỗ (vd. khung con vật đè lên nút bấm, ô nhập);
   * thử tối đa 6 lần. → { x, y, mep } hoặc null.
   */
  function chonCho(meps, p, rng = Math.random, duocPhep = null) {
    const ds = (meps || []).filter((m) => Math.abs(m.y - p.y) > 8);
    if (!ds.length) return null;
    for (let i = 0; i < 6; i += 1) {
      const m = ds[Math.floor(rng() * ds.length) % ds.length];
      const x = diemTrongMep(m, rng());
      if (!duocPhep || duocPhep(m, x)) return { x, y: m.y, mep: m };
    }
    return null;
  }

  /**
   * Chỗ trống gần nhất: lấy mẫu mỗi 44 px dọc từng mép (chừa lề như diemTrongMep), bỏ chỗ `duocPhep` từ chối, chọn chỗ gần p.x nhất;
   * mép khác tầng phải trả thêm 90 để ưu tiên đi bộ trên mép đang đứng. → { x, y, mep } hoặc null.
   */
  function chonChoTrong(meps, p, duocPhep) {
    let best = null;
    for (const m of meps || []) {
      const lo = diemTrongMep(m, 0);
      const hi = diemTrongMep(m, 1);
      const n = Math.max(1, Math.ceil((hi - lo) / 44));
      for (let i = 0; i <= n; i += 1) {
        const x = lo + ((hi - lo) * i) / n;
        const cost = Math.abs(x - p.x) + (Math.abs(m.y - p.y) < 3 ? 0 : 90);
        if (best && cost >= best.cost) continue;
        if (duocPhep && !duocPhep(m, x)) continue;
        best = { x, y: m.y, mep: m, cost };
      }
    }
    return best ? { x: best.x, y: best.y, mep: best.mep } : null;
  }

  /**
   * Con vật đứng tại chân p {x, y} cỡ c có đè lên hình chữ nhật nút r {x1, y1, x2, y2} không (vùng bắt chuột: 48 % bề ngang,
   * từ 56 % chiều cao phía trên chân tới 2 % phía dưới, đệm 4 px)? Có thì trả { x } mới ở sát bên trái nút; không thì null.
   */
  function lechKhoiNut(p, c, r) {
    const pad = 4;
    const bx1 = p.x - c * 0.24;
    const bx2 = p.x + c * 0.24;
    const by1 = p.y - c * 0.56;
    const by2 = p.y + c * 0.02;
    if (bx2 < r.x1 - pad || bx1 > r.x2 + pad || by2 < r.y1 - pad || by1 > r.y2 + pad) return null;
    return { x: r.x1 - pad - c * 0.24 - 2 };
  }

  /** x trong mép tại tỉ lệ t ∈ [0,1], chừa lề 34 px (mép hẹp thì lấy giữa). */
  function diemTrongMep(m, t) {
    const room = Math.max(4, m.x2 - m.x1 - 68);
    return m.x1 + 34 + Math.min(1, Math.max(0, t)) * room;
  }

  /** Bước đi dạo trên một mép: tới x dich (trong mép, chừa lề 30 px). */
  function diemDi(m, t) {
    const room = Math.max(10, m.x2 - m.x1 - 60);
    return m.x1 + 30 + Math.min(1, Math.max(0, t)) * room;
  }

  /**
   * Việc kế tiếp khi đang rảnh, theo r ∈ [0,1): đi bộ (44 %) · nhảy sang mép khác (34 %, chỉ khi có mép khác) · đứng nghỉ (12 %)
   * · ăn mừng (6 %) · ngủ gật (4 %).
   */
  function chonViec(r, coMepKhac) {
    if (r < 0.44) return 'di';
    if (r < 0.78 && coMepKhac) return 'nhay';
    if (r < 0.9) return 'nghi';
    if (r < 0.96) return 'mung';
    return 'ngu';
  }

  /** Vận tốc đầu để nhảy theo đường cong từ `tu` {x,y} tới `den` {x,y}: { vx, vy, t } (t giây trên không). */
  function nhay(tu, den, g = GRAVITY) {
    const dy = den.y - tu.y;
    const cao = Math.max(70, -dy + 56);
    const vy = -Math.sqrt(2 * g * cao);
    const t = (-vy + Math.sqrt(Math.max(0, vy * vy + 2 * g * dy))) / g;
    return { vx: (den.x - tu.x) / t, vy, t };
  }

  /**
   * Một bước vật lý khi bay. p {x, y, vx, vy}; o { meps, rong, c, g?, vyMax? }. Chạm tường thì bật lại (đổi hướng); rơi tới mép
   * (chỉ khi đang đi xuống) thì dừng. → { x, y, vx, vy, ha: bool, manh: bool, mep, lat: bool } (ha: đã đáp; manh: đáp mạnh; lat: vừa bật tường).
   */
  function buocBay(p, dt, o) {
    const g = o.g || GRAVITY;
    const vyMax = o.vyMax || 1400;
    let vx = p.vx;
    let vy = Math.min(vyMax, p.vy + g * dt);
    let x = p.x + vx * dt;
    const lo = o.c * 0.3;
    const hi = o.rong - o.c * 0.3;
    let lat = false;
    if (x < lo || x > hi) { x = Math.max(lo, Math.min(hi, x)); vx *= -0.45; lat = true; }
    const y1 = p.y + vy * dt;
    const mep = mepDuoi(o.meps, x, p.y);
    if (vy > 0 && mep && y1 >= mep.y) {
      return { x, y: mep.y, vx: 0, vy: 0, ha: true, manh: vy > 520, mep, lat };
    }
    return { x, y: y1, vx, vy, ha: false, manh: false, mep: null, lat };
  }

  /** Kẹp toạ độ chân khi kéo: không ra ngoài khung nhìn (c: cỡ, rong × cao: khung nhìn). */
  function kepToaDo(x, y, c, rong, cao) {
    return {
      x: Math.max(c * 0.3, Math.min(rong - c * 0.3, x)),
      y: Math.max(c * 0.7, Math.min(cao - 4, y)),
    };
  }

  /** Chỗ đã thả lưu theo tỉ lệ khung nhìn (đổi cỡ cửa sổ vẫn hợp lý): { x, y, ngoi } với x, y ∈ [0,1]; hỏng thì null. */
  function sachViTri(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const x = Number(raw.x);
    const y = Number(raw.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)), ngoi: raw.ngoi === true };
  }

  /** Mục của menu chuột phải theo trạng thái: các mục đều có tương ứng ở Cài đặt → Linh vật. */
  function menuMuc(ngoi) {
    return [
      { id: 'ngoi', nhan: ngoi ? 'Đi dạo tiếp' : 'Ngồi yên ở đây' },
      { id: 'ngu', nhan: 'Ngủ đi' },
      { id: 'doi', nhan: 'Đổi con khác' },
      { id: 'an', nhan: 'Ẩn tới ngày mai' },
      { id: 'tat', nhan: 'Tắt linh vật' },
    ];
  }

  TA.linhVat = {
    CO, CO_LIST, CHAN, HEP, GRAVITY, CON, NHAC, TIENG_PHU, DANG, conOf, nhacOf,
    macDinh, sach, anToiNgayMai, dangAn, dangHien, coThuc, cheDo,
    mepDuoi, chonCho, chonChoTrong, lechKhoiNut, diemTrongMep, diemDi, chonViec, nhay, buocBay, kepToaDo, sachViTri, menuMuc,
  };
})(window.TA);
