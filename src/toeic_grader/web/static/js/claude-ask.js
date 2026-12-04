// Messages the learner pastes into Claude Desktop or Claude Code. Each names the MCP server, the
// exact id and the tool sequence of the server's own prompt, so Claude acts at once instead of
// guessing (docs/PLAN_UX_MCP.md P2). Kept in one place: the server's prompts and these must agree.
import { api } from "./api.js";
import { el, toast } from "./ui.js";

const NO_TOOLS = "Nếu không thấy tool của toeic-speaking, dừng lại và nhắc tôi mở Cài đặt của app để kết nối.";

export const ASK = {
  speaking: (id) => [
    `Dùng MCP server toeic-speaking để chấm bài TOEIC Speaking có session_id = "${id}".`,
    "Làm theo prompt grade_session của server: get_session_overview → get_rubric (mỗi loại câu một lần) → get_item_evidence rồi submit_item_grade cho đủ Q1–11 → submit_session_summary.",
    "Nếu một điểm bị từ chối, sửa đúng các lỗi được liệt kê rồi gửi lại.",
    "Nhận xét bằng tiếng Việt. Khoảng điểm 0–200 lấy nguyên văn từ submit_session_summary, không tự tính.",
    NO_TOOLS,
  ].join("\n"),
  writing: (id) => [
    `Dùng MCP server toeic-speaking để chấm bài TOEIC Writing có session_id = "${id}".`,
    "Làm theo prompt grade_writing của server: get_writing_test → get_rubric cho write_sentence, respond_email, opinion_essay → submit_writing_grade cho đủ Q1–8 → submit_writing_summary.",
    "Câu 1–5 tự xem tranh; mỗi issue có quote chép đúng nguyên văn chữ của tôi. Nếu một điểm bị từ chối, sửa đúng các lỗi được liệt kê rồi gửi lại.",
    "Nhận xét bằng tiếng Việt. Khoảng điểm 0–200 lấy nguyên văn từ submit_writing_summary, không tự tính.",
    NO_TOOLS,
  ].join("\n"),
  fillWriting: (examId) => [
    `Dùng MCP server toeic-speaking để điền đề TOEIC Writing có exam_id = "${examId}".`,
    "Làm theo prompt fill_writing_exam của server: get_writing_sources để đọc tài liệu gốc → save_writing_exam với đủ 8 câu.",
    "Chép nguyên văn chữ tiếng Anh của đề. Câu 1–5: hai từ cho sẵn và tranh (cắt từ trang bằng {source, crop} nếu tranh nằm chung trang). Câu 6–7: chỉ subject, sent, body và directions, không From/To. Câu 8: câu hỏi.",
    "Sau khi lưu, báo lại các problems còn lại; nếu ready=true thì báo đề đã sẵn sàng.",
    NO_TOOLS,
  ].join("\n"),
  check: () => [
    "Dùng MCP server toeic-speaking: gọi list_sessions và list_writing_sessions rồi cho tôi xem 3 bài gần nhất của mỗi loại.",
    NO_TOOLS,
  ].join("\n"),
};

/** Copy `text`; when the browser refuses, show it so it can be copied by hand. */
export async function copyText(text, done = "Đã chép.") {
  try {
    await navigator.clipboard.writeText(text);
    toast(done, { iconName: "circle-check" });
  } catch {
    toast(`Không chép tự động được. Hãy chép tay: ${text}`, { iconName: "info", timeout: 15000 });
  }
}

/** The ways to grade: Claude Code run by the app (`auto` from autoGrade) on top, then paste a
 *  message into Claude (the learner's plan) or the paid API (`viaApi` from apiGrade), side by side.
 *  `sent` says what leaves the machine (SPEC 14.2). Once Claude Code can grade, its button is the
 *  page's one main action and the copy button steps down. */
export function gradeWays(title, text, sent, viaApi, auto) {
  const ask = askBlock(text);
  auto.ready.then((ok) => { if (ok) ask.button.classList.remove("primary"); });
  return el("div", { class: "grade-invite" },
    el("h2", { class: "grade-invite-title" }, title),
    auto.node,
    el("div", { class: "grade-ways" },
      el("div", { class: "grade-way" },
        el("h3", {}, "Claude Desktop hoặc Claude Code"),
        el("p", { class: "small" }, `Miễn phí theo gói Claude của bạn. Chép lời nhắn, dán vào Claude rồi gửi; Claude nhận ${sent}.`),
        el("div", { class: "actions" }, ask.button), ask.preview, ask.status),
      el("div", { class: "grade-way" },
        el("h3", {}, "Claude API"),
        el("p", { class: "small" }, "Chấm ngay trong app, không cần mở Claude. Tính phí theo token vào tài khoản API."),
        el("div", { class: "actions" }, viaApi.button))),
    viaApi.panel);
}

/** The message, visible before it is copied, its copy button and a line on the connection. */
export function askBlock(text, { label = "Chép lời nhắn", primary = true } = {}) {
  const button = el("button", { type: "button", class: primary ? "primary" : "" }, label);
  button.addEventListener("click", () =>
    copyText(text, "Đã chép lời nhắn. Dán vào Claude Desktop hoặc Claude Code rồi gửi."));
  const status = el("p", { class: "small muted ask-status" });
  api.claudeDesktop().then((info) => {
    if (info.connected) {
      status.textContent = "Claude Desktop đã kết nối với app.";
    } else {
      status.replaceChildren("Claude Desktop chưa kết nối với app. ",
        el("a", { href: "/settings.html#claude-connect" }, "Kết nối trong Cài đặt"),
        " (Claude Code: xem lệnh ở cùng trang).");
    }
  }).catch(() => status.remove());
  const preview = el("details", { class: "ask-preview" },
    el("summary", {}, "Xem lời nhắn"),
    el("pre", {}, text));
  return { button, preview, status };
}
