/**
 * Luyện nối tiếp nhiều đề ở Nói & Viết (#/sw/practice): danh sách đề người học đã chọn, thứ tự, đề đang làm,
 * đề đã nộp và đề phải bỏ qua. Hàm thuần (không chạm DOM) + lưu ở sessionStorage: đóng tab là mất, không sao.
 *
 * Mỗi đề vẫn tạo một phiên riêng ở bộ máy như khi làm lẻ; danh sách này chỉ nhớ thứ tự và tiến độ trong trình duyệt.
 * Dạng lưu: { v: 1, items: [{ id, kind, title }], active: '', results: { [id]: { status: 'done' | 'skipped', sessionId?, why?, manual? } } }
 * manual: người học tự bấm "Bỏ qua đề này" (đề lỗi tải); đối chiếu thư viện không đưa đề đó quay lại hàng chờ.
 */
(function (TA) {
  'use strict';

  const KEY = 'nhip.sw.queue.v1';
  const MIN = 2;
  const MAX = 10;
  const KINDS = ['pack', 'video', 'writing'];

  let mem = null; // dự phòng khi trình duyệt chặn sessionStorage

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const str = (v) => (typeof v === 'string' ? v : '');

  /** Đề này chọn để luyện nối tiếp được không; không được thì kèm lý do bằng lời thường. */
  function eligibility(exam) {
    if (!exam || typeof exam !== 'object') return { ok: false, reason: 'Đề không còn trong thư viện' };
    if (!KINDS.includes(exam.kind)) return { ok: false, reason: 'Loại đề này chưa luyện nối tiếp được' };
    if (exam.split && (exam.split.state === 'running' || exam.split.state === 'queued')) return { ok: false, reason: 'Đang tách đề, chờ xong rồi chọn' };
    if (!exam.ready) {
      if (exam.kind === 'video') return { ok: false, reason: 'Thiếu chỗ bắt đầu câu' };
      if (exam.kind === 'writing') return { ok: false, reason: 'Chưa đủ 8 câu' };
      return { ok: false, reason: 'Đề lỗi, cần sửa trước' };
    }
    return { ok: true, reason: '' };
  }

  /** Đường vào phòng luyện đúng loại đề (cờ queue=1 báo đây là lượt trong danh sách nối tiếp). */
  function practicePath(item) {
    const enc = encodeURIComponent(item.id);
    return item.kind === 'writing' ? `/sw/writing/${enc}/practice?queue=1` : `/sw/speaking/${enc}?queue=1`;
  }

  /** Trang xem lại bài đã nộp của một đề trong danh sách. */
  function reviewPath(item, sessionId) {
    const enc = encodeURIComponent(sessionId);
    return item && item.kind === 'writing' ? `/sw/writing-review/${enc}` : `/sw/review/${enc}`;
  }

  function normalize(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) return null;
    const seen = new Set();
    const items = [];
    for (const it of raw.items) {
      if (!it || typeof it !== 'object' || typeof it.id !== 'string' || !it.id) continue;
      if (!KINDS.includes(it.kind) || seen.has(it.id)) continue;
      seen.add(it.id);
      items.push({ id: it.id, kind: it.kind, title: str(it.title) || it.id });
      if (items.length >= MAX) break;
    }
    if (!items.length) return null;
    const results = {};
    const src = raw.results && typeof raw.results === 'object' && !Array.isArray(raw.results) ? raw.results : {};
    for (const it of items) {
      const r = src[it.id];
      if (!r || typeof r !== 'object') continue;
      if (r.status === 'done') results[it.id] = { status: 'done', sessionId: str(r.sessionId) };
      else if (r.status === 'skipped') results[it.id] = r.manual === true ? { status: 'skipped', why: str(r.why), manual: true } : { status: 'skipped', why: str(r.why) };
    }
    const active = typeof raw.active === 'string' && seen.has(raw.active) && !results[raw.active] ? raw.active : '';
    return { v: 1, items, active, results };
  }

  /** Danh sách mới từ các đề đã chọn (theo thứ tự chọn): bỏ trùng, bỏ đề chưa sẵn sàng, tối đa 10; dưới 2 đề thì null. */
  function create(exams) {
    const items = [];
    const seen = new Set();
    for (const e of Array.isArray(exams) ? exams : []) {
      if (!e || seen.has(e.id) || !eligibility(e).ok) continue;
      seen.add(e.id);
      items.push({ id: e.id, kind: e.kind, title: e.title || e.id });
      if (items.length >= MAX) break;
    }
    if (items.length < MIN) return null;
    return { v: 1, items, active: '', results: {} };
  }

  function statusOf(q, id) {
    const r = q && q.results && q.results[id];
    if (r && r.status) return r.status;
    return q && q.active === id ? 'doing' : 'wait';
  }

  const isPending = (q, id) => { const s = statusOf(q, id); return s === 'wait' || s === 'doing'; };

  /** Đề chưa nộp đầu tiên theo thứ tự hiện tại (bỏ qua `exceptId` nếu có). */
  function nextPending(q, exceptId) {
    if (!q || !Array.isArray(q.items)) return null;
    return q.items.find((it) => it.id !== exceptId && isPending(q, it.id)) || null;
  }

  function nextAfter(q, id) {
    return nextPending(q, id);
  }

  function positionOf(q, id) {
    if (!q || !Array.isArray(q.items)) return 0;
    return q.items.findIndex((it) => it.id === id) + 1;
  }

  function label(q, id) {
    const pos = positionOf(q, id);
    return pos ? `Đề ${pos} trên ${q.items.length}` : '';
  }

  function summary(q) {
    const items = q && q.items ? q.items : [];
    let done = 0;
    let skipped = 0;
    for (const it of items) {
      const s = statusOf(q, it.id);
      if (s === 'done') done += 1;
      else if (s === 'skipped') skipped += 1;
    }
    return { total: items.length, done, skipped, left: items.length - done - skipped };
  }

  function setActive(q, id) {
    const next = clone(q);
    next.active = next.items.some((it) => it.id === id) && !next.results[id] ? id : '';
    return next;
  }

  function markDone(q, id, sessionId) {
    const next = clone(q);
    if (!next.items.some((it) => it.id === id)) return next;
    next.results[id] = { status: 'done', sessionId: str(sessionId) };
    if (next.active === id) next.active = '';
    return next;
  }

  function markSkipped(q, id, why, manual) {
    const next = clone(q);
    if (!next.items.some((it) => it.id === id) || (next.results[id] && next.results[id].status === 'done')) return next;
    next.results[id] = manual ? { status: 'skipped', why: str(why), manual: true } : { status: 'skipped', why: str(why) };
    if (next.active === id) next.active = '';
    return next;
  }

  function canMove(q, id, dir) {
    if (!q || !Array.isArray(q.items)) return false;
    const i = q.items.findIndex((it) => it.id === id);
    const j = i + (dir < 0 ? -1 : 1);
    if (i < 0 || j < 0 || j >= q.items.length) return false;
    return statusOf(q, id) !== 'done' && statusOf(q, q.items[j].id) !== 'done';
  }

  /** Đổi chỗ với đề liền kề (dir −1 lên, +1 xuống); đề đã nộp đứng yên và không bị chen. */
  function move(q, id, dir) {
    if (!canMove(q, id, dir)) return q;
    const next = clone(q);
    const i = next.items.findIndex((it) => it.id === id);
    const j = i + (dir < 0 ? -1 : 1);
    [next.items[i], next.items[j]] = [next.items[j], next.items[i]];
    return next;
  }

  /** Bỏ một đề chưa nộp khỏi danh sách (đề đã nộp giữ lại để còn xem bài). */
  function remove(q, id) {
    if (!q || statusOf(q, id) === 'done') return q;
    const next = clone(q);
    next.items = next.items.filter((it) => it.id !== id);
    delete next.results[id];
    if (next.active === id) next.active = '';
    return next;
  }

  /**
   * Đối chiếu danh sách với thư viện đề hiện tại: đề đã xoá hoặc chưa sẵn sàng thì bỏ qua kèm lời báo;
   * đề từng bỏ qua vì thư viện mà nay sẵn sàng thì quay lại hàng chờ. Đề đã nộp và đề người học tự bỏ qua giữ nguyên.
   * Trả { queue, notes }: notes chỉ gồm các đề mới bị bỏ qua lần này.
   */
  function reconcile(q, exams) {
    const next = clone(q);
    const byId = new Map((Array.isArray(exams) ? exams : []).map((e) => [e && e.id, e]));
    const notes = [];
    for (const it of next.items) {
      const cur = next.results[it.id];
      if (cur && cur.status === 'done') continue;
      if (cur && cur.status === 'skipped' && cur.manual) continue; // tự bỏ qua: giữ nhãn Bỏ qua, không tự quay lại
      const exam = byId.get(it.id);
      const ok = eligibility(exam);
      if (ok.ok) {
        delete next.results[it.id];
        continue;
      }
      const wasSkipped = Boolean(cur && cur.status === 'skipped');
      next.results[it.id] = { status: 'skipped', why: ok.reason };
      if (next.active === it.id) next.active = '';
      if (!wasSkipped) notes.push(`Đã bỏ qua “${it.title}”: ${ok.reason.charAt(0).toLowerCase()}${ok.reason.slice(1)}.`);
    }
    return { queue: next, notes };
  }

  function store() {
    try {
      const s = typeof window !== 'undefined' ? window.sessionStorage : null;
      return s && typeof s.getItem === 'function' ? s : null;
    } catch { return null; }
  }

  function load() {
    const s = store();
    if (!s) return mem ? clone(mem) : null;
    try {
      const raw = s.getItem(KEY);
      return raw ? normalize(JSON.parse(raw)) : null;
    } catch { return null; }
  }

  function save(q) {
    const norm = normalize(q);
    mem = norm ? clone(norm) : null;
    const s = store();
    if (!s) return;
    try {
      if (norm) s.setItem(KEY, JSON.stringify(norm));
      else s.removeItem(KEY);
    } catch { /* trình duyệt chặn: vẫn giữ bản trong bộ nhớ */ }
  }

  function clear() {
    mem = null;
    const s = store();
    if (!s) return;
    try { s.removeItem(KEY); } catch { /* bỏ qua */ }
  }

  TA.swQueue = {
    KEY, MIN, MAX,
    eligibility, practicePath, reviewPath, normalize, create,
    statusOf, nextPending, nextAfter, positionOf, label, summary,
    setActive, markDone, markSkipped, canMove, move, remove, reconcile,
    load, save, clear,
  };
})(window.TA);
