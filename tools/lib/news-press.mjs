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
/** Chữ bài VOA đã đọc giữ bao lâu (ngày). */
const DOC_DAYS = 180;
export const TRANSLATE_MAX_BYTES = 500;
export const TRANSLATE_LABEL = 'Gợi ý dịch máy (MyMemory)';
export const WIKINEWS_CC4_FROM = '2024-12-16';
/** Ngày Wikinews bắt đầu dùng CC BY 2.5; bài cũ hơn theo điều khoản khác nên bỏ. */
export const WIKINEWS_CC25_FROM = '2005-09-25';
/** Hạn tổng cho một nguồn trong một lượt tra. */
export const SOURCE_DEADLINE_MS = 15000;
const DAY = 86400000, ITEMS = 3, PAGES = 4, CACHE_V = 2, MB = 1024 * 1024;

/** link: máy chủ hợp lệ của URL bài trả cho trang; ephemeral: không được lưu, sửa, dịch (trang ẩn "Dùng câu này" và Dịch). */
export const NEWS_SOURCES = [
  { id: 'voa', label: 'VOA Learning English', license: 'Public Domain (VOA Learning English)', link: VOA_HOSTS, needsKey: false },
  { id: 'globalvoices', label: 'Global Voices', license: 'CC BY 3.0 (Global Voices)', link: GV_HOSTS, needsKey: false },
  { id: 'wikinews', label: 'Wikinews', license: 'CC BY 4.0 (Wikinews)', link: WIKINEWS_HOSTS, needsKey: false },
  { id: 'guardian', label: 'The Guardian', license: 'Powered by the Guardian (API cá nhân)', link: ['www.theguardian.com'], needsKey: true, ephemeral: true },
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
      getJSON: (url, check = () => {}) => queued(() => { check(); return c.getJSON(url); }),
      getText: (url, check = () => {}) => queued(async () => { check(); return (await c.getBinary(url, { maxBytes: 3 * MB })).toString('utf8'); }),
    });
  }
  return map.get(id);
}

/** Bọc máy khách bằng hạn tổng: quá hạn thì yêu cầu đang chờ báo lỗi ngay và yêu cầu chưa gửi không được gửi nữa. */
function withDeadline(client, ms) {
  const late = () => fail('quá thời gian chờ nguồn báo', 502, 'network');
  let over = false, timer;
  const end = new Promise((_, reject) => { timer = setTimeout(() => { over = true; reject(late()); }, ms); });
  end.catch(() => {});
  const check = () => { if (over) throw late(); };
  const gate = (name) => (url) => Promise.race([client[name](url, check), end]);
  return { client: { getJSON: gate('getJSON'), getText: gate('getText') }, done: () => clearTimeout(timer) };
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
const pruned = new WeakMap();
/** Dọn dòng "~news:…", "~mt:…" quá hạn, tối đa mỗi giờ một lần, nhân lúc ghi đệm. */
function prune(db, now) {
  const t = now();
  if (t - (pruned.get(db) ?? -Infinity) < 3600000) return;
  pruned.set(db, t);
  const before = (days) => new Date(t - days * DAY).toISOString();
  db.prepare("DELETE FROM dict_cache WHERE pos = '' AND ((word GLOB '~news:*' AND word NOT GLOB '~news:voa-doc:*' AND fetched_at < ?) OR (word GLOB '~news:voa-doc:*' AND fetched_at < ?) OR (word GLOB '~mt:*' AND fetched_at < ?))")
    .run(before(NEWS_DAYS), before(DOC_DAYS), before(TRANSLATE_DAYS));
}
function cachePut(db, key, data, now) {
  if (!db) return;
  prune(db, now);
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
/** Chữ trong thẻ đầu tiên của một <item>; thẻ không đóng → ''. */
function tagText(item, tag) {
  for (let at = item.indexOf(`<${tag}`); at >= 0; at = item.indexOf(`<${tag}`, at + 1)) {
    if (!/[\s>]/.test(item[at + tag.length + 1] || '')) continue;
    const from = item.indexOf('>', at), to = from < 0 ? -1 : item.indexOf(`</${tag}>`, from);
    if (to < 0) return '';
    const s = item.slice(from + 1, to).trim();
    return (s.startsWith('<![CDATA[') && s.endsWith(']]>') ? s.slice(9, -3) : unescapeXml(s)).trim();
  }
  return '';
}

/**
 * Các <item> của RSS 2.0 → [{ title, link, date, author, summary, content }]; summary và content còn là HTML.
 * Quét bằng indexOf (tuyến tính cả khi thẻ không đóng); item không đóng bị bỏ, không lẫn vào item sau.
 */
export function parseRss(xml) {
  const s = String(xml || ''), out = [];
  for (let from = 0, end; (end = s.indexOf('</item>', from)) >= 0; from = end + 7) {
    const part = s.slice(from, end);
    let at = part.lastIndexOf('<item');
    while (at >= 0 && !/[\s>]/.test(part[at + 5] || '')) at = at ? part.lastIndexOf('<item', at - 1) : -1;
    if (at < 0) continue;
    const item = part.slice(at), get = (tag) => tagText(item, tag);
    out.push({ title: get('title'), link: get('link'), date: isoDay(get('pubDate')), author: clean(get('dc:creator')), summary: get('description'), content: get('content:encoded') });
  }
  return out;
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

/** Mục chuẩn { source, ephemeral? (chỉ Guardian), title, outlet, date, author, license, url, excerpt }; thiếu từ đích hoặc URL không an toàn → null. */
function toItem(src, word, { title, date, author, url, paras, license }) {
  const link = safeLink(url, src.link), excerpt = excerptAround(paras, word);
  if (!link || !excerpt) return null;
  return { source: src.id, ...(src.ephemeral ? { ephemeral: true } : {}), title: clip(clean(title), 300), outlet: src.label, date: date || '', author: clip(clean(author), 200) || src.label, license: license || src.license, url: link, excerpt };
}

// ---------- VOA Learning English ----------
/** Tin của hãng thông tấn không thuộc phạm vi công cộng dù VOA đăng lại. */
const WIRE = /Associated\s+Press|Reuters|Agence\s+France[\s\u2010-\u2015-]*Presse/i;
const WIRE_SHORT = /\b(?:AP|AFP)\b|\bA\.\s?P\.|\bA\.\s?F\.\s?P\./;
const bothWays = (html) => [clean(html), clean(String(html ?? '').replace(/<[^>]*>/g, ' '))];
/** Soi cả chữ đã bỏ thẻ (thẻ chen giữa tên) lẫn chữ coi mỗi thẻ là khoảng trắng (chữ dính nhau giữa hai đoạn). */
export function isWireCopy(html) {
  return bothWays(html).some((t) => WIRE.test(t) || WIRE_SHORT.test(t));
}

// robots.txt của VOA cấm trang tìm kiếm (/s?k=) nên chỉ đọc RSS chuyên mục: As It Is, Education, Science & Technology,
// Health & Lifestyle, All About America. Tóm tắt RSS quá ngắn để dò từ, nên chữ bài được tích dần vào bộ đệm.
const VOA_FEEDS = ['zkm-ql-vomx-tpej-rqi', 'ztmp_l-vomx-tpek-__', 'zmg_pl-vomx-tpeymtm', 'zmmpql-vomx-tpey-_q', 'zbmroml-vomx-tpeqboo_'];

/** JSON-LD của trang → { text: mọi chuỗi (để soi hãng tin), author: tên tác giả đầu tiên }; khối hỏng thì soi nguyên văn. */
function readJsonLd(page) {
  const texts = [], authors = [];
  const names = (v) => (Array.isArray(v) ? v.flatMap(names) : typeof v === 'string' ? [v] : v && typeof v === 'object' ? names(v.name) : []);
  const walk = (v) => {
    if (typeof v === 'string') texts.push(v);
    else if (v && typeof v === 'object') {
      if (!Array.isArray(v) && v.author) authors.push(...names(v.author));
      Object.values(v).forEach(walk);
    }
  };
  for (const m of page.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1])); } catch { texts.push(m[1]); }
  }
  return { text: texts.join(' \n '), author: authors.map((x) => x.trim()).filter(Boolean).join(', ') };
}

/** Phần tử bắt đầu ở at, tới thẻ đóng cân bằng (không có thì hết chuỗi). */
function elementAt(html, at) {
  const tag = (/^<([a-z][\w-]*)/i.exec(html.slice(at, at + 40)) || [])[1];
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = at;
  for (let m, depth = 0; (m = re.exec(html));) {
    depth += m[1] ? -1 : 1;
    if (!depth) return html.slice(at, re.lastIndex);
  }
  return html.slice(at);
}

/** Dòng tác giả, chi tiết đăng bài nằm ngoài #article-content: vùng từ <h1> tới thân bài, và mọi khối có lớp byline, author, publishing-details. */
function bylineHtml(page, from, end) {
  const head = page.slice(0, from), tail = page.slice(end), h1 = head.search(/<h1\b/i);
  const blocks = (part) => [...part.matchAll(/<[a-z][\w-]*\b[^>]*\b(?:class|rel|itemprop)\s*=\s*["'][^"']*(?:byline|author|publishing-details)[^"']*["'][^>]*>/gi)].slice(0, 50).map((m) => elementAt(part, m.index));
  return [h1 < 0 ? '' : head.slice(h1), ...blocks(head), ...blocks(tail)].join(' \n ').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
}

/** Trang bài VOA → { title, date, author, paras }; có chữ của hãng tin, hoặc không nhận ra thân bài → null. */
export function parseVoaArticle(html) {
  const page = String(html || '');
  const mark = page.indexOf('id="article-content"');
  if (mark < 0) return null;
  const foot = page.indexOf('class="footer-toolbar"', mark);
  const from = page.lastIndexOf('<', mark), end = foot < 0 ? page.length : page.lastIndexOf('<', foot);
  const body = page.slice(from, end).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
  const meta = (p) => (page.match(/<meta\b[^>]*>/gi) || []).filter((m) => m.includes(`"${p}"`)).map((m) => (/content="([^"]*)"/.exec(m) || [])[1] || '')[0] || '';
  const ld = readJsonLd(page);
  const title = meta('og:title');
  if (isWireCopy([title, meta('og:description'), meta('author'), ld.text, bylineHtml(page, from, end), body].join(' \n '))) return null;
  const glossary = body.search(/<h\d[^>]*>\s*(?:<[^>]+>\s*)*Words in This Story/i);
  const paras = paragraphs(glossary < 0 ? body : body.slice(0, glossary)).filter((p) => !/^_+$|^No media source/.test(p));
  return { title: clean(title), date: isoDay((/<time\b[^>]*datetime="([^"]*)"/.exec(page) || [])[1]?.slice(0, 10)), author: clean(ld.author), paras };
}

async function fromVoa(word, { client, db, now }) {
  // Đệm từng chuyên mục: một mục lỗi không chặn mục khác, và lượt bị cắt vì quá hạn vẫn tiến được
  const list = new Map();
  let complete = true, loaded = 0, feedError = null;
  for (const f of VOA_FEEDS) {
    let feed = cacheGet(db, `~news:voa-rss:${f}`, NEWS_DAYS, now);
    if (!feed || !feed.fresh) {
      try {
        const rows = parseRss(await client.getText(`https://learningenglish.voanews.com/api/${f}`))
          .filter((x) => !isWireCopy([x.title, x.author, x.summary, x.content].join(' \n ')))
          .map((x) => ({ url: safeLink(x.link, VOA_HOSTS), title: clean(x.title), date: x.date, summary: clean(x.summary) })).filter((x) => x.url);
        feed = { data: { list: rows } };
        cachePut(db, `~news:voa-rss:${f}`, feed.data, now);
      } catch (e) {
        if (!(e instanceof NetError)) throw e;
        feedError = e;
        complete = false;
      }
    }
    if (!feed) continue;
    loaded++;
    for (const x of feed.data.list) list.set(x.url, x);
  }
  if (!loaded) throw feedError;
  const re = formRe(wordForms(word)), items = [], unread = [];
  const add = (x, doc) => {
    const item = doc && toItem(SOURCE.voa, word, { url: x.url, title: doc.title || x.title, date: doc.date || x.date, author: doc.author, paras: doc.paras });
    if (item) items.push(item);
  };
  for (const x of list.values()) {
    const hit = cacheGet(db, `~news:voa-doc:${x.url}`, DOC_DAYS, now);
    if (hit && hit.fresh) add(x, hit.data.doc); else unread.push(x);
  }
  unread.sort((a, b) => re.test(`${b.title} ${b.summary}`) - re.test(`${a.title} ${a.summary}`) || b.date.localeCompare(a.date));
  let read = 0;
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
/** Bài đăng lại từ đối tác không theo CC BY của Global Voices. Thà bỏ nhầm còn hơn ghi sai giấy phép. */
const PARTNER = /(?:content|media)[-\s]+(?:sharing|partnership|partner)|partnership\s+agreement|(?:re-?published|re-?posted|cross-?posted|reproduced)\b.{0,200}?\b(?:from|permission|agreement|partnership|partner)\b|re-?print(?:ed)?\b|(?:used|published|shared)\s+(?:here\s+)?(?:with|by)\s+(?:\S+\s+){0,4}permission|(?:originally|first)\s+(?:appeared|published|posted|ran)|(?:was|were|is)\s+(?:originally\s+)?published\s+(?:originally|first)|all\s+rights\s+reserved/i;
/** Bài có lời báo đăng lại, hoặc không thấy trọn bài (thiếu content:encoded, bị cắt "[…]") nên không biết có lời báo hay không. */
export function isPartnerCopy({ title = '', author = '', summary = '', content = '' } = {}) {
  if (!clean(content) || /\[\s*(?:…|\.{3})\s*\]\s*$/.test(clean(content))) return true;
  return bothWays(`${title} \n ${author} \n ${summary} \n ${content}`).some((t) => PARTNER.test(t));
}

async function fromGlobalVoices(word, { client }) {
  const xml = await client.getText(`https://globalvoices.org/?${new URLSearchParams({ s: word, feed: 'rss2' })}`);
  if (!/<rss\b/i.test(xml)) throw fail('Global Voices trả dữ liệu không đọc được', 502, 'api');
  const items = parseRss(xml).filter((x) => !isPartnerCopy(x))
    .map((x) => toItem(SOURCE.globalvoices, word, { title: x.title, date: x.date, author: x.author, url: x.link, paras: paragraphs(x.content) }));
  return { items: items.filter(Boolean), complete: true };
}

// ---------- Wikinews ----------
/** Giấy phép theo ngày đăng: CC BY 4.0 từ 2024-12-16, trước đó CC BY 2.5 (từ 2005-09-25). */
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
    if (!date || date < WIKINEWS_CC25_FROM) continue; // không biết ngày, hoặc trước CC BY 2.5: không rõ giấy phép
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

async function oneSource(id, word, { db, fetch, now, minIntervalMs, deadlineMs, key }) {
  const [run, hosts] = RUN[id];
  const cacheKey = `~news:${id}:${word}`;
  const ram = id === 'guardian' ? guardianRam.get(fetch) || guardianRam.set(fetch, new Map()).get(fetch) : null;
  const old = ram ? null : cacheGet(db, cacheKey, NEWS_DAYS, now);
  if (old && old.fresh) return { items: old.data.items, cached: true };
  const kept = ram && ram.get(word);
  if (kept && now() - kept.at < GUARDIAN_TTL) return { items: kept.items, cached: true };
  let r;
  const gate = withDeadline(clientFor(fetch, hosts, minIntervalMs), deadlineMs);
  try { r = await run(word, { client: gate.client, db, now, key }); } catch (e) {
    if (old && e instanceof NetError) return { items: old.data.items, cached: true };
    throw e;
  } finally { gate.done(); }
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
 * → { word, src, cached, items: [{ source, ephemeral?, title, outlet, date, author, license, url, excerpt }], sources: [{ id, status: 'ok'|'error'|'no-key', cached, count, error? }] }.
 * Mọi nguồn đều lỗi thì ném NetError; lỗi một phần ghi ở sources.
 */
export async function fetchNews(word, { src = 'all', db = null, dataDir = '', fetch = globalThis.fetch, now = Date.now, minIntervalMs, deadlineMs = SOURCE_DEADLINE_MS } = {}) {
  if (!NEWS_SRC.has(src)) throw fail('nguồn báo không hợp lệ', 400, 'url');
  const shown = String(word || '').trim(), w = shown.toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ');
  if (!WORD.test(shown)) return { word: shown, src, cached: false, items: [], sources: [] };
  const key = readGuardianKey(dataDir);
  const ids = src === 'all' ? NEWS_SOURCES.map((s) => s.id) : [src];
  let firstError = null;
  const got = await Promise.all(ids.map(async (id) => {
    if (id === 'guardian' && !key) return { id, status: 'no-key', cached: false, items: [] };
    try { return { id, status: 'ok', ...(await oneSource(id, w, { db, fetch, now, minIntervalMs, deadlineMs, key })) }; } catch (e) {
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
