/**
 * Tiện ích chung: ngày tháng (chuỗi 'YYYY-MM-DD' theo giờ địa phương),
 * định dạng tiếng Việt, id, debounce, tìm kiếm bỏ dấu…
 */
(function (TA) {
  'use strict';

  const DOW_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const DOW_LONG = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  const DAY_MS = 86400000;

  const pad = (n) => String(n).padStart(2, '0');

  // ---------- Ngày ----------
  function toISO(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function todayISO() { return toISO(new Date()); }
  function parseISO(iso) {
    const [y, m, d] = String(iso).split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }
  function isISODate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
  function addDays(iso, n) {
    const d = parseISO(iso);
    d.setDate(d.getDate() + n);
    return toISO(d);
  }
  /** Số ngày từ a đến b (b - a), bỏ qua giờ DST. */
  function diffDays(a, b) {
    const da = parseISO(a), db = parseISO(b);
    return Math.round((Date.UTC(db.getFullYear(), db.getMonth(), db.getDate()) -
      Date.UTC(da.getFullYear(), da.getMonth(), da.getDate())) / DAY_MS);
  }
  /** Thứ Hai đầu tuần chứa ngày iso. */
  function startOfWeek(iso) {
    const d = parseISO(iso);
    const dow = (d.getDay() + 6) % 7; // 0 = Thứ Hai
    return addDays(iso, -dow);
  }
  /** Lưới tháng 6×7 bắt đầu Thứ Hai. month: 0–11 */
  function monthMatrix(year, month) {
    const first = toISO(new Date(year, month, 1));
    const start = startOfWeek(first);
    const weeks = [];
    for (let w = 0; w < 6; w++) {
      const row = [];
      for (let i = 0; i < 7; i++) row.push(addDays(start, w * 7 + i));
      weeks.push(row);
    }
    return weeks;
  }
  function dow(iso) { return parseISO(iso).getDay(); }
  function dowShort(iso) { return DOW_SHORT[dow(iso)]; }
  function dowLong(iso) { return DOW_LONG[dow(iso)]; }

  function fmtDate(iso, style = 'long') {
    if (!isISODate(iso)) return '';
    const d = parseISO(iso);
    const dd = pad(d.getDate()), mm = pad(d.getMonth() + 1), yy = d.getFullYear();
    switch (style) {
      case 'short': return `${dd}/${mm}`;
      case 'numeric': return `${dd}/${mm}/${yy}`;
      case 'dm': return `${d.getDate()} thg ${d.getMonth() + 1}`;
      case 'dow-short': return `${DOW_SHORT[d.getDay()]}, ${dd}/${mm}`;
      case 'long':
      default: return `${DOW_LONG[d.getDay()]}, ${dd}/${mm}/${yy}`;
    }
  }
  /** Ngày giờ một kiểu duy nhất: dd/mm/yyyy hh:mm (giờ máy). Nhận ISO, Date hoặc mili giây; không đọc được thì ''. */
  function fmtDateTime(v) {
    const d = v instanceof Date ? v : new Date(v);
    if (v == null || v === '' || Number.isNaN(d.getTime())) return '';
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function monthLabel(year, month) { return `Tháng ${month + 1}, ${year}`; }

  function relativeDay(iso, today = todayISO()) {
    const n = diffDays(today, iso);
    if (n === 0) return 'Hôm nay';
    if (n === 1) return 'Ngày mai';
    if (n === -1) return 'Hôm qua';
    if (n > 1 && n < 7) return `${n} ngày nữa`;
    if (n < -1 && n > -7) return `${-n} ngày trước`;
    if (n >= 7 && n < 30) return `${Math.round(n / 7)} tuần nữa`;
    if (n <= -7 && n > -30) return `${Math.round(-n / 7)} tuần trước`;
    return fmtDate(iso, 'numeric');
  }

  function greeting(date = new Date()) {
    const h = date.getHours();
    if (h < 11) return 'Chào buổi sáng';
    if (h < 13) return 'Chào buổi trưa';
    if (h < 18) return 'Chào buổi chiều';
    return 'Chào buổi tối';
  }

  // ---------- Số ----------
  const nf = new Intl.NumberFormat('vi-VN');
  function fmtNum(n) { return Number.isFinite(n) ? nf.format(n) : '–'; }
  function pct(part, total) {
    if (!total) return null;
    return Math.round((part / total) * 1000) / 10;
  }
  function fmtPct(v, digits = 0) {
    if (v == null || !Number.isFinite(v)) return '–';
    return `${v.toFixed(digits).replace('.', ',')}%`;
  }
  function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }
  function fmtBytes(b) {
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1).replace('.', ',')} KB`;
    return `${(b / 1024 / 1024).toFixed(2).replace('.', ',')} MB`;
  }
  function fmtInterval(days) {
    if (days < 1) return '< 1 ngày';
    if (days < 30) return `${Math.round(days)} ngày`;
    if (days < 365) return `${(days / 30).toFixed(1).replace('.', ',').replace(',0', '')} tháng`;
    return `${(days / 365).toFixed(1).replace('.', ',').replace(',0', '')} năm`;
  }

  // ---------- Mảng & hàm ----------
  function uid(prefix = 'id') {
    const rnd = Math.random().toString(36).slice(2, 8);
    return `${prefix}_${Date.now().toString(36)}${rnd}`;
  }
  function groupBy(arr, keyFn) {
    const map = new Map();
    for (const item of arr) {
      const k = keyFn(item);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(item);
    }
    return map;
  }
  function sortBy(arr, keyFn, dir = 1) {
    return [...arr].sort((a, b) => {
      const ka = keyFn(a), kb = keyFn(b);
      return ka < kb ? -dir : ka > kb ? dir : 0;
    });
  }
  function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function sum(arr, fn = (x) => x) { return arr.reduce((s, x) => s + (Number(fn(x)) || 0), 0); }
  function debounce(fn, ms = 300) {
    let t;
    const d = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
    d.flush = (...args) => { clearTimeout(t); return fn(...args); };
    d.cancel = () => clearTimeout(t);
    return d;
  }

  /** Chuẩn hoá để tìm kiếm: bỏ dấu tiếng Việt, chữ thường. */
  function fold(s) {
    return String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd').replace(/Đ/g, 'd')
      .toLowerCase()
      .trim();
  }

  function download(filename, content, type = 'application/json') {
    const blob = content instanceof Blob ? content : new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  /**
   * Chữ của một tệp: UTF-8, UTF-16 có BOM, còn lại coi là Windows-1258 (Excel tiếng Việt lưu "CSV (Comma delimited)" bằng mã này;
   * đọc như UTF-8 thì mọi chữ có dấu thành "\uFFFD"). Trả { text (NFC khi phải đổi mã), encoding }.
   */
  const CONTROL = /[\u0000-\u0008\u000E-\u001A\u001C-\u001F]/;
  function decodeText(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b[0] === 0xFF && b[1] === 0xFE) return { text: new TextDecoder('utf-16le').decode(b), encoding: 'utf-16le' };
    if (b[0] === 0xFE && b[1] === 0xFF) return { text: new TextDecoder('utf-16be').decode(b), encoding: 'utf-16be' };
    // UTF-16 thiếu BOM: byte 0 chỉ nằm một phía (chẵn hoặc lẻ) và rất nhiều. Còn lại, có byte điều khiển thì không phải tệp chữ.
    const head = b.subarray(0, 4096), zero = [0, 0];
    head.forEach((x, i) => { if (x === 0) zero[i % 2] += 1; });
    for (const [enc, many, few] of [['utf-16le', zero[1], zero[0]], ['utf-16be', zero[0], zero[1]]]) {
      if (!many || many < head.length * 0.2 || few > head.length * 0.02) continue;
      const text = new TextDecoder(enc).decode(b);
      if (!CONTROL.test(text)) return { text, encoding: enc };
    }
    if (head.some((x) => x < 9 || (x > 13 && x < 32 && x !== 27))) throw new Error('đây không phải tệp chữ (có thể là ảnh, hoặc tệp Excel .xlsx đổi đuôi). Trong Excel, chọn Lưu thành rồi lưu kiểu "CSV UTF-8"');
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(b), encoding: 'utf-8' }; } catch { /* không phải UTF-8 */ }
    return { text: new TextDecoder('windows-1258').decode(b).normalize('NFC'), encoding: 'windows-1258' };
  }
  /** Đọc tệp chữ → { text, encoding }. */
  function readTextFile(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => { try { resolve(decodeText(new Uint8Array(r.result))); } catch (e) { reject(e); } };
      r.onerror = () => reject(r.error);
      r.readAsArrayBuffer(file);
    });
  }
  const readFileAsText = (file) => readTextFile(file).then((r) => r.text);

  // ---------- Liên kết ----------
  /**
   * Đường dẫn an toàn để đặt vào href: http(s), mailto, #neo, đường dẫn tương đối (tai-lieu/de.pdf#page=4).
   * Mọi thứ khác (javascript:, data:, C:\…, file:///…) thành '#'. Dùng chung cho Markdown và liên kết người học gõ.
   */
  function safeUrl(url) {
    const u = String(url ?? '').trim();
    // Trình duyệt bỏ tab, xuống dòng giữa URL và coi "\" là "/": "/\evil.com", "/<tab>/evil.com" thành //evil.com (trang khác)
    const bare = u.replace(/[\t\n\r]/g, '').replace(/\\/g, '/');
    if (/^(https?:|mailto:|#|\.{0,2}\/|[\p{L}\p{N}_-][\p{L}\p{N}_ .-]*\/|[\p{L}\p{N}_-][\p{L}\p{N}_ .-]*\.[a-z0-9]{2,5}([?#].*)?$)/iu.test(u)
      && !/^(javascript|data|vbscript):/i.test(u) && !/^\/\//.test(bare)) return u;
    return '#';
  }

  // Đuôi tệp hay gặp: "de.pdf" là tệp cạnh index.html, còn "youtube.com/…" là trang web
  const FILE_EXT = /\.(pdf|docx?|xlsx?|pptx?|txt|md|csv|html?|mp3|m4a|aac|wav|ogg|opus|webm|mp4|jpe?g|png|gif|webp|svg|zip)([?#].*)?$/i;

  /**
   * Chuẩn hoá liên kết người học gõ: thêm https:// cho tên miền gõ thiếu (www.youtube.com/…),
   * từ chối đường dẫn tuyệt đối trên máy và giao thức nguy hiểm.
   * Trả về { ok: true, url } hoặc { ok: false, reason } (câu tiếng Việt để hiện cho người học).
   */
  function normalizeLink(input) {
    let u = String(input ?? '').trim();
    if (!u) return { ok: false, reason: 'Hãy nhập đường dẫn.' };
    if (/^[a-z]:[\\/]|^\\\\|^file:/i.test(u)) {
      return { ok: false, reason: 'Đường dẫn trên máy (C:\\…, file://) không mở được từ ứng dụng. Chép tệp vào thư mục tai-lieu/ rồi dùng đường dẫn tương đối, vd. tai-lieu/buoi-5/de.pdf.' };
    }
    const firstSegment = u.split(/[/?#]/)[0];
    if (!/^[a-z][\w+.-]*:/i.test(u) && /^[\w-]+(\.[\w-]+)+(:\d+)?$/.test(firstSegment) && !FILE_EXT.test(firstSegment) && !u.startsWith('.')) {
      u = `https://${u}`;
    }
    if (safeUrl(u) === '#') return { ok: false, reason: 'Chỉ nhận liên kết https://…, mailto: hoặc đường dẫn tương đối tới tệp trong thư mục dự án.' };
    return { ok: true, url: u };
  }

  // ---------- Tệp âm thanh, video, ảnh của nội dung lớp ----------
  const MEDIA_EXT = {
    audio: /\.(mp3|m4a|aac|ogg|oga|opus|wav|webm|flac)$/i,
    video: /\.(mp4|webm|mkv|mov|m4v)$/i,
    image: /\.(jpe?g|png|webp|gif)$/i,
  };
  /**
   * Đường dẫn tệp âm thanh, video hoặc ảnh do nội dung lớp ghi (vocab.audio, vocab.image, dictations[].media.path):
   * tương đối từ index.html, nằm trong tai-lieu/, không có "..", đúng đuôi tệp. Sai thì trả về '' (không phát, không hiện).
   * opts.examples: nhận cả tệp giữ chỗ của bài mẫu trong content/examples/ (như audio của câu hỏi ở bài mẫu nghe).
   */
  function mediaPath(p, kind = 'image', { examples = false } = {}) {
    const s = String(p ?? '').trim();
    if (!(examples ? /^(tai-lieu|content\/examples)\/[^?#\\:]+$/ : /^tai-lieu\/[^?#\\:]+$/).test(s)) return '';
    if (s.split('/').some((x) => !x || x === '.' || x === '..')) return '';
    return (MEDIA_EXT[kind] || MEDIA_EXT.image).test(s) ? s : '';
  }

  TA.util = {
    DOW_SHORT, DOW_LONG,
    toISO, todayISO, parseISO, isISODate, addDays, diffDays, startOfWeek, monthMatrix,
    dow, dowShort, dowLong, fmtDate, fmtDateTime, monthLabel, relativeDay, greeting,
    fmtNum, pct, fmtPct, clamp, fmtBytes, fmtInterval,
    uid, groupBy, sortBy, shuffle, sum, debounce, fold, download, decodeText, readTextFile, readFileAsText,
    safeUrl, normalizeLink, mediaPath, MEDIA_EXT,
  };
})(window.TA);
