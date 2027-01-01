/**
 * Máy trạng thái thuần của phòng thi thử (#/exam/:id), lưu trong `exercise.examRun`.
 * Hàm chuyển nhận run cũ và trả run mới (không mutate); chỉ `finish` và `rescore` sửa `state`.
 */
(function (TA) {
  'use strict';

  const U = TA.util;
  const T = TA.toeic;
  const LETTERS = ['A', 'B', 'C', 'D'];
  const READING_MINUTES = 75;               // ETS: phần Reading 75 phút; Listening theo băng (~45 phút)
  const GAP = { 1: 5, 2: 5, 3: 8, 4: 8 };   // giây nghỉ sau mỗi câu (Part 3–4: mỗi câu hỏi của đoạn), như băng ETS
  // Phút chuẩn khi luyện một Part hoặc một cụm. Nghe cộng đủ 45 phút (độ dài băng từng Part, gồm hướng dẫn và khoảng nghỉ).
  // Đọc cộng đủ 75 phút, chia theo số câu rồi chỉnh để các Part khớp đúng 75: 30 câu → 23, 16 câu → 12, 54 câu → 40.
  const PART_MIN = { 1: 5, 2: 10, 3: 17, 4: 13, 5: 23, 6: 12, 7: 40 };
  const RATES = [0.75, 1, 1.15];  // tốc độ băng khi Luyện nghe (cùng số với TA.audioLoop.SPEEDS của quiz)
  const EXTRA_STEP = 5;
  const EXTRA_MAX = 12; // thêm tối đa 60 phút
  const MINUTES_MIN = 1;    // Luyện: phút tự đặt cho mỗi Part, từng phút một
  const MINUTES_MAX = 180;  // cùng trần với exam.timing.reading
  const PRACTICE_SCOPES = [
    { id: 'all', label: 'Cả đề', group: 'de', parts: null },
    { id: 'L', label: 'Listening', group: 'cum', parts: ['1', '2', '3', '4'] },
    { id: 'R', label: 'Reading', group: 'cum', parts: ['5', '6', '7'] },
    { id: '12', label: 'Part 1–2', group: 'cum', parts: ['1', '2'] },
    { id: '34', label: 'Part 3–4', group: 'cum', parts: ['3', '4'] },
    { id: '56', label: 'Part 5–6', group: 'cum', parts: ['5', '6'] },
    { id: '67', label: 'Part 6–7', group: 'cum', parts: ['6', '7'] },
    { id: '1', label: 'Part 1', group: 'part', parts: ['1'] },
    { id: '2', label: 'Part 2', group: 'part', parts: ['2'] },
    { id: '3', label: 'Part 3', group: 'part', parts: ['3'] },
    { id: '4', label: 'Part 4', group: 'part', parts: ['4'] },
    { id: '5', label: 'Part 5', group: 'part', parts: ['5'] },
    { id: '6', label: 'Part 6', group: 'part', parts: ['6'] },
    { id: '7', label: 'Part 7', group: 'part', parts: ['7'] },
  ];
  const GROUP_BASE = { 3: 32, 4: 71 };      // câu đầu Part 3, Part 4: ba câu một màn theo số câu
  const SCOPE_SECTION = { L: 'listening', R: 'reading' };
  const PHASES = ['directions', 'listening', 'reading', 'review', 'confirm', 'partcheck'];

  const ms = (t) => (t instanceof Date ? t.getTime() : typeof t === 'string' ? Date.parse(t) : Number(t));
  const iso = (t) => new Date(ms(t)).toISOString();
  const examOf = (ex) => (ex && ex.exam && typeof ex.exam === 'object' && !Array.isArray(ex.exam) ? ex.exam : {});
  const uniq = (a) => [...new Set(a)];

  // ---------- Tệp của đề ----------
  /** Đề in PDF: tệp trong tai-lieu/ (hoặc tệp mẫu content/examples/), không có "..", "?", "#". Sai thì ''. */
  function pdfPath(p) {
    const s = String(p ?? '').trim();
    if (!/^(tai-lieu|content\/examples)\/[^?#\\:]+\.pdf$/i.test(s)) return '';
    return s.split('/').some((x) => !x || x === '.' || x === '..') ? '' : s;
  }
  /** Âm thanh, ảnh của câu và đoạn (như quiz.js): đường dẫn trong dự án, https:// hoặc data:; giao thức lạ thì ''. */
  function mediaSrc(p) {
    const s = String(p ?? '').trim();
    if (!s) return '';
    if (/^data:(image|audio)\//i.test(s)) return s;
    return U.safeUrl(s) === '#' || /^mailto:/i.test(s) ? '' : s;
  }

  /** Đề in của chế độ phiếu trả lời: { kind: 'pdf' | 'image', src } hoặc null. */
  function paperOf(ex) {
    const p = examOf(ex).paper;
    const pdf = pdfPath(p);
    if (pdf) return { kind: 'pdf', src: pdf };
    const img = U.mediaPath(p, 'image', { examples: true });
    return img ? { kind: 'image', src: img } : null;
  }

  // ---------- Câu hỏi theo thứ tự thi ----------
  /** Part của câu: trường part → phạm vi bài một Part → số câu trong đề 200 câu (bài nhiều Part) → null. */
  function partOf(ex, q) {
    if (q && q.part != null && T.part(q.part)) return String(Number(q.part));
    const scope = String((ex && ex.scope) ?? '');
    if (/^[1-7]$/.test(scope)) return scope;
    const byNo = T.partOfNo(q && q.no);
    if (!byNo) return null;
    const sec = SCOPE_SECTION[scope];
    return sec && (T.sectionOfPart(byNo) === 'L' ? 'listening' : 'reading') !== sec ? null : byNo;
  }

  function sectionOf(ex, q, part) {
    if (part) return T.sectionOfPart(part) === 'L' ? 'listening' : 'reading';
    const sec = SCOPE_SECTION[String((ex && ex.scope) ?? '')];
    if (sec) return sec;
    // Không rõ Part: câu có âm thanh (của câu hoặc của đoạn) là câu nghe
    const psg = q.passage ? (ex.passages || []).find((p) => p && p.id === q.passage) : null;
    return q.audio || (psg && psg.audio) ? 'listening' : 'reading';
  }

  /**
   * Câu hỏi theo thứ tự thi: phần nghe trước, phần đọc sau; trong mỗi phần theo số câu (câu không có số giữ thứ tự gốc).
   * Mỗi mục { q, id, no (số câu hiện cho người học), part, section, idx, screen }: `screen` là màn hiện câu
   * (Part 3–4 ba câu một màn: theo đoạn hội thoại, không có thì theo số câu 32–34, 35–37…; còn lại mỗi câu một màn).
   */
  function items(ex, parts) {
    // Không truyền parts: lần thi đang dở (examRun.parts) chỉ gồm Part đã chọn. null hoặc []: cả đề.
    const limit = parts === undefined
      ? (ex && ex.examRun && Array.isArray(ex.examRun.parts) && ex.examRun.parts.length ? ex.examRun.parts : null)
      : (Array.isArray(parts) && parts.length ? parts : null);
    const allow = limit ? new Set(limit.map(String)) : null;
    const qs = Array.isArray(ex && ex.questions) ? ex.questions : [];
    const rows = [];
    qs.forEach((q, i) => {
      if (!q || typeof q !== 'object' || !q.id) return;
      const part = partOf(ex, q);
      if (allow && !allow.has(part)) return;
      const n = q.no != null && Number.isFinite(Number(q.no)) ? Number(q.no) : null;
      rows.push({ q, id: q.id, part, section: sectionOf(ex, q, part), i, n });
    });
    rows.sort((a, b) => (a.section === b.section ? 0 : a.section === 'listening' ? -1 : 1)
      || (a.n ?? 1e6 + a.i) - (b.n ?? 1e6 + b.i) || a.i - b.i);
    const out = [];
    let screen = -1, prevKey = null, pos = 0;
    rows.forEach((r, idx) => {
      const prev = rows[idx - 1];
      pos = prev && prev.part === r.part && prev.section === r.section ? pos + 1 : 0;
      let key = `q:${r.id}`;
      if (r.section === 'listening' && GROUP_BASE[r.part]) {
        if (r.q.passage) key = `p:${r.q.passage}`;
        else if (r.n != null && r.n >= GROUP_BASE[r.part]) key = `n:${r.part}:${Math.floor((r.n - GROUP_BASE[r.part]) / 3)}`;
        else key = `k:${r.part}:${Math.floor(pos / 3)}`;
      }
      if (key !== prevKey) { screen += 1; prevKey = key; }
      out.push({ q: r.q, id: r.id, no: r.n ?? r.i + 1, part: r.part, section: r.section, idx, screen });
    });
    return out;
  }

  /** Chỉ số các câu cùng màn với câu idx. */
  const screenIdxs = (its, idx) => {
    const it = its[idx];
    return it ? its.filter((x) => x.screen === it.screen).map((x) => x.idx) : [];
  };

  /** Mọi câu cùng màn với câu it (Part 3–4: cả ba câu của một đoạn hội thoại) đều đã có đáp án trong run? Luyện: lúc đó mới mở lời thoại. */
  function screenAnswered(run, its, it) {
    const ans = (run && run.answers) || {};
    return screenIdxs(its, it.idx).every((i) => ans[its[i].id] && ans[its[i].id].chosen != null && ans[its[i].id].chosen >= 0);
  }

  /** Số lựa chọn của câu (như quiz.js): theo options, không có thì choices (phiếu trả lời), mặc định 4. */
  function optionCount(q) {
    const n = Array.isArray(q && q.options) && q.options.length ? q.options.length : Number(q && q.choices) || 4;
    return Math.min(LETTERS.length, Math.max(1, n));
  }

  /** Số câu theo phần thi và theo Part; scopeParts bỏ trống theo lần thi đang dở, null là cả đề. */
  function counts(ex, scopeParts) {
    const its = items(ex, scopeParts);
    const parts = {};
    for (const it of its) if (it.part) parts[it.part] = (parts[it.part] || 0) + 1;
    return {
      total: its.length, parts,
      listening: its.filter((x) => x.section === 'listening').length,
      reading: its.filter((x) => x.section === 'reading').length,
      keyed: its.filter((x) => TA.exercises.keyIdx(x.q) >= 0).length,
    };
  }

  /** Bài làm được ở màn thi: có câu hỏi, và có khối exam hoặc là đề thi thử hoặc phạm vi Listening, Reading, cả đề. */
  function applicable(ex) {
    if (!ex || !Array.isArray(ex.questions) || !ex.questions.some((q) => q && q.id)) return false;
    return !!(ex.exam && typeof ex.exam === 'object') || ex.kind === 'mock' || ['L', 'R', 'full'].includes(String(ex.scope));
  }

  /** Đề thi thử làm được trong phòng thi (kind 'mock' có câu hỏi, thường kèm khối exam): nút chính của bài là "Vào phòng thi". */
  const examFirst = (ex) => !!ex && ex.kind === 'mock' && applicable(ex);

  /**
   * Đường mở bài (không có '#'), dùng chung cho trang chủ, Ctrl K, Sổ lỗi sai, trang Bài tập, tab Bài tập của buổi, bảng kết
   * quả của bài và thông báo đáp án mới: đề thi thử (examFirst) → '/exam/<id>' (màn giới thiệu của phòng thi còn liên kết
   * "Làm từng câu"); bài khác có câu hỏi trong ứng dụng → '/quiz/<id>'; không có câu hỏi → null (nơi gọi mở bảng ghi kết quả).
   */
  function routeFor(ex) {
    if (!ex || !ex.id || !Array.isArray(ex.questions) || !ex.questions.length) return null;
    return `/${examFirst(ex) ? 'exam' : 'quiz'}/${ex.id}`;
  }

  /** Câu "trống" (chỉ có số câu, Part, số lựa chọn, đáp án): chữ của câu nằm trên đề in hoặc trong sách. */
  const bare = (q) => !q.prompt && !(Array.isArray(q.options) && q.options.length) && !q.image && !q.audio && !q.passage;

  /**
   * Chế độ phiếu trả lời: đề có `exam.paper` (PDF hoặc ảnh, hiện bên trái), hoặc mọi câu đều trống (người học cầm sách).
   * Màn thi khi đó là lưới tô đáp án; tô được mọi câu của phần đang thi, như phiếu giấy.
   */
  function isAnswerSheet(ex, its = items(ex)) {
    return !!paperOf(ex) || (its.length > 0 && its.every((x) => bare(x.q)));
  }

  /** Luật của chế độ: Thi thật theo `exam.rules` (mặc định như phòng thi); Luyện được lùi, dừng băng, xem đáp án mỗi Part. */
  function rules(ex, mode) {
    if (mode === 'luyen') return { listeningBack: true, readingReview: true, pauseAudio: true, reveal: true };
    const r = examOf(ex).rules || {};
    return { listeningBack: r.listeningBack === true, readingReview: r.readingReview !== false, pauseAudio: r.pauseAudio === true, reveal: false };
  }

  /** Part hợp lệ, tăng dần, hoặc null khi luyện cả đề. Thi thật không dùng. */
  function cleanParts(parts) {
    if (!Array.isArray(parts)) return null;
    const set = [];
    for (const p of parts) {
      const s = String(p);
      if (/^[1-7]$/.test(s) && !set.includes(s)) set.push(s);
    }
    set.sort();
    return set.length && set.length < 7 ? set : null;
  }

  function scopeById(id) {
    return PRACTICE_SCOPES.find((s) => s.id === id) || PRACTICE_SCOPES[0];
  }

  /** Gộp các ô Part đã chọn thành tập hợp lệ (trống hoặc đủ 7 Part thì null). */
  const partsFromPick = (list) => cleanParts(Array.isArray(list) ? list : []);

  /** Phạm vi của biểu mẫu Luyện: có ô Part nào đánh dấu thì lấy tập đó; không thì theo nút chọn cụm, cả đề (mã `scopeId`). */
  function scopeParts(scopeId, picked) {
    const some = Array.isArray(picked) && picked.length;
    return some ? partsFromPick(picked) : scopeById(scopeId).parts;
  }

  /** Nhãn phạm vi đã lưu trên lần làm ('Part 5', 'Listening'…). Cả đề: chuỗi rỗng. */
  function scopeLabel(parts) {
    const clean = cleanParts(parts);
    if (!clean) return '';
    const hit = PRACTICE_SCOPES.find((s) => s.parts && s.parts.join() === clean.join());
    return hit ? hit.label : `Part ${clean.join(', ')}`;
  }

  const PART_SIZE = { 1: 6, 2: 25, 3: 39, 4: 30, 5: 30, 6: 16, 7: 54 };

  /** Số phút người học gõ: số nguyên trong [min, max] (số lẻ làm tròn, ngoài khoảng về biên); trống hoặc không phải số thì null. */
  function minuteValue(v, { min = MINUTES_MIN, max = MINUTES_MAX } = {}) {
    if (typeof v !== 'number' && typeof v !== 'string') return null;
    if (typeof v === 'string' && !v.trim()) return null;
    const n = Number(v);
    return Number.isFinite(n) ? U.clamp(Math.round(n), min, max) : null;
  }

  /** Phút tự đặt: { '5': 7, … }. Khoá là Part 1–7; 'L', 'R' là cả phần, khi đề có câu không rõ Part. Bỏ khoá lạ, giá trị hỏng. */
  function cleanMinutes(map) {
    const out = {};
    if (!map || typeof map !== 'object' || Array.isArray(map)) return out;
    for (const k of Object.keys(map)) {
      const n = /^([1-7]|L|R)$/.test(k) ? minuteValue(map[k]) : null;
      if (n != null) out[k] = n;
    }
    return out;
  }

  /** Chia `total` phút nguyên theo tỉ lệ `weights`; cộng lại đúng bằng total, mỗi phần trong [min, max]. */
  function splitMinutes(weights, total, min = MINUTES_MIN, max = MINUTES_MAX) {
    if (!weights.length) return [];
    const goal = U.clamp(Math.round(total), weights.length * min, weights.length * max);
    const sum = U.sum(weights, (w) => w);
    const exact = weights.map((w) => (sum > 0 ? (goal * w) / sum : goal / weights.length));
    const out = exact.map((x) => U.clamp(Math.floor(x), min, max));
    const order = exact.map((x, i) => i).sort((i, j) => (exact[j] - Math.floor(exact[j])) - (exact[i] - Math.floor(exact[i])) || i - j);
    let rest = goal - U.sum(out, (x) => x);
    for (let k = 0; rest > 0; k += 1) {
      const i = order[k % order.length];
      if (out[i] < max) { out[i] += 1; rest -= 1; }
    }
    while (rest < 0) {
      const idx = out.indexOf(Math.max(...out));
      if (!(out[idx] > min)) break; // goal ≥ số phần × min nên không tới đây; chặn để không bao giờ xuống dưới min
      out[idx] -= 1;
      rest += 1;
    }
    return out;
  }

  /** Đặt tổng phút của một cụm: chia cho các dòng (`rows` của practiceTime) theo phút đang có → { khoá: phút }. */
  function spreadMinutes(rows, total) {
    const n = minuteValue(total, { min: rows.length * MINUTES_MIN, max: rows.length * MINUTES_MAX });
    if (n == null) return {};
    const parts = splitMinutes(rows.map((r) => r.minutes), n);
    return Object.fromEntries(rows.map((r, i) => [r.key, parts[i]]));
  }

  /**
   * Giờ luyện: chuẩn thi thật của phạm vi, cộng thêm `extra` lần 5 phút (tối đa EXTRA_MAX).
   * parts null và đề có cả hai phần: đồng hồ chỉ cho phần đọc (readingMinutes), phần nghe vẫn theo băng.
   * Một Part hoặc cụm: phút chuẩn của Part, nhân với số câu đề đang có so với đề đủ.
   * Trộn Part nghe với Part đọc: đồng hồ chỉ cho phần đọc, `standard` là phút của các Part đọc; phút của các Part nghe ở `listen`.
   * Chỉ Part nghe: đồng hồ cho phần đó. Chỉ Part đọc: đồng hồ đọc; cả phần Reading (hoặc đủ mọi Part đọc của đề có
   * ghi giờ) thì đúng bằng phút phần đọc khi thi cả đề (readingMinutes). listen: phút nghe ước theo số câu (45 phút cho 100 câu), để cộng khi luyện cả đề.
   * custom: phút tự đặt theo Part (cleanMinutes). `rows`: từng Part { key, section, standard, minutes }, phút chuẩn đã làm tròn sao
   * cho cộng đúng bằng chuẩn của cụm (đề rất ngắn có thể có Part 0 phút). `minutes` là tổng các dòng của phần có đồng hồ.
   * `listenMinutes`: có cả nghe lẫn đọc mà người học đổi phút nghe thì phần nghe cũng có đồng hồ riêng; không đổi thì null (theo băng).
   */
  function practiceTime(parts, extra = 0, ex = null, custom = null) {
    const steps = Math.max(0, Math.min(EXTRA_MAX, Math.floor(Number(extra) || 0)));
    const clean = cleanParts(parts);
    const own = cleanMinutes(custom);
    const its = ex ? items(ex, null) : null;
    const counts = {};
    if (its) for (const it of its) if (it.part) counts[it.part] = (counts[it.part] || 0) + 1;
    const weight = (p) => PART_MIN[p] * ((its ? counts[p] || 0 : PART_SIZE[p]) / PART_SIZE[p]);
    const rowsOf = (section, target) => {
      const mine = (p) => (Number(p) <= 4) === (section === 'listening');
      const loose = !clean && its && its.some((x) => x.section === section && !(x.part && mine(x.part)));
      const keys = loose ? [section === 'listening' ? 'L' : 'R'] : (clean || Object.keys(PART_MIN)).filter((p) => mine(p) && weight(p) > 0);
      const std = splitMinutes(loose ? [1] : keys.map(weight), target, target >= keys.length ? 1 : 0);
      return keys.map((key, i) => ({ key, section, standard: std[i], minutes: own[key] ?? std[i] }));
    };
    const pack = (standard, clock, tape, listen = 0) => {
      const main = rowsOf(clock, standard);
      const side = listen ? rowsOf('listening', listen) : [];
      const total = (rows) => U.sum(rows, (r) => r.minutes);
      const changed = (rows) => rows.some((r) => r.minutes !== r.standard);
      const listenMinutes = changed(side) ? total(side) : null;
      return {
        minutes: (main.length ? total(main) : standard) + steps * EXTRA_STEP, standard, extra: steps, clock, tape,
        listen: listenMinutes ?? listen, listenMinutes, rows: [...side, ...main], custom: changed(main) || changed(side),
      };
    };
    if (!clean) {
      const readN = its ? its.filter((x) => x.section === 'reading').length : 1;
      const listenN = its ? its.filter((x) => x.section === 'listening').length : 1;
      const standard = ex ? readingMinutes(ex) : READING_MINUTES;
      if (listenN && !readN) return pack(Math.max(1, Math.round(45 * listenN / 100)), 'listening', false);
      const both = !!(listenN && readN);
      return pack(readN ? standard : READING_MINUTES, 'reading', both, both ? (ex ? Math.max(1, Math.round(45 * listenN / 100)) : 45) : 0);
    }
    // Phút chuẩn của các Part nghe và của các Part đọc tính riêng: đồng hồ của phần đọc chỉ nhận phút của Part đọc
    let listenSum = 0, readSum = 0;
    for (const p of clean.map(Number)) {
      const have = counts[p] != null ? counts[p] : PART_SIZE[p];
      const m = PART_MIN[p] * (have / PART_SIZE[p]);
      if (p <= 4) listenSum += m; else readSum += m;
    }
    const mixed = listenSum > 0 && readSum > 0;
    let standard = Math.max(1, Math.round(mixed ? readSum : listenSum + readSum));
    const reads = Object.keys(counts).filter((p) => Number(p) >= 5);
    const wholeReading = reads.length > 0 && clean.every((p) => Number(p) >= 5) && reads.every((p) => clean.includes(p));
    if (wholeReading && (clean.length === 3 || (examOf(ex).timing || {}).reading)) standard = readingMinutes(ex);
    const listen = clean.some((p) => Number(p) <= 4);
    const read = clean.some((p) => Number(p) >= 5);
    return pack(standard, listen && !read ? 'listening' : 'reading', false, mixed ? Math.max(1, Math.round(listenSum)) : 0);
  }

  /** Số phút đồng hồ Reading của một lần thi: Luyện theo phút đã chọn; Thi thật luôn theo đề (readingMinutes). */
  function runReadingMinutes(run, ex) {
    const own = run.mode === 'luyen' && run.minutes != null && (run.listenMinutes != null || !(run.deadlines && run.deadlines.listening));
    return own ? run.minutes : readingMinutes(ex);
  }

  /** Số phút phần Reading: exam.timing.reading; không ghi thì 75 phút cho đề (hoặc ≥ 100 câu đọc), bài ngắn theo tỉ lệ. */
  function readingMinutes(ex) {
    const t = examOf(ex).timing;
    const m = Number(t && t.reading);
    if (Number.isInteger(m) && m >= 1 && m <= 180) return m;
    const n = items(ex).filter((x) => x.section === 'reading').length;
    if (n >= 100 || (ex && ex.exam && typeof ex.exam === 'object')) return READING_MINUTES;
    return Math.max(1, Math.ceil((READING_MINUTES * n) / 100));
  }

  // ---------- Băng Listening ----------
  /**
   * Lịch phát phần nghe.
   *  - `exam.listening.audio`: { kind: 'track', src, cues: [{ no, start, idx }] } một tệp liền mạch; `cues` (tuỳ chọn) để tô
   *    câu đang nghe và tự chuyển màn; không có cues thì người học tự bấm Next như trên phiếu.
   *  - Âm thanh theo câu (`questions[].audio`) hoặc theo đoạn (`passages[].audio`): { kind: 'clips', entries } phát nối tiếp,
   *    nghỉ 5 giây sau mỗi câu Part 1–2, 8 giây sau mỗi câu hỏi Part 3–4; đoạn có id `directions-1`…`directions-4` (có
   *    audio) là băng hướng dẫn, phát trước câu đầu của Part đó. Mục: { kind, part, src | null, idxs, idx, gapAfter }.
   *  - `exam.listening.tapes` (mỗi Part 1–4 một tệp): { kind: 'tapes', entries } phát nối tiếp theo thứ tự Part (tapesPlan); mỗi mục
   *    có `cues` riêng, tự chuyển màn theo từng băng (tapeFollow).
   *  - Không có âm thanh nào: { kind: 'none' } (người học dùng đĩa, băng riêng; tự bấm Next).
   */
  /**
   * Lịch phát băng theo Part (`exam.listening.tapes`): mỗi băng một mục { kind: 'tape', part, src, idxs, idx, gapAfter: 0,
   * cues: [{ no, start, idx }] } theo thứ tự Part 1 → 4; hết băng này tự sang băng sau (gapAfter 0: băng ETS theo Part nối liền).
   * Bỏ băng có Part lạ, trùng Part, đường dẫn lạ, hoặc Part không có câu nào trong đề. Mốc chỉ nhận câu của đúng Part của băng.
   */
  function tapesPlan(its, tapes) {
    const entries = [];
    const seen = new Set();
    for (const t of tapes.filter((x) => x && typeof x === 'object').sort((a, b) => Number(a.part) - Number(b.part))) {
      const part = String(t.part);
      const src = U.mediaPath(t.audio, 'audio', { examples: true });
      if (!src || !/^[1-4]$/.test(part) || seen.has(part)) continue;
      const mine = its.filter((x) => x.part === part);
      if (!mine.length) continue;
      seen.add(part);
      const byNo = new Map(mine.map((x) => [x.no, x]));
      const cues = (Array.isArray(t.cues) ? t.cues : [])
        .filter((c) => c && Number.isFinite(Number(c.start)) && Number(c.start) >= 0 && byNo.has(Number(c.no)))
        .map((c) => ({ no: Number(c.no), start: Number(c.start), idx: byNo.get(Number(c.no)).idx }))
        .sort((a, b) => a.start - b.start);
      entries.push({ kind: 'tape', part, src, idxs: mine.map((x) => x.idx), idx: mine[0].idx, gapAfter: 0, cues });
    }
    return entries.length ? { kind: 'tapes', src: '', cues: [], entries } : { kind: 'none', src: '', cues: [], entries: [] };
  }

  /** Lịch phát băng của đề. parts: không truyền thì theo lần thi đang dở (examRun.parts); null: cả đề (Xem lại, Nghe lại). */
  function listeningPlan(ex, parts) {
    const its = items(ex, parts).filter((x) => x.section === 'listening');
    const none = { kind: 'none', src: '', cues: [], entries: [] };
    if (!its.length) return none;
    const L = examOf(ex).listening;
    const track = L && U.mediaPath(L.audio, 'audio', { examples: true });
    if (track) {
      const byNo = new Map(its.map((x) => [x.no, x]));
      const cues = (Array.isArray(L.cues) ? L.cues : [])
        .filter((c) => c && Number.isFinite(Number(c.start)) && Number(c.start) >= 0 && byNo.has(Number(c.no)))
        .map((c) => ({ no: Number(c.no), start: Number(c.start), idx: byNo.get(Number(c.no)).idx }))
        .sort((a, b) => a.start - b.start);
      return { kind: 'track', src: track, cues, entries: [{ kind: 'track', part: its[0].part, src: track, idxs: its.map((x) => x.idx), idx: its[0].idx, gapAfter: 0 }] };
    }
    // Băng theo Part: mỗi Part một tệp (có hướng dẫn trong băng), phát nối tiếp; mỗi băng có mốc (cues) riêng
    if (L && Array.isArray(L.tapes) && L.tapes.length) {
      const plan = tapesPlan(its, L.tapes);
      if (plan.kind === 'tapes') return plan;
    }
    const psgs = new Map((ex.passages || []).filter((p) => p && p.id).map((p) => [p.id, p]));
    const directions = {};
    for (const p of psgs.values()) {
      const m = /^(?:directions|huong-dan)-?p?([1-4])$/.exec(p.id);
      const src = m && mediaSrc(p.audio);
      if (src) directions[m[1]] = src;
    }
    const entries = [];
    let prevPart = null;
    for (let k = 0; k < its.length; k++) {
      const it = its[k];
      if (it.part !== prevPart) {
        prevPart = it.part;
        if (directions[it.part]) entries.push({ kind: 'directions', part: it.part, src: directions[it.part], idxs: [], idx: it.idx, gapAfter: 0 });
      }
      const gap = GAP[it.part] || 5;
      const psg = it.q.passage ? psgs.get(it.q.passage) : null;
      const psgSrc = psg && !/^(?:directions|huong-dan)/.test(psg.id) ? mediaSrc(psg.audio) : '';
      if (psgSrc) {
        // Một đoạn hội thoại, bài nói cho mọi câu liền nhau của nó; câu hỏi có tệp đọc câu hỏi riêng thì phát sau đoạn
        const group = [it];
        while (k + 1 < its.length && its[k + 1].q.passage === it.q.passage) { k += 1; group.push(its[k]); }
        const own = group.filter((x) => mediaSrc(x.q.audio));
        entries.push({ kind: 'passage', part: it.part, src: psgSrc, idxs: group.map((x) => x.idx), idx: it.idx, gapAfter: own.length ? 0 : gap * group.length });
        for (const x of own) entries.push({ kind: 'question', part: x.part, src: mediaSrc(x.q.audio), idxs: group.map((y) => y.idx), idx: it.idx, gapAfter: gap });
      } else {
        entries.push({ kind: 'question', part: it.part, src: mediaSrc(it.q.audio) || null, idxs: [it.idx], idx: it.idx, gapAfter: gap });
      }
    }
    return entries.some((e) => e.src) ? { kind: 'clips', src: '', cues: [], entries } : none;
  }

  /** Băng tự chuyển màn (Thi thật không có Next): một tệp có cues, tệp theo câu, hoặc băng theo Part mà băng nào cũng có cues. Không thì người học tự bấm Next. */
  const audioDriven = (plan) => !!plan && (plan.kind === 'clips' || (plan.kind === 'track' && plan.cues.length > 0)
    || (plan.kind === 'tapes' && plan.entries.length > 0 && plan.entries.every((e) => e.cues.length > 0)));

  /** Mốc của băng đang phát: cả tệp liền (plan.cues) hoặc băng thứ i của lịch theo Part. */
  const cuesOf = (plan, i = 0) => (!plan ? [] : plan.kind === 'tapes' ? ((plan.entries[i] || {}).cues || []) : plan.cues || []);

  /** Mốc (chỉ số trong cuesOf(plan, i)) đang nghe ở giây t; trước mốc đầu (băng hướng dẫn) thì -1. */
  function cueIndexAt(plan, t, i = 0) {
    const cues = cuesOf(plan, i);
    let found = -1;
    for (let k = 0; k < cues.length; k++) {
      if (cues[k].start <= t + 0.05) found = k;
      else break;
    }
    return found;
  }

  /**
   * Mốc đang phát ở giây t của băng thứ i (một tệp liền: i = 0; băng theo Part: băng i): { k, no, idx, start, end }, k là chỉ
   * số mốc trong cuesOf(plan, i), idx là câu của mốc, end là mốc kế (null: tới hết băng). Trước mốc đầu (băng đọc hướng dẫn),
   * băng không có mốc, lịch theo câu (clips), không có băng: null.
   */
  function currentCue(plan, t, i = 0) {
    const cues = cuesOf(plan, i);
    const k = cueIndexAt(plan, Number(t) || 0, i);
    if (k < 0) return null;
    const c = cues[k];
    return { k, no: c.no, idx: c.idx, start: c.start, end: k + 1 < cues.length ? cues[k + 1].start : null };
  }

  /**
   * Câu băng đang đọc ở vị trí nghe at = { i, t } (để tô trên màn thi và phiếu trả lời; chỉ để nhìn: không đổi câu đang làm,
   * không mở lại câu đã qua nên luật Thi thật giữ nguyên). Trả về chỉ số câu trong items(ex):
   *  - băng liền, băng theo Part có mốc: câu của mốc hiện tại; màn nhiều câu (Part 3–4) mà cả màn chỉ có một mốc thì cả màn
   *    (đoạn hội thoại, bài nói đang phát), có mốc riêng từng câu thì đúng câu đó;
   *  - tệp theo câu, đoạn (clips): các câu của mục đang phát, kể cả lúc nghỉ sau mục (thời gian trả lời);
   *  - băng hướng dẫn, trước mốc đầu, băng không có mốc, không có băng: [].
   */
  function playingIdxs(ex, plan, at, its = items(ex)) {
    if (!plan || !at || typeof at !== 'object') return [];
    const i = Math.max(0, Math.floor(Number(at.i) || 0));
    if (plan.kind === 'clips') {
      const e = plan.entries[i];
      return e && e.kind !== 'directions' ? [...e.idxs] : [];
    }
    if (plan.kind !== 'track' && plan.kind !== 'tapes') return [];
    const cue = currentCue(plan, at.t, i);
    if (!cue) return [];
    const scr = screenIdxs(its, cue.idx);
    return cuesOf(plan, i).filter((c) => scr.includes(c.idx)).length > 1 ? [cue.idx] : scr;
  }

  /**
   * Đoạn băng để nghe lại một câu khi xem lại: { src, start, end | null } (mốc của màn chứa câu, hoặc tệp của câu).
   * idx là chỉ số trong items(ex, parts), plan là lịch của đúng tập câu đó (listeningPlan(ex, parts)); parts: null là cả đề.
   */
  function replaySegment(ex, idx, planIn, parts) {
    const its = items(ex, parts);
    const plan = planIn || listeningPlan(ex, parts);
    const it = its[idx];
    if (!it || it.section !== 'listening') return null;
    if (plan.kind === 'track') {
      const same = plan.cues.findIndex((c) => its[c.idx] && its[c.idx].screen === it.screen);
      const k = same >= 0 ? same : plan.cues.reduce((f, c, j) => (c.idx <= idx ? j : f), -1);
      if (k < 0) return null;
      return { src: plan.src, start: plan.cues[k].start, end: k + 1 < plan.cues.length ? plan.cues[k + 1].start : null };
    }
    if (plan.kind === 'clips') {
      const e = plan.entries.find((x) => x.src && x.kind !== 'directions' && x.idxs.includes(idx));
      return e ? { src: e.src, start: 0, end: null } : null;
    }
    if (plan.kind === 'tapes') {
      // Băng theo Part: đoạn theo mốc của màn chứa câu, trong băng của Part đó; băng không có mốc thì không nghe lại được
      const e = plan.entries.find((x) => x.idxs.includes(idx));
      if (!e || !e.cues.length) return null;
      const same = e.cues.findIndex((c) => its[c.idx] && its[c.idx].screen === it.screen);
      const k = same >= 0 ? same : e.cues.reduce((f, c, j) => (c.idx <= idx ? j : f), -1);
      if (k < 0) return null;
      return { src: e.src, start: e.cues[k].start, end: k + 1 < e.cues.length ? e.cues[k + 1].start : null };
    }
    return null;
  }

  /**
   * Băng theo Part (plan.kind 'tapes') đang ở giây t của băng thứ i: màn nào hiện. start: băng vừa bắt đầu từ đầu. Băng không có
   * mốc không tự đổi màn (người học bấm Next, như một tệp liền không có mốc). Có mốc: tới mốc nào hiện màn của câu đó; băng
   * mới bắt đầu mà mốc đầu còn xa đầu băng (băng đọc hướng dẫn trước) thì hiện màn Directions của Part; giữa băng mà màn đang
   * hiện còn thuộc Part trước thì cũng về Directions của Part này (tải lại trang, lưu trễ). Trả về run mới, hoặc chính run.
   */
  function tapeFollow(run, ex, plan, i, t, { start = false } = {}) {
    if (!run || !plan || plan.kind !== 'tapes') return run;
    const e = plan.entries[i];
    if (!e || !e.cues.length) return run;
    const k = cueIndexAt(plan, t, i);
    if (k >= 0) return follow(run, ex, e.cues[k].idx);
    const cur = items(ex)[run.idx];
    return start || (cur && cur.part !== e.part) ? follow(run, ex, e.idx, { directions: true }) : run;
  }

  // ---------- Thao tác tay ở chế độ Luyện: băng tới chỗ của màn mới ----------
  /** Băng theo Part bắt đầu từ giây này trở về trước: coi như phát từ đầu băng (hiện Directions của Part; tapeFollow start). */
  const TAPE_START = 0.5;

  /** Khoá màn (đổi màn: khác khoá): Directions theo phần thi và Part; màn câu theo số màn (Part 3–4 ba câu một màn); màn khác theo phase. */
  function screenKey(run, its) {
    if (!run) return '';
    if (run.phase === 'directions') return `d:${run.section}:${run.part}`;
    if (run.phase === 'listening' || run.phase === 'reading') {
      const it = its[run.idx];
      return it ? `s:${it.screen}` : run.phase;
    }
    return run.phase;
  }

  /** Thứ tự màn trong đề (băng có kéo màn lùi không): màn câu theo câu đầu của màn; Directions đứng ngay trước câu đầu của Part. */
  function screenRank(run, its) {
    const scr = screenIdxs(its, run.idx);
    const first = scr.length ? scr[0] : run.idx;
    return run.phase === 'directions' ? first - 0.5 : first;
  }

  /**
   * Vùng băng ở vị trí at = { i, t }: trong cùng một vùng, băng không tự đổi màn. Một tệp liền: '0:k' (k là mốc đang nghe, -1
   * trước mốc đầu); băng theo Part: 'i:k' (mốc của băng i; băng không có mốc: cả băng là một vùng); tệp theo câu, đoạn: 'i' (đoạn
   * đang phát). Không có lịch phát hay vị trí: null.
   */
  function audioRegion(plan, at) {
    if (!plan || !at || typeof at !== 'object') return null;
    const i = Math.max(0, Math.floor(Number(at.i) || 0));
    const t = Math.max(0, Number(at.t) || 0);
    if (plan.kind === 'track') return `0:${cueIndexAt(plan, t)}`;
    if (plan.kind === 'tapes') return plan.entries[i] ? `${i}:${cueIndexAt(plan, t, i)}` : null;
    if (plan.kind === 'clips') return plan.entries[i] ? String(i) : null;
    return null;
  }

  /**
   * Màn mà băng ở vị trí at dẫn tới, tính từ run (như khi băng tự chạy tới đó): một tệp liền theo mốc (follow), băng theo Part theo
   * mốc của từng băng (tapeFollow; start: băng vừa phát từ đầu, giây ≤ TAPE_START), tệp theo câu theo đoạn đang phát (đoạn hướng
   * dẫn: Directions). Trả về run mới, hoặc chính run.
   */
  function followAt(run, ex, plan, at, { start = false } = {}) {
    if (!run || !plan || !at || typeof at !== 'object') return run;
    const i = Math.max(0, Math.floor(Number(at.i) || 0));
    const t = Math.max(0, Number(at.t) || 0);
    if (plan.kind === 'track') {
      const k = cueIndexAt(plan, t);
      return k >= 0 ? follow(run, ex, plan.cues[k].idx) : run;
    }
    if (plan.kind === 'tapes') return tapeFollow(run, ex, plan, i, t, { start: start && t <= TAPE_START });
    if (plan.kind === 'clips') {
      const e = plan.entries[i];
      return e ? follow(run, ex, e.idx, { directions: e.kind === 'directions' }) : run;
    }
    return run;
  }

  /**
   * Chỗ của màn đang hiện (run ở phần nghe, màn Directions hoặc màn câu) trong lịch phát: { i, t, own } (mục i của lịch, giây t),
   * hoặc null khi lịch không có chỗ nào cho màn (băng liền không có mốc, đề không có băng của Part đó). own: đây là đầu của chính màn;
   * false: lịch không có đầu riêng của màn, đây là chỗ gần nhất.
   *  - Băng theo Part: Directions Part k → đầu băng Part k; màn câu → mốc của màn trong băng của Part đó; băng không có mốc cho màn
   *    → đầu vùng băng chứa màn (own false: mốc gần nhất trước màn, không có thì đầu băng).
   *  - Tệp theo câu, đoạn: Directions Part k → đoạn directions-k, không có thì đoạn đầu của Part (own false); màn câu → đoạn đầu
   *    tiên phát câu của màn.
   *  - Một tệp liền: Directions của Part đầu → giây 0 (băng đọc hướng dẫn trước mốc đầu); Directions Part sau → mốc câu đầu của Part
   *    (own false: băng liền không có mốc Directions); màn câu → mốc của màn, không có thì mốc gần nhất trước màn (không có: giây 0).
   */
  function screenPlace(ex, plan, run, its = items(ex)) {
    if (!plan || !run || run.section !== 'listening' || !['directions', 'listening'].includes(run.phase)) return null;
    const it = its[run.idx];
    if (!it || it.section !== 'listening') return null;
    const dir = run.phase === 'directions';
    const part = dir ? String(run.part || it.part) : it.part;
    const scr = screenIdxs(its, run.idx);
    // Mốc của màn; không có thì mốc gần nhất (theo giây) của câu trước màn, không có nữa thì đầu băng
    const byCue = (i, cues) => {
      const own = cues.find((c) => scr.includes(c.idx));
      if (own) return { i, t: own.start, own: true };
      const before = cues.filter((c) => c.idx < scr[0]).pop();
      return { i, t: before ? before.start : 0, own: false };
    };
    if (plan.kind === 'tapes') {
      const i = plan.entries.findIndex((e) => e.part === part);
      if (i < 0) return null;
      return dir ? { i, t: 0, own: true } : byCue(i, plan.entries[i].cues);
    }
    if (plan.kind === 'clips') {
      if (dir) {
        const d = plan.entries.findIndex((e) => e.kind === 'directions' && e.part === part);
        if (d >= 0) return { i: d, t: 0, own: true };
        const i = plan.entries.findIndex((e) => e.kind !== 'directions' && e.part === part);
        return i < 0 ? null : { i, t: 0, own: false };
      }
      const i = plan.entries.findIndex((e) => e.kind !== 'directions' && e.idxs.some((x) => scr.includes(x)));
      return i < 0 ? null : { i, t: 0, own: true };
    }
    if (plan.kind === 'track') {
      const first = its.find((x) => x.section === 'listening');
      if (dir && first && first.part === part) return { i: 0, t: 0, own: true };
      if (!plan.cues.length) return null;
      if (!dir) return byCue(0, plan.cues);
      const c = plan.cues.find((x) => its[x.idx] && its[x.idx].part === part);
      return c ? { i: 0, t: c.start, own: false } : null;
    }
    return null;
  }

  /**
   * Luyện: vào một màn của phần nghe bằng thao tác tay (Next, Back, bấm số câu, Tiếp tục sau màn đáp án một Part; replay: "Nghe lại
   * màn này") thì băng tới đúng chỗ của màn đó (screenPlace), kể cả khi băng đang dừng (nơi gọi chỉ đặt chỗ, giữ trạng thái dừng),
   * và sau đó băng không kéo con trỏ về màn cũ. Thi thật không có điều hướng tay trong phần nghe: không đổi gì ("Nghe lại màn này"
   * vẫn dùng được khi luật của đề cho dừng băng: exam.rules.pauseAudio).
   * prev → next: run trước và sau thao tác; at: vị trí băng lúc đó { i, t } (null: không biết).
   * → null (không đổi gì: Thi thật, không phải màn nghe, màn không đổi, không có băng) hoặc { run, at, hold }:
   *   run: next, hoặc màn mà băng dẫn tới ở chỗ mới (Directions không có băng hướng dẫn riêng: câu đầu của Part, như khi băng tự chạy);
   *   at: chỗ tua tới { i, t }; null khi không biết chỗ, hoặc băng đã ở đúng vùng chứa màn (màn không có mốc riêng: để băng chạy tiếp);
   *   hold: vùng băng (audioRegion) mà trong đó băng không đổi màn (màn không có mốc riêng: băng còn phát vùng của màn trước), hoặc null.
   */
  function navAudio(prev, next, ex, plan, at, { replay = false } = {}) {
    if (!next || next.section !== 'listening' || !['directions', 'listening'].includes(next.phase)) return null;
    if (next.mode !== 'luyen' && !(replay && rules(ex, next.mode).pauseAudio)) return null;
    if (!plan || !['track', 'tapes', 'clips'].includes(plan.kind) || !plan.entries.length) return null;
    const its = items(ex);
    if (!replay && prev && prev.section === next.section && screenKey(prev, its) === screenKey(next, its)) return null;
    const cur = at && typeof at === 'object' ? { i: Math.max(0, Math.floor(Number(at.i) || 0)), t: Math.max(0, Number(at.t) || 0) } : null;
    const place = screenPlace(ex, plan, next, its);
    if (!place) return { run: next, at: null, hold: audioRegion(plan, cur) };
    const target = { i: place.i, t: place.t };
    // Màn câu không có đầu riêng trong băng (băng thiếu mốc): băng đang ở vùng chứa màn thì để chạy tiếp, không tua về đầu vùng
    const stay = !place.own && !replay && next.phase !== 'directions' && !!cur && audioRegion(plan, cur) === audioRegion(plan, target);
    const pos = stay ? cur : target;
    const led = followAt(next, ex, plan, pos, { start: !stay });
    if (screenKey(led, its) === screenKey(next, its)) return { run: next, at: stay ? null : target, hold: null };
    // Directions không có băng hướng dẫn riêng (tệp liền; tệp theo câu thiếu directions-k; băng Part có mốc câu đầu ở giây 0):
    // băng tới câu đầu của Part thì hiện câu đó, như khi băng tự chạy tới
    if (next.phase === 'directions') return { run: led, at: target, hold: null };
    // Màn câu không có mốc riêng: giữ màn tới khi băng sang vùng sau (không kéo con trỏ về màn trước)
    return { run: next, at: stay ? null : target, hold: audioRegion(plan, pos) };
  }

  /** Vị trí nghe đã lưu, đưa về { i, t } hợp lệ với lịch phát. */
  function audioPoint(run, plan) {
    const a = run && run.audioAt;
    const max = Math.max(0, ((plan && plan.entries) || []).length - 1);
    if (typeof a === 'number' && Number.isFinite(a)) return { i: 0, t: Math.max(0, a) };
    if (!a || typeof a !== 'object') return { i: 0, t: 0 };
    const out = { i: U.clamp(Math.floor(Number(a.i) || 0), 0, max), t: Math.max(0, Number(a.t) || 0) };
    if (a.gap) out.gap = true;
    return out;
  }

  function setAudioAt(run, at) {
    if (!run || !at) return run;
    const out = { i: Math.max(0, Math.floor(Number(at.i) || 0)), t: Math.max(0, Math.round((Number(at.t) || 0) * 10) / 10) };
    if (at.gap) out.gap = true;
    return { ...run, audioAt: out };
  }

  // ---------- Bắt đầu, chuyển màn ----------
  /**
   * Lần thi mới. opts: { mode: 'that' | 'luyen', now, untimed (chỉ Luyện), predicted (% đúng), predictedScore (10–990),
   * parts (chỉ Luyện: Part hoặc cụm; null = cả đề), extra (chỉ Luyện: số lần cộng 5 phút),
   * minutes (chỉ Luyện: phút tự đặt theo Part, xem practiceTime) }.
   * Có câu nghe thì vào màn Directions của Part đầu; chỉ có câu đọc thì vào thẳng Reading (đồng hồ chạy). Không có câu: null.
   * Thi thật bỏ qua parts, extra và minutes.
   */
  function begin(ex, opts = {}) {
    const { mode = 'that', now = Date.now(), untimed = false, predicted = null, predictedScore = null, parts = null, extra = 0, minutes = null } = opts;
    const m = mode === 'luyen' ? 'luyen' : 'that';
    const scoped = m === 'luyen' ? cleanParts(parts) : null;
    const time = m === 'luyen' ? practiceTime(scoped, extra, ex, minutes) : null;
    const its = items(ex, scoped);
    if (!its.length) return null;
    const run = {
      v: 1, startedAt: iso(now), mode: m, untimed: m === 'luyen' && untimed === true,
      section: 'listening', phase: 'directions', part: null, idx: 0,
      answers: {}, marked: [], confident: [], checked: [],
      parts: scoped, extra: time ? time.extra : 0, minutes: time ? time.minutes : null,
      deadlines: { reading: null, listening: null }, readingAt: null, listeningAt: null, audioAt: null,
    };
    if (time && time.custom) {
      run.partMinutes = Object.fromEntries(time.rows.map((r) => [r.key, r.minutes]));
      if (time.listenMinutes != null) run.listenMinutes = time.listenMinutes;
    }
    const p = Number(predicted);
    if (predicted != null && predicted !== '' && Number.isFinite(p)) run.predicted = U.clamp(Math.round(p), 0, 100);
    const ps = Number(predictedScore);
    if (predictedScore != null && predictedScore !== '' && Number.isFinite(ps)) run.predictedScore = U.clamp(Math.round(ps / 5) * 5, 10, 990);
    const first = its.findIndex((x) => x.section === 'listening');
    if (first < 0) return startReading(run, ex, now);
    const out = { ...run, idx: first, part: its[first].part, audioAt: { i: 0, t: 0 } };
    const listenFor = !time || out.untimed ? null : time.clock === 'listening' ? time.minutes : time.listenMinutes;
    if (listenFor != null) {
      out.listeningAt = iso(now);
      out.deadlines = { ...out.deadlines, listening: iso(ms(now) + listenFor * 60000) };
    }
    return out;
  }

  /**
   * Vào phần Reading: màn Directions của Part đầu, hạn chót tuyệt đối = now + số phút (Luyện không giới hạn: null).
   * Gọi lại khi đã ở Reading không đổi gì (tải lại trang, băng báo hết hai lần). Đề không có câu đọc: hộp xác nhận nộp.
   */
  function startReading(run, ex, now = Date.now()) {
    if (!run) return run;
    if (run.section === 'reading' && run.readingAt) return run;
    const its = items(ex, run.parts || null);
    const first = its.findIndex((x) => x.section === 'reading');
    if (first < 0) return { ...run, phase: 'confirm', confirmFrom: 'listening', listeningDone: true };
    const deadline = run.untimed ? null : iso(ms(now) + runReadingMinutes(run, ex) * 60000);
    return {
      ...run, section: 'reading', phase: 'directions', part: its[first].part, idx: first,
      readingAt: iso(now), deadlines: { ...(run.deadlines || {}), reading: deadline }, audioAt: null,
    };
  }

  /** Luyện: hết một Part thì hiện đáp án của Part đó (một lần; câu của Part bị khoá). after: đích sau màn đáp án. */
  function partCheck(run, ex, its, part, after) {
    if (!rules(ex, run.mode).reveal || !part || (run.checked || []).includes(part)) return null;
    if (!its.some((x) => x.part === part && TA.exercises.keyIdx(x.q) >= 0)) return null;
    return { ...run, phase: 'partcheck', part, after };
  }

  /** Chuyển tới câu ni; sang Part mới thì qua màn Directions (directions: true) hoặc màn đáp án Part vừa xong (Luyện). */
  function go(run, ex, its, ni, { directions = true } = {}) {
    const cur = its[run.idx], nxt = its[ni];
    if (!nxt) return run;
    if (cur && nxt.part !== cur.part && ni > run.idx && (run.phase === 'listening' || run.phase === 'reading')) {
      const chk = partCheck(run, ex, its, cur.part, { to: directions ? 'directions' : nxt.section, idx: ni, part: nxt.part });
      if (chk) return chk;
      if (directions) return { ...run, phase: 'directions', part: nxt.part, idx: ni };
    }
    return { ...run, phase: nxt.section, idx: ni, part: nxt.part };
  }

  /** Hết phần nghe (băng hết, hoặc Next ở câu nghe cuối): sang Reading; đề chỉ có Listening thì hỏi nộp bài. */
  function endListening(run, ex, now = Date.now()) {
    if (!run || run.section !== 'listening' || !['listening', 'directions'].includes(run.phase)) return run;
    const its = items(ex);
    const hasReading = its.some((x) => x.section === 'reading');
    const cur = its[run.idx];
    const chk = cur && partCheck(run, ex, its, cur.part, hasReading ? { to: 'startReading' } : { to: 'confirm', from: 'listening' });
    if (chk) return chk;
    return hasReading ? startReading(run, ex, now) : { ...run, phase: 'confirm', confirmFrom: 'listening', listeningDone: true };
  }

  /** Next ở câu đọc cuối: màn Review (luật readingReview), không có Review thì hỏi nộp bài. */
  function endReading(run, ex, its) {
    const R = rules(ex, run.mode);
    const cur = its[run.idx];
    const chk = cur && partCheck(run, ex, its, cur.part, R.readingReview ? { to: 'review' } : { to: 'confirm', from: 'reading' });
    if (chk) return chk;
    return R.readingReview ? { ...run, phase: 'review', reviewFrom: 'reading' } : { ...run, phase: 'confirm', confirmFrom: 'reading' };
  }

  /** Sau màn đáp án một Part (Luyện): đi tiếp tới đích đã ghi, Part vừa xem bị khoá câu trả lời. */
  function continueAfterCheck(run, ex, now = Date.now()) {
    if (!run || run.phase !== 'partcheck') return run;
    const after = run.after || {};
    const base = { ...run, checked: uniq([...(run.checked || []), run.part]) };
    delete base.after;
    if (after.to === 'startReading') return startReading({ ...base, phase: 'listening' }, ex, now);
    if (after.to === 'review') return { ...base, phase: 'review', reviewFrom: 'reading' };
    if (after.to === 'confirm') {
      return { ...base, phase: 'confirm', confirmFrom: after.from || base.section, ...(after.from === 'listening' ? { listeningDone: true } : {}) };
    }
    const its = items(ex);
    const idx = its[after.idx] ? after.idx : base.idx;
    return { ...base, phase: after.to === 'directions' ? 'directions' : its[idx].section, idx, part: its[idx].part };
  }

  /**
   * Next. directions → câu đầu của Part; listening → màn sau (hết câu nghe: sang Reading); reading → câu sau
   * (sang Part mới qua Directions; câu cuối → Review); màn đáp án Part (Luyện) → đi tiếp. Review, hộp xác nhận: không đổi.
   */
  function next(run, ex, now = Date.now()) {
    if (!run) return run;
    const its = items(ex);
    if (run.phase === 'directions') return its[run.idx] ? { ...run, phase: run.section, part: its[run.idx].part } : run;
    if (run.phase === 'partcheck') return continueAfterCheck(run, ex, now);
    if (run.phase === 'listening') {
      const scr = screenIdxs(its, run.idx);
      const ni = (scr.length ? scr[scr.length - 1] : run.idx) + 1;
      if (!its[ni] || its[ni].section !== 'listening') return endListening(run, ex, now);
      return go(run, ex, its, ni);
    }
    if (run.phase === 'reading') {
      const ni = run.idx + 1;
      if (!its[ni] || its[ni].section !== 'reading') return endReading(run, ex, its);
      return go(run, ex, its, ni);
    }
    return run;
  }

  /**
   * Back. Reading: câu trước (không quay lại Listening). Listening: chỉ khi luật cho phép (Luyện, hoặc exam.rules.listeningBack).
   * Từ màn Directions của Part giữa phần: về câu cuối của Part trước.
   */
  function prev(run, ex) {
    if (!run) return run;
    const its = items(ex);
    if (run.section === 'reading' && (run.phase === 'reading' || run.phase === 'directions')) {
      const pi = run.idx - 1;
      if (!its[pi] || its[pi].section !== 'reading') return run;
      return { ...run, phase: 'reading', idx: pi, part: its[pi].part };
    }
    if (run.section === 'listening' && (run.phase === 'listening' || run.phase === 'directions')) {
      if (!rules(ex, run.mode).listeningBack) return run;
      const scr = run.phase === 'directions' ? [run.idx] : screenIdxs(its, run.idx);
      const pi = (scr.length ? scr[0] : run.idx) - 1;
      if (!its[pi] || its[pi].section !== 'listening') return run;
      const first = screenIdxs(its, pi)[0];
      return { ...run, phase: 'listening', idx: first, part: its[first].part };
    }
    return run;
  }

  /**
   * Băng đang phát tới câu idx (mốc cues, hoặc tệp của câu): hiện màn chứa câu đó. directions: đang phát băng hướng dẫn
   * của Part (lịch phát theo câu). Thi thật không lùi; Luyện sang Part mới thì hiện đáp án Part vừa xong (giao diện dừng băng).
   */
  function follow(run, ex, idx, { directions = false } = {}) {
    if (!run || run.section !== 'listening' || !['listening', 'directions'].includes(run.phase)) return run;
    const its = items(ex);
    const it = its[idx];
    if (!it || it.section !== 'listening') return run;
    const cur = its[run.idx];
    if (directions) {
      if (run.phase === 'directions' && run.idx === idx) return run;
      // Luyện: băng hướng dẫn của Part mới bắt đầu → trước hết là màn đáp án của Part vừa xong
      const chk = cur && run.phase === 'listening' && cur.part !== it.part && idx > run.idx
        ? partCheck(run, ex, its, cur.part, { to: 'directions', idx, part: it.part }) : null;
      return chk || { ...run, phase: 'directions', part: it.part, idx };
    }
    if (run.phase === 'listening' && cur && cur.screen === it.screen) return run;
    if (cur && run.phase === 'listening' && idx < cur.idx && !rules(ex, run.mode).listeningBack) return run;
    return go(run, ex, its, idx, { directions: false });
  }

  /**
   * Nhảy tới câu idx: từ Review (hoặc đang làm) sang một câu đọc; phiếu trả lời: chuyển con trỏ trong phần đang thi.
   * Không nhảy giữa hai phần, không vào câu nghe khi luật không cho lùi (trừ phiếu trả lời).
   */
  function jumpIdx(run, ex, idx) {
    if (!run) return run;
    const its = items(ex);
    const it = its[idx];
    if (!it || it.section !== run.section || !['listening', 'reading', 'review', 'directions'].includes(run.phase)) return run;
    if (it.section === 'listening' && !isAnswerSheet(ex, its) && !rules(ex, run.mode).listeningBack) return run;
    const out = { ...run, phase: it.section, idx, part: it.part };
    delete out.reviewFrom;
    return out;
  }

  /** Nhảy tới câu số `no` (màn Review). */
  function jump(run, ex, no) {
    const it = items(ex).find((x) => x.no === Number(no) && x.section === (run && run.section));
    return it ? jumpIdx(run, ex, it.idx) : run;
  }

  function enterReview(run, ex) {
    if (!run || run.section !== 'reading' || !['reading', 'directions'].includes(run.phase)) return run;
    if (!rules(ex, run.mode).readingReview) return run;
    return { ...run, phase: 'review', reviewFrom: run.phase };
  }

  function leaveReview(run) {
    if (!run || run.phase !== 'review') return run;
    const out = { ...run, phase: run.reviewFrom === 'directions' ? 'directions' : 'reading' };
    delete out.reviewFrom;
    return out;
  }

  /**
   * Finish test: hộp xác nhận. Thi thật chỉ nộp được ở phần Reading (Listening chạy theo băng; đề chỉ có Listening thì
   * nộp khi băng hết: listeningDone, kể cả sau khi đóng hộp xác nhận; người học tự bấm Next thì lúc nào cũng được);
   * Luyện nộp lúc nào cũng được.
   */
  function requestFinish(run, ex) {
    if (!run || run.phase === 'confirm' || run.phase === 'partcheck') return run;
    if (run.mode === 'that' && run.section !== 'reading') {
      if (items(ex).some((x) => x.section === 'reading') || (audioDriven(listeningPlan(ex)) && !run.listeningDone)) return run;
    }
    return { ...run, phase: 'confirm', confirmFrom: run.phase };
  }

  function cancelFinish(run) {
    if (!run || run.phase !== 'confirm') return run;
    const from = PHASES.includes(run.confirmFrom) && run.confirmFrom !== 'confirm' ? run.confirmFrom : run.section;
    const out = { ...run, phase: from };
    delete out.confirmFrom;
    return out;
  }

  // ---------- Trả lời, đánh dấu ----------
  /** Câu trả lời được không: cùng phần đang thi, Part chưa xem đáp án (Luyện); trên màn hình chỉ câu của màn đang hiện. */
  function answerable(run, ex, it, its = items(ex)) {
    if (!run || !it || it.section !== run.section) return false;
    if (!['listening', 'reading', 'directions'].includes(run.phase)) return false;
    if ((run.checked || []).includes(it.part)) return false;
    if (isAnswerSheet(ex, its)) return true;
    if (run.phase === 'directions') return false;
    const cur = its[run.idx];
    return !!cur && cur.screen === it.screen;
  }

  /** Chọn đáp án `chosen` (0 = A) cho câu qid; câu không trả lời được hoặc lựa chọn ngoài số đáp án thì giữ nguyên. */
  function answer(run, ex, qid, chosen, now = Date.now()) {
    const its = items(ex);
    const it = its.find((x) => x.id === qid);
    if (!answerable(run, ex, it, its)) return run;
    if (!Number.isInteger(chosen) || chosen < 0 || chosen >= optionCount(it.q)) return run;
    const out = { ...run, answers: { ...(run.answers || {}), [qid]: { chosen, at: iso(now) } } };
    // Chọn đúng ô đã gạch loại: người học đổi ý, bỏ gạch ô đó (ô đang chọn không bao giờ nằm trong danh sách gạch)
    if (run.struck && (run.struck[qid] || []).includes(chosen)) return withStruck(out, qid, run.struck[qid].filter((x) => x !== chosen));
    return out;
  }

  /** run với danh sách ô gạch của qid thay bằng `list` (rỗng: bỏ khoá qid; hết khoá: bỏ cả `struck`). */
  function withStruck(run, qid, list) {
    const struck = { ...(run.struck || {}) };
    if (list.length) struck[qid] = list; else delete struck[qid];
    const out = { ...run };
    if (Object.keys(struck).length) out.struck = struck; else delete out.struck;
    return out;
  }

  /**
   * Luyện: gạch loại ô `opt` (0 = A) của câu qid, bấm lại thì bỏ gạch. Chỉ ở Luyện, chỉ câu đang trả lời được (cùng luật với answer),
   * ô nằm trong số lựa chọn, và không phải ô đang chọn. Chỉ để nhìn: không đổi đáp án, điểm hay kết quả; Thi thật không có (giữ phòng
   * thi như đề thật trên máy).
   */
  function toggleStrike(run, ex, qid, opt) {
    if (!run || run.mode !== 'luyen') return run;
    const its = items(ex);
    const it = its.find((x) => x.id === qid);
    if (!answerable(run, ex, it, its) || !Number.isInteger(opt) || opt < 0 || opt >= optionCount(it.q)) return run;
    const a = (run.answers || {})[qid];
    if (a && a.chosen === opt) return run;
    const cur = (run.struck && run.struck[qid]) || [];
    return withStruck(run, qid, cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt].sort((x, y) => x - y));
  }

  /**
   * Luyện nghe: vị trí mới của băng khi tua `delta` giây từ `t`. Không âm; có độ dài thì chừa 0,5 giây cuối để tua tới cuối tệp không
   * làm băng báo hết và nhảy sang đoạn sau ngoài ý muốn; chưa biết độ dài (0, NaN) thì chỉ chặn dưới.
   */
  function seekTarget(t, delta, duration) {
    const at = Number.isFinite(Number(t)) ? Number(t) : 0;
    const d = Number(duration);
    const to = Math.max(0, at + (Number(delta) || 0));
    return Number.isFinite(d) && d > 0 ? Math.min(to, Math.max(0, d - 0.5)) : to;
  }

  // ---------- Dán lời thoại, chữ đề ----------
  /**
   * Chỗ còn thiếu của đề: { transcript: [số câu Part 1–4 chưa có lời đọc, lời thoại], text: [số câu Part 3–7 chưa có chữ (không prompt, không
   * options)] }. Màn Xem lại chỉ mời dán chữ khi còn chỗ thiếu.
   */
  function fillGaps(ex) {
    const out = { transcript: [], text: [] };
    for (const it of items(ex, null)) {
      const q = it.q, part = Number(it.part);
      if (part >= 1 && part <= 4 && !String(q.transcript || '').trim()) out.transcript.push(it.no);
      if (part >= 3 && !q.prompt && !(Array.isArray(q.options) && q.options.length)) out.text.push(it.no);
    }
    return out;
  }

  /** Buổi và bài trong content/sessions/ của đề (contentKey "e:<mã buổi>:<mã bài>"); đề tự đặt trong ứng dụng, bài khác: null. */
  function contentRef(ex) {
    const m = /^e:([^:]+):([^:]+)$/.exec(String((ex && ex.contentKey) || ''));
    return m ? { sessionId: m[1], exerciseId: m[2] } : null;
  }

  /**
   * Lời báo sau khi dán chữ (kết quả của POST /api/mock/fill): mỗi dòng một ý, dòng bắt đầu bằng ▲ là lưu ý cần đối chiếu. Luôn có dòng
   * nguồn: chữ do người học dán, máy chưa đối chiếu với đề gốc.
   */
  /** Đổi chữ báo kỹ thuật của lõi dán chữ (tools/lib/mock.mjs) sang lời thường cho người học. */
  function plainFill(t) {
    return String(t || '')
      .replace(/\s*\([^()]*(?:--overwrite|transcript;)[^()]*\)/g, '')
      .replace(/schema cho tối đa/g, 'chỉ cho tối đa')
      .replace(/exam\.paper/g, 'bản in (PDF)').replace(/\bvalidator\b/g, 'bộ kiểm tra')
      .replace(/\(chưa có prompt, options\)/g, '(chưa có chữ câu và lựa chọn)')
      .replace(/\(passages\)/g, '').replace(/\bpassage\b/g, 'đoạn văn').replace(/\btranscript\b/g, 'lời thoại')
      .replace(/\s+/g, ' ').trim();
  }
  function fillReport(r) {
    const nos = (l) => (l || []).join(', ');
    const lines = [];
    if (r.dryRun) lines.push('Xem trước, chưa ghi gì.');
    const did = [];
    if ((r.filled || []).length) did.push(`chữ câu ${nos(r.filled)}`);
    if ((r.transcribed || []).length) did.push(`lời đọc câu ${nos(r.transcribed)}`);
    if ((r.scripted || []).length) did.push(`lời thoại câu ${nos(r.scripted)}`);
    if ((r.assigned || []).length) did.push(`đoạn văn cho câu ${nos(r.assigned)}`);
    lines.push(did.length ? `${r.dryRun ? 'Sẽ điền' : 'Đã điền'}: ${did.join('; ')}.` : 'Không có câu nào được điền: kiểm tra lại chữ dán (số câu ở đầu mỗi câu, lựa chọn (A) đến (D), chữ có trong đề này).');
    const kept = (r.skipped || []).filter((x) => /giữ nguyên/.test(x.why || ''));
    if (kept.length) lines.push(`Giữ nguyên câu ${nos(kept.map((x) => x.no))}: đã có chữ.`);
    for (const x of (r.skipped || []).filter((y) => !kept.includes(y))) lines.push(`▲ Câu ${x.no}: ${plainFill(x.why)}`);
    if ((r.unmatched || []).length) lines.push(`▲ Câu ${nos(r.unmatched)} trong chữ dán không có trong đề này.`);
    if (r.breaksBuild) lines.push('▲ Sẽ KHÔNG ghi: đề này chưa có bản in (PDF) nên phải dán đủ chữ của mọi câu trong một lần; dán thiếu thì Nhịp không dựng lại được.');
    for (const n of r.notes || []) if (!(r.breaksBuild && /exam\.paper/.test(n))) lines.push(`▲ ${plainFill(n)}`);
    if (r.built === false) lines.push('▲ Đã ghi vào đề nhưng Nhịp chưa dựng lại được nội dung. Thử lại sau; nếu vẫn vậy, nhờ trợ lý kiểm tra đề.');
    lines.push('▲ Nguồn: chữ bạn dán, máy chưa đối chiếu với đề gốc. Đối chiếu trước khi tin.');
    return lines;
  }

  /** Dòng gợi ý cho câu chỉ nghe (Part 1–2): ô chỉ có chữ cái, nên nói rõ có mấy ô (A–C hoặc A–D). */
  function spokenHint(count) {
    const l = LETTERS.slice(0, Math.max(2, Math.min(LETTERS.length, count)));
    return `Chỉ nghe, chọn ${l.slice(0, -1).join(', ')} hoặc ${l[l.length - 1]}.`;
  }

  /** Mark item for review (chỉ phần Reading): bật, tắt cho câu qid (mặc định câu đang làm). */
  function toggleMark(run, ex, qid) {
    if (!run || run.section !== 'reading' || !['reading', 'review'].includes(run.phase)) return run;
    const its = items(ex);
    const id = qid || (its[run.idx] && its[run.idx].id);
    const it = its.find((x) => x.id === id);
    if (!it || it.section !== 'reading') return run;
    const marked = run.marked || [];
    return { ...run, marked: marked.includes(id) ? marked.filter((x) => x !== id) : [...marked, id] };
  }

  /** Luyện: "mình chắc chắn" cho câu qid (lỗi rất chắc mà sai được gắn cờ trong sổ lỗi sai). */
  function toggleConfident(run, ex, qid) {
    if (!run || run.mode !== 'luyen') return run;
    const its = items(ex);
    const id = qid || (its[run.idx] && its[run.idx].id);
    if (!its.some((x) => x.id === id)) return run;
    const c = run.confident || [];
    return { ...run, confident: c.includes(id) ? c.filter((x) => x !== id) : [...c, id] };
  }

  // ---------- Đồng hồ ----------
  /**
   * Đồng hồ Reading: { remaining (giây, ≥ 0; null khi chưa vào Reading hoặc không giới hạn), elapsed (giây từ lúc vào
   * Reading), expired, autoSubmit (Thi thật hết giờ: tự nộp), warn: '5' | '1' | null (mốc cảnh báo 5 phút, 1 phút) }.
   */
  function tick(run, now = Date.now()) {
    const out = { remaining: null, elapsed: null, expired: false, autoSubmit: false, warn: null };
    if (!run) return out;
    const listen = run.section !== 'reading' && run.deadlines && run.deadlines.listening;
    const stamp = listen ? run.listeningAt : run.readingAt;
    const deadline = listen ? run.deadlines.listening : (run.section === 'reading' && run.deadlines && run.deadlines.reading);
    if (run.section !== 'reading' && !listen) return out;
    if (stamp) out.elapsed = Math.max(0, Math.floor((ms(now) - ms(stamp)) / 1000));
    if (!deadline) return out;
    out.remaining = Math.max(0, Math.ceil((ms(deadline) - ms(now)) / 1000));
    out.expired = out.remaining <= 0;
    out.autoSubmit = out.expired && run.mode === 'that' && !listen;
    const total = (out.elapsed || 0) + out.remaining;
    out.warn = out.remaining <= 60 ? '1' : out.remaining <= 300 && total > 300 ? '5' : null;
    return out;
  }

  /** Đồng hồ phút:giây như phòng thi: "75:00", "4:59" (phút không đổi sang giờ). */
  function clock(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  // ---------- Nộp bài, chấm ----------
  /** Đếm theo phần thi và theo Part từ answers của một lần làm: { listening, reading, parts: { '1': … } }. */
  function breakdownOf(its, answers) {
    const row = () => ({ count: 0, answered: 0, blank: 0, total: 0, correct: 0 });
    const out = { listening: row(), reading: row(), parts: {} };
    for (const it of its) {
      const a = answers[it.id];
      const p = it.part || '?';
      out.parts[p] = out.parts[p] || row();
      for (const r of [out[it.section], out.parts[p]]) {
        r.count += 1;
        if (a && a.chosen >= 0) r.answered += 1; else r.blank += 1;
        if (a && a.correct != null) { r.total += 1; if (a.correct) r.correct += 1; }
      }
    }
    return out;
  }

  /**
   * Lần làm chỉ phủ một phần đề? Điểm 10–990 chỉ có khi lần làm phủ cả đề: mọi câu có đáp án của bài đều có mặt trong
   * answers (câu bỏ trống của Thi thật vẫn có mặt, tính sai). Lần thi trong phòng thi không chọn Part (Thi thật, Luyện cả
   * đề) luôn phủ cả đề; Luyện vài Part (exam.parts) và làm từng câu bỏ dở (answers thiếu câu) là lần làm dở.
   */
  function partialAttempt(ex, a) {
    if (!a || typeof a !== 'object') return false;
    const meta = a.exam && typeof a.exam === 'object' ? a.exam : null;
    if (meta && !(Array.isArray(meta.parts) && meta.parts.length)) return false;
    const answers = a.answers && typeof a.answers === 'object' ? a.answers : {};
    return items(ex, null).some((it) => TA.exercises.keyIdx(it.q) >= 0 && !answers[it.id]);
  }

  /** Điểm ước tính của hai phần theo cài đặt (Cài đặt → Thi thử); tắt, đề chỉ một phần, bảng không có → null. */
  function estimateFrom(b, settings) {
    const st = (settings && settings.exam) || {};
    if (st.showEstimate === false || !b.listening.count || !b.reading.count) return null;
    const table = st.scaleTable || 'pltmax-2024';
    const L = T.estimateSection('L', b.listening.correct, b.listening.total, table);
    const R = T.estimateSection('R', b.reading.correct, b.reading.total, table);
    if (!L || !R) return null;
    const t = T.SCALE_TABLES[table];
    return { listening: L.value, reading: R.value, total: L.value + R.value, table, label: t.label, source: t.source, proportional: L.proportional || R.proportional };
  }

  /**
   * Điểm quy đổi ước tính của một lần làm đề có cả Listening và Reading, theo Cài đặt → Thi thử; dùng chung cho nộp bài trong
   * phòng thi (finish), làm từng câu đề thi thử ở #/quiz và "Chấm lại theo đáp án mới" (rescore). Ghi vào lần làm (khối `exam`
   * của lần thi trong phòng thi; lần làm từng câu: khối `estimate`) và vào listening, reading của bài, để Tiến độ, bảng điểm thi
   * thử và màn so sánh dùng ngay. Tắt ước tính, đề chỉ một phần, bảng không có: không ghi gì (listening, reading của bài giữ giá
   * trị đang có), trả về null. b: đếm theo phần đã tính sẵn (breakdownOf). Gọi trong TA.store.update (sửa ex, attempt tại chỗ).
   */
  function recordEstimate(state, ex, attempt, b = null) {
    if (!ex || !attempt || typeof attempt !== 'object') return null;
    if (partialAttempt(ex, attempt)) return null; // luyện vài Part, làm từng câu bỏ dở: chỉ số câu đúng
    const est = estimateFrom(b || breakdownOf(items(ex, (attempt.exam && attempt.exam.parts) || null), attempt.answers || {}), state && state.settings);
    if (!est) return null;
    const fields = { listening: est.listening, reading: est.reading, table: est.table, proportional: !!est.proportional };
    if (attempt.exam && typeof attempt.exam === 'object') Object.assign(attempt.exam, fields);
    else attempt.estimate = fields;
    Object.assign(ex, { listening: est.listening, reading: est.reading });
    return est;
  }

  /**
   * Nộp bài (gọi trong TA.store.update): chấm từng câu theo đáp án hiện tại (TA.exercises.gradeOf; câu bỏ trống là sai,
   * chosen -1), ghi một lần làm vào attempts như quiz kèm khối `exam`, đặt status 'done', correct, total, minutes, doneAt;
   * điểm ước tính vào listening, reading khi đề có cả hai phần và bật ước tính (biểu đồ Tiến độ dùng ngay); câu sai và
   * câu bỏ trống vào sổ lỗi sai (TA.exercises.applyMistakes); xoá examRun. opts.auto: tự nộp khi hết giờ (thời điểm nộp
   * ghi là hạn chót, kể cả khi người học quay lại trang sau đó).
   * Trả về { attempt, listening, reading, parts, estimate } hoặc null khi không có lần thi dở.
   */
  function finish(state, ex, at = Date.now(), { auto = false } = {}) {
    const run = ex && ex.examRun;
    if (!run || typeof run !== 'object') return null;
    const deadline = run.deadlines && run.deadlines.reading;
    const now = auto && deadline ? Math.min(ms(at), ms(deadline)) : ms(at);
    const its = items(ex);
    const conf = new Set(run.confident || []);
    const marks = new Set(run.marked || []);
    const answers = {};
    for (const it of its) {
      const a = run.answers && run.answers[it.id];
      const chosen = a && Number.isInteger(a.chosen) && a.chosen >= 0 && a.chosen < optionCount(it.q) ? a.chosen : -1;
      const correct = TA.exercises.gradeOf(it.q, chosen);
      if (chosen < 0 && correct == null) continue; // bỏ trống câu chưa có đáp án: không có gì để chấm
      answers[it.id] = { chosen, confident: conf.has(it.id), correct, ...(a && a.at ? { at: a.at } : {}) };
    }
    const sc = TA.exercises.scoreOf(answers);
    const b = breakdownOf(its, answers);
    const secs = Math.max(0, Math.round((ms(now) - ms(run.startedAt)) / 1000));
    const today = U.toISO(new Date(ms(now)));
    const attempt = {
      at: iso(now), answers, correct: sc.correct, total: sc.total, seconds: secs, retry: false, predicted: run.predicted ?? null,
      exam: {
        mode: run.mode === 'luyen' ? 'luyen' : 'that', untimed: !!run.untimed, auto: !!auto,
        ...(run.mode === 'luyen' && (run.parts || run.extra || run.partMinutes) ? { parts: run.parts, extra: run.extra || 0, minutes: run.minutes } : {}),
        ...(run.mode === 'luyen' && run.partMinutes ? { partMinutes: run.partMinutes } : {}),
        ...(run.mode === 'luyen' && run.listenMinutes != null ? { listenMinutes: run.listenMinutes } : {}),
        marked: its.filter((x) => marks.has(x.id)).map((x) => x.id),
        readingSeconds: run.readingAt ? Math.max(0, Math.round((ms(now) - ms(run.readingAt)) / 1000)) : null,
        listening: null, reading: null, table: null, proportional: false, // recordEstimate điền khi có ước tính
      },
    };
    if (run.predictedScore != null) attempt.predictedScore = run.predictedScore;
    ex.attempts = [...(ex.attempts || []), attempt];
    Object.assign(ex, {
      status: 'done', correct: sc.correct, total: sc.total || null,
      minutes: Math.max(1, Math.round(secs / 60)),
      predicted: run.predicted ?? ex.predicted ?? null,
      date: ex.date && ex.date > today ? today : ex.date,
      doneAt: today, updatedAt: iso(now),
    });
    const est = recordEstimate(state, ex, attempt, b);
    const before = new Set((ex.mistakes || []).map((m) => m.id));
    TA.exercises.applyMistakes(state, ex, answers);
    // Lỗi mới: câu đọc bỏ trống khi hết giờ là "thiếu thời gian" (đè cả loại lỗi đề đã ghi); nộp sớm giữ loại lỗi của đề; câu đọc chỉ có trên đề in ghi rõ thay cho "(câu nghe)"
    const ranOut = !!auto || (!!deadline && ms(now) > ms(deadline));
    const byId = new Map(its.map((x) => [x.id, x]));
    const sheet = isAnswerSheet(ex, its);
    for (const m of ex.mistakes || []) {
      const it = !before.has(m.id) && m.qid ? byId.get(m.qid) : null;
      if (!it || it.section !== 'reading') continue;
      if (answers[m.qid] && answers[m.qid].chosen < 0 && ranOut) m.errorType = 'time';
      if (sheet && !it.q.prompt && !it.q.passage) m.q = `Câu ${it.no}: (Part ${it.part || '?'}, trên đề in)`;
    }
    delete ex.examRun;
    return { attempt, ...b, estimate: est };
  }

  /** Các lần thi trong phòng thi (lần làm có khối exam), cũ trước. Chỉ số trong mảng này là `at` của màn kết quả, xem lại. */
  function examAttempts(ex) {
    return ((ex && ex.attempts) || []).filter((x) => x && x.exam && typeof x.exam === 'object');
  }

  /** Lần thi gần nhất trong phòng thi (lần làm có khối exam), hoặc null. */
  function lastAttempt(ex) {
    const a = examAttempts(ex);
    return a.length ? a[a.length - 1] : null;
  }

  /**
   * Lần thi để mở lại một câu (Sổ lỗi sai → "Mở bài"): lần mới nhất mà câu `qid` sai hoặc bỏ trống, không có thì lần mới nhất.
   * Trả chỉ số trong examAttempts(ex), hoặc -1 khi chưa thi lần nào.
   */
  function attemptOfQuestion(ex, qid) {
    const a = examAttempts(ex);
    for (let i = a.length - 1; i >= 0; i--) {
      const r = (a[i].answers || {})[qid];
      if (r && r.correct === false) return i;
    }
    return a.length - 1;
  }

  /** Số liệu của một lần thi cho màn kết quả và xem lại: đếm theo phần, Part; điểm ước tính theo cài đặt hiện tại. */
  function breakdown(ex, attempt, settings) {
    const its = items(ex, (attempt && attempt.exam && attempt.exam.parts) || null);
    const answers = (attempt && attempt.answers) || {};
    const b = breakdownOf(its, answers);
    const marked = new Set((attempt && attempt.exam && attempt.exam.marked) || []);
    return {
      ...b,
      estimate: partialAttempt(ex, attempt) ? null : estimateFrom(b, settings),
      markedWrong: its.filter((x) => marked.has(x.id) && answers[x.id] && answers[x.id].correct === false).map((x) => x.idx),
      readingSecondsPerQuestion: attempt && attempt.exam && attempt.exam.readingSeconds != null && b.reading.answered
        ? Math.round(attempt.exam.readingSeconds / b.reading.answered) : null,
    };
  }

  /**
   * Sau "Chấm lại theo đáp án mới" (TA.exercises.regrade): lần làm chính là lần thi trong phòng thi, hoặc lần làm từng câu
   * (#/quiz) của đề thi thử, thì tính lại điểm ước tính theo số câu đúng mới (recordEstimate: vào lần làm và vào listening,
   * reading của bài). Trả về true khi có đổi.
   */
  function rescore(state, ex) {
    const main = ex ? TA.exercises.latestRun(ex)[0] : null;
    if (!main || !((main.exam && typeof main.exam === 'object') || ex.kind === 'mock')) return false;
    return !!recordEstimate(state, ex, main);
  }

  // ---------- Thống kê màn kết quả: thời gian từng câu, so sánh các lần thi (C3) ----------
  /** Giây: "câu trả lời phút cuối" là câu đọc được chọn (hoặc đổi) trong 2 phút cuối của giờ làm phần đọc. */
  const LAST_MINUTE = 120;

  /**
   * Thời gian của một lần thi trong phòng thi (màn kết quả; giao diện tính một lần rồi ghi nhớ). Mỗi câu chỉ lưu lúc chọn đáp
   * án lần cuối (answers[qid].at), nên thời gian một câu là gần đúng: từ lần chọn liền trước (theo giờ, cùng phần thi) tới lần
   * chọn câu đó; lần chọn đầu của phần tính từ lúc vào phần (Listening: lúc vào phòng thi; Reading: lúc vào Reading). Đổi đáp
   * án thì chỉ còn lần chọn cuối. Giới hạn giờ phần đọc lấy theo đề hiện tại (readingMinutes); Luyện không giới hạn: không có.
   * → null với lần làm không ở phòng thi (làm từng câu, ghi trên giấy: không có mốc giờ); không thì {
   *   perQuestion: { [qid]: giây } (câu đã chọn đáp án mà biết mốc trước đó),
   *   parts: [{ part, section, answered, seconds, avg, longest: { qid, no, idx, seconds }, goal (giây, chỉ khi tự đặt phút) }] theo thứ tự Part,
   *   listening: { seconds, limit (chỉ khi Luyện có đồng hồ phần nghe) } | null (từ lúc vào phòng thi tới lúc vào Reading, đề chỉ có Listening: tới lúc nộp),
   *   reading: { seconds (null: chưa vào), limit (null: không giới hạn), left, over, auto } | null (đề không có câu đọc),
   *   lastMinute: { window, from (ISO), count, correct, wrong, late, nos } | null (không giới hạn giờ, chưa vào Reading),
   *   blank: { count, listening, reading, nos } (câu bỏ trống: chosen -1 hoặc không có lựa chọn),
   * }
   */
  function timing(ex, attempt) {
    const meta = attempt && attempt.exam;
    if (!ex || !meta || typeof meta !== 'object') return null;
    const end = ms(attempt.at);
    if (!Number.isFinite(end)) return null;
    const num = (v) => (v == null || v === '' ? NaN : Number(v));
    const its = items(ex, (meta.parts) || null);
    const answers = attempt.answers && typeof attempt.answers === 'object' ? attempt.answers : {};
    const chosenAt = (it) => { const a = answers[it.id]; return a && a.chosen >= 0 ? ms(a.at) : NaN; };
    const startAt = end - num(attempt.seconds) * 1000;
    const readSecs = num(meta.readingSeconds);
    const readingAt = end - readSecs * 1000; // NaN: chưa vào Reading
    // Thời gian từng câu: theo thứ tự chọn trong mỗi phần thi
    const per = new Map();
    for (const sec of ['listening', 'reading']) {
      let prev = sec === 'reading' ? readingAt : startAt;
      const list = its.filter((x) => x.section === sec && Number.isFinite(chosenAt(x)))
        .map((x) => ({ it: x, t: chosenAt(x) }))
        .sort((a, b) => a.t - b.t || a.it.idx - b.it.idx);
      for (const r of list) {
        if (Number.isFinite(prev)) per.set(r.it.id, Math.max(0, Math.round((r.t - prev) / 1000)));
        prev = r.t;
      }
    }
    const goals = cleanMinutes(meta.partMinutes); // phút tự đặt cho từng Part (Luyện)
    const byPart = new Map();
    for (const it of its) {
      if (!per.has(it.id)) continue;
      const s = per.get(it.id);
      const key = it.part || '?';
      let row = byPart.get(key);
      if (!row) byPart.set(key, (row = { part: it.part, section: it.section, answered: 0, seconds: 0, avg: 0, longest: null }));
      row.answered += 1;
      row.seconds += s;
      if (!row.longest || s > row.longest.seconds) row.longest = { qid: it.id, no: it.no, idx: it.idx, seconds: s };
    }
    const parts = [...byPart.values()].map((r) => ({ ...r, avg: Math.round(r.seconds / r.answered), ...(goals[r.part] && !meta.untimed ? { goal: goals[r.part] * 60 } : {}) }))
      .sort((a, b) => (Number(a.part) || 99) - (Number(b.part) || 99));
    const hasL = its.some((x) => x.section === 'listening');
    const hasR = its.some((x) => x.section === 'reading');
    const listening = hasL && Number.isFinite(startAt)
      ? { seconds: Math.max(0, Math.round(((Number.isFinite(readingAt) ? readingAt : end) - startAt) / 1000)) } : null;
    // Luyện có đồng hồ phần nghe: chỉ luyện phần nghe, hoặc tự đặt phút nghe khi luyện cả hai phần
    const listenMin = meta.untimed ? null : meta.listenMinutes ?? (hasR ? null : meta.minutes);
    if (listening && listenMin != null) listening.limit = listenMin * 60;
    const limitMin = meta.minutes != null ? meta.minutes : readingMinutes(ex);
    const limit = hasR && !meta.untimed ? limitMin * 60 : null;
    const used = Number.isFinite(readSecs) ? Math.max(0, Math.round(readSecs)) : null;
    const reading = hasR ? {
      seconds: used, limit,
      left: limit != null && used != null ? Math.max(0, limit - used) : null,
      over: limit != null && used != null ? Math.max(0, used - limit) : null,
      auto: !!meta.auto,
    } : null;
    let lastMinute = null;
    if (limit != null && Number.isFinite(readingAt)) {
      const deadline = readingAt + limit * 1000;
      const window = Math.min(LAST_MINUTE, limit); // phần đọc 1 phút: cả phần là phút cuối
      const from = deadline - window * 1000;
      const hits = its.filter((x) => x.section === 'reading' && chosenAt(x) >= from);
      lastMinute = {
        window, from: iso(from), count: hits.length,
        correct: hits.filter((x) => answers[x.id].correct === true).length,
        wrong: hits.filter((x) => answers[x.id].correct === false).length,
        late: hits.filter((x) => chosenAt(x) > deadline + 1000).length, // Luyện: chọn sau khi hết giờ (sai số 1 giây của đồng hồ)
        nos: hits.map((x) => x.no),
      };
    }
    const blanks = its.filter((x) => !(answers[x.id] && answers[x.id].chosen >= 0));
    const blank = {
      count: blanks.length,
      listening: blanks.filter((x) => x.section === 'listening').length,
      reading: blanks.filter((x) => x.section === 'reading').length,
      nos: blanks.map((x) => x.no),
    };
    return { perQuestion: Object.fromEntries(per), parts, listening, reading, lastMinute, blank };
  }

  /** Điểm ước tính đã ghi của một lần làm (khối exam của phòng thi, hoặc estimate của lần làm từng câu): { listening, reading } | null. */
  function estimateOf(a, ex = null) {
    if (!a || typeof a !== 'object') return null;
    for (const e of [a.exam, a.estimate]) {
      if (!e || typeof e !== 'object' || e.listening == null || e.reading == null) continue;
      const L = Number(e.listening), R = Number(e.reading);
      // Có đề: điểm do lần làm dở ghi từ bản cũ (luyện vài Part, làm từng câu bỏ dở) không tính
      if (Number.isFinite(L) && Number.isFinite(R)) return ex && partialAttempt(ex, a) ? null : { listening: L, reading: R };
    }
    return null;
  }

  /**
   * Điểm ước tính đang hiện của bài thi thử: { listening, reading } (null khi chưa có). Bản 2.8.0 đến 2.10.0 ghi điểm cả
   * lần Luyện vài Part và lần làm từng câu bỏ dở vào listening, reading của bài, đè điểm lần thi đủ. Khi giá trị đang lưu
   * đúng là điểm của lần làm dở gần nhất có điểm thì lấy điểm của lần làm đủ gần nhất (không có: chưa có điểm). Điểm người
   * học gõ tay (khác điểm của lần làm dở đó) giữ nguyên. Chỉ đọc, không sửa bản ghi nào.
   */
  function shownScore(ex) {
    const L = ex && ex.listening != null ? ex.listening : null;
    const R = ex && ex.reading != null ? ex.reading : null;
    const runs = ex && Array.isArray(ex.attempts) ? ex.attempts.filter((a) => a && !a.retry && !a.paper && estimateOf(a)) : [];
    const last = runs[runs.length - 1];
    if (!last || L == null || R == null || !partialAttempt(ex, last)) return { listening: L, reading: R };
    const s = estimateOf(last);
    if (Number(L) !== s.listening || Number(R) !== s.reading) return { listening: L, reading: R };
    const good = runs.slice().reverse().find((a) => !partialAttempt(ex, a));
    return good ? estimateOf(good) : { listening: null, reading: null };
  }

  /** Bản sao của bài thi thử với điểm đang hiện (shownScore) và lần làm dở không còn mang điểm: cho mockTotal, mockTime. */
  function scoreView(ex) {
    const sc = shownScore(ex);
    const strip = (a) => {
      if (!a || typeof a !== 'object' || !estimateOf(a) || !partialAttempt(ex, a)) return a;
      return { ...a, ...(a.exam && typeof a.exam === 'object' ? { exam: { ...a.exam, listening: null, reading: null } } : {}), ...(a.estimate ? { estimate: null } : {}) };
    };
    return { ...ex, listening: sc.listening, reading: sc.reading, attempts: Array.isArray(ex.attempts) ? ex.attempts.map(strip) : ex.attempts };
  }

  /** Các đề thi thử có điểm đang hiện, theo thứ tự làm (như TA.exercises.mocks nhưng bỏ điểm của lần làm dở). */
  function mocks(state) {
    const key = (e) => { const { day, at } = TA.exercises.mockTime(e); return `${day || ''} ${at}`; };
    const rows = (state && Array.isArray(state.exercises) ? state.exercises : []).filter((e) => e && e.kind === 'mock')
      .map(scoreView).filter((e) => TA.exercises.mockTotal(e) != null);
    return U.sortBy(rows, key);
  }

  /** Cách làm của một lần làm: 'that' (Thi thật), 'luyen' (Luyện), 'quiz' (làm từng câu ở #/quiz). */
  const modeOf = (a) => (a && a.exam && typeof a.exam === 'object' ? (a.exam.mode === 'luyen' ? 'luyen' : 'that') : 'quiz');

  /**
   * Tổng quan lịch sử làm bài: trả { recent, total, summary, byPart, byTest, weekly, hot }.
   * Mỗi lượt tính tối đa HISTORY_CAP_SECONDS (3 giờ) vào tổng thời gian.
   */
  const HISTORY_CAP_SECONDS = 3 * 3600;
  const capped = (s) => Math.min(Number(s) || 0, HISTORY_CAP_SECONDS);

  function history(state, { today = U.todayISO(), days = 90, limit = 15 } = {}) {
    const rows = [];
    const roomRuns = [];
    const qstats = new Map();
    for (const e of state && Array.isArray(state.exercises) ? state.exercises : []) {
      if (!e || typeof e !== 'object' || !Array.isArray(e.attempts) || !e.attempts.length) continue;
      const rooms = examAttempts(e);
      const digit = /^[1-7]$/.test(String(e.scope || '')) ? String(e.scope) : null;
      const hasQs = Array.isArray(e.questions) && e.questions.length > 0;
      const partOf = (qid) => {
        const q = TA.exercises.qById(e, qid);
        const p = q && q.part != null ? String(q.part) : digit;
        return /^[1-7]$/.test(p || '') ? p : null;
      };
      for (const a of e.attempts) {
        if (!a || typeof a !== 'object') continue;
        const t = ms(a.at);
        if (!Number.isFinite(t)) continue;
        const room = !!(a.exam && typeof a.exam === 'object');
        const mode = a.paper ? 'paper' : a.retry ? 'retry' : modeOf(a);
        const parts = {};
        for (const [qid, x] of Object.entries(a.answers && typeof a.answers === 'object' ? a.answers : {})) {
          const p = partOf(qid);
          if (!p || !x || x.correct == null) continue;
          const r = parts[p] || (parts[p] = { correct: 0, total: 0 });
          r.total += 1;
          if (x.correct) r.correct += 1;
        }
        const present = Object.keys(parts).sort();
        // Không chọn Part nào là làm hết đề
        const inExam = room && !a.exam.parts && hasQs ? [...new Set(e.questions.map((q) => partOf(q.id)).filter(Boolean))].sort() : [];
        const scope = room ? (a.exam.parts ? scopeLabel(a.exam.parts) : inExam.length && inExam.length < 7 ? scopeLabel(inExam) : 'Cả đề')
          : present.length === 7 ? 'Cả đề'
          : present.length ? scopeLabel(present)
          : digit ? `Part ${digit}` : e.scope === 'full' ? 'Cả đề' : '';
        const correct = Number.isFinite(Number(a.correct)) && a.correct !== null ? Number(a.correct) : null;
        const total = Number(a.total) > 0 ? Number(a.total) : null;
        const s = estimateOf(a, e);
        const at = room ? rooms.indexOf(a) : -1;
        const row = {
          exId: e.id, title: e.title || '', kind: e.kind || '', at: t, day: U.toISO(new Date(t)), mode, scope,
          correct, total, pct: correct != null && total ? U.pct(correct, total) : null,
          seconds: Number(a.seconds) > 0 ? Math.round(Number(a.seconds)) : null,
          score: s ? s.listening + s.reading : null, parts,
          href: at >= 0 ? `#/exam/${e.id}?view=result&at=${at}` : hasQs ? `#/quiz/${encodeURIComponent(e.id)}` : null,
        };
        rows.push(row);
        if (room) roomRuns.push({ e, a, row });
        if (mode !== 'paper') {
          for (const [qid, x] of Object.entries(a.answers && typeof a.answers === 'object' ? a.answers : {})) {
            if (!x || x.correct == null) continue;
            const key = `${e.id}\u0000${qid}`;
            let w = qstats.get(key);
            if (!w) {
              const q = TA.exercises.qById(e, qid);
              w = { exId: e.id, title: e.title || '', qid, no: q && q.no != null ? q.no : null, part: partOf(qid), done: 0, wrong: 0, lastAt: 0, lastWrong: null, href: null, hrefAt: -1 };
              qstats.set(key, w);
            }
            w.done += 1;
            if (!x.correct) w.wrong += 1;
            if (t >= w.lastAt) {
              w.lastAt = t;
              w.lastWrong = !x.correct;
              w.href = at >= 0 ? `#/exam/${e.id}?view=review&at=${at}#q-${qid}` : hasQs ? `#/quiz/${encodeURIComponent(e.id)}` : null;
            }
          }
        }
      }
    }
    rows.sort((x, y) => y.at - x.at);

    // Theo Part: cộng mọi lượt làm theo từng câu trong cửa sổ ngày; lượt gần nhất và lượt trước đó có Part này
    const since = U.addDays(today, -days);
    const acc = new Map(TA.toeic.PARTS.map((p) => [String(p.id), { part: String(p.id), runs: 0, answered: 0, correct: 0, list: [], secs: 0, timed: 0 }]));
    for (const r of rows) {
      if (r.mode === 'retry' || r.mode === 'paper' || r.day < since) continue;
      for (const [p, x] of Object.entries(r.parts)) {
        const g = acc.get(p);
        if (!g || !x.total) continue;
        g.runs += 1;
        g.answered += x.total;
        g.correct += x.correct;
        g.list.push({ pct: U.pct(x.correct, x.total), day: r.day, title: r.title, href: r.href });
      }
    }
    for (const { e, a, row } of roomRuns) {
      if (row.mode === 'retry' || row.day < since) continue;
      const tm = timing(e, a);
      for (const p of (tm && tm.parts) || []) {
        const g = acc.get(String(p.part));
        if (!g || !p.answered) continue;
        g.secs += p.seconds;
        g.timed += p.answered;
      }
    }
    const byPart = [...acc.values()].map((g) => ({
      part: g.part, runs: g.runs, answered: g.answered, correct: g.correct, pct: U.pct(g.correct, g.answered),
      last: g.list[0] || null, prev: g.list[1] ? g.list[1].pct : null,
      trend: g.list.slice(0, 12).reverse().map((x) => ({ pct: x.pct, day: x.day })),
      avg: g.timed ? Math.round(g.secs / g.timed) : null,
    }));

    // Theo bộ đề / bài: lượt gần nhất, tốt nhất, tổng thời gian
    const tests = new Map();
    for (const r of rows) {
      if (r.mode === 'retry') continue;
      let g = tests.get(r.exId);
      if (!g) {
        const e = state.exercises.find((x) => x && x.id === r.exId);
        const room = e && examAttempts(e).length;
        const hasQs = e && Array.isArray(e.questions) && e.questions.length > 0;
        g = { exId: r.exId, title: r.title, kind: r.kind, runs: 0, last: r, best: { pct: null, score: null }, seconds: 0, trend: [],
          href: room ? `#/exam/${r.exId}` : hasQs ? `#/quiz/${encodeURIComponent(r.exId)}` : null };
        tests.set(r.exId, g);
      }
      g.runs += 1;
      if (r.pct != null && (g.best.pct == null || r.pct > g.best.pct)) g.best.pct = r.pct;
      if (r.score != null && (g.best.score == null || r.score > g.best.score)) g.best.score = r.score;
      g.seconds += capped(r.seconds);
      if (r.pct != null) g.trend.push({ pct: r.pct, day: r.day });
    }
    for (const g of tests.values()) g.trend = g.trend.slice(0, 12).reverse(); // cũ → mới, tối đa 12 lượt gần nhất
    // Tỉ lệ đúng Listening, Reading theo tuần (12 tuần gần nhất, tuần bắt đầu thứ Hai)
    const firstWeek = U.addDays(U.startOfWeek(today), -7 * 11);
    const weeks = Array.from({ length: 12 }, (_, i) => ({ start: U.addDays(firstWeek, 7 * i), L: [0, 0], R: [0, 0], runs: 0 }));
    for (const r of rows) {
      if (r.mode === 'retry' || r.mode === 'paper' || r.day < firstWeek) continue;
      const w = weeks[Math.floor(U.diffDays(firstWeek, r.day) / 7)];
      if (!w) continue;
      w.runs += 1;
      for (const [p, x] of Object.entries(r.parts)) {
        const sec = Number(p) <= 4 ? w.L : w.R;
        sec[0] += x.correct;
        sec[1] += x.total;
      }
    }
    const whole = (v) => (v == null ? null : Math.round(v)); // số nguyên: nhãn biểu đồ không hiện "23.5"
    const weekly = weeks.map((w) => ({ start: w.start, runs: w.runs, L: whole(U.pct(w.L[0], w.L[1])), R: whole(U.pct(w.R[0], w.R[1])) }));
    // Câu hay sai: sai từ 2 lượt trở lên (kể cả làm lại câu sai), nhiều lần sai trước, rồi tỉ lệ sai, rồi mới gần đây
    const hot = [...qstats.values()].filter((w) => w.wrong >= 2)
      .sort((a, b) => b.wrong - a.wrong || b.wrong / b.done - a.wrong / a.done || b.lastAt - a.lastAt)
      .slice(0, 20).map(({ hrefAt, lastAt, ...w }) => ({ ...w, day: U.toISO(new Date(lastAt)) }));
    const inWin = rows.filter((r) => r.day >= since);
    const answered = U.sum(byPart, (p) => p.answered), correct = U.sum(byPart, (p) => p.correct);
    const summary = { days, runs: inWin.length, seconds: U.sum(inWin, (r) => capped(r.seconds)), answered, correct, pct: U.pct(correct, answered) };
    return { recent: rows.slice(0, Math.max(0, limit)), total: rows.length, summary, byPart, byTest: [...tests.values()], weekly, hot };
  }

  /**
   * Điểm thi thử theo thời gian, cũ → mới (gồm lần làm có điểm ước tính và đề chỉ có điểm ghi tay).
   * Mục: { exId, title, at (ms), day, mode: 'that' | 'luyen' | 'quiz' | 'tay', listening, reading, total, attempt }.
   */
  function scoreTimeline(state) {
    const out = [];
    for (const e of state && Array.isArray(state.exercises) ? state.exercises : []) {
      if (!e || typeof e !== 'object') continue;
      let n = 0;
      for (const a of Array.isArray(e.attempts) ? e.attempts : []) {
        if (!a || a.retry || a.paper) continue;
        const s = estimateOf(a, e);
        const t = ms(a.at);
        if (!s || !Number.isFinite(t)) continue;
        n += 1;
        out.push({ exId: e.id, title: e.title || '', at: t, day: U.toISO(new Date(t)), mode: modeOf(a),
          listening: s.listening, reading: s.reading, total: s.listening + s.reading, attempt: a });
      }
      const day = TA.exercises.doneDay(e);
      const v = !n && e.kind === 'mock' ? shownScore(e) : null;
      if (v && v.listening != null && v.reading != null && U.isISODate(day)) {
        out.push({ exId: e.id, title: e.title || '', at: U.parseISO(day).getTime() + 12 * 3600000, day, mode: 'tay',
          listening: Number(v.listening) || 0, reading: Number(v.reading) || 0, total: (Number(v.listening) || 0) + (Number(v.reading) || 0), attempt: null });
      }
    }
    return out.sort((a, b) => a.at - b.at);
  }

  /**
   * So sánh một lần thi với các lần trước (màn kết quả; giao diện tính một lần rồi ghi nhớ) → {
   *   same: các lần làm cùng đề (phòng thi và làm từng câu; không tính làm lại câu sai, kết quả ghi trên giấy), cũ → mới:
   *         { at, mode, correct, total, seconds, listening, reading, score, parts: { [Part]: { correct, total } }, current,
   *           examAt: chỉ số trong examAttempts (lần thi ở phòng thi) | null (lần làm từng câu) },
   *   prevSame: lần ngay trước lần đang xem trong same (null: lần đầu), deltaSame: { correct, listening, reading, score,
   *         parts: { [Part]: chênh số câu đúng } } | null; số câu đúng chỉ so khi hai lần chấm cùng số câu (đáp án không đổi),
   *         điểm chỉ so khi cả hai lần có điểm ước tính,
   *   timeline: scoreTimeline(state), mỗi mục thêm current (mục của lần đang xem),
   *   prev: mục liền trước lần đang xem trong timeline (đề bất kỳ), delta: { listening, reading, total } | null (lần đang xem
   *         không có điểm ước tính, hoặc chưa có mục nào trước).
   * }
   */
  function compare(state, ex, attempt) {
    const runs = (ex && Array.isArray(ex.attempts) ? ex.attempts : [])
      .filter((a) => a && typeof a === 'object' && !a.retry && !a.paper && a.answers && typeof a.answers === 'object');
    const rooms = examAttempts(ex);
    const same = runs.map((a) => {
      const b = breakdownOf(items(ex, (a.exam && a.exam.parts) || null), a.answers);
      const s = estimateOf(a, ex);
      const parts = {};
      for (const [p, r] of Object.entries(b.parts)) parts[p] = { correct: r.correct, total: r.total };
      // examAt: chỉ số trong examAttempts (mở màn kết quả ?at=); null: lần làm từng câu ở #/quiz
      const ix = a.exam && typeof a.exam === 'object' ? rooms.indexOf(a) : -1;
      return { at: a.at, mode: modeOf(a), correct: a.correct ?? null, total: a.total ?? null, seconds: a.seconds ?? null,
        listening: s ? s.listening : null, reading: s ? s.reading : null, score: s ? s.listening + s.reading : null, parts, current: a === attempt,
        examAt: ix >= 0 ? ix : null };
    });
    const k = runs.indexOf(attempt);
    const cur = k >= 0 ? same[k] : null;
    const prevSame = k > 0 ? same[k - 1] : null;
    const diff = (x, y) => (x != null && y != null ? x - y : null);
    let deltaSame = null;
    if (cur && prevSame) {
      const parts = {};
      for (const [p, r] of Object.entries(cur.parts)) {
        const q = prevSame.parts[p];
        if (r.total && q && q.total === r.total) parts[p] = r.correct - q.correct;
      }
      deltaSame = {
        correct: cur.total && cur.total === prevSame.total ? diff(cur.correct, prevSame.correct) : null,
        listening: diff(cur.listening, prevSame.listening), reading: diff(cur.reading, prevSame.reading), score: diff(cur.score, prevSame.score), parts,
      };
    }
    const timeline = scoreTimeline(state).map((r) => ({ ...r, current: !!attempt && r.attempt === attempt }));
    const ci = timeline.findIndex((r) => r.current);
    const at = ms(attempt && attempt.at);
    let prev = null;
    if (ci > 0) prev = timeline[ci - 1];
    else if (ci < 0 && Number.isFinite(at)) prev = [...timeline].reverse().find((r) => r.at < at) || null;
    const now = ci >= 0 ? timeline[ci] : null;
    const delta = now && prev ? { listening: now.listening - prev.listening, reading: now.reading - prev.reading, total: now.total - prev.total } : null;
    return { same, prevSame, deltaSame, timeline, prev, delta };
  }

  // ---------- Tải lại trang ----------
  /**
   * Dựng lại trạng thái sau khi tải lại trang: { run, plan, audioAt, hold, remaining, expired, autoSubmit, needsGesture }.
   * Listening tiếp tục từ audioAt (màn theo mốc cues nếu vị trí nghe đã qua câu đang lưu); Reading giữ hạn chót tuyệt đối
   * (hết giờ khi vắng mặt: autoSubmit ở Thi thật). needsGesture: trình duyệt cần một lần bấm để phát tiếp âm thanh.
   * Luyện: băng đứng ở vùng của một màn trước màn đang lưu (thao tác tay mà vị trí nghe chưa kịp lưu) thì băng tới chỗ của màn
   * (navAudio; hold: vùng băng không được đổi màn), không kéo con trỏ về màn cũ. Thi thật giữ như cũ: màn chỉ đi tới theo băng.
   */
  function resume(ex, now = Date.now()) {
    const saved = ex && ex.examRun;
    if (!saved || typeof saved !== 'object') return null;
    const its = items(ex);
    if (!its.length) return null;
    let run = { ...saved, idx: U.clamp(Math.floor(Number(saved.idx) || 0), 0, its.length - 1) };
    if (!PHASES.includes(run.phase)) run.phase = its[run.idx].section;
    if (run.section !== 'listening' && run.section !== 'reading') run.section = its[run.idx].section;
    const t = tick(run, now);
    let plan = null, audioAt = null, hold = null;
    if (run.section === 'listening') {
      plan = listeningPlan(ex);
      audioAt = audioPoint(run, plan);
      const cues = plan.kind === 'track' || plan.kind === 'tapes' ? cuesOf(plan, audioAt.i) : [];
      if (cues.length) {
        const k = cueIndexAt(plan, audioAt.t, audioAt.i);
        if (k >= 0 && cues[k].idx > run.idx) run = follow(run, ex, cues[k].idx);
      }
      if (run.mode === 'luyen' && ['listening', 'directions'].includes(run.phase) && !run.listeningDone && plan.kind !== 'none') {
        // Phát tiếp từ audioAt: đoạn đang nghỉ (gap) chưa đổi màn, băng theo Part phát từ đầu băng thì hiện Directions (như trình phát)
        const led = followAt(run, ex, plan, audioAt, { start: !audioAt.gap });
        const back = led.section === 'listening' && ['listening', 'directions'].includes(led.phase) && screenRank(led, its) < screenRank(run, its);
        const nav = back ? navAudio(null, run, ex, plan, audioAt) : null;
        if (nav) {
          run = nav.run;
          if (nav.at) audioAt = { i: nav.at.i, t: nav.at.t };
          hold = nav.hold;
        }
      }
    }
    return {
      run, plan, audioAt, hold, remaining: t.remaining, expired: t.expired, autoSubmit: t.autoSubmit,
      needsGesture: !!plan && plan.kind !== 'none' && ['listening', 'directions'].includes(run.phase),
    };
  }

  // ---------- Bàn phím ----------
  /** Next dùng được không: Thi thật mà băng tự chuyển màn (cues, tệp theo câu) thì không; Review, hộp xác nhận: không. */
  function canNext(run, ex, plan) {
    if (!run) return false;
    if (run.phase === 'partcheck') return true;
    if (run.section === 'reading') return run.phase === 'reading' || run.phase === 'directions';
    if (run.phase !== 'listening' && run.phase !== 'directions') return false;
    return run.mode === 'luyen' || isAnswerSheet(ex) || !audioDriven(plan || listeningPlan(ex));
  }

  function canPrev(run, ex) {
    if (!run) return false;
    const after = prev(run, ex);
    return after !== run;
  }

  /**
   * Chữ đề (đoạn văn, câu hỏi) trong phòng thi, luyện và xem lại: địa chỉ web trần là chữ thường như đề giấy, không phải liên kết
   * (bấm nhầm mở trang ngoài giữa giờ thi). Liên kết có chữ riêng ([chữ](địa chỉ)) của người soạn giữ nguyên. → SafeHTML.
   */
  function proseHtml(src) {
    const out = String(TA.markdown.render(src)).replace(/<a href="([^"]*)" target="_blank" rel="noopener">([^<]*)<\/a>/g, (m, h, t) => (h === t ? t : m));
    return TA.h.raw(out);
  }

  /** Câu của màn ba câu được trả lời sau cùng (đủ đáp án mà chưa chọn câu nào: phím chữ đổi câu vừa trả lời, không đổi câu đầu). */
  function lastAnswered(run, scr) {
    let best = null, at = -Infinity;
    for (const x of scr) {
      const a = (run.answers || {})[x.id];
      const t = a ? ms(a.at) : NaN;
      if (a && (best == null || (Number.isFinite(t) ? t : -Infinity) >= at)) { best = x; at = Number.isFinite(t) ? t : -Infinity; }
    }
    return best;
  }

  /**
   * Lệnh của một phím (màn thi chỉ cần bàn phím): A–D hoặc 1–4 chọn đáp án; N, → câu sau; P, ← câu trước (Reading);
   * M đánh dấu; R mở, đóng Review; S "chắc chắn" (Luyện); Enter: đi tiếp ở Directions, nộp ở hộp xác nhận; Esc: đóng hộp
   * xác nhận, rời Review. opts.target: câu nhận đáp án (nhóm lựa chọn đang có tiêu điểm); không có thì câu đang làm,
   * hoặc câu đầu chưa trả lời của màn. → { type, qid?, chosen?, advance? } hoặc null.
   */
  function keyCommand(run, ex, key, { target = null, plan = null } = {}) {
    if (!run) return null;
    const k = String(key || '');
    const up = k.length === 1 ? k.toUpperCase() : k;
    if (run.phase === 'confirm') return k === 'Enter' ? { type: 'finish' } : k === 'Escape' ? { type: 'cancel' } : null;
    if (run.phase === 'partcheck') return k === 'Enter' || up === 'N' || k === 'ArrowRight' ? { type: 'next' } : null;
    const its = items(ex);
    let i = LETTERS.indexOf(up);
    if (i < 0 && /^[1-4]$/.test(up)) i = Number(up) - 1;
    if (i >= 0) {
      if (!['listening', 'reading', 'directions'].includes(run.phase)) return null;
      const sheet = isAnswerSheet(ex, its);
      const scr = screenIdxs(its, run.idx).map((x) => its[x]);
      const it = (target && its.find((x) => x.id === target))
        || (!sheet && scr.length > 1 ? scr.find((x) => !(run.answers || {})[x.id]) || lastAnswered(run, scr) || its[run.idx] : its[run.idx]);
      if (!it || i >= optionCount(it.q) || !answerable(run, ex, it, its)) return null;
      return { type: 'answer', qid: it.id, chosen: i, advance: sheet };
    }
    if (up === 'N' || k === 'ArrowRight') return canNext(run, ex, plan) ? { type: 'next' } : null;
    if (up === 'P' || k === 'ArrowLeft') return canPrev(run, ex) ? { type: 'prev' } : null;
    if (k === 'Enter' && run.phase === 'directions' && canNext(run, ex, plan)) return { type: 'next' };
    if (run.section === 'reading') {
      if (up === 'M' && run.phase === 'reading') return { type: 'mark' };
      if (up === 'R' && rules(ex, run.mode).readingReview) return run.phase === 'review' ? { type: 'leaveReview' } : enterReview(run, ex) !== run ? { type: 'review' } : null;
      if (k === 'Escape' && run.phase === 'review') return { type: 'leaveReview' };
    }
    if (up === 'S' && run.mode === 'luyen' && ['listening', 'reading'].includes(run.phase)) {
      return { type: 'confident', qid: target || (its[run.idx] && its[run.idx].id) };
    }
    return null;
  }

  /**
   * Áp một lệnh của keyCommand (hoặc của nút trên màn thi) lên run → run mới. 'answer' có advance (phiếu trả lời): tô xong
   * thì con trỏ sang câu sau của cùng phần. 'finish' sửa state nên nơi gọi tự xử lý (finish); lệnh lạ: giữ nguyên.
   */
  function apply(run, ex, cmd, now = Date.now()) {
    if (!run || !cmd) return run;
    switch (cmd.type) {
      case 'answer': {
        let out = answer(run, ex, cmd.qid, cmd.chosen, now);
        if (cmd.advance && out !== run) {
          const its = items(ex);
          const it = its.find((x) => x.id === cmd.qid);
          const nx = it && its[it.idx + 1];
          if (nx && nx.section === run.section) out = jumpIdx(out, ex, nx.idx);
        }
        return out;
      }
      case 'next': return next(run, ex, now);
      case 'prev': return prev(run, ex);
      case 'mark': return toggleMark(run, ex, cmd.qid);
      case 'review': return enterReview(run, ex);
      case 'leaveReview': return leaveReview(run);
      case 'ask': return requestFinish(run, ex);
      case 'cancel': return cancelFinish(run);
      case 'confident': return toggleConfident(run, ex, cmd.qid);
      case 'strike': return toggleStrike(run, ex, cmd.qid, cmd.opt);
      case 'jump': return jumpIdx(run, ex, cmd.idx);
      default: return run;
    }
  }

  /** Vị trí câu đang làm trong phần thi: { k (từ 1), n } cho "Question k of n". */
  function position(run, ex) {
    const its = items(ex);
    const it = its[run && run.idx];
    if (!it) return { k: 0, n: 0 };
    const sec = its.filter((x) => x.section === it.section);
    return { k: sec.indexOf(it) + 1, n: sec.length };
  }

  // ---------- Quy ước tên tệp nghe, ảnh của đề (dựng đề: tools/lib/mock.mjs, trang #/mock/new; cùng một mã) ----------
  const NAME_RE = {
    directions: new RegExp(`^(?:.*-)?(?:directions?|huong-?dan)-?(?:(?:part|p)-?)?([1-4])$`),
    passage: /^(?:.*-)?(?:(?:part|p)-?[1-7]-)?(?:q-?)?(\d{2,3})-(\d{2,3})$/,
    questionMarked: /^(?:.*-)?(?:question|number|cau|no|q)-?(\d{1,3})$/,
    questionPart: /^(?:.*-)?(?:part|p)-?[1-7]-(?:q-?)?(\d{1,3})$/,
    questionBare: /^(\d{1,3})$/,
    tape: /^(?:.*-)?(?:lc-?)?(?:part|p)-?([1-4])(?:-[a-z][a-z0-9]*)*$/,
  };
  /** Tên mẫu hiện cho người dùng khi tên tệp nghe không nhận dạng được. */
  const AUDIO_NAME_HELP = [
    'một tệp duy nhất: cả phần nghe (tên tuỳ ý)',
    'part1.mp3, Part_2, p3, LC-Part-4, Test1_Part3: băng theo Part (mỗi Part 1–4 tối đa một tệp)',
    'q7, 07, p2-07, part1-05: tệp của một câu (câu 1–100)',
    'p3-32-34, 32-34, 71-73: tệp của một đoạn hội thoại hoặc bài nói (các câu 32–34…)',
    'directions1, huong-dan-part-2: băng hướng dẫn của Part (đi cùng tệp theo câu hoặc đoạn)',
  ];

  /** Tên không đuôi, không dấu, chữ thường, mọi dấu cách, gạch dưới, chấm thành "-": "Test1_Part 3.mp3" → "test1-part-3". */
  function nameStem(name) {
    const base = String(name ?? '').replace(/\\/g, '/').split('/').pop().replace(/\.[A-Za-z0-9]{1,5}$/, '');
    return U.fold(base).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  /**
   * Phân loại tên tệp theo quy ước (không phân biệt hoa thường, dấu): { kind, … } hoặc null khi không nhận dạng được.
   *   tape       { part }            part1, Part_2, p3, LC-Part-4, Test1_Part3 (đuôi chữ như "-photographs" được)
   *   passage    { part, from, to }  p3-32-34, 32-34, 71-73 (đoạn hội thoại, bài nói; opts.passageParts: Part được phép, mặc định "34")
   *   question   { part, no }        q7, 07, 7, p2-07, part1-05, cau-12 (opts.max: số câu lớn nhất, mặc định 100); số trần chỉ khi cả tên là số:
   *                                   "track-02", "bai-nghe-so-2" không nhận (số thứ tự của đĩa, không chắc là số câu)
   *   directions { part }            directions1, directions-1, huong-dan-part-2
   * Tên có Part ghi rõ mà trái với số câu (part1-12: câu 12 thuộc Part 2) thì không nhận dạng.
   */
  function fileKind(name, { max = 100, passageParts = '34' } = {}) {
    const stem = nameStem(name);
    if (!stem) return null;
    let m = NAME_RE.directions.exec(stem);
    if (m) return { kind: 'directions', part: m[1] };
    const explicit = (/(?:^|-)(?:part|p)-?([1-7])(?=-|$)/.exec(stem) || [])[1] || '';
    m = NAME_RE.passage.exec(stem);
    if (m) {
      const a = Number(m[1]), b = Number(m[2]);
      const part = T.partOfNo(a);
      if (part && a < b && T.partOfNo(b) === part && passageParts.includes(part) && b <= max && (!explicit || explicit === part)) return { kind: 'passage', part, from: a, to: b };
    }
    m = NAME_RE.questionMarked.exec(stem) || NAME_RE.questionPart.exec(stem) || NAME_RE.questionBare.exec(stem);
    if (m) {
      const no = Number(m[1]);
      const part = T.partOfNo(no);
      if (part && no <= max && (!explicit || explicit === part)) return { kind: 'question', part, no };
    }
    m = NAME_RE.tape.exec(stem);
    if (m) return { kind: 'tape', part: m[1] };
    return null;
  }

  const KIND_LABEL = {
    tape: (x) => `băng Part ${x.part}`,
    question: (x) => `câu ${x.no} (Part ${x.part})`,
    passage: (x) => `đoạn câu ${x.from}–${x.to} (Part ${x.part})`,
    directions: (x) => `hướng dẫn Part ${x.part}`,
  };

  /**
   * Xếp các tệp nghe (tên, hoặc { name }) theo tên, không đoán mò. → { layout, items, errors } với
   *   layout: 'none' (không có tệp) | 'single' (một tệp: cả phần nghe) | 'tapes' (băng theo Part) | 'clips' (theo câu, đoạn, kèm
   *           băng hướng dẫn) | 'error' (tên lạ, trộn kiểu, trùng: errors liệt kê, kèm các mẫu tên nhận được)
   *   items:  theo thứ tự đưa vào, { name, kind, part, no?, from?, to?, label } (kind null khi không nhận dạng; một tệp đơn: 'single')
   */
  function arrangeAudio(files) {
    const list = (Array.isArray(files) ? files : []).map((f) => (typeof f === 'string' ? { name: f } : f)).filter((f) => f && f.name != null);
    const items = list.map((f) => {
      const k = list.length > 1 ? fileKind(f.name) : null;
      return { name: String(f.name), kind: list.length === 1 ? 'single' : k ? k.kind : null, ...(k || {}), label: list.length === 1 ? 'cả phần nghe' : k ? KIND_LABEL[k.kind](k) : 'không nhận dạng được' };
    });
    const errors = [];
    const fail = (msg) => { errors.push(msg); return { layout: 'error', items, errors, help: AUDIO_NAME_HELP }; };
    if (!list.length) return { layout: 'none', items, errors, help: AUDIO_NAME_HELP };
    if (list.length === 1) return { layout: 'single', items, errors, help: AUDIO_NAME_HELP };
    const names = (arr) => arr.map((x) => `"${x.name}"`).join(', ');
    const bad = items.filter((x) => !x.kind);
    if (bad.length) return fail(`không nhận dạng được tên tệp nghe: ${names(bad)}. Đổi tên theo một trong các mẫu: ${AUDIO_NAME_HELP.join('; ')}`);
    const tapes = items.filter((x) => x.kind === 'tape');
    const rest = items.filter((x) => x.kind !== 'tape');
    if (tapes.length && rest.length) {
      return fail(`trộn băng theo Part (${names(tapes)}) với tệp theo câu, đoạn hoặc hướng dẫn (${names(rest)}): chọn một kiểu. ${AUDIO_NAME_HELP.slice(1).join('; ')}`);
    }
    if (tapes.length) {
      const seen = new Map();
      for (const x of tapes) seen.set(x.part, [...(seen.get(x.part) || []), x]);
      const dup = [...seen].filter(([, v]) => v.length > 1);
      if (dup.length) return fail(dup.map(([p, v]) => `Part ${p} có ${v.length} tệp (${names(v)}): mỗi Part chỉ một băng`).join('; '));
      return { layout: 'tapes', items, errors, help: AUDIO_NAME_HELP };
    }
    // Theo câu, đoạn, hướng dẫn: không trùng, không chồng
    const qs = items.filter((x) => x.kind === 'question'), ps = items.filter((x) => x.kind === 'passage'), ds = items.filter((x) => x.kind === 'directions');
    const problems = [];
    const dupQ = qs.filter((x, i) => qs.findIndex((y) => y.no === x.no) !== i);
    for (const x of dupQ) problems.push(`câu ${x.no} có hơn một tệp (${names(qs.filter((y) => y.no === x.no))})`);
    const dupD = ds.filter((x, i) => ds.findIndex((y) => y.part === x.part) !== i);
    for (const x of dupD) problems.push(`hướng dẫn Part ${x.part} có hơn một tệp (${names(ds.filter((y) => y.part === x.part))})`);
    for (const a of ps) {
      for (const b of ps) if (a !== b && a.from <= b.to && b.from <= a.to && items.indexOf(a) < items.indexOf(b)) problems.push(`đoạn ${a.from}–${a.to} ("${a.name}") chồng đoạn ${b.from}–${b.to} ("${b.name}")`);
      for (const q of qs) if (q.no >= a.from && q.no <= a.to) problems.push(`câu ${q.no} ("${q.name}") nằm trong đoạn ${a.from}–${a.to} ("${a.name}"): chỉ giữ một tệp`);
    }
    if (problems.length) return fail(problems.join('; '));
    return { layout: 'clips', items, errors, help: AUDIO_NAME_HELP };
  }

  /** Xếp ảnh của đề theo tên: số câu (1–200: ảnh của câu) hoặc đoạn (p3-32-34, 147-148); tên khác là ảnh không gắn câu (item.kind null). */
  function arrangeImages(files) {
    const list = (Array.isArray(files) ? files : []).map((f) => (typeof f === 'string' ? { name: f } : f)).filter((f) => f && f.name != null);
    const items = list.map((f) => {
      const k = fileKind(f.name, { max: 200, passageParts: '3467' });
      const ok = k && (k.kind === 'question' || k.kind === 'passage') ? k : null;
      return { name: String(f.name), kind: ok ? ok.kind : null, ...(ok || {}), label: ok ? KIND_LABEL[ok.kind](ok) : 'không gắn với câu nào' };
    });
    return { items, unnumbered: items.filter((x) => !x.kind) };
  }

  // ---------- Đề không đủ 200 câu: dải câu tuỳ chọn, mẫu mini test (dựng đề: tools/lib/mock.mjs, trang #/mock/new; cùng một mã) ----------
  /**
   * Mẫu mini test (nhiều trung tâm cho làm mini test 100 câu, khoảng 60 phút): số câu GIỮ NHƯ ĐỀ GỐC 200 câu, nên Part suy từ số câu
   * (partOfNo): Nghe 50 (Part 1 câu 1–4, Part 2 câu 7–19, Part 3 câu 32–49, Part 4 câu 71–85), Đọc 50 (Part 5 câu 101–115, Part 6
   * câu 131–138, Part 7 câu 147–173), phần Đọc 35 phút. Chỉ là mẫu mặc định: đổi bằng dải câu (--cau) và số phút (--doc-phut).
   */
  const MINI = Object.freeze({ cau: '1-4,7-19,32-49,71-85,101-115,131-138,147-173', docPhut: 35 });

  /**
   * Dải câu "1-4,7-19,101" (ngăn bằng dấu phẩy, chấm phẩy hoặc dấu cách; nối bằng - – —) → { ok: true, nos, listening, reading, parts, renumbered }
   * hoặc { ok: false, error } (lời tiếng Việt). nos: số câu tăng dần; parts: { '1': số câu, … }. Số câu là số của đề gốc 200 câu (1–200) và Part
   * suy từ số câu (partOfNo): đề đánh số lại từ 1 thì Part không đoán được, người dựng đề ghi số của đề gốc. renumbered: dải 1…N liền nhau (N từ
   * 40 đến 100) đúng kiểu đề mini đánh số lại từ 1, mà theo số của đề gốc thì toàn Part 1–4 (phần nghe): nơi gọi nhắc người dùng, không tự đoán.
   * Câu bị chọn hai lần là lỗi (không đoán ý).
   */
  function parseCau(input) {
    const src = String(input ?? '').normalize('NFC').trim();
    if (!src) return { ok: false, error: 'chưa có số câu nào (vd. 1-4,7-19,101-115)' };
    const where = new Map();
    const toks = src.replace(/\s*([-–—])\s*/g, '$1').split(/[\s,;]+/).filter(Boolean);
    for (const tok of toks) {
      const m = /^(\d{1,4})(?:[-–—](\d{1,4}))?$/.exec(tok);
      if (!m) return { ok: false, error: `"${tok}" không phải số câu hay dải câu (vd. 1-4,7-19,101-115; ngăn các dải bằng dấu phẩy)` };
      const a = Number(m[1]), b = m[2] === undefined ? a : Number(m[2]);
      if (a < 1 || b > 200) return { ok: false, error: `"${tok}": số câu của đề phải từ 1 đến 200 (số câu của đề gốc 200 câu: Part suy từ số câu)` };
      if (a > b) return { ok: false, error: `dải "${tok}" bị ngược: số đầu phải nhỏ hơn số cuối (vd. ${b}-${a})` };
      for (let n = a; n <= b; n++) {
        if (where.has(n)) return { ok: false, error: `câu ${n} bị chọn hai lần ("${where.get(n)}" và "${tok}")` };
        where.set(n, tok);
      }
    }
    const nos = [...where.keys()].sort((x, y) => x - y);
    const parts = {};
    for (const n of nos) { const p = T.partOfNo(n); parts[p] = (parts[p] || 0) + 1; }
    const listening = nos.filter((n) => n <= 100).length;
    const renumbered = nos[0] === 1 && nos[nos.length - 1] === nos.length && nos.length >= 40 && nos.length <= 100;
    return { ok: true, nos, listening, reading: nos.length - listening, parts, renumbered };
  }

  /** Lời ngắn giải thích Thi thật và Luyện trên thẻ đề (khớp ý với màn giới thiệu phòng thi). */
  function modeHint(c) {
    const listen = !!(c && c.listening);
    return {
      that: listen ? 'Thi thật: như ngày thi, băng nghe một lần, hết giờ tự nộp.' : 'Thi thật: như ngày thi, đếm ngược, hết giờ tự nộp.',
      luyen: listen ? 'Luyện: được dừng băng, xem đáp án sau mỗi Part, chọn Part.' : 'Luyện: được dừng, xem đáp án sau mỗi Part, chọn Part.',
    };
  }

  // ---------- Xem lại một lần thi: lọc câu, lưới câu ----------
  /**
   * Trạng thái của một câu trong lần thi (ans: attempt.answers): 'right' | 'wrong' | 'blank' (không chọn) | 'nokey' (đã chọn, đề chưa có đáp án
   * nên chưa chấm: không tô đúng hay sai). Cùng điều kiện với bộ lọc Sai và Bỏ trống của màn Xem lại.
   */
  function reviewState(a) {
    if (!a || !(a.chosen >= 0)) return 'blank';
    return a.correct === true ? 'right' : a.correct === false ? 'wrong' : 'nokey';
  }
  /** Bộ lọc của màn Xem lại: tên → hàm (it) => boolean. marked: Set id câu đã đánh dấu. */
  function reviewKeep(ans, marked) {
    const a = ans || {};
    return {
      all: () => true,
      wrong: (it) => reviewState(a[it.id]) === 'wrong',
      blank: (it) => reviewState(a[it.id]) === 'blank',
      marked: (it) => marked.has(it.id),
    };
  }
  /** Part có câu trong lần thi (chuỗi '1'…'7', tăng dần): chỉ những Part này có nút lọc. */
  function reviewParts(its) {
    return [...new Set((its || []).map((it) => String(it.part)))].filter((p) => /^[1-7]$/.test(p)).sort();
  }
  /** Danh sách câu của màn Xem lại: lọc Sai/Bỏ trống/Đánh dấu rồi lọc Part. Part không có trong lần thi: bỏ qua (mọi Part). */
  function reviewList(its, ans, marked, { filter = 'all', part = '' } = {}) {
    const keep = reviewKeep(ans, marked);
    const p = reviewParts(its).includes(String(part)) ? String(part) : '';
    return (its || []).filter((it) => (!p || String(it.part) === p) && (keep[filter] || keep.all)(it));
  }
  /** Ô của lưới câu: { id, no, part, state, marked } theo đúng thứ tự danh sách đang hiện. */
  function reviewCells(list, ans, marked) {
    return (list || []).map((it) => ({ id: it.id, no: it.no, part: it.part, state: reviewState((ans || {})[it.id]), marked: marked.has(it.id) }));
  }

  // ---------- Bản sửa giải thích của người học ----------
  /**
   * Lớp phủ: `ex.explainEdits = { [id câu]: { text, at } }` nằm TRONG bản ghi bài của người học (kho cục bộ, SQLite cột data), không bao giờ
   * ghi vào `q.explain`: nội dung lớp (content/sessions → data/content.js) chỉ do `node tools/content.mjs` và build sinh ra, ứng dụng không được ghi
   * vào đó, và đồng bộ (content-sync) chỉ ghi đè các trường nội dung (questions, passages…) nên lớp phủ sống sót khi lớp sửa lời giải. Không
   * thêm vùng dữ liệu gốc nên không đổi SCHEMA, makeTracker (đã theo dõi cả bản ghi bài) hay tools/lib/db.mjs; test server.test.mjs giữ
   * vòng đi về SQLite. Hiện ở phòng thi (Xem lại, đáp án sau mỗi Part) và quiz (lúc làm, câu sai); Sổ lỗi sai đọc cùng lớp phủ qua mistakeExplain.
   */
  const EXPLAIN_MAX = 4000;
  /** Lời giải của câu q trong bài ex: { text, mine, at? }; mine = người học đã sửa (hiện nguồn "Bạn sửa"). */
  function explainOf(ex, q) {
    const e = ex && ex.explainEdits && q ? ex.explainEdits[q.id] : null;
    if (e && typeof e.text === 'string' && e.text.trim()) return { text: e.text, mine: true, at: e.at };
    return { text: q && typeof q.explain === 'string' ? q.explain : '', mine: false };
  }
  /** Lời giải cho một lỗi trong Sổ lỗi sai: bản người học sửa (cùng lớp phủ với Xem lại) thắng; không thì bản chép m.explain lúc ghi lỗi. */
  function mistakeExplain(ex, m) {
    const q = ex && m && m.qid ? (ex.questions || []).find((x) => x && x.id === m.qid) : null;
    const w = q ? explainOf(ex, q) : null;
    return w && w.mine ? { text: w.text, mine: true } : { text: (m && m.explain) || '', mine: false };
  }
  /**
   * Lưu bản sửa (ex là bài trong state, gọi trong TA.store.update). text rỗng: bỏ bản sửa (về lời gốc), hết bản sửa thì gỡ cả lớp phủ.
   * Trả false khi câu không có trong đề. Chuẩn hoá xuống dòng, cắt khoảng trắng hai đầu, tối đa EXPLAIN_MAX ký tự.
   */
  function setExplain(ex, qid, text, now = Date.now()) {
    if (!ex || !(ex.questions || []).some((q) => q && q.id === qid)) return false;
    const clean = String(text == null ? '' : text).normalize('NFC').replace(/\r\n?/g, '\n').trim().slice(0, EXPLAIN_MAX).trim();
    if (clean) {
      if (!ex.explainEdits || typeof ex.explainEdits !== 'object') ex.explainEdits = {};
      ex.explainEdits[qid] = { text: clean, at: new Date(now).toISOString() };
    } else if (ex.explainEdits) {
      delete ex.explainEdits[qid];
      if (!Object.keys(ex.explainEdits).length) delete ex.explainEdits;
    }
    return true;
  }

  TA.exam = {
    EXPLAIN_MAX, explainOf, mistakeExplain, setExplain, reviewState, reviewKeep, reviewParts, reviewList, reviewCells, modeHint, READING_MINUTES, GAP, PART_MIN, EXTRA_STEP, EXTRA_MAX, MINUTES_MIN, MINUTES_MAX, PRACTICE_SCOPES, LAST_MINUTE, MINI, parseCau,
    cleanParts, partsFromPick, scopeParts, scopeById, scopeLabel, RATES, toggleStrike, seekTarget, spokenHint, fillGaps, contentRef, fillReport, practiceTime, minuteValue, cleanMinutes, spreadMinutes, runReadingMinutes, history,
    items, screenIdxs, screenAnswered, partOf, optionCount, counts, applicable, examFirst, routeFor, isAnswerSheet, paperOf, mediaSrc, rules, readingMinutes,
    listeningPlan, audioDriven, cuesOf, cueIndexAt, currentCue, playingIdxs, replaySegment, tapeFollow, audioPoint, setAudioAt,
    TAPE_START, screenKey, audioRegion, followAt, screenPlace, navAudio,
    fileKind, arrangeAudio, arrangeImages, AUDIO_NAME_HELP,
    begin, startReading, next, prev, follow, endListening, continueAfterCheck, jump, jumpIdx,
    enterReview, leaveReview, requestFinish, cancelFinish, answerable, answer, toggleMark, toggleConfident,
    tick, clock, finish, examAttempts, lastAttempt, attemptOfQuestion, breakdown, recordEstimate, rescore, resume, canNext, canPrev, keyCommand, proseHtml, apply, position,
    timing, estimateOf, shownScore, scoreView, mocks, partialAttempt, scoreTimeline, compare,
  };
})(window.TA);
