/**
 * Lớp lưu trữ.
 *
 * TA.storage.main  — adapter cho dữ liệu JSON chính. Giao diện async:
 *                    load() → object|null, save(obj), bytes(), clear()
 *                    Mặc định: localStorage. Muốn đổi (IndexedDB, đồng bộ…) chỉ cần
 *                    thay đối tượng này bằng adapter cùng giao diện.
 * TA.storage.files — kho tệp đính kèm (PDF, ảnh, audio) trong IndexedDB.
 */
(function (TA) {
  'use strict';

  const KEY = 'nhip-toeic:data';

  const localAdapter = {
    name: 'localStorage',
    async load() {
      const raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    },
    async save(data) {
      localStorage.setItem(KEY, JSON.stringify(data));
    },
    bytes() {
      const raw = localStorage.getItem(KEY) || '';
      return raw.length * 2; // UTF-16
    },
    async clear() { localStorage.removeItem(KEY); },
    key: KEY,
  };

  // ---------- IndexedDB cho tệp ----------
  const DB_NAME = 'nhip-toeic-files';
  const STORE = 'files';
  // Loại tệp "trơ" (không chạy mã) được mở thẳng trong tab mới
  const VIEWABLE = /^(application\/pdf|image\/(png|jpeg|gif|webp|avif|bmp)|audio\/[\w.+-]+|video\/[\w.+-]+|text\/plain)(;|$)/i;
  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('Trình duyệt không hỗ trợ IndexedDB'));
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => { dbPromise = null; });
    return dbPromise;
  }

  function tx(mode, fn) {
    return openDB().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const store = t.objectStore(STORE);
      let result;
      Promise.resolve(fn(store)).then((r) => { result = r; });
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }
  const reqP = (req) => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  const files = {
    async available() {
      try { await openDB(); return true; } catch { return false; }
    },
    /** Lưu File/Blob, trả về metadata để gắn vào bản ghi. */
    async put(file) {
      const meta = {
        id: TA.util.uid('file'),
        name: file.name || 'tep-dinh-kem',
        type: file.type || 'application/octet-stream',
        size: file.size || 0,
        addedAt: new Date().toISOString(),
      };
      await tx('readwrite', (s) => reqP(s.put({ ...meta, blob: file })));
      return meta;
    },
    /** Ghi lại tệp với metadata có sẵn (dùng khi khôi phục sao lưu). */
    async restore(meta, blob) {
      await tx('readwrite', (s) => reqP(s.put({ ...meta, blob })));
    },
    async get(id) {
      const rec = await tx('readonly', (s) => reqP(s.get(id)));
      return rec || null;
    },
    async remove(id) {
      await tx('readwrite', (s) => reqP(s.delete(id)));
    },
    /** Mọi bản ghi kèm blob. Chỉ cần biết có tệp nào, cỡ bao nhiêu thì dùng list(). */
    async all() {
      return tx('readonly', (s) => reqP(s.getAll()));
    },
    /**
     * Danh sách tệp CHỈ GỒM siêu dữ liệu { id, name, type, size, addedAt }, không blob (duyệt bằng con trỏ, không giữ blob nào):
     * để biết có những tệp nào, cỡ bao nhiêu trước khi quyết định đọc tệp nào (xuất sao lưu bỏ qua tệp lớn, video).
     */
    async list() {
      return tx('readonly', (s) => new Promise((resolve, reject) => {
        const out = [];
        const req = s.openCursor();
        req.onsuccess = () => {
          const c = req.result;
          if (!c) { resolve(out); return; }
          const v = c.value || {};
          const b = v.blob || null;
          out.push({ id: v.id, name: v.name || 'tep-dinh-kem', type: v.type || (b && b.type) || 'application/octet-stream', size: Number.isFinite(v.size) ? v.size : (b && b.size) || 0, addedAt: v.addedAt || '' });
          c.continue();
        };
        req.onerror = () => reject(req.error);
      }));
    },
    async clear() {
      await tx('readwrite', (s) => reqP(s.clear()));
    },
    /**
     * Mở tệp trong tab mới (PDF/ảnh/audio/video/txt xem trực tiếp được).
     * Loại khác (SVG, HTML, không rõ loại…) có thể chứa mã chạy cùng nguồn với ứng dụng → tải về.
     */
    async open(id) {
      const rec = await files.get(id);
      if (!rec) throw new Error('Không tìm thấy tệp');
      if (!VIEWABLE.test(rec.blob.type || '')) { TA.util.download(rec.name, rec.blob); return; }
      const url = URL.createObjectURL(rec.blob);
      // Không dùng 'noopener': khi đó window.open luôn trả null và tệp bị tải về thêm một bản
      const w = window.open(url, '_blank');
      if (w) { try { w.opener = null; } catch { /* bỏ qua */ } } else TA.util.download(rec.name, rec.blob); // bị chặn popup
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    },
    async objectURL(id) {
      const rec = await files.get(id);
      return rec ? URL.createObjectURL(rec.blob) : null;
    },
  };

  // ---------- Dung lượng và lưu lâu dài (StorageManager) ----------
  const manager = () => (typeof navigator !== 'undefined' && navigator.storage) || null;

  /**
   * Dung lượng trang đang dùng (localStorage + IndexedDB…) và hạn mức trình duyệt cấp: { usage, quota }.
   * null khi trình duyệt không hỗ trợ (vd. một số trình duyệt khi mở bằng file://).
   */
  async function estimate() {
    const s = manager();
    if (!s || typeof s.estimate !== 'function') return null;
    try {
      const { usage, quota } = await s.estimate();
      return Number.isFinite(usage) ? { usage, quota: Number.isFinite(quota) ? quota : null } : null;
    } catch { return null; }
  }

  /**
   * "Lưu lâu dài": trình duyệt không tự xoá dữ liệu của trang khi máy thiếu dung lượng.
   * ask = true thì xin nếu chưa có (Chrome, Edge tự quyết không hỏi; Firefox hiện hộp hỏi người dùng).
   * Trả về 'granted' | 'denied' | 'unsupported'.
   */
  async function persistence({ ask = false } = {}) {
    const s = manager();
    if (!s || typeof s.persisted !== 'function') return 'unsupported';
    try {
      if (await s.persisted()) return 'granted';
      if (!ask || typeof s.persist !== 'function') return 'denied';
      return (await s.persist()) ? 'granted' : 'denied';
    } catch { return 'unsupported'; }
  }

  TA.storage = { main: localAdapter, files, estimate, persistence, VIEWABLE };
})(window.TA);
