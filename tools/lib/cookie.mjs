/**
 * Tên cookie mã thông báo của máy chủ Nhịp, theo cổng: nhip_token_<cổng>.
 *
 * Cookie không phân biệt cổng (RFC 6265): hai máy chủ Nhịp trên 127.0.0.1 ở hai cổng khác nhau (bản cài và bản thử với
 * --data khác, hai thư mục cài) mà cùng dùng tên nhip_token thì trang của máy chủ này ghi đè cookie của máy chủ kia, và trang
 * kia bị "đăng xuất" (401, phải tải lại). Mỗi cổng một tên thì hai cookie sống cạnh nhau.
 *
 * Tương thích: máy chủ vẫn nhận tên cũ nhip_token (trang mở từ bản trước, chưa tải lại); trình cài, trình mở gửi cả hai tên
 * để nói chuyện được với máy chủ bản cũ (cài đè lên bản trước, tắt nó trước khi chép).
 */
export const LEGACY_COOKIE = 'nhip_token';

/** Tên cookie của máy chủ ở cổng này. */
export const tokenCookie = (port) => `${LEGACY_COOKIE}_${Number(port) || 0}`;

/** Đầu mục Cookie gửi tới máy chủ ở cổng này: tên theo cổng trước, tên cũ sau (máy chủ bản cũ chỉ đọc tên cũ). */
export const cookieHeaderFor = (port, token) => `${tokenCookie(port)}=${token}; ${LEGACY_COOKIE}=${token}`;
