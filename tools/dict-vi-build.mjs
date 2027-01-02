#!/usr/bin/env node
/**
 * Dựng từ điển Anh–Việt offline data/tu-dien-vi.js (≤ 3 MB) và NOTICE từ kaikki.org (en.wiktionary, CC BY-SA 4.0) và Tatoeba
 * (CC BY 2.0 FR). Tải phần thiếu (khoảng 620 MB nén đi qua mạng, chỉ lưu ~130 MB vào --src), hỏi trước trừ --yes.
 * Dùng: node tools/dict-vi-build.mjs [--src dir | --fixture dir] [--yes] [--no-download] [--no-tatoeba] [--out tệp.js] [--date YYYY-MM-DD]
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { requestHeaders } from './lib/wikimedia.mjs';
import { loadCore, CORE_FILE } from './lib/dict-core.mjs';
import { bunzip2, lineSplitter, slimEnglish, createMeanings, createReverse, shareSpellings, parseSentence, goodPair, pickExamples, fitToSize, MAX_BYTES } from './lib/dict-vi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OUT_FILE = path.join(ROOT, 'data', 'tu-dien-vi.js');
/** Máy chủ duy nhất được gọi; không theo chuyển hướng. */
export const HOSTS = ['kaikki.org', 'downloads.tatoeba.org'];
const TATOEBA = 'https://downloads.tatoeba.org/exports/per_language';
/** file: tên lưu trong --src (bản gốc; "slim": chỉ lưu dòng có bản dịch tiếng Việt, vì tệp gốc hơn 2 GB). */
export const SOURCES = [
  { id: 'kaikki-en', file: 'kaikki-en-vi.jsonl', url: 'https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl', slim: true, required: true },
  { id: 'kaikki-vi', file: 'kaikki-vi.jsonl', url: 'https://kaikki.org/dictionary/Vietnamese/kaikki.org-dictionary-Vietnamese.jsonl' },
  { id: 'tatoeba-vie', file: 'vie_sentences_detailed.tsv.bz2', url: `${TATOEBA}/vie/vie_sentences_detailed.tsv.bz2`, tatoeba: true },
  { id: 'tatoeba-eng', file: 'eng_sentences_detailed.tsv.bz2', url: `${TATOEBA}/eng/eng_sentences_detailed.tsv.bz2`, tatoeba: true },
  { id: 'tatoeba-links', file: 'vie-eng_links.tsv.bz2', url: `${TATOEBA}/vie/vie-eng_links.tsv.bz2`, tatoeba: true },
];
const META = 'nguon.json';
const WIKTIONARY = {
  id: 'wiktionary', name: 'Wiktionary tiếng Anh (en.wiktionary.org), bản trích của kaikki.org (wiktextract)', license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', home: 'https://kaikki.org/dictionary/', credit: 'Wiktionary contributors, via kaikki.org',
};
const TATOEBA_META = {
  id: 'tatoeba', name: 'Tatoeba', license: 'CC BY 2.0 FR', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/fr/', home: 'https://tatoeba.org/',
  credit: 'Tatoeba contributors', sentenceUrl: 'https://tatoeba.org/en/sentences/show/',
};

const readMeta = (src) => { try { return JSON.parse(fs.readFileSync(path.join(src, META), 'utf8')); } catch { return {}; } };

/** Tải một nguồn vào src qua tệp .part (đứt giữa chừng thì không để lại tệp hỏng). Trả thông tin phiên bản. */
async function fetchSource(s, src, { fetch, log }) {
  const u = new URL(s.url);
  if (u.protocol !== 'https:' || !HOSTS.includes(u.hostname)) throw new Error(`không gọi ${u.host}`);
  const t0 = Date.now();
  const res = await fetch(u.href, { headers: requestHeaders(true), redirect: 'error' });
  if (!res.ok || !res.body) throw new Error(`${u.host} trả HTTP ${res.status}`);
  const dest = path.join(src, s.file), part = `${dest}.part`;
  const out = fs.createWriteStream(part);
  let broken = null;
  out.on('error', (e) => { broken = e; });
  const closed = new Promise((resolve) => { out.on('close', resolve); });
  try {
    const write = async (b) => { if (broken) throw broken; if (!out.write(b)) await once(out, 'drain'); };
    if (s.slim) {
      let kept = [];
      const split = lineSplitter((line) => { const e = slimEnglish(line); if (e) kept.push(JSON.stringify(e)); });
      const flush = async () => { if (kept.length) { const t = `${kept.join('\n')}\n`; kept = []; await write(t); } };
      for await (const c of res.body) { split.push(c); await flush(); }
      split.end();
      await flush();
    } else for await (const c of res.body) await write(c);
    out.end();
    await closed;
    if (broken) throw broken;
  } catch (e) {
    out.destroy();
    await closed; // đóng hẳn rồi mới xoá (Windows; và tệp có thể chưa kịp mở)
    fs.rmSync(part, { force: true });
    throw e;
  }
  fs.renameSync(part, dest);
  log(`  ✔ ${s.id}: ${(fs.statSync(dest).size / 1e6).toFixed(1)} MB lưu lại, ${Math.round((Date.now() - t0) / 1000)} giây`);
  const at = Date.parse(res.headers.get('last-modified') || '');
  return { url: s.url, modified: Number.isNaN(at) ? '' : new Date(at).toISOString().slice(0, 10) };
}

/** Đọc từng dòng của tệp nguồn: thường, .gz (nhận theo byte đầu) hoặc .bz2. */
async function eachLine(file, onLine) {
  const split = lineSplitter(onLine);
  if (/\.bz2$/.test(file)) for (const block of bunzip2(fs.readFileSync(file))) split.push(block);
  else {
    const fd = fs.openSync(file, 'r'), head = Buffer.alloc(2);
    fs.readSync(fd, head, 0, 2, 0);
    fs.closeSync(fd);
    const raw = fs.createReadStream(file, { highWaterMark: 1 << 20 });
    const stream = head[0] === 0x1f && head[1] === 0x8b ? raw.pipe(zlib.createGunzip()) : raw;
    raw.on('error', (e) => stream.destroy(e));
    for await (const c of stream) split.push(c);
  }
  split.end();
}

/** Tệp nguồn trong src: đúng tên, hoặc cùng tên bỏ .bz2 (fixture dạng chữ), hoặc thêm .gz. */
const locate = (src, s) => [s.file, s.file.replace(/\.bz2$/, ''), `${s.file}.gz`].map((f) => path.join(src, f)).find((p) => fs.existsSync(p)) || '';

async function readPairs(files) {
  const links = [], needEn = new Set(), vie = new Map(), eng = new Map();
  await eachLine(files['tatoeba-vie'], (l) => { const s = parseSentence(l); if (s) vie.set(s.id, s); });
  await eachLine(files['tatoeba-links'], (l) => {
    const [v, e] = l.toString().split('\t').map(Number);
    if (vie.has(v) && e) { links.push([v, e]); needEn.add(e); }
  });
  await eachLine(files['tatoeba-eng'], (l) => {
    let id = 0; // đọc số đầu dòng trước, chỉ giải mã câu cần (2 triệu dòng)
    for (let i = 0; i < l.length && l[i] !== 9; i++) id = id * 10 + l[i] - 48;
    if (needEn.has(id)) { const s = parseSentence(l); if (s) eng.set(s.id, s); }
  });
  const pairs = [], seen = new Set();
  for (const [v, e] of links.sort((a, b) => a[1] - b[1] || a[0] - b[0])) {
    const en = eng.get(e), vi = vie.get(v);
    // Mỗi câu Anh một bản dịch; câu thiếu tác giả thì không ghi công được nên bỏ
    if (!en || !vi || !en.by || !vi.by || seen.has(en.text) || !goodPair(en.text, vi.text)) continue;
    seen.add(en.text);
    pairs.push({ en, vi });
  }
  return { pairs, links: links.length };
}

const sha256 = async (file) => { const h = crypto.createHash('sha256'); for await (const c of fs.createReadStream(file)) h.update(c); return h.digest('hex'); };
const pct = (n, d) => `${((100 * n) / (d || 1)).toFixed(1)}%`;

function noticeText({ dict, files, hashes }) {
  const { stats: s } = dict;
  const lines = Object.entries(files).map(([id, f]) => `- \`${id}\`: ${(f.url || 'tệp cục bộ')}${f.modified ? `, bản ${f.modified}` : ''}. Tệp dùng để dựng: \`${f.name}\` SHA-256 \`${hashes[id]}\`.`);
  return `# Từ điển Anh–Việt offline của Nhịp: nguồn và giấy phép

Tệp \`data/tu-dien-vi.js\` do \`tools/dict-vi-build.mjs\` dựng ngày ${dict.generatedAt} (đã chỉnh sửa: lọc theo lemma của \`data/tu-dien-loi.js\`, gộp và
rút gọn nghĩa, chọn câu). Nghĩa Việt phân phối theo **CC BY-SA 4.0**; câu ví dụ giữ giấy phép **CC BY 2.0 FR**. Mã của Nhịp giữ giấy phép riêng.

## Số đếm

- Lemma có nghĩa Việt: ${s.withVi}/${s.lemmas} (${pct(s.withVi, s.lemmas)}); từ bảng dịch: ${s.direct}; chỉ suy từ mục từ tiếng Việt: ${s.reverseOnly}
- Lemma có câu song ngữ: ${s.withExamples} (${pct(s.withExamples, s.lemmas)}), ${s.examples} cặp câu

## Nguồn

- **${WIKTIONARY.name}**. Tác giả: các cộng tác viên Wiktionary. Giấy phép: CC BY-SA 4.0 (${WIKTIONARY.licenseUrl}). Trang: ${WIKTIONARY.home}, https://en.wiktionary.org/.
  Trích dẫn: Tatu Ylonen, *Wiktextract: Wiktionary as Machine-Readable Structured Data*, LREC 2022.
${dict.examples.length ? `- **Tatoeba**. Giấy phép: CC BY 2.0 FR (${TATOEBA_META.licenseUrl}). Tác giả từng câu nằm trong \`authors\` và \`examples\` của tệp dữ liệu; trang câu: ${TATOEBA_META.sentenceUrl}<id>.\n` : ''}
${lines.join('\n')}

## Không dùng

- Từ điển FVDP của Hồ Ngọc Đức (GPL) và mục từ tiếng Anh của vi.wiktionary.org (phần lớn chép từ FVDP), FreeDict eng-vie (GPL), mọi nguồn NC.
`;
}

/** Dựng từ thư mục nguồn src. Trả { file, notice, bytes, stats, tier, missing }. fetch tiêm được khi test. */
export async function build({ src, out = OUT_FILE, coreFile = CORE_FILE, download = false, tatoeba = true, date = new Date().toISOString().slice(0, 10), maxBytes = MAX_BYTES, fetch = globalThis.fetch, log = console.log } = {}) {
  const core = loadCore(coreFile);
  if (!core) throw new Error(`không đọc được lõi từ điển ${coreFile} (dựng: node tools/dict-build.mjs)`);
  const wanted = SOURCES.filter((s) => tatoeba || !s.tatoeba);
  const gone = wanted.filter((s) => !locate(src, s));
  if (gone.length && (download === true || (typeof download === 'function' && await download(gone)))) {
    fs.mkdirSync(src, { recursive: true });
    log(`Tải ${gone.length} nguồn vào ${src}…`);
    const done = await Promise.all(gone.map((s) => fetchSource(s, src, { fetch, log }).then((m) => [s.id, m], (e) => { log(`▲ không tải được ${s.id}: ${e.message}`); return null; })));
    fs.writeFileSync(path.join(src, META), `${JSON.stringify({ ...readMeta(src), ...Object.fromEntries(done.filter(Boolean)) }, null, 2)}\n`);
  }
  const files = Object.fromEntries(wanted.map((s) => [s.id, locate(src, s)]).filter(([, p]) => p));
  const missing = wanted.filter((s) => !files[s.id]).map((s) => s.id);
  const lacking = wanted.filter((s) => s.required && !files[s.id]);
  if (lacking.length) throw new Error(`thiếu nguồn bắt buộc: ${lacking.map((s) => `${s.id} (${s.file})`).join(', ')} trong ${src}`);

  const lemmas = new Set(Object.keys(core.w));
  const direct = createMeanings(lemmas);
  await eachLine(files['kaikki-en'], (l) => { const e = slimEnglish(l); if (e) direct.add(e); });
  const meanings = direct.result();
  let reverse = new Map();
  if (files['kaikki-vi']) {
    const r = createReverse(lemmas, (k) => core.w[k].p || []);
    await eachLine(files['kaikki-vi'], (l) => r.add(l));
    reverse = r.result();
  }
  shareSpellings(meanings, lemmas);
  shareSpellings(reverse, lemmas);
  let pairs = [], picks = new Map();
  const useTatoeba = tatoeba && ['tatoeba-vie', 'tatoeba-eng', 'tatoeba-links'].every((id) => files[id]);
  if (useTatoeba) {
    const r = await readPairs(files);
    pairs = r.pairs;
    picks = pickExamples(pairs, core);
    log(`Tatoeba: ${r.links} cặp Anh–Việt, ${pairs.length} cặp đạt bộ lọc`);
  }
  const meta = readMeta(src);
  const version = (id) => (meta[id] && meta[id].modified) || '';
  const sources = [{ ...WIKTIONARY, version: version('kaikki-en'), urls: SOURCES.filter((s) => /^kaikki/.test(s.id) && files[s.id]).map((s) => s.url) },
    ...(useTatoeba ? [{ ...TATOEBA_META, version: version('tatoeba-links'), urls: SOURCES.filter((s) => s.tatoeba).map((s) => s.url) }] : [])];
  const r = fitToSize({ lemmas, meanings, reverse, pairs, picks }, { generatedAt: date, sources }, { maxBytes });
  const used = Object.fromEntries(Object.entries(files).filter(([id]) => useTatoeba || !/^tatoeba/.test(id)).map(([id, p]) => [id, { ...(meta[id] || {}), name: path.basename(p) }]));
  const hashes = Object.fromEntries(await Promise.all(Object.keys(used).map(async (id) => [id, await sha256(files[id])])));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, r.text);
  const notice = out.replace(/\.js$/, '') + '.NOTICE.md';
  fs.writeFileSync(notice, noticeText({ dict: r.dict, files: used, hashes }));
  return { file: out, notice, bytes: r.bytes, stats: r.dict.stats, tier: r.tier, missing };
}

async function ask(gone) {
  if (!process.stdin.isTTY) throw new Error('cần tải nguồn: chạy lại với --yes (đồng ý tải) hoặc --no-download');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return /^(c|co|có|y|yes)$/i.test((await rl.question(`Thiếu ${gone.map((s) => s.id).join(', ')}. Tải từ ${HOSTS.join(', ')} (tối đa khoảng 620 MB qua mạng)? [c/k] `)).trim()); } finally { rl.close(); }
}

async function main(argv) {
  const value = (name) => { const i = argv.indexOf(name); if (i < 0) return ''; if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`${name} cần một giá trị`); return argv[i + 1]; };
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('Dùng: node tools/dict-vi-build.mjs [--src dir | --fixture dir] [--yes] [--no-download] [--no-tatoeba] [--out tệp.js] [--date YYYY-MM-DD]');
    return;
  }
  const fixture = value('--fixture'), date = value('--date');
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('--date phải là YYYY-MM-DD');
  const t0 = Date.now();
  const r = await build({
    src: path.resolve(fixture || value('--src') || path.join(ROOT, '.tmp', 'dict-vi-src')), out: path.resolve(value('--out') || OUT_FILE),
    download: fixture || argv.includes('--no-download') ? false : argv.includes('--yes') ? true : ask,
    tatoeba: !argv.includes('--no-tatoeba'), ...(date ? { date } : {}),
  });
  const s = r.stats;
  console.log(`✔ ${path.relative(ROOT, r.file) || r.file} · ${r.bytes} byte (trần ${MAX_BYTES}, bậc ${r.tier}) · ${Math.round((Date.now() - t0) / 1000)} giây`);
  console.log(`  nghĩa Việt ${s.withVi}/${s.lemmas} lemma (${pct(s.withVi, s.lemmas)}): bảng dịch ${s.direct}, chiều ngược ${s.reverseOnly} · ví dụ ${s.withExamples} lemma, ${s.examples} cặp câu`);
  if (r.missing.length) console.log(`▲ Không có nguồn: ${r.missing.join(', ')}`);
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]).toLowerCase() === real(fileURLToPath(import.meta.url)).toLowerCase()) {
  main(process.argv.slice(2)).catch((e) => { console.error(`✖ ${e.message}`); process.exitCode = 1; });
}
