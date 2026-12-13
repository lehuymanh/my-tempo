/**
 * Gặp lại trong đề: tìm câu tiếng Anh thật chứa một từ trong các bài người học ĐÃ LÀM XONG (đề ETS, bài tập lớp…).
 * Số lần gặp từ trong ngữ cảnh tương quan với mức học (Uchihara et al., 2019; docs/nghien-cuu-on-tu-vung.md).
 *
 * - Chỉ bài có status 'done': đề chưa làm không bị lộ (câu Part 5 được điền đáp án đúng vào chỗ trống).
 * - Nguồn câu: đề bài có chỗ trống ___ điền bằng lựa chọn đúng (chỉ khi có đáp án, không đoán); đoạn văn Part 6/7 tách
 *   thành câu, chỗ trống "(131) ___" điền bằng lựa chọn đúng của câu 131 (không có đáp án thì bỏ câu đó); câu hỏi Part 3/4/7
 *   và lựa chọn đúng dài từ 3 từ.
 * - So khớp theo TA.vocab.clozeRe (cùng luật với thẻ điền từ: dạng biến đổi, cụm nhiều từ, bỏ phần trong ngoặc).
 * Không gọi mạng; chỉ đọc state.exercises trên máy.
 */
(function (TA) {
  'use strict';

  const LETTERS = 'ABCDEFGH';
  const plain = (md) => String(md || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*?|==|`|^#+\s*|^>\s*|^\s*[-*]\s+|^\s*\|.*\|\s*$/gm, ' ')
    .replace(/[ \t]+/g, ' ');
  const words = (s) => s.split(/\s+/).filter(Boolean).length;
  const answerText = (q) => {
    const i = q && typeof q.answer === 'string' ? LETTERS.indexOf(q.answer.trim().toUpperCase()) : -1;
    return i >= 0 && Array.isArray(q.options) && typeof q.options[i] === 'string' ? q.options[i].trim() : '';
  };
  /** Tách đoạn văn thành câu: theo dòng, rồi theo dấu kết câu trước chữ hoa/ngoặc kép. */
  const sentencesOf = (text) => plain(text).split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+(?=["“(]?[A-Z0-9])/))
    .map((s) => s.trim())
    .filter((s) => words(s) >= 4 && words(s) <= 60 && /[a-z]/.test(s));

  function buildCorpus(exercises) {
    const out = [];
    const seen = new Set();
    const push = (text, ex, part, no) => {
      const t = String(text || '').replace(/\s+/g, ' ').trim();
      if (!t || words(t) < 3 || t.includes('___')) return;
      const k = t.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ text: t, exId: ex.id, exTitle: ex.title || 'Bài tập', part: part ? String(part) : '', no: no ?? null });
    };
    for (const ex of exercises) {
      const qs = Array.isArray(ex.questions) ? ex.questions : [];
      const byNo = new Map(qs.map((q) => [Number(q.no), q]));
      for (const q of qs) {
        const prompt = plain(q.prompt).replace(/\s+/g, ' ').trim();
        if (prompt.includes('___')) {
          const a = answerText(q);
          if (a) push(prompt.replace(/_{3,}/, a), ex, q.part, q.no);
        } else if (prompt) {
          push(prompt, ex, q.part, q.no);
          const a = answerText(q);
          if (a && words(a) >= 3) push(a, ex, q.part, q.no);
        }
      }
      for (const p of Array.isArray(ex.passages) ? ex.passages : []) {
        if (!p || typeof p.text !== 'string' || !p.text.trim()) continue;
        const firstQ = qs.find((q) => q.passage === p.id);
        const part = p.part || (firstQ && firstQ.part) || '';
        // "(131) ___" → lựa chọn đúng của câu 131; không có đáp án thì để nguyên (câu đó bị bỏ vì còn ___)
        const filled = p.text.replace(/\((\d{1,3})\)\s*_{3,}/g, (m, n) => answerText(byNo.get(Number(n))) || m);
        for (const s of sentencesOf(filled)) push(s, ex, part, null);
      }
    }
    return out;
  }

  // Bộ nhớ đệm theo danh sách bài đã làm (id + hash nội dung + số câu): đổi bài thì dựng lại
  let cache = { sig: '', corpus: [], byToken: new Map() };
  function corpusOf(state) {
    const done = (state && Array.isArray(state.exercises) ? state.exercises : []).filter((e) => e && e.status === 'done');
    const sig = done.map((e) => `${e.id}:${e.contentHash || ''}:${(e.questions || []).length}:${(e.passages || []).length}`).join('|');
    if (sig === cache.sig) return cache;
    const corpus = buildCorpus(done);
    const byToken = new Map();
    corpus.forEach((c, i) => {
      for (const tok of new Set(c.text.toLowerCase().match(/[a-z][a-z'’]*/g) || [])) {
        if (!byToken.has(tok)) byToken.set(tok, []);
        byToken.get(tok).push(i);
      }
    });
    cache = { sig, corpus, byToken, exercises: done.length };
    return cache;
  }

  /** Câu ngắn gọn, đủ ý xếp trước (8–28 từ), ưu tiên đa dạng bài; ổn định theo thứ tự trong đề. */
  const score = (c) => {
    const n = words(c.text);
    return (n >= 8 && n <= 28 ? 0 : n < 8 ? 1 : 2) + (c.part === '5' ? -0.5 : 0);
  };

  /**
   * Các câu trong bài đã làm có chứa từ (hoặc dạng biến đổi): { total, exercises, items: [{ text, exId, exTitle, part, no,
   * label }] } (items tối đa `limit`). Từ không làm được (có "/", sb/sth…) hoặc chưa làm bài nào: total 0.
   */
  function find(state, word, { limit = 3 } = {}) {
    const { corpus, byToken, exercises = 0 } = corpusOf(state);
    const empty = { total: 0, exercises, items: [] };
    const w = String(word || '').replace(/[★*]/g, '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!w || !corpus.length || !TA.vocab || !TA.vocab.clozeRe) return empty;
    // Hai cách nói "thin / slim": tìm từng cách, gộp (mỗi câu một lần)
    if (w.includes('/')) {
      const alts = w.split('/').map((x) => x.trim()).filter(Boolean).map((x) => find(state, x, { limit: 50 }));
      const all = [];
      for (const r of alts) for (const it of r.items) if (!all.some((x) => x.text === it.text)) all.push(it);
      return { total: alts.reduce((n, r) => n + r.total, 0), exercises, items: all.slice(0, limit) };
    }
    const re = TA.vocab.clozeRe(w, w, 'iu');   // clozeRe cần câu không rỗng để dựng; regex không phụ thuộc câu
    if (!re) return empty;
    // Thu hẹp bằng token đầu (mọi dạng biến đổi), rồi kiểm cả cụm bằng regex chung
    const first = w.toLowerCase().split(/[\s-]+/)[0];
    const cand = new Set();
    for (const f of TA.vocab.inflections(first)) for (const i of byToken.get(f.toLowerCase()) || []) cand.add(i);
    const hits = [...cand].sort((a, b) => a - b).map((i) => corpus[i]).filter((c) => re.test(c.text));
    const ranked = hits.map((c, i) => ({ c, i })).sort((a, b) => score(a.c) - score(b.c) || a.i - b.i).map((x) => x.c);
    const picked = [];
    const usedEx = new Set();
    for (const c of ranked) if (picked.length < limit && !usedEx.has(c.exId)) { picked.push(c); usedEx.add(c.exId); }
    for (const c of ranked) if (picked.length < limit && !picked.includes(c)) picked.push(c);
    return {
      total: hits.length,
      exercises,
      items: picked.map((c) => ({ ...c, label: `${c.exTitle}${c.part ? ` · Part ${c.part}` : ''}${c.part === '5' && c.no ? ` · câu ${c.no}` : ''}` })),
    };
  }

  /** Câu đã đánh dấu từ: mảng xen kẽ [chữ, từ, chữ, …] cho phần hiển thị (chỉ số lẻ là từ). */
  function parts(text, word) {
    return (TA.vocab && TA.vocab.clozeParts(text, String(word || '').replace(/[★*]/g, '').trim())) || [String(text || '')];
  }

  TA.contexts = { find, parts, buildCorpus, _reset: () => { cache = { sig: '', corpus: [], byToken: new Map() }; } };
})(window.TA = window.TA || {});
