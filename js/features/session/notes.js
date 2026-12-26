/**
 * Tab “Ghi chú” — mẫu Cornell: câu hỏi gợi ý | ghi chú | tóm tắt.
 * Chế độ tự kiểm tra (?quiz=1) che ghi chú để người học nhớ lại từ câu gợi ý
 * (retrieval practice), rồi ghi nhận lần tự kiểm tra theo lịch 1 → 3 → 7 → 21 ngày.
 */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const U = TA.util;

  /** Chèn sau đoạn đang chọn (không thay nó), Ctrl Z lùi được một bước; thiếu TA.textEdit thì ghi thẳng. */
  function insertAfterSelection(el, text) {
    const end = el.selectionEnd ?? el.value.length;
    if (TA.textEdit && TA.textEdit.replaceRange) {
      TA.textEdit.replaceRange(el, end, end, text);
      return;
    }
    el.value = el.value.slice(0, end) + text + el.value.slice(end);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  TA.registry.sessionSection({
    id: 'notes', label: 'Ghi chú', icon: 'pen', order: 20,
    render({ session: s, query, today }) {
      const n = s.notes || {};
      const quiz = query.quiz === '1';
      const preview = !quiz && query.preview === '1';
      const recall = TA.sessions.recallDue(TA.store.get(), today).find((r) => r.session.id === s.id);
      const cues = (n.cues || '').split('\n').map((x) => x.trim()).filter(Boolean);
      const cuesText = n.cues || '';
      const mainText = n.main || '';
      const summaryText = n.summary || '';
      return html`<div class="stack" style="gap:18px">
        <div class="row-wrap" style="justify-content:space-between;gap:12px">
          <p class="small muted" style="max-width:56ch">Cột trái: câu hỏi hoặc từ khoá. Cột phải: ghi chú trong giờ. Cuối cùng tóm tắt 2–3 câu. Khi ôn, che cột phải và tự trả lời các câu hỏi gợi ý.</p>
          <div class="row-wrap" style="gap:8px">
            ${!quiz ? html`<button type="button" class="btn" data-session-mm>${TA.icon('layers')}Sơ đồ Mermaid</button>` : ''}
            <button type="button" class="btn ${preview ? 'btn--primary' : ''}" data-preview aria-pressed="${preview}">${TA.icon(preview ? 'pen' : 'eye')}${preview ? 'Soạn thảo' : 'Xem trước'}</button>
            <button type="button" class="btn ${quiz ? 'btn--primary' : ''}" data-quiz aria-pressed="${quiz}">${TA.icon(quiz ? 'eye' : 'eye-off')}${quiz ? 'Hiện ghi chú' : 'Tự kiểm tra'}</button>
          </div>
        </div>

        ${quiz ? html`<div class="callout">${TA.icon('brain')}<div>
          <strong>Tự kiểm tra:</strong> đọc từng câu gợi ý, trả lời trong đầu hoặc nói to, rồi mới hiện ghi chú để đối chiếu. Cố nhớ (kể cả khi chưa nhớ ra) giúp nhớ lâu hơn đọc lại.
          ${cues.length ? html`<ol style="margin:10px 0 0;padding-left:1.2em">${cues.map((c) => html`<li>${c}</li>`)}</ol>` : html`<p style="margin-top:6px">Chưa có câu gợi ý. Hãy viết vài câu hỏi ở cột trái.</p>`}
        </div></div>` : ''}

        ${preview ? html`<div class="cornell cornell--paper cornell--preview" data-paper="cornell">
          <div>
            <div class="cornell__label"><span>Câu hỏi gợi ý / từ khoá</span></div>
            <div class="prose cornell__md">${cuesText.trim() ? TA.markdown.render(cuesText) : html`<p class="small muted">Chưa có câu hỏi gợi ý.</p>`}</div>
          </div>
          <div>
            <div class="cornell__label"><span>Ghi chú chính</span></div>
            <div class="prose cornell__md" data-cornell-main-preview>${mainText.trim() ? TA.markdown.render(mainText, { mermaidEdit: true }) : html`<p class="small muted">Chưa có nội dung ghi chú.</p>`}</div>
          </div>
          <div class="cornell__summary">
            <div class="cornell__label"><span>Tóm tắt</span></div>
            <div class="prose cornell__md">${summaryText.trim() ? TA.markdown.render(summaryText) : html`<p class="small muted">Chưa có tóm tắt.</p>`}</div>
          </div>
        </div>` : html`<div class="cornell cornell--paper${quiz ? ' is-quiz' : ''}" data-paper="cornell">
          <div>
            <label class="cornell__label" for="f-cues"><span>Câu hỏi gợi ý / từ khoá</span></label>
            <textarea id="f-cues" class="writing" data-field="notes.cues" placeholder="Giữa be và V3 cần từ loại gì?&#10;3 hậu tố danh từ?">${cuesText}</textarea>
          </div>
          <div class="cornell__hide"${attr('inert', quiz)}>
            <label class="cornell__label" for="f-main"><span>Ghi chú (hỗ trợ Markdown & dán ảnh Ctrl+V)</span></label>
            <textarea id="f-main" class="writing" data-field="notes.main" placeholder="Ghi ý chính, ví dụ của thầy cô, mẹo làm bài…">${mainText}</textarea>
            <div class="cornell__veil">${TA.icon('eye-off')}<span>Nhớ lại trước, xem sau.</span></div>
          </div>
          <div class="cornell__summary cornell__hide"${attr('inert', quiz)}>
            <label class="cornell__label" for="f-summary"><span>Tóm tắt (2–3 câu, bằng lời của bạn)</span></label>
            <textarea id="f-summary" class="writing" data-field="notes.summary" placeholder="Điều quan trọng nhất của buổi hôm nay là…">${summaryText}</textarea>
            <div class="cornell__veil"></div>
          </div>
        </div>`}

        ${s.status === 'done' ? html`<div class="row-wrap">
          <button type="button" class="btn ${recall ? 'btn--primary' : ''}" data-recall>${TA.icon('check')}Đánh dấu đã tự kiểm tra</button>
          <span class="small muted">${(s.recalls || []).length ? `Lần gần nhất: ${U.relativeDay(s.recalls[s.recalls.length - 1], today).toLowerCase()}` : 'Chưa tự kiểm tra lần nào'}${recall ? ' · đang đến hạn' : ''}</span>
        </div>` : ''}
      </div>`;
    },
    mount(root, ctx, s) {
      root.querySelector('[data-preview]')?.addEventListener('click', () => {
        ctx.setQuery({ preview: ctx.query.preview === '1' ? '' : '1', quiz: '' });
      });
      root.querySelector('[data-quiz]')?.addEventListener('click', () => {
        ctx.setQuery({ quiz: ctx.query.quiz === '1' ? '' : '1', preview: '' });
      });
      if (ctx.query.preview === '1' && TA.media && TA.media.hydrate) {
        TA.media.hydrate(root);
      }
      const cuesEl = root.querySelector('#f-cues');
      const mainEl = root.querySelector('#f-main');
      const mainPreviewEl = root.querySelector('[data-cornell-main-preview]');

      root.querySelector('[data-session-mm]')?.addEventListener('click', () => {
        if (!TA.mermaidStudio || !TA.mermaidStudio.open || !TA.mermaidLite) return;
        TA.mermaidStudio.open({
          mode: 'create',
          title: '',
          onCommit(fullCode) {
            const fence = TA.mermaidLite.wrapFence(fullCode);
            if (mainEl) {
              const end = mainEl.selectionEnd ?? mainEl.value.length;
              const before = mainEl.value.slice(0, end);
              const lead = before && !/\n\n$/.test(before) ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
              insertAfterSelection(mainEl, `${lead}${fence}\n`);
              TA.ui.toast('Đã thêm sơ đồ vào ghi chú');
              return;
            }
            const cur = (s.notes && s.notes.main) || '';
            const lead = cur && !/\n\n$/.test(cur) ? (cur.endsWith('\n') ? '\n' : '\n\n') : '';
            const next = `${cur}${lead}${fence}\n`;
            TA.store.update((st) => {
              const ss = st.sessions.find((x) => x.id === s.id);
              if (ss) {
                ss.notes = ss.notes || { cues: '', main: '', summary: '' };
                ss.notes.main = next;
              }
            });
            TA.ui.toast('Đã thêm sơ đồ vào ghi chú');
          },
        });
      });

      if (mainPreviewEl && TA.mermaidStudio && TA.mermaidStudio.bindEditable) {
        const offMm = TA.mermaidStudio.bindEditable({
          container: mainPreviewEl,
          getMarkdown: () => ((s.notes && s.notes.main) || ''),
          setMarkdown: (nextMd) => {
            TA.store.update((st) => {
              const ss = st.sessions.find((x) => x.id === s.id);
              if (ss) {
                ss.notes = ss.notes || { cues: '', main: '', summary: '' };
                ss.notes.main = nextMd;
              }
            });
          },
        });
        if (ctx.cleanup) ctx.cleanup(() => offMm && offMm());
      }
      if (cuesEl && mainEl) {
        const LINE = 28;
        const MIN_H = 224;
        const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? window.matchMedia('(min-width: 721px)')
          : null;
        const isDesktop = () => (mq ? mq.matches : (typeof window !== 'undefined' ? window.innerWidth >= 721 : true));
        const snap = (px) => Math.max(MIN_H, Math.ceil(px / LINE) * LINE);
        let syncing = false;
        let lastH = 0;

        const sizeSingle = (el) => {
          if (!el) return;
          el.style.height = 'auto';
          const need = Math.max(MIN_H, el.scrollHeight || 0);
          el.style.height = `${need}px`;
        };

        const syncMobile = () => {
          syncing = true;
          try {
            lastH = 0;
            sizeSingle(cuesEl);
            sizeSingle(mainEl);
          } finally {
            syncing = false;
          }
        };

        const applyHeight = (targetPx) => {
          const next = snap(targetPx);
          const nextStr = `${next}px`;
          lastH = next;
          if (cuesEl.style.height === nextStr && mainEl.style.height === nextStr) return;
          syncing = true;
          try {
            cuesEl.style.height = nextStr;
            mainEl.style.height = nextStr;
          } finally {
            syncing = false;
          }
        };

        const syncPair = (mode = 'auto') => {
          if (syncing) return;
          if (!isDesktop()) {
            if (mode === 'resize') return;
            syncMobile();
            return;
          }
          const cScroll = cuesEl.scrollHeight || 0;
          const mScroll = mainEl.scrollHeight || 0;
          const cOff = Math.round(cuesEl.offsetHeight || 0);
          const mOff = Math.round(mainEl.offsetHeight || 0);
          if (mode === 'input') {
            applyHeight(Math.max(MIN_H, lastH, cScroll, mScroll));
            return;
          }
          if (mode === 'resize') {
            const changed = [];
            if (lastH && cOff && cOff !== lastH) changed.push(cOff);
            if (lastH && mOff && mOff !== lastH) changed.push(mOff);
            if (!changed.length) return;
            const draggedH = Math.max(...changed);
            if (draggedH < lastH) {
              const tryH = snap(draggedH);
              syncing = true;
              try {
                cuesEl.style.height = `${tryH}px`;
                mainEl.style.height = `${tryH}px`;
                const needC = cuesEl.scrollHeight > cuesEl.clientHeight + 1
                  ? cuesEl.scrollHeight + (cuesEl.offsetHeight - cuesEl.clientHeight) : tryH;
                const needM = mainEl.scrollHeight > mainEl.clientHeight + 1
                  ? mainEl.scrollHeight + (mainEl.offsetHeight - mainEl.clientHeight) : tryH;
                const finalH = snap(Math.max(MIN_H, needC, needM));
                lastH = finalH;
                cuesEl.style.height = `${finalH}px`;
                mainEl.style.height = `${finalH}px`;
              } finally {
                syncing = false;
              }
              return;
            }
            applyHeight(Math.max(MIN_H, cScroll, mScroll, draggedH));
            return;
          }
          applyHeight(Math.max(MIN_H, cScroll, mScroll, cOff, mOff));
        };

        syncPair('init');

        const onInput = () => syncPair('input');
        const onViewport = () => syncPair(isDesktop() ? 'init' : 'mobile');
        cuesEl.addEventListener('input', onInput);
        mainEl.addEventListener('input', onInput);
        if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', onViewport);
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('resize', onViewport);
        }

        let ro = null;
        if (typeof ResizeObserver === 'function') {
          ro = new ResizeObserver(() => {
            if (!syncing) syncPair('resize');
          });
          ro.observe(cuesEl);
          ro.observe(mainEl);
        }

        if (ctx.cleanup) {
          ctx.cleanup(() => {
            if (ro) ro.disconnect();
            cuesEl.removeEventListener('input', onInput);
            mainEl.removeEventListener('input', onInput);
            if (mq && typeof mq.removeEventListener === 'function') mq.removeEventListener('change', onViewport);
            if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
              window.removeEventListener('resize', onViewport);
            }
          });
        }
      }
      if (mainEl && TA.media && TA.media.bindPicker && TA.media.putNoteImage) {
        const off = TA.media.bindPicker({
          scope: mainEl,
          zone: mainEl,
          onFile: async (file) => {
            try {
              const meta = await TA.media.putNoteImage(file);
              const end = mainEl.selectionEnd ?? mainEl.value.length;
              const lead = mainEl.value.slice(0, end) && !/\n$/.test(mainEl.value.slice(0, end)) ? '\n' : '';
              insertAfterSelection(mainEl, `${lead}![ảnh bài học](nhip-file://${meta.id})\n`);
              TA.ui.toast('Đã chèn ảnh vào ghi chú');
            } catch (err) {
              TA.ui.toast(err.message || 'Không chèn được ảnh', { type: 'error' });
            }
          },
        });
        if (ctx.cleanup) ctx.cleanup(() => off && off());
      }
      root.querySelector('[data-recall]')?.addEventListener('click', () => {
        const today = U.todayISO();
        const already = (s.recalls || []).includes(today);
        if (already) { TA.ui.toast('Hôm nay đã ghi nhận rồi', { type: 'info' }); return; }
        // Đếm trước khi ghi: markRecall sửa trực tiếp s.recalls
        const k = (s.recalls || []).length;
        TA.store.update((st) => TA.sessions.markRecall(st, s.id, today));
        const next = TA.sessions.RECALL_STEPS[k + 1];
        TA.ui.toast(next ? `Đã ghi nhận. Lần tới sau ${next} ngày` : 'Đã hoàn tất lịch tự kiểm tra của buổi này');
        ctx.setQuery({ quiz: '' });
      });
    },
  });
})(window.TA);
