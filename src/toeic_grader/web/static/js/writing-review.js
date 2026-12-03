// Writing review page (docs/PLAN_WRITING.md §3.4): the score range and what to practise first,
// then one row per question with the prompt, the answer (Claude's corrections highlighted), the
// facts the app measured, Claude's feedback, a corrected version and a model answer.
import { api } from "./api.js";
import { apiGrade } from "./claude-api.js";
import { $, el, fmtDateTime, icon, toast } from "./ui.js";

const sessionId = new URLSearchParams(location.search).get("session");
const TASKS = { write_sentence: "Viết câu theo tranh", respond_email: "Trả lời email", opinion_essay: "Bài luận nêu ý kiến" };
const MAX = { write_sentence: 3, respond_email: 4, opinion_essay: 5 };
const CONFIDENCE = { low: "thấp", medium: "trung bình", high: "cao" };
let session = null;

function minutesSeconds(total) {
  const s = Math.round(total);
  const m = Math.floor(s / 60);
  return m ? `${m} phút ${s % 60} giây` : `${s} giây`;
}

// ---- summary ----

function gradeInvite() {
  const graded = Object.keys(session.grades).length;
  const ask = `Chấm bài Writing ${session.id}`;
  const copy = el("button", {
    type: "button",
    class: "primary",
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(ask);
        toast(`Đã chép “${ask}”. Dán vào Claude Desktop để chấm.`, { iconName: "circle-check" });
      } catch {
        toast(`Hãy nhắn Claude: “${ask}”`, { iconName: "info", timeout: 10000 });
      }
    },
  }, "Chấm bằng Claude");
  const viaApi = apiGrade({ kind: "writing", sessionId: session.id, onDone: load });
  return el("div", { class: "grade-invite" },
    el("p", { class: "grade-invite-title" }, graded ? `Claude đã chấm ${graded}/8 câu, chưa có tổng kết.` : "Chưa chấm điểm"),
    el("p", { class: "small muted" }, `Bấm để chép lời nhắn “${ask}”, rồi dán vào Claude Desktop (dùng gói Claude bạn đang có). Claude nhận đề, tranh và bài viết của bạn để chấm theo thang ETS. Có API key thì chấm ngay trong app (tính phí).`),
    el("div", { class: "actions" }, copy, viaApi.button),
    viaApi.panel);
}

function scoreBlock() {
  const sum = session.summary;
  if (!sum) return gradeInvite();
  const sc = sum.score;
  const s = sum.summary;
  const [lo, hi] = sc.scaled_range;
  const list = (title, items, ordered = false) => (items.length
    ? el("details", {}, el("summary", {}, title), el(ordered ? "ol" : "ul", {}, items.map((p) => el("li", {}, p)))) : null);
  return el("div", { class: "score-block" },
    el("div", { class: "score-range" },
      el("span", { class: "num big" }, `${lo}–${hi}`),
      el("span", { class: "muted num small" }, `tổng thô ${sc.raw_total}/${sc.raw_max}`)),
    el("p", { class: "small warn" }, sc.label),
    s.top_priorities.length ? el("div", { class: "priorities" }, el("h3", {}, "3 việc nên luyện nhất"),
      el("ol", {}, s.top_priorities.slice(0, 3).map((p) => el("li", {}, p)))) : null,
    list("Điểm mạnh", s.overall_strengths),
    list("Kế hoạch 7 ngày", s.study_plan_7_days),
    s.confidence_note ? el("p", { class: "small muted" }, s.confidence_note) : null);
}

function renderSummary() {
  const written = session.answers.filter((a) => a.answer.trim());
  const essay = session.answers.find((a) => a.q === 8);
  const spent = session.answers.reduce((sum, a) => sum + a.active_s, 0);
  const done = Boolean(session.completed_at);
  const submit = done ? null : el("div", { class: "notice" },
    el("p", {}, "Bài chưa nộp (có thể trình duyệt bị đóng giữa chừng). Phần đã viết vẫn được lưu."),
    el("div", { class: "actions" }, el("button", {
      type: "button",
      onclick: async () => {
        await api.finishWriting(session.id);
        await load();
      },
    }, "Nộp bài với phần đã lưu")));
  $("#summary").replaceChildren(...[
    el("div", { class: "summary-head" },
      el("span", { class: done ? "chip ok" : "chip warn" }, session.summary ? "Đã chấm" : done ? "Đã nộp" : "Chưa nộp"),
      el("span", { class: "muted num" }, fmtDateTime(session.created_at)),
      el("span", { class: "muted num small" }, `Mã ${session.id}`)),
    el("p", { class: "stats" },
      el("span", { class: "num" }, `Đã viết ${written.length}/8 câu`),
      el("span", { class: "num" }, `Bài luận ${essay.evidence.words} từ`),
      el("span", { class: "num" }, `Thời gian làm ${minutesSeconds(spent)}`)),
    submit,
    scoreBlock(),
  ].filter(Boolean));
}

// ---- one question ----

/** The answer with each quoted mistake from Claude's feedback highlighted. */
function markedAnswer(text, issues) {
  const ranges = [];
  for (const issue of issues) {
    if (!issue.quote) continue;
    let at = text.indexOf(issue.quote);
    if (at < 0) at = text.toLowerCase().indexOf(issue.quote.toLowerCase());
    if (at >= 0 && !ranges.some((r) => at < r.end && at + issue.quote.length > r.start)) {
      ranges.push({ start: at, end: at + issue.quote.length, title: issue.problem });
    }
  }
  ranges.sort((a, b) => a.start - b.start);
  const nodes = [];
  let pos = 0;
  for (const r of ranges) {
    nodes.push(text.slice(pos, r.start), el("mark", { class: "w-err", title: r.title }, text.slice(r.start, r.end)));
    pos = r.end;
  }
  nodes.push(text.slice(pos));
  return el("div", { class: "w-answer", lang: "en" }, ...nodes);
}

function promptView(item) {
  if (item.task === "write_sentence") {
    return el("div", { class: "w-review-prompt" },
      el("img", { src: api.writingMediaUrl(session.id, item.image.split("/").pop()), alt: `Tranh câu ${item.q}` }),
      el("p", { lang: "en" }, "Từ cho sẵn: ", el("strong", {}, item.words.join(" / "))));
  }
  if (item.task === "respond_email") {
    const m = item.email;
    return el("details", { class: "w-review-prompt" }, el("summary", {}, `Email: ${m.subject}`),
      el("div", { class: "w-email", lang: "en" },
        el("dl", {}, [["From", m.from], ["To", m.to], ["Subject", m.subject], ["Sent", m.sent]]
          .flatMap(([k, v]) => [el("dt", {}, `${k}:`), el("dd", {}, v)])),
        m.body.split(/\n+/).map((p) => el("p", {}, p))),
      el("p", { lang: "en" }, el("strong", {}, "Directions: "), item.directions));
  }
  return el("p", { class: "w-review-prompt", lang: "en" }, el("strong", {}, "Đề: "), item.question);
}

function factsView(a) {
  const ev = a.evidence;
  const facts = [
    el("span", { class: "num" }, `${ev.words} từ`),
    el("span", { class: "num" }, `${ev.sentences} câu`),
    el("span", { class: "num" }, `Thời gian ${minutesSeconds(a.active_s)}`),
  ];
  if (ev.given_words) {
    for (const g of ev.given_words) {
      facts.push(g.used_as
        ? el("span", { class: "badge" }, `Có “${g.word}”${g.used_as !== g.word.toLowerCase() ? ` (${g.used_as})` : ""}`)
        : el("span", { class: "badge warn" }, `Không thấy “${g.word}”`));
    }
    if (ev.sentences > 1) facts.push(el("span", { class: "badge warn" }, `Viết ${ev.sentences} câu, đề yêu cầu một câu`));
  }
  if (ev.min_words) {
    facts.push(el("span", { class: ev.meets_min_words ? "badge" : "badge warn" }, `${ev.words}/${ev.min_words} từ`));
  }
  if (ev.question_marks !== undefined) facts.push(el("span", { class: "num" }, `${ev.question_marks} dấu hỏi`));
  return el("div", { class: "facts" }, ...facts);
}

function gradeView(g, top) {
  const fb = g.feedback_vi;
  return el("div", { class: "grade" },
    el("div", { class: "facts" },
      el("span", { class: "badge score" }, `Điểm ${g.score}/${top}`),
      el("span", { class: "muted small" }, `Độ tin cậy ${CONFIDENCE[g.confidence] || g.confidence}`),
      g.needs_review ? el("span", { class: "badge warn" }, "Cần giáo viên xem lại") : null),
    el("details", { class: "feedback", open: "" }, el("summary", {}, "Nhận xét"),
      fb.strengths.length ? el("p", { class: "small" }, el("strong", {}, "Điểm tốt: "), fb.strengths.join("; ")) : null,
      fb.issues.length ? el("ul", { class: "small" }, fb.issues.map((i) => el("li", {},
        i.quote ? el("q", { lang: "en" }, i.quote) : null, i.quote ? " " : null,
        `${i.problem}. `, el("span", { class: "fix" }, `Cách sửa: ${i.fix}`)))) : null,
      fb.practice.length ? el("p", { class: "small" }, el("strong", {}, "Luyện tập: "), fb.practice.join("; ")) : null),
    g.corrected_en ? el("details", {}, el("summary", {}, "Bài của bạn đã sửa lỗi"), el("p", { class: "sample-text w-pre", lang: "en" }, g.corrected_en)) : null,
    g.sample_en ? el("details", {}, el("summary", {}, "Bài mẫu"), el("p", { class: "sample-text w-pre", lang: "en" }, g.sample_en)) : null,
    g.limitations.length ? el("p", { class: "muted small" }, `Giới hạn: ${g.limitations.join("; ")}`) : null);
}

function rowChips(a, g, top) {
  const chips = [];
  if (g) chips.push(el("span", { class: "badge score accent" }, `${g.score}/${top}`));
  const ev = a.evidence;
  if (!a.answer.trim()) chips.push(el("span", { class: "badge warn" }, "Chưa viết"));
  else if (ev.given_words && ev.given_words.some((w) => !w.used_as)) chips.push(el("span", { class: "badge warn" }, "Thiếu từ cho sẵn"));
  else if (ev.min_words && !ev.meets_min_words) chips.push(el("span", { class: "badge warn" }, `${ev.words}/${ev.min_words} từ`));
  else chips.push(el("span", { class: "badge" }, `${ev.words} từ`));
  return chips;
}

function renderItem(a, item, open) {
  const g = session.grades[a.q];
  const top = MAX[a.task];
  const answer = a.answer.trim()
    ? markedAnswer(a.answer, g ? g.feedback_vi.issues : [])
    : el("p", { class: "muted" }, "(Không viết gì)");
  return el("details", { class: "qrow", "data-q": a.q, open: open ? "" : undefined },
    el("summary", {},
      el("span", { class: "qrow-name" }, el("strong", {}, `Câu ${a.q}`), el("span", { class: "muted small" }, TASKS[a.task])),
      el("span", { class: "qrow-chips" }, ...rowChips(a, g, top)),
      icon("chevron-right", { size: 18, className: "qrow-caret" })),
    el("div", { class: "qrow-body" },
      promptView(item),
      el("h3", { class: "w-label" }, "Bài của bạn"),
      answer,
      factsView(a),
      g ? gradeView(g, top) : null));
}

async function load() {
  session = await api.writingSession(sessionId);
  $("#title").textContent = `Xem lại: ${session.exam_title || session.test_id}`;
  document.title = `${session.exam_title || "Bài Writing"} · Xem lại`;
  renderSummary();
  const items = Object.fromEntries(session.exam.items.map((i) => [i.q, i]));
  const open = new Set([...document.querySelectorAll(".qrow[open]")].map((r) => Number(r.dataset.q)));
  $("#items").replaceChildren(...session.answers.map((a) => renderItem(a, items[a.q], open.has(a.q))));
}

$("#toggle-all").addEventListener("click", () => {
  const rows = [...document.querySelectorAll(".qrow")];
  const openAll = rows.some((r) => !r.open);
  for (const r of rows) r.open = openAll;
  $("#toggle-all").textContent = openAll ? "Đóng tất cả" : "Mở tất cả";
});

load().catch((err) => $("#summary").replaceChildren(el("p", { class: "error" }, err.message)));
