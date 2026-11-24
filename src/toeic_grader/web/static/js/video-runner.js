// Free-video exam: plays only the marked prompt segments, then pauses the video, beeps and
// records with the app's own countdown. Sample answers and teacher review are never played
// during the exam. With ?preview=1 it runs the same flow without recording (marker check).
import { api } from "./api.js";
import { Recorder } from "./recorder.js";
import { examView, runResponse } from "./response.js";
import { $, bindMicIndicator, countdown, el, logPhase, requireMicCheck, TASK_LABELS } from "./ui.js";

const params = new URLSearchParams(location.search);
const examId = params.get("exam");
const preview = params.get("preview") === "1";
const video = $("#video");
const view = examView();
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

/** Play [start, end] and pause at `end` (within about one frame). */
async function playSegment(start, end, signal) {
  await seek(start);
  await video.play();
  await new Promise((resolve, reject) => {
    let finished = false;
    const stop = () => {
      if (finished) return;
      finished = true;
      video.pause();
      video.removeEventListener("timeupdate", onTime);
      resolve();
    };
    const onTime = () => {
      if (video.currentTime >= end - 0.02 || video.ended) stop();
    };
    const onFrame = (_now, meta) => {
      if (finished) return;
      // Stop one frame early rather than one frame late.
      const frame = 1 / 30;
      if (meta.mediaTime >= end - frame || video.ended) stop();
      else video.requestVideoFrameCallback(onFrame);
    };
    video.addEventListener("timeupdate", onTime);
    if ("requestVideoFrameCallback" in HTMLVideoElement.prototype) {
      video.requestVideoFrameCallback(onFrame);
    }
    if (signal) {
      signal.addEventListener(
        "abort",
        () => {
          finished = true;
          video.pause();
          video.removeEventListener("timeupdate", onTime);
          reject(new DOMException("aborted", "AbortError"));
        },
        { once: true },
      );
    }
  });
}

function showText(item) {
  const text = item.text || {};
  const parts = [text.context, text.reference_text, text.document_text, text.question_text]
    .filter(Boolean)
    .map((t) => el("p", {}, t));
  textPanel.replaceChildren(...parts);
  textPanel.hidden = parts.length === 0;
}

async function runItem(item, ctx) {
  const { recorder, graceS, sessionId, signal } = ctx;
  const q = item.q;
  view.setQuestion(q, TASK_LABELS[item.task]);
  showText(item);
  view.setPhase("Xem đề", "prompt");
  view.timer.textContent = "";
  logPhase("prompt", q, recorder);
  for (const [start, end] of item.play) {
    await playSegment(start, end, signal);
  }
  if (item.prep_s > 0) {
    view.setPhase("Chuẩn bị", "prep");
    logPhase("prep", q, recorder);
    await countdown(item.prep_s, view.timer, signal);
  }
  if (preview) {
    view.setPhase("Trả lời (xem thử, không ghi âm)", "response");
    logPhase("response-preview", q, recorder);
    await countdown(item.resp_s, view.timer, signal);
    return { upload: Promise.resolve(null) };
  }
  logPhase("video-check", q, recorder, { videoPaused: video.paused });
  return runResponse({ recorder, q, respS: item.resp_s, graceS, sessionId, view, signal });
}

async function main() {
  if (!examId) return;
  if (!preview && !requireMicCheck()) return;
  const [exam, cfg] = await Promise.all([api.exam(examId), api.config()]);
  $("#title").textContent = exam.title + (preview ? " (xem thử)" : "");
  video.src = api.videoUrl(examId);
  video.controls = false;
  trackFrames();
  const graceS = cfg.recording.grace_s;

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
  $("#start").hidden = false;
  window.__examState = "ready";
  await new Promise((resolve) => $("#start").addEventListener("click", resolve, { once: true }));
  $("#start").hidden = true;
  if (recorder) await recorder.resume();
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
        const { upload } = await runItem(item, { recorder, graceS, sessionId, signal: controller.signal });
        uploads.push(upload);
        pauseBtn.removeEventListener("click", onPause);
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
  view.timer.textContent = "";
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
