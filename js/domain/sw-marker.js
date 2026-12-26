/**
 * Nghiệp vụ thuần cho trang đánh mốc video TOEIC Speaking (#/sw/marker/:id):
 * 0 truy cập DOM/window.document để chạy trực tiếp trong Node VM test.
 */
(function (TA) {
  'use strict';

  const DEFAULT_STRUCTURE = Object.freeze({
    info_reading_s: 45,
    repeated_question: 10,
    questions: Object.freeze({
      1: Object.freeze({ task: 'read_aloud', prep_s: 45, resp_s: 45 }),
      2: Object.freeze({ task: 'read_aloud', prep_s: 45, resp_s: 45 }),
      3: Object.freeze({ task: 'describe_picture', prep_s: 45, resp_s: 30 }),
      4: Object.freeze({ task: 'describe_picture', prep_s: 45, resp_s: 30 }),
      5: Object.freeze({ task: 'respond_questions', prep_s: 3, resp_s: 15 }),
      6: Object.freeze({ task: 'respond_questions', prep_s: 3, resp_s: 15 }),
      7: Object.freeze({ task: 'respond_questions', prep_s: 3, resp_s: 30 }),
      8: Object.freeze({ task: 'respond_info', prep_s: 3, resp_s: 15, reading_s: 45 }),
      9: Object.freeze({ task: 'respond_info', prep_s: 3, resp_s: 15 }),
      10: Object.freeze({ task: 'respond_info', prep_s: 3, resp_s: 30 }),
      11: Object.freeze({ task: 'express_opinion', prep_s: 45, resp_s: 60 }),
    }),
  });

  const KINDS = Object.freeze({
    play: Object.freeze({ label: 'Đoạn đề', css: 'play' }),
    sample_answer: Object.freeze({ label: 'Trả lời mẫu', css: 'sample' }),
    teacher_review: Object.freeze({ label: 'Giáo viên chữa', css: 'teacher' }),
  });

  const COUNTDOWNS = Object.freeze({
    prep_video_start: Object.freeze({ label: 'Chuẩn bị', flag: 'P' }),
    reading_video_start: Object.freeze({ label: 'Đọc tài liệu', flag: 'R' }),
  });

  const FRAME_QS = Object.freeze([3, 4, 8]);

  const TASK_LABELS = Object.freeze({
    read_aloud: 'Đọc to đoạn văn',
    describe_picture: 'Mô tả tranh',
    respond_questions: 'Trả lời câu hỏi',
    respond_info: 'Trả lời dựa trên thông tin',
    express_opinion: 'Nêu quan điểm',
  });

  const TEXT_KEYS = ['reference_text', 'question_text', 'context', 'document_text', 'sample_answer_text'];
  const KIND_KEYS = Object.keys(KINDS);
  const MIN_SEG_S = 0.1;
  const EPS = 1e-6;
  const CUSTOM_HINT = 'Bật "Tuỳ chỉnh thời gian" để giữ số này, hoặc bật rồi tắt để về chuẩn.';

  function getSpec(q, structure) {
    const key = String(q);
    const qMap = (structure && structure.questions) || structure;
    const found = qMap && qMap[key];
    if (found && typeof found === 'object' && found.task) return found;
    return DEFAULT_STRUCTURE.questions[key] || { task: 'read_aloud', prep_s: 45, resp_s: 45 };
  }

  function getInfoReadingS(structure) {
    if (structure && Number.isFinite(Number(structure.info_reading_s))) {
      return Number(structure.info_reading_s);
    }
    const q8 = getSpec(8, structure);
    if (q8 && Number.isFinite(Number(q8.reading_s))) return Number(q8.reading_s);
    return DEFAULT_STRUCTURE.info_reading_s;
  }

  function roundTime(t) {
    const n = Number(t);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.round(n * 100) / 100;
  }

  function fmtTime(t) {
    const n = Number(t);
    const safe = Number.isFinite(n) && n > 0 ? n : 0;
    const rounded = Math.round(safe * 10) / 10;
    const m = Math.floor(rounded / 60);
    const s = (rounded - m * 60).toFixed(1).padStart(4, '0');
    return `${m}:${s}`;
  }

  function cloneDraft(draft) {
    return JSON.parse(JSON.stringify(draft));
  }

  function normalizeSegments(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const seg of list) {
      if (!Array.isArray(seg) || seg.length < 2) continue;
      const s = roundTime(seg[0]);
      const e = roundTime(seg[1]);
      if (Number.isFinite(s) && Number.isFinite(e)) out.push([s, e]);
    }
    out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return out;
  }

  function blankItem(q, structure) {
    const nq = Number(q);
    const spec = getSpec(nq, structure);
    return {
      q: nq,
      task: spec.task,
      play: [],
      sample_answer: [],
      teacher_review: [],
      prep_s: Number(spec.prep_s),
      resp_s: Number(spec.resp_s),
      text: {},
    };
  }

  function createDraft(structure, existingData, fallbackTitle) {
    const src = existingData && typeof existingData === 'object' ? existingData : null;
    const items = {};
    for (let q = 1; q <= 11; q++) {
      items[String(q)] = blankItem(q, structure);
    }

    if (src && src.items) {
      const rawList = Array.isArray(src.items) ? src.items : Object.values(src.items);
      for (const raw of rawList) {
        if (!raw || typeof raw !== 'object') continue;
        const q = Number(raw.q);
        if (!Number.isInteger(q) || q < 1 || q > 11) continue;
        const base = items[String(q)];
        const next = {
          q,
          task: base.task,
          play: normalizeSegments(raw.play),
          sample_answer: normalizeSegments(raw.sample_answer),
          teacher_review: normalizeSegments(raw.teacher_review),
          prep_s: Number.isFinite(Number(raw.prep_s)) ? Number(raw.prep_s) : base.prep_s,
          resp_s: Number.isFinite(Number(raw.resp_s)) ? Number(raw.resp_s) : base.resp_s,
          text: raw.text && typeof raw.text === 'object' ? { ...raw.text } : {},
        };
        if (raw.prep_video_start != null && Number.isFinite(Number(raw.prep_video_start))) {
          next.prep_video_start = roundTime(raw.prep_video_start);
        }
        if (q === 8 && raw.reading_video_start != null && Number.isFinite(Number(raw.reading_video_start))) {
          next.reading_video_start = roundTime(raw.reading_video_start);
        }
        if (typeof raw.image === 'string' && raw.image.trim()) {
          next.image = raw.image;
        }
        items[String(q)] = next;
      }
    }

    let timerMask = null;
    if (src && src.timer_mask && typeof src.timer_mask === 'object') {
      timerMask = {
        x: Number(src.timer_mask.x),
        y: Number(src.timer_mask.y),
        w: Number(src.timer_mask.w),
        h: Number(src.timer_mask.h),
      };
    }

    const title = (src && typeof src.title === 'string' && src.title.trim())
      ? src.title
      : (typeof fallbackTitle === 'string' ? fallbackTitle : '');

    return {
      title,
      custom_timing: Boolean(src && src.custom_timing),
      timer_mask: timerMask,
      items,
    };
  }

  function addSegment(draft, q, kind, start, end) {
    if (!draft || !draft.items || !KINDS[kind]) {
      return { ok: false, error: 'Loại đoạn hoặc bản nháp không hợp lệ.' };
    }
    const item = draft.items[String(q)];
    if (!item) return { ok: false, error: `Không tìm thấy câu ${q}.` };
    const sn = Number(start);
    const en = Number(end);
    if (!Number.isFinite(sn) || !Number.isFinite(en) || sn < 0 || en < 0) {
      return { ok: false, error: 'Thời gian đoạn không hợp lệ.' };
    }
    const s = roundTime(sn);
    const e = roundTime(en);
    if (e - s < MIN_SEG_S - EPS) {
      return { ok: false, error: 'Chỗ kết thúc phải sau chỗ bắt đầu ít nhất 0,1 giây.' };
    }
    const next = cloneDraft(draft);
    const list = next.items[String(q)][kind] || [];
    list.push([s, e]);
    list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    next.items[String(q)][kind] = list;
    return { ok: true, draft: next };
  }

  // Hai đoạn liền nhau (cuối đoạn này = đầu đoạn kia) dùng chung một ranh giới
  const TOUCH_S = 0.011;

  function setSegmentEdge(draft, q, kind, idx, edge, time, opts) {
    if (!draft || !draft.items || !KINDS[kind]) {
      return { ok: false, error: 'Loại đoạn hoặc bản nháp không hợp lệ.' };
    }
    const item = draft.items[String(q)];
    if (!item || !Array.isArray(item[kind]) || idx < 0 || idx >= item[kind].length) {
      return { ok: false, error: 'Không tìm thấy đoạn cần chỉnh.' };
    }
    if (edge !== 0 && edge !== 1) {
      return { ok: false, error: 'Cạnh đoạn phải là 0 hoặc 1.' };
    }
    const tn = Number(time);
    if (!Number.isFinite(tn)) {
      return { ok: false, error: 'Thời gian không hợp lệ.' };
    }
    const value = roundTime(tn);
    const list = item[kind];
    const seg = list[idx];
    const [s, e] = edge === 0 ? [value, Number(seg[1])] : [Number(seg[0]), value];
    if (e - s < MIN_SEG_S - EPS) {
      return { ok: false, error: 'Chỗ kết thúc phải sau chỗ bắt đầu ít nhất 0,1 giây.' };
    }
    // `linked`: đoạn kề sát ranh giới này đi theo, hai đoạn vẫn liền nhau (không chồng, không hở)
    let nbIdx = -1;
    if (opts && opts.linked) {
      nbIdx = list.findIndex((o, k) => k !== idx && Math.abs(Number(o[edge === 0 ? 1 : 0]) - Number(seg[edge])) <= TOUCH_S);
      if (nbIdx >= 0) {
        const nb = list[nbIdx];
        const [ns, ne] = edge === 0 ? [Number(nb[0]), value] : [value, Number(nb[1])];
        if (ne - ns < MIN_SEG_S - EPS) {
          return { ok: false, error: 'Đoạn bên cạnh sẽ quá ngắn (cần ít nhất 0,1 giây).' };
        }
      }
    }
    const next = cloneDraft(draft);
    next.items[String(q)][kind][idx][edge] = value;
    if (nbIdx >= 0) next.items[String(q)][kind][nbIdx][edge === 0 ? 1 : 0] = value;
    next.items[String(q)][kind].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return { ok: true, draft: next };
  }

  function nudgeSegment(draft, q, kind, idx, edge, delta, opts) {
    const item = draft && draft.items && draft.items[String(q)];
    const seg = item && Array.isArray(item[kind]) && item[kind][idx];
    if (!seg) return { ok: false, error: 'Không tìm thấy đoạn cần chỉnh.' };
    const cur = Number(seg[edge]);
    return setSegmentEdge(draft, q, kind, idx, edge, cur + Number(delta || 0), opts);
  }

  function removeSegment(draft, q, kind, idx) {
    if (!draft || !draft.items || !KINDS[kind]) {
      return { ok: false, error: 'Loại đoạn hoặc bản nháp không hợp lệ.' };
    }
    const item = draft.items[String(q)];
    if (!item || !Array.isArray(item[kind]) || idx < 0 || idx >= item[kind].length) {
      return { ok: false, error: 'Không tìm thấy đoạn cần xoá.' };
    }
    const next = cloneDraft(draft);
    next.items[String(q)][kind].splice(idx, 1);
    return { ok: true, draft: next };
  }

  function setCountdown(draft, q, kind, time, structure) {
    const nq = Number(q);
    if (!draft || !draft.items || !COUNTDOWNS[kind]) {
      return { ok: false, error: 'Loại lúc bắt đầu đếm giờ không hợp lệ.' };
    }
    const item = draft.items[String(nq)];
    if (!item) return { ok: false, error: `Không tìm thấy câu ${nq}.` };
    if (kind === 'reading_video_start' && nq !== 8) {
      return { ok: false, error: 'Đồng hồ đọc tài liệu chỉ có ở câu 8.' };
    }
    const next = cloneDraft(draft);
    const target = next.items[String(nq)];
    if (time == null) {
      delete target[kind];
      return { ok: true, draft: next };
    }
    const tn = Number(time);
    if (!Number.isFinite(tn) || tn < 0) {
      return { ok: false, error: 'Thời gian bắt đầu đếm giờ không hợp lệ.' };
    }
    target[kind] = roundTime(tn);
    if (kind === 'prep_video_start' && Number(target.prep_s) === 0) {
      target.prep_s = Number(getSpec(nq, structure).prep_s);
    }
    return { ok: true, draft: next };
  }

  function countdownPlan(playSegments, startAt, targetS) {
    if (TA.sw && typeof TA.sw.countdownPlan === 'function') {
      return TA.sw.countdownPlan(playSegments, startAt, targetS);
    }
    if (!Array.isArray(playSegments)) return null;
    const mark = Number(startAt);
    const target = Number(targetS);
    if (startAt == null || startAt === '' || !Number.isFinite(mark) || !Number.isFinite(target) || !(target > 0)) return null;
    for (let i = 0; i < playSegments.length; i++) {
      const seg = playSegments[i];
      if (!Array.isArray(seg) || seg.length < 2) continue;
      const s = Number(seg[0]);
      const e = Number(seg[1]);
      if (s - EPS <= mark && mark < e) {
        const shown = e - mark;
        if (shown > target) {
          return { segment: i, shownS: target, topupS: 0, cutAt: roundTime(mark + target) };
        }
        return { segment: i, shownS: roundTime(shown), topupS: roundTime(target - shown), cutAt: null };
      }
    }
    return null;
  }

  function questionSegments(item) {
    if (!item || !Array.isArray(item.play)) return [];
    let play = item.play.map((seg) => [Number(seg[0]), Number(seg[1])]);
    if (item.reading_video_start != null) {
      const r = Number(item.reading_video_start);
      const idx = play.findIndex(([s, e]) => s - EPS <= r && r < e);
      if (idx >= 0) play = play.slice(idx + 1);
    }
    const last = play[play.length - 1];
    if (item.prep_video_start != null && last) {
      const p = Number(item.prep_video_start);
      if (last[0] - EPS <= p && p < last[1]) {
        last[1] = p;
      }
    }
    return play.filter(([s, e]) => e - s > 0.05);
  }

  function applySuggestion(draft, suggestionDraft, structure) {
    const next = cloneDraft(draft);
    const suggested = suggestionDraft && Array.isArray(suggestionDraft.items)
      ? suggestionDraft.items
      : [];
    let count = 0;
    for (const d of suggested) {
      if (!d || typeof d !== 'object') continue;
      const q = Number(d.q);
      if (!Number.isInteger(q) || q < 1 || q > 11) continue;
      const old = (next.items && next.items[String(q)]) || blankItem(q, structure);
      const fresh = blankItem(q, structure);
      fresh.text = old.text && typeof old.text === 'object' ? { ...old.text } : {};
      fresh.teacher_review = Array.isArray(old.teacher_review)
        ? old.teacher_review.map((seg) => seg.slice())
        : [];
      if (typeof old.image === 'string' && old.image.trim()) fresh.image = old.image;
      fresh.play = normalizeSegments(d.play);
      fresh.sample_answer = normalizeSegments(d.sample_answer);
      if (d.prep_s != null && Number.isFinite(Number(d.prep_s))) fresh.prep_s = Number(d.prep_s);
      if (d.resp_s != null && Number.isFinite(Number(d.resp_s))) fresh.resp_s = Number(d.resp_s);
      if (d.prep_video_start != null && Number.isFinite(Number(d.prep_video_start))) {
        fresh.prep_video_start = roundTime(d.prep_video_start);
      }
      if (q === 8 && d.reading_video_start != null && Number.isFinite(Number(d.reading_video_start))) {
        fresh.reading_video_start = roundTime(d.reading_video_start);
      }
      next.items[String(q)] = fresh;
      count++;
    }
    return { draft: next, count };
  }

  function mergeSplit(draft, jobItems) {
    const next = cloneDraft(draft);
    let filled = 0;
    for (const r of Array.isArray(jobItems) ? jobItems : []) {
      if (!r || typeof r !== 'object') continue;
      const item = next.items && next.items[String(r.q)];
      if (!item) continue;
      if (typeof r.image === 'string' && r.image.trim() && !(typeof item.image === 'string' && item.image.trim())) {
        item.image = r.image;
        filled++;
      }
      if (r.text && typeof r.text === 'object') {
        if (!item.text || typeof item.text !== 'object') item.text = {};
        for (const [k, v] of Object.entries(r.text)) {
          if (typeof v === 'string' && v.trim() && !(typeof item.text[k] === 'string' && item.text[k].trim())) {
            item.text[k] = v;
            filled++;
          }
        }
      }
    }
    return { draft: next, filled };
  }

  function detailWindow(item, currentTime, duration, padS = 3) {
    const times = [];
    if (item && typeof item === 'object') {
      for (const kind of KIND_KEYS) {
        for (const seg of item[kind] || []) {
          if (Array.isArray(seg) && seg.length >= 2) {
            if (Number.isFinite(Number(seg[0]))) times.push(Number(seg[0]));
            if (Number.isFinite(Number(seg[1]))) times.push(Number(seg[1]));
          }
        }
      }
      for (const ck of Object.keys(COUNTDOWNS)) {
        if (item[ck] != null && Number.isFinite(Number(item[ck]))) {
          times.push(Number(item[ck]));
        }
      }
    }
    const dur = Number.isFinite(Number(duration)) && Number(duration) > 0 ? Number(duration) : 0;
    const pad = Number.isFinite(Number(padS)) && Number(padS) >= 0 ? Number(padS) : 3;

    if (!times.length) {
      const t = Number.isFinite(Number(currentTime)) && Number(currentTime) >= 0 ? Number(currentTime) : 0;
      let t0 = Math.max(0, t - 15);
      let t1 = Math.max(30, t + 15);
      if (dur > 0) t1 = Math.min(dur, t1);
      if (t1 - t0 < 5) {
        if (dur >= 5 && t0 + 5 > dur) {
          t1 = dur;
          t0 = Math.max(0, dur - 5);
        } else {
          t1 = t0 + 5;
        }
      }
      return [roundTime(t0), roundTime(t1)];
    }

    let t0 = Math.max(0, Math.min(...times) - pad);
    let t1 = Math.max(...times) + pad;
    if (dur > 0) t1 = Math.min(dur, t1);
    if (t1 - t0 < 5) {
      if (dur >= 5 && t0 + 5 > dur) {
        t1 = dur;
        t0 = Math.max(0, dur - 5);
      } else {
        t1 = t0 + 5;
      }
    }
    return [roundTime(t0), roundTime(t1)];
  }

  function questionStatus(item) {
    if (!item || !Array.isArray(item.play) || item.play.length === 0) {
      return 'missing';
    }
    if (item.play.some((seg) => !Array.isArray(seg) || seg.length < 2 || Number(seg[0]) < 0 || Number(seg[1]) <= Number(seg[0]))) {
      return 'warn';
    }
    // Các đoạn cùng loại của câu không được chồng nhau (bộ máy từ chối khi lưu), nên nút câu không được báo "đã đủ"
    for (const kind of KIND_KEYS) {
      const sorted = (Array.isArray(item[kind]) ? item[kind] : [])
        .filter((seg) => Array.isArray(seg) && seg.length >= 2)
        .map((seg) => [Number(seg[0]), Number(seg[1])])
        .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i][0] < sorted[i - 1][1] - EPS) return 'warn';
      }
    }
    if (item.prep_video_start != null) {
      const pPlan = countdownPlan(item.play.slice(-1), item.prep_video_start, item.prep_s || 45);
      if (!pPlan) return 'warn';
    }
    if (item.reading_video_start != null) {
      const rPlan = countdownPlan(item.play, item.reading_video_start, 45);
      if (!rPlan) return 'warn';
      if (item.prep_video_start != null && rPlan.segment === item.play.length - 1) return 'warn';
    }
    return 'ok';
  }

  function validateDraft(draft, structure) {
    const errors = [];
    const warnings = [];
    const missingQs = [];
    let readyCount = 0;

    if (!draft || !draft.items || typeof draft.items !== 'object') {
      return {
        ok: false,
        errors: ['Thiếu danh sách 11 câu hỏi.'],
        warnings: [],
        readyCount: 0,
        missingQs: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      };
    }

    const readingS = getInfoReadingS(structure);
    // Như exams/timing.py: đoạn đề các câu đi theo thứ tự, không đoạn đề nào chứa đoạn trả lời mẫu
    // hay giáo viên chữa (của bất kỳ câu nào). Bộ máy từ chối (422) nên đây là lỗi chặn lưu.
    let prevEnd = -1;
    let prevQ = 0;
    const playAll = [];
    const skipAll = [];

    for (let q = 1; q <= 11; q++) {
      const item = draft.items[String(q)];
      // Như exams/timing.py: không bật "tuỳ chỉnh thời gian" thì chuẩn bị chỉ được 0 hoặc đúng chuẩn, trả lời đúng chuẩn.
      if (item && !draft.custom_timing) {
        const std = getSpec(q, structure);
        if (![0, Number(std.prep_s)].includes(Number(item.prep_s))) {
          errors.push(`Câu ${q}: thời gian chuẩn bị đang là ${item.prep_s}s, khác chuẩn (${std.prep_s}s). ${CUSTOM_HINT}`);
        }
        if (Number(item.resp_s) !== Number(std.resp_s)) {
          errors.push(`Câu ${q}: thời gian trả lời đang là ${item.resp_s}s, khác chuẩn (${std.resp_s}s). ${CUSTOM_HINT}`);
        }
      }
      if (!item || !Array.isArray(item.play) || item.play.length === 0) {
        missingQs.push(q);
        errors.push(`Câu ${q}: chưa có đoạn đề.`);
        continue;
      }

      let playValid = true;
      for (const kind of KIND_KEYS) {
        const list = Array.isArray(item[kind]) ? item[kind] : [];
        const sorted = [];
        for (let i = 0; i < list.length; i++) {
          const seg = list[i];
          const s = Array.isArray(seg) ? Number(seg[0]) : NaN;
          const e = Array.isArray(seg) ? Number(seg[1]) : NaN;
          if (!Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e <= s) {
            errors.push(`Câu ${q} (${KINDS[kind].label} ${i + 1}): thời điểm không hợp lệ.`);
            if (kind === 'play') playValid = false;
          } else {
            sorted.push([s, e]);
          }
        }
        sorted.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        for (const seg of sorted) (kind === 'play' ? playAll : skipAll).push({ q, kind, seg });
        if (kind === 'play' && sorted.length) {
          if (sorted[0][0] < prevEnd - EPS) {
            errors.push(`Câu ${q}: đoạn đề bắt đầu (${fmtTime(sorted[0][0])}) trước khi đoạn đề câu ${prevQ} kết thúc (${fmtTime(prevEnd)}).`);
            playValid = false;
          }
          prevEnd = Math.max(prevEnd, sorted[sorted.length - 1][1]);
          prevQ = q;
        }
        for (let i = 1; i < sorted.length; i++) {
          if (sorted[i][0] < sorted[i - 1][1] - EPS) {
            errors.push(`Câu ${q} (${KINDS[kind].label}): các đoạn bị chồng lấn.`);
            if (kind === 'play') playValid = false;
            break;
          }
        }
      }

      if (playValid) readyCount++;

      if (item.prep_video_start != null) {
        if (Number(item.prep_s) === 0) {
          warnings.push(`Câu ${q}: có lúc bắt đầu đếm giờ Chuẩn bị nhưng thời gian chuẩn bị đang là 0s.`);
        } else {
          const pPlan = countdownPlan(item.play.slice(-1), item.prep_video_start, item.prep_s || getSpec(q, structure).prep_s);
          if (!pPlan) {
            errors.push(`Câu ${q}: lúc bắt đầu đếm giờ Chuẩn bị (${fmtTime(item.prep_video_start)}) phải nằm trong đoạn đề cuối của câu.`);
          } else if (pPlan.cutAt !== null) {
            warnings.push(`Câu ${q}: đồng hồ chuẩn bị trong video dài hơn chuẩn; ứng dụng sẽ dừng ở ${fmtTime(pPlan.cutAt)}.`);
          }
        }
      }

      if (item.reading_video_start != null) {
        if (q !== 8) {
          warnings.push(`Câu ${q}: lúc bắt đầu đếm giờ Đọc tài liệu chỉ dùng cho câu 8.`);
        } else {
          const rPlan = countdownPlan(item.play, item.reading_video_start, readingS);
          if (!rPlan) {
            errors.push(`Câu 8: lúc bắt đầu đếm giờ Đọc tài liệu (${fmtTime(item.reading_video_start)}) phải nằm trong một đoạn đề.`);
          } else if (item.prep_video_start != null && Number(item.prep_s) > 0 && rPlan.segment === item.play.length - 1) {
            errors.push('Câu 8: Đọc tài liệu và Chuẩn bị phải nằm ở hai đoạn đề khác nhau.');
          } else if (rPlan.cutAt !== null) {
            warnings.push(`Câu 8: đồng hồ đọc tài liệu trong video dài hơn ${readingS}s; ứng dụng sẽ dừng ở ${fmtTime(rPlan.cutAt)}.`);
          }
        }
      }
    }

    for (const p of playAll) {
      const hit = skipAll.find((k) => p.seg[0] < k.seg[1] - EPS && k.seg[0] < p.seg[1] - EPS);
      if (hit) {
        errors.push(`Câu ${p.q}: đoạn đề ${fmtTime(p.seg[0])}–${fmtTime(p.seg[1])} chồng lên ${KINDS[hit.kind].label} của câu ${hit.q}; đoạn đề không được chứa đáp án.`);
      }
    }

    if (draft.timer_mask != null) {
      const m = draft.timer_mask;
      const validMask = m && typeof m === 'object' &&
        Number.isFinite(Number(m.x)) && Number(m.x) >= 0 && Number(m.x) <= 1 &&
        Number.isFinite(Number(m.y)) && Number(m.y) >= 0 && Number(m.y) <= 1 &&
        Number.isFinite(Number(m.w)) && Number(m.w) > 0 && Number(m.w) <= 1 &&
        Number.isFinite(Number(m.h)) && Number(m.h) > 0 && Number(m.h) <= 1;
      if (!validMask) {
        errors.push('Khung che đồng hồ (timer_mask) có toạ độ không hợp lệ.');
      }
    }

    return {
      ok: errors.length === 0,
      errors,
      warnings,
      readyCount,
      missingQs,
    };
  }

  function buildTimingPayload(draft) {
    const out = {
      video: (draft && typeof draft.video === 'string') ? draft.video : '',
    };
    const title = draft && typeof draft.title === 'string' ? draft.title.trim() : '';
    if (title) out.title = title;
    if (draft && draft.custom_timing) out.custom_timing = true;
    if (draft && draft.timer_mask && typeof draft.timer_mask === 'object') {
      out.timer_mask = {
        x: Number(draft.timer_mask.x),
        y: Number(draft.timer_mask.y),
        w: Number(draft.timer_mask.w),
        h: Number(draft.timer_mask.h),
      };
    }

    const items = [];
    for (let q = 1; q <= 11; q++) {
      const src = draft && draft.items && draft.items[String(q)];
      if (!src) continue;
      const item = {
        q: Number(src.q || q),
        task: src.task,
        play: normalizeSegments(src.play),
        prep_s: Number(src.prep_s),
        resp_s: Number(src.resp_s),
      };
      if (src.prep_video_start != null && Number(src.prep_s) > 0) {
        item.prep_video_start = roundTime(src.prep_video_start);
      }
      if (item.q === 8 && src.reading_video_start != null) {
        item.reading_video_start = roundTime(src.reading_video_start);
      }
      if (typeof src.image === 'string' && src.image.trim()) {
        item.image = src.image.trim();
      }
      const sample = normalizeSegments(src.sample_answer);
      if (sample.length) item.sample_answer = sample;
      const teacher = normalizeSegments(src.teacher_review);
      if (teacher.length) item.teacher_review = teacher;

      if (src.text && typeof src.text === 'object') {
        const cleanText = {};
        for (const k of TEXT_KEYS) {
          if (typeof src.text[k] === 'string' && src.text[k].trim()) {
            cleanText[k] = src.text[k];
          }
        }
        if (Object.keys(cleanText).length) item.text = cleanText;
      }

      items.push(item);
    }

    out.items = items;
    return out;
  }

  /**
   * Bật/tắt "tuỳ chỉnh thời gian" thành một bước duy nhất. Tắt thì mỗi câu về giá trị bộ máy chấp nhận:
   * chuẩn bị 0 giữ nguyên (0 là lựa chọn hợp lệ: video tự chạy phần chuẩn bị), số khác chuẩn về chuẩn;
   * trả lời về chuẩn. Bật thì giữ nguyên số đang có.
   */
  function setCustomTiming(draft, on, structure) {
    const next = cloneDraft(draft);
    next.custom_timing = Boolean(on);
    if (next.custom_timing) return next;
    for (let q = 1; q <= 11; q++) {
      const item = next.items && next.items[String(q)];
      if (!item) continue;
      const std = getSpec(q, structure);
      if (![0, Number(std.prep_s)].includes(Number(item.prep_s))) item.prep_s = Number(std.prep_s);
      if (Number(item.resp_s) !== Number(std.resp_s)) item.resp_s = Number(std.resp_s);
    }
    return next;
  }

  /**
   * Các ô ảnh, chữ và tên của một tệp (hoặc bản nháp) thành bảng phẳng "đường dẫn -> giá trị" (ô trống thì vắng mặt).
   * Dùng để so ba bên khi lưu: bản đã đọc/ghi lần cuối, bản trong tệp lúc này, bản nháp trên trang.
   */
  function fieldMap(src) {
    const out = {};
    if (!src || typeof src !== 'object') return out;
    if (typeof src.title === 'string' && src.title.trim()) out.title = src.title.trim();
    const list = Array.isArray(src.items) ? src.items : (src.items && typeof src.items === 'object' ? Object.values(src.items) : []);
    for (const it of list) {
      const q = it && Number(it.q);
      if (!Number.isInteger(q) || q < 1 || q > 11) continue;
      if (typeof it.image === 'string' && it.image.trim()) out[`${q}.image`] = it.image.trim();
      if (it.text && typeof it.text === 'object') {
        for (const k of TEXT_KEYS) {
          if (typeof it.text[k] === 'string' && it.text[k].trim()) out[`${q}.text.${k}`] = it.text[k];
        }
      }
    }
    return out;
  }

  function setField(draft, path, value) {
    if (path === 'title') { draft.title = value; return; }
    const [q, kind, key] = path.split('.');
    const item = draft.items && draft.items[q];
    if (!item) return;
    if (kind === 'image') {
      if (value) item.image = value; else delete item.image;
      return;
    }
    if (!item.text || typeof item.text !== 'object') item.text = {};
    if (value) item.text[key] = value; else delete item.text[key];
  }

  function getField(draft, path) {
    return fieldMap(draft)[path] || '';
  }

  /**
   * Trước khi tự lưu: nhận vào bản nháp những ảnh/chữ/tên mà tệp có thêm (việc tách đề, MCP, đổi tên ở thư viện)
   * kể từ lần cuối trang đọc hoặc ghi, nhưng chỉ ô mà người học chưa đụng tới trên trang này.
   * Ô người học đã sửa hoặc đã xoá thì giữ nguyên (chữ vừa xoá không quay lại).
   * Trả về { draft, adopted: [{ path, from, to }] }; draft không đổi khi không có gì để nhận.
   */
  function mergeLatest(base, latestData, draft) {
    const b = base && typeof base === 'object' ? base : {};
    const latest = fieldMap(latestData);
    const mine = fieldMap(draft);
    const adopted = [];
    for (const path of new Set([...Object.keys(b), ...Object.keys(latest)])) {
      const from = b[path] || '';
      const to = latest[path] || '';
      if (to === from) continue;              // tệp không đổi ô này: giữ bản nháp
      if ((mine[path] || '') !== from) continue; // người học đã sửa/xoá ô này trên trang: bản nháp thắng
      adopted.push({ path, from, to });
    }
    if (!adopted.length) return { draft, adopted };
    const next = cloneDraft(draft);
    for (const a of adopted) setField(next, a.path, a.to);
    return { draft: next, adopted };
  }

  /** Áp việc nhận ở trên vào một bản chụp cũ (hoàn tác/làm lại) để hoàn tác không làm mất ô vừa nhận. */
  function applyAdopted(draft, adopted) {
    if (!Array.isArray(adopted) || !adopted.length) return draft;
    const next = cloneDraft(draft);
    for (const a of adopted) {
      if (getField(next, a.path) === a.from) setField(next, a.path, a.to);
    }
    return next;
  }

  /**
   * Tách đề chép lời lần đầu phải tải mô hình nghe: khi bước hiện tại là chép lời và mô hình chưa có, trả lời nói rõ;
   * bước khác hoặc mô hình đã sẵn sàng (hay chưa biết) thì ''.
   */
  function isTranscribeStep(step) {
    return /chép lời/i.test(String(step || ''));
  }

  function splitAsrNote(step, asr) {
    if (!isTranscribeStep(step)) return '';
    return TA.sw && typeof TA.sw.asrText === 'function' ? TA.sw.asrText(asr) : '';
  }

  /**
   * Hàm báo (async, theo bước đang chạy) lời về mô hình nghe: hỏi trạng thái mỗi lượt cho tới khi mô hình sẵn sàng,
   * chỉ ở bước chép lời. Hỏi lỗi hoặc quá chậm thì không nói gì, không làm hỏng hay đứng việc tách đề.
   */
  const ASR_ASK_MS = 4000;
  function splitAsrNoter(fetchStatus) {
    let asr = null;
    return async (step) => {
      if (!isTranscribeStep(step)) return '';
      if (!(asr && asr.ready)) {
        // Hỏi lỗi hay quá chậm thì không còn biết mô hình ra sao: bỏ dòng cũ chứ không để chữ đã lỗi thời
        let timer = null;
        const slow = new Promise((resolve) => { timer = setTimeout(() => resolve(null), ASR_ASK_MS); });
        asr = await Promise.race([Promise.resolve().then(fetchStatus).catch(() => null), slow]);
        clearTimeout(timer);
      }
      return splitAsrNote(step, asr);
    };
  }

  /** Chữ ký của bản nháp theo đúng nội dung sẽ ghi vào tệp: so bản nháp giữ trên máy với bản đã lưu. */
  function draftSignature(draft) {
    try { return JSON.stringify(buildTimingPayload(draft)); } catch { return ''; }
  }

  const FFPROBE_PLAIN = 'Chưa kiểm được chỗ bắt đầu câu so với độ dài video trên máy này.';

  /** Lưu ý của trang và của máy chủ thành một danh sách: bỏ ý trùng, đổi chữ kỹ thuật thành lời thường. */
  function mergeWarnings(...lists) {
    const out = [];
    const seen = new Set();
    for (const list of lists) {
      for (const raw of Array.isArray(list) ? list : []) {
        let msg = String(raw == null ? '' : raw).trim();
        if (!msg) continue;
        if (/ffprobe/i.test(msg)) msg = FFPROBE_PLAIN;
        const key = msg.replace(/\s+/g, ' ');
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(msg);
      }
    }
    return out;
  }

  /** Lỗi khi xuất gói đề: bỏ tên trường kỹ thuật trong ngoặc, nói bằng lời thường. */
  function plainExportError(msg) {
    return String(msg == null ? '' : msg).replace(/\s*\((?:reference_text|question_text|context|document_text|sample_answer_text)\)/g, '').replace(/^\s*xuất gói đề\s*:\s*/i, '').trim();
  }

  function createHistory(maxSteps = 200) {
    const limit = Math.max(1, Number(maxSteps) || 200);
    const past = [];
    const future = [];

    return {
      push(snap) {
        past.push(cloneDraft(snap));
        if (past.length > limit) past.shift();
        future.length = 0;
      },
      undo(current) {
        if (!past.length) return null;
        future.push(cloneDraft(current));
        return cloneDraft(past.pop());
      },
      redo(current) {
        if (!future.length) return null;
        past.push(cloneDraft(current));
        return cloneDraft(future.pop());
      },
      canUndo() {
        return past.length > 0;
      },
      canRedo() {
        return future.length > 0;
      },
      clear() {
        past.length = 0;
        future.length = 0;
      },
      /** Sửa lại mọi bản chụp đã lưu (vd. đưa ô mới nhận từ tệp vào các bản cũ); không thêm hay bớt bước. */
      mapAll(fn) {
        for (let i = 0; i < past.length; i++) past[i] = fn(past[i]);
        for (let i = 0; i < future.length; i++) future[i] = fn(future[i]);
      },
    };
  }

  /** Danh sách lỗi/lưu ý quá dài: hiện `limit` mục đầu và số mục còn lại (không cắt im lặng). */
  function problemPreview(list, limit) {
    const all = Array.isArray(list) ? list : [];
    const n = Math.max(1, Number(limit) || 8);
    return { shown: all.slice(0, n), more: Math.max(0, all.length - n) };
  }

  /** Câu bộ máy ghi là "chưa chắc" (tệ nhất đứng đầu): chỉ số nguyên 1–11, không lặp. */
  function unsureQuestions(res) {
    const out = [];
    for (const v of res && Array.isArray(res.unsure) ? res.unsure : []) {
      const q = Number(v);
      if (Number.isInteger(q) && q >= 1 && q <= 11 && !out.includes(q)) out.push(q);
    }
    return out;
  }

  /** Bỏ câu "Xem lại trước câu …" khỏi lời của bộ máy: trang tự ghi lại câu đó kèm nút bấm tới từng câu. */
  function withoutUnsureSentence(message) {
    return String(message || '').replace(/\s*Xem lại trước câu[\d,\s]+\.?/, '').trim();
  }

  TA.swMarker = {
    unsureQuestions,
    withoutUnsureSentence,
    DEFAULT_STRUCTURE,
    problemPreview,
    KINDS,
    COUNTDOWNS,
    FRAME_QS,
    TASK_LABELS,
    roundTime,
    fmtTime,
    blankItem,
    createDraft,
    cloneDraft,
    addSegment,
    setSegmentEdge,
    nudgeSegment,
    removeSegment,
    setCountdown,
    countdownPlan,
    questionSegments,
    applySuggestion,
    mergeSplit,
    detailWindow,
    questionStatus,
    validateDraft,
    buildTimingPayload,
    setCustomTiming,
    fieldMap,
    mergeLatest,
    applyAdopted,
    isTranscribeStep,
    splitAsrNote,
    splitAsrNoter,
    createHistory,
    draftSignature,
    mergeWarnings,
    plainExportError,
  };
})(window.TA);
