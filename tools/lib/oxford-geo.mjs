/**
 * Toạ độ "trỏ ảnh" của sách Oxford (v8-3): số in cạnh hình trên tranh (`marks`) và vùng tranh của từ (`focus`).
 *
 * Khuôn trong data/stage-NN.json và catalog.js (mỗi mục từ, đều tuỳ chọn):
 *   marks: [{ x, y, page? }]           chấm tâm con số trên tranh; x, y chuẩn hoá 0–1 theo ảnh trang (gốc trên trái)
 *   focus: { x, y, w, h, page? }       khung chữ nhật của hình liên quan, chuẩn hoá 0–1; ứng dụng cắt bằng CSS lúc hiển thị,
 *                                      không bao giờ ghi thành tệp ảnh
 *   page = số trang catalog (1000 + trang in) khi số/hình nằm ở trang đối diện; bỏ trống = trang của chính từ đó.
 * Bản chép từng trang (work/oxford/trang/bNNN.json) dùng cùng khuôn nhưng ghi `bookPage` (trang in) thay cho `page`;
 * oxford-merge đổi sang `page`. Chỉ nhận trang của từ hoặc trang liền kề (±1).
 *
 * Cùng luật với cleanMarks/cleanFocus trong js/domain/visual-dict.js (test tools/tests/oxford-v8-3.test.mjs so hai bên).
 * Không đọc ảnh, không gọi mạng.
 */

const EPS = 1e-6;
const round = (n) => Math.round(n * 10000) / 10000;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
const in01 = (v) => v >= -EPS && v <= 1 + EPS;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Trang tham chiếu của chấm/khung: page có thì phải là số nguyên bằng trang của từ hoặc liền kề. */
function refPage(o, wordPage) {
  if (o.page == null || o.page === '') return { page: wordPage };
  const p = Number(o.page);
  if (!Number.isInteger(p)) return { error: `trang "${o.page}" không phải số nguyên` };
  if (Math.abs(p - wordPage) > 1) return { error: `trang ${p} không phải trang của từ (${wordPage}) hay trang đối diện` };
  return { page: p };
}

/** Một chấm số → { value: { x, y, page? } } hoặc { error }. */
export function cleanMark(m, wordPage) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return { error: 'chấm số phải là { x, y }' };
  const x = num(m.x);
  const y = num(m.y);
  if (!in01(x) || !in01(y)) return { error: `chấm (${m.x}, ${m.y}) phải có x, y trong 0–1` };
  const r = refPage(m, wordPage);
  if (r.error) return { error: r.error };
  const value = { x: round(clamp01(x)), y: round(clamp01(y)) };
  if (r.page !== wordPage) value.page = r.page;
  return { value };
}

/** Khung vùng tranh → { value: { x, y, w, h, page? } } hoặc { error }. */
export function cleanFocus(f, wordPage) {
  if (!f || typeof f !== 'object' || Array.isArray(f)) return { error: 'vùng tranh phải là { x, y, w, h }' };
  const [x, y, w, h] = [num(f.x), num(f.y), num(f.w), num(f.h)];
  if (![x, y, w, h].every(Number.isFinite)) return { error: 'vùng tranh thiếu x, y, w hoặc h' };
  if (!(w > EPS) || !(h > EPS)) return { error: 'vùng tranh phải có w, h lớn hơn 0' };
  if (!in01(x) || !in01(y) || x + w > 1 + EPS || y + h > 1 + EPS) return { error: 'vùng tranh phải nằm trọn trong trang (0–1)' };
  const r = refPage(f, wordPage);
  if (r.error) return { error: r.error };
  const value = { x: round(clamp01(x)), y: round(clamp01(y)), w: round(w), h: round(h) };
  if (r.page !== wordPage) value.page = r.page;
  return { value };
}

/** Chấm có nằm trong khung không (cùng trang). */
export function focusContains(focus, mark, wordPage) {
  const fp = focus.page ?? wordPage;
  const mp = mark.page ?? wordPage;
  if (fp !== mp) return false;
  return mark.x >= focus.x - EPS && mark.x <= focus.x + focus.w + EPS && mark.y >= focus.y - EPS && mark.y <= focus.y + focus.h + EPS;
}

/** Đổi chấm/khung của bản chép trang (bookPage = trang in) sang khuôn Stage (page = trang catalog). */
export function fromBookRefs(o, pageBase = 1000) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return o;
  const { bookPage, ...rest } = o;
  if (bookPage == null || bookPage === '') return rest;
  const b = Number(bookPage);
  return { ...rest, page: Number.isInteger(b) ? pageBase + b : bookPage };
}

/** marks + focus của một mục từ đã làm sạch → { marks, focus, errors }. Thiếu cả hai thì marks [] và focus null. */
export function wordGeo(w, wordPage) {
  const errors = [];
  const marks = [];
  if (w.marks != null) {
    if (!Array.isArray(w.marks)) errors.push('marks phải là mảng');
    else for (const m of w.marks) { const r = cleanMark(m, wordPage); if (r.error) errors.push(r.error); else marks.push(r.value); }
  }
  let focus = null;
  if (w.focus != null) {
    const r = cleanFocus(w.focus, wordPage);
    if (r.error) errors.push(r.error); else focus = r.value;
  }
  return { marks, focus, errors };
}

/**
 * Kiểm toạ độ các trang Oxford. pages: [{ page, bookPage?, words: [{ id?, no?, word, marks?, focus? }] }] (khuôn Stage).
 * Luật: chấm và vùng hợp lệ; chấm phải thuộc một từ có số (không có chấm mồ côi); vùng phải chứa ít nhất một chấm của
 * chính từ đó; trang đã bắt đầu trỏ (có ≥ 1 chấm) thì mọi số phải có chấm (partial 'warn': chỉ cảnh báo; strict: cả trang
 * chưa bắt đầu cũng báo lỗi);
 * hai số khác nhau chấm trùng chỗ thì cảnh báo; chấm sang trang không có trong danh sách thì lỗi.
 * Trả { errors, warnings, pages: [{ page, bookPage, nos, marked, focus, ratio, status, missing }], totals }.
 */
export function checkGeo(pages, { strict = false, partial = 'error' } = {}) {
  const errors = [];
  const warnings = [];
  const known = new Set(pages.map((p) => Number(p.page)));
  const report = [];
  const spots = new Map(); // trang → [{ x, y, who }]
  for (const p of pages) {
    const pno = Number(p.page);
    const at = `Tr.${p.bookPage ?? pno}`;
    let nos = 0;
    let marked = 0;
    let focusN = 0;
    const missing = [];
    for (const w of p.words || []) {
      const who = `${at} số ${w.no || '?'} "${w.word || '?'}"`;
      const g = wordGeo(w, pno);
      for (const e of g.errors) errors.push(`${who}: ${e}.`);
      const hasNo = w.no != null && String(w.no).trim() !== '';
      if (!hasNo && (g.marks.length || g.focus)) errors.push(`${who}: có chấm hoặc vùng nhưng từ không có số trên tranh (chấm mồ côi).`);
      for (const m of g.marks) {
        const mp = m.page ?? pno;
        if (!known.has(mp)) errors.push(`${who}: chấm ở trang ${mp} nhưng trang đó không có trong dữ liệu.`);
        const list = spots.get(mp) || [];
        const near = list.find((s) => s.no !== String(w.no) && Math.hypot(s.x - m.x, s.y - m.y) < 0.004);
        if (near) warnings.push(`${who}: chấm trùng chỗ với ${near.who}.`);
        list.push({ x: m.x, y: m.y, no: String(w.no), who });
        spots.set(mp, list);
      }
      if (g.focus) {
        focusN += 1;
        if (!g.marks.length) errors.push(`${who}: có vùng tranh nhưng chưa có chấm số.`);
        else if (!g.marks.some((m) => focusContains(g.focus, m, pno))) errors.push(`${who}: vùng tranh không chứa chấm số của chính từ này.`);
      }
      if (hasNo) {
        nos += 1;
        if (g.marks.length) marked += 1; else missing.push(String(w.no));
      }
    }
    const status = !nos ? 'khong-so' : marked === 0 ? 'chua' : marked === nos ? 'du' : 'do';
    const gap = `${at}: ${missing.length} số chưa có chấm (${missing.join(', ')}).`;
    if (strict && status === 'chua') errors.push(gap);
    else if (status === 'do') (partial === 'warn' ? warnings : errors).push(gap);
    report.push({ page: pno, bookPage: p.bookPage ?? null, nos, marked, focus: focusN, ratio: nos ? marked / nos : 1, status, missing });
  }
  const totals = report.reduce((t, r) => ({ nos: t.nos + r.nos, marked: t.marked + r.marked, focus: t.focus + r.focus,
    pagesDone: t.pagesDone + (r.status === 'du' ? 1 : 0), pagesStarted: t.pagesStarted + (r.status === 'du' || r.status === 'do' ? 1 : 0) }),
  { nos: 0, marked: 0, focus: 0, pagesDone: 0, pagesStarted: 0 });
  totals.pages = report.length;
  return { errors, warnings, pages: report, totals };
}
