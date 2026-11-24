import { api } from "./api.js";
import { $, el, fmtDateTime, fmtNum, TASK_LABELS } from "./ui.js";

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
  duration_mismatch: "Thời lượng lệch quá 0,2 s",
  overrun: "Nói quá giờ",
};

function minutesSeconds(total) {
  const s = Math.round(total);
  const m = Math.floor(s / 60);
  return m ? `${m} phút ${s % 60} giây` : `${s} giây`;
}

function renderSummary(session) {
  const done = Boolean(session.completed_at);
  const recorded = session.items.filter((i) => i.has_audio);
  const spoken = recorded.reduce((sum, i) => sum + (i.duration_s || 0), 0);
  const overruns = session.items.filter((i) => i.flags.includes("overrun")).length;
  $("#summary").replaceChildren(
    el("div", { class: "summary-head" },
      el("span", { class: done ? "chip ok" : "chip warn" }, done ? "Đã nộp" : "Chưa nộp đủ 11 câu"),
      el("span", { class: "muted num" }, fmtDateTime(session.created_at)),
      el("span", { class: "muted num small", title: "Dùng cho lệnh toeic-app session-info" }, `Mã ${session.id}`)),
    el("p", { class: "stats" },
      el("span", { class: "num" }, `Đã ghi ${recorded.length}/11 câu`),
      el("span", { class: "num" }, `Thời gian trả lời ${minutesSeconds(spoken)}`),
      el("span", { class: "num" }, overruns ? `Nói quá giờ ở ${overruns} câu` : "Không câu nào nói quá giờ")),
    el("p", { class: "notice" }, "Chưa chấm điểm. Bước chấm sẽ có ở các giai đoạn sau; bản ghi âm được giữ lại để chấm khi đó."),
  );
}

function renderItem(item, { isVideo, done, timing }) {
  const body = [];
  if (item.has_audio) {
    body.push(el("audio", { controls: "", preload: "metadata", src: api.audioUrl(sessionId, item.q), "aria-label": `Bản ghi câu ${item.q}` }));
  } else {
    body.push(el("span", { class: "muted" }, "Chưa ghi"));
  }
  const facts = [];
  if (item.duration_s !== null) {
    facts.push(el("span", { class: "num" }, `${fmtNum(item.duration_s, 1)} s / ${item.expected_resp_s} s`));
  }
  for (const f of item.flags) {
    const label = FLAG_LABELS[f] || f;
    const text = f === "overrun" && item.overrun_s ? `${label} khoảng ${fmtNum(item.overrun_s, 1)} s` : label;
    facts.push(el("span", { class: f === "overrun" ? "badge rec" : "badge warn" }, text));
  }
  if (facts.length) body.push(el("div", { class: "facts" }, ...facts));
  if (item.has_tail && item.flags.includes("overrun")) {
    body.push(el("details", {},
      el("summary", {}, "Nghe phần nói sau khi hết giờ (không chấm)"),
      el("audio", { controls: "", preload: "none", src: api.audioUrl(sessionId, item.q, true), "aria-label": `Phần nói quá giờ câu ${item.q}` })));
  }
  if (isVideo && done) {
    const t = timing[item.q] || {};
    const buttons = [];
    if (t.sample_answer && t.sample_answer.length) {
      buttons.push(el("button", { onclick: () => playSegments(`Câu ${item.q}: trả lời mẫu`, t.sample_answer) }, "Xem trả lời mẫu"));
    }
    if (t.teacher_review && t.teacher_review.length) {
      buttons.push(el("button", { onclick: () => playSegments(`Câu ${item.q}: giáo viên chữa`, t.teacher_review) }, "Xem giáo viên chữa"));
    }
    if (buttons.length) body.push(el("div", { class: "actions" }, ...buttons));
  }
  return el("div", { class: "item", "data-q": item.q },
    el("div", { class: "label" }, el("strong", {}, `Câu ${item.q}`), el("span", { class: "muted small" }, TASK_LABELS[item.task])),
    el("div", { class: "body" }, ...body));
}

async function main() {
  const [session, snapshot] = await Promise.all([api.session(sessionId), api.sessionExam(sessionId)]);
  $("#title").textContent = `Xem lại: ${session.exam_title || session.test_id}`;
  renderSummary(session);
  const isVideo = snapshot.kind === "video";
  if (isVideo) player.src = api.videoUrl(snapshot.exam_id);
  const timing = isVideo ? Object.fromEntries(snapshot.data.items.map((i) => [i.q, i])) : {};
  const ctx = { isVideo, done: Boolean(session.completed_at), timing };
  $("#items").replaceChildren(...session.items.map((item) => renderItem(item, ctx)));
}

main().catch((err) => $("#summary").replaceChildren(el("p", { class: "error" }, err.message)));
