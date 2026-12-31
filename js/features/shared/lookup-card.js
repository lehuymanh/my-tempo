/** Ô tra tại chỗ (TA.lookup): nghĩa theo sổ → buổi học → từ điển; Enter lưu, K đã biết, R nghe, 1–3 chọn nghĩa, Esc đóng. */
(function (TA) {
  'use strict';

  const U = TA.util;
  const { html } = TA.h;
  const UKW_LABEL = 'WikiPron · không ghi trọng âm';
  const MAX_SENSES = 3;
  const UNDO_MS = 8000;

  let box = null;
  let st = null;        // lượt tra đang mở
  let watcher = null;
  let dropToast = null; // gỡ thông báo gần nhất của ô tra

  const locked = () => !!((TA.router && TA.router.isExamLocked && TA.router.isExamLocked()) || (TA.mw && TA.mw.locked && TA.mw.locked()));
  const clean = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

  // ---------- Nghĩa ----------
  /** Mục từ vựng của nội dung lớp khớp `word`, ưu tiên buổi đang xem. */
  function sessionHit(content, word, sessionId) {
    const list = (content && Array.isArray(content.sessions) && content.sessions) || [];
    for (const s of U.sortBy(list, (x) => (x.id === sessionId ? 0 : 1))) {
      const v = (s.vocab || []).find((x) => x && TA.vocab.sameWord(x.word, word));
      if (v) return { ...v, sessionId: s.id };
    }
    return null;
  }

  /** Từ lưu vào sổ: dạng biến đổi về từ gốc, chữ hoa đầu câu về chữ thường. */
  function headOf(word, core) {
    if (core && core.via === 'form') return core.lemma;
    return /^\p{Lu}[\p{Ll}' -]*$/u.test(word) && core && core.lemma === word.toLowerCase() ? core.lemma : word;
  }

  /** Mọi thẻ trong sổ của cùng từ, mọi từ loại. */
  const cardsOf = (state, word) => state.vocab.filter((v) => TA.vocab.sameWord(v.word, word));

  /**
   * Gom nghĩa → { word, head, card, senses: [{ vi, en, pos, tag, label, example, ipa, cardId? }], pron, also }.
   * Nghĩa của các thẻ đã có đứng trước, rồi nghĩa từ điển theo thứ tự ưu tiên của những từ loại chưa có thẻ.
   * Có nghĩa Việt thì chỉ hiện nghĩa Việt; không có mới hiện nghĩa tiếng Anh (đã có thẻ thì xét riêng từng từ loại).
   */
  function gather(state, word, { sessionId = null, core = null, learner = null, vd = null, content = null, online = null } = {}) {
    const head = headOf(word, core);
    const card = TA.vocab.findDuplicate(state, word) || (head !== word ? TA.vocab.findDuplicate(state, head) : null);
    const mine = [], dict = [];
    const push = (list, x) => {
      const vi = clean(x.vi), en = clean(x.en);
      if (!vi && !en) return;
      if (list.some((s) => U.fold(s.vi || s.en) === U.fold(vi || en) && (list === dict || s.pos === x.pos))) return;
      list.push({ pos: '', tag: '', example: '', ipa: '', ...x, vi, en });
    };
    for (const c of card ? [card, ...cardsOf(state, card.word).filter((x) => x !== card)] : []) {
      if (c.meaning) push(mine, { [c.meaningLang === 'en' ? 'en' : 'vi']: c.meaning, pos: c.pos, label: 'Sổ của bạn', cardId: c.id });
    }
    const hit = sessionHit(content, word, sessionId) || (head !== word ? sessionHit(content, head, sessionId) : null);
    if (hit) push(dict, { vi: hit.meaning, pos: hit.pos, label: 'Bài học', example: hit.example, ipa: hit.ipa });
    for (const s of (learner && learner.senses) || []) push(dict, { vi: s.vi, pos: s.pos, tag: s.tag, label: 'Nhịp TOEIC', example: s.examples && s.examples[0] && s.examples[0].en });
    if (vd && vd.vi) push(dict, { vi: vd.vi, pos: vd.pos, label: 'Từ điển Hình ảnh', example: vd.example });
    for (const s of (online && online.senses) || []) if (s.vi) push(dict, { vi: s.vi, en: '', pos: s.pos, label: 'Wiktionary (trực tuyến)' });
    for (const s of (core && core.senses) || []) push(dict, { en: s.en, pos: s.pos, label: 'WordNet / Wiktionary' });
    // Thẻ không ghi từ loại, hoặc nghĩa không rõ từ loại, coi như đã có (luật sameWord)
    const open = dict.filter((s) => !mine.some((m) => TA.vocab.sameWord({ word: head, pos: m.pos }, { word: head, pos: s.pos })));
    const hasVi = (s) => open.some((o) => o.vi && (!mine.length || TA.vocab.normPos(o.pos) === TA.vocab.normPos(s.pos)));
    const senses = [...mine, ...open.filter((s) => s.vi || !hasVi(s))];
    const pr = (core && core.pron) || {};
    const uk = pr.uk || [];
    return {
      word, head: card ? card.word : head, card,
      senses: senses.slice(0, MAX_SENSES),
      pron: { card: (card && card.ipa) || '', us: pr.us || [], uk, ukw: uk.length ? [] : pr.ukw || [] },
      also: (core && core.also) || [],
    };
  }

  /** Nghĩa sẽ ghi vào thẻ: chữ người học gõ thắng, rồi nghĩa Việt, rồi nghĩa Anh (đánh dấu meaningLang). */
  function planSave(sense, userVi) {
    const typed = clean(userVi);
    if (typed) return { meaning: typed };
    if (sense && sense.vi) return { meaning: sense.vi };
    if (sense && sense.en) return { meaning: sense.en, meaningLang: 'en' };
    return { meaning: '' };
  }

  /** Thẻ đã có khớp (từ, từ loại, nhãn nghĩa) của nghĩa đang chọn; nghĩa này chưa có thẻ thì null. */
  function cardFor(state, data, pick = 0) {
    if (!data.card) return null;
    const sense = data.senses[pick] || data.senses[0];
    if (!sense) return data.card;
    if (sense.cardId) return state.vocab.find((v) => v.id === sense.cardId) || null;
    return TA.vocab.findDuplicate(state, data.head, undefined, sense.pos, sense.vi);
  }

  // ---------- Lưu / bỏ lưu ----------
  /** Tạo thẻ kèm câu đang đọc. Trả { id, stamp, max } để còn bỏ lưu đúng thẻ này. */
  function save(state, { data, pick = 0, userVi = '', sentence = '', sessionId = null, source = null }) {
    const sense = data.senses[pick] || data.senses[0] || null;
    const card = TA.vocab.add(state, {
      word: data.head, ...planSave(sense, userVi), pos: (sense && sense.pos) || '',
      senseTag: data.senses.length > 1 && sense && sense.vi && !clean(userVi) ? sense.vi : '',
      ipa: (sense && sense.ipa) || '', example: sentence, sessionId,
    });
    const ctx = sentence ? TA.vocab.addContext(card, { sentence, confirmed: true, source: source || { kind: 'lookup' } }) : null;
    return { id: card.id, stamp: card.updatedAt, max: ctx ? ctx.max : 5 };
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
  const speakBtn = (word, accent, label) => html`<button type="button" class="btn btn--ghost btn--sm speak-accent" data-action="speak" data-text="${word}" data-kind="word" data-accent="${accent}" aria-label="${label} “${word}”">${accent.toUpperCase()}</button>`;
  const ipa = (list) => html`<span class="lk__ipa" lang="en">${list.slice(0, 2).join(', ')}</span>`;

  function pronRow(data, cardIpa) {
    const p = { ...data.pron, card: cardIpa };
    const canSpeak = TA.ui && TA.ui.canSpeak && TA.ui.canSpeak();
    return html`<div class="lk__pron">
      ${p.card ? html`<span class="lk__ipa" lang="en">${p.card}</span>` : html`${p.us.length ? html`<span>Mỹ ${ipa(p.us)}</span>` : ''}${p.uk.length ? html`<span>Anh ${ipa(p.uk)}</span>` : ''}${p.ukw.length ? html`<span>Anh ${ipa(p.ukw)} <span class="lk__dim">${UKW_LABEL}</span></span>` : ''}`}
      ${canSpeak ? html`<span class="speak-group" data-speak-scope>${speakBtn(data.head, 'us', 'Nghe giọng Mỹ')}${speakBtn(data.head, 'uk', 'Nghe giọng Anh')}</span><span class="speak-note" data-speak-note hidden></span>` : ''}
    </div>`;
  }

  function sensesBlock(s) {
    const { data } = s;
    if (!data.senses.length) return html`<p class="lk__note">Chưa tìm thấy nghĩa cho từ này. Lưu mà bỏ trống thì thẻ chưa vào ôn cho tới khi có nghĩa.</p>`;
    const many = data.senses.length > 1 && !s.saved;
    return html`<ul class="lk__senses">${data.senses.map((x, i) => {
      const inner = html`${many ? html`<kbd>${i + 1}</kbd>` : ''}<span>${posLabel(x.pos) ? html`<span class="lk__dim">${posLabel(x.pos)} </span>` : ''}<span lang="${x.vi ? 'vi' : 'en'}">${x.vi || x.en}</span>${x.vi ? '' : html` <span class="lk__dim">tiếng Anh</span>`} <span class="lk__dim">· ${x.label}</span></span>`;
      return html`<li>${many ? html`<button type="button" class="lk__sense" data-lk-sense="${i}" aria-pressed="${i === s.pick}">${inner}</button>` : html`<div>${inner}</div>`}</li>`;
    })}</ul>`;
  }

  function view(s) {
    const { data } = s;
    const known = TA.known && TA.known.has(TA.store.get(), data.head);
    const state = TA.store.get();
    const sense = data.senses[s.pick] || data.senses[0];
    const dup = cardFor(state, data, s.pick);
    const needVi = !dup && !s.saved && !(sense && sense.vi);
    const example = s.sentence || (sense && sense.example) || '';
    const saveLabel = s.saved ? 'Đã lưu ✓' : dup ? 'Đã có trong sổ' : 'Lưu';
    const had = data.card ? cardsOf(state, data.head).filter((v) => !(s.saved && v.id === s.saved.id)) : [];
    const hadPos = [...new Set(had.map((v) => posLabel(TA.vocab.normPos(v.pos))).filter(Boolean))];
    return html`<div class="lk__head">
        <h2 class="lk__word" id="lk-title"><span lang="en">${data.head}</span>${posLabel(sense && sense.pos) ? html` <span class="lk__dim">${posLabel(sense.pos)}</span>` : ''}</h2>
        <button type="button" class="btn btn--ghost btn--icon btn--sm" data-lk-close aria-label="Đóng ô tra" title="Đóng · Esc">${TA.icon('x', { size: 16 })}</button>
      </div>
      ${had.length ? html`<p class="lk__note" data-lk-have>Đã có ${hadPos.join(', ') || 'trong sổ'}</p>` : ''}
      ${pronRow(data, (dup && dup.ipa) || '')}
      ${data.also.length ? html`<p class="lk__note">Có thể bạn muốn: ${data.also.map((w, i) => html`${i ? ', ' : ''}<button type="button" class="link-btn" data-lk-also="${w}" lang="en">${w}</button>`)}</p>` : ''}
      ${s.loading ? html`<p class="lk__note" role="status">Đang tra…</p>` : sensesBlock(s)}
      ${example ? html`<p class="lk__ex" lang="en">“${example}”</p>` : s.blank ? html`<p class="lk__note">Câu này còn chỗ trống (___) nên Nhịp không lấy làm ví dụ.</p>` : ''}
      ${needVi && !s.loading ? html`<label class="lk__field"><span>Nghĩa tiếng Việt</span><input class="input" data-lk-vi autocomplete="off" value="${s.userVi}"></label>
        ${data.senses.length ? html`<p class="lk__note">Để trống thì thẻ dùng nghĩa tiếng Anh ở trên và vẫn vào ôn.</p>` : ''}` : ''}
      <div class="lk__actions">
        <button type="button" class="btn btn--primary" data-lk-save data-autofocus aria-pressed="${!!s.saved}">${saveLabel} <kbd>⏎</kbd></button>
        <button type="button" class="btn" data-lk-known aria-pressed="${!!known}">${known ? 'Đã biết ✓' : 'Đã biết'} <kbd>K</kbd></button>
      </div>
      <div class="lk__actions">
        <button type="button" class="link-btn" data-lk-edit>Sửa chi tiết</button>
        ${TA.mw && TA.mw.button ? TA.mw.button(data.head) : ''}
      </div>
      <p class="lk__keys">${data.senses.length > 1 && !s.saved ? '1–3 chọn nghĩa · ' : ''}R nghe · Esc đóng</p>`;
  }

  function draw({ focus = false } = {}) {
    if (!box || !st) return;
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const had = active && box.contains(active);
    const mark = had ? ['data-lk-save', 'data-lk-known', 'data-lk-vi', 'data-lk-sense', 'data-lk-close'].find((a) => active.hasAttribute && active.hasAttribute(a)) : '';
    const value = mark === 'data-lk-sense' ? `[data-lk-sense="${st.pick}"]` : mark ? `[${mark}]` : '';
    box.innerHTML = String(view(st));
    const to = box.querySelector(focus ? '[data-lk-save]' : value || (had ? '[data-lk-save]' : null) || '[data-lk-none]');
    if (to) to.focus({ preventScroll: true });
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
  const typedVi = (s) => ((s.data.senses[s.pick] || {}).vi ? '' : s.userVi);

  function doSave() {
    if (!st || st.loading) return;
    const s = st;
    if (s.saved) {
      let ok = false;
      TA.store.update((state) => { ok = unsave(state, s.saved); });
      if (ok) { s.saved = null; refresh(); toast(`Đã bỏ lưu “${s.data.head}”`, { type: 'info' }); return; }
      toast('Từ này đã có lịch ôn', { type: 'info' });
      openDetail(s.saved.id);
      return;
    }
    const dup = cardFor(TA.store.get(), s.data, s.pick);
    if (dup) {
      toast('Từ này đã có lịch ôn', { type: 'info' });
      openDetail(dup.id);
      return;
    }
    let rec = null;
    TA.store.update((state) => { rec = save(state, { data: s.data, pick: s.pick, userVi: typedVi(s), sentence: s.sentence, sessionId: s.sessionId, source: s.source }); });
    s.saved = rec;
    draw();
    TA.ui.announce(`Đã lưu ${s.data.head}`);
    toast(`Đã lưu “${s.data.head}” vào sổ.${backupNote(rec.max)}`, { timeout: UNDO_MS, action: { label: 'Hoàn tác', run: () => {
      let ok = false;
      TA.store.update((state) => { ok = unsave(state, rec); });
      if (!ok) { toast('Từ này đã có lịch ôn, không bỏ lưu được', { type: 'info' }); return; }
      if (st === s) { s.saved = null; refresh(); }
    } } });
  }

  function toggleKnown() {
    if (!st || st.loading || !TA.known) return;
    const s = st, word = s.data.head;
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

  function choose(i) {
    if (!st || st.saved || !st.data.senses[i] || st.data.senses.length < 2) return;
    st.pick = i;
    draw();
  }

  /** Phím trong ô tra → 'close' | 'save' | 'known' | 'speak' | 'sense:n' | 'ignore' | null (để trình duyệt xử lý). */
  function keyAction(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return null;
    if (e.key === 'Escape') return 'close';
    const t = e.target || {};
    if (e.key === 'Enter') {
      if (e.isComposing || e.keyCode === 229) return null;
      if (e.repeat) return 'ignore';
      // Nút phụ (Đóng, Đã biết, nghĩa…) và liên kết giữ hành vi Enter của chính nó
      if (t.tagName === 'A' || (t.tagName === 'BUTTON' && !(t.hasAttribute && t.hasAttribute('data-lk-save')))) return null;
      return 'save';
    }
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return null;
    if (e.key === 'k' || e.key === 'K') return 'known';
    if (e.key === 'r' || e.key === 'R') return 'speak';
    if (/^[1-3]$/.test(e.key)) return `sense:${Number(e.key) - 1}`;
    return null;
  }

  function onKey(e) {
    if (!st) return;
    // Phím trong ô tra không chạy tiếp xuống màn đang mở (R, Enter, 1–3 của màn ôn)
    if (!e.ctrlKey && !e.metaKey && !e.altKey) e.stopPropagation();
    const act = keyAction(e);
    if (!act) return;
    e.preventDefault();
    if (act === 'close') close({ restore: true });
    else if (act === 'save') doSave();
    else if (act === 'known') toggleKnown();
    else if (act === 'speak') { const b = box.querySelector('[data-action="speak"]'); if (b) TA.ui.speakFrom(b); }
    else if (act.startsWith('sense:')) choose(Number(act.slice(6)));
  }

  function onClick(e) {
    if (!st || e.detail > 1) return; // cú bấm thứ hai của bấm đúp không được bỏ lưu ngay thẻ vừa lưu
    const t = e.target;
    const hit = (sel) => t.closest && t.closest(sel);
    if (hit('[data-lk-close]')) { close({ restore: true }); return; }
    if (hit('[data-lk-save]')) { doSave(); return; }
    if (hit('[data-lk-known]')) { toggleKnown(); return; }
    if (hit('[data-lk-sense]')) { choose(Number(hit('[data-lk-sense]').dataset.lkSense)); return; }
    if (hit('[data-lk-also]')) { open({ ...st.picked, word: hit('[data-lk-also]').dataset.lkAlso, returnFocus: st.returnFocus, returnKey: st.returnKey }); return; }
    if (hit('[data-action="speak"]')) { TA.ui.speakFrom(hit('[data-action="speak"]')); return; }
    if (hit('[data-mw-word]')) { setTimeout(close, 0); return; }
    if (hit('[data-lk-edit]')) {
      const s = st;
      const dup = cardFor(TA.store.get(), s.data, s.pick);
      const id = (s.saved && s.saved.id) || (dup && dup.id);
      if (id) { openDetail(id); return; }
      const sense = s.data.senses[s.pick] || null;
      close();
      const exampleNote = s.blank ? 'Câu này còn chỗ trống (___) nên Nhịp không lấy làm ví dụ. Bạn có thể tự gõ câu hoàn chỉnh vào đây.' : '';
      if (TA.forms && TA.forms.vocab) TA.forms.vocab({ preset: { word: s.data.head, ...planSave(sense, typedVi(s)), pos: (sense && sense.pos) || '', example: s.sentence, exampleNote }, sessionId: s.sessionId || undefined });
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

  function lookupAll(word, state, sessionId, online) {
    const core = TA.dict.lookupCore(word);
    return gather(state, word, {
      sessionId, core, online, learner: TA.dict.lookupLearner(word),
      vd: TA.visualDict && TA.visualDict.isLoaded() ? TA.visualDict.findWord(word) : null,
      content: window.TA_CONTENT,
    });
  }

  /** Vẽ lại sau khi sổ đổi (bỏ lưu): thẻ không còn nên nghĩa lấy lại từ các nguồn. */
  function refresh() {
    if (!st) return;
    st.data = lookupAll(st.picked.word, TA.store.get(), st.sessionId, st.online);
    st.pick = Math.min(st.pick, Math.max(0, st.data.senses.length - 1));
    draw();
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
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-labelledby', 'lk-title');
    box.addEventListener('keydown', onKey);
    box.addEventListener('click', onClick);
    box.addEventListener('input', (e) => { if (st && e.target.hasAttribute && e.target.hasAttribute('data-lk-vi')) st.userVi = e.target.value; });
    document.body.appendChild(box);
    if (document.body.classList) document.body.classList.add('lk-open'); // css/tu-vung.css đưa toast ra khỏi ngăn đáy
    const mine = st = {
      hash: location.hash, picked: { ...picked, word }, sentence, blank: !!picked.blank || (!sentence && !!clean(picked.sentence)),
      sessionId: picked.sessionId || null, source: sourceOf(picked.sessionId), rect: picked.rect || null, returnFocus, returnKey,
      pick: 0, userVi: '', saved: null, loading: true, online: null,
      data: { word, head: word, card: null, senses: [], pron: { card: '', us: [], uk: [], ukw: [] }, also: [] },
    };
    if (typeof MutationObserver === 'function') {
      // Hộp thoại, bảng trượt hay bảng lệnh mở ra thì ô tra đóng ngay
      watcher = new MutationObserver(() => { if (document.querySelector('.panel, dialog[open], .palette')) close(); });
      watcher.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
    }
    draw({ focus: true });
    await Promise.all([TA.dict.ensureCore(), TA.dict.ensureLearner()].map((p) => Promise.resolve(p).catch(() => null)));
    if (st !== mine) return;
    mine.data = lookupAll(word, TA.store.get(), mine.sessionId, null);
    mine.loading = false;
    draw({ focus: true });
    if (TA.visualDict && TA.storage && TA.storage.mode === 'server' && !TA.visualDict.isLoaded() && !TA.visualDict.isUnavailable()) TA.visualDict.ensure();
    // Hỏi mạng chỉ khi người học đã bật tra trực tuyến và trên máy chưa có nghĩa Việt
    if (TA.wordTools && TA.wordTools.onlineAllowed() && !mine.data.card && !mine.data.senses.some((x) => x.vi)) {
      try {
        const r = await TA.wordTools.dict(word, '', { online: true });
        if (st !== mine || mine.saved || !r || !r.merged) return;
        mine.online = r.merged;
        mine.data = lookupAll(word, TA.store.get(), mine.sessionId, mine.online);
        mine.pick = 0;
        draw();
      } catch { /* mất mạng: giữ nghĩa trên máy */ }
    }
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

  TA.lookup = { UKW_LABEL, gather, planSave, save, unsave, keyAction, open, close, isOpen: () => !!box };
})(window.TA);
