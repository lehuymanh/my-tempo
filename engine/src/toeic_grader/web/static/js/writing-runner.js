// TOEIC Writing test (docs/PLAN_WRITING.md §2, §3.3) with the screens, clocks and navigation
// rules of the real computer-based test. Questions 1-5 share 8 minutes and can be revisited with
// Back / Next; 6, 7 and 8 each have their own clock and never come back once left. The editor
// has only the test's Copy / Cut / Paste / Undo / Redo buttons: keyboard shortcuts are blocked,
// spell checking is off and each question keeps its own clipboard. Answers autosave.
import { api } from "./api.js";
import { endScreen, guardExit, isPractice, nextAfter, pickedQuestions, queueNote, showFatal, startGate } from "./exam-shell.js";
import { $, countdown, el, examGuard, icon } from "./ui.js";

const params = new URLSearchParams(location.search);
const examId = params.get("exam");
// End-to-end tests shorten every clock: ?speed=100 turns the 8 minutes into 4.8 seconds.
const speed = Math.max(1, Number(params.get("speed")) || 1);
const AUTOSAVE_MS = 5000;

// Same as SECTIONS in exams/writing.py: the questions sharing one clock, and its length.
const SECTIONS = [
  { qs: [1, 2, 3, 4, 5], seconds: 480, part: 1 },
  { qs: [6], seconds: 600, part: 2 },
  { qs: [7], seconds: 600, part: 2 },
  { qs: [8], seconds: 1800, part: 3 },
];

// Directions screens, in the app's own words.
const PARTS = {
  1: {
    title: "Questions 1-5: Write a Sentence Based on a Picture",
    paras: [
      "In this part of the test, you will write ONE sentence about each picture. Under each picture are TWO words or phrases that your sentence must include. You may change the forms of the words and use them in any order.",
      "Your sentences will be scored on grammar and on how well they match the picture.",
      "You have 8 minutes for Questions 1-5. You can move between these five questions with Back and Next.",
    ],
    example: ["man / table", "A man is cleaning the table after lunch."],
  },
  2: {
    title: "Questions 6-7: Respond to a Written Request",
    paras: [
      "In this part of the test, you will show how well you can write a reply to an e-mail.",
      "Your reply will be scored on the quality and variety of your sentences, your vocabulary, and your organization.",
      "You have 10 minutes to read and answer each e-mail.",
    ],
  },
  3: {
    title: "Question 8: Write an Opinion Essay",
    paras: [
      "In this part of the test, you will write an essay that states, explains, and supports your opinion on an issue. Typically, an effective essay will contain a minimum of 300 words.",
      "Your essay will be scored on how well you support your opinion with reasons and/or examples, and on your grammar, vocabulary, and organization.",
      "You have 30 minutes to plan, write, and revise your essay.",
    ],
  },
};

const content = $("#content");
const nav = $("#nav");
const qnum = $("#qnum");
const timer = $("#timer");
const timeBox = $("#time-box");
const timeToggle = $("#time-toggle");
const noteEl = $("#note");
let byQ = {};
let finalQ = 8; // the question that ends the test (the last one picked in a practice run)
let sessionId = null;
const state = {}; // q -> { editor, dirty, activeS, shownAt }
let current = null;
let closeConfirm = null;
window.__examState = "loading";

function setPhase(text, kind) {
  $("#phase").textContent = text;
  document.body.dataset.phase = kind;
}

function note(text) {
  noteEl.textContent = text;
  noteEl.classList.add("warn-note");
}

const navBtn = (label, onclick, disabled = false) =>
  el("button", { type: "button", class: "w-barbtn", onclick, disabled: disabled ? "" : null }, label);

timeToggle.addEventListener("click", () => {
  const hide = !timer.hidden;
  timer.hidden = hide;
  timeToggle.replaceChildren(...(hide ? [icon("clock", { size: 18 }), el("span", { class: "sr-only" }, "Show Time")] : ["Hide Time"]));
});

// ---- editor ----

export const countWords = (text) => (text.trim() ? text.trim().split(/\s+/).length : 0);

function makeEditor(q, onChange) {
  const area = el("textarea", {
    id: `answer-${q}`, lang: "en", spellcheck: "false", autocomplete: "off", autocorrect: "off",
    autocapitalize: "off", "aria-label": `Response to Question ${q}`,
  });
  const count = el("span", { class: "w-count" }, "Word Count: 0");
  let clip = ""; // per question, like the test: nothing moves between questions
  const undo = [];
  const redo = [];
  const snap = () => ({ v: area.value, s: area.selectionStart, e: area.selectionEnd });
  let last = snap();
  let lastTyped = 0;
  const changed = () => {
    count.textContent = `Word Count: ${countWords(area.value)}`;
    onChange();
  };
  const remember = () => {
    undo.push(last);
    if (undo.length > 500) undo.shift();
    redo.length = 0;
  };
  const restore = (to) => {
    area.value = to.v;
    area.setSelectionRange(to.s, to.e);
    last = to;
    changed();
  };
  const replaceSelection = (text) => {
    remember();
    area.setRangeText(text, area.selectionStart, area.selectionEnd, "end");
    last = snap();
    lastTyped = 0;
    changed();
  };
  area.addEventListener("input", (event) => {
    // Typing is one Undo step per word (or per pause); any other edit is its own step.
    const now = performance.now();
    const typing = event.inputType === "insertText";
    if (!typing || event.data === " " || now - lastTyped > 1000) remember();
    lastTyped = typing ? now : 0;
    last = snap();
    changed();
  });
  // Shortcuts are off as on the real test (decision D): Ctrl/Cmd + letter, Shift/Ctrl+Insert,
  // Shift+Delete, and pasting, dropping or the context menu. AltGr (Ctrl+Alt) still types.
  area.addEventListener("keydown", (event) => {
    const key = event.key.toLowerCase();
    const combo = (event.ctrlKey || event.metaKey) && !event.altKey && key.length === 1;
    const legacy = (key === "insert" && (event.ctrlKey || event.shiftKey)) || (key === "delete" && event.shiftKey);
    if (combo || legacy) event.preventDefault();
  });
  for (const type of ["copy", "cut", "paste", "drop", "dragstart", "contextmenu"]) {
    area.addEventListener(type, (event) => event.preventDefault());
  }
  area.addEventListener("beforeinput", (event) => {
    if (/^history|^insertFrom(Paste|Drop|Yank)|^deleteByCut/.test(event.inputType)) event.preventDefault();
  });

  const selected = () => area.value.slice(area.selectionStart, area.selectionEnd);
  const tool = (label, run) => {
    const button = el("button", { type: "button" }, label);
    button.addEventListener("mousedown", (event) => event.preventDefault()); // keep the selection
    button.addEventListener("click", () => {
      run();
      area.focus();
    });
    return button;
  };
  const box = el("div", { class: "w-editor" },
    el("div", { class: "w-tools", role: "toolbar", "aria-label": "Editing tools", "aria-controls": area.id },
      tool("Copy", () => { if (selected()) clip = selected(); }),
      tool("Cut", () => { if (selected()) { clip = selected(); replaceSelection(""); } }),
      tool("Paste", () => { if (clip) replaceSelection(clip); }),
      tool("Undo", () => { if (undo.length) { redo.push(snap()); restore(undo.pop()); } }),
      tool("Redo", () => { if (redo.length) { undo.push(snap()); restore(redo.pop()); } }),
      count),
    area);
  return { box, area };
}

// ---- saving ----

function activeSeconds(q) {
  const s = state[q];
  return s.activeS + (s.shownAt !== null ? (performance.now() - s.shownAt) / 1000 : 0);
}

async function saveOne(q, keepalive = false) {
  const s = state[q];
  if (!s.dirty) return;
  s.dirty = false;
  try {
    await api.saveWritingAnswer(sessionId, q, s.editor.area.value, activeSeconds(q), { keepalive });
    if (noteEl.dataset.q === String(q)) note("");
  } catch (err) {
    s.dirty = true;
    noteEl.dataset.q = String(q);
    note(`Chưa lưu được câu ${q}: ${err.message}`);
  }
}

// One save at a time, so an older text never lands after a newer one.
let saving = Promise.resolve();
function saveDirty() {
  saving = saving.then(() => Promise.all(Object.keys(state).map((q) => saveOne(Number(q)))));
  return saving;
}

function leave(q) {
  if (q === null) return;
  const s = state[q];
  s.activeS = activeSeconds(q);
  s.shownAt = null;
  s.dirty = true; // also records the time spent on the question
}

// ---- screens ----

const directionsLine = (...text) => el("p", { class: "w-dir" }, el("strong", {}, "Directions: "), ...text);

function questionScreen(q) {
  const item = byQ[q];
  const editor = state[q].editor.box;
  if (item.task === "write_sentence") {
    return el("div", { class: "w-q w-sentence" },
      directionsLine("Write ONE sentence based on the picture, using the TWO words or phrases under it. You may change the forms of the words and use them in any order."),
      el("img", { class: "w-picture", src: api.mediaUrl(examId, item.image), alt: `Picture for Question ${q}` }),
      el("p", { class: "w-words" }, item.words.join(" / ")),
      editor);
  }
  if (item.task === "respond_email") {
    const m = item.email;
    const head = [["Subject", m.subject], ["Sent", m.sent]].filter(([, v]) => v); // From/To left out
    return el("div", { class: "w-q w-mail" },
      directionsLine("Read the e-mail below."),
      el("article", { class: "w-email", "aria-label": "E-mail" },
        el("dl", {}, head.flatMap(([k, v]) => [el("dt", {}, `${k}:`), el("dd", {}, v)])),
        m.body.split(/\n+/).map((p) => el("p", {}, p))),
      directionsLine(item.directions),
      editor);
  }
  return el("div", { class: "w-q w-split" },
    el("div", { class: "w-prompt" },
      directionsLine("Read the question below. You have 30 minutes to plan, write, and revise your essay. Typically, an effective essay will contain a minimum of 300 words."),
      el("p", { class: "w-question" }, item.question)),
    editor);
}

function showDirections(part) {
  const d = PARTS[part];
  qnum.textContent = "TOEIC Writing";
  timeBox.hidden = true;
  setPhase("Hướng dẫn", "directions");
  content.replaceChildren(
    el("section", { class: "directions w-directions", lang: "en" },
      el("h2", {}, d.title),
      d.paras.map((p, i) => el("p", {}, i === 0 ? el("strong", {}, "Directions: ") : null, p)),
      d.example ? el("div", { class: "w-example" },
        el("p", {}, el("strong", {}, "Example. "), "Words: ", el("strong", {}, d.example[0])),
        el("p", {}, "Sample response: ", d.example[1])) : null,
      el("p", {}, "Click on Continue to go on.")),
  );
  return new Promise((resolve) => {
    const go = navBtn("Continue", resolve);
    nav.replaceChildren(go);
    go.focus();
  });
}

/** The sections to run: SECTIONS with only the picked questions. Questions 1-5 keep the real
 * pace when fewer are practised: 8 minutes for 5 pictures, so 96 seconds each (plan §5.2). */
function sectionsFor(qs) {
  return SECTIONS
    .map((sec) => {
      const picked = sec.qs.filter((q) => qs.includes(q));
      return { ...sec, qs: picked, seconds: sec.part === 1 ? (sec.seconds / sec.qs.length) * picked.length : sec.seconds };
    })
    .filter((sec) => sec.qs.length);
}

/** "Questions 1-5", "Questions 2, 4" or "Question 6", as on the test's own warnings. */
function questionsLabel(qs) {
  if (qs.length === 1) return `Question ${qs[0]}`;
  return qs.join(",") === "1,2,3,4,5" ? "Questions 1-5" : `Questions ${qs.join(", ")}`;
}

/** The warning before leaving for good (English, like the test). Resolves true on Continue. */
function confirmLeave(secQs) {
  const end = secQs.includes(finalQ);
  const text = end
    ? `Your Writing test will end and you will not be able to return to ${questionsLabel(secQs)}.`
    : `You will not be able to return to ${questionsLabel(secQs)}.`;
  return new Promise((resolve) => {
    const back = el("button", { type: "button" }, "Return");
    const go = el("button", { type: "button", class: "primary" }, "Continue");
    const dialog = el("dialog", { class: "ets-menu", lang: "en", "aria-labelledby": "w-confirm-title" },
      el("h2", { id: "w-confirm-title" }, "Leave this question?"),
      el("p", {}, `${text} Click Continue to go on, or Return to keep working.`),
      el("div", { class: "actions" }, back, go));
    closeConfirm = (answer = false) => {
      closeConfirm = null;
      dialog.close();
      dialog.remove();
      resolve(answer);
    };
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") event.stopPropagation(); // not the pause menu as well
    });
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeConfirm(false);
    });
    back.addEventListener("click", () => closeConfirm(false));
    go.addEventListener("click", () => closeConfirm(true));
    document.body.append(dialog);
    dialog.showModal();
    back.focus();
  });
}

/** One timed section; resolves when its time runs out or the learner completes it. */
async function runSection(sec) {
  let complete;
  const completed = new Promise((resolve) => { complete = resolve; });
  const many = sec.qs.length > 1;
  const show = (i) => {
    leave(current);
    saveDirty();
    const q = sec.qs[i];
    current = q;
    state[q].shownAt = performance.now();
    qnum.textContent = `Question ${q} of 8`;
    setPhase(`Câu ${q}`, "writing");
    content.replaceChildren(questionScreen(q));
    const lastQ = i === sec.qs.length - 1;
    nav.replaceChildren(...[
      many ? navBtn("Back", () => show(i - 1), i === 0) : null,
      lastQ
        ? navBtn(q === finalQ ? "Complete and End Writing Test" : "Complete and Go to Next", async () => {
          if (await confirmLeave(sec.qs)) complete("complete");
        })
        : navBtn("Next", () => show(i + 1)),
    ].filter(Boolean));
    state[q].editor.area.focus();
  };
  show(0);
  timeBox.hidden = false;
  const stop = new AbortController();
  const timeUp = countdown(sec.seconds / speed, timer, stop.signal).then(() => "time", () => "stopped");
  const how = await Promise.race([completed, timeUp]);
  stop.abort();
  if (closeConfirm) closeConfirm(false); // the time ran out with the warning open
  leave(current);
  current = null;
  await saveDirty();
  return how;
}

function retryPrompt() {
  return new Promise((resolve) => {
    const again = el("button", { type: "button", class: "primary" }, "Lưu lại");
    again.addEventListener("click", resolve, { once: true });
    content.replaceChildren(el("section", { class: "ets-fatal", role: "alert" },
      el("p", { class: "error" }, "Có câu chưa lưu được. Kiểm tra app còn đang chạy rồi bấm Lưu lại."),
      again));
    again.focus();
  });
}

async function main() {
  if (!examId) throw new Error("Thiếu mã đề trong địa chỉ trang.");
  guardExit(() => window.__examState === "running", {
    message: "Đồng hồ vẫn chạy. Bài viết đã tự lưu nhưng chưa nộp; thoát rồi thì không làm tiếp được.",
  });
  const exam = await api.exam(examId);
  byQ = Object.fromEntries(exam.data.items.map((i) => [i.q, i]));
  const allQs = exam.data.items.map((i) => i.q);
  const qs = pickedQuestions(allQs);
  const practice = isPractice(qs, allQs);
  const sections = sectionsFor(qs);
  finalQ = qs[qs.length - 1];
  document.title = `${exam.title} · Làm bài Writing`;

  setPhase("Sẵn sàng", "idle");
  const gate = startGate(content, {
    title: exam.title,
    bullets: [
      queueNote(),
      practice
        ? `Luyện ${qs.length} câu (câu ${qs.join(", ")}) theo thời gian của đề thật: mỗi câu tả tranh 1 phút 36 giây (8 phút cho 5 câu), câu 6 và câu 7 mỗi câu 10 phút, câu 8 30 phút.`
        : "Bài thi gồm 8 câu trong 58 phút, đúng thứ tự và thời gian của đề thật: câu 1–5 chung 8 phút, câu 6 và câu 7 mỗi câu 10 phút, câu 8 30 phút. Hết giờ app tự chuyển phần.",
      "Câu 1–5 đi qua lại được bằng Back và Next. Từ câu 6, đã chuyển câu thì không quay lại được.",
      "Như thi thật, phím tắt (Ctrl+C, Ctrl+V, Ctrl+Z…) bị tắt và không có kiểm tra chính tả. Dùng các nút Copy, Cut, Paste, Undo, Redo trên ô soạn.",
      "Đồng hồ ở góc trên bên phải; bấm Hide Time để ẩn.",
    ].filter(Boolean),
    note: "Bài viết tự lưu vài giây một lần.",
  });
  window.__examState = "ready";
  await gate;

  sessionId = (await api.createWritingSession(examId, practice ? qs : null)).session_id;
  window.__sessionId = sessionId;
  for (const item of exam.data.items.filter((i) => qs.includes(i.q))) {
    const q = item.q;
    state[q] = { editor: makeEditor(q, () => { state[q].dirty = true; }), dirty: false, activeS: 0, shownAt: null };
  }
  const release = examGuard({ warn: note }, null);
  window.__examState = "running";
  const autosave = setInterval(saveDirty, AUTOSAVE_MS);
  addEventListener("pagehide", () => {
    if (window.__examState !== "running") return;
    leave(current);
    for (const q of Object.keys(state)) saveOne(Number(q), true);
  });

  let lastPart = 0;
  for (const sec of sections) {
    if (sec.part !== lastPart && params.get("directions") !== "0") await showDirections(sec.part);
    lastPart = sec.part;
    await runSection(sec);
  }
  clearInterval(autosave);

  qnum.textContent = "TOEIC Writing";
  timeBox.hidden = true;
  nav.replaceChildren();
  setPhase("Đang lưu", "idle");
  endScreen(content, "End of the Writing Test");
  await saveDirty();
  while (Object.values(state).some((s) => s.dirty)) {
    await retryPrompt();
    endScreen(content, "End of the Writing Test");
    await saveDirty();
  }
  await api.finishWriting(sessionId);
  release();
  window.__examState = "done";
  if (params.get("noredirect") !== "1") {
    location.href = nextAfter(sessionId, "writing", `/writing-review.html?session=${encodeURIComponent(sessionId)}`);
  }
}

main().catch((err) => {
  window.__examState = "error";
  window.__examError = String(err);
  showFatal(content, err);
});
