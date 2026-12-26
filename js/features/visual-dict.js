/**
 * Từ điển Hình ảnh "4800 Visual TOEIC Words" (#/visual-dict).
 * Giữ nguyên cốt lõi tranh minh hoạ sinh động & thiết kế sách gốc:
 *  - Hiển thị trang sách đã Việt hoá phần chữ Hàn (chuyển nhanh Bản Việt hoá / Bản gốc).
 *  - Công tắc "Tấm lọc đỏ": Hiện / Ẩn nghĩa tiếng Việt trong chính khoảng trắng từng ô từ để tự nhớ.
 *  - Bấm trực tiếp vào bất kỳ từ tiếng Anh nào trên trang → nghe phát âm Mỹ/Anh/chậm, xem tranh cắt phóng to,
 *    ghi chú ngữ pháp/dễ nhầm và thêm 1 chạm vào sổ ôn tập FSRS.
 * URL: #/visual-dict?stage=1&page=3&word=p003_w01&q=...
 */
(function (TA) {
  'use strict';

  const { html, raw } = TA.h;
  const U = TA.util;
  const V = TA.views;

  // Trạng thái đọc trong phiên (giữ mượt khi lật trang, không cần tăng SCHEMA)
  const uiState = {
    mode: 'vi',          // 'vi' (Bản Việt hoá) | 'orig' (Bản gốc tiếng Hàn)
    showMeanings: true,  // true = hiện nghĩa Việt trong ô từ; false = chế độ Tấm lọc đỏ (ẩn để tự nhớ)
    wide: false,         // true = phóng to trang sách tối đa tới cỡ gốc 1165px (đưa cột chi tiết xuống dưới)
    peekId: '',          // từ đang hé lộ tạm khi ở chế độ ẩn nghĩa
    // Công cụ lấy toạ độ (#/visual-dict?…&toado=1, chỉ để soạn dữ liệu): chấm và vùng đang vẽ cho một từ, không lưu đâu cả
    coord: { targetId: '', marks: [], focus: null, last: null },
    // Chọn từ: chọn từ danh sách/ô tìm thì cuộn tới chỗ tô sáng trên tranh; chọn trên tranh (cột đơn) thì cuộn tới khung chi tiết
    selFrom: '',
    hits: { q: '', limit: 0 }, // ô tìm: số thẻ đang hiện của câu tìm này (nút Hiện thêm)
    hitsMemo: null,      // { q, limit, scrollY, at } lúc bấm một kết quả tìm: Back về thì giữ số thẻ và chỗ cuộn
    pendingScroll: null, // { q, y }: chỗ cuộn cần trả lại sau lần vẽ này
    listTop: null,       // { page, top } vị trí cuộn của danh sách từ, giữ qua lần vẽ lại
  };

  // Vùng sáng ở lần vẽ trước { page, id, holes, scene }: đổi từ trên cùng trang thì trang giữ nguyên độ tối, chỗ cũ tắt dần, chỗ mới sáng dần;
  // vẽ lại vì việc khác (thêm vào sổ, đổi ẩn nghĩa…) mà vẫn từ đó thì đứng yên, không chạy lại hiệu ứng.
  let lastSpot = null;
  const spotMove = (spot, sel, pageData) => (!spot || !lastSpot || lastSpot.page !== pageData.page ? 'new' : lastSpot.id === sel.id ? 'still' : 'switch');

  /**
   * Tô sáng từ đang chọn trên trang: làm tối dịu cả trang, khoét sáng ô chữ (kèm ô nghĩa), vùng hình và con số trên tranh, mép sáng mềm.
   * Tranh 4800 có vật của từ nhỏ hơn khung (spot.target): khung tranh chỉ tối nhẹ, ô chữ và vật sáng hẳn, không vẽ thêm đường.
   * Oxford: một đường cong mềm (connectorOf) có đầu mũi tên chữ V nhỏ. SVG viewBox 0–1000 kéo giãn theo trang.
   */
  function renderSpot(spot, sel, pageData, move = 'new') {
    const prev = lastSpot;
    lastSpot = null;
    if (!spot) return '';
    const k = (pageData.w || 1165) / (pageData.h || 1654);
    const PW = pageData.w || 1165, PH = pageData.h || 1654;
    const u = (n) => (n * 1000).toFixed(1);
    const grow = (r, px) => {
      const py = px * k;
      const x = Math.max(0, r.x - px), y = Math.max(0, r.y - py);
      return { x, y, w: Math.min(1 - x, r.w + 2 * px), h: Math.min(1 - y, r.h + 2 * py) };
    };
    const frames = spot.label ? TA.visualDict.labelFrames(sel, pageData) : [];
    const link = TA.visualDict.connectorOf(spot, sel, pageData);
    const pic = spot.picture;
    const lit = spot.target || pic;                       // phần sáng hẳn
    const scene = spot.target && pic ? pic : null;       // cảnh chỉ tối nhẹ quanh vật
    const holes = [...frames, ...(lit ? [grow(lit, 0.002)] : [])];
    const cleanWord = String(sel.word || '').replace(/[★*]/g, '').trim();
    const pct = (n) => `${(n * 100).toFixed(2)}%`;
    const place = (r) => `left:${pct(r.x)};top:${pct(r.y)};width:${pct(r.w)};height:${pct(r.h)}`;
    const f = (n) => n.toFixed(1);
    const P = (q) => `${f(q.x * PW)} ${f(q.y * PH)}`;
    let line = '';
    if (link) {
      // Đầu mũi tên chữ V: hai nét ngắn cùng nét với đường, xoay theo tiếp tuyến cuối (link.dir, hướng vào hình)
      const tip = [link.to.x * PW, link.to.y * PH], L = 10, th = 0.5;
      const arm = (s) => { const c = Math.cos(s * th), n = Math.sin(s * th); return [tip[0] - L * (link.dir.x * c - link.dir.y * n), tip[1] - L * (link.dir.x * n + link.dir.y * c)]; };
      const a = arm(1), b = arm(-1);
      const d = `M${P(link.from)}C${P(link.c1)} ${P(link.c2)} ${P(link.to)}`;
      const head = `M${f(a[0])} ${f(a[1])}L${f(tip[0])} ${f(tip[1])}L${f(b[0])} ${f(b[1])}`;
      // Nét được lộ dần bằng mặt nạ: nét không co giãn (non-scaling-stroke) làm hỏng dasharray + pathLength, còn nét mặt nạ thì không
      line = html`<svg class="vd-link" viewBox="0 0 ${PW} ${PH}" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <defs><mask id="vd-link-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="${PW}" height="${PH}"><path class="vd-link__wipe" d="${d}" pathLength="1" fill="none" stroke="#fff" stroke-width="44"></path></mask></defs>
        <g mask="url(#vd-link-mask)"><path class="vd-link__halo" d="${d}"></path><path class="vd-link__line" d="${d}"></path></g>
        <g class="vd-link__head"><path class="vd-link__halo" d="${head}"></path><path class="vd-link__line" d="${head}"></path></g>
      </svg>`;
    }
    const grey = scene ? String(html`<rect x="${u(scene.x)}" y="${u(scene.y)}" width="${u(scene.w)}" height="${u(scene.h)}" fill="#545454"></rect>`) : '';
    const black = String(html`<g filter="url(#vd-spot-soft)">
              ${holes.map((r) => html`<rect x="${u(r.x)}" y="${u(r.y)}" width="${u(r.w)}" height="${u(r.h)}" rx="6" fill="#000"></rect>`)}
              ${spot.marks.map((m) => html`<ellipse cx="${u(m.x)}" cy="${u(m.y)}" rx="${u(0.028)}" ry="${u(0.028 * k)}" fill="#000"></ellipse>`)}
            </g>`);
    lastSpot = { page: pageData.page, id: sel.id, grey, black };
    const from = move === 'switch' ? prev : null;       // từ vừa rời: vùng sáng cũ tắt dần
    const sameScene = !!from && from.grey === grey;
    return html`<svg class="vd-spot${from ? ' is-switch' : ''}" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <defs>
          <filter id="vd-spot-soft" filterUnits="userSpaceOnUse" x="-20" y="-20" width="1040" height="1040"><feGaussianBlur stdDeviation="${(5000 / PW).toFixed(2)} ${(5000 / PH).toFixed(2)}"></feGaussianBlur></filter>
          <mask id="vd-spot-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height="1000">
            <rect x="0" y="0" width="1000" height="1000" fill="#fff"></rect>
            ${sameScene ? TA.h.raw(grey) : ''}
            ${from ? html`<g class="vd-spot__out">${sameScene ? '' : TA.h.raw(from.grey)}${TA.h.raw(from.black)}</g>` : ''}
            <g class="vd-spot__in">${sameScene ? '' : TA.h.raw(grey)}${TA.h.raw(black)}</g>
          </mask>
        </defs>
        <rect class="vd-spot__dim" x="0" y="0" width="1000" height="1000" mask="url(#vd-spot-mask)"></rect>
      </svg>
      ${lit ? html`<span class="vd-spot-box${lit.y < 0.035 ? ' is-top' : ''}" aria-hidden="true" style="${place(lit)}">${spot.label ? '' : html`<span class="vd-spot-box__tag" lang="en">${cleanWord}</span>`}</span>` : ''}
      ${frames.map((r) => html`<span class="vd-frame" aria-hidden="true" style="${place(r)}"></span>`)}
      ${line}`;
  }

  /** Chỉ mục sổ từ theo luật chung TA.vocab.sameWord (giống nhập bộ từ theo sách), để "đã có" ở đây khớp "đã có" ở hộp Bộ từ. */
  function inVocabMap(state) {
    return TA.vocab.wordIndex(state.vocab || []);
  }

  /** Thẻ đã có cho mục sách: theo từ (bỏ dấu sao) + loại từ, rồi theo các dạng viết khác (aliases) của mục. */
  function findVocabCard(vmap, entry) {
    if (!entry) return null;
    for (const w of [entry.word, ...(entry.aliases || [])]) {
      const hit = vmap.find(TA.visualDict.plainWord(w), entry.pos);
      if (hit) return hit;
    }
    return null;
  }

  /** Nghĩa của mục đã nằm trong nghĩa của thẻ chưa (luật chung TA.vocab.hasSense). */
  const hasSense = (card, vi) => TA.vocab.hasSense(card, vi);

  /** Thêm nghĩa của mục sách vào thẻ đã có (giữ nguyên lịch ôn), kèm nguồn ở ghi chú và id mục (vdRefs). */
  function addSenseToCard(s, card, entry) {
    if (!card || !entry || !entry.vi) return false;
    return TA.vocab.addSense(s, card, { vi: entry.vi, source: TA.visualDict.sourceLine(entry), ref: entry.id, tags: [TA.visualDict.bookOf(entry).tag] }) > 0;
  }

  /** Thêm một từ từ trang sách vào sổ FSRS (từ đã có thì không nhân đôi). */
  function addWordToFsrs(entry) {
    if (!entry) return { added: false, card: null };
    const state = TA.store.get();
    const existing = findVocabCard(inVocabMap(state), entry);
    if (existing) return { added: false, card: existing };
    const cleanWord = String(entry.word || '').replace(/[★*]/g, '').trim();
    const today = U.todayISO();
    const noteParts = [];
    if (entry.exampleVi) noteParts.push(`Dịch VD: ${entry.exampleVi}`);
    if (entry.note) noteParts.push(entry.note);
    const src = TA.visualDict.sourceLine(entry);
    if (src) noteParts.push(src);
    let created = null;
    TA.store.update((s) => {
      created = TA.vocab.add(s, {
        word: cleanWord,
        meaning: entry.vi || '',
        ipa: entry.ipa || '',
        pos: entry.pos || '',
        example: entry.example || '',
        collocations: entry.collocation || '',
        note: noteParts.join(' · '),
        date: today,
        tags: [TA.visualDict.bookOf(entry).tag, `stage-${String(entry.stage || 1).padStart(2, '0')}`],
        vdRefs: [entry.id],
      });
    });
    return { added: true, card: created };
  }

  function addPageToFsrs(pageData) {
    if (!pageData || !pageData.words.length) return { added: 0, skipped: 0 };
    const state = TA.store.get();
    const vmap = inVocabMap(state);
    const today = U.todayISO();
    let added = 0;
    let skipped = 0;
    let merged = 0;
    const madeNow = new Set();   // thẻ tạo trong lần bấm này: mục trùng sau đó gộp nghĩa vào, không bỏ mất
    TA.store.update((s) => {
      for (const entry of pageData.words) {
        const hit = findVocabCard(vmap, entry);
        if (hit && madeNow.has(hit.id)) {
          const card = s.vocab.find((v) => v.id === hit.id);
          if (addSenseToCard(s, card, entry)) merged += 1; else skipped += 1;
          continue;
        }
        if (hit) { skipped += 1; continue; }
        const cleanWord = String(entry.word || '').replace(/[★*]/g, '').trim();
        if (!cleanWord) continue;
        const noteParts = [];
        if (entry.exampleVi) noteParts.push(`Dịch VD: ${entry.exampleVi}`);
        if (entry.note) noteParts.push(entry.note);
        const src = TA.visualDict.sourceLine(entry);
        if (src) noteParts.push(src);
        const c = TA.vocab.add(s, {
          word: cleanWord,
          meaning: entry.vi || '',
          ipa: entry.ipa || '',
          pos: entry.pos || '',
          example: entry.example || '',
          collocations: entry.collocation || '',
          note: noteParts.join(' · '),
          date: today,
          tags: [TA.visualDict.bookOf(entry).tag, `stage-${String(entry.stage || 1).padStart(2, '0')}`],
          vdRefs: [entry.id],
        });
        vmap.add(c);
        madeNow.add(c.id);
        added += 1;
      }
    });
    return { added, skipped, merged };
  }

  const serverMode = () => !!(TA.storage && TA.storage.mode === 'server');
  const mbText = (n) => `${(n / 1048576).toFixed(1).replace('.', ',')} MB`;
  let importing = false;

  const setImportButtonsDisabled = (disabled) => {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('[data-vd-import]').forEach((b) => { b.disabled = !!disabled; });
  };

  /** Gửi gói .zip tới máy chủ (thân thô, có tiến độ); trả JSON của máy chủ hoặc ném Error tiếng Việt. */
  function uploadPackageOnce(file, onProgress) {
    return new Promise((resolve, reject) => {
      const x = new window.XMLHttpRequest();
      x.open('POST', '/api/visual-dict/import', true);
      x.setRequestHeader('X-Nhip', '1');
      x.setRequestHeader('Content-Type', 'application/zip');
      if (x.upload) x.upload.onprogress = (e) => onProgress(e.loaded, file.size);
      x.onload = () => {
        let j = null;
        try { j = JSON.parse(x.responseText); } catch { /* không phải JSON */ }
        if (x.status >= 200 && x.status < 300 && j && j.ok) resolve(j);
        else {
          const err = new Error(x.status === 401 ? 'Máy chủ Nhịp vừa khởi động lại: hãy tải lại trang (F5).' : (j && j.error) || `Lỗi máy chủ (HTTP ${x.status})`);
          err.status = x.status;
          reject(err);
        }
      };
      x.onerror = () => reject(new Error('Mất kết nối với máy chủ Nhịp (Nhịp đã tắt? Bấm biểu tượng Nhịp TOEIC để mở lại).'));
      x.send(file);
    });
  }

  async function uploadPackage(file, onProgress) {
    try {
      return await uploadPackageOnce(file, onProgress);
    } catch (err) {
      if (err && err.status === 401 && TA.remote && typeof TA.remote.reauth === 'function' && await TA.remote.reauth()) {
        return uploadPackageOnce(file, onProgress);
      }
      throw err;
    }
  }

  /**
   * Nhập một tệp gói sách đã chọn: (hỏi trước nếu đã có dữ liệu) → tải lên → nạp lại danh mục. `say(t)` ghi dòng tiến độ
   * (mặc định vào [data-vd-import-status]). Dùng ở trang này và ở nút "+ Thêm → Nhập gói .zip" của trang Đề & sách (TA.bookPack).
   */
  async function importBookFile(file, { replacing = !!TA.visualDict.isLoaded(), say } = {}) {
    if (!file || importing) return false;
    const status = () => document.querySelector('[data-vd-import-status]');
    const tell = typeof say === 'function' ? say : (t) => { const el = status(); if (el) el.textContent = t; };
    if (replacing) {
      const ok = await TA.ui.confirm({
        title: 'Nhập gói vào dữ liệu sách hiện có?',
        message: 'Sách có trong gói được thay bằng bản trong gói. Gói chỉ có một sách (vd. chỉ Oxford) thì sách kia đang có được giữ nguyên. Bản cũ không bị xoá: nó được giữ cạnh đó trong thư mục tai-lieu/ (visual-toeic.cu-ngày-giờ) để bạn tự xoá khi chắc chắn không cần.',
        confirmLabel: 'Nhập gói này',
      });
      if (!ok) return false;
    }
    importing = true;
    setImportButtonsDisabled(true);
    tell(`Đang gửi ${file.name} (${mbText(file.size)})… 0%`);
    try {
      const r = await uploadPackage(file, (done, total) => tell(`Đang gửi ${file.name}… ${total ? Math.round((done / total) * 100) : 0}%`));
      tell('Đang nạp lại danh mục…');
      const cat = await TA.visualDict.reload();
      tell('');
      if (!cat) {
        TA.ui.toast('Đã nhập gói nhưng chưa nạp lại được dữ liệu: tải lại trang (F5).', { type: 'error', timeout: 12000 });
        return false;
      }
      const kept = Array.isArray(r.kept) && r.kept.length ? ` Giữ nguyên sách đang có: ${r.kept.map((b) => (b === 'oxford' ? 'Oxford' : '4800')).join(', ')}.` : '';
      TA.ui.toast(`Đã nhập ${r.words} từ, ${r.files} ảnh.${kept}${r.backup ? ` Dữ liệu cũ được giữ ở ${r.backup}: xoá thủ công khi không cần.` : ''}`, { type: 'ok', timeout: 9000 });
      return true;
    } catch (e) {
      tell('');
      TA.ui.toast(`Không nhập được gói sách: ${e.message}`, { type: 'error', timeout: 9000 });
      return false;
    } finally {
      importing = false;
      setImportButtonsDisabled(false);
    }
  }

  /** Chọn tệp gói → importBookFile. */
  async function importPackage(replacing) {
    if (importing) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip,application/zip';
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file || importing) return;
      await importBookFile(file, { replacing });
    });
    input.click();
  }

  TA.bookPack = { importFile: importBookFile };

  function importControls(replacing) {
    if (!serverMode()) {
      return html`<p class="small muted" data-vd-import-note>Nhập gói sách cần mở Nhịp bằng biểu tượng <b>Nhịp TOEIC</b> (không dùng được khi mở trực tiếp <code>index.html</code>).</p>`;
    }
    return html`<button type="button" class="btn ${replacing ? '' : 'btn--primary'}" data-vd-import="${replacing ? '1' : ''}"${importing ? raw(' disabled') : ''}>${TA.icon('upload')}Nhập gói sách…</button>`;
  }

  function unavailableView() {
    return html`<section class="card vd-empty">
      <div class="empty">
        <div class="empty__icon">${TA.icon('image')}</div>
        <h2 class="empty__title">Chưa có dữ liệu sách trên máy này</h2>
        <div class="row-wrap" style="margin-bottom:var(--sp-3)">${importControls(false)}</div>
        <p class="small muted" style="max-width:640px">Dữ liệu lấy từ bản sách của chính bạn, chỉ nằm trên máy này (không gửi đi đâu).</p>
        <details class="small" style="text-align:left;max-width:640px;margin-top:var(--sp-3)" data-vd-cli>
          <summary>Tự dựng từ PDF (dành cho người dùng dòng lệnh)</summary>
          <p style="margin:6px 0 0"><strong>Cách tạo bộ Từ điển Hình ảnh ngay trên máy của bạn:</strong></p>
          <ol style="margin:6px 0 0 18px;padding:0;display:flex;flex-direction:column;gap:4px">
            <li>Mở thư mục Nhịp trong terminal (PowerShell) và chạy: <code>node tools/visual-dict.mjs build "Đường\\dẫn\\4800 VISUAL TOEIC WORDS.pdf"</code></li>
            <li>Muốn chép sang máy khác: <code>node tools/visual-dict.mjs pack</code> rồi nhập tệp .zip bằng nút ở trên.</li>
            <li>Tải lại trang này hoặc bấm <b>Kiểm tra lại</b>.</li>
          </ol>
        </details>
        <div class="row-wrap" style="margin-top:var(--sp-4)">
          <button type="button" class="btn" data-vd-retry>${TA.icon('repeat')}Kiểm tra lại</button>
          <a class="btn" href="#/vocab">${TA.icon('cards')}Về Từ vựng</a>
        </div>
      </div>
    </section>`;
  }

  /** Trang chưa Việt hoá trên tranh và từ không có toạ độ ô (Stage chỉ có danh sách từ): hiện ảnh gốc, không phủ lớp bấm. */
  function isWordOnlyPage(pageData) {
    if (!pageData || pageData.localized !== false || !pageData.words.length) return false;
    return pageData.words.every((w) => !w.bbox && !w.meaningBbox);
  }

  function renderInspector(selected, vmap, wordOnly, state) {
    if (!selected && wordOnly) {
      return html`<div class="vd-inspector vd-inspector--hint card">
        <div class="vd-inspector__head">
          <h2 class="card__title">${TA.icon('bulb')}Chọn một từ trong danh sách</h2>
        </div>
        <p class="small muted">Bấm một từ ở danh sách bên dưới để nghe phát âm Mỹ/Anh, xem nghĩa, ví dụ và thêm 1 chạm vào lịch ôn.</p>
      </div>`;
    }
    if (!selected) {
      return html`<div class="vd-inspector vd-inspector--hint card">
        <div class="vd-inspector__head">
          <h2 class="card__title">${TA.icon('bulb')}Chạm vào bất kỳ từ nào trên trang</h2>
        </div>
        <p class="small muted">Bấm thẳng vào thẻ từ tiếng Anh trên trang sách bên trái (hoặc chọn từ danh sách bên dưới) để nghe phát âm Mỹ/Anh, xem tranh minh hoạ phóng to và thêm 1 chạm vào lịch ôn.</p>
        <p class="xs muted" style="margin-top:var(--sp-2)">Mẹo tự học: bấm <b>Ẩn nghĩa (Tấm lọc đỏ)</b> hoặc phím <kbd>H</kbd> để nhìn tranh tự nhớ trước rồi mới bấm vào ô từ kiểm tra đáp án.</p>
      </div>`;
    }
    const existing = findVocabCard(vmap, selected);
    const pos = TA.toeic.pos(selected.pos);
    const cleanWord = String(selected.word || '').replace(/[★*]/g, '').trim();
    const canSpeak = TA.ui.canSpeak();
    return html`<section class="vd-inspector card" aria-label="Chi tiết từ “${cleanWord}”">
      <div class="vd-inspector__top">
        <div class="vd-inspector__title-wrap">
          <div class="vd-inspector__term" lang="en">${cleanWord}</div>
          <div class="vd-inspector__sub">
            ${selected.ipa ? html`<span class="word__ipa" lang="en">${selected.ipa}</span>` : ''}
            ${pos ? html`<span class="word__pos" title="${pos.full}">${pos.label}</span>` : ''}
            ${TA.visualDict.unitLabel(selected) ? html`<span class="chip chip--outline">${TA.visualDict.unitLabel(selected)}</span>` : ''}
            ${selected.no ? html`<span class="chip chip--outline" title="Số in cạnh hình trên trang sách">Số ${selected.no} trên tranh</span>` : ''}
          </div>
        </div>
        ${canSpeak ? html`<span class="speak-group">
          <button type="button" class="btn btn--ghost btn--icon btn--sm" data-vd-speak="${cleanWord}" aria-label="Phát âm “${cleanWord}”" title="Phát âm">${TA.icon('volume')}</button>
          <button type="button" class="btn btn--ghost btn--sm speak-accent" data-vd-speak="${cleanWord}" data-accent="us" aria-label="Nghe giọng Mỹ (${cleanWord})" title="Giọng Mỹ">US</button>
          <button type="button" class="btn btn--ghost btn--sm speak-accent" data-vd-speak="${cleanWord}" data-accent="uk" aria-label="Nghe giọng Anh (${cleanWord})" title="Giọng Anh">UK</button>
          <button type="button" class="btn btn--ghost btn--sm speak-slow" data-vd-speak="${cleanWord}" data-slow="1" aria-label="Nghe chậm ${TA.speech.slowLabel()}" title="Nghe chậm ${TA.speech.slowLabel()}">${TA.speech.slowLabel()}</button>
        </span>` : ''}
      </div>

      <div class="vd-inspector__vi">${selected.vi || html`<span class="muted">Đang cập nhật nghĩa</span>`}</div>

      ${TA.visualDict.spotOf(selected) ? '' : html`<p class="xs muted vd-nospot">${TA.icon('info', { size: 14 })}Từ này chưa được đánh dấu vị trí trên tranh; nghĩa, phát âm và ví dụ vẫn ở đây.</p>`}

      ${!selected.crop ? renderFocus(selected, cleanWord) : ''}

      ${selected.crop ? html`<figure class="vd-crop">
        <button type="button" class="vd-crop__btn" data-vd-zoom-src="${selected.crop.src}" data-vd-zoom-cap="${selected.crop.caption || cleanWord}" aria-label="Phóng to tranh minh hoạ">
          <img src="${selected.crop.src}" alt="${selected.crop.caption || `Minh hoạ cho ${cleanWord}`}" decoding="async">
        </button>
        <figcaption>${selected.crop.caption || 'Tranh minh hoạ trong sách'} · <span class="muted">bấm ảnh để phóng to</span></figcaption>
      </figure>` : ''}

      ${selected.collocation ? html`<div class="small muted"><span>Cụm từ sách:</span> <b lang="en">${selected.collocation}</b></div>` : ''}
      ${TA.wordPronounce ? TA.wordPronounce.render(cleanWord, { ipa: selected.ipa }) : ''}

      ${selected.example ? html`<div class="vd-inspector__ex">
        <div class="vd-inspector__ex-head">
          <span class="xs muted" title="Câu ví dụ không lấy từ sách: trợ lý soạn theo văn phong TOEIC">Ví dụ do trợ lý soạn</span>
          ${canSpeak ? html`<button type="button" class="btn btn--ghost btn--icon btn--sm" data-vd-speak="${selected.example}" data-kind="sentence" aria-label="Nghe câu ví dụ" title="Nghe câu ví dụ">${TA.icon('volume', { size: 15 })}</button>` : ''}
        </div>
        <p lang="en">${selected.example}</p>
        ${selected.exampleVi ? html`<p class="vd-inspector__ex-vi xs muted">${selected.exampleVi}</p>` : ''}
      </div>` : ''}

      ${selected.note ? html`<div class="vd-inspector__note small">
        ${TA.icon('info', { size: 16 })}<span>${selected.note}</span>
      </div>` : ''}

      ${renderOccurrences(selected)}

      ${TA.views.examContexts(state, cleanWord, { limit: 3, emptyHint: true })}

      <div class="vd-inspector__actions">
        ${existing
          ? html`<span class="chip chip--accent">${TA.icon('check')}Đã có trong lịch ôn</span>
                 <button type="button" class="btn btn--sm" data-vd-open-card="${existing.id}">${TA.icon('pen')}Mở thẻ</button>
                 ${selected.vi && !hasSense(existing, selected.vi)
                   ? html`<button type="button" class="btn btn--sm" data-vd-add-sense="${selected.id}" title="Thẻ hiện có nghĩa: ${existing.meaning || '(trống)'}">${TA.icon('plus')}Thêm nghĩa này vào thẻ</button>`
                   : ''}`
          : html`<button type="button" class="btn btn--primary btn--sm" data-vd-add="${selected.id}">${TA.icon('plus')}Thêm vào lịch ôn</button>`}
        ${TA.mw ? TA.mw.button(cleanWord) : ''}
      </div>
    </section>`;
  }

  /**
   * Oxford (trỏ ảnh): khung nhỏ cắt bằng CSS quanh vùng tranh của từ (focus), không có tệp ảnh cắt; số nằm ở trang đối
   * diện thì có nút mở trang đó. Mục chưa có toạ độ: không hiện gì.
   */
  function renderFocus(selected, cleanWord) {
    const view = TA.visualDict.focusView(selected);
    const home = Number(selected.page);
    const away = (selected.marks || []).find((m) => m.page != null && m.page !== home);
    const awayBtn = away && !(selected.marks || []).some((m) => m.page == null)
      ? html`<button type="button" class="btn btn--sm" data-vd-jump-page="${away.page}" data-vd-jump-word="${selected.id}">${TA.icon('arrow-right', { size: 15 })}Số ${selected.no} ở trang bên (tr. ${TA.visualDict.bookPageOf(away.page)})</button>`
      : '';
    if (!view) return awayBtn ? html`<div>${awayBtn}</div>` : '';
    return html`<div class="vd-focus">
      ${TA.views.focusThumb(view, { alt: `Vùng tranh của “${cleanWord}” trên trang sách`, caption: html`Vùng tranh trên trang ${TA.visualDict.bookPageOf(view.page)}` })}
      ${awayBtn}
    </div>`;
  }

  /** Cùng từ ở chỗ khác trong hai sách (nghĩa, ngữ cảnh khác): bấm để mở đúng trang. */
  function renderOccurrences(selected) {
    const occ = TA.visualDict.occurrences(selected);
    if (!occ.length) return '';
    const shown = occ.slice(0, 6);
    return html`<div class="vd-occ">
      <div class="xs muted">Cũng có ở ${occ.length} chỗ khác${occ.length > shown.length ? ` (hiện ${shown.length})` : ''}</div>
      <ul class="vd-occ__list">
        ${shown.map((w) => html`<li><a href="${TA.visualDict.pageHref(w)}">
          <span class="vd-occ__vi">${w.vi || '…'}</span>
          <span class="xs muted">${TA.visualDict.bookOf(w).short} · ${TA.visualDict.unitLabel(w) || TA.visualDict.stageLabel(w.stage)}${w.unitTitle ? ` ${w.unitTitle}` : ''} · tr.${w.bookPage ?? TA.visualDict.bookPageOf(w.page)}</span>
        </a></li>`)}
      </ul>
    </div>`;
  }

  /** Câu giới thiệu đầu trang theo các sách có trên máy. */
  function ledeOf(books) {
    const has = (id) => books.some((b) => b.id === id);
    const parts = [];
    if (!books.length || has('4800')) parts.push(html`tranh minh hoạ của <em>4800 Visual TOEIC Words</em> (Việt hoá tiếng Hàn theo ngữ cảnh)`);
    if (has('oxford')) parts.push(html`<em>The Oxford Picture Dictionary</em> (nghĩa Việt viết ngay dưới nhãn tiếng Anh)`);
    return html`Giữ nguyên ${parts.length > 1 ? html`${parts[0]} và ${parts[1]}` : parts[0]} · thêm thẳng vào lịch ôn.`;
  }

  /** Số thẻ kết quả tìm kiếm hiện mỗi lần. */
  const HITS_STEP = 36;

  function renderSearchHits(hits, vmap, query) {
    if (!hits.length) {
      return html`<div class="vd-search-panel card">
        <p class="small muted">Không tìm thấy từ nào khớp “${query}” trong sách trên máy.</p>
      </div>`;
    }
    return html`<div class="vd-search-panel card" role="region" aria-label="Kết quả tìm kiếm trong sách">
      <div class="vd-search-panel__head">
        <span class="small"><b>${hits.total ?? hits.length}</b> kết quả khớp “${query}” trong mọi sách trên máy${hits.total > hits.length ? `, hiện ${hits.length} từ khớp nhất` : ''}</span>
        <button type="button" class="btn btn--ghost btn--sm" data-vd-clear-q>${TA.icon('x')}Đóng tìm kiếm</button>
      </div>
      <div class="vd-search-grid">
        ${hits.map((w) => {
          const has = !!findVocabCard(vmap, w);
          return html`<button type="button" class="vd-hit" data-vd-jump-page="${w.page}" data-vd-jump-word="${w.id}">
            ${w.crop ? html`<img class="vd-hit__thumb" src="${w.crop.src}" alt="" decoding="async">` : html`<span class="vd-hit__thumb vd-hit__thumb--empty">${TA.icon('image', { size: 18 })}</span>`}
            <span class="vd-hit__body">
              <span class="vd-hit__word" lang="en">${w.word.replace(/[★*]/g, '').trim()}</span>
              <span class="vd-hit__vi">${w.vi}</span>
              <span class="vd-hit__meta xs muted">${TA.visualDict.stageLabel(w.stage)} · ${TA.visualDict.unitLabel(w) || 'Unit —'} · tr.${w.bookPage}${has ? ' · đã có trong lịch ôn' : ''}</span>
            </span>
          </button>`;
        })}
      </div>
      ${hits.total > hits.length ? html`<button type="button" class="btn btn--sm vd-search-panel__more" data-vd-more-hits>Hiện thêm ${Math.min(HITS_STEP, hits.total - hits.length)} từ</button>` : ''}
    </div>`;
  }

  /**
   * Nghĩa Việt phủ lên ô chữ Hàn (`.vd-meaning`, đặt theo meaningBbox): chữ Việt thường dài hơn chữ Hàn, cỡ chữ cố định thì
   * bị cắt (khoảng 1/5 số ô ở trang rộng 1017 px). Chọn cỡ chữ lớn nhất vừa ô (xuống dòng khi ô đủ cao); ở cỡ nhỏ nhất vẫn
   * chật thì nới ngang ô (giữ tâm) nhưng không chạm từ, nghĩa bên cạnh (data-room), rồi mới thu chữ tiếp. Gọi lại khi trang đổi cỡ.
   */
  function fitMeanings(canvas) {
    const cw = canvas && canvas.clientWidth;
    if (!cw) return;
    const maxFs = Math.min(15, Math.max(10, cw * 0.0135));
    const minFs = Math.max(9, Math.min(11, cw * 0.0105));
    const all = [...canvas.querySelectorAll('.vd-meaning')];
    const spots = new Map();   // chỗ đang chiếm của từng ô: ô nới sau thấy ô đã nới trước, hai ô không cùng lấn vào một khe
    const take = (el) => spots.set(el, { l: el.offsetLeft, r: el.offsetLeft + el.offsetWidth, t: el.offsetTop, b: el.offsetTop + el.offsetHeight });
    for (const el of all) {
      if (!el.dataset.l) { el.dataset.l = el.style.left; el.dataset.w = el.style.width; }
      el.style.left = el.dataset.l;
      el.style.width = el.dataset.w;
      el.style.whiteSpace = '';
      take(el);
    }
    for (const el of all) {
      const fits = () => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1;
      let fs = Math.max(minFs, Math.min(maxFs, el.clientHeight * 0.72));
      el.style.fontSize = `${fs}px`;
      while (!fits() && fs > minFs) {
        fs = Math.max(minFs, fs - 0.5);
        el.style.fontSize = `${fs}px`;
      }
      // Ô cao đủ hai dòng (nhãn hẹp, nhãn in dọc): thu chữ tiếp trong ô, không nới ngang
      while (!fits() && el.clientHeight >= 2.2 * minFs && fs > 7.5) {
        fs = Math.max(7.5, fs - 0.5);
        el.style.fontSize = `${fs}px`;
      }
      if (fits()) continue;
      // Vẫn chật: một dòng, nới ngang ô trong khoảng trống giữa hai từ bên cạnh; hết chỗ thì thu chữ (tới 7,5 px)
      let [roomL, roomR] = (el.dataset.room || '0,1').split(',').map((v) => Number(v) * cw);
      const me = spots.get(el);
      for (const [o, q] of spots) {
        if (o === el || Math.min(q.b, me.b) - Math.max(q.t, me.t) <= 1) continue;
        if (q.l + q.r < me.l + me.r) roomL = Math.min(me.l, Math.max(roomL, q.r + 2)); else roomR = Math.max(me.r, Math.min(roomR, q.l - 2));
      }
      const oldW = el.offsetWidth;
      const oldLeft = el.offsetLeft;
      el.style.whiteSpace = 'nowrap';
      // Ô căn giữa (flex) chia phần tràn ra hai bên nên scrollWidth thiếu một nửa: đo bề rộng thật của chữ bằng max-content
      el.style.width = 'max-content';
      fs = Math.max(minFs, Math.min(maxFs, el.clientHeight * 0.72));
      el.style.fontSize = `${fs}px`;
      while (el.offsetWidth + 4 > roomR - roomL && fs > 7.5) { fs = Math.max(7.5, fs - 0.5); el.style.fontSize = `${fs}px`; }
      const need = Math.min(roomR - roomL, Math.max(oldW, Math.ceil(el.offsetWidth) + 4));
      // Oxford canh trái theo chữ nhãn: chỉ nới sang phải; 4800 giữ tâm ô chữ Hàn
      const want = canvas.classList.contains('is-oxford') ? oldLeft : oldLeft + oldW / 2 - need / 2;
      el.style.left = `${Math.min(Math.max(roomL, want), roomR - need)}px`;
      el.style.width = `${need}px`;
      take(el);
    }
    // Viền từ đang chọn ôm cả phần nghĩa vừa nới
    const m = canvas.querySelector('.vd-meaning.is-selected');
    const frames = m ? [...canvas.querySelectorAll('.vd-frame')] : [];
    for (const f of frames) {
      if (!f.dataset.l) { f.dataset.l = f.style.left; f.dataset.w = f.style.width; }
      f.style.left = f.dataset.l;
      f.style.width = f.dataset.w;
    }
    const my = m ? m.offsetTop + m.offsetHeight / 2 : 0, mx = m ? m.offsetLeft + m.offsetWidth / 2 : 0;
    const f = frames.find((x) => my > x.offsetTop && my < x.offsetTop + x.offsetHeight && mx > x.offsetLeft - 8 && mx < x.offsetLeft + x.offsetWidth + 8 && (frames.length === 1 || Math.abs(x.offsetTop - m.offsetTop) < 8));
    if (f && (m.style.left !== m.dataset.l || m.style.width !== m.dataset.w)) {   // ô nghĩa không nới thì giữ viền đã tính (đã cắt phần chạm từ bên)
      let l = Math.min(f.offsetLeft, m.offsetLeft - 2), r = Math.max(f.offsetLeft + f.offsetWidth, m.offsetLeft + m.offsetWidth + 2);
      // Viền của chính từ nằm cạnh: dừng cách 2px, hai viền không dính nhau
      for (const g of frames) {
        if (g === f || Math.min(g.offsetTop + g.offsetHeight, f.offsetTop + f.offsetHeight) - Math.max(g.offsetTop, f.offsetTop) <= 1) continue;
        if (g.offsetLeft < f.offsetLeft) l = Math.max(l, g.offsetLeft + g.offsetWidth + 2); else r = Math.min(r, g.offsetLeft - 2);
      }
      f.style.left = `${l}px`;
      f.style.width = `${r - l}px`;
    }
  }

  /**
   * Một chấm số trên tranh (trỏ ảnh). Số của từ trang này: bấm để chọn từ. Số của từ trang đối diện chấm sang đây: bấm
   * để mở trang có từ đó. Ở Tấm lọc đỏ chỉ đọc số, không đọc từ (để còn tự nhớ).
   */
  function renderMark(m, pageData, markSelId, masked) {
    const own = m.home === pageData.page;
    const entry = own ? pageData.words.find((w) => w.id === m.id) : TA.visualDict.wordById(m.id);
    const word = entry ? String(entry.word || '').replace(/[★*]/g, '').trim() : '';
    const isSel = markSelId === m.id;
    const name = masked || !word ? `Số ${m.no}` : `Số ${m.no}: ${word}${entry && entry.vi ? `, ${entry.vi}` : ''}`;
    const label = own ? name : `${name} (từ ở trang ${entry ? TA.visualDict.bookPageOf(m.home) : ''}, bấm để mở)`;
    const cls = `vd-mark${isSel ? ' is-selected' : ''}${own ? '' : ' is-foreign'}`;
    const pos = `left:${(m.x * 100).toFixed(2)}%;top:${(m.y * 100).toFixed(2)}%`;
    return own
      ? html`<button type="button" class="${cls}" style="${pos}" data-vd-mark-id="${m.id}" data-vd-select="${m.id}" aria-pressed="${isSel}" aria-label="${label}" title="${label}"><span aria-hidden="true">${m.no}</span></button>`
      : html`<button type="button" class="${cls}" style="${pos}" data-vd-mark-id="${m.id}" data-vd-jump-page="${m.home}" data-vd-jump-word="${m.id}" aria-label="${label}" title="${label}"><span aria-hidden="true">${m.no}</span></button>`;
  }

  /** Tấm lọc đỏ ở trang Oxford: thay danh sách từ bằng các nút số (vẫn dùng được khi trang chưa có chấm trên tranh). */
  function renderNumberGrid(pageData, activeSel) {
    return html`<div class="vd-numgrid" role="group" aria-label="Các số trên tranh">
      ${pageData.words.map((w, i) => {
        const isSel = activeSel && activeSel.id === w.id;
        const n = w.no || String(i + 1);
        return html`<button type="button" class="vd-numgrid__btn${isSel ? ' is-selected' : ''}" data-vd-select="${w.id}" data-vd-mark-id="${w.id}" aria-pressed="${!!isSel}" aria-label="Số ${n}">${n}</button>`;
      })}
    </div>
    <p class="xs muted">${pageData.words.length} số · danh sách từ đang ẩn</p>`;
  }

  /** Lớp vẽ của công cụ lấy toạ độ: chấm và vùng đang soạn cho từ đích, trên đúng trang đang xem. */
  function renderCoordLayer(pageData) {
    const c = uiState.coord;
    const here = (o) => Number(o.bookPage) === Number(pageData.bookPage);
    return html`<div class="vd-coord-layer" aria-hidden="true">
      ${c.marks.filter(here).map((m) => html`<span class="vd-coord-dot" style="left:${(m.x * 100).toFixed(2)}%;top:${(m.y * 100).toFixed(2)}%"></span>`)}
      ${c.focus && here(c.focus) ? html`<span class="vd-coord-box" style="left:${(c.focus.x * 100).toFixed(2)}%;top:${(c.focus.y * 100).toFixed(2)}%;width:${(c.focus.w * 100).toFixed(2)}%;height:${(c.focus.h * 100).toFixed(2)}%"></span>` : ''}
    </div>`;
  }

  /** Bảng của công cụ lấy toạ độ (?toado=1): toạ độ chuẩn hoá và đoạn JSON để chép tay vào bản chép trang. Không lưu gì. */
  function renderCoordPanel(target, pageData) {
    const c = uiState.coord;
    const snippet = target ? TA.visualDict.geoSnippet(target, c) : '';
    return html`<section class="card vd-coord" aria-label="Công cụ lấy toạ độ">
      <h2 class="card__title">${TA.icon('grid', { size: 16 })}Lấy toạ độ (công cụ soạn dữ liệu)</h2>
      <p class="xs muted">Chọn một từ trong danh sách, rồi bấm lên tranh để chấm tâm con số; giữ <kbd>Shift</kbd> và kéo để vẽ vùng hình. Số ở trang đối diện: lật trang rồi bấm tiếp, từ đích vẫn giữ. Công cụ chỉ in toạ độ để bạn chép vào <code>work/oxford/trang/b${String(pageData.bookPage).padStart(3, '0')}.json</code>, không lưu gì.</p>
      <p class="small" data-vd-coord-last>${c.last ? html`Điểm vừa bấm: <code>x ${c.last.x}, y ${c.last.y}</code> (tr. ${c.last.bookPage})` : 'Chưa bấm điểm nào.'}</p>
      ${target
        ? html`<p class="small">Từ đích: <b lang="en">${target.word}</b>${target.no ? ` · số ${target.no}` : ' · chưa có số trên tranh'} · tr. ${target.bookPage}</p>
          <pre class="vd-coord__out" data-vd-coord-out>${snippet}</pre>
          <div class="row-wrap">
            <button type="button" class="btn btn--sm btn--primary" data-vd-coord-copy>${TA.icon('copy', { size: 15 })}Chép đoạn JSON</button>
            <button type="button" class="btn btn--sm" data-vd-coord-reset>${TA.icon('x', { size: 15 })}Xoá chấm và vùng</button>
          </div>`
        : html`<p class="small muted">Chưa chọn từ đích: bấm một từ trong danh sách.</p>`}
    </section>`;
  }

  TA.registry.page({
    id: 'visual-dict',
    path: '/visual-dict',
    title: 'Từ điển Hình ảnh',
    nav: { section: 'kho', label: 'Từ điển Hình ảnh', icon: 'image', order: 32, keywords: 'tu dien hinh anh 4800 visual toeic oxford picture dictionary sach tranh' },
    render(ctx) {
      const state = ctx.state;
      const loaded = TA.visualDict.isLoaded();
      const unavail = TA.visualDict.isUnavailable();
      const sum = loaded ? TA.visualDict.summary() : null;

      const header = html`
        <header class="page-head">
          <div class="page-head__text">
            <h1 class="page-title">Từ điển Hình ảnh</h1>
            <p class="page-lede">${ledeOf(loaded ? TA.visualDict.books() : [])}</p>
          </div>
          ${sum ? html`<div class="page-actions">
            <span class="chip chip--outline vd-sum">${TA.icon('book')}${sum.localizedPages} trang đã Việt hoá${sum.wordOnlyPages ? ` · ${sum.wordOnlyPages} trang chỉ có danh sách từ` : ''} · ${sum.wordsCount} từ · ${sum.cropsCount} tranh cắt</span>
            ${serverMode() ? importControls(true) : ''}
          </div>` : ''}
        </header>

        <p class="small muted" role="status" data-vd-import-status></p>`;

      if (!loaded) {
        if (unavail) return html`${header}${unavailableView()}`;
        return html`${header}<div class="card"><p class="small muted">Đang tải chỉ mục Từ điển Hình ảnh cục bộ…</p></div>`;
      }

      const stages = TA.visualDict.stages();
      const reqStage = Number(ctx.query.stage) || 0;
      const reqPage = Number(ctx.query.page) || 0;
      const curPageNum = reqPage && TA.visualDict.page(reqPage)
        ? reqPage
        : (TA.visualDict.firstPage(reqStage) || TA.visualDict.firstPage(0));
      const pageData = curPageNum ? TA.visualDict.page(curPageNum) : null;
      if (!pageData) return html`${header}${unavailableView()}`;

      const activeStage = pageData.stage || (stages[0] && stages[0].stage) || 1;
      const stageUnits = TA.visualDict.units(activeStage);
      const nav = TA.visualDict.neighbors(pageData.page);
      const q = (ctx.query.q || '').trim();
      const vmap = inVocabMap(state);
      const selectedWord = (ctx.query.word && pageData.words.find((w) => w.id === ctx.query.word))
        || (ctx.query.word && TA.visualDict.wordById(ctx.query.word))
        || null;
      const activeSel = selectedWord && selectedWord.page === pageData.page ? selectedWord : null;
      if (q && uiState.hitsMemo && uiState.hitsMemo.q !== q) uiState.hitsMemo = null;   // gõ chữ khác: bỏ nhớ chỗ cũ
      if (q !== uiState.hits.q) {
        // Đổi chữ hay đóng tìm kiếm: lần sau lại hiện từ đầu. Bấm một kết quả rồi Back (chữ tìm trở lại, chưa quá 1 giờ): trả số thẻ và chỗ cuộn.
        const m = uiState.hitsMemo;
        const back = !!(q && m && m.q === q && Date.now() - m.at < 3600000);
        uiState.hits = { q, limit: back ? m.limit : HITS_STEP };
        if (back) uiState.pendingScroll = { q, y: m.scrollY }; // giữ ghi nhớ: Forward rồi Back lần nữa vẫn về đúng chỗ; gõ chữ khác hay Đóng tìm kiếm mới xoá
      }
      // Dấu nháy cong (dán từ Word, PDF) coi như nháy thẳng: sách ghi driver's license
      const searchHits = q ? TA.visualDict.search(q.replace(/[\u2018\u2019\u02BC]/g, "'"), { limit: uiState.hits.limit }) : [];
      const imgSrc = uiState.mode === 'orig' ? pageData.origSrc : pageData.viSrc;
      const pageInFsrs = pageData.words.filter((w) => !!findVocabCard(vmap, w)).length;
      const showOverlayMeanings = uiState.mode === 'vi';
      const wordOnly = isWordOnlyPage(pageData);
      const book = TA.visualDict.bookOf(activeStage);
      // Trỏ ảnh (Oxford): chấm số trên tranh; chọn từ thì khoanh số của nó, làm mờ số khác
      const pageMarks = TA.visualDict.marksOn(pageData.page);
      const markSelId = selectedWord && pageMarks.some((m) => m.id === selectedWord.id) ? selectedWord.id : '';
      // Tấm lọc đỏ ở trang Oxford: che nghĩa Việt dưới nhãn, ẩn danh sách từ, chỉ còn số trên tranh
      const numberMask = !uiState.showMeanings && book.id !== '4800';
      const coordOn = ctx.query.toado === '1';
      if (coordOn && selectedWord && selectedWord.id !== uiState.coord.targetId) {
        uiState.coord = { targetId: selectedWord.id, marks: [], focus: null, last: null };
      }
      const coordTarget = coordOn && uiState.coord.targetId ? TA.visualDict.wordById(uiState.coord.targetId) : null;
      // Tô sáng: từ của trang này, hoặc từ trang đối diện có số/vùng hình nằm trên trang này
      const spot = selectedWord && !coordOn ? TA.visualDict.spotOf(selectedWord, pageData.page) : null;
      const move = spotMove(spot, selectedWord, pageData);

      return html`
        ${header}

        <section class="vd-bar card" aria-label="Điều hướng sách tranh">
          <div class="vd-bar__row">
            <label class="vd-select">
              <span class="sr-only">Chọn Stage</span>
              <select class="input" data-vd-stage aria-label="Chọn Stage">
                ${stages.map((st) => html`<option value="${st.stage}"${st.stage === activeStage ? raw(' selected') : ''}>${TA.visualDict.stageName(st)} (${st.localizedPages} tr.)</option>`)}
              </select>
            </label>

            <label class="vd-select vd-select--unit">
              <span class="sr-only">Chọn Unit</span>
              <select class="input" data-vd-unit aria-label="Nhảy tới Unit">
                ${stageUnits.map((u) => html`<option value="${u.pageStart}"${pageData.page >= u.pageStart && pageData.page <= u.pageEnd ? raw(' selected') : ''}>${u.code ? `${u.code} · ` : ''}${u.title} (tr.${TA.visualDict.bookPageOf(u.pageStart)})</option>`)}
              </select>
            </label>

            <label class="input-group vd-search-box">
              <span class="sr-only">Tìm từ trong sách</span>
              ${TA.icon('search')}
              <input id="vd-search" class="input" type="search" value="${q}" placeholder="Tìm từ tiếng Anh hoặc nghĩa Việt trong sách…" autocomplete="off">
            </label>
          </div>

          <div class="vd-bar__row vd-bar__row--tools">
            <div class="vd-pager" role="group" aria-label="Chuyển trang">
              <button type="button" class="btn btn--sm" data-vd-go="${nav.prev || ''}"${!nav.prev ? raw(' disabled') : ''} title="Trang trước · phím ←">${TA.icon('chevron-left')}Trước</button>
              <span class="vd-pager__info tabular-nums">
                <b>${TA.visualDict.unitLabel(pageData) || TA.visualDict.stageLabel(activeStage)}</b>
                ${pageData.unitTitle ? html`<span>· ${pageData.unitTitle}</span>` : ''}
                <span class="muted">· Tr. ${pageData.bookPage}</span>
              </span>
              <button type="button" class="btn btn--sm" data-vd-go="${nav.next || ''}"${!nav.next ? raw(' disabled') : ''} title="Trang sau · phím →">Sau${TA.icon('chevron-right')}</button>
            </div>

            <div class="vd-toggles">
              <div class="segmented" role="group" aria-label="Phiên bản trang sách">
                <button type="button" data-vd-mode="vi" aria-pressed="${uiState.mode === 'vi'}">Bản Việt hoá</button>
                <button type="button" data-vd-mode="orig" aria-pressed="${uiState.mode === 'orig'}">Bản gốc</button>
              </div>
              <button type="button" class="btn btn--sm${uiState.wide ? ' btn--primary' : ''}" data-vd-toggle-wide aria-pressed="${uiState.wide}" title="Phóng to trang sách tối đa (phím Z)">
                ${TA.icon('grid', { size: 15 })}
                ${uiState.wide ? 'Thu gọn cột' : 'Phóng to trang'}
              </button>
              <button type="button" class="btn btn--sm${uiState.showMeanings ? '' : ' btn--primary'}" data-vd-toggle-meanings aria-pressed="${!uiState.showMeanings}" title="Bật/tắt chế độ Tấm lọc đỏ (phím H)">
                ${TA.icon(uiState.showMeanings ? 'eye-off' : 'eye')}
                ${book.id === '4800'
                  ? (uiState.showMeanings ? 'Ẩn nghĩa (Tự nhớ)' : 'Hiện lại nghĩa Việt')
                  : (uiState.showMeanings ? 'Ẩn danh sách từ (Tự nhớ)' : 'Hiện lại danh sách từ')}
              </button>
            </div>
          </div>
        </section>

        ${q ? renderSearchHits(searchHits, vmap, q) : ''}

        <div class="vd-layout${uiState.wide ? ' is-wide' : ''}">
          <div class="vd-stage-wrap">
            <div class="vd-canvas${!uiState.showMeanings ? ' is-masked' : ''}${markSelId ? ' has-mark-sel' : ''}${coordOn ? ' is-coord' : ''}${spot ? ' has-spot' : ''}${move === 'still' ? ' is-still' : ''}${book.id === 'oxford' ? ' is-oxford' : ''}" style="aspect-ratio:${pageData.w || 1165}/${pageData.h || 1654}"${coordOn ? raw(' data-vd-coord-canvas') : ''}>
              <img class="vd-page-img" src="${imgSrc}" alt="${book.fullTitle} — ${TA.visualDict.stageLabel(activeStage)} ${pageData.unit ? `${TA.visualDict.unitLabel(pageData)} ${pageData.unitTitle}` : ''} (trang ${pageData.bookPage})" decoding="async">
              <div class="vd-overlay" aria-label="Các từ tương tác trên trang">
                ${pageData.words.map((w) => {
                  // Ô nghĩa vẽ trước lớp tô sáng (bị làm tối cùng trang), ô bấm và số vẽ sau (luôn bấm được)
                  const isSel = activeSel && activeSel.id === w.id;
                  const revealed = uiState.showMeanings || isSel || uiState.peekId === w.id;
                  const room = showOverlayMeanings && w.vi ? TA.visualDict.meaningRoom(w, pageData) : null;
                  return room ? html`<span
                    class="vd-meaning${revealed ? '' : ' is-hidden'}${isSel ? ' is-selected' : ''}" data-room="${room.l},${room.r}"
                    style="left:${(w.meaningBbox[0] * 100).toFixed(2)}%;top:${(w.meaningBbox[1] * 100).toFixed(2)}%;width:${(w.meaningBbox[2] * 100).toFixed(2)}%;height:${(w.meaningBbox[3] * 100).toFixed(2)}%"
                    aria-hidden="true">${revealed ? w.viGon || w.vi : '?'}</span>` : '';
                })}
                ${renderSpot(spot, selectedWord, pageData, move)}
                ${pageData.words.map((w) => {
                  if (!w.bbox) return '';
                  const isSel = activeSel && activeSel.id === w.id;
                  const isSaved = !!findVocabCard(vmap, w);
                  const cleanW = String(w.word || '').replace(/[★*]/g, '').trim();
                  // Tấm lọc đỏ: nhãn đọc màn hình chỉ nói từ, không đọc lộ nghĩa (trừ từ đang chọn)
                  const said = uiState.showMeanings || isSel ? `${cleanW}: ${w.vi || 'xem chi tiết'}` : cleanW;
                  return html`<button type="button"
                    class="vd-hotspot${isSel ? ' is-selected' : ''}${isSaved ? ' is-saved' : ''}"
                    style="left:${(w.bbox[0] * 100).toFixed(2)}%;top:${(w.bbox[1] * 100).toFixed(2)}%;width:${(w.bbox[2] * 100).toFixed(2)}%;height:${(w.bbox[3] * 100).toFixed(2)}%"
                    data-vd-select="${w.id}"
                    aria-pressed="${!!isSel}"
                    aria-label="${said}"
                    title="${cleanW}${uiState.showMeanings && w.vi ? ` — ${w.vi}` : ' (bấm để xem nghĩa & nghe)'}">${isSaved ? html`<span class="vd-hotspot__dot" aria-hidden="true"></span>` : ''}</button>`;
                })}
                ${pageMarks.map((m) => renderMark(m, pageData, markSelId, numberMask))}
              </div>
              ${coordOn ? renderCoordLayer(pageData) : ''}
            </div>
            ${wordOnly ? html`<p class="small muted vd-caption" data-vd-wordonly>${TA.icon('info', { size: 15 })} ${book.id === '4800' ? 'Trang này chưa Việt hoá trên tranh; danh sách từ ở bên cạnh.' : 'Trang sách tiếng Anh; danh sách từ ở bên cạnh, theo thứ tự số trên tranh.'}</p>`
              : book.id === '4800' && pageData.localized === false ? html`<p class="small muted vd-caption" data-vd-notlocalized>${TA.icon('info', { size: 15 })} Trang này chưa Việt hoá trên tranh: bấm từ đầu mục trên trang hoặc trong danh sách bên cạnh để xem nghĩa.</p>` : ''}
            ${coordOn ? renderCoordPanel(coordTarget, pageData) : ''}
            <p class="xs muted vd-caption">
              Trang ${pageData.bookPage} · Phím tắt: <kbd>←</kbd> <kbd>→</kbd> chuyển trang · <kbd>H</kbd> ẩn/hiện nghĩa Việt · <kbd>Z</kbd> phóng to trang · Bấm vào ô từ để nghe &amp; thêm vào lịch ôn.
            </p>
          </div>

          <aside class="vd-side" aria-label="Chi tiết từ và danh sách trang">
            ${numberMask && !activeSel
              ? html`<div class="vd-inspector vd-inspector--hint card" data-vd-number-mask>
                  <div class="vd-inspector__head"><h2 class="card__title">${TA.icon('eye-off')}Tấm lọc đỏ: tự nhớ theo số</h2></div>
                  <p class="small muted">Nhìn từng số trên tranh, tự nói từ tiếng Anh và nghĩa của nó, rồi bấm số để kiểm tra. Bấm <b>Hiện lại danh sách từ</b> hoặc phím <kbd>H</kbd> để xem lại cả danh sách.</p>
                </div>`
              : renderInspector(activeSel, vmap, wordOnly, state)}

            <section class="card vd-list-card">
              <div class="vd-list-card__head">
                <div>
                  <h2 class="card__title">Từ trên trang này</h2>
                  <p class="xs muted tabular-nums">${pageData.words.length} mục từ · ${pageInFsrs} đã có trong lịch ôn</p>
                </div>
                ${pageData.words.length && pageInFsrs < pageData.words.length
                  ? html`<button type="button" class="btn btn--sm" data-vd-add-page>${TA.icon('plus')}Thêm cả trang</button>`
                  : ''}
              </div>

              ${numberMask && pageData.words.length ? renderNumberGrid(pageData, activeSel) : !pageData.words.length
                ? html`<p class="small muted">${pageData.kind === 'divider' ? 'Đây là trang mục lục đầu Stage. Dùng nút Sau hoặc chọn Unit phía trên để bắt đầu học.' : 'Trang ôn tập / kiểm tra tổng hợp.'}</p>`
                : html`<ul class="vd-wordlist">
                  ${pageData.words.map((w) => {
                    const isSel = activeSel && activeSel.id === w.id;
                    const saved = findVocabCard(vmap, w);
                    const cleanW = String(w.word || '').replace(/[★*]/g, '').trim();
                    const revealed = uiState.showMeanings || isSel;
                    return html`<li class="vd-wordrow${isSel ? ' is-selected' : ''}" data-vd-row="${w.id}">
                      <button type="button" class="vd-wordrow__main" data-vd-select="${w.id}" aria-pressed="${!!isSel}">
                        <span class="vd-wordrow__term" lang="en">${w.no ? html`<span class="vd-wordrow__no"><span class="sr-only">Số </span>${w.no}</span>` : ''}${cleanW}</span>
                        <span class="vd-wordrow__vi${revealed ? '' : ' is-masked'}">${revealed ? w.vi : 'Bấm để hiện nghĩa'}</span>
                      </button>
                      ${saved
                        ? html`<span class="vd-wordrow__badge" title="Đã có trong lịch ôn" aria-label="Đã có trong lịch ôn">${TA.icon('check', { size: 15 })}</span>`
                        : html`<button type="button" class="btn btn--ghost btn--icon btn--sm" data-vd-quick-add="${w.id}" aria-label="Thêm “${cleanW}” vào lịch ôn" title="Thêm vào lịch ôn">${TA.icon('plus', { size: 15 })}</button>`}
                    </li>`;
                  })}
                </ul>`}
            </section>
          </aside>
        </div>
      `;
    },
    mount(root, ctx) {
      if (!TA.visualDict.isLoaded() && !TA.visualDict.isUnavailable()) {
        TA.visualDict.ensure().then(() => {
          if (TA.router.current && TA.router.current.page.id === 'visual-dict') ctx.rerender();
        });
      }
      ctx.cleanup(TA.bus.on('visual-dict:ready', () => ctx.rerender()));
      ctx.cleanup(() => { if (!location.hash.startsWith('#/visual-dict')) lastSpot = null; });   // rời trang: lần mở sau sáng dần lại từ đầu

      ctx.guard(() => (importing ? {
        title: 'Đang nhập gói Từ điển Hình ảnh',
        message: 'Gói sách đang được gửi lên và nạp lại. Bạn vẫn muốn rời trang?',
        confirmLabel: 'Rời trang',
      } : false));

      ctx.on('click', '[data-vd-import]', (e, el) => importPackage(el.getAttribute('data-vd-import') === '1'));

      ctx.on('click', '[data-vd-retry]', (e, b) => {
        if (b.disabled) return;
        b.disabled = true;
        TA.visualDict.ensure({ force: true }).then((cat) => {
          if (!cat) TA.ui.toast('Chưa thấy tệp tai-lieu/visual-toeic/catalog.js trên máy', { type: 'info' });
          ctx.rerender();
        }).finally(() => { b.disabled = false; });
      });

      const search = root.querySelector('#vd-search');
      if (search) {
        // Gõ IME (Telex) dở dang: vẽ lại sẽ thay ô tìm và làm hỏng chữ đang gõ, nên chỉ tìm sau compositionend (như #/vocab)
        let composing = false;
        const onSearch = U.debounce(() => { if (!composing) ctx.setQuery({ q: search.value.trim() || null }); }, 200);
        search.addEventListener('compositionstart', () => { composing = true; onSearch.cancel(); });
        search.addEventListener('compositionend', () => { composing = false; onSearch(); });
        search.addEventListener('input', onSearch);
        ctx.cleanup(() => onSearch.cancel());
      }

      const pend = uiState.pendingScroll;
      if (pend && pend.q !== (ctx.query.q || '').trim()) uiState.pendingScroll = null;
      else if (pend) {
        // Router đặt lại vị trí cuộn ngay sau mount nên đợi khung hình kế; chỉ quên khi đã cuộn xong: trang vẽ lại lần nữa trước
        // khung hình đó (vd. vừa đồng bộ) thì lần vẽ sau cuộn tiếp. 'instant': Back về là thấy ngay chỗ cũ, không trượt trang
        const raf = requestAnimationFrame(() => { uiState.pendingScroll = null; window.scrollTo({ top: pend.y, behavior: 'instant' }); });
        ctx.cleanup(() => cancelAnimationFrame(raf));
      }

      // Sau mỗi lần vẽ: giữ vị trí cuộn của danh sách từ, đưa dòng đang chọn vào khung danh sách, và cuộn tới chỗ tô sáng
      // (chọn từ danh sách, ô tìm) hoặc tới khung chi tiết (chọn trên tranh khi bố cục một cột). Chạy sau khung hình kế tiếp
      // vì router đặt lại vị trí cuộn của cửa sổ sau mount.
      {
        const curPage = Number(ctx.query.page) || 0;
        const list = root.querySelector('.vd-wordlist');
        if (list && uiState.listTop && uiState.listTop.page === curPage) list.scrollTop = uiState.listTop.top;
        const row = list && list.querySelector('.vd-wordrow.is-selected');
        if (row) {
          const top = row.offsetTop - list.offsetTop;
          if (top < list.scrollTop) list.scrollTop = top - 8;
          else if (top + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + row.offsetHeight - list.clientHeight + 8;
        }
        // Từ đổi mà không qua nút chọn (kết quả tìm, liên kết "Gặp lại", mở từ thẻ ôn): coi như chọn từ danh sách
        const changed = !!ctx.query.word && ctx.query.word !== uiState.lastWord;
        uiState.lastWord = ctx.query.word || '';
        const from = uiState.selFrom || (changed ? 'list' : '');
        uiState.selFrom = '';
        if (from && ctx.query.word) {
          const raf = requestAnimationFrame(() => {
            const smooth = TA.motion && TA.motion.reduced && TA.motion.reduced() ? 'auto' : 'smooth';
            const inView = (el) => { const r = el.getBoundingClientRect(); return r.top >= 64 && r.bottom <= window.innerHeight - 8; };
            const target = from === 'canvas'
              ? root.querySelector('.vd-inspector')
              : root.querySelector('.vd-spot-box') || root.querySelector('.vd-hotspot.is-selected') || root.querySelector('.vd-mark.is-selected');
            if (target && !inView(target)) target.scrollIntoView({ block: from === 'canvas' ? 'nearest' : 'center', behavior: smooth });
          });
          ctx.cleanup(() => cancelAnimationFrame(raf));
        }
      }
      ctx.on('click', '[data-vd-clear-q]', () => { uiState.hitsMemo = null; ctx.setQuery({ q: null }); });
      ctx.on('click', '[data-vd-more-hits]', () => {
        const shown = root.querySelectorAll('.vd-hit').length;
        uiState.hits = { q: (ctx.query.q || '').trim(), limit: shown + HITS_STEP };
        ctx.rerender();
        // Vẽ lại làm mất nút vừa bấm: đưa tiêu điểm tới thẻ mới đầu tiên, không cuộn trang
        const next = document.querySelectorAll('.vd-hit')[shown];
        if (next) next.focus({ preventScroll: true });
      });

      const stSel = root.querySelector('[data-vd-stage]');
      if (stSel) {
        stSel.addEventListener('change', () => {
          const st = Number(stSel.value) || 1;
          const p = TA.visualDict.firstPage(st);
          ctx.setQuery({ stage: String(st), page: p ? String(p) : null, word: null, q: null });
        });
      }
      const uSel = root.querySelector('[data-vd-unit]');
      if (uSel) {
        uSel.addEventListener('change', () => {
          const p = Number(uSel.value);
          if (p) ctx.setQuery({ page: String(p), word: null, q: null });
        });
      }

      ctx.on('click', '[data-vd-go]', (e, b) => {
        const p = Number(b.dataset.vdGo);
        if (p) { uiState.peekId = ''; ctx.setQuery({ page: String(p), word: null }); }
      });

      ctx.on('click', '[data-vd-jump-page]', (e, b) => {
        const p = Number(b.dataset.vdJumpPage);
        const w = b.dataset.vdJumpWord || null;
        // Bấm một kết quả tìm: thêm mục lịch sử để nút Back của trình duyệt quay lại danh sách kết quả (nhớ số thẻ và chỗ cuộn)
        if (p && b.classList.contains('vd-hit') && (ctx.query.q || '').trim()) {
          uiState.hitsMemo = { q: (ctx.query.q || '').trim(), limit: uiState.hits.limit, scrollY: window.scrollY, at: Date.now() };
        }
        if (p) ctx.setQuery({ page: String(p), word: w, q: null }, { replace: !b.classList.contains('vd-hit') });
      });

      ctx.on('click', '[data-vd-mode]', (e, b) => {
        const m = b.dataset.vdMode === 'orig' ? 'orig' : 'vi';
        if (uiState.mode !== m) { uiState.mode = m; ctx.rerender(); }
      });

      ctx.on('click', '[data-vd-toggle-meanings]', () => {
        uiState.showMeanings = !uiState.showMeanings;
        uiState.peekId = '';
        ctx.rerender();
      });

      ctx.on('click', '[data-vd-toggle-wide]', () => {
        uiState.wide = !uiState.wide;
        ctx.rerender();
      });

      const cleanupZoomDialogs = () => {
        for (const d of document.querySelectorAll('.vd-zoom-dialog')) {
          if (d.open) d.close();
          d.remove();
        }
      };
      ctx.cleanup(cleanupZoomDialogs);

      ctx.on('click', '[data-vd-zoom-src]', (e, b) => {
        const src = b.dataset.vdZoomSrc;
        if (!src) return;
        cleanupZoomDialogs();
        const cap = b.dataset.vdZoomCap || '';
        const dlg = document.createElement('dialog');
        dlg.className = 'dialog vd-zoom-dialog';
        dlg.setAttribute('aria-label', cap || 'Phóng to hình minh hoạ');
        dlg.innerHTML = String(html`
          <div class="vd-zoom-dialog__head">
            <strong>${cap || 'Tranh minh hoạ'}</strong>
            <button type="button" class="btn btn--ghost btn--icon btn--sm" data-zoom-close aria-label="Đóng">${TA.icon('x')}</button>
          </div>
          <div class="vd-zoom-dialog__body"><img src="${src}" alt="${cap}" decoding="async"></div>
        `);
        document.body.appendChild(dlg);
        const close = () => { if (TA.ui && TA.ui.dismiss) TA.ui.dismiss(dlg); else { if (dlg.open) dlg.close(); dlg.remove(); } };
        dlg.addEventListener('click', (ev) => { if (ev.target === dlg || ev.target.closest('[data-zoom-close]')) close(); });
        dlg.addEventListener('cancel', close);
        if (typeof dlg.showModal === 'function') dlg.showModal();
      });

      ctx.on('click', '[data-vd-select]', (e, b) => {
        const wid = b.dataset.vdSelect;
        if (!wid) return;
        uiState.peekId = wid;
        const list = root.querySelector('.vd-wordlist');
        if (list) uiState.listTop = { page: Number(ctx.query.page) || 0, top: list.scrollTop };
        // Chọn trên tranh: chỉ cần thấy khung chi tiết khi nó nằm dưới tranh; chọn ở chỗ khác: đưa tranh tới chỗ tô sáng
        uiState.selFrom = b.closest('.vd-canvas') ? (window.matchMedia && window.matchMedia('(max-width: 1040px)').matches ? 'canvas' : '') : 'list';
        ctx.setQuery({ word: wid });
      });

      // Rê chuột hoặc Tab vào một dòng danh sách: sáng số của từ đó trên tranh (không vẽ lại trang)
      const hot = (id, on) => {
        if (!id) return;
        root.querySelectorAll('.vd-mark[data-vd-mark-id]').forEach((el) => { if (el.dataset.vdMarkId === id) el.classList.toggle('is-hot', on); });
      };
      ctx.on('mouseover', '[data-vd-row]', (e, li) => hot(li.dataset.vdRow, true));
      ctx.on('mouseout', '[data-vd-row]', (e, li) => { if (!li.contains(e.relatedTarget)) hot(li.dataset.vdRow, false); });
      ctx.on('focusin', '[data-vd-row]', (e, li) => hot(li.dataset.vdRow, true));
      ctx.on('focusout', '[data-vd-row]', (e, li) => { if (!li.contains(e.relatedTarget)) hot(li.dataset.vdRow, false); });

      // Công cụ lấy toạ độ (?toado=1): bấm = chấm số, Shift + kéo = vùng hình. Chỉ đổi uiState, không lưu đâu cả.
      const coordCanvas = root.querySelector('[data-vd-coord-canvas]');
      if (coordCanvas) {
        let start = null;
        const img = coordCanvas.querySelector('.vd-page-img');
        const pointOf = (e) => TA.visualDict.toNorm(e.clientX, e.clientY, (img || coordCanvas).getBoundingClientRect());
        const onDown = (e) => { if (e.button !== 0) return; e.preventDefault(); start = { p: pointOf(e), shift: e.shiftKey }; };
        const onUp = (e) => {
          if (!start) return;
          const a = start;
          start = null;
          const b = pointOf(e);
          if (!b) return;
          const pd = TA.visualDict.page(Number(ctx.query.page) || TA.visualDict.firstPage(Number(ctx.query.stage) || 0));
          const bookPage = pd ? pd.bookPage : null;
          const c = uiState.coord;
          c.last = { ...b, bookPage };
          if (a.shift && a.p) {
            const r = TA.visualDict.rectFrom(a.p, b);
            if (r) c.focus = { ...r, bookPage };
          } else if (c.targetId) {
            c.marks.push({ ...b, bookPage });
          }
          ctx.rerender();
        };
        coordCanvas.addEventListener('pointerdown', onDown);
        coordCanvas.addEventListener('pointerup', onUp);
        ctx.cleanup(() => { coordCanvas.removeEventListener('pointerdown', onDown); coordCanvas.removeEventListener('pointerup', onUp); });
      }
      ctx.on('click', '[data-vd-coord-reset]', () => {
        uiState.coord = { ...uiState.coord, marks: [], focus: null, last: null };
        ctx.rerender();
      });
      ctx.on('click', '[data-vd-coord-copy]', () => {
        const out = root.querySelector('[data-vd-coord-out]');
        const text = out ? out.textContent : '';
        if (!text) return;
        const done = () => TA.ui.toast('Đã chép đoạn JSON (chưa lưu vào đâu: dán vào bản chép trang)', { type: 'ok' });
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => TA.ui.toast('Không chép được: chọn đoạn JSON rồi Ctrl C', { type: 'info' }));
        else TA.ui.toast('Trình duyệt không cho chép tự động: chọn đoạn JSON rồi Ctrl C', { type: 'info' });
      });

      ctx.on('click', '[data-vd-speak]', (e, b) => {
        const w = b.dataset.vdSpeak;
        if (!w) return;
        TA.ui.speak(w, {
          kind: b.dataset.kind || 'word',
          speed: b.dataset.slow ? TA.speech.slowSpeed() : undefined,
          accent: b.dataset.accent || undefined,
          anchor: b,
        });
      });

      // Ô "Tập phát âm" trong khung chi tiết: nút US/UK và nút ghi âm
      ctx.on('click', '[data-action="speak"]', (e, b) => TA.ui.speakFrom(b));
      if (TA.wordPronounce) TA.wordPronounce.mount(root, ctx);

      ctx.on('click', '[data-vd-add], [data-vd-quick-add]', (e, b) => {
        const wid = b.dataset.vdAdd || b.dataset.vdQuickAdd;
        const entry = TA.visualDict.wordById(wid);
        if (!entry) return;
        const r = addWordToFsrs(entry);
        if (r.added) TA.ui.toast(`Đã thêm “${r.card.word}” vào lịch ôn`);
        else TA.ui.toast(`“${r.card.word}” đã có trong sổ từ vựng`, { type: 'info' });
      });

      ctx.on('click', '[data-vd-add-sense]', (e, b) => {
        const entry = TA.visualDict.wordById(b.dataset.vdAddSense);
        if (!entry) return;
        let ok = false;
        let word = '';
        TA.store.update((s) => {
          const card = findVocabCard(inVocabMap(s), entry);
          word = card ? card.word : '';
          ok = addSenseToCard(s, card, entry);
        });
        TA.ui.toast(ok ? `Đã thêm nghĩa “${entry.vi}” vào thẻ “${word}” (lịch ôn giữ nguyên)` : 'Thẻ đã có nghĩa này', { type: ok ? 'ok' : 'info' });
      });

      ctx.on('click', '[data-vd-open-card]', (e, b) => {
        const card = ctx.state.vocab.find((v) => v.id === b.dataset.vdOpenCard);
        if (card) TA.forms.vocab({ card });
      });

      ctx.on('click', '[data-vd-add-page]', () => {
        const reqPage = Number(ctx.query.page) || TA.visualDict.firstPage(Number(ctx.query.stage) || 0);
        const pageData = reqPage ? TA.visualDict.page(reqPage) : null;
        if (!pageData) return;
        const { added, skipped, merged } = addPageToFsrs(pageData);
        const extra = [merged ? `gộp ${merged} mục trùng trên trang (giữ đủ nghĩa)` : '', skipped ? `bỏ qua ${skipped} từ đã có` : ''].filter(Boolean).join(', ');
        if (added) TA.ui.toast(`Đã thêm ${added} từ vào lịch ôn${extra ? ` (${extra})` : ''}`);
        else TA.ui.toast('Toàn bộ từ của trang này đã có trong lịch ôn', { type: 'info' });
        ctx.rerender();
      });

      // Phím tắt ← / → lật trang và H ẩn/hiện nghĩa Việt khi không gõ vào ô nhập
      const onKey = (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
        if (document.querySelector('.panel, .palette, .dialog[open], dialog[open]')) return;
        if (!TA.visualDict.isLoaded()) return;
        // Esc: bỏ chọn từ, tắt tô sáng
        if (e.key === 'Escape' && ctx.query.word) { e.preventDefault(); ctx.setQuery({ word: null }); return; }
        // Đang đứng ở một ô từ / con số trên tranh: phím mũi tên đi sang ô kế bên (theo thứ tự đọc), không lật trang
        const spotEl = e.target && e.target.closest ? e.target.closest('.vd-hotspot, .vd-mark') : null;
        if (spotEl && /^Arrow(Left|Right|Up|Down)$/.test(e.key)) {
          const all = [...root.querySelectorAll('.vd-canvas .vd-hotspot, .vd-canvas .vd-mark')]
            .map((el) => ({ el, r: el.getBoundingClientRect() }))
            .sort((a, b) => (Math.abs(a.r.top - b.r.top) > 8 ? a.r.top - b.r.top : a.r.left - b.r.left));
          const i = all.findIndex((x) => x.el === spotEl);
          const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
          const next = all[(i + step + all.length) % all.length];
          if (next) { e.preventDefault(); next.el.focus(); }
          return;
        }
        const curP = Number(ctx.query.page) || TA.visualDict.firstPage(Number(ctx.query.stage) || 0);
        if (!curP) return;
        const nav = TA.visualDict.neighbors(curP);
        if (e.key === 'ArrowLeft' && nav.prev) {
          e.preventDefault();
          ctx.setQuery({ page: String(nav.prev), word: null });
        } else if (e.key === 'ArrowRight' && nav.next) {
          e.preventDefault();
          ctx.setQuery({ page: String(nav.next), word: null });
        } else if (e.key.toLowerCase() === 'h') {
          e.preventDefault();
          uiState.showMeanings = !uiState.showMeanings;
          uiState.peekId = '';
          ctx.rerender();
        } else if (e.key.toLowerCase() === 'z') {
          e.preventDefault();
          uiState.wide = !uiState.wide;
          ctx.rerender();
        }
      };
      document.addEventListener('keydown', onKey);
      ctx.cleanup(() => document.removeEventListener('keydown', onKey));

      // Nghĩa Việt trên trang sách: cỡ chữ vừa từng ô, đo lại khi trang đổi cỡ và khi phông chữ nạp xong
      const canvas = root.querySelector('.vd-canvas');
      if (canvas) {
        fitMeanings(canvas);
        let raf = 0;
        const refit = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (canvas.isConnected) fitMeanings(canvas); }); };
        if (typeof ResizeObserver === 'function') {
          const ro = new ResizeObserver(refit);
          ro.observe(canvas);
          ctx.cleanup(() => ro.disconnect());
        }
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);
        if (document.fonts && typeof document.fonts.addEventListener === 'function') { // phông về muộn: đo lại nghĩa Việt trên trang sách
          document.fonts.addEventListener('loadingdone', refit);
          ctx.cleanup(() => document.fonts.removeEventListener('loadingdone', refit));
        }
        ctx.cleanup(() => cancelAnimationFrame(raf));
      }
    },
  });
})(window.TA);
