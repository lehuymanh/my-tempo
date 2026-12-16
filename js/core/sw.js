/**
 * Khách API Nói & Viết (Speaking & Writing): gọi bộ máy Python qua máy chủ Nhịp (/api/sw/* và /api/sw-status).
 * Chỉ bật khi trang có <meta name="nhip-server"> (mở bằng Nhip.cmd); mở qua file:// sẽ báo trạng thái offline.
 */
(function (TA) {
  'use strict';

  const OFFLINE_MSG = 'Mở bằng biểu tượng Nhịp TOEIC để dùng Nói & Viết.';
  const NETWORK_MSG = 'Không kết nối được với máy chủ Nhịp (Nhịp đã tắt?). Bấm biểu tượng Nhịp TOEIC để mở lại.';
  const INVALID_JSON_MSG = 'Phản hồi từ bộ máy Nói & Viết không hợp lệ.';
  const INVALID_PATH_MSG = 'Đường dẫn API Nói & Viết không hợp lệ.';
  const AUTH_MSG = 'Phiên làm việc đã hết hạn hoặc máy chủ Nhịp vừa khởi động lại. Hãy tải lại trang (F5).';

  const FORBIDDEN_HEADERS = new Set(['x-engine-key', 'cookie', 'origin', 'referer', 'host']);

  const STD_ERRORS = {
    'not found': 'Không tìm thấy dữ liệu yêu cầu.',
    'method not allowed': 'Phương thức không được hỗ trợ.',
    'internal server error': 'Lỗi nội bộ của bộ máy Nói & Viết.',
    'unprocessable entity': 'Dữ liệu gửi lên chưa hợp lệ.',
    'bad request': 'Yêu cầu không hợp lệ.',
    'forbidden': 'Yêu cầu bị từ chối.',
    'unauthorized': AUTH_MSG,
  };

  const PAYLOAD_TOO_LARGE_EN = new Set(['payload too large', 'request entity too large']);

  const enabled = !!(typeof document !== 'undefined' && document && document.querySelector && document.querySelector('meta[name="nhip-server"]'));

  function makeError(message, { status = 0, code = 'error', errors = [], engine = null } = {}) {
    const err = new Error(message);
    err.status = status;
    err.code = code;
    err.userMessage = message;
    err.errors = Array.isArray(errors) ? errors : [];
    err.engine = engine || null;
    return err;
  }

  function translateStd(s) {
    const trimmed = String(s || '').trim();
    if (!trimmed) return '';
    const mapped = STD_ERRORS[trimmed.toLowerCase()];
    return mapped || trimmed;
  }

  /**
   * Dựng đường dẫn tới /api/sw/* từ đường dẫn tương đối và query object.
   * Từ chối URL tuyệt đối, giao thức, ký tự điều khiển và path traversal (kể cả đã mã hoá phần trăm).
   */
  function buildUrl(path, query) {
    if (typeof path !== 'string' || !path || !path.trim()) {
      throw new TypeError(INVALID_PATH_MSG);
    }
    if (
      /^\s*(https?:|\/\/)/i.test(path) ||
      /[\x00-\x1f\x7f\\#]/.test(path)
    ) {
      throw new TypeError(INVALID_PATH_MSG);
    }
    const qIdx = path.indexOf('?');
    const pathPart = qIdx >= 0 ? path.slice(0, qIdx) : path;
    if (
      /%25/i.test(pathPart) ||
      /(?:\.|%2e)(?:\.|%2e)/i.test(pathPart) ||
      /%2f|%5c|%00/i.test(pathPart)
    ) {
      throw new TypeError(INVALID_PATH_MSG);
    }
    let url = '/api/sw' + (path === '/' ? '' : '/' + path.replace(/^\/+/, ''));
    if (query && typeof query === 'object') {
      const sp = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) {
        if (v === undefined || v === null) continue;
        if (Array.isArray(v)) {
          for (const item of v) {
            if (item !== undefined && item !== null) sp.append(k, String(item));
          }
        } else {
          sp.append(k, String(v));
        }
      }
      const qs = sp.toString();
      if (qs) url += (url.includes('?') ? '&' : '?') + qs;
    }
    let parsed;
    try {
      parsed = new URL(url, 'http://localhost');
    } catch {
      throw new TypeError(INVALID_PATH_MSG);
    }
    if (
      parsed.origin !== 'http://localhost' ||
      (parsed.pathname !== '/api/sw' && !parsed.pathname.startsWith('/api/sw/')) ||
      parsed.pathname.split('/').includes('..')
    ) {
      throw new TypeError(INVALID_PATH_MSG);
    }
    return url;
  }

  /**
   * Đổi mã HTTP và phản hồi lỗi JSON của máy chủ / bộ máy Python sang thông điệp tiếng Việt.
   */
  function translateError(status, payload) {
    const codeNum = Number(status) || 0;
    const obj = payload && typeof payload === 'object' ? payload : null;
    const engine = obj && obj.engine && typeof obj.engine === 'object' ? obj.engine : null;
    let errors = [];
    let message = '';

    if (codeNum === 401) {
      message = AUTH_MSG;
    } else if (codeNum === 403) {
      message = 'Yêu cầu bị từ chối (403). Hãy tải lại trang từ Nhịp.';
    } else if (codeNum === 503) {
      const st = engine && engine.state;
      if (st === 'starting') {
        message = 'Bộ máy Nói & Viết đang khởi động, vui lòng chờ giây lát.';
      } else if (st === 'missing') {
        message = 'Chưa cài bộ máy Nói & Viết (engine/.venv).';
      } else if (st === 'error') {
        message = (engine && engine.message) || (obj && obj.error) || 'Bộ máy Nói & Viết gặp lỗi. Hãy mở lại Nhịp.';
      } else {
        // Bộ máy (FastAPI) tự trả 503 kèm lời báo trong "detail" (vd. chưa cài trình tải YouTube): hiện đúng lời đó
        message = (obj && obj.error) || (obj && typeof obj.detail === 'string' && obj.detail.trim()) || 'Bộ máy Nói & Viết chưa sẵn sàng.';
      }
    } else if (codeNum === 502) {
      message = 'Bộ máy Nói & Viết không trả lời. Hãy thử lại hoặc mở lại Nhịp.';
    } else if (codeNum === 413) {
      const candidate = obj && (
        (typeof obj.message === 'string' && obj.message.trim()) ||
        (typeof obj.detail === 'string' && obj.detail.trim()) ||
        (obj.detail && typeof obj.detail === 'object' && typeof obj.detail.message === 'string' && obj.detail.message.trim()) ||
        (typeof obj.error === 'string' && obj.error.trim()) ||
        ''
      );
      message = candidate && !PAYLOAD_TOO_LARGE_EN.has(candidate.toLowerCase()) ? candidate : 'Tệp gửi lên quá lớn.';
    } else {
      if (obj) {
        if (Array.isArray(obj.detail)) {
          message = 'Dữ liệu gửi lên chưa hợp lệ.';
          errors = obj.detail.map((x) => String(x && typeof x === 'object' && x.msg != null ? x.msg : x));
        } else if (obj.detail && typeof obj.detail === 'object') {
          message = translateStd(obj.detail.message || '');
          if (Array.isArray(obj.detail.errors)) {
            errors = obj.detail.errors.map((x) => String(x && typeof x === 'object' && x.msg != null ? x.msg : x));
          }
        } else if (typeof obj.detail === 'string' && obj.detail.trim()) {
          message = translateStd(obj.detail);
        } else if (typeof obj.error === 'string' && obj.error.trim()) {
          message = translateStd(obj.error);
        } else if (typeof obj.message === 'string' && obj.message.trim()) {
          message = translateStd(obj.message);
        }
      }
      if (!message) {
        if (codeNum === 400) message = 'Yêu cầu không hợp lệ.';
        else if (codeNum === 404) message = 'Không tìm thấy dữ liệu yêu cầu.';
        else if (codeNum === 409) message = 'Dữ liệu bị xung đột, vui lòng thử lại.';
        else if (codeNum === 422) message = 'Dữ liệu gửi lên chưa hợp lệ.';
        else if (codeNum === 500) message = 'Lỗi nội bộ của bộ máy Nói & Viết.';
        else message = 'Bộ máy Nói & Viết báo lỗi (HTTP ' + codeNum + ').';
      }
    }

    return { message, errors, engine, status: codeNum };
  }

  function sanitizeHeaders(input) {
    const out = {};
    if (!input) return out;
    const entries = typeof Headers !== 'undefined' && input instanceof Headers
      ? [...input.entries()]
      : Object.entries(input);
    for (const [k, v] of entries) {
      if (v === undefined || v === null) continue;
      if (FORBIDDEN_HEADERS.has(String(k).toLowerCase())) continue;
      out[k] = String(v);
    }
    return out;
  }

  function isRawBody(body) {
    if (typeof FormData !== 'undefined' && body instanceof FormData) return true;
    if (typeof Blob !== 'undefined' && body instanceof Blob) return true;
    if (typeof ArrayBuffer !== 'undefined' && (body instanceof ArrayBuffer || ArrayBuffer.isView(body))) return true;
    return false;
  }

  async function readErrorPayload(res) {
    try {
      const text = await res.text();
      if (!text) return null;
      try { return JSON.parse(text); } catch { return null; }
    } catch {
      return null;
    }
  }

  async function request(method, path, body, opts = {}, _retried = false) {
    if (!enabled) {
      throw makeError(OFFLINE_MSG, { status: 0, code: 'offline' });
    }
    const m = String(method || 'GET').toUpperCase();
    const url = buildUrl(path, opts.query);
    const headers = sanitizeHeaders(opts.headers);

    if (m !== 'GET' && m !== 'HEAD') {
      for (const k of Object.keys(headers)) {
        if (k.toLowerCase() === 'x-nhip') delete headers[k];
      }
      headers['X-Nhip'] = '1';
    }

    const fetchOpts = {
      method: m,
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
    };
    if (opts.signal) fetchOpts.signal = opts.signal;
    if (opts.keepalive) fetchOpts.keepalive = true;

    if (body !== undefined && body !== null && m !== 'GET' && m !== 'HEAD') {
      if (isRawBody(body)) {
        fetchOpts.body = body;
      } else {
        for (const k of Object.keys(headers)) {
          if (k.toLowerCase() === 'content-type') delete headers[k];
        }
        headers['Content-Type'] = 'application/json';
        fetchOpts.body = JSON.stringify(body);
      }
    }

    let res;
    try {
      res = await fetch(url, fetchOpts);
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      throw makeError(NETWORK_MSG, { status: 0, code: 'network' });
    }

    if (res.status === 401 && !_retried && TA.remote && typeof TA.remote.reauth === 'function' && await TA.remote.reauth()) {
      return request(method, path, body, opts, true);
    }

    if (!res.ok) {
      const payload = await readErrorPayload(res);
      const t = translateError(res.status, payload);
      throw makeError(t.message, {
        status: t.status,
        code: (t.engine && t.engine.state) || ('http_' + t.status),
        errors: t.errors,
        engine: t.engine,
      });
    }

    if (res.status === 204) return null;
    const text = await res.text();
    if (!text || !text.trim()) return null;
    try {
      return JSON.parse(text);
    } catch {
      throw makeError(INVALID_JSON_MSG, { status: res.status, code: 'invalid_json' });
    }
  }

  const api = {
    get: (path, opts) => request('GET', path, undefined, opts),
    post: (path, body, opts) => request('POST', path, body, opts),
    put: (path, body, opts) => request('PUT', path, body, opts),
    del: (path, opts) => request('DELETE', path, undefined, opts),
    request,
    url: buildUrl,
  };

  async function status(opts = {}, _retried = false) {
    if (!enabled) {
      return { state: 'offline', message: OFFLINE_MSG, version: '' };
    }
    const fetchOpts = { credentials: 'same-origin', cache: 'no-store' };
    if (opts && opts.signal) fetchOpts.signal = opts.signal;

    let res;
    try {
      res = await fetch('/api/sw-status', fetchOpts);
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      throw makeError(NETWORK_MSG, { status: 0, code: 'network' });
    }

    if (res.status === 401 && !_retried && TA.remote && typeof TA.remote.reauth === 'function' && await TA.remote.reauth()) {
      return status(opts, true);
    }

    if (!res.ok) {
      const payload = await readErrorPayload(res);
      const t = translateError(res.status, payload);
      throw makeError(t.message, {
        status: t.status,
        code: (t.engine && t.engine.state) || ('http_' + t.status),
        errors: t.errors,
        engine: t.engine,
      });
    }

    let data;
    try {
      if (typeof res.text === 'function') {
        const text = await res.text();
        data = text && text.trim() ? JSON.parse(text) : {};
      } else {
        data = await res.json();
      }
    } catch {
      throw makeError(INVALID_JSON_MSG, { status: res.status, code: 'invalid_json' });
    }

    return {
      state: (data && data.state) || 'error',
      message: String((data && data.message) || ''),
      version: String((data && data.version) || ''),
    };
  }

  async function restart(opts = {}, _retried = false) {
    if (!enabled) {
      throw makeError(OFFLINE_MSG, { status: 0, code: 'offline' });
    }
    const fetchOpts = {
      method: 'POST',
      headers: { 'X-Nhip': '1' },
      credentials: 'same-origin',
      cache: 'no-store',
    };
    if (opts && opts.signal) fetchOpts.signal = opts.signal;

    let res;
    try {
      res = await fetch('/api/sw-restart', fetchOpts);
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      throw makeError(NETWORK_MSG, { status: 0, code: 'network' });
    }

    if (res.status === 401 && !_retried && TA.remote && typeof TA.remote.reauth === 'function' && await TA.remote.reauth()) {
      return restart(opts, true);
    }

    if (!res.ok) {
      const payload = await readErrorPayload(res);
      const t = translateError(res.status, payload);
      throw makeError(t.message, {
        status: t.status,
        code: (t.engine && t.engine.state) || ('http_' + t.status),
        errors: t.errors,
        engine: t.engine,
      });
    }

    let data;
    try {
      if (typeof res.text === 'function') {
        const text = await res.text();
        data = text && text.trim() ? JSON.parse(text) : {};
      } else {
        data = await res.json();
      }
    } catch {
      throw makeError(INVALID_JSON_MSG, { status: res.status, code: 'invalid_json' });
    }

    return {
      ok: Boolean(data && data.ok !== false),
      state: (data && data.state) || 'error',
      message: String((data && data.message) || ''),
      version: String((data && data.version) || ''),
    };
  }

  async function ttsSpeak(payload, opts = {}, _retried = false) {
    if (!enabled) {
      throw makeError(OFFLINE_MSG, { status: 0, code: 'offline' });
    }
    const fetchOpts = {
      method: 'POST',
      headers: { 'X-Nhip': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
      credentials: 'same-origin',
      cache: 'no-store',
    };
    if (opts && opts.signal) fetchOpts.signal = opts.signal;

    let res;
    try {
      res = await fetch(buildUrl('/tts'), fetchOpts);
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      throw makeError(NETWORK_MSG, { status: 0, code: 'network' });
    }

    if (res.status === 401 && !_retried && TA.remote && typeof TA.remote.reauth === 'function' && await TA.remote.reauth()) {
      return ttsSpeak(payload, opts, true);
    }

    if (!res.ok) {
      const errPayload = await readErrorPayload(res);
      const t = translateError(res.status, errPayload);
      throw makeError(t.message, {
        status: t.status,
        code: (t.engine && t.engine.state) || ('http_' + t.status),
        errors: t.errors,
        engine: t.engine,
      });
    }

    return res.blob();
  }

  const ttsStatus = (opts) => api.get('/tts/status', opts);
  const ttsDownload = (variant = 'fp16', opts) => api.post('/tts/download', { variant }, opts);
  const ttsCancel = (opts) => api.post('/tts/download/cancel', {}, opts);
  const ttsWarmup = (body = {}, opts) => api.post('/tts/warmup', body, opts);
  const ttsDeleteModel = (opts) => api.del('/tts/model', opts);

  TA.sw = Object.assign(TA.sw || {}, {
    enabled,
    buildUrl,
    translateError,
    api,
    status,
    restart,
    ttsStatus,
    ttsDownload,
    ttsCancel,
    ttsWarmup,
    ttsDeleteModel,
    ttsSpeak,
  });
})(window.TA);
