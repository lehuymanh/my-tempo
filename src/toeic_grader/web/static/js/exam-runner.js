// Test-pack exam: follows the official sequence of SPEC §3 on a screen laid out like the real
// computer-based test (PLAN_UI_REDESIGN §4.5): a Directions screen before each part, read aloud,
// then each question with its PREPARATION / RESPONSE TIME clock. Nothing to click once started.
import { api } from "./api.js";
import { endScreen, guardExit, isPractice, nextAfter, pickedQuestions, queueNote, showFatal, startGate } from "./exam-shell.js";
import { Recorder } from "./recorder.js";
import { askRedo, examView, runResponse } from "./response.js";
import {
  $,
  bindMicIndicator,
  countdown,
  el,
  examGuard,
  logPhase,
  playAudio,
  speak,
  TASK_LABELS,
  waitForVoices,
} from "./ui.js";

const params = new URLSearchParams(location.search);
const examId = params.get("exam");
const content = $("#content");
const view = examView();
window.__examState = "loading";

function renderDocument(items) {
  const withDoc = items.find((i) => i.document_image || i.document_data);
  if (!withDoc) return el("p", {}, "(Đề không có tài liệu)");
  if (withDoc.document_image) {
    return el("img", { class: "doc", src: api.mediaUrl(examId, withDoc.document_image), alt: "Tài liệu" });
  }
  const rows = Object.entries(withDoc.document_data).map(([k, v]) =>
    el("tr", {}, el("th", {}, k), el("td", {}, typeof v === "string" ? v : JSON.stringify(v))),
  );
  return el("table", { class: "doc-table" }, rows);
}

const PART_TITLES = {
  read_aloud: "Read a Text Aloud",
  describe_picture: "Describe a Picture",
  respond_questions: "Respond to Questions",
  respond_info: "Respond to Questions Using Information Provided",
  express_opinion: "Express an Opinion",
};

const secs = (n) => String(Number(n));

/** Directions of one part, with the times this exam really uses (custom timing included). */
export function directionsFor(task, items, readingS) {
  const qs = items.map((i) => i.q);
  const range = qs.length > 1 ? `Questions ${qs[0]}-${qs[qs.length - 1]}` : `Question ${qs[0]}`;
  const [a, , c] = items;
  let text;
  if (task === "read_aloud") {
    text = `In this part of the test, you will read aloud the text on the screen. You will have ${secs(a.prep_s)} seconds to prepare. Then you will have ${secs(a.resp_s)} seconds to read the text aloud.`;
  } else if (task === "describe_picture") {
    text = `In this part of the test, you will describe the picture on your screen in as much detail as you can. You will have ${secs(a.prep_s)} seconds to prepare your response. Then you will have ${secs(a.resp_s)} seconds to speak about the picture.`;
  } else if (task === "respond_questions") {
    text = `In this part of the test, you will answer three questions. You will have ${secs(a.prep_s)} seconds to prepare after you hear each question. You will have ${secs(a.resp_s)} seconds to respond to Questions ${qs[0]} and ${qs[1]}, and ${secs(c.resp_s)} seconds to respond to Question ${qs[2]}.`;
  } else if (task === "respond_info") {
    text = `In this part of the test, you will answer three questions based on the information provided. You will have ${secs(readingS)} seconds to read the information before the questions begin. You will have ${secs(a.prep_s)} seconds to prepare and ${secs(a.resp_s)} seconds to respond to Questions ${qs[0]} and ${qs[1]}. You will hear Question ${qs[2]} two times. You will have ${secs(c.prep_s)} seconds to prepare and ${secs(c.resp_s)} seconds to respond to Question ${qs[2]}.`;
  } else {
    text = `In this part of the test, you will give your opinion about a specific topic. Be sure to say as much as you can in the time allowed. You will have ${secs(a.prep_s)} seconds to prepare. Then you will have ${secs(a.resp_s)} seconds to speak.`;
  }
  return { title: `${range}: ${PART_TITLES[task]}`, text };
}

async function showDirections(task, items, readingS, recorder) {
  const { title, text } = directionsFor(task, items, readingS);
  view.setHeading("TOEIC Speaking");
  view.setPhase("Hướng dẫn", "directions");
  logPhase("directions", items[0].q, recorder, { task });
  content.replaceChildren(
    el("section", { class: "directions", lang: "en" },
      el("h2", {}, title),
      el("p", {}, el("strong", {}, "Directions: "), text)),
  );
  // Read aloud like the narrator of the real test; without an English voice the text stays on
  // screen for about the time it takes to read it.
  await speak(`${title}. Directions: ${text}`);
}

async function playQuestion(item, signal) {
  if (item.question_audio) return playAudio(api.mediaUrl(examId, item.question_audio), signal);
  if (item.question_text) {
    // If the voice fails, show the question so the learner can still read it.
    return speak(item.question_text, signal, (text) => {
      if (!content.querySelector(".question")) content.append(el("p", { class: "question", lang: "en" }, text));
      view.note("Không phát được giọng đọc câu hỏi; hãy đọc câu hỏi trên màn hình.");
    });
  }
  return undefined;
}

async function main() {
  if (!examId) return;
  guardExit(() => window.__examState === "running");
  const [exam, cfg] = await Promise.all([api.exam(examId), api.config()]);
  const items = exam.data.items;
  const byQ = Object.fromEntries(items.map((i) => [i.q, i]));
  const allQs = items.map((i) => i.q);
  const qs = pickedQuestions(allQs);
  const practice = isPractice(qs, allQs);
  // Context and reading time belong to the first question of a part that is run (Q5 / Q8 in a
  // whole test), so a practice run of Q6 or Q9 alone still hears the situation / reads the document.
  const firstOfTask = {};
  for (const q of qs) firstOfTask[byQ[q].task] ??= q;
  const graceS = cfg.recording.grace_s;
  const readingS = exam.data.custom_timing && exam.data.info_reading_s !== undefined
    ? exam.data.info_reading_s
    : cfg.structure.info_reading_s;
  document.title = `${exam.title} · Làm bài`;

  const recorder = new Recorder();
  await recorder.init();
  bindMicIndicator(recorder, $("#mic"));
  window.__recorder = recorder;

  view.setPhase("Sẵn sàng", "idle");
  const gate = startGate(content, {
    title: exam.title,
    bullets: [
      queueNote(),
      practice
        ? `Luyện ${qs.length} câu (câu ${qs.join(", ")}), chạy liên tục với thời gian như thi thật; trước mỗi phần có màn hướng dẫn đọc to.`
        : "Bài thi gồm 11 câu, chạy liên tục như thi thật; trước mỗi phần có màn hướng dẫn đọc to, giữa các câu không cần bấm gì.",
      "Nghe tiếng bíp thì bắt đầu nói; đồng hồ chuyển sang RESPONSE TIME. Mic chỉ bật trong lúc trả lời.",
      "Như thi thật, những gì nói sau khi hết giờ không được tính.",
      "Đừng đóng hay tải lại trang khi đang thi.",
    ].filter(Boolean),
    recorder,
  });
  window.__examState = "ready";
  await gate;
  await recorder.resume();
  await waitForVoices();
  const releaseGuard = examGuard(view, recorder);
  window.__examState = "running";

  const { session_id: sessionId } = await api.createSession(examId, practice ? qs : null);
  window.__sessionId = sessionId;
  const uploads = [];

  const withDirections = params.get("directions") !== "0"; // tests turn the narration off
  const runQuestion = async (q, { skipReading = false } = {}) => {
    const item = byQ[q];
    view.setQuestion(q, TASK_LABELS[item.task]);
    content.replaceChildren();

    if (item.task === "read_aloud") {
      content.append(el("div", { class: "passage", lang: "en" }, item.reference_text));
    } else if (item.task === "describe_picture") {
      content.append(el("img", { class: "picture", src: api.mediaUrl(examId, item.image), alt: "Tranh" }));
    } else if (item.task === "respond_questions") {
      const context = item.context || (byQ[5] && byQ[5].context) || "";
      content.append(el("p", { class: "context", lang: "en" }, context));
      // The narrator reads the situation once, before the first of the three questions.
      if (q === firstOfTask.respond_questions && context && !item.intro_media && !skipReading) {
        view.setPhase("Nghe tình huống", "prompt");
        logPhase("context", q, recorder);
        await speak(context);
      }
      content.append(el("p", { class: "question", lang: "en" }, item.question_text));
    } else if (item.task === "respond_info") {
      content.append(renderDocument([byQ[8], byQ[9], byQ[10]]));
      if (q === firstOfTask.respond_info && !skipReading) {
        view.setPhase("Đọc tài liệu", "prep");
        logPhase("reading", q, recorder);
        await countdown(readingS, view.timer, null, recorder);
      }
    } else if (item.task === "express_opinion") {
      content.append(el("p", { class: "question", lang: "en" }, item.question_text));
    }

    view.setPhase("Nghe đề", "prompt");
    view.timer.textContent = "";
    logPhase("prompt", q, recorder);
    if (item.intro_media) await playAudio(api.mediaUrl(examId, item.intro_media));
    if (["respond_questions", "respond_info", "express_opinion"].includes(item.task)) {
      await playQuestion(item);
      if (q === cfg.structure.repeated_question) await playQuestion(item);
    }

    if (item.prep_s > 0) {
      view.setPhase("Chuẩn bị", "prep");
      logPhase("prep", q, recorder);
      await countdown(item.prep_s, view.timer, null, recorder);
    }
    return runResponse({ recorder, q, respS: item.resp_s, graceS, sessionId, view });
  };

  let lastTask = null;
  for (const q of qs) {
    const task = byQ[q].task;
    if (withDirections && task !== lastTask) {
      await showDirections(task, items.filter((i) => i.task === task), readingS, recorder);
    }
    lastTask = task;
    let result = await runQuestion(q);
    // A damaged recording (audio stall, dropped frames) can be redone once or more.
    while (result.problem && params.get("noredo") !== "1") {
      const pending = result.upload;
      pending.catch(() => {});
      logPhase("redo_offer", q, recorder, { problem: result.problem });
      if (!(await askRedo(content, q, result.problem))) break;
      await pending.catch(() => {}); // the redo must overwrite, not race, the first upload
      logPhase("redo", q, recorder);
      result = await runQuestion(q, { skipReading: true });
    }
    uploads.push(
      result.upload.catch((err) => {
        view.note(`Lỗi lưu câu ${q}: ${err.message}`);
        throw err;
      }),
    );
  }

  view.setHeading("TOEIC Speaking");
  view.setPhase("Đang lưu", "idle");
  endScreen(content);
  const results = await Promise.allSettled(uploads);
  const failed = results.filter((r) => r.status === "rejected");
  if (failed.length) {
    content.replaceChildren(el("p", { class: "error" }, `Có ${failed.length} câu chưa lưu được. Kiểm tra server rồi tải lại trang.`));
    window.__examState = "error";
    return;
  }
  await api.finish(sessionId);
  releaseGuard();
  recorder.close();
  window.__examState = "done";
  // noredirect=1 keeps the page (and its phase log) open; used by end-to-end tests.
  if (params.get("noredirect") !== "1") {
    location.href = nextAfter(sessionId, "pack", `/review.html?session=${encodeURIComponent(sessionId)}`);
  }
}

main().catch((err) => {
  window.__examState = "error";
  window.__examError = String(err);
  showFatal(content, err);
});
