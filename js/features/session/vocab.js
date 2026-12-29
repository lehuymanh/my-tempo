/**
 * Tab “Từ vựng” của buổi học — thêm nhanh 2 trường (giảm tải nhận thức),
 * chi tiết đầy đủ trong panel.
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;

  TA.registry.sessionSection({
    id: 'vocab', label: 'Từ vựng', icon: 'cards', order: 30,
    count: (state, s) => TA.sessions.vocabOf(state, s).length,
    render({ state, session: s }) {
      const words = TA.sessions.vocabOf(state, s);
      return html`<div class="stack" style="gap:20px">
        <form class="card card--flat card--pad-sm" data-quick novalidate>
          <div class="row-wrap" style="align-items:flex-end">
            <label class="field" style="flex:1;min-width:160px"><span class="field__label">Từ mới</span>
              <input id="quick-word" class="input" name="word" autocomplete="off" lang="en" placeholder="vd. postpone" required></label>
            <label class="field" style="flex:1.4;min-width:180px"><span class="field__label">Nghĩa</span>
              <input id="quick-meaning" class="input" name="meaning" autocomplete="off" placeholder="vd. hoãn lại"></label>
            <button class="btn btn--primary" type="submit">${TA.icon('plus')}Thêm</button>
          </div>
          <p class="field__hint spell-line" data-spell hidden aria-live="polite" style="margin-top:8px"></p>
          <div class="row-wrap" style="margin-top:10px">
            <button type="button" class="link-btn" data-action="detail">Thêm với đầy đủ chi tiết</button>
            <span class="muted">·</span>
            <button type="button" class="link-btn" data-action="bulk">Nhập nhiều từ một lúc</button>
            <span class="spacer"></span>
            <span class="small muted" data-dup></span>
          </div>
        </form>

        ${words.length ? html`
          <div class="section-head" style="margin-bottom:0">
            <h3 class="section-title">${words.length} từ của buổi này</h3>
            <a class="btn btn--sm" href="#/review?session=${s.id}">${TA.icon('repeat')}Ôn các từ này</a>
          </div>
          <div class="word-grid">${words.map((w) => TA.views.wordCard(w))}</div>`
        : TA.views.empty({ icon: 'cards', title: 'Chưa có từ mới', text: 'Ghi ngay 5–15 từ quan trọng nhất của buổi. Mỗi từ sẽ được lên lịch ôn tự động.' })}
      </div>`;
    },
    mount(root, ctx, s) {
      const form = root.querySelector('[data-quick]');
      const dup = root.querySelector('[data-dup]');
      TA.wordTools.bindSpell(form.word, root.querySelector('[data-spell]'));
      form.word.addEventListener('input', () => {
        const d = TA.vocab.findDuplicate(TA.store.get(), form.word.value);
        dup.textContent = d ? `“${d.word}” đã có trong sổ` : '';
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const word = form.word.value.trim();
        const meaning = form.meaning.value.trim();
        if (!word) { form.word.focus(); return; }
        if (TA.vocab.findDuplicate(TA.store.get(), word)) { TA.ui.toast(`“${word}” đã có trong sổ`, { type: 'info' }); return; }
        let added;
        TA.store.update((st) => { added = TA.vocab.add(st, { word, meaning, date: s.date, sessionId: s.id }); });
        TA.ui.toast(meaning ? `Đã thêm “${word}”` : `Đã thêm “${word}”. Thêm nghĩa để đưa vào ôn tập`);
        root.querySelector('[data-spell]').hidden = true;
        // Tự tìm phiên âm (Cài đặt → Phát âm, mặc định tắt; chỉ khi mở bằng Nhip.cmd): điền sau, không chặn việc gõ tiếp
        if (TA.wordTools.available() && TA.store.get().settings.speech?.autoIpa) {
          TA.wordTools.ipa(word).then((r) => {
            if (!r || !r.ipa) return;
            TA.store.update((st) => {
              const c = st.vocab.find((v) => v.id === added.id);
              if (c && !c.ipa) { c.ipa = r.ipa; c.ipaSource = 'wiktionary'; c.updatedAt = new Date().toISOString(); }
            }, { quiet: true });
          }).catch(() => { /* mất mạng: để trống, người học tự thêm sau */ });
        }
        requestAnimationFrame(() => document.getElementById('quick-word')?.focus());
      });
      form.meaning.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); form.requestSubmit(); } });
      // Enter khi đang gõ dở bằng bộ gõ (Telex: isComposing, keyCode 229) chỉ chốt chữ
      form.word.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); form.meaning.focus(); } });
      root.querySelector('[data-action="detail"]').addEventListener('click', () => TA.forms.vocab({ date: s.date, sessionId: s.id }));
      root.querySelector('[data-action="bulk"]').addEventListener('click', () => TA.forms.bulkVocab({ date: s.date, sessionId: s.id }));
      ctx.on('click', '[data-action="speak"]', (e, b) => TA.ui.speakFrom(b)); // data-slow: "Nghe chậm" theo Cài đặt
      ctx.on('click', '[data-action="edit-word"]', (e, b) => {
        const card = TA.store.get().vocab.find((v) => v.id === b.dataset.id);
        if (card) TA.forms.vocab({ card });
      });
    },
  });
})(window.TA);
