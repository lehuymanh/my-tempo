/**
 * Lệnh `node tools/content.mjs dictation …` (docs/luu-tru/ke-hoach-v3.md §B1, quy trình: docs/agent/chep-chinh-ta.md).
 *
 *   dictation new <session-id> --from <exercise-id> [--group 10] [--tach-khoang-lang] [--duration <giây>] [--dry-run] [--overwrite]
 *   dictation import <session-id> <video|âm thanh> <phụ-đề|-> [--group 10] [--min-words 3] [--select 1,3-5] [--offset -0.4]
 *                    [--fps 23.976] [--duration <giây>] [--title "…"] [--slug <tên>] [--no-copy] [--dry-run] [--json] [--ngoai-du-an]   (docs/luu-tru/ke-hoach-v3.md §B2)
 *   dictation import <session-id> --youtube <địa chỉ|mã video> <lời-thoại|-> [cùng các cờ]   (§B3: chỉ lưu mã video, không có tệp)
 *   dictation check <session-id>
 *
 * new: dựng `dictations[]` trong session.json từ `transcript` và tệp nghe của một bài nghe (Part 1–2: mỗi câu một bài, mỗi lượt đọc
 * một câu chép; Part 3–4: mỗi đoạn một bài, lời thoại chung tách theo lượt nói và câu). Mốc câu nội suy theo độ dài chữ trên
 * thời lượng tệp (đọc đầu WAV, MP3 Xing/VBRI hoặc bitrate, MP4, FLAC; không đọc được thì cần --duration). --tach-khoang-lang:
 * giải mã ra PCM (WAV đọc thẳng; tệp khác qua ffmpeg nếu có, không thì WinRT MediaTranscoder trên Windows) rồi đặt mốc theo
 * khoảng lặng. Lõi tách câu, chấm, tách khoảng lặng là CHÍNH mã của ứng dụng (js/domain/dictation-engine.js) nạp qua
 * tools/lib/domain-loader.mjs. Đọc lại session.json ngay trước khi ghi; không bao giờ sửa bài chép đã có trừ khi --overwrite.
 *
 * import: video hoặc âm thanh + tệp phụ đề (SRT, VTT, ASS, TTML, SBV, json3, srv1/srv3, Whisper, LRC, SAMI, MicroDVD…) hoặc
 * lời thoại qua stdin (`-`) → bài chép chính tả. Cùng bộ phân tích với ứng dụng và MCP (js/domain/subtitles.js, TA.subtitles).
 * Chép phương tiện vào tai-lieu/<id>/video/ (hoặc audio/), phụ đề gốc vào tai-lieu/<id>/phu-de/ (để `verify` đối chiếu), tên
 * ASCII; ghi dictations[] với id ổn định ct-<tên>-<k>: chạy lại không tạo trùng và không bao giờ ghi đè bài đã có (kể cả `text`).
 * Cờ (cue chồng lấn, câu > 20 s, phụ đề rút gọn, chữ không phải tiếng Anh, [inaudible]…) in ra bảng và ghi vào `flags` của buổi.
 * Tệp ngoài dự án cần --ngoai-du-an như `attach`; không gọi mạng, không gửi tệp đi đâu.
 * --youtube (B3): video YouTube thay cho tệp; chỉ mã video (TA.dictations.youtubeId, cùng mã với ứng dụng) vào "media": { "videoId" },
 * "source": "youtube"; lời thoại người học dán ("Show transcript", SRT, VTT…) vẫn chép vào phu-de/ cho `verify`. Không tải gì từ YouTube.
 *
 * check: mốc tăng dần, không chồng lấn quá 0,2 s, tệp phương tiện có thật, và (khi đọc được thời lượng: WAV, MP3, MP4, MOV,
 * FLAC, WebM, MKV) không có mốc vượt thời lượng.
 *
 * Giải mã: decodePcm(file, { root, ffmpeg, run, spawn, windows }) → { samples, sampleRate, via } | { skip: lý do }.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { PATHS, ROOT, readJSON, writeJSON, isSessionId, rel, slugFile, realPath, isInside, DICTATION_MEDIA_EXT, DICTATION_LIMITS } from './content.mjs';
import { loadDomain, plain, LoaderError, SUBTITLE_FILES } from './domain-loader.mjs';
import { mediaDuration, readWavPcm } from './media-info.mjs';
import { runPowerShell, isWindows } from './win.mjs';

export const DICTATION_USAGE = 'Dùng: node tools/content.mjs dictation new <session-id> --from <exercise-id> [--group 10] [--tach-khoang-lang] [--duration <giây>] [--dry-run] [--overwrite]';
export const IMPORT_USAGE = 'Dùng: node tools/content.mjs dictation import <session-id> <video hoặc âm thanh> <phụ đề hoặc -> [--group 10] [--min-words 3] [--select 1,3-5] [--offset -0.4] [--fps 23.976] [--duration <giây>] [--title "…"] [--slug <tên>] [--no-copy] [--dry-run] [--json] [--ngoai-du-an]\n     hoặc: node tools/content.mjs dictation import <session-id> --youtube <địa chỉ hoặc mã video> <lời thoại hoặc -> [cùng các cờ trên]';
export const CHECK_USAGE = 'Dùng: node tools/content.mjs dictation check <session-id>';

/** Phần HELP của tools/content.mjs. */
export const DICTATION_HELP = `  dictation new <session-id> --from <exercise-id> [--group 10] [--tach-khoang-lang] [--duration <giây>] [--dry-run] [--overwrite]
                             dựng bài chép chính tả (dictations[]) từ transcript và tệp nghe của một bài nghe: Part 1–2 mỗi
                             câu một bài (mỗi lượt đọc một câu chép), Part 3–4 mỗi đoạn một bài (tách theo lượt nói, câu);
                             mốc nội suy theo độ dài chữ trên thời lượng tệp (WAV, MP3, M4A, FLAC; không đọc được thì cần
                             --duration); --tach-khoang-lang: đặt mốc theo khoảng lặng (WAV đọc thẳng; tệp khác cần ffmpeg
                             hoặc Windows); --group: tối đa số câu mỗi bài (mặc định 10, bài dài hơn chia phần); id
                             ct-<exercise-id>-<n>; bài đã có thì giữ nguyên trừ khi --overwrite; --dry-run: chỉ in bảng
      node tools/content.mjs dictation new 2026-10-02-part-3-hoi-thoai --from nghe-part3 --tach-khoang-lang --dry-run
  dictation import <session-id> <video|âm thanh> <phụ-đề|-> [--group 10] [--min-words 3] [--select 1,3-5] [--offset -0.4]
                   [--fps 23.976] [--duration <giây>] [--title "…"] [--slug <tên>] [--no-copy] [--dry-run] [--json] [--ngoai-du-an]
                             bài chép chính tả từ video (hoặc âm thanh) kèm phụ đề SRT, VTT, ASS, TTML, SBV, json3, srv1/srv3,
                             Whisper JSON, LRC, SAMI, MicroDVD (cần --fps) hoặc lời thoại qua stdin (-): tách câu theo
                             phụ đề (text là nguyên văn, bỏ thẻ), chia nhóm ~10 câu (--group 5–20), bỏ câu dưới --min-words
                             từ (mặc định 3), --select chọn nhóm (1-based), --offset lệch ± giây (khi phụ đề lệch băng);
                             chép tệp vào tai-lieu/<id>/video/ (hoặc audio/) và phu-de/ (tên ASCII; --no-copy: tệp đã nằm
                             sẵn trong tai-lieu/); id ct-<tên>-<k> (<tên> lấy từ tên tệp, đổi bằng --slug): chạy lại không trùng, không ghi đè bài đã có; in bảng
                             số nhóm, số câu, độ khó và cờ (cue chồng lấn, câu > 20 s, phụ đề rút gọn, chữ không phải
                             tiếng Anh, [inaudible]); cờ cũng ghi vào "flags" của buổi (trừ "gap": chỉ hạ confidence); --dry-run: chỉ in bảng; --json: in JSON thay bảng
      node tools/content.mjs dictation import 2026-10-02-ted-talk content/_inbox/2026-10-02/talk.mp4 content/_inbox/2026-10-02/talk.srt --dry-run
  dictation import <session-id> --youtube <địa chỉ|mã video> <lời-thoại|-> [cùng các cờ]
                             như trên với video YouTube nhúng (chỉ phát khi mở bằng Nhip.cmd): chỉ lưu mã video
                             ("source": "youtube", "media": { "videoId" }), không có tệp, không tải gì; lời thoại là bảng
                             "Show transcript" người học dán (m:ss + chữ), SRT, VTT…; không có mốc thì cần --duration
      node tools/content.mjs dictation import 2026-10-02-ted-talk --youtube https://youtu.be/<mã> content/_inbox/2026-10-02/phu-de-dan.txt --dry-run
  dictation check <session-id>
                             kiểm bài chép của buổi: mốc tăng dần, không chồng lấn, tệp có thật, không mốc nào vượt thời
                             lượng tệp (khi đọc được)
      node tools/content.mjs dictation check 2026-10-02-ted-talk`;

export class UsageError extends Error {}

const tty = process.stdout.isTTY;
const color = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const red = color('31'), yellow = color('33'), green = color('32'), dim = color('2');

const GROUP_DEFAULT = 10;
const ID_RE = /^[a-z0-9][a-z0-9-]{1,48}$/;
const r3 = (x) => Math.round(x * 1000) / 1000;
const clock = (s) => {
  if (!Number.isFinite(s)) return '?';
  const m = Math.floor(s / 60), x = s - m * 60;
  return `${m}:${x < 10 ? '0' : ''}${x.toFixed(1).replace('.', ',')}`;
};

// ---------- Giải mã sang PCM ----------
const PS_MEDIA = String.raw`
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.StorageFolder, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Transcoding.MediaTranscoder, Windows.Media.Transcoding, ContentType = WindowsRuntime]
$null = [Windows.Media.Transcoding.PrepareTranscodeResult, Windows.Media.Transcoding, ContentType = WindowsRuntime]
$null = [Windows.Media.MediaProperties.MediaEncodingProfile, Windows.Media.MediaProperties, ContentType = WindowsRuntime]
$null = [Windows.Media.MediaProperties.AudioEncodingQuality, Windows.Media.MediaProperties, ContentType = WindowsRuntime]
$ext = [System.WindowsRuntimeSystemExtensions].GetMethods()
$asTaskOp = ($ext | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation${'`'}1' })[0]
$asTaskProg = ($ext | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncActionWithProgress${'`'}1' })[0]
function Await($op, [Type]$t) { $task = $asTaskOp.MakeGenericMethod($t).Invoke($null, @($op)); [void]$task.Wait(-1); $task.Result }
function AwaitProgress($op, [Type]$p) { $task = $asTaskProg.MakeGenericMethod($p).Invoke($null, @($op)); [void]$task.Wait(-1) }
`;
/** WinRT MediaTranscoder (Windows 10/11, Windows PowerShell 5.1): tệp nghe hoặc video → WAV PCM 16 kHz mono 16 bit. */
export const PS_TRANSCODE = String.raw`
$src = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Job.src)) ([Windows.Storage.StorageFile])
$folder = Await ([Windows.Storage.StorageFolder]::GetFolderFromPathAsync($Job.outDir)) ([Windows.Storage.StorageFolder])
$dst = Await ($folder.CreateFileAsync($Job.outName, [Windows.Storage.CreationCollisionOption]::ReplaceExisting)) ([Windows.Storage.StorageFile])
$prof = [Windows.Media.MediaProperties.MediaEncodingProfile]::CreateWav([Windows.Media.MediaProperties.AudioEncodingQuality]::Medium)
$prof.Audio.SampleRate = [uint32]16000
$prof.Audio.ChannelCount = [uint32]1
$prof.Audio.BitsPerSample = [uint32]16
$prof.Audio.Bitrate = [uint32]256000
$tc = New-Object Windows.Media.Transcoding.MediaTranscoder
$prep = Await ($tc.PrepareFileTranscodeAsync($src, $dst, $prof)) ([Windows.Media.Transcoding.PrepareTranscodeResult])
if (-not $prep.CanTranscode) { return @{ ok = $false; code = 'CANNOT'; error = [string]$prep.FailureReason } }
AwaitProgress ($prep.TranscodeAsync()) ([double])
@{ ok = $true; file = $dst.Path }
`;

function readPcmFile(file) {
  return readWavPcm(fs.readFileSync(file));
}

/**
 * Tệp nghe hoặc video → PCM mono: WAV PCM đọc thẳng; tệp khác giải mã ra .tmp/dictation/<tên>.wav (16 kHz mono) bằng ffmpeg
 * (nếu có trên PATH), không thì WinRT MediaTranscoder (chỉ Windows). Không giải mã được: { skip: lý do } (không ném lỗi).
 */
export function decodePcm(file, { root = ROOT, ffmpeg = 'ffmpeg', run = runPowerShell, spawn = spawnSync, windows = isWindows } = {}) {
  let head = Buffer.alloc(0);
  try { const fd = fs.openSync(file, 'r'); head = Buffer.alloc(12); fs.readSync(fd, head, 0, 12, 0); fs.closeSync(fd); } catch (e) {
    return { skip: `không đọc được ${path.basename(file)} (${e.code || e.message})` };
  }
  if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WAVE') {
    try { return { ...readPcmFile(file), via: 'wav' }; } catch { /* WAV nén: giải mã như tệp khác */ }
  }
  const dir = path.join(root, '.tmp', 'dictation');
  fs.mkdirSync(dir, { recursive: true });
  const tag = crypto.createHash('sha1').update(path.resolve(file)).digest('hex').slice(0, 8);
  const name = `${path.basename(file).replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 40) || 'am-thanh'}-${tag}.wav`;
  const out = path.join(dir, name);
  const reasons = [];
  const r = spawn(ffmpeg, ['-v', 'error', '-y', '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', out],
    { stdio: ['ignore', 'ignore', 'pipe'], timeout: 180000, windowsHide: true, encoding: 'utf8' });
  if (!r.error && r.status === 0 && fs.existsSync(out)) {
    try { return { ...readPcmFile(out), via: 'ffmpeg', wav: out }; } catch (e) { reasons.push(`ffmpeg ghi WAV không đọc được (${e.message})`); }
  } else reasons.push(r.error && r.error.code === 'ENOENT' ? 'không có ffmpeg' : `ffmpeg lỗi (${String(r.stderr || (r.error && r.error.message) || r.status).trim().split('\n')[0]})`);
  if (windows) {
    const w = run(PS_TRANSCODE, { src: path.resolve(file), outDir: path.resolve(dir), outName: name }, { timeout: 180000, prelude: PS_MEDIA });
    if (w.ok && fs.existsSync(out)) {
      try { return { ...readPcmFile(out), via: 'winrt', wav: out }; } catch (e) { reasons.push(`WinRT ghi WAV không đọc được (${e.message})`); }
    } else reasons.push(`WinRT MediaTranscoder: ${w.error || w.code || 'không chuyển được'}`);
  } else reasons.push('không phải Windows (không có WinRT)');
  return { skip: `không giải mã được ${path.basename(file)}: ${reasons.join('; ')}. Cài ffmpeg (Windows: winget install Gyan.FFmpeg) hoặc chạy trên Windows 10/11; mốc giữ nội suy theo độ dài chữ` };
}

// ---------- Dựng bài ----------
const chunkSizes = (n, group) => {
  const parts = Math.max(1, Math.ceil(n / group));
  const size = Math.ceil(n / parts);
  return Array.from({ length: parts }, (_, k) => Math.min(size, n - k * size)).filter((x) => x > 0);
};

/** id ct-<exercise-id>-<n> (≤ 49 ký tự, theo schema). */
function dictId(exId, n) {
  const tail = `-${n}`;
  const base = `ct-${exId}`.slice(0, 49 - tail.length).replace(/-+$/, '');
  return `${base}${tail}`;
}

/**
 * Kế hoạch (chưa ghi gì): { exercise, items: [{ id, title, entry, status: 'new' | 'replace' | 'same' | 'conflict' | 'dup', … }],
 * notes: [▲ …], sources }. json: session.json đã đọc. Ném UsageError khi đối số hoặc dữ liệu không dùng được.
 */
export function planDictations({ json, exerciseId, group = GROUP_DEFAULT, silence = false, duration = null, overwrite = false, root = ROOT, decode = decodePcm }) {
  const TA = loadDomain(undefined, { root });
  const E = TA.dictation;
  const exercises = Array.isArray(json.exercises) ? json.exercises : [];
  const ex = exercises.find((x) => x && x.id === exerciseId);
  const listening = exercises.filter((x) => x && Array.isArray(x.questions) && x.questions.some((q) => q && q.transcript)).map((x) => x.id);
  if (!ex) throw new UsageError(`không có bài "${exerciseId}" trong session.json${listening.length ? `; bài có lời thoại: ${listening.join(', ')}` : ' (buổi này chưa có bài nào có transcript)'}`);
  const sources = plain(E.sourcesFromExercise(ex));
  if (!sources.length) {
    throw new UsageError(`bài "${exerciseId}" không có câu nào vừa có tệp nghe (audio của câu, của đoạn, hoặc exam.listening kèm cues) vừa có transcript`);
  }
  const existing = Array.isArray(json.dictations) ? json.dictations : [];
  const sigOf = (d) => E.signature(d && d.media && d.media.path, (Array.isArray(d && d.segments) ? d.segments : []).map((s) => s && s.text));
  const notes = [];
  const items = [];
  let n = 0;
  for (const src of sources) {
    const abs = path.join(root, ...String(src.audio).split('/'));
    if (!fs.existsSync(abs)) { notes.push(`${src.audio}: không có tệp này; bỏ qua ${src.title}`); continue; }
    let dur = mediaDuration(abs);
    if (dur == null || !(dur > 0)) {
      if (!(duration > 0)) {
        throw new UsageError(`không đọc được thời lượng của ${src.audio} (định dạng chưa hỗ trợ hoặc tệp hỏng): thêm --duration <giây> (xem trong trình phát), hoặc chuyển tệp sang MP3, WAV`);
      }
      dur = duration;
      notes.push(`${src.audio}: dùng thời lượng --duration ${String(duration).replace('.', ',')} giây`);
    } else if (duration > 0 && Math.abs(duration - dur) > 0.5) {
      notes.push(`${src.audio}: tệp dài ${String(r3(dur)).replace('.', ',')} giây, khác --duration ${String(duration).replace('.', ',')}; dùng thời lượng của tệp`);
    }
    const from = src.range ? src.range[0] : 0;
    const to = src.range && src.range[1] != null ? Math.min(src.range[1], dur) : dur;
    if (!(to > from)) { notes.push(`${src.title}: đoạn ${clock(from)}–${clock(to)} trống; bỏ qua`); continue; }
    let segs = plain(E.segmentsFromTranscript(src.transcripts.map((t) => t.text), { start: from, end: to }));
    let method = 'nội suy theo độ dài chữ';
    if (silence) {
      const pcm = decode(abs, { root });
      if (pcm && pcm.samples) {
        const a = Math.max(0, Math.floor(from * pcm.sampleRate)), b = Math.min(pcm.samples.length, Math.ceil(to * pcm.sampleRate));
        const part = pcm.samples.subarray ? pcm.samples.subarray(a, b) : pcm.samples.slice(a, b);
        const sil = plain(E.silenceBoundaries(part, pcm.sampleRate));
        if (sil.length) {
          const local = segs.map((s) => ({ ...s, start: s.start - from, end: s.end - from }));
          segs = plain(E.refineSegments(local, sil, { duration: (b - a) / pcm.sampleRate })).map((s) => ({ ...s, start: r3(s.start + from), end: r3(s.end + from) }));
          method = `khoảng lặng (${pcm.via})`;
          for (const s of segs) if (s.flag) notes.push(`${src.title}, câu ${s.i + 1} "${s.text.slice(0, 40)}": ${s.flag}; nghe thử, sửa bằng "Đánh dấu câu" trong ứng dụng`);
          if (segs.some((s) => s.confidence <= 0.3)) notes.push(`${src.title}: ít khoảng lặng hơn số câu, ${segs.filter((s) => s.confidence <= 0.3).length} câu nội suy giữa hai khoảng lặng`);
        } else notes.push(`${src.title}: không thấy khoảng lặng rõ (nhiễu nền cao hoặc nói liền); mốc nội suy theo độ dài chữ`);
      } else notes.push(`${src.title}: ${pcm && pcm.skip ? pcm.skip : 'không giải mã được'}`);
    }
    for (const s of segs) {
      if (s.flags && s.flags.includes('inaudible')) notes.push(`${src.title}, câu ${s.i + 1}: lời thoại có [inaudible] (chữ có thể thiếu); hỏi lại người học`);
    }
    const sizes = chunkSizes(segs.length, group);
    let at = 0;
    sizes.forEach((size, k) => {
      const part = segs.slice(at, at + size);
      at += size;
      n += 1;
      const id = dictId(exerciseId, n);
      const title = sizes.length > 1 ? `${src.title.slice(0, 100)} · phần ${k + 1}/${sizes.length}` : src.title;
      const entry = {
        id, title, source: 'tai-lieu', media: { path: src.audio },
        segments: part.map((s) => {
          const seg = { start: s.start, end: s.end, text: s.text };
          if (s.speaker) seg.speaker = s.speaker.slice(0, 20);
          seg.confidence = s.confidence;
          return seg;
        }),
        ...(src.part ? { tags: [`part-${src.part}`] } : {}),
      };
      const sig = sigOf(entry);
      const sameId = existing.find((d) => d && d.id === id);
      const dupOf = existing.find((d) => d && d.id !== id && sigOf(d) === sig);
      let status = 'new';
      if (sameId) status = sigOf(sameId) === sig ? (overwrite ? 'replace' : 'same') : (overwrite ? 'replace' : 'conflict');
      else if (dupOf) status = 'dup';
      if (!ID_RE.test(id)) throw new UsageError(`id "${id}" không hợp lệ: đổi id bài tập cho ngắn hơn`);
      items.push({ id, title, entry, status, dupOf: dupOf ? dupOf.id : '', method, duration: dur, from: part[0].start, to: part[part.length - 1].end, count: part.length });
    });
  }
  return { exercise: ex, items, notes, sources };
}

/** Áp kế hoạch vào session.json vừa đọc lại: thêm bài mới, thay bài khi --overwrite; trả về số bài thêm, thay. */
export function applyPlan(json, items) {
  if (!Array.isArray(json.dictations)) json.dictations = [];
  let added = 0, replaced = 0;
  for (const it of items) {
    if (it.status === 'new') { json.dictations.push(it.entry); added += 1; }
    if (it.status === 'replace') {
      const k = json.dictations.findIndex((d) => d && d.id === it.id);
      if (k >= 0) { json.dictations[k] = it.entry; replaced += 1; } else { json.dictations.push(it.entry); added += 1; }
    }
  }
  return { added, replaced };
}

const pad = (s, n) => (String(s).length >= n ? String(s) : String(s) + ' '.repeat(n - String(s).length));
const STATUS = { new: 'mới', replace: 'thay', same: 'đã có', conflict: 'trùng id', dup: 'trùng bài' };

/** Lệnh dictation; a: đối số đã tách của tools/content.mjs. Mã thoát 0 ổn · 1 lỗi. */
async function cmdNew(a, io = {}) {
  const out = io.out || ((s) => console.log(s)), err = io.err || ((s) => console.error(s));
  const root = io.root || ROOT;
  const sub = a._[1];
  if (sub !== 'new' || !a._[2] || a._.length > 3) { err(red(DICTATION_USAGE)); return 1; }
  const id = String(a._[2]).replace(/\\/g, '/').replace(/\/+$/, '').replace(/^(?:\.\/)?content\/sessions\//, '');
  if (!isSessionId(id)) { err(red(`Mã buổi "${a._[2]}" không hợp lệ: dùng tên thư mục trong content/sessions/ (dạng YYYY-MM-DD-slug; xem npm run list)`)); return 1; }
  if (typeof a.from !== 'string' || !a.from.trim()) { err(red(`Cần --from <exercise-id> (id bài nghe trong session.json). ${DICTATION_USAGE}`)); return 1; }
  let group = GROUP_DEFAULT;
  if (a.group !== undefined) {
    group = Number(a.group);
    if (!Number.isInteger(group) || group < 1 || group > 50) { err(red('--group phải là số nguyên 1–50 (số câu tối đa mỗi bài)')); return 1; }
  }
  let duration = null;
  if (a.duration !== undefined) {
    duration = Number(String(a.duration).replace(',', '.'));
    if (!Number.isFinite(duration) || duration <= 0) { err(red('--duration phải là số giây lớn hơn 0, vd. --duration 35.5')); return 1; }
  }
  const sessions = root === ROOT ? PATHS.sessions : path.join(root, 'content', 'sessions');
  const file = path.join(sessions, id, 'session.json');
  if (!fs.existsSync(file)) { err(red(`Không có buổi "${id}" (thiếu ${rel(file)}). Xem các buổi: npm run list`)); return 1; }
  let json;
  try { json = readJSON(file); } catch (e) { err(red(`${rel(file)}: ${e.duplicate ? e.message : `JSON không hợp lệ: ${e.message}`}. Sửa tay rồi chạy lại (lệnh không ghi gì).`)); return 1; }
  if (!json || typeof json !== 'object' || Array.isArray(json)) { err(red(`${rel(file)} phải là một đối tượng { "date": …, "title": … }.`)); return 1; }
  if (json.dictations !== undefined && !Array.isArray(json.dictations)) { err(red(`"dictations" trong ${rel(file)} phải là mảng [ … ]. Sửa tay rồi chạy lại.`)); return 1; }
  const silence = !!a['tach-khoang-lang'], dry = !!a['dry-run'], overwrite = !!a.overwrite;
  let plan;
  try {
    plan = planDictations({ json, exerciseId: a.from.trim(), group, silence, duration, overwrite, root, decode: io.decode || decodePcm });
  } catch (e) {
    if (e instanceof UsageError || e instanceof LoaderError) { err(red(`✖ ${e.message}`)); return 1; }
    throw e;
  }
  const { items, notes } = plan;
  if (!items.length) { err(red(`✖ Không dựng được bài chép nào từ "${a.from}".`)); for (const x of notes) err(yellow(`▲ ${x}`)); return 1; }
  let res = { added: 0, replaced: 0 };
  if (!dry && items.some((it) => it.status === 'new' || it.status === 'replace')) {
    const fresh = readJSON(file);   // đọc lại ngay trước khi ghi: người khác có thể vừa sửa tệp
    res = applyPlan(fresh, items);
    writeJSON(file, fresh);
  }
  const head = dry ? `Xem trước (chưa ghi gì): ${items.length} bài chép từ "${a.from}"`
    : `${res.added || res.replaced ? green('✔') : yellow('▲')} Thêm ${res.added}, thay ${res.replaced} bài chép chính tả trong ${rel(file)} (từ bài "${a.from}")`;
  out(head);
  out(dim(`  ${pad('id', 28)} ${pad('câu', 4)} ${pad('đoạn', 15)} ${pad('mốc', 26)} trạng thái`));
  for (const it of items) {
    out(`  ${pad(it.id, 28)} ${pad(it.count, 4)} ${pad(`${clock(it.from)}–${clock(it.to)}`, 15)} ${pad(it.method, 26)} ${STATUS[it.status]}${it.dupOf ? ` (${it.dupOf})` : ''}`);
  }
  for (const it of items.filter((x) => x.status === 'conflict')) notes.push(`${it.id} đã có trong session.json với nội dung khác: giữ nguyên; thay bằng --overwrite nếu người học muốn`);
  for (const it of items.filter((x) => x.status === 'dup')) notes.push(`${it.title}: trùng bài "${it.dupOf}" đã có (cùng tệp, cùng lời thoại); không thêm`);
  if (!silence && items.length) notes.push('mốc câu nội suy theo độ dài chữ (confidence 0,3): thêm --tach-khoang-lang để đặt theo khoảng lặng, hoặc nhắc người học nghe thử và sửa bằng "Đánh dấu câu"');
  for (const x of notes) out(yellow(`▲ ${x}`));
  if (!dry && (res.added || res.replaced)) out(dim('Tiếp theo: đọc lại session.json trước khi sửa tay (thêm summary, focus, level nếu cần, không sửa "text"); npm run build.'));
  return 0;
}

// ---------- dictation import: video hoặc âm thanh + phụ đề ----------
const VIDEO_RE = /\.(mp4|webm|mkv|mov|m4v)$/i;
const SUB_EXT = { srt: 'srt', vtt: 'vtt', ass: 'ass', ssa: 'ass', ttml: 'ttml', sbv: 'sbv', json3: 'json', srv1: 'xml', srv3: 'xml', whisper: 'json', whisperx: 'json', whispercpp: 'json', lrc: 'lrc', sami: 'smi', microdvd: 'sub', text: 'txt', ytpaste: 'txt' };
const LEVEL_VN = { de: 'dễ', vua: 'vừa', kho: 'khó' };
const MAX_SUBTITLE_BYTES = 32 * 1024 * 1024;
const MAX_FLAGS_EACH = 8;     // mỗi loại cờ ghi riêng từng câu tối đa ngần này vào "flags" của buổi, phần còn lại gộp một dòng
const MAX_FLAGS_TOTAL = 30;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,35}$/;
const INFO_FLAGS = new Set(['gap']);   // chỉ in ra và hạ confidence, không ghi vào "flags" của buổi (câu vắt qua cue có khoảng nghỉ là chuyện thường)
const cut = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));
const mmss = (t) => (Number.isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : '?');
const vi = (x) => String(x).replace('.', ',');

/** SHA-1 theo luồng (tệp video có thể hàng GB, không đọc cả tệp vào bộ nhớ). */
function sha1Of(file) {
  const h = crypto.createHash('sha1');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(1 << 20);
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (!n) break;
      h.update(buf.subarray(0, n));
    }
  } finally { fs.closeSync(fd); }
  return h.digest('hex');
}

/** Tên đích trong `dir` cho tệp `abs` (như attach): tệp giống hệt đã có thì dùng lại, trùng tên khác nội dung thì thêm -2, -3… */
function planCopy(dir, abs, size) {
  const want = slugFile(path.basename(abs));
  let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name); } catch { names = []; }
  let h = '';
  for (const n of names) {
    const p = path.join(dir, n);
    if (fs.statSync(p).size !== size) continue;
    h ||= sha1Of(abs);
    if (sha1Of(p) === h) return { name: n, same: true };
  }
  const ext = path.extname(want), base = want.slice(0, want.length - ext.length);
  let name = want;
  for (let k = 2; names.includes(name); k++) name = `${base}-${k}${ext}`;
  return { name, same: false };
}

const relTo = (root, p) => path.relative(root, p).split(path.sep).join('/');
const numOpt = (v, what, { min, max, int = false }) => {
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) throw new UsageError(`${what} phải là ${int ? 'số nguyên' : 'số'} từ ${vi(min)} đến ${vi(max)}`);
  return n;
};
/** "1,3-5" → Set {1, 3, 4, 5}; ném UsageError khi sai cú pháp hoặc ngoài 1…max. */
function parseSelect(spec, max) {
  const set = new Set();
  for (const part of String(spec).split(',').map((x) => x.trim()).filter(Boolean)) {
    const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!m) throw new UsageError(`--select "${spec}": dùng số nhóm hoặc khoảng, vd. 1,3-5`);
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b < a || b > max) throw new UsageError(`--select: nhóm ${part} ngoài phạm vi (có ${max} nhóm: 1–${max}${max > 1 ? ', xem bảng của --dry-run' : ''})`);
    for (let k = a; k <= b; k++) set.add(k);
  }
  if (!set.size) throw new UsageError('--select trống');
  return set;
}
const slugOf = (name) => slugFile(`${String(name).replace(/\.[^.]+$/, '')}.x`).replace(/\.x$/, '').slice(0, 36).replace(/-+$/, '') || 'video';
const titleFromName = (name) => {
  const t = String(name).replace(/\.[^.]+$/, '').replace(/[-_.]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : 'Bài chép chính tả';
};

/** Cờ của câu → dòng "flags" của buổi: { where, why } (where ≤ 200, why ≤ 500 ký tự theo schema). */
function sessionFlags(entryIndex, entry, flagged, FLAG_TEXT) {
  const byCode = new Map();
  for (const f of flagged) { if (INFO_FLAGS.has(f.code)) continue; if (!byCode.has(f.code)) byCode.set(f.code, []); byCode.get(f.code).push(f); }
  const out = [];
  for (const [code, list] of byCode) {
    for (const f of list.slice(0, MAX_FLAGS_EACH)) {
      const seg = entry.segments[f.i];
      out.push({ where: `/dictations/${entryIndex}/segments/${f.i}`, why: cut(`câu ${f.i + 1} (${mmss(seg.start)}): ${FLAG_TEXT[code] || code}: "${cut(seg.text, 70)}"`, 500) });
    }
    if (list.length > MAX_FLAGS_EACH) out.push({ where: `/dictations/${entryIndex}`, why: cut(`${FLAG_TEXT[code] || code}: còn ${list.length - MAX_FLAGS_EACH} câu nữa trong bài "${entry.id}" (chạy lại dictation import --dry-run để xem đủ)`, 500) });
  }
  return out;
}

/**
 * Kế hoạch nhập (chưa ghi gì): đọc, nhận dạng và phân tích phụ đề bằng TA.subtitles (cùng mã với ứng dụng), chia nhóm, dựng
 * mục dictations[] cho từng nhóm (id ổn định ct-<tên>-<k>) và so với bài đã có trong `json`.
 * Trả về { loaded, stats, items: [{ k, id, title, entry, status: 'new' | 'same' | 'conflict' | 'dup' | 'skip', dupOf, count, start, end,
 * difficulty, flagged: [{ i, code, text }] }], notes: [▲…], dropped, segments, FLAG_TEXT }. Ném UsageError khi đầu vào không dùng được.
 * opts: { bytes, name, mediaRel, mediaName, mediaDuration, group, minWords, offset, fps, duration, select (Set), title, root };
 * youtube: mã video YouTube thay cho tệp (mục ghi "source": "youtube", "media": { "videoId" }; mediaRel bỏ qua).
 */
export function planImport({ json, bytes, name, mediaRel, mediaName, mediaSeconds = null, group = GROUP_DEFAULT, minWords = 3, offset = 0, fps = null, duration = null, select = null, title = '', slug: slugArg = '', youtube = '', root = ROOT }) {
  const TA = loadDomain(SUBTITLE_FILES, { root });
  const S = TA.subtitles;
  const E = TA.dictation;
  let loaded;
  try { loaded = S.load(bytes, name, { fps: fps || undefined, offset }); } catch (e) {
    if (e.code === 'NEED_FPS') throw new UsageError(`${name}: ${e.message}: thêm --fps <số> (vd. --fps 23.976)`);
    if (['FORMAT', 'JSON', 'ENCODING', 'BYTES'].includes(e.code)) throw new UsageError(`${name}: ${e.message}`);
    throw e;
  }
  const untimed = loaded.format === 'text';
  const secs = mediaSeconds > 0 ? mediaSeconds : duration > 0 ? duration : null;
  if (untimed && !secs) {
    throw new UsageError(youtube
      ? `${name} là chữ thường không có mốc thời gian: cần biết thời lượng video để chia theo độ dài chữ. Thêm --duration <giây> (xem thời lượng trên YouTube), hoặc nhờ người học dán bảng "Show transcript" kèm mốc`
      : `${name} là chữ thường không có mốc thời gian: cần biết thời lượng tệp để chia theo độ dài chữ. Không đọc được thời lượng của ${mediaName}: thêm --duration <giây>`);
  }
  const an = plain(S.analyze(loaded.cues, { size: group, minWords, duration: untimed ? secs : undefined }));
  const FLAG_TEXT = plain(S.FLAG_TEXT);
  if (!an.segments.length) throw new UsageError(`không tách được câu nào từ ${name} (${an.cues.length} cue sau khi dọn; ${an.dropped.length} câu bị bỏ vì dưới ${minWords} từ): dùng --min-words 0, hoặc kiểm tra tệp phụ đề`);
  const sets = an.sets;
  const sel = select ? select : null;
  if (sel) for (const k of sel) if (k > sets.length) throw new UsageError(`--select: nhóm ${k} ngoài phạm vi (có ${sets.length} nhóm: 1–${sets.length})`);
  const slug = slugArg || slugOf(mediaName);
  const base = title || (youtube ? `Video YouTube ${youtube}` : titleFromName(mediaName));
  const existing = Array.isArray(json.dictations) ? json.dictations : [];
  const sigOf = (d) => E.signature(mediaKey(d), (Array.isArray(d && d.segments) ? d.segments : []).map((s) => s && s.text));
  const items = sets.map((set) => {
    const id = `ct-${slug}-${set.k}`;
    const entry = {
      id,
      title: cut(sets.length > 1 ? `${base} · phần ${set.k}/${sets.length}` : base, 120),
      source: youtube ? 'youtube' : 'tai-lieu',
      media: youtube ? { videoId: youtube } : { path: mediaRel },
      segments: set.segments.map((s) => {
        const o = { start: s.start, end: s.end, text: s.text };
        if (s.speaker) o.speaker = s.speaker;
        if (Number.isFinite(s.confidence)) o.confidence = s.confidence;
        return o;
      }),
      level: set.difficulty.label,
    };
    const flagged = [];
    set.segments.forEach((s) => { for (const code of s.flags || []) flagged.push({ i: s.i, code, text: s.text }); });
    let status = 'new';
    let dupOf = '';
    const sameId = existing.find((d) => d && d.id === id);
    const dup = existing.find((d) => d && d.id !== id && sigOf(d) === sigOf(entry));
    if (sel && !sel.has(set.k)) status = 'skip';
    else if (sameId) status = sigOf(sameId) === sigOf(entry) ? 'same' : 'conflict';
    else if (dup) { status = 'dup'; dupOf = dup.id; }
    return { k: set.k, id, title: entry.title, entry, status, dupOf, count: set.count, start: set.start, end: set.end, difficulty: set.difficulty, flagged };
  });
  const notes = [];
  const st = an.stats;
  if (st.rolling) notes.push(`phụ đề tự động của YouTube (cue "cuộn"): đã khử ${st.rollingDropped} cue lặp và dòng lặp; loại này không có dấu câu nên câu được tách theo khoảng nghỉ và ranh giới cue; nếu có json3 hoặc srv3 (mốc từng từ) thì dùng sẽ chính xác hơn`);
  if (loaded.encoding !== 'utf-8') notes.push(`bảng mã ${loaded.encodingLabel}${loaded.bom ? ' (có BOM)' : ''}: kiểm tra dấu nháy cong, dấu ba chấm, chữ có dấu hiển thị đúng; sai thì lưu lại dạng UTF-8 rồi nhập lại`);
  if (st.unsorted) notes.push('cue trong tệp không theo thứ tự thời gian: đã xếp lại theo mốc bắt đầu');
  if (st.overlaps) notes.push(`${st.overlaps} chỗ cue chồng lấn nhau quá 0,1 giây: đã cắt mốc kết thúc của cue trước (xem cờ bên dưới)`);
  if (st.fixedEnd) notes.push(`${st.fixedEnd} cue có mốc kết thúc không sau mốc bắt đầu: đã ước lượng theo độ dài chữ`);
  if (an.dropped.length) notes.push(`${an.dropped.length} câu dưới ${Math.max(1, minWords)} từ bị bỏ${minWords > 1 ? ' (--min-words 0 để giữ)' : ''}`);
  if (untimed) notes.push(`lời thoại không có mốc thời gian: chia theo độ dài chữ trên thời lượng ${mmss(secs)} (confidence 0,3); nghe thử, lệch thì chỉnh bằng "Đánh dấu câu" trong ứng dụng`);
  const maxEnd = Math.max(...an.segments.map((s) => s.end).filter(Number.isFinite), 0);
  if (mediaSeconds > 0 && !untimed && maxEnd > mediaSeconds + 0.5) notes.push(`phụ đề có mốc tới ${mmss(maxEnd)} nhưng tệp chỉ dài ${mmss(mediaSeconds)}: sai tệp phụ đề, hoặc cần --offset`);
  return { loaded: { format: loaded.format, label: loaded.label, encoding: loaded.encoding, encodingLabel: loaded.encodingLabel, bom: loaded.bom, fps: loaded.fps }, stats: st, items, notes, dropped: an.dropped, segments: an.segments, cues: an.cues.length, difficulty: an.difficulty, FLAG_TEXT, E, slug };
}

/** Khoá phương tiện của một bài chép để nhận bài trùng: đường dẫn tệp, hoặc "youtube:<mã>" (cả "youtubeId" kiểu cũ). */
function mediaKey(d) {
  const m = (d && d.media) || {};
  if (m.path) return m.path;
  const vid = m.videoId || (d && d.youtubeId);
  return vid ? `youtube:${vid}` : '';
}

/** Áp kế hoạch vào session.json vừa đọc lại: thêm bài mới (không ghi đè bài cùng id), cờ vào "flags". Trả về { added: [id], flags: n }. */
export function applyImport(json, plan) {
  if (!Array.isArray(json.dictations)) json.dictations = [];
  const sigOf = (d) => plan.E.signature(mediaKey(d), (Array.isArray(d && d.segments) ? d.segments : []).map((s) => s && s.text));
  const added = [];
  let flags = 0;
  for (const it of plan.items) {
    if (it.status !== 'new') continue;
    if (json.dictations.some((d) => d && (d.id === it.id || sigOf(d) === sigOf(it.entry)))) continue;   // ai đó vừa thêm giữa lúc đọc và ghi
    json.dictations.push(it.entry);
    added.push(it.id);
    const list = sessionFlags(json.dictations.length - 1, it.entry, it.flagged, plan.FLAG_TEXT);
    if (list.length) {
      if (!Array.isArray(json.flags)) json.flags = [];
      for (const f of list) {
        if (flags >= MAX_FLAGS_TOTAL || json.flags.some((x) => x && x.where === f.where && x.why === f.why)) continue;
        json.flags.push(f);
        flags += 1;
      }
    }
  }
  return { added, flags };
}

const STATUS_IMPORT = { new: 'mới', same: 'đã có', conflict: 'trùng id', dup: 'trùng bài', skip: 'không chọn' };

/** Mã video YouTube từ địa chỉ hoặc mã người học đưa: TA.dictations.youtubeId của ứng dụng (cùng một hàm), '' khi không nhận ra. */
function youtubeIdOf(input, root) {
  const TA = loadDomain(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/dictations.js'], { root });
  return TA.dictations.youtubeId(String(input));
}

async function cmdImport(a, io = {}) {
  const out = io.out || ((s) => console.log(s)), err = io.err || ((s) => console.error(s));
  const root = io.root || ROOT;
  const bad = (m) => { err(red(`✖ ${m}`)); return 1; };
  // --youtube <địa chỉ|mã>: video YouTube thay cho tệp (chỉ lưu mã, không có tệp), nên chỉ còn <session-id> <lời thoại|->
  const yt = a.youtube !== undefined;
  if (a._.length !== (yt ? 4 : 5)) { err(red(IMPORT_USAGE)); return 1; }
  let videoId = '';
  if (yt) {
    if (typeof a.youtube !== 'string' || !a.youtube.trim()) return bad('--youtube cần địa chỉ video (https://www.youtube.com/watch?v=…, https://youtu.be/…) hoặc mã video 11 ký tự');
    try { videoId = youtubeIdOf(a.youtube, root); } catch (e) { if (e instanceof LoaderError) return bad(e.message); throw e; }
    if (!videoId) return bad(`--youtube "${cut(a.youtube, 80)}": không nhận ra mã video YouTube (11 ký tự chữ, số, _ hoặc -; nhận địa chỉ youtube.com/watch?v=…, youtu.be/…, /shorts/, /live/, /embed/)`);
  }
  const id = String(a._[2]).replace(/\\/g, '/').replace(/\/+$/, '').replace(/^(?:\.\/)?content\/sessions\//, '');
  if (!isSessionId(id)) return bad(`Mã buổi "${a._[2]}" không hợp lệ: dùng tên thư mục trong content/sessions/ (dạng YYYY-MM-DD-slug; xem npm run list)`);
  let group = GROUP_DEFAULT, minWords = 3, offset = 0, fps = null, duration = null, select = null;
  try {
    if (a.group !== undefined) group = numOpt(a.group, '--group (số câu mỗi nhóm)', { min: 5, max: 20, int: true });
    if (a['min-words'] !== undefined) minWords = numOpt(a['min-words'], '--min-words', { min: 0, max: 10, int: true });
    if (a.offset !== undefined) offset = numOpt(a.offset, '--offset (giây)', { min: -3600, max: 3600 });
    if (a.fps !== undefined) fps = numOpt(a.fps, '--fps', { min: 1, max: 240 });
    if (a.duration !== undefined) duration = numOpt(a.duration, '--duration (giây)', { min: 0.1, max: 86400 });
  } catch (e) { if (e instanceof UsageError) return bad(e.message); throw e; }
  if (a.title !== undefined && (typeof a.title !== 'string' || a.title.trim().length < 3)) return bad('--title cần ít nhất 3 ký tự');
  if (a.slug !== undefined && !(typeof a.slug === 'string' && SLUG_RE.test(a.slug))) return bad('--slug chỉ gồm chữ thường a-z, số và dấu gạch ngang (tối đa 36 ký tự), vd. --slug ted-habits');
  const sessions = root === ROOT ? PATHS.sessions : path.join(root, 'content', 'sessions');
  const file = path.join(sessions, id, 'session.json');
  if (!fs.existsSync(file)) return bad(`Không có buổi "${id}" (thiếu ${relTo(root, file)}). Xem các buổi: npm run list`);
  let json;
  try { json = readJSON(file); } catch (e) { return bad(`${relTo(root, file)}: ${e.duplicate ? e.message : `JSON không hợp lệ: ${e.message}`}. Sửa tay rồi chạy lại (lệnh không ghi gì).`); }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return bad(`${relTo(root, file)} phải là một đối tượng { "date": …, "title": … }.`);
  if (json.dictations !== undefined && !Array.isArray(json.dictations)) return bad(`"dictations" trong ${relTo(root, file)} phải là mảng [ … ]. Sửa tay rồi chạy lại.`);

  const noCopy = !!a['no-copy'], dry = !!a['dry-run'];
  // du-lieu/ (dữ liệu học của người học) cần --ngoai-du-an như tệp ngoài dự án (tools/lib/mock.mjs inputAllowed)
  const allowed = (abs) => { const r = realPath(abs); if (a['ngoai-du-an']) return true; if (isInside(r, path.join(realPath(root), 'du-lieu'))) return false; return isInside(r, realPath(root)) || isInside(r, realPath(os.tmpdir())); };
  // Phương tiện (YouTube: không có tệp, chỉ mã video)
  const subArg = String(a._[yt ? 3 : 4]);
  let mediaAbs = '', mst = null, kind = 'video';
  if (!yt) {
    const mediaArg = String(a._[3]);
    mediaAbs = path.resolve(mediaArg);
    try { mst = fs.statSync(mediaAbs); } catch { return bad(`Không có tệp ${mediaArg}`); }
    if (!mst.isFile()) return bad(`${mediaArg} không phải tệp`);
    if (!allowed(mediaAbs)) return bad(`${mediaArg} nằm ngoài dự án hoặc trong du-lieu/ (${mediaAbs}). Chỉ đọc tệp người học đã đưa đúng đường dẫn đó; khi đó chạy lại với --ngoai-du-an.`);
    const mext = path.extname(mediaAbs).slice(1).toLowerCase();
    if (!DICTATION_MEDIA_EXT.includes(mext)) return bad(`${path.basename(mediaAbs)}: đuôi .${mext || '(không có)'} chưa hỗ trợ. Có: ${DICTATION_MEDIA_EXT.map((x) => `.${x}`).join(' ')}; video AVI, WMV, HEVC… nên chuyển sang MP4 (H.264 + AAC) trước`);
    kind = VIDEO_RE.test(mediaAbs) ? 'video' : 'audio';
  }
  const mediaName = yt ? `yt-${videoId}` : path.basename(mediaAbs);
  const mediaLabel = yt ? `YouTube ${videoId}` : path.basename(mediaAbs);
  // Phụ đề
  const stdin = subArg === '-';
  let bytes, subName, subAbs = '';
  if (stdin) {
    try { bytes = io.stdin != null ? Buffer.from(io.stdin) : fs.readFileSync(0); } catch (e) { return bad(`không đọc được lời thoại từ stdin (${e.code || e.message})`); }
    subName = 'stdin';
    if (!bytes.length) return bad('lời thoại từ stdin trống');
  } else {
    subAbs = path.resolve(subArg);
    let sst;
    try { sst = fs.statSync(subAbs); } catch { return bad(`Không có tệp ${subArg}`); }
    if (!sst.isFile()) return bad(`${subArg} không phải tệp`);
    if (!allowed(subAbs)) return bad(`${subArg} nằm ngoài dự án hoặc trong du-lieu/ (${subAbs}). Chỉ đọc tệp người học đã đưa đúng đường dẫn đó; khi đó chạy lại với --ngoai-du-an.`);
    if (sst.size > MAX_SUBTITLE_BYTES) return bad(`${path.basename(subAbs)} lớn ${Math.round(sst.size / 1048576)} MB: không phải tệp phụ đề?`);
    bytes = fs.readFileSync(subAbs);
    subName = path.basename(subAbs);
  }
  // Đích của tệp
  const assets = path.join(root, 'tai-lieu');
  let mediaRel = '', mediaPlan = null;
  if (yt) mediaRel = '';
  else if (noCopy) {
    mediaRel = relTo(root, mediaAbs);
    if (!/^tai-lieu\//.test(mediaRel) || mediaRel.includes('..')) return bad(`--no-copy: ${a._[3]} phải nằm sẵn trong tai-lieu/ của dự án (ứng dụng chỉ phát tệp ở đó); bỏ --no-copy để chép vào tai-lieu/${id}/${kind}/`);
  } else {
    mediaPlan = planCopy(path.join(assets, id, kind), mediaAbs, mst.size);
    mediaRel = `tai-lieu/${id}/${kind}/${mediaPlan.name}`;
  }
  const seconds = yt ? null : mediaDuration(mediaAbs);
  const common = { json, bytes, name: subName, mediaRel, mediaName, mediaSeconds: seconds, group, minWords, offset, fps, duration, title: a.title ? a.title.trim() : '', slug: typeof a.slug === 'string' ? a.slug : '', youtube: videoId, root };
  let plan;
  try {
    if (a.select !== undefined) {
      // số nhóm chỉ biết sau khi phân tích: phân tích hai lượt (lượt đầu không có select)
      const first = planImport(common);
      select = parseSelect(a.select, first.items.length);
    }
    plan = planImport({ ...common, select });
  } catch (e) {
    if (e instanceof UsageError || e instanceof LoaderError) return bad(e.message);
    throw e;
  }
  // Lưu phụ đề gốc để verify đối chiếu (nhỏ, không phải video)
  let subRel = '';
  let subPlan = null;
  if (stdin) {
    if (!noCopy) {
      const name = `loi-thoai-${crypto.createHash('sha1').update(bytes).digest('hex').slice(0, 8)}.${SUB_EXT[plan.loaded.format] || 'txt'}`;
      subPlan = { name, same: fs.existsSync(path.join(assets, id, 'phu-de', name)), buf: bytes };
      subRel = `tai-lieu/${id}/phu-de/${name}`;
    }
  } else if (!noCopy) {
    subPlan = planCopy(path.join(assets, id, 'phu-de'), subAbs, bytes.length);
    subRel = `tai-lieu/${id}/phu-de/${subPlan.name}`;
  } else if (/^tai-lieu\//.test(relTo(root, subAbs))) subRel = relTo(root, subAbs);

  // Ghi
  let res = { added: [], flags: 0 };
  const todo = plan.items.some((it) => it.status === 'new');
  if (!dry && todo) {
    if (mediaPlan && !mediaPlan.same) {
      fs.mkdirSync(path.join(assets, id, kind), { recursive: true });
      fs.copyFileSync(mediaAbs, path.join(assets, id, kind, mediaPlan.name), fs.constants.COPYFILE_EXCL);
    }
    if (subPlan && !subPlan.same) {
      fs.mkdirSync(path.join(assets, id, 'phu-de'), { recursive: true });
      if (subPlan.buf) fs.writeFileSync(path.join(assets, id, 'phu-de', subPlan.name), subPlan.buf, { flag: 'wx' });
      else fs.copyFileSync(subAbs, path.join(assets, id, 'phu-de', subPlan.name), fs.constants.COPYFILE_EXCL);
    }
    const fresh = readJSON(file);   // đọc lại ngay trước khi ghi: người khác có thể vừa sửa tệp
    res = applyImport(fresh, plan);
    if (res.added.length) writeJSON(file, fresh);
  }
  const L = plan.loaded;
  const notes = [...plan.notes];
  for (const it of plan.items.filter((x) => x.status === 'conflict')) notes.push(`${it.id} đã có trong session.json với nội dung khác: giữ nguyên, không ghi đè (muốn làm lại thì đổi --slug, hoặc xoá mục đó trong session.json sau khi hỏi người học)`);
  for (const it of plan.items.filter((x) => x.status === 'dup')) notes.push(`${it.id}: trùng bài "${it.dupOf}" đã có (cùng ${yt ? 'video' : 'tệp'}, cùng lời thoại); không thêm`);
  if (stdin && noCopy) notes.push('lời thoại đọc từ stdin và --no-copy: không lưu bản gốc, verify sẽ không đối chiếu được text với phụ đề');
  if (!subRel && !stdin) notes.push('phụ đề gốc không nằm trong tai-lieu/ (--no-copy): verify sẽ không đối chiếu được text; thêm bằng attach --no-resource nếu cần');
  // Cờ của các nhóm mới: gap chỉ đếm (đã hạ confidence), các cờ khác in từng câu và ghi vào "flags" của buổi
  const byCode = new Map();
  let gaps = 0;
  for (const it of plan.items.filter((x) => x.status === 'new')) {
    for (const f of it.flagged) {
      if (INFO_FLAGS.has(f.code)) { gaps += 1; continue; }
      if (!byCode.has(f.code)) byCode.set(f.code, []);
      byCode.get(f.code).push({ ...f, id: it.id, it });
    }
  }
  const flagRows = [];
  for (const [code, list] of byCode) {
    for (const f of list) {
      const seg = f.it.entry.segments[f.i];
      flagRows.push({ id: f.id, sentence: f.i + 1, code, why: plan.FLAG_TEXT[code] || code, start: seg.start, text: cut(seg.text, 120) });
    }
  }
  const next = !dry && res.added.length
    ? [`Đọc lại session.json (công cụ sửa tệp đòi đọc lại tệp vừa được lệnh ghi), làm giàu KHÔNG sửa "text": title, summary, focus, note từng câu, từ vựng`, `node tools/content.mjs dictation check ${id}`, `node tools/content.mjs verify ${id}`, 'npm run build']
    : [];
  if (a.json) {
    out(JSON.stringify({
      ok: true, dryRun: dry, session: id, added: res.added, sessionFlags: res.flags, notes,
      media: yt ? { youtube: videoId, kind: 'video', seconds: null, copied: false, original: null }
        : { path: mediaRel, kind, seconds, copied: !!(mediaPlan && !mediaPlan.same && !dry && todo), original: relTo(root, mediaAbs) },
      subtitle: { name: subName, original: subRel || null, format: L.format, label: L.label, encoding: L.encoding, fps: L.fps || null, cues: plan.cues, sentences: plan.segments.length, dropped: plan.dropped.length },
      group, offset,
      groups: plan.items.map((it) => ({ k: it.k, id: it.id, title: it.title, sentences: it.count, start: it.start, end: it.end, level: it.difficulty.label, wordsPerSecond: it.difficulty.wps, flags: it.flagged.filter((f) => !INFO_FLAGS.has(f.code)).length, status: it.status, duplicateOf: it.dupOf || null })),
      flags: flagRows, gapSentences: gaps, next,
    }, null, 1));
    return 0;
  }
  const head = dry ? `Xem trước (chưa ghi gì): ${plan.items.filter((x) => x.status !== 'skip').length}/${plan.items.length} bài chép chính tả từ ${mediaLabel} + ${subName}`
    : `${res.added.length ? green('✔') : yellow('▲')} Thêm ${res.added.length} bài chép chính tả vào ${relTo(root, file)} (từ ${mediaLabel} + ${subName})`;
  out(head);
  out(dim(`  phụ đề: ${L.label} · ${L.encodingLabel}${L.bom ? ' có BOM' : ''}${L.fps ? ` · ${vi(L.fps)} khung/giây` : ''} · ${plan.cues} cue sau khi dọn → ${plan.segments.length} câu trong ${plan.items.length} nhóm (cỡ nhóm ${group})${offset ? ` · lệch ${vi(offset)} s` : ''}`));
  if (yt) out(dim(`  video: YouTube ${videoId} (chỉ lưu mã video, không tải gì; phát được khi mở Nhịp bằng Nhip.cmd)${subRel ? ` · phụ đề gốc: ${subRel}` : ''}`));
  else out(dim(`  tệp: ${mediaRel}${seconds ? ` (${mmss(seconds)})` : ''}${noCopy ? ' (giữ nguyên chỗ cũ)' : mediaPlan && mediaPlan.same ? ' (đã có tệp giống hệt)' : ''}${subRel ? ` · phụ đề gốc: ${subRel}` : ''}`));
  out(dim(`  ${pad('nhóm', 5)} ${pad('id', 26)} ${pad('câu', 4)} ${pad('đoạn', 12)} ${pad('độ khó', 22)} ${pad('cờ', 3)} trạng thái`));
  for (const it of plan.items) {
    const d = it.difficulty;
    out(`  ${pad(it.k, 5)} ${pad(it.id, 26)} ${pad(it.count, 4)} ${pad(`${mmss(it.start)}–${mmss(it.end)}`, 12)} ${pad(`${LEVEL_VN[d.label]} (${d.wps == null ? '?' : vi(d.wps)} từ/giây)`, 22)} ${pad(it.flagged.filter((f) => !INFO_FLAGS.has(f.code)).length, 3)} ${STATUS_IMPORT[it.status]}${it.dupOf ? ` (${it.dupOf})` : ''}`);
  }
  for (const x of notes) out(yellow(`▲ ${x}`));
  for (const code of byCode.keys()) {
    const rows = flagRows.filter((f) => f.code === code);
    for (const f of rows.slice(0, MAX_FLAGS_EACH)) out(yellow(`▲ cờ ${code} · ${f.id} câu ${f.sentence} (${mmss(f.start)}): ${f.why}: "${cut(f.text, 70)}"`));
    if (rows.length > MAX_FLAGS_EACH) out(yellow(`▲ cờ ${code}: còn ${rows.length - MAX_FLAGS_EACH} câu nữa`));
  }
  if (gaps) out(dim(`  ${gaps} câu vắt qua cue có khoảng nghỉ (confidence 0,4): mốc có thể lệch vài phần giây; không ghi vào "flags"`));
  if (!dry && res.added.length) {
    out(dim(`Cờ ghi vào "flags" của buổi: ${res.flags} (người học duyệt rồi xoá cờ). Tiếp theo: đọc lại session.json (công cụ sửa tệp đòi đọc lại tệp vừa được lệnh ghi), làm giàu KHÔNG sửa "text" (title, summary, focus, note, từ vựng), rồi node tools/content.mjs dictation check ${id}, verify ${id}, npm run build.`));
  } else if (!dry && !todo) out(dim('Không có bài mới để thêm.'));
  return 0;
}

// ---------- phụ đề làm nguồn đối chiếu cho `verify` ----------
const SUBTITLE_FILE_RE = /\.(srt|vtt|ass|ssa|ttml|dfxp|sbv|lrc|smi|sami|srv1|srv2|srv3|json3)$/i;
/** Tệp phụ đề trong tai-lieu/<id>/: đuôi quen thuộc, hoặc nằm trong phu-de/ (nơi `dictation import` chép bản gốc). `rel`: đường dẫn dùng dấu /. */
export const isSubtitleFile = (rel) => SUBTITLE_FILE_RE.test(rel) || /(^|\/)phu-de\//.test(rel);

/**
 * Nguồn đối chiếu của một tệp phụ đề (cho buildCorpus của tools/lib/provenance.mjs): { file, page, label, kind: 'subtitle', texts } hoặc
 * { error }. texts[0] = chữ các cue sau khi dọn (đúng thứ tự, mỗi cue một dòng: câu vắt qua nhiều cue vẫn khớp); texts[1] = chữ các cue
 * chưa dọn (khi người học giữ thẻ âm thanh, nhãn người nói). Ném LoaderError khi thư mục dự án không có js/ (bản sao tối giản).
 */
export function subtitleSource(abs, { root = ROOT, name = path.basename(abs) } = {}) {
  let bytes;
  try {
    if (fs.statSync(abs).size > MAX_SUBTITLE_BYTES) return { error: 'tệp quá lớn để là phụ đề' };
    bytes = fs.readFileSync(abs);
  } catch (e) { return { error: e.code || e.message }; }
  const S = loadDomain(SUBTITLE_FILES, { root }).subtitles;
  let loaded;
  try { loaded = S.load(bytes, name, { fps: 25 }); } catch (e) { return { error: e.message }; }
  const cues = plain(loaded.cues);
  const cleaned = plain(S.clean(loaded.cues));
  const lines = (list) => list.map((c) => String(c.text || '').trim()).filter(Boolean).join('\n');
  return { file: name, page: 1, label: `phụ đề ${loaded.label}`, kind: 'subtitle', texts: [lines(cleaned), lines(cues)] };
}

// ---------- dictation check ----------
async function cmdCheck(a, io = {}) {
  const out = io.out || ((s) => console.log(s)), err = io.err || ((s) => console.error(s));
  const root = io.root || ROOT;
  if (!a._[2] || a._.length > 3) { err(red(CHECK_USAGE)); return 1; }
  const id = String(a._[2]).replace(/\\/g, '/').replace(/\/+$/, '').replace(/^(?:\.\/)?content\/sessions\//, '');
  if (!isSessionId(id)) { err(red(`✖ Mã buổi "${a._[2]}" không hợp lệ: dùng tên thư mục trong content/sessions/ (xem npm run list)`)); return 1; }
  const sessions = root === ROOT ? PATHS.sessions : path.join(root, 'content', 'sessions');
  const file = path.join(sessions, id, 'session.json');
  if (!fs.existsSync(file)) { err(red(`✖ Không có buổi "${id}" (thiếu ${relTo(root, file)})`)); return 1; }
  let json;
  try { json = readJSON(file); } catch (e) { err(red(`✖ ${relTo(root, file)}: ${e.duplicate ? e.message : `JSON không hợp lệ: ${e.message}`}`)); return 1; }
  const list = Array.isArray(json && json.dictations) ? json.dictations : [];
  if (!list.length) { out(`Buổi ${id} chưa có bài chép chính tả.`); return 0; }
  let errors = 0, notes = 0;
  const cache = new Map();
  for (const d of list) {
    const bad = [], warn = [];
    const segs = Array.isArray(d && d.segments) ? d.segments : [];
    const m = (d && d.media) || {};
    let dur = null;
    if (m.path) {
      const abs = path.join(root, ...String(m.path).split('/'));
      if (!/^(tai-lieu|content\/examples)\//.test(m.path) || String(m.path).split('/').includes('..')) bad.push(`media.path "${m.path}" không nằm trong tai-lieu/`);
      else if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) bad.push(`không có tệp ${m.path}`);
      else {
        if (!cache.has(abs)) cache.set(abs, mediaDuration(abs));
        dur = cache.get(abs);
        if (dur == null) warn.push(`không đọc được thời lượng của ${m.path}: chưa kiểm được mốc có vượt tệp không`);
      }
    } else if (d && d.source === 'tai-lieu') bad.push('nguồn "tai-lieu" mà không có media.path');
    const vid = m.videoId || (d && d.youtubeId) || '';
    if (d && d.source === 'youtube' && !vid) bad.push('nguồn "youtube" mà không có mã video ("media": { "videoId" })');
    const timed = !!m.path || (d && d.source === 'youtube');
    let prev = null;
    segs.forEach((s, k) => {
      const at = `câu ${k + 1}`;
      const hasT = Number.isFinite(s && s.start) && Number.isFinite(s && s.end);
      if (!hasT) { if (timed) bad.push(`${at}: thiếu mốc start, end`); return; }
      if (!(s.start < s.end)) bad.push(`${at}: start ${vi(s.start)} không nhỏ hơn end ${vi(s.end)}`);
      if (prev) {
        if (s.start < prev.start) bad.push(`${at}: bắt đầu ở ${mmss(s.start)}, trước câu trên (${mmss(prev.start)})`);
        else if (prev.end - s.start > DICTATION_LIMITS.overlap + 1e-6) bad.push(`${at}: chồng lấn câu trên ${vi(r3(prev.end - s.start))} s (tối đa ${vi(DICTATION_LIMITS.overlap)} s)`);
      }
      if (dur != null && s.end > dur + 0.5) bad.push(`${at}: kết thúc ở ${mmss(s.end)}, vượt thời lượng tệp (${mmss(dur)})`);
      prev = s;
    });
    errors += bad.length;
    notes += warn.length;
    const span = segs.length && Number.isFinite(segs[0].start) ? ` · ${mmss(segs[0].start)}–${mmss(segs[segs.length - 1].end)}` : '';
    out(`${bad.length ? red('✖') : warn.length ? yellow('▲') : green('✔')} ${d && d.id} · ${segs.length} câu${span}${m.path ? ` · ${m.path}${dur != null ? ` (${mmss(dur)})` : ''}` : m.tts ? ' · giọng máy' : vid ? ` · YouTube ${vid}` : ''}`);
    for (const x of bad.slice(0, 12)) out(red(`    ✖ ${x}`));
    if (bad.length > 12) out(red(`    ✖ … và ${bad.length - 12} lỗi nữa`));
    for (const x of warn) out(yellow(`    ▲ ${x}`));
  }
  out(`${errors ? red('✖') : green('✔')} ${list.length} bài chép · ${errors} lỗi · ${notes} lưu ý`);
  return errors ? 1 : 0;
}

/** Lệnh dictation; a: đối số đã tách của tools/content.mjs. Mã thoát 0 ổn · 1 lỗi. */
export async function cmdDictation(a, io = {}) {
  const sub = a._[1];
  if (sub === 'import') return cmdImport(a, io);
  if (sub === 'check') return cmdCheck(a, io);
  if (sub === 'new') return cmdNew(a, io);
  const err = io.err || ((s) => console.error(s));
  err(red(DICTATION_USAGE));
  err(red(IMPORT_USAGE));
  err(red(CHECK_USAGE));
  return 1;
}
