// Settings page: connect Claude Desktop step by step, the Claude Code command, and where the app
// keeps its data and configuration (docs/PLAN_UX_MCP.md P3).
import { api } from "./api.js";
import { ASK, askBlock, copyText } from "./claude-ask.js";
import { icon } from "./icons.js";
import { el, fmtDateTime } from "./ui.js";

const STATUS = { added: "đã thêm", updated: "đã cập nhật", unchanged: "đã có sẵn" };
const KIND = { installed: "bản cài đặt", dev: "bản phát triển (mã nguồn)" };

function step(n, title, done, ...body) {
  return el("li", { class: `setup-step ${done ? "done" : ""}` },
    el("span", { class: "step-mark", "aria-hidden": "true" }, done ? icon("circle-check") : String(n)),
    el("div", { class: "step-body" },
      el("p", { class: "step-title" }, title, done ? el("span", { class: "sr-only" }, " (xong)") : null),
      ...body));
}

/** A path with "copy" and, for a folder the server knows by `key`, "open". */
function pathRow(label, path, { key = null, note = null, canOpen = false } = {}) {
  const actions = el("div", { class: "actions" },
    el("button", { type: "button", class: "quiet", onclick: () => copyText(path, "Đã chép đường dẫn.") }, "Chép"));
  if (key && canOpen) {
    actions.append(el("button", {
      type: "button",
      class: "quiet",
      onclick: async () => {
        try {
          await api.openFolder(key);
        } catch (e) {
          copyText(path, `${e.message}. Đã chép đường dẫn.`);
        }
      },
    }, "Mở thư mục"));
  }
  return el("tr", {},
    el("th", { scope: "row" }, label),
    // Line breaks only after a backslash, never inside a folder name.
    el("td", {}, el("code", { class: "path" }, ...path.split(/(?<=\\)/).flatMap((part, i) => (i ? [el("wbr"), part] : [part]))),
      note ? el("p", { class: "small muted" }, note) : null),
    el("td", {}, actions));
}

export async function mountClaudeConnect(desktopRoot, codeRoot, storageRoot) {
  let setup;
  try {
    setup = await api.setup();
  } catch (e) {
    desktopRoot.replaceChildren(el("p", { class: "error" }, `Không đọc được cấu hình: ${e.message}`));
    return;
  }
  const result = el("div", { "aria-live": "polite" });

  async function renderDesktop() {
    let info;
    try {
      info = await api.claudeDesktop();
    } catch (e) {
      desktopRoot.replaceChildren(el("p", { class: "error" }, `Không kiểm tra được Claude Desktop: ${e.message}`));
      return null;
    }
    const other = info.targets.find((t) => t.other_command);
    const button = el("button", { type: "button", class: "primary" }, other ? "Chuyển sang bản này" : "Kết nối");
    button.addEventListener("click", () => connect(info, button));
    const last = setup.mcp_last_call;
    const ask = askBlock(ASK.check(), { label: "Chép lời nhắn thử", primary: false });
    const json = JSON.stringify({ mcpServers: { "toeic-speaking": setup.mcp_entry } }, null, 2);

    desktopRoot.replaceChildren(
      el("h2", { id: "cc-title" }, "Kết nối Claude Desktop"),
      el("p", {}, "Cách chấm mặc định, dùng gói Claude bạn đang có, không tốn phí API. Claude nhận chữ, số đo và ảnh đề; bản ghi âm không rời khỏi máy."),
      el("ol", { class: "setup-steps" },
        step(1, "Cài và mở Claude Desktop một lần", info.found,
          info.found
            ? el("p", { class: "small muted" }, "Đã thấy Claude Desktop trên máy này.")
            : el("p", { class: "small" }, "Chưa thấy. Tải ở claude.ai/download, mở một lần rồi tải lại trang này.")),
        step(2, "Bấm Kết nối để app tự ghi cấu hình", info.connected,
          info.connected
            ? el("p", { class: "small muted" }, `Đã ghi vào ${info.targets.map((t) => t.path).join(", ")}.`)
            : el("p", { class: "small" }, other
              ? `Claude Desktop đang trỏ tới ${KIND[other.other_kind] || "một bản app khác"}: ${other.other_command}. Bấm để dùng ${KIND[setup.kind]} đang mở trang này.`
              : "App thêm mục toeic-speaking vào file cấu hình của Claude Desktop; các thiết lập khác giữ nguyên, file cũ được sao lưu bên cạnh."),
          info.found && !info.connected ? el("div", { class: "actions" }, button) : null,
          result),
        step(3, "Thoát hẳn Claude Desktop rồi mở lại", Boolean(last),
          el("p", { class: "small" }, "Chuột phải biểu tượng Claude ở khay hệ thống (góc phải thanh tác vụ) → Quit. Đóng cửa sổ thôi là chưa đủ.")),
        step(4, "Thử: dán lời nhắn vào Claude Desktop", Boolean(last),
          el("p", { class: "small" }, last
            ? `Claude đã gọi app lần cuối lúc ${fmtDateTime(last.at)} (tool ${last.tool}). Kết nối chạy tốt.`
            : "Claude chưa gọi app lần nào. Dán lời nhắn này; Claude sẽ hỏi quyền dùng tool, chọn Cho phép."),
          el("div", { class: "actions" }, ask.button), ask.preview)),
      el("details", { class: "manual" },
        el("summary", {}, "Cấu hình thủ công"),
        el("p", { class: "small" }, "Nếu nút Kết nối không ghi được, mở file claude_desktop_config.json (Claude Desktop → Settings → Developer → Edit Config) và thêm đoạn này vào trong mcpServers:"),
        el("pre", {}, json),
        el("div", { class: "actions" },
          el("button", { type: "button", onclick: () => copyText(json, "Đã chép đoạn cấu hình.") }, "Chép đoạn cấu hình"))),
    );
    return info;
  }

  async function connect(info, button) {
    const files = info.targets.map((t) => `• ${t.path}${t.exists ? "" : " (tạo mới)"}`).join("\n");
    if (!window.confirm(`App sẽ thêm server toeic-speaking vào:\n${files}\n\nCác thiết lập khác giữ nguyên, file cũ được sao lưu bên cạnh. Tiếp tục?`)) return;
    button.disabled = true;
    try {
      const res = await api.connectClaudeDesktop();
      await renderDesktop();
      result.replaceChildren(
        el("ul", { class: "cc-list" }, res.results.map((r) =>
          el("li", {}, `${STATUS[r.status] || r.status}: ${r.path}`, r.backup ? ` (sao lưu: ${r.backup})` : ""))),
        ...res.errors.map((m) => el("p", { class: "error" }, m)),
        el("p", { class: "small" }, "Giờ làm bước 3: thoát hẳn Claude Desktop rồi mở lại."));
    } catch (e) {
      result.replaceChildren(el("p", { class: "error" }, e.message), ...(e.errors || []).map((m) => el("p", { class: "error" }, m)));
      button.disabled = false;
    }
  }

  codeRoot.replaceChildren(
    el("h2", { id: "ccode-title" }, "Dùng với Claude Code"),
    el("p", {}, "Claude Code dùng được cùng server. Chạy lệnh này một lần trong PowerShell (cần cài Claude Code trước), rồi mở lại Claude Code:"),
    el("pre", { class: "command" }, setup.claude_code_command),
    el("div", { class: "actions" },
      el("button", { type: "button", class: "primary", onclick: () => copyText(setup.claude_code_command, "Đã chép lệnh. Dán vào PowerShell rồi Enter.") }, "Chép lệnh"),
      el("button", { type: "button", onclick: () => copyText("claude mcp list", "Đã chép lệnh kiểm tra.") }, "Chép lệnh kiểm tra")),
    el("p", { class: "small muted" }, "“claude mcp list” phải hiện toeic-speaking kèm chữ Connected. Lời nhắn chép từ trang xem lại bài dán được vào cả Claude Desktop lẫn Claude Code."),
  );

  const can = setup.can_open;
  const env = Object.entries(setup.env).map(([k, v]) => `${k}=${v}`).join(", ");
  const tbody = el("tbody", {},
    pathRow("Thư mục dữ liệu", setup.data_dir, { key: "data", canOpen: can }),
    pathRow("Đề thi", setup.exams_dir, { key: "exams", canOpen: can }),
    pathRow("Bài đã làm, bản ghi âm", setup.sessions_dir, { key: "sessions", canOpen: can }),
    pathRow("Cơ sở dữ liệu", setup.db, { note: "Điểm, nhận xét, lịch sử. Sao lưu cả thư mục dữ liệu là đủ." }),
    pathRow("Mô hình nhận dạng giọng nói", setup.models_dir, { key: "models", canOpen: can }),
    pathRow("File cấu hình của app", setup.config_file, {
      key: "config",
      canOpen: can && setup.config_exists,
      note: setup.config_exists
        ? "Sửa bằng Notepad rồi khởi động lại app."
        : "Chưa có file: app dùng giá trị mặc định. Muốn đổi, tạo file này theo mẫu config.example.toml.",
    }),
    el("tr", {},
      el("th", { scope: "row" }, "API key Anthropic"),
      el("td", {}, `Windows Credential Manager, mục “${setup.keyring.service}” / “${setup.keyring.user}”.`,
        el("p", { class: "small muted" }, "Không ghi ra file. Xem hoặc xóa ở Control Panel → Credential Manager → Windows Credentials.")),
      el("td", {})));
  storageRoot.replaceChildren(
    el("h2", { id: "storage-title" }, "Dữ liệu và cấu hình nằm ở đâu"),
    el("p", {}, `Đang chạy ${KIND[setup.kind]}. Bài làm, đề và bản ghi âm đều nằm trên máy này.`,
      env ? ` Đường dẫn được đổi bằng biến môi trường: ${env}.` : ""),
    el("div", { class: "table-wrap" }, el("table", { class: "paths" }, tbody)),
  );

  const info = await renderDesktop();
  for (const t of info ? info.targets : []) {
    tbody.append(pathRow("Cấu hình Claude Desktop", t.path, {
      key: "claude",
      canOpen: can && t === info.targets[0] && t.exists,
      note: t.exists ? null : "Chưa có, sẽ tạo khi bấm Kết nối.",
    }));
  }
}
