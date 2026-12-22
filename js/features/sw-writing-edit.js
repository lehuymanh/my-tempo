/**
 * Trang Xem & sửa đề Writing (#/sw/writing/:id/edit):
 * 8 tab câu hỏi (Q1–5 tranh + 2 từ + cắt tranh, Q6–7 email, Q8 bài luận),
 * tài liệu gốc cạnh bên, và hộp nhờ Claude điền giúp qua MCP.
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;

  const TASK_LABELS = {
    write_sentence: 'Viết câu theo tranh',
    respond_email: 'Trả lời email',
    opinion_essay: 'Bài luận nêu ý kiến',
  };

  function filled(v) {
    return typeof v === 'string' && v.trim() !== '';
  }

  function missingFields(item) {
    if (!item || typeof item !== 'object') return ['thiếu câu này'];
    if (item.task === 'write_sentence') {
      const w = Array.isArray(item.words) ? item.words : [];
      return [
        !filled(item.image) && 'chưa có tranh',
        !filled(w[0]) && 'thiếu từ thứ nhất',
        !filled(w[1]) && 'thiếu từ thứ hai',
      ].filter(Boolean);
    }
    if (item.task === 'respond_email') {
      const em = item.email && typeof item.email === 'object' ? item.email : {};
      return [
        !filled(em.body) && 'thiếu nội dung email',
        !filled(item.directions) && 'thiếu yêu cầu trả lời',
      ].filter(Boolean);
    }
    return [!filled(item.question) && 'thiếu câu hỏi'].filter(Boolean);
  }

  function fillWritingPrompt(examId) {
    const id = String(examId || '');
    return [
      `Dùng MCP server toeic-speaking để điền đề TOEIC Writing có exam_id = "${id}".`,
      'Làm theo prompt fill_writing_exam của server: get_writing_sources để đọc tài liệu gốc → save_writing_exam với đủ 8 câu.',
      'Chép nguyên văn chữ tiếng Anh của đề. Câu 1–5: hai từ cho sẵn và tranh (cắt từ trang bằng {source, crop} nếu tranh nằm chung trang). Câu 6–7: chỉ subject, sent, body và directions, không From/To. Câu 8: câu hỏi.',
      'Sau khi lưu, báo lại các problems còn lại; nếu ready=true thì báo đề đã sẵn sàng.',
      'Nếu không thấy tool của toeic-speaking, dừng lại và nhắc tôi mở Cài đặt của Nhịp để kết nối.',
    ].join('\n');
  }

  // So sánh không phụ thuộc thứ tự khoá: JSON từ bộ máy và đối tượng sửa tại chỗ có thể khác thứ tự.
  function stableJson(v) {
    if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
    if (v && typeof v === 'object') {
      return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined)
        .map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}`;
    }
    return JSON.stringify(v === undefined ? null : v);
  }
  const cloneJson = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  /**
   * Gộp ba chiều bản đang sửa (local) với bản hiện có trên bộ máy (server), lấy bản lúc mở trang (base)
   * làm gốc: so từng khoá cấp đầu (tên đề…) và từng câu theo q. Chỉ một bên đổi → lấy bên đó; cả hai đổi
   * khác nhau → giữ bản đang sửa nhưng báo xung đột để hỏi trước khi ghi đè (tab khác, Claude điền đề).
   * Trả về { data, conflicts: ['Tên đề', 'Câu 8'], adopted: [...] }.
   */
  function mergeDraft(base, local, server) {
    const b = base || {};
    const l = local || {};
    const sv = server || {};
    const out = {};
    const conflicts = [];
    const adopted = [];
    const pick = (label, bv, lv, svv) => {
      const bj = stableJson(bv);
      const lj = stableJson(lv);
      const sj = stableJson(svv);
      if (lj === sj || sj === bj) return lv;
      if (lj === bj) { adopted.push(label); return cloneJson(svv); }
      conflicts.push(label);
      return lv;
    };
    const keys = new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(sv)]);
    keys.delete('items');
    for (const k of keys) {
      const v = pick(k === 'title' ? 'Tên đề' : k, b[k], l[k], sv[k]);
      if (v !== undefined) out[k] = v;
    }
    const byQ = (arr) => new Map((Array.isArray(arr) ? arr : []).filter((it) => it && it.q != null).map((it) => [it.q, it]));
    const bq = byQ(b.items);
    const lq = byQ(l.items);
    const sq = byQ(sv.items);
    const qs = [...new Set([...bq.keys(), ...lq.keys(), ...sq.keys()])].sort((x, y) => x - y);
    out.items = [];
    for (const q of qs) {
      const v = pick(`Câu ${q}`, bq.get(q), lq.get(q), sq.get(q));
      if (v !== undefined && v !== null) out.items.push(v);
    }
    return { data: out, conflicts, adopted };
  }

  function sourceImageUrl(examId, name, bust) {
    const query = { id: examId, name };
    if (bust != null && bust !== '') query.t = String(bust);
    return TA.sw.api.url('/writing/source', query);
  }

  function renderOffline() {
    return html`
      <nav class="crumbs" aria-label="Đường dẫn">
        <a href="#/sw">Nói &amp; Viết</a>${TA.icon('chevron-right')}<span>Xem &amp; sửa đề Writing</span>
      </nav>
      <section class="card card--roomy sw-status sw-status--offline">
        <h2 class="sw-status__title">Mở Nhịp bằng biểu tượng Nhịp TOEIC để sửa đề Writing</h2>
        <p class="small muted">Trang này cần máy chủ cục bộ của Nhịp để đọc và lưu đề Writing.</p>
        <div class="row-wrap sw-status__actions">
          <a class="btn btn--sm" href="#/sw">${TA.icon('chevron-left')}Về Nói &amp; Viết</a>
        </div>
      </section>`;
  }

  function renderShell(examId) {
    return html`
      <nav class="crumbs" aria-label="Đường dẫn">
        <a href="#/sw">Nói &amp; Viết</a>${TA.icon('chevron-right')}<span>Xem &amp; sửa đề Writing</span>
      </nav>

      <header class="page-head sw-we-head">
        <div class="page-head__text">
          <h1 class="page-title">Xem &amp; sửa đề Writing</h1>
          <p class="page-lede">Hoàn thiện đủ 8 câu từ tài liệu gốc, hoặc chép lời nhắn để Claude điền giúp qua MCP.</p>
        </div>
        <div class="row-wrap">
          <a class="btn btn--ghost btn--sm" href="#/sw">${TA.icon('chevron-left')}Về thư viện</a>
          <button type="button" class="btn btn--primary btn--sm" data-we-save disabled>${TA.icon('check')}Lưu đề</button>
        </div>
      </header>

      <div class="stack sw-we-body">
        <section class="card card--pad-sm sw-we-top">
          <div class="grid-12 sw-we-top__grid">
            <div class="span-7 field">
              <label class="field__label" for="we-title">Tên đề Writing</label>
              <input id="we-title" type="text" class="input input--sm" maxlength="120" autocomplete="off" placeholder="Nhập tên đề…" data-we-title>
            </div>
            <div class="span-5 sw-we-claude">
              <div class="sw-we-claude__head">
                <span class="small"><strong>Nhờ Claude điền giúp</strong></span>
                <button type="button" class="btn btn--sm" data-we-copy-claude>${TA.icon('copy')}Chép lời nhắn</button>
              </div>
              <details class="sw-we-claude__details">
                <summary class="xs muted">Xem nội dung lời nhắn MCP</summary>
                <pre class="prompt-box sw-cmd-box">${fillWritingPrompt(examId)}</pre>
              </details>
            </div>
          </div>
          <div class="sw-we-status" role="status" aria-live="polite" data-we-status>
            <p class="small muted">Đang tải bản nháp đề Writing…</p>
          </div>
        </section>

        <div class="grid-12 sw-we-layout">
          <section class="span-7 card sw-we-editor">
            <div class="tabs sw-we-tabs" role="tablist" aria-label="8 câu Writing" data-we-tabs></div>
            <div class="sw-we-panel" id="we-panel" role="tabpanel" data-we-panel>
              <p class="small muted">Đang tải câu hỏi…</p>
            </div>
          </section>

          <aside class="span-5 card sw-we-sources-card">
            <div class="card__head">
              <h2 class="card__title">${TA.icon('file')}Tài liệu gốc</h2>
            </div>
            <div class="stack sw-we-sources" data-we-sources>
              <p class="small muted">Đang tải tài liệu gốc…</p>
            </div>
          </aside>
        </div>
      </div>

      <dialog class="sw-crop-dialog" data-we-crop-dialog aria-labelledby="we-crop-title">
        <div class="sw-crop-dialog__inner">
          <div class="card__head">
            <h2 class="card__title" id="we-crop-title" data-we-crop-title>Cắt tranh</h2>
            <button type="button" class="btn btn--ghost btn--sm btn--icon" data-we-crop-cancel aria-label="Đóng">${TA.icon('x', { size: 16 })}</button>
          </div>
          <p class="xs muted sw-crop-dialog__hint">Kéo chuột trên ảnh để khoanh vùng bức tranh, rồi bấm "Lưu vùng cắt".</p>
          <div class="sw-crop-canvas-wrap">
            <canvas class="sw-crop-canvas" data-we-crop-canvas></canvas>
          </div>
          <div class="row-wrap sw-crop-dialog__actions">
            <button type="button" class="btn btn--primary btn--sm" data-we-crop-ok disabled>${TA.icon('check')}Lưu vùng cắt</button>
            <button type="button" class="btn btn--sm" data-we-crop-all>Dùng nguyên ảnh này</button>
            <button type="button" class="btn btn--ghost btn--sm" data-we-crop-cancel>Huỷ</button>
          </div>
        </div>
      </dialog>`;
  }

  TA.registry.page({
    id: 'sw-writing-edit',
    path: '/sw/writing/:id/edit',
    title: 'Xem & sửa đề Writing',
    render(ctx) {
      if (!TA.sw || !TA.sw.enabled) return renderOffline();
      return renderShell(ctx.params.id || '');
    },
    mount(root, ctx) {
      if (!TA.sw || !TA.sw.enabled) return;

      const examId = ctx.params.id || '';
      const $ = (sel) => root.querySelector(sel);

      let alive = true;
      let data = null;
      let sourceImages = [];
      let currentQ = 1;
      let dirty = false;
      let saving = false;
      let bust = Date.now();
      let serverErrors = [];
      let base = null; // bản đề trên bộ máy lúc mở trang / lần lưu gần nhất, để gộp với sửa ở tab khác

      const onBeforeUnload = (e) => {
        if (dirty) e.preventDefault();
      };
      const onKeyDown = (e) => {
        if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key || '').toLowerCase() === 's') {
          e.preventDefault();
          saveDraft();
        }
      };
      window.addEventListener('beforeunload', onBeforeUnload);
      document.addEventListener('keydown', onKeyDown);
      if (typeof ctx.guard === 'function') {
        // keepDom: nháp chỉ nằm trong trang đang mở, nên dữ liệu đổi (thêm từ, đồng bộ…) không được vẽ đè
        ctx.guard(() => (dirty ? 'Các thay đổi của đề Writing chưa được lưu. Bạn có chắc muốn rời trang?' : null), { keepDom: true });
      }
      ctx.cleanup(() => {
        alive = false;
        window.removeEventListener('beforeunload', onBeforeUnload);
        document.removeEventListener('keydown', onKeyDown);
      });

      const getItem = (q) => (data && Array.isArray(data.items) ? data.items.find((i) => i.q === q) : null);

      function renderStatus(errors) {
        if (errors !== undefined) serverErrors = Array.isArray(errors) ? errors : [];
        const box = $('[data-we-status]');
        if (!box || !data) return;
        const gaps = (data.items || [])
          .map((it) => [it.q, missingFields(it)])
          .filter(([, m]) => m.length > 0);
        const ok = !gaps.length && !serverErrors.length;
        if (ok) {
          box.innerHTML = String(html`
            <p class="small sw-good-text">${dirty ? 'Đủ 8 câu. Bấm "Lưu đề" để lưu thay đổi.' : 'Đề đủ 8 câu và hợp lệ. Đã sẵn sàng trong thư viện.'}</p>`);
          return;
        }
        box.innerHTML = String(html`
          <p class="small sw-warn-text">Đề chưa hoàn chỉnh:</p>
          <ul class="small sw-we-gap-list">
            ${gaps.length ? gaps.map(([q, m]) => html`
              <li><button type="button" class="link-btn" data-we-jump="${q}">Câu ${q}</button>: ${m.join(', ')}</li>`)
              : serverErrors.map((err) => html`<li>${err}</li>`)}
          </ul>`);
      }

      function renderTabs() {
        const tabsEl = $('[data-we-tabs]');
        if (!tabsEl || !data) return;
        tabsEl.innerHTML = String(html`
          ${(data.items || []).map((it) => {
            const gaps = missingFields(it);
            const selected = it.q === currentQ;
            return html`
              <button
                type="button"
                role="tab"
                id="we-tab-${it.q}"
                class="tab sw-we-tab${gaps.length ? ' is-gap' : ''}"
                data-we-tab="${it.q}"
                aria-selected="${selected ? 'true' : 'false'}"
                aria-controls="we-panel"
                tabindex="${selected ? '0' : '-1'}"
                title="${gaps.length ? gaps.join(', ') : 'Đã đủ'}"
              >Câu ${it.q}${gaps.length ? html`<span class="sw-we-tab__dot" aria-hidden="true"></span>` : ''}</button>`;
          })}`);
      }

      function renderPanel(q) {
        currentQ = q;
        const panel = $('[data-we-panel]');
        const it = getItem(q);
        renderTabs();
        if (!panel || !it) return;
        panel.setAttribute('aria-labelledby', `we-tab-${q}`);

        const taskTitle = TASK_LABELS[it.task] || it.task || '';
        if (it.task === 'write_sentence') {
          const words = Array.isArray(it.words) ? it.words : ['', ''];
          panel.innerHTML = String(html`
            <h2 class="sw-we-panel__title">Câu ${it.q} · ${taskTitle}</h2>
            <div class="stack sw-we-panel__body">
              <div class="sw-we-picture-box">
                ${filled(it.image)
                  ? html`<img class="sw-we-picture" src="${sourceImageUrl(examId, it.image, bust)}" alt="Tranh câu ${it.q}">`
                  : html`<p class="small muted">Chưa có tranh cho câu này.</p>`}
              </div>
              <div class="stack">
                <p class="xs muted">Chọn một ảnh từ tài liệu gốc để cắt lấy tranh cho câu ${it.q}:</p>
                ${sourceImages.length ? html`
                  <div class="sw-we-thumbs">
                    ${sourceImages.map((name) => html`
                      <button type="button" class="sw-we-thumb" data-we-pick-source="${name}" aria-label="Cắt tranh từ ${name}">
                        <img src="${sourceImageUrl(examId, name)}" alt="">
                      </button>`)}
                  </div>` : html`
                  <p class="xs muted">Tài liệu gốc không có ảnh. Hãy thêm lại đề kèm ảnh chụp trang đề.</p>`}
              </div>
              <div class="form-grid">
                <div class="field">
                  <label class="field__label" for="we-word-0">Từ thứ nhất</label>
                  <input id="we-word-0" type="text" class="input input--sm" lang="en" spellcheck="false" value="${words[0] || ''}" data-we-word="0">
                </div>
                <div class="field">
                  <label class="field__label" for="we-word-1">Từ thứ hai</label>
                  <input id="we-word-1" type="text" class="input input--sm" lang="en" spellcheck="false" value="${words[1] || ''}" data-we-word="1">
                </div>
              </div>
            </div>`);
          return;
        }

        if (it.task === 'respond_email') {
          const em = it.email && typeof it.email === 'object' ? it.email : {};
          panel.innerHTML = String(html`
            <h2 class="sw-we-panel__title">Câu ${it.q} · ${taskTitle}</h2>
            <div class="stack sw-we-panel__body">
              <div class="form-grid">
                <div class="field">
                  <label class="field__label" for="we-email-subject">Subject (tiêu đề)</label>
                  <input id="we-email-subject" type="text" class="input input--sm" lang="en" spellcheck="false" value="${em.subject || ''}" data-we-field="email.subject">
                </div>
                <div class="field">
                  <label class="field__label" for="we-email-sent">Sent (thời gian gửi)</label>
                  <input id="we-email-sent" type="text" class="input input--sm" lang="en" spellcheck="false" value="${em.sent || ''}" data-we-field="email.sent">
                </div>
              </div>
              <div class="field">
                <label class="field__label" for="we-email-body">Nội dung email</label>
                <textarea id="we-email-body" class="input" rows="8" lang="en" spellcheck="false" data-we-field="email.body">${em.body || ''}</textarea>
              </div>
              <div class="field">
                <label class="field__label" for="we-directions">Yêu cầu trả lời (Directions)</label>
                <textarea id="we-directions" class="input" rows="3" lang="en" spellcheck="false" data-we-field="directions">${it.directions || ''}</textarea>
              </div>
            </div>`);
          return;
        }

        panel.innerHTML = String(html`
          <h2 class="sw-we-panel__title">Câu ${it.q} · ${taskTitle}</h2>
          <div class="stack sw-we-panel__body">
            <div class="field">
              <label class="field__label" for="we-question">Câu hỏi bài luận</label>
              <textarea id="we-question" class="input" rows="6" lang="en" spellcheck="false" data-we-field="question">${it.question || ''}</textarea>
            </div>
          </div>`);
      }

      function renderSources(src) {
        const box = $('[data-we-sources]');
        if (!box) return;
        const files = Array.isArray(src && src.files) ? src.files : [];
        const blocks = Array.isArray(src && src.blocks) ? src.blocks : [];
        box.innerHTML = String(html`
          ${files.length ? html`<p class="xs muted">Nguồn: ${files.join(', ')}</p>` : ''}
          ${blocks.length ? blocks.map((b) => (b.image
            ? html`<img class="sw-we-source-img" src="${sourceImageUrl(examId, b.image)}" alt="${b.image}" loading="lazy">`
            : html`<pre class="sw-we-source-text" lang="en">${b.text || ''}</pre>`))
            : html`<p class="small muted">Đề này không có tài liệu gốc đính kèm.</p>`}`);
      }

      async function saveDraft() {
        if (!data || saving) return;
        saving = true;
        const saveBtn = $('[data-we-save]');
        const titleInput = $('[data-we-title]');
        data.title = titleInput ? titleInput.value.trim() : (data.title || '');
        for (const it of data.items || []) {
          if (Array.isArray(it.words)) it.words = it.words.map((w) => String(w || '').trim());
        }
        if (saveBtn) saveBtn.disabled = true;
        try {
          // Lưu là ghi cả đề: đọc lại bản trên bộ máy trước để không đè tên/câu vừa đổi ở tab khác.
          let adopted = [];
          let fresh = null;
          try {
            const latest = await TA.sw.api.get('/writing/draft', { query: { id: examId } });
            fresh = latest && latest.data && typeof latest.data === 'object' ? latest.data : null;
          } catch { fresh = null; /* không đọc được thì lưu như cũ; lỗi thật sẽ hiện ở lệnh PUT */ }
          if (!alive) return;
          if (fresh && base) {
            const merged = mergeDraft(base, data, fresh);
            if (merged.conflicts.length) {
              const ok = await TA.ui.confirm({
                title: 'Đề vừa được sửa ở nơi khác',
                message: `${merged.conflicts.join(', ')} đã được đổi ở tab khác (hoặc Claude vừa điền) sau khi bạn mở trang này, và bạn cũng sửa đúng chỗ đó. Ghi đè bằng bản của bạn?`,
                confirmLabel: 'Ghi đè bằng bản của tôi',
                cancelLabel: 'Huỷ',
                danger: true,
              });
              if (!alive) return;
              if (!ok) {
                TA.ui.toast('Chưa lưu. Chép phần bạn vừa sửa ra ngoài rồi tải lại trang (F5) để xem bản mới nhất.');
                return;
              }
            }
            adopted = merged.adopted;
            data = merged.data;
            if (adopted.includes('Tên đề') && titleInput) titleInput.value = data.title || '';
          }
          const res = await TA.sw.api.put('/writing/draft', data, { query: { id: examId } });
          if (!alive) return;
          base = cloneJson(data);
          dirty = false;
          renderStatus((res && res.errors) || []);
          if (adopted.some((x) => /^Câu /.test(x))) renderPanel(currentQ);
          else renderTabs();
          const kept = adopted.length ? ` Đã giữ thay đổi mới từ nơi khác: ${adopted.join(', ')}.` : '';
          TA.ui.toast((res && res.ok ? 'Đã lưu. Đề đã sẵn sàng trong thư viện.' : 'Đã lưu bản nháp đề Writing.') + kept);
        } catch (err) {
          if (!alive) return;
          TA.ui.toast((err && (err.userMessage || err.message)) || 'Không lưu được đề Writing.', { type: 'error' });
        } finally {
          saving = false;
          if (alive && saveBtn) saveBtn.disabled = false;
        }
      }

      // ---- Crop dialog ----
      function openCrop(it, name) {
        const dialog = $('[data-we-crop-dialog]');
        const canvas = $('[data-we-crop-canvas]');
        const okBtn = $('[data-we-crop-ok]');
        const allBtn = $('[data-we-crop-all]');
        const titleEl = $('[data-we-crop-title]');
        if (!dialog || !canvas || !okBtn) return;

        const c2d = canvas.getContext('2d');
        const img = new Image();
        let rect = null;
        let start = null;
        let scale = 1;

        const cs = getComputedStyle(document.documentElement);
        const scrimColor = cs.getPropertyValue('--scrim').trim() || 'currentColor';
        const accentColor = cs.getPropertyValue('--accent').trim() || 'currentColor';

        const draw = () => {
          c2d.drawImage(img, 0, 0, canvas.width, canvas.height);
          if (!rect) return;
          c2d.fillStyle = scrimColor;
          c2d.beginPath();
          c2d.rect(0, 0, canvas.width, canvas.height);
          c2d.rect(rect.x, rect.y, rect.w, rect.h);
          c2d.fill('evenodd');
          c2d.strokeStyle = accentColor;
          c2d.lineWidth = 2;
          c2d.strokeRect(rect.x, rect.y, rect.w, rect.h);
        };

        const toPoint = (ev) => {
          const r = canvas.getBoundingClientRect();
          return {
            x: Math.max(0, Math.min(canvas.width, ((ev.clientX - r.left) / r.width) * canvas.width)),
            y: Math.max(0, Math.min(canvas.height, ((ev.clientY - r.top) / r.height) * canvas.height)),
          };
        };

        canvas.onpointerdown = (ev) => {
          start = toPoint(ev);
          canvas.setPointerCapture(ev.pointerId);
        };
        canvas.onpointermove = (ev) => {
          if (!start) return;
          const p = toPoint(ev);
          rect = {
            x: Math.min(start.x, p.x),
            y: Math.min(start.y, p.y),
            w: Math.abs(p.x - start.x),
            h: Math.abs(p.y - start.y),
          };
          draw();
        };
        canvas.onpointerup = () => {
          start = null;
          if (rect && (rect.w < 8 || rect.h < 8)) rect = null;
          okBtn.disabled = !rect;
          draw();
        };

        const finish = async (doCrop) => {
          dialog.close();
          if (doCrop && rect) {
            const out = document.createElement('canvas');
            out.width = Math.max(1, Math.round(rect.w / scale));
            out.height = Math.max(1, Math.round(rect.h / scale));
            out.getContext('2d').drawImage(img, rect.x / scale, rect.y / scale, out.width, out.height, 0, 0, out.width, out.height);
            const blob = await new Promise((resolve) => out.toBlob(resolve, 'image/png'));
            if (!blob) {
              TA.ui.toast('Không tạo được ảnh cắt.', { type: 'error' });
              return;
            }
            try {
              const res = await TA.sw.api.put('/writing/draft/picture', blob, {
                query: { id: examId, q: it.q },
                headers: { 'Content-Type': 'image/png' },
              });
              if (!alive) return;
              it.image = res.image;
            } catch (err) {
              if (!alive) return;
              TA.ui.toast((err && (err.userMessage || err.message)) || 'Không lưu được tranh.', { type: 'error' });
              return;
            }
          } else {
            it.image = name;
          }
          bust = Date.now();
          dirty = true;
          await saveDraft();
          if (alive) renderPanel(it.q);
        };

        const opener = document.activeElement;
        const restoreFocus = () => {
          if (opener && opener.isConnected && typeof opener.focus === 'function') {
            opener.focus({ preventScroll: true });
          }
        };

        if (titleEl) titleEl.textContent = `Cắt tranh câu ${it.q}`;
        okBtn.disabled = true;
        okBtn.onclick = () => finish(true);
        if (allBtn) allBtn.onclick = () => finish(false);

        img.onload = () => {
          if (!alive) return;
          scale = Math.min(1, 860 / img.naturalWidth, 520 / img.naturalHeight);
          canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
          draw();
          if (typeof dialog.showModal === 'function') {
            dialog.addEventListener('close', restoreFocus, { once: true });
            dialog.showModal();
          }
        };
        img.onerror = () => {
          TA.ui.toast('Không tải được ảnh gốc để cắt.', { type: 'error' });
        };
        img.src = sourceImageUrl(examId, name);
      }

      // ---- Events ----
      ctx.on('click', '[data-we-save]', () => saveDraft());

      ctx.on('click', '[data-we-copy-claude]', async () => {
        try {
          await navigator.clipboard.writeText(fillWritingPrompt(examId));
          TA.ui.toast('Đã sao chép lời nhắn. Dán vào Claude Desktop hoặc Claude Code.');
        } catch {
          TA.ui.toast('Không sao chép tự động được: hãy mở phần xem lời nhắn và nhấn Ctrl C', { type: 'error' });
        }
      });

      ctx.on('click', '[data-we-tab]', (e, btn) => {
        const q = Number(btn.dataset.weTab);
        if (Number.isInteger(q)) renderPanel(q);
      });

      ctx.on('keydown', '[data-we-tabs]', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        const step = e.key === 'ArrowRight' ? 1 : -1;
        const nextQ = ((currentQ - 1 + step + 8) % 8) + 1;
        renderPanel(nextQ);
        const tabBtn = $(`[data-we-tab="${nextQ}"]`);
        if (tabBtn) tabBtn.focus();
      });

      ctx.on('click', '[data-we-jump]', (e, btn) => {
        const q = Number(btn.dataset.weJump);
        if (Number.isInteger(q)) renderPanel(q);
      });

      ctx.on('click', '[data-we-pick-source]', (e, btn) => {
        const it = getItem(currentQ);
        if (it && btn.dataset.wePickSource) openCrop(it, btn.dataset.wePickSource);
      });

      ctx.on('click', '[data-we-crop-cancel]', () => {
        const dialog = $('[data-we-crop-dialog]');
        if (dialog && dialog.open) dialog.close();
      });

      ctx.on('input', '[data-we-title]', () => {
        dirty = true;
        renderStatus();
      });

      ctx.on('input', '[data-we-word]', (e, input) => {
        const it = getItem(currentQ);
        if (!it) return;
        const idx = Number(input.dataset.weWord);
        if (idx !== 0 && idx !== 1) return;
        const w = Array.isArray(it.words) ? it.words.slice(0, 2) : ['', ''];
        while (w.length < 2) w.push('');
        w[idx] = input.value;
        it.words = w;
        dirty = true;
        renderTabs();
        renderStatus();
      });

      ctx.on('input', '[data-we-field]', (e, input) => {
        const it = getItem(currentQ);
        if (!it) return;
        const path = input.dataset.weField;
        if (path === 'email.subject' || path === 'email.sent' || path === 'email.body') {
          if (!it.email || typeof it.email !== 'object') it.email = {};
          it.email[path.split('.')[1]] = input.value;
        } else if (path === 'directions') {
          it.directions = input.value;
        } else if (path === 'question') {
          it.question = input.value;
        }
        dirty = true;
        renderTabs();
        renderStatus();
      });

      // ---- Load draft ----
      TA.sw.api.get('/writing/draft', { query: { id: examId } }).then((draft) => {
        if (!alive) return;
        data = draft && draft.data ? draft.data : { title: '', items: [] };
        base = cloneJson(data);
        data.items = (Array.isArray(data.items) ? data.items : []).slice().sort((a, b) => a.q - b.q);
        const sources = (draft && draft.sources) || { files: [], blocks: [] };
        sourceImages = (sources.blocks || []).filter((b) => b && b.image).map((b) => b.image);

        const titleInput = $('[data-we-title]');
        if (titleInput) titleInput.value = data.title || '';
        const saveBtn = $('[data-we-save]');
        if (saveBtn) saveBtn.disabled = false;

        document.title = `${data.title || 'Đề Writing'} · Xem & sửa đề · Nhịp TOEIC`;
        renderSources(sources);
        const firstGap = data.items.find((it) => missingFields(it).length > 0);
        renderPanel(firstGap ? firstGap.q : (data.items[0] ? data.items[0].q : 1));
        renderStatus((draft && draft.errors) || []);
      }).catch((err) => {
        if (!alive) return;
        const box = $('[data-we-status]');
        if (box) {
          box.innerHTML = String(html`
            <p class="small sw-error-text">${(err && (err.userMessage || err.message)) || 'Không tải được bản nháp đề Writing.'}</p>`);
        }
      });
    },
  });

  TA.swWritingEdit = {
    mergeDraft,
    missingFields,
    fillWritingPrompt,
    sourceImageUrl,
  };
})(window.TA);
