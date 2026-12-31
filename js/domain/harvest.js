/** Khay vớt từ: ứng viên từ vựng sau đề, quiz và chép chính tả (TA.harvest). Chỉ gọi TA.* khác lúc chạy hàm. */
(function (TA) {
  'use strict';

  const MAX = 12;
  const LETTERS = 'ABCDEFGH';
  const set = (s) => new Set(s.split(/\s+/).filter(Boolean));

  const AUX = set('will would shall should can could may might must be am is are was were been being has have had having do does did to not');
  const FUNCTION_WORDS = set(`
    a an the this that these those some any each every no all both few many much more most less least other another such same own
    enough several either neither one none
    i me my mine we us our ours you your yours he him his she her hers it its they them their theirs
    myself yourself himself herself itself ourselves themselves yourselves who whom whose which what whoever whatever whichever
    someone somebody something anyone anybody anything everyone everybody everything nobody nothing
    be am is are was were been being do does did done doing have has had having
    will would shall should can could may might must ought cannot
    about above across after against along amid among around as at before behind below beneath beside besides between beyond by
    concerning despite down during except for from in inside into like near of off on onto opposite out outside over past per
    regarding since than through throughout till to toward towards under underneath unlike until up upon via with within without
    and or but nor so yet if unless because although though while whereas whether once when whenever where wherever why how
    not there here then too also very just only
  `);

  const clean = (t) => String(t ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const lower = (t) => clean(t).toLowerCase().replace(/[’‘]/g, "'");
  const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
  const wordsIn = (s) => String(s).split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x)).length;
  const TOKEN = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
  const bareToken = (t) => lower(t).replace(/'s?$/, '');

  /** Bỏ ký hiệu markdown trong một dòng (giữ gạch dưới của chỗ trống). */
  const plain = (s) => String(s || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*?|==|`/g, '')
    .replace(/^\s*(?:>\s*|[-+]\s+|\d{1,2}\.\s+)/, '')
    .replace(/[ \t]+/g, ' ')
    .trim();

  // ---------- Lemma ----------
  const phraseCache = new WeakMap();
  /** Cụm 2–4 từ của kho học tập (khoá chữ thường). */
  function phrasesOf(learner) {
    if (!learner || !learner.w) return new Set();
    if (phraseCache.has(learner)) return phraseCache.get(learner);
    const out = new Set();
    for (const e of Object.values(learner.w)) {
      for (const pair of (e && Array.isArray(e.c) ? e.c : [])) {
        const k = lower(Array.isArray(pair) ? pair[0] : '');
        const n = k.split(' ').length;
        if (k && n >= 2 && n <= 4) out.add(k);
      }
    }
    phraseCache.set(learner, out);
    return out;
  }
  const entry = (word, core) => (core && TA.dict ? TA.dict.entryOf(word, core) : null);

  /** Khoá của cụm trong lõi hay kho học tập, thử đưa từ đầu và từ cuối về đầu mục; không có thì ''. */
  function phraseKey(tokens, core, learner) {
    const has = (k) => own(core && core.w, k) || own(learner && learner.w, k) || phrasesOf(learner).has(k);
    const base = tokens.map(lower);
    const head = (t) => { const hit = entry(t, core); return hit ? hit.key : t; };
    const tries = [
      base,
      [head(base[0]), ...base.slice(1)],
      [...base.slice(0, -1), head(base[base.length - 1])],
    ];
    for (const t of tries) { const k = t.join(' '); if (has(k)) return k; }
    return '';
  }

  /** Chữ của một đáp án bỏ trợ động từ đứng đầu: "will replace" → ["replace"]. */
  function coreTokens(text) {
    const tokens = plain(text).replace(/^[\s"“'(]+|[\s"”').,;:!?]+$/g, '').split(' ').filter(Boolean);
    while (tokens.length > 1 && AUX.has(lower(tokens[0]))) tokens.shift();
    return tokens;
  }

  /** Đầu mục của một đáp án → { word, surface, multi } | null (quá 4 chữ hoặc ngoài lõi và kho học tập). */
  function lemmaOf(text, { core = null, learner = null } = {}) {
    if (wordsIn(plain(text)) > 4) return null;
    const tokens = coreTokens(text);
    if (!tokens.length) return null;
    const surface = tokens.join(' ');
    if (tokens.length > 1) {
      const word = phraseKey(tokens, core, learner);
      return word ? { word, surface, multi: true } : null;
    }
    const hit = entry(surface, core);
    const key = lower(surface);
    const word = hit ? hit.key : own(learner && learner.w, key) ? key : '';
    return word ? { word, surface, multi: false } : null;
  }

  /** Cả bốn lựa chọn cùng một họ từ (dạng biến đổi hoặc phái sinh). */
  function sameFamily(options, core) {
    const list = (Array.isArray(options) ? options : []).map((o) => lower(coreTokens(o).join(' '))).filter(Boolean);
    if (list.length < 2) return false;
    const groups = list.map((token) => {
      const nodes = new Set([token]);
      if (core && TA.dict) {
        for (const l of TA.dict.inflectionIndex(core).get(token) || []) nodes.add(l);
        const hit = entry(token, core);
        if (hit) nodes.add(hit.key);
      }
      const fam = new Set(nodes);
      for (const n of nodes) {
        if (!own(core && core.w, n)) continue;
        for (const pair of core.w[n].fa || []) if (Array.isArray(pair) && pair[0]) fam.add(lower(pair[0]));
      }
      return { nodes, fam };
    });
    const touch = (a, b) => [...a.fam].some((x) => b.nodes.has(x)) || [...b.fam].some((x) => a.nodes.has(x));
    const seen = new Set([0]);
    const stack = [0];
    while (stack.length) {
      const i = stack.pop();
      groups.forEach((g, j) => { if (!seen.has(j) && touch(groups[i], g)) { seen.add(j); stack.push(j); } });
    }
    return seen.size === groups.length;
  }

  // ---------- Câu ----------
  const HONORIFIC = /\b(Mr|Ms|Mrs|Dr)\./g;
  const DOT = '\u0002';

  /** Tách đoạn văn thành câu; hàng bảng giữ làm một câu, các ô nối bằng " — ". */
  function splitPassage(text) {
    const out = [];
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || /^\|?[\s:|-]*-{3,}[\s:|-]*$/.test(line) || /^[*_]{3,}$/.test(line)) continue;
      if (line.startsWith('|')) {
        const row = line.replace(/^\||\|$/g, '').split('|').map(plain).filter(Boolean).join(' — ');
        if (wordsIn(row) >= 4) out.push(row);
        continue;
      }
      const safe = plain(line).replace(HONORIFIC, `$1${DOT}`);
      for (const s of safe.split(/(?<=[.!?]["”]?)\s+(?=["“(]?[A-Z0-9])/)) {
        const sentence = s.replaceAll(DOT, '.').trim();
        if (wordsIn(sentence) >= 4) out.push(sentence);
      }
    }
    return out;
  }

  const keyIndex = (q) => (q && typeof q.answer === 'string' && q.answer.trim() ? LETTERS.indexOf(q.answer.trim().toUpperCase()) : -1);
  const optionText = (q, i) => (q && Array.isArray(q.options) && typeof q.options[i] === 'string' ? q.options[i].trim() : '');
  const passagesOf = (ex, q) => {
    const all = (ex && Array.isArray(ex.passages) ? ex.passages : []).filter((p) => p && typeof p.text === 'string');
    const mine = all.filter((p) => p.id === q.passage);
    return mine.length || q.passage ? mine : all;
  };

  /** Part 6: câu chứa chỗ trống (no), mọi chỗ trống đã điền đáp án; không thấy thì ''. */
  function blankSentence(ex, q) {
    const no = Number(q && q.no);
    if (!Number.isFinite(no)) return '';
    const byNo = new Map(((ex && ex.questions) || []).map((x) => [Number(x.no), x]));
    const MARK = '\u0001';
    for (const p of passagesOf(ex, q)) {
      const filled = p.text.replace(/\((\d{1,3})\)\s*(?:_{2,}|-{4,})(\.?)/g, (m, n, dot) => {
        const other = byNo.get(Number(n));
        let a = optionText(other, keyIndex(other));
        if (!a) return m;
        const tail = /[.!?]$/.test(a) ? '' : dot;
        // Dấu đánh dấu nằm sau chữ đầu để không phá chỗ tách câu
        if (Number(n) === no) a = `${a[0]}${MARK}${a.slice(1)}`;
        return `${a}${tail}`;
      });
      const hit = splitPassage(filled).find((s) => s.includes(MARK));
      if (hit) return hit.replaceAll(MARK, '');
    }
    return '';
  }

  /** Cắt cửa sổ quanh `surface` cho vừa `max` ký tự, không cắt mất từ. */
  function clip(sentence, surface, max = 260) {
    const s = clean(sentence);
    if (s.length <= max) return s;
    const word = clean(surface);
    const m = word ? new RegExp(`(?<![\\p{L}\\p{N}])${escRe(word)}(?![\\p{L}\\p{N}])`, 'iu').exec(s) : null;
    const at = m ? m.index : Math.max(0, s.toLowerCase().indexOf(word.toLowerCase()));
    const len = Math.min(word.length, max - 2);
    const budget = max - 2;   // chừa hai dấu …
    let start = Math.max(0, at - Math.floor((budget - len) / 2));
    let end = Math.min(s.length, start + budget);
    start = Math.max(0, end - budget);
    if (start > 0 && s[start - 1] !== ' ') {
      const i = s.indexOf(' ', start);
      if (i >= 0 && i < at) start = i + 1;
    }
    if (end < s.length && s[end] !== ' ') {
      const i = s.lastIndexOf(' ', end);
      if (i >= at + len) end = i;
    }
    return `${start > 0 ? '…' : ''}${s.slice(start, end).trim()}${end < s.length ? '…' : ''}`;
  }

  // ---------- Lọc ----------
  function isNumber(word) {
    if (/\d/.test(word)) return true;
    const E = TA.dictation || {};
    const parts = lower(word).split(/[\s-]+/).filter(Boolean);
    return parts.length > 0 && parts.every((p) => own(E.NUMBER_WORDS, p) || own(E.ORDINALS, p));
  }

  /** Tên riêng: đứng sau Mr./Ms./Dr., hoặc viết hoa giữa câu mà lõi không có chữ thường. */
  function isProper(sentence, at, token, core) {
    const before = sentence.slice(0, at);
    if (/\b(Mr|Ms|Mrs|Dr)\.?\s+$/.test(before)) return true;
    const head = before.replace(/[\s"“(]+$/, '');
    if (!/^\p{Lu}/u.test(token) || !head || /[.!?:—|]$/.test(head)) return false;
    return !!core && !own(core.w, bareToken(token));
  }

  function find(sentence, surface) {
    return new RegExp(`(?<![\\p{L}\\p{N}])${escRe(surface)}(?![\\p{L}\\p{N}])`, 'iu').exec(sentence);
  }

  /** Thẻ cùng từ; thẻ vững hoặc từ đã biết thì trả false (bỏ ứng viên). */
  function cardStatus(state, word, surface) {
    if (TA.known && (TA.known.has(state, word) || (surface && TA.known.has(state, surface)))) return false;
    const card = TA.vocab.findDuplicate(state, word);
    if (card && TA.srs.isMature(card)) return false;
    return { existingId: card ? card.id : null };
  }

  /** Ứng viên từ hoặc cụm sau khi lọc chung; bị loại thì null. */
  function wordCandidate(state, lem, sentence, core) {
    if (!lem) return null;
    const tokens = lem.word.split(' ');
    if (tokens.every((t) => FUNCTION_WORDS.has(t)) || isNumber(lem.word) || isNumber(lem.surface)) return null;
    if (!lem.multi && FUNCTION_WORDS.has(lower(lem.surface))) return null;
    const m = find(sentence, lem.surface);
    if (m && !lem.multi && isProper(sentence, m.index, m[0], core)) return null;
    const status = cardStatus(state, lem.word, lem.surface);
    if (!status) return null;
    const l = !lem.multi && core && TA.dict ? TA.dict.levelOf(lem.word, core) || {} : {};
    return {
      type: lem.multi ? 'phrase' : 'word', word: lem.word, surface: lem.surface,
      level: { ...(l.tsl ? { tsl: l.tsl } : {}), ...(l.bsl ? { bsl: l.bsl } : {}) },
      existingId: status.existingId, sentence: clip(sentence, lem.surface),
    };
  }

  // ---------- Part 7 ----------
  function contentTokens(text, core) {
    const out = [];
    for (const m of text.matchAll(TOKEN)) {
      const t = bareToken(m[0]);
      if (t.length < 2 || /\d/.test(t) || FUNCTION_WORDS.has(t) || isProper(text, m.index, m[0], core)) continue;
      out.push(t);
    }
    return out;
  }

  /** Từ, lemma và các đồng nghĩa của một token. */
  function lexeme(token, core) {
    const nodes = new Set([token]);
    const syn = new Set();
    if (core && TA.dict) {
      for (const l of TA.dict.inflectionIndex(core).get(token) || []) nodes.add(l);
      const hit = entry(token, core);
      if (hit) nodes.add(hit.key);
      for (const n of nodes) if (own(core.w, n)) for (const s of [].concat(core.w[n].sy || [])) syn.add(lower(s));
    }
    return { nodes, syn, head: (entry(token, core) || { key: token }).key };
  }
  const meets = (a, b) => [...a.nodes].some((x) => b.nodes.has(x) || b.syn.has(x)) || [...b.nodes].some((x) => a.syn.has(x));

  /** Câu khớp nhất của bài đọc với câu hỏi và đáp án đúng: { a, sentence, score } | null. */
  function bestSentence(ex, q, core) {
    const a = plain(optionText(q, keyIndex(q))).replace(/[.\s]+$/, '');
    if (!a) return null;
    const query = new Map();
    for (const text of [plain(q.prompt), a]) {
      for (const t of contentTokens(text, core)) {
        const lx = lexeme(t, core);
        if (!query.has(lx.head)) query.set(lx.head, lx);
      }
    }
    let best = null;
    for (const p of passagesOf(ex, q)) {
      for (const sentence of splitPassage(p.text)) {
        const have = contentTokens(sentence, core).map((t) => lexeme(t, core));
        const score = [...query.values()].filter((x) => have.some((y) => meets(x, y))).length;
        if (score > (best ? best.score : 0)) best = { a, sentence, score };
      }
    }
    return best;
  }

  /** Cặp diễn đạt { a: đáp án đúng, b: câu trong bài, score } khi trùng ít nhất 2 từ nội dung. */
  function pairOf(ex, q, { core = null } = {}) {
    const hit = bestSentence(ex, q, core);
    return hit && hit.score >= 2 ? { a: hit.a, b: clip(hit.sentence, ''), score: hit.score } : null;
  }

  /** Cụm 2–4 từ có trong lõi hoặc kho học tập, lấy từ các đoạn chữ cho trước. */
  function phrasesIn(texts, core, learner) {
    const out = [];
    const seen = new Set();
    for (const text of texts) {
      for (const chunk of String(text || '').split(/[.,;:!?()—|"“”]+(?:\s|$)|\s[—|-]\s/)) {
        const tokens = chunk.match(TOKEN) || [];
        for (let i = 0; i < tokens.length; i++) {
          for (let n = 4; n >= 2; n--) {
            if (i + n > tokens.length) continue;
            const part = tokens.slice(i, i + n);
            const word = phraseKey(part, core, learner);
            if (!word || seen.has(word)) continue;
            seen.add(word);
            out.push({ lem: { word, surface: part.join(' '), multi: true }, sentence: text });
          }
        }
      }
    }
    return out;
  }

  // ---------- Gom ứng viên ----------
  /** Gộp trùng, xếp: sai mà chắc → TSL → BSL → còn lại; cắt MAX. */
  function rank(list) {
    const byWord = new Map();
    for (const c of list || []) {
      const k = `${c.type === 'pair' ? 'pair' : 'word'}:${c.word}`;
      const prev = byWord.get(k);
      if (!prev) { byWord.set(k, { ...c, wrongs: [...(c.wrongs || [])] }); continue; }
      for (const w of c.wrongs || []) if (!prev.wrongs.some((x) => x.word === w.word && x.qid === w.qid)) prev.wrongs.push(w);
      prev.confident = prev.confident || c.confident;
      prev.family = prev.family || c.family;
      if (!prev.extraWrong && c.extraWrong) prev.extraWrong = c.extraWrong;
    }
    const tier = (c) => (c.confident ? 0 : c.level && c.level.tsl ? 1 : c.level && c.level.bsl ? 2 : 3);
    return [...byWord.values()]
      .map((c, i) => ({ c, i }))
      .sort((a, b) => tier(a.c) - tier(b.c) || a.i - b.i)
      .slice(0, MAX)
      .map((x) => x.c);
  }

  /** Ứng viên từ một lần làm đề hay quiz: câu sai hoặc đã đánh dấu của Part 5, 6, 7. */
  function fromAttempt(state, ex, attempt, { core = null, learner = null } = {}) {
    const out = [];
    if (!ex || !attempt) return out;
    const marked = new Set((attempt.exam && attempt.exam.marked) || []);
    const answers = attempt.answers || {};
    for (const q of Array.isArray(ex.questions) ? ex.questions : []) {
      const ans = q && answers[q.id];
      if (!ans || ans.correct == null || (ans.correct !== false && !marked.has(q.id))) continue;
      const part = TA.exam.partOf(ex, q);
      if (!['5', '6', '7'].includes(part) || !Array.isArray(q.options) || !q.options.length) continue;
      const answer = optionText(q, keyIndex(q));
      if (!answer) continue;
      const confident = !!ans.confident && ans.correct === false;
      const source = { kind: 'exam', id: ex.id, title: ex.title || '', part, qid: q.id };
      const base = (word) => ({ key: `${q.id}|${word}`, confident, order: out.length, source, sessionId: ex.sessionId || null });
      const add = (cand, extra) => out.push({ ...base(cand.word), ...cand, family: false, wrongs: [], ...extra });

      if (part === '7') {
        const hit = bestSentence(ex, q, core);
        for (const p of phrasesIn([plain(q.prompt), plain(answer), hit ? hit.sentence : ''], core, learner)) {
          const cand = wordCandidate(state, p.lem, p.sentence, core);
          if (cand) add(cand);
        }
        const pair = hit && hit.score >= 2 ? pairOf(ex, q, { core }) : null;
        const status = pair && cardStatus(state, pair.a);
        if (status) {
          add({ type: 'pair', word: pair.a, surface: pair.a, level: {}, existingId: status.existingId, sentence: pair.b, pair: { a: pair.a, b: pair.b } });
        }
        continue;
      }

      let sentence = '';
      if (part === '6') sentence = blankSentence(ex, q);
      else {
        const prompt = plain(q.prompt);
        if (/_{2,}|-{4,}/.test(prompt)) sentence = prompt.replace(/_{2,}|-{4,}/g, () => answer);
      }
      if (!sentence) continue;
      const cand = wordCandidate(state, lemmaOf(answer, { core, learner }), sentence, core);
      if (!cand) continue;
      const family = sameFamily(q.options, core);
      const chosen = ans.correct === false ? optionText(q, ans.chosen) : '';
      const wrongs = chosen && ans.chosen !== keyIndex(q)
        ? [{ word: chosen, part, qid: ex.id ? `${ex.id}:${q.id}` : q.id }] : [];
      let extraWrong = null;
      if (wrongs.length && !family) {
        const other = wordCandidate(state, lemmaOf(chosen, { core, learner }), sentence, core);
        // Câu hiển thị chứa đáp án đúng chứ không chứa từ này, nên apply không lấy làm ví dụ hay ngữ cảnh
        if (other && other.word !== cand.word) extraWrong = { ...base(other.word), ...other, sentence: cand.sentence, insteadOf: cand.word, family: false, wrongs: [] };
      }
      add(cand, { family, wrongs, ...(extraWrong ? { extraWrong } : {}) });
    }
    return rank(out);
  }

  /** Ứng viên từ từ chép sai: progress[i].wrong gộp `extra` (chỉ số câu → Set|Array từ sai lần đầu). */
  function fromDictation(state, rec, { core = null, learner = null, only, extra } = {}) {
    const out = [];
    if (!rec || !Array.isArray(rec.segments)) return out;
    const missed = (extra && extra.missedBySeg) || extra || {};
    const progress = rec.progress || {};
    const ids = only ? [...only] : [...new Set([...Object.keys(progress), ...Object.keys(missed)])].map(Number);
    const tts = !!rec.media && rec.media.kind === 'tts';
    for (const i of ids) {
      const seg = rec.segments.find((s) => s.i === Number(i));
      if (!seg) continue;
      const eff = TA.dictation && TA.dictation.effective ? TA.dictation.effective(rec, seg) : seg;
      const text = clean(eff.text);
      const wrong = new Set([...((progress[seg.i] && progress[seg.i].wrong) || []), ...(missed[seg.i] || [])].map(bareToken).filter(Boolean));
      const timed = !tts && Number.isFinite(eff.start) && Number.isFinite(eff.end) && eff.start < eff.end;
      const source = { kind: 'dictation', id: rec.id, title: rec.title || '', seg: seg.i, ...(timed ? { start: eff.start, end: eff.end } : {}) };
      for (const token of wrong) {
        const m = find(text, token);
        const surface = m ? m[0] : token;
        if (m && isProper(text, m.index, surface, core)) continue;
        const cand = wordCandidate(state, lemmaOf(surface, { core, learner }), text, core);
        if (!cand) continue;
        out.push({ key: `${seg.i}|${cand.word}`, ...cand, family: false, confident: false, order: out.length, source, sessionId: rec.sessionId || null, wrongs: [] });
      }
    }
    return rank(out);
  }

  // ---------- Lưu ----------
  /** Thêm câu vào thẻ đã có hoặc tạo thẻ mới (không đặt card.source, không nhãn lỗi sai) → { id, created } | null. */
  function apply(state, cand, fill = {}, { today = TA.util.todayISO() } = {}) {
    if (!state || !cand) return null;
    const pair = cand.type === 'pair' ? cand.pair : null;
    const word = clean(pair ? pair.a : cand.word);
    const chosenWrong = !!cand.insteadOf;
    const sentence = pair ? clip(pair.b, '') : chosenWrong ? '' : cand.sentence || '';
    if (!word) return null;
    let card = (cand.existingId && state.vocab.find((v) => v.id === cand.existingId)) || TA.vocab.findDuplicate(state, word);
    const created = !card;
    if (created) {
      const data = { ...(pair ? { meaning: clean(pair.b), meaningLang: 'en', pos: 'phr', note: 'Cặp diễn đạt' } : {}), ...fill };
      delete data.source;
      delete data.id;
      if (data.tags) data.tags = data.tags.filter((t) => t !== 'lỗi sai');
      if (chosenWrong) data.note = data.note || `Chọn nhầm thay cho “${cand.insteadOf}”`;
      card = TA.vocab.add(state, { ...data, word, example: chosenWrong ? data.example || '' : sentence, sessionId: cand.sessionId || null, date: today });
    }
    TA.vocab.addContext(card, { sentence, confirmed: true, source: cand.source, at: today });
    for (const w of cand.wrongs || []) {
      const dup = (card.wrongChoices || []).some((x) => x.word === clean(w.word).slice(0, 60) && x.qid === w.qid && x.at === today);
      if (!dup) TA.vocab.addWrongChoice(card, { ...w, at: today });
    }
    return { id: card.id, created };
  }

  TA.harvest = { MAX, FUNCTION_WORDS, lemmaOf, sameFamily, splitPassage, blankSentence, clip, pairOf, fromAttempt, fromDictation, rank, apply };
})(window.TA);
