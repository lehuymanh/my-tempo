/**
 * "Nhờ AI tìm đề" trên trang Gửi tài liệu (#/tai-len?tim=1): cho người chưa có tài liệu. Máy chủ chạy Claude Code của người học,
 * chỉ với công cụ tìm web (GET|POST /api/ai-tim, POST /api/ai-tim/dung; tools/lib/ai-find.mjs), rồi hiện các liên kết có nhãn nguồn.
 * Nhịp không tải đề: người học mở trang, tự tải, rồi thả tệp vào "Có, tôi có tệp".
 * Chỉ gửi phần muốn luyện và mức điểm; hỏi đồng ý lần đầu (settings.ai.findConsent).
 * TA.aiFind: { card(ctx), mount(root, ctx) }
 */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const V = TA.views;
  const POLL_MS = 1500;
  // Khoá như NEEDS, LEVELS của tools/lib/ai-find.mjs
  const NEEDS = [['p1', 'Part 1: Mô tả tranh'], ['p2', 'Part 2: Hỏi đáp'], ['p3', 'Part 3: Hội thoại'], ['p4', 'Part 4: Bài nói ngắn'], ['p5', 'Part 5: Hoàn thành câu'],
    ['p6', 'Part 6: Hoàn thành đoạn văn'], ['p7', 'Part 7: Đọc hiểu'], ['de', 'Đề đầy đủ (200 câu)'], ['sw', 'Nói & Viết']];
  const LEVELS = [['', 'Chưa biết'], ['450', 'Dưới 450'], ['600', '450–600'], ['750', '600–750'], ['990', 'Trên 750']];
  const SOURCE = {
    'chinh-thuc': ['Chính thức', 'accent', 'Từ đơn vị ra đề hoặc đại diện của họ.'],
    'mien-phi': ['Miễn phí', 'info', 'Trang tự soạn và cho dùng miễn phí, theo nhận định của AI.'],
    'chua-ro': ['Chưa rõ nguồn', 'warn', 'Đề sưu tầm, không xác định được ai giữ bản quyền.'],
  };
  const HAS = { co: 'có', khong: 'không có', 'khong-ro': 'chưa rõ' };
  const LISTENING = ['p1', 'p2', 'p3', 'p4', 'de'];

  let claude = null, job = null, loading = false, timer = 0, live = null;
  let need = 'p5', level = '';

  const options = (list, cur) => list.map(([v, label]) => html`<option value="${v}"${attr('selected', v === cur)}>${label}</option>`);

  function item(x) {
    const [label, tone, hint] = SOURCE[x.source] || SOURCE['chua-ro'];
    return html`<li class="card card--flat">
      <div class="row-wrap"><strong style="overflow-wrap:anywhere">${x.name}</strong><span class="chip chip--${tone}" title="${hint}">${label}</span></div>
      <p class="small" style="margin:6px 0">${x.why}</p>
      <p class="xs muted">${x.site} · Đáp án: ${HAS[x.answers]}${LISTENING.includes(job.need) ? ` · Tệp nghe: ${HAS[x.audio]}` : ''}</p>
      <a class="btn btn--sm" style="margin-top:8px" href="${TA.util.safeUrl(x.url)}" target="_blank" rel="noopener noreferrer" aria-label="Mở trang ${x.name} (thẻ mới)">Mở trang ${TA.icon('arrow-right')}</a>
    </li>`;
  }

  function results() {
    if (!job || job.state === 'running') return '';
    if (job.state === 'failed') return V.callout(html`<strong>Chưa tìm được.</strong> ${job.error || ''}`, { icon: 'alert', tone: 'warn' });
    if (job.state === 'stopped') return V.callout('Đã dừng tìm.', { icon: 'info', tone: 'quiet' });
    const label = (NEEDS.find(([k]) => k === job.need) || [])[1] || '';
    const { sold = 0, unknown = 0 } = job.dropped || {};
    const removed = html`${sold ? html`<p class="xs muted">Nhịp đã bỏ ${sold} gợi ý giống bản chép của sách đang bán.</p>` : ''}${unknown ? html`<p class="xs muted">Nhịp đã bỏ ${unknown} liên kết không có trong kết quả tìm kiếm.</p>` : ''}`;
    if (!job.items.length) return html`${V.callout(html`Không tìm được đề phù hợp cho <strong>${label}</strong>. Thử phần khác hoặc tìm lại.`, { icon: 'info', tone: 'quiet' })}${removed}`;
    return html`
      <h3 style="margin-top:16px">${job.items.length} gợi ý cho ${label}</h3>
      <p class="small muted">AI chọn theo kết quả tìm kiếm, chưa mở từng trang. Hãy xem lại trước khi tải.</p>
      <ul class="stack-sm" style="list-style:none;padding:0;margin:12px 0">${job.items.map(item)}</ul>
      ${job.items.some((x) => x.source === 'chua-ro') ? html`<p class="xs muted"><strong>Chưa rõ nguồn:</strong> đề sưu tầm, không xác định được ai giữ bản quyền. Bạn tự cân nhắc khi dùng.</p>` : ''}
      ${removed}
      <p class="small"><strong>Tải được đề rồi?</strong> <a href="#/tai-len">Thả tệp vào Nhịp</a> để nhờ AI soạn thành bài. Trang chỉ cho làm trực tuyến thì làm ngay trên đó.</p>`;
  }

  function body() {
    if (!claude) return html`<p class="small muted" role="status">Đang kiểm tra Claude Code…</p>`;
    const busy = job && job.state === 'running';
    if (claude.problem && !busy) {
      return html`${V.callout(html`<strong>${claude.problem}</strong> Nút này dùng Claude Code và gói Claude của bạn. <a href="https://code.claude.com/docs" target="_blank" rel="noopener noreferrer">Xem cách cài Claude Code</a>`, { icon: 'info', tone: 'quiet' })}
        <button type="button" class="btn btn--sm" data-find-recheck>${TA.icon('repeat')}Kiểm tra lại</button>`;
    }
    return html`
      <div class="row-wrap" style="align-items:flex-end">
        <div class="field"><label class="field__label" for="find-need">Muốn luyện</label>
          <select class="input" id="find-need" data-find-need${attr('disabled', busy)}>${options(NEEDS, need)}</select></div>
        <div class="field"><label class="field__label" for="find-level">Điểm hiện tại</label>
          <select class="input" id="find-level" data-find-level${attr('disabled', busy)}>${options(LEVELS, level)}</select></div>
        ${busy ? html`<button type="button" class="btn" data-find-stop${attr('disabled', job.step === 'Đang dừng')}>${TA.icon('x')}Dừng</button>`
          : html`<button type="button" class="btn btn--primary" data-find-start>${TA.icon('spark')}Nhờ AI tìm đề</button>`}
      </div>
      ${busy ? html`<p role="status" style="margin-top:12px"><strong>${job.step}…</strong> <span class="small muted">Thường mất khoảng một phút.</span></p>` : ''}
      <p class="xs muted" style="margin-top:8px">Chỉ gửi hai lựa chọn này tới Claude, tính vào gói Claude của bạn. Tên, ghi chú và kết quả học không được gửi. Nhịp không tự tải đề.</p>
      ${results()}`;
  }

  const card = () => html`<section class="card">
    <div class="card__head"><h2 class="card__title">${TA.icon('search')}Nhờ AI tìm đề</h2></div>
    ${TA.storage.mode === 'server' ? html`<div data-find-box>${body()}</div>`
      : V.callout(html`Mở Nhịp bằng biểu tượng <strong>Nhịp TOEIC</strong> để dùng nút này.`, { icon: 'info', tone: 'quiet' })}
  </section>`;

  function repaint() {
    const box = live && live.root.querySelector('[data-find-box]');
    if (box) box.innerHTML = String(body());
  }
  function poll() {
    clearTimeout(timer);
    if (live && job && job.state === 'running') timer = setTimeout(() => load(), POLL_MS);
  }

  async function load(fresh = false) {
    if (loading) return;
    loading = true;
    try {
      const old = JSON.stringify([claude, job]);
      const r = await TA.aiCompose.call(`/api/ai-tim${fresh ? '?moi=1' : ''}`);
      claude = r.claude; job = r.job;
      if (JSON.stringify([claude, job]) !== old) repaint();
    } catch (err) {
      if (!claude) { claude = { problem: `Không hỏi được máy chủ Nhịp: ${err.message}.` }; repaint(); }
    } finally { loading = false; poll(); }
  }

  async function start(ctx) {
    if (!(ctx.state.settings.ai && ctx.state.settings.ai.findConsent === true)) {
      const ok = await TA.ui.confirm({
        title: 'Nhờ Claude tìm đề trên web?',
        message: 'Nhịp gửi phần bạn muốn luyện và mức điểm tới Claude (Anthropic), bằng tài khoản Claude trên máy này. Claude tìm trên web và trả về các liên kết. Tên, ghi chú và kết quả học không được gửi. Nhịp chỉ hỏi một lần.',
        confirmLabel: 'Đồng ý và tìm',
      });
      if (!ok) return;
      TA.store.update((s) => { s.settings.ai = { ...(s.settings.ai || {}), findConsent: true }; }, { quiet: true });
    }
    try {
      job = (await TA.aiCompose.call('/api/ai-tim', { need, level, consent: true })).job;
      repaint(); poll();
    } catch (err) {
      TA.ui.toast(`Chưa nhờ được AI: ${err.message}`, { type: 'error', timeout: 7000 });
      load(true);
    }
  }

  function mount(root, ctx) {
    if (TA.storage.mode !== 'server') return;
    live = { root };
    ctx.cleanup(() => { if (live && live.root === root) { live = null; clearTimeout(timer); } });
    ctx.on('change', '[data-find-need]', (e, el) => { need = el.value; });
    ctx.on('change', '[data-find-level]', (e, el) => { level = el.value; });
    ctx.on('click', '[data-find-start]', async (e, b) => { b.disabled = true; try { await start(ctx); } finally { if (b.isConnected) b.disabled = false; } });
    ctx.on('click', '[data-find-stop]', async (e, b) => {
      b.disabled = true;
      try { await TA.aiCompose.call('/api/ai-tim/dung', {}); } catch (err) { TA.ui.toast(err.message, { type: 'error' }); }
      load();
    });
    ctx.on('click', '[data-find-recheck]', () => { claude = null; repaint(); load(true); });
    load();
  }

  TA.aiFind = { card, mount };
})(window.TA);
