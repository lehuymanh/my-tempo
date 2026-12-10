/**
 * Công cụ cho ô nhập từ vựng khi mở bằng Nhip.cmd (máy chủ cục bộ):
 * - Chính tả: GET /api/spell (bộ kiểm tra chính tả của Windows, offline). Gợi ý "Có phải …?" dưới ô "Từ".
 * - Phiên âm: GET /api/ipa (Wiktionary, GỌI MẠNG: chỉ khi người học bấm "Tìm phiên âm" hoặc bật tự tìm trong Cài đặt);
 *   trả thêm ipa2 (giọng còn lại) và check (kiểm chéo với lõi từ điển: đã kiểm chéo, một nguồn, xem lại).
 * Mở bằng index.html (file://) thì không có: available() = false, các ô nhập giữ nguyên như cũ.
 * Riêng từ điển (dict) chạy cả khi mở bằng index.html: lõi offline nạp trong trang (TA.dict); khi mở bằng Nhip.cmd thì có
 * thêm Wiktionary, vi.wiktionary, Datamuse qua GET /api/dict?online=1 (GỌI MẠNG: chỉ khi người học bấm "Tra trực tuyến"
 * hoặc bật trong Cài đặt → Từ điển).
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const available = () => TA.storage.mode === 'server';
  const spellCache = new Map();
  const ipaCache = new Map();
  const dictCache = new Map();

  // Thời gian chờ tối đa (ms). Tra mạng qua máy chủ (10 yêu cầu/phút, mỗi yêu cầu tới 30 giây, thử lại khi quá tải) có thể
  // rất lâu: quá hạn thì thôi chờ, nút "Đang tìm…" trở lại và báo lỗi thay vì treo mãi (máy chủ vẫn đệm kết quả cho lần sau).
  const LIMIT = { spell: 20000, net: 90000 };
  async function get(url, ms = LIMIT.net) {
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ms) : undefined;
    let r;
    try { r = await fetch(url, { credentials: 'same-origin', signal }); } catch (e) {
      if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new Error(`quá ${Math.round(ms / 1000)} giây chưa có trả lời, thử lại sau`);
      throw e;
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    return j;
  }

  /** Lỗi chính tả của một từ/cụm từ: [{ word, suggestions }] (rỗng: không có lỗi); null khi không kiểm tra được. */
  async function spell(text) {
    const t = String(text || '').trim();
    if (!available() || !t || t.length > 100) return null;
    if (spellCache.has(t)) return spellCache.get(t);
    try {
      const j = await get(`/api/spell?${new URLSearchParams({ w: t })}`, LIMIT.spell);
      const v = j.available ? j.errors || [] : null;
      spellCache.set(t, v);
      return v;
    } catch { return null; }
  }

  /** Giọng của phiên âm theo Cài đặt → Phát âm: Anh nếu chọn giọng Anh, còn lại Mỹ. */
  function accent() {
    const sp = TA.store.get().settings.speech || {};
    return sp.accent === 'uk' ? 'uk' : 'us';
  }

  /**
   * Phiên âm từ Wiktionary: { ipa, exact, rule, fallbackAccent, accent, ipa2?, accent2?, check?, check2? } | { ipa: null };
   * ném lỗi khi mất mạng.
   */
  async function ipa(word, pos = '') {
    const w = String(word || '').trim();
    if (!available() || !w) return { ipa: null };
    const key = `${w}|${pos}|${accent()}`;
    if (ipaCache.has(key)) return ipaCache.get(key);
    const j = await get(`/api/ipa?${new URLSearchParams({ w, pos, accent: accent() })}`);
    ipaCache.set(key, j);
    return j;
  }

  /** Cho phép tra trực tuyến tự động (Cài đặt → Từ điển; chỉ khi mở bằng Nhip.cmd). */
  const onlineAllowed = () => available() && !!(TA.store.get().settings.dict || {}).online;

  /**
   * Tra từ điển một từ → { word, core, merged, online, cached }:
   *  - core: kết quả tra lõi offline (TA.dict.lookupCore) hoặc null; merged: khối dict đúng hình card.dict (TA.vocab.dictOf).
   *  - online: true khi đã có phần trực tuyến (Wiktionary, vi.wiktionary, Datamuse; cached: lấy từ bộ đệm của máy chủ).
   * Mặc định chỉ tra lõi (nạp lười trong trang). online: true và mở bằng Nhip.cmd thì hỏi máy chủ (GỌI MẠNG). Không nạp được
   * lõi, mất mạng: ném lỗi.
   */
  async function dict(word, pos = '', { online = false } = {}) {
    const w = String(word || '').trim();
    if (!w) return null;
    const learnerP = TA.dict && TA.dict.ensureLearner ? TA.dict.ensureLearner().catch(() => null) : Promise.resolve(null);
    const extra = () => ({
      learner: TA.dict && TA.dict.lookupLearner ? TA.dict.lookupLearner(w, pos) : null,
      sessionEx: TA.dict && TA.dict.sessionExamples && TA.store ? TA.dict.sessionExamples(w, TA.store.get()) : [],
    });
    if (online && available()) {
      const key = `${w.toLowerCase()}|${pos}`;
      if (dictCache.has(key)) {
        await learnerP;
        return { ...dictCache.get(key), ...extra() };
      }
      const [j] = await Promise.all([get(`/api/dict?${new URLSearchParams({ w, pos, online: '1' })}`), learnerP]);
      const r = { word: w, core: j.core || null, merged: TA.vocab.dictOf({ dict: j.merged }), online: !!j.online, cached: !!j.cached, ...extra() };
      dictCache.set(key, r);
      return r;
    }
    await Promise.all([TA.dict.ensureCore(), learnerP]);
    return { word: w, core: TA.dict.lookupCore(w, pos), merged: TA.dict.fromCore(w, pos, { today: TA.util.todayISO() }), online: false, cached: false, ...extra() };
  }

  /** Dòng gợi ý chính tả (SafeHTML) cho các lỗi của text. */
  function spellHint(text, errors) {
    if (!errors || !errors.length) return '';
    return html`${errors.map((e) => html`<span class="spell-hint">${TA.icon('alert')}<span><span lang="en">“${e.word}”</span> không có trong từ điển${e.suggestions.length ? html`. Có phải ${e.suggestions.slice(0, 3).map((s, i) => html`${i ? ', ' : ''}<button type="button" class="link-btn" data-spell-fix="${e.word}" data-spell-to="${s}" lang="en">${s}</button>`)}?` : '.'}</span></span>`)}`;
  }

  /**
   * Gắn gợi ý chính tả vào một ô nhập tiếng Anh: kiểm tra khi ngừng gõ (600 ms) và khi rời ô; bấm gợi ý để sửa.
   * hint: phần tử hiện gợi ý. Trả hàm gỡ.
   */
  function bindSpell(input, hint) {
    if (!available() || !input || !hint) return () => {};
    let timer = null, last = '';
    const run = async () => {
      const t = input.value.trim();
      if (t === last) return;
      last = t;
      const errs = t ? await spell(t) : [];
      if (input.value.trim() !== t) return; // đã gõ tiếp
      hint.innerHTML = String(spellHint(t, errs));
      hint.hidden = !errs || !errs.length;
    };
    const onInput = () => { clearTimeout(timer); timer = setTimeout(run, 600); };
    const onClick = (e) => {
      const b = e.target.closest('[data-spell-fix]');
      if (!b) return;
      const re = new RegExp(`\\b${b.dataset.spellFix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
      input.value = input.value.replace(re, b.dataset.spellTo);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      last = '';
      run();
      input.focus();
    };
    input.addEventListener('input', onInput);
    input.addEventListener('blur', run);
    hint.addEventListener('click', onClick);
    return () => { clearTimeout(timer); input.removeEventListener('input', onInput); input.removeEventListener('blur', run); hint.removeEventListener('click', onClick); };
  }

  async function post(url, body, ms = LIMIT.net) {
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ms) : undefined;
    let r;
    try {
      r = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' },
        body: JSON.stringify(body),
        signal,
      });
    } catch (e) {
      if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new Error(`quá ${Math.round(ms / 1000)} giây chưa có trả lời, thử lại sau`);
      throw e;
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    return j;
  }

  /** Tìm ảnh minh hoạ khớp nghĩa song ngữ Anh–Việt (chỉ khi mở bằng Nhip.cmd và người học bấm nút). */
  async function wordImage(word, { meaning = '', pos = '', force = false } = {}) {
    const w = String(word || '').trim();
    if (!available() || !w) return { ok: false, skip: true, candidates: [] };
    const qs = new URLSearchParams({ w, meaning: String(meaning || '').trim(), pos: String(pos || '').trim() });
    if (force) qs.set('force', '1');
    return get(`/api/word-image?${qs}`);
  }

  /** Tải & làm sạch (xoá EXIF/GPS) ứng viên ảnh người học vừa chọn qua máy chủ cục bộ. */
  async function pickWordImage({ word, source, pick }) {
    if (!available()) throw new Error('Cần mở bằng ứng dụng Nhịp để tải ảnh');
    return post('/api/word-image/pick', { word, source, pick });
  }

  TA.wordTools = { available, spell, ipa, accent, spellHint, bindSpell, dict, onlineAllowed, wordImage, pickWordImage, LIMIT };
})(window.TA);
