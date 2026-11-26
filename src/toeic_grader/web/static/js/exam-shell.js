// The exam screen as on the real computer-based test (PLAN_UI_REDESIGN §4.5): a "Question N of
// 11" bar, the prompt in the middle and a PREPARATION / RESPONSE TIME clock at the bottom. The
// start screen (in Vietnamese) runs a 3-second microphone check at most once a day.
import { levelStats } from "./recorder.js";
import { $, el, markMicChecked, micCheckedRecently, micProblems } from "./ui.js";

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

/** Ask before leaving a running exam: answers already sent stay saved, the test is not finished. */
export function guardExit(isRunning) {
  const exit = $("#exit");
  if (!exit) return;
  exit.addEventListener("click", (event) => {
    if (isRunning() && !window.confirm("Thoát bài thi? Các câu đã ghi vẫn được lưu nhưng bài chưa nộp.")) {
      event.preventDefault();
    }
  });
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
  return micProblems(levelStats(samples));
}

/**
 * Start screen: exam title, what to expect and one "Bắt đầu thi" button. The click runs the
 * microphone check when none passed today, then starts the exam; a failed check explains why and
 * offers to try again. Resolves when the exam should start.
 */
export function startGate(host, { title, bullets, recorder = null, startLabel = "Bắt đầu thi" }) {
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
  line.textContent = !recorder
    ? "Xem thử: không ghi âm."
    : needCheck
      ? `Bấm "${startLabel}": app kiểm tra mic ${MIC_CHECK_S} giây rồi vào thi ngay.`
      : "Mic đã kiểm tra hôm nay.";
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
      try {
        problems = await checkMic(recorder, line, meter);
      } catch (err) {
        problems = [`Không mở được mic: ${err.message}. Hãy cho phép trình duyệt dùng mic.`];
      }
      start.disabled = false;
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
export function endScreen(host) {
  host.replaceChildren(
    el("section", { class: "ets-end" },
      el("p", { class: "ets-end-title", lang: "en" }, "End of the Speaking Test"),
      el("p", { class: "muted" }, "Đang lưu bài và mở trang xem lại…")),
  );
}
