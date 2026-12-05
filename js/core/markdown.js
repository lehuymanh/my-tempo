/**
 * Markdown tối giản, an toàn (escape trước, định dạng sau).
 * Hỗ trợ: # tiêu đề, **đậm**, *nghiêng*, ==tô sáng==, `code`, ```khối code```,
 * danh sách - / 1., > trích dẫn, ---, [liên kết](url), bảng | a | b |.
 */
(function (TA) {
  'use strict';

  const { esc } = TA.h;
  const { safeUrl } = TA.util; // dùng chung với liên kết người học gõ ở tab Bài học

  function inline(s) {
    // s đã được escape
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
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

  function render(src) {
    const lines = esc(String(src || '')).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];

      if (/^```/.test(line)) {
        const buf = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
        i++;
        out.push(`<pre><code>${buf.join('\n')}</code></pre>`);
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

      if (/^\s*[-*+]\s+/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) buf.push(lines[i++].replace(/^\s*[-*+]\s+/, ''));
        out.push('<ul>' + buf.map((b) => `<li>${inline(b)}</li>`).join('') + '</ul>');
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
      while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|```|&gt;|\s*[-*+]\s|\s*\d+[.)]\s|\||(-{3,}|\*{3,})\s*$)/.test(lines[i])) buf.push(lines[i++]);
      if (!buf.length) { buf.push(lines[i++]); }
      out.push(`<p>${inline(buf.join('<br>'))}</p>`);
    }
    return TA.h.raw(out.join('\n'));
  }

  TA.markdown = { render };
})(window.TA);
