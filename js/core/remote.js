/**
 * Chế độ máy chủ: ứng dụng mở qua http://127.0.0.1:<cổng>/ (Nhip.cmd → tools/server.mjs) thì dữ liệu học nằm trong
 * SQLite (du-lieu/nhip.db) thay cho localStorage. Mở index.html bằng nhấp đúp (file://) thì tệp này không làm gì.
 *
 * Chỉ gửi bản ghi đã đổi, không gửi cả khối: mỗi lần TA.store.update, hàm sửa nhận một Proxy của trạng thái; mọi phép
 * gán, xoá ở bất kỳ độ sâu nào đánh dấu bản ghi gốc (sessions | vocab | exercises | dictations + id), push vào reviewLog thành
 * "append", daily[ngày] và các khoá khác (settings, contentSync…) thành "put". Khi lưu (debounce 350 ms của store) chỉ
 * các bản ghi đã đánh dấu được gửi: POST /api/tx, một giao dịch SQLite. Đo trên máy này: chấm một thẻ chặn giao diện
 * dưới 1 ms và không tăng theo số buổi (docs/ADR-003-nhip-v2.md, quyết định 3).
 * Lưới an toàn: khi rảnh, định kỳ so dấu vân tay từng bản ghi với lần gửi trước; bản ghi đổi mà không qua update
 * (lỡ sửa ngoài update) vẫn được gửi.
 * Tab khác hoặc máy chủ đổi dữ liệu → SSE "change" → nạp lại /api/state (còn thao tác chờ gửi thì nạp ngay sau khi gửi
 * xong). data/content.js đổi → SSE "content".
 * Gửi lỗi (máy chủ báo lỗi, quá cỡ, mất kết nối, mất cookie): thao tác được giữ trong trang và trong hộp thư đi
 * (localStorage, MỖI CỬA SỔ MỘT KHOÁ 'nhip-toeic:outbox:<mã cửa sổ>': nhiều cửa sổ cùng mở thì không ghi đè nhau; khoá cũ không
 * có đuôi vẫn được đọc), tự gửi lại sau 2 s, 4 s… tối đa 30 s, khi có mạng lại, và khi mở trang lần sau. Mở trang lần sau
 * gộp các hộp theo giờ ghi: phần sửa ở bản ghi khác nhau gửi đủ, cùng bản ghi khác ô thì gộp ô, cùng một ô thì giữ bản sau
 * và cất bản kia ('nhip-toeic:outbox-bo-qua') kèm lời báo.
 */
(function (TA) {
  'use strict';

  const doc = typeof document !== 'undefined' ? document : null;
  const enabled = !!(doc && doc.querySelector && doc.querySelector('meta[name="nhip-server"]'));
  const COLLS = ['sessions', 'vocab', 'exercises', 'dictations', 'notes']; // cùng danh sách với COLLS của tools/lib/db.mjs
  const isIndex = (k) => typeof k === 'string' && k !== '' && k.charCodeAt(0) >= 48 && k.charCodeAt(0) <= 57 && String(k >>> 0) === k;

  /** FNV-1a 32 bit: dấu vân tay rẻ của chuỗi JSON một bản ghi. */
  function fnv(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  }

  /** Bộ theo dõi thay đổi (dùng cả trong test, không cần trình duyệt). */
  function makeTracker() {
    const toTarget = new WeakMap(), toProxy = new WeakMap();
    let dirty = new Map(), dels = new Map(), appended = [], logReplaced = false;
    let rootTarget = null, rootProxy = null;
    // bases: bản ghi trước lần sửa đầu tiên chưa gửi (JSON). Đi kèm thao tác put qua flush để hộp thư đi gộp được phần sửa
    // của cửa sổ khác thay vì bỏ cả bản ghi (remote.js replayBox).
    let bases = new Map();
    const key = (coll, id) => `${coll}\u0001${id}`;
    const snap = (coll, id, target) => {
      if (id == null) return;
      const k = key(coll, id);
      if (dirty.has(k) || bases.has(k)) return;
      // target không có (bản ghi mới của cửa sổ này): ghi 'null' để biết đó là bản ghi mới, khác với bản ghi không rõ gốc
      try { bases.set(k, target && typeof target === 'object' ? JSON.stringify(target) : 'null'); } catch { /* bỏ qua */ }
    };
    const mark = (coll, id, target) => {
      if (id == null) return;
      const k = key(coll, id);
      dels.delete(k);
      dirty.set(k, { coll, id, target });
    };
    const unwrap = (v, depth = 0) => {
      if (!v || typeof v !== 'object') return v;
      const t = toTarget.get(v);
      if (t) return t;
      if (depth > 8) return v;
      if (Array.isArray(v)) {
        for (let i = 0; i < v.length; i++) { const x = v[i]; if (x && typeof x === 'object') { const u = unwrap(x, depth + 1); if (u !== x) v[i] = u; } }
      } else {
        const proto = Object.getPrototypeOf(v);
        if (proto === Object.prototype || proto === null) for (const k of Object.keys(v)) { const x = v[k]; if (x && typeof x === 'object') { const u = unwrap(x, depth + 1); if (u !== x) v[k] = u; } }
      }
      return v;
    };
    function cache(target, handler) {
      let p = toProxy.get(target);
      if (p) return p;
      p = new Proxy(target, handler);
      toTarget.set(p, target); toProxy.set(target, p);
      return p;
    }
    // Đối tượng thuộc một bản ghi: mọi phép ghi đánh dấu bản ghi đó
    function deep(target, onChange, before) {
      return cache(target, {
        get(t, k) { const v = t[k]; return v && typeof v === 'object' && !(v instanceof Date) ? deep(v, onChange, before) : v; },
        set(t, k, v) { if (before) before(); t[k] = unwrap(v); onChange(); return true; },
        deleteProperty(t, k) { if (before) before(); delete t[k]; onChange(); return true; },
      });
    }
    function coll(name, arr) {
      return cache(arr, {
        get(t, k) {
          const v = t[k];
          if (v && typeof v === 'object' && isIndex(k)) return deep(v, () => mark(name, v.id, v), () => snap(name, v.id, v));
          return v;
        },
        set(t, k, v) {
          if (isIndex(k)) {
            const old = t[k];
            v = unwrap(v);
            if (old && old !== v) snap(name, old.id, old);
            // splice, unshift dịch chỗ các bản ghi đứng sau: ghi gốc của chúng trước khi mark, không thì phần sửa sau đó bị coi là
            // "không rõ gốc" và bị bỏ khi gộp. Không có trong danh sách: bản ghi mới (gốc 'null'), kể cả khi chèn vào đầu.
            if (v && typeof v === 'object' && old !== v) snap(name, v.id, t.find((x) => x && x.id === v.id) || null);
            t[k] = v;
            if (old && old !== v && old.id != null && !t.some((x) => x && x.id === old.id)) dels.set(key(name, old.id), { coll: name, id: old.id });
            if (v && typeof v === 'object') mark(name, v.id, v);
            return true;
          }
          if (k === 'length' && v < t.length) {
            for (let i = v; i < t.length; i++) { const x = t[i]; if (x && x.id != null) dels.set(key(name, x.id), { coll: name, id: x.id }); }
          }
          t[k] = v;
          return true;
        },
        deleteProperty(t, k) {
          const x = t[k];
          delete t[k];
          if (isIndex(k) && x && x.id != null && !t.some((y) => y && y.id === x.id)) dels.set(key(name, x.id), { coll: name, id: x.id });
          return true;
        },
      });
    }
    function log(arr) {
      return cache(arr, {
        get(t, k) { return t[k]; },
        set(t, k, v) {
          // push: chỉ số mới ≥ độ dài → lượt ôn mới; splice bỏ lượt cũ vượt giới hạn thì không gửi (máy chủ vẫn giữ)
          if (isIndex(k) && Number(k) >= t.length) appended.push(unwrap(v));
          t[k] = v;
          return true;
        },
        deleteProperty(t, k) { delete t[k]; return true; },
      });
    }
    function daily(obj) {
      return cache(obj, {
        get(t, k) { const v = t[k]; return v && typeof v === 'object' ? deep(v, () => mark('daily', k, v), () => snap('daily', k, v)) : v; },
        set(t, k, v) { snap('daily', k, t[k]); v = unwrap(v); t[k] = v; mark('daily', k, v); return true; },
        deleteProperty(t, k) { delete t[k]; dirty.delete(key('daily', k)); dels.set(key('daily', k), { coll: 'daily', id: k }); return true; },
      });
    }
    function reassign(name, oldArr, newArr) {
      const keep = new Set(newArr.filter((x) => x && x.id != null).map((x) => x.id));
      const had = new Set();
      for (const x of oldArr) {
        if (!x || x.id == null) continue;
        had.add(x.id);
        if (!keep.has(x.id)) { dirty.delete(key(name, x.id)); dels.set(key(name, x.id), { coll: name, id: x.id }); }
      }
      for (const x of newArr) if (x && x.id != null && !had.has(x.id)) mark(name, x.id, x);
    }
    return {
      root(state) {
        if (rootTarget === state && rootProxy) return rootProxy;
        rootTarget = state;
        rootProxy = new Proxy(state, {
          get(t, k) {
            const v = t[k];
            if (COLLS.includes(k)) return Array.isArray(v) ? coll(k, v) : v;
            if (k === 'reviewLog') return Array.isArray(v) ? log(v) : v;
            if (k === 'daily') return v && typeof v === 'object' ? daily(v) : v;
            if (v && typeof v === 'object') return deep(v, () => mark('meta', k, null), () => snap('meta', k, v));
            return v;
          },
          set(t, k, v) {
            v = unwrap(v);
            if (COLLS.includes(k)) reassign(k, t[k] || [], v || []);
            else if (k === 'reviewLog') logReplaced = true;
            else if (k === 'daily') {
              for (const d of Object.keys(t.daily || {})) if (!v || !(d in v)) { dirty.delete(key('daily', d)); dels.set(key('daily', d), { coll: 'daily', id: d }); }
              for (const d of Object.keys(v || {})) mark('daily', d, v[d]);
            }
            else { snap('meta', k, t[k]); mark('meta', k, null); }
            t[k] = v;
            return true;
          },
        });
        return rootProxy;
      },
      /** Đánh dấu một bản ghi (lưới an toàn phát hiện đổi ngoài update). */
      mark,
      pending: () => dirty.size + dels.size + appended.length + (logReplaced ? 1 : 0),
      reset() { dirty = new Map(); dels = new Map(); appended = []; logReplaced = false; rootTarget = null; rootProxy = null; bases = new Map(); },
      /** Thao tác cần gửi cho các thay đổi từ lần trước; xoá danh sách chờ. */
      flush(state) {
        const ops = [];
        // base: JSON của bản ghi trước lần sửa (không liệt kê được nên không đi lên máy chủ; chỉ để hộp thư đi gộp)
        const withBase = (op, k) => { if (bases.has(k)) Object.defineProperty(op, 'base', { value: bases.get(k), enumerable: false, writable: true, configurable: true }); return op; };
        for (const [, d] of dels) ops.push({ op: 'del', coll: d.coll, id: d.id });
        for (const [k, d] of dirty) {
          if (d.coll === 'meta') { if (d.id !== 'reviewLog') ops.push(withBase({ op: 'put', coll: 'meta', id: d.id, value: state[d.id] ?? null }, k)); }
          else if (d.coll === 'daily') { if (state.daily && state.daily[d.id]) ops.push(withBase({ op: 'put', coll: 'daily', id: d.id, value: state.daily[d.id] }, k)); }
          else if (state[d.coll] && state[d.coll].some((x) => x && x.id === d.id)) ops.push(withBase({ op: 'put', coll: d.coll, id: d.id, value: unwrap(d.target) }, k));
        }
        if (logReplaced) ops.push({ op: 'setLog', coll: 'reviewLog', values: state.reviewLog.slice() });
        else if (appended.length) ops.push({ op: 'append', coll: 'reviewLog', values: appended });
        if (ops.length) ops.push({ op: 'put', coll: 'meta', id: 'meta', value: state.meta }); // store.update ghi meta.updatedAt ngoài hàm sửa
        dirty = new Map(); dels = new Map(); appended = []; logReplaced = false; bases = new Map();
        return ops;
      },
    };
  }

  let reauthInFlight = null;
  /** Cookie nhip_token_<cổng> mất (xoá cookie, một Nhịp khác trên máy ghi đè): xin lại từ chính trang của máy chủ (single-flight). */
  function reauth() {
    if (!enabled) return Promise.resolve(false);
    if (reauthInFlight) return reauthInFlight;
    reauthInFlight = fetch('/', { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' })
      .then((r) => !!(r && r.ok), () => false)
      .finally(() => { reauthInFlight = null; });
    return reauthInFlight;
  }

  const api = {
    makeTracker, fnv, enabled, reauth,
    /** Mã phiên của tab: SSE bỏ qua thay đổi do chính tab này gửi. */
    client: `tab-${Math.random().toString(36).slice(2, 10)}`,
  };
  TA.remote = api;
  if (!enabled) return;

  const tracker = makeTracker();
  const H = { 'Content-Type': 'application/json', 'X-Nhip': '1' };
  // Hộp thư đi: thao tác chưa được máy chủ nhận (lỗi, mất kết nối, rời trang lúc đang gửi) cất ở đây để lần mở trang sau
  // gửi lại. Gửi lại không nhân đôi: put/del ghi đè theo id, lượt ôn có khoá UNIQUE (t, thẻ, điểm) ở tools/lib/db.mjs.
  const OUTBOX = 'nhip-toeic:outbox';
  const SKIPPED = `${OUTBOX}-bo-qua`;          // phần không gửi được, cất lại để khôi phục
  const OWN_BOX = `${OUTBOX}:${api.client}`;   // mỗi cửa sổ một khoá: ghi hay xoá hộp của mình không động tới hộp cửa sổ khác
  let rev = 0, lastChars = 0, chain = Promise.resolve(), unacked = [], offline = false, queuedFull = 0;
  let started = false;   // sau ready(): SSE mới được nạp lại trạng thái
  let stale = false;     // có thay đổi của nơi khác chưa nạp (bỏ qua lúc còn thao tác chờ gửi)
  let resync = false;    // trạng thái trong trang thiếu thao tác gửi muộn từ hộp thư đi: nạp lại sau khi gửi xong
  let stashed = false, outboxBaseRev = null, retryTimer = null, retryN = 0, sends = 0;
  let boxed = false;     // cửa sổ này đã ghi hộp của mình và chưa xoá
  let taken = false;     // hộp đó không còn: cửa sổ mở sau đã gửi hộ (hoặc dữ liệu trang bị xoá) → gộp, không gửi đè
  const seen = new Map(); // coll\u0001id → dấu vân tay lần gửi/nạp gần nhất (lưới an toàn)

  /** Lỗi HTTP kèm lời cho người học theo đúng nguyên nhân; detail: thông báo lỗi máy chủ trả về (nếu có). */
  function httpError(r, what, detail = '', write = false) {
    const e = new Error(`${what}: HTTP ${r.status}${detail ? ` (${detail})` : ''}`);
    e.status = r.status;
    const why = detail ? ` (máy chủ báo: ${detail})` : '';
    e.userMessage = r.status === 401
      ? 'Trang này mất mã kết nối với máy chủ Nhịp (cookie bị xoá, hoặc một Nhịp khác vừa mở trên máy). Thay đổi chưa lưu đã được cất trong trình duyệt và tự gửi lại sau khi bạn tải lại trang (F5).'
      : r.status === 413 ? 'Thay đổi quá lớn nên máy chủ Nhịp không nhận. Hãy xuất sao lưu ngay.'
        : r.status >= 500 && write ? `Nhịp vẫn đang chạy nhưng không ghi được dữ liệu${why}. Thường do tệp du-lieu/nhip.db đang ở chế độ chỉ đọc, bị chương trình khác khoá, hoặc ổ đĩa đầy. Thay đổi đang chờ được giữ lại và tự gửi lại; lỗi kéo dài thì hãy xuất sao lưu.`
          : r.status >= 500 ? `Máy chủ Nhịp gặp lỗi${why}. Thử lại sau ít phút; lỗi kéo dài thì hãy xuất sao lưu.`
            : `Máy chủ Nhịp không nhận yêu cầu (HTTP ${r.status})${why}. Hãy xuất sao lưu ngay.`;
    return e;
  }
  async function errorDetail(r) {
    try { const j = await r.json(); return j && typeof j.error === 'string' ? j.error.slice(0, 160) : ''; } catch { return ''; }
  }
  /**
   * Nhập sao lưu, xoá dữ liệu là việc một lần, không được cất để tự gửi lại: lời báo lỗi nói đúng như vậy (không hứa "tự gửi khi
   * kết nối lại" như lúc lưu thay đổi thường), kèm việc cần làm; dữ liệu hiện tại còn nguyên.
   */
  function bulkError(err, verb) {
    if (!err || typeof err !== 'object') return err;
    const again = verb === 'nhập' ? 'nhập lại' : 'xoá lại';
    const st = err.status;
    const why = !st ? `Nhịp đang tắt. Mở lại Nhịp rồi ${again}`
      : st === 401 ? `trang này mất mã kết nối với máy chủ Nhịp. Tải lại trang (F5) rồi ${again}`
        : st === 413 ? 'dữ liệu quá lớn nên máy chủ Nhịp không nhận'
          : `máy chủ Nhịp gặp lỗi. Thử ${again} sau ít phút`;
    err.userMessage = `Chưa ${verb} được vì ${why}; dữ liệu hiện tại còn nguyên.`;
    return err;
  }
  async function post(url, body, retried = false) {
    const text = JSON.stringify(body);
    let r;
    try {
      r = await fetch(url, { method: 'POST', headers: H, body: text, credentials: 'same-origin', keepalive: text.length < 60000 });
    } catch (err) {
      offline = true;
      const e = new Error(`mất kết nối: ${err.message}`);
      e.userMessage = 'Mất kết nối với máy chủ Nhịp (Nhịp đã tắt?). Bấm biểu tượng Nhịp TOEIC để mở lại; thay đổi đang chờ đã được cất trong trình duyệt và tự gửi khi kết nối lại.';
      throw e;
    }
    if (r.status === 401 && !retried && await reauth()) return post(url, body, true);
    if (!r.ok) throw httpError(r, url, await errorDetail(r), true);
    offline = false;
    return r.json();
  }
  const fingerprint = (coll, rec) => { try { seen.set(`${coll}\u0001${rec.id}`, fnv(JSON.stringify(rec))); } catch { /* bỏ qua */ } };

  async function fetchState() {
    const r = await fetch('/api/state', { headers: { 'X-Nhip': '1' }, cache: 'no-store', credentials: 'same-origin' });
    if (!r.ok) throw httpError(r, 'tải dữ liệu');
    const text = await r.text();
    return { rev: Number(r.headers.get('X-Rev')) || 0, chars: text.length, data: JSON.parse(text) };
  }

  const main = {
    name: 'server', key: 'nhip-toeic:data',
    async load() {
      await replayOutbox();
      const s = await fetchState();
      rev = s.rev;
      lastChars = s.chars;
      return s.data && s.data.empty ? null : s.data;
    },
    /** Sau init: CSDL trống, hoặc vừa nâng schema/chuẩn hoá khác bản đã lưu → ghi cả khối một lần. */
    async ready(state, { loaded } = {}) {
      TA.store.setTracker(tracker);
      if (!loaded || loaded.version !== state.version) await main.replaceAll(state);
      started = true;
      startScrub();
      if (unacked.length) scheduleRetry();
    },
    save(state) {
      const p = chain.then(() => saveNow(state));
      chain = p.catch(() => {});
      return p;
    },
    /** Rời trang hoặc ẩn tab (store.js): cất thao tác chưa được máy chủ nhận vào hộp thư đi trước khi trang đóng. */
    stash(state) {
      if (tracker.pending()) unacked = unacked.concat(tracker.flush(state));
      if (unacked.length) writeOutbox();
    },
    replaceAll(state) {
      queuedFull += 1;
      const p = chain.then(async () => {
        const j = await post('/api/import', { client: api.client, data: state }).catch((e) => { throw bulkError(e, 'nhập'); });
        tracker.reset();
        unacked = [];
        dropOutbox(true);
        rev = j.rev;
        stale = false;
        resync = false;
        seen.clear();
      }).finally(() => { queuedFull -= 1; });
      chain = p.catch(() => {});
      return p;
    },
    /**
     * Cài đặt → Xoá dữ liệu: máy chủ xoá dữ liệu học, tệp đính kèm, và tuỳ chọn bài Nói & Viết (sw), bản sao lưu (backups)
     * trong một yêu cầu (POST /api/reset); books: sách Từ điển Hình ảnh đã nhập; content: bài học, bộ đề đã thêm. Trả về phản hồi của máy chủ: { removed, safetyBackup, notRemoved }.
     */
    resetAll(state, { sw = false, backups = false, books = false, content = false } = {}) {
      queuedFull += 1;
      const p = chain.then(async () => {
        const j = await post('/api/reset', { client: api.client, data: state, sw: !!sw, backups: !!backups, books: !!books, content: !!content }).catch((e) => { throw bulkError(e, 'xoá'); });
        tracker.reset();
        unacked = [];
        dropOutbox(true);
        rev = j.rev;
        stale = false;
        resync = false;
        seen.clear();
        return j;
      }).finally(() => { queuedFull -= 1; });
      chain = p.catch(() => {});
      return p;
    },
    bytes() { return lastChars * 2; },
    async clear() {},
  };

  /** Bản ghi như lúc chưa sửa (lấy ở lần sửa đầu của mỗi bản ghi), để gộp được phần sửa của cửa sổ khác. */
  function basesOf(ops) {
    const bases = {};
    for (const o of ops) if (o && o.op === 'put' && typeof o.base === 'string') { const k = `${o.coll}\u0001${o.id}`; if (!(k in bases)) bases[k] = o.base; }
    return bases;
  }
  /** Hộp cửa sổ này đã ghi nay không còn: cửa sổ mở sau đã đọc, gửi hộ rồi xoá khoá. */
  function boxGone() {
    if (!boxed) return false;
    try { return localStorage.getItem(OWN_BOX) === null; } catch { return false; }
  }
  function writeOutbox() {
    if (boxGone()) taken = true;   // ghi lại hộp thì khoá lại có mặt: nhớ lấy trước
    const baseRev = Number.isFinite(outboxBaseRev) && rev === 0 ? outboxBaseRev : rev;
    const box = { at: new Date().toISOString(), baseRev, ops: unacked };
    const put = (v) => { try { localStorage.setItem(OWN_BOX, JSON.stringify(v)); return true; } catch { return false; } };
    // Bộ nhớ trình duyệt gần đầy: thà cất không kèm bản gốc (gộp kém chính xác hơn) còn hơn không cất; đầy hẳn thì vẫn giữ trong trang
    if (put({ ...box, bases: basesOf(unacked) }) || put(box)) { stashed = true; boxed = true; }
  }
  /** Cất phần không gửi được, nối vào phần đã cất trước đó (bản trước không bị đè); đầy bộ nhớ thì ưu tiên phần mới. */
  function keepSkipped({ ops = [], trung = [], ...info }) {
    let old = null;
    try { old = JSON.parse(localStorage.getItem(SKIPPED) || 'null'); } catch { old = null; }
    const join = (a, b) => {
      const list = Array.isArray(a) ? a.slice() : [];
      const had = new Set(list.map((x) => JSON.stringify(x)));
      for (const x of b) if (!had.has(JSON.stringify(x))) list.push(x);
      return list.slice(-200);
    };
    const at = new Date().toISOString();
    const put = (v) => { try { localStorage.setItem(SKIPPED, JSON.stringify(v)); return true; } catch { return false; } };
    const prev = isPlain(old) ? old : {};
    return put({ ...prev, ...info, at, ops: join(prev.ops, ops), trung: join(prev.trung, trung) }) || put({ ...info, at, ops, trung });
  }
  /** Xoá hộp thư đi của cửa sổ này; all: xoá cả của cửa sổ khác (nhập sao lưu, xoá dữ liệu thay hết CSDL). */
  function dropOutbox(all = false) {
    stashed = false;
    boxed = false;
    taken = false;
    outboxBaseRev = null;
    try {
      localStorage.removeItem(OWN_BOX);
      if (all) for (const k of boxKeys()) localStorage.removeItem(k);
    } catch { /* bỏ qua */ }
  }
  /** Khoá hộp thư đi: khoá cũ không đuôi và khoá của từng cửa sổ (không kể hộp bản ghi bị bỏ qua). */
  function boxKeys() {
    const out = [OUTBOX];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (typeof k === 'string' && k.startsWith(`${OUTBOX}:`)) out.push(k);
      }
    } catch { /* bỏ qua */ }
    return out;
  }
  async function fetchHealth(retried = false) {
    let r;
    try {
      r = await fetch('/api/health', { headers: { 'X-Nhip': '1' }, cache: 'no-store', credentials: 'same-origin' });
    } catch (err) {
      offline = true;
      const e = new Error(`mất kết nối: ${err.message}`);
      e.userMessage = 'Mất kết nối với máy chủ Nhịp (Nhịp đã tắt?). Bấm biểu tượng Nhịp TOEIC để mở lại; thay đổi đang chờ đã được cất trong trình duyệt và tự gửi khi kết nối lại.';
      throw e;
    }
    if (r.status === 401 && !retried && await reauth()) return fetchHealth(true);
    if (!r.ok) return null;
    try { return await r.json(); } catch { return null; }
  }
  /** Các bản ghi trong hộp thư mà máy chủ chưa có đúng như vậy; một bản ghi nhiều lần sửa thì chỉ xét lần cuối. */
  function notApplied(ops, s) {
    const j = (v) => JSON.stringify(v);
    const lastOf = new Map(ops.map((o) => [`${o.coll}\u0001${o.id}`, o]));
    const find = (o) => (o.coll === 'daily' ? (s.daily || {})[o.id] : o.coll === 'meta' ? s[o.id] : (s[o.coll] || []).find((x) => x && x.id === o.id));
    const log = new Set((s.reviewLog || []).map(j));
    return ops.filter((o) => {
      if (o.coll === 'reviewLog') return !(o.values || []).every((r) => log.has(j(r)));
      if (lastOf.get(`${o.coll}\u0001${o.id}`) !== o || (o.coll === 'meta' && o.id === 'meta')) return false;   // meta.meta: chỉ là giờ cập nhật
      return o.op === 'del' ? find(o) !== undefined : j(find(o)) !== j(o.value);
    });
  }

  // ---------- Gộp phần sửa của nhiều cửa sổ (hộp thư đi) ----------
  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /**
   * Gộp ba chiều một giá trị: base = lúc chưa ai sửa, a = phần sửa của hộp thư đi, b = dữ liệu đang có trên máy chủ. Ô chỉ một bên
   * đổi thì lấy bên đó; đối tượng thì gộp từng ô con; cả hai cùng đổi một ô khác nhau thì giữ b (không đè dữ liệu đã có) và ghi
   * ô đó vào conflicts (lost: phần của hộp thư đi bị thay).
   */
  function merge3(base, a, b, where, conflicts) {
    if (same(a, b)) return b;
    if (same(b, base)) return a;
    if (same(a, base)) return b;
    if (isPlain(a) && isPlain(b)) {
      const bs = isPlain(base) ? base : {};
      const out = {};
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (k === 'updatedAt' && typeof a[k] === 'string' && typeof b[k] === 'string') { out[k] = a[k] > b[k] ? a[k] : b[k]; continue; }
        const v = merge3(bs[k], a[k], b[k], where.concat(k), conflicts);
        if (v !== undefined) out[k] = v;
      }
      return out;
    }
    conflicts.push({ path: where.join('.'), kept: b, lost: a });
    return b;
  }
  /** Các hộp thư đi đang có (cũ không đuôi + từng cửa sổ), cũ nhất trước. */
  function readBoxes() {
    const out = [];
    for (const key of boxKeys()) {
      if (key === OWN_BOX) continue;
      let box = null;
      try { box = JSON.parse(localStorage.getItem(key) || 'null'); } catch { box = null; }
      if (box && Array.isArray(box.ops) && box.ops.length) out.push({ key, box });
    }
    return out.sort((x, y) => String(x.box.at || '').localeCompare(String(y.box.at || '')));
  }

  /** Mở trang: gửi trước thao tác lần trước chưa lưu được (mỗi cửa sổ cũ một hộp), kiểm rev máy chủ để không đè dữ liệu mới hơn. Lỗi mạng thì giữ lại, gửi sau. */
  let replayed = false;
  async function replayOutbox() {
    if (replayed) return;
    replayed = true;
    const boxes = readBoxes();
    if (!boxes.length) return;
    stashed = true;
    const ctx = { applied: 0, conflicts: [], skipped: 0 };
    for (let i = 0; i < boxes.length; i++) {
      const { key, box } = boxes[i];
      const baseRev = typeof box.baseRev === 'number' && Number.isFinite(box.baseRev) ? box.baseRev : 0;
      const r = await replayBox(box, baseRev, ctx);
      if (r.failed) {
        // Lỗi mạng: giữ phần chưa gửi của hộp này và mọi hộp sau, gộp vào hộp của cửa sổ này (gửi lại sau); hộp cũ xoá khỏi khoá của nó
        outboxBaseRev = Math.min(...[baseRev, ...boxes.slice(i + 1).map((x) => (typeof x.box.baseRev === 'number' ? x.box.baseRev : 0))]);
        unacked = r.retryOps.concat(...boxes.slice(i + 1).map((x) => x.box.ops), unacked);
        resync = true;
        writeOutbox();
        for (const x of boxes.slice(i)) try { localStorage.removeItem(x.key); } catch { /* bỏ qua */ }
        break;
      }
      try { localStorage.removeItem(key); } catch { /* bỏ qua */ }
    }
    reportConflicts(ctx);
  }

  function reportConflicts(ctx) {
    const { conflicts, skipped } = ctx;
    if (!conflicts.length && !skipped) return;
    // Không bỏ lặng lẽ: cất phần bị thay (khôi phục được) và báo người học
    if (conflicts.length) keepSkipped({ trung: conflicts });
    const n = new Set(conflicts.map((c) => `${c.coll}:${c.id}`)).size + skipped;
    const msg = conflicts.length
      ? `Lúc mất kết nối, ${n} mục được sửa ở hai nơi, cùng một chỗ. Nhịp giữ bản đã có trên máy chủ; phần sửa kia đã được cất lại. Bạn kiểm tra các mục vừa sửa nhé.`
      : `Có ${n} thay đổi ở lần mở trước chưa kịp lưu. Dữ liệu đã được sửa mới hơn ở cửa sổ khác nên Nhịp giữ bản mới hơn; bạn kiểm tra lại phần vừa sửa nhé.`;
    setTimeout(() => { try { TA.ui && TA.ui.toast && TA.ui.toast(msg, { type: 'info', timeout: 12000 }); } catch { /* chưa có giao diện */ } }, 0);
  }

  /**
   * Gửi một hộp thư đi. Trả { failed, retryOps }; ctx.applied: số thao tác các hộp trước đã gửi (làm rev tăng, không phải do người khác).
   * Máy chủ chưa ai đổi: gửi nguyên. Đã có thay đổi khác (cửa sổ khác, hộp trước): xét từng bản ghi, nếu hộp có ghi bản ghi gốc (bases)
   * thì gộp ô khác nhau, ô cùng đổi thì giữ bản trên máy chủ và cất phần của hộp; không có bản gốc thì như cũ: giữ bản mới hơn, cất, báo.
   */
  async function replayBox(box, baseRev0, ctx) {
    const baseRev = baseRev0 + ctx.applied;
    let retryOps = box.ops;   // lỗi mạng thì thử lại đúng các thao tác này (máy chủ mới hơn: chỉ phần an toàn)
    const bases = box.bases && typeof box.bases === 'object' ? box.bases : {};
    const send = async (ops, rev0) => { if (ops.length) { await post('/api/tx', { client: api.client, baseRev: rev0, ops }); ctx.applied += ops.length; } };
    try {
      const health = await fetchHealth();
      const serverRev = health && typeof health.rev === 'number' && Number.isFinite(health.rev) ? health.rev : null;
      if (ctx.strict && serverRev == null) throw new Error('chưa đọc được trạng thái máy chủ');   // không gửi mù
      if (serverRev != null && !health.empty && (serverRev > baseRev || ctx.applied)) {   // hộp trước đã gửi: bản ghi có thể đã đổi
        const now = (await fetchState()).data;
        // Trang đóng khi yêu cầu lưu đang bay: máy chủ đã nhận nhưng trang không kịp biết. Mỗi thao tác tăng rev đúng 1, nên
        // rev tăng đúng bằng phần đầu của hộp thư và phần đó đã nằm trong dữ liệu nghĩa là không ai khác ghi xen: gửi nốt phần sau.
        const n = serverRev - baseRev;
        if (!ctx.applied && n <= box.ops.length && !notApplied(box.ops.slice(0, n), now).length) {
          retryOps = box.ops.slice(n);
          await send(retryOps, serverRev);
          return { failed: false };
        }
        // Máy chủ đã có bản ghi mới hơn từ phiên/tab khác: không phát lại put/del/setLog đè mù. Xét từng bản ghi (lần sửa cuối).
        const lastOf = new Map(box.ops.map((o) => [`${o.coll}\u0001${o.id}`, o]));
        const find = (o) => (o.coll === 'daily' ? (now.daily || {})[o.id] : o.coll === 'meta' ? now[o.id] : (now[o.coll] || []).find((x) => x && x.id === o.id));
        const out = [], unsaved = [];
        for (const o of box.ops) {
          if (!o) continue;
          if (o.op === 'append' && o.coll === 'reviewLog') { out.push(o); continue; }
          if (o.op !== 'put' || lastOf.get(`${o.coll}\u0001${o.id}`) !== o || (o.coll === 'meta' && o.id === 'meta')) continue;
          const cur = find(o);
          if (same(cur, o.value)) continue;
          const k = `${o.coll}\u0001${o.id}`;
          let before; try { before = typeof bases[k] === 'string' ? JSON.parse(bases[k]) : undefined; } catch { before = undefined; }
          if (before === undefined || before === null) {            // không rõ gốc, hoặc bản ghi mới của hộp
            if (before === null && cur === undefined) out.push(o); else unsaved.push(o);
            continue;
          }
          if (cur === undefined) { unsaved.push(o); continue; }     // đã bị xoá ở nơi khác
          if (same(cur, before)) { out.push(o); continue; }         // máy chủ chưa ai sửa bản ghi này
          const lost = [];
          const value = merge3(before, o.value, cur, [`${o.coll}:${o.id}`], lost);
          if (!same(value, cur)) out.push({ ...o, value });
          for (const c of lost) ctx.conflicts.push({ coll: o.coll, id: o.id, ...c });
        }
        // Xoá (del) khi máy chủ đã có thay đổi khác: không rõ bản ghi có được sửa ở nơi khác không nên không xoá; còn bản ghi thì cất lại
        for (const o of box.ops) if (o && o.op === 'del' && lastOf.get(`${o.coll}\u0001${o.id}`) === o && find(o) !== undefined) unsaved.push(o);
        if (unsaved.length) {
          ctx.skipped += unsaved.length;
          keepSkipped({ baseRev, serverRev, ops: unsaved });
        }
        retryOps = out;
        await send(out, serverRev);
        console.warn('[nhip] hộp thư đi cũ gộp vào dữ liệu mới hơn trên máy chủ', { baseRev, serverRev, sent: out.length, skipped: unsaved.length });
        return { failed: false };
      }
      await send(box.ops, baseRev);
      return { failed: false };
    } catch (err) {
      if (err && err.status === 409) {
        console.warn('[nhip] máy chủ từ chối hộp thư đi cũ (409), giữ dữ liệu mới hơn trên máy chủ', err);
        return { failed: false };
      }
      console.warn('[nhip] chưa gửi lại được thay đổi lần trước, sẽ thử lại', err);
      return { failed: true, retryOps, err };
    }
  }

  /**
   * Hộp của cửa sổ này đã bị lấy đi trong lúc nó còn mở: phần chờ gửi có thể đã nằm trên máy chủ và đã được sửa tiếp ở cửa sổ kia. Gửi
   * nguyên thì đè lên bản mới hơn, nên gộp như lúc mở trang (replayBox), rồi nạp lại trạng thái.
   */
  async function sendMerged() {
    const batch = unacked.slice();
    const ctx = { applied: 0, conflicts: [], skipped: 0, strict: true };
    const r = await replayBox({ ops: batch, bases: basesOf(batch) }, rev, ctx);
    if (r.failed) throw r.err;
    const done = new Set(batch);
    unacked = unacked.filter((o) => !done.has(o));
    taken = false;
    sends += 1;
    resync = true;
    reportConflicts(ctx);
  }

  async function saveNow(state) {
    const fresh = tracker.flush(state);
    if (fresh.length) unacked = unacked.concat(fresh);
    if (!unacked.length) return;
    if (boxGone()) taken = true;
    try {
      if (taken) await sendMerged(); else await send(unacked.slice());
    } catch (err) {
      // Giữ thao tác (trong trang và trong trình duyệt), thử lại sau 2 s, 4 s, 8 s… tối đa 30 s
      writeOutbox();
      scheduleRetry();
      err.retry = true;
      throw err;
    }
    retryN = 0;
    clearTimeout(retryTimer);
    retryTimer = null;
    if (!unacked.length) dropOutbox();
    if ((stale || resync) && !queuedFull) catchUp();
  }

  async function send(ops) {
    const base = rev;
    let j;
    try {
      j = await post('/api/tx', { client: api.client, baseRev: base, ops });
    } catch (err) {
      // Quá cỡ một yêu cầu: gửi từng nửa (mỗi thao tác độc lập, thứ tự giữ nguyên)
      if (err.status === 413 && ops.length > 1) {
        const mid = Math.ceil(ops.length / 2);
        await send(ops.slice(0, mid));
        await send(ops.slice(mid));
        return;
      }
      throw err;
    }
    // Mỗi thao tác tăng rev đúng 1: tăng hơn nghĩa là tab khác (hoặc trợ lý AI) vừa ghi xen giữa → nạp lại sau khi gửi xong
    if (Number(j.rev) !== base + ops.length) stale = true;
    rev = Number(j.rev) || rev;
    sends += 1;
    const sent = new Set(ops);
    unacked = unacked.filter((o) => !sent.has(o));
    for (const o of ops) if (o.op === 'put' && COLLS.includes(o.coll) && o.value) fingerprint(o.coll, o.value);
  }

  function scheduleRetry() {
    if (retryTimer) return;
    const ms = Math.min(30000, 2000 * 2 ** Math.min(retryN, 4));
    retryN += 1;
    retryTimer = setTimeout(retryNow, ms);
  }
  function retryNow() {
    clearTimeout(retryTimer);
    retryTimer = null;
    if (halted) return;
    if (unacked.length || tracker.pending()) TA.store.saveNow();
  }

  /** Nạp lại trạng thái của máy chủ khi không còn thao tác nào chờ gửi; còn thì để lần gửi xong sau nạp. */
  let catching = false, again = false;
  async function catchUp() {
    if (catching) { again = true; return; }
    if (tracker.pending() || unacked.length) { stale = true; return; }
    catching = true;
    stale = false;
    const sends0 = sends;
    try {
      const s = await fetchState();
      // Trong lúc tải: người học sửa tiếp, hoặc chính tab này vừa gửi → bản vừa tải có thể thiếu thay đổi đó, nạp lại sau
      if (tracker.pending() || unacked.length) { stale = true; return; }
      if (sends !== sends0) { again = true; return; }
      if (!s.data || s.data.empty) return;
      rev = s.rev;
      lastChars = s.chars;
      resync = false;
      TA.store.adopt(s.data, 'external');
      seen.clear();
    } catch {
      stale = true; // thử lại khi có sự kiện tiếp theo hoặc sau lần gửi kế
    } finally {
      catching = false;
      if (again) { again = false; catchUp(); }
    }
  }

  // ---------- Lưới an toàn: so dấu vân tay từng bản ghi khi rảnh ----------
  let scrubTimer = null;
  function startScrub() {
    const idle = (fn) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 50));
    function pass(first) {
      const state = TA.store.get();
      const todo = [];
      for (const c of COLLS) for (const rec of state[c] || []) if (rec && rec.id != null) todo.push([c, rec]);
      let i = 0, found = 0;
      const t0 = Date.now();
      (function step() {
        const end = Math.min(i + 150, todo.length);
        // Có thay đổi hợp lệ đang chờ gửi (debounce 350 ms của store) hoặc đang bay: dấu vân tay `seen` chưa kịp cập nhật nên
        // so lúc này sẽ báo nhầm "đổi ngoài update". Bỏ qua phần này; lần quét sau (cách ≥ 60 s) so tiếp.
        const busy = !first && (tracker.pending() > 0 || unacked.length > 0);
        for (; i < end; i++) {
          if (busy) continue;
          const [c, rec] = todo[i];
          const k = `${c}\u0001${rec.id}`;
          let h;
          try { h = fnv(JSON.stringify(rec)); } catch { continue; }
          if (!first && seen.has(k) && seen.get(k) !== h) { tracker.mark(c, rec.id, rec); found++; }
          if (first || !seen.has(k)) seen.set(k, h);
          else if (seen.get(k) !== h) seen.set(k, h);
        }
        if (i < todo.length) { idle(step); return; }
        if (found) { console.warn(`[nhip] ${found} bản ghi đổi ngoài store.update: đã gửi bổ sung`); TA.store.update(() => {}, { quiet: true, reason: 'scrub' }); }
        // Lần sau: cách tối thiểu 60 s, lâu hơn khi dữ liệu lớn (≈ 30 lần thời gian quét)
        scrubTimer = setTimeout(() => idle(() => pass(false)), Math.max(60000, (Date.now() - t0) * 30));
      })();
    }
    clearTimeout(scrubTimer);
    scrubTimer = setTimeout(() => idle(() => pass(true)), 3000);
  }

  // ---------- SSE: tab khác đổi dữ liệu, nội dung lớp đổi ----------
  let sse = null, halted = false;
  /**
   * Máy chủ vừa tắt có chủ ý ("Thoát Nhịp"): đóng SSE, không tự nối lại, không báo "mất kết nối" hay lỗi lưu (js/features/thoat.js).
   * Thao tác chưa gửi vẫn được cất vào hộp thư đi khi trang đóng, gửi lại lần mở sau.
   */
  api.halt = () => {
    halted = true;
    clearTimeout(retryTimer);
    retryTimer = null;
    if (sse) { try { sse.close(); } catch { /* bỏ qua */ } sse = null; }
  };
  function connect() {
    if (typeof EventSource !== 'function' || halted) return;
    const es = new EventSource('/api/events');
    sse = es;
    // Tab khác (hoặc trợ lý AI) vừa ghi. Còn thao tác chưa gửi thì catchUp đánh dấu và nạp lại ngay sau lần gửi kế
    // (bản ghi sau thắng), không bỏ sót thay đổi của nơi khác.
    const onRemote = (e) => {
      let d = {};
      try { d = JSON.parse(e.data); } catch { return undefined; }
      if (!started || d.client === api.client || !(Number(d.rev) > rev)) return undefined;
      return catchUp();
    };
    es.addEventListener('change', onRemote);
    es.addEventListener('hello', onRemote); // kết nối lại sau khi đứt: máy chủ báo rev hiện tại, đã tiến thì nạp lại
    es.addEventListener('content', () => TA.bus.emit('content:changed', { via: 'server' }));
    // "Thoát Nhịp" ở một cửa sổ nào đó: mọi cửa sổ hiện tiến trình, rồi màn "Nhịp đã tắt"
    for (const ev of ['exiting', 'exit-failed', 'bye']) {
      es.addEventListener(ev, (e) => {
        let d = {};
        try { d = JSON.parse(e.data); } catch { /* bỏ qua */ }
        if (ev === 'bye') api.halt();
        TA.bus && TA.bus.emit('server:exit', { phase: ev, ...d });
      });
    }
    es.onerror = () => {
      if (halted) return;
      if (!offline) {
        offline = true;
        TA.bus && TA.bus.emit('sync:state', { state: 'offline' });
      }
      // Trình duyệt bỏ hẳn kết nối (readyState CLOSED, vd. 401 khi mất cookie) thì xin lại cookie rồi tự mở lại,
      // để còn nhận thay đổi và biết lúc có mạng lại
      if (es.readyState === 2) {
        try { es.close(); } catch { /* bỏ qua */ }
        setTimeout(() => { reauth().then(connect, connect); }, 5000);
      }
    };
    es.onopen = () => {
      if (offline) {
        offline = false;
        TA.bus && TA.bus.emit('sync:state', { state: 'online' });
      }
      if (unacked.length || tracker.pending()) retryNow();
    };
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('online', retryNow);
  if (doc && typeof doc.addEventListener === 'function') doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible' && unacked.length) retryNow(); });

  // ---------- Tệp đính kèm trên máy chủ (du-lieu/tep/) ----------
  const VIEWABLE = TA.storage.VIEWABLE;
  const files = {
    async available() { return true; },
    async put(file) {
      const meta = { id: TA.util.uid('file'), name: file.name || 'tep-dinh-kem', type: file.type || 'application/octet-stream', size: file.size || 0, addedAt: new Date().toISOString() };
      await files.restore(meta, file);
      return meta;
    },
    /**
     * Ghi tệp với siêu dữ liệu có sẵn (khôi phục sao lưu, và put). Tệp lớn hơn một khúc (TA.upload.CHUNK, 16 MB) đi qua
     * TA.upload.send: chia khúc, tiếp tục được sau khi đứt mạng, có trần cỡ rõ ràng; tệp nhỏ giữ một yêu cầu PUT.
     * Blob dựng từ dữ liệu không có .name nên tên và kiểu truyền qua tuỳ chọn.
     */
    async restore(meta, blob) {
      const name = meta.name || 'tep';
      const type = meta.type || blob.type || 'application/octet-stream';
      if (TA.upload && TA.upload.available() && blob.size > TA.upload.CHUNK) {
        await TA.upload.send(blob, { target: 'files', id: meta.id, addedAt: meta.addedAt, name, type });
        return;
      }
      const r = await fetch(`/api/files/${encodeURIComponent(meta.id)}`, {
        method: 'PUT', body: blob, credentials: 'same-origin',
        headers: { 'X-Nhip': '1', 'Content-Type': type, 'X-File-Name': encodeURIComponent(name), 'X-Added-At': meta.addedAt || '' },
      });
      if (!r.ok) throw httpError(r, 'lưu tệp');
    },
    async get(id) {
      const r = await fetch(`/api/files/${encodeURIComponent(id)}`, { credentials: 'same-origin' });
      if (!r.ok) return null;
      const blob = await r.blob();
      let name = id;
      const cd = r.headers.get('Content-Disposition') || '';
      const m = cd.match(/filename\*=UTF-8''([^;]+)/);
      if (m) { try { name = decodeURIComponent(m[1]); } catch { /* giữ id */ } }
      return { id, name, type: blob.type, size: blob.size, blob };
    },
    async remove(id) { await fetch(`/api/files/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { 'X-Nhip': '1' }, credentials: 'same-origin' }); },
    /** Danh sách tệp chỉ gồm siêu dữ liệu { id, name, type, size, addedAt } (GET /api/files), không tải blob nào. */
    async list() {
      const r = await fetch('/api/files', { credentials: 'same-origin' });
      if (!r.ok) throw httpError(r, 'liệt kê tệp');
      return (await r.json()).map((m) => ({ id: m.id, name: m.name, type: m.type, size: m.size, addedAt: m.addedAt }));
    },
    /** Tải TỪNG blob về (tệp lớn, video làm trang treo): chỉ cần biết có tệp nào, cỡ bao nhiêu thì dùng list(). */
    async all() {
      const r = await fetch('/api/files', { credentials: 'same-origin' });
      if (!r.ok) return [];
      const list = await r.json();
      const out = [];
      for (const m of list) { const f = await files.get(m.id); if (f) out.push({ ...m, blob: f.blob }); }
      return out;
    },
    async clear() { await fetch('/api/files', { method: 'DELETE', headers: { 'X-Nhip': '1' }, credentials: 'same-origin' }); },
    async open(id) {
      const rec = await files.get(id);
      if (!rec) throw new Error('Không tìm thấy tệp');
      if (!VIEWABLE.test(rec.blob.type || '')) { TA.util.download(rec.name, rec.blob); return; }
      const url = URL.createObjectURL(rec.blob);
      const w = window.open(url, '_blank');
      if (w) { try { w.opener = null; } catch { /* bỏ qua */ } } else TA.util.download(rec.name, rec.blob);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    },
    async objectURL(id) { const rec = await files.get(id); return rec ? URL.createObjectURL(rec.blob) : null; },
  };

  TA.storage.main = main;
  TA.storage.files = files;
  TA.storage.mode = 'server';
  connect();
})(window.TA);
