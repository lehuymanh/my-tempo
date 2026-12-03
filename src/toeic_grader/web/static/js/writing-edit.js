// "Xem & sửa đề Writing" (docs/PLAN_WRITING.md §3.2): one tab per question, every field
// editable, the imported files beside it, and a crop tool to cut a question's picture out of a
// photographed page. Saving stores the pack even when incomplete; the list says what is missing.
import { api } from "./api.js";
import { $, el, toast } from "./ui.js";

const examId = new URLSearchParams(location.search).get("exam");
const TASKS = { write_sentence: "Viết câu theo tranh", respond_email: "Trả lời email", opinion_essay: "Bài luận" };
let data = null;
let sourceImages = [];
let current = 1;
let dirty = false;
let bust = Date.now(); // re-cropped pictures keep their name

const item = (q) => data.items.find((i) => i.q === q);
const filled = (v) => typeof v === "string" && v.trim() !== "";

function missing(it) {
  if (!it) return ["thiếu câu này"];
  if (it.task === "write_sentence") {
    const w = it.words || [];
    return [!filled(it.image) && "chưa có tranh", !filled(w[0]) && "thiếu từ thứ nhất", !filled(w[1]) && "thiếu từ thứ hai"].filter(Boolean);
  }
  if (it.task === "respond_email") {
    return [!filled((it.email || {}).body) && "thiếu nội dung email", !filled(it.directions) && "thiếu yêu cầu trả lời"].filter(Boolean);
  }
  return [!filled(it.question) && "thiếu câu hỏi"].filter(Boolean);
}

function changed() {
  dirty = true;
  renderTabs();
}

// ---- status and saving ----

function renderStatus(serverErrors) {
  const gaps = data.items.map((it) => [it.q, missing(it)]).filter(([, m]) => m.length);
  const box = $("#we-status");
  const ok = !gaps.length && !serverErrors.length;
  $("#we-try").hidden = !ok || dirty;
  if (ok) {
    box.replaceChildren(el("p", { class: "ok" }, dirty ? "Đủ 8 câu. Bấm Lưu để dùng đề." : "Đề đủ 8 câu và hợp lệ. Có thể làm bài."));
    return;
  }
  const lines = gaps.length
    ? gaps.map(([q, m]) => el("li", {}, el("button", { type: "button", class: "linklike", onclick: () => show(q) }, `Câu ${q}`), `: ${m.join(", ")}`))
    : serverErrors.map((e) => el("li", {}, e));
  box.replaceChildren(el("p", { class: "warn" }, "Đề chưa dùng được:"), el("ul", { class: "small" }, lines));
}

async function save() {
  data.title = $("#we-title").value.trim();
  for (const it of data.items) if (it.words) it.words = it.words.map((w) => (w || "").trim());
  try {
    const res = await api.saveWritingDraft(examId, data);
    dirty = false;
    renderStatus(res.errors);
    toast(res.ok ? "Đã lưu. Đề đã có trong danh sách đề." : "Đã lưu bản nháp.", { iconName: "circle-check" });
  } catch (err) {
    toast(`Không lưu được: ${err.message}`, { iconName: "circle-x", timeout: 10000 });
  }
}

// ---- tabs and panels ----

function renderTabs() {
  $("#we-tabs").replaceChildren(...data.items.map((it) => {
    const gaps = missing(it).length;
    return el("button", {
      type: "button", role: "tab", id: `tab-${it.q}`, class: gaps ? "we-tab gap" : "we-tab",
      "aria-selected": String(it.q === current), "aria-controls": "we-panel",
      tabindex: it.q === current ? "0" : "-1", onclick: () => show(it.q),
      title: gaps ? missing(it).join(", ") : "Đã đủ",
    }, `Câu ${it.q}`);
  }));
}

function field(label, value, onInput, { area = false, rows = 3, lang = "en" } = {}) {
  const id = `f-${Math.random().toString(36).slice(2, 8)}`;
  const input = area
    ? el("textarea", { id, rows: String(rows), lang, spellcheck: "false" })
    : el("input", { id, type: "text", lang, spellcheck: "false" });
  input.value = value || "";
  input.addEventListener("input", () => { onInput(input.value); changed(); });
  return el("div", { class: "vi-field" }, el("label", { for: id }, label), input);
}

function picturePanel(it) {
  const preview = filled(it.image)
    ? el("img", { class: "we-picture", src: `${api.writingSourceUrl(examId, it.image)}&t=${bust}`, alt: `Tranh câu ${it.q}` })
    : el("p", { class: "empty" }, "Chưa có tranh.");
  const picks = sourceImages.length
    ? el("div", { class: "we-thumbs" }, sourceImages.map((name) => el("button", {
      type: "button", class: "we-thumb", onclick: () => openCrop(it, name), "aria-label": `Cắt tranh từ ${name}`,
    }, el("img", { src: api.writingSourceUrl(examId, name), alt: "" }))))
    : el("p", { class: "small muted" }, "Tài liệu không có ảnh. Thêm lại đề kèm ảnh chụp trang đề.");
  const words = it.words || ["", ""];
  return [
    preview,
    el("p", { class: "small muted" }, "Chọn một ảnh của tài liệu để cắt lấy tranh câu này:"),
    picks,
    el("div", { class: "we-words" },
      field("Từ thứ nhất", words[0], (v) => { it.words = [v, (it.words || [])[1] || ""]; }),
      field("Từ thứ hai", words[1], (v) => { it.words = [(it.words || [])[0] || "", v]; })),
  ];
}

function emailPanel(it) {
  it.email = it.email || {};
  const set = (key) => (v) => { it.email[key] = v; };
  return [
    el("div", { class: "we-words" },
      field("From (người gửi)", it.email.from, set("from")),
      field("To (người nhận)", it.email.to, set("to"))),
    el("div", { class: "we-words" },
      field("Subject (tiêu đề)", it.email.subject, set("subject")),
      field("Sent (lúc gửi)", it.email.sent, set("sent"))),
    field("Nội dung email", it.email.body, set("body"), { area: true, rows: 8 }),
    field("Yêu cầu trả lời (Directions)", it.directions, (v) => { it.directions = v; }, { area: true, rows: 3 }),
  ];
}

function show(q) {
  current = q;
  const it = item(q);
  renderTabs();
  const body = it.task === "write_sentence" ? picturePanel(it)
    : it.task === "respond_email" ? emailPanel(it)
      : [field("Câu hỏi bài luận", it.question, (v) => { it.question = v; }, { area: true, rows: 5 })];
  $("#we-panel").setAttribute("aria-labelledby", `tab-${q}`);
  $("#we-panel").replaceChildren(el("h3", { class: "we-panel-title" }, `Câu ${q} · ${TASKS[it.task]}`), ...body);
}

$("#we-tabs").addEventListener("keydown", (event) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (!step) return;
  event.preventDefault();
  show(((current - 1 + step + 8) % 8) + 1);
  $(`#tab-${current}`).focus();
});

function renderSources(src) {
  const blocks = src.blocks || [];
  $("#we-sources").replaceChildren(
    src.files && src.files.length ? el("p", { class: "small muted" }, `Từ: ${src.files.join(", ")}`) : null,
    ...(blocks.length ? blocks.map((b) => (b.image
      ? el("img", { class: "we-source-img", src: api.writingSourceUrl(examId, b.image), alt: b.image, loading: "lazy" })
      : el("pre", { class: "we-text", lang: "en" }, b.text)))
      : [el("p", { class: "empty" }, "Đề này không có tài liệu gốc.")]),
  );
}

// ---- crop ----

function openCrop(it, name) {
  const dialog = $("#we-crop");
  const canvas = $("#we-canvas");
  const ok = $("#we-crop-ok");
  const ctx = canvas.getContext("2d");
  const img = new Image();
  let rect = null;
  let start = null;
  let scale = 1;
  const draw = () => {
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    if (!rect) return;
    ctx.fillStyle = "rgba(15, 23, 42, 0.55)";
    ctx.beginPath();
    ctx.rect(0, 0, canvas.width, canvas.height);
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.fill("evenodd");
    ctx.strokeStyle = "#4f46e5";
    ctx.lineWidth = 2;
    ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
  };
  const point = (event) => {
    const r = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(canvas.width, ((event.clientX - r.left) / r.width) * canvas.width)),
      y: Math.max(0, Math.min(canvas.height, ((event.clientY - r.top) / r.height) * canvas.height)),
    };
  };
  canvas.onpointerdown = (event) => {
    start = point(event);
    canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointermove = (event) => {
    if (!start) return;
    const p = point(event);
    rect = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) };
    draw();
  };
  canvas.onpointerup = () => {
    start = null;
    if (rect && (rect.w < 8 || rect.h < 8)) rect = null;
    ok.disabled = !rect;
    draw();
  };
  const finish = async (crop) => {
    dialog.close();
    if (crop) {
      const out = document.createElement("canvas");
      out.width = Math.round(rect.w / scale);
      out.height = Math.round(rect.h / scale);
      out.getContext("2d").drawImage(img, rect.x / scale, rect.y / scale, out.width, out.height, 0, 0, out.width, out.height);
      const blob = await new Promise((resolve) => out.toBlob(resolve, "image/png"));
      try {
        it.image = (await api.saveWritingPicture(examId, it.q, blob)).image;
      } catch (err) {
        toast(`Không lưu được tranh: ${err.message}`, { iconName: "circle-x" });
        return;
      }
    } else {
      it.image = name;
    }
    bust = Date.now();
    changed();
    await save(); // first: the server serves only pictures the saved pack uses
    show(it.q);
  };
  $("#we-crop-title").textContent = `Cắt tranh câu ${it.q}`;
  $("#we-crop-ok").onclick = () => finish(true);
  $("#we-crop-all").onclick = () => finish(false);
  $("#we-crop-cancel").onclick = () => dialog.close();
  ok.disabled = true;
  img.onload = () => {
    scale = Math.min(1, 860 / img.naturalWidth, 520 / img.naturalHeight);
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    draw();
    dialog.showModal();
  };
  img.src = api.writingSourceUrl(examId, name);
}

// ---- start ----

async function main() {
  const draft = await api.writingDraft(examId);
  data = draft.data;
  data.items = (data.items || []).slice().sort((a, b) => a.q - b.q);
  sourceImages = (draft.sources.blocks || []).filter((b) => b.image).map((b) => b.image);
  $("#we-title").value = data.title || "";
  $("#we-title").addEventListener("input", () => { dirty = true; renderStatus([]); });
  $("#we-try").href = `/writing-exam.html?exam=${encodeURIComponent(examId)}`;
  $("#we-save").addEventListener("click", save);
  $("#we-claude").addEventListener("click", async () => {
    const ask = `Điền đề Writing ${examId}`;
    try {
      await navigator.clipboard.writeText(ask);
      toast(`Đã chép “${ask}”. Dán vào Claude Desktop: Claude đọc tài liệu gốc, điền 8 câu và cắt tranh.`, { iconName: "circle-check", timeout: 10000 });
    } catch {
      toast(`Hãy nhắn Claude: “${ask}”`, { iconName: "info", timeout: 10000 });
    }
  });
  addEventListener("beforeunload", (event) => {
    if (dirty) event.preventDefault();
  });
  document.title = `${data.title || "Đề Writing"} · Xem & sửa đề`;
  renderSources(draft.sources);
  const firstGap = data.items.find((it) => missing(it).length);
  show(firstGap ? firstGap.q : 1);
  renderStatus(draft.errors);
}

main().catch((err) => $("#we-status").replaceChildren(el("p", { class: "error" }, err.message)));
