/** Ô tra tại chỗ (TA.lookup) trên TA.dictEngine: Enter lưu, K đã biết, R nghe, 1–3 chọn nghĩa, Esc đóng. */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const E = TA.dictEngine;
  const UNDO_MS = 8000;

  let box = null;
  let st = null;        // lượt tra đang mở
  let watcher = null;
  let dropToast = null; // gỡ thông báo gần nhất của ô tra

  const locked = () => !!((TA.router && TA.router.isExamLocked && TA.router.isExamLocked()) || (TA.mw && TA.mw.locked && TA.mw.locked()));
  const clean = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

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
  /** Tắt tra trực tuyến tự động thì người học vẫn bấm tra được từ đang xem. */
  const offerOnline = (s) => !!TA.wordTools && TA.wordTools.available() && !TA.wordTools.onlineAllowed() && !s.net && !s.online;
  const closeBtn = () => html`<button type="button" class="btn btn--ghost btn--icon btn--sm" data-lk-close aria-label="Đóng ô tra" title="Đóng · Esc">${TA.icon('x', { size: 16 })}</button>`;

  function view(s) {
    const panel = s.panel;
    const data = panel.model();
    const sense = data && panel.sense();
    const head = data ? data.head : s.picked.word;
    const title = html`<div class="lk__head">
        <h2 class="lk__word" id="lk-title"><span lang="en">${head}</span>${posLabel(sense && sense.pos) ? html` <span class="lk__dim">${posLabel(sense.pos)}</span>` : ''}</h2>
        ${closeBtn()}
      </div>`;
    if (!data) return html`${title}<p class="lk__note" role="status">Đang tra…</p>`;
    if (panel.ui.source === 'mw') return html`${title}${panel.tools()}${panel.mw()}`;
    const state = TA.store.get();
    const known = TA.known && TA.known.has(state, data.head);
    const dup = cardFor(state, data, sense);
    const needVi = !dup && !s.saved && !(sense && sense.vi);
    const saveLabel = s.saved ? 'Đã lưu ✓' : dup ? 'Đã có trong sổ' : 'Lưu';
    const had = data.card ? cardsOf(state, data.head).filter((v) => !(s.saved && v.id === s.saved.id)) : [];
    const hadPos = [...new Set(had.map((v) => posLabel(TA.vocab.normPos(v.pos))).filter(Boolean))];
    const same = hadPos.includes(posLabel(sense && sense.pos));
    const found = data.senses.length || data.rest.length || data.loose.length;
    return html`${title}
      ${panel.tools()}
      ${had.length ? html`<p class="lk__note" data-lk-have>Đã có${same ? ' ·' : ''} ${hadPos.join(', ') || 'trong sổ'}</p>` : ''}
      ${panel.tabs()}
      ${panel.pron((dup && dup.ipa) || '')}
      ${data.also.length ? html`<p class="lk__note">Có thể bạn muốn: ${data.also.map((w, i) => html`${i ? ', ' : ''}<button type="button" class="link-btn" data-lk-also="${w}" lang="en">${w}</button>`)}</p>` : ''}
      ${s.net ? html`<p class="lk__note" role="status">Đang tra trực tuyến… <button type="button" class="link-btn" data-lk-cancel>Huỷ</button></p>` : ''}
      ${offerOnline(s) ? html`<div class="lk__actions"><button type="button" class="btn btn--sm" data-lk-online title="Gửi từ tiếng Anh này ra mạng">Tra trực tuyến</button></div>` : ''}
      ${found ? panel.senses({ saved: !!s.saved }) : html`<p class="lk__note">Chưa có trong từ điển. Lưu mà bỏ trống thì thẻ chưa vào ôn cho tới khi có nghĩa.</p>`}
      ${s.sentence ? html`<p class="lk__ex" lang="en">“${s.sentence}”</p>` : s.blank ? html`<p class="lk__note">Câu này còn chỗ trống (___) nên Nhịp không lấy làm ví dụ.</p>` : ''}
      ${needVi ? html`<label class="lk__field"><span>Nghĩa tiếng Việt</span><input class="input" data-lk-vi autocomplete="off" value="${s.userVi}"></label>
        ${found ? html`<p class="lk__note">Để trống thì thẻ dùng nghĩa tiếng Anh của nghĩa đã chọn và vẫn vào ôn.</p>` : ''}` : ''}
      ${panel.quotes()}
      ${panel.more()}
      <div class="lk__actions">
        <button type="button" class="btn btn--primary" data-lk-save data-autofocus aria-pressed="${!!s.saved}">${saveLabel} <kbd>⏎</kbd></button>
        <button type="button" class="btn" data-lk-known aria-pressed="${!!known}">${known ? 'Đã biết ✓' : 'Đã biết'} <kbd>K</kbd></button>
      </div>
      <div class="lk__actions"><button type="button" class="link-btn" data-lk-edit>Sửa chi tiết</button></div>
      <p class="lk__keys">${!s.saved && (panel.visible().length > 1 || panel.ui.pick < 0) ? '1–3 chọn nghĩa · ' : ''}R nghe · Esc đóng</p>`;
  }

  const MARKS = ['data-lk-save', 'data-lk-known', 'data-lk-vi', 'data-lk-online', 'data-lk-sense', 'data-lk-close', 'data-de-tab', 'data-de-more', 'data-de-fill', 'data-de-source', 'data-de-paste', 'data-de-field', 'data-de-quotes'];
  /** Bộ chọn để trả tiêu điểm về đúng điều khiển sau khi vẽ lại. */
  function markOf(el) {
    const a = el && el.hasAttribute && MARKS.find((m) => el.hasAttribute(m));
    if (!a) return '';
    if (a === 'data-lk-sense') return `[data-lk-sense="${st.panel.ui.pick}"]`;
    if (a === 'data-de-tab') return '[data-de-tab][aria-selected="true"]';
    const v = el.getAttribute ? el.getAttribute(a) : '';
    return v ? `[${a}="${v}"]` : `[${a}]`;
  }

  function draw({ focus = false } = {}) {
    if (!box || !st) return;
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const had = active && active !== box && box.contains(active); // tiêu điểm ở chính ô thì để yên
    const value = had ? markOf(active) : '';
    box.innerHTML = String(view(st));
    const to = box.querySelector(focus ? '[data-lk-save]' : value || (had ? '[data-lk-save]' : '[data-lk-none]'));
    const fallback = !to && had ? box.querySelector('[data-lk-save]') || box.querySelector('[data-lk-close]') : null;
    if (to || fallback) (to || fallback).focus({ preventScroll: true });
    else if (focus && box.focus) box.focus({ preventScroll: true }); // đang tra: giữ phím trong ô
    place();
  }

  function place() {
    if (!box || !st || !st.rect || !TA.selCard) return;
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
      if (ok) { s.saved = null; refresh(); toast(`Đã bỏ lưu “${data.head}”`, { type: 'info' }); return; }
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
    const userVi = typedVi(s);
    if (!sense && allOf(data).length && !clean(userVi)) {
      toast('Chọn một nghĩa (bấm hoặc phím 1–3), hoặc gõ nghĩa tiếng Việt', { type: 'info' });
      return;
    }
    let rec = null;
    TA.store.update((state) => {
      rec = save(state, { data, sense, userVi, sentence: s.sentence, sessionId: s.sessionId, source: s.source, pasted: s.panel.pasted(), collocations: s.colloc, mode: s.panel.fillMode() });
    });
    s.saved = rec;
    draw();
    TA.ui.announce(`Đã lưu ${data.head}`);
    toast(`Đã lưu “${data.head}” vào sổ.${backupNote(rec.max)}`, { timeout: UNDO_MS, action: { label: 'Hoàn tác', run: () => {
      let ok = false;
      TA.store.update((state) => { ok = unsave(state, rec); });
      if (!ok) { toast('Từ này đã có lịch ôn, không bỏ lưu được', { type: 'info' }); return; }
      if (st === s) { s.saved = null; refresh(); }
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

  /** Phím trong ô tra → 'close' | 'save' | 'known' | 'speak' | 'sense:n' | 'ignore' | null (để trình duyệt xử lý). */
  function keyAction(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return null;
    if (e.key === 'Escape') return 'close';
    const t = e.target || {};
    if (e.key === 'Enter') {
      if (e.isComposing || e.keyCode === 229) return null;
      if (e.repeat) return 'ignore';
      // Nút phụ (Đóng, Đã biết, nghĩa…), liên kết, khối gập giữ hành vi Enter của chính nó
      if (t.tagName === 'A' || t.tagName === 'SUMMARY' || t.tagName === 'TEXTAREA' || (t.tagName === 'BUTTON' && !(t.hasAttribute && t.hasAttribute('data-lk-save')))) return null;
      return 'save';
    }
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || e.isComposing || e.keyCode === 229) return null;
    const act = e.key === 'k' || e.key === 'K' ? 'known' : e.key === 'r' || e.key === 'R' ? 'speak' : /^[1-3]$/.test(e.key) ? `sense:${Number(e.key) - 1}` : null;
    return act && e.repeat ? 'ignore' : act;
  }

  function onKey(e) {
    if (!st) return;
    // Phím trong ô tra không chạy tiếp xuống màn đang mở (R, Enter, 1–3 của màn ôn)
    if (!e.ctrlKey && !e.metaKey && !e.altKey) e.stopPropagation();
    if (st.panel.tabKey(e)) { e.preventDefault(); return; }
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
    if (hit('[data-lk-known]')) { toggleKnown(); return; }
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
    return gather(state, word, {
      sessionId, core: TA.dict.lookupCore(word), view: remote, learner: TA.dict.lookupLearner(word),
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
    close();
    const sentence = /_{2,}|-{4,}/.test(picked.sentence || '') ? '' : clean(picked.sentence);
    box = document.createElement('div');
    box.className = 'lk';
    box.tabIndex = -1; // bấm vào chữ thì tiêu điểm ở lại ô, phím không lọt xuống màn ôn
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-labelledby', 'lk-title');
    box.addEventListener('keydown', onKey);
    box.addEventListener('click', onClick);
    box.addEventListener('input', (e) => {
      if (!st) return;
      if (e.target.hasAttribute && e.target.hasAttribute('data-lk-vi')) st.userVi = e.target.value;
      else st.panel.input(e.target);
    });
    box.addEventListener('toggle', (e) => { if (st && e.target.classList && e.target.classList.contains('de-more')) { st.panel.toggled(e.target.open); place(); } }, true);
    document.body.appendChild(box);
    if (document.body.classList) document.body.classList.add('lk-open'); // css/tu-vung.css đưa toast ra khỏi ngăn đáy
    const mine = st = {
      hash: location.hash, picked: { ...picked, word }, sentence, blank: !!picked.blank || (!sentence && !!clean(picked.sentence)),
      sessionId: picked.sessionId || null, source: sourceOf(picked.sessionId), rect: picked.rect || null, returnFocus, returnKey,
      userVi: '', saved: null, loading: true, remote: null, net: null, online: false, colloc: [],
      panel: E.panel({ mode: 'lookup', redraw: () => { if (st === mine) draw(); } }),
    };
    if (typeof MutationObserver === 'function') {
      // Hộp thoại, bảng trượt hay bảng lệnh mở ra thì ô tra đóng ngay
      watcher = new MutationObserver(() => { if (document.querySelector('.panel, dialog[open], .palette')) close(); });
      watcher.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
    }
    draw({ focus: true });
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
      if (box && !box.contains(e.target) && !(e.target.closest && e.target.closest('.sel-card-btn, .toast'))) close();
    }, true);
    // Sang ô nhập khác thì đóng
    document.addEventListener('focusin', (e) => {
      if (box && !box.contains(e.target) && e.target.matches && e.target.matches('input, textarea, select, [contenteditable]')) close();
    });
    // Esc khi tiêu điểm đã ra ngoài (ví dụ sau khi chọn lại chữ)
    document.addEventListener('keydown', (e) => {
      if (!box || e.key !== 'Escape' || box.contains(e.target)) return;
      e.stopImmediatePropagation();
      close({ restore: true });
    }, true);
  }
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('beforeprint', () => close());
  // Router phát route:change sau MỌI lần vẽ (kể cả vẽ lại vì vừa lưu từ): chỉ đóng khi sang địa chỉ khác hoặc vào phòng thi
  if (TA.bus && TA.bus.on) TA.bus.on('route:change', () => { if (st && (location.hash !== st.hash || locked())) close(); });

  TA.lookup = { UKW_LABEL: E.UKW_LABEL, gather, planSave: E.planSave, save, unsave, keyAction, open, close, isOpen: () => !!box };
})(window.TA);
