/**
 * Siêu dữ liệu đề TOEIC Listening & Reading (ETS, 2022 — Examinee Handbook).
 * 200 câu: Listening 100 câu (~45 phút), Reading 100 câu (75 phút).
 * Mỗi phần 5–495 điểm, bước 5; tổng 10–990.
 */
(function (TA) {
  'use strict';

  const PARTS = [
    { id: 1, sec: 'L', name: 'Mô tả tranh', en: 'Photographs', q: 6 },
    { id: 2, sec: 'L', name: 'Hỏi – đáp', en: 'Question–Response', q: 25 },
    { id: 3, sec: 'L', name: 'Hội thoại', en: 'Conversations', q: 39 },
    { id: 4, sec: 'L', name: 'Bài nói ngắn', en: 'Talks', q: 30 },
    { id: 5, sec: 'R', name: 'Hoàn thành câu', en: 'Incomplete Sentences', q: 30 },
    { id: 6, sec: 'R', name: 'Hoàn thành đoạn văn', en: 'Text Completion', q: 16 },
    { id: 7, sec: 'R', name: 'Đọc hiểu', en: 'Reading Comprehension', q: 54 },
  ];

  const SECTIONS = {
    L: { id: 'L', name: 'Listening', vi: 'Nghe', minutes: 45, questions: 100 },
    R: { id: 'R', name: 'Reading', vi: 'Đọc', minutes: 75, questions: 100 },
  };

  const SCORE = { sectionMin: 5, sectionMax: 495, totalMin: 10, totalMax: 990, step: 5 };

  /** Phạm vi bài tập: Part 1–7 hoặc nhóm */
  const SCOPES = [
    ...PARTS.map((p) => ({ id: String(p.id), label: `Part ${p.id} · ${p.name}`, sec: p.sec })),
    { id: 'L', label: 'Listening tổng hợp', sec: 'L' },
    { id: 'R', label: 'Reading tổng hợp', sec: 'R' },
    { id: 'mix', label: 'Trộn nhiều Part', sec: 'X' },
    { id: 'full', label: 'Đề đầy đủ (L+R)', sec: 'X' },
  ];

  const EXERCISE_KINDS = [
    { id: 'homework', label: 'Bài tập về nhà' },
    { id: 'class', label: 'Luyện trên lớp' },
    { id: 'self', label: 'Tự luyện' },
    { id: 'mock', label: 'Đề thi thử' },
  ];

  /** Phân loại lỗi — dùng cho sổ lỗi sai (Metcalfe, 2017: học từ lỗi cần phản hồi sửa sai). */
  const ERROR_TYPES = [
    { id: 'vocab', label: 'Từ vựng', hint: 'Không biết hoặc nhầm nghĩa từ' },
    { id: 'grammar', label: 'Ngữ pháp', hint: 'Từ loại, thì, cấu trúc câu' },
    { id: 'listening', label: 'Nghe nhầm', hint: 'Âm nối, giọng đọc, tốc độ' },
    { id: 'trap', label: 'Mắc bẫy', hint: 'Đáp án gây nhiễu, từ đồng âm, diễn đạt lại' },
    { id: 'reading', label: 'Đọc hiểu', hint: 'Không định vị được thông tin, suy luận sai' },
    { id: 'time', label: 'Thiếu thời gian', hint: 'Phải đoán vì hết giờ' },
    { id: 'careless', label: 'Bất cẩn', hint: 'Biết nhưng chọn nhầm' },
  ];

  const POS = [
    { id: 'n', label: 'n.', full: 'danh từ' },
    { id: 'v', label: 'v.', full: 'động từ' },
    { id: 'adj', label: 'adj.', full: 'tính từ' },
    { id: 'adv', label: 'adv.', full: 'trạng từ' },
    { id: 'prep', label: 'prep.', full: 'giới từ' },
    { id: 'conj', label: 'conj.', full: 'liên từ' },
    { id: 'phr', label: 'phr.', full: 'cụm từ' },
  ];

  const SESSION_STATUS = [
    { id: 'planned', label: 'Sắp học', chip: 'chip--outline' },
    { id: 'done', label: 'Đã học', chip: 'chip--accent' },
    { id: 'missed', label: 'Vắng', chip: 'chip--warn' },
    { id: 'off', label: 'Nghỉ', chip: '' },
  ];

  const part = (id) => PARTS.find((p) => p.id === Number(id));
  const scope = (id) => SCOPES.find((s) => s.id === String(id));
  const kind = (id) => EXERCISE_KINDS.find((k) => k.id === id);
  const errorType = (id) => ERROR_TYPES.find((e) => e.id === id);
  const pos = (id) => POS.find((p) => p.id === id);
  const sessionStatus = (id) => SESSION_STATUS.find((s) => s.id === id) || SESSION_STATUS[0];

  /** Nhãn ngắn cho chip: "P5", "L", "Full"… kèm lớp màu theo phần thi */
  function scopeChip(id) {
    const s = scope(id);
    if (!s) return { text: '—', cls: 'part--X' };
    const text = /^\d$/.test(s.id) ? `P${s.id}` : s.id === 'full' ? 'Full' : s.id === 'mix' ? 'Mix' : s.id;
    return { text, cls: `part--${s.sec}`, title: s.label };
  }

  /** Loại lỗi mặc định theo phạm vi bài: Part 1–4/L → nghe nhầm, Part 7 → đọc hiểu, còn lại → ngữ pháp. */
  function defaultErrorType(scopeId) {
    const s = String(scopeId ?? '');
    return /^([1-4]|L)$/.test(s) ? 'listening' : s === '7' ? 'reading' : 'grammar';
  }

  function validSectionScore(v) {
    return Number.isFinite(v) && v >= SCORE.sectionMin && v <= SCORE.sectionMax && v % SCORE.step === 0;
  }

  // ---------- Số câu → Part, Part → phần thi (đề 200 câu chuẩn) ----------
  // Câu 1–6 Part 1, 7–31 Part 2, 32–70 Part 3, 71–100 Part 4, 101–130 Part 5, 131–146 Part 6, 147–200 Part 7
  const PART_STARTS = [[147, '7'], [131, '6'], [101, '5'], [71, '4'], [32, '3'], [7, '2'], [1, '1']];

  /** Part ('1'…'7') của câu số `no` trong đề 200 câu; ngoài 1–200 hoặc không phải số nguyên thì null. */
  function partOfNo(no) {
    const n = Number(no);
    if (!Number.isInteger(n) || n < 1 || n > 200) return null;
    return PART_STARTS.find(([start]) => n >= start)[1];
  }

  /** Phần thi của một Part: 'L' (Part 1–4) hoặc 'R' (Part 5–7); Part không có thì null. */
  function sectionOfPart(id) {
    const p = part(id);
    return p ? p.sec : null;
  }

  // ---------- Điểm quy đổi ƯỚC TÍNH (thi thử trên máy) ----------
  /*
   * ETS không công bố bảng quy đổi của từng đề ("the conversion table that is unique to each test form is not released",
   * Score User Guide) và không trừ điểm câu sai; mọi bảng đang lưu hành đều là ước tính, lệch nhau vài chục điểm
   * (docs/ADR-005-tu-dien-chep-chinh-ta-de-thi.md §3.1). Bảng mặc định dựng từ các mốc theo số câu đúng 0, 5, 10, …, 100
   * của pltmax/cte: https://github.com/pltmax/cte/blob/main/frontend/src/lib/toeic-scoring.ts
   * Giữa hai mốc nội suy tuyến tính, làm tròn tới bội số 5 gần nhất (điểm TOEIC luôn là bội số 5, nên mốc 483 thành 485),
   * giới hạn 5–495. Nơi hiện điểm này luôn ghi "ước tính" kèm tên bảng; người học tắt được trong Cài đặt → Thi thử.
   */
  const SCALE_ANCHORS = {
    listening: [5, 20, 45, 70, 95, 120, 150, 180, 210, 240, 270, 300, 325, 350, 375, 400, 425, 450, 470, 485, 495],
    reading: [5, 20, 40, 65, 90, 115, 145, 175, 205, 235, 265, 295, 320, 350, 380, 410, 435, 455, 470, 483, 495],
  };

  /** 101 giá trị (số câu đúng 0…100) từ 21 mốc cách nhau 5 câu. */
  function scaleFromAnchors(anchors) {
    const out = [];
    for (let raw = 0; raw <= 100; raw++) {
      const k = Math.min(Math.floor(raw / 5), anchors.length - 2);
      const v = anchors[k] + ((anchors[k + 1] - anchors[k]) * (raw - k * 5)) / 5;
      out.push(Math.min(SCORE.sectionMax, Math.max(SCORE.sectionMin, Math.round(v / SCORE.step) * SCORE.step)));
    }
    return Object.freeze(out);
  }

  const SCALE_TABLES = Object.freeze({
    'pltmax-2024': Object.freeze({
      label: 'Bảng pltmax/cte (ước tính)',
      source: 'https://github.com/pltmax/cte/blob/main/frontend/src/lib/toeic-scoring.ts',
      listening: scaleFromAnchors(SCALE_ANCHORS.listening),
      reading: scaleFromAnchors(SCALE_ANCHORS.reading),
    }),
  });

  const sectionKey = (s) => (s === 'L' || s === 'listening' ? 'listening' : s === 'R' || s === 'reading' ? 'reading' : null);
  const scaleTable = (name) => (Object.prototype.hasOwnProperty.call(SCALE_TABLES, name) ? SCALE_TABLES[name] : null);

  /**
   * Điểm phần thi ƯỚC TÍNH (5–495) theo số câu đúng 0–100 của phần đó (section: 'L' | 'listening' | 'R' | 'reading').
   * Số câu ngoài 0–100 được đưa về biên; bảng hoặc phần thi không có, số câu không phải số → null.
   */
  function estimateScaled(section, raw, tableName = 'pltmax-2024') {
    const t = scaleTable(tableName);
    const key = sectionKey(section);
    const n = Number(raw);
    if (!t || !key || raw == null || raw === '' || !Number.isFinite(n)) return null;
    return t[key][Math.min(100, Math.max(0, Math.round(n)))];
  }

  /**
   * Ước tính cho phần thi có `total` câu đã chấm, đúng `correct` câu. Đề ngắn hơn 100 câu (đề mẫu, mini test) được quy
   * theo tỉ lệ ra thang 100 câu rồi tra bảng (`proportional: true`, độ chính xác thấp hơn, giao diện ghi rõ).
   * → { value, raw100, proportional } hoặc null (không có câu đã chấm, bảng không có).
   */
  function estimateSection(section, correct, total, tableName = 'pltmax-2024') {
    const n = Number(total), c = Number(correct) || 0;
    if (!Number.isFinite(n) || n <= 0) return null;
    const raw100 = n === 100 ? Math.min(100, Math.max(0, c)) : Math.round((Math.min(n, Math.max(0, c)) * 100) / n);
    const value = estimateScaled(section, raw100, tableName);
    return value == null ? null : { value, raw100, proportional: n !== 100 };
  }

  TA.toeic = {
    PARTS, SECTIONS, SCORE, SCOPES, EXERCISE_KINDS, ERROR_TYPES, POS, SESSION_STATUS, SCALE_TABLES,
    part, scope, kind, errorType, pos, sessionStatus, scopeChip, defaultErrorType, validSectionScore,
    partOfNo, sectionOfPart, estimateScaled, estimateSection,
  };
})(window.TA);
