// Thin wrapper around the local REST API.
async function request(method, url, body, isForm = false, extra = {}) {
  // `extra.keepalive` lets a request finish while the page is being left (deferred deletes).
  const options = { method, headers: {}, ...extra };
  if (body !== undefined) {
    if (isForm) {
      options.body = body;
    } else {
      options.headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(body);
    }
  }
  const res = await fetch(url, options);
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const detail = data && data.detail;
    const err = new Error(
      typeof detail === "string" ? detail : (detail && detail.message) || `HTTP ${res.status}`,
    );
    err.status = res.status;
    err.errors = detail && detail.errors ? detail.errors : [];
    throw err;
  }
  return data;
}

const q = (params) => new URLSearchParams(params).toString();

export const api = {
  config: () => request("GET", "/api/config"),
  exams: () => request("GET", "/api/exams"),
  examBoard: (id) => request("GET", `/api/exam/board?${q({ id })}`),
  exam: (id) => request("GET", `/api/exam?${q({ id })}`),
  renameExam: (id, title) => request("POST", `/api/exam/rename?${q({ id })}`, { title }),
  deleteExam: (id) => request("DELETE", `/api/exam?${q({ id })}`),
  restoreExam: (token) => request("POST", "/api/exam/restore", { token }),
  mediaUrl: (id, name) => `/api/exam/media?${q({ id, name })}`,
  videoUrl: (id) => `/api/exam/video?${q({ id })}`,
  examLoudness: (id) => request("GET", `/api/exam/loudness?${q({ id })}`),
  timing: (id) => request("GET", `/api/exam/timing?${q({ id })}`),
  saveTiming: (id, data) => request("PUT", `/api/exam/timing?${q({ id })}`, data),
  saveFrame: async (id, qn, blob) => {
    const res = await fetch(`/api/exam/frame?${q({ id, q: qn })}`, { method: "POST", body: blob, headers: { "Content-Type": "image/png" } });
    const data = await res.json();
    if (!res.ok) throw new Error(typeof data.detail === "string" ? data.detail : `HTTP ${res.status}`);
    return data;
  },
  frameUrl: (id, qn) => `/api/exam/frame?${q({ id, q: qn })}&t=${Date.now()}`,
  transcribe: (id, segments) => request("POST", `/api/exam/transcribe?${q({ id })}`, { segments }),
  exportPack: (id) => request("POST", `/api/exam/export?${q({ id })}`),
  suggestMarks: (id) => request("POST", `/api/exam/suggest-marks?${q({ id })}`),
  splitExam: (id, items) => request("POST", `/api/exam/split?${q({ id })}`, { items }),
  splitJob: (jobId) => request("GET", `/api/exam/split/${encodeURIComponent(jobId)}`),
  sessions: () => request("GET", "/api/sessions"),
  session: (sid) => request("GET", `/api/sessions/${encodeURIComponent(sid)}`),
  sessionExam: (sid) => request("GET", `/api/sessions/${encodeURIComponent(sid)}/exam`),
  createSession: (examId, questions = null) => request("POST", "/api/sessions", { exam_id: examId, questions }),
  uploadItem: (sid, qn, mainBlob, tailBlob, meta) => {
    const form = new FormData();
    form.append("main", mainBlob, `q${qn}.wav`);
    if (tailBlob) form.append("tail", tailBlob, `q${qn}_tail.wav`);
    form.append("meta", JSON.stringify(meta));
    return request("POST", `/api/sessions/${encodeURIComponent(sid)}/items/${qn}`, form, true);
  },
  finish: (sid) => request("POST", `/api/sessions/${encodeURIComponent(sid)}/finish`),
  audioUrl: (sid, qn, tail = false) =>
    `/api/sessions/${encodeURIComponent(sid)}/audio/${qn}${tail ? "?tail=true" : ""}`,
  analysis: (sid) => request("GET", `/api/sessions/${encodeURIComponent(sid)}/analysis`),
  grades: (sid) => request("GET", `/api/sessions/${encodeURIComponent(sid)}/grades`),
  phoneFeedback: (sid) => request("GET", `/api/sessions/${encodeURIComponent(sid)}/phone-feedback`),
  markPhoneCorrect: (sid, body) =>
    request("PUT", `/api/sessions/${encodeURIComponent(sid)}/phone-feedback`, body),
  unmarkPhone: (sid, qn, start, phone) =>
    request("DELETE", `/api/sessions/${encodeURIComponent(sid)}/phone-feedback?${q({ q: qn, start, phone })}`),
  analyze: (sid, qn) =>
    request("POST", `/api/sessions/${encodeURIComponent(sid)}/analyze${qn ? `?q=${qn}` : ""}`),
  deleteSession: (sid, { keepalive = false } = {}) =>
    request("DELETE", `/api/sessions/${encodeURIComponent(sid)}`, undefined, false, { keepalive }),
  // TOEIC Writing (docs/PLAN_WRITING.md)
  writingSessions: () => request("GET", "/api/writing/sessions"),
  writingSession: (sid) => request("GET", `/api/writing/sessions/${encodeURIComponent(sid)}`),
  createWritingSession: (examId, questions = null) => request("POST", "/api/writing/sessions", { exam_id: examId, questions }),
  saveWritingAnswer: (sid, qn, answer, activeS, { keepalive = false } = {}) =>
    request("PUT", `/api/writing/sessions/${encodeURIComponent(sid)}/answers/${qn}`, { answer, active_s: activeS }, false, { keepalive }),
  finishWriting: (sid) => request("POST", `/api/writing/sessions/${encodeURIComponent(sid)}/finish`),
  deleteWritingSession: (sid, { keepalive = false } = {}) =>
    request("DELETE", `/api/writing/sessions/${encodeURIComponent(sid)}`, undefined, false, { keepalive }),
  importWriting: (form) => request("POST", "/api/writing/import", form, true),
  writingDraft: (id) => request("GET", `/api/writing/draft?${q({ id })}`),
  saveWritingDraft: (id, data) => request("PUT", `/api/writing/draft?${q({ id })}`, data),
  saveWritingPicture: async (id, qn, blob) => {
    const res = await fetch(`/api/writing/draft/picture?${q({ id, q: qn })}`, { method: "PUT", body: blob, headers: { "Content-Type": "image/png" } });
    const data = await res.json();
    if (!res.ok) throw new Error(typeof data.detail === "string" ? data.detail : `HTTP ${res.status}`);
    return data;
  },
  writingSourceUrl: (id, name) => `/api/writing/source?${q({ id, name })}`,
  writingMediaUrl: (sid, name) =>
    `/api/writing/sessions/${encodeURIComponent(sid)}/media/${encodeURIComponent(name)}`,
  // Phase 2b: video import
  videoCapabilities: () => request("GET", "/api/videos/capabilities"),
  importYoutube: (url, quality, cookiesFromBrowser, writing = false) =>
    request("POST", "/api/videos/import-youtube", { url, quality, cookies_from_browser: cookiesFromBrowser || null, writing }),
  videoJob: (jobId) => request("GET", `/api/videos/jobs/${encodeURIComponent(jobId)}`),
  cancelVideoJob: (jobId) => request("DELETE", `/api/videos/jobs/${encodeURIComponent(jobId)}`),
  // Packaging: register the MCP server in Claude Desktop
  claudeDesktop: () => request("GET", "/api/claude-desktop"),
  connectClaudeDesktop: () => request("POST", "/api/claude-desktop/connect"),
  setup: () => request("GET", "/api/setup"),
  openFolder: (key) => request("POST", "/api/setup/open", { key }),
  claudeApi: () => request("GET", "/api/claude-api"),
  saveClaudeApiKey: (key) => request("PUT", "/api/claude-api/key", { key }),
  deleteClaudeApiKey: () => request("DELETE", "/api/claude-api/key"),
  claudeApiGrade: (kind, sid, model) => request("POST", "/api/claude-api/grade", { kind, session_id: sid, model }),
  claudeApiJob: (jobId) => request("GET", `/api/claude-api/jobs/${encodeURIComponent(jobId)}`),
  claudeCode: () => request("GET", "/api/claude-code"),
  claudeCodeGrade: (kind, sid) => request("POST", "/api/claude-code/grade", { kind, session_id: sid }),
  claudeCodeJob: (jobId) => request("GET", `/api/claude-code/jobs/${encodeURIComponent(jobId)}`),
  claudeCodeStop: (jobId) => request("POST", `/api/claude-code/jobs/${encodeURIComponent(jobId)}/stop`),
};

/**
 * Upload a video file as a raw body with progress (XMLHttpRequest: fetch cannot report upload
 * progress). Returns { promise, abort }. The promise rejects with Error (err.aborted = true when
 * the user cancelled). `onProgress(loaded, total)` fires while bytes are sent; `onSent()` fires
 * once the whole body is sent and the server is still checking the video.
 */
export function uploadVideo(file, { onProgress, onSent } = {}) {
  const xhr = new XMLHttpRequest();
  const promise = new Promise((resolve, reject) => {
    xhr.open("POST", `/api/videos/upload?filename=${encodeURIComponent(file.name)}`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (onProgress && e.lengthComputable) onProgress(e.loaded, e.total);
    };
    xhr.upload.onload = () => {
      if (onSent) onSent();
    };
    xhr.onload = () => {
      let data = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && data) return resolve(data);
      const detail = data && data.detail;
      const err = new Error(typeof detail === "string" ? detail : `Máy chủ trả lỗi (HTTP ${xhr.status}).`);
      err.status = xhr.status;
      reject(err);
    };
    xhr.onerror = () => reject(new Error("Không gửi được file lên app. Kiểm tra app còn đang chạy rồi thử lại."));
    xhr.onabort = () => {
      const err = new Error("Đã hủy.");
      err.aborted = true;
      reject(err);
    };
    xhr.send(file);
  });
  return { promise, abort: () => xhr.abort() };
}
