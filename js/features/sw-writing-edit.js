/** Trang Xem & sửa đề Writing (#/sw/writing/:id/edit): 8 tab câu hỏi, tài liệu gốc cạnh bên và hộp nhờ Claude qua MCP. */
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
        filled(w[0]) && filled(w[1]) && w[0].trim().toLowerCase() === w[1].trim().toLowerCase() && 'hai từ cho sẵn trùng nhau',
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

  const QUESTIONS = 8;

  // Câu trống đúng dạng của từng câu: chỗ để người học tự điền câu đề còn thiếu.
  function blankItem(q) {
    if (q <= 5) return { q, task: 'write_sentence', image: '', words: ['', ''] };
    if (q <= 7) return { q, task: 'respond_email', email: { subject: '', sent: '', body: '' }, directions: '' };
    return { q, task: 'opinion_essay', question: '' };
  }

  /**
   * Đủ 8 câu theo thứ tự: câu còn thiếu được thêm bản trống (added), câu số lạ hoặc bị lặp tách ra (extras).
   */
  function shapeItems(list) {
    const seen = new Map();
    const extras = [];
    for (const it of Array.isArray(list) ? list : []) {
      const q = it && typeof it === 'object' && Number.isInteger(it.q) ? it.q : null;
      if (q >= 1 && q <= QUESTIONS && !seen.has(q)) seen.set(q, it);
      else extras.push(it);
    }
    const items = [];
    const added = [];
    for (let q = 1; q <= QUESTIONS; q += 1) {
      if (seen.has(q)) {
        items.push(seen.get(q));
      } else {
        items.push(blankItem(q));
        added.push(q);
      }
    }
    return { items, extras, added };
  }

  function extraLabel(it) {
    const q = it && typeof it === 'object' && Number.isInteger(it.q) ? it.q : null;
    if (q == null) return 'một câu không có số câu';
    return q >= 1 && q <= QUESTIONS ? `câu ${q} (bị lặp)` : `câu ${q}`;
  }

  // Lời báo của bộ máy ("items/0 (câu 1): …") đọc được bằng tiếng thường.
  function plainServerError(err) {
    return String(err == null ? '' : err)
      .replace(/^items\/\d+ \(câu (\d+)\):\s*/, 'Câu $1: ')
      .replace(/^items:\s*/, '');
  }

  /** Gộp 3 chiều bản sửa (local) với server theo gốc (base); trả { data, conflicts, adopted }. */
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
          <p class="page-lede">Hoàn thiện đủ 8 câu từ tài liệu gốc, hoặc sao chép lời nhắn để trợ lý AI điền giúp.</p>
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
                <span class="small"><strong>Nhờ trợ lý AI điền giúp</strong></span>
                <button type="button" class="btn btn--sm" data-we-copy-claude>${TA.icon('copy')}Sao chép lời nhắn</button>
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
      let readOnly = false; // đề mẫu có sẵn của Nhịp: chỉ xem
      let extras = []; // câu thừa (số lạ hoặc bị lặp), chưa bị bỏ
      let addedQs = []; // câu đề còn thiếu trên đĩa, đang là bản trống để người học điền
      let editSeq = 0; // đếm lần sửa, để biết có gõ thêm trong lúc đang lưu hay không
      let saveAgain = false;
      let loadTimer = null;
      let loadSince = null;

      const WAIT_ENGINE_MS = 2 * 60 * 1000;
      const POLL_MS = 2000;
      // Mọi chỗ người học sửa đi qua đây: lời báo cũ của bộ máy hết hiệu lực và lần lưu đang chạy không coi là đã lưu hết.
      function touch() {
        dirty = true;
        editSeq += 1;
        serverErrors = [];
      }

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
        clearTimeout(loadTimer);
        window.removeEventListener('beforeunload', onBeforeUnload);
        document.removeEventListener('keydown', onKeyDown);
      });

      const getItem = (q) => (data && Array.isArray(data.items) ? data.items.find((i) => i.q === q) : null);

      function gapList() {
        return (data.items || [])
          .map((it) => [it.q, missingFields(it)])
          .filter(([, m]) => m.length > 0);
      }

      function renderSampleBox(box) {
        const broken = serverErrors.length > 0 || gapList().length > 0 || !filled(data.title);
        box.innerHTML = String(html`
          <p class="small"><strong>Đây là đề mẫu có sẵn của Nhịp.</strong> Bạn chỉ xem được, không sửa được, để đề mẫu luôn nguyên vẹn.</p>
          ${broken ? html`<p class="small sw-warn-text">Đề mẫu này đang thiếu hoặc hỏng chỗ nào đó. Bấm "Khôi phục đề mẫu gốc" để lấy lại bản đầu tiên. Bài đã làm vẫn còn nguyên.</p>` : ''}
          <div class="row-wrap">
            <button type="button" class="btn btn--primary btn--sm" data-we-copy-sample>${TA.icon('copy')}Tạo bản sao để sửa</button>
            ${broken ? html`<button type="button" class="btn btn--sm" data-we-restore-sample>${TA.icon('repeat')}Khôi phục đề mẫu gốc</button>` : ''}
          </div>`);
      }

      function renderStatus(errors) {
        if (errors !== undefined) serverErrors = Array.isArray(errors) ? errors : [];
        const box = $('[data-we-status]');
        if (!box || !data) return;
        if (readOnly) {
          renderSampleBox(box);
          return;
        }
        const gaps = gapList();
        const titleMissing = !filled(data.title);
        const stillMissing = addedQs.filter((q) => missingFields(getItem(q)).length > 0);
        const notes = [];
        if (stillMissing.length) {
          notes.push(`Đề mới có ${QUESTIONS - addedQs.length} trên ${QUESTIONS} câu, còn thiếu câu ${stillMissing.join(', ')}. Điền các tab đó rồi bấm "Lưu đề".`);
        }
        if (extras.length) {
          notes.push(`Đề có ${QUESTIONS + extras.length} câu, nhiều hơn ${QUESTIONS}. Câu thừa: ${extras.map(extraLabel).join(', ')}.`);
        }
        const ok = !gaps.length && !titleMissing && !extras.length && !serverErrors.length;
        if (ok) {
          box.innerHTML = String(html`
            <p class="small sw-good-text">${dirty ? 'Đủ 8 câu. Bấm "Lưu đề" để lưu thay đổi.' : 'Đề đủ 8 câu và hợp lệ. Đã sẵn sàng trong thư viện.'}</p>`);
          return;
        }
        const rows = [];
        if (titleMissing) rows.push(html`<li><button type="button" class="link-btn" data-we-jump-title>Tên đề</button>: chưa nhập</li>`);
        for (const [q, m] of gaps) {
          rows.push(html`<li><button type="button" class="link-btn" data-we-jump="${q}">Câu ${q}</button>: ${m.join(', ')}</li>`);
        }
        if (!rows.length) {
          for (const err of serverErrors.map(plainServerError)) {
            if (!(extras.length && /^Đề có \d+ câu, nhiều hơn/.test(err))) rows.push(html`<li>${err}</li>`); // đã nêu ở notes
          }
        }
        box.innerHTML = String(html`
          <p class="small sw-warn-text">Đề chưa hoàn chỉnh:</p>
          ${notes.map((n) => html`<p class="small">${n}</p>`)}
          ${extras.length ? html`<p><button type="button" class="btn btn--sm" data-we-drop-extra>Bỏ câu thừa</button></p>` : ''}
          <ul class="small sw-we-gap-list">${rows}</ul>`);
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
        paintPanel(q);
        if (!readOnly) return;
        const panel = $('[data-we-panel]');
        if (!panel) return;
        for (const el of panel.querySelectorAll('input, textarea')) el.readOnly = true;
        for (const el of panel.querySelectorAll('[data-we-pick-source]')) el.disabled = true;
      }

      function paintPanel(q) {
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

      // Câu thêm bản trống mà người học chưa điền gì: không coi là "sửa", để khi lưu lấy bản mới từ nơi khác nếu có.
      const isUntouchedBlank = (it) => addedQs.includes(it.q) && stableJson(it) === stableJson(blankItem(it.q));

      async function saveDraft() {
        if (!data || readOnly) return;
        if (saving) {
          saveAgain = true; // gõ thêm trong lúc đang lưu: lưu nốt ngay sau lần này
          return;
        }
        // Đề đã có tên mà người học xoá hết rồi lưu: lưu như vậy sẽ hạ đề đủ 8 câu xuống bản nháp "Chưa đủ 8 câu".
        const titleBox = $('[data-we-title]');
        if (titleBox && !String(titleBox.value || '').trim() && base && filled(base.title)) {
          TA.ui.toast('Hãy nhập tên đề rồi bấm "Lưu đề".');
          if (typeof titleBox.focus === 'function') titleBox.focus();
          return;
        }
        saving = true;
        const saveBtn = $('[data-we-save]');
        const titleInput = $('[data-we-title]');
        data.title = titleInput ? titleInput.value.trim() : (data.title || '');
        for (const it of data.items || []) {
          if (Array.isArray(it.words)) it.words = it.words.map((w) => String(w || '').trim());
        }
        if (saveBtn) saveBtn.disabled = true;
        const prevBase = base;
        let sentBase = null;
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
            const local = { ...data, items: data.items.filter((it) => !isUntouchedBlank(it)) };
            const merged = mergeDraft(base, local, fresh);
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
            const shaped = shapeItems(merged.data.items);
            data = { ...merged.data, items: shaped.items };
            addedQs = shaped.added;
            if (shaped.extras.length) {
              const have = new Set(extras.map(stableJson));
              extras = extras.concat(shaped.extras.filter((x) => !have.has(stableJson(x))));
            }
            if (adopted.includes('Tên đề') && titleInput) titleInput.value = data.title || '';
          }
          // Bản này là bản gửi đi: gốc so sánh và cờ "chưa lưu" tính theo nó, không theo chữ gõ thêm sau đó.
          const payload = cloneJson({ ...data, items: [...data.items, ...extras] });
          const sentAt = editSeq;
          sentBase = cloneJson(payload);
          base = sentBase;
          const res = await TA.sw.api.put('/writing/draft', payload, { query: { id: examId } });
          if (!alive) return;
          addedQs = [];
          const typedMore = editSeq !== sentAt;
          if (typedMore) {
            serverErrors = [];
          } else {
            dirty = false;
            serverErrors = (res && Array.isArray(res.errors)) ? res.errors : [];
          }
          renderStatus();
          if (adopted.some((x) => /^Câu /.test(x))) renderPanel(currentQ);
          else renderTabs();
          const kept = adopted.length ? ` Đã giữ thay đổi mới từ nơi khác: ${adopted.join(', ')}.` : '';
          const more = typedMore && !saveAgain ? ' Phần bạn vừa gõ thêm chưa lưu, bấm "Lưu đề" lần nữa.' : '';
          TA.ui.toast((res && res.ok ? 'Đã lưu. Đề đã sẵn sàng trong thư viện.' : 'Đã lưu bản nháp đề Writing.') + kept + more);
        } catch (err) {
          if (!alive) return;
          if (sentBase && base === sentBase) base = prevBase; // ghi hỏng thì đề trên máy chủ vẫn như cũ
          TA.ui.toast((err && (err.userMessage || err.message)) || 'Không lưu được đề Writing.', { type: 'error' });
        } finally {
          saving = false;
          if (alive && saveBtn) saveBtn.disabled = false;
          if (saveAgain) {
            saveAgain = false;
            if (alive && dirty) saveDraft();
          }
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
          touch();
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
        if (!readOnly && it && btn.dataset.wePickSource) openCrop(it, btn.dataset.wePickSource);
      });

      ctx.on('click', '[data-we-crop-cancel]', () => {
        const dialog = $('[data-we-crop-dialog]');
        if (dialog && dialog.open) dialog.close();
      });

      ctx.on('input', '[data-we-title]', (e, input) => {
        if (readOnly || !data) return;
        data.title = input.value;
        touch();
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
        touch();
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
        touch();
        renderTabs();
        renderStatus();
      });

      ctx.on('click', '[data-we-jump-title]', () => {
        const t = $('[data-we-title]');
        if (t && typeof t.focus === 'function') t.focus();
      });

      ctx.on('click', '[data-we-drop-extra]', async () => {
        if (!extras.length) return;
        const n = extras.length;
        const ok = await TA.ui.confirm({
          title: `Bỏ ${n} câu thừa?`,
          message: 'Đề Writing có đúng 8 câu. Chữ và ảnh của câu thừa sẽ mất khi bạn bấm Lưu đề; rời trang mà không lưu thì đề giữ như cũ.',
          confirmLabel: 'Bỏ câu thừa', cancelLabel: 'Giữ lại', danger: true,
        });
        if (!ok || !alive) return;
        extras = [];
        touch();
        renderStatus();
      });

      ctx.on('click', '[data-we-copy-sample]', async (e, btn) => {
        if (btn) btn.disabled = true;
        try {
          const res = await TA.sw.api.post('/writing/draft/copy', {}, { query: { id: examId } });
          if (!alive) return;
          TA.ui.toast('Đã tạo bản sao. Bạn sửa được đề này.');
          TA.router.navigate(`/sw/writing/${encodeURIComponent(res.exam_id)}/edit`);
        } catch (err) {
          if (!alive) return;
          if (btn) btn.disabled = false;
          TA.ui.toast((err && (err.userMessage || err.message)) || 'Không tạo được bản sao.', { type: 'error' });
        }
      });

      ctx.on('click', '[data-we-restore-sample]', async (e, btn) => {
        const ok = await TA.ui.confirm({
          title: 'Khôi phục đề mẫu gốc?',
          message: 'Mọi chỗ bạn đã sửa trong đề mẫu này sẽ được thay bằng bản gốc, không lấy lại được. Bài bạn đã làm vẫn giữ nguyên.',
          confirmLabel: 'Khôi phục bản gốc', cancelLabel: 'Giữ bản đã sửa', danger: true,
        });
        if (!ok || !alive) return;
        if (btn) btn.disabled = true;
        try {
          await TA.sw.api.post('/writing/draft/restore-sample', {}, { query: { id: examId } });
          if (!alive) return;
          TA.ui.toast('Đã khôi phục đề mẫu gốc.');
          loadSince = null;
          load();
        } catch (err) {
          if (!alive) return;
          if (btn) btn.disabled = false;
          TA.ui.toast((err && (err.userMessage || err.message)) || 'Không khôi phục được đề mẫu.', { type: 'error' });
        }
      });

      ctx.on('click', '[data-we-reload]', () => {
        loadSince = null;
        const box = $('[data-we-status]');
        if (box) box.innerHTML = String(html`<p class="small muted">Đang tải bản nháp đề Writing…</p>`);
        load();
      });

      // ---- Load draft ----
      function onLoaded(draft) {
        if (!alive) return;
        loadSince = null;
        const raw = draft && draft.data && typeof draft.data === 'object' ? draft.data : { title: '', items: [] };
        base = cloneJson(raw);
        const shaped = shapeItems(raw.items);
        data = { ...raw, items: shaped.items };
        extras = shaped.extras;
        addedQs = shaped.added;
        readOnly = Boolean(draft && draft.builtin);
        serverErrors = Array.isArray(draft && draft.errors) ? draft.errors : [];
        dirty = false;
        const sources = (draft && draft.sources) || { files: [], blocks: [] };
        sourceImages = (sources.blocks || []).filter((b) => b && b.image).map((b) => b.image);

        const titleInput = $('[data-we-title]');
        if (titleInput) {
          titleInput.value = data.title || '';
          titleInput.readOnly = readOnly;
        }
        const saveBtn = $('[data-we-save]');
        if (saveBtn) {
          saveBtn.disabled = readOnly;
          saveBtn.hidden = readOnly;
        }

        document.title = `${data.title || 'Đề Writing'} · Xem & sửa đề · Nhịp TOEIC`;
        renderSources(sources);
        const firstGap = data.items.find((it) => missingFields(it).length > 0);
        renderPanel(firstGap ? firstGap.q : data.items[0].q);
        renderStatus();
      }

      function loadFailed(message) {
        loadSince = null;
        const box = $('[data-we-status]');
        if (box) {
          box.innerHTML = String(html`
            <p class="small sw-error-text">${message}</p>
            <p><button type="button" class="btn btn--sm" data-we-reload>${TA.icon('repeat')}Thử lại</button></p>`);
        }
        const panel = $('[data-we-panel]');
        if (panel) panel.innerHTML = String(html`<p class="small muted">Chưa mở được đề này.</p>`);
        const src = $('[data-we-sources]');
        if (src) src.innerHTML = String(html`<p class="small muted">Chưa mở được đề này.</p>`);
      }

      // Bộ máy đang khởi động: hỏi trạng thái mỗi 2 giây và tự tải lại khi sẵn sàng (như các trang Nói & Viết khác).
      function waitEngine() {
        if (loadSince == null) loadSince = Date.now();
        if (Date.now() - loadSince >= WAIT_ENGINE_MS) {
          loadFailed('Bộ máy Nói & Viết khởi động quá lâu. Bấm "Thử lại", hoặc đóng Nhịp rồi mở lại.');
          return;
        }
        const box = $('[data-we-status]');
        if (box) box.innerHTML = String(html`<p class="small muted">Bộ máy Nói &amp; Viết đang khởi động. Trang sẽ tự mở khi sẵn sàng.</p>`);
        loadTimer = setTimeout(async () => {
          if (!alive) return;
          let st = null;
          try { st = await TA.sw.status(); } catch { st = null; }
          if (!alive) return;
          if (st && st.state === 'ready') {
            load();
          } else if (st && (st.state === 'error' || st.state === 'missing')) {
            loadFailed(st.message || 'Bộ máy Nói & Viết chưa chạy được. Hãy mở lại Nhịp.');
          } else {
            waitEngine();
          }
        }, POLL_MS);
      }

      function onLoadError(err) {
        if (!alive) return;
        const starting = err && (err.code === 'starting' || err.code === 'network' || err.status === 503 || err.status === 502);
        if (starting && TA.sw && typeof TA.sw.status === 'function') {
          waitEngine();
          return;
        }
        loadFailed((err && (err.userMessage || err.message)) || 'Không tải được bản nháp đề Writing.');
      }

      function load() {
        TA.sw.api.get('/writing/draft', { query: { id: examId } }).then(onLoaded).catch(onLoadError);
      }
      load();
    },
  });

  TA.swWritingEdit = {
    mergeDraft,
    shapeItems,
    plainServerError,
    missingFields,
    fillWritingPrompt,
    sourceImageUrl,
  };
})(window.TA);
