/**
 * Tab “Bài học”: mục tiêu buổi học, tài liệu lớp (chỉ đọc, từ content/),
 * bài học của bạn (Markdown), liên kết và tệp đính kèm (IndexedDB).
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;

  const fileIcon = (type = '') => (type.startsWith('audio') ? 'headphones' : type.startsWith('image') ? 'grid' : 'file');

  const slashOn = (state) => !!(state.settings && state.settings.vocabUpgrade && state.settings.vocabUpgrade.slashReading);
  const locked = () => !!(TA.router && TA.router.isExamLocked && TA.router.isExamLocked());

  /** Gắn TA.readingAid vào tài liệu lớp và bản xem bài học; trả hàm vẽ lại trang trí. */
  function mountReadingAid(root, ctx, sessionId) {
    const boxes = () => [...root.querySelectorAll('.material .prose, [data-preview]')].filter((el) => !el.hidden);
    let alive = true;
    let ready = false;
    ctx.cleanup(() => { alive = false; });
    const paint = () => {
      if (!alive || !ready || locked()) return;
      const state = TA.store.get();
      const slash = slashOn(state);
      const sum = TA.readingAid.combine(boxes().map((el) => TA.readingAid.decorate(el, state, { slash })));
      const bar = root.querySelector('[data-aid-bar]');
      if (!bar) return;
      bar.hidden = !sum.words.length;
      const label = bar.querySelector('[data-aid-label]');
      label.textContent = sum.label;
      label.title = sum.note;
      bar.querySelector('[data-aid-slash]').setAttribute('aria-pressed', String(slash));
    };
    TA.dict.ensureCore().then(() => { ready = true; paint(); }).catch(() => { /* chưa có lõi: để nguyên bài */ });
    ctx.on('click', '[data-aid-slash]', () => {
      const on = !slashOn(TA.store.get());
      TA.store.update((s) => { s.settings.vocabUpgrade = { ...(s.settings.vocabUpgrade || {}), slashReading: on }; }, { quiet: true });
      paint();
    });
    ctx.on('click', '[data-ra-word]', (e) => {
      const p = TA.readingAid.pickedFrom(e.target);
      if (p && TA.lookup) TA.lookup.open({ ...p, sessionId });
    });
    return paint;
  }

  TA.registry.sessionSection({
    id: 'lesson', label: 'Bài học', icon: 'book', order: 10,
    render({ session: s }) {
      const hasOwn = !!(s.lesson?.content || '').trim();
      const mat = s.material;
      return html`<div class="stack" style="gap:28px">
        <section>
          <label class="field__label" for="f-goal" style="display:block;margin-bottom:6px">Mục tiêu buổi học</label>
          <textarea id="f-goal" class="writing" style="min-height:70px" data-field="goal" data-autosize rows="2"
            placeholder="Một câu cụ thể: sau buổi này mình làm được gì? vd. Làm đúng ≥ 8/10 câu giới từ chỉ thời gian trong 90 giây.">${s.goal || ''}</textarea>
          <p class="field__hint" style="margin-top:6px">Mục tiêu cụ thể, đo được hiệu quả hơn “cố gắng hết sức” (Locke & Latham, 2002).</p>
        </section>

        <div class="row-wrap reading-aid-bar" data-aid-bar hidden><span class="small muted" data-aid-label></span><button type="button" class="btn btn--sm btn--ghost" data-aid-slash aria-pressed="false">Ngắt cụm /</button></div>

        ${mat && (mat.content || (mat.resources || []).length) ? html`<section>
          <div class="section-head"><h3 class="section-title">Tài liệu buổi học</h3>
            <span class="chip chip--info" title="Đồng bộ từ content/sessions/${s.contentId}. Sửa tệp nguồn rồi chạy lại công cụ build để cập nhật.">${TA.icon('book')}Tài liệu lớp · chỉ đọc</span></div>
          <div class="material">
            ${mat.content ? html`<div class="prose">${TA.markdown.render(mat.content)}</div>` : ''}
            ${(mat.resources || []).length ? html`<div class="resource-list" style="margin-top:16px">${mat.resources.map((r) => html`
              <div class="resource">${TA.icon(/\.(mp3|m4a|wav|ogg)$/i.test(r.url) ? 'headphones' : /^https?:/.test(r.url) ? 'link' : 'file')}
                <a href="${U.safeUrl(r.url)}" target="_blank" rel="noopener">${r.label || r.url}</a></div>`)}</div>` : ''}
            ${mat.source ? html`<p class="xs muted" style="margin-top:12px">Nguồn: ${mat.source}</p>` : ''}
          </div>
        </section>` : ''}

        <section class="editor">
          <div class="editor__bar">
            <h3 class="section-title">${mat ? 'Ghi thêm của bạn' : 'Nội dung bài học'}</h3>
            <div class="segmented" role="group" aria-label="Chế độ soạn">
              <button type="button" data-mode="write" aria-pressed="${!hasOwn}">Viết</button>
              <button type="button" data-mode="read" aria-pressed="${hasOwn}">Xem</button>
            </div>
          </div>
          <textarea id="f-lesson" class="writing" data-field="lesson.content" data-autosize rows="8" ${hasOwn ? 'hidden' : ''}
            placeholder="Chép lại nội dung chính của buổi học. Hỗ trợ Markdown: ## tiêu đề, **đậm**, - danh sách, | bảng |, ==tô sáng==">${s.lesson?.content || ''}</textarea>
          <div class="editor__preview prose" ${hasOwn ? '' : 'hidden'} data-preview>${TA.markdown.render(s.lesson?.content || '')}</div>
        </section>

        <section>
          <div class="section-head"><h3 class="section-title">Liên kết & tài liệu</h3></div>
          <div class="resource-list">${(s.lesson?.resources || []).map((r, i) => html`
            <div class="resource">${TA.icon(/^https?:/.test(r.url) ? 'link' : 'file')}
              <a href="${U.safeUrl(r.url)}" target="_blank" rel="noopener">${r.label || r.url}</a>
              <button type="button" class="btn btn--ghost btn--icon btn--sm" data-remove-res="${i}" aria-label="Xoá liên kết">${TA.icon('x')}</button></div>`)}</div>
          <form class="row-wrap" data-res-form style="margin-top:10px" novalidate>
            <input class="input input--sm" name="label" aria-label="Tên liên kết" placeholder="Tên (vd. Video bài giảng)" style="flex:1;min-width:140px">
            <input class="input input--sm" name="url" aria-label="Đường dẫn liên kết" placeholder="https://… hoặc tai-lieu/tep.pdf" style="flex:2;min-width:180px" required>
            <button class="btn btn--sm" type="submit">${TA.icon('plus')}Thêm</button>
          </form>
          <p class="field__hint" style="margin-top:6px">Đường dẫn tương đối như <code>tai-lieu/buoi-5/de.pdf</code> mở tệp nằm cạnh index.html.</p>
        </section>

        <section>
          <div class="section-head"><h3 class="section-title">Tệp đính kèm</h3><span class="card__hint">${TA.storage.mode === 'server' ? 'Lưu trên máy (du-lieu/tep/)' : 'Lưu trong trình duyệt (IndexedDB)'}</span></div>
          <div class="resource-list" style="margin-bottom:10px">${(s.attachments || []).map((f) => html`
            <div class="resource">${TA.icon(fileIcon(f.type))}
              <span class="resource__name">${f.name}</span><span class="xs muted nowrap">${U.fmtBytes(f.size)}</span>
              <button type="button" class="btn btn--ghost btn--sm" data-open-file="${f.id}">Mở</button>
              <button type="button" class="btn btn--ghost btn--icon btn--sm" data-remove-file="${f.id}" aria-label="Xoá tệp ${f.name}">${TA.icon('trash')}</button></div>`)}</div>
          <label class="dropzone" data-drop>
            ${TA.icon('upload')}
            <span><b>Kéo thả tệp vào đây</b> hoặc bấm để chọn · PDF, ảnh, audio</span>
            <input type="file" multiple class="sr-only" data-file-input accept=".pdf,image/*,audio/*,.doc,.docx,.txt">
          </label>
        </section>
      </div>`;
    },
    mount(root, ctx, s) {
      const id = s.id;
      const ta = root.querySelector('#f-lesson');
      const prev = root.querySelector('[data-preview]');
      const paintAid = TA.readingAid && TA.dict ? mountReadingAid(root, ctx, id) : () => {};
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-mode]');
        if (!b) return;
        const read = b.dataset.mode === 'read';
        root.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        if (read) prev.innerHTML = String(TA.markdown.render(ta.value));
        ta.hidden = read;
        prev.hidden = !read;
        paintAid();
        if (!read) { ta.focus(); ta.dispatchEvent(new Event('input')); }
      });
      prev.addEventListener('dblclick', (e) => {
        if (e.target.closest && e.target.closest('[data-ra-word]')) return;
        // Nhấp đúp vào chữ là để chọn từ (tạo thẻ, tra từ); nhấp đúp vào chỗ trống mới sang Viết
        const sel = window.getSelection && window.getSelection();
        if (sel && String(sel).trim()) return;
        root.querySelector('[data-mode="write"]').click();
      });

      root.querySelector('[data-res-form]').addEventListener('submit', (e) => {
        e.preventDefault();
        const f = e.target;
        // Chuẩn hoá và chặn liên kết không an toàn (javascript:, C:\…) ngay khi nhập; lúc hiển thị lọc thêm lần nữa
        const link = U.normalizeLink(f.url.value);
        if (!link.ok) { TA.ui.toast(link.reason, { type: 'error', timeout: 7000 }); f.url.focus(); return; }
        const url = link.url;
        const label = f.label.value.trim();
        TA.store.update((st) => {
          const cur = TA.sessions.get(st, id);
          TA.sessions.update(st, id, { lesson: { resources: [...(cur.lesson?.resources || []), { label, url }] } });
        });
        // Trang đã vẽ lại: đưa focus về ô “Tên” của form mới để thêm liên kết tiếp
        document.querySelector('#app-main [data-res-form] [name="label"]')?.focus();
      });
      ctx.on('click', '[data-remove-res]', (e, b) => {
        const i = Number(b.dataset.removeRes);
        const list = () => (TA.sessions.get(TA.store.get(), id)?.lesson?.resources || []);
        const old = list()[i];
        if (!old) return;
        TA.store.update((st) => { TA.sessions.update(st, id, { lesson: { resources: list().filter((_, k) => k !== i) } }); });
        TA.ui.toast('Đã xoá liên kết', { action: { label: 'Hoàn tác', run: () => TA.store.update((st) => {
          const cur = TA.sessions.get(st, id);
          if (cur) TA.sessions.update(st, id, { lesson: { resources: [...list().slice(0, i), old, ...list().slice(i)] } });
        }) } });
      });

      // Tệp đính kèm
      const drop = root.querySelector('[data-drop]');
      const input = root.querySelector('[data-file-input]');
      const addFiles = async (files) => {
        if (!files.length) return;
        if (!(await TA.storage.files.available())) {
          TA.ui.toast('Trình duyệt không cho lưu tệp. Hãy đặt tệp vào thư mục tai-lieu/ và thêm liên kết.', { type: 'error', timeout: 6000 });
          return;
        }
        const metas = [];
        for (const f of files) {
          if (f.size > 50 * 1024 * 1024) { TA.ui.toast(`“${f.name}” lớn hơn 50 MB — hãy lưu trong thư mục tai-lieu/`, { type: 'error' }); continue; }
          try { metas.push(await TA.storage.files.put(f)); } catch (err) { TA.ui.toast(`Không lưu được “${f.name}”`, { type: 'error' }); }
        }
        if (metas.length) {
          TA.store.update((st) => {
            const cur = TA.sessions.get(st, id);
            TA.sessions.update(st, id, { attachments: [...(cur.attachments || []), ...metas] });
          });
          TA.ui.toast(`Đã đính kèm ${metas.length} tệp`);
        }
      };
      if (input) input.addEventListener('change', () => { addFiles([...(input.files || [])]); input.value = ''; });
      if (drop) {
        drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); });
        drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
        drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('is-over'); addFiles([...(e.dataTransfer?.files || [])]); });
      }
      ctx.on('click', '[data-open-file]', async (e, b) => {
        try { await TA.storage.files.open(b.dataset.openFile); } catch (err) { TA.ui.toast(err.message, { type: 'error' }); }
      });
      ctx.on('click', '[data-remove-file]', async (e, b) => {
        const fid = b.dataset.removeFile;
        const tep = (TA.sessions.get(TA.store.get(), id)?.attachments || []).find((f) => f.id === fid);
        const ok = await TA.ui.confirm({ title: 'Xoá tệp đính kèm?', message: `${tep && tep.name ? `“${tep.name}”` : 'Tệp này'} bị xoá khỏi Nhịp, không lấy lại được. Tệp gốc bạn đã chọn trên máy không bị đụng tới.`, confirmLabel: 'Xoá', danger: true });
        if (!ok) return;
        try { await TA.storage.files.remove(fid); } catch { /* đã mất */ }
        TA.store.update((st) => {
          const cur = TA.sessions.get(st, id);
          TA.sessions.update(st, id, { attachments: (cur.attachments || []).filter((f) => f.id !== fid) });
        });
      });
    },
  });
})(window.TA);
