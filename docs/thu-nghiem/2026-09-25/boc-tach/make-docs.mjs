// Generates the synthetic handout (HTML for print/screenshot/photo variants) and ground-truth text per page.
// Usage: node make-docs.mjs [thư-mục-ra]   → <ra>/docs/*.html, <ra>/gt/page-N.txt, <ra>/gt/handout.json (mặc định .tmp/de-vang của dự án)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HEADER, PART5, PART6, PART7, VOCAB, KEY, NOTES, WHITEBOARD, L, toAppBlank } from './data.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(process.argv[2] || path.join(HERE, '../../../../.tmp/de-vang'));
const DOCS = path.join(OUT, 'docs'), GT = path.join(OUT, 'gt');
fs.mkdirSync(DOCS, { recursive: true }); fs.mkdirSync(GT, { recursive: true });
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const CSS = `
@page { size: A4; margin: 0 }
* { box-sizing: border-box }
html, body { margin: 0; padding: 0; background: #fff; color: #111 }
.page { width: 210mm; height: 297mm; padding: 16mm 18mm; overflow: hidden; page-break-after: always; break-after: page;
  font: 11pt/1.32 "Times New Roman", serif; position: relative }
.page:last-child { page-break-after: auto; break-after: auto }
.center { text-align: center; font: bold 10pt Arial, sans-serif; letter-spacing: .5px }
h1 { font: bold 14pt Arial, sans-serif; text-align: center; margin: 4px 0 8px }
h2 { font: bold 12pt Arial, sans-serif; margin: 12px 0 4px; border-bottom: 1px solid #444 }
.note { border: 1px solid #999; padding: 6px 8px; font-style: italic; margin: 6px 0 }
.dir { font-style: italic; margin: 2px 0 6px }
.q { margin: 7px 0 }
.opts { display: flex; gap: 28px; margin-left: 26px }
.grid { display: grid; grid-template-columns: 180px 180px; margin-left: 26px }
.stack { margin-left: 26px }
.mail { border: 1px solid #666; padding: 8px 10px; margin: 6px 0 }
.mail p { margin: 6px 0; text-align: justify }
.cols { column-count: 2; column-gap: 9mm; column-rule: 1px solid #bbb; font-family: Georgia, serif; font-size: 10.5pt; text-align: justify }
.cols p { margin: 0 0 6px }
.headline { font: bold 13pt Georgia, serif; text-align: center; margin: 6px 0 }
table { border-collapse: collapse; width: 100%; font: 10pt/1.25 Calibri, sans-serif }
th, td { border: 1px solid #333; padding: 3px 5px; vertical-align: top; text-align: left }
th { background: #e6e6e6 }
.key { font: bold 11pt "Courier New", monospace; white-space: pre; margin: 4px 0 }
ol { margin: 4px 0; padding-left: 22px }
`;

// ---------- page bodies + GT lines ----------
function page1() {
  const h = [], t = [];
  h.push(`<div class="center">${esc(HEADER.center)}</div><h1>${esc(HEADER.title)}</h1><div class="note">${esc(HEADER.note)}</div>`);
  t.push(HEADER.center, HEADER.title, HEADER.note);
  h.push(`<h2>${esc(PART5.title)}</h2><div class="dir">${esc(PART5.directions)}</div>`);
  t.push(PART5.title, PART5.directions);
  for (const q of PART5.questions) {
    const opts = q.options.map((o, i) => `(${L[i]}) ${o}`);
    h.push(`<div class="q"><div>${q.no}. ${esc(q.stem)}</div>`);
    t.push(`${q.no}. ${q.stem}`);
    if (q.layout === 'line') { h.push(`<div class="opts">${opts.map((o) => `<span>${esc(o)}</span>`).join('')}</div>`); t.push(opts.join(' ')); }
    else if (q.layout === 'grid') { h.push(`<div class="grid">${opts.map((o) => `<span>${esc(o)}</span>`).join('')}</div>`); t.push(`${opts[0]} ${opts[1]}`, `${opts[2]} ${opts[3]}`); }
    else { h.push(`<div class="stack">${opts.map((o) => `<div>${esc(o)}</div>`).join('')}</div>`); t.push(...opts); }
    h.push('</div>');
  }
  return { html: h.join('\n'), text: t };
}
function page2() {
  const h = [], t = [];
  h.push(`<h2>${esc(PART6.title)}</h2><div class="dir">${esc(PART6.intro)}</div><div class="mail">`);
  t.push(PART6.title, PART6.intro);
  h.push(PART6.head.map((x) => `<div>${esc(x)}</div>`).join('')); t.push(...PART6.head);
  for (const p of PART6.paras) { h.push(`<p>${esc(p)}</p>`); t.push(p); }
  h.push('</div>');
  for (const q of PART6.questions) {
    const opts = q.options.map((o, i) => `(${L[i]}) ${o}`);
    if (q.no === 133) { h.push(`<div class="q">${q.no}.<div class="stack">${opts.map((o) => `<div>${esc(o)}</div>`).join('')}</div></div>`); t.push(`${q.no}.`, ...opts); }
    else { h.push(`<div class="q" style="display:flex;gap:10px"><span>${q.no}.</span><div class="opts" style="margin-left:0">${opts.map((o) => `<span>${esc(o)}</span>`).join('')}</div></div>`); t.push(`${q.no}. ${opts.join(' ')}`); }
  }
  return { html: h.join('\n'), text: t };
}
function page3() {
  const h = [], t = [];
  h.push(`<h2>${esc(PART7.title)}</h2><div class="dir">${esc(PART7.intro)}</div><div class="headline">${esc(PART7.headline)}</div>`);
  t.push(PART7.title, PART7.intro, PART7.headline);
  h.push(`<div class="cols">${PART7.paras.map((p) => `<p>${esc(p)}</p>`).join('')}</div>`);
  t.push(...PART7.paras);
  for (const q of PART7.questions) {
    const opts = q.options.map((o, i) => `(${L[i]}) ${o}`);
    h.push(`<div class="q"><div>${q.no}. ${esc(q.stem)}</div><div class="stack">${opts.map((o) => `<div>${esc(o)}</div>`).join('')}</div></div>`);
    t.push(`${q.no}. ${q.stem}`, ...opts);
  }
  return { html: h.join('\n'), text: t };
}
function page4() {
  const h = [], t = [];
  h.push(`<h2>${esc(VOCAB.title)}</h2><table><tr>${VOCAB.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>`);
  t.push(VOCAB.title, VOCAB.columns.join(' '));
  for (const r of VOCAB.rows) { h.push(`<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`); t.push(r.filter(Boolean).join(' ')); }
  h.push('</table>');
  h.push(`<h2>${esc(KEY.title)}</h2><div class="key">${KEY.lines.map(esc).join('\n')}</div>`);
  t.push(KEY.title, ...KEY.lines);
  h.push(`<h2>${esc(NOTES.title)}</h2><ol>${NOTES.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`);
  t.push(NOTES.title, ...NOTES.items.map((x, i) => `${i + 1}. ${x}`));
  return { html: h.join('\n'), text: t };
}

const pages = [page1(), page2(), page3(), page4()];
const doc = (title, body, extraCss = '') => `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}${extraCss}</style></head><body>${body}</body></html>`;

// 1) print version: 4 A4 pages
fs.writeFileSync(path.join(DOCS, 'handout.html'), doc('BTVN buổi 12', pages.map((p) => `<div class="page">${p.html}</div>`).join('\n')));
// 2) single-page versions for "clean scan" screenshots (794×1123 CSS px = A4 @ 96 dpi)
pages.forEach((p, i) => {
  fs.writeFileSync(path.join(DOCS, `page-${i + 1}.html`), doc(`page ${i + 1}`, `<div class="page">${p.html}</div>`));
  fs.writeFileSync(path.join(GT, `page-${i + 1}.txt`), p.text.join('\n') + '\n');
});
// 3) phone-photo-like variants: perspective, ~2° rotation, blur, uneven light, desk background
const PHOTO_CSS = `
html, body { background: #5b4636 }
body { width: 1000px; height: 1400px; overflow: hidden; background: radial-gradient(ellipse at 40% 30%, #7a624d, #3b2d22) }
.shot { position: absolute; left: 70px; top: 90px; transform-origin: 50% 40%;
  transform: perspective(1600px) rotateX(5deg) rotateY(-2deg) rotateZ(-2.2deg) scale(1.02);
  filter: blur(0.75px) contrast(0.9) brightness(0.97); box-shadow: 0 18px 40px rgba(0,0,0,.55) }
.shot .page { background: #f4f1ea }
.light { position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(ellipse at 25% 15%, rgba(255,255,235,.35), rgba(255,255,255,0) 45%),
              linear-gradient(115deg, rgba(0,0,0,0) 40%, rgba(40,30,20,.38) 100%) }
`;
for (const i of [1, 4]) {
  fs.writeFileSync(path.join(DOCS, `photo-${i}.html`), doc(`photo ${i}`, `<div class="shot"><div class="page">${pages[i - 1].html}</div><div class="light"></div></div>`, PHOTO_CSS));
}
// 4) whiteboard photo with handwriting-style font
const WB_CSS = `
html, body { background: #9aa1a6 }
body { width: 1600px; height: 1000px; overflow: hidden }
.wb { position: absolute; left: 60px; top: 50px; width: 1480px; height: 900px; background: linear-gradient(100deg, #fdfdfb, #eef0ee 60%, #dfe3e2);
  border: 14px solid #b9bcbf; border-radius: 6px; transform: rotateZ(1.4deg); filter: blur(0.5px); padding: 40px 60px;
  font: 44px/1.45 "Ink Free", "Segoe Print", cursive }
.wb div:nth-child(1) { color: #c0262d; font-size: 54px; text-decoration: underline }
.wb div { color: #1b3f9b } .wb div:nth-child(6), .wb div:nth-child(7) { color: #1a1a1a }
`;
fs.writeFileSync(path.join(DOCS, 'whiteboard.html'), doc('whiteboard', `<div class="wb">${WHITEBOARD.map((x) => `<div>${esc(x)}</div>`).join('')}</div>`, WB_CSS));
fs.writeFileSync(path.join(GT, 'whiteboard.txt'), WHITEBOARD.join('\n') + '\n');

// 5) structured ground truth in the app's convention (for provenance + structure checks)
const gt = {
  part5: PART5.questions.map((q) => ({ no: q.no, prompt: toAppBlank(q.stem), options: q.options, answer: KEY.map[q.no] })),
  part6: { text: [...PART6.head, '', ...PART6.paras.map(toAppBlank)].join('\n'), questions: PART6.questions.map((q) => ({ no: q.no, options: q.options, answer: KEY.map[q.no] })) },
  part7: { text: [PART7.headline, ...PART7.paras].join('\n\n'), questions: PART7.questions.map((q) => ({ no: q.no, prompt: q.stem, options: q.options, answer: KEY.map[q.no] })) },
  vocab: VOCAB.rows.map(([word, pos, ipa, meaning, example]) => ({ word, pos, ipa, meaning, example })),
  key: KEY.map,
  notes: NOTES.items,
};
fs.writeFileSync(path.join(GT, 'handout.json'), JSON.stringify(gt, null, 2) + '\n');
console.log('ok: docs/handout.html, page-1..4.html, photo-1/4.html, whiteboard.html; gt/page-1..4.txt, whiteboard.txt, handout.json');
