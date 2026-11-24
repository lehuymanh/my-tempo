// Shared UI helpers: countdowns, phase log, question audio, safe storage.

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

/** Display a countdown in `timerEl` for `seconds`; resolves when it reaches zero. */
export async function countdown(seconds, timerEl, signal) {
  const end = performance.now() + seconds * 1000;
  while (true) {
    const left = (end - performance.now()) / 1000;
    if (timerEl) timerEl.textContent = formatSeconds(left);
    if (left <= 0) return;
    await sleep(Math.min(200, left * 1000), signal);
  }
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

function englishVoice() {
  const voices = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
  return (
    voices.find((v) => v.lang === "en-US" && v.localService) ||
    voices.find((v) => v.lang === "en-US") ||
    voices.find((v) => v.lang && v.lang.startsWith("en")) ||
    null
  );
}

/**
 * Read `text` with the system's en-US voice (Web Speech API). Falls back to waiting the
 * estimated reading time when no English voice exists, so the exam never hangs.
 */
export function speak(text, signal) {
  const estimateMs = Math.max(1500, (text.split(/\s+/).length / 2.5) * 1000);
  const voice = englishVoice();
  if (!window.speechSynthesis || !voice) return sleep(estimateMs, signal);
  return new Promise((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = 0.95;
    const guard = setTimeout(done, estimateMs * 2 + 3000);
    function done() {
      clearTimeout(guard);
      resolve();
    }
    utterance.onend = done;
    utterance.onerror = done;
    if (signal) {
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(guard);
          window.speechSynthesis.cancel();
          reject(new DOMException("aborted", "AbortError"));
        },
        { once: true },
      );
    }
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  });
}

/** Keep the on-screen mic indicator in sync with the real track state. */
export function bindMicIndicator(recorder, indicator) {
  recorder.onMicChange = (on) => {
    indicator.classList.toggle("on", on);
    indicator.textContent = on ? "Mic đang ghi" : "Mic tắt";
  };
  recorder.onMicChange(recorder.micOn);
}

export function requireMicCheck() {
  if (storageGet("micChecked") === "1") return true;
  const next = encodeURIComponent(location.pathname + location.search);
  location.replace(`/mic-check.html?next=${next}`);
  return false;
}

export const TASK_LABELS = {
  read_aloud: "Đọc to đoạn văn",
  describe_picture: "Mô tả tranh",
  respond_questions: "Trả lời câu hỏi",
  respond_info: "Trả lời dựa trên thông tin",
  express_opinion: "Nêu quan điểm",
};
