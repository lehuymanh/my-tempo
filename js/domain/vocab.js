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
    const card = {
      id: U.uid('w'),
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
      srs: TA.srs.newSrs(data.date || U.todayISO()),
      createdAt: now,
      updatedAt: now,
    };
    state.vocab.push(card);
    return card;
  }

  function update(state, id, patch) {
    const c = state.vocab.find((v) => v.id === id);
    if (!c) return null;
    Object.assign(c, patch, { updatedAt: new Date().toISOString() });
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

  function findDuplicate(state, word, exceptId) {
    const k = U.fold(word);
    if (!k) return null;
    return state.vocab.find((v) => v.id !== exceptId && U.fold(v.word) === k) || null;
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

  /**
   * Lõi đọc danh sách từ (không phụ thuộc tệp). Mỗi dòng: "word (pos) /ipa/ - nghĩa" (phiên âm và loại từ theo
   * thứ tự nào cũng được), hoặc các ô cách nhau bằng tab (dán từ bảng tính). Bỏ số thứ tự và dấu đầu dòng
   * ("1.", "-", "•", "a)"), dấu Markdown (**, ==, <u>), hàng tiêu đề và cột STT. Trong các ô, phiên âm và loại từ
   * (kể cả "noun", "động từ") nhận theo dạng; ô tiếng Anh chứa từ là câu ví dụ, ô còn lại đầu tiên là nghĩa.
   * Giống hệt parseVocabLines trong tools/lib/content.mjs (lệnh vocab của CLI); test so hai bên.
   */
  function parseVocabLines(text) {
    const rows = [];
    for (const rawLine of String(text || '').split(/\r?\n/)) {
      let line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      line = line.replace(/^(?:[-*+•–—]|\d{1,3}[.)]|[a-zA-Z][.)])\s+/, '').replace(/\*\*|==|`|<\/?u>/gi, '').trim();
      if (!line) continue;
      let word = line, meaning = '', ipa = '', pos = '', example = '';
      if (line.includes('\t')) {
        const cells = line.split('\t').map((c) => unmark(c)).filter(Boolean);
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
   * (dict.family, liên kết phái sinh của WordNet) với chính từ đó ở đầu (docs/ke-hoach-v3.md §A1: không chép sang family).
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
  function cloze(sentence, word) {
    const s = String(sentence || '');
    const w = String(word || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s.trim() || !w || w.length > 60 || /[/;,]/.test(w) || /\b(sb|sth|somebody|something|someone|one's)\b/i.test(w)) return null;
    const body = w.split(' ').map((t) => `(?:${inflections(t).map(escRe).join('|')})`).join('[\\s-]+');
    let m;
    try { m = new RegExp(`(?<![\\p{L}\\p{N}'’-])(${body})(?![\\p{L}\\p{N}-])`, 'iu').exec(s); } catch { return null; }
    return m ? { before: s.slice(0, m.index), answer: m[1], after: s.slice(m.index + m[1].length) } : null;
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
    add, update, remove, findDuplicate, parseBulk, search, highlight,
    audioOf, hasAudio, imageOf, emojiOf, familyOf, familyFor, dictOf, contentMedia, applyMedia, credits, ipaCredits, setImageFile,
    isMistake, inflections, cloze, extraOk,
  };
})(window.TA);
