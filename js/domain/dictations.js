/**
 * Bài nghe chép chính tả (bản dữ liệu 4): bản ghi trong state.dictations và các hàm thêm, sửa, xoá, ghi tiến độ.
 * Chấm từng từ, tách câu, xếp lịch ôn là mô-đun khác (docs/ke-hoach-v3.md §B1); tệp này chỉ giữ hình dữ liệu.
 *
 * Bản ghi:
 *   {
 *     id: 'd_…',                                   // U.uid('d')
 *     title: '…',
 *     sessionId: 'ses_…' | null,                   // buổi học (TA.sessions.dictationsOf)
 *     contentKey?: 'd:<thư mục buổi>:<id bài>', contentOwned?: true, contentHash?: '…',   // bài từ session.json (content-sync)
 *     source: { kind: 'content' | 'file' | 'youtube' | 'tts' },
 *     media: { kind: 'video' | 'audio' | 'tts',
 *              path?: 'tai-lieu/…' (hoặc content/examples/… của bài mẫu), fileId?: id kho tệp (TA.storage.files),
 *              videoId?: id YouTube 11 ký tự },
 *     segments: [{ i, start?, end?, text, speaker?, note?, confidence? }],
 *                 // i: chỉ số ổn định của câu (khoá của overrides, progress, focus); start, end tính bằng giây,
 *                 // bắt buộc trừ khi media.kind là 'tts' (giọng máy đọc, không có mốc); text giữ nguyên văn
 *     overrides: { [i]: { start?, end?, text? } },  // người học sửa mốc, chữ; `text` gốc không bao giờ bị sửa
 *     progress: { [i]: { tries, best, last, hints, lastAt, wrong: [từ] } },   // kết quả các lần chép câu i
 *     summary?: '…', focus?: [i, …], tags?: ['…'], level?: 'de' | 'vua' | 'kho',
 *     createdAt, updatedAt,
 *   }
 * Ai sở hữu: định nghĩa bài (title, media, segments, summary, focus, tags, level) là của nội dung lớp khi contentOwned
 * (content-sync ghi đè theo hash), của người học khi tự tạo; overrides và progress luôn là của người học.
 * Xoá bài của nội dung trong ứng dụng: gọi thêm TA.content.ignore(state, rec.contentKey) như với từ và bài tập,
 * để lần đồng bộ sau không thêm lại.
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
      id: U.uid('d'),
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
    return rec;
  }

  /** Bài của một buổi học (theo id buổi). */
  const ofSession = (state, sessionId) => (Array.isArray(state.dictations) ? state.dictations.filter((d) => d.sessionId === sessionId) : []);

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

  /**
   * Câu đến lượt ôn chép (docs/ke-hoach-v3.md §B1): [{ dictation, i }] theo thứ tự bài, câu. Câu đã chép mà điểm cao nhất
   * (`best`) dưới 0,8 đến hạn từ hôm sau lần chép gần nhất (`lastAt`); 0,8 đến dưới 0,95 thì sau 3 ngày; từ 0,95 là xong.
   * Câu chưa chép lần nào không tính là đến hạn. Ngày tính theo giờ máy (như lịch ôn thẻ).
   */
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

  TA.dictations = {
    SOURCE_KINDS, MEDIA_KINDS, LEVELS, YOUTUBE_ID,
    add, update, remove, get, ofSession, setProgress, setOverride, dueSegments,
    cleanMedia, cleanSegments, isVideoPath, mediaPathOf, youtubeId,
  };
})(window.TA);
