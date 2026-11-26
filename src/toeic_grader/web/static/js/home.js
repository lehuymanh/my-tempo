import { api } from "./api.js";
import { $, el, fmtDateTime, icon, toast } from "./ui.js";
import { mountClaudeConnect } from "./claude-connect.js";
import { mountVideoImport } from "./video-import.js";

const KIND_LABELS = { pack: "Gói đề", video: "Video" };

function link(href, label, cls = "button") {
  return el("a", { class: cls, href }, label);
}

function examRow(e) {
  const id = encodeURIComponent(e.id);
  let actions;
  if (e.kind === "pack") {
    actions = e.ready ? [link(`/exam.html?exam=${id}`, "Làm bài", "button primary")] : [];
  } else {
    const mark = link(`/marker.html?exam=${id}`, "Đánh dấu mốc");
    actions = e.ready
      ? [
          link(`/video-exam.html?exam=${id}`, "Làm bài", "button primary"),
          link(`/video-exam.html?exam=${id}&preview=1`, "Xem thử"),
          mark,
        ]
      : [mark];
  }
  const status = e.ready ? null : el("span", { class: "chip warn" }, e.kind === "pack" ? "Đề lỗi" : "Chưa sẵn sàng");
  const problems = e.problems.length
    ? el("div", { class: e.ready ? "problems muted" : "problems warn" }, e.problems.slice(0, 3).join("; "))
    : null;
  return el("li", {},
    el("div", { class: "what" },
      el("div", { class: "title" }, e.title),
      el("div", { class: "meta" }, el("span", { class: "chip" }, KIND_LABELS[e.kind] || e.kind), status),
      problems),
    el("div", { class: "actions" }, ...actions));
}

async function renderExams() {
  const exams = await api.exams();
  if (!exams.length) {
    $("#exams").replaceChildren(el("p", { class: "empty" },
      "Chưa có đề. Hãy thêm video ở thẻ \"Thêm đề video\" bên dưới. (Chép gói đề hoặc video vào thư mục đề rồi tải lại trang vẫn dùng được; xem đường dẫn bằng lệnh toeic-app config show.)"));
    return;
  }
  $("#exams").replaceChildren(el("ul", { class: "list" }, exams.map(examRow)));
}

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
          api.deleteSession(s.id, { keepalive: true })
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
  let state;
  if (s.status === "graded") state = el("span", { class: "chip ok" }, "Đã chấm");
  else if (s.completed_at) state = el("span", { class: "chip ok" }, "Đã nộp");
  else state = el("span", { class: "chip warn" }, `Đang làm ${s.recorded_count}/11`);
  const href = `/review.html?session=${encodeURIComponent(s.id)}`;
  return el("li", {},
    el("div", { class: "what" },
      el("div", { class: "title" }, el("a", { href }, s.exam_title || s.test_id)),
      el("div", { class: "meta" },
        state,
        el("span", { class: "num" }, fmtDateTime(s.created_at)),
        el("span", { class: "num", title: "Mã bài, dùng cho lệnh toeic-app session-info" }, `Mã ${s.id}`))),
    el("div", { class: "actions" }, link(href, "Xem lại"), del));
}

async function renderSessions() {
  const sessions = await api.sessions();
  if (!sessions.length) {
    $("#sessions").replaceChildren(el("p", { class: "empty" }, "Chưa có bài nào. Chọn một đề ở trên để bắt đầu."));
    return;
  }
  $("#sessions").replaceChildren(el("ul", { class: "list" }, sessions.map(sessionRow)));
}

mountClaudeConnect($("#claude-connect"));
mountVideoImport($("#video-import"), { onImported: () => renderExams().catch(() => {}) });
renderExams().catch((e) => $("#exams").replaceChildren(el("p", { class: "error" }, e.message)));
renderSessions().catch((e) => $("#sessions").replaceChildren(el("p", { class: "error" }, e.message)));
