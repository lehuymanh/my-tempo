#!/usr/bin/env node
/**
 * Sinh lại lời giải mẫu của kịch bản S15 (dien-dict): buổi có sẵn 20 từ vựng chưa có khối `dict`; người học nhờ điền từ điển,
 * KHÔNG tra trực tuyến. Chạy được trên mọi hệ điều hành (không gọi mạng); kết quả giống hệt từng byte ở mỗi lần chạy.
 *
 *   node tools/evals/make-fixtures-dict.mjs
 *
 * Đầu vào (viết tay, không sinh): fixtures/sessions/2026-10-13-tu-vung-van-phong/ (20 từ; mọi từ có trong lõi offline
 * data/tu-dien-loi.js; năm từ nhiều từ loại không có "pos": book, charge, present, fine, record; năm từ nhiều từ loại có "pos"
 * của giáo viên; mười từ chỉ một từ loại).
 *
 * Tệp sinh ra:
 *   golden/dien-dict/   lời giải mẫu: đúng đầu ra của `node tools/content.mjs dict <id>` (chỉ lõi offline, ngày tra 2026-10-16) trên
 *                       bản sao tạm. Lệnh gắn cờ "/vocab/<i>/pos" cho năm từ nhiều từ loại chưa có "pos" để người học (hoặc trợ lý, khi
 *                       nghĩa tiếng Việt đã cho biết từ loại) chọn; cờ còn lại là lời giải mẫu hợp lệ, vì cờ do người học duyệt rồi xoá.
 *                       Cách làm khác cũng đúng (ghi "pos" theo nghĩa rồi xoá cờ, theo lời cờ dặn): VARIANTS của grade.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { readJSON } from '../lib/content.mjs';
import { tempProject, exportDir, isMain, FIXTURES, GOLDEN } from './make-fixtures-lib.mjs';

export const TODAY = '2026-10-16';
export const SESSION = '2026-10-13-tu-vung-van-phong';
/** Năm từ nhiều từ loại chưa có pos: lệnh dict gắn cờ cho đúng các từ này. */
export const FLAGGED = ['book', 'charge', 'present', 'fine', 'record'];

async function main() {
  const p = tempProject({ today: TODAY, core: true });
  try {
    fs.cpSync(path.join(FIXTURES, 'sessions', SESSION), path.join(p.dir, 'content', 'sessions', SESSION), { recursive: true });
    const dry = p.must(['dict', SESSION, '--dry-run']);
    if (!/sẽ điền 20\/20 từ/.test(dry)) throw new Error(`lõi offline không có đủ 20 từ của buổi:\n${dry}`);
    const out = p.must(['dict', SESSION]);
    const flagged = (out.match(/Nhiều từ loại, chưa có "pos"[^:]*: (.+)/) || [])[1] || '';
    if (flagged.split(',').map((x) => x.trim()).sort().join() !== [...FLAGGED].sort().join()) throw new Error(`cờ "pos" không đúng năm từ nhiều từ loại: ${flagged}`);
    // Không lỗi; lưu ý duy nhất là các cờ vừa ghi ("còn 5 cờ chưa xử lý")
    const v = p.must(['validate']);
    if (!/ 0 lỗi · 1 lưu ý/.test(v) || !/còn 5 cờ chưa xử lý/.test(v)) throw new Error(`validate của lời giải mẫu không như dự kiến:\n${v}`);
    const G = path.join(GOLDEN, 'dien-dict');
    exportDir(p, `content/sessions/${SESSION}`, path.join(G, 'content', 'sessions', SESSION));
    const gold = readJSON(path.join(G, 'content', 'sessions', SESSION, 'session.json'));
    console.log(`✔ golden/dien-dict/ (${SESSION}: ${gold.vocab.filter((x) => x.dict && x.dict.senses.length).length}/${gold.vocab.length} từ có dict, ${gold.flags.length} cờ pos)`);
  } finally {
    p.cleanup();
  }
}

if (isMain(import.meta.url)) await main();
