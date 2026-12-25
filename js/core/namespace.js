/**
 * Namespace gốc của ứng dụng.
 *
 * Ứng dụng dùng script cổ điển (không ES modules) để chạy được khi mở trực tiếp
 * index.html qua file:// — xem docs/ADR-001-kien-truc.md.
 *
 * Quy ước tầng (tệp nạp theo đúng thứ tự trong index.html):
 *   core/     → không phụ thuộc gì ngoài namespace
 *   domain/   → dùng core
 *   features/ → dùng core + domain, tự đăng ký qua TA.registry
 *   app.js    → khởi động
 */
(function (global) {
  'use strict';

  const TA = global.TA || {};
  TA.version = '2.10.0'; // bằng "version" của package.json (tools/tests/version.test.mjs kiểm); hiện ở chân trang và Cài đặt
  TA.appName = 'Nhịp';
  global.TA = TA;
})(window);
