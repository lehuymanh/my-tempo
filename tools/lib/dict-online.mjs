/** Tra từ điển trực tuyến (Wiktionary EN/VI, Wikidata, Datamuse) qua client wikimedia.mjs; chỉ chạy khi người học đồng ý. */
import path from 'node:path';
import { wiktionaryPages, viWiktionaryPages, datamuseWords, wikidataSearch, wikidataEntities, createClient, fixtureFetch, NetError, DATAMUSE_KEY_PARAM } from './wikimedia.mjs';
import { parseWiktionaryEntry, parseViWiktionaryV2, englishPart, matchesSense, fromDatamuse, PARSER_VERSION } from './dict.mjs';
import { lookupIpa, pageTitle } from './ipa.mjs';
import { ROOT, lookupCore } from './dict-core.mjs';

/** Kết quả trực tuyến còn hạn bao lâu (ngày): quá hạn thì tra lại. */
export const CACHE_DAYS = 180;
/** Hạn tổng máy chủ chờ từ điển trực tuyến. */
export const DEADLINE_MS = 12000;

/** Tệp khoá API Datamuse của người học (du-lieu/.datamuse-key, chỉ đọc để gửi tới api.datamuse.com, không vào kho mã/gói). */
export const DATAMUSE_KEY_FILE = path.join(ROOT, 'du-lieu', '.datamuse-key');
const DATAMUSE_KEY_RE = /^[A-Za-z0-9._\x7e+/-]{8,200}={0,2}$/;
const DATAMUSE_PARAM_RE = /^[A-Za-z][A-Za-z0-9_]{0,15}$/;
// Tham số truy vấn của Datamuse: tên khoá không được đè lên chúng
const DATAMUSE_QUERY = new Set(['ml', 'sl', 'sp', 'max', 'md', 'qe', 'ipa', 'v', 'topics', 'lc', 'rc']);

/**
 * Khoá Datamuse trong tệp: dòng đầu không trống và không bắt đầu bằng "#" là khoá (chữ, số và các dấu chấm, gạch dưới, gạch nối,
 * cộng, gạch chéo, ngã; 8–200 ký tự, có thể kết thúc bằng = đệm), gửi trong tham số DATAMUSE_KEY_PARAM; hoặc "tên=khoá" khi tài
 * liệu Datamuse ghi tên tham số khác. Trả { param, value }, null (không có tệp hoặc tệp trống) hoặc { bad } khi sai dạng (khoá
 * không được gửi). KHÔNG BAO GIỜ đưa khoá, hay bất cứ phần nào của tệp, vào kết quả khác ngoài { param, value }: lời nhắn lỗi chỉ
 * nêu cách ghi tệp.
 */
export function readDatamuseKey(fs, file = DATAMUSE_KEY_FILE) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // BOM của Notepad
  const line = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
  if (!line) return null;
  if (DATAMUSE_KEY_RE.test(line)) return { param: DATAMUSE_KEY_PARAM, value: line };
  const m = /^([^=\s]+)=(\S+)$/.exec(line);
  if (m && DATAMUSE_PARAM_RE.test(m[1]) && !DATAMUSE_QUERY.has(m[1].toLowerCase()) && !/^rel_/i.test(m[1]) && DATAMUSE_KEY_RE.test(m[2])) return { param: m[1], value: m[2] };
  return { bad: 'tệp khoá Datamuse (du-lieu/.datamuse-key) sai dạng: ghi một dòng là khoá, hoặc "tên-tham-số=khoá" theo tài liệu Datamuse; chưa gửi khoá' };
}

/**
 * Máy khách riêng theo máy chủ (Wikidata như Wiktionary): Wiktionary tiếng Anh và tiếng Việt (mỗi máy chủ tối đa 10 yêu cầu/phút, như các lệnh
 * khác), Datamuse (4 yêu cầu/giây, xa dưới hạn 100.000 yêu cầu/ngày). fetch tiêm được (test: fixtureFetch).
 * datamuseKey (tuỳ chọn): { param?, value } hoặc hàm trả về nó (đọc lại tệp mỗi lần tra). Khoá nằm trong hàm, không phải thuộc
 * tính của đối tượng trả về, nên in hay ghi JSON đối tượng đó không lộ khoá.
 */
export function onlineClients({ fetch = globalThis.fetch, lastAt = null, minIntervalMs, datamuseKey = null } = {}) {
  const wiki = minIntervalMs === undefined ? {} : { minIntervalMs };
  return {
    en: createClient({ fetch, lastAt, ...wiki }),
    vi: createClient({ fetch, ...wiki }),
    wd: createClient({ fetch, ...wiki }),
    dm: createClient({ fetch, minIntervalMs: minIntervalMs === undefined ? 250 : minIntervalMs }),
    datamuseKey: typeof datamuseKey === 'function' ? datamuseKey : () => datamuseKey,
  };
}

/** Khoá Datamuse hiện có của bộ máy khách ({ param, value }); không có, hoặc tệp sai dạng ({ bad }) thì null. */
function keyOf(clients) {
  const k = clients && typeof clients.datamuseKey === 'function' ? clients.datamuseKey() : null;
  return k && typeof k.value === 'string' && k.value ? k : null;
}

/**
 * Máy khách cho lệnh dict, công cụ MCP: biến môi trường NHIP_NET_FIXTURE=<tệp.json> (test) thì dùng dữ liệu giả của
 * fixtureFetch, không bao giờ ra mạng. Trả { en, vi, wd, dm, datamuseKey, fixture, hasKey, keyProblem, requests() } (kèm calls() ở
 * chế độ giả: các URL đã hỏi, để test kiểm khoá). Khoá Datamuse đọc từ keyFile (mặc định du-lieu/.datamuse-key, đọc lại mỗi lần
 * tra); hasKey: có khoá hợp lệ; keyProblem: lời nhắn khi tệp sai dạng (không chứa khoá), '' khi ổn.
 */
export function clientsFromEnv(fs, { lastAt = null, env = process.env, keyFile = DATAMUSE_KEY_FILE } = {}) {
  const readKey = () => readDatamuseKey(fs, keyFile);
  const probe = readKey();
  const keyInfo = { hasKey: !!(probe && probe.value), keyProblem: probe && probe.bad ? probe.bad : '' };
  if (env.NHIP_NET_FIXTURE) {
    const f = fixtureFetch(JSON.parse(fs.readFileSync(env.NHIP_NET_FIXTURE, 'utf8')));
    const c = createClient({ fetch: f, minIntervalMs: 0 });
    return { en: c, vi: c, wd: c, dm: c, datamuseKey: readKey, fixture: true, ...keyInfo, requests: () => f.calls.length, calls: () => [...f.calls] };
  }
  const c = onlineClients({ lastAt, datamuseKey: readKey });
  return { ...c, fixture: false, ...keyInfo, requests: () => c.en.stats.requests + c.vi.stats.requests + c.wd.stats.requests + c.dm.stats.requests };
}

/** Quan hệ Datamuse theo từ loại: [{ rel, kind }]. Danh từ: tính từ, từ đứng trước; động từ: từ đứng sau; tính từ: danh từ đứng sau. */
export function datamuseQueries(word, pos = '') {
  const q = [{ rel: 'rel_syn', kind: 'syn' }, { rel: 'rel_ant', kind: 'ant' }];
  if (/\s/.test(String(word).trim())) return q.slice(0, 1);
  if (pos === 'n') q.push({ rel: 'rel_jjb', kind: 'jjb' }, { rel: 'rel_bgb', kind: 'bgb' });
  else if (pos === 'v') q.push({ rel: 'rel_bga', kind: 'bga' });
  else if (pos === 'adj') q.push({ rel: 'rel_jja', kind: 'jja' });
  else if (!pos) q.push({ rel: 'rel_jjb', kind: 'jjb' }, { rel: 'rel_bga', kind: 'bga' });
  return q;
}

const cacheKey = (word, pos) => `${String(word).trim().toLowerCase()}|${pos || ''}`;
const fresh = (hit, now) => !!(hit && hit.at && hit.data && hit.data.pv === PARSER_VERSION && now - Date.parse(hit.at) < CACHE_DAYS * 86400000);

/** Hạn tổng cho một lượt tra: race(p) lỗi khi quá ms; ms rỗng thì không hạn. */
function deadline(ms) {
  if (!ms) return { race: (p) => p, done() {} };
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new NetError(`quá ${ms / 1000} giây chờ từ điển trực tuyến`)), ms); });
  late.catch(() => {});
  return { race: (p) => Promise.race([p, late]), done: () => clearTimeout(timer) };
}

/** Bản tiếng Anh của từng từ; trang chỉ có "alt sp" thì theo đúng một bước tới trang đích. */
async function english(client, todo, gate) {
  const pages = await gate.race(wiktionaryPages(client, [...new Set(todo.map((it) => pageTitle(it.word)))]));
  const out = new Map(todo.map((it) => {
    const text = pages.get(pageTitle(it.word)) || '';
    return [it, { text, wikt: parseWiktionaryEntry(text, it.word.trim()), failed: false }];
  }));
  const hops = [...out].filter(([, x]) => x.wikt.alt);
  if (!hops.length) return out;
  let targets = null;
  try { targets = await gate.race(wiktionaryPages(client, [...new Set(hops.map(([, x]) => pageTitle(x.wikt.alt.title)))])); } catch (error) {
    for (const [, x] of hops) Object.assign(x, { failed: true, error });
    return out;
  }
  for (const [it, x] of hops) {
    const { title, anchor } = x.wikt.alt;
    const text = targets.get(pageTitle(title)) || '';
    x.text = englishPart(text, anchor);
    x.wikt = parseWiktionaryEntry(text, it.word.trim(), { anchor });
    delete x.wikt.alt;
  }
  return out;
}

/** 2C: nhãn tiếng Việt của Wikidata cho danh từ, chỉ khi mô tả tiếng Anh khớp một nghĩa. */
async function fromWikidata(client, word, nouns, gate) {
  const ids = await gate.race(wikidataSearch(client, word, 'en', { limit: 5 }));
  if (!ids.length) return null;
  const entities = await gate.race(wikidataEntities(client, ids));
  const w = word.toLowerCase();
  for (const id of ids) {
    const e = entities.get(id);
    if (!e || !e.vi || e.vi.toLowerCase() === w || ![e.en, ...e.enAliases].some((x) => String(x).toLowerCase() === w)) continue;
    if (e.desc && matchesSense(e.desc, nouns)) return { en: e.desc, vi: e.vi };
  }
  return null;
}

/** Phiên âm từng từ loại, đọc từ chính trang vừa tải (không gọi mạng thêm). */
async function pronFor(word, text, positions) {
  const title = pageTitle(word);
  const pages = async (titles) => titles.map((t) => [t, t === title ? text : '']);
  const byPos = {};
  for (const pos of positions) {
    const r = (await lookupIpa(null, [{ word, pos }], { accent: 'us', pages })).get(word);
    const us = r && r.ipa && r.accent !== 'uk' ? r.ipa : '';
    const uk = r ? (r.accent2 === 'uk' && r.ipa2) || (r.accent === 'uk' && r.ipa) || '' : '';
    byPos[pos] = { us, uk, safe: !!(us || uk), usSource: us ? 'wiktionary' : '', ukSource: uk ? 'wiktionary' : '' };
  }
  return { byPos };
}

/** Đồng nghĩa, trái nghĩa, collocation của Datamuse: chỉ khi có khoá (bắt buộc từ 1/2/2027); lỗi thì bỏ phần đó. */
async function fromDatamuseAll(client, it, key) {
  const out = { syn: [], ant: [], colloc: [] };
  let ok = true;
  if (!key) return { out, ok };
  const word = it.word.trim().toLowerCase();
  for (const q of datamuseQueries(it.word, it.pos)) {
    let json;
    try { json = await datamuseWords(client, { [q.rel]: word }, { key }); } catch (e) {
      if (!(e instanceof NetError)) throw e;
      ok = false;
      if (e.status === 401 || e.status === 403) break;
      continue;
    }
    const r = fromDatamuse(json, q.kind, word);
    if (q.kind === 'syn') out.syn = r; else if (q.kind === 'ant') out.ant = r; else out.colloc.push(...r);
  }
  return { out, ok };
}

/**
 * Tra trực tuyến nhiều từ: items [{ word, pos }] → Map word → { pv, wikt, vi, datamuse, wikidata?, pron?, missing? }.
 * cache (tuỳ chọn): { get(key) → { at, data } | undefined, set(key, value) } khoá "word|pos"; còn hạn và đúng pv thì không
 * gọi mạng; tra lại lỗi thì dùng bản cũ. deadlineMs: hạn tổng, cho phép trả thiếu một nguồn (missing, không đệm).
 * core: lõi offline (khớp mô tả Wikidata, từ loại để tính IPA); ipa: tính pron theo từ loại; wikidata: tra thêm 2C.
 * Lỗi mạng không còn gì để trả thì ném NetError.
 */
export async function lookupOnline(clients, items, { cache = null, now = Date.now, deadlineMs = 0, core = null, ipa = false, wikidata: withWikidata = false } = {}) {
  const out = new Map();
  const todo = [], old = new Map();
  for (const it of items) {
    const hit = cache && cache.get(cacheKey(it.word, it.pos));
    if (fresh(hit, now())) out.set(it.word, hit.data);
    else { todo.push(it); if (hit && hit.data) old.set(it, hit.data); }
  }
  if (!todo.length) return out;
  const gate = deadline(deadlineMs);
  try {
    const [enR, viR] = await Promise.allSettled([
      english(clients.en, todo, gate),
      gate.race(viWiktionaryPages(clients.vi, [...new Set(todo.map((it) => pageTitle(it.word)))])),
    ]);
    const failed = enR.status === 'rejected' ? enR.reason : viR.status === 'rejected' ? viR.reason : null;
    if (failed && (!deadlineMs || (enR.status === 'rejected' && viR.status === 'rejected'))) {
      if (todo.some((it) => !old.has(it))) throw failed;
      for (const it of todo) out.set(it.word, old.get(it));
      return out;
    }
    const key = keyOf(clients);
    for (const it of todo) {
      const en = (enR.status === 'fulfilled' && enR.value.get(it)) || { text: '', wikt: parseWiktionaryEntry(''), failed: true };
      const wikt = en.wikt;
      delete wikt.alt;
      const vi = { senses: viR.status === 'fulfilled' ? parseViWiktionaryV2(viR.value.get(pageTitle(it.word)) || '').senses : [] };
      const missing = [...(en.failed ? ['en'] : []), ...(viR.status === 'rejected' ? ['vi'] : [])];
      if (missing.length && old.has(it)) { out.set(it.word, old.get(it)); continue; }
      const c = core ? lookupCore(core, it.word, it.pos) : null;
      let wikidata = null;
      const nouns = [...wikt.senses, ...((c && c.senses) || [])].filter((s) => s.pos === 'n');
      if (withWikidata && !missing.length && nouns.length && !(wikt.translations || []).some((t) => t.pos === 'n') && !vi.senses.some((s) => s.pos === 'n')) {
        try { wikidata = await fromWikidata(clients.wd, it.word.trim(), nouns, gate); } catch (e) {
          if (!(e instanceof NetError)) throw e;
          missing.push('wikidata');
        }
      }
      const dm = await fromDatamuseAll(clients.dm, it, key);
      const data = { pv: PARSER_VERSION, wikt, vi, datamuse: dm.out, ...(wikidata ? { wikidata } : {}), ...(missing.length ? { missing } : {}) };
      if (ipa) {
        const positions = [...new Set([it.pos, ...((c && c.pos) || []), ...wikt.senses.map((s) => s.pos), ...vi.senses.map((s) => s.pos)].filter(Boolean))];
        data.pron = await pronFor(it.word.trim(), en.text, positions);
      }
      out.set(it.word, data);
      if (cache && !missing.length && dm.ok) cache.set(cacheKey(it.word, it.pos), { at: new Date(now()).toISOString(), data });
    }
    return out;
  } finally { gate.done(); }
}

/** Bộ đệm trong một tệp JSON (lệnh dict khi không có máy chủ: .tmp/dict-cache.json). */
export function fileCache(fs, file) {
  let items = {};
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (j && j.items && typeof j.items === 'object') items = j.items; } catch { /* chưa có */ }
  return {
    get: (k) => items[k],
    set: (k, v) => { items[k] = v; },
    save() {
      try { fs.mkdirSync(file.replace(/[\\/][^\\/]+$/, ''), { recursive: true }); fs.writeFileSync(file, `${JSON.stringify({ version: 1, items })}\n`); } catch { /* không bắt buộc */ }
    },
  };
}
