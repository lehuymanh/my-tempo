/** Tên cookie mã thông báo theo cổng (`nhip_token_<cổng>`) để hai Nhịp không ghi đè cookie nhau; vẫn nhận tên cũ `nhip_token`. */
export const LEGACY_COOKIE = 'nhip_token';

/** Tên cookie của máy chủ ở cổng này. */
export const tokenCookie = (port) => `${LEGACY_COOKIE}_${Number(port) || 0}`;

/** Đầu mục Cookie gửi tới máy chủ ở cổng này: tên theo cổng trước, tên cũ sau (máy chủ bản cũ chỉ đọc tên cũ). */
export const cookieHeaderFor = (port, token) => `${tokenCookie(port)}=${token}; ${LEGACY_COOKIE}=${token}`;
