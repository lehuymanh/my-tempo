/** Thẻ "Bản đồ phủ TOEIC" ở trang Từ vựng, hộp thăm dò 2 phút và hộp học 5 từ TSL tiếp theo. */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const GROUPS = [['mature', 'Vững'], ['learning', 'Đang ôn'], ['known', 'Tự nhận đã biết'], ['unseen', 'Chưa gặp']];
  const ROWS = [['tsl', 'TSL', ''], ['bsl', 'BSL', 'BSL ngoài TSL: ']];
  const SCOPE = 'Tỷ lệ % là ước lượng trong số từ chưa có trong sổ và chưa đánh dấu.';
  const HOLD = { backlog: 'Đang còn nhiều thẻ trễ nên các từ này chưa được hỏi ngay.', vacation: 'Đang trong ngày nghỉ nên các từ này chưa được hỏi ngay.', easy: 'Hôm nay là ngày nhẹ nên các từ này chưa được hỏi ngay.', exam: 'Còn không quá 7 ngày tới ngày thi nên Nhịp tạm không đưa từ mới vào ôn. Tắt ở Cài đặt → Ôn tập → Cách học từ.' };

  let loadError = false;
  let runs = 0;

  const num = (n) => (Number.isFinite(n) ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '–');
  const unit = (v) => Number.isFinite(v) && v >= 0 && v <= 1;

  /** "39–76%" từ một khoảng 0..1 hợp lệ; không hợp lệ thì ''. */
  function range(e) {
    if (!e || !unit(e.low) || !unit(e.mid) || !unit(e.high) || e.low > e.high) return '';
    const a = Math.round(e.low * 100), b = Math.round(e.high * 100);
    return a === b ? `${a}%` : `${a}–${b}%`;
  }

  function estimateText(estimate, key, prefix) {
    const r = range(estimate && typeof estimate === 'object' ? estimate[key] : null);
    if (!r) return `${prefix}Chưa có ước lượng`;
    return `${prefix}Biết khoảng ${r}${estimate.foils === 1 ? ' · ước lượng thô' : ''}`;
  }

  function row([key, name, prefix], groups, estimate) {
    const g = (groups && groups[key]) || {};
    const label = `${name}: ${GROUPS.map(([id, text]) => `${text} ${num(g[id])}`).join(', ')}`;
    return html`<div class="vmap__row">
      <p class="vmap__label"><b>${name}</b> <span>${num(g.total)} từ</span></p>
      <div class="vmap__bar" role="img" aria-label="${label}">${GROUPS.map(([id]) => html`<span class="vmap__seg vmap__fill--${id}" style="flex:${Number(g[id]) || 0} 1 0;min-width:${g[id] ? 3 : 0}px"></span>`)}</div>
      <ul class="vmap__legend">${GROUPS.map(([id, text]) => html`<li><span class="vmap__swatch vmap__fill--${id}" aria-hidden="true"></span><span class="vmap__name">${text}</span><b class="vmap__num">${num(g[id])}</b></li>`)}</ul>
      <p class="vmap__est">${estimateText(estimate, key, prefix)}</p>
    </div>`;
  }

  /** Vẽ thẻ bản đồ; chưa có lõi hoặc lỗi vẫn giữ nguyên khung. */
  function view({ loaded, error, groups, estimate, doneAt } = {}) {
    const done = TA.store.known.isDate(doneAt);
    return html`<section class="card vmap" data-vmap aria-label="Bản đồ phủ TOEIC">
      <h2 class="vmap__title">Bản đồ phủ TOEIC</h2>
      <p class="small muted vmap__lede">TSL: từ hay gặp trong đề TOEIC. BSL: từ tiếng Anh thương mại.</p>
      <div class="vmap__rows">${ROWS.map((r) => row(r, loaded ? groups : null, estimate))}</div>
      <div class="vmap__foot">
        <p class="vmap__note${error ? ' vmap__off' : ''}">${SCOPE}</p>
        <div class="vmap__error${error ? '' : ' vmap__off'}"><span role="alert">${error ? 'Chưa đọc được từ điển.' : ''}</span>
          <button type="button" class="btn" data-vmap-act="retry">Thử lại</button></div>
      </div>
      <div class="vmap__actions">
        <button type="button" class="btn" data-vmap-act="check"${attr('disabled', !loaded)}>${done ? 'Thăm dò lại' : 'Thăm dò 2 phút'}</button>
        <button type="button" class="btn btn--primary" data-vmap-act="next"${attr('disabled', !loaded)}>Học 5 từ tiếp</button>
      </div>
    </section>`;
  }

  function render(state) {
    const core = TA.dict.current();
    const k = (state && state.knownWords) || {};
    return view({ loaded: !!core, error: !core && loadError, groups: core ? TA.probe.groups(state, core) : null, estimate: k.probeEstimate, doneAt: k.probeDoneAt });
  }

  // ---------- Thăm dò 2 phút ----------
  function resultHtml(r) {
    if (!r.ok) {
      return html`<p class="vquiz__msg">Có vài từ bấm nhanh quá, thử lại nhé</p>
        <div class="vquiz__acts"><button type="button" class="btn btn--primary" data-vq="again">Làm lại</button></div>`;
    }
    return html`${ROWS.map(([key, name, prefix]) => html`<p class="vquiz__msg">${estimateText(r, key, prefix || `${name}: `)}</p>`)}
      <p class="small muted">${SCOPE}</p>
      <p class="small">Đã đánh dấu đã biết ${r.known.length} từ.</p>
      <div class="vquiz__acts"><button type="button" class="btn btn--primary" data-vq="done">Xong</button></div>`;
  }

  function openCheck(repaint) {
    const core = TA.dict.current();
    if (!core) return;
    let items = [], at = 0, answers = {}, asking = false;
    let stage = null, live = null, api = null;

    const draw = (view, focus) => {
      const inside = stage.contains(document.activeElement);
      stage.innerHTML = String(view);
      const b = focus && inside && stage.querySelector(`[data-vq="${focus}"]`);
      if (b) b.focus();
    };
    const question = (focus) => {
      const x = items[at];
      draw(html`<p class="vquiz__count">${at + 1}/${items.length}</p>
        <p class="vquiz__word" lang="en">${x.word}</p>
        <div class="vquiz__acts">
          <button type="button" class="btn" data-vq="no" data-autofocus>← Chưa chắc</button>
          <button type="button" class="btn btn--primary" data-vq="yes">Biết nghĩa →</button>
        </div>`, focus);
      live.innerHTML = String(html`${at + 1}/${items.length}: <span lang="en">${x.word}</span>`);
    };
    const start = () => {
      items = TA.probe.sample(TA.store.get(), { core, seed: `${Date.now()}-${++runs}` }).items;
      at = 0;
      answers = {};
      asking = items.length > 0;
      return asking;
    };
    const finish = () => {
      asking = false;
      const r = TA.probe.score(items, answers);
      if (r.ok) {
        TA.store.update((st) => { TA.probe.save(st, r, { today: TA.util.todayISO() }); });
        repaint();
      }
      draw(resultHtml(r), r.ok ? 'done' : 'again');
      live.textContent = r.ok ? 'Đã xong.' : 'Có vài từ bấm nhanh quá, thử lại nhé';
    };
    const answer = (yes) => {
      if (!asking) return;
      answers[items[at].word] = yes;
      at++;
      if (at < items.length) question(yes ? 'yes' : 'no');
      else finish();
    };
    const onKey = (e) => {
      if (e.repeat) { if (e.key === 'Enter' || e.key === ' ') e.preventDefault(); return; }
      if (!asking || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      answer(e.key === 'ArrowRight');
    };

    if (!start()) { TA.ui.toast('Không còn từ nào chưa có trong sổ để thử.', { type: 'info' }); return; }
    TA.ui.panel({
      title: 'Thăm dò 2 phút',
      body: html`<div class="vquiz"><div data-vq-stage></div><p class="sr-only" aria-live="polite" data-vq-live></p></div>`,
      onMount(el, panel) {
        api = panel;
        const body = el.querySelector('.panel__body');
        stage = body.querySelector('[data-vq-stage]');
        live = body.querySelector('[data-vq-live]');
        body.addEventListener('click', (e) => {
          const b = e.target.closest('[data-vq]');
          if (!b || e.detail > 1) return;
          const act = b.dataset.vq;
          if (act === 'yes' || act === 'no') answer(act === 'yes');
          else if (act === 'done') api.close();
          else if (act === 'again' && start()) question('no');
        });
        document.addEventListener('keydown', onKey);
        question();
      },
      onClose: () => document.removeEventListener('keydown', onKey),
    });
  }

  // ---------- Học 5 từ TSL tiếp theo ----------
  const GUARD_MS = 550; // qua ngưỡng bấm đúp 500 ms mặc định của Windows
  /** Chặn cú chuột hoặc chạm kế tiếp trong chốc lát, để bấm đúp không xuyên qua hộp đang đóng. */
  function guardClickThrough() {
    const path = TA.router && TA.router.current && TA.router.current.path;
    const stop = (e) => {
      if (!e.detail) return;   // bàn phím
      e.preventDefault();
      e.stopPropagation();
    };
    let timer = 0, off = null;
    const done = () => {
      clearTimeout(timer);
      document.removeEventListener('click', stop, true);
      if (off) off();
    };
    document.addEventListener('click', stop, true);
    off = TA.bus.on('route:change', (p) => { if (!p || p.path !== path) done(); });
    timer = setTimeout(done, GUARD_MS);
  }

  /** Nghĩa đầu của bộ máy từ điển, cùng cách ghép thẻ với ô tra. */
  function wordRow(state, word) {
    const model = TA.dictEngine.build(state, word, { core: TA.dict.lookupCore(word), learner: TA.dict.lookupLearner(word) });
    return { word, model, sense: model.senses[0] || null };
  }
  function fillOf({ model, sense }, userVi) {
    const E = TA.dictEngine;
    const pos = (sense && sense.pos) || '';
    return { ...E.planSave(sense, userVi), pos, ...E.ipaFor(model, pos), example: (sense && sense.example && sense.example.en) || '', dict: E.cardDict(model, sense) };
  }
  function meaningHtml(s) {
    if (s && s.vi) return html`<p class="vnext__meaning" lang="vi">${s.vi}</p>`;
    if (s && s.en) return html`<p class="vnext__meaning"><span lang="en">${s.en}</span> <span class="xs muted">tiếng Anh · ${s.label || s.enSource}</span></p>`;
    return html`<p class="vnext__meaning muted">Chưa có nghĩa: chưa vào ôn cho tới khi có nghĩa.</p>`;
  }

  /** Nhãn từ loại giống nơi khác ("n" → "n."). */
  const posLabel = (pos) => (pos ? ((TA.toeic && TA.toeic.pos(pos)) || {}).label || pos : '');

  async function openNext(ctx) {
    const [core, learner] = await Promise.all([TA.dict.ensureCore(), TA.dict.ensureLearner().catch(() => null)]);
    const state = TA.store.get();
    const rows = TA.probe.nextFive(state, { core, learner }).map((x) => wordRow(state, x.word));
    if (!rows.length) { TA.ui.toast('Mọi từ TSL đã có trong sổ hoặc đã đánh dấu biết.', { type: 'info' }); return; }
    let added = false;
    TA.ui.panel({
      title: 'Học 5 từ TSL tiếp theo',
      body: html`<ul class="vnext">${rows.map((r, i) => html`<li class="vnext__row">
        <label class="check vnext__pick"><input type="checkbox" data-vn-pick="${i}" checked><span><b lang="en">${r.word}</b> <span class="xs muted">${posLabel(r.sense && r.sense.pos)}</span></span></label>
        ${meaningHtml(r.sense)}
        ${r.sense && r.sense.vi ? '' : html`<label class="vnext__vi"><span class="xs">Nghĩa tiếng Việt</span><input class="input" type="text" data-vn-vi="${i}" maxlength="200" autocomplete="off"></label>`}
      </li>`)}</ul>`,
      foot: html`<span class="spacer"></span><button type="button" class="btn btn--ghost vnext__btn" data-close>Huỷ</button>
        <button type="button" class="btn btn--primary vnext__btn" data-vn-add>Thêm vào sổ</button>`,
      onMount(el, api) {
        el.querySelector('[data-vn-add]').addEventListener('click', (e) => {
          if (added || e.detail > 1) return;
          const picked = rows.map((r, i) => {
            if (!el.querySelector(`[data-vn-pick="${i}"]`).checked) return null;
            const input = r.sense && r.sense.vi ? null : el.querySelector(`[data-vn-vi="${i}"]`);
            return { word: r.word, fill: fillOf(r, input ? input.value : '') };
          }).filter(Boolean);
          if (!picked.length) { TA.ui.toast('Chưa chọn từ nào.', { type: 'info' }); return; }
          added = true;
          let ids = [];
          TA.store.update((st) => { ids = TA.probe.addWords(st, picked, { today: TA.util.todayISO(), core }); });
          const now = TA.store.get();
          const hold = TA.srs.buildQueue(now).hold;
          const blank = now.vocab.filter((v) => ids.includes(v.id) && !v.meaning).length;
          guardClickThrough();
          api.close();
          TA.ui.toast([`Đã thêm ${ids.length} từ.`, hold ? HOLD[hold] : '', blank ? `${blank} từ chưa có nghĩa, chưa vào ôn cho tới khi có nghĩa.` : ''].filter(Boolean).join(' '), { type: hold || blank ? 'info' : 'ok', timeout: hold || blank ? 7000 : 0 });
          ctx.rerender();
        });
      },
    });
  }

  function mount(root, ctx) {
    const repaint = () => {
      const old = root.querySelector('[data-vmap]');
      if (!old) return;
      const focused = old.contains(document.activeElement) && document.activeElement.dataset.vmapAct;
      old.outerHTML = String(render(TA.store.get()));
      const b = focused && root.querySelector(`[data-vmap-act="${focused}"]`);
      if (b) b.focus({ preventScroll: true });
    };
    const load = () => {
      const had = !!TA.dict.current();
      TA.dict.ensureLearner().catch(() => null);
      TA.dict.ensureCore().then(() => { loadError = false; if (!had) repaint(); }, () => { loadError = true; repaint(); });
    };
    ctx.on('click', '[data-vmap-act="retry"]', () => { loadError = false; repaint(); load(); });
    ctx.on('click', '[data-vmap-act="check"]', (e) => { if (!(e.detail > 1)) openCheck(repaint); });
    ctx.on('click', '[data-vmap-act="next"]', (e) => (e.detail > 1 ? null : openNext(ctx).catch(() => { TA.ui.toast('Chưa đọc được từ điển. Thử lại nhé.', { type: 'error' }); })));
    load();
  }

  TA.vocabMap = { render, mount, view };
})(window.TA);
