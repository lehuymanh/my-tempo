/**
 * Thư viện đề và thêm đề Nói & Viết (#/sw, tab "Thư viện & Thêm đề").
 * Đăng ký section vào TA.sw và xuất các hàm thuần trên TA.swLibrary để kiểm thử độc lập.
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;

  const VIDEO_ACCEPT = '.mp4,.m4v,.webm,.mov,.mkv';
  const VIDEO_EXT = /\.(mp4|m4v|webm|mov|mkv)$/i;
  const WRITING_ACCEPT = '.docx,.pdf,.png,.jpg,.jpeg,.gif,.webp';
  const WRITING_EXT = /\.(docx|pdf|png|jpe?g|gif|webp)$/i;
  const POLL_MS = 3000;
  const SPLIT_POLL_MS = 1000;

  const KIND_FILTERS = [
    { id: '', label: 'Tất cả' },
    { id: 'speaking', label: 'Speaking' },
    { id: 'pack', label: 'Gói đề' },
    { id: 'video', label: 'Video' },
    { id: 'writing', label: 'Writing' },
  ];

  const BOARD_LEVELS = {
    ok: { icon: 'check', label: 'Ổn', cls: 'sw-cell--ok' },
    review: { icon: 'alert', label: 'Nên xem', cls: 'sw-cell--review' },
    pending: { icon: 'clock', label: 'Đang tách', cls: 'sw-cell--pending' },
    missing: { icon: 'x', label: 'Thiếu chỗ bắt đầu câu', cls: 'sw-cell--missing' },
  };

  const foldText = (s) => TA.util.fold(s);

  // Lượt tải YouTube đang chạy, để rời trang rồi quay lại (cùng thẻ) vẫn theo dõi tiếp.
  const YT_JOB_KEY = 'nhip.sw.ytJob';
  const ytJobStore = {
    load() { try { return sessionStorage.getItem(YT_JOB_KEY) || null; } catch { return null; } },
    save(id) { try { sessionStorage.setItem(YT_JOB_KEY, id); } catch { /* chế độ riêng tư */ } },
    clear() { try { sessionStorage.removeItem(YT_JOB_KEY); } catch { /* chế độ riêng tư */ } },
  };

  // Mã khôi phục đề đã xoá, nhớ trên máy này để nút "Khôi phục" còn sau khi rời trang / tải lại / ở tab khác.
  // Bộ máy giữ đề trong thùng rác 7 ngày (exams/manage.TRASH_DAYS) rồi mới dọn.
  const TRASH_KEY = 'nhip.sw.examTrash';
  const TRASH_KEEP_MS = 7 * 24 * 3600 * 1000;
  const trashStore = {
    load() {
      try {
        const list = JSON.parse(localStorage.getItem(TRASH_KEY) || '[]');
        return (Array.isArray(list) ? list : [])
          .filter((x) => x && typeof x.token === 'string' && x.token && Date.now() - (Number(x.at) || 0) < TRASH_KEEP_MS)
          .map((x) => ({ id: String(x.id || ''), title: String(x.title || x.id || ''), token: x.token, at: Number(x.at) || 0 }));
      } catch { return []; }
    },
    save(list) {
      try {
        if (list.length) localStorage.setItem(TRASH_KEY, JSON.stringify(list));
        else localStorage.removeItem(TRASH_KEY);
      } catch { /* chế độ riêng tư / đầy bộ nhớ */ }
    },
  };
  // "Đóng" trên banner thùng rác chỉ ẩn thông báo trong phiên trang này, KHÔNG xoá token khôi phục (P0-2):
  // token vẫn nằm trong localStorage tới 7 ngày; tải lại trang banner hiện lại.
  const trashHidden = new Set();

  function fmtMb(bytes) {
    return (Number(bytes || 0) / 1048576).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
  }

  // ---- Giữ qua các lần vẽ lại, đổi tab con của #/sw, rời trang rồi quay lại (cùng thẻ trình duyệt) ----
  // Chữ đang gõ dở và tệp Writing đã chọn (mẫu W của dictation-new.js). Lưu khi gỡ panel, nạp lại khi gắn.
  const draft = { ytUrl: '', ytQuality: '720', writingTitle: '', writingFiles: [] };
  // Việc chạy ngầm, không phụ thuộc panel đang hiện (mẫu jobs của upload.js):
  //   upload: lượt tải video lên { name, loaded, total, sent, abort }, null khi không tải;
  //   ytSending: đã gửi link YouTube, chờ máy chủ trả job_id; writingSending: đang gửi tệp đề Writing.
  const tasks = { upload: null, ytSending: false, writingSending: false, splitJobs: new Map() };
  // Luyện nối tiếp: chế độ chọn nhiều đề và các đề đã đánh dấu (theo thứ tự chọn); giữ khi đổi tab con rồi quay lại
  const pick = { on: false, sel: [] };
  let live = null; // giao diện của lần gắn panel đang hiện (mountLibrary); null khi đã rời tab con / trang

  const navTo = (p) => () => TA.router.navigate(p);
  const errText = (err, fallback) => (err && (err.userMessage || err.message)) || fallback;

  // Đóng hay tải lại thẻ khi đang tải lên: trình duyệt hỏi lại trước (rời trang trong ứng dụng thì việc tải vẫn chạy).
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('beforeunload', (e) => {
      if (tasks.upload || tasks.writingSending) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  async function runSplitJob(examId) {
    const curJob = tasks.splitJobs.get(examId);
    if (curJob && curJob.running) return;
    const setSplit = async (patch, doneOpts) => {
      tasks.splitJobs.set(examId, { ...(tasks.splitJobs.get(examId) || {}), ...patch });
      if (live && typeof live.splitUpdated === 'function') await live.splitUpdated(examId, doneOpts);
    };
    setSplit({ running: true, done: 0, total: 1, tone: '', message: 'Đang chuẩn bị tách đề…' });
    try {
      const timingRes = await TA.sw.api.get('/exam/timing', { query: { id: examId } });
      const timingData = timingRes && timingRes.data ? timingRes.data : null;
      if (!timingData || !Array.isArray(timingData.items)) {
        throw new Error('Đề chưa có chỗ bắt đầu câu hợp lệ để tách.');
      }
      const wanted = timingData.items.filter((i) => i && Array.isArray(i.play) && i.play.length);
      let job = await TA.sw.api.post('/exam/split', { items: wanted }, { query: { id: examId } });
      while (job && job.state === 'running') {
        setSplit({
          running: true,
          done: Number(job.done) || 0,
          total: Math.max(1, Number(job.total) || 1),
          tone: '',
          message: `${job.step || 'Đang tách đề'} (${job.done || 0}/${job.total || 0})`,
        });
        await new Promise((r) => setTimeout(r, SPLIT_POLL_MS));
        job = await TA.sw.api.get(`/exam/split/${encodeURIComponent(job.job_id)}`);
      }
      if (!job || job.state === 'failed') {
        throw new Error((job && job.error) || 'Tách đề thất bại.');
      }
      const { data: merged, filled } = mergeSplitResult(timingData, job.items || []);
      if (filled > 0) {
        await TA.sw.api.put('/exam/timing', merged, { query: { id: examId } });
      }
      const msg = job.total === 0
        ? 'Không còn mục nào cần tách: các câu đã đủ ảnh và chữ.'
        : `Đã tách đề, điền thêm ${filled} mục.`;
      await setSplit({ running: false, done: job.total || 1, total: job.total || 1, tone: '', message: msg }, { reload: true });
      TA.ui.toast(msg);
    } catch (err) {
      const msg = (err && (err.userMessage || err.message)) || 'Tách đề không thành công.';
      setSplit({ running: false, tone: 'error', message: msg });
      TA.ui.toast(msg, { type: 'error' });
    }
  }

  /** Lượt tải video kết thúc: panel đang hiện thì báo trong thẻ, không thì báo bằng toast (kèm lối tới đề). */
  function endUpload(task, err, data) {
    if (tasks.upload !== task) return;
    tasks.upload = null;
    if (live) { live.uploadEnded(err, data, task.name); return; }
    if (err) {
      if (!err.aborted) TA.ui.toast(`Tải video "${task.name}" không thành công: ${errText(err, 'lỗi không rõ')}`, { type: 'error', timeout: 8000 });
      return;
    }
    const title = data.title || data.exam_id || task.name;
    const saved = Boolean(data.auto_marks && data.auto_marks.status === 'saved');
    const enc = data.exam_id ? encodeURIComponent(data.exam_id) : '';
    TA.ui.toast(saved ? `Đã thêm đề "${title}".` : `Đã thêm đề "${title}". Video cần đánh dấu chỗ bắt đầu từng câu trước khi thi.`, {
      timeout: 8000,
      action: !enc ? undefined : saved
        ? { label: 'Làm bài', run: navTo(`/sw/speaking/${enc}`) }
        : { label: 'Đánh dấu chỗ bắt đầu', run: navTo(`/sw/marker/${enc}?suggest=1`) },
    });
  }

  function filterExams(exams, { kind = '', query = '' } = {}) {
    if (!Array.isArray(exams)) return [];
    const k = String(kind || '').trim();
    const q = foldText(String(query || '').trim());
    return exams.filter((e) => {
      if (!e || typeof e !== 'object') return false;
      if (k === 'speaking') {
        if (e.kind !== 'pack' && e.kind !== 'video') return false;
      } else if (k && e.kind !== k) {
        return false;
      }
      if (q) {
        const hay = `${foldText(e.title || '')} ${foldText(e.id || '')}`;
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function examMeta(exam) {
    const e = exam && typeof exam === 'object' ? exam : {};
    const kind = e.kind || '';
    const ready = Boolean(e.ready);
    const isSplitting = Boolean(e.split && e.split.state === 'running');
    const needsMarks = kind === 'video' && !ready;

    let kindLabel = kind;
    if (kind === 'pack') kindLabel = 'Speaking · Gói đề';
    else if (kind === 'video') kindLabel = 'Speaking · Video';
    else if (kind === 'writing') kindLabel = 'Writing';

    let questionSummary = '';
    if (kind === 'writing') {
      questionSummary = ready ? 'Đủ 8 câu' : 'Chưa đủ 8 câu';
    } else if (kind === 'pack' || kind === 'video') {
      questionSummary = ready ? 'Đủ 11 câu' : 'Chưa đủ 11 câu';
    }

    let sourceLabel = 'Tự thêm';
    if (e.builtin) sourceLabel = 'Có sẵn';
    else if (e.video) sourceLabel = String(e.video);
    else if (kind === 'pack') sourceLabel = 'Gói đề trên máy';
    else if (kind === 'writing') sourceLabel = 'Đề Writing tự nhập';

    let statusChip = 'chip--accent';
    let statusLabel = 'Sẵn sàng';
    if (isSplitting) {
      statusChip = 'chip--info';
      const done = Number(e.split.done) || 0;
      const total = Number(e.split.total) || 0;
      statusLabel = total > 0 ? `Đang tách đề ${done}/${total}` : 'Đang tách đề…';
    } else if (!ready) {
      statusChip = 'chip--warn';
      if (kind === 'video') statusLabel = 'Thiếu chỗ bắt đầu câu';
      else if (kind === 'writing') statusLabel = 'Chưa đủ 8 câu';
      else statusLabel = 'Đề lỗi';
    } else if (e.counts && Number(e.counts.review) > 0) {
      statusChip = 'chip--warn';
      statusLabel = `Cần xem ${Number(e.counts.review)} câu`;
    }

    return {
      kindLabel,
      questionSummary,
      sourceLabel,
      statusChip,
      statusLabel,
      needsMarks,
      isSplitting,
    };
  }

  function markVideoPrompt(examId) {
    const id = String(examId || '');
    return [
      `Dùng MCP server toeic-speaking để đánh dấu mốc cho đề video có exam_id = "${id}".`,
      'Làm theo prompt mark_video_exam của server để xác định mốc cho đủ 11 câu (Q1–11) và lưu tệp mốc.',
      'Sau khi lưu, báo lại trạng thái sẵn sàng và danh sách câu cần xem lại (nếu có).',
      'Nếu không thấy tool của toeic-speaking, dừng lại và nhắc tôi mở Cài đặt của Nhịp để kết nối.',
    ].join('\n');
  }

  function mergeSplitResult(timingData, jobItems) {
    const data = timingData && typeof timingData === 'object'
      ? JSON.parse(JSON.stringify(timingData))
      : { items: [] };
    if (!Array.isArray(data.items)) data.items = [];
    let filled = 0;

    for (const r of Array.isArray(jobItems) ? jobItems : []) {
      if (!r || typeof r !== 'object') continue;
      const item = data.items.find((x) => x && x.q === r.q);
      if (!item) continue;

      if (typeof r.image === 'string' && r.image.trim() && !(typeof item.image === 'string' && item.image.trim())) {
        item.image = r.image;
        filled++;
      }

      if (r.text && typeof r.text === 'object') {
        if (!item.text || typeof item.text !== 'object') item.text = {};
        for (const [k, v] of Object.entries(r.text)) {
          if (typeof v === 'string' && v.trim() && !(typeof item.text[k] === 'string' && item.text[k].trim())) {
            item.text[k] = v;
            filled++;
          }
        }
      }
    }

    return { data, filled };
  }

  function validateVideoFile(file, maxUploadMb) {
    if (!file || typeof file !== 'object') {
      return { ok: false, error: 'Chưa chọn tệp video.' };
    }
    const name = String(file.name || '');
    if (!VIDEO_EXT.test(name)) {
      return { ok: false, error: 'Chỉ hỗ trợ tệp video .mp4, .m4v, .webm, .mov, .mkv.' };
    }
    const size = Number(file.size) || 0;
    if (size <= 0) {
      return { ok: false, error: 'Tệp video rỗng. Hãy chọn một tệp video khác.' };
    }
    const limit = Number(maxUploadMb);
    if (Number.isFinite(limit) && limit > 0 && size > limit * 1048576) {
      return {
        ok: false,
        error: `Tệp "${name}" nặng ${fmtMb(size)} MB, vượt giới hạn ${limit} MB. Hãy chọn tệp nhỏ hơn.`,
      };
    }
    return { ok: true, error: '' };
  }

  function filterWritingFiles(files) {
    const accepted = [];
    const rejected = [];
    for (const f of Array.from(files || [])) {
      if (!f || typeof f !== 'object') continue;
      const name = String(f.name || '');
      const type = String(f.type || '');
      if (WRITING_EXT.test(name) || type.startsWith('image/')) accepted.push(f);
      else rejected.push(f);
    }
    return { accepted, rejected };
  }

  function uploadVideo(file, { onProgress, onSent } = {}) {
    const xhr = new XMLHttpRequest();
    const url = TA.sw.api.url('/videos/upload', { filename: file.name });
    const promise = new Promise((resolve, reject) => {
      xhr.open('POST', url);
      xhr.setRequestHeader('X-Nhip', '1');
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      if (xhr.upload) {
        xhr.upload.onprogress = (e) => {
          if (onProgress && e.lengthComputable) onProgress(e.loaded, e.total);
        };
        xhr.upload.onload = () => {
          if (onSent) onSent();
        };
      }
      xhr.onload = () => {
        let payload = null;
        try {
          payload = xhr.responseText ? JSON.parse(xhr.responseText) : null;
        } catch {
          payload = null;
        }
        if (xhr.status >= 200 && xhr.status < 300 && payload) {
          resolve(payload);
          return;
        }
        const t = TA.sw.translateError(xhr.status, payload);
        const err = new Error(t.message);
        err.status = t.status;
        err.userMessage = t.message;
        err.errors = t.errors;
        err.engine = t.engine;
        reject(err);
      };
      xhr.onerror = () => {
        const err = new Error('Không gửi được tệp lên máy chủ Nhịp (Nhịp đã tắt?). Bấm biểu tượng Nhịp TOEIC để mở lại rồi gửi lại.');
        err.status = 0;
        err.code = 'network';
        reject(err);
      };
      xhr.onabort = () => {
        const err = new Error('Đã huỷ tải lên.');
        err.aborted = true;
        reject(err);
      };
      xhr.send(file);
    });
    return { promise, abort: () => xhr.abort() };
  }

  async function copyClipboard(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
      TA.ui.toast(okMsg || 'Đã sao chép lời nhắn');
    } catch {
      TA.ui.toast('Không sao chép tự động được: hãy bôi đen nội dung và nhấn Ctrl C', { type: 'error' });
    }
  }

  function renderBoardView(board, examId) {
    const cells = Array.isArray(board && board.cells) ? board.cells : [];
    const explain = cells.filter((c) => (c.reasons && c.reasons.length) || (c.notes && c.notes.length));
    const encId = examId ? encodeURIComponent(examId) : '';
    return html`
      <div class="sw-board">
        <div class="sw-board__cells" role="list">
          ${cells.map((c) => {
            const lv = BOARD_LEVELS[c.level] || BOARD_LEVELS.review;
            const why = [...(c.reasons || []), ...(c.notes || [])].join('; ');
            return encId ? html`
              <a class="sw-cell ${lv.cls}" href="#/sw/marker/${encId}?q=${c.q}" role="listitem" title="${why || lv.label}">
                <span class="sw-cell__q">Q${c.q}</span>
                ${TA.icon(lv.icon, { size: 14 })}
                <span class="sw-cell__label">${lv.label}</span>
              </a>` : html`
              <div class="sw-cell ${lv.cls}" role="listitem" title="${why || lv.label}">
                <span class="sw-cell__q">Q${c.q}</span>
                ${TA.icon(lv.icon, { size: 14 })}
                <span class="sw-cell__label">${lv.label}</span>
              </div>`;
          })}
        </div>
        ${explain.length ? html`
          <ul class="sw-board__notes small">
            ${explain.map((c) => {
              const items = [
                ...(c.reasons || []),
                ...(c.notes || []).map((n) => String(n).replace(/^Câu \d+:\s*/, '')),
              ];
              return html`<li><strong>Câu ${c.q}:</strong> ${items.join('; ')}</li>`;
            })}
          </ul>` : ''}
      </div>`;
  }

  function renderImportCards() {
    return html`
      <div class="grid-12 sw-import" data-sw-import>
        <section class="span-6 card sw-import-card" data-sw-video-import>
          <div class="card__head">
            <h2 class="card__title">${TA.icon('upload')}Thêm đề video Speaking</h2>
            <span class="chip chip--outline">.mp4 · .webm · .mov · .mkv</span>
          </div>
          <p class="small muted sw-import-card__desc">Tải tệp video đề từ máy lên, hoặc dán link YouTube. Bộ máy tự tìm tiếng bíp để đánh dấu chỗ bắt đầu của 11 câu và tách ảnh, chữ của đề.</p>
          <div class="sw-dropzone" data-sw-video-dropzone>
            <div class="sw-dropzone__icon">${TA.icon('upload', { size: 24 })}</div>
            <p class="sw-dropzone__title">Kéo thả tệp video vào đây</p>
            <label class="btn btn--primary btn--sm sw-dropzone__pick">
              ${TA.icon('upload')}Chọn tệp video
              <input type="file" class="sr-only" accept="${VIDEO_ACCEPT}" data-sw-video-file>
            </label>
            <p class="xs muted">Hỗ trợ .mp4, .m4v, .webm, .mov, .mkv.</p>
          </div>
          <div class="sw-progress-row">
            <progress class="sw-progress" max="1" value="0" aria-label="Tiến độ tải video" data-sw-video-progress hidden></progress>
            <button type="button" class="btn btn--danger btn--sm" data-sw-video-cancel hidden>${TA.icon('x')}Huỷ</button>
          </div>
          <form class="sw-yt-form" data-sw-yt-form novalidate>
            <label class="small sw-yt-form__label" for="sw-yt-url">${TA.icon('link')}Hoặc dán link YouTube của một đề</label>
            <div class="sw-yt-form__row">
              <input id="sw-yt-url" type="url" class="input input--sm" inputmode="url" autocomplete="off" spellcheck="false" maxlength="2000" placeholder="https://www.youtube.com/watch?v=…" data-sw-yt-url>
              <label class="sr-only" for="sw-yt-quality">Chất lượng video</label>
              <select id="sw-yt-quality" class="input input--sm" data-sw-yt-quality>
                <option value="720">720p (nhanh hơn)</option>
                <option value="1080">1080p (rõ chữ nhỏ, lâu hơn)</option>
              </select>
              <button type="submit" class="btn btn--sm" data-sw-yt-submit>${TA.icon('download')}Tải đề</button>
              <button type="button" class="btn btn--danger btn--sm" data-sw-yt-cancel hidden>${TA.icon('x')}Huỷ</button>
            </div>
            <p class="xs muted">Chỉ tải video bạn có quyền dùng để tự học. Mỗi link là một video (không nhận playlist hay kênh); video lưu trên máy này, không gửi đi đâu.</p>
            <p class="xs sw-yt-form__caps" data-sw-yt-caps hidden></p>
            <button type="button" class="btn btn--sm" data-sw-yt-setup hidden>${TA.icon('download')}Cài trình tải YouTube</button>
          </form>
          <p class="small sw-inline-status" role="status" aria-live="polite" data-sw-video-status></p>
          <ul class="sw-warnings small" data-sw-video-warnings hidden></ul>
          <div class="sw-video-result" data-sw-video-result hidden></div>
        </section>

        <section class="span-6 card sw-import-card" data-sw-writing-import>
          <div class="card__head">
            <h2 class="card__title">${TA.icon('pen')}Thêm đề Writing</h2>
            <span class="chip chip--outline">.docx · .pdf · ảnh</span>
          </div>
          <p class="small muted sw-import-card__desc">Chọn, kéo thả hoặc dán ảnh bằng <kbd>Ctrl</kbd> <kbd>V</kbd>. Bộ máy đọc chữ và ảnh, tạo bản nháp 8 câu để bạn hoặc trợ lý AI hoàn thiện.</p>
          <div class="sw-dropzone" data-sw-writing-dropzone>
            <div class="sw-dropzone__icon">${TA.icon('file', { size: 24 })}</div>
            <p class="sw-dropzone__title">Kéo thả tệp đề hoặc dán ảnh (Ctrl+V)</p>
            <label class="btn btn--sm sw-dropzone__pick">
              ${TA.icon('upload')}Chọn tệp
              <input type="file" class="sr-only" accept="${WRITING_ACCEPT}" multiple data-sw-writing-file>
            </label>
            <p class="xs muted">Nhận .docx, .pdf, .png, .jpg, .gif, .webp (nhiều tệp cùng lúc).</p>
          </div>
          <ul class="sw-file-list" data-sw-writing-files hidden></ul>
          <div class="sw-writing-form">
            <label class="sr-only" for="sw-writing-title">Tên đề Writing (không bắt buộc)</label>
            <input id="sw-writing-title" type="text" class="input input--sm" maxlength="120" autocomplete="off" placeholder="Tên đề (không bắt buộc)" data-sw-writing-title>
            <button type="button" class="btn btn--primary btn--sm" data-sw-writing-submit aria-describedby="sw-writing-hint" disabled>${TA.icon('plus')}Tạo đề Writing</button>
          </div>
          <p class="xs muted" id="sw-writing-hint" data-sw-writing-hint>Chọn ít nhất một tệp .docx, .pdf hoặc ảnh để tạo đề.</p>
          <p class="small sw-inline-status" role="status" aria-live="polite" data-sw-writing-status></p>
        </section>
      </div>`;
  }

  function renderLibraryShell() {
    return html`
      <div class="stack sw-library-wrap">
        <div data-sw-queue-resume hidden></div>
        <!-- GY-NV-1: danh sách đề là việc chính nên nằm trước; khối Thêm đề gập lại thành một nút, tự mở khi
             máy chưa có đề, khi đang có việc chạy, hoặc khi vừa chọn tệp (mountLibrary: openAdd) -->
        <details class="sw-add" data-sw-add>
          <summary class="btn btn--primary sw-add__summary" title="Thêm đề video Speaking hoặc đề Writing (kéo thả tệp vào trang cũng được)">${TA.icon('plus')}Thêm đề</summary>
          <div class="sw-add__body">${renderImportCards()}</div>
        </details>
        <section class="stack sw-library" data-sw-library>
          <div class="sw-toolbar">
            <div class="sw-filter-group" role="group" aria-label="Lọc theo loại đề">
              ${KIND_FILTERS.map((f) => html`
                <button
                  type="button"
                  class="toggle"
                  data-sw-kind="${f.id}"
                  aria-pressed="${f.id === '' ? 'true' : 'false'}"
                >${f.label}</button>`)}
            </div>
            <div class="sw-toolbar__right">
              <div class="input-group sw-search">
                ${TA.icon('search')}
                <label class="sr-only" for="sw-exam-search">Tìm đề theo tên hoặc mã</label>
                <input id="sw-exam-search" type="search" class="input input--sm" placeholder="Tìm theo tên hoặc mã đề…" autocomplete="off" data-sw-search>
              </div>
              <span class="xs muted nowrap" data-sw-count>Đang tải…</span>
              <button type="button" class="btn btn--sm" data-sw-pick-toggle aria-pressed="false" title="Chọn 2 đến 10 đề để làm lần lượt">${TA.icon('layers')}Luyện nối tiếp</button>
              <button type="button" class="btn btn--ghost btn--sm" data-sw-refresh>${TA.icon('repeat')}Làm mới</button>
            </div>
          </div>
          <p class="small muted sw-pick-hint" data-sw-pick-hint hidden></p>

          <p class="small muted sw-lib-hint" id="sw-lib-hint" data-sw-lib-hint hidden>Làm bài: cả đề như thi thật. Luyện câu: chọn vài câu để tập.</p>
          <div class="card card--pad-sm sw-trash-banner" role="status" aria-live="polite" data-sw-trash-banner hidden></div>
          <div data-sw-list-slot>
            <p class="small muted">Đang tải danh sách đề…</p>
          </div>
          <div class="sw-pick-slot" data-sw-pick-slot></div>
        </section>
      </div>`;
  }

  function renderSplitStatusInner(splitState) {
    if (!splitState || !splitState.message) return '';
    return html`
      ${splitState.running ? html`<progress class="sw-progress" max="${Math.max(1, splitState.total || 1)}" value="${splitState.done || 0}"></progress>` : ''}
      <p class="xs ${splitState.tone === 'error' ? 'sw-error-text' : 'muted'}">${splitState.message}</p>`;
  }

  // Luyện nối tiếp: ô đánh dấu trên thẻ. Chỉ đề sẵn sàng mới chọn được; thẻ khác nói lý do. Đủ 10 đề thì các thẻ còn lại dừng nhận.
  function renderPickBox(exam, state) {
    const Q = TA.swQueue;
    const ok = Q.eligibility(exam);
    const idx = state.sel.indexOf(exam.id);
    const checked = idx >= 0;
    const full = !checked && state.sel.length >= Q.MAX;
    const name = exam.title || exam.id;
    if (!ok.ok) {
      return html`
        <div class="sw-pick-box sw-pick-box--no" data-sw-pick-box>
          <span class="xs sw-warn-text" data-sw-pick-why>Chưa chọn được: ${ok.reason.charAt(0).toLowerCase()}${ok.reason.slice(1)}</span>
        </div>`;
    }
    return html`
      <div class="sw-pick-box" data-sw-pick-box>
        <label class="check">
          <input type="checkbox" data-sw-pick="${exam.id}" aria-label="Chọn để luyện nối tiếp: ${name}"${TA.h.attr('checked', checked)}${TA.h.attr('disabled', full)}>
          <span>Chọn để luyện nối tiếp</span>
        </label>
        ${checked ? html`<span class="chip chip--accent" data-sw-pick-order>Làm thứ ${idx + 1}</span>` : ''}
        ${full ? html`<span class="xs muted">Đã đủ ${Q.MAX} đề</span>` : ''}
      </div>`;
  }

  function renderPickBar(count) {
    const Q = TA.swQueue;
    let hint = `Chọn từ ${Q.MIN} đến ${Q.MAX} đề, theo thứ tự muốn làm.`;
    if (count === 1) hint = 'Chọn thêm ít nhất 1 đề nữa.';
    else if (count >= Q.MAX) hint = `Đã đủ ${Q.MAX} đề.`;
    else if (count >= Q.MIN) hint = 'Có thể bắt đầu, hoặc chọn thêm.';
    return html`
      <div class="sw-pick-bar" role="region" aria-label="Đề đã chọn để luyện nối tiếp" data-sw-pick-bar>
        <p class="sw-pick-bar__text">
          <strong role="status" aria-live="polite" data-sw-pick-count>Đã chọn ${count} đề</strong>
          <span class="xs muted">${hint}</span>
        </p>
        <div class="row-wrap">
          <button type="button" class="btn btn--ghost btn--sm" data-sw-pick-cancel>Huỷ</button>
          <button type="button" class="btn btn--primary btn--sm" data-sw-pick-start${TA.h.attr('disabled', count < Q.MIN)}>${TA.icon('play')}Bắt đầu</button>
        </div>
      </div>`;
  }

  function renderExamCard(exam, state) {
    const meta = examMeta(exam);
    const encId = encodeURIComponent(exam.id);
    const isRenaming = state.renamingId === exam.id;
    const splitState = state.splitJobs.get(exam.id);
    const hasSplitMsg = Boolean(splitState && splitState.message);
    const isBusySplit = meta.isSplitting || Boolean(splitState && splitState.running);
    // GY-NV-4: nút ít dùng và nút nguy hiểm gộp vào menu "Khác"; đề mẫu không có gì để bỏ vào thì không hiện nút
    const hasMore = (exam.kind === 'video' && exam.ready) || exam.renamable || !exam.builtin;
    const moreId = `sw-more-${String(exam.id).replace(/[^A-Za-z0-9_-]/g, '_')}`;

    const pickUi = state.pick ? renderPickBox(exam, state) : '';
    const picked = Boolean(state.pick && state.sel.includes(exam.id));

    return html`
      <li class="card sw-exam-card${picked ? ' sw-exam-card--picked' : ''}" data-exam-id="${exam.id}" data-exam-kind="${exam.kind}">
        ${pickUi}
        <div class="sw-exam-card__top">
          <div class="sw-exam-card__info">
            ${isRenaming ? html`
              <form class="sw-rename-form" data-sw-rename-form="${exam.id}">
                <label class="sr-only" for="sw-rename-input">Tên đề mới</label>
                <input id="sw-rename-input" type="text" class="input input--sm" maxlength="120" required value="${exam.title || ''}" data-sw-rename-input>
                <div class="row-wrap">
                  <button type="submit" class="btn btn--primary btn--sm" data-sw-rename-save>Lưu tên</button>
                  <button type="button" class="btn btn--ghost btn--sm" data-sw-rename-cancel>Huỷ</button>
                </div>
                <p class="xs sw-error-text" role="alert" data-sw-rename-error></p>
              </form>` : html`
              <h3 class="sw-exam-card__title">${exam.title || exam.id}</h3>`}
            <div class="row-wrap sw-exam-card__meta">
              <span class="chip ${meta.statusChip}">${meta.statusLabel}</span>
              <span class="chip chip--outline">${meta.kindLabel}</span>
              ${meta.questionSummary && meta.questionSummary !== meta.statusLabel ? html`<span class="chip">${meta.questionSummary}</span>` : ''}
              <span class="xs muted sw-exam-card__source">${meta.sourceLabel}</span>
            </div>
            ${!exam.ready && Array.isArray(exam.problems) && exam.problems.length ? html`
              <p class="xs sw-warn-text sw-exam-card__problems">${exam.problems.slice(0, 3).join('; ')}</p>` : ''}
            <div class="sw-split-status" data-sw-split-status="${exam.id}"${hasSplitMsg ? '' : ' hidden'}>
              ${renderSplitStatusInner(splitState)}
            </div>
          </div>

          <div class="row-wrap sw-exam-card__actions">
            ${exam.ready && (exam.kind === 'pack' || exam.kind === 'video') ? html`
              <a class="btn btn--primary btn--sm" href="#/sw/speaking/${encId}" data-sw-start-exam aria-describedby="sw-lib-hint" title="Làm cả đề như thi thật">${TA.icon('play')}Làm bài</a>
              <a class="btn btn--sm" href="#/sw/speaking/${encId}?pick=1" data-sw-practice-exam aria-describedby="sw-lib-hint" title="Chọn vài câu để tập">${TA.icon('target')}Luyện câu</a>` : ''}
            ${exam.ready && exam.kind === 'video' ? html`
              <a class="btn btn--ghost btn--sm" href="#/sw/speaking/${encId}?preview=1" data-sw-preview-video>${TA.icon('eye')}Xem thử</a>` : ''}
            ${exam.kind === 'video' ? html`
              <a class="btn btn--sm ${exam.ready ? '' : 'btn--primary'}" href="#/sw/marker/${encId}" data-sw-marker-link>${TA.icon('sliders')}Đánh dấu chỗ bắt đầu câu</a>` : ''}
            ${exam.ready && exam.kind === 'writing' ? html`
              <a class="btn btn--primary btn--sm" href="#/sw/writing/${encId}/practice" data-sw-start-exam aria-describedby="sw-lib-hint" title="Làm cả đề như thi thật">${TA.icon('play')}Làm bài</a>
              <a class="btn btn--sm" href="#/sw/writing/${encId}/practice?pick=1" data-sw-practice-exam aria-describedby="sw-lib-hint" title="Chọn vài câu để tập">${TA.icon('target')}Luyện câu</a>` : ''}
            ${exam.kind === 'writing' ? html`
              <a class="btn btn--sm ${exam.ready ? '' : 'btn--primary'}" href="#/sw/writing/${encId}/edit" data-sw-edit-writing>${TA.icon('pen')}Xem &amp; sửa đề</a>` : ''}
            ${hasMore ? html`
              <div class="menu-wrap">
                <button type="button" class="btn btn--ghost btn--sm" data-menu-toggle aria-controls="${moreId}" aria-expanded="false" aria-label="Thao tác khác với ${exam.title || exam.id}" title="Thao tác khác">${TA.icon('more')}Khác</button>
                <div class="menu" id="${moreId}" hidden>
                  ${exam.kind === 'video' && exam.ready ? html`
                    <button type="button" class="menu__item" data-sw-split="${exam.id}" ${isBusySplit ? 'disabled' : ''}>${TA.icon('layers')}Tách đề</button>
                    <button type="button" class="menu__item" data-sw-export="${exam.id}">${TA.icon('download')}Xuất gói đề</button>` : ''}
                  ${exam.renamable ? html`
                    <button type="button" class="menu__item" data-sw-rename="${exam.id}">${TA.icon('pen')}Đổi tên</button>` : ''}
                  ${!exam.builtin ? html`
                    <div class="menu__sep" role="separator"></div>
                    <button type="button" class="menu__item sw-menu-danger" data-sw-delete="${exam.id}">${TA.icon('trash')}Xoá đề</button>` : ''}
                </div>
              </div>` : ''}
          </div>
        </div>

        ${exam.kind === 'video' && exam.ready ? html`
          <details class="sw-board-details" data-sw-board-details="${exam.id}" ${state.openBoards.has(exam.id) ? 'open' : ''}>
            <summary>Xem 11 câu</summary>
            <div class="sw-board-slot" data-sw-board-slot="${exam.id}">
              ${state.boards.has(exam.id) ? renderBoardView(state.boards.get(exam.id), exam.id) : html`<p class="xs muted">Mở để xem trạng thái từng câu…</p>`}
            </div>
          </details>` : ''}

        ${exam.kind === 'video' && !exam.ready ? html`
          <details class="sw-mark-help" data-sw-mark-help="${exam.id}">
            <summary>${TA.icon('spark')}Nhờ trợ lý AI đánh dấu chỗ bắt đầu câu (chưa đủ)</summary>
            <p class="xs muted">Sao chép lời nhắn bên dưới và dán vào Claude Desktop hoặc Claude Code (đã kết nối MCP <code>toeic-speaking</code>) để đánh dấu chỗ bắt đầu của 11 câu cho video này:</p>
            <pre class="prompt-box sw-cmd-box">${markVideoPrompt(exam.id)}</pre>
            <div class="row-wrap sw-mark-help__actions">
              <button type="button" class="btn btn--sm" data-sw-copy-mark-prompt="${exam.id}">${TA.icon('copy')}Chép lời nhắn</button>
            </div>
          </details>` : ''}
      </li>`;
  }

  function mountLibrary(root, ctx) {
    let alive = true;
    let pollTimer = null;
    let maxUploadMb = null;
    let ytBusy = false;
    const isBusy = () => ytBusy || Boolean(tasks.upload);
    const writingFiles = draft.writingFiles;
    const view = {}; // các hàm cho việc chạy ngầm gọi khi panel này đang hiện (gán dần bên dưới)
    live = view;

    const state = {
      exams: [],
      loaded: false,
      error: '',
      kind: '',
      query: '',
      renamingId: '',
      trash: trashStore.load(), // [{ id, title, token, at }], nhớ cục bộ tới khi bộ máy dọn thùng rác
      openBoards: new Set(),
      boards: new Map(),
      splitJobs: tasks.splitJobs,
      pick: pick.on,
      sel: pick.sel,
    };

    const $ = (sel) => root.querySelector(sel);
    // GY-NV-1: khối Thêm đề gập sẵn; mọi chỗ cần cho người học thấy (trạng thái, tệp đã chọn, tiến độ tải, máy trống đề) mở nó ra
    const addBox = $('[data-sw-add]');
    const openAdd = () => { if (addBox && !addBox.open) addBox.open = true; };

    // Gỡ panel (đổi tab con, vẽ lại, rời trang): nhớ chữ đang gõ; việc tải lên vẫn chạy tiếp ở cấp module.
    ctx.cleanup(() => {
      alive = false;
      if (live === view) live = null;
      if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
      const yt = $('[data-sw-yt-url]');
      const q = $('[data-sw-yt-quality]');
      const wt = $('[data-sw-writing-title]');
      if (yt) draft.ytUrl = String(yt.value || '');
      if (q && q.value) draft.ytQuality = String(q.value);
      if (wt) draft.writingTitle = String(wt.value || '');
    });
    if (typeof ctx.guard === 'function') {
      ctx.guard(() => {
        if (tasks.upload) {
          return 'Video đề Speaking đang tải lên. Rời trang thì việc tải vẫn chạy tiếp, nhưng đóng hoặc tải lại thẻ này sẽ phải tải lại từ đầu. Vẫn rời trang?';
        }
        if (tasks.writingSending) {
          return 'Đề Writing đang được gửi và dựng bản nháp 8 câu. Rời trang lúc này có thể làm bạn bỏ lỡ kết quả nhập. Vẫn rời trang?';
        }
        return null;
      });
    }

    // ---- Trash banner ----
    // Gộp bản nhớ chung (tab khác vừa xoá) với bản trong trang (khi localStorage bị chặn), mới nhất trước.
    function knownTrash() {
      const seen = new Set();
      return [...state.trash, ...trashStore.load()]
        .filter((x) => !seen.has(x.token) && seen.add(x.token))
        .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
    }
    function setTrash(list) {
      state.trash = list;
      trashStore.save(list);
      renderTrash();
    }
    // Tab khác vừa xoá / khôi phục đề: cập nhật banner theo bản nhớ chung.
    const onStorage = (e) => {
      if (!alive || (e && e.key && e.key !== TRASH_KEY)) return;
      state.trash = trashStore.load();
      renderTrash();
    };
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('storage', onStorage);
      ctx.cleanup(() => window.removeEventListener('storage', onStorage));
    }

    function renderTrash() {
      const box = $('[data-sw-trash-banner]');
      if (!box) return;
      const shown = state.trash.filter((x) => !trashHidden.has(x.token));
      if (!shown.length) {
        box.hidden = true;
        box.innerHTML = '';
        return;
      }
      box.hidden = false;
      box.innerHTML = String(html`
        <div class="stack-sm">
          ${shown.map((item) => html`
            <div class="row-wrap sw-trash-banner__inner" data-sw-trash-item="${item.token}">
              <span class="small">Đã chuyển đề <strong>${item.title}</strong> vào thùng rác. Các bài đã làm vẫn được giữ lại; có thể khôi phục trong 7 ngày (Đóng chỉ ẩn thông báo này, đề vẫn trong thùng rác).</span>
              <div class="row-wrap">
                <button type="button" class="btn btn--primary btn--sm" data-sw-restore="${item.token}">${TA.icon('undo')}Khôi phục</button>
                <button type="button" class="btn btn--ghost btn--sm" data-sw-trash-dismiss="${item.token}">Đóng</button>
              </div>
            </div>`)}
        </div>`);
    }

    // ---- Luyện nối tiếp: chế độ chọn ----
    // Bỏ khỏi danh sách chọn các đề đã xoá hoặc chưa còn sẵn sàng (thư viện đổi giữa chừng), rồi vẽ lại thanh dưới.
    function syncPick() {
      const Q = TA.swQueue;
      const byId = new Map(state.exams.map((e) => [e.id, e]));
      pick.sel = pick.sel.filter((id) => byId.has(id) && Q.eligibility(byId.get(id)).ok).slice(0, Q.MAX);
      state.sel = pick.sel;
      state.pick = pick.on;
      const lib = $('[data-sw-library]');
      if (lib) lib.classList.toggle('sw-library--pick', pick.on);
      const toggle = $('[data-sw-pick-toggle]');
      if (toggle) toggle.setAttribute('aria-pressed', pick.on ? 'true' : 'false');
      const hint = $('[data-sw-pick-hint]');
      if (hint) {
        const ready = state.exams.filter((e) => Q.eligibility(e).ok).length;
        hint.hidden = !pick.on;
        hint.textContent = ready < Q.MIN
          ? 'Cần ít nhất 2 đề sẵn sàng để luyện nối tiếp. Thêm đề hoặc hoàn tất đề còn thiếu rồi quay lại.'
          : 'Đánh dấu từ 2 đến 10 đề theo thứ tự bạn muốn làm. Đề nào chưa sẵn sàng thì chưa chọn được.';
      }
      const slot = $('[data-sw-pick-slot]');
      if (slot) slot.innerHTML = pick.on ? String(renderPickBar(pick.sel.length)) : '';
    }

    function setPick(on) {
      pick.on = Boolean(on);
      if (!pick.on) pick.sel = [];
      state.sel = pick.sel;
      renderList();
    }

    // ---- Exam list ----
    function renderList() {
      const slot = $('[data-sw-list-slot]');
      const countEl = $('[data-sw-count]');
      if (!slot) return;

      if (state.error) {
        if (countEl) countEl.textContent = '';
        slot.innerHTML = String(html`<p class="small sw-error-text">${state.error}</p>`);
        return;
      }
      if (!state.loaded) {
        if (countEl) countEl.textContent = 'Đang tải…';
        slot.innerHTML = String(html`<p class="small muted">Đang tải danh sách đề…</p>`);
        return;
      }

      syncPick();
      const shown = filterExams(state.exams, { kind: state.kind, query: state.query });
      if (countEl) {
        countEl.textContent = shown.length === state.exams.length
          ? `${state.exams.length} đề`
          : `${shown.length} / ${state.exams.length} đề`;
      }

      const hintEl = $('[data-sw-lib-hint]');
      if (hintEl) hintEl.hidden = !state.exams.some((e) => e.ready);

      if (!state.exams.length) {
        openAdd();
        slot.innerHTML = String(html`
          <div class="card empty">
            <div class="empty__title">Chưa có đề nào trong thư viện</div>
            <p class="empty__text">Tải tệp video Speaking hoặc tệp đề Writing ở khối Thêm đề phía trên để bắt đầu.</p>
          </div>`);
        return;
      }

      if (!shown.length) {
        slot.innerHTML = String(html`
          <div class="card empty">
            <div class="empty__title">Không tìm thấy đề phù hợp</div>
            <p class="empty__text">Thử đổi bộ lọc loại đề hoặc xoá từ khoá tìm kiếm.</p>
          </div>`);
        return;
      }

      slot.innerHTML = String(html`
        <ul class="sw-exam-list" data-sw-exam-list>
          ${shown.map((e) => renderExamCard(e, state))}
        </ul>`);

      if (state.renamingId) {
        const inp = slot.querySelector('[data-sw-rename-input]');
        if (inp) { inp.focus(); inp.select(); }
      }
    }

    async function loadBoard(examId) {
      try {
        const board = await TA.sw.api.get('/exam/board', { query: { id: examId } });
        if (!alive) return;
        state.boards.set(examId, board);
        const slot = [...root.querySelectorAll('[data-sw-board-slot]')].find((el) => el.dataset.swBoardSlot === examId);
        if (slot) slot.innerHTML = String(renderBoardView(board, examId));
      } catch (err) {
        if (!alive) return;
        const slot = [...root.querySelectorAll('[data-sw-board-slot]')].find((el) => el.dataset.swBoardSlot === examId);
        if (slot) slot.innerHTML = String(html`<p class="xs sw-error-text">${(err && (err.userMessage || err.message)) || 'Không tải được trạng thái 11 câu.'}</p>`);
      }
    }

    async function loadExams({ silent = false } = {}) {
      if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
      if (!silent && !state.loaded) renderList();
      try {
        const list = await TA.sw.api.get('/exams');
        if (!alive) return;
        state.exams = Array.isArray(list) ? list : [];
        state.loaded = true;
        state.error = '';
        state.trash = knownTrash();
        renderTrash();
        if (!state.renamingId) renderList();
        for (const id of state.openBoards) loadBoard(id);
        if (state.exams.some((e) => e.split && e.split.state === 'running')) {
          pollTimer = setTimeout(() => loadExams({ silent: true }), POLL_MS);
        }
      } catch (err) {
        if (!alive) return;
        state.loaded = true;
        state.error = (err && (err.userMessage || err.message)) || 'Không tải được thư viện đề.';
        renderList();
      }
    }

    // ---- Video import ----
    const videoCard = $('[data-sw-video-import]');
    const videoInput = $('[data-sw-video-file]');
    const videoProgress = $('[data-sw-video-progress]');
    const videoStatus = $('[data-sw-video-status]');
    const videoCancel = $('[data-sw-video-cancel]');
    const videoWarnings = $('[data-sw-video-warnings]');
    const videoResult = $('[data-sw-video-result]');

    function setVideoStatus(text, tone = '') {
      if (!videoStatus) return;
      videoStatus.textContent = text;
      if (text) openAdd();
      videoStatus.className = `small sw-inline-status${tone ? ` sw-${tone}-text` : ''}`;
    }

    function setVideoBusy(on) {
      if (videoInput) videoInput.disabled = on || ytBusy;
      if (videoCancel) videoCancel.hidden = !on;
    }

    /** Sau khi nhập xong (tệp hoặc YouTube): cảnh báo, kết quả tự đánh mốc, lối sang trang đánh mốc. */
    function showImportResult(data, fallbackTitle) {
      const warns = Array.isArray(data.warnings) ? data.warnings : [];
      if (videoWarnings) {
        videoWarnings.hidden = !warns.length;
        videoWarnings.innerHTML = warns.length ? String(html`${warns.map((w) => html`<li>${w}</li>`)}`) : '';
      }
      const marks = data.auto_marks || null;
      const title = data.title || data.exam_id || fallbackTitle;
      if (marks && marks.status === 'saved') {
        setVideoStatus(`Đã thêm "${title}". ${marks.message || 'Đã tự đánh dấu chỗ bắt đầu từng câu xong.'}`, 'good');
        const adj = Array.isArray(marks.adjustments) ? marks.adjustments : [];
        if (videoResult) {
          videoResult.hidden = false;
          videoResult.innerHTML = String(html`
            ${adj.length ? html`
              <p class="xs muted">Thời gian trong video khác chuẩn TOEIC, bộ máy tự căn chỉnh khi thi:</p>
              <ul class="xs muted">${adj.map((a) => html`<li>${a.text || String(a)}</li>`)}</ul>` : html`
              <p class="xs muted">Đề đã sẵn sàng trong thư viện bên dưới.</p>`}`);
        }
      } else {
        setVideoStatus(`Đã thêm "${title}". ${marks && marks.message ? `${marks.message} ` : ''}Video cần đánh dấu chỗ bắt đầu từng câu trước khi thi.`, 'warn');
        if (videoResult && data.exam_id) {
          const encExamId = encodeURIComponent(data.exam_id);
          videoResult.hidden = false;
          videoResult.innerHTML = String(html`
            <div class="row-wrap">
              <a class="btn btn--primary btn--sm" href="#/sw/marker/${encExamId}?suggest=1" data-sw-open-marker>${TA.icon('sliders')}Mở trang đánh dấu chỗ bắt đầu câu</a>
            </div>
            <details class="sw-mark-help">
              <summary>${TA.icon('spark')}Hoặc nhờ trợ lý AI đánh dấu chỗ bắt đầu câu</summary>
              <pre class="prompt-box sw-cmd-box">${markVideoPrompt(data.exam_id)}</pre>
              <div class="row-wrap sw-mark-help__actions">
                <button type="button" class="btn btn--sm" data-sw-copy-mark-prompt="${data.exam_id}">${TA.icon('copy')}Chép lời nhắn</button>
              </div>
            </details>`);
        }
      }
      loadExams({ silent: true });
    }

    /** Vẽ tiến độ lượt tải lên đang chạy (gọi cả khi gắn lại panel giữa chừng). */
    function paintUpload() {
      const u = tasks.upload;
      if (!u) return;
      setVideoBusy(true);
      if (u.sent) {
        if (videoProgress) { videoProgress.hidden = false; videoProgress.removeAttribute('value'); }
        setVideoStatus('Đang kiểm tra video và tự đánh dấu chỗ bắt đầu từng câu từ tiếng bíp…');
        return;
      }
      if (videoProgress) { videoProgress.hidden = false; videoProgress.value = u.total > 0 ? u.loaded / u.total : 0; }
      const pct = u.total > 0 ? Math.floor((u.loaded / u.total) * 100) : 0;
      setVideoStatus(`Đang tải lên: ${pct}% (${fmtMb(u.loaded)} / ${fmtMb(u.total)} MB)`);
    }
    view.paintUpload = paintUpload;

    view.uploadEnded = (err, data, name) => {
      setVideoBusy(false);
      if (videoProgress) { videoProgress.hidden = true; videoProgress.value = 0; }
      if (!err) showImportResult(data, name);
      else if (err.aborted) setVideoStatus('Đã huỷ tải lên.');
      else setVideoStatus(errText(err, 'Tải video không thành công.'), 'error');
    };

    function startVideoUpload(file) {
      if (isBusy() || !file) return;
      const check = validateVideoFile(file, maxUploadMb);
      if (!check.ok) {
        setVideoStatus(check.error, 'error');
        return;
      }
      if (videoWarnings) { videoWarnings.hidden = true; videoWarnings.innerHTML = ''; }
      if (videoResult) { videoResult.hidden = true; videoResult.innerHTML = ''; }

      // Lượt tải sống ở cấp module: đổi tab con, vẽ lại hay rời trang không huỷ; panel nào đang hiện thì vẽ tiến độ.
      const task = { name: file.name, loaded: 0, total: Number(file.size) || 0, sent: false, abort: null };
      const up = uploadVideo(file, {
        onProgress: (loaded, total) => {
          task.loaded = loaded;
          task.total = total;
          if (tasks.upload === task && live) live.paintUpload();
        },
        onSent: () => {
          task.sent = true;
          if (tasks.upload === task && live) live.paintUpload();
        },
      });
      task.abort = up.abort;
      tasks.upload = task;
      paintUpload();
      up.promise.then((data) => endUpload(task, null, data), (err) => endUpload(task, err || new Error('')));
    }

    if (videoInput) {
      const onChange = () => {
        const f = videoInput.files && videoInput.files[0];
        videoInput.value = '';
        startVideoUpload(f);
      };
      videoInput.addEventListener('change', onChange);
      ctx.cleanup(() => videoInput.removeEventListener('change', onChange));
    }

    if (videoCard) {
      const onDragOver = (e) => {
        e.preventDefault();
        if (!isBusy()) videoCard.classList.add('is-dragging');
      };
      const onDragLeave = (e) => {
        if (videoCard.contains(e.relatedTarget)) return;
        videoCard.classList.remove('is-dragging');
      };
      const onDrop = (e) => {
        e.preventDefault();
        videoCard.classList.remove('is-dragging');
        const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) startVideoUpload(f);
      };
      videoCard.addEventListener('dragenter', onDragOver);
      videoCard.addEventListener('dragover', onDragOver);
      videoCard.addEventListener('dragleave', onDragLeave);
      videoCard.addEventListener('drop', onDrop);
      ctx.cleanup(() => {
        videoCard.removeEventListener('dragenter', onDragOver);
        videoCard.removeEventListener('dragover', onDragOver);
        videoCard.removeEventListener('dragleave', onDragLeave);
        videoCard.removeEventListener('drop', onDrop);
      });
    }

    ctx.on('click', '[data-sw-video-cancel]', () => {
      if (tasks.upload && tasks.upload.abort) tasks.upload.abort();
    });

    // ---- YouTube import (P6.1): người học tự dán link; bộ máy tải bằng yt-dlp, không đọc dữ liệu đăng nhập của trình duyệt ----
    const ytForm = $('[data-sw-yt-form]');
    const ytUrl = $('[data-sw-yt-url]');
    const ytQuality = $('[data-sw-yt-quality]');
    const ytSubmit = $('[data-sw-yt-submit]');
    const ytCancel = $('[data-sw-yt-cancel]');
    const ytCaps = $('[data-sw-yt-caps]');
    const ytSetup = $('[data-sw-yt-setup]');
    let ytJobId = null;
    let ytTimer = null;
    let ytSetupBusy = false;

    if (ytUrl) ytUrl.value = draft.ytUrl;
    if (ytQuality && draft.ytQuality) ytQuality.value = draft.ytQuality;

    function setYtBusy(on) {
      ytBusy = on;
      if (videoInput) videoInput.disabled = on || Boolean(tasks.upload);
      if (ytSubmit) ytSubmit.disabled = on;
      if (ytUrl) ytUrl.readOnly = on;
      if (ytCancel) ytCancel.hidden = !on;
      if (!on) {
        ytJobId = null;
        ytJobStore.clear();
        if (videoProgress) { videoProgress.hidden = true; videoProgress.value = 0; }
      }
    }

    function showYtSetup(label) {
      if (!ytSetup) return;
      ytSetup.hidden = !label;
      if (label) ytSetup.innerHTML = String(html`${TA.icon('download')}${label}`);
    }

    function showYtCaps(yt) {
      if (!ytCaps) return;
      const ok = !!(yt && yt.available);
      ytCaps.hidden = ok;
      ytCaps.textContent = ok ? '' : ((yt && yt.message) || 'Chưa dùng được nhập từ YouTube.');
      ytCaps.className = 'xs sw-yt-form__caps sw-warn-text';
      // Đã có yt-dlp mà vẫn chưa dùng được (bộ giải mã lệch bản, thiếu deno): việc cần làm là cập nhật
      showYtSetup(ok ? '' : (yt && yt.yt_dlp_version ? 'Cập nhật trình tải YouTube' : 'Cài trình tải YouTube'));
    }

    function ytProgressText(job) {
      const mb = job.total_mb ? ` (${job.downloaded_mb ?? 0} / ${job.total_mb} MB)` : '';
      switch (job.state) {
        case 'queued': return 'Đang chờ tải…';
        case 'downloading': return job.progress == null ? 'Đang bắt đầu tải video từ YouTube…' : `Đang tải video từ YouTube: ${Math.floor(job.progress * 100)}%${mb}`;
        case 'merging': return 'Đang ghép hình và tiếng…';
        case 'checking': return 'Đang kiểm tra video…';
        case 'marking': return 'Đang tự đánh dấu chỗ bắt đầu từng câu từ tiếng bíp…';
        default: return job.message || '';
      }
    }

    function ytFinish(job) {
      setYtBusy(false);
      if (job.state === 'done') {
        if (ytUrl) ytUrl.value = '';
        draft.ytUrl = '';
        showImportResult(job, 'video YouTube');
      } else if (job.state === 'cancelled') {
        setVideoStatus('Đã huỷ tải từ YouTube.');
      } else {
        setVideoStatus(job.message || 'Tải từ YouTube không thành công.', 'error');
        if (job.error_kind === 'update') showYtSetup('Cập nhật trình tải YouTube');
      }
    }

    // Thăm dò tác vụ; lỗi mạng thoáng qua (bộ máy đang khởi động lại) không dừng hẳn: thử tiếp tối đa ~60 giây.
    function pollYt(jobId, misses = 0) {
      ytTimer = setTimeout(async () => {
        if (!alive || ytJobId !== jobId) return;
        let job;
        try {
          job = await TA.sw.api.get(`/videos/jobs/${encodeURIComponent(jobId)}`);
        } catch (err) {
          if (!alive || ytJobId !== jobId) return;
          if (err && err.status === 404) {
            setYtBusy(false);
            setVideoStatus('Bộ máy Nói & Viết vừa khởi động lại nên lượt tải bị dừng. Bấm Tải đề để tải lại.', 'warn');
            return;
          }
          if (misses >= 40) {
            setYtBusy(false);
            setVideoStatus((err && (err.userMessage || err.message)) || 'Mất kết nối với bộ máy Nói & Viết.', 'error');
            return;
          }
          setVideoStatus('Đang chờ bộ máy Nói & Viết trả lời…', 'warn');
          pollYt(jobId, misses + 1);
          return;
        }
        if (!alive || ytJobId !== jobId) return;
        if (!job || ['done', 'error', 'cancelled'].includes(job.state)) {
          ytFinish(job || { state: 'error' });
          return;
        }
        if (videoProgress) {
          videoProgress.hidden = false;
          if (job.state === 'downloading' && job.progress != null) videoProgress.value = job.progress;
          else videoProgress.removeAttribute('value');
        }
        setVideoStatus(ytProgressText(job));
        pollYt(jobId, 0);
      }, misses ? 1500 : 800);
    }
    ctx.cleanup(() => clearTimeout(ytTimer));

    function watchYtJob(jobId) {
      setYtBusy(true);
      ytJobId = jobId;
      ytJobStore.save(jobId);
      if (videoProgress) { videoProgress.hidden = false; videoProgress.removeAttribute('value'); }
      pollYt(jobId, 0);
    }

    view.watchYt = watchYtJob;
    view.ytSendFailed = (err) => {
      setYtBusy(false);
      setVideoStatus(errText(err, 'Không gửi được link.'), 'error');
      if (err && err.status === 503) refreshCaps();
    };

    async function startYoutubeImport() {
      if (isBusy() || tasks.ytSending || !ytUrl) return;
      const url = ytUrl.value.trim();
      if (!url) {
        setVideoStatus('Dán link YouTube của một video đề vào ô trên.', 'error');
        ytUrl.focus();
        return;
      }
      if (videoWarnings) { videoWarnings.hidden = true; videoWarnings.innerHTML = ''; }
      if (videoResult) { videoResult.hidden = true; videoResult.innerHTML = ''; }
      showYtSetup('');
      setYtBusy(true); // khoá ngay: bấm đúp không gửi hai lượt
      setVideoStatus('Đang gửi link cho bộ máy…');
      tasks.ytSending = true;
      let res;
      try {
        res = await TA.sw.api.post('/videos/import-youtube', { url, quality: (ytQuality && ytQuality.value) || '720' });
      } catch (err) {
        tasks.ytSending = false;
        if (live) live.ytSendFailed(err);
        else TA.ui.toast(`Không gửi được link YouTube: ${errText(err, 'lỗi không rõ')}`, { type: 'error', timeout: 8000 });
        return;
      }
      tasks.ytSending = false;
      // Nhớ job_id ngay, kể cả khi đã rời panel: quay lại thì theo dõi tiếp, không mất dấu, không tạo lượt trùng.
      if (res && res.job_id) ytJobStore.save(res.job_id);
      if (!live) return;
      if (res && res.job_id) live.watchYt(res.job_id);
      else live.ytSendFailed(null);
    }

    if (ytForm) {
      const onSubmit = (e) => { e.preventDefault(); startYoutubeImport(); };
      ytForm.addEventListener('submit', onSubmit);
      ctx.cleanup(() => ytForm.removeEventListener('submit', onSubmit));
    }

    ctx.on('click', '[data-sw-yt-cancel]', async () => {
      const id = ytJobId;
      if (!id) return;
      if (ytCancel) ytCancel.disabled = true;
      setVideoStatus('Đang huỷ…');
      try { await TA.sw.api.del(`/videos/jobs/${encodeURIComponent(id)}`); } catch { /* lượt thăm dò sau báo kết quả */ }
      if (ytCancel) ytCancel.disabled = false;
    });

    // Cài/cập nhật yt-dlp: máy chủ Nhịp dừng bộ máy, chạy uv rồi khởi động lại (tools/lib/youtube-setup.mjs).
    ctx.on('click', '[data-sw-yt-setup]', async () => {
      if (ytSetupBusy || isBusy()) return;
      ytSetupBusy = true;
      if (ytSetup) ytSetup.disabled = true;
      if (ytSubmit) ytSubmit.disabled = true;
      setVideoStatus('Đang cài/cập nhật trình tải YouTube (cần mạng, có thể mất vài phút)…');
      let body = null;
      try {
        const res = await fetch('/api/sw-youtube-setup', { method: 'POST', headers: { 'X-Nhip': '1' }, credentials: 'same-origin', cache: 'no-store' });
        body = await res.json().catch(() => null);
        if (!res.ok) body = { ok: false, message: (body && body.error) || `Lỗi ${res.status}` };
      } catch {
        body = { ok: false, message: 'Mất kết nối với máy chủ Nhịp. Mở lại Nhịp rồi thử lại.' };
      }
      ytSetupBusy = false;
      if (!alive) return;
      if (ytSetup) ytSetup.disabled = false;
      if (ytSubmit) ytSubmit.disabled = isBusy();
      setVideoStatus(body.message || '', body.ok ? 'good' : 'error');
      if (body.ok) showYtSetup('');
      refreshCaps({ waitReady: true });
    });

    async function refreshCaps({ waitReady = false } = {}) {
      for (let i = 0; i < (waitReady ? 30 : 1); i++) {
        try {
          const caps = await TA.sw.api.get('/videos/capabilities');
          if (!alive || !caps) return;
          if (caps.max_upload_mb != null) maxUploadMb = Number(caps.max_upload_mb);
          showYtCaps(caps.youtube);
          return;
        } catch {
          if (!alive) return;
          await new Promise((r) => setTimeout(r, 2000)); // bộ máy đang khởi động lại
        }
      }
    }

    // ---- Writing import ----
    const writingCard = $('[data-sw-writing-import]');
    // Thả tệp ở đâu trên trang cũng nhận (khối Thêm đề gập sẵn nên không còn chỗ thả riêng): mở khối ra, video đi
    // đường tải video, còn lại đi đường Writing. preventDefault để trình duyệt không tự mở tệp.
    // Thả lên thẻ video/Writing thì thẻ đã xử lý (defaultPrevented), bỏ qua ở đây.
    const hasFiles = (e) => !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files'));
    const onPageDragOver = (e) => { if (hasFiles(e)) e.preventDefault(); };
    const onPageDrop = (e) => {
      if (e.defaultPrevented || !hasFiles(e)) return;
      e.preventDefault();
      const files = Array.from(e.dataTransfer.files || []);
      if (!files.length) return;
      openAdd();
      const first = files[0];
      if (/^video\//.test(first.type || '') || /\.(mp4|webm|mov|mkv|m4v)$/i.test(first.name || '')) startVideoUpload(first);
      else addWritingFiles(files);
    };
    if (typeof root.addEventListener === 'function') {
      root.addEventListener('dragover', onPageDragOver);
      root.addEventListener('drop', onPageDrop);
      ctx.cleanup(() => {
        root.removeEventListener('dragover', onPageDragOver);
        root.removeEventListener('drop', onPageDrop);
      });
    }
    const writingInput = $('[data-sw-writing-file]');
    const writingList = $('[data-sw-writing-files]');
    const writingTitle = $('[data-sw-writing-title]');
    const writingSubmit = $('[data-sw-writing-submit]');
    const writingStatus = $('[data-sw-writing-status]');

    function setWritingStatus(text, tone = '') {
      if (!writingStatus) return;
      writingStatus.textContent = text;
      if (text) openAdd();
      writingStatus.className = `small sw-inline-status${tone ? ` sw-${tone}-text` : ''}`;
    }

    if (writingTitle) writingTitle.value = draft.writingTitle;

    function renderWritingFiles() {
      if (!writingList || !writingSubmit) return;
      writingList.hidden = !writingFiles.length;
      writingSubmit.disabled = !writingFiles.length || tasks.writingSending;
      // GY-NV-5: nút mờ thì có dòng lý do ngay cạnh (aria-describedby trỏ tới nó)
      const writingHint = $('[data-sw-writing-hint]');
      if (writingHint) writingHint.hidden = writingFiles.length > 0;
      if (writingFiles.length) openAdd();
      writingList.innerHTML = writingFiles.length
        ? String(html`${writingFiles.map((f, i) => html`
            <li class="sw-file-list__item">
              <span class="small sw-file-list__name">${f.name || `Ảnh dán ${i + 1}`}</span>
              <button type="button" class="btn btn--ghost btn--sm btn--icon" data-sw-writing-remove="${i}" aria-label="Bỏ ${f.name || `ảnh dán ${i + 1}`}">${TA.icon('x', { size: 15 })}</button>
            </li>`)}`)
        : '';
    }

    function addWritingFiles(fileList) {
      const { accepted, rejected } = filterWritingFiles(fileList);
      for (const f of accepted) writingFiles.push(f);
      if (rejected.length) {
        const names = rejected.map((f) => f.name || 'tệp').join(', ');
        setWritingStatus(`Bỏ qua ${names}: chỉ nhận .docx, .pdf hoặc ảnh.`, 'warn');
      } else {
        setWritingStatus('');
      }
      renderWritingFiles();
    }

    if (writingInput) {
      const onChange = () => {
        addWritingFiles(writingInput.files);
        writingInput.value = '';
      };
      writingInput.addEventListener('change', onChange);
      ctx.cleanup(() => writingInput.removeEventListener('change', onChange));
    }

    if (writingCard) {
      const onDragOver = (e) => {
        e.preventDefault();
        writingCard.classList.add('is-dragging');
      };
      const onDragLeave = (e) => {
        if (writingCard.contains(e.relatedTarget)) return;
        writingCard.classList.remove('is-dragging');
      };
      const onDrop = (e) => {
        e.preventDefault();
        writingCard.classList.remove('is-dragging');
        if (e.dataTransfer && e.dataTransfer.files) addWritingFiles(e.dataTransfer.files);
      };
      writingCard.addEventListener('dragenter', onDragOver);
      writingCard.addEventListener('dragover', onDragOver);
      writingCard.addEventListener('dragleave', onDragLeave);
      writingCard.addEventListener('drop', onDrop);
      ctx.cleanup(() => {
        writingCard.removeEventListener('dragenter', onDragOver);
        writingCard.removeEventListener('dragover', onDragOver);
        writingCard.removeEventListener('dragleave', onDragLeave);
        writingCard.removeEventListener('drop', onDrop);
      });
    }

    const onPaste = (e) => {
      if (!alive || !e.clipboardData || !e.clipboardData.files) return;
      const pics = [...e.clipboardData.files].filter((f) => f && f.type && f.type.startsWith('image/'));
      if (!pics.length) return;
      if (document.querySelector('.panel, dialog[open], .dialog[open], .palette')) return;
      const target = e.target;
      const isEditing = target && (target.isContentEditable || (target.closest && target.closest('input, textarea, select, [contenteditable]')));
      const hasText = typeof e.clipboardData.getData === 'function' && Boolean(e.clipboardData.getData('text/plain'));
      if (isEditing && (target !== writingTitle || hasText)) return;
      e.preventDefault();
      const named = pics.map((f, i) => {
        const ext = (f.type.split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '') || 'png';
        return new File([f], `anh-dan-${writingFiles.length + i + 1}.${ext}`, { type: f.type });
      });
      addWritingFiles(named);
    };
    document.addEventListener('paste', onPaste);
    ctx.cleanup(() => document.removeEventListener('paste', onPaste));

    ctx.on('click', '[data-sw-writing-remove]', (e, btn) => {
      const idx = Number(btn.dataset.swWritingRemove);
      if (Number.isInteger(idx) && idx >= 0 && idx < writingFiles.length) {
        writingFiles.splice(idx, 1);
        renderWritingFiles();
      }
    });

    view.writingEnded = (errMsg, sentTitle) => {
      if (!errMsg && writingTitle && writingTitle.value.trim() === sentTitle) writingTitle.value = '';
      renderWritingFiles();
      if (errMsg) { setWritingStatus(errMsg, 'error'); return; }
      setWritingStatus('');
      loadExams({ silent: true });
    };

    ctx.on('click', '[data-sw-writing-submit]', async () => {
      if (!writingFiles.length || !writingSubmit || tasks.writingSending) return;
      tasks.writingSending = true;
      writingSubmit.disabled = true;
      setWritingStatus('Đang đọc tệp và dựng bản nháp 8 câu…');
      const sent = writingFiles.slice();
      const form = new FormData();
      for (const f of sent) form.append('files', f, f.name);
      const t = writingTitle ? writingTitle.value.trim() : '';
      if (t) form.append('title', t);
      let res;
      try {
        res = await TA.sw.api.post('/writing/import', form);
      } catch (err) {
        tasks.writingSending = false;
        const msg = errText(err, 'Không tạo được đề Writing.');
        if (live) live.writingEnded(msg); // tệp đã chọn vẫn giữ để gửi lại
        else TA.ui.toast(`Không tạo được đề Writing: ${msg}`, { type: 'error', timeout: 8000 });
        return;
      }
      tasks.writingSending = false;
      // Đã thành đề: bỏ các tệp và tên vừa gửi khỏi bản nháp (tệp chọn thêm trong lúc chờ thì giữ).
      for (const f of sent) {
        const i = writingFiles.indexOf(f);
        if (i >= 0) writingFiles.splice(i, 1);
      }
      if (draft.writingTitle.trim() === t) draft.writingTitle = '';
      const editPath = `/sw/writing/${encodeURIComponent(res.exam_id)}/edit`;
      if (alive) {
        if (writingTitle && writingTitle.value.trim() === t) writingTitle.value = '';
        TA.router.navigate(editPath);
        return;
      }
      // Đã rời panel trong lúc gửi: báo rõ, kèm lối tới đề, thay vì để đề lặng lẽ xuất hiện trong thư viện.
      TA.ui.toast(`${t ? `Đã thêm đề "${t}"` : 'Đã thêm đề Writing mới'}. Bản nháp 8 câu cần xem và sửa trước khi làm bài.`, {
        timeout: 10000,
        action: { label: 'Xem & sửa đề', run: navTo(editPath) },
      });
      if (live) live.writingEnded('', t);
    });

    // ---- Library filters & actions ----
    ctx.on('click', '[data-sw-kind]', (e, btn) => {
      state.kind = btn.dataset.swKind || '';
      for (const b of root.querySelectorAll('[data-sw-kind]')) {
        b.setAttribute('aria-pressed', b.dataset.swKind === state.kind ? 'true' : 'false');
      }
      renderList();
    });

    ctx.on('input', '[data-sw-search]', (e, input) => {
      state.query = input.value || '';
      renderList();
    });

    ctx.on('click', '[data-sw-refresh]', () => loadExams());

    // ---- Luyện nối tiếp ----
    // Còn danh sách chưa xong thì đầu thư viện có lối làm tiếp (danh sách lưu theo thẻ trình duyệt).
    const syncResume = () => {
      const box = $('[data-sw-queue-resume]');
      if (!box) return;
      const q = TA.swQueue.load();
      const s = q ? TA.swQueue.summary(q) : null;
      if (!s || !s.left) { box.hidden = true; box.innerHTML = ''; return; }
      box.hidden = false;
      box.innerHTML = String(html`
        <div class="card card--pad-sm row-wrap sw-queue-resume" data-sw-queue-resume-card>
          <span class="small"><strong>Danh sách đang làm:</strong> đã nộp ${s.done} trên ${s.total} đề.</span>
          <a class="btn btn--primary btn--sm" href="#/sw/practice" data-sw-queue-resume-link>${TA.icon('play')}Làm tiếp</a>
        </div>`);
    };
    syncResume();
    const focusPick = (selector) => {
      const el = selector ? root.querySelector(selector) : null;
      if (el && typeof el.focus === 'function') el.focus();
    };
    ctx.on('click', '[data-sw-pick-toggle]', () => {
      setPick(!pick.on);
      if (pick.on) focusPick('[data-sw-pick]:not([disabled])');
    });
    ctx.on('change', '[data-sw-pick]', (e, box) => {
      const id = box.dataset.swPick;
      const at = pick.sel.indexOf(id);
      if (box.checked && at < 0 && pick.sel.length < TA.swQueue.MAX) pick.sel = [...pick.sel, id];
      else if (!box.checked && at >= 0) pick.sel = pick.sel.filter((x) => x !== id);
      state.sel = pick.sel;
      renderList();
      const again = [...root.querySelectorAll('[data-sw-pick]')].find((el) => el.dataset.swPick === id);
      if (again) again.focus();
    });
    ctx.on('click', '[data-sw-pick-cancel]', () => {
      setPick(false);
      focusPick('[data-sw-pick-toggle]');
    });
    ctx.on('click', '[data-sw-pick-start]', () => {
      const byId = new Map(state.exams.map((e) => [e.id, e]));
      const queue = TA.swQueue.create(pick.sel.map((id) => byId.get(id)));
      if (!queue) {
        TA.ui.toast('Chọn ít nhất 2 đề sẵn sàng rồi bấm Bắt đầu.', { type: 'warn' });
        return;
      }
      TA.swQueue.save(queue);
      pick.on = false;
      pick.sel = [];
      TA.router.navigate('/sw/practice');
    });

    ctx.on('click', '[data-sw-copy-mark-prompt]', (e, btn) => {
      const id = btn.dataset.swCopyMarkPrompt;
      if (id) copyClipboard(markVideoPrompt(id), 'Đã sao chép lời nhắn đánh dấu chỗ bắt đầu câu');
    });

    ctx.on('toggle', '[data-sw-board-details]', (e, details) => {
      const id = details.dataset.swBoardDetails;
      if (!id) return;
      if (details.open) {
        state.openBoards.add(id);
        loadBoard(id);
      } else {
        state.openBoards.delete(id);
      }
    }, true);

    ctx.on('click', '[data-sw-rename]', (e, btn) => {
      state.renamingId = btn.dataset.swRename || '';
      renderList();
    });

    ctx.on('click', '[data-sw-rename-cancel]', () => {
      state.renamingId = '';
      renderList();
    });

    ctx.on('keydown', '[data-sw-rename-form]', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        state.renamingId = '';
        renderList();
      }
    });

    ctx.on('submit', '[data-sw-rename-form]', async (e, form) => {
      e.preventDefault();
      const examId = form.dataset.swRenameForm;
      const input = form.querySelector('[data-sw-rename-input]');
      const errEl = form.querySelector('[data-sw-rename-error]');
      const saveBtn = form.querySelector('[data-sw-rename-save]');
      const next = input ? input.value.trim() : '';
      const existing = state.exams.find((x) => x.id === examId);
      if (!next) {
        if (errEl) errEl.textContent = 'Hãy nhập tên đề.';
        return;
      }
      if (existing && next === existing.title) {
        state.renamingId = '';
        renderList();
        return;
      }
      if (saveBtn) saveBtn.disabled = true;
      try {
        const res = await TA.sw.api.post('/exam/rename', { title: next }, { query: { id: examId } });
        if (!alive) return;
        state.renamingId = '';
        TA.ui.toast(`Đã đổi tên thành "${(res && res.title) || next}".`);
        await loadExams({ silent: true });
      } catch (err) {
        if (!alive) return;
        if (err && err.status === 404) {
          // Thẻ cũ: đề đã bị xoá ở tab khác. Đóng ô đổi tên và làm mới để thẻ biến mất.
          state.renamingId = '';
          TA.ui.toast('Đề này không còn trong thư viện (có thể vừa bị xoá ở tab khác). Đã làm mới danh sách.', { type: 'error' });
          await loadExams({ silent: true });
          return;
        }
        if (saveBtn) saveBtn.disabled = false;
        if (errEl) errEl.textContent = (err && (err.userMessage || err.message)) || 'Không đổi tên được.';
      }
    });

    ctx.on('click', '[data-sw-delete]', async (e, btn) => {
      // Mục trong menu sắp ẩn: trả tiêu điểm về nút mở menu trước, để hộp hỏi xong còn có chỗ trả về
      const menu = btn.closest && btn.closest('.menu[id]');
      const toggle = menu && root.querySelector(`[aria-controls="${menu.id}"]`);
      if (toggle && typeof toggle.focus === 'function') toggle.focus();
      const examId = btn.dataset.swDelete;
      const exam = state.exams.find((x) => x.id === examId);
      const title = (exam && exam.title) || examId;
      // Hỏi trước khi xoá (P0-2): bấm nhầm là mất đề khỏi thư viện
      const ok = await TA.ui.confirm({
        title: 'Xoá đề khỏi thư viện?',
        message: `Đề "${title}" sẽ chuyển vào thùng rác và khôi phục được trong 7 ngày. Các bài đã làm vẫn được giữ.`,
        confirmLabel: 'Xoá đề',
        danger: true,
      });
      if (!ok || !alive) return;
      btn.disabled = true;
      try {
        const res = await TA.sw.api.del('/exam', { query: { id: examId } });
        if (!alive) return;
        const token = res && res.token ? String(res.token) : '';
        if (token) {
          setTrash([{ id: examId, title, token, at: Date.now() }, ...knownTrash().filter((x) => x.token !== token)]);
        } else {
          renderTrash();
        }
        TA.ui.toast(`Đã xoá đề "${title}".`);
        await loadExams({ silent: true });
      } catch (err) {
        if (!alive) return;
        if (err && err.status === 404) {
          TA.ui.toast('Đề này đã được xoá trước đó (có thể ở tab khác). Đã làm mới danh sách.');
          await loadExams({ silent: true });
          return;
        }
        btn.disabled = false;
        TA.ui.toast((err && (err.userMessage || err.message)) || 'Không xoá được đề.', { type: 'error' });
      }
    });

    ctx.on('click', '[data-sw-restore]', async (e, btn) => {
      const token = btn.dataset.swRestore || (state.trash[0] && state.trash[0].token) || '';
      const item = state.trash.find((x) => x.token === token);
      if (!item) return;
      btn.disabled = true;
      try {
        await TA.sw.api.post('/exam/restore', { token: item.token });
        if (!alive) return;
        setTrash(knownTrash().filter((x) => x.token !== item.token));
        TA.ui.toast(`Đã khôi phục đề "${item.title}".`);
        await loadExams({ silent: true });
      } catch (err) {
        if (!alive) return;
        if (err && err.status === 404) {
          // Đã khôi phục ở tab khác hoặc thùng rác đã được dọn: bỏ nút khôi phục chết.
          setTrash(knownTrash().filter((x) => x.token !== item.token));
          TA.ui.toast((err && err.userMessage) || 'Không còn đề này trong thùng rác.', { type: 'error' });
          await loadExams({ silent: true });
          return;
        }
        btn.disabled = false;
        TA.ui.toast((err && (err.userMessage || err.message)) || 'Không khôi phục được đề.', { type: 'error' });
      }
    });

    ctx.on('click', '[data-sw-trash-dismiss]', (e, btn) => {
      const token = btn.dataset.swTrashDismiss || '';
      // Chỉ ẩn banner trong phiên này; giữ token trong trashStore để còn khôi phục được (P0-2)
      if (token) trashHidden.add(token);
      renderTrash();
    });

    ctx.on('click', '[data-sw-export]', async (e, btn) => {
      const examId = btn.dataset.swExport;
      btn.disabled = true;
      try {
        const res = await TA.sw.api.post('/exam/export', {}, { query: { id: examId } });
        if (!alive) return;
        TA.ui.toast(`Đã xuất gói đề ${(res && res.pack_id) || ''}.`);
        await loadExams({ silent: true });
      } catch (err) {
        if (!alive) return;
        btn.disabled = false;
        TA.ui.toast((err && (err.userMessage || err.message)) || 'Không xuất được gói đề.', { type: 'error' });
      }
    });

    function updateSplitDom(examId) {
      const box = [...root.querySelectorAll('[data-sw-split-status]')].find((el) => el.dataset.swSplitStatus === examId);
      const splitBtn = [...root.querySelectorAll('[data-sw-split]')].find((el) => el.dataset.swSplit === examId);
      const exam = state.exams.find((x) => x.id === examId);
      const splitState = state.splitJobs.get(examId);
      const isBusy = Boolean((exam && exam.split && exam.split.state === 'running') || (splitState && splitState.running));
      if (splitBtn) splitBtn.disabled = isBusy;
      if (!box) return false;
      const hasMsg = Boolean(splitState && splitState.message);
      box.hidden = !hasMsg;
      box.innerHTML = hasMsg ? String(renderSplitStatusInner(splitState)) : '';
      return true;
    }

    view.splitUpdated = (examId, opts) => {
      if (!alive) return;
      if (!updateSplitDom(examId) && !state.renamingId) renderList();
      if (opts && opts.reload) return loadExams({ silent: true });
    };

    ctx.on('click', '[data-sw-split]', (e, btn) => {
      const examId = btn.dataset.swSplit;
      if (examId) return runSplitJob(examId);
    });

    // ---- Initial fetch ----
    refreshCaps();
    // Quay lại trang khi một lượt tải YouTube còn chạy: theo dõi tiếp thay vì mất dấu.
    const pendingYt = ytJobStore.load();
    if (pendingYt) watchYtJob(pendingYt);
    else if (tasks.ytSending) { setYtBusy(true); setVideoStatus('Đang gửi link cho bộ máy…'); }
    // Lượt tải video lên còn chạy từ lần gắn trước: gắn lại thanh tiến độ.
    paintUpload();
    // Tệp Writing đã chọn, đề đang gửi.
    renderWritingFiles();
    if (tasks.writingSending) setWritingStatus('Đang đọc tệp và dựng bản nháp 8 câu…');

    loadExams();
  }

  if (TA.sw && typeof TA.sw.registerSection === 'function') {
    TA.sw.registerSection({
      id: 'library',
      label: 'Thư viện & Thêm đề',
      icon: 'layers',
      order: 10,
      render: renderLibraryShell,
      mount: mountLibrary,
    });
  }

  TA.swLibrary = {
    trashStore,
    filterExams,
    examMeta,
    markVideoPrompt,
    mergeSplitResult,
    renderExamCard,
    renderLibraryShell,
    validateVideoFile,
    filterWritingFiles,
    uploadVideo,
  };
})(window.TA);
