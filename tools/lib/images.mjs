/**
 * Lệnh image (ADR-003 quyết định 6, ADR-004 quyết định 3): ảnh cho mặt sau thẻ của từ cụ thể. Nguồn: Wikimedia Commons
 * (ảnh thu nhỏ 330 px), Openverse làm dự phòng (chỉ cc0, pdm, by, by-sa). Không bao giờ dùng Unsplash.
 * - listImages: tìm khái niệm của từ trên Wikidata theo từ tiếng Anh VÀ nghĩa tiếng Việt, đưa ảnh đại diện (P18) của khái
 *   niệm lên đầu, xếp hạng và bỏ ảnh không an toàn (tools/lib/image-pick.mjs). Không tải ảnh.
 * - pickImage: tải ảnh thu nhỏ đã chọn vào tai-lieu/tu-vung/img/, kiểm tra cấu trúc và cỡ (< 80 KB), XOÁ siêu dữ liệu
 *   (EXIF có GPS, XMP, chú thích), ghi công vào tai-lieu/tu-vung/_nguon.json, đặt image và imageCredit.
 * - autoImages (--auto): tự chọn khi chắc chắn (khái niệm khớp nghĩa, ảnh đại diện sạch); còn lại để người chọn.
 * - reviewSheet (--xem): tải ảnh ứng viên vào .tmp/xem-anh/ và ghép bảng ảnh đánh số để người học hoặc trợ lý AI xem rồi chọn.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, readJSON, writeJSON, fold, localToday, wordProblem } from './content.mjs';
import {
  createClient, NetError, commonsImageSearch, openverseSearch, commonsFiles, openverseImage, fileTitle, imageKind, THUMB_WIDTH, OPENVERSE_ID,
  wikidataSearch, wikidataEntities,
} from './wikimedia.mjs';
import { TU_VUNG, UsageError, readCredits, writeCredits, atomicWrite, claimName, creditText, mediaSlug, sha256 } from './audio.mjs';
import { resolveConcept, rankCandidates, autoChoice, cleanImage, meaningParts } from './image-pick.mjs';
import { runPowerShell, isWindows } from './win.mjs';

export const IMG_DIR = `${TU_VUNG}/img`;
/** Ảnh thu nhỏ phải nhỏ hơn 80 KB. */
export const IMAGE_MAX = 80 * 1024;
const IMAGE_MIN = 512;

const vocabOf = (json) => (Array.isArray(json.vocab) ? json.vocab : []).filter((v) => v && typeof v.word === 'string' && v.word.trim());

/** Lỗi mạng "mềm" (máy chủ trả lỗi, dữ liệu lạ): bỏ bước đó, không dừng cả lệnh. Mất mạng, quá tải: dừng. */
const soft = (e) => e instanceof NetError && (e.code === 'http' || e.code === 'api');

/** Nghĩa đầu tiên để tìm trên Wikidata tiếng Việt: "(n) hoá đơn; phiếu" → "hoá đơn". */
const viQuery = (meaning) => String(meaning || '').replace(/\([^)]*\)/g, ' ').split(/[,;/|]/)[0].replace(/\s+/g, ' ').trim();

/**
 * Ứng viên ảnh cho các từ chưa có ảnh (hoặc chỉ một từ). Không tải ảnh. Lỗi mạng dừng gọn (stopped), giữ kết quả các từ
 * đã tìm. Mỗi từ: { word, meaning, concept, candidates (đã xếp hạng, có score, why, fromP18), rejected, unsafe, fallback,
 * auto (ứng viên được tự chọn hoặc null), abstract (khái niệm không có ảnh đại diện: thường là từ trừu tượng) }.
 */
export async function listImages({ sessionFile, word = '', limit = 5, client = null, fetch, now, sleep, log = () => {}, concepts = true } = {}) {
  const vocab = vocabOf(readJSON(sessionFile));
  let targets;
  if (word) {
    const v = vocab.find((x) => fold(x.word) === fold(word));
    if (!v) throw new UsageError(`buổi này không có từ "${word}" trong "vocab"`);
    targets = [v];
  } else {
    targets = vocab.filter((v) => !v.image && !wordProblem(v.word));
  }
  targets = targets.map((v) => ({ word: v.word.normalize('NFC').trim(), meaning: String(v.meaning || '').normalize('NFC'), pos: v.pos || '' }));
  const net = client || createClient({ fetch, now, sleep });
  const out = { words: [], stopped: '', requests: 0 };
  try {
    // 1. Khái niệm (Wikidata): tìm theo từ tiếng Anh và theo nghĩa tiếng Việt, rồi lấy thông tin mọi mục một lượt
    const found = new Map(), concept = new Map(), p18 = new Map();
    if (concepts) {
      for (const t of targets) {
        log(`Wikidata: tìm khái niệm của "${t.word}"${t.meaning ? ` (${viQuery(t.meaning)})` : ''}`);
        try {
          const en = await wikidataSearch(net, t.word, 'en');
          const vi = meaningParts(t.meaning).length ? await wikidataSearch(net, viQuery(t.meaning), 'vi') : [];
          found.set(t.word, { en, vi });
        } catch (e) { if (!soft(e)) throw e; found.set(t.word, { en: [], vi: [] }); }
      }
      let entities = new Map();
      const ids = [...found.values()].flatMap((x) => [...x.en, ...x.vi]);
      if (ids.length) { try { entities = await wikidataEntities(net, ids); } catch (e) { if (!soft(e)) throw e; } }
      for (const t of targets) {
        const f = found.get(t.word) || { en: [], vi: [] };
        const c = resolveConcept(t, f.en, f.vi, entities);
        if (c) concept.set(t.word, c);
      }
      const titles = [...new Set([...concept.values()].map((c) => c.p18).filter(Boolean))];
      if (titles.length) {
        try {
          for (const [title, info] of await commonsFiles(net, titles, { thumbWidth: THUMB_WIDTH })) {
            if (info && info.thumbUrl) {
              p18.set(title, {
                source: 'commons', title: info.title, license: info.license, author: info.author, thumbUrl: info.thumbUrl, pageUrl: info.descriptionUrl,
                pick: info.title, categories: info.categories, description: info.description, width: info.width, height: info.height, mime: info.mime, fromP18: true,
              });
            }
          }
        } catch (e) { if (!soft(e)) throw e; }
      }
    }
    // 2. Tìm chữ trên Commons, Openverse khi ít; gộp ảnh đại diện lên đầu rồi xếp hạng
    for (const t of targets) {
      const w = t.word, c = concept.get(w) || null;
      const head = c && c.p18 && p18.get(c.p18) ? [p18.get(c.p18)] : [];
      log(`Commons: tìm ảnh cho "${w}"`);
      const found = await commonsImageSearch(net, w, { limit });
      let list = [...head, ...found.accepted], fallback = false;
      if (new Set(list.map((c) => String(c.pick).toLowerCase())).size < 3) {
        log(`Openverse: tìm thêm ảnh cho "${w}"`);
        list = [...list, ...(await openverseSearch(net, w, { limit }))];
        fallback = true;
      }
      const r = rankCandidates(list, { concept: c, word: w });
      out.words.push({
        word: w, meaning: t.meaning, concept: c, candidates: r.ranked.slice(0, limit), rejected: found.rejected.length, unsafe: r.unsafe, fallback,
        auto: autoChoice(c, r.ranked), abstract: !!(c && !c.p18),
      });
    }
  } catch (e) {
    if (!(e instanceof NetError)) throw e;
    out.stopped = e.message;
  }
  out.requests = net.stats.requests;
  return out;
}

/** "<từ>=File:Tên tệp.jpg" (hoặc URL trang tệp Commons) | "<từ>=openverse:<mã>" → { word, source, title | id }. */
export function parsePick(v) {
  const s = typeof v === 'string' ? v : '';
  const eq = s.indexOf('=');
  if (eq <= 0 || !s.slice(0, eq).trim()) {
    throw new UsageError('--pick cần dạng <từ>=<File:Tên tệp.jpg>, vd. --pick "warehouse=File:Warehouse interior.jpg" (hoặc <từ>=openverse:<mã> từ --list)');
  }
  const word = s.slice(0, eq).normalize('NFC').trim(), target = s.slice(eq + 1).trim();
  const ov = target.match(/^openverse:(.+)$/i);
  if (ov) {
    if (!OPENVERSE_ID.test(ov[1])) throw new UsageError(`mã Openverse "${ov[1]}" không hợp lệ (dùng đúng dòng "chọn" mà --list in ra)`);
    return { word, source: 'openverse', id: ov[1].toLowerCase() };
  }
  const title = fileTitle(target);
  if (!title) throw new UsageError(`"${target}" không phải tên tệp Commons (dạng File:Tên tệp.jpg)`);
  return { word, source: 'commons', title };
}

/**
 * Tải ảnh thu nhỏ đã chọn cho một từ và ghi vào session.json. Ảnh đã tải trước đó (cùng từ, cùng nguồn) được dùng
 * lại, không gọi mạng. Giấy phép không nhận được, ảnh ≥ 80 KB, byte đầu không phải ảnh → UsageError, không ghi gì.
 */
export async function pickImage({
  root = ROOT, sessionFile, pick, overwrite = false, client = null, fetch, now, sleep, today = localToday(), log = () => {},
} = {}) {
  const spec = typeof pick === 'string' ? parsePick(pick) : pick;
  const credits = readCredits(root);
  const v = vocabOf(readJSON(sessionFile)).find((x) => fold(x.word) === fold(spec.word));
  if (!v) throw new UsageError(`buổi này không có từ "${spec.word}" trong "vocab"`);
  const word = v.word.normalize('NFC').trim();
  if (v.image && !overwrite) throw new UsageError(`"${word}" đã có ảnh (${v.image}): chỉ thay khi người học muốn, bằng --overwrite`);
  const dir = path.join(root, ...IMG_DIR.split('/'));
  const sourceTitle = spec.source === 'commons' ? spec.title : `openverse:${spec.id}`;
  const res = { word, file: '', entry: null, credit: '', reused: false, written: false, requests: 0, removed: [] };

  const hit = Object.entries(credits).find(([name, e]) => e && e.kind === 'image' && fold(e.term) === fold(word)
    && String(e.sourceTitle).toLowerCase() === sourceTitle.toLowerCase() && fs.existsSync(path.join(dir, name)));
  if (hit) {
    [res.file, res.entry, res.reused] = [`${IMG_DIR}/${hit[0]}`, hit[1], true];
  } else {
    const net = client || createClient({ fetch, now, sleep });
    try {
      const info = spec.source === 'commons'
        ? (await commonsFiles(net, [spec.title], { thumbWidth: THUMB_WIDTH })).get(spec.title)
        : await openverseImage(net, spec.id);
      if (!info) throw new UsageError(`không tìm thấy ${sourceTitle}${spec.source === 'commons' ? ' trên Commons' : ''}`);
      if (!info.license.ok) throw new UsageError(`không dùng được ${sourceTitle}: giấy phép ${info.license.short} (${info.license.why}); chỉ nhận PD, CC0, CC BY, CC BY-SA`);
      if (!info.thumbUrl) throw new UsageError(`${sourceTitle} không có ảnh thu nhỏ`);
      log(`tải ảnh thu nhỏ ${THUMB_WIDTH} px: ${info.thumbUrl}`);
      let buf;
      try { buf = await net.getBinary(info.thumbUrl, { maxBytes: IMAGE_MAX - 1 }); } catch (e) {
        if (e instanceof NetError && e.code === 'size') throw new UsageError('ảnh thu nhỏ từ 80 KB trở lên: chọn ảnh khác (ảnh chụp JPEG thường nhỏ hơn PNG)');
        throw e;
      }
      if (!imageKind(buf)) throw new UsageError('tệp tải về không phải ảnh JPEG, PNG, GIF hay WebP (byte đầu không khớp)');
      if (buf.length < IMAGE_MIN) throw new UsageError(`ảnh tải về quá nhỏ (${buf.length} byte), có thể hỏng`);
      // Kiểm tra cấu trúc từng đoạn và xoá siêu dữ liệu (EXIF có thể chứa vị trí GPS, XMP, chú thích) trước khi lưu
      let clean;
      try { clean = cleanImage(buf); } catch (e) { throw new UsageError(`không dùng ảnh này: ${e.message} (chọn ảnh JPEG hoặc PNG khác)`); }
      if (clean.removed.length) log(`đã xoá siêu dữ liệu: ${clean.removed.join(', ')}`);
      buf = clean.buf;
      res.removed = clean.removed;
      const kind = clean.kind;
      const sha = sha256(buf);
      const { name, same } = claimName(dir, credits, (k) => `${mediaSlug(word)}${k}.${kind}`, sha);
      if (!same) atomicWrite(path.join(dir, name), buf);
      const entry = {
        term: word, accent: null, kind: 'image', source: spec.source, sourceTitle: spec.source === 'commons' ? info.title : sourceTitle,
        sourceUrl: info.descriptionUrl || info.pageUrl || '', author: info.author, license: info.license.short, licenseUrl: info.license.url,
        retrieved: today, modified: info.timestamp || '', sha256: sha,
      };
      credits[name] = entry;
      writeCredits(root, credits);
      [res.file, res.entry] = [`${IMG_DIR}/${name}`, entry];
    } finally {
      res.requests = net.stats.requests;
    }
  }

  // Đọc lại session.json ngay trước khi ghi: có thể đã đổi trong lúc tải
  const fresh = readJSON(sessionFile);
  const fv = vocabOf(fresh).find((x) => fold(x.word) === fold(word));
  if (!fv) throw new UsageError(`"${word}" không còn trong session.json: không ghi (ảnh đã tải: ${res.file})`);
  if (fv.image && fv.image !== res.file && !overwrite) throw new UsageError(`"${word}" vừa có ảnh khác (${fv.image}): không ghi đè (ảnh đã tải: ${res.file})`);
  res.credit = creditText(res.entry);
  if (fv.image !== res.file || fv.imageCredit !== res.credit) {
    fv.image = res.file;
    fv.imageCredit = res.credit;
    writeJSON(sessionFile, fresh);
    res.written = true;
  }
  return res;
}

/**
 * --auto: tự chọn ảnh cho từ mà khái niệm chắc chắn (nghĩa tiếng Việt khớp, tên tiếng Anh khớp) và ảnh đại diện của khái
 * niệm sạch; từ còn lại xếp vào "cần chọn" (review) hoặc "trừu tượng" (không có ảnh đại diện, thường không cần ảnh).
 */
export async function autoImages({ root = ROOT, sessionFile, word = '', client = null, fetch, now, sleep, today = localToday(), log = () => {} } = {}) {
  const net = client || createClient({ fetch, now, sleep });
  const listed = await listImages({ sessionFile, word, client: net, log });
  const res = { picked: [], review: [], abstract: [], failed: [], stopped: listed.stopped, requests: 0 };
  for (const w of listed.words) {
    if (!w.auto) {
      (w.abstract || !w.candidates.length ? res.abstract : res.review).push(w);
      continue;
    }
    try {
      const r = await pickImage({ root, sessionFile, pick: { word: w.word, source: 'commons', title: w.auto.pick }, client: net, today, log });
      res.picked.push({ word: w.word, file: r.file, credit: r.credit, concept: w.concept, removed: r.removed || [] });
    } catch (e) {
      if (e instanceof NetError) { res.stopped = e.message; break; }
      if (!(e instanceof UsageError)) throw e;
      res.failed.push({ word: w.word, why: e.message });
      res.review.push(w);
    }
  }
  res.requests = net.stats.requests;
  return res;
}

/**
 * --xem: tải ảnh thu nhỏ của tối đa `per` ứng viên mỗi từ (đã làm sạch) vào <root>/.tmp/xem-anh/, ghép bảng ảnh đánh số
 * <tu>.png (Windows, System.Drawing) để người học hoặc trợ lý AI xem rồi chọn bằng --pick. Không ghi vào session.json.
 */
export async function reviewSheet({ root = ROOT, sessionFile, word = '', per = 6, onlyUnsure = true, client = null, fetch, now, sleep, log = () => {} } = {}) {
  const net = client || createClient({ fetch, now, sleep });
  const listed = await listImages({ sessionFile, word, limit: per, client: net, log });
  const dir = path.join(root, '.tmp', 'xem-anh');
  fs.mkdirSync(dir, { recursive: true });
  const res = { words: [], stopped: listed.stopped, dir: path.relative(root, dir).split(path.sep).join('/'), requests: 0 };
  for (const w of listed.words) {
    if (onlyUnsure && !word && w.auto) continue;
    const slug = mediaSlug(w.word);
    const items = [];
    for (const [i, c] of w.candidates.slice(0, per).entries()) {
      try {
        const buf = cleanImage(await net.getBinary(c.thumbUrl, { maxBytes: 400 * 1024 })).buf;
        const file = path.join(dir, `${slug}-${i + 1}.${imageKind(buf) === 'png' ? 'png' : 'jpg'}`);
        fs.writeFileSync(file, buf);
        items.push({ n: i + 1, file, candidate: c });
      } catch (e) {
        if (e instanceof NetError && !soft(e) && e.code !== 'size') { res.stopped = e.message; break; }
        log(`bỏ ảnh ${c.pick}: ${e.message}`);
      }
    }
    let sheet = '';
    if (items.length && isWindows) {
      const out = path.join(dir, `${slug}.png`);
      const r = runPowerShell(`
Add-Type -AssemblyName System.Drawing
$cell = 340; $cols = [Math]::Min(3, $Job.files.Count); $rows = [Math]::Ceiling($Job.files.Count / 3)
$bmp = New-Object System.Drawing.Bitmap ($cols * $cell), ($rows * ($cell + 26))
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.Color]::White)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$font = New-Object System.Drawing.Font('Segoe UI', 14, [System.Drawing.FontStyle]::Bold)
for ($i = 0; $i -lt $Job.files.Count; $i++) {
  $img = [System.Drawing.Image]::FromFile($Job.files[$i])
  $x = ($i % 3) * $cell; $y = [Math]::Floor($i / 3) * ($cell + 26)
  $s = [Math]::Min(330 / $img.Width, 330 / $img.Height)
  $w = [int]($img.Width * $s); $h = [int]($img.Height * $s)
  $g.DrawImage($img, $x + 5 + [int]((330 - $w) / 2), $y + 26 + [int]((330 - $h) / 2), $w, $h)
  $g.FillRectangle([System.Drawing.Brushes]::Black, $x + 5, $y + 2, 30, 24)
  $g.DrawString([string]($i + 1), $font, [System.Drawing.Brushes]::White, $x + 11, $y + 1)
  $img.Dispose()
}
$bmp.Save($Job.out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
@{ ok = $true }
`, { files: items.map((x) => x.file), out }, { timeout: 60000 });
      if (r.ok) sheet = path.relative(root, out).split(path.sep).join('/');
    }
    res.words.push({ word: w.word, meaning: w.meaning, concept: w.concept, sheet, items: items.map((x) => ({ n: x.n, file: path.relative(root, x.file).split(path.sep).join('/'), pick: x.candidate.pick, title: x.candidate.title, license: x.candidate.license.short, why: x.candidate.why })) });
    if (res.stopped) break;
  }
  res.requests = net.stats.requests;
  return res;
}
