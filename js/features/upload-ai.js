/**
 * Khối "Nhờ AI soạn bài" của trang Gửi tài liệu (#/tai-len, js/features/upload.js): máy chủ chạy Claude Code của chính người học
 * để đọc tệp trong hộp thư và thêm bài vào buổi (GET|POST /api/ai-soan, POST /api/ai-soan/dung; tools/lib/ai-compose.mjs).
 * - Nội dung tệp được gửi tới Claude: hỏi đồng ý lần đầu (settings.ai.composeConsent), nút luôn ghi rõ điều này.
 * - Lượt soạn chạy ở máy chủ: rời trang rồi quay lại vẫn thấy tiến độ, báo cáo.
 * TA.aiCompose: { call(url, body?) (dùng chung với upload-find.js), card(ctx, { date, inbox }), mount(root, ctx, { date(), refresh() }) }
 */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const V = TA.views;
  const EXT = /\.(docx|pdf|xlsx|pptx|txt|md|jpg|jpeg|png|webp)$/i; // như COMPOSE_EXT của tools/lib/ai-compose.mjs
  const MAX = 10;
  const POLL_MS = 1500;

  let claude = null;          // { installed, loggedIn, problem } | null = chưa đọc
  let job = null;             // lượt gần nhất của máy chủ
  let loading = false;
  let timer = 0;
  let hidden = '';            // id lượt đã xong mà người học bấm "Soạn lượt khác"
  const skipped = new Set();  // tệp người học bỏ chọn
  let live = null;            // { root, ctx, opts } của trang đang mở

  async function call(url, body) {
    const opt = { credentials: 'same-origin', cache: 'no-store', ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' }, body: JSON.stringify(body) } : {}) };
    let r = await fetch(url, opt);
    if (r.status === 401 && TA.remote && typeof TA.remote.reauth === 'function' && await TA.remote.reauth()) r = await fetch(url, opt);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `lỗi ${r.status}`);
    return j;
  }

  /** Tệp của ngày đang chọn (hoặc bỏ tay vào hộp thư, không có ngày) mà trợ lý chưa soạn. */
  function candidates(inbox, date) {
    const files = ((inbox && inbox.files) || []).filter((f) => !f.done && f.kind !== 'dictation' && (!f.date || f.date === date));
    return { ok: files.filter((f) => EXT.test(f.name)), other: files.filter((f) => !EXT.test(f.name)) };
  }
  const picked = (inbox, date) => candidates(inbox, date).ok.filter((f) => !skipped.has(f.name));

  function reportView(ctx) {
    const s = job.sessionId && ctx.state.sessions.find((x) => x.contentId === job.sessionId);
    const v = job.verify;
    const again = html`<button type="button" class="btn btn--ghost btn--sm" data-ai-again>Soạn lượt khác</button>`;
    const open = s ? html`<a class="btn btn--primary btn--sm" href="#/session/${s.id}">Mở buổi học ${TA.icon('arrow-right')}</a>` : '';
    if (job.state === 'failed' || job.state === 'stopped') {
      return html`${V.callout(html`<strong>${job.state === 'failed' ? 'Chưa soạn xong.' : 'Đã dừng.'}</strong> ${job.error || ''} ${job.wrote ? 'Phần đã thêm vào buổi học được giữ lại.' : 'Chưa có gì được thêm vào sổ.'}`, { icon: 'alert', tone: job.state === 'failed' ? 'warn' : 'quiet' })}
        <div class="row-wrap">${open}${again}</div>`;
    }
    return html`
      <p><strong>${job.wrote ? 'AI đã soạn xong.' : 'AI đã đọc nhưng chưa thêm gì.'}</strong></p>
      ${v && v.errors ? V.callout(html`Nhịp đối chiếu với tệp gốc và thấy <strong>${v.errors} chỗ sai</strong> cần kiểm lại trước khi học:<ul style="margin:6px 0 0;padding-left:18px">${(v.items || []).map((x) => html`<li>${x}</li>`)}</ul>`, { icon: 'alert', tone: 'danger' })
        : job.images ? ''
        : v && v.warnings ? V.callout(html`Nhịp đối chiếu với tệp gốc: <strong>${v.warnings} chỗ chưa khớp</strong>, nên xem lại.`, { icon: 'alert', tone: 'warn' })
          : v ? html`<p class="small muted">${TA.icon('check')} Nhịp đã đối chiếu với tệp gốc: không thấy chỗ sai.</p>` : ''}
      ${job.images ? V.callout(html`AI đọc <strong>${job.images} ảnh</strong>. Nhịp không tự đối chiếu được chữ trong ảnh, nên bạn so lại đề và đáp án với ảnh gốc.`, { icon: 'alert', tone: 'warn' }) : ''}
      <div class="prose small">${TA.markdown.render(job.report || '')}</div>
      <div class="row-wrap" style="margin-top:12px">${open}${again}</div>`;
  }

  function body(ctx, { date, inbox }) {
    if (job && job.state === 'running') {
      return html`
        <p role="status"><strong>${job.step}…</strong></p>
        <p class="small muted">Thường mất vài phút. Bạn có thể sang trang khác, đừng tắt Nhịp.</p>
        <button type="button" class="btn btn--sm" data-ai-stop${attr('disabled', job.step === 'Đang dừng')}>${TA.icon('x')}Dừng</button>`;
    }
    if (job && job.id !== hidden) return reportView(ctx);
    if (!claude) return html`<p class="small muted" role="status">Đang kiểm tra Claude Code…</p>`;
    if (claude.problem) {
      return html`${V.callout(html`<strong>${claude.problem}</strong> Nút này dùng Claude Code và gói Claude của bạn. <a href="https://code.claude.com/docs" target="_blank" rel="noopener noreferrer">Xem cách cài Claude Code</a>`, { icon: 'info', tone: 'quiet' })}
        <button type="button" class="btn btn--sm" data-ai-recheck>${TA.icon('repeat')}Kiểm tra lại</button>`;
    }
    const { ok, other } = candidates(inbox, date);
    const n = ok.filter((f) => !skipped.has(f.name)).length;
    return html`
      ${ok.length ? html`<div class="stack-sm">${ok.map((f) => html`
        <label class="check"><input type="checkbox" data-ai-file="${f.name}"${attr('checked', !skipped.has(f.name))}> <span style="overflow-wrap:anywhere">${f.name.split('/').pop()}</span></label>`)}</div>`
        : html`<p class="small muted">Chưa có tệp nào chờ soạn cho ngày này. Gửi tệp ở bước 1 trước.</p>`}
      ${other.length ? html`<p class="xs muted">${other.length} tệp khác (âm thanh, video, ảnh HEIC…) chưa dùng được với nút này.</p>` : ''}
      <button type="button" class="btn btn--primary" style="margin-top:12px" data-ai-start${attr('disabled', !n || n > MAX)}>${TA.icon('spark')}Nhờ AI soạn bài${n ? ` (${n} tệp)` : ''}</button>
      ${n > MAX ? html`<p class="xs muted">Mỗi lượt tối đa ${MAX} tệp. Bỏ chọn bớt rồi soạn tiếp lượt sau.</p>` : ''}
      <p class="xs muted" style="margin-top:8px">Nội dung các tệp đã chọn được gửi tới Claude và tính vào gói Claude của bạn. Ghi chú học, kết quả và tiến độ ôn không được gửi.</p>`;
  }

  const card = (ctx, opts) => html`<div class="stack-sm" data-ai-box>${body(ctx, opts)}</div>`;

  function repaint() {
    const box = live && live.root.querySelector('[data-ai-box]');
    if (box) box.innerHTML = String(body(live.ctx, { date: live.opts.date(), inbox: live.opts.inbox() }));
  }

  async function load(fresh = false) {
    if (loading) return;
    loading = true;
    try {
      const before = job && job.state === 'running';
      const r = await call(`/api/ai-soan${fresh ? '?moi=1' : ''}`);
      claude = r.claude;
      const changed = JSON.stringify(job) !== JSON.stringify(r.job);
      job = r.job;
      if (before && job && job.state !== 'running') {
        if (live) live.opts.refresh(); // tệp vừa soạn thành "Đã soạn"
      }
      if (changed || !before) repaint();
    } catch (err) {
      if (!claude) claude = { problem: `Không hỏi được máy chủ Nhịp: ${err.message}.` };
      repaint();
    } finally { loading = false; poll(); }
  }

  /** Hỏi lại máy chủ khi có lượt đang chạy và trang còn mở. */
  function poll() {
    clearTimeout(timer);
    if (live && job && job.state === 'running') timer = setTimeout(() => load(), POLL_MS);
  }

  async function start(ctx) {
    const date = live.opts.date();
    const files = picked(live.opts.inbox(), date).map((f) => f.name);
    if (!files.length) return;
    if (!(ctx.state.settings.ai && ctx.state.settings.ai.composeConsent === true)) {
      const ok = await TA.ui.confirm({
        title: 'Gửi nội dung tệp tới Claude?',
        message: 'Để soạn bài, Nhịp gửi nội dung các tệp bạn chọn và ghi chú kèm theo tới Claude (Anthropic), bằng tài khoản Claude trên máy này. Ghi chú học, kết quả và tiến độ ôn không được gửi. Nhịp chỉ hỏi một lần; mỗi lượt vẫn chỉ gửi tệp bạn chọn.',
        confirmLabel: 'Đồng ý và soạn bài',
      });
      if (!ok) return;
      TA.store.update((s) => { s.settings.ai = { ...(s.settings.ai || {}), composeConsent: true }; }, { quiet: true });
    }
    try {
      const r = await call('/api/ai-soan', { date, files, consent: true });
      job = r.job;
    } catch (err) {
      TA.ui.toast(`Chưa nhờ được AI: ${err.message}`, { type: 'error', timeout: 7000 });
      return load(true);
    }
    poll();
    return repaint();
  }

  function mount(root, ctx, opts) {
    live = { root, ctx, opts };
    ctx.cleanup(() => { if (live && live.root === root) { live = null; clearTimeout(timer); } });
    ctx.on('click', '[data-ai-start]', async (e, b) => { b.disabled = true; try { await start(ctx); } finally { if (b.isConnected) b.disabled = false; } });
    ctx.on('click', '[data-ai-stop]', async (e, b) => {
      b.disabled = true;
      try { await call('/api/ai-soan/dung', {}); } catch (err) { TA.ui.toast(err.message, { type: 'error' }); }
      load();
    });
    ctx.on('click', '[data-ai-again]', () => { hidden = job ? job.id : ''; repaint(); });
    ctx.on('click', '[data-ai-recheck]', () => { claude = null; repaint(); load(true); });
    ctx.on('change', '[data-ai-file]', (e, el) => { if (el.checked) skipped.delete(el.dataset.aiFile); else skipped.add(el.dataset.aiFile); repaint(); });
    load();
  }

  TA.aiCompose = { card, mount, repaint, call };
})(window.TA);
