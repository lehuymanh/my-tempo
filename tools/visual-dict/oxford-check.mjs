#!/usr/bin/env node
/**
 * Kiểm toạ độ "trỏ ảnh" của sách Oxford (v8-3) và báo độ phủ từng trang.
 *
 * Đọc data/stage-NN.json có book "oxford" (mặc định) hoặc bản chép work/oxford/trang/bNNN.json (--trang), rồi kiểm:
 *  - mỗi số trên tranh (`no`) có ít nhất một chấm (`marks`) khi trang đã bắt đầu trỏ (--strict: mọi trang);
 *  - không có chấm mồ côi (chấm hay vùng của từ không có số, chấm sang trang không có trong dữ liệu);
 *  - vùng tranh (`focus`) chứa chấm số của chính từ đó; chấm, vùng nằm trong 0–1;
 *  - bảng độ phủ: số có chấm / tổng số, số vùng, trạng thái (chưa trỏ, đang trỏ, đủ).
 * Khuôn toạ độ: tools/lib/oxford-geo.mjs. Chỉ đọc, không ghi gì, không gọi mạng. Có lỗi thì thoát mã 2.
 *
 * node tools/visual-dict/oxford-check.mjs [--root tai-lieu/visual-toeic] [--trang] [--strict] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkGeo, fromBookRefs } from '../lib/oxford-geo.mjs';
import { stageFiles } from '../lib/visual-dict-words.mjs';

const PAGE_BASE = 1000;
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));

/** Các trang Oxford theo khuôn Stage: [{ page, bookPage, words }]. */
export function loadOxfordPages(root, { trang = false } = {}) {
  if (trang) {
    const dir = path.join(root, 'work', 'oxford', 'trang');
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((f) => /^b\d{3}\.json$/.test(f)).sort().map((f) => {
      const p = readJson(path.join(dir, f));
      const b = Number(p.bookPage);
      return {
        page: PAGE_BASE + b,
        bookPage: b,
        words: (Array.isArray(p.words) ? p.words : []).map((w) => ({
          ...w,
          marks: Array.isArray(w.marks) ? w.marks.map((m) => fromBookRefs(m, PAGE_BASE)) : w.marks,
          focus: w.focus == null ? w.focus : fromBookRefs(w.focus, PAGE_BASE),
        })),
      };
    });
  }
  const out = [];
  for (const f of stageFiles(root)) {
    const st = readJson(f);
    if (st.book !== 'oxford') continue;
    for (const p of st.pages || []) out.push({ page: Number(p.page), bookPage: p.bookPage ?? null, words: p.words || [] });
  }
  return out;
}

const STATUS = { chua: 'chưa trỏ', do: 'đang trỏ', du: 'đủ', 'khong-so': 'không có số' };
const pct = (r) => `${Math.round(r * 100)}%`;

/** Bảng chữ cho người đọc. */
export function formatReport(res) {
  const lines = [];
  for (const r of res.pages) {
    const tail = r.missing.length && r.status === 'do' ? ` · thiếu ${r.missing.slice(0, 12).join(', ')}${r.missing.length > 12 ? '…' : ''}` : '';
    lines.push(`Tr.${String(r.bookPage ?? r.page).padStart(3)}  ${String(r.marked).padStart(3)}/${String(r.nos).padEnd(3)} ${pct(r.ratio).padStart(4)}  vùng ${String(r.focus).padStart(3)}  ${STATUS[r.status]}${tail}`);
  }
  const t = res.totals;
  lines.push(`Tổng: ${t.marked}/${t.nos} số có chấm (${t.nos ? pct(t.marked / t.nos) : '0%'}), ${t.focus} vùng tranh, ${t.pagesDone}/${t.pages} trang đủ, ${t.pagesStarted} trang đã bắt đầu.`);
  return lines.join('\n');
}

function main(argv) {
  const ri = argv.indexOf('--root');
  const root = path.resolve(ri >= 0 ? argv[ri + 1] : path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'tai-lieu', 'visual-toeic'));
  const pages = loadOxfordPages(root, { trang: argv.includes('--trang') });
  if (!pages.length) {
    console.log('Không thấy trang Oxford nào (chưa gộp Stage 11–22, hoặc thiếu work/oxford/trang/ khi dùng --trang).');
    return;
  }
  const res = checkGeo(pages, { strict: argv.includes('--strict') });
  if (argv.includes('--json')) console.log(JSON.stringify(res, null, 2));
  else {
    console.log(formatReport(res));
    for (const w of res.warnings.slice(0, 40)) console.log(`▲ ${w}`);
  }
  if (res.errors.length) {
    for (const e of res.errors.slice(0, 80)) console.error(`✖ ${e}`);
    console.error(`${res.errors.length} lỗi.`);
    process.exit(2);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
