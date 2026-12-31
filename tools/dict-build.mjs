#!/usr/bin/env node
/**
 * Dựng tất định lõi từ điển offline data/tu-dien-loi.js và NOTICE (tải nguồn qua client wikimedia.mjs, hỏi trước trừ --yes).
 * Dùng: node tools/dict-build.mjs [--src dir] [--yes] [--no-download] [--khong-bai-hoc] [--out tệp.js]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { createClient, NetError } from './lib/wikimedia.mjs';
import { readZip } from './lib/zip.mjs';
import { xlsxToMarkdown } from './lib/xlsx.mjs';
import { fromArpabet, fromBritfone, normalizeIpa, validateIpa } from './lib/ipa.mjs';
import { serializeCore, stripMarks, CORE_VERSION } from './lib/dict-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Máy chủ của các nguồn từ điển (chỉ dùng cho lệnh này; danh sách chung ALLOWED_HOSTS không đổi). */
export const SOURCE_HOSTS = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com', 'raw.githubusercontent.com',
  'www.newgeneralservicelist.com', 'newgeneralservicelist.com', 'static1.squarespace.com'];

const NGSL_SITE = 'https://www.newgeneralservicelist.com';
/**
 * Nguồn: need = tệp cần (tên có thể gặp trong thư mục nguồn, theo thứ tự); download = tải gì, lưu tên gì.
 * optional: thiếu vẫn dựng được (chỉ thiếu trường tương ứng). extra: nguồn bổ sung, báo thiếu riêng (missingExtra).
 */
export const SOURCES = [
  {
    id: 'oewn', name: 'Open English WordNet 2026 (WNDB)', version: '2026', license: 'CC BY 4.0', home: 'https://github.com/globalwordnet/english-wordnet',
    // Có bản cũ vẫn tải bản 2026; không tải được thì dựng bằng bản 2024 (phiên bản ghi theo tên thư mục)
    prefer: /2026$/,
    need: [{ key: 'dir', dir: true, probe: 'data.noun', find: ['oewn2026', 'oewn/oewn2026', 'english-wordnet-2026/oewn2026', 'oewn2024', 'oewn/oewn2024', 'english-wordnet-2024/oewn2024'] }],
    download: [{ url: 'https://github.com/globalwordnet/english-wordnet/releases/download/2026-edition/english-wordnet-2026.zip', save: 'english-wordnet-2026.zip', unzip: true }],
  },
  {
    id: 'oewn-cnt', name: 'Open English WordNet 2024, tệp cntlist (số lần gắn nghĩa; gói 2026 không kèm)', version: '2024', license: 'CC BY 4.0', home: 'https://github.com/globalwordnet/english-wordnet',
    optional: true, extra: true,
    need: [{ key: 'cntlist', find: ['oewn2024/cntlist', 'oewn/oewn2024/cntlist', 'english-wordnet-2024/oewn2024/cntlist', 'cntlist'] }],
    download: [{ url: 'https://github.com/globalwordnet/english-wordnet/releases/download/2024-edition/english-wordnet-2024.zip', save: 'english-wordnet-2024.zip', unzip: true }],
  },
  {
    id: '2of12id', name: '2of12id (Alt12Dicts, Alan Beale; gói của Kevin Atkinson)', version: '2020.12.07', license: 'thông báo bản quyền AGID (tự do, giữ thông báo)', home: 'http://wordlist.aspell.net/',
    need: [{ key: 'file', find: ['2of12id.txt', 'alt12dicts/2of12id.txt'] }],
    download: [{ url: 'https://raw.githubusercontent.com/en-wl/wordlist/master/alt12dicts/2of12id.txt', save: '2of12id.txt' }],
  },
  {
    id: 'agid', name: 'AGID, Automatically Generated Inflection Database (Kevin Atkinson)', version: 'rev. 4', license: 'tự do, giữ thông báo bản quyền', home: 'http://wordlist.aspell.net/other/',
    need: [{ key: 'infl', find: ['agid-infl.txt', 'infl.txt', 'agid/infl.txt'] }, { key: 'readme', find: ['agid-readme.txt', 'agid/README', 'README-agid'], optional: true }],
    download: [
      { url: 'https://raw.githubusercontent.com/staticshock/wordlist/master/agid/infl.txt', save: 'agid-infl.txt' },
      { url: 'https://raw.githubusercontent.com/staticshock/wordlist/master/agid/README', save: 'agid-readme.txt' },
    ],
  },
  {
    id: 'cmudict', name: 'CMU Pronouncing Dictionary', version: 'cmusphinx/cmudict master', license: 'BSD 2 điều khoản', home: 'https://github.com/cmusphinx/cmudict',
    need: [{ key: 'dict', find: ['cmudict.dict', 'src/cmudict.dict'] }, { key: 'license', find: ['cmudict-LICENSE', 'cmudict-LICENSE.txt', 'src/cmudict-LICENSE.txt'], optional: true }],
    download: [
      { url: 'https://raw.githubusercontent.com/cmusphinx/cmudict/master/cmudict.dict', save: 'cmudict.dict' },
      { url: 'https://raw.githubusercontent.com/cmusphinx/cmudict/master/LICENSE', save: 'cmudict-LICENSE' },
    ],
  },
  {
    id: 'britfone', name: 'Britfone (Jose Llarena)', version: '3.0.1', license: 'MIT', home: 'https://github.com/JoseLlarena/Britfone',
    need: [{ key: 'csv', find: ['britfone.main.3.0.1.csv', 'britfone-main.csv', 'src/britfone-main.csv'] }, { key: 'readme', find: ['britfone-README.md', 'src/britfone-README.md'], optional: true }],
    download: [
      { url: 'https://raw.githubusercontent.com/JoseLlarena/Britfone/master/britfone.main.3.0.1.csv', save: 'britfone.main.3.0.1.csv' },
      { url: 'https://raw.githubusercontent.com/JoseLlarena/Britfone/master/README.md', save: 'britfone-README.md' },
    ],
  },
  {
    id: 'wikipron', name: 'WikiPron, tiếng Anh–Anh (broad), trích từ Wiktionary', version: 'CUNY-CL/wikipron master', license: 'CC BY-SA 4.0', home: 'https://github.com/CUNY-CL/wikipron',
    optional: true, extra: true,
    need: [{ key: 'tsv', find: ['eng_latn_uk_broad.tsv', 'wikipron/eng_latn_uk_broad.tsv'] }],
    download: [{ url: 'https://raw.githubusercontent.com/CUNY-CL/wikipron/master/data/scrape/tsv/eng_latn_uk_broad.tsv', save: 'eng_latn_uk_broad.tsv' }],
  },
  {
    id: 'cefrj', name: 'CEFR-J Wordlist (Tono Laboratory, TUFS; qua Open Language Profiles)', version: '1.5', license: 'dùng tự do (cả thương mại), phải trích dẫn', home: 'https://github.com/openlanguageprofiles/olp-en-cefrj',
    need: [{ key: 'csv', find: ['cefrj-vocabulary-profile-1.5.csv', 'cefrj.csv'] }, { key: 'readme', find: ['olp-readme.md', 'olp-en-cefrj-README.md'], optional: true }],
    download: [
      { url: 'https://raw.githubusercontent.com/openlanguageprofiles/olp-en-cefrj/master/cefrj-vocabulary-profile-1.5.csv', save: 'cefrj-vocabulary-profile-1.5.csv' },
      { url: 'https://raw.githubusercontent.com/openlanguageprofiles/olp-en-cefrj/master/README.md', save: 'olp-readme.md' },
    ],
  },
  {
    id: 'octanove', name: 'Octanove Vocabulary Profile C1/C2 (Octanove Labs)', version: '1.0', license: 'CC BY-SA 4.0', home: 'https://github.com/openlanguageprofiles/olp-en-cefrj',
    need: [{ key: 'csv', find: ['octanove-vocabulary-profile-c1c2-1.0.csv', 'octanove.csv'] }],
    download: [{ url: 'https://raw.githubusercontent.com/openlanguageprofiles/olp-en-cefrj/master/octanove-vocabulary-profile-c1c2-1.0.csv', save: 'octanove-vocabulary-profile-c1c2-1.0.csv' }],
  },
  {
    id: 'gb', name: 'Google Books Ngram, 1-gram tiếng Anh, 10.000 từ đầu (orgtre/google-books-ngram-frequency)', version: 'v3 (2020)', license: 'CC BY 3.0 (Google Books Ngram)', home: 'https://github.com/orgtre/google-books-ngram-frequency',
    need: [{ key: 'csv', find: ['1grams_english.csv', 'google-books/1grams_english.csv'] }],
    download: [{ url: 'https://raw.githubusercontent.com/orgtre/google-books-ngram-frequency/main/ngrams/1grams_english.csv', save: '1grams_english.csv' }],
  },
  // Danh sách từ của newgeneralservicelist.com: trang chặn tải tự động ở một số mạng; thiếu thì vẫn dựng được
  ...[
    ['tsl', 'TOEIC Service List (TSL)', 'CC BY-SA 4.0', 'toeic-service-list', ['TSL_12_stats.csv', 'TSL_1.2_stats.csv', 'TSL_1.2_lemmatized_for_teaching.csv'], /(^|[^a-z])(tsl|toeic)/i],
    ['ngsl', 'New General Service List (NGSL)', 'CC BY 3.0', 'new-general-service-list', ['NGSL_12_stats.csv', 'NGSL_1.2_stats.csv', 'NGSL_1.2_lemmatized_for_teaching.csv'], /(^|[^a-z])ngsl/i],
    ['bsl', 'Business Service List (BSL)', 'CC BY-SA 4.0', 'business-service-list', ['BSL_120_stats.csv', 'BSL_1.20_stats.csv', 'BSL_1.2_stats.csv', 'BSL_120_lemmatized_for_teaching.csv'], /(^|[^a-z])bsl/i],
    ['nawl', 'New Academic Word List (NAWL)', 'CC BY-SA 4.0', 'nawl-new-academic-word-list', ['NAWL_12_stats.csv', 'NAWL_1.2_stats.csv', 'NAWL_1.2_lemmatized_for_teaching.csv'], /(^|[^a-z])nawl/i],
  ].map(([id, name, license, page, files, re]) => ({
    id, name, version: '1.2', license, home: `${NGSL_SITE}/${page}`, optional: true, list: true, pattern: re,
    need: [{ key: 'file', find: files, pattern: re }],
    download: files.slice(0, 2).map((f) => ({ url: `${NGSL_SITE}/s/${f}`, save: f, any: true })),
  })),
];

// ---------- Tìm, tải nguồn ----------
const exists = (p) => { try { fs.statSync(p); return true; } catch { return false; } };

/** Đường dẫn các tệp của một nguồn trong thư mục src: { key: path } hoặc null khi thiếu tệp bắt buộc. */
export function locate(src, source) {
  const out = {};
  for (const n of source.need) {
    let hit = n.find.map((f) => path.join(src, f)).find((p) => (n.dir ? exists(path.join(p, n.probe)) : exists(p) && fs.statSync(p).isFile()));
    if (!hit && n.pattern && exists(src)) {
      const f = fs.readdirSync(src).filter((x) => n.pattern.test(x) && /\.(csv|xlsx|txt)$/i.test(x)).sort()[0];
      if (f) hit = path.join(src, f);
    }
    if (hit) out[n.key] = hit;
    else if (!n.optional) return null;
  }
  return out;
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** Tải các nguồn còn thiếu vào src. Trả { got: [id], failed: [{ id, why }] }. */
async function download(src, missing, { client, log }) {
  fs.mkdirSync(src, { recursive: true });
  const got = [], failed = [];
  for (const s of missing) {
    let ok = false, why = '';
    for (const d of s.download) {
      try {
        log(`  tải ${s.id}: ${d.url}`);
        const buf = await client.getBinary(d.url, { maxBytes: 64 * 1024 * 1024 });
        if (d.unzip) {
          const srcRoot = path.resolve(src);
          for (const [name, data] of readZip(buf)) {
            // Chặn zip-slip kiểu Windows (\, ổ đĩa C:, đường dẫn tuyệt đối, .., NUL)
            if (!name || name.includes('\0') || name.includes('\\') || /^[a-zA-Z]:/.test(name) || path.posix.isAbsolute(name) || path.win32.isAbsolute(name)) continue;
            if (name.endsWith('/')) continue;
            const parts = name.split('/');
            if (parts.some((x) => x === '..' || x === '' || x === '.')) continue;
            const dest = path.resolve(srcRoot, ...parts);
            const relDest = path.relative(srcRoot, dest);
            if (!relDest || relDest.startsWith('..') || path.isAbsolute(relDest)) continue;
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.writeFileSync(dest, data);
          }
        } else fs.writeFileSync(path.join(src, d.save), buf);
        ok = true;
        if (d.any) break; // danh sách từ: một tệp là đủ
      } catch (e) {
        why = e instanceof NetError ? e.message : String(e.message || e);
        if (!d.any) break;
      }
    }
    if (ok && locate(src, s)) got.push(s.id); else failed.push({ id: s.id, why: why || 'tải xong nhưng không thấy tệp cần' });
  }
  return { got, failed };
}

// ---------- Đọc nguồn ----------
/** CSV (RFC 4180 tối giản: ngoặc kép, dấu phẩy trong ô, xuống dòng CRLF) → mảng hàng. */
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const t = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** Khoá lemma: chữ thường, nháy thẳng, một dấu cách; chỉ chữ Latin (kể cả có dấu), nháy, gạch nối, dấu cách. Không hợp lệ → ''. */
export function lemmaKey(w) {
  const k = String(w || '').normalize('NFC').trim().toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
  return /^\p{Script=Latin}(?:[\p{Script=Latin}' -]*\p{Script=Latin})?$/u.test(k) ? k : '';
}

const APP_POS = ['n', 'v', 'adj', 'adv', 'prep', 'conj'];
const CEFR_POS = { noun: 'n', verb: 'v', vern: 'v', adjective: 'adj', adverb: 'adv', preposition: 'prep', conjunction: 'conj' };
const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/** CEFR-J hoặc Octanove (headword,pos,CEFR,…): Map lemma → { level (thấp nhất), pos: Set }. "a/b" là hai biến thể. */
export function parseCefr(text, map = new Map()) {
  const rows = parseCsv(text);
  const h = (rows[0] || []).map((x) => x.trim().toLowerCase());
  const iw = h.indexOf('headword'), ip = h.indexOf('pos'), il = h.findIndex((x) => x === 'cefr');
  if (iw < 0 || il < 0) return map;
  for (const r of rows.slice(1)) {
    const level = String(r[il] || '').trim().toUpperCase();
    if (!CEFR_LEVELS.includes(level)) continue;
    const pos = CEFR_POS[String(r[ip] || '').trim().toLowerCase()] || '';
    for (const v of String(r[iw] || '').split('/')) {
      const k = lemmaKey(v);
      if (!k) continue;
      const cur = map.get(k) || { level, pos: new Set() };
      if (CEFR_LEVELS.indexOf(level) < CEFR_LEVELS.indexOf(cur.level)) cur.level = level;
      if (pos) cur.pos.add(pos);
      map.set(k, cur);
    }
  }
  return map;
}

/** Google Books 1-gram (ngram,freq,cumshare): Map từ (chữ thường, chỉ hàng viết thường) → hạng (1…). */
export function parseGoogleBooks(text) {
  const out = new Map();
  let rank = 0;
  for (const r of parseCsv(text).slice(1)) {
    const w = String(r[0] || '').trim();
    rank++;
    if (!/^[a-z][a-z'-]*$/.test(w) || out.has(w)) continue;
    out.set(w, rank);
  }
  return out;
}

/** Tệp văn bản UTF-8; không phải UTF-8 hợp lệ thì đọc windows-1252 (TSL gốc ghi é là byte 0xE9). */
function decodeText(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}

/** Danh sách từ TSL, NGSL, BSL, NAWL (.csv hoặc .xlsx): cột lemma/word/headword; hạng = cột rank hoặc thứ tự hàng. */
export function parseWordList(buf, name) {
  let rows;
  if (/\.xlsx$/i.test(name)) {
    const x = xlsxToMarkdown(buf);
    rows = ((x.sheets.find((s) => !s.hidden) || x.sheets[0] || {}).rows || []).map((r) => r.map((c) => (c ? String(c.text || '') : '')));
  } else rows = parseCsv(decodeText(buf));
  // Hàng tiêu đề: có ô đúng là Lemma, Word, Headword (dòng tên danh sách như "TSL 1.2" ở trên thì bỏ qua)
  const isHead = (c) => /^(lemma|word|headword)s?$/i.test(String(c).trim());
  const hi = rows.findIndex((r) => r.some(isHead));
  const head = hi >= 0 ? rows[hi].map((c) => String(c).trim().toLowerCase()) : [];
  const iw = hi >= 0 ? head.findIndex(isHead) : 0;
  const ir = head.findIndex((c) => /^rank\b/.test(c));
  const out = new Map();
  let n = 0;
  for (const r of rows.slice(hi + 1)) {
    const k = lemmaKey(String(r[iw] || '').replace(/\*+$/, ''));
    if (!k) continue;
    n++;
    const rank = ir >= 0 && /^\d+$/.test(String(r[ir]).trim()) ? Number(String(r[ir]).trim()) : n;
    if (!out.has(k)) out.set(k, rank);
  }
  return out;
}

// --- Dạng biến đổi ---
const SLOT_NAMES = { V3: ['pa', 'ing', 's'], V4: ['pa', 'pp', 'ing', 's'], N: ['pl'], A: ['cmp', 'sup'] };

/** Một ô của 2of12id ("abode (abided)", "dying {expire} | -dieing {shape}", "~informations") → { forms: [...], uncountable }. */
function slot2of12(raw) {
  const alts = raw.replace(/\{[^}]*\}/g, ' ').split('|').map((x) => x.trim()).filter(Boolean);
  const forms = [];
  let uncountable = false, countable = false;
  for (const alt of alts) {
    for (const tok of alt.replace(/[()]/g, ' ').split(/[\s/]+/).filter(Boolean)) {
      if (/^[-@]/.test(tok)) continue; // rất hiếm, cổ
      const t = tok.replace(/^~/, '');
      if (tok.startsWith('~')) uncountable = true; else countable = true;
      if (/^[a-zA-Z][a-zA-Z'-]*$/.test(t) && !forms.includes(t)) forms.push(t);
    }
  }
  return { forms, uncountable: uncountable && !countable };
}

/**
 * 2of12id: "word POS[ {nghĩa}]: ô  ô  ô" (ô cách nhau hai dấu cách). Map word → { V: [[...]...], N, A, u } (mỗi ô là danh
 * sách dạng, dạng đầu là chính). Dòng bắt đầu bằng "-" (cách dùng hiếm) chỉ dùng khi từ không có dòng thường.
 */
export function parse2of12id(text) {
  const lines = new Map(); // word → { pos → [{ labeled, rare, slots }] }
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^([-+]?)([a-z][a-z'-]*) ([VNA])( \{[^}]*\})?:(.*)$/.exec(line);
    if (!m) continue;
    const [, mark, word, pos, label, rest] = m;
    const byPos = lines.get(word) || {};
    (byPos[pos] ||= []).push({ labeled: !!label, rare: mark === '-', slots: rest.trim() ? rest.trim().split(/\s{2,}/).map(slot2of12) : [] });
    lines.set(word, byPos);
  }
  const out = new Map();
  for (const [word, byPos] of lines) {
    const e = {};
    for (const [pos, list] of Object.entries(byPos)) {
      // Dòng chính: dòng thường không nhãn nghĩa (bad A: worse worst, không phải bad A {slang}); dòng khác thêm làm biến thể
      const ordered = [...list].sort((a, b) => Number(a.rare) - Number(b.rare) || Number(a.labeled) - Number(b.labeled));
      const [main, ...extra] = ordered;
      if (pos === 'N' && (!main.slots.length || main.slots[0].uncountable)) e.u = 1;
      if (!main.slots.length) continue;
      const slots = main.slots.map((s) => [...s.forms]);
      for (const x of extra) x.slots.forEach((s, i) => { if (slots[i]) for (const f of s.forms) if (!slots[i].includes(f)) slots[i].push(f); });
      e[pos] = slots;
    }
    out.set(word, e); // cả từ không có dạng biến đổi (aback A:) vẫn là từ thông dụng
  }
  return out;
}

/** Một dạng của AGID: "foci 1", "focussed 1", "AAs?", "lay {recline}" → { form, tags, level } hoặc null. */
function agidEntry(raw) {
  const m = /^([A-Za-z][A-Za-z'-]*)([~<!?]*)(?: ([\d.]+))?(?: \{[^}]*\})?$/.exec(raw.trim());
  return m ? { form: m[1], tags: m[2], level: m[3] ? Number(m[3]) : 0 } : null;
}

/** AGID infl.txt: "word POS[?]: dạng, dạng 1 | dạng | …" → Map word → { V, N, A } (bỏ từ loại "?", dạng "?", "!", "~", mức ≥ 2). */
export function parseAgid(text) {
  const out = new Map();
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^([a-z][a-z'-]*) ([VNA])(\?)?: (.*)$/.exec(line);
    if (!m || m[3]) continue;
    const [, word, pos, , rest] = m;
    const slots = rest.split(' | ').map((slot) => slot.split(', ').map(agidEntry)
      .filter((x) => x && !/[?!~]/.test(x.tags) && x.level < 2)
      .sort((a, b) => Math.floor(a.level) - Math.floor(b.level))
      .map((x) => x.form));
    if (slots.some((s) => !s.length)) continue;
    const e = out.get(word) || {};
    if (!e[pos]) e[pos] = slots;
    out.set(word, e);
  }
  return out;
}

// Dạng chính mà 2of12id xếp sau (AGID README: "people" là số nhiều thường dùng của "person")
const PRIMARY = { person: { pl: 'people' } };

/** Dạng biến đổi của một từ (từ 2of12id hoặc AGID) → f của lõi { pl, s, pa, pp, ing, cmp, sup, x, u } hoặc null. */
export function coreForms(e, lemma) {
  if (!e) return null;
  const f = {};
  const variants = new Set();
  const take = (key, list) => {
    const forms = (list || []).filter(Boolean);
    if (!forms.length) return;
    f[key] = forms[0];
    forms.slice(1).forEach((x) => variants.add(x));
  };
  if (e.N && e.N.length) take('pl', e.N[0]);
  if (e.V && e.V.length) {
    if (e.V.length >= 8) { // be: was were been being am are is are
      take('pa', e.V[0]); take('pp', e.V[2]); take('ing', e.V[3]); take('s', e.V[6]);
      [e.V[1], e.V[4], e.V[5], e.V[7]].flat().forEach((x) => x && variants.add(x));
    } else {
      const names = e.V.length === 4 ? SLOT_NAMES.V4 : SLOT_NAMES.V3;
      e.V.slice(0, names.length).forEach((s, i) => take(names[i], s));
    }
  }
  if (e.A && e.A.length >= 2) { take('cmp', e.A[0]); take('sup', e.A[1]); }
  for (const [k, v] of Object.entries(PRIMARY[lemma] || {})) if (f[k] && f[k] !== v && variants.has(v)) { variants.delete(v); variants.add(f[k]); f[k] = v; }
  if (f.pp && f.pp === f.pa) delete f.pp;
  for (const k of ['pl', 's', 'pa', 'pp', 'ing', 'cmp', 'sup']) if (f[k] === lemma && k !== 'pl') delete f[k];
  const x = [...variants].filter((v) => v !== lemma && !Object.values(f).includes(v)).sort();
  if (x.length) f.x = x;
  if (e.u) { f.u = 1; delete f.pl; }
  return Object.keys(f).length ? f : null;
}

// --- WordNet (WNDB) ---
const FILE_POS = { noun: 'n', verb: 'v', adj: 'a', adv: 'r' };
const TYPE_POS = { n: 'n', v: 'v', a: 'adj', s: 'adj', r: 'adv' };
const PTR_FILE = { n: 'n', v: 'v', a: 'a', s: 'a', r: 'r' };
const SENSE_TYPE = { 1: 'n', 2: 'v', 3: 'a', 4: 'r', 5: 'a' };
const cleanWord = (w) => w.replace(/\([a-z]+\)$/, '').replace(/_/g, ' ').toLowerCase();

/**
 * Đọc thư mục WNDB: { synsets: Map(filePos+offset → synset), index: { n|v|a|r: Map(lemma → [offset…]) }, count(lemma, key), exc }.
 * cntlist: tệp số lần gắn nghĩa dùng khi thư mục không kèm (OEWN 2026).
 */
export function loadWordNet(dir, { cntlist = '' } = {}) {
  const synsets = new Map();
  for (const [name, fp] of Object.entries(FILE_POS)) {
    for (const line of fs.readFileSync(path.join(dir, `data.${name}`), 'utf8').split('\n')) {
      if (!/^\d{8} /.test(line)) continue;
      const bar = line.indexOf(' | ');
      const head = (bar >= 0 ? line.slice(0, bar) : line).trim().split(' ');
      const gloss = bar >= 0 ? line.slice(bar + 3).trim() : '';
      const wCnt = parseInt(head[3], 16);
      let i = 4;
      const raw = [];
      for (let k = 0; k < wCnt; k++, i += 2) raw.push(head[i].replace(/\([a-z]+\)$/, ''));
      const words = raw.map(cleanWord);
      const sortedWords = raw.slice().sort().map(cleanWord);
      const pCnt = parseInt(head[i], 10);
      i++;
      const ptrs = [];
      for (let k = 0; k < pCnt; k++, i += 4) {
        const st = head[i + 3] || '0000';
        ptrs.push({ sym: head[i], key: `${PTR_FILE[head[i + 2]]}${head[i + 1]}`, src: parseInt(st.slice(0, 2), 16), tgt: parseInt(st.slice(2), 16) });
      }
      synsets.set(`${fp}${head[0]}`, { key: `${fp}${head[0]}`, type: head[2], words, sortedWords, ptrs, gloss });
    }
  }
  // Số thứ tự từ trong con trỏ từ vựng (+, !, \) đếm theo thứ tự trên dòng (OEWN 2026) hoặc theo lemma gốc đã sắp theo mã ký
  // tự (OEWN 2024): chọn cách nối được nhiều cặp phái sinh cùng gốc hơn (đo: 96% so với 58% ở cả hai bản)
  let bySort = 0, byLine = 0;
  for (const s of synsets.values()) {
    for (const p of s.ptrs) {
      const t = p.sym === '+' && p.src && p.tgt ? synsets.get(p.key) : null;
      if (!t) continue;
      const fits = (k) => { const a = s[k][p.src - 1], b = t[k][p.tgt - 1]; return a && b && sameFamily(a, b) ? 1 : 0; };
      bySort += fits('sortedWords');
      byLine += fits('words');
    }
  }
  for (const s of synsets.values()) s.ptrWords = bySort > byLine ? s.sortedWords : s.words;
  const index = {};
  for (const [name, fp] of Object.entries(FILE_POS)) {
    const m = new Map();
    for (const line of fs.readFileSync(path.join(dir, `index.${name}`), 'utf8').split('\n')) {
      if (!line || line.startsWith(' ')) continue;
      const p = line.trim().split(' ');
      const pc = parseInt(p[3], 10);
      m.set(cleanWord(p[0]), p.slice(4 + pc + 2).filter((x) => /^\d{8}$/.test(x)).map((o) => `${fp}${o}`));
    }
    index[fp] = m;
  }
  // Số lần gắn nghĩa: cntlist theo khoá nghĩa (index.sense nối khoá nghĩa với synset)
  const cnt = new Map();
  const own = path.join(dir, 'cntlist');
  const cntFile = exists(own) ? own : cntlist;
  if (cntFile) {
    for (const line of fs.readFileSync(cntFile, 'utf8').split('\n')) {
      const p = line.trim().split(' ');
      if (p.length >= 2 && /^\d+$/.test(p[0])) cnt.set(p[1], Number(p[0]));
    }
  }
  const counts = new Map();
  if (exists(path.join(dir, 'index.sense'))) {
    for (const line of fs.readFileSync(path.join(dir, 'index.sense'), 'utf8').split('\n')) {
      const p = line.trim().split(' ');
      if (p.length < 4) continue;
      const m = /^(.+)%(\d):/.exec(p[0]);
      if (!m) continue;
      const k = `${cleanWord(m[1])}\t${SENSE_TYPE[m[2]]}${p[1]}`;
      counts.set(k, cnt.has(p[0]) ? cnt.get(p[0]) : Number(p[3]) || 0);
    }
  }
  const exc = new Map(); // từ gốc → [dạng bất quy tắc]
  for (const name of Object.keys(FILE_POS)) {
    const f = path.join(dir, `${name}.exc`);
    if (!exists(f)) continue;
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      const [form, ...bases] = line.trim().split(' ').map(cleanWord);
      if (!form || !bases.length) continue;
      for (const b of bases) if (b !== form) exc.set(b, [...new Set([...(exc.get(b) || []), form])]);
    }
  }
  const occ = new Map(); // từ → [{ s, k }]
  for (const s of synsets.values()) s.ptrWords.forEach((w, i) => { const l = occ.get(w) || []; l.push({ s, k: i + 1 }); occ.set(w, l); });
  // Liên kết phái sinh (+) và quan hệ "thuộc về"/"từ tính từ" (\) giữa từng từ, cả hai chiều
  const links = new Map();
  const link = (a, b, pos) => { const m = links.get(a) || new Map(); if (!m.has(`${b}|${pos}`)) m.set(`${b}|${pos}`, [b, pos]); links.set(a, m); };
  for (const s of synsets.values()) {
    for (const p of s.ptrs) {
      if ((p.sym !== '+' && p.sym !== '\\') || !p.src || !p.tgt) continue;
      const t = synsets.get(p.key);
      const a = s.ptrWords[p.src - 1], b = t && t.ptrWords[p.tgt - 1];
      if (!a || !b) continue;
      link(a, b, TYPE_POS[t.type]);
      link(b, a, TYPE_POS[s.type]);
    }
  }
  return { synsets, index, count: (w, key) => counts.get(`${w}\t${key}`) || 0, exc, occ, links };
}

// ---------- Dựng lõi ----------
const SUFFIX_TABLE = ['ation', 'ition', 'tion', 'sion', 'ion', 'ment', 'ness', 'ity', 'ive', 'ative', 'able', 'ible', 'al', 'ial', 'ful', 'less',
  'ous', 'ious', 'ly', 'ily', 'ize', 'ise', 'ify', 'en', 'ant', 'ent', 'ance', 'ence', 'ism', 'ist', 'ic', 'ical', 'er', 'or', 'ee', 'ery', 'ary',
  'y', 'ing', 'ship', 'hood', 'age', 'ure'];
const commonPrefix = (a, b) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };
const stemOf = (w) => w.replace(/(e|y)$/, '');
/** Hai từ cùng họ: chung gốc ≥ 4 chữ, hoặc một từ = gốc từ kia + hậu tố quen (act → action, pay → payment). */
export function sameFamily(a, b) {
  if (commonPrefix(a, b) >= 4) return true;
  const ok = (x, y) => SUFFIX_TABLE.some((s) => y === `${x}${s}` || y === `${stemOf(x)}${s}` || y === `${stemOf(x)}i${s}`);
  return ok(a, b) || ok(b, a);
}
const POS_ORDER = (p) => (APP_POS.indexOf(p) < 0 ? 9 : APP_POS.indexOf(p));
const cut = (s, n) => { const t = s.replace(/\s+/g, ' ').trim(); if (t.length <= n) return t; const c = t.slice(0, n - 1); return `${c.slice(0, Math.max(c.lastIndexOf(' '), n - 20)).replace(/[,;:\s]+$/, '')}…`; };

/** Giới hạn của lõi (để tệp nằm trong 2–5 MB). */
export const LIMITS = { family: 8, synonyms: 8, antonyms: 6, gloss: 120, sensesFirst: 2, sensesOther: 1, posWithGloss: 3, examples: 2, example: 90, pronW: 2 };

/**
 * Dựng đối tượng lõi từ các nguồn đã đọc. s: { wn?, two?, agid?, cmu?, brit?, wiki?, cefr?, gb?, lists?: { tsl, ngsl, bsl, nawl },
 * content?: [từ…] }. Trả { core, stats }.
 */
export function buildCore(s, { sources = {} } = {}) {
  const wn = s.wn || null;
  const two = s.two || new Map(), agid = s.agid || new Map(), cefr = s.cefr || new Map(), gb = s.gb || new Map();
  const lists = s.lists || {};
  const cmu = s.cmu || new Map(), brit = s.brit || new Map(), wiki = s.wiki || new Map();
  const isOewn = (w) => !!(wn && ['n', 'v', 'a', 'r'].some((p) => wn.index[p].has(w)));
  const english = (w) => isOewn(w) || two.has(w) || cefr.has(w) || cmu.has(w);
  // Từ thông dụng (2of12id: có trong ít nhất 2/12 từ điển; CEFR; Google Books 10.000): lọc đồng nghĩa, họ từ hiếm
  const common = (x) => x.split(/[ -]/).every((y) => two.has(y) || cefr.has(y) || gb.has(y));
  // Dạng biến đổi → lemma (để từ trong Google Books như "years" quy về "year")
  const formOf = new Map();
  for (const src of [two, agid]) {
    for (const [w, e] of src) {
      for (const p of ['N', 'V', 'A']) for (const slot of e[p] || []) for (const f of slot) if (f !== w && !formOf.has(f)) formOf.set(f, w);
    }
  }
  const lemmas = new Map(); // khoá → nguồn
  const add = (k, from) => { if (!k) return; const x = lemmas.get(k) || new Set(); x.add(from); lemmas.set(k, x); };
  for (const k of cefr.keys()) add(k, 'cefr');
  for (const [k, list] of Object.entries(lists)) for (const w of (list || new Map()).keys()) add(w, k);
  for (const w of gb.keys()) {
    if (formOf.has(w) && !isOewn(w) && !cefr.has(w)) continue; // dạng biến đổi: hạng tính cho lemma
    if (english(w)) add(w, 'gb');
  }
  let fromContent = 0;
  for (const raw of s.content || []) {
    const k = lemmaKey(raw);
    if (!k) continue;
    const before = lemmas.size;
    if (!k.includes(' ')) add(k, 'content');
    else {
      if (isOewn(k)) add(k, 'content');
      for (const part of k.split(/[ -]/)) if (part.length > 1 && english(part)) add(part, 'content');
    }
    fromContent += lemmas.size - before;
  }
  // Hạng Google Books của lemma: hạng tốt nhất của chính nó và các dạng biến đổi của nó
  const gbBest = new Map();
  for (const [w, r] of gb) {
    for (const k of [w, formOf.get(w)].filter(Boolean)) if (!gbBest.has(k) || gbBest.get(k) > r) gbBest.set(k, r);
  }

  const stats = { lemmas: 0, pos: 0, forms: 0, uncountable: 0, family: 0, synonyms: 0, antonyms: 0, glosses: 0, examples: 0, cefr: 0, gb: 0, us: 0, uk: 0, ukw: 0, fromContent };
  const listKey = { tsl: 't', ngsl: 'ng', bsl: 'b', nawl: 'nw' };
  const w = {};
  for (const k of [...lemmas.keys()].sort()) {
    const e = {};
    // Mục có dấu (résumé) mà WordNet chỉ ghi dạng không dấu: tra theo dạng đó, chỉ lấy danh từ ("resume" động từ là từ khác)
    const nounOnly = !!wn && !isOewn(k) && stripMarks(k) !== k;
    const wk = nounOnly ? stripMarks(k) : k;
    // Từ loại: WordNet (xếp theo số lần gắn nghĩa), CEFR, 2of12id/AGID
    const score = new Map();
    if (wn) {
      for (const [fp, p] of [['n', 'n'], ['v', 'v'], ['a', 'adj'], ['r', 'adv']]) {
        const keys = nounOnly && p !== 'n' ? null : wn.index[fp].get(wk);
        if (!keys) continue;
        score.set(p, (score.get(p) || 0) + 1 + keys.reduce((a, key) => a + wn.count(wk, key), 0));
      }
    }
    // Từ loại có trong CEFR-J/Octanove lên trước (despite: giới từ, dù WordNet chỉ có danh từ)
    for (const p of (cefr.get(k) || { pos: new Set() }).pos) score.set(p, (score.get(p) || 0) + 1e6);
    const fe = two.get(k) || agid.get(k);
    if (fe) { if (fe.N || fe.u) score.set('n', (score.get('n') || 0) + 0.1); if (fe.V) score.set('v', (score.get('v') || 0) + 0.1); }
    const pos = [...score.keys()].sort((a, b) => score.get(b) - score.get(a) || POS_ORDER(a) - POS_ORDER(b));
    if (pos.length) { e.p = pos; stats.pos++; }
    // Dạng biến đổi: 2of12id → AGID → WordNet .exc (chỉ dạng bất quy tắc, làm biến thể)
    let f = coreForms(two.get(k) || agid.get(k), k);
    if (!f && wn && wn.exc.has(k)) f = { x: [...wn.exc.get(k)].sort() };
    if (!f && nounOnly && (coreForms(two.get(wk) || agid.get(wk), wk) || {}).pl === `${wk}s`) f = { pl: `${k}s` };
    if (f && f.u && pos[0] !== 'n') { delete f.u; if (!Object.keys(f).length) f = null; } // "không đếm được" chỉ cho từ chính là danh từ
    if (f) { e.f = f; stats.forms++; if (f.u) stats.uncountable++; }
    const inflected = new Set([k, ...Object.values(f || {}).flat().filter((x) => typeof x === 'string')]);
    if (nounOnly) [...inflected].forEach((x) => inflected.add(stripMarks(x)));
    // Từ chức năng (CEFR chỉ ghi mạo từ, đại từ, số từ, trợ động từ…): nghĩa WordNet của chúng là nghĩa khác hẳn
    // (a = angstrom, it = công nghệ thông tin) nên không lấy
    const functionWord = cefr.has(k) && !cefr.get(k).pos.size;
    if (wn && !functionWord) {
      // Synset của từng từ loại: nghĩa nhiều lần gắn (cntlist) trước, cùng số lần thì theo thứ tự của index
      const sensesOf = (fp) => (wn.index[fp].get(wk) || []).map((key, i) => ({ key, i, c: wn.count(wk, key) })).sort((a, b) => b.c - a.c || a.i - b.i);
      // Họ từ: liên kết trực tiếp, rồi liên kết của các từ đó khi chung gốc ≥ 5 chữ
      const fam = new Map();
      const direct = [...(wn.links.get(k) || new Map()).values()];
      for (const [x, p] of direct) fam.set(`${x}|${p}`, [x, p]);
      for (const [x] of direct) for (const [y, p] of (wn.links.get(x) || new Map()).values()) if (commonPrefix(k, y) >= 5) fam.set(`${y}|${p}`, [y, p]);
      const family = [...fam.values()]
        .filter(([x, p]) => x !== k && !/[ -]/.test(x) && sameFamily(k, x) && (!inflected.has(x) || p === 'n') && APP_POS.includes(p) && common(x))
        .sort((a, b) => POS_ORDER(a[1]) - POS_ORDER(b[1]) || (gbBest.get(a[0]) || 1e9) - (gbBest.get(b[0]) || 1e9) || a[0].localeCompare(b[0]))
        .filter(([x], i, all) => all.findIndex(([y]) => y === x) === i) // một từ một lần, giữ từ loại đứng đầu
        .slice(0, LIMITS.family);
      if (family.length) { e.fa = family; stats.family++; }
      // Đồng nghĩa: các từ cùng synset, nghĩa thường gặp trước; trong một nghĩa theo số lần gắn nghĩa (cntlist). Chỉ lấy
      // nghĩa đầu của mỗi từ loại và các nghĩa có số lần gắn > 0 (bỏ nghĩa hiếm như go = "Adam"), chỉ từ thông dụng
      const cands = [];
      for (const p of pos) {
        const fp = { n: 'n', v: 'v', adj: 'a', adv: 'r' }[p];
        if (!fp || (nounOnly && p !== 'n')) continue;
        sensesOf(fp).slice(0, 4).forEach(({ key, c }, r) => {
          const syn = wn.synsets.get(key);
          if (!syn || (r > 0 && !c)) return;
          syn.words.forEach((x) => { if (x !== k && !inflected.has(x) && common(x)) cands.push({ x, r, c: wn.count(x, key) }); });
        });
      }
      const synonyms = [...new Set(cands.sort((a, b) => a.r - b.r || b.c - a.c || a.x.localeCompare(b.x)).map((c) => c.x))].slice(0, LIMITS.synonyms);
      if (synonyms.length) { e.sy = synonyms; stats.synonyms++; }
      const ants = [];
      for (const { s: syn, k: idx } of wn.occ.get(k) || []) {
        for (const p of syn.ptrs) {
          if (p.sym !== '!' || p.src !== idx) continue;
          const t = wn.synsets.get(p.key);
          const x = t && t.ptrWords[p.tgt - 1];
          if (x && x !== k && !ants.includes(x) && common(x)) ants.push(x);
        }
      }
      if (ants.length) { e.an = ants.slice(0, LIMITS.antonyms); stats.antonyms++; }
      // Định nghĩa: 2 nghĩa đầu của từ loại chính, 1 nghĩa đầu của từ loại khác (tối đa 3 từ loại); ví dụ có chứa từ
      const g = {};
      const examples = [];
      const hasWord = (t) => [...inflected].some((x) => new RegExp(`(^|[^a-z])${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`, 'i').test(t));
      pos.filter((p) => (nounOnly ? p === 'n' : ['n', 'v', 'adj', 'adv'].includes(p))).slice(0, LIMITS.posWithGloss).forEach((p, pi) => {
        const fp = { n: 'n', v: 'v', adj: 'a', adv: 'r' }[p];
        const defs = [];
        sensesOf(fp).map((x) => x.key).slice(0, 3).forEach((key, r) => {
          const syn = wn.synsets.get(key);
          if (!syn) return;
          const def = syn.gloss.split(/;\s*"|"/)[0].replace(/[;\s]+$/, '').trim();
          if (def && r < (pi ? LIMITS.sensesOther : LIMITS.sensesFirst)) defs.push(cut(def, LIMITS.gloss));
          for (const m of syn.gloss.matchAll(/"([^"]{8,})"/g)) {
            const ex = m[1].trim();
            if (ex.length <= LIMITS.example && hasWord(ex) && !examples.includes(ex)) examples.push(ex);
          }
        });
        if (defs.length) g[p] = defs;
      });
      if (Object.keys(g).length) { e.g = g; stats.glosses++; }
      if (examples.length) { e.x = examples.slice(0, LIMITS.examples); stats.examples++; }
    }
    // Mức độ
    const l = {};
    if (cefr.has(k)) { l.c = cefr.get(k).level; stats.cefr++; }
    if (gbBest.has(k)) { l.gb = gbBest.get(k); stats.gb++; }
    for (const [name, list] of Object.entries(lists)) if (list && list.has(k)) l[listKey[name]] = list.get(k);
    if (Object.keys(l).length) e.l = l;
    // Phiên âm nhân chứng: CMUdict (Mỹ), Britfone (Anh), đã đổi sang quy ước đích và kiểm tra hợp lệ
    const pr = {};
    const conv = (list, fn, acc) => [...new Set((list || []).map(fn).filter((x) => x && !validateIpa(x, acc).some((q) => q.level === 'error')))].map((x) => x.replace(/^\/|\/$/g, ''));
    const us = conv(cmu.get(k), fromArpabet, 'us');
    const uk = conv(brit.get(k), fromBritfone, 'uk');
    if (us.length) { pr.us = us; stats.us++; }
    if (uk.length) { pr.uk = uk; stats.uk++; }
    else {
      // WikiPron không ghi trọng âm: để riêng ở pr.ukw, chỉ hiển thị, không làm nhân chứng kiểm chéo hay điền vào thẻ
      const joined = (p) => normalizeIpa(p.replace(/\s+/g, ''), { accent: 'uk' });
      const ukw = conv(wiki.get(k), joined, 'uk').slice(0, LIMITS.pronW);
      if (ukw.length) { pr.ukw = ukw; stats.ukw++; }
    }
    if (Object.keys(pr).length) e.pr = pr;
    if (!Object.keys(e).length) continue;
    w[k] = e;
    stats.lemmas++;
  }
  const src = {};
  for (const [id, v] of Object.entries(sources)) if (v) src[id] = v;
  const core = { v: CORE_VERSION, src, n: { lemmas: stats.lemmas, forms: stats.forms, family: stats.family, synonyms: stats.synonyms, glosses: stats.glosses, cefr: stats.cefr, gb: stats.gb, us: stats.us, uk: stats.uk, ukw: stats.ukw }, w };
  return { core, stats };
}

/** CMUdict: Map từ (chữ thường) → [ARPAbet…] theo thứ tự biến thể. */
export function parseCmudict(text) {
  const out = new Map();
  for (const line of String(text || '').split('\n')) {
    const m = /^([^\s#]+?)(?:\(\d+\))? ([A-Z0-9 ]+?)\s*(?:#.*)?$/.exec(line.trim());
    if (!m) continue;
    const k = m[1].toLowerCase();
    out.set(k, [...(out.get(k) || []), m[2]]);
  }
  return out;
}

/** Britfone: "WORD(1), ɹ ˈɛ k ɔː d" → Map từ (chữ thường) → [phiên âm…]; bỏ mục nhiều từ (dấu _). */
export function parseBritfone(text) {
  const out = new Map();
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^([A-Z'][A-Z'.-]*)(?:\(\d+\))?, (.+)$/.exec(line.trim());
    if (!m || m[1].includes('_')) continue;
    const k = m[1].toLowerCase();
    out.set(k, [...(out.get(k) || []), m[2].trim()]);
  }
  return out;
}

/** WikiPron TSV ("word<tab>p l a ʊ"): Map từ → [phiên âm…]; bỏ mục viết hoa (tên riêng). */
export function parseWikipron(text) {
  const out = new Map();
  for (const line of String(text || '').split(/\r?\n/)) {
    const [w, p] = line.split('\t');
    if (!p || lemmaKey(w) !== w) continue;
    out.set(w, [...(out.get(w) || []), p.trim()]);
  }
  return out;
}

/** Mọi "word" trong content/sessions/*\/session.json (trừ khi withSessions = false) và content/examples/*\/session.json. */
export function contentWords(root = ROOT, { withSessions = true } = {}) {
  const out = [];
  let sessions = 0;
  for (const sub of withSessions ? ['examples', 'sessions'] : ['examples']) {
    const dir = path.join(root, 'content', sub);
    if (!exists(dir)) continue;
    for (const d of fs.readdirSync(dir).sort()) {
      const f = path.join(dir, d, 'session.json');
      if (!exists(f)) continue;
      try {
        for (const v of JSON.parse(fs.readFileSync(f, 'utf8')).vocab || []) {
          if (v && typeof v.word === 'string' && v.word.trim()) { out.push(v.word); if (sub === 'sessions') sessions++; }
        }
      } catch { /* tệp hỏng: validator báo riêng */ }
    }
  }
  return { words: out, sessions };
}

// ---------- NOTICE ----------
const section = (text, from, to) => {
  const t = String(text || '');
  const a = t.indexOf(from);
  if (a < 0) return '';
  const b = to ? t.indexOf(to, a + from.length) : -1;
  return t.slice(a, b < 0 ? undefined : b).trim();
};

export function noticeText({ found, files, stats, missing, sessionsIncluded, oewn = '2026' }) {
  const hash = (id) => (files[id] || []).map(([name, sha]) => `\`${name}\` SHA-256 \`${sha}\``).join('; ');
  const src = (id) => {
    const s = SOURCES.find((x) => x.id === id);
    return id === 'oewn' ? { ...s, name: s.name.replace(s.version, oewn), version: oewn } : s;
  };
  const line = (id, extra = '') => {
    const s = src(id);
    return found[id] ? `- **${s.name}** ${s.version}. Giấy phép: ${s.license}. ${s.home}${extra ? `. ${extra}` : ''}. Tệp: ${hash(id)}.` : '';
  };
  const readme = (id, key) => {
    const p = found[id] && found[id][key];
    try { return p ? fs.readFileSync(p, 'utf8') : ''; } catch { return ''; }
  };
  const agidCopyright = section(readme('agid', 'readme'), 'COPYRIGHT AND SOURCE:', 'The word list used is a combination');
  const cmuLicense = readme('cmudict', 'license').trim();
  const britLicense = section(readme('britfone', 'readme'), '## MIT License (MIT)');
  return `# Lõi từ điển offline của Nhịp: nguồn và giấy phép

Tệp \`data/tu-dien-loi.js\` do \`tools/dict-build.mjs\` dựng từ các nguồn mở dưới đây (đã chỉnh sửa: lọc theo danh sách
lemma, rút gọn định nghĩa, đổi phiên âm sang quy ước kiểu Oxford Learner's). Hình dữ liệu: \`tools/lib/dict-core.mjs\`.
Vì có phần lấy từ Octanove và WikiPron (CC BY-SA 4.0), tệp dữ liệu này phân phối theo **CC BY-SA 4.0**
(https://creativecommons.org/licenses/by-sa/4.0/), kèm các thông báo của từng nguồn bên dưới. Mã của Nhịp giữ giấy phép
riêng của nó. Dữ liệu chỉ là lớp tham khảo: nghĩa, ví dụ của giáo viên vẫn là của tài liệu lớp.

## Số đếm

- Lemma: ${stats.lemmas} (trong đó ${stats.fromContent} từ chỉ có trong \`content/\`${sessionsIncluded ? ', gồm cả từ của content/sessions/ trên máy dựng' : ', chỉ content/examples/'})
- Có từ loại: ${stats.pos} · dạng biến đổi: ${stats.forms} (không đếm được: ${stats.uncountable}) · họ từ: ${stats.family}
- Đồng nghĩa: ${stats.synonyms} · trái nghĩa: ${stats.antonyms} · định nghĩa: ${stats.glosses} · ví dụ: ${stats.examples}
- Mức CEFR: ${stats.cefr} · hạng Google Books: ${stats.gb} · phiên âm Mỹ (CMUdict): ${stats.us} · phiên âm Anh (Britfone): ${stats.uk}
- Phiên âm Anh không ghi trọng âm (WikiPron, chỉ khi Britfone không có; chỉ để hiển thị): ${stats.ukw}

## Nguồn

${['oewn', 'oewn-cnt', '2of12id', 'agid', 'cmudict', 'britfone', 'wikipron', 'cefrj', 'octanove', 'gb', 'tsl', 'ngsl', 'bsl', 'nawl'].map((id) => line(id)).filter(Boolean).join('\n')}
${missing.length ? `\n**Không có trong bản dựng này** (thiếu tệp nguồn; các trường tương ứng để trống): ${missing.map((id) => `${src(id).name} (${src(id).home})`).join('; ')}.
${missing.some((id) => ['tsl', 'ngsl', 'bsl', 'nawl'].includes(id)) ? 'Hạng `level.tsl`, `level.ngsl`, `level.bsl`, `level.nawl` vì thế không có. Muốn có: tải tệp .csv hoặc .xlsx của danh sách từ trang trên vào thư mục nguồn (mặc định `.tmp/dict-src/`) rồi chạy lại `node tools/dict-build.mjs`.\n' : ''}` : ''}
## Trích dẫn và thông báo bắt buộc

**Open English WordNet** (CC BY 4.0): McCrae, J. P., Rademaker, A., Bond, F., Rudnicka, E., Fellbaum, C. (2019).
English WordNet 2019 – An Open-Source WordNet for English. Bản ${oewn}, https://en-word.net/. Dựa trên Princeton WordNet 3.0
(© Princeton University). Đã chỉnh sửa: chọn lọc, rút gọn định nghĩa và ví dụ.

${found.wikipron ? `**WikiPron** (dữ liệu CC BY-SA 4.0, người đóng góp Wiktionary): Lee, J. L., Ashby, L. F. E., Garza, M. E., Lee-Sikka, Y.,
Miller, S., Wong, A., McCarthy, A. D., Gorman, K. (2020). Massively multilingual pronunciation modeling with WikiPron.
Proceedings of LREC 2020. https://github.com/CUNY-CL/wikipron. Đã chỉnh sửa: chọn lọc, đổi sang quy ước phiên âm của Nhịp.

` : ''}**CEFR-J Wordlist**: The CEFR-J Wordlist Version 1.5. Compiled by Yukio Tono, Tokyo University of Foreign Studies.
Retrieved from http://www.cefr-j.org/download.html (qua https://github.com/openlanguageprofiles/olp-en-cefrj).

**Octanove Vocabulary Profile C1/C2** 1.0, Octanove Labs, CC BY-SA 4.0.

**Google Books Ngram**: Google Books Ngram Viewer, http://books.google.com/ngrams, dữ liệu CC BY 3.0; danh sách 1-gram
đã lọc của orgtre/google-books-ngram-frequency.

**AGID và 2of12id** (Kevin Atkinson; 2of12id của Alan Beale, cùng bản quyền AGID):

\`\`\`
${agidCopyright || 'Copyright 2000-2003 by Kevin Atkinson\n\nPermission to use, copy, modify, distribute and sell this database, the associated scripts,\nthe output created form the scripts and its documentation for any purpose is hereby granted without fee, provided\nthat the above copyright notice appears in all copies and that both that copyright notice and this permission notice\nappear in supporting documentation. Kevin Atkinson makes no representations about the suitability of this array for\nany purpose. It is provided "as is" without express or implied warranty.'}
\`\`\`

**CMU Pronouncing Dictionary**:

\`\`\`
${cmuLicense || 'Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved. (BSD 2-clause)'}
\`\`\`

**Britfone**:

\`\`\`
${britLicense || 'MIT License (MIT). Copyright (c) 2017 by Jose Llarena'}
\`\`\`
`;
}

// ---------- Chạy ----------
function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (['--yes', '--no-download', '--khong-bai-hoc', '--help', '-h'].includes(a)) out[a.replace(/^-+/, '')] = true;
    else if (a.startsWith('--')) out[a.slice(2)] = argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    else out._.push(a);
  }
  return out;
}

async function ask(question) {
  if (!process.stdin.isTTY) return false;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return /^(c|co|có|y|yes)$/i.test((await rl.question(question)).trim()); } finally { rl.close(); }
}

/**
 * Dựng lõi từ thư mục nguồn src (tải phần thiếu khi được phép). Trả { file, notice, bytes, stats, missing, missingExtra }.
 * Dùng trong test với thư mục nguồn nhỏ (download: false).
 */
export async function build({ src, out = path.join(ROOT, 'data', 'tu-dien-loi.js'), root = ROOT, download: allow = 'ask', withSessions = true, client = null, log = console.log } = {}) {
  let found = Object.fromEntries(SOURCES.map((s) => [s.id, locate(src, s)]));
  const missing = SOURCES.filter((s) => !found[s.id] || (s.prefer && !s.prefer.test(found[s.id].dir)));
  if (missing.length && allow !== false) {
    const ok = allow === true || await ask(`Thiếu ${missing.length} nguồn (${missing.map((s) => s.id).join(', ')}). Tải vào ${src} (khoảng 25 MB, từ GitHub và newgeneralservicelist.com)? [c/k] `);
    if (ok) {
      const r = await download(src, missing, { client: client || createClient({ hosts: SOURCE_HOSTS }), log });
      for (const f of r.failed) log(`▲ không tải được ${f.id}: ${f.why}`);
      found = Object.fromEntries(SOURCES.map((s) => [s.id, locate(src, s)]));
    }
  }
  const required = ['oewn'];
  const lacking = required.filter((id) => !found[id]);
  if (lacking.length) throw new Error(`thiếu nguồn bắt buộc: ${lacking.join(', ')} (đặt vào ${src} hoặc chạy lại không có --no-download)`);
  const files = {};
  const read = (id, key, enc = 'utf8') => {
    const p = found[id] && found[id][key];
    if (!p) return null;
    const buf = fs.readFileSync(p);
    (files[id] ||= []).push([path.basename(p), sha256(buf)]);
    return enc ? buf.toString(enc) : buf;
  };
  log(`Đọc nguồn trong ${src}…`);
  const wnDir = found.oewn.dir;
  const oewn = (/(\d{4})$/.exec(path.basename(wnDir)) || [])[1] || '2026';
  if (oewn !== '2026') log(`▲ không thấy OEWN 2026 trong ${src}: dựng bằng bản ${oewn}`);
  const ownCnt = exists(path.join(wnDir, 'cntlist'));
  const cntlist = ownCnt || !found['oewn-cnt'] ? '' : found['oewn-cnt'].cntlist;
  if (cntlist) read('oewn-cnt', 'cntlist', null);
  else if (!ownCnt) log('▲ thiếu cntlist: từ loại chính và đồng nghĩa xếp theo thứ tự của WordNet, kém chính xác hơn');
  const wn = loadWordNet(wnDir, { cntlist });
  for (const f of ['data.noun', 'data.verb', 'data.adj', 'data.adv', 'index.sense', 'cntlist']) {
    if (exists(path.join(wnDir, f))) (files.oewn ||= []).push([f, sha256(fs.readFileSync(path.join(wnDir, f)))]);
  }
  const two = found['2of12id'] ? parse2of12id(read('2of12id', 'file')) : new Map();
  const agid = found.agid ? parseAgid(read('agid', 'infl')) : new Map();
  const cmu = found.cmudict ? parseCmudict(read('cmudict', 'dict')) : new Map();
  const brit = found.britfone ? parseBritfone(read('britfone', 'csv')) : new Map();
  const wiki = found.wikipron ? parseWikipron(read('wikipron', 'tsv')) : new Map();
  const cefr = new Map();
  if (found.cefrj) parseCefr(read('cefrj', 'csv'), cefr);
  if (found.octanove) parseCefr(read('octanove', 'csv'), cefr);
  const gb = found.gb ? parseGoogleBooks(read('gb', 'csv')) : new Map();
  const lists = {};
  for (const id of ['tsl', 'ngsl', 'bsl', 'nawl']) {
    if (!found[id]) continue;
    const buf = read(id, 'file', null);
    lists[id] = parseWordList(buf, found[id].file);
  }
  const content = contentWords(root, { withSessions });
  const used = { ...found, 'oewn-cnt': cntlist ? found['oewn-cnt'] : null };
  const versions = Object.fromEntries(SOURCES.filter((s) => used[s.id]).map((s) => [s.id, s.id === 'oewn' ? oewn : s.version]));
  const { core, stats } = buildCore({ wn, two, agid, cmu, brit, wiki, cefr, gb, lists, content: content.words }, { sources: versions });
  const header = '/* TỰ SINH bởi tools/dict-build.mjs — KHÔNG SỬA TAY. Lõi từ điển offline của Nhịp (docs/ke-hoach-v3.md §A1).\n'
    + ' * Hình dữ liệu: tools/lib/dict-core.mjs. Nguồn, giấy phép (CC BY-SA 4.0 cho tệp dữ liệu): data/tu-dien-loi.NOTICE.md. */\n';
  const text = serializeCore(core, header);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, text);
  const noticeFile = out.replace(/\.js$/, '.NOTICE.md');
  const gone = SOURCES.filter((s) => !found[s.id] && !(s.id === 'oewn-cnt' && ownCnt));
  fs.writeFileSync(noticeFile, noticeText({ found: used, files, stats, oewn, missing: gone.map((s) => s.id), sessionsIncluded: withSessions && content.sessions > 0 }));
  return { file: out, notice: noticeFile, bytes: Buffer.byteLength(text), stats, missing: gone.filter((s) => !s.extra).map((s) => s.id),
    missingExtra: gone.filter((s) => s.extra).map((s) => s.id), sessionWords: content.sessions };
}

async function main() {
  const a = args(process.argv.slice(2));
  if (a.help || a.h) {
    console.log('Dùng: node tools/dict-build.mjs [--src <thư mục nguồn>] [--yes] [--no-download] [--khong-bai-hoc] [--out <tệp.js>]');
    return;
  }
  const src = path.resolve(typeof a.src === 'string' ? a.src : path.join(ROOT, '.tmp', 'dict-src'));
  const out = path.resolve(typeof a.out === 'string' ? a.out : path.join(ROOT, 'data', 'tu-dien-loi.js'));
  const t0 = Date.now();
  try {
    const r = await build({ src, out, download: a['no-download'] ? false : a.yes ? true : 'ask', withSessions: !a['khong-bai-hoc'] });
    const mb = (r.bytes / 1048576).toFixed(2);
    console.log(`✔ ${path.relative(ROOT, r.file) || r.file} · ${mb} MB · ${r.stats.lemmas} lemma · ${Math.round((Date.now() - t0) / 1000)} giây`);
    console.log(`  từ loại ${r.stats.pos} · dạng biến đổi ${r.stats.forms} · họ từ ${r.stats.family} · đồng nghĩa ${r.stats.synonyms} · định nghĩa ${r.stats.glosses} · CEFR ${r.stats.cefr} · Google Books ${r.stats.gb} · phiên âm Mỹ ${r.stats.us}, Anh ${r.stats.uk} (+${r.stats.ukw} không trọng âm)`);
    console.log(`  ${path.relative(ROOT, r.notice) || r.notice}`);
    const gone = [...r.missing, ...r.missingExtra];
    if (gone.length) console.log(`▲ Không có nguồn: ${gone.join(', ')} (trường tương ứng để trống; xem NOTICE)`);
    if (r.sessionWords) console.log(`▲ Lõi có từ của content/sessions/ (${r.sessionWords} mục): bài học riêng của máy này. Dựng bản chia sẻ được: --khong-bai-hoc`);
  } catch (e) {
    console.error(`✖ ${e.message}`);
    process.exitCode = 1;
  }
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]).toLowerCase() === real(fileURLToPath(import.meta.url)).toLowerCase()) main();
