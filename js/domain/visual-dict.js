/**
 * Từ điển Hình ảnh "4800 Visual TOEIC Words" (docs/ke-hoach-v6.md §2).
 *  - Dữ liệu & ảnh trích từ PDF lưu cục bộ ở tai-lieu/visual-toeic/ (đã .gitignore, không vào gói phát hành).
 *  - Nạp lười tai-lieu/visual-toeic/catalog.js bằng thẻ <script async> giống TA.dict.ensureCore, nên chạy đồng nhất
 *    trên cả Nhip.cmd (http://127.0.0.1) lẫn mở trực tiếp index.html (file://), không bị lỗi CORS.
 *  - Nếu máy chưa tạo tai-lieu/visual-toeic/catalog.js, ensure() trả null êm ái (không văng lỗi lặp) và mọi hàm tra
 *    trả null/[] ngay để ứng dụng hoạt động bình thường.
 */
(function (TA) {
  'use strict';

  const CATALOG_SRC = 'tai-lieu/visual-toeic/catalog.js';
  const U = TA.util;

  function current() {
    const c = window.TA_VISUAL_DICT;
    return c && typeof c === 'object' && Array.isArray(c.words) && c.pages && typeof c.pages === 'object' ? c : null;
  }

  let pending = null;
  let settle = null; // resolve của ensure() đang chờ, để reload() không bỏ rơi lời hứa cũ
  let generation = 0; // tăng mỗi lần reload(): script của lượt cũ có kêu muộn cũng không đụng trạng thái mới
  let unavailable = false;

  const isLoaded = () => !!current();
  const isUnavailable = () => unavailable && !current();

  /** Nạp catalog.js một lần → Promise<catalog | null>. Phát TA.bus 'visual-dict:ready' khi nạp xong. */
  function ensure({ doc = typeof document === 'undefined' ? null : document, src = CATALOG_SRC, force = false } = {}) {
    const ready = current();
    if (ready) return Promise.resolve(ready);
    if (unavailable && !force) return Promise.resolve(null);
    if (pending) return pending;
    if (!doc || typeof doc.createElement !== 'function') return Promise.resolve(null);
    if (force) unavailable = false;
    const gen = generation;
    pending = new Promise((resolve) => {
      settle = resolve;
      const s = doc.createElement('script');
      const finish = (cat) => {
        if (gen !== generation) return; // đã bị reload() thay thế (và đã giải phóng lời hứa này)
        pending = null;
        settle = null;
        if (!cat) {
          unavailable = true;
          if (s.parentNode) s.parentNode.removeChild(s);
          resolve(null);
          return;
        }
        unavailable = false;
        resolve(cat);
        if (TA.bus) TA.bus.emit('visual-dict:ready', cat);
      };
      s.onload = () => finish(current());
      s.onerror = () => finish(null);
      s.async = true;
      s.src = src;
      s.setAttribute('data-visual-dict', '1');
      (doc.head || doc.body || doc.documentElement).appendChild(s);
    });
    return pending;
  }

  /**
   * Nạp lại catalog.js sau khi nhập gói sách mới: bỏ danh mục và script cũ, tải lại với tham số chống đệm.
   * Phát 'visual-dict:ready' (qua ensure) để Sổ từ vựng, Ôn tập vẽ lại. Trả Promise<catalog | null>.
   */
  function reload({ doc = typeof document === 'undefined' ? null : document } = {}) {
    try { window.TA_VISUAL_DICT = null; } catch { /* bỏ qua */ }
    const stale = settle;
    generation += 1;
    pending = null;
    settle = null;
    unavailable = false;
    if (doc && typeof doc.querySelectorAll === 'function') {
      for (const s of doc.querySelectorAll('script[data-visual-dict]')) if (s.parentNode) s.parentNode.removeChild(s);
    }
    const next = ensure({ doc, src: `${CATALOG_SRC}?v=${Date.now()}`, force: true });
    if (stale) next.then(stale, () => stale(null)); // ensure() chờ từ trước nhận chính kết quả mới (hoặc null), không treo mãi
    return next;
  }

  // ---------- Chuẩn hoá khoá tra từ ----------
  function normKey(w) {
    return String(w || '')
      .normalize('NFC')
      .trim()
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/\s+/g, ' ');
  }

  /** Sinh các biến thể khoá hợp lệ từ 1 mục từ sách (vd. "(hand)rail" → "handrail", "rail"; "lofty/towering" → "lofty", "towering"). */
  function expandKeys(rawWord, aliases = []) {
    const out = new Set();
    const add = (s) => {
      const k = normKey(s).replace(/^[★*·•\s]+|[★*·•\s]+$/g, '');
      if (!k) return;
      out.add(k);
      if (k.includes('-')) out.add(k.replace(/-/g, ' '));
    };
    const base = String(rawWord || '');
    add(base);
    // Dạng có ngoặc đơn tuỳ chọn: "(hand)rail" → "handrail" và "rail"; "(pedestrian) overpass" → "pedestrian overpass" và "overpass"
    if (/\([^)]+\)/.test(base)) {
      add(base.replace(/[()]/g, ''));
      add(base.replace(/\([^)]*\)/g, ' '));
    }
    // Dạng ngoặc vuông thay thế: "vacant[empty] seat" → "vacant seat", "empty seat"
    if (/\[[^\]]+\]/.test(base)) {
      const m = base.match(/^([^[\]]*?)(\S+)\s*\[([^\]]+)\](.*)$/);
      if (m) {
        add(`${m[1]}${m[2]}${m[4]}`);
        add(`${m[1]}${m[3]}${m[4]}`);
      }
      add(base.replace(/\[[^\]]*\]/g, ' '));
    }
    // Dạng gạch chéo: "lofty/towering", "crossing/junction"
    if (base.includes('/')) {
      for (const part of base.split('/')) add(part);
    }
    for (const a of aliases || []) add(a);
    return [...out];
  }

  const CACHE = new WeakMap();
  function indexOf(cat = current()) {
    if (!cat) return null;
    if (CACHE.has(cat)) return CACHE.get(cat);
    const byId = new Map();
    const byKey = new Map();
    const byPage = new Map();
    for (const w of cat.words || []) {
      byId.set(w.id, w);
      const list = byPage.get(w.page) || [];
      list.push(w);
      byPage.set(w.page, list);
      for (const k of expandKeys(w.word, w.aliases)) {
        if (!byKey.has(k)) byKey.set(k, w);
        else {
          // Ưu tiên mục có ảnh cắt minh hoạ (cropId) hơn mục chưa có ảnh cắt
          const prev = byKey.get(k);
          if (!prev.cropId && w.cropId) byKey.set(k, w);
        }
      }
    }
    const pageNums = Object.keys(cat.pages || {}).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
    const built = { byId, byKey, byPage, pageNums };
    CACHE.set(cat, built);
    return built;
  }

  function hydrateWord(w, cat = current()) {
    if (!w || !cat) return null;
    const crop = w.cropId && cat.crops ? cat.crops[w.cropId] || null : null;
    const pageInfo = cat.pages ? cat.pages[String(w.page)] || null : null;
    return { ...w, crop, pageInfo };
  }

  /** Tra một từ tiếng Anh trong Từ điển Hình ảnh → entry kèm crop & pageInfo | null. */
  function findWord(word, cat = current()) {
    const idx = indexOf(cat);
    if (!idx) return null;
    const k = normKey(word);
    if (!k) return null;
    const tries = [k, k.replace(/-/g, ' '), k.replace(/\s+/g, '-')];
    // Dạng số nhiều / chia động từ đơn giản nếu không khớp nguyên mẫu
    if (k.length > 3 && k.endsWith('ies')) tries.push(`${k.slice(0, -3)}y`);
    if (k.length > 3 && k.endsWith('es')) tries.push(k.slice(0, -2));
    if (k.length > 2 && k.endsWith('s')) tries.push(k.slice(0, -1));
    if (k.length > 4 && k.endsWith('ed')) tries.push(k.slice(0, -2), k.slice(0, -1));
    if (k.length > 5 && k.endsWith('ing')) tries.push(k.slice(0, -3), `${k.slice(0, -3)}e`);
    for (const t of tries) {
      const hit = idx.byKey.get(t);
      if (hit) return hydrateWord(hit, cat);
    }
    return null;
  }

  function wordById(id, cat = current()) {
    const idx = indexOf(cat);
    if (!idx) return null;
    return hydrateWord(idx.byId.get(id), cat);
  }

  function stages(cat = current()) {
    return cat && Array.isArray(cat.stages) ? cat.stages : [];
  }

  function units(stage = 0, cat = current()) {
    if (!cat || !Array.isArray(cat.units)) return [];
    const st = Number(stage) || 0;
    return st ? cat.units.filter((u) => Number(u.stage) === st) : cat.units;
  }

  function page(pno, cat = current()) {
    const idx = indexOf(cat);
    if (!idx) return null;
    const n = Number(pno);
    const p = cat.pages[String(n)];
    if (!p) return null;
    const words = (idx.byPage.get(n) || []).map((w) => hydrateWord(w, cat));
    const crops = (p.cropIds || []).map((id) => cat.crops && cat.crops[id]).filter(Boolean);
    return { ...p, words, crops };
  }

  function firstPage(stage = 0, cat = current()) {
    const idx = indexOf(cat);
    if (!idx || !idx.pageNums.length) return null;
    const st = Number(stage) || 0;
    if (st) {
      const hit = idx.pageNums.find((n) => Number(cat.pages[String(n)]?.stage) === st);
      if (hit != null) return hit;
    }
    return idx.pageNums[0];
  }

  function neighbors(pno, cat = current()) {
    const idx = indexOf(cat);
    if (!idx) return { prev: null, next: null };
    const i = idx.pageNums.indexOf(Number(pno));
    if (i < 0) return { prev: null, next: null };
    return {
      prev: i > 0 ? idx.pageNums[i - 1] : null,
      next: i + 1 < idx.pageNums.length ? idx.pageNums[i + 1] : null,
    };
  }

  /** Tìm kiếm không dấu trên từ tiếng Anh, nghĩa tiếng Việt, ví dụ, ghi chú và tên Unit. */
  function search(query, { stage = 0, unit = '', limit = 60 } = {}, cat = current()) {
    if (!cat || !Array.isArray(cat.words)) return [];
    const st = Number(stage) || 0;
    const q = U.fold(query || '');
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const out = [];
    for (const w of cat.words) {
      if (st && Number(w.stage) !== st) continue;
      if (unit && String(w.unit) !== String(unit)) continue;
      if (tokens.length) {
        const hay = U.fold(`${w.word} ${(w.aliases || []).join(' ')} ${w.vi || ''} ${w.example || ''} ${w.note || ''} ${w.unitTitle || ''}`);
        if (!tokens.every((t) => hay.includes(t))) continue;
      }
      out.push(hydrateWord(w, cat));
      if (out.length >= limit) break;
    }
    return out;
  }

  function summary(cat = current()) {
    if (!cat) return null;
    const idx = indexOf(cat);
    return {
      totalPages: Number(cat.totalPages) || 281,
      // Trang đã Việt hoá trên tranh (localized !== false: catalog cũ không ghi cờ thì tính là có); Stage chỉ có từ ghi localized:false
      localizedPages: idx ? idx.pageNums.filter((n) => cat.pages[String(n)].localized !== false).length : 0,
      wordOnlyPages: idx ? idx.pageNums.filter((n) => cat.pages[String(n)].localized === false).length : 0,
      stagesCount: (cat.stages || []).length,
      unitsCount: (cat.units || []).length,
      wordsCount: (cat.words || []).length,
      cropsCount: Object.keys(cat.crops || {}).length,
    };
  }

  /**
   * Sách trong catalog. Mỗi Stage có thể ghi `book` (sách thứ hai chung thư mục, vd. "oxford" = The Oxford Picture
   * Dictionary song ngữ Anh–Việt); không ghi = 4800 Visual TOEIC. Nhãn hiển thị, dòng nguồn và tag thẻ FSRS lấy theo sách,
   * để từ Oxford không bị gắn nhãn 4800.
   */
  const BOOKS = {
    4800: { id: '4800', title: '4800 Visual TOEIC', fullTitle: '4800 Visual TOEIC Words', short: '4800', tag: '4800-toeic', unitWord: 'Unit' },
    oxford: { id: 'oxford', title: 'Oxford Picture Dictionary', fullTitle: 'The Oxford Picture Dictionary (Anh–Việt)', short: 'Oxford', tag: 'oxford-pd', unitWord: 'Chủ đề' },
  };

  function stageInfo(stage, cat = current()) {
    const n = Number(stage && typeof stage === 'object' ? stage.stage : stage) || 0;
    return (cat && Array.isArray(cat.stages) ? cat.stages.find((s) => Number(s.stage) === n) : null) || null;
  }

  /** Sách của một Stage, mục từ hay trang: số Stage hoặc đối tượng có .book / .stage. */
  function bookOf(x, cat = current()) {
    let id = x && typeof x === 'object' && x.book ? String(x.book) : '';
    if (!id) { const st = stageInfo(x, cat); id = (st && st.book) || '4800'; }
    return BOOKS[id] || { ...BOOKS[4800], id, title: id, fullTitle: id, short: id, tag: `sach-${id}` };
  }

  /** Các sách có trong catalog, theo thứ tự Stage. */
  function books(cat = current()) {
    const seen = new Map();
    for (const s of stages(cat)) { const b = bookOf(s, cat); if (!seen.has(b.id)) seen.set(b.id, b); }
    return [...seen.values()];
  }

  /** "Stage 03" (4800) hoặc tên ngắn của sách khác ("Oxford"); tên Stage của sách khác đã ghi số phần. */
  function stageLabel(stage, cat = current()) {
    const st = stageInfo(stage, cat);
    const b = bookOf(st || stage, cat);
    const n = Number(st ? st.stage : (stage && typeof stage === 'object' ? stage.stage : stage)) || 0;
    return b.id === '4800' ? `Stage ${String(n).padStart(2, '0')}` : b.short;
  }

  /** "Unit 012" (4800) hoặc "Chủ đề 28" (Oxford); '' khi không có unit. */
  function unitLabel(entry, cat = current()) {
    if (!entry || !entry.unit || entry.unit === 'test') return '';
    const b = bookOf(entry, cat);
    return `${b.unitWord} ${b.id === '4800' ? entry.unit : (Number(entry.unit) || entry.unit)}`;
  }

  /** Dòng nguồn ghi vào thẻ: "4800 Visual TOEIC · Unit 001 (Khu phố)" hoặc "Oxford Picture Dictionary · Chủ đề 28 (…)". */
  function sourceLine(entry, cat = current()) {
    const u = unitLabel(entry, cat);
    if (!u) return '';
    return `${bookOf(entry, cat).title} · ${u}${entry.unitTitle ? ` (${entry.unitTitle})` : ''}`;
  }

  /** Số trang in trong sách của một trang catalog (sách thứ hai đánh số trang catalog lệch xa trang sách). */
  function bookPageOf(pno, cat = current()) {
    const p = cat && cat.pages ? cat.pages[String(Number(pno))] : null;
    return p && p.bookPage != null ? p.bookPage : Number(pno) - 1;
  }

  const OCC = new WeakMap();
  /** Từ sạch để so (bỏ dấu sao đánh dấu của sách). */
  const plainWord = (w) => String(w || '').replace(/[★*]/g, '').replace(/\s+/g, ' ').trim();
  /**
   * Các mục KHÁC trong mọi sách trên máy là "cùng một từ" với entry theo luật chung TA.vocab.sameWord (từ, loại từ),
   * vd. trunk: cốp xe (Oxford tr.109), thân cây (tr.128), vòi voi (tr.135). Theo thứ tự trang; [] khi không có.
   */
  function occurrences(entry, cat = current()) {
    if (!entry || !cat || !TA.vocab || !TA.vocab.wordKey) return [];
    let byKey = OCC.get(cat);
    if (!byKey) {
      byKey = new Map();
      for (const w of cat.words || []) {
        const k = TA.vocab.wordKey(plainWord(w.word));
        if (!k) continue;
        if (!byKey.has(k)) byKey.set(k, []);
        byKey.get(k).push(w);
      }
      OCC.set(cat, byKey);
    }
    const me = { word: plainWord(entry.word), pos: entry.pos };
    const list = byKey.get(TA.vocab.wordKey(me.word)) || [];
    return list.filter((w) => w.id !== entry.id && TA.vocab.sameWord(me, { word: plainWord(w.word), pos: w.pos }));
  }

  /** Link mở thẳng tới đúng trang và chọn sẵn từ trong #/visual-dict. */
  function pageHref(entry) {
    if (!entry || !entry.page) return '#/visual-dict';
    const q = [`page=${encodeURIComponent(entry.page)}`];
    if (entry.id) q.push(`word=${encodeURIComponent(entry.id)}`);
    return `#/visual-dict?${q.join('&')}`;
  }

  TA.visualDict = {
    CATALOG_SRC,
    current,
    isLoaded,
    isUnavailable,
    ensure,
    reload,
    normKey,
    expandKeys,
    findWord,
    wordById,
    stages,
    units,
    page,
    firstPage,
    neighbors,
    search,
    summary,
    pageHref,
    BOOKS,
    bookOf,
    books,
    stageLabel,
    unitLabel,
    sourceLine,
    bookPageOf,
    occurrences,
    plainWord,
  };
})(window.TA);
