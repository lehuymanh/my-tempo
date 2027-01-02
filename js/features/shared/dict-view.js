/** Mảnh giao diện từ điển (TA.dictView, chỉ trả SafeHTML): khối ở chi tiết từ, liên kết ngoài, huy hiệu phiên âm. */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;
  const T = TA.toeic;
  const V = TA.views;

  /** Tên hiện của nguồn (nhãn "source" trong khối dict). */
  const SOURCE = {
    oewn: 'WordNet', wiktionary: 'Wiktionary', 'vi-wiktionary': 'vi.wiktionary', datamuse: 'Datamuse', tatoeba: 'Tatoeba',
    'tro-ly': 'trợ lý', 'tai-lieu': 'tài liệu', 'nhip-toeic': 'Nhịp TOEIC', wikidata: 'Wikidata', agid: 'AGID', cmudict: 'CMUdict', britfone: 'Britfone',
  };
  const FORM_LABEL = [['plural', 'số nhiều'], ['past', 'quá khứ'], ['pastParticiple', 'phân từ II'], ['ing', 'dạng -ing'], ['comparative', 'so sánh hơn'], ['superlative', 'so sánh nhất']];
  const STATUS = {
    'kiem-cheo': { label: 'đã kiểm chéo', chip: 'chip--accent', icon: 'check' },
    'mot-nguon': { label: 'một nguồn', chip: 'chip--outline', icon: 'info' },
    'xem-lai': { label: 'xem lại', chip: 'chip--warn', icon: 'alert' },
  };

  const posLabel = (p) => (T.pos(p) ? T.pos(p).label : '');
  const posFull = (p) => (T.pos(p) ? T.pos(p).full : 'chưa rõ từ loại');
  const srcTag = (s) => html`<span class="dict-src">${SOURCE[s] || s}</span>`;
  const enList = (xs) => html`${xs.map((x, i) => html`${i ? ', ' : ''}<span lang="en">${x}</span>`)}`;
  // Dải liên kết hợp pháp tới các từ điển chuẩn & video phát âm thật (gốc cố định, chỉ gửi từ đã làm sạch, tự ẩn khi Thi thật)
  const EXT_SITES = {
    cambridge: { name: 'Cambridge Anh–Việt', base: 'https://dictionary.cambridge.org/dictionary/english-vietnamese/', sep: '-', popup: true },
    oxford: { name: 'Oxford Learner\'s', base: 'https://www.oxfordlearnersdictionaries.com/definition/english/', sep: '-', popup: true },
    youglish: { name: 'YouGlish (video thật)', base: 'https://youglish.com/pronounce/', suffix: '/english' },
  };
  const EXT_KEYS = Object.keys(EXT_SITES);
  const EXT_WORD_RE = /^[A-Za-z]+(?:['\- ][A-Za-z]+)*$/;
  function cleanExtWord(raw) {
    const s = String(raw == null ? '' : raw).replace(/[\u2018\u2019]/g, '\'').replace(/\s+/g, ' ').trim();
    return s && s.length <= 60 && EXT_WORD_RE.test(s) ? s : '';
  }
  function extUrl(raw, key) {
    if (TA.mw && TA.mw.urlForSite && TA.mw.EXT_SITES && TA.mw.EXT_SITES[key]) return TA.mw.urlForSite(key, raw);
    const w = cleanExtWord(raw);
    if (!w || !EXT_KEYS.includes(key)) return '';
    const cfg = EXT_SITES[key];
    const slug = cfg.sep ? w.toLowerCase().replace(/\s+/g, cfg.sep) : w;
    return `${cfg.base}${encodeURIComponent(slug)}${cfg.suffix || ''}`;
  }
  function extBar(word, { speak = true } = {}) {
    if (!TA.mw || (TA.mw.locked && TA.mw.locked())) return '';
    const w = cleanExtWord(word);
    if (!w) return '';
    const usePopup = !!(TA.mw && TA.mw.openSite);
    return html`<div class="dict-ext" role="group" aria-label="Tra thêm trên từ điển chuẩn">
      ${speak && TA.ui && TA.ui.canSpeak && TA.ui.canSpeak() ? html`<span class="speak-group">
        <button type="button" class="btn btn--ghost btn--sm speak-accent" data-action="speak" data-text="${w}" data-kind="word" data-accent="us" aria-label="Nghe giọng Mỹ (${w})" title="Giọng Mỹ">US</button>
        <button type="button" class="btn btn--ghost btn--sm speak-accent" data-action="speak" data-text="${w}" data-kind="word" data-accent="uk" aria-label="Nghe giọng Anh (${w})" title="Giọng Anh">UK</button>
      </span>` : ''}
      <span class="dict-ext__label">Tra thêm:</span>
      ${EXT_KEYS.map((k) => (EXT_SITES[k].popup && usePopup
        ? html`<button type="button" class="btn btn--ghost btn--sm dict-ext__link" data-ext-site="${k}" data-ext-word="${w}" title="Mở “${w}” trên ${EXT_SITES[k].name} (cửa sổ nhỏ cạnh app, cần mạng)">${EXT_SITES[k].name}</button>`
        : html`<a class="btn btn--ghost btn--sm dict-ext__link" href="${extUrl(w, k)}" target="_blank" rel="noopener noreferrer" title="Mở “${w}” trên ${EXT_SITES[k].name} (tab mới, cần mạng)">${EXT_SITES[k].name}</a>`))}
    </div>`;
  }

  /** Khối định nghĩa học tập có cấu trúc chuẩn TOEIC (nhãn lĩnh vực, nghĩa Việt, ví dụ song ngữ ẩn/hiện, cụm từ, lưu ý). */
  function learnerSection(learner) {
    if (!learner) return '';
    const groups = [];
    for (const s of learner.senses || []) {
      const p = s.pos || '';
      let g = groups.find((x) => x.pos === p);
      if (!g) groups.push(g = { pos: p, list: [] });
      g.list.push(s);
    }
    const hasEx = (learner.senses || []).some((s) => s.examples && s.examples.length);
    return html`<div class="dict-learner" data-dict-learner-box>
      <div class="dict-learner__head">
        <span class="dict-learner__title">${TA.icon('spark', { size: 15 })}<span>Định nghĩa học tập TOEIC</span><span class="chip chip--accent dict-learner__badge">tra được khi mất mạng</span></span>
        ${hasEx ? html`<button type="button" class="btn btn--ghost btn--sm dict-toggle-ex" data-dict-toggle-ex aria-pressed="false">Ẩn ví dụ</button>` : ''}
      </div>
      ${groups.map((g) => html`<div class="dict-learner__group">
        ${g.pos ? html`<div class="dict-learner__pos">${posFull(g.pos)}</div>` : ''}
        <ol class="dict-learner__senses">${g.list.map((s) => html`<li class="dict-learner__sense">
          <div class="dict-learner__line">
            <strong class="dict-learner__vi">${s.vi}</strong>
            ${s.tag ? html`<span class="dict-learner__tag">${s.tag}</span>` : ''}
          </div>
          ${s.explain ? html`<p class="dict-learner__explain">${s.explain}</p>` : ''}
          ${s.examples && s.examples.length ? html`<ul class="dict-learner__examples">${s.examples.map((ex) => html`<li>
            <span class="dict-learner__en" lang="en">${ex.en}</span>
            ${ex.vi ? html`<span class="dict-learner__exvi">${ex.vi}</span>` : ''}
          </li>`)}</ul>` : ''}
        </li>`)}</ol>
      </div>`)}
      ${learner.phrases && learner.phrases.length ? html`<div class="dict-learner__sub">
        <div class="dict-learner__subhead">Cụm từ &amp; cấu trúc TOEIC</div>
        <ul class="dict-learner__phrases">${learner.phrases.map((p) => html`<li>
          <span class="dict-learner__phrase-text"><b lang="en">${p.en}</b>${p.vi ? html` <span class="muted">— ${p.vi}</span>` : ''}</span>
        </li>`)}</ul>
      </div>` : ''}
      ${learner.note ? html`<div class="dict-learner__note">
        ${TA.icon('info', { size: 15 })}
        <div><b>Lưu ý sử dụng:</b> ${learner.note}</div>
      </div>` : ''}
    </div>`;
  }

  /** Chữ của một nghĩa: tiếng Việt nếu có, không thì tiếng Anh (en: true). */
  function senseOf(s) {
    const vi = s && s.vi ? String(s.vi) : '';
    const en = s && s.en ? String(s.en) : '';
    return { text: vi || en, en: !vi && !!en };
  }

  /** Một nghĩa trong danh sách: nghĩa chỉ có tiếng Anh mang nhãn "tiếng Anh" (cạnh nguồn, để không nhầm với nghĩa tiếng Việt). */
  function senseLine(s) {
    const { text, en } = senseOf(s);
    return html`${en ? html`<span class="dict-lang">tiếng Anh</span> ` : ''}<span lang="${en ? 'en' : 'vi'}">${text}</span>${s.reverse ? html` <span class="dict-lang dict-lang--soft" title="Suy ngược từ mục từ tiếng Việt có chú nghĩa đúng bằng từ này">suy ngược</span>` : ''} ${srcTag(s.source)}`;
  }

  /** "records (số nhiều) · recorded (quá khứ) …" của khối dict.forms. */
  function formsText(forms) {
    if (!forms) return '';
    return FORM_LABEL.filter(([k]) => forms[k]).map(([k, l]) => `${forms[k]} (${l})`).join(' · ');
  }

  const row = (label, body) => html`<div><dt>${label}</dt><dd>${body}</dd></div>`;

  /** Phần thông tin chung của khối chi tiết (họ từ đã có bảng riêng nên không lặp). */
  function facts(d) {
    const rows = [];
    if (d.forms) rows.push(row('Dạng từ', html`<span lang="en">${formsText(d.forms)}</span> ${srcTag(d.forms.source)}`));
    if (d.synonyms) rows.push(row('Đồng nghĩa', enList(d.synonyms)));
    if (d.antonyms) rows.push(row('Trái nghĩa', enList(d.antonyms)));
    if (d.collocations) {
      rows.push(row('Đi với', html`<ul class="dict-list dict-colloc">${d.collocations.map((c) => {
        const pct = c.score == null ? null : Math.round(c.score * 100);
        return html`<li><span lang="en">${c.text}</span>${pct == null ? html`<span></span>` : V.meter(pct, 100, { thin: true, label: `Độ hay gặp của “${c.text}”: ${pct}%` })}${srcTag(c.source)}</li>`;
      })}</ul>`));
    }
    if (d.examples) {
      rows.push(row('Ví dụ', html`<ul class="dict-list">${d.examples.map((x) => {
        const safe = x.url ? U.safeUrl(x.url) : '#';
        return html`<li><span lang="en">${x.en}</span>${x.vi ? html` <span class="muted">${x.vi}</span>` : ''} ${srcTag(x.source)}${x.credit ? html` <span class="dict-aside">${x.credit}${x.license ? ` · ${x.license}` : ''}</span>` : ''}${x.url && safe !== '#' ? html` <a class="xs" href="${safe}" target="_blank" rel="noopener noreferrer">Nguồn</a>` : ''}</li>`;
      })}</ul>`));
    }
    if (d.level && V.levelText(d.level)) rows.push(row('Mức độ', html`${V.levelTitle(d.level)}`));
    return rows.length ? html`<dl class="dict-facts">${rows}</dl>` : '';
  }

  /** Khối "Từ điển" ở chi tiết từ (card.dict), gấp sẵn; họ từ đã hiện ở bảng họ từ phía trên nên không lặp lại. */
  function block(card) {
    const d = TA.vocab.dictOf(card);
    const learner = card && card.word && TA.dict && TA.dict.lookupLearner ? TA.dict.lookupLearner(card.word, card.pos) : null;
    if (!d && !learner) return '';
    const groups = [];
    for (const s of (d && d.senses) || []) {
      const p = s.pos || '';
      let g = groups.find((x) => x.pos === p);
      if (!g) groups.push(g = { pos: p, list: [] });
      g.list.push(s);
    }
    const lvl = d && d.level && V.levelText(d.level);
    return html`<details class="dict-block">
      <summary>${TA.icon('book')}<span>Từ điển</span>${lvl ? html`<span class="chip chip--outline level-chip" title="${V.levelTitle(d.level)}"><span class="sr-only">Mức độ: </span>${lvl}</span>` : ''}${d && d.retrieved ? html`<span class="dict-aside">tra ngày ${U.fmtDate(d.retrieved, 'numeric')}</span>` : ''}</summary>
      ${learnerSection(learner)}
      ${groups.length ? html`<dl class="dict-facts">${groups.map((g) => row(posFull(g.pos), html`<ol class="dict-meanings">${g.list.map((s) => html`<li>${senseLine(s)}</li>`)}</ol>`))}</dl>` : ''}
      ${d ? facts(d) : ''}
    </details>`;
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

  TA.dictView = { SOURCE, EXT_SITES, formsText, senseOf, extUrl, extBar, block, ipaBadge };
})(window.TA);
