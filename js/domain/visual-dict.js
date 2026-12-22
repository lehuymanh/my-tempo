/**
 * Từ điển Hình ảnh "4800 Visual TOEIC Words" (docs/luu-tru/ke-hoach-v6.md §2).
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

  // ---------- Toạ độ trỏ ảnh (Oxford, v8-3) ----------
  /*
   * Mỗi mục từ có thể có (đều tuỳ chọn, catalog hiện nay chưa có thì mọi thứ dưới đây trả rỗng):
   *   marks: [{ x, y, page? }]      chấm tâm con số in trên tranh, x/y chuẩn hoá 0–1 theo ảnh trang (gốc trên trái)
   *   focus: { x, y, w, h, page? }  khung hình liên quan, chuẩn hoá 0–1; chỉ cắt bằng CSS lúc hiển thị, không thành tệp ảnh
   *   page: trang catalog khi số/hình nằm ở trang đối diện (chỉ nhận trang của từ hoặc ±1).
   * Luật làm sạch giống tools/lib/oxford-geo.mjs (bản Node cho công cụ dựng và kiểm): mục sai khuôn bị bỏ, không văng lỗi.
   */
  const GEO_EPS = 1e-6;
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  const in01 = (v) => v >= -GEO_EPS && v <= 1 + GEO_EPS;
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const r4 = (n) => Math.round(n * 10000) / 10000;
  function geoPage(o, wordPage) {
    if (o.page == null || o.page === '') return wordPage;
    const p = Number(o.page);
    return Number.isInteger(p) && Math.abs(p - wordPage) <= 1 ? p : null;
  }
  /** Một chấm số hợp lệ → { x, y, page? } | null. */
  function cleanMark(m, wordPage) {
    if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
    const x = num(m.x);
    const y = num(m.y);
    if (!in01(x) || !in01(y)) return null;
    const page = geoPage(m, wordPage);
    if (page == null) return null;
    const out = { x: r4(clamp01(x)), y: r4(clamp01(y)) };
    if (page !== wordPage) out.page = page;
    return out;
  }
  /** Khung vùng tranh hợp lệ → { x, y, w, h, page? } | null. */
  function cleanFocus(f, wordPage) {
    if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
    const x = num(f.x); const y = num(f.y); const w = num(f.w); const h = num(f.h);
    if (![x, y, w, h].every(Number.isFinite) || !(w > GEO_EPS) || !(h > GEO_EPS)) return null;
    if (!in01(x) || !in01(y) || x + w > 1 + GEO_EPS || y + h > 1 + GEO_EPS) return null;
    const page = geoPage(f, wordPage);
    if (page == null) return null;
    const out = { x: r4(clamp01(x)), y: r4(clamp01(y)), w: r4(w), h: r4(h) };
    if (page !== wordPage) out.page = page;
    return out;
  }
  function cleanMarks(list, wordPage) {
    return Array.isArray(list) ? list.map((m) => cleanMark(m, wordPage)).filter(Boolean) : [];
  }

  const CACHE = new WeakMap();
  function indexOf(cat = current()) {
    if (!cat) return null;
    if (CACHE.has(cat)) return CACHE.get(cat);
    const byId = new Map();
    const byKey = new Map();
    const byPage = new Map();
    const geo = new Map();        // id → { marks, focus } đã làm sạch (chỉ mục có toạ độ)
    const marksByPage = new Map(); // trang → [{ id, no, x, y, home }] (home = trang của từ)
    let geoDropped = 0;
    for (const w of cat.words || []) {
      byId.set(w.id, w);
      if (w.marks != null || w.focus != null) {
        const wp = Number(w.page);
        const marks = cleanMarks(w.marks, wp);
        const focus = w.focus != null ? cleanFocus(w.focus, wp) : null;
        geoDropped += (Array.isArray(w.marks) ? w.marks.length : (w.marks != null ? 1 : 0)) - marks.length + (w.focus != null && !focus ? 1 : 0);
        // Chấm của từ không có số trên tranh là chấm mồ côi: bỏ (oxford-check báo lỗi)
        const hasNo = w.no != null && String(w.no) !== '';
        if (!hasNo) geoDropped += marks.length + (focus ? 1 : 0);
        if (hasNo && (marks.length || focus)) {
          geo.set(w.id, { marks, focus });
          for (const m of marks) {
            const pg = m.page ?? wp;
            if (!marksByPage.has(pg)) marksByPage.set(pg, []);
            marksByPage.get(pg).push({ id: w.id, no: String(w.no), x: m.x, y: m.y, home: wp });
          }
        }
      }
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
    const built = { byId, byKey, byPage, pageNums, geo, marksByPage, geoDropped };
    CACHE.set(cat, built);
    return built;
  }

  function hydrateWord(w, cat = current()) {
    if (!w || !cat) return null;
    const crop = w.cropId && cat.crops ? cat.crops[w.cropId] || null : null;
    const pageInfo = cat.pages ? cat.pages[String(w.page)] || null : null;
    const idx = indexOf(cat);
    const g = idx && idx.geo.get(w.id);
    // marks/focus luôn là bản đã làm sạch: [] và null khi mục không có toạ độ hay toạ độ sai khuôn
    return { ...w, crop, pageInfo, marks: g ? g.marks : [], focus: g ? g.focus : null };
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
   * Dictionary, Second Edition, bản tiếng Anh); không ghi = 4800 Visual TOEIC. Nhãn hiển thị, dòng nguồn và tag thẻ FSRS
   * lấy theo sách, để từ Oxford không bị gắn nhãn 4800.
   */
  const BOOKS = {
    4800: { id: '4800', title: '4800 Visual TOEIC', fullTitle: '4800 Visual TOEIC Words', short: '4800', tag: '4800-toeic', unitWord: 'Unit' },
    oxford: { id: 'oxford', title: 'Oxford Picture Dictionary', fullTitle: 'The Oxford Picture Dictionary (Second Edition)', short: 'Oxford', tag: 'oxford-pd', unitWord: 'Chủ đề' },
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

  const PART_RE = /^\s*Phần\s+(\d+)\s*(?:·\s*)?/;
  /** Số Phần của Stage sách khác: trường `part`, không có thì đọc "Phần N" đầu tên Stage; null khi không rõ. */
  function partOf(st) {
    if (!st) return null;
    if (Number.isInteger(Number(st.part)) && Number(st.part) > 0) return Number(st.part);
    const m = PART_RE.exec(String(st.title || ''));
    return m ? Number(m[1]) : null;
  }

  /** "Stage 03" (4800) hoặc tên sách kèm Phần ("Oxford · Phần 2"), để 12 Phần của Oxford không cùng một tên. */
  function stageLabel(stage, cat = current()) {
    const st = stageInfo(stage, cat);
    const b = bookOf(st || stage, cat);
    const n = Number(st ? st.stage : (stage && typeof stage === 'object' ? stage.stage : stage)) || 0;
    if (b.id === '4800') return `Stage ${String(n).padStart(2, '0')}`;
    const part = partOf(st);
    return part ? `${b.short} · Phần ${part}` : b.short;
  }

  /** Tên đầy đủ của Stage: "Stage 03 · Tiếp thị…" hoặc "Oxford · Phần 2 · Nhà cửa" (không lặp "Phần 2"). */
  function stageName(stage, cat = current()) {
    const st = stageInfo(stage, cat);
    const label = stageLabel(stage, cat);
    const title = String((st && st.title) || '').trim();
    const rest = partOf(st) ? title.replace(PART_RE, '').trim() : title;
    return rest ? `${label} · ${rest}` : label;
  }

  /** Nhãn nút nhập bộ từ của một Stage: "Nhập Stage" (4800) hoặc "Nhập Phần" (sách chia theo Phần). */
  function importLabel(stage, cat = current()) {
    const st = stageInfo(stage, cat);
    return bookOf(st || stage, cat).id !== '4800' && partOf(st) ? 'Nhập Phần' : 'Nhập Stage';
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
    return sameWordEntries({ word: plainWord(entry.word), pos: entry.pos }, cat).filter((w) => w.id !== entry.id);
  }

  /** Mọi mục (thô, chưa hydrate) là "cùng một từ" với { word, pos } theo TA.vocab.sameWord, theo thứ tự sách. */
  function sameWordEntries(me, cat = current()) {
    if (!me || !cat || !TA.vocab || !TA.vocab.wordKey) return [];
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
    const list = byKey.get(TA.vocab.wordKey(plainWord(me.word))) || [];
    return list.filter((w) => TA.vocab.sameWord(me, { word: plainWord(w.word), pos: w.pos }));
  }

  /** Chấm số trên trang `pno`: của từ trên trang này và của từ trang đối diện chấm sang đây. [{ id, no, x, y, home }]. */
  function marksOn(pno, cat = current()) {
    const idx = indexOf(cat);
    return idx ? (idx.marksByPage.get(Number(pno)) || []).slice() : [];
  }

  /** Số chấm/vùng bị bỏ vì sai khuôn hay mồ côi (0 khi catalog sạch hoặc chưa có toạ độ). */
  function geoDropped(cat = current()) {
    const idx = indexOf(cat);
    return idx ? idx.geoDropped : 0;
  }

  /**
   * Khung nhìn nhỏ quanh vùng tranh của một mục (thẻ ôn, ô chi tiết): cắt ảnh trang gốc bằng CSS, không tạo tệp ảnh.
   * Có `focus` thì nới khung ra mỗi bên `margin` lần cỡ vùng; chỉ có chấm số thì lấy một ô quanh chấm; `label: true` mà chưa có
   * cả hai thì lấy ô quanh khung chữ đã đo (`bbox`: từ đầu mục 4800, nhãn in Oxford), `kind: 'label'`. Không có gì → null.
   * Trả { page, src, w, h, view, box, ring, aspect }: view là phần trang được hiện (0–1 theo trang), box/ring là toạ độ
   * vùng/chấm tính theo khung nhìn (0–1) để vẽ viền; aspect = tỉ lệ rộng/cao của khung nhìn theo điểm ảnh thật; kind = 'picture' | 'label'.
   */
  function focusView(entry, { margin = 0.35, cat = current(), label = false } = {}) {
    if (!entry || !cat || !cat.pages) return null;
    const idx = indexOf(cat);
    const g = idx && idx.geo.get(entry.id);
    const home = Number(entry.page);
    // label: chưa có chấm số/vùng hình thì lấy khung chữ đã đo trên trang (từ đầu mục 4800, nhãn in của Oxford)
    const bb = label && Array.isArray(entry.bbox) && entry.bbox.length === 4 && entry.bbox.every(Number.isFinite) ? entry.bbox : null;
    let page;
    let box = null;
    let mark = null;
    let kind = 'picture';
    if (g && g.focus) {
      page = g.focus.page ?? home;
      box = g.focus;
      mark = g.marks.find((m) => (m.page ?? home) === page) || null;
    } else if (g && g.marks.length) {
      mark = g.marks.find((m) => (m.page ?? home) === home) || g.marks[0];
      page = mark.page ?? home;
    } else if (bb) {
      page = home;
      box = { x: bb[0], y: bb[1], w: bb[2], h: bb[3] };
      kind = 'label';
    } else return null;
    const info = cat.pages[String(page)];
    if (!info) return null;
    const W = Number(info.w) || 1165;
    const H = Number(info.h) || 1654;
    const area = box || { x: mark.x, y: mark.y, w: 0, h: 0 };
    const vw = Math.min(1, Math.max(area.w * (1 + 2 * margin), 0.24));
    const vh = Math.min(1, Math.max(area.h * (1 + 2 * margin), 0.17));
    const vx = Math.min(Math.max(0, area.x + area.w / 2 - vw / 2), 1 - vw);
    const vy = Math.min(Math.max(0, area.y + area.h / 2 - vh / 2), 1 - vh);
    const rel = (x, y) => ({ x: r4((x - vx) / vw), y: r4((y - vy) / vh) });
    return {
      page,
      src: info.origSrc,
      w: W,
      h: H,
      view: { x: r4(vx), y: r4(vy), w: r4(vw), h: r4(vh) },
      box: box ? { ...rel(box.x, box.y), w: r4(box.w / vw), h: r4(box.h / vh) } : null,
      ring: mark ? rel(mark.x, mark.y) : null,
      aspect: r4((vw * W) / (vh * H)),
      kind,
    };
  }

  /**
   * Chỗ cần tô sáng của một mục trên trang `pno` (mặc định trang của mục): { label, picture, marks } hoặc null khi không có gì.
   *  - label: ô chữ in trên trang [x, y, w, h] (bbox, chỉ khi `pno` là trang của mục)
   *  - picture: { x, y, w, h } vùng hình: `focus` (Oxford) trên trang này, không thì khung tranh cắt của 4800 (crop.box)
   *  - marks: [{ x, y }] chấm số của mục nằm trên trang này
   * Toạ độ 0–1 theo trang; mục chưa có toạ độ thì null (ứng dụng ghi rõ "chưa đánh dấu trên tranh").
   */
  function spotOf(entry, pno, cat = current()) {
    if (!entry || !cat) return null;
    const home = Number(entry.page);
    const p = pno == null ? home : Number(pno);
    const idx = indexOf(cat);
    const g = idx && idx.geo.get(entry.id);
    const box = (b) => (Array.isArray(b) && b.length === 4 && b.every((v) => Number.isFinite(v)) && b[2] > 0 && b[3] > 0 ? b.map(r4) : null);
    const label = p === home ? box(entry.bbox) : null;
    let picture = null;
    if (g && g.focus && (g.focus.page ?? home) === p) picture = { x: g.focus.x, y: g.focus.y, w: g.focus.w, h: g.focus.h };
    else if (p === home && entry.cropId && cat.crops && cat.crops[entry.cropId]) {
      const b = box(cat.crops[entry.cropId].box);
      if (b) picture = { x: b[0], y: b[1], w: b[2], h: b[3] };
    }
    const marks = g ? g.marks.filter((m) => (m.page ?? home) === p).map((m) => ({ x: m.x, y: m.y })) : [];
    if (!label && !picture && !marks.length) return null;
    return { label, picture, marks };
  }

  const pad2 = (n) => String(n).padStart(2, '0');
  const hasVisual = (w, idx) => !!(w && (w.cropId || (idx && idx.geo.has(w.id))));
  /**
   * Mục sách đúng nguồn của một thẻ ôn, để mặt sau hiện đúng hình và đúng tên sách:
   *  1. thẻ ghi `vdRefs` (id mục đã tạo hay bổ sung nghĩa cho thẻ): mục đầu có hình, không thì mục đầu;
   *  2. thẻ cũ chưa ghi: trong các mục cùng từ (luật sameWord: từ + loại từ) chọn mục khớp nhãn sách (oxford-pd,
   *     4800-toeic), nhãn Stage, dòng nguồn trong ghi chú và nghĩa của thẻ; hoà thì mục có hình, rồi theo thứ tự sách;
   *  3. không có mục cùng từ: như trước, tra theo chính tả (findWord, có dạng số nhiều, chia động từ).
   */
  function entryForCard(card, cat = current()) {
    const idx = indexOf(cat);
    if (!idx || !card) return null;
    // Mã mục chỉ đáng tin khi từ ở mục đó khớp chữ với thẻ: nhập bản sách mới (vd. Oxford 1998 → 2e, đánh số lại trang)
    // thì cùng mã có thể là từ khác; khi đó bỏ mã cũ, tra theo chữ như thẻ chưa có vdRefs.
    const fits = (w) => {
      if (!TA.vocab || !TA.vocab.sameWord || !TA.vocab.wordKey) return true;
      const ew = plainWord(w.word);
      if (TA.vocab.sameWord({ word: card.word, pos: card.pos }, { word: ew, pos: w.pos })) return true;
      const k = TA.vocab.wordKey(card.word);
      return !!k && ew.split(/\s*\/\s*/).some((p) => TA.vocab.wordKey(p) === k);
    };
    const refs = (Array.isArray(card.vdRefs) ? card.vdRefs : []).map((id) => idx.byId.get(id)).filter((w) => w && fits(w));
    if (refs.length) return hydrateWord(refs.find((w) => hasVisual(w, idx)) || refs[0], cat);
    const word = plainWord(card.word);
    if (!word) return null;
    const cands = TA.vocab && TA.vocab.sameWord ? sameWordEntries({ word, pos: card.pos }, cat) : [];
    if (!cands.length) return findWord(word, cat);
    const tags = new Set(Array.isArray(card.tags) ? card.tags : []);
    const note = String(card.note || '');
    const score = (w) => {
      let n = 0;
      if (tags.has(bookOf(w, cat).tag)) n += 4;
      if (tags.has(`stage-${pad2(w.stage)}`) || tags.has(`sach-s${pad2(w.stage)}`)) n += 2;
      const src = sourceLine(w, cat);
      if (src && note.includes(src)) n += 3;
      if (w.vi && TA.vocab.hasSense && TA.vocab.hasSense(card, w.vi)) n += 2;
      if (hasVisual(w, idx)) n += 0.5;
      return n;
    };
    let best = null;
    let bestScore = -1;
    for (const w of cands) { const n = score(w); if (n > bestScore) { best = w; bestScore = n; } }
    return hydrateWord(best, cat);
  }

  /** Đổi điểm bấm trên ảnh (toạ độ màn hình) sang toạ độ chuẩn hoá 0–1, 4 chữ số; ngoài ảnh → null. */
  function toNorm(clientX, clientY, rect) {
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null;
    const x = (clientX - rect.left) / rect.width;
    const y = (clientY - rect.top) / rect.height;
    if (x < 0 || y < 0 || x > 1 || y > 1) return null;
    return { x: r4(x), y: r4(y) };
  }

  /** Khung chữ nhật chuẩn hoá từ hai góc kéo chuột (thứ tự bất kỳ). */
  function rectFrom(a, b) {
    if (!a || !b) return null;
    const x = Math.min(a.x, b.x); const y = Math.min(a.y, b.y);
    const w = Math.abs(a.x - b.x); const h = Math.abs(a.y - b.y);
    return w > 0.002 && h > 0.002 ? { x: r4(x), y: r4(y), w: r4(w), h: r4(h) } : null;
  }

  /**
   * Đoạn JSON cho bản chép trang work/oxford/trang/bNNN.json (công cụ lấy toạ độ, chỉ để chép tay; không lưu đâu cả).
   * marks/focus mang `bookPage` (trang in) khi nằm ở trang khác trang của từ. entry: { no, word, bookPage }.
   */
  function geoSnippet(entry, { marks = [], focus = null } = {}) {
    const home = entry && entry.bookPage != null ? Number(entry.bookPage) : null;
    const ref = (o) => {
      const out = { ...o };
      delete out.bookPage;
      if (o.bookPage != null && Number(o.bookPage) !== home) out.bookPage = Number(o.bookPage);
      return out;
    };
    const obj = {};
    if (entry && entry.no != null) obj.no = String(entry.no);
    if (entry && entry.word) obj.word = String(entry.word);
    if (marks.length) obj.marks = marks.map(ref);
    if (focus) obj.focus = ref(focus);
    return JSON.stringify(obj);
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
    stageName,
    importLabel,
    partOf,
    unitLabel,
    sourceLine,
    bookPageOf,
    occurrences,
    plainWord,
    cleanMark,
    cleanFocus,
    marksOn,
    geoDropped,
    focusView,
    spotOf,
    entryForCard,
    toNorm,
    rectFrom,
    geoSnippet,
  };
})(window.TA);
