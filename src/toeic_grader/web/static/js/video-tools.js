// Helpers shared by the marker screen and the video exam (PLAN_PHASE_2 §12).

/**
 * How a countdown that starts inside the video at `mark` is completed to `targetS` seconds.
 * Same rule as `countdown_plan` in exams/timing.py. Returns null when `mark` lies in no
 * prompt segment.
 *   shownS: countdown seconds the video itself shows (mark -> end of its segment)
 *   topupS: seconds the app adds with the video frozen
 *   cutAt:  when the video shows more than the standard, stop the segment here
 */
export function countdownPlan(play, mark, targetS) {
  for (let i = 0; i < play.length; i++) {
    const [start, end] = play[i];
    if (mark >= start - 1e-6 && mark < end) {
      const shown = end - mark;
      if (shown > targetS) return { segment: i, shownS: targetS, topupS: 0, cutAt: mark + targetS };
      return { segment: i, shownS: shown, topupS: targetS - shown, cutAt: null };
    }
  }
  return null;
}

/** Displayed picture rectangle of a <video> with object-fit: contain (letterboxing aware). */
export function contentRect(video) {
  const box = video.getBoundingClientRect();
  const vw = video.videoWidth || 16;
  const vh = video.videoHeight || 9;
  const scale = Math.min(box.width / vw, box.height / vh);
  const w = vw * scale;
  const h = vh * scale;
  return { left: (box.width - w) / 2, top: (box.height - h) / 2, width: w, height: h };
}

/** Position `el` (absolute, inside the video's positioned parent) over `mask` (0-1 units). */
export function placeOverVideo(el, video, mask) {
  const r = contentRect(video);
  const offsetLeft = video.offsetLeft;
  const offsetTop = video.offsetTop;
  el.style.left = `${offsetLeft + r.left + mask.x * r.width}px`;
  el.style.top = `${offsetTop + r.top + mask.y * r.height}px`;
  el.style.width = `${mask.w * r.width}px`;
  el.style.height = `${mask.h * r.height}px`;
}
