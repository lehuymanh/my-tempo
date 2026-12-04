// "Luyện câu" (docs/PLAN_0_7_PRACTICE.md §3): pick single questions, whole parts or questions
// from several tests, order the tests, then run them one after another. Each test of the list
// becomes its own session; the runners chain them through practice-queue.js.
import { api } from "./api.js";
import { readQueue, startQueue, stepUrl } from "./practice-queue.js";
import { $, el, icon, TASK_LABELS } from "./ui.js";

const PARTS = {
  speaking: [
    ["read_aloud", [1, 2]],
    ["describe_picture", [3, 4]],
    ["respond_questions", [5, 6, 7]],
    ["respond_info", [8, 9, 10]],
    ["express_opinion", [11]],
  ],
  writing: [
    ["write_sentence", [1, 2, 3, 4, 5]],
    ["respond_email", [6, 7]],
    ["opinion_essay", [8]],
  ],
};
const LABELS = {
  ...TASK_LABELS,
  write_sentence: "Viết câu theo tranh",
  respond_email: "Trả lời email",
  opinion_essay: "Bài luận nêu ý kiến",
};
const KIND_LABELS = { pack: "Gói đề", video: "Video", writing: "Writing" };
// Rough seconds per question for the time estimate: prompt + preparation + answer (Speaking),
// the real clock (Writing: 8 minutes for 5 pictures). Directions add about 30 s a part.
const SECONDS = {
  speaking: { 1: 105, 2: 105, 3: 90, 4: 90, 5: 30, 6: 30, 7: 45, 8: 30, 9: 30, 10: 45, 11: 120 },
  writing: { 1: 96, 2: 96, 3: 96, 4: 96, 5: 96, 6: 600, 7: 600, 8: 1800 },
};
const DIRECTIONS_S = 30;
const READING_S = 45;

const params = new URLSearchParams(location.search);
let exams = [];
const picked = new Map(); // exam id -> Set of question numbers
let order = []; // exam ids, in the order they will run

const family = (e) => (e.kind === "writing" ? "writing" : "speaking");
const examById = (id) => exams.find((e) => e.id === id);
const sorted = (set) => [...set].sort((a, b) => a - b);

function estimateS(e, qs) {
  const f = family(e);
  const parts = PARTS[f].filter(([, all]) => all.some((q) => qs.includes(q))).length;
  const reading = f === "speaking" && qs.some((q) => q >= 8 && q <= 10) ? READING_S : 0;
  return qs.reduce((sum, q) => sum + SECONDS[f][q], 0) + parts * DIRECTIONS_S + reading;
}

const minutes = (s) => `khoảng ${Math.max(1, Math.round(s / 60))} phút`;

function setPicked(id, q, on) {
  const set = picked.get(id) || new Set();
  if (on) set.add(q);
  else set.delete(q);
  if (set.size) {
    picked.set(id, set);
    if (!order.includes(id)) order.push(id);
  } else {
    picked.delete(id);
    order = order.filter((x) => x !== id);
  }
}

// ---- left: tests and their questions ----

function partBlock(e, task, qs) {
  const set = picked.get(e.id) || new Set();
  const legendId = `p-${e.id}-${task}`.replace(/[^\w-]/g, "_");
  const all = qs.every((q) => set.has(q));
  const toggleId = `t-${e.id}-${task}`.replace(/[^\w-]/g, "_");
  const toggle = el("button", {
    type: "button",
    class: "quiet",
    id: toggleId,
    "aria-describedby": legendId,
    onclick: () => {
      for (const q of qs) setPicked(e.id, q, !all);
      render(toggleId);
    },
  }, all ? "Bỏ cả phần" : "Chọn cả phần");
  return el("fieldset", { class: "practice-part" },
    el("legend", { id: legendId }, LABELS[task]),
    el("ul", { class: "practice-qs" }, qs.map((q) => {
      const id = `c-${e.id}-${q}`.replace(/[^\w-]/g, "_");
      const box = el("input", { type: "checkbox", id });
      box.checked = set.has(q);
      box.addEventListener("change", () => {
        setPicked(e.id, q, box.checked);
        render(id);
      });
      return el("li", {},
        box,
        el("label", { for: id }, `Câu ${q}`),
        el("a", { class: "practice-now", href: stepUrl({ exam: e.id, kind: e.kind, qs: [q] }) },
          "Luyện ngay", el("span", { class: "sr-only" }, ` câu ${q} của ${e.title}`)));
    })),
    toggle);
}

function examBlock(e, open) {
  const count = (picked.get(e.id) || new Set()).size;
  const details = el("details", { class: "card practice-exam", "data-exam": e.id },
    el("summary", {},
      el("span", { class: "practice-exam-title" }, e.title),
      el("span", { class: "meta" },
        el("span", { class: "chip" }, KIND_LABELS[e.kind] || e.kind),
        count ? el("span", { class: "chip accent" }, `Đã chọn ${count}`) : null)),
    el("div", { class: "practice-parts" },
      PARTS[family(e)].map(([task, qs]) => partBlock(e, task, qs))));
  details.open = open;
  return details;
}

// ---- right: the run list ----

function move(id, step) {
  const i = order.indexOf(id);
  const j = i + step;
  if (j < 0 || j >= order.length) return;
  [order[i], order[j]] = [order[j], order[i]];
  render(`${step < 0 ? "up" : "down"}-${id}`);
}

function stepButton(label, id, disabled, onclick, aria) {
  return el("button", {
    type: "button", class: "quiet", id, disabled: disabled ? "" : undefined, onclick, "aria-label": aria,
  }, label);
}

function renderQueue() {
  const steps = order.map((id) => ({ e: examById(id), qs: sorted(picked.get(id)) }));
  const total = steps.reduce((s, x) => s + estimateS(x.e, x.qs), 0);
  const start = el("button", {
    type: "button",
    class: "primary",
    id: "practice-start",
    disabled: steps.length ? undefined : "",
    onclick: () => {
      const run = steps.map(({ e, qs }) => ({ exam: e.id, kind: e.kind, title: e.title, qs }));
      if (run.length === 1) location.href = stepUrl(run[0]); // one test: its review opens at the end
      else startQueue(run);
    },
  }, icon("play", { size: 18 }), "Bắt đầu luyện");
  const remove = (id) => {
    picked.delete(id);
    order = order.filter((x) => x !== id);
    render("practice-start");
  };
  $("#queue").replaceChildren(...[
    el("h2", { id: "queue-title" }, "Danh sách luyện"),
    steps.length
      ? el("ol", { class: "practice-steps" }, steps.map(({ e, qs }, i) => el("li", {},
        el("div", { class: "practice-step-title" }, e.title),
        el("div", { class: "muted small" }, `Câu ${qs.join(", ")} · ${minutes(estimateS(e, qs))}`),
        el("div", { class: "actions" },
          ...(steps.length > 1 ? [
            stepButton("Lên", `up-${e.id}`, i === 0, () => move(e.id, -1), `Đưa ${e.title} lên trước`),
            stepButton("Xuống", `down-${e.id}`, i === steps.length - 1, () => move(e.id, 1), `Đưa ${e.title} xuống sau`),
          ] : []),
          stepButton("Bỏ", null, false, () => remove(e.id), `Bỏ ${e.title} khỏi danh sách`)))))
      : el("p", { class: "muted" }, "Chưa chọn câu nào. Đánh dấu câu ở các đề bên cạnh."),
    steps.length
      ? el("p", { class: "practice-total" }, `${steps.reduce((n, s) => n + s.qs.length, 0)} câu, ${minutes(total)}.`)
      : null,
    el("div", { class: "actions" }, start),
    el("p", { class: "muted small" }, "Bài luyện chỉ có điểm từng câu; khoảng điểm 0–200 chỉ tính khi làm đủ cả đề."),
  ].filter(Boolean)); // replaceChildren would print a null as text
}

/** Redraw both columns, keeping open tests open and focus on the control that was used. */
function render(focusId = null) {
  const open = new Set([...document.querySelectorAll(".practice-exam[open]")].map((d) => d.dataset.exam));
  $("#pick").replaceChildren(...exams.map((e) => examBlock(e, open.has(e.id))));
  renderQueue();
  if (focusId) document.getElementById(focusId)?.focus();
}

// ---- after a run over several tests ----

function renderDone() {
  const queue = readQueue();
  const done = queue ? queue.done : [];
  document.title = "Đã luyện xong · Luyện TOEIC";
  $("#title").textContent = "Đã luyện xong";
  $("#lead").textContent = done.length
    ? "Mỗi đề trong danh sách là một bài riêng. Mở từng bài để xem lại và nhờ Claude chấm."
    : "Không còn danh sách luyện trong cửa sổ này.";
  const review = (d) => `/${d.kind === "writing" ? "writing-review" : "review"}.html?session=${encodeURIComponent(d.session)}`;
  $("#grid").replaceChildren(el("section", { class: "card" },
    done.length ? el("ul", { class: "list" }, done.map((d) => el("li", {},
      el("div", { class: "what" }, el("div", { class: "title" }, d.title)),
      el("div", { class: "actions" }, el("a", { class: "button", href: review(d) }, "Xem lại"))))) : null,
    el("div", { class: "actions" }, el("a", { class: "button", href: "/practice.html" }, "Luyện tiếp"))));
}

async function main() {
  if (params.get("done") === "1") {
    renderDone();
    return;
  }
  exams = (await api.exams()).filter((e) => e.ready);
  if (!exams.length) {
    $("#pick").replaceChildren(el("p", { class: "empty" }, "Chưa có đề sẵn sàng. Thêm đề ở trang chủ."));
    renderQueue();
    return;
  }
  // practice.html?exam=<id>&q=3,11 opens that test with those questions ticked.
  const want = params.get("exam");
  if (want && examById(want)) {
    const known = PARTS[family(examById(want))].flatMap(([, qs]) => qs);
    for (const q of (params.get("q") || "").split(",").map(Number)) if (known.includes(q)) setPicked(want, q, true);
  }
  render();
  const first = want && examById(want) ? want : exams.length <= 2 ? null : exams[0].id;
  for (const d of document.querySelectorAll(".practice-exam")) {
    if (!first || d.dataset.exam === first) d.open = true;
  }
}

main().catch((err) => $("#pick").replaceChildren(el("p", { class: "error" }, err.message)));
