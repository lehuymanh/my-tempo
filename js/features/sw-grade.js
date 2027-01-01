/** Khối chấm điểm Nói & Viết dùng chung (Claude Code, MCP toeic-speaking, Claude API nếu bật) và cấu hình ở Cài đặt. */
(function (TA) {
  'use strict';

  const { html } = TA.h;

  const API_PREF_KEY = 'nhip-toeic:sw-api-grade';
  const PLANS = { pro: 'Pro', max: 'Max', team: 'Team', enterprise: 'Enterprise' };
  const SENT = {
    writing: 'đề bài, ảnh đề Câu 1–5 và bài viết của bạn',
    speaking: 'đề bài, ảnh đề và bằng chứng bài nói dạng chữ và số (bản chép lời, số đo trôi chảy, ngữ điệu, phát âm); bản ghi âm KHÔNG rời khỏi máy',
  };
  const DESKTOP_STATUS = { added: 'đã thêm', updated: 'đã cập nhật', unchanged: 'đã có sẵn' };
  const INSTALL_KIND = { installed: 'bản cài đặt', dev: 'bản phát triển (mã nguồn)' };

  function isApiEnabled() {
    try { return localStorage.getItem(API_PREF_KEY) === '1'; }
    catch { return false; }
  }

  function setApiEnabled(on) {
    try {
      if (on) localStorage.setItem(API_PREF_KEY, '1');
      else localStorage.removeItem(API_PREF_KEY);
    } catch { /* ignore */ }
  }

  function fmtUsd(n) {
    const val = Number(n);
    if (!Number.isFinite(val)) return '0 USD';
    return `${val.toLocaleString('vi-VN', { maximumFractionDigits: 4 })} USD`;
  }

  async function copyClipboard(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
      TA.ui.toast(okMsg || 'Đã sao chép.');
    } catch {
      TA.ui.toast('Không sao chép tự động được: hãy bôi đen nội dung và nhấn Ctrl C.', { type: 'error' });
    }
  }

  function gradePromptFor(kind, sessionId) {
    return kind === 'writing'
      ? TA.sw.writingGradePrompt(sessionId)
      : TA.sw.speakingGradePrompt(sessionId);
  }

  function gradeHeading(gradedCount, totalCount) {
    return gradedCount > 0
      ? `Đã chấm ${gradedCount}/${totalCount} câu, chưa có tổng kết`
      : 'Bài chưa được chấm điểm';
  }

  function renderGradeShell({ kind, sessionId, totalCount, gradedCount, showApi }) {
    const heading = gradeHeading(gradedCount, totalCount);
    const promptText = gradePromptFor(kind, sessionId);
    const sentDesc = SENT[kind] || SENT.speaking;

    return html`
      <div class="sw-grade-box" data-sw-grade-box>
        <div class="sw-grade-box__head">
          <div>
            <h2 class="card__title">${TA.icon('spark')}<span data-sw-grade-heading>${heading}</span></h2>
            <p class="xs muted">Dữ liệu gửi khi chấm: ${sentDesc}.</p>
          </div>
          <button type="button" class="btn btn--ghost btn--sm" data-sw-grade-refresh>${TA.icon('repeat')}Kiểm tra lại điểm</button>
        </div>

        <div class="sw-grade-auto" data-sw-grade-auto>
          <p class="small muted">Đang kiểm tra Claude Code trên máy…</p>
        </div>

        <div class="sw-grade-ways">
          <div class="sw-grade-way">
            <h3 class="sw-grade-way__title">Nhờ trợ lý AI chấm giúp</h3>
            <p class="xs muted">Chép lời nhắn rồi dán vào Claude (Claude Desktop hoặc Claude Code, không tốn phí API). Chấm xong thì bấm <strong>Kiểm tra lại điểm</strong>.</p>
            <div class="row-wrap">
              <button type="button" class="btn btn--primary btn--sm" data-sw-grade-copy-mcp aria-describedby="sw-grade-copy-blocked">${TA.icon('copy')}Chép lời nhắn chấm bài</button>
            </div>
            <p class="xs sw-grade-blocked" role="status" id="sw-grade-copy-blocked" data-sw-grade-copy-blocked hidden></p>
            <details class="sw-grade-preview">
              <summary class="xs muted">Xem nội dung lời nhắn (công cụ <code>toeic-speaking</code>)</summary>
              <pre class="prompt-box sw-cmd-box">${promptText}</pre>
            </details>
            <p class="xs muted" data-sw-grade-desktop-status></p>
          </div>

          ${showApi ? html`
            <div class="sw-grade-way" data-sw-grade-api-way>
              <h3 class="sw-grade-way__title">Chấm qua Claude API (trả phí)</h3>
              <p class="xs muted">Gọi trực tiếp Anthropic API ngay trong Nhịp (tính phí theo token vào tài khoản API).</p>
              <div class="row-wrap">
                <button type="button" class="btn btn--sm" data-sw-grade-api-toggle aria-expanded="false">${TA.icon('bolt')}Mở bảng chấm API</button>
              </div>
              <div class="sw-grade-api-panel" data-sw-grade-api-panel hidden></div>
            </div>` : ''}
        </div>
      </div>`;
  }

  /**
   * Gắn khối chấm điểm vào một phần tử DOM trong trang xem lại Speaking hoặc Writing.
   */
  /** Dựng khối chấm điểm một lần cho trang (giữ DOM qua các lần vẽ lại để tiến độ/lỗi không mất); trả { update, destroy }. */
  function mountGradeBlock(container, { kind, sessionId, totalCount = 0, gradedCount = 0, ctx, onDone, showApi = isApiEnabled(), blocked = '' }) {
    if (!container) return null;
    let alive = true;
    let activeJobId = null;
    let ccPollTimer = null;
    let apiPollTimer = null;
    // Lý do chưa chấm tự động được (Speaking: còn câu chưa phân tích xong / phân tích lỗi — bộ máy sẽ từ chối):
    // nút "Chấm tự động" thôi nổi bật, bị khoá và kèm lời giải thích.
    let blockedReason = String(blocked || '');
    let jobRunning = false;

    const cleanup = () => {
      alive = false;
      if (ccPollTimer) { clearTimeout(ccPollTimer); ccPollTimer = null; }
      if (apiPollTimer) { clearTimeout(apiPollTimer); apiPollTimer = null; }
    };
    if (ctx && typeof ctx.cleanup === 'function') ctx.cleanup(cleanup);

    container.innerHTML = String(renderGradeShell({ kind, sessionId, totalCount, gradedCount, showApi }));
    const promptText = gradePromptFor(kind, sessionId);
    const autoBox = container.querySelector('[data-sw-grade-auto]');
    const copyBtn = container.querySelector('[data-sw-grade-copy-mcp]');
    const desktopStatus = container.querySelector('[data-sw-grade-desktop-status]');
    const refreshBtn = container.querySelector('[data-sw-grade-refresh]');

    const applyBlocked = () => {
      // Bộ máy từ chối lưu điểm của bài chưa phân tích đủ: dán lời nhắn lúc này chỉ mất công, nên khung này cũng nói rõ và khoá nút chép
      const copyNote = container.querySelector('[data-sw-grade-copy-blocked]');
      if (copyNote) {
        copyNote.textContent = blockedReason;
        copyNote.hidden = !blockedReason;
      }
      if (copyBtn) copyBtn.disabled = Boolean(blockedReason);
      if (!autoBox) return;
      const startBtn = autoBox.querySelector('[data-sw-cc-start]');
      const note = autoBox.querySelector('[data-sw-cc-blocked]');
      if (startBtn) {
        startBtn.classList.toggle('btn--primary', !blockedReason);
        if (!jobRunning) startBtn.disabled = Boolean(blockedReason);
      }
      if (note) {
        note.textContent = blockedReason;
        note.hidden = !blockedReason;
      }
    };
    applyBlocked();

    // Tải lại bài sau khi chấm (trang xem lại truyền vào, có thể là hàm async): lỗi (bộ máy tắt) thì báo, không im lặng.
    const runDone = () => {
      if (typeof onDone !== 'function') return Promise.resolve(false);
      return Promise.resolve().then(() => onDone()).then(() => true, (err) => {
        if (alive) TA.ui.toast((err && (err.userMessage || err.message)) || 'Không tải lại được điểm.', { type: 'error' });
        return false;
      });
    };

    let gradedNow = Number(gradedCount) || 0;   // số câu đã chấm theo lần tải gần nhất (trang gọi update() mỗi lần vẽ lại)
    if (refreshBtn && typeof onDone === 'function') {
      refreshBtn.addEventListener('click', async () => {
        const before = gradedNow;
        refreshBtn.disabled = true;
        const ok = await runDone();
        refreshBtn.disabled = false;
        // Tải xong mà khối này còn đó (chưa có tổng kết) và số câu đã chấm không đổi: nói rõ để người học biết nút đã chạy
        if (ok && alive && gradedNow === before) TA.ui.toast('Chưa thấy điểm mới. Chấm xong thì bấm lại.', { type: 'info' });
      });
    }
    if (copyBtn) {
      copyBtn.addEventListener('click', () => {
        copyClipboard(promptText, 'Đã sao chép lời nhắn. Dán vào Claude Desktop hoặc Claude Code rồi gửi.');
      });
    }

    // 1. Trạng thái kết nối Claude Desktop
    TA.sw.api.get('/claude-desktop').then((info) => {
      if (!alive || !desktopStatus) return;
      if (info && info.connected) {
        desktopStatus.textContent = 'Claude Desktop đã kết nối MCP toeic-speaking.';
      } else {
        desktopStatus.innerHTML = String(html`Claude Desktop chưa kết nối <code>toeic-speaking</code>. <a href="#/settings#tro-ly">Kết nối trong Cài đặt</a>.`);
      }
    }).catch(() => {
      // Lỗi mạng: giữ nguyên thông báo lỗi thay vì xoá trắng trạng thái.
      if (desktopStatus) {
        desktopStatus.className = 'xs sw-error-text';
        desktopStatus.textContent = 'Không kiểm tra được trạng thái kết nối Claude Desktop (mất kết nối tới bộ máy?). Tải lại trang để thử lại.';
      }
    });

    // 2. Chấm tự động qua Claude Code
    TA.sw.api.get('/claude-code').then((info) => {
      if (!alive || !autoBox) return;
      if (!info || info.problem) {
        autoBox.innerHTML = String(html`
          <p class="xs muted">
            <strong>Chấm tự động (Claude Code):</strong> ${(info && info.problem) || 'Chưa sẵn sàng.'}
            ${info && info.logged_in ? '' : html`Cài và đăng nhập Claude Code thì Nhịp tự chấm cả bài ngay tại đây. `}<a href="#/settings#tro-ly">Xem hướng dẫn trong Cài đặt</a>.
          </p>
          <p class="xs muted">Không cần AI vẫn chấm được: mở từng câu bên dưới, dùng khung <strong>Tự rà theo tiêu chí chấm</strong>.</p>`);
        return;
      }
      if (copyBtn) copyBtn.classList.remove('btn--primary');
      const plan = PLANS[info.plan] || info.plan || 'Claude';
      autoBox.innerHTML = String(html`
        <div class="sw-grade-auto__inner">
          <div class="sw-grade-auto__head">
            <div>
              <h3 class="sw-grade-way__title">Chấm tự động (Claude Code · gói ${plan})</h3>
              <p class="xs muted">Nhịp mở Claude Code trên máy, dùng gói ${plan} đang đăng nhập để chấm từng câu và tổng kết. Dữ liệu gửi đi: ${SENT[kind]}.</p>
            </div>
            <div class="row-wrap">
              <button type="button" class="btn btn--primary btn--sm" data-sw-cc-start>${TA.icon('spark')}Chấm tự động</button>
              <button type="button" class="btn btn--danger btn--sm" data-sw-cc-stop hidden>${TA.icon('x')}Dừng</button>
            </div>
          </div>
          <p class="xs sw-grade-blocked" role="status" data-sw-cc-blocked hidden></p>
          <div class="sw-grade-progress" data-sw-cc-progress hidden>
            <progress class="sw-progress" max="1" value="0" data-sw-cc-bar></progress>
            <p class="xs" role="status" aria-live="polite" data-sw-cc-step></p>
          </div>
        </div>`);

      const startBtn = autoBox.querySelector('[data-sw-cc-start]');
      const stopBtn = autoBox.querySelector('[data-sw-cc-stop]');
      const progWrap = autoBox.querySelector('[data-sw-cc-progress]');
      const bar = autoBox.querySelector('[data-sw-cc-bar]');
      const stepEl = autoBox.querySelector('[data-sw-cc-step]');
      applyBlocked();

      if (stopBtn) {
        stopBtn.addEventListener('click', async () => {
          stopBtn.disabled = true;
          try {
            if (activeJobId) await TA.sw.api.post(`/claude-code/jobs/${encodeURIComponent(activeJobId)}/stop`, {});
          } catch (err) {
            TA.ui.toast((err && (err.userMessage || err.message)) || 'Không dừng được lượt chấm.', { type: 'error' });
          }
        });
      }

      if (startBtn) {
        startBtn.addEventListener('click', async () => {
          if (blockedReason || jobRunning) return;
          jobRunning = true;
          startBtn.disabled = true;
          if (stopBtn) { stopBtn.hidden = false; stopBtn.disabled = false; }
          if (progWrap) progWrap.hidden = false;
          if (bar) { bar.hidden = false; bar.max = 1; bar.value = 0; }
          if (stepEl) { stepEl.className = 'xs'; stepEl.textContent = 'Đang bắt đầu chấm…'; }
          try {
            let job = await TA.sw.api.post('/claude-code/grade', { kind, session_id: sessionId });
            activeJobId = job && job.job_id;
            while (alive && job && job.state === 'running') {
              const totalSteps = (Number(job.total) || 1) + 1;
              const doneSteps = (Number(job.done) || 0) + (job.summary_saved ? 1 : 0);
              if (bar) { bar.max = totalSteps; bar.value = doneSteps; }
              if (stepEl) {
                // Bộ máy đã ghi "Đã chấm x/y câu…" trong step thì không in số lần nữa.
                const step = job.step || 'Đang chấm', count = `${job.done || 0}/${job.total || 0}`;
                stepEl.textContent = `${step.includes(count) ? step : `${step} (${count})`}…`;
              }
              await new Promise((r) => { ccPollTimer = setTimeout(r, 1500); });
              ccPollTimer = null;
              if (!alive) return;
              job = await TA.sw.api.get(`/claude-code/jobs/${encodeURIComponent(job.job_id)}`);
            }
            if (!alive) return;
            if (job && job.state === 'done') {
              TA.ui.toast('Claude đã chấm xong toàn bộ bài.');
              runDone();
              return;
            }
            if (bar) bar.hidden = true;
            if (stepEl) {
              stepEl.className = job && job.state === 'stopped' ? 'xs muted' : 'xs sw-error-text';
              stepEl.textContent = `${(job && job.error) || 'Lượt chấm đã dừng.'} Bấm "Chấm tự động" để chạy lại (câu đã chấm được giữ).`;
            }
            if (job && Number(job.done) > 0) runDone();
          } catch (err) {
            if (!alive) return;
            if (bar) bar.hidden = true;
            if (stepEl) {
              stepEl.className = 'xs sw-error-text';
              stepEl.textContent = (err && (err.userMessage || err.message)) || 'Không bắt đầu chấm được.';
            }
          } finally {
            activeJobId = null;
            jobRunning = false;
            if (alive) {
              startBtn.disabled = Boolean(blockedReason);
              if (stopBtn) stopBtn.hidden = true;
            }
          }
        });
      }
    }).catch(() => {
      // Lỗi mạng: hiện lỗi ngay trong khối thay vì ẩn cả khối chấm tự động.
      if (alive && autoBox) {
        autoBox.hidden = false;
        autoBox.innerHTML = String(html`
          <p class="xs sw-error-text">
            <strong>Chấm tự động (Claude Code):</strong> không kiểm tra được trạng thái — có thể mất kết nối tới bộ máy Nhịp.
            Kiểm tra Nhịp còn mở không rồi tải lại trang. Các cách chấm khác (MCP, tự rà) vẫn dùng được.
          </p>`);
      }
    });

    // 3. Chấm qua Claude API (chỉ khi người học bật trong Cài đặt)
    const apiToggle = container.querySelector('[data-sw-grade-api-toggle]');
    const apiPanel = container.querySelector('[data-sw-grade-api-panel]');
    if (showApi && apiToggle && apiPanel) {
      let loadedApi = false;
      apiToggle.addEventListener('click', async () => {
        const open = apiPanel.hidden;
        apiPanel.hidden = !open;
        apiToggle.setAttribute('aria-expanded', String(open));
        if (!open || loadedApi) return;
        loadedApi = true;
        apiPanel.innerHTML = String(html`<p class="xs muted">Đang kiểm tra khoá Claude API…</p>`);
        try {
          const info = await TA.sw.api.get('/claude-api');
          if (!alive) return;
          if (!info || !info.has_key) {
            apiPanel.innerHTML = String(html`
              <p class="xs">${(info && info.problem) || 'Chưa lưu API key Anthropic.'} <a href="#/settings#noi-viet">Thêm key trong Cài đặt → Nói &amp; Viết</a> rồi quay lại.</p>`);
            return;
          }
          const models = Array.isArray(info.models) ? info.models : [];
          apiPanel.innerHTML = String(html`
            <div class="stack-sm">
              <p class="xs muted">Dữ liệu gửi lên Anthropic: ${SENT[kind]}. Tính phí theo token vào tài khoản API của bạn.</p>
              <div class="row-wrap">
                <label class="sr-only" for="sw-api-model-${kind}">Chọn model Claude</label>
                <select id="sw-api-model-${kind}" class="input input--sm" data-sw-api-model>
                  ${models.map((m) => html`<option value="${m.id}" ${m.id === info.model ? 'selected' : ''}>${m.label}</option>`)}
                </select>
                <button type="button" class="btn btn--primary btn--sm" data-sw-api-run>${TA.icon('bolt')}Bắt đầu chấm API</button>
              </div>
              <p class="xs muted" data-sw-api-price></p>
              <div class="xs" role="status" aria-live="polite" data-sw-api-prog></div>
            </div>`);
          const sel = apiPanel.querySelector('[data-sw-api-model]');
          const priceEl = apiPanel.querySelector('[data-sw-api-price]');
          const runBtn = apiPanel.querySelector('[data-sw-api-run]');
          const progEl = apiPanel.querySelector('[data-sw-api-prog]');
          const showPrice = () => {
            const m = models.find((x) => x.id === (sel && sel.value));
            if (priceEl && m) {
              priceEl.textContent = `Giá ${String(m.label || m.id).split(' (')[0]}: ${fmtUsd(m.usd_in)} / 1M token gửi, ${fmtUsd(m.usd_out)} / 1M token nhận.`;
            }
          };
          if (sel) sel.addEventListener('change', showPrice);
          showPrice();

          if (runBtn) {
            runBtn.addEventListener('click', async () => {
              runBtn.disabled = true;
              if (progEl) progEl.textContent = 'Đang gửi yêu cầu chấm…';
              try {
                let job = await TA.sw.api.post('/claude-api/grade', {
                  kind,
                  session_id: sessionId,
                  model: sel ? sel.value : info.model,
                });
                while (alive && job && job.state === 'running') {
                  if (progEl) progEl.textContent = `${job.step || 'Đang chấm'}…`;
                  await new Promise((r) => { apiPollTimer = setTimeout(r, 1500); });
                  apiPollTimer = null;
                  if (!alive) return;
                  job = await TA.sw.api.get(`/claude-api/jobs/${encodeURIComponent(job.job_id)}`);
                }
                if (!alive) return;
                if (job && job.summary_saved) {
                  TA.ui.toast(`Claude API đã chấm xong. Chi phí ước tính: ${fmtUsd(job.cost_usd)}.`, { timeout: 8000 });
                  runDone();
                  return;
                }
                if (progEl) {
                  const errs = Array.isArray(job && job.failed) ? job.failed : [];
                  progEl.innerHTML = String(html`
                    ${job && job.error ? html`<p class="sw-error-text">${job.error}</p>` : ''}
                    ${errs.length ? html`<ul>${errs.map((f) => html`<li>Câu ${f.q}: ${f.problem}</li>`)}</ul>` : ''}
                    <p class="muted">Chi phí ước tính lượt này: ${fmtUsd(job && job.cost_usd)}. Câu đã chấm được giữ lại.</p>`);
                }
              } catch (err) {
                if (alive && progEl) {
                  progEl.innerHTML = String(html`<p class="sw-error-text">${(err && (err.userMessage || err.message)) || 'Chấm qua API thất bại.'}</p>`);
                }
              } finally {
                if (alive) runBtn.disabled = false;
              }
            });
          }
        } catch (err) {
          if (alive) apiPanel.innerHTML = String(html`<p class="xs sw-error-text">${(err && (err.userMessage || err.message)) || 'Không kiểm tra được Claude API.'}</p>`);
        }
      });
    }

    return {
      cleanup,
      destroy: cleanup,
      /** Cập nhật dòng tiêu đề khi đã có thêm câu được chấm (qua MCP), không dựng lại khối. */
      /** Đổi lý do chưa chấm tự động được ('' = chấm được): bật/tắt nút "Chấm tự động" và lời giải thích. */
      setBlocked(reason) {
        if (!alive) return;
        blockedReason = String(reason || '');
        applyBlocked();
      },
      update({ gradedCount: n } = {}) {
        if (!alive || n === undefined) return;
        gradedNow = Number(n) || 0;
        const headEl = container.querySelector('[data-sw-grade-heading]');
        if (headEl) headEl.textContent = gradeHeading(Number(n) || 0, totalCount);
      },
    };
  }

  // ---------- Cài đặt Nói & Viết (gắn vào js/features/settings.js) ----------

  function renderPathRow(label, pathStr, { key = null, note = '', canOpen = false } = {}) {
    return html`
      <tr>
        <td class="td-main">${label}</td>
        <td data-label="Đường dẫn">
          <code class="sw-path-code">${pathStr || '—'}</code>
          ${note ? html`<p class="xs muted sw-path-note">${note}</p>` : ''}
        </td>
        <td class="r td-act">
          <div class="row-wrap">
            ${pathStr ? html`<button type="button" class="btn btn--ghost btn--sm" data-sw-copy-text="${pathStr}">${TA.icon('copy')}Chép</button>` : ''}
            ${key && canOpen ? html`<button type="button" class="btn btn--ghost btn--sm" data-sw-open-folder="${key}">Mở thư mục</button>` : ''}
          </div>
        </td>
      </tr>`;
  }

  // ---------- Mô hình nghe bài nói (Whisper) ----------

  const sizeText = (mb) => (mb >= 1000 ? `~${String(Math.round(mb / 100) / 10).replace('.', ',')} GB` : `~${mb} MB`);

  // Tên ngắn cho ô chọn: nhãn đầy đủ bị cắt ở màn hình hẹp
  const ASR_NAMES = { small: 'Small', 'small.en': 'Small EN', base: 'Base', 'base.en': 'Base EN', medium: 'Medium', 'large-v3-turbo': 'Large v3 Turbo' };

  function asrOption(m, selected) {
    const text = `${ASR_NAMES[m.id] || m.id} · ${sizeText(m.mb)}${m.ready ? ' (đã tải)' : ''}`;
    return html`<option value="${m.id}" ${m.id === selected ? 'selected' : ''}>${text}</option>`;
  }

  /** Dòng mô tả đầy đủ của một mô hình nghe. */
  function asrDescription(m) {
    if (m.multilingual) return `${m.label} · đa ngữ`;
    return m.label.includes('chỉ tiếng Anh') ? m.label : `${m.label} · chỉ tiếng Anh`;
  }

  /** Ruột khối [data-sw-asr]: info là GET /asr, pick là model đang chọn mà chưa áp dụng. */
  function renderAsr(info, { pick, busy, error }) {
    const models = info.available_models;
    const selected = pick || info.model;
    const chosen = models.find((m) => m.id === selected);
    const current = models.find((m) => m.id === info.model) || { label: info.model, mb: info.total_mb };
    const pct = info.total_mb > 0 ? Math.max(0, Math.min(100, Math.round((info.done_mb / info.total_mb) * 100))) : 0;
    const failed = !info.ready && !info.downloading && info.download_error;
    const [tone, badge] = info.ready ? ['chip--accent', 'Sẵn sàng']
      : info.downloading ? ['chip--info', `Đang tải ${pct}%`]
        : failed ? ['chip--danger', 'Lỗi'] : ['chip--outline', 'Chưa tải'];
    const name = `“${current.label}”`;
    const summary = info.ready ? `Đang dùng ${name}. Đã có trên máy, chạy offline.`
      : info.downloading ? `Đang tải ${name} (chỉ tải một lần).`
        : failed ? `Chưa tải được ${name}: ${info.download_error}`
          : `Đang chọn ${name}, chưa có trên máy. Tải trước để lượt phân tích đầu không phải chờ.`;
    return html`
      <div class="row-wrap" style="justify-content:space-between">
        <strong class="small">Mô hình nghe bài nói (Whisper offline)</strong>
        <span class="chip ${tone}">${badge}</span>
      </div>
      <p class="xs muted">${summary}</p>
      <p class="xs muted">Trong bài đo thử, Large v3 Turbo (~1,6 GB) sai ít hơn Small khoảng 1/3; riêng mô hình dùng ~2 GB RAM, máy nhẹ thì giữ Small (~484 MB). Đổi mô hình được lưu vào <code>config.toml</code> và áp dụng cho lượt phân tích tới.</p>
      <div class="row-wrap">
        <select class="input input--sm" data-sw-asr-select aria-label="Chọn mô hình nghe bài nói" aria-describedby="sw-asr-desc" ${busy || info.downloading ? 'disabled' : ''}>
          ${models.map((m) => asrOption(m, selected))}
        </select>
        ${selected !== info.model
          ? html`<button type="button" class="btn btn--sm btn--primary" data-sw-asr-apply ${busy || info.downloading ? 'disabled' : ''}>Áp dụng mô hình</button>`
          : !info.ready && !info.downloading
            ? html`<button type="button" class="btn btn--sm btn--primary" data-sw-asr-download ${busy ? 'disabled' : ''}>${TA.icon('download')}${failed ? 'Thử tải lại' : `Tải mô hình (${sizeText(current.mb)})`}</button>`
            : ''}
      </div>
      ${chosen ? html`<p class="xs muted" id="sw-asr-desc">${asrDescription(chosen)}</p>` : ''}
      ${info.downloading ? html`
        <div class="meter" role="progressbar" aria-label="Tiến độ tải mô hình nghe" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span style="--pct:${pct / 100}"></span></div>
        <p class="xs muted">${info.done_mb} / ${info.total_mb} MB</p>` : ''}
      ${error ? html`<p class="xs sw-error-text" role="status">${error}</p>` : ''}`;
  }

  function mountSwSettings(aiSlot, swSlot, ctx) {
    if (!TA.sw || !TA.sw.enabled) return;
    let alive = true;
    const asr = { info: null, pick: '', busy: false, error: '', timer: null };
    const stopAsrPoll = () => { if (asr.timer) { clearTimeout(asr.timer); asr.timer = null; } };
    if (ctx && typeof ctx.cleanup === 'function') ctx.cleanup(() => { alive = false; stopAsrPoll(); });

    const asrUsable = (info) => (info && info.model && Array.isArray(info.available_models) && info.available_models.length ? info : null);
    const readAsr = () => TA.sw.asrStatus().then(asrUsable, () => null);

    // Chỉ vẽ lại khối mô hình nghe: ô API key bên dưới đang gõ dở không bị mất chữ
    function paintAsr() {
      const box = swSlot && swSlot.querySelector('[data-sw-asr]');
      if (!box || !asr.info) return;
      const active = document.activeElement;
      const hadFocus = Boolean(active && box.contains(active));
      const key = hadFocus ? TA.router.focusKey(active, box) : null;
      box.innerHTML = String(renderAsr(asr.info, asr));
      if (!hadFocus) return;
      const back = TA.router.findByKey(key, box);
      (back && !back.disabled ? back : box).focus({ preventScroll: true });
    }

    function pollAsr() {
      stopAsrPoll();
      if (!alive || !asr.info || !asr.info.downloading) return;
      asr.timer = setTimeout(async () => {
        asr.timer = null;
        const next = await readAsr();
        if (!alive) return;
        if (next) asr.info = next;
        asr.error = next ? '' : 'Không đọc được tiến độ tải. Đang thử lại…';
        paintAsr();
        pollAsr();
      }, 1000);
    }

    /** Gửi một lệnh đổi/tải model rồi đọc lại trạng thái (POST không trả danh sách model). */
    async function runAsr(send, { done, fail }) {
      if (asr.busy) return;
      asr.busy = true;
      asr.error = '';
      paintAsr();
      let res = null;
      try {
        res = await send();
      } catch (err) {
        asr.error = (err && (err.userMessage || err.message)) || fail;
      }
      const next = await readAsr();
      if (!alive) return;
      asr.info = next || { ...asr.info, ...res };
      asr.busy = false;
      if (res) {
        asr.pick = '';
        if (done) TA.ui.toast(done);
      }
      paintAsr();
      pollAsr();
    }

    async function loadAndRender() {
      let st;
      try {
        st = await TA.sw.status();
      } catch {
        st = { state: 'error', message: '' };
      }
      if (!alive) return;

      if (st.state !== 'ready') {
        const msg = st.state === 'missing'
          ? `Chưa cài bộ máy Nói & Viết. ${TA.sw.engineInstallHint('Chưa cài bộ máy')}`
          : st.state === 'starting'
            ? 'Bộ máy Nói & Viết đang khởi động…'
            : 'Bộ máy Nói & Viết chưa sẵn sàng.';
        if (aiSlot) aiSlot.innerHTML = String(html`<p class="xs muted">MCP <code>toeic-speaking</code>: ${msg}</p>`);
        if (swSlot) swSlot.innerHTML = String(html`<p class="small muted">${msg} <a href="#/sw">Mở trang Nói &amp; Viết</a>.</p>`);
        return;
      }

      const [setup, desktop, apiInfo, asrInfo] = await Promise.all([
        TA.sw.api.get('/setup').catch(() => null),
        TA.sw.api.get('/claude-desktop').catch(() => null),
        TA.sw.api.get('/claude-api').catch(() => null),
        readAsr(),
      ]);
      if (!alive) return;
      asr.info = asrInfo;

      // 1. Khối MCP toeic-speaking trong Cài đặt → Trợ lý AI
      if (aiSlot && setup) {
        const targets = (desktop && Array.isArray(desktop.targets)) ? desktop.targets : [];
        const other = targets.find((t) => t.other_command);
        const manualJson = JSON.stringify({ mcpServers: { 'toeic-speaking': setup.mcp_entry } }, null, 2);
        const last = setup.mcp_last_call;
        const desktopLabel = desktop && desktop.connected ? 'Đã kết nối' : desktop && desktop.found ? 'Chưa kết nối' : 'Chưa thấy';
        const desktopTone = desktop && desktop.connected ? 'chip--accent' : desktop && desktop.found ? 'chip--warn' : 'chip--outline';

        aiSlot.innerHTML = String(html`
          <div class="sw-settings-mcp">
            <div class="resource">
              ${TA.icon(desktop && desktop.connected ? 'check' : 'mic')}
              <span class="resource__name">
                MCP <code>toeic-speaking</code> (chấm Nói &amp; Viết)
                <span class="xs muted" style="display:block">
                  ${last
                    ? `Claude gọi gần nhất lúc ${TA.sw.formatDateTime(last.at)} (tool ${last.tool}).`
                    : other
                      ? `Claude Desktop đang trỏ tới bản khác: ${other.other_command}`
                      : 'Dùng chung dữ liệu Nói & Viết tại du-lieu/noi-viet/. Bản ghi âm không rời máy.'}
                </span>
              </span>
              <span class="chip ${desktopTone}">${desktopLabel}</span>
            </div>

            <div class="row-wrap">
              ${desktop && desktop.found && !desktop.connected ? html`
                <button type="button" class="btn btn--primary btn--sm" data-sw-connect-desktop>${TA.icon('bolt')}${other ? 'Chuyển Claude Desktop sang bản này' : 'Kết nối toeic-speaking cho Claude Desktop'}</button>` : ''}
              <button type="button" class="btn btn--sm" data-sw-copy-text="${setup.claude_code_command || ''}">${TA.icon('copy')}Chép lệnh Claude Code</button>
              <button type="button" class="btn btn--ghost btn--sm" data-sw-copy-text="${TA.sw.checkMcpPrompt()}">${TA.icon('copy')}Chép lời nhắn thử MCP</button>
            </div>
            <p class="xs" role="status" aria-live="polite" data-sw-connect-result></p>
            <details class="ai-manual">
              <summary class="xs muted">Cấu hình thủ công <code>toeic-speaking</code> cho Claude Desktop</summary>
              <pre class="prompt-box sw-cmd-box">${manualJson}</pre>
              <button type="button" class="btn btn--sm" data-sw-copy-text="${manualJson}">${TA.icon('copy')}Sao chép JSON</button>
            </details>
          </div>`);
      }

      // 2. Mục Cài đặt → Nói & Viết (#noi-viet)
      if (swSlot && setup) {
        const canOpen = Boolean(setup.can_open);
        const showApi = isApiEnabled();
        const hasKey = Boolean(apiInfo && apiInfo.has_key);

        swSlot.innerHTML = String(html`
          <div class="stack">
            ${asr.info ? html`<div class="tts-neural stack-sm" data-sw-asr tabindex="-1">${renderAsr(asr.info, asr)}</div>` : ''}
            <p class="small muted">Đang chạy <strong>${INSTALL_KIND[setup.kind] || setup.kind}</strong>. Toàn bộ đề, bản ghi âm và kết quả Nói &amp; Viết lưu cục bộ trên máy này.</p>
            <div class="table-wrap">
              <table class="table table--cards sw-paths-table">
                <thead>
                  <tr><th>Mục</th><th>Đường dẫn</th><th><span class="sr-only">Thao tác</span></th></tr>
                </thead>
                <tbody>
                  ${renderPathRow('Thư mục dữ liệu Nói & Viết', setup.data_dir, { key: 'data', canOpen })}
                  ${renderPathRow('Đề thi Speaking & Writing', setup.exams_dir, { key: 'exams', canOpen })}
                  ${renderPathRow('Bài làm & bản ghi âm', setup.sessions_dir, { key: 'sessions', canOpen })}
                  ${renderPathRow('Nơi lưu bài Nói & Viết', setup.db, { note: 'Lưu lịch sử, điểm và nhận xét.' })}
                  ${renderPathRow('Mô hình nhận dạng giọng nói', setup.models_dir, { key: 'models', canOpen })}
                  ${renderPathRow('Tệp cấu hình bộ máy', setup.config_file, { key: 'config', canOpen: canOpen && setup.config_exists })}
                </tbody>
              </table>
            </div>

            <div class="sw-api-settings">
              <label class="check">
                <input type="checkbox" data-sw-api-pref ${showApi ? 'checked' : ''}>
                Hiện tuỳ chọn chấm qua Claude API (trả phí) ở trang xem lại bài
              </label>
              <p class="field__hint">Mặc định ẩn (cách chính là Claude Code tự động hoặc dán lời nhắn miễn phí theo gói Claude của bạn). API key nếu nhập sẽ cất trong Windows Credential Manager, không bao giờ lưu dạng chữ thường trong tệp.</p>

              <div class="sw-api-key-box" data-sw-api-key-box ${showApi ? '' : 'hidden'}>
                <p class="small" role="status" aria-live="polite" data-sw-api-key-status>
                  ${(apiInfo && apiInfo.problem) || (hasKey ? 'Đã lưu API key Anthropic trong trình quản lý chứng thực của hệ thống.' : 'Chưa lưu API key.')}
                </p>
                <form class="sw-api-key-form" data-sw-api-key-form autocomplete="off">
                  <label class="sr-only" for="sw-anthropic-key">API key Anthropic</label>
                  <input id="sw-anthropic-key" type="password" class="input input--sm" autocomplete="new-password" spellcheck="false" placeholder="Dán API key Anthropic (sk-ant-…)" data-sw-api-key-input>
                  <button type="submit" class="btn btn--primary btn--sm" data-sw-api-key-save>Lưu key</button>
                  <button type="button" class="btn btn--danger btn--sm" data-sw-api-key-del ${hasKey ? '' : 'hidden'}>Xoá key</button>
                </form>
              </div>
            </div>
          </div>`);
      }

      // Bind delegated handlers once on slots
      const bindSlot = (el) => {
        if (!el || el.__swBound) return;
        el.__swBound = true;
        el.addEventListener('click', async (ev) => {
          const copyBtn = ev.target.closest('[data-sw-copy-text]');
          if (copyBtn && copyBtn.dataset.swCopyText) {
            copyClipboard(copyBtn.dataset.swCopyText, 'Đã sao chép.');
            return;
          }
          const openBtn = ev.target.closest('[data-sw-open-folder]');
          if (openBtn && openBtn.dataset.swOpenFolder) {
            try {
              await TA.sw.api.post('/setup/open', { key: openBtn.dataset.swOpenFolder });
            } catch (err) {
              TA.ui.toast((err && (err.userMessage || err.message)) || 'Không mở được thư mục.', { type: 'error' });
            }
            return;
          }
          if (ev.target.closest('[data-sw-asr-apply]')) {
            const model = asr.pick;
            runAsr(() => TA.sw.asrSetModel(model), { done: 'Đã đổi mô hình nghe, áp dụng cho lượt phân tích tới.', fail: 'Không đổi được mô hình nghe.' });
            return;
          }
          if (ev.target.closest('[data-sw-asr-download]')) {
            runAsr(() => TA.sw.asrDownload(), { fail: 'Không bắt đầu tải được.' });
            return;
          }
          const connectBtn = ev.target.closest('[data-sw-connect-desktop]');
          if (connectBtn) {
            const ok = await TA.ui.confirm({
              title: 'Kết nối MCP toeic-speaking cho Claude Desktop?',
              message: 'Nhịp sẽ thêm mục toeic-speaking vào tệp cấu hình Claude Desktop, giữ nguyên các thiết lập khác và sao lưu bản cũ bên cạnh.',
              confirmLabel: 'Kết nối',
              cancelLabel: 'Huỷ',
            });
            if (!ok) return;
            connectBtn.disabled = true;
            try {
              const res = await TA.sw.api.post('/claude-desktop/connect', {});
              if (!alive) return;
              const summary = (res && Array.isArray(res.results) ? res.results : [])
                .map((r) => `${DESKTOP_STATUS[r.status] || r.status}: ${r.path}`).join('; ');
              TA.ui.toast(summary ? `Đã kết nối (${summary}). Hãy thoát hẳn rồi mở lại Claude Desktop.` : 'Đã kết nối Claude Desktop.', { timeout: 6000 });
              loadAndRender();
            } catch (err) {
              connectBtn.disabled = false;
              const out = el.querySelector('[data-sw-connect-result]');
              if (out) { out.className = 'xs sw-error-text'; out.textContent = (err && (err.userMessage || err.message)) || 'Không kết nối được.'; }
            }
            return;
          }
          const delBtn = ev.target.closest('[data-sw-api-key-del]');
          if (delBtn) {
            const ok = await TA.ui.confirm({
              title: 'Xoá API key Anthropic khỏi máy này?',
              message: 'Chấm qua Claude Code và MCP Claude Desktop vẫn dùng bình thường.',
              confirmLabel: 'Xoá key',
              cancelLabel: 'Huỷ',
              danger: true,
            });
            if (!ok) return;
            try {
              await TA.sw.api.del('/claude-api/key');
              TA.ui.toast('Đã xoá API key.');
              loadAndRender();
            } catch (err) {
              TA.ui.toast((err && (err.userMessage || err.message)) || 'Không xoá được key.', { type: 'error' });
            }
          }
        });

        el.addEventListener('change', (ev) => {
          const model = ev.target.closest('[data-sw-asr-select]');
          if (model) {
            asr.pick = asr.info && model.value !== asr.info.model ? model.value : '';
            asr.error = '';
            paintAsr();
            return;
          }
          const pref = ev.target.closest('[data-sw-api-pref]');
          if (!pref) return;
          setApiEnabled(Boolean(pref.checked));
          const keyBox = el.querySelector('[data-sw-api-key-box]');
          if (keyBox) keyBox.hidden = !pref.checked;
        });

        el.addEventListener('submit', async (ev) => {
          const form = ev.target.closest('[data-sw-api-key-form]');
          if (!form) return;
          ev.preventDefault();
          const input = form.querySelector('[data-sw-api-key-input]');
          const saveBtn = form.querySelector('[data-sw-api-key-save]');
          const val = input ? input.value.trim() : '';
          if (!val) return;
          if (saveBtn) saveBtn.disabled = true;
          try {
            await TA.sw.api.put('/claude-api/key', { key: val });
            if (input) input.value = '';
            TA.ui.toast('Đã lưu API key an toàn.');
            loadAndRender();
          } catch (err) {
            TA.ui.toast((err && (err.userMessage || err.message)) || 'Key chưa hợp lệ.', { type: 'error' });
            if (saveBtn) saveBtn.disabled = false;
          }
        });
      };

      bindSlot(aiSlot);
      bindSlot(swSlot);
      pollAsr();
    }

    loadAndRender();
  }

  TA.swGrade = {
    SENT,
    isApiEnabled,
    setApiEnabled,
    gradePromptFor,
    renderGradeShell,
    gradeHeading,
    mountGradeBlock,
    mountSwSettings,
  };
})(window.TA);
