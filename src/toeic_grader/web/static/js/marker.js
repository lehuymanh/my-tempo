// "Xem & sửa đề" (PLAN_UI_REDESIGN §4.4): check and fix the marks of a video exam.
// Every mark has buttons next to it (Đặt ở đây, −0,5 s, +0,5 s) and can be dragged on the
// zoomed timeline; keyboard shortcuts remain as a shortcut only. Changes are saved on their own
// whenever the whole file is valid, and every change can be undone (Ctrl+Z) or redone (Ctrl+Y).
import { api } from "./api.js";
import { $, el, fmtNum, icon, TASK_LABELS } from "./ui.js";
import { contentRect, countdownPlan, placeOverVideo } from "./video-tools.js";

const examId = new URLSearchParams(location.search).get("exam");
const video = $("#video");
const KEY_TO_Q = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 0: 10, "-": 11 };
const KINDS = {
  play: { label: "Đoạn đề", css: "play", start: "Bắt đầu đoạn đề ở đây" },
  sample_answer: { label: "Trả lời mẫu", css: "sample", start: "Bắt đầu trả lời mẫu ở đây" },
  teacher_review: { label: "Giáo viên chữa", css: "teacher", start: "Bắt đầu phần chữa ở đây" },
};
const COUNTDOWNS = {
  prep_video_start: { label: "Chuẩn bị", flag: "P" },
  reading_video_start: { label: "Đọc tài liệu", flag: "R" },
};
const NUDGE_S = 0.5;
const SAVE_DELAY_MS = 700;
const DETAIL_PAD_S = 3;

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
const now = () => round(video.currentTime);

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

// --- history and autosave -----------------------------------------------------------------

const past = [];
const future = [];
const MAX_HISTORY = 200;

function snapshot() {
  return JSON.stringify({ items, title: $("#exam-title").value, custom: $("#custom").checked, timerMask });
}

function restore(json) {
  const s = JSON.parse(json);
  for (let q = 1; q <= 11; q++) items[q] = s.items[String(q)];
  $("#exam-title").value = s.title;
  $("#custom").checked = s.custom;
  timerMask = s.timerMask;
  render();
  renderMask();
  scheduleSave();
}

function remember(before) {
  past.push(before);
  if (past.length > MAX_HISTORY) past.shift();
  future.length = 0;
  updateHistoryButtons();
}

/** Apply a change: record it for undo, redraw, save when valid. */
function change(fn) {
  const before = snapshot();
  if (fn() === false) return; // the change was refused (a message says why)
  remember(before);
  render();
  scheduleSave();
}

function undo() {
  if (!past.length) return;
  future.push(snapshot());
  restore(past.pop());
  updateHistoryButtons();
  message("Đã hoàn tác.", "ok");
}

function redo() {
  if (!future.length) return;
  past.push(snapshot());
  restore(future.pop());
  updateHistoryButtons();
  message("Đã làm lại.", "ok");
}

function updateHistoryButtons() {
  $("#undo").disabled = !past.length;
  $("#redo").disabled = !future.length;
}

let saveTimer = null;
let saveSeq = 0;

function setSaveStatus(text, cls = "") {
  const box = $("#save-status");
  box.className = `save-status ${cls}`.trim();
  box.replaceChildren(
    cls === "ok" ? icon("circle-check", { size: 16 }) : cls === "warn" ? icon("triangle-alert", { size: 16 }) : null,
    text,
  );
}

function scheduleSave() {
  clearTimeout(saveTimer);
  setSaveStatus("Có thay đổi…");
  saveTimer = setTimeout(saveNow, SAVE_DELAY_MS);
}

/** Save when the file is valid; otherwise say what still blocks it (nothing is lost). */
async function saveNow() {
  clearTimeout(saveTimer);
  const seq = ++saveSeq;
  setSaveStatus("Đang lưu…");
  try {
    const res = await api.saveTiming(examId, buildTiming());
    if (seq !== saveSeq) return;
    const time = new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
    setSaveStatus(`Đã tự lưu lúc ${time}`, "ok");
    showSaveProblems(res.warnings, "warn");
    showActions(true);
  } catch (err) {
    if (seq !== saveSeq) return;
    setSaveStatus("Chưa lưu: mốc chưa hợp lệ", "warn");
    showSaveProblems(err.errors && err.errors.length ? err.errors : [err.message], "error");
  }
}

function showSaveProblems(lines, cls) {
  const box = $("#save-errors");
  box.hidden = !lines.length;
  box.className = `save-errors ${cls}`;
  box.replaceChildren(...lines.slice(0, 6).map((l) => el("p", { class: "small" }, l)));
}

function showActions(saved) {
  const id = encodeURIComponent(examId);
  $("#preview").href = `/video-exam.html?exam=${id}&preview=1`;
  $("#take").href = `/video-exam.html?exam=${id}`;
  $("#preview").hidden = !saved;
  $("#take").hidden = !saved;
}

// --- marks ----------------------------------------------------------------------------------

function selectQ(q) {
  currentQ = q;
  for (const k of Object.keys(pending)) delete pending[k];
  render();
}

function mark(kind, isEnd) {
  const t = now();
  if (!isEnd) {
    pending[kind] = t;
    render();
    return;
  }
  const start = pending[kind];
  if (start === undefined) {
    message(`Chưa có mốc bắt đầu cho "${KINDS[kind].label}".`, "warn");
    return;
  }
  if (t <= start) {
    message("Mốc kết thúc phải sau mốc bắt đầu.", "warn");
    return;
  }
  delete pending[kind];
  change(() => {
    items[currentQ][kind].push([start, t]);
    items[currentQ][kind].sort((a, b) => a[0] - b[0]);
  });
}

/** P / R: the countdown printed in the video starts here (PLAN_PHASE_2 §12). */
function markCountdown(kind, t = now()) {
  if (kind === "reading_video_start" && currentQ !== 8) {
    message("Đồng hồ đọc tài liệu chỉ có ở câu 8.", "warn");
    return;
  }
  change(() => {
    const item = items[currentQ];
    item[kind] = t;
    if (kind === "prep_video_start" && item.prep_s === 0) {
      item.prep_s = structure.questions[String(currentQ)].prep_s; // old files: switch to top-up
    }
  });
}

/** Move one edge of a segment; refuses an end before its start. */
function setEdge(kind, idx, edge, t) {
  const seg = items[currentQ][kind][idx];
  const value = round(Math.max(0, t));
  const [s, e] = edge === 0 ? [value, seg[1]] : [seg[0], value];
  if (e - s < 0.1) {
    message("Mốc kết thúc phải sau mốc bắt đầu.", "warn");
    return false;
  }
  seg[edge] = value;
  items[currentQ][kind].sort((a, b) => a[0] - b[0]);
  return true;
}

function countdownInfo(item, kind, targetS, label) {
  const at = item[kind];
  if (at === undefined) return null;
  const play = kind === "prep_video_start" ? item.play.slice(-1) : item.play;
  const plan = countdownPlan(play, at, targetS);
  if (!plan) {
    const where = kind === "prep_video_start" ? "đoạn đề cuối" : "một đoạn đề";
    return el("p", { class: "warn prep-info" }, `${label} bắt đầu ở ${fmt(at)} nhưng mốc này không nằm trong ${where}.`);
  }
  let text;
  if (plan.cutAt !== null) {
    text = `Video có hơn ${fmtNum(targetS, 0)} s ${label.toLowerCase()} → app dừng video ở ${fmt(plan.cutAt)}. Kiểm tra lại mốc.`;
  } else if (plan.topupS > 0.05) {
    text = `Video có ${fmtNum(plan.shownS, 1)} s ${label.toLowerCase()} (chuẩn ${fmtNum(targetS, 0)} s) → app bù ${fmtNum(plan.topupS, 1)} s.`;
  } else {
    text = `Video có đủ ${fmtNum(targetS, 0)} s ${label.toLowerCase()} → app không bù.`;
  }
  return el("p", { class: plan.cutAt !== null ? "warn prep-info" : "prep-info" }, `${label} bắt đầu ở ${fmt(at)}. ${text}`);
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
  const before = snapshot();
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
    remember(before);
    scheduleSave();
    message(timerMask ? "Đã vẽ khung che." : "Khung quá nhỏ, đã bỏ.");
  };
}

// --- video -> practice material (PLAN_PHASE_2 §10) ----------------------------------------

const FRAME_QS = [3, 4, 8];
// A stable picture URL per capture, so redrawing the editor does not reload the image.
const frameStamp = {};
const frameSrc = (q) => `/api/exam/frame?${new URLSearchParams({ id: examId, q, v: frameStamp[q] || 0 })}`;

const fullFrameSrc = (q) => `/api/exam/frame?${new URLSearchParams({ id: examId, q, full: 1, v: frameStamp[q] || 0 })}`;

/** "Dùng nguyên khung": shown only when Tách đề cropped the picture and kept the whole frame. */
function fullFrameButton(q) {
  const button = el("button", { type: "button", hidden: "" }, "Dùng nguyên khung");
  fetch(fullFrameSrc(q)).then((r) => { button.hidden = !r.ok; }).catch(() => {});
  button.addEventListener("click", async () => {
    try {
      const blob = await (await fetch(fullFrameSrc(q))).blob();
      const { image } = await api.saveFrame(examId, q, blob); // the server drops the kept copy
      frameStamp[q] = Date.now();
      change(() => { items[q].image = image; });
      message(`Câu ${q} dùng lại nguyên khung hình.`, "ok");
    } catch (err) {
      message(err.message, "error");
    }
  });
  return button;
}

async function captureFrame() {
  if (!video.videoWidth) return message("Video chưa sẵn sàng.", "warn");
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d").drawImage(video, 0, 0);
  const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
  try {
    const q = currentQ;
    const { image } = await api.saveFrame(examId, q, blob);
    frameStamp[q] = Date.now();
    change(() => { items[q].image = image; });
    message(`Đã chụp ảnh cho câu ${q}.`, "ok");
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
  const q = currentQ;
  const item = items[q];
  const segments = kind === "sample" ? item.sample_answer : questionSegments(item);
  if (!segments.length) return message(kind === "sample" ? "Chưa đánh dấu trả lời mẫu." : "Chưa đánh dấu đoạn đề.", "warn");
  const key = kind === "sample" ? "sample_answer_text" : item.task === "read_aloud" ? "reference_text" : "question_text";
  message("Đang chép lời bằng Whisper trên máy (lần đầu có thể mất vài giây để nạp model)…");
  try {
    const { text } = await api.transcribe(examId, segments);
    change(() => { items[q].text[key] = text; });
    message("Đã chép lời. Đây là bản nháp do máy nghe: hãy đọc và sửa lại.", "ok");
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

async function suggestMarks() {
  const btn = $("#suggest");
  btn.disabled = true;
  $("#suggest-notes").replaceChildren(el("p", { class: "small" }, "Đang nghe tiếng video để tìm tiếng bíp (video dài có thể mất 10–30 giây)…"));
  try {
    const draft = await api.suggestMarks(examId);
    $("#suggest-notes").replaceChildren(...suggestionNotes(draft));
    if (draft.items.length) {
      // Undoable like any other change; nothing is asked first.
      change(() => applySuggestion(draft));
      selectQ(draft.items[0].q);
      message("Đã điền mốc gợi ý (bấm Hoàn tác để bỏ). Nghe thử từng câu, sửa nếu cần.", "ok");
    }
  } catch (err) {
    $("#suggest-notes").replaceChildren(el("p", { class: "error small" }, err.message));
  } finally {
    btn.disabled = false;
  }
}

// --- split the marked video into pictures, questions and sample answers (PLAN_SPLIT_EXAM) --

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

/** Split every marked question, or only `onlyQ` again ("Tách lại câu này": its drafts are
 * cleared first, which Hoàn tác brings back). */
async function splitExam(onlyQ = null) {
  if (splitRunning) return;
  splitRunning = true;
  $("#split").disabled = true;
  const box = $("#split-progress");
  box.hidden = false;
  $("#split-step").textContent = "Đang bắt đầu… (lần đầu có thể mất vài giây để nạp model chép lời)";
  $("#split-bar").value = 0;
  try {
    if (onlyQ) {
      change(() => {
        const item = items[onlyQ];
        delete item.image;
        for (const key of ["question_text", "sample_answer_text", "reference_text"]) delete item.text[key];
      });
    }
    const wanted = buildTiming().items.filter((i) => i.play.length && (!onlyQ || i.q === onlyQ));
    let job = await api.splitExam(examId, wanted);
    while (job.state === "running") {
      $("#split-step").textContent = `${job.step || "Đang chuẩn bị"} (${job.done}/${job.total})`;
      $("#split-bar").max = Math.max(1, job.total);
      $("#split-bar").value = job.done;
      await new Promise((r) => setTimeout(r, 1000));
      job = await api.splitJob(job.job_id);
    }
    if (job.state === "failed") throw new Error(job.error || "Tách đề lỗi");
    let filled = 0;
    for (const r of job.items) if (r.image) frameStamp[r.q] = Date.now();
    change(() => { filled = mergeSplit(job); });
    if (job.total === 0) {
      message("Không còn gì để tách: các câu đã có ảnh và chữ.", "ok");
    } else {
      const problems = job.problems.length ? ` Chưa làm được: ${job.problems.join("; ")}.` : "";
      message(`Đã tách đề, điền thêm ${filled} mục. Chữ do máy nghe: hãy đọc và sửa ở từng câu.${problems}`,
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

// --- listen to a question as the exam plays it ----------------------------------------------

let audition = null;

function playRange(start, end, signal) {
  return new Promise((resolve, reject) => {
    const stop = () => {
      video.pause();
      video.removeEventListener("timeupdate", onTime);
      resolve();
    };
    const onTime = () => { if (video.currentTime >= end - 0.03 || video.ended) stop(); };
    signal.addEventListener("abort", () => {
      video.pause();
      video.removeEventListener("timeupdate", onTime);
      reject(new DOMException("aborted", "AbortError"));
    }, { once: true });
    video.addEventListener("seeked", () => {
      video.addEventListener("timeupdate", onTime);
      video.play().catch(reject);
    }, { once: true });
    video.currentTime = start;
  });
}

async function listen() {
  if (audition) { audition.abort(); return; }
  const item = items[currentQ];
  if (!item.play.length) { message("Câu này chưa có đoạn đề.", "warn"); return; }
  audition = new AbortController();
  render();
  const plan = item.prep_s > 0 && item.prep_video_start !== undefined
    ? countdownPlan(item.play.slice(-1), item.prep_video_start, item.prep_s) : null;
  try {
    const segs = item.play.map((s) => s.slice());
    if (plan && plan.cutAt !== null) segs[segs.length - 1][1] = plan.cutAt;
    for (let i = 0; i < segs.length; i++) {
      message(`Đang phát đoạn đề ${i + 1}/${segs.length} của câu ${item.q}, đúng như khi thi.`);
      await playRange(segs[i][0], segs[i][1], audition.signal);
    }
    const prep = item.prep_s > 0
      ? (plan && plan.topupS > 0.05 ? `app đếm thêm ${fmtNum(plan.topupS, 0)} s chuẩn bị, ` : plan ? "" : `app đếm ${item.prep_s} s chuẩn bị, `)
      : "";
    message(`Hết phần đề. Khi thi: ${prep}rồi bíp và ghi âm ${item.resp_s} s.`, "ok");
  } catch (err) {
    if (err.name !== "AbortError") message(err.message, "error");
    else message("Đã dừng nghe thử.");
  } finally {
    audition = null;
    render();
  }
}

// --- rendering ------------------------------------------------------------------------------

function message(text, cls = "") {
  $("#messages").replaceChildren(el("p", { class: cls }, text));
}

function timeButton(t, label) {
  return el("button", { type: "button", class: "mark-time num quiet", title: "Tua tới mốc này", "aria-label": `${label}: ${fmt(t)}, bấm để tua tới`, onclick: () => { video.currentTime = t; } }, fmt(t));
}

/** −0,5 s / +0,5 s / Đặt ở đây for one time value; `apply(t)` returns false to refuse. */
function editButtons(label, getT, apply) {
  const set = (t) => change(() => apply(round(Math.max(0, t))));
  return [
    el("button", { type: "button", class: "nudge", "aria-label": `${label} sớm hơn 0,5 giây`, onclick: () => set(getT() - NUDGE_S) }, "−0,5 s"),
    el("button", { type: "button", class: "nudge", "aria-label": `${label} muộn hơn 0,5 giây`, onclick: () => set(getT() + NUDGE_S) }, "+0,5 s"),
    el("button", { type: "button", class: "set-here", "aria-label": `${label}: đặt ở vị trí đang phát`, onclick: () => set(now()) }, "Đặt ở đây"),
  ];
}

function segmentBlock(kind, seg, idx) {
  const name = `${KINDS[kind].label} ${idx + 1}`;
  const edge = (e, label) => el("div", { class: "mark-row" },
    el("span", { class: "mark-label" }, label),
    timeButton(seg[e], `${name}, ${label.toLowerCase()}`),
    ...editButtons(`${name}, ${label.toLowerCase()}`, () => items[currentQ][kind][idx][e], (t) => setEdge(kind, idx, e, t)));
  return el("div", { class: `seg-block ${KINDS[kind].css}` },
    el("div", { class: "seg-head" },
      el("strong", {}, `${name}: `), el("span", { class: "num" }, `${fmt(seg[0])} → ${fmt(seg[1])}`),
      el("button", { type: "button", class: "quiet danger icon-only", "aria-label": `Xóa ${name.toLowerCase()}`, title: "Xóa đoạn (hoàn tác được)", onclick: () => change(() => { items[currentQ][kind].splice(idx, 1); }) }, icon("trash-2", { size: 18 }))),
    edge(0, "Bắt đầu"), edge(1, "Kết thúc"));
}

function segmentSection(kind) {
  const item = items[currentQ];
  const startBtn = pending[kind] === undefined
    ? el("button", { type: "button", onclick: () => mark(kind, false) }, KINDS[kind].start)
    : el("button", { type: "button", class: "primary", onclick: () => mark(kind, true) }, `Kết thúc ở đây (bắt đầu ${fmt(pending[kind])})`);
  const empty = kind === "play" ? "Chưa có đoạn đề (bắt buộc)." : "Không có.";
  return el("div", { class: "seg-section" },
    el("h3", {}, KINDS[kind].label, kind === "play" ? el("span", { class: "muted small" }, " · phần được phát khi thi") : null),
    ...(item[kind].length ? item[kind].map((seg, idx) => segmentBlock(kind, seg, idx)) : [el("p", { class: "muted small" }, empty)]),
    el("div", { class: "actions" }, startBtn));
}

function countdownSection(kind, targetS) {
  const item = items[currentQ];
  const { label } = COUNTDOWNS[kind];
  const at = item[kind];
  const row = at === undefined
    ? el("div", { class: "mark-row" }, el("span", { class: "mark-label" }, `Đồng hồ ${label.toLowerCase()}`),
      el("span", { class: "muted small" }, "chưa đánh dấu"),
      el("button", { type: "button", class: "set-here", onclick: () => markCountdown(kind) }, "Đặt ở đây"))
    : el("div", { class: "mark-row" }, el("span", { class: "mark-label" }, `Đồng hồ ${label.toLowerCase()}`),
      timeButton(at, `Đồng hồ ${label.toLowerCase()}`),
      ...editButtons(`Đồng hồ ${label.toLowerCase()}`, () => items[currentQ][kind], (t) => { items[currentQ][kind] = t; }),
      el("button", { type: "button", class: "quiet danger icon-only", "aria-label": `Xóa mốc đồng hồ ${label.toLowerCase()}`, onclick: () => change(() => { delete items[currentQ][kind]; }) }, icon("x", { size: 18 })));
  const info = countdownInfo(item, kind, targetS, label) || el("p", { class: "muted prep-info" },
    kind === "prep_video_start"
      ? `Nếu video có đồng hồ chuẩn bị, tua tới lúc nó bắt đầu chạy rồi bấm "Đặt ở đây"; nếu không, app tự đếm ${targetS} s sau đoạn đề.`
      : "Nếu video có đoạn đọc tài liệu, đặt mốc ở lúc đồng hồ đọc bắt đầu; đoạn đọc và đoạn câu hỏi nên là hai đoạn đề riêng.");
  return el("div", { class: "seg-section" }, row, info);
}

const TEXT_FIELDS = {
  reference_text: "Đoạn văn (câu 1–2)",
  context: "Tình huống (câu 5–7)",
  question_text: "Câu hỏi",
  document_text: "Chữ trong tài liệu (câu 8–10)",
  sample_answer_text: "Trả lời mẫu",
};

let textBefore = null;

function contentSection(item) {
  const blocks = [];
  if (FRAME_QS.includes(item.q)) {
    const what = item.q === 8 ? "ảnh tài liệu (dùng cho câu 8–10)" : "ảnh tranh";
    blocks.push(el("div", { class: "frame-tools" },
      item.image
        ? el("img", { class: "frame-thumb", src: frameSrc(item.q), alt: `Ảnh câu ${item.q}` })
        : el("p", { class: "muted small" }, `Chưa có ${what}.`),
      el("button", { type: "button", onclick: captureFrame }, item.image ? "Chụp lại khung đang xem" : `Chụp khung đang xem làm ${what}`),
      item.image ? fullFrameButton(item.q) : null));
  }
  const keys = item.task === "read_aloud" ? ["reference_text", "sample_answer_text"]
    : item.task === "describe_picture" ? ["sample_answer_text"]
      : item.task === "respond_questions" ? ["context", "question_text", "sample_answer_text"]
        : item.task === "respond_info" ? ["document_text", "question_text", "sample_answer_text"]
          : ["question_text", "sample_answer_text"];
  // Keep any other field a file already has visible too.
  for (const k of Object.keys(TEXT_FIELDS)) if (!keys.includes(k) && item.text[k]) keys.push(k);
  for (const key of keys) {
    const id = `text-${key}`;
    const area = el("textarea", { id, rows: "3", "data-key": key, placeholder: key });
    area.value = item.text[key] || "";
    area.addEventListener("focus", () => { textBefore = snapshot(); });
    area.addEventListener("input", () => {
      if (textBefore !== null) { remember(textBefore); textBefore = null; }
      if (area.value.trim()) item.text[key] = area.value;
      else delete item.text[key];
      scheduleSave();
    });
    blocks.push(el("label", { class: "text-field", for: id }, TEXT_FIELDS[key]), area);
  }
  const redoSplit = item.play.length
    ? el("button", { type: "button", onclick: () => splitExam(item.q), disabled: splitRunning ? "" : undefined }, "Tách lại câu này")
    : null;
  const tools = [];
  if (![3, 4].includes(item.q) && item.play.length) tools.push(el("button", { type: "button", onclick: () => draftTranscript("prompt") }, "Chép lời đoạn đề"));
  if (item.sample_answer.length) tools.push(el("button", { type: "button", onclick: () => draftTranscript("sample") }, "Chép lời trả lời mẫu"));
  const filled = Object.keys(item.text).length || item.image;
  return el("details", { class: "content", open: filled ? "" : undefined },
    el("summary", {}, "Ảnh và chữ của đề (giúp chấm nội dung)"),
    el("p", { class: "small muted" }, "Chữ do máy chép (Tách đề, Chép lời) có thể sai; hãy đọc và sửa."),
    ...blocks,
    el("div", { class: "actions material" }, redoSplit, ...tools));
}

function renderTabs() {
  const tabs = [];
  for (let q = 1; q <= 11; q++) {
    const done = items[q].play.length > 0;
    tabs.push(el("button", {
      class: ["qtab", q === currentQ ? "active" : "", done ? "done" : ""].join(" "),
      role: "tab",
      type: "button",
      "aria-selected": String(q === currentQ),
      "aria-label": `Câu ${q}${done ? " (đã có đoạn đề)" : " (chưa có đoạn đề)"}`,
      onclick: () => selectQ(q),
    }, String(q), done ? icon("circle-check", { size: 14 }) : null));
  }
  $("#qtabs").replaceChildren(...tabs);
}

function render() {
  renderTabs();
  $("#current-q").textContent = `câu ${currentQ}`;
  $("#pending").textContent = Object.entries(pending).map(([k, t]) => ` · ${KINDS[k].label} bắt đầu ${fmt(t)}, chờ mốc kết thúc`).join("");
  const item = items[currentQ];
  const spec = structure.questions[String(currentQ)];
  const prep = [];
  if (item.prep_s === 0) {
    prep.push(el("p", { class: "prep-info" },
      "File cũ: video đã có sẵn thời gian chuẩn bị, app không đếm thêm. Đặt mốc đồng hồ chuẩn bị để app tự bù cho đủ giờ chuẩn.",
      el("button", { type: "button", class: "set-here", onclick: () => markCountdown("prep_video_start") }, "Đặt ở đây")));
  } else if (item.prep_s > 0) {
    prep.push(countdownSection("prep_video_start", item.prep_s));
  }
  if (currentQ === 8) prep.unshift(countdownSection("reading_video_start", structure.info_reading_s));
  const resp = el("input", { type: "number", min: "1", step: "1", value: item.resp_s, id: "resp-s" });
  resp.addEventListener("change", () => change(() => { items[currentQ].resp_s = Number(resp.value); }));
  $("#editor").replaceChildren(
    el("div", { class: "editor-head" },
      el("h2", {}, `Câu ${currentQ}: ${TASK_LABELS[item.task]}`),
      el("button", { type: "button", id: "listen", class: audition ? "primary" : "", onclick: listen },
        icon(audition ? "x" : "play", { size: 18 }), audition ? "Dừng nghe thử" : "Nghe thử câu này")),
    segmentSection("play"),
    ...prep,
    el("details", { class: "extra-segs", open: item.sample_answer.length || item.teacher_review.length ? "" : undefined },
      el("summary", {}, "Phần không phát khi thi (trả lời mẫu, giáo viên chữa)"),
      segmentSection("sample_answer"), segmentSection("teacher_review")),
    el("p", { class: "small" }, el("label", { for: "resp-s" }, "Thời gian trả lời: "), resp, ` giây (chuẩn: ${spec.resp_s} s)`),
    contentSection(item),
  );
  $("#split").disabled = splitRunning || !Object.values(items).some((i) => i.play.length);
  renderTimeline();
}

// --- timelines ------------------------------------------------------------------------------

function pct(t, t0, span) {
  return `${Math.max(0, Math.min(100, ((t - t0) / span) * 100))}%`;
}

function renderOverview() {
  const box = $("#tl-overview");
  const dur = video.duration;
  if (!Number.isFinite(dur) || dur <= 0) { box.replaceChildren(); return; }
  const parts = [];
  for (let q = 1; q <= 11; q++) {
    const item = items[q];
    for (const kind of Object.keys(KINDS)) {
      item[kind].forEach(([s, e], i) => {
        const seg = el("div", {
          class: `tl-seg ${KINDS[kind].css}${q === currentQ ? " sel" : ""}`,
          style: `left:${pct(s, 0, dur)};width:${pct(e, s, dur)}`,
          title: `Câu ${q}: ${KINDS[kind].label} ${fmt(s)} → ${fmt(e)}`,
          "data-q": String(q),
        });
        if (kind === "play" && i === 0) seg.append(el("span", { class: "tl-q" }, String(q)));
        parts.push(seg);
      });
    }
  }
  parts.push(el("div", { class: "tl-head", id: "tl-head-o", style: `left:${pct(video.currentTime, 0, dur)}` }));
  box.replaceChildren(...parts);
}

/** Window of the zoomed track: the current question's marks plus a little margin. */
function detailWindow() {
  const item = items[currentQ];
  const times = [...item.play, ...item.sample_answer, ...item.teacher_review].flat();
  for (const k of Object.keys(COUNTDOWNS)) if (item[k] !== undefined) times.push(item[k]);
  const dur = Number.isFinite(video.duration) ? video.duration : 0;
  if (!times.length) {
    const t = video.currentTime;
    return [Math.max(0, t - 15), Math.max(30, Math.min(dur || t + 15, t + 15))];
  }
  const t0 = Math.max(0, Math.min(...times) - DETAIL_PAD_S);
  const t1 = Math.min(dur || Infinity, Math.max(...times) + DETAIL_PAD_S);
  return [t0, Math.max(t1, t0 + 5)];
}

let detailSpan = [0, 30];

function renderDetail() {
  const box = $("#tl-detail");
  const [t0, t1] = (detailSpan = detailWindow());
  const span = t1 - t0;
  const item = items[currentQ];
  const parts = [el("span", { class: "tl-tick start" }, fmt(t0)), el("span", { class: "tl-tick end" }, fmt(t1))];
  for (const kind of Object.keys(KINDS)) {
    item[kind].forEach(([s, e], idx) => {
      const seg = el("div", { class: `tl-seg ${KINDS[kind].css} sel`, style: `left:${pct(s, t0, span)};width:${pct(e, s, span)}` });
      for (const edge of [0, 1]) {
        const handle = el("div", {
          class: `tl-handle ${edge ? "end" : "start"}`,
          title: `Kéo để chỉnh ${edge ? "kết thúc" : "bắt đầu"} ${KINDS[kind].label.toLowerCase()} ${idx + 1}`,
        });
        handle.addEventListener("pointerdown", (ev) => startDrag(ev, { kind, idx, edge }));
        seg.append(handle);
      }
      parts.push(seg);
    });
  }
  for (const [k, { flag, label }] of Object.entries(COUNTDOWNS)) {
    if (item[k] === undefined) continue;
    const mk = el("div", { class: "tl-flag", style: `left:${pct(item[k], t0, span)}`, title: `Kéo để chỉnh đồng hồ ${label.toLowerCase()}` }, el("span", {}, flag));
    mk.addEventListener("pointerdown", (ev) => startDrag(ev, { countdown: k }));
    parts.push(mk);
  }
  parts.push(el("div", { class: "tl-head", id: "tl-head-d", style: `left:${pct(video.currentTime, t0, span)}` }));
  box.replaceChildren(...parts);
}

function renderTimeline() {
  renderOverview();
  renderDetail();
}

function movePlayheads() {
  const o = $("#tl-head-o");
  if (o && Number.isFinite(video.duration)) o.style.left = pct(video.currentTime, 0, video.duration);
  const d = $("#tl-head-d");
  if (d) d.style.left = pct(video.currentTime, detailSpan[0], detailSpan[1] - detailSpan[0]);
}

function timeAt(box, clientX, t0, span) {
  const r = box.getBoundingClientRect();
  return round(t0 + Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * span);
}

/** Drag an edge (or a countdown flag) on the zoomed track; the video follows the edge. */
function startDrag(ev, target) {
  ev.preventDefault();
  ev.stopPropagation();
  const box = $("#tl-detail");
  const [t0, t1] = detailSpan;
  const before = snapshot();
  let moved = false;
  ev.target.setPointerCapture(ev.pointerId);
  const onMove = (e) => {
    const t = timeAt(box, e.clientX, t0, t1 - t0);
    if (target.countdown) items[currentQ][target.countdown] = t;
    else if (!setEdge(target.kind, target.idx, target.edge, t)) return;
    moved = true;
    video.currentTime = t;
    renderOverview();
    // Redraw the zoomed track without changing its window while dragging.
    renderDetailFixed(t0, t1);
  };
  const onUp = () => {
    ev.target.removeEventListener("pointermove", onMove);
    ev.target.removeEventListener("pointerup", onUp);
    if (!moved) return;
    remember(before);
    render();
    scheduleSave();
  };
  ev.target.addEventListener("pointermove", onMove);
  ev.target.addEventListener("pointerup", onUp);
}

function renderDetailFixed(t0, t1) {
  const span = t1 - t0;
  const box = $("#tl-detail");
  const item = items[currentQ];
  // Move the existing elements instead of rebuilding them, so pointer capture survives.
  const segs = box.querySelectorAll(".tl-seg");
  let i = 0;
  for (const kind of Object.keys(KINDS)) {
    for (const [s, e] of item[kind]) {
      const seg = segs[i++];
      if (seg) { seg.style.left = pct(s, t0, span); seg.style.width = pct(e, s, span); }
    }
  }
  const flags = box.querySelectorAll(".tl-flag");
  let f = 0;
  for (const k of Object.keys(COUNTDOWNS)) {
    if (item[k] === undefined) continue;
    if (flags[f]) flags[f].style.left = pct(item[k], t0, span);
    f++;
  }
  movePlayheads();
}

// --- keyboard -------------------------------------------------------------------------------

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
  const control = t.tagName === "BUTTON" || t.tagName === "A" || t.tagName === "SUMMARY" ||
    (t.tagName === "INPUT" && CONTROL_INPUTS.includes(t.type));
  return control && (ev.code === "Space" || ev.key === " " || ev.key === "Enter");
}

function keyAction(ev) {
  const { code, key, shiftKey } = ev;
  const lower = key.length === 1 ? key.toLowerCase() : key;
  if (key === "?") return toggleHelp;
  if (code in CODE_TO_Q) return () => selectQ(CODE_TO_Q[code]);
  if (key in KEY_TO_Q) return () => selectQ(KEY_TO_Q[key]);
  if (code === "BracketLeft" || PLAY_START.has(key)) return () => mark("play", false);
  if (code === "BracketRight" || PLAY_END.has(key)) return () => mark("play", true);
  if (code === "KeyA" || lower === "a") return () => mark("sample_answer", shiftKey);
  if (code === "KeyT" || lower === "t") return () => mark("teacher_review", shiftKey);
  if (code === "KeyP" || lower === "p") return () => markCountdown("prep_video_start");
  if (code === "KeyR" || lower === "r") return () => markCountdown("reading_video_start");
  if (code === "Space" || key === " ") return togglePlay;
  if (key === "ArrowLeft") return () => seekBy(-1);
  if (key === "ArrowRight") return () => seekBy(1);
  if (code === "Comma" || key === ",") return () => seekBy(-0.1);
  if (code === "Period" || key === ".") return () => seekBy(0.1);
  return null;
}

function onKey(ev) {
  // Undo / redo work everywhere except inside a text box (which has its own undo).
  if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !isTextField(ev.target)) {
    const k = ev.key.toLowerCase();
    if (k === "z" && !ev.shiftKey) { ev.preventDefault(); undo(); return; }
    if (k === "y" || (k === "z" && ev.shiftKey)) { ev.preventDefault(); redo(); return; }
  }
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

function seekBy(d) {
  video.currentTime = Math.max(0, video.currentTime + d);
}

function togglePlay() {
  if (video.paused) video.play();
  else video.pause();
}

function toggleHelp() {
  const keys = $("#keys");
  keys.hidden = !keys.hidden;
  $("#help").setAttribute("aria-expanded", String(!keys.hidden));
}

function syncPlayButton() {
  const btn = $("#playpause");
  btn.replaceChildren(icon(video.paused ? "play" : "x", { size: 18 }), video.paused ? "Phát" : "Dừng");
}

// --- file -----------------------------------------------------------------------------------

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

async function main() {
  const [cfg, existing, exams] = await Promise.all([api.config(), api.timing(examId), api.exams()]);
  structure = cfg.structure;
  for (let q = 1; q <= 11; q++) items[q] = blankItem(q);
  const entry = exams.find((e) => e.id === examId);
  const name = (existing.data && existing.data.title) || (entry ? entry.title : examId);
  $("#title").textContent = `Xem & sửa đề: ${name}`;
  document.title = `Xem & sửa đề · ${name}`;
  if (existing.data && Array.isArray(existing.data.items)) {
    for (const i of existing.data.items) {
      if (!items[i.q]) continue;
      items[i.q] = { ...blankItem(i.q), ...i, text: i.text || {}, sample_answer: i.sample_answer || [], teacher_review: i.teacher_review || [] };
    }
    $("#exam-title").value = existing.data.title || "";
    $("#custom").checked = Boolean(existing.data.custom_timing);
    timerMask = existing.data.timer_mask || null;
    showActions(true);
    setSaveStatus("Đã lưu", "ok");
  } else {
    setSaveStatus("Chưa có file mốc");
  }
  video.src = api.videoUrl(examId);
  video.addEventListener("timeupdate", () => { $("#clock").textContent = fmt(video.currentTime); movePlayheads(); });
  video.addEventListener("seeked", movePlayheads);
  video.addEventListener("play", syncPlayButton);
  video.addEventListener("pause", syncPlayButton);
  video.addEventListener("loadedmetadata", () => { renderMask(); renderTimeline(); });
  document.addEventListener("keydown", onKey);
  $("#undo").addEventListener("click", undo);
  $("#redo").addEventListener("click", redo);
  $("#help").addEventListener("click", toggleHelp);
  $("#playpause").addEventListener("click", togglePlay);
  $("#back1").addEventListener("click", () => seekBy(-1));
  $("#back01").addEventListener("click", () => seekBy(-0.1));
  $("#fwd01").addEventListener("click", () => seekBy(0.1));
  $("#fwd1").addEventListener("click", () => seekBy(1));
  $("#mask-draw-btn").addEventListener("click", startMaskDrawing);
  $("#export").addEventListener("click", exportPack);
  $("#suggest").addEventListener("click", suggestMarks);
  $("#split").addEventListener("click", () => splitExam());
  $("#mask-clear").addEventListener("click", () => change(() => { timerMask = null; renderMask(); }));
  $("#custom").addEventListener("change", () => {
    const value = $("#custom").checked;
    $("#custom").checked = !value;
    change(() => { $("#custom").checked = value; });
  });
  const title = $("#exam-title");
  title.addEventListener("focus", () => { textBefore = snapshot(); });
  title.addEventListener("input", () => {
    if (textBefore !== null) { remember(textBefore); textBefore = null; }
    scheduleSave();
  });
  // Clicking the overview seeks; clicking a segment also selects its question.
  $("#tl-overview").addEventListener("click", (ev) => {
    const dur = video.duration;
    if (!Number.isFinite(dur)) return;
    const seg = ev.target.closest(".tl-seg");
    if (seg) selectQ(Number(seg.dataset.q));
    video.currentTime = timeAt($("#tl-overview"), ev.clientX, 0, dur);
  });
  $("#tl-detail").addEventListener("click", (ev) => {
    if (ev.target.closest(".tl-handle, .tl-flag")) return;
    video.currentTime = timeAt($("#tl-detail"), ev.clientX, detailSpan[0], detailSpan[1] - detailSpan[0]);
  });
  window.addEventListener("resize", renderMask);
  // Leaving with a change not yet sent: save it now.
  window.addEventListener("pagehide", () => { if (saveTimer) saveNow(); });
  updateHistoryButtons();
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
