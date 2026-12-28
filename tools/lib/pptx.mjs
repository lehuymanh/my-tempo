/** Đọc .pptx thành Markdown theo thứ tự slide trong presentation.xml (vị trí, bảng, ảnh, ghi chú); không thư viện ngoài. */
import fs from 'node:fs';
import path from 'node:path';
import { readZip } from './zip.mjs';
import { parseXml } from './docx.mjs';

const MAX_XML_DEPTH = 200;
const MAX_SHAPE_DEPTH = 64;
const ln = (n) => n.slice(n.indexOf(':') + 1);
const els = (node) => (node && node.children ? node.children.filter((c) => typeof c === 'object') : []);
const kid = (node, name) => els(node).find((c) => ln(c.name) === name);
const all = (node, name, out = [], depth = 0) => {
  if (depth > MAX_XML_DEPTH) return out;
  for (const c of els(node)) { if (ln(c.name) === name) out.push(c); all(c, name, out, depth + 1); }
  return out;
};
const strings = (node) => (node && node.children ? node.children.filter((x) => typeof x === 'string').join('') : '');
const relPath = (base, target) => (target.startsWith('/') ? target.slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(base), target)));
const attr = (node, name) => { if (!node) return undefined; for (const [k, v] of Object.entries(node.attrs)) if (ln(k) === name) return v; return undefined; };

/** Đoạn chữ của một txBody: [{ text, lvl, bullet: '' | '-' | '1.' }] (bỏ đoạn trống). */
function paragraphs(txBody, { defaultBullet = '' } = {}) {
  const counters = [];
  return els(txBody).filter((p) => ln(p.name) === 'p').map((p) => {
    let s = '';
    for (const c of els(p)) {
      const n = ln(c.name);
      if (n === 'r' || n === 'fld') s += all(c, 't').map(strings).join('');
      else if (n === 'br') s += '\n';
    }
    const pPr = kid(p, 'pPr');
    const lvl = Number(attr(pPr, 'lvl') || 0);
    let bullet = defaultBullet;
    if (kid(pPr, 'buNone')) bullet = '';
    else if (kid(pPr, 'buAutoNum')) bullet = '1.';
    else if (kid(pPr, 'buChar') || kid(pPr, 'buBlip')) bullet = '-';
    if (bullet === '1.') { counters.length = lvl + 1; counters[lvl] = (counters[lvl] || 0) + 1; bullet = `${counters[lvl]}.`; }
    return { text: s.normalize('NFC'), lvl, bullet };
  }).filter((p) => p.text.trim());
}

const offOf = (xfrm) => { const o = kid(xfrm, 'off'); return o ? { x: Number(o.attrs.x) || 0, y: Number(o.attrs.y) || 0 } : null; };
const phOf = (node) => {
  const nv = kid(node, 'nvSpPr') || kid(node, 'nvPicPr') || kid(node, 'nvGraphicFramePr');
  const ph = nv ? all(nv, 'ph')[0] : null;
  return ph ? { type: ph.attrs.type || 'body', idx: ph.attrs.idx } : null;
};

/** Tên tệp cho ảnh: tên gốc, thêm -2, -3 khi trùng ảnh khác trong mediaDir (ảnh giống hệt thì dùng lại tên). */
function mediaName(dir, target, data, used) {
  const clean = path.posix.basename(String(target || '').replace(/\\/g, '/')).replace(/[^\w.-]+/g, '-').replace(/^\.+/, '');
  const first = !clean || clean === '.' || clean === '..' ? 'hinh' : clean;
  const ext = path.posix.extname(first), base = first.slice(0, first.length - ext.length);
  const rootDir = dir ? path.resolve(dir) : '';
  for (let k = 1; ; k++) {
    const name = k === 1 ? first : `${base}-${k}${ext}`;
    if (used.has(name) && used.get(name) !== target) continue;
    if (!dir) return name;
    const dest = path.resolve(rootDir, name);
    if (!dest.startsWith(rootDir + path.sep)) continue;
    let old;
    try { old = fs.readFileSync(dest); } catch (e) { if (e.code === 'ENOENT') return name; throw e; }
    if (data && old.equals(data)) return name;
  }
}

export function pptxToMarkdown(buf, { mediaDir = '' } = {}) {
  let z;
  try { z = readZip(buf); } catch (e) { throw new Error(`không phải tệp .pptx hợp lệ (${e.message})`); }
  const warnings = [];
  const xml = (p) => (p && z.has(p) ? parseXml(z.get(p).toString('utf8')) : null);
  const relsOf = (part) => {
    const r = xml(path.posix.join(path.posix.dirname(part), '_rels', `${path.posix.basename(part)}.rels`));
    return new Map(all(r, 'Relationship').map((x) => [x.attrs.Id, { type: String(x.attrs.Type || '').split('/').pop(), external: x.attrs.TargetMode === 'External', target: x.attrs.TargetMode === 'External' ? x.attrs.Target : relPath(part, x.attrs.Target || '') }]));
  };
  const presPart = [...relsOf('').values()].find((r) => r.type === 'officeDocument')?.target || 'ppt/presentation.xml';
  const pres = xml(presPart);
  if (!pres) throw new Error(`không phải tệp PowerPoint .pptx (thiếu ${presPart})`);
  const presRels = relsOf(presPart);
  const media = new Map(); // phần trong gói → tên tệp
  const usedNames = new Map();
  const slides = [];
  all(pres, 'sldId').forEach((sid, i) => {
    const file = presRels.get(sid.attrs['r:id'])?.target;
    const doc = xml(file);
    if (!doc) { warnings.push(`slide ${i + 1}: không đọc được (${file || 'thiếu quan hệ'})`); return; }
    const rels = relsOf(file);
    const root = els(doc)[0];
    const hidden = root && root.attrs.show === '0';
    if (hidden) warnings.push(`slide ${i + 1} đang ẩn (không trình chiếu): có thể là đáp án hoặc nháp; không dùng khi chưa hỏi người học`);
    // Vị trí chỗ dành sẵn lấy từ bố cục (slide thường bỏ xfrm của chỗ dành sẵn chưa kéo)
    const layout = [...rels.values()].find((r) => r.type === 'slideLayout');
    const layoutPos = new Map();
    for (const s of all(xml(layout?.target), 'sp')) {
      const ph = phOf(s), o = offOf(kid(kid(s, 'spPr'), 'xfrm'));
      if (ph && o) { layoutPos.set(`t:${ph.type}`, o); if (ph.idx) layoutPos.set(`i:${ph.idx}`, o); }
    }
    const shapes = [];
    const walk = (tree, tf, depth = 0) => {
      if (!tree || depth > MAX_SHAPE_DEPTH) {
        if (depth === MAX_SHAPE_DEPTH + 1) warnings.push(`slide ${i + 1}: nhóm hình lồng quá sâu, đã bỏ qua phần sâu hơn`);
        return;
      }
      const at = (o) => (o ? { x: tf.ox + (o.x - tf.cx) * tf.sx, y: tf.oy + (o.y - tf.cy) * tf.sy } : null);
      for (const c of els(tree)) {
        const n = ln(c.name);
        if (n === 'grpSp') {
          const x = kid(kid(c, 'grpSpPr'), 'xfrm');
          const o = offOf(x) || { x: 0, y: 0 }, ext = kid(x, 'ext'), ch = kid(x, 'chOff'), che = kid(x, 'chExt');
          const r = (a, b) => (Number(b) ? Number(a) / Number(b) : 1);
          const p = at(o);
          walk(c, { ox: p.x, oy: p.y, cx: Number(ch?.attrs.x) || 0, cy: Number(ch?.attrs.y) || 0, sx: tf.sx * r(ext?.attrs.cx, che?.attrs.cx), sy: tf.sy * r(ext?.attrs.cy, che?.attrs.cy) }, depth + 1);
        } else if (n === 'sp') {
          const ph = phOf(c);
          const paras = paragraphs(kid(c, 'txBody'), { defaultBullet: ph && ph.type === 'body' ? '-' : '' });
          if (!paras.length) continue;
          const pos = at(offOf(kid(kid(c, 'spPr'), 'xfrm'))) || (ph && (layoutPos.get(`i:${ph.idx}`) || layoutPos.get(`t:${ph.type}`))) || null;
          shapes.push({ kind: 'text', ph: ph ? ph.type : '', pos, paras });
        } else if (n === 'graphicFrame') {
          const tbl = all(c, 'tbl')[0];
          const pos = at(offOf(kid(c, 'xfrm')));
          if (!tbl) {
            const uri = all(c, 'graphicData')[0]?.attrs.uri || '';
            warnings.push(`slide ${i + 1}: ${/chart/.test(uri) ? 'biểu đồ' : /diagram/.test(uri) ? 'SmartArt' : 'đối tượng nhúng'} chưa đọc được chữ; xem slide bằng render (lưu PDF) nếu cần`);
            continue;
          }
          const rows = all(tbl, 'tr').map((tr) => all(tr, 'tc').map((tc) => ({
            text: paragraphs(kid(tc, 'txBody')).map((p) => p.text.replace(/\n/g, '<br>')).join('<br>'),
            h: tc.attrs.hMerge === '1', v: tc.attrs.vMerge === '1',
          })));
          rows.forEach((r, ri) => r.forEach((cell, ci) => {
            if (cell.h && ci > 0) cell.text = r[ci - 1].text;
            else if (cell.v && ri > 0) cell.text = rows[ri - 1][ci]?.text ?? '';
          }));
          if (rows.length) shapes.push({ kind: 'table', pos, rows: rows.map((r) => r.map((x) => x.text)) });
        } else if (n === 'pic') {
          const blip = all(c, 'blip')[0];
          const r = rels.get(blip && blip.attrs['r:embed']);
          const target = r && !r.external ? r.target : '';
          const alt = (all(c, 'cNvPr')[0]?.attrs.descr || '').normalize('NFC');
          let name = '';
          if (target && z.has(target)) {
            if (!media.has(target)) { name = mediaName(mediaDir, target, z.get(target), usedNames); media.set(target, name); usedNames.set(name, target); }
            name = media.get(target);
          }
          shapes.push({ kind: 'image', pos: at(offOf(kid(kid(c, 'spPr'), 'xfrm'))), target, name, alt });
        }
      }
    };
    walk(all(doc, 'spTree')[0], { ox: 0, oy: 0, cx: 0, cy: 0, sx: 1, sy: 1 });
    const isTitle = (s) => s.kind === 'text' && /^(title|ctrTitle)$/.test(s.ph);
    shapes.forEach((s, k) => { s.k = k; });
    shapes.sort((a, b) => (isTitle(b) - isTitle(a)) || ((a.pos?.y ?? 1e15) - (b.pos?.y ?? 1e15)) || ((a.pos?.x ?? 0) - (b.pos?.x ?? 0)) || (a.k - b.k));
    const notesPart = [...rels.values()].find((r) => r.type === 'notesSlide')?.target;
    const notesBody = notesPart ? all(xml(notesPart), 'sp').find((s) => phOf(s)?.type === 'body') : null;
    const title = shapes.filter(isTitle).map((s) => s.paras.map((p) => p.text.replace(/\n/g, ' ')).join(' ')).join(' / ');
    slides.push({
      n: i + 1, file, title, hidden,
      blocks: shapes.filter((s) => !isTitle(s)),
      notes: notesBody ? paragraphs(kid(notesBody, 'txBody')).map((p) => p.text).join('\n') : '',
      images: shapes.filter((s) => s.kind === 'image').map((s) => s.name || s.target),
    });
  });
  if (mediaDir && media.size) {
    const mediaRoot = path.resolve(mediaDir);
    fs.mkdirSync(mediaRoot, { recursive: true });
    for (const [part, name] of media) {
      const dest = path.resolve(mediaRoot, name);
      if (!dest.startsWith(mediaRoot + path.sep)) continue;
      if (!fs.existsSync(dest)) fs.writeFileSync(dest, z.get(part), { flag: 'wx' });
    }
  }
  const esc = (s) => String(s).replace(/\|/g, '\\|');
  const md = [];
  for (const s of slides) {
    md.push(`## Slide ${s.n}${s.title ? `: ${s.title}` : ''}${s.hidden ? ' (ẩn)' : ''}`, '');
    for (const b of s.blocks) {
      if (b.kind === 'text') md.push(...b.paras.map((p) => (p.bullet ? `${'  '.repeat(p.lvl)}${p.bullet} ${p.text.replace(/\n/g, ' ')}` : p.text)), '');
      else if (b.kind === 'table') md.push(`| ${b.rows[0].map(esc).join(' | ')} |`, `|${' --- |'.repeat(b.rows[0].length)}`, ...b.rows.slice(1).map((r) => `| ${r.map(esc).join(' | ')} |`), '');
      else md.push(`[hình: ${b.name || path.posix.basename(b.target) || '?'}${b.alt ? ` — ${b.alt}` : ''}]`, '');
    }
    if (s.notes) md.push(...s.notes.split('\n').map((l) => `> Ghi chú: ${l}`), '');
  }
  const images = slides.reduce((n, s) => n + s.images.length, 0);
  if (images) warnings.push(`${images} ảnh trong slide: chữ trong ảnh (nếu có) cần render rồi đọc; trích ảnh bằng --media`);
  return { slides, markdown: md.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n', media: [...media.values()], warnings };
}
