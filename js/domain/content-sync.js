/**
 * Đồng bộ “nội dung lớp” (thư mục content/, biên dịch thành data/content.js → window.TA_CONTENT)
 * vào dữ liệu cá nhân trong trình duyệt.
 *
 * Quy tắc sở hữu (không bao giờ mất dữ liệu người học):
 *  - Nội dung sở hữu: tiêu đề, ngày/giờ, Part, tài liệu buổi học (session.material),
 *    thông tin từ vựng (nghĩa, ví dụ…), đề bài tập (câu hỏi, đáp án, hạn nộp).
 *  - Người học sở hữu: ghi chú, tự đánh giá, “ghi thêm” bài học, tiến độ ôn (srs),
 *    kết quả bài tập, sổ lỗi sai, trạng thái buổi học.
 *  - Mục bị người học xoá được ghi vào state.contentIgnore và không được thêm lại. Xoá buổi
 *    thì từ và bài còn giữ của buổi vẫn nhận cập nhật (vd. đáp án đến sau).
 *  - Sửa `date` của buổi: từ và bài chưa bị người học đổi ngày chuyển theo buổi; buổi trống sẵn có ở
 *    ngày mới (vd. tạo từ lịch lớp) được gộp vào, buổi đã có dữ liệu thì giữ (ngày đó có hai buổi).
 *  - Mỗi mục mang `hash`; chỉ cập nhật khi nội dung nguồn thay đổi.
 *  - Thẻ/bài do người học tự tạo (hoặc thẻ mẫu) không bao giờ bị nội dung lớp chiếm.
 *  - Mục do đồng bộ tạo có `contentOwned`; khi khoá biến mất khỏi buổi (sửa chính tả từ,
 *    đổi id bài) mà người học chưa đụng tới thì được gỡ. Đã ôn/đã làm thì giữ lại.
 *  - Trường mới (bản 3): từ `audio`, `audioCredit`, `image`, `imageCredit`, `emoji`, `family`; bài `origin`
 *    ('tai-lieu' | 'tro-ly'); buổi `flags` ([{ where, why }]) đều do nội dung sở hữu. Ảnh người học tự thêm
 *    (`imageFile`) và lịch thẻ thêm (`cards`) là của người học.
 *  - Bản 4: từ `dict`, `ipa2`, `ipa2Source` và bài `exam` do nội dung sở hữu (nguồn bỏ thì gỡ); riêng `dict` do người
 *    học tra ("Tra từ điển" trên thẻ của lớp) thì giữ khi nguồn không có `dict` (như `note`): thẻ mang `contentDict` khi
 *    `dict` của nó do nội dung ghi (nguồn bỏ thì gỡ), không có cờ này là `dict` của người học (nguồn có `dict` thì nguồn
 *    thắng và đặt lại cờ; TA.vocab.update gỡ cờ khi người học đặt `dict` mới). Lần thi dở
 *    `examRun` của người học. Bài chép chính tả (`dictations`, khoá d:<thư mục>:<id>) tạo bằng TA.dictations;
 *    nguồn đổi thì thay tên, tệp, câu, tóm tắt, câu trọng tâm, nhãn, độ khó, giữ `progress` và `overrides` (bỏ
 *    mục của câu không còn); gỡ như bài tập khi khoá biến mất và người học chưa chép, chưa sửa mốc.
 */
(function (TA) {
  'use strict';

  const U = TA.util;

  function ensure(state) {
    if (!Array.isArray(state.contentIgnore)) state.contentIgnore = [];
    if (!state.contentSync) state.contentSync = { hash: null, at: null };
    if (!Array.isArray(state.dictations)) state.dictations = [];
  }

  /**
   * Id của mục mới suy ra từ khoá nội dung (băm cyrb53), không ngẫu nhiên: hai cửa sổ cùng thêm một buổi mới thì ghi cùng
   * một bản ghi xuống máy chủ, không thành hai buổi. Id đã có chủ khác thì trả undefined (nơi tạo tự sinh id thường).
   */
  function idFor(list, prefix, key) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < key.length; i++) {
      const c = key.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    const id = `${prefix}_nd${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
    return list.some((x) => x.id === id) ? undefined : id;
  }

  const ignored = (state, key) => state.contentIgnore.includes(key);

  function ignore(state, key) {
    ensure(state);
    if (key && !state.contentIgnore.includes(key)) state.contentIgnore.push(key);
  }

  /** Buổi còn chưa diễn ra: ngày sau hôm nay, hoặc hôm nay mà chưa tới giờ học. */
  function upcoming(cs) {
    const today = U.todayISO();
    if (cs.date !== today) return cs.date > today;
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    return !!cs.time && cs.time > hhmm;
  }

  function syncSession(state, cs, report) {
    const key = `s:${cs.id}`;
    if (ignored(state, key)) return null;
    let s = state.sessions.find((x) => x.contentId === cs.id);
    if (!s) {
      // Không gắn vào buổi mẫu: “Xoá dữ liệu mẫu” sẽ xoá buổi đó
      s = state.sessions.find((x) => !x.contentId && !x.sample && x.date === cs.date && x.status !== 'off');
      if (s) report.sessionsLinked.push(cs.id);
    }
    if (!s) {
      const id = idFor(state.sessions, 'ses', key);
      s = TA.sessions.create(state, { ...(id ? { id } : {}), date: cs.date, status: upcoming(cs) ? 'planned' : 'done' });
      report.sessionsAdded.push(cs.id);
    }
    if (s.contentHash !== cs.hash) {
      if (s.contentId && !report.sessionsAdded.includes(cs.id)) report.sessionsUpdated.push(cs.id);
      // Sửa ngày của buổi đã đồng bộ: từ và bài của buổi chuyển theo (buổi vừa gắn thì không)
      const from = s.contentId === cs.id && s.date !== cs.date ? s.date : null;
      Object.assign(s, {
        contentId: cs.id,
        contentHash: cs.hash,
        date: cs.date,
        time: cs.time || s.time || '',
        title: cs.title,
        parts: cs.parts || [],
        material: {
          content: cs.material || '',
          resources: cs.resources || [],
          source: cs.source || '',
          syncedAt: new Date().toISOString(),
        },
        updatedAt: new Date().toISOString(),
      });
      // Chỗ trợ lý chưa chắc khi soạn bài ("Cần kiểm tra"): nội dung sở hữu, nguồn bỏ thì gỡ
      const flags = flagsOf(cs);
      if (flags.length) s.flags = flags; else delete s.flags;
      if (!(s.goal || '').trim() && cs.goal) s.goal = cs.goal;
      if (from) {
        moveDate(state, s, from, cs.date);
        mergeSameDay(state, s, report);
      }
    }
    return s;
  }

  const txt = (v) => String(v || '').trim();

  /** session.flags của nội dung: [{ where, why }] (chuỗi, bỏ mục rỗng, tối đa 50). */
  function flagsOf(cs) {
    if (!Array.isArray(cs.flags)) return [];
    return cs.flags
      .filter((f) => f && typeof f === 'object')
      .map((f) => ({ where: txt(f.where).slice(0, 200), why: txt(f.why).slice(0, 500) }))
      .filter((f) => f.where || f.why)
      .slice(0, 50);
  }
  /** exercise.origin: 'tai-lieu' | 'tro-ly'; giá trị khác thì bỏ. */
  const originOf = (e) => (['tai-lieu', 'tro-ly'].includes(e.origin) ? e.origin : '');
  /** exercise.exam (đề thi thử trên máy): đối tượng của nội dung, chép nguyên như questions; giá trị khác thì bỏ. */
  const examOf = (e) => (e.exam && typeof e.exam === 'object' && !Array.isArray(e.exam) ? e.exam : null);

  /** Buổi người học chưa ghi gì: không ghi chú, tự đánh giá, mục tiêu, tài liệu, tệp, từ, bài hay bài chép chính tả gắn với buổi. */
  function isBlank(state, o) {
    const n = o.notes || {}, r = o.reflection || {}, l = o.lesson || {};
    return ['planned', 'done'].includes(o.status) && !txt(o.title) && !txt(o.goal)
      && !txt(n.cues) && !txt(n.main) && !txt(n.summary)
      && !txt(r.learned) && !txt(r.unclear) && !txt(r.next) && r.confidence == null
      && !txt(l.content) && !(l.resources || []).length && !(o.attachments || []).length && !(o.recalls || []).length
      && !state.vocab.some((v) => v.sessionId === o.id) && !state.exercises.some((e) => e.sessionId === o.id)
      && !(state.dictations || []).some((d) => d.sessionId === o.id);
  }

  /**
   * Sửa ngày đưa buổi nội dung sang ngày đã có buổi khác của người học (vd. tạo từ lịch lớp). Buổi đó còn trống
   * thì gỡ (giờ học của lịch lớp chuyển sang nếu nội dung không ghi giờ), để ngày đó chỉ có một buổi. Buổi đã có
   * dữ liệu thì giữ nguyên và báo (sessionsSameDay): người học tự chép rồi xoá.
   */
  function mergeSameDay(state, s, report) {
    const others = state.sessions.filter((x) => x !== s && x.date === s.date && !x.contentId && !x.sample && x.status !== 'off');
    for (const o of others) {
      if (isBlank(state, o)) {
        if (!s.time && o.time) s.time = o.time;
        TA.sessions.remove(state, o.id);
        report.sessionsMerged.push(s.contentId);
      } else if (!report.sessionsSameDay.includes(s.contentId)) report.sessionsSameDay.push(s.contentId);
    }
  }

  /**
   * Từ và bài do đồng bộ tạo còn ở ngày cũ của buổi thì chuyển sang ngày mới. Mục người học
   * đã tự đổi ngày được giữ. Bài đã làm không được giao sau ngày làm (như khi kết thúc bài),
   * nên chỉ chuyển khi ngày mới không sau `doneAt`.
   */
  function moveDate(state, s, from, to) {
    for (const v of state.vocab) {
      if (v.sessionId === s.id && v.contentKey && v.date === from) v.date = to;
    }
    for (const e of state.exercises) {
      if (e.sessionId !== s.id || !e.contentKey || e.date !== from) continue;
      if (e.status !== 'done' || (e.doneAt && to <= e.doneAt)) e.date = to;
    }
  }

  /**
   * Chỉ mục thẻ theo khoá nội dung và theo từ (đã bỏ dấu), dựng một lần mỗi lần đồng bộ
   * thay cho tìm tuyến tính từng từ. Cùng một từ: ưu tiên thẻ thật hơn thẻ mẫu.
   */
  function vocabIndex(state) {
    // byWord: chỉ mục "người học đã có từ này" theo luật chung TA.vocab.sameWord (U.fold giống hệt, hoặc cùng wordKey và loại từ tương thích);
    // khoá nhận diện thẻ lớp vẫn là contentKey (byKey), không đổi
    const idx = { byKey: new Map(), byWord: TA.vocab.wordIndex([]) };
    for (const c of state.vocab) idxAdd(idx, c);
    return idx;
  }

  function idxAdd(idx, c) {
    if (c.contentKey && !idx.byKey.has(c.contentKey)) idx.byKey.set(c.contentKey, c);
    idx.byWord.add(c);
  }

  function syncVocab(state, cs, s, report, idx) {
    for (const v of cs.vocab || []) {
      const key = `v:${cs.id}:${U.fold(v.word)}`;
      if (ignored(state, key)) continue;
      const fields = {
        word: v.word, meaning: v.meaning || '', ipa: v.ipa || '', pos: v.pos || '',
        example: v.example || '', collocations: v.collocations || '',
      };
      // Âm thanh, ảnh, emoji, họ từ: đã kiểm tra đường dẫn (trong tai-lieu/) và chỉ giữ trường khác rỗng
      const media = TA.vocab.contentMedia(v);
      const existing = idx.byKey.get(key);
      if (existing) {
        if (existing.contentHash !== v.hash) {
          // `dict` do người học tra (không có contentDict): giữ khi nguồn không có `dict`, như `note` dưới đây
          const mine = existing.dict && !existing.contentDict ? existing.dict : null;
          // `note` (mẹo nhớ) chỉ ghi khi nội dung có, để không xoá mẹo người học tự viết
          Object.assign(existing, fields, v.note ? { note: v.note } : {}, { contentHash: v.hash, updatedAt: new Date().toISOString() });
          TA.vocab.applyMedia(existing, media);
          if (media.dict) existing.contentDict = true;
          else { delete existing.contentDict; if (mine) existing.dict = mine; }
          report.vocabUpdated += 1;
        }
        continue;
      }
      if (!s) continue; // buổi đã bị xoá trong ứng dụng: chỉ cập nhật thẻ còn giữ, không thêm thẻ mới
      // Từ đã có trong sổ (người học tự thêm, hoặc từ buổi khác): bỏ qua, không chiếm thẻ.
      // Thẻ mẫu không chặn thẻ thật: thẻ lớp được thêm riêng và còn lại sau khi xoá mẫu.
      const dup = U.fold(v.word) ? idx.byWord.find(v.word, v.pos) : null;
      if (dup && !dup.sample) {
        report.vocabSkipped += 1;
        continue;
      }
      const card = TA.vocab.add(state, { id: idFor(state.vocab, 'w', key), ...fields, note: v.note || '', tags: v.tags || [], date: cs.date, sessionId: s.id });
      Object.assign(card, { contentKey: key, contentHash: v.hash, contentOwned: true });
      TA.vocab.applyMedia(card, media);
      if (media.dict) card.contentDict = true;
      idxAdd(idx, card);
      report.vocabAdded += 1;
    }
  }

  function syncExercises(state, cs, s, report) {
    for (const e of cs.exercises || []) {
      const key = `e:${cs.id}:${e.id}`;
      if (ignored(state, key)) continue;
      const fields = {
        title: e.title,
        kind: e.kind || 'homework',
        scope: String(e.scope || 'mix'),
        dueDate: e.dueDate || '',
        instructions: e.instructions || '',
        questions: e.questions || [],
        passages: e.passages || [],
      };
      const total = e.total ?? (e.questions && e.questions.length ? e.questions.length : null);
      // Bài do trợ lý soạn thêm (origin 'tro-ly') hiện nhãn "Trợ lý soạn"; đề thi thử trên máy (exam); nguồn bỏ trường thì gỡ.
      // Lần thi dở (examRun) là của người học: không bao giờ bị đụng tới
      const origin = originOf(e);
      const exam = examOf(e);
      const setOrigin = (x) => {
        if (origin) x.origin = origin; else delete x.origin;
        if (exam) x.exam = exam; else delete x.exam;
      };
      const existing = state.exercises.find((x) => x.contentKey === key);
      if (existing) {
        if (existing.contentHash !== e.hash) {
          Object.assign(existing, fields, { contentHash: e.hash, updatedAt: new Date().toISOString() });
          setOrigin(existing);
          if (existing.status !== 'done') existing.total = total;
          refreshMistakes(state, existing);
          report.exercisesUpdated += 1;
          report.exercisesUpdatedIds.push(existing.id);
        }
        continue;
      }
      if (!s) continue; // buổi đã bị xoá trong ứng dụng: bài còn giữ vẫn nhận đáp án mới, không thêm bài mới
      const ex = TA.exercises.add(state, { id: idFor(state.exercises, 'ex', key), ...fields, total, date: cs.date, sessionId: s.id, status: 'todo' });
      Object.assign(ex, { instructions: fields.instructions, questions: fields.questions, passages: fields.passages });
      Object.assign(ex, { contentKey: key, contentHash: e.hash, contentOwned: true });
      setOrigin(ex);
      report.exercisesAdded += 1;
    }
  }

  /**
   * Định nghĩa bài chép chính tả từ nội dung (TA.dictations kiểm tra lại): tệp nghe hoặc video (media.path), YouTube
   * ("media": { "videoId" }, hoặc "youtubeId" kiểu cũ) hoặc giọng máy; câu mang chỉ số i theo thứ tự trong session.json.
   * Trường nguồn bỏ đi thì rỗng (bị gỡ).
   */
  function dictationFields(d) {
    const m = d.media && typeof d.media === 'object' ? d.media : {};
    const path = typeof m.path === 'string' ? m.path : '';
    const videoId = (typeof m.videoId === 'string' && m.videoId) || (typeof d.youtubeId === 'string' && d.youtubeId) || '';
    const media = d.source === 'youtube' && videoId ? { kind: 'video', videoId }
      : path ? { kind: TA.dictations.isVideoPath(path) ? 'video' : 'audio', path } : { kind: 'tts' };
    return {
      title: d.title || '',
      media,
      segments: (Array.isArray(d.segments) ? d.segments : []).map((x, i) => ({ ...x, i })),
      summary: d.summary || '', focus: d.focus || [], tags: d.tags || [], level: d.level || '',
    };
  }

  function syncDictations(state, cs, s, report) {
    if (!TA.dictations) return;
    for (const d of cs.dictations || []) {
      if (!d || typeof d !== 'object' || !d.id) continue;
      const key = `d:${cs.id}:${d.id}`;
      if (ignored(state, key)) continue;
      const existing = state.dictations.find((x) => x.contentKey === key);
      if (existing) {
        if (existing.contentHash !== d.hash) {
          // Giữ progress và overrides của người học; mục của câu không còn trong bài bị bỏ
          TA.dictations.update(state, existing.id, dictationFields(d));
          existing.contentHash = d.hash;
          report.dictationsUpdated += 1;
        }
        continue;
      }
      if (!s) continue; // buổi đã bị xoá trong ứng dụng: không thêm bài mới
      const rec = TA.dictations.add(state, {
        id: idFor(state.dictations, 'd', key), ...dictationFields(d), sessionId: s.id, source: { kind: 'content' }, contentKey: key, contentOwned: true,
      });
      rec.contentHash = d.hash;
      report.dictationsAdded += 1;
    }
  }

  const LETTERS = ['A', 'B', 'C', 'D'];
  // Giống quiz.js: bỏ dấu markdown nhưng giữ chỗ trống ___ và dấu =
  const plain = (md) => String(md || '').replace(/\*\*?|==|`|^#+\s*|^>\s*/gm, '').replace(/\s+/g, ' ').trim();

  /**
   * Đáp án (và lời giải của đề) trong sổ lỗi sai lấy theo khoá hiện tại của câu hỏi,
   * để khoá được sửa không để lại đáp án cũ; đáp án bị rút lại (null) thì để trống.
   * Thẻ ôn tạo từ lỗi đi theo. Không đụng `why`, `chosen`, `fixed` của người học.
   */
  function refreshMistakes(state, ex) {
    for (const m of ex.mistakes || []) {
      const q = m.qid && (ex.questions || []).find((x) => x.id === m.qid);
      if (!q) continue;
      const prev = { answer: m.answer, explain: m.explain };
      if (q.answer) {
        const L = String(q.answer).toUpperCase();
        const i = LETTERS.indexOf(L);
        m.answer = `(${L})${q.options && q.options[i] ? ` ${q.options[i]}` : ''}`;
      } else m.answer = '';
      if (m.explain !== undefined) m.explain = plain(q.explain);
      TA.exercises.refreshCard(state, m, prev);
    }
  }

  /**
   * Gỡ mục do đồng bộ tạo mà khoá đã biến mất khỏi một buổi vẫn còn trong content/
   * (sửa chính tả từ, đổi id bài). Chỉ gỡ khi người học chưa đụng tới: thẻ chưa ôn lần nào,
   * bài chưa làm, bài chép chính tả chưa chép câu nào và chưa sửa mốc. Buổi bị xoá khỏi content/
   * thì giữ nguyên. Chạy trước vòng đồng bộ để từ chuyển sang buổi khác không bị coi là trùng rồi mất.
   */
  function prune(state, content, report) {
    const ids = new Set(content.sessions.map((c) => c.id));
    const live = new Set();
    for (const c of content.sessions) {
      for (const v of c.vocab || []) live.add(`v:${c.id}:${U.fold(v.word)}`);
      for (const e of c.exercises || []) live.add(`e:${c.id}:${e.id}`);
      for (const d of c.dictations || []) if (d && d.id) live.add(`d:${c.id}:${d.id}`);
    }
    const stale = (x) => !!x.contentKey && !live.has(x.contentKey) && ids.has(x.contentKey.split(':')[1]);
    const empty = (o) => !o || typeof o !== 'object' || !Object.keys(o).length;
    const before = { v: state.vocab.length, e: state.exercises.length, d: state.dictations.length };
    state.dictations = state.dictations.filter((d) => !(stale(d) && empty(d.progress) && empty(d.overrides)));
    report.dictationsRemoved = before.d - state.dictations.length;
    // Thẻ người học đã thêm ảnh riêng (imageFile) cũng là đã đụng tới: giữ lại
    state.vocab = state.vocab.filter((c) => !(c.contentOwned && stale(c)
      && !(c.srs && (c.srs.reps || c.srs.last)) && !(c.note || '').trim() && !c.imageFile));
    // Bài có contentKey luôn do đồng bộ tạo (kể cả dữ liệu cũ chưa có cờ contentOwned); bài đang thi dở (examRun)
    // hay đang làm dở quiz (quizRun, P0-1) là đã đụng tới: không bị dọn khi nội dung đổi
    state.exercises = state.exercises.filter((e) => !(stale(e) && e.status === 'todo' && !e.examRun && !e.quizRun
      && !(e.attempts || []).length && !(e.mistakes || []).length
      && e.correct == null && e.predicted == null && e.minutes == null && !(e.note || '').trim()));
    report.vocabRemoved = before.v - state.vocab.length;
    report.exercisesRemoved = before.e - state.exercises.length;
  }

  /**
   * Chạy đồng bộ. Trả về báo cáo; `changed` = true nếu dữ liệu thay đổi.
   * Hàm thuần theo `state` — có thể kiểm thử ngoài trình duyệt (tools/test.mjs).
   */
  function sync(state, content, { force = false } = {}) {
    ensure(state);
    const report = {
      changed: false, sessionsAdded: [], sessionsUpdated: [], sessionsLinked: [], sessionsMerged: [], sessionsSameDay: [],
      vocabAdded: 0, vocabUpdated: 0, vocabSkipped: 0, vocabRemoved: 0,
      exercisesAdded: 0, exercisesUpdated: 0, exercisesRemoved: 0, exercisesUpdatedIds: [],
      dictationsAdded: 0, dictationsUpdated: 0, dictationsRemoved: 0,
    };
    if (!content || !Array.isArray(content.sessions)) return report;
    if (!force && state.contentSync.hash === content.hash) return report;

    prune(state, content, report);
    const idx = vocabIndex(state);
    for (const cs of content.sessions) {
      // s = null khi người học đã xoá buổi: từ, bài và bài chép chính tả còn giữ vẫn được cập nhật
      const s = syncSession(state, cs, report);
      syncVocab(state, cs, s, report, idx);
      syncExercises(state, cs, s, report);
      syncDictations(state, cs, s, report);
    }
    state.contentSync = { hash: content.hash, at: new Date().toISOString(), count: content.sessions.length };
    report.changed = true;
    return report;
  }

  function summarize(r) {
    const parts = [];
    if (r.sessionsAdded.length) parts.push(`${r.sessionsAdded.length} buổi học mới`);
    if (r.sessionsUpdated.length || r.sessionsLinked.length) parts.push(`${r.sessionsUpdated.length + r.sessionsLinked.length} buổi được cập nhật`);
    if (r.vocabAdded) parts.push(`${r.vocabAdded} từ mới`);
    if (r.vocabUpdated) parts.push(`${r.vocabUpdated} từ được sửa`);
    if (r.exercisesAdded) parts.push(`${r.exercisesAdded} bài tập mới`);
    if (r.exercisesUpdated) parts.push(`${r.exercisesUpdated} bài tập cập nhật`);
    if (r.dictationsAdded) parts.push(`${r.dictationsAdded} bài chép chính tả mới`);
    if (r.dictationsUpdated) parts.push(`${r.dictationsUpdated} bài chép chính tả cập nhật`);
    if (r.vocabRemoved) parts.push(`gỡ ${r.vocabRemoved} từ cũ`);
    if (r.exercisesRemoved) parts.push(`gỡ ${r.exercisesRemoved} bài tập cũ`);
    if (r.dictationsRemoved) parts.push(`gỡ ${r.dictationsRemoved} bài chép chính tả cũ`);
    if ((r.sessionsMerged || []).length) parts.push(`gộp ${r.sessionsMerged.length} buổi trống vào buổi đã đổi ngày`);
    if ((r.sessionsSameDay || []).length) parts.push(`${r.sessionsSameDay.length} ngày có hai buổi sau khi đổi ngày (chép ghi chú sang buổi bài học rồi xoá buổi thừa)`);
    return parts.join(', ');
  }

  const available = () => !!(window.TA_CONTENT && Array.isArray(window.TA_CONTENT.sessions));

  TA.content = { sync, summarize, ignore, available, ensure };
})(window.TA);
