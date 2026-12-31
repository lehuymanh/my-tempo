/** Merriam-Webster (khoá riêng của người học) và câu trích GOV.UK (OGL v3.0); máy chủ riêng, không dùng ALLOWED_HOSTS. */
import fs from 'node:fs';
import path from 'node:path';
import { createClient, plainText, NetError } from './wikimedia.mjs';
import { PARSER_VERSION } from './dict.mjs';
import { dictRank } from './dict-core.mjs';

export const MW_HOSTS = ['www.dictionaryapi.com', 'media.merriam-webster.com'];
export const GOV_HOSTS = ['www.gov.uk'];
export const MW_BAD_KEY = 'Khoá MW không hợp lệ cho bộ này';
export const OGL_CREDIT = 'Contains public sector information licensed under the Open Government Licence v3.0.';

const clients = new WeakMap();
/** Một máy khách cho mỗi cặp (fetch, danh sách máy chủ), giữ giãn cách giữa các lượt. */
function clientFor(fetch, hosts, minIntervalMs = 250) {
  const map = clients.get(fetch) || new Map();
  clients.set(fetch, map);
  const key = `${hosts.join()}|${minIntervalMs}`;
  if (!map.has(key)) map.set(key, createClient({ fetch, hosts, minIntervalMs, timeoutMs: 8000, maxRetries: 0 }));
  return map.get(key);
}

const fail = (message, status, code) => Object.assign(new NetError(message, { code, status }), { status });

// ---------- Khoá MW ----------
const MW_KEY = /^(learners|collegiate)\s*=\s*([A-Za-z0-9-]{8,80})$/;

/** Khoá trong <dataDir>/.mw-key hoặc .mw-key.txt (dòng "learners=…", "collegiate=…"), đọc lại mỗi lần gọi. */
export function readMwKeys(dataDir) {
  const out = { learners: '', collegiate: '' };
  if (!dataDir) return out;
  for (const name of ['.mw-key', '.mw-key.txt']) {
    let text;
    try { text = fs.readFileSync(path.join(dataDir, name), 'utf8'); } catch { continue; }
    for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
      const m = MW_KEY.exec(line.trim());
      if (m && !out[m[1]]) out[m[1]] = m[2];
    }
  }
  return out;
}

export function mwHasKey(dataDir) {
  const k = readMwKeys(dataDir);
  return { learners: !!k.learners, collegiate: !!k.collegiate };
}

// ---------- Mục MW ----------
/** Bỏ mã định dạng {bc}, {it}, {sx|…}… của MW. */
export function cleanMw(text) {
  return String(text || '')
    .replace(/\{(dx|dx_def|dx_ety|ma)\}[\s\S]*?\{\/\1\}/g, '')
    .replace(/\{ldquo\}/g, '“').replace(/\{rdquo\}/g, '”')
    .replace(/\{(?:sx|a_link|d_link|i_link|et_link|mat|dxt)\|([^|}]*)[^}]*\}/g, '$1')
    .replace(/^\s*\{bc\}/, '').replace(/\s*\{bc\}/g, ': ')
    .replace(/\{[^{}]*\}/g, '')
    .replace(/\s+/g, ' ').replace(/^[\s:]+|[\s:]+$/g, '');
}

/** Câu ví dụ đầu tiên trong một nhánh "dt" (kể cả nằm trong "uns", "snote"). */
function firstVis(node) {
  if (!Array.isArray(node)) return '';
  if (node[0] === 'vis' && Array.isArray(node[1])) return cleanMw(node[1][0] && node[1][0].t);
  for (const x of node) { const v = firstVis(x); if (v) return v; }
  return '';
}

/** Mọi nghĩa { def, example } của một mục, theo thứ tự trong "def[].sseq". */
function mwSenses(entry) {
  const out = [];
  const walk = (node) => {
    if (!Array.isArray(node)) return;
    if ((node[0] === 'sense' || node[0] === 'sen') && node[1] && !Array.isArray(node[1])) {
      const dt = node[1].dt || [];
      const def = cleanMw(dt.filter((x) => x[0] === 'text').map((x) => x[1]).join(' '));
      if (def) out.push({ def, example: firstVis(dt) });
      return;
    }
    node.forEach(walk);
  };
  for (const d of entry.def || []) walk(d.sseq);
  if (!out.length) for (const def of entry.shortdef || []) if (cleanMw(def)) out.push({ def: cleanMw(def), example: '' });
  return out;
}

const headword = (e) => String((e.hwi && e.hwi.hw) || '').replace(/\*/g, '');

/** Lọc đúng đầu mục, tối đa 3 nghĩa cộng cả các mục; ký hiệu "mw" của Collegiate không phải IPA nên bỏ. */
function mwEntries(json, word, set) {
  const w = word.toLowerCase();
  const all = json.filter((e) => e && typeof e === 'object' && e.meta);
  const base = (e) => String(e.meta.id || '').split(':')[0].toLowerCase();
  let hit = all.filter((e) => base(e) === w || headword(e).toLowerCase() === w);
  if (!hit.length) hit = all.filter((e) => (e.meta.stems || []).some((x) => String(x).toLowerCase() === w));
  if (!hit.length) hit = all.slice(0, 1);
  const out = [];
  let room = 3;
  for (const e of hit) {
    const senses = mwSenses(e).slice(0, room);
    if (!senses.length) continue;
    const prs = (e.hwi && e.hwi.prs) || [];
    const ipa = set === 'learners' ? (prs.find((p) => p.ipa) || {}).ipa || '' : '';
    const sound = prs.find((p) => p.sound && p.sound.audio);
    out.push({ hw: headword(e), pos: String(e.fl || ''), ipa: ipa ? `/${ipa}/` : '', audio: sound ? sound.sound.audio : '', senses });
    room -= senses.length;
    if (!room) break;
  }
  return out;
}

/** Một lượt gọi API; không đưa URL (mang khoá) hay thân phản hồi vào lời lỗi. */
async function mwGet(client, set, word, key) {
  let buf;
  try {
    buf = await client.getBinary(`https://www.dictionaryapi.com/api/v3/references/${set}/json/${encodeURIComponent(word)}?key=${encodeURIComponent(key)}`, { maxBytes: 2 * 1024 * 1024 });
  } catch (e) {
    throw fail(`không tra được Merriam-Webster${e.status ? ` (HTTP ${e.status})` : ': lỗi mạng'}`, 502, 'network');
  }
  const text = buf.toString('utf8');
  let json;
  try { json = JSON.parse(text); } catch {
    throw /^\s*</.test(text) ? fail('Merriam-Webster trả dữ liệu không đọc được', 502, 'api') : fail(MW_BAD_KEY, 502, 'key');
  }
  if (!Array.isArray(json)) throw fail('Merriam-Webster trả dữ liệu không đọc được', 502, 'api');
  return json;
}

/**
 * Tra MW: Learner's trước, Collegiate khi Learner's không có mục và có khoá thứ hai.
 * → { set, suggestions: [], entries: [{ hw, pos, ipa, audio, senses: [{ def, example }] }] }; chưa có khoá thì set ''.
 */
export async function lookupMw(word, { dataDir, fetch = globalThis.fetch, minIntervalMs } = {}) {
  const keys = readMwKeys(dataDir);
  const w = String(word || '').trim();
  let first = null;
  if (w) {
    const client = clientFor(fetch, MW_HOSTS, minIntervalMs);
    for (const set of ['learners', 'collegiate']) {
      if (!keys[set]) continue;
      const json = await mwGet(client, set, w, keys[set]);
      const entries = mwEntries(json, w, set);
      if (entries.length) return { set, suggestions: [], entries };
      first ||= { set, suggestions: json.filter((x) => typeof x === 'string').slice(0, 8), entries: [] };
    }
  }
  return first || { set: '', suggestions: [], entries: [] };
}

// ---------- Âm thanh MW ----------
export const MW_AUDIO_NAME = /^[A-Za-z0-9_'-]{1,64}$/;
const AUDIO_MAX = 512 * 1024, AUDIO_TTL = 60000, AUDIO_KEEP = 10;
const audioCache = new WeakMap();
const audioInFlight = new WeakMap();

export const mwAudioSub = (f) => (f.startsWith('bix') ? 'bix' : f.startsWith('gg') ? 'gg' : /^[^a-z]/i.test(f) ? 'number' : f[0]);

/** Tải MP3 của MW, chỉ giữ trong RAM ≤ 60 giây, ≤ 10 tệp → Buffer. */
export async function fetchMwAudio(f, { fetch = globalThis.fetch, minIntervalMs } = {}) {
  const name = String(f || '');
  if (!MW_AUDIO_NAME.test(name)) throw fail('tên tệp âm thanh không hợp lệ', 400, 'url');
  const kept = audioCache.get(fetch) || new Map();
  audioCache.set(fetch, kept);
  if (kept.has(name)) return kept.get(name).buf;
  const inFlight = audioInFlight.get(fetch) || new Map();
  audioInFlight.set(fetch, inFlight);
  // Nhiều yêu cầu cùng tệp khi chưa có đệm (Range của trình duyệt) dùng chung một lượt tải
  if (!inFlight.has(name)) inFlight.set(name, loadMwAudio(name, kept, { fetch, minIntervalMs }).finally(() => inFlight.delete(name)));
  return inFlight.get(name);
}

/** Một lượt tải MP3 rồi cất vào đệm RAM. */
async function loadMwAudio(name, kept, { fetch, minIntervalMs }) {
  let buf;
  try {
    buf = await clientFor(fetch, MW_HOSTS, minIntervalMs).getBinary(`https://media.merriam-webster.com/audio/prons/en/us/mp3/${mwAudioSub(name)}/${name}.mp3`, { maxBytes: AUDIO_MAX });
  } catch (e) {
    if (e.status === 404) throw fail('không có tệp âm thanh này', 404, 'http');
    throw fail(e.code === 'size' ? 'tệp âm thanh quá lớn' : 'không tải được âm thanh Merriam-Webster', 502, e.code);
  }
  while (kept.size >= AUDIO_KEEP) { const k = kept.keys().next().value; clearTimeout(kept.get(k).timer); kept.delete(k); }
  const timer = setTimeout(() => kept.delete(name), AUDIO_TTL);
  timer.unref?.();
  kept.set(name, { buf, timer });
  return buf;
}

// ---------- Tách và lọc câu: dùng chung TA.dictRank ----------
export const splitSentences = (text) => [...dictRank().splitSentences(text)];
/** Chấm một câu theo hồ sơ "press" → { ok, score, why }. */
export const gdexPress = (sentence, opts = {}) => ({ ...dictRank().gdexToeicV2(sentence, { ...opts, profile: 'press' }) });
export const isDuplicate = (a, b) => dictRank().isDuplicate(a, b);

// ---------- GOV.UK ----------
const GOV_DAYS = 180, GOV_PAGES = 4, GOV_ITEMS = 2;
const PRESS_WORD = /^[A-Za-z][A-Za-z'’ -]{0,59}$/;

/** Các khối chữ của một trang Content API ("details.body", "details.parts[].body"). */
function pageText(page) {
  const d = (page && page.details) || {};
  const html = (b) => (typeof b === 'string' ? b : Array.isArray(b) ? (b.find((x) => x && x.content_type === 'text/html') || {}).content || '' : '');
  return [d.body, ...(d.parts || []).map((p) => p && p.body)].map(html).join('\n')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .split(/<\/(?:p|li|h[1-6]|div|tr|td|th|ul|ol|blockquote)>|<br\s*\/?>/i).map(plainText).filter(Boolean).join('\n');
}

function wordForms(word) {
  const w = word.toLowerCase();
  if (/\s/.test(w)) return [w];
  const y = /[^aeiou]y$/.test(w);
  return [...new Set([w, y ? `${w.slice(0, -1)}ies` : /(s|x|z|ch|sh)$/.test(w) ? `${w}es` : `${w}s`,
    y ? `${w.slice(0, -1)}ied` : /e$/.test(w) ? `${w}d` : `${w}ed`, /[^e]e$/.test(w) ? `${w.slice(0, -1)}ing` : `${w}ing`])];
}

/**
 * Câu GOV.UK cho một từ: 1 lượt tìm + tối đa 4 trang, đệm dict_cache với pos "~govuk".
 * → { word, cached, label, credit, items: [≤ 2 { sentence, en, title, url, published, outlet, license, origin }] }.
 */
export async function fetchGovUk(word, { db = null, fetch = globalThis.fetch, now = Date.now, minIntervalMs } = {}) {
  const w = String(word || '').trim();
  const out = (items, cached) => ({ word: w, cached, label: 'Văn bản chính phủ Anh', credit: OGL_CREDIT, items });
  if (!PRESS_WORD.test(w)) return out([], false);
  const key = w.toLowerCase();
  const row = db && db.prepare("SELECT json, fetched_at AS at FROM dict_cache WHERE word = ? AND pos = '~govuk'").get(key);
  let old = null;
  if (row) { try { old = JSON.parse(row.json); } catch { /* bản hỏng: tra lại */ } }
  if (old && old.pv === PARSER_VERSION && now() - Date.parse(row.at) < GOV_DAYS * 86400000) return out(old.items, true);
  const client = clientFor(fetch, GOV_HOSTS, minIntervalMs);
  let search;
  try {
    search = await client.getJSON(`https://www.gov.uk/api/search.json?${new URLSearchParams({ q: key, count: '10', fields: 'title,link,public_timestamp' })}`);
  } catch (e) {
    if (old) return out(old.items, true);
    throw e;
  }
  const hits = ((search && search.results) || []).filter((r) => r && /^\/(?!\/)/.test(r.link || '')).slice(0, GOV_PAGES);
  const forms = wordForms(key);
  const found = [];
  let complete = true;
  for (const hit of hits) {
    let page;
    try { page = await client.getJSON(`https://www.gov.uk/api/content${encodeURI(hit.link)}`); } catch (e) {
      if (!(e instanceof NetError)) throw e;
      if (e.status !== 404 && e.status !== 410) complete = false;
      continue;
    }
    let best = null;
    for (const sentence of splitSentences(pageText(page))) {
      const r = gdexPress(sentence, { forms });
      if (r.ok && r.score >= 12 && (!best || r.score > best.score)) best = { sentence, score: r.score };
    }
    if (!best) continue;
    found.push({
      score: best.score,
      item: {
        sentence: best.sentence, en: best.sentence, title: plainText(page.title || hit.title), url: `https://www.gov.uk${encodeURI(hit.link)}`,
        published: String(page.public_updated_at || hit.public_timestamp || '').slice(0, 10), outlet: 'GOV.UK', license: 'OGL-3.0', origin: 'auto',
      },
    });
  }
  if (!complete && old) return out(old.items, true);
  const items = [];
  for (const { item } of found.sort((a, b) => b.score - a.score)) {
    if (items.length < GOV_ITEMS && !items.some((x) => isDuplicate(x.sentence, item.sentence))) items.push(item);
  }
  if (db && complete) {
    db.prepare("INSERT INTO dict_cache (word, pos, json, fetched_at) VALUES (?, '~govuk', ?, ?) ON CONFLICT(word, pos) DO UPDATE SET json = excluded.json, fetched_at = excluded.fetched_at")
      .run(key, JSON.stringify({ pv: PARSER_VERSION, items }), new Date(now()).toISOString());
  }
  return out(items, false);
}
