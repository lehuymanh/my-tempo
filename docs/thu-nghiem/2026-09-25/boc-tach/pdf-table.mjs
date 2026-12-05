// Prototype: tables from `pdftotext -table` (xpdf 4.06) text. Columns = aligned start positions of segments separated by
// 2+ spaces; a line whose first column is empty continues the previous row (wrapped cell). A table starts at a line with
// 3+ segments and ends at the first line off the column grid or with only one filled cell (a heading after the table).
// Justified prose (2+ spaces inside sentences) is rejected: at least 3 columns must be filled in half of the rows.
// A table cut by a page break is joined with the first table of the next page when the column count matches.
// Usage: node pdf-table.mjs <pdftotext-table.txt>   → Markdown tables on stdout
import fs from 'node:fs';

const segs = (line) => [...line.matchAll(/\S+(?: \S+)*/g)].map((m) => ({ x: m.index, t: m[0] }));
function pageTables(pageText) {
  const lines = pageText.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const head = segs(lines[i]);
    if (head.length < 3) continue;
    const cols = head.map((s) => s.x);
    const near = (x) => cols.findIndex((c) => Math.abs(c - x) <= 2);
    const rows = [head.map((s) => s.t)];
    let j = i + 1;
    for (; j < lines.length; j++) {
      const s = segs(lines[j]);
      if (!s.length || s.some((x) => near(x.x) < 0)) break;          // off the grid: table ended
      const cells = Array(cols.length).fill('');
      for (const x of s) cells[near(x.x)] = x.t;
      if (!cells[0]) { rows[rows.length - 1] = rows[rows.length - 1].map((c, k) => (cells[k] ? `${c} ${cells[k]}`.trim() : c)); continue; }
      if (cells.filter(Boolean).length === 1) break;                  // "ĐÁP ÁN", "Ghi chú…": a heading, not a row
      rows.push(cells);
    }
    const body = rows.slice(1);
    const filled = cols.filter((_, k) => body.filter((r) => r[k]).length >= body.length / 2).length;
    if (rows.length >= 2 && filled >= 3) { out.push({ startLine: i, endsAtPageEnd: j === lines.length, cols: cols.length, rows }); i = j - 1; }
  }
  return out;
}
/** All tables of a document (pages split by \f), joining tables continued on the next page. */
export function tablesFromTableMode(text) {
  const all = [];
  text.split('\f').forEach((page, p) => {
    const lines = page.replace(/\r/g, '').split('\n').filter((l) => l.trim());
    const prev = all[all.length - 1];
    let ts = pageTables(page);
    // continuation at the top of this page: its first line is data, not a header
    if (prev?.endsAtPageEnd && lines.length) {
      const first = pageTables(`${lines[0].replace(/\S/g, 'X')}\n${page}`)[0];   // re-run with a dummy header of the same grid
      if (first && first.startLine === 0 && first.cols === prev.cols) {
        prev.rows.push(...first.rows.slice(1)); prev.endsAtPageEnd = first.endsAtPageEnd; prev.pages.push(p + 1);
        ts = ts.filter((t) => t.startLine > first.rows.length - 1);
      }
    }
    all.push(...ts.map((t) => ({ ...t, pages: [p + 1] })));
  });
  return all;
}

if (process.argv[1]?.endsWith('pdf-table.mjs') && process.argv[2]) {
  for (const t of tablesFromTableMode(fs.readFileSync(process.argv[2], 'utf8'))) {
    console.log(`<!-- pages ${t.pages.join(',')}, ${t.rows.length - 1} rows × ${t.cols} columns -->`);
    t.rows.forEach((r, k) => { console.log(`| ${r.join(' | ')} |`); if (!k) console.log(`|${' --- |'.repeat(r.length)}`); });
  }
}
