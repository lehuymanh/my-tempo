/**
 * Tải tệp lên máy chủ Nhịp (chế độ máy chủ: mở bằng Nhip.cmd) có tiến độ, huỷ được; tệp lớn chia khúc, tiếp tục được.
 *
 *   TA.upload.send(file, { target: 'files' | 'inbox', date, note, kind, title, id, addedAt, name, type, onProgress(loaded, total), onResume(offset, total), signal })
 *     → Promise<JSON của máy chủ>
 *       name, type: tên và kiểu gửi đi khi `file` không tự có (Blob dựng từ dữ liệu, như khi khôi phục sao lưu: không có .name,
 *       có thể không có .type); không đưa thì lấy file.name, file.type.
 *       target 'files' (mặc định, kho tệp du-lieu/tep/): { ok, id, name, type, size, sha256, addedAt } như PUT /api/files/<id>;
 *       target 'inbox' (content/_inbox/<date>/, ghi chú `note`; `kind` 'dictation' + `title` đánh dấu gói chép chính tả): { ok, file } như POST /api/inbox.
 *
 * Tệp ≤ 16 MB: một yêu cầu tới đường dẫn có sẵn. Lớn hơn: kiểu tus (tools/server.mjs): POST /api/upload tạo phiên →
 * PATCH từng khúc 16 MB (File.slice) kèm Upload-Offset → POST /api/upload/<id>/finish. Một khúc lỗi mạng: hỏi HEAD
 * xem máy chủ đã nhận tới đâu rồi gửi tiếp từ đó (một lần mỗi khúc); máy chủ bận (503, đã có 2 tệp đang tải): chờ
 * Retry-After rồi gửi lại; huỷ bằng `signal` (AbortController): lỗi tên 'AbortError', phiên trên máy chủ bị xoá.
 * Trần như máy chủ: 4 GB cho âm thanh, video; 200 MB cho tệp khác (limitFor).
 *
 * Tiếp tục sau khi tải lại trang: máy chủ giữ phiên dở 24 giờ, nên mã phiên được nhớ trong localStorage (khoá
 * nhip-toeic:uploads) theo dấu vân tay của lần gửi: tên, cỡ, lastModified của tệp và đích gửi (hộp thư: ngày, ghi chú,
 * kind, title; kho tệp: chỉ kho; Blob không có lastModified thì không nhớ). Người học chọn lại đúng tệp đó: HEAD /api/upload/<id>
 * cho biết máy chủ nhận tới đâu (`onResume(offset, total)` báo cho giao diện) và gửi tiếp từ đó; phiên hết hạn hoặc đã bị dọn
 * (404), hay máy chủ khai cỡ khác thì gửi lại từ đầu. Xong, huỷ hoặc máy chủ từ chối thì quên; mất kết nối thì giữ. Phiên tiếp
 * tục giữ `id`, `addedAt` đã khai ở lần đầu: dùng `id` trong kết quả trả về. localStorage hỏng hoặc bị chặn: bỏ qua, vẫn gửi được.
 *
 * Dùng XMLHttpRequest vì cần upload.onprogress: fetch với thân luồng chỉ chạy trên HTTP/2, mà máy chủ cục bộ là HTTP/1.1
 * (trình duyệt báo ERR_H2_OR_QUIC_REQUIRED). Mở bằng index.html (file://) hoặc không có XMLHttpRequest (test trong vm):
 * available() trả false, send() báo lỗi rõ ràng; nạp tệp này không làm gì cả.
 */
(function (TA) {
  'use strict';

  const MB = 1024 * 1024;
  const CHUNK = 16 * MB;
  const LIMITS = Object.freeze({ file: 200 * MB, media: 4096 * MB }); // giống LIMITS trong tools/lib/stream.mjs
  const MEDIA = /\.(mp4|mkv|webm|mov|m4v|mp3|m4a|wav|ogg|opus|flac|aac)$/i;
  const RESUME_DELAY = 1000; // chờ trước khi hỏi HEAD sau một khúc lỗi mạng
  const BUSY_WAIT_MAX = 30 * 60 * 1000; // tổng thời gian chờ tối đa khi máy chủ bận (503)

  const isMedia = (name, type) => MEDIA.test(String(name || '')) || /^(audio|video)\//i.test(String(type || ''));
  const limitFor = (name, type) => (isMedia(name, type) ? LIMITS.media : LIMITS.file);
  const sizeText = (n) => (n >= 1024 * MB ? `${+(n / 1024 / MB).toFixed(1)} GB` : n >= MB ? `${+(n / MB).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);
  const hasXhr = () => typeof window !== 'undefined' && typeof window.XMLHttpRequest === 'function';
  const available = () => hasXhr() && !!TA.storage && TA.storage.mode === 'server';

  function abortError() {
    const e = new Error('Đã huỷ tải lên');
    e.name = 'AbortError';
    return e;
  }
  function networkError() {
    const e = new Error('Mất kết nối với máy chủ Nhịp (Nhịp đã tắt? Bấm biểu tượng Nhịp TOEIC để mở lại)');
    e.network = true;
    return e;
  }
  function httpError(r, what) {
    const msg = r.status === 401 ? 'máy chủ Nhịp vừa khởi động lại: hãy tải lại trang (F5)'
      : (r.body && r.body.error) || `HTTP ${r.status}`;
    const e = new Error(what ? `${what}: ${msg}` : msg);
    e.status = r.status;
    if (r.status === 401) e.keepSaved = true;
    return e;
  }
  const num = (v, dflt) => (v != null && /^\d+$/.test(String(v)) ? Number(v) : dflt);

  function sleep(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) { reject(abortError()); return; }
      const onAbort = () => { clearTimeout(t); reject(abortError()); };
      const t = setTimeout(() => { if (signal) signal.removeEventListener('abort', onAbort); resolve(); }, ms);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  /** Một yêu cầu XMLHttpRequest → { status, header(tên), body (JSON hoặc null) }. Lỗi mạng: err.network; huỷ: AbortError. */
  function request(method, url, { body = null, headers = {}, signal = null, onProgress = null } = {}) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) { reject(abortError()); return; }
      const x = new window.XMLHttpRequest();
      x.open(method, url, true);
      for (const k of Object.keys(headers)) x.setRequestHeader(k, headers[k]);
      const onAbort = () => x.abort();
      const done = () => { if (signal) signal.removeEventListener('abort', onAbort); };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      if (onProgress && x.upload) x.upload.onprogress = (e) => onProgress(e.loaded);
      x.onload = () => {
        done();
        let json = null;
        try { json = x.responseText ? JSON.parse(x.responseText) : null; } catch { /* không phải JSON */ }
        resolve({ status: x.status, header: (k) => x.getResponseHeader(k), body: json });
      };
      x.onerror = () => { done(); reject(networkError()); };
      x.ontimeout = x.onerror;
      x.onabort = () => { done(); reject(abortError()); };
      x.send(body);
    });
  }

  async function requestWithReauth(method, url, opts = {}) {
    let r = await request(method, url, opts);
    if (r.status === 401 && TA.remote && typeof TA.remote.reauth === 'function') {
      if (opts.signal && opts.signal.aborted) throw abortError();
      if (await TA.remote.reauth()) {
        if (opts.signal && opts.signal.aborted) throw abortError();
        r = await request(method, url, opts);
      }
    }
    return r;
  }

  const W = { 'X-Nhip': '1' }; // máy chủ chỉ nhận yêu cầu ghi có đầu mục này

  // ---------- Nhớ phiên tải chia khúc để tiếp tục sau khi tải lại trang ----------
  const SAVED_KEY = 'nhip-toeic:uploads';
  const SAVED_TTL = 24 * 60 * 60 * 1000; // máy chủ dọn phiên dở sau 24 giờ không nhận thêm byte nào (tools/server.mjs)
  const SAVED_MAX = 30;

  /**
   * Dấu vân tay của một lần gửi: tên, cỡ, lastModified của tệp và đích gửi (hộp thư: ngày, ghi chú, kind, title; kho tệp: chỉ kho).
   * Không đưa `id` của kho tệp vào vì nơi gọi sinh id mới mỗi lần gửi, còn phiên tiếp tục giữ id đã khai lúc tạo (kết quả trả về
   * mang id đó). Chỉ tệp chọn từ ổ đĩa (File có lastModified) mới nhớ được; Blob dựng từ dữ liệu (khôi phục sao lưu) thì không: null.
   */
  function fingerprint(file, o) {
    if (typeof file.lastModified !== 'number' || !Number.isFinite(file.lastModified)) return null;
    return JSON.stringify(o.target === 'inbox'
      ? ['inbox', o.name, file.size, file.lastModified, o.date || '', o.note || '', o.kind || '', o.title || '']
      : ['files', o.name, file.size, file.lastModified]);
  }
  /** Các phiên đã nhớ [{ fp, id, at }] còn hạn. localStorage hỏng, bị chặn hay chứa chữ lạ thì rỗng: không bao giờ ném lỗi. */
  function savedList() {
    try {
      const list = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
      const now = Date.now();
      return Array.isArray(list) ? list.filter((e) => e && typeof e.fp === 'string' && /^[0-9a-f]{32}$/.test(e.id) && Number.isFinite(e.at) && now - e.at < SAVED_TTL) : [];
    } catch { return []; }
  }
  function saveList(list) {
    try { localStorage.setItem(SAVED_KEY, JSON.stringify(list.slice(-SAVED_MAX))); } catch { /* đầy, bị chặn (cửa sổ riêng tư): không nhớ được, việc gửi vẫn chạy */ }
  }
  const savedFor = (fp) => savedList().find((e) => e.fp === fp) || null;
  /** Nhớ (hoặc làm mới giờ của) phiên `id` cho dấu vân tay `fp`: gọi sau mỗi khúc nhận được, để hạn 24 giờ tính từ lần tiến cuối. */
  const remember = (fp, id) => saveList([...savedList().filter((e) => e.fp !== fp), { fp, id, at: Date.now() }]);
  const forget = (fp) => saveList(savedList().filter((e) => e.fp !== fp));

  /** Tệp nhỏ: một yêu cầu tới PUT /api/files/<id> hoặc POST /api/inbox (như trước đây). */
  async function single(file, o, progress) {
    const type = o.type || 'application/octet-stream';
    const headers = { ...W, 'Content-Type': type };
    let method = 'PUT';
    let url;
    if (o.target === 'inbox') {
      method = 'POST';
      url = `/api/inbox?${new URLSearchParams({ date: o.date || '', name: o.name || 'tep', note: o.note || '', ...(o.kind ? { kind: o.kind } : {}), ...(o.title ? { title: o.title } : {}) })}`;
    } else {
      url = `/api/files/${encodeURIComponent(o.id || TA.util.uid('file'))}`;
      headers['X-File-Name'] = encodeURIComponent(o.name || 'tep');
      headers['X-Added-At'] = o.addedAt || new Date().toISOString();
    }
    const r = await requestWithReauth(method, url, { body: file, headers, signal: o.signal, onProgress: progress });
    if (r.status < 200 || r.status >= 300) throw httpError(r);
    progress(file.size);
    return r.body;
  }

  /** Tệp lớn: phiên chia khúc (POST → PATCH… → finish), tiếp tục sau một lỗi mạng mỗi khúc và sau khi tải lại trang (phiên đã nhớ). */
  async function chunked(file, o, progress) {
    const total = file.size;
    const signal = o.signal;
    const fp = fingerprint(file, o);
    const saved = fp ? savedFor(fp) : null;
    let sid = saved ? saved.id : null; // phiên đang dùng: đã nhớ từ lần gửi trước, hoặc vừa tạo
    let at = sid ? `/api/upload/${sid}` : null;
    let offset = 0;
    let retried = false; // khúc hiện tại đã thử lại sau lỗi mạng chưa
    let conflicts = 0;
    let waited = 0;
    try {
      if (saved) {
        // Lần gửi trước còn dở (tải lại trang, đóng trình duyệt, đứt mạng lâu): hỏi máy chủ đã nhận tới đâu rồi gửi tiếp từ đó
        const hd = await requestWithReauth('HEAD', at, { headers: W, signal });
        if (hd.status === 200 && num(hd.header('Upload-Length'), -1) === total) {
          offset = Math.min(num(hd.header('Upload-Offset'), 0), total);
          if (offset > 0) {
            progress(offset);
            if (typeof o.onResume === 'function') { try { o.onResume(offset, total); } catch (err) { console.error(err); } }
          }
        } else if (hd.status === 200 || hd.status === 404) {
          // 404: hết hạn 24 giờ, đã xong hoặc đã bị dọn; 200 mà cỡ khác: không phải tệp này. Gửi lại từ đầu (phiên cũ, nếu còn, máy chủ tự dọn)
          forget(fp);
          sid = at = null;
        } else {
          // 401 (máy chủ vừa khởi động lại) hay lỗi khác: không biết phiên còn không, giữ phiên đã nhớ cho lần sau
          const e = httpError(hd, 'không tiếp tục được');
          e.keepSaved = true;
          throw e;
        }
      }
      if (!at) {
        const meta = { name: o.name || 'tep', size: total, type: o.type || 'application/octet-stream', target: o.target };
        if (o.target === 'inbox') { if (o.date) meta.date = o.date; meta.note = o.note || ''; if (o.kind) meta.kind = o.kind; if (o.title) meta.title = o.title; }
        else { meta.id = o.id || TA.util.uid('file'); meta.addedAt = o.addedAt || new Date().toISOString(); }
        const c = await requestWithReauth('POST', '/api/upload', { body: JSON.stringify(meta), headers: { ...W, 'Content-Type': 'application/json' }, signal });
        if (c.status !== 201 || !c.body || !c.body.id) throw httpError(c, 'không tạo được phiên tải lên');
        sid = c.body.id;
        at = c.header('Location') || `/api/upload/${sid}`;
        offset = num(c.body.offset, 0);
        if (fp) remember(fp, sid);
      }
      while (offset < total) {
        const from = offset;
        let r;
        try {
          r = await requestWithReauth('PATCH', at, {
            body: file.slice(from, Math.min(from + CHUNK, total)), signal, onProgress: (n) => progress(from + n),
            headers: { ...W, 'Upload-Offset': String(from), 'Content-Type': 'application/offset+octet-stream' },
          });
        } catch (err) {
          if (!err.network || retried) throw err;
          retried = true;
          await sleep(RESUME_DELAY, signal);
          const hd = await requestWithReauth('HEAD', at, { headers: W, signal });
          if (hd.status !== 200) throw httpError(hd, 'không tiếp tục được');
          offset = num(hd.header('Upload-Offset'), from);
          progress(offset);
          continue;
        }
        if (r.status === 204) {
          offset = num(r.header('Upload-Offset'), Math.min(from + CHUNK, total));
          retried = false;
          conflicts = 0;
          progress(offset);
          if (fp) remember(fp, sid);
        } else if (r.status === 409 && ++conflicts <= 5) {
          // Máy chủ đã nhận tới chỗ khác (khúc trước đứt giữa chừng) hoặc khúc cũ còn đang ghi: theo offset của máy chủ
          offset = num(r.header('Upload-Offset'), from);
          await sleep(300, signal);
        } else if (r.status === 503 && waited < BUSY_WAIT_MAX) {
          const ms = Math.min(30000, Math.max(1000, num(r.header('Retry-After'), 2) * 1000));
          waited += ms;
          await sleep(ms, signal);
        } else {
          throw httpError(r);
        }
      }
      const f = await requestWithReauth('POST', `${at}/finish`, { headers: W, signal });
      if (f.status !== 200) throw httpError(f, 'không hoàn tất được');
      progress(total);
      if (fp) forget(fp);
      return f.body;
    } catch (err) {
      // Huỷ hoặc bị máy chủ từ chối: bỏ phiên (không chờ) và quên. Mất kết nối hoặc 401: máy chủ giữ phiên dở 24 giờ, giữ lại để tiếp tục.
      if (!err.network && !err.keepSaved && err.status !== 401) {
        if (fp) forget(fp);
        if (at) request('DELETE', at, { headers: W }).catch(() => {});
      }
      throw err;
    }
  }

  async function send(file, opts = {}) {
    if (!available()) throw new Error('Chỉ gửi tệp được khi mở Nhịp bằng biểu tượng Nhịp TOEIC (máy chủ cục bộ)');
    if (!file || typeof file.size !== 'number') throw new Error('Không có tệp để gửi');
    const o = { ...opts, target: opts.target === 'inbox' ? 'inbox' : 'files', name: String(opts.name || file.name || ''), type: String(opts.type || file.type || '') };
    if (o.signal && o.signal.aborted) throw abortError();
    const limit = limitFor(o.name, o.type);
    if (file.size > limit) {
      const e = new Error(`"${o.name || 'tệp'}" lớn hơn ${sizeText(limit)} (âm thanh, video tối đa ${sizeText(LIMITS.media)}, tệp khác ${sizeText(LIMITS.file)})`);
      e.status = 413;
      throw e;
    }
    const total = file.size;
    const progress = (n) => {
      if (typeof o.onProgress !== 'function') return;
      try { o.onProgress(Math.max(0, Math.min(n, total)), total); } catch (err) { console.error(err); }
    };
    progress(0);
    return total <= CHUNK ? single(file, o, progress) : chunked(file, o, progress);
  }

  TA.upload = { send, available, limitFor, isMedia, sizeText, LIMITS, CHUNK };
})(window.TA);
