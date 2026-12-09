/**
 * Chọn ảnh sát nghĩa và an toàn cho thẻ từ (ADR-004, quyết định 3). Hàm thuần, không gọi mạng (test được).
 *
 * 1. Khái niệm: tìm từ tiếng Anh VÀ nghĩa tiếng Việt trên Wikidata; mục có nhãn/bí danh tiếng Việt khớp nghĩa của giáo viên
 *    là khái niệm đúng ("crane" + "cần cẩu" → cần trục Q178692, không phải con sếu). Không khớp nghĩa: không đoán khái niệm.
 * 2. Ứng viên: ảnh đại diện của khái niệm (P18, do cộng đồng chọn) trước, rồi kết quả tìm trên Commons, Openverse.
 * 3. An toàn: bỏ ảnh có tiêu đề/chuyên mục gợi nội dung người lớn, bạo lực; trừ điểm logo, bản đồ, sơ đồ, ảnh chụp màn hình…
 * 4. Tệp: chỉ JPEG, PNG; kiểm tra cấu trúc từng khối và xoá siêu dữ liệu (EXIF có GPS, XMP, chú thích) trước khi lưu.
 */
import zlib from 'node:zlib';

// ---------- So khớp nghĩa tiếng Việt ----------
/** Bỏ dấu, đ → d, chữ thường, gộp khoảng trắng. */
export function foldVi(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
const TONES = /[̣̀́̃̉]/g; // huyền, sắc, ngã, hỏi, nặng
/**
 * Chuẩn hoá tiếng Việt để so nghĩa: chữ thường, GIỮ dấu (biển ≠ biên, lại ≠ lai) nhưng đưa dấu thanh về cuối âm tiết
 * để "hoá" = "hóa", "thuý" = "thúy"; bỏ ký tự không phải chữ/số.
 */
export function normVi(s) {
  return String(s || '').normalize('NFD').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
    .split(/\s+/).map((syl) => {
      const tones = (syl.match(TONES) || []).join('');
      return syl.replace(TONES, '') + tones;
    }).join(' ');
}
/** Các nghĩa trong ô "meaning": "(n) hoá đơn; phiếu tính tiền" → ["hoá đơn", "phiếu tính tiền"] (đã chuẩn hoá). */
export function meaningParts(meaning) {
  return String(meaning || '').replace(/\([^)]*\)/g, ' ').split(/[,;/|]|\bhoặc\b|\bhay\b/).map(normVi).filter((s) => s.length >= 2);
}
const wordsOf = (s) => s.split(' ').filter(Boolean);
/** a chứa b theo nguyên âm tiết ("thang may" chứa "thang", "may"); b phải có ≥ 2 âm tiết để tránh khớp nhầm chữ ngắn. */
function containsPhrase(a, b) {
  const A = wordsOf(a), B = wordsOf(b);
  if (B.length < 2 || B.length > A.length) return false;
  for (let i = 0; i + B.length <= A.length; i++) if (B.every((w, k) => A[i + k] === w)) return true;
  return false;
}
/** Mức khớp giữa tên tiếng Việt của khái niệm và nghĩa: 'exact' | 'phrase' | ''. */
export function viMatch(names, meaning) {
  const parts = meaningParts(meaning);
  const ns = names.map(normVi).filter(Boolean);
  // "cái thang" ↔ "thang": bỏ một loại từ đứng đầu khi so đúng hệt
  const CLS = new Set(['cái', 'con', 'chiếc', 'quả', 'cây', 'tờ', 'bộ'].map(normVi));
  const strip = (s) => { const w = s.split(' '); return w.length > 1 && CLS.has(w[0]) ? w.slice(1).join(' ') : s; };
  if (parts.some((p) => ns.some((n) => n === p || strip(n) === strip(p)))) return 'exact';
  if (parts.some((p) => ns.some((n) => containsPhrase(n, p) || containsPhrase(p, n)))) return 'phrase';
  return '';
}

// ---------- Khái niệm Wikidata ----------
/** Mô tả cho thấy không phải danh từ chung (tên chi sinh vật, người, tác phẩm, trang định hướng): trừ điểm mạnh. */
const NOT_COMMON = /\b(genus|species|family name|given name|surname|album|single|song|film|television|tv series|novel|band|musician|singer|footballer|politician|disambiguation|wikimedia|village|commune|municipality|river in|mountain in|asteroid|company|brand|software|video game|episode)\b/i;

/**
 * Chọn khái niệm từ kết quả tìm tiếng Anh (enIds), tiếng Việt (viIds) và thực thể (entities: Map id → { en, vi, enAliases,
 * viAliases, desc, p18 }). Trả { id, en, vi, desc, p18, confidence: 'cao'|'vua', score, why } hoặc null.
 */
export function resolveConcept({ word, meaning }, enIds, viIds, entities) {
  const w = String(word || '').toLowerCase().trim();
  let best = null;
  for (const id of new Set([...enIds, ...viIds])) {
    const e = entities.get(id);
    if (!e) continue;
    const vm = viMatch([e.vi, ...(e.viAliases || [])], meaning);
    if (!vm) continue; // không khớp nghĩa của giáo viên: không nhận (tránh "podium" → chi côn trùng)
    const enExact = [e.en, ...(e.enAliases || [])].some((n) => String(n || '').toLowerCase() === w);
    // Khớp một phần ("băng chuyền" ⊂ "băng chuyền giỏ hàng") chỉ nhận khi tên tiếng Anh cũng đúng từ này
    if (vm === 'phrase' && !enExact) continue;
    const both = enIds.includes(id) && viIds.includes(id);
    let score = (vm === 'exact' ? 5 : 3) + (enExact ? 3 : 0) + (both ? 2 : 0) + (e.p18 ? 1 : 0) - Math.max(0, enIds.indexOf(id)) * 0.2;
    if (NOT_COMMON.test(e.desc || '')) score -= 6;
    const why = [`nghĩa "${vm === 'exact' ? 'khớp' : 'gần'}" (${e.vi})`, enExact ? `tên tiếng Anh "${e.en}"` : '', both ? 'có ở cả hai lượt tìm' : ''].filter(Boolean).join(', ');
    if (!best || score > best.score) best = { id, en: e.en, vi: e.vi, desc: e.desc || '', p18: e.p18 || '', score, why, vm, enExact, both };
  }
  if (!best || best.score < 4) return null;
  best.confidence = best.vm === 'exact' && (best.enExact || best.both) ? 'cao' : 'vua';
  return best;
}

// ---------- An toàn và chất lượng ----------
const UNSAFE = /\b(nude|nudes|nudity|naked|topless|erotic|erotica|porn|pornograph\w*|sex|sexual|genital\w*|penis|vagina|vulva|nipples?|lingerie|fetish|bdsm|gore|corpses?|dead bod(y|ies)|cadavers?|autops(y|ies)|murder\w*|execution|beheading|hanged|lynching|torture|suicide|self-harm|massacre|war crimes?|atrocit(y|ies)|bloody|injur(y|ies)|wounds?)\b/i;
const WEAK = [
  [/\b(logo|logos|wordmark|trademark)\b/i, 'logo'], [/\b(flag|flags|coat of arms|emblem|seal)\b/i, 'cờ/huy hiệu'],
  [/\b(map|maps|locator|location map)\b/i, 'bản đồ'], [/\b(diagram|chart|graph|schematic|infographic|plan)\b/i, 'sơ đồ'],
  [/\b(screenshot|screen shot|ui)\b/i, 'ảnh chụp màn hình'], [/\b(signature|autograph)\b/i, 'chữ ký'], [/\b(icon|pictogram|symbol|clip ?art)\b/i, 'biểu tượng'],
  [/\b(poster|banner|advertisement)\b/i, 'áp phích'], [/\b(stamp|postage|coin|banknote)\b/i, 'tem/tiền'],
];
/** Lý do không an toàn (tiêu đề, chuyên mục, mô tả) hoặc ''. */
export function unsafeReason(info) {
  const text = [info.title, ...(info.categories || []), info.description || ''].join(' | ').replace(/[_-]/g, ' ');
  const m = text.match(UNSAFE);
  return m ? `có dấu hiệu nội dung không phù hợp ("${m[0]}")` : '';
}

/** Điểm của một ứng viên (cao hơn là tốt hơn) kèm lý do. */
export function scoreCandidate(c, { concept = null, word = '' } = {}) {
  const why = [];
  let s = 0;
  if (c.fromP18) { s += 6; why.push('ảnh đại diện của khái niệm'); }
  if (c.depicts) { s += 3; why.push('ghi là mô tả khái niệm'); }
  if (c.source === 'commons') s += 1;
  const t = `${c.title} ${(c.categories || []).join(' ')}`.toLowerCase();
  if (word && t.includes(String(word).toLowerCase())) { s += 1; why.push('tên có từ này'); }
  for (const [re, label] of WEAK) if (re.test(`${c.title} ${(c.categories || []).slice(0, 12).join(' ')}`)) { s -= 3; why.push(`giống ${label}`); }
  if (c.width && c.height) {
    const r = c.width / c.height;
    if (r < 0.5 || r > 2.2) { s -= 2; why.push('khung quá dài hoặc quá cao'); }
    if (Math.max(c.width, c.height) < 400) { s -= 2; why.push('ảnh gốc nhỏ'); }
  }
  if (/\.(svg|tiff?|gif|webp)$/i.test(c.title || '')) { s -= 1; }
  if (concept && c.fromP18 && concept.confidence === 'cao') s += 2;
  return { score: s, why };
}

/**
 * Xếp hạng ứng viên (đã có license.ok) của một từ: bỏ ảnh không an toàn, bỏ trùng, cao điểm trước.
 * Trả { ranked, unsafe } (unsafe: số ảnh bị loại vì nội dung).
 */
export function rankCandidates(list, { concept = null, word = '' } = {}) {
  const seen = new Set(), ranked = [];
  let unsafe = 0;
  for (const c of list) {
    if (!c || !c.license || !c.license.ok) continue;
    const key = String(c.pick || c.title).toLowerCase();
    if (seen.has(key)) { const old = ranked.find((x) => String(x.pick || x.title).toLowerCase() === key); if (old && c.fromP18) old.fromP18 = true; continue; }
    seen.add(key);
    if (unsafeReason(c)) { unsafe++; continue; }
    ranked.push({ ...c });
  }
  for (const c of ranked) Object.assign(c, scoreCandidate(c, { concept, word }));
  ranked.sort((a, b) => b.score - a.score);
  return { ranked, unsafe };
}

/** Được tự chọn không cần người xem: khái niệm chắc chắn, ứng viên đầu là ảnh đại diện của nó và không bị trừ điểm. */
export function autoChoice(concept, ranked) {
  const top = ranked[0];
  if (!concept || concept.confidence !== 'cao' || !top || !top.fromP18) return null;
  if (top.why.some((w) => /^giống|khung|nhỏ/.test(w))) return null;
  return top;
}

// ---------- Lọc từ quá trừu tượng / khó minh hoạ (không ép gán ảnh gây sai ngữ cảnh) ----------
const ABSTRACT_WORDS = new Set([
  'however', 'therefore', 'moreover', 'nevertheless', 'nonetheless', 'although', 'though', 'whereas', 'meanwhile',
  'subsequently', 'consequently', 'furthermore', 'accordingly', 'regardless', 'presumably', 'approximately', 'merely',
  'mandatory', 'tentative', 'eligible', 'eligibility', 'compliance', 'reimburse', 'reimbursement', 'implement',
  'implementation', 'facilitate', 'allocate', 'allocation', 'feasible', 'feasibility', 'substantial', 'significantly',
  'preliminary', 'comprehensive', 'consecutive', 'prospective', 'discrepancy', 'redundancy', 'efficiency', 'effective',
  'efficient', 'adequate', 'appropriate', 'applicable', 'compatible', 'consistent', 'criteria', 'criterion', 'deadline',
  'exception', 'exemption', 'incentive', 'initiative', 'integrity', 'liability', 'obligation', 'objective', 'outcome',
  'policy', 'priority', 'procedure', 'proficiency', 'proposal', 'provision', 'qualification', 'regulation', 'requirement',
  'revenue', 'strategy', 'subsidiary', 'warranty', 'prior', 'despite', 'unless', 'until', 'whether', 'within', 'without',
]);
const CONCRETE_LY = new Set(['alley', 'assembly', 'belly', 'butterfly', 'chilly', 'family', 'fly', 'jelly', 'lily', 'pulley', 'rally', 'tally', 'trolley', 'valley']);
const ABSTRACT_SUFFIX_RE = /(?:tion|sion|ment|ness|ity|ance|ence|ship|ism|ology|ivity|ability|ibility)$/;
const ABSTRACT_VI_RE = /^(?:sự |việc |tính |độ |mức độ |khả năng |trạng thái |một cách |tuy nhiên|do đó|mặc dù|mặt khác|bất kể|xấp xỉ|bắt buộc|tạm thời|đáng kể|hợp lệ|tuân thủ|hoàn trả|triển khai|tạo điều kiện|phân bổ)/i;

/**
 * Đánh giá nhanh một từ có phù hợp gắn ảnh minh hoạ không (hàm thuần, 0 gọi mạng).
 * Từ chức năng (trạng từ, liên từ, giới từ) hoặc khái niệm trừu tượng cao không nên ép tìm ảnh minh hoạ vì dễ gây hiểu sai.
 * → { visualizable: boolean, reason: string }
 */
export function assessVisualizability({ word = '', meaning = '', pos = '' } = {}) {
  const w = String(word || '').normalize('NFC').trim().toLowerCase();
  const m = String(meaning || '').normalize('NFC').trim();
  const p = String(pos || '').trim().toLowerCase();
  if (!w) return { visualizable: false, reason: 'Chưa có từ tiếng Anh để tìm ảnh.' };
  if (p === 'adv' || p === 'conj' || p === 'prep') {
    return { visualizable: false, reason: 'Từ loại trạng từ / liên từ / giới từ mang tính ngữ pháp — không cần gắn ảnh (học qua câu ví dụ hiệu quả hơn).' };
  }
  if (ABSTRACT_WORDS.has(w)) {
    return { visualizable: false, reason: `“${word}” là khái niệm trừu tượng / công sở khó minh hoạ chính xác bằng ảnh — không cần gắn ảnh.` };
  }
  if (!w.includes(' ') && w.length > 5 && w.endsWith('ly') && !CONCRETE_LY.has(w) && p !== 'n') {
    return { visualizable: false, reason: `“${word}” là trạng từ chỉ cách thức/mức độ — học qua câu ví dụ thực tế sẽ rõ nghĩa hơn ảnh.` };
  }
  if (m && ABSTRACT_VI_RE.test(m) && (p !== 'n' || ABSTRACT_SUFFIX_RE.test(w))) {
    return { visualizable: false, reason: `Nghĩa “${m}” mang tính trừu tượng — không cần ép gắn ảnh minh hoạ.` };
  }
  return { visualizable: true, reason: '' };
}

// ---------- Làm sạch tệp ảnh ----------
/**
 * JPEG: kiểm tra từng đoạn tới SOS, bỏ APP1…APP15 (EXIF có GPS, XMP, …) và COM; giữ APP0 (JFIF) và phần ảnh.
 * PNG: kiểm tra chữ ký, CRC từng khối; bỏ tEXt, zTXt, iTXt, eXIf, tIME. Loại khác → ném lỗi (không nhận).
 * Trả { buf, kind, removed: ['EXIF', …] }.
 */
export function cleanImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 32) throw new Error('tệp ảnh rỗng hoặc quá ngắn');
  if (buf[0] === 0xff && buf[1] === 0xd8) return cleanJpeg(buf);
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return cleanPng(buf);
  throw new Error('chỉ nhận ảnh JPEG hoặc PNG');
}

const APP_NAME = (b) => {
  const id = b.toString('latin1', 0, 12);
  if (id.startsWith('Exif')) return 'EXIF';
  if (id.startsWith('http://ns.adobe.com/xap') || id.startsWith('http://ns.adobe')) return 'XMP';
  if (id.startsWith('ICC_PROFILE')) return 'ICC';
  if (id.startsWith('Photoshop')) return 'IPTC';
  return 'APP';
};

function cleanJpeg(buf) {
  const out = [buf.subarray(0, 2)], removed = [];
  let p = 2, sos = false;
  while (p < buf.length) {
    if (buf[p] !== 0xff) throw new Error('JPEG hỏng: sai vị trí đoạn');
    while (buf[p] === 0xff) p++; // byte đệm
    const m = buf[p++];
    if (m === 0xd9) { out.push(Buffer.from([0xff, 0xd9])); break; }
    if (m >= 0xd0 && m <= 0xd7) throw new Error('JPEG hỏng: RST ngoài dữ liệu ảnh');
    if (p + 2 > buf.length) throw new Error('JPEG hỏng: thiếu độ dài đoạn');
    const len = buf.readUInt16BE(p);
    if (len < 2 || p + len > buf.length) throw new Error('JPEG hỏng: độ dài đoạn vượt tệp');
    const body = buf.subarray(p + 2, p + len);
    const isApp = m >= 0xe1 && m <= 0xef, isCom = m === 0xfe;
    // Giữ hồ sơ màu ICC (APP2 "ICC_PROFILE") để màu đúng; bỏ mọi APPn khác và chú thích
    if ((isApp && !(m === 0xe2 && APP_NAME(body) === 'ICC')) || isCom) removed.push(isCom ? 'chú thích' : APP_NAME(body));
    else out.push(Buffer.from([0xff, m]), buf.subarray(p, p + len));
    p += len;
    if (m === 0xda) { // SOS: phần dữ liệu ảnh nén tới EOI
      const eoi = buf.lastIndexOf(Buffer.from([0xff, 0xd9]));
      if (eoi < p) throw new Error('JPEG hỏng: thiếu điểm kết thúc');
      out.push(buf.subarray(p, eoi + 2));
      sos = true;
      break;
    }
  }
  if (!sos) throw new Error('JPEG hỏng: không có dữ liệu ảnh');
  return { buf: Buffer.concat(out), kind: 'jpg', removed: [...new Set(removed)] };
}

const PNG_DROP = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);
function cleanPng(buf) {
  const out = [buf.subarray(0, 8)], removed = [];
  let p = 8, end = false, ihdr = false;
  while (p + 12 <= buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString('latin1', p + 4, p + 8);
    if (!/^[A-Za-z]{4}$/.test(type) || p + 12 + len > buf.length) throw new Error('PNG hỏng: khối sai');
    const crc = buf.readUInt32BE(p + 8 + len);
    const chunk = buf.subarray(p + 4, p + 8 + len);
    const calc = typeof zlib.crc32 === 'function' ? zlib.crc32(chunk) >>> 0 : crc;
    if (calc !== crc) throw new Error(`PNG hỏng: sai CRC khối ${type}`);
    if (!out.length || (p === 8 && type !== 'IHDR')) throw new Error('PNG hỏng: thiếu IHDR');
    if (type === 'IHDR') ihdr = true;
    if (PNG_DROP.has(type)) removed.push(type === 'eXIf' ? 'EXIF' : type);
    else out.push(buf.subarray(p, p + 12 + len));
    p += 12 + len;
    if (type === 'IEND') { end = true; break; }
  }
  if (!ihdr || !end) throw new Error('PNG hỏng: thiếu IHDR hoặc IEND');
  return { buf: Buffer.concat(out), kind: 'png', removed: [...new Set(removed)] };
}
