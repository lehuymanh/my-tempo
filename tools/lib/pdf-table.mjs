/**
 * Dựng bảng từ đầu ra `pdftotext -table` (xpdf 4.06), không phụ thuộc thư viện.
 *
 *   tablesFromTableMode(text) → [{ pages: [số trang], cols, rows: [[ô…]…] }]   hàng đầu là hàng tiêu đề
 *   tableMarkdown(table)      → bảng Markdown "| a | b |"
 *
 * Cột = vị trí bắt đầu (thẳng hàng) của các đoạn chữ cách nhau từ 2 dấu cách. Dòng có ô đầu trống nối vào hàng trước
 * (ô bị xuống dòng). Bảng bắt đầu ở dòng có từ 3 đoạn và kết thúc ở dòng lệch lưới hoặc chỉ có một ô (tiêu đề sau
 * bảng). Văn xuôi căn đều (2 dấu cách giữa câu) bị loại: ít nhất 3 cột phải có chữ ở một nửa số hàng. Bảng bị ngắt
 * trang được nối với bảng đầu trang sau khi cùng số cột.
 */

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
      if (!s.length || s.some((x) => near(x.x) < 0)) break; // lệch lưới: hết bảng
      const cells = Array(cols.length).fill('');
      for (const x of s) cells[near(x.x)] = cells[near(x.x)] ? `${cells[near(x.x)]} ${x.t}` : x.t;
      if (!cells[0]) { rows[rows.length - 1] = rows[rows.length - 1].map((c, k) => (cells[k] ? `${c} ${cells[k]}`.trim() : c)); continue; }
      if (cells.filter(Boolean).length === 1) break; // "ĐÁP ÁN", "Ghi chú…": tiêu đề, không phải hàng
      rows.push(cells);
    }
    const body = rows.slice(1);
    const filled = cols.filter((_, k) => body.filter((r) => r[k]).length >= body.length / 2).length;
    if (rows.length >= 2 && filled >= 3) {
      out.push({ startLine: i, endsAtPageEnd: j === lines.length, cols: cols.length, rows });
      i = j - 1;
    }
  }
  return out;
}

/** Mọi bảng của tài liệu (các trang ngăn bởi \f), nối bảng vắt sang trang sau. */
export function tablesFromTableMode(text) {
  const all = [];
  const pages = String(text || '').split('\f');
  if (pages.length > 1 && !pages[pages.length - 1].trim()) pages.pop();
  pages.forEach((page, p) => {
    const lines = page.replace(/\r/g, '').split('\n').filter((l) => l.trim());
    const prev = all[all.length - 1];
    let ts = pageTables(page);
    // Phần tiếp của bảng trang trước: dòng đầu trang là dữ liệu, không phải tiêu đề → chạy lại với tiêu đề giả cùng lưới
    if (prev && prev.endsAtPageEnd && prev.pages[prev.pages.length - 1] === p && lines.length) {
      const first = pageTables(`${lines[0].replace(/\S/g, 'X')}\n${page}`)[0];
      if (first && first.startLine === 0 && first.cols === prev.cols) {
        prev.rows.push(...first.rows.slice(1));
        prev.endsAtPageEnd = first.endsAtPageEnd;
        prev.pages.push(p + 1);
        ts = ts.filter((t) => t.startLine > first.rows.length - 1);
      }
    }
    all.push(...ts.map((t) => ({ ...t, pages: [p + 1] })));
  });
  return all.map(({ pages: pg, cols, rows }) => ({ pages: pg, cols, rows }));
}

const cell = (s) => String(s).replace(/\|/g, '\\|');

/** Bảng Markdown: hàng đầu là tiêu đề. */
export function tableMarkdown(t) {
  const [head, ...body] = t.rows;
  return [`| ${head.map(cell).join(' | ')} |`, `|${' --- |'.repeat(head.length)}`, ...body.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');
}
