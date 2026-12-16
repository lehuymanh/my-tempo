/**
 * Tra trực tuyến cho khối "dict" (docs/luu-tru/ke-hoach-v3.md §A1): Wiktionary tiếng Anh, vi.wiktionary (50 trang một yêu cầu)
 * và Datamuse (đồng nghĩa, trái nghĩa, collocation có điểm) qua máy khách của tools/lib/wikimedia.mjs (danh sách máy chủ
 * cho phép, header chung không có dữ liệu cá nhân; chỉ gửi đúng từ tiếng Anh cần tra).
 * GỌI MẠNG: ứng dụng chỉ gọi khi người học bấm "Tra trực tuyến" hoặc bật trong Cài đặt; lệnh dict --online và công cụ MCP
 * online: true chỉ khi người học đồng ý.
 */
import path from 'node:path';
import { wiktionaryPages, viWiktionaryPages, datamuseWords, createClient, fixtureFetch, NetError, DATAMUSE_KEY_PARAM } from './wikimedia.mjs';
import { parseWiktionaryEntry, parseViWiktionary, fromDatamuse } from './dict.mjs';
import { pageTitle } from './ipa.mjs';
import { ROOT } from './dict-core.mjs';

/** Kết quả trực tuyến còn hạn bao lâu (ngày): quá hạn thì tra lại. */
export const CACHE_DAYS = 180;

/**
 * Tệp khoá API Datamuse của người học (docs/luu-tru/ke-hoach-v3.md mục 10, quyết định 10): du-lieu/.datamuse-key. Từ 1/1/2027 Datamuse bắt
 * buộc khoá; tới hết 2026 không cần (không có tệp thì không gửi khoá). Máy chủ Nhip.cmd đọc tệp trong thư mục dữ liệu của nó
 * (--data), lệnh dict và công cụ MCP đọc tệp ở đây (du-lieu/ của dự án). Tệp nằm trong du-lieu/ nên không đưa vào kho mã, không
 * vào gói Windows; agent không đọc tệp này, chỉ công cụ đọc và gửi khoá tới api.datamuse.com.
 */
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
 * Ba máy khách riêng theo máy chủ: Wiktionary tiếng Anh và tiếng Việt (mỗi máy chủ tối đa 10 yêu cầu/phút, như các lệnh
 * khác), Datamuse (4 yêu cầu/giây, xa dưới hạn 100.000 yêu cầu/ngày). fetch tiêm được (test: fixtureFetch).
 * datamuseKey (tuỳ chọn): { param?, value } hoặc hàm trả về nó (đọc lại tệp mỗi lần tra). Khoá nằm trong hàm, không phải thuộc
 * tính của đối tượng trả về, nên in hay ghi JSON đối tượng đó không lộ khoá.
 */
export function onlineClients({ fetch = globalThis.fetch, lastAt = null, minIntervalMs, datamuseKey = null } = {}) {
  const wiki = minIntervalMs === undefined ? {} : { minIntervalMs };
  return {
    en: createClient({ fetch, lastAt, ...wiki }),
    vi: createClient({ fetch, ...wiki }),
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
 * fixtureFetch, không bao giờ ra mạng. Trả { en, vi, dm, datamuseKey, fixture, hasKey, keyProblem, requests() } (kèm calls() ở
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
    return { en: c, vi: c, dm: c, datamuseKey: readKey, fixture: true, ...keyInfo, requests: () => f.calls.length, calls: () => [...f.calls] };
  }
  const c = onlineClients({ lastAt, datamuseKey: readKey });
  return { ...c, fixture: false, ...keyInfo, requests: () => c.en.stats.requests + c.vi.stats.requests + c.dm.stats.requests };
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
const fresh = (hit, now) => !!(hit && hit.at && now - Date.parse(hit.at) < CACHE_DAYS * 86400000);

/**
 * Tra trực tuyến nhiều từ: items [{ word, pos }] → Map word → { wikt, vi, datamuse: { syn, ant, colloc } }.
 * cache (tuỳ chọn): { get(key) → { at, data } | undefined, set(key, value) } khoá "word|pos"; còn hạn thì không gọi mạng.
 * Lỗi mạng (NetError) ném ra để nơi gọi dừng gọn và giữ phần offline.
 */
export async function lookupOnline(clients, items, { cache = null, now = Date.now } = {}) {
  const out = new Map();
  const todo = [];
  for (const it of items) {
    const hit = cache && cache.get(cacheKey(it.word, it.pos));
    if (fresh(hit, now())) out.set(it.word, hit.data); else todo.push(it);
  }
  if (!todo.length) return out;
  const key = keyOf(clients);
  const titles = [...new Set(todo.map((it) => pageTitle(it.word)))];
  const en = await wiktionaryPages(clients.en, titles);
  const vi = await viWiktionaryPages(clients.vi, titles);
  for (const it of todo) {
    const data = {
      wikt: parseWiktionaryEntry(en.get(pageTitle(it.word)) || '', it.word.trim()),
      vi: parseViWiktionary(vi.get(pageTitle(it.word)) || ''),
      datamuse: { syn: [], ant: [], colloc: [] },
    };
    for (const q of datamuseQueries(it.word, it.pos)) {
      let json;
      try { json = await datamuseWords(clients.dm, { [q.rel]: it.word.trim().toLowerCase() }, { key }); } catch (e) {
        // Từ 1/1/2027 Datamuse bắt buộc khoá: 401, 403 thường là thiếu khoá, khoá sai hoặc sai tên tham số (chưa kiểm chứng với tài liệu)
        if (e instanceof NetError && (e.status === 401 || e.status === 403)) {
          throw new NetError(`${e.message}: Datamuse từ chối yêu cầu (từ 2027 cần khoá API); ${key
            ? 'kiểm tra khoá trong du-lieu/.datamuse-key và tên tham số theo tài liệu Datamuse (ghi "tên-tham-số=khoá" trong tệp)'
            : 'tạo khoá rồi lưu vào du-lieu/.datamuse-key'}`, { code: e.code, status: e.status });
        }
        throw e;
      }
      const r = fromDatamuse(json, q.kind, it.word.trim().toLowerCase());
      if (q.kind === 'syn') data.datamuse.syn = r; else if (q.kind === 'ant') data.datamuse.ant = r; else data.datamuse.colloc.push(...r);
    }
    out.set(it.word, data);
    if (cache) cache.set(cacheKey(it.word, it.pos), { at: new Date(now()).toISOString(), data });
  }
  return out;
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
