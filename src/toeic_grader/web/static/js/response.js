// One response window: beep, record resp_s (+ grace tail), upload. Shared by both exam modes.
import { api } from "./api.js";
import { beep } from "./beep.js";
import { countCaptureGlitches, encodeWav, pageDiagnostics, TARGET_RATE } from "./recorder.js";
import { formatSeconds, logPhase } from "./ui.js";

// Offer to redo a question when its recording looks damaged (PLAN_PHASE_2 §13.3.4).
const MAX_SHORTFALL_S = 0.2;
const MAX_GLITCHES = 5;

/**
 * Runs beep -> response window -> grace tail. The main file stops exactly at resp_s like the
 * real test; the grace tail goes into a separate file used only to flag speaking overtime.
 *
 * The "Trả lời" clock is driven by the number of samples the worklet has recorded, so the
 * clock and the file always agree: if the audio stream stalls, the clock slows down with it
 * instead of reaching zero and freezing on "Hết giờ" (PLAN_PHASE_2 §13.3.1).
 *
 * Resolves once recording ends with `{ upload, problem }`; the upload finishes in the
 * background. `problem` is a Vietnamese description when the recording looks damaged.
 */
export async function runResponse({ recorder, q, respS, graceS, sessionId, view, signal }) {
  recorder.setMic(true);
  logPhase("beep", q, recorder);
  await beep(recorder.ctx);
  const beepEnd = performance.now();
  view.setPhase("Trả lời", "response");
  view.timer.textContent = formatSeconds(respS);
  let timeUp = false;
  const recording = recorder.recordWindow(respS + graceS, {
    signal,
    guard: true,
    marks: [respS],
    onOpen: () => logPhase("response", q, recorder),
    onProgress: (recorded) => {
      if (!timeUp) view.timer.textContent = formatSeconds(respS - recorded);
    },
    onMark: () => {
      timeUp = true;
      view.timer.textContent = formatSeconds(0);
      if (graceS > 0) {
        view.setPhase("Hết giờ", "timeup");
        view.note(`Đang ghi thêm ${graceS} giây để kiểm tra nói quá giờ (phần này không được chấm).`);
        logPhase("grace", q, recorder);
      }
    },
  });
  const { samples, diag } = await recording;
  recorder.setMic(false);
  logPhase("closed", q, recorder, { diag });
  view.note("");
  const split = Math.round(respS * TARGET_RATE);
  const mainSamples = samples.subarray(0, split);
  const glitches = countCaptureGlitches(mainSamples);
  const main = encodeWav(mainSamples);
  const tail = graceS > 0 ? encodeWav(samples.subarray(split)) : null;
  const page = pageDiagnostics();
  const meta = {
    resp_s: respS,
    grace_s: graceS,
    beep_end_ms: beepEnd,
    user_agent: navigator.userAgent,
    ...diag,
    capture_glitches_client: glitches,
    page_hidden_total_ms: Math.round(page.hiddenMs),
    page_long_task_total_ms: Math.round(page.longTaskMs),
  };
  let problem = null;
  if (diag.shortfall_s !== null && diag.shortfall_s > MAX_SHORTFALL_S) {
    problem = `trình duyệt thu thiếu khoảng ${diag.shortfall_s.toFixed(1)} giây âm thanh (máy đang bận)`;
  } else if (glitches >= MAX_GLITCHES) {
    problem = `bản ghi bị giật ${glitches} chỗ (trình duyệt rớt âm thanh)`;
  }
  if (!sessionId) return { upload: Promise.resolve(null), problem, meta };
  return { upload: uploadWithRetry(() => api.uploadItem(sessionId, q, main, tail, meta)), problem, meta };
}

/** Ask whether to redo a damaged question. Resolves true to redo. */
export function askRedo(content, q, problem) {
  return new Promise((resolve) => {
    const box = document.createElement("div");
    box.className = "card redo";
    box.setAttribute("role", "alertdialog");
    const p = document.createElement("p");
    p.textContent = `Câu ${q} ghi âm bị lỗi: ${problem}. Làm lại câu này không?`;
    const redo = document.createElement("button");
    redo.className = "primary";
    redo.textContent = "Làm lại câu này";
    const keep = document.createElement("button");
    keep.textContent = "Giữ bản ghi, làm tiếp";
    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(redo, keep);
    box.append(p, actions);
    content.replaceChildren(box);
    redo.addEventListener("click", () => resolve(true), { once: true });
    keep.addEventListener("click", () => resolve(false), { once: true });
    redo.focus();
  });
}

async function uploadWithRetry(fn, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (err.status && err.status < 500) break;
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
  }
  throw lastErr;
}

/** Small view-model over the exam page's header elements. */
export function examView() {
  const phaseEl = document.getElementById("phase");
  const timer = document.getElementById("timer");
  const noteEl = document.getElementById("note");
  const qEl = document.getElementById("qnum");
  return {
    timer,
    setQuestion(q, label) {
      qEl.textContent = `Câu ${q}/11 · ${label}`;
    },
    setPhase(text, kind) {
      phaseEl.textContent = text;
      document.body.dataset.phase = kind;
    },
    note(text) {
      noteEl.textContent = text;
      noteEl.classList.remove("warn-note");
    },
    warn(text) {
      noteEl.textContent = text;
      noteEl.classList.add("warn-note");
    },
  };
}
