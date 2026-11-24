import { api } from "./api.js";
import { $, el, TASK_LABELS } from "./ui.js";

const sessionId = new URLSearchParams(location.search).get("session");
const player = $("#player");
let stopAt = null;
player.addEventListener("timeupdate", () => {
  if (stopAt !== null && player.currentTime >= stopAt) {
    player.pause();
    stopAt = null;
  }
});

function playSegments(title, segments) {
  // Plays the first segment; the marker usually needs only one per question.
  const [start, end] = segments[0];
  $("#player-card").hidden = false;
  $("#player-title").textContent = title;
  player.currentTime = start;
  stopAt = end;
  player.play();
  $("#player-card").scrollIntoView({ behavior: "smooth" });
}

const FLAG_LABELS = {
  duration_mismatch: "thời lượng lệch quá 0,2 s",
  overrun: "nói quá giờ",
};

async function main() {
  const [session, snapshot] = await Promise.all([api.session(sessionId), api.sessionExam(sessionId)]);
  $("#title").textContent = `Xem lại: ${session.exam_title || session.test_id}`;
  const done = Boolean(session.completed_at);
  $("#summary").replaceChildren(
    el("p", {}, `Mã bài: ${session.id} · ${done ? "đã nộp" : "chưa nộp đủ 11 câu"}`),
    el("p", { class: "muted" }, "Chưa chấm điểm. Bước chấm sẽ có ở các giai đoạn sau."),
  );
  const isVideo = snapshot.kind === "video";
  if (isVideo) player.src = api.videoUrl(snapshot.exam_id);
  const timingByQ = isVideo ? Object.fromEntries(snapshot.data.items.map((i) => [i.q, i])) : {};

  const rows = session.items.map((item) => {
    const cells = [];
    if (item.has_audio) {
      cells.push(el("audio", { controls: "", preload: "none", src: api.audioUrl(sessionId, item.q) }));
    } else {
      cells.push(el("span", { class: "muted" }, "chưa ghi"));
    }
    const info = [];
    if (item.duration_s !== null) info.push(`${item.duration_s.toFixed(2)} s / ${item.expected_resp_s} s`);
    const badges = item.flags.map((f) => el("span", { class: f === "overrun" ? "badge rec" : "badge warn" }, FLAG_LABELS[f] || f));
    if (item.overrun_s) badges.push(el("span", { class: "muted" }, ` khoảng ${item.overrun_s.toFixed(1)} s`));
    const extra = [];
    if (item.has_tail) {
      extra.push(el("details", {}, el("summary", { class: "muted" }, "Phần ghi thêm sau khi hết giờ (không chấm)"),
        el("audio", { controls: "", preload: "none", src: api.audioUrl(sessionId, item.q, true) })));
    }
    if (isVideo && done) {
      const t = timingByQ[item.q] || {};
      if (t.sample_answer && t.sample_answer.length) {
        extra.push(el("button", { onclick: () => playSegments(`Câu ${item.q}: trả lời mẫu`, t.sample_answer) }, "Xem trả lời mẫu"), " ");
      }
      if (t.teacher_review && t.teacher_review.length) {
        extra.push(el("button", { onclick: () => playSegments(`Câu ${item.q}: giáo viên chữa`, t.teacher_review) }, "Xem giáo viên chữa"));
      }
    }
    return el("tr", { "data-q": item.q },
      el("td", {}, el("strong", {}, `Câu ${item.q}`), el("div", { class: "muted" }, TASK_LABELS[item.task])),
      el("td", {}, ...cells, el("div", {}, info.join(" "), " ", ...badges), ...extra));
  });
  $("#items").replaceChildren(el("table", {}, rows));
}

main().catch((err) => $("#summary").replaceChildren(el("p", { class: "error" }, err.message)));
