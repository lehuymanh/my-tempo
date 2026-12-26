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
    Object.freeze({ id: 'read_aloud', kind: 'speaking', label: 'Đọc to đoạn văn', en: 'Read a text aloud', questions: Object.freeze([1, 2]), qRange: 'Câu 1–2', maxScore: 6 }),
    Object.freeze({ id: 'describe_picture', kind: 'speaking', label: 'Mô tả tranh', en: 'Describe a picture', questions: Object.freeze([3, 4]), qRange: 'Câu 3–4', maxScore: 3 }),
    Object.freeze({ id: 'respond_questions', kind: 'speaking', label: 'Trả lời câu hỏi', en: 'Respond to questions', questions: Object.freeze([5, 6, 7]), qRange: 'Câu 5–7', maxScore: 3 }),
    Object.freeze({ id: 'respond_info', kind: 'speaking', label: 'Trả lời dựa trên thông tin', en: 'Respond to questions using information provided', questions: Object.freeze([8, 9, 10]), qRange: 'Câu 8–10', maxScore: 3 }),
    Object.freeze({ id: 'express_opinion', kind: 'speaking', label: 'Nêu quan điểm', en: 'Express an opinion', questions: Object.freeze([11]), qRange: 'Câu 11', maxScore: 5 }),
    Object.freeze({ id: 'write_sentence', kind: 'writing', label: 'Viết câu theo tranh', en: 'Write a sentence based on a picture', questions: Object.freeze([1, 2, 3, 4, 5]), qRange: 'Câu 1–5', maxScore: 3 }),
    Object.freeze({ id: 'respond_email', kind: 'writing', label: 'Trả lời email', en: 'Respond to a written request', questions: Object.freeze([6, 7]), qRange: 'Câu 6–7', maxScore: 4 }),
    Object.freeze({ id: 'opinion_essay', kind: 'writing', label: 'Bài luận nêu ý kiến', en: 'Write an opinion essay', questions: Object.freeze([8]), qRange: 'Câu 8', maxScore: 5 }),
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
          levels = l1 === l2 ? `Cấp ${l1}` : `Cấp ${l1}–${l2}`;
        } else if (typeof rawEts === 'number' && Number.isFinite(rawEts)) {
          levels = `Cấp ${rawEts}`;
        } else {
          const lr = etsLevelRange(lo, hi);
          levels = lr ? `${lr.label}` : '';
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
    const failedCount = Number(attempt.failed_count) || 0;

    // Bộ máy chỉ đánh dấu câu hỏng (items.status = 'failed'), phiên vẫn 'recorded': khi mọi câu đã ghi
    // đều xong (phân tích được hoặc hỏng) mà có câu hỏng thì là "Lỗi phân tích", không chờ mãi.
    if (!isWriting && failedCount > 0 && recordedCount > 0 && Number(analyzedCount) + failedCount >= recordedCount) {
      return { ...STATUS_DEFS.failed };
    }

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

  /** Câu nhận xét của bộ chấm thường đã có dấu kết thúc: chỉ thêm "." khi còn thiếu (tránh "..").
   *  Chuỗi rỗng giữ nguyên. */
  function endSentence(text) {
    const s = String(text == null ? '' : text).trim();
    if (!s) return '';
    return /[.!?…:;]["'”’)\]]*$/.test(s) ? s : `${s}.`;
  }

  /** P6.4: vài dòng độ trôi chảy dễ hiểu cho trang xem lại, kèm mức tham chiếu từ nghiên cứu
   *  (Huang & Gráf: B2 khoảng 118 từ/phút, 14 lần ngắt/100 từ; C1 khoảng 142, 11). Không phải ngưỡng
   *  ETS và không tự quyết điểm. Dưới 10 từ thì các tỉ lệ không đáng tin nên không hiện. */
  function fluencyLines(summary) {
    const s = summary || {};
    if (!(Number(s.word_count) >= 10)) return [];
    const has = (v) => v != null && Number.isFinite(Number(v));
    const lines = [];
    if (has(s.speech_rate_wpm)) {
      lines.push({ label: 'Tốc độ nói', value: `${Math.round(s.speech_rate_wpm)} từ/phút`, ref: 'người học B2 khoảng 118, C1 khoảng 142' });
    }
    if (has(s.pauses_per_100_words)) {
      const mid = has(s.mid_clause_pause_count) ? `, ${s.mid_clause_pause_count} lần giữa câu` : '';
      lines.push({ label: 'Ngắt nghỉ', value: `${Math.round(s.pauses_per_100_words)} lần/100 từ${mid}`, ref: 'B2 khoảng 14, C1 khoảng 11; ngắt giữa câu đáng chú ý hơn ngắt cuối câu' });
    }
    if (has(s.filled_pauses_per_minute) && has(s.filled_pauses)) {
      const n = Number(s.filled_pauses);
      const perMin = Number(s.filled_pauses_per_minute).toFixed(1).replace('.', ',');
      lines.push({
        label: 'Từ đệm',
        value: n > 0 ? `ít nhất ${n} (${perMin}/phút)` : 'máy không nghe thấy từ nào',
        ref: 'máy hay bỏ sót um, uh nên đây là số tối thiểu',
      });
    }
    if (has(s.longest_run_words)) {
      lines.push({ label: 'Chuỗi nói liền dài nhất', value: `${s.longest_run_words} từ`, ref: 'chuỗi dài, ít ngắt giữa câu là dấu hiệu nói trôi chảy' });
    }
    return lines;
  }

  /** P6.3: số từ của bài mẫu (đếm như bộ máy: "it's", "o'clock", số = một từ) và số giây nói
   *  ở khoảng 118 từ/phút (người học B2). */
  const SPOKEN_WORD = /[A-Za-z0-9]+(?:['’][A-Za-z]+)*/g;
  function modelAnswerInfo(text) {
    const words = (String(text == null ? '' : text).match(SPOKEN_WORD) || []).length;
    return { words, seconds: Math.round((words / 118) * 60) };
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

  const WRITING_SECTIONS = Object.freeze([
    Object.freeze({ qs: Object.freeze([1, 2, 3, 4, 5]), seconds: 480, part: 1 }),
    Object.freeze({ qs: Object.freeze([6]), seconds: 600, part: 2 }),
    Object.freeze({ qs: Object.freeze([7]), seconds: 600, part: 2 }),
    Object.freeze({ qs: Object.freeze([8]), seconds: 1800, part: 3 }),
  ]);

  const CRITERION_LABELS = Object.freeze({
    pronunciation: 'Phát âm',
    intonation_stress: 'Ngữ điệu & trọng âm',
    holistic: 'Điểm tổng thể',
  });

  const CONFIDENCE_LABELS = Object.freeze({
    low: 'thấp',
    medium: 'trung bình',
    high: 'cao',
  });

  const ANALYSIS_LABELS = Object.freeze({
    pending: 'Chưa ghi',
    recorded: 'Đang chờ phân tích',
    analyzed: 'Đã phân tích',
    failed: 'Phân tích lỗi',
  });

  // Bộ máy lưu lỗi phân tích dạng "<TênLỗiPython>: <thông điệp gốc>" (tiếng Anh). Màn xem lại đổi sang lời
  // tiếng Việt dễ hiểu, chuỗi gốc chỉ để trong "Chi tiết kỹ thuật" gập lại.
  const ANALYSIS_ERROR_HINTS = [
    {
      re: /ModelUnavailable|LocalEntryNotFound|cached snapshot|HF_HUB_OFFLINE|hugging ?face|hf_hub|snapshot_download|huggingface\.co|hf\.co\//i,
      text: 'Máy chưa có mô hình nhận dạng giọng nói. Lần phân tích đầu tiên Nhịp cần mạng để tải mô hình: kết nối mạng rồi bấm Phân tích lại.',
    },
    {
      re: /MemoryError|out of memory|CUDA|cuBLAS|cuDNN/i,
      text: 'Máy không đủ bộ nhớ để phân tích lúc này. Đóng bớt ứng dụng nặng rồi bấm Phân tích lại.',
    },
    {
      re: /ffmpeg|LibsndfileError|Format not recognised|could not (decode|open)|invalid data found|corrupt/i,
      text: 'Không đọc được tệp ghi âm của câu này. Bấm Phân tích lại; nếu vẫn lỗi, hãy ghi âm lại câu này.',
    },
  ];
  const VI_MARKS = /[ăâđêôơưĂÂĐÊÔƠỪ-̣Ạ-ỹ]/;

  /** Lỗi phân tích một câu → { message (tiếng Việt), detail (chuỗi gốc, '' nếu đã là lời tiếng Việt) }. */
  function analysisErrorInfo(raw) {
    const detail = String(raw ?? '').trim();
    if (!detail) return { message: 'Phân tích thất bại.', detail: '' };
    const hint = ANALYSIS_ERROR_HINTS.find((h) => h.re.test(detail));
    if (hint) return { message: hint.text, detail };
    const technical = /^[A-Za-z_][\w.]*(Error|Exception|Warning)\b|Traceback/.test(detail) || !VI_MARKS.test(detail);
    return technical
      ? { message: 'Phân tích gặp lỗi. Bấm Phân tích lại. Nếu vẫn lỗi, mở câu đó và xem Chi tiết kỹ thuật.', detail }
      : { message: detail, detail: '' };
  }

  /**
   * Trạng thái mô hình nghe (GET /asr) → lời cho người học; đã có trên máy (hoặc chưa biết) thì ''.
   * Lần đầu tách phụ đề hay phân tích bài Nói, bộ máy tải mô hình về: phải nói trước và cho thấy đang tải tới đâu.
   */
  function asrText(a) {
    if (!a || a.ready) return '';
    if (a.downloading) return `Đang tải mô hình nghe về máy (chỉ lần đầu): ${a.done_mb}/${a.total_mb} MB. Cứ để Nhịp mở, xong sẽ tự làm tiếp.`;
    return `Lần đầu dùng, Nhịp tải mô hình nghe khoảng ${a.total_mb} MB về máy nên cần Internet. Từ lần sau không cần mạng.`;
  }

  /**
   * Lý do chưa chấm tự động một bài Speaking được ('' = chấm được). Bộ máy từ chối chấm khi còn câu
   * chưa phân tích xong (chưa ghi, đang chờ, lỗi): nêu rõ câu nào và cần làm gì.
   */
  function speakingGradeBlock(items, analysisMap = {}) {
    const statusOf = (it) => ((analysisMap && (analysisMap[it.q] || analysisMap[String(it.q)])) || {}).status || it.status || '';
    const list = (Array.isArray(items) ? items : []).filter((it) => it && statusOf(it) !== 'analyzed');
    if (!list.length) return '';
    const qs = (arr) => arr.map((it) => it.q).join(', ');
    const failed = list.filter((it) => statusOf(it) === 'failed');
    const missing = list.filter((it) => !it.has_audio && statusOf(it) !== 'failed');
    const waiting = list.filter((it) => !failed.includes(it) && !missing.includes(it));
    const parts = [];
    if (failed.length) parts.push(`câu ${qs(failed)} phân tích lỗi (mở câu đó, bấm Phân tích lại)`);
    if (waiting.length) parts.push(`câu ${qs(waiting)} đang chờ phân tích`);
    if (missing.length) parts.push(`câu ${qs(missing)} chưa có bản ghi`);
    // Bài bị ngắt giữa chừng: các câu đã ghi vẫn chấm được nếu nộp riêng phần đã nói (nút ở trang xem lại).
    const spoken = (Array.isArray(items) ? items : []).filter((it) => it && it.has_audio).length;
    const hint = missing.length && spoken ? ` Muốn chấm phần đã nói thì bấm "Nộp phần đã nói (${spoken} câu)".` : '';
    return `Chưa chấm tự động được: ${parts.join('; ')}. Chấm khi mọi câu đã phân tích xong.${hint}`;
  }

  const FLAG_LABELS = Object.freeze({
    duration_mismatch: 'Thời lượng lệch quá 0,2 s',
    overrun: 'Nói quá giờ',
    no_speech: 'Không nghe thấy tiếng nói',
    too_quiet: 'Tiếng quá nhỏ',
    clipping: 'Tiếng bị rè (quá to)',
    noisy: 'Nhiều tiếng ồn',
    capture_glitch: 'Bản ghi bị giật (trình duyệt rớt âm thanh)',
    beep_tail_trimmed: 'Đã cắt đuôi tiếng bíp',
    non_english_suspected: 'Có thể không nói tiếng Anh',
    possible_monotone: 'Giọng có thể đều đều',
    unheard_words: 'Có từ không nghe thấy trong bản ghi',
    timer_lag: 'Trình duyệt thu thiếu âm thanh (máy bận)',
    tab_hidden: 'Cửa sổ thi bị ẩn khi đang ghi',
  });

  const INFO_FLAGS = Object.freeze(new Set(['beep_tail_trimmed']));

  const PHONE_TIPS = Object.freeze({
    TH: 'Đặt đầu lưỡi giữa hai hàm răng rồi thổi hơi ra; đừng chặn hơi thành /t/.',
    DH: 'Như /θ/ nhưng rung dây thanh: đầu lưỡi giữa hai hàm răng, không đọc thành /d/ hay /z/.',
    S: 'Giữ tiếng xì /s/ rõ, nhất là ở cuối từ.',
    Z: 'Xì hơi và rung dây thanh; ở cuối từ đừng đọc thành /s/ hay bỏ đi.',
    SH: 'Tròn môi, lưỡi lùi về sau hơn /s/.',
    CH: 'Bắt đầu như /t/ rồi bật ra /ʃ/, môi hơi tròn.',
    JH: 'Như /tʃ/ nhưng rung dây thanh; không đọc thành /z/.',
    K: 'Bật /k/ rõ bằng cuống lưỡi, nhất là ở cuối từ; đừng thay bằng /t/ hay nuốt mất.',
    T: 'Đầu lưỡi chạm lợi trên rồi bật ra; ở cuối từ đừng nuốt mất.',
    D: 'Đầu lưỡi chạm lợi trên, rung dây thanh; ở cuối từ đừng bỏ.',
    NG: 'Cuống lưỡi chạm vòm mềm; không đổi thành /n/.',
    L: 'Đầu lưỡi chạm lợi trên; /l/ cuối từ đừng nuốt hay đọc thành /n/.',
    R: 'Cong lưỡi lên, không chạm vòm miệng; đừng đọc thành /z/ hay /l/.',
    V: 'Răng trên chạm nhẹ môi dưới, rung dây thanh; không đọc thành /b/ hay /j/.',
  });

  function countWords(text) {
    const s = String(text || '').trim();
    return s ? s.split(/\s+/).length : 0;
  }

  /** Chia phần bấm giờ Writing theo câu đã chọn; câu 1–5 giữ nhịp 96 giây/tranh (8 phút cho 5 tranh). */
  function writingSectionsFor(qs) {
    const pickedSet = new Set(Array.isArray(qs) ? qs.map(Number) : [1, 2, 3, 4, 5, 6, 7, 8]);
    return WRITING_SECTIONS
      .map((sec) => {
        const picked = sec.qs.filter((q) => pickedSet.has(q));
        const seconds = sec.part === 1
          ? Math.round((sec.seconds / sec.qs.length) * picked.length)
          : sec.seconds;
        return { qs: picked, seconds, part: sec.part };
      })
      .filter((sec) => sec.qs.length > 0);
  }

  /**
   * Tính kế hoạch đếm ngược khi đồng hồ bắt đầu ngay trong video đề (giống countdown_plan ở exams/timing.py).
   * Trả về { segment, shownS, topupS, cutAt } hoặc null nếu mark không thuộc đoạn nào.
   */
  function countdownPlan(play, mark, targetS) {
    const m = Number(mark);
    const t = Number(targetS);
    if (!Array.isArray(play) || mark == null || mark === '' || !Number.isFinite(m) || !Number.isFinite(t) || !(t > 0)) {
      return null;
    }
    for (let i = 0; i < play.length; i++) {
      const seg = play[i];
      if (!Array.isArray(seg) || seg.length < 2) continue;
      const start = Number(seg[0]);
      const end = Number(seg[1]);
      if (m >= start - 1e-6 && m < end) {
        const shown = end - m;
        if (shown > t) {
          return { segment: i, shownS: t, topupS: 0, cutAt: Math.round((m + t) * 100) / 100 };
        }
        return { segment: i, shownS: Math.round(shown * 100) / 100, topupS: Math.round((t - shown) * 100) / 100, cutAt: null };
      }
    }
    return null;
  }

  /** Đọc tham số danh sách câu (?q=1,3,5) trong tập allowed; trả null nếu rỗng hoặc bằng cả đề. */
  function parseQuestionsParam(raw, allowed) {
    const valid = Array.isArray(allowed) ? allowed.map(Number).filter(Number.isInteger) : [];
    if (!valid.length || raw == null || String(raw).trim() === '') return null;
    const allowSet = new Set(valid);
    const seen = new Set();
    const out = [];
    for (const part of String(raw).split(',')) {
      const n = Number(part.trim());
      if (Number.isInteger(n) && allowSet.has(n) && !seen.has(n)) {
        seen.add(n);
        out.push(n);
      }
    }
    if (!out.length) return null;
    out.sort((a, b) => a - b);
    if (out.length === allowSet.size) return null;
    return out;
  }

  function formatTimer(seconds) {
    const s = Math.max(0, Math.ceil(Number(seconds) || 0));
    const m = Math.floor(s / 60);
    return `${pad2(m)}:${pad2(s % 60)}`;
  }

  function formatDuration(total) {
    const s = Math.max(0, Math.round(Number(total) || 0));
    const m = Math.floor(s / 60);
    if (!m) return `${s} giây`;
    const rem = s % 60;
    return rem ? `${m} phút ${rem} giây` : `${m} phút`;
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    // Một kiểu cho cả Nhịp: dd/mm/yyyy hh:mm (năm đủ 4 chữ số, giờ 24 giờ), không dùng dateStyle vì nó ra "26/12/26" hay "26 thg 12, 2026"
    const p2 = (n) => String(n).padStart(2, '0');
    return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  }

  const WORD_CHAR = /[\p{L}\p{N}_]/u;

  /** Chỗ [at, at+len) có đứng riêng thành từ không (hai bên không dính chữ/số). */
  function isWholeWord(src, at, len, quote) {
    const first = quote.charAt(0);
    const last = quote.charAt(quote.length - 1);
    if (WORD_CHAR.test(first) && at > 0 && WORD_CHAR.test(src.charAt(at - 1))) return false;
    if (WORD_CHAR.test(last) && at + len < src.length && WORD_CHAR.test(src.charAt(at + len))) return false;
    return true;
  }

  /**
   * Tìm chỗ trống đầu tiên của cụm trích: đúng hoa thường và nguyên từ trước,
   * rồi không phân biệt hoa thường, rồi mới chấp nhận nằm trong từ khác.
   * So sánh theo từng đoạn cùng độ dài trong bài gốc để chỗ tìm được luôn đúng với chuỗi gốc
   * (toLowerCase cả bài có thể đổi độ dài, ví dụ "İ").
   */
  function findFreeSpot(src, quote, taken) {
    const len = quote.length;
    const lower = quote.toLowerCase();
    const free = (at) => !taken.some((r) => at < r.end && at + len > r.start);
    const splitsPair = (at) => /[\uDC00-\uDFFF]/.test(src.charAt(at)) && /[\uD800-\uDBFF]/.test(src.charAt(at - 1));
    const exact = [];
    const loose = [];
    for (let at = 0; at + len <= src.length; at += 1) {
      if (splitsPair(at) || !free(at)) continue;
      const piece = src.slice(at, at + len);
      if (piece === quote) exact.push(at);
      else if (piece.toLowerCase() === lower) loose.push(at);
    }
    const whole = (at) => isWholeWord(src, at, len, quote);
    for (const list of [exact.filter(whole), loose.filter(whole), exact, loose]) {
      if (list.length) return list[0];
    }
    return -1;
  }

  const APOSTROPHES = /[\u2018\u2019\u02bc'`\u00b4]/g;
  const QUOTE_GAP = /\s*(?:\u2026|\.{3,})\s*/;
  const WORD_RUN = /[\p{L}\p{N}_]+(?:[\u2018\u2019\u02bc'`\u00b4][\p{L}\p{N}_]+)*/gu;

  /** Dạng so sánh của một chữ: bỏ dấu nháy (don't = dont), gộp dạng viết khác (NFKC). */
  function wordForm(w, sensitive) {
    const t = w.replace(APOSTROPHES, '').normalize('NFKC');
    return sensitive ? t : t.toLowerCase();
  }

  /** Các chữ của bài kèm vị trí; dấu câu, xuống dòng và khoảng trắng không tính (giống quote_errors của engine). */
  function wordTokens(src) {
    const out = [];
    for (const m of src.matchAll(WORD_RUN)) out.push({ start: m.index, end: m.index + m[0].length, raw: m[0] });
    return out;
  }

  /** Các đoạn của một trích dẫn (tách ở … hoặc ...), mỗi đoạn là chuỗi chữ đã bỏ khoảng trắng. */
  function quotePieces(quote) {
    return quote.split(QUOTE_GAP)
      .map((p) => (p.match(WORD_RUN) || []))
      .filter((ws) => ws.length)
      .map((ws) => ws.map((w) => w.replace(APOSTROPHES, '').normalize('NFKC')));
  }

  /** Tìm đoạn trong dãy chữ từ vị trí `from`: trả [chữ đầu, chữ cuối] đầu tiên còn trống, hoặc null. */
  function matchPiece(toks, forms, piece, from, sensitive, free) {
    const target = piece.map((w) => (sensitive ? w : w.toLowerCase())).join('');
    for (let i = from; i < toks.length; i += 1) {
      let acc = '';
      for (let j = i; j < toks.length; j += 1) {
        acc += forms[j];
        if (acc === target) {
          if (free(toks[i].start, toks[j].end)) return [i, j];
          break;
        }
        if (!target.startsWith(acc)) break;
      }
    }
    return null;
  }

  /** Chỗ của cả trích dẫn (nhiều đoạn nối bằng …): [bắt đầu, kết thúc] trong bài gốc, hoặc null. */
  function findQuoteSpan(toks, quote, taken, sensitive) {
    const pieces = quotePieces(quote);
    if (!pieces.length) return null;
    const forms = toks.map((t) => wordForm(t.raw, sensitive));
    const free = (a, b) => !taken.some((r) => a < r.end && b > r.start);
    let from = 0;
    for (;;) {
      const first = matchPiece(toks, forms, pieces[0], from, sensitive, free);
      if (!first) return null;
      let [, last] = first;
      let ok = true;
      for (let k = 1; k < pieces.length && ok; k += 1) {
        const next = matchPiece(toks, forms, pieces[k], last + 1, sensitive, free);
        if (next) [, last] = next; else ok = false;
      }
      if (ok) return [toks[first[0]].start, toks[last].end];
      from = first[0] + 1;
    }
  }

  /**
   * Tách bài viết thành các đoạn chữ thường và đoạn trích lỗi để tô sáng an toàn qua html`` (không dùng raw HTML).
   * Cách so trích dẫn giống engine (quote_errors): bỏ qua dấu câu, dấu nháy cong hay thẳng, xuống dòng; "…" cho bỏ chữ ở giữa.
   * Mỗi lỗi chiếm đúng một chỗ trống riêng (hai lỗi trích cùng cụm thì tô hai chỗ khác nhau);
   * hết chỗ thì lỗi đó không được tô (vẫn hiện trong danh sách lỗi). Ghép các đoạn lại luôn bằng bài gốc.
   */
  function highlightQuotes(text, issues) {
    const src = String(text || '');
    if (!src) return [];
    const ranges = [];
    const toks = wordTokens(src);
    for (const issue of Array.isArray(issues) ? issues : []) {
      const q = issue && typeof issue.quote === 'string' ? issue.quote : '';
      if (!q) continue;
      const meta = { problem: issue.problem || '', fix: issue.fix || '' };
      const span = findQuoteSpan(toks, q, ranges, true) || findQuoteSpan(toks, q, ranges, false);
      if (span) { ranges.push({ start: span[0], end: span[1], ...meta }); continue; }
      const at = findFreeSpot(src, q, ranges);
      if (at >= 0) ranges.push({ start: at, end: at + q.length, ...meta });
    }
    ranges.sort((a, b) => a.start - b.start);
    const out = [];
    let pos = 0;
    for (const r of ranges) {
      if (r.start > pos) out.push({ text: src.slice(pos, r.start), issue: null });
      out.push({ text: src.slice(r.start, r.end), issue: r });
      pos = r.end;
    }
    if (pos < src.length) out.push({ text: src.slice(pos), issue: null });
    return out;
  }

  /** Chuẩn hoá một bản ghi bài làm Speaking hoặc Writing về cấu trúc thống nhất cho màn Lịch sử. */
  function normalizeAttempt(raw, kind) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const k = (kind === 'writing' || r.mode === 'writing' || r.kind === 'writing' || r.exam_type === 'writing' || ('answered_count' in r && !('recorded_count' in r)))
      ? 'writing'
      : 'speaking';
    const isWriting = k === 'writing';
    const total = Number(r.item_count) || (isWriting ? 8 : 11);
    const doneCount = isWriting ? (Number(r.answered_count) || 0) : (Number(r.recorded_count) || 0);
    const fullTotal = isWriting ? 8 : 11;
    const norm = {
      ...r,
      id: String(r.id || ''),
      kind: k,
      mode: isWriting ? 'writing' : (r.mode || 'pack'),
      examId: String(r.exam_id || r.test_id || ''),
      examTitle: String(r.exam_title || r.test_id || r.exam_id || 'Không rõ tên đề'),
      itemCount: total,
      doneCount,
      practice: total < fullTotal,
      created_at: r.created_at || '',
      completed_at: r.completed_at || null,
      graded_at: r.graded_at || null,
    };
    norm.statusInfo = attemptStatus(norm);
    return norm;
  }

  const NO_MCP_TOOLS_NOTE = 'Nếu không thấy tool của toeic-speaking, dừng lại và nhắc tôi mở Cài đặt của Nhịp để kết nối.';

  function speakingGradePrompt(sessionId) {
    const id = String(sessionId || '');
    return [
      `Dùng MCP server toeic-speaking để chấm bài TOEIC Speaking có session_id = "${id}".`,
      `Việc đầu tiên: gọi tool get_grading_guide với kind = "speaking", session_id = "${id}", rồi làm đúng theo hướng dẫn nó trả về (quy tắc chấm, các bước; câu đã chấm thì giữ, chỉ chấm câu còn lại).`,
      'Các bước chính: get_session_overview → get_rubric (mỗi loại câu một lần) → get_item_evidence rồi submit_item_grade cho từng câu chưa chấm → submit_session_summary.',
      'Nếu một điểm bị từ chối, sửa đúng các lỗi được liệt kê rồi gửi lại.',
      'Nhận xét bằng tiếng Việt. Khoảng điểm 0–200 lấy nguyên văn từ submit_session_summary, không tự tính.',
      NO_MCP_TOOLS_NOTE,
    ].join('\n');
  }

  function writingGradePrompt(sessionId) {
    const id = String(sessionId || '');
    return [
      `Dùng MCP server toeic-speaking để chấm bài TOEIC Writing có session_id = "${id}".`,
      `Việc đầu tiên: gọi tool get_grading_guide với kind = "writing", session_id = "${id}", rồi làm đúng theo hướng dẫn nó trả về (quy tắc chấm, các bước; câu đã chấm thì giữ, chỉ chấm câu còn lại).`,
      'Các bước chính: get_writing_test → get_rubric cho write_sentence, respond_email, opinion_essay → submit_writing_grade cho từng câu chưa chấm → submit_writing_summary.',
      'Câu 1–5 tự xem tranh; mỗi issue có quote chép đúng nguyên văn chữ của tôi. Nếu một điểm bị từ chối, sửa đúng các lỗi được liệt kê rồi gửi lại.',
      'Nhận xét bằng tiếng Việt. Khoảng điểm 0–200 lấy nguyên văn từ submit_writing_summary, không tự tính.',
      NO_MCP_TOOLS_NOTE,
    ].join('\n');
  }

  function checkMcpPrompt() {
    return [
      'Dùng MCP server toeic-speaking: gọi list_sessions và list_writing_sessions rồi cho tôi xem 3 bài gần nhất của mỗi loại.',
      NO_MCP_TOOLS_NOTE,
    ].join('\n');
  }

  function swTodayISO() {
    if (TA.util && typeof TA.util.todayISO === 'function') return TA.util.todayISO();
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function swAddDays(iso, n) {
    if (TA.util && typeof TA.util.addDays === 'function') return TA.util.addDays(iso, n);
    if (!isValidISODate(iso)) return '';
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + n));
    return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
  }

  function swDiffDays(a, b) {
    if (TA.util && typeof TA.util.diffDays === 'function') return TA.util.diffDays(a, b);
    if (!isValidISODate(a) || !isValidISODate(b)) return null;
    const [ya, ma, da] = a.split('-').map(Number);
    const [yb, mb, db] = b.split('-').map(Number);
    return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
  }

  function extractScoreInfo(attempt) {
    if (!attempt || typeof attempt !== 'object') return null;
    const kind = attempt.kind === 'writing' ? 'writing' : 'speaking';
    const sObj = (attempt.summary && attempt.summary.score && typeof attempt.summary.score === 'object')
      ? attempt.summary.score
      : (attempt.summary && typeof attempt.summary === 'object' ? attempt.summary : attempt);

    let range = sObj.scaled_range ?? sObj.range ?? attempt.scaled_range ?? attempt.range ?? null;
    if (!Array.isArray(range) || range.length < 2) {
      const lo = sObj.scaled_low ?? attempt.scaled_low;
      const hi = sObj.scaled_high ?? attempt.scaled_high;
      if (typeof lo === 'number' && Number.isFinite(lo) && typeof hi === 'number' && Number.isFinite(hi)) {
        range = [lo, hi];
      } else {
        range = null;
      }
    }

    const rawTotal = sObj.raw_total ?? sObj.rawTotal ?? attempt.raw_total ?? attempt.rawTotal ?? null;
    const rawMax = sObj.raw_max ?? sObj.rawMax ?? attempt.raw_max ?? attempt.rawMax ?? RAW_MAX[kind];
    let est = null;
    // Bài luyện lẻ (ít câu hơn đề đủ) chỉ có điểm thô: quy ra 0–200 sẽ nói quá lên (bộ máy cũng không quy).
    if (!range && !attempt.practice && typeof rawTotal === 'number' && Number.isFinite(rawTotal)) {
      est = estimateScore(rawTotal, kind);
      if (est) range = est.range;
    }

    const formatted = formatScoreRange(
      {
        scaled_range: range,
        ets_levels: sObj.ets_levels ?? sObj.etsLevels ?? attempt.ets_levels ?? attempt.etsLevels ?? (est ? est.etsLevels : undefined),
        raw_total: rawTotal,
        raw_max: rawMax,
      },
      { kind }
    );

    let midpoint = null;
    if (Array.isArray(range) && range.length >= 2 && Number.isFinite(Number(range[0])) && Number.isFinite(Number(range[1]))) {
      range = [Number(range[0]), Number(range[1])];
      midpoint = Math.round((range[0] + range[1]) / 2);
    } else {
      range = null;
      if (est) midpoint = est.midpoint;
    }

    return {
      midpoint,
      range,
      rangeText: formatted.range || (formatted.text !== '—' ? formatted.text : ''),
      levels: formatted.levels || '',
    };
  }

  /**
   * Tổng hợp lịch sử bài làm Nói & Viết trong cửa sổ `days` ngày gần nhất (mặc định 7 ngày).
   */
  const ACTIVITY_WINDOW = 120; // ngày: đủ cho chuỗi ngày và bản đồ nhiệt gần đây

  /**
   * Phút ước lượng cho một bài Nói hoặc Viết đã làm, theo số câu đã làm (bản tóm tắt không có thời gian thật).
   * Theo giờ thi thật: Speaking 11 câu khoảng 20 phút (~1,8 phút một câu), Writing 8 câu khoảng 60 phút (~7,5 phút một câu).
   * Bài làm ít câu thì ít phút, bài đủ đề không vượt giờ thi.
   */
  const MIN_PER_ANSWER = Object.freeze({ speaking: 1.8, writing: 7.5 });
  /** Phiên chưa ghi âm / chưa viết câu nào: có số đếm và số đó bằng 0. Bản ghi cũ không có số đếm thì không coi là trống. */
  function isEmptyAttempt(a) {
    const field = a && a.kind === 'writing' ? 'answered_count' : 'recorded_count';
    return Boolean(a) && a[field] !== undefined && a[field] !== null && !(Number(a[field]) > 0);
  }
  function estimateMinutes(a) {
    const writing = Boolean(a && a.kind === 'writing');
    const per = MIN_PER_ANSWER[writing ? 'writing' : 'speaking'];
    const known = a && a.doneCount > 0 ? a.doneCount : (Number(a && a.itemCount) || 0);
    return Math.min(known * per, per * (writing ? 8 : 11));
  }

  function summarizeAttempts(attempts, { days = 7, today = swTodayISO() } = {}) {
    const winDays = Math.max(1, Number(days) || 7);
    const refToday = isValidISODate(today) ? today : swTodayISO();
    const start = swAddDays(refToday, -(winDays - 1));
    const inWin = (d) => Boolean(d && start && d >= start && d <= refToday);
    const actStart = swAddDays(refToday, -(Math.max(winDays, ACTIVITY_WINDOW) - 1));

    const list = (Array.isArray(attempts) ? attempts : [])
      .filter((x) => x && typeof x === 'object')
      .map((x) => (x.statusInfo && x.kind ? x : normalizeAttempt(x, x.kind)))
      .sort(compareItemsDesc);

    const summarizeKind = (kind) => {
      const items = list.filter((a) => a.kind === kind);
      const gradedItems = items.filter((a) => a.statusInfo.id === 'graded');
      const pendingItems = items.filter((a) => a.statusInfo.id === 'pending_grade' || a.statusInfo.id === 'analyzing');
      // Phiên vừa mở mà chưa ghi âm hay viết câu nào không phải một bài đã làm: không đếm (giống activityDays)
      const recentDone = items.filter((a) => !isEmptyAttempt(a) && inWin(extractDay(a)));
      const recent7d = recentDone.length;
      const recentMin = Math.round(recentDone.reduce((sum, a) => sum + estimateMinutes(a), 0));

      // Điểm gần nhất chỉ lấy từ đề đủ: bài luyện lẻ mới hơn không đè điểm đề đủ.
      const latestItem = gradedItems.find((a) => !a.practice) || null;
      let latest = null;
      if (latestItem) {
        const sc = extractScoreInfo(latestItem);
        latest = {
          id: latestItem.id,
          examTitle: latestItem.examTitle,
          date: extractDay(latestItem) || '',
          midpoint: sc ? sc.midpoint : null,
          range: sc ? sc.range : null,
          rangeText: sc ? sc.rangeText : '',
          levels: sc ? sc.levels : '',
        };
      }

      const anyItem = items[0] || null;
      const anyDate = anyItem ? extractDay(anyItem) : '';
      const latestAny = anyItem
        ? { id: anyItem.id, examTitle: anyItem.examTitle, date: anyDate || '', status: anyItem.statusInfo.id }
        : null;
      const daysSinceLast = latestAny && latestAny.date ? swDiffDays(latestAny.date, refToday) : null;

      return {
        total: items.length,
        graded: gradedItems.length,
        pending: pendingItems.length,
        recent7d,
        recentMin,
        latest,
        latestAny,
        daysSinceLast,
      };
    };

    const speaking = summarizeKind('speaking');
    const writing = summarizeKind('writing');
    const recentList = list.filter((a) => !isEmptyAttempt(a) && inWin(extractDay(a)));
    const recentItems = recentList.slice(0, 5).map((a) => ({
      id: a.id,
      kind: a.kind,
      examTitle: a.examTitle,
      date: extractDay(a) || '',
      status: a.statusInfo.id,
      statusLabel: a.statusInfo.label,
      score: a.statusInfo.id === 'graded' ? extractScoreInfo(a) : null,
    }));

    return {
      available: true,
      speaking,
      writing,
      totalAttempts: list.length,
      graded7d: recentList.filter((a) => a.statusInfo.id === 'graded').length,
      recent7dCount: recentList.length,
      recentItems,
      recentDays: [...new Set(recentList.map((a) => extractDay(a)).filter(Boolean))], // tổng kết tuần đếm mọi ngày, không chỉ 5 lượt
      // Mọi ngày có làm Nói & Viết (kể cả bài luyện lẻ; bỏ phiên vừa mở chưa ghi âm/viết câu nào) trong ACTIVITY_WINDOW ngày: cho chuỗi ngày và ngày có học.
      // Tách khỏi recentDays vì tổng kết tuần chỉ nhìn 7 ngày.
      activityDays: [...new Set(list.filter((a) => a.doneCount > 0).map((a) => extractDay(a)).filter((d) => d && d >= actStart && d <= refToday))],
    };
  }

  function unavailableSummary(reason) {
    return {
      available: false,
      reason,
      speaking: null,
      writing: null,
      totalAttempts: 0,
      graded7d: 0,
      recent7dCount: 0,
      recentItems: [],
    };
  }

  /**
   * Tải và tổng hợp tóm tắt Nói & Viết từ bộ máy nền (không throw, 0 gọi mạng khi offline).
   */
  let lastSummary = null; // bản tóm tắt tải được gần nhất (chỉ trong bộ nhớ)

  const ACTIVITY_KEY = 'nhip.sw.activityDays';

  function readSavedDays() {
    try {
      const v = JSON.parse(window.localStorage.getItem(ACTIVITY_KEY) || '[]');
      return Array.isArray(v) ? v.filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) : [];
    } catch { return []; }
  }

  function saveDays(days) {
    try { window.localStorage.setItem(ACTIVITY_KEY, JSON.stringify(days)); } catch { /* đầy bộ nhớ hoặc bị chặn: bỏ qua */ }
  }

  /**
   * Ngày có làm Nói & Viết theo bản tóm tắt tải gần nhất. Chưa tải được (vừa mở trang, bộ máy tắt, file://)
   * thì dùng ngày đã lưu lần trước, để chuỗi ngày không tụt rồi nhảy lại.
   */
  function activityDays() {
    if (lastSummary && Array.isArray(lastSummary.activityDays)) return lastSummary.activityDays.slice();
    return readSavedDays();
  }

  async function fetchSummary({ days = 7, today } = {}) {
    const isEnabled = Boolean(
      TA.sw &&
      TA.sw.api &&
      typeof TA.sw.api.get === 'function' &&
      (TA.sw.enabled || TA.sw.api.enabled)
    );
    if (!isEnabled) return unavailableSummary('offline');

    try {
      // Kiểm /api/sw-status trước (HTTP 200) để không phát sinh 503 ở console khi bộ máy chưa chạy
      if (typeof TA.sw.status === 'function') {
        const st = await TA.sw.status();
        if (!st || st.state !== 'ready') return unavailableSummary((st && st.state) || 'engine');
      }
      const [speakingRaw, writingRaw] = await Promise.all([
        TA.sw.api.get('/sessions'),
        TA.sw.api.get('/writing/sessions'),
      ]);
      const all = [
        ...(Array.isArray(speakingRaw) ? speakingRaw : []).map((r) => normalizeAttempt(r, 'speaking')),
        ...(Array.isArray(writingRaw) ? writingRaw : []).map((r) => normalizeAttempt(r, 'writing')),
      ].sort(compareItemsDesc);

      // Bổ sung summary cho bài đã chấm mới nhất của mỗi kỹ năng nếu endpoint danh sách chưa trả kèm
      const latestSp = all.find((a) => a.kind === 'speaking' && !a.practice && a.statusInfo.id === 'graded' && !extractScoreInfo(a)?.range && extractScoreInfo(a)?.midpoint == null);
      const latestWr = all.find((a) => a.kind === 'writing' && !a.practice && a.statusInfo.id === 'graded' && !extractScoreInfo(a)?.range && extractScoreInfo(a)?.midpoint == null);
      const detailJobs = [];
      if (latestSp && latestSp.id) {
        detailJobs.push(
          TA.sw.api.get(`/sessions/${encodeURIComponent(latestSp.id)}/grades`)
            .then((gr) => { if (gr && gr.summary) latestSp.summary = gr.summary; })
            .catch(() => null)
        );
      }
      if (latestWr && latestWr.id) {
        detailJobs.push(
          TA.sw.api.get(`/writing/sessions/${encodeURIComponent(latestWr.id)}`)
            .then((det) => { if (det && det.summary) latestWr.summary = det.summary; })
            .catch(() => null)
        );
      }
      if (detailJobs.length) await Promise.all(detailJobs);

      lastSummary = summarizeAttempts(all, { days, today });
      saveDays(lastSummary.activityDays);
      return lastSummary;
    } catch {
      return unavailableSummary('engine');
    }
  }

  /** Thời gian (ms) để tự đọc một đoạn tiếng Anh khi máy không có giọng đọc: khoảng 150 từ/phút, 2,5 đến 60 giây. */
  function readAloneMs(text) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
    return Math.max(2500, Math.min(60000, words * 400 + 1000));
  }

  /** Hệ điều hành đang mở trang: 'mac' | 'win' | 'other'. */
  function osName(ua = (typeof navigator !== 'undefined' && navigator && navigator.userAgent) || '') {
    if (/Macintosh|Mac OS X/.test(ua)) return 'mac';
    if (/Windows/.test(ua)) return 'win';
    return 'other';
  }

  // Tệp cài bộ máy và lệnh tương ứng. Trình cài của Nhịp: uv bản ghim, kiểm SHA-256, không chạy script tải từ mạng (F-02).
  const ENGINE_INSTALL = Object.freeze({
    win: Object.freeze({ file: 'Cai-dat-Noi-Viet.cmd', cmd: '.\\Cai-dat-Noi-Viet.cmd --yes' }),
    mac: Object.freeze({ file: 'Cai-dat-Noi-Viet.command', cmd: 'bash ~/Nhip/Cai-dat-Noi-Viet.command' }),
  });

  /** Lời nhắn thường kèm lời báo "chưa cài bộ máy": cách cài theo máy đang dùng. Chuỗi rỗng nếu lỗi khác. */
  function engineInstallHint(message, os = osName()) {
    if (!/Chưa cài bộ máy/.test(String(message || ''))) return '';
    if (/Cài bằng /.test(String(message))) return '';   // lời báo đã kèm cách cài: không in lần hai
    const files = os === 'other' ? `${ENGINE_INSTALL.win.file} (Windows) hoặc ${ENGINE_INSTALL.mac.file} (macOS)` : ENGINE_INSTALL[os].file;
    return `Cài bằng ${files} trong thư mục Nhịp, rồi mở lại.`;
  }

  /** Điểm một câu từ bản chấm: g.score; không có thì điểm holistic; không có nữa thì tổng các tiêu chí (câu 1–2: tối đa 3 + 3). */
  function questionScore(g) {
    if (!g || typeof g !== 'object') return null;
    if (typeof g.score === 'number' && Number.isFinite(g.score)) return g.score;
    const sc = (Array.isArray(g.scores) ? g.scores : []).filter((s) => s && typeof s.score === 'number' && Number.isFinite(s.score));
    const hol = sc.find((s) => s.criterion === 'holistic');
    if (hol) return hol.score;
    return sc.length ? sc.reduce((t, s) => t + s.score, 0) : null; // câu 1–2: phát âm + ngữ điệu, tối đa 3 + 3
  }

  /**
   * Tổng quan Nói & Viết theo dạng câu (TASKS) và theo thời gian, từ các lượt đã chấm (tab Bài đã làm).
   * attempts: đã normalize; grades: Map `${kind}:${id}` → { [số câu]: bản chấm }; scores: Map cùng khoá → summary.score.
   * → { graded: số lượt đã chấm,
   *     tasks: [{ id, kind, label, qRange, maxScore, n (câu đã chấm), runs (lượt có dạng này), avg (điểm TB một câu),
   *               pct (avg / maxScore, %), trend: [{ pct, day }] ≤ 12 lượt cũ → mới, last, prev: { pct, avg, day } | null }],
   *     timeline: { speaking: [{ day, mid, title }], writing: [...] } điểm quy đổi 0–200, cũ → mới }
   */
  function attemptsOverview(attempts, grades, scores) {
    const graded = (Array.isArray(attempts) ? attempts : [])
      .filter((a) => a && a.statusInfo && a.statusInfo.id === 'graded')
      .slice()
      .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
    const acc = TASKS.map((t) => ({ t, n: 0, sum: 0, list: [] }));
    const timeline = { speaking: [], writing: [] };
    for (const a of graded) {
      const key = `${a.kind}:${a.id}`;
      const day = extractDay(a) || '';
      const g = grades && typeof grades.get === 'function' ? grades.get(key) : null;
      if (g && typeof g === 'object') {
        for (const x of acc) {
          if (x.t.kind !== a.kind) continue;
          const vals = x.t.questions.map((q) => questionScore(g[q])).filter((v) => v != null);
          if (!vals.length) continue;
          const sum = vals.reduce((s, v) => s + v, 0);
          x.n += vals.length;
          x.sum += sum;
          const avg = sum / vals.length;
          x.list.push({ pct: Math.round((avg / x.t.maxScore) * 100), avg: Math.round(avg * 10) / 10, day });
        }
      }
      const sc = scores && typeof scores.get === 'function' ? scores.get(key) : null;
      const info = sc && !a.practice ? extractScoreInfo({ kind: a.kind, summary: { score: sc } }) : null; // bài luyện lẻ không có điểm 0–200
      if (info && info.midpoint != null) timeline[a.kind === 'writing' ? 'writing' : 'speaking'].push({ day, mid: info.midpoint, title: a.examTitle });
    }
    const tasks = acc.map((x) => ({
      id: x.t.id, kind: x.t.kind, label: x.t.label, qRange: x.t.qRange, maxScore: x.t.maxScore,
      n: x.n, runs: x.list.length,
      avg: x.n ? Math.round((x.sum / x.n) * 10) / 10 : null,
      pct: x.n ? Math.round((x.sum / x.n / x.t.maxScore) * 100) : null,
      trend: x.list.slice(-12).map((r) => ({ pct: r.pct, day: r.day })),
      last: x.list.length ? x.list[x.list.length - 1] : null,
      prev: x.list.length > 1 ? x.list[x.list.length - 2] : null,
    }));
    return { graded: graded.length, tasks, timeline };
  }

  TA.sw = Object.assign(TA.sw || {}, {
    questionScore,
    attemptsOverview,
    readAloneMs,
    osName,
    ENGINE_INSTALL,
    engineInstallHint,
    ETS_LEVELS,
    RAW_MAX,
    TASKS,
    WRITING_SECTIONS,
    CRITERION_LABELS,
    CONFIDENCE_LABELS,
    ANALYSIS_LABELS,
    analysisErrorInfo, asrText,
    speakingGradeBlock,
    FLAG_LABELS,
    INFO_FLAGS,
    PHONE_TIPS,
    etsLevel,
    etsLevelRange,
    estimateScore,
    formatScoreRange,
    attemptStatus,
    endSentence,
    fluencyLines,
    modelAnswerInfo,
    groupAttemptsByDay,
    taskInfo,
    taskLabel,
    taskForQuestion,
    countWords,
    writingSectionsFor,
    countdownPlan,
    parseQuestionsParam,
    formatTimer,
    formatDuration,
    formatDateTime,
    highlightQuotes,
    normalizeAttempt,
    extractScoreInfo,
    summarizeAttempts,
    activityDays,
    fetchSummary,
    speakingGradePrompt,
    writingGradePrompt,
    checkMcpPrompt,
  });
})(window.TA);
