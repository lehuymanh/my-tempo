// Recording stability test (PLAN_PHASE_2 §13.3.3): compares capture modes on this computer.
import { countCaptureGlitches, preferredCaptureMode, Recorder } from "./recorder.js";
import { $, el, fmtNum } from "./ui.js";

const MODE_LABELS = {
  context16k: "(1) Trình duyệt chuyển 16 kHz",
  native: "(2) Tần số gốc, app chuyển",
  processor: "(3) Đồng hồ của mic",
};
let controller = null;

function showCurrent() {
  $("#current").textContent = `Đang dùng khi thi: ${MODE_LABELS[preferredCaptureMode()]}`;
}

async function runRecorderMode(mode, seconds, signal) {
  const recorder = new Recorder({ mode });
  await recorder.init();
  await recorder.resume();
  recorder.setMic(true);
  const start = performance.now();
  const tick = setInterval(() => {
    $("#status").textContent = `Đang ghi ${MODE_LABELS[mode]}: ${Math.round((performance.now() - start) / 1000)}/${seconds} s`;
  }, 500);
  try {
    const { samples, diag } = await recorder.recordWindow(seconds, { signal });
    return {
      glitches: countCaptureGlitches(samples),
      shortfall: diag.shortfall_s,
      drift: diag.clock_drift_s,
      maxGap: diag.max_tick_gap_ms,
      lost: null,
    };
  } finally {
    clearInterval(tick);
    recorder.close();
  }
}

/** Reads AudioData frames with their microphone timestamps and counts gaps in the timeline. */
async function runProcessorMode(seconds, signal) {
  if (!("MediaStreamTrackProcessor" in window)) {
    throw new Error("Trình duyệt này không có MediaStreamTrackProcessor trên trang (có thể chỉ có trong Web Worker).");
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const track = stream.getAudioTracks()[0];
  const reader = new window.MediaStreamTrackProcessor({ track }).readable.getReader();
  const start = performance.now();
  let expected = null;
  let lostUs = 0;
  let frames = 0;
  let firstTs = null;
  let lastTs = 0;
  try {
    while (performance.now() - start < seconds * 1000) {
      if (signal.aborted) throw new DOMException("aborted", "AbortError");
      const { value, done } = await reader.read();
      if (done) break;
      frames++;
      const durUs = (value.numberOfFrames / value.sampleRate) * 1e6;
      if (firstTs === null) firstTs = value.timestamp;
      if (expected !== null && value.timestamp - expected > durUs / 2) lostUs += value.timestamp - expected;
      expected = value.timestamp + durUs;
      lastTs = expected;
      value.close();
      if (frames % 50 === 0) {
        $("#status").textContent = `Đang ghi ${MODE_LABELS.processor}: ${Math.round((performance.now() - start) / 1000)}/${seconds} s`;
      }
    }
  } finally {
    reader.cancel().catch(() => {});
    track.stop();
  }
  const wallS = (performance.now() - start) / 1000;
  const micS = (lastTs - firstTs) / 1e6;
  return { glitches: null, shortfall: Math.round((wallS - micS) * 1000) / 1000, drift: null, maxGap: null, lost: lostUs / 1e6 };
}

function cell(v, unit = "", digits = 2) {
  return el("td", { class: "num" }, v === null || v === undefined ? "—" : `${fmtNum(v, digits)}${unit}`);
}

async function run() {
  const mode = $("#mode").value;
  const seconds = Number($("#minutes").value) * 60;
  controller = new AbortController();
  $("#run").disabled = true;
  $("#stop").hidden = false;
  try {
    const r = mode === "processor"
      ? await runProcessorMode(seconds, controller.signal)
      : await runRecorderMode(mode, seconds, controller.signal);
    const use = mode === "processor" ? el("td") : el("td", {}, el("button", {
      onclick: () => {
        window.localStorage.setItem("captureMode", mode);
        showCurrent();
      },
    }, "Dùng khi thi"));
    $("#results").append(el("tr", {},
      el("td", {}, MODE_LABELS[mode]), el("td", { class: "num" }, `${seconds / 60} phút`),
      el("td", { class: "num" }, r.glitches === null ? "—" : String(r.glitches)),
      cell(r.shortfall, " s"), cell(r.drift, " s", 3), cell(r.maxGap, " ms", 0), cell(r.lost, " s"), use));
    $("#status").textContent = "Xong.";
  } catch (err) {
    $("#status").textContent = err.name === "AbortError" ? "Đã dừng." : `Lỗi: ${err.message}`;
  } finally {
    $("#run").disabled = false;
    $("#stop").hidden = true;
  }
}

$("#run").addEventListener("click", run);
$("#stop").addEventListener("click", () => controller && controller.abort());
showCurrent();

