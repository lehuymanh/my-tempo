/**
 * Từ vựng: thêm/sửa/xoá, nhập nhanh nhiều từ, tìm trùng, loại thẻ, âm thanh và ảnh.
 * Mỗi từ là một thẻ ôn tập chính (trường srs) và tối đa một thẻ thêm (trường cards, xem js/domain/srs.js).
 *
 * Trường do nội dung lớp sở hữu (content-sync ghi đè): audio { us?, uk?, au?, ca? } (đường dẫn trong tai-lieu/),
 * audioCredit, image (đường dẫn trong tai-lieu/), imageCredit, emoji, family [{ word, pos }]; bản 4: ipa2 (phiên âm
 * giọng còn lại), ipa2Source, dict (khối tra từ điển có nhãn nguồn, hình ở dictOf; ADR-005 §1.3).
 * Trường người học sở hữu: imageFile (id tệp ảnh tự thêm trong IndexedDB, TA.storage.files; không bao giờ
 * lưu dữ liệu ảnh trong state), cards (lịch của thẻ thêm).
 * Từ người học tự thêm cũng có thể có ipa2, ipa2Source, dict (panel từ: "Tìm phiên âm", "Tra từ điển"). Thẻ của lớp mang
 * contentDict: true khi dict của nó do nội dung ghi (nguồn bỏ dict thì gỡ); dict không có cờ này là của người học (người học
 * tra trên thẻ của lớp, update gỡ cờ), content-sync giữ nó khi nguồn không có dict.
 * Lõi từ điển (TA.dict, js/domain/dict.js) khi đã nạp: inflections() lấy thêm dạng bất quy tắc thật (analysis → analyses).
 */
(function (TA) {
  'use strict';

  const U = TA.util;
  const ACCENTS = ['us', 'uk', 'au', 'ca'];
  // Trường do nội dung lớp sở hữu, chỉ ghi khi có; ipaSource, ipa2Source: "wiktionary" khi phiên âm tự lấy (không phải của giáo viên)
  const MEDIA_KEYS = ['audio', 'audioCredit', 'image', 'imageCredit', 'emoji', 'family', 'ipaSource', 'ipa2', 'ipa2Source', 'dict'];
  const IPA_SOURCES = ['wiktionary'];
  // Khối dict (cùng danh sách với content/schema/session.schema.json)
  const DICT_SOURCES = ['oewn', 'wiktionary', 'vi-wiktionary', 'datamuse', 'tatoeba', 'tro-ly', 'tai-lieu'];
  const FORM_SOURCES = ['agid', ...DICT_SOURCES];
  const FORM_KEYS = ['plural', 'past', 'pastParticiple', 'ing', 'comparative', 'superlative'];
  const POS = ['n', 'v', 'adj', 'adv', 'prep', 'conj', 'phr'];
  const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

  function add(state, data) {
    const now = new Date().toISOString();
    // Giọng còn lại (ipa2, chỉ nguồn "wiktionary") và khối tra từ điển (đã kiểm tra bằng dictOf): chỉ ghi khi có
    const ipa2 = text(data.ipa2, 80);
    const dict = data.dict ? dictOf({ dict: data.dict }) : null;
    const vdRefs = refsOf(data.vdRefs);
    const card = {
      id: data.id || U.uid('w'),
      word: (data.word || '').trim(),
      meaning: (data.meaning || '').trim(),
      ipa: (data.ipa || '').trim(),
      ...(IPA_SOURCES.includes(data.ipaSource) && (data.ipa || '').trim() ? { ipaSource: data.ipaSource } : {}),
      ...(ipa2 ? { ipa2, ...(IPA_SOURCES.includes(data.ipa2Source) ? { ipa2Source: data.ipa2Source } : {}) } : {}),
      ...(dict ? { dict } : {}),
      pos: data.pos || '',
      example: (data.example || '').trim(),
      collocations: (data.collocations || '').trim(),
      note: (data.note || '').trim(),
      tags: data.tags || [],
      date: data.date || U.todayISO(),
      sessionId: data.sessionId || null,
      source: data.source || null,        // { exerciseId, mistakeId } khi tạo từ lỗi sai
      ...(vdRefs.length ? { vdRefs } : {}), // id mục Từ điển Hình ảnh đã tạo/bổ sung nghĩa cho thẻ (mục đầu = nguồn chính)
      srs: TA.srs.newSrs(data.date || U.todayISO()),
      createdAt: now,
      updatedAt: now,
    };
    state.vocab.push(card);
    return card;
  }

  /** Id mục sách (Từ điển Hình ảnh) hợp lệ, không trùng, tối đa 20 (vd. "p003_w01", "ox1028_3"). */
  function refsOf(v) {
    if (!Array.isArray(v)) return [];
    return [...new Set(v.map((x) => String(x ?? '').trim().slice(0, 40)).filter((x) => /^[\w-]+$/.test(x)))].slice(0, 20);
  }

  const senseKey = (t) => U.fold(t).replace(/\s+/g, ' ').trim();

  /** Nghĩa `vi` đã nằm trong nghĩa của thẻ chưa (so không dấu, theo từng nghĩa tách bởi ; , /). */
  function hasSense(card, vi) {
    const want = senseKey(vi);
    if (!want) return true;
    const have = String(card && card.meaning || '').split(/[;,/]/).map(senseKey);
    return have.some((s) => s === want || (s && want.includes(s) && s.length >= want.length - 3) || (s && s.includes(want)));
  }

  /**
   * Gộp một nghĩa từ nguồn khác (sách thứ hai, Stage khác) vào thẻ đã có như một nghĩa riêng, giữ nguyên lịch ôn:
   * nối nghĩa bằng "; ", ghi nguồn của nghĩa ở ghi chú, thêm id mục sách (vdRefs) và nhãn. Nghĩa đã có thì chỉ thêm
   * id mục và nhãn (không đụng nghĩa, ghi chú). Trả số nghĩa mới đã thêm (0 khi không có nghĩa mới).
   */
  function addSense(state, card, { vi = '', source = '', ref = '', tags = [] } = {}) {
    if (!card) return 0;
    const patch = {};
    const pieces = String(vi || '').split(';').map((t) => t.trim()).filter(Boolean);
    const fresh = [];
    for (const p of pieces) if (!hasSense({ meaning: [card.meaning, ...fresh].filter(Boolean).join('; ') }, p)) fresh.push(p);
    if (fresh.length) {
      patch.meaning = [card.meaning, ...fresh].filter(Boolean).join('; ').slice(0, 500);
      if (source) patch.note = [card.note, `Nghĩa “${fresh.join('; ')}”: ${source}`].filter(Boolean).join(' · ').slice(0, 1000);
    }
    const refs = refsOf([...(card.vdRefs || []), ref]);
    if (refs.length !== (card.vdRefs || []).length) patch.vdRefs = refs;
    const prevTags = Array.isArray(card.tags) ? card.tags : [];
    const mergedTags = [...new Set([...prevTags, ...(tags || []).map((t) => String(t || '').trim()).filter(Boolean)])];
    if (mergedTags.length > prevTags.length) patch.tags = mergedTags;
    if (Object.keys(patch).length) update(state, card.id, patch);
    return fresh.length;
  }

  /**
   * Đặt updatedAt = bây giờ, và bảo đảm luôn LỚN HƠN createdAt (sửa ngay trong cùng mili giây với lúc tạo vẫn đổi được),
   * để "thẻ đã sửa" (updatedAt !== createdAt) nhận ra được, ví dụ khi gỡ bộ từ.
   */
  function touch(c) {
    let now = new Date().toISOString();
    if (c.createdAt && now <= c.createdAt) now = new Date(Date.parse(c.createdAt) + 1).toISOString();
    c.updatedAt = now;
    return c;
  }

  function update(state, id, patch) {
    const c = state.vocab.find((v) => v.id === id);
    if (!c) return null;
    Object.assign(c, patch);
    touch(c);
    // Người học đặt khối dict ("Tra từ điển"): từ đó là dict của người học, không còn của nội dung lớp (content-sync giữ nó khi nguồn không có dict)
    if (patch && patch.dict) delete c.contentDict;
    return c;
  }

  /** Xoá từ; trả về từ đã xoá (hoặc null) để nơi gọi dọn tệp ảnh riêng trong IndexedDB. */
  function remove(state, id) {
    const c = state.vocab.find((v) => v.id === id) || null;
    state.vocab = state.vocab.filter((v) => v.id !== id);
    return c;
  }

  /** Loại từ nào cũng về dạng của ứng dụng ('n', 'v', 'adj'…); không nhận ra thì ''. */
  function normPos(p) {
    const s = String(p ?? '').trim().toLowerCase();
    return POS.includes(s) ? s : posOf(s);
  }

  /**
   * Hai mục (chuỗi từ, hoặc { word, pos }) có là CÙNG MỘT TỪ không: U.fold giống hệt (cách cũ), HOẶC wordKey giống nhau
   * (gạch nối = dấu cách…) VÀ loại từ tương thích (một bên không có loại từ, hoặc hai bên bằng nhau sau chuẩn hoá).
   * Nhờ vậy "check-in" (n) khác "check in" (v), nhưng "carry-on baggage" (n) = "carry on baggage" (n hoặc không rõ).
   */
  function sameWord(a, b) {
    const x = typeof a === 'string' ? { word: a } : a || {};
    const y = typeof b === 'string' ? { word: b } : b || {};
    const fx = U.fold(x.word);
    if (!fx) return false;
    if (fx === U.fold(y.word)) return true;
    const kx = wordKey(x.word);
    if (!kx || kx !== wordKey(y.word)) return false;
    const px = normPos(x.pos), py = normPos(y.pos);
    return !px || !py || px === py;
  }

  /**
   * Chỉ mục "từ đã có" theo luật sameWord, để kiểm cả lô mà không quét sổ cho từng dòng: theo U.fold (một mục) và theo
   * wordKey (mảng nhỏ, rồi kiểm loại từ). find(word, pos) trả mục đã có (ưu tiên mục không phải thẻ mẫu) hoặc null; add(item).
   */
  function wordIndex(list) {
    const byFold = new Map();
    const byKey = new Map();
    const better = (cur, c) => !cur || (cur.sample && !c.sample);
    const idx = {
      add(item) {
        const f = U.fold(item && item.word);
        if (!f) return item;
        if (better(byFold.get(f), item)) byFold.set(f, item);
        const k = wordKey(item.word);
        if (k) {
          if (!byKey.has(k)) byKey.set(k, []);
          byKey.get(k).push(item);
        }
        return item;
      },
      find(word, pos) {
        const f = U.fold(word);
        if (!f) return null;
        const hit = byFold.get(f);
        if (hit && !hit.sample) return hit;
        const arr = byKey.get(wordKey(word));
        if (!arr) return hit || null;
        const p = normPos(pos);
        let best = null;
        for (const c of arr) {
          const cp = normPos(c.pos);
          if (p && cp && p !== cp) continue;
          if (better(best, c)) best = c;
        }
        return best || hit || null;
      },
      has(word, pos) { return !!idx.find(word, pos); },
    };
    for (const v of Array.isArray(list) ? list : []) idx.add(v);
    return idx;
  }

  function findDuplicate(state, word, exceptId, pos) {
    if (!U.fold(word)) return null;
    return state.vocab.find((v) => v.id !== exceptId && sameWord(v, { word, pos })) || null;
  }

  /**
   * Khoá nhận diện "cùng một từ" để chống trùng thẻ (importRows, TA.vocabPacks.stats, wordKeys). Bảo thủ:
   * U.fold (bỏ dấu, chữ thường) + gạch nối (- ‐ ‑ – — −) và gạch dưới coi như một dấu cách + gộp khoảng trắng
   * + bỏ dấu câu, ký hiệu sao ★ * · • ở hai đầu + nháy cong thành nháy thẳng.
   * KHÔNG bỏ chữ trong ngoặc hay sau gạch chéo ("(hand)rail", "lofty / towering" vẫn là từ riêng), không đổi số ít/nhiều.
   * Ví dụ: "carry-on baggage" = "Carry on  baggage". U.fold toàn cục giữ nguyên (ô tìm kiếm dùng nó).
   */
  function wordKey(w) {
    return U.fold(String(w ?? '').normalize('NFKC').replace(/[\u00AD\u200B-\u200D\uFEFF]/g, ''))
      .replace(/[’‘`´]/g, "'")
      .replace(/[‐-―−_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s★*·•.,;:!?"“”]+|[\s★*·•.,;:!?"“”]+$/g, '');
  }

  /** Chỉ mục từ đã có trong sổ (wordKey: không dấu, không hoa thường, gạch nối = dấu cách), để kiểm trùng cả lô mà không quét sổ cho từng dòng. */
  function wordKeys(state) {
    const keys = new Set();
    for (const v of state.vocab) {
      const k = wordKey(v.word);
      if (k) keys.add(k);
    }
    return keys;
  }

  // Tên cột hay gặp ở hàng tiêu đề của bảng từ vựng, theo nhóm (STT, từ, phiên âm, loại từ, nghĩa, ví dụ, ghi chú).
  // So chữ thường CÓ dấu: nghĩa "nợ", "tủ", "tự" không trùng "no", "tu". Dạng không dấu chỉ có cho tên nhiều âm tiết.
  const VOCAB_COLUMNS = new Map(Object.entries({
    stt: ['stt', 'no', '#', 'số thứ tự'],
    word: ['từ', 'từ vựng', 'từ mới', 'tu vung', 'tu moi', 'word', 'words', 'vocabulary', 'vocab'],
    ipa: ['ipa', 'phiên âm', 'phien am', 'pronunciation'],
    pos: ['loại từ', 'từ loại', 'loai tu', 'tu loai', 'pos', 'part of speech'],
    meaning: ['nghĩa', 'nghia', 'nghĩa tiếng việt', 'nghia tieng viet', 'meaning', 'meanings'],
    example: ['ví dụ', 'vi du', 'câu ví dụ', 'cau vi du', 'example', 'examples'],
    note: ['ghi chú', 'ghi chu', 'note', 'notes'],
  }).flatMap(([group, names]) => names.map((n) => [n, group])));
  // Loại từ viết tắt hoặc viết đủ (Anh, Việt) → giá trị của "pos"
  const POS_NAMES = {
    n: 'n', noun: 'n', 'danh tu': 'n', v: 'v', verb: 'v', 'dong tu': 'v', adj: 'adj', adjective: 'adj', 'tinh tu': 'adj',
    adv: 'adv', adverb: 'adv', 'trang tu': 'adv', prep: 'prep', preposition: 'prep', 'gioi tu': 'prep', conj: 'conj', conjunction: 'conj',
    'lien tu': 'conj', phr: 'phr', phrase: 'phr', 'phrasal verb': 'phr', 'phr v': 'phr', 'cum tu': 'phr', 'cum dong tu': 'phr', idiom: 'phr',
    'noun phrase': 'phr', 'verb phrase': 'phr',
  };
  const headerKey = (c) => String(c || '').normalize('NFC').toLowerCase().replace(/[*_=`.:]/g, '').replace(/\s+/g, ' ').trim();
  /**
   * Hàng tiêu đề: các ô là tên cột của ít nhất hai nhóm khác nhau ("Từ | Nghĩa", "STT | Word | IPA").
   * Dòng từ vựng thật có hai phía cùng nhóm ("note - ghi chú", "word - từ", "example - ví dụ") thì không.
   */
  const isHeaderRow = (cells) => new Set(cells.map((c) => VOCAB_COLUMNS.get(headerKey(c))).filter(Boolean)).size >= 2;
  /** "noun", "(v)", "v.", "Động từ" → "n" / "v" …; không phải loại từ → ''. */
  const posOf = (c) => POS_NAMES[U.fold(c).replace(/[()[\].]/g, ' ').replace(/\s+/g, ' ').trim()] || '';
  // Ký tự chỉ có trong phiên âm IPA (ə ɪ ʊ ˈ ː θ ŋ …): ô không có dấu / … / vẫn được nhận là phiên âm
  const IPA_CHAR = /[æðθŋɐ-ʯʰ-˿]/;
  const isIpaCell = (c) => /^(\/[^/]+\/|\[[^\]]+\])$/.test(c) || (IPA_CHAR.test(c) && /^[a-zæðθŋɐ-ʯʰ-˿.\s-]+$/i.test(c));
  // Dấu chỉ tiếng Việt có (mũ, trăng, hỏi, móc, nặng) hoặc đ: ô có dấu này là nghĩa, không phải câu ví dụ tiếng Anh
  const VIET_MARK = new RegExp(`[${[0x302, 0x306, 0x309, 0x31b, 0x323].map((x) => String.fromCharCode(x)).join('')}]`);
  const isViet = (c) => /[đĐ]/.test(c) || VIET_MARK.test(c.normalize('NFD'));
  /** 4 ký tự đầu của mỗi từ ≥ 3 ký tự trong cụm (cùng cách validator kiểm tra câu ví dụ). */
  const wordStems = (w) => U.fold(w).split(/\s+/).filter((x) => x.length >= 3).map((x) => x.slice(0, 4));
  const unmark = (s) => s.replace(/^[*_]+|[*_]+$/g, '').trim();
  // Số thứ tự và dấu đầu dòng: "1." "1)" "1/" "(1)" "a)" "-" "•", và ký hiệu Word dán ra ("·", "", "", "●", "▪" …)
  const LIST_MARK = /^(?:[-*+•–—·∙●○◦▪■□►▸➢➤✓✔§\uF0A7\uF0B7\uF0D8]|\d{1,3}[.)/]|\(\d{1,3}\)|[a-zA-Z][.)])\s+/;
  /** Dòng còn một ô bảng tính mở ngoặc kép (Excel bọc trong "…" ô có xuống dòng, tab hoặc dấu "; "" là một "). */
  function openQuote(s) {
    let q = false, start = true;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (q) { if (ch === '"') { if (s[i + 1] === '"') i++; else q = false; } } else if (ch === '\t') start = true;
      else { if (start && ch === '"') q = true; start = false; }
    }
    return q;
  }
  /** Các dòng của danh sách; ô có ngoặc kép kéo dài nhiều dòng (Alt+Enter trong Excel) được nối lại, chỉ khi đóng ngoặc trong 20 dòng và có tab. */
  function vocabRecords(text) {
    const lines = String(text || '').split(/\r?\n/);
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      let rec = lines[i];
      if (openQuote(rec)) {
        for (let j = i + 1; j < lines.length && j <= i + 20; j++) {
          const joined = lines.slice(i, j + 1).join('\n');
          if (openQuote(joined)) continue;
          if (joined.includes('\t')) { rec = joined; i = j; }
          break;
        }
      }
      out.push(rec);
    }
    return out;
  }
  /** Các ô cách nhau bằng tab. Ô trong ngoặc kép: bỏ ngoặc ngoài, "" → ", xuống dòng trong ô → "; " (sau dấu câu: dấu cách). */
  function tsvCells(line) {
    const out = [];
    let i = 0;
    while (i <= line.length) {
      if (line[i] === '"') {
        let j = i + 1, val = '';
        for (; j < line.length; j++) {
          if (line[j] !== '"') val += line[j];
          else if (line[j + 1] === '"') { val += '"'; j++; } else break;
        }
        if (j < line.length && (j + 1 === line.length || line[j + 1] === '\t')) {
          out.push(val.split(/\s*\n\s*/).filter(Boolean).reduce((a, p) => (a ? a + (/[.,;:!?]$/.test(a) ? ' ' : '; ') + p : p), '').replace(/\t/g, ' '));
          i = j + 2;
          continue;
        }
      }
      const k = line.indexOf('\t', i);
      const end = k < 0 ? line.length : k;
      out.push(line.slice(i, end));
      i = end + 1;
    }
    return out;
  }

  /**
   * Lõi đọc danh sách từ (không phụ thuộc tệp). Mỗi dòng: "word (pos) /ipa/ - nghĩa" (phiên âm và loại từ theo
   * thứ tự nào cũng được), hoặc các ô cách nhau bằng tab (dán từ bảng tính, ô Excel có ngoặc kép). Bỏ số thứ tự và dấu
   * đầu dòng ("1.", "(1)", "1/", "-", "•", "·", "a)"), dấu Markdown (**, ==, <u>), hàng tiêu đề và cột STT. Trong các ô,
   * phiên âm và loại từ (kể cả "noun", "động từ") nhận theo dạng; ô tiếng Anh chứa từ là câu ví dụ, ô còn lại đầu tiên là nghĩa.
   * Giống hệt parseVocabLines trong tools/lib/content.mjs (lệnh vocab của CLI); test so hai bên.
   */
  function parseVocabLines(text) {
    const rows = [];
    for (const rawLine of vocabRecords(text)) {
      let line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      line = line.replace(LIST_MARK, '').replace(/\*\*|==|`|<\/?u>/gi, '').trim();
      if (!line) continue;
      let word = line, meaning = '', ipa = '', pos = '', example = '';
      if (line.includes('\t')) {
        const cells = tsvCells(line).map((c) => unmark(c)).filter(Boolean);
        if (isHeaderRow(cells)) continue; // hàng tiêu đề
        if (cells.length > 1 && /^\d{1,4}[.)]?$/.test(cells[0])) cells.shift();        // cột STT
        word = cells.shift() || '';
        const rest = [];
        for (const c of cells) {
          if (!ipa && isIpaCell(c)) ipa = /^[/[]/.test(c) ? c : `/${c}/`;
          else if (!pos && posOf(c)) pos = posOf(c);
          else rest.push(c);
        }
        const stems = wordStems(word);
        const ei = stems.length ? rest.findIndex((c) => !isViet(c) && stems.some((st) => U.fold(c).includes(st))) : -1;
        if (ei >= 0) {
          example = rest[ei];
          meaning = rest.filter((_, k) => k !== ei)[0] || '';
        } else {
          meaning = rest[0] || '';
          example = rest[1] || '';
        }
      } else {
        const m = line.match(/^(.+?)\s*(?:\s[-–—:=]\s|:\s)\s*(.+)$/);
        if (m) { word = m[1]; meaning = m[2]; }
        if (isHeaderRow([word, meaning])) continue; // "Từ - Nghĩa"
      }
      // Phiên âm và loại từ viết liền sau từ, thứ tự nào cũng được; chỉ nhận nếu cột riêng chưa có
      for (let k = 0; k < 2; k++) {
        const ipaM = word.match(/^(.+?)\s*(\/[^/]+\/|\[[^\]]+\])\s*$/);
        if (ipaM) { word = ipaM[1]; ipa = ipa || ipaM[2]; continue; }
        const posM = word.match(/^(.+?)\s*\(([^()]{1,24})\)\s*$/);
        if (posM && posOf(posM[2])) { word = posM[1]; pos = pos || posOf(posM[2]); continue; }
        break;
      }
      word = unmark(word);
      rows.push({
        word, meaning: unmark(meaning),
        ...(pos ? { pos } : {}), ...(ipa ? { ipa } : {}), ...(example ? { example: unmark(example) } : {}),
      });
    }
    return rows.filter((r) => r.word);
  }

  /**
   * Nhập nhanh "Nhập nhiều từ": mỗi dòng một từ; dòng bắt đầu bằng # được bỏ qua.
   *   competitive - cạnh tranh
   *   1. reimburse /ˌriːɪmˈbɜːs/ (v) : hoàn tiền
   *   agenda<TAB>chương trình nghị sự
   *   STT<TAB>Từ<TAB>Phiên âm<TAB>Loại từ<TAB>Nghĩa<TAB>Ví dụ   (dán từ bảng tính, có hàng tiêu đề)
   * Trường thiếu là chuỗi rỗng.
   */
  function parseBulk(text) {
    return parseVocabLines(text).map((r) => ({ ipa: '', pos: '', example: '', ...r }));
  }

  // ---------- Nhập CSV / TSV / Anki có xem trước cột ----------
  const ANKI_SEPS = { tab: '\t', comma: ',', semicolon: ';', space: ' ', pipe: '|' };
  const VALID_MAP_FIELDS = ['word', 'meaning', 'ipa', 'pos', 'example', 'note', 'tags', 'ignore'];
  const DELIM_HEADERS = new Map(Object.entries({
    word: ['word', 'words', 'term', 'front', 'expression', 'vocab', 'vocabulary', 'từ', 'từ vựng', 'từ mới', 'tu vung', 'tu moi', 'english', 'tiếng anh', 'tieng anh'],
    meaning: ['meaning', 'meanings', 'back', 'definition', 'def', 'translation', 'vietnamese', 'nghĩa', 'nghia', 'nghĩa tiếng việt', 'nghia tieng viet', 'tiếng việt', 'tieng viet'],
    ipa: ['ipa', 'phonetic', 'pronunciation', 'phiên âm', 'phien am', 'phát âm', 'phat am'],
    pos: ['pos', 'part of speech', 'word class', 'loại từ', 'từ loại', 'loai tu', 'tu loai'],
    example: ['example', 'examples', 'sentence', 'sentences', 'context', 'ví dụ', 'vi du', 'câu ví dụ', 'cau vi du', 'ngữ cảnh', 'ngu canh'],
    note: ['note', 'notes', 'memo', 'comment', 'hint', 'ghi chú', 'ghi chu', 'lưu ý', 'luu y'],
    tags: ['tag', 'tags', 'deck', 'topic', 'category', 'nhãn', 'nhan', 'chủ đề', 'chu de'],
    ignore: ['stt', 'no', '#', 'id', 'index', 'số thứ tự', 'so thu tu', 'audio', 'sound', 'image', 'picture', 'guid'],
  }).flatMap(([group, names]) => names.map((n) => [n, group])));

  const HTML_HINT_RE = /<(?:br|b|i|u|strong|em|div|span|p|font|sub|sup)\b[^>]*>|&(?:nbsp|amp|quot|lt|gt|#39|#x27|apos);/i;
  function cleanHtmlCell(val) {
    let s = String(val ?? '');
    s = s.replace(/<\s*br\s*\/?>/gi, ' ')
      .replace(/<\/?\s*(?:div|p|li|tr|td|th|h[1-6])\b[^>]*>/gi, ' ')
      .replace(/<\/?[a-zA-Z][^>]*>/g, '');
    s = s.replace(/&nbsp;|&#160;/gi, ' ')
      .replace(/&amp;|&#38;/gi, '&')
      .replace(/&quot;|&#34;/gi, '"')
      .replace(/&#39;|&#x27;|&apos;/gi, "'")
      .replace(/&lt;|&#60;/gi, '<')
      .replace(/&gt;|&#62;/gi, '>');
    return s.replace(/\s+/g, ' ').trim();
  }

  function guessDelimiter(src) {
    const sampleLines = [];
    let cur = '', inQ = false;
    for (let i = 0; i < src.length && sampleLines.length < 5; i++) {
      const ch = src[i];
      if (ch === '"') {
        if (inQ && src[i + 1] === '"') { cur += '""'; i++; }
        else { inQ = !inQ; cur += ch; }
      } else if (!inQ && (ch === '\n' || ch === '\r')) {
        if (ch === '\r' && src[i + 1] === '\n') i++;
        if (cur.trim()) sampleLines.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim() && sampleLines.length < 5) sampleLines.push(cur);
    if (!sampleLines.length) return ',';
    const candidates = ['\t', ',', ';'];
    let best = ',', bestScore = 0;
    for (const d of candidates) {
      const counts = sampleLines.map((ln) => {
        let q = false, n = 0;
        for (let i = 0; i < ln.length; i++) {
          const ch = ln[i];
          if (ch === '"') { if (q && ln[i + 1] === '"') i++; else q = !q; }
          else if (!q && ch === d) n++;
        }
        return n;
      });
      const nonZero = counts.filter((n) => n > 0);
      if (!nonZero.length) continue;
      const consistent = nonZero.length >= 2 && nonZero.every((n) => n === nonZero[0]);
      const score = nonZero.length * 100 + (consistent ? 50 : 0) + Math.min(20, Math.min(...nonZero) * 5);
      if (score > bestScore) { bestScore = score; best = d; }
    }
    return best;
  }

  function parseRfc4180(src, delim) {
    const rows = [];
    let row = [];
    let field = '';
    let inQ = false;
    let atStart = true;
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (inQ) {
        if (ch === '"') {
          if (src[i + 1] === '"') { field += '"'; i++; }
          else inQ = false;
        } else {
          field += ch;
        }
        continue;
      }
      if (atStart && ch === '"') { inQ = true; atStart = false; continue; }
      atStart = false;
      if (ch === delim) { row.push(field); field = ''; atStart = true; }
      else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && src[i + 1] === '\n') i++;
        row.push(field);
        if (row.some((c) => c.trim() !== '')) rows.push(row);
        row = []; field = ''; atStart = true;
      } else {
        field += ch;
      }
    }
    if (field !== '' || row.length > 0) {
      row.push(field);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
    }
    return rows;
  }

  function guessColumnMapping(rows, hasHeader, colsFromMeta) {
    const colCount = rows.reduce((m, r) => Math.max(m, r.length), 0);
    if (!colCount) return [];
    const mapping = new Array(colCount).fill('ignore');
    const used = new Set();
    const take = (idx, name) => {
      if (!name || name === 'ignore' || used.has(name)) return false;
      mapping[idx] = name;
      used.add(name);
      return true;
    };

    if (hasHeader && rows[0]) {
      rows[0].forEach((cell, i) => {
        const g = DELIM_HEADERS.get(headerKey(cell));
        if (g && g !== 'ignore') take(i, g);
      });
      return mapping;
    }

    if (colsFromMeta && colsFromMeta.length) {
      for (let i = 0; i < Math.min(colCount, colsFromMeta.length); i++) {
        const g = DELIM_HEADERS.get(headerKey(colsFromMeta[i]));
        if (g && g !== 'ignore') take(i, g);
      }
      if (used.has('word')) return mapping;
    }

    const sample = rows.slice(0, 5);
    const pending = [];
    for (let i = 0; i < colCount; i++) {
      const vals = sample.map((r) => String(r[i] ?? '').trim()).filter(Boolean);
      if (!vals.length) continue;
      if (i === 0 && colCount > 1 && vals.every((v) => /^\d{1,4}[.)]?$/.test(v))) continue;
      if (!used.has('ipa') && vals.filter(isIpaCell).length >= Math.ceil(vals.length * 0.6)) { take(i, 'ipa'); continue; }
      if (!used.has('pos') && vals.filter((v) => !!posOf(v)).length >= Math.ceil(vals.length * 0.6)) { take(i, 'pos'); continue; }
      pending.push({ i, vals, viet: vals.some(isViet) });
    }
    if (pending.length) {
      const enIdx = pending.findIndex((c) => !c.viet);
      const wordCol = enIdx >= 0 ? pending.splice(enIdx, 1)[0] : pending.shift();
      if (wordCol) take(wordCol.i, 'word');
      const viIdx = pending.findIndex((c) => c.viet);
      const meanCol = viIdx >= 0 ? pending.splice(viIdx, 1)[0] : pending.shift();
      if (meanCol) take(meanCol.i, 'meaning');
      for (const c of pending) {
        if (!used.has('example') && c.vals.some((v) => !isViet(v) && v.includes(' '))) take(c.i, 'example');
        else if (!used.has('note')) take(c.i, 'note');
      }
    }
    return mapping;
  }

  /**
   * Đọc dữ liệu bảng CSV / TSV / Anki (chuẩn RFC-4180):
   *  - Bỏ qua chỉ thị Anki ở đầu (#separator:, #html:, #notetype:, #deck:, #columns:, #tags column:).
   *  - Tự đoán dấu phân cách (\t, ,, ;) trên 5 dòng đầu nếu không truyền delimiter / #separator:.
   *  - Làm sạch thẻ HTML cơ bản khi #html:true hoặc ô có HTML bằng regex (không dùng innerHTML).
   *  - Tự nhận hàng tiêu đề (hasHeader) và đoán ánh xạ cột (mapping).
   */
  function parseDelimited(input, { delimiter } = {}) {
    let src = String(input ?? '').replace(/^\uFEFF/, '');
    while (/^[ \t]*\r?\n/.test(src)) src = src.replace(/^[ \t]*\r?\n/, '');
    let ankiHtml = false;
    let sepFromMeta = '';
    let colsFromMeta = [];
    while (/^[ \t]*#/.test(src)) {
      const nl = src.search(/\r?\n/);
      const line = (nl >= 0 ? src.slice(0, nl) : src).trim();
      src = nl >= 0 ? src.slice(nl).replace(/^\r?\n/, '') : '';
      const mSep = line.match(/^#separator\s*:\s*(.+)$/i);
      if (mSep) {
        const v = mSep[1].trim().toLowerCase();
        sepFromMeta = ANKI_SEPS[v] || (v === '\\t' ? '\t' : v.length === 1 ? v : '');
      }
      const mHtml = line.match(/^#html\s*:\s*(true|false)/i);
      if (mHtml) ankiHtml = mHtml[1].toLowerCase() === 'true';
      const mCols = line.match(/^#columns\s*:\s*(.+)$/i);
      if (mCols) colsFromMeta = mCols[1].split(/[\t,;]/).map((c) => c.trim()).filter(Boolean);
      while (/^[ \t]*\r?\n/.test(src)) src = src.replace(/^[ \t]*\r?\n/, '');
    }
    const delim = delimiter || sepFromMeta || guessDelimiter(src);
    const rawRows = parseRfc4180(src, delim);
    const rows = rawRows.map((r) => r.map((c) => (ankiHtml || HTML_HINT_RE.test(c) ? cleanHtmlCell(c) : String(c ?? '').trim())));
    const first = rows[0] || [];
    const groups = new Set(first.map((c) => DELIM_HEADERS.get(headerKey(c))).filter(Boolean));
    const hasHeader = groups.size >= 2 || (first.length === 1 && DELIM_HEADERS.get(headerKey(first[0])) === 'word');
    const headers = hasHeader ? [...first] : [];
    const mapping = guessColumnMapping(rows, hasHeader, colsFromMeta);
    return { delimiter: delim, hasHeader, ankiHtml, headers, rows, mapping };
  }

  /** Chuyển các dòng bảng đã tách thành mảng đối tượng từ vựng theo `mapping`. */
  function mapDelimitedRows(rows, mapping, { skipHeader = false } = {}) {
    const src = Array.isArray(rows) ? (skipHeader ? rows.slice(1) : rows) : [];
    const map = Array.isArray(mapping) ? mapping.map((m) => (VALID_MAP_FIELDS.includes(m) ? m : 'ignore')) : [];
    const out = [];
    for (const r of src) {
      if (!Array.isArray(r)) continue;
      const item = { word: '', meaning: '', ipa: '', pos: '', example: '', note: '', tags: [] };
      for (let i = 0; i < map.length; i++) {
        const key = map[i];
        const val = String(r[i] ?? '').trim();
        if (!val || key === 'ignore') continue;
        if (key === 'pos') {
          const p = posOf(val);
          if (p && !item.pos) item.pos = p;
        } else if (key === 'ipa') {
          if (!item.ipa) item.ipa = /^[/[]/.test(val) ? val : `/${val}/`;
        } else if (key === 'tags') {
          const parts = /[,;]/.test(val) ? val.split(/[,;]+/) : val.split(/\s+/);
          for (const t of parts) {
            const clean = t.trim();
            if (clean && !item.tags.includes(clean)) item.tags.push(clean);
          }
        } else {
          item[key] = item[key] ? `${item[key]}; ${val}` : val;
        }
      }
      if (item.word) out.push(item);
    }
    return out;
  }

  /**
   * Nhập hàng loạt từ đã chuẩn hoá vào `state.vocab`, chống trùng cả trong sổ lẫn trong cùng lô.
   * - duplicateMode === 'skip' (mặc định): bỏ qua từ đã có, giữ nguyên 100% thẻ & FSRS.
   * - duplicateMode === 'fill': CHỈ bổ sung ô đang rỗng (meaning, ipa, ipa2, pos, example, collocations, note,
   *   dict chưa có, và gộp tags mới) — TUYỆT ĐỐI không chạm srs, cards, createdAt, date, contentKey hay ghi đè ô đã có.
   */
  function importRows(state, rows, { date = U.todayISO(), sessionId = null, duplicateMode = 'skip', tags = [] } = {}) {
    const list = Array.isArray(rows) ? rows : [];
    const mode = duplicateMode === 'fill' ? 'fill' : 'skip';
    const baseTags = (Array.isArray(tags) ? tags : []).map((t) => String(t || '').trim()).filter(Boolean);
    const idx = wordIndex(state.vocab);
    let added = 0, updated = 0, skipped = 0;
    for (const r of list) {
      const word = text(r && r.word, 120);
      if (!wordKey(word)) { skipped += 1; continue; }
      const rowTags = [...new Set([...baseTags, ...(Array.isArray(r.tags) ? r.tags : [])].map((t) => String(t || '').trim()).filter(Boolean))];
      const existing = idx.find(word, r.pos);
      if (!existing) {
        const card = add(state, { ...r, word, tags: rowTags, date, sessionId });
        // packId: dấu "thẻ do bộ từ này tạo" (chỉ ở thẻ mới tạo, không gắn lên thẻ có sẵn) để "Gỡ bộ này" nhận ra đúng thẻ
        if (typeof r.packId === 'string' && r.packId) card.packId = r.packId.slice(0, 40);
        idx.add(card);
        added += 1;
        continue;
      }
      if (mode === 'skip') { skipped += 1; continue; }
      let changed = false;
      if (!text(existing.meaning) && text(r.meaning)) { existing.meaning = text(r.meaning, 500); changed = true; }
      if (!text(existing.ipa) && text(r.ipa)) {
        existing.ipa = text(r.ipa, 80);
        if (IPA_SOURCES.includes(r.ipaSource)) existing.ipaSource = r.ipaSource;
        changed = true;
      }
      if (!text(existing.ipa2) && text(r.ipa2)) {
        existing.ipa2 = text(r.ipa2, 80);
        if (IPA_SOURCES.includes(r.ipa2Source)) existing.ipa2Source = r.ipa2Source;
        changed = true;
      }
      if (!text(existing.pos) && POS.includes(r.pos)) { existing.pos = r.pos; changed = true; }
      if (!text(existing.example) && text(r.example)) { existing.example = text(r.example, 500); changed = true; }
      if (!text(existing.collocations) && text(r.collocations)) { existing.collocations = text(r.collocations, 500); changed = true; }
      if (!text(existing.note) && text(r.note)) { existing.note = text(r.note, 500); changed = true; }
      if (!existing.dict && r.dict) {
        const d = dictOf({ dict: r.dict });
        if (d) { existing.dict = d; delete existing.contentDict; changed = true; }
      }
      if (rowTags.length) {
        const prevTags = Array.isArray(existing.tags) ? existing.tags : [];
        const merged = [...new Set([...prevTags, ...rowTags])];
        if (merged.length > prevTags.length) { existing.tags = merged; changed = true; }
      }
      if (changed) {
        touch(existing);
        updated += 1;
      } else {
        skipped += 1;
      }
    }
    return { added, updated, skipped, total: list.length };
  }

  function search(list, q) {
    const k = U.fold(q);
    if (!k) return list;
    return list.filter((v) => U.fold(`${v.word} ${v.meaning} ${v.example} ${v.collocations} ${(v.tags || []).join(' ')}`).includes(k));
  }

  /** Câu ví dụ có từ khoá được đánh dấu. Tìm trên câu gốc rồi escape từng đoạn (không cắt vỡ &quot;…). */
  function highlight(sentence, word) {
    const s = String(sentence || '');
    const w = (word || '').trim();
    if (!w) return TA.h.raw(TA.h.esc(s));
    const stem = w.length > 4 ? w.slice(0, Math.max(4, w.length - 2)) : w;
    const re = new RegExp(`(${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\w-]*)`, 'ig');
    // split với nhóm bắt: phần khớp nằm ở chỉ số lẻ
    return TA.h.raw(s.split(re).map((p, i) => (i % 2 ? `<mark>${TA.h.esc(p)}</mark>` : TA.h.esc(p))).join(''));
  }

  // ---------- Âm thanh, ảnh, emoji, họ từ (nội dung lớp sở hữu) ----------
  const text = (x, max = 500) => String(x ?? '').trim().slice(0, max);

  /** Tệp âm thanh hợp lệ theo vùng: { us: 'tai-lieu/…', … }. */
  function audioOf(item) {
    const out = {};
    const a = item && item.audio;
    if (!a || typeof a !== 'object') return out;
    for (const k of ACCENTS) {
      const p = U.mediaPath(a[k], 'audio');
      if (p) out[k] = p;
    }
    return out;
  }
  const hasAudio = (item) => Object.keys(audioOf(item)).length > 0;
  /** Ảnh của nội dung lớp (đường dẫn trong tai-lieu/), hoặc ''. */
  const imageOf = (item) => U.mediaPath(item && item.image, 'image');
  /** Một emoji (không chữ, không số, tối đa 10 điểm mã), hoặc ''. */
  function emojiOf(item) {
    const e = text(item && item.emoji, 32);
    if (!e || [...e].length > 10 || /[\p{L}\p{N}<>&"'\s]/u.test(e)) return '';
    return /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(e) ? e : '';
  }
  /** Họ từ [{ word, pos }] (bỏ mục rỗng, trùng; tối đa 12). */
  function familyOf(item) {
    const f = item && item.family;
    if (!Array.isArray(f)) return [];
    const seen = new Set();
    const out = [];
    for (const x of f) {
      const word = text(x && typeof x === 'object' ? x.word : x, 60);
      const pos = x && typeof x === 'object' ? text(x.pos, 24) : '';
      const k = `${U.fold(word)}|${U.fold(pos)}`;
      if (!word || seen.has(k)) continue;
      seen.add(k);
      out.push({ word, pos });
      if (out.length >= 12) break;
    }
    return out;
  }

  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const objs = (xs, max) => (Array.isArray(xs) ? xs.filter(isObj).slice(0, max) : []);
  /**
   * Khối tra từ điển của nội dung lớp, đã kiểm tra (hình như vocab[].dict trong content/schema/session.schema.json):
   *   { retrieved?, senses?: [{ pos?, en?, vi?, source }], forms?: { plural?, past?, pastParticiple?, ing?, comparative?,
   *     superlative?, source }, family?: [{ word, pos }], synonyms?: [], antonyms?: [], collocations?: [{ text, source, score? }],
   *     examples?: [{ en, vi?, source }], level?: { cefr?, gb?, tsl?, ngsl?, bsl?, nawl? } } (gb: hạng Google Books)
   * Mục không có nguồn hợp lệ bị bỏ (dữ liệu tra tự động luôn mang nhãn nguồn); không còn gì thì null.
   */
  function dictOf(item) {
    const d = item && item.dict;
    if (!isObj(d)) return null;
    const out = {};
    if (U.isISODate(d.retrieved)) out.retrieved = d.retrieved;
    const senses = objs(d.senses, 30).filter((x) => DICT_SOURCES.includes(x.source)).map((x) => ({
      ...(POS.includes(x.pos) ? { pos: x.pos } : {}),
      ...(text(x.en, 300) ? { en: text(x.en, 300) } : {}),
      ...(text(x.vi, 200) ? { vi: text(x.vi, 200) } : {}),
      source: x.source,
    })).filter((x) => x.en || x.vi);
    if (senses.length) out.senses = senses;
    if (isObj(d.forms) && FORM_SOURCES.includes(d.forms.source)) {
      const forms = {};
      for (const k of FORM_KEYS) {
        const w = text(d.forms[k], 60);
        if (w && /^[A-Za-z][A-Za-z'’ -]*$/.test(w)) forms[k] = w;
      }
      if (Object.keys(forms).length) out.forms = { ...forms, source: d.forms.source };
    }
    const fam = familyOf({ family: d.family }).filter((f) => POS.includes(f.pos));
    if (fam.length) out.family = fam;
    for (const k of ['synonyms', 'antonyms']) {
      const xs = [...new Set((Array.isArray(d[k]) ? d[k] : []).map((x) => text(x, 80)).filter(Boolean))].slice(0, 30);
      if (xs.length) out[k] = xs;
    }
    const coll = objs(d.collocations, 30).filter((x) => DICT_SOURCES.includes(x.source) && text(x.text, 120)).map((x) => ({
      text: text(x.text, 120), source: x.source,
      ...(typeof x.score === 'number' && x.score >= 0 && x.score <= 1 ? { score: x.score } : {}),
    }));
    if (coll.length) out.collocations = coll;
    const ex = objs(d.examples, 20).filter((x) => DICT_SOURCES.includes(x.source) && text(x.en, 300))
      .map((x) => ({ en: text(x.en, 300), ...(text(x.vi, 300) ? { vi: text(x.vi, 300) } : {}), source: x.source }));
    if (ex.length) out.examples = ex;
    if (isObj(d.level)) {
      const level = {};
      if (CEFR.includes(d.level.cefr)) level.cefr = d.level.cefr;
      for (const k of ['gb', 'tsl', 'ngsl', 'bsl', 'nawl']) if (Number.isInteger(d.level[k]) && d.level[k] > 0) level[k] = d.level[k];
      if (Object.keys(level).length) out.level = level;
    }
    return Object.keys(out).length ? out : null;
  }

  /**
   * Họ từ để hiện (bảng họ từ) và làm thẻ "Dạng từ": họ từ của tài liệu (family); không có thì họ từ trong khối tra từ điển
   * (dict.family, liên kết phái sinh của WordNet) với chính từ đó ở đầu (docs/luu-tru/ke-hoach-v3.md §A1: không chép sang family).
   */
  function familyFor(item) {
    const own = familyOf(item);
    if (own.length) return own;
    const d = dictOf(item);
    if (!d || !d.family) return [];
    return familyOf({ family: [{ word: text(item && item.word, 60), pos: POS.includes(item.pos) ? item.pos : '' }, ...d.family] });
  }

  /**
   * Các trường âm thanh, ảnh, emoji, họ từ, phiên âm giọng còn lại, khối tra từ điển của một từ trong nội dung lớp,
   * đã kiểm tra; chỉ có trường khác rỗng.
   */
  function contentMedia(v) {
    const out = {};
    const audio = audioOf(v);
    if (Object.keys(audio).length) out.audio = audio;
    if (text(v && v.audioCredit)) out.audioCredit = text(v.audioCredit);
    const img = imageOf(v);
    if (img) out.image = img;
    if (text(v && v.imageCredit)) out.imageCredit = text(v.imageCredit);
    const e = emojiOf(v);
    if (e) out.emoji = e;
    const fam = familyOf(v);
    if (fam.length) out.family = fam;
    if (v && IPA_SOURCES.includes(v.ipaSource) && text(v.ipa)) out.ipaSource = v.ipaSource;
    const ipa2 = text(v && v.ipa2, 80);
    if (ipa2) {
      out.ipa2 = ipa2;
      if (IPA_SOURCES.includes(v.ipa2Source)) out.ipa2Source = v.ipa2Source;
    }
    const dict = dictOf(v);
    if (dict) out.dict = dict;
    return out;
  }
  /** Ghi các trường của contentMedia lên thẻ: trường nguồn không còn thì xoá khỏi thẻ. */
  function applyMedia(card, media) {
    for (const k of MEDIA_KEYS) {
      if (media && k in media) card[k] = media[k];
      else delete card[k];
    }
    return card;
  }

  /** Ghi công bản ghi và ảnh từ nguồn mở: [{ id, word, kind: 'audio' | 'image', text }], theo thứ tự chữ cái. */
  function credits(state) {
    const out = [];
    for (const v of state.vocab) {
      if (text(v.audioCredit)) out.push({ id: v.id, word: v.word, kind: 'audio', text: text(v.audioCredit) });
      if (text(v.imageCredit)) out.push({ id: v.id, word: v.word, kind: 'image', text: text(v.imageCredit) });
    }
    return U.sortBy(out, (x) => `${U.fold(x.word)}|${x.kind}`);
  }

  /** Số từ có phiên âm tự lấy từ Wiktionary (ghi công chung trên trang Nguồn). */
  function ipaCredits(state) {
    return state.vocab.filter((v) => v.ipaSource === 'wiktionary' && text(v.ipa)).length;
  }

  /**
   * Ảnh người học tự thêm: chỉ lưu id tệp (TA.storage.files), không bao giờ lưu dữ liệu ảnh trong state.
   * fileId rỗng = bỏ ảnh. Trả về id cũ để nơi gọi xoá tệp cũ khỏi IndexedDB.
   */
  function setImageFile(state, id, fileId) {
    if (fileId && (typeof fileId !== 'string' || fileId.length > 80 || /^(data|blob|https?):/i.test(fileId))) {
      throw new Error('imageFile chỉ nhận id tệp trong IndexedDB');
    }
    const c = state.vocab.find((v) => v.id === id);
    if (!c) return null;
    const old = c.imageFile || null;
    if (fileId) c.imageFile = fileId; else delete c.imageFile;
    c.updatedAt = new Date().toISOString();
    return old;
  }

  // ---------- Loại thẻ ----------
  /** Thẻ tạo từ lỗi sai (câu hỏi ở mặt trước): không có thẻ thêm. */
  const isMistake = (item) => (item.tags || []).includes('lỗi sai') || !!(item.source && item.source.exerciseId);

  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /**
   * Dạng biến đổi của một từ (số nhiều, quá khứ, -ing, so sánh), không gồm từ phái sinh (-tion, -ly…). Lõi từ điển đã nạp
   * (TA.dict) thì thêm dạng thật của lemma (analysis → analyses, criterion → criteria, go → went); chưa nạp thì chỉ suy theo
   * quy tắc. Hàm đồng bộ: không chờ nạp lõi.
   */
  function inflections(token) {
    const t = token.toLowerCase();
    const out = new Set([t]);
    const forms = TA.dict && TA.dict.isLoaded() ? TA.dict.formsOf(t) : null;
    if (forms) forms.all.forEach((x) => out.add(x));
    if (/^[a-z]+$/.test(t)) {
      const add = (...xs) => xs.forEach((x) => out.add(x));
      add(`${t}s`, `${t}ed`, `${t}ing`, `${t}er`, `${t}est`);
      if (/(s|x|z|ch|sh|o)$/.test(t)) add(`${t}es`);
      if (t.endsWith('e')) add(`${t}d`, `${t}r`, `${t}st`, `${t.slice(0, -1)}ing`);
      if (t.endsWith('ie')) add(`${t.slice(0, -2)}ying`);
      if (/[^aeiou]y$/.test(t)) { const st = t.slice(0, -1); add(`${st}ies`, `${st}ied`, `${st}ier`, `${st}iest`); }
      if (/(^|[^aeiou])[aeiou][bdgklmnprtv]$/.test(t) && t.length <= 6) { const d = t + t.slice(-1); add(`${d}ed`, `${d}ing`, `${d}er`); }
      if (t.endsWith('fe')) add(`${t.slice(0, -2)}ves`);
      else if (t.endsWith('f')) add(`${t.slice(0, -1)}ves`);
    }
    return [...out].sort((a, b) => b.length - a.length);
  }

  /**
   * Thẻ điền từ: tìm từ (hoặc dạng biến đổi của nó) trong câu ví dụ → { before, answer, after }; không có thì null.
   * Bỏ phần trong ngoặc ("set up (a meeting)" → "set up"); từ có sb/sth hay dấu "/" thì không làm thẻ điền.
   */
  function clozeRe(sentence, word, flags) {
    const s = String(sentence || '');
    const w = String(word || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s.trim() || !w || w.length > 60 || /[/;,]/.test(w) || /\b(sb|sth|somebody|something|someone|one's)\b/i.test(w)) return null;
    const body = w.split(' ').map((t) => `(?:${inflections(t).map(escRe).join('|')})`).join('[\\s-]+');
    try { return new RegExp(`(?<![\\p{L}\\p{N}'’-])(${body})(?![\\p{L}\\p{N}-])`, flags); } catch { return null; }
  }
  function cloze(sentence, word) {
    const s = String(sentence || '');
    const re = clozeRe(s, word, 'iu');
    const m = re && re.exec(s);
    return m ? { before: s.slice(0, m.index), answer: m[1], after: s.slice(m.index + m[1].length) } : null;
  }
  /**
   * Như cloze nhưng lấy mọi lần xuất hiện (mặt trước thẻ điền từ che hết, không lộ đáp án ở lần sau):
   * mảng xen kẽ [chữ, đáp án, chữ, …, đáp án, chữ] (chỉ số lẻ là đáp án); không có thì null.
   */
  function clozeParts(sentence, word) {
    const s = String(sentence || '');
    const re = clozeRe(s, word, 'giu');
    if (!re) return null;
    const parts = [];
    let at = 0;
    for (const m of s.matchAll(re)) {
      parts.push(s.slice(at, m.index), m[1]);
      at = m.index + m[1].length;
    }
    if (!parts.length) return null;
    parts.push(s.slice(at));
    return parts;
  }

  /**
   * Từ này có dùng được loại thẻ thêm `kind` không. env: { localVoice } (máy có giọng tiếng Anh).
   *  - rev (Việt → Anh): từ có nghĩa;  - listen (nghe → nghĩa): có bản ghi, hoặc máy có giọng tiếng Anh;
   *  - cloze (điền từ): câu ví dụ chứa từ hoặc dạng biến đổi;  - forms (dạng từ): họ từ (của tài liệu, không có thì của khối
   *    tra từ điển) có ít nhất một từ khác.
   */
  function extraOk(item, kind, env = {}) {
    if (!item || isMistake(item) || !text(item.word) || !text(item.meaning)) return false;
    switch (kind) {
      case 'rev': return true;
      case 'listen': return hasAudio(item) || !!(env && env.localVoice);
      case 'cloze': return !!cloze(item.example, item.word);
      case 'forms': {
        const fam = familyFor(item);
        return fam.length >= 2 && fam.some((f) => U.fold(f.word) !== U.fold(item.word));
      }
      default: return false;
    }
  }

  TA.vocab = {
    ACCENTS, MEDIA_KEYS, DICT_SOURCES,
    add, update, remove, hasSense, addSense, refsOf, findDuplicate, sameWord, wordIndex, normPos, wordKey, wordKeys, parseBulk, parseDelimited, mapDelimitedRows, importRows, search, highlight,
    audioOf, hasAudio, imageOf, emojiOf, familyOf, familyFor, dictOf, contentMedia, applyMedia, credits, ipaCredits, setImageFile,
    isMistake, inflections, clozeRe, cloze, clozeParts, extraOk,
  };
})(window.TA);
