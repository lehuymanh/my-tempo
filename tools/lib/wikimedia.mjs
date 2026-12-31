/**
 * Client HTTP HTTPS duy nhất cho Wiktionary, Wikimedia Commons, Openverse, Wikidata, Datamuse (không thư viện ngoài).
 * Giới hạn ≥ 6s/yêu cầu (ALLOWED_HOSTS, cả redirect), User-Agent chung không chứa dữ liệu cá nhân, chỉ nhận PD/CC0/CC BY(-SA).
 */

export const USER_AGENT = 'NhipToeic/1.0 (cong cu hoc ca nhan)';
/** Khoảng cách tối thiểu giữa hai yêu cầu: 6 giây = tối đa 10 yêu cầu mỗi phút. */
export const MIN_INTERVAL_MS = 6000;
export const ALLOWED_HOSTS = ['en.wiktionary.org', 'commons.wikimedia.org', 'upload.wikimedia.org', 'api.openverse.org', 'www.wikidata.org', 'vi.wiktionary.org', 'api.datamuse.com'];
export const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
export const WIKTIONARY_API = 'https://en.wiktionary.org/w/api.php';
export const VI_WIKTIONARY_API = 'https://vi.wiktionary.org/w/api.php';
export const DATAMUSE_API = 'https://api.datamuse.com/words';
/**
 * Tên tham số truy vấn mang khoá API của Datamuse. Từ 1/2/2027 Datamuse bắt buộc khoá trong mọi yêu cầu (trước đó không cần,
 * tối đa 100.000 yêu cầu/ngày). Tên này CHƯA kiểm chứng được với tài liệu Datamuse (www.datamuse.com bị chặn khỏi môi trường
 * dựng): đối chiếu https://www.datamuse.com/api/ khi tạo khoá; sai thì sửa đúng hằng số này, hoặc người học ghi "tên=khoá" trong
 * du-lieu/.datamuse-key (tools/lib/dict-online.mjs readDatamuseKey). Khoá chỉ đi trong tham số truy vấn tới api.datamuse.com.
 */
export const DATAMUSE_KEY_PARAM = 'k';
export const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
export const OPENVERSE_API = 'https://api.openverse.org/v1/images/';
/** Số tiêu đề tối đa mỗi yêu cầu API (giới hạn của MediaWiki cho người dùng thường). */
export const BATCH = 50;
/** Cỡ ảnh thu nhỏ chuẩn của Commons (cỡ khác, vd. 320, bị trả HTTP 400). */
export const THUMB_WIDTH = 330;
export const OPENVERSE_LICENSES = ['cc0', 'pdm', 'by', 'by-sa'];

// ===== Header của mọi yêu cầu: BẮT ĐẦU =====
// Chỉ hằng số. Không đọc biến môi trường, tên máy, tên người dùng; không có email, không có tên người.
export function requestHeaders(binary = false) {
  return { 'User-Agent': USER_AGENT, Accept: binary ? '*/*' : 'application/json' };
}
// ===== Header của mọi yêu cầu: KẾT THÚC =====

/** Lỗi mạng hoặc máy chủ. code: network | rate | http | size | api | url. */
export class NetError extends Error {
  constructor(message, { code = 'network', status = 0 } = {}) {
    super(message);
    this.name = 'NetError';
    this.code = code;
    this.status = status;
  }
}

/** Retry-After (số giây hoặc ngày HTTP) → mili giây; không đọc được thì null. */
export function retryAfterMs(value, nowMs) {
  if (value == null) return null;
  const s = String(value).trim();
  if (/^\d+$/.test(s)) return Number(s) * 1000;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : Math.max(0, t - nowMs);
}

const hostOf = (url) => { try { return new URL(url).host; } catch { return String(url); } };

/** Chỉ https tới danh sách máy chủ cho phép (mặc định ALLOWED_HOSTS), không có tên/mật khẩu hay cổng lạ trong URL. */
function checkUrl(url, hosts = ALLOWED_HOSTS) {
  let u;
  try { u = new URL(url); } catch { throw new NetError(`URL không hợp lệ: ${String(url).split('?')[0]}`, { code: 'url' }); } // không in phần truy vấn (có thể mang khoá API)
  if (u.protocol !== 'https:' || !hosts.includes(u.hostname) || u.username || u.password || u.port) {
    throw new NetError(`không gọi ${u.protocol}//${u.host}: chỉ gọi https tới ${hosts.join(', ')}`, { code: 'url' });
  }
  return u;
}

async function discard(res) {
  try { await res.body?.cancel(); } catch { /* bỏ qua */ }
}

/**
 * Máy khách HTTP có giới hạn tốc độ. fetch, now, sleep tiêm được (test: fetch giả, đồng hồ giả).
 * lastAt: thời điểm (ms, theo now) của yêu cầu cuối ở lần chạy trước, để lần chạy sau vẫn giữ khoảng cách.
 * hosts: danh sách máy chủ riêng thay cho ALLOWED_HOSTS (tools/dict-build.mjs tải nguồn từ điển; vẫn cùng header,
 * cùng giới hạn tốc độ, cùng kiểm tra chuyển hướng).
 * getJSON(url) → đối tượng; getBinary(url, { maxBytes }) → Buffer. Ném NetError khi không được.
 */
export function createClient({
  fetch = globalThis.fetch, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  minIntervalMs = MIN_INTERVAL_MS, maxRetries = 2, maxWaitMs = 120000, timeoutMs = 30000, lastAt = null, hosts = ALLOWED_HOSTS,
} = {}) {
  if (typeof fetch !== 'function') throw new Error('không có hàm fetch (cần Node ≥ 18)');
  let nextAt = Number.isFinite(lastAt) ? lastAt + minIntervalMs : -Infinity;
  const stats = { requests: 0, waitedMs: 0, lastAt: Number.isFinite(lastAt) ? lastAt : null };
  const pause = async (ms) => {
    if (ms > 0) { stats.waitedMs += ms; await sleep(ms); }
  };

  async function send(url, binary) {
    const u = checkUrl(url, hosts);
    await pause(nextAt - now());
    const at = now();
    nextAt = at + minIntervalMs;
    stats.requests++;
    stats.lastAt = at;
    try {
      const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined;
      return await fetch(u.href, { method: 'GET', headers: requestHeaders(binary), redirect: 'manual', signal });
    } catch (e) {
      // Thông báo lỗi của fetch có thể chứa cả URL: bỏ phần truy vấn (có thể mang khoá API) trước khi đưa vào lời nhắn
      let why = String((e && e.cause && e.cause.code) || (e && e.name === 'TimeoutError' ? 'hết giờ' : e && e.message) || 'lỗi mạng');
      if (u.search) why = why.split(u.href).join(u.origin + u.pathname).split(u.search).join('');
      throw new NetError(`không kết nối được ${u.host} (${why})`, { code: 'network' });
    }
  }

  async function request(url, { binary = false, maxBytes = 16 * 1024 * 1024 } = {}) {
    let target = url;
    for (let tries = 0, hops = 0; ;) {
      const res = await send(target, binary);
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers.get('location');
        await discard(res);
        if (!loc || ++hops > 3) throw new NetError(`${hostOf(target)} chuyển hướng không hợp lệ`, { code: 'http', status: res.status });
        try {
          target = new URL(loc, target).href; // send() kiểm tra lại máy chủ đích
        } catch {
          throw new NetError(`${hostOf(target)} chuyển hướng không hợp lệ`, { code: 'http', status: res.status });
        }
        continue;
      }
      if (res.status === 429 || res.status === 503) {
        const ra = retryAfterMs(res.headers.get('retry-after'), now());
        await discard(res);
        if (tries >= maxRetries) {
          throw new NetError(`${hostOf(target)} trả HTTP ${res.status} (quá tải hoặc quá nhiều yêu cầu) ${tries + 1} lần: dừng, chạy lại sau ít phút`, { code: 'rate', status: res.status });
        }
        const wait = ra ?? minIntervalMs * 2 ** (tries + 1);
        if (wait > maxWaitMs) {
          throw new NetError(`${hostOf(target)} yêu cầu chờ ${Math.ceil(wait / 1000)} giây (Retry-After): dừng, chạy lại sau`, { code: 'rate', status: res.status });
        }
        tries++;
        nextAt = Math.max(nextAt, now() + wait); // theo Retry-After, và vẫn ≥ 6 giây sau yêu cầu vừa rồi
        continue;
      }
      if (res.status !== 200) {
        await discard(res);
        throw new NetError(`${hostOf(target)} trả HTTP ${res.status}`, { code: 'http', status: res.status });
      }
      const len = Number(res.headers.get('content-length'));
      if (len > maxBytes) {
        await discard(res);
        throw new NetError(`tệp quá lớn (${len} byte, tối đa ${maxBytes})`, { code: 'size', status: 200 });
      }
      let buf;
      try { buf = Buffer.from(await res.arrayBuffer()); } catch { throw new NetError(`mất kết nối khi tải từ ${hostOf(target)}`, { code: 'network' }); }
      if (buf.length > maxBytes) throw new NetError(`tệp quá lớn (${buf.length} byte, tối đa ${maxBytes})`, { code: 'size', status: 200 });
      if (binary) return buf;
      let json;
      try { json = JSON.parse(buf.toString('utf8')); } catch { throw new NetError(`${hostOf(target)} trả dữ liệu không phải JSON`, { code: 'api' }); }
      if (json && json.error) {
        throw new NetError(`${hostOf(target)} báo lỗi: ${`${json.error.code || ''} ${json.error.info || ''}`.trim()}`, { code: 'api' });
      }
      return json;
    }
  }

  return {
    getJSON: (url) => request(url),
    getBinary: (url, { maxBytes } = {}) => request(url, { binary: true, maxBytes }),
    stats,
  };
}

// ---------- Chữ từ HTML, giấy phép ----------
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Chữ thường từ HTML của extmetadata (Artist, Credit): bỏ thẻ, giải mã thực thể, gộp khoảng trắng. */
export function plainText(html) {
  const strip = (s) => s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '');
  const decoded = strip(String(html ?? '')).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
    const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    try { return String.fromCodePoint(n); } catch { return ' '; }
  });
  // Lần nữa sau khi giải mã (thẻ viết dạng &lt;b&gt;), rồi bỏ ký tự điều khiển
  return strip(decoded).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
}

const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** "cc-by-sa-3.0" → "CC BY-SA 3.0"; "cc0" → "CC0"; "pd" → "Public domain". */
function shortFromCode(code) {
  const c = String(code || '').toLowerCase().trim();
  if (!c) return '';
  if (c === 'cc0' || c === 'cc-zero') return 'CC0';
  if (/^pd\b/.test(c)) return 'Public domain';
  const m = c.match(/^cc-(by(?:-sa)?)-([\d.]+)/);
  return m ? `CC ${m[1].toUpperCase()} ${m[2]}` : c;
}

/**
 * Giấy phép từ extmetadata (LicenseShortName, License, LicenseUrl, NonFree): nhận PD, CC0, CC BY, CC BY-SA (mọi phiên
 * bản, kể cả bản chuyển đổi theo nước); từ chối NC, ND, GFDL riêng, FAL, tệp không tự do và mọi giấy phép khác.
 */
export function licenseInfo({ short = '', code = '', url = '', nonFree = '' } = {}) {
  const shortName = String(short || '').trim() || shortFromCode(code);
  const s = ` ${`${code} ${short}`.toLowerCase().replace(/_/g, '-')} `;
  const res = (ok, why = '') => ({ ok, short: shortName || 'không rõ', url: String(url || ''), why });
  if (/^(true|1|yes)$/i.test(String(nonFree).trim())) return res(false, 'tệp không tự do');
  if (/(^|[\s-])(nc|nd)([\s-]|$)|noncommercial|non-commercial|noderiv|no-deriv/.test(s)) return res(false, 'giấy phép có điều kiện NC hoặc ND');
  if (/(^|[\s-])(cc0|cc-zero|pd|pdm)([\s.-]|$)|public domain/.test(s)) return res(true);
  if (/cc[\s-]by([\s-]sa)?([\s.-]|$)/.test(s)) return res(true);
  return res(false, 'không thuộc PD, CC0, CC BY, CC BY-SA');
}

// ---------- Tiêu đề tệp Commons ----------
const absUrl = (u) => (typeof u === 'string' && u.startsWith('//') ? `https:${u}` : typeof u === 'string' ? u : '');

/** "https://commons.wikimedia.org/wiki/File:A_b.jpg" → "File:A b.jpg"; URL khác → ''. */
export function commonsTitleFromUrl(u) {
  const m = String(u || '').match(/^https?:\/\/commons\.(?:m\.)?wikimedia\.org\/wiki\/(File:[^?#]+)$/i);
  if (!m) return '';
  try { return decodeURIComponent(m[1]).replace(/_/g, ' '); } catch { return ''; }
}

/** Tiêu đề tệp Commons chuẩn "File:X.ext" từ "File:X.ext", "Image:X.ext", "X.ext" hoặc URL trang tệp; không hợp lệ → ''. */
export function fileTitle(input) {
  let s = String(input || '').trim();
  s = commonsTitleFromUrl(s) || s;
  s = s.replace(/_/g, ' ').replace(/^(?:file|image)\s*:\s*/i, '').trim();
  if (!s || /[#<>[\]|{}\n\r\t]/.test(s) || !/\.[a-z0-9]{2,5}$/i.test(s)) return '';
  return `File:${s[0].toUpperCase()}${s.slice(1)}`;
}

// ---------- Wiktionary: mẫu {{audio|en|…}} ----------
/** Nội dung các mẫu {{…}} (mọi độ sâu), không gồm dấu ngoặc. */
function templates(text) {
  const out = [], stack = [];
  for (let i = 0; i < text.length - 1; i++) {
    if (text[i] === '{' && text[i + 1] === '{') { stack.push(i + 2); i++; } else if (text[i] === '}' && text[i + 1] === '}' && stack.length) {
      out.push(text.slice(stack.pop(), i));
      i++;
    }
  }
  return out;
}

/** Tách tham số theo "|" ở mức ngoài cùng (bỏ qua "|" trong {{…}} và [[…]]). */
function splitParams(body) {
  const parts = [];
  let cur = '', depth = 0, link = 0;
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2);
    if (two === '{{' || two === '[[' || ((two === '}}' && depth) || (two === ']]' && link))) {
      if (two === '{{') depth++; else if (two === '[[') link++; else if (two === '}}') depth--; else link--;
      cur += two;
      i++;
    } else if (body[i] === '|' && !depth && !link) {
      parts.push(cur);
      cur = '';
    } else cur += body[i];
  }
  parts.push(cur);
  return parts;
}

/** Chữ của nhãn wikitext: [[w:General American|GA]] → GA; {{lb|en|US}} → US (bỏ tên mẫu và mã ngôn ngữ); bỏ '' '''. */
const stripWiki = (s) => String(s || '')
  .replace(/\{\{([^{}]*)\}\}/g, (m, body) => ` ${body.split('|').slice(1).filter((x) => !/^\s*en\s*$/i.test(x) && !x.includes('=')).join(' ')} `)
  .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').replace(/'{2,}/g, '');
const AUDIO_TEMPLATES = new Set(['audio', 'audio-ipa', 'audio-pron']);
const AUDIO_FILE = /\.(ogg|oga|opus|wav|mp3|flac|webm)$/i;

/** Bản ghi tiếng Anh trong wikitext: {{audio|en|Tệp.ogg|Chú thích|a=US}}, {{audio-IPA|en|…}}, dạng cũ {{audio|Tệp.ogg|…|lang=en}}. */
export function audioTemplates(wikitext) {
  const out = [];
  for (const t of templates(String(wikitext || ''))) {
    const [rawName, ...params] = splitParams(t);
    if (!AUDIO_TEMPLATES.has(rawName.trim().toLowerCase().replace(/_/g, ' '))) continue;
    const pos = [], named = {};
    for (const p of params) {
      const m = p.match(/^\s*([a-z][\w-]*)\s*=([\s\S]*)$/i);
      if (m) named[m[1].toLowerCase()] = m[2].trim(); else pos.push(p.trim());
    }
    const old = pos[0] && AUDIO_FILE.test(pos[0]);
    const lang = (old ? named.lang : pos[0] || named.lang) || '';
    const file = (old ? pos[0] : pos[1]) || '';
    const caption = (old ? pos[1] : pos[2]) || '';
    if (lang.trim().toLowerCase() !== 'en' || !AUDIO_FILE.test(file)) continue;
    const label = stripWiki([named.a, named.aa, named.accent, named.q, named.qq, caption].filter(Boolean).join(', ')).replace(/\s+/g, ' ').trim();
    out.push({ file: file.replace(/_/g, ' ').replace(/^(?:file|image)\s*:\s*/i, '').trim(), label });
  }
  return out;
}

/**
 * Giọng của bản ghi: theo tiền tố tên tệp (En-us-, En-uk-, En-gb-, En-au-, En-ca-), không có thì theo nhãn
 * (a=US, "Audio (UK)", "Southern England", "General Australian"…). Vùng khác hoặc nhãn mơ hồ → ''.
 */
export function accentOf(file, label = '') {
  const m = String(file || '').match(/^en-(us|uk|gb|au|ca)-/i);
  if (m) return m[1].toLowerCase() === 'gb' ? 'uk' : m[1].toLowerCase();
  const t = ` ${String(label || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim()} `;
  if (/ (scotland|scottish|ireland|irish|wales|welsh|new zealand|nz|india|indian|south africa|singapore|nigeria|jamaica) /.test(t)) return '';
  const hits = new Set();
  if (/ (us|u s|usa|ga|general american|american|united states) /.test(t)) hits.add('us');
  if (/ (uk|u k|rp|gb|british|england|received pronunciation|ssb) /.test(t)) hits.add('uk');
  if (/ (au|aus|australia|australian) /.test(t)) hits.add('au');
  if (/ (ca|can|canada|canadian) /.test(t)) hits.add('ca');
  return hits.size === 1 ? [...hits][0] : '';
}

/** Loại từ ghi trong tên tệp hoặc nhãn ("En-us-record-noun.ogg", q=verb): 'n' | 'v' | 'adj' | 'adv' | ''. */
export function posHint(file, label = '') {
  const t = ` ${`${String(file || '').replace(/\.[a-z0-9]+$/i, '')} ${label || ''}`.toLowerCase().replace(/[^a-z]+/g, ' ')} `;
  const hits = new Set();
  if (/ nouns? /.test(t)) hits.add('n');
  if (/ verbs? /.test(t)) hits.add('v');
  if (/ adjectives? /.test(t)) hits.add('adj');
  if (/ adverbs? /.test(t)) hits.add('adv');
  return hits.size === 1 ? [...hits][0] : '';
}

/** Bản ghi tiếng Anh trên một trang Wiktionary: [{ title: "File:…", accent, pos, prefix, order, label }]. */
export function pageRecordings(wikitext) {
  const seen = new Set(), out = [];
  for (const t of audioTemplates(wikitext)) {
    const title = fileTitle(t.file);
    if (!title || seen.has(title)) continue;
    seen.add(title);
    out.push({ title, accent: accentOf(t.file, t.label), pos: posHint(t.file, t.label), prefix: /^en-(us|uk|gb|au|ca)-/i.test(t.file), order: out.length, label: t.label });
  }
  return out;
}

// ---------- Gọi API ----------
const qs = (o) => new URLSearchParams(o).toString();
// Categories, ImageDescription: để lọc nội dung không phù hợp và chấm điểm ảnh (tools/lib/image-pick.mjs)
const META_FILTER = 'LicenseShortName|License|LicenseUrl|Artist|Credit|NonFree|DateTime|Categories|ImageDescription';

function titleResolver(json) {
  const q = (json && json.query) || {};
  const norm = new Map((q.normalized || []).map((x) => [x.from, x.to]));
  const redir = new Map((q.redirects || []).map((x) => [x.from, x.to]));
  return (t) => { const n = norm.get(t) || t; return redir.get(n) || n; };
}
const pagesOf = (json) => new Map(((json && json.query && json.query.pages) || []).map((p) => [p.title, p]));

/** Wikitext của các trang (api: Wiktionary tiếng Anh hoặc tiếng Việt), tối đa BATCH tiêu đề mỗi yêu cầu. */
async function wikiPages(api, client, titles) {
  const out = new Map();
  let queue = [...new Set(titles)];
  for (let round = 0; queue.length && round < 3; round++) {
    const again = [];
    for (let i = 0; i < queue.length; i += BATCH) {
      const chunk = queue.slice(i, i + BATCH);
      const json = await client.getJSON(`${api}?${qs({
        action: 'query', format: 'json', formatversion: '2', redirects: '1', prop: 'revisions', rvprop: 'content', rvslots: 'main', titles: chunk.join('|'),
      })}`);
      const resolve = titleResolver(json), pages = pagesOf(json);
      for (const t of chunk) {
        const p = pages.get(resolve(t));
        const rev = p && Array.isArray(p.revisions) ? p.revisions[0] : null;
        const content = rev && (rev.slots && rev.slots.main ? rev.slots.main.content : rev.content);
        if (typeof content === 'string') out.set(t, content);
        else if (p && !p.missing && !p.invalid && json.continue) again.push(t); // kết quả bị cắt vì quá lớn: hỏi lại
        else out.set(t, '');
      }
    }
    queue = again;
  }
  for (const t of queue) out.set(t, '');
  return out;
}

/** Wikitext của các trang Wiktionary, tối đa BATCH tiêu đề mỗi yêu cầu. Map tiêu đề đã hỏi → wikitext ('' nếu không có trang). */
export const wiktionaryPages = (client, titles) => wikiPages(WIKTIONARY_API, client, titles);
/** Wikitext của các trang vi.wiktionary (mục "Tiếng Anh" của trang cùng tên), như wiktionaryPages. */
export const viWiktionaryPages = (client, titles) => wikiPages(VI_WIKTIONARY_API, client, titles);

/**
 * Datamuse /words (miễn phí, không khoá tới trước 1/2/2027, 100.000 yêu cầu/ngày): params như { rel_syn: 'record' },
 * { rel_jjb: 'record' } (tính từ hay đi trước danh từ), { rel_bga: 'record' } (từ hay đi sau)… → [{ word, score, tags? }].
 * Chỉ gửi đúng từ tiếng Anh cần tra. key (tuỳ chọn): { param?, value } khoá API của người học (từ 1/2/2027 bắt buộc; đọc từ
 * du-lieu/.datamuse-key bằng readDatamuseKey): thêm vào tham số truy vấn, KHÔNG BAO GIỜ vào header, nhật ký hay lời nhắn lỗi.
 */
export async function datamuseWords(client, params, { max = 20, key = null } = {}) {
  const auth = key && typeof key.value === 'string' && key.value ? { [key.param || DATAMUSE_KEY_PARAM]: key.value } : {};
  const json = await client.getJSON(`${DATAMUSE_API}?${qs({ ...params, max: String(max), ...auth })}`);
  return Array.isArray(json) ? json.filter((x) => x && typeof x.word === 'string') : [];
}

/** MP3 giả dài n byte (đầu ID3 rồi mẫu lặp), chỉ để test. */
export function fakeMp3(n = 64) {
  const buf = Buffer.from(Array.from({ length: n }, (_, i) => i % 251));
  buf.write('ID3\u0004\u0000', 0, 'latin1');
  return buf;
}

/**
 * fetch giả đọc dữ liệu cố định (test CLI, máy chủ; lệnh chạy với biến môi trường NHIP_NET_FIXTURE=<tệp.json>): không bao
 * giờ ra mạng. data: { en, vi: { tiêu đề: wikitext }, datamuse: { "rel_syn=record": [ … ] },
 * wikidata: { search: { chữ: [id] }, entities: { id: mục } }, govuk: { search: { từ: [kết quả] }, pages: { đường dẫn: mục } },
 * mw: { keys?: { learners, collegiate }, learners, collegiate: { từ: [mục | gợi ý] }, audio: { tên: số byte }, redirect?: { tên: url } } }.
 * Mỗi URL được hỏi ghi vào .calls (để đếm yêu cầu).
 */
export function fixtureFetch(data = {}) {
  const calls = [];
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
  const missing = () => json({ error: { code: 'fixture', info: 'không có trong dữ liệu giả' } }, 404);
  const own = (map, k) => (map && Object.prototype.hasOwnProperty.call(map, k) ? map[k] : undefined);
  const f = async (url) => {
    calls.push(String(url));
    const u = new URL(url);
    const q = u.searchParams;
    if (u.hostname === 'en.wiktionary.org' || u.hostname === 'vi.wiktionary.org') {
      const map = (u.hostname === 'en.wiktionary.org' ? data.en : data.vi) || {};
      const titles = (q.get('titles') || '').split('|').filter(Boolean);
      return json({ query: { pages: titles.map((t) => (typeof map[t] === 'string' ? { title: t, revisions: [{ slots: { main: { content: map[t] } } }] } : { title: t, missing: true })) } });
    }
    if (u.hostname === 'api.datamuse.com') {
      const key = [...q].filter(([k]) => k !== 'max' && k !== 'md' && k !== DATAMUSE_KEY_PARAM).map(([k, v]) => `${k}=${v}`).sort().join('&');
      return json((data.datamuse || {})[key] || []);
    }
    if (u.hostname === 'www.wikidata.org') {
      const wd = data.wikidata || {};
      if (q.get('action') === 'wbsearchentities') return json({ search: (own(wd.search, q.get('search')) || []).map((id) => ({ id })) });
      return json({ entities: Object.fromEntries((q.get('ids') || '').split('|').map((id) => [id, own(wd.entities, id) || { id, missing: '' }])) });
    }
    if (u.hostname === 'www.gov.uk') {
      const g = data.govuk || {};
      if (u.pathname === '/api/search.json') return json({ results: own(g.search, q.get('q')) || [] });
      const page = own(g.pages, u.pathname.replace(/^\/api\/content/, ''));
      return page ? json(page) : missing();
    }
    const mw = data.mw || {};
    if (u.hostname === 'www.dictionaryapi.com') {
      const m = /^\/api\/v3\/references\/(learners|collegiate)\/json\/(.+)$/.exec(u.pathname);
      if (!m) return missing();
      const want = own(mw.keys, m[1]);
      if (want !== undefined && q.get('key') !== want) return new Response('Invalid API key. Not subscribed for this reference.', { status: 200, headers: { 'content-type': 'text/plain' } });
      return json(own(mw[m[1]], decodeURIComponent(m[2])) || []);
    }
    if (u.hostname === 'media.merriam-webster.com') {
      const name = decodeURIComponent(u.pathname.split('/').pop().replace(/\.mp3$/, ''));
      const to = own(mw.redirect, name);
      if (to) return new Response(null, { status: 302, headers: { location: to } });
      const size = own(mw.audio, name);
      return size === undefined ? missing() : new Response(fakeMp3(size), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    }
    return missing();
  };
  f.calls = calls;
  return f;
}

/** Thông tin một trang tệp (videoinfo hoặc imageinfo). */
export function fileInfo(page) {
  const ii = ((page && (page.videoinfo || page.imageinfo)) || [])[0];
  if (!ii) return null;
  const meta = ii.extmetadata || {};
  const val = (k) => (meta[k] && meta[k].value != null ? String(meta[k].value) : '');
  return {
    title: page.title,
    url: absUrl(ii.url),
    thumbUrl: absUrl(ii.thumburl),
    descriptionUrl: absUrl(ii.descriptionurl),
    mime: String(ii.mime || ''),
    size: Number(ii.size) || 0,
    timestamp: String(ii.timestamp || ''),
    derivatives: (Array.isArray(ii.derivatives) ? ii.derivatives : []).map((d) => ({ src: absUrl(d.src), type: String(d.type || ''), key: String(d.transcodekey || '') })),
    license: licenseInfo({ short: plainText(val('LicenseShortName')), code: plainText(val('License')), url: plainText(val('LicenseUrl')), nonFree: plainText(val('NonFree')) }),
    author: cut(plainText(val('Artist')) || plainText(val('Credit')), 150),
    categories: plainText(val('Categories')).split('|').map((x) => x.trim()).filter(Boolean).slice(0, 40),
    description: cut(plainText(val('ImageDescription')), 300),
    width: Number(ii.width) || 0,
    height: Number(ii.height) || 0,
  };
}

/**
 * Thông tin tệp Commons, tối đa BATCH tệp mỗi yêu cầu: Map "File:…" đã hỏi → info (null nếu không có tệp).
 * Âm thanh dùng videoinfo (có danh sách bản chuyển mã MP3); thumbWidth > 0: ảnh, kèm ảnh thu nhỏ cỡ đó.
 */
export async function commonsFiles(client, titles, { thumbWidth = 0 } = {}) {
  const out = new Map();
  const list = [...new Set(titles)];
  for (let i = 0; i < list.length; i += BATCH) {
    const chunk = list.slice(i, i + BATCH);
    const p = { action: 'query', format: 'json', formatversion: '2', redirects: '1', titles: chunk.join('|') };
    if (thumbWidth) Object.assign(p, { prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata|timestamp', iiurlwidth: String(thumbWidth), iiextmetadatafilter: META_FILTER });
    else Object.assign(p, { prop: 'videoinfo', viprop: 'url|size|mime|extmetadata|timestamp|derivatives', viextmetadatafilter: META_FILTER });
    const json = await client.getJSON(`${COMMONS_API}?${qs(p)}`);
    const resolve = titleResolver(json), pages = pagesOf(json);
    for (const t of chunk) {
      const pg = pages.get(resolve(t));
      out.set(t, pg && !pg.missing && !pg.invalid ? fileInfo(pg) : null);
    }
  }
  return out;
}

const IMAGE_MIME = /^image\/(jpeg|png|gif|webp|tiff)$/;

/** Tìm ảnh bitmap trên Commons cho một từ: { accepted: ứng viên có giấy phép nhận được (tối đa limit), rejected }. */
export async function commonsImageSearch(client, word, { limit = 5 } = {}) {
  const json = await client.getJSON(`${COMMONS_API}?${qs({
    action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrsearch: `${word} filetype:bitmap`, gsrnamespace: '6', gsrlimit: '20',
    prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata|timestamp', iiurlwidth: String(THUMB_WIDTH), iiextmetadatafilter: META_FILTER,
  })}`);
  const pages = ((json && json.query && json.query.pages) || []).slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const accepted = [], rejected = [];
  for (const pg of pages) {
    const info = fileInfo(pg);
    if (!info || !IMAGE_MIME.test(info.mime) || !info.thumbUrl) continue;
    const c = {
      source: 'commons', title: info.title, license: info.license, author: info.author, thumbUrl: info.thumbUrl, pageUrl: info.descriptionUrl, pick: info.title,
      categories: info.categories, description: info.description, width: info.width, height: info.height,
    };
    (info.license.ok ? accepted : rejected).push(c);
  }
  return { accepted: accepted.slice(0, limit), rejected };
}

// ---------- Wikidata: khái niệm của từ (để chọn ảnh sát nghĩa) ----------
/** Tìm mục (khái niệm) theo chữ, ngôn ngữ en hoặc vi: danh sách id Q…, theo thứ tự liên quan. */
export async function wikidataSearch(client, text, lang = 'en', { limit = 7 } = {}) {
  const t = String(text || '').trim();
  if (!t) return [];
  const json = await client.getJSON(`${WIKIDATA_API}?${qs({ action: 'wbsearchentities', format: 'json', language: lang, uselang: lang, type: 'item', limit: String(limit), search: t })}`);
  return ((json && json.search) || []).map((x) => String(x.id || '')).filter((id) => /^Q\d+$/.test(id));
}

/** Thông tin các mục, tối đa BATCH mỗi yêu cầu: Map id → { en, vi, enAliases, viAliases, desc, p18 ("File:…" hoặc '') }. */
export async function wikidataEntities(client, ids) {
  const out = new Map();
  const list = [...new Set(ids.filter((id) => /^Q\d+$/.test(id)))];
  for (let i = 0; i < list.length; i += BATCH) {
    const chunk = list.slice(i, i + BATCH);
    const json = await client.getJSON(`${WIKIDATA_API}?${qs({ action: 'wbgetentities', format: 'json', ids: chunk.join('|'), props: 'labels|aliases|descriptions|claims', languages: 'en|vi' })}`);
    for (const [id, e] of Object.entries((json && json.entities) || {})) {
      if (!e || e.missing !== undefined) continue;
      const lab = (l) => (e.labels && e.labels[l] && e.labels[l].value) || '';
      const al = (l) => ((e.aliases && e.aliases[l]) || []).map((a) => a.value);
      const p18 = (((e.claims || {}).P18 || [])[0] || {}).mainsnak;
      const file = p18 && p18.datavalue && typeof p18.datavalue.value === 'string' ? p18.datavalue.value : '';
      out.set(id, { en: lab('en'), vi: lab('vi'), enAliases: al('en'), viAliases: al('vi'), desc: (e.descriptions && e.descriptions.en && e.descriptions.en.value) || '', p18: file ? fileTitle(file) : '' });
    }
  }
  return out;
}

export const OPENVERSE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Một kết quả Openverse → ứng viên (license.ok = false nếu giấy phép không nhận được); id lạ → null. */
export function openverseInfo(r) {
  if (!r || !OPENVERSE_ID.test(String(r.id || ''))) return null;
  const lic = String(r.license || '').toLowerCase();
  const short = lic === 'cc0' ? 'CC0 1.0' : lic === 'pdm' ? 'Public Domain Mark 1.0' : `CC ${lic.toUpperCase()} ${r.license_version || ''}`.trim();
  const license = OPENVERSE_LICENSES.includes(lic) ? licenseInfo({ short, url: r.license_url || '' })
    : { ok: false, short, url: String(r.license_url || ''), why: 'không thuộc PD, CC0, CC BY, CC BY-SA' };
  const provider = plainText(r.source || r.provider || '');
  return {
    source: 'openverse', id: r.id, title: plainText(r.title) || r.id, license, author: cut(plainText(r.creator), 150), provider,
    thumbUrl: absUrl(r.thumbnail), pageUrl: String(r.foreign_landing_url || ''),
    categories: (Array.isArray(r.tags) ? r.tags : []).map((t) => plainText(t && t.name)).filter(Boolean).slice(0, 30),
    width: Number(r.width) || 0, height: Number(r.height) || 0, mature: r.mature === true,
    // Ảnh của Commons thì chọn qua Commons (ảnh thu nhỏ 330 px chuẩn); ảnh khác chọn bằng mã Openverse
    pick: commonsTitleFromUrl(r.foreign_landing_url) || `openverse:${r.id}`,
  };
}

/** Tìm ảnh trên Openverse (dự phòng), chỉ giấy phép cc0, pdm, by, by-sa. */
export async function openverseSearch(client, word, { limit = 5 } = {}) {
  const json = await client.getJSON(`${OPENVERSE_API}?${qs({ q: word, license: OPENVERSE_LICENSES.join(','), page_size: '20', mature: 'false' })}`);
  return ((json && json.results) || []).map(openverseInfo).filter((c) => c && c.license.ok && c.thumbUrl && !c.mature).slice(0, limit);
}

/** Một ảnh Openverse theo mã. */
export async function openverseImage(client, id) {
  if (!OPENVERSE_ID.test(String(id || ''))) throw new NetError(`mã Openverse không hợp lệ: ${id}`, { code: 'url' });
  return openverseInfo(await client.getJSON(`${OPENVERSE_API}${id.toLowerCase()}/`));
}

// ---------- Kiểm tra byte đầu của tệp tải về ----------
/** Loại âm thanh theo byte đầu: mp3 (ID3 hoặc khung MPEG), ogg, opus, wav, flac, m4a (ftyp); không nhận ra → ''. */
export function audioKind(buf) {
  if (!buf || buf.length < 12) return '';
  const s = (a, b) => buf.toString('latin1', a, b);
  if (s(0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'mp3';
  if (s(0, 4) === 'OggS') return buf.subarray(0, 512).includes('OpusHead') ? 'opus' : 'ogg';
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WAVE') return 'wav';
  if (s(0, 4) === 'fLaC') return 'flac';
  if (s(4, 8) === 'ftyp') return 'm4a';
  return '';
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Loại ảnh theo byte đầu: jpg, png, gif, webp; không nhận ra → ''. */
export function imageKind(buf) {
  if (!buf || buf.length < 12) return '';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 8).equals(PNG_SIG)) return 'png';
  const s6 = buf.toString('latin1', 0, 6);
  if (s6 === 'GIF87a' || s6 === 'GIF89a') return 'gif';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return '';
}
