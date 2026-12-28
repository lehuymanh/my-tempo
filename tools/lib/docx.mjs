/** Chuyển .docx thành Markdown (tiêu đề, bảng, danh sách, định dạng, màu khác màu chữ chính, ảnh, SmartArt, w:altChunk, header/footer/comments); không thư viện ngoài. */
import fs from 'node:fs';
import path from 'node:path';
import { readZip } from './zip.mjs';

// ---------- XML tối giản ----------
// Tiền tố chuẩn cho các không gian tên hay gặp, để tệp dùng tiền tố khác vẫn đọc được
const NS = {
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main': 'w',
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships': 'r',
  'http://schemas.openxmlformats.org/drawingml/2006/main': 'a',
  'http://schemas.openxmlformats.org/drawingml/2006/diagram': 'dgm',
  'http://schemas.openxmlformats.org/officeDocument/2006/math': 'm',
  'urn:schemas-microsoft-com:vml': 'v',
  'http://schemas.openxmlformats.org/markup-compatibility/2006': 'mc',
};
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decode(s) {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] !== '#') return ENT[e] ?? m;
    const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    try { return String.fromCodePoint(cp); } catch { return ''; }
  });
}

/** Cây { name, attrs, children } (children gồm nút con và chuỗi văn bản). */
export function parseXml(xml) {
  const root = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  // Số phần tử đang mở theo tên: thẻ đóng không khớp phần tử nào thì bỏ qua ngay, không quét cả ngăn xếp (XML độc 500 KB
  // gồm <w:p> lồng nhau rồi </w:x> mất 39 giây)
  const open = new Map();
  let rename = null;
  const fix = (name) => {
    if (!rename || !rename.size) return name;
    const c = name.indexOf(':');
    const p = c < 0 ? '' : name.slice(0, c);
    if (!rename.has(p)) return name;
    return `${rename.get(p)}:${c < 0 ? name : name.slice(c + 1)}`;
  };
  const n = xml.length;
  let i = 0;
  const text = (s) => { if (stack.length > 1 && s) stack[stack.length - 1].children.push(decode(s)); };
  while (i < n) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) { text(xml.slice(i)); break; }
    if (lt > i) text(xml.slice(i, lt));
    if (xml.startsWith('<!--', lt)) { const e = xml.indexOf('-->', lt + 4); i = e < 0 ? n : e + 3; continue; }
    if (xml.startsWith('<![CDATA[', lt)) {
      const e = xml.indexOf(']]>', lt + 9);
      if (stack.length > 1) stack[stack.length - 1].children.push(xml.slice(lt + 9, e < 0 ? n : e));
      i = e < 0 ? n : e + 3;
      continue;
    }
    if (xml[lt + 1] === '?') { const e = xml.indexOf('?>', lt + 2); i = e < 0 ? n : e + 2; continue; }
    if (xml[lt + 1] === '!') { const e = xml.indexOf('>', lt + 2); i = e < 0 ? n : e + 1; continue; }
    let j = lt + 1, q = '';
    for (; j < n; j++) {
      const ch = xml[j];
      if (q) { if (ch === q) q = ''; } else if (ch === '"' || ch === "'") q = ch; else if (ch === '>') break;
    }
    const tag = xml.slice(lt + 1, j);
    i = j + 1;
    if (tag[0] === '/') {
      const name = fix(tag.slice(1).trim());
      if (!open.get(name)) continue;
      for (let k = stack.length - 1; k > 0; k--) {
        open.set(stack[k].name, open.get(stack[k].name) - 1);
        if (stack[k].name === name) { stack.length = k; break; }
      }
      continue;
    }
    const selfClose = tag.endsWith('/');
    const body = selfClose ? tag.slice(0, -1) : tag;
    const m = body.match(/^\s*([^\s/>]+)/);
    if (!m) continue;
    const raw = {};
    const re = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    re.lastIndex = m[0].length;
    let a;
    while ((a = re.exec(body))) raw[a[1]] = decode(a[2] ?? a[3]);
    if (!rename) {
      // Khai báo không gian tên nằm ở phần tử gốc (Word luôn ghi như vậy)
      rename = new Map();
      for (const [k, v] of Object.entries(raw)) {
        if (!(k === 'xmlns' || k.startsWith('xmlns:')) || !NS[v]) continue;
        const p = k === 'xmlns' ? '' : k.slice(6);
        if (p !== NS[v]) rename.set(p, NS[v]);
      }
    }
    const attrs = {};
    for (const [k, v] of Object.entries(raw)) attrs[k.includes(':') && !k.startsWith('xmlns') ? fix(k) : k] = v;
    const node = { name: fix(m[1]), attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClose) { stack.push(node); open.set(node.name, (open.get(node.name) || 0) + 1); }
  }
  return root;
}

const isEl = (c) => c && typeof c === 'object';
const kid = (node, name) => (node ? node.children.find((c) => isEl(c) && c.name === name) : undefined);
const kids = (node, name) => (node ? node.children.filter((c) => isEl(c) && c.name === name) : []);
const val = (node, name = 'w:val') => (node ? node.attrs[name] : undefined);
const strings = (node) => node.children.filter((x) => typeof x === 'string').join('');

/** mc:AlternateContent: chỉ lấy một nhánh (Choice trước), tránh đọc trùng. */
function chooseAlt(node) {
  return kid(node, 'mc:Choice') || kid(node, 'mc:Fallback') || { children: [] };
}

const MAX_XML_DEPTH = 200;
const MAX_ALTCHUNK_DEPTH = 5;

/** Mọi phần tử tên name bên dưới node; không đi vào phần tử tên stop (vd. hộp chữ, đọc riêng). */
function findAll(node, name, out = [], stop = '', depth = 0) {
  if (!node || depth > MAX_XML_DEPTH) return out;
  for (const c of node.children) {
    if (!isEl(c)) continue;
    if (c.name === name) { out.push(c); continue; }
    if (c.name === stop) continue;
    findAll(c.name === 'mc:AlternateContent' ? chooseAlt(c) : c, name, out, stop, depth + 1);
  }
  return out;
}

function textOf(node, names = ['w:t', 'm:t', 'a:t'], depth = 0) {
  if (!node || depth > MAX_XML_DEPTH) return '';
  let s = '';
  for (const c of node.children) {
    if (!isEl(c)) continue;
    if (names.includes(c.name)) s += strings(c);
    else s += textOf(c, names, depth + 1);
  }
  return s;
}

// ---------- Gói .docx ----------
const posix = path.posix;

function readRels(files, part) {
  const rels = new Map();
  const dir = posix.dirname(part);
  const relsFile = posix.join(dir, '_rels', `${posix.basename(part)}.rels`);
  const buf = files.get(relsFile);
  if (!buf) return rels;
  for (const r of findAll(parseXml(buf.toString('utf8')), 'Relationship')) {
    const target = r.attrs.Target || '';
    const external = r.attrs.TargetMode === 'External';
    rels.set(r.attrs.Id, {
      type: r.attrs.Type || '',
      external,
      target: external ? target : (target.startsWith('/') ? target.slice(1) : posix.normalize(posix.join(dir, target))),
    });
  }
  return rels;
}

function relByType(rels, suffix) {
  for (const r of rels.values()) if (!r.external && r.type.endsWith(suffix)) return r.target;
  return '';
}

const OFF = ['0', 'false', 'off', 'none'];
const toggle = (el) => !OFF.includes(String(val(el) ?? 'true').toLowerCase());

/** Màu nền có sắc (không phải trắng/xám) được coi là tô sáng, vd. Google Docs ghi tô sáng bằng w:shd. */
function coloredFill(fill) {
  if (!/^[0-9a-f]{6}$/i.test(fill || '')) return false;
  const rgb = [0, 2, 4].map((k) => parseInt(fill.slice(k, k + 2), 16));
  const max = Math.max(...rgb), min = Math.min(...rgb);
  return max > 0 && (max - min) / max >= 0.15;
}

/** Tên màu chữ theo sắc độ ("đỏ", "xanh dương"…); đen, xám, "auto" → '' (không đánh dấu). */
function colorName(hex) {
  if (!coloredFill(hex)) return '';
  const [r, g, b] = [0, 2, 4].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = ((max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360;
  return h < 15 || h >= 330 ? 'đỏ' : h < 45 ? 'cam' : h < 70 ? 'vàng' : h < 170 ? 'xanh lá' : h < 260 ? 'xanh dương' : h < 290 ? 'tím' : 'hồng';
}

/** Định dạng ghi trực tiếp trong w:rPr (chỉ các khoá có mặt). */
function readFmt(rPr) {
  const f = {};
  if (!rPr) return f;
  for (const c of rPr.children) {
    if (!isEl(c)) continue;
    if (c.name === 'w:b') f.b = toggle(c);
    else if (c.name === 'w:i') f.i = toggle(c);
    else if (c.name === 'w:u') f.u = String(val(c) || 'single').toLowerCase() !== 'none';
    else if (c.name === 'w:strike' || c.name === 'w:dstrike') f.s = toggle(c);
    else if (c.name === 'w:color') f.c = colorName(val(c));
    else if (c.name === 'w:highlight') f.hl = toggle(c);
    else if (c.name === 'w:shd' && coloredFill(val(c, 'w:fill'))) f.hl = true;
    else if (c.name === 'w:vanish') f.hidden = toggle(c);
    else if (c.name === 'w:rStyle') f.style = val(c);
  }
  return f;
}

/** Có điểm dừng tab kẻ đường dẫn (gạch dưới, chấm…): tab trong đoạn là chỗ trống kẻ sẵn. */
const hasLeaderTab = (tabs) => kids(tabs, 'w:tab').some((t) => {
  const l = t.attrs['w:leader'];
  return l && l !== 'none' && t.attrs['w:val'] !== 'clear';
});

function parseStyles(buf) {
  const map = new Map();
  if (!buf) return map;
  for (const s of findAll(parseXml(buf.toString('utf8')), 'w:style')) {
    const pPr = kid(s, 'w:pPr');
    const numPr = kid(pPr, 'w:numPr');
    const outline = val(kid(pPr, 'w:outlineLvl'));
    map.set(s.attrs['w:styleId'], {
      type: s.attrs['w:type'] || '',
      name: String(val(kid(s, 'w:name')) || ''),
      basedOn: val(kid(s, 'w:basedOn')),
      fmt: readFmt(kid(s, 'w:rPr')),
      numId: val(kid(numPr, 'w:numId')),
      ilvl: val(kid(numPr, 'w:ilvl')),
      outline: outline != null ? Number(outline) : null,
      leader: hasLeaderTab(kid(pPr, 'w:tabs')),
    });
  }
  return map;
}

const readLvl = (l) => ({
  fmt: val(kid(l, 'w:numFmt')) || 'decimal',
  start: Number(val(kid(l, 'w:start')) ?? 1),
  text: val(kid(l, 'w:lvlText')) ?? null,
});

function parseNumbering(buf) {
  const nums = new Map(), abs = new Map(), links = new Map();
  if (!buf) return { nums, abs, links };
  const root = parseXml(buf.toString('utf8'));
  const styleLinks = new Map();
  for (const a of findAll(root, 'w:abstractNum')) {
    const id = a.attrs['w:abstractNumId'];
    const lvls = new Map();
    for (const l of kids(a, 'w:lvl')) lvls.set(Number(l.attrs['w:ilvl'] || 0), readLvl(l));
    abs.set(id, lvls);
    const sl = val(kid(a, 'w:styleLink'));
    if (sl) styleLinks.set(sl, id);
    const nsl = val(kid(a, 'w:numStyleLink'));
    if (nsl) links.set(id, nsl);
  }
  // Danh sách theo kiểu (numStyleLink): mượn các cấp của abstractNum định nghĩa kiểu đó (w:styleLink)
  for (const [id, name] of links) {
    if (styleLinks.has(name) && !abs.get(id).size) { abs.set(id, abs.get(styleLinks.get(name))); links.delete(id); }
  }
  for (const n of findAll(root, 'w:num')) {
    const overrides = new Map(), lvlOver = new Map();
    for (const o of kids(n, 'w:lvlOverride')) {
      const il = Number(o.attrs['w:ilvl'] || 0);
      const st = val(kid(o, 'w:startOverride'));
      if (st != null) overrides.set(il, Number(st));
      const l = kid(o, 'w:lvl');
      if (l) lvlOver.set(il, readLvl(l)); // cấp định nghĩa lại trong w:num (vd. bắt đầu từ 101)
    }
    nums.set(n.attrs['w:numId'], { abs: val(kid(n, 'w:abstractNumId')), overrides, lvlOver });
  }
  return { nums, abs, links };
}

// ---------- Kiểu (theo chuỗi basedOn) ----------
function styleChain(ctx, id) {
  const out = [];
  const seen = new Set();
  while (id && !seen.has(id) && ctx.styles.has(id)) {
    seen.add(id);
    const s = ctx.styles.get(id);
    out.push(s);
    id = s.basedOn;
  }
  return out;
}

function styleFmt(ctx, id) {
  const f = {};
  for (const s of styleChain(ctx, id).reverse()) Object.assign(f, s.fmt);
  delete f.style;
  return f;
}

function headingLevel(ctx, id) {
  for (const s of styleChain(ctx, id)) {
    const m = s.name.match(/^heading\s*(\d)$/i);
    if (m) return Number(m[1]);
    if (/^title$/i.test(s.name)) return 1;
    if (s.outline != null && s.outline < 9) return s.outline + 1;
  }
  const m = String(id || '').match(/^heading\s*(\d)$/i); // không có styles.xml
  if (m) return Number(m[1]);
  if (/^title$/i.test(id || '')) return 1;
  return 0;
}

// ---------- Đánh số danh sách ----------
const LETTERS = (n) => {
  let s = '';
  const k = Math.floor((n - 1) / 26) + 1;
  const ch = String.fromCharCode(65 + ((n - 1) % 26));
  for (let x = 0; x < k; x++) s += ch;
  return s;
};
function roman(n) {
  const R = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let s = '';
  for (const [v, r] of R) while (n >= v) { s += r; n -= v; }
  return s;
}
function fmtNumber(fmt, n) {
  switch (fmt) {
    case 'upperLetter': return LETTERS(n);
    case 'lowerLetter': return LETTERS(n).toLowerCase();
    case 'upperRoman': return roman(n);
    case 'lowerRoman': return roman(n).toLowerCase();
    case 'decimalZero': return String(n).padStart(2, '0');
    case 'none': return '';
    default: return String(n);
  }
}

/** Nhãn danh sách: "-" cho gạch đầu dòng, còn lại theo lvlText ("%1." → "1.", "Câu %1:" → "Câu 1:"). */
function listMarker(ctx, numId, ilvl) {
  const num = ctx.numbering.nums.get(numId);
  // Cấp của abstractNum, bị các cấp định nghĩa lại trong w:num (lvlOverride/w:lvl) che
  const lvls = new Map((num && ctx.numbering.abs.get(num.abs)) || []);
  if (num) for (const [k, v] of num.lvlOver) lvls.set(k, v);
  const lvl = lvls.get(ilvl) || { fmt: 'decimal', start: 1, text: null };
  if (lvl.fmt === 'bullet') return '-';
  // Mỗi numId đếm riêng; mục cấp trên đặt lại các cấp dưới
  const st = ctx.counters.get(numId) || [];
  ctx.counters.set(numId, st);
  const start = (num && num.overrides.get(ilvl)) ?? lvl.start;
  st[ilvl] = (st[ilvl] ?? start - 1) + 1;
  st.length = ilvl + 1;
  if (lvl.fmt === 'none') return '';
  const template = lvl.text == null ? `%${ilvl + 1}.` : lvl.text;
  const label = template.replace(/%(\d)/g, (_, d) => {
    const k = Number(d) - 1;
    const l = lvls.get(k) || { fmt: 'decimal', start: 1 };
    const v = st[k] ?? l.start;
    return fmtNumber(k === ilvl ? lvl.fmt : l.fmt, v);
  }).trim();
  return label || `${st[ilvl]}.`;
}

// ---------- Ký hiệu chèn (Insert > Symbol, AutoCorrect "-->", "==>") ----------
const SYM = {
  symbol: {
    0xae: '→', 0xac: '←', 0xab: '↔', 0xad: '↑', 0xaf: '↓', 0xde: '⇒', 0xdc: '⇐', 0xdb: '⇔', 0xb3: '≥', 0xa3: '≤',
    0xb9: '≠', 0xb4: '×', 0xb1: '±', 0xb7: '•', 0xd6: '√', 0xbb: '≈',
  },
  wingdings: {
    0xe0: '→', 0xdf: '←', 0xe1: '↑', 0xe2: '↓', 0xe8: '⇒', 0xe7: '⇐', 0xf3: '⇔', 0xfc: '✓', 0xfb: '✗', 0xfe: '☑', 0xfd: '☒',
    0xa8: '☐', 0x6f: '☐', 0x71: '❑', 0xa7: '▪', 0x6e: '■', 0x6c: '●', 0x9f: '•', 0xd8: '➢', 0x76: '❖', 0x4a: '☺',
  },
  'wingdings 2': { 0x50: '✓', 0x4f: '✗', 0x52: '☑', 0x53: '☒', 0x54: '☒', 0xa3: '☐', 0x2a: '☐' },
};

/** Ký tự của w:sym (font + mã hex, vd. Wingdings F0FC → ✓); không biết thì một dấu chỗ để agent xem tệp gốc. */
function symChar(font, hex) {
  const code = parseInt(hex || '', 16);
  const f = String(font || 'Symbol');
  const ch = Number.isFinite(code) && (SYM[f.toLowerCase()] || {})[code >= 0xf000 ? code - 0xf000 : code];
  return ch || `[ký hiệu ${f} ${String(hex || '?').toUpperCase()}]`;
}

// ---------- Nội dung trong đoạn ----------
// Ngoài → trong. h: chữ ẩn (khi được yêu cầu in), c: màu chữ (giá trị là tên màu)
const FMT_KEYS = ['h', 'c', 'hl', 's', 'u', 'b', 'i'];
const OPEN = { hl: '==', s: '~~', u: '<u>', b: '**', i: '*', h: '{ẩn: ' };
const CLOSE = { hl: '==', s: '~~', u: '</u>', b: '**', i: '*', h: '}' };
const tok = (k, fmt) => (k === 'c' ? `c:${fmt.c}` : k);
const open = (t) => (t.startsWith('c:') ? `{màu ${t.slice(2)}: ` : OPEN[t]);
const close = (t) => (t.startsWith('c:') ? '}' : CLOSE[t]);

function image(ctx, rid) {
  const r = ctx.rels.get(rid);
  if (!r) return ' [hình] ';
  if (r.external) return ` [hình: ${r.target}] `;
  // Quan hệ trỏ tới phần không có trong gói (tệp hỏng): không hứa trích được ảnh
  if (!ctx.files.has(r.target)) return ` [hình: thiếu tệp ${posix.basename(r.target)}] `;
  if (!ctx.media.has(r.target)) ctx.media.set(r.target, mediaName(ctx, r.target));
  return ` [hình: ${ctx.media.get(r.target)}] `;
}

/**
 * Tên tệp cho ảnh trong gói: tên gốc (image1.png), thêm -2, -3… khi trùng ảnh khác trong cùng tệp, hoặc trùng tệp
 * KHÁC NỘI DUNG đã có trong mediaDir (Word đặt tên image1.png cho mọi tài liệu, nên DOCX thứ hai trích vào cùng
 * thư mục không được ghi đè ảnh của DOCX thứ nhất). Tệp giống hệt từng byte thì dùng lại tên đó.
 */
function mediaName(ctx, target) {
  const clean = posix.basename(String(target || '').replace(/\\/g, '/')).replace(/[^\w.-]+/g, '-').replace(/^\.+/, '');
  const first = !clean || clean === '.' || clean === '..' ? 'hinh' : clean;
  const ext = posix.extname(first), base = first.slice(0, first.length - ext.length);
  const used = new Set(ctx.media.values());
  const data = ctx.files.get(target);
  const rootDir = ctx.mediaDir ? path.resolve(ctx.mediaDir) : '';
  for (let k = 1; ; k++) {
    const name = k === 1 ? first : `${base}-${k}${ext}`;
    if (used.has(name)) continue;
    if (!ctx.mediaDir) return name;
    const dest = path.resolve(rootDir, name);
    if (!dest.startsWith(rootDir + path.sep)) continue;
    let old;
    try { old = fs.readFileSync(dest); } catch (e) {
      if (e.code === 'ENOENT') return name; // chưa có tệp này
      throw e;
    }
    if (data && old.equals(data)) return name;
  }
}

/** SmartArt (dgm:relIds → phần dữ liệu sơ đồ): chữ của các nút thành danh sách sau đoạn chứa nó. */
function smartArt(ctx, rid, segs) {
  const r = ctx.rels.get(rid);
  const data = r && !r.external ? ctx.files.get(r.target) : null;
  const items = !data ? [] : findAll(parseXml(data.toString('utf8')), 'dgm:pt')
    .filter((pt) => !['parTrans', 'sibTrans', 'pres', 'doc'].includes(pt.attrs.type))
    .map((pt) => textOf(pt, ['a:t']).trim()).filter(Boolean);
  if (items.length) ctx.pending.push({ text: items.map((t) => `- ${t}`).join('\n') });
  else segs.push({ raw: ' [SmartArt] ' });
}

function run(r, ctx, segs, base) {
  const direct = readFmt(kid(r, 'w:rPr'));
  const fmt = { ...base, ...(direct.style ? styleFmt(ctx, direct.style) : {}) };
  for (const [k, v] of Object.entries(direct)) if (k !== 'style') fmt[k] = v;
  if (fmt.hidden) {
    // Chữ ẩn thường là đáp án giấu khi in: đếm để báo, chỉ in khi được yêu cầu
    if (!ctx.showHidden) { if (textOf(r, ['w:t']).trim()) ctx.stats.hidden++; return; }
    fmt.h = true;
  }
  // Đếm chữ theo màu để nhận ra màu chữ của cả tài liệu (docxToMarkdown); màu đó không được đánh dấu
  const chars = textOf(r, ['w:t']).replace(/\s+/g, '').length;
  ctx.stats.chars += chars;
  if (fmt.c) ctx.stats.colorChars[fmt.c] = (ctx.stats.colorChars[fmt.c] || 0) + chars;
  if (fmt.c && fmt.c === ctx.bodyColor) fmt.c = '';
  if (fmt.c && chars) ctx.stats.colored++;
  const push = (text) => segs.push({ text, fmt });
  const visit = (children, depth = 0) => {
    if (depth > MAX_XML_DEPTH) return;
    for (const c of children) {
      if (!isEl(c)) continue;
      switch (c.name) {
        case 'w:t': push(strings(c)); break;
        // Tab trong đoạn có điểm dừng kẻ đường dẫn: chỗ trống kẻ sẵn → ___ (như tab gạch chân)
        case 'w:tab': segs.push({ text: '\t', fmt: ctx.leaderTabs ? { ...fmt, u: true } : fmt }); break;
        case 'w:ptab': segs.push({ text: '\t', fmt: c.attrs['w:leader'] && c.attrs['w:leader'] !== 'none' ? { ...fmt, u: true } : fmt }); break;
        case 'w:br': case 'w:cr': segs.push({ raw: '\n' }); break;
        case 'w:noBreakHyphen': push('-'); break;
        case 'w:sym': push(symChar(c.attrs['w:font'], c.attrs['w:char'])); break;
        case 'w:fldChar': segs.push({ fld: String(c.attrs['w:fldCharType'] || '') }); break;
        case 'w:instrText': segs.push({ instr: strings(c) }); break;
        case 'w:footnoteReference': segs.push({ raw: `[chú thích ${c.attrs['w:id']}]` }); break;
        case 'w:endnoteReference': segs.push({ raw: `[chú thích cuối ${c.attrs['w:id']}]` }); break;
        case 'w:commentReference': segs.push({ raw: `[nhận xét ${c.attrs['w:id']}]` }); break;
        case 'mc:AlternateContent': visit(chooseAlt(c).children, depth + 1); break;
        case 'w:drawing': case 'w:pict': case 'w:object': {
          // Ảnh nằm trong hộp chữ được đọc cùng hộp chữ, không lấy ở đây (tránh in hai lần)
          for (const b of findAll(c, 'a:blip', [], 'w:txbxContent')) segs.push({ raw: image(ctx, b.attrs['r:embed'] || b.attrs['r:link']) });
          for (const b of findAll(c, 'v:imagedata', [], 'w:txbxContent')) segs.push({ raw: image(ctx, b.attrs['r:id']) });
          for (const d of findAll(c, 'dgm:relIds', [], 'w:txbxContent')) smartArt(ctx, d.attrs['r:dm'], segs);
          // Mỗi hộp chữ có danh sách chờ riêng: blocks() của hộp sau không được làm rơi các khối của hộp trước
          for (const t of findAll(c, 'w:txbxContent')) ctx.pending.push(...blocks(t.children, { ...ctx, pending: [] }));
          break;
        }
        default: break; // w:delText, chú thích cuối trang (đọc riêng ở cuối)… bỏ qua
      }
    }
  };
  visit(r.children);
}

/**
 * Trường Word (w:fldChar begin … separate … end): giữ phần kết quả. Trường không có kết quả thì dựng lại từ lệnh:
 * EQ \o\ac(○,A) (chữ khoanh tròn, hay dùng đánh dấu đáp án) → ==(A)==, SYMBOL → ký hiệu, QUOTE "x" → x.
 * HYPERLINK "url" → [chữ](url).
 */
function fieldResult(instr, result) {
  const ins = instr.trim();
  const link = ins.match(/^HYPERLINK\s+"([^"]+)"/i);
  if (link && !/\\l\b/.test(ins) && result) {
    const inner = tidy(render(result, { noUnderline: true }));
    if (inner) return [{ raw: inner === link[1] ? inner : `[${inner}](${link[1]})` }];
  }
  if (result) return result;
  const eq = ins.match(/^eq\s+\\o\s*(?:\\ac\s*)?\((.*)\)\s*$/i);
  if (eq) {
    const parts = eq[1].split(',');
    const x = parts[parts.length - 1].replace(/\\[a-z]+\s*-?\d*/gi, '').replace(/[()]/g, '').trim();
    if (x) return [{ text: `(${x})`, fmt: { hl: true } }];
  }
  const quote = ins.match(/^QUOTE\s+"([^"]*)"/i);
  if (quote) return [{ text: quote[1], fmt: {} }];
  const sym = ins.match(/^SYMBOL\s+(\d+)(?:.*?\\f\s+"?([^"\\]+?)"?\s*(?:\\|$))?/i);
  if (sym) return [{ text: symChar(sym[2] || 'Symbol', Number(sym[1]).toString(16)), fmt: {} }];
  return [];
}

/** Thay các dấu trường (begin/instr/separate/end) trong một đoạn bằng kết quả của trường. */
function resolveFields(segs) {
  if (!segs.some((s) => s.fld || s.instr != null)) return segs;
  const out = [];
  const stack = [];
  const emit = (xs) => {
    const top = stack[stack.length - 1];
    if (!top) out.push(...xs);
    else if (top.sep) top.result.push(...xs);
    else top.instr += xs.map((x) => x.text ?? x.raw ?? '').join(''); // trường lồng trong lệnh của trường khác
  };
  for (const s of segs) {
    if (s.fld === 'begin') stack.push({ instr: '', sep: false, result: [] });
    else if (s.fld === 'separate') { if (stack.length) stack[stack.length - 1].sep = true; }
    else if (s.fld === 'end') { const t = stack.pop(); if (t) emit(fieldResult(t.instr, t.sep ? t.result : null)); }
    else if (s.instr != null) { const t = stack[stack.length - 1]; if (t && !t.sep) t.instr += s.instr; }
    else if (s.fld == null) emit([s]);
  }
  // Trường trải qua nhiều đoạn (vd. mục lục): giữ phần kết quả đã có trong đoạn này
  for (const t of stack) out.push(...t.result);
  return out;
}

function inline(children, ctx, segs, base, depth = 0) {
  if (depth > MAX_XML_DEPTH) return;
  for (const c of children) {
    if (!isEl(c)) continue;
    switch (c.name) {
      case 'w:r': run(c, ctx, segs, base); break;
      case 'w:hyperlink': {
        const sub = [];
        inline(c.children, ctx, sub, base, depth + 1);
        const res = resolveFields(sub);
        const rel = ctx.rels.get(c.attrs['r:id']);
        const inner = tidy(render(res, { noUnderline: true }));
        if (rel && rel.external && inner) segs.push({ raw: inner === rel.target ? inner : `[${inner}](${rel.target})` });
        else segs.push(...res.map((s) => (s.fmt ? { ...s, fmt: { ...s.fmt, u: false, c: '' } } : s))); // liên kết trong tài liệu
        break;
      }
      case 'w:fldSimple': {
        const sub = [];
        inline(c.children, ctx, sub, base, depth + 1);
        const res = resolveFields(sub);
        segs.push(...fieldResult(String(c.attrs['w:instr'] || ''), res.length ? res : null));
        break;
      }
      case 'w:ins': case 'w:moveTo': case 'w:smartTag': case 'w:customXml':
      case 'w:sdtContent': case 'w:dir': case 'w:bdo':
        inline(c.children, ctx, segs, base, depth + 1); break;
      case 'w:sdt': inline((kid(c, 'w:sdtContent') || { children: [] }).children, ctx, segs, base, depth + 1); break;
      case 'mc:AlternateContent': inline(chooseAlt(c).children, ctx, segs, base, depth + 1); break;
      case 'm:oMath': case 'm:oMathPara': segs.push({ text: textOf(c, ['m:t']), fmt: {} }); break;
      default: break; // w:del, w:moveFrom, w:pPr, bookmark… bỏ qua
    }
  }
}

const sameFmt = (a, b) => FMT_KEYS.every((k) => (k === 'c' ? (a.c || '') === (b.c || '') : !!a[k] === !!b[k]));

/**
 * Ghép các đoạn chữ cùng định dạng (Word hay cắt một từ thành nhiều run) rồi đặt dấu Markdown.
 * plain (tiêu đề): bỏ đậm/nghiêng, giữ gạch chân, tô sáng, màu, gạch ngang (thường là dấu đáp án) và chỗ trống.
 */
function render(segs, { plain = false, noUnderline = false } = {}) {
  const merged = [];
  for (const s of segs) {
    if (s.fld != null || s.instr != null) continue; // dấu trường còn sót
    const fmt = s.fmt ? { ...s.fmt, ...(noUnderline ? { u: false, c: '' } : {}) } : null;
    const last = merged[merged.length - 1];
    if (s.raw == null && last && last.raw == null && sameFmt(last.fmt, fmt)) last.text += s.text;
    else merged.push(s.raw == null ? { text: s.text, fmt } : s);
  }
  // Ghép từng mảnh; khoảng trắng cuối để riêng (ws) để dấu đóng đứng trước nó mà không quét lại cả chuỗi
  const parts = [];
  let ws = '';
  const put = (t) => {
    if (!t) return;
    const tail = t.match(/\s*$/)[0];
    if (tail.length === t.length) { ws += t; return; }
    parts.push(ws, t.slice(0, t.length - tail.length));
    ws = tail;
  };
  const stack = [];
  const closeTo = (k) => { while (stack.length > k) parts.push(close(stack.pop())); };
  for (const s of merged) {
    if (s.raw != null) { closeTo(0); put(s.raw); continue; }
    const text = s.text;
    if (!text) continue;
    if (!text.trim()) {
      // Chỗ trống kẻ bằng khoảng trắng/tab gạch chân → ___ (cả trong tiêu đề)
      put(s.fmt.u && (text.length >= 2 || text.includes('\t')) ? ' ___ ' : text);
      continue;
    }
    const want = FMT_KEYS.filter((k) => s.fmt[k] && !(plain && (k === 'b' || k === 'i'))).map((k) => tok(k, s.fmt));
    let k = 0;
    while (k < stack.length && want.includes(stack[k])) k++;
    closeTo(k);
    const lead = text.match(/^\s*/)[0];
    put(lead);
    for (const f of want) if (!stack.includes(f)) { stack.push(f); parts.push(ws, open(f)); ws = ''; }
    put(text.slice(lead.length));
  }
  closeTo(0);
  return parts.join('') + ws;
}

// Ký tự vô hình (gạch nối mềm, khoảng trắng độ rộng 0, word joiner, BOM) bị bỏ; khoảng trắng lạ thành dấu cách:
// chép "punc­tually" vào vocab.word thì khoá đồng bộ và kiểm tra trùng không còn khớp
const INVISIBLE = new RegExp(`[${[0xad, 0x200b, 0x2060, 0xfeff].map((x) => String.fromCharCode(x)).join('')}]`, 'g');
const ODD_SPACE = new RegExp(`[\\t${[0xa0, 0x2007, 0x202f].map((x) => String.fromCharCode(x)).join('')}]`, 'g');

function tidy(s) {
  return s.replace(INVISIBLE, '').replace(ODD_SPACE, ' ')
    .split('\n').map((l) => l.replace(/ {2,}/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim();
}

// ---------- Khối: đoạn, bảng ----------
function paragraph(p, ctx) {
  const pPr = kid(p, 'w:pPr');
  const pStyle = val(kid(pPr, 'w:pStyle'));
  const numPr = kid(pPr, 'w:numPr');
  const chain = styleChain(ctx, pStyle);
  const styleNum = chain.find((s) => s.numId != null);
  let numId = val(kid(numPr, 'w:numId')) ?? (styleNum && styleNum.numId);
  const ilvl = Number(val(kid(numPr, 'w:ilvl')) ?? (styleNum && styleNum.ilvl) ?? 0);
  if (numId === '0') numId = undefined; // numId 0 = bỏ đánh số
  const outline = val(kid(pPr, 'w:outlineLvl'));
  let heading = outline != null && Number(outline) < 9 ? Number(outline) + 1 : headingLevel(ctx, pStyle);
  if (ctx.inTable) heading = 0;
  // Nền đoạn (hoặc nền ô bảng) có màu: cả đoạn là tô sáng, như tô sáng chữ
  const shade = !heading && (coloredFill(val(kid(pPr, 'w:shd'), 'w:fill')) || ctx.cellHl);

  const segs = [];
  const leaderTabs = ctx.leaderTabs;
  ctx.leaderTabs = hasLeaderTab(kid(pPr, 'w:tabs')) || chain.some((s) => s.leader);
  inline(p.children, ctx, segs, heading ? {} : { ...styleFmt(ctx, pStyle), ...(shade ? { hl: true } : {}) });
  ctx.leaderTabs = leaderTabs;
  const marker = numId != null ? listMarker(ctx, numId, ilvl) : '';
  const text = tidy(render(resolveFields(segs), { plain: !!heading }));
  if (!text) return null;
  if (heading) {
    const num = marker && marker !== '-' ? `${marker} ` : '';
    return { text: `${'#'.repeat(Math.min(heading, 3))} ${num}${text.replace(/\s*\n\s*/g, ' ')}` };
  }
  if (numId == null || !marker) return { text };
  const indent = ctx.inTable ? '' : '  '.repeat(Math.min(ilvl, 8));
  const pad = indent + ' '.repeat(marker.length + 1);
  return { text: indent + marker + ' ' + text.split('\n').join('\n' + pad), list: numId };
}

function rowsOf(tbl, depth = 0) {
  if (depth > MAX_XML_DEPTH) return [];
  const out = [];
  for (const c of tbl.children) {
    if (!isEl(c)) continue;
    if (c.name === 'w:tr') out.push(c);
    else if (['w:sdt', 'w:sdtContent', 'w:customXml', 'w:ins'].includes(c.name)) out.push(...rowsOf(c, depth + 1));
  }
  return out;
}
function cellsOf(tr, depth = 0) {
  if (depth > MAX_XML_DEPTH) return [];
  const out = [];
  for (const c of tr.children) {
    if (!isEl(c)) continue;
    if (c.name === 'w:tc') out.push(c);
    else if (['w:sdt', 'w:sdtContent', 'w:customXml', 'w:ins'].includes(c.name)) out.push(...cellsOf(c, depth + 1));
  }
  return out;
}

function table(tbl, ctx) {
  const inner = { ...ctx, inTable: true, pending: [], cellHl: false };
  const rows = rowsOf(tbl).map((tr) => {
    const cells = cellsOf(tr);
    return { tr, cells, fills: cells.map((tc) => coloredFill(val(kid(kid(tc, 'w:tcPr'), 'w:shd'), 'w:fill'))) };
  });
  // Cả hàng hoặc cả cột cùng tô nền (hàng tiêu đề, cột số câu) là trang trí; ô tô riêng mới là đánh dấu
  const colShaded = (ci) => rows.length > 1 && rows.every((r) => r.fills[ci]);
  const grid = [];
  for (const { tr, cells, fills } of rows) {
    const row = [];
    const before = Number(val(kid(kid(tr, 'w:trPr'), 'w:gridBefore')) || 0);
    for (let k = 0; k < before; k++) row.push('');
    const rowShaded = cells.length > 1 && fills.every(Boolean);
    cells.forEach((tc, ci) => {
      const tcPr = kid(tc, 'w:tcPr');
      const span = Math.max(1, Number(val(kid(tcPr, 'w:gridSpan')) || 1));
      const vm = kid(tcPr, 'w:vMerge');
      const cont = vm && (val(vm) || 'continue') !== 'restart';
      const cellHl = fills[ci] && !rowShaded && !colShaded(ci);
      const parts = cont ? [] : blocks(tc.children, { ...inner, pending: [], cellHl }).map((b) => b.text);
      row.push(parts.join('\n').replace(/\n/g, '<br>').replace(/\|/g, '\\|'));
      for (let k = 1; k < span; k++) row.push('');
    });
    if (row.some((x) => x.trim())) grid.push(row);
  }
  if (!grid.length) return '';
  const cols = Math.max(...grid.map((r) => r.length));
  if (ctx.inTable) return grid.map((r) => r.filter((x) => x.trim()).join(' · ')).join('<br>');
  // Bảng một ô (khung viền quanh chữ): in như đoạn văn thường
  if (grid.length === 1 && cols === 1) return grid[0][0].replace(/<br>/g, '\n').replace(/\\\|/g, '|');
  const line = (r) => `| ${Array.from({ length: cols }, (_, k) => r[k] || '').join(' | ')} |`;
  return [line(grid[0]), `| ${Array(cols).fill('---').join(' | ')} |`, ...grid.slice(1).map(line)].join('\n');
}

// ---------- Phần nhúng (w:altChunk) ----------
/** Chữ của một trang HTML: đoạn, dòng, ô bảng giữ ranh giới; bỏ thẻ, script, style. */
function htmlText(html) {
  return decode(html
    .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|table|ul|ol|blockquote)>/gi, '\n\n')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' '))
    .split('\n').map((l) => l.replace(/[ \t]+/g, ' ').replace(/\s*\|\s*$/, '').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim();
}

/** Phần HTML của tệp MHT (MIME, như html-docx-js ghi): giải mã quoted-printable hoặc base64. */
function mhtHtml(buf) {
  const s = buf.toString('latin1');
  const bm = s.match(/boundary="?([^";\r\n]+)"?/i);
  if (!bm) return buf.toString('utf8');
  for (const p of s.split(`--${bm[1]}`)) {
    const i = p.search(/\r?\n\r?\n/);
    if (i < 0) continue;
    const head = p.slice(0, i);
    if (!/content-type:\s*text\/html/i.test(head)) continue;
    const body = p.slice(i).replace(/^\r?\n\r?\n/, '');
    const enc = (head.match(/content-transfer-encoding:\s*([\w-]+)/i) || [])[1] || '';
    const cs = ((head.match(/charset="?([\w-]+)"?/i) || [])[1] || 'utf-8').toLowerCase();
    const bytes = /quoted-printable/i.test(enc)
      ? Buffer.from(body.replace(/=\r?\n/g, '').replace(/=([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1')
      : /base64/i.test(enc) ? Buffer.from(body.replace(/\s+/g, ''), 'base64') : Buffer.from(body, 'latin1');
    return bytes.toString(/^utf-?8$/.test(cs) ? 'utf8' : /^utf-?16/.test(cs) ? 'utf16le' : 'latin1');
  }
  return '';
}

/** w:altChunk: nội dung ở một phần khác của gói (HTML, MHT, chữ, docx); Word hiện bình thường. */
function altChunk(c, ctx) {
  const r = ctx.rels.get(c.attrs['r:id']);
  const data = r && !r.external ? ctx.files.get(r.target) : null;
  const name = r ? posix.basename(r.target) : '?';
  ctx.stats.embedded = true;
  let text = '';
  if (data) {
    const ext = posix.extname(r.target).toLowerCase();
    try {
      if (data.length > 4 && data.readUInt32LE(0) === 0x04034b50) {
        if ((ctx.depth || 0) >= MAX_ALTCHUNK_DEPTH) {
          ctx.stats.warnings.push(`Phần nhúng (altChunk) ${name} lồng quá sâu, đã bỏ qua`);
          text = '';
        } else text = docxToMarkdown(data, { _depth: (ctx.depth || 0) + 1 }).markdown;
      }
      else if (ext === '.mht' || ext === '.mhtml') text = htmlText(mhtHtml(data));
      else if (ext === '.htm' || ext === '.html' || ext === '.xhtml') text = htmlText(data.toString('utf8'));
      else if (ext === '.txt') text = data.toString('utf8');
    } catch { text = ''; }
  }
  if (!text.trim()) {
    ctx.stats.warnings.push(`Tài liệu có phần nhúng (altChunk) ${name} chưa đọc được: mở bằng Word, bấm Lưu (Save) rồi chạy read lại`);
    return [{ text: `[nội dung nhúng: ${name}, chưa đọc được]` }];
  }
  return text.split(/\n{2,}/).map((t) => t.trim()).filter(Boolean).map((t) => ({ text: t }));
}

function blocks(children, ctx, depth = 0) {
  if (depth > MAX_XML_DEPTH) return [];
  const out = [];
  const flush = () => { if (ctx.pending.length) { out.push(...ctx.pending); ctx.pending = []; } };
  for (const c of children) {
    if (!isEl(c)) continue;
    switch (c.name) {
      case 'w:p': {
        const b = paragraph(c, ctx);
        if (b) out.push(b);
        flush();
        break;
      }
      case 'w:tbl': {
        const t = table(c, ctx);
        if (t) out.push({ text: t });
        break;
      }
      case 'w:altChunk': out.push(...altChunk(c, ctx)); break;
      case 'w:sdt': out.push(...blocks((kid(c, 'w:sdtContent') || { children: [] }).children, ctx, depth + 1)); break;
      case 'w:customXml': case 'w:ins': case 'w:moveTo': out.push(...blocks(c.children, ctx, depth + 1)); break;
      case 'mc:AlternateContent': out.push(...blocks(chooseAlt(c).children, ctx, depth + 1)); break;
      default: break;
    }
  }
  flush();
  return out;
}

function join(list) {
  let s = '';
  list.forEach((b, k) => {
    if (k) s += b.list && b.list === list[k - 1].list ? '\n' : '\n\n'; // cùng một danh sách thì liền dòng
    s += b.text;
  });
  return s;
}

// ---------- Đầu/chân trang, chú thích, nhận xét ----------
const EXTRA_PARTS = [
  ['/header', 'Đầu trang', 'w:hdr'], ['/footer', 'Chân trang', 'w:ftr'],
  ['/footnotes', 'Chú thích', 'w:footnote'], ['/endnotes', 'Chú thích cuối', 'w:endnote'], ['/comments', 'Nhận xét', 'w:comment'],
];

/** Các phần ngoài thân bài, mỗi loại một mục "## (…)". Ngày buổi học hay nằm ở đầu trang; đáp án hay nằm ở nhận xét. */
function extras(ctx) {
  const out = [];
  for (const [suffix, label, tag] of EXTRA_PARTS) {
    const texts = [];
    const targets = new Set([...ctx.rels.values()].filter((r) => !r.external && r.type.endsWith(suffix)).map((r) => r.target));
    for (const t of targets) {
      const buf = ctx.files.get(t);
      if (!buf) continue;
      const sub = { ...ctx, rels: readRels(ctx.files, t), pending: [], inTable: false, cellHl: false };
      for (const n of findAll(parseXml(buf.toString('utf8')), tag)) {
        if (['separator', 'continuationSeparator', 'continuationNotice'].includes(n.attrs['w:type'])) continue;
        const body = join(blocks(n.children, sub)).trim();
        const item = tag === 'w:hdr' || tag === 'w:ftr' ? body : body && `[${label.toLowerCase()} ${n.attrs['w:id']}] ${body}`;
        if (item && !texts.includes(item)) texts.push(item); // đầu trang trang chẵn/lẻ/đầu thường giống nhau
      }
    }
    if (texts.length) out.push(`## (${label})\n\n${texts.join('\n\n')}`);
  }
  return out;
}

// Một màu chiếm từ tỉ lệ này số ký tự của tài liệu trở lên là màu chữ của tài liệu (trang trí), không phải dấu đáp án
const BODY_COLOR_SHARE = 0.6;

/** Tệp Word 97–2003 (.doc) hoặc .docx có mật khẩu đều là tệp OLE, không phải ZIP. */
export function isOle(buf) {
  return buf.length >= 8 && buf.readUInt32BE(0) === 0xd0cf11e0 && buf.readUInt32BE(4) === 0xa1b11ae1;
}

export function docxToMarkdown(buf, { mediaDir, hidden = false, _depth = 0 } = {}) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  if (isOle(buf)) {
    throw new Error('đây là tệp Office cũ (Word .doc, Excel .xls, PowerPoint .ppt) hoặc tệp có mật khẩu; '
      + 'mở bằng Office rồi "Lưu thành" .docx (Word) hoặc CSV UTF-8 (Excel), không đặt mật khẩu');
  }
  let files;
  try { files = readZip(buf); } catch (e) { throw new Error(`không phải tệp .docx hợp lệ (${e.message})`); }
  const pkg = readRels(files, '');
  const docPath = relByType(pkg, '/officeDocument') || 'word/document.xml';
  // Gói Office khác (Excel, PowerPoint) cũng là ZIP: báo rõ thay vì trả về "không có chữ"
  if (docPath.startsWith('xl/') || files.has('xl/workbook.xml')) {
    throw new Error('đây là tệp Excel (.xlsx), chưa hỗ trợ; mở bằng Excel rồi "Lưu thành" CSV UTF-8 (.csv), hoặc dán các cột vào chat');
  }
  if (docPath.startsWith('ppt/') || files.has('ppt/presentation.xml')) {
    throw new Error('đây là tệp PowerPoint (.pptx), chưa hỗ trợ; lưu thành PDF rồi đọc bằng công cụ Read, hoặc dán chữ vào chat');
  }
  if (!files.has(docPath)) throw new Error(`không phải tệp .docx hợp lệ (thiếu ${docPath})`);
  const rels = readRels(files, docPath);
  const styles = parseStyles(files.get(relByType(rels, '/styles') || 'word/styles.xml'));
  const numbering = parseNumbering(files.get(relByType(rels, '/numbering') || 'word/numbering.xml'));
  // numStyleLink không có abstractNum mang styleLink: theo numId ghi trong kiểu danh sách của styles.xml
  for (const [id, name] of numbering.links) {
    const st = styles.get(name) || [...styles.values()].find((s) => s.name === name);
    const n = st && st.numId != null && numbering.nums.get(st.numId);
    if (n && numbering.abs.get(n.abs) && !numbering.abs.get(id).size) numbering.abs.set(id, numbering.abs.get(n.abs));
  }
  const newCtx = (bodyColor = '') => ({
    files,
    mediaDir: mediaDir || '',
    rels,
    styles,
    numbering,
    counters: new Map(),
    media: new Map(), // đường dẫn trong gói → tên tệp
    pending: [],
    inTable: false,
    cellHl: false,
    leaderTabs: false,
    showHidden: !!hidden,
    depth: _depth,
    bodyColor, // màu chữ của cả tài liệu: không đánh dấu {màu …}
    // dùng chung cho mọi bản sao của ctx; chars, colorChars: số ký tự (không tính khoảng trắng), tổng và theo tên màu
    stats: { hidden: 0, colored: 0, chars: 0, colorChars: {}, embedded: false, warnings: [] },
  });
  const doc = parseXml(files.get(docPath).toString('utf8'));
  const body = findAll(doc, 'w:body')[0];
  if (!body) throw new Error(`không phải tài liệu Word (${docPath} không có w:body)`);
  const render = (c) => [join(blocks(body.children, c)), ...extras(c)].filter(Boolean).join('\n\n').normalize('NFC');
  let ctx = newCtx();
  let markdown = render(ctx);
  // Một màu phủ phần lớn chữ (giáo viên gõ cả tài liệu bằng chữ xanh đậm) là màu chữ, không phải dấu đáp án:
  // đọc lại, không đánh dấu màu đó, để {màu …} chỉ còn ở chữ khác màu với phần còn lại
  const [main, n] = Object.entries(ctx.stats.colorChars).sort((a, b) => b[1] - a[1])[0] || [];
  if (main && n >= BODY_COLOR_SHARE * ctx.stats.chars) {
    ctx = newCtx(main);
    markdown = render(ctx);
    ctx.stats.warnings.push(`Phần lớn chữ của tài liệu (${Math.round((100 * n) / ctx.stats.chars)}%) có màu ${main}: coi là màu chữ thường, không đánh dấu {màu ${main}: …}`);
  }
  if (ctx.stats.colored) {
    ctx.stats.warnings.push(`Tài liệu có ${ctx.stats.colored} đoạn chữ màu ({màu …: …}): có thể là đáp án; chỉ coi là đáp án khi đánh dấu rõ và nhất quán. `
      + 'Bỏ dấu {màu …: } trước khi chép chữ vào nội dung (lệnh vocab, answers tự bỏ)');
  }

  const media = [...ctx.media.values()];
  if (mediaDir && media.length) {
    const mediaRoot = path.resolve(mediaDir);
    fs.mkdirSync(mediaRoot, { recursive: true });
    for (const [part, name] of ctx.media) {
      const data = files.get(part);
      const dest = path.resolve(mediaRoot, name);
      if (!dest.startsWith(mediaRoot + path.sep)) continue;
      // flag 'wx': không bao giờ ghi đè; tệp đã có ở đây thì mediaName đã xác nhận giống hệt từng byte
      if (data && !fs.existsSync(dest)) fs.writeFileSync(dest, data, { flag: 'wx' });
    }
  }
  return { markdown: markdown ? markdown + '\n' : '', media, warnings: ctx.stats.warnings, hidden: ctx.stats.hidden, embedded: ctx.stats.embedded };
}
