/**
 * Ngân sách từ điển, tách câu, lọc câu ví dụ, xếp hạng nghĩa, dựng "view" (TA.dictRank).
 * Toàn hàm thuần (không DOM, mạng, state): chạy được khi mở bằng file:// và nạp từ Node bằng loadDomain.
 */
(function (TA) {
  'use strict';

  /** Trần hiển thị, ghi mới và thời gian chờ: giao diện, máy chủ, test cùng đọc. */
  const LIMITS = Object.freeze({
    sensesShown: 3, sensesMax: 6, tabsMax: 3, exPerSense: 1,
    pressShown: 1, pressMax: 2, lookupExShown: 4, lookupExMax: 8, reviewEx: 1,
    collocations: 5, family: 6, synonyms: 5, antonyms: 3, enMax: 140, viMax: 120,
    cliSensesMax: 6, cliExMax: 2, mwSensesMax: 3, mwExPerSense: 1,
    viewBytes: 8192, dictTimeoutMs: 15000, serverTimeoutMs: 12000, sheetMaxPct: 70,
  });

  const POS = ['n', 'v', 'adj', 'adv', 'prep', 'conj', 'phr'];
  const arr = (x) => (Array.isArray(x) ? x : []);
  const uniq = (xs) => [...new Set(xs)];
  const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const escRe = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /** Cắt tại ranh giới từ, dài tối đa n ký tự kể cả dấu …. */
  const cut = (s, n) => {
    const t = oneLine(s);
    if (t.length <= n) return t;
    const c = t.slice(0, n - 1);
    return `${c.slice(0, Math.max(c.lastIndexOf(' '), n - 30)).replace(/[,;:\s]+$/, '')}…`;
  };

  // ---------- Tách câu ----------
  const TITLE = new Set('mr mrs ms mx dr prof sr jr st mt gen sen rep gov rev hon capt lt col sgt fr messrs vs v e.g i.e cf viz approx'.split(' '));
  const NUMREF = new Set('no nos fig p pp vol ch art sec para reg cl'.split(' '));
  const MAYBE = new Set('inc ltd co corp plc llc llp bros etc al a.m p.m u.s u.k e.u u.n jan feb mar apr jun jul aug sep sept oct nov dec mon tue wed thu fri sat sun ave rd blvd dept est min max tel ext'.split(' '));
  const CLOCK_TAIL = /^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|^(January|February|March|April|May|June|July|August|September|October|November|December|GMT|BST|UTC|EST|EDT|ET|PT)\b/;
  const STARTER = /^["“‘'([]*(The|A|An|It|He|She|They|We|You|I|This|That|These|Those|There|In|On|At|For|But|And|So|If|When|While|However|Our|Its|Their|His|Her|As|To|After|Before|Please|All|Each|Some|Many|Most|No|New)\b/;
  const END = /([.!?…]+)(["”’')\]]*)(\s+)/g;

  /** Văn bản → mảng câu; xuống dòng luôn tách, mơ hồ thì không cắt. */
  function splitSentences(text) {
    const out = [];
    for (const block of String(text || '').replace(/\r/g, '').split(/\n+/)) {
      const line = block.replace(/[\u00a0\s]+/g, ' ').trim();
      if (!line) continue;
      let start = 0, m;
      END.lastIndex = 0;
      while ((m = END.exec(line))) {
        const after = line.slice(m.index + m[0].length);
        if (!/^["“‘'([]*[A-Z0-9£$€]/.test(after)) continue;
        if (m[1] === '.') {
          const tok = (/([A-Za-z.]+)$/.exec(line.slice(start, m.index)) || [])[1] || '';
          const t = tok.toLowerCase().replace(/^\.+/, '');
          if (TITLE.has(t)) continue;
          if (NUMREF.has(t) && /^\d/.test(after)) continue;
          if (/^[A-Z]$/.test(tok) && tok !== 'I') continue;
          if ((t === 'a.m' || t === 'p.m') ? CLOCK_TAIL.test(after) : (MAYBE.has(t) || /^([a-z]\.)+[a-z]$/.test(t)) && !STARTER.test(after)) continue;
        }
        out.push(line.slice(start, m.index + m[1].length + m[2].length).trim());
        start = m.index + m[0].length;
      }
      const rest = line.slice(start).trim();
      if (rest) out.push(rest);
    }
    return out;
  }

  // ---------- Lọc câu ví dụ ----------
  const BIZ = /\b(offices?|compan(?:y|ies)|business(?:es)?|meetings?|clients?|customers?|suppliers?|schedules?|flights?|hotels?|airports?|reports?|budgets?|contracts?|managers?|employees?|employers?|staff|departments?|projects?|deliver(?:y|ies)|shipments?|orders?|invoices?|receipts?|conferences?|services?|polic(?:y|ies)|payments?|emails?|documents?|sales|fees?|costs?|deadlines?|products?|venues?|expenses?|refunds?|applicants?|warehouses?|salar(?:y|ies)|tax(?:es)?|VAT|goods|accounts?|banks?|insurance|warrant(?:y|ies)|travel|trips?|bookings?|reservations?|agreements?|proposals?|training|interviews?|markets?|revenue|profits?)\b/gi;
  const BLOCK = /\b(kill(?:s|ed|ing)?|murder\w*|dead|death toll|shoot(?:ing|s)?|shot dead|bomb\w*|war|troops|missiles?|terror\w*|rape\w*|abuse\w*|suicide|massacre|genocide|election|ballot|parliament|MPs?|Trump|Biden|Putin|shock\w*|slams?|blasts?|outrage\w*|scandal|horror|thou|thee|thy|hath|doth|shalt|quoth|forsooth)\b/i;
  // Phân biệt hoa thường để giữ "labour costs", "conservative estimate"
  const PARTY = /\b(Labour (Party|MP|government)|Conservative (Party|MP|government)|Tory|Tories|Republicans?|Democrats?)\b/;
  const DEPENDENT = /^["“‘']?(He|She|They|It|This|That|These|Those|Such|However|But|And|So|Also|Meanwhile|Instead|Otherwise|Then|Here|There)\b/;
  const JUNK = /(https?:|www\.|@\w|_{2,}|\bclick\b|read more|sign up|cookie|\[|\]|\||•|…|\.\.\.)/i;
  const PRESS_MIN_SCORE = 12;

  const formList = (forms, word) => {
    const list = arr(forms).filter((f) => typeof f === 'string' && f.trim());
    return list.length ? list : word ? [word] : [];
  };
  const hasForm = (s, forms) => forms.some((f) => new RegExp(`(?<![\\p{L}'’-])${escRe(f)}(?![\\p{L}'’-])`, 'iu').test(s));
  const textOf = (x) => (typeof x === 'string' ? x : (x && x.text) || '');
  /** Mọi chỗ khớp đều nằm trong tên riêng viết hoa (tên bộ, cơ quan). */
  function onlyInName(s, forms) {
    const re = new RegExp(`(?<![A-Za-z'’-])(?:${forms.map(escRe).join('|')})(?![A-Za-z'’-])`, 'gi');
    return [...s.matchAll(re)].every((m) => /^[A-Z]/.test(m[0]) && (m.index > 0 || /^\s+(?:(?:of|for|and)\s+)?[A-Z]/.test(s.slice(m[0].length))));
  }

  /**
   * Lọc một câu → { ok, score, why }. profile 'press' (mặc định): câu báo, văn bản; 'dict': ví dụ từ điển ngắn.
   */
  function gdexToeicV2(sentence, { forms = [], collocations = [], profile = 'press', word = '' } = {}) {
    const s = oneLine(sentence);
    const press = profile !== 'dict';
    const no = (why, score = -Infinity) => ({ ok: false, score, why });
    const words = s.split(' ').filter((w) => /[A-Za-z0-9]/.test(w));
    const [min, max] = press ? [10, 24] : [6, 20];
    if (words.length < min || words.length > max) return no('độ dài');
    const list = formList(forms, word);
    if (!hasForm(s, list)) return no('không có dạng từ đích');
    const n = (re) => (s.match(re) || []).length;
    if (press) {
      if (!/^["“‘']?[A-Z]/.test(s) || !/[.?!]["”’']?$/.test(s)) return no('mảnh cụt');
      if (n(/\(/g) !== n(/\)/g) || n(/“/g) !== n(/”/g) || n(/"/g) % 2) return no('ngoặc lệch');
    }
    if (JUNK.test(s)) return no('rác giao diện');
    if (BLOCK.test(s) || PARTY.test(s)) return no('chủ đề chặn');
    if (!press) return { ok: true, score: scoreExample(s, word || list[0], list, { collocations }), why: '' };
    if (DEPENDENT.test(s)) return no('phụ thuộc câu trước');
    if (onlyInName(s, list)) return no('chỉ là tên riêng');
    const proper = words.slice(1).filter((w) => /^["“‘'(]?[A-Z][a-z]/.test(w)).length;
    if (proper > 3) return no('quá nhiều tên riêng');
    if (n(/\d[\d,.]*/g) > 3) return no('quá nhiều số');
    if (words.some((w) => /^[A-Z]{6,}$/.test(w.replace(/\W/g, '')))) return no('chữ in hoa');
    let score = 10;
    score += Math.min(3, new Set((s.match(BIZ) || []).map((x) => x.toLowerCase())).size);
    if (words.length >= 12 && words.length <= 20) score += 2;
    if (arr(collocations).map(textOf).some((c) => c.includes(' ') && s.toLowerCase().includes(c.toLowerCase()))) score += 3;
    score -= proper;
    score -= 2 * (s.match(/\b[A-Z]{2,6}s?\b/g) || []).filter((a) => !/^(VAT|UK|US|EU|HR|CEO|PDF|ID)s?$/.test(a)).length;
    if (/[();:]/.test(s)) score -= 1;
    return score >= PRESS_MIN_SCORE ? { ok: true, score, why: '' } : no('dưới ngưỡng', score);
  }

  const bag = (s) => new Set(String(s || '').toLowerCase().match(/[a-z0-9]+/g) || []);
  /** Hai câu trùng nhau: Jaccard tập từ ≥ 0,7 hoặc trùng 40 ký tự đầu. */
  function isDuplicate(a, b) {
    const x = bag(a), y = bag(b);
    const inter = [...x].filter((w) => y.has(w)).length;
    const na = [...x].join(' '), nb = [...y].join(' ');
    return inter / (x.size + y.size - inter || 1) >= 0.7 || (na.startsWith(nb.slice(0, 40)) && Math.min(na.length, nb.length) >= 40);
  }

  const ARCHAIC_EX_RE = /\b(thou|thee|thy|thine|hath|doth|shalt|ere|quoth|alas|hark|forsooth|betwixt|wherefore)\b/i;
  const OFFDOMAIN_EX_RE = /\b(terrorist|terrorists|murder|murdered|parole|hijab|algeria|commute with each other|eigenvalue|polynomial|homomorphism|theorem)\b/i;
  const GENERIC_NAME_EX_RE = /\b(Tom|Mary|Sami|Yanni|Janos|Layla)\b/;
  const VAGUE_START_EX_RE = /^(This|That|It|They)\s+(whole\s+thing|is|was|are|were)\b/i;
  const PRACTICAL_EX_RE = /\b(office|company|meeting|client|customer|schedule|flight|train|hotel|airport|report|budget|contract|manager|employee|staff|department|project|delivery|shipment|order|invoice|receipt|conference|branch|service|policy|ticket|passenger|station|street|traffic|parking|building|store|price|payment|email|document|team|work|business|travel|trip|room|fee|cost|deadline|plan|system|equipment|product|venue|expenses|refund|seminar|applicant|warehouse)\b/i;

  /** Điểm xếp hạng một câu ví dụ (chuỗi hoặc { en }); không loại câu nào. */
  function scoreExample(ex, word = '', forms = null, opts = {}) {
    const o = forms && !Array.isArray(forms) ? forms : opts || {};
    const given = Array.isArray(forms) ? forms : o.forms;
    const collocations = o.collocations;
    const s = oneLine(ex && typeof ex === 'object' ? ex.en : ex);
    if (!s) return -100;
    const words = s.split(' ').filter(Boolean);
    let score = 0;
    if (/^[A-Z“"']/.test(s)) score += 2;
    if (/[.?!]["”']?$/.test(s)) score += 3; else score -= 3;
    if (words.length >= 6 && words.length <= 24) score += 3;
    else if (words.length === 5 || (words.length > 24 && words.length <= 28)) score += 1;
    else if (words.length < 5) score -= 6;
    else score -= 3;
    const ns = norm(s);
    const w = norm(word);
    const validForms = Array.isArray(given) && given.length ? uniq(given.map(norm).filter(Boolean)) : (w ? [w] : []);
    if (validForms.length) {
      const exactHit = validForms.some((f) => new RegExp(`\\b${escRe(f)}\\b`).test(ns));
      if (exactHit) score += 4;
      else if (w && ns.includes(w.length > 4 ? w.slice(0, -1) : w)) score += (Array.isArray(given) && given.length ? -4 : 1);
    }
    if (PRACTICAL_EX_RE.test(s)) score += 3;
    if (Array.isArray(collocations) && collocations.length) {
      const hitCol = collocations.some((c) => {
        const nc = norm(textOf(c));
        return nc && nc.includes(' ') && ns.includes(nc);
      });
      if (hitCol) score += 3;
    }
    if (ARCHAIC_EX_RE.test(s)) score -= 8;
    if (OFFDOMAIN_EX_RE.test(s)) score -= 7;
    if (GENERIC_NAME_EX_RE.test(s)) score -= 4;
    if (words.length < 9 && VAGUE_START_EX_RE.test(s)) score -= 3;
    if (/\[[^\]]{12,}\]|\([^)]{24,}\)/.test(s)) score -= 2;
    return score;
  }

  const EXEMPT_SOURCES = ['nhip-toeic', 'tai-lieu', 'nguoi-hoc'];
  const EXEMPT_KINDS = ['session', 'exam', 'dictation'];
  /** Câu được miễn lọc: kho học tập, bài đã học, người học dán hoặc đã duyệt. */
  function isExempt(ex) {
    if (!ex || typeof ex !== 'object') return false;
    if (ex.confirmed === true) return true;
    const src = ex.source;
    if (typeof src === 'string') return EXEMPT_SOURCES.includes(src);
    return !!src && (src.origin === 'pasted' || EXEMPT_KINDS.includes(src.kind));
  }
  /** Như gdexToeicV2 nhưng nhận cả đối tượng câu và cho câu được miễn lọc đi qua. */
  function acceptExample(ex, opts = {}) {
    const s = oneLine(ex && typeof ex === 'object' ? ex.en || ex.sentence : ex);
    if (s && isExempt(ex)) return { ok: true, score: scoreExample(s, opts.word, opts.forms, opts), why: '' };
    return gdexToeicV2(s, opts);
  }

  // ---------- Xếp hạng nghĩa ----------
  const LABEL_OFF = /\b(obsolete|archaic|rare|dated|military|nautical|sports?|baseball|cricket|football|golf|tennis|slang)\b|(?<!\p{L})(từ cổ|nghĩa cổ|cổ xưa|hiếm|quân sự|hàng hải|thể thao|lóng)(?!\p{L})|^cổ$/iu;
  const LABEL_BIZ = /\b(accounting|bookkeeping|banking|finance|business|commerce|commercial|law|legal|insurance|travel|tourism)\b|(?<!\p{L})(kế toán|ngân hàng|tài chính|kinh doanh|kinh tế|thương nghiệp|thương mại|luật|pháp lý|pháp luật|bảo hiểm|du lịch)(?!\p{L})/iu;
  const BIZ_VI = /(?<!\p{L})(công ty|khách hàng|h(?:óa|oá) đơn|hợp đồng|thanh toán|đơn hàng|đặt hàng|ngân hàng|kinh doanh|thương mại|chuyến bay|khách sạn|cuộc họp|nhân viên|ngân sách|báo cáo|hàng h(?:óa|oá)|giao hàng|tài khoản|bảo hiểm|đặt chỗ|đặt trước|hội nghị|văn phòng|lịch trình|chi phí|thuế|doanh nghiệp|sản phẩm|dịch vụ|bỏ thầu|tính phí|hoàn lại|bài đăng|lên tàu|(?:ủy|uỷ) ban|chứa được|vấn đề|phát hành)(?!\p{L})/giu;
  const FVDP_RE = /\(\(|\(\+|nghĩa Mỹ|từ Mỹ|nghĩa bóng|\(thường|danh đơn|giờ giấc|trông nom/i;
  const LEAD_PAREN = /^\s*\(([^()]*)\)\s*/;

  /** Nhãn đã tách sẵn cộng nhãn ngắn trong ngoặc đầu dòng. */
  function labelsOf(sense) {
    const lead = [sense.en, sense.vi].flatMap((t) => {
      const m = LEAD_PAREN.exec(String(t || ''));
      return m ? m[1].split(/[,;]/) : [];
    }).filter((p) => p.trim().split(/\s+/).length <= 3);
    return [...arr(sense.labels), ...lead].map((x) => String(x || '').normalize('NFC').trim()).filter(Boolean);
  }

  /** Điểm TOEIC của một nghĩa; order là bậc trong thứ tự gốc, matches2A hoặc paired: nghĩa Việt trùng bảng dịch 2A. */
  function scoreSense(sense, opts = {}) {
    const x = sense || {};
    const order = opts.index ?? opts.order ?? x.order ?? 0;
    const labels = labelsOf(x);
    const en = String(x.en || '').replace(LEAD_PAREN, '');
    const vi = String(x.vi || '').normalize('NFC').replace(LEAD_PAREN, '');
    const matches2A = opts.matches2A ?? (!!x.matches2A || (!!vi && arr(opts.paired).some((p) => viKey(p) && ` ${viKey(vi)} `.includes(` ${viKey(p)} `))));
    const keys = new Set([...(en.match(BIZ) || []), ...(vi.match(BIZ_VI) || [])].map((k) => k.toLowerCase()));
    let score = 1.5 * Math.min(3, keys.size);
    if (labels.some((l) => LABEL_OFF.test(l))) score -= 8;
    if (labels.some((l) => LABEL_BIZ.test(l))) score += 4;
    if (matches2A) score += 5;
    if (opts.fvdp ?? x.fvdp ?? FVDP_RE.test(String(x.vi || ''))) score -= 2;
    return Math.round((score - 0.3 * order) * 100) / 100;
  }

  const rank = (list) => list
    .map((item, index) => ({ item, index, sc: scoreSense(item, { index, matches2A: !!item.matches2A }) }))
    .sort((a, b) => b.sc - a.sc || a.index - b.index)
    .map((x) => x.item);

  // ---------- Phiên âm ----------
  const bare = (w) => String(w || '').normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC').toLowerCase();
  /** Từ viết không dấu, vừa là động từ, có mục đồng tự tận cùng é (resume / résumé). */
  function accentTwin(word, also, parts) {
    const key = String(word || '').normalize('NFC').toLowerCase();
    return arr(parts).includes('v') && bare(key) === key && arr(also).some((k) => String(k).normalize('NFC').endsWith('é') && bare(k) === key);
  }
  /** Bỏ cách đọc danh từ (đuôi eɪ) khỏi động từ có mục đồng tự có dấu; luôn còn ít nhất một cách đọc. */
  function verbPron(list, { word = '', also = [], pos = '', parts = [] } = {}) {
    const all = arr(list);
    if (pos === 'n' || !accentTwin(word, also, parts)) return all;
    const kept = all.filter((x) => !/eɪ\/?$/.test(String(x)));
    return kept.length ? kept : all;
  }

  /** Phiên âm cho một từ loại: bản Wiktionary của máy chủ, không có thì lõi khi không thể lẫn trọng âm. */
  function pronFor(p, { core, web, word }) {
    const online = web ? (web.byPos ? web.byPos[p] : web) || {} : {};
    const parts = arr(core && core.pos);
    const inflected = !!core && core.via === 'form' && String(word).toLowerCase() !== core.lemma;
    const out = { us: '', uk: '', safe: false, usSource: '', ukSource: '' };
    let ambiguousUs = false;
    for (const acc of ['us', 'uk']) {
      if (online[acc]) {
        out[acc] = String(online[acc]);
        out[`${acc}Source`] = online[`${acc}Source`] || 'wiktionary';
        continue;
      }
      if (!core || !core.pron || inflected) continue;
      const list = verbPron(core.pron[acc], { word: core.lemma, also: core.also, pos: p, parts });
      if (!list.length) continue;
      // Danh từ viết như động từ (resume): lõi không cho biết cách đọc nào của danh từ
      if ((list.length > 1 && parts.length !== 1) || (p === 'n' && accentTwin(core.lemma, core.also, parts))) { if (acc === 'us') ambiguousUs = true; continue; }
      out[acc] = list[0];
      out[`${acc}Source`] = acc === 'us' ? 'cmudict' : 'britfone';
    }
    out.safe = !ambiguousUs && !!(out.us || out.uk);
    return out;
  }

  // ---------- Dựng view ----------
  const viKey = (s) => String(s || '').normalize('NFC').toLowerCase().replace(LEAD_PAREN, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const viParts = (s) => String(s || '').split(/[;,/]/).map(viKey).filter(Boolean);
  // Từ khoá để ghép 2A: cùng cách tính với bộ đọc ở tools/lib
  const STOP = new Set(('the a an of to in and or is are was were be been his her their its this that these those for with on at by from as have has had not no any some such very more most my '
    + 'your our which who what it he she they we i you but if so than then there can will would all one into up out about also do does did own other same new something someone somebody').split(' '));
  const keywords = (s) => new Set((String(s || '').replace(LEAD_PAREN, '').toLowerCase().match(/[a-z]+/g) || [])
    .filter((w) => !STOP.has(w)).map((w) => (w.length > 3 ? w.replace(/s$/, '') : w)));
  const jaccard = (a, b) => {
    const x = keywords(a), y = keywords(b);
    const inter = [...x].filter((w) => y.has(w)).length;
    return inter ? inter / (x.size + y.size - inter) : 0;
  };
  const PAIR_MIN = 0.25;
  const near = (a, b) => { const x = norm(a), y = norm(b); return x === y || (x.length > 25 && y.length > 25 && (x.startsWith(y.slice(0, 25)) || y.startsWith(x.slice(0, 25)))); };

  /** Gộp nghĩa của các nguồn theo từ loại: { senses, loose }; nghĩa Việt chưa khớp không đứng cạnh nghĩa Anh. */
  function collect({ core, wikt, vi, wikidata }) {
    const senses = [], loose = [];
    const addEn = (s, source, { first = false, alone = false } = {}) => {
      const en = oneLine(s.plain || s.en);
      const meaning = oneLine(s.vi);
      if (!POS.includes(s.pos) || (!en && !meaning)) return;
      const item = {
        pos: s.pos, en, enSource: en ? s.enSource || source : '', vi: meaning, viSource: meaning ? s.viSource || 'wiktionary' : '',
        labels: arr(s.labels).slice(), examples: arr(s.examples).slice(), fvdp: s.fvdp, alone,
      };
      item.matches2A = item.viSource === 'wiktionary';
      const same = en && senses.find((x) => x.pos === item.pos && x.en && near(x.en, en));
      if (!same) { if (first) senses.unshift(item); else senses.push(item); return; }
      if (!same.vi && item.vi) Object.assign(same, { vi: item.vi, viSource: item.viSource, matches2A: item.matches2A });
      same.labels = uniq([...same.labels, ...item.labels]);
      same.examples.push(...item.examples);
    };
    const hasVi = (p, v) => senses.some((x) => (!p || x.pos === p) && x.vi && (viKey(x.vi) === viKey(v) || viParts(x.vi).includes(viKey(v))));
    /** Gắn nghĩa Việt vào nghĩa Anh cùng từ loại giống nhất (≥ PAIR_MIN); không có thì false. */
    const attach = (p, en, meaning, viSource) => {
      let best = null, top = 0;
      for (const x of senses) {
        // Nhiều khối 2A có thể cùng một nghĩa; nguồn khác chỉ điền nghĩa còn trống
        if (x.pos !== p || !x.en || x.alone || (x.vi && !(viSource === 'wiktionary' && x.viSource === 'wiktionary'))) continue;
        const j = jaccard(en, x.en);
        if (j > top) { best = x; top = j; }
      }
      if (!best || top < PAIR_MIN) return false;
      Object.assign(best, { vi: best.vi ? `${best.vi}, ${meaning}` : meaning, viSource, matches2A: viSource === 'wiktionary' });
      return true;
    };

    for (const s of arr(wikt && wikt.senses)) addEn(s, 'wiktionary');
    // 2A chưa ghép: { pos, gloss | en (dòng trans-top), vi }
    for (const t of arr(wikt && wikt.translations)) {
      const terms = (Array.isArray(t.vi) ? t.vi : [t.vi]).map(oneLine).filter((v) => v && !hasVi(t.pos, v));
      const en = oneLine(t.gloss || t.en);
      const meaning = terms.join(', ');
      if (meaning && !attach(t.pos, en, meaning, 'wiktionary')) addEn({ pos: t.pos, en, vi: meaning }, 'wiktionary', { alone: true });
    }
    for (const s of arr(core && core.senses)) addEn(s, 'oewn');
    const only2B = [];
    for (const s of arr(vi && (vi.senses || vi.looseVi))) {
      const meaning = oneLine(s.vi);
      if (!meaning || hasVi(s.pos, meaning)) continue;
      const source = s.viSource || 'vi-wiktionary';
      if (!oneLine(s.en)) only2B.push({ pos: s.pos || '', vi: meaning, source, labels: arr(s.labels), fvdp: s.fvdp });
      else if (!attach(s.pos, s.en, meaning, source)) addEn({ ...s, vi: meaning, viSource: source }, source);
    }
    const from2A = senses.filter((x) => x.matches2A).map((x) => ({ pos: x.pos, terms: viParts(x.vi) }));
    for (const s of only2B) {
      if (loose.some((x) => x.pos === s.pos && viKey(x.vi) === viKey(s.vi))) continue;
      const own = ` ${viKey(s.vi)} `;
      loose.push({ ...s, matches2A: from2A.some((x) => x.pos === s.pos && x.terms.some((v) => own.includes(` ${v} `))) });
    }
    // 2C (Wikidata): chỉ danh từ, chỉ khi 2A và 2B đều trống
    if (!loose.length && !senses.some((x) => x.vi)) {
      const items = Array.isArray(wikidata) ? wikidata : wikidata ? arr(wikidata.senses).length ? wikidata.senses : [wikidata] : [];
      for (const s of items) {
        const meaning = oneLine(s && s.vi);
        if (!meaning || (s.pos && s.pos !== 'n')) continue;
        const en = oneLine(s.en);
        if (!en) loose.push({ pos: 'n', vi: meaning, source: 'wikidata' });
        else if (!hasVi('n', meaning) && !attach('n', en, meaning, 'wikidata')) addEn({ pos: 'n', en, enSource: 'wikidata', vi: meaning, viSource: 'wikidata' }, 'wikidata', { first: true });
      }
    }
    return { senses, loose };
  }

  /** Lấy tối đa max dòng, lần lượt mỗi nhóm một dòng, trả theo thứ tự nhóm. */
  function spread(groups, max) {
    const picked = groups.map(() => []);
    for (let i = 0, n = 0; n < max && groups.some((g) => i < g.length); i++) {
      for (let j = 0; j < groups.length && n < max; j++) if (groups[j][i]) { picked[j].push(groups[j][i]); n++; }
    }
    return picked.flat();
  }

  const LEVEL_KEYS = ['cefr', 'tsl', 'bsl', 'gb', 'ngsl', 'nawl'];
  const FORM_KEYS = ['plural', 'past', 'pastParticiple', 'ing', 'comparative', 'superlative'];
  const FORM_RE = /^[A-Za-z][A-Za-z'’ -]{0,59}$/;

  /** Khối dạng từ hình dict.forms: lõi (agid) trước, không có thì Wiktionary; trống thì null. */
  function formsBlock(core, wikt) {
    const pick = (f) => Object.fromEntries(FORM_KEYS.map((k) => [k, oneLine(f[k])]).filter(([, v]) => FORM_RE.test(v)));
    const c = core && core.forms;
    const own = c ? pick({ ...c, plural: c.uncountable ? '' : c.plural, pastParticiple: c.past ? c.pastParticiple : '' }) : {};
    if (Object.keys(own).length) return { ...own, source: 'agid' };
    const w = wikt && wikt.forms;
    const web = w ? pick({ ...w, plural: w.uncountable ? '' : w.plural }) : {};
    return Object.keys(web).length ? { ...web, source: 'wiktionary' } : null;
  }

  const DETERMINER = 'a|an|the|this|that|these|those|his|her|their|our|my|your|its|of|some|any|no|each|every';
  const BEFORE_VERB = "to|will|would|can|could|should|must|may|might|did|didn't|don't|does|please|we|they|you|i";
  /** Đoán từ loại của một câu ví dụ lõi (lõi không gắn câu với nghĩa): 'v' | 'n' | ''. */
  function examplePos(sentence, lemma, f) {
    const s = String(sentence || '');
    const verbForms = [f.past, f.pastParticiple, f.ing].filter((x) => x && x !== lemma);
    if (verbForms.length && hasForm(s, verbForms)) return 'v';
    const nouns = [lemma, f.plural].filter(Boolean).map(escRe).join('|');
    if (new RegExp(`\\b(${DETERMINER})\\s+([a-z'’-]+\\s+){0,2}?(${nouns})\\b`, 'i').test(s)) return 'n';
    return new RegExp(`\\b(${BEFORE_VERB})\\s+${escRe(lemma)}\\b`, 'i').test(s) ? 'v' : '';
  }

  /** Câu ví dụ tốt nhất qua hồ sơ 'dict', chưa dùng cho nghĩa khác; không có thì null. */
  function bestExample(list, source, { word, forms, used }) {
    let best = null, top = -Infinity;
    for (const raw of list) {
      const ex = typeof raw === 'string' ? { en: raw } : raw || {};
      const r = acceptExample({ ...ex, source: ex.source || source }, { profile: 'dict', word, forms });
      const en = cut(ex.en, 300);
      if (r.ok && r.score > top && !used.some((u) => isDuplicate(u, en))) { best = { en, vi: oneLine(ex.vi), source: ex.source || source }; top = r.score; }
    }
    if (best) used.push(best.en);
    return best;
  }

  /**
   * Dựng view hiển thị (đặc tả từ điển mục 6.5) từ kết quả lõi (lookupCore) và các bộ đọc mạng, đã cắt ≤ 8 KB.
   * core: lookupCore | null · wikt: { senses, translations?, forms, synonyms, antonyms, collocations } · vi: { senses }
   * · wikidata: { en?, vi, pos? } hoặc mảng · pos: từ loại đang học · word: chữ người học tra (khi lõi không có) ·
   * pron: { byPos: { pos: { us, uk, usSource?, ukSource? } } } đọc từ trang Wiktionary (hoặc wikt.pron cùng hình) ·
   * online: 'none' | 'cache' | 'network' · missing: nguồn chưa trả lời.
   */
  function buildView({ core = null, wikt = null, vi = null, wikidata = null, pos = '', word = '', pron = null, online = '', missing = [] } = {}) {
    const web = pron || (wikt && wikt.pron) || null;
    const typed = oneLine(word || (core && core.word));
    const lemma = (core && core.lemma) || typed.toLowerCase();
    const forms = uniq([...arr(core && core.forms && core.forms.all), ...Object.values((wikt && wikt.forms) || {}).filter((x) => typeof x === 'string'), typed, lemma].filter(Boolean));
    const found = collect({ core, wikt, vi, wikidata });
    const tabs = uniq([pos, ...arr(core && core.pos), ...found.senses.map((s) => s.pos), ...found.loose.map((s) => s.pos)])
      .filter((p) => POS.includes(p) && [...found.senses, ...found.loose].some((s) => s.pos === p))
      .slice(0, LIMITS.tabsMax);

    const used = [];
    const senses = tabs.flatMap((p) => rank(found.senses.filter((s) => s.pos === p)).slice(0, LIMITS.sensesMax)).map((s) => ({
      pos: s.pos, en: cut(s.en, LIMITS.enMax), enSource: s.enSource, vi: cut(s.vi, LIMITS.viMax), viSource: s.viSource,
      labels: uniq(s.labels).slice(0, 4).map((l) => cut(l, 40)),
      example: bestExample(s.examples, s.enSource || s.viSource, { word: lemma, forms, used }),
    }));
    // Ví dụ của lõi (OEWN) không gắn với nghĩa nào: chỉ đặt khi từ loại có đúng một nghĩa OEWN; không rõ từ loại thì bỏ
    const parts = arr(core && core.pos);
    for (const p of tabs) {
      const [first, ...more] = senses.filter((s) => s.pos === p);
      if (!first || more.length || first.example || first.enSource !== 'oewn') continue;
      const fit = arr(core && core.examples).filter((x) => parts.length === 1 || examplePos(x, lemma, (core && core.forms) || {}) === p);
      first.example = bestExample(fit, 'oewn', { word: lemma, forms, used });
    }

    const byPos = {};
    for (const p of tabs) {
      const { us, uk, safe } = pronFor(p, { core, web, word: typed });
      byPos[p] = { us, uk, safe };
    }
    const main = pronFor(tabs[0] || pos, { core, web, word: typed });
    const ukw = !main.uk && core && core.pron && arr(core.pron.ukw)[0];

    const shapes = formsBlock(core, wikt);
    const level = {};
    for (const k of LEVEL_KEYS) if (core && core.level && core.level[k]) level[k] = core.level[k];

    const words = (max, ...lists) => uniq(lists.flatMap(arr).map((x) => cut(x, 80)).filter(Boolean)).slice(0, max);
    const view = {
      word: typed, lemma, tabs, level,
      pron: { us: main.us, uk: main.uk, ukw: ukw || '', safe: main.safe, usSource: main.usSource, ukSource: main.ukSource, byPos },
      senses,
      looseVi: spread(tabs.map((p) => rank(found.loose.filter((s) => s.pos === p))), LIMITS.sensesMax)
        .map((s) => ({ pos: s.pos, vi: cut(s.vi, LIMITS.viMax), source: s.source })),
      extra: {
        ...(shapes ? { forms: shapes } : {}),
        family: arr(core && core.family).filter((f) => f.word && POS.includes(f.pos)).slice(0, LIMITS.family).map((f) => ({ word: cut(f.word, 60), pos: f.pos })),
        synonyms: words(LIMITS.synonyms, wikt && wikt.synonyms, core && core.synonyms),
        antonyms: words(LIMITS.antonyms, wikt && wikt.antonyms, core && core.antonyms),
        collocations: arr(wikt && wikt.collocations).map((c) => ({ text: cut(textOf(c), 120), source: (c && c.source) || 'wiktionary' }))
          .filter((c) => c.text).slice(0, LIMITS.collocations),
      },
      status: { online: online || (wikt || vi || wikidata ? 'network' : 'none'), missing: arr(missing).slice() },
      also: arr(core && core.also).slice(),
    };
    return trimViewTo8KB(view);
  }

  // ---------- Trần kích thước ----------
  /** Số byte UTF-8 của chuỗi (không cần TextEncoder). */
  function utf8Bytes(s) {
    let n = 0;
    for (const ch of s) { const c = ch.codePointAt(0); n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; }
    return n;
  }

  const POS_FORMS = { n: ['plural'], v: ['thirdPerson', 'past', 'pastParticiple', 'ing'], adj: ['comparative', 'superlative'], adv: ['comparative', 'superlative'] };

  /** Bỏ từ loại p khỏi view (tabs, senses, looseVi, pron.byPos, phần extra riêng). */
  function dropPos(v, p) {
    const other = (x) => x.pos !== p;
    v.tabs = v.tabs.filter((t) => t !== p);
    v.senses = arr(v.senses).filter(other);
    v.looseVi = arr(v.looseVi).filter(other);
    if (v.pron && v.pron.byPos) delete v.pron.byPos[p];
    const x = v.extra;
    if (!x) return;
    for (const k of ['family', 'synonyms', 'antonyms', 'collocations']) {
      // Họ từ ghi từ loại của từ họ hàng, không phải của đầu mục: giữ
      if (k !== 'family' && Array.isArray(x[k])) x[k] = x[k].filter(other);
    }
    if (x.forms) {
      const kept = new Set(v.tabs.flatMap((t) => POS_FORMS[t] || []));
      for (const k of POS_FORMS[p] || []) if (!kept.has(k)) delete x.forms[k];
      if (!Object.keys(x.forms).some((k) => k !== 'source')) delete x.forms;
    }
  }

  /** view ≤ maxBytes (JSON UTF-8): bớt từ loại cuối trước, từ loại đang chọn (tabs[0]) luôn còn; không sửa view đầu vào. */
  function trimViewTo8KB(view, maxBytes = LIMITS.viewBytes) {
    const fits = (x) => utf8Bytes(JSON.stringify(x)) <= maxBytes;
    if (!view || fits(view)) return view;
    const v = JSON.parse(JSON.stringify(view));
    while (!fits(v) && arr(v.tabs).length > 1) dropPos(v, v.tabs[v.tabs.length - 1]);
    const x = v.extra || {};
    const pop = (list, keep = 0) => () => arr(list()).length > keep && !!list().pop();
    const steps = [
      pop(() => x.collocations), pop(() => x.synonyms), pop(() => x.antonyms), pop(() => x.family),
      pop(() => v.looseVi), pop(() => v.senses, LIMITS.sensesShown),
      () => { const s = arr(v.senses).filter((y) => y.example).pop(); if (s) s.example = null; return !!s; },
      pop(() => v.senses, 1), pop(() => v.senses),
    ];
    for (const step of steps) while (!fits(v) && step()) { /* bớt dần */ }
    return v;
  }

  TA.dictRank = {
    LIMITS, splitSentences, gdexToeicV2, isDuplicate, scoreExample, isExempt, acceptExample, scoreSense, verbPron,
    buildView, trimViewTo8KB,
  };
})(window.TA);
