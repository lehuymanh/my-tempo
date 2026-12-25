/**
 * Ảnh người học tự thêm cho từ vựng: thu nhỏ còn khoảng 320 px (WebP; trình duyệt không xuất được WebP thì JPEG)
 * bằng canvas, lưu trong IndexedDB (TA.storage.files); từ vựng chỉ giữ id tệp (item.imageFile).
 * Không bao giờ ghi dữ liệu ảnh vào state (localStorage).
 *
 *   await TA.media.setImage(itemId, file)   // thêm hoặc thay ảnh, xoá tệp cũ
 *   await TA.media.clearImage(itemId)
 *   TA.media.hydrate(root)                  // hiện img[data-file] (IndexedDB), ẩn img[data-media] tệp lỗi
 *   TA.media.bindPicker({ scope, zone, input, onFile })  // chọn tệp, kéo thả, dán Ctrl V
 */
(function (TA) {
  'use strict';

  const MAX = 320;
  const NOTE_MAX = 1280;
  const BAD_IMAGE = 'Tệp này không phải ảnh hoặc đã hỏng. Chọn ảnh JPG, PNG hoặc WebP khác.';
  const ACCEPT = /^image\/(png|jpe?g|webp|gif|bmp|avif)$/i;
  const urls = new Map(); // id tệp → object URL (dùng lại khi trang vẽ lại, không nháy ảnh)

  async function decode(file) {
    if (typeof createImageBitmap === 'function') {
      try { return await createImageBitmap(file); } catch { /* thử bằng <img> */ }
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(BAD_IMAGE)); };
      img.src = url;
    });
  }
  const toBlob = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality));

  /** Thu nhỏ ảnh để cạnh dài ≤ max px → { blob (image/webp hoặc image/jpeg), width, height }. */
  async function shrink(file, max = MAX, quality = {}) {
    if (!file || !ACCEPT.test(file.type || '')) throw new Error('Chỉ nhận ảnh JPG, PNG, WebP hoặc GIF.');
    const src = await decode(file);
    const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight;
    if (!w0 || !h0) throw new Error(BAD_IMAGE);
    const k = Math.min(1, max / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, w, h);
    let blob = await toBlob(canvas, 'image/webp', quality.webp ?? 0.82);
    if (!blob || blob.type !== 'image/webp') {
      // JPEG không có nền trong suốt: vẽ lại trên nền trắng
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, w, h);
      g.drawImage(src, 0, 0, w, h);
      blob = await toBlob(canvas, 'image/jpeg', quality.jpeg ?? 0.85);
    }
    if (typeof src.close === 'function') src.close();
    if (!blob) throw new Error('Không thu nhỏ được ảnh này.');
    return { blob, width: w, height: h };
  }

  /** Lưu ảnh đính kèm vào trang vở (cạnh dài ≤ 1280 px giữ rõ chữ slide). Trả metadata { id, name, type, size }. */
  async function putNoteImage(file) {
    if (!(await TA.storage.files.available())) throw new Error('Không lưu được ảnh trên trình duyệt này.');
    const { blob, width, height } = await shrink(file, NOTE_MAX, { webp: 0.86, jpeg: 0.88 });
    const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
    const name = `ghi-chu-${Date.now()}.${ext}`;
    const f = typeof File === 'function' ? new File([blob], name, { type: blob.type }) : Object.assign(blob, { name });
    const meta = await TA.storage.files.put(f);
    return { ...meta, width, height };
  }

  function safeLightboxSrc(raw) {
    const s = String(raw || '').trim();
    if (!s || /[\u0000-\u001F\u007F]/.test(s)) return '';
    if (/^blob:/i.test(s)) return s;
    if (/^data:image\/(?:png|jpe?g|webp|gif|bmp|avif)[;,]/i.test(s)) return s;
    // Đường dẫn tương đối cùng nguồn: chặn scheme lạ (`https:`, `javascript:`) và protocol-relative (`//evil.com`, `/\evil.com`)
    if (/^[a-z][a-z0-9+.-]*:/i.test(s) || /^\/[\/\\]/.test(s) || /^\\/.test(s)) return '';
    return s;
  }

  /** Mở hộp xem phóng to ảnh ghi chú (đóng bằng Esc, bấm nền hoặc nút đóng). */
  function openLightbox(src, alt = '') {
    const safeSrc = safeLightboxSrc(src);
    if (!safeSrc || typeof document === 'undefined' || !document.createElement) return;
    document.querySelectorAll('.note-lightbox').forEach((d) => d.remove());
    const dlg = document.createElement('dialog');
    dlg.className = 'note-lightbox';
    dlg.setAttribute('aria-label', alt || 'Xem ảnh phóng to');
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn--ghost btn--icon note-lightbox__close';
    closeBtn.setAttribute('aria-label', 'Đóng ảnh');
    closeBtn.innerHTML = String(TA.icon ? TA.icon('x') : '×');
    const img = document.createElement('img');
    img.className = 'note-lightbox__img';
    img.src = safeSrc;
    img.alt = alt || '';
    const cap = document.createElement('p');
    cap.className = 'note-lightbox__cap small';
    cap.textContent = alt || '';
    dlg.appendChild(closeBtn);
    dlg.appendChild(img);
    if (alt) dlg.appendChild(cap);
    document.body.appendChild(dlg);
    const cleanup = () => { if (!dlg.isConnected) return; if (TA.ui && TA.ui.dismiss) TA.ui.dismiss(dlg); else dlg.remove(); };
    closeBtn.addEventListener('click', () => { if (typeof dlg.close === 'function') dlg.close(); else cleanup(); });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) { if (typeof dlg.close === 'function') dlg.close(); else cleanup(); } });
    dlg.addEventListener('close', cleanup, { once: true });
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  }

  function forget(id) {
    const u = urls.get(id);
    if (u) { URL.revokeObjectURL(u); urls.delete(id); }
  }
  async function removeFile(id) {
    if (!id) return;
    forget(id);
    try { await TA.storage.files.remove(id); } catch { /* không có IndexedDB */ }
  }

  /** Thêm hoặc thay ảnh riêng của từ; trả về id tệp mới. Tệp ảnh cũ bị xoá khỏi IndexedDB. */
  async function setImage(itemId, file) {
    if (!(await TA.storage.files.available())) throw new Error('Trình duyệt không cho lưu ảnh (IndexedDB bị tắt).');
    const item = TA.store.get().vocab.find((v) => v.id === itemId);
    if (!item) throw new Error('Không tìm thấy từ này.');
    const { blob } = await shrink(file);
    const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
    const base = TA.util.fold(item.word).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'anh';
    const name = `${base}.${ext}`;
    const f = typeof File === 'function' ? new File([blob], name, { type: blob.type }) : Object.assign(blob, { name });
    const meta = await TA.storage.files.put(f);
    let old = null;
    TA.store.update((s) => { old = TA.vocab.setImageFile(s, itemId, meta.id); });
    if (old && old !== meta.id) await removeFile(old);
    return meta.id;
  }

  /** Bỏ ảnh riêng của từ (xoá tệp khỏi IndexedDB). */
  async function clearImage(itemId) {
    let old = null;
    TA.store.update((s) => { old = TA.vocab.setImageFile(s, itemId, ''); });
    await removeFile(old);
  }

  async function urlFor(id) {
    if (urls.has(id)) return urls.get(id);
    const u = await TA.storage.files.objectURL(id);
    if (u) urls.set(id, u);
    return u;
  }

  /** Hiện ảnh IndexedDB (img[data-file]) và ẩn khung ảnh của tệp không mở được (img[data-media]). */
  function hydrate(root) {
    if (!root) return;
    root.querySelectorAll('img[data-media]').forEach((img) => {
      const hide = () => { const f = img.closest('figure'); if (f) f.hidden = true; };
      if (img.complete && img.getAttribute('src') && img.naturalWidth === 0) hide();
      else img.addEventListener('error', hide, { once: true });
    });
    root.querySelectorAll('img[data-file]').forEach(async (img) => {
      const drop = () => { const f = img.closest('figure'); if (f) f.remove(); };
      if (img.classList && img.classList.contains('note-img') && !img.dataset.lbBound) {
        img.dataset.lbBound = '1';
        img.title = img.title || 'Bấm để phóng to';
        img.addEventListener('click', () => {
          if (img.getAttribute('src')) openLightbox(img.src, img.alt || '');
        });
      }
      try {
        const u = await urlFor(img.dataset.file);
        if (!img.isConnected) return;
        if (u) img.src = u; else drop();
      } catch { drop(); }
    });
  }

  const isImage = (f) => !!f && /^image\//i.test(f.type || '');

  /**
   * Vùng chọn ảnh: bấm để chọn tệp (input), kéo thả vào zone, hoặc dán ảnh (Ctrl V) khi tiêu điểm nằm trong scope.
   * onFile(file) nhận tệp ảnh đầu tiên. Trả về hàm gỡ sự kiện dán.
   */
  function bindPicker({ scope, zone, input, onFile }) {
    const pick = (files) => {
      const list = [...(files || [])];
      const f = list.find(isImage);
      if (f) onFile(f);
      else if (list.length) TA.ui.toast('Chỉ nhận tệp ảnh (JPG, PNG, WebP, GIF).', { type: 'info' });
    };
    if (input) input.addEventListener('change', () => { pick(input.files); input.value = ''; });
    if (zone) {
      zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('is-over'); });
      zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
      zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('is-over'); pick(e.dataTransfer && e.dataTransfer.files); });
    }
    const onPaste = (e) => {
      const f = [...((e.clipboardData && e.clipboardData.files) || [])].find(isImage);
      if (!f) return; // dán chữ vào ô nhập: giữ nguyên
      e.preventDefault();
      onFile(f);
    };
    if (scope) scope.addEventListener('paste', onPaste);
    return () => { if (scope) scope.removeEventListener('paste', onPaste); };
  }

  TA.media = { MAX, NOTE_MAX, shrink, setImage, clearImage, putNoteImage, openLightbox, removeFile, urlFor, hydrate, bindPicker, forget };
})(window.TA);
