/**
 * Chạy đồng bộ trong <head>, trước lần vẽ đầu tiên (không defer). Tách khỏi index.html để CSP của máy chủ không cần cho
 * phép script nội tuyến (tools/lib/public.mjs APP_CSP; docs/bao-cao-pentest-2026-12-10.md F-08).
 * 1. Áp chủ đề đã chọn (settings.js lưu bản sao ở khoá này) để không nháy sáng khi người học chọn tối.
 * Phông chữ là phông của máy (css/tokens.css): không gọi Google Fonts mỗi lần mở (v8-5).
 */
(function () {
  var motion = 'full';
  try {
    var t = localStorage.getItem('nhip-toeic:theme');
    if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else if (t === 'system') document.documentElement.removeAttribute('data-theme');
    var m = localStorage.getItem('nhip-toeic:motion');
    if (m === 'full' || m === 'subtle' || m === 'off') motion = m;
  } catch (e) { /* localStorage bị chặn */ }
  if (document.documentElement && document.documentElement.setAttribute) {
    document.documentElement.setAttribute('data-motion', motion);
  }
})();
