/**
 * Chế độ máy chủ (http://127.0.0.1:<cổng>/): đồng bộ SQLite theo bản ghi qua Proxy tracker và POST /api/tx.
 * Lỗi gửi thì giữ trong outbox theo từng cửa sổ (localStorage) và 3-way merge khi kết nối lại; SSE báo thay đổi từ nơi khác.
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
    let dirty = new Map(), dels = new Map(), appended = [], unlogged = [], logReplaced = false;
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
        // Bỏ lượt ôn cuối ở máy chủ (hoàn tác lượt chấm)
        deleteProperty(t, k) {
          const x = t[k];
          delete t[k];
          if (isIndex(k) && x && typeof x === 'object' && !t.includes(x)) {
            if (appended.includes(x)) appended = appended.filter((y) => y !== x);
            else unlogged.push(x);
          }
          return true;
        },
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
      pending: () => dirty.size + dels.size + appended.length + unlogged.length + (logReplaced ? 1 : 0),
      reset() { dirty = new Map(); dels = new Map(); appended = []; unlogged = []; logReplaced = false; rootTarget = null; rootProxy = null; bases = new Map(); },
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
        for (const r of unlogged) ops.push({ op: 'del', coll: 'reviewLog', id: `${r.t}|${r.c}` });
        if (ops.length) ops.push({ op: 'put', coll: 'meta', id: 'meta', value: state.meta }); // store.update ghi meta.updatedAt ngoài hàm sửa
        dirty = new Map(); dels = new Map(); appended = []; unlogged = []; logReplaced = false; bases = new Map();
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
  // rev mà dữ liệu trong trang đã phản ánh đủ: đứng yên khi cửa sổ khác ghi xen mà trang chưa nạp (rev thì vẫn tiến)
  let freshRev = 0;
  let rejected = false;  // máy chủ vừa trả 409: chắc chắn chưa ghi gì của gói đang chờ
  const CONFLICT = 'knownWords-conflict'; // KNOWN_CONFLICT của tools/lib/db.mjs
  const CONFLICT_TRIES = 4;               // gộp lại tối đa bấy nhiêu lần trong một lượt gửi, quá thì lùi dần như lỗi khác
  const isKnown = (o) => !!o && o.coll === 'meta' && o.id === 'knownWords';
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
    e.userMessage = r.status === 409
      ? 'Một cửa sổ khác đang ghi liên tục nên chưa lưu được. Thay đổi đang chờ được giữ lại và tự gửi lại.'
      : r.status === 401
      ? 'Trang này mất mã kết nối với máy chủ Nhịp (cookie bị xoá, hoặc một Nhịp khác vừa mở trên máy). Thay đổi chưa lưu đã được cất trong trình duyệt và tự gửi lại sau khi bạn tải lại trang (F5).'
      : r.status === 413 ? 'Thay đổi quá lớn nên máy chủ Nhịp không nhận. Hãy xuất sao lưu ngay.'
        : r.status >= 500 && write ? `Nhịp vẫn đang chạy nhưng không ghi được dữ liệu${why}. Thường do tệp du-lieu/nhip.db đang ở chế độ chỉ đọc, bị chương trình khác khoá, hoặc ổ đĩa đầy. Thay đổi đang chờ được giữ lại và tự gửi lại; lỗi kéo dài thì hãy xuất sao lưu.`
          : r.status >= 500 ? `Máy chủ Nhịp gặp lỗi${why}. Thử lại sau ít phút; lỗi kéo dài thì hãy xuất sao lưu.`
            : `Máy chủ Nhịp không nhận yêu cầu (HTTP ${r.status})${why}. Hãy xuất sao lưu ngay.`;
    return e;
  }
  async function errorBody(r) {
    try { const j = await r.json(); return j && typeof j === 'object' ? j : {}; } catch { return {}; }
  }
  const errorText = (j) => (typeof j.error === 'string' ? j.error.slice(0, 160) : '');
  /** Lỗi cho thao tác một lần (nhập/xoá): không hứa tự gửi lại khi kết nối lại. */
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
    if (!r.ok) {
      const body = await errorBody(r);
      throw Object.assign(httpError(r, url, errorText(body), true), { code: body.code });
    }
    offline = false;
    return r.json();
  }
  const fingerprint = (coll, rec) => { try { seen.set(`${coll}\u0001${rec.id}`, fnv(JSON.stringify(rec))); } catch { /* bỏ qua */ } };

  async function fetchState(retried = false) {
    let r;
    try {
      r = await fetch('/api/state', { headers: { 'X-Nhip': '1' }, cache: 'no-store', credentials: 'same-origin' });
    } catch (err) {
      offline = true;
      const e = new Error(`mất kết nối: ${err.message}`);
      e.userMessage = 'Mất kết nối với máy chủ Nhịp (Nhịp đã tắt?). Bấm biểu tượng Nhịp TOEIC để mở lại rồi tải lại trang (F5); dữ liệu trên máy chủ không bị ghi đè.';
      throw e;
    }
    if (r.status === 401 && !retried && await reauth()) return fetchState(true);
    if (!r.ok) throw httpError(r, 'tải dữ liệu');
    offline = false;
    const text = await r.text();
    return { rev: Number(r.headers.get('X-Rev')) || 0, chars: text.length, data: JSON.parse(text) };
  }

  const main = {
    name: 'server', key: 'nhip-toeic:data',
    async load() {
      await replayOutbox();
      const s = await fetchState();
      rev = freshRev = s.rev;
      lastChars = s.chars;
      return s.data && s.data.empty ? null : s.data;
    },
    /** Không ghi đè CSDL khi tải lỗi; chỉ replaceAll khi CSDL trống hoặc nâng schema từ dữ liệu thật. */
    async ready(state, { loaded, loadFailed, error } = {}) {
      if (loadFailed) {
        const e = error || new Error('Không tải được dữ liệu từ máy chủ Nhịp.');
        if (!e.userMessage) e.userMessage = 'Không tải được dữ liệu từ máy chủ Nhịp. Dữ liệu trên máy chủ không bị ghi đè; hãy kiểm tra kết nối rồi tải lại trang (F5).';
        TA.bus && TA.bus.emit('sync:state', { state: 'offline' });
        throw e;
      }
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
        rev = freshRev = j.rev;
        stale = false;
        resync = false;
        seen.clear();
      }).finally(() => { queuedFull -= 1; });
      chain = p.catch(() => {});
      return p;
    },
    /** Cài đặt → Xoá dữ liệu qua POST /api/reset; trả { removed, safetyBackup, notRemoved }. */
    resetAll(state, { sw = false, backups = false, books = false, content = false } = {}) {
      queuedFull += 1;
      const p = chain.then(async () => {
        const j = await post('/api/reset', { client: api.client, data: state, sw: !!sw, backups: !!backups, books: !!books, content: !!content }).catch((e) => { throw bulkError(e, 'xoá'); });
        tracker.reset();
        unacked = [];
        dropOutbox(true);
        rev = freshRev = j.rev;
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
  /** Gắn lại base JSON (không liệt kê được) từ hộp thư đi lên các op put để giữ 3-way merge khi thử lại. */
  function attachBases(ops, bases) {
    if (!bases || typeof bases !== 'object') return ops;
    for (const o of ops) {
      if (o && o.op === 'put' && typeof o.base !== 'string') {
        const k = `${o.coll}\u0001${o.id}`;
        if (typeof bases[k] === 'string') Object.defineProperty(o, 'base', { value: bases[k], enumerable: false, writable: true, configurable: true });
      }
    }
    return ops;
  }
  function boxGone() {
    if (!boxed) return false;
    try { return localStorage.getItem(OWN_BOX) === null; } catch { return false; }
  }
  function writeOutbox() {
    if (boxGone()) taken = true;
    const baseRev = Number.isFinite(outboxBaseRev) ? outboxBaseRev : freshRev;
    const box = { at: new Date().toISOString(), baseRev, ops: unacked };
    const put = (v) => { try { localStorage.setItem(OWN_BOX, JSON.stringify(v)); return true; } catch { return false; } };
    // Bộ nhớ trình duyệt gần đầy: thà cất không kèm bản gốc còn hơn mất phần sửa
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
  /** Gộp 3 chiều: ô cùng đổi thì giữ b (dữ liệu máy chủ) và ghi vào conflicts. */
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
    await replayBoxes(readBoxes());
  }
  async function replayBoxes(boxes) {
    if (!boxes.length) return;
    stashed = true;
    const ctx = { applied: 0, conflicts: [], skipped: 0 };
    for (let i = 0; i < boxes.length; i++) {
      const { key, box } = boxes[i];
      const baseRev = typeof box.baseRev === 'number' && Number.isFinite(box.baseRev) ? box.baseRev : 0;
      const r = await replayBox(box, baseRev, ctx);
      if (r.failed) {
        outboxBaseRev = Math.min(...[baseRev, ...boxes.slice(i + 1).map((x) => (typeof x.box.baseRev === 'number' ? x.box.baseRev : 0))]);
        attachBases(r.retryOps, box.bases);
        const rest = boxes.slice(i + 1).map((x) => attachBases(x.box.ops, x.box.bases));
        unacked = r.retryOps.concat(...rest, unacked);
        taken = true;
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
    const { conflicts, skipped, rejected: online } = ctx;
    if (!conflicts.length && !skipped) return;
    // Không bỏ lặng lẽ: cất phần bị thay (khôi phục được) và báo người học
    if (conflicts.length) keepSkipped({ trung: conflicts });
    const n = new Set(conflicts.map((c) => `${c.coll}:${c.id}`)).size + skipped;
    const msg = conflicts.length
      ? `${online ? 'Hai cửa sổ cùng sửa:' : 'Lúc mất kết nối,'} ${n} mục được sửa ở hai nơi, cùng một chỗ. Nhịp giữ bản đã có trên máy chủ; phần sửa kia đã được cất lại. Bạn kiểm tra các mục vừa sửa nhé.`
      : `Có ${n} thay đổi ${online ? 'ở cửa sổ này' : 'ở lần mở trước'} chưa kịp lưu. Dữ liệu đã được sửa mới hơn ở cửa sổ khác nên Nhịp giữ bản mới hơn; bạn kiểm tra lại phần vừa sửa nhé.`;
    setTimeout(() => { try { TA.ui && TA.ui.toast && TA.ui.toast(msg, { type: 'info', timeout: 12000 }); } catch { /* chưa có giao diện */ } }, 0);
  }

  /** Gửi lại một hộp thư đi; nếu máy chủ đã tiến rev thì gộp từng bản ghi theo bases, xung đột giữ bản máy chủ. */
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
        if (!ctx.applied && !ctx.rejected && n <= box.ops.length && !notApplied(box.ops.slice(0, n), now).length) {
          retryOps = box.ops.slice(n);
          await send(retryOps, serverRev);
          return { failed: false };
        }
        // Máy chủ đã tiến rev: gộp từng bản ghi (lần sửa cuối), giữ setLog (lọc theo thẻ còn sống) và append.
        const lastOf = new Map(box.ops.filter((o) => o && o.coll !== 'reviewLog').map((o) => [`${o.coll}\u0001${o.id}`, o]));
        const find = (o) => (o.coll === 'daily' ? (now.daily || {})[o.id] : o.coll === 'meta' ? now[o.id] : (now[o.coll] || []).find((x) => x && x.id === o.id));
        const out = [], unsaved = [], appends = [];
        let lastSetLog = null;
        for (const o of box.ops) {
          if (!o) continue;
          if ((o.op === 'append' || o.op === 'del') && o.coll === 'reviewLog') { appends.push(o); continue; }
          if (o.op === 'setLog' && o.coll === 'reviewLog') { lastSetLog = o; continue; }
          if (o.op !== 'put' || lastOf.get(`${o.coll}\u0001${o.id}`) !== o || (o.coll === 'meta' && o.id === 'meta')) continue;
          const cur = find(o);
          if (same(cur, o.value)) continue;
          const k = `${o.coll}\u0001${o.id}`;
          let before; try { before = typeof bases[k] === 'string' ? JSON.parse(bases[k]) : undefined; } catch { before = undefined; }
          if (ctx.rejected && isKnown(o) && !before) before = { words: {} };   // không rõ gốc: lấy hợp hai bên, không mất từ
          // Đang trực tuyến mà không rõ gốc: ghi như lượt gửi thường
          if (ctx.rejected && before === undefined) { out.push(o); continue; }
          if (before === undefined || before === null) {            // không rõ gốc, hoặc bản ghi mới của hộp
            if (before === null && cur === undefined) out.push(o); else unsaved.push(o);
            continue;
          }
          if (cur === undefined) { unsaved.push(o); continue; }     // đã bị xoá ở nơi khác
          if (same(cur, before)) { out.push(o); continue; }         // máy chủ chưa ai sửa bản ghi này
          const lost = [];
          const value = merge3(before, o.value, cur, [`${o.coll}:${o.id}`], lost);
          if (!same(value, cur)) out.push({ ...o, value });
          // Cả hai cửa sổ cùng đánh dấu một từ (chỉ khác ngày, nguồn) thì không có gì mất để báo
          if (!isKnown(o)) for (const c of lost) ctx.conflicts.push({ coll: o.coll, id: o.id, ...c });
        }
        if (lastSetLog) {
          const live = new Set((now.vocab || []).filter((v) => v && v.id != null).map((v) => String(v.id)));
          for (const o of out) if (o.op === 'put' && o.coll === 'vocab' && o.value && o.value.id != null) live.add(String(o.value.id));
          const values = (Array.isArray(lastSetLog.values) ? lastSetLog.values : []).filter((r) => r && r.c != null && live.has(String(r.c)));
          out.push({ op: 'setLog', coll: 'reviewLog', values });
        }
        out.push(...appends);
        // Xoá (del) khi máy chủ đã có thay đổi khác: không rõ bản ghi có được sửa ở nơi khác không nên không xoá; còn bản ghi thì
        // cất lại. Riêng gói vừa bị 409 là thao tác người học đang làm lúc trực tuyến: xoá như thường, xếp trước như flush.
        const dels = box.ops.filter((o) => o && o.op === 'del' && o.coll !== 'reviewLog' && lastOf.get(`${o.coll}\u0001${o.id}`) === o && find(o) !== undefined);
        if (ctx.rejected) out.unshift(...dels); else unsaved.push(...dels);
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
      console.warn('[nhip] chưa gửi lại được thay đổi lần trước, sẽ thử lại', err);
      return { failed: true, retryOps, err };
    }
  }

  /** Gộp phần chờ gửi qua replayBox khi hộp bị lấy đi hoặc sau lỗi mạng, rồi nạp lại trạng thái. */
  async function sendMerged() {
    const batch = unacked.slice();
    const ctx = { applied: 0, conflicts: [], skipped: 0, strict: true, rejected };
    const r = await replayBox({ ops: batch, bases: basesOf(batch) }, Number.isFinite(outboxBaseRev) ? outboxBaseRev : freshRev, ctx);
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
      await push();
    } catch (err) {
      if (!Number.isFinite(outboxBaseRev)) outboxBaseRev = freshRev;
      taken = true;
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

  /** Gửi phần chờ. Bị 409 (cửa sổ khác vừa ghi "Đã biết") thì gộp 3 chiều với dữ liệu máy chủ rồi gửi lại. */
  async function push() {
    for (let i = 0; ; i++) {
      try {
        if (taken) await sendMerged(); else await send(unacked.slice());
        rejected = false;
        return;
      } catch (err) {
        rejected = err.code === CONFLICT;
        if (!rejected || i >= CONFLICT_TRIES) throw err;
        taken = true;
      }
    }
  }

  async function send(ops) {
    const base = rev;
    let j;
    try {
      j = await post('/api/tx', { client: api.client, baseRev: ops.some(isKnown) ? freshRev : base, ops });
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
    else if (freshRev === base) freshRev = Number(j.rev);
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
      if (TA.store.adopt(s.data, 'external') !== false) freshRev = s.rev;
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
  // Trình duyệt chỉ cho 6 kết nối mỗi máy chủ: một cửa sổ (giữ EVENTS_LOCK) mở luồng sự kiện rồi chuyển cho cửa sổ khác
  const EVENTS_LOCK = 'nhip-events', TAB_LOCK = 'nhip-tab:';
  const locks = typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function' ? navigator.locks : null;
  let chan = null, linkDown = false;

  /** Một sự kiện của máy chủ, nhận thẳng hoặc do cửa sổ giữ luồng chuyển lại. */
  function onEvent(ev, d) {
    if (halted && ev !== 'bye') return undefined;
    if (ev === 'content') { TA.bus.emit('content:changed', { via: 'server' }); return undefined; }
    // Cửa sổ khác vừa ghi, hoặc vừa nối lại (hello): tải phần còn thiếu
    if (ev === 'change' || ev === 'hello') return started && d.client !== api.client && Number(d.rev) > rev ? catchUp() : undefined;
    // "Thoát Nhịp" ở một cửa sổ nào đó: mọi cửa sổ hiện tiến trình, rồi màn "Nhịp đã tắt"
    if (ev === 'bye') api.halt();
    TA.bus && TA.bus.emit('server:exit', { phase: ev, ...d });
    return undefined;
  }
  function onLink(up) {
    if (halted) return;
    if (!up) {
      if (linkDown || offline) { linkDown = true; return; }
      offline = true;
      linkDown = true;
      TA.bus && TA.bus.emit('sync:state', { state: 'offline' });
      return;
    }
    const was = linkDown || offline;
    offline = false;
    linkDown = false;
    if (was) TA.bus && TA.bus.emit('sync:state', { state: 'online' });
    if (unacked.length || tracker.pending()) retryNow();
  }
  const relay = (m) => { if (chan) try { chan.postMessage(m); } catch { /* kênh đã đóng */ } };

  let again401 = 0;
  function connect() {
    if (typeof EventSource !== 'function' || halted) return;
    const es = new EventSource('/api/events');
    sse = es;
    for (const ev of ['change', 'hello', 'content', 'exiting', 'exit-failed', 'bye']) {
      es.addEventListener(ev, (e) => {
        let d = {};
        try { d = JSON.parse(e.data); } catch { if (ev === 'change' || ev === 'hello') return undefined; }
        relay({ ev, d });
        return onEvent(ev, d);
      });
    }
    es.onerror = () => {
      if (halted) return;
      relay({ link: false });
      onLink(false);
      // Trình duyệt bỏ hẳn kết nối (readyState CLOSED, vd. 401 khi mất cookie) thì xin lại cookie rồi tự mở lại,
      // để còn nhận thay đổi và biết lúc có mạng lại
      if (es.readyState === 2) {
        try { es.close(); } catch { /* bỏ qua */ }
        clearTimeout(again401);
        again401 = setTimeout(reopen, 5000);
      }
    };
    es.onopen = () => {
      relay({ link: true });
      onLink(true);
      adoptSoon();
    };
  }
  function reopen() { clearTimeout(again401); again401 = 0; reauth().then(connect, connect); }

  /** Gửi thay thao tác còn chờ của cửa sổ đã đóng (không còn ai giữ TAB_LOCK của nó). */
  let adoptT = 0;
  function adoptSoon() {
    if (!chan || !locks) return;
    clearTimeout(adoptT);
    adoptT = setTimeout(() => { chain = chain.then(adoptOrphans).catch(() => {}); }, 1500);
  }
  async function adoptOrphans() {
    if (halted || offline || !started) return;
    const { held = [] } = await locks.query();
    const alive = new Set(held.map((l) => l.name));
    const orphans = readBoxes().filter((x) => x.key.startsWith(`${OUTBOX}:`) && !alive.has(TAB_LOCK + x.key.slice(OUTBOX.length + 1)));
    if (!orphans.length) return;
    await replayBoxes(orphans);
    resync = true;
    if (unacked.length) scheduleRetry(); else catchUp();
  }

  function listen() {
    if (!locks || typeof BroadcastChannel !== 'function') { connect(); return; }
    chan = new BroadcastChannel('nhip-events');
    chan.onmessage = (e) => {
      const m = (e && e.data) || {};
      if (m.ev) onEvent(m.ev, m.d || {});
      else if (typeof m.link === 'boolean') onLink(m.link);
      else if (sse && m.left) adoptSoon();
      else if (sse && m.kick && again401) reopen();   // cửa sổ đang xem nhắc cửa sổ ẩn nối lại ngay
    };
    locks.request(TAB_LOCK + api.client, () => new Promise(() => {})).catch(() => {});
    locks.request(EVENTS_LOCK, () => { connect(); return new Promise(() => {}); }).catch(connect);
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('pagehide', () => relay({ left: 1 }));
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('online', retryNow);
  if (doc && typeof doc.addEventListener === 'function') doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState !== 'visible') return;
    if (linkDown) relay({ kick: 1 });
    if (unacked.length) retryNow();
  });

  // ---------- Tệp đính kèm trên máy chủ (du-lieu/tep/) ----------
  const VIEWABLE = TA.storage.VIEWABLE;
  async function fileReq(url, opts, what, write = false, retried = false) {
    const r = await fetch(url, { credentials: 'same-origin', ...opts });
    if (r.status === 401 && !retried && await reauth()) return fileReq(url, opts, what, write, true);
    if (!r.ok) throw httpError(r, what, errorText(await errorBody(r)), write);
    return r;
  }
  const files = {
    async available() { return true; },
    async put(file) {
      const meta = { id: TA.util.uid('file'), name: file.name || 'tep-dinh-kem', type: file.type || 'application/octet-stream', size: file.size || 0, addedAt: new Date().toISOString() };
      await files.restore(meta, file);
      return meta;
    },
    /** Tệp > TA.upload.CHUNK (16 MB) đi qua TA.upload.send; tệp nhỏ gửi PUT một lần. */
    async restore(meta, blob) {
      const name = meta.name || 'tep';
      const type = meta.type || blob.type || 'application/octet-stream';
      if (TA.upload && TA.upload.available() && blob.size > TA.upload.CHUNK) {
        await TA.upload.send(blob, { target: 'files', id: meta.id, addedAt: meta.addedAt, name, type });
        return;
      }
      await fileReq(`/api/files/${encodeURIComponent(meta.id)}`, {
        method: 'PUT', body: blob,
        headers: { 'X-Nhip': '1', 'Content-Type': type, 'X-File-Name': encodeURIComponent(name), 'X-Added-At': meta.addedAt || '' },
      }, 'lưu tệp', true);
    },
    async get(id, retried = false) {
      const r = await fetch(`/api/files/${encodeURIComponent(id)}`, { credentials: 'same-origin' });
      if (r.status === 401 && !retried && await reauth()) return files.get(id, true);
      if (!r.ok) return null;
      const blob = await r.blob();
      let name = id;
      const cd = r.headers.get('Content-Disposition') || '';
      const m = cd.match(/filename\*=UTF-8''([^;]+)/);
      if (m) { try { name = decodeURIComponent(m[1]); } catch { /* giữ id */ } }
      return { id, name, type: blob.type, size: blob.size, blob };
    },
    async remove(id) {
      await fileReq(`/api/files/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { 'X-Nhip': '1' } }, 'xoá tệp', true);
    },
    /** Danh sách tệp chỉ gồm siêu dữ liệu, không tải blob. */
    async list() {
      const r = await fileReq('/api/files', {}, 'liệt kê tệp');
      return (await r.json()).map((m) => ({ id: m.id, name: m.name, type: m.type, size: m.size, addedAt: m.addedAt }));
    },
    /** Tải từng blob về; chỉ cần siêu dữ liệu thì dùng list(). */
    async all() {
      let r;
      try { r = await fileReq('/api/files', {}, 'liệt kê tệp'); } catch { return []; }
      const list = await r.json();
      const out = [];
      for (const m of list) { const f = await files.get(m.id); if (f) out.push({ ...m, blob: f.blob }); }
      return out;
    },
    async clear() {
      await fileReq('/api/files', { method: 'DELETE', headers: { 'X-Nhip': '1' } }, 'xoá tệp', true);
    },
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
  listen();
})(window.TA);
