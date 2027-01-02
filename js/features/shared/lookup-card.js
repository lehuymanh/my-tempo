/** Ô tra tại chỗ (TA.lookup) trên TA.dictEngine: Enter lưu, K đã biết, R nghe, 1–3 chọn nghĩa, Esc đóng. */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const E = TA.dictEngine;
  const UNDO_MS = 8000;
  const DRAFT_KEY = 'nhip-toeic:lk-drafts';
  const MAX_DRAFTS = 20;

  let box = null;
  let st = null;        // lượt tra đang mở
  let watcher = null;
  let dropToast = null; // gỡ thông báo gần nhất của ô tra
  let memDrafts = null; // bản dự phòng trong bộ nhớ khi sessionStorage bị chặn / đầy
  let sessionWriteFailed = false; // setItem lỗi quota nhưng getItem vẫn chạy → ưu tiên memDrafts
  let lastDraftAt = 0;  // mốc thời gian đơn điệu cho LRU kể cả khi lưu liên tiếp trong cùng 1 ms
  const nextDraftAt = () => { const now = Date.now(); lastDraftAt = now > lastDraftAt ? now : lastDraftAt + 1; return lastDraftAt; };

  const locked = () => !!((TA.router && TA.router.isExamLocked && TA.router.isExamLocked()) || (TA.mw && TA.mw.locked && TA.mw.locked()));
  const serverMode = () => !!(TA.storage && TA.storage.mode === 'server');
  const NEWS_API_TIMEOUT_MS = 20000;
  const MT_TIMEOUT_MS = 15000;
  const MT_MAX_BYTES = 500;
  const NEWS_API_SOURCES = [
    ['all', 'Tất cả'],
    ['voa', 'VOA'],
    ['globalvoices', 'Global Voices'],
    ['wikinews', 'Wikinews'],
    ['guardian', 'Guardian'],
  ];
  const NEWS_SRC_NAMES = { voa: 'VOA', globalvoices: 'Global Voices', wikinews: 'Wikinews', guardian: 'The Guardian' };
  const clean = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
  function utf8Bytes(str) {
    const s = String(str || '');
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(s).length;
    let n = 0;
    for (const ch of s) { const c = ch.codePointAt(0); n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; }
    return n;
  }
  const draftKey = (word) => clean(word).toLowerCase();

  // ---------- Lưu nháp theo từ (sessionStorage, LRU tối đa 20 từ) ----------
  function readDraftMap() {
    if (sessionWriteFailed && memDrafts && typeof memDrafts === 'object') return { ...memDrafts };
    try {
      if (typeof sessionStorage !== 'undefined') {
        const raw = sessionStorage.getItem(DRAFT_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
        }
        return {};
      }
    } catch { /* file:// hoặc JSON hỏng */ }
    return memDrafts && typeof memDrafts === 'object' ? { ...memDrafts } : {};
  }

  function writeDraftMap(map) {
    const entries = Object.entries(map || {})
      .filter(([k, v]) => k && v && typeof v === 'object')
      .sort((a, b) => (Number(b[1].at) || 0) - (Number(a[1].at) || 0))
      .slice(0, MAX_DRAFTS);
    const trimmed = {};
    for (const [k, v] of entries) trimmed[k] = v;
    memDrafts = trimmed;
    try {
      if (typeof sessionStorage !== 'undefined') {
        if (entries.length) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(trimmed));
        else sessionStorage.removeItem(DRAFT_KEY);
        sessionWriteFailed = false;
      }
    } catch {
      sessionWriteFailed = true; /* file:// hoặc hết dung lượng: ưu tiên memDrafts */
    }
  }

  function sanitizeDraftEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const dIn = raw.draft && typeof raw.draft === 'object' ? raw.draft : null;
    const draft = dIn ? {
      ...(dIn.pos !== undefined ? { pos: String(dIn.pos) } : {}),
      ...(dIn.ipa !== undefined ? { ipa: String(dIn.ipa).slice(0, 200) } : {}),
      ...(dIn.meaning !== undefined ? { meaning: String(dIn.meaning).slice(0, 400) } : {}),
      ...(dIn.enDef !== undefined ? { enDef: String(dIn.enDef).slice(0, 600) } : {}),
      ...(dIn.meaningLang !== undefined ? { meaningLang: String(dIn.meaningLang) } : {}),
      ...(dIn.example !== undefined ? { example: String(dIn.example).slice(0, 1200) } : {}),
      ...(dIn.sessionId !== undefined ? { sessionId: String(dIn.sessionId) } : {}),
      ...(dIn.dirty ? { dirty: true } : {}),
    } : null;
    const pasteRaw = typeof raw.pasteRaw === 'string' ? raw.pasteRaw.slice(0, 4000) : '';
    const pasteSrc = typeof raw.pasteSrc === 'string' ? raw.pasteSrc.slice(0, 120) : '';
    const nIn = raw.newsDraft && typeof raw.newsDraft === 'object' ? raw.newsDraft : null;
    const newsDraft = nIn ? {
      text: String(nIn.text || '').slice(0, 1200),
      outlet: String(nIn.outlet || '').slice(0, 80),
      url: String(nIn.url || '').slice(0, 500),
    } : null;
    const hasDraft = !!(draft && (draft.dirty || clean(draft.meaning) || clean(draft.example) || clean(draft.ipa) || clean(draft.pos)));
    const hasPaste = !!clean(pasteRaw);
    const hasNews = !!(newsDraft && clean(newsDraft.text));
    if (!hasDraft && !hasPaste && !hasNews) return null;
    return {
      draft: hasDraft ? draft : null,
      pasteRaw,
      pasteSrc,
      newsDraft: hasNews ? newsDraft : null,
      at: typeof raw.at === 'number' && Number.isFinite(raw.at) ? raw.at : Date.now(),
    };
  }

  function loadWordDraft(word) {
    const k = draftKey(word);
    if (!k) return null;
    const map = readDraftMap();
    const entry = Object.hasOwn(map, k) ? sanitizeDraftEntry(map[k]) : null;
    if (!entry) return null;
    // Cập nhật mốc truy cập LRU khi mở lại từ có nháp
    map[k] = { ...entry, at: nextDraftAt() };
    writeDraftMap(map);
    return entry;
  }

  function saveWordDraft(word, raw) {
    const k = draftKey(word);
    if (!k) return false;
    const map = readDraftMap();
    const entry = sanitizeDraftEntry({ ...(raw || {}), at: nextDraftAt() });
    if (!entry) {
      if (Object.hasOwn(map, k)) { delete map[k]; writeDraftMap(map); }
      return false;
    }
    map[k] = entry;
    writeDraftMap(map);
    return true;
  }

  function clearWordDraft(word) {
    const k = draftKey(word);
    if (!k) return;
    const map = readDraftMap();
    if (Object.hasOwn(map, k)) {
      delete map[k];
      writeDraftMap(map);
    }
  }

  function syncWordDraft(s) {
    if (!s || !s.quick || s.empty || s.saved) return;
    // Dùng picked.word thống nhất với lúc nạp lại ở open() (tránh lệch từ chia dạng như reimbursed vs reimburse)
    const word = (s.picked && s.picked.word) || (s.panel && s.panel.model && s.panel.model() && s.panel.model().head) || '';
    if (!word) return;
    saveWordDraft(word, { draft: s.draft, pasteRaw: s.pasteRaw, pasteSrc: s.pasteSrc, newsDraft: s.newsDraft });
  }

  function snapshotDraft(s) {
    if (!s || !s.quick) return null;
    return {
      draft: s.draft ? { ...s.draft } : null,
      pasteRaw: s.pasteRaw || '',
      pasteSrc: s.pasteSrc || '',
      pasteBox: !!s.pasteBox,
      newsDraft: s.newsDraft ? { ...s.newsDraft } : null,
      newsPasteOpen: !!s.newsPasteOpen,
      draftOpen: !!s.draftOpen,
      draftRestored: !!s.draftRestored,
      userVi: s.userVi || '',
    };
  }

  function restoreDraftSnapshot(s, snap, keyWord) {
    if (!snap) return;
    if (st === s) {
      s.draft = snap.draft ? { ...snap.draft } : null;
      s.pasteRaw = snap.pasteRaw;
      s.pasteSrc = snap.pasteSrc;
      s.pasteBox = snap.pasteBox;
      s.newsDraft = snap.newsDraft ? { ...snap.newsDraft } : null;
      s.newsPasteOpen = snap.newsPasteOpen;
      s.draftOpen = snap.draftOpen;
      s.draftRestored = snap.draftRestored;
      s.userVi = snap.userVi;
      s.savedSnapshot = null;
      syncWordDraft(s);
    } else if (keyWord) {
      saveWordDraft(keyWord, { draft: snap.draft, pasteRaw: snap.pasteRaw, pasteSrc: snap.pasteSrc, newsDraft: snap.newsDraft });
    }
  }

  // ---------- Nghĩa ----------
  /** Mô hình nghĩa của một từ (TA.dictEngine.build). */
  const gather = (state, word, opts = {}) => E.build(state, word, opts);
  const allOf = (data) => [...data.senses, ...(data.rest || [])];
  /** Mọi thẻ trong sổ của cùng từ, mọi từ loại. */
  const cardsOf = (state, word) => state.vocab.filter((v) => TA.vocab.sameWord(v.word, word));

  /** Thẻ đã có khớp (từ, từ loại, nhãn nghĩa) của nghĩa đang chọn; nghĩa này chưa có thẻ thì null. */
  function cardFor(state, data, sense) {
    if (!data.card) return null;
    if (!sense) return data.card;
    if (sense.cardId) return state.vocab.find((v) => v.id === sense.cardId) || null;
    return TA.vocab.findDuplicate(state, data.head, undefined, sense.pos, sense.vi);
  }

  // ---------- Lưu / bỏ lưu ----------
  /** Câu đang đọc và câu đã dán, theo dạng lưu vào thẻ. */
  const contextsOf = (sentence, source, pasted) => [sentence ? { sentence, confirmed: true, source: source || { kind: 'lookup' } } : null, pasted].filter(Boolean);

  /** Tạo thẻ kèm câu đang đọc hay câu đã dán. Trả { id, stamp, max } để còn bỏ lưu đúng thẻ này. */
  function save(state, { data, pick = 0, sense, userVi = '', sentence = '', sessionId = null, source = null, pasted = null, collocations = [], mode = 'vi' }) {
    const s = sense !== undefined ? sense : allOf(data)[pick] || data.senses[0] || null;
    const pos = (s && s.pos) || '';
    const lesson = s && s.src === 'lesson' && s.ipa;
    const card = TA.vocab.add(state, {
      word: data.head, ...E.planSave(s, userVi, mode), pos,
      senseTag: data.senses.length > 1 && s && s.vi && !clean(userVi) ? s.vi : '',
      ...(lesson ? { ipa: s.ipa } : E.ipaFor(data, pos)),
      example: (pasted && pasted.sentence) || sentence || (s && s.example && s.example.en) || '',
      collocations: collocations.join('; '), dict: E.cardDict(data, s), sessionId,
    });
    let max = 5;
    for (const c of contextsOf(sentence, source, pasted)) {
      const got = TA.vocab.addContext(card, c);
      if (got) max = got.max;
    }
    return { id: card.id, stamp: card.updatedAt, max };
  }

  /** Bỏ lưu thẻ do ô này tạo; false khi thẻ đã ôn hoặc đã sửa (không xoá). */
  function unsave(state, rec) {
    const card = rec && state.vocab.find((v) => v.id === rec.id);
    if (!card) return false;
    if (card.updatedAt !== rec.stamp || !TA.srs.isNew(card) || card.cards || (state.reviewLog || []).some((r) => r.c === card.id)) return false;
    TA.vocab.remove(state, card.id);
    return true;
  }

  // ---------- Giao diện ----------
  const posLabel = (p) => (p && TA.toeic.pos(p) ? TA.toeic.pos(p).label : '');
  const POS_LIST = () => (TA.toeic && Array.isArray(TA.toeic.POS) ? TA.toeic.POS : []);
  /** Tắt tra trực tuyến tự động thì người học vẫn bấm tra được từ đang xem. */
  const offerOnline = (s) => !!TA.wordTools && TA.wordTools.available() && !TA.wordTools.onlineAllowed() && !s.net && !s.online;
  const closeBtn = () => html`<button type="button" class="btn btn--ghost btn--icon btn--sm" data-lk-close aria-label="Đóng ô tra" title="Đóng · Esc">${TA.icon('x', { size: 16 })}</button>`;

  /** Tô sáng từ đích trong đoạn trích bằng HTML đã thoát ký tự (không dùng raw). */
  function highlightWord(text, word) {
    const s = String(text || '');
    const w = clean(word);
    if (!s || !w) return html`${s}`;
    const chunks = TA.vocab && TA.vocab.clozeParts ? TA.vocab.clozeParts(s, w) : null;
    if (!chunks || chunks.length <= 1) return html`${s}`;
    return html`${chunks.map((p, i) => (i % 2 ? html`<mark class="lk-mark">${p}</mark>` : p))}`;
  }

  /** Gom các đoạn trích / ví dụ thật hoàn toàn offline: kho học tập, bài đã làm, bài học, câu báo người học dán. */
  function gatherExcerpts(state, data) {
    const out = [];
    const seen = new Set();
    const push = (item) => {
      const en = clean(item.en).slice(0, 1200);
      if (!en) return;
      const k = en.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ ...item, en });
    };
    const learner = TA.dict && TA.dict.lookupLearner ? TA.dict.lookupLearner(data.head) : null;
    for (const s of (learner && learner.senses) || []) {
      for (const ex of s.examples || []) push({ en: ex.en, vi: ex.vi || '', outlet: 'Nhịp TOEIC (song ngữ)', license: 'Biên soạn gốc', kind: 'learner', url: '' });
    }
    const viEx = data && data.core && Array.isArray(data.core.viExamples)
      ? data.core.viExamples
      : (TA.dict && TA.dict.lookupVi ? ((TA.dict.lookupVi(data.head) || {}).examples || []) : []);
    for (const ex of viEx) {
      push({
        en: ex.en,
        vi: ex.vi || '',
        outlet: 'Tatoeba (song ngữ)',
        license: ex.license || 'CC BY 2.0 FR',
        licenseUrl: ex.licenseUrl || '',
        credit: ex.credit || '',
        url: ex.url || '',
        viUrl: ex.viUrl || '',
        kind: 'tatoeba',
      });
    }
    for (const c of (data.card && Array.isArray(data.card.contexts) ? data.card.contexts : [])) {
      const src = c.source || {};
      push({ en: c.sentence, vi: c.translation || '', outlet: src.outlet || (src.kind === 'press' ? 'Bài báo (bạn dán)' : 'Ngữ cảnh đã lưu'), date: src.published || c.at || '', license: src.license || (src.origin === 'pasted' ? 'Người học dán' : ''), kind: src.kind || 'context', url: src.url || '' });
    }
    for (const ex of data.examples || []) push({ en: ex.en, vi: ex.vi || '', outlet: ex.from || 'Bài học của bạn', license: 'Nội dung lớp', kind: 'lesson', url: '' });
    if (TA.contexts && TA.contexts.find && state) {
      const found = TA.contexts.find(state, data.head, { limit: 4 });
      for (const hit of (found && found.items) || []) {
        push({ en: hit.text, vi: '', outlet: hit.exTitle || 'Bài tập đã làm', date: hit.part ? `Part ${hit.part}` : '', license: 'Bài tập trong sổ', kind: 'exercise', url: '' });
      }
    }
    return out.slice(0, 12);
  }

  /** Gộp ví dụ tự dán, câu báo từ /api/news và ví dụ offline (giữ thứ tự, lọc câu trùng hệt). */
  function allExcerpts(s, state, data) {
    const out = [];
    const seen = new Set();
    const push = (it) => {
      const en = clean(it && it.en);
      if (!en) return;
      const k = en.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ ...it, en });
    };
    for (const it of (s && s.localExcerpts) || []) push(it);
    for (const it of (s && s.newsItems) || []) push(it);
    for (const it of gatherExcerpts(state, data)) push(it);
    return out.slice(0, 20);
  }

  /** Giá trị đang chọn/sửa để Lưu, Thêm vào thẻ đã có, hoặc Chép nhanh. KHÔNG đổ sense.en vào ô nghĩa Việt. */
  function quickValues(s, data, sense) {
    const d = s.draft || {};
    const ipaAuto = (sense && sense.ipa) || (data ? E.ipaFor(data, d.pos || (sense && sense.pos) || '').ipa : '') || '';
    return {
      word: (data && data.head) || s.picked.word,
      pos: d.pos !== undefined ? d.pos : ((sense && sense.pos) || ''),
      meaning: d.meaning !== undefined ? d.meaning : (clean(s.userVi) || (sense && sense.vi) || ''),
      enDef: d.enDef !== undefined ? d.enDef : ((sense && sense.en) || ''),
      meaningLang: d.meaningLang || '',
      example: d.example !== undefined ? d.example : (s.sentence || (sense && sense.example && sense.example.en) || ''),
      ipa: d.ipa !== undefined ? d.ipa : ipaAuto,
      sessionId: d.sessionId !== undefined ? d.sessionId : (s.sessionId || ''),
    };
  }

  /** Có bản nháp chưa lưu trong ngăn kéo nhanh (không tự đóng khi bấm ra ngoài). */
  function hasUnsavedDraft(s) {
    if (!s || !s.quick || s.saved) return false;
    const d = s.draft || {};
    if (d.dirty) return true;
    if (clean(s.pasteRaw)) return true;
    if (s.newsDraft && clean(s.newsDraft.text)) return true;
    return false;
  }

  function renderReturnBanner(s) {
    const b = s && s.returnBanner;
    if (!b || !s.quick || locked()) return '';
    return html`<div class="lk-return-banner" role="region" aria-label="Dán nhanh từ nguồn vừa mở">
      <p class="lk-return-banner__text">Vừa sao chép từ <strong>${b.name}</strong>?</p>
      <div class="lk-return-banner__acts">
        <button type="button" class="btn btn--primary btn--sm" data-lk-banner-paste>${TA.icon('clipboard', { size: 14 })}<span>Dán &amp; điền ngay</span></button>
        <button type="button" class="btn btn--ghost btn--sm" data-lk-banner-dismiss aria-label="Ẩn gợi ý dán">Ẩn</button>
      </div>
    </div>`;
  }

  function renderQuickTools(s, head) {
    const extOpen = !!(TA.mw && (TA.mw.hasLivePopup ? TA.mw.hasLivePopup() : TA.mw.hasPopup && TA.mw.hasPopup()));
    const lastPop = !extOpen && TA.mw && TA.mw.lastPopupInfo ? TA.mw.lastPopupInfo() : null;
    const hasExt = !!(TA.mw && TA.mw.openSite && !locked());
    const siteKeys = (TA.mw && TA.mw.DICT_SITE_KEYS) || ['mw', 'learners', 'cambridge', 'cambridgeEn', 'oxford'];
    const sites = (TA.mw && TA.mw.EXT_SITES) || {};
    const curSite = (TA.mw && TA.mw.preferredSite ? TA.mw.preferredSite() : 'mw');
    return html`<div class="lk-qtools" role="group" aria-label="Công cụ tra nhanh">
      ${hasExt ? html`<div class="lk-ext-row">
        <label class="sr-only" for="lk-site-select">Chọn loại từ điển</label>
        <select class="input input--sm lk-site-select" id="lk-site-select" data-lk-site-select title="Chọn 1 loại từ điển mặc định">
          ${siteKeys.map((k) => html`<option value="${k}"${k === curSite ? ' selected' : ''}>${(sites[k] && (sites[k].short || sites[k].name)) || k}</option>`)}
        </select>
        <button type="button" class="btn btn--sm" data-lk-open-site data-ext-word="${head}" title="Chỉ mở đúng 1 cửa sổ nhỏ cạnh app cho từ điển đang chọn">${TA.icon('lookup', { size: 14 })}<span>Mở</span></button>
        ${lastPop ? html`<button type="button" class="btn btn--ghost btn--sm lk-reopen" data-lk-reopen-popup title="Không còn liên kết tới cửa sổ ${lastPop.name} — bấm để mở lại hoặc đưa lên trước">${TA.icon('link', { size: 14 })}<span>Mở lại</span></button>` : ''}
        <button type="button" class="btn btn--sm lk-copy-close" data-lk-copy-close title="${extOpen ? 'Chép nhanh thông tin từ rồi đóng cửa sổ từ điển nhỏ' : 'Chép nhanh thông tin từ vào bảng nhớ tạm'}">${TA.icon('copy', { size: 14 })}<span>${extOpen ? 'Chép nhanh & đóng' : 'Chép nhanh'}</span></button>
      </div>` : ''}
      <div class="lk-paste-row">
        <button type="button" class="btn btn--ghost btn--sm" data-lk-paste-clip title="Dán đoạn chữ đã chép từ Cambridge/Oxford/MW và tự tách loại từ, IPA, nghĩa, ví dụ">${TA.icon('clipboard', { size: 14 })}<span>Dán &amp; điền</span></button>
        ${s.pasteSrc ? html`<span class="chip chip--outline lk-src-chip">${s.pasteSrc}</span>` : ''}
        <button type="button" class="btn btn--ghost btn--sm" data-lk-reader-toggle aria-pressed="${!!s.readerOpen}">${TA.icon('book', { size: 14 })}<span>Ví dụ thật</span></button>
      </div>
      ${s.pasteBox ? html`<div class="lk-paste-box">
        <label class="lk__field"><span>Dán chữ đã chép từ Cambridge / Oxford / MW (Ctrl+V)</span>
          <textarea class="input" rows="3" data-lk-paste-input placeholder="vd. reimburse /ˌriːɪmˈbɜːrs/ verb hoàn trả chi phí">${s.pasteRaw || ''}</textarea>
        </label>
        <div class="lk__actions">
          <button type="button" class="btn btn--primary btn--sm" data-lk-paste-apply>Phân tích &amp; điền</button>
          <button type="button" class="btn btn--ghost btn--sm" data-lk-paste-cancel>Huỷ</button>
        </div>
      </div>` : ''}
    </div>`;
  }

  function renderQuickDraft(s, data, sense, state) {
    const qv = quickValues(s, data, sense);
    const sessions = (state && Array.isArray(state.sessions) ? state.sessions : []).slice(0, 20);
    const hasMeaning = !!(sense && (sense.vi || sense.en));
    const open = !!(s.draftOpen || !hasMeaning || (s.draft && s.draft.dirty));
    const hasDraft = !!(s.draftRestored || (s.draft && s.draft.dirty) || clean(s.pasteRaw) || (s.newsDraft && clean(s.newsDraft.text)));
    return html`<details class="lk-draft-details" data-lk-draft-details${open ? ' open' : ''}>
      <summary class="lk-draft-summary">Sửa trước khi lưu${s.draftRestored ? html` <span class="chip chip--outline lk-draft-badge">Đã khôi phục nháp</span>` : ''}${!qv.meaning && qv.enDef ? html` <span class="lk__dim">(đang dùng nghĩa tiếng Anh)</span>` : ''}</summary>
      <div class="lk-draft">
        <div class="lk-draft__row">
          <label class="lk__field lk-draft__pos"><span>Loại từ</span>
            <select class="input input--sm" data-lk-draft="pos">
              <option value="">—</option>
              ${POS_LIST().map((p) => html`<option value="${p.id}"${p.id === qv.pos ? ' selected' : ''}>${p.label} ${p.full}</option>`)}
            </select>
          </label>
          <label class="lk__field lk-draft__ipa"><span>IPA</span>
            <input class="input input--sm" data-lk-draft="ipa" lang="en" autocomplete="off" value="${qv.ipa}" placeholder="/…/">
          </label>
        </div>
        <div class="lk-mt-head">
          <label class="lk__field"><span>Nghĩa (Việt)</span>
            <input class="input input--sm" data-lk-draft="meaning" autocomplete="off" value="${qv.meaning}" placeholder="${qv.enDef ? 'Để trống → lưu nghĩa tiếng Anh' : 'Nghĩa tiếng Việt ngắn gọn'}">
          </label>
          ${serverMode() && !locked() ? html`<div class="lk-mt-actions">
            <button type="button" class="btn btn--ghost btn--sm${s.mtLoading ? ' is-loading' : ''}" data-lk-mt-fetch aria-disabled="${!!s.mtLoading}" title="Gửi từ đang tra tới MyMemory khi bạn bấm">${s.mtLoading ? 'Đang dịch…' : 'Dịch nhanh (gợi ý máy)'}</button>
          </div>` : ''}
        </div>
        ${serverMode() && !locked() && s.mtError ? html`<p class="lk__note lk-mt-err" role="alert">${s.mtError}</p>` : ''}
        ${serverMode() && !locked() && s.mtResult ? html`<div class="lk-mt-box" role="status">
          <span class="chip chip--outline lk-mt-badge">${s.mtResult.label || 'Gợi ý dịch máy (MyMemory)'}</span>
          <span class="lk-mt-text" lang="vi">${s.mtResult.vi}</span>
          <button type="button" class="btn btn--sm" data-lk-mt-apply>Điền vào ô nghĩa</button>
        </div>` : ''}
        ${!qv.meaning && qv.enDef ? html`<p class="lk__note" lang="en">Định nghĩa tiếng Anh (<code>meaningLang: en</code>): ${qv.enDef}</p>` : ''}
        <label class="lk__field"><span>Ví dụ</span>
          <textarea class="input input--sm" rows="2" data-lk-draft="example" lang="en" placeholder="Câu ví dụ chứa từ">${qv.example}</textarea>
        </label>
        ${sessions.length ? html`<label class="lk__field"><span>Buổi học</span>
          <select class="input input--sm" data-lk-draft="sessionId">
            <option value="">Không gắn buổi</option>
            ${sessions.map((ss) => html`<option value="${ss.id}"${ss.id === qv.sessionId ? ' selected' : ''}>${ss.date ? `${ss.date} · ` : ''}${ss.title || ss.id}</option>`)}
          </select>
        </label>` : ''}
        ${hasDraft ? html`<div class="lk__actions"><button type="button" class="btn btn--ghost btn--sm" data-lk-draft-clear>Xoá nháp</button></div>` : ''}
      </div>
    </details>`;
  }

  function renderNewsBar(s, head) {
    if (!TA.mw || !TA.mw.NEWS_SITES || locked()) return '';
    const keys = TA.mw.NEWS_SITE_KEYS || Object.keys(TA.mw.NEWS_SITES);
    const cur = TA.mw.preferredNewsSite ? TA.mw.preferredNewsSite() : 'gnews';
    const curInfo = TA.mw.NEWS_SITES[cur] || {};
    return html`<div class="lk-news-bar" role="group" aria-label="Tìm câu báo thật">
      <div class="lk-news-bar__row">
        <label class="sr-only" for="lk-news-select">Chọn nguồn báo</label>
        <select class="input input--sm lk-news-select" id="lk-news-select" data-lk-news-select title="Chọn 1 nguồn báo tiếng Anh để tìm từ “${head}”">
          ${keys.map((k) => {
            const cfg = TA.mw.NEWS_SITES[k];
            return html`<option value="${k}"${k === cur ? ' selected' : ''}>${cfg.name}${cfg.group ? ` · ${cfg.group}` : ''}</option>`;
          })}
        </select>
        <button type="button" class="btn btn--sm" data-lk-open-news data-news-word="${head}" title="Chỉ mở đúng 1 cửa sổ nhỏ cạnh app (nhip-dict) để tìm “${head}” trên ${curInfo.name || 'báo'}">${TA.icon('link', { size: 14 })}<span>Mở</span></button>
        <button type="button" class="btn btn--ghost btn--sm" data-lk-news-paste-toggle aria-expanded="${!!s.newsPasteOpen}" title="Dán đoạn báo hay bạn vừa chép để đọc &amp; lưu làm ví dụ (nhãn: nguoi-hoc)">${TA.icon('clipboard', { size: 14 })}<span>Dán đoạn báo</span></button>
      </div>
      ${serverMode() && !locked() ? html`<div class="lk-news-api" role="group" aria-label="Tải câu báo thật qua máy chủ">
        <div class="lk-news-bar__row">
          <label class="sr-only" for="lk-news-api-src">Chọn nguồn tải câu báo</label>
          <select class="input input--sm lk-news-select" id="lk-news-api-src" data-lk-news-api-src title="Nguồn câu báo thật">
            ${NEWS_API_SOURCES.map(([id, label]) => html`<option value="${id}"${id === (s.newsApiSrc || 'all') ? ' selected' : ''}>${label}</option>`)}
          </select>
          <button type="button" class="btn btn--sm${s.newsLoading ? ' is-loading' : ''}" data-lk-news-fetch aria-disabled="${!!s.newsLoading}">${s.newsLoading ? 'Đang tải…' : 'Tải câu báo thật'}</button>
          ${s.newsLoading ? html`<button type="button" class="btn btn--ghost btn--sm" data-lk-news-cancel-fetch>Huỷ</button>` : ''}
        </div>
        ${s.newsLoading ? html`<p class="lk__note" role="status">Đang tải câu báo thật (lần đầu có thể mất tới 15 giây)…</p>` : ''}
        ${s.newsError ? html`<p class="lk__note lk-news-err" role="alert">${s.newsError}</p>` : ''}
        ${s.newsNoKey ? html`<p class="lk__note" role="status">Chưa có khoá Guardian: đặt tệp <code>.guardian-key</code> (hoặc <code>.guardian-key.txt</code>) vào thư mục <code>du-lieu/</code> nếu muốn tra thêm The Guardian.</p>` : ''}
        ${s.newsPartialErr ? html`<p class="lk__note" role="status">${s.newsPartialErr}</p>` : ''}
        ${s.newsFetchedEmpty ? html`<p class="lk__note" role="status">Không tìm thấy câu báo thật nào cho “${head}” từ nguồn đã chọn.</p>` : ''}
      </div>` : ''}
      ${s.newsPasteOpen ? html`<div class="lk-news-paste">
        <label class="lk__field"><span>Đoạn báo (≤ 1.200 ký tự)</span>
          <textarea class="input input--sm" rows="3" maxlength="1200" lang="en" data-lk-news-field="text" placeholder="Dán câu hoặc đoạn báo chứa “${head}”…">${(s.newsDraft && s.newsDraft.text) || ''}</textarea>
        </label>
        <div class="lk-draft__row">
          <label class="lk__field"><span>Tên báo</span>
            <input class="input input--sm" maxlength="80" data-lk-news-field="outlet" value="${(s.newsDraft && s.newsDraft.outlet) || (curInfo.short || '')}" placeholder="vd. VOA Learning English">
          </label>
          <label class="lk__field"><span>Link gốc (https)</span>
            <input class="input input--sm" type="url" inputmode="url" data-lk-news-field="url" value="${(s.newsDraft && s.newsDraft.url) || ''}" placeholder="https://…">
          </label>
        </div>
        <div class="lk__actions">
          <button type="button" class="btn btn--primary btn--sm" data-lk-news-save>Lưu đoạn báo</button>
          <button type="button" class="btn btn--ghost btn--sm" data-lk-news-cancel>Huỷ</button>
        </div>
      </div>` : ''}
    </div>`;
  }

  function renderReader(s, state, data) {
    const list = allExcerpts(s, state, data);
    const newsBar = renderNewsBar(s, data.head);
    if (!list.length) return html`<div class="lk-reader">${newsBar}<p class="lk__note">Chưa có ví dụ thật offline cho “${data.head}”. Chọn nguồn báo ở trên để tìm, rồi bấm “Dán đoạn báo” để lưu lại.</p></div>`;
    const active = s.readerIdx != null && list[s.readerIdx] ? list[s.readerIdx] : null;
    if (active) {
      const safe = TA.util.safeUrl(active.url || '');
      const safeLic = active.licenseUrl ? TA.util.safeUrl(active.licenseUrl) : '#';
      const ephemeral = !!active.ephemeral;
      return html`<article class="lk-reader lk-reader--card"${attr('data-lk-ephemeral', ephemeral)} aria-label="Đoạn trích ví dụ">
        ${newsBar}
        <div class="lk-reader__head">
          <span class="lk-reader__outlet">${active.outlet}${active.date ? ` · ${active.date}` : ''}</span>
          <button type="button" class="link-btn" data-lk-reader-back>Danh sách</button>
        </div>
        ${active.title ? html`<p class="lk-reader__title">${active.title}</p>` : ''}
        ${active.author ? html`<p class="lk__dim lk-reader__author">Tác giả: ${active.author}</p>` : ''}
        <p class="lk-reader__text" lang="en">${highlightWord(active.en, data.head)}</p>
        ${active.vi ? html`<p class="lk-reader__vi">${active.vi}</p>` : ''}
        ${active.credit ? html`<p class="lk__dim lk-reader__credit">${active.credit}</p>` : ''}
        <div class="lk-reader__meta">
          ${active.license ? (safeLic !== '#' ? html`<a class="chip chip--outline" href="${safeLic}" target="_blank" rel="noopener noreferrer">${active.license}</a>` : html`<span class="chip chip--outline">${active.license}</span>`) : ''}
          ${ephemeral ? html`<span class="chip chip--outline">Chỉ xem · không lưu</span>` : ''}
          ${active.url && safe !== '#' ? html`<a class="link-btn" href="${safe}" target="_blank" rel="noopener noreferrer">Mở nguồn</a>` : ''}
          ${ephemeral ? '' : html`<button type="button" class="btn btn--ghost btn--sm" data-lk-reader-use="${s.readerIdx}">Dùng làm ví dụ</button>`}
        </div>
      </article>`;
    }
    return html`<div class="lk-reader" aria-label="Ví dụ thật">
      ${newsBar}
      <p class="de-label">Ví dụ thật (${list.length})</p>
      <ul class="lk-reader__list">${list.map((it, i) => html`<li>
        <button type="button" class="lk-reader__item" data-lk-reader-pick="${i}">
          ${it.title ? html`<span class="lk-reader__item-title">${it.title}</span>` : ''}
          <span class="lk-reader__snippet" lang="en">${it.en.length > 120 ? `${it.en.slice(0, 117)}…` : it.en}</span>
          <span class="lk__dim">${it.outlet}${it.date ? ` · ${it.date}` : ''}${it.license ? ` · ${it.license}` : ''}${it.ephemeral ? ' · chỉ xem' : ''}${it.credit ? ` · ${it.credit}` : ''}</span>
        </button>
      </li>`)}</ul>
    </div>`;
  }

  function view(s) {
    const panel = s.panel;
    const data = panel.model();
    const sense = data && panel.sense();
    const head = data ? data.head : s.picked.word;
    const title = html`<div class="lk__head">
        <h2 class="lk__word" id="lk-title"><span lang="en">${head}</span>${posLabel(sense && sense.pos) ? html` <span class="lk__dim">${posLabel(sense.pos)}</span>` : ''}${s.quick ? html` <span class="chip chip--outline lk-badge">Tra nhanh</span>` : ''}</h2>
        ${closeBtn()}
      </div>`;
    const searchBar = s.quick ? html`<form class="lk-search" data-lk-search-form novalidate>
        <input class="input input--sm" data-lk-search-input lang="en" autocomplete="off" placeholder="Gõ từ tiếng Anh khác…" aria-label="Tìm từ trong từ điển nhanh" value="${s.searchText || head}">
        <button type="submit" class="btn btn--sm">${TA.icon('search', { size: 14 })}Tra</button>
      </form>` : '';
    if (!data) return html`${title}${searchBar}<p class="lk__note" role="status">Đang tra…</p>`;
    if (panel.ui.source === 'mw') return html`${title}${searchBar}${panel.tools()}${panel.mw()}`;
    const state = TA.store.get();
    const known = TA.known && TA.known.has(state, data.head);
    const dup = cardFor(state, data, sense);
    const needVi = !s.quick && !dup && !s.saved && !(sense && sense.vi);
    const saveLabel = s.saved ? 'Đã lưu ✓' : dup ? 'Đã có trong sổ' : 'Lưu';
    const had = data.card ? cardsOf(state, data.head).filter((v) => !(s.saved && v.id === s.saved.id)) : [];
    const hadPos = [...new Set(had.map((v) => posLabel(TA.vocab.normPos(v.pos))).filter(Boolean))];
    const same = hadPos.includes(posLabel(sense && sense.pos));
    const found = data.senses.length || data.rest.length || data.loose.length;
    return html`${title}
      ${searchBar}
      ${s.quick ? renderReturnBanner(s) : ''}
      ${s.quick ? renderQuickTools(s, head) : ''}
      ${panel.tools()}
      ${had.length ? html`<p class="lk__note" data-lk-have>Đã có${same ? ' ·' : ''} ${hadPos.join(', ') || 'trong sổ'}</p>` : ''}
      ${panel.tabs()}
      ${panel.pron((dup && dup.ipa) || '')}
      ${data.also.length ? html`<p class="lk__note">Có thể bạn muốn: ${data.also.map((w, i) => html`${i ? ', ' : ''}<button type="button" class="link-btn" data-lk-also="${w}" lang="en">${w}</button>`)}</p>` : ''}
      ${s.net ? html`<p class="lk__note" role="status">Đang tra trực tuyến… <button type="button" class="link-btn" data-lk-cancel>Huỷ</button></p>` : ''}
      ${offerOnline(s) ? html`<div class="lk__actions"><button type="button" class="btn btn--sm" data-lk-online title="Gửi từ tiếng Anh này ra mạng">Tra trực tuyến</button></div>` : ''}
      ${s.quick && s.readerOpen ? renderReader(s, state, data) : ''}
      ${found ? panel.senses({ saved: !!s.saved }) : html`<p class="lk__note">Chưa có trong từ điển. Lưu mà bỏ trống thì thẻ chưa vào ôn cho tới khi có nghĩa.</p>`}
      ${s.sentence ? html`<p class="lk__ex" lang="en">“${s.sentence}”</p>` : s.blank ? html`<p class="lk__note">Câu này còn chỗ trống (___) nên Nhịp không lấy làm ví dụ.</p>` : ''}
      ${s.quick ? renderQuickDraft(s, data, sense, state) : ''}
      ${needVi ? html`<label class="lk__field"><span>Nghĩa tiếng Việt</span><input class="input" data-lk-vi autocomplete="off" value="${s.userVi}"></label>
        ${found ? html`<p class="lk__note">Để trống thì thẻ dùng nghĩa tiếng Anh của nghĩa đã chọn và vẫn vào ôn.</p>` : ''}` : ''}
      ${panel.quotes()}
      ${panel.more()}
      <div class="lk__actions">
        ${had.length && !s.saved
          ? html`<button type="button" class="btn btn--primary" data-lk-append title="Gộp thêm nghĩa và ví dụ mới vào thẻ đã có (giữ nguyên lịch ôn)">+ Thêm vào thẻ đã có</button>
                 <button type="button" class="btn" data-lk-save data-autofocus aria-pressed="${!!s.saved}">${saveLabel} <kbd>⏎</kbd></button>`
          : html`<button type="button" class="btn btn--primary" data-lk-save data-autofocus aria-pressed="${!!s.saved}">${saveLabel} <kbd>⏎</kbd></button>`}
        <button type="button" class="btn" data-lk-known aria-pressed="${!!known}">${known ? 'Đã biết ✓' : 'Đã biết'} <kbd>K</kbd></button>
      </div>
      <div class="lk__actions"><button type="button" class="link-btn" data-lk-edit>Sửa chi tiết</button></div>
      <p class="lk__keys">${!s.saved && (panel.visible().length > 1 || panel.ui.pick < 0) ? '1–3 chọn nghĩa · ' : ''}R nghe · Esc đóng</p>`;
  }

  const MARKS = ['data-lk-save', 'data-lk-append', 'data-lk-known', 'data-lk-vi', 'data-lk-search-input', 'data-lk-draft', 'data-lk-draft-clear', 'data-lk-mt-fetch', 'data-lk-mt-apply', 'data-lk-paste-input', 'data-lk-paste-clip', 'data-lk-banner-paste', 'data-lk-banner-dismiss', 'data-lk-reopen-popup', 'data-lk-reader-toggle', 'data-lk-reader-pick', 'data-lk-reader-back', 'data-lk-news-paste-toggle', 'data-lk-news-select', 'data-lk-news-api-src', 'data-lk-news-fetch', 'data-lk-news-cancel-fetch', 'data-lk-news-field', 'data-lk-site-select', 'data-lk-open-site', 'data-lk-open-news', 'data-lk-copy-close', 'data-lk-online', 'data-lk-sense', 'data-lk-close', 'data-de-tab', 'data-de-more', 'data-de-fill', 'data-de-source', 'data-de-paste', 'data-de-field', 'data-de-quotes'];
  /** Bộ chọn để trả tiêu điểm về đúng điều khiển sau khi vẽ lại. */
  function markOf(el) {
    const a = el && el.hasAttribute && MARKS.find((m) => el.hasAttribute(m));
    if (!a) return '';
    if (a === 'data-lk-sense') return `[data-lk-sense="${st.panel.ui.pick}"]`;
    if (a === 'data-de-tab') return '[data-de-tab][aria-selected="true"]';
    const v = el.getAttribute ? el.getAttribute(a) : '';
    return v ? `[${a}="${v}"]` : `[${a}]`;
  }

  function draw({ focus = false, focusSel = '' } = {}) {
    if (!box || !st) return;
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const had = active && active !== box && box.contains(active); // tiêu điểm ở chính ô thì để yên
    const value = had ? markOf(active) : '';
    const caret = had && typeof active.selectionStart === 'number'
      ? { start: active.selectionStart, end: typeof active.selectionEnd === 'number' ? active.selectionEnd : active.selectionStart, dir: active.selectionDirection || 'none', scrollTop: active.scrollTop || 0 }
      : null;
    box.innerHTML = String(view(st));
    const target = focusSel || (focus ? '[data-lk-save]' : value || (had ? '[data-lk-save]' : '[data-lk-none]'));
    // Nút Huỷ biến mất khi tải xong hoặc bị huỷ: tiêu điểm về nút tải bên cạnh, không rơi vào Lưu
    const to = box.querySelector(target) || (value === '[data-lk-news-cancel-fetch]' ? box.querySelector('[data-lk-news-fetch]') : null);
    const fallback = !to && had ? box.querySelector('[data-lk-save]') || box.querySelector('[data-lk-close]') : null;
    const chosen = to || fallback;
    if (chosen) {
      chosen.focus({ preventScroll: true });
      if (caret && !focusSel && chosen === to && typeof chosen.setSelectionRange === 'function') {
        try {
          chosen.setSelectionRange(caret.start, caret.end, caret.dir);
          if (caret.scrollTop) chosen.scrollTop = caret.scrollTop;
        } catch { /* loại input không hỗ trợ setSelectionRange */ }
      }
    } else if (focus && box.focus) box.focus({ preventScroll: true }); // đang tra: giữ phím trong ô
    place();
  }

  function place() {
    if (!box || !st || st.quick || !st.rect || !TA.selCard) return;
    const w = box.offsetWidth || 360, h = box.offsetHeight || 260;
    const touch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    const at = TA.selCard.placePill(st.rect, false, w, h, window.innerWidth || 1024, window.innerHeight || 768, touch);
    box.style.setProperty('--lk-x', `${at.x}px`);
    box.style.setProperty('--lk-y', `${at.y}px`);
    box.style.setProperty('--lk-origin', at.y < st.rect.top ? 'bottom' : 'top');
  }

  // ---------- Thao tác ----------
  /** Mỗi lúc một thông báo của ô tra: cái mới thay cái cũ. */
  const toast = (msg, opts) => {
    if (dropToast) dropToast();
    dropToast = TA.ui.toast(msg, opts) || null;
  };
  const backupNote = (max) => (max === 2 ? ' Bộ nhớ trình duyệt đã hơn 7 MB: hãy sao lưu ở Cài đặt.' : '');

  function openDetail(id) {
    const card = TA.store.get().vocab.find((v) => v.id === id);
    close();
    if (card && TA.forms && TA.forms.vocab) TA.forms.vocab({ card });
  }

  /** Chữ gõ ở ô "Nghĩa tiếng Việt" chỉ áp cho nghĩa còn thiếu tiếng Việt (ô đó mới hiện). */
  const typedVi = (s) => ((s.panel.sense() || {}).vi ? '' : s.userVi);
  /** Thẻ đang gắn với ô tra: vừa lưu, hoặc thẻ đã có của nghĩa đang chọn. */
  const current = (s) => {
    const state = TA.store.get();
    const id = s.saved && s.saved.id;
    return (id && state.vocab.find((v) => v.id === id)) || cardFor(state, s.panel.model(), s.panel.sense());
  };

  function doSave() {
    if (!st || st.loading || st.panel.ui.source === 'mw') return;
    const s = st;
    const data = s.panel.model();
    if (s.saved) {
      let ok = false;
      TA.store.update((state) => { ok = unsave(state, s.saved); });
      if (ok) {
        s.saved = null;
        if (s.savedSnapshot) restoreDraftSnapshot(s, s.savedSnapshot, s.picked && s.picked.word);
        refresh();
        toast(`Đã bỏ lưu “${data.head}”`, { type: 'info' });
        return;
      }
      toast('Từ này đã có lịch ôn', { type: 'info' });
      openDetail(s.saved.id);
      return;
    }
    const sense = s.panel.sense();
    const dup = cardFor(TA.store.get(), data, sense);
    if (dup) {
      toast('Từ này đã có lịch ôn', { type: 'info' });
      openDetail(dup.id);
      return;
    }
    const qv = s.quick ? quickValues(s, data, sense) : null;
    // Giữ nguyên meaningLang: 'en' khi chỉ có nghĩa tiếng Anh (không đổ sense.en vào userVi)
    const userVi = qv ? clean(qv.meaning) : typedVi(s);
    if (!sense && allOf(data).length && !clean(userVi) && !(qv && qv.enDef)) {
      toast('Chọn một nghĩa (bấm hoặc phím 1–3), hoặc gõ nghĩa tiếng Việt', { type: 'info' });
      return;
    }
    const senseToSave = qv
      ? {
          ...(sense || {}),
          pos: qv.pos || (sense && sense.pos) || '',
          vi: clean(qv.meaning),
          en: qv.enDef || (sense && sense.en) || '',
          ipa: qv.ipa || (sense && sense.ipa) || '',
          example: qv.example ? { en: qv.example } : (sense && sense.example) || null,
        }
      : sense;
    let rec = null;
    TA.store.update((state) => {
      rec = save(state, { data, sense: senseToSave, userVi, sentence: (qv && qv.example) || s.sentence, sessionId: (qv && qv.sessionId) || s.sessionId, source: s.source, pasted: s.panel.pasted(), collocations: s.colloc, mode: s.panel.fillMode() });
    });
    const savedSnap = snapshotDraft(s);
    const savedKeyWord = (s.picked && s.picked.word) || data.head;
    s.saved = rec;
    s.savedSnapshot = savedSnap;
    s.draftRestored = false;
    s.pasteBox = false;
    s.newsPasteOpen = false;
    // Chỉ xoá sessionStorage ngay khi lưu; giữ s.draft trong bộ nhớ để Hoàn tác / Enter-bỏ-lưu khôi phục đủ IPA, ví dụ
    clearWordDraft(data.head);
    clearWordDraft(s.picked && s.picked.word);
    draw();
    TA.ui.announce(`Đã lưu ${data.head}`);
    toast(`Đã lưu “${data.head}” vào sổ.${backupNote(rec.max)}`, { timeout: UNDO_MS, action: { label: 'Hoàn tác', run: () => {
      let ok = false;
      TA.store.update((state) => { ok = unsave(state, rec); });
      if (!ok) { toast('Từ này đã có lịch ôn, không bỏ lưu được', { type: 'info' }); return; }
      if (st === s) {
        s.saved = null;
        restoreDraftSnapshot(s, savedSnap, savedKeyWord);
        refresh();
      } else {
        restoreDraftSnapshot(s, savedSnap, savedKeyWord);
      }
    } } });
  }

  /** Nút "+" ở cụm từ: thêm vào thẻ đã có, chưa có thì để dành tới lúc lưu. */
  function addColloc(text) {
    const s = st;
    const card = current(s);
    if (!card) {
      if (!s.colloc.includes(text)) s.colloc.push(text);
      toast(`Cụm “${text}” sẽ lưu cùng từ`, { type: 'info' });
      return;
    }
    const have = String(card.collocations || '');
    if (have.toLowerCase().includes(text.toLowerCase())) { toast(`Thẻ đã có cụm “${text}”`, { type: 'info' }); return; }
    TA.store.update((state) => { TA.vocab.update(state, card.id, { collocations: have ? `${have}; ${text}` : text }); });
    toast(`Đã thêm cụm “${text}” vào thẻ`);
  }

  /** Câu vừa dán: thẻ đã có thì lưu ngay, chưa có thì lưu cùng từ. */
  function addPasted(context) {
    const card = current(st);
    if (!card) { toast('Câu sẽ lưu cùng từ khi bạn bấm Lưu', { type: 'info' }); return; }
    TA.store.update((state) => {
      const live = state.vocab.find((v) => v.id === card.id);
      if (!live) return;
      TA.vocab.addContext(live, context);
      if (!live.example) TA.vocab.update(state, live.id, { example: context.sentence });
    });
    toast('Đã lưu câu vào thẻ');
    draw();
  }

  /** Gộp nghĩa/ví dụ/IPA mới vào thẻ đã có (không tạo thẻ trùng, giữ nguyên lịch ôn). */
  function doAppend() {
    if (!st || st.loading || st.panel.ui.source === 'mw') return;
    const s = st;
    const data = s.panel.model();
    const sense = s.panel.sense();
    const existing = cardFor(TA.store.get(), data, sense) || cardsOf(TA.store.get(), data.head)[0];
    if (!existing) { doSave(); return; }
    const qv = quickValues(s, data, sense);
    const addedParts = [];
    TA.store.update((state) => {
      const live = state.vocab.find((v) => v.id === existing.id);
      if (!live) return;
      if (clean(qv.meaning) && TA.vocab.addSense(state, live, { vi: qv.meaning, source: s.pasteSrc || 'nguoi-hoc' }) > 0) addedParts.push('nghĩa');
      if (clean(qv.example)) {
        const ctx = TA.vocab.addContext(live, { sentence: qv.example, confirmed: true, source: { kind: 'lookup', origin: s.pasteSrc ? 'pasted' : 'lookup' } });
        if (ctx && ctx.added) addedParts.push('ví dụ');
        if (!live.example) TA.vocab.update(state, live.id, { example: qv.example });
      }
      if (clean(qv.ipa) && !live.ipa) { TA.vocab.update(state, live.id, { ipa: qv.ipa }); addedParts.push('IPA'); }
      if (clean(qv.pos) && !live.pos) { TA.vocab.update(state, live.id, { pos: qv.pos }); addedParts.push('từ loại'); }
    });
    s.draft = null;
    s.pasteRaw = '';
    s.pasteSrc = '';
    s.pasteBox = false;
    s.newsDraft = null;
    s.newsPasteOpen = false;
    s.draftRestored = false;
    clearWordDraft(data.head);
    clearWordDraft(s.picked && s.picked.word);
    draw();
    toast(addedParts.length ? `Đã thêm ${addedParts.join(', ')} vào thẻ “${data.head}”` : `Thẻ “${data.head}” đã có đủ thông tin này`, { type: addedParts.length ? 'ok' : 'info' });
  }

  /** Áp dụng kết quả phân tích chữ dán từ Cambridge/Oxford/MW vào ô sửa nhanh. */
  function applyPasteText(rawText) {
    if (!st || !TA.vocab || !TA.vocab.parseDictPaste) return false;
    const head = (st.panel.model() && st.panel.model().head) || st.picked.word;
    const parsed = TA.vocab.parseDictPaste(rawText, head);
    if (!parsed.fields.length) {
      if (clean(rawText)) {
        st.pasteBox = true;
        st.pasteRaw = String(rawText || '').slice(0, 4000);
        syncWordDraft(st);
        draw({ focusSel: '[data-lk-paste-input]' });
      }
      toast('Chưa tách được loại từ / IPA / nghĩa / ví dụ. Bạn có thể tự chỉnh trong ô bên dưới.', { type: 'info' });
      return false;
    }
    const d = st.draft || (st.draft = {});
    if (parsed.pos) d.pos = parsed.pos;
    if (parsed.ipa) d.ipa = parsed.ipa;
    if (parsed.meaning) { d.meaning = parsed.meaning; d.meaningLang = ''; st.userVi = parsed.meaning; }
    else if (parsed.enDef && !clean(d.meaning)) { d.meaning = ''; d.enDef = parsed.enDef; d.meaningLang = 'en'; }
    if (parsed.example) d.example = parsed.example;
    d.dirty = true;
    st.draftOpen = true;
    st.pasteSrc = `nguoi-hoc${parsed.detectedFrom !== 'unknown' ? ` · ${parsed.detectedFrom}` : ''}`;
    st.pasteBox = false;
    st.pasteRaw = '';
    syncWordDraft(st);
    draw({ focusSel: '[data-lk-draft="meaning"]' });
    toast(`Đã điền (${parsed.fields.join(', ')}) — nguồn: người học dán`);
    return true;
  }

  /** Chép nhanh dòng định dạng vào clipboard rồi đóng cửa sổ từ điển nhỏ cạnh app (nếu đang mở). */
  async function copyQuickAndClose() {
    if (!st) return;
    const data = st.panel.model();
    const sense = data && st.panel.sense();
    const qv = quickValues(st, data, sense);
    const line = TA.vocab && TA.vocab.formatQuickCopy ? TA.vocab.formatQuickCopy(qv) : `${qv.word} ${qv.meaning}`.trim();
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(line);
        copied = true;
      }
    } catch { copied = false; }
    if (!copied && typeof document !== 'undefined' && document.execCommand) {
      try {
        const ta = document.createElement('textarea');
        ta.value = line; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0';
        document.body.appendChild(ta); ta.select();
        copied = document.execCommand('copy');
        ta.remove();
      } catch { copied = false; }
    }
    const hadLive = !!(TA.mw && (TA.mw.hasLivePopup ? TA.mw.hasLivePopup() : TA.mw.hasPopup && TA.mw.hasPopup()));
    const closedPopup = hadLive ? !!(TA.mw && TA.mw.closePopup && TA.mw.closePopup({ quiet: true })) : false;
    draw();
    if (copied && closedPopup) toast('Đã chép nhanh và đóng cửa sổ từ điển nhỏ.');
    else if (copied) toast('Đã chép nhanh vào bảng nhớ tạm.');
    else toast(`Không chép tự động được: ${line}`, { type: 'info', timeout: 7000 });
  }

  function toggleKnown() {
    if (!st || st.loading || !TA.known || st.panel.ui.source === 'mw') return;
    const s = st, word = s.panel.model().head;
    const words = (TA.store.get().knownWords || {}).words || {};
    const k = TA.known.key(word);
    const prevEntry = Object.hasOwn(words, k) ? { ...words[k] } : null;
    let on = false;
    TA.store.update((state) => { on = TA.known.toggle(state, word, 'lookup'); });
    draw();
    toast(on ? `Đã đánh dấu “${word}” là đã biết` : `Đã bỏ dấu “đã biết” của “${word}”`, { timeout: UNDO_MS, action: { label: 'Hoàn tác', run: () => {
      TA.store.update((state) => {
        if (prevEntry) TA.known.add(state, word, prevEntry.src, prevEntry.at);
        else TA.known.remove(state, word);
      });
      if (st === s) draw();
    } } });
  }

  function choose(n) {
    if (!st || st.loading || st.saved || st.panel.ui.source === 'mw') return;
    if (st.panel.chooseNth(n)) draw();
  }

  /** Chọn câu tốt nhất chứa từ đích trong đoạn báo (≤ 260 ký tự), không cắt mù giữa câu. */
  function bestSentenceFor(en, word) {
    const t = clean(en);
    if (!t || t.length <= 260) return t;
    const parts = t.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);
    const hit = word && TA.vocab && TA.vocab.clozeRe ? parts.find((p) => { const re = TA.vocab.clozeRe(p, word); return re && re.test(p); }) : '';
    const pick = hit || parts[0] || t;
    return pick.slice(0, 260);
  }

  /** Phím trong ô tra → 'close' | 'save' | 'known' | 'speak' | 'sense:n' | 'ignore' | null (để trình duyệt xử lý). */
  function keyAction(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return null;
    if (e.key === 'Escape') return 'close';
    const t = e.target || {};
    if (e.key === 'Enter') {
      if (e.isComposing || e.keyCode === 229) return null;
      if (e.repeat) return 'ignore';
      // Ô tìm nhanh, ô dán, ô sửa đoạn báo, dropdown giữ hành vi Enter của form/riêng nó — không lưu nhầm từ cũ
      if (t.tagName === 'SELECT') return null;
      if (t.hasAttribute && (t.hasAttribute('data-lk-search-input') || t.hasAttribute('data-lk-paste-input'))) return null;
      if (t.dataset && (t.dataset.lkNewsField || t.dataset.lkDraft)) return null;
      // Nút phụ (Đóng, Đã biết, nghĩa…), liên kết, khối gập giữ hành vi Enter của chính nó
      if (t.tagName === 'A' || t.tagName === 'SUMMARY' || t.tagName === 'TEXTAREA' || (t.tagName === 'BUTTON' && !(t.hasAttribute && t.hasAttribute('data-lk-save')))) return null;
      return 'save';
    }
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || e.isComposing || e.keyCode === 229) return null;
    const act = e.key === 'k' || e.key === 'K' ? 'known' : e.key === 'r' || e.key === 'R' ? 'speak' : /^[1-3]$/.test(e.key) ? `sense:${Number(e.key) - 1}` : null;
    return act && e.repeat ? 'ignore' : act;
  }

  function onKey(e) {
    if (!st) return;
    // Phím trong ô tra không chạy tiếp xuống màn đang mở (R, Enter, 1–3 của màn ôn)
    if (!e.ctrlKey && !e.metaKey && !e.altKey) e.stopPropagation();
    if (st.empty) {
      if (e.key === 'Escape') { e.preventDefault(); close({ restore: true }); }
      return;
    }
    if (st.panel && st.panel.tabKey(e)) { e.preventDefault(); return; }
    // Enter trong ô dán câu lưu câu, không lưu thẻ
    const t = e.target || {};
    if (e.key === 'Enter' && t.dataset && t.dataset.deField && t.tagName === 'INPUT') {
      e.preventDefault();
      if (!e.isComposing && e.keyCode !== 229 && !e.repeat) box.querySelector('[data-de-paste-save]')?.click();
      return;
    }
    const act = keyAction(e);
    if (!act) return;
    e.preventDefault();
    if (act === 'close') close({ restore: true });
    else if (act === 'save') doSave();
    else if (act === 'known') toggleKnown();
    else if (act === 'speak') {
      if (st.panel.ui.source === 'mw') { st.panel.mwAudio(); return; }
      const b = box.querySelector('[data-action="speak"]');
      if (b) TA.ui.speakFrom(b);
    } else if (act.startsWith('sense:')) choose(Number(act.slice(6)));
  }

  function onClick(e) {
    if (!st || e.detail > 1) return; // cú bấm thứ hai của bấm đúp không được bỏ lưu ngay thẻ vừa lưu
    const t = e.target;
    const hit = (sel) => t.closest && t.closest(sel);
    if (hit('[data-lk-close]')) { close({ restore: true }); return; }
    if (hit('[data-lk-save]')) { doSave(); return; }
    if (hit('[data-lk-append]')) { doAppend(); return; }
    if (hit('[data-lk-known]')) { toggleKnown(); return; }
    if (hit('[data-lk-open-site]')) {
      const b = hit('[data-lk-open-site]');
      const sel = box && box.querySelector('[data-lk-site-select]');
      const site = (sel && sel.value) || (TA.mw && TA.mw.preferredSite ? TA.mw.preferredSite() : 'mw');
      const word = b.dataset.extWord || (st.panel.model() && st.panel.model().head) || st.picked.word;
      if (TA.mw && TA.mw.setPreferredSite) TA.mw.setPreferredSite(site);
      if (TA.mw && TA.mw.openSite && TA.mw.openSite(site, word)) {
        const info = (TA.mw.lastPopupInfo && TA.mw.lastPopupInfo()) || { kind: 'dict', site, name: (TA.mw.EXT_SITES && TA.mw.EXT_SITES[site] && TA.mw.EXT_SITES[site].name) || site, word, at: Date.now() };
        st.awaitingPopup = info;
        st.returnBanner = null;
      }
      draw();
      return;
    }
    if (hit('[data-lk-reopen-popup]')) {
      const last = TA.mw && TA.mw.lastPopupInfo ? TA.mw.lastPopupInfo() : null;
      if (last) {
        const word = (st.panel.model() && st.panel.model().head) || st.picked.word || last.word;
        const ok = last.kind === 'news'
          ? (TA.mw.openNews && TA.mw.openNews(last.site, word))
          : (TA.mw.openSite && TA.mw.openSite(last.site, word));
        if (ok) {
          const info = (TA.mw.lastPopupInfo && TA.mw.lastPopupInfo()) || { ...last, word, at: Date.now() };
          st.awaitingPopup = info;
          st.returnBanner = null;
        }
      }
      draw({ focusSel: '[data-lk-open-site]' }); // nút “Mở lại” biến mất khi cửa sổ đã mở: không để tiêu điểm rơi vào Lưu
      return;
    }
    if (hit('[data-lk-banner-dismiss]')) {
      st.dismissedPopupAt = (st.returnBanner && st.returnBanner.at) || Date.now();
      st.returnBanner = null;
      draw({ focusSel: '[data-lk-paste-clip]' });
      return;
    }
    if (hit('[data-lk-banner-paste]')) {
      const mine = st;
      const b = mine.returnBanner;
      if (!b) return;
      const finishNews = (txt) => {
        if (st !== mine) return;
        const outletFallback = (TA.mw && TA.mw.NEWS_SITES && TA.mw.NEWS_SITES[b.site] && TA.mw.NEWS_SITES[b.site].short) || b.name || '';
        const cleanedTxt = clean(txt).slice(0, 1200);
        mine.readerOpen = true;
        mine.newsPasteOpen = true;
        if (cleanedTxt) {
          // Dán đoạn báo mới từ banner → cập nhật outlet/url theo đúng nguồn của banner
          mine.newsDraft = { text: cleanedTxt, outlet: outletFallback, url: '' };
        } else {
          // Clipboard rỗng hoặc không đọc được → giữ nguyên nháp đoạn báo đang gõ
          const prev = mine.newsDraft || {};
          mine.newsDraft = {
            text: prev.text || '',
            outlet: prev.outlet || outletFallback,
            url: prev.url || '',
          };
        }
        mine.returnBanner = null;
        mine.dismissedPopupAt = b.at || Date.now();
        syncWordDraft(mine);
        draw({ focusSel: '[data-lk-news-field="text"]' });
      };
      const finishDictFallback = () => {
        if (st !== mine) return;
        mine.returnBanner = null;
        mine.dismissedPopupAt = b.at || Date.now();
        mine.pasteBox = true;
        draw({ focusSel: '[data-lk-paste-input]' });
        toast('Không đọc tự động được bảng nhớ tạm — hãy bấm Ctrl+V vào ô bên dưới.', { type: 'info' });
      };
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.readText) {
        navigator.clipboard.readText().then((txt) => {
          if (st !== mine) return;
          if (b.kind === 'news') {
            finishNews(txt);
            toast(clean(txt) ? 'Đã dán đoạn báo vào khung — kiểm tra rồi bấm Lưu.' : 'Bảng nhớ tạm trống — hãy dán đoạn báo (Ctrl+V).', { type: clean(txt) ? 'ok' : 'info' });
          } else if (clean(txt)) {
            mine.returnBanner = null;
            mine.dismissedPopupAt = b.at || Date.now();
            applyPasteText(txt);
          } else {
            finishDictFallback();
          }
        }).catch(() => {
          if (st !== mine) return;
          if (b.kind === 'news') {
            finishNews('');
            toast('Không đọc tự động được bảng nhớ tạm — hãy bấm Ctrl+V vào ô đoạn báo.', { type: 'info' });
          } else {
            finishDictFallback();
          }
        });
      } else if (b.kind === 'news') {
        finishNews('');
        toast('Không đọc tự động được bảng nhớ tạm — hãy bấm Ctrl+V vào ô đoạn báo.', { type: 'info' });
      } else {
        finishDictFallback();
      }
      return;
    }
    if (hit('[data-lk-draft-clear]')) {
      const head = (st.panel.model() && st.panel.model().head) || st.picked.word;
      st.draft = null;
      st.userVi = '';
      st.pasteRaw = '';
      st.pasteSrc = '';
      st.pasteBox = false;
      st.newsDraft = null;
      st.newsPasteOpen = false;
      st.draftRestored = false;
      clearWordDraft(head);
      clearWordDraft(st.picked && st.picked.word);
      draw({ focusSel: '[data-lk-draft="meaning"]' });
      toast(`Đã xoá nháp của “${head}”.`, { type: 'info' });
      return;
    }
    if (hit('[data-lk-copy-close]')) { copyQuickAndClose(); return; }
    if (hit('[data-lk-paste-clip]')) {
      const mine = st;
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.readText) {
        navigator.clipboard.readText().then((txt) => {
          if (st !== mine) return; // ô tra đã đóng hoặc đổi sang từ khác
          if (clean(txt)) applyPasteText(txt);
          else { mine.pasteBox = true; draw({ focusSel: '[data-lk-paste-input]' }); }
        }).catch(() => {
          if (st !== mine) return;
          mine.pasteBox = true;
          draw({ focusSel: '[data-lk-paste-input]' });
        });
      } else { mine.pasteBox = true; draw({ focusSel: '[data-lk-paste-input]' }); }
      return;
    }
    if (hit('[data-lk-paste-apply]')) {
      const ta = box && box.querySelector('[data-lk-paste-input]');
      applyPasteText(ta ? ta.value : (st.pasteRaw || ''));
      return;
    }
    if (hit('[data-lk-paste-cancel]')) { st.pasteBox = false; st.pasteRaw = ''; syncWordDraft(st); draw({ focusSel: '[data-lk-paste-clip]' }); return; }
    if (hit('[data-lk-reader-toggle]')) { st.readerOpen = !st.readerOpen; st.readerIdx = null; draw({ focusSel: '[data-lk-reader-toggle]' }); return; }
    if (hit('[data-lk-open-news]')) {
      const b = hit('[data-lk-open-news]');
      const sel = box && box.querySelector('[data-lk-news-select]');
      const site = (sel && sel.value) || (TA.mw && TA.mw.preferredNewsSite ? TA.mw.preferredNewsSite() : 'gnews');
      const word = b.dataset.newsWord || (st.panel.model() && st.panel.model().head) || st.picked.word;
      if (TA.mw && TA.mw.setPreferredNewsSite) TA.mw.setPreferredNewsSite(site);
      if (TA.mw && TA.mw.openNews && TA.mw.openNews(site, word)) {
        const info = (TA.mw.lastPopupInfo && TA.mw.lastPopupInfo()) || { kind: 'news', site, name: (TA.mw.NEWS_SITES && TA.mw.NEWS_SITES[site] && TA.mw.NEWS_SITES[site].name) || site, word, at: Date.now() };
        st.awaitingPopup = info;
        st.returnBanner = null;
      }
      draw();
      return;
    }
    if (hit('[data-lk-news-paste-toggle]')) {
      st.newsPasteOpen = !st.newsPasteOpen;
      if (st.newsPasteOpen && !st.newsDraft) {
        const cur = TA.mw && TA.mw.preferredNewsSite ? TA.mw.preferredNewsSite() : 'gnews';
        const info = TA.mw && TA.mw.NEWS_SITES && TA.mw.NEWS_SITES[cur];
        st.newsDraft = { text: '', outlet: (info && info.short) || '', url: '' };
      }
      draw({ focusSel: st.newsPasteOpen ? '[data-lk-news-field="text"]' : '[data-lk-news-paste-toggle]' });
      return;
    }
    if (hit('[data-lk-news-cancel]')) { st.newsPasteOpen = false; st.newsDraft = null; syncWordDraft(st); draw({ focusSel: '[data-lk-news-paste-toggle]' }); return; }
    if (hit('[data-lk-news-save]')) {
      const d = st.newsDraft || {};
      const en = clean(d.text).slice(0, 1200);
      if (!en) { toast('Hãy dán đoạn báo tiếng Anh trước đã.', { type: 'info' }); return; }
      const urlRaw = clean(d.url);
      if (urlRaw && (!/^https:\/\/[^\s]+$/i.test(urlRaw) || !TA.util.normalizeLink(urlRaw).ok)) {
        toast('Link báo phải bắt đầu bằng https://', { type: 'info' }); return;
      }
      const head = (st.panel.model() && st.panel.model().head) || st.picked.word;
      const best = bestSentenceFor(en, head);
      const outlet = clean(d.outlet).slice(0, 80) || 'Báo (bạn dán)';
      // Không bịa ngày xuất bản (published); context.at tự ghi ngày người học dán
      const item = { en, vi: '', outlet, date: '', license: 'nguoi-hoc', kind: 'press', url: urlRaw };
      (st.localExcerpts ||= []).unshift(item);
      const card = current(st);
      if (card) {
        TA.store.update((state) => {
          const live = state.vocab.find((v) => v.id === card.id);
          if (!live) return;
          TA.vocab.addContext(live, { sentence: best, confirmed: true, source: { kind: 'press', origin: 'pasted', outlet, ...(urlRaw ? { url: urlRaw } : {}), license: 'nguoi-hoc' } });
          if (!live.example) TA.vocab.update(state, live.id, { example: best });
        });
      }
      (st.draft ||= {}).example = st.draft.example || best;
      if (!st.saved && st.draft.example) st.draft.dirty = true;
      st.newsPasteOpen = false;
      st.newsDraft = null;
      st.readerIdx = 0;
      syncWordDraft(st);
      draw({ focusSel: '[data-lk-reader-back]' });
      toast(card ? 'Đã lưu đoạn báo vào thẻ và ô ví dụ.' : 'Đã thêm đoạn báo để đọc & dùng làm ví dụ (nhãn: nguoi-hoc).');
      return;
    }
    if (hit('[data-lk-reader-pick]')) { st.readerIdx = Number(hit('[data-lk-reader-pick]').dataset.lkReaderPick); draw({ focusSel: '[data-lk-reader-back]' }); return; }
    if (hit('[data-lk-reader-back]')) { const from = st.readerIdx; st.readerIdx = null; draw({ focusSel: from == null ? '[data-lk-reader-toggle]' : `[data-lk-reader-pick="${from}"]` }); return; }
    if (hit('[data-lk-news-cancel-fetch]')) {
      if (st.newsNet) { st.newsNet.abort(); st.newsNet = null; }
      st.newsLoading = false;
      draw();
      return;
    }
    if (hit('[data-lk-news-fetch]')) {
      if (!st.loading && !st.newsLoading && serverMode() && !locked()) {
        const sel = box && box.querySelector('[data-lk-news-api-src]');
        const src = (sel && sel.value) || st.newsApiSrc || 'all';
        st.newsApiSrc = src;
        fetchNewsApi(st, src);
      }
      return;
    }
    if (hit('[data-lk-mt-fetch]')) {
      if (!st.loading && !st.mtLoading && serverMode() && !locked()) fetchTranslateApi(st);
      return;
    }
    if (hit('[data-lk-mt-apply]')) {
      const mt = st.mtResult;
      if (mt && clean(mt.vi)) {
        const vi = clean(mt.vi);
        const d = (st.draft ||= {});
        d.meaning = vi;
        d.meaningLang = '';
        d.dirty = true;
        st.userVi = vi;
        st.draftOpen = true;
        syncWordDraft(st);
        draw({ focusSel: '[data-lk-draft="meaning"]' });
        toast('Đã điền gợi ý dịch máy vào ô nghĩa — kiểm tra trước khi lưu.', { type: 'info' });
      }
      return;
    }
    if (hit('[data-lk-reader-use]')) {
      const head = (st.panel.model() && st.panel.model().head) || st.picked.word;
      const list = allExcerpts(st, TA.store.get(), st.panel.model());
      const item = list[Number(hit('[data-lk-reader-use]').dataset.lkReaderUse)];
      if (item && !item.ephemeral) { (st.draft ||= {}).example = bestSentenceFor(item.en, head); st.draft.dirty = true; st.readerOpen = false; st.readerIdx = null; syncWordDraft(st); draw(); toast('Đã đưa câu vào ô ví dụ'); }
      return;
    }
    if (hit('[data-lk-also]')) { open({ ...st.picked, word: hit('[data-lk-also]').dataset.lkAlso, returnFocus: st.returnFocus, returnKey: st.returnKey }); return; }
    if (hit('[data-lk-cancel]')) { if (st.net) st.net.abort(); st.net = null; draw(); return; }
    if (hit('[data-lk-online]')) { if (!st.loading && !st.net) { st.panel.loadPress(); lookOnline(st, { asked: true }); } return; }
    if (hit('[data-action="speak"]')) { TA.ui.speakFrom(hit('[data-action="speak"]')); return; }
    if (hit('[data-lk-edit]')) {
      const s = st;
      const card = !s.loading && current(s);
      if (card) { openDetail(card.id); return; }
      const sense = s.loading ? null : s.panel.sense();
      const data = s.panel.model();
      close();
      const exampleNote = s.blank ? 'Câu này còn chỗ trống (___) nên Nhịp không lấy làm ví dụ. Bạn có thể tự gõ câu hoàn chỉnh vào đây.' : '';
      const plan = E.planSave(sense, sense && sense.vi ? '' : s.userVi, s.panel.fillMode());
      const pasted = s.loading ? null : s.panel.pasted();
      if (TA.forms && TA.forms.vocab) TA.forms.vocab({ preset: {
        word: data ? data.head : s.picked.word, ...plan, pos: (sense && sense.pos) || '',
        example: (pasted && pasted.sentence) || s.sentence, exampleNote: pasted ? '' : exampleNote,
        collocations: s.colloc.join('; '), contexts: contextsOf(s.sentence, s.source, pasted),
      }, sessionId: s.sessionId || undefined });
      return;
    }
    if (st.loading) return;
    const got = st.panel.click(t);
    if (!got) return;
    if (got.type === 'save') doSave();
    else if (got.type === 'colloc') addColloc(got.text);
    else if (got.type === 'paste') addPasted(got.context);
    else if (got.type === 'mw-add') {
      const s = st;
      const pasted = s.panel.pasted();
      close();
      // Chỉ mang dữ liệu của người học, không mang gì của Merriam-Webster ngoài từ và từ loại
      if (TA.forms && TA.forms.vocab) TA.forms.vocab({ preset: {
        word: got.word, pos: got.pos, example: (pasted && pasted.sentence) || s.sentence,
        collocations: s.colloc.join('; '), contexts: contextsOf(s.sentence, s.source, pasted),
      }, sessionId: s.sessionId || undefined });
    }
  }

  // ---------- Mở / đóng ----------
  /** Chỗ trả tiêu điểm: phần tử cũ, hoặc phần tử tương ứng khi trang đã vẽ lại sau khi lưu. */
  function focusTarget({ returnFocus: el, returnKey }) {
    if (!el || el.isConnected !== false) return el;
    const main = document.getElementById('app-main');
    return (returnKey && TA.router.findByKey(returnKey, main)) || main;
  }

  function close({ restore = false } = {}) {
    if (!box) return;
    if (st && st.quick && !st.empty && !st.saved && hasUnsavedDraft(st)) syncWordDraft(st);
    if (st) {
      if (st.net && st.net.abort) st.net.abort();
      if (st.newsNet && st.newsNet.abort) st.newsNet.abort();
      if (st.mtNet && st.mtNet.abort) st.mtNet.abort();
    }
    const back = restore && st ? focusTarget(st) : null;
    st = null;
    if (watcher) { watcher.disconnect(); watcher = null; }
    box.remove();
    box = null;
    if (document.body.classList) document.body.classList.remove('lk-open');
    if (back && back.focus) back.focus({ preventScroll: true });
  }

  function sourceOf(sessionId) {
    const cur = TA.router && TA.router.current;
    const page = cur && cur.page && cur.page.id;
    const kind = page === 'exam' || page === 'quiz' ? 'exam' : page === 'dictation' ? 'dictation' : sessionId ? 'session' : 'lookup';
    const id = (cur && cur.params && cur.params.id) || sessionId;
    return { kind, ...(kind !== 'lookup' && id ? { id } : {}) };
  }

  function lookupAll(word, state, sessionId, remote) {
    const hasWebVi = E.hasOnlineWiktVi ? E.hasOnlineWiktVi(remote) : false;
    const vi = !hasWebVi ? (TA.dict && TA.dict.currentVi ? TA.dict.currentVi() : undefined) : null;
    const core = TA.dict && TA.dict.lookupCore ? TA.dict.lookupCore(word, '', TA.dict.current ? TA.dict.current() : undefined, vi) : null;
    return gather(state, word, {
      sessionId, core, view: remote, learner: TA.dict.lookupLearner(word),
      vd: TA.visualDict && TA.visualDict.isLoaded() ? TA.visualDict.findWord(word) : null,
      content: window.TA_CONTENT,
    });
  }

  /** Vẽ lại sau khi sổ đổi (bỏ lưu): thẻ không còn nên nghĩa lấy lại từ các nguồn. */
  function refresh() {
    if (!st) return;
    st.panel.set(lookupAll(st.picked.word, TA.store.get(), st.sessionId, st.remote));
    draw();
  }

  /** Tải câu báo thật qua /api/news (chỉ khi người học bấm nút trong chế độ máy chủ). */
  async function fetchNewsApi(s, src = 'all') {
    if (!serverMode() || locked() || typeof fetch !== 'function') return;
    if (s.newsNet && s.newsNet.abort) s.newsNet.abort();
    const ctl = typeof AbortController === 'function' ? new AbortController() : { abort() {}, signal: undefined };
    const word = clean((s.panel.model() && s.panel.model().head) || s.picked.word);
    if (!word) return;
    s.newsNet = ctl;
    s.newsLoading = true;
    s.newsError = '';
    s.newsNoKey = false;
    s.newsPartialErr = '';
    s.newsFetchedEmpty = false;
    s.readerIdx = null;
    draw();
    let timer = null;
    if (ctl.signal && typeof setTimeout === 'function') {
      timer = setTimeout(() => { try { ctl.abort(); } catch { /* noop */ } }, NEWS_API_TIMEOUT_MS);
    }
    try {
      const url = `/api/news?${new URLSearchParams({ w: word, src, online: '1' })}`;
      const r = await fetch(url, { credentials: 'same-origin', ...(ctl.signal ? { signal: ctl.signal } : {}) });
      const j = await r.json().catch(() => ({}));
      if (st !== s || s.newsNet !== ctl) return;
      if (!r.ok) {
        if (r.status === 403 && j.code === 'online-off') s.newsError = j.error || 'Tra trực tuyến đang tắt. Bật trong Cài đặt → Từ điển.';
        else s.newsError = j.error || `Không tải được câu báo thật (HTTP ${r.status}).`;
        return;
      }
      const srcs = Array.isArray(j.sources) ? j.sources : [];
      s.newsNoKey = srcs.some((x) => x && x.id === 'guardian' && x.status === 'no-key');
      const errs = srcs.filter((x) => x && x.status === 'error');
      if (errs.length) {
        s.newsPartialErr = `Chưa tải được từ: ${errs.map((x) => NEWS_SRC_NAMES[x.id] || x.id).join(', ')}.`;
      }
      const items = Array.isArray(j.items) ? j.items : [];
      s.newsItems = items.map((it) => ({
        en: clean(it.excerpt || it.en || ''),
        vi: '',
        title: clean(it.title || ''),
        outlet: clean(it.outlet || NEWS_SRC_NAMES[it.source] || it.source || 'Báo chí'),
        date: clean(it.date || ''),
        author: clean(it.author || ''),
        license: clean(it.license || ''),
        url: clean(it.url || ''),
        source: clean(it.source || ''),
        ephemeral: !!it.ephemeral,
        kind: 'news-api',
      })).filter((it) => it.en);
      s.newsFetchedEmpty = s.newsItems.length === 0;
    } catch (e) {
      if (st !== s || s.newsNet !== ctl) return;
      if (e && e.name === 'AbortError') s.newsError = 'Đã dừng hoặc quá thời gian chờ nguồn báo (20 giây).';
      else s.newsError = 'Không kết nối được nguồn báo thật. Kiểm tra mạng rồi thử lại.';
    } finally {
      if (timer) clearTimeout(timer);
      if (st === s && s.newsNet === ctl) {
        s.newsNet = null;
        s.newsLoading = false;
        draw();
      }
    }
  }

  /** Dịch nhanh một từ qua /api/translate (MyMemory, chỉ khi người học bấm nút trong chế độ máy chủ). */
  async function fetchTranslateApi(s) {
    if (!serverMode() || locked() || typeof fetch !== 'function') return;
    const q = clean((s.panel.model() && s.panel.model().head) || s.picked.word);
    if (!q) return;
    if (utf8Bytes(q) > MT_MAX_BYTES) {
      s.mtError = `Từ/cụm từ quá dài (tối đa ${MT_MAX_BYTES} byte UTF-8).`;
      s.mtResult = null;
      draw();
      return;
    }
    if (s.mtNet && s.mtNet.abort) s.mtNet.abort();
    const ctl = typeof AbortController === 'function' ? new AbortController() : { abort() {}, signal: undefined };
    s.mtNet = ctl;
    s.mtLoading = true;
    s.mtError = '';
    s.mtResult = null;
    draw();
    let timer = null;
    if (ctl.signal && typeof setTimeout === 'function') {
      timer = setTimeout(() => { try { ctl.abort(); } catch { /* noop */ } }, MT_TIMEOUT_MS);
    }
    try {
      const url = `/api/translate?${new URLSearchParams({ q, online: '1' })}`;
      const r = await fetch(url, { credentials: 'same-origin', ...(ctl.signal ? { signal: ctl.signal } : {}) });
      const j = await r.json().catch(() => ({}));
      if (st !== s || s.mtNet !== ctl) return;
      if (!r.ok) {
        if (r.status === 429) s.mtError = j.error || 'MyMemory đã hết lượt dịch miễn phí hôm nay.';
        else if (r.status === 403 && j.code === 'online-off') s.mtError = j.error || 'Tra trực tuyến đang tắt. Bật trong Cài đặt → Từ điển.';
        else s.mtError = j.error || `Không dịch được qua MyMemory (HTTP ${r.status}).`;
        return;
      }
      if (!clean(j.vi)) {
        s.mtError = 'MyMemory không trả bản dịch.';
        return;
      }
      s.mtResult = {
        q,
        vi: clean(j.vi),
        machineHint: true,
        source: j.source || 'MyMemory',
        label: j.label || 'Gợi ý dịch máy (MyMemory)',
      };
    } catch (e) {
      if (st !== s || s.mtNet !== ctl) return;
      if (e && e.name === 'AbortError') s.mtError = 'Quá thời gian chờ MyMemory, thử lại sau.';
      else s.mtError = 'Không kết nối được dịch máy. Kiểm tra mạng rồi thử lại.';
    } finally {
      if (timer) clearTimeout(timer);
      if (st === s && s.mtNet === ctl) {
        s.mtNet = null;
        s.mtLoading = false;
        draw();
      }
    }
  }

  /** Tra trực tuyến cho ô đang mở; huỷ hoặc mất mạng thì giữ nghĩa trên máy. */
  async function lookOnline(s, { asked = false } = {}) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : { abort() {} };
    s.net = ctl;
    draw();
    const word = s.picked.word;
    try {
      const r = await TA.wordTools.dict(word, '', { online: true, signal: ctl.signal });
      if (st !== s || s.net !== ctl) return;
      s.net = null;
      s.online = true;
      if (!s.saved && r && r.view) {
        s.remote = r.view;
        s.panel.set(lookupAll(word, TA.store.get(), s.sessionId, s.remote));
      }
      draw();
    } catch {
      if (st !== s || s.net !== ctl) return;
      s.net = null;
      draw();
      if (asked) toast('Không tra trực tuyến được, vẫn giữ nghĩa trên máy', { type: 'info' });
    }
  }

  /** Mở ô tra cho { word, sentence, sessionId, blank, rect }; resolve khi đã hiện xong nghĩa. */
  async function open(picked) {
    const word = clean(picked && picked.word);
    if (!word || locked() || typeof document === 'undefined' || !document.body) return;
    const returnFocus = picked.returnFocus || document.activeElement;
    const main = document.getElementById('app-main');
    const returnKey = picked.returnKey || (main && TA.router && TA.router.focusKey ? TA.router.focusKey(returnFocus, main) : null);
    const wasDrawerOpen = !!(picked.quick && st && st.quick && box && box.classList && box.classList.contains('lk--drawer'));
    close();
    const sentence = /_{2,}|-{4,}/.test(picked.sentence || '') ? '' : clean(picked.sentence);
    box = document.createElement('div');
    box.className = picked.quick ? (wasDrawerOpen ? 'lk lk--drawer is-swapping' : 'lk lk--drawer') : 'lk';
    box.tabIndex = -1; // bấm vào chữ thì tiêu điểm ở lại ô, phím không lọt xuống màn ôn
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-labelledby', 'lk-title');
    box.addEventListener('keydown', onKey);
    box.addEventListener('click', onClick);
    box.addEventListener('submit', (e) => {
      if (!st || !e.target || !e.target.matches || !e.target.matches('[data-lk-search-form]')) return;
      e.preventDefault();
      const inp = box.querySelector('[data-lk-search-input]');
      const next = clean(inp ? inp.value : '');
      // Tìm từ mới: KHÔNG mang sentence/blank/rect của từ cũ sang
      if (next) open({ word: next, quick: true, sessionId: st.sessionId, returnFocus: st.returnFocus, returnKey: st.returnKey });
    });
    box.addEventListener('input', (e) => {
      if (!st) return;
      const t = e.target;
      if (t.hasAttribute && t.hasAttribute('data-lk-vi')) st.userVi = t.value;
      else if (t.hasAttribute && t.hasAttribute('data-lk-search-input')) st.searchText = t.value;
      else if (t.hasAttribute && t.hasAttribute('data-lk-paste-input')) { st.pasteRaw = t.value; syncWordDraft(st); }
      else if (t.dataset && t.dataset.lkNewsField) { (st.newsDraft ||= {})[t.dataset.lkNewsField] = t.value; syncWordDraft(st); }
      else if (t.dataset && t.dataset.lkDraft) {
        const d = (st.draft ||= {});
        d[t.dataset.lkDraft] = t.value;
        d.dirty = true;
        if (t.dataset.lkDraft === 'meaning') { st.userVi = t.value; d.meaningLang = ''; }
        syncWordDraft(st);
      } else st.panel.input(t);
    });
    box.addEventListener('change', (e) => {
      if (!st || !e.target) return;
      if (e.target.hasAttribute && e.target.hasAttribute('data-lk-site-select')) {
        if (TA.mw && TA.mw.setPreferredSite) TA.mw.setPreferredSite(e.target.value);
        return;
      }
      if (e.target.hasAttribute && e.target.hasAttribute('data-lk-news-select')) {
        if (TA.mw && TA.mw.setPreferredNewsSite) TA.mw.setPreferredNewsSite(e.target.value);
        return;
      }
      if (e.target.hasAttribute && e.target.hasAttribute('data-lk-news-api-src')) {
        st.newsApiSrc = e.target.value;
        return;
      }
      if (!e.target.dataset || !e.target.dataset.lkDraft) return;
      const d = (st.draft ||= {});
      d[e.target.dataset.lkDraft] = e.target.value;
      d.dirty = true;
      syncWordDraft(st);
    });
    box.addEventListener('toggle', (e) => {
      if (!st || !e.target || !e.target.classList) return;
      if (e.target.classList.contains('de-more')) { st.panel.toggled(e.target.open); place(); }
      else if (e.target.classList.contains('lk-draft-details')) st.draftOpen = !!e.target.open;
    }, true);
    document.body.appendChild(box);
    if (document.body.classList) document.body.classList.add('lk-open'); // css/tu-vung.css đưa toast ra khỏi ngăn đáy
    const restored = picked.quick ? loadWordDraft(word) : null;
    const restoredDraft = restored && restored.draft ? { ...restored.draft } : null;
    const restoredNews = restored && restored.newsDraft ? { ...restored.newsDraft } : null;
    const restoredPaste = restored && restored.pasteRaw ? restored.pasteRaw : '';
    const lastPopAt = (TA.mw && TA.mw.lastPopupInfo && (TA.mw.lastPopupInfo() || {}).at) || 0;
    const mine = st = {
      hash: location.hash, picked: { ...picked, word }, sentence, blank: !!picked.blank || (!sentence && !!clean(picked.sentence)),
      sessionId: picked.sessionId || null, source: sourceOf(picked.sessionId), rect: picked.rect || null, returnFocus, returnKey,
      quick: !!picked.quick, searchText: word,
      draft: restoredDraft, draftOpen: !!(restoredDraft && (restoredDraft.dirty || clean(restoredDraft.meaning) || clean(restoredDraft.example) || clean(restoredDraft.ipa) || clean(restoredDraft.pos))),
      draftRestored: !!restored,
      pasteBox: !!clean(restoredPaste), pasteRaw: restoredPaste, pasteSrc: (restored && restored.pasteSrc) || '',
      readerOpen: !!(restoredNews && clean(restoredNews.text)), readerIdx: null,
      newsPasteOpen: !!(restoredNews && clean(restoredNews.text)), newsDraft: restoredNews,
      awaitingPopup: null, returnBanner: null, seenPopupAt: lastPopAt, dismissedPopupAt: 0,
      localExcerpts: [],
      newsApiSrc: 'all', newsItems: [], newsLoading: false, newsNet: null, newsError: '', newsNoKey: false, newsPartialErr: '', newsFetchedEmpty: false,
      mtLoading: false, mtNet: null, mtResult: null, mtError: '',
      userVi: (restoredDraft && restoredDraft.meaning) || '', saved: null, loading: true, remote: null, net: null, online: false, colloc: [],
      panel: E.panel({ mode: 'lookup', redraw: () => { if (st === mine) draw(); } }),
    };
    if (typeof MutationObserver === 'function') {
      // Hộp thoại, bảng trượt hay bảng lệnh mở ra thì ô tra đóng ngay
      watcher = new MutationObserver(() => { if (document.querySelector('.panel, dialog[open], .palette')) close(); });
      watcher.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
    }
    draw({ focus: true });
    if (TA.dict.ensureVi) Promise.resolve(TA.dict.ensureVi()).catch(() => null);
    await Promise.all([TA.dict.ensureCore(), TA.dict.ensureLearner()].map((p) => Promise.resolve(p).catch(() => null)));
    if (st !== mine) return;
    mine.panel.set(lookupAll(word, TA.store.get(), mine.sessionId, null));
    mine.loading = false;
    draw({ focus: true });
    if (TA.visualDict && TA.storage && TA.storage.mode === 'server' && !TA.visualDict.isLoaded() && !TA.visualDict.isUnavailable()) TA.visualDict.ensure();
    if (!TA.wordTools) return;
    mine.panel.loadKeys();
    // Hỏi mạng chỉ khi người học đã bật tra trực tuyến
    if (!TA.wordTools.onlineAllowed()) return;
    mine.panel.loadPress();
    const data = mine.panel.model();
    if (data.card || data.senses.some((x) => x.vi)) return;
    await lookOnline(mine);
  }

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('pointerdown', (e) => {
      if (box && !box.contains(e.target) && !(e.target.closest && e.target.closest('.sel-card-btn, .toast')) && !hasUnsavedDraft(st)) close();
    }, true);
    // Sang ô nhập khác thì đóng (trừ khi ngăn kéo nhanh còn bản nháp chưa lưu)
    document.addEventListener('focusin', (e) => {
      if (box && !box.contains(e.target) && e.target.matches && e.target.matches('input, textarea, select, [contenteditable]') && !hasUnsavedDraft(st)) close();
    });
    // Esc khi tiêu điểm đã ra ngoài (ví dụ sau khi chọn lại chữ)
    document.addEventListener('keydown', (e) => {
      if (!box || e.key !== 'Escape' || box.contains(e.target)) return;
      e.stopImmediatePropagation();
      close({ restore: true });
    }, true);
  }
  function onWindowReturn() {
    if (!box || !st || !st.quick || st.empty || locked()) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const info = st.awaitingPopup || (TA.mw && TA.mw.lastPopupInfo ? TA.mw.lastPopupInfo() : null);
    if (!info || !info.at) return;
    if (info.at <= (st.dismissedPopupAt || 0)) return;
    if (!st.awaitingPopup && info.at <= (st.seenPopupAt || 0)) return;
    st.returnBanner = {
      kind: info.kind === 'news' ? 'news' : 'dict',
      site: info.site,
      name: info.name || info.site || 'nguồn vừa mở',
      word: info.word || '',
      at: info.at,
    };
    st.seenPopupAt = info.at;
    st.awaitingPopup = null;
    draw();
    if (TA.ui && TA.ui.announce) TA.ui.announce(`Vừa sao chép từ ${st.returnBanner.name}? Có thể bấm Dán & điền ngay.`);
  }

  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('beforeprint', () => close());
    window.addEventListener('focus', onWindowReturn);
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') onWindowReturn();
    });
  }
  // Router phát route:change sau MỌI lần vẽ (kể cả vẽ lại vì vừa lưu từ): chỉ đóng khi sang địa chỉ khác hoặc vào phòng thi
  if (TA.bus && TA.bus.on) {
    TA.bus.on('route:change', () => { if (st && (location.hash !== st.hash || locked())) close(); });
    TA.bus.on('dict:vi', () => { if (st && !st.empty && !st.loading && st.panel) refresh(); });
  }

  async function openQuick(word, opts = {}) {
    const picked = clean(word) || (TA.mw && TA.mw.pickWord ? TA.mw.pickWord() : '') || '';
    if (picked) return open({ ...opts, word: picked, quick: true });
    // Không tự rơi về từ cứng 'agenda': mở ngăn kéo trống kèm st tối thiểu (Esc, stopPropagation, route:change, exam-lock, MutationObserver)
    if (locked() || typeof document === 'undefined' || !document.body) return;
    const returnFocus = opts.returnFocus || document.activeElement;
    const main = document.getElementById('app-main');
    const returnKey = opts.returnKey || (main && TA.router && TA.router.focusKey ? TA.router.focusKey(returnFocus, main) : null);
    close();
    box = document.createElement('div');
    box.className = 'lk lk--drawer';
    box.tabIndex = -1;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-labelledby', 'lk-title');
    box.addEventListener('keydown', onKey);
    box.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('[data-lk-close]')) close({ restore: true });
    });
    box.addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = box && box.querySelector('[data-lk-search-input]');
      const next = clean(inp ? inp.value : '');
      if (next) open({ word: next, quick: true, returnFocus, returnKey });
    });
    box.innerHTML = String(html`<div class="lk__head"><h2 class="lk__word" id="lk-title">Tra nhanh</h2>${closeBtn()}</div>
      <form class="lk-search" data-lk-search-form novalidate>
        <input class="input input--sm" data-lk-search-input lang="en" autocomplete="off" placeholder="Gõ từ tiếng Anh để tra…" aria-label="Tìm từ trong từ điển nhanh">
        <button type="submit" class="btn btn--primary btn--sm">${TA.icon('search', { size: 14 })}Tra</button>
      </form>
      <p class="lk__note">Gõ một từ hoặc cụm từ tiếng Anh rồi nhấn Enter để tra offline, mở MW/Cambridge/Oxford hoặc tìm câu báo thật.</p>`);
    document.body.appendChild(box);
    if (document.body.classList) document.body.classList.add('lk-open');
    st = { hash: location.hash, empty: true, quick: true, picked: { word: '' }, searchText: '', returnFocus, returnKey, panel: null, loading: false };
    if (typeof MutationObserver === 'function') {
      watcher = new MutationObserver(() => { if (document.querySelector('.panel, dialog[open], .palette')) close(); });
      watcher.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
    }
    const inp = box.querySelector('[data-lk-search-input]');
    if (inp && inp.focus) inp.focus({ preventScroll: true });
  }

  if (TA.registry && TA.registry.command) {
    TA.registry.command({
      id: 'quick-dict', label: 'Tra từ điển nhanh (ngăn bên)', icon: 'book', group: 'Đi tới', order: 24,
      keywords: 'tra tu dien nhanh quick dictionary nghia vi du loai tu dan chep',
      hidden: locked,
      run() { openQuick(''); },
    });
  }

  TA.lookup = {
    UKW_LABEL: E.UKW_LABEL, gather, gatherExcerpts, highlightWord, bestSentenceFor, hasUnsavedDraft,
    drafts: { key: DRAFT_KEY, max: MAX_DRAFTS, load: loadWordDraft, save: saveWordDraft, clear: clearWordDraft },
    planSave: E.planSave, save, unsave, keyAction, open, openQuick, close, isOpen: () => !!box,
  };
})(window.TA);
