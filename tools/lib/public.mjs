/**
 * Phần dùng chung của hai máy chủ phục vụ ứng dụng: tools/server.mjs (máy chủ thật, SQLite) và tools/serve.mjs (máy chủ
 * tĩnh để phát triển). Một nơi duy nhất quyết định tệp nào của dự án được phục vụ, kiểu MIME, và header bảo mật
 * (docs/bao-cao-pentest-2026-12-10.md F-01, F-08, F-09).
 */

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
// data/tu-dien-loi.js: lõi từ điển offline, trang chèn <script> khi mở panel từ lần đầu (TA.dict.ensureCore)
// docs/mau/de-thi.csv|xlsx: bảng mẫu để tải về soạn đề (trang Tạo đề thi thử, bước 2); không có tệp nào khác của docs/mau/
export const PUBLIC = [/^index\.html$/, /^assets\//, /^huong-dan\.html$/, /^css\//, /^js\//, /^data\/content\.js$/, /^data\/tu-dien-loi\.js$/, /^data\/tu-dien-hoc-tap\.js$/, /^tai-lieu\//, /^content\/examples\//, /^docs\/[^/]+\.html$/, /^docs\/mau\/de-thi\.(?:csv|xlsx)$/, /^favicon\.ico$/];

/**
 * Đường dẫn tương đối (đã giải mã %, không có "/" đầu) có được phục vụ không. URL đã gộp "..", nhưng %2F, %5C chỉ thành
 * "/", "\" sau khi giải mã: "js/..%2Fdu-lieu%2F.token" khớp /^js\// mà trỏ vào du-lieu/. Không nhận đoạn "..", ".", đoạn
 * bắt đầu bằng "." (tệp ẩn), dấu "\" (Windows coi là dấu phân cách), ":" (luồng NTFS "a.js::$DATA", ổ đĩa), \0.
 */
export function isPublicPath(rel) {
  if (typeof rel !== 'string' || !rel || /[\\:\0]/.test(rel)) return false;
  if (rel.split('/').some((x) => x === '' || x.startsWith('.'))) return false;
  return PUBLIC.some((re) => re.test(rel));
}

/**
 * Header đặt cho mọi phản hồi (F-09). no-referrer: địa chỉ trang (127.0.0.1:cổng/#/…) không đi theo ảnh Commons, phông
 * Google; khung YouTube tự đặt referrerpolicy riêng (js/features/dictation-youtube.js) nên vẫn phát được. Micro chỉ cho
 * chính trang (ghi âm Nói, chép chính tả); camera, vị trí, chia sẻ màn hình, thanh toán, USB: không bao giờ.
 */
export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), geolocation=(), microphone=(self), display-capture=(), payment=(), usb=()',
};

/**
 * CSP của index.html (F-08). Không có script nội tuyến (chủ đề, phông chữ nạp trong js/boot.js); blob: cho AudioWorklet
 * ghi âm (js/features/sw-recorder.js), media/ảnh/khung từ tệp trong trình duyệt. Ảnh ngoài chỉ là ảnh thu nhỏ khi tìm ảnh
 * từ vựng (Commons, Openverse); khung ngoài chỉ YouTube nocookie (chép chính tả). Mọi gọi mạng khác đi qua máy chủ.
 * style 'unsafe-inline': giao diện dùng nhiều thuộc tính style="…" do mã tạo ra.
 */
export const APP_CSP = [
  "default-src 'self'",
  "script-src 'self' blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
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
