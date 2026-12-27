/**
 * Bộ biểu tượng nội tuyến (SVG 24×24, nét 1.75) — không phụ thuộc thư viện ngoài.
 *   TA.icon('calendar')            → SafeHTML
 *   TA.icon('check', { size: 14 })
 * Thêm biểu tượng: bổ sung một khoá vào PATHS.
 */
(function (TA) {
  'use strict';

  const PATHS = {
    home: '<path d="M3.5 10.5 12 3.5l8.5 7"/><path d="M5.5 9v10.5a1 1 0 0 0 1 1H10V15h4v5.5h3.5a1 1 0 0 0 1-1V9"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    book: '<path d="M12 6.8C10 5.3 7 4.8 3.5 5.2v13.4c3.5-.4 6.5.1 8.5 1.6 2-1.5 5-2 8.5-1.6V5.2C17 4.8 14 5.3 12 6.8Z"/><path d="M12 6.8v13.4"/>',
    pen: '<path d="M15 4.5 19.5 9 9 19.5H4.5V15L15 4.5Z"/><path d="m12.5 7 4.5 4.5"/>',
    cards: '<rect x="3.5" y="7" width="13" height="13.5" rx="2"/><path d="M7.5 7V5.5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/>',
    repeat: '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5"/><path d="M20 3.5v5h-5"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.5"/><path d="M4 20.5v-5h5"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
    clipboard: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><rect x="9" y="2.8" width="6" height="3.4" rx="1"/><path d="m9 13 2 2 4-4"/>',
    flag: '<path d="M5.5 21V4"/><path d="M5.5 4.5h12l-2.5 4 2.5 4h-12"/>',
    chart: '<path d="M3.5 20.5h17"/><path d="M6.5 20.5v-6M11.5 20.5V8.5M16.5 20.5V4"/>',
    flask: '<path d="M9 3h6"/><path d="M10 3v6.5L4.6 18.4A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.4-2.6L14 9.5V3"/><path d="M7.2 15h9.6"/>',
    sliders: '<path d="M4 7h9M17.5 7H20M4 17h3.5M12 17h8"/><circle cx="15.5" cy="7" r="2"/><circle cx="9.7" cy="17" r="2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    'chevron-left': '<path d="m14.5 18-6-6 6-6"/>',
    'chevron-right': '<path d="m9.5 6 6 6-6 6"/>',
    'chevron-down': '<path d="m6 9.5 6 6 6-6"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    volume: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4Z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a7.5 7.5 0 0 1 0 11"/>',
    trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10.2 11v5M13.8 11v5"/>',
    download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14"/>',
    upload: '<path d="M12 15.5V4.5M7.5 9 12 4.5 16.5 9M5 20h14"/>',
    clip: '<path d="m20 11.5-8.2 8.2a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"/>',
    file: '<path d="M14 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5l-5-5Z"/><path d="M14 3.5v5h5"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    flame: '<path d="M12 21c-3.9 0-7-2.8-7-6.5 0-3 2-5.2 3.5-6.5 0 2 1 3.2 2.3 3.5C10 8.5 11.5 5 14 3c.5 3 5 5.3 5 11.5 0 3.7-3.1 6.5-7 6.5Z"/>',
    spark: '<path d="M12 3.5 13.7 9l5.3 1.7-5.3 1.8L12 18l-1.7-5.5L5 10.7 10.3 9Z"/><path d="M19 17.5v3M17.5 19h3"/>',
    'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
    'arrow-up-right': '<path d="M7 17 17 7M8.5 7H17v8.5"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5s9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
    'eye-off': '<path d="m3.5 3.5 17 17"/><path d="M10.6 5.6c.5-.1.9-.1 1.4-.1 6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.7 3.4M6.6 6.8C4 8.5 2.5 12 2.5 12S6 18.5 12 18.5c1.9 0 3.6-.6 5-1.5"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    command: '<rect x="2.5" y="6" width="19" height="12" rx="2.2"/><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M7.5 14h9"/>',
    bulb: '<path d="M9.5 18h5M10.3 21h3.4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3Z"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.2"/>',
    alert: '<path d="M12 4 2.8 19.5h18.4L12 4Z"/><path d="M12 10v4.5M12 17v.2"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    more: '<circle cx="5.5" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="18.5" cy="12" r="1.2" fill="currentColor"/>',
    contrast: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17Z" fill="currentColor"/>',
    list: '<path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
    grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
    play: '<path d="M7.5 5v14l11.5-7Z"/>',
    layers: '<path d="M12 3.5 2.5 8.5l9.5 5 9.5-5Z"/><path d="m2.5 12.5 9.5 5 9.5-5"/><path d="m2.5 16.5 9.5 5 9.5-5"/>',
    message: '<path d="M4.5 5h15a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1H10l-5.5 4v-4h0a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z"/>',
    cap: '<path d="M2 9.5 12 4.5l10 5-10 5Z"/><path d="M6 11.5v4.5c2.5 2.3 9.5 2.3 12 0v-4.5M22 9.5v5.5"/>',
    bolt: '<path d="M13 2.5 4.5 14h7l-1 7.5 9-11.5h-7Z"/>',
    inbox: '<path d="M3 13.5h5l1.5 2.5h5l1.5-2.5h5"/><path d="M5.8 5h12.4L21 13.5V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5.5Z"/>',
    headphones: '<path d="M4 17.5v-4.5a8 8 0 0 1 16 0v4.5"/><rect x="3" y="14" width="4.5" height="6.5" rx="1.5"/><rect x="16.5" y="14" width="4.5" height="6.5" rx="1.5"/>',
    reading: '<path d="M4 4.5h6a2 2 0 0 1 2 2V20a1.5 1.5 0 0 0-1.5-1.5H4Z"/><path d="M20 4.5h-6a2 2 0 0 0-2 2V20a1.5 1.5 0 0 1 1.5-1.5H20Z"/>',
    brain: '<path d="M9 4.5a2.5 2.5 0 0 0-2.5 2.5v.2A2.8 2.8 0 0 0 4.5 12a2.8 2.8 0 0 0 1 4.8A3 3 0 0 0 9 19.5a2.5 2.5 0 0 0 3-1V6a2 2 0 0 0-3-1.5Z"/><path d="M15 4.5A2.5 2.5 0 0 1 17.5 7v.2a2.8 2.8 0 0 1 2 4.8 2.8 2.8 0 0 1-1 4.8 3 3 0 0 1-3.5 2.7 2.5 2.5 0 0 1-3-1"/>',
    undo: '<path d="M9 14.5 4 9.5l5-5"/><path d="M4 9.5h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2"/><path d="M15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/>',
    keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2.2"/><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M7.5 14h9"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="9.5" r="1.6"/><path d="m4 17 5-4.5 3.5 3 3-2.5 4.5 4"/>',
    // Tra từ: chữ A cùng kính lúp (nút tra nhanh Merriam-Webster, js/features/mw.js)
    lookup: '<path d="M3 17.5 7 5.5l4 12M4.6 13.6h4.8"/><circle cx="15.8" cy="13.8" r="4.4"/><path d="m19 17 3 3"/>',
    // Nguồn: nút Thoát Nhịp (js/features/thoat.js)
    power: '<path d="M12 3.5v8"/><path d="M7 6.6a7.5 7.5 0 1 0 10 0"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5M8.5 21.5h7"/>',
  };

  function icon(name, opts = {}) {
    const size = opts.size || 24;
    const sw = opts.stroke || 1.75;
    const body = PATHS[name] || PATHS.info;
    const cls = opts.cls ? ` class="${opts.cls}"` : '';
    return TA.h.raw(
      `<svg${cls} width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`
    );
  }

  /** Logo: chấm ôn tập với khoảng cách giãn dần — hình ảnh của lặp lại ngắt quãng. */
  function logo(size = 32) {
    // Cỡ mặc định bằng khung 32: hình không bị co lẻ điểm ảnh, mép chấm và góc bo nét trên màn tỉ lệ 100%
    return TA.h.raw(
      `<svg class="brand__mark" width="${size}" height="${size}" viewBox="0 0 32 32" shape-rendering="geometricPrecision" aria-hidden="true">` +
      `<rect width="32" height="32" rx="9" fill="var(--accent)"/>` +
      `<path d="M5.5 23.5C8 20 9.5 18.6 11.5 17.2S16.5 14 19 12.8 24.5 10.4 27 9.8" fill="none" stroke="var(--accent-ink)" stroke-opacity=".45" stroke-width="1.6" stroke-linecap="round"/>` +
      `<circle cx="6.2" cy="22.6" r="2.1" fill="var(--accent-ink)"/>` +
      `<circle cx="10.6" cy="17.9" r="2.1" fill="var(--accent-ink)"/>` +
      `<circle cx="17.2" cy="13.6" r="2.1" fill="var(--accent-ink)"/>` +
      `<circle cx="26.2" cy="10" r="2.1" fill="var(--accent-ink)"/>` +
      `</svg>`
    );
  }

  TA.icon = icon;
  TA.icon.names = Object.keys(PATHS);
  TA.logo = logo;
})(window.TA);
