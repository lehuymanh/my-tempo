import { api } from "./api.js";
import { $, el } from "./ui.js";

async function renderExams() {
  const exams = await api.exams();
  if (!exams.length) {
    $("#exams").replaceChildren(el("p", { class: "muted" }, "Chưa có đề. Chép gói đề hoặc video vào thư mục đề rồi tải lại trang."));
    return;
  }
  const rows = exams.map((e) => {
    const kind = e.kind === "pack" ? "Gói đề" : "Video";
    let actions;
    if (e.kind === "pack") {
      actions = e.ready
        ? el("a", { href: `/exam.html?exam=${encodeURIComponent(e.id)}` }, el("button", { class: "primary" }, "Làm bài"))
        : el("span", { class: "error" }, "Đề lỗi");
    } else {
      const markBtn = el("a", { href: `/marker.html?exam=${encodeURIComponent(e.id)}` }, el("button", {}, "Đánh dấu mốc"));
      actions = e.ready
        ? el("span", {},
            el("a", { href: `/video-exam.html?exam=${encodeURIComponent(e.id)}` }, el("button", { class: "primary" }, "Làm bài")),
            " ",
            el("a", { href: `/video-exam.html?exam=${encodeURIComponent(e.id)}&preview=1` }, el("button", {}, "Xem thử")),
            " ",
            markBtn)
        : markBtn;
    }
    const problems = e.problems.length
      ? el("div", { class: e.ready ? "muted" : "warn" }, e.problems.slice(0, 3).join("; "))
      : null;
    return el("tr", {}, el("td", {}, el("strong", {}, e.title), problems), el("td", {}, kind), el("td", {}, actions));
  });
  $("#exams").replaceChildren(el("table", {}, el("tr", {}, el("th", {}, "Đề"), el("th", {}, "Loại"), el("th", {}, "")), rows));
}

async function renderSessions() {
  const sessions = await api.sessions();
  if (!sessions.length) {
    $("#sessions").replaceChildren(el("p", { class: "muted" }, "Chưa có bài nào."));
    return;
  }
  const rows = sessions.map((s) => {
    const del = el("button", {
      class: "danger",
      onclick: async () => {
        if (!window.confirm(`Xóa bài ${s.id}? Bản ghi âm sẽ bị xóa vĩnh viễn.`)) return;
        await api.deleteSession(s.id);
        renderSessions();
      },
    }, "Xóa");
    const state = s.completed_at ? "đã nộp" : `đang làm (${s.recorded_count}/11)`;
    return el("tr", {},
      el("td", {}, el("a", { href: `/review.html?session=${encodeURIComponent(s.id)}` }, s.id)),
      el("td", {}, s.exam_title || s.test_id),
      el("td", {}, state),
      el("td", {}, del));
  });
  $("#sessions").replaceChildren(el("table", {}, el("tr", {}, el("th", {}, "Mã"), el("th", {}, "Đề"), el("th", {}, "Trạng thái"), el("th", {}, "")), rows));
}

renderExams().catch((e) => $("#exams").replaceChildren(el("p", { class: "error" }, e.message)));
renderSessions().catch((e) => $("#sessions").replaceChildren(el("p", { class: "error" }, e.message)));
