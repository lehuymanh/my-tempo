// The exam screen as on the real computer-based test (PLAN_UI_REDESIGN §4.5): a "Question N of
// 11" bar, the prompt in the middle and a PREPARATION / RESPONSE TIME clock at the bottom. The
// start screen (in Vietnamese) runs a 3-second microphone check at most once a day.
import { levelStats } from "./recorder.js";
import { $, el, markMicChecked, micCheckedRecently, micHints, micProblems } from "./ui.js";
export { isPractice, nextAfter, pickedQuestions, queueNote } from "./practice-queue.js";

const CLOCK_LABELS = { prep: "PREPARATION TIME", response: "RESPONSE TIME", timeup: "RESPONSE TIME" };
const MIC_CHECK_S = 3;

/**
 * View-model over the exam page. `setPhase(text, kind)` keeps a Vietnamese status for screen
 * readers and tests; the visible clock shows the English label of the real test. With
 * `autoClock`, the clock shows itself for preparation and response and hides otherwise; the
 * video exam turns that off and calls `showClock` itself.
 */
export function examView({ autoClock = true } = {}) {
  const phaseEl = $("#phase");
  const timer = $("#timer");
  const clock = $("#clock");
  const clockLabel = $("#clock-label");
  const noteEl = $("#note");
  const qEl = $("#qnum");
  let task = "";
  return {
    timer,
    clock,
    setQuestion(q, label) {
      task = `Câu ${q} (${label})`;
      qEl.textContent = `Question ${q} of 11`;
    },
    setHeading(text) {
      task = "";
      qEl.textContent = text;
    },
    setPhase(text, kind) {
      phaseEl.textContent = task && text ? `${task}: ${text}` : text;
      document.body.dataset.phase = kind;
      if (CLOCK_LABELS[kind]) clockLabel.textContent = CLOCK_LABELS[kind];
      if (autoClock) clock.hidden = !CLOCK_LABELS[kind];
    },
    showClock(on) {
      clock.hidden = !on;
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

/**
 * Pause menu of a running exam, opened by "Thoát" or Esc (PLAN_VIDEO_FIDELITY §4): nothing else
 * in Vietnamese sits on the exam screen. "Tiếp tục thi" closes it, "Thoát bài thi" leaves (answers
 * already sent stay saved), and `onRedo` (video exam) adds "Làm lại câu này".
 */
export function guardExit(isRunning, { onRedo = null, message = "Đồng hồ vẫn chạy. Các câu đã ghi vẫn được lưu nhưng bài chưa nộp." } = {}) {
  const exit = $("#exit");
  if (!exit) return;
  let menu = null;
  const open = (event) => {
    if (!isRunning() || menu) return;
    event.preventDefault();
    const keep = el("button", { type: "button", class: "primary" }, "Tiếp tục thi");
    const leave = el("button", { type: "button", class: "danger" }, "Thoát bài thi");
    const redo = onRedo && el("button", { type: "button" }, "Làm lại câu này");
    menu = el("dialog", { class: "ets-menu", "aria-labelledby": "ets-menu-title" },
      el("h2", { id: "ets-menu-title" }, "Tạm dừng bài thi?"),
      el("p", {}, message),
      el("div", { class: "actions" }, keep, redo, leave));
    const close = () => {
      menu.close();
      menu.remove();
      menu = null;
    };
    menu.addEventListener("cancel", close); // Esc inside the menu = keep going
    keep.addEventListener("click", close);
    leave.addEventListener("click", () => {
      close();
      location.href = exit.href;
    });
    if (redo) redo.addEventListener("click", () => {
      close();
      onRedo();
    });
    document.body.append(menu);
    menu.showModal();
    keep.focus();
  };
  exit.addEventListener("click", open);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") open(event);
  });
}

/** A failure that stops the exam, in `host`; a microphone problem links to the full mic check. */
export function showFatal(host, err) {
  const next = encodeURIComponent(location.pathname + location.search);
  host.replaceChildren(
    el("section", { class: "ets-fatal", role: "alert" },
      el("p", { class: "error" }, err.mic ? err.message : `Lỗi: ${err.message}`),
      err.mic ? el("a", { class: "button", href: `/mic-check.html?next=${next}` }, "Kiểm tra mic") : null),
  );
}

async function checkMic(recorder, line, meter) {
  line.replaceChildren(el("span", {}, `Đang kiểm tra mic: hãy nói thử một câu tiếng Anh trong ${MIC_CHECK_S} giây…`));
  meter.hidden = false;
  const bar = meter.firstElementChild;
  recorder.onLevel = (rms) => {
    const db = rms > 0 ? 20 * Math.log10(rms) : -120;
    bar.style.width = `${Math.max(0, Math.min(100, ((db + 60) / 60) * 100))}%`;
  };
  await recorder.resume();
  recorder.setMic(true);
  let samples;
  try {
    samples = await recorder.record(MIC_CHECK_S);
  } finally {
    recorder.setMic(false);
    recorder.onLevel = null;
    meter.hidden = true;
  }
  return levelStats(samples);
}

/**
 * Start screen: exam title, what to expect and one "Bắt đầu thi" button. The click runs the
 * microphone check when none passed today, then starts the exam; a failed check explains why and
 * offers to try again. Resolves when the exam should start.
 */
export function startGate(host, { title, bullets, recorder = null, startLabel = "Bắt đầu thi", note = null }) {
  const line = el("p", { class: "mic-line", "aria-live": "polite" });
  const meter = el("div", { class: "meter", hidden: "" }, el("div", {}));
  const start = el("button", { id: "start", class: "primary", type: "button" }, startLabel);
  const box = el("section", { class: "ets-intro", "aria-labelledby": "intro-title" },
    el("h2", { id: "intro-title" }, title),
    el("ul", {}, bullets.map((b) => el("li", {}, b))),
    line, meter,
    el("div", { class: "actions" }, start));
  host.replaceChildren(box);
  const needCheck = recorder && !micCheckedRecently();
  line.textContent = note ?? (!recorder
    ? "Xem thử: không ghi âm."
    : needCheck
      ? `Bấm "${startLabel}": app kiểm tra mic ${MIC_CHECK_S} giây rồi vào thi ngay.`
      : "Mic đã kiểm tra hôm nay.");
  start.focus();
  return new Promise((resolve) => {
    start.addEventListener("click", async function onClick() {
      if (!recorder || micCheckedRecently()) {
        start.removeEventListener("click", onClick);
        resolve();
        return;
      }
      start.disabled = true;
      let problems;
      let hints = [];
      try {
        const stats = await checkMic(recorder, line, meter);
        problems = micProblems(stats);
        hints = micHints(stats);
      } catch (err) {
        problems = [`Không mở được mic: ${err.message}. Hãy cho phép trình duyệt dùng mic.`];
      }
      start.disabled = false;
      if (!problems.length && hints.length) {
        // Usable but quiet: say so once here (never during the exam); the next click starts.
        markMicChecked();
        line.replaceChildren(...hints.map((h) => el("span", { class: "warn" }, h)));
        start.textContent = "Vẫn bắt đầu thi";
        start.focus();
        return;
      }
      if (!problems.length) {
        markMicChecked();
        start.removeEventListener("click", onClick);
        line.textContent = "Mic ổn. Bắt đầu thi.";
        resolve();
        return;
      }
      const full = `/mic-check.html?next=${encodeURIComponent(location.pathname + location.search)}`;
      line.replaceChildren(
        ...problems.map((p) => el("span", { class: "error" }, p, " ")),
        el("a", { href: full }, "Kiểm tra mic đầy đủ"),
      );
      start.textContent = "Kiểm tra lại";
    });
  });
}

/** Last screen of the test, shown briefly before the review page opens. */
export function endScreen(host, title = "End of the Speaking Test") {
  host.replaceChildren(
    el("section", { class: "ets-end" },
      el("p", { class: "ets-end-title", lang: "en" }, title),
      el("p", { class: "muted" }, "Đang lưu bài và mở trang xem lại…")),
  );
}
