/** Khay "Gợi ý từ từ bài này" (TA.harvestTray): duyệt từng ứng viên của TA.harvest trên màn kết quả. */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const UNDO_MS = 8000;

  // Trạng thái theo khoá khay, sống qua các lần vẽ lại trang
  const memory = new Map();
  function uiOf(key) {
    if (!memory.has(key)) memory.set(key, { open: false, done: new Set(), dismissed: new Set(), drafts: new Map() });
    return memory.get(key);
  }

  const locked = () => !!(TA.router && TA.router.isExamLocked && TA.router.isExamLocked());

  /** Vỏ khay; '' khi đang thi thật. */
  function render({ key, locked: busy = false } = {}) {
    if (busy || locked()) return '';
    return html`<section class="hv" data-harvest="${key}" hidden></section>`;
  }

  const doneNote = () => html`<span class="hv__done" role="status">Đã thêm ✓</span>`;

  function pairRow(c, ui) {
    const d = ui.drafts.get(c.key) || c.pair;
    return html`<li class="hv__row hv__row--pair" data-hv-row="${c.key}">
      <span class="chip chip--info">Có thể là cặp diễn đạt</span>
      <label class="hv__field"><span>Cách nói trong câu hỏi</span><input class="input" lang="en" autocomplete="off" data-hv-a="${c.key}" value="${d.a}"></label>
      <label class="hv__field"><span>Câu trong bài</span><input class="input" lang="en" autocomplete="off" data-hv-b="${c.key}" value="${d.b}"></label>
      <div class="hv__acts">${ui.done.has(c.key) ? doneNote() : html`<button type="button" class="btn btn--sm" data-hv-pair="${c.key}">Lưu cặp</button>
        <button type="button" class="btn btn--sm btn--ghost" data-hv-drop="${c.key}">Bỏ</button>`}</div>
    </li>`;
  }

  function wordRow(c, ui) {
    // Từ chọn nhầm đã có thẻ thì không còn gì để thêm
    const extra = c.extraWrong && (!c.extraWrong.existingId || ui.done.has(c.extraWrong.key)) ? c.extraWrong : null;
    return html`<li class="hv__row" data-hv-row="${c.key}">
      <div class="hv__head"><strong class="hv__word" lang="en">${c.word}</strong>
        ${c.family ? html`<span class="chip">dạng từ</span>` : ''}
        ${c.level && c.level.tsl ? html`<span class="chip chip--accent">TSL</span>` : c.level && c.level.bsl ? html`<span class="chip">BSL</span>` : ''}</div>
      <p class="hv__ex" lang="en">${c.sentence}</p>
      <div class="hv__acts">
        ${ui.play ? html`<button type="button" class="btn btn--sm btn--ghost" data-hv-play="${c.key}">Nghe câu</button>` : ''}
        ${ui.done.has(c.key) ? doneNote() : html`<button type="button" class="btn btn--sm" data-hv-add="${c.key}">${c.existingId ? 'Thêm câu vào thẻ' : 'Thêm'}</button>`}
        ${extra ? (ui.done.has(extra.key) ? html`<span class="hv__done">Đã thêm <span lang="en">${extra.word}</span> ✓</span>`
          : html`<button type="button" class="btn btn--sm btn--ghost" data-hv-extra="${c.key}">Thêm cả từ bạn đã chọn: <span lang="en">${extra.word}</span></button>`) : ''}
      </div>
    </li>`;
  }

  /** Ruột khay; không còn ứng viên nào thì ''. ui: { open, done, dismissed, drafts, play }. */
  function view(cands, ui = {}) {
    const u = { done: new Set(), dismissed: new Set(), drafts: new Map(), ...ui };
    const list = (cands || []).filter((c) => !u.dismissed.has(c.key));
    if (!list.length) return '';
    return html`<details class="hv__box card" ${u.open ? 'open' : ''}>
      <summary class="hv__sum">Gợi ý từ từ bài này (${list.length})</summary>
      <ul class="hv__list">${list.map((c) => (c.type === 'pair' ? pairRow(c, u) : wordRow(c, u)))}</ul>
    </details>`;
  }

  // ---------- Lưu ----------
  /** Nghĩa, loại từ, phiên âm, khối từ điển của thẻ mới (cùng cách với ô tra tại chỗ). */
  function fillFor(state, cand) {
    const E = TA.dictEngine;
    if (!E || cand.type === 'pair') return {};
    const model = E.build(state, cand.word, { core: TA.dict.lookupCore(cand.word), learner: TA.dict.lookupLearner(cand.word) });
    const sense = model.senses[0] || null;
    const pos = (sense && sense.pos) || (cand.type === 'phrase' ? 'phr' : '');
    return { ...E.planSave(sense, ''), pos, ...E.ipaFor(model, pos), example: (sense && sense.example && sense.example.en) || '', dict: E.cardDict(model, sense) };
  }

  const toast = (msg, opts) => { if (TA.ui && TA.ui.toast) TA.ui.toast(msg, opts); };

  /** Ghi một ứng viên vào sổ; trả hàm hoàn tác. how() → tuỳ chọn cho store.update lúc ghi. */
  function save(cand, how) {
    let res = null;
    let before = null;
    let stamp = '';
    TA.store.update((state) => {
      const old = (cand.existingId && state.vocab.find((v) => v.id === cand.existingId)) || TA.vocab.findDuplicate(state, cand.word);
      before = old ? { contexts: old.contexts && old.contexts.slice(), wrongChoices: old.wrongChoices && old.wrongChoices.slice() } : null;
      res = TA.harvest.apply(state, cand, fillFor(state, cand));
      const card = res && state.vocab.find((v) => v.id === res.id);
      stamp = card ? card.updatedAt : '';
    }, how());
    if (!res) return null;
    const undo = (onUndone) => {
      let ok = false;
      TA.store.update((state) => {
        const card = state.vocab.find((v) => v.id === res.id);
        if (!card || card.updatedAt !== stamp) return;
        if (res.created) {
          if (!TA.srs.isNew(card) || card.cards || (state.reviewLog || []).some((r) => r.c === card.id)) return;
          TA.vocab.remove(state, card.id);
        } else {
          const patch = {};
          for (const k of ['contexts', 'wrongChoices']) {
            if (before[k]) patch[k] = before[k];
            else delete card[k];
          }
          TA.vocab.update(state, card.id, patch);
        }
        ok = true;
        onUndone();
      }, how());
      return ok;
    };
    return { ...res, undo };
  }

  // ---------- Gắn vào trang ----------
  /** Nạp từ điển rồi vẽ ruột khay (không vẽ lại cả trang). build(core, learner) → ứng viên; onPlay(cand): nghe lại câu. */
  function mount(root, ctx, { key, build, onPlay, locked: busy = false } = {}) {
    if (!root || busy || locked()) return Promise.resolve();
    const section = [...root.querySelectorAll('[data-harvest]')].find((el) => el.getAttribute('data-harvest') === key);
    if (!section) return Promise.resolve();
    const ui = uiOf(key);
    ui.play = !!onPlay;
    let cands = [];

    const paint = (focusKey) => {
      cands = build(TA.dict.current(), TA.dict.currentLearner()) || [];
      section.innerHTML = String(view(cands, ui));
      section.hidden = !section.innerHTML;
      const box = section.querySelector && section.querySelector('details');
      if (box) box.ontoggle = () => { ui.open = box.open; };
      if (!focusKey || !section.querySelector || section.isConnected === false) return;
      const rows = [...section.querySelectorAll('[data-hv-row]')];
      const row = rows.find((el) => el.getAttribute('data-hv-row') === focusKey);
      const btn = (!box || box.open) && row && row.querySelector('button:not([disabled])');
      // Khay hết dòng thì không còn summary: tiêu điểm về vùng nội dung
      const to = btn || section.querySelector('summary') || document.getElementById('app-main');
      if (to) to.focus({ preventScroll: true });
    };

    // Khay còn trên trang thì tự vẽ, không để router vẽ lại cả trang; đã rời trang thì để trang mới vẽ lại
    const how = () => (section.isConnected ? { quiet: true } : {});

    const commit = (cand, rowKey = cand.key) => {
      const got = save(cand, how);
      if (!got) return;
      ui.done.add(cand.key);
      paint(rowKey);
      toast(got.created ? `Đã thêm “${cand.word}” vào sổ` : `Đã thêm câu vào thẻ “${cand.word}”`, {
        timeout: UNDO_MS,
        action: { label: 'Hoàn tác', run: () => {
          if (!got.undo(() => ui.done.delete(cand.key))) { toast('Thẻ đã đổi nên không hoàn tác được', { type: 'info' }); return; }
          paint(rowKey);
        } },
      });
    };

    section.onclick = (e) => {
      if (e.detail > 1 || locked()) return;   // cú bấm thứ hai của bấm đúp không được thao tác tiếp
      const hit = (name) => {
        const el = e.target.closest && e.target.closest(`[data-hv-${name}]`);
        return el ? cands.find((c) => c.key === el.getAttribute(`data-hv-${name}`)) : null;
      };
      let c = hit('add');
      if (c) { commit(c); return; }
      c = hit('extra');
      if (c && c.extraWrong) { commit(c.extraWrong, c.key); return; }
      c = hit('play');
      if (c) { if (onPlay) onPlay(c); return; }
      c = hit('drop');
      if (c) { ui.dismissed.add(c.key); paint(c.key); return; }
      c = hit('pair');
      if (!c) return;
      const d = ui.drafts.get(c.key) || c.pair;
      const a = String(d.a || '').trim();
      const b = String(d.b || '').trim();
      if (!a || !b) { toast('Điền cả hai ô trước khi lưu cặp', { type: 'info' }); return; }
      const edited = a !== c.pair.a;
      commit({ ...c, word: a, pair: { a, b }, existingId: edited ? null : c.existingId });
    };

    section.oninput = (e) => {
      const t = e.target;
      for (const k of ['a', 'b']) {
        const id = t.getAttribute && t.getAttribute(`data-hv-${k}`);
        const c = id && cands.find((x) => x.key === id);
        if (c) ui.drafts.set(id, { ...(ui.drafts.get(id) || c.pair), [k]: t.value });
      }
    };

    if (TA.dict.current() && TA.dict.currentLearner()) { paint(); return Promise.resolve(); }
    return TA.dict.ensureCore()
      .then(() => TA.dict.ensureLearner().catch(() => null))
      .then(() => { if (!locked() && section.isConnected !== false) paint(); })
      .catch((err) => { console.warn('[khay-tu]', err); });
  }

  TA.harvestTray = { render, mount, view };
})(window.TA);
