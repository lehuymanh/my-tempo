// Review page (PLAN_UI_REDESIGN §4.6): the score and the three things to practise first at the
// top, then one compact row per question that opens on demand. Answers play in a player that
// stays at the bottom of the screen.
import { api } from "./api.js";
import { apiGrade } from "./claude-api.js";
import { $, el, fmtDateTime, fmtNum, icon, MIC_LOUD_DBFS, MIC_QUIET_DBFS, TASK_LABELS, toast } from "./ui.js";

const sessionId = new URLSearchParams(location.search).get("session");
const player = $("#player");
let stopAt = null;
player.addEventListener("timeupdate", () => {
  if (stopAt !== null && player.currentTime >= stopAt) {
    player.pause();
    stopAt = null;
  }
});

const answer = $("#answer");

/** The shared player at the bottom, loaded with question `q` (waits for its metadata). */
async function answerFor(q) {
  const bar = $("#answer-bar");
  bar.hidden = false;
  document.body.classList.add("with-answer-bar");
  $("#answer-title").textContent = `Câu ${q}: bản ghi của bạn`;
  if (answer.dataset.q !== String(q)) {
    answer.dataset.q = String(q);
    answer.src = api.audioUrl(sessionId, q);
    await new Promise((resolve) => {
      answer.addEventListener("loadedmetadata", resolve, { once: true });
      answer.addEventListener("error", resolve, { once: true });
    });
  }
  return answer;
}

async function playAnswer(q, from = 0) {
  const audio = await answerFor(q);
  audio.currentTime = Math.max(0, from);
  audio.play();
}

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
    scoreBlock(session),
  );
}

let claudeConnected = null;

/** No grade yet: one line on how to get one, with the exact message to send Claude. */
function gradeInvite(session) {
  const graded = Object.keys(grades).length;
  const ask = `Chấm bài thi ${session.id}`;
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
  const how = claudeConnected === false
    ? el("p", { class: "small" }, "Claude Desktop chưa kết nối với app. ", el("a", { href: "/settings.html" }, "Kết nối trong Cài đặt"), " rồi bấm lại.")
    : el("p", { class: "small muted" }, `Bấm để chép lời nhắn “${ask}”, rồi dán vào Claude Desktop. Claude chỉ nhận chữ và số đo, bản ghi âm không rời khỏi máy.`);
  const viaApi = apiGrade({ kind: "speaking", sessionId: session.id, onDone: refresh });
  return el("div", { class: "grade-invite" },
    el("p", { class: "grade-invite-title" }, graded ? `Claude đã chấm ${graded}/11 câu, chưa có tổng kết.` : "Chưa chấm điểm"),
    how,
    el("div", { class: "actions" }, copy, viaApi.button),
    viaApi.panel);
}

function scoreBlock(session) {
  if (!gradeSummary) return gradeInvite(session);
  const sc = gradeSummary.score;
  const s = gradeSummary.summary;
  const [lo, hi] = sc.scaled_range;
  const [l1, l2] = sc.ets_levels;
  const top = s.top_priorities.slice(0, 3);
  return el("div", { class: "score-block" },
    el("div", { class: "score-range" },
      el("span", { class: "num big" }, `${lo}–${hi}`),
      el("span", { class: "muted" }, l1 === l2 ? `cấp ${l1} ETS` : `cấp ${l1}–${l2} ETS`),
      el("span", { class: "muted num small" }, `tổng thô ${sc.raw_total}/${sc.raw_max}`)),
    el("p", { class: "small warn" }, sc.label),
    top.length ? el("div", { class: "priorities" }, el("h3", {}, "3 việc nên luyện nhất"),
      el("ol", {}, ...top.map((p) => el("li", {}, p)))) : null,
    s.overall_strengths.length ? el("details", {}, el("summary", {}, "Điểm mạnh"),
      el("ul", {}, ...s.overall_strengths.map((p) => el("li", {}, p)))) : null,
    s.study_plan_7_days.length ? el("details", {}, el("summary", {}, "Kế hoạch 7 ngày"),
      el("ul", {}, ...s.study_plan_7_days.map((p) => el("li", {}, p)))) : null,
    s.items_needing_human_review.length
      ? el("p", { class: "small" }, `Câu cần giáo viên xem lại: ${s.items_needing_human_review.join(", ")}.`) : null,
    s.confidence_note ? el("p", { class: "small muted" }, s.confidence_note) : null);
}

function seekAudio(q, t) {
  if (t === null || t === undefined) return;
  playAnswer(q, t - 0.5);
}

function gradeView(item) {
  const g = grades[item.q];
  if (!g) return null;
  const top = MAX_SCORE[item.task] || 3;
  const chips = g.scores.map((s) =>
    el("span", { class: "badge score" }, `${CRITERION_LABELS[s.criterion] || s.criterion} ${s.score}/${top}`));
  const fb = g.feedback_vi;
  const issues = fb.issues.map((i) => el("li", {},
    i.timestamp_s !== null
      ? el("button", { class: "linklike num", title: "Nghe lại đoạn này", onclick: () => seekAudio(item.q, i.timestamp_s) }, `${fmtNum(i.timestamp_s, 1)} s`)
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

/** Loudness of the speech in a recording, in words (PLAN_VIDEO_FIDELITY §3, V2). */
function speechLevel(dbfs) {
  if (dbfs === null || dbfs === undefined) return null;
  const word = dbfs < MIC_QUIET_DBFS ? "nhỏ" : dbfs > MIC_LOUD_DBFS ? "to" : "vừa";
  return `${word} (${fmtNum(dbfs, 0)} dBFS)`;
}

let wordStop = null;

// Play a short clip around one word so the user can hear what the recogniser heard.
async function playWord(q, w) {
  clearTimeout(wordStop);
  const audio = await answerFor(q);
  audio.currentTime = Math.max(0, w.start - 0.3);
  audio.play();
  wordStop = setTimeout(() => audio.pause(), (w.end - w.start + 0.7) * 1000);
}

function transcriptView(s, q) {
  if (!s.words || !s.words.length) return el("p", { class: "transcript" }, s.transcript);
  const flagged = new Map();
  for (const f of activeFlags(s, q)) {
    if (f.word_pos !== null && f.word_pos !== undefined) {
      flagged.set(f.word_pos, [...(flagged.get(f.word_pos) || []), `/${f.ipa}/`]);
    }
  }
  const nodes = [];
  s.words.forEach((w, i) => {
    if (i) nodes.push(" ");
    const pct = Math.round(w.p * 100);
    const phones = flagged.get(i);
    if (phones) {
      nodes.push(el("button", {
        type: "button",
        class: w.p < s.low_conf_p ? "word low phone" : "word phone",
        title: `Có âm có thể chưa chuẩn: ${phones.join(", ")}. Bấm để nghe lại.`,
        "aria-label": `${w.w}, có âm có thể chưa chuẩn ${phones.join(", ")}. Nghe lại`,
        onclick: () => playWord(q, w),
      }, w.w));
    } else if (w.p < s.low_conf_p) {
      nodes.push(el("button", {
        type: "button",
        class: "word low",
        title: `Máy nghe không chắc (độ tin cậy ${pct}%). Bấm để nghe lại chỗ này.`,
        "aria-label": `${w.w}, máy nghe không chắc, độ tin cậy ${pct}%. Nghe lại`,
        onclick: () => playWord(q, w),
      }, w.w));
    } else {
      nodes.push(el("span", {
        class: "word",
        title: `Độ tin cậy ${pct}%. Bấm để nghe lại.`,
        onclick: () => playWord(q, w),
      }, w.w));
    }
  });
  return el("p", { class: "transcript" }, ...nodes);
}

// Short fixes for the sounds the phone model flags most for Vietnamese learners (SPEC 7.6: shown
// only next to a flag on that very sound).
const PHONE_TIPS = {
  TH: "Đặt đầu lưỡi giữa hai hàm răng rồi thổi hơi ra; đừng chặn hơi thành /t/.",
  DH: "Như /θ/ nhưng rung dây thanh: đầu lưỡi giữa hai hàm răng, không đọc thành /d/ hay /z/.",
  S: "Giữ tiếng xì /s/ rõ, nhất là ở cuối từ.",
  Z: "Xì hơi và rung dây thanh; ở cuối từ đừng đọc thành /s/ hay bỏ đi.",
  SH: "Tròn môi, lưỡi lùi về sau hơn /s/.",
  CH: "Bắt đầu như /t/ rồi bật ra /ʃ/, môi hơi tròn.",
  JH: "Như /tʃ/ nhưng rung dây thanh; không đọc thành /z/.",
  K: "Bật /k/ rõ bằng cuống lưỡi, nhất là ở cuối từ; đừng thay bằng /t/ hay nuốt mất.",
  T: "Đầu lưỡi chạm lợi trên rồi bật ra; ở cuối từ đừng nuốt mất.",
  D: "Đầu lưỡi chạm lợi trên, rung dây thanh; ở cuối từ đừng bỏ.",
  NG: "Cuống lưỡi chạm vòm mềm; không đổi thành /n/.",
  L: "Đầu lưỡi chạm lợi trên; /l/ cuối từ đừng nuốt hay đọc thành /n/.",
  R: "Cong lưỡi lên, không chạm vòm miệng; đừng đọc thành /z/ hay /l/.",
  V: "Răng trên chạm nhẹ môi dưới, rung dây thanh; không đọc thành /b/ hay /j/.",
};

let markedCorrect = new Set();
const flagKey = (q, f) => `${q}|${Number(f.start).toFixed(2)}|${f.phone}`;
const activeFlags = (s, q) =>
  ((s.phone_level && s.phone_level.flags) || []).filter((f) => !markedCorrect.has(flagKey(q, f)));

function phoneFlagsView(s, q) {
  const level = s.phone_level || {};
  if (level.status === "absent" || !level.status) return null;
  if (level.status !== "ok") {
    return level.reason
      ? el("p", { class: "muted small" }, `Chưa xét phát âm theo từng âm: ${level.reason}.`)
      : null;
  }
  const flags = level.flags || [];
  if (!flags.length) {
    return el("p", { class: "muted small" },
      "Máy không nghi âm nào trong câu này. Điều đó chưa có nghĩa là phát âm đã chuẩn: máy chỉ bắt được khoảng 1/4 số lỗi.");
  }
  const precision = level.precision ? Math.round(level.precision * 10) : 6;
  const items = flags.map((f) => {
    const marked = markedCorrect.has(flagKey(q, f));
    const heard = f.heard_ipa ? el("span", {}, ` nghe giống /${f.heard_ipa}/`) : null;
    const listen = el("button", {
      type: "button",
      class: "quiet",
      "aria-label": `Nghe lại âm /${f.ipa}/ trong từ ${f.word}`,
      onclick: () => playWord(q, { start: f.start, end: f.end }),
    }, icon("play", { size: 16 }), "Nghe");
    const mark = el("button", {
      type: "button",
      class: "quiet",
      "aria-pressed": marked ? "true" : "false",
      onclick: () => (marked ? unmarkCorrect(q, f) : markCorrect(q, f)),
    }, marked ? "Bỏ đánh dấu" : "Âm này đúng");
    const tip = PHONE_TIPS[f.phone] && !marked ? el("p", { class: "small phone-tip" }, `Gợi ý: ${PHONE_TIPS[f.phone]}`) : null;
    return el("li", { class: marked ? "marked" : "" },
      el("div", { class: "phone-line" },
        el("span", {},
          el("strong", { lang: "en" }, f.word), " ",
          el("span", { class: "ipa", lang: "en" }, `/${f.ipa}/`),
          marked ? el("span", { class: "muted" }, " · bạn đã đánh dấu là đúng") : heard,
          " ", el("span", { class: "muted num small" }, `${fmtNum(f.start, 1)} s`)),
        el("span", { class: "actions" }, listen, mark)),
      tip);
  });
  return el("div", { class: "phone-flags" },
    el("h4", {}, "Âm có thể chưa chuẩn"),
    el("p", { class: "muted small" },
      `Máy chỉ ra chỗ đáng nghi: khoảng ${precision}/10 lần là lỗi thật. Bấm Nghe để tự kiểm tra; nếu âm đó ổn, bấm "Âm này đúng" để sau này chỉnh ngưỡng cho giọng của bạn.`),
    el("ul", {}, ...items));
}

async function markCorrect(q, f) {
  try {
    await api.markPhoneCorrect(sessionId, { q, start: f.start, phone: f.phone, word: f.word, heard: f.heard || null, p_error: f.p_error });
  } catch (err) {
    toast(`Không lưu được: ${err.message}`, { iconName: "circle-x" });
    return;
  }
  markedCorrect.add(flagKey(q, f));
  refresh();
  toast(`Đã ghi: âm /${f.ipa}/ trong "${f.word}" là đúng.`, {
    iconName: "circle-check",
    undo: () => unmarkCorrect(q, f),
  });
}

async function unmarkCorrect(q, f) {
  try {
    await api.unmarkPhone(sessionId, q, f.start, f.phone);
  } catch (err) {
    toast(`Không bỏ được: ${err.message}`, { iconName: "circle-x" });
    return;
  }
  markedCorrect.delete(flagKey(q, f));
  refresh();
}

function renderAnalysis(s, q) {
  const lowNote = s.low_conf_count
    ? el("p", { class: "small low-note" },
      el("span", { class: "word-key" }, "Từ tô vàng"),
      ` (${s.low_conf_count}/${s.words.length} từ): máy nghe không chắc. Có thể do phát âm chưa rõ, nói nhỏ hoặc có tiếng ồn; máy vẫn viết ra từ tiếng Anh gần nhất nó nghe được. Bấm vào một từ để nghe lại chỗ đó.`)
    : null;
  const parts = [
    metric("Bắt đầu nói sau", s.response_latency_s !== null ? `${fmtNum(s.response_latency_s, 1)} s` : null),
    metric("Tốc độ", s.speech_rate_wpm !== null ? `${Math.round(s.speech_rate_wpm)} từ/phút` : null),
    metric("Mức nói:", speechLevel(s.speech_level_dbfs)),
    metric("Ngừng ≥ 1 s:", s.long_pause_count),
    metric("Từ đệm (ít nhất):", s.filled_pauses),
    metric("Khớp đề", s.match_rate !== null && s.match_rate !== undefined ? `${Math.round(s.match_rate * 100)}%` : null),
    metric("Thông tin đúng", s.facts_total ? `${s.facts_found}/${s.facts_total}` : null),
  ].filter(Boolean);
  return el("div", { class: "analysis" },
    el("h3", {}, s.transcript ? "Máy nghe được" : "Chỉ số đo được"),
    s.transcript ? transcriptView(s, q) : null,
    lowNote,
    phoneFlagsView(s, q),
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
  const [session, an, gr, fb] = await Promise.all([
    api.session(sessionId), api.analysis(sessionId), api.grades(sessionId),
    api.phoneFeedback(sessionId).catch(() => ({ correct: [] })),
  ]);
  markedCorrect = new Set(fb.correct.map((c) => flagKey(c.q, c)));
  analysis = Object.fromEntries(an.items.map((i) => [i.q, i]));
  grades = Object.fromEntries(gr.grades.map((g) => [g.q, g]));
  gradeSummary = gr.summary;
  queue = an.queue;
  renderSummary(session);
  // Keep the rows the user opened across the refreshes made while the analysis runs.
  const open = new Set([...document.querySelectorAll(".qrow[open]")].map((d) => Number(d.dataset.q)));
  $("#items").replaceChildren(...session.items.map((item) => renderItem(item, ctx, open)));
  const busy = queue.running !== null || queue.queued.length > 0;
  clearTimeout(pollTimer);
  if (busy) pollTimer = setTimeout(refresh, 3000);
}

function scoreChip(item) {
  const g = grades[item.q];
  if (!g) return null;
  const top = MAX_SCORE[item.task] || 3;
  const text = g.scores.map((s) => (s.criterion === "holistic" ? `${s.score}/${top}` : `${CRITERION_LABELS[s.criterion] || s.criterion} ${s.score}/${top}`)).join(" · ");
  return el("span", { class: "badge score accent" }, text);
}

/** At most two chips on the closed row: what most needs attention. */
function rowChips(item) {
  const chips = [];
  if (!item.has_audio) return [el("span", { class: "badge" }, "Chưa ghi")];
  for (const f of item.flags) {
    if (INFO_FLAGS.has(f) || chips.length >= 2) continue;
    const label = FLAG_LABELS[f] || f;
    const text = f === "overrun" && item.overrun_s ? `${label} ${fmtNum(item.overrun_s, 1)} s` : label;
    chips.push(el("span", { class: f === "overrun" ? "badge rec" : "badge warn" }, text));
  }
  const a = analysis[item.q] || {};
  const running = queue.running === item.q;
  if (chips.length < 2 && (running || (a.status && a.status !== "analyzed"))) {
    chips.push(el("span", { class: a.status === "failed" ? "badge rec" : "badge accent" },
      running ? "Đang phân tích…" : ANALYSIS_LABELS[a.status] || a.status));
  }
  if (grades[item.q] && grades[item.q].needs_review && chips.length < 2) chips.push(el("span", { class: "badge warn" }, "Cần giáo viên xem lại"));
  const n = a.summary ? activeFlags(a.summary, item.q).length : 0;
  if (n && chips.length < 2) chips.push(el("span", { class: "badge" }, `${n} âm nên nghe lại`));
  return chips;
}

function renderItem(item, { isVideo, done, timing }, open) {
  const body = [];
  const facts = [];
  if (item.duration_s !== null) {
    facts.push(el("span", { class: "num" }, `Đã nói ${fmtNum(item.duration_s, 1)} s / ${item.expected_resp_s} s`));
  }
  for (const f of item.flags) {
    if (INFO_FLAGS.has(f)) continue;
    const label = FLAG_LABELS[f] || f;
    facts.push(el("span", { class: f === "overrun" ? "badge rec" : "badge warn" },
      f === "overrun" && item.overrun_s ? `${label} khoảng ${fmtNum(item.overrun_s, 1)} s` : label));
  }
  if (facts.length) body.push(el("div", { class: "facts" }, ...facts));
  const gv = gradeView(item);
  if (gv) body.push(gv);
  const a = analysis[item.q];
  if (a && a.summary) body.push(renderAnalysis(a.summary, item.q));
  if (a && a.status === "failed") {
    body.push(el("p", { class: "error small" }, a.error || "Lỗi không rõ"),
      el("div", { class: "actions" }, el("button", { type: "button", onclick: () => rerun(item.q) }, "Phân tích lại")));
  }
  if (item.has_tail && item.flags.includes("overrun")) {
    body.push(el("details", {},
      el("summary", {}, "Nghe phần nói sau khi hết giờ (không chấm)"),
      el("audio", { controls: "", preload: "none", src: api.audioUrl(sessionId, item.q, true), "aria-label": `Phần nói quá giờ câu ${item.q}` })));
  }
  if (isVideo && done) {
    const t = timing[item.q] || {};
    if (t.text && t.text.sample_answer_text) {
      body.push(el("details", {}, el("summary", {}, "Lời trả lời mẫu của video (bản chép lời)"),
        el("p", { class: "sample-text", lang: "en" }, t.text.sample_answer_text)));
    }
    const buttons = [];
    if (t.sample_answer && t.sample_answer.length) {
      buttons.push(el("button", { type: "button", onclick: () => playSegments(`Câu ${item.q}: trả lời mẫu`, t.sample_answer) }, "Xem trả lời mẫu"));
    }
    if (t.teacher_review && t.teacher_review.length) {
      buttons.push(el("button", { type: "button", onclick: () => playSegments(`Câu ${item.q}: giáo viên chữa`, t.teacher_review) }, "Xem giáo viên chữa"));
    }
    if (buttons.length) body.push(el("div", { class: "actions" }, ...buttons));
  }
  const listen = item.has_audio
    ? el("button", {
      type: "button",
      class: "listen",
      "aria-label": `Nghe bản ghi câu ${item.q}`,
      onclick: (ev) => { ev.preventDefault(); ev.stopPropagation(); playAnswer(item.q); },
    }, icon("play", { size: 18 }), "Nghe")
    : null;
  const row = el("details", { class: "qrow", "data-q": item.q, open: open.has(item.q) ? "" : undefined },
    el("summary", {},
      el("span", { class: "qrow-name" }, el("strong", {}, `Câu ${item.q}`), el("span", { class: "muted small" }, TASK_LABELS[item.task])),
      el("span", { class: "qrow-chips" }, scoreChip(item), ...rowChips(item)),
      listen,
      icon("chevron-right", { size: 18, className: "qrow-caret" })),
    el("div", { class: "qrow-body" }, ...body));
  return row;
}

async function main() {
  const [session, snapshot] = await Promise.all([api.session(sessionId), api.sessionExam(sessionId)]);
  $("#title").textContent = `Xem lại: ${session.exam_title || session.test_id}`;
  renderSummary(session);
  const isVideo = snapshot.kind === "video";
  if (isVideo) player.src = api.videoUrl(snapshot.exam_id);
  const timing = isVideo ? Object.fromEntries(snapshot.data.items.map((i) => [i.q, i])) : {};
  ctx = { isVideo, done: Boolean(session.completed_at), timing };
  api.claudeDesktop().then((info) => {
    claudeConnected = Boolean(info.found && info.connected);
    if (!gradeSummary) renderSummary(session);
  }, () => {});
  $("#answer-close").addEventListener("click", () => {
    answer.pause();
    $("#answer-bar").hidden = true;
    document.body.classList.remove("with-answer-bar");
  });
  $("#toggle-all").addEventListener("click", () => {
    const rows = [...document.querySelectorAll(".qrow")];
    const openAll = rows.some((r) => !r.open);
    for (const r of rows) r.open = openAll;
    $("#toggle-all").textContent = openAll ? "Đóng tất cả" : "Mở tất cả";
  });
  await refresh();
}

main().catch((err) => $("#summary").replaceChildren(el("p", { class: "error" }, err.message)));
