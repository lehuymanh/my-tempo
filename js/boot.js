/**
 * Chạy đồng bộ trong <head>, trước lần vẽ đầu tiên (không defer). Tách khỏi index.html để CSP của máy chủ không cần cho
 * phép script nội tuyến (tools/lib/public.mjs APP_CSP; docs/bao-cao-pentest-2026-12-10.md F-08).
 * 1. Áp chủ đề đã chọn (settings.js lưu bản sao ở khoá này) để không nháy sáng khi người học chọn tối.
 * 2. Bảng phông Google nạp với media="print" để không chặn hiển thị khi mạng chậm hay offline; nạp xong mới áp cho màn
 *    hình (thay cho thuộc tính onload="…" nội tuyến).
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
  var fonts = document.getElementById('nhip-fonts');
  if (fonts) {
    var on = function () { fonts.media = 'all'; };
    if (fonts.sheet) on();
    else fonts.addEventListener('load', on);
  }
})();
