// Marker screen: build <video>.timing.json with keyboard shortcuts.
import { api } from "./api.js";
import { $, el, fmtNum, TASK_LABELS } from "./ui.js";
import { contentRect, countdownPlan, placeOverVideo } from "./video-tools.js";

const examId = new URLSearchParams(location.search).get("exam");
const video = $("#video");
const KEY_TO_Q = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 0: 10, "-": 11 };
const KINDS = {
  play: { label: "Đoạn đề", css: "" },
  sample_answer: { label: "Trả lời mẫu", css: "sample" },
  teacher_review: { label: "Giáo viên chữa", css: "teacher" },
};

let structure;
let currentQ = 1;
let timerMask = null;
const pending = {}; // kind -> start time
const items = {};

const round = (t) => Math.round(t * 100) / 100;
const fmt = (t) => {
  const m = Math.floor(t / 60);
  const s = (t - m * 60).toFixed(1).padStart(4, "0");
  return `${m}:${s}`;
};

function blankItem(q) {
  const spec = structure.questions[String(q)];
  return {
    q,
    task: spec.task,
    play: [],
    sample_answer: [],
    teacher_review: [],
    prep_s: spec.prep_s,
    resp_s: spec.resp_s,
    text: {},
  };
}

function selectQ(q) {
  currentQ = q;
  for (const k of Object.keys(pending)) delete pending[k];
  render();
}

function mark(kind, isEnd) {
  const t = round(video.currentTime);
  if (!isEnd) {
    pending[kind] = t;
  } else {
    const start = pending[kind];
    if (start === undefined) {
      message(`Chưa có mốc bắt đầu cho "${KINDS[kind].label}".`, "warn");
      return;
    }
    if (t <= start) {
      message("Mốc kết thúc phải sau mốc bắt đầu.", "warn");
      return;
    }
    items[currentQ][kind].push([start, t]);
    items[currentQ][kind].sort((a, b) => a[0] - b[0]);
    delete pending[kind];
  }
  render();
}

/** P / R: the countdown printed in the video starts here (PLAN_PHASE_2 §12). */
function markCountdown(kind) {
  const t = round(video.currentTime);
  const item = items[currentQ];
  if (kind === "reading_video_start" && currentQ !== 8) {
    message("Phím R chỉ dùng cho câu 8 (thời gian đọc tài liệu).", "warn");
    return;
  }
  item[kind] = t;
  if (kind === "prep_video_start" && item.prep_s === 0) {
    item.prep_s = structure.questions[String(currentQ)].prep_s; // old files: switch to top-up
  }
  render();
}

function countdownInfo(item, kind, targetS, label) {
  const mark = item[kind];
  if (mark === undefined) return null;
  const play = kind === "prep_video_start" ? item.play.slice(-1) : item.play;
  const plan = countdownPlan(play, mark, targetS);
  const remove = el("button", { title: "Xóa mốc", onclick: () => { delete item[kind]; render(); } }, "✕");
  if (!plan) {
    const where = kind === "prep_video_start" ? "đoạn đề cuối" : "một đoạn đề";
    return el("p", { class: "warn prep-info" }, `${label} bắt đầu ở ${fmt(mark)} nhưng mốc này không nằm trong ${where}. `, remove);
  }
  let text;
  if (plan.cutAt !== null) {
    text = `Video có hơn ${fmtNum(targetS, 0)} s ${label.toLowerCase()} → app dừng video ở ${fmt(plan.cutAt)}. Kiểm tra lại mốc.`;
  } else if (plan.topupS > 0.05) {
    text = `Video có ${fmtNum(plan.shownS, 1)} s ${label.toLowerCase()} (chuẩn ${fmtNum(targetS, 0)} s) → app bù ${fmtNum(plan.topupS, 1)} s.`;
  } else {
    text = `Video có đủ ${fmtNum(targetS, 0)} s ${label.toLowerCase()} → app không bù.`;
  }
  return el("p", { class: plan.cutAt !== null ? "warn prep-info" : "prep-info" },
    `${label} bắt đầu ở ${fmt(mark)}. ${text} `, remove);
}

// --- timer mask drawing -------------------------------------------------------------------

function renderMask() {
  const rect = $("#mask-rect");
  rect.hidden = !timerMask;
  if (timerMask) placeOverVideo(rect, video, timerMask);
  $("#mask-status").textContent = timerMask ? "Đã có khung che đồng hồ video." : "Chưa che đồng hồ video.";
  $("#mask-clear").hidden = !timerMask;
}

function startMaskDrawing() {
  const layer = $("#mask-draw");
  layer.hidden = false;
  message("Kéo chuột vẽ khung lên chỗ đồng hồ in trong video. Bấm Esc để hủy.");
  let origin = null;
  const toUnit = (ev) => {
    const box = video.getBoundingClientRect();
    const r = contentRect(video);
    return {
      x: Math.min(1, Math.max(0, (ev.clientX - box.left - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (ev.clientY - box.top - r.top) / r.height)),
    };
  };
  const finish = () => {
    layer.hidden = true;
    layer.onpointerdown = layer.onpointermove = layer.onpointerup = null;
    document.removeEventListener("keydown", onEsc, true);
  };
  const onEsc = (ev) => {
    if (ev.key === "Escape") { finish(); renderMask(); ev.stopPropagation(); }
  };
  document.addEventListener("keydown", onEsc, true);
  layer.onpointerdown = (ev) => { origin = toUnit(ev); layer.setPointerCapture(ev.pointerId); };
  layer.onpointermove = (ev) => {
    if (!origin) return;
    const p = toUnit(ev);
    timerMask = { x: Math.min(origin.x, p.x), y: Math.min(origin.y, p.y), w: Math.abs(p.x - origin.x), h: Math.abs(p.y - origin.y) };
    renderMask();
  };
  layer.onpointerup = () => {
    if (timerMask && (timerMask.w < 0.01 || timerMask.h < 0.01)) timerMask = null;
    if (timerMask) {
      for (const k of ["x", "y", "w", "h"]) timerMask[k] = Math.round(timerMask[k] * 1000) / 1000;
    }
    finish();
    renderMask();
    message(timerMask ? "Đã vẽ khung che. Nhớ bấm Lưu." : "Khung quá nhỏ, chưa lưu.");
  };
}

// --- video -> practice material (PLAN_PHASE_2 §10) ----------------------------------------

const FRAME_QS = [3, 4, 8];

async function captureFrame() {
  if (!video.videoWidth) return message("Video chưa sẵn sàng.", "warn");
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d").drawImage(video, 0, 0);
  const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
  try {
    const { image } = await api.saveFrame(examId, currentQ, blob);
    items[currentQ].image = image;
    message(`Đã chụp ảnh cho câu ${currentQ}. Nhớ bấm Lưu.`, "ok");
    render();
  } catch (err) {
    message(err.message, "error");
  }
}

/** Prompt segments holding the spoken question (same rule as exams/video_tools.py). */
function questionSegments(item) {
  let play = item.play.map((s) => s.slice());
  if (item.reading_video_start !== undefined) {
    const idx = play.findIndex(([s, e]) => s <= item.reading_video_start && item.reading_video_start < e);
    if (idx >= 0) play = play.slice(idx + 1);
  }
  const last = play[play.length - 1];
  if (item.prep_video_start !== undefined && last && last[0] <= item.prep_video_start && item.prep_video_start < last[1]) {
    last[1] = item.prep_video_start;
  }
  return play.filter(([s, e]) => e - s > 0.05);
}

async function draftTranscript(kind) {
  const item = items[currentQ];
  const segments = kind === "sample" ? item.sample_answer : questionSegments(item);
  if (!segments.length) return message(kind === "sample" ? "Chưa đánh dấu trả lời mẫu." : "Chưa đánh dấu đoạn đề.", "warn");
  const key = kind === "sample" ? "sample_answer_text" : item.task === "read_aloud" ? "reference_text" : "question_text";
  message("Đang chép lời bằng Whisper trên máy (lần đầu có thể mất vài giây để nạp model)…");
  try {
    const { text } = await api.transcribe(examId, segments);
    item.text[key] = text;
    message(`Đã chép lời vào ô ${key}. Đây là bản nháp do máy nghe: hãy đọc và sửa lại.`, "ok");
    render();
  } catch (err) {
    message(err.message, "error");
  }
}

async function exportPack() {
  try {
    await api.saveTiming(examId, buildTiming());
    const res = await api.exportPack(examId);
    message(`Đã xuất gói đề ${res.pack_id}. Gói đề có trong danh sách đề ở trang chủ.`, "ok");
  } catch (err) {
    $("#messages").replaceChildren(el("p", { class: "error" }, err.message), ...(err.errors || []).map((e) => el("p", { class: "error" }, `• ${e}`)));
  }
}

function materialTools(item) {
  const tools = [];
  if (FRAME_QS.includes(item.q)) {
    const what = item.q === 8 ? "ảnh tài liệu (dùng cho câu 8–10)" : "ảnh tranh";
    tools.push(el("p", {},
      el("button", { onclick: captureFrame }, `Chụp khung hình đang xem làm ${what}`),
      item.image ? el("img", { class: "frame-thumb", src: api.frameUrl(examId, item.q), alt: `Ảnh câu ${item.q}` }) : null));
  }
  if (![3, 4].includes(item.q)) {
    tools.push(el("button", { onclick: () => draftTranscript("prompt") }, "Chép lời đoạn đề (nháp)"));
  }
  if (item.sample_answer.length) {
    tools.push(el("button", { onclick: () => draftTranscript("sample") }, "Chép lời trả lời mẫu"));
  }
  return el("div", { class: "actions material" }, ...tools);
}

// --- draft marks from the video's beeps (PLAN_NEXT_PHASES §1.2) ---------------------------

function applySuggestion(draft) {
  for (const d of draft.items) {
    const old = items[d.q];
    // Keep what the user made by hand that the draft does not cover: text, picture, teacher review.
    const next = { ...blankItem(d.q), text: old.text, teacher_review: old.teacher_review, sample_answer: d.sample_answer || [] };
    if (old.image) next.image = old.image;
    next.play = d.play;
    next.prep_s = d.prep_s;
    next.resp_s = d.resp_s;
    if (d.prep_video_start !== undefined) next.prep_video_start = d.prep_video_start;
    if (d.reading_video_start !== undefined) next.reading_video_start = d.reading_video_start;
    items[d.q] = next;
  }
}

function suggestionNotes(draft) {
  const lines = Object.entries(draft.notes)
    .filter(([, notes]) => notes.length)
    .map(([q, notes]) => el("li", {}, el("button", { class: "linklike", onclick: () => selectQ(Number(q)) }, `Câu ${q}`), `: ${notes.join("; ")}`));
  const tones = draft.end_beep_hz
    ? `bíp bắt đầu khoảng ${draft.beep_hz} Hz, bíp hết giờ khoảng ${draft.end_beep_hz} Hz`
    : `khoảng ${draft.beep_hz} Hz`;
  const head = draft.beep_hz
    ? `Tìm thấy ${draft.beeps_found} tiếng bíp (${tones}). Đã điền mốc cho ${draft.items.length}/11 câu.`
    : "";
  return [
    head ? el("p", { class: "small" }, head) : null,
    draft.message ? el("p", { class: draft.items.length ? "warn small" : "small" }, draft.message) : null,
    lines.length ? el("details", {}, el("summary", {}, "Ghi chú từng câu"), el("ul", { class: "small" }, ...lines)) : null,
  ].filter(Boolean); // replaceChildren() would print a null as the text "null"
}

// --- split the marked video into pictures, questions and sample answers (PLAN_SPLIT_EXAM) --

// Which text field holds the prompt of each task (picture questions have none).
const PROMPT_KEY = { read_aloud: "reference_text", describe_picture: null };

function snippet(text, n = 70) {
  if (!text) return null;
  return text.length > n ? `${text.slice(0, n)}…` : text;
}

function splitCell(value, emptyText) {
  return value ? el("td", {}, value) : el("td", { class: "muted" }, emptyText);
}

function imageCell(item) {
  if (FRAME_QS.includes(item.q)) {
    return item.image
      ? el("td", {}, el("img", { class: "split-thumb", src: api.frameUrl(examId, item.q), alt: `Ảnh câu ${item.q}` }))
      : el("td", { class: "muted" }, "chưa có");
  }
  return el("td", { class: "muted" }, item.q === 9 || item.q === 10 ? "dùng ảnh câu 8" : "–");
}

function renderSplitTable() {
  const marked = Object.values(items).filter((i) => i.play.length);
  $("#split").disabled = splitRunning || !marked.length;
  if (!marked.length) {
    $("#split-table").replaceChildren(el("p", { class: "small muted" }, "Chưa có câu nào có đoạn đề. Đánh dấu hoặc gợi ý mốc trước."));
    return;
  }
  const rows = Object.values(items).map((item) => {
    const key = item.task in PROMPT_KEY ? PROMPT_KEY[item.task] : "question_text";
    const prompt = key ? snippet(item.text[key]) : "(xem ảnh)";
    const open = () => { selectQ(item.q); $("#editor").scrollIntoView({ behavior: "smooth", block: "start" }); };
    return el("tr", { class: item.q === currentQ ? "current" : "" },
      el("th", { scope: "row" }, el("button", { class: "linklike", onclick: open }, `Câu ${item.q}`)),
      imageCell(item),
      splitCell(prompt, item.play.length ? "chưa có" : "chưa có mốc"),
      splitCell(snippet(item.text.sample_answer_text), item.sample_answer.length ? "chưa chép" : "không có"));
  });
  $("#split-table").replaceChildren(
    el("div", { class: "split-scroll" },
      el("table", { class: "results split-table" },
        el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Câu"), el("th", { scope: "col" }, "Ảnh"),
          el("th", { scope: "col" }, "Đề"), el("th", { scope: "col" }, "Trả lời mẫu"))),
        el("tbody", {}, ...rows))));
}

/** Fill only what is still empty: the user's own edits always win. */
function mergeSplit(job) {
  let filled = 0;
  for (const r of job.items) {
    const item = items[r.q];
    if (!item) continue;
    if (r.image && !item.image) { item.image = r.image; filled++; }
    for (const [key, value] of Object.entries(r.text || {})) {
      if (value && !(item.text[key] || "").trim()) { item.text[key] = value; filled++; }
    }
  }
  return filled;
}

let splitRunning = false;

async function splitExam() {
  splitRunning = true;
  $("#split").disabled = true;
  const box = $("#split-progress");
  box.hidden = false;
  $("#split-step").textContent = "Đang bắt đầu… (lần đầu có thể mất vài giây để nạp model chép lời)";
  $("#split-bar").value = 0;
  try {
    let job = await api.splitExam(examId, buildTiming().items.filter((i) => i.play.length));
    while (job.state === "running") {
      $("#split-step").textContent = `${job.step || "Đang chuẩn bị"} (${job.done}/${job.total})`;
      $("#split-bar").max = Math.max(1, job.total);
      $("#split-bar").value = job.done;
      await new Promise((r) => setTimeout(r, 1000));
      job = await api.splitJob(job.job_id);
    }
    if (job.state === "failed") throw new Error(job.error || "Tách đề lỗi");
    const filled = mergeSplit(job);
    if (job.total === 0) {
      message("Không còn gì để tách: các câu đã có ảnh và chữ.", "ok");
    } else {
      const problems = job.problems.length ? ` Chưa làm được: ${job.problems.join("; ")}.` : "";
      message(`Đã tách đề, điền thêm ${filled} mục. Đây là bản nháp do máy nghe: xem bảng tách đề, sửa ở từng câu, rồi bấm Lưu.${problems}`,
        job.problems.length ? "warn" : "ok");
    }
  } catch (err) {
    message(err.message, "error");
  } finally {
    splitRunning = false;
    box.hidden = true;
    render();
  }
}

async function suggestMarks() {
  const already = Object.values(items).filter((i) => i.play.length).length;
  if (already && !confirm(`${already} câu đã có đoạn đề. Thay bằng mốc gợi ý cho những câu tìm được tiếng bíp?`)) return;
  const btn = $("#suggest");
  btn.disabled = true;
  $("#suggest-notes").replaceChildren(el("p", { class: "small" }, "Đang nghe tiếng video để tìm tiếng bíp (video dài có thể mất 10–30 giây)…"));
  try {
    const draft = await api.suggestMarks(examId);
    applySuggestion(draft);
    $("#suggest-notes").replaceChildren(...suggestionNotes(draft));
    if (draft.items.length) {
      selectQ(draft.items[0].q);
      message("Đã điền mốc gợi ý. Xem lại từng câu (bấm vào đoạn để tua tới), sửa nếu cần, rồi bấm Lưu.", "ok");
    }
  } catch (err) {
    $("#suggest-notes").replaceChildren(el("p", { class: "error small" }, err.message));
  } finally {
    btn.disabled = false;
  }
}

function message(text, cls = "") {
  $("#messages").replaceChildren(el("p", { class: cls }, text));
}

function segmentChips(kind) {
  const item = items[currentQ];
  return item[kind].map(([s, e], idx) =>
    el("span", { class: `seg ${KINDS[kind].css}`, title: "Bấm để tua tới", onclick: () => { video.currentTime = s; } },
      `${fmt(s)} → ${fmt(e)}`,
      el("button", { title: "Xóa", onclick: (ev) => { ev.stopPropagation(); item[kind].splice(idx, 1); render(); } }, "✕")));
}

function render() {
  const tabs = [];
  for (let q = 1; q <= 11; q++) {
    const cls = ["qtab", q === currentQ ? "active" : "", items[q].play.length ? "done" : ""].join(" ");
    tabs.push(el("button", {
      class: cls,
      role: "tab",
      "aria-selected": String(q === currentQ),
      "aria-label": `Câu ${q}${items[q].play.length ? " (đã có đoạn đề)" : ""}`,
      onclick: () => selectQ(q),
    }, String(q)));
  }
  $("#qtabs").replaceChildren(...tabs);
  $("#current-q").textContent = `câu ${currentQ}`;
  $("#pending").textContent = Object.entries(pending).map(([k, t]) => ` · ${KINDS[k].label} bắt đầu ${fmt(t)}, chờ mốc kết thúc`).join("");

  const item = items[currentQ];
  const spec = structure.questions[String(currentQ)];
  const prepLines = [];
  if (item.prep_s === 0) {
    prepLines.push(el("p", { class: "prep-info" },
      "File cũ: video đã có sẵn thời gian chuẩn bị, app không đếm thêm. Bấm ",
      el("kbd", {}, "P"), " ở lúc đồng hồ chuẩn bị trong video bắt đầu để app tự bù cho đủ giờ chuẩn."));
  } else if (item.prep_s > 0) {
    prepLines.push(countdownInfo(item, "prep_video_start", item.prep_s, "Chuẩn bị") ||
      el("p", { class: "muted prep-info" },
        `Chuẩn bị: app đếm ${spec.prep_s} s sau đoạn đề. Nếu video có đồng hồ chuẩn bị, bấm `, el("kbd", {}, "P"),
        " ở lúc nó bắt đầu chạy."));
  }
  if (currentQ === 8) {
    prepLines.push(countdownInfo(item, "reading_video_start", structure.info_reading_s, "Đọc tài liệu") ||
      el("p", { class: "muted prep-info" }, "Đọc tài liệu (45 s): nếu video có đoạn này, bấm ", el("kbd", {}, "R"),
        " ở lúc đồng hồ đọc tài liệu bắt đầu; đoạn đọc và đoạn câu hỏi nên là hai đoạn đề riêng."));
  }
  const resp = el("input", { type: "number", min: "1", step: "1", value: item.resp_s });
  resp.addEventListener("change", () => { item.resp_s = Number(resp.value); });
  const textFields = ["question_text", "reference_text", "context", "document_text", "sample_answer_text"].map((key) => {
    const area = el("textarea", { rows: "2", placeholder: key });
    area.value = item.text[key] || "";
    area.addEventListener("input", () => {
      if (area.value.trim()) item.text[key] = area.value;
      else delete item.text[key];
    });
    return area;
  });
  $("#editor").replaceChildren(
    el("h2", {}, `Câu ${currentQ}: ${TASK_LABELS[item.task]}`),
    ...Object.keys(KINDS).map((kind) => el("p", {}, el("strong", {}, `${KINDS[kind].label}: `), ...segmentChips(kind),
      item[kind].length ? null : el("span", { class: "muted" }, kind === "play" ? "chưa có (bắt buộc)" : "không có"))),
    ...prepLines,
    el("p", {}, "Thời gian trả lời: ", resp, ` giây (chuẩn: ${spec.resp_s} s)`),
    materialTools(item),
    el("details", { open: Object.keys(item.text).length ? "" : undefined }, el("summary", {}, "Text đề (không bắt buộc, giúp chấm nội dung tốt hơn)"), ...textFields),
  );
  renderSplitTable();
}

function buildTiming() {
  return {
    video: "",
    title: $("#exam-title").value.trim() || undefined,
    custom_timing: $("#custom").checked || undefined,
    timer_mask: timerMask || undefined,
    items: Object.values(items).map((i) => {
      const out = { q: i.q, task: i.task, play: i.play, prep_s: i.prep_s, resp_s: i.resp_s };
      if (i.prep_video_start !== undefined && i.prep_s > 0) out.prep_video_start = i.prep_video_start;
      if (i.reading_video_start !== undefined && i.q === 8) out.reading_video_start = i.reading_video_start;
      if (i.image) out.image = i.image;
      if (i.sample_answer.length) out.sample_answer = i.sample_answer;
      if (i.teacher_review.length) out.teacher_review = i.teacher_review;
      if (Object.keys(i.text).length) out.text = i.text;
      return out;
    }),
  };
}

async function save() {
  try {
    const res = await api.saveTiming(examId, buildTiming());
    const warn = res.warnings.length ? ` Chú ý: ${res.warnings.join("; ")}` : "";
    message(`Đã lưu.${warn}`, "ok");
    $("#preview").href = `/video-exam.html?exam=${encodeURIComponent(examId)}&preview=1`;
    $("#preview").hidden = false;
  } catch (err) {
    $("#messages").replaceChildren(el("p", { class: "error" }, err.message), ...err.errors.map((e) => el("p", { class: "error" }, `• ${e}`)));
  }
}

// Physical keys (ev.code) first, so Caps Lock and keyboard layouts cannot flip start/end;
// ev.key is the fallback. A Vietnamese Telex IME (Unikey, EVKey) turns "[" and "]" into
// "ư" and "ơ", so those are accepted too.
const CODE_TO_Q = {
  Digit1: 1, Digit2: 2, Digit3: 3, Digit4: 4, Digit5: 5, Digit6: 6, Digit7: 7, Digit8: 8,
  Digit9: 9, Digit0: 10, Minus: 11,
};
const PLAY_START = new Set(["[", "{", "ư", "Ư"]);
const PLAY_END = new Set(["]", "}", "ơ", "Ơ"]);

const CONTROL_INPUTS = ["checkbox", "radio", "button", "submit"];

function isTextField(target) {
  if (target.tagName === "TEXTAREA") return true;
  return target.tagName === "INPUT" && !CONTROL_INPUTS.includes(target.type);
}

/** Space/Enter on a focused checkbox or button keep their normal meaning (toggle, click). */
function isControlActivation(ev) {
  const t = ev.target;
  const control = t.tagName === "BUTTON" || (t.tagName === "INPUT" && CONTROL_INPUTS.includes(t.type));
  return control && (ev.code === "Space" || ev.key === " " || ev.key === "Enter");
}

function keyAction(ev) {
  const { code, key, shiftKey } = ev;
  const lower = key.length === 1 ? key.toLowerCase() : key;
  if (code in CODE_TO_Q) return () => selectQ(CODE_TO_Q[code]);
  if (key in KEY_TO_Q) return () => selectQ(KEY_TO_Q[key]);
  if (code === "BracketLeft" || PLAY_START.has(key)) return () => mark("play", false);
  if (code === "BracketRight" || PLAY_END.has(key)) return () => mark("play", true);
  if (code === "KeyA" || lower === "a") return () => mark("sample_answer", shiftKey);
  if (code === "KeyT" || lower === "t") return () => mark("teacher_review", shiftKey);
  if (code === "KeyP" || lower === "p") return () => markCountdown("prep_video_start");
  if (code === "KeyR" || lower === "r") return () => markCountdown("reading_video_start");
  if (code === "Space" || key === " ") return () => (video.paused ? video.play() : video.pause());
  if (key === "ArrowLeft") return () => { video.currentTime = Math.max(0, video.currentTime - 1); };
  if (key === "ArrowRight") return () => { video.currentTime += 1; };
  if (code === "Comma" || key === ",") return () => { video.currentTime = Math.max(0, video.currentTime - 0.1); };
  if (code === "Period" || key === ".") return () => { video.currentTime += 0.1; };
  return null;
}

function onKey(ev) {
  if (isTextField(ev.target) || isControlActivation(ev)) return;
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const action = keyAction(ev);
  if (!action) {
    if (ev.key.length === 1 && /[^\x00-\x7f]/.test(ev.key)) {
      message("Có vẻ bộ gõ tiếng Việt đang bật. Chuyển sang gõ tiếng Anh (Unikey/EVKey: chữ E) để dùng phím tắt.", "warn");
    }
    return;
  }
  action();
  ev.preventDefault();
}

async function main() {
  const [cfg, existing, exams] = await Promise.all([api.config(), api.timing(examId), api.exams()]);
  structure = cfg.structure;
  for (let q = 1; q <= 11; q++) items[q] = blankItem(q);
  const entry = exams.find((e) => e.id === examId);
  $("#title").textContent = `Đánh dấu mốc: ${entry ? entry.video : examId}`;
  if (existing.data && Array.isArray(existing.data.items)) {
    for (const i of existing.data.items) {
      if (!items[i.q]) continue;
      items[i.q] = { ...blankItem(i.q), ...i, text: i.text || {}, sample_answer: i.sample_answer || [], teacher_review: i.teacher_review || [] };
    }
    $("#exam-title").value = existing.data.title || "";
    $("#custom").checked = Boolean(existing.data.custom_timing);
    timerMask = existing.data.timer_mask || null;
    $("#preview").href = `/video-exam.html?exam=${encodeURIComponent(examId)}&preview=1`;
    $("#preview").hidden = false;
  }
  video.src = api.videoUrl(examId);
  video.addEventListener("timeupdate", () => { $("#clock").textContent = fmt(video.currentTime); });
  document.addEventListener("keydown", onKey);
  $("#save").addEventListener("click", save);
  $("#mask-draw-btn").addEventListener("click", startMaskDrawing);
  $("#export").addEventListener("click", exportPack);
  $("#suggest").addEventListener("click", suggestMarks);
  $("#split").addEventListener("click", splitExam);
  $("#mask-clear").addEventListener("click", () => { timerMask = null; renderMask(); });
  video.addEventListener("loadedmetadata", renderMask);
  window.addEventListener("resize", renderMask);
  render();
  renderMask();
  window.__markerReady = true;
  // Arriving from the import card with a partial draft: apply it straight away (nothing saved yet).
  if (new URLSearchParams(location.search).get("suggest") === "1" && !existing.exists) suggestMarks();
  // A cell of the status board opens the marker on its question (?q=3).
  const askedQ = Number(new URLSearchParams(location.search).get("q"));
  if (Number.isInteger(askedQ) && askedQ >= 1 && askedQ <= 11) selectQ(askedQ);
}

main().catch((err) => message(err.message, "error"));
