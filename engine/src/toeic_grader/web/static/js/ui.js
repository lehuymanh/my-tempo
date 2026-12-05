// Shared UI helpers: countdowns, phase log, question audio, safe storage, toasts with Undo.
import { hydrateIcons, icon } from "./icons.js";

export { icon };

export const $ = (sel, root = document) => root.querySelector(sel);

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null) node.setAttribute(k, v);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(id);
          reject(new DOMException("aborted", "AbortError"));
        },
        { once: true },
      );
    }
  });
}

export function formatSeconds(s) {
  const total = Math.max(0, Math.ceil(s));
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

/** Clock of the exam screen, like the real test: 45 -> "00:00:45". */
export function formatClock(s) {
  const total = Math.max(0, Math.ceil(s));
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

/** Show `s` seconds in a timer element; `data-format="clock"` elements use the exam clock. */
export function showTime(timerEl, s) {
  if (!timerEl) return;
  timerEl.textContent = timerEl.dataset.format === "clock" ? formatClock(s) : formatSeconds(s);
}

/** Number with a Vietnamese decimal comma, e.g. fmtNum(45, 1) -> "45,0". */
export function fmtNum(value, digits = 1) {
  return Number(value).toLocaleString("vi-VN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** ISO timestamp (UTC from the server) shown in the computer's local time. */
export function fmtDateTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Wait up to `ms`, waking early on the next audio heartbeat of `ticker` (a Recorder).
 * Browsers throttle setTimeout in hidden tabs (once per second, later once per minute);
 * AudioWorklet messages keep arriving, so phase changes stay on time.
 */
function nap(ms, signal, ticker) {
  if (!ticker) return sleep(ms, signal);
  return new Promise((resolve, reject) => {
    let off = null;
    const finish = () => {
      clearTimeout(id);
      if (off) off();
      resolve();
    };
    const id = setTimeout(finish, ms);
    off = ticker.onTick(finish);
    if (signal) {
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(id);
          if (off) off();
          reject(new DOMException("aborted", "AbortError"));
        },
        { once: true },
      );
    }
  });
}

/**
 * Display a countdown in `timerEl` for `seconds` of wall-clock time; resolves at zero.
 * Pass the recorder as `ticker` so the countdown keeps running when timers are throttled.
 */
export async function countdown(seconds, timerEl, signal, ticker = null) {
  const end = performance.now() + seconds * 1000;
  while (true) {
    const left = (end - performance.now()) / 1000;
    showTime(timerEl, left);
    if (left <= 0) return;
    await nap(Math.min(200, left * 1000), signal, ticker);
  }
}

/**
 * Keep the screen awake during the exam and warn when the tab was hidden
 * (PLAN_PHASE_2 §13.3.2). Returns a function that releases the guard.
 */
export function examGuard(view, recorder) {
  let lock = null;
  let hiddenAt = null;
  const request = async () => {
    try {
      if ("wakeLock" in navigator && !document.hidden) lock = await navigator.wakeLock.request("screen");
    } catch {
      lock = null; // e.g. battery saver refuses the lock; the exam still works
    }
  };
  const onVisibility = () => {
    if (document.hidden) {
      hiddenAt = performance.now();
      logPhase("tab_hidden", null, recorder);
    } else {
      const secs = hiddenAt !== null ? (performance.now() - hiddenAt) / 1000 : 0;
      hiddenAt = null;
      logPhase("tab_visible", null, recorder, { hidden_s: secs });
      view.warn(`Cửa sổ thi đã bị ẩn ${fmtNum(secs, 1)} giây. Đừng chuyển tab hay thu nhỏ trình duyệt khi đang thi: trình duyệt có thể làm chậm đồng hồ${recorder ? " và ghi âm" : ""}.`);
      request();
    }
  };
  document.addEventListener("visibilitychange", onVisibility);
  request();
  document.body.classList.add("running"); // exam screen: hides the mic pill (CSS)
  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    document.body.classList.remove("running");
    if (lock) lock.release().catch(() => {});
  };
}

/** Phase log, read by end-to-end tests to prove the mic is closed while prompts play. */
window.__phaseLog = window.__phaseLog || [];
export function logPhase(phase, q, recorder, extra = {}) {
  window.__phaseLog.push({
    phase,
    q,
    t: performance.now(),
    micOn: recorder ? recorder.micOn : false,
    trackEnabled: recorder && recorder.track ? recorder.track.enabled : false,
    ...extra,
  });
}

export function storageGet(key) {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function storageSet(key, value) {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    /* storage unavailable: the user just repeats the mic check */
  }
}

/** Play an audio file and resolve when it ends. */
export function playAudio(url, signal) {
  return new Promise((resolve, reject) => {
    const audio = new Audio(url);
    audio.onended = () => resolve();
    audio.onerror = () => reject(new Error(`không phát được ${url}`));
    if (signal) {
      signal.addEventListener(
        "abort",
        () => {
          audio.pause();
          reject(new DOMException("aborted", "AbortError"));
        },
        { once: true },
      );
    }
    audio.play().catch(reject);
  });
}

let voicesReady = null;

/** Resolve once the browser has loaded its voice list (or after `timeoutMs`). */
export function waitForVoices(timeoutMs = 2000) {
  if (!window.speechSynthesis) return Promise.resolve([]);
  if (voicesReady) return voicesReady;
  voicesReady = new Promise((resolve) => {
    const have = window.speechSynthesis.getVoices();
    if (have.length) return resolve(have);
    const done = () => resolve(window.speechSynthesis.getVoices());
    window.speechSynthesis.addEventListener("voiceschanged", done, { once: true });
    setTimeout(done, timeoutMs);
  });
  return voicesReady;
}

function englishVoice() {
  const voices = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
  // Prefer voices installed on this computer: Edge's "Online (Natural)" voices send the text
  // to Microsoft's servers and depend on the network.
  return (
    voices.find((v) => v.lang === "en-US" && v.localService) ||
    voices.find((v) => v.lang && v.lang.startsWith("en") && v.localService) ||
    voices.find((v) => v.lang === "en-US") ||
    voices.find((v) => v.lang && v.lang.startsWith("en")) ||
    null
  );
}

function splitSentences(text) {
  const parts = text.match(/[^.!?]+[.!?]*\s*/g) || [text];
  return parts.map((p) => p.trim()).filter(Boolean);
}

function estimateMs(text) {
  return Math.max(1200, (text.split(/\s+/).length / 2.5) * 1000);
}

/** Speak one sentence; resolves "ok", or "nostart" if speech did not begin within 2 s. */
function speakOnce(text, voice, signal) {
  return new Promise((resolve, reject) => {
    const synth = window.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = 0.95;
    let started = false;
    const startGuard = setTimeout(() => {
      if (!started) finish("nostart");
    }, 2000);
    const endGuard = setTimeout(() => finish("ok"), estimateMs(text) * 2 + 3000);
    function finish(result) {
      clearTimeout(startGuard);
      clearTimeout(endGuard);
      if (result === "nostart" && (synth.speaking || synth.pending)) synth.cancel();
      resolve(result);
    }
    utterance.onstart = () => {
      started = true;
    };
    utterance.onend = () => finish("ok");
    utterance.onerror = () => finish(started ? "ok" : "nostart");
    if (signal) {
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(startGuard);
          clearTimeout(endGuard);
          synth.cancel();
          reject(new DOMException("aborted", "AbortError"));
        },
        { once: true },
      );
    }
    // Only cancel when something is still queued: cancel() right before speak() can
    // swallow the new utterance in some browsers.
    if (synth.speaking || synth.pending) synth.cancel();
    synth.speak(utterance);
  });
}

/**
 * Read `text` with the computer's English voice (Web Speech API), sentence by sentence.
 * If speech does not start, retry once, then fall back to showing the text and waiting the
 * estimated reading time, so the exam never hangs (PLAN_PHASE_2 §13.3.6).
 * `onFallback(text)` lets the caller display the text.
 */
export async function speak(text, signal, onFallback = null) {
  await waitForVoices();
  const voice = englishVoice();
  if (!window.speechSynthesis || !voice) {
    if (onFallback) onFallback(text);
    return sleep(estimateMs(text), signal);
  }
  for (const sentence of splitSentences(text)) {
    let result = await speakOnce(sentence, voice, signal);
    if (result === "nostart") result = await speakOnce(sentence, voice, signal);
    if (result === "nostart") {
      if (onFallback) onFallback(text);
      logPhase("tts_fallback", null, null);
      return sleep(estimateMs(text), signal);
    }
  }
  return undefined;
}

/** Keep the on-screen mic indicator in sync with the real track state. */
export function bindMicIndicator(recorder, indicator) {
  recorder.onMicChange = (on) => {
    indicator.classList.toggle("on", on);
    indicator.textContent = on ? "Mic đang ghi" : "Mic tắt";
  };
  recorder.onMicChange(recorder.micOn);
}

/* Microphone check. A pass is remembered for the browser session and for the rest of the day
   (PLAN_UI_REDESIGN §4.5), so the start screen runs the 3-second check at most once a day. */

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function micCheckedRecently() {
  if (storageGet("micChecked") === "1") return true;
  try {
    return window.localStorage.getItem("micCheckedOn") === today();
  } catch {
    return false;
  }
}

export function markMicChecked() {
  storageSet("micChecked", "1");
  try {
    window.localStorage.setItem("micCheckedOn", today());
  } catch {
    /* storage unavailable: the check simply runs again next time */
  }
}

/** Judge a test recording; returns Vietnamese problems (empty when the mic is fine). */
// Speech loudness bands (dBFS on voiced frames). Below QUIET the answer is still usable (the
// recogniser copes down to about -45 dBFS) but quiet; a good level is about -26 to -18.
export const MIC_QUIET_DBFS = -35;
export const MIC_LOUD_DBFS = -18;

/** Advice that does not stop the exam (PLAN_VIDEO_FIDELITY §3, V1). */
export function micHints(stats) {
  if (stats.speechDbfs === null || stats.speechDbfs === undefined || stats.speechDbfs >= MIC_QUIET_DBFS) return [];
  return [
    `Bạn nói hơi nhỏ (khoảng ${fmtNum(stats.speechDbfs, 0)} dBFS). Nói to hơn một chút, hoặc tăng mic trong ` +
    "Windows: Cài đặt → Hệ thống → Âm thanh → chọn mic → Âm lượng đầu vào.",
  ];
}

export function micProblems(stats) {
  const problems = [];
  if (stats.peak < 0.001) problems.push("Không thu được tín hiệu. Kiểm tra mic đã cắm và được chọn đúng.");
  else if (stats.rmsDbfs < -45) problems.push("Tiếng quá nhỏ. Tăng âm lượng mic hoặc ngồi gần hơn.");
  if (stats.clippedRatio > 0.01) problems.push("Tiếng bị rè (quá to). Giảm âm lượng mic hoặc ngồi xa hơn.");
  return problems;
}

export const TASK_LABELS = {
  read_aloud: "Đọc to đoạn văn",
  describe_picture: "Mô tả tranh",
  respond_questions: "Trả lời câu hỏi",
  respond_info: "Trả lời dựa trên thông tin",
  express_opinion: "Nêu quan điểm",
};

/* Toasts: a short note about what just happened, with Undo when the action can be reversed
   (PLAN_UI_REDESIGN §1: undo instead of "are you sure?" boxes). */

let toastRegion = null;
const pendingToasts = new Set();

function region() {
  if (toastRegion && document.body.contains(toastRegion)) return toastRegion;
  toastRegion = el("div", { class: "toast-region", role: "status", "aria-live": "polite" });
  document.body.append(toastRegion);
  return toastRegion;
}

/**
 * Show `message` for `timeout` ms. With `undo`, an "Hoàn tác" button calls it instead of
 * `onCommit`; otherwise `onCommit` runs when the toast closes (time out, close button, or the
 * page being left), so a deferred action such as a delete always either happens or is undone.
 */
export function toast(message, { undo = null, onCommit = null, timeout = 6000, iconName = null } = {}) {
  let settled = false;
  let timer = null;
  const node = el("div", { class: "toast" });
  const settle = (undone) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    pendingToasts.delete(handle);
    node.classList.add("leaving");
    setTimeout(() => node.remove(), 160);
    if (undone) undo();
    else if (onCommit) onCommit();
  };
  const handle = { dismiss: () => settle(false), commitNow: () => settle(false), node };
  if (iconName) node.append(icon(iconName));
  node.append(el("span", { class: "toast-text" }, message));
  if (undo) {
    const undoBtn = el("button", { type: "button", class: "toast-undo", onclick: () => settle(true) }, icon("undo-2", { size: 18 }), "Hoàn tác");
    node.append(undoBtn);
  }
  node.append(el("button", { type: "button", class: "icon-only", "aria-label": "Đóng thông báo", onclick: () => settle(false) }, icon("x", { size: 18 })));
  region().append(node);
  pendingToasts.add(handle);
  if (timeout > 0) timer = setTimeout(() => settle(false), timeout);
  return handle;
}

// Leaving the page commits whatever is still waiting for an Undo.
window.addEventListener("pagehide", () => {
  for (const handle of [...pendingToasts]) handle.commitNow();
});

hydrateIcons();
