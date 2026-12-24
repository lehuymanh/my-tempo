/**
 * Trang "Gửi tài liệu" (#/tai-len): người học (hoặc giáo viên ngồi cạnh) gửi tài liệu lớp vào hộp thư
 * content/_inbox/<ngày buổi>/ kèm ghi chú, rồi nhờ trợ lý AI (Claude Code, Claude Desktop, Codex, Cursor) soạn bài.
 * Chỉ ghi được khi mở bằng Nhip.cmd (máy chủ cục bộ); mở bằng index.html thì hướng dẫn chép tay. Gửi bằng TA.upload
 * (js/core/upload.js): từng tệp một, có thanh tiến độ và nút Huỷ; tệp lớn chia khúc 16 MB, tiếp tục được khi mạng chập
 * chờn và cả sau khi tải lại trang (chọn lại đúng tệp: gửi nốt phần máy chủ chưa nhận); tối đa 4 GB cho âm thanh, video,
 * 200 MB cho tệp khác. Tệp đang gửi dở không hiện trong hộp thư.
 * Trợ lý đọc hộp thư qua `node tools/content.mjs status` hoặc công cụ MCP nhip_status; ghi chú là dữ liệu, không phải lệnh.
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;
  const V = TA.views;
  const server = () => TA.storage.mode === 'server';
  const STATUS = { cho: 'Chờ gửi', dang: 'Đang gửi', xong: 'Đã gửi', loi: 'Không gửi được', huy: 'Đã huỷ' };

  const PROMPT = (date) => `Xử lý tài liệu mới trong content/_inbox/${date ? `${date}/` : ''} của Nhịp theo quy trình thêm bài học (docs/agent/them-bai-hoc.md): tạo hoặc cập nhật buổi học${date ? ` ngày ${date}` : ''}, chép nguyên văn bài tập, không tự điền đáp án.`;

  let inbox = null; // { today, files[] } từ GET /api/inbox
  let loading = false;
  let chosen = ''; // ngày người học đã chọn: giữ qua các lần vẽ lại (sau khi gửi, làm mới hộp thư)
  let noteDraft = ''; // ô "Ghi chú cho trợ lý" đang gõ: giữ qua các lần vẽ lại như chosen; gửi xong thì xoá
  // Hàng gửi (giữ qua các lần vẽ lại): { id, file, name, size, loaded, status: cho|dang|xong|loi|huy, error, date, note, ctrl }
  let jobs = [];
  let running = false;
  let live = null; // { root, ctx } của lần vẽ đang hiện; null khi đã rời trang (việc gửi vẫn chạy tiếp)

  // Đang gửi mà đóng tab hay tải lại trang: trình duyệt hỏi lại trước
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('beforeunload', (e) => { if (running) { e.preventDefault(); e.returnValue = ''; } });
  }

  const pctOf = (j) => (j.size ? Math.min(100, (j.loaded / j.size) * 100) : 100);
  const jobText = (j) => (j.status === 'dang'
    ? `${Math.floor(pctOf(j))}% · ${U.fmtBytes(j.loaded)} / ${U.fmtBytes(j.size)}`
    : `${STATUS[j.status]} · ${U.fmtBytes(j.size)}`);

  function jobRow(j) {
    const tone = j.status === 'loi' ? 'danger' : j.status === 'huy' ? 'warn' : '';
    // Tên một dòng (cắt bằng …), trạng thái dưới tên: màn 375 px vẫn đọc được tên tệp
    return html`
      <div class="resource" data-job="${j.id}" style="flex-wrap:wrap">${TA.icon(j.status === 'xong' ? 'check' : j.status === 'loi' ? 'alert' : 'upload')}
        <span class="resource__name">${j.name}<span class="xs muted" style="display:block" data-job-text>${jobText(j)}</span>${j.error ? html`<span class="xs muted" style="display:block;white-space:normal">${j.error}</span>` : ''}</span>
        ${j.status === 'cho' || j.status === 'dang' ? html`<button type="button" class="btn btn--ghost btn--sm" data-cancel-job="${j.id}" aria-label="Huỷ gửi ${j.name}">${TA.icon('x')}Huỷ</button>` : ''}
        <div style="flex-basis:100%">${V.meter(j.loaded, j.size || 1, { thin: true, tone, label: `Tiến độ gửi ${j.name}` })}</div>
      </div>`;
  }
  const jobList = () => (jobs.length ? html`<div class="resource-list">${jobs.map(jobRow)}</div>` : '');

  /** Vẽ lại danh sách gửi (đổi trạng thái); tiến độ thì chỉ sửa thanh và chữ (paint), không vẽ lại cả trang. */
  function repaintJobs() {
    const box = live && live.root.querySelector('[data-jobs]');
    if (box) box.innerHTML = String(jobList());
  }
  function paint(j) {
    const row = live && live.root.querySelector(`[data-job="${j.id}"]`);
    if (!row) return;
    const bar = row.querySelector('.meter');
    if (bar) {
      bar.setAttribute('aria-valuenow', String(j.loaded));
      if (bar.firstElementChild) {
        const ratio = j.size ? Math.min(1, Math.max(0, j.loaded / j.size)) : 1;
        bar.firstElementChild.style.setProperty('--pct', ratio.toFixed(4));
      }
    }
    const t = row.querySelector('[data-job-text]');
    if (t) t.textContent = jobText(j);
  }

  /** Gửi lần lượt các tệp đang chờ; xong cả loạt thì báo, làm mới hộp thư. */
  async function pump() {
    if (running) return;
    running = true;
    let sent = 0;
    let sentNote = null; // ghi chú của tệp gửi xong gần nhất: ô ghi chú còn đúng chữ đó thì xoá khi xong loạt
    for (let j = jobs.find((x) => x.status === 'cho'); j; j = jobs.find((x) => x.status === 'cho')) {
      j.status = 'dang';
      j.ctrl = new AbortController();
      repaintJobs();
      try {
        await TA.upload.send(j.file, {
          target: 'inbox', date: j.date, note: j.note, signal: j.ctrl.signal, onProgress: (n) => { j.loaded = n; paint(j); },
          onResume: (n, total) => TA.ui.toast(`Tiếp tục gửi "${j.name}" từ ${Math.floor((n / total) * 100)}%: phần đã gửi lần trước được giữ lại`, { type: 'info', timeout: 6000 }),
        });
        j.status = 'xong';
        j.loaded = j.size;
        sent++;
        sentNote = j.note;
      } catch (err) {
        if (err && err.name === 'AbortError') j.status = 'huy';
        else {
          j.status = 'loi';
          j.error = err.message;
          TA.ui.toast(`Không gửi được "${j.name}": ${err.message}`, { type: 'error', timeout: 7000 });
        }
      }
      j.file = null;
      j.ctrl = null;
      repaintJobs();
    }
    running = false;
    jobs = jobs.filter((j) => j.status !== 'xong'); // tệp đã gửi hiện ngay trong Hộp thư; lỗi, huỷ giữ lại để xem
    if (sent) {
      TA.ui.toast(`Đã gửi ${sent} tệp vào hộp thư. Giờ bấm "Nhờ AI soạn bài" (bước 2).`, { timeout: 6000 });
      inbox = null;
      if (noteDraft.trim() === sentNote) noteDraft = ''; // ghi chú mới gõ trong lúc gửi thì giữ
      if (live) live.ctx.rerender(); // vẽ lại: ô ghi chú trống, đọc lại hộp thư
    } else repaintJobs();
  }

  async function loadInbox(rerender) {
    if (!server() || loading) return;
    loading = true;
    try {
      let r = await fetch('/api/inbox', { credentials: 'same-origin' });
      if (r.status === 401 && TA.remote && typeof TA.remote.reauth === 'function' && await TA.remote.reauth()) {
        r = await fetch('/api/inbox', { credentials: 'same-origin' });
      }
      inbox = r.ok ? await r.json() : { error: true, files: [] };
    } catch { inbox = { error: true, files: [] }; }
    loading = false;
    rerender();
  }

  function defaultDate(state, today) {
    const past = TA.sessions.sorted(state).filter((s) => s.date <= today);
    return past.length ? past[past.length - 1].date : today;
  }

  function nearSessions(state, today) {
    const all = TA.sessions.sorted(state);
    const i = all.findIndex((s) => s.date > today);
    const cut = i < 0 ? all.length : i;
    return all.slice(Math.max(0, cut - 4), cut + 2);
  }

  function inboxList() {
    if (!inbox) return html`<p class="small muted">Đang đọc hộp thư…</p>`;
    if (inbox.error) return html`<p class="small muted">Không đọc được hộp thư. Nhịp còn mở không? Bấm biểu tượng Nhịp TOEIC để mở lại.</p>`;
    if (!inbox.files.length) return html`<p class="small muted">Hộp thư trống.</p>`;
    return html`<div class="resource-list">${inbox.files.map((f) => html`
      <div class="resource">${TA.icon(f.done ? 'check' : 'inbox')}
        <span class="resource__name">${f.name}${f.note ? html`<span class="xs muted" style="display:block">${f.note}</span>` : ''}</span>
        <span class="xs muted nowrap">${U.fmtBytes(f.size)}</span>
        <span class="chip ${f.done ? 'chip--accent' : 'chip--warn'}">${f.done ? 'Đã soạn' : 'Chờ trợ lý'}</span>
      </div>`)}</div>`;
  }

  /** Chưa có tài liệu (#/tai-len?tim=1): hiện "Nhờ AI tìm đề" thay cho phần gửi tệp. */
  const finding = (ctx) => !!(ctx.query && ctx.query.tim === '1');

  /** Cách làm bằng tay: chép lời nhắn cho trợ lý AI bất kỳ. */
  const manual = (date) => html`
    <p class="small" style="margin-top:8px">Mở trợ lý AI trong thư mục Nhịp rồi gửi lời nhắn này:</p>
    <pre class="prompt-box" data-prompt>${PROMPT(date)}</pre>
    <div class="row-wrap"><button type="button" class="btn btn--sm" data-copy>${TA.icon('copy')}Sao chép lời nhắn</button></div>
    <ul class="small muted" style="margin:10px 0 0;padding-left:18px">
      <li><strong>Claude Code:</strong> gõ <code>/them-bai-hoc</code> là đủ.</li>
      <li><strong>Claude Desktop, Codex, Cursor, VS Code:</strong> dùng máy chủ MCP <code>nhip</code> (cài một lần, xem Hướng dẫn → Nhờ AI).</li>
      <li>Xong việc, trợ lý đóng gói bài; ${server() ? 'Nhịp tự báo có nội dung mới.' : 'bạn tải lại trang (F5).'}</li>
    </ul>`;

  TA.registry.page({
    id: 'upload', path: '/tai-len', title: 'Gửi tài liệu',
    nav: { section: 'khac', label: 'Gửi tài liệu', icon: 'upload', order: 75, keywords: 'tai len inbox tro ly ai' },
    render(ctx) {
      const state = ctx.state;
      const today = U.todayISO();
      const date = chosen || defaultDate(state, today);
      const near = nearSessions(state, today);
      return html`
        <header class="page-head">
          <div class="page-head__text">
            <h1 class="page-title">Gửi tài liệu</h1>
            <p class="page-lede">Gửi đề, bài về nhà, đáp án, ảnh bảng của buổi học. Trợ lý AI đọc tài liệu, soạn bài học, từ vựng và bài tập vào đúng buổi; đáp án chỉ lấy từ tài liệu của giáo viên.</p>
          </div>
        </header>
        <div class="row-wrap" style="margin-bottom:var(--sp-4)">
          <strong id="up-have">Bạn đã có tài liệu chưa?</strong>
          <div class="segmented" role="group" aria-labelledby="up-have">
            <button type="button" data-have="1" aria-pressed="${!finding(ctx)}">Có, tôi có tệp</button>
            <button type="button" data-have="0" aria-pressed="${finding(ctx)}">Chưa, tìm giúp tôi</button>
          </div>
        </div>
        ${finding(ctx) ? TA.aiFind.card() : html`<div class="grid-12">
          <section class="span-7 card">
            <div class="card__head"><h2 class="card__title">${TA.icon('upload')}1. Chọn tệp</h2></div>
            ${server() ? html`
            <form class="stack" data-upload-form>
              <div class="field">
                <label class="field__label" for="up-date">Buổi học ngày</label>
                <input class="input" type="date" id="up-date" name="date" value="${date}" required>
                ${near.length ? html`<div class="row-wrap" style="margin-top:6px">${near.map((s) => html`
                  <button type="button" class="chip chip--outline" data-pick-date="${s.date}">${U.fmtDate(s.date, 'short')} · ${TA.sessions.label(state, s)}</button>`)}</div>` : ''}
              </div>
              <div class="field">
                <label class="field__label" for="up-note">Ghi chú cho trợ lý (tuỳ chọn)</label>
                <textarea class="input" id="up-note" name="note" rows="2" maxlength="500" placeholder="Ví dụ: bài về nhà Part 5, cô gửi đáp án sau; ảnh bảng trang 2 hơi mờ">${noteDraft}</textarea>
              </div>
              <label class="dropzone" data-drop>
                ${TA.icon('upload')}
                <span><b>Kéo thả tệp vào đây</b> hoặc bấm để chọn · Word, PDF, Excel, PowerPoint, ảnh, audio, video, phụ đề</span>
                <input type="file" multiple class="sr-only" data-file-input>
              </label>
              <p class="xs muted">Tệp được chép vào <code>content/_inbox/&lt;ngày&gt;/</code> trên máy này, không gửi lên mạng ở bước này. Tối đa 4 GB mỗi tệp âm thanh, video; 200 MB với tệp khác.</p>
              <div data-jobs>${jobList()}</div>
            </form>` : html`
            ${V.callout(html`Mở Nhịp bằng biểu tượng <strong>Nhịp TOEIC</strong> để gửi tệp ngay tại đây. Đang mở bằng <code>index.html</code> thì chép tệp vào thư mục <code>content/_inbox/</code> trong thư mục Nhịp (bằng File Explorer), đặt tên có ngày buổi học, ví dụ <code>2026-10-02 BTVN.docx</code>.`, { icon: 'info' })}`}
          </section>
          <section class="span-5 card">
            <div class="card__head"><h2 class="card__title">${TA.icon('spark')}2. Nhờ AI soạn bài</h2></div>
            ${server() ? html`${TA.aiCompose.card(ctx, { date, inbox })}
            <details style="margin-top:16px"><summary class="small">Dùng trợ lý AI khác, hoặc gửi âm thanh, video</summary>${manual(date)}</details>` : manual(date)}
          </section>
          ${server() ? html`<section class="span-12 card">
            <div class="card__head"><h2 class="card__title">${TA.icon('inbox')}Hộp thư</h2>
              <button type="button" class="btn btn--ghost btn--sm" data-refresh>${TA.icon('repeat')}Làm mới</button></div>
            ${inboxList()}
            <p class="xs muted" style="margin-top:8px">"Đã soạn": trợ lý đã chép tệp này vào tài liệu của một buổi. Tệp trong hộp thư không bị xoá tự động.</p>
          </section>` : ''}
        </div>`}`;
    },
    mount(root, ctx) {
      live = { root, ctx };
      ctx.cleanup(() => { if (live && live.root === root) live = null; });
      ctx.on('click', '[data-have]', (e, b) => ctx.setQuery({ tim: b.dataset.have === '0' ? '1' : null }));
      if (finding(ctx)) { TA.aiFind.mount(root, ctx); return; }
      if (server() && !inbox) loadInbox(ctx.rerender);
      const form = root.querySelector('[data-upload-form]');
      const promptEl = root.querySelector('[data-prompt]');
      const syncPrompt = () => { if (form) { chosen = form.date.value; promptEl.textContent = PROMPT(chosen); TA.aiCompose.repaint(); } };
      ctx.on('click', '[data-pick-date]', (e, b) => { form.date.value = b.dataset.pickDate; syncPrompt(); });
      ctx.on('click', '[data-refresh]', () => { inbox = null; ctx.rerender(); });
      ctx.on('click', '[data-copy]', async () => {
        try { await navigator.clipboard.writeText(promptEl.textContent); TA.ui.toast('Đã sao chép lời nhắn'); }
        catch { TA.ui.toast('Không sao chép được: hãy bôi đen lời nhắn và nhấn Ctrl C', { type: 'error' }); }
      });
      if (!form) return;
      TA.aiCompose.mount(root, ctx, { date: () => form.date.value, inbox: () => inbox, refresh: () => { inbox = null; ctx.rerender(); } });
      form.date.addEventListener('change', syncPrompt);
      form.note.addEventListener('input', () => { noteDraft = form.note.value; });
      const drop = root.querySelector('[data-drop]');
      const input = root.querySelector('[data-file-input]');
      // Chọn thêm tệp khi đang gửi thì xếp hàng sau; ngày và ghi chú lấy theo lúc chọn tệp
      const send = (files) => {
        if (!files.length) return;
        const date = form.date.value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { TA.ui.toast('Chọn ngày buổi học trước', { type: 'error' }); form.date.focus(); return; }
        const note = form.note.value.trim();
        jobs = jobs.filter((j) => j.status === 'cho' || j.status === 'dang'); // bỏ dòng lỗi, huỷ của lần gửi trước
        for (const f of files) {
          if (!f || !(f.size > 0)) {
            TA.ui.toast(`Bỏ qua "${(f && f.name) || 'tệp trống'}": tệp trống (0 byte) hoặc thư mục.`, { type: 'error' });
            continue;
          }
          const limit = TA.upload.limitFor(f.name, f.type);
          if (f.size > limit) { TA.ui.toast(`"${f.name}" lớn hơn ${TA.upload.sizeText(limit)}`, { type: 'error' }); continue; }
          jobs.push({ id: U.uid('job'), file: f, name: f.name, size: f.size, loaded: 0, status: 'cho', error: '', date, note, ctrl: null });
        }
        repaintJobs();
        pump();
      };
      ctx.on('click', '[data-cancel-job]', (e, b) => {
        const j = jobs.find((x) => x.id === b.dataset.cancelJob);
        if (!j) return;
        if (j.status === 'cho') { j.status = 'huy'; j.file = null; repaintJobs(); }
        else if (j.ctrl) j.ctrl.abort();
      });
      input.addEventListener('change', () => { send([...input.files]); input.value = ''; });
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
      drop.addEventListener('drop', (e) => {
        e.preventDefault();
        drop.classList.remove('is-over');
        const dt = e.dataTransfer;
        const items = dt && dt.items ? [...dt.items] : [];
        const list = [];
        let skippedDirs = 0;
        if (items.length && items.some((it) => typeof it.webkitGetAsEntry === 'function')) {
          for (const it of items) {
            if (it.kind !== 'file') continue;
            const entry = typeof it.webkitGetAsEntry === 'function' ? it.webkitGetAsEntry() : null;
            if (entry && entry.isDirectory) { skippedDirs += 1; continue; }
            const f = it.getAsFile && it.getAsFile();
            if (f) list.push(f);
          }
        } else if (dt && dt.files) {
          list.push(...dt.files);
        }
        if (skippedDirs) TA.ui.toast('Không hỗ trợ kéo thả thư mục. Hãy mở thư mục rồi chọn các tệp bên trong.', { type: 'error' });
        if (list.length) send(list);
      });
    },
  });

  TA.registry.command({
    id: 'upload', label: 'Gửi tài liệu', page: 'upload', icon: 'upload', group: 'Đi tới', keywords: 'tai len gui tai lieu inbox tro ly ai',
    run() { location.hash = '#/tai-len'; },
  });
})(window.TA);
