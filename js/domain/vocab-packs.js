/**
 * Bộ từ theo sách của người học: dựng từ dữ liệu sách tự có trên máy (TA.visualDict), không đi kèm Nhịp.
 * Nhịp không phát hành danh sách từ nào trích từ sách (docs/ke-hoach.md, mục "Không làm").
 * Dữ liệu tĩnh không gọi mạng; IPA trống được bổ sung từ lõi `data/tu-dien-loi.js` (TA.dict).
 */
(function (TA) {
  'use strict';

  const U = TA.util;

  // ---------- Bộ từ theo sách của người học (dữ liệu cục bộ của TA.visualDict, không đi kèm Nhịp) ----------
  const BOOK_PREFIX = 'sach-s';
  const BOOK_SOURCE_LABEL = 'Dữ liệu sách bạn tự dựng trên máy (tai-lieu/visual-toeic), không đi kèm Nhịp';
  const pad2 = (n) => String(n).padStart(2, '0');
  const bookIdOf = (stage) => `${BOOK_PREFIX}${pad2(stage)}`;
  const isBookId = (id) => typeof id === 'string' && id.startsWith(BOOK_PREFIX);

  const VD = () => (TA.visualDict && typeof TA.visualDict.current === 'function' ? TA.visualDict.current() : null);
  // Nhãn theo sách (4800 Visual TOEIC, Oxford Picture Dictionary…) do TA.visualDict quyết; thiếu module thì giữ nhãn 4800 cũ
  const VDX = () => (TA.visualDict && typeof TA.visualDict.bookOf === 'function' ? TA.visualDict : null);
  const stageLabelOf = (st, cat) => (VDX() ? VDX().stageLabel(st, cat) : `Stage ${pad2(st)}`);
  // Tên đầy đủ ("Oxford · Phần 2 · Nhà cửa") và nhãn nút ("Nhập Phần"); module cũ thiếu hàm thì giữ cách cũ
  const stageNameOf = (st, cat, title) => (VDX() && VDX().stageName ? VDX().stageName(st, cat) : `${stageLabelOf(st, cat)}${title ? ` · ${title}` : ''}`);
  const importLabelOf = (st, cat) => (VDX() && VDX().importLabel ? VDX().importLabel(st, cat) : 'Nhập Stage');
  const bookTagOf = (w, cat) => (VDX() ? VDX().bookOf(w, cat).tag : '4800-toeic');
  const sourceOf = (w, cat) => (VDX() ? VDX().sourceLine(w, cat) : (w.unit ? `4800 Visual TOEIC · Unit ${w.unit}${w.unitTitle ? ` (${w.unitTitle})` : ''}` : ''));
  const unitOf = (w, cat) => (VDX() ? VDX().unitLabel(w, cat) : (w.unit ? `Unit ${w.unit}` : ''));

  /** Các mục { word, pos } không trùng nhau theo luật sameWord (giữ mục đầu). */
  function uniqueOf(items) {
    const idx = TA.vocab.wordIndex([]);
    const out = [];
    for (const it of items) {
      if (idx.has(it.word, it.pos)) continue;
      idx.add(it);
      out.push(it);
    }
    return out;
  }

  // Mục từ sách theo Stage, dựng một lượt cho mỗi catalog (catalog nạp xong không đổi nữa)
  const BOOK_CACHE = new WeakMap();
  function bookIndex(cat) {
    if (!cat || !Array.isArray(cat.words)) return null;
    if (BOOK_CACHE.has(cat)) return BOOK_CACHE.get(cat);
    const byStage = new Map();
    for (const w of cat.words) {
      const st = Number(w && w.stage);
      if (!Number.isFinite(st) || st <= 0) continue;
      const word = String(w.word || '').replace(/[★*]/g, '').replace(/\s+/g, ' ').trim();
      if (!word) continue;
      if (!byStage.has(st)) byStage.set(st, []);
      byStage.get(st).push({ ...w, word, pos: TA.vocab.normPos(w.pos) });
    }
    const metaByStage = new Map();
    for (const s of Array.isArray(cat.stages) ? cat.stages : []) metaByStage.set(Number(s.stage), s);
    const stages = [...byStage.keys()].sort((a, b) => a - b);
    // Số từ DUY NHẤT mỗi Stage (cùng luật sameWord với stats / nhập): hai mục trùng trong một Stage chỉ nhập thành một thẻ
    const uniqueByStage = new Map();
    for (const [st, ws] of byStage) uniqueByStage.set(st, uniqueOf(ws));
    const built = { byStage, uniqueByStage, metaByStage, stages };
    BOOK_CACHE.set(cat, built);
    return built;
  }

  /** Các bộ theo sách (mỗi Stage có từ trong catalog một bộ; số Stage tuỳ catalog); [] khi chưa có dữ liệu sách. */
  function bookList(cat = VD()) {
    const idx = bookIndex(cat);
    if (!idx) return [];
    return idx.stages.map((st) => {
      const meta = idx.metaByStage.get(st) || {};
      return {
        id: bookIdOf(st),
        stage: st,
        kind: 'book',
        title: stageNameOf(st, cat, meta.title),
        label: stageLabelOf(st, cat),          // tên ngắn riêng từng bộ ("Stage 03", "Oxford · Phần 2") cho câu thông báo
        importLabel: importLabelOf(st, cat),
        subtitle: meta.subtitle || '',
        count: idx.uniqueByStage.get(st).length,
        source: BOOK_SOURCE_LABEL,
      };
    });
  }

  function bookWords(id, cat = VD()) {
    const idx = bookIndex(cat);
    const m = isBookId(id) ? /^sach-s(\d+)$/.exec(id) : null;
    return idx && m ? idx.byStage.get(Number(m[1])) || null : null;
  }

  /** Các mục { word, pos } DUY NHẤT (luật sameWord) của một bộ; [] khi không có bộ. */
  function wordsOf(id, cat) {
    const bw = bookWords(id, cat);
    return bw ? uniqueOf(bw) : [];
  }

  function stats(state, id, cat) {
    const words = wordsOf(id, cat);
    if (!words.length) return { total: 0, existing: 0, remaining: 0 };
    const have = TA.vocab.wordIndex(state && Array.isArray(state.vocab) ? state.vocab : []);
    let existing = 0;
    for (const w of words) if (have.has(w.word, w.pos)) existing += 1;
    return { total: words.length, existing, remaining: words.length - existing };
  }

  /** Giọng IPA chính theo cài đặt phát âm: uk → Anh; au → Anh (không đọc /r/ cuối âm, gần Anh hơn Mỹ); us, ca, rotate → Mỹ. */
  function accentOf(setting) {
    return setting === 'uk' || setting === 'au' ? 'uk' : 'us';
  }

  /**
   * Chuẩn bị danh sách thẻ từ một bộ (id 'sach-sNN'), mỗi thẻ mang `packId`.
   * - Dùng nguyên các ô của sách (nghĩa, từ loại, IPA, ví dụ, cụm từ đi kèm); IPA trống thì lấy từ lõi.
   *   Không nhét khối `dict` vào từng thẻ (hàng nghìn thẻ sẽ phình bộ nhớ trình duyệt): "Tra từ điển" vẫn tra được khi cần.
   *   Bản dịch câu ví dụ và ghi chú đi vào ô "Ghi chú" (thẻ chưa có ô riêng), như nút "Thêm vào sổ" ở Từ điển Hình ảnh.
   * 0 gọi mạng.
   */
  function materialize(id, { core, accent = 'us', cat } = {}) {
    const D = TA.dict || null;
    const dictCore = core || (D && D.current()) || null;
    const a1 = accent === 'uk' ? 'uk' : 'us';
    const a2 = a1 === 'uk' ? 'us' : 'uk';
    const coreIpa = (word) => {
      if (!dictCore || !D) return { ipa: '', ipa2: '' };
      return { ipa: D.pronOf(word, a1, dictCore)[0] || '', ipa2: D.pronOf(word, a2, dictCore)[0] || '' };
    };

    const bw = bookWords(id, cat);
    if (!bw) return [];
    const bookCat = cat || VD();
    let skippedNoMeaning = 0;
    // Nghĩa trống: lấy định nghĩa tiếng Anh ngắn từ lõi (có nhãn "(EN)"); không có thì bỏ từ (thẻ không nghĩa không vào ôn tập)
    const coreMeaning = (w) => {
      if (!dictCore || !D || typeof D.lookupCore !== 'function') return '';
      const hit = D.lookupCore(w.word, w.pos || '', dictCore);
      const en = hit && hit.senses && hit.senses[0] && hit.senses[0].en;
      const t = String(en || '').replace(/\s+/g, ' ').trim();
      return t ? `(EN) ${t.length > 120 ? `${t.slice(0, 119).trimEnd()}…` : t}` : '';
    };
    // Một thẻ cho mỗi nhóm mục "cùng từ" (luật sameWord) trong Stage: nghĩa của các mục gộp lại, không mất nghĩa thứ hai
    const groupIdx = TA.vocab.wordIndex([]);
    const groups = [];
    for (const w of bw) {
      let g = groupIdx.find(w.word, w.pos);
      if (!g) { g = { word: w.word, pos: w.pos, entries: [] }; groupIdx.add(g); groups.push(g); }
      g.entries.push(w);
    }
    const mergedDuplicates = bw.length - groups.length;
    const senseKey = (t) => U.fold(t).replace(/\s+/g, ' ').trim();
    const out = groups.map((g) => {
      const w = g.entries[0];
      const bookIpa = String(g.entries.map((e) => String(e.ipa || '').trim()).find(Boolean) || '');
      const fb = coreIpa(w.word);   // ipa = giọng chính theo cài đặt, ipa2 = giọng còn lại (từ lõi)
      // IPA của sách là kiểu Mỹ: giọng Mỹ → sách là chính, Anh của lõi là phụ; giọng Anh → Anh của lõi là chính (nếu có), sách là phụ
      let ipa, ipa2;
      if (!bookIpa) { ipa = fb.ipa; ipa2 = fb.ipa2; }
      else if (a1 === 'us') { ipa = bookIpa; ipa2 = fb.ipa2; }
      else { ipa = fb.ipa || bookIpa; ipa2 = ipa === bookIpa ? '' : bookIpa; }
      if (bookIpa && ipa2 === ipa) ipa2 = '';
      // Nghĩa: các nghĩa khác nhau của mọi mục trong nhóm, nối bằng "; " (nghĩa trùng nhau chỉ giữ một)
      const senses = [];
      const seen = new Set();
      for (const e of g.entries) {
        const m = String(e.vi || '').trim() || coreMeaning(e);
        for (const piece of m.split(';')) {
          const t = piece.trim();
          const k = senseKey(t);
          if (!k || seen.has(k)) continue;
          seen.add(k);
          senses.push(t);
        }
      }
      const meaning = senses.join('; ');
      if (!meaning) { skippedNoMeaning += 1; return null; }
      const noteParts = [];
      if (w.exampleVi) noteParts.push(`Dịch VD: ${w.exampleVi}`);
      if (w.note) noteParts.push(w.note);
      const src = sourceOf(w, bookCat);
      if (src) noteParts.push(src);
      // Mục gộp: cụm đi kèm và ghi chú của mục sau, ngắn gọn, ghi rõ Unit nguồn
      for (const e of g.entries.slice(1)) {
        const extra = [];
        if (e.collocation) extra.push(String(e.collocation).trim());
        if (e.note) extra.push(String(e.note).trim());
        if (!extra.length) continue;
        const text = extra.join(' · ');
        noteParts.push(`Nghĩa khác${unitOf(e, bookCat) ? ` (${unitOf(e, bookCat)})` : ''}: ${text.length > 160 ? `${text.slice(0, 159).trimEnd()}…` : text}`);
      }
      // Id các mục sách của nhóm: mặt sau thẻ tìm đúng hình, đúng sách (TA.visualDict.entryForCard)
      const vdRefs = g.entries.map((e) => e.id).filter(Boolean);
      return {
        word: w.word,
        pos: w.pos || '',
        meaning,
        ...(vdRefs.length ? { vdRefs } : {}),
        ...(ipa ? { ipa } : {}),
        ...(ipa2 ? { ipa2 } : {}),
        ...(w.example ? { example: w.example } : {}),
        ...(w.collocation ? { collocations: w.collocation } : {}),
        ...(noteParts.length ? { note: noteParts.join(' · ') } : {}),
        tags: [bookTagOf(w, bookCat), id],
        packId: id,
      };
    }).filter(Boolean);
    out.skippedNoMeaning = skippedNoMeaning;
    out.mergedDuplicates = mergedDuplicates;
    return out;
  }

  /**
   * Bộ theo sách: từ ĐÃ CÓ trong sổ trước khi nhập (thường do sách kia, hay Stage khác tạo) không bị bỏ qua lặng lẽ nữa.
   * Nghĩa của bộ mới được gộp vào thẻ như một nghĩa riêng, kèm dòng nguồn ở ghi chú và id mục sách (vdRefs); lịch ôn giữ
   * nguyên. `before` = các thẻ có trong sổ trước lượt nhập (Set id), để không gộp lại vào thẻ vừa tạo. Gọi trong
   * TA.store.update, sau importRows. Trả { merged: số thẻ có thêm nghĩa, senses: số nghĩa thêm }.
   */
  function mergeSenses(state, items, before, cat = VD()) {
    let merged = 0;
    let senses = 0;
    const idx = TA.vocab.wordIndex((state.vocab || []).filter((v) => before.has(v.id)));
    for (const it of items || []) {
      if (!it || !Array.isArray(it.vdRefs) || !it.meaning) continue;
      const hit = idx.find(it.word, it.pos);
      if (!hit) continue;
      const card = state.vocab.find((v) => v.id === hit.id);
      const entry = cat && TA.visualDict && TA.visualDict.wordById ? TA.visualDict.wordById(it.vdRefs[0], cat) : null;
      const n = TA.vocab.addSense(state, card, {
        vi: it.meaning,
        source: entry ? sourceOf(entry, cat) : '',
        ref: it.vdRefs[0],
        tags: (it.tags || []).slice(0, 1),
      });
      // Các mục còn lại của nhóm: chỉ ghi id (nghĩa đã gộp sẵn trong it.meaning)
      const allRefs = TA.vocab.refsOf([...(card.vdRefs || []), ...it.vdRefs]);
      if (allRefs.length !== (card.vdRefs || []).length) TA.vocab.update(state, card.id, { vdRefs: allRefs });
      if (n) { merged += 1; senses += n; }
    }
    return { merged, senses };
  }

  /** Những dòng trong `items` mà importRows (chế độ bỏ qua) sẽ TẠO MỚI: chưa có trong sổ, không trùng nhau trong lô. */
  function newItems(state, items) {
    const idx = TA.vocab.wordIndex(state && Array.isArray(state.vocab) ? state.vocab : []);
    const out = [];
    for (const it of items || []) {
      if (!it || !TA.vocab.wordKey(it.word) || idx.has(it.word, it.pos)) continue;
      idx.add(it);
      out.push(it);
    }
    return out;
  }

  /**
   * Tách các dòng  mà importRows (chế độ bỏ qua) không tạo mới thành hai loại, để câu thông báo không nói sai:
   * existing = từ đã có sẵn trong sổ; duplicates = mục lặp lại ngay trong lô (cùng từ + loại từ với một mục đứng trước).
   * Gọi TRƯỚC importRows (sau khi nhập, mọi từ của lô đều thành "đã có").
   */
  function skipBreakdown(state, items) {
    const idx = TA.vocab.wordIndex(state && Array.isArray(state.vocab) ? state.vocab : []);
    let existing = 0;
    let duplicates = 0;
    const seen = TA.vocab.wordIndex([]);
    for (const it of items || []) {
      if (!it || !TA.vocab.wordKey(it.word)) continue;
      if (idx.has(it.word, it.pos)) { existing += 1; continue; }
      if (seen.has(it.word, it.pos)) { duplicates += 1; continue; }
      seen.add(it);
    }
    return { existing, duplicates };
  }

  /** Hai đoạn thông báo bỏ qua, tách bạch: từ đã có trong sổ và mục trùng trong Stage (chuỗi rỗng khi bằng 0). */
  function skipNotes(skipped, breakdown) {
    const total = Math.max(0, Number(skipped) || 0);
    const merged = Math.min(total, Math.max(0, Number(breakdown && breakdown.duplicates) || 0));
    const already = total - merged;
    return {
      already: already ? `bỏ qua ${already} từ đã có trong sổ` : '',
      merged: merged ? `gộp ${merged} mục trùng trong Stage` : '',
    };
  }

  /** Số thẻ nhập mới có IPA, có ví dụ (cho câu thông báo trung thực sau khi nhập). */
  function summarize(items) {
    const list = Array.isArray(items) ? items : [];
    return {
      count: list.length,
      withIpa: list.filter((x) => x && x.ipa).length,
      withExample: list.filter((x) => x && x.example).length,
      withMeaning: list.filter((x) => x && x.meaning).length,
    };
  }

  /**
   * Thẻ có thể gỡ của một bộ: do chính bộ này tạo (có `packId`), CHƯA ôn lần nào (TA.srs.isNew) và chưa bị sửa
   * (updatedAt vẫn bằng createdAt, như lúc tạo). Thẻ đã ôn, đã sửa, hay thẻ của người học (kể cả bị gắn nhãn của bộ khi
   * bật "bổ sung từ đã có") không bao giờ bị gỡ. Thẻ nhập từ bản cũ chưa có `packId` thì không nhận ra được nên không gỡ.
   */
  function removalPlan(state, id) {
    const vocab = state && Array.isArray(state.vocab) ? state.vocab : [];
    const mine = vocab.filter((v) => v && v.packId === id);
    const ids = mine
      .filter((v) => TA.srs.isNew(v) && (!v.updatedAt || !v.createdAt || v.updatedAt === v.createdAt))
      .map((v) => v.id);
    return { total: mine.length, removable: ids.length, kept: mine.length - ids.length, ids };
  }

  /** Gỡ các thẻ của removalPlan khỏi `state.vocab` (gọi trong TA.store.update). Trả { removed, kept }. */
  function removePack(state, id) {
    const plan = removalPlan(state, id);
    if (!plan.removable) return { removed: 0, kept: plan.kept };
    const drop = new Set(plan.ids);
    state.vocab = state.vocab.filter((v) => !drop.has(v.id));
    return { removed: plan.removable, kept: plan.kept };
  }

  TA.vocabPacks = {
    BOOK_SOURCE_LABEL, bookList, bookWords, isBookId, stats, materialize, mergeSenses, newItems, skipBreakdown, skipNotes, summarize,
    accentOf, removalPlan, remove: removePack,
  };
})(window.TA);
