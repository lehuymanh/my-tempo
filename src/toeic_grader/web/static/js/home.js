// Home page = "what to do next" (PLAN_UI_REDESIGN §4.2): continue with the next exam, see the
// last test, add a video, then the lists of exams and finished tests.
import { api } from "./api.js";
import { boardChip, renderBoard } from "./board.js";
import { actionMenu } from "./menu.js";
import { mountVideoImport } from "./video-import.js";
import { mountWritingImport } from "./writing-import.js";
import { $, el, fmtDateTime, icon, toast } from "./ui.js";

const KIND_LABELS = { pack: "Gói đề", video: "Video", writing: "Writing" };
const EXAM_PAGES = { pack: "exam", video: "video-exam", writing: "writing-exam" };
const POLL_MS = 3000;

function link(href, label, cls = "button", iconName = null) {
  return el("a", { class: cls, href }, iconName ? icon(iconName, { size: 18 }) : null, label);
}

const examUrl = (e) => `/${EXAM_PAGES[e.kind]}.html?exam=${encodeURIComponent(e.id)}`;
const sessionExam = (s, e) => s.exam_id === e.id || s.test_id === e.id || `pack:${s.test_id}` === e.id;
const reviewUrl = (s) =>
  `/${s.mode === "writing" ? "writing-review" : "review"}.html?session=${encodeURIComponent(s.id)}`;

function sessionState(s) {
  if (s.status === "graded" || s.graded_at) return el("span", { class: "chip ok" }, icon("circle-check", { size: 14 }), "Đã chấm");
  if (s.completed_at) return el("span", { class: "chip ok" }, icon("circle-check", { size: 14 }), "Đã nộp");
  const total = s.item_count ?? (s.mode === "writing" ? 8 : 11);
  return el("span", { class: "chip warn" }, `Đang làm ${s.mode === "writing" ? s.answered_count : s.recorded_count}/${total}`);
}

/** Speaking and Writing tests in one list, newest first. */
async function allSessions() {
  const [speaking, writing] = await Promise.all([api.sessions(), api.writingSessions()]);
  return [...speaking, ...writing.map((w) => ({ ...w, mode: "writing" }))]
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
}

// ---- next steps ----

function renderNext(exams, sessions) {
  const ready = exams.filter((e) => e.ready);
  const done = new Set(exams.filter((e) => sessions.some((s) => s.completed_at && sessionExam(s, e))).map((e) => e.id));
  const next = ready.find((e) => !done.has(e.id)) || ready[0];
  const last = sessions[0];
  const blocks = [];
  if (next) {
    blocks.push(el("div", { class: "next-block" },
      el("p", { class: "next-kicker" }, done.has(next.id) ? "Thi lại" : "Thi tiếp"),
      el("p", { class: "next-title" }, next.title),
      el("div", { class: "actions" }, link(examUrl(next), "Làm bài", "button primary start", "chevron-right"))));
  } else {
    blocks.push(el("div", { class: "next-block" },
      el("p", { class: "next-kicker" }, "Bắt đầu"),
      el("p", { class: "next-title" }, "Thêm một video đề thi ở ô bên dưới; app tự đánh dấu mốc và tách đề.")));
  }
  if (last) {
    const href = reviewUrl(last);
    blocks.push(el("div", { class: "next-block" },
      el("p", { class: "next-kicker" }, "Bài vừa làm"),
      el("p", { class: "next-title" }, last.exam_title || last.test_id),
      el("div", { class: "meta" }, sessionState(last), el("span", { class: "num muted small" }, fmtDateTime(last.created_at))),
      el("div", { class: "actions" }, link(href, "Xem lại", "button"))));
  }
  $("#next").replaceChildren(...blocks);
}

// ---- exams ----

function examRow(e, open) {
  const id = encodeURIComponent(e.id);
  // Fixed slots, so the buttons of every row line up in columns: Làm bài · Luyện câu ·
  // Xem & sửa đề · ⋯ (an empty slot keeps its place).
  let run = null;
  let practise = null;
  let edit = null;
  let chip;
  let board = null;
  if (e.ready) {
    run = link(examUrl(e), "Làm bài");
    practise = link(`/practice.html?exam=${id}`, "Luyện câu");
  }
  if (e.kind === "pack" || e.kind === "writing") {
    chip = e.ready
      ? el("span", { class: "chip ok" }, icon("circle-check", { size: 14 }), "Sẵn sàng")
      : el("span", { class: "chip warn" }, icon("circle-x", { size: 14 }), e.kind === "writing" ? "Chưa đủ 8 câu" : "Đề lỗi");
    if (e.kind === "writing") {
      edit = link(`/writing-edit.html?exam=${id}`, "Xem & sửa đề", e.ready ? "button" : "button primary");
    }
  } else {
    chip = boardChip(e.counts, e.split, e.ready);
    edit = link(`/marker.html?exam=${id}`, "Xem & sửa đề", e.ready ? "button" : "button primary");
    // The 11 cells, opened on demand (and kept open across refreshes).
    board = el("details", { class: "exam-board", "data-exam": e.id },
      el("summary", {}, "Xem 11 câu"),
      el("div", { class: "board-slot" }, el("p", { class: "muted small" }, "Đang tải…")));
    board.addEventListener("toggle", () => {
      if (board.open) loadBoard(board, e.id);
    });
    if (open.has(e.id)) {
      board.open = true;
    }
  }
  const problems = e.problems.length && !e.ready
    ? el("div", { class: "problems warn" }, e.problems.slice(0, 3).join("; "))
    : null;
  const slot = (node) => node || el("span", { class: "slot-empty", "aria-hidden": "true" });
  return el("li", { "data-exam": e.id },
    el("div", { class: "what" },
      el("div", { class: "title" }, e.title),
      el("div", { class: "meta" }, chip, el("span", { class: "chip" }, KIND_LABELS[e.kind] || e.kind)),
      problems),
    el("div", { class: "actions exam-actions" }, slot(run), slot(practise), slot(edit), slot(examMenu(e))),
    board);
}

// ---- "⋯" menu: preview, rename, delete (to the trash, with Undo) ----

function examMenu(e) {
  const items = [];
  if (e.kind === "video" && e.ready) {
    items.push({ label: "Xem thử (không ghi âm)", iconName: "play", href: `${examUrl(e)}&preview=1` });
  }
  if (e.renamable) items.push({ label: "Đổi tên", iconName: "pencil", onSelect: () => startRename(e) });
  if (!e.builtin) items.push({ label: "Xóa đề", iconName: "trash-2", danger: true, onSelect: () => deleteExam(e) });
  return items.length ? actionMenu(`Thao tác khác với đề ${e.title}`, items) : null;
}

const rowOf = (id) => [...document.querySelectorAll("#exams li[data-exam]")].find((li) => li.dataset.exam === id);

function startRename(e) {
  const row = rowOf(e.id);
  if (!row) return;
  const title = row.querySelector(".title");
  const input = el("input", { type: "text", value: e.title, maxlength: "120", "aria-label": "Tên đề mới", required: "" });
  const error = el("p", { class: "error small", "aria-live": "polite" });
  const cancel = () => {
    form.replaceWith(title);
    row.querySelector(".menu-button").focus();
  };
  const form = el("form", { class: "rename-form" },
    input,
    el("div", { class: "actions" },
      el("button", { type: "submit", class: "primary" }, "Lưu tên"),
      el("button", { type: "button", onclick: cancel }, "Hủy")),
    error);
  form.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") { ev.preventDefault(); cancel(); }
  });
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const next = input.value.trim();
    if (next === e.title) { cancel(); return; }
    try {
      const res = await api.renameExam(e.id, next);
      form.replaceWith(title); // lets refresh() redraw the list
      await refresh();
      const again = rowOf(e.id);
      if (again) again.querySelector(".menu-button").focus();
      toast(`Đã đổi tên thành “${res.title}”.`, {
        iconName: "circle-check",
        undo: () => api.renameExam(e.id, e.title).then(refresh).catch((err) => toast(`Không hoàn tác được: ${err.message}`, { iconName: "circle-x" })),
      });
    } catch (err) {
      error.textContent = err.message;
      input.focus();
    }
  });
  title.replaceWith(form);
  input.focus();
  input.select();
}

async function deleteExam(e) {
  let res;
  try {
    res = await api.deleteExam(e.id);
  } catch (err) {
    toast(`Không xóa được đề: ${err.message}`, { iconName: "circle-x", timeout: 10000 });
    return;
  }
  await refresh();
  toast(`Đã xóa đề “${e.title}”. Các bài đã làm vẫn giữ.`, {
    iconName: "trash-2",
    timeout: 10000,
    undo: () => api.restoreExam(res.token).then(refresh).catch((err) => toast(`Không khôi phục được: ${err.message}`, { iconName: "circle-x" })),
  });
}

async function loadBoard(details, examId) {
  const slot = details.querySelector(".board-slot");
  try {
    slot.replaceChildren(renderBoard(await api.examBoard(examId), examId));
  } catch (err) {
    slot.replaceChildren(el("p", { class: "error small" }, err.message));
  }
}

let pollTimer = null;

async function renderExams() {
  const exams = await api.exams();
  if (!exams.length) {
    $("#exams").replaceChildren(el("p", { class: "empty" },
      "Chưa có đề. Thêm video ở ô \"Thêm đề video\" phía trên. (Chép gói đề hoặc video vào thư mục đề rồi tải lại trang cũng được; xem đường dẫn bằng lệnh toeic-app config show.)"));
    return exams;
  }
  const open = new Set([...document.querySelectorAll("details.exam-board[open]")].map((d) => d.dataset.exam));
  const editing = document.querySelector("#exams .rename-form, #exams .menu-list:not([hidden])");
  if (!editing) $("#exams").replaceChildren(el("ul", { class: "list" }, exams.map((e) => examRow(e, open))));
  // Refresh while a background split is running, so the chip and the cells follow it.
  clearTimeout(pollTimer);
  if (exams.some((e) => e.split && e.split.state === "running")) {
    pollTimer = setTimeout(() => refresh().catch(() => {}), POLL_MS);
  }
  return exams;
}

// ---- sessions ----

function sessionRow(s) {
  // Delete with Undo: the row disappears at once and the recordings are removed only when the
  // toast closes without "Hoàn tác" (or the page is left).
  const del = el("button", {
    class: "danger quiet",
    onclick: () => {
      const row = del.closest("li");
      row.hidden = true;
      toast(`Đã xóa bài ${s.exam_title || s.test_id}.`, {
        iconName: "trash-2",
        undo: () => { row.hidden = false; },
        onCommit: () => {
          (s.mode === "writing" ? api.deleteWritingSession : api.deleteSession)(s.id, { keepalive: true })
            .then(() => {
              row.remove();
              if (!$("#sessions li")) renderSessions(); // show the empty state
            })
            .catch((err) => {
              row.hidden = false;
              toast(`Không xóa được bài: ${err.message}`, { iconName: "circle-x" });
            });
        },
      });
    },
  }, icon("trash-2", { size: 18 }), "Xóa");
  const href = reviewUrl(s);
  return el("li", {},
    el("div", { class: "what" },
      el("div", { class: "title" }, el("a", { href }, s.exam_title || s.test_id)),
      el("div", { class: "meta" },
        sessionState(s),
        el("span", { class: "num" }, fmtDateTime(s.created_at)),
        el("span", { class: "num", title: "Mã bài, dùng cho lệnh toeic-app session-info" }, `Mã ${s.id}`))),
    el("div", { class: "actions" }, link(href, "Xem lại"), del));
}

// The home page shows the latest few; "Bài đã làm" in the menu (/#sessions) shows them all.
const RECENT = 3;
let showAllSessions = location.hash === "#sessions";

async function renderSessions() {
  const sessions = await allSessions();
  if (!sessions.length) {
    $("#sessions").replaceChildren(el("p", { class: "empty" }, "Chưa có bài nào. Chọn một đề ở trên để bắt đầu."));
    return sessions;
  }
  const shown = showAllSessions ? sessions : sessions.slice(0, RECENT);
  const more = sessions.length > shown.length
    ? el("button", {
      type: "button",
      class: "quiet",
      onclick: () => {
        showAllSessions = true;
        renderSessions().then(() => $("#sessions li:nth-child(" + (RECENT + 1) + ") a")?.focus());
      },
    }, `Xem tất cả ${sessions.length} bài`)
    : null;
  $("#sessions").replaceChildren(...[el("ul", { class: "list" }, shown.map(sessionRow)), more].filter(Boolean));
  return sessions;
}

addEventListener("hashchange", () => {
  if (location.hash === "#sessions" && !showAllSessions) {
    showAllSessions = true;
    renderSessions().catch(() => {});
  }
});

async function refresh() {
  const [exams, sessions] = await Promise.all([
    renderExams().catch((e) => {
      $("#exams").replaceChildren(el("p", { class: "error" }, e.message));
      return [];
    }),
    allSessions().catch(() => []),
  ]);
  renderNext(exams, sessions);
}

mountVideoImport($("#video-import"), { onImported: () => refresh().catch(() => {}) });
mountWritingImport($("#writing-import"));
refresh().catch(() => {});
renderSessions().catch((e) => $("#sessions").replaceChildren(el("p", { class: "error" }, e.message)));
