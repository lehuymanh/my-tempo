/**
 * Trích báo giấy phép mở theo từ (VOA Learning English, Global Voices, Wikinews; The Guardian khi người học tự tạo khoá)
 * và gợi ý dịch máy Anh → Việt (MyMemory). Chỉ chạy khi người học đồng ý ra mạng; mỗi nguồn một danh sách máy chủ riêng,
 * không dùng ALLOWED_HOSTS.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createClient, plainText, NetError, USER_AGENT } from './wikimedia.mjs';
import { splitSentences, gdexPress } from './mw-press.mjs';

export const VOA_HOSTS = ['learningenglish.voanews.com'];
export const GV_HOSTS = ['globalvoices.org'];
export const WIKINEWS_HOSTS = ['en.wikinews.org'];
export const GUARDIAN_HOSTS = ['content.guardianapis.com'];
export const MYMEMORY_HOSTS = ['api.mymemory.translated.net'];

export const EXCERPT_MAX = 1200;
export const NEWS_DAYS = 7;
export const TRANSLATE_DAYS = 180;
export const TRANSLATE_MAX_BYTES = 500;
export const TRANSLATE_LABEL = 'Gợi ý dịch máy (MyMemory)';
export const WIKINEWS_CC4_FROM = '2024-12-16';
const DAY = 86400000, ITEMS = 3, PAGES = 4, CACHE_V = 1, MB = 1024 * 1024;

/** link: máy chủ hợp lệ của URL bài trả cho trang. */
export const NEWS_SOURCES = [
  { id: 'voa', label: 'VOA Learning English', license: 'Public Domain (VOA Learning English)', link: VOA_HOSTS, needsKey: false },
  { id: 'globalvoices', label: 'Global Voices', license: 'CC BY 3.0 (Global Voices)', link: GV_HOSTS, needsKey: false },
  { id: 'wikinews', label: 'Wikinews', license: 'CC BY 4.0 (Wikinews)', link: WIKINEWS_HOSTS, needsKey: false },
  { id: 'guardian', label: 'The Guardian', license: 'Powered by the Guardian (API cá nhân)', link: ['www.theguardian.com'], needsKey: true },
];
const SOURCE = Object.fromEntries(NEWS_SOURCES.map((s) => [s.id, s]));
export const NEWS_SRC = new Set([...NEWS_SOURCES.map((s) => s.id), 'all']);

const fail = (message, status, code) => Object.assign(new NetError(message, { code, status }), { status });

// ---------- Mạng ----------
const clients = new WeakMap();
/** Một máy khách cho mỗi cặp (fetch, danh sách máy chủ); xếp hàng để yêu cầu đồng thời vẫn giữ giãn cách. */
function clientFor(fetch, hosts, minIntervalMs = 500) {
  const map = clients.get(fetch) || new Map();
  clients.set(fetch, map);
  const id = `${hosts.join()}|${minIntervalMs}`;
  if (!map.has(id)) {
    // Wikimedia đề nghị thêm Api-User-Agent; giá trị là hằng số chung, không có dữ liệu cá nhân
    const send = hosts === WIKINEWS_HOSTS ? (url, init) => fetch(url, { ...init, headers: { ...init.headers, 'Api-User-Agent': USER_AGENT } }) : fetch;
    const c = createClient({ fetch: send, hosts, minIntervalMs, timeoutMs: 8000, maxRetries: 0 });
    let tail = Promise.resolve();
    const queued = (run) => { const p = tail.then(run); tail = p.catch(() => {}); return p; };
    map.set(id, {
      getJSON: (url) => queued(() => c.getJSON(url)),
      getText: (url) => queued(async () => (await c.getBinary(url, { maxBytes: 3 * MB })).toString('utf8')),
    });
  }
  return map.get(id);
}

// ---------- Đệm SQLite (bảng dict_cache có sẵn, khoá "~news:…", "~mt:…") ----------
function cacheGet(db, key, days, now) {
  const row = db && db.prepare("SELECT json, fetched_at AS at FROM dict_cache WHERE word = ? AND pos = ''").get(key);
  if (!row) return null;
  try {
    const data = JSON.parse(row.json);
    return data && data.v === CACHE_V ? { data, fresh: now() - Date.parse(row.at) < days * DAY } : null;
  } catch { return null; }
}
function cachePut(db, key, data, now) {
  if (!db) return;
  db.prepare("INSERT INTO dict_cache (word, pos, json, fetched_at) VALUES (?, '', ?, ?) ON CONFLICT(word, pos) DO UPDATE SET json = excluded.json, fetched_at = excluded.fetched_at")
    .run(key, JSON.stringify({ v: CACHE_V, ...data }), new Date(now()).toISOString());
}

// ---------- Khoá Guardian ----------
const GUARDIAN_KEY = /^(?:(?:guardian|key)\s*=\s*)?([A-Za-z0-9-]{8,80})$/;

/** Khoá trong <dataDir>/.guardian-key hoặc .guardian-key.txt (dòng "guardian=…" hoặc chỉ khoá), đọc lại mỗi lần gọi. */
export function readGuardianKey(dataDir) {
  if (!dataDir) return '';
  for (const name of ['.guardian-key', '.guardian-key.txt']) {
    let text;
    try { text = fs.readFileSync(path.join(dataDir, name), 'utf8'); } catch { continue; }
    for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
      const m = GUARDIAN_KEY.exec(line.trim());
      if (m) return m[1];
    }
  }
  return '';
}

/** Trạng thái các nguồn: chỉ nói có khoá hay không. */
export function newsStatus({ dataDir, online = false } = {}) {
  const guardianKey = !!readGuardianKey(dataDir);
  return {
    online, guardianKey,
    sources: NEWS_SOURCES.map(({ id, label, license, needsKey }) => ({ id, label, license, needsKey, enabled: online && (!needsKey || guardianKey) })),
  };
}

// ---------- Chữ từ HTML, RSS ----------
const NAMED = { rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…', eacute: 'é' };
const named = (s) => String(s ?? '').replace(/&([a-z]+);/gi, (m, e) => NAMED[e.toLowerCase()] ?? m);
/** Chữ thường, không còn thẻ (kể cả thẻ mở dở dang). */
const clean = (html) => plainText(named(html)).replace(/<(?=[a-z!/])/gi, '').replace(/\s+/g, ' ').trim().normalize('NFC');
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Các đoạn <p> của một khối HTML, bỏ script, hình và chú thích hình. */
function paragraphs(html) {
  const body = String(html || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|figure|figcaption)\b[\s\S]*?<\/\1>/gi, '');
  const ps = [...body.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)].filter((m) => !/caption/i.test(m[1])).map((m) => clean(m[2]));
  return (ps.length ? ps : [clean(body)]).filter(Boolean);
}

const unescapeXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&(?:apos|#0?39);/g, "'").replace(/&amp;/g, '&');
/** Các <item> của RSS 2.0 → [{ title, link, date, author, summary, content }]; summary và content còn là HTML. */
export function parseRss(xml) {
  return [...String(xml || '').matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)].map(([, item]) => {
    const get = (tag) => {
      const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`).exec(item);
      if (!m) return '';
      const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(m[1]);
      return (cdata ? cdata[1] : unescapeXml(m[1])).trim();
    };
    return { title: get('title'), link: get('link'), date: isoDay(get('pubDate')), author: clean(get('dc:creator')), summary: get('description'), content: get('content:encoded') };
  });
}

function isoDay(s) {
  const t = Date.parse(s);
  return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 10);
}

/** URL https không có tài khoản hay cổng, đúng máy chủ của nguồn; không đạt → ''. */
function safeLink(url, hosts) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && hosts.includes(u.hostname) && !u.username && !u.password && !u.port ? u.href : '';
  } catch { return ''; }
}

// ---------- Từ đích và đoạn trích ----------
const WORD = /^[A-Za-z][A-Za-z'’ -]{0,59}$/;

function wordForms(word) {
  const w = word.toLowerCase();
  if (/\s/.test(w)) return [w];
  const y = /[^aeiou]y$/.test(w), e = /e$/.test(w), stem = w.slice(0, -1);
  const twice = /^[^aeiou]*[aeiou][^aeiouwxy]$/.test(w) ? [`${w}${w.at(-1)}ed`, `${w}${w.at(-1)}ing`] : [];
  return [...new Set([w, y ? `${stem}ies` : /(s|x|z|ch|sh)$/.test(w) ? `${w}es` : `${w}s`, y ? `${stem}ied` : e ? `${w}d` : `${w}ed`,
    /[^e]e$/.test(w) ? `${stem}ing` : `${w}ing`, ...twice])];
}
const formRe = (forms) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${forms.map((f) => f.replace(/['’]/g, "['’]").replace(/[\s-]+/g, '[\\s-]+')).join('|')})(?![\\p{L}\\p{N}])`, 'iu');

/** Đoạn ≤ EXCERPT_MAX ký tự quanh câu hợp nhất có từ đích (nới đều hai phía, trọn câu); không có từ → ''. */
export function excerptAround(paras, word) {
  const forms = wordForms(word), re = formRe(forms);
  const list = splitSentences(paras.join('\n'));
  let at = -1, top = -Infinity;
  list.forEach((s, i) => {
    if (!re.test(s)) return;
    const r = gdexPress(s, { forms });
    const score = r.ok ? r.score : -1e6;
    if (at < 0 || score > top) { at = i; top = score; }
  });
  if (at < 0) return '';
  if (list[at].length > EXCERPT_MAX) {
    const s = list[at], from = Math.max(0, Math.min(re.exec(s).index - EXCERPT_MAX / 2, s.length - EXCERPT_MAX));
    return s.slice(from, from + EXCERPT_MAX).replace(from ? /^\S*\s/ : /^/, '').replace(from + EXCERPT_MAX < s.length ? /\s\S*$/ : /$/, '');
  }
  let lo = at, hi = at, len = list[at].length;
  for (let step = 1; step <= 3; step++) {
    if (lo === at - step + 1 && lo > 0 && len + list[lo - 1].length + 1 <= EXCERPT_MAX) len += list[--lo].length + 1;
    if (hi === at + step - 1 && hi < list.length - 1 && len + list[hi + 1].length + 1 <= EXCERPT_MAX) len += list[++hi].length + 1;
  }
  return list.slice(lo, hi + 1).join(' ');
}

/** Mục chuẩn { title, outlet, date, author, license, url, excerpt }; thiếu từ đích hoặc URL không an toàn → null. */
function toItem(src, word, { title, date, author, url, paras, license }) {
  const link = safeLink(url, src.link), excerpt = excerptAround(paras, word);
  if (!link || !excerpt) return null;
  return { title: clip(clean(title), 300), outlet: src.label, date: date || '', author: clip(clean(author), 200) || src.label, license: license || src.license, url: link, excerpt };
}

// ---------- VOA Learning English ----------
/** Tin của hãng thông tấn không thuộc phạm vi công cộng dù VOA đăng lại. */
const WIRE = /Associated\s+Press|Reuters|Agence\s+France[\s\u2010-\u2015-]*Presse/i;
const WIRE_SHORT = /\b(?:AP|AFP)\b|\bA\.\s?P\.|\bA\.\s?F\.\s?P\./;
/** Soi cả chữ đã bỏ thẻ (thẻ chen giữa tên) lẫn chữ coi mỗi thẻ là khoảng trắng (chữ dính nhau giữa hai đoạn). */
export function isWireCopy(html) {
  const raw = String(html ?? '');
  return [clean(raw), clean(raw.replace(/<[^>]*>/g, ' '))].some((t) => WIRE.test(t) || WIRE_SHORT.test(t));
}

// robots.txt của VOA cấm trang tìm kiếm (/s?k=) nên chỉ đọc RSS chuyên mục: As It Is, Education, Science & Technology,
// Health & Lifestyle, All About America. Tóm tắt RSS quá ngắn để dò từ, nên chữ bài được tích dần vào bộ đệm.
const VOA_FEEDS = ['zkm-ql-vomx-tpej-rqi', 'ztmp_l-vomx-tpek-__', 'zmg_pl-vomx-tpeymtm', 'zmmpql-vomx-tpey-_q', 'zbmroml-vomx-tpeqboo_'];
const DOC_DAYS = 180;

/** Trang bài VOA → { title, date, author, paras }; có chữ của hãng tin, hoặc không nhận ra thân bài → null. */
export function parseVoaArticle(html) {
  const page = String(html || '');
  const from = page.indexOf('id="article-content"');
  if (from < 0) return null;
  const end = page.indexOf('class="footer-toolbar"', from);
  const body = page.slice(page.lastIndexOf('<', from), end < 0 ? undefined : page.lastIndexOf('<', end)).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
  const meta = (p) => (page.match(/<meta\b[^>]*>/gi) || []).filter((m) => m.includes(`"${p}"`)).map((m) => (/content="([^"]*)"/.exec(m) || [])[1] || '')[0] || '';
  const author = (/"author":\{[^{}]*"name":"([^"\\]*)"/.exec(page) || [])[1] || '';
  const title = meta('og:title');
  if (isWireCopy([title, meta('og:description'), author, body].join(' \n '))) return null;
  const glossary = body.search(/<h\d[^>]*>\s*(?:<[^>]+>\s*)*Words in This Story/i);
  const paras = paragraphs(glossary < 0 ? body : body.slice(0, glossary)).filter((p) => !/^_+$|^No media source/.test(p));
  return { title: clean(title), date: isoDay((/<time\b[^>]*datetime="([^"]*)"/.exec(page) || [])[1]?.slice(0, 10)), author: clean(author), paras };
}

async function fromVoa(word, { client, db, now }) {
  let feed = cacheGet(db, '~news:voa-rss', NEWS_DAYS, now);
  if (!feed || !feed.fresh) {
    const seen = new Map();
    for (const f of VOA_FEEDS) {
      for (const x of parseRss(await client.getText(`https://learningenglish.voanews.com/api/${f}`))) {
        const url = safeLink(x.link, VOA_HOSTS);
        if (url && !isWireCopy([x.title, x.author, x.summary, x.content].join(' \n '))) seen.set(url, { url, title: clean(x.title), date: x.date, summary: clean(x.summary) });
      }
    }
    feed = { data: { list: [...seen.values()] } };
    cachePut(db, '~news:voa-rss', feed.data, now);
  }
  const re = formRe(wordForms(word)), items = [], unread = [];
  const add = (x, doc) => {
    const item = doc && toItem(SOURCE.voa, word, { url: x.url, title: doc.title || x.title, date: doc.date || x.date, author: doc.author, paras: doc.paras });
    if (item) items.push(item);
  };
  for (const x of feed.data.list) {
    const hit = cacheGet(db, `~news:voa-doc:${x.url}`, DOC_DAYS, now);
    if (hit && hit.fresh) add(x, hit.data.doc); else unread.push(x);
  }
  unread.sort((a, b) => re.test(`${b.title} ${b.summary}`) - re.test(`${a.title} ${a.summary}`) || b.date.localeCompare(a.date));
  let complete = true, read = 0;
  for (const x of unread) {
    if (items.length >= ITEMS || read >= PAGES) break;
    read++;
    let doc;
    try { doc = parseVoaArticle(await client.getText(x.url)); } catch (e) {
      if (!(e instanceof NetError)) throw e;
      if (e.status !== 404 && e.status !== 410) { complete = false; continue; }
      doc = null;
    }
    cachePut(db, `~news:voa-doc:${x.url}`, { doc }, now);
    add(x, doc);
  }
  // Chưa thấy và còn bài chưa đọc: không đệm kết quả rỗng, lần tra sau đọc tiếp
  return { items, complete: complete && (items.length > 0 || read >= unread.length) };
}

// ---------- Global Voices ----------
/** Bài đăng lại từ đối tác (thoả thuận chia sẻ nội dung) không theo CC BY của Global Voices. */
const PARTNER = /content[- ](?:sharing|partnership)|(?:republished|reposted|reproduced)[^.]{0,80}(?:permission|agreement|partnership)|all rights reserved/i;

async function fromGlobalVoices(word, { client }) {
  const xml = await client.getText(`https://globalvoices.org/?${new URLSearchParams({ s: word, feed: 'rss2' })}`);
  if (!/<rss\b/i.test(xml)) throw fail('Global Voices trả dữ liệu không đọc được', 502, 'api');
  const items = parseRss(xml).filter((x) => !PARTNER.test(clean(`${x.summary} ${x.content}`)))
    .map((x) => toItem(SOURCE.globalvoices, word, { title: x.title, date: x.date, author: x.author, url: x.link, paras: paragraphs(x.content || x.summary) }));
  return { items: items.filter(Boolean), complete: true };
}

// ---------- Wikinews ----------
/** Giấy phép theo ngày đăng: CC BY 4.0 từ 2024-12-16, trước đó CC BY 2.5. */
export const wikinewsLicense = (date) => (date >= WIKINEWS_CC4_FROM ? 'CC BY 4.0 (Wikinews)' : 'CC BY 2.5 (Wikinews)');
const DATELINE = /^(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day,\s*)?([A-Z][a-z]+ \d{1,2}, \d{4})$/;

async function fromWikinews(word, { client }) {
  const api = (o) => client.getJSON(`https://en.wikinews.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...o })}`);
  const found = await api({ list: 'search', srsearch: `"${word}" incategory:Published`, srnamespace: '0', srlimit: String(PAGES) });
  const items = [];
  let complete = true;
  for (const hit of ((found && found.query && found.query.search) || []).slice(0, PAGES)) {
    let page;
    try {
      // extracts chỉ trả trọn một bài mỗi yêu cầu
      const r = await api({ prop: 'extracts|info|revisions', explaintext: '1', inprop: 'url', rvprop: 'timestamp', rvdir: 'newer', rvlimit: '1', titles: hit.title });
      page = ((r && r.query && r.query.pages) || [])[0];
    } catch (e) {
      if (!(e instanceof NetError)) throw e;
      complete = false;
      continue;
    }
    if (!page || !page.extract) continue;
    const lines = page.extract.split(/\n==+\s*(?:Related|Sources?|External|See also|References|Notes)\b/i)[0].split('\n').map(clean).filter((l) => l && !/^==+.*==+$/.test(l));
    const dated = DATELINE.exec(lines[0] || '');
    const date = dated ? isoDay(`${dated[1]} UTC`) : isoDay(((page.revisions || [])[0] || {}).timestamp);
    if (!date) continue; // không biết ngày thì không biết giấy phép
    items.push(toItem(SOURCE.wikinews, word, { title: page.title, date, author: 'Wikinews contributors', url: page.fullurl, paras: dated ? lines.slice(1) : lines, license: wikinewsLicense(date) }));
  }
  return { items: items.filter(Boolean), complete };
}

// ---------- The Guardian (khoá riêng của người học) ----------
/** Điều khoản Guardian: nội dung chỉ giữ tối đa 24 giờ → RAM, không ghi SQLite. */
const GUARDIAN_TTL = DAY, GUARDIAN_KEEP = 40;
const guardianRam = new WeakMap();

async function fromGuardian(word, { client, key }) {
  let json;
  try {
    json = await client.getJSON(`https://content.guardianapis.com/search?${new URLSearchParams({ q: `"${word}"`, type: 'article', 'order-by': 'relevance', 'page-size': '5', 'show-fields': 'byline,bodyText', 'api-key': key })}`);
  } catch (e) {
    // Không đưa URL (mang khoá) hay thân phản hồi vào lời lỗi
    if (e.status === 401 || e.status === 403) throw fail('Khoá Guardian không hợp lệ', 502, 'key');
    throw fail(`không tra được The Guardian${e.status ? ` (HTTP ${e.status})` : ': lỗi mạng'}`, 502, 'network');
  }
  const r = json && json.response;
  if (!r || r.status !== 'ok' || !Array.isArray(r.results)) throw fail('The Guardian trả dữ liệu không đọc được', 502, 'api');
  const items = r.results.map((x) => {
    const f = (x && x.fields) || {};
    return toItem(SOURCE.guardian, word, { title: x && x.webTitle, date: isoDay(x && x.webPublicationDate), author: f.byline, url: x && x.webUrl, paras: [clean(f.bodyText)] });
  });
  return { items: items.filter((x) => x && !JSON.stringify(x).includes(key)), complete: true };
}

// ---------- Ghép nguồn ----------
const RUN = { voa: [fromVoa, VOA_HOSTS], globalvoices: [fromGlobalVoices, GV_HOSTS], wikinews: [fromWikinews, WIKINEWS_HOSTS], guardian: [fromGuardian, GUARDIAN_HOSTS] };

async function oneSource(id, word, { db, fetch, now, minIntervalMs, key }) {
  const [run, hosts] = RUN[id];
  const cacheKey = `~news:${id}:${word}`;
  const ram = id === 'guardian' ? guardianRam.get(fetch) || guardianRam.set(fetch, new Map()).get(fetch) : null;
  const old = ram ? null : cacheGet(db, cacheKey, NEWS_DAYS, now);
  if (old && old.fresh) return { items: old.data.items, cached: true };
  const kept = ram && ram.get(word);
  if (kept && now() - kept.at < GUARDIAN_TTL) return { items: kept.items, cached: true };
  let r;
  try { r = await run(word, { client: clientFor(fetch, hosts, minIntervalMs), db, now, key }); } catch (e) {
    if (old && e instanceof NetError) return { items: old.data.items, cached: true };
    throw e;
  }
  const items = r.items.slice(0, ITEMS);
  if (ram) {
    if (kept) clearTimeout(kept.timer);
    while (ram.size >= GUARDIAN_KEEP) { const k = ram.keys().next().value; clearTimeout(ram.get(k).timer); ram.delete(k); }
    const timer = setTimeout(() => ram.delete(word), GUARDIAN_TTL);
    timer.unref?.();
    ram.set(word, { items, at: now(), timer });
  } else if (r.complete) cachePut(db, cacheKey, { items }, now);
  else if (old && old.data.items.length && !items.length) return { items: old.data.items, cached: true };
  return { items, cached: false };
}

/**
 * Trích báo cho một từ. src: voa | globalvoices | wikinews | guardian | all (Guardian chỉ khi có khoá).
 * → { word, src, cached, items: [{ title, outlet, date, author, license, url, excerpt }], sources: [{ id, status: 'ok'|'error'|'no-key', cached, count, error? }] }.
 * Mọi nguồn đều lỗi thì ném NetError; lỗi một phần ghi ở sources.
 */
export async function fetchNews(word, { src = 'all', db = null, dataDir = '', fetch = globalThis.fetch, now = Date.now, minIntervalMs } = {}) {
  if (!NEWS_SRC.has(src)) throw fail('nguồn báo không hợp lệ', 400, 'url');
  const shown = String(word || '').trim(), w = shown.toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ');
  if (!WORD.test(shown)) return { word: shown, src, cached: false, items: [], sources: [] };
  const key = readGuardianKey(dataDir);
  const ids = src === 'all' ? NEWS_SOURCES.map((s) => s.id) : [src];
  let firstError = null;
  const got = await Promise.all(ids.map(async (id) => {
    if (id === 'guardian' && !key) return { id, status: 'no-key', cached: false, items: [] };
    try { return { id, status: 'ok', ...(await oneSource(id, w, { db, fetch, now, minIntervalMs, key })) }; } catch (e) {
      if (!(e instanceof NetError)) throw e;
      firstError ||= e;
      return { id, status: 'error', cached: false, items: [], error: e.message };
    }
  }));
  const ok = got.filter((x) => x.status === 'ok');
  if (firstError && !ok.length) throw firstError;
  const items = [];
  for (let i = 0; i < ITEMS; i++) for (const x of got) if (x.items[i]) items.push(x.items[i]); // xen kẽ các nguồn
  return {
    word: shown, src, cached: ok.length > 0 && ok.every((x) => x.cached), items,
    sources: got.map(({ items: list, ...x }) => ({ id: x.id, status: x.status, cached: x.cached, count: list.length, ...(x.error ? { error: x.error } : {}) })),
  };
}

// ---------- Gợi ý dịch máy MyMemory ----------
/** MyMemory báo lỗi bằng chữ trong chính ô bản dịch. */
const MM_NOTICE = /MYMEMORY WARNING|QUERY LENGTH LIMIT|INVALID (?:LANGUAGE|SOURCE|TARGET|EMAIL)|NO QUERY SPECIFIED|PLEASE SELECT TWO DISTINCT/i;

/**
 * Dịch nhanh Anh → Việt, ẩn danh (chỉ q và langpair, không bao giờ gửi email "de"), tối đa 500 byte UTF-8, đệm "~mt:…".
 * → { q, vi, machineHint: true, source: 'MyMemory', label }.
 */
export async function translateHint(text, { db = null, fetch = globalThis.fetch, now = Date.now, minIntervalMs = 1000 } = {}) {
  const q = String(text ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) throw fail('thiếu câu cần dịch', 400, 'url');
  if (Buffer.byteLength(q, 'utf8') > TRANSLATE_MAX_BYTES) throw fail(`câu quá dài (tối đa ${TRANSLATE_MAX_BYTES} byte)`, 400, 'size');
  const out = (vi) => ({ q, vi, machineHint: true, source: 'MyMemory', label: TRANSLATE_LABEL });
  const old = cacheGet(db, `~mt:${q}`, TRANSLATE_DAYS, now);
  if (old && old.fresh) return out(old.data.vi);
  try {
    let json;
    try { json = await clientFor(fetch, MYMEMORY_HOSTS, minIntervalMs).getJSON(`https://api.mymemory.translated.net/get?${new URLSearchParams({ q, langpair: 'en|vi' })}`); } catch (e) {
      throw e.status === 429 ? fail('MyMemory đã hết lượt dịch miễn phí hôm nay', 429, 'rate') : fail(`không dịch được qua MyMemory${e.status ? ` (HTTP ${e.status})` : ': lỗi mạng'}`, 502, 'network');
    }
    const raw = String((json && json.responseData && json.responseData.translatedText) || '');
    if (Number(json && json.responseStatus) === 429 || (json && json.quotaFinished === true) || /MYMEMORY WARNING/i.test(raw)) throw fail('MyMemory đã hết lượt dịch miễn phí hôm nay', 429, 'rate');
    const vi = clean(raw);
    if (Number(json && json.responseStatus) !== 200 || !vi || MM_NOTICE.test(raw)) throw fail('MyMemory không trả bản dịch', 502, 'api');
    cachePut(db, `~mt:${q}`, { vi }, now);
    return out(vi);
  } catch (e) {
    if (old && e instanceof NetError) return out(old.data.vi);
    throw e;
  }
}
