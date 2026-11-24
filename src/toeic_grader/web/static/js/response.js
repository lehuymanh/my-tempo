// One response window: beep, record resp_s (+ grace tail), upload. Shared by both exam modes.
import { api } from "./api.js";
import { beep } from "./beep.js";
import { encodeWav, TARGET_RATE } from "./recorder.js";
import { countdown, logPhase } from "./ui.js";

/**
 * Runs beep -> response window -> grace tail. The main file stops exactly at resp_s like the
 * real test; the grace tail goes into a separate file used only to flag speaking overtime.
 * Resolves once recording ends with `{ upload }`, so the next question can start while the
 * upload finishes in the background.
 */
export async function runResponse({ recorder, q, respS, graceS, sessionId, view, signal }) {
  recorder.setMic(true);
  logPhase("beep", q, recorder);
  await beep(recorder.ctx);
  const beepEnd = performance.now();
  view.setPhase("Trả lời", "response");
  logPhase("response", q, recorder);
  const recording = recorder.record(respS + graceS, signal);
  recording.catch(() => {}); // handled by the await below; avoids an unhandled rejection on abort
  await countdown(respS, view.timer, signal);
  if (graceS > 0) {
    view.setPhase("Hết giờ", "timeup");
    view.note(`Đang ghi thêm ${graceS} giây để kiểm tra nói quá giờ (phần này không được chấm).`);
    logPhase("grace", q, recorder);
  }
  const samples = await recording;
  recorder.setMic(false);
  logPhase("closed", q, recorder);
  view.note("");
  const split = Math.round(respS * TARGET_RATE);
  const main = encodeWav(samples.subarray(0, split));
  const tail = graceS > 0 ? encodeWav(samples.subarray(split)) : null;
  if (!sessionId) return { upload: Promise.resolve(null) };
  const meta = {
    resp_s: respS,
    grace_s: graceS,
    context_rate: recorder.rate,
    beep_end_ms: beepEnd,
    user_agent: navigator.userAgent,
  };
  return { upload: uploadWithRetry(() => api.uploadItem(sessionId, q, main, tail, meta)) };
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
    },
  };
}
