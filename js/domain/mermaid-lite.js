/**
 * Trình vẽ sơ đồ Mermaid tối giản 100% offline bằng SVG + CSS token.
 * Hỗ trợ: mindmap, flowchart / graph (TD/TB/LR/RL), timeline.
 * An toàn XSS: chỉ sinh thẻ SVG tĩnh, thoát toàn bộ văn bản, không <script>/<foreignObject>/on*=/javascript:/data:.
 *
 *   TA.mermaidLite = {
 *     render(code, { edit }), detectType(code), escapeSvg(s),   // edit: mindmap có vị trí từng ô để sửa trên sơ đồ
 *     PRESETS, TYPE_LABELS, sanitizeText, countDangerous,
 *     detectDirection, setFlowchartDirection,
 *     parseMindmapItems, mindmapTree, mindmapToken, parseFlowchartGraph, parseTimelineData,
 *     analyze, extractTitle, stripTitleComment, applyTitle,
 *     extractMermaidBlocks, getQuickModel, buildCodeFromQuickModel,
 *     wrapFence, listMarkdownBlocks, replaceMarkdownBlock, removeMarkdownBlock,
 *   }
 */
(function (TA) {
  'use strict';

  const DANGEROUS_TAGS = new Set(['script', 'foreignobject', 'iframe', 'object', 'embed', 'img', 'svg', 'style']);
  const BLOCK_CONTENT_TAGS = new Set(['script', 'style']);
  const DANGEROUS_ATTR_PROTO_RE = /\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)|(?:javascript|vbscript)\s*:|data\s*:\s*(?:text\/html|image\/svg\+xml)/gi;
  const TITLE_COMMENT_RE = /^\s*%%\s*title\s*:\s*(.+?)\s*$/i;
  const MAX_IMPORT_CHARS = 262144;
  let svgSeq = 0;

  const TYPE_LABELS = {
    mindmap: 'Mindmap',
    flowchart: 'Flowchart',
    timeline: 'Timeline',
  };

  const PRESETS = {
    mindmap: {
      key: 'mindmap',
      shortLabel: 'Mindmap Part 5',
      title: 'Mindmap Part 5 — Ngữ pháp cốt lõi',
      code: [
        'mindmap',
        '  root((Part 5 Ngữ pháp))',
        '    Từ loại',
        '      Danh từ sau mạo từ',
        '      Tính từ trước danh từ',
        '      Trạng từ bổ động từ',
        '    Chia thì & Bị động',
        '      Chủ động có tân ngữ',
        '      Bị động theo giới từ',
        '    Liên từ & Giới từ',
        '      Although + mệnh đề',
        '      Despite + cụm danh từ',
      ].join('\n'),
    },
    flowchart: {
      key: 'flowchart',
      shortLabel: 'Flowchart Part 7',
      title: 'Flowchart Part 7 — Quy trình đọc hiểu',
      code: [
        'flowchart TD',
        '  A([Đọc câu hỏi trước]) --> B[Khoanh từ khóa riêng]',
        '  B --> C{Có 2 đoạn trở lên?}',
        '  C -->|Có| D[Quét tiêu đề & ngày gửi]',
        '  C -->|Không| E[Đọc lướt đoạn chính]',
        '  D --> F([Đối chiếu bằng chứng])',
        '  E --> F',
      ].join('\n'),
    },
    timeline: {
      key: 'timeline',
      shortLabel: 'Timeline 30 ngày',
      title: 'Timeline 30 ngày tăng tốc TOEIC',
      code: [
        'timeline',
        '  title Lộ trình 30 ngày về đích',
        '  section Nền tảng',
        '    Ngày 1-7 : Ôn Part 1-2 & 120 từ lõi',
        '    Ngày 8-14 : Chốt ngữ pháp Part 5',
        '  section Tăng tốc',
        '    Ngày 15-21 : Luyện cụm Part 3-4 & Part 6',
        '    Ngày 22-30 : Thi thử bấm giờ & sửa sổ lỗi',
      ].join('\n'),
    },
  };

  function isAsciiAlpha(ch) {
    const c = ch.charCodeAt(0);
    return (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
  }
  function isWs(ch) {
    return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v';
  }
  function findTagEnd(s, start) {
    let quote = '';
    for (let i = start; i < s.length; i++) {
      const ch = s[i];
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === '\'') {
        quote = ch;
      } else if (ch === '>') {
        return i;
      }
    }
    return s.length - 1;
  }

  function stripDangerousOnce(s) {
    let out = '';
    let count = 0;
    let i = 0;
    const n = s.length;
    const missingClose = new Set();
    while (i < n) {
      if (s[i] !== '<') {
        const nextLt = s.indexOf('<', i);
        if (nextLt < 0) { out += s.slice(i); break; }
        out += s.slice(i, nextLt);
        i = nextLt;
      }
      let j = i + 1;
      while (j < n && isWs(s[j])) j++;
      let isClose = false;
      if (j < n && s[j] === '/') {
        isClose = true;
        j++;
        while (j < n && isWs(s[j])) j++;
      }
      const nameStart = j;
      while (j < n && isAsciiAlpha(s[j])) j++;
      const tagName = s.slice(nameStart, j).toLowerCase();
      const afterChar = j < n ? s[j] : '';
      const isWordEnd = !afterChar || !/[A-Za-z0-9_-]/.test(afterChar);
      if (tagName && isWordEnd && DANGEROUS_TAGS.has(tagName)) {
        const tagEnd = findTagEnd(s, j);
        const isSelfClose = tagEnd > j && s[tagEnd - 1] === '/';
        if (!isClose && !isSelfClose && BLOCK_CONTENT_TAGS.has(tagName) && !missingClose.has(tagName)) {
          let k = tagEnd + 1;
          let closeEnd = -1;
          while (k < n) {
            const lt = s.indexOf('<', k);
            if (lt < 0) break;
            let m = lt + 1;
            while (m < n && isWs(s[m])) m++;
            if (m < n && s[m] === '/') {
              m++;
              while (m < n && isWs(s[m])) m++;
              const cs = m;
              while (m < n && isAsciiAlpha(s[m])) m++;
              const cname = s.slice(cs, m).toLowerCase();
              const ca = m < n ? s[m] : '';
              if (cname === tagName && (!ca || !/[A-Za-z0-9_-]/.test(ca))) {
                closeEnd = findTagEnd(s, m);
                break;
              }
            }
            k = m > lt + 1 ? m : lt + 1;
          }
          if (closeEnd >= 0) {
            i = closeEnd + 1;
          } else {
            missingClose.add(tagName);
            i = tagEnd + 1;
          }
        } else {
          i = tagEnd + 1;
        }
        count++;
        continue;
      }
      const nextPos = j > i ? j : i + 1;
      out += s.slice(i, nextPos);
      i = nextPos;
    }
    const finalOut = out.replace(DANGEROUS_ATTR_PROTO_RE, () => {
      count++;
      return '';
    });
    return { text: finalOut, count };
  }

  function stripDangerous(raw) {
    let text = String(raw == null ? '' : raw);
    let total = 0;
    for (let pass = 0; pass < 3; pass++) {
      const r = stripDangerousOnce(text);
      text = r.text;
      total += r.count;
      if (!r.count) break;
    }
    return { text, count: total };
  }

  function countDangerous(raw) {
    return stripDangerous(raw).count;
  }

  function sanitizeText(raw) {
    return stripDangerous(
      String(raw == null ? '' : raw)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    ).text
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

  function detectDirection(code) {
    const first = cleanLines(code).find((l) => /^\s*(?:flowchart|graph)\b/i.test(l));
    if (!first) return '';
    const m = /\b(TD|TB|LR|RL)\b/i.exec(first);
    return m ? m[1].toUpperCase() : 'TD';
  }

  function setFlowchartDirection(code, newDir) {
    const dir = String(newDir || 'TD').toUpperCase();
    const safeDir = ['TD', 'TB', 'LR', 'RL'].includes(dir) ? dir : 'TD';
    const src = String(code || '');
    if (/^\s*(flowchart|graph)\s+(TD|TB|LR|RL)\b/im.test(src)) {
      return src.replace(/^(\s*(?:flowchart|graph)\s+)(TD|TB|LR|RL)\b/im, `$1${safeDir}`);
    }
    if (/^\s*(flowchart|graph)\b/im.test(src)) {
      return src.replace(/^(\s*(?:flowchart|graph)\b)/im, `$1 ${safeDir}`);
    }
    return src;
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

  function svgWrap(w, h, label, body, { edit = false } = {}) {
    const vw = Math.max(180, Math.ceil(w));
    const vh = Math.max(80, Math.ceil(h));
    return `<svg xmlns="http://www.w3.org/2000/svg" class="mm-svg${edit ? ' mm-svg--edit' : ''}" viewBox="0 0 ${vw} ${vh}" width="${vw}" height="${vh}" font-family="var(--font-sans)" role="${edit ? 'tree' : 'img'}" aria-label="${escapeSvg(label)}" style="height:auto;display:block;font-family:var(--font-sans)">${body}</svg>`;
  }

  // ---------- 1. MINDMAP ----------
  function parseMindmapLabel(raw) {
    let t = String(raw || '').trim();
    t = t.replace(/^[A-Za-z0-9_-]+\s*(?=\(\(|\(|\[|\{\{)/, '');
    const m = /^\(\((.*)\)\)$|^\((.*)\)$|^\[(.*)\]$|^\{\{(.*)\}\}$|^\)(.*)\($/.exec(t);
    const label = m ? (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? '') : t;
    return sanitizeText(stripQuotes(label)) || '…';
  }

  function parseMindmapItems(code) {
    const lines = cleanLines(code);
    const startIdx = lines.findIndex((l) => /^\s*mindmap\b/i.test(l));
    if (startIdx < 0) return [];
    const items = [];
    for (let i = startIdx + 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      const indent = (line.match(/^\s*/) || [''])[0].replace(/\t/g, '  ').length;
      items.push({ indent, label: parseMindmapLabel(line), raw: line.trim(), children: [] });
    }
    return items;
  }

  /** Cây mindmap theo thụt dòng: ô gốc { label, raw, children }, null khi chưa có ô nào. `raw` là chữ gốc của ô trong mã. */
  function mindmapTree(code) {
    const items = parseMindmapItems(code);
    if (!items.length) return null;
    const root = items[0];
    const stack = [{ node: root, indent: root.indent }];
    for (let i = 1; i < items.length; i++) {
      const it = items[i];
      while (stack.length > 1 && it.indent <= stack[stack.length - 1].indent) stack.pop();
      stack[stack.length - 1].node.children.push(it);
      stack.push({ node: it, indent: it.indent });
    }
    return root;
  }

  const SHAPES = [['((', '))'], ['{{', '}}'], ['(', ')'], ['[', ']'], [')', '(']];

  /**
   * Chữ của một ô khi viết ra mã, sao cho đọc lại đúng `label`. Ô cũ (`raw`) có hình thì giữ hình. Chữ dễ bị hiểu là hình
   * hay chú thích (ngoặc, dấu nháy ở hai đầu, %%) được bọc trong dấu nháy.
   */
  function mindmapToken(label, raw = '') {
    const m = /^([A-Za-z0-9_-]+\s*)?(\(\(|\{\{|\(|\[|\))/.exec(raw);
    const shape = m && SHAPES.find(([o, c]) => o === m[2] && raw.endsWith(c));
    const tries = shape
      ? [`${m[1] || ''}${shape[0]}${label}${shape[1]}`, `${m[1] || ''}${shape[0]}"${label}"${shape[1]}`]
      : [label];
    return tries.find((t) => !/^%%/.test(t) && parseMindmapLabel(t) === label) || `["${label}"]`;
  }

  function renderMindmap(code, { edit = false } = {}) {
    const root = mindmapTree(code);
    if (!root) {
      return svgWrap(260, 80, 'Mind map trống', `<text x="130" y="44" text-anchor="middle" font-size="13" fill="var(--ink-3)">Chưa có nhánh mind map</text>`);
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

    function layout(node, yTop, colorIdx, at = '') {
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
        `${edit
          ? `<g class="mm-node" data-mm-node="${at}" role="treeitem" tabindex="-1" aria-selected="false" aria-level="${node.depth + 1}" aria-label="${escapeSvg(node.label)}"><rect class="mm-node__ring" x="${node.x - 4}" y="${node.y - 4}" width="${node.w + 8}" height="${node.h + 8}" rx="${rx + 4}" fill="none"/>`
          : '<g>'}<rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="${rx}" fill="${palette.bg}" stroke="${palette.stroke}" stroke-width="${node.depth === 0 ? 0 : 1.5}"/>${textEl}</g>`
      );

      let childY = yTop;
      node.children.forEach((child, idx) => {
        const nextColor = node.depth === 0 ? idx : colorIdx;
        const cEdge = BRANCH_COLORS[nextColor % BRANCH_COLORS.length].stroke;
        layout(child, childY, nextColor, at ? `${at}.${idx}` : String(idx));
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

    return svgWrap(totalW, totalH, `Mind map: ${root.label}`, edges.join('') + nodes.join(''), { edit });
  }

  // ---------- 2. FLOWCHART / GRAPH ----------
  function parseNodeToken(tok) {
    const t = String(tok || '').trim();
    if (!t) return null;
    let m;
    if ((m = /^([A-Za-z0-9_-]+)\s*\(\(([\s\S]*)\)\)$/.exec(t))) return { id: m[1], label: stripQuotes(m[2]), shape: 'circle' };
    if ((m = /^([A-Za-z0-9_-]+)\s*\(\[([\s\S]*)\]\)$/.exec(t))) return { id: m[1], label: stripQuotes(m[2]), shape: 'round' };
    if ((m = /^([A-Za-z0-9_-]+)\s*\[([\s\S]*)\]$/.exec(t))) return { id: m[1], label: stripQuotes(m[2]), shape: 'rect' };
    if ((m = /^([A-Za-z0-9_-]+)\s*\(([\s\S]*)\)$/.exec(t))) return { id: m[1], label: stripQuotes(m[2]), shape: 'round' };
    if ((m = /^([A-Za-z0-9_-]+)\s*\{([\s\S]*)\}$/.exec(t))) return { id: m[1], label: stripQuotes(m[2]), shape: 'diamond' };
    if ((m = /^([A-Za-z0-9_-]+)$/.exec(t))) return { id: m[1], label: m[1], shape: 'rect' };
    return null;
  }

  const CLOSER = { '[': ']', '(': ')', '{': '}' };
  /** Dấu nháy đơn chỉ mở chuỗi khi đứng ngay sau ngoặc hoặc dấu |: "Don't" trong nhãn là dấu lược. */
  const opensQuote = (s, i) => s[i] === '"' || (s[i] === '\'' && /[[({|]\s*$/.test(s.slice(Math.max(0, i - 3), i)));

  /** Dấu đóng còn thiếu của một dòng flowchart (bỏ qua chữ trong nháy); đủ thì ''. */
  function missingCloser(line) {
    const open = [];
    let quote = '';
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quote) { if (ch === quote) quote = ''; continue; }
      if (opensQuote(line, i)) { quote = ch; continue; }
      if (CLOSER[ch]) open.push(CLOSER[ch]);
      else if (open.includes(ch)) {
        if (open[open.length - 1] !== ch) return open[open.length - 1];
        open.pop();
      }
    }
    return quote || open[open.length - 1] || '';
  }

  /**
   * Nút, mũi tên của flowchart, và những dòng không vẽ được:
   * issues: [{ line (từ 1), text, why, broken }], broken: mã viết hỏng (thiếu dấu đóng, mũi tên cụt); còn lại là cú pháp chưa hỗ trợ.
   */
  function parseFlowchartGraph(code) {
    const lines = String(code || '').replace(/\r\n?/g, '\n').split('\n')
      .map((text, k) => ({ text, n: k + 1 })).filter((l) => !/^\s*%%/.test(l.text));
    const startIdx = lines.findIndex((l) => /^\s*(?:flowchart|graph)\b/i.test(l.text));
    const issues = [];
    if (startIdx < 0) return { dir: 'TD', nodes: [], edges: [], nodeMap: new Map(), issues };
    const dirMatch = /\b(TD|TB|LR|RL)\b/i.exec(lines[startIdx].text);
    const dir = dirMatch ? dirMatch[1].toUpperCase() : 'TD';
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

    function findNextArrow(s, start) {
      let quote = '';
      let depth = 0;
      let noDashArrow = false;
      const n = s.length;
      for (let i = start; i < n; i++) {
        const ch = s[i];
        if (quote) {
          if (ch === quote) quote = '';
          continue;
        }
        if (opensQuote(s, i)) { quote = ch; continue; }
        if (ch === '[' || ch === '(' || ch === '{') { depth++; continue; }
        if (ch === ']' || ch === ')' || ch === '}') { if (depth > 0) depth--; continue; }
        if (depth !== 0) continue;
        if (ch === '-' && s[i + 1] === '-') {
          if (s[i + 2] === '>' && s[i + 3] === '|') return { pos: i, end: i + 4, kind: 'pipe' };
          if (s[i + 2] === '>') return { pos: i, end: i + 3, kind: 'plain' };
          if (s[i + 2] === '-') return { pos: i, end: i + 3, kind: 'plain' };
          if (!noDashArrow && isWs(s[i + 2] || '')) {
            const closeIdx = s.indexOf('-->', i + 2);
            if (closeIdx < 0) {
              noDashArrow = true;
            } else if (isWs(s[closeIdx - 1] || '')) {
              const lbl = s.slice(i + 2, closeIdx).trim();
              if (lbl) return { pos: i, end: closeIdx + 3, kind: 'label', label: lbl };
            }
          }
        } else if (ch === '=' && s[i + 1] === '=' && s[i + 2] === '>') {
          return { pos: i, end: i + 3, kind: 'plain' };
        } else if (ch === '-' && s[i + 1] === '.' && s[i + 2] === '-' && s[i + 3] === '>') {
          return { pos: i, end: i + 4, kind: 'plain' };
        }
      }
      return null;
    }

    function collectTopLevelPipes(s, start, end) {
      const pipes = [];
      let quote = '';
      let depth = 0;
      for (let i = start; i < end; i++) {
        const ch = s[i];
        if (quote) {
          if (ch === quote) quote = '';
          continue;
        }
        if (opensQuote(s, i)) { quote = ch; continue; }
        if (ch === '[' || ch === '(' || ch === '{') { depth++; continue; }
        if (ch === ']' || ch === ')' || ch === '}') { if (depth > 0) depth--; continue; }
        if (depth === 0 && ch === '|') pipes.push(i);
      }
      return pipes;
    }

    function parseEdgeLine(line, n) {
      const issue = (why, broken) => { if (!issues.some((x) => x.line === n)) issues.push({ line: n, text: line, why, broken }); };
      const readNode = (tok) => {
        const node = upsert(parseNodeToken(tok));
        if (!node) issue(tok.trim() ? 'chưa đọc được' : 'mũi tên thiếu ô ở một đầu', !tok.trim());
        return node;
      };
      const closer = missingCloser(line);
      if (closer) issue(`thiếu dấu ${closer}`, true);
      const firstArrow = findNextArrow(line, 0);
      if (!firstArrow) {
        readNode(line);
        return;
      }
      let prevNode = readNode(line.slice(0, firstArrow.pos));
      let arrow = firstArrow;
      while (arrow) {
        let label = '';
        let nodeStart = arrow.end;
        const nextArrow = findNextArrow(line, nodeStart);
        const segEnd = nextArrow ? nextArrow.pos : line.length;
        if (arrow.kind === 'pipe') {
          const pipes = collectTopLevelPipes(line, nodeStart, segEnd);
          let chosenPipe = -1;
          for (let pi = pipes.length - 1; pi >= 0; pi--) {
            const pIdx = pipes[pi];
            if (parseNodeToken(line.slice(pIdx + 1, segEnd))) {
              chosenPipe = pIdx;
              break;
            }
          }
          if (chosenPipe >= 0) {
            label = line.slice(nodeStart, chosenPipe);
            nodeStart = chosenPipe + 1;
          } else {
            issue(pipes.length ? 'mũi tên thiếu ô ở một đầu' : 'thiếu dấu |', true);
            break;
          }
        } else if (arrow.kind === 'label') {
          label = arrow.label || '';
        }
        const curNode = readNode(line.slice(nodeStart, segEnd));
        if (prevNode && curNode) {
          edges.push({ from: prevNode.id, to: curNode.id, label: sanitizeText(label) });
        }
        prevNode = curNode;
        arrow = nextArrow;
      }
    }

    for (let i = startIdx + 1; i < lines.length; i++) {
      const line = lines[i].text.trim().replace(/;+$/, '');
      if (!line || /^(?:subgraph|end|style|classDef|class|linkStyle|direction|click)\b/i.test(line)) continue;
      parseEdgeLine(line, lines[i].n);
    }

    return { dir, nodes: [...nodeMap.values()], edges, nodeMap, issues };
  }

  function renderFlowchart(code) {
    const { dir, nodes, edges, nodeMap } = parseFlowchartGraph(code);
    const horiz = dir === 'LR' || dir === 'RL';
    if (!nodes.length) {
      return svgWrap(260, 80, 'Sơ đồ trống', `<text x="130" y="44" text-anchor="middle" font-size="13" fill="var(--ink-3)">Chưa có nút trong sơ đồ</text>`);
    }

    // Gán tầng bằng DFS đánh dấu back-edge (chu trình) rồi BFS trên DAG
    const indeg = new Map(nodes.map((n) => [n.id, 0]));
    const adj = new Map(nodes.map((n) => [n.id, []]));
    for (const e of edges) {
      if (adj.has(e.from) && indeg.has(e.to)) {
        adj.get(e.from).push(e.to);
        indeg.set(e.to, indeg.get(e.to) + 1);
      }
    }
    const color = new Map(); // 0=unvisited, 1=visiting (on stack), 2=done
    const backEdges = new Set();
    const dfsStarts = [
      ...nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id),
      ...nodes.map((n) => n.id),
    ];
    for (const startId of dfsStarts) {
      if (color.get(startId)) continue;
      const stack = [{ id: startId, idx: 0 }];
      color.set(startId, 1);
      while (stack.length) {
        const frame = stack[stack.length - 1];
        const nbrs = adj.get(frame.id) || [];
        if (frame.idx >= nbrs.length) {
          color.set(frame.id, 2);
          stack.pop();
          continue;
        }
        const v = nbrs[frame.idx++];
        const cv = color.get(v) || 0;
        if (cv === 1) {
          backEdges.add(`${frame.id}\0${v}`);
        } else if (cv === 0) {
          color.set(v, 1);
          stack.push({ id: v, idx: 0 });
        }
      }
    }
    const dagIndeg = new Map(nodes.map((n) => [n.id, 0]));
    const dagAdj = new Map(nodes.map((n) => [n.id, []]));
    for (const e of edges) {
      if (!adj.has(e.from) || !indeg.has(e.to)) continue;
      if (backEdges.has(`${e.from}\0${e.to}`)) continue;
      dagAdj.get(e.from).push(e.to);
      dagIndeg.set(e.to, dagIndeg.get(e.to) + 1);
    }
    const level = new Map();
    const queue = nodes.filter((n) => dagIndeg.get(n.id) === 0).map((n) => n.id);
    if (!queue.length) queue.push(nodes[0].id);
    for (const id of queue) level.set(id, 0);
    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      const lu = level.get(u) || 0;
      for (const v of dagAdj.get(u) || []) {
        const lv = lu + 1;
        if (!level.has(v) || (level.get(v) < lv && lv < nodes.length)) {
          level.set(v, lv);
          queue.push(v);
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
    const markerId = `mm-arrow-${++svgSeq}`;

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
  function parseTimelineData(code) {
    const lines = cleanLines(code);
    const startIdx = lines.findIndex((l) => /^\s*timeline\b/i.test(l));
    if (startIdx < 0) return { title: '', events: [] };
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

    return { title, events };
  }

  function renderTimeline(code) {
    const { title, events } = parseTimelineData(code);
    if (!events.length) {
      return svgWrap(280, 80, title || 'Timeline trống', `<text x="130" y="44" text-anchor="middle" font-size="13" fill="var(--ink-3)">Chưa có mốc thời gian</text>`);
    }

    const colW = 152;
    const gap = 16;
    const padX = 24;
    const titleH = title ? 36 : 12;
    const axisY = titleH + 54;
    const maxDetailLines = Math.max(1, ...events.map((ev) => (ev.detail ? wrapLines(ev.detail, 20).length : 0)));
    const maxBoxH = Math.max(38, maxDetailLines * 17 + 16);
    const totalW = Math.max(320, padX * 2 + events.length * colW + (events.length - 1) * gap);
    const totalH = axisY + 24 + maxBoxH + 18;

    let body = '';
    if (title) {
      body += `<text x="${totalW / 2}" y="26" text-anchor="middle" font-size="15" font-weight="600" fill="var(--ink)">${escapeSvg(title)}</text>`;
    }
    body += `<line x1="${padX}" y1="${axisY}" x2="${totalW - padX}" y2="${axisY}" stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round"/>`;

    events.forEach((ev, idx) => {
      const x = padX + idx * (colW + gap);
      const cx = x + colW / 2;
      if (ev.section) {
        body += `<text x="${cx}" y="${axisY - 34}" text-anchor="middle" font-size="11.5" font-weight="600" fill="var(--info)">${escapeSvg(ev.section)}</text>`;
      }
      body += `<rect x="${x + 8}" y="${axisY - 26}" width="${colW - 16}" height="24" rx="12" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="1.2"/>`;
      body += `<text x="${cx}" y="${axisY - 10}" text-anchor="middle" font-size="12" font-weight="600" fill="var(--accent-text)">${escapeSvg(ev.period)}</text>`;
      body += `<circle cx="${cx}" cy="${axisY}" r="5" fill="var(--surface)" stroke="var(--accent)" stroke-width="2.5"/>`;
      if (ev.detail) {
        const dLines = wrapLines(ev.detail, 20);
        const boxH = Math.max(38, dLines.length * 17 + 16);
        body += `<line x1="${cx}" y1="${axisY + 5}" x2="${cx}" y2="${axisY + 18}" stroke="var(--line-strong)" stroke-width="1.4"/>`;
        body += `<rect x="${x + 2}" y="${axisY + 18}" width="${colW - 4}" height="${boxH}" rx="8" fill="var(--surface)" stroke="var(--line-strong)"/>`;
        dLines.forEach((ln, li) => {
          body += `<text x="${cx}" y="${axisY + 38 + li * 17}" text-anchor="middle" font-size="12" fill="var(--ink-2)">${escapeSvg(ln)}</text>`;
        });
      }
    });

    return svgWrap(totalW, totalH, title ? `Timeline: ${title}` : 'Timeline', body);
  }

  function render(code, opts = {}) {
    const type = detectType(code);
    if (type === 'mindmap') return renderMindmap(code, opts);
    if (type === 'flowchart') return renderFlowchart(code);
    if (type === 'timeline') return renderTimeline(code);
    return '';
  }

  // ---------- 4. TIÊU ĐỀ, CHẨN ĐOÁN, IMPORT & QUICK MODEL ----------
  function stripTitleComment(code) {
    const lines = String(code || '').replace(/\r\n?/g, '\n').split('\n');
    let i = 0;
    while (i < lines.length && !lines[i].trim()) i++;
    if (i < lines.length && TITLE_COMMENT_RE.test(lines[i])) {
      lines.splice(i, 1);
      while (lines.length && !lines[0].trim()) lines.shift();
    }
    return lines.join('\n');
  }

  function extractTitle(code) {
    const lines = String(code || '').replace(/\r\n?/g, '\n').split('\n');
    for (const l of lines) {
      if (!l.trim()) continue;
      const m = TITLE_COMMENT_RE.exec(l);
      if (m) {
        const clean = sanitizeText(m[1]).slice(0, 80);
        if (clean) return clean;
      }
      if (!/^\s*%%/.test(l)) break;
    }
    const type = detectType(code);
    if (type === 'mindmap') {
      const items = parseMindmapItems(code);
      if (items[0] && items[0].label) return `Mindmap: ${items[0].label}`.slice(0, 80);
    } else if (type === 'timeline') {
      const tl = parseTimelineData(code);
      if (tl.title) return tl.title.slice(0, 80);
    } else if (type === 'flowchart') {
      const g = parseFlowchartGraph(code);
      if (g.nodes[0] && g.nodes[0].label) return `Flowchart: ${g.nodes[0].label}`.slice(0, 80);
    }
    return 'Sơ đồ Mermaid';
  }

  function applyTitle(code, title) {
    const body = stripTitleComment(code).trim();
    const cleanTitle = sanitizeText(title).slice(0, 80);
    if (!cleanTitle) return body;
    return `%% title: ${cleanTitle}\n${body}`;
  }

  function analyze(code) {
    const raw = String(code || '').trim();
    const sanitizedCount = countDangerous(raw);
    if (!raw) {
      return { type: '', valid: false, message: 'Chưa có nội dung mã Mermaid.', nodeCount: 0, edgeCount: 0, sanitizedCount, direction: '' };
    }
    const type = detectType(raw);
    if (!type) {
      return {
        type: '',
        valid: false,
        message: 'Dòng đầu cần bắt đầu bằng mindmap, flowchart TD/LR, graph TD/LR hoặc timeline.',
        nodeCount: 0,
        edgeCount: 0,
        sanitizedCount,
        direction: '',
      };
    }
    if (type === 'mindmap') {
      const items = parseMindmapItems(raw);
      return {
        type,
        valid: items.length > 0,
        message: items.length ? `Hợp lệ · ${items.length} nút mindmap` : 'Cần thêm ít nhất 1 dòng nhánh bên dưới mindmap.',
        nodeCount: items.length,
        edgeCount: Math.max(0, items.length - 1),
        sanitizedCount,
        direction: '',
      };
    }
    if (type === 'flowchart') {
      const g = parseFlowchartGraph(code);   // chưa cắt dòng trống ở đầu: số dòng khớp ô mã
      const broken = g.issues.find((x) => x.broken);
      const first = broken || g.issues[0];
      const short = first && (first.text.length > 48 ? `${first.text.slice(0, 47)}…` : first.text);
      const drawn = `${g.nodes.length} nút, ${g.edges.length} mũi tên (${g.dir})`;
      return {
        type,
        valid: g.nodes.length > 0 && !broken,
        partial: g.issues.length > 0,
        message: broken ? `Dòng ${first.line} chưa đúng: ${first.why} ở “${short}”.`
          : !g.nodes.length ? 'Chưa tìm thấy nút hợp lệ (ví dụ: A[Bước 1] --> B[Bước 2]).'
            : first ? `Vẽ được ${drawn}, bỏ qua ${g.issues.length} dòng chưa đọc được: dòng ${first.line} “${short}”.`
              : `Hợp lệ · ${drawn}`,
        nodeCount: g.nodes.length,
        edgeCount: g.edges.length,
        sanitizedCount,
        direction: g.dir,
      };
    }
    const tl = parseTimelineData(raw);
    return {
      type,
      valid: tl.events.length > 0,
      message: tl.events.length ? `Hợp lệ · ${tl.events.length} mốc thời gian` : 'Thêm mốc dạng "Tuần 1 : Nội dung".',
      nodeCount: tl.events.length,
      edgeCount: Math.max(0, tl.events.length - 1),
      sanitizedCount,
      direction: '',
    };
  }

  function extractMermaidBlocks(rawText, fileName = '') {
    const raw = String(rawText || '');
    if (raw.length > MAX_IMPORT_CHARS || raw.includes('\u0000')) return [];
    const text = raw.replace(/\r\n?/g, '\n');
    const isMd = /\.md$/i.test(String(fileName || ''));
    const blocks = [];
    const lines = text.split('\n');
    let i = 0;
    while (i < lines.length) {
      const open = /^(\s{0,3})(`{3,}|~{3,})/.exec(lines[i]);
      if (open) {
        const ch = open[2][0];
        const len = open[2].length;
        const lang = lines[i].slice(open[0].length).trim().toLowerCase();
        const closeRe = new RegExp(`^\\s{0,3}${ch}{${len},}\\s*$`);
        const buf = [];
        i++;
        while (i < lines.length && !closeRe.test(lines[i])) buf.push(lines[i++]);
        i++;
        if (lang === 'mermaid') {
          const body = buf.join('\n').trim();
          if (body) blocks.push(body);
        }
        continue;
      }
      i++;
    }
    if (blocks.length) return blocks;
    if (!isMd || detectType(text)) {
      const trimmed = text.trim();
      if (trimmed) return [trimmed];
    }
    return [];
  }

  function getQuickModel(code) {
    const clean = stripTitleComment(code);
    const type = detectType(clean);
    if (type === 'mindmap') {
      const items = parseMindmapItems(clean);
      const root = items[0] ? items[0].label : 'Chủ đề chính';
      const branchIndent = items[1] ? items[1].indent : 2;
      const branches = [];
      let curBranch = null;
      let kidStack = [];
      for (let i = 1; i < items.length; i++) {
        const it = items[i];
        if (it.indent <= branchIndent) {
          curBranch = { label: it.label, kids: [], kidDepths: [] };
          branches.push(curBranch);
          kidStack = [];
        } else if (curBranch) {
          while (kidStack.length && it.indent <= kidStack[kidStack.length - 1]) kidStack.pop();
          const relDepth = kidStack.length;
          kidStack.push(it.indent);
          curBranch.kids.push(it.label);
          curBranch.kidDepths.push(relDepth);
        } else {
          curBranch = { label: it.label, kids: [], kidDepths: [] };
          branches.push(curBranch);
          kidStack = [];
        }
      }
      return { type: 'mindmap', root, branches };
    }
    if (type === 'flowchart') {
      const g = parseFlowchartGraph(clean);
      return {
        type: 'flowchart',
        dir: g.dir || 'TD',
        nodes: g.nodes.map((n) => ({ id: n.id, label: n.label, shape: n.shape })),
        edges: g.edges.map((e) => ({ from: e.from, to: e.to, label: e.label || '' })),
      };
    }
    if (type === 'timeline') {
      const tl = parseTimelineData(clean);
      return {
        type: 'timeline',
        title: tl.title || 'Lộ trình học tập',
        events: tl.events.map((e) => ({ section: e.section || '', period: e.period || '', detail: e.detail || '' })),
      };
    }
    return {
      type: 'mindmap',
      root: 'Chủ đề mới',
      branches: [{ label: 'Ý chính 1', kids: [] }, { label: 'Ý chính 2', kids: [] }],
    };
  }

  function buildCodeFromQuickModel(model) {
    const m = model || { type: 'mindmap', root: 'Chủ đề', branches: [] };
    if (m.type === 'mindmap') {
      const lines = ['mindmap', `  ${mindmapToken(sanitizeText(m.root) || 'Chủ đề', 'root((x))')}`];
      (m.branches || []).forEach((b) => {
        const lbl = sanitizeText(b.label);
        if (!lbl) return;
        lines.push(`    ${mindmapToken(lbl)}`);
        (b.kids || []).forEach((k, ki) => {
          const kl = sanitizeText(k);
          if (!kl) return;
          const relDepth = b.kidDepths && Number.isFinite(b.kidDepths[ki]) ? Math.max(0, b.kidDepths[ki]) : 0;
          lines.push(`${'  '.repeat(3 + relDepth)}${mindmapToken(kl)}`);
        });
      });
      return lines.join('\n');
    }
    if (m.type === 'flowchart') {
      const lines = [`flowchart ${m.dir || 'TD'}`];
      const fmt = (n) => {
        const lbl = sanitizeText(n.label) || n.id;
        if (n.shape === 'circle') return `${n.id}((${lbl}))`;
        if (n.shape === 'round') return `${n.id}([${lbl}])`;
        if (n.shape === 'diamond') return `${n.id}{${lbl}}`;
        return `${n.id}[${lbl}]`;
      };
      const byId = new Map((m.nodes || []).map((n) => [n.id, n]));
      if (m.edges && m.edges.length) {
        m.edges.forEach((e) => {
          const a = byId.get(e.from);
          const b = byId.get(e.to);
          if (!a || !b) return;
          const el = sanitizeText(e.label);
          lines.push(`  ${fmt(a)}${el ? ` -->|${el}| ` : ' --> '}${fmt(b)}`);
        });
        const linked = new Set();
        m.edges.forEach((e) => { linked.add(e.from); linked.add(e.to); });
        (m.nodes || []).forEach((n) => { if (!linked.has(n.id)) lines.push(`  ${fmt(n)}`); });
      } else {
        (m.nodes || []).forEach((n) => lines.push(`  ${fmt(n)}`));
      }
      return lines.join('\n');
    }
    const lines = ['timeline'];
    const title = sanitizeText(m.title);
    if (title) lines.push(`  title ${title}`);
    let prevSec = '';
    (m.events || []).forEach((ev) => {
      const sec = sanitizeText(ev.section);
      const per = sanitizeText(ev.period);
      const det = sanitizeText(ev.detail);
      if (!per && !det) return;
      if (sec && sec !== prevSec) {
        lines.push(`  section ${sec}`);
        prevSec = sec;
      }
      lines.push(`    ${per || 'Mốc'}${det ? ` : ${det}` : ''}`);
    });
    return lines.join('\n');
  }

  // ---------- 5. THAO TÁC KHỐI MERMAID TRONG MARKDOWN ----------
  function wrapFence(code) {
    const body = String(code || '').replace(/\r\n?/g, '\n').trim();
    const runs = body.match(/`{3,}/g) || [];
    const maxLen = runs.reduce((m, s) => Math.max(m, s.length), 2);
    const fence = '`'.repeat(maxLen + 1);
    return `${fence}mermaid\n${body}\n${fence}`;
  }

  function scanMermaidBlocks(md) {
    const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
    const blocks = [];
    let i = 0;
    while (i < lines.length) {
      const open = /^(\s{0,3})(`{3,}|~{3,})/.exec(lines[i]);
      if (open) {
        const ch = open[2][0];
        const len = open[2].length;
        const lang = lines[i].slice(open[0].length).trim().toLowerCase();
        const closeRe = new RegExp(`^\\s{0,3}${ch}{${len},}\\s*$`);
        const startLine = i;
        const buf = [];
        i++;
        while (i < lines.length && !closeRe.test(lines[i])) buf.push(lines[i++]);
        const endLine = i < lines.length ? i : lines.length - 1;
        if (i < lines.length) i++;
        if (lang === 'mermaid') {
          const code = buf.join('\n');
          blocks.push({
            index: blocks.length,
            code,
            bodyCode: stripTitleComment(code),
            title: extractTitle(code),
            type: detectType(code),
            startLine,
            endLine,
          });
        }
        continue;
      }
      i++;
    }
    return { lines, blocks };
  }

  function listMarkdownBlocks(md) {
    return scanMermaidBlocks(md).blocks;
  }

  function replaceMarkdownBlock(md, blockIdx, newCode) {
    const src = String(md || '');
    const eol = src.includes('\r\n') ? '\r\n' : '\n';
    const { lines, blocks } = scanMermaidBlocks(src);
    const target = blocks[Number(blockIdx)];
    if (!target) return src;
    const fenced = wrapFence(newCode).split('\n');
    const next = [...lines.slice(0, target.startLine), ...fenced, ...lines.slice(target.endLine + 1)];
    return next.join(eol);
  }

  function removeMarkdownBlock(md, blockIdx) {
    const src = String(md || '');
    const eol = src.includes('\r\n') ? '\r\n' : '\n';
    const { lines, blocks } = scanMermaidBlocks(src);
    const target = blocks[Number(blockIdx)];
    if (!target) return src;
    const before = lines.slice(0, target.startLine);
    const after = lines.slice(target.endLine + 1);
    while (before.length && !before[before.length - 1].trim() && after.length && !after[0].trim()) {
      after.shift();
    }
    const merged = [...before, ...after];
    while (merged.length && !merged[0].trim()) merged.shift();
    while (merged.length && !merged[merged.length - 1].trim()) merged.pop();
    return merged.join(eol);
  }

  TA.mermaidLite = {
    render,
    detectType,
    escapeSvg,
    PRESETS,
    TYPE_LABELS,
    sanitizeText,
    countDangerous,
    detectDirection,
    setFlowchartDirection,
    parseMindmapItems, mindmapTree, mindmapToken,
    parseFlowchartGraph,
    parseTimelineData,
    analyze,
    extractTitle,
    stripTitleComment,
    applyTitle,
    extractMermaidBlocks,
    getQuickModel,
    buildCodeFromQuickModel,
    wrapFence,
    listMarkdownBlocks,
    replaceMarkdownBlock,
    removeMarkdownBlock,
  };
})(window.TA);
