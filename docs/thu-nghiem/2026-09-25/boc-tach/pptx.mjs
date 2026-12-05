// Prototype: zero-dependency PPTX → { slides: [{ n, file, title, hidden, blocks, notes, images }], markdown, warnings }.
// Slide order from presentation.xml <p:sldIdLst> + rels (not part names); text runs/fields/line breaks; bullets by level;
// a:tbl tables with gridSpan/rowSpan/hMerge/vMerge; pictures (+alt text); group shapes; speaker notes; reading order =
// title first, then top-to-bottom/left-to-right using positions (placeholders inherit position from the layout).
import fs from 'node:fs';
import path from 'node:path';
const P = new URL('../../../../tools/lib/', import.meta.url).href;
const { readZip } = await import(P + 'zip.mjs');
const { parseXml } = await import(P + 'docx.mjs');

const ln = (n) => n.slice(n.indexOf(':') + 1);
const els = (node) => (node?.children || []).filter((c) => typeof c === 'object');
const kid = (node, name) => els(node).find((c) => ln(c.name) === name);
const all = (node, name, out = []) => { for (const c of els(node)) { if (ln(c.name) === name) out.push(c); all(c, name, out); } return out; };
const rel = (base, target) => (target.startsWith('/') ? target.slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(base), target)));

function paragraphs(txBody) {
  return els(txBody).filter((p) => ln(p.name) === 'p').map((p) => {
    let s = '';
    for (const c of els(p)) {
      const n = ln(c.name);
      if (n === 'r' || n === 'fld') s += all(c, 't').map((t) => t.children.filter((x) => typeof x === 'string').join('')).join('');
      else if (n === 'br') s += '\n';
    }
    return { text: s, lvl: Number(kid(p, 'pPr')?.attrs.lvl || 0) };
  }).filter((p) => p.text.trim());
}
const off = (node) => { const o = all(node, 'off')[0]; return o ? { x: Number(o.attrs.x), y: Number(o.attrs.y) } : null; };
const phOf = (node) => { const ph = all(kid(node, 'nvSpPr') || kid(node, 'nvPicPr') || node, 'ph')[0]; return ph ? { type: ph.attrs.type || 'body', idx: ph.attrs.idx } : null; };

export function pptxToMarkdown(buf, { mediaDir } = {}) {
  const z = readZip(buf), warnings = [];
  const xml = (p) => (z.has(p) ? parseXml(z.get(p).toString('utf8')) : null);
  const relsOf = (part) => {
    const r = xml(path.posix.join(path.posix.dirname(part), '_rels', path.posix.basename(part) + '.rels'));
    return new Map(all(r, 'Relationship').map((x) => [x.attrs.Id, { type: ln(x.attrs.Type.split('/').pop()), target: x.attrs.TargetMode === 'External' ? x.attrs.Target : rel(part, x.attrs.Target) }]));
  };
  const pres = xml('ppt/presentation.xml');
  if (!pres) throw new Error('không phải PPTX (thiếu ppt/presentation.xml)');
  const presRels = relsOf('ppt/presentation.xml');
  const slides = [];
  all(pres, 'sldId').forEach((sid, i) => {
    const file = presRels.get(sid.attrs['r:id'])?.target;
    const doc = xml(file), rels = relsOf(file);
    const hidden = all(doc, 'sld')[0]?.attrs.show === '0' || doc?.children.find((c) => typeof c === 'object')?.attrs.show === '0';
    if (hidden) warnings.push(`slide ${i + 1} is hidden (show="0")`);
    // placeholder positions from the layout (slides usually omit xfrm for untouched placeholders)
    const layout = [...rels.values()].find((r) => r.type === 'slideLayout');
    const layoutPos = new Map();
    for (const s of all(xml(layout?.target), 'sp')) { const ph = phOf(s), o = off(kid(s, 'spPr')); if (ph && o) { layoutPos.set(`t:${ph.type}`, o); if (ph.idx) layoutPos.set(`i:${ph.idx}`, o); } }
    const shapes = [];
    const walk = (tree) => {
      for (const c of els(tree)) {
        const n = ln(c.name);
        if (n === 'grpSp') walk(c);
        else if (n === 'sp') {
          const ph = phOf(c), paras = paragraphs(kid(c, 'txBody'));
          if (!paras.length) continue;
          const pos = off(kid(c, 'spPr')) || (ph && (layoutPos.get(`i:${ph.idx}`) || layoutPos.get(`t:${ph.type}`))) || null;
          shapes.push({ kind: 'text', ph: ph?.type || '', pos, paras });
        } else if (n === 'graphicFrame') {
          const tbl = all(c, 'tbl')[0];
          if (!tbl) { warnings.push(`slide ${i + 1}: graphic frame without table (chart/SmartArt?) not read`); continue; }
          const rows = all(tbl, 'tr').map((tr) => all(tr, 'tc').map((tc) => ({ text: paragraphs(kid(tc, 'txBody')).map((p) => p.text).join('<br>'), h: tc.attrs.hMerge === '1', v: tc.attrs.vMerge === '1' })));
          rows.forEach((r, ri) => r.forEach((cell, ci) => { if (cell.h && ci > 0) cell.text = r[ci - 1].text; else if (cell.v && ri > 0) cell.text = rows[ri - 1][ci]?.text ?? ''; }));
          shapes.push({ kind: 'table', pos: off(kid(c, 'xfrm')), rows: rows.map((r) => r.map((x) => x.text)) });
        } else if (n === 'pic') {
          const emb = all(c, 'blip')[0]?.attrs['r:embed'], target = rels.get(emb)?.target || '';
          const alt = all(c, 'cNvPr')[0]?.attrs.descr || '';
          if (mediaDir && target && z.has(target)) { fs.mkdirSync(mediaDir, { recursive: true }); fs.writeFileSync(path.join(mediaDir, path.posix.basename(target)), z.get(target)); }
          shapes.push({ kind: 'image', pos: off(kid(c, 'spPr')), target, alt });
        }
      }
    };
    walk(all(doc, 'spTree')[0]);
    const isTitle = (s) => s.kind === 'text' && /^(title|ctrTitle)$/.test(s.ph);
    shapes.forEach((s, k) => { s.k = k; });
    shapes.sort((a, b) => (isTitle(b) - isTitle(a)) || ((a.pos?.y ?? 1e12) - (b.pos?.y ?? 1e12)) || ((a.pos?.x ?? 0) - (b.pos?.x ?? 0)) || (a.k - b.k));
    const notesPart = [...rels.values()].find((r) => r.type === 'notesSlide')?.target;
    const notesBody = notesPart ? all(xml(notesPart), 'sp').find((s) => phOf(s)?.type === 'body') : null;
    const title = shapes.filter(isTitle).map((s) => s.paras.map((p) => p.text).join(' ')).join(' / ');
    slides.push({ n: i + 1, file, title, hidden, blocks: shapes.filter((s) => !isTitle(s)), notes: notesBody ? paragraphs(kid(notesBody, 'txBody')).map((p) => p.text).join('\n') : '', images: shapes.filter((s) => s.kind === 'image').map((s) => s.target) });
  });
  const md = [];
  for (const s of slides) {
    md.push(`## Slide ${s.n}${s.title ? `: ${s.title}` : ''}${s.hidden ? ' (ẩn)' : ''}`, '');
    for (const b of s.blocks) {
      if (b.kind === 'text') md.push(...b.paras.map((p) => (b.ph === 'body' ? `${'  '.repeat(p.lvl)}- ${p.text}` : p.text)), '');
      else if (b.kind === 'table') md.push(`| ${b.rows[0].join(' | ')} |`, `|${' --- |'.repeat(b.rows[0].length)}`, ...b.rows.slice(1).map((r) => `| ${r.join(' | ')} |`), '');
      else md.push(`[hình: ${path.posix.basename(b.target)}${b.alt ? ` — ${b.alt}` : ''}] (chữ trong ảnh cần OCR/AI đọc)`, '');
    }
    if (s.notes) md.push(...s.notes.split('\n').map((l) => `> Ghi chú: ${l}`), '');
  }
  return { slides, markdown: md.join('\n').replace(/\n{3,}/g, '\n\n'), warnings };
}

if (process.argv[1] && process.argv[1].endsWith('pptx.mjs') && process.argv[2]) {
  const t0 = performance.now();
  const r = pptxToMarkdown(fs.readFileSync(process.argv[2]), { mediaDir: process.argv[3] });
  console.log(r.markdown);
  if (r.warnings.length) console.log(r.warnings.map((w) => `▲ ${w}`).join('\n'));
  console.error(`(${(performance.now() - t0).toFixed(0)} ms)`);
}
