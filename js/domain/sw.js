/**
 * Nghiệp vụ thuần cho TOEIC Nói & Viết (Speaking & Writing):
 * thang điểm 0–200, bậc ETS, 8 dạng câu chuẩn, trạng thái bài làm và gom bài theo ngày.
 */
(function (TA) {
  'use strict';

  const ETS_LEVELS = Object.freeze([
    Object.freeze([1, 0, 30]),
    Object.freeze([2, 40, 50]),
    Object.freeze([3, 60, 70]),
    Object.freeze([4, 80, 100]),
    Object.freeze([5, 110, 120]),
    Object.freeze([6, 130, 150]),
    Object.freeze([7, 160, 180]),
    Object.freeze([8, 190, 200]),
  ]);

  const RAW_MAX = Object.freeze({ speaking: 41, writing: 28 });

  const TASKS = Object.freeze([
    Object.freeze({ id: 'read_aloud', kind: 'speaking', label: 'Đọc to đoạn văn', en: 'Read a text aloud', questions: Object.freeze([1, 2]), qRange: 'Q1–2', maxScore: 3 }),
    Object.freeze({ id: 'describe_picture', kind: 'speaking', label: 'Mô tả tranh', en: 'Describe a picture', questions: Object.freeze([3, 4]), qRange: 'Q3–4', maxScore: 3 }),
    Object.freeze({ id: 'respond_questions', kind: 'speaking', label: 'Trả lời câu hỏi', en: 'Respond to questions', questions: Object.freeze([5, 6, 7]), qRange: 'Q5–7', maxScore: 3 }),
    Object.freeze({ id: 'respond_info', kind: 'speaking', label: 'Trả lời dựa trên thông tin', en: 'Respond to questions using information provided', questions: Object.freeze([8, 9, 10]), qRange: 'Q8–10', maxScore: 3 }),
    Object.freeze({ id: 'express_opinion', kind: 'speaking', label: 'Nêu quan điểm', en: 'Express an opinion', questions: Object.freeze([11]), qRange: 'Q11', maxScore: 5 }),
    Object.freeze({ id: 'write_sentence', kind: 'writing', label: 'Viết câu theo tranh', en: 'Write a sentence based on a picture', questions: Object.freeze([1, 2, 3, 4, 5]), qRange: 'Q1–5', maxScore: 3 }),
    Object.freeze({ id: 'respond_email', kind: 'writing', label: 'Trả lời email', en: 'Respond to a written request', questions: Object.freeze([6, 7]), qRange: 'Q6–7', maxScore: 4 }),
    Object.freeze({ id: 'opinion_essay', kind: 'writing', label: 'Bài luận nêu ý kiến', en: 'Write an opinion essay', questions: Object.freeze([8]), qRange: 'Q8', maxScore: 5 }),
  ]);

  const STATUS_DEFS = Object.freeze({
    failed: Object.freeze({ id: 'failed', label: 'Lỗi phân tích', chip: 'chip--danger', tone: 'danger' }),
    graded: Object.freeze({ id: 'graded', label: 'Đã chấm', chip: 'chip--accent', tone: 'good' }),
    analyzing: Object.freeze({ id: 'analyzing', label: 'Đang phân tích', chip: 'chip--info', tone: 'info' }),
    pending_grade: Object.freeze({ id: 'pending_grade', label: 'Chờ chấm', chip: 'chip--warn', tone: 'warn' }),
    in_progress: Object.freeze({ id: 'in_progress', label: 'Đang làm', chip: 'chip--outline', tone: 'muted' }),
  });

  function etsLevel(score) {
    if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 200) return null;
    let level = 1;
    for (const [lvl, lo] of ETS_LEVELS) {
      if (score >= lo) level = lvl;
    }
    return level;
  }

  function etsLevelRange(low, high) {
    const l1 = etsLevel(low);
    const l2 = etsLevel(high);
    if (l1 == null || l2 == null || low > high) return null;
    return {
      low: l1,
      high: l2,
      label: l1 === l2 ? `Cấp ${l1}` : `Cấp ${l1}–${l2}`,
    };
  }

  function estimateScore(rawTotal, kind = 'speaking') {
    const rawMax = RAW_MAX[kind];
    if (!rawMax) return null;
    if (typeof rawTotal !== 'number' || !Number.isFinite(rawTotal) || rawTotal < 0 || rawTotal > rawMax) return null;
    const midpoint = Math.round(((rawTotal / rawMax) * 200) / 10) * 10;
    const low = Math.max(0, Math.min(midpoint - 10, 180));
    const high = low + 20;
    return {
      rawTotal,
      rawMax,
      midpoint,
      range: [low, high],
      etsLevels: kind === 'writing' ? null : [etsLevel(low), etsLevel(high)],
    };
  }

  function formatScoreRange(score, opts = {}) {
    if (!score) {
      return { range: null, levels: '', text: '—', raw: '', practice: false };
    }

    let rawRange = null;
    let rawEts;
    let rawTotal = null;
    let rawMax = null;

    if (Array.isArray(score)) {
      rawRange = score;
    } else if (typeof score === 'object') {
      rawRange = score.scaled_range ?? score.range ?? null;
      if ('ets_levels' in score) rawEts = score.ets_levels;
      else if ('etsLevels' in score) rawEts = score.etsLevels;
      rawTotal = score.raw_total ?? score.rawTotal ?? null;
      rawMax = score.raw_max ?? score.rawMax ?? null;
    } else {
      return { range: null, levels: '', text: '—', raw: '', practice: false };
    }

    const hasRaw = typeof rawTotal === 'number' && Number.isFinite(rawTotal) &&
      typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax > 0;
    const raw = hasRaw ? `${rawTotal}/${rawMax}` : '';

    const hasRange = Array.isArray(rawRange) && rawRange.length >= 2 &&
      typeof rawRange[0] === 'number' && Number.isFinite(rawRange[0]) &&
      typeof rawRange[1] === 'number' && Number.isFinite(rawRange[1]);

    if (hasRange) {
      const [lo, hi] = rawRange;
      const rangeStr = `${lo}–${hi}`;
      let levels = '';
      if (opts.kind !== 'writing' && rawEts !== null) {
        if (Array.isArray(rawEts) && rawEts.length >= 2 && Number.isFinite(rawEts[0]) && Number.isFinite(rawEts[1])) {
          const [l1, l2] = rawEts;
          levels = l1 === l2 ? `Cấp ${l1} ETS` : `Cấp ${l1}–${l2} ETS`;
        } else if (typeof rawEts === 'number' && Number.isFinite(rawEts)) {
          levels = `Cấp ${rawEts} ETS`;
        } else {
          const lr = etsLevelRange(lo, hi);
          levels = lr ? `${lr.label} ETS` : '';
        }
      }
      const text = levels ? `${rangeStr} (${levels})` : rangeStr;
      return { range: rangeStr, levels, text, raw, practice: false };
    }

    if (hasRaw) {
      return { range: null, levels: '', text: `${rawTotal}/${rawMax} điểm thô`, raw, practice: true };
    }

    return { range: null, levels: '', text: '—', raw: '', practice: false };
  }

  function attemptStatus(attempt) {
    if (!attempt || typeof attempt !== 'object') return { ...STATUS_DEFS.in_progress };
    const st = attempt.status;
    if (st === 'failed') return { ...STATUS_DEFS.failed };
    if (st === 'graded' || attempt.graded_at || attempt.gradedAt || attempt.summary) {
      return { ...STATUS_DEFS.graded };
    }

    const kind = attempt.kind || attempt.type || (attempt.exam_type === 'writing' ? 'writing' : 'speaking');
    const isWriting = kind === 'writing';
    const completed = Boolean(attempt.completed_at || attempt.completedAt);
    const recordedCount = Number(attempt.recorded_count) || 0;
    const analyzedCount = attempt.analyzed_count ?? 0;

    if (
      st === 'analyzing' ||
      attempt.analyzing === true ||
      (!isWriting && st === 'recorded' && (completed || (recordedCount > 0 && analyzedCount < recordedCount)))
    ) {
      return { ...STATUS_DEFS.analyzing };
    }

    if (st === 'analyzed' || st === 'pending_grade' || (isWriting && completed)) {
      return { ...STATUS_DEFS.pending_grade };
    }

    return { ...STATUS_DEFS.in_progress };
  }

  function isValidISODate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function extractDay(a, tz) {
    if (!a || typeof a !== 'object') return '';
    if (typeof a.date === 'string') {
      const trimmed = a.date.trim();
      if (isValidISODate(trimmed)) return trimmed;
    }
    const raw = a.created_at ?? a.createdAt;
    if (raw == null || raw === '') return '';
    if (typeof raw === 'string' && isValidISODate(raw.trim())) return raw.trim();
    const d = raw instanceof Date ? raw : new Date(raw);
    if (Number.isNaN(d.getTime())) return '';
    if (tz === 'utc') {
      return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
    }
    if (TA.util && typeof TA.util.toISO === 'function') return TA.util.toISO(d);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function timeValue(a) {
    if (!a || typeof a !== 'object') return -Infinity;
    const raw = a.created_at ?? a.createdAt ?? a.date;
    if (raw == null || raw === '') return -Infinity;
    const t = raw instanceof Date ? raw.getTime() : Date.parse(raw);
    return Number.isFinite(t) ? t : -Infinity;
  }

  function compareItemsDesc(a, b) {
    const ta = timeValue(a);
    const tb = timeValue(b);
    if (tb !== ta) return tb - ta;
    const ia = a && a.id != null ? a.id : '';
    const ib = b && b.id != null ? b.id : '';
    if (typeof ia === 'number' && typeof ib === 'number') return ib - ia;
    const sa = String(ia);
    const sb = String(ib);
    return sb > sa ? 1 : sb < sa ? -1 : 0;
  }

  function groupAttemptsByDay(attempts, opts = {}) {
    if (!Array.isArray(attempts) || !attempts.length) return [];
    const tz = opts.tz || 'local';
    const today = opts.today || (TA.util && TA.util.todayISO ? TA.util.todayISO() : '');
    const yesterday = today && TA.util && TA.util.addDays ? TA.util.addDays(today, -1) : '';

    const buckets = new Map();
    for (const item of attempts) {
      const day = extractDay(item, tz);
      if (!buckets.has(day)) buckets.set(day, []);
      buckets.get(day).push(item);
    }

    const dates = [...buckets.keys()].sort((a, b) => {
      if (!a && !b) return 0;
      if (!a) return 1;
      if (!b) return -1;
      return b > a ? 1 : b < a ? -1 : 0;
    });

    return dates.map((date) => {
      const items = buckets.get(date).slice().sort(compareItemsDesc);
      let label;
      if (!date) label = 'Không rõ ngày';
      else if (today && date === today) label = 'Hôm nay';
      else if (yesterday && date === yesterday) label = 'Hôm qua';
      else label = (TA.util && TA.util.fmtDate ? TA.util.fmtDate(date, 'long') : date);
      return { date, label, items };
    });
  }

  function taskInfo(id) {
    if (!id) return null;
    return TASKS.find((t) => t.id === id) || null;
  }

  function taskLabel(id) {
    const t = taskInfo(id);
    return t ? t.label : String(id || '');
  }

  function taskForQuestion(kind, q) {
    const n = Number(q);
    if (!Number.isInteger(n)) return null;
    return TASKS.find((t) => t.kind === kind && t.questions.includes(n)) || null;
  }

  TA.sw = Object.assign(TA.sw || {}, {
    ETS_LEVELS,
    RAW_MAX,
    TASKS,
    etsLevel,
    etsLevelRange,
    estimateScore,
    formatScoreRange,
    attemptStatus,
    groupAttemptsByDay,
    taskInfo,
    taskLabel,
    taskForQuestion,
  });
})(window.TA);
