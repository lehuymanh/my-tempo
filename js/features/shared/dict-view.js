/**
 * Giao diện từ điển (docs/ke-hoach-v3.md §A1, §A2). Chỉ trả SafeHTML; panel từ (js/features/shared/forms.js) gắn sự kiện.
 *  - results(r): thẻ kết quả "Tra từ điển" dưới ô "Từ": nghĩa theo từ loại (chọn một nghĩa để điền từ loại và nghĩa), dạng
 *    từ, họ từ, đồng nghĩa, trái nghĩa, "Đi với" (cụm từ hay đi kèm, có thanh điểm), ví dụ ("Dùng ví dụ này"), mức độ, phiên
 *    âm đối chiếu; nút "Tra trực tuyến" khi mở bằng Nhip.cmd; nút "Merriam-Webster" (js/features/mw.js).
 *  - block(card): khối "Từ điển" ở chi tiết từ, đọc card.dict; mỗi mục có nhãn nguồn; kèm hàng nút "Merriam-Webster" cho từ đó
 *    (chưa có card.dict thì chỉ có hàng này).
 *  - ipaBadge(check): huy hiệu kiểm chéo phiên âm cạnh ô "Phiên âm": đã kiểm chéo (xanh), một nguồn (xám), xem lại (vàng,
 *    kèm lý do).
 *  - senseOf(s), planSense(s, cur, auto): hai hàm thuần cho việc chọn nghĩa (forms.js gọi, không đụng trang). Lõi trên máy
 *    chỉ có nghĩa tiếng Anh (WordNet): nghĩa chỉ có tiếng Anh mang nhãn "tiếng Anh" trong danh sách, và khi chọn thì chỉ điền
 *    vào ô "Nghĩa" đang trống, không bao giờ thay chữ đã có.
 * Chữ của từ điển chỉ đi qua html`` (tự escape). Giấy phép từng nguồn: trang Nguồn (#/nguon), data/tu-dien-loi.NOTICE.md.
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;
  const T = TA.toeic;
  const V = TA.views;

  /** Tên hiện của nguồn (nhãn "source" trong khối dict). */
  const SOURCE = {
    oewn: 'WordNet', wiktionary: 'Wiktionary', 'vi-wiktionary': 'vi.wiktionary', datamuse: 'Datamuse', tatoeba: 'Tatoeba',
    'tro-ly': 'trợ lý', 'tai-lieu': 'tài liệu', agid: 'AGID', cmudict: 'CMUdict', britfone: 'Britfone',
  };
  const FORM_LABEL = [['plural', 'số nhiều'], ['past', 'quá khứ'], ['pastParticiple', 'phân từ II'], ['ing', 'dạng -ing'], ['comparative', 'so sánh hơn'], ['superlative', 'so sánh nhất']];
  const STATUS = {
    'kiem-cheo': { label: 'đã kiểm chéo', chip: 'chip--accent', icon: 'check' },
    'mot-nguon': { label: 'một nguồn', chip: 'chip--outline', icon: 'info' },
    'xem-lai': { label: 'xem lại', chip: 'chip--warn', icon: 'alert' },
  };
  // Các ô chọn nghĩa nằm trong <form> của panel nhưng gắn vào một form không có thật: không lọt vào TA.ui.formValues
  const NO_FORM = 'nhip-dict-khong-luu';

  const posLabel = (p) => (T.pos(p) ? T.pos(p).label : '');
  const posFull = (p) => (T.pos(p) ? T.pos(p).full : 'chưa rõ từ loại');
  const srcTag = (s) => html`<span class="dict-src">${SOURCE[s] || s}</span>`;
  const enList = (xs) => html`${xs.map((x, i) => html`${i ? ', ' : ''}<span lang="en">${x}</span>`)}`;
  // Nút "Merriam-Webster" cho chính từ đó (js/features/mw.js nạp sau tệp này và lắng nghe data-mw-word); chưa nạp thì không có nút
  const mwButton = (word) => (TA.mw ? TA.mw.button(word) : '');
  const mwRow = (word) => (TA.mw ? TA.mw.row(word) : '');

  /** Dải minh hoạ cục bộ từ bộ sách 4800 Visual TOEIC (nếu máy đã tạo tai-lieu/visual-toeic/catalog.js). */
  function visualStrip(word, { actions = false } = {}) {
    if (!word || !TA.visualDict || !TA.visualDict.isLoaded()) return '';
    const vd = TA.visualDict.findWord(word);
    if (!vd) return '';
    return html`<div class="dict-visual">
      ${vd.crop ? html`<img class="dict-visual__img" src="${vd.crop.src}" alt="Minh hoạ 4800 Visual TOEIC cho “${word}”" decoding="async">` : ''}
      <div class="dict-visual__body">
        <span class="dict-visual__vi">${vd.vi || vd.word}</span>
        ${vd.example ? html`<span class="dict-visual__ex"><span lang="en">${vd.example}</span>${vd.exampleVi ? html` <span class="muted">— ${vd.exampleVi}</span>` : ''}${actions ? html` <button type="button" class="link-btn dict-act" data-dict-vd-example="${vd.id}">Dùng ví dụ này</button>` : ''}</span>` : ''}
        ${vd.collocation && actions ? html`<span class="xs muted">Cụm từ sách: <span lang="en">${vd.collocation}</span> <button type="button" class="link-btn dict-act" data-dict-vd-colloc="${vd.id}">Dùng cụm từ</button></span>` : ''}
        <span class="xs muted">4800 Visual TOEIC${vd.unit ? ` · Unit ${vd.unit}` : ''}${vd.unitTitle ? ` (${vd.unitTitle})` : ''} · <a href="${TA.visualDict.pageHref(vd)}">Xem trang sách</a></span>
      </div>
    </div>`;
  }

  /**
   * Chữ của một nghĩa như hiện trong danh sách và như "chọn nghĩa" điền vào ô Nghĩa: nghĩa tiếng Việt nếu có, không thì
   * tiếng Anh (en: true). Lõi từ điển trên máy chỉ có nghĩa tiếng Anh.
   */
  function senseOf(s) {
    const vi = s && s.vi ? String(s.vi) : '';
    const en = s && s.en ? String(s.en) : '';
    return { text: vi || en, en: !vi && !!en };
  }

  /**
   * Chọn một nghĩa thì điền gì. s: nghĩa đã chọn; cur: { meaning, pos } đang trong form; auto: lần điền tự động trước
   * ({ meaning, en, pos }: chữ vừa điền từ từ điển, en = chữ đó là nghĩa tiếng Anh).
   *  - Ô Nghĩa trống thì điền; còn đúng chữ vừa điền tự động (người học chưa sửa) thì thay không cần hỏi, trừ khi chữ đó là
   *    nghĩa tiếng Việt mà nghĩa mới chỉ có tiếng Anh (không đổi nghĩa tiếng Việt lấy nghĩa tiếng Anh).
   *  - Nghĩa chỉ có tiếng Anh không bao giờ thay chữ đã có, kể cả khi hỏi (keepMeaning: giữ nguyên ô Nghĩa).
   *  - Nghĩa tiếng Việt muốn thay chữ người học đã gõ thì phải hỏi (askMeaning).
   *  - Từ loại: trống hoặc vừa điền tự động thì điền; người học đã chọn loại khác thì hỏi (askPos).
   * → { value, en, fillMeaning, askMeaning, keepMeaning, fillPos, askPos }
   */
  function planSense(s, cur = {}, auto = {}) {
    const { text: value, en } = senseOf(s);
    const meaning = String(cur.meaning || '').trim();
    const pos = cur.pos || '';
    const untouched = !!auto.meaning && meaning === auto.meaning && (!en || !!auto.en);
    const fillMeaning = !!value && (!meaning || untouched);
    const sp = (s && s.pos) || '';
    const fillPos = !!sp && (!pos || pos === auto.pos);
    return {
      value, en, fillMeaning,
      askMeaning: !!value && !en && !fillMeaning && meaning !== value,
      keepMeaning: !!value && en && !fillMeaning && meaning !== value,
      fillPos,
      askPos: !!sp && !fillPos && pos !== sp,
    };
  }

  /** Một nghĩa trong danh sách: nghĩa chỉ có tiếng Anh mang nhãn "tiếng Anh" (cạnh nguồn, để không nhầm với nghĩa tiếng Việt). */
  function senseLine(s) {
    const { text, en } = senseOf(s);
    return html`${en ? html`<span class="dict-lang">tiếng Anh</span> ` : ''}<span lang="${en ? 'en' : 'vi'}">${text}</span> ${srcTag(s.source)}`;
  }

  /** "records (số nhiều) · recorded (quá khứ) …" của khối dict.forms. */
  function formsText(forms) {
    if (!forms) return '';
    return FORM_LABEL.filter(([k]) => forms[k]).map(([k, l]) => `${forms[k]} (${l})`).join(' · ');
  }

  /** Dòng thêm vào ô "Ghi chú" khi bấm "Thêm vào ghi chú": kind 'forms' | 'family' | 'synonyms' | 'antonyms'. */
  function noteLine(d, kind) {
    if (!d) return '';
    if (kind === 'forms' && d.forms) return `Dạng từ: ${FORM_LABEL.filter(([k]) => d.forms[k]).map(([k]) => d.forms[k]).join(', ')}`;
    if (kind === 'family' && d.family) return `Họ từ: ${d.family.map((f) => `${f.word} (${posLabel(f.pos) || f.pos})`).join(', ')}`;
    if (kind === 'synonyms' && d.synonyms) return `Đồng nghĩa: ${d.synonyms.slice(0, 6).join(', ')}`;
    if (kind === 'antonyms' && d.antonyms) return `Trái nghĩa: ${d.antonyms.slice(0, 6).join(', ')}`;
    return '';
  }

  const noteBtn = (kind) => html`<button type="button" class="link-btn dict-act" data-dict-note="${kind}">Thêm vào ghi chú</button>`;
  const row = (label, body) => html`<div><dt>${label}</dt><dd>${body}</dd></div>`;

  /** Phần thông tin chung của thẻ kết quả và khối chi tiết. actions: có nút "Dùng", "Thêm vào ghi chú". */
  function facts(d, { actions = false, family = true } = {}) {
    const rows = [];
    if (d.forms) rows.push(row('Dạng từ', html`<span lang="en">${formsText(d.forms)}</span> ${srcTag(d.forms.source)}${actions ? html` ${noteBtn('forms')}` : ''}`));
    if (family && d.family) {
      rows.push(row('Họ từ', html`${d.family.map((f, i) => html`${i ? ' · ' : ''}<span lang="en">${f.word}</span> <i class="dict-pos-inline">${posLabel(f.pos)}</i>`)} ${srcTag('oewn')}${actions ? html` ${noteBtn('family')}` : ''}`));
    }
    if (d.synonyms) rows.push(row('Đồng nghĩa', html`${enList(d.synonyms)}${actions ? html` ${noteBtn('synonyms')}` : ''}`));
    if (d.antonyms) rows.push(row('Trái nghĩa', html`${enList(d.antonyms)}${actions ? html` ${noteBtn('antonyms')}` : ''}`));
    if (d.collocations) {
      rows.push(row('Đi với', html`<ul class="dict-list dict-colloc">${d.collocations.map((c, i) => {
        const pct = c.score == null ? null : Math.round(c.score * 100);
        return html`<li><span lang="en">${c.text}</span>${pct == null ? html`<span></span>` : V.meter(pct, 100, { thin: true, label: `Độ hay gặp của “${c.text}”: ${pct}%` })}${srcTag(c.source)}${actions ? html`<button type="button" class="link-btn dict-act" data-dict-colloc="${i}" aria-label="Dùng “${c.text}” làm cụm từ đi kèm">Dùng</button>` : ''}</li>`;
      })}</ul>`));
    }
    if (d.examples) {
      rows.push(row('Ví dụ', html`<ul class="dict-list">${d.examples.map((x, i) => html`<li><span lang="en">${x.en}</span>${x.vi ? html` <span class="muted">${x.vi}</span>` : ''} ${srcTag(x.source)}${actions ? html` <button type="button" class="link-btn dict-act" data-dict-example="${i}">Dùng ví dụ này</button>` : ''}</li>`)}</ul>`));
    }
    if (d.level && V.levelText(d.level)) rows.push(row('Mức độ', html`${V.levelTitle(d.level)}`));
    return rows.length ? html`<dl class="dict-facts">${rows}</dl>` : '';
  }

  /** Phiên âm đối chiếu của lõi (không lưu vào thẻ): "Mỹ /…/ (CMUdict) · Anh /…/ (Britfone)". */
  function pronLine(core) {
    const pr = core && core.pron;
    if (!pr || (!pr.us.length && !pr.uk.length)) return '';
    const part = (list, name, src) => (list.length ? html`<span>${name} <span lang="en">${list.slice(0, 2).join(', ')}</span> ${srcTag(src)}</span>` : '');
    return html`<p class="dict-aside">Phiên âm đối chiếu: ${part(pr.us, 'Mỹ', 'cmudict')}${pr.us.length && pr.uk.length ? ' · ' : ''}${part(pr.uk, 'Anh', 'britfone')}</p>`;
  }

  /**
   * Thẻ kết quả tra từ điển. r: { word, core, merged, online, cached } của TA.wordTools.dict. canOnline: hiện nút "Tra trực
   * tuyến" (mở bằng Nhip.cmd và chưa có phần trực tuyến). Sự kiện (forms.js): data-dict-sense (chọn nghĩa), data-dict-example,
   * data-dict-colloc, data-dict-note, data-dict-online, data-dict-close, data-go-credits.
   */
  function results(r, { canOnline = false } = {}) {
    const d = r && r.merged;
    const word = (r && r.word) || '';
    const core = r && r.core;
    const online = canOnline && !(r && r.online);
    const head = html`<div class="dict-entry__head">
        <span class="dict-entry__title">${TA.icon('book')}<span>Từ điển: <b lang="en">${word}</b>${core && core.via === 'form' ? html` <span class="xs muted">(dạng của <span lang="en">${core.lemma}</span>)</span>` : ''}</span></span>
        ${d && d.level && V.levelText(d.level) ? html`<span class="chip chip--outline level-chip" title="${V.levelTitle(d.level)}"><span class="sr-only">Mức độ: </span>${V.levelText(d.level)}</span>` : ''}
        <span class="spacer"></span>
        ${mwButton(word)}
        ${online ? html`<button type="button" class="btn btn--sm" data-dict-online title="Tra Wiktionary, vi.wiktionary, Datamuse (gửi từ tiếng Anh này ra mạng)">Tra trực tuyến</button>` : ''}
        <button type="button" class="btn btn--ghost btn--icon btn--sm" data-dict-close aria-label="Đóng kết quả tra từ điển" title="Đóng">${TA.icon('x')}</button>
      </div>`;
    if (!d) {
      return html`<section class="dict-entry" aria-label="Kết quả tra từ điển">${head}
        ${visualStrip(word, { actions: true })}
        <p class="small muted">Từ điển trên máy chưa có “<span lang="en">${word}</span>”${online ? '. Bấm “Tra trực tuyến” để tìm trên Wiktionary.' : '.'}</p></section>`;
    }
    const senses = d.senses || [];
    return html`<section class="dict-entry" aria-label="Kết quả tra từ điển cho “${word}”">${head}
      ${visualStrip(word, { actions: true })}
      ${senses.length ? html`<fieldset class="dict-senses">
        <legend>Nghĩa theo từ loại <span class="dict-aside">· chọn một nghĩa để điền từ loại và nghĩa (ô đã có chữ thì hỏi trước khi thay; nghĩa tiếng Anh chỉ điền khi ô Nghĩa còn trống)</span></legend>
        ${senses.map((s, i) => html`<label class="dict-sense">
          <input type="radio" name="dict-sense" form="${NO_FORM}" value="${i}" data-dict-sense="${i}">
          <span class="dict-pos" title="${posFull(s.pos)}">${posLabel(s.pos)}</span>
          <span class="dict-sense__text">${senseLine(s)}</span>
        </label>`)}
      </fieldset>` : html`<p class="small muted">Chưa có nghĩa${online ? ': bấm “Tra trực tuyến” để thêm nghĩa của Wiktionary.' : '.'}</p>`}
      ${facts(d, { actions: true })}
      ${pronLine(core)}
      <p class="dict-aside">Từ điển chỉ để tham khảo: không mục nào tự thay nghĩa, ví dụ của giáo viên. Khi lưu, kết quả tra được cất cùng từ (thẻ “Dạng từ” dùng họ từ này nếu tài liệu không có). <a href="#/nguon" data-go-credits>Nguồn và giấy phép</a></p>
    </section>`;
  }

  /** Khối "Từ điển" ở chi tiết từ (card.dict), gấp sẵn; họ từ đã hiện ở bảng họ từ phía trên nên không lặp lại. */
  function block(card) {
    const d = TA.vocab.dictOf(card);
    if (!d) return mwRow(card && card.word);   // chưa tra từ điển trên máy: vẫn có nút Merriam-Webster
    const groups = [];
    for (const s of d.senses || []) {
      const p = s.pos || '';
      let g = groups.find((x) => x.pos === p);
      if (!g) groups.push(g = { pos: p, list: [] });
      g.list.push(s);
    }
    const lvl = d.level && V.levelText(d.level);
    return html`<details class="dict-block">
      <summary>${TA.icon('book')}<span>Từ điển</span>${lvl ? html`<span class="chip chip--outline level-chip" title="${V.levelTitle(d.level)}"><span class="sr-only">Mức độ: </span>${lvl}</span>` : ''}${d.retrieved ? html`<span class="dict-aside">tra ngày ${U.fmtDate(d.retrieved, 'numeric')}</span>` : ''}</summary>
      ${groups.length ? html`<dl class="dict-facts">${groups.map((g) => row(posFull(g.pos), html`<ol class="dict-meanings">${g.list.map((s) => html`<li>${senseLine(s)}</li>`)}</ol>`))}</dl>` : ''}
      ${facts(d, { family: false })}
    </details>${mwRow(card.word)}`;
  }

  /** Tên nhân chứng đã khớp: "CMUdict (giọng Mỹ)". */
  function agreed(check) {
    const w = (check.witnesses || []).find((x) => x.agree);
    if (!w) return '';
    return `${SOURCE[w.source] || w.source} (giọng ${w.source === 'britfone' ? 'Anh' : 'Mỹ'})`;
  }

  /** Huy hiệu kiểm chéo phiên âm. check: { status, notes, witnesses } của /api/ipa hoặc TA.dict.checkIpa; null → rỗng. */
  function ipaBadge(check) {
    const s = check && STATUS[check.status];
    if (!s) return '';
    const why = (check.notes || []).join('; ') || (check.status === 'kiem-cheo' && agreed(check) ? `khớp ${agreed(check)}` : '');
    return html`<span class="ipa-check"><span class="chip ${s.chip}">${TA.icon(s.icon)}${s.label}</span>${why ? html`<span class="ipa-check__why">${why}</span>` : ''}</span>`;
  }

  TA.dictView = { SOURCE, NO_FORM, formsText, noteLine, senseOf, planSense, results, block, ipaBadge };
})(window.TA);
