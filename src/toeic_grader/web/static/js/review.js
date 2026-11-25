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
  no_speech: "Không nghe thấy tiếng nói",
  too_quiet: "Tiếng quá nhỏ",
  clipping: "Tiếng bị rè (quá to)",
  noisy: "Nhiều tiếng ồn",
  capture_glitch: "Bản ghi bị giật (trình duyệt rớt âm thanh)",
  beep_tail_trimmed: "Đã cắt đuôi tiếng bíp",
  non_english_suspected: "Có thể không nói tiếng Anh",
  possible_monotone: "Giọng có thể đều đều",
  timer_lag: "Trình duyệt thu thiếu âm thanh (máy bận)",
  tab_hidden: "Cửa sổ thi bị ẩn khi đang ghi",
};
// Shown as information, not as a warning.
const INFO_FLAGS = new Set(["beep_tail_trimmed"]);

const ANALYSIS_LABELS = {
  pending: "Chưa ghi",
  recorded: "Đang chờ phân tích",
  analyzed: "Đã phân tích",
  failed: "Phân tích lỗi",
};

const CRITERION_LABELS = { pronunciation: "Phát âm", intonation_stress: "Ngữ điệu", holistic: "Điểm" };
const CONFIDENCE_LABELS = { low: "thấp", medium: "trung bình", high: "cao" };
const MAX_SCORE = { read_aloud: 3, express_opinion: 5 };

let grades = {}; // q -> grade saved by Claude
let gradeSummary = null;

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
  // Facts that hold for (almost) every question are stated once here instead of on each row.
  const analyzed = recorded.filter((i) => (analysis[i.q] || {}).status === "analyzed").length;
  const trimmed = session.items.filter((i) => i.flags.includes("beep_tail_trimmed")).length;
  const extra = [];
  if (recorded.length && Object.keys(analysis).length) {
    extra.push(el("span", { class: "num" }, analyzed === recorded.length
      ? "Đã phân tích đủ"
      : `Đã phân tích ${analyzed}/${recorded.length} câu`));
  }
  if (trimmed) {
    extra.push(el("span", {
      class: "num",
      title: "Đầu bản ghi có lọt tiếng bíp từ loa; app đã bỏ đoạn đó trước khi đo.",
    }, `Đã bỏ đuôi tiếng bíp ở ${trimmed} câu`));
  }
  $("#summary").replaceChildren(
    el("div", { class: "summary-head" },
      el("span", { class: done ? "chip ok" : "chip warn" },
        gradeSummary ? "Đã chấm" : done ? "Đã nộp" : "Chưa nộp đủ 11 câu"),
      el("span", { class: "muted num" }, fmtDateTime(session.created_at)),
      el("span", { class: "muted num small", title: "Dùng cho lệnh toeic-app session-info" }, `Mã ${session.id}`)),
    el("p", { class: "stats" },
      el("span", { class: "num" }, `Đã ghi ${recorded.length}/11 câu`),
      el("span", { class: "num" }, `Thời gian trả lời ${minutesSeconds(spoken)}`),
      el("span", { class: "num" }, overruns ? `Nói quá giờ ở ${overruns} câu` : "Không câu nào nói quá giờ"),
      ...extra),
    scoreBlock(),
  );
}

function scoreBlock() {
  const graded = Object.keys(grades).length;
  if (!gradeSummary) {
    const text = graded
      ? `Claude đã chấm ${graded}/11 câu, chưa có tổng kết.`
      : "Chưa chấm điểm. Mở Claude (Claude Desktop hoặc Claude Code đã kết nối app) và nhắn “chấm bài thi gần nhất”. Cách kết nối: xem README.";
    return el("p", { class: "notice" }, text);
  }
  const sc = gradeSummary.score;
  const s = gradeSummary.summary;
  const [lo, hi] = sc.scaled_range;
  const [l1, l2] = sc.ets_levels;
  return el("div", { class: "score-block" },
    el("div", { class: "score-range" },
      el("span", { class: "num big" }, `${lo}–${hi}`),
      el("span", { class: "muted" }, l1 === l2 ? `cấp ${l1} ETS` : `cấp ${l1}–${l2} ETS`),
      el("span", { class: "muted num small" }, `tổng thô ${sc.raw_total}/${sc.raw_max}`)),
    el("p", { class: "small warn" }, sc.label),
    s.top_priorities.length ? el("div", {}, el("strong", {}, "Ưu tiên luyện tập"),
      el("ul", {}, ...s.top_priorities.map((p) => el("li", {}, p)))) : null,
    s.overall_strengths.length ? el("div", {}, el("strong", {}, "Điểm mạnh"),
      el("ul", {}, ...s.overall_strengths.map((p) => el("li", {}, p)))) : null,
    s.study_plan_7_days.length ? el("details", {}, el("summary", {}, "Kế hoạch 7 ngày"),
      el("ul", {}, ...s.study_plan_7_days.map((p) => el("li", {}, p)))) : null,
    s.items_needing_human_review.length
      ? el("p", { class: "small" }, `Câu cần giáo viên xem lại: ${s.items_needing_human_review.join(", ")}.`) : null,
    s.confidence_note ? el("p", { class: "small muted" }, s.confidence_note) : null);
}

function seekAudio(audio, t) {
  if (!audio || t === null || t === undefined) return;
  audio.currentTime = Math.max(0, t - 0.5);
  audio.play();
}

function gradeView(item, audio) {
  const g = grades[item.q];
  if (!g) return null;
  const top = MAX_SCORE[item.task] || 3;
  const chips = g.scores.map((s) =>
    el("span", { class: "badge score" }, `${CRITERION_LABELS[s.criterion] || s.criterion} ${s.score}/${top}`));
  const fb = g.feedback_vi;
  const issues = fb.issues.map((i) => el("li", {},
    i.timestamp_s !== null
      ? el("button", { class: "linklike num", title: "Nghe lại đoạn này", onclick: () => seekAudio(audio, i.timestamp_s) }, `${fmtNum(i.timestamp_s, 1)} s`)
      : null,
    i.timestamp_s !== null ? " " : null,
    i.quote ? el("q", {}, i.quote) : null,
    i.quote ? " " : null,
    `${i.problem}. `, el("span", { class: "fix" }, `Cách sửa: ${i.fix}`)));
  return el("div", { class: "grade" },
    el("div", { class: "facts" }, ...chips,
      el("span", { class: "muted small" }, `Độ tin cậy ${CONFIDENCE_LABELS[g.confidence] || g.confidence}`),
      g.needs_review ? el("span", { class: "badge warn" }, "Cần giáo viên xem lại") : null),
    el("details", { class: "feedback", open: "" }, el("summary", {}, "Nhận xét"),
      fb.strengths.length ? el("p", { class: "small" }, el("strong", {}, "Điểm tốt: "), fb.strengths.join("; ")) : null,
      issues.length ? el("ul", { class: "small" }, ...issues) : null,
      fb.practice.length ? el("p", { class: "small" }, el("strong", {}, "Luyện tập: "), fb.practice.join("; ")) : null,
      g.improved_answer_en ? el("details", {}, el("summary", {}, "Bài mẫu gợi ý"), el("p", { class: "sample-text", lang: "en" }, g.improved_answer_en)) : null,
      g.limitations.length ? el("p", { class: "muted small" }, `Giới hạn của bằng chứng: ${g.limitations.join("; ")}`) : null));
}

let analysis = {};
let queue = { queued: [], running: null };

function metric(label, value) {
  return value === null || value === undefined ? null : el("span", { class: "num" }, `${label} ${value}`);
}

let wordStop = null;

// Play a short clip around one word so the user can hear what the recogniser heard.
function playWord(audio, w) {
  clearTimeout(wordStop);
  audio.currentTime = Math.max(0, w.start - 0.3);
  audio.play();
  wordStop = setTimeout(() => audio.pause(), (w.end - w.start + 0.7) * 1000);
}

function transcriptView(s, audio) {
  if (!s.words || !s.words.length) return el("p", { class: "transcript" }, s.transcript);
  const nodes = [];
  s.words.forEach((w, i) => {
    if (i) nodes.push(" ");
    const pct = Math.round(w.p * 100);
    if (w.p < s.low_conf_p) {
      nodes.push(el("button", {
        type: "button",
        class: "word low",
        title: `Máy nghe không chắc (độ tin cậy ${pct}%). Bấm để nghe lại chỗ này.`,
        "aria-label": `${w.w}, máy nghe không chắc, độ tin cậy ${pct}%. Nghe lại`,
        onclick: () => audio && playWord(audio, w),
      }, w.w));
    } else {
      nodes.push(el("span", {
        class: "word",
        title: `Độ tin cậy ${pct}%. Bấm để nghe lại.`,
        onclick: () => audio && playWord(audio, w),
      }, w.w));
    }
  });
  return el("p", { class: "transcript" }, ...nodes);
}

function renderAnalysis(s, audio) {
  const lowNote = s.low_conf_count
    ? el("p", { class: "small low-note" },
      el("span", { class: "word-key" }, "Từ tô vàng"),
      ` (${s.low_conf_count}/${s.words.length} từ): máy nghe không chắc. Có thể do phát âm chưa rõ, nói nhỏ hoặc có tiếng ồn; máy vẫn viết ra từ tiếng Anh gần nhất nó nghe được. Bấm vào một từ để nghe lại chỗ đó.`)
    : null;
  const parts = [
    metric("Bắt đầu nói sau", s.response_latency_s !== null ? `${fmtNum(s.response_latency_s, 1)} s` : null),
    metric("Tốc độ", s.speech_rate_wpm !== null ? `${Math.round(s.speech_rate_wpm)} từ/phút` : null),
    metric("Ngừng ≥ 1 s:", s.long_pause_count),
    metric("Từ đệm (ít nhất):", s.filled_pauses),
    metric("Khớp đề", s.match_rate !== null && s.match_rate !== undefined ? `${Math.round(s.match_rate * 100)}%` : null),
    metric("Thông tin đúng", s.facts_total ? `${s.facts_found}/${s.facts_total}` : null),
  ].filter(Boolean);
  return el("details", { class: "analysis" },
    el("summary", {}, s.transcript ? `Máy nghe được: “${s.transcript.slice(0, 90)}${s.transcript.length > 90 ? "…" : ""}”` : "Chỉ số đo được"),
    s.transcript ? transcriptView(s, audio) : null,
    lowNote,
    el("div", { class: "facts" }, ...parts),
    el("p", { class: "muted small" }, "Các ngưỡng là tạm thời, chưa hiệu chỉnh với điểm giám khảo. Transcript do máy nghe nên có thể sai."));
}

async function rerun(qn) {
  await api.analyze(sessionId, qn);
  refresh();
}

let ctx = null;
let pollTimer = null;

async function refresh() {
  const [session, an, gr] = await Promise.all([api.session(sessionId), api.analysis(sessionId), api.grades(sessionId)]);
  analysis = Object.fromEntries(an.items.map((i) => [i.q, i]));
  grades = Object.fromEntries(gr.grades.map((g) => [g.q, g]));
  gradeSummary = gr.summary;
  queue = an.queue;
  renderSummary(session);
  $("#items").replaceChildren(...session.items.map((item) => renderItem(item, ctx)));
  const busy = queue.running !== null || queue.queued.length > 0;
  clearTimeout(pollTimer);
  if (busy) pollTimer = setTimeout(refresh, 3000);
}

function renderItem(item, { isVideo, done, timing }) {
  const body = [];
  let audio = null;
  if (item.has_audio) {
    audio = el("audio", { controls: "", preload: "metadata", src: api.audioUrl(sessionId, item.q), "aria-label": `Bản ghi câu ${item.q}` });
    body.push(audio);
  } else {
    body.push(el("span", { class: "muted" }, "Chưa ghi"));
  }
  const facts = [];
  if (item.duration_s !== null) {
    facts.push(el("span", { class: "num" }, `${fmtNum(item.duration_s, 1)} s / ${item.expected_resp_s} s`));
  }
  // Per row: only flags worth acting on. Information flags are summarised at the top.
  for (const f of item.flags) {
    if (INFO_FLAGS.has(f)) continue;
    const label = FLAG_LABELS[f] || f;
    const text = f === "overrun" && item.overrun_s ? `${label} khoảng ${fmtNum(item.overrun_s, 1)} s` : label;
    facts.push(el("span", { class: f === "overrun" ? "badge rec" : "badge warn" }, text));
  }
  if (item.has_audio) {
    const a = analysis[item.q] || {};
    const running = queue.running === item.q;
    if (running || a.status !== "analyzed") {
      facts.push(el("span", { class: a.status === "failed" ? "badge rec" : "badge accent" },
        running ? "Đang phân tích…" : ANALYSIS_LABELS[a.status] || a.status || ""));
    }
  }
  if (facts.length) body.push(el("div", { class: "facts" }, ...facts));
  const gv = gradeView(item, audio);
  if (gv) body.push(gv);
  const a = analysis[item.q];
  if (a && a.summary) body.push(renderAnalysis(a.summary, audio));
  if (a && a.status === "failed") {
    body.push(el("p", { class: "error small" }, a.error || "Lỗi không rõ"),
      el("div", { class: "actions" }, el("button", { onclick: () => rerun(item.q) }, "Phân tích lại")));
  }
  if (item.has_tail && item.flags.includes("overrun")) {
    body.push(el("details", {},
      el("summary", {}, "Nghe phần nói sau khi hết giờ (không chấm)"),
      el("audio", { controls: "", preload: "none", src: api.audioUrl(sessionId, item.q, true), "aria-label": `Phần nói quá giờ câu ${item.q}` })));
  }
  if (isVideo && done) {
    const t = timing[item.q] || {};
    if (t.text && t.text.sample_answer_text) {
      body.push(el("details", {}, el("summary", {}, "Lời trả lời mẫu (bản chép lời)"),
        el("p", { class: "sample-text" }, t.text.sample_answer_text)));
    }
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
  ctx = { isVideo, done: Boolean(session.completed_at), timing };
  await refresh();
}

main().catch((err) => $("#summary").replaceChildren(el("p", { class: "error" }, err.message)));
