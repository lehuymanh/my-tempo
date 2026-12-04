// Practice runs (docs/PLAN_0_7_PRACTICE.md): picked questions and runs over several tests.
// "?q=3,11" runs only those questions. A practice run over several tests keeps its steps in
// sessionStorage and adds "?queue=1" to each runner, so a stale run never hijacks a normal test.
const QUEUE_KEY = "toeic-practice-queue";
const RUNNERS = { pack: "/exam.html", video: "/video-exam.html", writing: "/writing-exam.html" };

/** The questions to run: those in "?q=" that the test has, in test order; all when absent. */
export function pickedQuestions(all) {
  const raw = new URLSearchParams(location.search).get("q");
  if (!raw) return all;
  const want = new Set(raw.split(",").map(Number));
  const picked = all.filter((q) => want.has(q));
  if (!picked.length) throw new Error("Đề này không có câu đã chọn.");
  return picked;
}

/** True when only some questions run (the session gets no 0-200 range). */
export function isPractice(picked, all) {
  return picked.length < all.length;
}

// Test knobs (shorter clocks, no narration) follow a run from page to page.
const KEEP = ["speed", "directions", "noredo"];

/** Runner address for one step {exam, kind, qs}. */
export function stepUrl(step, inQueue = false) {
  const q = new URLSearchParams({ exam: step.exam, q: step.qs.join(",") });
  if (inQueue) q.set("queue", "1");
  const here = new URLSearchParams(location.search);
  for (const key of KEEP) if (here.has(key)) q.set(key, here.get(key));
  return `${RUNNERS[step.kind]}?${q}`;
}

/** Start a practice run over several tests: [{exam, kind, title, qs}]. */
export function startQueue(steps) {
  sessionStorage.setItem(QUEUE_KEY, JSON.stringify({ steps, i: 0, done: [] }));
  location.href = stepUrl(steps[0], true);
}

export function readQueue() {
  try {
    return JSON.parse(sessionStorage.getItem(QUEUE_KEY) || "null");
  } catch {
    return null;
  }
}

/** Where to go once this test is saved: the next step of a practice run, or the review page. */
export function nextAfter(sessionId, kind, reviewUrl) {
  const queue = new URLSearchParams(location.search).get("queue") === "1" ? readQueue() : null;
  if (!queue) return reviewUrl;
  queue.done.push({ session: sessionId, kind, title: queue.steps[queue.i].title });
  queue.i += 1;
  sessionStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  return queue.i < queue.steps.length ? stepUrl(queue.steps[queue.i], true) : "/practice.html?done=1";
}

/** "Phần luyện 2/3" for the start screen of a step in a practice run, else null. */
export function queueNote() {
  const queue = new URLSearchParams(location.search).get("queue") === "1" ? readQueue() : null;
  return queue ? `Phần luyện ${queue.i + 1}/${queue.steps.length}.` : null;
}
