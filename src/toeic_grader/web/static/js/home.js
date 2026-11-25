import { api } from "./api.js";
import { $, el, fmtDateTime } from "./ui.js";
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
  const del = el("button", {
    class: "danger quiet",
    onclick: async () => {
      if (!window.confirm(`Xóa bài ${s.id}? Bản ghi âm sẽ bị xóa vĩnh viễn.`)) return;
      await api.deleteSession(s.id);
      renderSessions();
    },
  }, "Xóa");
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
