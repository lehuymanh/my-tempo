// "Chấm tự động" on the two review pages (docs/PLAN_0_8_AUTOGRADE_DUOLINGO.md A2): the app runs
// the learner's own Claude Code on their Claude plan and shows the progress. The block says what is
// sent before anything leaves the machine (SPEC 14.2) and has a Stop button.
import { api } from "./api.js";
import { SENT } from "./claude-api.js";
import { el, sleep, toast } from "./ui.js";

const PLANS = { pro: "Pro", max: "Max", team: "Team", enterprise: "Enterprise" };

/** Returns { node, ready }: `ready` resolves to true once Claude Code is known to be able to grade,
 *  so the caller can make this the page's main action. `onDone()` runs when grades and summary
 *  are saved. */
export function autoGrade({ kind, sessionId, onDone }) {
  const node = el("div", { class: "auto-grade" },
    el("h3", {}, "Chấm tự động (Claude Code)"),
    el("p", { class: "small muted" }, "Đang kiểm tra Claude Code trên máy…"));
  const ready = api.claudeCode().then((info) => {
    if (info.problem) {
      node.replaceChildren(
        el("h3", {}, "Chấm tự động (Claude Code)"),
        el("p", { class: "small" }, `${info.problem} Khi Claude Code đã cài và đăng nhập bằng gói Claude, app tự chấm cả bài mà không cần dán lời nhắn. `,
          el("a", { href: "/settings.html#claude-connect" }, "Xem hướng dẫn trong Cài đặt")));
      return false;
    }
    fill(info);
    return true;
  }).catch(() => {
    node.remove();
    return false;
  });

  function fill(info) {
    const plan = PLANS[info.plan] || info.plan || "Claude";
    const start = el("button", { type: "button", class: "primary" }, "Chấm tự động");
    const stop = el("button", { type: "button", hidden: "" }, "Dừng");
    const bar = el("progress", { max: "1", value: "0", hidden: "" });
    const step = el("p", { class: "small", "aria-live": "polite" });
    let jobId = null;
    start.addEventListener("click", () => run());
    stop.addEventListener("click", async () => {
      stop.disabled = true;
      try {
        if (jobId) await api.claudeCodeStop(jobId);
      } catch (e) {
        toast(e.message, { iconName: "info", timeout: 10000 });
      }
    });
    node.replaceChildren(
      el("h3", {}, "Chấm tự động (Claude Code)"),
      el("p", { class: "small" }, `App mở Claude Code trên máy, dùng gói ${plan} đang đăng nhập, rồi chấm từng câu và viết tổng kết. `,
        `Claude nhận ${SENT[kind]}. Tính vào lượt dùng của gói như khi bạn tự dán lời nhắn; chấm nhiều liên tục có thể chạm giới hạn của gói.`),
      el("div", { class: "actions" }, start, stop),
      el("div", { class: "auto-grade-progress" }, bar, step));

    async function run() {
      start.disabled = true;
      stop.hidden = false;
      stop.disabled = false;
      bar.hidden = false;
      step.className = "small";
      try {
        let job = await api.claudeCodeGrade(kind, sessionId);
        jobId = job.job_id;
        while (job.state === "running") {
          bar.max = String(job.total + 1);  // the summary is the last step
          bar.value = String(job.done + (job.summary_saved ? 1 : 0));
          step.textContent = `${job.step}…`;
          await sleep(1500);
          job = await api.claudeCodeJob(job.job_id);
        }
        if (job.state === "done") {
          toast("Claude đã chấm xong.", { iconName: "circle-check", timeout: 10000 });
          onDone();
          return;
        }
        bar.hidden = true;
        step.className = job.state === "stopped" ? "small" : "small error";
        step.textContent = `${job.error} Bấm “Chấm tự động” để chạy lại.`;
      } catch (e) {
        bar.hidden = true;
        step.className = "small error";
        step.textContent = e.message;
      } finally {
        start.disabled = false;
        stop.hidden = true;
        jobId = null;
      }
    }
  }

  return { node, ready };
}
