/**
 * Cài đặt: hồ sơ & mục tiêu, lịch lớp (tạo buổi hàng loạt), mục tiêu tuần, ôn tập, phát âm, thi thử, từ điển, tra nhanh
 * Merriam-Webster, chép chính tả, giao diện, nội dung lớp (content/), trợ lý AI (cấu hình MCP), dữ liệu (sao lưu / khôi phục / mẫu / xoá).
 */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const U = TA.util;
  const F = () => TA.forms.field;

  const DAYS = [[1, 'T2'], [2, 'T3'], [3, 'T4'], [4, 'T5'], [5, 'T6'], [6, 'T7'], [0, 'CN']];
  const VACATION_DAYS = [3, 7, 14];
  const VACATION_MAX = 60;

  /** Nhóm "Cách học từ" (settings.vocabUpgrade): đổi là lưu ngay. */
  function learnGroup(state) {
    const u = TA.srs.up(state);
    const today = U.todayISO();
    const resting = u.vacationUntil >= today;
    const check = (key, label, hint) => html`<div class="vu-row"><label class="check"><input type="checkbox" data-vu="${key}" aria-describedby="vu-${key}"${attr('checked', u[key])}> ${label}</label>
      <p class="field__hint" id="vu-${key}">${hint}</p></div>`;
    const num = (key, label, min, max, hint) => html`<div class="vu-row"><label class="vu-inline"><span>${label}</span><input class="input input--sm vu-num" type="number" inputmode="numeric" data-vu="${key}" min="${min}" max="${max}" value="${u[key]}" aria-describedby="vu-${key}"></label>
      <p class="field__hint" id="vu-${key}">${hint}</p></div>`;
    return html`<h3 class="section-title">Cách học từ</h3>
      <p class="field__hint">Đổi là lưu ngay, không cần bấm Lưu.</p>
      ${check('onboarding15s', 'Làm quen từ mới trước khi hỏi', 'Xem từ, nghĩa và ví dụ một lượt, rồi mới hỏi sau ít nhất 3 thẻ khác.')}
      ${check('burySiblings', 'Một ngày một mặt', 'Mỗi từ chỉ hỏi một kiểu thẻ trong ngày; kiểu còn lại để hôm sau.')}
      ${check('tiersEnabled', 'Luyện câu và gõ từ khi đã nhớ', 'Từ nhớ được từ 7 ngày sẽ có thêm thẻ chọn 1 trong 4 từ cho câu, từ 14 ngày có thêm thẻ gõ từ (tối đa 10 thẻ mới mỗi ngày). Tắt thì mọi thẻ lật như cũ, lịch đã học vẫn giữ.')}
      ${check('typingInTier3', 'Gõ từ bằng bàn phím', 'Thẻ gõ từ có ô nhập. Tắt thì lật thẻ Việt → Anh như thường.')}
      ${check('teachMeHint', 'Nút gợi ý “Teach Me”', 'Khi gõ từ, xin được tối đa 2 nấc gợi ý. Đúng sau khi xem gợi ý được tính là “Khó”.')}
      <div class="vu-row"><label class="check"><input type="checkbox" data-vu="examBudgetMode" aria-describedby="vu-examBudgetMode"${attr('checked', u.examBudgetMode !== 'off')}> Giảm thẻ mới khi gần ngày thi</label>
        <p class="field__hint" id="vu-examBudgetMode">Cần đặt ngày thi. Còn 15–30 ngày: một nửa số thẻ mới; 8–14 ngày: tối đa 5; 0–7 ngày: không thêm từ mới.</p></div>
      ${check('slashReading', 'Ngắt cụm / khi đọc lại bài học và đề thi', 'Chèn dấu / giữa các cụm 3–7 từ để tập đọc theo cụm. Dấu không bị chép theo khi sao chép chữ.')}
      ${check('lookupInline', 'Ô tra tại chỗ', 'Bôi đen chữ tiếng Anh thì hiện một nút “Tra”. Tắt đi thì về nút “+ Thẻ” và biểu tượng Merriam-Webster.')}
      ${num('autoPauseNewAt', 'Tạm dừng thẻ mới khi số thẻ trễ vượt', 0, 500, 'Đặt 0 để tắt, tắt luôn cả mức 20 thẻ trễ lâu mỗi ngày.')}
      ${num('leechLapses', 'Số lần quên để đưa từ đi khám', 3, 20, 'Từ quên đủ số lần này tạm rời lượt ôn cho tới khi bạn sửa thẻ.')}
      <div class="vu-row" role="group" aria-labelledby="vu-vacation-label">
        <span class="field__label" id="vu-vacation-label">Chế độ Nghỉ</span>
        <p class="small" role="status">${resting ? html`Đang nghỉ tới hết ngày <b>${U.fmtDate(u.vacationUntil, 'numeric')}</b>.` : 'Đang không nghỉ.'}</p>
        <div class="vu-inline">
          ${VACATION_DAYS.map((n) => html`<button type="button" class="toggle" data-vu-days="${n}" aria-pressed="${resting && u.vacationUntil === U.addDays(today, n - 1)}">${n} ngày</button>`)}
          <label class="vu-inline"><span>hoặc tới hết ngày</span><input class="input input--sm" type="date" data-vu-date min="${today}" max="${U.addDays(today, VACATION_MAX - 1)}" value="${resting ? u.vacationUntil : ''}"></label>
          ${resting ? html`<button type="button" class="btn btn--sm" data-vu-off>Tắt nghỉ</button>` : ''}
        </div>
        <p class="field__hint">Nghỉ tối đa ${VACATION_MAX} ngày. Lịch ôn không bị dời; hết nghỉ thì thẻ trễ được xếp dần.</p>
      </div>
      <div class="vu-row" role="group" aria-labelledby="vu-easy-label">
        <span class="field__label" id="vu-easy-label">Ngày nhẹ</span>
        <div class="toggle-set">${DAYS.map(([d, lb]) => html`<button type="button" class="toggle" data-vu-easy="${d}" aria-pressed="${u.easyDays.includes(d)}">${lb}</button>`)}</div>
        <p class="field__hint">Ngày được chọn: không thêm thẻ mới và chỉ ôn một nửa.</p>
      </div>`;
  }

  /** Lưu một phần cài đặt học từ rồi vẽ lại riêng nhóm đó, giữ tiêu điểm. */
  function saveLearn(root, patch) {
    TA.store.update((s) => { s.settings.vocabUpgrade = { ...TA.srs.up(s), ...patch }; }, { quiet: true });
    const box = root.querySelector('[data-vu-box]');
    if (!box) return;
    const a = document.activeElement;
    const key = a && box.contains(a) && [...a.attributes].find((x) => x.name.startsWith('data-vu'));
    box.innerHTML = String(learnGroup(TA.store.get()));
    if (key) box.querySelector(key.value ? `[${key.name}="${key.value}"]` : `[${key.name}]`)?.focus({ preventScroll: true });
  }
  const RETENTIONS = [0.85, 0.88, 0.9, 0.92, 0.95];
  const EXTRA_OPTIONS = [
    ['none', 'Không có thẻ thêm'],
    ['rev', 'Việt → Anh: nhớ ra từ tiếng Anh'],
    ['listen', 'Nghe → nghĩa: luyện nghe cho Part 1–4'],
    ['cloze', 'Điền từ vào câu ví dụ: cho Part 5–6'],
    ['forms', 'Dạng từ (họ từ): cho Part 5'],
  ];
  const TEST_WORD = 'schedule'; // đọc khác nhau rõ giữa giọng Mỹ và giọng Anh
  /** "3 buổi học, 120 từ, 8 bài tập, 5 ghi chép": số bản ghi sắp mất, cho hộp hỏi. */
  function countText(s) {
    const n = (k, unit) => { const c = (s[k] || []).length; return c ? `${c} ${unit}` : ''; };
    return [n('sessions', 'buổi học'), n('vocab', 'từ'), n('exercises', 'bài tập'), n('dictations', 'bài chép chính tả'), n('notes', 'ghi chép')].filter(Boolean).join(', ') || '0 bản ghi';
  }

  const TEST_SENTENCE = 'Please review the updated itinerary before our quarterly meeting.';
  let neuralState = { loaded: false, loading: false, variant: 'q8f16', info: null, error: '' };

  function neuralSummaryText(info) {
    if (!info) return 'Đang kiểm tra…';
    if (info.state === 'ready') return info.message || 'Đã sẵn sàng (chạy offline trên máy)';
    if (info.state === 'downloading') return info.download?.message || 'Đang tải mô hình…';
    if (info.state === 'no-engine') return 'Cần cài Nói & Viết trước: giọng đọc này chạy bằng bộ máy Nói & Viết. Xem cách cài ở trang Nói & Viết.';
    if (info.state === 'missing') return 'Chưa tải (chỉ tải một lần, ~86 MB)';
    if (info.state === 'stopped') return 'Bộ máy Nói & Viết chưa chạy: bấm Kiểm tra ở trang Nói & Viết hoặc mở lại Nhịp.';
    if (info.state === 'disabled') return 'Đang tắt trong cấu hình bộ máy.';
    return info.message || 'Chưa sẵn sàng.';
  }

  function neuralPanel(sp) {
    if (TA.storage.mode !== 'server' || !TA.sw || !TA.sw.enabled) return '';
    const info = neuralState.info;
    const st = info ? info.state : (neuralState.loading ? 'loading' : 'unknown');
    const dl = (info && info.download) || {};
    const isDownloading = st === 'downloading' || !!dl.running;
    const isReady = st === 'ready';
    const pct = Math.max(0, Math.min(1, Number(dl.progress) || 0));
    const tone = isReady ? 'chip--accent' : isDownloading ? 'chip--info' : st === 'error' ? 'chip--danger' : 'chip--outline';
    const badge = isReady ? 'Sẵn sàng' : isDownloading ? `${Math.round(pct * 100)}%` : st === 'error' ? 'Lỗi' : st === 'loading' ? 'Đang kiểm tra' : 'Chưa tải';
    const usVoices = (TA.speech.NEURAL_VOICES || []).filter((v) => v.accent === 'us');
    const ukVoices = (TA.speech.NEURAL_VOICES || []).filter((v) => v.accent === 'uk');
    const mb = (n) => (n ? `${Math.round(n / (1024 * 1024))} MB` : '');
    return html`<div class="tts-neural stack-sm" data-tts-neural>
      <div class="row-wrap" style="justify-content:space-between">
        <div>
          <strong class="small">Giọng đọc tự nhiên (Kokoro, không cần mạng)</strong>
          <p class="xs muted">${neuralSummaryText(info)}</p>
        </div>
        <span class="chip ${tone}">${badge}</span>
      </div>
      ${neuralState.error ? html`<p class="xs" style="color:var(--danger)">${neuralState.error}</p>` : ''}
      ${isDownloading ? html`<div class="stack-sm">
        <div class="meter" role="progressbar" aria-valuenow="${Math.round(pct * 100)}" aria-valuemin="0" aria-valuemax="100"><span style="--pct:${pct.toFixed(4)}"></span></div>
        <div class="row-wrap" style="justify-content:space-between">
          <span class="xs muted">${dl.file || ''} ${dl.total_bytes ? `(${mb(dl.downloaded_bytes)} / ${mb(dl.total_bytes)})` : ''}</span>
          <button type="button" class="btn btn--sm btn--ghost" data-tts-cancel>Huỷ tải</button>
        </div>
      </div>` : ''}
      ${isReady ? html`
        <label class="check"><input type="checkbox" data-speech-opt="neural"${attr('checked', sp.neural !== false)}> Dùng giọng Kokoro cho câu ví dụ và từ chưa có bản ghi</label>
        <div class="tts-neural__voices">
          <label class="field">
            <span class="field__label">Giọng Mỹ (Kokoro)</span>
            <select class="input input--sm" data-neural-voice="us">${usVoices.map((v) => html`<option value="${v.id}"${attr('selected', (sp.neuralVoices?.us || 'af_heart') === v.id)}>${v.label}</option>`)}</select>
          </label>
          <label class="field">
            <span class="field__label">Giọng Anh (Kokoro)</span>
            <select class="input input--sm" data-neural-voice="uk">${ukVoices.map((v) => html`<option value="${v.id}"${attr('selected', (sp.neuralVoices?.uk || 'bf_emma') === v.id)}>${v.label}</option>`)}</select>
          </label>
        </div>
        <div class="row-wrap">
          <button type="button" class="btn btn--sm btn--primary" data-tts-sample="us">${TA.icon('volume')}Nghe thử (Mỹ)</button>
          <button type="button" class="btn btn--sm" data-tts-sample="uk">${TA.icon('volume')}Nghe thử (Anh)</button>
          <button type="button" class="btn btn--sm btn--ghost" data-tts-delete>Xoá giọng đọc</button>
        </div>
      ` : !isDownloading ? html`
        <div class="row-wrap">
          <select class="input input--sm" data-tts-variant style="flex:1 1 210px;max-width:340px" aria-label="Chọn bản giọng đọc tự nhiên">
            <option value="q8f16"${attr('selected', neuralState.variant === 'q8f16')}>Gọn &amp; rõ (~86 MB, khuyên dùng)</option>
            <option value="fp16"${attr('selected', neuralState.variant === 'fp16')}>Chất lượng cao FP16 (~158 MB)</option>
            <option value="int8"${attr('selected', neuralState.variant === 'int8')}>Bản INT8 (~91 MB)</option>
          </select>
          <button type="button" class="btn btn--sm btn--primary" data-tts-download ${['stopped', 'disabled', 'no-engine'].includes(st) ? 'disabled' : ''}>${TA.icon('download')}Tải giọng đọc</button>
        </div>
      ` : ''}
    </div>`;
  }

  // ---------- Phát âm ----------
  function voiceRow(a, voices, sp, av) {
    const S = TA.speech;
    const list = S.voicesFor(voices, a, { allowOnline: sp.allowOnline });
    const cur = sp.voices[a];
    const missing = cur && !list.some((v) => v.voiceURI === cur);
    const tone = av.local ? 'chip--accent' : av.label === 'Chỉ trực tuyến' ? 'chip--info' : 'chip--outline';
    return html`<div class="voice-row">
      <label class="voice-row__label" for="voice-${a}">Giọng ${S.NAME[a]} <small lang="en">${S.LANG[a]}</small></label>
      <select class="input input--sm" id="voice-${a}" data-voice="${a}">
        <option value="">${list.length ? 'Tự động (tự nhiên nhất)' : 'Chưa có giọng'}</option>
        ${list.map((v) => html`<option value="${v.voiceURI}"${attr('selected', v.voiceURI === cur)}>${v.name}${v.localService === false ? ' (trực tuyến)' : ''}</option>`)}
        ${missing ? html`<option value="${cur}" selected>Giọng đã chọn không còn dùng được</option>` : ''}
      </select>
      <button type="button" class="btn btn--sm" data-voice-test="${a}" aria-label="Nghe thử giọng ${S.NAME[a]}">${TA.icon('volume')}Nghe thử</button>
      <span class="chip ${tone}">${av.label}</span>
    </div>`;
  }

  function speechBody(state) {
    const S = TA.speech;
    const sp = state.settings.speech;
    if (!TA.ui.canSpeak()) return TA.views.callout('Trình duyệt này không phát được âm thanh hay giọng đọc. Hãy mở Nhịp bằng Chrome hoặc Edge.', { icon: 'info', tone: 'warn' });
    const voices = S.voices();
    const av = S.availability(voices, { allowOnline: sp.allowOnline });
    const curPick = S.pickVoice(voices, sp.accent === 'rotate' ? 'us' : sp.accent, { allowOnline: sp.allowOnline, allowOnlineSentences: sp.allowOnlineSentences, word: true });
    const usingLegacyOnly = !(neuralState.info && neuralState.info.state === 'ready' && sp.neural !== false) && curPick.voice && S.voiceTier && S.voiceTier(curPick.voice) === 'legacy';
    return html`
      ${usingLegacyOnly ? TA.views.callout(html`Nhịp đang dùng giọng Windows cũ (<strong>${curPick.voice.name}</strong>) nên nghe hơi cứng. Bạn có thể tải <b>giọng Kokoro</b> bên dưới, hoặc dùng Edge và bật <b>Cho phép giọng trực tuyến (Natural)</b> để nghe tự nhiên hơn.`, { icon: 'info', tone: 'quiet' }) : ''}
      ${neuralPanel(sp)}
      <div class="field"><span class="field__label" id="sp-accent">Giọng</span>
        <div class="segmented segmented--wrap" role="group" aria-labelledby="sp-accent">${[...S.ACCENTS, 'rotate'].map((a) => html`<button type="button" data-speech-accent="${a}" aria-pressed="${sp.accent === a}">${a === 'rotate' ? 'Xoay vòng' : S.NAME[a]}</button>`)}</div>
        <span class="field__hint">Xoay vòng: mỗi lần nghe đổi sang giọng khác (Mỹ, Anh, Úc, Canada) như đề TOEIC; vùng chưa có giọng và chưa có bản ghi thì bỏ qua.</span></div>
      <div class="field"><span class="field__label" id="sp-speed">Tốc độ</span>
        <div class="segmented" role="group" aria-labelledby="sp-speed">${S.SPEEDS.map((v) => html`<button type="button" data-speech-speed="${v}" aria-pressed="${sp.speed === v}">${S.speedText(v)}</button>`)}</div>
        <span class="field__hint">Tốc độ đọc thường. Giọng Neural &amp; Natural đổi tốc độ mượt; giọng Windows SAPI cũ chỉ đổi theo nấc gần đúng.</span></div>
      <div class="field"><span class="field__label" id="sp-slow">Nút “Nghe chậm”</span>
        <div class="segmented" role="group" aria-labelledby="sp-slow">${S.SLOW_SPEEDS.map((v) => html`<button type="button" data-speech-slow="${v}" aria-pressed="${S.slowSpeed() === v}">${S.speedText(v)}</button>`)}</div>
        <span class="field__hint">Tốc độ của nút chậm cạnh nút nghe ở thẻ từ, ôn tập, Từ điển Hình ảnh và bài chữa Nói. Bản ghi giọng người thật không chậm hơn 0,6×.</span></div>
      <div class="field"><span class="field__label">Giọng trình duyệt theo vùng (dự phòng)</span>
        <div class="voice-rows">${S.ACCENTS.map((a) => voiceRow(a, voices, sp, av[a]))}</div>
        ${voices.length ? '' : html`<span class="field__hint">Đang tải danh sách giọng của trình duyệt…</span>`}</div>
      <label class="check"><input type="checkbox" data-speech-opt="preferRecordings"${attr('checked', sp.preferRecordings !== false)}> Ưu tiên bản ghi giọng người thật khi từ có bản ghi</label>
      <div class="stack-sm">
        <label class="check"><input type="checkbox" data-speech-opt="allowOnline" aria-describedby="sp-online-note"${attr('checked', sp.allowOnline)}> Cho phép giọng tự nhiên trực tuyến của trình duyệt (Edge Natural / Google)</label>
        <label class="check" style="margin-left:24px"><input type="checkbox" data-speech-opt="allowOnlineSentences"${attr('checked', sp.allowOnlineSentences)}${attr('disabled', !sp.allowOnline)}> Cho phép dùng giọng trực tuyến đọc cả câu ví dụ</label>
        <p class="field__hint" id="sp-online-note">Khi bật, từ (hoặc câu ví dụ nếu tick mục phụ) cần đọc được gửi tới Microsoft Edge hoặc Google để tạo giọng đọc tự nhiên, cần có mạng. Không gửi dữ liệu cá nhân khác.</p>
      </div>
      ${TA.storage.mode === 'server' ? html`<div>
        <label class="check"><input type="checkbox" data-speech-opt="autoIpa" aria-describedby="sp-ipa-note"${attr('checked', sp.autoIpa)}> Tự tìm phiên âm khi thêm từ chưa có phiên âm</label>
        <p class="field__hint" id="sp-ipa-note">Phiên âm lấy từ Wiktionary (có trọng âm, theo từ loại, giọng ${sp.accent === 'uk' ? 'Anh' : 'Mỹ'} theo lựa chọn ở trên), cần có mạng; chỉ từ tiếng Anh được gửi đi. Tắt thì vẫn bấm được nút "Tìm phiên âm" từng từ. Kiểm tra chính tả luôn chạy trên máy, không cần mạng.</p>
      </div>` : ''}
      <details class="install-voices">
        <summary>Cài thêm giọng Anh, Úc, Canada hoặc Natural của Windows (một lần, khoảng 5 phút)</summary>
        <ol>
          <li>Nhấn <kbd>Windows</kbd> + <kbd>I</kbd>, vào <b lang="en">Time &amp; language</b> → <b lang="en">Speech</b>.</li>
          <li>Ở mục <span lang="en">“Manage voices”</span>, bấm <b lang="en">Add voices</b>, gõ “English”, đánh dấu <b lang="en">English (United Kingdom)</b>, <b lang="en">English (Australia)</b>, <b lang="en">English (Canada)</b>, bấm <b lang="en">Add</b> và chờ tải xong.</li>
          <li>Đóng hẳn trình duyệt rồi mở lại Nhịp. Ở đây sẽ thấy “Có sẵn” cạnh giọng mới.</li>
        </ol>
      </details>`;
  }

  function applyTheme(theme) {
    const root = document.documentElement;
    if (theme === 'light' || theme === 'dark') root.setAttribute('data-theme', theme);
    else root.removeAttribute('data-theme');
    // Bản sao cho đoạn script đầu index.html: áp chủ đề trước lần vẽ đầu tiên
    try { localStorage.setItem('nhip-toeic:theme', theme); } catch { /* bỏ qua */ }
    // Màu thanh trình duyệt trên điện thoại khớp nền (--bg)
    const dark = theme === 'dark' || (theme === 'system' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = dark ? '#131517' : '#f7f6f2';
  }

  // ---------- Trợ lý AI ----------
  /** Thư mục dự án: từ máy chủ (meta nhip-root) hoặc từ địa chỉ file:///…/index.html. */
  function projectDir() {
    const meta = document.querySelector('meta[name="nhip-root"]');
    if (meta && meta.content) return meta.content;
    if (location.protocol !== 'file:') return '';
    let p = decodeURIComponent(location.pathname).replace(/\/[^/]*$/, '');
    if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1).replace(/\//g, '\\'); // Windows: /C:/a/b → C:\a\b
    return p;
  }

  // Trạng thái cài của từng trợ lý (GET /api/setup-ai, chỉ khi mở bằng Nhip.cmd); null = chưa đọc
  let aiRows = null, aiBusy = false, aiDone = false;
  const AI_STATUS = {
    ok: ['chip--accent', 'Đã cài'], missing: ['chip--outline', 'Chưa cài'],
    stale: ['chip--warn', 'Cần cập nhật'], error: ['chip--danger', 'Tệp cấu hình lỗi'],
  };

  async function loadAiRows(rerender, method = 'GET') {
    aiBusy = true;
    try {
      const r = await fetch('/api/setup-ai', method === 'GET' ? { credentials: 'same-origin' }
        : { method: 'POST', credentials: 'same-origin', headers: { 'X-Nhip': '1', 'Content-Type': 'application/json' }, body: '{}' });
      aiRows = r.ok ? (await r.json()).rows : [];
      if (method === 'POST') aiDone = aiRows.some((x) => x.changed);
    } catch { aiRows = []; }
    aiBusy = false;
    rerender();
  }

  /** Nút "Tự cài" (Nhip.cmd) cho Claude Desktop, Codex; Claude Code, Cursor, VS Code dùng cấu hình sẵn trong thư mục. */
  function aiAuto() {
    if (TA.storage.mode !== 'server') {
      return TA.views.callout(html`<strong>Muốn tự cài bằng một nút:</strong> mở Nhịp bằng biểu tượng <strong>Nhịp TOEIC</strong> rồi quay lại đây. Hoặc nhờ trợ lý chạy lệnh <code>node tools/content.mjs setup-ai --apply</code>.`, { icon: 'info', tone: 'quiet' });
    }
    if (!aiRows) return html`<p class="small muted">Đang tìm các trợ lý AI trên máy…</p>`;
    const todo = aiRows.filter((x) => x.status === 'missing' || x.status === 'stale');
    return html`
      <div class="resource-list">
        ${aiRows.map((x) => html`<div class="resource">${TA.icon(x.status === 'ok' ? 'check' : 'bolt')}
          <span class="resource__name">${x.label}${x.detail ? html`<span class="xs muted" style="display:block">${x.detail}</span>` : ''}${x.status === 'error' ? html`<code class="xs" style="display:block;overflow-wrap:anywhere">${x.file}</code>` : ''}</span>
          <span class="chip ${AI_STATUS[x.status][0]}">${AI_STATUS[x.status][1]}</span></div>`)}
        <div class="resource">${TA.icon('check')}<span class="resource__name">Claude Code, Cursor, VS Code<span class="xs muted" style="display:block">Không cần cài: mở thư mục Nhịp trong trợ lý (Cursor, VS Code hỏi bật máy chủ nhip lần đầu).</span></span>
          <span class="chip chip--accent">Có sẵn</span></div>
      </div>
      ${!aiRows.length ? html`<p class="small muted">Không thấy Claude Desktop hay Codex trên máy này. Cài xong thì bấm <button type="button" class="link-btn" data-ai-refresh>kiểm tra lại</button>.</p>` : ''}
      ${todo.length ? html`<div class="row-wrap">
          <button type="button" class="btn btn--primary" data-ai-apply${aiBusy ? ' disabled' : ''}>${TA.icon('bolt')}Tự cài cho ${todo.map((x) => x.label.replace(/ \(.*\)$/, '')).filter((v, i, a) => a.indexOf(v) === i).join(' và ')}</button>
          <span class="small muted">Nhịp chỉ thêm mục <code>nhip</code> vào tệp cấu hình của trợ lý, giữ nguyên mọi thứ khác, và lưu bản cũ cạnh tệp đó.</span>
        </div>` : ''}
      ${aiDone ? TA.views.callout(html`<strong>Đã cài.</strong> Thoát hẳn rồi mở lại trợ lý vừa cài: Claude Desktop thì chuột phải biểu tượng Claude ở góc phải thanh tác vụ → <strong>Quit</strong>, rồi mở lại. Sau đó hỏi trợ lý: "Nhịp có gì mới?"`, { icon: 'check' }) : ''}`;
  }

  /** Cấu hình để tự dán (khi không dùng nút Tự cài), đúng đường dẫn của máy này. */
  function aiManual() {
    const dir = projectDir();
    const sep = dir.includes('\\') ? '\\' : '/';
    const script = dir ? `${dir}${sep}tools${sep}mcp-server.mjs` : 'C:\\…\\Nhip\\tools\\mcp-server.mjs';
    const desktop = JSON.stringify({ mcpServers: { nhip: { command: 'node', args: [script] } } }, null, 2);
    const codex = `[mcp_servers.nhip]\ncommand = "node"\nargs = [${JSON.stringify(script.replace(/\\/g, '/'))}]`;
    return html`<details class="ai-manual">
      <summary class="small">Tự dán cấu hình (nếu không dùng nút Tự cài)</summary>
      <div class="stack" style="margin-top:10px">
        <div>
          <p class="small" style="margin-bottom:6px"><strong>Claude Desktop:</strong> Settings → Developer → Edit Config, dán vào tệp <code>claude_desktop_config.json</code> (tệp đã có mục <code>mcpServers</code> thì chỉ thêm khối <code>"nhip"</code> vào trong), lưu, thoát hẳn Claude Desktop rồi mở lại.</p>
          <pre class="prompt-box" data-snippet="desktop">${desktop}</pre>
          <button type="button" class="btn btn--sm" data-copy-snippet="desktop">${TA.icon('copy')}Sao chép cấu hình Claude Desktop</button>
        </div>
        <div>
          <p class="small" style="margin-bottom:6px"><strong>Codex:</strong> dán vào cuối tệp <code>%USERPROFILE%\\.codex\\config.toml</code> (chưa có thì tạo), rồi mở lại Codex.</p>
          <pre class="prompt-box" data-snippet="codex">${codex}</pre>
          <button type="button" class="btn btn--sm" data-copy-snippet="codex">${TA.icon('copy')}Sao chép cấu hình Codex</button>
        </div>
      </div>
    </details>`;
  }

  function aiSetup() {
    return html`<div class="stack" data-ai-slot>${aiAuto()}</div>
      ${aiManual()}
      <p class="small muted">Máy chủ MCP chạy bằng Node.js (gói cài Nhịp đã có sẵn). Gửi tài liệu ở trang <a href="#/tai-len">Gửi tài liệu</a>; chi tiết ở <a href="huong-dan.html#nho-ai" target="_blank" rel="noopener">Hướng dẫn → Nhờ AI</a>.</p>`;
  }

  // ---------- Thi thử (phòng thi #/exam, settings.exam) ----------
  function examSettings(st) {
    const ex = st.exam || {};
    const cur = ex.scaleTable || 'pltmax-2024';
    const tables = Object.entries(TA.toeic.SCALE_TABLES || {});
    return html`<section class="settings-section" id="thi-thu">
      <div><h2>Thi thử</h2><p class="muted">Phòng thi trên máy (nút "Vào phòng thi" ở bài thi thử): chế độ mặc định và điểm quy đổi. ETS không công bố bảng quy đổi của từng đề, nên điểm 5–495 chỉ là ước tính.</p></div>
      <form class="stack" data-form="exam" novalidate>
        <label class="check"><input type="checkbox" name="strict"${attr('checked', ex.strict !== false)}> Vào phòng thi ở chế độ Thi thật: băng nghe không dừng, không quay lại; Reading đếm ngược, hết giờ tự nộp (bỏ chọn: mặc định Luyện)</label>
        <label class="check"><input type="checkbox" name="showEstimate"${attr('checked', ex.showEstimate !== false)}> Hiện điểm quy đổi ước tính (Listening, Reading 5–495) và ghi vào biểu đồ Tiến độ</label>
        ${F()('Bảng quy đổi', html`<select class="input" name="scaleTable">${tables.map(([id, t]) => html`<option value="${id}"${attr('selected', cur === id)}>${t.label}</option>`)}${tables.some(([id]) => id === cur) ? '' : html`<option value="${cur}" selected>${cur} (không có trong ứng dụng: không ước tính)</option>`}</select>`,
          { hint: html`Nguồn: ${tables.map(([id, t], i) => html`${i ? ', ' : ''}<a href="${U.safeUrl(t.source)}" target="_blank" rel="noopener">${id}</a>`)}. Đề ngắn hơn 100 câu mỗi phần được quy theo tỉ lệ.` })}
        <div><button class="btn btn--primary" type="submit">Lưu</button></div>
      </form>
    </section>`;
  }

  // ---------- Từ điển ----------
  /**
   * Cài đặt → Từ điển: settings.dict = { online, autoLookup }. Tra trực tuyến chỉ có khi mở bằng
   * Nhip.cmd (máy chủ gọi Wiktionary, Datamuse); tự tra chỉ dùng lõi trên máy, trừ khi bật cả tra trực tuyến.
   */
  let newsStatusState = { loaded: false, loading: false, data: null, error: '' };

  function newsStatusBody() {
    if (newsStatusState.loading && !newsStatusState.loaded) return html`<p class="field__hint">Đang kiểm tra trạng thái nguồn báo…</p>`;
    if (newsStatusState.error) return html`<p class="field__hint" role="status">${newsStatusState.error}</p>`;
    const d = newsStatusState.data;
    if (!d) return '';
    const srcs = Array.isArray(d.sources) ? d.sources : [];
    return html`${d.online === false ? html`<p class="field__hint" role="status"><strong>Tra trực tuyến đang tắt:</strong> nguồn báo tự động chỉ hoạt động khi bạn bật “Tra trực tuyến mỗi lần tra từ điển” hoặc bấm nút tải trực tiếp trong ngăn “Tra nhanh”.</p>` : ''}
    <p class="field__hint">
      <strong>Khoá The Guardian:</strong> ${d.guardianKey ? 'Đã phát hiện (.guardian-key)' : 'Chưa có (tuỳ chọn — đặt tệp .guardian-key trong du-lieu/ để tra thêm Guardian; chỉ xem, không lưu).'}
    </p>`
    ${srcs.length ? html`<ul class="dict-news-list">${srcs.map((s) => html`<li><span>${s.label}</span> <span class="muted">· ${s.license}${s.needsKey ? (d.guardianKey ? ' · có khoá' : ' · cần khoá') : ''}</span></li>`)}</ul>` : ''}`;
  }

  function dictSection(state) {
    const di = state.settings.dict || {};
    return html`<section class="settings-section" id="tu-dien">
      <div><h2>Từ điển</h2><p class="muted">Nút “Tra từ điển” ở ô thêm từ dùng từ điển có sẵn trên máy (nghĩa tiếng Anh, dạng từ, họ từ, đồng nghĩa, mức CEFR, phiên âm đối chiếu), không cần mạng. Từ điển không tự thay nghĩa, ví dụ của giáo viên: bạn chọn mục nào thì mục đó mới được điền.</p>
        <p class="small" style="margin-top:10px"><a href="#/nguon">Nguồn và giấy phép</a></p></div>
      <div class="stack">
        <div>
          <label class="check"><input type="checkbox" data-dict-opt="autoLookup" aria-describedby="dict-auto-note"${attr('checked', di.autoLookup)}> Tự tra từ điển khi thêm từ mới</label>
          <p class="field__hint" id="dict-auto-note">Rời ô “Từ” là hiện kết quả tra ngay bên dưới. Chỉ tra từ điển trên máy, trừ khi bật cả tra trực tuyến.</p>
        </div>
        <label class="field">
          <span class="field__label">Chọn một nghĩa thì điền vào ô Nghĩa</span>
          <select class="input" data-dict-fill>${[['vi', 'Tiếng Việt (thiếu thì tiếng Anh)'], ['en', 'Nghĩa tiếng Anh']].map(([v, l]) => html`<option value="${v}"${attr('selected', (di.fillMode === 'en' ? 'en' : 'vi') === v)}>${l}</option>`)}</select>
        </label>
        ${TA.storage.mode === 'server' ? html`<div>
          <label class="check"><input type="checkbox" data-dict-opt="online" aria-describedby="dict-online-note"${attr('checked', di.online)}> Tra trực tuyến mỗi lần tra từ điển</label>
          <p class="field__hint" id="dict-online-note">Thêm nghĩa, ví dụ, phiên âm và cụm từ của Wiktionary, nghĩa tiếng Việt của vi.wiktionary, câu trích từ văn bản chính phủ Anh (GOV.UK). Cần có mạng; chỉ từ tiếng Anh đang tra được gửi đi, kết quả lưu trên máy 180 ngày. Tắt thì vẫn bấm được “Tra trực tuyến” cho từng từ.</p>
        </div>` : html`<p class="field__hint">Tra trực tuyến (Wiktionary, GOV.UK) chỉ có khi mở Nhịp bằng biểu tượng <strong>Nhịp TOEIC</strong>.</p>`}
        ${TA.storage.mode === 'server' ? html`<div class="dict-news-status" data-news-status>
          <span class="field__label">Nguồn báo chí &amp; dịch nhanh trong ngăn “Tra nhanh”</span>
          <div data-news-status-body>${newsStatusBody()}</div>
        </div>` : ''}
      </div>
    </section>`;
  }

  // ---------- Tra nhanh Merriam-Webster ----------
  /**
   * Cài đặt → Tra nhanh Merriam-Webster: settings.mw = { fab, selection, site }. Chỉ vẽ mục; js/features/mw.js lắng nghe
   * data-mw-opt, data-mw-site, lưu ngay (không vẽ lại trang) và áp dụng ngay cho nút nổi, biểu tượng khi bôi đen.
   */
  function mwSection(state) {
    const mw = state.settings.mw || {};
    const site = mw.site === 'learners' ? 'learners' : 'mw';
    return html`<section class="settings-section" id="tra-nhanh">
      <div><h2>Tra nhanh Merriam-Webster</h2><p class="muted">Nút tròn nổi, biểu tượng cạnh chữ tiếng Anh vừa bôi đen và phím tắt <kbd>Alt</kbd> <kbd>M</kbd> mở trang tra của Merriam-Webster trong một cửa sổ nhỏ riêng. Cần có mạng; chỉ từ bạn tra được gửi tới Merriam-Webster. Tự ẩn trong phòng thi ở chế độ Thi thật.</p></div>
      <div class="stack">
        <label class="check"><input type="checkbox" data-mw-opt="fab"${attr('checked', mw.fab !== false)}> Hiện nút tròn nổi để tra nhanh (kéo để đổi chỗ)</label>
        <label class="check"><input type="checkbox" data-mw-opt="selection"${attr('checked', mw.selection !== false)}> Hiện biểu tượng cạnh chữ tiếng Anh vừa bôi đen</label>
        <div class="field"><span class="field__label" id="mw-site-label">Mở trang</span>
          <div class="segmented" role="group" aria-labelledby="mw-site-label">
            <button type="button" data-mw-site="mw" aria-pressed="${site === 'mw'}">Merriam-Webster</button>
            <button type="button" data-mw-site="learners" aria-pressed="${site === 'learners'}">Learner's</button>
          </div>
          <span class="field__hint">Learner's là bản của Merriam-Webster dành cho người học tiếng Anh: giải nghĩa bằng từ đơn giản, có nhiều ví dụ.</span></div>
      </div>
    </section>`;
  }

  // ---------- Sao lưu vào thư mục đồng bộ (OneDrive / Google Drive / Dropbox…) ----------
  let cloudSync = {
    loaded: false, loading: false, saving: false, running: false,
    config: null, suggestions: [], dirDraft: null, autoDraft: null, error: '', note: '',
  };
  let pickedDirHandle = null;
  let fileModeStatus = '';
  let fileModeError = '';

  function fmtSyncTime(iso) {
    if (!iso) return '';
    return U.fmtDateTime(iso) || String(iso);
  }

  function cloudStatusLine() {
    if (cloudSync.error) return html`<span role="status">${TA.icon('info', { size: 15 })} ${cloudSync.error}</span>`;
    const cfg = cloudSync.config || {};
    const when = cfg.lastRunAt ? fmtSyncTime(cfg.lastRunAt) : '';
    if (cfg.lastStatus === 'error' && cfg.lastError) {
      return `Lỗi lần sao lưu gần nhất${when ? ` (${when})` : ''}: ${cfg.lastError}`;
    }
    if (cfg.lastRunAt) {
      const files = Array.isArray(cfg.lastFiles) && cfg.lastFiles.length ? ` · ${cfg.lastFiles.join(', ')}` : '';
      return `Lần sao lưu gần nhất: ${when}${files}.`;
    }
    if (cloudSync.note) return cloudSync.note;
    if (cfg.dir) return `Đã lưu thư mục: ${cfg.dir}. Bấm “Sao lưu ngay” để tạo bản sao lưu đầu tiên.`;
    return 'Chưa cấu hình thư mục sao lưu đồng bộ.';
  }

  /** Id kho tệp mà dữ liệu học nhắc tới: tệp đính kèm của buổi học, ảnh từ vựng, âm thanh bài chép chính tả. */
  function referencedFileIds(d) {
    const ids = new Set();
    const add = (id) => { if (typeof id === 'string' && id) ids.add(id); };
    for (const s of Array.isArray(d.sessions) ? d.sessions : []) for (const f of (s && Array.isArray(s.attachments) ? s.attachments : [])) add(f && f.id);
    for (const c of Array.isArray(d.vocab) ? d.vocab : []) add(c && c.imageFile);
    for (const x of Array.isArray(d.dictations) ? d.dictations : []) add(x && x.media && x.media.fileId);
    return ids;
  }

  /**
   * Phần thêm của hộp "Khôi phục" (sau TA.backup.restoreMessage): bản sao lưu của ai, máy này đang có gì sẽ bị thay,
   * đường lui (bản tự lưu trước khi nhập), tệp đính kèm sẽ thiếu, và bài Nói & Viết không nằm trong tệp .json.
   */
  async function restoreNotes(parsed) {
    const json = parsed.json || {};
    const d = json.data || {};
    const cur = TA.store.get();
    const server = TA.storage.mode === 'server';
    const notes = [];
    const theirs = String((d.settings && d.settings.name) || '').trim();
    const mine = String(cur.settings.name || '').trim();
    if (theirs && theirs !== mine) notes.push(mine ? `Đây là bản sao lưu của “${theirs}”, không phải của “${mine}” (tên trong Cài đặt).` : `Đây là bản sao lưu của “${theirs}”.`);
    const now = [[cur.sessions.length, 'buổi học'], [cur.vocab.length, 'từ'], [cur.exercises.length, 'bài tập'], [(cur.dictations || []).length, 'bài chép chính tả'], [(cur.notes || []).length, 'ghi chép']].filter(([n]) => n);
    if (now.length) {
      notes.push(`Trên máy này đang có ${now.map(([n, label]) => `${n} ${label}`).join(', ')}.`);
      notes.push(server
        ? 'Trước khi khôi phục, Nhịp tự lưu dữ liệu hiện tại vào du-lieu/sao-luu/ (tệp nhip-truoc-khi-nhap-…), lấy lại được nếu chọn nhầm.'
        : 'Dữ liệu hiện tại không được tự sao lưu: bấm Huỷ rồi “Xuất sao lưu” trước nếu cần giữ.');
    }
    const have = new Set([
      ...(Array.isArray(json.files) ? json.files : []).map((f) => f && f.id),
      ...(Array.isArray(json.filesSkipped) ? json.filesSkipped : []).map((f) => f && f.id), // restoreMessage đã báo
    ]);
    try { for (const f of await TA.storage.files.list()) have.add(f && f.id); } catch { /* không đọc được kho tệp: tính như chưa có */ }
    const missing = [...referencedFileIds(d)].filter((id) => !have.has(id)).length;
    if (missing) notes.push(`${missing} tệp đính kèm (âm thanh bài chép chính tả, ảnh từ vựng, tài liệu buổi học) không có trong bản sao lưu này và cũng không có trên máy này nên sẽ không mở được.`);
    if (server) notes.push('Bài Nói & Viết (bài làm, bản ghi âm, bài viết) không nằm trong tệp sao lưu này: khôi phục không xoá cũng không mang chúng theo. Muốn chuyển chúng sang máy khác, hãy chép cả thư mục du-lieu/.');
    return notes;
  }

  function cloudBackupBody() {
    const head = html`<div>
      <p style="font-weight:600">Sao lưu vào thư mục đồng bộ (OneDrive / Google Drive / Dropbox…)</p>
      <p class="field__hint">Nhịp chỉ ghi bản sao lưu vào thư mục bạn chọn, không tự kết nối Internet. Nếu đó là thư mục OneDrive, Google Drive hoặc Dropbox thì ứng dụng ấy tự đưa lên mạng.</p>
    </div>`;

    if (TA.storage.mode === 'server') {
      const initialLoading = !cloudSync.loaded && cloudSync.loading;
      const cfg = cloudSync.config || { dir: '', autoDaily: false, keep: 14, lastRunAt: null, lastStatus: null, lastError: null, lastFiles: [] };
      const dirVal = cloudSync.dirDraft !== null ? cloudSync.dirDraft : (cfg.dir || '');
      const autoVal = cloudSync.autoDraft !== null ? cloudSync.autoDraft : !!cfg.autoDaily;
      const savedDir = !!cfg.dir;
      const busy = initialLoading || cloudSync.saving || cloudSync.running;
      return html`${head}
        ${cloudSync.suggestions.length ? html`<div class="row-wrap">
          <span class="xs muted">Gợi ý trên máy:</span>
          ${cloudSync.suggestions.map((s) => html`<button type="button" class="btn btn--sm" data-cloud-suggest="${s.suggested}" title="${s.suggested}">${TA.icon('file')}${s.label}</button>`)}
        </div>` : ''}
        <div class="field">
          <label class="field__label" for="cloud-sync-dir">Đường dẫn thư mục sao lưu</label>
          <input class="input" id="cloud-sync-dir" type="text" data-cloud-dir value="${dirVal}" placeholder="Ví dụ: C:\\Users\\Ten\\OneDrive\\Nhip-Sao-Luu" autocomplete="off"${initialLoading ? ' disabled' : ''}>
          <span class="field__hint">Để trống rồi bấm “Lưu thư mục” nếu muốn tắt sao lưu vào thư mục đồng bộ.</span>
        </div>
        <label class="check"><input type="checkbox" data-cloud-auto${attr('checked', autoVal)}${initialLoading ? ' disabled' : ''}> Tự động sao lưu mỗi ngày khi mở Nhịp</label>
        <div class="row-wrap">
          <button type="button" class="btn btn--primary" data-cloud-save${busy ? ' disabled' : ''}>${TA.icon('check')}${cloudSync.saving ? 'Đang lưu…' : 'Lưu thư mục'}</button>
          <button type="button" class="btn" data-cloud-run${!savedDir || busy ? ' disabled' : ''}>${TA.icon('download')}${cloudSync.running ? 'Đang sao lưu…' : 'Sao lưu ngay'}</button>
        </div>
        <p class="small muted" data-cloud-status aria-live="polite" style="overflow-wrap:anywhere">${initialLoading ? 'Đang kiểm tra thư mục đồng bộ trên máy…' : cloudStatusLine()}</p>
        <p class="field__hint">Mỗi lần sao lưu ghi <code>nhip-&lt;ngày&gt;.db</code> và <code>.json</code> (dữ liệu học, không kèm tệp đính kèm trong <code>du-lieu/tep/</code>) cùng <code>noi-viet-&lt;ngày&gt;.sqlite3</code> (danh sách bài Nói &amp; Viết, điểm, nhận xét; không có bản ghi âm, đề và ảnh).</p>`;
    }

    if (typeof window.showDirectoryPicker === 'function') {
      return html`${head}
        <div class="row-wrap">
          <button type="button" class="btn btn--primary" data-cloud-pick>${TA.icon('download')}Chọn thư mục &amp; sao lưu ngay</button>
          ${pickedDirHandle ? html`<button type="button" class="btn" data-cloud-repick>${TA.icon('repeat')}Sao lưu lại vào “${pickedDirHandle.name}”</button>` : ''}
        </div>
        <p class="small muted" data-cloud-status aria-live="polite" style="overflow-wrap:anywhere">${fileModeError || fileModeStatus || 'Chọn thư mục OneDrive, Google Drive hoặc Dropbox trên máy để ghi tệp sao lưu JSON.'}</p>
        <p class="field__hint">Muốn tự động sao lưu hằng ngày khi mở ứng dụng, hãy mở Nhịp bằng biểu tượng <strong>Nhịp TOEIC</strong>.</p>`;
    }

    return html`${head}
      <p class="small muted" data-cloud-status aria-live="polite">Trình duyệt này chưa hỗ trợ chọn thư mục trực tiếp. Hãy dùng nút <strong>Xuất sao lưu</strong> ở trên rồi lưu tệp vào thư mục đồng bộ, hoặc mở Nhịp bằng biểu tượng <strong>Nhịp TOEIC</strong> để tự động sao lưu hằng ngày.</p>`;
  }

  // ---------- Chép chính tả ----------
  /**
   * Cài đặt → Chép chính tả (settings.dictation): cho phép nhúng YouTube (youtubeConsent; chỉ khi mở bằng
   * Nhip.cmd). Tốc độ, chế độ gõ, gợi ý, hiện hình chọn ở màn giới thiệu của bài chép và được nhớ tại đây.
   */
  function dictationSection(state) {
    const dc = state.settings.dictation || {};
    return html`<section class="settings-section" id="chep-chinh-ta">
      <div><h2>Chép chính tả</h2><p class="muted">Tốc độ nghe, chế độ gõ, gợi ý và hiện hình chọn ngay ở màn bắt đầu của bài chép; Nhịp nhớ lựa chọn lần trước.</p></div>
      <div class="stack">
        ${TA.storage.mode === 'server' ? html`<div>
          <label class="check"><input type="checkbox" data-dictation-opt="youtubeConsent" aria-describedby="dc-yt-note"${attr('checked', dc.youtubeConsent === true)}> Cho phép nhúng YouTube</label>
          <p class="field__hint" id="dc-yt-note">Bài chép từ video YouTube tải trình phát của YouTube (youtube-nocookie.com) vào trang: Google thấy địa chỉ IP của bạn. Nhịp chỉ lưu mã video và lời thoại bạn dán, không tải video hay phụ đề. Tắt thì khung video hỏi lại trước khi tải.</p>
        </div>` : html`<p class="field__hint">Bài chép từ video YouTube (nhúng trình phát YouTube) chỉ có khi mở Nhịp bằng biểu tượng <strong>Nhịp TOEIC</strong>.</p>`}
      </div>
    </section>`;
  }

  /** Dòng gửi kèm khi báo lỗi: phiên bản, cách mở, trình duyệt. Không có dữ liệu học, đường dẫn hay tên. */
  function versionInfo() {
    const ua = String((typeof navigator !== 'undefined' && navigator.userAgent) || '');
    const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : /Linux/.test(ua) ? 'Linux' : 'hệ khác';
    const b = /(Edg|Firefox|Chrome|Version)\/(\d+)/.exec(ua.replace(/Chrome\/\d+(?=.*Edg\/)/, ''));
    const browser = b ? `${{ Edg: 'Edge', Version: 'Safari' }[b[1]] || b[1]} ${b[2]}` : 'trình duyệt khác';
    return `Nhịp ${TA.version} · ${TA.storage.mode === 'server' ? 'ứng dụng' : 'mở bằng index.html'} · ${os} · ${browser}`;
  }

  TA.registry.page({
    id: 'settings', path: '/settings', title: 'Cài đặt',
    nav: { section: 'khac', label: 'Cài đặt', icon: 'sliders', order: 90, keywords: 'muc tieu lich lop giao dien du lieu sao luu', also: ['credits'] },
    render(ctx) {
      const state = ctx.state;
      const st = state.settings;
      const field = F();
      const bytes = TA.storage.main.bytes();
      // Tệp đính kèm nằm trong IndexedDB, không tính vào hạn mức ~5 MB của localStorage
      const fileList = state.sessions.flatMap((x) => x.attachments || []);
      const fileBytes = U.sum(fileList.map((f) => f.size || 0));
      const wordImages = state.vocab.filter((v) => v.imageFile).length; // ảnh riêng của từ, cũng trong IndexedDB
      const content = window.TA_CONTENT;
      const lastBackup = st.lastBackupAt ? U.fmtDateTime(st.lastBackupAt) || 'chưa có' : 'chưa có';

      return html`
        <header class="page-head">
          <div class="page-head__text">
            <h1 class="page-title">Cài đặt</h1>
          </div>
        </header>

        <section class="settings-section" id="muc-tieu">
          <div><h2>Hồ sơ & mục tiêu</h2><p class="muted">Mục tiêu cụ thể, đủ thách thức giúp bạn duy trì nỗ lực (Locke & Latham, 2002).</p></div>
          <form class="form-grid" data-form="profile" novalidate>
            ${field('Tên hiển thị', html`<input class="input" name="name" value="${st.name}" placeholder="Tên của bạn" autocomplete="given-name">`)}
            ${field('Ngày thi dự kiến', html`<input class="input" type="date" name="examDate" value="${st.examDate}"><span class="field__hint" data-exam-past${attr('hidden', !(st.examDate && st.examDate < U.todayISO()))}>Ngày này đã qua. Bạn vẫn lưu được.</span>`)}
            ${field('Điểm mục tiêu', html`<input class="input" type="number" name="targetScore" min="10" max="990" step="5" value="${st.targetScore}" required>`, { hint: '10–990, bước 5', required: true })}
            ${field('Điểm lúc bắt đầu', html`<input class="input" type="number" name="baselineScore" min="10" max="990" step="5" value="${st.baselineScore ?? ''}">`, { hint: 'Từ bài kiểm tra đầu khoá' })}
            ${field('Mục tiêu Speaking', html`<input class="input" type="number" name="targetSpeaking" min="0" max="200" step="10" value="${st.targetSpeaking ?? 140}">`, { hint: '0–200, bước 10' })}
            ${field('Mục tiêu Writing', html`<input class="input" type="number" name="targetWriting" min="0" max="200" step="10" value="${st.targetWriting ?? 140}">`, { hint: '0–200, bước 10' })}
            <div class="full"><button class="btn btn--primary" type="submit">Lưu</button></div>
          </form>
        </section>

        <section class="settings-section" id="lich-lop">
          <div><h2>Lịch lớp</h2><p class="muted">Chọn các ngày học trong tuần để tạo sẵn buổi học trên lịch. Ngày đã có buổi học sẽ được bỏ qua.</p></div>
          <form class="stack" data-form="schedule" novalidate>
            <div class="field"><span class="field__label">Học vào các ngày</span>
              <div class="toggle-set">${DAYS.map(([d, lb]) => html`<button type="button" class="toggle" data-day="${d}" aria-pressed="${st.classDays.includes(d)}">${lb}</button>`)}</div></div>
            <div class="form-grid">
              ${field('Giờ học', html`<input class="input" type="time" name="classTime" value="${st.classTime}">`)}
              ${field('Bắt đầu từ ngày', html`<input class="input" type="date" name="start" value="${U.todayISO()}" required>`)}
              ${field('Số tuần', html`<input class="input" type="number" name="weeks" min="1" max="52" value="8" required>`)}
            </div>
            <div class="row-wrap"><button class="btn btn--primary" type="submit">${TA.icon('calendar')}Tạo lịch buổi học</button><span class="small muted" data-schedule-preview></span></div>
          </form>
        </section>

        <section class="settings-section">
          <div><h2 id="muc-tieu-tuan">Mục tiêu tuần</h2><p class="muted">Hiển thị trên trang chủ dưới dạng thanh tiến độ.</p></div>
          <form class="form-grid" data-form="weekly" novalidate>
            ${field('Lượt ôn thẻ / tuần', html`<input class="input" type="number" name="reviews" min="0" value="${st.weeklyGoals.reviews}">`)}
            ${field('Từ mới / tuần', html`<input class="input" type="number" name="newWords" min="0" value="${st.weeklyGoals.newWords}">`)}
            ${field('Bài tập / tuần', html`<input class="input" type="number" name="exercises" min="0" value="${st.weeklyGoals.exercises}">`)}
            <div class="full"><button class="btn btn--primary" type="submit">Lưu</button></div>
          </form>
        </section>

        <section class="settings-section" id="nhip-hoc">
          <div><h2>Nhịp học hằng ngày (lời hẹn với chính mình)</h2><p class="muted">Gắn việc học vào một thói quen có sẵn (Gollwitzer, 1999) và đặt mức tối thiểu để giữ nhịp kể cả ngày bận.</p></div>
          <form class="form-grid" data-form="habit" novalidate>
            ${field('Khi nào / sau việc gì', html`<input class="input" name="cue" maxlength="160" value="${st.habit?.cue || ''}" placeholder="vd. Sau bữa tối lúc 20:00">`)}
            ${field('Tôi sẽ làm', html`<input class="input" name="action" maxlength="160" value="${st.habit?.action || ''}" placeholder="vd. Ôn 15 thẻ từ vựng hoặc chép 1 đoạn ngắn">`)}
            ${field('Mức tối thiểu mỗi ngày', html`<select class="input" name="minMinutes">${[[5, '5 phút (khuyến nghị)'], [10, '10 phút'], [15, '15 phút']].map(([m, lb]) => html`<option value="${m}"${attr('selected', (st.habit?.minMinutes || 5) === m)}>${lb}</option>`)}</select>`)}
            ${field('Lý do học của bạn', html`<input class="input" name="reason" maxlength="200" value="${st.habit?.reason || ''}" placeholder="vd. Tự tin đọc tài liệu và giao tiếp công việc">`)}
            <div class="full"><button class="btn btn--primary" type="submit">Lưu</button></div>
          </form>
        </section>

        ${TA.alarm ? TA.alarm.section() : ''}

        <section class="settings-section" id="on-tap">
          <div><h2>Ôn tập</h2><p class="muted">FSRS-6 ước lượng khả năng nhớ của từng thẻ và hẹn ôn khi khả năng nhớ giảm tới mục tiêu. Giới hạn thẻ mới mỗi ngày giúp khối lượng ôn không dồn lên quá sức.</p></div>
          <div class="stack">
          <form class="form-grid" data-form="review" novalidate>
            ${field('Thẻ mới mỗi ngày', html`<input class="input" type="number" name="dailyNewLimit" min="0" max="200" value="${st.dailyNewLimit}">`, { hint: 'Tính cả thẻ thêm (Việt → Anh, nghe…).' })}
            ${field('Lượt ôn tối đa mỗi ngày', html`<input class="input" type="number" name="dailyReviewLimit" min="10" max="2000" value="${st.dailyReviewLimit}">`)}
            ${field('Thuật toán lịch ôn', html`<select class="input" name="srsAlgorithm">${[['fsrs', 'FSRS-6 (khuyến nghị)'], ['sm2', 'SM-2 (cách cũ)']].map(([v, l]) => html`<option value="${v}"${attr('selected', st.srsAlgorithm === v)}>${l}</option>`)}</select>`, { hint: 'Đổi qua lại không làm mất lịch: ngày đến hạn giữ nguyên.' })}
            ${field('Mục tiêu nhớ', html`<select class="input" name="retention">${RETENTIONS.map((r) => html`<option value="${r}"${attr('selected', Math.abs((st.fsrs?.retention || 0.9) - r) < 0.001)}>${Math.round(r * 100)}%${r === 0.9 ? ' (khuyến nghị)' : ''}</option>`)}</select>`, { hint: 'Cao hơn: nhớ chắc hơn nhưng ôn nhiều hơn. Mô phỏng 15 từ mới/ngày: 85% ≈ 68 lượt/ngày, 90% ≈ 89, 95% ≈ 145.' })}
            ${field('Nút chấm', html`<select class="input" name="gradeButtons"><option value="2"${attr('selected', st.gradeButtons !== 4)}>2 nút: Quên / Nhớ (khuyến nghị)</option><option value="4"${attr('selected', st.gradeButtons === 4)}>4 nút: Quên / Khó / Được / Dễ</option></select>`)}
            ${field('Thẻ thêm cho mỗi từ', html`<select class="input" name="extraCard">${EXTRA_OPTIONS.map(([v, l]) => html`<option value="${v}"${attr('selected', st.extraCard === v)}>${l}</option>`)}</select>`, { hint: 'Mỗi từ tối đa 2 thẻ: thẻ chính Anh → Việt và thẻ thêm này, có lịch riêng. Thẻ thêm vào hàng ôn từ hôm sau lần đầu bạn nhớ được thẻ chính.' })}
            <div class="full"><button class="btn btn--primary" type="submit">Lưu</button></div>
          </form>
          <div class="vu-group" data-vu-box>${learnGroup(state)}</div>
          </div>
        </section>

        <section class="settings-section" id="phat-am">
          <div><h2>Phát âm</h2><p class="muted">Ưu tiên bản ghi giọng người thật (khi từ có bản ghi), tiếp đến giọng Neural offline (Kokoro-82M nếu đã tải) và giọng tự nhiên của trình duyệt.</p>
            <p class="small" style="margin-top:10px"><a href="#/nguon">Nguồn và giấy phép</a></p></div>
          <div class="stack" data-speech>${speechBody(state)}</div>
        </section>

        ${examSettings(st)}
        ${dictSection(state)}
        ${mwSection(state)}
        ${dictationSection(state)}

        <section class="settings-section" id="giao-dien">
          <div><h2>Giao diện</h2><p class="muted">Mặc định là giao diện sáng, dễ tập trung khi học. Chuyển động luôn tôn trọng cài đặt giảm chuyển động của hệ điều hành và luôn tắt trong phòng thi.</p></div>
          <div class="stack">
            <div class="field"><span class="field__label" id="theme-label">Chế độ màu</span>
              <div class="segmented" role="group" aria-labelledby="theme-label">
                ${[['light', 'Sáng'], ['dark', 'Tối'], ['system', 'Theo hệ thống']].map(([v, l]) => html`<button type="button" id="theme-${v}" data-theme-set="${v}" aria-pressed="${st.theme === v}">${l}</button>`)}
              </div>
            </div>
            <div class="field"><span class="field__label" id="motion-label">Chuyển động</span>
              <div class="segmented" role="group" aria-labelledby="motion-label">
                ${[['full', 'Đầy đủ'], ['subtle', 'Nhẹ'], ['off', 'Tắt']].map(([v, l]) => html`<button type="button" id="motion-${v}" data-motion-set="${v}" aria-pressed="${(st.motion || 'full') === v}">${l}</button>`)}
              </div>
              <span class="field__hint">Đầy đủ: chuyển trang mượt, đếm số thống kê, lật thẻ nhẹ khi bấm chuột. Nhẹ: giữ phản hồi cơ bản, tắt đếm số và xếp tầng. Tắt: tĩnh hoàn toàn.</span>
            </div>
          </div>
        </section>

        ${TA.linhVatUI ? TA.linhVatUI.settingsSection(state) : ''}

        <section class="settings-section" id="noi-dung">
          <div><h2>Nội dung lớp</h2><p class="muted">Bài học và bài tập do bạn (hoặc agent) thêm vào thư mục <code>content/</code>, được đóng gói thành <code>data/content.js</code> và đồng bộ khi mở ứng dụng.</p></div>
          <div class="stack">
            ${content ? html`<div class="stat-row">
                <div class="stat"><span class="stat__label">Buổi có tài liệu</span><span class="stat__value">${content.sessions.length}</span></div>
                <div class="stat"><span class="stat__label">Đóng gói lúc</span><span class="stat__value" style="font-size:var(--fs-md)">${content.generatedAt ? U.fmtDateTime(content.generatedAt) || '—' : '—'}</span></div>
                <div class="stat"><span class="stat__label">Đồng bộ gần nhất</span><span class="stat__value" style="font-size:var(--fs-md)">${state.contentSync?.at ? U.fmtDateTime(state.contentSync.at) || 'chưa' : 'chưa'}</span></div>
              </div>
              <div class="row-wrap"><button type="button" class="btn" data-action="resync">${TA.icon('repeat')}Đồng bộ lại</button>
              ${state.contentIgnore.length ? html`<button type="button" class="btn btn--ghost" data-action="unignore">Khôi phục ${state.contentIgnore.length} mục đã xoá</button>` : ''}</div>`
            : TA.views.callout(html`Chưa tìm thấy <code>data/content.js</code>. Chạy <code>npm run build</code> (hoặc <code>node tools/content.mjs build</code>) sau khi thêm bài vào <code>content/sessions/</code>. Xem hướng dẫn trong <code>AGENTS.md</code>.`, { icon: 'info', tone: 'quiet' })}
          </div>
        </section>

        <section class="settings-section" id="tro-ly">
          <div><h2>Trợ lý AI</h2><p class="muted">Máy chủ MCP <code>nhip</code> giúp trợ lý AI thêm bài học: chạy trên máy này, không cần mạng, không có lệnh xoá, không ghi đè đáp án. Bấm <strong>Tự cài</strong> một lần là xong.</p></div>
          <div class="stack">${aiSetup()}<div data-sw-ai-slot></div></div>
        </section>

        <section class="settings-section" id="noi-viet">
          <div><h2>Nói &amp; Viết</h2><p class="muted">Bộ máy TOEIC Speaking &amp; Writing chạy cục bộ khi mở bằng biểu tượng <strong>Nhịp TOEIC</strong>: mô hình nghe bài nói (Whisper), nơi lưu dữ liệu, mở thư mục và tuỳ chọn chấm qua Claude API (ẩn mặc định).</p></div>
          <div class="stack" data-sw-settings-slot>${TA.sw && TA.sw.enabled ? html`<p class="small muted">Đang kiểm tra cấu hình Nói &amp; Viết…</p>` : html`<p class="small muted">Mở bằng biểu tượng <strong>Nhịp TOEIC</strong> để quản lý dữ liệu và cài đặt Nói &amp; Viết.</p>`}</div>
        </section>

        <section class="settings-section" id="du-lieu">
          <div><h2>Dữ liệu</h2>${TA.storage.mode === 'server'
            ? html`<p class="muted">Dữ liệu học nằm trong tệp <code>du-lieu/nhip.db</code> (SQLite) trên máy này, không phụ thuộc trình duyệt. Máy chủ Nhịp tự sao lưu mỗi ngày vào <code>du-lieu/sao-luu/</code> (giữ 14 bản). Chép cả thư mục <code>du-lieu/</code> là mang được sang máy khác.</p>`
            : html`<p class="muted">Dữ liệu nằm trong trình duyệt trên máy này (mở bằng nhấp đúp). Xuất sao lưu định kỳ để không mất khi xoá lịch sử duyệt web hoặc đổi máy.</p>
              <p class="small muted"><strong>Nên mở bằng biểu tượng Nhịp TOEIC</strong> (lối tắt trên Desktop, Start Menu; trên Mac trong Launchpad): dữ liệu lưu vào tệp SQLite trên máy, không giới hạn dung lượng, tự sao lưu hằng ngày, và trợ lý AI đọc được lỗi sai để soạn bài luyện. Chuyển dữ liệu: bấm <strong>Xuất sao lưu</strong> ở đây (tích "Kèm tệp đính kèm"), mở Nhịp bằng biểu tượng Nhịp TOEIC, vào Cài đặt → Dữ liệu → <strong>Khôi phục từ tệp</strong>.</p>`}</div>
          <div class="stack">
            <div class="stat-row">
              <div class="stat"><span class="stat__label">Dữ liệu học</span><span class="stat__value" style="font-size:var(--fs-xl)">${U.fmtBytes(bytes)}</span><span class="stat__delta">${TA.storage.mode === 'server' ? 'SQLite, không giới hạn' : 'trên khoảng 5 MB (localStorage)'}</span></div>
              <div class="stat"><span class="stat__label">Tệp đính kèm</span><span class="stat__value" style="font-size:var(--fs-xl)">${U.fmtBytes(fileBytes)}</span><span class="stat__delta">${fileList.length} tệp${wordImages ? `, ${wordImages} ảnh từ vựng` : ''} (${TA.storage.mode === 'server' ? 'du-lieu/tep/' : 'IndexedDB'})</span></div>
              <div class="stat"><span class="stat__label">Sao lưu gần nhất</span><span class="stat__value" style="font-size:var(--fs-md)" data-last-backup>${lastBackup}</span></div>
            </div>
            <p class="small muted" data-storage-info aria-live="polite"${attr('hidden', TA.storage.mode === 'server')}>${TA.storage.mode === 'server' ? '' : 'Đang kiểm tra bộ nhớ trình duyệt…'}</p>
            <div class="row-wrap">
              <button type="button" class="btn btn--primary" data-action="export">${TA.icon('download')}Xuất sao lưu</button>
              <label class="check"><input type="checkbox" data-with-files> <span>Kèm tệp đính kèm và ảnh từ vựng <span class="small muted">(không gồm video và tệp lớn)</span></span></label>
            </div>
            ${TA.storage.mode === 'server' ? html`<p class="small muted">Tệp sao lưu (.json) gồm từ vựng, buổi học, bài tập, chép chính tả, ghi chép, cài đặt và nhật ký ôn; không gồm bài Nói &amp; Viết (bài làm, bản ghi âm, bài viết). Muốn giữ cả những thứ đó, hãy chép cả thư mục <code>du-lieu/</code>.</p>` : ''}
            <div class="row-wrap">
              <label class="btn">${TA.icon('upload')}Khôi phục từ tệp…<input type="file" accept="application/json,.json" class="sr-only" data-import></label>
            </div>
            <div class="cloud-backup-box card card--flat card--pad-sm stack" data-cloud-backup>
              ${cloudBackupBody()}
            </div>
            ${TA.storage.mode === 'server' ? html`<div data-old-packs></div>` : ''}
            ${TA.exit && TA.exit.available() ? html`<div class="row-wrap"><button type="button" class="btn" data-exit-open>${TA.icon('power')}Thoát Nhịp</button><span class="small muted">Sao lưu rồi mới tắt Nhịp.</span></div>` : ''}
            <hr style="margin:6px 0">
            <div class="row-wrap">
              ${TA.seed.hasSample(state)
                ? html`<button type="button" class="btn" data-action="remove-sample">${TA.icon('x')}Xoá dữ liệu mẫu</button>`
                : html`<button type="button" class="btn" data-action="load-sample">${TA.icon('spark')}Tải dữ liệu mẫu</button>`}
              <button type="button" class="btn btn--danger" data-action="reset">${TA.icon('trash')}${TA.storage.mode === 'server' ? 'Xoá dữ liệu…' : 'Xoá toàn bộ dữ liệu'}</button>
            </div>
          </div>
        </section>

        <section class="settings-section" id="phien-ban">
          <div><h2>Phiên bản</h2><p class="muted">Khi báo lỗi, gửi kèm dòng này. Không có dữ liệu học trong đó.</p></div>
          <div class="row-wrap"><code data-version-info>${versionInfo()}</code>
            <button type="button" class="btn btn--sm" data-copy-version>${TA.icon('copy')}Sao chép</button></div>
        </section>`;
    },
    mount(root, ctx) {
      const updateAiSlot = () => {
        const slot = root.querySelector('[data-ai-slot]');
        if (slot && slot.isConnected) slot.innerHTML = String(aiAuto());
      };
      if (TA.storage.mode === 'server' && !aiRows && !aiBusy) loadAiRows(updateAiSlot);
      if (TA.sw && TA.sw.enabled && TA.swGrade && typeof TA.swGrade.mountSwSettings === 'function') {
        TA.swGrade.mountSwSettings(root.querySelector('[data-sw-ai-slot]'), root.querySelector('[data-sw-settings-slot]'), ctx);
      }
      if (TA.alarm) TA.alarm.mount(root, ctx);
      ctx.on('click', '[data-ai-refresh]', () => { aiRows = null; updateAiSlot(); loadAiRows(updateAiSlot); });
      ctx.on('click', '[data-ai-apply]', async (e, b) => {
        b.disabled = true;
        await loadAiRows(updateAiSlot, 'POST');
        const bad = (aiRows || []).filter((x) => x.status === 'error');
        TA.ui.toast(bad.length ? `Chưa cài được: ${bad.map((x) => x.label).join(', ')}` : 'Đã cài máy chủ nhip cho trợ lý AI', { type: bad.length ? 'error' : 'ok', timeout: 6000 });
      });
      ctx.on('click', '[data-copy-version]', async () => {
        try { await navigator.clipboard.writeText(versionInfo()); TA.ui.toast('Đã sao chép'); }
        catch { TA.ui.toast('Không sao chép được: bôi đen dòng phiên bản rồi nhấn Ctrl C', { type: 'error' }); }
      });
      ctx.on('click', '[data-copy-snippet]', async (e, b) => {
        const pre = root.querySelector(`[data-snippet="${b.dataset.copySnippet}"]`);
        try { await navigator.clipboard.writeText(pre.textContent); TA.ui.toast('Đã sao chép'); }
        catch { TA.ui.toast('Không sao chép được: bôi đen đoạn cấu hình rồi nhấn Ctrl C', { type: 'error' }); }
      });
      // Bộ nhớ trình duyệt: tổng dung lượng, hạn mức và trạng thái "lưu lâu dài" (đọc bất đồng bộ sau khi vẽ)
      const info = root.querySelector('[data-storage-info]');
      const showStorage = async (ask = false) => {
        const [est, keep] = await Promise.all([TA.storage.estimate(), TA.storage.persistence({ ask })]);
        if (!info.isConnected) return;
        // estimate() của Chrome tính IndexedDB, bộ nhớ đệm…, không tính localStorage (dữ liệu học ở ô bên trên)
        const usage = est ? `Bộ nhớ lớn của trình duyệt (IndexedDB, nơi chứa tệp đính kèm): đang dùng ${U.fmtBytes(est.usage)}${est.quota ? ` trên hạn mức ${U.fmtBytes(est.quota)}` : ''}. ` : '';
        info.innerHTML = String(keep === 'granted'
          ? html`${usage}Lưu lâu dài: <strong>đã bật</strong>, trình duyệt không tự xoá dữ liệu khi máy thiếu dung lượng.`
          : keep === 'denied'
            ? html`${usage}Lưu lâu dài: <strong>chưa bật</strong>, trình duyệt có thể xoá dữ liệu khi máy thiếu dung lượng.${location.protocol === 'file:' ? ' Mở bằng tệp (file://) thì Chrome, Edge gần như không cho bật: xuất sao lưu định kỳ là cách giữ dữ liệu chắc nhất.' : ''} <button type="button" class="link-btn" data-action="persist">Xin giữ lâu dài</button>`
            : html`${usage}Trình duyệt này không cho biết hạn mức và chế độ lưu lâu dài (thường gặp khi mở bằng tệp). Hãy xuất sao lưu định kỳ.`);
        const btn = info.querySelector('[data-action="persist"]');
        if (btn) {
          btn.addEventListener('click', async () => {
            await showStorage(true);
            TA.ui.toast((await TA.storage.persistence()) === 'granted' ? 'Đã bật lưu lâu dài' : 'Trình duyệt chưa cho bật lưu lâu dài. Hãy xuất sao lưu định kỳ.', { type: 'info' });
          });
        }
      };
      if (info && TA.storage.mode === 'server') {
        // Sao lưu tự động hỏng (ổ đầy, tệp bị giữ, đường dẫn quá dài): nói ra thay vì hứa một bản sao lưu không có
        fetch('/api/backup', { credentials: 'same-origin' })
          .then((r) => r.json())
          .then((j) => {
            if (!info.isConnected || !j || !j.error || !j.error.message) return;
            info.textContent = `Chưa sao lưu tự động được: ${j.error.message} Dữ liệu học vẫn được lưu trong du-lieu/nhip.db nhưng chưa có bản dự phòng; hãy bấm “Xuất sao lưu” để giữ một bản.`;
            info.hidden = false;
          })
          .catch(() => { /* máy chủ cũ chưa có GET /api/backup: để ẩn */ });
      } else if (info) showStorage();

      // Lưu kiểu quiet để chữ gõ dở ở một mục không mất khi lưu mục khác, đổi màu, hay cửa sổ khác sửa:
      // lưu kiểu quiet (không vẽ lại cả trang); ô nào khác giá trị đã vẽ thì còn "chưa lưu" và trang hỏi trước khi rời đi.
      const formsOf = () => [...root.querySelectorAll('form[data-form]')];
      const controlDirty = (el) => (el.tagName === 'SELECT' ? [...el.options].some((o) => o.selected !== o.defaultSelected)
        : el.type === 'checkbox' || el.type === 'radio' ? el.checked !== el.defaultChecked : el.value !== el.defaultValue);
      const dirtyForms = () => formsOf().filter((f) => [...f.elements].some((el) => el.name && !el.disabled && controlDirty(el)));
      const markClean = (form) => {
        for (const el of form.elements) {
          if (!el.name) continue;
          if (el.tagName === 'SELECT') for (const o of el.options) o.defaultSelected = o.selected;
          else if (el.type === 'checkbox' || el.type === 'radio') el.defaultChecked = el.checked;
          else el.defaultValue = el.value;
        }
      };
      if (typeof ctx.guard === 'function') {
        ctx.guard(() => (dirtyForms().length ? {
          title: 'Chưa lưu cài đặt',
          message: 'Bạn đang gõ dở ở Cài đặt và chưa bấm Lưu. Rời trang thì chữ này mất.',
          confirmLabel: 'Rời trang',
        } : false), { keepDom: true });
      }
      if (typeof window.addEventListener === 'function') {
        const onBeforeUnload = (e) => { if (dirtyForms().length) e.preventDefault(); };
        window.addEventListener('beforeunload', onBeforeUnload);
        ctx.cleanup(() => window.removeEventListener('beforeunload', onBeforeUnload));
      }

      // Ngày thi đã qua: chỉ nhắc, vẫn cho lưu (sau ngày thi người học còn lưu tên, điểm trong cùng khung)
      const examInput = root.querySelector('[data-form="profile"] [name="examDate"]');
      const examPast = root.querySelector('[data-exam-past]');
      if (examInput && examPast) {
        examInput.addEventListener('input', () => { examPast.hidden = !(U.isISODate(examInput.value) && examInput.value < U.todayISO()); });
      }
      const saveForm = (name, fn, extra) => {
        const form = root.querySelector(`[data-form="${name}"]`);
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          if (!TA.ui.validate(form, extra)) return;
          const v = TA.ui.formValues(form);
          TA.store.update((s) => fn(s, v), { quiet: true });
          markClean(form);
          TA.ui.toast('Đã lưu cài đặt');
        });
      };
      // onboarded: đã tự đặt mục tiêu → trang chủ thôi hiện lời chào
      saveForm('profile', (s, v) => Object.assign(s.settings, {
        name: v.name,
        examDate: v.examDate,
        targetScore: v.targetScore,
        baselineScore: v.baselineScore,
        targetSpeaking: v.targetSpeaking ?? 140,
        targetWriting: v.targetWriting ?? 140,
        onboarded: true,
      }));
      saveForm('weekly', (s, v) => Object.assign(s.settings.weeklyGoals, {
        reviews: v.reviews ?? 0, newWords: v.newWords ?? 0, exercises: v.exercises ?? 0,
      }));
      saveForm('habit', (s, v) => Object.assign(s.settings, {
        habit: {
          cue: String(v.cue || '').trim().slice(0, 160),
          action: String(v.action || '').trim().slice(0, 160),
          minMinutes: [5, 10, 15].includes(Number(v.minMinutes)) ? Number(v.minMinutes) : 5,
          reason: String(v.reason || '').trim().slice(0, 200),
        },
        onboarded: true,
      }));
      saveForm('review', (s, v) => {
        const toFsrs = v.srsAlgorithm === 'fsrs' && s.settings.srsAlgorithm !== 'fsrs';
        Object.assign(s.settings, {
          dailyNewLimit: v.dailyNewLimit ?? 15, dailyReviewLimit: v.dailyReviewLimit ?? 200,
          srsAlgorithm: v.srsAlgorithm === 'sm2' ? 'sm2' : 'fsrs',
          gradeButtons: Number(v.gradeButtons) === 4 ? 4 : 2,
          extraCard: v.extraCard || 'none',
        });
        s.settings.fsrs = { ...s.settings.fsrs, retention: Number(v.retention) || 0.9 };
        // Quay lại FSRS: thẻ chưa có trạng thái nhớ được tính từ nhật ký ôn (ngày đến hạn giữ nguyên)
        if (toFsrs && TA.fsrs) TA.fsrs.convertAll(s);
        // Đã xem và chỉnh phần ôn tập: không cần thông báo chuyển sang FSRS nữa
        s.settings.notices = (s.settings.notices || []).filter((x) => x !== 'fsrs');
      });

      // Phát âm: đổi là lưu ngay (không vẽ lại cả trang, giữ ô đang gõ ở phần khác); chỉ vẽ lại khối này
      const speechBox = root.querySelector('[data-speech]');
      const redrawSpeech = () => {
        if (!speechBox || !speechBox.isConnected) return;
        const key = TA.router.focusKey(document.activeElement, speechBox);
        speechBox.innerHTML = String(speechBody(TA.store.get()));
        const back = TA.router.findByKey(key, speechBox);
        if (back) back.focus({ preventScroll: true });
      };
      const setSpeech = (fn) => {
        TA.store.update((s) => { fn(s.settings.speech); }, { quiet: true });
        redrawSpeech();
      };
      let alive = true;
      let ttsPollTimer = null;
      const stopTtsPoll = () => { if (ttsPollTimer) { clearTimeout(ttsPollTimer); ttsPollTimer = null; } };
      ctx.cleanup(() => { alive = false; stopTtsPoll(); });
      const loadNeural = async ({ force = false } = {}) => {
        if (!alive || TA.storage.mode !== 'server' || !TA.speech || typeof TA.speech.neuralStatus !== 'function') return;
        neuralState.loading = true;
        if (!neuralState.loaded) redrawSpeech();
        const info = await TA.speech.neuralStatus({ force });
        if (!alive) return;
        neuralState.info = info;
        neuralState.loading = false;
        neuralState.loaded = true;
        redrawSpeech();
        stopTtsPoll();
        if (info && info.state === 'downloading') {
          ttsPollTimer = setTimeout(() => { if (alive) loadNeural({ force: true }); }, 800);
        }
      };
      if (TA.storage.mode === 'server') loadNeural();

      ctx.on('click', '[data-speech-accent]', (e, b) => setSpeech((sp) => { sp.accent = b.dataset.speechAccent; }));
      ctx.on('click', '[data-speech-speed]', (e, b) => setSpeech((sp) => { sp.speed = Number(b.dataset.speechSpeed); }));
      ctx.on('click', '[data-speech-slow]', (e, b) => setSpeech((sp) => { sp.slowSpeed = Number(b.dataset.speechSlow); sp.slowPicked = true; }));
      ctx.on('change', '[data-voice]', (e, el) => setSpeech((sp) => { sp.voices = { ...sp.voices, [el.dataset.voice]: el.value || null }; }));
      ctx.on('change', '[data-neural-voice]', (e, el) => setSpeech((sp) => { sp.neuralVoices = { ...(sp.neuralVoices || { us: 'af_heart', uk: 'bf_emma' }), [el.dataset.neuralVoice]: el.value }; }));
      ctx.on('change', '[data-speech-opt]', (e, el) => setSpeech((sp) => { sp[el.dataset.speechOpt] = el.checked; }));
      ctx.on('change', '[data-tts-variant]', (e, el) => { neuralState.variant = ['q8f16', 'fp16', 'int8'].includes(el.value) ? el.value : 'q8f16'; });
      ctx.on('click', '[data-tts-download]', async () => {
        neuralState.error = '';
        try {
          const info = await TA.sw.ttsDownload(neuralState.variant);
          if (!alive) return;
          neuralState.info = info;
          TA.speech.resetNeuralCache?.();
          redrawSpeech();
          stopTtsPoll();
          ttsPollTimer = setTimeout(() => { if (alive) loadNeural({ force: true }); }, 600);
        } catch (err) {
          if (!alive) return;
          neuralState.error = (err && (err.userMessage || err.message)) || 'Không bắt đầu tải được.';
          redrawSpeech();
        }
      });
      ctx.on('click', '[data-tts-cancel]', async () => {
        try {
          const info = await TA.sw.ttsCancel();
          if (!alive) return;
          neuralState.info = info;
          stopTtsPoll();
          redrawSpeech();
        } catch (err) {
          if (!alive) return;
          TA.ui.toast((err && (err.userMessage || err.message)) || 'Không huỷ được.', { type: 'error' });
        }
      });
      ctx.on('click', '[data-tts-delete]', async () => {
        const ok = await TA.ui.confirm({ title: 'Xoá giọng đọc Kokoro?', message: 'Xoá tệp giọng đọc và âm thanh đã tạo trên máy. Có thể tải lại bất kỳ lúc nào.', confirmLabel: 'Xoá', danger: true });
        if (!alive || !ok) return;
        try {
          const info = await TA.sw.ttsDeleteModel();
          if (!alive) return;
          neuralState.info = info;
          TA.speech.resetNeuralCache?.();
          redrawSpeech();
          TA.ui.toast('Đã xoá model giọng đọc offline');
        } catch (err) {
          if (!alive) return;
          TA.ui.toast((err && (err.userMessage || err.message)) || 'Chưa xoá được.', { type: 'error' });
        }
      });
      ctx.on('click', '[data-tts-sample]', (e, b) => {
        const acc = b.dataset.ttsSample === 'uk' ? 'uk' : 'us';
        const sp = TA.store.get().settings.speech;
        const vid = acc === 'uk' ? (sp.neuralVoices?.uk || 'bf_emma') : (sp.neuralVoices?.us || 'af_heart');
        TA.ui.speak(TEST_SENTENCE, { accent: acc, kind: 'sentence', anchor: b, forceNeural: true, neuralVoice: vid });
      });
      ctx.on('click', '[data-voice-test]', (e, b) => TA.ui.speak(TEST_WORD, { accent: b.dataset.voiceTest, kind: 'word', anchor: b }));
      ctx.cleanup(TA.bus.on('speech:voices', redrawSpeech));

      // Từ điển: bật tắt là lưu ngay, không vẽ lại trang
      ctx.on('change', '[data-vu]', (e, el) => {
        const key = el.dataset.vu;
        if (el.type === 'checkbox') {
          // Ngân sách ngày thi lưu 'auto' | 'off', không phải đúng/sai
          saveLearn(root, { [key]: key === 'examBudgetMode' ? (el.checked ? 'auto' : 'off') : el.checked });
          return;
        }
        const n = el.value.trim() === '' ? NaN : Math.round(Number(el.value));
        const value = Number.isFinite(n) ? U.clamp(n, Number(el.min), Number(el.max)) : TA.srs.up(TA.store.get())[key];
        el.value = value;
        saveLearn(root, { [key]: value });
        TA.ui.toast('Đã lưu');
      });
      ctx.on('click', '[data-vu-days]', (e, b) => saveLearn(root, { vacationUntil: U.addDays(U.todayISO(), Number(b.dataset.vuDays) - 1) }));
      ctx.on('change', '[data-vu-date]', (e, el) => {
        const today = U.todayISO(), max = U.addDays(today, VACATION_MAX - 1);
        const v = U.isISODate(el.value) ? el.value : '';
        saveLearn(root, { vacationUntil: v && v >= today ? (v > max ? max : v) : '' });
      });
      ctx.on('click', '[data-vu-off]', () => saveLearn(root, { vacationUntil: '' }));
      ctx.on('click', '[data-vu-easy]', (e, b) => {
        const day = Number(b.dataset.vuEasy);
        const days = TA.srs.up(TA.store.get()).easyDays;
        saveLearn(root, { easyDays: days.includes(day) ? days.filter((d) => d !== day) : [...days, day] });
      });
      ctx.on('change', '[data-dict-opt]', (e, el) => TA.store.update((s) => {
        s.settings.dict = { ...(s.settings.dict || {}), [el.dataset.dictOpt]: el.checked };
      }, { quiet: true }));
      ctx.on('change', '[data-dict-fill]', (e, el) => TA.store.update((s) => {
        s.settings.dict = { ...(s.settings.dict || {}), fillMode: el.value === 'en' ? 'en' : 'vi' };
      }, { quiet: true }));
      // Chép chính tả: cho phép nhúng YouTube (chỉ lưu khi bật), lưu ngay, không vẽ lại trang
      ctx.on('change', '[data-dictation-opt="youtubeConsent"]', (e, el) => TA.store.update((s) => {
        const dc = { ...(s.settings.dictation || {}) };
        if (el.checked) dc.youtubeConsent = true; else delete dc.youtubeConsent;
        s.settings.dictation = dc;
      }, { quiet: true }));

      // Lịch lớp
      const sch = root.querySelector('[data-form="schedule"]');
      const preview = root.querySelector('[data-schedule-preview]');
      const selectedDays = () => [...sch.querySelectorAll('[data-day][aria-pressed="true"]')].map((b) => Number(b.dataset.day));
      const updatePreview = () => {
        const days = selectedDays();
        const weeks = Number(sch.weeks.value) || 0;
        const start = sch.start.value;
        if (!days.length || !weeks || !U.isISODate(start)) { preview.textContent = 'Chọn ngày học trong tuần.'; return; }
        const taken = new Set(ctx.state.sessions.map((s) => s.date));
        let n = 0;
        for (let i = 0; i < weeks * 7; i++) { const d = U.addDays(start, i); if (days.includes(U.dow(d)) && !taken.has(d)) n++; }
        preview.textContent = `Sẽ tạo ${n} buổi học, đến ${U.fmtDate(U.addDays(start, weeks * 7 - 1), 'numeric')}.`;
      };
      sch.addEventListener('click', (e) => {
        const b = e.target.closest('[data-day]');
        if (!b) return;
        b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
        updatePreview();
      });
      sch.addEventListener('input', updatePreview);
      updatePreview();
      sch.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!TA.ui.validate(sch)) return;
        const days = selectedDays();
        if (!days.length) { TA.ui.toast('Hãy chọn ít nhất một ngày học', { type: 'error' }); return; }
        const v = TA.ui.formValues(sch);
        let created = [];
        TA.store.update((s) => {
          s.settings.classDays = days;
          s.settings.classTime = v.classTime;
          s.settings.onboarded = true;
          created = TA.sessions.generateSchedule(s, { start: v.start, weeks: v.weeks, days, time: v.classTime });
        }, { quiet: true });
        markClean(sch);
        updatePreview();
        TA.ui.toast(created.length ? `Đã tạo ${created.length} buổi học` : 'Không có buổi mới (các ngày đã có buổi học)', {
          type: created.length ? 'ok' : 'info',
          action: created.length ? { label: 'Xem lịch', run: () => ctx.navigate(`/calendar?d=${created[0].date}`) } : null,
        });
      });

      ctx.on('click', '[data-theme-set]', (e, b) => {
        TA.store.update((s) => { s.settings.theme = b.dataset.themeSet; }, { quiet: true });
        root.querySelectorAll('[data-theme-set]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        applyTheme(b.dataset.themeSet);
      });
      ctx.on('click', '[data-motion-set]', (e, b) => {
        const mode = b.dataset.motionSet;
        if (!['full', 'subtle', 'off'].includes(mode)) return;
        TA.store.update((s) => { s.settings.motion = mode; }, { quiet: true });
        root.querySelectorAll('[data-motion-set]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        if (TA.motion && typeof TA.motion.apply === 'function') TA.motion.apply(mode);
      });

      if (TA.linhVatUI) TA.linhVatUI.mountSettings(root, ctx);
      ctx.on('click', '[data-action="resync"]', () => {
        let r;
        TA.store.update((s) => { r = TA.content.sync(s, window.TA_CONTENT, { force: true }); });
        TA.ui.toast(TA.content.summarize(r) || 'Nội dung đã khớp, không có gì mới');
      });
      ctx.on('click', '[data-action="unignore"]', () => {
        TA.store.update((s) => { s.contentIgnore = []; TA.content.sync(s, window.TA_CONTENT, { force: true }); });
        TA.ui.toast('Đã khôi phục nội dung lớp');
      });

      ctx.on('click', '[data-action="export"]', async () => {
        try {
          const out = await TA.backup.exportData({
            includeFiles: root.querySelector('[data-with-files]').checked,
            // Có tệp không vào được bản sao lưu (video, tệp lớn): nói rõ tệp nào và cách giữ riêng để người học quyết định
            confirmSkipped: (skipped) => TA.ui.confirm({
              title: 'Một số tệp không vào bản sao lưu',
              message: TA.backup.skippedMessage(skipped),
              confirmLabel: 'Vẫn xuất',
            }),
          });
          if (!out) return; // người học huỷ ở hộp xác nhận: chưa xuất gì
          // Cập nhật tại chỗ, không vẽ lại trang (giữ ô hồ sơ chưa lưu)
          const at = TA.store.get().settings.lastBackupAt;
          const el = root.querySelector('[data-last-backup]');
          if (el && at) el.textContent = U.fmtDateTime(at);
          const n = (out.filesSkipped || []).length;
          TA.ui.toast(n ? `Đã xuất tệp sao lưu, không kèm ${n} tệp` : 'Đã xuất tệp sao lưu');
        } catch (err) {
          TA.ui.toast(`Không xuất được sao lưu: ${err.message}`, { type: 'error', timeout: 6000 });
        }
      });

      // Sao lưu vào thư mục đồng bộ (chỉ vẽ lại khối [data-cloud-backup], giữ nguyên ô nhập ở các mục khác)
      const cloudBox = root.querySelector('[data-cloud-backup]');
      const redrawCloud = () => {
        if (!cloudBox || !cloudBox.isConnected) return;
        const key = TA.router.focusKey(document.activeElement, cloudBox);
        cloudBox.innerHTML = String(cloudBackupBody());
        const back = TA.router.findByKey(key, cloudBox);
        if (back) back.focus({ preventScroll: true });
      };
      const loadCloudSync = async () => {
        cloudSync.loading = true;
        if (!cloudSync.loaded) redrawCloud();
        try {
          const r = await fetch('/api/backup-sync', { credentials: 'same-origin' });
          const j = await r.json().catch(() => null);
          if (r.ok && j && j.config) {
            cloudSync.config = j.config;
            cloudSync.suggestions = Array.isArray(j.suggestions) ? j.suggestions : [];
            if (cloudSync.dirDraft === null) cloudSync.dirDraft = j.config.dir || '';
            if (cloudSync.autoDraft === null) cloudSync.autoDraft = !!j.config.autoDaily;
            cloudSync.error = '';
          } else {
            cloudSync.error = (j && j.error) || 'Không đọc được cấu hình sao lưu đồng bộ.';
          }
        } catch {
          cloudSync.error = 'Không kết nối được với máy chủ Nhịp.';
        }
        cloudSync.loading = false;
        cloudSync.loaded = true;
        redrawCloud();
      };
      const newsStatusBodyEl = root.querySelector('[data-news-status-body]');
      const loadNewsStatus = async () => {
        if (!newsStatusBodyEl) return;
        newsStatusState.loading = true;
        newsStatusState.error = '';
        if (newsStatusBodyEl.isConnected) newsStatusBodyEl.innerHTML = String(newsStatusBody());
        try {
          const r = await fetch('/api/news/status', { credentials: 'same-origin' });
          const j = await r.json().catch(() => null);
          if (r.ok && j && typeof j === 'object') {
            newsStatusState.data = j;
            newsStatusState.loaded = true;
          } else {
            newsStatusState.error = 'Không đọc được trạng thái nguồn báo.';
          }
        } catch {
          newsStatusState.error = 'Không kết nối được máy chủ để kiểm tra nguồn báo.';
        } finally {
          newsStatusState.loading = false;
          if (newsStatusBodyEl.isConnected) newsStatusBodyEl.innerHTML = String(newsStatusBody());
        }
      };
      if (TA.storage.mode === 'server') { loadCloudSync(); loadNewsStatus(); }

      ctx.on('input', '[data-cloud-dir]', (e, el) => { cloudSync.dirDraft = el.value; });
      ctx.on('change', '[data-cloud-auto]', (e, el) => { cloudSync.autoDraft = el.checked; });
      ctx.on('click', '[data-cloud-suggest]', (e, b) => {
        const val = b.dataset.cloudSuggest || '';
        cloudSync.dirDraft = val;
        cloudSync.error = '';
        const input = cloudBox && cloudBox.querySelector('[data-cloud-dir]');
        if (input) {
          input.value = val;
          input.focus({ preventScroll: true });
        }
      });
      ctx.on('click', '[data-cloud-save]', async () => {
        const input = cloudBox && cloudBox.querySelector('[data-cloud-dir]');
        const autoEl = cloudBox && cloudBox.querySelector('[data-cloud-auto]');
        const dir = input ? input.value : (cloudSync.dirDraft ?? '');
        const autoDaily = autoEl ? autoEl.checked : !!cloudSync.autoDraft;
        cloudSync.dirDraft = dir;
        cloudSync.autoDraft = autoDaily;
        cloudSync.saving = true;
        cloudSync.error = '';
        redrawCloud();
        try {
          const r = await fetch('/api/backup-sync', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'X-Nhip': '1', 'Content-Type': 'application/json' },
            body: JSON.stringify({ dir, autoDaily }),
          });
          const j = await r.json().catch(() => null);
          if (r.ok && j && j.config) {
            cloudSync.config = j.config;
            cloudSync.suggestions = Array.isArray(j.suggestions) ? j.suggestions : cloudSync.suggestions;
            cloudSync.dirDraft = j.config.dir || '';
            cloudSync.autoDraft = !!j.config.autoDaily;
            cloudSync.note = j.config.dir ? 'Đã lưu thư mục sao lưu đồng bộ.' : 'Đã tắt sao lưu vào thư mục đồng bộ.';
            TA.ui.toast(cloudSync.note);
          } else {
            cloudSync.error = (j && j.error) || 'Không lưu được thư mục sao lưu.';
            TA.ui.toast(cloudSync.error, { type: 'error', timeout: 6000 });
          }
        } catch {
          cloudSync.error = 'Không kết nối được với máy chủ Nhịp.';
          TA.ui.toast(cloudSync.error, { type: 'error', timeout: 6000 });
        }
        cloudSync.saving = false;
        redrawCloud();
      });
      ctx.on('click', '[data-cloud-run]', async () => {
        cloudSync.running = true;
        cloudSync.error = '';
        redrawCloud();
        try {
          const r = await fetch('/api/backup-sync/run', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'X-Nhip': '1', 'Content-Type': 'application/json' },
            body: JSON.stringify({ force: true }),
          });
          const j = await r.json().catch(() => null);
          if (j && j.config) cloudSync.config = j.config;
          if (r.ok && j && j.ok) {
            cloudSync.note = j.skipped
              ? 'Bản sao lưu hôm nay đã có sẵn.'
              : `Đã sao lưu ${(j.files || []).length} tệp vào thư mục đồng bộ.`;
            TA.ui.toast(cloudSync.note);
          } else {
            cloudSync.error = (j && j.error) || 'Không sao lưu được vào thư mục đồng bộ.';
            TA.ui.toast(cloudSync.error, { type: 'error', timeout: 6000 });
          }
        } catch {
          cloudSync.error = 'Không kết nối được với máy chủ Nhịp.';
          TA.ui.toast(cloudSync.error, { type: 'error', timeout: 6000 });
        }
        cloudSync.running = false;
        redrawCloud();
      });

      const runFileDirBackup = async (pickNew) => {
        try {
          const handle = pickNew || !pickedDirHandle
            ? await window.showDirectoryPicker({ mode: 'readwrite' })
            : pickedDirHandle;
          const includeFiles = !!root.querySelector('[data-with-files]')?.checked;
          const out = await TA.backup.saveToDirectoryHandle(handle, {
            includeFiles,
            confirmSkipped: (skipped) => TA.ui.confirm({
              title: 'Một số tệp không vào bản sao lưu',
              message: TA.backup.skippedMessage(skipped),
              confirmLabel: 'Vẫn lưu',
            }),
          });
          if (!out) return;
          pickedDirHandle = handle;
          fileModeError = '';
          const at = TA.store.get().settings.lastBackupAt;
          const el = root.querySelector('[data-last-backup]');
          if (el && at) el.textContent = fmtSyncTime(at);
          fileModeStatus = `Đã lưu ${out.filename} vào thư mục “${handle.name}” (${fmtSyncTime(at)}).`;
          redrawCloud();
          TA.ui.toast(`Đã sao lưu vào thư mục “${handle.name}”`);
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          fileModeError = `Không lưu được vào thư mục: ${err.message}`;
          redrawCloud();
          TA.ui.toast(fileModeError, { type: 'error', timeout: 6000 });
        }
      };
      ctx.on('click', '[data-cloud-pick]', () => runFileDirBackup(true));
      ctx.on('click', '[data-cloud-repick]', () => runFileDirBackup(false));
      root.querySelector('[data-import]').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        try {
          const parsed = await TA.backup.parse(file);
          const s = parsed.summary;
          const notes = await restoreNotes(parsed);
          const ok = await TA.ui.confirm({
            title: 'Khôi phục từ bản sao lưu?',
            message: [TA.backup.restoreMessage(s), TA.storage.mode === 'server' ? 'Nhịp tự giữ một bản sao dữ liệu hiện tại trước khi thay.' : 'Muốn giữ dữ liệu hiện tại thì bấm Huỷ rồi xuất sao lưu trước.', ...notes].join(' '),
            confirmLabel: 'Khôi phục', danger: true,
          });
          if (!ok) return;
          await TA.backup.restore(parsed);
          TA.ui.toast('Đã khôi phục dữ liệu');
        } catch (err) {
          TA.ui.toast((err && (err.userMessage || err.message)) || 'Chưa khôi phục được.', { type: 'error', timeout: 8000 });
        }
      });
      // Bản cũ giữ lại sau mỗi lần cập nhật gói
      const oldBox = root.querySelector('[data-old-packs]');
      let oldRows = [];
      const paintOld = (rows) => {
        oldRows = rows || [];
        if (!oldBox) return;
        const sum = oldRows.reduce((n, x) => n + x.bytes, 0);
        oldBox.innerHTML = String(oldRows.length ? html`<details class="card card--flat card--pad-sm"><summary><strong>Bản cũ của gói đề, gói sách</strong>: ${oldRows.length} bản, ${U.fmtBytes(sum)}</summary>
          <p class="small muted" style="margin:8px 0">Nhịp cất lại bản cũ mỗi khi bạn cập nhật gói. Bản đang dùng không nằm ở đây.</p>
          <ul class="stack-sm" style="list-style:none;margin:0;padding:0">${oldRows.map((x, i) => html`<li class="row-wrap"><span class="small" style="flex:1">${x.title}, cất ngày ${U.fmtDate(U.toISO(new Date(x.at)), 'numeric')}, ${U.fmtBytes(x.bytes)}</span><button type="button" class="btn btn--sm btn--danger" data-old-pack="${i}" aria-label="Xoá bản cũ ${x.title}">Xoá</button></li>`)}</ul></details>` : '');
      };
      if (oldBox && TA.packs) TA.packs.oldList().then((rows) => { if (oldBox.isConnected) paintOld(rows); }, () => {});
      ctx.on('click', '[data-old-pack]', async (e, b) => {
        const rows = await TA.packs.removeOld(oldRows[Number(b.dataset.oldPack)]);
        if (rows) { paintOld(rows); const d = oldBox.querySelector('details'); if (d) { d.open = true; d.querySelector('button, summary').focus(); } }
      });
      ctx.on('click', '[data-action="load-sample"]', async () => {
        const hasData = ctx.state.sessions.length || ctx.state.vocab.length || ctx.state.exercises.length;
        if (hasData) {
          const ok = await TA.ui.confirm({ title: 'Thay dữ liệu hiện tại bằng dữ liệu mẫu?', message: `${countText(ctx.state)} hiện có sẽ bị thay bằng dữ liệu mẫu. Hồ sơ và cài đặt của bạn được giữ. Hãy xuất sao lưu trước nếu cần.`, confirmLabel: 'Thay bằng dữ liệu mẫu', danger: true });
          if (!ok) return;
        }
        TA.seed.load();
        TA.ui.toast('Đã tải dữ liệu mẫu');
      });
      ctx.on('click', '[data-action="remove-sample"]', async () => {
        const st = TA.store.get(), mau = (l) => (l || []).filter((x) => x.sample);
        const ok = await TA.ui.confirm({ title: 'Xoá dữ liệu mẫu?', message: `Xoá ${countText({ sessions: mau(st.sessions), vocab: mau(st.vocab), exercises: mau(st.exercises) })} mẫu, cùng các cài đặt mẫu bạn chưa sửa (điểm đầu vào, ngày thi, lịch lớp). Dữ liệu bạn tự nhập được giữ nguyên.`, confirmLabel: 'Xoá dữ liệu mẫu', danger: true });
        if (!ok) return;
        TA.store.update((s) => TA.seed.removeSample(s));
        TA.ui.toast('Đã xoá dữ liệu mẫu');
      });

      // Thi thử: chế độ mặc định, điểm ước tính, bảng quy đổi (TA.toeic.SCALE_TABLES)
      saveForm('exam', (s, v) => {
        s.settings.exam = { ...s.settings.exam, strict: !!v.strict, showEstimate: !!v.showEstimate, scaleTable: v.scaleTable || 'pltmax-2024' };
      });
      // Xoá dữ liệu theo nơi lưu; trên máy chủ xoá gọn trong POST /api/reset (tự sao lưu trước nếu chưa tick).
      ctx.on('click', '[data-action="reset"]', async () => {
        const server = TA.storage.mode === 'server';
        const ok = await TA.ui.confirm(server ? {
          title: 'Xoá dữ liệu học trên máy này?',
          message: `${countText(TA.store.get())}, cùng tiến độ ôn, tệp đính kèm và ảnh từ vựng trên máy này sẽ bị xoá. Hồ sơ và cài đặt về mặc định. Không hoàn tác được trong ứng dụng.`,
          choices: [
            { name: 'sw', label: 'Xoá cả bài Nói & Viết', hint: 'Bản ghi âm, bài viết, điểm và đề bạn tự thêm (du-lieu/noi-viet/). Cấu hình và model giữ nguyên; đề mẫu được cài lại.' },
            { name: 'books', label: 'Xoá cả sách Từ điển Hình ảnh đã nhập', hint: 'Ảnh trang sách và danh sách từ của các gói sách (tai-lieu/visual-toeic), kể cả các bản sách cũ Nhịp giữ lại sau mỗi lần nhập. Muốn dùng lại thì nhập lại tệp gói sách.' },
            { name: 'content', label: 'Xoá cả bài học và bộ đề đã thêm', hint: 'Bài học, bộ đề đã nhập và tệp gốc của chúng (content/sessions/, tai-lieu/). Muốn dùng lại thì nhập lại tệp gói đề.' },
            { name: 'backups', label: 'Xoá cả bản sao lưu trên máy', hint: 'Các tệp trong du-lieu/sao-luu/. Không tick thì Nhịp giữ chúng và ghi thêm một bản dữ liệu học (không gồm tệp đính kèm) ngay trước khi xoá. Bản trong thư mục đồng bộ (OneDrive…) và tệp .json đã xuất không bị đụng tới.' },
          ],
          confirmLabel: 'Xoá', danger: true,
        } : {
          title: 'Xoá toàn bộ dữ liệu?',
          message: `${countText(TA.store.get())}, cùng tiến độ ôn và tệp đính kèm sẽ bị xoá vĩnh viễn khỏi trình duyệt này. Không thể hoàn tác.`,
          confirmLabel: 'Xoá tất cả', danger: true,
        });
        if (!ok) return;
        let out = null;
        try {
          if (!server) { try { await TA.storage.files.clear(); } catch { /* không có IndexedDB */ } }
          out = await TA.store.reset(server ? { sw: !!ok.sw, backups: !!ok.backups, books: !!ok.books, content: !!ok.content } : {});
        } catch (err) {
          TA.ui.toast(`Chưa xoá được: ${(err && (err.userMessage || err.message)) || 'lỗi không rõ'}`, { type: 'error', timeout: 8000 });
          return;
        }
        ctx.navigate('/');
        if (!server || !out) { TA.ui.toast('Đã xoá toàn bộ dữ liệu'); return; }
        const rm = out.removed || {};
        const parts = ['dữ liệu học và tệp đính kèm', rm.sw ? 'bài Nói & Viết' : '', rm.books ? 'sách Từ điển Hình ảnh' : '', rm.content ? 'bài học và bộ đề đã thêm' : '', rm.backups ? 'bản sao lưu trên máy' : ''].filter(Boolean);
        const kept = out.safetyBackup ? ` Bản dữ liệu học ngay trước khi xoá: ${out.safetyBackup}.` : '';
        const miss = (out.notRemoved || []).length ? ` Chưa xoá được (đang bị chương trình khác giữ): ${out.notRemoved.slice(0, 3).join(', ')}${out.notRemoved.length > 3 ? '…' : ''}.` : '';
        const msg = `Đã xoá ${parts.join(', ')}.${kept}${miss}`;
        // Sách, bài học đã nạp sẵn trong trang (data/content.js, catalog sách): tải lại để trang không còn hiện chúng
        if ((rm.books || rm.content) && !miss) {
          try { sessionStorage.setItem('nhip:flash', msg); } catch { /* chế độ riêng tư */ }
          location.reload();
          return;
        }
        TA.ui.toast(msg, { type: miss ? 'error' : undefined, timeout: kept || miss ? 9000 : undefined });
      });

    },
  });

  TA.theme = { apply: applyTheme };
})(window.TA);
