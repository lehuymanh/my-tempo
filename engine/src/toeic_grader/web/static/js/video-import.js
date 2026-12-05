// Home page card "Thêm đề video": one zone takes a dropped or picked file, or a pasted YouTube
// link (PLAN_UI_REDESIGN §4.3). Then everything runs in one go: upload or download, check, marks
// from the beeps, split of the exam in the background, ready; the result is the 11-cell board.
import { api, uploadVideo } from "./api.js";
import { renderBoard } from "./board.js";
import { el, icon } from "./ui.js";

const POLL_MS = 1000;
const POLL_FAILS_ALLOWED = 3;
const ACCEPT = ".mp4,.m4v,.webm,.mov,.mkv";
const JOB_LABELS = {
  queued: "Đang chờ…",
  merging: "Đang ghép hình và tiếng…",
  checking: "Đang kiểm tra video…",
  marking: "Đang tự đánh dấu mốc từ tiếng bíp…",
};

const BOARD_POLL_MS = 2000;
const STEPS = ["Tải lên", "Kiểm tra video", "Đánh dấu mốc", "Tách đề", "Sẵn sàng"];

const mb = (bytes) => (bytes / 1048576).toLocaleString("vi-VN", { maximumFractionDigits: 1 });

export function mountVideoImport(root, { onImported = () => {} } = {}) {
  let busy = false;
  let capabilities = null;
  let cancelCurrent = null; // set while an import is running

  // ---- elements ----
  const status = el("p", { class: "vi-status small", "aria-live": "polite", role: "status" });
  const bar = el("progress", { class: "vi-bar", max: "1", value: "0", "aria-label": "Tiến độ nhập video", hidden: "" });
  const cancelBtn = el("button", { type: "button", class: "danger", hidden: "" }, "Hủy");
  const warnings = el("ul", { class: "vi-warnings small warn", hidden: "" });
  const ready = el("div", { class: "vi-ready", hidden: "" });

  const stepItems = STEPS.map((label) => el("li", {}, el("span", { class: "step-dot" }), el("span", { class: "step-label" }, label)));
  const stepper = el("ol", { class: "stepper", hidden: "", "aria-label": "Các bước thêm đề" }, stepItems);

  const fileInput = el("input", { type: "file", id: "vi-file", class: "vi-file", accept: ACCEPT });
  const pickLabel = el("label", { class: "button primary vi-pick", for: "vi-file" }, icon("upload", { size: 18 }), "Chọn file video");
  const fileInfo = el("span", { class: "small muted vi-fileinfo" });

  const urlInput = el("input", {
    type: "text", id: "vi-url", class: "vi-url", inputmode: "url", autocomplete: "off", spellcheck: "false",
    placeholder: "https://www.youtube.com/watch?v=…",
  });
  // "best" by default: at 360p the Q8 document is hard to read and the saved pictures are blurry;
  // it falls back to 360p by itself when YouTube refuses the separate streams.
  const fast = el("input", { type: "radio", name: "vi-quality", value: "fast", id: "vi-q-fast" });
  const best = el("input", { type: "radio", name: "vi-quality", value: "best", id: "vi-q-best", checked: "" });
  const cookies = el("select", { id: "vi-cookies" },
    el("option", { value: "" }, "Không dùng"),
    el("option", { value: "firefox" }, "Firefox"),
    el("option", { value: "edge" }, "Edge"),
    el("option", { value: "chrome" }, "Chrome"));
  const ytButton = el("button", { type: "button" }, "Tải về");
  const ytNote = el("p", { class: "small muted vi-ytnote", hidden: "" });
  const ytVersion = el("p", { class: "vi-version muted", hidden: "" });
  const ytBox = el("div", { class: "vi-yt" },
    el("div", { class: "vi-urlrow" }, urlInput, ytButton),
    el("p", { class: "small muted vi-tos" },
      "Điều khoản YouTube không cho phép tải video về trừ khi YouTube cho phép rõ ràng hoặc chủ video đồng ý. " +
      "Chỉ tải video bạn có quyền dùng, và chỉ để luyện tập cá nhân."),
    ytNote,
    el("details", { class: "vi-adv" },
      el("summary", {}, "Tùy chọn tải YouTube"),
      el("div", { class: "vi-quality" },
        el("label", {}, fast, "Nhanh (360p)"),
        el("label", {}, best, "Nét (720p–1080p, ghép hình và tiếng trên máy)")),
      el("div", { class: "vi-field" },
        el("label", { for: "vi-cookies" }, "Dùng cookie đăng nhập từ trình duyệt"), cookies),
      el("p", { class: "small muted" },
        "Chỉ cần khi video giới hạn tuổi hoặc YouTube báo \"xác nhận không phải bot\". Chrome và Edge có thể không đọc được cookie trên Windows; nên thử Firefox trước.")),
    ytVersion);
  const zone = el("div", { class: "vi-zone" },
    icon("upload", { size: 28, className: "vi-zone-icon" }),
    el("p", { class: "vi-zone-title" }, "Kéo thả file video vào đây"),
    el("div", { class: "actions vi-pickrow" }, pickLabel, fileInput, fileInfo),
    el("p", { class: "small muted" }, "Hỗ trợ .mp4, .m4v, .webm, .mov, .mkv."));

  root.replaceChildren(
    el("h2", { id: "vi-title" }, "Thêm đề video"),
    el("p", { class: "small muted" }, "App tự tìm tiếng bíp để đánh dấu mốc, rồi tách ảnh và chữ của đề chạy nền. Tìm đủ 11 câu là thi được ngay; câu nào cần xem thì bấm vào ô của câu đó để sửa."),
    zone,
    // Same order as "Thêm đề Writing": the drop zone, then the link box below it.
    el("div", { class: "vi-field vi-ytfield" },
      el("label", { for: "vi-url" }, "Hoặc dán link video đề trên YouTube"), ytBox),
    el("div", { class: "vi-progress" },
      stepper, status, el("div", { class: "vi-barrow" }, bar, cancelBtn), warnings, ready));

  // ---- state helpers ----
  const startControls = () => [fileInput, ytButton, urlInput, fast, best, cookies];
  function setBusy(on) {
    busy = on;
    root.classList.toggle("busy", on);
    for (const c of startControls()) c.disabled = on || (c !== fileInput && ytUnavailable());
    pickLabel.classList.toggle("disabled", on);
    cancelBtn.hidden = !on;
    if (!on) cancelCurrent = null;
  }
  const ytUnavailable = () => !capabilities || !capabilities.youtube || !capabilities.youtube.available;
  /** Mark step `index` as current; earlier steps done. `extra` adds e.g. "3/12" to its label. */
  function setStep(index, extra = "") {
    stepper.hidden = false;
    stepItems.forEach((li, i) => {
      li.className = i < index ? "done" : i === index ? "current" : "";
      li.querySelector(".step-label").textContent = STEPS[i] + (i === index && extra ? ` ${extra}` : "");
      if (i === index) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    });
  }
  function say(text, cls = "") {
    status.className = `vi-status small ${cls}`.trim();
    status.textContent = text;
  }
  function showBar(value) {
    bar.hidden = false;
    if (value === null || value === undefined) bar.removeAttribute("value");
    else bar.value = value;
  }
  function hideBar() {
    bar.hidden = true;
    bar.value = 0;
  }
  function fail(message) {
    hideBar();
    say(message, "error");
    setBusy(false);
  }
  function succeed(data) {
    const examId = data.exam_id;
    const warns = data.warnings || [];
    const marks = data.auto_marks || null;
    hideBar();
    cancelBtn.hidden = true;
    warnings.replaceChildren(...warns.map((w) => el("li", {}, w)));
    warnings.hidden = !warns.length;
    onImported();
    if (marks && marks.status === "saved") {
      setStep(3);
      say(`Đã thêm "${data.title || examId}". ${marks.message}`, "ok");
      showReady(examId, marks);
      setBusy(false);
      return;
    }
    // A draft that needs a hand: the marker applies it on load and points at what is missing.
    const draft = marks && (marks.status === "draft" || marks.status === "invalid");
    const next = draft ? "Đang mở màn hình đánh dấu với mốc gợi ý…" : "Đang mở màn hình đánh dấu mốc…";
    say(`Đã thêm "${data.title || examId}". ${marks && marks.message ? `${marks.message} ` : ""}${next}`, "ok");
    const go = () => {
      location.href = `/marker.html?exam=${encodeURIComponent(examId)}${draft ? "&suggest=1" : ""}`;
    };
    // Give people a moment to read warnings before leaving the page.
    if (warns.length || (marks && marks.message)) setTimeout(go, 3500);
    else go();
  }
  let boardTimer = null;
  function showReady(examId, marks) {
    const id = encodeURIComponent(examId);
    const adj = marks.adjustments || [];
    const slot = el("div", { class: "vi-board" });
    ready.replaceChildren(
      slot,
      adj.length
        ? el("div", {},
          el("p", { class: "small" }, "Thời gian trong video khác chuẩn ETS, app tự căn chỉnh khi thi:"),
          el("ul", { class: "small" }, ...adj.map((a) => el("li", {}, a.text))))
        : el("p", { class: "small" }, "Thời gian chuẩn bị trong video khớp chuẩn ETS."),
      el("div", { class: "actions" },
        el("a", { class: "button primary", href: `/video-exam.html?exam=${id}` }, icon("play", { size: 18 }), "Thi ngay"),
        el("a", { class: "button", href: `/video-exam.html?exam=${id}&preview=1` }, "Xem thử"),
        el("a", { class: "button", href: `/marker.html?exam=${id}` }, icon("pencil", { size: 18 }), "Xem & sửa đề")));
    ready.hidden = false;
    // Follow the background split: the cells turn from "đang tách" to ready or worth a look.
    clearTimeout(boardTimer);
    const follow = async () => {
      let board;
      try {
        board = await api.examBoard(examId);
      } catch {
        setStep(4);
        return; // the exam can still be taken; the board is only a summary
      }
      slot.replaceChildren(renderBoard(board, examId));
      const split = board.split;
      if (split && split.state === "running") {
        setStep(3, `${split.done}/${split.total}`);
        boardTimer = setTimeout(follow, BOARD_POLL_MS);
        return;
      }
      setStep(4);
      onImported();
      if (split && split.state === "failed") say(`Tách đề chưa xong: ${split.error}. Có thể bấm "Tách đề" trên màn hình sửa đề.`, "warn");
    };
    follow();
  }
  function begin(firstStep) {
    clearTimeout(boardTimer);
    STEPS[0] = firstStep;
    setStep(0);
    warnings.hidden = true;
    warnings.replaceChildren();
    ready.hidden = true;
    ready.replaceChildren();
    setBusy(true);
  }

  // ---- upload ----
  function startUpload(file) {
    if (busy || !file) return;
    fileInfo.textContent = `${file.name} (${mb(file.size)} MB)`;
    const limit = capabilities && capabilities.max_upload_mb;
    if (limit && file.size > limit * 1048576) {
      say(`File "${file.name}" nặng ${mb(file.size)} MB, vượt giới hạn ${limit} MB. Hãy chọn file nhỏ hơn.`, "error");
      return;
    }
    if (!file.size) {
      say("File này rỗng. Hãy chọn một file video khác.", "error");
      return;
    }
    begin("Tải lên");
    showBar(0);
    say(`Đang tải lên: 0% (0 / ${mb(file.size)} MB)`);
    const up = uploadVideo(file, {
      onProgress: (loaded, total) => {
        showBar(loaded / total);
        say(`Đang tải lên: ${Math.floor((loaded / total) * 100)}% (${mb(loaded)} / ${mb(total)} MB)`);
      },
      onSent: () => {
        setStep(2);
        showBar(null);
        cancelBtn.hidden = false;
        say("Đang kiểm tra video và tự đánh dấu mốc…");
      },
    });
    cancelCurrent = () => up.abort();
    up.promise.then(succeed, (err) => {
      if (err.aborted) {
        hideBar();
        say("Đã hủy tải lên.");
        setBusy(false);
      } else {
        fail(err.message);
      }
    });
  }

  fileInput.addEventListener("change", () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = ""; // allow picking the same file again
    startUpload(file);
  });
  for (const type of ["dragenter", "dragover"]) {
    root.addEventListener(type, (e) => {
      e.preventDefault();
      if (!busy) root.classList.add("dragging");
    });
  }
  for (const type of ["dragleave", "drop"]) {
    root.addEventListener(type, (e) => {
      if (type === "dragleave" && root.contains(e.relatedTarget)) return;
      root.classList.remove("dragging");
    });
  }
  root.addEventListener("drop", (e) => {
    e.preventDefault();
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) return startUpload(file);
    const text = e.dataTransfer && (e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain"));
    if (text && /^https?:\/\//.test(text.trim()) && !ytUnavailable()) {
      urlInput.value = text.trim().split(/\s+/)[0];
      startYoutube();
    }
  });

  // ---- YouTube ----
  async function startYoutube() {
    if (busy) return;
    const url = urlInput.value.trim();
    if (!url) {
      say("Hãy dán link video YouTube vào ô trên.", "error");
      urlInput.focus();
      return;
    }
    begin("Tải về");
    showBar(null);
    say("Đang gửi yêu cầu…");
    const quality = best.checked ? "best" : "fast";
    let jobId;
    try {
      ({ job_id: jobId } = await api.importYoutube(url, quality, cookies.value || null));
    } catch (err) {
      fail(err.message);
      return;
    }
    let cancelled = false;
    let timer = null;
    cancelCurrent = async () => {
      cancelled = true;
      clearTimeout(timer);
      cancelBtn.disabled = true;
      try {
        await api.cancelVideoJob(jobId);
        hideBar();
        say("Đã hủy tải.");
      } catch (err) {
        hideBar();
        say(`Không hủy được: ${err.message}`, "error");
      }
      cancelBtn.disabled = false;
      setBusy(false);
    };
    let fails = 0;
    const poll = async () => {
      if (cancelled) return;
      let job;
      try {
        job = await api.videoJob(jobId);
        fails = 0;
      } catch (err) {
        if (cancelled) return;
        if (++fails > POLL_FAILS_ALLOWED || err.status === 404) return fail(err.message);
        timer = setTimeout(poll, POLL_MS);
        return;
      }
      if (cancelled) return;
      if (job.state === "done") return succeed({ ...job, warnings: job.warnings || [] });
      if (job.state === "error") return fail(job.message || "Tải video không thành công.");
      if (job.state === "cancelled") {
        hideBar();
        say("Đã hủy tải.");
        return setBusy(false);
      }
      if (job.state === "downloading") {
        const pct = typeof job.progress === "number" ? Math.floor(job.progress * 100) : null;
        const size = job.total_mb ? ` (${mb((job.downloaded_mb || 0) * 1048576)} / ${mb(job.total_mb * 1048576)} MB)` : "";
        say(pct === null ? "Đang tải…" : `Đang tải ${pct}%${size}`);
        showBar(typeof job.progress === "number" ? job.progress : null);
      } else {
        setStep({ merging: 0, checking: 1, marking: 2 }[job.state] ?? 0);
        say(JOB_LABELS[job.state] || "Đang xử lý…");
        showBar(null);
      }
      timer = setTimeout(poll, POLL_MS);
    };
    poll();
  }

  ytButton.addEventListener("click", startYoutube);
  urlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      startYoutube();
    }
  });
  cancelBtn.addEventListener("click", () => {
    if (cancelCurrent) cancelCurrent();
  });

  // ---- capabilities ----
  function applyCapabilities() {
    const yt = (capabilities && capabilities.youtube) || { available: false };
    const off = !yt.available;
    ytBox.classList.toggle("unavailable", off);
    for (const c of [urlInput, fast, best, cookies, ytButton]) c.disabled = off || busy;
    ytNote.hidden = !(off && yt.message);
    ytNote.textContent = yt.message || "";
    ytVersion.hidden = off || !yt.yt_dlp_version;
    ytVersion.textContent = yt.yt_dlp_version ? `yt-dlp ${yt.yt_dlp_version}` : "";
  }
  // Until capabilities arrive, keep YouTube disabled; upload still works with no client-side size limit.
  applyCapabilities();
  api.videoCapabilities().then(
    (caps) => {
      capabilities = caps;
      applyCapabilities();
    },
    () => {
      ytNote.hidden = false;
      ytNote.textContent = "Không đọc được thông tin nhập video từ app.";
    },
  );
}
