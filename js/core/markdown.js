/**
 * Markdown tối giản, an toàn (escape trước, định dạng sau).
 * Hỗ trợ: # tiêu đề, **đậm**, *nghiêng*, ==tô sáng==, `code`, ```khối code```,
 * danh sách - / 1., > trích dẫn, ---, [liên kết](url), bảng | a | b |.
 */
(function (TA) {
  'use strict';

  const { esc } = TA.h;
  const { safeUrl } = TA.util; // dùng chung với liên kết người học gõ ở tab Bài học

  const FILE_ID_RE = /^[A-Za-z0-9._-]{1,120}$/;
  const unescHtml = (s) => String(s || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, '\'')
    .replace(/&amp;/g, '&');

  function safeNoteImage(alt, url) {
    const rawUrl = String(url || '').replace(/&amp;/g, '&').trim();
    const m = /^nhip-file:\/\/([^)\s]+)$/i.exec(rawUrl);
    if (m && FILE_ID_RE.test(m[1]) && !m[1].includes('..')) {
      return `<figure class="note-figure"><img class="note-img" data-file="${esc(m[1])}" alt="${alt}" decoding="async"></figure>`;
    }
    return `<span class="md-img-blocked">${alt || 'Ảnh bị chặn'}</span>`;
  }

  function inline(s) {
    // s đã được escape
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    const imgs = [];
    s = s.replace(/!\[([^[\]]*)\]\(([^)\s[]+)\)/g, (_, alt, u) => {
      imgs.push(safeNoteImage(alt, u));
      return `\u0001${imgs.length - 1}\u0001`;
    });
    // Chữ và URL của liên kết không chứa "[": mỗi "[" chỉ dò tới "[" kế tiếp, không tới cuối đoạn (64 KB "[" từng mất 4,8 giây)
    s = s
      .replace(/\[([^[\]]+)\]\(([^)\s[]+)\)/g, (_, t, u) => {
        const href = safeUrl(u.replace(/&amp;/g, '&'));
        const ext = /^https?:/i.test(href);
        return `<a href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`;
      })
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
      .replace(/==([^=]+)==/g, '<mark>$1</mark>')
      .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, (_, pre, u) => `${pre}<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
    s = s.replace(/\u0001(\d+)\u0001/g, (_, i) => imgs[+i]);
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[+i]}</code>`);
  }

  function table(lines) {
    const rows = lines.map((l) => l.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
    const hasHead = rows[1] && rows[1].every((c) => /^:?-+:?$/.test(c));   // GFM: |-|, |:-:| cũng hợp lệ
    let out = '<table>';
    let body = rows;
    if (hasHead) {
      out += '<thead><tr>' + rows[0].map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead>';
      body = rows.slice(2);
    }
    out += '<tbody>' + body.map((r) => '<tr>' + r.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table>';
    return out;
  }

  function render(src, opts = {}) {
    const interactive = !!(opts && opts.interactive);
    const mermaidEdit = !!(opts && opts.mermaidEdit);
    const lines = esc(String(src || '')).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let checkIdx = 0;
    let mmIdx = 0;
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];

      const fenceMatch = /^(\s{0,3})(`{3,}|~{3,})/.exec(line);
      if (fenceMatch) {
        const ch = fenceMatch[2][0];
        const len = fenceMatch[2].length;
        const lang = line.slice(fenceMatch[0].length).trim().toLowerCase();
        const closeRe = new RegExp(`^\\s{0,3}${ch}{${len},}\\s*$`);
        const buf = [];
        i++;
        while (i < lines.length && !closeRe.test(lines[i])) buf.push(lines[i++]);
        i++;
        const rawCode = buf.join('\n');
        if (lang === 'mermaid' && TA.mermaidLite && typeof TA.mermaidLite.render === 'function') {
          const M = TA.mermaidLite;
          const idx = mmIdx++;
          const plainCode = unescHtml(rawCode);
          let svg = '';
          try { svg = M.render(plainCode); } catch { svg = ''; }
          const type = typeof M.detectType === 'function' ? M.detectType(plainCode) : '';
          const typeLabel = (M.TYPE_LABELS && M.TYPE_LABELS[type]) || (type ? type : 'Sơ đồ');
          const title = typeof M.extractTitle === 'function' ? M.extractTitle(plainCode) : 'Sơ đồ Mermaid';
          const actions = [
            mermaidEdit ? `<button type="button" class="btn btn--primary btn--sm" data-mm-action="edit" data-mm-idx="${idx}">Mở Studio sửa</button>` : '',
            svg ? `<button type="button" class="btn btn--sm" data-mm-action="zoom" data-mm-idx="${idx}">Phóng to</button>` : '',
            `<button type="button" class="btn btn--sm" data-mm-action="copy" data-mm-idx="${idx}">Sao chép</button>`,
            mermaidEdit ? `<button type="button" class="btn btn--sm btn--danger" data-mm-action="delete" data-mm-idx="${idx}">Xoá</button>` : '',
          ].filter(Boolean).join('');
          const head = `<div class="md-mermaid__head"><div class="md-mermaid__meta"><span class="md-mermaid__badge">${esc(typeLabel)}</span><span class="md-mermaid__title">${esc(title)}</span></div><div class="md-mermaid__actions">${actions}</div></div>`;
          if (svg) {
            const info = typeof M.analyze === 'function' ? M.analyze(plainCode) : null;   // vẽ được một phần: nói rõ dòng nào sai
            const note = info && (!info.valid || info.partial) ? `<div class="md-mermaid__error">${esc(info.message)}</div>` : '';
            out.push(`<div class="md-mermaid" data-mm-idx="${idx}">${head}${note}<div class="md-mermaid__stage"><div class="md-mermaid__svg">${svg}</div></div><details class="md-mermaid__src"><summary>Xem mã Mermaid</summary><pre><code>${rawCode}</code></pre></details></div>`);
            continue;
          }
          if (mermaidEdit) {
            const msg = typeof M.analyze === 'function' ? M.analyze(plainCode).message : 'Mã Mermaid chưa hợp lệ.';
            out.push(`<div class="md-mermaid is-invalid" data-mm-idx="${idx}">${head}<div class="md-mermaid__error">${esc(msg)}</div><details class="md-mermaid__src"><summary>Xem mã Mermaid</summary><pre><code>${rawCode}</code></pre></details></div>`);
            continue;
          }
        }
        out.push(`<pre><code>${rawCode}</code></pre>`);
        continue;
      }
      if (/^\s*$/.test(line)) { i++; continue; }

      const h = line.match(/^(#{1,3})\s+(.*)$/);
      if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }

      if (/^(-{3,}|\*{3,})\s*$/.test(line)) { out.push('<hr>'); i++; continue; }

      if (/^\|.*\|\s*$/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) buf.push(lines[i++]);
        out.push(table(buf));
        continue;
      }

      if (/^&gt;\s?/.test(line)) {
        const buf = [];
        while (i < lines.length && /^&gt;\s?/.test(lines[i])) buf.push(lines[i++].replace(/^&gt;\s?/, ''));
        out.push(`<blockquote>${inline(buf.join('<br>'))}</blockquote>`);
        continue;
      }

      const soloImg = /^!\[([^[\]]*)\]\(([^)\s[]+)\)\s*$/.exec(line);
      if (soloImg) {
        out.push(safeNoteImage(soloImg[1], soloImg[2]));
        i++;
        continue;
      }

      if (/^\s*[-*+]\s+/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) buf.push(lines[i++].replace(/^\s*[-*+]\s+/, ''));
        const isChecklist = buf.some((b) => /^\[([ xX])\](?:\s+|$)/.test(b));
        if (isChecklist) {
          out.push('<ul class="md-checklist">' + buf.map((b) => {
            const cm = /^\[([ xX])\](?:\s+(.*))?$/.exec(b);
            if (!cm) return `<li>${inline(b)}</li>`;
            const done = cm[1].toLowerCase() === 'x';
            const idx = checkIdx++;
            const attrs = interactive
              ? ` data-check-idx="${idx}" data-check-toggle`
              : ' disabled';
            return `<li class="md-check md-check--${done ? 'done' : 'todo'}"><label class="md-check__label"><input type="checkbox"${done ? ' checked' : ''}${attrs}><span>${inline(cm[2] || '')}</span></label></li>`;
          }).join('') + '</ul>');
        } else {
          out.push('<ul>' + buf.map((b) => `<li>${inline(b)}</li>`).join('') + '</ul>');
        }
        continue;
      }
      const ol = line.match(/^\s*(\d+)[.)]\s+/);
      if (ol) {
        const ITEM = /^\s*\d+[.)]\s+/;
        const buf = [];
        while (i < lines.length) {
          if (ITEM.test(lines[i])) buf.push(lines[i++].replace(ITEM, ''));
          // Dòng thụt lề (không phải gạch đầu dòng) nối vào mục trước, vd. "   (A) …" dưới "101. …"
          else if (/^\s{2,}\S/.test(lines[i]) && !/^\s*[-*+]\s+/.test(lines[i])) buf[buf.length - 1] += '<br>' + lines[i++].trim();
          // Danh sách thưa: dòng trống giữa các mục vẫn là một danh sách
          else if (!lines[i].trim() && ITEM.test(lines[i + 1] || '')) i++;
          else break;
        }
        // Giữ số bắt đầu (vd. 3. hoặc 101.) thay vì luôn đếm lại từ 1
        const start = Number(ol[1]);
        out.push(`<ol${start !== 1 ? ` start="${start}"` : ''}>` + buf.map((b) => `<li>${inline(b)}</li>`).join('') + '</ol>');
        continue;
      }

      const buf = [];
      // Dừng đoạn văn ở dòng --- / *** ngay dưới chữ (không cần dòng trống) để thành <hr>
      while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|\s{0,3}(?:`{3,}|~{3,})|&gt;|\s*[-*+]\s|\s*\d+[.)]\s|\||(-{3,}|\*{3,})\s*$|!\[[^[\]]*\]\([^)\s[]+\)\s*$)/.test(lines[i])) buf.push(lines[i++]);
      if (!buf.length) { buf.push(lines[i++]); }
      out.push(`<p>${inline(buf.join('<br>'))}</p>`);
    }
    return TA.h.raw(out.join('\n'));
  }

  TA.markdown = { render };
})(window.TA);
