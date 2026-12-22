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
   *  - target: { x, y, w, h } đúng vật của từ trong tranh 4800 có nhiều từ (tuỳ chọn): cả cảnh vẫn sáng, đường nối chỉ vào vật này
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
    const target = picture && p === home && entry.target ? cleanFocus(entry.target, home) : null;
    return { label, picture, marks, ...(target ? { target } : {}) };
  }

  // ---------- Viền từ đang chọn và đường nối tới hình ----------
  const asRect = (b) => (Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) && b[2] > 0 && b[3] > 0 ? { x: b[0], y: b[1], w: b[2], h: b[3] } : null);
  const overlapOf = (a, b) => {
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 1e-9 && h > 1e-9 ? { w, h, area: w * h } : null;
  };
  const pageSize = (pageData) => ({ W: Number(pageData && pageData.w) || 1165, H: Number(pageData && pageData.h) || 1654 });
  /** Ô chữ và ô nghĩa của mọi từ khác trên trang. */
  const otherText = (entry, pageData) => ((pageData && pageData.words) || []).filter((w) => w.id !== entry.id)
    .flatMap((w) => [asRect(w.bbox), asRect(w.meaningBbox)]).filter(Boolean);

  /**
   * Viền của từ đang chọn: [{ x, y, w, h }] (0–1 theo trang). Từ và nghĩa nằm chung MỘT viền; viền chung mà chạm từ khác,
   * hoặc nghĩa ở xa (cột nghĩa của bảng), thì tách hai viền rời nhau. Viền không bao giờ đè lên từ hay nghĩa của mục khác.
   */
  function labelFrames(entry, pageData) {
    const label = entry && asRect(entry.bbox);
    if (!label) return [];
    const { W, H } = pageSize(pageData);
    const mean = asRect(entry.meaningBbox);
    const others = otherText(entry, pageData);
    const grow = (r) => {
      const x = Math.max(0, r.x - 3 / W), y = Math.max(0, r.y - 3 / H);
      return { x, y, w: Math.min(1, r.x + r.w + 3 / W) - x, h: Math.min(1, r.y + r.h + 3 / H) - y };
    };
    // Cắt bớt phần chồng lên ô khác theo chiều lấn ít nhất
    const cut = (r, list) => list.reduce((a, o) => {
      const v = overlapOf(a, o);
      if (!v || v.w >= a.w * 0.6 && v.h >= a.h * 0.6) return a;
      if (v.h / a.h <= v.w / a.w) return o.y + o.h / 2 > a.y + a.h / 2 ? { ...a, h: o.y - a.y } : { ...a, y: o.y + o.h, h: a.y + a.h - o.y - o.h };
      return o.x + o.w / 2 > a.x + a.w / 2 ? { ...a, w: o.x - a.x } : { ...a, x: o.x + o.w, w: a.x + a.w - o.x - o.w };
    }, r);
    const round = (r) => ({ x: r4(r.x), y: r4(r.y), w: r4(r.w), h: r4(r.h) });
    if (!mean) return [round(cut(grow(label), others))];
    const x = Math.min(label.x, mean.x), y = Math.min(label.y, mean.y);
    const both = { x, y, w: Math.max(label.x + label.w, mean.x + mean.w) - x, h: Math.max(label.y + label.h, mean.y + mean.h) - y };
    const gapX = Math.max(mean.x - label.x - label.w, label.x - mean.x - mean.w), gapY = Math.max(mean.y - label.y - label.h, label.y - mean.y - mean.h);
    const area = (a, o) => { const v = overlapOf(a, o); return v ? v.area : 0; };
    const swallows = others.some((o) => (area(both, o) - area(label, o) - area(mean, o)) * W * H > 12);
    if (gapX * W <= 40 && gapY * H <= 20 && !swallows) return [round(cut(grow(both), others))];
    const a = cut(grow(label), others);
    // Hai viền rời nhau thật: chừa 2px quanh viền của từ
    const b = cut(grow(mean), [...others, { x: a.x - 2 / W, y: a.y - 2 / H, w: a.w + 4 / W, h: a.h + 4 / H }]);
    return [a, b].filter((r) => r.w > 0 && r.h > 0).map(round);
  }

  /** Khoảng ngang { l, r } mà ô nghĩa của mục được nới tới khi chữ dài: dừng cách từ, nghĩa bên cạnh cùng hàng 3px. */
  function meaningRoom(entry, pageData) {
    const m = asRect(entry && entry.meaningBbox);
    if (!m) return null;
    const { W } = pageSize(pageData);
    const mid = m.x + m.w / 2;
    // Nghĩa sát dưới nhãn thì viền ôm cả hai hàng: xét cả từ bên cạnh hàng nhãn
    const b = asRect(entry.bbox);
    const y = b && m.y >= b.y && m.y - b.y - b.h < 0.012 && m.x < b.x + b.w + 0.04 && b.x < m.x + m.w ? b.y : m.y;
    let l = 0, r = 1;
    for (const o of otherText(entry, pageData)) {
      if (Math.min(o.y + o.h, m.y + m.h) - Math.max(o.y, y) <= 0.0015) continue;
      if (o.x + o.w / 2 < mid) l = Math.max(l, o.x + o.w + 3 / W); else r = Math.min(r, o.x - 3 / W);
    }
    // Từ của chính mục nằm cạnh nghĩa (cùng hàng): cũng không nới đè lên, chừa 6px cho hai viền rời nhau
    if (b && Math.min(b.y + b.h, m.y + m.h) - Math.max(b.y, m.y) > 0.0015) {
      if (b.x + b.w <= m.x + 0.002) l = Math.max(l, b.x + b.w + 6 / W);
      else if (b.x >= m.x + m.w - 0.002) r = Math.min(r, b.x - 6 / W);
    }
    return { l: r4(Math.min(l, m.x)), r: r4(Math.max(r, m.x + m.w)) };
  }

  /**
   * Đường nối vuông góc (elbow connector) từ viền của từ tới mép vùng hình: { points: [{ x, y }…] } hoặc null.
   * Chỉ có đoạn ngang, dọc; điểm cuối nằm sát ngoài mép hình (đầu mũi tên). Tìm đường ngắn nhất, ít khúc gập nhất trên lưới các khe
   * trống; không bao giờ cắt chữ, nghĩa, thẻ tên hay con số in trên tranh. Hình của từ khác (đang được làm tối) thì né khi vòng gần,
   * đi thẳng qua khi phải vòng xa. Không có lối nào (tối đa 4 khúc) thì không vẽ.
   */
  function connectorOf(spot, entry, pageData) {
    if (!spot || !entry || !(spot.picture || (spot.marks && spot.marks.length))) return null;
    const frames = labelFrames(entry, pageData);
    if (!frames.length) return null;
    const { W, H } = pageSize(pageData);
    const PAD = 4, STUB = 11, BEND = 60, MAX_BENDS = 4, OVER_ART = 1.8;
    const px = (r) => ({ l: r.x * W, t: r.y * H, r: (r.x + r.w) * W, b: (r.y + r.h) * H });
    const m0 = spot.marks && spot.marks[0];
    const pic = spot.target || spot.picture || { x: m0.x - 16 / W, y: m0.y - 16 / H, w: 32 / W, h: 32 / H };
    if (frames.some((f) => overlapOf(f, pic))) return null;
    const P = px(pic);
    const F = frames.map(px);

    // Vật cản cứng: chữ, nghĩa, con số của từ khác, thẻ tên trên khung hình. Vật cản mềm (đi qua thì tính đường dài gấp OVER_ART):
    // hình của từ khác, trừ hình trùng/ôm vùng đang nối và hình mà ô từ in ngay trên đó
    const own = Number(pageData && pageData.page);
    const art = [];
    for (const w of (pageData && pageData.words) || []) {
      if (w.id === entry.id) continue;
      if (w.focus && Number(w.focus.page ?? w.page) === own) art.push(w.focus);
      else if (spot.target && w.target) { const t = cleanFocus(w.target, own); if (t) art.push(t); }
    }
    for (const c of (pageData && pageData.crops) || []) { const b = asRect(c && c.box); if (b) art.push(b); }
    const freeArt = art.filter((a) => {
      const v = overlapOf(a, pic);
      return !(v && v.area > Math.min(pic.w * pic.h, a.w * a.h) * 0.5) && !frames.some((f) => overlapOf(a, f));
    });
    const box = spot.picture && px(spot.picture);
    const tag = box ? [{ l: box.l, t: box.t - 24, r: box.l + Math.min(220, 16 + 8 * plainWord(entry.word).length), b: box.t }] : [];
    const nums = ((pageData && pageData.words) || []).filter((w) => w.id !== entry.id).flatMap((w) => (w.marks || []).filter((m) => Number(m.page ?? w.page) === own))
      .map((m) => ({ l: m.x * W - 14, t: m.y * H - 14, r: m.x * W + 14, b: m.y * H + 14 }));
    const pad = (r) => ({ l: r.l - PAD, t: r.t - PAD, r: r.r + PAD, b: r.b + PAD });
    const block = [...F, P, ...otherText(entry, pageData).map(px), ...nums, ...tag].map(pad);
    const soft = freeArt.map(px).map(pad);
    const inside = (x, y) => x < 2 || y < 2 || x > W - 2 || y > H - 2 || block.some((r) => x > r.l && x < r.r && y > r.t && y < r.b);

    // Cổng ra (viền từ) và cổng vào (mép hình): điểm trên mép, điểm chờ cách mép STUB, hướng 0 phải, 1 xuống, 2 trái, 3 lên
    const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const ports = (r, ys, xs, gap) => [...ys.map((y) => [r.r + gap, y, 0]), ...ys.map((y) => [r.l - gap, y, 2]), ...xs.map((x) => [x, r.b + gap, 1]), ...xs.map((x) => [x, r.t - gap, 3])]
      .map(([x, y, d]) => ({ x, y, d, sx: x + DIR[d][0] * STUB, sy: y + DIR[d][1] * STUB })).filter((p) => !inside(p.sx, p.sy));
    const mid = (a, b) => (a + b) / 2;
    const starts = F.flatMap((f) => ports(f, [mid(f.t, f.b)], [mid(f.l, f.r)], 0));
    const fy = mid(F[0].t, F[0].b), fx = mid(F[0].l, F[0].r), pw = P.r - P.l, ph = P.b - P.t;
    const ends = ports(P, [clamp(fy, P.t + ph * 0.15, P.b - ph * 0.15), mid(P.t, P.b)], [clamp(fx, P.l + pw * 0.15, P.r - pw * 0.15), mid(P.l, P.r)], 2);
    if (!starts.length || !ends.length) return null;

    // Lưới: toạ độ các cổng, mép vật cản và giữa các khe
    const lines = (keep, edges, max) => {
      const out = [...new Set(keep)].sort((a, b) => a - b);
      const s = [...new Set(edges.filter((v) => v > 2 && v < max - 2))].sort((a, b) => a - b);
      const all = s.flatMap((v, i) => (i && v - s[i - 1] > 10 ? [mid(s[i - 1], v), v] : [v]));
      for (const v of all) if (!out.some((o) => Math.abs(o - v) < 3)) out.push(v);
      return out.sort((a, b) => a - b);
    };
    const gates = [...starts, ...ends];
    const X = lines(gates.map((g) => g.sx), [...block, ...soft].flatMap((r) => [r.l, r.r]), W);
    const Y = lines(gates.map((g) => g.sy), [...block, ...soft].flatMap((r) => [r.t, r.b]), H);
    const weight = (x, y) => (soft.some((r) => x > r.l && x < r.r && y > r.t && y < r.b) ? OVER_ART : 1);
    const nx = X.length, ny = Y.length;
    const openH = new Uint8Array(nx * ny), openV = new Uint8Array(nx * ny);   // đoạn tới nút kế bên phải / bên dưới có trống không
    for (let j = 0; j < ny; j++) {
      const row = block.filter((r) => Y[j] > r.t && Y[j] < r.b);
      for (let i = 0; i + 1 < nx; i++) openH[j * nx + i] = row.some((r) => X[i + 1] > r.l && X[i] < r.r) ? 0 : 1;
    }
    for (let i = 0; i < nx; i++) {
      const col = block.filter((r) => X[i] > r.l && X[i] < r.r);
      for (let j = 0; j + 1 < ny; j++) openV[j * nx + i] = col.some((r) => Y[j + 1] > r.t && Y[j] < r.b) ? 0 : 1;
    }

    // Dijkstra trên (nút, hướng): giá = độ dài + BEND mỗi khúc gập
    const node = (x, y) => Y.indexOf(y) * nx + X.indexOf(x);
    const cost = new Float64Array(nx * ny * 4).fill(Infinity), from = new Int32Array(nx * ny * 4).fill(-1), bends = new Uint8Array(nx * ny * 4);
    const heap = [];
    const push = (c, k) => { let i = heap.push([c, k]) - 1; while (i) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; } };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) { heap[0] = last; for (let i = 0; ;) { const l = 2 * i + 1; if (l >= heap.length) break; const m = l + 1 < heap.length && heap[l + 1][0] < heap[l][0] ? l + 1 : l; if (heap[i][0] <= heap[m][0]) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } }
      return top;
    };
    const root = new Map(), goal = new Map();
    for (const s of starts) { const k = node(s.sx, s.sy) * 4 + s.d; if (cost[k]) { cost[k] = 0; root.set(k, s); push(0, k); } }
    for (const e of ends) goal.set(node(e.sx, e.sy) * 4 + ((e.d + 2) % 4), e);   // đi vào hình: ngược hướng cổng
    let found = -1;
    while (heap.length) {
      const [c, k] = pop();
      if (c > cost[k]) continue;
      if (goal.has(k)) { found = k; break; }
      const n = k >> 2, d = k & 3, i = n % nx, j = (n - i) / nx;
      for (let t = 0; t < 4; t++) {
        if (t === (d + 2) % 4) continue;
        const turn = t !== d;
        if (turn && bends[k] >= MAX_BENDS) continue;
        let m = n, step = 0;
        if (!turn) {
          if (d === 0) { if (i + 1 >= nx || !openH[n]) continue; m = n + 1; step = (X[i + 1] - X[i]) * weight(mid(X[i], X[i + 1]), Y[j]); }
          else if (d === 2) { if (!i || !openH[n - 1]) continue; m = n - 1; step = (X[i] - X[i - 1]) * weight(mid(X[i], X[i - 1]), Y[j]); }
          else if (d === 1) { if (j + 1 >= ny || !openV[n]) continue; m = n + nx; step = (Y[j + 1] - Y[j]) * weight(X[i], mid(Y[j], Y[j + 1])); }
          else { if (!j || !openV[n - nx]) continue; m = n - nx; step = (Y[j] - Y[j - 1]) * weight(X[i], mid(Y[j], Y[j - 1])); }
        }
        const q = m * 4 + t, v = c + step + (turn ? BEND : 0);
        if (v < cost[q] - 1e-6) { cost[q] = v; from[q] = k; bends[q] = bends[k] + (turn ? 1 : 0); push(v, q); }
      }
    }
    if (found < 0) return null;
    const pts = [];
    let k = found;
    for (; from[k] >= 0; k = from[k]) { const n = k >> 2; pts.push([X[n % nx], Y[Math.floor(n / nx)]]); }
    const n0 = k >> 2, s0 = root.get(k), e0 = goal.get(found);
    pts.push([X[n0 % nx], Y[Math.floor(n0 / nx)]], [s0.x, s0.y]);
    pts.reverse();
    pts.push([e0.x, e0.y]);
    // Bỏ điểm trùng và điểm nằm giữa đoạn thẳng
    const out = [];
    for (const p of pts) {
      const a = out[out.length - 1], z = out[out.length - 2];
      if (a && Math.abs(a[0] - p[0]) < 0.01 && Math.abs(a[1] - p[1]) < 0.01) continue;
      if (z && ((Math.abs(z[0] - a[0]) < 0.01 && Math.abs(a[0] - p[0]) < 0.01) || (Math.abs(z[1] - a[1]) < 0.01 && Math.abs(a[1] - p[1]) < 0.01))) out.pop();
      out.push(p);
    }
    return { points: out.map(([x, y]) => ({ x: x / W, y: y / H })) };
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
    labelFrames,
    meaningRoom,
    connectorOf,
    entryForCard,
    toNorm,
    rectFrom,
    geoSnippet,
  };
})(window.TA);
