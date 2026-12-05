/**
 * Template HTML an toàn.
 *
 *   const { html, raw } = TA.h;
 *   html`<p>${userText}</p>`          // userText được escape tự động
 *   html`<ul>${items.map(i => html`<li>${i}</li>`)}</ul>`   // lồng nhau an toàn
 *   raw(trustedString)                 // chỉ dùng cho chuỗi do mã tạo ra (icon SVG…)
 *
 * Kết quả là đối tượng SafeHTML; String(result) trả về chuỗi HTML.
 */
(function (TA) {
  'use strict';

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

  class SafeHTML {
    constructor(s) { this.s = s; }
    toString() { return this.s; }
  }
  const raw = (s) => new SafeHTML(String(s ?? ''));

  function render(v) {
    // false/null → rỗng (cho phép `${cond && html`…`}`); true → "true" (cho aria-pressed="${bool}")
    if (v == null || v === false) return '';
    if (v === true) return 'true';
    if (v instanceof SafeHTML) return v.s;
    if (Array.isArray(v)) return v.map(render).join('');
    return esc(v);
  }

  function html(strings, ...values) {
    let out = '';
    for (let i = 0; i < strings.length; i++) {
      out += strings[i];
      if (i >= values.length) continue;
      const v = values[i];
      // Trong giá trị thuộc tính (…="${bool}") boolean luôn thành "true"/"false" — đúng chuẩn ARIA
      if (typeof v === 'boolean' && strings[i].endsWith('="')) out += String(v);
      else out += render(v);
    }
    return new SafeHTML(out);
  }

  /** Gắn HTML vào phần tử. */
  function mount(el, view) {
    el.innerHTML = String(view);
    return el;
  }

  /** Tạo phần tử từ HTML (phần tử gốc đầu tiên). */
  function toElement(view) {
    const t = document.createElement('template');
    t.innerHTML = String(view).trim();
    return t.content.firstElementChild;
  }

  /** Thuộc tính boolean: attr('checked', cond) */
  const attr = (name, cond) => (cond ? raw(` ${name}`) : '');

  TA.h = { html, raw, esc, mount, toElement, attr, SafeHTML };
})(window.TA);
