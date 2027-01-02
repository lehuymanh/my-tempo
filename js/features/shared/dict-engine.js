/** Bộ máy từ điển chung của ô tra và hộp Thêm/Sửa (TA.dictEngine): ghép nguồn, planFill, bốn tầng, thẻ MW chỉ xem. */
(function (TA) {
  'use strict';

  const U = TA.util;
  const { html, attr } = TA.h;

  const arr = (x) => (Array.isArray(x) ? x : []);
  const clean = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
  const rank = () => TA.dictRank;
  const limits = () => TA.dictRank.LIMITS;
  const cut = (s, n) => {
    const t = clean(s);
    if (t.length <= n) return t;
    const c = t.slice(0, n - 1);
    return `${c.slice(0, Math.max(c.lastIndexOf(' '), n - 30)).replace(/[,;:\s]+$/, '')}…`;
  };
  const posLabel = (p) => (p && TA.toeic.pos(p) ? TA.toeic.pos(p).label : '');
  const posFull = (p) => (p && TA.toeic.pos(p) ? TA.toeic.pos(p).full : 'chưa rõ từ loại');
  const srcName = (s) => (TA.dictView && TA.dictView.SOURCE[s]) || s || '';
  const UKW_LABEL = 'WikiPron · không ghi trọng âm';
  const GOV_LABEL = 'Văn bản chính phủ Anh · OGL v3.0';
  const GOV_CREDIT = 'Contains public sector information licensed under the Open Government Licence v3.0.';

  // ---------- Điền ô (đặc tả từ điển mục 2.2) ----------
  const FILL_KEYS = ['meaning', 'pos', 'example', 'ipa'];
  /** Quyết định điền bốn ô từ một nghĩa: { values, fill, ask, meaningLang }. */
  function planFill(sense, cur = {}, auto = {}, mode = 'vi') {
    const vi = clean(sense && sense.vi), en = clean(sense && sense.en);
    const useEn = !!en && (mode === 'en' || !vi);
    const ex = sense && sense.example;
    const src = {
      meaning: useEn ? cut(en, limits().enMax) : vi,
      pos: (sense && sense.pos) || '',
      example: clean(typeof ex === 'string' ? ex : ex && ex.en),
      ipa: clean(sense && sense.ipa),
    };
    const values = {}, fill = [], ask = [];
    for (const k of FILL_KEYS) {
      if (!src[k]) continue;
      values[k] = src[k];
      const now = clean(cur[k]);
      if (now === src[k]) continue;
      (!now || (auto[k] && now === clean(auto[k])) ? fill : ask).push(k);
    }
    const writesMeaning = fill.includes('meaning') || ask.includes('meaning');
    return { values, fill, ask, meaningLang: useEn && writesMeaning ? 'en' : '' };
  }
  /** Ô thực sự ghi theo lựa chọn: 'all' (Thay hết) | 'empty' (Chỉ điền ô trống) | false (Huỷ). */
  function applyFill(plan, choice) {
    const keys = !choice ? [] : choice === 'all' ? [...plan.fill, ...plan.ask] : plan.fill;
    const values = Object.fromEntries(keys.map((k) => [k, plan.values[k]]));
    return { values, meaningLang: values.meaning ? plan.meaningLang : '' };
  }
  /** Hoàn tác: chỉ trả lại ô lượt điền đã đổi mà chưa ai gõ tiếp. */
  function undoFill(before, written, current) {
    return Object.fromEntries(Object.keys(written).filter((k) => String(current[k] ?? '') === String(written[k])).map((k) => [k, before[k] ?? '']));
  }

  /** Nghĩa sẽ ghi vào thẻ: chữ người học gõ thắng, rồi theo chế độ Việt | Anh. */
  function planSave(sense, userVi, mode = 'vi') {
    const typed = clean(userVi);
    if (typed) return { meaning: typed };
    if (sense && sense.en && (mode === 'en' || !sense.vi)) return { meaning: mode === 'en' ? cut(sense.en, limits().enMax) : sense.en, meaningLang: 'en' };
    return { meaning: (sense && sense.vi) || '' };
  }

  // ---------- Ghép nguồn ----------
  /** Mục từ vựng của nội dung lớp khớp `word`, ưu tiên buổi đang xem. */
  function sessionHit(content, word, sessionId) {
    const list = (content && Array.isArray(content.sessions) && content.sessions) || [];
    for (const s of U.sortBy(list, (x) => (x.id === sessionId ? 0 : 1))) {
      const v = (s.vocab || []).find((x) => x && TA.vocab.sameWord(x.word, word));
      if (v) return { ...v, sessionId: s.id };
    }
    return null;
  }

  /** Từ lưu vào sổ: dạng biến đổi về từ gốc, chữ hoa đầu câu về chữ thường. */
  function headOf(word, core) {
    if (core && core.via === 'form') return core.lemma;
    return /^\p{Lu}[\p{Ll}' -]*$/u.test(word) && core && core.lemma === word.toLowerCase() ? core.lemma : word;
  }

  /** Giọng ưu tiên theo Cài đặt → Phát âm. */
  function accent() {
    try { return TA.store.get().settings.speech.accent === 'uk' ? 'uk' : 'us'; } catch { return 'us'; }
  }

  /** Nguồn của một phiên âm lấy từ view. */
  function ipaSourceOf(model, acc, value) {
    const v = model.view && model.view.pron;
    if (v && v[acc] === value && v[`${acc}Source`]) return v[`${acc}Source`];
    const core = model.core && model.core.pron;
    return core && arr(core[acc]).includes(value) ? (acc === 'us' ? 'cmudict' : 'britfone') : 'wiktionary';
  }
  /** Phiên âm được phép điền cho một từ loại (chỉ bản chắc trọng âm): { ipa, ipaSource, ipa2?, ipa2Source? }. */
  function ipaFor(model, pos, acc = accent()) {
    const byPos = (model.view && model.view.pron && model.view.pron.byPos) || {};
    const p = byPos[pos] || (model.view && model.view.pron) || null;
    if (!p || !p.safe) return {};
    const other = acc === 'us' ? 'uk' : 'us';
    const main = p[acc] ? acc : other;
    if (!p[main]) return {};
    const out = { ipa: p[main], ipaSource: ipaSourceOf(model, main, p[main]) };
    const second = main === 'us' ? 'uk' : 'us';
    if (p[second]) Object.assign(out, { ipa2: p[second], ipa2Source: ipaSourceOf(model, second, p[second]) });
    return out;
  }

  const sameText = (a, b) => U.fold(clean(a)) === U.fold(clean(b));

  /** true khi view trực tuyến đã có nghĩa tiếng Việt từ Wiktionary (để không lặp với bản Anh–Việt offline). */
  function hasOnlineWiktVi(view) {
    if (!view || typeof view !== 'object') return false;
    return arr(view.senses).some((s) => s && s.vi && (s.viSource === 'wiktionary' || s.viSource === 'vi-wiktionary'))
      || arr(view.looseVi).some((s) => s && s.vi && (s.source === 'wiktionary' || s.source === 'vi-wiktionary'));
  }

  /**
   * Gom mọi nguồn thành mô hình hiển thị: thẻ đã có → bài học → Nhịp TOEIC → Từ điển Hình ảnh → view từ điển.
   * senses: nghĩa mặc định; rest: nghĩa chỉ có tiếng Anh của từ loại đã có nghĩa Việt (mở bằng "Xem thêm").
   */
  function build(state, word, { sessionId = null, pos = '', core = null, learner = null, vd = null, content = null, view = null, sessionEx = null } = {}) {
    const head = headOf(word, core || (view && view.lemma && view.lemma !== word.toLowerCase() ? { via: 'form', lemma: view.lemma } : null));
    const card = state ? TA.vocab.findDuplicate(state, word) || (head !== word ? TA.vocab.findDuplicate(state, head) : null) : null;
    const hasWebVi = hasOnlineWiktVi(view);
    const offlineVi = !hasWebVi && core && arr(core.looseVi).length ? { looseVi: core.looseVi } : null;
    const v = view || (core ? rank().buildView({ core, vi: offlineVi, word: head, pos, online: 'none' }) : null);
    const mine = [], local = [], web = [];
    const make = (x) => ({ pos: '', tag: '', labels: [], en: '', enSource: '', viSource: '', example: null, ipa: '', ...x, vi: clean(x.vi), en: clean(x.en) });
    const push = (list, x) => {
      const s = make(x);
      if (!s.vi && !s.en) return;
      if (list.some((o) => sameText(o.vi || o.en, s.vi || s.en) && (list !== mine || o.pos === s.pos))) return;
      list.push(s);
    };
    if (card) {
      for (const c of [card, ...state.vocab.filter((x) => x !== card && TA.vocab.sameWord(x.word, card.word))]) {
        if (c.meaning) push(mine, { [c.meaningLang === 'en' ? 'en' : 'vi']: c.meaning, pos: c.pos, label: 'Sổ của bạn', src: 'card', cardId: c.id });
      }
    }
    const ex = (en, vi, source) => (clean(en) ? { en: clean(en), vi: clean(vi), source } : null);
    const hit = sessionHit(content, word, sessionId) || (head !== word ? sessionHit(content, head, sessionId) : null);
    if (hit) push(local, { vi: hit.meaning, viSource: 'tai-lieu', pos: hit.pos, label: 'Bài học', src: 'lesson', example: ex(hit.example, '', 'tai-lieu'), ipa: hit.ipa });
    for (const s of arr(learner && learner.senses)) {
      const first = arr(s.examples)[0];
      push(local, { vi: s.vi, viSource: 'nhip-toeic', pos: s.pos, tag: s.tag, label: 'Nhịp TOEIC', src: 'nhip', example: first ? ex(first.en, first.vi, 'nhip-toeic') : null });
    }
    if (vd && vd.vi) push(local, { vi: vd.vi, viSource: 'tai-lieu', pos: vd.pos, label: 'Từ điển Hình ảnh', src: 'visual', visual: vd, example: ex(vd.example, vd.exampleVi, 'tai-lieu') });

    for (const s of arr(v && v.senses)) {
      const twin = s.vi && local.find((o) => sameText(o.vi, s.vi) && (!o.pos || o.pos === s.pos));
      if (twin) {
        if (!twin.en && s.en) Object.assign(twin, { en: s.en, enSource: s.enSource, label: `${twin.label} · ${srcName(s.enSource)}` });
        if (!twin.example && s.example) twin.example = s.example;
        continue;
      }
      const names = [...new Set([s.vi && s.viSource, s.en && s.enSource].filter(Boolean).map(srcName))];
      push(web, { ...s, label: names.join(' · '), src: 'view' });
    }
    const leftoverCoreVi = [];
    if (!hasWebVi && view && core) {
      for (const cs of arr(core.senses)) {
        const cvi = clean(cs && cs.vi);
        if (!cvi) continue;
        const csrc = cs.viSource || 'wiktionary';
        const match = web.find((o) => !o.vi && (!o.pos || !cs.pos || o.pos === cs.pos) && o.en && cs.en && sameText(o.en, cs.en));
        if (match) {
          match.vi = cvi;
          match.viSource = csrc;
          match.label = [...new Set([csrc, match.enSource].filter(Boolean).map(srcName))].join(' · ');
        } else {
          leftoverCoreVi.push({ pos: cs.pos || '', vi: cvi, source: csrc });
        }
      }
    }
    // Thẻ không ghi từ loại, hoặc nghĩa không rõ từ loại, coi như đã có (luật sameWord)
    const open = [...local, ...web].filter((s) => !mine.some((m) => TA.vocab.sameWord({ word: head, pos: m.pos }, { word: head, pos: s.pos })));
    const hasVi = (s) => open.some((o) => o.vi && (!o.pos || !s.pos || TA.vocab.normPos(o.pos) === TA.vocab.normPos(s.pos)));
    const senses = [...mine, ...open.filter((s) => s.vi || !hasVi(s))];
    const rest = open.filter((s) => !s.vi && hasVi(s));

    const revKeys = new Set(arr(core && core.looseVi).filter((x) => x && x.reverse).map((x) => `${x.pos || ''}|${U.fold(clean(x.vi))}`));
    const loosePool = [...arr(v && v.looseVi)];
    if (!hasWebVi && view && core && (leftoverCoreVi.length || arr(core.looseVi).length)) {
      for (const l of [...leftoverCoreVi, ...arr(core.looseVi)]) {
        if (!l || !l.vi) continue;
        if (!loosePool.some((o) => sameText(o.vi, l.vi) && (!o.pos || !l.pos || o.pos === l.pos))) {
          loosePool.push({ pos: l.pos || '', vi: l.vi, source: l.source || l.viSource || 'wiktionary', ...(l.reverse ? { reverse: true } : {}) });
        }
      }
    }
    const loose = loosePool
      .filter((l) => ![...senses, ...rest].some((s) => sameText(s.vi, l.vi)))
      .slice(0, limits().sensesMax)
      .map((l) => (l.reverse || revKeys.has(`${l.pos || ''}|${U.fold(clean(l.vi))}`) ? { ...l, reverse: true } : l));
    const tabs = [...new Set([pos, ...[...senses, ...rest, ...loose].map((s) => s.pos)].filter(Boolean))]
      .filter((p) => [...senses, ...rest, ...loose].some((s) => s.pos === p)).slice(0, limits().tabsMax);

    const pr = (core && core.pron) || {};
    const vp = (v && v.pron) || {};
    const us = arr(pr.us).length ? arr(pr.us) : vp.us ? [vp.us] : [];
    const uk = arr(pr.uk).length ? arr(pr.uk) : vp.uk ? [vp.uk] : [];
    const extra = (v && v.extra) || {};
    const own = arr(learner && learner.phrases).map((p) => ({ text: clean(p.en), vi: clean(p.vi), source: 'nhip-toeic' }));
    if (vd && vd.collocation) own.unshift({ text: clean(vd.collocation), source: 'tai-lieu', vd: vd.id });
    const collocations = [...own, ...arr(extra.collocations)]
      .filter((c, i, all) => c.text && all.findIndex((o) => sameText(o.text, c.text)) === i).slice(0, limits().collocations);

    const model = {
      word, head: card ? card.word : head, lemma: (core && core.lemma) || (v && v.lemma) || head.toLowerCase(),
      card, core, view: v, senses, rest, loose, tabs,
      level: (v && v.level) || (core && core.level) || {},
      pron: { card: (card && card.ipa) || '', us, uk, ukw: uk.length ? [] : arr(pr.ukw).length ? arr(pr.ukw) : vp.ukw ? [vp.ukw] : [] },
      extra: { ...extra, collocations },
      also: arr((v && v.also && v.also.length ? v.also : core && core.also)),
      note: clean(learner && learner.note), learner, visual: vd,
      status: (v && v.status) || { online: 'none', missing: [] },
      examples: arr(sessionEx || (state && TA.dict && TA.dict.sessionExamples ? TA.dict.sessionExamples(word, state) : [])),
    };
    for (const s of [...senses, ...rest]) {
      if (s.ipa) continue;
      const got = ipaFor(model, s.pos);
      if (got.ipa) Object.assign(s, { ipa: got.ipa, ipaSource: got.ipaSource });
    }
    return model;
  }

  /** Khối dict ghi vào thẻ: chỉ nghĩa đã chọn, dạng từ, họ từ, 1 ví dụ, mức độ. */
  function cardDict(model, sense, today = U.todayISO()) {
    if (!model) return null;
    const d = { retrieved: today };
    const source = sense && (sense.enSource || sense.viSource);
    if (source) d.senses = [{ pos: sense.pos, en: sense.en, vi: sense.vi, viSource: sense.viSource, source }];
    const e = model.extra || {};
    if (e.forms) d.forms = e.forms;
    if (arr(e.family).length) d.family = e.family;
    if (sense && sense.example && sense.example.en) d.examples = [{ ...sense.example, source: sense.example.source || source }];
    if (Object.keys(model.level || {}).length) d.level = model.level;
    const out = TA.vocab.dictOf({ dict: d });
    return out && Object.keys(out).some((k) => k !== 'retrieved') ? out : null;
  }

  // ---------- Dán câu ----------
  const OUTLETS = [['economist.com', 'The Economist'], ['ft.com', 'Financial Times'], ['theguardian.com', 'The Guardian'], ['nytimes.com', 'The New York Times'],
    ['bbc.com', 'BBC'], ['bbc.co.uk', 'BBC'], ['hbr.org', 'Harvard Business Review']];
  /** Tên báo suy từ link; lạ thì giữ tên miền; không đọc được thì ''. */
  function outletOf(url) {
    let host = '';
    try { host = new URL(clean(url)).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; }
    const hit = OUTLETS.find(([d]) => host === d || host.endsWith(`.${d}`));
    return hit ? hit[1] : host;
  }
  /** Lỗi chặn lưu và lời nhắc của ô "Dán câu và link". */
  function pasteProblem({ sentence = '', url = '', year = '' } = {}, forms = []) {
    const s = clean(sentence), u = clean(url), y = clean(year);
    let error = '';
    if (!s) error = 'Dán một câu tiếng Anh trước đã.';
    else if (s.length > 260) error = 'Câu dài quá 260 ký tự. Cắt bớt rồi lưu.';
    else if (u && !(/^https:\/\/[^\s]+$/i.test(u) && TA.util.normalizeLink(u).ok)) error = 'Link phải bắt đầu bằng https://';
    else if (y && !/^(19|20)\d{2}$/.test(y)) error = 'Năm gồm 4 chữ số, hoặc để trống.';
    const has = forms.some((f) => f && new RegExp(`(?<![\\p{L}])${String(f).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'iu').test(s));
    return { error, warn: s && !has ? 'Câu chưa có dạng của từ này. Vẫn lưu được, nhưng không dùng làm thẻ điền chỗ trống.' : '' };
  }
  const formsOf = (model) => {
    const all = model.core && model.core.forms && model.core.forms.all;
    const own = Object.entries((model.extra && model.extra.forms) || {}).filter(([k]) => k !== 'source').map(([, v]) => v);
    return [...new Set([model.head, model.word, model.lemma, ...arr(all), ...own, ...(TA.vocab.inflections ? arr(TA.vocab.inflections(model.head)) : [])])].filter(Boolean);
  };

  // ---------- Mạng: GOV.UK, Merriam-Webster (chỉ giữ trong RAM) ----------
  const online = () => !!(TA.wordTools && TA.wordTools.available()) && !(typeof navigator !== 'undefined' && navigator && navigator.onLine === false);
  async function getJson(url) {
    const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(limits().dictTimeoutMs) : undefined;
    const r = await fetch(url, { credentials: 'same-origin', signal });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    return j;
  }
  const pressCache = new Map();
  /** Câu GOV.UK của một từ; lỗi hay mất mạng thì []. */
  async function press(word) {
    const w = clean(word).toLowerCase();
    if (!w || !online()) return [];
    if (!pressCache.has(w)) {
      try {
        const j = await getJson(`/api/press?${new URLSearchParams({ w })}`);
        pressCache.set(w, arr(j.items).slice(0, limits().pressMax));
      } catch { return []; }
    }
    return pressCache.get(w);
  }
  let keys = null;
  /** → true khi máy chủ có khoá MW (bản Learner's hoặc Collegiate). */
  async function mwAvailable() {
    if (!online()) return false;
    if (!keys) {
      try { keys = (await getJson('/api/mw')).hasKey || {}; } catch { return false; }
    }
    return !!(keys.learners || keys.collegiate);
  }
  const mwCache = new Map();
  /** Mục MW của một từ: { data } | { error }. */
  async function mwLookup(word) {
    const w = clean(word).toLowerCase();
    if (mwCache.has(w)) return { data: mwCache.get(w) };
    try {
      const data = await getJson(`/api/mw?${new URLSearchParams({ w })}`);
      mwCache.set(w, data);
      return { data };
    } catch (e) {
      return { error: /[À-ỹĐđ]/.test(e.message) ? e.message : 'Không tra được Merriam-Webster. Kiểm tra mạng rồi thử lại.' };
    }
  }
  let player = null;
  /** Phát âm MW qua máy chủ. */
  function playMw(f) {
    if (!f || typeof Audio !== 'function') return;
    if (player) player.pause();
    player = new Audio(`/api/mw/audio?${new URLSearchParams({ f })}`);
    const p = player.play();
    if (p && p.catch) p.catch(() => TA.ui.toast('Không phát được âm thanh Merriam-Webster', { type: 'info' }));
  }
  const MW_POS = { noun: 'n', verb: 'v', adjective: 'adj', adverb: 'adv', preposition: 'prep', conjunction: 'conj', 'phrasal verb': 'phr' };

  /** Trang MW người học chọn trong Cài đặt. */
  const mwSite = () => { try { return TA.store.get().settings.mw.site; } catch { return 'mw'; } };

  const speakGroup = (word) => (TA.ui && TA.ui.canSpeak && TA.ui.canSpeak()
    ? html`<span class="speak-group" data-speak-scope>${['us', 'uk'].map((a) => html`<button type="button" class="btn btn--ghost btn--sm speak-accent" data-action="speak" data-text="${word}" data-kind="word" data-accent="${a}" aria-label="Nghe giọng ${a === 'us' ? 'Mỹ' : 'Anh'} “${word}”">${a.toUpperCase()}</button>`)}</span><span class="speak-note" data-speak-note hidden></span>` : '');

  // ---------- Bảng điều khiển ----------
  /** Trạng thái và bốn tầng của một lượt tra. mode: 'lookup' (ô tra) | 'dialog' (hộp Thêm/Sửa). */
  function panel({ mode = 'lookup', redraw = () => {} } = {}) {
    const lookup = mode === 'lookup';
    const senseAttr = lookup ? 'data-lk-sense' : 'data-dict-sense';
    const ui = { tab: '', expanded: false, pick: -1, loose: null, quotes: false, more: false, paste: null, pasted: null, source: 'open', mwKey: false, mw: null, press: [], touched: false };
    let model = null;

    const fillMode = () => { try { return TA.store.get().settings.dict.fillMode === 'en' ? 'en' : 'vi'; } catch { return 'vi'; } };
    const all = () => (model ? [...model.senses, ...model.rest] : []);
    const inTab = (s) => !ui.tab || !s.pos || s.pos === ui.tab;
    const pool = () => all().filter(inTab);
    const visible = () => {
      if (ui.expanded) return pool().slice(0, limits().sensesMax);
      const main = (model ? model.senses : []).filter(inTab);
      return (main.length ? main : pool()).slice(0, limits().sensesShown);
    };
    // Từ loại chỉ có nghĩa OEWN thì không chọn sẵn: người học phải tự bấm
    const defaultPick = () => {
      const first = visible()[0];
      return !first || pool().every((s) => s.enSource === 'oewn') ? -1 : all().indexOf(first);
    };

    /** Nhận mô hình mới; cùng từ thì giữ tab và nghĩa người học đã chọn. */
    function set(next) {
      const word = model && model.word;
      const prev = ui.touched && ui.loose == null ? all()[ui.pick] : null;
      model = next;
      if (!model) return;
      const same = model.word === word;
      if (!same) Object.assign(ui, { expanded: false, quotes: false, more: false, paste: null, pasted: null, source: 'open', mw: null, press: [], touched: false, loose: null });
      if (!same || !ui.touched || !model.tabs.includes(ui.tab)) ui.tab = model.tabs[0] || '';
      if (ui.loose != null && model.loose[ui.loose]) return;
      ui.loose = null;
      const at = same && prev ? all().findIndex((s) => s.pos === prev.pos && sameText(s.vi || s.en, prev.vi || prev.en)) : -1;
      ui.pick = at >= 0 ? at : defaultPick();
    }
    const sense = () => (ui.loose != null && model ? { ...model.loose[ui.loose], vi: model.loose[ui.loose].vi, viSource: model.loose[ui.loose].source, en: '', example: null } : all()[ui.pick] || null);
    function choose(i) {
      const s = all()[i];
      if (!s) return false;
      if (s.pos && model.tabs.includes(s.pos)) ui.tab = s.pos;
      Object.assign(ui, { pick: i, loose: null, touched: true });
      return true;
    }
    /** Phím 1–3: thẻ thứ n đang thấy. */
    const chooseNth = (n) => { const s = visible()[n]; return !!s && choose(all().indexOf(s)); };
    function setTab(p) {
      if (!model || !model.tabs.includes(p)) return;
      Object.assign(ui, { tab: p, expanded: false, loose: null, touched: true });
      ui.pick = defaultPick();
    }

    // ----- Vẽ -----
    const seg = (label, name, items, on) => html`<span class="de-seg" role="group" aria-label="${label}">${items.map(([value, text]) => html`<button type="button" class="de-seg__btn" data-de-${name}="${value}" aria-pressed="${value === on}">${text}</button>`)}</span>`;
    function chips() {
      const l = (model && model.level) || {};
      const list = [l.cefr, ...['ngsl', 'tsl', 'bsl', 'nawl'].map((k) => (l[k] ? `${k.toUpperCase()} #${l[k]}` : ''))].filter(Boolean);
      return list.length ? html`<span class="chip chip--outline level-chip" title="${TA.views ? TA.views.levelTitle(l) : ''}"><span class="sr-only">Mức độ: </span>${list.join(' · ')}</span>` : '';
    }
    const tools = () => html`<div class="de-tools">${ui.source === 'open' ? html`${chips()}${seg('Ngôn ngữ nghĩa', 'fill', [['vi', 'Việt'], ['en', 'Anh']], fillMode())}` : ''}${ui.mwKey ? seg('Nguồn từ điển', 'source', [['open', 'Nguồn mở'], ['mw', 'MW']], ui.source) : ''}</div>`;
    const tabs = () => (model && model.tabs.length > 1 ? html`<div class="de-tabs" role="tablist" aria-label="Từ loại">${model.tabs.map((p) => html`<button type="button" role="tab" class="de-tab" data-de-tab="${p}" aria-selected="${p === ui.tab}" tabindex="${p === ui.tab ? 0 : -1}" title="${posFull(p)}">${posLabel(p)}</button>`)}</div>` : '');
    function pron(cardIpa = '') {
      const p = model.pron;
      const own = (model.view && model.view.pron && model.view.pron.byPos && model.view.pron.byPos[ui.tab]) || {};
      const us = own.us ? [own.us] : p.us, uk = own.uk ? [own.uk] : p.uk;
      const list = (xs) => html`<span class="lk__ipa" lang="en">${xs.slice(0, 2).join(', ')}</span>`;
      const unsure = !cardIpa && model.status.online === 'none' && (us.length || uk.length) && !(own.safe);
      return html`<div class="lk__pron">
        ${cardIpa ? html`<span class="lk__ipa" lang="en">${cardIpa}</span>` : html`${us.length ? html`<span>Mỹ ${list(us)}</span>` : ''}${uk.length ? html`<span>Anh ${list(uk)}</span>` : ''}${!uk.length && p.ukw.length ? html`<span>Anh ${list(p.ukw)} <span class="lk__dim">${UKW_LABEL}</span></span>` : ''}`}
        ${speakGroup(model.head)}
        ${unsure ? html`<span class="lk__dim de-pron__note">Cần mạng để chọn đúng trọng âm</span>` : ''}
      </div>`;
    }

    const exampleHtml = (s) => (s.example && s.example.en ? html`<p class="de-sense__ex"${s.visual ? html` data-dict-vd-example="${s.visual.id}"` : ''}><span lang="en">${s.example.en}</span>${s.example.vi ? html` <span class="lk__dim">${s.example.vi}</span>` : ''}</p>` : '');
    const visualHtml = (s) => (s.visual && s.visual.crop ? html`<div class="dict-visual"><img class="dict-visual__img" src="${s.visual.crop.src}" alt="Minh hoạ cho “${model.head}”" decoding="async"><a class="xs" href="${TA.visualDict.pageHref(s.visual)}">Xem trang sách</a></div>` : '');
    function senses({ saved = false } = {}) {
      const list = visible();
      const mode2 = fillMode();
      const numbered = !saved && (list.length > 1 || ui.pick < 0);
      const card = (s, n) => {
        const i = all().indexOf(s);
        const useEn = !!s.en && (mode2 === 'en' || !s.vi);
        const body = html`<span class="de-sense__body">
          <span class="de-sense__main"><span lang="${useEn ? 'en' : 'vi'}">${useEn ? s.en : s.vi}</span>${useEn && !s.vi ? html` <span class="dict-lang">tiếng Anh</span>` : ''}</span>
          ${s.vi && s.en ? html`<span class="de-sense__sub" lang="${useEn ? 'vi' : 'en'}">${useEn ? s.vi : s.en}</span>` : ''}
          <span class="de-sense__src">${[posLabel(s.pos), s.tag, s.label].filter(Boolean).join(' · ')}</span>
        </span>`;
        return lookup
          ? html`<li class="de-sense"${attr('data-picked', i === ui.pick && ui.loose == null)}>
              <button type="button" class="de-sense__pick" ${senseAttr}="${i}" aria-pressed="${i === ui.pick && ui.loose == null}">${numbered && n < 3 ? html`<kbd>${n + 1}</kbd>` : ''}${body}</button>
              ${exampleHtml(s)}${visualHtml(s)}
              ${!saved && s.src !== 'card' ? html`<button type="button" class="link-btn de-sense__act" data-de-save="${i}">Lưu nghĩa này</button>` : ''}
            </li>`
          : html`<li class="de-sense"${attr('data-picked', i === ui.pick && ui.touched)}>${body}${exampleHtml(s)}${visualHtml(s)}
              <button type="button" class="btn btn--sm de-sense__act" ${senseAttr}="${i}">Chọn nghĩa này</button></li>`;
      };
      const rest = pool().slice(0, limits().sensesMax).length - list.length;
      const loose = model.loose.filter(inTab);
      return html`${list.length ? html`<ul class="de-senses">${list.map(card)}</ul>` : ''}
        ${rest > 0 ? html`<button type="button" class="link-btn" data-de-more>Xem thêm (${rest} nghĩa)</button>` : ''}
        ${loose.length ? html`<div class="de-loose"><p class="de-label">Nghĩa Việt chưa khớp</p><ul>${loose.map((l) => {
          const i = model.loose.indexOf(l);
          return html`<li><span lang="vi">${l.vi}</span>${l.reverse ? html` <span class="dict-lang dict-lang--soft" title="Suy ngược từ mục từ tiếng Việt có chú nghĩa đúng bằng từ này">suy ngược</span>` : ''} <span class="dict-src">${srcName(l.source)}</span> <button type="button" class="link-btn" data-de-loose="${i}" aria-pressed="${ui.loose === i}">Dùng</button></li>`;
        })}</ul></div>` : ''}`;
    }

    /** Câu trích theo thứ tự đã dán → bài học → GOV.UK. */
    function quoteList() {
      const out = [];
      const add = (q) => { if (q.sentence && !out.some((o) => rank().isDuplicate(o.sentence, q.sentence))) out.push(q); };
      const kept = ui.pasted ? [ui.pasted] : [];
      for (const c of [...kept, ...arr(model.card && model.card.contexts).filter((c) => c.source && c.source.kind === 'press')]) add({ sentence: c.sentence, kind: 'press', source: c.source || {} });
      for (const x of model.examples) add({ sentence: x.en, kind: 'lesson', from: x.from });
      for (const x of ui.press) add({ sentence: x.sentence || x.en, kind: 'gov', source: { kind: 'press', origin: 'auto', url: x.url, outlet: x.outlet || 'GOV.UK', title: x.title, published: x.published, license: 'OGL-3.0' } });
      return out;
    }
    const link = (url, text) => {
      const safe = TA.util.safeUrl(url || '');
      return url && safe !== '#' ? html` <a href="${safe}" target="_blank" rel="noopener noreferrer">${text}</a>` : '';
    };
    function quotes() {
      const list = quoteList();
      const shown = list.slice(0, ui.quotes ? limits().pressMax : limits().pressShown);
      const p = ui.paste;
      const note = p ? pasteProblem(p, formsOf(model)).warn : '';
      return html`<div class="de-quotes">
        <div class="de-quotes__head"><span class="de-label">Câu trích</span><button type="button" class="link-btn" data-de-paste aria-expanded="${!!p}">Dán câu và link</button></div>
        ${shown.map((q, i) => html`<figure class="de-quote">
          <blockquote lang="en">${q.sentence}</blockquote>
          <figcaption>${q.kind === 'gov' ? html`${GOV_LABEL}${q.source.published ? ` · ${q.source.published}` : ''}${link(q.source.url, 'Trang gốc')}<span lang="en" class="de-quote__credit">${GOV_CREDIT}</span>`
            : q.kind === 'lesson' ? html`Từ bài học của bạn${q.from ? ` · ${q.from}` : ''}`
              : html`Bạn đã dán${q.source.outlet ? ` · ${q.source.outlet}` : ''}${q.source.published ? ` · ${q.source.published}` : ''}${link(q.source.url, 'Mở bài')}`}
          ${lookup ? '' : html` <button type="button" class="link-btn" data-de-quote="${i}">Dùng câu này</button>`}</figcaption>
        </figure>`)}
        ${list.length > shown.length && !ui.quotes ? html`<button type="button" class="link-btn" data-de-quotes>Thêm câu</button>` : ''}
        ${p ? html`<div class="de-paste">
          <label class="de-paste__full"><span>Câu</span><textarea class="input" rows="2" maxlength="260" lang="en" data-de-field="sentence">${p.sentence}</textarea></label>
          <label class="de-paste__full"><span>Link (https)</span><input class="input" type="url" inputmode="url" data-de-field="url" value="${p.url}" autocomplete="off"></label>
          <label><span>Tên báo</span><input class="input" data-de-field="outlet" value="${p.outlet}" autocomplete="off" maxlength="80"></label>
          <label><span>Năm</span><input class="input" inputmode="numeric" maxlength="4" data-de-field="year" value="${p.year}" autocomplete="off"></label>
          <p class="lk__note de-paste__full" data-de-paste-note role="status"${attr('hidden', !note)}>${note}</p>
          <div class="de-paste__full row-wrap"><button type="button" class="btn btn--sm" data-de-paste-save>Lưu câu</button><button type="button" class="btn btn--ghost btn--sm" data-de-paste-cancel>Huỷ</button></div>
        </div>` : ''}
      </div>`;
    }

    function more() {
      const e = model.extra;
      const rows = [];
      const row = (label, body) => html`<div><dt>${label}</dt><dd>${body}</dd></div>`;
      const en = (xs) => html`${xs.map((x, i) => html`${i ? ', ' : ''}<span lang="en">${x}</span>`)}`;
      if (e.forms) rows.push(row('Dạng từ', html`<span lang="en">${TA.dictView.formsText(e.forms)}</span> <span class="dict-src">${srcName(e.forms.source)}</span>`));
      if (arr(e.family).length) rows.push(row('Họ từ', html`${e.family.slice(0, limits().family).map((f, i) => html`${i ? ' · ' : ''}<span lang="en">${f.word}</span> <i class="dict-pos-inline">${posLabel(f.pos)}</i>`)}`));
      if (arr(e.synonyms).length) rows.push(row('Đồng nghĩa', en(e.synonyms.slice(0, limits().synonyms))));
      if (arr(e.antonyms).length) rows.push(row('Trái nghĩa', en(e.antonyms.slice(0, limits().antonyms))));
      if (e.collocations.length) {
        rows.push(row('Cụm từ', html`<ul class="dict-list">${e.collocations.map((c, i) => html`<li class="de-colloc"><span><span lang="en">${c.text}</span>${c.vi ? html` <span class="lk__dim">${c.vi}</span>` : ''} <span class="dict-src">${srcName(c.source)}</span></span>
          <button type="button" class="link-btn de-plus" data-de-colloc="${i}"${c.vd ? html` data-dict-vd-colloc="${c.vd}"` : ''} aria-label="Lưu cụm “${c.text}”">+</button></li>`)}</ul>`));
      }
      if (model.note) rows.push(row('Lưu ý sử dụng', model.note));
      const mwUrl = TA.mw && !(TA.mw.locked && TA.mw.locked()) ? TA.mw.urlFor(model.head, mwSite()) : '';
      return html`<details class="de-more"${attr('open', ui.more)}><summary>Mở rộng: dạng từ · họ từ · cụm từ${e.collocations.length ? ` (${e.collocations.length})` : ''}</summary>
        ${rows.length ? html`<dl class="dict-facts">${rows}</dl>` : ''}
        ${TA.dictView.extBar(model.head, { speak: false })}
        ${mwUrl ? html`<p class="small"><a class="de-more__mw" href="${mwUrl}" target="_blank" rel="noopener noreferrer">Mở MW ↗</a></p>` : ''}
      </details>`;
    }

    function mw() {
      const m = ui.mw || { loading: true };
      const set2 = m.data && m.data.set === 'collegiate' ? 'collegiate' : 'learners';
      const url = `${set2 === 'collegiate' ? 'https://www.merriam-webster.com/dictionary/' : 'https://www.britannica.com/dictionary/'}${encodeURIComponent(model.head.toLowerCase())}`;
      let left = limits().mwSensesMax;
      const entries = arr(m.data && m.data.entries).map((e) => {
        const list = arr(e.senses).slice(0, left);
        left -= list.length;
        return { ...e, senses: list };
      }).filter((e) => e.senses.length);
      const first = entries[0];
      return html`<section class="de-mw" aria-label="Merriam-Webster">
        <div class="de-mw__head"><a href="${url}" target="_blank" rel="noopener noreferrer"><img class="de-mw__logo" src="assets/mw-logo.svg" width="50" height="50" alt="Merriam-Webster"></a>
          <span><span lang="en">${set2 === 'collegiate' ? 'Merriam-Webster’s Collegiate Dictionary' : 'Merriam-Webster’s Learner’s Dictionary'}</span><a class="de-mw__site" href="${url}" target="_blank" rel="noopener noreferrer">Mở trên trang Merriam-Webster ↗</a></span></div>
        ${m.loading ? html`<p class="lk__note" role="status">Đang tra Merriam-Webster…</p>` : ''}
        ${m.error ? html`<p class="lk__note" role="alert">${m.error}</p>` : ''}
        ${entries.map((e) => html`<div class="de-mw__entry" lang="en">
          <p class="de-mw__hw"><b>${e.hw}</b> <i>${e.pos}</i>${e.ipa ? html` <span class="lk__ipa">${e.ipa}</span>` : ''}${e.audio ? html` <button type="button" class="btn btn--ghost btn--sm" data-de-mw-audio="${e.audio}" aria-label="Nghe “${e.hw}” (Merriam-Webster)" lang="vi">Nghe</button>` : ''}</p>
          <ol>${e.senses.map((s) => html`<li>${s.def}${s.example ? html`<span class="de-mw__ex">${s.example}</span>` : ''}</li>`)}</ol>
        </div>`)}
        ${m.data && !entries.length ? html`<p class="lk__note">Merriam-Webster không có mục này.${arr(m.data.suggestions).length ? html` Gợi ý: <span lang="en">${m.data.suggestions.slice(0, 5).join(', ')}</span>` : ''}</p>` : ''}
        ${m.loading ? '' : html`<div class="row-wrap"><button type="button" class="btn btn--sm btn--primary" data-de-mw-add="${(first && MW_POS[first.pos]) || ''}">Thêm từ này</button></div>
        <p class="lk__note">Chỉ để xem: Nhịp không lưu nghĩa hay ví dụ của Merriam-Webster.</p>`}
      </section>`;
    }

    // ----- Sự kiện -----
    async function loadMw() {
      const word = model.head;
      if (!ui.mw || ui.mw.error) ui.mw = { loading: true };
      redraw();
      const got = await mwLookup(word);
      if (!model || model.head !== word) return;
      ui.mw = got;
      redraw();
    }
    /** Hỏi máy chủ có khoá MW không; có thì hiện bộ chọn nguồn. */
    async function loadKeys() {
      const has = await mwAvailable();
      if (has !== ui.mwKey) { ui.mwKey = has; redraw(); }
    }
    async function loadPress() {
      const word = model.head;
      const items = await press(word);
      if (!model || model.head !== word || !items.length) return;
      ui.press = items;
      redraw();
    }

    /**
     * Xử lý bấm vào điều khiển của bộ máy. → null (không phải của bộ máy) | { type: 'ui' } (đã tự vẽ lại) |
     * { type: 'choose'|'save'|'loose'|'colloc'|'quote'|'paste'|'mw-add'|'mode'|'source', … }.
     */
    function click(t) {
      if (!model || !t || !t.closest) return null;
      const hit = (name) => t.closest(`[data-de-${name}]`);
      const done = (out = { type: 'ui' }) => { redraw(); return out; };
      const pick = t.closest(`[${senseAttr}]`);
      if (pick) {
        const i = Number(pick.dataset[lookup ? 'lkSense' : 'dictSense']);
        return choose(i) ? done({ type: 'choose', sense: all()[i] }) : { type: 'ui' };
      }
      let b;
      if ((b = hit('save'))) return choose(Number(b.dataset.deSave)) ? done({ type: 'save', sense: sense() }) : { type: 'ui' };
      if ((b = hit('tab'))) { setTab(b.dataset.deTab); return done(); }
      if (hit('more')) { ui.expanded = true; return done(); }
      if (hit('quotes')) { ui.quotes = true; return done(); }
      if ((b = hit('loose'))) {
        Object.assign(ui, { loose: Number(b.dataset.deLoose), touched: true });
        return done({ type: 'loose', sense: sense() });
      }
      if ((b = hit('fill'))) {
        const value = b.dataset.deFill === 'en' ? 'en' : 'vi';
        TA.store.update((s) => { s.settings.dict = { ...s.settings.dict, fillMode: value }; }, { quiet: true });
        return done({ type: 'mode' });
      }
      if ((b = hit('source'))) {
        ui.source = b.dataset.deSource === 'mw' ? 'mw' : 'open';
        if (ui.source === 'mw') loadMw(); else redraw();
        return { type: 'source', value: ui.source };
      }
      if ((b = hit('mw-audio'))) { playMw(b.dataset.deMwAudio); return { type: 'ui' }; }
      if ((b = hit('mw-add'))) return { type: 'mw-add', word: model.head, pos: b.dataset.deMwAdd };
      if ((b = hit('colloc'))) { const c = model.extra.collocations[Number(b.dataset.deColloc)]; return c ? { type: 'colloc', text: c.text } : { type: 'ui' }; }
      if ((b = hit('quote'))) { const q = quoteList()[Number(b.dataset.deQuote)]; return q ? { type: 'quote', quote: q } : { type: 'ui' }; }
      if (hit('paste-cancel')) { ui.paste = null; return done(); }
      if (hit('paste-save')) {
        const p = ui.paste;
        const { error } = pasteProblem(p || {}, formsOf(model));
        if (error) { TA.ui.toast(error, { type: 'error' }); return { type: 'ui' }; }
        ui.pasted = {
          sentence: clean(p.sentence), confirmed: true,
          source: { kind: 'press', origin: 'pasted', ...(clean(p.url) ? { url: clean(p.url) } : {}), ...(clean(p.outlet) ? { outlet: clean(p.outlet) } : {}), ...(clean(p.year) ? { published: clean(p.year) } : {}) },
        };
        ui.paste = null;
        return done({ type: 'paste', context: ui.pasted });
      }
      if (hit('paste')) { ui.paste = ui.paste ? null : { sentence: '', url: '', outlet: '', year: '', touched: false }; return done(); }
      return null;
    }
    /** Gõ trong ô dán câu: giữ chữ, tự suy tên báo cho tới khi người học sửa tay. */
    function input(t) {
      const name = t && t.dataset && t.dataset.deField;
      const p = ui.paste;
      if (!name || !p) return false;
      p[name] = t.value;
      const box = t.closest && t.closest('.de-paste');
      if (name === 'outlet') p.touched = true;
      if (name === 'url' && !p.touched) {
        p.outlet = outletOf(t.value);
        const o = box && box.querySelector('[data-de-field="outlet"]');
        if (o) o.value = p.outlet;
      }
      const note = box && box.querySelector('[data-de-paste-note]');
      if (note && model) {
        const { warn } = pasteProblem(p, formsOf(model));
        note.textContent = warn;
        note.hidden = !warn;
      }
      return true;
    }
    /** Nhớ trạng thái mở của khối "Mở rộng" qua các lần vẽ lại. */
    const toggled = (open) => { ui.more = !!open; };
    /** Mũi tên trái, phải giữa các tab từ loại; true khi đã xử lý. */
    function tabKey(e) {
      const t = e.target;
      if (!model || !t || !t.dataset || !t.dataset.deTab || !/^Arrow(Left|Right)$/.test(e.key)) return false;
      const n = model.tabs.length;
      setTab(model.tabs[(model.tabs.indexOf(ui.tab) + (e.key === 'ArrowRight' ? 1 : n - 1)) % n]);
      redraw();
      return true;
    }

    return {
      ui, set, sense, choose, chooseNth, click, input, toggled, tabKey, loadKeys, loadPress, loadMw,
      model: () => model, visible, fillMode,
      tools, tabs, pron, senses, quotes, more, mw,
      pasted: () => ui.pasted,
      mwAudio: () => { const e = ui.mw && ui.mw.data && arr(ui.mw.data.entries).find((x) => x.audio); if (e) playMw(e.audio); },
    };
  }

  /** Thẻ kết quả đầy đủ của hộp Thêm/Sửa cho một lượt TA.wordTools.dict. */
  function entry(p, { canOnline = false, onlineDone = false } = {}) {
    const model = p.model();
    const word = model.word;
    const found = model.senses.length || model.rest.length || model.loose.length;
    const offer = canOnline && !onlineDone;
    const also = model.also;
    return html`<section class="dict-entry de" aria-label="Kết quả tra từ điển cho “${word}”">
      <div class="dict-entry__head">
        <span class="dict-entry__title">${TA.icon('book')}<span>Từ điển: <b lang="en">${word}</b>${model.core && model.core.via === 'form' ? html` <span class="xs muted">(dạng của <span lang="en">${model.lemma}</span>)</span>` : ''}</span></span>
        <span class="spacer"></span>
        ${offer && p.ui.source === 'open' ? html`<button type="button" class="btn btn--sm" data-dict-online title="Tra Wiktionary, vi.wiktionary (gửi từ tiếng Anh này ra mạng)">Tra trực tuyến</button>` : ''}
        <button type="button" class="btn btn--ghost dict-entry__close" data-dict-close aria-label="Đóng từ điển" title="Đóng">${TA.icon('x', { size: 16 })}<span>Đóng</span></button>
      </div>
      ${p.tools()}
      ${p.ui.source === 'mw' ? p.mw() : html`
        ${also.length ? html`<p class="small" data-dict-also-line>Có thể bạn muốn: ${also.map((w, i) => html`${i ? ', ' : ''}<button type="button" class="link-btn" data-dict-also="${w}" lang="en">${w}</button>`)}</p>` : ''}
        ${p.tabs()}
        ${p.pron()}
        ${found ? p.senses() : html`<p class="small muted">Chưa có trong từ điển${offer ? ': bấm “Tra trực tuyến” để tìm thêm.' : '.'}</p>`}
        ${arr(model.status.missing).includes('vi') ? html`<p class="small muted">Bản tiếng Việt chưa trả lời, lần sau Nhịp tra lại.</p>` : ''}
        ${p.quotes()}
        ${p.more()}
        <p class="dict-aside">Từ điển chỉ để tham khảo: không mục nào tự thay chữ của bạn. <a href="#/nguon" data-go-credits>Nguồn và giấy phép</a></p>`}
    </section>`;
  }

  TA.dictEngine = {
    UKW_LABEL, GOV_LABEL, GOV_CREDIT, MW_POS,
    hasOnlineWiktVi, planFill, applyFill, undoFill, planSave, build, cardDict, ipaFor, accent, headOf, outletOf, pasteProblem, panel, entry,
  };
})(window.TA);
