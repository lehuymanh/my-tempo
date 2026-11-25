// Home page card: register the toeic-speaking MCP server in Claude Desktop.
import { api } from "./api.js";
import { el } from "./ui.js";

const STATUS = { added: "đã thêm", updated: "đã cập nhật", unchanged: "đã có sẵn" };

export function mountClaudeConnect(root) {
  const status = el("p", { class: "muted" }, "Đang kiểm tra Claude Desktop…");
  const button = el("button", { type: "button", class: "button" }, "Kết nối Claude Desktop");
  const result = el("div", { "aria-live": "polite" });
  button.hidden = true;
  root.replaceChildren(
    el("h2", { id: "cc-title" }, "Chấm bằng Claude"),
    el("p", {},
      "Sau khi kết nối, mở Claude Desktop và nhắn “chấm bài thi gần nhất”. Claude chỉ nhận chữ, số đo ",
      "và ảnh đề; bản ghi âm không rời khỏi máy."),
    status, button, result,
  );

  async function refresh() {
    let info;
    try {
      info = await api.claudeDesktop();
    } catch (e) {
      status.textContent = `Không kiểm tra được: ${e.message}`;
      return null;
    }
    if (!info.found) {
      status.textContent = "Chưa thấy Claude Desktop trên máy này. Cài và mở Claude Desktop một lần rồi tải lại trang.";
      button.hidden = true;
    } else if (info.connected) {
      status.textContent = "Đã kết nối. Nếu Claude chưa thấy công cụ toeic-speaking, thoát hẳn Claude Desktop rồi mở lại.";
      button.hidden = true;
    } else {
      const other = info.targets.find((t) => t.other_command);
      status.textContent = other
        ? `Claude Desktop đang dùng toeic-speaking của một bản app khác (${other.other_command}). Bấm để chuyển sang bản này.`
        : "Chưa kết nối.";
      button.hidden = false;
    }
    return info;
  }

  button.addEventListener("click", async () => {
    const info = await refresh();
    if (!info || !info.found || info.connected) return;
    const files = info.targets.map((t) => `• ${t.path}${t.exists ? "" : " (tạo mới)"}`).join("\n");
    const ok = window.confirm(
      `App sẽ thêm server toeic-speaking vào file cấu hình của Claude Desktop:\n${files}\n\n` +
      "Các thiết lập khác giữ nguyên, file cũ được sao lưu bên cạnh. Tiếp tục?",
    );
    if (!ok) return;
    button.disabled = true;
    try {
      const res = await api.connectClaudeDesktop();
      result.replaceChildren(
        el("ul", { class: "cc-list" }, res.results.map((r) =>
          el("li", {}, `${STATUS[r.status] || r.status}: ${r.path}`))),
        ...res.errors.map((m) => el("p", { class: "error" }, m)),
        el("p", { class: "page-note" },
          "Thoát hẳn Claude Desktop (chuột phải biểu tượng Claude ở khay hệ thống → Quit) rồi mở lại."),
      );
    } catch (e) {
      result.replaceChildren(el("p", { class: "error" }, e.message), ...e.errors.map((m) => el("p", { class: "error" }, m)));
    } finally {
      button.disabled = false;
      refresh();
    }
  });

  refresh();
}
