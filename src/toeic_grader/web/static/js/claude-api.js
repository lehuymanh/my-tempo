// Grading through the Claude API (SPEC 9, docs/PLAN_WRITING.md W6): the API key card on the
// Settings page and the "grade now" panel of the two review pages. The panel says what will be
// sent before anything leaves the machine (SPEC 14.2).
import { api } from "./api.js";
import { el, sleep, toast } from "./ui.js";

export const SENT = {
  writing: "đề bài, ảnh đề Câu 1–5 và bài viết của bạn",
  speaking: "đề bài, ảnh đề và bằng chứng bài nói dạng chữ và số (bản chép lời, số đo trôi chảy, ngữ điệu, phát âm); bản ghi âm không được gửi",
};

const num = (n) => n.toLocaleString("vi-VN", { maximumFractionDigits: 4 });
const usd = (n) => `${num(n)} USD`;

/** Settings card: store or delete the key (kept in Windows Credential Manager by the app). */
export function mountClaudeApiKey(root) {
  const status = el("p", { "aria-live": "polite" }, "Đang kiểm tra…");
  const input = el("input", { type: "password", id: "api-key", autocomplete: "off", spellcheck: "false", class: "api-key-input" });
  const save = el("button", { type: "submit", class: "primary" }, "Lưu key");
  const remove = el("button", { type: "button", hidden: "" }, "Xóa key");
  const form = el("form", { class: "api-key-form" },
    el("label", { for: "api-key" }, "API key Anthropic"),
    el("div", { class: "actions" }, input, save, remove));
  root.replaceChildren(
    el("h2", { id: "ca-title" }, "Chấm qua Claude API (tính phí)"),
    el("p", {}, "Không cần mở Claude Desktop: ở trang xem lại bài, bấm “Chấm ngay qua API” là app tự gọi Claude và hiện điểm. ",
      "Anthropic tính phí theo số token vào tài khoản API của bạn (tách riêng với gói Claude Pro/Max)."),
    el("ol", { class: "plain-steps small" },
      el("li", {}, "Vào console.anthropic.com, đăng nhập, nạp tiền (Billing) rồi tạo key ở mục API Keys."),
      el("li", {}, "Dán key vào ô dưới và bấm Lưu key."),
      el("li", {}, "Ở trang xem lại bài, bấm “Chấm ngay qua API”, chọn model; chi phí ước tính hiện ra khi chấm xong.")),
    el("p", { class: "small muted" }, "Mỗi lần chấm, app gửi lên Anthropic: đề bài, ảnh đề và bài viết (Writing) hoặc bằng chứng bài nói dạng chữ và số (Speaking). ",
      "Bản ghi âm không rời khỏi máy. Key được cất trong Windows Credential Manager (mục “toeic-grader”), không ghi ra file."),
    status, form);

  async function refresh() {
    try {
      const info = await api.claudeApi();
      status.textContent = info.problem || (info.has_key ? "Đã lưu key trên máy này." : "Chưa có key.");
      remove.hidden = !info.has_key;
    } catch (e) {
      status.textContent = `Không kiểm tra được: ${e.message}`;
    }
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!input.value.trim()) return;
    save.disabled = true;
    try {
      await api.saveClaudeApiKey(input.value);
      input.value = "";
      toast("Đã lưu API key vào Windows Credential Manager.", { iconName: "circle-check" });
    } catch (err) {
      toast(err.message, { iconName: "info", timeout: 10000 });
    } finally {
      save.disabled = false;
      refresh();
    }
  });

  remove.addEventListener("click", async () => {
    if (!window.confirm("Xóa API key khỏi máy này? Chấm qua Claude Desktop vẫn dùng được.")) return;
    try {
      await api.deleteClaudeApiKey();
      toast("Đã xóa API key.", { iconName: "circle-check" });
    } catch (err) {
      toast(err.message, { iconName: "info", timeout: 10000 });
    }
    refresh();
  });

  refresh();
}

/** A "grade now" button and the panel it opens; `onDone()` runs once every grade and the
 *  summary are saved. Grading again only does the questions still missing. */
export function apiGrade({ kind, sessionId, onDone }) {
  const panel = el("div", { class: "api-grade", hidden: "" });
  const button = el("button", { type: "button", "aria-expanded": "false" }, "Chấm ngay qua API");
  button.addEventListener("click", async () => {
    const show = panel.hidden;
    panel.hidden = !show;
    button.setAttribute("aria-expanded", String(show));
    if (show && !panel.childElementCount) await fill();
  });

  async function fill() {
    let info;
    try {
      info = await api.claudeApi();
    } catch (e) {
      panel.replaceChildren(el("p", { class: "error" }, e.message));
      return;
    }
    if (!info.has_key) {
      panel.replaceChildren(el("p", { class: "small" }, info.problem || "Chưa có API key. ",
        el("a", { href: "/settings.html#claude-api" }, "Thêm key trong Cài đặt"), " rồi bấm lại."));
      return;
    }
    const select = el("select", { id: `api-model-${kind}` }, info.models.map((m) =>
      el("option", { value: m.id, ...(m.id === info.model ? { selected: "" } : {}) }, m.label)));
    const price = el("p", { class: "small muted" });
    const showPrice = () => {
      const m = info.models.find((x) => x.id === select.value);
      price.textContent = `Giá ${m.label.split(" (")[0]}: ${num(m.usd_in)} USD mỗi triệu token gửi đi, ${num(m.usd_out)} USD mỗi triệu token Claude viết ra.`;
    };
    select.addEventListener("change", showPrice);
    showPrice();
    const start = el("button", { type: "button", class: "primary" }, "Bắt đầu chấm");
    const progress = el("div", { "aria-live": "polite" });
    start.addEventListener("click", () => run(select.value, start, progress));
    panel.replaceChildren(
      el("p", { class: "small" }, `App sẽ gửi lên Anthropic ${SENT[kind]}. Phí tính theo token vào tài khoản API của bạn; chi phí ước tính hiện ra khi chấm xong.`),
      el("div", { class: "actions" }, el("label", { for: select.id }, "Model"), select, start),
      price,
      progress);
  }

  async function run(model, start, progress) {
    start.disabled = true;
    try {
      let job = await api.claudeApiGrade(kind, sessionId, model);
      while (job.state === "running") {
        progress.replaceChildren(el("p", { class: "small" }, `${job.step}…`));
        await sleep(1500);
        job = await api.claudeApiJob(job.job_id);
      }
      if (job.summary_saved) {
        toast(`Claude đã chấm xong. Chi phí ước tính: ${usd(job.cost_usd)}.`, { iconName: "circle-check", timeout: 10000 });
        onDone();
        return;
      }
      progress.replaceChildren(el("div", {},  // el() skips the parts that are null
        job.error ? el("p", { class: "error" }, job.error) : null,
        job.failed.length ? el("ul", { class: "small" }, job.failed.map((f) => el("li", {}, `Câu ${f.q}: ${f.problem}`))) : null,
        el("p", { class: "small muted" }, `Chi phí ước tính lượt này: ${usd(job.cost_usd)}. Bấm “Bắt đầu chấm” lần nữa để chấm phần còn thiếu; câu đã chấm được giữ.`)));
    } catch (e) {
      progress.replaceChildren(el("p", { class: "error" }, e.message));
    } finally {
      start.disabled = false;
    }
  }

  return { button, panel };
}
