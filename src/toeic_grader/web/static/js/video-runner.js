// Free-video exam: plays only the marked prompt segments, then pauses the video, beeps and
// records with the app's own countdown. Sample answers and teacher review are never played
// during the exam. With ?preview=1 it runs the same flow without recording (marker check).
// The page uses the real test's frame (PLAN_UI_REDESIGN §4.5); the video's own screens fill it.
import { api } from "./api.js";
import { endScreen, examView, guardExit, startGate } from "./exam-shell.js";
import { Recorder } from "./recorder.js";
import { askRedo, runResponse } from "./response.js";
import { countdownPlan, placeOverVideo } from "./video-tools.js";
import {
  $,
  bindMicIndicator,
  countdown,
  examGuard,
  logPhase,
  showTime,
  TASK_LABELS,
} from "./ui.js";

const params = new URLSearchParams(location.search);
const examId = params.get("exam");
const preview = params.get("preview") === "1";
const video = $("#video");
const view = examView({ autoClock: false });
// Where ETS-style videos print their PREPARATION TIME box (share of the picture). The app's own
// clock is laid over it from the moment the countdown starts, so the learner sees one clock
// counting the official time, also while the app tops up a short countdown or records.
const CLOCK_RECT = { x: 0.408, y: 0.819, w: 0.184, h: 0.097 };
let overlayClock = true;

function placeClock() {
  placeOverVideo(view.clock, video, CLOCK_RECT);
  view.clock.style.setProperty("--clock-h", view.clock.style.height);
}

/** Show or hide the app's clock over the video (not used when the exam has a timer mask). */
function clockOn(on) {
  view.showClock(overlayClock && on);
  if (overlayClock && on) placeClock();
}
const textPanel = $("#text-panel");
window.__examState = "loading";
window.__videoLog = [];

/** Log every rendered frame's media time so tests can prove skipped parts never play. */
function trackFrames() {
  if (!("requestVideoFrameCallback" in HTMLVideoElement.prototype)) return;
  const onFrame = (_now, meta) => {
    if (!video.paused) window.__videoLog.push(meta.mediaTime);
    video.requestVideoFrameCallback(onFrame);
  };
  video.requestVideoFrameCallback(onFrame);
}

function seek(time) {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - time) < 0.001) return resolve();
    video.addEventListener("seeked", () => resolve(), { once: true });
    video.currentTime = time;
  });
}

/** Play [start, end] and pause at `end` (within about one frame). `onTime(t)` sees playback. */
async function playSegment(start, end, signal, onTime = null) {
  await seek(start);
  await video.play();
  await new Promise((resolve, reject) => {
    let finished = false;
    const stop = () => {
      if (finished) return;
      finished = true;
      video.pause();
      video.removeEventListener("timeupdate", onTimeUpdate);
      resolve();
    };
    const onTimeUpdate = () => {
      if (onTime) onTime(video.currentTime);
      if (video.currentTime >= end - 0.02 || video.ended) stop();
    };
    const onFrame = (_now, meta) => {
      if (finished) return;
      // Stop one frame early rather than one frame late.
      const frame = 1 / 30;
      if (meta.mediaTime >= end - frame || video.ended) stop();
      else video.requestVideoFrameCallback(onFrame);
    };
    video.addEventListener("timeupdate", onTimeUpdate);
    if ("requestVideoFrameCallback" in HTMLVideoElement.prototype) {
      video.requestVideoFrameCallback(onFrame);
    }
    if (signal) {
      signal.addEventListener(
        "abort",
        () => {
          finished = true;
          video.pause();
          video.removeEventListener("timeupdate", onTimeUpdate);
          reject(new DOMException("aborted", "AbortError"));
        },
        { once: true },
      );
    }
  });
}

/** Cover the timer printed in the video with the app's own clock (PLAN_PHASE_2 §12). */
function setupTimerMask(mask) {
  const box = $("#timer-mask");
  if (!mask || !box) return;
  const place = () => placeOverVideo(box, video, mask);
  box.hidden = false;
  video.addEventListener("loadedmetadata", place);
  window.addEventListener("resize", place);
  place();
  // Mirror the exam clock into the mask.
  new MutationObserver(() => { box.textContent = view.timer.textContent; })
    .observe(view.timer, { childList: true, characterData: true, subtree: true });
}

/**
 * Play a prompt segment whose countdown starts inside the video at `mark`, then complete the
 * countdown to `targetS` with the video frozen (PLAN_PHASE_2 §12). The app's clock takes over
 * from the mark, so the learner always gets the standard time even if the video was cut.
 */
async function playWithCountdown(seg, mark, targetS, phase, ctx) {
  const { recorder, signal, q } = ctx;
  const plan = countdownPlan([seg], mark, targetS);
  const [start, end] = seg;
  let started = false;
  const begin = () => {
    started = true;
    view.setPhase(phase.label, phase.kind);
    clockOn(true);
    logPhase(phase.log, q, recorder, { from_video: true, plan });
  };
  await playSegment(start, plan.cutAt ?? end, signal, (t) => {
    if (t < mark) return;
    if (!started) begin();
    showTime(view.timer, targetS - (t - mark));
  });
  if (!started) begin();
  logPhase(`${phase.log}_topup`, q, recorder, { topup_s: plan.topupS });
  if (plan.topupS > 0) await countdown(plan.topupS, view.timer, signal, recorder);
}

async function runItem(item, ctx) {
  const { recorder, graceS, sessionId, signal } = ctx;
  const q = item.q;
  view.setQuestion(q, TASK_LABELS[item.task]);
  // The video shows the prompt itself; no text panel, so questions 8-10 stay heard-only as in
  // the real test.
  textPanel.hidden = true;
  view.setPhase("Xem đề", "prompt");
  clockOn(false);
  logPhase("prompt", q, recorder);
  const last = item.play.length - 1;
  let prepDone = false;
  for (let i = 0; i <= last; i++) {
    const seg = item.play[i];
    const inSeg = (m) => m !== undefined && m >= seg[0] - 1e-6 && m < seg[1];
    if (q === 8 && inSeg(item.reading_video_start)) {
      await playWithCountdown(seg, item.reading_video_start, ctx.readingS,
        { label: "Đọc tài liệu", kind: "prep", log: "reading" }, { recorder, signal, q });
      view.setPhase("Xem đề", "prompt");
      clockOn(false);
    } else if (i === last && item.prep_s > 0 && inSeg(item.prep_video_start)) {
      await playWithCountdown(seg, item.prep_video_start, item.prep_s,
        { label: "Chuẩn bị", kind: "prep", log: "prep" }, { recorder, signal, q });
      prepDone = true;
    } else {
      await playSegment(seg[0], seg[1], signal);
    }
  }
  if (item.prep_s > 0 && !prepDone) {
    view.setPhase("Chuẩn bị", "prep");
    clockOn(true);
    logPhase("prep", q, recorder);
    await countdown(item.prep_s, view.timer, signal, recorder);
  }
  if (preview) {
    view.setPhase("Trả lời (xem thử, không ghi âm)", "response");
    clockOn(true);
    logPhase("response-preview", q, recorder);
    await countdown(item.resp_s, view.timer, signal);
    return { upload: Promise.resolve(null) };
  }
  logPhase("video-check", q, recorder, { videoPaused: video.paused });
  clockOn(true);
  return runResponse({ recorder, q, respS: item.resp_s, graceS, sessionId, view, signal });
}

async function main() {
  if (!examId) return;
  guardExit(() => window.__examState === "running" && !preview);
  const [exam, cfg] = await Promise.all([api.exam(examId), api.config()]);
  document.title = `${exam.title}${preview ? " (xem thử)" : ""} · Làm bài`;
  video.src = api.videoUrl(examId);
  video.controls = false;
  trackFrames();
  const graceS = cfg.recording.grace_s;
  const readingS = cfg.structure.info_reading_s;
  setupTimerMask(exam.data.timer_mask);
  overlayClock = !exam.data.timer_mask;
  video.addEventListener("loadedmetadata", () => { if (!view.clock.hidden) placeClock(); });
  window.addEventListener("resize", () => { if (!view.clock.hidden) placeClock(); });

  let recorder = null;
  if (!preview) {
    recorder = new Recorder();
    await recorder.init();
    bindMicIndicator(recorder, $("#mic"));
    window.__recorder = recorder;
  } else {
    $("#mic").textContent = "Xem thử: không ghi âm";
  }

  view.setPhase("Sẵn sàng", "idle");
  const gate = startGate($("#intro"), {
    title: exam.title + (preview ? " (xem thử)" : ""),
    bullets: preview
      ? ["Chạy đúng như khi thi nhưng không ghi âm, để kiểm tra mốc và thời gian từng câu."]
      : [
          "Video phát phần đề của từng câu; trả lời mẫu và phần chữa trong video không được phát.",
          "Hết thời gian chuẩn bị app phát tiếng bíp và ghi âm. Đồng hồ trên màn luôn theo thời gian chuẩn ETS; video ngắn hơn thì app đếm bù.",
          "Đừng đóng hay tải lại trang khi đang thi.",
        ],
    recorder,
    startLabel: preview ? "Xem thử" : "Bắt đầu thi",
  });
  window.__examState = "ready";
  await gate;
  $("#intro").replaceChildren();
  $("#video-wrap").hidden = false;
  if (recorder) await recorder.resume();
  const releaseGuard = preview ? () => {} : examGuard(view, recorder);
  window.__examState = "running";

  const sessionId = preview ? null : (await api.createSession(examId)).session_id;
  window.__sessionId = sessionId;
  const uploads = [];
  const pauseBtn = $("#pause");
  pauseBtn.hidden = false;

  for (const item of exam.data.items) {
    while (true) {
      const controller = new AbortController();
      const onPause = () => controller.abort();
      pauseBtn.addEventListener("click", onPause, { once: true });
      try {
        const { upload, problem } = await runItem(item, { recorder, graceS, readingS, sessionId, signal: controller.signal });
        pauseBtn.removeEventListener("click", onPause);
        if (problem && params.get("noredo") !== "1") {
          upload.catch(() => {});
          logPhase("redo_offer", item.q, recorder, { problem });
          textPanel.hidden = false;
          if (await askRedo(textPanel, item.q, problem)) {
            await upload.catch(() => {}); // the redo overwrites the first upload
            logPhase("redo", item.q, recorder);
            continue;
          }
        }
        uploads.push(upload);
        break;
      } catch (err) {
        pauseBtn.removeEventListener("click", onPause);
        if (err.name !== "AbortError") throw err;
        if (recorder) recorder.setMic(false);
        video.pause();
        view.setPhase("Tạm dừng", "idle");
        view.note(`Đã hủy câu ${item.q}. Bấm "Tiếp tục" để làm lại câu này từ đầu.`);
        const resume = $("#resume");
        resume.hidden = false;
        await new Promise((r) => resume.addEventListener("click", r, { once: true }));
        resume.hidden = true;
        view.note("");
      }
    }
  }
  pauseBtn.hidden = true;
  view.setPhase("Đang lưu", "idle");
  clockOn(false);
  $("#video-wrap").hidden = true;
  textPanel.hidden = true;
  view.setHeading("TOEIC Speaking");
  endScreen($("#intro"));
  const results = await Promise.allSettled(uploads);
  if (preview) {
    view.setPhase("Xem thử xong", "idle");
    window.__examState = "done";
    return;
  }
  const failed = results.filter((r) => r.status === "rejected");
  if (failed.length) {
    view.note(`Có ${failed.length} câu chưa lưu được. Kiểm tra server rồi tải lại trang.`);
    window.__examState = "error";
    return;
  }
  await api.finish(sessionId);
  releaseGuard();
  recorder.close();
  window.__examState = "done";
  // noredirect=1 keeps the page (and its phase log) open; used by end-to-end tests.
  if (params.get("noredirect") !== "1") {
    location.href = `/review.html?session=${encodeURIComponent(sessionId)}`;
  }
}

main().catch((err) => {
  window.__examState = "error";
  window.__examError = String(err);
  view.note(`Lỗi: ${err.message}`);
});
