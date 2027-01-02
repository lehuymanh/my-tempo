/**
 * Tra nhanh Merriam-Webster: nút nổi, biểu tượng bôi đen, Alt+M; ẩn khi Thi thật và khi in.
 * KHÔNG đặt w.opener = null để Chromium dùng lại cùng cửa sổ 'nhip-mw' (tab dự phòng dùng rel="noopener noreferrer").
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;

  // ---------- Hằng ----------
  const DICT_WIN_NAME = 'nhip-dict';
  const WIN_NAME = DICT_WIN_NAME; // dùng chung 1 cửa sổ popup duy nhất cho MỌI từ điển (MW, Learner's, Cambridge, Oxford) và báo
  const POPUP = { width: 520, height: 720 };
  const SIDE_POPUP = { width: 480, minHeight: 560, maxHeight: 860 };
  const SITES = {
    mw: { name: 'Merriam-Webster', short: 'MW', base: 'https://www.merriam-webster.com/dictionary/' },
    learners: { name: 'Merriam-Webster Learner\'s', short: 'MW Learner\'s', base: 'https://www.britannica.com/dictionary/' },
  };
  const EXT_SITES = {
    ...SITES,
    cambridge: { name: 'Cambridge Anh–Việt', short: 'Cambridge A–V', base: 'https://dictionary.cambridge.org/dictionary/english-vietnamese/', sep: '-' },
    cambridgeEn: { name: 'Cambridge Anh–Anh', short: 'Cambridge A–A', base: 'https://dictionary.cambridge.org/dictionary/english/', sep: '-' },
    oxford: { name: 'Oxford Learner\'s', short: 'Oxford', base: 'https://www.oxfordlearnersdictionaries.com/definition/english/', sep: '-' },
    youglish: { name: 'YouGlish (video thật)', short: 'YouGlish', base: 'https://youglish.com/pronounce/', suffix: '/english' },
  };
  const SITE_KEYS = Object.keys(SITES);
  const EXT_KEYS = Object.keys(EXT_SITES);
  const DICT_SITE_KEYS = ['mw', 'learners', 'cambridge', 'cambridgeEn', 'oxford'];
  const DICT_SITE_KEY = 'nhip-toeic:dict-site';
  const NEWS_SITES = {
    gnews: { name: 'Google News', short: 'Google News', group: 'Tổng hợp', base: 'https://news.google.com/search?q=', suffix: '&hl=en-US&gl=US&ceid=US%3Aen' },
    voa: { name: 'VOA Learning English', short: 'VOA Learning', group: 'Học tập · PD', base: 'https://learningenglish.voanews.com/s?k=' },
    bbc: { name: 'BBC News', short: 'BBC News', group: 'Quốc tế', base: 'https://www.bbc.co.uk/search?q=' },
    bbcLearn: { name: 'BBC Learning English', short: 'BBC Learning', group: 'Học tập', base: 'https://www.bbc.co.uk/learningenglish/english/search?q=' },
    guardian: { name: 'The Guardian', short: 'The Guardian', group: 'Kinh doanh', base: 'https://www.theguardian.com/search?q=' },
    globalVoices: { name: 'Global Voices', short: 'Global Voices', group: 'CC BY 3.0', base: 'https://globalvoices.org/?s=' },
    dw: { name: 'DW (Deutsche Welle)', short: 'DW', group: 'Quốc tế', base: 'https://www.dw.com/search/?searchNavigationId=9097&languageCode=en&item=' },
    aljazeera: { name: 'Al Jazeera', short: 'Al Jazeera', group: 'Quốc tế', base: 'https://www.aljazeera.com/search/' },
    france24: { name: 'France 24', short: 'France 24', group: 'Quốc tế', base: 'https://www.france24.com/en/search?q=' },
    nikkei: { name: 'Nikkei Asia (trả phí)', short: 'Nikkei Asia', group: 'Kinh doanh', paywall: true, base: 'https://asia.nikkei.com/search?query=' },
  };
  const NEWS_SITE_KEYS = Object.keys(NEWS_SITES);
  const NEWS_SITE_KEY = 'nhip-toeic:news-site';
  const POPUP_META_KEY = 'nhip-toeic:mw-popup';
  const MAX_LEN = 60;          // số ký tự tối đa của từ hoặc cụm từ tra
  const MAX_WORDS = 4;         // bôi đen tối đa bấy nhiêu từ thì mới hiện biểu tượng
  const POS_KEY = 'nhip-toeic:mw-pos';
  const RECENT_KEY = 'nhip-toeic:mw-recent';
  const RECENT_KEEP = 8;
  const RECENT_SHOWN = 6;
  const DEFAULT_POS = { s: 'r', y: 1 };   // mép phải, sát đáy
  const DRAG_SLOP = 6;                    // px: di chuyển ít hơn thì vẫn là một cú bấm
  const KEY_STEP = 0.08;                  // phím mũi tên lên xuống đổi 8% quãng đường
  const SEL_DELAY = 280;                  // ms chờ sau lần đổi vùng chọn cuối rồi mới hiện biểu tượng
  const MSG_EMPTY = 'Gõ một từ tiếng Anh để tra.';
  const MSG_BAD = 'Chỉ tra được từ hoặc cụm từ tiếng Anh: chữ cái, dấu cách, dấu nháy và gạch nối, tối đa 60 ký tự.';

  // Từ tra: chữ cái tiếng Anh (kể cả dấu của từ mượn: résumé), giữa các cụm chữ đúng một dấu cách, dấu nháy hoặc gạch nối
  const WORD_RE = /^[A-Za-zéèêàâçîïôûüñ]+(?:['\- ][A-Za-zéèêàâçîïôûüñ]+)*$/;
  // Dấu câu, ký hiệu và khoảng trắng ở hai đầu vùng bôi đen ("reimburse," → reimburse); chữ có dấu (tiếng Việt) giữ nguyên
  const EDGE_RE = /^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu;

  const num = (v, dflt) => (typeof v === 'number' && Number.isFinite(v) ? v : dflt);

  // ---------- Hàm thuần: từ tra và địa chỉ ----------
  /**
   * Từ hoặc cụm từ đã làm sạch, hoặc '' nếu không tra được: cắt khoảng trắng, dấu nháy cong thành dấu nháy thẳng, bỏ ký tự rộng 0
   * và dấu nối mềm, ghép chữ (ký tự ligature fi thành hai chữ f, i); phải là chữ cái tiếng Anh, dấu cách, dấu nháy, gạch nối và dài tối đa 60 ký tự.
   */
  function clean(raw) {
    let s = String(raw == null ? '' : raw);
    try { s = s.normalize('NFKC'); } catch { /* môi trường cũ không có normalize */ }
    s = s.replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
      .replace(/[\u2018\u2019\u201B\u02BC\u2032]/g, '\'')
      .replace(/[\u2010\u2011]/g, '-')
      .replace(/\s+/g, ' ')
      .trim();
    return s && s.length <= MAX_LEN && WORD_RE.test(s) ? s : '';
  }

  /** Địa chỉ trang tra: gốc cố định của trang đã chọn ('mw' hoặc 'learners') cộng từ đã làm sạch; từ không hợp lệ thì ''. */
  function urlFor(raw, site) {
    const word = clean(raw);
    return word ? SITES[SITE_KEYS.includes(site) ? site : 'mw'].base + encodeURIComponent(word) : '';
  }

  /** Địa chỉ tra cho mọi trang trong EXT_SITES (gốc cố định + encodeURIComponent); sai trang hoặc từ thì ''. */
  function urlForSite(site, raw) {
    if (!EXT_KEYS.includes(site)) return '';
    const word = clean(raw);
    if (!word) return '';
    const cfg = EXT_SITES[site];
    const slug = cfg.sep ? word.toLowerCase().replace(/\s+/g, cfg.sep) : word;
    return `${cfg.base}${encodeURIComponent(slug)}${cfg.suffix || ''}`;
  }

  /** Địa chỉ tìm bài báo theo từ khoá cho NEWS_SITES (gốc cố định + encodeURIComponent); sai nguồn hoặc từ thì ''. */
  function newsUrlFor(site, raw) {
    if (!NEWS_SITE_KEYS.includes(site)) return '';
    const word = clean(raw);
    if (!word) return '';
    const cfg = NEWS_SITES[site];
    return `${cfg.base}${encodeURIComponent(word)}${cfg.suffix || ''}`;
  }

  /**
   * Từ cần tra từ chuỗi người học bôi đen: 1–4 từ tiếng Anh (bỏ dấu câu ở hai đầu), ít nhất 2 ký tự; còn lại là ''. Chữ có dấu
   * tiếng Việt, số, dấu câu ở giữa (vd. "however, the") và vùng chọn dài đều bị loại.
   */
  function fromSelection(raw) {
    const s = String(raw == null ? '' : raw);
    if (s.length > 400) return '';
    const word = clean(s.replace(/\s+/g, ' ').replace(EDGE_RE, ''));
    return word.length >= 2 && word.split(' ').length <= MAX_WORDS ? word : '';
  }

  // ---------- Hàm thuần: vị trí ----------
  /** Vị trí nút đã lưu về dạng hợp lệ: { s: 'l' | 'r' (mép), y: 0..1 (tỉ lệ trên quãng đi được) }; giá trị lạ về mặc định. */
  function normPos(raw) {
    const o = raw && typeof raw === 'object' ? raw : {};
    return { s: o.s === 'l' ? 'l' : 'r', y: U.clamp(num(o.y, DEFAULT_POS.y), 0, 1) };
  }

  /**
   * Toạ độ góc trên trái (px) của nút cỡ size cho vị trí pos trong khung b = { w, h, margin, top, bottom } (top, bottom là chỗ
   * chừa cho thanh đầu trang và tab bar). Ngang: sát mép trái hoặc phải; dọc: tỉ lệ pos.y trên quãng từ b.top đến sát đáy.
   */
  function placeFab(pos, size, b) {
    const p = normPos(pos);
    const minY = b.top;
    const maxY = Math.max(minY, b.h - b.bottom - size);
    return {
      x: p.s === 'l' ? b.margin : Math.max(b.margin, b.w - size - b.margin),
      y: Math.round(minY + p.y * (maxY - minY)),
    };
  }

  /** Thả nút ở góc trên trái (x, y): bám mép trái hoặc phải gần nhất, giữ độ cao đã thả (kẹp trong khung). → vị trí để lưu. */
  function snapPos(x, y, size, b) {
    const minY = b.top;
    const maxY = Math.max(minY, b.h - b.bottom - size);
    return {
      s: x + size / 2 < b.w / 2 ? 'l' : 'r',
      y: maxY > minY ? Math.round(Math.min(1, Math.max(0, (y - minY) / (maxY - minY))) * 1000) / 1000 : 0,
    };
  }

  /** Góc trên trái của biểu tượng cạnh chữ bôi đen: dưới đầu cuối vùng chọn (chỗ rộng hơn nếu màn cảm ứng), hết chỗ thì lên trên. */
  function placeSel(rect, size, vw, vh, touch) {
    const gap = touch ? 30 : 6;
    let y = rect.bottom + gap;
    if (y + size > vh - 8) y = rect.top - size - gap;
    return {
      x: Math.round(Math.min(Math.max(rect.right - size / 2, 8), Math.max(8, vw - size - 8))),
      y: Math.round(Math.min(Math.max(y, 8), Math.max(8, vh - size - 8))),
    };
  }

  // ---------- Cài đặt, ẩn khi thi thật ----------
  /** Cài đặt đang dùng (store chưa nạp hoặc thiếu trường thì lấy mặc định: bật cả hai, Merriam-Webster). */
  function settings() {
    let m = null;
    try { const st = TA.store.get(); m = st && st.settings && st.settings.mw; } catch { /* kho chưa nạp */ }
    m = m && typeof m === 'object' ? m : {};
    return { fab: m.fab !== false, selection: m.selection !== false, site: SITE_KEYS.includes(m.site) ? m.site : 'mw' };
  }

  /** Ô tra tại chỗ đang bật: nút "Tra" thay cho biểu tượng cạnh chữ bôi đen. */
  function inlineLookup() {
    try { return !!(TA.lookup && TA.srs.up(TA.store.get()).lookupInline); } catch { return false; }
  }

  /** Đang ở phòng thi ở chế độ Thi thật hoặc phòng luyện Speaking/Writing (giữ yên tĩnh, không tra từ điển). */
  function locked() {
    if (TA.router && typeof TA.router.isExamLocked === 'function') return TA.router.isExamLocked();
    try {
      const cur = TA.router && TA.router.current;
      if (!cur || !cur.page) return false;
      if (cur.page.id === 'sw-speaking-practice' || cur.page.id === 'sw-writing-practice') return true;
      if (cur.page.id !== 'exam') return false;
      const st = TA.store.get();
      const ex = st && TA.exercises && TA.exercises.get(st, cur.params && cur.params.id);
      const run = ex && ex.examRun;
      return !!run && run.mode !== 'luyen';
    } catch { return false; }
  }

  function notifyLocked() {
    TA.ui.toast('Tra từ điển tạm tắt trong phòng thi ở chế độ Thi thật.', { type: 'info' });
  }

  // ---------- localStorage (từng máy): vị trí nút, từ tra gần đây ----------
  let memPos = null;       // bản trong trang khi localStorage bị chặn
  let memRecent = [];
  let memPrefSite = '';
  let memPrefNews = '';

  function preferredNewsSite() {
    try {
      const saved = localStorage.getItem(NEWS_SITE_KEY);
      if (saved && NEWS_SITE_KEYS.includes(saved)) return saved;
    } catch { /* file:// hoặc chặn */ }
    if (memPrefNews && NEWS_SITE_KEYS.includes(memPrefNews)) return memPrefNews;
    return 'gnews';
  }

  function setPreferredNewsSite(site) {
    if (!NEWS_SITE_KEYS.includes(site)) return false;
    memPrefNews = site;
    try { localStorage.setItem(NEWS_SITE_KEY, site); } catch { /* bỏ qua */ }
    return true;
  }

  function preferredSite() {
    try {
      const saved = localStorage.getItem(DICT_SITE_KEY);
      if (saved && DICT_SITE_KEYS.includes(saved)) return saved;
    } catch { /* file:// hoặc chặn */ }
    if (memPrefSite && DICT_SITE_KEYS.includes(memPrefSite)) return memPrefSite;
    return settings().site;
  }

  function setPreferredSite(site) {
    if (!DICT_SITE_KEYS.includes(site)) return false;
    memPrefSite = site;
    try { localStorage.setItem(DICT_SITE_KEY, site); } catch { /* bỏ qua */ }
    if (SITE_KEYS.includes(site)) save({ site });
    syncSiteUI();
    return true;
  }

  function syncSiteUI() {
    if (!ui.pop) return;
    const cur = preferredSite();
    if (ui.pop.querySelectorAll) {
      ui.pop.querySelectorAll('[data-mw-pick-site]').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.mwPickSite === cur));
      });
    }
    if (ui.title && EXT_SITES[cur]) ui.title.textContent = `Tra nhanh · ${EXT_SITES[cur].short || EXT_SITES[cur].name}`;
  }

  /** Mở đúng 1 nguồn báo trong cùng cửa sổ nhỏ 'nhip-dict' (không mở đồng loạt nhiều popup). */
  function openNews(site, raw, opts = {}) {
    const key = NEWS_SITE_KEYS.includes(site) ? site : preferredNewsSite();
    const word = clean(raw);
    if (!word) {
      if (!opts.quiet) TA.ui.toast(MSG_BAD, { type: 'info' });
      return false;
    }
    if (locked()) { notifyLocked(); return false; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      TA.ui.toast(`Đang không có kết nối mạng — mở ${NEWS_SITES[key].short} cần Internet.`, { type: 'info', timeout: 6000 });
      return false;
    }
    const url = newsUrlFor(key, word);
    if (!url) return false;
    let w = null;
    try { w = window.open(url, DICT_WIN_NAME, popupFeaturesFor()); } catch { w = null; }
    if (w && !w.closed) {
      popupWin = w;
      popupMeta = { site: key, word, name: NEWS_SITES[key].name, kind: 'news', at: nextPopupAt() };
      saveLastPopup(popupMeta);
      try { w.focus(); } catch { /* bỏ qua */ }
      return true;
    }
    popupWin = null;
    popupMeta = null;
    saveLastPopup({ site: key, word, name: NEWS_SITES[key].name, kind: 'news', at: nextPopupAt() });
    openTab(url);
    TA.ui.toast(`Trình duyệt chặn cửa sổ nhỏ nên “${word}” mở ở tab mới (${NEWS_SITES[key].name}).`, {
      type: 'info', timeout: 9000, action: { label: 'Mở lại', run: () => openTab(url) },
    });
    return true;
  }

  /** Mở đúng 1 cửa sổ popup duy nhất của từ điển người học đã chọn (không bao giờ mở nhiều popup). */
  function openPreferred(raw, opts = {}) {
    const site = preferredSite();
    if (SITE_KEYS.includes(site) && !opts.forceSideWin) return open(raw, opts);
    return openSite(site, raw, opts);
  }

  function loadPos() {
    try {
      const raw = localStorage.getItem(POS_KEY);
      if (raw) return normPos(JSON.parse(raw));
    } catch { /* chặn hoặc JSON hỏng: dùng bản trong trang */ }
    return memPos || normPos(null);
  }
  function savePos(pos) {
    memPos = normPos(pos);
    try { localStorage.setItem(POS_KEY, JSON.stringify(memPos)); } catch { /* bỏ qua */ }
  }

  function tidyRecent(list) {
    const seen = new Set();
    const out = [];
    for (const x of Array.isArray(list) ? list : []) {
      const w = clean(x);
      const k = w.toLowerCase();
      if (!w || seen.has(k)) continue;
      seen.add(k);
      out.push(w);
    }
    return out.slice(0, RECENT_KEEP);
  }
  function readRecent() {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      if (raw) return tidyRecent(JSON.parse(raw));
    } catch { /* bỏ qua */ }
    return memRecent.slice();
  }
  function writeRecent(list) {
    memRecent = tidyRecent(list);
    try {
      if (memRecent.length) localStorage.setItem(RECENT_KEY, JSON.stringify(memRecent));
      else localStorage.removeItem(RECENT_KEY);
    } catch { /* bỏ qua */ }
  }
  const remember = (word) => writeRecent([word, ...readRecent()]);

  // ---------- Mở trang tra ----------
  let popupWin = null;
  let popupMeta = null;
  let memLastPopup = null;
  let lastPopupAt = 0;
  const nextPopupAt = () => { const now = Date.now(); lastPopupAt = now > lastPopupAt ? now : lastPopupAt + 1; return lastPopupAt; };

  function normPopupMeta(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const kind = raw.kind === 'news' ? 'news' : 'dict';
    const table = kind === 'news' ? NEWS_SITES : EXT_SITES;
    const keys = kind === 'news' ? NEWS_SITE_KEYS : EXT_KEYS;
    if (!keys.includes(raw.site)) return null;
    const word = clean(raw.word);
    if (!word) return null;
    const at = typeof raw.at === 'number' && Number.isFinite(raw.at) && raw.at > 0 ? raw.at : 0;
    return { site: raw.site, word, name: table[raw.site].name, kind, at };
  }

  function saveLastPopup(meta) {
    const cleanMeta = normPopupMeta(meta);
    if (!cleanMeta) return;
    memLastPopup = cleanMeta;
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(POPUP_META_KEY, JSON.stringify(cleanMeta));
    } catch { /* file:// hoặc chặn */ }
  }

  function clearLastPopup() {
    memLastPopup = null;
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(POPUP_META_KEY);
    } catch { /* bỏ qua */ }
  }

  function lastPopupInfo() {
    if (hasLivePopup() && popupMeta) return { ...popupMeta };
    try {
      if (typeof sessionStorage !== 'undefined') {
        const raw = sessionStorage.getItem(POPUP_META_KEY);
        if (raw) {
          const parsed = normPopupMeta(JSON.parse(raw));
          if (parsed) return parsed;
        }
      }
    } catch { /* file:// hoặc JSON hỏng */ }
    return memLastPopup ? { ...memLastPopup } : null;
  }

  /** Chuỗi đặc điểm của cửa sổ nhỏ: 520 × 720, đặt ở bên phải cửa sổ ứng dụng (cùng màn hình). */
  function popupFeatures() {
    const sx = num(window.screenX, num(window.screenLeft, 0));
    const sy = num(window.screenY, num(window.screenTop, 0));
    const ow = num(window.outerWidth, num(window.innerWidth, 1024));
    const left = Math.round(sx + Math.max(0, ow - POPUP.width - 16));
    const top = Math.round(sy + 48);
    return `popup,width=${POPUP.width},height=${POPUP.height},left=${left},top=${top}`;
  }

  /** Đặc điểm cửa sổ nhỏ cạnh phải app (resizable, dùng chung cho MW / Cambridge / Oxford). */
  function popupFeaturesFor({ width = SIDE_POPUP.width } = {}) {
    const w = Math.max(360, Math.min(720, Math.round(num(width, SIDE_POPUP.width))));
    const sx = num(window.screenX, num(window.screenLeft, 0));
    const sy = num(window.screenY, num(window.screenTop, 0));
    const ow = num(window.outerWidth, num(window.innerWidth, 1024));
    const scr = (typeof window.screen === 'object' && window.screen) || {};
    const availL = num(scr.availLeft, sx);
    const availT = num(scr.availTop, 0);
    const availW = num(scr.availWidth, Math.max(ow, w + 480));
    const availH = num(scr.availHeight, 800);
    const height = Math.round(U.clamp(availH - 60, SIDE_POPUP.minHeight, SIDE_POPUP.maxHeight));
    const besideLeft = sx + ow + 8;
    const left = besideLeft + w <= availL + availW ? besideLeft : availL + availW - w;
    const top = Math.round(Math.max(availT, sy));
    return `popup,width=${w},height=${height},left=${Math.round(left)},top=${top},resizable=yes,scrollbars=yes`;
  }

  const hasLivePopup = () => !!(popupWin && !popupWin.closed);
  const hasPopup = hasLivePopup;
  const popupInfo = () => (hasLivePopup() && popupMeta ? { ...popupMeta } : null);
  function closePopup(opts = {}) {
    if (!hasLivePopup()) {
      popupWin = null;
      popupMeta = null;
      if (!opts.quiet && TA.ui && TA.ui.toast) {
        const last = lastPopupInfo();
        TA.ui.toast(
          last
            ? `Không còn liên kết tới cửa sổ ${last.name} (có thể đã tải lại trang). Bạn có thể tự đóng cửa sổ kia.`
            : 'Hiện không có cửa sổ từ điển nhỏ nào đang mở.',
          { type: 'info' },
        );
      }
      return false;
    }
    try { popupWin.close(); } catch { /* bỏ qua */ }
    popupWin = null;
    popupMeta = null;
    clearLastPopup();
    return true;
  }

  /** Mở MW / Learner's / Cambridge / Oxford / YouGlish trong cùng một cửa sổ nhỏ cạnh app ('nhip-dict'). */
  function openSite(site, raw, opts = {}) {
    if (!EXT_KEYS.includes(site)) return false;
    const word = clean(raw);
    if (!word) {
      if (!opts.quiet) TA.ui.toast(MSG_BAD, { type: 'info' });
      return false;
    }
    if (locked()) { notifyLocked(); return false; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      TA.ui.toast(`Đang không có kết nối mạng — tra ${EXT_SITES[site].short || EXT_SITES[site].name} cần Internet.`, { type: 'info', timeout: 6000 });
      return false;
    }
    const url = urlForSite(site, word);
    if (!url) return false;
    remember(word);
    let w = null;
    try { w = window.open(url, DICT_WIN_NAME, popupFeaturesFor()); } catch { w = null; }
    if (w && !w.closed) {
      popupWin = w;
      popupMeta = { site, word, name: EXT_SITES[site].name, kind: 'dict', at: nextPopupAt() };
      saveLastPopup(popupMeta);
      try { w.focus(); } catch { /* bỏ qua */ }
      return true;
    }
    popupWin = null;
    popupMeta = null;
    saveLastPopup({ site, word, name: EXT_SITES[site].name, kind: 'dict', at: nextPopupAt() });
    openTab(url);
    TA.ui.toast(`Trình duyệt chặn cửa sổ nhỏ nên “${word}” mở ở tab mới (${EXT_SITES[site].name}).`, {
      type: 'info', timeout: 9000, action: { label: 'Mở lại', run: () => openTab(url) },
    });
    return true;
  }

  /** Tab mới bằng liên kết (khi trình duyệt chặn cửa sổ bật lên): <a target="_blank" rel="noopener noreferrer"> được bấm bằng mã. */
  function openTab(url) {
    try {
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.hidden = true;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return true;
    } catch { return false; }
  }

  /** Mở cửa sổ 'nhip-mw' (phải gọi đồng bộ trong handler sự kiện để khỏi bị chặn bật lên); dự phòng mở tab mới. */
  function open(raw, opts = {}) {
    const word = clean(raw);
    if (!word) {
      if (!opts.quiet) TA.ui.toast(MSG_BAD, { type: 'info' });
      return false;
    }
    if (locked()) { notifyLocked(); return false; }
    // Đang offline thì báo ngay, không mở cửa sổ chết.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      TA.ui.toast('Đang không có kết nối mạng — tra Merriam-Webster cần Internet. Khi có mạng trở lại hãy thử lại.', { type: 'info', timeout: 6000 });
      return false;
    }
    const url = urlFor(word, settings().site);
    remember(word);
    let w = null;
    try { w = window.open(url, WIN_NAME, popupFeatures()); } catch { w = null; }
    if (w && !w.closed) {
      popupWin = w;
      popupMeta = { site: settings().site, word, name: SITES[settings().site].name, kind: 'dict', at: nextPopupAt() };
      saveLastPopup(popupMeta);
      try { w.focus(); } catch { /* bỏ qua */ }
      return true;
    }
    popupWin = null;
    popupMeta = null;
    saveLastPopup({ site: settings().site, word, name: SITES[settings().site].name, kind: 'dict', at: nextPopupAt() });
    openTab(url);
    TA.ui.toast(`Trình duyệt chặn cửa sổ nhỏ nên “${word}” mở ở tab mới. Cho phép cửa sổ bật lên cho trang này để dùng cửa sổ nhỏ.`, {
      type: 'info', timeout: 9000, action: { label: 'Mở lại', run: () => openTab(url) },
    });
    return true;
  }

  // ---------- Giao diện ----------
  const ui = { fab: null, pop: null, form: null, input: null, msg: null, recent: null, list: null, sel: null };
  let prevFocus = null;     // nơi trả tiêu điểm khi đóng ô tra
  let drag = null;          // lần kéo nút nổi đang diễn ra
  let clickGuard = false;   // nuốt cú click ngay sau khi thả nút vừa kéo
  let selWord = '';         // từ của biểu tượng đang hiện cạnh chữ bôi đen
  let selTimer = 0;
  let ptrDown = false;      // đang giữ chuột hoặc ngón tay: chờ thả rồi mới hiện biểu tượng

  /** Tạo phần tử: props 'class', 'text', 'html' (chỉ chuỗi do mã tạo ra), còn lại là thuộc tính. */
  function el(tag, props = {}, kids = []) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'html') e.innerHTML = v;
      else e.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of kids) e.appendChild(c);
    return e;
  }
  const mine = (t) => !!(t && t.closest && t.closest('.mw-ui'));
  const coarse = () => { try { return !!(window.matchMedia && window.matchMedia('(pointer: coarse), (any-pointer: coarse)').matches); } catch { return false; } };

  /** Chỗ chừa dưới đáy (px): từ đỉnh thanh dính đáy cao nhất (tab bar di động, thanh nghe của trang xem lại) tới đáy cửa sổ, cộng 12. */
  function bottomRoom(h, tops) {
    let room = 0;
    for (const top of tops) if (Number.isFinite(top) && top < h) room = Math.max(room, h - top);
    return room ? Math.round(room + 12) : 20;
  }

  /** Đỉnh thanh chấm thẻ ở màn hẹp; chưa có thanh thì giữ mức của thẻ trước để nút không nhảy. */
  let gradeRoom = 0;
  function gradeTop(w, h) {
    const q = (s) => (document.querySelector ? document.querySelector(s) : null);
    const bar = q('.review-shell .grades');
    if (!bar) { if (!q('.review-shell [data-action="flip"]')) gradeRoom = 0; return gradeRoom ? h - gradeRoom : NaN; }
    const r = bar.getBoundingClientRect();
    gradeRoom = r.height > 0 && r.bottom > h - 76 && r.right > w - 76 ? h - r.top : 0;
    return gradeRoom ? r.top : NaN;
  }

  /** Khung để đặt nút: kích thước cửa sổ, chỗ chừa cho thanh đầu trang (trên) và tab bar di động, thanh nghe (dưới). */
  function bounds() {
    const header = document.querySelector && document.querySelector('.app-header');
    const hr = header && header.getBoundingClientRect ? header.getBoundingClientRect() : null;
    const tab = document.getElementById && document.getElementById('tabbar');
    const bar = document.querySelector && document.querySelector('.sw-audio-bar');
    const h = num(window.innerHeight, 768);
    const tops = [tab, bar].map((n) => {
      const r = n && !n.hidden && n.getBoundingClientRect ? n.getBoundingClientRect() : null;
      return r && r.height > 0 ? r.top : NaN;
    });
    tops.push(gradeTop(num(window.innerWidth, 1024), h));
    return {
      w: num(window.innerWidth, 1024), h, margin: 12,
      top: Math.round((hr && hr.height > 0 ? Math.min(120, Math.max(0, hr.bottom)) : 60) + 8),
      bottom: bottomRoom(h, tops),
    };
  }

  function fabSize() {
    const r = ui.fab && ui.fab.getBoundingClientRect ? ui.fab.getBoundingClientRect() : null;
    return r && r.width > 0 ? r.width : (coarse() ? 48 : 40);
  }

  function setFabXY(x, y) {
    ui.fab.style.setProperty('--mw-x', `${x}px`);
    ui.fab.style.setProperty('--mw-y', `${y}px`);
  }

  /** Đặt nút theo vị trí đã lưu (chạy lại khi đổi cỡ cửa sổ, đổi trang: tab bar hiện hoặc ẩn). */
  function layoutFab() {
    if (!ui.fab) return;
    const xy = placeFab(loadPos(), fabSize(), bounds());
    setFabXY(xy.x, xy.y);
  }

  function relayout() {
    layoutFab();
    if (isOpen()) placeBox();
  }

  let watcher = null;
  /**
   * Đo lại chỗ đặt nút khi thanh đầu trang hoặc tab bar đổi cỡ: tab bar chỉ có chữ sau khi app.js vẽ xong (nút lần đầu được đặt
   * khi tab bar còn rỗng nên che mất tab "Thêm"), chế độ tập trung thì ẩn nó.
   */
  function watchLayout() {
    if (watcher || typeof window.ResizeObserver !== 'function') return;
    try {
      watcher = new window.ResizeObserver(relayout);
      for (const sel of ['#tabbar', '.app-header']) {
        const n = document.querySelector(sel);
        if (n) watcher.observe(n);
      }
    } catch { watcher = null; }
    // Thanh nghe của trang xem lại hiện/ẩn bằng thuộc tính hidden sau khi trang đã dựng: đo lại và theo dõi cỡ của nó
    if (watcher && typeof window.MutationObserver === 'function' && document.body) {
      try {
        new window.MutationObserver((list) => {
          for (const m of list) {
            if (m.target && m.target.matches && m.target.matches('.sw-audio-bar')) { try { watcher.observe(m.target); } catch { /* bỏ qua */ } relayout(); break; }
          }
        }).observe(document.body, { attributes: true, attributeFilter: ['hidden'], subtree: true });
      } catch { /* trình duyệt cũ */ }
    }
  }

  // --- Nút nổi
  function buildFab() {
    const b = el('button', {
      type: 'button', class: 'mw-ui mw-fab', 'aria-label': 'Tra nhanh Merriam-Webster', 'aria-haspopup': 'dialog',
      'aria-expanded': 'false', 'aria-controls': 'mw-pop', 'aria-keyshortcuts': 'Alt+M',
      title: 'Tra nhanh Merriam-Webster (Alt M). Kéo để đổi chỗ; khi nút đang được chọn, dùng phím mũi tên.',
      html: String(TA.icon('lookup', { size: 22 })),
    });
    b.addEventListener('pointerdown', onFabDown);
    b.addEventListener('pointermove', onFabMove);
    b.addEventListener('pointerup', onFabUp);
    b.addEventListener('pointercancel', onFabUp);
    b.addEventListener('click', onFabClick);
    b.addEventListener('keydown', onFabKey);
    return b;
  }

  function ensureFab() {
    if (!document.body) return;
    if (!ui.fab) ui.fab = buildFab();
    if (!ui.fab.isConnected) {
      layoutFab();   // đặt đúng chỗ trước khi gắn vào trang: không trượt từ góc
      document.body.appendChild(ui.fab);
    }
    watchLayout();
  }

  function removeFab() {
    drag = null;
    if (ui.fab && ui.fab.isConnected) ui.fab.remove();
  }

  function onFabDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const r = ui.fab.getBoundingClientRect();
    drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x0: r.left, y0: r.top, x: r.left, y: r.top, moved: false };
    try { ui.fab.setPointerCapture(e.pointerId); } catch { /* bỏ qua */ }
  }

  function onFabMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.sx;
    const dy = e.clientY - drag.sy;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < DRAG_SLOP) return;
      drag.moved = true;
      closeBox({ restore: false });
      ui.fab.classList.add('is-dragging');
    }
    const b = bounds();
    const size = fabSize();
    drag.x = Math.min(Math.max(drag.x0 + dx, b.margin), Math.max(b.margin, b.w - size - b.margin));
    drag.y = Math.min(Math.max(drag.y0 + dy, b.top), Math.max(b.top, b.h - b.bottom - size));
    setFabXY(Math.round(drag.x), Math.round(drag.y));
    if (e.cancelable && e.preventDefault) e.preventDefault();
  }

  function onFabUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    try { ui.fab.releasePointerCapture(e.pointerId); } catch { /* bỏ qua */ }
    ui.fab.classList.remove('is-dragging');
    if (!d.moved) return;
    clickGuard = true;                       // trình duyệt còn gửi một cú click sau khi thả
    setTimeout(() => { clickGuard = false; }, 0);
    savePos(snapPos(d.x, d.y, fabSize(), bounds()));
    layoutFab();                             // bám mép (CSS làm mượt)
  }

  function onFabClick(e) {
    if (clickGuard) { clickGuard = false; e.preventDefault(); return; }
    toggleBox();
  }

  /** Đổi chỗ bằng bàn phím (thay cho kéo thả): trái, phải đổi mép; lên, xuống dịch 8%. */
  function onFabKey(e) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const k = e.key;
    if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'ArrowUp' && k !== 'ArrowDown') return;
    e.preventDefault();
    const pos = loadPos();
    if (k === 'ArrowLeft') pos.s = 'l';
    else if (k === 'ArrowRight') pos.s = 'r';
    else pos.y = Math.round(Math.min(1, Math.max(0, pos.y + (k === 'ArrowDown' ? KEY_STEP : -KEY_STEP))) * 1000) / 1000;
    savePos(pos);
    layoutFab();
    if (isOpen()) placeBox();
  }

  // --- Ô tra
  function buildPop() {
    const close = el('button', { type: 'button', class: 'btn btn--ghost mw-pop__close', 'data-mw-close': '', 'aria-label': 'Đóng từ điển', title: 'Đóng (Esc)' }, [
      el('span', { class: 'mw-pop__close-icon', 'aria-hidden': 'true', html: String(TA.icon('x', { size: 16 })) }),
      el('span', { text: 'Đóng' }),
    ]);
    const titleEl = el('span', { class: 'mw-pop__title', text: 'Tra nhanh Merriam-Webster' });
    ui.title = titleEl;
    const head = el('div', { class: 'mw-pop__head' }, [
      el('span', { class: 'mw-pop__icon', html: String(TA.icon('lookup')) }),
      titleEl,
      close,
    ]);
    ui.input = el('input', {
      class: 'input', type: 'text', name: 'word', lang: 'en', placeholder: 'Tra từ tiếng Anh', 'aria-label': 'Tra từ tiếng Anh',
      autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-describedby': 'mw-pop-msg',
    });
    const go = el('button', { type: 'submit', class: 'btn btn--primary', text: 'Tra' });
    const inAppBtn = el('button', { type: 'button', class: 'btn btn--ghost btn--sm', 'data-mw-inapp': '', text: 'Tra trong app', title: 'Mở ngăn kéo tra từ điển nhanh ngay trong ứng dụng' });
    ui.form = el('form', { class: 'mw-pop__form', novalidate: '' }, [ui.input, go, inAppBtn]);
    ui.msg = el('p', { class: 'mw-pop__msg', id: 'mw-pop-msg', role: 'alert', hidden: '' });
    ui.list = el('div', { class: 'mw-recent__list' });
    const clear = el('button', { type: 'button', class: 'link-btn', 'data-mw-clear': '', text: 'Xoá' });
    ui.recent = el('div', { class: 'mw-recent', hidden: '' }, [
      el('div', { class: 'mw-recent__head' }, [el('span', { text: 'Tra gần đây' }), clear]),
      ui.list,
    ]);
    const note = el('p', { class: 'mw-pop__note', text: 'Chỉ mở đúng 1 cửa sổ nhỏ cạnh ứng dụng cho từ điển bạn chọn (cần mạng). Chỉ từ bạn tra được gửi đi. Enter để tra, Esc để đóng.' });
    const siteBar = el('div', { class: 'mw-pop__sites', role: 'group', 'aria-label': 'Chọn loại từ điển mặc định' }, [
      ...DICT_SITE_KEYS.map((k) => el('button', {
        type: 'button', class: 'mw-site-pill', 'data-mw-pick-site': k,
        'aria-pressed': String(k === preferredSite()), text: EXT_SITES[k].short || EXT_SITES[k].name,
        title: `Chọn ${EXT_SITES[k].name} (chỉ mở 1 cửa sổ khi tra)`,
      })),
    ]);
    const body = el('div', { class: 'mw-pop__body' }, [siteBar, ui.form, ui.msg, ui.recent, note]);
    ui.pop = el('div', { class: 'mw-ui mw-pop', id: 'mw-pop', role: 'dialog', 'aria-label': 'Tra nhanh từ điển', hidden: '' }, [head, body]);

    ui.form.addEventListener('submit', (e) => { e.preventDefault(); lookupFromBox(ui.input.value); });
    ui.input.addEventListener('input', hideMsg);
    close.addEventListener('click', () => closeBox());
    clear.addEventListener('click', () => { writeRecent([]); drawRecent(); focusInput(); });
    inAppBtn.addEventListener('click', () => {
      if (TA.lookup && TA.lookup.openQuick) {
        const w = clean(ui.input.value);
        closeBox({ restore: false });
        TA.lookup.openQuick(w);
      }
    });
    siteBar.addEventListener('click', (e) => {
      const sb = e.target && e.target.closest && e.target.closest('[data-mw-pick-site]');
      if (sb) {
        setPreferredSite(sb.dataset.mwPickSite);
        focusInput();
      }
    });
    ui.list.addEventListener('click', (e) => {
      const b = e.target && e.target.closest && e.target.closest('[data-mw-recent]');
      if (b) lookupFromBox(b.dataset.mwRecent);
    });
    ui.pop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeBox(); }
    });
    document.body.appendChild(ui.pop);
  }

  const isOpen = () => !!ui.pop && !ui.pop.hidden;
  function hideMsg() { if (ui.msg) { ui.msg.hidden = true; ui.msg.textContent = ''; } if (ui.input) ui.input.removeAttribute('aria-invalid'); }
  function showMsg(text) { ui.msg.textContent = text; ui.msg.hidden = false; ui.input.setAttribute('aria-invalid', 'true'); }

  function focusInput() {
    try {
      ui.input.focus({ preventScroll: true });
      if (ui.input.value) ui.input.select();
    } catch { /* bỏ qua */ }
  }

  function drawRecent() {
    const list = readRecent().slice(0, RECENT_SHOWN);
    ui.list.textContent = '';
    for (const w of list) ui.list.appendChild(el('button', { type: 'button', class: 'mw-chip', lang: 'en', 'data-mw-recent': w, text: w }));
    ui.recent.hidden = !list.length;
  }

  /** Ô tra nằm cạnh nút: cùng phía mép với nút, nằm trên nút khi nút ở nửa dưới màn hình, dưới nút khi ở nửa trên. */
  function placeBox() {
    const b = bounds();
    const size = fabSize();
    const pos = loadPos();
    const xy = placeFab(pos, size, b);
    const s = ui.pop.style;
    s.left = pos.s === 'l' ? `${xy.x}px` : 'auto';
    s.right = pos.s === 'r' ? `${Math.max(b.margin, b.w - xy.x - size)}px` : 'auto';
    const below = xy.y + size / 2 < b.h / 2;
    s.top = below ? `${xy.y + size + 8}px` : 'auto';
    s.bottom = below ? 'auto' : `${Math.max(8, b.h - xy.y + 8)}px`;
  }

  /** Chữ đang bôi đen làm sẵn cho ô tra: trong ô nhập (người học tự gọi bằng phím tắt) hoặc trong nội dung trang. '' nếu không có. */
  function pickWord() {
    try {
      const a = document.activeElement;
      if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName || '') && !mine(a)) {
        const w = fromSelection(String(a.value || '').slice(a.selectionStart || 0, a.selectionEnd || 0));
        if (w) return w;
      }
      const sel = window.getSelection && window.getSelection();
      return sel && !sel.isCollapsed ? fromSelection(sel.toString()) : '';
    } catch { return ''; }
  }

  function openBox(opts = {}) {
    if (locked()) { notifyLocked(); return false; }
    if (!document.body) return false;
    if (!ui.pop) buildPop();
    const wasOpen = isOpen();
    if (!wasOpen) prevFocus = document.activeElement;
    const word = opts.word != null ? clean(opts.word) : pickWord();   // đọc vùng bôi đen trước khi ẩn biểu tượng
    hideSel();
    ui.input.value = word || (wasOpen && opts.word == null ? ui.input.value : '');   // mở lần nữa khi ô đang mở: giữ chữ đã gõ
    hideMsg();
    syncSiteUI();
    drawRecent();
    ui.pop.hidden = false;
    placeBox();
    if (ui.fab) ui.fab.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onOutside, true);
    focusInput();
    return true;
  }

  /** Đóng ô tra. restore: trả tiêu điểm về nơi đã mở (không trả khi người học vừa bấm sang chỗ khác). */
  function closeBox({ restore = true } = {}) {
    if (!isOpen()) return;
    ui.pop.hidden = true;
    if (ui.fab) ui.fab.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onOutside, true);
    const back = prevFocus;
    prevFocus = null;
    if (restore && back && back.isConnected && typeof back.focus === 'function') { try { back.focus({ preventScroll: true }); } catch { /* bỏ qua */ } }
  }

  const toggleBox = (opts) => (isOpen() ? closeBox() : openBox(opts));

  function onOutside(e) {
    const t = e.target;
    if ((ui.pop && ui.pop.contains(t)) || (ui.fab && ui.fab.contains(t))) return;
    closeBox({ restore: false });
  }

  /** Tra từ ô tra: từ không hợp lệ thì báo ngay trong ô; tra được thì đóng ô và trả tiêu điểm. */
  function lookupFromBox(raw) {
    if (!clean(raw)) {
      showMsg(String(raw || '').trim() ? MSG_BAD : MSG_EMPTY);
      focusInput();
      return false;
    }
    const ok = openPreferred(raw, { quiet: true });
    if (ok) closeBox();
    return ok;
  }

  // --- Biểu tượng cạnh chữ bôi đen
  function buildSel() {
    ui.sel = el('button', { type: 'button', class: 'mw-ui mw-sel', hidden: '', html: String(TA.icon('lookup', { size: 18 })) });
    // Giữ vùng chọn và tiêu điểm: bấm biểu tượng không làm chữ đang bôi đen bị bỏ chọn
    ui.sel.addEventListener('mousedown', (e) => e.preventDefault());
    ui.sel.addEventListener('click', (e) => {
      e.preventDefault();
      const w = selWord;
      hideSel();
      if (w) open(w);
    });
    document.body.appendChild(ui.sel);
  }

  function hideSel() {
    clearTimeout(selTimer);
    selWord = '';
    if (ui.sel) ui.sel.hidden = true;
  }

  /** Vùng chọn nằm trong ô nhập, ô tra hay bảng lệnh thì không hiện biểu tượng. */
  function selInForbidden(sel) {
    const a = document.activeElement;
    if (a && a !== document.body && ((a.closest && a.closest('input, textarea, select')) || a.isContentEditable === true)) return true;
    const n = sel.anchorNode;
    const e = n && (n.nodeType === 1 ? n : n.parentElement);
    return !!(e && e.closest && e.closest('.mw-ui, .palette, input, textarea, select'));
  }

  function updateSel() {
    if (!settings().selection || inlineLookup() || locked() || !document.body) { hideSel(); return; }
    const sel = window.getSelection && window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || selInForbidden(sel)) { hideSel(); return; }
    const word = fromSelection(sel.toString());
    if (!word) { hideSel(); return; }
    const range = sel.getRangeAt(0);
    const rects = range.getClientRects ? range.getClientRects() : [];
    const rect = (rects && rects.length ? rects[rects.length - 1] : null) || range.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) { hideSel(); return; }
    if (!ui.sel) buildSel();
    selWord = word;
    const touch = coarse();
    const size = touch ? 44 : 32;
    const at = placeSel(rect, size, num(window.innerWidth, 1024), num(window.innerHeight, 768), touch);
    ui.sel.style.left = `${at.x}px`;
    ui.sel.style.top = `${at.y}px`;
    ui.sel.setAttribute('aria-label', `Tra “${word}” trên ${SITES[settings().site].name}`);
    ui.sel.title = `Tra “${word}” trên ${SITES[settings().site].name}`;
    ui.sel.hidden = false;
  }

  const schedSel = (ms) => { clearTimeout(selTimer); selTimer = setTimeout(updateSel, ms); };

  // ---------- Sự kiện chung (một lần cho cả ứng dụng) ----------
  function onKeydown(e) {
    // Alt M (không kèm Ctrl, Shift, Cmd): theo phím vật lý để không phụ thuộc bố cục bàn phím (macOS: Option M ra "µ")
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return;
    if (e.code !== 'KeyM' && String(e.key).toLowerCase() !== 'm') return;
    if (locked()) return;
    // Bảng lệnh hoặc hộp thoại đang mở (hộp thoại nằm ở lớp trên cùng, ô tra dưới bảng lệnh): để yên
    if (document.querySelector('.palette, dialog[open]')) return;
    e.preventDefault();
    if (e.repeat) return;
    // Ô tra tại chỗ đang bật và có chữ bôi đen: mở ô tra cho chữ đó
    const picked = !isOpen() && inlineLookup() && TA.selCard && TA.selCard.selected ? TA.selCard.selected() : null;
    if (picked) { hideSel(); TA.selCard.hide(); TA.lookup.open(picked); return; }
    // Ô đang mở: tiêu điểm trong ô thì đóng, ở ngoài thì đưa tiêu điểm vào ô (giữ chữ đã gõ); chưa mở thì mở
    if (!isOpen()) openBox();
    else if (ui.pop.contains(document.activeElement)) closeBox();
    else focusInput();
  }

  function onClick(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    // Nút "Merriam-Webster" ở thẻ từ điển, chi tiết từ (dict-view.js)
    const w = t.closest('[data-mw-word]');
    if (w) { e.preventDefault(); open(w.dataset.mwWord); return; }
    // Nút Cambridge / Oxford / MW cửa sổ nhỏ cạnh app (dict-view.js, lookup-card.js)
    const ext = t.closest('[data-ext-site]');
    if (ext && EXT_KEYS.includes(ext.dataset.extSite)) { e.preventDefault(); openSite(ext.dataset.extSite, ext.dataset.extWord); return; }
    // Cài đặt → Tra nhanh từ điển: đồng bộ cả settings.mw.site lẫn preferredSite()
    const s = t.closest('[data-mw-site]');
    if (s && SITE_KEYS.includes(s.dataset.mwSite)) {
      setPreferredSite(s.dataset.mwSite);
      const group = s.parentElement;
      if (group && group.querySelectorAll) group.querySelectorAll('[data-mw-site]').forEach((b) => b.setAttribute('aria-pressed', String(b === s)));
    }
  }

  function onChange(e) {
    const t = e.target && e.target.closest && e.target.closest('[data-mw-opt]');
    if (t && (t.dataset.mwOpt === 'fab' || t.dataset.mwOpt === 'selection')) save({ [t.dataset.mwOpt]: !!t.checked });
  }

  /** Lưu ngay vào cài đặt (không vẽ lại trang) rồi áp dụng. */
  function save(patch) {
    TA.store.update((s) => { s.settings.mw = { ...settings(), ...patch }; }, { quiet: true });
    sync();
  }

  /** Đưa giao diện về đúng cài đặt và trạng thái: nút nổi chỉ khi bật và không phải thi thật; thi thật thì đóng ô tra, biểu tượng. */
  function sync() {
    const lock = locked();
    if (lock) { closeBox({ restore: false }); closePopup({ quiet: true }); hideSel(); }
    if (settings().fab && !lock) ensureFab(); else removeFab();
    if (!settings().selection) hideSel();
  }

  function onResize() {
    relayout();
    hideSel();
  }

  document.addEventListener('keydown', onKeydown);
  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('selectionchange', () => { hideSel(); if (!ptrDown) schedSel(SEL_DELAY); });
  document.addEventListener('pointerdown', (e) => { if (!mine(e.target)) { ptrDown = true; hideSel(); } }, true);
  const released = () => { if (ptrDown) { ptrDown = false; schedSel(40); } };
  document.addEventListener('pointerup', released, true);
  document.addEventListener('pointercancel', released, true);
  window.addEventListener('blur', () => { ptrDown = false; });
  window.addEventListener('resize', onResize);
  window.addEventListener('scroll', () => { if (selWord) { hideSel(); schedSel(SEL_DELAY); } }, { capture: true, passive: true });
  // Router phát route:change trước khi app.js vẽ lại tab bar (mw.js nạp trước app.js): đo lại thêm một lần ở nhịp sau
  TA.bus.on('route:change', () => { sync(); relayout(); setTimeout(relayout, 0); });
  TA.bus.on('store:change', sync);

  TA.registry.command({
    id: 'mw-lookup', label: 'Tra Merriam-Webster', icon: 'lookup', group: 'Đi tới', order: 23,
    keywords: 'tra tu dien merriam webster learner dictionary tra nhanh mw nghia',
    hidden: locked,   // bảng lệnh không liệt kê khi đang thi thật (palette.js)
    run() { openBox(); },
  });

  // ---------- Nút ở thẻ từ điển, chi tiết từ (js/features/shared/dict-view.js) ----------
  /** Nút "Merriam-Webster" cho một từ; '' nếu từ không tra được (không phải chữ tiếng Anh). Bấm: mw.js lắng nghe data-mw-word. */
  function button(word) {
    const w = clean(word);
    if (!w) return '';
    return html`<button type="button" class="btn btn--sm mw-btn" data-mw-word="${w}" title="Tra “${w}” trên ${SITES[settings().site].name} (cửa sổ nhỏ, cần mạng)">${TA.icon('lookup')}Merriam-Webster</button>`;
  }

  /** Hàng gồm nút và lời chú ngắn, cho chi tiết từ. */
  function row(word) {
    const b = button(word);
    return b ? html`<div class="mw-row">${b}<span class="mw-aside">Mở cửa sổ nhỏ, cần mạng; chỉ từ này được gửi đi.</span></div>` : '';
  }

  TA.mw = {
    SITES, EXT_SITES, NEWS_SITES, DICT_SITE_KEYS, NEWS_SITE_KEYS, WIN_NAME, DICT_WIN_NAME, POPUP, SIDE_POPUP,
    clean, urlFor, urlForSite, newsUrlFor, fromSelection, normPos, placeFab, snapPos, placeSel, popupFeatures, popupFeaturesFor,
    settings, preferredSite, setPreferredSite, preferredNewsSite, setPreferredNewsSite, locked, loadPos, savePos, recent: readRecent,
    open, openSite, openNews, openPreferred, hasPopup, hasLivePopup, popupInfo, lastPopupInfo, closePopup, openBox, closeBox, isOpen, sync, pickWord, button, row,
    ui: () => ui,
  };
})(window.TA);
