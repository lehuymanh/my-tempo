/**
 * "Nhờ máy chép lời thoại" ở màn Xem lại của phòng thi (C3-12). Giao diện của TA.examScript (js/domain/exam-script.js); chỗ cắm ở
 * js/features/exam.js: `TA.examTranscribe.slot(...)` trong thẻ câu và `TA.examTranscribe.bind(...)` khi mở màn Xem lại.
 *
 *  - Chỉ ở Xem lại (sau khi làm), trên câu nghe CÓ đoạn nghe cắt được (đúng chỗ có nút "Nghe lại") và CHƯA có lời thoại của đề.
 *    Thi thật và lúc đang làm bài không đổi gì.
 *  - Bấm nút → POST /api/mock/transcribe {sessionId, exerciseId, questionId}: máy chủ tự tra tệp nghe và khoảng giây từ nội dung của
 *    đề, chép theo từng cụm câu (không cả băng), một việc một lúc. Ở đây cũng xếp hàng từng việc một: việc sau ghi "đang chờ".
 *  - Kết quả là BẢN NHÁP ở lớp phủ ex.scriptDrafts (không đụng nội dung lớp, không thành lời thoại của tài liệu): nhãn "Máy chép, có thể
 *    sai tên riêng và số" cho tới khi người học bấm "Đã nghe lại, đúng rồi" (nhãn "Bạn đã kiểm"). Sửa chữ, xoá được.
 *  - Rời trang thì việc đang chạy bị huỷ (bộ máy dừng). Vẽ lại cùng trang (đổi bộ lọc) thì việc chạy tiếp.
 *  - Chưa cài Nói & Viết, mở bằng file://, bộ máy đang khởi động, chưa có mô hình: nút không gây lỗi, báo ngắn gọn việc cần làm.
 *    Không bao giờ tự tải mô hình.
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const X = TA.exam;
  const S = TA.examScript;

  const jobs = new Map(); // mã câu đầu cụm → { phase: 'queued' | 'running' | 'error', no, qid, since, message? }
  const queue = []; // các khoá đang chờ tới lượt
  const editing = new Set(); // các khoá đang mở ô sửa chữ
  let running = null; // { key, ac }
  let binding = null; // { root, get, exId } của màn Xem lại đang mở
  let timer = 0;

  const keyOf = (ex, qid) => S.groupQids(ex, qid)[0] || qid;
  const nosOf = (ex, key) => {
    const ids = new Set(S.groupQids(ex, key));
    const nos = X.items(ex, null).filter((x) => ids.has(x.id)).map((x) => x.no);
    return nos.length > 1 ? `${nos[0]}–${nos[nos.length - 1]}` : String(nos[0] ?? '');
  };

  /** Số câu đầu cụm khi it không phải câu đầu của cụm (các câu sau gập lại, ghi "giống câu N"), không thì null. */
  function prevNoOf(ex, it) {
    const first = keyOf(ex, it.q.id);
    if (first === it.q.id) return null;
    const head = X.items(ex, null).find((x) => x.id === first);
    return head ? head.no : null;
  }

  // ---------- Vẽ ----------
  function offerView(ex, it, job) {
    return html`<div class="exam-draft__offer">
      <button type="button" class="btn btn--sm btn--ghost" data-draft-ask="${it.q.id}">${TA.icon('mic')}${job ? 'Thử lại' : 'Nhờ máy chép lời thoại'}</button>
      ${job ? html`<p class="small exam-draft__err" role="alert">${job.message}</p>` : html`<span class="xs muted">Máy nghe đoạn này rồi chép thành chữ. Có thể mất vài chục giây.</span>`}
    </div>`;
  }
  function busyView(ex, it, job) {
    const where = nosOf(ex, keyOf(ex, it.q.id));
    return html`<div class="exam-draft__busy">
      <span class="small" role="status">${job.phase === 'queued' ? `Đang chờ máy chép xong đoạn trước (câu ${where})…` : `Máy đang nghe và chép lời thoại câu ${where}…`}</span>
      <span class="xs muted" aria-hidden="true" data-draft-elapsed></span>
      <button type="button" class="btn btn--sm btn--ghost" data-draft-stop="${it.q.id}">Dừng</button>
    </div>`;
  }
  function labelView(d) {
    return d.checked
      ? html`<span class="chip chip--accent" data-draft-label="kiem">Bạn đã kiểm</span>`
      : html`<span class="chip chip--warn" data-draft-label="may">Máy chép, có thể sai tên riêng và số</span>`;
  }
  function draftView(ex, it, d, prevNo) {
    const key = keyOf(ex, it.q.id);
    const lines = d.text.split('\n').filter((l) => l.trim());
    return html`<details class="exam-answer__more exam-script exam-script--draft"${prevNo == null ? TA.h.raw(' open') : ''}>
      <summary>${TA.icon('headphones', { size: 15 })}Lời thoại bài nghe${prevNo != null ? ` (giống câu ${prevNo})` : ''}</summary>
      <p class="exam-draft__label">${labelView(d)}</p>
      ${editing.has(key) ? editForm(it, d) : html`<div class="prose small" lang="en" data-sel-ctx>${lines.map((l) => html`<p>${l}</p>`)}</div>
      <div class="row-wrap exam-draft__acts">
        ${d.checked ? '' : html`<button type="button" class="btn btn--sm btn--primary" data-draft-check="${it.q.id}">Đã nghe lại, đúng rồi</button>`}
        <button type="button" class="btn btn--sm btn--ghost" data-draft-edit="${it.q.id}">Sửa chữ</button>
        <button type="button" class="btn btn--sm btn--ghost" data-draft-del="${it.q.id}">Xoá</button>
      </div>`}
    </details>`;
  }
  function editForm(it, d) {
    return html`<form class="exam-explain-form" data-draft-form="${it.q.id}" novalidate>
      <label class="field"><span class="field__label">Lời thoại câu ${it.no}</span>
        <textarea class="input" name="text" rows="8" lang="en" spellcheck="false" maxlength="${S.MAX}" data-draft-text>${d.text}</textarea>
        <span class="field__hint">Chỉ lưu trên máy bạn, không đổi nội dung lớp. Cả cụm câu dùng chung một lời thoại.</span></label>
      <div class="row-wrap"><button type="submit" class="btn btn--sm btn--primary">Lưu</button>
        <button type="button" class="btn btn--sm btn--ghost" data-draft-cancel>Huỷ</button></div>
    </form>`;
  }
  function inner(ex, it, prevNo) {
    const job = jobs.get(keyOf(ex, it.q.id));
    if (job && job.phase !== 'error') return busyView(ex, it, job);
    const d = S.draftOf(ex, it.q);
    if (d) return draftView(ex, it, d, prevNo);
    return offerView(ex, it, job);
  }

  /**
   * Chỗ của một thẻ câu ở Xem lại: nút mời chép, tiến trình, hoặc lời thoại máy chép. Rỗng khi câu không hợp (câu đọc, đã có lời thoại
   * của đề, không cắt được đoạn nghe). Các câu sau của một cụm chỉ gập lại, ghi "giống câu N".
   */
  function slot(ex, it, { plan = null } = {}) {
    if (!ex || !it || !it.q) return '';
    if (!S.draftOf(ex, it.q) && !S.canOffer(ex, it, plan)) return '';
    return html`<div class="exam-draft" data-script-draft="${it.q.id}">${inner(ex, it, prevNoOf(ex, it))}</div>`;
  }

  // ---------- Vẽ lại đúng chỗ ----------
  function paint(qid, { focus = '' } = {}) {
    if (!binding) return;
    const ex = binding.get();
    if (!ex) return;
    const its = X.items(ex, null);
    const key = keyOf(ex, qid);
    const ids = new Set([qid, key, ...S.groupQids(ex, qid)]);
    for (const el of binding.root.querySelectorAll('[data-script-draft]')) {
      if (!ids.has(el.dataset.scriptDraft)) continue;
      const it = its.find((x) => x.id === el.dataset.scriptDraft);
      if (!it) continue;
      el.innerHTML = String(inner(ex, it, prevNoOf(ex, it)));
      if (focus && el.dataset.scriptDraft === qid) {
        const t = el.querySelector(focus);
        if (t) { t.focus(); if (t.setSelectionRange && t.value) t.setSelectionRange(t.value.length, t.value.length); }
      }
    }
    tick();
  }
  function tick() {
    const live = [...jobs.values()].filter((j) => j.phase === 'running');
    if (!live.length) { clearInterval(timer); timer = 0; return; }
    const write = () => {
      if (!binding) return;
      const sec = Math.max(0, Math.round((Date.now() - live[0].since) / 1000));
      const text = sec < 60 ? `${sec} giây` : `${Math.floor(sec / 60)} phút ${sec % 60} giây`;
      for (const el of binding.root.querySelectorAll('[data-draft-elapsed]')) el.textContent = text;
    };
    write();
    if (!timer) timer = setInterval(write, 1000);
  }

  // ---------- Chạy việc ----------
  async function post(body, signal) {
    let r;
    try {
      r = await fetch('/api/mock/transcribe', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' }, body: JSON.stringify(body), signal });
    } catch (e) { return e && e.name === 'AbortError' ? { aborted: true } : { ok: false, code: 'offline' }; }
    let j = null;
    try { j = await r.json(); } catch { /* không phải JSON */ }
    if (r.status === 401) return { ok: false, code: 'reload', error: 'Nhịp vừa khởi động lại: hãy tải lại trang (F5) rồi bấm lại.' };
    return { ...(j || {}), ok: r.ok && !!(j && j.ok), status: r.status };
  }

  function fail(key, qid, code, error) {
    const job = jobs.get(key);
    if (!job) return;
    jobs.set(key, { ...job, phase: 'error', message: S.failText(code, error) });
    paint(qid);
  }

  async function pump() {
    if (running || !queue.length || !binding) return;
    const key = queue.shift();
    const job = jobs.get(key);
    if (!job) return pump();
    const ex = binding.get();
    const ref = ex && X.contentRef(ex);
    if (!ref) { fail(key, job.qid, 'outside'); return pump(); }
    const ac = new AbortController();
    running = { key, ac };
    jobs.set(key, { ...job, phase: 'running', since: Date.now() });
    paint(job.qid);
    const r = await post({ sessionId: ref.sessionId, exerciseId: ref.exerciseId, questionId: job.qid }, ac.signal);
    running = null;
    if (r.aborted || !jobs.has(key) || !binding) return pump();
    if (r.ok) {
      const exId = binding.exId;
      let wrote = [];
      TA.store.update((st) => { wrote = S.setDraft(TA.exercises.get(st, exId), job.qid, r.text); }, { quiet: true });
      if (wrote.length) {
        jobs.delete(key);
        paint(job.qid, { focus: '[data-draft-check]' });
        const msg = `Máy đã chép xong lời thoại câu ${job.no}. Hãy nghe lại để kiểm.`;
        TA.ui.announce(msg);
        TA.ui.toast(msg, { type: 'success' });
      } else fail(key, job.qid, 'has_transcript');
    } else fail(key, job.qid, r.code, r.error);
    return pump();
  }

  function ask(qid) {
    if (!binding) return;
    const ex = binding.get();
    const it = ex && X.items(ex, null).find((x) => x.id === qid);
    if (!it) return;
    const key = keyOf(ex, qid);
    const cur = jobs.get(key);
    if (cur && cur.phase !== 'error') return;
    if (!(TA.remote && TA.remote.enabled)) { jobs.set(key, { phase: 'error', qid, no: it.no, message: S.failText('file') }); paint(qid); return; }
    jobs.set(key, { phase: 'queued', qid, no: it.no, since: Date.now() });
    queue.push(key);
    paint(qid);
    pump();
  }

  function stop(qid) {
    if (!binding) return;
    const key = keyOf(binding.get(), qid);
    const at = queue.indexOf(key);
    if (at >= 0) queue.splice(at, 1);
    if (running && running.key === key) running.ac.abort();
    jobs.delete(key);
    paint(qid, { focus: '[data-draft-ask]' });
    TA.ui.announce('Đã dừng chép lời thoại.');
  }

  function abortAll() {
    queue.length = 0;
    if (running) running.ac.abort();
    jobs.clear();
    editing.clear();
    clearInterval(timer);
    timer = 0;
  }

  // ---------- Gắn vào màn Xem lại ----------
  /** Ô sửa chữ đang mở và khác bản đã lưu (để hỏi trước khi rời trang). */
  function dirty(root) {
    const ex = binding && binding.get();
    return !!ex && [...root.querySelectorAll('[data-draft-form]')].some((f) => {
      const t = f.querySelector('[data-draft-text]');
      const q = (ex.questions || []).find((x) => x.id === f.dataset.draftForm);
      const d = q && S.draftOf(ex, q);
      return t && d && t.value.trim() !== d.text.trim();
    });
  }
  const guardMessage = { title: 'Chưa lưu lời thoại', message: 'Bạn đang sửa lời thoại máy chép nhưng chưa lưu. Rời trang mà không lưu?', confirmLabel: 'Rời trang' };

  function bind(ctx, { root, get, exId }) {
    const me = { root, get, exId };
    binding = me;
    const qidOf = (el) => (el.closest('[data-script-draft]') || { dataset: {} }).dataset.scriptDraft;
    const save = (fn, toast) => {
      TA.store.update((st) => { fn(TA.exercises.get(st, exId)); }, { quiet: true });
      if (toast) TA.ui.toast(toast, { type: 'success' });
    };
    ctx.on('click', '[data-draft-ask]', (e, b) => ask(qidOf(b)));
    ctx.on('click', '[data-draft-stop]', (e, b) => stop(qidOf(b)));
    ctx.on('click', '[data-draft-check]', (e, b) => {
      const qid = qidOf(b);
      save((ex) => S.setChecked(ex, qid, true), 'Đã ghi: bạn đã nghe lại và kiểm lời thoại này');
      paint(qid, { focus: '[data-draft-edit]' });
    });
    ctx.on('click', '[data-draft-edit]', (e, b) => {
      const qid = qidOf(b);
      editing.add(keyOf(get(), qid));
      paint(qid, { focus: '[data-draft-text]' });
    });
    const closeForm = (el, focus) => {
      const qid = qidOf(el);
      editing.delete(keyOf(get(), qid));
      paint(qid, { focus });
    };
    ctx.on('click', '[data-draft-cancel]', (e, b) => closeForm(b, '[data-draft-edit]'));
    ctx.on('submit', '[data-draft-form]', (e, f) => {
      e.preventDefault();
      const qid = qidOf(f);
      const text = f.querySelector('[data-draft-text]').value;
      save((ex) => S.editDraft(ex, qid, text), text.trim() ? 'Đã lưu lời thoại của bạn' : 'Đã xoá lời thoại máy chép');
      closeForm(f, '[data-draft-edit]');
    });
    ctx.on('keydown', '[data-draft-text]', (e, t) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeForm(t, '[data-draft-edit]'); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); t.form.requestSubmit(); }
    });
    ctx.on('click', '[data-draft-del]', async (e, b) => {
      const qid = qidOf(b);
      const ok = await TA.ui.confirm({ title: 'Xoá lời thoại máy chép?', message: 'Chữ này, kể cả phần bạn đã sửa, sẽ bị xoá khỏi máy bạn. Bạn có thể nhờ máy chép lại.', confirmLabel: 'Xoá', danger: true });
      if (!ok) return;
      editing.delete(keyOf(get(), qid));
      save((ex) => S.removeDraft(ex, qid), 'Đã xoá lời thoại máy chép');
      paint(qid, { focus: '[data-draft-ask]' });
    });
    // Rời trang: huỷ việc (bộ máy dừng). Vẽ lại cùng trang (đổi bộ lọc) thì bind mới tới ngay sau và việc chạy tiếp.
    ctx.cleanup(() => {
      setTimeout(() => {
        if (binding !== me) return;
        binding = null;
        abortAll();
      }, 0);
    });
    // Việc đang chạy khi trang vẽ lại: vẽ lại tiến trình ở các thẻ mới
    for (const j of jobs.values()) paint(j.qid);
  }

  TA.examTranscribe = { slot, bind, dirty, guardMessage };
})(window.TA);
