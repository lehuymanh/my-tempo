/**
 * Bộ phân tích phụ đề (docs/luu-tru/ke-hoach-v3.md §B2): tệp phụ đề hoặc lời thoại dán → câu chép chính tả có mốc thời gian.
 * MỘT mã cho ba nơi: màn "Tạo bài chép chính tả" (js/features/dictation-new.js), lệnh `node tools/content.mjs dictation
 * import` và công cụ MCP nhip_create_dictation (hai nơi sau nạp tệp này qua tools/lib/domain-loader.mjs, loadDomain(SUBTITLE_FILES)).
 * Không đụng DOM, kho dữ liệu hay mạng; không dùng TextDecoder (vm của Node không có): bảng mã tự giải.
 * Tách câu, tham số GAP_BREAK, MAX_DUR, MAX_WORDS, MIN_WORDS, MIN_CLAUSE_CHARS, PAD: TA.dictation (dictation-engine.js).
 *
 *   detect(bytes | chuỗi, tên)         → { format, encoding, bom, text, fps?, needFps?, reason? } (format null: không phải phụ đề chữ)
 *   decode(bytes, { encoding? })       → { text, encoding, bom }   BOM → NUL (UTF-16) → UTF-8 nghiêm → windows-1252 (bảng 32 mục 0x80–0x9F)
 *   parse(text, format, { fps })       → cues [{ start, end, text, raw, n, speaker?, words?: [{ t, w, e, p?, l }], … }]
 *   clean(cues, opts)                  → cues đã dọn (+ .stats): cue cuộn của YouTube, chồng lấn, thẻ âm thanh, người nói, cue quá ngắn
 *   toSentences(cues, opts)            → segments [{ i, start, end, text, speaker?, cueFrom, cueTo, confidence, flags? }] (+ .dropped)
 *   group(segments, opts)              → sets [{ k, title, from, to, start, end, count, seconds, segments }]
 *   difficulty(segment | segments, core?) → { score, label: 'de' | 'vua' | 'kho', wps, words, … }
 *   fromPaste(text)                    → { format, cues, … } (bảng "Show transcript" của YouTube, SRT/VTT dán thẳng, chữ thường không mốc)
 *   toVtt(segments)                    → chuỗi WebVTT cho <track>
 *   load(bytes, tên, opts)             → detect + parse + dịch mốc (offset) trong một bước
 *   analyze(cues, opts)                → clean + toSentences + group + độ khó + cờ (cùng kết quả cho ứng dụng, lệnh, MCP)
 *
 * Định dạng: SRT, WebVTT (mốc từng từ, <v>, <c>, NOTE, STYLE, REGION, thực thể), ASS/SSA (\k, Name, \N), TTML/DFXP (đồng hồ,
 * khung hình, bù s|ms|f|t, dur, begin cộng dồn), SBV, YouTube json3, srv1, srv3, Whisper JSON (+ WhisperX), whisper.cpp JSON,
 * LRC (+ mở rộng, offset), SAMI, MicroDVD (cần fps), bảng "Show transcript" của YouTube (mốc m:ss hoặc h:mm:ss trên dòng riêng hoặc
 * đầu dòng; dán hay lưu thành .txt), chữ thường không mốc. `text` của câu là nguyên văn phụ đề sau khi bỏ thẻ.
 */
(function (TA) {
  'use strict';

  const E = TA.dictation;
  if (!E || !E.PARAMS) throw new Error('[subtitles] js/domain/dictation-engine.js phải được nạp trước js/domain/subtitles.js');
  const P = E.PARAMS;

  // ---------- Tiện ích ----------
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const collapse = (s) => String(s ?? '').replace(/[\s​﻿]+/g, ' ').trim();
  const NL = /\r\n|\r|\n/;
  /** Lỗi có mã (không dùng class: ngữ cảnh vm của lệnh khác realm với Node). */
  function fail(code, message) {
    const e = new Error(message);
    e.code = code;
    return e;
  }
  const fracSec = (frac) => (frac ? Number(`0.${String(frac).slice(0, 9)}`) : 0);
  /** giờ, phút, giây + phần thập phân → giây (phần thập phân đọc là số thập phân: ",5" = 0,5 s). */
  const clockSec = (h, m, s, frac) => Number(h || 0) * 3600 + Number(m) * 60 + Number(s) + fracSec(frac);
  /** "1:02:03,5", "02:03.250", "3:07" → giây; null khi không đúng. */
  function parseClock(str) {
    const m = /^\s*(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,9}))?\s*$/.exec(String(str));
    return m ? clockSec(m[1], m[2], m[3], m[4]) : null;
  }
  const pad2 = (n) => String(n).padStart(2, '0');
  const stamp = (t, sep = '.') => {
    const ms = Math.max(0, Math.round(t * 1000));
    return `${pad2(Math.floor(ms / 3600000))}:${pad2(Math.floor(ms / 60000) % 60)}:${pad2(Math.floor(ms / 1000) % 60)}${sep}${String(ms % 1000).padStart(3, '0')}`;
  };
  const mmss = (t) => `${Math.floor(t / 60)}:${pad2(Math.floor(t % 60))}`;

  // ---------- Thực thể HTML ----------
  const NAMED = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", lrm: '', rlm: '', zwj: '', zwnj: '', ensp: ' ', emsp: ' ', thinsp: ' ',
    ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', dagger: '†', Dagger: '‡',
    bull: '•', hellip: '…', permil: '‰', prime: '′', Prime: '″', lsaquo: '‹', rsaquo: '›', euro: '€', trade: '™',
    larr: '←', rarr: '→', infin: '∞', ne: '≠', le: '≤', ge: '≥',
  };
  ('nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot '
    + 'cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml '
    + 'Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig '
    + 'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute '
    + 'ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml')
    .split(' ').forEach((n, i) => { NAMED[n] = String.fromCharCode(160 + i); });

  /** &amp; &#39; &#x27; &eacute; … → ký tự; thực thể lạ giữ nguyên. Một lượt, không giải mã hai lần. */
  function decodeEntities(s) {
    return String(s).replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,15}));/g, (m, dec, hex, name) => {
      if (name) return Object.prototype.hasOwnProperty.call(NAMED, name) ? NAMED[name] : m;
      const cp = dec ? Number(dec) : parseInt(hex, 16);
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : m;
    });
  }

  // ---------- Bảng mã ----------
  function toBytes(x) {
    if (x == null) return new Uint8Array(0);
    if (typeof x === 'string') throw fail('BYTES', 'cần dãy byte, không phải chuỗi');
    const tag = Object.prototype.toString.call(x);
    if (tag === '[object ArrayBuffer]' || tag === '[object SharedArrayBuffer]') return new Uint8Array(x);
    if (x.buffer && typeof x.byteLength === 'number' && typeof x.byteOffset === 'number') return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
    if (typeof x.length === 'number') return Uint8Array.from(x);
    throw fail('BYTES', 'không đọc được dữ liệu tệp (cần Uint8Array, ArrayBuffer hoặc Buffer)');
  }

  const FLUSH = 8192;
  /** UTF-8 nghiêm như TextDecoder('utf-8', { fatal: true }): byte sai, dạng dài thừa, nửa thay thế, quá U+10FFFF → null. */
  function utf8Strict(b, i = 0) {
    const n = b.length;
    let out = '';
    let u = [];
    while (i < n) {
      const c = b[i];
      let cp;
      if (c < 0x80) { cp = c; i += 1; }
      else if (c >= 0xc2 && c <= 0xdf) {
        const c1 = b[i + 1];
        if ((c1 & 0xc0) !== 0x80) return null;
        cp = ((c & 0x1f) << 6) | (c1 & 0x3f);
        i += 2;
      } else if (c >= 0xe0 && c <= 0xef) {
        const c1 = b[i + 1], c2 = b[i + 2];
        if ((c1 & 0xc0) !== 0x80 || (c2 & 0xc0) !== 0x80) return null;
        if ((c === 0xe0 && c1 < 0xa0) || (c === 0xed && c1 > 0x9f)) return null;
        cp = ((c & 0x0f) << 12) | ((c1 & 0x3f) << 6) | (c2 & 0x3f);
        i += 3;
      } else if (c >= 0xf0 && c <= 0xf4) {
        const c1 = b[i + 1], c2 = b[i + 2], c3 = b[i + 3];
        if ((c1 & 0xc0) !== 0x80 || (c2 & 0xc0) !== 0x80 || (c3 & 0xc0) !== 0x80) return null;
        if ((c === 0xf0 && c1 < 0x90) || (c === 0xf4 && c1 > 0x8f)) return null;
        cp = ((c & 0x07) << 18) | ((c1 & 0x3f) << 12) | ((c2 & 0x3f) << 6) | (c3 & 0x3f);
        i += 4;
      } else return null;
      if (cp > 0xffff) { cp -= 0x10000; u.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff)); } else u.push(cp);
      if (u.length >= FLUSH) { out += String.fromCharCode.apply(null, u); u = []; }
    }
    return u.length ? out + String.fromCharCode.apply(null, u) : out;
  }

  function utf16(b, i, le) {
    const n = b.length - ((b.length - i) & 1);
    let out = '';
    let u = [];
    for (; i < n; i += 2) {
      u.push(le ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1]);
      if (u.length >= FLUSH) { out += String.fromCharCode.apply(null, u); u = []; }
    }
    return u.length ? out + String.fromCharCode.apply(null, u) : out;
  }

  /**
   * windows-1252: 0x00–0x7F và 0xA0–0xFF như Latin-1; 0x80–0x9F theo bảng 32 mục dưới đây. Không dùng
   * TextDecoder('windows-1252'): từ Node 22.13 (và 20.18.3) nó bỏ lặng các byte này (ngoặc kép cong, dấu ba chấm, gạch ngang, €).
   * Năm byte không gán (0x81, 0x8D, 0x8F, 0x90, 0x9D) cho ra ký tự điều khiển cùng số, như đặc tả WHATWG.
   */
  const CP1252_HIGH = [
    0x20ac, 0x0081, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x008d, 0x017d, 0x008f,
    0x0090, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x009d, 0x017e, 0x0178,
  ];
  function cp1252(b, i = 0) {
    let out = '';
    let u = [];
    for (; i < b.length; i++) {
      const c = b[i];
      u.push(c >= 0x80 && c <= 0x9f ? CP1252_HIGH[c - 0x80] : c);
      if (u.length >= FLUSH) { out += String.fromCharCode.apply(null, u); u = []; }
    }
    return u.length ? out + String.fromCharCode.apply(null, u) : out;
  }

  const ENCODINGS = Object.freeze({ 'utf-8': 'UTF-8', 'utf-16le': 'UTF-16 LE', 'utf-16be': 'UTF-16 BE', 'windows-1252': 'Windows-1252 (Latin-1)' });
  const ALIASES = { utf8: 'utf-8', 'utf-8': 'utf-8', 'utf-16': 'utf-16le', utf16: 'utf-16le', utf16le: 'utf-16le', 'utf-16le': 'utf-16le', utf16be: 'utf-16be', 'utf-16be': 'utf-16be', latin1: 'windows-1252', 'iso-8859-1': 'windows-1252', cp1252: 'windows-1252', 'windows-1252': 'windows-1252', ansi: 'windows-1252' };

  /**
   * Byte → chữ. Thứ tự dò (BOM thắng mọi suy đoán): BOM UTF-8 / UTF-16 LE / BE → byte NUL đều ở vị trí lẻ hoặc chẵn là UTF-16 không BOM
   * (chữ Latinh thuần cũng qua được bộ giải mã UTF-8 nghiêm vì NUL là UTF-8 hợp lệ, nên phải xét NUL trước) → UTF-8 nghiêm →
   * windows-1252. opts.encoding ép bảng mã (khi người học chọn lại); có BOM thì BOM thắng.
   */
  function decode(bytes, opts = {}) {
    const b = toBytes(bytes);
    let enc = null;
    let start = 0;
    let bom = false;
    if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) { bom = true; start = 3; enc = 'utf-8'; }
    else if (b[0] === 0xff && b[1] === 0xfe) { bom = true; start = 2; enc = 'utf-16le'; }
    else if (b[0] === 0xfe && b[1] === 0xff) { bom = true; start = 2; enc = 'utf-16be'; }
    if (!enc && opts.encoding) {
      enc = ALIASES[String(opts.encoding).toLowerCase()] || null;
      if (!enc) throw fail('ENCODING', `bảng mã "${opts.encoding}" chưa hỗ trợ (có: ${Object.keys(ENCODINGS).join(', ')})`);
    }
    if (!enc) {
      // UTF-16 không BOM: chữ Latinh có byte NUL ở mọi vị trí lẻ (LE) hoặc chẵn (BE) và gần như không có ở vị trí kia;
      // tệp nhị phân (video, ảnh) có NUL ở cả hai vị trí nên không bị nhận nhầm
      const sample = Math.min(b.length, 65536);
      let odd = 0, even = 0;
      for (let i = 0; i < sample; i++) if (b[i] === 0) { if (i & 1) odd += 1; else even += 1; }
      const half = Math.max(1, sample / 2);
      if (sample >= 4 && odd / half >= 0.2 && even / half <= 0.05) enc = 'utf-16le';
      else if (sample >= 4 && even / half >= 0.2 && odd / half <= 0.05) enc = 'utf-16be';
      else enc = utf8Strict(b, 0) != null ? 'utf-8' : 'windows-1252';
    }
    let text;
    if (enc === 'utf-8') {
      text = utf8Strict(b, start);
      if (text == null) { text = cp1252(b, start); enc = 'windows-1252'; }   // ép UTF-8 mà byte sai: không bỏ lặng, giải như windows-1252
    } else if (enc === 'utf-16le') text = utf16(b, start, true);
    else if (enc === 'utf-16be') text = utf16(b, start, false);
    else text = cp1252(b, start);
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    return { text, encoding: enc, bom };
  }

  // Tệp UTF-8 từng bị mở như windows-1252 rồi lưu lại thì "I’m" thành "Iâ€™m": byte vẫn là UTF-8 hợp lệ nên bộ dò bảng mã không thấy.
  // Chỉ chữa khi có dấu hiệu chắc chắn, và chỉ những cụm giải ngược ra đúng một chữ Latinh, chữ Việt hay dấu câu.
  const HIGH = String.fromCharCode(...CP1252_HIGH);
  const CONT = `[\\u00a0-\\u00bf${HIGH}]`;
  const MOJI_SIGN = new RegExp(`\u00e2\u20ac${CONT}|\u00c3${CONT}|\u00c2[\\u00a0-\\u00bf]|\u00e1[\u00ba\u00bb]${CONT}|\u00c6[\u00a0\u00a1\u00af\u00b0]`);
  const MOJI = new RegExp(`[\\u00e0-\\u00ef]${CONT}{2}|[\\u00c2-\\u00df]${CONT}`, 'g');
  const MOJI_OK = /^[\u00a0-\u024f\u1ea0-\u1eff\u2010-\u2026\u20ac\u2122]$/;
  const byteOf = (ch) => { const c = ch.charCodeAt(0); const i = CP1252_HIGH.indexOf(c); return i >= 0 ? 0x80 + i : c; };
  /** → { text, repaired: null | { count, from, to } }; from, to: một từ làm ví dụ cho lời báo. */
  function repairMojibake(text) {
    if (!MOJI_SIGN.test(text)) return { text, repaired: null };
    let count = 0;
    const undo = (s, tally) => s.replace(MOJI, (m) => {
      const t = utf8Strict(Uint8Array.from([...m], byteOf), 0);
      if (!t || !MOJI_OK.test(t)) return m;
      if (tally) count += 1;
      return t;
    });
    const out = undo(text, true);
    if (!count) return { text, repaired: null };
    const from = (text.match(/\S+/g) || []).find((w) => undo(w) !== w) || '';
    return { text: out, repaired: { count, from: from.slice(0, 40), to: undo(from).slice(0, 40) } };
  }

  // ---------- XML tối thiểu (TTML, srv1, srv3, SAMI dùng chung) ----------
  // Tuyến tính với tệp hỏng, tệp độc: chú thích, CDATA, <? … không đóng thì kéo tới hết tệp (thay vì quét lại tới cuối ở mỗi
  // chỗ mở); tên thẻ, tên thuộc tính, giá trị không ngoặc không chứa "<", nên thẻ thiếu ">" không nuốt cả phần sau (32 KB toàn
  // "<" từng mất 8,5 giây; 64 KB "<a\n" 15 giây)
  const XML_TOKEN = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[([\s\S]*?)(?:\]\]>|$)|<\?[\s\S]*?(?:\?>|$)|<![A-Za-z][^>]*>|<\/\s*([^\s>]+)\s*>|<([^\s/>!?<]+)((?:\s+[^\s=/><]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s><]+))?)*)\s*(\/?)>|([^<]+)/g;
  const XML_ATTR = /([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  const localName = (n) => String(n).toLowerCase().replace(/^.*:/, '');

  /** Cây { name, attrs, children } (name là tên cục bộ chữ thường; attrs khoá chữ thường, có cả khoá bỏ tiền tố). Chịu thẻ thiếu đóng. */
  function parseXml(src) {
    const root = { name: '#root', attrs: {}, children: [] };
    const stack = [root];
    const open = new Map(); // số phần tử đang mở theo tên: thẻ đóng không khớp bỏ qua ngay, không quét cả ngăn xếp
    XML_TOKEN.lastIndex = 0;
    let m;
    while ((m = XML_TOKEN.exec(src))) {
      const top = stack[stack.length - 1];
      if (m[1] !== undefined) { top.children.push(m[1]); continue; }
      if (m[2] !== undefined) {
        const name = localName(m[2]);
        if (!open.get(name)) continue;
        for (let k = stack.length - 1; k > 0; k--) {
          open.set(stack[k].name, open.get(stack[k].name) - 1);
          if (stack[k].name === name) { stack.length = k; break; }
        }
        continue;
      }
      if (m[3] !== undefined) {
        const node = { name: localName(m[3]), attrs: {}, children: [] };
        const a = m[4] || '';
        XML_ATTR.lastIndex = 0;
        let am;
        while ((am = XML_ATTR.exec(a))) {
          const v = decodeEntities(am[2] ?? am[3] ?? am[4] ?? '');
          const key = am[1].toLowerCase();
          node.attrs[key] = v;
          const bare = key.replace(/^.*:/, '');
          if (!(bare in node.attrs)) node.attrs[bare] = v;
        }
        top.children.push(node);
        if (!m[5]) { stack.push(node); open.set(node.name, (open.get(node.name) || 0) + 1); }
        continue;
      }
      if (m[6] !== undefined) top.children.push(decodeEntities(m[6]));
    }
    return root;
  }
  const kids = (n) => n.children.filter((c) => typeof c !== 'string');
  function findNode(n, name) {
    if (n.name === name) return n;
    for (const c of kids(n)) { const r = findNode(c, name); if (r) return r; }
    return null;
  }
  const textOf = (n) => n.children.map((c) => (typeof c === 'string' ? c : c.name === 'br' ? '\n' : textOf(c))).join('');

  // ---------- Cue và mốc từng từ ----------
  const normRaw = (raw) => String(raw ?? '').replace(/[   ]/g, ' ').split('\n')
    .map((l) => l.replace(/[ \t\r\f\v​﻿]+/g, ' ').trim()).filter(Boolean).join('\n');

  /** Cue: text một dòng (đã gộp khoảng trắng), raw giữ xuống dòng; start, end null khi không có mốc (chữ thường). */
  function mkCue(start, end, rawText, extra) {
    const raw = normRaw(rawText);
    return { start: isNum(start) ? r3(start) : null, end: isNum(end) ? r3(end) : null, text: raw.replace(/\n/g, ' '), raw, ...(extra || {}) };
  }

  /**
   * Các mảnh chữ có mốc → { raw, words }. parts: [{ t (giây | null), s, e?, p? }]; s có thể chứa khoảng trắng, "\n".
   * Từ nhận mốc của mảnh chứa ký tự đầu của từ (âm tiết ASS "Hel" + "lo" thành một từ, mốc của "Hel"); mảnh có nhiều từ thì
   * các từ sau nội suy theo ký tự tới mốc mảnh kế (hoặc cueEnd); từ không có mốc (số, dấu của WhisperX) nội suy giữa hai từ có mốc.
   * words[k].e: mốc cuối khai báo (Whisper) hoặc mốc đầu từ kế, từ cuối là cueEnd; l: số thứ tự dòng (không tính dòng trống).
   * Không mảnh nào có mốc thì words là undefined.
   */
  function fromParts(parts, cueStart, cueEnd) {
    let full = '';
    const starts = [];
    for (const p of parts) { starts.push(full.length); full += p.s; }
    const raw = normRaw(full);
    if (!parts.some((p) => isNum(p.t))) return { raw, words: undefined };
    const words = [];
    const re = /\S+/g;
    let m, k = 0, lastEnd = 0, l = 0;
    const firstOf = parts.map((p) => { const i = p.s.search(/\S/); return i < 0 ? -1 : i; });
    const lastWord = new Array(parts.length).fill(-1);
    while ((m = re.exec(full))) {
      if (words.length && /\n/.test(full.slice(lastEnd, m.index))) l += 1;
      lastEnd = m.index + m[0].length;
      while (k + 1 < parts.length && starts[k + 1] <= m.index) k += 1;
      const part = parts[k];
      let t = part.t;
      const a = starts[k] + Math.max(0, firstOf[k]);
      if (isNum(t) && m.index > a) {
        // từ bắt đầu giữa mảnh (từ thứ hai trong mảnh nhiều từ, hoặc sau phần đuôi của từ trước): nội suy theo ký tự tới mốc mảnh có mốc kế tiếp
        let j = k + 1;
        while (j < parts.length && !isNum(parts[j].t)) j += 1;
        const spanEnd = j < parts.length ? parts[j].t : cueEnd;
        const len = Math.max(1, part.s.replace(/\s+$/, '').length - Math.max(0, firstOf[k]));
        t = part.t + Math.max(0, Math.min(1, (m.index - a) / len)) * Math.max(0, spanEnd - part.t);
      }
      words.push({ t: isNum(t) ? t : null, w: m[0], l, p: part.p, part: k });
      lastWord[k] = words.length - 1;
    }
    fillTimes(words, cueStart, cueEnd);
    words.forEach((w, i) => {
      const part = parts[w.part];
      const realEnd = lastWord[w.part] === i && isNum(part.e);
      w.e = realEnd ? part.e : i + 1 < words.length ? words[i + 1].t : cueEnd;
      if (!realEnd) w.eEst = true;
      if (!isNum(w.e) || w.e < w.t) w.e = w.t;
      w.t = r3(w.t);
      w.e = r3(w.e);
      delete w.part;
      if (w.p == null) delete w.p;
    });
    return { raw, words };
  }

  /** Từ chưa có mốc (t null): nội suy tuyến tính theo thứ tự giữa hai từ có mốc (hoặc đầu, cuối cue); mốc không giảm. */
  function fillTimes(words, cueStart, cueEnd) {
    for (let i = 0; i < words.length; i++) {
      if (words[i].t != null) continue;
      let i0 = i - 1;
      while (i0 >= 0 && words[i0].t == null) i0 -= 1;
      let i1 = i + 1;
      while (i1 < words.length && words[i1].t == null) i1 += 1;
      const t0 = i0 >= 0 ? words[i0].t : cueStart, t1 = i1 < words.length ? words[i1].t : cueEnd;
      const a = i0 >= 0 ? i0 : -1, z = i1 < words.length ? i1 : words.length;
      words[i].t = t0 + ((t1 - t0) * (i - a)) / Math.max(1, z - a);
    }
    for (let i = 1; i < words.length; i++) if (words[i].t < words[i - 1].t) words[i].t = words[i - 1].t;
  }

  /** Cue từ các mảnh có mốc (bỏ words nếu mảnh không có mốc nào). */
  function cueFromParts(start, end, parts, extra) {
    const { raw, words } = fromParts(parts, start, end);
    const c = mkCue(start, end, raw, extra);
    if (words && words.length) c.words = words;
    return c;
  }

  // ---------- SRT (chuẩn thực tế là FFmpeg srtdec.c) ----------
  const SRT_TIME = /^\s*(\d+):(\d{1,2}):(\d{1,2})[,.](\d{1,9})\s*-->\s*(\d+):(\d{1,2}):(\d{1,2})[,.](\d{1,9})/;
  /** <b>, <i>, <font …>, {\an8}, {\…} bỏ; <br> xuống dòng. Không giải mã thực thể HTML (SRT không có, FFmpeg cũng không). */
  const stripSrt = (s) => s.replace(/<br\s*\/?>/gi, '\n').replace(/\{\\[^}]*\}/g, '').replace(/<\/?[A-Za-z][^>\n]*>/g, '');

  function parseSrt(text) {
    const lines = text.split(NL);
    const cues = [];
    let cur = null;
    const flush = () => {
      if (cur) cues.push(mkCue(cur.start, cur.end, stripSrt(cur.lines.join('\n'))));
      cur = null;
    };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const m = SRT_TIME.exec(line);
      if (m) {
        flush();
        cur = { start: clockSec(m[1], m[2], m[3], m[4]), end: clockSec(m[5], m[6], m[7], m[8]), lines: [] };
        continue;
      }
      if (!cur) continue;
      const t = line.trim();
      if (t === '') flush();
      else if (/^-?\d+$/.test(t) && i + 1 < lines.length && SRT_TIME.test(lines[i + 1])) flush();   // số thứ tự của cue sau, thiếu dòng trống
      else cur.lines.push(line);
    }
    flush();
    return cues;
  }

  // ---------- WebVTT ----------
  const VTT_TIME = /^\s*((?:\d+:)?\d{1,2}:\d{1,2}[.,]\d{1,9})\s*-->\s*((?:\d+:)?\d{1,2}:\d{1,2}[.,]\d{1,9})/;
  const VTT_TAG = /<((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})>|<(\/?)([A-Za-z][A-Za-z0-9]*)([^>]*)>/g;

  /** Một cue VTT: bỏ <c>, <i>, <b>, <u>, <lang>; <v Tên> thành speaker; <00:00:01.500> là mốc từng từ; <rt> (chú âm) bỏ. */
  function vttCue(lines, start, end) {
    const voices = new Set();
    for (const ln of lines) for (const m of ln.matchAll(/<v(?:\.[^\s>]*)?\s+([^>]+)>/g)) voices.add(collapse(decodeEntities(m[1])));
    const multi = voices.size > 1;
    const parts = [];
    let t = start, timed = false, rt = false;
    lines.forEach((ln, li) => {
      if (li) parts.push({ t, s: '\n' });
      let last = 0, m;
      const push = (s) => { if (s && !rt) parts.push({ t, s: decodeEntities(s) }); };
      VTT_TAG.lastIndex = 0;
      while ((m = VTT_TAG.exec(ln))) {
        push(ln.slice(last, m.index));
        last = m.index + m[0].length;
        if (m[1] !== undefined) {
          const v = parseClock(m[1]);
          if (v != null) { t = v; timed = true; }
          continue;
        }
        const name = m[3].toLowerCase();
        if (name === 'rt') rt = !m[2];
        else if (name === 'v' && !m[2] && multi) {
          const nm = collapse(decodeEntities(m[4].replace(/^[^\s]*\s*/, '')));
          if (nm) parts.push({ t, s: `${nm}` });   // nhiều giọng trong một cue: clean tách lượt theo dấu này
        }
      }
      push(ln.slice(last));
    });
    const r = fromParts(parts, start, end);
    const extra = {};
    if (voices.size === 1) extra.speaker = [...voices][0];
    const c = mkCue(start, end, r.raw, extra);
    if (timed && !multi && r.words && r.words.length) c.words = r.words;
    return c;
  }

  function parseVtt(text) {
    const src = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]+\n(?=[^\n]*-->)/g, '\n\n');
    const cues = [];
    for (const block of src.split(/\n{2,}/)) {
      const lines = block.split('\n');
      if (/^(?:NOTE|STYLE|REGION)(?:[ \t]|$)/.test(lines[0].trim())) continue;
      const idx = lines.findIndex((l) => VTT_TIME.test(l));
      if (idx < 0) continue;
      const m = VTT_TIME.exec(lines[idx]);
      const start = parseClock(m[1]), end = parseClock(m[2]);
      if (start == null || end == null) continue;
      cues.push(vttCue(lines.slice(idx + 1), start, end));
    }
    return cues;
  }

  // ---------- ASS / SSA ----------
  const ASS_TIME = /^\s*(\d+):(\d{1,2}):(\d{1,2})[.:](\d{1,3})\s*$/;
  /** Tách n trường bằng dấu phẩy, trường cuối nhận phần còn lại (chữ thoại có thể chứa dấu phẩy). */
  function assFields(s, n) {
    const out = [];
    let rest = s;
    for (let i = 0; i < n - 1; i++) {
      const c = rest.indexOf(',');
      if (c < 0) { out.push(rest); rest = ''; continue; }
      out.push(rest.slice(0, c));
      rest = rest.slice(c + 1);
    }
    out.push(rest);
    return out;
  }
  /** Chữ ASS: bỏ khối {\…}; \N xuống dòng, \n và \h là dấu cách; \k, \K, \kf, \ko là thời lượng âm tiết (phần trăm giây). */
  function assText(s, start) {
    const parts = [];
    let acc = 0, kara = false, drawing = false, pend = null;
    for (const ch of s.split(/(\{[^}]*\})/)) {
      if (ch.length > 1 && ch[0] === '{' && ch[ch.length - 1] === '}') {
        for (const p of ch.matchAll(/\\p(\d+)/g)) if (Number(p[1]) > 0) drawing = true;
        for (const k of ch.matchAll(/\\(?:kf|ko|K|k)(\d+(?:\.\d+)?)/g)) { kara = true; pend = Number(k[1]) / 100; }
        continue;
      }
      if (!ch) continue;
      parts.push({ t: start + acc, s: ch.replace(/\\N/g, '\n').replace(/\\[nh]/g, ' ') });
      if (pend != null) { acc += pend; pend = null; }
    }
    return { parts, kara, drawing };
  }

  function parseAss(text) {
    const cues = [];
    let section = '', fmt = null;
    for (const rawLine of text.split(NL)) {
      const line = rawLine.trim();
      if (!line || line[0] === ';') continue;
      const sec = /^\[([^\]]+)\]$/.exec(line);
      if (sec) { section = sec[1].toLowerCase(); continue; }
      if (section !== 'events') continue;
      let m = /^Format:\s*(.*)$/i.exec(line);
      if (m) { fmt = m[1].split(',').map((x) => x.trim().toLowerCase()); continue; }
      m = /^Dialogue:\s*(.*)$/i.exec(line);
      if (!m) continue;   // Comment: và dòng khác bỏ
      const cols = fmt || ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
      const f = assFields(m[1], cols.length);
      const get = (k) => { const i = cols.indexOf(k); return i >= 0 ? f[i] : ''; };
      const ts = ASS_TIME.exec(get('start')), te = ASS_TIME.exec(get('end'));
      if (!ts || !te) continue;
      const start = clockSec(ts[1], ts[2], ts[3], ts[4]), end = clockSec(te[1], te[2], te[3], te[4]);
      const r = assText(get('text'), start);
      if (r.drawing) continue;   // hình vẽ vector ({\p1}), không phải lời thoại
      const extra = { style: get('style').trim() };
      const name = get('name').trim();
      if (name) extra.speaker = name;
      const effect = get('effect').trim();
      if (effect) extra.effect = effect;
      const rr = fromParts(r.parts, start, end);
      const c = mkCue(start, end, rr.raw, extra);
      if (r.kara && rr.words && rr.words.length) c.words = rr.words;
      cues.push(c);
    }
    return cues;
  }

  // ---------- TTML / DFXP / IMSC1 / EBU-TT-D ----------
  /** ttp:frameRate × ttp:frameRateMultiplier, ttp:tickRate (mặc định 1 khi không có frameRate). Không ghi frameRate: 30 khung/giây. */
  function ttmlTimer(tt) {
    const rate = parseFloat(tt.attrs.framerate);
    const hasRate = Number.isFinite(rate) && rate > 0;
    let mult = 1;
    const mm = /^\s*(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s*$/.exec(tt.attrs.frameratemultiplier || '');
    if (mm && Number(mm[2])) mult = Number(mm[1]) / Number(mm[2]);
    const sub = parseFloat(tt.attrs.subframerate) || 1;
    return { fps: (hasRate ? rate : 30) * mult, hasRate, tick: parseFloat(tt.attrs.tickrate) || (hasRate ? rate * sub : 1) };
  }
  /** Biểu thức thời gian TTML: đồng hồ hh:mm:ss(.f), hh:mm:ss:ff(.sub) theo khung hình, bù 12.5s | 100ms | 3m | 2h | 75f | 90000t. */
  function ttTime(str, T) {
    const s = String(str ?? '').trim();
    if (!s) return null;
    let m = /^(\d+(?:\.\d+)?)(ms|h|m|s|f|t)$/.exec(s);
    if (m) {
      const v = Number(m[1]);
      return { h: v * 3600, m: v * 60, s: v, ms: v / 1000, f: v / T.fps, t: v / T.tick }[m[2]];
    }
    m = /^(\d+):(\d{2}):(\d{2})(?:\.(\d+))?$/.exec(s);
    if (m) return clockSec(m[1], m[2], m[3], m[4]);
    m = /^(\d+):(\d{2}):(\d{2}):(\d+)(?:\.(\d+))?$/.exec(s);
    if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + (Number(m[4]) + (m[5] ? Number(`0.${m[5]}`) : 0)) / T.fps;
    m = /^(\d+(?:\.\d+)?)$/.exec(s);
    return m ? Number(m[1]) : null;
  }

  function parseTtml(src) {
    const tt = findNode(parseXml(src), 'tt');
    if (!tt) throw fail('FORMAT', 'không thấy phần tử <tt> của TTML');
    const T = ttmlTimer(tt);
    const items = [];
    const walk = (node, base, limit) => {
      for (const c of kids(node)) {
        const b = ttTime(c.attrs.begin, T), e = ttTime(c.attrs.end, T), d = ttTime(c.attrs.dur, T);
        const start = base + (b == null ? 0 : b);
        const end = e != null ? base + e : d != null ? start + d : limit;
        if (c.name !== 'p') { walk(c, start, end); continue; }   // body, div: begin của cha cộng dồn cho con
        const parts = [];
        let timed = false;
        const rec = (n, t) => {
          for (const ch of n.children) {
            if (typeof ch === 'string') parts.push({ t, s: ch.replace(/\s+/g, ' ') });
            else if (ch.name === 'br') parts.push({ t, s: '\n' });
            else {
              const sb = ttTime(ch.attrs.begin, T);
              if (ch.name === 'span' && sb != null) { timed = true; rec(ch, start + sb); } else rec(ch, t);
            }
          }
        };
        rec(c, start);
        items.push({ start, end, parts, timed, speaker: c.attrs.agent });
      }
    };
    const body = findNode(tt, 'body') || tt;
    walk(body, 0, null);
    return items.map((it, k) => {
      let end = it.end;
      if (end == null) end = k + 1 < items.length ? items[k + 1].start : it.start + 2;   // không end, không dur
      const r = fromParts(it.parts, it.start, end);
      const c = mkCue(it.start, end, r.raw);
      if (it.timed && r.words && r.words.length) c.words = r.words;
      return c;
    });
  }

  // ---------- SBV (YouTube) ----------
  const SBV_TIME = /^\s*(-?\d+):(-?\d+):(-?\d+)[:,.](-?\d+),(-?\d+):(-?\d+):(-?\d+)[:,.](-?\d+)\s*$/;
  function parseSbv(text) {
    const cues = [];
    let cur = null;
    const flush = () => { if (cur) cues.push(mkCue(cur.start, cur.end, cur.lines.join('\n').replace(/\[br\]/gi, '\n'))); cur = null; };
    for (const line of text.split(NL)) {
      const m = SBV_TIME.exec(line);
      if (m) {
        flush();
        cur = { start: clockSec(m[1], m[2], m[3], m[4]), end: clockSec(m[5], m[6], m[7], m[8]), lines: [] };
      } else if (cur) { if (line.trim() === '') flush(); else cur.lines.push(line); }
    }
    flush();
    return cues;
  }

  // ---------- YouTube json3, srv1, srv3 ----------
  /** acAsrConf của YouTube (số nguyên 0–255 hoặc 0–1) → 0–1; không có thì undefined. */
  const asrConf = (v) => (isNum(v) ? Math.max(0, Math.min(1, v > 1 ? v / 255 : v)) : undefined);

  function parseJson3(j) {
    const items = [];
    for (const ev of Array.isArray(j.events) ? j.events : []) {
      if (!ev || !Array.isArray(ev.segs)) continue;   // sự kiện chỉ có wWinId: định nghĩa cửa sổ
      const t0 = (ev.tStartMs || 0) / 1000;
      const end = t0 + (ev.dDurationMs || 0) / 1000;
      const timed = ev.segs.some((s) => s && s.tOffsetMs != null);
      const parts = ev.segs.map((s) => ({ t: t0 + ((s && s.tOffsetMs) || 0) / 1000, s: String((s && s.utf8) ?? ''), p: asrConf(s && s.acAsrConf) }));
      if (!collapse(parts.map((p) => p.s).join(''))) continue;   // chỉ "\n" hoặc khoảng trắng
      const last = items[items.length - 1];
      if (ev.aAppend && last) {   // nối tiếp vào cue trước
        last.parts.push(...parts);
        last.end = Math.max(last.end, end);
        last.timed = last.timed || timed;
      } else items.push({ start: t0, end, parts, timed });
    }
    return items.map((it) => {
      const r = fromParts(it.parts, it.start, it.end);
      const c = mkCue(it.start, it.end, r.raw);
      if (it.timed && r.words && r.words.length) c.words = r.words;
      return c;
    });
  }

  function parseSrv1(src) {
    const tr = findNode(parseXml(src), 'transcript');
    if (!tr) throw fail('FORMAT', 'không thấy <transcript> của srv1');
    const cues = [];
    for (const n of kids(tr)) {
      if (n.name !== 'text') continue;
      const start = parseFloat(n.attrs.start), dur = parseFloat(n.attrs.dur);
      if (!Number.isFinite(start)) continue;
      // chữ srv1 bị thoát HTML hai lần ("don&amp;#39;t"): XML đã giải một lần, giải thêm lần hai
      cues.push(mkCue(start, start + (Number.isFinite(dur) ? dur : 2), decodeEntities(textOf(n))));
    }
    return cues;
  }

  function parseSrv3(src) {
    const root = findNode(parseXml(src), 'timedtext');
    if (!root) throw fail('FORMAT', 'không thấy <timedtext> của srv3');
    const cues = [];
    const walk = (node) => {
      for (const n of kids(node)) {
        if (n.name !== 'p') { walk(n); continue; }
        const t0 = (parseFloat(n.attrs.t) || 0) / 1000, d = (parseFloat(n.attrs.d) || 0) / 1000;
        const parts = [];
        let timed = false;
        for (const ch of n.children) {
          if (typeof ch === 'string') parts.push({ t: t0, s: ch });
          else if (ch.name === 'br') parts.push({ t: t0, s: '\n' });
          else {
            if (ch.attrs.t != null) timed = true;
            parts.push({ t: t0 + (parseFloat(ch.attrs.t) || 0) / 1000, s: textOf(ch), p: asrConf(parseFloat(ch.attrs.ac)) });
          }
        }
        if (!collapse(parts.map((p) => p.s).join(''))) continue;
        const r = fromParts(parts, t0, t0 + d);
        const c = mkCue(t0, t0 + d, r.raw);
        if (timed && r.words && r.words.length) c.words = r.words;
        cues.push(c);
      }
    };
    walk(root);
    return cues;
  }

  // ---------- Whisper (JSON gốc, WhisperX), whisper.cpp ----------
  function whisperParts(words) {
    const parts = [];
    words.forEach((w) => {
      const s = String((w && (w.word ?? w.text)) ?? '').trim();
      if (!s) return;
      const t = isNum(w.start) ? w.start : null, e = isNum(w.end) ? w.end : undefined;
      parts.push({ t, e, s: (parts.length ? ' ' : '') + s, p: isNum(w.probability) ? w.probability : isNum(w.score) ? w.score : undefined });
    });
    return parts;
  }

  function parseWhisper(j) {
    const segs = Array.isArray(j) ? j : Array.isArray(j.segments) ? j.segments : [];
    const cues = [];
    for (const s of segs) {
      if (!s || !isNum(s.start) || !isNum(s.end)) continue;
      const extra = {};
      if (isNum(s.avg_logprob)) extra.p = Math.max(0, Math.min(1, Math.exp(s.avg_logprob)));
      if (isNum(s.no_speech_prob) && s.no_speech_prob > 0.6) extra.noSpeech = r3(s.no_speech_prob);
      let c;
      const parts = Array.isArray(s.words) && s.words.length ? whisperParts(s.words) : [];
      if (parts.length && parts.some((p) => isNum(p.t))) {
        const r = fromParts(parts, s.start, s.end);
        c = mkCue(s.start, s.end, r.raw, extra);
        if (r.words && r.words.length) c.words = r.words;
      } else c = mkCue(s.start, s.end, String(s.text ?? ''), extra);
      cues.push(c);
    }
    return cues;
  }

  const WCPP_TIME = /^(\d+):(\d{2}):(\d{2})[,.](\d{1,3})$/;
  function parseWhisperCpp(j) {
    const cues = [];
    for (const s of Array.isArray(j.transcription) ? j.transcription : []) {
      if (!s) continue;
      const stamp2 = (o, k) => {
        if (o && o.offsets && isNum(o.offsets[k])) return o.offsets[k] / 1000;
        const m = o && o.timestamps && WCPP_TIME.exec(String(o.timestamps[k] || ''));
        return m ? clockSec(m[1], m[2], m[3], m[4]) : null;
      };
      const start = stamp2(s, 'from'), end = stamp2(s, 'to');
      if (start == null || end == null) continue;
      const parts = [];
      for (const tk of Array.isArray(s.tokens) ? s.tokens : []) {
        const txt = String((tk && tk.text) ?? '');
        if (!txt || /^\[_.*\]$/.test(txt.trim())) continue;   // [_BEG_], [_TT_550]
        parts.push({ t: tk.offsets && isNum(tk.offsets.from) ? tk.offsets.from / 1000 : null, e: tk.offsets && isNum(tk.offsets.to) ? tk.offsets.to / 1000 : undefined, s: txt, p: isNum(tk.p) ? tk.p : undefined });
      }
      let c;
      if (parts.length && parts.some((p) => isNum(p.t))) {
        const r = fromParts(parts, start, end);
        c = mkCue(start, end, r.raw);
        if (r.words && r.words.length) c.words = r.words;
      } else c = mkCue(start, end, String(s.text ?? ''));
      cues.push(c);
    }
    return cues;
  }

  // ---------- LRC (và LRC mở rộng) ----------
  function parseLrc(text) {
    let offset = 0;
    const entries = [];
    for (const line of text.split(NL)) {
      const meta = /^\s*\[(ti|ar|al|by|length|offset|re|ve|au|la|id):([^\]]*)\]\s*$/i.exec(line);
      if (meta) { if (meta[1].toLowerCase() === 'offset') offset = (parseFloat(meta[2]) || 0) / 1000; continue; }
      const lead = /^\s*((?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]\s*)+)/.exec(line);
      if (!lead) continue;
      const body = line.slice(lead[0].length);
      const times = [...lead[1].matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)].map((m) => clockSec(0, m[1], m[2], m[3]));
      for (const t of times) entries.push({ t, body });
    }
    entries.sort((a, b) => a.t - b.t);
    // offset dương nghĩa là phụ đề hiện sớm hơn: trừ đi
    entries.forEach((e) => { e.t = Math.max(0, e.t - offset); });
    const cues = [];
    entries.forEach((e, k) => {
      const plain = e.body.replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, '');
      if (!collapse(plain)) return;   // dòng rỗng chỉ kết thúc cue trước
      const next = entries.slice(k + 1).find((x) => x.t > e.t);
      const end = next ? next.t : e.t + Math.max(2, collapse(plain).length / 15);
      const wordTags = [...e.body.matchAll(/<(\d{1,3}):(\d{2})(?:[.:]\d{1,3})?>/g)];
      if (!wordTags.length) { cues.push(mkCue(e.t, end, plain)); return; }
      const parts = [];
      let t = e.t, last = 0, m;
      const re = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;
      while ((m = re.exec(e.body))) {
        if (m.index > last) parts.push({ t, s: e.body.slice(last, m.index) });
        t = Math.max(0, clockSec(0, m[1], m[2], m[3]) - offset);
        last = m.index + m[0].length;
      }
      if (last < e.body.length) parts.push({ t, s: e.body.slice(last) });
      cues.push(cueFromParts(e.t, end, parts));
    });
    return cues;
  }

  // ---------- SAMI (.smi) ----------
  function parseSami(src) {
    const re = /<SYNC\b[^>]*?\bStart\s*=\s*["']?(\d+)["']?[^>]*>/gi;
    const syncs = [];
    let m;
    while ((m = re.exec(src))) syncs.push({ t: Number(m[1]) / 1000, at: m.index, from: re.lastIndex });
    const pRe = /<P\b([^>]*)>([\s\S]*?)(?=<P\b|<\/P>|<SYNC\b|<\/BODY>|$)/gi;
    const rows = [];
    syncs.forEach((s, k) => {
      const chunk = src.slice(s.from, k + 1 < syncs.length ? syncs[k + 1].at : src.length);
      let pm;
      pRe.lastIndex = 0;
      while ((pm = pRe.exec(chunk))) {
        const cls = (/class\s*=\s*["']?([\w-]+)/i.exec(pm[1]) || [])[1] || '';
        rows.push({ k, cls, body: pm[2] });
      }
    });
    const classes = [...new Set(rows.map((r) => r.cls))];
    const want = classes.find((c) => /^en/i.test(c)) ?? classes[0];
    const cues = [];
    const mine = rows.filter((r) => r.cls === want);
    mine.forEach((r) => {
      const body = r.body.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '');
      const txt = decodeEntities(body).replace(/ /g, ' ');
      if (!collapse(txt)) return;   // &nbsp;: xoá phụ đề
      const start = syncs[r.k].t;
      const end = r.k + 1 < syncs.length ? syncs[r.k + 1].t : start + Math.max(2, collapse(txt).length / 15);
      cues.push(mkCue(start, end, txt));
    });
    return cues;
  }

  // ---------- MicroDVD (.sub, theo khung hình) ----------
  const MD_LINE = /^\s*\{\s*(\d+)\s*\}\s*\{\s*(\d*)\s*\}(.*)$/;
  /** fps ghi ở dòng đầu "{1}{1}23.976" (nếu có). */
  function microdvdFps(text) {
    const first = text.split(NL).find((l) => l.trim());
    const m = first && MD_LINE.exec(first);
    if (m && Number(m[1]) <= 1 && /^\s*\d+(?:\.\d+)?\s*$/.test(m[3]) && Number(m[3]) > 0) return Number(m[3]);
    return null;
  }
  function parseMicroDvd(text, fps) {
    const rate = microdvdFps(text) || fps;
    if (!(rate > 0)) throw fail('NEED_FPS', 'MicroDVD tính thời gian theo khung hình: cần số khung hình/giây (vd. 23,976 hoặc 25) để đổi ra giây');
    const rows = [];
    for (const line of text.split(NL)) {
      const m = MD_LINE.exec(line);
      if (!m) continue;
      if (Number(m[1]) <= 1 && /^\s*\d+(?:\.\d+)?\s*$/.test(m[3]) && !rows.length) continue;   // dòng fps
      rows.push({ a: Number(m[1]), b: m[2] === '' ? null : Number(m[2]), body: m[3] });
    }
    return rows.map((r, k) => {
      const endFrame = r.b != null ? r.b : k + 1 < rows.length ? rows[k + 1].a : r.a + rate * 2;
      const body = r.body.replace(/\{[yYcCfFsSP]:[^}]*\}/g, '').replace(/\|/g, '\n');
      return mkCue(r.a / rate, endFrame / rate, body);
    });
  }

  // ---------- Chữ thường không mốc ----------
  function parseText(text) {
    return text.split(NL).map((l) => l.trim()).filter(Boolean).map((l) => mkCue(null, null, l));
  }

  // ---------- Nhận dạng định dạng ----------
  const FORMAT_LABEL = Object.freeze({
    srt: 'SubRip (.srt)', vtt: 'WebVTT (.vtt)', ass: 'ASS/SSA (.ass, .ssa)', ttml: 'TTML/DFXP (.ttml, .dfxp, .xml)', sbv: 'YouTube SBV (.sbv)',
    json3: 'YouTube json3', srv1: 'YouTube srv1 (XML)', srv3: 'YouTube srv3 (XML)', whisper: 'Whisper JSON', whisperx: 'WhisperX JSON',
    whispercpp: 'whisper.cpp JSON', lrc: 'LRC (lời bài hát)', sami: 'SAMI (.smi)', microdvd: 'MicroDVD (.sub)',
    ytpaste: 'Bảng "Show transcript" của YouTube (m:ss + chữ)', text: 'Chữ thường (không có mốc thời gian)',
  });
  const EXT_FORMAT = { srt: 'srt', vtt: 'vtt', ass: 'ass', ssa: 'ass', sbv: 'sbv', ttml: 'ttml', dfxp: 'ttml', lrc: 'lrc', smi: 'sami', sami: 'sami', txt: 'text', sub: 'microdvd' };

  function jsonOf(src) {
    try { return JSON.parse(src); } catch (e) { throw fail('JSON', `JSON hỏng: ${e.message}`); }
  }
  function jsonFormat(j) {
    if (!j || typeof j !== 'object') return null;
    if (Array.isArray(j.events)) return 'json3';
    if (Array.isArray(j.transcription)) return 'whispercpp';
    if (Array.isArray(j.segments)) return j.word_segments ? 'whisperx' : 'whisper';
    if (Array.isArray(j) && j.length && j[0] && typeof j[0] === 'object' && isNum(j[0].start) && 'text' in j[0]) return 'whisper';
    return null;
  }

  /** Định dạng theo chữ ký của nội dung (đã giải mã); null khi không khớp chữ ký nào. */
  function sniff(text) {
    const head = text.slice(0, 30000);
    const lead = head.replace(/^﻿/, '').trimStart();
    if (/^WEBVTT(?:[ \t\r\n]|$)/.test(lead)) return 'vtt';
    if (/^\[Script Info\]/i.test(lead) || /^\[V4\+? Styles\]/i.test(lead) || /^\[Events\]/i.test(lead) || /^Dialogue:\s*\d+\s*,\s*\d+:\d{2}:\d{2}[.:]\d{2}/m.test(head)) return 'ass';
    if (lead[0] === '<') {
      if (/<(?:[\w.-]+:)?tt[\s>]/.test(head)) return 'ttml';
      if (/<transcript[\s>]/i.test(head)) return 'srv1';
      if (/<timedtext[\s>]/i.test(head)) return 'srv3';
      if (/<sami[\s>]/i.test(head)) return 'sami';
    }
    if (lead[0] === '{' || lead[0] === '[') {
      let j = null;
      try { j = JSON.parse(lead); } catch { /* không phải JSON (vd. LRC bắt đầu bằng [00:12.00]) */ }
      const f = jsonFormat(j);
      if (f) return f;
    }
    if (/^\s*\{\s*\d+\s*\}\s*\{\s*\d*\s*\}/.test(lead)) return 'microdvd';
    if (/^[ \t]*-?\d+:-?\d+:-?\d+[:,.]-?\d+,-?\d+:-?\d+:-?\d+[:,.]-?\d+[ \t]*$/m.test(head)) return 'sbv';
    if (/\d+:\d{1,2}:\d{1,2}[,.]\d{1,9}\s*-->\s*\d+:\d{1,2}:\d{1,2}[,.]\d{1,9}/.test(head)) return 'srt';
    if (/(?:^|\n)[ \t]*(?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*(?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3}/.test(head)) return 'vtt';   // VTT dán thiếu dòng WEBVTT
    if (/^[ \t]*\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/m.test(head)) return 'lrc';
    return null;
  }
  const looksBinary = (text) => {
    const s = text.slice(0, 4000);
    return s.length > 0 && (s.match(/[\u0000-\u0008\u000e-\u001f�]/g) || []).length / s.length > 0.02;
  };

  /**
   * Nhận dạng định dạng và bảng mã của tệp phụ đề. bytes: Uint8Array, ArrayBuffer, Buffer, hoặc chuỗi đã giải mã (lời dán).
   * Trả về { format, label, encoding, encodingLabel, bom, text, repaired, fps?, needFps?, reason? }; format null khi không phải chữ
   * (nhị phân) hoặc không khớp chữ ký nào mà tên tệp cũng không gợi ý. fps: MicroDVD (dòng đầu {1}{1}23.976), TTML (ttp:frameRate).
   */
  function detect(bytes, name = '', opts = {}) {
    const d = typeof bytes === 'string' ? { text: bytes.replace(/^﻿/, ''), encoding: 'utf-8', bom: false } : decode(bytes, { encoding: opts.encoding });
    const fix = repairMojibake(d.text);
    d.text = fix.text;
    const out = { format: null, label: '', encoding: d.encoding, encodingLabel: ENCODINGS[d.encoding], bom: d.bom, text: d.text, repaired: fix.repaired };
    if (looksBinary(d.text)) { out.reason = 'tệp nhị phân, không phải phụ đề dạng chữ (VobSub .sub, video hay ảnh?)'; return out; }
    if (!collapse(d.text)) { out.reason = 'tệp trống (không có chữ)'; return out; }
    const ext = (/\.([A-Za-z0-9]+)$/.exec(String(name)) || [])[1];
    let f = sniff(d.text);
    if (!f && pasteTimestamps(d.text)) f = 'ytpaste';   // bảng "Show transcript" của YouTube lưu thành tệp (.txt, lời thoại dán)
    if (!f && ext && EXT_FORMAT[ext.toLowerCase()]) {
      f = 'text';
      out.reason = `tên tệp .${ext.toLowerCase()} nhưng không thấy mốc thời gian: đọc như chữ thường`;
    }
    if (!f) f = 'text';
    out.format = f;
    out.label = FORMAT_LABEL[f];
    if (f === 'microdvd') {
      const fps = microdvdFps(d.text);
      if (fps) out.fps = fps; else out.needFps = true;
    } else if (f === 'ttml') {
      const tt = findNode(parseXml(d.text), 'tt');
      const T = tt ? ttmlTimer(tt) : null;
      if (T && T.hasRate) out.fps = r3(T.fps);
    }
    return out;
  }

  /** Chữ → cue theo định dạng (format null: tự nhận). opts.fps cho MicroDVD. Cue rỗng bị bỏ; n là thứ tự trong tệp. */
  function parse(text, format, opts = {}) {
    const src = String(text ?? '').replace(/^﻿/, '');
    const f = format || sniff(src) || (pasteTimestamps(src) ? 'ytpaste' : 'text');
    let cues;
    switch (f) {
      case 'srt': cues = parseSrt(src); break;
      case 'vtt': cues = parseVtt(src); break;
      case 'ass': case 'ssa': cues = parseAss(src); break;
      case 'ttml': case 'dfxp': cues = parseTtml(src); break;
      case 'sbv': cues = parseSbv(src); break;
      case 'json3': cues = parseJson3(jsonOf(src)); break;
      case 'srv1': cues = parseSrv1(src); break;
      case 'srv3': cues = parseSrv3(src); break;
      case 'whisper': case 'whisperx': cues = parseWhisper(jsonOf(src)); break;
      case 'whispercpp': cues = parseWhisperCpp(jsonOf(src)); break;
      case 'lrc': cues = parseLrc(src); break;
      case 'sami': cues = parseSami(src); break;
      case 'microdvd': cues = parseMicroDvd(src, Number(opts.fps)); break;
      case 'ytpaste': cues = pasteTimestamps(src) || parseText(src); break;
      case 'text': cues = parseText(src); break;
      default: throw fail('FORMAT', `chưa hỗ trợ định dạng "${format}"`);
    }
    cues = cues.filter((c) => c.text);
    cues.forEach((c, i) => { c.n = i; });
    return cues;
  }

  /** Dịch mọi mốc của cue đi `delta` giây (âm: sớm hơn); mốc không xuống dưới 0. Trả về bản sao. */
  function shift(cues, delta) {
    const d = Number(delta) || 0;
    const mv = (t) => (isNum(t) ? r3(Math.max(0, t + d)) : t);
    return cues.map((c) => ({ ...c, start: mv(c.start), end: mv(c.end), ...(c.words ? { words: c.words.map((w) => ({ ...w, t: mv(w.t), e: mv(w.e) })) } : {}) }));
  }

  /** Một bước: nhận dạng + giải mã + phân tích (+ dịch mốc opts.offset giây). Ném lỗi có .code ('FORMAT', 'NEED_FPS', 'JSON'). */
  function load(bytes, name = '', opts = {}) {
    const d = detect(bytes, name, opts);
    const format = opts.format || d.format;
    if (!format) throw fail('FORMAT', d.reason || 'không nhận ra định dạng phụ đề');
    const fps = Number(opts.fps) || d.fps || null;
    if (format === 'microdvd' && !fps) throw fail('NEED_FPS', 'MicroDVD tính thời gian theo khung hình: cần số khung hình/giây (vd. 23,976 hoặc 25)');
    let cues = parse(d.text, format, { fps });
    if (opts.offset) cues = shift(cues, opts.offset);
    return { ...d, format, label: FORMAT_LABEL[format] || d.label, fps, cues };
  }

  // ---------- Dọn cue: cuộn, âm thanh, người nói, chồng lấn ----------
  // Thẻ âm thanh: [music], (laughs), ♪ lời bài hát ♪. Tiền tố an toàn khớp đầu từ; từ dễ nhầm với từ thường chỉ khớp nguyên từ.
  const SOUND_STEMS = new RegExp(`\\b(?:${['music', 'lyric', 'laugh', 'chuckl', 'giggl', 'snicker', 'applau', 'cheer', 'clap', 'sigh', 'cough', 'gasp',
    'scream', 'shriek', 'yell', 'shout', 'grunt', 'groan', 'moan', 'sniff', 'sneez', 'snor', 'breath', 'gulp', 'whisper', 'mumbl', 'murmur',
    'mutter', 'chatter', 'cross-?talk', 'noise', 'beep', 'buzz', 'chime', 'knock', 'slam', 'footstep', 'thunder', 'siren', 'alarm', 'thud',
    'explosion', 'gunshot', 'inaudible', 'unintelligible', 'indistinct', 'echo', 'distort', 'vibrat', 'rustl', 'screech', 'bark', 'meow',
    'click', 'song'].join('|')})`, 'i');
  const SOUND_WORDS = new RegExp(`\\b(?:${['ring', 'rings', 'ringing', 'bell', 'bells', 'door', 'doors', 'phone', 'wind', 'rain', 'horn', 'engine', 'step',
    'steps', 'tv', 'radio', 'sound', 'sounds', 'voice', 'voices', 'speech', 'silence', 'static', 'tone', 'pause', 'foreign', 'speaking', 'speaks',
    'sing', 'sings', 'singing', 'boo', 'boos', 'booing', 'cry', 'cries', 'crying', 'sob', 'sobs', 'sobbing', 'continues', 'resumes', 'fades',
    'plays', 'playing', 'background', 'unclear', 'audience', 'crowd', 'electronic', 'mechanical', 'bang', 'crash'].join('|')})\\b`, 'i');
  const isSoundText = (s) => SOUND_STEMS.test(s) || SOUND_WORDS.test(s);
  const INAUDIBLE = /inaudible|unintelligible|indistinct|unclear|cross-?talk/i;

  /** Bỏ thẻ âm thanh trong một dòng: ♪…♪ (cả lời bài hát), mọi [ngoặc vuông] (như bộ chấm), (ngoặc tròn) khi là tả âm thanh. */
  function stripSound(text) {
    let t = text, changed = false, inaudible = false;
    const hit = (m) => { changed = true; if (INAUDIBLE.test(m)) inaudible = true; return ' '; };
    t = t.replace(/[♪♫♬]+[^♪♫♬]*[♪♫♬]*/g, hit);
    t = t.replace(/\[[^\]\n]{0,60}\]/g, hit);
    t = t.replace(/\(([^)\n]{0,60})\)/g, (m, inner) => (isSoundText(inner) ? hit(m) : m));
    return { text: collapse(t), changed, inaudible };
  }

  // Nhãn người nói ở đầu dòng: JOHN:, [JOHN], W:, M1:, và nhãn Title-case lặp từ 3 lần trở lên ("Mom:"); ">>" và "- " mở lượt mới
  const NOT_SPEAKERS = new Set(['NOTE', 'ANSWER', 'QUESTION', 'TRANSCRIPT', 'SCRIPT', 'PART', 'TIME', 'DATE', 'TIP', 'KEY', 'WARNING', 'CAUTION',
    'NB', 'PS', 'SUBTITLE', 'CAPTION', 'TITLE', 'EXAMPLE', 'RULE', 'REMEMBER', 'IMPORTANT', 'SOURCE', 'EXERCISE', 'CHAPTER', 'STEP']);
  const NAME_RE = /^\p{Lu}[\p{L}\d.'’-]*(?: [\p{Lu}\d][\p{L}\d.'’-]*){0,2}$/u;
  const TURN_RE = /^(?:>>+\s*|[-–—]\s+|[-–—](?=[\p{Lu}"'¿¡(\[‘“]))/u;
  const BRACKET_LABEL = /^\[([^\]\n]{1,24})\]\s*:?\s*/;
  const ALLCAPS_LABEL = /^(\p{Lu}[\p{Lu}\d .'’-]{0,22}[\p{Lu}\d.])\s*:\s+(?=\S)/u;
  const CODE_LABEL = /^(\p{Lu}\d?|\p{Lu}{2})\s*:\s+(?=\S)/u;
  const TITLE_LABEL = /^(\p{Lu}\p{Ll}{1,14}(?: \p{Lu}\p{Ll}{1,14})?)\s*:\s+(?=\S)/u;

  function splitLead(line, repeated) {
    let rest = line.trim(), speaker = '', turn = false, m;
    if ((m = TURN_RE.exec(rest))) { turn = true; rest = rest.slice(m[0].length); }
    if ((m = BRACKET_LABEL.exec(rest)) && !isSoundText(m[1]) && NAME_RE.test(m[1].trim())) { speaker = m[1].trim(); rest = rest.slice(m[0].length); }
    else if ((m = ALLCAPS_LABEL.exec(rest)) && (m[1].match(/\p{L}/gu) || []).length >= 2 && !NOT_SPEAKERS.has(m[1].trim())) { speaker = m[1].trim(); rest = rest.slice(m[0].length); }
    else if ((m = CODE_LABEL.exec(rest))) { speaker = m[1]; rest = rest.slice(m[0].length); }
    else if ((m = TITLE_LABEL.exec(rest)) && repeated.has(m[1])) { speaker = m[1]; rest = rest.slice(m[0].length); }
    return { text: rest, speaker, turn: turn || !!speaker };
  }
  function repeatedLabels(list) {
    const count = new Map();
    for (const c of list) {
      for (const ln of c.raw.split('\n')) {
        const m = TITLE_LABEL.exec(ln.trim().replace(TURN_RE, ''));
        if (m) count.set(m[1], (count.get(m[1]) || 0) + 1);
      }
    }
    return new Set([...count].filter(([, n]) => n >= 3).map(([k]) => k));
  }

  /** Từ của cue sau khi chữ đổi (bỏ thẻ, nhãn): giữ mốc của từ còn lại (so khớp tuần tự); không khớp ≥ 80% thì bỏ mốc từng từ. */
  function syncWords(old, text, start, end) {
    const toks = text ? text.split(' ') : [];
    if (!old || !old.length || !toks.length) return undefined;
    const out = [];
    let j = 0, hit = 0;
    for (const w of toks) {
      let k = j;
      while (k < old.length && old[k].w !== w) k += 1;
      if (k < old.length) { out.push({ ...old[k] }); j = k + 1; hit += 1; } else out.push({ t: null, w, l: 0 });
    }
    if (hit < toks.length * 0.8) return undefined;
    fillTimes(out, start, end);
    out.forEach((w, i) => { w.t = r3(w.t); w.e = r3(i + 1 < out.length ? out[i + 1].t : end); w.eEst = true; });
    return out;
  }

  /**
   * Phụ đề tự động của YouTube (VTT/TTML) "cuộn": dòng 2 của cue trước lặp thành dòng 1 của cue sau, kèm cue "ma" dài vài
   * mili giây (yt-dlp #1734, #3352). Nhận ra khi dòng đầu của cue ≥ 2 dòng trùng dòng cuối cue trước ít nhất 2 lần (và ≥ 8% cue).
   * Khử: cue chỉ lặp dòng cũ thì bỏ; cue có dòng mới thì giữ dòng mới với mốc của cue đó (lúc dòng hiện lần đầu).
   */
  function dropRolling(list, stats) {
    const lines = (c) => c.raw.split('\n').map((l) => l.trim()).filter(Boolean);
    let hits = 0;
    for (let i = 1; i < list.length; i++) {
      const a = lines(list[i - 1]), b = lines(list[i]);
      if (b.length >= 2 && a.length && b[0] === a[a.length - 1]) hits += 1;
    }
    if (hits < 2 || hits < list.length * 0.08) return list;
    stats.rolling = true;
    const out = [];
    let prev = [];
    for (const c of list) {
      const ls = lines(c);
      const keep = [];
      ls.forEach((l, k) => { if (!prev.includes(l)) keep.push(k); });
      prev = ls;
      if (!keep.length) { stats.rollingDropped += 1; continue; }
      if (keep.length === ls.length) { out.push(c); continue; }
      const raw = keep.map((k) => ls[k]).join('\n');
      const nc = { ...c, raw, text: raw.replace(/\n/g, ' ') };
      const words = c.words ? c.words.filter((w) => keep.includes(w.l)).map((w) => ({ ...w, l: keep.indexOf(w.l) })) : [];
      if (words.length) nc.words = words; else delete nc.words;
      out.push(nc);
    }
    return out;
  }

  const TYPESET_STYLE = /\b(?:signs?|songs?|op|ed|opening|ending|credits?|titles?|karaoke|lyrics?|staff|logo|eyecatch)\b/i;
  /** Dòng dàn chữ của ASS (bảng hiệu, bài hát, tên nhóm dịch) không phải lời thoại: theo Style, Effect. */
  const isTypeset = (c) => !!((c.style && TYPESET_STYLE.test(c.style)) || (c.effect && /^(?:banner|scroll)/i.test(c.effect)));

  const sameWho = (a, b) => (a.speaker || '') === (b.speaker || '');
  function mergeCues(a, b) {
    const m = { ...a, start: Math.min(a.start, b.start), end: Math.max(a.end, b.end), text: `${a.text} ${b.text}`, n: Math.min(a.n, b.n), nTo: Math.max(a.nTo ?? a.n, b.nTo ?? b.n) };
    m.raw = m.text;
    const f = [...new Set([...(a.flags || []), ...(b.flags || [])])];
    if (f.length) m.flags = f; else delete m.flags;
    if (a.words && b.words) m.words = a.start <= b.start ? [...a.words, ...b.words] : [...b.words, ...a.words]; else delete m.words;
    return m;
  }

  /** Tách thẻ âm thanh, nhãn người nói và lượt (">>", "- ") khỏi từng cue; cue nhiều lượt thành nhiều cue chia thời gian theo số chữ. */
  function convertText(list, o, stats) {
    const repeated = o.speakers ? repeatedLabels(list) : new Set();
    const out = [];
    const who = new Set();
    let lastSpeaker = '';
    for (const c of list) {
      const flags = Array.isArray(c.flags) ? c.flags.slice() : [];
      const pieces = [];
      let curSp = c.speaker || '', pendingTurn = false;
      for (const ln of c.raw.replace(//g, '\n').split('\n').map((l) => l.trim()).filter(Boolean)) {
        let rest = ln, turn = false;
        const vv = /^([^]*)\s*/.exec(rest);
        if (vv) { curSp = vv[1].trim(); turn = true; rest = rest.slice(vv[0].length); }
        else if (o.speakers) {
          const r = splitLead(rest, repeated);
          rest = r.text;
          turn = r.turn;
          if (r.speaker) curSp = r.speaker; else if (r.turn) curSp = '';   // "- " không tên: người nói khác, chưa biết là ai
        }
        if (o.dropSound) {
          const s = stripSound(rest);
          if (s.changed) { stats.sound += 1; flags.push(s.inaudible ? 'inaudible' : 'sound'); }
          rest = s.text;
        }
        rest = collapse(rest);
        if (!rest) { pendingTurn = pendingTurn || turn; continue; }   // dòng chỉ có nhãn hay thẻ âm thanh: lượt, người nói áp cho dòng sau
        const last = pieces[pieces.length - 1];
        if (last && !turn && !pendingTurn && last.speaker === curSp) last.text += ` ${rest}`;
        else pieces.push({ text: rest, speaker: curSp, turn: turn || pendingTurn });
        pendingTurn = false;
      }
      if (!pieces.length) { stats.emptied += 1; continue; }
      // nhãn chỉ ghi ở đầu mỗi lượt: cue không nhãn, không mở lượt mới thì cùng người nói với cue trước
      if (o.speakers && !pieces[0].speaker && !pieces[0].turn && lastSpeaker) pieces[0].speaker = lastSpeaker;
      lastSpeaker = pieces[pieces.length - 1].speaker || '';
      const dur = c.end - c.start;
      const total = pieces.reduce((a, p) => a + p.text.length + 1, 0);
      let acc = 0;
      pieces.forEach((p, k) => {
        const nc = { ...c, text: p.text, raw: p.text };
        if (flags.length) nc.flags = [...new Set(flags)]; else delete nc.flags;
        if (p.speaker) { nc.speaker = p.speaker.slice(0, 40); who.add(nc.speaker); } else delete nc.speaker;
        if (p.turn) nc.turn = true; else delete nc.turn;
        if (pieces.length > 1 && isNum(c.start) && isNum(c.end)) {
          nc.start = r3(c.start + (dur * acc) / total);
          acc += p.text.length + 1;
          nc.end = k === pieces.length - 1 ? c.end : r3(c.start + (dur * acc) / total);
        }
        const words = pieces.length === 1 ? (p.text === c.text ? c.words : syncWords(c.words, p.text, c.start, c.end)) : undefined;
        if (words && words.length) nc.words = words; else delete nc.words;
        out.push(nc);
      });
    }
    stats.speakers = [...who];
    return out;
  }

  /**
   * Dọn cue (bản sao, không sửa đầu vào). opts: { rolling, dropSigns, dropSound, speakers, dedupe, fixOverlap, minCue (0,3 s), gapBreak }.
   *  1. xếp theo mốc bắt đầu (WebVTT cho phép cue lộn xộn)   2. khử cue "cuộn" của YouTube   3. bỏ dòng dàn chữ ASS
   *  4. tách thẻ âm thanh ([music], (laughs), ♪…♪; giữ cờ 'sound', 'inaudible'), nhãn người nói, lượt   5. sửa cue có end ≤ start
   *  6. gộp cue trùng chữ   7. cắt end của cue trước khi chồng lấn (cờ 'overlap' khi quá 0,1 s; cùng lúc bắt đầu thì gộp lời)
   *  8. cue ngắn hơn minCue gộp vào cue kề cùng người nói.
   * Kết quả có .stats { input, output, rolling, rollingDropped, duplicates, sound, emptied, signs, overlaps, fixedEnd, merged,
   * speakers, unsorted, flags: [{ type, n, … }] } để báo cáo.
   */
  function clean(cues, opts = {}) {
    const o = { rolling: true, dropSigns: true, dropSound: true, speakers: true, dedupe: true, fixOverlap: true, minCue: 0.3, gapBreak: P.GAP_BREAK, ...opts };
    const stats = { input: cues.length, output: 0, rolling: false, rollingDropped: 0, duplicates: 0, sound: 0, emptied: 0, signs: 0, overlaps: 0, fixedEnd: 0, merged: 0, speakers: [], unsorted: false, flags: [] };
    let list = cues.map((c, i) => ({ ...c, n: c.n != null ? c.n : i }));
    const timed = list.length > 0 && list.every((c) => isNum(c.start) && isNum(c.end));
    if (timed) {
      for (let i = 1; i < list.length; i++) if (list[i].start < list[i - 1].start) { stats.unsorted = true; break; }
      if (stats.unsorted) list.sort((a, b) => a.start - b.start || a.n - b.n);
    }
    if (o.rolling && timed) list = dropRolling(list, stats);
    if (o.dropSigns) list = list.filter((c) => { if (isTypeset(c)) { stats.signs += 1; return false; } return true; });
    list = convertText(list, o, stats);
    if (timed) {
      list.forEach((c, i) => {   // end ≤ start: ước theo độ dài chữ, không quá mốc bắt đầu của cue kế
        if (c.end > c.start) return;
        const want = Math.max(1, c.text.length / 15);
        const next = list[i + 1];
        c.end = r3(next && next.start > c.start ? Math.min(c.start + want, next.start) : c.start + want);
        c.flags = [...new Set([...(c.flags || []), 'badtime'])];
        stats.fixedEnd += 1;
        stats.flags.push({ type: 'badtime', n: c.n, at: c.start });
      });
      if (o.dedupe) {
        const kept = [];
        for (const c of list) {
          const p = kept[kept.length - 1];
          if (p && p.text === c.text && sameWho(p, c) && c.start <= p.end + 0.05) { p.end = Math.max(p.end, c.end); stats.duplicates += 1; continue; }
          kept.push(c);
        }
        list = kept;
      }
      if (o.fixOverlap) {
        const kept = [];
        for (const c of list) {
          const p = kept[kept.length - 1];
          if (p && c.start < p.end - 1e-6) {
            const ov = p.end - c.start;
            if (ov > 0.1) { stats.overlaps += 1; stats.flags.push({ type: 'overlap', n: c.n, with: p.n, seconds: r3(ov), at: c.start }); }
            if (c.start - p.start < 0.05) {   // bắt đầu cùng lúc: hai cue đồng thời, gộp lời thành một
              const m = mergeCues(p, c);
              if (ov > 0.1) m.flags = [...new Set([...(m.flags || []), 'overlap'])];
              kept[kept.length - 1] = m;
              continue;
            }
            p.end = r3(c.start);
            if (ov > 0.1) { c.flags = [...new Set([...(c.flags || []), 'overlap'])]; c.overlap = r3(ov); }
          }
          kept.push(c);
        }
        list = kept;
      }
      if (o.minCue > 0) {
        let k = 0;
        while (k < list.length && list.length > 1) {
          const c = list[k];
          if (c.end - c.start >= o.minCue) { k += 1; continue; }
          const prev = list[k - 1], next = list[k + 1];
          const okPrev = prev && !c.turn && sameWho(prev, c) && c.start - prev.end <= o.gapBreak;
          const okNext = next && !next.turn && sameWho(next, c) && next.start - c.end <= o.gapBreak;
          const pick = okPrev && okNext ? (c.start - prev.end <= next.start - c.end ? 'prev' : 'next') : okPrev ? 'prev' : okNext ? 'next' : null;
          if (!pick) { k += 1; continue; }
          stats.merged += 1;
          if (pick === 'prev') { list[k - 1] = mergeCues(prev, c); list.splice(k, 1); k -= 1; } else { list[k + 1] = mergeCues(c, next); list.splice(k, 1); }
        }
      }
    }
    stats.output = list.length;
    return Object.assign(list, { stats });
  }

  // ---------- Tách câu từ cue ----------
  const GAP_FLAG = 0.3;      // giây: khoảng trống giữa hai cue trong cùng một câu lớn hơn mức này thì câu có cờ 'gap' (độ tin cậy 0,4)
  const LONG_SECONDS = 20;   // giây: cờ 'long' (validator cũng nhắc ở mức này)
  const SLOW_CPS = 8;        // ký tự/giây: dưới mức này (câu từ 3 giây) phụ đề có vẻ đã rút gọn
  const MAX_CHARS = 380;     // schema: text ≤ 400 ký tự
  const MAX_WORDS_HARD = 40; // validator nhắc ▲ khi câu hơn 40 từ: không để câu dài hơn mức này, kể cả khi phải cắt giữa cụm
  const LETTER_RE = /[\p{L}\p{N}]/u;
  const wordCount = (text) => text.split(' ').filter((w) => LETTER_RE.test(w)).length;
  /** Bộ khung: chỉ chữ và số, chữ thường (NFC): so câu của bộ tách câu với từ gốc, bất chấp dấu câu, nháy cong. */
  const sk = (s) => (String(s).normalize('NFC').match(/[\p{L}\p{N}]+/gu) || []).join('').toLowerCase();
  /**
   * Chữ đưa cho bộ tách câu của TA.dictation. Giữ nguyên, trừ: [ ] và ♪ thành ký tự khác (bộ tách câu coi chúng là thẻ âm thanh và
   * xoá; khi người học không bỏ thẻ thì phải giữ trong câu); thêm ký tự độ rộng 0 ở đầu để nhãn ("WARNING:") hay gạch đầu dòng ở đầu
   * đoạn không bị hiểu là người nói, lượt mới (mọi lượt nói đã được clean tách riêng).
   */
  const shield = (s) => `​${s.replace(/\[/g, '⟦').replace(/\]/g, '⟧').replace(/[♪♫♬]/g, '♩')}`;

  const EN_STOP = new Set(['the', 'a', 'an', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'at', 'for', 'with', 'is', 'are', 'was', 'were', 'be', 'been', 'i',
    'you', 'he', 'she', 'it', 'we', 'they', 'this', 'that', 'these', 'those', 'my', 'your', 'his', 'her', 'our', 'their', 'not', 'no', 'do', 'does',
    'did', 'have', 'has', 'had', 'will', 'would', 'can', 'could', 'should', 'what', 'which', 'who', 'how', 'when', 'where', 'why', 'if', 'so', 'as',
    'by', 'from', 'about', 'there', 'here', 'just', 'very', 'all', 'one', 'me', 'him', 'us', 'them', 'yes', 'okay', 'oh', 'well', 'like', 'know',
    'going', 'get', 'got', 'want', 'think', 'it\'s', 'i\'m', 'don\'t', 'that\'s']);
  const FOREIGN_STOP = new Set(['el', 'la', 'los', 'las', 'de', 'que', 'y', 'en', 'un', 'una', 'por', 'con', 'para', 'es', 'se', 'lo', 'como', 'más', 'pero',
    'su', 'al', 'del', 'muy', 'está', 'le', 'les', 'des', 'du', 'est', 'pas', 'une', 'dans', 'qui', 'sur', 'je', 'tu', 'il', 'nous', 'vous', 'ils',
    'der', 'die', 'das', 'und', 'ist', 'nicht', 'ein', 'eine', 'mit', 'zu', 'den', 'von', 'ich', 'sie', 'wir', 'não', 'uma', 'os', 'em', 'com', 'é',
    'per', 'di', 'che', 'è', 'sono', 'tôi', 'không', 'của', 'và', 'là', 'có', 'một', 'những', 'được', 'trong', 'cho']);
  /** Chữ có vẻ không phải tiếng Anh (chữ Hán, Cyrillic…; hoặc từ chức năng Tây Ban Nha, Pháp, Đức, Việt… áp đảo). Chỉ để báo cờ. */
  function foreign(text) {
    const letters = text.match(/\p{L}/gu) || [];
    if (letters.length < 6) return false;
    if (letters.filter((ch) => !/\p{Script=Latin}/u.test(ch)).length / letters.length > 0.3) return true;
    const ws = text.toLowerCase().match(/[\p{L}']+/gu) || [];
    if (ws.length < 4) return false;
    const en = ws.filter((w) => EN_STOP.has(w)).length / ws.length;
    const fo = ws.filter((w) => FOREIGN_STOP.has(w)).length / ws.length;
    const diac = letters.filter((ch) => /[À-ɏḀ-ỿ]/.test(ch)).length / letters.length;
    return (fo >= 0.2 && fo >= 2 * en) || (diac >= 0.06 && en < 0.1 && fo >= 0.1);
  }

  /** Mỗi từ của cue một mục { w, s, e, exact, p, ci, cue }; s, e là giây (từ mốc từng từ, hoặc nội suy theo ký tự trong cue; null khi không có mốc). */
  function tokenize(cues, timed) {
    const toks = [];
    cues.forEach((c, ci) => {
      const ws = c.text.split(' ').filter(Boolean);
      if (!ws.length) return;
      const exact = timed && !!c.words && c.words.length === ws.length && c.words.every((w, k) => w.w === ws[k]);
      const dur = timed ? c.end - c.start : 0;
      const total = Math.max(1, ws.join(' ').length);
      let acc = 0;   // vị trí ký tự của từ trong chữ của cue: mốc nội suy theo tỉ lệ ký tự, từ đầu bắt đầu ở start, từ cuối kết thúc ở end
      ws.forEach((w, k) => {
        let s = null, e = null, p, hasEnd = false;
        if (exact) {
          const x = c.words[k];
          s = x.t;
          hasEnd = isNum(x.e) && !x.eEst;
          e = isNum(x.e) ? x.e : k + 1 < ws.length ? c.words[k + 1].t : c.end;
          if (e < s) e = s;
          p = x.p;
        } else if (timed) {
          s = c.start + (dur * acc) / total;
          e = c.start + (dur * (acc + w.length)) / total;
        }
        acc += w.length + 1;
        toks.push({ w, s, e, exact, hasEnd, p, ci, cue: c });
      });
    });
    return toks;
  }

  /** Đoạn liền mạch: ngắt khi đổi người nói, mở lượt mới, hai cue cách nhau hơn gapBreak, hoặc khoảng nghỉ giữa 2 từ có mốc chính xác trong cùng cue. */
  function splitRuns(toks, timed, o) {
    const runs = [];
    let run = null;
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i], prev = toks[i - 1];
      if (!prev || prev.ci !== t.ci) {
        const c = t.cue;
        const brk = o.byCue || !run || c.turn || (c.speaker || '') !== (prev.cue.speaker || '') || (timed && c.start - prev.cue.end > o.gapBreak);
        if (brk) { run = []; runs.push(run); }
      } else if (!o.byCue && timed && prev.exact && t.exact) {
        const prevEnd = prev.hasEnd ? prev.e : prev.s + Math.min(0.65, Math.max(0.2, prev.w.length * 0.065));
        if ((t.s - prevEnd) > o.gapBreak) {
          run = [];
          runs.push(run);
        }
      }
      run.push(t);
    }
    return runs;
  }

  /**
   * Câu của bộ tách câu (TA.dictation) → đoạn [a, b) của các từ gốc, so theo bộ khung chữ và số. Dấu câu đứng riêng đi theo câu trước.
   * Lệch ở bất kỳ chỗ nào (bộ tách câu bỏ chữ) thì trả về null: nơi gọi giữ cả đoạn là một câu, nguyên văn vẫn đúng.
   */
  function align(toks, sentences) {
    const tk = toks.map((t) => sk(t.w));
    const out = [];
    let p = 0;
    for (const s of sentences) {
      const want = sk(s.text);
      if (!want) continue;
      let q = p, acc = '';
      while (q < toks.length && acc.length < want.length) { acc += tk[q]; q += 1; }
      if (acc !== want) return null;
      while (q < toks.length && tk[q] === '') q += 1;
      out.push([p, q]);
      p = q;
    }
    if (!out.length) return null;
    for (let q = p; q < toks.length; q++) if (tk[q] !== '') return null;
    out[out.length - 1][1] = toks.length;
    return out;
  }

  const wcOf = (tt) => wordCount(tt.map((t) => t.w).join(' '));
  /** Vị trí ranh giới cue gần giữa nhất (mỗi bên ≥ MIN_WORDS từ); 0 khi không có. */
  function cueCut(tt) {
    const total = wcOf(tt);
    let best = 0, bestDiff = Infinity;
    for (let k = 1; k < tt.length; k++) {
      if (tt[k].ci === tt[k - 1].ci) continue;
      const left = wcOf(tt.slice(0, k));
      if (left < P.MIN_WORDS || total - left < P.MIN_WORDS) continue;
      const diff = Math.abs(total - 2 * left);
      if (diff < bestDiff) { best = k; bestDiff = diff; }
    }
    return best;
  }
  /** Từ gần giữa nhất theo số ký tự (mỗi bên ≥ MIN_WORDS từ); 0 khi không có. */
  function midCut(tt) {
    const total = tt.reduce((a, t) => a + t.w.length + 1, 0);
    let acc = 0, best = 0, bestDiff = Infinity;
    for (let k = 1; k < tt.length; k++) {
      acc += tt[k - 1].w.length + 1;
      if (wcOf(tt.slice(0, k)) < P.MIN_WORDS || wcOf(tt.slice(k)) < P.MIN_WORDS) continue;
      const diff = Math.abs(total - 2 * acc);
      if (diff < bestDiff) { best = k; bestDiff = diff; }
    }
    return best;
  }

  /**
   * Câu quá dài (hơn maxDur giây, maxWords từ hoặc 380 ký tự) tách ở dấu phẩy, liên từ gần giữa (bộ tách câu của TA.dictation với
   * maxWords nhỏ hơn số từ một đơn vị); phụ đề tự động không dấu câu mà bộ tách câu không tách được thì tách ở ranh giới cue gần
   * giữa nhất, cuối cùng ở từ gần giữa nhất khi vượt 380 ký tự (giới hạn 400 của schema).
   */
  function refine(run, a, b, o, depth) {
    const tt = run.slice(a, b);
    const text = tt.map((t) => t.w).join(' ');
    const wc = wordCount(text);
    const timed = isNum(tt[0].s) && isNum(tt[tt.length - 1].e);
    const dur = timed ? tt[tt.length - 1].e - tt[0].s : 0;
    if (!o.split || depth >= 8 || wc < 2 * P.MIN_WORDS || !(wc > o.maxWords || dur > o.maxDur || text.length > MAX_CHARS)) return [[a, b]];
    // vượt thời lượng (ít từ nhưng nói chậm) mà mỗi vế ngắn hơn minClauseChars thì thử lại với nửa mức đó trước khi bỏ cuộc
    for (const minChars of dur > o.maxDur ? [o.minClauseChars, Math.floor(o.minClauseChars / 2)] : [o.minClauseChars]) {
      const sents = E.segmentsFromTranscript(shield(text), { merge: false, split: true, maxWords: Math.max(P.MIN_WORDS + 1, wc - 1), minWords: P.MIN_WORDS, minClauseChars: minChars });
      const rs = align(tt, sents);
      if (rs && rs.length > 1) return rs.flatMap(([x, y]) => refine(run, a + x, a + y, o, depth + 1));
    }
    let cut = cueCut(tt);
    if (!cut && (text.length > MAX_CHARS || wc > MAX_WORDS_HARD)) cut = midCut(tt);
    if (!cut) return [[a, b]];
    return [...refine(run, a, a + cut, o, depth + 1), ...refine(run, a + cut, b, o, depth + 1)];
  }

  const CHUNK = 120;   // từ: đoạn liền mạch dài hơn 1,5 lần mức này bị cắt
  const endsSentence = (w) => /[.?!…]["')\]”’]*$/.test(w);
  /**
   * Đoạn liền mạch rất dài (phụ đề tự động không dấu câu của cả video: hàng nghìn từ không có khoảng lặng nào ≥ 1 s) được cắt
   * ở ranh giới cue, ưu tiên chỗ cue trước kết thúc bằng dấu câu, trước khi đưa cho bộ tách câu: bộ tách câu tách câu dài
   * theo O(n²) nên một câu hàng nghìn từ làm chậm hàng chục giây. Không cắt giữa cue, trừ cue dài hơn cả khung cắt (lời thoại
   * dán thành một đoạn không xuống dòng: 4.000 từ mất 8 giây): cắt ở cuối câu gần nhất, không có thì ở từ thứ CHUNK.
   */
  function chunkRun(run) {
    if (run.length <= CHUNK * 1.5) return [run];
    const out = [];
    let from = 0;
    while (run.length - from > CHUNK * 1.5) {
      let cut = -1, first = -1;
      for (let k = from + CHUNK; k < Math.min(run.length, from + CHUNK * 1.5); k++) {
        if (run[k].ci === run[k - 1].ci) continue;
        if (first < 0) first = k;
        if (endsSentence(run[k - 1].w)) { cut = k; break; }
      }
      if (cut < 0) cut = first;
      if (cut < 0) {   // một cue khổng lồ
        for (let k = from + CHUNK; k < Math.min(run.length, from + CHUNK * 1.5); k++) if (endsSentence(run[k - 1].w)) { cut = k; break; }
        if (cut < 0) cut = from + CHUNK;
      }
      out.push(run.slice(from, cut));
      from = cut;
    }
    out.push(run.slice(from));
    return out;
  }

  /** Các đoạn [a, b) của một run: bộ tách câu (viết tắt "Mr. Smith", gộp câu dưới 3 từ cùng lượt, tách câu dài) rồi refine. */
  function rangesOf(run, o) {
    const text = run.map((t) => t.w).join(' ');
    let ranges = null;
    if (LETTER_RE.test(text)) {
      const sents = E.segmentsFromTranscript(shield(text), { merge: o.merge, split: o.split, maxWords: o.maxWords, minWords: P.MIN_WORDS, minClauseChars: o.minClauseChars });
      ranges = align(run, sents);
    }
    if (!ranges) ranges = [[0, run.length]];
    return ranges.flatMap(([a, b]) => refine(run, a, b, o, 0));
  }

  const FLAG_KEEP = new Set(['overlap', 'inaudible', 'badtime']);
  function makeSegment(tt, timed) {
    const text = tt.map((t) => t.w).join(' ');
    const first = tt[0], last = tt[tt.length - 1];
    const seg = {};
    if (timed) { seg.start = r3(first.s); seg.end = r3(last.e); }
    seg.text = text;
    if (first.cue.speaker) seg.speaker = first.cue.speaker.slice(0, 20);
    let cueFrom = Infinity, cueTo = -Infinity, exact = true, gap = false, asr = 0, asrN = 0;
    const flags = new Set();
    tt.forEach((t, k) => {
      cueFrom = Math.min(cueFrom, t.cue.n);
      cueTo = Math.max(cueTo, t.cue.nTo != null ? t.cue.nTo : t.cue.n);
      for (const f of t.cue.flags || []) if (FLAG_KEEP.has(f)) flags.add(f);
      if (!t.exact) exact = false;
      if (isNum(t.p)) { asr += t.p; asrN += 1; }
      if (timed && k && t.ci !== tt[k - 1].ci && t.cue.start - tt[k - 1].cue.end > GAP_FLAG) gap = true;
    });
    if (Number.isFinite(cueFrom)) { seg.cueFrom = cueFrom; seg.cueTo = cueTo; }
    // Độ tin cậy của mốc: 1 khi mọi từ có mốc riêng; 0,7 khi theo cue (nội suy trong cue); 0,4 khi câu vắt qua cue có khoảng trống.
    // Có độ tin cậy nhận dạng (acAsrConf, probability, avg_logprob) thì lấy giá trị thấp hơn: confidence là của mốc và chữ.
    const timing = !timed ? 0.3 : exact ? 1 : gap ? 0.4 : 0.7;
    const recog = asrN ? asr / asrN : null;
    seg.confidence = Math.round(Math.min(timing, recog == null ? 1 : recog) * 100) / 100;
    const wc = wordCount(text);
    const dur = timed ? seg.end - seg.start : 0;
    if (timed && dur > LONG_SECONDS) flags.add('long');
    if (timed && dur >= 3 && wc >= 3 && text.length / dur < SLOW_CPS) flags.add('slow');
    if (gap) flags.add('gap');
    if (recog != null && recog < 0.5) flags.add('lowconf');
    if (foreign(text)) flags.add('nonenglish');
    if (flags.size) seg.flags = [...flags].sort();
    return seg;
  }

  /** Chữ không mốc: chia khoảng [from, to] theo số chữ cái (cùng công thức với TA.dictation.segmentsFromTranscript: số chữ + 6). */
  function distribute(segs, from, to) {
    const w = segs.map((s) => (s.text.match(/[\p{L}\p{N}]/gu) || []).length + 6);
    const total = w.reduce((a, b) => a + b, 0) || 1;
    let acc = 0;
    const out = [];
    segs.forEach((s, k) => {
      const a = from + ((to - from) * acc) / total;
      acc += w[k];
      const b = from + ((to - from) * acc) / total;
      out.push({ start: r3(a), end: Math.max(r3(b), r3(a + 0.001)), ...s });
    });
    return out;
  }

  /**
   * Cue (đã clean) → câu chép. Bộ tách câu, ghép câu dưới 3 từ cùng lượt, tách câu dài là của TA.dictation (dictation-engine.js);
   * ở đây chỉ gắn mốc: mốc câu lấy từ mốc từng từ khi có, không thì nội suy theo tỉ lệ ký tự trong cue.
   * opts: { merge (ghép câu ngắn), split (tách câu dài), gapBreak (1,0 s), maxDur (12 s), maxWords (25), minWords (bỏ câu dưới ngần này từ,
   * mặc định 3; 0 giữ hết), minClauseChars (50), byCue (mỗi cue một câu: không ghép cue, không tách câu), duration | start, end (chữ không mốc: chia theo ký tự trên đoạn này) }.
   * Mỗi câu: { i, start, end, text (nguyên văn phụ đề sau khi bỏ thẻ), speaker?, cueFrom, cueTo (n của cue), confidence, flags? }.
   * flags: overlap, inaudible, badtime (từ cue), long (> 20 s), slow (< 8 ký tự/giây), gap, lowconf, nonenglish.
   * Kết quả có .dropped: [{ text, start, end, reason }] (câu bị bỏ vì dưới minWords hoặc không có chữ).
   */
  function toSentences(cues, opts = {}) {
    const o = { merge: true, split: true, gapBreak: P.GAP_BREAK, maxDur: P.MAX_DUR, maxWords: P.MAX_WORDS, minWords: P.MIN_WORDS, minClauseChars: P.MIN_CLAUSE_CHARS, ...opts };
    let list = (Array.isArray(cues) ? cues : []).filter((c) => c && c.text).map((c, i) => (c.n != null ? c : { ...c, n: i }));
    const timed = list.length > 0 && list.every((c) => isNum(c.start) && isNum(c.end));
    if (timed && list.some((c, i) => i && c.start < list[i - 1].start)) list = list.slice().sort((a, b) => a.start - b.start || a.n - b.n);
    const toks = tokenize(list, timed);
    const segs = [];
    const dropped = [];
    for (const whole of splitRuns(toks, timed, o)) {
      for (const run of chunkRun(whole)) {
        for (const [a, b] of o.byCue ? [[0, run.length]] : rangesOf(run, o)) {
          const seg = makeSegment(run.slice(a, b), timed);
          if (wordCount(seg.text) < Math.max(1, o.minWords)) { dropped.push({ text: seg.text, start: seg.start, end: seg.end, reason: wordCount(seg.text) ? 'short' : 'empty' }); continue; }
          segs.push(seg);
        }
      }
    }
    let out = segs;
    if (timed) {
      // mốc không giảm, không chồng lấn câu kế, đủ dài
      out.forEach((s, k) => {
        if (k && s.start < out[k - 1].start) s.start = out[k - 1].start;
        if (s.end <= s.start) s.end = r3(s.start + 0.3);
      });
      out.forEach((s, k) => {
        const next = out[k + 1];
        if (next && next.start > s.start + 0.1 && s.end > next.start) s.end = r3(next.start);
      });
    } else {
      const from = isNum(o.start) ? o.start : 0;
      const to = isNum(o.end) ? o.end : isNum(o.duration) ? o.duration : null;
      if (to != null && to > from && out.length) out = distribute(out, from, to);
    }
    out = out.map((s, i) => ({ i, ...s }));
    return Object.assign(out, { dropped });
  }

  // ---------- Nhóm bài ----------
  /**
   * Chia câu thành các nhóm cỡ gần bằng nhau (opts.size, 5–20, mặc định 10 câu; mỗi nhóm không quá opts.maxSeconds, mặc định 180 s):
   * số nhóm = làm tròn(số câu / size); mỗi chỗ cắt chọn khoảng lặng ≥ 2 giây lớn nhất trong ±30% size quanh vị trí chia đều
   * (đổi cảnh), không có thì cắt đúng vị trí chia đều. Trả về [{ k, title: "Phần k · m:ss–m:ss", from, to, start, end, count, seconds, segments }]
   * (to không gồm; segments là bản sao đánh số lại i từ 0).
   */
  function group(segments, opts = {}) {
    const segs = Array.isArray(segments) ? segments : [];
    const n = segs.length;
    if (!n) return [];
    const size = Math.max(5, Math.min(20, Math.round(Number(opts.size ?? opts.group) || 10)));
    const maxSeconds = isNum(opts.maxSeconds) && opts.maxSeconds > 0 ? opts.maxSeconds : 180;
    const timed = segs.every((s) => isNum(s.start) && isNum(s.end));
    const gapAt = (k) => (timed ? segs[k].start - segs[k - 1].end : 0);
    const g = Math.max(1, Math.round(n / size));
    const w = Math.max(1, Math.floor(size * 0.3));
    let cuts = [0];
    for (let j = 1; j < g; j++) {
      const ideal = Math.round((j * n) / g);
      let best = ideal, bestGap = 1.999999;
      for (let k = Math.max(cuts[cuts.length - 1] + 1, ideal - w); k <= Math.min(n - 1, ideal + w); k++) {
        const gp = gapAt(k);
        if (gp > bestGap || (gp === bestGap && Math.abs(k - ideal) < Math.abs(best - ideal))) { best = k; bestGap = gp; }
      }
      if (best > cuts[cuts.length - 1]) cuts.push(best);
    }
    cuts.push(n);
    // nhóm dài quá maxSeconds: chia đôi ở giữa theo số câu
    for (let k = 0; timed && k + 1 < cuts.length;) {
      const a = cuts[k], b = cuts[k + 1];
      if (b - a >= 2 && segs[b - 1].end - segs[a].start > maxSeconds) cuts.splice(k + 1, 0, a + Math.floor((b - a) / 2));
      else k += 1;
    }
    const sets = [];
    for (let k = 0; k + 1 < cuts.length; k++) {
      const a = cuts[k], b = cuts[k + 1];
      const list = segs.slice(a, b).map((s, i) => ({ ...s, i }));
      const set = { k: k + 1, from: a, to: b, count: b - a };
      if (timed) {
        set.start = list[0].start;
        set.end = list[list.length - 1].end;
        set.seconds = r3(set.end - set.start);
      }
      set.title = timed ? `Phần ${k + 1} · ${mmss(set.start)}–${mmss(set.end)}` : `Phần ${k + 1}`;
      set.segments = list;
      sets.push(set);
    }
    return sets;
  }

  // ---------- Độ khó ----------
  /** Số âm tiết ước theo quy tắc nguyên âm (tiếng Anh); từ số: ước 2 âm tiết cho mỗi 2 chữ số. */
  function syllables(word) {
    const w = String(word).toLowerCase().replace(/[^a-z]/g, '');
    if (!w) return /\d/.test(word) ? Math.max(1, Math.ceil((String(word).match(/\d/g) || []).length / 2) + 1) : 1;
    if (w.length <= 3) return 1;
    const n = (w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g) || []).length;
    return Math.max(1, n);
  }
  const NGSL_TOP = 1000;
  const inTop = (lv) => !!lv && (lv.ngsl === true || (isNum(lv.ngsl) && lv.ngsl <= NGSL_TOP) || (isNum(lv.rank) && lv.rank <= NGSL_TOP));
  const forToeic = (lv) => !!lv && !!(lv.tsl || lv.bsl || lv.toeic);

  /**
   * Độ khó của một câu hay nhiều câu. Điểm = 0,5·z(từ/giây so với 2,7) + 0,25·z(âm tiết/từ) + 0,15·z(từ mỗi câu)
   * + 0,3·z(tỉ lệ từ ngoài 1.000 từ NGSL đầu, khi có lõi) − 0,2·z(độ tin cậy nhận dạng, khi có). Nhãn: dưới −0,35 de, trên 0,45 kho, còn lại vua.
   * core: tuỳ chọn, đối tượng có levelOf(từ) → { ngsl: hạng | true, tsl?, bsl? } hoặc null (lõi từ điển của kế hoạch A1); không có thì bỏ hai thành phần đó.
   * Trả về { score, label, wps, words, perSentence, syllablesPerWord, oov (hoặc null), toeic (tỉ lệ từ trong TSL/BSL, hoặc null),
   * toeicFit (true khi từ 12% trở lên là từ TOEIC; null khi không có lõi), confidence (hoặc null) }.
   */
  function difficulty(x, core) {
    const segs = (Array.isArray(x) ? x : [x]).filter((s) => s && typeof s.text === 'string');
    let words = 0, syl = 0, secs = 0, cs = 0, cn = 0, known = 0, oov = 0, toeic = 0;
    for (const s of segs) {
      const ws = s.text.split(' ').filter((w) => LETTER_RE.test(w));
      words += ws.length;
      for (const w of ws) {
        syl += syllables(w);
        if (core && typeof core.levelOf === 'function') {
          const clean1 = w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
          if (/^[a-z'-]+$/.test(clean1)) {
            let lv = null;
            try { lv = core.levelOf(clean1); } catch { lv = null; }
            known += 1;
            if (!inTop(lv)) oov += 1;
            if (forToeic(lv)) toeic += 1;
          }
        }
      }
      if (isNum(s.start) && isNum(s.end) && s.end > s.start) secs += s.end - s.start;
      if (isNum(s.confidence)) { cs += s.confidence; cn += 1; }
    }
    const wps = secs > 0 ? words / secs : null;
    const spw = words ? syl / words : 0;
    const per = segs.length ? words / segs.length : 0;
    const oovRatio = known ? oov / known : null;
    const conf = cn ? cs / cn : null;
    const z = (v, mean, sd) => (v - mean) / sd;
    let score = 0.5 * (wps == null ? 0 : z(wps, 2.7, 0.8)) + 0.25 * z(spw || 1.45, 1.45, 0.25) + 0.15 * z(per || 11, 11, 5);
    if (oovRatio != null) score += 0.3 * z(oovRatio, 0.12, 0.1);
    if (conf != null) score -= 0.2 * z(conf, 0.85, 0.15);
    score = Math.round(score * 100) / 100;
    return {
      score, label: score < -0.35 ? 'de' : score > 0.45 ? 'kho' : 'vua',
      wps: wps == null ? null : Math.round(wps * 100) / 100, words, perSentence: Math.round(per * 10) / 10, syllablesPerWord: Math.round(spw * 100) / 100,
      oov: oovRatio == null ? null : Math.round(oovRatio * 1000) / 1000, toeic: known ? Math.round((toeic / known) * 1000) / 1000 : null,
      toeicFit: known ? toeic / known >= 0.12 : null, confidence: conf == null ? null : Math.round(conf * 100) / 100,
    };
  }

  // ---------- Dán lời thoại ----------
  // Bảng "Show transcript" của YouTube: mốc m:ss, mm:ss hoặc h:mm:ss (giây 00–59; có giờ thì phút 00–59), trên dòng riêng hoặc đầu dòng
  const YT_STAMP = /^(?:(\d{1,2}):([0-5]\d)|(\d{1,2})):([0-5]\d)$/;
  const YT_STAMP_LINE = /^((?:\d{1,2}:[0-5]\d|\d{1,2}):[0-5]\d)\s+(\S.*)$/;
  /** "1:02:03" → 3723, "0:07" → 7; null khi không phải mốc của bảng lời thoại. */
  function ytStamp(s) {
    const m = YT_STAMP.exec(s);
    if (!m) return null;
    return m[1] != null ? clockSec(m[1], m[2], m[4]) : clockSec(0, m[3], m[4]);
  }
  /**
   * Dòng đọc mốc cho trình đọc màn hình mà bản chép có thể mang theo ngay dưới mốc: "3 seconds", "1 minute, 5 seconds",
   * "1 hour, 2 minutes, 3 seconds", "2 phút 3 giây" → số giây; null khi không phải dòng như vậy.
   */
  const SPOKEN_TIME = /^(?:(\d{1,2})\s*(?:hours?|giờ)\s*(?:,|and|và)?\s*)?(?:(\d{1,3})\s*(?:minutes?|phút)\s*(?:,|and|và)?\s*)?(?:(\d{1,3})\s*(?:seconds?|giây))?$/i;
  function spokenSeconds(line) {
    const m = SPOKEN_TIME.exec(line);
    if (!m || (m[1] == null && m[2] == null && m[3] == null)) return null;
    return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  }
  /**
   * Bảng "Show transcript" của YouTube: dòng "0:03" rồi chữ (một hay nhiều dòng), hoặc "0:03 chữ" trên một dòng; mốc có giờ
   * "1:02:03"; dòng đọc mốc ("3 seconds", "3 giây") ngay dưới mốc bị bỏ. Cần ít nhất 2 mốc có chữ; không thì null.
   * Mỗi mốc là một cue, kết thúc ở mốc kế (cue cuối: theo độ dài chữ, ít nhất 2 giây).
   */
  function pasteTimestamps(src) {
    const entries = [];
    let cur = null;
    for (const raw of String(src).split(NL)) {
      const l = raw.trim();
      if (!l) continue;
      let t = ytStamp(l);
      if (t != null) { cur = { t, parts: [] }; entries.push(cur); continue; }
      const m = YT_STAMP_LINE.exec(l);
      if (m && (t = ytStamp(m[1])) != null) { cur = { t, parts: [m[2]] }; entries.push(cur); continue; }
      if (cur && !cur.parts.length && spokenSeconds(l) === cur.t) continue;
      if (cur) cur.parts.push(l);
    }
    if (entries.filter((e) => e.parts.length).length < 2) return null;
    const cues = [];
    entries.forEach((e, k) => {
      const txt = e.parts.join(' ');
      if (!collapse(txt)) return;
      const next = entries.slice(k + 1).find((x) => x.t > e.t);
      cues.push(mkCue(e.t, next ? next.t : e.t + Math.max(2, collapse(txt).length / 15), txt));
    });
    cues.forEach((c, i) => { c.n = i; });
    return cues;
  }

  /**
   * Lời thoại người học dán: SRT, VTT, ASS… dán thẳng (nhận theo chữ ký), bảng "Show transcript" của YouTube (m:ss + chữ), hoặc
   * chữ thường không mốc. Trả về { format, label, cues, untimed? }; format 'text' (cue không có mốc): chia theo độ dài chữ trên thời
   * lượng phương tiện hoặc đánh dấu khi nghe. Lỗi phân tích: { format, cues: [], error }.
   */
  function fromPaste(text) {
    const { text: src, repaired } = repairMojibake(String(text ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n'));
    if (!collapse(src)) return { format: null, label: '', cues: [], reason: 'chưa có chữ' };
    const f = sniff(src);
    if (f) {
      try { return { format: f, label: FORMAT_LABEL[f], cues: parse(src, f), repaired }; } catch (e) { return { format: f, label: FORMAT_LABEL[f], cues: [], error: e.message, code: e.code }; }
    }
    const yt = pasteTimestamps(src);
    if (yt) return { format: 'ytpaste', label: FORMAT_LABEL.ytpaste, cues: yt, repaired };
    return { format: 'text', label: FORMAT_LABEL.text, cues: parse(src, 'text'), untimed: true, repaired };
  }

  // ---------- WebVTT cho <track> ----------
  /** [{ start, end, text, speaker? }] → WebVTT. Chữ được thoát & < >, bỏ dòng trống; trình duyệt (Chrome, Edge, Firefox) chỉ đọc WebVTT. */
  function toVtt(segments) {
    const out = ['WEBVTT', ''];
    for (const s of Array.isArray(segments) ? segments : []) {
      if (!s || !isNum(s.start) || !isNum(s.end) || !(s.end > s.start)) continue;
      const body = String(s.text ?? '').split('\n').map((l) => l.trim()).filter(Boolean).join('\n')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      if (!body) continue;
      out.push(`${stamp(s.start)} --> ${stamp(s.end)}`, body, '');
    }
    return out.join('\n');
  }

  // ---------- Một bước cho cả ba nơi ----------
  const FLAG_TEXT = Object.freeze({
    overlap: 'cue chồng lấn cue trước (đã cắt mốc kết thúc của cue trước)',
    long: `câu dài hơn ${LONG_SECONDS} giây`,
    slow: `phụ đề dưới ${SLOW_CPS} ký tự/giây so với thời lượng: có thể là bản rút gọn, không khớp lời nói`,
    gap: 'câu vắt qua cue có khoảng trống',
    lowconf: 'độ tin cậy nhận dạng thấp: chữ có thể sai',
    nonenglish: 'chữ có vẻ không phải tiếng Anh',
    inaudible: 'có [inaudible] (không nghe rõ): chữ có thể thiếu',
    badtime: 'cue có mốc hỏng (kết thúc không sau bắt đầu), mốc đã ước lượng',
  });
  /** Cờ của các câu: [{ i, code, text, start }] theo thứ tự câu. */
  function flagList(segments) {
    const out = [];
    for (const s of segments) for (const code of s.flags || []) out.push({ i: s.i, code, text: FLAG_TEXT[code] || code, start: s.start });
    return out;
  }

  /** Khoá của một câu: phân tích lại (đổi tuỳ chọn, dịch mốc) vẫn nhận ra câu cũ. */
  const segKey = (s) => `${s.cueFrom ?? ''}-${s.cueTo ?? ''}|${s.text}`;
  /** Câu a gộp với câu b ngay sau nó. */
  function joinTwo(a, b) {
    const flags = [...new Set([...(a.flags || []), ...(b.flags || [])])].sort();
    const out = { ...a, ...(isNum(b.end) ? { end: b.end } : {}), text: `${a.text} ${b.text}`, ...(b.cueTo != null ? { cueTo: b.cueTo } : {}) };
    if (isNum(a.confidence) && isNum(b.confidence)) out.confidence = Math.min(a.confidence, b.confidence);
    if (flags.length) out.flags = flags;
    return out;
  }
  /** Áp các bước sửa của người học theo thứ tự đã bấm: [{ op: 'join' (gộp với câu sau) | 'drop' (bỏ câu), key: segKey(câu) }]. */
  function applyFixes(segments, fixes) {
    const out = segments.slice();
    for (const f of fixes || []) {
      const k = out.findIndex((s) => segKey(s) === f.key);
      if (k < 0) continue;
      if (f.op === 'drop') out.splice(k, 1);
      else if (f.op === 'join' && out[k + 1]) out.splice(k, 2, joinTwo(out[k], out[k + 1]));
    }
    return out.map((s, i) => ({ ...s, i }));
  }

  /**
   * clean + toSentences + group + độ khó + cờ: cùng một kết quả cho ứng dụng, lệnh và MCP. opts: của clean, toSentences, group
   * (size: cỡ nhóm), fixes (gộp, bỏ câu: applyFixes) và core (lõi từ điển cho độ khó). Trả về { cues, stats, segments, dropped, sets (mỗi nhóm có difficulty), flags, difficulty }.
   */
  function analyze(cues, opts = {}) {
    const cleaned = clean(cues, opts);
    const found = toSentences(cleaned, opts);
    const segments = opts.fixes && opts.fixes.length ? applyFixes(found, opts.fixes) : found;
    const sets = group(segments, opts);
    for (const s of sets) s.difficulty = difficulty(s.segments, opts.core);
    return { cues: cleaned, stats: cleaned.stats, segments, dropped: found.dropped, sets, flags: flagList(segments), difficulty: difficulty(segments, opts.core) };
  }

  TA.subtitles = {
    ENCODINGS, FORMAT_LABEL, FLAG_TEXT,
    detect, decode, parse, load, shift, clean, toSentences, group, difficulty, fromPaste, toVtt, analyze, flagList, segKey, applyFixes,
    syllables, foreign, decodeEntities, parseClock,
  };
})(window.TA);
