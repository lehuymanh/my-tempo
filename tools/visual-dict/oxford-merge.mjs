#!/usr/bin/env node
/**
 * Gộp bản chép từng trang của The Oxford Picture Dictionary (Anh–Việt) thành data/stage-NN.json của Từ điển Hình ảnh.
 *
 * Sách thứ hai nằm chung thư mục tai-lieu/visual-toeic với 4800 Visual TOEIC Words:
 *  - trang ảnh: `node tools/visual-dict.mjs extract "<oxford>.pdf" --pages 12-179 --page-offset 990` → pages/p1002…p1169.webp
 *    (trang catalog = 1000 + trang in trong sách, không trùng 4800);
 *  - chủ đề: work/oxford/chu-de.json = { parts: [{ stage, no, en, vi, pageStart, pageEnd }], topics: [{ code, en, vi, viSach, pageStart, pageEnd }] }
 *    (theo Mục lục trang ix–xi; pageStart/pageEnd là trang in);
 *  - từ: work/oxford/trang/bNNN.json mỗi trang một tệp { bookPage, topic, words: [{ no, word, viSach, vi, pos, ipa, example, exampleVi, section, note,
 *    marks?, focus? }] }; marks = [{ x, y, bookPage? }] chấm tâm con số trên tranh, focus = { x, y, w, h, bookPage? } vùng hình
 *    của từ, chuẩn hoá 0–1 theo ảnh trang; bookPage chỉ ghi khi số/hình nằm ở trang đối diện (khuôn: tools/lib/oxford-geo.mjs).
 * Mỗi Phần của sách là một Stage (11–22) có `book: "oxford"`; mỗi chủ đề là một unit; trang là trang "chỉ có từ" (hiện ảnh gốc
 * song ngữ, danh sách từ bên cạnh). Lỗi thì thoát mã 2 và không ghi gì. Không gọi mạng; dữ liệu sách chỉ ở trên máy.
 *
 * Mỗi từ giữ `no` (số in cạnh hình trên tranh) và có id ổn định `ox<trang>_<no>`, để chép lại hay chèn thêm từ không làm
 * đổi id của từ khác. Không ghi đè data/stage-NN.json đã có nếu thiếu --force, và không bao giờ ghi đè Stage của sách khác
 * (không có book "oxford"). Ghi qua tệp tạm rồi đổi tên: lỗi giữa chừng không để lại Stage dở.
 *
 * node tools/visual-dict/oxford-merge.mjs [--root tai-lieu/visual-toeic] [--force] [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { POS } from '../lib/visual-dict-words.mjs';
import { checkGeo, fromBookRefs, wordGeo } from '../lib/oxford-geo.mjs';

export const PAGE_BASE = 1000;
const IPA_RE = /^\/[^/]+\/(?:,\s*\/[^/]+\/)*$/;
const HANGUL = /[가-힯ᄀ-ᇿ㄰-㆏]/;
const isStr = (v) => typeof v === 'string';
const blank = (v) => !isStr(v) || !v.trim();
const clean = (v) => (isStr(v) ? v.trim().normalize('NFC') : '');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));

/** Bỏ viết hoa đầu câu, dấu chấm cuối, gạch nối của nghĩa in trong sách để so với nghĩa hiện đại. */
const plainVi = (s) => clean(s).replace(/[.]+$/, '').toLocaleLowerCase('vi').replace(/-/g, ' ').replace(/\s+/g, ' ');

/** Dựng các Stage từ chủ đề + trang đã chép. Trả { stages: Map<stage, json>, errors, warnings, report }. */
export function planOxford({ spec, pages }) {
  const errors = [];
  const warnings = [];
  const topicOf = new Map();
  for (const t of spec.topics || []) for (let b = t.pageStart; b <= t.pageEnd; b++) topicOf.set(b, t);
  const byBook = new Map();
  for (const p of pages) {
    if (!Number.isInteger(p.bookPage)) { errors.push(`${p._file}: thiếu bookPage.`); continue; }
    if (byBook.has(p.bookPage)) errors.push(`Trang ${p.bookPage}: có hai bản chép (${byBook.get(p.bookPage)._file}, ${p._file}).`);
    byBook.set(p.bookPage, p);
  }
  const stages = new Map();
  const report = [];
  for (const part of spec.parts || []) {
    const tag = `Phần ${part.no}`;
    const outPages = [];
    const units = [];
    let words = 0;
    for (let b = part.pageStart; b <= part.pageEnd; b++) {
      const at = `Trang ${b}`;
      const t = topicOf.get(b);
      if (!t) { errors.push(`${at}: không thuộc chủ đề nào trong chu-de.json.`); continue; }
      const p = byBook.get(b);
      if (!p) { errors.push(`${at} (${tag}): chưa có bản chép.`); continue; }
      if (p.topic && String(p.topic) !== t.code) warnings.push(`${at}: bản chép ghi chủ đề ${p.topic}, mục lục là ${t.code}.`);
      if (p.printedPage != null && p.printedPage !== b) warnings.push(`${at}: số trang in đọc được là ${p.printedPage}.`);
      const unitTitle = `${t.vi} – ${t.en}`;
      const sections = [];
      const outWords = [];
      const seenNo = new Map();
      const bookPage = b;
      (Array.isArray(p.words) ? p.words : []).forEach((w, i) => {
        const wat = `${at}, mục ${w && w.no ? w.no : `#${i + 1}`} "${w && isStr(w.word) ? w.word : '?'}"`;
        if (!w || typeof w !== 'object') { errors.push(`${at}: mục #${i + 1} không phải đối tượng.`); return; }
        if (blank(w.word)) errors.push(`${wat}: thiếu "word".`);
        if (blank(w.vi)) errors.push(`${wat}: thiếu nghĩa "vi".`);
        if (!POS.includes(w.pos)) errors.push(`${wat}: pos "${w.pos}" không hợp lệ (${POS.join(', ')}).`);
        if (blank(w.example)) errors.push(`${wat}: thiếu câu ví dụ.`);
        const ipa = clean(w.ipa);
        if (ipa && !IPA_RE.test(ipa)) errors.push(`${wat}: ipa "${ipa}" phải nằm trong /…/ (nhiều cách nối bằng ", ").`);
        for (const k of ['word', 'vi', 'viSach', 'example', 'exampleVi', 'note', 'section']) if (isStr(w[k]) && HANGUL.test(w[k])) errors.push(`${wat}: có chữ Hàn trong ${k}.`);
        const sec = clean(w.section);
        if (sec && !sections.includes(sec)) sections.push(sec);
        const notes = [];
        const vs = clean(w.viSach);
        const a = plainVi(vs);
        const b = plainVi(w.vi);
        // Ghi nghĩa in trong sách khi nó khác hẳn nghĩa hiện đại (vd. "phi trường" ↔ "sân bay"); chỉ thêm/bớt chữ ("giơ tay lên" ↔ "giơ tay") thì thôi
        if (vs && !a.includes(b) && !b.includes(a)) notes.push(`Sách in: ${vs.replace(/[.]+$/, '')}`);
        if (!blank(w.note)) notes.push(clean(w.note));
        const out = {
          word: clean(w.word),
          ipa,
          pos: w.pos,
          vi: clean(w.vi),
          collocation: '',
          example: clean(w.example),
          exampleVi: clean(w.exampleVi),
          note: notes.join(' · '),
        };
        const no = w.no == null ? '' : clean(String(w.no));
        if (no) {
          out.no = no;
          const slug = no.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          if (!slug) warnings.push(`${wat}: số trên tranh "${no}" không dùng làm id được, id theo vị trí.`);
          else if (seenNo.has(slug)) warnings.push(`${wat}: trùng số trên tranh với "${seenNo.get(slug)}", id theo vị trí.`);
          else { seenNo.set(slug, out.word); out.id = `ox${bookPage}_${slug}`; }
        }
        if (w.uncertain === true) out.uncertain = true;
        // Toạ độ trỏ ảnh (tuỳ chọn): đổi trang in sang trang catalog, làm sạch; lỗi toạ độ là lỗi gộp
        if (w.marks != null || w.focus != null) {
          const g = wordGeo({
            marks: Array.isArray(w.marks) ? w.marks.map((m) => fromBookRefs(m, PAGE_BASE)) : w.marks,
            focus: w.focus == null ? null : fromBookRefs(w.focus, PAGE_BASE),
          }, PAGE_BASE + bookPage);
          for (const e of g.errors) errors.push(`${wat}: ${e}.`);
          if (g.marks.length) out.marks = g.marks;
          if (g.focus) out.focus = g.focus;
        }
        // Khung nhãn in trên trang (bbox) và dải giấy trắng ngay dưới nhãn (meaningBbox, nơi ứng dụng viết nghĩa Việt):
        // [x, y, w, h] chuẩn hoá 0–1 theo ảnh trang của chính từ, đo từ OCR, tuỳ chọn
        for (const k of ['bbox', 'meaningBbox']) {
          if (w[k] == null) continue;
          const b = w[k];
          const ok = Array.isArray(b) && b.length === 4 && b.every((v) => typeof v === 'number' && v >= 0 && v <= 1)
            && b[2] > 0 && b[3] > 0 && b[0] + b[2] <= 1.0001 && b[1] + b[3] <= 1.0001;
          if (!ok) errors.push(`${wat}: ${k} phải là [x, y, w, h] trong 0–1.`);
          else out[k] = b.map((v) => Math.round(v * 10000) / 10000);
        }
        outWords.push(out);
      });
      if (!outWords.length) warnings.push(`${at}: không có từ nào.`);
      words += outWords.length;
      outPages.push({ page: PAGE_BASE + b, bookPage: b, unit: t.code, unitTitle, kind: 'content', sections, patches: [], crops: [], words: outWords });
      const u = units.find((x) => x.code === t.code);
      if (u) u.pageEnd = PAGE_BASE + b;
      else units.push({ code: t.code, title: unitTitle, pageStart: PAGE_BASE + b, pageEnd: PAGE_BASE + b });
    }
    const first = units[0] ? Number(units[0].code) : 0;
    const last = units.length ? Number(units[units.length - 1].code) : 0;
    const topics = (spec.topics || []).filter((t) => t.pageStart >= part.pageStart && t.pageEnd <= part.pageEnd);
    stages.set(part.stage, {
      stage: part.stage,
      book: 'oxford',
      title: `Phần ${part.no} · ${part.vi}`,
      subtitle: `${part.en} · Chủ đề ${first}–${last} · ${topics.map((t) => t.vi).join(', ')}`,
      units,
      pages: outPages,
    });
    report.push({ stage: part.stage, part: part.no, title: part.vi, pages: outPages.length, topics: units.length, words });
  }
  for (const b of byBook.keys()) if (!(spec.parts || []).some((pt) => b >= pt.pageStart && b <= pt.pageEnd)) warnings.push(`Trang ${b}: có bản chép nhưng nằm ngoài các Phần.`);
  // Chấm mồ côi, vùng không chứa chấm, chấm sang trang không có: lỗi. Trang trỏ dở: chỉ cảnh báo (đang chép dần)
  const geo = checkGeo([...stages.values()].flatMap((s) => s.pages), { partial: 'warn' });
  // (chấm, vùng sai khuôn đã báo ở trên và bị bỏ khỏi bản gộp, nên ở đây chỉ còn lỗi về quan hệ giữa số, chấm và vùng)
  errors.push(...geo.errors);
  warnings.push(...geo.warnings);
  return { stages, errors, warnings, report, geo: geo.totals };
}

export function readOxfordInput(root) {
  const dir = path.join(root, 'work', 'oxford');
  const spec = readJson(path.join(dir, 'chu-de.json'));
  const pdir = path.join(dir, 'trang');
  const pages = fs.existsSync(pdir)
    ? fs.readdirSync(pdir).filter((f) => /^b\d{3}\.json$/.test(f)).sort().map((f) => ({ ...readJson(path.join(pdir, f)), _file: f }))
    : [];
  return { spec, pages };
}

/** Stage đã có trên đĩa: không có --force thì không ghi đè; Stage của sách khác (không phải oxford) thì không bao giờ. */
function guardExisting(root, stages, force) {
  const errors = [];
  for (const st of stages.keys()) {
    const name = `data/stage-${String(st).padStart(2, '0')}.json`;
    const f = path.join(root, name);
    if (!fs.existsSync(f)) continue;
    let book = null;
    try { book = readJson(f).book || ''; } catch { book = null; }
    if (book !== null && book !== 'oxford') { errors.push(`${name} là Stage của sách khác: không bao giờ ghi đè, kể cả với --force.`); continue; }
    if (!force) errors.push(`${name} đã có: không ghi đè (dùng --force nếu thật sự muốn thay).`);
  }
  return errors;
}

/** Ghi data/stage-NN.json (thụt lề 2, LF) qua tệp tạm rồi đổi tên. Không ghi gì khi có lỗi hoặc dryRun. */
export function mergeOxford({ root, dryRun = false, force = false }) {
  const plan = planOxford(readOxfordInput(root));
  plan.errors.push(...guardExisting(root, plan.stages, force));
  plan.written = [];
  if (!plan.errors.length && !dryRun) {
    const dataDir = path.join(root, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    const tmps = [];
    try {
      for (const [st, data] of plan.stages) {
        const dest = path.join(dataDir, `stage-${String(st).padStart(2, '0')}.json`);
        const tmp = `${dest}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
        tmps.push([tmp, dest]);
      }
      for (const [tmp, dest] of tmps) { fs.renameSync(tmp, dest); plan.written.push(dest); }
    } finally {
      for (const [tmp] of tmps) fs.rmSync(tmp, { force: true });
    }
  }
  return plan;
}

function main(argv) {
  const ri = argv.indexOf('--root');
  const root = path.resolve(ri >= 0 ? argv[ri + 1] : path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'tai-lieu', 'visual-toeic'));
  const dryRun = argv.includes('--dry-run');
  const plan = mergeOxford({ root, dryRun, force: argv.includes('--force') });
  for (const r of plan.report) console.log(`Stage ${r.stage} · Phần ${r.part} ${r.title}: ${r.pages} trang, ${r.topics} chủ đề, ${r.words} từ`);
  const total = plan.report.reduce((n, r) => n + r.words, 0);
  if (plan.geo && (plan.geo.marked || plan.geo.focus)) console.log(`Trỏ ảnh: ${plan.geo.marked}/${plan.geo.nos} số có chấm, ${plan.geo.focus} vùng tranh, ${plan.geo.pagesDone}/${plan.geo.pages} trang đủ (chi tiết: node tools/visual-dict/oxford-check.mjs)`);
  for (const w of plan.warnings.slice(0, 40)) console.log(`▲ ${w}`);
  if (plan.errors.length) {
    for (const e of plan.errors.slice(0, 60)) console.error(`✖ ${e}`);
    console.error(`${plan.errors.length} lỗi: không ghi gì.`);
    process.exit(2);
  }
  console.log(`${dryRun ? 'Kiểm xong (--dry-run, chưa ghi)' : 'Đã ghi data/stage-11…22.json'}: ${total} từ, ${plan.warnings.length} lưu ý. Tiếp: node tools/visual-dict.mjs catalog`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
