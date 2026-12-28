/** Chạy đồng bộ trong <head> trước vẽ đầu tiên để tránh nháy sáng/tối và giữ CSP không cần inline script (tools/lib/public.mjs). */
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
