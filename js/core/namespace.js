/** Namespace gốc window.TA (classic scripts để chạy được cả file://; xem docs/ADR-001-kien-truc.md). */
(function (global) {
  'use strict';

  const TA = global.TA || {};
  TA.version = '2.13.0'; // bằng "version" của package.json (tools/tests/version.test.mjs kiểm); hiện ở chân trang và Cài đặt
  TA.appName = 'Nhịp';
  global.TA = TA;
})(window);
