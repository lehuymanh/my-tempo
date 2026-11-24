// Marker screen: build <video>.timing.json with keyboard shortcuts.
import { api } from "./api.js";
import { $, el, TASK_LABELS } from "./ui.js";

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
  const prepIncluded = el("input", { type: "checkbox", id: "prep-included" });
  prepIncluded.checked = item.prep_s === 0;
  prepIncluded.addEventListener("change", () => {
    item.prep_s = prepIncluded.checked ? 0 : spec.prep_s;
    render();
  });
  const resp = el("input", { type: "number", min: "1", step: "1", value: item.resp_s });
  resp.addEventListener("change", () => { item.resp_s = Number(resp.value); });
  const textFields = ["question_text", "reference_text", "context", "document_text"].map((key) => {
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
    el("p", {}, el("label", {}, prepIncluded, ` Video đã có sẵn thời gian chuẩn bị (app không đếm thêm; chuẩn: ${spec.prep_s} s)`)),
    el("p", {}, "Thời gian trả lời: ", resp, ` giây (chuẩn: ${spec.resp_s} s)`),
    el("details", {}, el("summary", {}, "Text đề (không bắt buộc, giúp chấm nội dung tốt hơn)"), ...textFields),
  );
}

function buildTiming() {
  return {
    video: "",
    title: $("#exam-title").value.trim() || undefined,
    custom_timing: $("#custom").checked || undefined,
    items: Object.values(items).map((i) => {
      const out = { q: i.q, task: i.task, play: i.play, prep_s: i.prep_s, resp_s: i.resp_s };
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
    $("#preview").href = `/video-exam.html?exam=${encodeURIComponent(examId)}&preview=1`;
    $("#preview").hidden = false;
  }
  video.src = api.videoUrl(examId);
  video.addEventListener("timeupdate", () => { $("#clock").textContent = fmt(video.currentTime); });
  document.addEventListener("keydown", onKey);
  $("#save").addEventListener("click", save);
  render();
  window.__markerReady = true;
}

main().catch((err) => message(err.message, "error"));
