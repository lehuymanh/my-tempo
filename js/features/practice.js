/**
 * Đề & sách (thay trang Bài tập trên thanh điều hướng): ba tab Đề thi · Bài tập buổi học · Sách, một nút "+ Thêm" cho mọi cách đưa đề,
 * sách vào sổ (dựng đề từ tệp, bảng đề, gói .zip tự nhận ra đề hay sách, nhờ trợ lý, ghi điểm bài làm trên giấy).
 * URL: #/de-sach?tab=de|bai|sach (#/practice cũ vẫn mở trang này); tab bai nhận thêm status=todo|done&scope=5&kind=homework.
 * Mỗi đề là một thẻ: Thi thật, Luyện theo Part (mở màn giới thiệu của phòng thi với chế độ, phạm vi chọn sẵn), Xem lại lần cuối, lỗi
 * chưa sửa (mở Sổ lỗi sai lọc theo đề), menu ⋯ (xuất gói, sửa, xoá). Buổi học không bắt buộc với đề: thẻ không hỏi buổi nào.
 */
(function (TA) {
  'use strict';

  const { html, attr, raw } = TA.h;
  const U = TA.util;
  const V = TA.views;
  const T = TA.toeic;
  const X = TA.exam;

  const TABS = [
    { id: 'de', label: 'Đề thi', icon: 'clock' },
    { id: 'bai', label: 'Bài tập buổi học', icon: 'clipboard' },
    { id: 'sach', label: 'Sách', icon: 'book' },
  ];
  const server = () => !!(TA.storage && TA.storage.mode === 'server');
  const OFFLINE = 'Cần mở Nhịp bằng biểu tượng Nhịp TOEIC';
  const EXAM_MANIFEST = 'nhip-goi-de.json';   // tools/lib/exam-pack.mjs MANIFEST
  const BOOK_MANIFEST = 'nhip-goi-sach.json'; // tools/lib/visual-dict-pack.mjs MANIFEST

  /** Các cách thêm của nút "+ Thêm". server: chỉ làm được khi mở bằng biểu tượng Nhịp (máy chủ cục bộ ghi tệp). */
  const ADD = [
    { id: 'build', label: 'Dựng đề từ tệp', hint: 'MP3, PDF đề in, khoá đáp án', icon: 'headphones', server: true },
    { id: 'table', label: 'Bảng đề (Excel)', hint: 'Đề tự soạn theo bảng mẫu', icon: 'grid', server: true },
    { id: 'zip', label: 'Nhập gói .zip', hint: 'Gói đề hoặc gói sách, tự nhận ra', icon: 'upload', server: true },
    { id: 'assistant', label: 'Nhờ trợ lý', hint: 'DOCX, PDF scan, ảnh chụp đề', icon: 'spark' },
    { id: 'paper', label: 'Ghi điểm bài làm trên giấy', hint: 'Chỉ ghi điểm, không có câu hỏi', icon: 'pen' },
  ];

  // ---------- Gói .zip: đề hay sách ----------

  /** Loại gói theo tên các mục trong zip: 'de' (gói đề), 'sach' (gói sách), '' (không phải gói của Nhịp). */
  function packKind(names) {
    const list = (names || []).map((n) => String(n).replace(/^\.\//, ''));
    if (list.includes(EXAM_MANIFEST)) return 'de';
    if (list.includes(BOOK_MANIFEST)) return 'sach';
    return '';
  }

  /** Tên các mục trong zip, đọc thư mục ở cuối tệp (không giải nén, không đọc cả tệp). Lỗi: Error tiếng Việt. */
  async function zipNames(blob) {
    const size = Number(blob && blob.size) || 0;
    const notZip = () => new Error('Tệp này không phải tệp .zip, hoặc tệp bị hỏng, chép chưa hết.');
    if (size < 22) throw notZip();
    const tailStart = Math.max(0, size - 65557);
    const tail = new DataView(await blob.slice(tailStart, size).arrayBuffer());
    let end = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw notZip();
    const count = tail.getUint16(end + 10, true);
    const cdSize = tail.getUint32(end + 12, true);
    const cdOffset = tail.getUint32(end + 16, true);
    if (cdOffset + cdSize > size) throw notZip();
    const cd = new DataView(await blob.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
    const dec = new TextDecoder();
    const names = [];
    let p = 0;
    for (let k = 0; k < count && p + 46 <= cd.byteLength; k++) {
      if (cd.getUint32(p, true) !== 0x02014b50) throw notZip();
      const n = cd.getUint16(p + 28, true), extra = cd.getUint16(p + 30, true), note = cd.getUint16(p + 32, true);
      names.push(dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, Math.min(n, cd.byteLength - p - 46))));
      p += 46 + n + extra + note;
    }
    return names;
  }

  /**
   * Lỗi nhập gói đề bằng lời thường. `msg` là chữ của máy chủ ("gói đề không dùng được: …"), `code` = 'build' khi đề trong gói không
   * dựng lại được. Trả { text, detail }: text cho người học, detail là chữ gốc (để hỏi trợ lý khi cần).
   */
  function examPackError(msg, code = '') {
    const m = String(msg || '').trim().replace(/^gói đề không dùng được:\s*/i, '');
    const out = (text) => ({ text, detail: m && m !== text ? m : '' });
    if (code === 'build') return out('Đề trong gói có lỗi nên chưa vào sổ được; đề cũ trên máy vẫn nguyên. Trên máy đã dựng đề, chạy npm run check, sửa lỗi rồi tạo lại gói.');
    if (/không phải tệp zip|zip bị hỏng|sai mã crc|ngắn hơn khai báo|hỏng|không đọc được|dạng lưu thẳng/i.test(m)) return out('Tệp zip bị hỏng hoặc chép chưa hết. Chép lại tệp từ máy gốc rồi thử lại.');
    if (/không phải gói đề|thiếu nhip-goi-de|session\.json/i.test(m)) return out('Tệp này không phải gói đề của Nhịp. Trên máy đã dựng đề, bấm ⋯ trên thẻ đề rồi chọn Xuất gói.');
    if (/tên tệp không được phép|mục lạ|không được buổi dùng|thiếu tệp|không đúng loại|đường dẫn tai-lieu/i.test(m)) return out('Gói có tệp lạ hoặc thiếu tệp đề cần. Đừng tự thêm, bớt tệp trong zip: trên máy đã dựng đề, bấm ⋯ rồi Xuất gói để tạo lại.');
    if (/lớn hơn|quá lớn|quá nhiều tệp|vượt quá/i.test(m)) return out('Gói quá lớn để nhập. Đóng gói từng buổi đề riêng rồi nhập từng gói.');
    if (/ổ đĩa không đủ/i.test(m)) return out('Ổ đĩa không đủ chỗ trống: cần trống ít nhất gấp đôi cỡ gói. Dọn bớt rồi thử lại.');
    return out(m || 'Lỗi không rõ.');
  }

  function say(t) {
    const el = typeof document !== 'undefined' ? document.querySelector('[data-exam-import-status]') : null;
    if (!el) return;
    el.hidden = !t;
    el.textContent = t;
  }

  /** Gửi gói đề tới máy chủ (thân thô, có tiến độ) rồi nạp đề vào sổ. */
  async function importExamFile(file) {
    const ok = await TA.ui.confirm({
      title: 'Nhập gói đề vào sổ?',
      message: 'Đề trong gói sẽ vào mục Đề thi trên máy này. Nếu máy đã có đề cùng mã, bản cũ không bị xoá: nó được giữ cạnh đó trong thư mục bắt đầu bằng _cu- để bạn tự xoá khi không cần.',
      confirmLabel: 'Nhập gói này',
    });
    if (!ok) return false;
    say(`Đang gửi ${file.name}… 0%`);
    try {
      const r = await new Promise((resolve, reject) => {
        const x = new window.XMLHttpRequest();
        x.open('POST', '/api/exam-pack/import', true);
        x.setRequestHeader('X-Nhip', '1');
        x.setRequestHeader('Content-Type', 'application/zip');
        if (x.upload) x.upload.onprogress = (e) => say(`Đang gửi ${file.name}… ${e.lengthComputable ? Math.round((e.loaded / e.total) * 100) : 0}%`);
        x.onload = () => {
          let j = null;
          try { j = JSON.parse(x.responseText); } catch { /* không phải JSON */ }
          if (x.status >= 200 && x.status < 300 && j && j.ok) { resolve(j); return; }
          const err = new Error(x.status === 401 ? 'Máy chủ Nhịp vừa khởi động lại: hãy tải lại trang (F5).' : (j && j.error) || `Lỗi máy chủ (HTTP ${x.status})`);
          err.code = (j && j.code) || '';
          reject(err);
        };
        x.onerror = () => reject(new Error('Mất kết nối với máy chủ Nhịp. Bấm biểu tượng Nhịp TOEIC để mở lại.'));
        x.send(file);
      });
      say('Đang nạp đề vào sổ…');
      TA.bus.emit('content:changed', { via: 'exam-pack' });
      say('');
      // Nhập lại vào buổi đã có: phần máy có mà gói để trống được giữ; gói khác đáp án thì gói thắng (ứng dụng báo chấm lại)
      const k = r.kept || {};
      const keptParts = [k.explain ? `${k.explain} lời giải` : '', k.transcript ? `${k.transcript} lời thoại` : '', k.answer ? `${k.answer} đáp án` : ''].filter(Boolean);
      const extra = [
        keptParts.length ? `Giữ ${keptParts.join(', ')} đã có trên máy mà gói chưa có.` : '',
        r.answersChanged ? `${r.answersChanged} câu đổi đáp án theo gói.` : '',
        Array.isArray(r.localOnly) && r.localOnly.length ? `${r.localOnly.length} bài chỉ có trên máy nằm trong bản cũ.` : '',
      ].filter(Boolean).join(' ');
      TA.ui.toast(`Đã nhập ${r.title}: ${r.exercises} bài, ${r.questions} câu.${extra ? ` ${extra}` : ''}${r.backup ? ` Bản cũ giữ ở ${r.backup}.` : ''}`, { type: 'ok', timeout: 12000 });
      return true;
    } catch (e) {
      say('');
      const f = examPackError(e.message, e.code);
      TA.ui.toast(`Không nhập được gói đề. ${f.text}${f.detail ? ` (Chi tiết: ${f.detail.split('\n')[0]})` : ''}`, { type: 'error', timeout: 12000 });
      return false;
    }
  }

  /** Mở bằng index.html: nút vẫn hiện, bấm thì giải thích phải mở bằng biểu tượng Nhịp. */
  function explainOffline(what) {
    return TA.ui.confirm({
      title: `${what}: cần mở Nhịp bằng biểu tượng Nhịp TOEIC`,
      message: 'Bạn đang mở Nhịp thẳng từ tệp index.html nên Nhịp không ghi được tệp vào máy. Hãy đóng trang này, mở Nhịp bằng biểu tượng Nhịp TOEIC trên màn hình (hoặc tệp Nhip.cmd), rồi làm lại.',
      confirmLabel: 'Đã hiểu',
      cancelLabel: 'Đóng',
    });
  }

  /** "+ Thêm → Nhập gói .zip": chọn tệp, đọc tên mục để biết gói đề hay gói sách, rồi chuyển cho bộ nhập tương ứng. */
  function pickZip() {
    if (!server()) { explainOffline('Nhập gói .zip'); return; }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip,application/zip';
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      let kind = '';
      try { kind = packKind(await zipNames(file)); } catch (e) {
        TA.ui.toast(`Không nhập được ${file.name}. ${e.message}`, { type: 'error', timeout: 9000 });
        return;
      }
      if (kind === 'de') await importExamFile(file);
      else if (kind === 'sach') {
        if (TA.bookPack && TA.bookPack.importFile) await TA.bookPack.importFile(file, { say });
        else TA.ui.toast('Chưa nạp được phần nhập sách: tải lại trang (F5) rồi thử lại.', { type: 'error' });
      } else {
        TA.ui.toast(`${file.name} không phải gói đề hay gói sách của Nhịp. Gói đề tạo bằng nút Xuất gói trên thẻ đề ở máy kia.`, { type: 'error', timeout: 12000 });
      }
    });
    input.click();
  }

  function runAdd(id) {
    const item = ADD.find((a) => a.id === id);
    if (item && item.server && !server()) { explainOffline(item.label); return; }
    if (id === 'zip') pickZip();
    else if (id === 'build') TA.router.navigate('/mock/new');
    else if (id === 'table') TA.router.navigate('/mock/new?nguon=bang');
    else if (id === 'assistant') TA.router.navigate('/tai-len');
    else if (id === 'paper') TA.forms.exercise({ preset: { kind: 'mock', scope: 'full', title: 'Đề thi thử' } });
  }

  function addMenu() {
    const off = !server();
    return html`<div class="menu-wrap">
      <button type="button" class="btn btn--primary" data-menu-toggle aria-controls="de-add-menu" aria-expanded="false">${TA.icon('plus')}Thêm</button>
      <div class="menu menu--wide" id="de-add-menu" hidden>
        ${ADD.map((a, i) => html`${i === 3 ? html`<div class="menu__sep"></div>` : ''}<button type="button" class="menu__item" data-add="${a.id}">${TA.icon(a.icon)}<span class="menu__text"><span>${a.label}</span><span class="menu__hint">${a.server && off ? OFFLINE : a.hint}</span></span></button>`)}
      </div>
    </div>`;
  }

  // ---------- Tab Đề thi ----------

  const exams = (state) => state.exercises.filter((e) => X.examFirst(e));
  /** Điểm ghi tay của đề làm trên giấy: loại đề thi thử nhưng không có câu hỏi trong ứng dụng. */
  const paperRows = (state) => state.exercises.filter((e) => e.kind === 'mock' && !X.examFirst(e));
  const openMistakesOf = (ex) => (ex.mistakes || []).filter((m) => !m.fixed && !m.voided).length;

  /** Đề đang thi dở lên đầu, rồi ngày mới trước, cùng ngày thì theo tên (Test 2 trước Test 10). */
  function sortExams(list) {
    const coll = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
    return [...list].sort((a, b) => (b.examRun ? 1 : 0) - (a.examRun ? 1 : 0)
      || String(b.date || '').localeCompare(String(a.date || '')) || coll.compare(a.title || '', b.title || ''));
  }

  /** Điểm của lần thi gần nhất (tổng ước tính L + R, hoặc số câu đúng); chưa thi thì điểm ghi tay nếu có. */
  function lastScore(ex) {
    const a = X.lastAttempt(ex);
    const est = a && a.exam ? X.estimateOf(a, ex) : null; // lần Luyện vài Part từ bản 2.8.0 đã ghi điểm: chỉ hiện số câu đúng
    if (est) return { text: String(est.listening + est.reading), hint: 'điểm ước tính' };
    if (a && a.total) return { text: `${a.correct}/${a.total}`, hint: 'câu đúng' };
    const sc = X.shownScore(ex);
    const total = sc.listening == null || sc.reading == null ? null : (Number(sc.listening) || 0) + (Number(sc.reading) || 0);
    if (total != null) return { text: String(total), hint: 'điểm ghi' };
    return null;
  }

  function examCard(ex, i) {
    const c = X.counts(ex, null); // cả đề, kể cả khi đang thi dở một Part (lần thi dở chỉ đếm Part đã chọn)
    const run = ex.examRun || null;
    const runScope = run ? `${run.mode === 'luyen' ? 'Luyện' : 'Thi thật'}${run.parts ? ` · ${X.scopeLabel(run.parts)}` : ''}` : '';
    const last = X.lastAttempt(ex);
    const score = lastScore(ex);
    const open = openMistakesOf(ex);
    const mh = X.modeHint(c);
    const scopes = X.PRACTICE_SCOPES.filter((s) => !s.parts || s.parts.every((p) => c.parts[p]));
    const parts = c.listening && c.reading ? ` · Listening ${c.listening}, Reading ${c.reading}` : c.listening ? ' · Listening' : c.reading ? ' · Reading' : '';
    return html`<article class="card exam-card" data-exam-card="${ex.id}">
      <div class="exam-card__head">
        <h3 class="exam-card__title"><a href="#/exam/${ex.id}">${ex.title}</a></h3>
        <div class="menu-wrap">
          <button type="button" class="btn btn--ghost btn--icon btn--sm" data-menu-toggle aria-controls="de-more-${i}" aria-expanded="false" aria-label="Thao tác khác với ${ex.title}" title="Thao tác khác">${TA.icon('more')}</button>
          <div class="menu" id="de-more-${i}" hidden>
            ${ex.contentKey ? html`<button type="button" class="menu__item" data-de-export="${ex.id}">${TA.icon('download')}Xuất gói</button>` : ''}
            <button type="button" class="menu__item" data-de-edit="${ex.id}">${TA.icon('pen')}Sửa</button>
            <button type="button" class="menu__item" data-de-delete="${ex.id}">${TA.icon('trash')}Xoá</button>
          </div>
        </div>
      </div>
      <p class="small muted exam-card__meta">${c.total} câu${parts}${X.isAnswerSheet(ex) ? ' · phiếu trả lời' : ''} ${V.originChip(ex)}</p>
      <dl class="exam-card__facts">
        <div><dt>Lần gần nhất</dt><dd>${score ? html`<b class="num">${score.text}</b> <span class="xs muted">${score.hint}</span>` : html`<span class="muted">Chưa thi</span>`}</dd></div>
        <div><dt>Lỗi chưa sửa</dt><dd>${open ? html`<b class="num">${open}</b>` : html`<span class="muted">0</span>`}</dd></div>
      </dl>
      ${run ? html`<p class="small exam-card__run">${TA.icon('clock')}Bạn đang làm dở đề này (${runScope}). Làm tiếp hoặc nộp, huỷ lần đó rồi mới chọn phạm vi khác.</p>` : ''}
      <div class="exam-card__actions">
        ${run ? html`<a class="btn btn--primary btn--sm" href="#/exam/${ex.id}">${TA.icon('play')}Thi tiếp</a>`
          : html`<a class="btn btn--primary btn--sm" href="#/exam/${ex.id}?mode=that" title="${mh.that}" aria-describedby="de-hint-${i}">${TA.icon('clock')}Thi thật</a>`}
        ${run ? '' : html`<div class="menu-wrap">
          <button type="button" class="btn btn--sm" data-menu-toggle aria-controls="de-luyen-${i}" aria-expanded="false" title="${mh.luyen}" aria-describedby="de-hint-${i}">Luyện theo Part ▾</button>
          <div class="menu menu--start" id="de-luyen-${i}" hidden>
            ${scopes.map((s) => {
              const n = X.items(ex, s.parts || null).length;
              const t = X.practiceTime(s.parts, 0, ex);
              return html`<a class="menu__item" href="#/exam/${ex.id}?mode=luyen&scope=${s.id}">${s.label}<span class="menu__hint menu__hint--end">${n} câu · ${t.tape ? `~${t.listen + t.standard}` : t.standard} phút</span></a>`;
            })}
          </div>
        </div>`}
        ${last ? html`<a class="btn btn--ghost btn--sm" href="#/exam/${ex.id}?view=review">${TA.icon('eye')}Xem lại lần cuối</a>` : ''}
        ${open ? html`<a class="btn btn--ghost btn--sm" href="#/mistakes?ex=${ex.id}">${TA.icon('flag')}Lỗi của đề này</a>` : ''}
      </div>
      ${run ? '' : html`<p class="small muted exam-card__hint" id="de-hint-${i}">${mh.that} ${mh.luyen}</p>`}
    </article>`;
  }

  function examsTab(state) {
    const list = sortExams(exams(state));
    const paper = U.sortBy(paperRows(state), (e) => `${e.date}|${e.createdAt}`, -1);
    return html`
      ${list.length ? html`<div class="exam-cards">${list.map(examCard)}</div>`
        : V.empty({ icon: 'clock', title: 'Chưa có đề thi nào', text: `Chưa có tệp nào trong tay? Làm thử đề mẫu ${TA.sampleExam ? TA.sampleExam.COUNT : ''} câu Reading để biết phòng thi chạy ra sao. Có sách hoặc đề của lớp (PDF, ảnh, tệp nghe, khoá đáp án) thì dựng đề từ tệp; có gói .zip từ máy khác thì nhập vào.`,
          actions: html`${TA.sampleExam ? html`<button type="button" class="btn btn--primary" data-de-sample>${TA.icon('play')}Thử đề mẫu</button>` : ''}<button type="button" class="btn" data-add="build">${TA.icon('headphones')}Dựng đề từ tệp</button><button type="button" class="btn" data-add="zip">${TA.icon('upload')}Nhập gói .zip</button>` })}
      ${paper.length ? html`<section class="card" style="margin-top:24px;padding-top:8px;padding-bottom:8px">
        <div class="card__head"><h2 class="card__title">Điểm bài làm trên giấy</h2><span class="card__hint">${paper.length} lần ghi</span></div>
        <div class="table-wrap"><table class="table table--cards">
          <thead><tr><th>Ngày</th><th>Đề</th><th class="r">Điểm</th><th><span class="sr-only">Thao tác</span></th></tr></thead>
          <tbody>${paper.map((e) => html`<tr>
            <td class="nowrap">${U.fmtDate(e.date, 'dow-short')}</td>
            <td class="td-main">${e.title}</td>
            <td class="r nowrap" data-label="Điểm">${V.scoreText(e)}</td>
            <td class="r td-act"><button type="button" class="btn btn--sm btn--ghost" data-de-edit="${e.id}">${TA.icon('pen')}Sửa</button></td>
          </tr>`)}</tbody></table></div>
      </section>` : ''}`;
  }

  // ---------- Tab Bài tập buổi học ----------

  /** Nút làm bài: "Vào phòng thi" (bài Listening, Reading có câu hỏi) cạnh "Làm" (từng câu, có giải thích ngay). */
  function actions(e) {
    const exam = X.applicable(e);
    const examFirst = X.examFirst(e);
    return html`<span class="row-wrap" style="justify-content:flex-end;flex-wrap:nowrap">
      ${exam ? html`<a class="btn btn--sm${examFirst ? ' btn--primary' : ''}" href="#/exam/${e.id}" data-stop>${TA.icon('clock')}Vào phòng thi</a>` : ''}
      <a class="btn btn--sm ${e.status !== 'done' && !examFirst ? 'btn--primary' : ''}" href="#/quiz/${e.id}" data-stop>${TA.icon('play')}${e.status === 'done' ? 'Làm lại' : 'Làm'}</a>
    </span>`;
  }

  function homeworkTab(state, query) {
    const today = U.todayISO();
    const { status = '', scope = '', kind = '' } = query;
    const all = state.exercises.filter((e) => e.kind !== 'mock');
    let list = U.sortBy(all, (e) => `${e.date}|${e.createdAt}`, -1);
    if (status) list = list.filter((e) => (status === 'done' ? e.status === 'done' : e.status !== 'done'));
    if (scope) list = list.filter((e) => String(e.scope) === scope);
    if (kind) list = list.filter((e) => e.kind === kind);
    const parts = TA.exercises.partStats(state, { today, days: 90 });
    // Bỏ bài chưa chấm (correct == null); tính 30 ngày theo ngày làm thật (doneAt), không theo ngày giao
    const done = state.exercises.filter((e) => e.status === 'done' && e.total && e.correct != null && e.kind !== 'mock');
    const last30 = done.filter((e) => TA.exercises.doneDay(e) >= U.addDays(today, -30));
    const acc30 = U.pct(U.sum(last30, (e) => e.correct), U.sum(last30, (e) => e.total));
    const pend = TA.exercises.pending(state, today).filter((e) => e.kind !== 'mock');
    const cal = TA.exercises.calibration(state);
    const sessionsById = new Map(state.sessions.map((s) => [s.id, s]));
    return html`
      <div class="grid-12" style="margin-bottom:28px">
        <section class="span-7 card">
          <div class="card__head"><h2 class="card__title">Độ chính xác theo Part</h2><span class="card__hint">90 ngày</span></div>
          ${V.partBars(parts)}
        </section>
        <section class="span-5 card stack">
          <div class="stat-row">
            <div class="stat"><span class="stat__label">Đúng trung bình 30 ngày</span><span class="stat__value">${acc30 == null ? '—' : U.fmtPct(acc30)}</span><span class="stat__delta">${last30.length} bài</span></div>
            <div class="stat"><span class="stat__label">Chưa làm</span><span class="stat__value">${pend.length}</span>${pend.some((e) => e.overdue) ? html`<span class="stat__delta down">${pend.filter((e) => e.overdue).length} quá hạn</span>` : ''}</div>
          </div>
          ${cal ? V.callout(cal.bias > 3
            ? html`Dự đoán của bạn <strong>cao hơn thực tế ${U.fmtNum(cal.bias)} điểm %</strong> (trung bình ${cal.n} bài). Hãy tự kiểm tra thay vì dựa vào cảm giác “đã hiểu”.`
            : cal.bias < -3 ? html`Dự đoán của bạn <strong>thấp hơn thực tế ${U.fmtNum(-cal.bias)} điểm %</strong>. Bạn làm tốt hơn bạn nghĩ.`
            : html`Dự đoán của bạn khá sát thực tế (lệch ${U.fmtNum(cal.bias)} điểm %). Bạn tự đánh giá tốt.`, { icon: 'target', tone: cal.bias > 3 ? 'warn' : '' })
            : V.callout('Ghi “dự đoán % đúng” trước khi làm bài để xem bạn tự đánh giá sát đến đâu.', { icon: 'target', tone: 'quiet' })}
        </section>
      </div>

      <div class="toolbar">
        <div class="segmented" role="group" aria-label="Trạng thái">
          ${[['', 'Tất cả'], ['todo', 'Chưa làm'], ['done', 'Đã làm']].map(([id, lb]) => html`<button type="button" data-status="${id}" aria-pressed="${status === id}">${lb}</button>`)}
        </div>
        <label class="sr-only" for="f-scope">Phạm vi</label>
        <select id="f-scope" class="input input--sm" style="width:auto" data-filter="scope"><option value="">Mọi phạm vi</option>${T.SCOPES.map((s) => html`<option value="${s.id}"${attr('selected', scope === s.id)}>${s.label}</option>`)}</select>
        <label class="sr-only" for="f-kind">Loại</label>
        <select id="f-kind" class="input input--sm" style="width:auto" data-filter="kind"><option value="">Mọi loại</option>${T.EXERCISE_KINDS.filter((k) => k.id !== 'mock').map((k) => html`<option value="${k.id}"${attr('selected', kind === k.id)}>${k.label}</option>`)}</select>
        <span class="small muted">${list.length} bài</span>
        <span class="spacer"></span>
        <button type="button" class="btn btn--sm btn--primary" data-action="new">${TA.icon('plus')}Ghi bài tập</button>
      </div>

      ${!all.length ? V.empty({ icon: 'clipboard', title: 'Chưa có bài tập nào', text: 'Ghi bài tập về nhà hoặc bài luyện trên lớp. Buổi học không bắt buộc: ngày mặc định là hôm nay.', actions: html`<button class="btn btn--primary" data-action="new">${TA.icon('plus')}Ghi bài tập</button>` })
        : !list.length ? V.empty({ icon: 'search', title: 'Không có bài phù hợp bộ lọc' })
        : html`<div class="card" style="padding-top:8px;padding-bottom:8px"><div class="table-wrap"><table class="table table--cards">
          <thead><tr><th>Ngày</th><th>Bài</th><th>Phạm vi</th><th class="r">Kết quả</th><th class="r">Dự đoán</th><th class="r">Thời gian</th><th>Trạng thái</th><th><span class="sr-only">Thao tác</span></th></tr></thead>
          <tbody>${list.map((e) => {
            const s = e.sessionId ? sessionsById.get(e.sessionId) : null;
            const acc = TA.exercises.accuracy(e);
            return html`<tr data-action="edit" data-id="${e.id}">
              <td class="nowrap">${U.fmtDate(e.date, 'dow-short')}</td>
              <td class="td-main"><button type="button" class="link-btn" id="ex-${e.id}" style="color:inherit;font-size:inherit;text-align:left">${e.title}</button><div class="xs muted">${e.origin === 'tro-ly' ? html`${V.originChip(e)} ` : ''}${T.kind(e.kind)?.label || ''}${s ? ` · ${TA.sessions.label(state, s)}` : ''}${TA.exercises.mistakeCount(e) ? ` · ${TA.exercises.mistakeCount(e)} lỗi` : ''}</div></td>
              <td>${V.scopeChip(e.scope)}</td>
              <td class="r nowrap" data-label="Kết quả"${attr('data-empty', e.status !== 'done')}>${V.scoreText(e)}</td>
              <td class="r nowrap" data-label="Dự đoán"${attr('data-empty', e.predicted == null)}>${e.predicted != null ? html`<span class="${acc != null && e.predicted - acc > 10 ? '' : 'muted'}">${e.predicted}%</span>` : html`<span class="muted">—</span>`}</td>
              <td class="r nowrap muted" data-label="Thời gian"${attr('data-empty', !e.minutes)}>${e.minutes ? `${e.minutes}′` : '—'}</td>
              <td>${V.exerciseStatus(e, today)}</td>
              <td class="r td-act">${(e.questions || []).length ? actions(e) : ''}</td>
            </tr>`;
          })}</tbody></table></div></div>`}`;
  }

  // ---------- Tab Sách ----------

  let booksAsked = false; // đã thử nạp danh mục sách một lần (TA.visualDict.ensure): lần vẽ sau không chờ nữa

  function booksTab() {
    const VD = TA.visualDict;
    const has = !!(VD && VD.isLoaded());
    const importBtn = html`<button type="button" class="btn${has ? '' : ' btn--primary'}" data-add="zip">${TA.icon('upload')}Nhập gói sách .zip</button>`;
    const offNote = server() ? '' : html`<p class="small muted" style="margin:8px 0 0">${OFFLINE} để nhập gói (không dùng được khi mở thẳng index.html).</p>`;
    if (VD && !has && !VD.isUnavailable() && !booksAsked) return html`<p class="small muted" data-books-loading>Đang tìm sách trên máy này…</p>`;
    if (!has) {
      return V.empty({ icon: 'book', title: 'Chưa có sách trên máy này', text: 'Sách (4800 Visual TOEIC Words, The Oxford Picture Dictionary) lấy từ bản sách của chính bạn và chỉ nằm trên máy này. Đưa sách sang bằng gói .zip tạo trên máy đã dựng sách.',
        actions: html`${importBtn}${offNote}` });
    }
    const cat = VD.current();
    const sum = VD.summary(cat);
    const stages = VD.stages(cat);
    return html`<div class="exam-cards">${VD.books(cat).map((b) => {
      const n = stages.filter((st) => VD.bookOf(st, cat).id === b.id).length;
      return html`<article class="card exam-card">
        <div class="exam-card__head"><h3 class="exam-card__title"><a href="#/visual-dict">${b.fullTitle}</a></h3></div>
        <p class="small muted exam-card__meta">${n} ${b.id === '4800' ? 'Stage' : 'phần'}</p>
        <div class="exam-card__actions"><a class="btn btn--primary btn--sm" href="#/visual-dict">${TA.icon('book')}Mở sách</a></div>
      </article>`;
    })}</div>
    ${sum ? html`<p class="small muted" style="margin-top:16px">Tất cả sách: ${sum.wordsCount} từ, ${sum.totalPages} trang. Có bản sách mới thì nhập gói để thay; bản cũ được giữ lại trên máy.</p>` : ''}
    <div style="margin-top:8px">${importBtn}${offNote}</div>`;
  }

  // ---------- Trang ----------

  function tabOf(q) {
    if (TABS.some((t) => t.id === q.tab)) return q.tab;
    return q.status || q.scope || q.kind ? 'bai' : 'de'; // liên kết cũ #/practice?status=todo… là danh sách bài tập
  }

  function render(ctx) {
    const state = ctx.state;
    const q = ctx.query || {};
    const tab = tabOf(q);
    const count = {
      de: exams(state).length,
      bai: state.exercises.filter((e) => e.kind !== 'mock').length,
      sach: TA.visualDict && TA.visualDict.isLoaded() ? TA.visualDict.books().length : 0,
    };
    return html`
      <header class="page-head">
        <div class="page-head__text">
          <h1 class="page-title">Đề & sách</h1>
          <p class="page-lede">Đề thi, bài tập của buổi học và sách của bạn ở một chỗ. Câu sai tự vào Sổ lỗi sai.</p>
        </div>
        <div class="page-actions">
          <span class="small muted" data-exam-import-status hidden></span>
          ${addMenu()}
        </div>
      </header>

      <nav class="tabs" aria-label="Đề thi, bài tập, sách">
        ${TABS.map((t) => html`<a class="tab" href="#/de-sach?tab=${t.id}"${t.id === tab ? raw(' aria-current="page"') : ''}>${TA.icon(t.icon)}${t.label}${count[t.id] ? html`<span class="tab__count">${count[t.id]}</span>` : ''}</a>`)}
      </nav>

      <div data-de-tab="${tab}">${tab === 'de' ? examsTab(state) : tab === 'bai' ? homeworkTab(state, q) : booksTab()}</div>`;
  }

  /** Máy chủ đóng gói buổi đề ra tệp tạm, trả địa chỉ tải; trình duyệt tải tệp .zip như mọi tệp khác. */
  async function downloadPack(sessionId) {
    const r = await fetch('/api/exam-pack/export', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' }, body: JSON.stringify({ session: sessionId }),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || !j.url) throw new Error((j && j.error) || (r.status === 401 ? 'Máy chủ Nhịp vừa khởi động lại: hãy tải lại trang (F5).' : `Lỗi máy chủ (HTTP ${r.status})`));
    const a = document.createElement('a');
    a.href = j.url;
    a.download = j.name;
    a.click();
    return j;
  }

  function exportPanel(ex) {
    if (!server()) { explainOffline('Xuất gói đề'); return; }
    const sid = String(ex.contentKey || '').split(':')[1] || '';
    TA.ui.panel({
      title: 'Xuất gói đề',
      body: html`<div class="stack">
        <p class="small" style="margin:0">Gói đề là một tệp .zip mang đề “${ex.title}” cùng tệp nghe, ảnh, đề in PDF của nó sang máy khác có cài Nhịp. Lần thi và điểm của bạn không nằm trong gói.</p>
        <p class="small muted" style="margin:0">Ở máy kia: Đề & sách → Thêm → Nhập gói .zip. Đề có bản quyền: chỉ chép qua USB hoặc ổ của bạn, đừng đăng lên mạng.</p>
        <p class="small" style="margin:0" role="status" data-pack-status hidden></p>
      </div>`,
      foot: html`<span class="spacer"></span><button type="button" class="btn btn--ghost" data-close>Đóng</button><button type="button" class="btn btn--primary" data-pack-go data-autofocus>${TA.icon('download')}Tải gói .zip</button>`,
      onMount(el) {
        const btn = el.querySelector('[data-pack-go]');
        const status = el.querySelector('[data-pack-status]');
        const tell = (t) => { status.hidden = false; status.textContent = t; };
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          tell('Đang đóng gói…');
          try {
            const r = await downloadPack(sid);
            const left = Array.isArray(r.skipped) && r.skipped.length ? ` Không mang theo tệp tham khảo: ${r.skipped.join(', ')}.` : '';
            tell(`Đã tạo ${r.name} (${U.fmtBytes(r.bytes)}). Trình duyệt đang tải về thư mục Tải xuống.${left}`);
          } catch (e) {
            tell(`Không tạo được gói. ${e.message}`);
          } finally {
            btn.disabled = false;
          }
        });
      },
    });
  }

  async function removeExam(id) {
    const ex = TA.exercises.get(TA.store.get(), id);
    if (!ex) return;
    const ok = await TA.ui.confirm({ title: `Xoá “${ex.title}”?`, message: 'Các lần thi, điểm và lỗi sai của đề này cũng bị xoá khỏi sổ. Tệp nghe, ảnh của đề trên máy vẫn giữ nguyên.', confirmLabel: 'Xoá', danger: true });
    if (!ok) return;
    TA.store.update((s) => {
      if (ex.contentKey) TA.content.ignore(s, ex.contentKey);
      TA.exercises.remove(s, ex.id);
    });
    TA.ui.toast('Đã xoá đề');
  }

  function mount(root, ctx) {
    if (TA.viz) TA.viz.bindTips(root);
    ctx.on('click', '[data-status]', (e, b) => ctx.setQuery({ status: b.dataset.status }));
    ctx.on('click', '[data-de-sample]', () => {
      let id = '';
      TA.store.update((st) => { id = TA.sampleExam.add(st).id; });
      ctx.navigate(`/exam/${id}`);
    });
    ctx.on('change', '[data-filter]', (e, el) => ctx.setQuery({ [el.dataset.filter]: el.value }));
    ctx.on('click', '[data-action="new"]', () => TA.forms.exercise());
    ctx.on('click', '[data-add]', (e, b) => runAdd(b.dataset.add));
    ctx.on('click', '[data-de-edit]', (e, b) => { const ex = TA.exercises.get(TA.store.get(), b.dataset.deEdit); if (ex) TA.forms.exercise({ ex }); });
    ctx.on('click', '[data-de-export]', (e, b) => { const ex = TA.exercises.get(TA.store.get(), b.dataset.deExport); if (ex) exportPanel(ex); });
    ctx.on('click', '[data-de-delete]', (e, b) => removeExam(b.dataset.deDelete));
    // Nút tên bài trong hàng cho phép mở bằng bàn phím; cú click của nút nổi lên tới hàng này
    ctx.on('click', 'tr[data-action="edit"]', (e, tr) => {
      if (e.target.closest('[data-stop]')) return;
      const ex = TA.exercises.get(ctx.state, tr.dataset.id);
      if (ex) TA.forms.exercise({ ex });
    });
    // Tab Sách: danh mục sách nạp lười (TA.visualDict.ensure); nạp xong thì vẽ lại nếu vẫn đang chờ ở tab này
    if (root && typeof root.querySelector === 'function' && root.querySelector('[data-books-loading]') && TA.visualDict) {
      let alive = true;
      booksAsked = true;
      ctx.cleanup(() => { alive = false; });
      TA.visualDict.ensure().then(() => { if (alive) ctx.rerender(); });
    }
  }

  const page = { title: 'Đề & sách', render, mount };
  TA.registry.page({
    id: 'practice', path: '/de-sach', ...page,
    nav: {
      section: 'luyen', label: 'Đề & sách', icon: 'clipboard', order: 40, keywords: 'bai tap de thi sach practice',
      also: ['quiz', 'exam', 'mock-new'],
    },
  });
  // Đường cũ #/practice (liên kết đã lưu, gợi ý của trang chủ): cùng trang, không có mục điều hướng riêng
  TA.registry.page({ id: 'practice-cu', path: '/practice', aliasOf: 'practice', ...page });

  TA.deSach = { packKind, zipNames, examPackError, importExamFile, pickZip, runAdd, ADD, tabOf };
})(window.TA);
