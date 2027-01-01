/**
 * Bài nghe chép chính tả (`state.dictations`): thêm, sửa, xoá, ghi tiến độ và lịch ôn câu.
 * Định nghĩa bài thuộc nội dung lớp khi `contentOwned`; `overrides` và `progress` luôn thuộc người học.
 */
(function (TA) {
  'use strict';

  const U = TA.util;
  const SOURCE_KINDS = ['content', 'file', 'youtube', 'tts'];
  const MEDIA_KINDS = ['video', 'audio', 'tts'];
  const LEVELS = ['de', 'vua', 'kho'];
  const MAX_SEGMENTS = 2000;
  const MAX_TEXT = 1000;          // nội dung lớp: ≤ 400 ký tự (schema); đây chỉ là chặn dữ liệu hỏng
  const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const str = (x, max) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
  /** Số giây ≥ 0 (làm tròn mili giây), hoặc null. */
  function sec(x) {
    const n = typeof x === 'string' && x.trim() !== '' ? Number(x) : x;
    return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) / 1000 : null;
  }
  const now = () => new Date().toISOString();
  const list = (state) => {
    if (!Array.isArray(state.dictations)) state.dictations = [];
    return state.dictations;
  };

  // Tên miền của YouTube mà người học hay dán (có hoặc không có www., m., music.)
  const YT_HOST = /^(?:(?:www|m|music)\.)?youtube\.com$|^(?:www\.)?youtube-nocookie\.com$|^(?:www\.)?youtu\.be$/;
  const YT_PATH_ID = ['shorts', 'embed', 'live', 'v', 'e'];
  /**
   * Mã video YouTube (11 ký tự A–Z, a–z, 0–9, _ hoặc -) từ chữ người học dán: chính mã đó, hoặc địa chỉ youtube.com/watch?v=…,
   * youtu.be/…, /shorts/…, /embed/…, /live/…, /v/…, m.youtube.com, music.youtube.com, youtube-nocookie.com/embed/… (có hoặc
   * không có https://, kèm ?t=, &si=, #… đều được). Tên miền khác, giao thức khác (javascript:…), mã sai độ dài, ký tự lạ: ''.
   * Hàm thuần, không gọi mạng: ứng dụng (trang Tạo bài chép, YouTube nhúng) và lệnh dictation import --youtube dùng chung.
   */
  function youtubeId(input) {
    const s = String(input ?? '').trim();
    if (YOUTUBE_ID.test(s)) return s;
    if (!s || s.length > 2048) return '';
    const m = /^(?:https?:\/\/)?([^/?#\s]+)(\/[^?#\s]*)?(\?[^#\s]*)?(#\S*)?$/i.exec(s);
    if (!m) return '';
    const host = m[1].toLowerCase().replace(/\.$/, '');
    if (!YT_HOST.test(host)) return '';
    const parts = (m[2] || '').split('/').filter(Boolean);
    let id = '';
    if (/(?:^|\.)youtu\.be$/.test(host)) id = parts.length === 1 ? parts[0] : '';
    else if (parts.length === 1 && parts[0] === 'watch') id = ((/[?&]v=([^&]*)/.exec(m[3] || '') || [])[1]) || '';
    else if (parts.length === 2 && YT_PATH_ID.includes(parts[0])) id = parts[1];
    return YOUTUBE_ID.test(id) ? id : '';
  }

  /** Đuôi tệp video (.mp4 .webm .mkv .mov .m4v): bài phát bằng <video>. */
  const isVideoPath = (p) => U.MEDIA_EXT.video.test(String(p || ''));
  /** Đường dẫn tệp nghe hoặc xem hợp lệ (tai-lieu/…, hoặc tệp giữ chỗ trong content/examples/), không thì ''. */
  const mediaPathOf = (p) => U.mediaPath(p, 'video', { examples: true }) || U.mediaPath(p, 'audio', { examples: true });

  /** media đã kiểm tra: { kind, path?, fileId?, videoId? }; thiếu kind thì suy từ tệp (video, âm thanh) hoặc là 'tts'. */
  function cleanMedia(m) {
    const x = isObj(m) ? m : {};
    const out = {};
    const path = mediaPathOf(x.path);
    if (path) out.path = path;
    if (typeof x.fileId === 'string' && x.fileId && x.fileId.length <= 80 && !/^(data|blob|https?):/i.test(x.fileId)) out.fileId = x.fileId;
    if (typeof x.videoId === 'string' && YOUTUBE_ID.test(x.videoId)) out.videoId = x.videoId;
    const kind = MEDIA_KINDS.includes(x.kind) ? x.kind
      : out.videoId || (out.path && isVideoPath(out.path)) ? 'video' : out.path || out.fileId ? 'audio' : 'tts';
    return { kind, ...out };
  }

  /**
   * Câu đã kiểm tra: { i, start?, end?, text, speaker?, note?, confidence? }. Bỏ câu không có chữ, câu thiếu mốc
   * (khi timed), câu trùng i. i giữ nguyên nếu là số nguyên ≥ 0, không thì là vị trí trong danh sách.
   */
  function cleanSegments(segments, { timed = true } = {}) {
    const out = [];
    const seen = new Set();
    (Array.isArray(segments) ? segments : []).slice(0, MAX_SEGMENTS).forEach((x, pos) => {
      if (!isObj(x) || typeof x.text !== 'string' || !x.text.trim()) return;
      const i = Number.isInteger(x.i) && x.i >= 0 ? x.i : pos;
      const start = sec(x.start), end = sec(x.end);
      const hasTime = start != null && end != null && end > start;
      if (seen.has(i) || (timed && !hasTime)) return;
      seen.add(i);
      const seg = { i };
      if (hasTime) Object.assign(seg, { start, end });
      seg.text = x.text.slice(0, MAX_TEXT);
      const speaker = str(x.speaker, 20);
      if (speaker) seg.speaker = speaker;
      const note = str(x.note, 300);
      if (note) seg.note = note;
      if (typeof x.confidence === 'number' && x.confidence >= 0 && x.confidence <= 1) seg.confidence = x.confidence;
      out.push(seg);
    });
    return out;
  }

  /** focus: chỉ số i của câu có trong bài, không trùng. */
  function cleanFocus(focus, segments) {
    const ids = new Set(segments.map((s) => s.i));
    return [...new Set((Array.isArray(focus) ? focus : []).filter((n) => Number.isInteger(n) && ids.has(n)))];
  }
  const cleanTags = (tags) => [...new Set((Array.isArray(tags) ? tags : []).map((t) => str(t, 30)).filter(Boolean))].slice(0, 20);

  function sourceKind(src, media, contentKey) {
    const k = isObj(src) ? src.kind : src;
    if (SOURCE_KINDS.includes(k)) return k;
    if (contentKey) return 'content';
    return media.videoId ? 'youtube' : media.kind === 'tts' ? 'tts' : 'file';
  }

  /** summary, focus, tags, level: chỉ đổi khoá có trong data; giá trị rỗng hoặc sai thì bỏ trường. */
  function applyOptional(rec, data) {
    const set = (k, v, ok) => { if (ok) rec[k] = v; else delete rec[k]; };
    if ('summary' in data) { const v = str(data.summary, 2000); set('summary', v, !!v); }
    if ('focus' in data) { const v = cleanFocus(data.focus, rec.segments); set('focus', v, v.length > 0); }
    if ('tags' in data) { const v = cleanTags(data.tags); set('tags', v, v.length > 0); }
    if ('level' in data) set('level', data.level, LEVELS.includes(data.level));
  }

  /** Bỏ mốc sửa, tiến độ và câu trọng tâm của câu không còn trong bài (nội dung đổi số câu). */
  function pruneIndexes(rec) {
    const ids = new Set(rec.segments.map((s) => String(s.i)));
    for (const k of ['overrides', 'progress']) {
      if (!isObj(rec[k])) { rec[k] = {}; continue; }
      for (const key of Object.keys(rec[k])) if (!ids.has(key)) delete rec[k][key];
    }
    if ('focus' in rec) applyOptional(rec, { focus: rec.focus });
  }

  /** Mốc sửa đã kiểm tra (chỉ câu có trong bài). */
  function cleanOverrides(o, segments) {
    const out = {};
    for (const s of segments) {
      const x = isObj(o) ? o[s.i] : null;
      if (!isObj(x)) continue;
      const v = {};
      const start = sec(x.start), end = sec(x.end);
      if (start != null) v.start = start;
      if (end != null) v.end = end;
      if (typeof x.text === 'string' && x.text.trim() && x.text !== s.text) v.text = x.text.slice(0, MAX_TEXT);
      const a = v.start ?? s.start, b = v.end ?? s.end;
      if ((a != null && b != null && !(a < b)) || !Object.keys(v).length) continue;
      out[s.i] = v;
    }
    return out;
  }

  const count = (x) => (Number.isInteger(x) && x > 0 ? x : 0);
  const score01 = (x) => (typeof x === 'number' && x >= 0 && x <= 1 ? x : null);
  const words = (xs) => [...new Set((Array.isArray(xs) ? xs : []).map((w) => str(w, 40)).filter(Boolean))].slice(0, 30);

  /** Tiến độ đã kiểm tra (chỉ câu có trong bài). */
  function cleanProgress(p, segments) {
    const out = {};
    for (const s of segments) {
      const x = isObj(p) ? p[s.i] : null;
      if (!isObj(x)) continue;
      out[s.i] = {
        tries: count(x.tries), best: score01(x.best) ?? 0, last: score01(x.last) ?? 0, hints: count(x.hints),
        lastAt: typeof x.lastAt === 'string' ? x.lastAt : null, wrong: words(x.wrong),
      };
    }
    return out;
  }

  /** Thêm bài: data { title, sessionId, source, media, segments, summary, focus, tags, level, contentKey, contentOwned }. */
  function add(state, data = {}) {
    const t = now();
    const media = cleanMedia(data.media);
    const segments = cleanSegments(data.segments, { timed: media.kind !== 'tts' });
    const contentKey = typeof data.contentKey === 'string' && data.contentKey ? data.contentKey : '';
    const rec = {
      id: data.id || U.uid('d'),
      title: str(data.title, 200) || 'Bài chép chính tả',
      sessionId: typeof data.sessionId === 'string' && data.sessionId ? data.sessionId : null,
      ...(contentKey ? { contentKey } : {}),
      ...(data.contentOwned ? { contentOwned: true } : {}),
      source: { kind: sourceKind(data.source, media, contentKey) },
      media,
      segments,
      overrides: cleanOverrides(data.overrides, segments),
      progress: cleanProgress(data.progress, segments),
    };
    applyOptional(rec, data);
    const cluster = cleanCluster(data.cluster);
    if (cluster) rec.cluster = cluster;
    Object.assign(rec, { createdAt: t, updatedAt: t });
    list(state).push(rec);
    return rec;
  }

  const get = (state, id) => (Array.isArray(state.dictations) ? state.dictations.find((d) => d.id === id) : null) || null;

  /**
   * Sửa bài: patch có thể gồm title, sessionId, source, media, segments, summary, focus, tags, level (khoá không có thì giữ).
   * Đổi câu (segments) thì mốc sửa, tiến độ, câu trọng tâm của câu không còn bị bỏ; phần còn lại giữ nguyên.
   */
  function update(state, id, patch = {}) {
    const rec = get(state, id);
    if (!rec || !isObj(patch)) return null;
    if ('title' in patch) rec.title = str(patch.title, 200) || rec.title;
    if ('sessionId' in patch) rec.sessionId = typeof patch.sessionId === 'string' && patch.sessionId ? patch.sessionId : null;
    if ('media' in patch) rec.media = cleanMedia(patch.media);
    if ('source' in patch) rec.source = { kind: sourceKind(patch.source, rec.media, rec.contentKey) };
    if ('segments' in patch || 'media' in patch) {
      rec.segments = cleanSegments('segments' in patch ? patch.segments : rec.segments, { timed: rec.media.kind !== 'tts' });
      pruneIndexes(rec);
      if (rec.chapters && !chaptersOf(rec).length) delete rec.chapters;   // số câu đã đổi: ranh giới phần không còn đúng
    }
    applyOptional(rec, patch);
    rec.updatedAt = now();
    return rec;
  }

  /** Xoá bài; trả về bài đã xoá (hoặc null). */
  function remove(state, id) {
    const rec = get(state, id);
    if (!rec) return null;
    state.dictations = state.dictations.filter((d) => d.id !== id);
    const c = cleanCluster(rec.cluster);
    if (c) renumber(state, c.id);
    return rec;
  }

  const segOf = (rec, i) => {
    const n = Number(i);
    return rec && Number.isInteger(n) ? rec.segments.find((s) => s.i === n) || null : null;
  };

  /**
   * Ghi kết quả một lần chép câu i. result: { score: 0–1 (tỉ lệ từ đúng), hints?: số gợi ý đã dùng, wrong?: [từ sai], at?: ISO }.
   * progress[i] = { tries (+1), best (cao nhất), last (lần này), hints (cộng dồn), lastAt, wrong (từ sai của lần này) }.
   * Trả về mục tiến độ; null khi không có bài, câu i, hoặc score sai.
   */
  function setProgress(state, id, i, result = {}) {
    const rec = get(state, id);
    const seg = segOf(rec, i);
    const score = isObj(result) ? score01(result.score) : null;
    if (!seg || score == null) return null;
    if (!isObj(rec.progress)) rec.progress = {};
    const prev = isObj(rec.progress[seg.i]) ? rec.progress[seg.i] : {};
    const entry = {
      tries: count(prev.tries) + 1,
      best: Math.max(score01(prev.best) ?? 0, score),
      last: score,
      hints: count(prev.hints) + count(result.hints),
      lastAt: typeof result.at === 'string' && result.at ? result.at : now(),
      wrong: words(result.wrong),
    };
    rec.progress[seg.i] = entry;
    rec.updatedAt = now();
    return entry;
  }

  /**
   * Mốc, chữ người học tự sửa cho câu i (không đụng `text` gốc): patch { start?, end?, text? }; giá trị null hoặc '' thì bỏ
   * phần sửa đó, không còn gì thì xoá mục. Mốc phải ≥ 0 và start < end (so cả với mốc gốc khi chỉ sửa một đầu).
   * Trả về phần sửa hiện có của câu ({} khi đã xoá hết); null khi sai.
   */
  function setOverride(state, id, i, patch = {}) {
    const rec = get(state, id);
    const seg = segOf(rec, i);
    if (!seg || !isObj(patch)) return null;
    const cur = { ...(isObj(rec.overrides) && isObj(rec.overrides[seg.i]) ? rec.overrides[seg.i] : {}) };
    for (const k of ['start', 'end']) {
      if (!(k in patch)) continue;
      if (patch[k] == null || patch[k] === '') { delete cur[k]; continue; }
      const v = sec(patch[k]);
      if (v == null) return null;
      cur[k] = v;
    }
    if ('text' in patch) {
      const t = typeof patch.text === 'string' ? patch.text.slice(0, MAX_TEXT) : '';
      if (t.trim() && t !== seg.text) cur.text = t; else delete cur.text;
    }
    const a = cur.start ?? seg.start, b = cur.end ?? seg.end;
    if (a != null && b != null && !(a < b)) return null;
    if (!isObj(rec.overrides)) rec.overrides = {};
    if (Object.keys(cur).length) rec.overrides[seg.i] = cur; else delete rec.overrides[seg.i];
    rec.updatedAt = now();
    return cur;
  }

  /** Câu đến lượt ôn chép: best < 0,8 ôn sau 1 ngày; 0,8–0,95 sau 3 ngày; ≥ 0,95 hoàn tất. */
  function dueSegments(state, today = U.todayISO()) {
    const LOW = 0.8, PASS = 0.95;
    const out = [];
    for (const d of Array.isArray(state && state.dictations) ? state.dictations : []) {
      const p = isObj(d.progress) ? d.progress : {};
      for (const s of Array.isArray(d.segments) ? d.segments : []) {
        const x = p[s.i];
        if (!isObj(x) || !count(x.tries) || typeof x.lastAt !== 'string') continue;
        const best = score01(x.best) ?? 0;
        const at = new Date(x.lastAt);
        if (best >= PASS || Number.isNaN(at.getTime())) continue;
        if (U.diffDays(U.toISO(at), today) >= (best < LOW ? 1 : 3)) out.push({ dictation: d, i: s.i });
      }
    }
    return out;
  }

  // ---------- Cụm bài (danh sách phát) ----------
  // cluster { id, title, pos } nằm ngay trên bản ghi bài chép: cụm tồn tại khi còn bài mang id đó, không có vùng dữ liệu riêng.
  const DEFAULT_CLUSTER = 'Cụm bài chép';
  const clusterTitle = (x) => str(typeof x === 'string' ? x.replace(/\s+/g, ' ') : x, 120);
  const recs = (state) => (Array.isArray(state && state.dictations) ? state.dictations : []);

  /** cluster đã kiểm tra: { id, title, pos }; null khi thiếu id. */
  function cleanCluster(c) {
    if (!isObj(c)) return null;
    const id = str(c.id, 80);
    if (!id) return null;
    return { id, title: clusterTitle(c.title) || DEFAULT_CLUSTER, pos: Number.isInteger(c.pos) && c.pos >= 0 ? c.pos : 0 };
  }
  /** Bài của cụm theo thứ tự (pos trùng nhau, do hai cửa sổ cùng sửa, thì giữ thứ tự lưu). */
  const membersOf = (state, clusterId) => (clusterId ? recs(state) : [])
    .map((d) => ({ d, c: cleanCluster(d.cluster) })).filter((x) => x.c && x.c.id === clusterId)
    .sort((a, b) => a.c.pos - b.c.pos).map((x) => x.d);
  /** Ghi lại id, tên, vị trí 0…n−1 cho các bài theo đúng thứ tự `items` (chỉ đụng bản ghi thật sự đổi). */
  function writeCluster(items, id, title) {
    items.forEach((d, pos) => {
      const c = d.cluster;
      if (!isObj(c) || c.id !== id || c.title !== title || c.pos !== pos) d.cluster = { id, title, pos };
    });
  }
  const renumber = (state, clusterId) => {
    const items = membersOf(state, clusterId);
    if (items.length) writeCluster(items, clusterId, cleanCluster(items[0].cluster).title);
  };

  /** Mọi cụm: [{ id, title, items: [bài theo thứ tự] }], theo thứ tự xuất hiện trong danh sách bài. */
  function clusters(state) {
    const by = new Map();
    for (const d of recs(state)) {
      const c = cleanCluster(d.cluster);
      if (!c) continue;
      if (!by.has(c.id)) by.set(c.id, []);
      by.get(c.id).push({ d, c });
    }
    return [...by].map(([id, l]) => { l.sort((a, b) => a.c.pos - b.c.pos); return { id, title: l[0].c.title, items: l.map((x) => x.d) }; });
  }
  function getCluster(state, clusterId) {
    const items = membersOf(state, clusterId);
    return items.length ? { id: clusterId, title: cleanCluster(items[0].cluster).title, items } : null;
  }
  /** Tra cụm theo id bài cho cả một lần vẽ: Map id bài → { id, title, at (từ 1), count }. Dựng một lần, đừng gọi cho từng dòng. */
  function clusterIndex(state) {
    const out = new Map();
    for (const c of clusters(state)) c.items.forEach((d, k) => out.set(d.id, { id: c.id, title: c.title, at: k + 1, count: c.items.length }));
    return out;
  }

  /**
   * Đưa các bài `ids` (theo thứ tự đó) vào cụm: { id } của cụm đang có thì thêm vào cuối, không có thì tạo cụm mới tên `title`.
   * Bài đang ở cụm khác thì chuyển sang. Trả về cụm { id, title, items }; null khi không có bài nào.
   */
  function setCluster(state, ids, { id, title } = {}) {
    const add1 = [...new Set(Array.isArray(ids) ? ids : [ids])].map((x) => get(state, x)).filter(Boolean);
    if (!add1.length) return null;
    const cid = str(id, 80) || U.uid('cum');
    const cur = membersOf(state, cid);
    const name = clusterTitle(title) || (cur.length ? cleanCluster(cur[0].cluster).title : DEFAULT_CLUSTER);
    const left = new Set(add1.map((d) => (cleanCluster(d.cluster) || {}).id).filter((x) => x && x !== cid));
    writeCluster([...cur, ...add1.filter((d) => !cur.includes(d))], cid, name);
    for (const x of left) renumber(state, x);
    return getCluster(state, cid);
  }
  /** Bỏ các bài khỏi cụm (bài và tiến độ giữ nguyên). Trả về số bài đã bỏ. */
  function clearCluster(state, ids) {
    const out = (Array.isArray(ids) ? ids : [ids]).map((x) => get(state, x)).filter((d) => d && d.cluster);
    const left = new Set(out.map((d) => (cleanCluster(d.cluster) || {}).id).filter(Boolean));
    for (const d of out) delete d.cluster;
    for (const x of left) renumber(state, x);
    return out.length;
  }
  /** Dời bài lên (delta −1) hoặc xuống (+1) trong cụm; false khi đã ở đầu, cuối hoặc không thuộc cụm. */
  function moveInCluster(state, id, delta) {
    const c = cleanCluster((get(state, id) || {}).cluster);
    if (!c || !Number.isInteger(delta) || !delta) return false;
    const items = membersOf(state, c.id);
    const from = items.findIndex((d) => d.id === id);
    const to = Math.max(0, Math.min(items.length - 1, from + delta));
    if (to === from) return false;
    items.splice(to, 0, items.splice(from, 1)[0]);
    writeCluster(items, c.id, c.title);
    return true;
  }
  /** Đổi tên cụm; false khi tên rỗng hoặc không có cụm. */
  function renameCluster(state, clusterId, title) {
    const items = membersOf(state, clusterId), name = clusterTitle(title);
    if (!items.length || !name) return false;
    writeCluster(items, clusterId, name);
    return true;
  }

  const PASS = 0.95;   // cùng mức đạt với TA.dictation.PARAMS.PASS (dictation-engine.js nạp sau tệp này)
  function tally(rec) {
    const segs = Array.isArray(rec.segments) ? rec.segments : [], p = isObj(rec.progress) ? rec.progress : {};
    const tried = segs.filter((s) => isObj(p[s.i]) && count(p[s.i].tries));
    return { total: segs.length, attempted: tried.length, done: tried.filter((s) => (score01(p[s.i].best) ?? 0) >= PASS).length };
  }
  const isFinished = (rec) => { const t = tally(rec); return t.done >= t.total; };

  /**
   * Bài kế tiếp trong cụm của bài `id` (null khi là bài cuối hoặc không thuộc cụm). unfinished: bài còn câu chưa đạt gần nhất
   * phía sau, hết thì vòng lại từ đầu cụm; null khi mọi bài khác đã xong.
   */
  function nextInCluster(state, id, { unfinished = false } = {}) {
    const c = cleanCluster((get(state, id) || {}).cluster);
    if (!c) return null;
    const items = membersOf(state, c.id);
    const at = items.findIndex((d) => d.id === id);
    if (!unfinished) return items[at + 1] || null;
    return [...items.slice(at + 1), ...items.slice(0, at)].find((d) => !isFinished(d)) || null;
  }
  /** Tiến độ cả cụm: { lessons, lessonsDone, total, attempted, done, pct, next (bài đầu tiên chưa xong, hoặc null) }. */
  function clusterProgress(state, cluster) {
    const items = isObj(cluster) ? cluster.items : membersOf(state, cluster);   // cụm đã dựng sẵn thì khỏi tìm lại
    const out = { lessons: items.length, lessonsDone: 0, total: 0, attempted: 0, done: 0, pct: 0, next: items.find((d) => !isFinished(d)) || null };
    for (const d of items) {
      const t = tally(d);
      out.total += t.total; out.attempted += t.attempted; out.done += t.done;
      if (t.done >= t.total) out.lessonsDone += 1;
    }
    out.pct = out.total ? Math.round((out.done / out.total) * 100) : 0;
    return out;
  }

  /** Khoá "cùng một video hoặc tệp nghe"; '' với giọng máy, bài không có tệp. */
  function mediaKey(rec) {
    const m = (rec && rec.media) || {};
    return m.videoId ? `yt:${m.videoId}` : m.fileId ? `file:${m.fileId}` : m.path ? `path:${m.path}` : '';
  }
  const startOf = (rec) => {
    const o = isObj(rec.overrides) ? rec.overrides : {};
    return (rec.segments || []).reduce((t, s) => { const v = (o[s.i] && o[s.i].start) ?? s.start; return Number.isFinite(v) ? Math.min(t, v) : t; }, Infinity);
  };
  /** Theo thứ tự trong video (bài không có mốc xuống cuối; trùng mốc giữ thứ tự cũ). */
  const byStart = (a, b) => { const x = startOf(a), y = startOf(b); return x === y ? 0 : x < y ? -1 : 1; };
  /** Tên chung của nhiều bài: bỏ đuôi "· phần 2/5"; các bài khác tên thì lấy phần đầu giống nhau (theo từ). */
  function commonTitle(list0) {
    const names = list0.map((d) => String(d.title || '').replace(/\s*[·(,:–-]*\s*phần \d+(?:\s*\/\s*\d+)?\)?\s*$/iu, '').trim());
    const words0 = (names[0] || '').split(/\s+/);
    let n = 0;
    while (n < words0.length && names.every((x) => x.split(/\s+/)[n] === words0[n])) n += 1;
    const t = words0.slice(0, n).join(' ').replace(/[\s·,:–-]+$/u, '');
    return t.length >= 3 ? t : names[0] || DEFAULT_CLUSTER;
  }
  /** Gợi ý cụm: bài chưa ở cụm nào, cùng buổi học và cùng video/tệp nghe, từ 2 bài: [{ key, title, ids }]. */
  function suggestClusters(state) {
    const groups = new Map();
    for (const d of recs(state)) {
      const m = mediaKey(d);
      if (!m || cleanCluster(d.cluster)) continue;
      const key = `${d.sessionId || ''}|${m}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(d);
    }
    return [...groups].filter(([, l]) => l.length > 1).map(([key, l]) => ({ key, title: commonTitle(l), ids: l.sort(byStart).map((d) => d.id) }));
  }

  // ---------- Gộp nhiều bài cùng video thành một bài, tách lại ----------
  const copy = (x) => JSON.parse(JSON.stringify(x));
  /** Các phần của bài đã gộp: [{ title, from, count, srcId, src? }]; [] khi không có, hoặc không khớp số câu của bài. */
  function chaptersOf(rec) {
    const list0 = rec && Array.isArray(rec.chapters) ? rec.chapters : [];
    let at = 0;
    for (const c of list0) {
      if (!isObj(c) || c.from !== at || !Number.isInteger(c.count) || c.count < 1) return [];
      at += c.count;
    }
    return list0.length && at === rec.segments.length ? list0 : [];
  }

  /** Vì sao không gộp được các bài này ('' khi gộp được). */
  function mergeProblem(state, ids) {
    const items = [...new Set(Array.isArray(ids) ? ids : [])].map((x) => get(state, x));
    if (items.length < 2 || items.some((d) => !d)) return 'Chọn từ 2 bài trở lên để gộp.';
    if (items.some((d) => d.contentOwned || d.contentKey)) return 'Bài của tài liệu lớp không gộp được (nội dung do lớp quản lý). Bạn vẫn xếp được các bài này vào một cụm.';
    const key = mediaKey(items[0]);
    if (!key || items.some((d) => mediaKey(d) !== key)) return 'Chỉ gộp được các bài của cùng một video hoặc tệp nghe.';
    if (items.some((d) => !Array.isArray(d.segments) || !d.segments.length)) return 'Có bài chưa có câu nào.';
    if (items.reduce((n, d) => n + d.segments.length, 0) > MAX_SEGMENTS) return `Gộp lại sẽ quá ${MAX_SEGMENTS} câu.`;
    return '';
  }

  /**
   * Ghi chú gắn câu, lỗi trong Sổ lỗi sai và câu ngữ cảnh của từ vựng đi theo câu sang bài mới:
   * where(id, i) → { id, i, title } hoặc null (không đổi). Nhãn cùng dạng với ô ghi chú của màn chép (js/features/dictation.js).
   */
  function moveRefs(state, where) {
    for (const n of Array.isArray(state.notes) ? state.notes : []) {
      const r = n && n.ref;
      if (!r || r.kind !== 'dictation') continue;
      const to = /^\d+$/.test(String(r.subId)) ? where(r.targetId, Number(r.subId)) : null;
      if (!to) continue;
      const tail = ` · Câu ${to.i + 1}`, label = `${String(to.title).replace(/\s+/g, ' ').trim().slice(0, 140 - tail.length)}${tail}`;
      if (n.title && n.title === r.label) n.title = label;   // tên ghi chú tự đặt theo nhãn; tên người học đặt thì giữ
      n.ref = { ...r, targetId: to.id, subId: String(to.i), label, href: `#/dictation/${to.id}?i=${to.i}` };
    }
    for (const v of Array.isArray(state.vocab) ? state.vocab : []) {
      for (const x of Array.isArray(v && v.contexts) ? v.contexts : []) {
        const from = x && x.source;
        const to = isObj(from) && from.kind === 'dictation' && Number.isInteger(from.seg) ? where(from.id, from.seg) : null;
        if (to) x.source = { ...from, id: to.id, seg: to.i, title: str(to.title, 160) };
      }
    }
    for (const ex of Array.isArray(state.exercises) ? state.exercises : []) {
      for (const m of Array.isArray(ex.mistakes) ? ex.mistakes : []) {
        const to = m && isObj(m.dictation) ? where(m.dictation.id, m.dictation.i) : null;
        if (to) m.dictation = { ...m.dictation, id: to.id, i: to.i };
      }
    }
  }

  /** Cắt một bài thành các phần để ghép: bài thường là một phần, bài đã gộp thì giữ từng phần cũ. */
  function partsOf(rec) {
    const ch = chaptersOf(rec);
    if (ch.length) return ch.map((c) => ({ rec, segs: rec.segments.slice(c.from, c.from + c.count), title: c.title, srcId: c.srcId, src: c.src || {} }));
    const src = { createdAt: rec.createdAt, sessionId: rec.sessionId || null, source: rec.source };
    for (const k of ['summary', 'focus', 'tags', 'level', 'cluster']) if (rec[k] != null) src[k] = rec[k];
    if (rec.segments.some((s, k) => s.i !== k)) src.idx = rec.segments.map((s) => s.i);   // số câu cũ không liền nhau
    return [{ rec, segs: rec.segments, title: rec.title, srcId: rec.id, src }];
  }

  /**
   * Gộp các bài của người học có cùng video/tệp nghe thành một bài: câu nối theo thứ tự trong video, i liền từ 0; mốc và chữ tự sửa,
   * tiến độ, ghi chú, lỗi sai đi theo từng câu. chapters [{ title, from, count, srcId, src }] đủ để split() dựng lại bài cũ.
   * Trả về bài mới; null khi không gộp được (lý do: mergeProblem), khi đó không có gì thay đổi.
   */
  function merge(state, ids, { title } = {}) {
    if (mergeProblem(state, ids)) return null;
    const items = [...new Set(ids)].map((x) => get(state, x)).sort(byStart);
    const first = items[0], id = U.uid('d'), at = new Map();
    const rec = {
      id, title: str(title, 200) || commonTitle(items),
      sessionId: items.every((d) => (d.sessionId || null) === (first.sessionId || null)) ? first.sessionId || null : (items.find((d) => d.sessionId) || {}).sessionId || null,
      source: copy(first.source || { kind: 'file' }), media: copy(first.media), segments: [], overrides: {}, progress: {}, chapters: [],
    };
    const focus = [];
    for (const part of items.flatMap(partsOf)) {
      rec.chapters.push(copy({ title: part.title, from: rec.segments.length, count: part.segs.length, srcId: part.srcId, src: part.src }));
      for (const s of part.segs) {
        const i = rec.segments.length, from = part.rec;
        at.set(`${from.id}|${s.i}`, i);
        rec.segments.push({ ...copy(s), i });
        for (const k of ['overrides', 'progress']) if (isObj(from[k]) && from[k][s.i]) rec[k][i] = copy(from[k][s.i]);
        if (Array.isArray(from.focus) && from.focus.includes(s.i)) focus.push(i);
      }
    }
    applyOptional(rec, { focus, tags: items.flatMap((d) => d.tags || []), level: items.every((d) => d.level === first.level) ? first.level : null });
    // Cụm: gộp một phần của cụm thì bài mới đứng vào chỗ bài đầu; gộp cả cụm thì cụm chỉ còn một bài, không cần nữa
    const c = cleanCluster(first.cluster);
    const inOne = c && items.every((d) => (cleanCluster(d.cluster) || {}).id === c.id);
    if (inOne && membersOf(state, c.id).length > items.length) rec.cluster = { ...c, pos: Math.min(...items.map((d) => cleanCluster(d.cluster).pos)) };
    Object.assign(rec, { createdAt: now(), updatedAt: now() });
    const gone = new Set(items.map((d) => d.id)), touched = new Set(items.map((d) => (cleanCluster(d.cluster) || {}).id).filter(Boolean));
    moveRefs(state, (from, i) => (at.has(`${from}|${i}`) ? { id, i: at.get(`${from}|${i}`), title: rec.title } : null));
    state.dictations = list(state).filter((d) => !gone.has(d.id));
    state.dictations.push(rec);
    for (const x of touched) renumber(state, x);
    return get(state, id);
  }

  /**
   * Tách bài đã gộp về các bài cũ (id, tên, buổi, số câu như trước), mang theo tiến độ và phần sửa có thêm từ lúc gộp.
   * Trả về các bài; null khi bài không có phần nào để tách.
   */
  function split(state, id) {
    const rec = get(state, id);
    const ch = chaptersOf(rec);
    if (!rec || !ch.length) return null;
    const at = new Map(), made = [], t = now();
    const sessions = Array.isArray(state.sessions) ? state.sessions : [];
    const here = cleanCluster(rec.cluster);
    for (const c of ch) {
      const src = isObj(c.src) ? copy(c.src) : {};
      const old = typeof c.srcId === 'string' && c.srcId && !get(state, c.srcId) && !made.some((d) => d.id === c.srcId) ? c.srcId : U.uid('d');
      const d = {
        id: old, title: str(c.title, 200) || rec.title,
        sessionId: src.sessionId && sessions.some((s) => s.id === src.sessionId) ? src.sessionId : null,
        source: src.source || copy(rec.source), media: copy(rec.media), segments: [], overrides: {}, progress: {},
      };
      rec.segments.slice(c.from, c.from + c.count).forEach((s, k) => {
        const i = Array.isArray(src.idx) && Number.isInteger(src.idx[k]) ? src.idx[k] : k;
        at.set(s.i, { id: old, i, title: d.title });
        d.segments.push({ ...copy(s), i });
        for (const key of ['overrides', 'progress']) if (isObj(rec[key]) && rec[key][s.i]) d[key][i] = copy(rec[key][s.i]);
      });
      applyOptional(d, src);
      if (!here && cleanCluster(src.cluster)) d.cluster = cleanCluster(src.cluster);
      Object.assign(d, { createdAt: src.createdAt || rec.createdAt, updatedAt: t });
      made.push(d);
    }
    moveRefs(state, (from, i) => (from === id ? at.get(i) || null : null));
    // Bài gộp đang nằm trong cụm: các bài tách ra đứng đúng chỗ đó. Không thì về cụm cũ của từng bài (tên cụm hiện tại)
    const names = new Map(clusters(state).map((c) => [c.id, c.title]));
    for (const d of made) if (d.cluster && names.has(d.cluster.id)) d.cluster.title = names.get(d.cluster.id);
    const order = here ? membersOf(state, here.id).map((d) => d.id) : [];
    state.dictations = list(state).filter((d) => d.id !== id);
    for (const d of made) state.dictations.push(d);
    if (here) writeCluster(order.flatMap((x) => (x === id ? made.map((d) => d.id) : [x])).map((x) => get(state, x)), here.id, here.title);
    else for (const x of new Set(made.map((d) => d.cluster && d.cluster.id).filter(Boolean))) renumber(state, x);
    return made.map((d) => get(state, d.id));
  }

  /** Bài đã gộp có chứa bài cũ `srcId` (liên kết, dấu trang tới bài cũ): { rec, chapter } hoặc null. */
  function findMerged(state, srcId) {
    for (const rec of recs(state)) {
      const chapter = chaptersOf(rec).find((c) => c.srcId === srcId);
      if (chapter) return { rec, chapter };
    }
    return null;
  }

  TA.dictations = {
    SOURCE_KINDS, MEDIA_KINDS, LEVELS, YOUTUBE_ID,
    add, update, remove, get, setProgress, setOverride, dueSegments,
    cleanMedia, cleanSegments, isVideoPath, mediaPathOf, youtubeId,
    cleanCluster, setCluster, clearCluster, clusters, getCluster, clusterIndex, moveInCluster, renameCluster, nextInCluster, clusterProgress, suggestClusters,
    mediaKey, commonTitle, chaptersOf, mergeProblem, merge, split, findMerged,
  };
})(window.TA);
