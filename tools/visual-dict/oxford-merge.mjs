#!/usr/bin/env node
/**
 * Gộp bản chép từng trang của The Oxford Picture Dictionary (Anh–Việt) thành data/stage-NN.json của Từ điển Hình ảnh.
 *
 * Sách thứ hai nằm chung thư mục tai-lieu/visual-toeic với 4800 Visual TOEIC Words:
 *  - trang ảnh: `node tools/visual-dict.mjs extract "<oxford>.pdf" --pages 12-179 --page-offset 990` → pages/p1002…p1169.webp
 *    (trang catalog = 1000 + trang in trong sách, không trùng 4800);
 *  - chủ đề: work/oxford/chu-de.json = { parts: [{ stage, no, en, vi, pageStart, pageEnd }], topics: [{ code, en, vi, viSach, pageStart, pageEnd }] }
 *    (theo Mục lục trang ix–xi; pageStart/pageEnd là trang in);
 *  - từ: work/oxford/trang/bNNN.json mỗi trang một tệp { bookPage, topic, words: [{ no, word, viSach, vi, pos, ipa, example, exampleVi, section, note }] }.
 * Mỗi Phần của sách là một Stage (11–22) có `book: "oxford"`; mỗi chủ đề là một unit; trang là trang "chỉ có từ" (hiện ảnh gốc
 * song ngữ, danh sách từ bên cạnh). Lỗi thì thoát mã 2 và không ghi gì. Không gọi mạng; dữ liệu sách chỉ ở trên máy.
 *
 * node tools/visual-dict/oxford-merge.mjs [--root tai-lieu/visual-toeic] [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { POS } from '../lib/visual-dict-words.mjs';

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
        if (w.uncertain === true) out.uncertain = true;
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
  return { stages, errors, warnings, report };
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

/** Ghi data/stage-NN.json (thụt lề 2, LF). Không ghi gì khi có lỗi hoặc dryRun. */
export function mergeOxford({ root, dryRun = false }) {
  const plan = planOxford(readOxfordInput(root));
  if (!plan.errors.length && !dryRun) {
    for (const [st, data] of plan.stages) {
      fs.writeFileSync(path.join(root, 'data', `stage-${String(st).padStart(2, '0')}.json`), `${JSON.stringify(data, null, 2)}\n`);
    }
  }
  return plan;
}

function main(argv) {
  const ri = argv.indexOf('--root');
  const root = path.resolve(ri >= 0 ? argv[ri + 1] : path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'tai-lieu', 'visual-toeic'));
  const dryRun = argv.includes('--dry-run');
  const plan = mergeOxford({ root, dryRun });
  for (const r of plan.report) console.log(`Stage ${r.stage} · Phần ${r.part} ${r.title}: ${r.pages} trang, ${r.topics} chủ đề, ${r.words} từ`);
  const total = plan.report.reduce((n, r) => n + r.words, 0);
  for (const w of plan.warnings.slice(0, 40)) console.log(`▲ ${w}`);
  if (plan.errors.length) {
    for (const e of plan.errors.slice(0, 60)) console.error(`✖ ${e}`);
    console.error(`${plan.errors.length} lỗi: không ghi gì.`);
    process.exit(2);
  }
  console.log(`${dryRun ? 'Kiểm xong (--dry-run, chưa ghi)' : 'Đã ghi data/stage-11…22.json'}: ${total} từ, ${plan.warnings.length} lưu ý. Tiếp: node tools/visual-dict.mjs catalog`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
