/**
 * Màn xem lại & chấm điểm rubric Speaking (#/sw/review/:id):
 * - Tổng kết phiên, khoảng điểm 0–200 & cấp ETS, việc nên luyện nhất, kế hoạch 7 ngày.
 * - Khối chấm điểm TA.swGrade (Claude Code tự động, MCP toeic-speaking, Claude API nếu bật).
 * - Chi tiết từng câu 1–11: nghe bản ghi qua thanh phát dính đáy, đề bài, lời nhận dạng bấm được từng từ, số đo trôi chảy/phát âm,
 *   phản hồi âm vị ("Âm này đúng" / hoàn tác qua /phone-feedback), điểm rubric theo tiêu chí, nhận xét kèm mốc giây tua thẳng, bài mẫu và phân tích lại.
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;

  const MIC_QUIET_DBFS = -32;
  const MIC_LOUD_DBFS = -10;
  const MAX_SPEAKING_SCORE = { read_aloud: 3, describe_picture: 3, respond_questions: 3, respond_info: 3, express_opinion: 5 };

  function flagKey(q, f) {
    return `${q}|${Number(f.start).toFixed(2)}|${f.phone}`;
  }

  function speechLevelText(dbfs) {
    if (dbfs === null || dbfs === undefined || !Number.isFinite(Number(dbfs))) return null;
    const v = Number(dbfs);
    const word = v < MIC_QUIET_DBFS ? 'nhỏ' : v > MIC_LOUD_DBFS ? 'to' : 'vừa';
    return `${word} (${Math.round(v)} dBFS)`;
  }

  /** Chỉ chữ nhỏ / vừa / to cho người học; số dBFS để ở gợi ý khi rê chuột. */
  function speechLevelWord(dbfs) {
    const t = speechLevelText(dbfs);
    return t ? t.split(' (')[0] : null;
  }

  /** Lý do của bộ máy bằng chữ thường ngày ("model âm vị" → "mô hình nhận biết âm"). */
  function plainReason(reason) {
    return String(reason == null ? '' : reason).replace(/model âm vị/gi, 'mô hình nhận biết âm').replace(/\.$/, '');
  }

  function fmt1(n) {
    return Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  }

  function audioUrl(sessionId, q, tail = false) {
    return TA.sw.api.url(`/sessions/${encodeURIComponent(sessionId)}/audio/${q}`, tail ? { tail: 'true' } : undefined);
  }

  function renderOffline() {
    return html`
      <nav class="crumbs" aria-label="Đường dẫn">
        <a href="#/sw">Nói &amp; Viết</a>${TA.icon('chevron-right')}<span>Xem lại Speaking</span>
      </nav>
      <section class="card card--roomy sw-status sw-status--offline">
        <h1 class="sw-status__title">Mở Nhịp bằng biểu tượng Nhịp TOEIC để xem bài Speaking</h1>
        <p class="small muted">Trang này đọc bản ghi âm và kết quả chấm từ bộ máy Nói &amp; Viết (phần mềm chạy trên máy bạn để nghe và chấm).</p>
        <div class="row-wrap sw-status__actions">
          <a class="btn btn--sm" href="#/sw">${TA.icon('chevron-left')}Về Nói &amp; Viết</a>
        </div>
      </section>`;
  }

  function renderShell() {
    return html`
      <nav class="crumbs" aria-label="Đường dẫn">
        <a href="#/sw">Nói &amp; Viết</a>${TA.icon('chevron-right')}<a href="#/sw?tab=attempts">Bài đã làm</a>${TA.icon('chevron-right')}<span>Xem lại Speaking</span>
      </nav>

      <header class="page-head sw-rev-head">
        <div class="page-head__text">
          <h1 class="page-title" data-sw-rev-title>Xem lại Speaking</h1>
          <p class="page-lede" data-sw-rev-sub>Đang tải chi tiết bài làm…</p>
        </div>
        <div class="row-wrap">
          <a class="btn btn--ghost btn--sm" href="#/sw?tab=attempts">${TA.icon('chevron-left')}Bài đã làm</a>
          <a class="btn btn--primary btn--sm" href="#/sw" data-sw-retry-weak hidden>${TA.icon('repeat')}Luyện lại câu chưa tốt</a>
          <a class="btn btn--sm" href="#/sw" data-sw-rev-retake hidden>${TA.icon('play')}Làm lại đề này</a>
          <button type="button" class="btn btn--ghost btn--sm" data-sw-rev-reanalyze-all hidden>${TA.icon('repeat')}Phân tích lại</button>
          <button type="button" class="btn btn--sm" data-sw-rev-toggle-all>Mở tất cả</button>
        </div>
      </header>

      <div class="stack sw-rev-body" data-sw-rev-body>
        <section class="card card--roomy" data-sw-rev-summary>
          <p class="small muted">Đang tải dữ liệu phiên nói…</p>
        </section>
        <div data-sw-rev-targets hidden></div>

        <section class="card" data-sw-rev-video-card hidden>
          <div class="card__head">
            <h2 class="card__title" data-sw-rev-video-title>Đoạn video tham khảo</h2>
            <button type="button" class="btn btn--ghost btn--sm" data-sw-rev-video-close>${TA.icon('x')}Đóng</button>
          </div>
          <video class="sw-video sw-rev-video" controls playsinline preload="metadata" data-sw-rev-video></video>
        </section>

        <section class="stack-sm" data-sw-rev-items></section>
      </div>

      <div class="sw-audio-bar" data-sw-rev-audio-bar hidden>
        <div class="sw-audio-bar__inner">
          <strong class="small" data-sw-rev-audio-title>Bản ghi của bạn</strong>
          <audio class="sw-audio-bar__player" controls preload="metadata" data-sw-rev-audio></audio>
          <button type="button" class="btn btn--ghost btn--sm btn--icon" data-sw-rev-audio-close aria-label="Đóng thanh nghe">${TA.icon('x', { size: 16 })}</button>
        </div>
      </div>`;
  }

  // Tranh và tài liệu của câu được giữ cùng bài (từ bản 2.10): đề bị xoá khỏi thư viện vẫn xem được.
  // Chỉ bài làm từ bản cũ, mà đề đã bị xoá, mới không còn ảnh. Video của đề thì không giữ cùng bài.
  function mediaGone(what) {
    return `Không hiện được ${what}. Có thể bài này làm từ bản cũ và đề đã bị xoá khỏi thư viện.`;
  }
  const VIDEO_GONE = 'Không phát được video của đề này. Video không được giữ cùng bài, nên chỉ xem lại được khi đề còn trong thư viện.';

  /** Tranh hoặc tài liệu của câu, đọc từ chính bài làm (bộ máy tự lấy từ đề trong thư viện nếu là bài cũ). */
  function sessionMediaUrl(sessionId, name) {
    return TA.sw.api.url(`/sessions/${encodeURIComponent(sessionId)}/media`, { name });
  }

  function renderPromptBlock(item, snapshot, { videoGone = false, sessionId = '' } = {}) {
    if (!snapshot || !snapshot.data || !Array.isArray(snapshot.data.items)) return '';
    const srcItem = snapshot.data.items.find((x) => x && x.q === item.q);
    if (!srcItem) return '';

    if (snapshot.kind === 'video') {
      const txt = srcItem.text || {};
      const parts = [
        txt.reference_text && html`<p class="small" lang="en"><strong>Đoạn văn:</strong> ${txt.reference_text}</p>`,
        txt.context && html`<p class="small" lang="en"><strong>Tình huống:</strong> ${txt.context}</p>`,
        txt.question_text && html`<p class="small" lang="en"><strong>Câu hỏi:</strong> ${txt.question_text}</p>`,
      ].filter(Boolean);
      const hasImg = Boolean(srcItem.image);
      if (!parts.length && !hasImg) {
        // Đề video không kèm tranh hay chữ: chỉ còn đoạn đề trong video, cho xem lại đúng đoạn đó
        const hasPlay = Array.isArray(srcItem.play) && srcItem.play.length;
        if (!hasPlay) return '';
        return html`
          <div class="sw-rev-prompt">
            <h4 class="sw-rev-subhead">Đề bài</h4>
            ${videoGone
              ? html`<p class="small muted" data-sw-rev-media-gone>${VIDEO_GONE}</p>`
              : html`
                <p class="small muted">Đề này không có tranh hay chữ kèm theo, chỉ có đoạn đề trong video.</p>
                <div class="row-wrap"><button type="button" class="btn btn--sm" data-sw-vid-clip="prompt" data-sw-vid-q="${item.q}">${TA.icon('play')}Xem lại đề</button></div>`}
          </div>`;
      }
      return html`
        <div class="sw-rev-prompt" data-sel-ctx>
          <h4 class="sw-rev-subhead">Đề bài</h4>
          ${hasImg ? html`<img class="sw-rev-img" src="${sessionMediaUrl(sessionId, srcItem.image)}" alt="Ảnh đề câu ${item.q}" data-sw-gone="ảnh đề câu ${item.q}" loading="lazy">` : ''}
          ${parts}
        </div>`;
    }

    if (srcItem.task === 'read_aloud' && srcItem.reference_text) {
      return html`
        <div class="sw-rev-prompt" data-sel-ctx>
          <h4 class="sw-rev-subhead">Đề bài</h4>
          <p class="small" lang="en" data-sel-ctx>${srcItem.reference_text}</p>
        </div>`;
    }
    if (srcItem.task === 'describe_picture' && srcItem.image) {
      return html`
        <div class="sw-rev-prompt">
          <h4 class="sw-rev-subhead">Đề bài</h4>
          <img class="sw-rev-img" src="${sessionMediaUrl(sessionId, srcItem.image)}" alt="Tranh câu ${item.q}" data-sw-gone="tranh câu ${item.q}" loading="lazy">
        </div>`;
    }
    if (srcItem.task === 'respond_questions') {
      const q5 = snapshot.data.items.find((x) => x && x.q === 5);
      const ctxText = srcItem.context || (q5 && q5.context) || '';
      return html`
        <div class="sw-rev-prompt" data-sel-ctx>
          <h4 class="sw-rev-subhead">Đề bài</h4>
          ${ctxText ? html`<p class="xs muted" lang="en" data-sel-ctx>${ctxText}</p>` : ''}
          ${srcItem.question_text ? html`<p class="small" lang="en" data-sel-ctx>${srcItem.question_text}</p>` : ''}
        </div>`;
    }
    if (srcItem.task === 'respond_info') {
      const withDoc = snapshot.data.items.find((x) => x && x.task === 'respond_info' && (x.document_image || x.document_data));
      return html`
        <div class="sw-rev-prompt" data-sel-ctx>
          <h4 class="sw-rev-subhead">Đề bài</h4>
          ${srcItem.question_text ? html`<p class="small" lang="en" data-sel-ctx>${srcItem.question_text}</p>` : ''}
          ${withDoc && withDoc.document_image
            ? html`<details><summary class="xs muted">Xem tài liệu đính kèm</summary><img class="sw-rev-img" src="${sessionMediaUrl(sessionId, withDoc.document_image)}" alt="Tài liệu câu 8-10" data-sw-gone="tài liệu câu 8-10" loading="lazy"></details>`
            : ''}
        </div>`;
    }
    if (srcItem.question_text) {
      return html`
        <div class="sw-rev-prompt" data-sel-ctx>
          <h4 class="sw-rev-subhead">Đề bài</h4>
          <p class="small" lang="en" data-sel-ctx>${srcItem.question_text}</p>
        </div>`;
    }
    return '';
  }

  function renderGradeCard(item, g) {
    if (!g) return '';
    const top = MAX_SPEAKING_SCORE[item.task] || 3;
    const fb = g.feedback_vi || { strengths: [], issues: [], practice: [] };
    const scores = Array.isArray(g.scores) ? g.scores : [];
    const issues = Array.isArray(fb.issues) ? fb.issues : [];
    const strengths = Array.isArray(fb.strengths) ? fb.strengths : [];
    const practice = Array.isArray(fb.practice) ? fb.practice : [];
    const limitations = Array.isArray(g.limitations) ? g.limitations : [];
    const alts = Array.isArray(g.alternative_phrases)
      ? g.alternative_phrases.filter((a) => a && a.instead_of && a.say)
      : [];

    return html`
      <div class="sw-rubric-card">
        <div class="row-wrap sw-rubric-card__scores">
          ${scores.map((s) => html`
            <span class="chip chip--accent">${TA.sw.CRITERION_LABELS[s.criterion] || s.criterion}: ${s.score}/${top}</span>`)}
          <span class="xs muted">Độ tin cậy: ${TA.sw.CONFIDENCE_LABELS[g.confidence] || g.confidence || '—'}</span>
          ${g.needs_review ? html`<span class="chip chip--warn">Cần giáo viên xem lại</span>` : ''}
        </div>

        <details class="sw-feedback-details" open>
          <summary>Nhận xét chi tiết theo tiêu chí chấm</summary>
          <div class="stack-sm sw-feedback-body">
            ${strengths.length ? html`<p class="small"><strong>Điểm tốt:</strong> ${strengths.join('; ')}</p>` : ''}
            ${issues.length ? html`
              <ul class="sw-issue-list small">
                ${issues.map((iss) => html`
                  <li>
                    ${iss.timestamp_s !== null && iss.timestamp_s !== undefined ? html`
                      <button type="button" class="link-btn sw-mono" data-sw-seek-q="${item.q}" data-sw-seek-t="${iss.timestamp_s}" title="Nghe lại đoạn này">${fmt1(iss.timestamp_s)} s</button> ` : ''}
                    ${iss.quote ? html`<q lang="en">${iss.quote}</q>: ` : ''}
                    <span>${TA.sw.endSentence(iss.problem)}</span>
                    ${iss.fix ? html` <span class="sw-good-text">Cách sửa: ${iss.fix}</span>` : ''}
                  </li>`)}
              </ul>` : ''}
            ${practice.length ? html`<p class="small"><strong>Gợi ý luyện tập:</strong> ${practice.join('; ')}</p>` : ''}
            ${g.improved_answer_en ? renderModelAnswer(g) : ''}
            ${alts.length ? html`
              <div class="sw-alt-phrases">
                <p class="small"><strong>Cách nói tự nhiên hơn</strong> (từ chính câu của bạn):</p>
                <ul class="small sw-alt-list">
                  ${alts.map((a) => html`
                    <li>
                      <span class="muted">Thay</span> <q lang="en">${a.instead_of}</q>
                      <span class="muted">→</span> <q lang="en" class="sw-good-text" data-sel-ctx>${a.say}</q>
                      <button type="button" class="link-btn" data-sw-say data-text="${a.say}" data-kind="sentence" aria-label="Nghe câu này">${TA.icon('play')}Nghe</button>
                      ${a.note_vi ? html`<span class="xs muted"> · ${a.note_vi}</span>` : ''}
                    </li>`)}
                </ul>
              </div>` : ''}
            ${limitations.length ? html`<p class="xs muted">Giới hạn bằng chứng: ${limitations.join('; ')}</p>` : ''}
          </div>
        </details>
      </div>`;
  }

  /** Bài mẫu: số từ, thời gian nói ở khoảng 118 từ/phút, nút nghe giọng máy để nói theo (P6.3). */
  function renderModelAnswer(g) {
    const info = TA.sw.modelAnswerInfo(g.improved_answer_en);
    return html`
      <details class="sw-model-answer" open>
        <summary class="small">Bài mẫu gợi ý <span class="xs muted">· khoảng ${info.words} từ, nói trong khoảng ${info.seconds} giây</span></summary>
        <p class="sw-sample-text" lang="en" data-sel-ctx>${g.improved_answer_en}</p>
        <div class="row-wrap">
          <button type="button" class="btn btn--ghost btn--sm" data-sw-say data-text="${g.improved_answer_en}" data-kind="sentence">${TA.icon('play')}Nghe bài mẫu</button>
          <button type="button" class="btn btn--ghost btn--sm" data-sw-say data-text="${g.improved_answer_en}" data-kind="sentence" data-slow="1">Nghe chậm</button>
          <span class="xs muted">Nghe giọng máy rồi nói theo, bấm giờ cho vừa thời gian câu này.</span>
        </div>
      </details>`;
  }

  function renderScoreSummary(summaryObj) {
    const sc = summaryObj.score || {};
    const s = summaryObj.summary || {};
    const formatted = TA.sw.formatScoreRange(sc, { kind: 'speaking' });
    const top = Array.isArray(s.top_priorities) ? s.top_priorities.slice(0, 3) : [];
    const strengths = Array.isArray(s.overall_strengths) ? s.overall_strengths : [];
    const plan = Array.isArray(s.study_plan_7_days) ? s.study_plan_7_days : [];
    const needReview = Array.isArray(s.items_needing_human_review) ? s.items_needing_human_review : [];
    const lo = Array.isArray(sc.scaled_range) ? sc.scaled_range[0] : null;
    const hi = Array.isArray(sc.scaled_range) ? sc.scaled_range[1] : null;

    return html`
      <div class="sw-score-summary">
        <div class="sw-score-hero">
          ${lo != null && hi != null ? html`
            <div class="sw-score-hero__big">
              <span data-sw-count-lo="${lo}">${lo}</span>–<span data-sw-count-hi="${hi}">${hi}</span>
            </div>
            ${formatted.levels ? html`<span class="chip chip--accent">${formatted.levels}</span>` : ''}
            ${formatted.raw ? html`<span class="small muted">Tổng thô ${formatted.raw}</span>` : ''}` : html`
            <div class="sw-score-hero__big">${sc.raw_total}/${sc.raw_max}</div>
            <span class="small muted">điểm thô (bài luyện câu lẻ)</span>`}
        </div>
        ${sc.label ? html`<p class="xs sw-warn-text">${sc.label}</p>` : ''}
        ${top.length ? html`
          <div class="sw-priorities">
            <h3 class="sw-rev-subhead">${top.length > 1 ? `${top.length} việc nên luyện nhất` : 'Việc nên luyện nhất'}</h3>
            <ol class="small">${top.map((p) => html`<li>${p}</li>`)}</ol>
          </div>` : ''}
        ${strengths.length ? html`
          <details>
            <summary class="small">Điểm mạnh tổng thể</summary>
            <ul class="small">${strengths.map((p) => html`<li>${p}</li>`)}</ul>
          </details>` : ''}
        ${plan.length ? html`
          <details>
            <summary class="small">Kế hoạch luyện 7 ngày</summary>
            <ul class="small">${plan.map((p) => html`<li>${p}</li>`)}</ul>
          </details>` : ''}
        ${needReview.length ? html`<p class="xs muted">Câu nên nhờ giáo viên xem thêm: ${needReview.join(', ')}.</p>` : ''}
        ${s.confidence_note ? html`<p class="xs muted">${s.confidence_note}</p>` : ''}
      </div>`;
  }

  TA.registry.page({
    id: 'sw-review',
    path: '/sw/review/:id',
    title: 'Xem lại Speaking',
    render() {
      if (!TA.sw || !TA.sw.enabled) return renderOffline();
      return renderShell();
    },
    mount(root, ctx) {
      if (!TA.sw || !TA.sw.enabled) return;

      const sessionId = ctx.params.id || '';
      const $ = (sel) => root.querySelector(sel);

      let alive = true;
      let pollTimer = null;
      let asr = null;   // mô hình nghe: lần phân tích đầu tiên phải tải về
      let wordStopTimer = null;
      let videoStopAt = null;
      let videoSegs = [];     // các đoạn video còn lại sau đoạn đang phát
      let videoGone = false;  // video của đề không còn (đề đã bị xoá khỏi thư viện)
      const actionToasts = [];
      let gradeHost = null;   // khối chấm điểm: mount một lần, giữ qua các lần vẽ lại
      let gradeHandle = null;
      let snapshot = null;
      let session = null;
      let analysisMap = {};
      let gradesMap = {};
      let gradeSummary = null;
      let queue = { queued: [], running: null };
      let markedCorrect = new Set();
      let countedScore = false;
      const selfChecksMap = {};

      const audioBar = $('[data-sw-rev-audio-bar]');
      const audioEl = $('[data-sw-rev-audio]');
      const audioTitle = $('[data-sw-rev-audio-title]');
      const videoCard = $('[data-sw-rev-video-card]');
      const videoEl = $('[data-sw-rev-video]');
      const videoTitle = $('[data-sw-rev-video-title]');

      const rowsKey = `speaking:${sessionId}`;
      let remembered = TA.sw.takeReviewRows ? TA.sw.takeReviewRows(rowsKey) : null;

      ctx.cleanup(() => {
        alive = false;
        if (TA.sw.saveReviewRows) TA.sw.saveReviewRows(rowsKey, root);
        if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
        if (wordStopTimer) { clearTimeout(wordStopTimer); wordStopTimer = null; }
        while (actionToasts.length) {
          const dismiss = actionToasts.pop();
          try { if (typeof dismiss === 'function') dismiss(); } catch { /* ignore */ }
        }
        if (audioEl) { try { audioEl.pause(); audioEl.removeAttribute('src'); } catch { /* ignore */ } }
        if (videoEl) { try { videoEl.pause(); videoEl.removeAttribute('src'); } catch { /* ignore */ } }
      });

      if (videoEl) {
        const onTime = () => {
          if (videoStopAt !== null && videoEl.currentTime >= videoStopAt) {
            const next = videoSegs.shift();
            if (next) {
              videoEl.currentTime = next[0];
              videoStopAt = next[1];
              return;
            }
            videoEl.pause();
            videoStopAt = null;
          }
        };
        videoEl.addEventListener('timeupdate', onTime);
        ctx.cleanup(() => videoEl.removeEventListener('timeupdate', onTime));
        // Video không mở được (đề đã xoá): bỏ khung phát chết, các nút xem lại đổi thành lời báo
        const onVideoError = () => {
          if (!alive || !videoEl.getAttribute('src')) return;
          videoGone = true;
          if (videoCard) videoCard.hidden = true;
          if (session) renderItemsList();
        };
        videoEl.addEventListener('error', onVideoError);
        ctx.cleanup(() => videoEl.removeEventListener('error', onVideoError));
      }

      // Ảnh của đề không còn: thay ảnh hỏng bằng lời báo ngắn
      const onImgError = (e) => {
        const img = e.target;
        if (!img || img.tagName !== 'IMG' || !img.classList || !img.classList.contains('sw-rev-img')) return;
        const note = document.createElement('p');
        note.className = 'small muted';
        note.setAttribute('data-sw-rev-media-gone', '');
        note.textContent = mediaGone(img.getAttribute('data-sw-gone') || 'ảnh này');
        if (img.parentNode) img.parentNode.replaceChild(note, img);
      };
      root.addEventListener('error', onImgError, true);
      ctx.cleanup(() => root.removeEventListener('error', onImgError, true));

      async function loadAudioFor(q) {
        if (!audioEl || !audioBar) return null;
        audioBar.hidden = false;
        if (audioTitle) audioTitle.textContent = `Câu ${q}: bản ghi của bạn`;
        if (audioEl.dataset.q !== String(q)) {
          audioEl.dataset.q = String(q);
          audioEl.src = audioUrl(sessionId, q);
          await new Promise((resolve) => {
            audioEl.addEventListener('loadedmetadata', resolve, { once: true });
            audioEl.addEventListener('error', resolve, { once: true });
          });
        }
        return audioEl;
      }

      /** Dừng video đang phát để tiếng bản ghi không chồng lên. */
      function stopVideo() {
        videoStopAt = null;
        videoSegs = [];
        if (videoEl) { try { videoEl.pause(); } catch { /* ignore */ } }
      }

      async function playAnswer(q, from = 0, duration = null) {
        if (wordStopTimer) { clearTimeout(wordStopTimer); wordStopTimer = null; }
        stopVideo();
        const el = await loadAudioFor(q);
        if (!el) return;
        el.currentTime = Math.max(0, Number(from) || 0);
        const p = el.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
        if (duration && duration > 0) {
          wordStopTimer = setTimeout(() => { try { el.pause(); } catch { /* ignore */ } }, duration * 1000);
        }
      }

      /** Phát lần lượt các đoạn video đã đánh dấu (một đoạn hay nhiều đoạn). */
      function playVideoClip(title, segments) {
        if (!videoEl || !videoCard || !Array.isArray(segments)) return;
        const segs = segments
          .filter((r) => Array.isArray(r) && r.length >= 2)
          .map((r) => [Number(r[0]), Number(r[1])])
          .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a);
        if (!segs.length) return;
        if (wordStopTimer) { clearTimeout(wordStopTimer); wordStopTimer = null; }
        if (audioEl) { try { audioEl.pause(); } catch { /* ignore */ } }
        const [start, end] = segs[0];
        videoSegs = segs.slice(1);
        videoCard.hidden = false;
        if (videoTitle) videoTitle.textContent = title;
        videoEl.currentTime = start;
        videoStopAt = end;
        const p = videoEl.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
        if (typeof videoCard.scrollIntoView === 'function') videoCard.scrollIntoView({ behavior: TA.motion && typeof TA.motion.scrollBehavior === 'function' ? TA.motion.scrollBehavior() : 'auto', block: 'nearest' });
      }

      function activePhoneFlags(summary, q) {
        const flags = (summary && summary.phone_level && Array.isArray(summary.phone_level.flags))
          ? summary.phone_level.flags : [];
        return flags.filter((f) => !markedCorrect.has(flagKey(q, f)));
      }

      function renderTranscript(summary, q) {
        if (!summary.words || !summary.words.length) {
          return html`<p class="sw-transcript" lang="en" data-sel-ctx style="user-select:text;-webkit-user-select:text">${summary.transcript || ''}</p>`;
        }
        const flagged = new Map();
        for (const f of activePhoneFlags(summary, q)) {
          if (f.word_pos !== null && f.word_pos !== undefined) {
            flagged.set(f.word_pos, [...(flagged.get(f.word_pos) || []), `/${f.ipa}/`]);
          }
        }
        return html`
          <p class="sw-transcript" lang="en" data-sel-ctx style="user-select:text;-webkit-user-select:text">
            ${summary.words.map((w, idx) => {
              // Không có tiếng nào ứng với từ này: không phát được, cũng không tính là lời người học
              if (w.unheard) return html`${idx ? ' ' : ''}<span class="sw-word is-unheard" title="Không nghe thấy từ này trong bản ghi, có thể máy tự thêm.">${w.w}</span>`;
              const pct = Math.round((Number(w.p) || 0) * 100);
              const low = Number(w.p) < Number(summary.low_conf_p || 0.6);
              const phones = flagged.get(idx);
              const cls = phones ? (low ? 'sw-word is-low is-phone' : 'sw-word is-phone')
                : low ? 'sw-word is-low' : 'sw-word';
              const tip = phones
                ? `Có âm cần nghe lại: ${phones.join(', ')}. Bấm để nghe.`
                : low ? `Máy nghe không chắc (${pct}%). Bấm để nghe lại.` : `Độ tin cậy ${pct}%. Bấm để nghe lại.`;
              return html`${idx ? ' ' : ''}<button
                type="button"
                class="${cls}"
                title="${tip}"
                data-sw-play-word-q="${q}"
                data-sw-word-start="${w.start}"
                data-sw-word-end="${w.end}"
                style="user-select:text;-webkit-user-select:text"
              >${w.w}</button>`;
            })}
          </p>
          ${summary.transcript ? html`<details><summary class="xs muted">Bản chữ liền (dễ bôi đen)</summary><p class="sw-transcript small" lang="en" data-sel-ctx style="user-select:text;-webkit-user-select:text;margin-top:6px">${summary.transcript}</p></details>` : ''}`;
      }

      function renderPhoneFlags(summary, q) {
        const level = summary.phone_level || {};
        if (!level.status || level.status === 'absent') return '';
        if (level.status !== 'ok') {
          return level.reason ? html`<p class="xs muted">Chưa xét phát âm theo từng âm: ${plainReason(level.reason)}.</p>` : '';
        }
        const flags = Array.isArray(level.flags) ? level.flags : [];
        if (!flags.length) {
          return html`<p class="xs muted">Máy không gắn cờ âm nào trong câu này (máy chỉ bắt một phần lỗi rõ nhất).</p>`;
        }
        const precision = level.precision ? Math.round(level.precision * 10) : 6;
        return html`
          <div class="sw-phone-flags">
            <h4 class="sw-rev-subhead">Âm có thể chưa chuẩn</h4>
            <p class="xs muted">Khoảng ${precision}/10 cờ là lỗi thật. Bấm Nghe để tự kiểm; nếu bạn phát âm ổn, bấm "Âm này đúng".</p>
            <ul class="sw-phone-list">
              ${flags.map((f, idx) => {
                const marked = markedCorrect.has(flagKey(q, f));
                const tip = !marked && TA.sw.PHONE_TIPS[f.phone] ? TA.sw.PHONE_TIPS[f.phone] : '';
                return html`
                  <li class="sw-phone-item${marked ? ' is-marked' : ''}">
                    <div class="sw-phone-item__row">
                      <span class="small">
                        <strong lang="en">${f.word}</strong>
                        <span class="sw-ipa" lang="en"> /${f.ipa}/</span>
                        ${marked ? html`<span class="xs muted"> · đã đánh dấu là đúng</span>` : f.heard_ipa ? html` nghe giống <span class="sw-ipa" lang="en">/${f.heard_ipa}/</span>` : ''}
                        <span class="xs muted sw-mono"> · ${fmt1(f.start)} s</span>
                      </span>
                      <div class="row-wrap">
                        <button type="button" class="btn btn--ghost btn--sm" data-sw-play-word-q="${q}" data-sw-word-start="${f.start}" data-sw-word-end="${f.end}">${TA.icon('play')}Nghe</button>
                        <button type="button" class="btn btn--ghost btn--sm" data-sw-phone-toggle="${q}" data-sw-phone-idx="${idx}" aria-pressed="${marked ? 'true' : 'false'}">${marked ? 'Bỏ đánh dấu' : 'Âm này đúng'}</button>
                      </div>
                    </div>
                    ${tip ? html`<p class="xs muted sw-phone-tip">Gợi ý: ${tip}</p>` : ''}
                  </li>`;
              })}
            </ul>
          </div>`;
      }

      function renderAnalysisBlock(summary, q) {
        // Tốc độ và từ đệm đã có trong khối "Độ trôi chảy" thì không lặp lại thành chip.
        const inFluency = TA.sw.fluencyLines(summary).length > 0;
        const flags = Array.isArray(summary.flags) ? summary.flags : [];
        const unheard = (summary.words || []).filter((w) => w.unheard).length;
        const metrics = [
          summary.response_latency_s != null && `Bắt đầu sau ${fmt1(summary.response_latency_s)} s`,
          !inFluency && summary.speech_rate_wpm != null && `Tốc độ ${Math.round(summary.speech_rate_wpm)} từ/phút`,
          speechLevelWord(summary.speech_level_dbfs) && `Mức nói: ${speechLevelWord(summary.speech_level_dbfs)}`,
          summary.long_pause_count != null && `Ngừng quá 1 giây: ${summary.long_pause_count}`,
          !inFluency && summary.filled_pauses != null && `Từ đệm: ${summary.filled_pauses}`,
          summary.match_rate != null && `Khớp đề ${Math.round(summary.match_rate * 100)}%`,
          summary.facts_total ? `Thông tin đúng ${summary.facts_found}/${summary.facts_total}` : null,
        ].filter(Boolean);

        return html`
          <div class="sw-analysis-block">
            <h4 class="sw-rev-subhead">${summary.transcript ? 'Máy nghe được (bấm từ để nghe lại)' : 'Chỉ số phân tích'}</h4>
            ${flags.includes('noisy') ? html`<p class="small callout callout--warn" data-sw-noisy>Bản ghi rất ồn nên lời chép và các chỉ số dưới đây có thể sai. Hãy nghe lại bản ghi; lần sau ghi ở chỗ yên hơn hoặc để mic gần miệng hơn.</p>` : ''}
            ${summary.transcript ? renderTranscript(summary, q) : summary.status === 'ok' ? html`<p class="small muted" data-sw-no-words>Máy không nghe ra từ nào trong bản ghi này.</p>` : ''}
            ${unheard ? html`<p class="xs muted">Chữ gạch ngang (${unheard} từ): không nghe thấy trong bản ghi, có thể máy tự thêm; không tính vào tốc độ nói.</p>` : ''}
            ${summary.low_conf_count ? html`<p class="xs muted">Từ tô màu (${summary.low_conf_count}/${summary.words.length} từ): máy nghe chưa chắc chắn.</p>` : ''}
            ${renderPhoneFlags(summary, q)}
            ${metrics.length ? html`<div class="row-wrap sw-metric-chips">${metrics.map((m) => html`<span class="chip chip--outline">${m}</span>`)}</div>` : ''}
            ${renderFluency(summary)}
          </div>`;
      }

      function renderFluency(summary) {
        const lines = TA.sw.fluencyLines(summary);
        if (!lines.length) return '';
        return html`
          <div class="sw-fluency">
            <h4 class="sw-rev-subhead">Độ trôi chảy (tham khảo)</h4>
            <ul class="small sw-fluency__list">
              ${lines.map((l) => html`<li><strong>${l.label}:</strong> ${l.value}<span class="xs muted"> · ${l.ref}</span></li>`)}
            </ul>
            <p class="xs muted">Mức tham chiếu lấy từ nghiên cứu về người học tiếng Anh, không phải ngưỡng chấm của ETS; điểm vẫn do bộ chấm quyết định theo toàn bài.</p>
          </div>`;
      }

      function renderAnalysisError(raw, q) {
        const info = TA.sw.analysisErrorInfo(raw);
        return html`
          <div class="stack-sm sw-analysis-error">
            <div class="row-wrap">
              <p class="small sw-error-text">${info.message}</p>
              <button type="button" class="btn btn--sm" data-sw-reanalyze-q="${q}">${TA.icon('repeat')}Phân tích lại câu ${q}</button>
            </div>
            ${info.detail ? html`
              <details class="sw-analysis-error__more">
                <summary class="xs muted">Chi tiết kỹ thuật</summary>
                <p class="xs muted sw-mono sw-analysis-error__detail" lang="en">${info.detail}</p>
              </details>` : ''}
          </div>`;
      }

      function renderItemRow(item, openSet) {
        const g = gradesMap[item.q];
        const a = analysisMap[item.q] || {};
        const top = MAX_SPEAKING_SCORE[item.task] || 3;
        const isVideo = snapshot && snapshot.kind === 'video';
        const done = Boolean(session && session.completed_at);
        const snapItem = snapshot && snapshot.data && Array.isArray(snapshot.data.items)
          ? snapshot.data.items.find((x) => x && x.q === item.q) : null;
        const timingItem = isVideo ? snapItem : null;
        const scRecord = selfChecksMap[item.q] || selfChecksMap[String(item.q)] || null;
        const selfChip = TA.swSelfCheck ? TA.swSelfCheck.renderSelfCheckChip(item.task, scRecord) : '';
        const retryOneHref = TA.swGuide && session && session.exam_id
          ? TA.swGuide.retryRoute('speaking', session.exam_id, [item.q], { selfStudy: true })
          : '#/sw';

        const scoreChip = g
          ? html`<span class="chip chip--accent">${(g.scores || []).map((s) => (s.criterion === 'holistic' ? `${s.score}/${top}` : `${TA.sw.CRITERION_LABELS[s.criterion] || s.criterion} ${s.score}/${top}`)).join(' · ')}</span>`
          : '';

        const statusChips = [];
        if (!item.has_audio) {
          statusChips.push(html`<span class="chip chip--outline">Chưa ghi</span>`);
        } else {
          for (const f of item.flags || []) {
            if (TA.sw.INFO_FLAGS.has(f) || statusChips.length >= 2) continue;
            const lb = TA.sw.FLAG_LABELS[f] || f;
            const text = f === 'overrun' && item.overrun_s ? `${lb} ${fmt1(item.overrun_s)} s` : lb;
            statusChips.push(html`<span class="chip ${f === 'overrun' ? 'chip--danger' : 'chip--warn'}">${text}</span>`);
          }
          const running = queue.running === item.q;
          if (statusChips.length < 2 && (running || (a.status && a.status !== 'analyzed'))) {
            statusChips.push(html`<span class="chip ${a.status === 'failed' ? 'chip--danger' : 'chip--info'}">${running ? 'Đang phân tích…' : TA.sw.ANALYSIS_LABELS[a.status] || a.status}</span>`);
          }
        }

        return html`
          <details class="card sw-qrow" data-sw-qrow="${item.q}" ${openSet.has(item.q) ? 'open' : ''}>
            <summary class="sw-qrow__summary">
              <span class="sw-qrow__name">
                <strong>Câu ${item.q}</strong>
                <span class="xs muted">${TA.sw.taskLabel(item.task)}</span>
              </span>
              <span class="row-wrap sw-qrow__chips">
                ${scoreChip}
                ${selfChip}
                ${statusChips}
                ${item.has_audio ? html`
                  <button type="button" class="btn btn--ghost btn--sm" data-sw-listen-q="${item.q}">${TA.icon('play')}Nghe</button>` : ''}
              </span>
            </summary>
            <div class="stack sw-qrow__body">
              <div data-sw-part="main">
              ${item.duration_s !== null && item.duration_s !== undefined ? html`
                <div class="row-wrap">
                  <span class="chip chip--outline">Đã nói ${fmt1(item.duration_s)} s / ${item.expected_resp_s} s</span>
                  ${(item.flags || []).filter((f) => !TA.sw.INFO_FLAGS.has(f)).map((f) => html`
                    <span class="chip ${f === 'overrun' ? 'chip--danger' : 'chip--warn'}">${TA.sw.FLAG_LABELS[f] || f}</span>`)}
                </div>` : ''}

              ${renderPromptBlock(item, snapshot, { videoGone, sessionId })}
              ${renderGradeCard(item, g)}
              ${a.summary ? renderAnalysisBlock(a.summary, item.q) : ''}
              ${a.status === 'failed' ? renderAnalysisError(a.error, item.q) : ''}

              ${item.has_tail && (item.flags || []).includes('overrun') ? html`
                <details>
                  <summary class="xs muted">Nghe phần nói quá giờ (không tính điểm)</summary>
                  <audio controls preload="none" src="${audioUrl(sessionId, item.q, true)}" aria-label="Phần nói quá giờ câu ${item.q}"></audio>
                </details>` : ''}

              ${isVideo && done && timingItem ? html`
                ${timingItem.text && timingItem.text.sample_answer_text ? html`
                  <details>
                    <summary class="small">Lời trả lời mẫu của video</summary>
                    <p class="sw-sample-text" lang="en" data-sel-ctx>${timingItem.text.sample_answer_text}</p>
                  </details>` : ''}
                ${videoGone && ((timingItem.sample_answer && timingItem.sample_answer.length) || (timingItem.teacher_review && timingItem.teacher_review.length)) ? html`
                  <p class="small muted" data-sw-rev-media-gone>${VIDEO_GONE}</p>` : html`
                <div class="row-wrap">
                  ${timingItem.sample_answer && timingItem.sample_answer.length ? html`
                    <button type="button" class="btn btn--sm" data-sw-vid-clip="sample" data-sw-vid-q="${item.q}">${TA.icon('play')}Xem trả lời mẫu</button>` : ''}
                  ${timingItem.teacher_review && timingItem.teacher_review.length ? html`
                    <button type="button" class="btn btn--sm" data-sw-vid-clip="review" data-sw-vid-q="${item.q}">${TA.icon('play')}Xem giáo viên chữa</button>` : ''}
                </div>`}
              ` : ''}
              </div>

              <div data-sw-part="self">
              ${TA.swSelfCheck ? TA.swSelfCheck.renderSelfCheckCard({
                kind: 'speaking',
                item: snapItem ? { ...snapItem, ...item } : item,
                timingItem,
                record: scRecord,
                aiGrade: g || null,
                retryHref: retryOneHref,
                // Biết chắc câu không có tranh (đề video chỉ có đoạn đề trong video): khung tự rà nói "theo đề"
                hasPicture: snapItem ? Boolean(snapItem.image) : undefined,
              }) : ''}
              </div>

              <div data-sw-part="note">
              ${TA.quickNote ? TA.quickNote.render((TA.store && TA.store.get ? TA.store.get() : null) || ctx.state, {
                ref: {
                  kind: 'sw-speaking',
                  targetId: String(sessionId),
                  subId: `q${item.q}`,
                  label: `Speaking #${sessionId} · Câu ${item.q}`,
                  href: `#/sw/review/${sessionId}`,
                },
                tags: ['sw', 'speaking'],
              }) : ''}
              </div>
            </div>
          </details>`;
      }

      /** Câu đã ghi nhưng phân tích lỗi (máy chưa nghe được), khác với câu chưa ghi hay câu nói chưa tốt. */
      function failedQuestions() {
        return (session ? session.items || [] : [])
          .filter((i) => i.has_audio && ((analysisMap[i.q] || {}).status || i.status) === 'failed')
          .map((i) => i.q);
      }

      function updateRetryWeakButton() {
        if (!session) return;
        const btn = $('[data-sw-retry-weak]');
        const reAll = $('[data-sw-rev-reanalyze-all]');
        const weak = btn && TA.swGuide && session.exam_id
          ? TA.swGuide.weakQuestions({ kind: 'speaking', items: session.items || [], gradesMap, selfChecksMap })
          : [];
        if (btn && TA.swGuide && session.exam_id) {
          if (!weak.length) {
            btn.hidden = true;
          } else {
            btn.href = TA.swGuide.retryRoute('speaking', session.exam_id, weak, { selfStudy: true });
            // Chỉ toàn câu chưa ghi (bài dừng giữa chừng, chưa có điểm): không gọi chúng là "chưa tốt"
            const unrecorded = new Set((session.items || []).filter((i) => i.has_audio === false).map((i) => Number(i.q)));
            const onlyMissing = weak.every((q) => unrecorded.has(q));
            btn.innerHTML = String(onlyMissing
              ? html`${TA.icon('repeat')}Làm nốt ${weak.length} câu chưa ghi`
              : html`${TA.icon('repeat')}Luyện lại ${weak.length} câu chưa tốt`);
            btn.hidden = false;
          }
        }
        if (reAll) {
          // Khi chỉ còn lỗi phân tích (không câu nào yếu), "Phân tích lại" là việc chính: nút nổi bật, chỉ đưa lại các câu lỗi
          const failed = failedQuestions();
          const main = failed.length > 0 && !weak.length;
          reAll.hidden = !(session.items || []).some((i) => i.has_audio);
          reAll.classList.toggle('btn--primary', main);
          reAll.classList.toggle('btn--ghost', !main);
          if (main) reAll.dataset.swFailed = failed.join(',');
          else delete reAll.dataset.swFailed;
          reAll.title = main ? `Phân tích lại câu ${failed.join(', ')}` : '';
        }
      }

      function renderSummarySection() {
        const box = $('[data-sw-rev-summary]');
        if (!box || !session) return;
        const recorded = (session.items || []).filter((i) => i.has_audio);
        const spoken = recorded.reduce((sum, i) => sum + (Number(i.duration_s) || 0), 0);
        const overruns = (session.items || []).filter((i) => (i.flags || []).includes('overrun')).length;
        const analyzedCount = recorded.filter((i) => (analysisMap[i.q] || {}).status === 'analyzed').length;
        const failedCount = recorded.filter((i) => ((analysisMap[i.q] || {}).status || i.status) === 'failed').length;
        const st = TA.sw.attemptStatus({ ...session, kind: 'speaking', summary: gradeSummary, analyzed_count: analyzedCount, failed_count: failedCount, recorded_count: recorded.length });
        const scSum = TA.swGuide ? TA.swGuide.summarizeSelfChecks(session.items || [], selfChecksMap) : null;
        const failedItems = recorded.filter((i) => ((analysisMap[i.q] || {}).status || i.status) === 'failed');
        const failCause = failedItems.length ? TA.sw.analysisErrorInfo((analysisMap[failedItems[0].q] || {}).error).message : '';
        const waiting = queue.running !== null || (Array.isArray(queue.queued) && queue.queued.length > 0);
        const gradeBlocked = TA.sw.speakingGradeBlock(session.items || [], analysisMap);
        // Bài bị ngắt giữa chừng (đóng trang, rời phòng) nhưng đã ghi được một phần: cho nộp riêng các câu đã ghi
        const missingQs = (session.items || []).filter((i) => !i.has_audio).map((i) => i.q);
        const canFinish = !session.completed_at && !gradeSummary && recorded.length > 0 && missingQs.length > 0;
        // Phiên dừng trước khi ghi xong câu đầu (đóng trang, rời phòng): không có gì để chấm, chỉ đường làm lại.
        const nothingRecorded = !recorded.length && !session.completed_at && !gradeSummary;
        const redoHref = nothingRecorded && session.exam_id
          ? (TA.swGuide && session.practice && Array.isArray(session.questions) && session.questions.length
            ? TA.swGuide.retryRoute('speaking', session.exam_id, session.questions, { selfStudy: false })
            : `#/sw/speaking/${encodeURIComponent(session.exam_id)}`)
          : '';

        const markup = String(html`
          <div class="stack">
            <div class="row-wrap sw-rev-meta">
              <span class="chip ${st.chip}">${st.label}</span>
              ${session.practice ? html`<span class="chip chip--outline">Bài luyện: câu ${(session.questions || []).join(', ')}</span>` : ''}
              <span class="xs muted">${TA.sw.formatDateTime(session.created_at)}</span>
              <span class="xs muted sw-mono">Mã ${session.id}</span>
            </div>
            <div class="row-wrap sw-metric-chips">
              <span class="chip chip--outline">Đã ghi ${recorded.length}/${(session.items || []).length} câu</span>
              <span class="chip chip--outline">Thời gian nói ${TA.sw.formatDuration(spoken)}</span>
              <span class="chip ${overruns ? 'chip--warn' : 'chip--outline'}">${overruns ? `Quá giờ ${overruns} câu` : 'Không quá giờ'}</span>
              ${recorded.length ? html`<span class="chip ${analyzedCount === recorded.length ? 'chip--accent' : 'chip--info'}">Phân tích ${analyzedCount}/${recorded.length} câu</span>` : ''}
              ${scSum && scSum.checkedCount ? html`<span class="chip chip--info" data-sw-sc-summary>Tự rà ${scSum.checkedCount}/${scSum.total} câu${scSum.scoredCount ? ` · ${scSum.rawScore}/${scSum.rawMax} điểm` : ''}</span>` : ''}
            </div>
            ${failCause ? html`<p class="small sw-error-text" data-sw-rev-fail-cause>Câu ${failedItems.map((i) => i.q).join(', ')} phân tích lỗi: ${failCause}</p>` : ''}
            ${canFinish ? html`
              <div class="stack-sm sw-rev-finish" data-sw-rev-finish>
                <p class="small">Bài này dừng giữa chừng: câu ${missingQs.join(', ')} chưa ghi. Muốn chấm phần đã nói thì nộp riêng các câu đã ghi.</p>
                <div class="row-wrap"><button type="button" class="btn btn--primary btn--sm" data-sw-rev-finish-btn>${TA.icon('check')}Nộp phần đã nói (${recorded.length} câu)</button></div>
              </div>` : ''}
            ${waiting && TA.sw.asrText(asr) ? html`<p class="small muted" data-sw-rev-asr role="status">${TA.sw.asrText(asr)}</p>` : ''}
            ${nothingRecorded ? html`
              <div class="sw-rev-empty stack-sm" data-sw-rev-empty>
                <p class="small">Bài này chưa có bản ghi nào: phiên đã dừng trước khi ghi xong câu đầu tiên, nên chưa có gì để phân tích hay chấm.</p>
                <div class="row-wrap">
                  ${redoHref ? html`<a class="btn btn--primary btn--sm" href="${redoHref}">${TA.icon('repeat')}Làm lại bài này</a>` : ''}
                  <a class="btn btn--ghost btn--sm" href="#/sw?tab=attempts">Về Bài đã làm</a>
                </div>
              </div>` : ''}
            <div data-sw-rev-score-slot>
              ${gradeSummary ? renderScoreSummary(gradeSummary) : ''}
            </div>
          </div>`);
        // Không có gì đổi thì để nguyên khối tổng kết (giữ tiêu điểm, khối chấm điểm đang chạy)
        const summaryChanged = box.__swMarkup !== markup;
        if (summaryChanged) {
          box.innerHTML = markup;
          box.__swMarkup = markup;
        }

        if (summaryChanged && gradeSummary && !countedScore && ctx.animate && TA.motion && (typeof TA.motion.isFull === 'function' ? TA.motion.isFull() : !TA.motion.reduced())) {
          countedScore = true;
          const loEl = box.querySelector('[data-sw-count-lo]');
          const hiEl = box.querySelector('[data-sw-count-hi]');
          if (loEl) TA.motion.countUp(loEl, Number(loEl.dataset.swCountLo), { duration: 240 });
          if (hiEl) TA.motion.countUp(hiEl, Number(hiEl.dataset.swCountHi), { duration: 240 });
        }

        const scoreSlot = box.querySelector('[data-sw-rev-score-slot]');
        if (nothingRecorded && gradeHost) {
          if (gradeHandle) gradeHandle.destroy();
          gradeHost = null;
          gradeHandle = null;
        }
        if (!gradeSummary && !nothingRecorded && scoreSlot && TA.swGrade) {
          // Vẽ lại (poll phân tích, tự rà, Kiểm tra lại điểm) chỉ chuyển khối chấm sang ô mới, không dựng lại:
          // dựng lại sẽ xoá lượt chấm tự động đang chạy và thông báo lỗi của nó.
          const graded = Object.keys(gradesMap).length;
          if (!gradeHost) {
            gradeHost = document.createElement('div');
            gradeHandle = TA.swGrade.mountGradeBlock(gradeHost, {
              kind: 'speaking',
              sessionId: session.id,
              totalCount: (session.items || []).length,
              gradedCount: graded,
              ctx,
              onDone: () => refresh(),
              blocked: gradeBlocked,
            });
          } else if (gradeHandle) {
            gradeHandle.update({ gradedCount: graded });
            gradeHandle.setBlocked(gradeBlocked);
          }
          if (gradeHost.parentNode !== scoreSlot) scoreSlot.appendChild(gradeHost);
        }
        if (gradeSummary && gradeHost) {
          if (gradeHandle) gradeHandle.destroy();
          gradeHost = null;
          gradeHandle = null;
        }

        const targetsBox = $('[data-sw-rev-targets]');
        if (targetsBox && TA.activeVocab) {
          const targets = TA.activeVocab.loadForSession('speaking', sessionId);
          if (targets.length) {
            const allTranscript = (session.items || [])
              .map((item) => {
                const a = analysisMap[item.q];
                const s = a && a.summary;
                if (!s) return '';
                if (s.transcript) return s.transcript;
                if (Array.isArray(s.words) && s.words.length) return s.words.map((w) => w.w || '').join(' ');
                return '';
              })
              .filter(Boolean)
              .join('\n');
            const targetsMarkup = allTranscript
              ? String(TA.activeVocab.renderReviewSummary(targets, allTranscript))
              : String(html`<section class="card sw-targets-review" aria-label="Từ đang học đã dùng"><p class="small muted">Từ đang học: ${targets.length} từ. Chưa có lời chép để đối chiếu.</p></section>`);
            if (targetsBox.__swMarkup !== targetsMarkup) {
              targetsBox.innerHTML = targetsMarkup;
              targetsBox.__swMarkup = targetsMarkup;
            }
            targetsBox.hidden = !targetsBox.innerHTML;
          } else {
            targetsBox.innerHTML = '';
            targetsBox.__swMarkup = '';
            targetsBox.hidden = true;
          }
        }
      }

      function renderItemsList() {
        const listEl = $('[data-sw-rev-items]');
        if (!listEl || !session) return;
        const hadRows = listEl.querySelector('[data-sw-qrow]');
        const prevOpen = hadRows
          ? new Set([...listEl.querySelectorAll('[data-sw-qrow][open]')].map((el) => Number(el.dataset.swQrow)))
          : new Set(remembered ? remembered.open : []);
        const restoreY = !hadRows && remembered ? remembered.scrollY : null;
        remembered = null;
        const markup = String(html`${(session.items || []).map((item) => renderItemRow(item, prevOpen))}`);
        // Chỉ vẽ lại phần đổi: chữ đang gõ, dấu tích, tiêu điểm, hàng đang mở và vị trí cuộn được giữ nguyên
        if (TA.swSelfCheck && TA.swSelfCheck.patchRows) TA.swSelfCheck.patchRows(listEl, markup, { open: prevOpen });
        else listEl.innerHTML = markup;
        const toggleBtn = $('[data-sw-rev-toggle-all]');
        const rows = [...listEl.querySelectorAll('[data-sw-qrow]')];
        if (toggleBtn && rows.length) toggleBtn.textContent = rows.every((r) => r.open) ? 'Đóng tất cả' : 'Mở tất cả';
        if (restoreY != null && typeof window !== 'undefined' && window.scrollTo) window.scrollTo(0, restoreY);
      }

      async function refresh() {
        if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
        // P1-9: chỉ nhánh phiên chính ném lỗi (để vòng poll thử lại); nhánh phân tích/điểm lỗi thoáng qua
        // thì giữ dữ liệu cũ thay vì làm sập cả vùng tổng kết
        const [ses, an, gr, fb, sc, asrNow] = await Promise.all([
          TA.sw.api.get(`/sessions/${encodeURIComponent(sessionId)}`),
          TA.sw.api.get(`/sessions/${encodeURIComponent(sessionId)}/analysis`).catch(() => null),
          TA.sw.api.get(`/sessions/${encodeURIComponent(sessionId)}/grades`).catch(() => null),
          TA.sw.api.get(`/sessions/${encodeURIComponent(sessionId)}/phone-feedback`).catch(() => ({ correct: [] })),
          TA.sw.api.get(`/sessions/${encodeURIComponent(sessionId)}/self-checks`).catch(() => ({ items: {} })),
          asr && asr.ready ? asr : TA.sw.api.get('/asr').catch(() => null),
        ]);
        if (!alive) return;
        session = ses;
        asr = asrNow;
        if (an) {
          analysisMap = Object.fromEntries((an.items || []).map((i) => [i.q, i]));
          queue = an.queue || { queued: [], running: null };
        }
        if (gr) {
          gradesMap = Object.fromEntries((gr.grades || []).map((g) => [g.q, g]));
          gradeSummary = gr.summary || null;
        }
        markedCorrect = new Set((fb.correct || []).map((c) => flagKey(c.q, c)));
        for (const k of Object.keys(selfChecksMap)) delete selfChecksMap[k];
        for (const [k, v] of Object.entries((sc && sc.items) || {})) selfChecksMap[Number(k)] = v;

        const titleEl = $('[data-sw-rev-title]');
        const subEl = $('[data-sw-rev-sub]');
        const retake = $('[data-sw-rev-retake]');
        const name = session.exam_title || session.test_id || 'Bài Speaking';
        if (titleEl) titleEl.textContent = name;
        if (subEl) subEl.textContent = `Xem lại bản ghi, số đo phát âm, tự rà theo tiêu chí chấm và điểm TOEIC Speaking.`;
        document.title = `${name} · Xem lại Speaking · Nhịp TOEIC`;
        if (retake && session.exam_id) {
          retake.href = `#/sw/speaking/${encodeURIComponent(session.exam_id)}`;
          retake.hidden = false;
        }
        updateRetryWeakButton();
        renderSummarySection();
        renderItemsList();

        if (queue.running !== null || (Array.isArray(queue.queued) && queue.queued.length > 0)) {
          schedulePoll(3000);
        } else if (!an) {
          schedulePoll(8000); // P1-9: nhánh phân tích vừa lỗi thoáng qua — thử lại thay vì kẹt ở "Đang phân tích…"
        }
      }

      // Poll tiếp khi còn câu đang phân tích. Một lần lỗi thoáng qua (502 khi bộ máy khởi động lại) thì
      // thử lại chậm hơn thay vì dừng hẳn và để trang kẹt ở "Đang phân tích…".
      function schedulePoll(delay) {
        if (pollTimer) clearTimeout(pollTimer);
        pollTimer = setTimeout(() => {
          pollTimer = null;
          refresh().catch(() => { if (alive) schedulePoll(8000); });
        }, delay);
      }

      // ---- Events ----
      ctx.on('click', '[data-sw-rev-toggle-all]', (e, btn) => {
        const rows = [...root.querySelectorAll('[data-sw-qrow]')];
        const openAll = rows.some((r) => !r.open);
        for (const r of rows) r.open = openAll;
        btn.textContent = openAll ? 'Đóng tất cả' : 'Mở tất cả';
      });

      // Nghe bài mẫu, cụm diễn đạt thay thế bằng giọng máy (TA.ui.speakFrom: data-text, data-slow).
      ctx.on('click', '[data-sw-say]', (e, btn) => {
        if (TA.ui && TA.ui.speakFrom) TA.ui.speakFrom(btn);
      });
      ctx.on('click', '[data-sw-listen-q]', (e, btn) => {
        e.preventDefault();
        e.stopPropagation();
        const q = Number(btn.dataset.swListenQ);
        if (Number.isInteger(q)) playAnswer(q, 0);
      });

      ctx.on('click', '[data-sw-seek-q]', (e, btn) => {
        const q = Number(btn.dataset.swSeekQ);
        const t = Number(btn.dataset.swSeekT);
        if (Number.isInteger(q) && Number.isFinite(t)) playAnswer(q, Math.max(0, t - 0.5));
      });

      ctx.on('click', '[data-sw-play-word-q]', (e, btn) => {
        if (typeof window !== 'undefined' && window.getSelection) {
          const selText = String(window.getSelection()).trim();
          if (selText) return;
        }
        const q = Number(btn.dataset.swPlayWordQ);
        const start = Number(btn.dataset.swWordStart) || 0;
        const end = Number(btn.dataset.swWordEnd) || start + 0.5;
        if (Number.isInteger(q)) playAnswer(q, Math.max(0, start - 0.3), Math.max(0.5, end - start + 0.7));
      });

      ctx.on('click', '[data-sw-phone-toggle]', async (e, btn) => {
        const q = Number(btn.dataset.swPhoneToggle);
        const idx = Number(btn.dataset.swPhoneIdx);
        const a = analysisMap[q];
        const f = a && a.summary && a.summary.phone_level && a.summary.phone_level.flags && a.summary.phone_level.flags[idx];
        if (!f) return;
        const key = flagKey(q, f);
        const wasMarked = markedCorrect.has(key);
        btn.disabled = true;
        try {
          if (wasMarked) {
            await TA.sw.api.del(`/sessions/${encodeURIComponent(sessionId)}/phone-feedback`, {
              query: { q, start: f.start, phone: f.phone },
            });
            markedCorrect.delete(key);
            TA.ui.toast(`Đã bỏ đánh dấu âm /${f.ipa}/.`);
          } else {
            await TA.sw.api.put(`/sessions/${encodeURIComponent(sessionId)}/phone-feedback`, {
              q,
              start: f.start,
              phone: f.phone,
              word: f.word,
              heard: f.heard || null,
              p_error: f.p_error ?? null,
            });
            markedCorrect.add(key);
            const dismiss = TA.ui.toast(`Đã ghi: âm /${f.ipa}/ trong "${f.word}" là đúng.`, {
              action: {
                label: 'Hoàn tác',
                run: async () => {
                  try {
                    await TA.sw.api.del(`/sessions/${encodeURIComponent(sessionId)}/phone-feedback`, {
                      query: { q, start: f.start, phone: f.phone },
                    });
                    markedCorrect.delete(key);
                    if (alive) renderItemsList();
                  } catch { /* ignore */ }
                },
              },
            });
            if (typeof dismiss === 'function') actionToasts.push(dismiss);
          }
          if (alive) renderItemsList();
        } catch (err) {
          btn.disabled = false;
          TA.ui.toast((err && (err.userMessage || err.message)) || 'Không lưu được lựa chọn về âm này.', { type: 'error' });
        }
      });

      ctx.on('click', '[data-sw-reanalyze-q]', async (e, btn) => {
        const q = Number(btn.dataset.swReanalyzeQ);
        btn.disabled = true;
        try {
          await TA.sw.api.post(`/sessions/${encodeURIComponent(sessionId)}/analyze`, {}, { query: { q } });
          TA.ui.toast(`Đã đưa câu ${q} vào hàng đợi phân tích lại.`);
          await refresh();
        } catch (err) {
          btn.disabled = false;
          TA.ui.toast((err && (err.userMessage || err.message)) || 'Không phân tích lại được.', { type: 'error' });
        }
      });

      ctx.on('click', '[data-sw-rev-reanalyze-all]', async (e, btn) => {
        btn.disabled = true;
        try {
          const only = String(btn.dataset.swFailed || '').split(',').filter(Boolean).map(Number);
          if (only.length) {
            for (const q of only) await TA.sw.api.post(`/sessions/${encodeURIComponent(sessionId)}/analyze`, {}, { query: { q } });
            TA.ui.toast(`Đã đưa câu ${only.join(', ')} vào hàng đợi phân tích lại.`);
          } else {
            await TA.sw.api.post(`/sessions/${encodeURIComponent(sessionId)}/analyze`, {});
            TA.ui.toast('Đã đưa toàn bộ câu vào hàng đợi phân tích lại.');
          }
          await refresh();
        } catch (err) {
          TA.ui.toast((err && (err.userMessage || err.message)) || 'Không phân tích lại được.', { type: 'error' });
        } finally {
          if (alive) btn.disabled = false;
        }
      });

      // Bài bị ngắt giữa chừng: nộp riêng các câu đã ghi để chấm, các câu chưa ghi bị bỏ khỏi bài này
      ctx.on('click', '[data-sw-rev-finish-btn]', async (e, btn) => {
        if (!session) return;
        const missing = (session.items || []).filter((i) => !i.has_audio).map((i) => i.q);
        const spoken = (session.items || []).filter((i) => i.has_audio).length;
        const ok = await TA.ui.confirm({
          title: 'Nộp phần đã nói?',
          message: `Câu ${missing.join(', ')} chưa ghi sẽ bị bỏ khỏi bài này. Nộp những câu đã nói để chấm?`,
          confirmLabel: 'Nộp phần đã nói',
        });
        if (!ok || !alive) return;
        btn.disabled = true;
        try {
          await TA.sw.api.post(`/sessions/${encodeURIComponent(sessionId)}/finish-recorded`, {});
          TA.ui.toast(`Đã nộp ${spoken} câu đã nói. Đang phân tích để chấm.`);
          await refresh();
        } catch (err) {
          if (alive) btn.disabled = false;
          TA.ui.toast((err && (err.userMessage || err.message)) || 'Không nộp được phần đã nói.', { type: 'error' });
        }
      });

      ctx.on('click', '[data-sw-vid-clip]', (e, btn) => {
        const q = Number(btn.dataset.swVidQ);
        const type = btn.dataset.swVidClip;
        const item = snapshot && snapshot.data && Array.isArray(snapshot.data.items)
          ? snapshot.data.items.find((x) => x && x.q === q) : null;
        if (!item) return;
        const segs = type === 'review' ? item.teacher_review : type === 'prompt' ? item.play : item.sample_answer;
        const label = type === 'review' ? `Câu ${q}: giáo viên chữa` : type === 'prompt' ? `Câu ${q}: đề bài` : `Câu ${q}: trả lời mẫu`;
        playVideoClip(label, segs);
      });

      ctx.on('click', '[data-sw-rev-video-close]', () => {
        stopVideo();
        if (videoCard) videoCard.hidden = true;
      });

      ctx.on('click', '[data-sw-rev-audio-close]', () => {
        if (audioEl) audioEl.pause();
        if (audioBar) audioBar.hidden = true;
      });

      const itemsContainer = $('[data-sw-rev-items]');
      if (itemsContainer && TA.swSelfCheck) {
        TA.swSelfCheck.bindSelfCheckEvents(itemsContainer, {
          kind: 'speaking',
          sessionId,
          selfChecksMap,
          onChange: () => {
            if (!alive) return;
            updateRetryWeakButton();
            renderSummarySection();
            renderItemsList();
          },
        });
        TA.swSelfCheck.guardUnsaved(ctx, root);
      }

      if (TA.quickNote) TA.quickNote.bind(root, ctx);

      // ---- Initial load ----
      // Không tải được: lời báo + nút Thử lại; bộ máy đang khởi động thì tự tải lại khi sẵn sàng (giao-dien-5)
      const loadFailure = TA.swSelfCheck && TA.swSelfCheck.loadGuard
        ? TA.swSelfCheck.loadGuard(ctx, {
          box: $('[data-sw-rev-summary]'),
          lede: $('[data-sw-rev-sub]'),
          reload: () => start(),
          fallback: 'Không tải được bài Speaking.',
        })
        : { fail() {} };
      function start() {
        return TA.sw.api.get(`/sessions/${encodeURIComponent(sessionId)}/exam`).then((snap) => {
          if (!alive) return;
          snapshot = snap;
          if (snap && snap.kind === 'video' && videoEl && snap.exam_id) {
            videoEl.src = TA.sw.api.url('/exam/video', { id: snap.exam_id });
          }
          return refresh();
        }).catch((err) => {
          if (!alive) return;
          loadFailure.fail(err);
        });
      }
      start();
    },
  });

  TA.swReview = {
    flagKey,
    speechLevelText,
    audioUrl,
  };
})(window.TA);
