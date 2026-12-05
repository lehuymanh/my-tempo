// The "11 cells" status board of a video exam (PLAN_UI_REDESIGN §4.3): one cell per question,
// green = ready, amber = worth a look (with a short reason), red = no marks yet. A cell opens the
// marker on that question. Status is always text + icon, never colour alone.
import { el, icon } from "./ui.js";

export const LEVELS = {
  ok: { icon: "circle-check", label: "Ổn" },
  review: { icon: "triangle-alert", label: "Nên xem" },
  pending: { icon: "loader-circle", label: "Đang tách" },
  missing: { icon: "circle-x", label: "Thiếu mốc" },
};

export function renderBoard(board, examId) {
  const id = encodeURIComponent(examId);
  const cells = board.cells.map((c) => {
    const lv = LEVELS[c.level] || LEVELS.review;
    const why = [...c.reasons, ...c.notes].join("; ");
    return el("a", {
      class: `cell ${c.level}`,
      href: `/marker.html?exam=${id}&q=${c.q}`,
      title: why || lv.label,
      "aria-label": `Câu ${c.q}: ${lv.label}${why ? `, ${why}` : ""}`,
    },
    el("span", { class: "cell-q num" }, String(c.q)),
    icon(lv.icon, { size: 16 }),
    el("span", { class: "cell-label" }, lv.label));
  });
  const explain = board.cells
    .filter((c) => c.reasons.length || c.notes.length)
    .map((c) => el("li", { class: c.level },
      el("strong", {}, `Câu ${c.q}: `),
      [...c.reasons, ...c.notes.map((n) => n.replace(/^Câu \d+: /, ""))].join("; ")));
  return el("div", { class: "board" },
    el("div", { class: "board-cells", role: "list" }, cells.map((c) => {
      c.setAttribute("role", "listitem");
      return c;
    })),
    explain.length ? el("ul", { class: "board-notes small" }, explain) : null);
}

/** One-line summary of a board, e.g. "Sẵn sàng", "Cần xem 2 câu", "Đang tách đề 3/12". */
export function boardChip(counts, split, ready) {
  if (!ready) return el("span", { class: "chip warn" }, icon("circle-x", { size: 14 }), "Chưa có đủ mốc");
  if (split && split.state === "running") {
    return el("span", { class: "chip accent" }, icon("loader-circle", { size: 14, className: "spin" }),
      `Đang tách đề ${split.done}/${split.total}`);
  }
  const review = (counts && counts.review) || 0;
  if (review) return el("span", { class: "chip warn" }, icon("triangle-alert", { size: 14 }), `Cần xem ${review} câu`);
  return el("span", { class: "chip ok" }, icon("circle-check", { size: 14 }), "Sẵn sàng");
}
