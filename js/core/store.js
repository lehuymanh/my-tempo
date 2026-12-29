/**
 * Kho trạng thái duy nhất (TA.store.init / get / update / replace / reset).
 * Nâng schema: tăng SCHEMA và thêm migrations[SCHEMA]; domain đăng ký bằng onMigrate(n, fn).
 */
(function (TA) {
  'use strict';

  const SCHEMA = 4;

  function defaults() {
    const now = new Date().toISOString();
    return {
      version: SCHEMA,
      meta: { createdAt: now, updatedAt: now },
      settings: defaultSettings(),
      sessions: [],
      vocab: [],
      exercises: [],
      dictations: [],  // bài nghe chép chính tả (bản 4): { id, title, sessionId, source, media, segments, overrides, progress, … }
      notes: [],       // ghi chú tự do & nhật ký viết tiếng Anh: { id, kind, date, title, body, tags, targetWords, … }
      reviewLog: [],   // lượt ôn gần nhất, tối đa TA.srs.LOG_CAP: { t, c, g, i, p, r, k?, x? } (xem js/domain/srs.js)
      daily: {},       // tổng hợp theo ngày: { 'YYYY-MM-DD': { rv, ag, nw, sec } }
      contentSync: { hash: null, at: null },  // lần đồng bộ nội dung lớp gần nhất (data/content.js)
      contentIgnore: [],                      // khoá nội dung người học đã xoá — không thêm lại
    };
  }

  // Giá trị hợp lệ của cài đặt ôn tập và phát âm (dữ liệu sửa tay hoặc bản cũ được đưa về giá trị gần nhất)
  const ACCENTS = ['us', 'uk', 'au', 'ca'];
  const SPEEDS = [0.6, 0.8, 0.9, 1, 1.2];
  const SLOW_SPEEDS = [0.6, 0.7, 0.75, 0.8, 0.85, 0.9];   // nút "Nghe chậm" (Cài đặt → Phát âm)
  const EXTRA_CARDS = ['none', 'rev', 'listen', 'cloze', 'forms'];
  // Chép chính tả: gõ hết · chữ cái đầu · điền khuyết
  const DICTATION_MODES = ['full', 'first', 'cloze'];
  // Tên bảng quy đổi điểm thi thử (bảng do tầng domain giữ; tên không có bảng thì màn kết quả không ước tính)
  const SCALE_TABLE_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
  // Tra nhanh Merriam-Webster (js/features/mw.js): trang mở ra là Merriam-Webster hay bản Learner's
  const MW_SITES = ['mw', 'learners'];
  const HABIT_MINUTES = [5, 10, 15];
  const MOTION_MODES = ['full', 'subtle', 'off'];
  // Linh vật: khớp TA.linhVat.sach (js/domain/linh-vat.js); mã con lấy từ TA.dsLinhVat.
  const linhVatCon = () => ((TA.dsLinhVat && TA.dsLinhVat.con) || []).map((c) => c.ma);
  const linhVatDoiMa = (ma) => {
    const m = TA.dsLinhVat && TA.dsLinhVat.doi_ma;
    return typeof ma === 'string' && m && typeof m[ma] === 'string' ? m[ma] : ma;
  };
  const LINH_VAT_CO = [84, 116, 150];

  function defaultSettings() {
    return {
      name: '',
      targetScore: 750,
      targetSpeaking: 140,
      targetWriting: 140,
      baselineScore: null,
      examDate: '',
      classDays: [],        // getDay(): 1 = Thứ Hai … 0 = Chủ Nhật
      classTime: '19:00',
      weeklyGoals: { reviews: 150, newWords: 40, exercises: 3 },
      dailyNewLimit: 15,    // thẻ mới mỗi ngày (tính cả thẻ thêm)
      dailyReviewLimit: 200,
      srsAlgorithm: 'fsrs', // 'fsrs' | 'sm2'
      fsrs: { retention: 0.9, weights: null },  // mục tiêu nhớ 0,85–0,95; weights: 21 tham số riêng (null = mặc định)
      gradeButtons: 2,      // 2: Quên / Nhớ · 4: Quên / Khó / Được / Dễ
      extraCard: 'none',    // thẻ thứ hai của mỗi từ: 'none' | 'rev' | 'listen' | 'cloze' | 'forms'
      speech: defaultSpeech(),
      dictation: { speed: 1, mode: 'full', hints: true, showVideo: false },
      exam: { showEstimate: true, scaleTable: 'pltmax-2024', strict: true },
      dict: { online: false, autoLookup: false }, // online: tra Wiktionary, Datamuse (gửi từ ra mạng) chỉ khi bật
      mw: { fab: true, selection: true, site: 'mw' },
      habit: { cue: '', action: '', minMinutes: 5, reason: '' },
      // Đã đồng ý gửi tới Claude: nội dung tệp ("Nhờ AI soạn bài"); phần muốn luyện, mức điểm ("Nhờ AI tìm đề")
      ai: { composeConsent: false, findConsent: false },
      notices: [],          // thông báo một lần còn chờ người học đọc (vd. 'fsrs')
      theme: 'light',       // 'light' | 'dark' | 'system'
      motion: 'full',       // 'full' | 'subtle' | 'off'
      linhVat: { bat: true, con: linhVatCon()[0] || 'ket', co: 116, keu: true, anToi: '' },
      lastBackupAt: null,
      onboarded: false,
    };
  }

  const NEURAL_US = ['af_heart', 'af_bella', 'am_michael'];
  const NEURAL_UK = ['bf_emma', 'bm_george'];

  function defaultSpeech() {
    return {
      accent: 'us',            // 'us' | 'uk' | 'au' | 'ca' | 'rotate'
      speed: 1,                // 0,6 | 0,8 | 0,9 | 1 | 1,2
      slowSpeed: 0.9,          // nút "Nghe chậm": một trong SLOW_SPEEDS (kèm slowPicked: true khi người học tự chọn trong Cài đặt)
      allowOnline: false,      // giọng trực tuyến (gửi chữ tới Google/Microsoft)
      allowOnlineSentences: false, // cho phép giọng trực tuyến đọc cả câu ví dụ khi allowOnline bật
      preferRecordings: true,  // ưu tiên bản ghi người thật (vocab.audio) khi thẻ có bản ghi
      neural: true,            // Nhip.cmd: ưu tiên giọng neural Kokoro-82M offline khi đã tải model
      neuralVoices: { us: 'af_heart', uk: 'bf_emma' },
      autoIpa: false,          // Nhip.cmd: tự tìm phiên âm (Wiktionary, gửi từ tiếng Anh ra mạng) khi thêm từ chưa có phiên âm
      voices: { us: null, uk: null, au: null, ca: null },  // voiceURI người học chọn cho từng vùng
    };
  }

  /** Đưa cài đặt ôn tập, phát âm về giá trị hợp lệ (giữ nguyên giá trị đúng). */
  function cleanSettings(st) {
    const d = defaultSettings();
    const bool = (x, dflt) => (typeof x === 'boolean' ? x : dflt);
    const f = st.fsrs && typeof st.fsrs === 'object' ? st.fsrs : {};
    const r = Number(f.retention);
    st.fsrs = {
      retention: Number.isFinite(r) ? Math.round(Math.min(0.95, Math.max(0.85, r)) * 100) / 100 : d.fsrs.retention,
      weights: Array.isArray(f.weights) && f.weights.length ? f.weights : null,
    };
    if (!['fsrs', 'sm2'].includes(st.srsAlgorithm)) st.srsAlgorithm = d.srsAlgorithm;
    st.gradeButtons = Number(st.gradeButtons) === 4 ? 4 : 2;
    if (!EXTRA_CARDS.includes(st.extraCard)) st.extraCard = d.extraCard;
    const sp = st.speech && typeof st.speech === 'object' ? st.speech : {};
    // speechSlowRate: tên trường cũ trước đây; giữ lựa chọn rồi xoá trường
    const slow = [sp.slowSpeed, st.speechSlowRate].map(Number).find((v) => SLOW_SPEEDS.includes(v));
    delete st.speechSlowRate;
    const ds = defaultSpeech();
    const voices = sp.voices && typeof sp.voices === 'object' ? sp.voices : {};
    const nv = sp.neuralVoices && typeof sp.neuralVoices === 'object' ? sp.neuralVoices : {};
    st.speech = {
      accent: [...ACCENTS, 'rotate'].includes(sp.accent) ? sp.accent : ds.accent,
      speed: SPEEDS.includes(Number(sp.speed)) ? Number(sp.speed) : ds.speed,
      // 0,8 là mặc định trước 2026-12-22, được lưu tự động: chưa tự chọn thì theo mặc định mới
      slowSpeed: slow && (slow !== 0.8 || sp.slowPicked === true) ? slow : ds.slowSpeed,
      ...(sp.slowPicked === true ? { slowPicked: true } : {}),
      allowOnline: sp.allowOnline === true,
      allowOnlineSentences: sp.allowOnlineSentences === true,
      preferRecordings: bool(sp.preferRecordings, ds.preferRecordings),
      neural: bool(sp.neural, ds.neural),
      neuralVoices: {
        us: NEURAL_US.includes(nv.us) ? nv.us : ds.neuralVoices.us,
        uk: NEURAL_UK.includes(nv.uk) ? nv.uk : ds.neuralVoices.uk,
      },
      autoIpa: sp.autoIpa === true,
      voices: Object.fromEntries(ACCENTS.map((a) => [a, typeof voices[a] === 'string' && voices[a] ? voices[a] : null])),
    };
    st.notices = Array.isArray(st.notices) ? [...new Set(st.notices.filter((x) => typeof x === 'string'))] : [];
    // Bản 4: giá trị lạ về mặc định, giữ giá trị đúng
    const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
    const dc = obj(st.dictation), ex = obj(st.exam), di = obj(st.dict);
    st.dictation = {
      speed: SPEEDS.includes(Number(dc.speed)) ? Number(dc.speed) : d.dictation.speed,
      mode: DICTATION_MODES.includes(dc.mode) ? dc.mode : d.dictation.mode,
      hints: bool(dc.hints, d.dictation.hints),
      showVideo: dc.showVideo === true,
      ...(dc.youtubeConsent === true ? { youtubeConsent: true } : {}),   // chỉ lưu khi đã đồng ý
    };
    st.exam = {
      showEstimate: bool(ex.showEstimate, d.exam.showEstimate),
      scaleTable: typeof ex.scaleTable === 'string' && SCALE_TABLE_RE.test(ex.scaleTable) ? ex.scaleTable : d.exam.scaleTable,
      strict: bool(ex.strict, d.exam.strict),
    };
    st.dict = { online: di.online === true, autoLookup: di.autoLookup === true };
    st.ai = { composeConsent: obj(st.ai).composeConsent === true, findConsent: obj(st.ai).findConsent === true };
    const mw = obj(st.mw);
    st.mw = { fab: bool(mw.fab, d.mw.fab), selection: bool(mw.selection, d.mw.selection), site: MW_SITES.includes(mw.site) ? mw.site : d.mw.site };
    const hb = obj(st.habit);
    const strCap = (x, max = 160) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
    st.habit = {
      cue: strCap(hb.cue),
      action: strCap(hb.action),
      minMinutes: HABIT_MINUTES.includes(Number(hb.minMinutes)) ? Number(hb.minMinutes) : d.habit.minMinutes,
      reason: strCap(hb.reason, 200),
    };
    const cleanSWTarget = (v, dflt) => {
      if (v === null || v === undefined || v === '' || typeof v === 'boolean') return dflt;
      const n = Number(v);
      if (!Number.isFinite(n)) return dflt;
      return Math.round(Math.min(200, Math.max(0, n)) / 10) * 10;
    };
    st.targetSpeaking = cleanSWTarget(st.targetSpeaking, d.targetSpeaking);
    st.targetWriting = cleanSWTarget(st.targetWriting, d.targetWriting);
    if (!MOTION_MODES.includes(st.motion)) st.motion = d.motion;
    const lv = obj(st.linhVat);
    const lvCon = linhVatDoiMa(lv.con);
    const anToi = typeof lv.anToi === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(lv.anToi) && Number(lv.anToi.slice(0, 4)) >= 1970 && !Number.isNaN(Date.parse(lv.anToi)) && new Date(lv.anToi).toISOString().slice(0, 10) === lv.anToi ? lv.anToi : '';
    st.linhVat = {
      bat: bool(lv.bat, d.linhVat.bat),
      con: linhVatCon().includes(lvCon) ? lvCon : d.linhVat.con,
      co: LINH_VAT_CO.includes(Number(lv.co)) ? Number(lv.co) : d.linhVat.co,
      keu: bool(lv.keu, d.linhVat.keu),
      anToi,
    };
    // Đưa các trường hồ sơ/mục tiêu sai kiểu (tệp sao lưu sửa tay hoặc hỏng) về mặc định.
    const num = (x, lo, hi, dflt) => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : dflt);
    st.name = typeof st.name === 'string' ? st.name : d.name;
    st.examDate = typeof st.examDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(st.examDate) ? st.examDate : '';
    st.targetScore = num(st.targetScore, 10, 990, d.targetScore);
    st.baselineScore = num(st.baselineScore, 10, 990, null);
    st.classDays = Array.isArray(st.classDays) ? [...new Set(st.classDays.filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))] : [];
    st.classTime = typeof st.classTime === 'string' && (st.classTime === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(st.classTime)) ? st.classTime : d.classTime;
    const wg = obj(st.weeklyGoals);
    st.weeklyGoals = { ...wg, reviews: num(wg.reviews, 0, 1e6, d.weeklyGoals.reviews), newWords: num(wg.newWords, 0, 1e6, d.weeklyGoals.newWords), exercises: num(wg.exercises, 0, 1e6, d.weeklyGoals.exercises) };
    st.dailyNewLimit = num(st.dailyNewLimit, 0, 1e6, d.dailyNewLimit);
    st.dailyReviewLimit = num(st.dailyReviewLimit, 0, 1e6, d.dailyReviewLimit);
    return st;
  }

  /** migrations[n] nâng dữ liệu từ n-1 lên n */
  const migrations = {
    // 2: giao diện sáng là mặc định mới; 'system' cũ (mặc định trước đây) chuyển sang 'light'
    2: (s) => {
      if (s.settings && s.settings.theme === 'system') s.settings.theme = 'light';
      return s;
    },
    // 3: lịch ôn FSRS-6 thay SM-2 (ngày đến hạn giữ nguyên; trạng thái nhớ của thẻ do fsrs.js tính qua onMigrate(3)).
    // Chiều hỏi dùng chung một lịch ('auto' mặc định cũ, 'vi-en', 'mixed') thành thẻ Việt → Anh riêng, có lịch riêng;
    // 'en-vi' thì không có thẻ thêm. Người học đã ôn thẻ thì được báo một lần (settings.notices).
    3: (s) => {
      const st = s.settings && typeof s.settings === 'object' ? s.settings : (s.settings = {});
      const dir = st.reviewDirection;
      if (!st.extraCard) st.extraCard = dir === 'en-vi' ? 'none' : 'rev';
      delete st.reviewDirection;
      const reviewed = Array.isArray(s.vocab) && s.vocab.some((c) => c && c.srs && c.srs.last);
      if (!st.srsAlgorithm || st.srsAlgorithm === 'sm2') {
        st.srsAlgorithm = 'fsrs';
        if (reviewed) st.notices = [...(Array.isArray(st.notices) ? st.notices : []), 'fsrs'];
      }
      return s;
    },
    // 4: bài nghe chép chính tả (mảng mới, trống) và cài đặt chép chính tả, thi thử, từ điển (mặc định); dữ liệu cũ giữ nguyên
    4: (s) => {
      if (!Array.isArray(s.dictations)) s.dictations = [];
      const st = s.settings && typeof s.settings === 'object' ? s.settings : (s.settings = {});
      const d = defaultSettings();
      for (const k of ['dictation', 'exam', 'dict']) {
        if (!st[k] || typeof st[k] !== 'object' || Array.isArray(st[k])) st[k] = d[k];
      }
      return s;
    },
  };

  // Việc đổi dữ liệu do tầng trên đăng ký cho từng bản nâng: hooks[n] chạy ngay sau migrations[n]
  const hooks = {};
  function onMigrate(version, fn) {
    (hooks[version] = hooks[version] || []).push(fn);
  }

  function migrate(data) {
    let s = data;
    let v = Number(s.version) || 1;
    while (v < SCHEMA) {
      v += 1;
      if (migrations[v]) s = migrations[v](s);
      for (const fn of hooks[v] || []) {
        try { s = fn(s) || s; } catch (err) { console.error(`[store] migrate ${v}`, err); }
      }
      s.version = v;
    }
    return normalize(s);
  }

  /** Bổ sung trường thiếu để mã phía trên luôn nhận dữ liệu đủ hình dạng. */
  function normalize(s) {
    const d = defaults();
    const out = { ...d, ...s };
    out.meta = { ...d.meta, ...(s.meta || {}) };
    out.settings = cleanSettings({ ...d.settings, ...(s.settings || {}) });
    // Bỏ phần tử không phải đối tượng (tệp sửa tay, dữ liệu hỏng) để trang không vỡ
    for (const k of ['sessions', 'vocab', 'exercises', 'dictations', 'notes', 'reviewLog']) {
      out[k] = Array.isArray(out[k]) ? out[k].filter((x) => x && typeof x === 'object' && !Array.isArray(x)) : [];
    }
    if (!out.daily || typeof out.daily !== 'object') out.daily = {};
    if (!Array.isArray(out.contentIgnore)) out.contentIgnore = [];
    if (!out.contentSync || typeof out.contentSync !== 'object') out.contentSync = { hash: null, at: null };
    return out;
  }

  let state = null;
  let saveState = 'idle';
  let corrupt = null; // xem corrupted()
  // Đếm thế hệ thay đổi để tránh race khi ẩn/hiện tab nhanh: lần lưu cũ hoàn tất không được xoá trạng thái 'saving' của thao tác mới hơn
  let mutGen = 0;
  let savedGen = 0;
  let flushing = false;
  let listenersBound = false;
  // Chế độ máy chủ (js/core/remote.js): bộ theo dõi ghi lại bản ghi nào đổi trong mỗi lần sửa để chỉ gửi bản ghi đó
  let tracker = null;
  const view = () => (tracker ? tracker.root(state) : state);

  /** retry: chế độ máy chủ giữ thao tác chưa lưu và tự gửi lại (js/core/remote.js), giao diện báo "đang thử lại". */
  function setSaveState(st, err, retry = false) {
    saveState = st;
    TA.bus.emit('store:save', { state: st, error: err, retry });
  }

  let lastSaveError = '';
  const persistNow = async () => {
    const gen = mutGen;
    try {
      await TA.storage.main.save(state);
      if (gen > savedGen) savedGen = gen;
      if (mutGen === savedGen) setSaveState('saved');
    } catch (err) {
      console.error('[store] save failed', err);
      const quota = err && (err.name === 'QuotaExceededError' || err.code === 22);
      lastSaveError = err && err.userMessage ? err.userMessage : quota
        ? 'Bộ nhớ trình duyệt đã đầy. Hãy xuất sao lưu và xoá bớt tệp đính kèm.'
        : 'Không lưu được dữ liệu. Hãy xuất sao lưu ngay.';
      setSaveState('error', lastSaveError, !!(err && err.retry));
    }
  };
  const persist = TA.util.debounce(persistNow, 350);

  /** Lưu hết thay đổi (phát 'store:flush' trước) và chờ nơi lưu nhận xong; ném lỗi có userMessage nếu thất bại. */
  async function settle() {
    persist.cancel();
    TA.bus.emit('store:flush');
    persist.cancel();
    await persistNow();
    if (mutGen > savedGen || saveState === 'error') {
      const e = new Error('chưa lưu được dữ liệu');
      e.userMessage = lastSaveError || 'Chưa lưu được dữ liệu.';
      throw e;
    }
  }

  async function init() {
    let data = null;
    let loadFailed = false;
    let loadError = null;
    corrupt = null;
    try {
      data = await TA.storage.main.load();
    } catch (err) {
      loadFailed = true;
      loadError = err;
      console.error('[store] load failed', err);
      // Cất bản hỏng localStorage để cứu lại; phát store:corrupt và lưu lại cho app.js đọc sau init.
      if (TA.storage.main.name !== 'server') {
        corrupt = { key: null, at: new Date().toISOString() };
        try {
          const rawData = localStorage.getItem(TA.storage.main.key);
          if (rawData) {
            const key = `${TA.storage.main.key}:hong-${Date.now()}`;
            localStorage.setItem(key, rawData);
            corrupt.key = key;
          }
        } catch { /* bộ nhớ đầy vẫn phải khởi động được */ }
        TA.bus.emit('store:corrupt', corrupt);
      }
    }
    state = data ? migrate(data) : defaults();
    mutGen = 0;
    savedGen = 0;
    // Chế độ máy chủ: không ghi đè CSDL khi loadFailed; chỉ ghi cả khối khi trống hoặc nâng schema.
    if (typeof TA.storage.main.ready === 'function') await TA.storage.main.ready(state, { loaded: data, loadFailed, error: loadError });

    if (!listenersBound) {
      listenersBound = true;
      // Đồng bộ giữa các tab cùng mở ứng dụng (localStorage; chế độ máy chủ dùng SSE trong remote.js)
      if (TA.storage.main.name === 'localStorage') window.addEventListener('storage', async (e) => {
        if (e.key !== TA.storage.main.key || !e.newValue) return;
        // Đang có thay đổi cục bộ chưa ghi xong: không để sự kiện storage cũ ghi đè thao tác vừa phát sinh
        if (mutGen > savedGen || saveState === 'saving') return;
        try {
          persist.cancel();
          state = migrate(JSON.parse(e.newValue));
          savedGen = mutGen;
          TA.bus.emit('store:change', { reason: 'external' });
          TA.bus.emit('sync:state', { state: 'synced' });
        } catch { /* bỏ qua */ }
      });
      // Rời trang (F5, đóng tab) hoặc ẩn app trên điện thoại: ô gõ đang chờ ghi ('store:flush'),
      // rồi ghi ngay phần chưa lưu (cả phần lần trước gửi lỗi). pagehide/visibilitychange đáng tin hơn beforeunload trên di động.
      // Chế độ máy chủ: stash cất thao tác chưa được máy chủ nhận vào hộp thư đi, lần mở trang sau gửi lại.
      const flushAll = () => {
        if (!state || flushing) return;
        flushing = true;
        try {
          TA.bus.emit('store:flush');
          if (mutGen > savedGen || saveState === 'saving' || saveState === 'error') persist.flush();
          if (typeof TA.storage.main.stash === 'function') TA.storage.main.stash(state);
        } finally {
          flushing = false;
        }
      };
      window.addEventListener('pagehide', flushAll);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); });
      }
    }
    return state;
  }

  function get() { return state; }

  /** Lần init gần nhất gặp dữ liệu hỏng: { key (khoá đã cất bản hỏng, có thể null), at }; không thì null. */
  function corrupted() { return corrupt; }

  function update(mutator, opts = {}) {
    mutGen += 1;
    mutator(view());
    state.meta.updatedAt = new Date().toISOString();
    setSaveState('saving');
    persist();
    TA.bus.emit('store:change', { quiet: !!opts.quiet, reason: opts.reason || '' });
  }

  function replace(next, opts = {}) {
    const migrated = migrate(next);
    const before = saveState;
    persist.cancel();
    setSaveState('saving');
    let op;
    try {
      op = Promise.resolve(typeof TA.storage.main.replaceAll === 'function'
        ? TA.storage.main.replaceAll(migrated)
        : TA.storage.main.save(migrated));
    } catch (err) {
      op = Promise.reject(err);
    }
    return op.then(() => {
      mutGen += 1;
      savedGen = mutGen;
      state = migrated;
      setSaveState('saved');
      TA.bus.emit('store:change', { reason: 'replace' });
    }, (err) => {
      // report: false: nơi gọi tự báo lỗi (một lần), dữ liệu hiện tại còn nguyên nên không bật nhãn "Lỗi lưu"
      if (opts.report === false) setSaveState(before === 'error' ? 'error' : mutGen > savedGen ? 'saving' : 'saved');
      else setSaveState('error', (err && err.userMessage) || 'Không lưu được dữ liệu. Hãy xuất sao lưu ngay.');
      throw err;
    });
  }

  /** Xoá dữ liệu thì chữ viết dở giữ riêng ở trình duyệt cũng phải đi theo. */
  function dropLocalDrafts(prefixes) {
    try {
      const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
      for (const k of keys) if (k && prefixes.some((p) => k.startsWith(p))) localStorage.removeItem(k);
    } catch { /* bộ nhớ trình duyệt bị chặn */ }
  }

  /** Về trạng thái mặc định; opts { sw, backups, books, content } chỉ có nghĩa ở chế độ máy chủ. */
  async function reset(opts = {}) {
    const next = defaults();
    const main = TA.storage.main;
    let out = null;
    persist.cancel();
    if (typeof main.resetAll === 'function') out = await main.resetAll(next, opts);
    else if (typeof main.replaceAll === 'function') await main.replaceAll(next);
    else await main.save(next);
    dropLocalDrafts(TA.storage.mode !== 'server' || opts.sw ? ['nhip-toeic:note-draft:', 'nhip-sw-writing-draft:', 'nhip-sw-marker-draft:'] : ['nhip-toeic:note-draft:']);
    mutGen += 1;
    savedGen = mutGen;
    state = next;
    setSaveState('saved');
    TA.bus.emit('store:change', { reason: 'reset' });
    return out;
  }

  /** Chạy fn trên trạng thái (được theo dõi ở chế độ máy chủ) mà không lưu: dùng khi chỉ lưu nếu có đổi. */
  function track(fn) { return fn(view()); }

  /** Nhận trạng thái mới từ nơi khác (tab khác, máy chủ) mà không gửi lại. */
  function adopt(next, reason = 'external') {
    if (reason === 'external') {
      if (tracker && typeof tracker.pending === 'function' && tracker.pending() > 0) return false;
      if (!tracker && mutGen > savedGen) return false;
    }
    persist.cancel();
    state = migrate(next);
    savedGen = mutGen;
    if (tracker && typeof tracker.reset === 'function') tracker.reset();
    TA.bus.emit('store:change', { reason });
    if (reason === 'external') TA.bus.emit('sync:state', { state: 'synced' });
    return true;
  }

  TA.store = {
    SCHEMA, DICTATION_MODES, MOTION_MODES, defaults, defaultSettings, migrations, migrate, onMigrate,
    init, get, corrupted, update, replace, reset, track, adopt, settle,
    setTracker: (t) => { tracker = t || null; },
    // Gửi ngay (cũng là lần thử lại sau lỗi: giao diện báo "Đang lưu…" thay cho "Lỗi lưu" trong lúc gửi)
    saveNow: () => { if (saveState === 'error') setSaveState('saving'); persist.flush(); },
    get saveState() { return saveState; },
  };
})(window.TA);
