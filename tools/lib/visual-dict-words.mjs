/**
 * Từ điển Hình ảnh: phần dựng dữ liệu KHÔNG cần Python.
 *  - buildCatalog(root): dựng catalog.js từ data/stage-*.json + pages/manifest.json (cùng kết quả với cmd_render
 *    trong tools/lib/visual-dict-render.py, trừ generatedAt). Việc Việt hoá trang vẫn do render.py làm.
 *  - mergeWords({ inDir, root }): gộp các tệp lô "chỉ có từ" (stage 04–10, không bbox/patch/crop) thành data/stage-NN.json.
 * Dữ liệu sách nằm ở tai-lieu/visual-toeic/ (ngoài git, không vào gói phát hành). Không gọi mạng.
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildCatalogJs } from './visual-dict-pack.mjs';
import { cleanFocus } from './oxford-geo.mjs';

const PREFIX = 'tai-lieu/visual-toeic';
export const POS = Object.freeze(['n', 'v', 'adj', 'adv', 'prep', 'conj', 'phr']);
const HANGUL = /[가-힯ᄀ-ᇿ㄰-㆏]/;
const IPA_RE = /^\/[^/]+\/(?:,\s*\/[^/]+\/)*$/;
const KINDS = ['divider', 'content', 'quiz', 'other'];

/** Như Python dict.get(k, d): khoá có mặt (kể cả null) thì lấy giá trị, chưa có thì mặc định. */
const get = (o, k, d) => (o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : d);
const truthy = (v) => (Array.isArray(v) ? v.length > 0 : !!v);
const pad = (n, w) => String(n).padStart(w, '0');

/** Giống norm_word_key của render.py. */
export function normWordKey(w) {
  return String(w).trim().toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
}

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));

export function stageFiles(root) {
  const dir = path.join(root, 'data');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => /^stage-.*\.json$/.test(f)).sort().map((f) => path.join(dir, f));
}

/** Dựng đối tượng catalog (cùng hình dạng, cùng ngữ nghĩa với cmd_render). `now` chỉ dùng cho generatedAt. */
export function buildCatalog(root, { now = new Date() } = {}) {
  const manifestPath = path.join(root, 'pages', 'manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error('Chưa có pages/manifest.json (chưa trích xuất trang PDF).');
  const manifest = readJson(manifestPath);
  const viDir = path.join(root, 'vi');
  const stages = [];
  const units = [];
  const pages = {};
  const crops = {};
  const words = [];

  for (const sf of stageFiles(root)) {
    const sdata = readJson(sf);
    const stNum = parseInt(sdata.stage, 10);
    const stPages = (sdata.pages || []).map((p) => parseInt(p.page, 10));
    const stWordCount = (sdata.pages || []).reduce((n, p) => n + (p.words || []).length, 0);
    stages.push({
      stage: stNum,
      title: get(sdata, 'title', `Stage ${pad(stNum, 2)}`),
      subtitle: get(sdata, 'subtitle', ''),
      pageStart: stPages.length ? Math.min(...stPages) : null,
      pageEnd: stPages.length ? Math.max(...stPages) : null,
      localizedPages: stPages.length,
      wordCount: stWordCount,
    });
    // Sách thứ hai chung thư mục (vd. "oxford"); không có trường này = 4800 Visual TOEIC
    if (sdata.book) stages[stages.length - 1].book = sdata.book;
    for (const u of sdata.units || []) units.push({ stage: stNum, ...u });
    for (const p of sdata.pages || []) {
      const pno = parseInt(p.page, 10);
      const dim = get(get(manifest, 'pages', {}), String(pno), { w: 1165, h: 1654 });
      const viExists = fs.existsSync(path.join(viDir, `p${pad(pno, 3)}.webp`));
      const pWords = [];
      (p.words || []).forEach((w, idx) => {
        const wid = w.id || `p${pad(pno, 3)}_w${pad(idx + 1, 2)}`;
        const entry = {
          id: wid,
          word: w.word,
          key: normWordKey(w.word),
          ipa: get(w, 'ipa', ''),
          pos: get(w, 'pos', ''),
          vi: get(w, 'vi', ''),
          collocation: get(w, 'collocation', ''),
          example: get(w, 'example', ''),
          exampleVi: get(w, 'exampleVi', ''),
          note: get(w, 'note', ''),
          stage: stNum,
          unit: get(p, 'unit', ''),
          unitTitle: get(p, 'unitTitle', ''),
          page: pno,
          bookPage: get(p, 'bookPage', pno - 1),
          bbox: get(w, 'bbox', null),
          meaningBbox: get(w, 'meaningBbox', null),
          cropId: w.cropId || '',
        };
        if (truthy(w.aliases)) entry.aliases = w.aliases.map(normWordKey);
        // Số của từ trên tranh (Oxford): người học dò đúng hình trên trang gốc, không cần cắt ảnh
        if (w.no != null && w.no !== '') entry.no = String(w.no);
        // Toạ độ trỏ ảnh (Oxford, v8-3; khuôn ở tools/lib/oxford-geo.mjs): chép nguyên, ứng dụng làm sạch lại khi nạp
        if (Array.isArray(w.marks) && w.marks.length) entry.marks = w.marks;
        if (w.focus && typeof w.focus === 'object') entry.focus = w.focus;
        // Đúng vật của từ trong tranh 4800 có nhiều từ: đích của đường nối (khuôn như focus, luôn trên trang của từ)
        const target = w.target && !w.target.page ? cleanFocus(w.target, pno).value : null;
        if (target) entry.target = target;
        // Nghĩa gọn để viết vừa ô trên trang; danh sách từ, thẻ học và tìm kiếm vẫn dùng `vi` đầy đủ
        const viGon = typeof w.viGon === 'string' ? w.viGon.trim() : '';
        if (viGon && viGon !== entry.vi) entry.viGon = viGon;
        words.push(entry);
        pWords.push(wid);
      });
      for (const c of p.crops || []) {
        // Khung hình trên trang (0–1): bboxGoc là khung sát hình, bbox là khung cắt rộng; ứng dụng tô sáng vùng này
        const box = get(c, 'bboxGoc', null) || get(c, 'bbox', null);
        crops[c.id] = {
          id: c.id,
          page: pno,
          unit: get(p, 'unit', ''),
          unitTitle: get(p, 'unitTitle', ''),
          caption: get(c, 'caption', ''),
          src: `${PREFIX}/crops/${c.id}.webp`,
          ...(box ? { box } : {}),
        };
      }
      pages[String(pno)] = {
        page: pno,
        bookPage: get(p, 'bookPage', pno - 1),
        stage: stNum,
        unit: get(p, 'unit', ''),
        unitTitle: get(p, 'unitTitle', ''),
        kind: get(p, 'kind', 'content'),
        sections: get(p, 'sections', []),
        w: dim.w,
        h: dim.h,
        origSrc: `${PREFIX}/pages/p${pad(pno, 3)}.webp`,
        viSrc: viExists ? `${PREFIX}/vi/p${pad(pno, 3)}.webp` : `${PREFIX}/pages/p${pad(pno, 3)}.webp`,
        localized: viExists,
        wordIds: pWords,
        cropIds: (p.crops || []).map((c) => c.id),
      };
    }
  }
  return {
    version: 1,
    source: '4800 Visual TOEIC Words',
    generatedAt: now.toISOString(),
    totalPages: parseInt(get(manifest, 'totalPages', 281), 10),
    stages, units, pages, crops, words,
  };
}

/** Ghi catalog.js (tạm rồi đổi tên). Trả { out, bytes, stages, pages, words }. */
export function writeCatalog(root, out, opts) {
  const cat = buildCatalog(root, opts);
  const dest = path.resolve(out || path.join(root, 'catalog.js'));
  const text = buildCatalogJs(cat);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, dest);
  return { out: dest, bytes: Buffer.byteLength(text), stages: cat.stages.length, pages: Object.keys(cat.pages).length, words: cat.words.length };
}

// ---------------------------------------------------------------------------------------------------------------
// words-merge
// ---------------------------------------------------------------------------------------------------------------

const isStr = (v) => typeof v === 'string';
const blank = (v) => !isStr(v) || !v.trim();

function* strings(v, where) {
  if (isStr(v)) yield [where, v];
  else if (Array.isArray(v)) for (let i = 0; i < v.length; i++) yield* strings(v[i], `${where}[${i}]`);
  else if (v && typeof v === 'object') for (const k of Object.keys(v)) yield* strings(v[k], `${where}.${k}`);
}

/** Đọc mọi tệp lô trong thư mục. Trả { pages, files, errors }. */
export function readBatches(inDir) {
  const errors = [];
  const files = fs.existsSync(inDir) && fs.statSync(inDir).isDirectory()
    ? fs.readdirSync(inDir).filter((f) => /^p\d+-\d+\.json$/i.test(f) || (/\.json$/i.test(f) && !/^(package|tsconfig)/i.test(f))).sort()
    : [];
  if (!files.length) errors.push(`Không có tệp lô .json nào trong ${inDir}.`);
  const pages = [];
  const seen = new Map();
  for (const f of files) {
    let j;
    try { j = readJson(path.join(inDir, f)); } catch (e) { errors.push(`${f}: không đọc được JSON (${e.message}).`); continue; }
    if (!j || !Array.isArray(j.pages)) { errors.push(`${f}: thiếu mảng "pages".`); continue; }
    for (const p of j.pages) {
      const n = Number(p && p.page);
      if (!Number.isInteger(n) || n < 1) { errors.push(`${f}: trang có số "page" không hợp lệ (${JSON.stringify(p && p.page)}).`); continue; }
      if (seen.has(n)) { errors.push(`Trang ${n} xuất hiện hai lần: ${seen.get(n)} và ${f}.`); continue; }
      seen.set(n, f);
      pages.push({ ...p, page: n, _file: f });
    }
  }
  pages.sort((a, b) => a.page - b.page);
  return { pages, files, errors };
}

const stripCircled = (s) => String(s).replace(/[①-⑳⓪]/g, '').replace(/\s+/g, ' ').trim();

function subtitleOf(units) {
  const numeric = units.filter((u) => /^\d+$/.test(u.code));
  const codes = numeric.map((u) => u.code).sort();
  const titles = [];
  for (const u of numeric) {
    const t = stripCircled(u.title);
    if (t && !titles.includes(t)) titles.push(t);
  }
  const range = codes.length ? (codes[0] === codes[codes.length - 1] ? `Unit ${codes[0]}` : `Unit ${codes[0]}–${codes[codes.length - 1]}`) : '';
  return [range, titles.join(', ')].filter(Boolean).join(' · ');
}

/**
 * Gộp và kiểm. Không ghi gì. Trả { stages: Map<number, stageJson>, errors, warnings, report }.
 * `existing(stageNo)` cho biết tệp stage đã có (để từ chối ghi đè).
 */
export function planMerge(inDir, root, { force = false } = {}) {
  const { pages, files, errors } = readBatches(inDir);
  const warnings = [];
  const uncertain = [];
  const nfcBad = new Set();

  // 1. Gán stage theo thứ tự trang
  let cur = null;
  const byStage = new Map();
  for (const p of pages) {
    const kind = p.kind;
    if (!KINDS.includes(kind)) { errors.push(`Trang ${p.page} (${p._file}): kind "${kind}" không hợp lệ (divider, content, quiz, other).`); continue; }
    let st = Number.isInteger(p.stage) ? p.stage : null;
    if (kind === 'divider') {
      if (st == null) { errors.push(`Trang ${p.page} (${p._file}): trang bìa (divider) thiếu "stage".`); continue; }
      cur = st;
    } else if (st == null) {
      if (cur == null) { errors.push(`Trang ${p.page} (${p._file}): chưa có trang bìa Stage đứng trước trong dữ liệu đưa vào và trang này không ghi "stage".`); continue; }
      st = cur;
    } else cur = st;
    if (!byStage.has(st)) byStage.set(st, []);
    byStage.get(st).push({ ...p, stage: st });
  }

  // 2. Dựng từng stage + kiểm
  const stages = new Map();
  const perStage = [];
  for (const [st, list] of [...byStage.entries()].sort((a, b) => a[0] - b[0])) {
    const tag = `Stage ${pad(st, 2)}`;
    const divider = list.find((p) => p.kind === 'divider') || null;
    if (!divider) errors.push(`${tag}: không có trang bìa (divider).`);
    const rawUnits = divider && Array.isArray(divider.units) ? divider.units : [];
    // Dòng "확인테스트" (bài kiểm tra) không mã: bỏ qua, unit `test` suy ra từ trang quiz
    const isQuizLine = (u) => !!u && blank(u.code) && ((isStr(u.titleKo) && u.titleKo.includes('확인테스트')) || (isStr(u.title) && /kiểm tra/i.test(u.title)));
    const dUnits = rawUnits.filter((u) => !isQuizLine(u));
    if (dUnits.length !== rawUnits.length) warnings.push(`${tag}: bỏ qua dòng bài kiểm tra không mã trong danh sách unit của trang bìa (unit test lấy từ trang quiz).`);
    for (const u of dUnits) {
      if (!u || blank(u.code) || blank(u.title)) errors.push(`${tag}: mục units của trang bìa thiếu code hoặc title (${JSON.stringify(u)}).`);
    }
    const titleOfCode = new Map(dUnits.filter((u) => u && u.code).map((u) => [String(u.code), String(u.title || '')]));
    const stageTitle = divider && !blank(divider.stageTitle) ? divider.stageTitle.trim() : '';
    if (!stageTitle) errors.push(`${tag}: trang bìa thiếu "stageTitle".`);

    const outPages = [];
    const unitSpan = new Map(); // code -> {title, pageStart, pageEnd, words}
    let quiz = null;
    let wordTotal = 0;
    for (const p of list) {
      const at = `Trang ${p.page} (${p._file})`;
      const words = Array.isArray(p.words) ? p.words : [];
      if (p.kind !== 'content' && words.length) errors.push(`${at}: trang ${p.kind} không được có từ (đang có ${words.length}).`);
      let unit = '';
      let unitTitle = '';
      if (p.kind === 'divider') { unitTitle = `Mục lục Stage ${pad(st, 2)}`; }
      else if (p.kind === 'quiz') { unit = 'test'; unitTitle = `Bài kiểm tra Stage ${pad(st, 2)}`; quiz = quiz ? { ...quiz, pageEnd: p.page } : { pageStart: p.page, pageEnd: p.page }; }
      else if (p.kind === 'other') { unitTitle = isStr(p.note) ? p.note : ''; }
      else {
        unit = isStr(p.unit) ? p.unit.trim() : '';
        if (!unit) errors.push(`${at}: trang nội dung thiếu "unit".`);
        else if (!/^\d{3}$/.test(unit)) warnings.push(`${at}: mã unit "${unit}" không phải 3 chữ số.`);
        unitTitle = isStr(p.unitTitle) ? p.unitTitle.trim() : '';
        if (unit && dUnits.length && !titleOfCode.has(unit)) warnings.push(`${at}: unit ${unit} không có trong danh sách của trang bìa ${tag}.`);
        if (!words.length) warnings.push(`${at}: trang nội dung không có từ nào.`);
        if (unit) {
          const sp = unitSpan.get(unit) || { title: titleOfCode.get(unit) || unitTitle, pageStart: p.page, pageEnd: p.page, words: 0 };
          sp.pageEnd = Math.max(sp.pageEnd, p.page);
          sp.pageStart = Math.min(sp.pageStart, p.page);
          unitSpan.set(unit, sp);
        }
      }
      if (blank(unitTitle) && p.kind === 'content') errors.push(`${at}: thiếu "unitTitle".`);
      for (const k of ['unitTitle', 'stageTitle']) if (isStr(p[k]) && HANGUL.test(p[k])) errors.push(`${at}: chữ Hàn còn sót trong ${k}.`);

      const sections = [];
      const outWords = [];
      words.forEach((w, i) => {
        const id = `p${pad(p.page, 3)}_w${pad(i + 1, 2)}`;
        const wat = `${at}, từ #${i + 1} "${isStr(w && w.word) ? w.word : '?'}"`;
        if (!w || typeof w !== 'object') { errors.push(`${at}: từ #${i + 1} không phải đối tượng.`); return; }
        if (blank(w.word)) errors.push(`${wat}: thiếu "word".`);
        if (!POS.includes(w.pos)) errors.push(`${wat}: pos "${w.pos}" không hợp lệ (${POS.join(', ')}).`);
        if (blank(w.vi)) errors.push(`${wat}: thiếu nghĩa "vi".`);
        if (blank(w.example)) errors.push(`${wat}: thiếu câu ví dụ "example".`);
        const ipa = isStr(w.ipa) ? w.ipa.trim() : '';
        if (ipa && !IPA_RE.test(ipa)) errors.push(`${wat}: ipa "${ipa}" phải nằm trong dấu gạch chéo /…/ (nhiều giọng nối bằng ", ").`);
        for (const k of ['vi', 'exampleVi', 'note', 'collocation', 'section']) if (isStr(w[k]) && HANGUL.test(w[k])) errors.push(`${wat}: chữ Hàn còn sót trong ${k}.`);
        for (const [where, s] of strings(w, 'w')) if (s !== s.normalize('NFC')) nfcBad.add(`${wat} (${where.slice(2)})`);
        const sec = isStr(w.section) ? w.section.trim() : '';
        if (sec && !sections.includes(sec)) sections.push(sec);
        const out = {
          id,
          word: isStr(w.word) ? w.word.trim() : '',
          ipa,
          pos: w.pos,
          vi: isStr(w.vi) ? w.vi.trim() : '',
          collocation: isStr(w.collocation) ? w.collocation.trim() : '',
          example: isStr(w.example) ? w.example.trim() : '',
          exampleVi: isStr(w.exampleVi) ? w.exampleVi.trim() : '',
          note: isStr(w.note) ? w.note.trim() : '',
        };
        if (w.uncertain === true) { out.uncertain = true; uncertain.push({ stage: st, page: p.page, word: out.word, note: out.note }); }
        outWords.push(out);
      });
      if (unit && unitSpan.has(unit)) unitSpan.get(unit).words += outWords.length;
      wordTotal += outWords.length;
      for (const k of ['unitTitle', 'stageTitle']) if (isStr(p[k]) && p[k] !== p[k].normalize('NFC')) nfcBad.add(`${at} (${k})`);
      const bookPage = Number.isInteger(p.bookPage) ? p.bookPage : p.page - 1;
      outPages.push({
        page: p.page, bookPage, unit, unitTitle, kind: p.kind,
        sections: p.kind === 'quiz' ? ['Kiểm tra xác nhận'] : sections,
        patches: [], crops: [], words: outWords,
      });
    }
    if (isStr(stageTitle) && stageTitle !== stageTitle.normalize('NFC')) nfcBad.add(`${tag} (stageTitle)`);

    // khoảng trống trong phạm vi stage
    const nums = outPages.map((p) => p.page);
    const lo = Math.min(...nums);
    const hi = Math.max(...nums);
    const have = new Set(nums);
    const missing = [];
    for (let n = lo; n <= hi; n++) if (!have.has(n)) missing.push(n);
    if (missing.length) errors.push(`${tag}: thiếu trang ${missing.join(', ')} nằm trong phạm vi ${lo}–${hi} của Stage.`);
    for (const u of dUnits) if (u && u.code && !unitSpan.has(String(u.code)) && /^\d+$/.test(String(u.code))) warnings.push(`${tag}: unit ${u.code} (${u.title}) có trong trang bìa nhưng chưa có trang nội dung nào.`);

    const units = [];
    if (divider) units.push({ code: '', title: `Mục lục Stage ${pad(st, 2)}`, pageStart: divider.page, pageEnd: divider.page });
    const order = [...dUnits.map((u) => String(u.code)).filter((c) => unitSpan.has(c)), ...[...unitSpan.keys()].filter((c) => !titleOfCode.has(c)).sort()];
    for (const code of order) { const sp = unitSpan.get(code); units.push({ code, title: sp.title, pageStart: sp.pageStart, pageEnd: sp.pageEnd }); }
    if (quiz) units.push({ code: 'test', title: `Bài kiểm tra Stage ${pad(st, 2)}`, pageStart: quiz.pageStart, pageEnd: quiz.pageEnd });

    stages.set(st, {
      stage: st,
      title: stageTitle,
      subtitle: subtitleOf(dUnits.length ? dUnits.map((u) => ({ code: String(u.code), title: String(u.title || '') })) : [...unitSpan.entries()].map(([code, sp]) => ({ code, title: sp.title }))),
      units,
      pages: outPages,
    });
    perStage.push({ stage: st, title: stageTitle, pageStart: lo, pageEnd: hi, pages: outPages.length, words: wordTotal, units: order.map((c) => ({ code: c, title: unitSpan.get(c).title, words: unitSpan.get(c).words })), missing });
  }
  for (const s of nfcBad) errors.push(`Chuỗi chưa chuẩn NFC: ${s}.`);

  // 3. Trang thiếu giữa các stage (chỉ cảnh báo)
  const stageList = [...perStage].sort((a, b) => a.pageStart - b.pageStart);
  for (let i = 1; i < stageList.length; i++) {
    const a = stageList[i - 1];
    const b = stageList[i];
    if (b.pageStart - a.pageEnd > 1) warnings.push(`Chưa có trang ${a.pageEnd + 1}–${b.pageStart - 1} (giữa Stage ${pad(a.stage, 2)} và Stage ${pad(b.stage, 2)}).`);
  }

  // 4. Từ chối ghi đè
  const dataDir = path.join(root, 'data');
  for (const st of stages.keys()) {
    const f = path.join(dataDir, `stage-${pad(st, 2)}.json`);
    if (!fs.existsSync(f)) continue;
    if (!force) { errors.push(`data/stage-${pad(st, 2)}.json đã có: không ghi đè (dùng --force nếu thật sự muốn thay).`); continue; }
    let hasBbox = false;
    try { hasBbox = (readJson(f).pages || []).some((p) => (p.words || []).some((w) => w.bbox || w.meaningBbox)); } catch { /* tệp hỏng: cho ghi đè */ }
    if (hasBbox) errors.push(`data/stage-${pad(st, 2)}.json có toạ độ ô từ (dựng tay): không bao giờ ghi đè bằng dữ liệu chỉ có từ, kể cả với --force.`);
  }

  return { stages, errors, warnings, uncertain, perStage, files, pageCount: pages.length };
}

/** Câu báo cáo tiếng Việt. */
export function formatReport(plan, { dryRun = false } = {}) {
  const L = [];
  L.push(`Đọc ${plan.files.length} tệp lô, ${plan.pageCount} trang.`);
  for (const s of plan.perStage) {
    L.push(`Stage ${pad(s.stage, 2)} · ${s.title} · trang ${s.pageStart}–${s.pageEnd} (${s.pages} trang) · ${s.words} từ`);
    for (const u of s.units) L.push(`    Unit ${u.code} · ${u.title}: ${u.words} từ`);
  }
  if (plan.uncertain.length) {
    L.push(`Mục chưa chắc (${plan.uncertain.length}):`);
    for (const u of plan.uncertain) L.push(`  - Stage ${pad(u.stage, 2)} tr.${u.page} "${u.word}"${u.note ? `: ${u.note}` : ''}`);
  } else L.push('Không có mục nào đánh dấu chưa chắc.');
  if (plan.warnings.length) { L.push(`Cảnh báo (${plan.warnings.length}):`); for (const w of plan.warnings) L.push(`  ▲ ${w}`); }
  if (plan.errors.length) { L.push(`LỖI (${plan.errors.length}), không ghi gì:`); for (const e of plan.errors) L.push(`  ✘ ${e}`); }
  else L.push(dryRun ? 'Kiểm tra đạt (--dry-run: chưa ghi tệp nào).' : 'Kiểm tra đạt.');
  return L.join('\n');
}

/** Gộp và ghi data/stage-NN.json. Lỗi thì không ghi gì. Trả plan + written. */
export function mergeWords({ inDir, root, force = false, dryRun = false }) {
  const plan = planMerge(inDir, root, { force });
  const written = [];
  if (!plan.errors.length && !dryRun) {
    const dataDir = path.join(root, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    const tmps = [];
    try {
      for (const [st, data] of plan.stages) {
        const dest = path.join(dataDir, `stage-${pad(st, 2)}.json`);
        const tmp = `${dest}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
        tmps.push([tmp, dest]);
      }
      for (const [tmp, dest] of tmps) { fs.renameSync(tmp, dest); written.push(dest); }
    } finally {
      for (const [tmp] of tmps) fs.rmSync(tmp, { force: true });
    }
  }
  return { ...plan, written };
}
