// Test-pack exam: follows the official sequence of SPEC §3.
import { api } from "./api.js";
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
  requireMicCheck,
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

async function playQuestion(item, signal) {
  if (item.question_audio) return playAudio(api.mediaUrl(examId, item.question_audio), signal);
  if (item.question_text) {
    // If the voice fails, show the question so the learner can still read it.
    return speak(item.question_text, signal, (text) => {
      if (!content.querySelector(".question")) content.append(el("p", { class: "question" }, text));
      view.note("Không phát được giọng đọc câu hỏi; hãy đọc câu hỏi trên màn hình.");
    });
  }
  return undefined;
}

async function main() {
  if (!examId || !requireMicCheck()) return;
  const [exam, cfg] = await Promise.all([api.exam(examId), api.config()]);
  const items = exam.data.items;
  const byQ = Object.fromEntries(items.map((i) => [i.q, i]));
  const graceS = cfg.recording.grace_s;
  const readingS = exam.data.custom_timing && exam.data.info_reading_s !== undefined
    ? exam.data.info_reading_s
    : cfg.structure.info_reading_s;
  $("#title").textContent = exam.title;

  const recorder = new Recorder();
  await recorder.init();
  bindMicIndicator(recorder, $("#mic"));
  window.__recorder = recorder;

  view.setPhase("Sẵn sàng", "idle");
  content.replaceChildren(
    el("div", { class: "intro" },
      el("h2", {}, "Trước khi bắt đầu"),
      el("ul", {},
        el("li", {}, "Bài thi gồm 11 câu, chạy liên tục như thi thật; giữa các câu không cần bấm gì."),
        el("li", {}, "Nghe tiếng bíp thì bắt đầu nói. Mic chỉ bật trong lúc trả lời."),
        el("li", {}, "Như thi thật, những gì nói sau khi hết giờ không được tính."),
        el("li", {}, "Đừng đóng hay tải lại trang khi đang thi.")),
      el("button", { id: "start", class: "primary" }, "Bắt đầu")),
  );
  window.__examState = "ready";
  await new Promise((resolve) => $("#start").addEventListener("click", resolve, { once: true }));
  await recorder.resume();
  await waitForVoices();
  const releaseGuard = examGuard(view, recorder);
  window.__examState = "running";

  const { session_id: sessionId } = await api.createSession(examId);
  window.__sessionId = sessionId;
  const uploads = [];

  const runQuestion = async (q, { skipReading = false } = {}) => {
    const item = byQ[q];
    view.setQuestion(q, TASK_LABELS[item.task]);
    content.replaceChildren();

    if (item.task === "read_aloud") {
      content.append(el("div", { class: "passage" }, item.reference_text));
    } else if (item.task === "describe_picture") {
      content.append(el("img", { class: "picture", src: api.mediaUrl(examId, item.image), alt: "Tranh" }));
    } else if (item.task === "respond_questions") {
      const context = item.context || (byQ[5] && byQ[5].context) || "";
      content.append(el("p", { class: "context" }, context), el("p", { class: "question" }, item.question_text));
    } else if (item.task === "respond_info") {
      content.append(renderDocument([byQ[8], byQ[9], byQ[10]]));
      if (q === 8 && !skipReading) {
        view.setPhase("Đọc tài liệu", "prep");
        logPhase("reading", q, recorder);
        await countdown(readingS, view.timer, null, recorder);
      }
    } else if (item.task === "express_opinion") {
      content.append(el("p", { class: "question" }, item.question_text));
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

  for (let q = 1; q <= 11; q++) {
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

  view.setPhase("Đang lưu", "idle");
  view.timer.textContent = "";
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
    location.href = `/review.html?session=${encodeURIComponent(sessionId)}`;
  }
}

main().catch((err) => {
  window.__examState = "error";
  window.__examError = String(err);
  content.replaceChildren(el("p", { class: "error" }, `Lỗi: ${err.message}`));
});
