// Thin wrapper around the local REST API.
async function request(method, url, body, isForm = false) {
  const options = { method, headers: {} };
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
  exam: (id) => request("GET", `/api/exam?${q({ id })}`),
  mediaUrl: (id, name) => `/api/exam/media?${q({ id, name })}`,
  videoUrl: (id) => `/api/exam/video?${q({ id })}`,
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
  sessions: () => request("GET", "/api/sessions"),
  session: (sid) => request("GET", `/api/sessions/${encodeURIComponent(sid)}`),
  sessionExam: (sid) => request("GET", `/api/sessions/${encodeURIComponent(sid)}/exam`),
  createSession: (examId) => request("POST", "/api/sessions", { exam_id: examId }),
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
  analyze: (sid, qn) =>
    request("POST", `/api/sessions/${encodeURIComponent(sid)}/analyze${qn ? `?q=${qn}` : ""}`),
  deleteSession: (sid) => request("DELETE", `/api/sessions/${encodeURIComponent(sid)}`),
};
