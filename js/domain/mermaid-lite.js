/**
 * Trình vẽ sơ đồ Mermaid tối giản 100% offline bằng SVG + CSS token.
 * Hỗ trợ: mindmap, flowchart / graph (TD/TB/LR/RL), timeline.
 * An toàn XSS: chỉ sinh thẻ SVG tĩnh, thoát toàn bộ văn bản, không <script>/<foreignObject>/on*=/javascript:/data:.
 *
 *   TA.mermaidLite = { render(code), detectType(code), escapeSvg(s) }
 */
(function (TA) {
  'use strict';

  const DANGEROUS_RE = /<\s*\/?\s*(?:script|foreignObject|iframe|object|embed|img|svg|style)\b|\bon[a-z]+\s*=|javascript\s*:|vbscript\s*:|data\s*:\s*(?:text\/html|image\/svg\+xml)/gi;

  function sanitizeText(raw) {
    return String(raw == null ? '' : raw)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .replace(DANGEROUS_RE, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function escapeSvg(s) {
    return sanitizeText(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function cleanLines(code) {
    return String(code || '')
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .filter((l) => !/^\s*%%/.test(l));
  }

  function detectType(code) {
    const first = cleanLines(code).find((l) => l.trim());
    if (!first) return '';
    const t = first.trim().toLowerCase();
    if (/^mindmap\b/.test(t)) return 'mindmap';
    if (/^(?:flowchart|graph)\b/.test(t)) return 'flowchart';
    if (/^timeline\b/.test(t)) return 'timeline';
    return '';
  }

  function stripQuotes(s) {
    const t = String(s || '').trim();
    if (t.length >= 2 && ((t[0] === '"' && t[t.length - 1] === '"') || (t[0] === '\'' && t[t.length - 1] === '\''))) {
      return t.slice(1, -1);
    }
    return t;
  }

  function estWidth(text, fontSize = 13, padX = 24, minW = 76) {
    const clean = sanitizeText(text);
    let em = 0;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (/[MW]/.test(ch)) em += 0.9;
      else if (/[A-ZÀ-ỸĐ]/.test(ch)) em += 0.72;
      else em += 0.58;
    }
    return Math.max(minW, Math.round(em * fontSize + padX));
  }

  function wrapLines(text, maxChars = 22, maxLines = 3) {
    const clean = sanitizeText(text);
    if (!clean) return [''];
    if (clean.length <= maxChars) return [clean];
    const words = clean.split(' ');
    const out = [];
    let cur = '';
    const pushHard = (chunk) => {
      let rest = chunk;
      while (rest.length > maxChars && out.length < maxLines) {
        out.push(rest.slice(0, maxChars));
        rest = rest.slice(maxChars);
      }
      return rest;
    };
    for (const w of words) {
      if (out.length >= maxLines) break;
      if (!cur) {
        cur = w.length > maxChars ? pushHard(w) : w;
      } else if (cur.length + 1 + w.length <= maxChars) {
        cur += ` ${w}`;
      } else {
        out.push(cur);
        if (out.length >= maxLines) { cur = ''; break; }
        cur = w.length > maxChars ? pushHard(w) : w;
      }
    }
    if (cur && out.length < maxLines) out.push(cur);
    const totalUsed = out.join('').length;
    if (totalUsed < clean.replace(/\s+/g, '').length && out.length) {
      const last = out[out.length - 1];
      out[out.length - 1] = `${last.slice(0, Math.max(1, maxChars - 1))}…`;
    }
    return out.slice(0, maxLines);
  }

  function svgWrap(w, h, label, body) {
    const vw = Math.max(180, Math.ceil(w));
    const vh = Math.max(80, Math.ceil(h));
    return `<svg xmlns="http://www.w3.org/2000/svg" class="mm-svg" viewBox="0 0 ${vw} ${vh}" width="${vw}" height="${vh}" font-family="var(--font-sans)" role="img" aria-label="${escapeSvg(label)}" style="max-width:100%;height:auto;display:block;font-family:var(--font-sans)">${body}</svg>`;
  }

  // ---------- 1. MINDMAP ----------
  function parseMindmapLabel(raw) {
    let t = String(raw || '').trim();
    t = t.replace(/^[A-Za-z0-9_-]+\s*(?=\(\(|\(|\[|\{\{)/, '');
    const m = /^\(\((.*)\)\)$|^\((.*)\)$|^\[(.*)\]$|^\{\{(.*)\}\}$|^\)(.*)\($/.exec(t);
    const label = m ? (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? '') : t;
    return sanitizeText(stripQuotes(label)) || '…';
  }

  function renderMindmap(code) {
    const lines = cleanLines(code);
    const startIdx = lines.findIndex((l) => /^\s*mindmap\b/i.test(l));
    const items = [];
    for (let i = startIdx + 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      const indent = (line.match(/^\s*/) || [''])[0].replace(/\t/g, '  ').length;
      items.push({ indent, label: parseMindmapLabel(line), children: [] });
    }
    if (!items.length) {
      return svgWrap(260, 80, 'Mind map trống', `<text x="130" y="44" text-anchor="middle" font-size="13" fill="var(--ink-3)">Chưa có nhánh mind map</text>`);
    }

    const root = items[0];
    const stack = [{ node: root, indent: root.indent }];
    for (let i = 1; i < items.length; i++) {
      const it = items[i];
      while (stack.length > 1 && it.indent <= stack[stack.length - 1].indent) stack.pop();
      stack[stack.length - 1].node.children.push(it);
      stack.push({ node: it, indent: it.indent });
    }

    const BRANCH_COLORS = [
      { bg: 'var(--accent-soft)', stroke: 'var(--accent)', text: 'var(--accent-text)' },
      { bg: 'var(--info-soft)', stroke: 'var(--info)', text: 'var(--info)' },
      { bg: 'var(--warn-soft)', stroke: 'var(--warn)', text: 'var(--warn)' },
    ];

    const colGap = 44;
    const rowGap = 16;
    const nodeH = 36;
    const colWidths = [];

    function measure(node, depth) {
      node.depth = depth;
      const linesTxt = wrapLines(node.label, depth === 0 ? 15 : 16, 3);
      node.lines = linesTxt;
      const fs = depth === 0 ? 13.5 : 12.5;
      const maxLineW = Math.max(...linesTxt.map((ln) => estWidth(ln, fs, 28, depth === 0 ? 96 : 80)));
      const lineH = 16;
      node.w = Math.min(240, maxLineW);
      node.h = Math.max(nodeH, linesTxt.length * lineH + 20);
      colWidths[depth] = Math.max(colWidths[depth] || 0, node.w);
      if (!node.children.length) {
        node.subH = node.h;
      } else {
        let sum = 0;
        for (const c of node.children) sum += measure(c, depth + 1);
        sum += rowGap * (node.children.length - 1);
        node.subH = Math.max(node.h, sum);
      }
      return node.subH;
    }
    measure(root, 0);

    const colX = [];
    let accX = 20;
    for (let d = 0; d < colWidths.length; d++) {
      colX[d] = accX;
      accX += colWidths[d] + colGap;
    }
    const totalW = accX - colGap + 20;
    const totalH = root.subH + 40;

    const edges = [];
    const nodes = [];

    function layout(node, yTop, colorIdx) {
      node.x = colX[node.depth];
      node.y = yTop + (node.subH - node.h) / 2;
      const palette = node.depth === 0
        ? { bg: 'var(--accent)', stroke: 'var(--accent)', text: 'var(--accent-ink)' }
        : BRANCH_COLORS[colorIdx % BRANCH_COLORS.length];
      const rx = node.depth === 0 ? 18 : 10;
      const cx = node.x + node.w / 2;
      const cy = node.y + node.h / 2;
      const fs = node.depth === 0 ? 13.5 : 12.5;
      const fw = node.depth <= 1 ? 600 : 500;
      const lineH = 16;
      const startY = cy - ((node.lines.length - 1) * lineH) / 2 + 4.5;
      const textEl = node.lines.map((ln, idx) => `<text x="${cx}" y="${startY + idx * lineH}" text-anchor="middle" font-size="${fs}" font-weight="${fw}" fill="${palette.text}">${escapeSvg(ln)}</text>`).join('');
      nodes.push(
        `<g><rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="${rx}" fill="${palette.bg}" stroke="${palette.stroke}" stroke-width="${node.depth === 0 ? 0 : 1.5}"/>${textEl}</g>`
      );

      let childY = yTop;
      node.children.forEach((child, idx) => {
        const nextColor = node.depth === 0 ? idx : colorIdx;
        const cEdge = BRANCH_COLORS[nextColor % BRANCH_COLORS.length].stroke;
        layout(child, childY, nextColor);
        const x1 = node.x + node.w;
        const y1 = node.y + node.h / 2;
        const x2 = child.x;
        const y2 = child.y + child.h / 2;
        const mx = (x1 + x2) / 2;
        edges.push(`<path d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}" fill="none" stroke="${cEdge}" stroke-width="1.8" stroke-linecap="round"/>`);
        childY += child.subH + rowGap;
      });
    }
    layout(root, 20, 0);

    return svgWrap(totalW, totalH, `Mind map: ${root.label}`, edges.join('') + nodes.join(''));
  }

  // ---------- 2. FLOWCHART / GRAPH ----------
  function parseNodeToken(tok) {
    const t = String(tok || '').trim();
    if (!t) return null;
    let m;
    if ((m = /^([A-Za-z0-9_-]+)\s*\(\(([\s\S]*)\)\)$/.exec(t))) return { id: m[1], label: stripQuotes(m[2]), shape: 'circle' };
    if ((m = /^([A-Za-z0-9_-]+)\s*\[([\s\S]*)\]$/.exec(t))) return { id: m[1], label: stripQuotes(m[2]), shape: 'rect' };
    if ((m = /^([A-Za-z0-9_-]+)\s*\(([\s\S]*)\)$/.exec(t))) return { id: m[1], label: stripQuotes(m[2]), shape: 'round' };
    if ((m = /^([A-Za-z0-9_-]+)\s*\{([\s\S]*)\}$/.exec(t))) return { id: m[1], label: stripQuotes(m[2]), shape: 'diamond' };
    if ((m = /^([A-Za-z0-9_-]+)$/.exec(t))) return { id: m[1], label: m[1], shape: 'rect' };
    return null;
  }

  function renderFlowchart(code) {
    const lines = cleanLines(code);
    const startIdx = lines.findIndex((l) => /^\s*(?:flowchart|graph)\b/i.test(l));
    const dirMatch = /\b(TD|TB|LR|RL)\b/i.exec(lines[startIdx] || '');
    const dir = dirMatch ? dirMatch[1].toUpperCase() : 'TD';
    const horiz = dir === 'LR' || dir === 'RL';

    const nodeMap = new Map();
    const edges = [];

    function upsert(parsed) {
      if (!parsed) return null;
      const cleanLabel = sanitizeText(parsed.label) || parsed.id;
      if (!nodeMap.has(parsed.id)) {
        nodeMap.set(parsed.id, { id: parsed.id, label: cleanLabel, shape: parsed.shape });
      } else {
        const cur = nodeMap.get(parsed.id);
        if (parsed.label && parsed.label !== parsed.id) { cur.label = cleanLabel; cur.shape = parsed.shape; }
      }
      return nodeMap.get(parsed.id);
    }

    const EDGE_PAT = /^([\s\S]+?)\s*(?:-->\|([^|]*)\||--\s+([^->]+?)\s+-->|-->|==>|-\.->|---)\s*([\s\S]+)$/;
    for (let i = startIdx + 1; i < lines.length; i++) {
      const line = lines[i].trim().replace(/;+$/, '');
      if (!line || /^(?:subgraph|end|style|classDef|class|linkStyle)\b/i.test(line)) continue;
      const m = EDGE_PAT.exec(line);
      if (m) {
        const a = upsert(parseNodeToken(m[1]));
        const b = upsert(parseNodeToken(m[4]));
        if (a && b) edges.push({ from: a.id, to: b.id, label: sanitizeText(m[2] || m[3] || '') });
      } else {
        upsert(parseNodeToken(line));
      }
    }

    const nodes = [...nodeMap.values()];
    if (!nodes.length) {
      return svgWrap(260, 80, 'Sơ đồ trống', `<text x="130" y="44" text-anchor="middle" font-size="13" fill="var(--ink-3)">Chưa có nút trong sơ đồ</text>`);
    }

    // Gán tầng bằng BFS
    const indeg = new Map(nodes.map((n) => [n.id, 0]));
    const adj = new Map(nodes.map((n) => [n.id, []]));
    for (const e of edges) {
      if (adj.has(e.from) && indeg.has(e.to)) {
        adj.get(e.from).push(e.to);
        indeg.set(e.to, indeg.get(e.to) + 1);
      }
    }
    const level = new Map();
    const queue = nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
    if (!queue.length) queue.push(nodes[0].id);
    for (const id of queue) level.set(id, 0);
    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      const lu = level.get(u) || 0;
      for (const v of adj.get(u) || []) {
        const lv = lu + 1;
        if (!level.has(v) || (level.get(v) < lv && lv < nodes.length)) {
          level.set(v, lv);
          if (!queue.includes(v)) queue.push(v);
        }
      }
    }
    for (const n of nodes) if (!level.has(n.id)) level.set(n.id, 0);

    const layers = [];
    for (const n of nodes) {
      const l = level.get(n.id);
      if (!layers[l]) layers[l] = [];
      layers[l].push(n);
      const linesTxt = wrapLines(n.label, 20);
      n.lines = linesTxt;
      const longest = Math.max(...linesTxt.map((x) => x.length));
      if (n.shape === 'diamond') {
        n.w = Math.max(108, Math.round(longest * 8.2 + 44));
        n.h = Math.max(58, linesTxt.length * 16 + 34);
      } else {
        n.w = Math.max(88, Math.round(longest * 7.8 + 30));
        n.h = Math.max(40, linesTxt.length * 17 + 20);
      }
    }

    const pad = 24;
    const rankGap = horiz ? 56 : 48;
    const crossGap = 24;
    const compactLayers = layers.filter(Boolean);
    const orderedLayers = dir === 'RL' ? [...compactLayers].reverse() : compactLayers;

    const layerSizes = orderedLayers.map((arr) => ({
      main: Math.max(...arr.map((n) => (horiz ? n.w : n.h))),
      cross: arr.reduce((sum, n) => sum + (horiz ? n.h : n.w), 0) + crossGap * Math.max(0, arr.length - 1),
    }));
    const maxCross = Math.max(...layerSizes.map((s) => s.cross));

    let curMain = pad;
    orderedLayers.forEach((arr, li) => {
      const info = layerSizes[li];
      let curCross = pad + (maxCross - info.cross) / 2;
      for (const n of arr) {
        if (horiz) {
          n.x = curMain + (info.main - n.w) / 2;
          n.y = curCross;
          curCross += n.h + crossGap;
        } else {
          n.x = curCross;
          n.y = curMain + (info.main - n.h) / 2;
          curCross += n.w + crossGap;
        }
      }
      curMain += info.main + rankGap;
    });

    const totalW = horiz ? curMain - rankGap + pad : maxCross + pad * 2;
    const totalH = horiz ? maxCross + pad * 2 : curMain - rankGap + pad;
    const markerId = 'mm-arrow';

    const defs = `<defs><marker id="${markerId}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M1 1.5 L9 5 L1 8.5 z" fill="var(--ink-3)"/></marker></defs>`;

    const edgeSvg = edges.map((e) => {
      const a = nodeMap.get(e.from);
      const b = nodeMap.get(e.to);
      if (!a || !b) return '';
      let x1, y1, x2, y2, d;
      if (horiz) {
        const forward = b.x >= a.x;
        x1 = forward ? a.x + a.w : a.x;
        y1 = a.y + a.h / 2;
        x2 = forward ? b.x : b.x + b.w;
        y2 = b.y + b.h / 2;
        const mx = (x1 + x2) / 2;
        d = `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
      } else {
        x1 = a.x + a.w / 2;
        y1 = a.y + a.h;
        x2 = b.x + b.w / 2;
        y2 = b.y;
        const my = (y1 + y2) / 2;
        d = `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`;
      }
      let lbl = '';
      if (e.label) {
        const lx = (x1 + x2) / 2;
        const ly = (y1 + y2) / 2;
        const lw = estWidth(e.label, 11, 14, 34);
        lbl = `<rect x="${lx - lw / 2}" y="${ly - 10}" width="${lw}" height="20" rx="6" fill="var(--surface)" stroke="var(--line)"/>`
          + `<text x="${lx}" y="${ly + 3.5}" text-anchor="middle" font-size="11" fill="var(--ink-2)">${escapeSvg(e.label)}</text>`;
      }
      return `<path d="${d}" fill="none" stroke="var(--ink-3)" stroke-width="1.6" marker-end="url(#${markerId})"/>${lbl}`;
    }).join('');

    const nodeSvg = nodes.map((n) => {
      const cx = n.x + n.w / 2;
      const cy = n.y + n.h / 2;
      let shapeEl;
      let fill = 'var(--surface)';
      let stroke = 'var(--accent)';
      if (n.shape === 'diamond') {
        fill = 'var(--warn-soft)';
        stroke = 'var(--warn)';
        shapeEl = `<polygon points="${cx},${n.y} ${n.x + n.w},${cy} ${cx},${n.y + n.h} ${n.x},${cy}" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>`;
      } else if (n.shape === 'round' || n.shape === 'circle') {
        fill = 'var(--accent-soft)';
        shapeEl = `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${n.h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>`;
      } else {
        shapeEl = `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>`;
      }
      const startY = cy - ((n.lines.length - 1) * 16) / 2 + 4.5;
      const textEl = n.lines.map((ln, idx) => `<text x="${cx}" y="${startY + idx * 16}" text-anchor="middle" font-size="12.5" font-weight="500" fill="var(--ink)">${escapeSvg(ln)}</text>`).join('');
      return `<g>${shapeEl}${textEl}</g>`;
    }).join('');

    return svgWrap(totalW, totalH, `Flowchart ${dir}`, defs + edgeSvg + nodeSvg);
  }

  // ---------- 3. TIMELINE ----------
  function renderTimeline(code) {
    const lines = cleanLines(code);
    const startIdx = lines.findIndex((l) => /^\s*timeline\b/i.test(l));
    let title = '';
    const events = [];
    let currentSection = '';

    for (let i = startIdx + 1; i < lines.length; i++) {
      const t = lines[i].trim();
      if (!t) continue;
      if (/^title\s+/i.test(t)) { title = sanitizeText(t.replace(/^title\s+/i, '')); continue; }
      if (/^section\s+/i.test(t)) { currentSection = sanitizeText(t.replace(/^section\s+/i, '')); continue; }
      if (t.includes(':')) {
        const parts = t.split(':').map((x) => sanitizeText(x)).filter(Boolean);
        const period = parts[0] || '';
        const detail = parts.slice(1).join(' · ') || '';
        events.push({ section: currentSection, period, detail });
      } else {
        events.push({ section: currentSection, period: sanitizeText(t), detail: '' });
      }
    }

    if (!events.length) {
      return svgWrap(280, 80, title || 'Timeline trống', `<text x="140" y="44" text-anchor="middle" font-size="13" fill="var(--ink-3)">Chưa có mốc thời gian</text>`);
    }

    const colW = 148;
    const gap = 16;
    const padX = 24;
    const titleH = title ? 36 : 12;
    const axisY = titleH + 54;
    const totalW = Math.max(320, padX * 2 + events.length * colW + (events.length - 1) * gap);
    const totalH = axisY + 98;

    let body = '';
    if (title) {
      body += `<text x="${totalW / 2}" y="26" text-anchor="middle" font-size="15" font-weight="600" fill="var(--ink)">${escapeSvg(title)}</text>`;
    }
    body += `<line x1="${padX}" y1="${axisY}" x2="${totalW - padX}" y2="${axisY}" stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round"/>`;

    events.forEach((ev, idx) => {
      const x = padX + idx * (colW + gap);
      const cx = x + colW / 2;
      if (ev.section) {
        body += `<text x="${cx}" y="${axisY - 34}" text-anchor="middle" font-size="10.5" font-weight="600" fill="var(--info)">${escapeSvg(ev.section)}</text>`;
      }
      body += `<rect x="${x + 8}" y="${axisY - 26}" width="${colW - 16}" height="24" rx="12" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="1.2"/>`;
      body += `<text x="${cx}" y="${axisY - 10}" text-anchor="middle" font-size="12" font-weight="600" fill="var(--accent-text)">${escapeSvg(ev.period)}</text>`;
      body += `<circle cx="${cx}" cy="${axisY}" r="5" fill="var(--surface)" stroke="var(--accent)" stroke-width="2.5"/>`;
      if (ev.detail) {
        const dLines = wrapLines(ev.detail, 20);
        const boxH = Math.max(34, dLines.length * 16 + 16);
        body += `<line x1="${cx}" y1="${axisY + 5}" x2="${cx}" y2="${axisY + 18}" stroke="var(--line-strong)" stroke-width="1.4"/>`;
        body += `<rect x="${x + 2}" y="${axisY + 18}" width="${colW - 4}" height="${boxH}" rx="8" fill="var(--surface)" stroke="var(--line-strong)"/>`;
        dLines.forEach((ln, li) => {
          body += `<text x="${cx}" y="${axisY + 37 + li * 16}" text-anchor="middle" font-size="12" fill="var(--ink-2)">${escapeSvg(ln)}</text>`;
        });
      }
    });

    return svgWrap(totalW, totalH, title ? `Timeline: ${title}` : 'Timeline', body);
  }

  function render(code) {
    const type = detectType(code);
    if (type === 'mindmap') return renderMindmap(code);
    if (type === 'flowchart') return renderFlowchart(code);
    if (type === 'timeline') return renderTimeline(code);
    return '';
  }

  TA.mermaidLite = { render, detectType, escapeSvg };
})(window.TA);
