/**
 * Sao lưu / khôi phục: xuất toàn bộ dữ liệu ra một tệp JSON (tuỳ chọn kèm tệp đính kèm),
 * nhập lại từ tệp. Dữ liệu trình duyệt có thể bị xoá khi dọn lịch sử — hãy sao lưu định kỳ.
 *
 * Tệp kèm theo đi vào JSON dưới dạng base64 (phình 4/3) và nằm trọn trong bộ nhớ trang, nên không phải tệp nào cũng vào được:
 * tệp lớn hơn FILE_LIMIT, mọi video, và phần vượt TOTAL_LIMIT bị bỏ qua, KHÔNG BAO GIỜ bị đọc blob (exportData lấy danh sách
 * siêu dữ liệu TA.storage.files.list() trước, chỉ get() tệp được nhận). Chúng được ghi vào payload.filesSkipped =
 * [{ id, name, size, type, reason }] (reason: 'video' | 'qua-lon' | 'vuot-tong' | 'loi-doc'). Trước khi đọc tệp, exportData
 * hỏi lại qua confirmSkipped (settings.js dùng TA.ui.confirm với skippedMessage); hộp thoại khôi phục dùng restoreMessage,
 * nói rõ bản sao lưu thiếu bao nhiêu tệp (summary.filesSkipped). Tệp bị bỏ phải sao lưu riêng: skippedMessage chỉ cách làm.
 */
(function (TA) {
  'use strict';

  const U = TA.util;
  const APP_ID = 'nhip-toeic';
  const MB = 1024 * 1024;
  /** Tệp lớn hơn mức này không vào bản sao lưu JSON (video thì không bao giờ vào, dù nhỏ). */
  const FILE_LIMIT = 25 * MB;
  /** Tổng cỡ tệp (trước base64) tối đa của một bản sao lưu: chuỗi JSON của V8 không quá ~512 MB và trang phải giữ 3 bản trong bộ nhớ. */
  const TOTAL_LIMIT = 100 * MB;

  const blobToBase64 = (blob) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  function base64ToBlob(b64, type) {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type });
  }

  /** Video: type video/*, hoặc đuôi video khi type không phải âm thanh (.webm có thể chỉ có tiếng). */
  const isVideo = (f) => /^video\//i.test(f.type || '') || (!/^audio\//i.test(f.type || '') && U.MEDIA_EXT.video.test(f.name || ''));
  const skippedOf = (m, reason) => ({ id: m.id, name: m.name, size: m.size, type: m.type, reason });

  /**
   * Chia tệp trong kho thành tệp vào bản sao lưu (include) và tệp bị bỏ qua (skipped, lớn nhất trước). Chỉ đọc danh sách
   * siêu dữ liệu: không blob nào bị tải. Video, tệp quá FILE_LIMIT bị bỏ; phần còn lại lấy từ nhỏ đến lớn cho tới
   * TOTAL_LIMIT (giữ được nhiều tệp nhất), tệp nào không vừa nữa thì bỏ.
   */
  async function planFiles() {
    const metas = (await TA.storage.files.list()).map((m) => ({ ...m, size: Number(m.size) || 0 }));
    const skipped = [];
    const fit = [];
    for (const m of metas) {
      if (isVideo(m)) skipped.push(skippedOf(m, 'video'));
      else if (m.size > FILE_LIMIT) skipped.push(skippedOf(m, 'qua-lon'));
      else fit.push(m);
    }
    let total = 0;
    const take = new Set();
    for (const m of [...fit].sort((a, b) => a.size - b.size)) {
      if (total + m.size > TOTAL_LIMIT) skipped.push(skippedOf(m, 'vuot-tong'));
      else { total += m.size; take.add(m.id); }
    }
    skipped.sort((a, b) => b.size - a.size);
    return { include: fit.filter((m) => take.has(m.id)), skipped };
  }

  /**
   * Tạo gói JSON sao lưu (không tự tải xuống). Trả { filename, payload } hoặc null nếu người học huỷ ở confirmSkipped.
   */
  async function buildPayload({ includeFiles = false, confirmSkipped = null } = {}) {
    let state = TA.store.get();
    // Chế độ máy chủ: trang chỉ nhận 5000 lượt ôn gần nhất, bản đầy đủ nằm trong CSDL. Lưu xong phần đang chờ rồi lấy từ
    // /api/export để tệp sao lưu có đủ lượt (nhập lại không làm mất lượt cũ). Không lấy được thì xuất từ dữ liệu trong trang.
    if (TA.storage.mode === 'server' && typeof fetch === 'function') {
      try {
        await TA.storage.main.save(state);
        const r = await fetch('/api/export', { headers: { 'X-Nhip': '1' }, cache: 'no-store', credentials: 'same-origin' });
        const j = r.ok ? await r.json() : null;
        if (j && j.data && typeof j.data === 'object' && Array.isArray(j.data.reviewLog) && j.data.reviewLog.length >= (state.reviewLog || []).length) state = j.data;
      } catch (err) { console.warn('[backup] export từ máy chủ', err); }
    }
    const payload = {
      app: APP_ID,
      schema: TA.store.SCHEMA,
      exportedAt: new Date().toISOString(),
      data: state,
    };
    if (includeFiles) {
      let plan = null;
      try { plan = await planFiles(); } catch (err) { console.warn('[backup] files', err); }
      if (plan) {
        if (plan.skipped.length && typeof confirmSkipped === 'function' && !(await confirmSkipped(plan.skipped.slice()))) return null;
        const files = [];
        for (const m of plan.include) {
          try {
            const rec = await TA.storage.files.get(m.id);
            if (!rec || !rec.blob) throw new Error('không đọc được tệp');
            // Siêu dữ liệu nói nhỏ mà tệp thật lớn (bản ghi cũ): vẫn bỏ, không mã hoá
            if (rec.blob.size > FILE_LIMIT) { plan.skipped.push(skippedOf(m, 'qua-lon')); continue; }
            files.push({ id: m.id, name: m.name, type: m.type, size: m.size, addedAt: m.addedAt, data: await blobToBase64(rec.blob) });
          } catch (err) {
            console.warn('[backup] file', m.name, err);
            plan.skipped.push(skippedOf(m, 'loi-doc'));
          }
        }
        payload.files = files;
        if (plan.skipped.length) payload.filesSkipped = plan.skipped;
      }
    }
    return { filename: `nhip-toeic-sao-luu-${U.todayISO()}.json`, payload };
  }

  /**
   * Xuất dữ liệu ra tệp JSON. includeFiles: kèm tệp trong kho (xem chú thích đầu tệp: video, tệp lớn bị bỏ qua và ghi vào
   * payload.filesSkipped). confirmSkipped(skipped) → Promise<boolean>: gọi khi có tệp bị bỏ, TRƯỚC khi đọc tệp nào;
   * trả false thì không xuất gì và exportData trả null. Không đưa hàm này thì cứ xuất, kèm filesSkipped.
   */
  async function exportData({ includeFiles = false, confirmSkipped = null } = {}) {
    const built = await buildPayload({ includeFiles, confirmSkipped });
    if (!built) return null;
    U.download(built.filename, JSON.stringify(built.payload));
    // quiet: không vẽ lại trang đang mở (giữ ô đang gõ); nơi cần cập nhật tự làm
    TA.store.update((s) => { s.settings.lastBackupAt = new Date().toISOString(); }, { quiet: true });
    return built.payload;
  }

  /**
   * Ghi bản sao lưu JSON trực tiếp vào thư mục người học đã chọn (File System Access API, chế độ file://).
   */
  async function saveToDirectoryHandle(dirHandle, { includeFiles = false, confirmSkipped = null } = {}) {
    if (!dirHandle || typeof dirHandle.getFileHandle !== 'function') {
      throw new Error('Chưa có quyền truy cập thư mục đã chọn.');
    }
    const built = await buildPayload({ includeFiles, confirmSkipped });
    if (!built) return null;
    const fh = await dirHandle.getFileHandle(built.filename, { create: true });
    const writable = await fh.createWritable();
    try {
      await writable.write(JSON.stringify(built.payload));
      await writable.close();
    } catch (err) {
      try { if (typeof writable.abort === 'function') await writable.abort(); } catch { /* bỏ qua */ }
      throw err;
    }
    TA.store.update((s) => { s.settings.lastBackupAt = new Date().toISOString(); }, { quiet: true });
    return { filename: built.filename, payload: built.payload };
  }

  async function parse(file) {
    let json;
    try {
      json = JSON.parse(await U.readFileAsText(file));
    } catch {
      throw new Error('Tệp không phải JSON hợp lệ.');
    }
    if (!json || json.app !== APP_ID || !json.data) throw new Error('Tệp này không phải bản sao lưu của Nhịp.');
    if (Number(json.schema) > TA.store.SCHEMA) throw new Error('Bản sao lưu được tạo bởi phiên bản mới hơn. Hãy cập nhật ứng dụng.');
    const d = json.data;
    // Kiểm tra trước khi hỏi xác nhận: tệp hỏng bị từ chối, dữ liệu hiện tại không bị thay
    const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
    const isRec = (x) => isObj(x) && typeof x.id === 'string';
    // dictations: từ bản 4; notes: ghi chú & nhật ký viết (O1b). Bản sao lưu cũ không có vẫn khôi phục được.
    const LISTS = {
      sessions: ['buổi học', isRec], vocab: ['từ vựng', isRec], exercises: ['bài tập', isRec],
      dictations: ['bài chép chính tả', isRec], notes: ['ghi chú & nhật ký', isRec], reviewLog: ['nhật ký ôn', isObj],
    };
    if (!isObj(d)) throw new Error('Bản sao lưu bị hỏng. Dữ liệu hiện tại được giữ nguyên.');
    for (const [k, [label, ok]] of Object.entries(LISTS)) {
      if (d[k] != null && !(Array.isArray(d[k]) && d[k].every(ok))) {
        throw new Error(`Bản sao lưu bị hỏng (phần ${label} không hợp lệ). Dữ liệu hiện tại được giữ nguyên.`);
      }
    }
    return {
      json,
      summary: {
        sessions: (d.sessions || []).length,
        vocab: (d.vocab || []).length,
        exercises: (d.exercises || []).length,
        dictations: (d.dictations || []).length,
        notes: (d.notes || []).length,
        files: (json.files || []).length,
        // tệp bị bỏ qua lúc xuất (lớn, video): chỉ để báo; trường hỏng không làm bản sao lưu bị từ chối
        filesSkipped: (Array.isArray(json.filesSkipped) ? json.filesSkipped : []).filter(isObj).length,
        exportedAt: json.exportedAt,
      },
    };
  }

  async function restore(parsed) {
    const { json } = parsed;
    // report: false: lỗi chỉ báo một lần ở nơi gọi (không bật nhãn "Lỗi lưu": dữ liệu hiện tại còn nguyên)
    await TA.store.replace(json.data, { report: false });
    const failedFiles = [];
    if (json.files && json.files.length) {
      for (const f of json.files) {
        try {
          await TA.storage.files.restore(
            { id: f.id, name: f.name, type: f.type, size: f.size, addedAt: f.addedAt },
            base64ToBlob(f.data, f.type),
          );
        } catch (err) {
          console.warn('[backup] restore file', f.name, err);
          failedFiles.push(`${f.name || f.id}: ${(err && err.message) || err}`);
        }
      }
    }
    if (failedFiles.length) {
      throw new Error(`Đã khôi phục dữ liệu chính nhưng lỗi ${failedFiles.length} tệp đính kèm: ${failedFiles.slice(0, 3).join('; ')}`);
    }
  }

  function daysSinceBackup(state, today = U.todayISO()) {
    const last = state.settings.lastBackupAt;
    if (!last) return null;
    return U.diffDays(U.toISO(new Date(last)), today);
  }

  const mb = (n) => `${Math.round(n / MB)} MB`;
  function reasonText(reason) {
    if (reason === 'video') return 'video';
    if (reason === 'qua-lon') return `lớn hơn ${mb(FILE_LIMIT)}`;
    if (reason === 'vuot-tong') return `vượt tổng ${mb(TOTAL_LIMIT)} của bản sao lưu`;
    return 'không đọc được';
  }

  /** Lời trong hộp xác nhận trước khi xuất: tệp nào không vào bản sao lưu, vì sao, và cách giữ chúng theo cách mở ứng dụng. */
  function skippedMessage(skipped, { server = TA.storage.mode === 'server' } = {}) {
    const list = [...skipped].sort((a, b) => (b.size || 0) - (a.size || 0));
    const shown = list.slice(0, 5).map((f) => `${f.name || f.id} (${U.fmtBytes(f.size || 0)}, ${reasonText(f.reason)})`).join('; ');
    const rest = list.length > 5 ? ` và ${list.length - 5} tệp khác` : '';
    const how = server
      ? 'Muốn giữ chúng, hãy chép cả thư mục du-lieu/ (tệp nằm trong du-lieu/tep/) sang nơi an toàn.'
      : 'Muốn giữ chúng, hãy lưu riêng: tệp đính kèm của buổi học thì mở từng tệp ở mục “Tệp đính kèm” của buổi (nút Mở) rồi lưu về máy; video, âm thanh của bài chép chính tả thì giữ bản gốc bạn đã chọn khi tạo bài.';
    return `${list.length} tệp không vào bản sao lưu này: ${shown}${rest}. ${how} Mọi dữ liệu học khác vẫn được xuất đầy đủ.`;
  }

  /** Lời trong hộp xác nhận trước khi khôi phục (summary của parse): bản sao lưu có gì, thiếu bao nhiêu tệp. */
  function restoreMessage(s) {
    const when = s.exportedAt ? ` ${new Date(s.exportedAt).toLocaleString('vi-VN')}` : '';
    const parts = [`${s.sessions} buổi học`, `${s.vocab} từ`, `${s.exercises} bài tập`];
    if (s.dictations) parts.push(`${s.dictations} bài chép chính tả`);
    if (s.notes) parts.push(`${s.notes} ghi chép`);
    if (s.files) parts.push(`${s.files} tệp`);
    const missing = s.filesSkipped ? ` ${s.filesSkipped} tệp không nằm trong bản sao lưu này (lớn, video hoặc không đọc được lúc xuất) nên sẽ không được khôi phục; hãy chép riêng.` : '';
    return `Bản sao lưu${when}: ${parts.join(', ')}.${missing} Dữ liệu hiện tại sẽ bị thay thế.`;
  }

  TA.backup = {
    exportData, buildPayload, saveToDirectoryHandle, parse, restore, daysSinceBackup, planFiles,
    skippedMessage, restoreMessage, FILE_LIMIT, TOTAL_LIMIT,
  };
})(window.TA);
