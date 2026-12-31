/**
 * Từ "Đã biết" (state.knownWords.words[khoá] = { at, src }): khoá giữ dấu nên résumé khác resume; không phải thẻ ôn.
 * Luật khoá và làm sạch nằm ở TA.store.known (js/core/store.js) để khôi phục dữ liệu không phụ thuộc tệp này.
 */
(function (TA) {
  'use strict';

  const U = TA.util;
  const R = TA.store.known;
  const wordsOf = (state) => (state && state.knownWords && state.knownWords.words) || {};

  function has(state, word) {
    const k = R.key(word);
    return R.valid(k) && Object.hasOwn(wordsOf(state), k);
  }

  /** Đánh dấu đã biết; khoá hoặc ngày không hợp lệ thì trả false. */
  function add(state, word, src, at = U.todayISO()) {
    const k = R.key(word);
    if (!state || !R.valid(k) || !R.isDate(at)) return false;
    if (!state.knownWords) state.knownWords = { words: {} };
    if (!state.knownWords.words) state.knownWords.words = {};
    const words = state.knownWords.words;
    words[k] = { at, src: R.source(src) };
    const extra = Object.keys(words).length - R.MAX;
    if (extra > 0) Object.keys(words).sort((a, b) => String(words[a].at).localeCompare(String(words[b].at))).slice(0, extra).forEach((x) => { delete words[x]; });
    return true;
  }

  function remove(state, word) {
    if (!has(state, word)) return false;
    delete state.knownWords.words[R.key(word)];
    return true;
  }

  /** Bật hoặc tắt; trả true khi sau lệnh này từ là "đã biết". */
  function toggle(state, word, src, at) {
    if (remove(state, word)) return false;
    return add(state, word, src, at);
  }

  const count = (state) => Object.keys(wordsOf(state)).length;

  TA.known = { key: R.key, has, add, remove, toggle, count, clean: R.clean };
})(window.TA);
