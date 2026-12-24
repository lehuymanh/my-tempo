/**
 * Ghi chú & Nhật ký tiếng Anh liên kết từ vựng FSRS (Chặng O1b).
 *   TA.notes.add(state, data) / update / remove / get / sorted / search
 *   TA.notes.cleanRef(raw) / refKey(ref) / findByRef(state, ref) / upsertByRef(state, ref, text, opts)
 *   TA.notes.dailyPrompt(date, offset)
 *   TA.notes.suggestWords(state, { today, limit, exclude })
 *   TA.notes.matchUsedWords(text, words)
 *   TA.notes.cleanSelection(raw) / extractSentence(fullText, selected)
 */
(function (TA) {
  'use strict';

  const U = TA.util;

  const PROMPTS = [
    { id: 'work-summary', topic: 'Công việc / Học tập', prompt: 'Summarize one task you completed or worked on today in 3–5 sentences.', tip: 'Dùng thì quá khứ đơn và nối câu bằng so, because, hoặc however.' },
    { id: 'email-followup', topic: 'Email công sở', prompt: 'Write a brief email following up on a delayed schedule or requesting an update.', tip: 'Bắt đầu lịch sự (“I hope you are doing well”) và chốt mốc thời gian rõ ràng.' },
    { id: 'meeting-recap', topic: 'Tóm tắt trao đổi', prompt: 'Describe an important agreement or plan from a recent conversation or class.', tip: 'Thử dùng cấu trúc bị động hoặc “We agreed to…” để diễn đạt trang trọng.' },
    { id: 'recommendation', topic: 'Đề xuất cải thiện', prompt: 'Suggest one practical way to improve your workplace, study routine, or local service.', tip: 'Nêu vấn đề trước, rồi đề xuất giải pháp bằng “should” hoặc “recommend + V-ing”.' },
    { id: 'product-review', topic: 'Nhận xét sản phẩm', prompt: 'Explain why you would or would not recommend a tool, app, or book you use often.', tip: 'Đưa ra 1 ưu điểm cụ thể và 1 điểm có thể cải thiện.' },
    { id: 'decision', topic: 'Quyết định gần đây', prompt: 'Describe a recent choice you made and what made you decide that way.', tip: 'So sánh hai phương án bằng “instead of” hoặc “compared to”.' },
    { id: 'problem-solve', topic: 'Xử lý sự cố', prompt: 'Recall a small problem you faced recently and how you resolved it step by step.', tip: 'Kể theo trình tự: First, Next, Finally.' },
    { id: 'customer-reply', topic: 'Phản hồi khách hàng', prompt: 'Write a short, polite apology and solution for a service issue or missed deadline.', tip: 'Dùng “We apologize for the inconvenience” và nêu bước khắc phục cụ thể.' },
    { id: 'learning-note', topic: 'Chiêm nghiệm bài học', prompt: 'Explain one English grammar point or phrase you learned recently in your own words, with 2 example sentences.', tip: 'Tự giải thích lại giúp nhớ sâu hơn đọc lại (generation effect).' },
    { id: 'announcement', topic: 'Thông báo nội bộ', prompt: 'Draft a short office announcement about an upcoming schedule change or event.', tip: 'Nêu rõ: What, When, Where và hành động người đọc cần làm.' },
    { id: 'weekend-plan', topic: 'Kế hoạch sắp tới', prompt: 'Describe what you plan to focus on over the next few days and why it matters.', tip: 'Kết hợp “plan to”, “aim to” hoặc câu điều kiện loại 1.' },
    { id: 'opinion', topic: 'Nêu quan điểm (Q8)', prompt: 'Do you prefer learning alone at your own pace or studying with a group? Give two reasons.', tip: 'Mở đầu rõ quan điểm (“In my view…”), sau đó mỗi lý do 1–2 câu kèm ví dụ nhỏ.' },
  ];

  const MAX_LEN = 60;
  const MAX_WORDS = 4;
  const WORD_RE = /^[A-Za-z]+(?:['\- ][A-Za-z]+)*$/;
  const EDGE_RE = /^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu;
  const REF_KINDS = new Set(['quiz', 'exam', 'dictation', 'sw-speaking', 'sw-writing', 'mistake']);
  const PAPERS = new Set(['lined', 'dot', 'cornell', 'plain']);
  const PART_OPTIONS = [
    { id: 'p1', label: 'Part 1', short: 'P1' },
    { id: 'p2', label: 'Part 2', short: 'P2' },
    { id: 'p3', label: 'Part 3', short: 'P3' },
    { id: 'p4', label: 'Part 4', short: 'P4' },
    { id: 'p5', label: 'Part 5', short: 'P5' },
    { id: 'p6', label: 'Part 6', short: 'P6' },
    { id: 'p7', label: 'Part 7', short: 'P7' },
    { id: 'sw', label: 'Speaking & Writing', short: 'S&W' },
    { id: 'general', label: 'Tổng hợp', short: 'Chung' },
  ];
  const PART_IDS = new Set(PART_OPTIONS.map((p) => p.id));
  const PART_LABEL = Object.fromEntries(PART_OPTIONS.map((p) => [p.id, p.label]));
  const TOPIC_SUGGESTIONS = [
    'Ngữ pháp',
    'Từ vựng',
    'Nghe hiểu',
    'Đọc hiểu',
    'Chiến thuật',
    'Email công sở',
    'Công sở',
    'Lỗi hay sai',
    'Nhật ký',
    'Speaking & Writing',
  ];
  const VOCAB_TAGS = new Set(['từ vựng', 'tu vung', 'tu-vung', 'vocab']);
  const cleanPaper = (p) => (PAPERS.has(p) ? p : 'lined');
  const cleanTopic = (raw) => String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 60);

  function normalizePartToken(raw) {
    const k = U.fold(raw).replace(/\s+/g, '');
    if (!k) return '';
    if (PART_IDS.has(k)) return k;
    const pm = /^(?:part|p)([1-7])$/.exec(k);
    if (pm) return `p${pm[1]}`;
    if (k === 's&w' || k === 'speaking&writing' || k === 'speaking' || k === 'writing' || k === 'noi&viet' || k === 'noiviet') return 'sw';
    if (k === 'tonghop' || k === 'chung' || k === 'all') return 'general';
    return '';
  }

  function cleanParts(raw) {
    const arr = Array.isArray(raw) ? raw : String(raw || '').split(/[,;\n]+/);
    const out = [];
    const seen = new Set();
    for (const item of arr) {
      const id = normalizePartToken(item);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  }

  function inferParts(item = {}) {
    if (!item || typeof item !== 'object') return [];
    const explicit = cleanParts(item.parts);
    if (explicit.length) return explicit;
    const found = new Set();
    if (item.part != null && item.part !== '') {
      const direct = normalizePartToken(typeof item.part === 'number' ? `p${item.part}` : String(item.part));
      if (direct) found.add(direct);
    }
    const tags = Array.isArray(item.tags) ? item.tags.join(' ') : String(item.tags || '');
    const text = U.fold([item.title || '', item.body || '', tags, item.prompt || '', item.topic || '', (item.ref && item.ref.label) || ''].join(' '));
    const pRe = /\b(?:part\s*([1-7])|p([1-7]))\b/g;
    let m;
    while ((m = pRe.exec(text))) {
      found.add(`p${m[1] || m[2]}`);
    }
    if (/\b(?:speaking|writing|s&w|noi\s*&\s*viet|q8\s+opinion|opinion\s+essay|email\s+writing)\b/.test(text)) {
      found.add('sw');
    }
    return PART_OPTIONS.map((p) => p.id).filter((id) => found.has(id));
  }

  function collectTopics(list) {
    const arr = Array.isArray(list) ? list : [];
    const out = [];
    const seen = new Set();
    for (const item of arr) {
      if (!item) continue;
      const t = cleanTopic(item.topic);
      if (!t) continue;
      const k = U.fold(t);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(t);
    }
    return out.sort((a, b) => a.localeCompare(b, 'vi'));
  }

  const CHECK_LINE_RE = /^(\s*[-*+]\s+\[)([ xX])(\](?:\s+|$))/;
  function parseFenceOpen(line) {
    const m = /^(\s{0,3})(`{3,}|~{3,})/.exec(line);
    return m ? { ch: m[2][0], len: m[2].length } : null;
  }
  function isFenceClose(line, fence) {
    const m = new RegExp(`^\\s{0,3}${fence.ch}{${fence.len},}\\s*$`);
    return m.test(line);
  }

  function checklistStats(body) {
    const lines = String(body || '').replace(/\r\n?/g, '\n').split('\n');
    let fence = null;
    let done = 0;
    let total = 0;
    for (const line of lines) {
      if (fence) {
        if (isFenceClose(line, fence)) fence = null;
        continue;
      }
      const open = parseFenceOpen(line);
      if (open) { fence = open; continue; }
      const m = CHECK_LINE_RE.exec(line);
      if (m) {
        total += 1;
        if (m[2].toLowerCase() === 'x') done += 1;
      }
    }
    return { done, total };
  }

  function toggleChecklistLine(body, targetIdx) {
    const src = String(body || '');
    const idxWant = Number(targetIdx);
    if (!Number.isInteger(idxWant) || idxWant < 0) return src;
    const eol = src.includes('\r\n') ? '\r\n' : '\n';
    const lines = src.replace(/\r\n?/g, '\n').split('\n');
    let fence = null;
    let idx = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (fence) {
        if (isFenceClose(line, fence)) fence = null;
        continue;
      }
      const open = parseFenceOpen(line);
      if (open) { fence = open; continue; }
      const m = CHECK_LINE_RE.exec(line);
      if (!m) continue;
      if (idx === idxWant) {
        const nextMark = m[2].toLowerCase() === 'x' ? ' ' : 'x';
        lines[i] = line.replace(CHECK_LINE_RE, `$1${nextMark}$3`);
        return lines.join(eol);
      }
      idx += 1;
    }
    return src;
  }

  const isVocabNote = (n) => !!(n && Array.isArray(n.tags) && n.tags.some((t) => VOCAB_TAGS.has(String(t || '').toLowerCase())));
  function filterByTab(list, tab) {
    const arr = Array.isArray(list) ? list : [];
    const k = String(tab || '').toLowerCase();
    if (!k || k === 'all') return arr;
    if (k === 'journal') return arr.filter((n) => n && n.kind === 'journal');
    if (k === 'vocab') return arr.filter((n) => isVocabNote(n));
    if (k === 'pinned') return arr.filter((n) => n && n.pinned);
    if (k === 'lesson' || k === 'note') return arr.filter((n) => n && n.kind !== 'journal' && !isVocabNote(n));
    return arr;
  }
  const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function dailyPrompt(date = U.todayISO(), offset = 0) {
    let h = 0;
    const s = String(date || '');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    const idx = (((h + (Number(offset) || 0)) % PROMPTS.length) + PROMPTS.length) % PROMPTS.length;
    return PROMPTS[idx];
  }

  function wordCount(text) {
    const m = String(text || '').trim().match(/[\p{L}\p{N}'-]+/gu);
    return m ? m.length : 0;
  }

  function cleanTags(raw) {
    const arr = Array.isArray(raw)
      ? raw
      : String(raw || '').split(/[,;\n]+/);
    const out = [];
    const seen = new Set();
    for (const item of arr) {
      const t = String(item || '').trim().replace(/^#+/, '').trim().toLowerCase().slice(0, 24);
      if (!t || seen.has(t)) continue;
      seen.add(t);
      out.push(t);
      if (out.length >= 8) break;
    }
    return out;
  }

  function cleanTargets(raw) {
    const arr = Array.isArray(raw) ? raw : [];
    const out = [];
    const seen = new Set();
    for (const item of arr) {
      const w = String(item || '').trim().slice(0, 60);
      const k = w.toLowerCase();
      if (!w || seen.has(k)) continue;
      seen.add(k);
      out.push(w);
      if (out.length >= 8) break;
    }
    return out;
  }

  /** Chuẩn hoá liên kết nguồn cho ghi chú 1 dòng gắn câu; trả null nếu thiếu kind/targetId hoặc kind lạ. */
  function cleanRef(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const kind = String(raw.kind || '').trim();
    const targetId = String(raw.targetId || '').trim().slice(0, 120);
    if (!REF_KINDS.has(kind) || !targetId) return null;
    const subId = raw.subId != null ? String(raw.subId).trim().slice(0, 80) : '';
    const label = String(raw.label || '').replace(/\s+/g, ' ').trim().slice(0, 140);
    const hrefRaw = String(raw.href || '').trim();
    const href = /^#\/[^\s"'<>\\]*$/.test(hrefRaw) ? hrefRaw.slice(0, 240) : '';
    return { kind, targetId, subId, label, href };
  }

  /** Khoá nhận diện duy nhất của ref: `${kind}|${targetId}|${subId || ''}`. */
  function refKey(ref) {
    const c = cleanRef(ref);
    return c ? `${c.kind}|${c.targetId}|${c.subId || ''}` : '';
  }

  /** Tìm ghi chú đang gắn với cùng refKey. */
  function findByRef(state, ref) {
    const key = refKey(ref);
    if (!key) return null;
    const list = state && Array.isArray(state.notes) ? state.notes : [];
    return list.find((n) => n && n.ref && refKey(n.ref) === key) || null;
  }

  /** Lưu hoặc xoá ghi chú 1 dòng gắn với nguồn ref (rỗng thì xoá ghi chú cũ nếu có). */
  function upsertByRef(state, ref, text, { sessionId = null, tags = [] } = {}) {
    const clean = cleanRef(ref);
    if (!clean) return null;
    const body = String(text == null ? '' : text).trim();
    const existing = findByRef(state, clean);
    if (!body) {
      if (existing) remove(state, existing.id);
      return null;
    }
    if (existing) {
      const patch = { body, ref: clean };
      if (clean.label) patch.title = clean.label;
      if (sessionId) patch.sessionId = sessionId;
      const mergedTags = cleanTags([...(existing.tags || []), ...cleanTags(tags)]);
      if (mergedTags.length) patch.tags = mergedTags;
      return update(state, existing.id, patch);
    }
    return add(state, {
      kind: 'note',
      title: clean.label,
      body,
      tags,
      sessionId: sessionId || null,
      ref: clean,
    });
  }

  /** Làm sạch 1–4 từ tiếng Anh vừa bôi đen để tạo thẻ nhanh; chuỗi Việt, số hoặc quá dài trả ''. */
  function cleanSelection(raw) {
    let s = String(raw == null ? '' : raw);
    if (s.length > 400) return '';
    try { s = s.normalize('NFKC'); } catch { /* bỏ qua */ }
    s = s.replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
      .replace(/[\u2018\u2019\u201B\u02BC\u2032]/g, '\'')
      .replace(/[\u2010\u2011]/g, '-')
      .replace(/\s+/g, ' ')
      .replace(EDGE_RE, '')
      .trim();
    if (!s || s.length < 2 || s.length > MAX_LEN || !WORD_RE.test(s)) return '';
    return s.split(' ').length <= MAX_WORDS ? s : '';
  }

  /** Trích một câu gọn chứa `selected` trong `fullText` để làm câu ví dụ cho thẻ mới. */
  function extractSentence(fullText, selected) {
    const full = String(fullText || '').replace(/\r/g, '\n').replace(/[ \t]+/g, ' ').trim();
    const sel = cleanSelection(selected) || String(selected || '').trim();
    if (!full || !sel || full.length <= sel.length + 2) return '';
    const chunks = full.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
    const re = !sel.includes(' ')
      ? new RegExp(`(?:^|[^A-Za-z0-9'])${escRe(sel)}(?=$|[^A-Za-z0-9'])`, 'i')
      : new RegExp(escRe(sel).replace(/\s+/g, '\\s+'), 'i');
    // Câu đề còn chỗ trống ("(131) ___", "-------") không làm ví dụ được: tìm câu khác, không có thì để trống
    const hit = chunks.find((c) => re.test(c) && !/_{2,}|-{4,}/.test(c));
    if (!hit) return '';
    if (hit.toLowerCase() === sel.toLowerCase()) return '';
    return hit.length > 220 ? `${hit.slice(0, 217).trim()}…` : hit;
  }

  /** Chọn từ mục tiêu từ sổ từ vựng của người học: ưu tiên từ đang học / hay quên / sắp đến hạn. */
  function suggestWords(state, { today = U.todayISO(), limit = 5, exclude = [] } = {}) {
    const ex = new Set((exclude || []).map((w) => String(w || '').trim().toLowerCase()));
    const pool = (state.vocab || []).filter((c) => {
      if (!c || c.suspended) return false;
      const w = String(c.word || '').trim();
      if (!/[A-Za-z]{2,}/.test(w) || !String(c.meaning || '').trim()) return false;
      return !ex.has(w.toLowerCase());
    });
    const score = (c) => {
      const srs = c.srs || {};
      const isNew = !srs.reps && !srs.last;
      const mature = TA.srs && TA.srs.isMature ? TA.srs.isMature(c) : ((srs.interval || 0) >= 21);
      const tier = !isNew && !mature ? 0 : isNew ? 1 : 2; // Đang nhớ > Mới > Đã vững
      const lapses = Number(srs.lapses) || 0;
      const dueBonus = srs.due && srs.due <= today ? 1 : 0;
      return { tier, lapses, dueBonus, date: c.date || '' };
    };
    const sortedPool = [...pool].sort((a, b) => {
      const sa = score(a), sb = score(b);
      return sa.tier - sb.tier
        || sb.lapses - sa.lapses
        || sb.dueBonus - sa.dueBonus
        || sb.date.localeCompare(sa.date)
        || String(a.word).localeCompare(String(b.word));
    });
    return sortedPool.slice(0, limit).map((c) => ({
      id: c.id,
      word: c.word,
      meaning: c.meaning,
      pos: c.pos || '',
    }));
  }

  /**
   * Chọn từ mục tiêu "Thụ động → Chủ động" (ưu tiên thẻ đang học / độ ổn định FSRS 1–30 / từng quên),
   * xoay mượt theo `seed` trong nhóm đầu tối đa 18 thẻ để đổi 2–3 từ mới mà không sửa `state`.
   */
  function activeTargets(state, { today = U.todayISO(), limit = 3, seed = 0, exclude = [] } = {}) {
    const ex = new Set((exclude || []).map((w) => String(w || '').trim().toLowerCase()));
    const pool = ((state && state.vocab) || []).filter((c) => {
      if (!c || c.suspended) return false;
      const w = String(c.word || '').trim();
      if (!/[A-Za-z]{2,}/.test(w) || !String(c.meaning || '').trim()) return false;
      return !ex.has(w.toLowerCase());
    });
    if (!pool.length) return [];

    const ranked = pool.map((c) => {
      const srs = c.srs || {};
      const isNew = !srs.reps && !srs.last;
      const mature = TA.srs && TA.srs.isMature ? TA.srs.isMature(c) : (!isNew && (srs.interval || 0) >= 21);
      const lapses = Number(srs.lapses) || 0;
      const stab = Number(srs.stability ?? srs.s);
      const midStab = Number.isFinite(stab) && stab >= 1 && stab <= 30;
      const isDue = !isNew && !!srs.due && srs.due <= today;
      const tier = (midStab || (!isNew && !mature) || lapses > 0) ? 0
        : (isDue || isNew) ? 1
        : 2;
      return {
        c,
        tier,
        lapses,
        dueBonus: isDue ? 1 : 0,
        date: c.date || '',
      };
    }).sort((a, b) => a.tier - b.tier
      || b.lapses - a.lapses
      || b.dueBonus - a.dueBonus
      || b.date.localeCompare(a.date)
      || String(a.c.word).localeCompare(String(b.c.word)));

    const window = ranked.slice(0, 18);
    const lim = Math.max(0, Math.min(Number(limit) || 0, window.length));
    if (!lim) return [];

    const s = Math.max(0, Math.floor(Number(seed) || 0));
    const step = Math.max(1, lim);
    const offset = (s * step) % window.length;
    const out = [];
    for (let i = 0; i < lim; i++) {
      const item = window[(offset + i) % window.length];
      out.push({
        id: item.c.id,
        word: item.c.word,
        meaning: item.c.meaning,
        pos: item.c.pos || '',
        tier: item.tier,
      });
    }
    return out;
  }

  /** Kiểm tra xem người học đã dùng những từ mục tiêu nào trong bài viết (hỗ trợ chia đuôi cơ bản). */
  function matchUsedWords(text, words) {
    const raw = String(text || '');
    if (!raw.trim() || !Array.isArray(words) || !words.length) return [];
    const norm = raw.toLowerCase().replace(/[\u2018\u2019]/g, '\'');
    const used = [];
    const seen = new Set();
    for (const item of words) {
      const w = String(typeof item === 'string' ? item : item?.word || '').trim();
      const low = w.toLowerCase();
      if (!w || seen.has(low)) continue;
      let pattern;
      if (!low.includes(' ')) {
        const variants = [escRe(low), `${escRe(low)}(?:s|es|ed|d|ing)`];
        if (/[^aeiou]y$/.test(low)) variants.push(`${escRe(low.slice(0, -1))}(?:ies|ied)`);
        if (/[^e]e$/.test(low)) variants.push(`${escRe(low.slice(0, -1))}(?:ed|ing)`);
        pattern = `(?:^|[^a-z0-9'])(?:${variants.join('|')})(?=$|[^a-z0-9'])`;
      } else {
        pattern = `(?:^|[^a-z0-9'])${escRe(low).replace(/\s+/g, '\\s+')}(?=$|[^a-z0-9'])`;
      }
      if (new RegExp(pattern, 'i').test(norm)) {
        seen.add(low);
        used.push(w);
      }
    }
    return used;
  }

  function add(state, data = {}) {
    if (!Array.isArray(state.notes)) state.notes = [];
    const now = new Date().toISOString();
    const kind = data.kind === 'journal' ? 'journal' : 'note';
    const body = String(data.body || '');
    const targetWords = cleanTargets(data.targetWords);
    const rec = {
      id: data.id || U.uid('nt'),
      kind,
      date: U.isISODate(data.date) ? data.date : U.todayISO(),
      title: String(data.title || '').trim(),
      body,
      prompt: String(data.prompt || '').trim(),
      tags: cleanTags(data.tags),
      parts: cleanParts(data.parts),
      topic: cleanTopic(data.topic),
      targetWords,
      usedWords: matchUsedWords(body, targetWords),
      wordCount: wordCount(body),
      sessionId: data.sessionId || null,
      paper: cleanPaper(data.paper),
      pinned: !!data.pinned,
      createdAt: now,
      updatedAt: now,
    };
    const ref = cleanRef(data.ref);
    if (ref) rec.ref = ref;
    if (data.sample) rec.sample = true;
    state.notes.push(rec);
    return rec;
  }

  function update(state, id, patch = {}) {
    const rec = (state.notes || []).find((n) => n.id === id);
    if (!rec) return null;
    if ('kind' in patch) rec.kind = patch.kind === 'journal' ? 'journal' : 'note';
    if ('date' in patch && U.isISODate(patch.date)) rec.date = patch.date;
    if ('title' in patch) rec.title = String(patch.title || '').trim();
    if ('body' in patch) rec.body = String(patch.body || '');
    if ('prompt' in patch) rec.prompt = String(patch.prompt || '').trim();
    if ('tags' in patch) rec.tags = cleanTags(patch.tags);
    if ('parts' in patch) rec.parts = cleanParts(patch.parts);
    if ('topic' in patch) rec.topic = cleanTopic(patch.topic);
    if ('targetWords' in patch) rec.targetWords = cleanTargets(patch.targetWords);
    if ('sessionId' in patch) rec.sessionId = patch.sessionId || null;
    if ('paper' in patch) rec.paper = cleanPaper(patch.paper);
    if ('pinned' in patch) rec.pinned = !!patch.pinned;
    if ('ref' in patch) {
      const ref = cleanRef(patch.ref);
      if (ref) rec.ref = ref;
      else delete rec.ref;
    }
    rec.usedWords = matchUsedWords(rec.body, rec.targetWords || []);
    rec.wordCount = wordCount(rec.body);
    rec.updatedAt = new Date().toISOString();
    return rec;
  }

  function remove(state, id) {
    const list = state.notes || [];
    const i = list.findIndex((n) => n.id === id);
    if (i < 0) return null;
    return list.splice(i, 1)[0];
  }

  const get = (state, id) => (state.notes || []).find((n) => n.id === id) || null;

  function sorted(state) {
    return [...(state.notes || [])].sort((a, b) =>
      (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)
      || String(b.date || '').localeCompare(String(a.date || ''))
      || String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''))
    );
  }

  function search(list, q) {
    const k = U.fold(q);
    if (!k) return list;
    const terms = k.split(/\s+/).filter(Boolean);
    return list.filter((n) => {
      const hay = U.fold(`${n.title || ''} ${n.body || ''} ${(n.tags || []).join(' ')} ${n.prompt || ''} ${(n.ref && n.ref.label) || ''}`);
      return terms.every((t) => hay.includes(t));
    });
  }

  function unifiedEntries(state) {
    const out = [];
    const notes = (state && Array.isArray(state.notes)) ? state.notes : [];
    for (const n of notes) {
      if (!n) continue;
      const parts = cleanParts(n.parts);
      const inferred = parts.length ? parts : inferParts(n);
      const sourceLabel = n.kind === 'journal' ? 'Nhật ký' : (isVocabNote(n) ? 'Từ vựng' : 'Bài học');
      out.push({
        id: n.id,
        source: 'note',
        sourceLabel,
        kind: n.kind === 'journal' ? 'journal' : 'note',
        date: n.date || '',
        title: n.title || '',
        body: n.body || '',
        prompt: n.prompt || '',
        tags: Array.isArray(n.tags) ? n.tags : [],
        parts: inferred,
        topic: cleanTopic(n.topic),
        targetWords: Array.isArray(n.targetWords) ? n.targetWords : [],
        usedWords: Array.isArray(n.usedWords) ? n.usedWords : [],
        wordCount: Number.isFinite(n.wordCount) ? n.wordCount : wordCount(n.body),
        checklist: checklistStats(n.body),
        paper: cleanPaper(n.paper),
        pinned: !!n.pinned,
        ref: n.ref || null,
        sessionId: n.sessionId || null,
        createdAt: n.createdAt || '',
        updatedAt: n.updatedAt || n.createdAt || n.date || '',
        href: `#/notes?id=${n.id}`,
      });
    }
    const sessions = (state && Array.isArray(state.sessions)) ? state.sessions : [];
    for (const s of sessions) {
      if (!s || !s.notes) continue;
      const cues = String(s.notes.cues || s.notes.cue || '').trim();
      const main = String(s.notes.main || s.notes.notes || '').trim();
      const summary = String(s.notes.summary || '').trim();
      if (!(cues || main || summary)) continue;
      const body = [cues, main, summary].filter(Boolean).join('\n\n');
      const label = (TA.sessions && TA.sessions.label) ? TA.sessions.label(state, s) : (s.title || 'Buổi học');
      out.push({
        id: `session:${s.id}`,
        sessionId: s.id,
        source: 'session',
        sourceLabel: 'Cornell buổi học',
        kind: 'note',
        date: s.date || '',
        title: label,
        body,
        prompt: '',
        tags: [],
        parts: inferParts({ parts: (Array.isArray(s.parts) ? s.parts : []).map((p) => `p${p}`), title: label, body }),
        topic: '',
        targetWords: [],
        usedWords: [],
        wordCount: wordCount(body),
        checklist: checklistStats(main),
        paper: 'cornell',
        pinned: false,
        ref: null,
        createdAt: s.date || '',
        updatedAt: s.updatedAt || s.date || '',
        href: `#/session/${s.id}?tab=notes`,
      });
    }
    return out;
  }

  function filterNotes(list, opts = {}) {
    let arr = Array.isArray(list) ? list : [];
    const { tab, part, topic, q } = opts || {};
    if (tab && tab !== 'all') arr = filterByTab(arr, tab);
    if (part && part !== 'all') {
      const want = normalizePartToken(part);
      if (want) {
        arr = arr.filter((item) => {
          const ps = Array.isArray(item.parts) && item.parts.length ? item.parts : inferParts(item);
          return ps.includes(want);
        });
      }
    }
    if (topic && topic !== 'all') {
      const wantTopic = U.fold(topic);
      arr = arr.filter((item) => U.fold(item.topic || '') === wantTopic);
    }
    const k = U.fold(q || '');
    if (k) {
      const terms = k.split(/\s+/).filter(Boolean);
      arr = arr.filter((n) => {
        const partText = (Array.isArray(n.parts) ? n.parts : []).map((id) => `${id} ${PART_LABEL[id] || ''}`).join(' ');
        const hay = U.fold(`${n.title || ''} ${n.body || ''} ${(n.tags || []).join(' ')} ${n.prompt || ''} ${n.topic || ''} ${n.sourceLabel || ''} ${partText} ${(n.ref && n.ref.label) || ''}`);
        return terms.every((t) => hay.includes(t));
      });
    }
    return arr;
  }

  function sortNotes(list, mode = 'date-desc') {
    const arr = Array.isArray(list) ? [...list] : [];
    const key = String(mode || 'date-desc');
    return arr.sort((a, b) => {
      if (key === 'updated-desc') {
        return String(b.updatedAt || b.createdAt || b.date || '').localeCompare(String(a.updatedAt || a.createdAt || a.date || ''));
      }
      const pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
      if (pinDiff) return pinDiff;
      if (key === 'date-asc') {
        return String(a.date || '').localeCompare(String(b.date || ''))
          || String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
      }
      if (key === 'title-asc') {
        return String(a.title || '').localeCompare(String(b.title || ''), 'vi')
          || String(b.date || '').localeCompare(String(a.date || ''));
      }
      return String(b.date || '').localeCompare(String(a.date || ''))
        || String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
    });
  }

  TA.notes = {
    PROMPTS, PAPERS: [...PAPERS], PART_OPTIONS, TOPIC_SUGGESTIONS,
    cleanPaper, cleanParts, inferParts, collectTopics, cleanTopic,
    checklistStats, toggleChecklistLine,
    unifiedEntries, filterNotes, sortNotes,
    isVocabNote, filterByTab,
    dailyPrompt, wordCount, cleanTags, cleanSelection, extractSentence,
    cleanRef, refKey, findByRef, upsertByRef,
    suggestWords, activeTargets, matchUsedWords, add, update, remove, get, sorted, search,
  };
})(window.TA);
