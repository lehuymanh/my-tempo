/**
 * Linh vật đi dạo (docs/ADR-008-linh-vat.md): dữ liệu chung từ danh-sach.json, cài đặt chuẩn hoá,
 * 5 hành động và hình học thuần (chọn mép, chỗ đậu, bước vật lý). Không đụng DOM hay dữ liệu học.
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

  // Danh sách con và nhạc đến từ assets/linh-vat/danh-sach.json (bản sinh: assets/linh-vat/danh-sach.js, nạp trước tệp này).
  // Không chép tay mã con ở đâu khác: thêm con bằng `node tools/linh-vat.mjs tao`. Hình ở assets/linh-vat/hinh/<ma>.js.
  // Thiếu danh-sach.js (nạp lẻ trong test, công cụ) thì danh sách rỗng chứ không lỗi: ứng dụng luôn nạp tệp đó trước (index.html).
  const DS = TA.dsLinhVat && Array.isArray(TA.dsLinhVat.con) && Array.isArray(TA.dsLinhVat.nhac) ? TA.dsLinhVat : { con: [], nhac: [], tieng_phu: ['nhac', 'dap'] };
  const CON = Object.freeze(DS.con.map((c) => Object.freeze({ ...c })));
  const DOI_MA = Object.freeze({ ...(DS.doi_ma && typeof DS.doi_ma === 'object' ? DS.doi_ma : {}) });
  const giaiMa = (ma) => (typeof ma === 'string' && DOI_MA[ma] ? DOI_MA[ma] : ma);
  // Nhạc (assets/linh-vat/nhac/<ma>.mp3): giay = độ dài một vòng lặp liền; nhun = số phách mỗi nhịp nhún của con vật
  const NHAC = Object.freeze(DS.nhac.map((n) => Object.freeze({ ...n })));

  /** Tiếng phụ ngoài tiếng kêu từng con: keu-nhac (bị nhấc lên), keu-dap (rơi mạnh). */
  const TIENG_PHU = Object.freeze((DS.tieng_phu || ['nhac', 'dap']).slice());

  /** Dáng của hình (data-s trên <svg class="thu">): đứng, reo, ngủ, báo lại, ăn mừng; ba dáng đi dạo: nhảy, bị nhấc, đáp. */
  const DANG = Object.freeze(['idle', 'ring', 'sleep', 'snooze', 'cheer', 'hop', 'held', 'land']);

  /** 5 hành động dùng chung cho mọi linh vật (vẽ tay và con tạo bằng tools/linh-vat.mjs). */
  const HANH_DONG = Object.freeze([
    Object.freeze({ id: 'dao', ten: 'Đi dạo & nhảy', moTa: 'Đi bước ngắn hoặc nhảy sang thẻ khác.' }),
    Object.freeze({ id: 'bieu-dien', ten: 'Biểu diễn', moTa: 'Dáng biểu diễn cùng đạo cụ và nhịp nhún.' }),
    Object.freeze({ id: 'mung', ten: 'Ăn mừng', moTa: 'Bật nhảy vui với tia lấp lánh.' }),
    Object.freeze({ id: 'dua', ten: 'Đùa nghịch', moTa: 'Nhún đôi, ngó nghiêng rồi xoay tinh nghịch.' }),
    Object.freeze({ id: 'ngu', ten: 'Ngủ trưa', moTa: 'Ngủ gật rồi cuộn tròn thở nhẹ.' }),
  ]);

  const NAM_MIN = 1970; // khớp js/core/store.js: Date.UTC đổi năm 0..99 thành 1900..1999
  const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
  const conOf = (ma) => CON.find((c) => c.ma === ma) || null;
  const nhacOf = (ma) => NHAC.find((n) => n.ma === ma) || null;
  const hanhDongOf = (id) => HANH_DONG.find((a) => a.id === id) || null;
  const tiengTep = (ten) => { const c = conOf(ten); return c && c.keu ? c.keu : `keu-${ten}.mp3`; };

  function macDinh() {
    return { bat: true, con: CON.length ? CON[0].ma : 'ket', co: CO.vua, keu: true, anToi: '' };
  }

  /**
   * Cài đặt hợp lệ: bat/keu là true/false (khác kiểu thì về mặc định), con phải là một mã có thật, co một trong ba cỡ,
   * anToi là ngày YYYY-MM-DD thật hoặc ''. Trường lạ bị bỏ. store.js (tầng core) có bản chuẩn hoá cùng luật; test giữ hai bản khớp.
   */
  function sach(raw) {
    const d = macDinh();
    const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const co = Number(r.co);
    const ma = giaiMa(r.con);
    return {
      bat: typeof r.bat === 'boolean' ? r.bat : d.bat,
      con: typeof ma === 'string' && conOf(ma) ? ma : d.con,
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

  /** Chọn 1 trong 5 hành động theo r ∈ [0,1): dao 42% · bieu-dien 18% · mung 14% · dua 16% · ngu 10%. */
  function chonHanhDong(r, coMepKhac) {
    if (r < 0.42) return 'dao';
    if (r < 0.6) return 'bieu-dien';
    if (r < 0.74) return 'mung';
    if (r < 0.9) return 'dua';
    return 'ngu';
  }

  function chonViec(r, coMepKhac) {
    if (r < 0.44) return 'di';
    if (r < 0.78 && coMepKhac) return 'nhay';
    if (r < 0.9) return 'nghi';
    if (r < 0.96) return 'mung';
    return 'ngu';
  }

  // ---------- Dáng đi theo loài ----------

  /**
   * Dáng đi của từng loài (hình cử động ở assets/linh-vat/hinh/<mã>.css, phần [data-di]; nhịp truyền qua biến --di).
   * loai: từ trong tên loài; chuKy: giây một chu kỳ (hai bước, hoặc một cú nhảy); v: px/giây trung bình ở cỡ 116;
   * nhay: khoảng pha đang bay (chỉ dời ngang lúc đó), null là đi bộ; gon: độ khựng mỗi lần đổi chân, 0..1;
   * tam: nửa khoảng đi tuần (bội của cỡ); luot: số lượt qua lại; nghi: ms đứng nghỉ trước khi quay đầu.
   */
  const DANG_DI = Object.freeze([
    { id: 'lac-lu', ten: 'Lắc lư hai chân, người đứng thẳng', loai: ['cánh cụt'], chuKy: 0.84, v: 30, nhay: null, gon: 0.7, tam: [0.6, 1.1], luot: [2, 4], nghi: [500, 1300] },
    { id: 'lach-bach', ten: 'Lạch bạch, lắc mình, gật đầu', loai: ['vịt', 'ngỗng'], chuKy: 0.62, v: 46, nhay: null, gon: 0.55, tam: [0.7, 1.4], luot: [2, 4], nghi: [350, 1000] },
    { id: 'ron-ren', ten: 'Rón rén, từng chân một, mình thấp', loai: ['mèo'], chuKy: 0.96, v: 58, nhay: null, gon: 0.15, tam: [0.9, 1.7], luot: [2, 3], nghi: [700, 1900] },
    { id: 'lon-ton', ten: 'Lon ton, hai chân chéo cùng nhịp', loai: ['chó'], chuKy: 0.44, v: 112, nhay: null, gon: 0.25, tam: [1.1, 2.2], luot: [3, 5], nghi: [200, 600] },
    { id: 'nhay-coc', ten: 'Nhảy từng nhịp ngắn, tai hất ra sau', loai: ['thỏ'], chuKy: 0.78, v: 84, nhay: [0.47, 0.92], gon: 0, tam: [0.9, 1.8], luot: [2, 4], nghi: [500, 1400] },
    { id: 'phong', ten: 'Ngồi thu mình rồi phóng một cú dài', loai: ['ếch', 'nhái', 'cóc'], chuKy: 1.16, v: 88, nhay: [0.6, 0.95], gon: 0, tam: [1, 2], luot: [2, 3], nghi: [900, 2200] },
    { id: 'thong-tha', ten: 'Thong thả, giữ quả quýt trên đầu', loai: ['capybara'], chuKy: 1.3, v: 24, nhay: null, gon: 0.5, tam: [0.5, 0.9], luot: [2, 2], nghi: [1200, 2800] },
    { id: 'nang-ne', ten: 'Nặng nề, dồn cả thân sang từng bên', loai: ['gấu'], chuKy: 1.04, v: 40, nhay: null, gon: 0.65, tam: [0.6, 1.2], luot: [2, 3], nghi: [700, 1700] },
    // Loài lạ và con do tools/linh-vat.mjs tạo: dáng hop chung 0,52 giây, bay từ 22 % đến 80 % chu kỳ
    { id: 'nhay-nhot', ten: 'Nhảy nhót', loai: [], chuKy: 0.52, v: 120, nhay: [0.22, 0.8], gon: 0, tam: [0.8, 1.6], luot: [2, 4], nghi: [400, 1200] },
  ].map((d) => Object.freeze(d)));
  const DI_CHUNG = DANG_DI[DANG_DI.length - 1];

  /** Dáng đi của một con (mã hoặc mục trong danh sách), theo loài; không nhận ra thì dáng nhảy chung. */
  function dangDi(con) {
    const c = typeof con === 'string' ? conOf(con) : con;
    if (!c || c.kieu === 'xuong' || typeof c.loai !== 'string') return DI_CHUNG;
    const loai = ` ${c.loai.normalize('NFC').toLowerCase()} `;
    return DANG_DI.find((d) => d.loai.some((t) => loai.includes(` ${t} `))) || DI_CHUNG;
  }

  /** Vận tốc ngang (px/giây, cỡ 116) tại pha p ∈ [0,1) của chu kỳ; trung bình cả chu kỳ bằng d.v nên chân không trượt dài. */
  function tocDi(d, p) {
    if (d.nhay) return p >= d.nhay[0] && p < d.nhay[1] ? d.v / (d.nhay[1] - d.nhay[0]) : 0;
    return d.v * (1 - d.gon * Math.cos(4 * Math.PI * p));
  }

  /** Quãng đã đi (px, cỡ 116) sau u chu kỳ: tích phân của tocDi, nên không phụ thuộc số khung hình mỗi giây. */
  function quangDi(d, u) {
    const mot = d.v * d.chuKy;
    if (!d.nhay) return mot * (u - (d.gon * Math.sin(4 * Math.PI * u)) / (4 * Math.PI));
    const [a, b] = d.nhay;
    return mot * (Math.floor(u) + Math.max(0, Math.min(1, (u - Math.floor(u) - a) / (b - a))));
  }

  /**
   * Chia quãng (px) thành số bước nguyên (cú nhảy, hoặc bước chân) để bước cuối đáp đúng đích, không vọt qua.
   * → { buoc, chuKy: số chu kỳ cần đi, he: hệ số nhân với quangDi }
   */
  function chiaBuoc(d, quang, c) {
    const moiChuKy = d.nhay ? 1 : 2;
    const don = (d.v * d.chuKy) / moiChuKy;
    const buoc = Math.max(1, Math.round(quang / (don * (c / CO.vua))));
    return { buoc, chuKy: buoc / moiChuKy, he: quang / (buoc * don) };
  }

  /** Lúc đứng vững (cả hai chân chạm đất, hoặc chưa bật nhảy): chỉ dừng hoặc quay đầu ở đây. */
  function chamDat(d, p) {
    if (d.nhay) return p < d.nhay[0] || p >= d.nhay[1];
    const q = (p * 2) % 1;
    return q < 0.14 || q > 0.86;
  }

  /**
   * Khoảng đi tuần quanh x trên mép m: nới dần sang hai bên tới khi hết tầm của loài, hết mép hoặc gặp chỗ `duocPhep(x)` từ chối.
   * → { trai, phai, luot } hoặc null khi không đủ chỗ để đi qua lại.
   */
  function chonTuan(m, x, c, d, rng = Math.random, duocPhep = null) {
    const le = Math.max(30, c * 0.3);
    const tam = (d.tam[0] + rng() * (d.tam[1] - d.tam[0])) * c;
    const noi = (dau) => {
      const han = dau < 0 ? Math.max(m.x1 + le, x - tam) : Math.min(m.x2 - le, x + tam);
      let toi = x;
      for (let con = (han - x) * dau; con > 1; con = (han - toi) * dau) {
        const ke = toi + dau * Math.min(con, c * 0.4);
        if (duocPhep && !duocPhep(ke)) break;
        toi = ke;
      }
      return toi;
    };
    let trai = noi(-1);
    let phai = noi(1);
    if (duocPhep && !duocPhep(x)) {   // chỗ đang đứng bị che: đầu này lùi vào bước đầu tiên đã kiểm là trống
      if (trai === x) trai = Math.min(phai, x + c * 0.4);
      if (phai === x) phai = Math.max(trai, x - c * 0.4);
    }
    if (phai - trai < c * 0.8) return null;
    return { trai, phai, luot: d.luot[0] + Math.floor(rng() * (d.luot[1] - d.luot[0] + 1)) };
  }

  /**
   * Đi qua lại trong thẻ xem trước: từ giữa sang phải, sang trái rồi về giữa. tam: nửa khoảng, đơn vị khung vẽ 400.
   * Khoảng hẹp nên con nhanh được hãm để mỗi chiều ít nhất 1,1 giây. → { giay, khung: [{ offset, x, huong }] }
   */
  function khungTuan(d, tam) {
    const ti = 400 / CO.vua;
    const ham = Math.min(1, (2 * tam) / (d.v * ti * 1.1));
    const vong = Math.max(1, Math.round(4.4 / ((4 * tam) / (d.v * ti * ham))));
    const dt = d.chuKy / 20;
    const ds = [{ t: 0, x: 0, huong: 1 }];
    let t = 0;
    let x = 0;
    for (let i = 0; i < vong * 3; i += 1) {
      const huong = i % 3 === 1 ? -1 : 1;
      const dich = [tam, -tam, 0][i % 3];
      if (ds[ds.length - 1].huong !== huong) ds.push({ t, x, huong });
      while (x !== dich && t < 60) {
        x += huong * tocDi(d, (t / d.chuKy) % 1) * ti * ham * dt;
        if ((dich - x) * huong <= 0) x = dich;
        t += dt;
        ds.push({ t, x, huong });
      }
    }
    return { giay: t, khung: ds.map((k) => ({ offset: k.t / t, x: k.x, huong: k.huong })) };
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
    CO, CO_LIST, CHAN, HEP, GRAVITY, CON, NHAC, TIENG_PHU, DANG, HANH_DONG, DANG_DI,
    conOf, nhacOf, hanhDongOf, tiengTep,
    macDinh, sach, anToiNgayMai, dangAn, dangHien, coThuc, cheDo,
    mepDuoi, chonCho, chonChoTrong, lechKhoiNut, diemTrongMep, diemDi,
    dangDi, tocDi, quangDi, chiaBuoc, chamDat, chonTuan, khungTuan,
    chonViec, chonHanhDong, nhay, buocBay, kepToaDo, sachViTri, menuMuc,
  };
})(window.TA);
