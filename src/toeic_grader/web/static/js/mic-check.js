import { encodeWav, levelStats, Recorder } from "./recorder.js";
import { $, el, fmtNum, storageSet } from "./ui.js";

const params = new URLSearchParams(location.search);
const next = params.get("next");
const recorder = new Recorder();
window.__micCheck = { state: "idle" };

$("#enable").addEventListener("click", async () => {
  try {
    await recorder.init();
    await recorder.resume();
  } catch (err) {
    $("#result").replaceChildren(el("p", { class: "error" }, `Không mở được mic: ${err.message}. Hãy cho phép trình duyệt dùng mic.`));
    return;
  }
  recorder.setMic(true);
  recorder.onLevel = (rms) => {
    const db = rms > 0 ? 20 * Math.log10(rms) : -120;
    const pct = Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
    $("#level").style.width = `${pct}%`;
    $(".meter").setAttribute("aria-valuenow", String(Math.round(pct)));
  };
  $("#rate").textContent = `Tần số lấy mẫu: ${recorder.rate} Hz${recorder.rate === 16000 ? "" : " (app sẽ tự chuyển về 16 kHz)"}`;
  $("#enable").disabled = true;
  $("#record").disabled = false;
});

$("#record").addEventListener("click", async () => {
  $("#record").disabled = true;
  $("#result").replaceChildren(el("p", {}, "Đang ghi… hãy nói thử."));
  window.__micCheck.state = "recording";
  const samples = await recorder.record(5);
  const stats = levelStats(samples);
  const problems = [];
  if (stats.peak < 0.001) problems.push("Không thu được tín hiệu. Kiểm tra mic đã cắm và được chọn đúng.");
  else if (stats.rmsDbfs < -45) problems.push("Tiếng quá nhỏ. Tăng âm lượng mic hoặc ngồi gần hơn.");
  if (stats.clippedRatio > 0.01) problems.push("Tiếng bị rè (quá to). Giảm âm lượng mic hoặc ngồi xa hơn.");
  const playback = $("#playback");
  playback.src = URL.createObjectURL(encodeWav(samples));
  playback.hidden = false;
  const summary = `Mức trung bình ${fmtNum(stats.rmsDbfs, 1)} dBFS, đỉnh ${fmtNum(stats.peak * 100, 0)}%.`;
  if (problems.length) {
    $("#result").replaceChildren(el("p", { class: "warn" }, summary), ...problems.map((p) => el("p", { class: "error" }, p)));
    window.__micCheck.state = "failed";
  } else {
    $("#result").replaceChildren(el("p", { class: "ok" }, `Mic ổn. ${summary} Nghe lại để chắc chắn tiếng rõ.`));
    storageSet("micChecked", "1");
    window.__micCheck.state = "passed";
    if (next && next.startsWith("/")) {
      $("#next").href = next;
    } else {
      $("#next").href = "/";
      $("#next").textContent = "Về trang chủ để chọn đề";
    }
    $("#next").hidden = false;
  }
  $("#record").disabled = false;
});
