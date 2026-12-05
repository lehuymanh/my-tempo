/**
 * Lệnh audio (ADR-003, quyết định 2): bản ghi phát âm người thật từ Wikimedia Commons (tìm qua Wiktionary) cho từ
 * vựng chưa có âm thanh; tuỳ chọn giọng Windows (System.Speech) cho giọng còn trống. Kèm các hàm dùng chung với
 * lệnh image: tệp ghi công tai-lieu/tu-vung/_nguon.json, tên tệp, ghi tệp an toàn.
 *
 * Mạng chỉ đi qua client của wikimedia.mjs (fetch tiêm được, ≤ 10 yêu cầu/phút). Không ghi đè giá trị audio đã có
 * nếu thiếu overwrite; đọc lại session.json ngay trước khi ghi (việc tải kéo dài vài phút) và ghi bằng formatJSON.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ROOT, ACCENTS, VOCAB_AUDIO_EXT, readJSON, writeJSON, fold, localToday, wordProblem } from './content.mjs';
import { createClient, NetError, wiktionaryPages, pageRecordings, commonsFiles, audioKind } from './wikimedia.mjs';

/** Thư mục tệp từ vựng (tương đối từ gốc dự án) và tệp ghi công trong đó. */
export const TU_VUNG = 'tai-lieu/tu-vung';
export const CREDITS = `${TU_VUNG}/_nguon.json`;
export const ACCENT_LABEL = { us: 'Mỹ', uk: 'Anh', au: 'Úc', ca: 'Canada' };
const CULTURE = { us: 'en-US', uk: 'en-GB', au: 'en-AU', ca: 'en-CA' };
export const AUDIO_MIN = 2 * 1024;
export const AUDIO_MAX = 1024 * 1024;
// Tệp gốc tải thẳng được khi nhỏ (không có bản MP3): Ogg, Opus, WAV, MP3
const ORIGINAL_OK = /^(audio\/(ogg|opus|wav|x-wav|wave|vnd\.wave|mpeg|mp3)|application\/ogg)\b/i;

/** Lỗi do đối số hoặc dữ liệu (không phải lỗi mạng): lệnh in lý do và thoát 1, không ghi gì. */
export class UsageError extends Error {}

const cut = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));
export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const abs = (root, relPath) => path.join(root, ...relPath.split('/'));

/** Tên tệp ASCII từ một từ: "take over" → "take-over", "Résumé" → "resume". */
export function mediaSlug(word) {
  return fold(word).replace(/[^a-z0-9]+/g, '-').slice(0, 48).replace(/^-+|-+$/g, '') || 'tu';
}

// ---------- Tệp ghi công tai-lieu/tu-vung/_nguon.json ----------
/**
 * { "<tên tệp>": { term, accent, kind: "word"|"image", source, sourceTitle, sourceUrl, author, license, licenseUrl,
 * retrieved, modified, sha256 } }. Chưa có → {}. Hỏng → UsageError (không ghi gì, không gọi mạng).
 */
export function readCredits(root = ROOT) {
  const file = abs(root, CREDITS);
  if (!fs.existsSync(file)) return {};
  let v;
  try { v = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch (e) {
    throw new UsageError(`${CREDITS} không phải JSON hợp lệ (${e.message}): sửa tay rồi chạy lại`);
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new UsageError(`${CREDITS} phải là một đối tượng { "<tên tệp>": { … } }: sửa tay rồi chạy lại`);
  return v;
}

export function writeCredits(root, credits) {
  const sorted = Object.fromEntries(Object.keys(credits).sort().map((k) => [k, credits[k]]));
  atomicWrite(abs(root, CREDITS), `${JSON.stringify(sorted, null, 2)}\n`);
}

/** Ghi tệp qua tệp tạm rồi đổi tên: không bao giờ để lại tệp ghi dở. */
export function atomicWrite(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}-${crypto.randomBytes(4).toString('hex')}.part`;
  try {
    fs.writeFileSync(tmp, data, { flag: 'wx' });
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* bỏ qua */ }
    throw e;
  }
}

/**
 * Tên tệp trong dir cho nội dung có mã sha: tên đầu tiên còn trống (make('') rồi make('-2')…), hoặc tên đang giữ
 * đúng nội dung này (same: true, không cần ghi). Tệp khác nội dung (kể cả tệp người học tự đặt) không bị ghi đè.
 */
export function claimName(dir, credits, make, sha) {
  for (let k = 1; k < 100; k++) {
    const name = make(k === 1 ? '' : `-${k}`);
    const exists = fs.existsSync(path.join(dir, name));
    if (!exists) return { name, same: false };
    if (credits[name] && credits[name].sha256 === sha) return { name, same: true };
  }
  throw new UsageError(`quá nhiều tệp cùng tên ${make('')} trong ${dir}`);
}

/** Ghi công ngắn (audioCredit, imageCredit) từ một mục của _nguon.json. */
export function creditText(e) {
  if (!e) return '';
  if (e.source === 'windows-sapi') return `Giọng Windows (${e.sourceTitle || 'không rõ'}), tạo trên máy`;
  const author = e.author ? cut(e.author, 80) : 'không rõ tác giả';
  if (e.source === 'openverse') {
    let host = '';
    try { host = new URL(e.sourceUrl).hostname.replace(/^www\./, ''); } catch { /* không có */ }
    return `${author} · ${e.license} · ${host ? `${host}, ` : ''}qua Openverse`;
  }
  return `${author} · ${e.license} · Wikimedia Commons (${String(e.sourceTitle || '').replace(/^File:/, '')})`;
}

const TOOL_PART = /^(Mỹ|Anh|Úc|Canada): /;
/**
 * audioCredit của một từ: "Mỹ: …; Anh: …" cho các giọng có tệp do lệnh tải hoặc tạo (có trong _nguon.json);
 * giọng có tệp khác (người học tự thêm) thì giữ phần ghi công cũ không do lệnh viết. Tối đa 300 ký tự.
 */
export function audioCreditFor(audio, credits, oldCredit = '') {
  const parts = [];
  let foreign = false;
  for (const acc of ACCENTS) {
    const p = audio[acc];
    if (!p) continue;
    const e = p.startsWith(`${TU_VUNG}/`) ? credits[path.posix.basename(p)] : null;
    if (e) parts.push(`${ACCENT_LABEL[acc]}: ${creditText(e)}`); else foreign = true;
  }
  const kept = foreign ? String(oldCredit || '').split('; ').filter((x) => x.trim() && !TOOL_PART.test(x)) : [];
  return cut([...kept, ...parts].join('; '), 300);
}

// ---------- Chọn bản ghi ----------
/**
 * Bản ghi tốt nhất trong các ứng viên cùng giọng (đã qua lọc giấy phép). Bản ghi ghi loại từ khác "pos" của từ bị bỏ
 * (record danh từ/động từ đọc khác nhau). Từ chưa có "pos" mà các bản ghi ghi nhiều loại từ → mơ hồ, không chọn.
 * Ưu tiên: đúng loại từ, rồi giọng lấy từ tiền tố tên tệp (En-us-…), rồi thứ tự trên trang.
 */
export function chooseRecording(cands, pos = '') {
  const usable = cands.filter((c) => !(pos && c.pos && c.pos !== pos));
  if (!usable.length) return { pick: null };
  if (!pos) {
    const kinds = [...new Set(usable.map((c) => c.pos).filter(Boolean))];
    if (kinds.length > 1) return { pick: null, ambiguous: kinds };
  }
  const score = (c) => (pos && c.pos === pos ? 2 : 0) + (c.prefix ? 1 : 0);
  return { pick: usable.slice().sort((a, b) => score(b) - score(a) || a.order - b.order)[0] };
}

/** URL tải theo thứ tự thử: tệp gốc MP3, bản chuyển mã MP3, tệp gốc Ogg/Opus/WAV nhỏ. */
function downloadUrls(info) {
  const list = [];
  const small = info.size > 0 && info.size <= AUDIO_MAX;
  if (/^audio\/(mpeg|mp3)\b/i.test(info.mime) && small) list.push(info.url);
  const mp3 = info.derivatives.find((d) => d.key === 'mp3' || /^audio\/mpeg\b/i.test(d.type));
  if (mp3 && mp3.src) list.push(mp3.src);
  if (ORIGINAL_OK.test(info.mime) && small) list.push(info.url);
  return [...new Set(list.filter(Boolean))];
}

/** Tải một bản ghi, kiểm tra, lưu tệp và ghi công. Lỗi của riêng tệp → { error }; lỗi mạng, quá tải → ném NetError. */
async function downloadRecording(client, { job, acc, rec }, { root, credits, today }) {
  const info = rec.info;
  const urls = downloadUrls(info);
  if (!urls.length) return { error: `không có bản MP3, tệp gốc (${info.mime || 'không rõ loại'}, ${Math.round(info.size / 1024)} KB) không dùng được` };
  let buf = null, why = '';
  for (const url of urls) {
    try {
      buf = await client.getBinary(url, { maxBytes: AUDIO_MAX });
      break;
    } catch (e) {
      // Tệp này hỏng hoặc thiếu bản chuyển mã: thử nguồn kế tiếp; lỗi khác (mạng, quá tải, bị chặn) dừng cả lệnh
      if (e instanceof NetError && ((e.code === 'http' && [404, 410].includes(e.status)) || e.code === 'size')) { why = e.message; continue; }
      throw e;
    }
  }
  if (!buf) return { error: why || 'không tải được' };
  const kind = audioKind(buf);
  if (!VOCAB_AUDIO_EXT.includes(kind)) return { error: `tệp tải về không phải âm thanh dùng được (${kind || 'byte đầu không nhận ra'})` };
  if (buf.length < AUDIO_MIN) return { error: `tệp tải về quá nhỏ (${buf.length} byte)` };
  const sha = sha256(buf);
  const dir = abs(root, TU_VUNG);
  const { name, same } = claimName(dir, credits, (k) => `${mediaSlug(job.word)}${k}.${acc}.commons.${kind}`, sha);
  if (!same) atomicWrite(path.join(dir, name), buf);
  const entry = {
    term: job.word, accent: acc, kind: 'word', source: 'commons', sourceTitle: info.title,
    sourceUrl: info.descriptionUrl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(info.title.replace(/ /g, '_'))}`,
    author: info.author, license: info.license.short, licenseUrl: info.license.url, retrieved: today, modified: info.timestamp, sha256: sha,
  };
  credits[name] = entry;
  writeCredits(root, credits); // ngay sau mỗi tệp: dừng giữa chừng vẫn giữ ghi công của tệp đã tải
  return { path: `${TU_VUNG}/${name}`, entry };
}

// ---------- Giọng Windows (System.Speech qua powershell.exe) ----------
// Mã PowerShell cố định; dữ liệu (giọng, tệp ra, chữ) đi qua biến môi trường, không ghép vào mã.
const SAPI_PS = [
  "$ErrorActionPreference = 'Stop'",
  "$ProgressPreference = 'SilentlyContinue'",
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  'Add-Type -AssemblyName System.Speech',
  '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
  "if ($env:NHIP_SAPI_MODE -eq 'voices') {",
  '  foreach ($v in $s.GetInstalledVoices()) { if ($v.Enabled) { [Console]::Out.WriteLine($v.VoiceInfo.Name + [char]9 + $v.VoiceInfo.Culture.Name) } }',
  '} else {',
  '  $fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(22050, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)',
  '  foreach ($line in ($env:NHIP_SAPI_JOBS -split "`n")) {',
  '    if (-not $line) { continue }',
  '    $f = $line -split "`t"',
  '    try {',
  '      $s.SelectVoice($f[1])',
  '      $s.SetOutputToWaveFile($f[2], $fmt)',
  '      $s.Speak($f[3])',
  '      $s.SetOutputToNull()',
  "      [Console]::Out.WriteLine('OK' + [char]9 + $f[0])",
  '    } catch {',
  '      try { $s.SetOutputToNull() } catch { }',
  "      [Console]::Out.WriteLine('ERR' + [char]9 + $f[0] + [char]9 + $_.Exception.Message)",
  '    }',
  '  }',
  '}',
  '$s.Dispose()',
].join('\n');

/**
 * Bộ tạo giọng Windows: voices() → [{ name, culture }]; synth([{ i, voice, out, text }]) → Map(i → { ok, error }).
 * Chạy powershell.exe con (không cần mạng). Test tiêm bộ giả thay cho hàm này.
 */
export function windowsSapi({ spawn = spawnSync, platform = process.platform } = {}) {
  const run = (mode, jobs = '') => {
    if (platform !== 'win32') throw new Error('giọng Windows (System.Speech) chỉ có trên Windows');
    const r = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SAPI_PS, 'utf16le').toString('base64')], {
      encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, NHIP_SAPI_MODE: mode, NHIP_SAPI_JOBS: jobs },
    });
    if (r.error) throw new Error(`không chạy được powershell.exe (${r.error.code || r.error.message})`);
    if (r.status !== 0) throw new Error(`powershell.exe thoát mã ${r.status}: ${cut(String(r.stderr || '').replace(/#< CLIXML[\s\S]*/, '').trim(), 200)}`);
    return String(r.stdout || '');
  };
  return {
    async voices() {
      return run('voices').split(/\r?\n/).map((l) => l.split('\t')).filter((x) => x.length >= 2 && x[0].trim())
        .map(([name, culture]) => ({ name: name.trim(), culture: culture.trim() }));
    },
    async synth(tasks) {
      const results = new Map();
      for (let i = 0; i < tasks.length; i += 40) { // biến môi trường tối đa 32 767 ký tự: chia lô
        const lines = tasks.slice(i, i + 40).map((t) => [t.i, t.voice, t.out, t.text].map((x) => String(x).replace(/[\t\r\n]/g, ' ')).join('\t'));
        for (const l of run('synth', lines.join('\n')).split(/\r?\n/)) {
          const [st, idx, ...msg] = l.split('\t');
          if (st === 'OK' || st === 'ERR') results.set(Number(idx), { ok: st === 'OK', error: msg.join(' ').trim() });
        }
      }
      return results;
    },
  };
}

/**
 * Giọng Windows cho các giọng còn trống thật sự (không có giá trị cũ, không tìm được bản ghi): máy không thay bản ghi
 * đã có, kể cả với overwrite. Giọng của vùng đó không có trên máy thì dùng giọng Mỹ mặc định và ghi vào "us" (khi "us"
 * còn trống), không gắn nhãn sai giọng.
 */
async function fillWithSapi(jobs, { engine, root, credits, today, dryRun, report }) {
  const want = [];
  for (const j of jobs.values()) for (const acc of ACCENTS) if (j.need.has(acc) && !j.have[acc] && !j.found.has(acc)) want.push({ j, acc });
  if (!want.length) return;
  let voices;
  try { voices = await engine.voices(); } catch (e) { report.notes.push(`giọng Windows: ${e.message}`); return; }
  const byCulture = (c) => voices.find((v) => String(v.culture).toLowerCase() === c.toLowerCase());
  const usVoice = byCulture('en-US');
  const plan = [], noVoice = new Set();
  const planned = (j, acc) => plan.some((x) => x.j === j && x.acc === acc);
  for (const { j, acc } of want) {
    let voice = byCulture(CULTURE[acc]), target = acc;
    if (!voice) {
      noVoice.add(CULTURE[acc]);
      if (!usVoice || j.have.us || j.found.has('us')) continue;
      voice = usVoice;
      target = 'us';
    }
    if (!planned(j, target)) plan.push({ j, acc: target, voice });
  }
  for (const c of noVoice) report.notes.push(`máy không có giọng Windows ${c} (System.Speech)${usVoice ? '; từ còn thiếu dùng giọng Mỹ, ghi vào "us"' : ''}`);
  if (!usVoice && !plan.length) report.notes.push('máy không có giọng Windows tiếng Anh nào (System.Speech)');
  if (dryRun) {
    for (const p of plan) report.planned.push({ word: p.j.word, accent: p.acc, source: 'windows-sapi', title: p.voice.name });
    return;
  }
  if (!plan.length) return;
  const dir = abs(root, TU_VUNG);
  fs.mkdirSync(dir, { recursive: true });
  const tasks = plan.map((p, i) => ({ i, voice: p.voice.name, text: p.j.word, out: path.join(dir, `.${mediaSlug(p.j.word)}.${p.acc}.sapi.${process.pid}-${i}.wav.part`), p }));
  let results;
  try { results = await engine.synth(tasks.map(({ p, ...t }) => t)); } catch (e) {
    report.notes.push(`giọng Windows: ${e.message}`);
    results = new Map();
  }
  for (const t of tasks) {
    const { j, acc, voice } = t.p;
    const r = results.get(t.i) || { ok: false, error: 'không có kết quả' };
    let buf = null;
    try { if (r.ok) buf = fs.readFileSync(t.out); } catch { /* không có tệp */ }
    const bad = !r.ok ? r.error || 'lỗi' : !buf ? 'không có tệp ra'
      : audioKind(buf) !== 'wav' || buf.length < AUDIO_MIN || buf.length > AUDIO_MAX ? `tệp WAV không hợp lệ (${buf.length} byte)` : '';
    if (bad) {
      fs.rmSync(t.out, { force: true });
      report.failed.push({ word: j.word, accent: acc, title: voice.name, why: `giọng Windows: ${bad}` });
      continue;
    }
    const sha = sha256(buf);
    const { name, same } = claimName(dir, credits, (k) => `${mediaSlug(j.word)}${k}.${acc}.sapi.wav`, sha);
    if (same) fs.rmSync(t.out, { force: true }); else fs.renameSync(t.out, path.join(dir, name));
    const entry = {
      term: j.word, accent: acc, kind: 'word', source: 'windows-sapi', sourceTitle: voice.name, sourceUrl: '', author: `Giọng Windows (${voice.name})`,
      license: '', licenseUrl: '', retrieved: today, modified: '', sha256: sha,
    };
    credits[name] = entry;
    writeCredits(root, credits);
    j.found.set(acc, { path: `${TU_VUNG}/${name}`, entry });
    report.synthesized.push({ word: j.word, accent: acc, file: `${TU_VUNG}/${name}`, voice: voice.name });
  }
}

// ---------- Ghi session.json ----------
/** Đọc lại session.json rồi ghi audio/audioCredit của các từ vừa có tệp. Giá trị đã có chỉ bị thay khi overwrite. */
function applyToSession(sessionFile, jobs, { credits, overwrite, report }) {
  const fresh = readJSON(sessionFile);
  const vocab = Array.isArray(fresh.vocab) ? fresh.vocab : [];
  let changed = false;
  for (const j of jobs.values()) {
    if (!j.found.size) continue;
    const v = vocab.find((x) => x && typeof x.word === 'string' && fold(x.word) === j.key);
    if (!v) { report.notes.push(`"${j.word}" không còn trong session.json: không ghi`); continue; }
    const cur = v.audio && typeof v.audio === 'object' && !Array.isArray(v.audio) ? v.audio : {};
    const next = { ...cur };
    for (const [acc, r] of j.found) {
      if (cur[acc] === r.path) continue;
      if (cur[acc] && !overwrite) { report.kept.push({ word: j.word, accent: acc, file: cur[acc] }); continue; }
      next[acc] = r.path;
    }
    // Thứ tự khoá cố định (us, uk, au, ca) để tệp ít đổi
    const ordered = Object.fromEntries([...ACCENTS.filter((a) => next[a]), ...Object.keys(next).filter((k) => !ACCENTS.includes(k))].map((k) => [k, next[k]]));
    const audioChanged = JSON.stringify(ordered) !== JSON.stringify(cur);
    if (!audioChanged && v.audioCredit) continue;
    v.audio = ordered;
    v.audioCredit = audioCreditFor(ordered, credits, v.audioCredit);
    changed = true;
  }
  if (changed) writeJSON(sessionFile, fresh);
  return changed;
}

// ---------- Lệnh audio ----------
/**
 * Tìm và tải bản ghi phát âm cho các từ của một buổi.
 * - accents: giọng cần (mặc định cả 4); một từ chỉ được tìm các giọng còn trống (overwrite: mọi giọng).
 * - Tệp đã tải ở lần trước (cùng từ, cùng giọng, có trong _nguon.json) được dùng lại, không gọi mạng.
 * - dryRun: vẫn tìm (gọi API), không tải, không tạo giọng, không ghi gì.
 * - sapi: giọng Windows cho giọng còn trống sau bước Commons (engine tiêm được: sapiEngine).
 * - client: máy khách của wikimedia.mjs (test: fetch giả, đồng hồ giả); không có thì tạo từ fetch/now/sleep.
 * Lỗi mạng dừng gọn (report.stopped): tệp đã tải có ghi công, session.json được ghi cho phần đã xong.
 */
export async function runAudio({
  root = ROOT, sessionFile, accents = ACCENTS, sapi = false, dryRun = false, overwrite = false,
  client = null, fetch, now, sleep, sapiEngine = null, today = localToday(), log = () => {},
} = {}) {
  const report = {
    downloaded: [], reused: [], synthesized: [], planned: [], missing: [], silent: [], rejected: [], ambiguous: [], failed: [],
    skipped: [], kept: [], notes: [], written: false, stopped: '', requests: 0,
  };
  const credits = readCredits(root); // hỏng thì dừng trước khi gọi mạng
  const json = readJSON(sessionFile);
  accents = ACCENTS.filter((a) => accents.includes(a));
  const jobs = new Map();
  for (const v of Array.isArray(json.vocab) ? json.vocab : []) {
    if (!v || typeof v.word !== 'string' || !v.word.trim()) continue;
    const word = v.word.normalize('NFC').trim(), key = fold(word);
    if (jobs.has(key)) continue;
    const have = v.audio && typeof v.audio === 'object' && !Array.isArray(v.audio) ? { ...v.audio } : {};
    const need = accents.filter((a) => overwrite || !have[a]);
    if (!need.length) continue;
    const bad = wordProblem(word) || (word.length > 100 ? 'quá dài' : '');
    if (bad) { report.skipped.push({ word, why: bad }); continue; }
    jobs.set(key, { word, key, pos: typeof v.pos === 'string' ? v.pos : '', have, need: new Set(need), found: new Map() });
  }

  // Tệp đã tải ở lần trước: dùng lại
  const dir = abs(root, TU_VUNG);
  for (const j of jobs.values()) {
    for (const acc of [...j.need]) {
      const hit = Object.entries(credits).find(([name, e]) => e && e.kind === 'word' && e.source === 'commons' && e.accent === acc
        && fold(e.term) === j.key && fs.existsSync(path.join(dir, name)));
      if (!hit) continue;
      j.found.set(acc, { path: `${TU_VUNG}/${hit[0]}`, entry: hit[1] });
      j.need.delete(acc);
      report.reused.push({ word: j.word, accent: acc, file: `${TU_VUNG}/${hit[0]}` });
    }
  }

  const net = client || createClient({ fetch, now, sleep });
  const todo = [...jobs.values()].filter((j) => j.need.size);
  try {
    if (todo.length) {
      // Wiktionary: bản ghi tiếng Anh trên trang của từ (thêm dạng chữ thường nếu từ viết hoa)
      const titlesOf = (w) => [...new Set([w, w.toLowerCase()])];
      log(`Wiktionary: tìm bản ghi cho ${todo.length} từ`);
      const pages = await wiktionaryPages(net, todo.flatMap((j) => titlesOf(j.word)));
      const recs = new Map(todo.map((j) => [j.key, pageRecordings(titlesOf(j.word).map((t) => pages.get(t)).find(Boolean) || '')]));
      // Commons: giấy phép, tác giả, bản chuyển mã của các bản ghi đúng giọng cần tìm
      const titles = [...new Set(todo.flatMap((j) => recs.get(j.key).filter((r) => j.need.has(r.accent)).map((r) => r.title)))];
      if (titles.length) log(`Commons: giấy phép của ${titles.length} tệp`);
      const infos = titles.length ? await commonsFiles(net, titles) : new Map();
      const picks = [];
      for (const j of todo) {
        for (const acc of j.need) {
          const cands = recs.get(j.key).filter((r) => r.accent === acc && infos.get(r.title)).map((r) => ({ ...r, info: infos.get(r.title) }));
          for (const r of cands.filter((c) => !c.info.license.ok)) report.rejected.push({ word: j.word, accent: acc, title: r.title, license: r.info.license.short, why: r.info.license.why });
          const choice = chooseRecording(cands.filter((c) => c.info.license.ok), j.pos);
          if (choice.ambiguous) report.ambiguous.push({ word: j.word, accent: acc, kinds: choice.ambiguous });
          else if (choice.pick) picks.push({ job: j, acc, rec: choice.pick });
        }
      }
      for (const [n, p] of picks.entries()) {
        const { job, acc, rec } = p;
        if (dryRun) {
          report.planned.push({ word: job.word, accent: acc, source: 'commons', title: rec.title, license: rec.info.license.short, author: rec.info.author });
          continue;
        }
        log(`tải ${n + 1}/${picks.length}: ${job.word} (${ACCENT_LABEL[acc]}) ← ${rec.title}`);
        const r = await downloadRecording(net, p, { root, credits, today });
        if (r.error) { report.failed.push({ word: job.word, accent: acc, title: rec.title, why: r.error }); continue; }
        job.found.set(acc, r);
        job.need.delete(acc);
        report.downloaded.push({ word: job.word, accent: acc, file: r.path, title: rec.title, license: r.entry.license, author: r.entry.author });
      }
    }
  } catch (e) {
    if (!(e instanceof NetError) && !(e && e.code)) throw e; // lỗi lập trình: không giấu
    report.stopped = e instanceof NetError ? e.message : `${e.code}: ${e.message}`;
  }
  report.requests = net.stats.requests;

  // Mạng dừng giữa chừng thì chưa biết từ nào có bản ghi: không tạo giọng máy lúc này
  if (sapi && !report.stopped) await fillWithSapi(jobs, { engine: sapiEngine || windowsSapi(), root, credits, today, dryRun, report });

  const plannedKeys = new Set(report.planned.map((p) => `${fold(p.word)}|${p.accent}`));
  for (const j of jobs.values()) {
    const left = ACCENTS.filter((a) => j.need.has(a) && !j.found.has(a) && !plannedKeys.has(`${j.key}|${a}`));
    if (left.length) report.missing.push({ word: j.word, accents: left });
    // Từ không có âm thanh nào (kể cả sau lần chạy này)
    if (!Object.values(j.have).some(Boolean) && !j.found.size && !ACCENTS.some((a) => plannedKeys.has(`${j.key}|${a}`))) report.silent.push(j.word);
  }
  if (!dryRun) report.written = applyToSession(sessionFile, jobs, { credits, overwrite, report });
  return report;
}
