// Home page card "Thêm đề Writing" (docs/PLAN_WRITING.md §3.2): a Word file, a PDF or photos of
// the paper, dropped, picked or pasted (Ctrl+V), or a YouTube link to a test video (W7: one
// picture per screen). The app reads them into a draft and opens the edit screen, where the
// learner (or Claude through MCP) completes the eight questions.
import { api } from "./api.js";
import { el, icon, sleep } from "./ui.js";

const ACCEPT = ".docx,.pdf,.png,.jpg,.jpeg,.gif,.webp";
const OK_TYPE = /\.(docx|pdf|png|jpe?g|gif|webp)$/i;

export function mountWritingImport(root) {
  const files = [];
  const status = el("p", { class: "vi-status small", role: "status", "aria-live": "polite" });
  const list = el("ul", { class: "wi-files small", hidden: "" });
  const input = el("input", { type: "file", id: "wi-file", class: "vi-file", accept: ACCEPT, multiple: "" });
  const pick = el("label", { class: "button vi-pick", for: "wi-file" }, icon("upload", { size: 18 }), "Chọn file");
  const title = el("input", { type: "text", id: "wi-title", maxlength: "120", autocomplete: "off" });
  const create = el("button", { type: "button", class: "primary", disabled: "" }, "Tạo đề");
  const url = el("input", {
    type: "text", id: "wi-url", class: "vi-url", inputmode: "url", autocomplete: "off", spellcheck: "false",
    placeholder: "https://www.youtube.com/watch?v=…",
  });
  const fromVideo = el("button", { type: "button" }, "Lấy đề từ video");

  const say = (text, cls = "") => {
    status.className = `vi-status small ${cls}`.trim();
    status.textContent = text;
  };
  const render = () => {
    list.hidden = !files.length;
    list.replaceChildren(...files.map((f, i) => el("li", {},
      el("span", {}, f.name || `Ảnh dán ${i + 1}`),
      el("button", {
        type: "button",
        class: "quiet icon-only",
        "aria-label": `Bỏ ${f.name || `ảnh dán ${i + 1}`}`,
        onclick: () => { files.splice(i, 1); render(); },
      }, icon("x", { size: 16 })))));
    create.disabled = !files.length;
  };
  const add = (picked) => {
    const bad = [];
    for (const f of picked) {
      if (OK_TYPE.test(f.name) || f.type.startsWith("image/")) files.push(f);
      else bad.push(f.name);
    }
    say(bad.length ? `Bỏ qua ${bad.join(", ")}: chỉ nhận .docx, .pdf hoặc ảnh.` : "", bad.length ? "warn" : "");
    render();
  };

  input.addEventListener("change", () => {
    add([...input.files]);
    input.value = "";
  });
  root.addEventListener("dragover", (event) => {
    event.preventDefault();
    root.classList.add("dragging");
  });
  root.addEventListener("dragleave", () => root.classList.remove("dragging"));
  root.addEventListener("drop", (event) => {
    event.preventDefault();
    root.classList.remove("dragging");
    add([...event.dataTransfer.files]);
  });
  // Pasted pictures (a screenshot of the test) are added unless a text field is being edited.
  document.addEventListener("paste", (event) => {
    const pics = [...event.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (!pics.length || (event.target.closest && event.target.closest("input, textarea") && event.target !== title)) return;
    event.preventDefault();
    add(pics.map((f, i) => new File([f], `anh-dan-${files.length + i + 1}.${f.type.split("/")[1] || "png"}`, { type: f.type })));
  });

  create.addEventListener("click", async () => {
    create.disabled = true;
    say("Đang đọc file…");
    const form = new FormData();
    for (const f of files) form.append("files", f, f.name);
    if (title.value.trim()) form.append("title", title.value.trim());
    try {
      const res = await api.importWriting(form);
      location.href = `/writing-edit.html?exam=${encodeURIComponent(res.exam_id)}`;
    } catch (err) {
      say(err.message, "error");
      create.disabled = false;
    }
  });

  fromVideo.addEventListener("click", async () => {
    const link = url.value.trim();
    if (!link) return;
    fromVideo.disabled = true;
    say("Đang tải video…");
    try {
      // "best" (720p and up, falls back to 360p by itself): the prompts must be readable.
      let job = { ...(await api.importYoutube(link, "best", null, true)), state: "queued" };
      while (!["done", "error", "cancelled"].includes(job.state)) {
        await sleep(1500);
        job = await api.videoJob(job.job_id);
        say(job.state === "downloading" && job.progress != null
          ? `Đang tải video… ${Math.round(job.progress * 100)}%` : `${job.message || "Đang xử lý"}…`);
      }
      if (job.state !== "done") throw new Error(job.message || "Không lấy được đề từ video");
      location.href = `/writing-edit.html?exam=${encodeURIComponent(job.exam_id)}`;
    } catch (err) {
      say(err.message, "error");
      fromVideo.disabled = false;
    }
  });

  root.replaceChildren(
    el("h2", { id: "wi-title-h" }, "Thêm đề Writing"),
    el("p", { class: "small muted" }, "Gửi file Word (.docx), PDF hoặc ảnh chụp đề; có thể dán ảnh bằng Ctrl+V. App đọc chữ và ảnh, đoán sẵn 8 câu, rồi mở màn Xem & sửa đề để bạn (hoặc Claude) điền nốt."),
    el("div", { class: "vi-zone" },
      icon("upload", { size: 28, className: "vi-zone-icon" }),
      el("p", { class: "vi-zone-title" }, "Kéo thả file đề vào đây"),
      el("div", { class: "actions vi-pickrow" }, pick, input),
      el("p", { class: "small muted" }, "Nhận .docx, .pdf, .png, .jpg, .gif, .webp; nhiều file một lúc.")),
    list,
    el("div", { class: "vi-field wi-name" }, el("label", { for: "wi-title" }, "Tên đề (không bắt buộc)"), title),
    el("div", { class: "actions" }, create),
    el("div", { class: "vi-field wi-video" },
      el("label", { for: "wi-url" }, "Hoặc dán link video đề Writing trên YouTube"),
      el("div", { class: "vi-urlrow" }, url, fromVideo),
      el("p", { class: "small muted" }, "App tải video, lấy mỗi màn hình một ảnh rồi bỏ video. Bạn hoặc Claude chọn màn có đề, điền chữ và cắt tranh. ",
        "Chỉ dùng video bạn có quyền dùng, để luyện tập cá nhân.")),
    status);
}
