/**
 * "Thoát Nhịp": nút tắt chương trình, sao lưu rồi mới tắt (máy chủ: tools/lib/exit.mjs, POST /api/exit).
 *
 * Chỉ có khi mở bằng máy chủ nhận lệnh tắt (trang có <meta name="nhip-exit">): không hiện ở file:// hay máy chủ phát triển.
 * Lối vào: cuối menu Khác (máy tính, điện thoại), Cài đặt → Dữ liệu, bảng lệnh Ctrl K.
 *
 *   TA.exit.available()        có được phép không
 *   TA.exit.open()             hỏi rồi thoát (Promise)
 *   TA.exit.localReasons()     ['exam' | 'recording' | 'draft' | 'draft-saved'] của cửa sổ này
 *   TA.exit.question({ reasons, busy, others })   nội dung hộp hỏi theo tình huống
 *
 * Luồng: hỏi (thi thật, ghi âm, soạn dở, bộ máy Nói & Viết bận, cửa sổ Nhịp khác qua BroadcastChannel) → "Đang lưu…" (lưu nốt mọi
 * thay đổi của mọi cửa sổ và CHỜ máy chủ nhận) → "Đang sao lưu…" (POST /api/exit) → "Đang tắt…" → màn "Nhịp đã tắt".
 * Máy chủ báo qua SSE (js/core/remote.js, sự kiện bus 'server:exit') nên mọi cửa sổ cùng đổi màn, không báo mất kết nối.
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const doc = typeof document !== 'undefined' ? document : null;
  const HEAD = { 'Content-Type': 'application/json', 'X-Nhip': '1' };
  const CHANNEL = 'nhip-exit';
  const ASK_MS = 350;      // chờ các cửa sổ khác trả lời "có đang bận không"
  const FLUSH_MS = 4000;   // chờ các cửa sổ khác lưu nốt

  const available = () => !!(TA.remote && TA.remote.enabled && doc && doc.querySelector && doc.querySelector('meta[name="nhip-exit"]'));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const myId = () => (TA.remote && TA.remote.client) || 'tab';

  // ---------- Cửa sổ này đang làm gì ----------
  function localReasons() {
    const out = [];
    try { if (TA.router.isExamLocked()) out.push('exam'); } catch { /* bỏ qua */ }
    try {
      const rec = (TA.swRecorder && typeof TA.swRecorder.recording === 'function' && TA.swRecorder.recording())
        // Ghi âm đọc theo của chép chính tả không đi qua bộ ghi của Nói & Viết: nhận qua nút đang bật
        || !!(doc && doc.querySelector && doc.querySelector('[data-shadow-rec][aria-pressed="true"]'));
      if (rec) out.push('recording');
    } catch { /* bỏ qua */ }
    try {
      const g = TA.router.pendingGuard && TA.router.pendingGuard();
      if (g) out.push(typeof g === 'object' && g.exitSaves ? 'draft-saved' : 'draft');
    } catch { /* bỏ qua */ }
    try {
      // Câu chép chính tả đang gõ chỉ nằm trong ô nhập, chưa bấm Kiểm tra thì không lưu vào đâu cả
      const o = doc && doc.querySelector && doc.querySelector('textarea[data-typed]');
      if (o && !o.readOnly && !o.disabled && String(o.value || '').trim()) out.push('typed');
    } catch { /* bỏ qua */ }
    return out;
  }

  const LABEL = { exam: 'đang thi thật', recording: 'đang ghi âm', draft: 'đang soạn dở', 'draft-saved': 'đang viết dở', typed: 'đang gõ câu chép chính tả' };

  /** Nội dung hộp hỏi: một câu chính, thêm câu cho từng tình huống có thật. */
  function question({ reasons = [], busy = {}, others = [] } = {}) {
    const parts = ['Nhịp sao lưu dữ liệu rồi mới tắt.'];
    if (reasons.includes('exam')) parts.push('Bạn đang thi thật; thoát lúc này là bỏ dở bài thi.');
    if (reasons.includes('recording')) parts.push('Bạn đang ghi âm; thoát lúc này sẽ bỏ lượt ghi đó.');
    if (reasons.includes('draft')) parts.push('Bạn đang soạn dở: phần chưa bấm Lưu ở trang này sẽ không được giữ. Bấm Ở lại để lưu trước.');
    if (reasons.includes('draft-saved')) parts.push('Chữ đang viết dở ở trang này sẽ được lưu nốt trước khi tắt.');
    if (reasons.includes('typed')) parts.push('Câu chép chính tả bạn đang gõ sẽ không được giữ. Muốn giữ thì bấm Ở lại rồi kiểm tra câu đó trước.');
    if (busy.engine) parts.push('Bộ máy Nói & Viết đang chạy việc (chấm bài hoặc phân tích); thoát lúc này sẽ dừng việc đó.');
    if (busy.ai) parts.push('Trợ lý AI đang chạy việc soạn bài; thoát lúc này sẽ dừng việc đó.');
    if (others.length) {
      const why = [...new Set(others.flatMap((o) => o.reasons || []).map((r) => LABEL[r]).filter(Boolean))];
      parts.push(`Còn ${others.length} cửa sổ Nhịp khác đang mở${why.length ? ` (${why.join(', ')})` : ''}; Nhịp lưu nốt phần đang gõ ở đó rồi tắt tất cả.`);
    }
    return { title: 'Thoát Nhịp?', message: parts.join(' '), confirmLabel: 'Sao lưu và thoát', cancelLabel: 'Ở lại' };
  }

  // ---------- Cửa sổ Nhịp khác (BroadcastChannel) ----------
  let chan = null;
  const waiters = new Set();
  function onMessage(ev) {
    const m = ev && ev.data;
    if (!m || typeof m !== 'object') return;
    if (m.t === 'ask') chan.postMessage({ t: 'ans', id: m.id, from: myId(), reasons: localReasons(), exiting: running });
    else if (m.t === 'flush') {
      try { TA.bus.emit('exit:flush'); } catch { /* bỏ qua */ }
      TA.store.settle().then(
        () => chan.postMessage({ t: 'flushed', id: m.id, from: myId(), ok: true }),
        (e) => chan.postMessage({ t: 'flushed', id: m.id, from: myId(), ok: false, error: (e && e.userMessage) || 'chưa lưu được' }),
      );
    } else for (const w of waiters) w(m);
  }
  function openChannel() {
    if (chan || typeof BroadcastChannel !== 'function') return chan;
    try { chan = new BroadcastChannel(CHANNEL); chan.onmessage = onMessage; } catch { chan = null; }
    return chan;
  }
  /** Hỏi các cửa sổ khác: ai đang mở, đang bận gì. */
  async function askOthers() {
    if (!openChannel()) return [];
    const id = `${myId()}-${Date.now()}`;
    const got = [];
    const w = (m) => { if (m.t === 'ans' && m.id === id) got.push({ from: m.from, reasons: m.reasons || [], exiting: !!m.exiting }); };
    waiters.add(w);
    chan.postMessage({ t: 'ask', id });
    await sleep(ASK_MS);
    waiters.delete(w);
    return got;
  }
  /** Bảo các cửa sổ khác lưu nốt phần đang gõ và chờ chúng báo đã gửi xong tới máy chủ. Trả danh sách lỗi. */
  async function flushOthers(others) {
    if (!others.length || !openChannel()) return [];
    const id = `${myId()}-f${Date.now()}`;
    const done = new Map();
    let wake = () => {};
    const w = (m) => { if (m.t === 'flushed' && m.id === id) { done.set(m.from, m); wake(); } };
    waiters.add(w);
    chan.postMessage({ t: 'flush', id });
    const t0 = Date.now();
    while (done.size < others.length && Date.now() - t0 < FLUSH_MS) await new Promise((r) => { wake = r; setTimeout(r, 100); });
    waiters.delete(w);
    return [...done.values()].filter((m) => !m.ok).map((m) => m.error || 'chưa lưu được');
  }

  // ---------- Màn phủ: tiến trình, lỗi, "Nhịp đã tắt" ----------
  let overlay = null;
  let inerted = [];
  function mount() {
    if (overlay) return overlay;
    overlay = doc.createElement('div');
    overlay.className = 'exit-screen';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'exit-title');
    doc.body.appendChild(overlay);
    // Phần còn lại của trang không nhận bàn phím, trình đọc màn hình khi màn phủ mở
    inerted = [...doc.body.children].filter((el) => el !== overlay && !el.hasAttribute('inert') && !el.classList.contains('toasts'));
    inerted.forEach((el) => el.setAttribute('inert', ''));
    return overlay;
  }
  function unmount() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    inerted.forEach((el) => el.removeAttribute('inert'));
    inerted = [];
  }
  function paint(body, { focus = '[data-exit-focus]' } = {}) {
    const el = mount();
    el.innerHTML = String(html`<div class="exit-card">${body}</div>`);
    const f = el.querySelector(focus);
    if (f && typeof f.focus === 'function') f.focus({ preventScroll: true });
    return el;
  }

  let byeShown = false;
  const STEPS = [['luu', 'Đang lưu…'], ['sao-luu', 'Đang sao lưu…'], ['tat', 'Đang tắt…']];
  function showProgress(step) {
    if (byeShown) return; // máy chủ đã báo 'bye' qua SSE trước khi trả lời yêu cầu: giữ màn "Nhịp đã tắt"
    const at = STEPS.findIndex((s) => s[0] === step);
    paint(html`
      <div class="exit-card__icon">${TA.icon('power', { size: 22 })}</div>
      <h2 class="exit-card__title" id="exit-title" tabindex="-1" data-exit-focus>${STEPS[Math.max(0, at)][1]}</h2>
      <ol class="exit-steps" aria-label="Các bước thoát">
        ${STEPS.map(([id, text], i) => html`<li class="exit-step${i < at ? ' is-done' : i === at ? ' is-now' : ''}"${i === at ? html` aria-current="step"` : ''}><span class="exit-step__mark" aria-hidden="true">${i < at ? TA.icon('check', { size: 14, stroke: 2.4 }) : ''}</span>${text.replace('…', '')}</li>`)}
      </ol>
      <p class="exit-card__text" role="status">Nhịp lưu hết thay đổi, sao lưu rồi mới tắt. Đừng tắt máy lúc này.</p>`);
  }

  function showFailed({ message, canForce = false, onRetry, onForce }) {
    const el = paint(html`
      <div class="exit-card__icon exit-card__icon--warn">${TA.icon('alert', { size: 22 })}</div>
      <h2 class="exit-card__title" id="exit-title" tabindex="-1" data-exit-focus>Chưa thoát được</h2>
      <p class="exit-card__text" role="alert">${message}</p>
      <div class="exit-card__actions">
        <button type="button" class="btn btn--primary" data-exit-retry>${TA.icon('repeat')}Thử lại</button>
        ${canForce ? html`<button type="button" class="btn" data-exit-force>Vẫn thoát</button>` : ''}
        <button type="button" class="btn btn--ghost" data-exit-stay>Ở lại</button>
      </div>
      ${canForce ? html`<p class="exit-card__fine">“Vẫn thoát” tắt Nhịp mà không có bản sao lưu mới. Dữ liệu học vẫn nằm nguyên trong tệp của Nhịp.</p>` : ''}`);
    el.querySelector('[data-exit-retry]').addEventListener('click', onRetry);
    const force = el.querySelector('[data-exit-force]');
    if (force) force.addEventListener('click', onForce);
    el.querySelector('[data-exit-stay]').addEventListener('click', () => { unmount(); running = false; initiator = false; });
  }

  function timeText(at) {
    try { return TA.util.fmtDateTime(at) || ''; } catch { return ''; }
  }
  const alarmOn = () => { try { return !!(TA.alarm && typeof TA.alarm.isOn === 'function' && TA.alarm.isOn()); } catch { return false; } };
  function showBye(info) {
    if (byeShown) return;
    byeShown = true;
    running = true;
    // Lời hỏi "rời trang?" của trình duyệt chỉ vô nghĩa khi mọi thứ ở cửa sổ này đã lên máy chủ: lưu nốt xong và không còn ô soạn dở
    // thì mới bỏ chặn; chưa lưu được thì để trình duyệt cảnh báo như thường (chữ đang gõ không mất im lặng)
    Promise.resolve().then(() => TA.store.settle()).then(() => {
      // Còn ô soạn dở dù đã lưu nốt (kể cả loại tự lưu khi thoát, ví dụ đang chờ hộp xung đột): chữ chưa lên máy chủ
      try { if (TA.router.pendingGuard && TA.router.pendingGuard()) return; } catch { /* bỏ qua */ }
      try { window.addEventListener('beforeunload', (e) => e.stopImmediatePropagation(), true); } catch { /* bỏ qua */ }
    }, () => { /* chưa lưu được: giữ cảnh báo của trình duyệt */ });
    if (TA.remote && typeof TA.remote.halt === 'function') TA.remote.halt();
    if (doc.documentElement) doc.documentElement.dataset.nhipExited = '1';
    // Tiêu đề riêng có mã ngẫu nhiên do máy chủ trả về: máy chủ (Windows) tìm cửa sổ ứng dụng có ĐÚNG tiêu đề này để đóng
    if (info.title) doc.title = info.title;
    const files = (info.files || []).map((f) => html`<li>${f.label}: <code>${f.path}</code></li>`);
    const cloud = info.cloud || {};
    const skipped = info.skipped || [];
    const lines = [];
    if (cloud.state === 'ok') lines.push(html`<li>Thư mục đồng bộ “${cloud.dirName}”: ${(cloud.files || []).length ? (cloud.files || []).join(', ') : 'đã có bản mới nhất'}</li>`);
    const warn = [];
    if (cloud.state === 'error') warn.push(`Thư mục đồng bộ${cloud.dirName ? ` “${cloud.dirName}”` : ''} chưa ghi được (${cloud.error}); bản trên máy đã xong.`);
    // Cùng một nguyên nhân thì gộp một dòng
    for (const err of [...new Set(skipped.map((s) => s.error))]) warn.push(`${skipped.filter((s) => s.error === err).map((s) => s.label).join(' và ')} chưa sao lưu được (${err}).`);
    const el = paint(html`
      ${!files.length && skipped.length
        ? html`<div class="exit-card__icon exit-card__icon--warn">${TA.icon('alert', { size: 22 })}</div>`
        : html`<div class="exit-card__icon exit-card__icon--ok">${TA.icon('check', { size: 22, stroke: 2.2 })}</div>`}
      <h2 class="exit-card__title" id="exit-title" tabindex="-1" data-exit-focus>Nhịp đã tắt</h2>
      ${!files.length && skipped.length ? html`<p class="exit-card__text">Lần này chưa có bản sao lưu mới nào.</p>` : info.empty && !files.length ? html`<p class="exit-card__text">Chưa có dữ liệu học nào nên chưa có gì để sao lưu.</p>` : html`
        <p class="exit-card__text">Đã sao lưu lúc ${timeText(info.at)}.</p>
        <ul class="exit-files">${files}${lines}</ul>`}
      ${warn.length ? html`<ul class="exit-warn" role="alert">${warn.map((w) => html`<li>${w}</li>`)}</ul>` : ''}
      <p class="exit-card__text">Mở lại bằng biểu tượng <strong>Nhịp TOEIC</strong> (Desktop hoặc menu Start). Bạn đóng cửa sổ này được rồi.</p>
      ${alarmOn() ? html`<p class="exit-card__text">Báo thức học vẫn reo đúng giờ khi Nhịp đã đóng.</p>` : ''}
      <div class="exit-card__actions">
        <button type="button" class="btn btn--primary" data-exit-reopen>${TA.icon('repeat')}Mở lại Nhịp</button>
      </div>
      <p class="exit-card__fine" data-exit-reopen-note role="status"></p>`);
    const note = el.querySelector('[data-exit-reopen-note]');
    el.querySelector('[data-exit-reopen]').addEventListener('click', async () => {
      note.textContent = 'Đang thử mở lại…';
      let up = false;
      // Máy chủ sắp tắt vẫn nghe vài trăm ms và trả 503 {exiting}: không coi là đang chạy, thử lại sau 1 giây
      for (let i = 0; i < 2 && !up; i++) {
        let exiting = false;
        try {
          const r = await fetch('/api/health', { cache: 'no-store', credentials: 'same-origin' });
          up = r.ok;
          if (!up) { let j = null; try { j = await r.json(); } catch { j = null; } exiting = !!(j && j.exiting); }
        } catch { up = false; }
        if (!up && exiting) await sleep(1000); else break;
      }
      if (up) { location.reload(); return; }
      note.textContent = 'Nhịp chưa chạy. Bấm biểu tượng Nhịp TOEIC để mở, rồi bấm lại nút này.';
    });
    // Thử tự đóng (cửa sổ ứng dụng --app đóng được; thẻ trình duyệt thường thì trình duyệt từ chối, màn này vẫn hướng dẫn)
    setTimeout(() => { try { window.close(); } catch { /* bỏ qua */ } }, 500);
  }

  // ---------- Luồng chính ----------
  let running = false;
  let exitSeq = 0; // số thứ tự lượt "exiting" của cửa sổ quan sát
  let initiator = false; // cửa sổ này là nơi bấm thoát (cửa sổ khác chỉ quan sát qua SSE)
  async function api(method, body) {
    const r = await fetch('/api/exit', { method, headers: HEAD, credentials: 'same-origin', cache: 'no-store', ...(body ? { body: JSON.stringify(body) } : {}) });
    let j = null;
    try { j = await r.json(); } catch { j = null; }
    return { status: r.status, ok: r.ok, body: j || {} };
  }

  async function go({ others, force = false }) {
    initiator = true;
    showProgress('luu');
    try {
      try { TA.bus.emit('exit:flush'); } catch { /* bỏ qua */ }
      const [, bad] = await Promise.all([TA.store.settle(), flushOthers(others)]);
      if (bad.length) throw Object.assign(new Error('cửa sổ khác chưa lưu'), { userMessage: `Một cửa sổ Nhịp khác chưa lưu được (${bad[0]}). Chưa tắt gì, dữ liệu vẫn nguyên.` });
    } catch (err) {
      showFailed({ message: (err && err.userMessage) || 'Chưa lưu được dữ liệu nên Nhịp chưa tắt. Dữ liệu vẫn nguyên.', onRetry: () => go({ others, force }), onForce: null });
      return;
    }
    showProgress('sao-luu');
    let res;
    try { res = await api('POST', { client: myId(), force }); } catch {
      showFailed({ message: 'Không nói chuyện được với máy chủ Nhịp (đã tắt rồi?). Thử mở lại Nhịp bằng biểu tượng Nhịp TOEIC.', onRetry: () => go({ others, force }) });
      return;
    }
    if (!res.ok) {
      showFailed({ message: res.body.error || 'Chưa sao lưu được nên Nhịp chưa tắt. Dữ liệu vẫn nguyên.', canForce: true, onRetry: () => go({ others, force: false }), onForce: () => go({ others, force: true }) });
      return;
    }
    showProgress('tat');
    await sleep(250);
    showBye(res.body);
  }

  async function open() {
    if (!available() || running) return;
    running = true;
    try {
      let st = null;
      try { st = (await api('GET')).body; } catch { st = null; }
      if (st && st.exiting) { TA.ui.toast('Nhịp đang tắt ở một cửa sổ khác.', { type: 'info' }); return; }
      const others = (await askOthers());
      if (others.some((o) => o.exiting)) { TA.ui.toast('Nhịp đang tắt ở một cửa sổ khác.', { type: 'info' }); return; }
      const ok = await TA.ui.confirm(question({ reasons: localReasons(), busy: (st && st.busy) || {}, others }));
      if (!ok) return;
      await go({ others });
      return;
    } finally {
      // Đang chạy tiếp (màn phủ còn đó) thì giữ cờ; hỏi xong mà không thoát thì thả
      if (!overlay) { running = false; initiator = false; }
    }
  }

  // ---------- Móc vào ứng dụng ----------
  if (doc) {
    openChannel();
    TA.bus.on('server:exit', (d) => {
      if (d.phase === 'exiting') {
        if (running) return; // cửa sổ bấm thoát tự dẫn tiến trình của mình
        // Cửa sổ quan sát (kể cả ở trình duyệt/hồ sơ khác, nơi BroadcastChannel không thông): lưu nốt phần đang gõ ngay,
        // máy chủ chờ vài trăm ms trước khi sao lưu
        running = true;
        const luot = ++exitSeq;
        showProgress('luu');
        try { TA.bus.emit('exit:flush'); } catch { /* bỏ qua */ }
        // Lượt đã bị "exit-failed"/"bye" thay thế thì đừng dựng lại màn phủ (màn này không có nút, cửa sổ sẽ liệt)
        Promise.resolve().then(() => TA.store.settle()).then(() => { if (luot === exitSeq && running && !byeShown && !initiator) showProgress('sao-luu'); }, () => { /* chưa lưu được: dữ liệu còn trong hộp thư đi */ });
      } else if (d.phase === 'exit-failed') {
        exitSeq++;
        if (initiator && overlay && running && !byeShown) return; // cửa sổ bấm thoát tự xử lý lỗi của mình (màn lỗi có nút)
        unmount(); running = false; initiator = false;
        TA.ui.toast('Nhịp chưa tắt được vì sao lưu chưa xong. Dữ liệu vẫn nguyên.', { type: 'error', timeout: 8000 });
      } else if (d.phase === 'bye') { exitSeq++; showBye(d); }
    });
    doc.addEventListener('click', (e) => {
      const b = e.target && e.target.closest && e.target.closest('[data-exit-open]');
      if (b) { e.preventDefault(); open(); }
    });
  }
  TA.registry.command({
    id: 'exit', label: 'Thoát Nhịp', icon: 'power', group: 'Dữ liệu', order: 30,
    keywords: 'thoat tat dong ket thuc quit exit close sao luu',
    hidden: () => !available(),
    run: () => open(),
  });

  TA.exit = { available, open, localReasons, question };
})(window.TA);
