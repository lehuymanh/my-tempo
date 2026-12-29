/** Phòng luyện TOEIC Speaking (#/sw/speaking/:id): gói đề & video có mốc, ghi âm 16 kHz mono và bảo vệ rời trang. */
(function (TA) {
  'use strict';

  const { html } = TA.h;

  // Thiếu dưới mức này (máy khựng thoáng qua lúc phân tích nền) thì không ngắt lượt thi: bộ máy vẫn gắn cờ timer_lag cho màn xem lại
  const MAX_SHORTFALL_S = 1;
  const MAX_GLITCHES = 5;
  const TARGET_DBFS = -24;
  const CLOCK_RECT = { x: 0.408, y: 0.819, w: 0.184, h: 0.097 };
  const SEEK_TIMEOUT_MS = 20000; // video trên máy tua chỉ mất vài trăm ms; quá 20 giây coi như video hỏng
  const HOLD_BACK_S = 0.3; // khung giữ sau đoạn đề lùi chừng này, chưa tới số đầu của đồng hồ video

  const PART_TITLES = {
    read_aloud: 'Read a Text Aloud',
    describe_picture: 'Describe a Picture',
    respond_questions: 'Respond to Questions',
    respond_info: 'Respond to Questions Using Information Provided',
    express_opinion: 'Express an Opinion',
  };

  function shouldMuteVideo({ phase, task, q, muteVisualTasks = true, userMuted = false } = {}) {
    if (userMuted) return true;
    if (phase === 'reading' || phase === 'prep' || phase === 'response') return true;
    const nq = Number(q);
    const isVisual = task === 'read_aloud' || task === 'describe_picture' || (nq >= 1 && nq <= 4);
    return Boolean(muteVisualTasks && isVisual);
  }

  function muteButtonState({ phase, task, q, muteVisualTasks = true, userMuted = false } = {}) {
    const autoMuted = shouldMuteVideo({ phase, task, q, muteVisualTasks, userMuted: false });
    const muted = Boolean(autoMuted || userMuted);
    let title = 'Bấm để tắt tiếng video.';
    if (autoMuted && userMuted) {
      title = 'Đang tắt tiếng (tự động chống lọt tiếng và tắt thủ công). Bấm để bỏ tắt thủ công.';
    } else if (autoMuted) {
      const reason = phase === 'reading' || phase === 'prep' || phase === 'response'
        ? 'tự động tắt tiếng ở pha đọc, chuẩn bị và trả lời để chống lọt tiếng'
        : 'tự động tắt tiếng ở câu nhìn đề (Q1–4) để chống lọt tiếng';
      title = phase === 'reading' || phase === 'prep' || phase === 'response'
        ? `Đang ${reason}. Lúc này không bật được.`
        : `Đang ${reason}. Bấm để bật tiếng.`;
    } else if (userMuted) {
      title = 'Đang tắt tiếng thủ công. Bấm để bật tiếng.';
    }
    return {
      muted,
      autoMuted,
      userMuted: Boolean(userMuted),
      ariaPressed: muted ? 'true' : 'false',
      label: muted ? 'Đang tắt tiếng' : 'Tắt tiếng',
      title,
    };
  }

  /**
   * Bấm nút tắt tiếng thì làm gì: 'unmute-visual' (câu 1-4 đang tự tắt tiếng: bật tiếng thật), 'blocked' (lúc đọc,
   * chuẩn bị, trả lời video luôn tắt để không lọt vào bản ghi) hoặc 'toggle' (bật/tắt thủ công như thường).
   */
  function muteClickAction({ phase, task, q, muteVisualTasks = true, userMuted = false } = {}) {
    if (userMuted) return 'toggle';
    if (!shouldMuteVideo({ phase, task, q, muteVisualTasks, userMuted: false })) return 'toggle';
    if (phase === 'reading' || phase === 'prep' || phase === 'response') return 'blocked';
    return 'unmute-visual';
  }

  /** Câu có mốc bắt đầu nằm sau khi video đã hết (duration chưa biết thì không chặn). */
  function marksBeyondEnd(item, duration) {
    const dur = Number(duration);
    if (!item || !Number.isFinite(dur) || dur <= 0) return false;
    const starts = [];
    if (Array.isArray(item.play)) for (const r of item.play) if (Array.isArray(r)) starts.push(Number(r[0]));
    for (const k of ['prep_video_start', 'reading_video_start']) if (item[k] != null) starts.push(Number(item[k]));
    return starts.some((t) => Number.isFinite(t) && t >= dur - 0.05);
  }

  /** [3,4,6] -> "Câu 3-4, 6". */
  function questionsText(qs) {
    const list = [...new Set((qs || []).map(Number).filter(Number.isInteger))].sort((a, b) => a - b);
    const parts = [];
    for (let i = 0; i < list.length;) {
      let j = i;
      while (j + 1 < list.length && list[j + 1] === list[j] + 1) j += 1;
      parts.push(j > i ? `${list[i]}-${list[j]}` : String(list[i]));
      i = j + 1;
    }
    return parts.length ? `Câu ${parts.join(', ')}` : '';
  }

  function mergeRanges(ranges) {
    const valid = (Array.isArray(ranges) ? ranges : [])
      .filter((r) => Array.isArray(r) && r.length >= 2)
      .map((r) => [Number(r[0]), Number(r[1])])
      .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s)
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const out = [];
    for (const [s, e] of valid) {
      if (out.length && s <= out[out.length - 1][1]) {
        out[out.length - 1][1] = Math.max(out[out.length - 1][1], e);
      } else {
        out.push([s, e]);
      }
    }
    return out;
  }

  function sanitizePlaySegments(item) {
    if (!item || !Array.isArray(item.play)) return [];
    const play = item.play
      .filter((r) => Array.isArray(r) && r.length >= 2)
      .map((r) => [Number(r[0]), Number(r[1])])
      .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s);
    const forbidden = mergeRanges([
      ...(Array.isArray(item.sample_answer) ? item.sample_answer : []),
      ...(Array.isArray(item.teacher_review) ? item.teacher_review : []),
    ]);
    if (!forbidden.length) return play;
    let current = play;
    for (const [fs, fe] of forbidden) {
      const next = [];
      for (const [s, e] of current) {
        if (fe <= s || fs >= e) {
          next.push([s, e]);
        } else {
          if (fs > s) next.push([s, fs]);
          if (fe < e) next.push([fe, e]);
        }
      }
      current = next;
    }
    return current.filter(([s, e]) => e - s > 1e-6);
  }

  function singleQuestionReadingPlan(items, qs, readingS = 45) {
    const list = Array.isArray(items) ? items : [];
    const picked = Array.isArray(qs) ? qs.map(Number) : [];
    if (!picked.length || picked.includes(8)) return null;
    const hasInfoQ = picked.some((q) => q === 9 || q === 10);
    if (!hasInfoQ) return null;
    const q8 = list.find((it) => it && Number(it.q) === 8);
    const firstPicked = list.find((it) => it && picked.includes(Number(it.q)) && (Number(it.q) === 9 || Number(it.q) === 10));
    let frameAt = null;
    if (q8 && Number.isFinite(Number(q8.reading_video_start))) {
      frameAt = Number(q8.reading_video_start);
    } else if (q8 && Array.isArray(q8.play) && q8.play.length) {
      frameAt = Number(q8.play[0][0]);
    } else if (firstPicked && Array.isArray(firstPicked.play) && firstPicked.play.length) {
      frameAt = Number(firstPicked.play[0][0]);
    }
    return {
      targetQ: firstPicked ? Number(firstPicked.q) : picked[0],
      frameAt: Number.isFinite(frameAt) ? frameAt : null,
      readingS: Math.max(0, Number(readingS) || 0),
      skipQuestionAudio: true,
    };
  }

  function directionsFor(task, items, readingS) {
    const qs = items.map((i) => i.q);
    const range = qs.length > 1 ? `Questions ${qs[0]}-${qs[qs.length - 1]}` : `Question ${qs[0]}`;
    const a = items[0] || { prep_s: 45, resp_s: 45 };
    const c = items[items.length - 1] || a;
    let text = '';
    let vi = '';
    if (task === 'read_aloud') {
      text = `In this part of the test, you will read aloud the text on the screen. You will have ${Number(a.prep_s)} seconds to prepare. Then you will have ${Number(a.resp_s)} seconds to read the text aloud.`;
      vi = `Ở phần này, bạn đọc to đoạn văn trên màn hình. Bạn có ${Number(a.prep_s)} giây để chuẩn bị, rồi ${Number(a.resp_s)} giây để đọc to.`;
    } else if (task === 'describe_picture') {
      text = `In this part of the test, you will describe the picture on your screen in as much detail as you can. You will have ${Number(a.prep_s)} seconds to prepare your response. Then you will have ${Number(a.resp_s)} seconds to speak about the picture.`;
      vi = `Ở phần này, bạn tả bức tranh trên màn hình càng chi tiết càng tốt. Bạn có ${Number(a.prep_s)} giây chuẩn bị, rồi ${Number(a.resp_s)} giây để nói về bức tranh.`;
    } else if (task === 'respond_questions') {
      text = `In this part of the test, you will answer three questions. You will have ${Number(a.prep_s)} seconds to prepare after you hear each question. You will have ${Number(a.resp_s)} seconds to respond to Questions ${qs[0]} and ${qs[1] || qs[0]}, and ${Number(c.resp_s)} seconds to respond to Question ${qs[qs.length - 1]}.`;
      vi = `Ở phần này, bạn trả lời ba câu hỏi. Sau mỗi câu hỏi bạn có ${Number(a.prep_s)} giây chuẩn bị. Câu ${qs[0]} và ${qs[1] || qs[0]} có ${Number(a.resp_s)} giây để trả lời; câu ${qs[qs.length - 1]} có ${Number(c.resp_s)} giây.`;
    } else if (task === 'respond_info') {
      text = `In this part of the test, you will answer three questions based on the information provided. You will have ${Number(readingS)} seconds to read the information before the questions begin. You will have ${Number(a.prep_s)} seconds to prepare and ${Number(a.resp_s)} seconds to respond to Questions ${qs[0]} and ${qs[1] || qs[0]}. You will hear Question ${qs[qs.length - 1]} two times. You will have ${Number(c.prep_s)} seconds to prepare and ${Number(c.resp_s)} seconds to respond to Question ${qs[qs.length - 1]}.`;
      vi = `Ở phần này, bạn trả lời ba câu hỏi dựa trên thông tin được cho. Bạn có ${Number(readingS)} giây đọc thông tin trước khi các câu hỏi bắt đầu. Câu ${qs[0]} và ${qs[1] || qs[0]} có ${Number(a.prep_s)} giây chuẩn bị và ${Number(a.resp_s)} giây trả lời. Câu ${qs[qs.length - 1]} được đọc hai lần, có ${Number(c.prep_s)} giây chuẩn bị và ${Number(c.resp_s)} giây trả lời.`;
    } else {
      text = `In this part of the test, you will give your opinion about a specific topic. Be sure to say as much as you can in the time allowed. You will have ${Number(a.prep_s)} seconds to prepare. Then you will have ${Number(a.resp_s)} seconds to speak.`;
      vi = `Ở phần này, bạn nêu ý kiến về một chủ đề. Hãy nói được càng nhiều càng tốt trong thời gian cho phép. Bạn có ${Number(a.prep_s)} giây chuẩn bị, rồi ${Number(a.resp_s)} giây để nói.`;
    }
    return { title: `${range}: ${PART_TITLES[task] || task}`, text, vi };
  }

  function mediaUrl(examId, name) {
    return TA.sw.api.url('/exam/media', { id: examId, name });
  }

  function videoUrl(examId) {
    return TA.sw.api.url('/exam/video', { id: examId });
  }

  function placeOverVideo(el, video, rect) {
    if (!el || !video || !rect) return;
    const box = video.getBoundingClientRect();
    const vw = video.videoWidth || 16;
    const vh = video.videoHeight || 9;
    const scale = Math.min(box.width / vw, box.height / vh);
    const w = vw * scale;
    const h = vh * scale;
    const left = (box.width - w) / 2;
    const top = (box.height - h) / 2;
    el.style.left = `${video.offsetLeft + left + rect.x * w}px`;
    el.style.top = `${video.offsetTop + top + rect.y * h}px`;
    el.style.width = `${rect.w * w}px`;
    el.style.height = `${rect.h * h}px`;
  }

  function renderOffline() {
    return html`
      <nav class="crumbs" aria-label="Đường dẫn">
        <a href="#/sw">Nói &amp; Viết</a>${TA.icon('chevron-right')}<span>Phòng luyện Speaking</span>
      </nav>
      <section class="card card--roomy stack sw-status sw-status--offline">
        <h1 class="sw-status__title">Mở Nhịp bằng biểu tượng Nhịp TOEIC để luyện Speaking</h1>
        <p class="small muted">Phòng luyện Speaking cần máy chủ cục bộ của Nhịp để ghi âm và phân tích bài nói trên máy của bạn.</p>
        <div class="row-wrap sw-status__actions">
          <a class="btn btn--sm" href="#/sw">${TA.icon('chevron-left')}Về Nói &amp; Viết</a>
        </div>
      </section>`;
  }

  function renderShell() {
    return html`
      <div class="sw-room sw-room--speaking" data-sw-sp-room>
        <h1 class="sr-only" data-sw-sp-sr-title>Phòng luyện TOEIC Speaking</h1>
        <div class="sw-room__bar">
          <div class="sw-room__bar-left">
            <a class="btn btn--ghost btn--sm" href="#/sw" data-sw-sp-exit>${TA.icon('chevron-left')}Thoát</a>
            <div class="sw-room__heading">
              <span class="xs sw-queue-pos" data-sw-queue-pos hidden></span>
              <strong class="sw-room__title" data-sw-sp-heading>TOEIC Speaking</strong>
              <span class="xs muted" data-sw-sp-sub>Đang tải đề…</span>
            </div>
          </div>
          <div class="sw-room__bar-right">
            <span class="chip chip--outline" data-sw-sp-phase>Đang tải</span>
            <span class="sw-mic-pill" data-sw-sp-mic>
              <span class="sw-mic-pill__dot" aria-hidden="true"></span>
              <span class="xs" role="status" data-sw-sp-mic-label>Mic tắt</span>
              <span class="sw-mic-meter" aria-hidden="true"><span class="sw-mic-meter__fill" data-sw-sp-meter></span></span>
            </span>
            <div class="sw-clock" data-sw-sp-clock-box hidden>
              <span class="xs sw-clock__label" data-sw-sp-clock-label>Thời gian</span>
              <span class="sw-clock__time" data-sw-sp-timer>00:00</span>
            </div>
            <button type="button" class="btn btn--ghost btn--sm" data-sw-sp-mute-toggle aria-pressed="false" hidden>${TA.icon('volume')}<span data-sw-sp-mute-label>Tắt tiếng</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-sw-sp-redo-current hidden>${TA.icon('repeat')}Làm lại câu này</button>
          </div>
        </div>

        <p class="small sw-room__note" role="status" aria-live="polite" data-sw-sp-note hidden></p>
        <div data-sw-sp-recovery hidden></div>
        <div data-sw-sp-targets hidden></div>

        <div class="sw-room__stage" data-sw-sp-stage>
          <section class="card card--roomy stack">
            <p class="small muted">Đang tải đề Speaking và cấu hình thời gian…</p>
          </section>
        </div>

        <div class="sw-video-stage" data-sw-sp-video-wrap hidden>
          <video class="sw-video" playsinline preload="auto" data-sw-sp-video></video>
          <div class="sw-video-clock" data-sw-sp-video-clock hidden>
            <span class="sw-video-clock__label" data-sw-sp-video-clock-label>PREPARATION TIME</span>
            <span class="sw-video-clock__time" data-sw-sp-video-clock-time>00:00</span>
          </div>
          <div class="sw-timer-mask" data-sw-sp-timer-mask hidden></div>
        </div>
      </div>`;
  }

  async function uploadWithRetry(fn, attempts = 3) {
    let lastErr;
    for (let i = 0; i < attempts; i++) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
        if (err && err.status && err.status < 500) break;
        await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
      }
    }
    throw lastErr;
  }

  function uploadSpeakingItem(sessionId, q, mainBlob, tailBlob, meta) {
    const form = new FormData();
    form.append('main', mainBlob, `q${q}.wav`);
    if (tailBlob) form.append('tail', tailBlob, `q${q}_tail.wav`);
    form.append('meta', JSON.stringify(meta));
    return TA.sw.api.post(`/sessions/${encodeURIComponent(sessionId)}/items/${q}`, form);
  }

  // ---------- Khôi phục bản ghi dở ----------
  // Lưu blob vào IndexedDB trước khi tải lên; tải lên thành công thì xoá.
  const RECOVERY_DB = 'nhip-sw-recovery';
  const RECOVERY_STORE = 'recordings';
  let recoveryDbPromise = null;
  function recoveryDb() {
    if (recoveryDbPromise) return recoveryDbPromise;
    recoveryDbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('Trình duyệt không hỗ trợ IndexedDB'));
      const req = indexedDB.open(RECOVERY_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(RECOVERY_STORE)) db.createObjectStore(RECOVERY_STORE, { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    recoveryDbPromise.catch(() => { recoveryDbPromise = null; });
    return recoveryDbPromise;
  }
  function recoveryTx(mode, fn) {
    return recoveryDb().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction(RECOVERY_STORE, mode);
      const store = t.objectStore(RECOVERY_STORE);
      let result;
      Promise.resolve(fn(store)).then((r) => { result = r; });
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }
  const recoveryReq = (req) => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const recoveryKey = (sessionId, q) => `${sessionId}:${q}`;
  const recovery = {
    /** Lưu bản ghi dở; lỗi IndexedDB (chế độ riêng tư, đầy bộ nhớ) thì bỏ qua, không chặn luồng ghi. */
    async put(sessionId, q, examId, meta, mainBlob, tailBlob) {
      const rec = { key: recoveryKey(sessionId, q), sessionId, q, examId: examId || '', meta: meta || {}, mainBlob, tailBlob: tailBlob || null, at: new Date().toISOString() };
      await recoveryTx('readwrite', (s) => recoveryReq(s.put(rec)));
    },
    async del(sessionId, q) {
      await recoveryTx('readwrite', (s) => recoveryReq(s.delete(recoveryKey(sessionId, q))));
    },
    async all() {
      const list = await recoveryTx('readonly', (s) => recoveryReq(s.getAll()));
      return (Array.isArray(list) ? list : []).sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
    },
    async clear() {
      await recoveryTx('readwrite', (s) => recoveryReq(s.clear()));
    },
  };

  // Tên khoá dạng mã ("registration_fee") thành chữ đọc được ("Registration fee").
  function docLabel(k) {
    const t = String(k).replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  // Giá trị tài liệu: chữ/số in nguyên; danh sách chữ nối bằng dấu phẩy; danh sách mục (lịch trình) và nhóm thành bảng.
  function docValue(v) {
    if (v == null) return '';
    if (Array.isArray(v)) {
      if (v.every((x) => x == null || typeof x !== 'object')) return v.filter((x) => x != null).map(String).join(', ');
      const rows = v.map((x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : { value: docValue(x) }));
      const cols = [];
      for (const r of rows) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
      return html`
        <table class="sw-sp-doc-table sw-sp-doc-table--inner">
          <thead><tr>${cols.map((c) => html`<th scope="col">${docLabel(c)}</th>`)}</tr></thead>
          <tbody>${rows.map((r) => html`<tr>${cols.map((c) => html`<td>${docValue(r[c])}</td>`)}</tr>`)}</tbody>
        </table>`;
    }
    if (typeof v === 'object') {
      return html`
        <table class="sw-sp-doc-table sw-sp-doc-table--inner"><tbody>
          ${Object.entries(v).map(([k, x]) => html`<tr><th scope="row">${docLabel(k)}</th><td>${docValue(x)}</td></tr>`)}
        </tbody></table>`;
    }
    return String(v);
  }

  function renderDocumentHtml(examId, items) {
    const withDoc = (items || []).find((i) => i && (i.document_image || i.document_data));
    if (!withDoc) return html`<p class="small muted">(Đề không có tài liệu đính kèm)</p>`;
    if (withDoc.document_image) {
      return html`<img class="sw-sp-doc-img" src="${mediaUrl(examId, withDoc.document_image)}" alt="Tài liệu tham khảo câu 8–10">`;
    }
    const data = withDoc.document_data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return html`<div class="table-wrap">${docValue(data)}</div>`;
    }
    return html`
      <div class="table-wrap">
        <table class="table sw-sp-doc-table">
          <tbody>
            ${Object.entries(data).map(([k, v]) => html`
              <tr>
                <th>${docLabel(k)}</th>
                <td>${docValue(v)}</td>
              </tr>`)}
          </tbody>
        </table>
      </div>`;
  }

  // Selector (theo thuộc tính data-sw-*) của phần tử đang focus trong `box`, để đặt lại focus sau khi vẽ lại.
  function focusSelectorWithin(box) {
    const el = document.activeElement;
    if (!box || !el || el === document.body || !box.contains(el)) return '';
    for (const a of Array.from(el.attributes)) {
      if (!a.name.startsWith('data-sw-')) continue;
      return a.value && /^[\w-]+$/.test(a.value) ? `[${a.name}="${a.value}"]` : `[${a.name}]`;
    }
    return '[data-sw-sp-begin]';
  }

  const lostFocus = () => { const a = document.activeElement; return !a || a === document.body || a.isConnected === false; };

  function sameQs(list, set) {
    return list.length === set.size && list.every((q) => set.has(q));
  }

  function renderQuestionPicker(items, selectedSet, openPicker) {
    const groups = (TA.sw.TASKS || []).filter((t) => t.kind === 'speaking');
    return html`
      <details class="sw-picker" data-sw-sp-picker ${openPicker ? 'open' : ''}>
        <summary>Chọn câu để luyện (đang chọn <strong data-sw-sp-picked-count>${selectedSet.size}</strong>/${items.length} câu)</summary>
        <div class="sw-picker__body stack-sm">
          <div class="row-wrap">
            <button type="button" class="btn btn--ghost btn--sm" data-sw-sp-pick-all>Chọn cả 11 câu</button>
            <button type="button" class="btn btn--ghost btn--sm" data-sw-sp-pick-clear>Bỏ chọn hết</button>
          </div>
          <div class="sw-picker__groups">
            ${groups.map((g) => html`
              <div class="sw-picker__group">
                <span class="xs muted">${g.qRange} · ${g.label}</span>
                <div class="row-wrap">
                  ${g.questions.map((q) => {
                    const checked = selectedSet.has(q);
                    return html`
                      <button
                        type="button"
                        class="toggle"
                        data-sw-sp-q="${q}"
                        aria-pressed="${checked ? 'true' : 'false'}"
                      >Câu ${q}</button>`;
                  })}
                </div>
              </div>`)}
          </div>
        </div>
      </details>`;
  }

  TA.registry.page({
    id: 'sw-speaking-practice',
    path: '/sw/speaking/:id',
    title: 'Phòng luyện Speaking',
    focus: () => true,
    render() {
      if (!TA.sw || !TA.sw.enabled) return renderOffline();
      return renderShell();
    },
    mount(root, ctx) {
      if (!TA.sw || !TA.sw.enabled) return;

      const examId = ctx.params.id || '';
      const preview = ctx.query && ctx.query.preview === '1';
      const speed = Math.max(1, Number(ctx.query && ctx.query.speed) || 1);
      const directionsOff = ctx.query && ctx.query.directions === '0';
      const noRedo = ctx.query && ctx.query.noredo === '1';
      const selfParam = ctx.query && ctx.query.self === '1';
      const $ = (sel) => root.querySelector(sel);
      const inQueue = Boolean(TA.swQueueUi && !preview && TA.swQueueUi.join(examId, ctx.query, root)); // luyện nối tiếp: "Đề 2 trên 5"

      let alive = true;
      let runState = 'loading'; // loading | ready | starting | running | saving | done | error
      let recorder = null;
      let exam = null;
      let cfg = null;
      let activeAbort = null;
      let activeQ = 0; // câu đang chạy dưới activeAbort (0: màn hướng dẫn hoặc đang nghỉ)
      let currentAudio = null;
      let beepLevel;
      let overlayClock = false; // xem phong-video-6: không còn đồng hồ Nhịp tự đặt trên video
      let muteVisualTasks = true;
      let userMuted = false;
      let currentPhaseKind = 'idle';
      let currentTask = '';
      let currentQ = 0;
      let selectedQs = new Set();
      let withDirections = !directionsOff;
      let selfStudy = selfParam;
      let micReady = false;
      let micErrorMsg = '';
      let micChecking = false; // đang đo mức tiếng (khoảng 2,5 giây)
      let micQuiet = false; // lần kiểm gần nhất không thu được tiếng nào
      let micLow = false; // lần kiểm gần nhất nghe được nhưng giọng nhỏ (dưới khoảng -42 dBFS khi đang nói)
      let micHot = false; // lần kiểm gần nhất tiếng quá to, bị cắt đỉnh (trên khoảng -8 dBFS)
      let micNoise = false; // lần kiểm gần nhất chỉ có tiếng nền đều, chưa thấy giọng nói
      let resumeOffer = null; // lượt dở của đề này: { id, missing: [số câu chưa ghi] }
      let marksProblem = null; // câu có chỗ bắt đầu nằm sau cuối video: { dur, qs }
      const cleanups = [];
      let targetSeed = 0;
      let targetsCollapsed = false;
      let targets = TA.activeVocab
        ? TA.activeVocab.pick(TA.store && TA.store.get ? TA.store.get() : ctx.state, { limit: 3, seed: targetSeed })
        : [];

      // Phiên đã tạo ở bộ máy và số câu đã bắt đầu tải lên: rời phòng khi chưa ghi câu nào thì xoá phiên rỗng,
      // không để "Đang làm · Đã ghi 0/11 câu" nằm mãi trong Bài đã làm.
      let activeSessionId = null;
      let uploadsStarted = 0;
      const doneQs = new Set(); // câu đã ghi xong trong lượt này (bản ghi đang lên máy hoặc đã lên máy)
      let runUploads = []; // lời hứa tải lên của lượt này, để chờ Nhịp chạy lại và gửi lại khi bị ngắt giữa bài
      const dropEmptySession = (opts) => {
        if (!activeSessionId || uploadsStarted > 0 || runState === 'done') return;
        const id = activeSessionId;
        activeSessionId = null;
        try {
          Promise.resolve(TA.sw.api.del(`/sessions/${encodeURIComponent(id)}`, opts)).catch(() => {});
        } catch { /* ignore */ }
      };
      const onPageHide = () => dropEmptySession({ keepalive: true });
      window.addEventListener('pagehide', onPageHide);

      // Gửi lại được một bản ghi thì bỏ cả bản lưu tạm trong máy (không để khung "chưa tải lên" hiện mãi).
      const settleSent = (sessionId, q) => {
        unsent.delete(q);
        recovery.del(sessionId, q).catch(() => {});
      };

      // Câu đã ghi nhưng bộ máy chưa nhận: bản ghi chỉ còn trong trang (kể cả ở màn "chưa tải lên được", runState 'error').
      const unsent = new Set();
      // Xem thử không tạo bài làm nên rời lúc nào cũng được.
      const leaveRisky = () => !preview && (runState === 'running' || runState === 'saving' || unsent.size > 0);
      const onBeforeUnload = (e) => {
        if (leaveRisky()) e.preventDefault();
      };
      window.addEventListener('beforeunload', onBeforeUnload);
      if (typeof ctx.guard === 'function') {
        // keepDom: nháp chỉ nằm trong trang đang mở, nên dữ liệu đổi (thêm từ, đồng bộ…) không được vẽ đè
        ctx.guard(() => (
          leaveRisky()
            ? {
              title: 'Rời phòng luyện Speaking?',
              message: runState === 'running' || runState === 'saving'
                ? (doneQs.size
                  ? `Bài chưa nộp nên chưa chấm được. ${questionsText([...doneQs])} đã ghi xong được giữ trong Bài đã làm: mở bài đó và bấm Nộp phần đã nói để chấm các câu này. Muốn ghi các câu còn lại, mở lại đề và chọn các câu đó.`
                  : 'Phiên Speaking đang chạy. Chưa ghi câu nào, rời bây giờ thì bài này bỏ.')
                : `Còn ${unsent.size} câu chưa tải lên được. Bản ghi đã lưu tạm trên máy — mở lại phòng luyện để tải lên lại.`,
              confirmLabel: 'Rời phòng luyện',
              cancelLabel: 'Ở lại',
              danger: true,
            }
            : null
        ), { keepDom: true });
      }

      // ---- Banner khôi phục bản ghi dở từ lượt trước ----
      const renderRecoveryBanner = (list) => {
        const box = $('[data-sw-sp-recovery]');
        if (!box) return;
        if (!list.length) { box.hidden = true; box.innerHTML = ''; return; }
        box.hidden = false;
        box.innerHTML = String(html`
          <section class="card card--roomy stack" role="status">
            <h2 class="card__title">${TA.icon('alert')}Có ${list.length} bản ghi nói chưa tải lên</h2>
            <p class="small">Các bản ghi này được lưu tạm trên máy từ lượt trước (có thể do tải lại trang giữa chừng). Tải lên lại để ghép vào bài làm, hoặc xoá nếu không cần.</p>
            <p class="xs muted">${list.map((r) => `Câu ${r.q} · ${TA.sw.formatDateTime(r.at || Date.now())}`).join(' · ')}</p>
            <div class="row-wrap">
              <button type="button" class="btn btn--primary btn--sm" data-sw-sp-recovery-upload>${TA.icon('repeat')}Tải lên lại ${list.length} bản ghi</button>
              <button type="button" class="btn btn--sm" data-sw-sp-recovery-clear>Xoá các bản ghi này</button>
            </div>
          </section>`);
      };
      // Bản lưu tạm của bài đã nộp hoặc đã xoá không còn dùng được: dọn đi, khỏi hiện cảnh báo sai.
      const pruneRecovery = async (list) => {
        if (!list.length) return list;
        let sessions = null;
        try { sessions = await TA.sw.api.get('/sessions'); } catch { return list; }
        if (!Array.isArray(sessions)) return list;
        const byId = new Map(sessions.map((x) => [x.id, x]));
        const keep = [];
        for (const r of list) {
          const sess = byId.get(r.sessionId);
          if (!sess || sess.completed_at) await recovery.del(r.sessionId, r.q).catch(() => {});
          else keep.push(r);
        }
        return keep;
      };
      recovery.all().then(pruneRecovery).then((list) => { if (alive) renderRecoveryBanner(list); }).catch(() => {});
      ctx.on('click', '[data-sw-sp-recovery-upload]', async (e, btn) => {
        btn.disabled = true;
        const list = await recovery.all().catch(() => []);
        let okCount = 0;
        let submitted = 0;
        let removed = 0;
        const failed = [];
        for (const r of list) {
          try {
            await uploadWithRetry(() => uploadSpeakingItem(r.sessionId, r.q, r.mainBlob, r.tailBlob, r.meta || {}));
            await recovery.del(r.sessionId, r.q).catch(() => {});
            okCount += 1;
          } catch (err) {
            // Bài đã nộp hoặc đã xoá: gửi lại bao nhiêu lần cũng không được, dọn bản lưu tạm đi.
            if (err && err.status === 404) removed += 1;
            else if (err && err.status === 400 && /đã nộp/.test(String(err.message || ''))) submitted += 1;
            else { failed.push(r); continue; }
            await recovery.del(r.sessionId, r.q).catch(() => {});
          }
        }
        if (!alive) return;
        btn.disabled = false;
        const said = [];
        if (okCount) said.push(`Đã tải lên ${okCount} bản ghi.`);
        if (submitted) said.push(`${submitted} bản ghi thuộc bài đã nộp nên đã dọn khỏi máy.`);
        if (removed) said.push(`${removed} bản ghi thuộc bài đã xoá nên đã dọn khỏi máy.`);
        if (failed.length) {
          said.push(`${failed.length} bản ghi chưa tải lên được. Kiểm tra Nhịp còn mở không rồi thử lại.`);
          TA.ui.toast(said.join(' '), { type: 'error', timeout: 8000 });
          renderRecoveryBanner(failed);
        } else {
          TA.ui.toast(said.join(' ') || 'Không còn bản ghi nào cần tải lên.', { type: okCount ? 'ok' : 'info' });
          renderRecoveryBanner([]);
        }
      });
      ctx.on('click', '[data-sw-sp-recovery-clear]', async () => {
        const n = (await recovery.all().catch(() => [])).length;
        const ok = await TA.ui.confirm({ title: `Xoá ${n || 'các'} bản ghi dở?`, message: 'Các bản ghi âm này chưa được lưu vào bài nói của bạn. Xoá rồi thì không khôi phục được.', confirmLabel: 'Xoá bản ghi', danger: true });
        if (!ok) return;
        await recovery.clear().catch(() => {});
        renderRecoveryBanner([]);
        TA.ui.toast('Đã xoá các bản ghi dở.', { type: 'info' });
      });

      const stopAudio = () => {
        if (currentAudio) {
          try { currentAudio.pause(); currentAudio.src = ''; } catch { /* ignore */ }
          currentAudio = null;
        }
        try {
          if (typeof window.speechSynthesis !== 'undefined') window.speechSynthesis.cancel();
        } catch { /* ignore */ }
      };

      const cancelActive = () => {
        if (activeAbort) {
          try { activeAbort.abort(); } catch { /* ignore */ }
          activeAbort = null;
        }
        stopAudio();
      };

      let cancelAskRedo = null;
      ctx.cleanup(() => {
        alive = false;
        if (cancelAskRedo) cancelAskRedo();
        cancelActive();
        window.removeEventListener('beforeunload', onBeforeUnload);
        window.removeEventListener('pagehide', onPageHide);
        dropEmptySession();
        for (const fn of cleanups) { try { fn(); } catch { /* ignore */ } }
        if (recorder) {
          try { recorder.close(); } catch { /* ignore */ }
          recorder = null;
        }
        const vid = $('[data-sw-sp-video]');
        if (vid) {
          try { vid.pause(); vid.removeAttribute('src'); vid.load(); } catch { /* ignore */ }
        }
      });

      const headingEl = $('[data-sw-sp-heading]');
      const subEl = $('[data-sw-sp-sub]');
      const phaseEl = $('[data-sw-sp-phase]');
      const micPill = $('[data-sw-sp-mic]');
      const micLabel = $('[data-sw-sp-mic-label]');
      const meterFill = $('[data-sw-sp-meter]');
      const clockBox = $('[data-sw-sp-clock-box]');
      const clockLabel = $('[data-sw-sp-clock-label]');
      const timerEl = $('[data-sw-sp-timer]');
      const noteEl = $('[data-sw-sp-note]');
      const targetsEl = $('[data-sw-sp-targets]');
      const stageEl = $('[data-sw-sp-stage]');
      const roomEl = $('[data-sw-sp-room]');

      const renderTargetsBar = () => {
        if (!targetsEl) return;
        if (!TA.activeVocab || !targets.length || runState === 'saving' || runState === 'done' || runState === 'error') {
          targetsEl.innerHTML = '';
          targetsEl.hidden = true;
          return;
        }
        targetsEl.innerHTML = String(TA.activeVocab.renderBar(targets, {
          used: [],
          collapsed: targetsCollapsed,
          canShuffle: runState === 'ready' || runState === 'loading',
        }));
        targetsEl.hidden = !targetsEl.innerHTML;
      };
      renderTargetsBar();
      const redoBtn = $('[data-sw-sp-redo-current]');
      const muteToggleBtn = $('[data-sw-sp-mute-toggle]');
      const videoWrap = $('[data-sw-sp-video-wrap]');
      const videoEl = $('[data-sw-sp-video]');
      const videoClock = $('[data-sw-sp-video-clock]');
      const videoClockLabel = $('[data-sw-sp-video-clock-label]');
      const videoClockTime = $('[data-sw-sp-video-clock-time]');
      const timerMask = $('[data-sw-sp-timer-mask]');

      // Lúc đọc tài liệu, chuẩn bị và trả lời, video đứng yên: bị phát lại từ ngoài (phím tai nghe) thì dừng ngay.
      let videoHold = false;
      if (videoEl) {
        const onVideoPlay = () => { if (videoHold) { try { videoEl.pause(); } catch { /* ignore */ } } };
        videoEl.addEventListener('play', onVideoPlay);
        cleanups.push(() => videoEl.removeEventListener('play', onVideoPlay));
      }

      const syncVideoMute = () => {
        const ms = muteButtonState({
          phase: currentPhaseKind,
          task: currentTask,
          q: currentQ,
          muteVisualTasks,
          userMuted,
        });
        if (videoEl) {
          videoEl.muted = ms.muted;
        }
        if (muteToggleBtn) {
          muteToggleBtn.setAttribute('aria-pressed', ms.ariaPressed);
          muteToggleBtn.setAttribute('title', ms.title);
          const lbl = muteToggleBtn.querySelector('[data-sw-sp-mute-label]');
          if (lbl) lbl.textContent = ms.label;
        }
      };

      const setHeading = (title, sub = '') => {
        if (headingEl) {
          headingEl.textContent = title;
          headingEl.title = title || '';
        }
        if (subEl) subEl.textContent = sub;
      };

      // Từ lúc vào thi (class is-live) đồng hồ và dòng ghi chú ẩn bằng visibility chứ không bằng hidden: giữ chỗ để thanh trên
      // và tranh, video không nhảy. Trước đó (màn bắt đầu) vẫn ẩn hẳn.
      const roomLive = () => Boolean(roomEl && roomEl.classList && roomEl.classList.contains('is-live'));
      const setClockBox = (hide) => {
        if (!clockBox) return;
        if (roomLive()) { clockBox.hidden = false; clockBox.classList.toggle('is-quiet', Boolean(hide)); } else clockBox.hidden = Boolean(hide);
      };
      const setNoteShown = (on) => {
        if (!noteEl) return;
        if (roomLive()) { noteEl.hidden = false; noteEl.classList.toggle('is-quiet', !on); } else noteEl.hidden = !on;
      };

      // Báo cho trình đọc màn hình qua vùng thông báo chung (TA.ui.announce); trang không tự đọc thành tiếng.
      let lastSaid = '';
      let phaseSeq = 0;
      let clockSeq = -1;
      let clockTotal = 0;
      let said5 = false;
      const sayLive = (text) => {
        if (!text || text === lastSaid) return;
        lastSaid = text;
        if (TA.ui && typeof TA.ui.announce === 'function') TA.ui.announce(text);
      };

      // Bước mới (câu khác hoặc pha khác) mở ở đầu trang: giữ vị trí cuộn cũ thì tiêu đề đề bài trôi xuống dưới thanh dính ở cửa sổ thấp.
      // Vẽ lại cùng một bước (chọn câu, đồng hồ) không cuộn; Tạm dừng không đổi bước, nên tiếp tục cũng không cuộn.
      // Pha trong cùng một câu (nghe đề, chuẩn bị, ghi âm, hết giờ…) không phải bước mới: giữa lúc thi trang đứng yên, không giật về đầu.
      const SAME_STEP = ['Nghe tình huống', 'Nghe đề', 'Xem đề', 'Đọc tài liệu', 'Chuẩn bị', 'Đang ghi âm', 'Hết giờ', 'Trả lời (xem thử)', 'Đã dừng ghi', 'Đã dừng', 'Đang lưu'];
      let lastStepKey = '';
      const setPhase = (label, kind = 'idle') => {
        if (label !== 'Tạm dừng') {
          const stepKey = `${currentQ || ''}|${SAME_STEP.includes(label) ? '' : label}`;
          if (stepKey !== lastStepKey) {
            lastStepKey = stepKey;
            if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
          }
        }
        currentPhaseKind = kind;
        phaseSeq += 1;
        // Từ lúc vào thi: ghi chú có chỗ sẵn (css/sw.css) để màn thi không nhảy khi dòng ghi chú hiện ra
        if (roomEl && kind !== 'idle' && roomEl.classList && !roomLive()) {
          const clockWasHidden = clockBox ? clockBox.hidden : true;
          const noteWasHidden = noteEl ? noteEl.hidden : true;
          roomEl.classList.add('is-live');
          if (clockBox) { clockBox.hidden = false; clockBox.classList.toggle('is-quiet', clockWasHidden); }
          if (noteEl) { noteEl.hidden = false; noteEl.classList.toggle('is-quiet', noteWasHidden); }
        }
        syncVideoMute();
        const withQ = currentQ && (['prompt', 'prep', 'reading', 'response'].includes(kind) || label === 'Hết giờ');
        sayLive(withQ ? `Câu ${currentQ}: ${label}` : label);
        // Chưa đếm (xem đề, nghe đề, hướng dẫn): không để lại đồng hồ hay số của lần trước
        if (kind === 'prompt' || kind === 'idle') {
          setClockBox(true);
          if (timerMask && !timerMask.hidden) timerMask.textContent = '';
        }
        if (phaseEl) {
          phaseEl.textContent = label;
          phaseEl.className = 'chip ' + (
            kind === 'response' ? 'chip--danger'
              : (kind === 'prep' || kind === 'reading') ? 'chip--warn'
                : kind === 'prompt' ? 'chip--info'
                  : kind === 'timeup' ? 'chip--danger'
                    : 'chip--outline'
          );
        }
        if (clockLabel) {
          clockLabel.textContent = kind === 'response' ? 'RESPONSE TIME'
            : (kind === 'prep' || kind === 'reading') ? 'PREPARATION TIME'
              : kind === 'timeup' ? 'TIME UP'
                : 'Thời gian';
        }
        if (videoClockLabel) {
          videoClockLabel.textContent = kind === 'response' ? 'RESPONSE TIME'
            : kind === 'timeup' ? 'TIME UP'
              : 'PREPARATION TIME';
        }
        if (videoClock) videoClock.dataset.phase = kind;
      };

      const showClockTime = (sec) => {
        if (clockSeq !== phaseSeq) { clockSeq = phaseSeq; clockTotal = Number(sec) || 0; said5 = false; }
        if (!said5 && clockTotal > 10 && sec > 0 && sec <= 5 && ['prep', 'reading', 'response'].includes(currentPhaseKind)) {
          said5 = true;
          sayLive('Còn 5 giây');
        }
        const txt = TA.sw.formatTimer(sec);
        if (timerEl) timerEl.textContent = txt;
        if (videoClockTime) videoClockTime.textContent = txt;
        if (timerMask && !timerMask.hidden) timerMask.textContent = txt;
      };

      const setNote = (text) => {
        if (!noteEl) return;
        if (text) setNoteShown(true); // hiện trước rồi mới ghi chữ để trình đọc màn hình đọc được
        noteEl.textContent = text || '';
        if (!text) setNoteShown(false);
      };

      const setVideoClockVisible = (on) => {
        if (!videoClock) return;
        const show = Boolean(overlayClock && on);
        videoClock.hidden = !show;
        if (show && videoEl) placeOverVideo(videoClock, videoEl, CLOCK_RECT);
      };

      const micProblem = () => (micQuiet ? 'Mic không nghe thấy tiếng' : micLow ? 'Giọng nghe còn nhỏ' : micHot ? 'Tiếng quá to' : micNoise ? 'Chưa nghe thấy giọng bạn' : '');
      const bindMic = (rec) => {
        rec.onMicChange = (on) => {
          if (micPill) micPill.classList.toggle('is-live', on);
          if (micLabel) micLabel.textContent = on ? 'Đang thu âm' : micProblem() || 'Mic sẵn sàng';
        };
        rec.onLevel = (rms) => {
          if (!meterFill) return;
          const pct = Math.min(100, Math.round(Math.sqrt(Math.max(0, rms)) * 220));
          meterFill.style.transform = `scaleX(${pct / 100})`;
        };
        rec.onMicChange(false);
      };

      /**
       * Chờ người học bấm nút thử lại, hoặc bộ máy chạy lại thì tự thử (Nhịp vừa được mở lại). Lỗi do chính yêu cầu (4xx) thì
       * chỉ chờ bấm. Mỗi lần tự thử không xong, lần sau chờ lâu gấp đôi (tối đa 1 phút).
       */
      let autoRetryMs = 5000;
      function waitRetry(btn, err) {
        return new Promise((resolve) => {
          if (!btn) { resolve(); return; }
          let timer = null;
          const done = (auto) => {
            clearTimeout(timer);
            autoRetryMs = auto ? Math.min(60000, autoRetryMs * 2) : 5000;
            resolve();
          };
          btn.addEventListener('click', () => done(false), { once: true });
          if (err && err.status && err.status < 500) return;
          const look = async () => {
            if (!alive || !btn.isConnected) return;
            let st = null;
            try { st = await TA.sw.status(); } catch { /* Nhịp vẫn đang tắt */ }
            if (!alive || !btn.isConnected) return;
            if (st && st.state === 'ready') { done(true); return; }
            timer = setTimeout(look, autoRetryMs);
          };
          timer = setTimeout(look, autoRetryMs);
        });
      }

      // ---- Timers & Media helpers ----
      function countdown(seconds, signal) {
        const dur = Math.max(0, Number(seconds) || 0) / speed;
        setClockBox(false);
        showClockTime(seconds);
        if (dur <= 0) return Promise.resolve();
        return new Promise((resolve, reject) => {
          const t0 = performance.now();
          let done = false;
          let unsub = null;
          let iv = null;
          const finish = (err) => {
            if (done) return;
            done = true;
            if (iv) clearInterval(iv);
            if (unsub) unsub();
            if (err) reject(err);
            else { showClockTime(0); resolve(); }
          };
          const tick = () => {
            const elapsed = (performance.now() - t0) / 1000;
            const rem = Math.max(0, dur - elapsed);
            showClockTime(rem * speed);
            if (rem <= 0) finish(null);
          };
          iv = setInterval(tick, 100);
          if (recorder) unsub = recorder.onTick(tick);
          if (signal) {
            const onAbort = () => finish(new DOMException('aborted', 'AbortError'));
            if (signal.aborted) { onAbort(); return; }
            signal.addEventListener('abort', onAbort, { once: true });
          }
        });
      }

      // Trả true khi phát xong, false khi tệp hỏng, thiếu hoặc không phát được (callers báo và đọc thay nếu có chữ).
      function playAudioFile(src, signal) {
        return new Promise((resolve, reject) => {
          const audio = new Audio(src);
          currentAudio = audio;
          let settled = false;
          const finish = (err, ok = true) => {
            if (settled) return;
            settled = true;
            if (currentAudio === audio) currentAudio = null;
            try { audio.pause(); } catch { /* ignore */ }
            if (err) reject(err);
            else resolve(ok);
          };
          audio.addEventListener('ended', () => finish(null, true), { once: true });
          audio.addEventListener('error', () => finish(null, false), { once: true });
          if (signal) {
            const onAbort = () => finish(new DOMException('aborted', 'AbortError'));
            if (signal.aborted) { onAbort(); return; }
            signal.addEventListener('abort', onAbort, { once: true });
          }
          const p = audio.play();
          if (p && typeof p.catch === 'function') p.catch(() => finish(null, false));
        });
      }

      // Máy không đọc được tiếng Anh: báo một dòng dưới đề, hiện chữ (nếu màn chưa có) và chờ theo tốc độ đọc.
      // opts.failed: máy có giọng tiếng Anh nhưng giọng không phát được (máy bận): nói đúng như vậy và cho Nghe lại.
      function readAlone(text, signal, opts = {}) {
        return new Promise((resolve, reject) => {
          const shown = (stageEl.textContent || '').replace(/\s+/g, ' ').includes(text.trim().replace(/\s+/g, ' ').slice(-60));
          const box = document.createElement('div');
          box.className = 'callout stack-sm sw-no-voice';
          box.setAttribute('role', 'status');
          box.dataset.swNoVoice = '';
          const why = opts.failed ? 'Giọng đọc chưa phát được lúc này' : 'Máy này chưa có giọng đọc tiếng Anh';
          box.innerHTML = String(html`
            <p class="small">${why}, hãy tự đọc ${shown ? 'phần chữ ở trên' : 'câu dưới đây'}.</p>
            ${shown ? '' : html`<p class="sw-question" lang="en">${text}</p>`}
            <div class="row-wrap">
              ${stageEl.querySelector('[data-sw-sp-skip-dir]') ? '' : html`<span data-sw-read-row><button type="button" class="btn btn--sm" data-sw-read-done>Đọc xong, tiếp tục</button></span>`}
              ${opts.failed && typeof opts.again === 'function' ? html`<button type="button" class="btn btn--sm btn--ghost" data-sw-read-again>${TA.icon('volume')}Nghe lại</button>` : ''}
            </div>`);
          // Câu hỏi chưa có trên màn (câu 8–10 chỉ nghe): đặt trên cùng, trước tài liệu, để thấy ngay
          const card = stageEl.firstElementChild || stageEl;
          if (!shown && card.prepend) card.prepend(box); else card.appendChild(box);
          // Trong phòng thi trang phải đứng yên: không kéo cuộn giữa lúc đang nghe đề.
          // Màn Hướng dẫn: đầu trang đang là tiêu đề và đoạn Directions, kéo xuống hộp này thì chúng trôi dưới thanh dính.
          if (!roomLive() && box.scrollIntoView && !/\bsw-directions\b/.test(String(card.className || ''))) box.scrollIntoView({ block: 'nearest' });
          let timer = null;
          const finish = (err) => {
            clearTimeout(timer);
            if (signal) signal.removeEventListener('abort', onAbort);
            const row = box.querySelector('[data-sw-read-row]');
            if (row) row.hidden = true;
            if (err) reject(err); else resolve();
          };
          const onAbort = () => finish(new DOMException('aborted', 'AbortError'));
          if (signal && signal.aborted) { onAbort(); return; }
          if (signal) signal.addEventListener('abort', onAbort, { once: true });
          const done = box.querySelector('[data-sw-read-done]');
          if (done) done.addEventListener('click', () => finish(null), { once: true });
          const again = box.querySelector('[data-sw-read-again]');
          if (again && opts.failed && typeof opts.again === 'function') {
            again.addEventListener('click', () => {
              clearTimeout(timer);
              if (signal) signal.removeEventListener('abort', onAbort);
              if (box.remove) box.remove();
              resolve(opts.again());
            }, { once: true });
          }
          timer = setTimeout(() => finish(null), TA.sw.readAloneMs(text));
        });
      }

      function speakText(text, signal) {
        if (!text) return Promise.resolve();
        if (speed <= 1 && (typeof window.speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined')) return readAlone(text, signal);
        if (speed > 1) {
          return new Promise((resolve, reject) => {
            const ms = Math.max(150, Math.min(4000, text.length * 35)) / speed;
            const t = setTimeout(resolve, ms);
            if (signal) {
              signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('aborted', 'AbortError')); }, { once: true });
            }
          });
        }
        return new Promise((resolve, reject) => {
          let settled = false;
          let watchdog = null;
          let startTimer = null;
          let tries = 0;
          const finish = (err, next) => {
            if (settled) return;
            settled = true;
            if (watchdog) { clearTimeout(watchdog); watchdog = null; }
            clearTimeout(startTimer);
            if (signal && onAbort) signal.removeEventListener('abort', onAbort);
            if (err) reject(err);
            else resolve(next);
          };
          const onAbort = () => {
            try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
            finish(new DOMException('aborted', 'AbortError'));
          };
          if (signal && signal.aborted) { onAbort(); return; }
          const voices = window.speechSynthesis.getVoices() || [];
          const en = voices.find((v) => /^en[-_]/i.test(v.lang));
          // Không đọc được: hiện chữ đủ lâu để tự đọc. Máy không có giọng tiếng Anh thì nói vậy; có giọng mà không phát
          // được (máy bận) thì thử đọc lại một lần rồi nói đúng "chưa phát được" kèm nút Nghe lại.
          const noVoice = (failed) => {
            if (settled) return;
            finish(null, readAlone(text, signal, { failed, again: () => speakText(text, signal) }));
            try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
          };
          if (voices.length && !en) { noVoice(false); return; }
          const say = () => {
            tries += 1;
            const u = new SpeechSynthesisUtterance(text);
            u.lang = 'en-US';
            if (en) u.voice = en;
            let started = false;
            let stale = false;
            const fail = () => {
              if (settled || stale) return;
              clearTimeout(startTimer);
              if (tries < 2) {
                stale = true; // lần đọc này bỏ; cancel() báo lỗi "canceled" cho nó, bỏ qua
                say();
              } else {
                noVoice(true);
              }
            };
            u.onstart = () => { if (!stale) { started = true; clearTimeout(startTimer); } };
            u.onend = () => { if (stale) return; if (started) finish(null); else fail(); };
            u.onerror = (e) => { if (stale) return; if (e && /^(interrupted|canceled)$/.test(e.error)) finish(null); else fail(); };
            startTimer = setTimeout(() => { if (!started) fail(); }, 4000);
            try {
              window.speechSynthesis.cancel();
              window.speechSynthesis.speak(u);
            } catch {
              fail();
            }
          };
          if (signal) signal.addEventListener('abort', onAbort, { once: true });
          // Watchdog chống treo vô hạn khi Web Speech của trình duyệt không bắn onend/onerror
          const maxMs = Math.max(8000, Math.min(60000, text.length * 140 + 5000));
          watchdog = setTimeout(() => {
            try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
            finish(null);
          }, maxMs);
          say();
        });
      }

      // Tua video tới mốc: video hỏng hoặc không phản hồi thì báo lỗi thay vì treo; "Làm lại câu này" huỷ được (signal).
      // Chỉ chờ trước khi đồng hồ ETS chạy, nên giới hạn chờ không đổi thời gian chuẩn bị / trả lời.
      function seekVideo(time, signal) {
        return new Promise((resolve, reject) => {
          if (!videoEl || Math.abs(videoEl.currentTime - time) < 0.01) { resolve(); return; }
          let timer = null;
          const videoErr = (why) => new Error(`Không phát được video đề (${why}). Kiểm tra tệp video của đề rồi mở lại phòng luyện.`);
          const finish = (err) => {
            if (timer) clearTimeout(timer);
            videoEl.removeEventListener('seeked', onSeeked);
            videoEl.removeEventListener('error', onError);
            if (signal) signal.removeEventListener('abort', onAbort);
            if (err) reject(err);
            else resolve();
          };
          const onSeeked = () => finish(null);
          const onError = () => finish(videoErr('tệp video bị lỗi hoặc không đọc được'));
          const onAbort = () => finish(new DOMException('aborted', 'AbortError'));
          if (signal && signal.aborted) { onAbort(); return; }
          if (videoEl.error) { onError(); return; }
          videoEl.addEventListener('seeked', onSeeked);
          videoEl.addEventListener('error', onError);
          if (signal) signal.addEventListener('abort', onAbort);
          timer = setTimeout(() => finish(videoErr('video không phản hồi khi tua tới chỗ bắt đầu câu')), SEEK_TIMEOUT_MS);
          videoEl.currentTime = time;
        });
      }

      // Video bị dừng từ ngoài (phím phát/dừng của tai nghe): tự phát tiếp một lần, dừng nữa thì báo kèm nút Tiếp tục.
      // Đồng hồ chạy theo video nên đứng yên cùng video; quy tắc ghi âm và giờ ETS không đổi.
      let pausedShown = false;
      const showVideoPaused = (on) => {
        if (!noteEl) return;
        if (on) {
          setNoteShown(true);
          noteEl.innerHTML = String(html`Video đang dừng. <button type="button" class="btn btn--sm" data-sw-sp-video-resume>Tiếp tục</button>`);
          pausedShown = true;
        } else if (pausedShown) {
          pausedShown = false;
          noteEl.textContent = '';
          setNoteShown(false);
        }
      };

      async function playVideoSegment(start, end, signal, onTime) {
        if (!videoEl) return;
        await seekVideo(start, signal);
        videoHold = false;
        await videoEl.play();
        await new Promise((resolve, reject) => {
          let finished = false;
          let vfcId = 0;
          let autoResumed = false;
          const onPause = () => {
            if (finished || videoEl.ended) return;
            if (!autoResumed) {
              autoResumed = true;
              try { Promise.resolve(videoEl.play()).catch(() => showVideoPaused(true)); } catch { showVideoPaused(true); }
              return;
            }
            showVideoPaused(true);
          };
          const onPlaying = () => showVideoPaused(false);
          const cleanupListeners = () => {
            videoEl.pause();
            videoEl.removeEventListener('pause', onPause);
            videoEl.removeEventListener('playing', onPlaying);
            showVideoPaused(false);
            videoEl.removeEventListener('timeupdate', onTimeUpdate);
            videoEl.removeEventListener('ended', stop);
            videoEl.removeEventListener('error', onError);
            if (vfcId && typeof videoEl.cancelVideoFrameCallback === 'function') {
              try { videoEl.cancelVideoFrameCallback(vfcId); } catch { /* ignore */ }
              vfcId = 0;
            }
            if (signal && onAbort) signal.removeEventListener('abort', onAbort);
          };
          const stop = () => {
            if (finished) return;
            finished = true;
            cleanupListeners();
            resolve();
          };
          const fail = (err) => {
            if (finished) return;
            finished = true;
            cleanupListeners();
            reject(err);
          };
          const onTimeUpdate = () => {
            if (onTime) onTime(videoEl.currentTime);
            if (videoEl.currentTime >= end - 0.02 || videoEl.ended) stop();
          };
          const onError = () => fail(new Error('Không phát được video đề (tệp video bị lỗi hoặc bị gián đoạn khi đang phát). Kiểm tra tệp video của đề rồi mở lại phòng luyện.'));
          const onAbort = () => fail(new DOMException('aborted', 'AbortError'));
          const onFrame = (_now, meta) => {
            if (finished) return;
            if (onTime) onTime(meta.mediaTime);
            if (meta.mediaTime >= end - (1 / 30) || videoEl.ended) stop();
            else if (typeof videoEl.requestVideoFrameCallback === 'function') {
              vfcId = videoEl.requestVideoFrameCallback(onFrame);
            }
          };
          if (signal && signal.aborted) { onAbort(); return; }
          if (videoEl.error) { onError(); return; }
          videoEl.addEventListener('timeupdate', onTimeUpdate);
          videoEl.addEventListener('ended', stop);
          videoEl.addEventListener('error', onError);
          videoEl.addEventListener('pause', onPause);
          videoEl.addEventListener('playing', onPlaying);
          if (signal) signal.addEventListener('abort', onAbort, { once: true });
          if (typeof videoEl.requestVideoFrameCallback === 'function') {
            vfcId = videoEl.requestVideoFrameCallback(onFrame);
          }
        });
      }

      async function playVideoWithCountdown(seg, mark, targetS, phase, signal) {
        const plan = TA.sw.countdownPlan([seg], mark, targetS);
        if (!plan) {
          await playVideoSegment(seg[0], seg[1], signal);
          return;
        }
        let started = false;
        let lastT = mark;
        const begin = () => {
          started = true;
          setPhase(phase.label, phase.kind);
          setClockBox(false);
          setVideoClockVisible(true);
        };
        await playVideoSegment(seg[0], plan.cutAt ?? seg[1], signal, (t) => {
          if (t < mark) return;
          if (t > lastT) lastT = t;
          if (!started) begin();
          showClockTime(Math.max(0, targetS - (t - mark)));
        });
        if (!started) begin();
        const endedEarly = Boolean(videoEl && videoEl.ended) || (plan.cutAt == null && lastT < seg[1] - 0.1);
        const topupS = Math.max(plan.topupS || 0, endedEarly ? Math.max(0, targetS - Math.max(0, lastT - mark)) : 0);
        if (topupS > 0) {
          if (videoEl) {
            videoHold = true;
            videoEl.pause();
            videoEl.muted = true;
          }
          await countdown(topupS, signal);
        }
      }

      // Mic rút / hỏng hoặc AudioContext không chạy lại được (câu trước bị ngắt): mở lại mic trước khi bật
      // RESPONSE TIME, để lượt ghi lại không ghi tiếp vào mic đã chết. Không mở lại được thì báo lỗi.
      async function ensureRecorder() {
        if (!recorder || typeof recorder.ready !== 'function') return;
        if (!(await recorder.ready())) return;
        setNote('Đang mở lại mic…');
        const old = recorder;
        recorder = null;
        try { old.close(); } catch { /* ignore */ }
        const rec = new TA.swRecorder.Recorder();
        try {
          await rec.init();
        } catch (err) {
          try { rec.close(); } catch { /* ignore */ }
          throw err;
        }
        if (!alive) { rec.close(); throw new DOMException('aborted', 'AbortError'); }
        recorder = rec;
        bindMic(rec);
        await rec.resume();
        setNote('');
        if (await rec.ready()) {
          throw new Error('Không mở lại được mic hoặc âm thanh của máy. Kiểm tra tai nghe / mic đã cắm và bật, rồi bắt đầu lại.');
        }
      }

      function recordingProblem(diag, mainSamples, glitches) {
        const gotS = Math.floor(mainSamples.length / TA.swRecorder.TARGET_RATE);
        if (diag.interrupted === 'mic_ended') {
          return `mic bị ngắt giữa lúc trả lời (tai nghe hoặc mic bị rút, hết pin hay bị tắt), chỉ ghi được ${gotS} giây`;
        }
        if (diag.interrupted) {
          return `âm thanh của máy bị tạm dừng giữa lúc trả lời (tai nghe Bluetooth ngủ hoặc đổi thiết bị âm thanh), chỉ ghi được ${gotS} giây`;
        }
        if (speed !== 1) return null;
        if (diag.shortfall_s !== null && diag.shortfall_s > MAX_SHORTFALL_S) {
          if (Number(diag.audio_suspended_ms) > 200) {
            return `âm thanh của máy bị tạm dừng khoảng ${(diag.audio_suspended_ms / 1000).toFixed(1)} giây giữa lúc trả lời (tai nghe Bluetooth ngủ hoặc đổi thiết bị âm thanh)`;
          }
          return `trình duyệt thu thiếu khoảng ${diag.shortfall_s.toFixed(1)} giây âm thanh (máy đang bận)`;
        }
        if (glitches >= MAX_GLITCHES) return `bản ghi bị giật ${glitches} chỗ (trình duyệt rớt âm thanh)`;
        if (typeof TA.swRecorder.isSilent === 'function' && TA.swRecorder.isSilent(mainSamples)) {
          return 'bản ghi hoàn toàn không có tiếng (mic có thể đã bị ngắt, tắt tiếng hoặc chọn nhầm thiết bị)';
        }
        return null;
      }

      async function runResponseWindow({ q, respS, graceS, sessionId, signal }) {
        if (videoEl) {
          videoHold = true;
          try { videoEl.pause(); } catch { /* ignore */ }
          videoEl.muted = true;
        }
        if (preview) {
          setPhase('Trả lời (xem thử)', 'response');
          setVideoClockVisible(true);
          await countdown(respS, signal);
          return { upload: Promise.resolve(null), problem: null };
        }
        await ensureRecorder();
        recorder.setMic(true);
        await TA.swRecorder.beep(recorder.ctx, beepLevel ? { level: beepLevel } : {});
        const beepEnd = performance.now();
        setPhase('Đang ghi âm', 'response');
        setClockBox(false);
        showClockTime(respS);
        setVideoClockVisible(true);
        let timeUp = false;

        const actualResp = respS / speed;
        const actualGrace = graceS / speed;
        const { samples, diag } = await recorder.recordWindow(actualResp + actualGrace, {
          signal,
          guard: speed === 1,
          marks: [actualResp],
          onProgress: (recorded) => {
            if (!timeUp) showClockTime((actualResp - recorded) * speed);
          },
          onMark: () => {
            timeUp = true;
            showClockTime(0);
            if (graceS > 0) {
              setPhase('Hết giờ', 'timeup');
              setNote(`Đang ghi thêm ${graceS} giây kiểm tra nói quá giờ (không tính điểm).`);
            }
          },
        });
        recorder.setMic(false);
        setNote('');

        const split = Math.round(actualResp * TA.swRecorder.TARGET_RATE);
        const mainSamples = samples.subarray(0, split);
        const glitches = TA.swRecorder.countCaptureGlitches(mainSamples);
        const mainBlob = TA.swRecorder.encodeWav(mainSamples);
        const tailBlob = graceS > 0 && samples.length > split ? TA.swRecorder.encodeWav(samples.subarray(split)) : null;
        const pageDiag = TA.swRecorder.pageDiagnostics();
        const meta = {
          resp_s: respS,
          grace_s: graceS,
          beep_end_ms: beepEnd,
          user_agent: navigator.userAgent,
          ...diag,
          capture_glitches_client: glitches,
          page_hidden_total_ms: Math.round(pageDiag.hiddenMs),
          page_long_task_total_ms: Math.round(pageDiag.longTaskMs),
        };
        const problem = recordingProblem(diag, mainSamples, glitches);
        uploadsStarted += 1; // phiên đã có bản ghi: rời phòng không xoá phiên
        doneQs.add(q);
        const send = () => uploadWithRetry(() => uploadSpeakingItem(sessionId, q, mainBlob, tailBlob, meta));
        const upload = send();
        upload.retry = send; // màn "chưa tải lên được" gửi lại đúng bản ghi này
        upload.q = q;
        // Lưu bản ghi vào IndexedDB ngay khi ghi xong; tải lên thành công thì xoá.
        recovery.put(sessionId, q, examId, meta, mainBlob, tailBlob).catch(() => {});
        upload.then(() => recovery.del(sessionId, q).catch(() => {}), () => {});
        unsent.add(q); // bảo vệ rời trang cho tới khi bộ máy nhận bản ghi
        upload.then(() => unsent.delete(q), () => {});
        return { upload, problem, meta };
      }

      function askRedo(q, problem) {
        if (cancelAskRedo) cancelAskRedo();
        return new Promise((resolve) => {
          if (!alive || !stageEl) { resolve(false); return; }
          if (videoWrap) videoWrap.hidden = true;
          if (redoBtn) redoBtn.hidden = true;
          // Đã thôi ghi: thanh trên cùng không được còn "Đang ghi âm", đồng hồ đứng hay "Mic sẵn sàng"
          setPhase('Đã dừng ghi', 'timeup');
          setNote('');
          setVideoClockVisible(false);
          setClockBox(true);
          if (micPill) micPill.classList.remove('is-live');
          if (micLabel) micLabel.textContent = 'Mic đang tắt';
          stageEl.hidden = false;
          stageEl.innerHTML = String(html`
            <section class="card card--roomy stack sw-redo-card" role="alertdialog" aria-modal="true" aria-labelledby="sw-redo-title" aria-describedby="sw-redo-desc">
              <h2 class="card__title" id="sw-redo-title">${TA.icon('alert')}Bản ghi câu ${q} có vấn đề</h2>
              <p class="small" id="sw-redo-desc">Câu ${q} ghi âm bị lỗi: ${problem}. Bạn có muốn làm lại câu này không?</p>
              <div class="row-wrap">
                <button type="button" class="btn btn--primary btn--sm" data-sw-redo-yes>${TA.icon('repeat')}Làm lại câu này</button>
                <button type="button" class="btn btn--sm" data-sw-redo-no>Giữ bản ghi, làm tiếp</button>
              </div>
            </section>`);
          const yes = stageEl.querySelector('[data-sw-redo-yes]');
          const no = stageEl.querySelector('[data-sw-redo-no]');
          // Hộp thoại aria-modal: bẫy Tab giữa hai nút, Esc giữ bản ghi.
          let settled = false;
          const onYes = () => done(true);
          const onNo = () => done(false);
          const cancel = () => done(false);
          const done = (v) => {
            if (settled) return;
            settled = true;
            document.removeEventListener('keydown', onKey, true);
            if (yes) yes.removeEventListener('click', onYes);
            if (no) no.removeEventListener('click', onNo);
            if (cancelAskRedo === cancel) cancelAskRedo = null;
            resolve(v);
          };
          const onKey = (e) => {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); return; }
            if (e.key !== 'Tab') return;
            const f = [yes, no].filter(Boolean);
            if (!f.length) return;
            const i = f.indexOf(document.activeElement);
            if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
            else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
          };
          cancelAskRedo = cancel;
          document.addEventListener('keydown', onKey, true);
          if (yes) yes.addEventListener('click', onYes, { once: true });
          if (no) no.addEventListener('click', onNo, { once: true });
          if (yes) yes.focus();
        });
      }

      // ---- Start screen ----
      function renderStartScreen() {
        if (!stageEl || !exam) return;
        const items = exam.data.items || [];
        const isVideo = exam.kind === 'video';
        // Khung chọn câu người học đang mở thì giữ mở qua lần vẽ lại ("Bỏ chọn hết", "Chọn cả 11 câu").
        const pickerEl = stageEl.querySelector('[data-sw-sp-picker]');
        const openPicker = Boolean(pickerEl && pickerEl.open) || (ctx.query && ctx.query.pick === '1')
          || (selectedQs.size > 0 && selectedQs.size < items.length);
        const canStart = (preview || micReady) && selectedQs.size > 0;
        const startWhy = startBlockReason({ preview, micReady, micChecking, micErrorMsg, selected: selectedQs.size });
        const srTitle = $('[data-sw-sp-sr-title]');
        if (srTitle) srTitle.textContent = `${exam.title} · Phòng luyện Speaking`;

        stageEl.hidden = false;
        if (videoWrap) videoWrap.hidden = true;
        setClockBox(true);
        if (redoBtn) redoBtn.hidden = true;
        if (muteToggleBtn) muteToggleBtn.hidden = true;
        setHeading(exam.title, isVideo ? 'Speaking · Video có chỗ bắt đầu từng câu' : 'Speaking · Gói đề chuẩn TOEIC');
        setPhase(preview ? 'Xem thử' : 'Sẵn sàng', 'idle');

        // Vẽ lại làm mất focus: ghi lại nút đang focus để đặt lại sau khi vẽ.
        const focusSel = focusSelectorWithin(stageEl);
        stageEl.innerHTML = String(html`
          <section class="card card--roomy stack sw-start-card">
            <div class="card__head">
              <h2 class="card__title">${TA.icon('mic')}${exam.title}${preview ? ' (Xem thử)' : ''}</h2>
              <span class="chip chip--outline">${isVideo ? 'Video có chỗ bắt đầu câu' : 'Gói đề chuẩn TOEIC'}</span>
            </div>

            <ul class="sw-start-bullets small">
              ${preview
                ? html`<li>Chế độ xem thử chạy đúng thứ tự câu và đồng hồ nhưng không ghi âm và không tạo bài làm.</li>`
                : html`
                  <li>Mỗi câu gồm thời gian chuẩn bị và trả lời theo đúng cấu trúc bài thi TOEIC; nghe tiếng bíp thì bắt đầu nói.</li>
                  <li>Mic chỉ bật khi đồng hồ chuyển sang <strong>RESPONSE TIME</strong>. Âm thanh chỉ lưu cục bộ trên máy.</li>
                  ${isVideo
                    ? html`<li>Video chỉ phát các đoạn đề đã đánh dấu chỗ bắt đầu câu; phần đáp án mẫu và chữa bài chỉ xem được sau khi nộp.</li>`
                    : html`<li>Trước mỗi dạng câu có màn hướng dẫn như bài thi trên máy; câu 8–10 có thời gian đọc tài liệu, câu 10 nghe 2 lần.</li>`}
                  <li>Đừng đóng hay tải lại trang trong lúc đang thi.</li>`}
            </ul>

            ${!preview ? html`
              <div class="sw-mic-setup">
                <div class="row-wrap">
                  <span class="chip ${micChecking ? 'chip--warn' : micReady && !micProblem() ? 'chip--accent' : micErrorMsg ? 'chip--danger' : 'chip--warn'}" role="status">
                    ${TA.icon(micReady && !micProblem() && !micChecking ? 'check' : 'mic')}${micChecking ? 'Đang kiểm tra mic: nói thử vài từ…' : micReady ? micProblem() || 'Mic đã sẵn sàng' : micErrorMsg ? 'Chưa mở được mic' : 'Chưa bật mic'}
                  </span>
                  <button type="button" class="btn btn--sm" data-sw-sp-init-mic ${micChecking ? 'disabled' : ''}>${TA.icon('mic')}${micReady ? 'Thử lại mic' : 'Cho phép & kiểm tra mic'}</button>
                </div>
                ${micErrorMsg ? html`<p class="xs sw-error-text">${micErrorMsg}</p>` : micReady && micLow && !micChecking ? html`
                  <p class="xs sw-warn-text" data-sw-sp-mic-low>Giọng nghe còn nhỏ, chữ chép lời có thể sai nhiều. Ngồi gần micro hơn, tăng mức micro trong ${TA.swRecorder.soundSettingsText ? TA.swRecorder.soundSettingsText() : 'cài đặt âm thanh của máy'}, hoặc dùng tai nghe có micro, rồi bấm Thử lại mic. Vẫn bắt đầu được.</p>` : micReady && micHot && !micChecking ? html`
                  <p class="xs sw-warn-text" data-sw-sp-mic-hot>Tiếng thu quá to nên bị méo, chữ chép lời có thể sai. Hãy giảm mức micro trong ${TA.swRecorder.soundSettingsText ? TA.swRecorder.soundSettingsText() : 'cài đặt âm thanh của máy'} hoặc ngồi xa micro hơn, rồi bấm Thử lại mic. Vẫn bắt đầu được.</p>` : micReady && micNoise && !micChecking ? html`
                  <p class="xs sw-warn-text" data-sw-sp-mic-noise>Mic có thu tiếng nhưng chỉ là tiếng nền đều (quạt, máy lạnh, phòng yên), chưa thấy giọng nói. Bấm Thử lại mic rồi nói vài từ ngay khi thanh mức âm chạy. Vẫn bắt đầu được.</p>` : micReady && micQuiet && !micChecking ? html`
                  <p class="xs sw-warn-text">Mic không thu được tiếng nào trong lúc kiểm tra. Xem mic có bị tắt tiếng hay chọn nhầm thiết bị, rồi nói thử vài từ và bấm Thử lại mic. Vẫn bắt đầu được, nhưng bài có thể không có tiếng.</p>` : html`
                  <p class="xs muted">Bấm nút trên, nói thử vài từ và nhìn thanh mức âm ở góc trên để chắc mic đang nhận tiếng. Kiểm xong mic tắt, chỉ bật lại khi tới lượt trả lời.</p>`}
              </div>` : ''}

            ${resumeOffer && !sameQs(resumeOffer.missing, selectedQs) ? html`
              <p class="small" data-sw-sp-resume-offer>Lượt trước của đề này còn dang dở: ${questionsText(resumeOffer.missing)} chưa ghi. Lượt đó vẫn nằm trong Bài đã làm.
                <a href="#/sw/speaking/${encodeURIComponent(examId)}?q=${resumeOffer.missing.join(',')}">Chỉ luyện ${questionsText(resumeOffer.missing).toLowerCase()}</a></p>` : ''}

            ${marksProblem && marksProblem.qs.some((q) => selectedQs.has(q)) ? html`
              <div class="callout stack-sm" role="alert" data-sw-sp-marks-problem>
                <p class="small">${questionsText(marksProblem.qs)} có chỗ bắt đầu nằm sau khi video đã hết (video dài ${TA.sw.formatTimer(marksProblem.dur)}), nên chưa luyện được. Bỏ chọn câu đó để luyện các câu khác, hoặc chỉnh lại chỗ bắt đầu.</p>
                <div class="row-wrap"><a class="btn btn--sm" href="#/sw/marker/${encodeURIComponent(examId)}?q=${marksProblem.qs[0]}">${TA.icon('sliders')}Chỉnh chỗ bắt đầu</a></div>
              </div>` : ''}

            ${renderQuestionPicker(items, selectedQs, openPicker)}

            <div class="stack-sm">
              <label class="check small">
                <input type="checkbox" data-sw-sp-self ${selfStudy ? 'checked' : ''}>
                Chế độ tự luyện (không cần AI): hiện khung trả lời &amp; cụm từ ăn điểm theo từng câu
              </label>
              ${isVideo ? html`
                <label class="check small">
                  <input type="checkbox" data-sw-sp-mute-visual ${muteVisualTasks ? 'checked' : ''}>
                  Tắt tiếng video ở câu nhìn đề (Câu 1-4). Lúc đọc, chuẩn bị và trả lời, video luôn tắt tiếng
                </label>` : html`
                <label class="check small">
                  <input type="checkbox" data-sw-sp-directions ${withDirections ? 'checked' : ''}>
                  Hiển thị màn hướng dẫn (Directions) trước mỗi dạng câu
                </label>`}
            </div>

            <div class="row-wrap sw-start-actions">
              <button type="button" class="btn btn--primary" data-sw-sp-begin ${canStart ? '' : 'disabled'}${startWhy ? html` aria-describedby="sw-sp-begin-why"` : ''}>
                ${TA.icon('play')}${preview ? 'Bắt đầu xem thử' : !selectedQs.size ? 'Chọn câu để bắt đầu' : selectedQs.size === items.length ? 'Bắt đầu làm đủ 11 câu' : `Bắt đầu luyện ${selectedQs.size} câu`}
              </button>
              ${!preview && micErrorMsg ? html`<a class="btn btn--ghost" href="#/sw/speaking/${encodeURIComponent(examId)}?preview=1">${TA.icon('eye')}Xem thử đề, không ghi âm</a>` : ''}
              ${inQueue
                ? html`<a class="btn btn--ghost" href="#/sw/practice">${TA.icon('chevron-left')}Về danh sách nối tiếp</a>`
                : html`<a class="btn btn--ghost" href="#/sw">${TA.icon('chevron-left')}Quay lại thư viện</a>`}
            </div>
            ${startWhy ? html`<p class="xs muted" id="sw-sp-begin-why" data-sw-sp-begin-why>${startWhy}</p>` : ''}
          </section>`);
        if (focusSel) {
          const again = stageEl.querySelector(focusSel) || stageEl.querySelector('[data-sw-sp-begin]');
          if (again && !again.disabled) again.focus({ preventScroll: true });
        }
      }

      // Bấm lại trong lúc trình duyệt còn hỏi quyền mic (hoặc đang kiểm tra) thì dùng chung lượt đang chạy:
      // mở Recorder thứ hai sẽ để Recorder đầu không bao giờ được đóng, mic sáng mãi.
      let micInit = null;
      async function initMic() {
        if (preview) return true;
        if (micInit) return micInit;
        let ok = false;
        let settle = () => {};
        micInit = new Promise((r) => { settle = r; });
        micErrorMsg = '';
        if (recorder) {
          try { recorder.close(); } catch { /* ignore */ }
          recorder = null;
        }
        let rec = null;
        try {
          rec = new TA.swRecorder.Recorder();
          await rec.init();
          if (!alive) { rec.close(); return false; }
          recorder = rec;
          bindMic(rec);
          // Đo mức tiếng trong lúc người học nói thử, rồi tắt micro: micro chỉ bật lại khi tới RESPONSE TIME.
          const levels = [];
          const stopTick = rec.onTick((msg) => { if (msg && typeof msg.rms === 'number') levels.push(msg.rms); });
          rec.setMic(true);
          await rec.resume();
          micChecking = true;
          renderStartScreen();
          await new Promise((r) => setTimeout(r, 2500));
          stopTick();
          micChecking = false;
          if (!alive) return false;
          // Rút mic, tai nghe hết pin ngay trong lúc kiểm: các mức đo trước đó vẫn đẹp nhưng mic đã chết
          if (typeof rec.ready === 'function' && await rec.ready() === 'mic_ended') {
            throw new Error('Mic đã bị ngắt trong lúc kiểm tra (bị rút, hết pin hoặc bị tắt). Cắm lại mic rồi bấm Cho phép & kiểm tra mic.');
          }
          if (recorder === rec) rec.setMic(false);
          const lv = typeof TA.swRecorder.micLevelCheck === 'function' ? TA.swRecorder.micLevelCheck(levels).state : TA.swRecorder.micCheckVerdict(levels);
          micQuiet = lv === 'quiet';
          micLow = lv === 'low';
          micHot = lv === 'hot';
          micNoise = lv === 'noise';
          micReady = true;
          if (micLabel) micLabel.textContent = micProblem() || 'Mic sẵn sàng';
          renderStartScreen();
          // Nút vừa bấm bị khoá trong lúc kiểm nên mất tiêu điểm: đưa sang việc kế tiếp
          const next = stageEl && stageEl.querySelector('[data-sw-sp-begin]');
          if (next && !next.disabled && lostFocus()) next.focus({ preventScroll: true });
          ok = true;
          return true;
        } catch (err) {
          // init() có thể hỏng sau khi đã xin được mic (AudioWorklet, AudioContext): đóng để tắt luồng mic
          if (rec) {
            try { rec.close(); } catch { /* ignore */ }
            if (recorder === rec) recorder = null;
          }
          if (!alive) return false;
          micChecking = false;
          micQuiet = false;
          micLow = false;
          micHot = false;
          micNoise = false;
          micReady = false;
          micErrorMsg = (err && err.message) || 'Không mở được mic.';
          renderStartScreen();
          return false;
        } finally {
          micInit = null;
          settle(ok);
        }
      }

      // ---- Run Pack exam ----
      async function runPackExam(qs, sessionId) {
        const items = exam.data.items || [];
        const byQ = Object.fromEntries(items.map((i) => [i.q, i]));
        const firstOfTask = {};
        for (const q of qs) {
          if (!(byQ[q].task in firstOfTask)) firstOfTask[byQ[q].task] = q;
        }
        const graceS = Number(cfg.recording && cfg.recording.grace_s) || 0;
        const readingS = exam.data.custom_timing && exam.data.info_reading_s !== undefined
          ? Number(exam.data.info_reading_s)
          : Number(cfg.structure && cfg.structure.info_reading_s) || 45;
        const repeatedQ = Number(cfg.structure && cfg.structure.repeated_question) || 10;

        const playQuestionPrompt = async (item, signal) => {
          if (item.question_audio) {
            if (await playAudioFile(mediaUrl(examId, item.question_audio), signal)) return;
            // Tệp hỏng hoặc thiếu: báo, rồi đọc câu hỏi bằng giọng máy nếu có chữ
            setNote(item.question_text
              ? `Không phát được âm thanh câu hỏi của câu ${item.q}. Câu hỏi được đọc bằng giọng máy.`
              : `Không phát được âm thanh câu hỏi của câu ${item.q}. Kiểm tra tệp âm thanh của đề.`);
          }
          if (item.question_text) {
            await speakText(item.question_text, signal);
          }
        };

        const runOnePackQ = async (q, signal, { skipReading = false } = {}) => {
          const item = byQ[q];
          currentQ = q;
          currentTask = item.task;
          setHeading(`Câu ${q} / 11`, TA.sw.taskLabel(item.task));
          setClockBox(true);
          stageEl.hidden = false;

          const guideHtml = selfStudy && TA.swSelfCheck
            ? TA.swSelfCheck.renderPracticeGuide(item, { open: true }) : '';

          if (item.task === 'read_aloud') {
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack sw-prompt-card">
                <p class="xs muted">Read the text aloud</p>
                <div class="sw-passage" lang="en">${item.reference_text || ''}</div>
                ${guideHtml}
              </section>`);
          } else if (item.task === 'describe_picture') {
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack sw-prompt-card sw-prompt-card--center">
                <p class="xs muted">Describe the picture</p>
                <img class="sw-sp-picture" src="${mediaUrl(examId, item.image)}" alt="Tranh câu ${q}">
                ${guideHtml}
              </section>`);
            const pic = stageEl.querySelector('.sw-sp-picture');
            if (pic) pic.addEventListener('error', () => setNote(`Không tải được tranh của câu ${q}. Kiểm tra tệp tranh của đề.`), { once: true });
          } else if (item.task === 'respond_questions') {
            const context = item.context || (byQ[5] && byQ[5].context) || '';
            const hideQ = q === firstOfTask.respond_questions && context && !item.intro_media && !skipReading;
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack sw-prompt-card">
                ${context ? html`<p class="sw-context" lang="en">${context}</p>` : ''}
                <p class="sw-question" lang="en" data-sw-sp-qtext ${hideQ ? 'hidden' : ''}>${hideQ ? '' : (item.question_text || '')}</p>
                ${guideHtml}
              </section>`);
            if (q === firstOfTask.respond_questions && context && !item.intro_media && !skipReading) {
              setPhase('Nghe tình huống', 'prompt');
              await speakText(context, signal);
              const qEl = stageEl.querySelector('[data-sw-sp-qtext]');
              if (qEl) { qEl.textContent = item.question_text || ''; qEl.hidden = false; }
            }
          } else if (item.task === 'respond_info') {
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack sw-prompt-card">
                <p class="xs muted">Respond using the information provided</p>
                <div class="sw-sp-doc">${renderDocumentHtml(examId, [byQ[8], byQ[9], byQ[10]])}</div>
                ${item.question_text ? html`<p class="xs muted sw-sp-q-hint">Nghe câu hỏi (câu ${q}${q === repeatedQ ? ', nghe 2 lần' : ''}).</p>` : ''}
                ${guideHtml}
              </section>`);
            const docImg = stageEl.querySelector('.sw-sp-doc-img');
            if (docImg) docImg.addEventListener('error', () => setNote('Không tải được tài liệu của câu 8-10. Kiểm tra tệp tài liệu của đề.'), { once: true });
            if (q === firstOfTask.respond_info && !skipReading) {
              setPhase('Đọc tài liệu', 'prep');
              await countdown(readingS, signal);
            }
          } else {
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack sw-prompt-card">
                <p class="xs muted">Express an opinion</p>
                <p class="sw-question" lang="en">${item.question_text || ''}</p>
                ${guideHtml}
              </section>`);
          }

          setPhase('Nghe đề', 'prompt');
          if (item.intro_media && !(await playAudioFile(mediaUrl(examId, item.intro_media), signal))) {
            setNote(`Không phát được âm thanh phần nghe của câu ${q}. Kiểm tra tệp âm thanh của đề.`);
          }
          if (['respond_questions', 'respond_info', 'express_opinion'].includes(item.task)) {
            await playQuestionPrompt(item, signal);
            if (q === repeatedQ) await playQuestionPrompt(item, signal);
          }

          if (Number(item.prep_s) > 0) {
            setPhase('Chuẩn bị', 'prep');
            await countdown(item.prep_s, signal);
          }
          return runResponseWindow({ q, respS: Number(item.resp_s), graceS, sessionId, signal });
        };

        const uploads = runUploads;
        let lastTask = null;
        for (const q of qs) {
          if (!alive) return null;
          const task = byQ[q].task;
          if (withDirections && task !== lastTask) {
            const ctrl = new AbortController();
            activeAbort = ctrl;
            activeQ = 0;
            if (redoBtn) redoBtn.hidden = true; // màn hướng dẫn: chưa có câu nào để làm lại
            const d = directionsFor(task, items.filter((i) => i.task === task), readingS);
            setHeading('TOEIC Speaking', TA.sw.taskLabel(task));
            setPhase('Hướng dẫn', 'idle');
            setClockBox(true);
            stageEl.hidden = false;
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack sw-directions" lang="en">
                <h2>${d.title}</h2>
                <p><strong>Directions:</strong> ${d.text}</p>
                ${d.vi ? html`<details lang="vi" class="sw-directions__vi"><summary>Xem bản tiếng Việt</summary><p>${d.vi}</p></details>` : ''}
                <div class="row-wrap" lang="vi">
                  <button type="button" class="btn btn--sm" data-sw-sp-skip-dir>Bỏ qua hướng dẫn</button>
                </div>
              </section>`);
            const skipBtn = stageEl.querySelector('[data-sw-sp-skip-dir]');
            if (skipBtn) skipBtn.addEventListener('click', () => ctrl.abort(), { once: true });
            try {
              await speakText(`${d.title}. Directions: ${d.text}`, ctrl.signal);
            } catch (err) {
              if (!err || err.name !== 'AbortError') throw err;
              if (!alive) return null;
            } finally {
              activeAbort = null;
            }
          }
          lastTask = task;

          let skipReading = false;
          for (;;) {
            if (!alive) return null;
            const ctrl = new AbortController();
            activeAbort = ctrl;
            activeQ = q;
            if (redoBtn) redoBtn.hidden = false;
            try {
              const res = await runOnePackQ(q, ctrl.signal, { skipReading });
              activeAbort = null;
              activeQ = 0;
              if (res.problem && !noRedo) {
                res.upload.catch(() => {});
                const again = await askRedo(q, res.problem);
                if (again) {
                  await res.upload.catch(() => {});
                  skipReading = true;
                  continue;
                }
              }
              uploads.push(res.upload);
              break;
            } catch (err) {
              activeAbort = null;
              activeQ = 0;
              if (!alive) return null;
              if (!err || err.name !== 'AbortError') throw err;
              if (recorder) recorder.setMic(false);
              stopAudio();
              if (redoBtn) redoBtn.hidden = true;
              skipReading = true;
              setPhase('Tạm dừng', 'idle');
              setNote(`Đã huỷ câu ${q}. Bấm "Làm lại câu ${q}" để ghi lại từ đầu.`);
              stageEl.hidden = false;
              stageEl.innerHTML = String(html`
                <section class="card card--roomy stack sw-redo-card">
                  <h2 class="card__title">Đã tạm dừng ở câu ${q}</h2>
                  <p class="small muted">Bấm nút dưới để làm lại câu ${q}.</p>
                  <div class="row-wrap">
                    <button type="button" class="btn btn--primary btn--sm" data-sw-sp-resume>${TA.icon('play')}Làm lại câu ${q}</button>
                  </div>
                </section>`);
              await new Promise((resolve) => {
                const btn = stageEl.querySelector('[data-sw-sp-resume]');
                if (btn) btn.addEventListener('click', resolve, { once: true });
                else resolve();
              });
              setNote('');
            }
          }
        }
        return uploads;
      }

      // ---- Run Video exam ----
      async function runVideoExam(qs, sessionId) {
        const allItems = exam.data.items || [];
        const items = allItems.filter((i) => qs.includes(i.q));
        const graceS = Number(cfg.recording && cfg.recording.grace_s) || 0;
        const readingS = Number(cfg.structure && cfg.structure.info_reading_s) || 45;
        const readingPlan = singleQuestionReadingPlan(allItems, qs, readingS);

        if (videoWrap) videoWrap.hidden = false;
        if (stageEl) stageEl.hidden = true;
        if (muteToggleBtn) muteToggleBtn.hidden = false;
        if (videoEl) {
          videoEl.controls = false;
          if (!videoEl.getAttribute('src')) videoEl.src = videoUrl(examId);
        }

        // Đồng hồ trên hình chỉ là khung che do người học vẽ (tự đặt đúng chỗ đồng hồ của video). Không vẽ thì chỉ có đồng hồ
        // trên thanh: đồng hồ Nhịp tự đặt ở vị trí cố định từng đè lên đồng hồ của video và che dòng cuối tài liệu.
        const mask = exam.data.timer_mask || null;
        overlayClock = false;
        if (mask && timerMask) {
          timerMask.hidden = false;
          const placeMask = () => placeOverVideo(timerMask, videoEl, mask);
          placeMask();
          window.addEventListener('resize', placeMask);
          cleanups.push(() => window.removeEventListener('resize', placeMask));
        }

        const uploads = runUploads;
        for (const item of items) {
          if (!alive) return null;
          const readFirst = Boolean(readingPlan && item.q === readingPlan.targetQ);
          // Luyện lẻ câu 9–10: đọc tài liệu một lần từ khung Q8 (tắt tiếng); làm lại câu thì không chờ lại 45 giây.
          let readDone = false;
          for (;;) {
            if (!alive) return null;
            const ctrl = new AbortController();
            activeAbort = ctrl;
            activeQ = item.q;
            if (redoBtn) redoBtn.hidden = false;
            try {
              const q = item.q;
              currentTask = item.task;
              currentQ = q;
              setHeading(`Câu ${q} / 11`, TA.sw.taskLabel(item.task));
              setPhase('Xem đề', 'prompt');
              setVideoClockVisible(false);
              if (videoWrap) videoWrap.hidden = false;
              if (stageEl) {
                if (selfStudy && TA.swSelfCheck) {
                  stageEl.hidden = false;
                  stageEl.innerHTML = String(TA.swSelfCheck.renderPracticeGuide(item, { timingItem: item, open: false }));
                } else {
                  stageEl.hidden = true;
                }
              }

              if (readFirst && !readDone && readingPlan && readingPlan.frameAt != null) {
                await seekVideo(readingPlan.frameAt, ctrl.signal);
                if (videoEl) {
                  videoHold = true;
                  videoEl.pause();
                  videoEl.muted = true;
                }
                setPhase('Đọc tài liệu', 'reading');
                setVideoClockVisible(true);
                await countdown(readingPlan.readingS, ctrl.signal);
                setVideoClockVisible(false);
                readDone = true;
                setPhase('Xem đề', 'prompt');
              }

              const playSegs = sanitizePlaySegments(item);
              const lastIdx = playSegs.length - 1;
              let prepDone = false;
              for (let i = 0; i <= lastIdx; i++) {
                const seg = playSegs[i];
                const inSeg = (m) => typeof m === 'number' && m >= seg[0] - 1e-6 && m < seg[1];
                if (q === 8 && inSeg(item.reading_video_start)) {
                  await playVideoWithCountdown(seg, item.reading_video_start, readingS,
                    { label: 'Đọc tài liệu', kind: 'reading' }, ctrl.signal);
                  setPhase('Xem đề', 'prompt');
                  setVideoClockVisible(false);
                } else if (i === lastIdx && Number(item.prep_s) > 0 && inSeg(item.prep_video_start)) {
                  await playVideoWithCountdown(seg, item.prep_video_start, Number(item.prep_s),
                    { label: 'Chuẩn bị', kind: 'prep' }, ctrl.signal);
                  prepDone = true;
                } else {
                  syncVideoMute();
                  await playVideoSegment(seg[0], seg[1], ctrl.signal);
                }
              }

              if (Number(item.prep_s) > 0 && !prepDone) {
                if (videoEl) {
                  videoHold = true;
                  videoEl.pause();
                  videoEl.muted = true;
                  // Giữ khung lùi một chút: đồng hồ của video đã bắt đầu đếm ngay sau chỗ dừng, số cũ sẽ đứng yên trên hình.
                  const lastSeg = playSegs[lastIdx];
                  if (lastSeg && videoEl.currentTime >= lastSeg[1] - 0.1) {
                    try { videoEl.currentTime = Math.max(lastSeg[0], lastSeg[1] - HOLD_BACK_S); } catch { /* ignore */ }
                  }
                }
                setPhase('Chuẩn bị', 'prep');
                setVideoClockVisible(true);
                await countdown(Number(item.prep_s), ctrl.signal);
              }

              const res = await runResponseWindow({ q, respS: Number(item.resp_s), graceS, sessionId, signal: ctrl.signal });
              activeAbort = null;
              activeQ = 0;
              if (res.problem && !noRedo) {
                res.upload.catch(() => {});
                const again = await askRedo(q, res.problem);
                if (again) {
                  await res.upload.catch(() => {});
                  continue;
                }
              }
              uploads.push(res.upload);
              break;
            } catch (err) {
              activeAbort = null;
              activeQ = 0;
              if (!alive) return null;
              if (!err || err.name !== 'AbortError') throw err;
              if (recorder) recorder.setMic(false);
              if (redoBtn) redoBtn.hidden = true;
              if (videoEl) videoEl.pause();
              setVideoClockVisible(false);
              setPhase('Tạm dừng', 'idle');
              if (videoWrap) videoWrap.hidden = true;
              stageEl.hidden = false;
              stageEl.innerHTML = String(html`
                <section class="card card--roomy stack sw-redo-card">
                  <h2 class="card__title">Đã tạm dừng ở câu ${item.q}</h2>
                  <p class="small muted">Bấm nút dưới để phát lại đề và ghi lại câu ${item.q} từ đầu.</p>
                  <div class="row-wrap">
                    <button type="button" class="btn btn--primary btn--sm" data-sw-sp-resume>${TA.icon('play')}Làm lại câu ${item.q}</button>
                  </div>
                </section>`);
              await new Promise((resolve) => {
                const btn = stageEl.querySelector('[data-sw-sp-resume]');
                if (btn) btn.addEventListener('click', resolve, { once: true });
                else resolve();
              });
            }
          }
        }
        return uploads;
      }

      // ---- Video: độ dài, nạp lại ----
      // Chờ video biết độ dài (tối đa 6 giây); chưa biết thì trả NaN và không chặn gì.
      function videoDuration() {
        if (!videoEl) return Promise.resolve(NaN);
        const now = Number(videoEl.duration);
        if (Number.isFinite(now) && now > 0) return Promise.resolve(now);
        return new Promise((resolve) => {
          let timer = null;
          const done = () => {
            clearTimeout(timer);
            videoEl.removeEventListener('loadedmetadata', done);
            videoEl.removeEventListener('error', done);
            resolve(Number(videoEl.duration));
          };
          videoEl.addEventListener('loadedmetadata', done);
          videoEl.addEventListener('error', done);
          timer = setTimeout(done, 6000);
        });
      }

      // Video đã báo lỗi vì Nhịp tắt giữa chừng: nạp lại tệp khi Nhịp chạy lại (quá 15 giây thì thôi chờ, lần tua sẽ báo lỗi thật).
      function reloadVideo() {
        return new Promise((resolve) => {
          if (!videoEl) { resolve(); return; }
          let timer = null;
          const done = () => {
            clearTimeout(timer);
            videoEl.removeEventListener('loadedmetadata', done);
            videoEl.removeEventListener('error', done);
            resolve();
          };
          videoEl.addEventListener('loadedmetadata', done);
          videoEl.addEventListener('error', done);
          timer = setTimeout(done, 15000);
          try {
            videoEl.removeAttribute('src');
            videoEl.src = videoUrl(examId);
            videoEl.load();
          } catch { done(); }
        });
      }

      async function reopenRecorder() {
        if (recorder) { try { recorder.close(); } catch { /* ignore */ } recorder = null; }
        const rec = new TA.swRecorder.Recorder();
        try {
          await rec.init();
        } catch (err) {
          try { rec.close(); } catch { /* ignore */ }
          throw err;
        }
        if (!alive) { rec.close(); throw new DOMException('aborted', 'AbortError'); }
        recorder = rec;
        bindMic(rec);
        rec.setMic(false);
        await rec.resume();
      }

      const engineUp = async () => {
        try {
          const st = await TA.sw.status();
          return Boolean(st && st.state === 'ready');
        } catch { return false; }
      };

      /** Chờ Nhịp chạy lại khi mất kết nối giữa bài, tự tải bản ghi rồi trả danh sách câu còn lại (hoặc null/undefined). */
      async function recoverRun(err, sessionId, qs) {
        const status = err && err.status;
        const down = (err && (err.code === 'network' || err.code === 'starting')) || status === 0 || status >= 500 || !(await engineUp());
        if (!alive) return null;
        if (!down) return undefined;
        const enc = encodeURIComponent(sessionId);
        let waitErr = { status: 0 };
        runState = 'error';
        if (recorder) { try { recorder.close(); } catch { /* ignore */ } recorder = null; }
        renderTargetsBar();
        if (videoWrap) videoWrap.hidden = true;
        setClockBox(true);
        if (redoBtn) redoBtn.hidden = true;
        if (muteToggleBtn) muteToggleBtn.hidden = true;
        setVideoClockVisible(false);
        setNote('');
        if (micPill) micPill.classList.remove('is-live');
        if (micLabel) micLabel.textContent = 'Mic đã tắt';
        for (;;) {
          setHeading(exam.title, 'Nhịp đã dừng giữa bài');
          setPhase('Chờ Nhịp', 'timeup');
          stageEl.hidden = false;
          stageEl.innerHTML = String(html`
            <section class="card card--roomy stack" role="alert">
              <h2 class="card__title sw-error-text">${TA.icon('alert')}Nhịp đã dừng giữa bài</h2>
              <p class="small">${doneQs.size ? `${questionsText([...doneQs])} đã ghi xong và được giữ trên máy.` : 'Chưa ghi câu nào trong bài này.'} Mở lại Nhịp (bấm biểu tượng <strong>Nhịp TOEIC</strong>): trang sẽ tự tải bản ghi lên rồi cho bạn làm tiếp.</p>
              <p class="small muted">Đang chờ Nhịp chạy lại…</p>
              <div class="row-wrap">
                <button type="button" class="btn btn--primary btn--sm" data-sw-sp-wait-engine>${TA.icon('repeat')}Thử lại ngay</button>
                <a class="btn btn--ghost btn--sm" href="#/sw/review/${enc}">Mở bài làm</a>
              </div>
            </section>`);
          await waitRetry(stageEl.querySelector('[data-sw-sp-wait-engine]'), waitErr);
          if (!alive) return null;
          setPhase('Đang lưu', 'idle');
          stageEl.innerHTML = String(html`
            <section class="card card--roomy stack">
              <h2 class="card__title">Đang tải bản ghi lên…</h2>
              <p class="small muted">Đừng đóng trang cho tới khi xong.</p>
            </section>`);
          // Gửi lại các câu chưa lên máy; câu nào lên rồi thì thay bằng lời hứa đã xong để bước nộp không gửi lại
          const settled = await Promise.allSettled(runUploads);
          if (!alive) return null;
          const bad = runUploads.filter((_, i) => settled[i].status === 'rejected');
          let stillBad = false;
          if (bad.length) {
            const again = await Promise.allSettled(bad.map((p) => (
              typeof p.retry === 'function' ? p.retry().then((r) => { settleSent(sessionId, p.q); return r; }) : Promise.reject(new Error('Không còn bản ghi để tải lại.'))
            )));
            if (!alive) return null;
            again.forEach((r, i) => {
              if (r.status === 'fulfilled') runUploads[runUploads.indexOf(bad[i])] = Promise.resolve(null);
              else { stillBad = true; waitErr = r.reason || waitErr; }
            });
          }
          if (stillBad) continue;
          let sess = null;
          let ended = '';
          try {
            sess = await TA.sw.api.get(`/sessions/${enc}`);
          } catch (e) {
            if (!alive) return null;
            if (e && e.status === 404) ended = 'gone';
            else if (e && e.status && e.status < 500) ended = 'closed';
            else { waitErr = e || waitErr; continue; }
          }
          if (!ended && sess && sess.completed_at) ended = 'closed';
          const remaining = qs.filter((q) => !doneQs.has(q));
          if (ended) {
            setHeading(exam.title, 'Phiên Speaking đã dừng');
            setPhase('Đã dừng', 'timeup');
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack" role="alert">
                <h2 class="card__title sw-error-text">${TA.icon('alert')}Bài này không làm tiếp được</h2>
                <p class="small">${ended === 'gone' ? 'Bài này đã bị xoá khỏi máy.' : 'Bài này đã nộp rồi.'}${ended === 'closed' && doneQs.size ? ` ${questionsText([...doneQs])} đã ghi xong nằm trong Bài đã làm.` : ''}</p>
                <div class="row-wrap">
                  ${ended === 'closed' ? html`<a class="btn btn--primary btn--sm" href="#/sw/review/${enc}">Mở bài làm</a>` : ''}
                  <a class="btn ${ended === 'closed' ? 'btn--ghost' : 'btn--primary'} btn--sm" href="#/sw">Về Nói &amp; Viết</a>
                </div>
              </section>`);
            return null;
          }
          if (!remaining.length) return [];
          setHeading(exam.title, 'Nhịp đã chạy lại');
          setPhase('Sẵn sàng', 'idle');
          stageEl.innerHTML = String(html`
            <section class="card card--roomy stack" role="status">
              <h2 class="card__title">${TA.icon('check')}Nhịp đã chạy lại, bản ghi đã lên máy</h2>
              <p class="small">${doneQs.size ? `${questionsText([...doneQs])} đã lưu. ` : ''}Bấm nút dưới để làm tiếp từ câu ${remaining[0]}.</p>
              <div class="row-wrap">
                <button type="button" class="btn btn--primary btn--sm" data-sw-sp-continue>${TA.icon('play')}Làm tiếp từ câu ${remaining[0]}</button>
                <a class="btn btn--ghost btn--sm" href="#/sw/review/${enc}">Mở bài làm</a>
              </div>
            </section>`);
          await new Promise((resolve) => {
            const btn = stageEl.querySelector('[data-sw-sp-continue]');
            if (btn) btn.addEventListener('click', resolve, { once: true }); else resolve();
          });
          if (!alive) return null;
          await reopenRecorder();
          if (exam.kind === 'video') await reloadVideo();
          if (!alive) return null;
          runState = 'running';
          renderTargetsBar();
          return remaining;
        }
      }

      // Lượt trước của đề này còn dang dở (đã ghi một phần, chưa nộp): mời chỉ luyện các câu còn thiếu.
      async function loadResumeOffer() {
        if (preview || inQueue || !exam) return;
        try {
          const list = await TA.sw.api.get('/sessions');
          if (!alive || !Array.isArray(list)) return;
          const ids = new Set([examId, exam.data && exam.data.test_id].filter(Boolean));
          const cand = list.find((x) => x && ids.has(x.test_id) && !x.completed_at && x.recorded_count > 0 && x.recorded_count < x.item_count);
          if (!cand) return;
          const sess = await TA.sw.api.get(`/sessions/${encodeURIComponent(cand.id)}`);
          if (!alive || !sess || sess.completed_at) return;
          const inExam = new Set((exam.data.items || []).map((i) => i.q));
          const missing = (sess.items || []).filter((i) => !i.has_audio && inExam.has(i.q)).map((i) => i.q).sort((a, b) => a - b);
          if (!missing.length) return;
          resumeOffer = { id: cand.id, missing };
          if (runState === 'ready') renderStartScreen();
        } catch { /* không có lời mời cũng không sao */ }
      }

      // ---- Begin Flow ----
      async function startExam() {
        if (runState !== 'ready' || !exam || !cfg) return;
        const qs = [...selectedQs].sort((a, b) => a - b);
        if (!qs.length) return;
        const allQs = (exam.data.items || []).map((i) => i.q);
        const isPractice = qs.length < allQs.length;
        // Chặn lần bấm thứ hai trong lúc chờ mic và tạo phiên (bấm đúp từng có thể chạy hai lượt).
        runState = 'starting';

        // Chỗ bắt đầu nằm sau khi video đã hết: không bắt đầu (video sẽ chạy từ đầu, sai đề), chỉ đường tới trang đánh dấu.
        if (exam.kind === 'video') {
          const dur = await videoDuration();
          if (!alive) return;
          const bad = (exam.data.items || []).filter((it) => qs.includes(it.q) && marksBeyondEnd(it, dur)).map((it) => it.q);
          if (bad.length) {
            marksProblem = { dur, qs: bad };
            runState = 'ready';
            renderStartScreen();
            return;
          }
          marksProblem = null;
        }

        if (!preview) {
          if (!recorder) {
            const ok = await initMic();
            if (!ok) {
              if (alive && runState === 'starting') runState = 'ready';
              return;
            }
          }
          recorder.setMic(false);
          await recorder.resume();
        }

        runState = 'running';
        renderTargetsBar();
        runUploads = [];
        doneQs.clear();
        const recoveryBox = $('[data-sw-sp-recovery]');
        if (recoveryBox) recoveryBox.hidden = true; // khung bản ghi cũ không đè lên đề trong lúc làm
        let sessionId = null;
        try {
          if (!preview) {
            const created = await TA.sw.api.post('/sessions', {
              exam_id: examId,
              questions: isPractice ? qs : null,
            });
            if (!alive) return;
            sessionId = created.session_id;
            activeSessionId = sessionId;
            uploadsStarted = 0;
            if (TA.activeVocab && targets.length) {
              TA.activeVocab.saveForSession('speaking', sessionId, targets);
            }
          }

          let todo = qs;
          for (;;) {
            try {
              const ran = exam.kind === 'video'
                ? await runVideoExam(todo, sessionId)
                : await runPackExam(todo, sessionId);
              if (!alive || !ran) return;
              break;
            } catch (err) {
              if (!alive) return;
              const next = sessionId && !preview ? await recoverRun(err, sessionId, qs) : undefined;
              if (next === undefined) throw err;
              if (next === null) return;
              if (!next.length) break;
              todo = next;
            }
          }
          const uploads = runUploads;

          runState = 'saving';
          renderTargetsBar();
          if (redoBtn) redoBtn.hidden = true;
          if (muteToggleBtn) muteToggleBtn.hidden = true;
          if (videoWrap) videoWrap.hidden = true;
          setClockBox(true);
          setVideoClockVisible(false);
          setHeading(exam.title, preview ? 'Xem thử hoàn tất' : 'Đang lưu bài nói…');
          setPhase(preview ? 'Xong' : 'Đang lưu', 'idle');

          stageEl.hidden = false;
          stageEl.innerHTML = String(html`
            <section class="card card--roomy stack">
              <h2 class="card__title">${preview ? 'Đã xem thử xong' : 'Đang lưu các bản ghi âm…'}</h2>
              <p class="small muted">${preview ? 'Chỗ bắt đầu từng câu và đồng hồ đã chạy trọn vòng.' : 'Đừng đóng trang cho tới khi các câu tải lên xong.'}</p>
              ${preview ? html`<div class="row-wrap"><a class="btn btn--primary btn--sm" href="#/sw">Về Nói &amp; Viết</a></div>` : ''}
            </section>`);

          const settled = await Promise.allSettled(uploads);
          if (!alive) return;
          if (preview) {
            runState = 'done';
            return;
          }

          // Câu tải lên lỗi đã lưu tạm trong IndexedDB; cho thử tải lại ngay tại đây.
          let pending = uploads.filter((_, i) => settled[i].status === 'rejected');
          let lastErr = (settled.find((r) => r.status === 'rejected') || {}).reason;
          if (pending.length && recorder) {
            try { recorder.close(); } catch { /* ignore */ }
            recorder = null; // đã ghi xong: tắt mic trong lúc chờ tải lại
          }
          while (pending.length) {
            runState = 'error';
            renderTargetsBar();
            setHeading(exam.title, 'Chưa tải lên được');
            setPhase('Chưa tải lên', 'timeup');
            if (micPill) micPill.classList.remove('is-live');
            if (micLabel) micLabel.textContent = 'Mic đã tắt';
            const why = lastErr && (lastErr.userMessage || lastErr.message);
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack" role="alert">
                <h2 class="card__title sw-error-text">${TA.icon('alert')}Có ${pending.length} câu chưa tải lên được</h2>
                <p class="small">Bản ghi đã được <strong>lưu tạm trên máy</strong> — tải lại trang cũng không mất. Nhịp chạy lại thì các câu này tự tải lên; muốn làm sau thì rời phòng, mở lại và khôi phục từ khung ở đầu trang.</p>
                <p class="small muted">Kiểm tra Nhịp còn mở không (bấm biểu tượng <strong>Nhịp TOEIC</strong> để mở lại).${why ? ` Lỗi: ${why}` : ''}</p>
                <div class="row-wrap">
                  <button type="button" class="btn btn--primary btn--sm" data-sw-sp-retry-upload>${TA.icon('repeat')}Thử tải lại</button>
                  <a class="btn btn--ghost btn--sm" href="#/sw/review/${encodeURIComponent(sessionId)}">Mở bài làm</a>
                </div>
              </section>`);
            await waitRetry(stageEl.querySelector('[data-sw-sp-retry-upload]'), lastErr);
            if (!alive) return;
            runState = 'saving';
            renderTargetsBar();
            setHeading(exam.title, 'Đang lưu bài nói…');
            setPhase('Đang lưu', 'idle');
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack">
                <h2 class="card__title">Đang tải lại ${pending.length} câu…</h2>
                <p class="small muted">Đừng đóng trang cho tới khi các câu tải lên xong.</p>
              </section>`);
            const again = await Promise.allSettled(pending.map((p) => (
              typeof p.retry === 'function' ? p.retry().then((r) => { settleSent(sessionId, p.q); return r; }) : Promise.reject(new Error('Không còn bản ghi để tải lại.'))
            )));
            if (!alive) return;
            lastErr = (again.find((r) => r.status === 'rejected') || {}).reason;
            pending = pending.filter((_, i) => again[i].status === 'rejected');
          }

          // Nộp lỗi thoáng qua (bộ máy khởi động lại, 5xx, mất kết nối): bản ghi đã nằm trên máy, cho nộp lại.
          if (recorder) { recorder.close(); recorder = null; }
          for (;;) {
            try {
              await TA.sw.api.post(`/sessions/${encodeURIComponent(sessionId)}/finish`, {});
              break;
            } catch (err) {
              if (!alive) return;
              if (err && err.status && err.status < 500) throw err;
              runState = 'error';
              setHeading(exam.title, 'Chưa nộp được bài nói');
              setPhase('Chưa nộp', 'timeup');
              const why = err && (err.userMessage || err.message);
              stageEl.innerHTML = String(html`
                <section class="card card--roomy stack" role="alert">
                  <h2 class="card__title sw-error-text">${TA.icon('alert')}Chưa nộp được bài Speaking</h2>
                  <p class="small">Các câu đã tải lên đủ và đang lưu trên máy. Kiểm tra Nhịp còn mở không (bấm biểu tượng <strong>Nhịp TOEIC</strong> để mở lại): Nhịp chạy lại thì bài tự nộp.${why ? ` Lỗi: ${why}` : ''}</p>
                  <div class="row-wrap">
                    <button type="button" class="btn btn--primary btn--sm" data-sw-sp-retry-finish>${TA.icon('repeat')}Thử nộp lại</button>
                    <a class="btn btn--ghost btn--sm" href="#/sw/review/${encodeURIComponent(sessionId)}">Mở bài làm</a>
                  </div>
                </section>`);
              await waitRetry(stageEl.querySelector('[data-sw-sp-retry-finish]'), err);
              if (!alive) return;
              runState = 'saving';
              setHeading(exam.title, 'Đang nộp bài nói…');
              setPhase('Đang lưu', 'idle');
              stageEl.innerHTML = String(html`
                <section class="card card--roomy stack">
                  <h2 class="card__title">Đang nộp bài…</h2>
                </section>`);
            }
          }
          if (!alive) return;
          runState = 'done';
          if (recorder) { recorder.close(); recorder = null; }
          const reviewPath = `/sw/review/${encodeURIComponent(sessionId)}`;
          if (inQueue && TA.swQueueUi.finish({ examId, sessionId, stageEl, reviewHref: reviewPath })) {
            setHeading(exam.title, 'Đã nộp bài nói');
            setPhase('Đã nộp', 'idle');
            if (micLabel) micLabel.textContent = 'Mic đã tắt';
            TA.ui.toast('Đã nộp bài Speaking.');
            return;
          }
          TA.ui.toast('Đã nộp bài Speaking. Đang chuyển sang màn xem lại và phân tích.');
          TA.router.navigate(reviewPath, { replace: true });
        } catch (err) {
          if (!alive) return;
          runState = 'error';
          // Phiên dừng hẳn: tắt mic (không để đèn ghi âm của trình duyệt sáng mãi ở màn lỗi).
          if (recorder) {
            try { recorder.close(); } catch { /* ignore */ }
            recorder = null;
          }
          renderTargetsBar();
          if (videoWrap) videoWrap.hidden = true;
          setClockBox(true);
          if (redoBtn) redoBtn.hidden = true;
          if (muteToggleBtn) muteToggleBtn.hidden = true;
          setVideoClockVisible(false);
          setNote('');
          setPhase('Lỗi', 'timeup');
          if (micPill) micPill.classList.remove('is-live');
          if (micLabel) micLabel.textContent = 'Mic đã tắt';
          if (subEl) subEl.textContent = 'Phiên Speaking đã dừng';
          // Chưa tạo được phiên: cho thử lại từ màn bắt đầu. Đã có câu tải lên: mở bài làm để xem các bản ghi đó.
          const canRestart = !sessionId && !preview;
          const hasRecordings = Boolean(sessionId) && uploadsStarted > 0;
          stageEl.hidden = false;
          stageEl.innerHTML = String(html`
            <section class="card card--roomy stack" role="alert">
              <h2 class="card__title sw-error-text">${TA.icon('alert')}Không tiếp tục được phiên Speaking</h2>
              <p class="small">${(err && (err.userMessage || err.message)) || String(err)}</p>
              ${TA.sw.engineInstallHint(err && (err.userMessage || err.message)) ? html`<p class="small muted">${TA.sw.engineInstallHint(err && (err.userMessage || err.message))}</p>` : ''}
              <div class="row-wrap">
                ${canRestart ? html`<button type="button" class="btn btn--primary btn--sm" data-sw-sp-restart>${TA.icon('repeat')}Thử lại</button>` : ''}
                ${hasRecordings ? html`<a class="btn btn--sm" href="#/sw/review/${encodeURIComponent(sessionId)}">Mở bài làm</a>` : ''}
                <a class="btn ${canRestart ? 'btn--ghost' : 'btn--primary'} btn--sm" href="#/sw">Về Nói &amp; Viết</a>
              </div>
            </section>`);
        }
      }

      // ---- Events ----
      ctx.on('click', '[data-sw-sp-init-mic]', () => initMic());
      ctx.on('click', '[data-sw-queue-skip]', () => { if (inQueue) TA.swQueueUi.skip(examId, 'Không tải được đề'); });
      ctx.on('click', '[data-sw-sp-begin]', () => startExam());
      ctx.on('click', '[data-sw-sp-restart]', () => {
        if (runState !== 'error' || !exam || !cfg) return;
        runState = 'ready';
        renderTargetsBar();
        renderStartScreen();
      });
      ctx.on('click', '[data-sw-sp-redo-current]', async () => {
        // Nhớ câu lúc bấm nút: hộp hỏi để mở lâu thì phòng đã sang câu sau, không được huỷ nhầm câu đó.
        const target = activeAbort;
        const q = activeQ;
        if (!target || !q) return;
        const ok = await TA.ui.confirm({ title: `Làm lại câu ${q}?`, message: `Phần đang ghi của câu ${q} sẽ bị bỏ.`, confirmLabel: 'Làm lại', danger: true });
        if (!ok || !alive) return;
        if (activeAbort === target) target.abort();
        else TA.ui.toast(`Câu ${q} đã xong nên không làm lại được ở lượt này. Muốn ghi lại, dùng Luyện câu sau khi nộp.`, { type: 'info', timeout: 6000 });
      });

      ctx.on('change', '[data-sw-sp-self]', (e, input) => {
        selfStudy = Boolean(input.checked);
      });

      ctx.on('change', '[data-sw-sp-directions]', (e, input) => {
        withDirections = Boolean(input.checked);
      });

      ctx.on('change', '[data-sw-sp-mute-visual]', (e, input) => {
        muteVisualTasks = Boolean(input.checked);
        syncVideoMute();
      });

      ctx.on('click', '[data-sw-sp-mute-toggle]', () => {
        const state = { phase: currentPhaseKind, task: currentTask, q: currentQ, muteVisualTasks, userMuted };
        const act = muteClickAction(state);
        if (act === 'blocked') {
          // Đọc, chuẩn bị, trả lời: video luôn tắt tiếng để không lọt vào bản ghi, nói rõ thay vì im lặng
          const why = 'Lúc đọc, chuẩn bị và trả lời, video luôn tắt tiếng để không lọt vào bản ghi.';
          setNote(why);
          setTimeout(() => { if (alive && noteEl && noteEl.textContent === why) setNote(''); }, 4000);
          return;
        }
        if (act === 'unmute-visual') muteVisualTasks = false; // câu 1-4 đang tự tắt tiếng: bật tiếng thật, không tắt thủ công
        else userMuted = !userMuted;
        syncVideoMute();
      });
      ctx.on('click', '[data-sw-sp-video-resume]', () => {
        showVideoPaused(false);
        try { Promise.resolve(videoEl && videoEl.play()).catch(() => showVideoPaused(true)); } catch { showVideoPaused(true); }
      });

      ctx.on('click', '[data-sw-sp-q]', (e, btn) => {
        const q = Number(btn.dataset.swSpQ);
        if (!Number.isInteger(q)) return;
        if (selectedQs.has(q)) selectedQs.delete(q);
        else selectedQs.add(q);
        renderStartScreen();
      });

      ctx.on('click', '[data-sw-sp-pick-all]', () => {
        selectedQs = new Set((exam && exam.data && exam.data.items ? exam.data.items : []).map((i) => i.q));
        renderStartScreen();
      });

      ctx.on('click', '[data-sw-sp-pick-clear]', () => {
        selectedQs = new Set();
        renderStartScreen();
      });
      ctx.on('click', '[data-sw-targets-shuffle]', () => {
        if (runState !== 'ready' || !TA.activeVocab) return;
        targetSeed += 1;
        const st = TA.store && TA.store.get ? TA.store.get() : ctx.state;
        targets = TA.activeVocab.pick(st, { limit: 3, seed: targetSeed });
        renderTargetsBar();
      });
      ctx.on('click', '[data-sw-targets-toggle]', () => {
        targetsCollapsed = !targetsCollapsed;
        renderTargetsBar();
      });

      // ---- Load exam & config ----
      // Bộ máy đang khởi động: hỏi trạng thái mỗi 2 giây và tự tải đề khi sẵn sàng (như phòng Writing và trang sửa đề).
      const LOAD_WAIT_MS = 2 * 60 * 1000;
      const LOAD_POLL_MS = 2000;
      let loadSince = null;
      let loadTimer = null;
      cleanups.push(() => clearTimeout(loadTimer));
      const loadFailedHtml = (err, { starting = false } = {}) => String(html`
        <section class="card card--roomy stack" role="${starting ? 'status' : 'alert'}">
          <h2 class="card__title ${starting ? '' : 'sw-error-text'}">${TA.icon(starting ? 'repeat' : 'alert')}${starting ? 'Bộ máy Nói & Viết đang khởi động' : 'Không tải được đề Speaking'}</h2>
          <p class="small">${starting ? 'Trang sẽ tự mở đề khi bộ máy sẵn sàng.' : ((err && (err.userMessage || err.message)) || 'Không tìm thấy đề.')}</p>
          ${!starting && TA.sw.engineInstallHint(err && (err.userMessage || err.message)) ? html`<p class="small muted">${TA.sw.engineInstallHint(err && (err.userMessage || err.message))}</p>` : ''}
          <div class="row-wrap">
            <button type="button" class="btn ${starting ? '' : 'btn--primary'} btn--sm" data-sw-sp-reload>${TA.icon('repeat')}Thử lại</button>
            ${inQueue ? TA.swQueueUi.errorActions() : html`<a class="btn btn--ghost btn--sm" href="#/sw">Về Nói &amp; Viết</a>`}
          </div>
        </section>`);
      function showLoadError(err) {
        runState = 'error';
        renderTargetsBar();
        setPhase('Lỗi', 'timeup');
        if (subEl) subEl.textContent = 'Không tải được đề';
        if (stageEl) stageEl.innerHTML = loadFailedHtml(err);
      }
      // Đề video chưa có (hoặc hỏng) tệp đánh dấu câu: nói bằng câu thường và mở sẵn đường sang trang đánh dấu.
      function marksFileProblem(err) {
        const msg = String((err && (err.userMessage || err.message)) || '');
        if (Number(err && err.status) !== 422 || !/File m\u1ED1c th\u1EDDi gian/.test(msg)) return '';
        return /không tìm thấy file/.test(msg) ? 'missing' : 'broken';
      }
      function showNoMarks(kind) {
        runState = 'error';
        renderTargetsBar();
        setPhase('Chưa đánh dấu', 'idle');
        if (subEl) subEl.textContent = 'Video chưa đánh dấu câu';
        if (stageEl) {
          stageEl.innerHTML = String(html`
            <section class="card card--roomy stack" role="status" data-sw-sp-no-marks>
              <h2 class="card__title">${TA.icon('sliders')}${kind === 'missing' ? 'Video này chưa đánh dấu câu nên chưa luyện được.' : 'Chỗ đánh dấu của video này chưa dùng được.'}</h2>
              <p class="small">${kind === 'missing' ? 'Đánh dấu chỗ bắt đầu của từng câu trước, rồi quay lại luyện.' : 'Mở trang đánh dấu để xem và chỉnh lại.'}</p>
              <div class="row-wrap">
                <a class="btn btn--primary btn--sm" href="#/sw/marker/${encodeURIComponent(examId)}">${TA.icon('sliders')}Đánh dấu câu</a>
                ${inQueue ? TA.swQueueUi.errorActions() : html`<a class="btn btn--ghost btn--sm" href="#/sw">Về Nói &amp; Viết</a>`}
              </div>
            </section>`);
        }
      }
      function waitEngineToLoad(err) {
        if (loadSince == null) loadSince = Date.now();
        if (Date.now() - loadSince >= LOAD_WAIT_MS) {
          showLoadError(new Error('Bộ máy Nói & Viết khởi động quá lâu. Bấm "Thử lại", hoặc đóng Nhịp rồi mở lại.'));
          return;
        }
        runState = 'error';
        renderTargetsBar();
        setPhase('Chờ bộ máy', 'idle');
        if (subEl) subEl.textContent = 'Bộ máy đang khởi động';
        if (stageEl) stageEl.innerHTML = loadFailedHtml(err, { starting: true });
        loadTimer = setTimeout(async () => {
          if (!alive) return;
          let st = null;
          try { st = await TA.sw.status(); } catch { st = null; }
          if (!alive) return;
          if (st && st.state === 'ready') loadExam();
          else if (st && (st.state === 'error' || st.state === 'missing')) showLoadError(new Error(st.message || 'Bộ máy Nói & Viết chưa chạy được. Hãy mở lại Nhịp.'));
          else waitEngineToLoad(err);
        }, LOAD_POLL_MS);
      }
      ctx.on('click', '[data-sw-sp-reload]', () => {
        if (runState !== 'error' || exam) return;
        clearTimeout(loadTimer);
        loadSince = null;
        loadExam();
      });
      function loadExam() {
        runState = 'loading';
        Promise.all([
          TA.sw.api.get('/exam', { query: { id: examId } }),
          TA.sw.api.get('/config'),
        ]).then(([examData, configData]) => {
          if (!alive) return;
          if (!examData || examData.kind === 'writing') {
            throw new Error('Đề này là đề Writing, hãy mở ở phòng luyện Writing.');
          }
          exam = examData;
          cfg = configData || { structure: { info_reading_s: 45, repeated_question: 10 }, recording: { grace_s: 0.5 } };
          const allQs = (exam.data.items || []).map((i) => i.q);
          const picked = TA.sw.parseQuestionsParam(ctx.query && ctx.query.q, allQs);
          // Vào bằng "Luyện câu" (?pick=1, không kèm ?q=): người học muốn tập vài câu, nên bắt đầu từ tập trống, không phải cả đề
          const pickFirst = Boolean(ctx.query && ctx.query.pick === '1');
          selectedQs = new Set(picked || (pickFirst ? [] : allQs));

          if (exam.kind === 'video') {
            if (videoEl) {
              videoEl.src = videoUrl(examId);
              const onResize = () => {
                if (videoClock && !videoClock.hidden) placeOverVideo(videoClock, videoEl, CLOCK_RECT);
                const mask = exam && exam.data && exam.data.timer_mask;
                if (mask && timerMask && !timerMask.hidden) placeOverVideo(timerMask, videoEl, mask);
              };
              videoEl.addEventListener('loadedmetadata', onResize);
              window.addEventListener('resize', onResize);
              let ro = null;
              if (typeof ResizeObserver === 'function' && videoWrap) {
                ro = new ResizeObserver(onResize);
                ro.observe(videoWrap);
              }
              cleanups.push(() => {
                videoEl.removeEventListener('loadedmetadata', onResize);
                window.removeEventListener('resize', onResize);
                if (ro) ro.disconnect();
              });
            }
            // Cân bằng âm lượng video nền (không chặn màn sẵn sàng)
            TA.sw.api.get('/exam/loudness', { query: { id: examId } }).then((res) => {
              if (!alive || !res || res.prompt_dbfs == null || !videoEl) return;
              const level = Number(res.prompt_dbfs);
              if (!Number.isFinite(level)) return;
              videoEl.volume = Math.min(1, 10 ** ((TARGET_DBFS - level) / 20));
              const heard = Math.min(level, TARGET_DBFS);
              beepLevel = Math.max(0.05, Math.min(0.4, Math.SQRT2 * 10 ** ((heard + 3) / 20)));
            }).catch(() => {});
          }

          document.title = `${exam.title} · Phòng luyện Speaking · Nhịp TOEIC`;
          runState = 'ready';
          if (preview) {
            if (micLabel) micLabel.textContent = 'Xem thử (không ghi âm)';
          }
          renderTargetsBar();
          renderStartScreen();
          loadResumeOffer();
        }).catch((err) => {
          if (!alive) return;
          const starting = err && (err.code === 'starting' || err.code === 'network' || err.status === 503 || err.status === 502);
          if (starting && TA.sw && typeof TA.sw.status === 'function') { waitEngineToLoad(err); return; }
          const noMarks = marksFileProblem(err);
          if (noMarks) { showNoMarks(noMarks); return; }
          showLoadError(err);
        });
        }
      loadExam();
    },
  });

  /** Lý do nút Bắt đầu đang mờ ('' = bấm được). */
  function startBlockReason({ preview = false, micReady = false, micChecking = false, micErrorMsg = '', selected = 0 } = {}) {
    if (!selected) return 'Chưa chọn câu nào. Chọn ít nhất một câu ở khung chọn câu.';
    if (preview || micReady) return '';
    if (micChecking) return 'Đang kiểm tra mic, chờ một chút.';
    if (micErrorMsg) return 'Chưa mở được mic. Bạn vẫn xem được đề bằng nút “Xem thử đề, không ghi âm”.';
    return 'Chưa bật mic. Bấm “Cho phép & kiểm tra mic” ở trên.';
  }

  TA.swSpeaking = {
    shouldMuteVideo,
    muteButtonState,
    muteClickAction,
    sanitizePlaySegments,
    singleQuestionReadingPlan,
  };

  TA.swSpeakingPractice = {
    startBlockReason,
    marksBeyondEnd,
    questionsText,
    directionsFor,
    mediaUrl,
    videoUrl,
    uploadSpeakingItem,
  };
})(window.TA);
