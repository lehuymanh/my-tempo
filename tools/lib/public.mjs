/** Cấu hình dùng chung cho tools/server.mjs và tools/serve.mjs: danh sách đường dẫn công khai, MIME và header bảo mật. */

export const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.bmp': 'image/bmp',
  '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav',
  '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.aac': 'audio/aac', '.flac': 'audio/flac',
  '.webm': 'audio/webm', '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.woff2': 'font/woff2',
  // Video và phụ đề (chép chính tả, đề thi thử). .mov giữ đúng kiểu video/quicktime dù Chromium không đăng ký kiểu này
  // (canPlayType('video/quicktime') trả ''; tệp H.264 + AAC vẫn thường phát được): trang tự kiểm bằng canPlayType và
  // báo người học khi cần chuyển sang MP4, máy chủ không đoán thay. Phụ đề .srt, .ass… có thể không phải UTF-8: trang
  // đọc byte rồi tự dò bảng mã.
  '.mkv': 'video/x-matroska', '.mov': 'video/quicktime', '.m4v': 'video/x-m4v',
  '.srt': 'application/x-subrip', '.vtt': 'text/vtt; charset=utf-8', '.ass': 'text/plain; charset=utf-8', '.ssa': 'text/plain; charset=utf-8',
  '.sbv': 'text/plain; charset=utf-8', '.ttml': 'application/ttml+xml', '.dfxp': 'application/ttml+xml',
};

// Chỉ các phần này của dự án được phục vụ (không lộ du-lieu/, tools/, content/sessions/, .git/, .claude/…)
// data/tu-dien-loi.js, data/tu-dien-vi.js: lõi từ điển Anh–Anh và Anh–Việt offline, trang chèn <script> khi cần (TA.dict.ensureCore / ensureVi)
// docs/mau/de-thi.csv|xlsx: bảng mẫu để tải về soạn đề (trang Tạo đề thi thử, bước 2); không có tệp nào khác của docs/mau/
export const PUBLIC = [/^index\.html$/, /^assets\//, /^huong-dan\.html$/, /^css\//, /^js\//, /^data\/content\.js$/, /^data\/tu-dien-loi\.js$/, /^data\/tu-dien-vi\.js$/, /^data\/tu-dien-hoc-tap\.js$/, /^tai-lieu\//, /^content\/examples\//, /^docs\/[^/]+\.html$/, /^docs\/mau\/de-thi\.(?:csv|xlsx)$/, /^favicon\.ico$/];

/** Kiểm đường dẫn tương đối đã giải mã %; chặn "..", ".", tệp ẩn, "\", ":" (NTFS ADS/ổ đĩa), \0. */
export function isPublicPath(rel) {
  if (typeof rel !== 'string' || !rel || /[\\:\0]/.test(rel)) return false;
  if (rel.split('/').some((x) => x === '' || x.startsWith('.'))) return false;
  return PUBLIC.some((re) => re.test(rel));
}

/** Header bảo mật cho mọi phản hồi (no-referrer, chỉ cấp micro cho chính trang). */
export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), geolocation=(), microphone=(self), display-capture=(), payment=(), usb=()',
};

/** CSP của index.html (không script nội tuyến; style 'unsafe-inline'; ảnh ngoài Commons/Openverse; khung YouTube nocookie). */
export const APP_CSP = [
  "default-src 'self'",
  "script-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob: https://upload.wikimedia.org https://api.openverse.org",
  "media-src 'self' data: blob:",
  "frame-src 'self' blob: https://www.youtube-nocookie.com",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** Host:cổng được nhận (chống DNS rebinding): chỉ 127.0.0.1 và localhost đúng cổng. */
export const allowedHosts = (port) => new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

/** MIME có thể chạy script hoặc nội dung hoạt động cùng nguồn: luôn gắn CSP: sandbox khi phục vụ từ tai-lieu/ hoặc proxy. */
export const ACTIVE_MIME = /^\s*(text\/html|image\/svg\+xml|application\/xhtml\+xml|text\/xml|application\/xml|application\/ttml\+xml|application\/[^;\s]+\+xml)\b/i;
