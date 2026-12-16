/**
 * Trang "Tạo đề thi thử" (#/mock/new, docs/luu-tru/ke-hoach-v3.md §C2): người học tự dựng một đề TOEIC đầy đủ cho phòng thi (#/exam), không cần
 * trợ lý. Bốn bước: 1 Thông tin (tên, ngày, nguồn, phần thi) · 2 Chọn tệp (kéo thả MP3 một hoặc nhiều, PDF đề in, ảnh) · 3 Đáp án
 * (dán khoá, xem lưới câu) · 4 Tạo đề → POST /api/mock (tools/lib/mock.mjs createMock: cùng lõi với `node tools/content.mjs mock new`).
 *
 * Phần thi: Cả đề, Chỉ Listening, Chỉ Reading, hoặc Mini test (100 câu, khoảng 60 phút); đề có cấu trúc riêng thì ghi dải câu (số câu của đề
 * gốc 200 câu, TA.exam.parseCau: một mã với `mock new --cau`) và số phút phần Reading.
 * Bảng đề tự soạn (CSV, XLSX theo mẫu docs/mau/de-thi.csv, Aiken, GIFT) thả ở bước 2 như các tệp khác: gửi vào hộp thư rồi POST /api/mock với
 * role "table" (máy chủ gọi importMock, cùng lõi với `mock import`); số câu, Part, đáp án, chữ đề theo bảng, nên phần thi và dải câu ở bước 1
 * không dùng. Máy chủ đọc thử (dryRun) ngay khi bảng gửi xong: số câu đọc được hoặc từng lỗi hiện dưới danh sách tệp.
 * Chỉ làm được khi mở bằng Nhip.cmd (máy chủ cục bộ ghi tệp, đóng gói đề); mở bằng index.html (file://) thì hiện thẻ giải thích và
 * dòng lệnh tương đương. Tệp gửi vào content/_inbox/<ngày>/ bằng TA.upload (tiến độ, huỷ, tệp lớn chia khúc) rồi API nhận theo
 * đường dẫn; `name` là tên gốc của người học (hộp thư thêm -2 khi trùng tên, mà tên quyết định cách xếp tệp nghe).
 * Xếp tệp nghe, ảnh theo tên bằng TA.exam.arrangeAudio / arrangeImages (cùng mã với máy chủ: bảng ở bước 2 là đúng thứ sẽ tạo);
 * xem trước ở bước 3, 4 là dryRun của chính API đó (một bộ đọc khoá duy nhất, ở máy chủ).
 */
(function (TA) {
  'use strict';

  const { html, raw, attr } = TA.h;
  const U = TA.util;
  const V = TA.views;
  const X = TA.exam;
  const server = () => TA.storage.mode === 'server';

  // Một danh sách cho cả thanh bước và tiêu đề thẻ ("2. Chọn tệp"): hai nơi luôn khớp nhau
  const STEPS = ['Thông tin', 'Chọn tệp', 'Đáp án', 'Tạo đề'];
  const SCOPES = [
    { id: 'full', label: 'Cả đề', hint: '200 câu: Listening câu 1–100, Reading câu 101–200' },
    { id: 'L', label: 'Chỉ Listening', hint: '100 câu nghe (câu 1–100)' },
    { id: 'R', label: 'Chỉ Reading', hint: '100 câu đọc (câu 101–200), không có tệp nghe' },
    { id: 'mini', label: 'Mini test (100 câu, khoảng 60 phút)', hint: '100 câu: Listening 50 (Part 1 câu 1–4, Part 2 câu 7–19, Part 3 câu 32–49, Part 4 câu 71–85), Reading 50 (Part 5 câu 101–115, Part 6 câu 131–138, Part 7 câu 147–173), phần Reading 35 phút. Đây là mẫu mặc định: đổi dải câu và số phút ở mục “Cấu trúc riêng” bên dưới.' },
  ];
  const STATUS = { cho: 'Chờ gửi', dang: 'Đang gửi', xong: 'Đã gửi', loi: 'Không gửi được', huy: 'Đã huỷ' };
  const KIND = { audio: { label: 'Nghe', icon: 'headphones' }, pdf: { label: 'Đề in', icon: 'file' }, image: { label: 'Ảnh', icon: 'image' }, table: { label: 'Bảng đề', icon: 'grid' } };
  // txt, md, csv: khoá đáp án hoặc bảng đề (đọc nội dung mới biết: looksLikeTable); xlsx, tsv, gift: bảng đề
  const EXT = { audio: /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i, pdf: /\.pdf$/i, image: /\.(png|jpe?g|webp|gif)$/i, text: /\.(txt|md|csv)$/i, table: /\.(xlsx|tsv|gift)$/i };
  const roleOf = (name) => Object.keys(EXT).find((k) => EXT[k].test(String(name))) || '';
  const FORMAT = { 'bang-tinh': 'bảng theo mẫu cột', aiken: 'Aiken', gift: 'GIFT' };
  const TABLE_MAX = 8 * 1024 * 1024; // như TABLE_MAX_BYTES của tools/lib/mock.mjs: đề 200 câu chỉ vài chục KB
  // Tên cột của bảng đề theo mẫu (như COLUMN_ALIASES của tools/lib/mock-parse.mjs; test canh hai bên khớp nhau), chỉ để đoán tệp chữ là bảng hay khoá
  const TABLE_COLS = {
    no: ['no', 'so', 'socau', 'stt', 'cau', 'question', 'questionno', 'number', 'q'],
    other: ['part', 'phan', 'answer', 'ans', 'dapan', 'key', 'correct', 'start', 'batdau', 'moc', 'cue', 'giaybatdau', 'end', 'ketthuc', 'giayketthuc', 'prompt', 'de', 'cauhoi', 'questiontext',
      'text', 'stem', 'noidung', 'a', 'optiona', 'luachona', 'b', 'optionb', 'luachonb', 'c', 'optionc', 'luachonc', 'd', 'optiond', 'luachond', 'explain', 'explanation', 'giaithich', 'loigiai',
      'transcript', 'loithoai', 'script', 'passage', 'doanvan', 'baidoc', 'audio', 'amthanh', 'image', 'anh', 'hinh'],
  };
  const LAYOUT = {
    none: 'Chưa có tệp nghe: bạn nghe đĩa, băng của mình rồi bấm Next trên phòng thi.',
    single: 'Một tệp nghe: cả phần Listening phát liền mạch.',
    tapes: 'Băng theo Part: phát nối tiếp từng Part.',
    clips: 'Tệp theo câu, đoạn: phát lần lượt, nghỉ 5–8 giây như băng thật.',
  };
  const EXAMPLE_IMPORT = 'node tools/content.mjs mock import content/_inbox/2026-10-12/de-thi.xlsx --date 2026-10-12 --title "Đề tự soạn"';
  const EXAMPLE = 'node tools/content.mjs mock new --date 2026-10-12 --title "ETS 2024 Test 1" --audio content/_inbox/2026-10-12/part1.mp3 content/_inbox/2026-10-12/part2.mp3 content/_inbox/2026-10-12/part3.mp3 content/_inbox/2026-10-12/part4.mp3 --pdf content/_inbox/2026-10-12/de-thi.pdf --key content/_inbox/2026-10-12/khoa.txt';

  const fresh = () => ({
    step: 1, title: '', date: '', source: '', scope: 'full', cau: '', docPhut: '', customOpen: false, files: [], key: '', errors: {},
    preview: null, previewing: false, creating: false, result: null, error: '', into: '',
  });
  let W = fresh();
  let live = null;     // { root, ctx } của lần vẽ đang hiện; null khi rời trang (việc gửi tệp vẫn chạy tiếp)
  let running = false; // đang gửi tệp
  let seq = 0;         // số thứ tự yêu cầu xem trước: chỉ nhận kết quả của yêu cầu mới nhất
  let timer = null;

  // Đang gửi tệp mà đóng tab hay tải lại trang: trình duyệt hỏi lại trước
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('beforeunload', (e) => { if (running) { e.preventDefault(); e.returnValue = ''; } });
  }

  const scopeOf = () => SCOPES.find((s) => s.id === W.scope) || SCOPES[0];
  const usable = (f) => f.status !== 'huy' && f.status !== 'loi';
  const hasTable = () => W.files.some((f) => f.role === 'table' && usable(f));
  const busy = () => W.files.some((f) => f.status === 'cho' || f.status === 'dang');
  const sent = () => W.files.filter((f) => f.status === 'xong');
  const pctOf = (f) => (f.size ? Math.min(100, (f.loaded / f.size) * 100) : 100);
  const jobText = (f) => `${KIND[f.role].label}${f.label ? ` · ${f.label}` : ''} · ${f.status === 'dang'
    ? `${Math.floor(pctOf(f))}% · ${U.fmtBytes(f.loaded)} / ${U.fmtBytes(f.size)}` : `${STATUS[f.status]} · ${U.fmtBytes(f.size)}`}`;
  const sessionName = (id) => {
    const s = (TA.store.get().sessions || []).find((x) => x.contentId === id);
    return s ? `${U.fmtDate(s.date, 'short')} · ${s.title}` : id;
  };

  // ---------- Hình dạng đề: số câu nghe, đọc (dải câu tự chọn thay phần thi; cùng mã với máy chủ) ----------
  /** { listening, reading, total, custom, parts } của đề đang chọn; null khi dải câu đang gõ chưa hợp lệ. */
  function shape() {
    if (hasTable()) return null; // bảng đề quyết định số câu: máy chủ đọc rồi mới biết
    const cau = W.cau.trim();
    if (!cau && W.scope !== 'mini') {
      const l = W.scope === 'R' ? 0 : 100, r = W.scope === 'L' ? 0 : 100;
      return { listening: l, reading: r, total: l + r, custom: false, parts: null };
    }
    const p = X.parseCau(cau || X.MINI.cau);
    return p.ok ? { listening: p.listening, reading: p.reading, total: p.nos.length, custom: !!cau, parts: p.parts } : null;
  }
  /** Dòng ghi chú dưới ô dải câu: lỗi cú pháp, hoặc "100 câu: Listening 50 (Part 1: 4, …), Reading 50 (…)". */
  function cauNote() {
    const cau = W.cau.trim();
    if (!cau || W.errors.cau) return ''; // đã có lỗi dưới ô (sau khi bấm Tiếp tục): không nói hai lần; gõ lại thì lỗi bỏ và ghi chú hiện
    const p = X.parseCau(cau);
    if (!p.ok) return `Chưa đúng: ${p.error}`;
    const part = (ids) => ids.filter((id) => p.parts[id]).map((id) => `Part ${id}: ${p.parts[id]}`).join(', ');
    const hint = p.renumbered ? ' Lưu ý: các câu 1 đến N liền nhau đều thuộc Part 1–4 (phần nghe) theo số của đề gốc. Nếu đề của bạn đánh số lại từ 1 và có cả phần đọc thì Nhịp không đoán được Part: hãy ghi số câu của đề gốc (phần đọc bắt đầu ở câu 101).' : '';
    return `${p.nos.length} câu: Listening ${p.listening} (${part(['1', '2', '3', '4']) || '–'}), Reading ${p.reading} (${part(['5', '6', '7']) || '–'}).${hint}`;
  }
  /** Tệp chữ là bảng đề (CSV, TSV theo mẫu cột; Aiken; GIFT) hay khoá đáp án? Đoán thô theo nội dung; máy chủ đọc kỹ và báo lỗi nếu đoán sai. */
  function looksLikeTable(text) {
    const s = String(text).replace(/^\uFEFF/, '');
    if (/^\s*ANSWER\s*:/im.test(s) || /\{[^{}]*[=~][^{}]*\}/.test(s)) return true; // Aiken, GIFT
    const head = s.split(/\r?\n/).find((l) => l.trim()) || '';
    const cols = head.split(/[,;\t]/).map((c) => U.fold(c).replace(/[^a-z0-9]/g, ''));
    return cols.some((c) => TABLE_COLS.no.includes(c)) && cols.some((c) => TABLE_COLS.other.includes(c));
  }
  const minutesOk = (v) => /^\d{1,3}$/.test(v) && Number(v) >= 1 && Number(v) <= 180;

  // ---------- Xếp tệp theo tên (cùng mã với máy chủ) ----------
  /** Nhãn của từng tệp (băng Part 1, câu 7, ảnh câu 3…), kiểu xếp, và các vấn đề phải sửa trước khi tạo. */
  function arrangement() {
    const aud = W.files.filter((f) => f.role === 'audio' && usable(f));
    const img = W.files.filter((f) => f.role === 'image' && usable(f));
    const pdf = W.files.filter((f) => f.role === 'pdf' && usable(f));
    const A = X.arrangeAudio(aud.map((f) => ({ name: f.name })));
    const I = X.arrangeImages(img.map((f) => ({ name: f.name })));
    const labels = new Map();
    const problems = [];
    aud.forEach((f, k) => labels.set(f.id, A.items[k] ? A.items[k].label : ''));
    if (A.layout === 'error') problems.push(...A.errors);
    const sh = shape();
    if (sh && !sh.listening && aud.length) {
      problems.push(W.scope === 'R' && !sh.custom ? 'Phần Reading không có câu nghe: bỏ các tệp nghe, hoặc đổi phần thi ở bước 1.' : 'Đề này không có câu nghe (chỉ Part 5–7): bỏ các tệp nghe, hoặc đổi phần thi, dải câu ở bước 1.');
    }
    if (pdf.length > 1) problems.push(`Chỉ một PDF đề in (đang có ${pdf.length}).`);
    pdf.forEach((f) => labels.set(f.id, 'đề in, hiện bên trái phòng thi'));
    const tbl = W.files.filter((f) => f.role === 'table' && usable(f));
    if (tbl.length > 1) problems.push(`Chỉ một bảng đề (đang có ${tbl.length}).`);
    tbl.forEach((f) => labels.set(f.id, 'số câu, Part, đáp án, chữ đề lấy từ bảng'));
    const loose = [];
    img.forEach((f, k) => { const it = I.items[k]; if (it && it.kind) labels.set(f.id, it.label); else loose.push(f); });
    if (loose.length === 1 && img.length === 1 && !pdf.length) labels.set(loose[0].id, 'ảnh trang đề in');
    else if (loose.length) {
      loose.forEach((f) => labels.set(f.id, 'không gắn với câu nào'));
      problems.push(`Ảnh không gắn với câu nào: ${loose.map((f) => `"${f.name}"`).join(', ')}. Đặt tên theo số câu (1.jpg, q3.png, part1-05.png, p3-32-34.png); một ảnh duy nhất không có số, khi chưa có PDF, là ảnh trang đề in.`);
    }
    return { layout: A.layout, labels, problems, audioCount: aud.length };
  }

  // ---------- Máy chủ ----------
  // Dải câu tự chọn thay phần thi (full, L, R); mẫu mini kèm dải câu thì dải câu thay dải của mẫu (máy chủ từ chối "--parts L" kèm --cau).
  // Có bảng đề thì số câu theo bảng: không gửi parts, cau (máy chủ từ chối cả hai khi có bảng)
  const payload = ({ dryRun = false } = {}) => {
    const table = sent().some((f) => f.role === 'table');
    return {
      date: W.date, title: W.title.trim(), source: W.source.trim() || undefined,
      parts: table ? undefined : W.cau.trim() ? (W.scope === 'mini' ? 'mini' : undefined) : W.scope, cau: table ? undefined : W.cau.trim() || undefined,
      docPhut: W.docPhut.trim() ? Number(W.docPhut.trim()) : undefined, key: W.key,
      sessionId: W.into || undefined, dryRun: dryRun || undefined,
      files: sent().map((f) => ({ path: f.path, role: f.role, name: f.name })),
    };
  };

  async function post(body) {
    let r;
    try {
      r = await fetch('/api/mock', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' }, body: JSON.stringify(body) });
    } catch { return { ok: false, status: 0, error: 'Mất kết nối với máy chủ Nhịp (Nhịp đã tắt? Bấm biểu tượng Nhịp TOEIC để mở lại)' }; }
    let j = null;
    try { j = await r.json(); } catch { /* không phải JSON */ }
    const error = r.status === 401 ? 'Máy chủ Nhịp vừa khởi động lại: hãy tải lại trang (F5).' : (j && j.error) || (r.ok ? '' : `HTTP ${r.status}`);
    return { ...(j || {}), ok: r.ok && !!(j && j.ok), status: r.status, error };
  }

  /** Xem trước (dryRun) khi đủ thông tin: lưới đáp án, cảnh báo, xung đột ngày. Kết quả cũ hơn yêu cầu mới nhất thì bỏ. */
  async function preview({ force = false } = {}) {
    if (!server() || W.creating) return;
    clearTimeout(timer);
    const body = payload({ dryRun: true });
    const stamp = JSON.stringify(body);
    if (!force && W.preview && W.preview.stamp === stamp) return;
    const mine = ++seq;
    W.previewing = true;
    if (live && W.step === 4) live.ctx.rerender(); else repaintPreview();
    const r = await post(body);
    if (mine !== seq) return;
    W.previewing = false;
    W.preview = r.ok ? { stamp, data: r } : { stamp, error: r.error };
    if (live && W.step === 4) live.ctx.rerender(); else repaintPreview();
  }
  const schedulePreview = () => { clearTimeout(timer); timer = setTimeout(() => preview(), 600); };

  async function create() {
    if (W.creating) return;
    W.creating = true;
    W.error = '';
    if (live) live.ctx.rerender();
    const r = await post(payload());
    W.creating = false;
    if (!r.ok) {
      W.error = r.error || 'Không tạo được đề.';
      W.preview = null;
      if (live) live.ctx.rerender();
      if (r.code === 'EXISTS') preview({ force: true });
      return;
    }
    W.result = r;
    if (live) live.ctx.rerender();
    // Máy chủ đã build: nạp ngay thay vì chờ tín hiệu SSE; đề xuất hiện trong ứng dụng sau khi đồng bộ
    TA.bus.emit('content:changed', { via: 'mock-new' });
    waitForExercise(r);
  }

  function waitForExercise(r) {
    const key = `e:${r.sessionId}:${r.exerciseId}`;
    let tries = 0;
    const tick = () => {
      if (W.result !== r) return;
      if ((TA.store.get().exercises || []).some((e) => e.contentKey === key)) { if (live) live.ctx.rerender(); return; }
      if (++tries < 60) setTimeout(tick, 300);
    };
    setTimeout(tick, 300);
  }

  // ---------- Gửi tệp vào hộp thư ----------
  function repaintFiles() {
    if (!live) return;
    const box = live.root.querySelector('[data-jobs]');
    if (box) box.innerHTML = String(jobsView());
    const nav = live.root.querySelector('[data-nav2]');
    if (nav) nav.innerHTML = String(nav2());
    const tb = live.root.querySelector('[data-table-box]');
    if (tb) tb.innerHTML = String(tableBox());
  }
  function repaintPreview() {
    const box = live && live.root.querySelector('[data-preview-box]');
    if (box) box.innerHTML = String(previewBlock(W.step === 3));
    const tb = live && live.root.querySelector('[data-table-box]');
    if (tb) tb.innerHTML = String(tableBox());
  }
  function paint(f) {
    const row = live && live.root.querySelector(`[data-job="${f.id}"]`);
    if (!row) return;
    const bar = row.querySelector('.meter');
    if (bar) {
      bar.setAttribute('aria-valuenow', String(f.loaded));
      // Thanh .meter vẽ bằng --pct (scaleX 0–1), không phải width
      if (bar.firstElementChild) bar.firstElementChild.style.setProperty('--pct', (pctOf(f) / 100).toFixed(4));
    }
    const t = row.querySelector('[data-job-text]');
    if (t) t.textContent = jobText(f);
  }

  /** Gửi lần lượt các tệp đang chờ. */
  async function pump() {
    if (running) return;
    running = true;
    for (let f = W.files.find((x) => x.status === 'cho'); f; f = W.files.find((x) => x.status === 'cho')) {
      f.status = 'dang';
      f.ctrl = new AbortController();
      repaintFiles();
      try {
        const r = await TA.upload.send(f.file, {
          target: 'inbox', date: f.date, note: f.note, signal: f.ctrl.signal, onProgress: (n) => { f.loaded = n; paint(f); },
          onResume: (n, total) => TA.ui.toast(`Tiếp tục gửi "${f.name}" từ ${Math.floor((n / total) * 100)}%: phần đã gửi lần trước được giữ lại`, { type: 'info', timeout: 6000 }),
        });
        f.path = r && r.file ? r.file : '';
        f.status = f.path ? 'xong' : 'loi';
        if (!f.path) f.error = 'Máy chủ không trả đường dẫn của tệp.';
        f.loaded = f.size;
      } catch (err) {
        if (err && err.name === 'AbortError') f.status = 'huy';
        else {
          f.status = 'loi';
          f.error = err.message;
          TA.ui.toast(`Không gửi được "${f.name}": ${err.message}`, { type: 'error', timeout: 7000 });
        }
      }
      f.file = null;
      f.ctrl = null;
      repaintFiles();
    }
    running = false;
    W.preview = null; // tệp đổi: xem trước cũ không còn đúng
    repaintFiles();
    // Bảng đề vừa gửi xong: máy chủ đọc thử ngay, số câu đọc được hoặc từng lỗi hiện dưới danh sách tệp (không đợi tới bước 3)
    if (hasTable() && sent().some((f) => f.role === 'table')) preview({ force: true });
  }

  async function addFiles(list) {
    if (!U.isISODate(W.date)) { TA.ui.toast('Chọn ngày ở bước 1 trước', { type: 'error' }); return; }
    for (const f of list) {
      let role = roleOf(f.name);
      let text = '';
      if (role === 'text') {
        // .txt, .md, .csv: bảng đề (theo mẫu cột, Aiken, GIFT) hoặc khoá đáp án: đọc nội dung mới biết
        if (f.size > TABLE_MAX) { TA.ui.toast(`"${f.name}" lớn hơn ${TA.upload.sizeText(TABLE_MAX)}: khoá đáp án và bảng đề chỉ vài chục KB`, { type: 'error' }); continue; }
        try { text = await U.readFileAsText(f); } catch { TA.ui.toast(`Không đọc được "${f.name}"`, { type: 'error' }); continue; }
        role = looksLikeTable(text) ? 'table' : 'key';
      }
      if (role === 'key') {
        W.key = W.key.trim() ? `${W.key.replace(/\s+$/, '')}\n${text}` : text;
        W.preview = null;
        TA.ui.toast(`Đã đọc khoá đáp án từ "${f.name}": kiểm tra ở bước 3`);
        continue;
      }
      if (!role) {
        TA.ui.toast(`"${f.name}": loại tệp này chưa dùng được ở đây. Đề DOCX hoặc PDF scan: gửi ở "Gửi tài liệu" rồi nhờ trợ lý (docs/agent/de-thi.md).`, { type: 'error', timeout: 9000 });
        continue;
      }
      if (W.files.some((x) => usable(x) && x.name === f.name && x.size === f.size)) { TA.ui.toast(`"${f.name}" đã có trong danh sách`); continue; }
      const limit = role === 'table' ? TABLE_MAX : TA.upload.limitFor(f.name, f.type);
      if (f.size > limit) { TA.ui.toast(`"${f.name}" lớn hơn ${TA.upload.sizeText(limit)}${role === 'table' ? ': bảng đề chỉ vài chục KB, có phải nhầm tệp không?' : ''}`, { type: 'error' }); continue; }
      W.files.push({ id: U.uid('mf'), file: f, name: f.name, size: f.size, role, loaded: 0, status: 'cho', error: '', path: '', date: W.date, note: `Đề thi thử "${W.title.trim()}"`.slice(0, 500), ctrl: null, label: '' });
    }
    W.preview = null;
    repaintFiles();
    pump();
  }

  // ---------- Giao diện ----------
  function stepBar() {
    return html`<ol class="mock-steps" aria-label="Các bước tạo đề">${STEPS.map((name, i) => {
      const n = i + 1;
      const cls = n === W.step ? ' is-current' : n < W.step ? ' is-done' : '';
      const inner = html`<span class="mock-step__n">${n < W.step ? TA.icon('check') : n}</span>${name}`;
      return html`<li>${n < W.step && !W.creating && !W.result
        ? html`<button type="button" class="mock-step${cls}" data-goto="${n}">${inner}</button>`
        : html`<span class="mock-step${cls}"${n === W.step ? html` aria-current="step"` : ''}>${inner}</span>`}</li>`;
    })}</ol>`;
  }

  function field(id, label, control, { hint = '', error = '', req = false } = {}) {
    return html`<div class="field${error ? ' is-invalid' : ''}">
      <label class="field__label" for="${id}">${label}${req ? html`<span class="req" aria-hidden="true">*</span>` : ''}</label>
      ${control}
      ${hint ? html`<span class="field__hint">${hint}</span>` : ''}
      ${error ? html`<span class="field__error" role="alert">${error}</span>` : ''}
    </div>`;
  }

  function infoView() {
    const e = W.errors;
    return html`<form class="stack" data-info-form novalidate>
      ${field('mk-title', 'Tên đề', html`<input class="input" id="mk-title" name="title" maxlength="120" value="${W.title}" placeholder="ETS 2024 Test 1" autocomplete="off" required data-autofocus${e.title ? raw(' aria-invalid="true"') : ''}>`,
        { hint: 'Hiện trên thẻ đề ở trang Đề & sách và trong phòng thi.', error: e.title, req: true })}
      ${field('mk-date', 'Ngày', html`<input class="input" type="date" id="mk-date" name="date" value="${W.date}" required${e.date ? raw(' aria-invalid="true"') : ''}>`,
        { hint: 'Mặc định là hôm nay. Đề không cần buổi học: Nhịp chỉ dùng ngày này để cất đề, bạn mở đề ở trang Đề & sách.', error: e.date, req: true })}
      ${field('mk-source', 'Nguồn (tuỳ chọn)', html`<input class="input" id="mk-source" name="source" maxlength="200" value="${W.source}" placeholder="ETS 2024, sách của tôi" autocomplete="off">`)}
      <div class="field">
        <span class="field__label" id="mk-scope-label">Phần thi</span>
        <div class="segmented" role="group" aria-labelledby="mk-scope-label">${SCOPES.map((s) => html`<button type="button" data-scope="${s.id}" aria-pressed="${W.scope === s.id}">${s.label}</button>`)}</div>
        <span class="field__hint">${hasTable() ? 'Bảng đề ở bước 2 quyết định số câu và Part: phần thi và dải câu ở đây không dùng.' : W.cau.trim() ? 'Dải câu ở mục “Cấu trúc riêng” bên dưới thay cho phần thi này.' : scopeOf().hint}</span>
      </div>
      <details class="mock-help" data-custom${attr('open', W.customOpen || W.cau.trim() || W.docPhut.trim())}>
        <summary>Cấu trúc riêng: chọn dải câu, đổi số phút phần Reading (tuỳ chọn)</summary>
        <div class="stack">
          <p class="small muted">Mỗi trung tâm làm mini test một kiểu: ghi đúng những câu có trong đề của bạn. Số câu là <b>số của đề gốc 200 câu</b> vì Part suy từ số câu: Part 1 câu 1–6, Part 2 câu 7–31, Part 3 câu 32–70, Part 4 câu 71–100, Part 5 câu 101–130, Part 6 câu 131–146, Part 7 câu 147–200. Đề đánh số lại từ 1 thì không đoán được Part: ghi số của đề gốc, hoặc nhờ trợ lý nhập bảng đề có cột part (docs/agent/de-thi.md).</p>
          ${field('mk-cau', 'Dải câu (tuỳ chọn)', html`<input class="input" id="mk-cau" name="cau" maxlength="400" value="${W.cau}" placeholder="1-4,7-19,32-49,71-85,101-115,131-138,147-173" autocomplete="off" spellcheck="false"${e.cau ? raw(' aria-invalid="true"') : ''}>`,
            { hint: 'Ví dụ 1-4,7-19,101-115 (ngăn các dải bằng dấu phẩy). Để trống thì theo phần thi ở trên.', error: e.cau })}
          <p class="small" role="status" aria-live="polite" data-cau-note>${cauNote()}</p>
          ${field('mk-doc', 'Số phút phần Reading (tuỳ chọn)', html`<input class="input" type="number" id="mk-doc" name="docPhut" min="1" max="180" step="1" value="${W.docPhut}" placeholder="75" style="max-width:160px"${e.docPhut ? raw(' aria-invalid="true"') : ''}>`,
            { hint: 'Để trống: 75 phút cho 100 câu đọc, 35 phút cho Mini test, còn lại theo tỉ lệ số câu đọc (75 phút cho 100 câu).', error: e.docPhut })}
        </div>
      </details>
      <div class="row-wrap"><button type="submit" class="btn btn--primary">Tiếp tục: chọn tệp</button></div>
    </form>`;
  }

  function fileRow(f) {
    const done = f.status === 'xong' || f.status === 'loi';
    return html`
      <div class="resource" data-job="${f.id}" style="flex-wrap:wrap">${TA.icon(f.status === 'xong' ? 'check' : f.status === 'loi' ? 'alert' : KIND[f.role].icon)}
        <span class="resource__name">${f.name}<span class="xs muted" style="display:block" data-job-text>${jobText(f)}</span>${f.error ? html`<span class="xs muted" style="display:block;white-space:normal">${f.error}</span>` : ''}</span>
        <button type="button" class="btn btn--ghost btn--sm" data-drop-file="${f.id}" aria-label="${done ? 'Bỏ' : 'Huỷ'} ${f.name}">${TA.icon('x')}${done ? 'Bỏ' : 'Huỷ'}</button>
        ${f.status === 'cho' || f.status === 'dang' ? html`<div style="flex-basis:100%">${V.meter(f.loaded, f.size || 1, { thin: true, label: `Tiến độ gửi ${f.name}` })}</div>` : ''}
      </div>`;
  }

  function jobsView() {
    const arr = arrangement();
    for (const f of W.files) f.label = arr.labels.get(f.id) || '';
    const shown = W.files.filter((f) => f.status !== 'huy');
    return html`
      ${shown.length ? html`<div class="resource-list">${shown.map(fileRow)}</div>`
        : html`<p class="small muted">Chưa có tệp. Tệp không bắt buộc: chưa có tệp nghe thì bạn nghe băng riêng và bấm Next trên phòng thi; chưa có PDF thì bạn cầm sách.</p>`}
      ${arr.audioCount ? html`<p class="small">${LAYOUT[arr.layout] || ''}</p>` : ''}
      ${hasTable() ? V.callout('Bảng đề quyết định số câu, Part và đáp án: phần thi và dải câu ở bước 1 không dùng.', { icon: 'info' }) : ''}
      ${arr.problems.map((p) => V.callout(p, { icon: 'alert', tone: 'warn' }))}`;
  }

  function nav2() {
    const arr = arrangement();
    return html`<button type="button" class="btn" data-goto="1">Quay lại</button>
      <button type="button" class="btn btn--primary" data-goto="3"${attr('disabled', busy() || arr.problems.length > 0)}>Tiếp tục: đáp án</button>
      ${busy() ? html`<span class="xs muted" role="status">Đang gửi tệp…</span>` : arr.problems.length ? html`<span class="xs muted">Sửa tên tệp hoặc bỏ tệp thừa trước.</span>` : ''}`;
  }

  function filesView() {
    return html`<div class="stack">
      <label class="dropzone" data-drop>
        ${TA.icon('upload')}
        <span><b>Kéo thả tệp vào đây</b> hoặc bấm để chọn · MP3 nghe, PDF đề in, ảnh (PNG, JPG), bảng đề (.xlsx, .csv)</span>
        <input type="file" multiple class="sr-only" data-file-input accept=".mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac,.pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.md,.csv,.tsv,.xlsx,.gift">
      </label>
      <div class="stack" data-jobs>${jobsView()}</div>
      <div class="stack" data-table-box aria-live="polite">${tableBox()}</div>
      <details class="mock-help">
        <summary>Cách đặt tên tệp nghe và ảnh</summary>
        <ul class="small muted">${X.AUDIO_NAME_HELP.map((h) => html`<li>${h}</li>`)}
          <li>Ảnh: 1.jpg, q3.png, part1-05.png là ảnh của một câu; p3-32-34.png là ảnh của một đoạn; một ảnh duy nhất không có số là ảnh trang đề in.</li>
          <li>Tệp .txt chứa khoá đáp án: thả vào đây, nội dung được đọc vào bước 3 (không gửi lên máy chủ).</li></ul>
      </details>
      <details class="mock-help">
        <summary>Tự soạn đề bằng bảng tính (bảng đề)</summary>
        <ul class="small muted">
          <li>Soạn đề bằng Excel hoặc Google Sheets rồi thả tệp .xlsx hoặc .csv vào đây: mỗi hàng một câu, các cột <code>no</code> (số câu, bắt buộc), <code>part</code>, <code>answer</code>, <code>prompt</code>, <code>A</code>–<code>D</code>, <code>explain</code>, <code>transcript</code>, <code>passage</code>… Tải bảng mẫu: <a href="docs/mau/de-thi.xlsx" download>de-thi.xlsx</a> · <a href="docs/mau/de-thi.csv" download>de-thi.csv</a>. Cũng nhận tệp Aiken và GIFT xuất từ Moodle.</li>
          <li>Nhịp lấy số câu, Part, đáp án và chữ đề từ bảng, nên phần thi và dải câu ở bước 1 không dùng. Một bảng cho mỗi đề, tối đa ${TA.upload.sizeText(TABLE_MAX)}. Gửi xong, Nhịp đọc thử ngay: báo số câu đọc được, hoặc từng hàng bị lỗi (có lỗi thì không tạo gì).</li>
          <li>Cột <code>audio</code>, <code>image</code> của bảng (tệp riêng cho từng câu) chỉ dùng được với dòng lệnh hoặc trợ lý; ở đây hãy gửi tệp nghe, ảnh ở ô kéo thả như bình thường.</li>
        </ul>
      </details>
      <div class="row-wrap" data-nav2>${nav2()}</div>
    </div>`;
  }

  /** "7–19" khi các câu liền nhau, "7–10, 15–20" khi đề chỉ chọn một số câu của Part (dải câu tự chọn). */
  function spanOf(pr) {
    const nos = pr.nos && pr.nos.length ? pr.nos : null;
    if (!nos || nos.length === pr.to - pr.from + 1) return pr.from === pr.to ? String(pr.from) : `${pr.from}–${pr.to}`;
    const out = [];
    for (let i = 0; i < nos.length;) {
      let j = i;
      while (j + 1 < nos.length && nos[j + 1] === nos[j] + 1) j++;
      out.push(j > i ? `${nos[i]}–${nos[j]}` : String(nos[i]));
      i = j + 1;
    }
    return out.join(', ');
  }
  function cell(no, ans) {
    return html`<li class="mock-cell${ans ? ' is-set' : ''}"><span class="mock-cell__no">${no}</span><span class="mock-cell__ans">${ans || '–'}</span></li>`;
  }
  function grid(d) {
    return html`${d.partRows.map((pr) => html`
      <section aria-label="Part ${pr.part}">
        <h3 class="mock-part">Part ${pr.part} · ${pr.name}<span class="xs muted">câu ${spanOf(pr)} · ${pr.answered}/${pr.count}</span></h3>
        <ul class="mock-grid" role="list">${(pr.nos || Array.from({ length: pr.to - pr.from + 1 }, (_, i) => pr.from + i)).map((no) => cell(no, d.answers[no]))}</ul>
      </section>`)}`;
  }

  function conflictView(d) {
    if (!d.conflict || W.into) return '';
    return html`<div class="callout callout--warn">${TA.icon('alert')}<div>
      <p style="margin:0 0 8px">Ngày ${U.fmtDate(W.date, 'short')} đã có một buổi học, nên Nhịp cất đề chung chỗ với buổi đó (đề vẫn hiện riêng ở trang Đề & sách). Bấm nút bên dưới, hoặc đổi sang ngày khác ở bước 1.</p>
      <div class="row-wrap">${d.conflict.sessions.map((id) => html`<button type="button" class="btn btn--sm" data-into="${id}">Thêm vào ${sessionName(id)}</button>`)}
        <button type="button" class="btn btn--ghost btn--sm" data-goto="1">Đổi ngày</button></div></div></div>`;
  }

  /** Lỗi của máy chủ: dòng đầu là câu chính, các dòng sau (từng hàng của bảng đề, từng câu của khoá) thành danh sách. */
  function errorBlock(textOrError) {
    const lines = String(textOrError).split('\n').map((l) => l.trim()).filter(Boolean);
    const [first, ...rest] = lines;
    return V.callout(html`${first}${rest.length ? html`<ul class="small" style="margin:6px 0 0;padding-left:18px">${rest.map((l) => html`<li>${l}</li>`)}</ul>` : ''}`, { icon: 'alert', tone: 'warn' });
  }
  /** "Bảng đề (bảng theo mẫu cột, sheet “Đề”): đọc được 100 câu · Listening 50, Reading 50." */
  function tableLine(d) {
    const l = (d.partRows || []).filter((r) => Number(r.part) <= 4).reduce((n, r) => n + r.count, 0);
    return `Bảng đề (${FORMAT[d.format] || d.format}${d.sheet ? `, sheet “${d.sheet}”` : ''}): đọc được ${d.count} câu · Listening ${l}, Reading ${d.count - l}.`;
  }
  /** Bước 2: kết quả đọc thử bảng đề (đang đọc, lỗi từng hàng, số câu đọc được kèm cảnh báo). Rỗng khi không có bảng. */
  function tableBox() {
    if (!sent().some((f) => f.role === 'table')) return '';
    const p = W.preview;
    if (!p) return W.previewing ? html`<p class="small muted" role="status">Đang đọc bảng đề…</p>` : '';
    if (p.error) return errorBlock(p.error);
    const d = p.data;
    if (!d.format) return '';
    const warns = d.warnings.filter((w) => !/^thiếu đáp án/.test(w) && !/^Đã có buổi ngày/.test(w));
    return html`<p class="small" role="status"><strong>${tableLine(d)}</strong> Đáp án ${d.answered}/${d.count}${d.missing.length ? `, thiếu ${d.missingText}` : ''}. Xem lưới câu ở bước 3.</p>
      ${warns.map((w) => V.callout(w, { icon: 'info', tone: 'warn' }))}`;
  }

  /** Kết quả xem trước: đáp án đọc được, cảnh báo, (bước 3) lưới câu theo Part. */
  function previewBlock(withGrid) {
    const p = W.preview;
    if (!p) return W.previewing ? html`<p class="small muted" role="status">Đang kiểm tra…</p>` : html`<p class="small muted">Dán khoá để xem lưới đáp án, hoặc bấm “Kiểm tra khoá”.</p>`;
    if (p.error) return errorBlock(p.error);
    const d = p.data;
    const warns = d.warnings.filter((w) => !/^thiếu đáp án/.test(w) && !/^Đã có buổi ngày/.test(w));
    return html`
      <p class="small" role="status">${W.previewing ? 'Đang kiểm tra lại… · ' : ''}<strong>Đáp án ${d.answered}/${d.count} câu</strong>${d.missing.length ? ` · thiếu ${d.missingText}` : ' · đủ'}</p>
      ${d.format ? html`<p class="small">${tableLine(d)}</p>` : ''}
      ${conflictView(d)}
      ${warns.map((w) => V.callout(w, { icon: 'info', tone: 'warn' }))}
      ${withGrid ? grid(d) : ''}`;
  }

  function keyView() {
    return html`<div class="stack">
      ${field('mk-key', 'Khoá đáp án (tuỳ chọn)', html`<textarea class="input mock-key" id="mk-key" name="key" rows="7" spellcheck="false" autocomplete="off" data-key placeholder="1-6: CBADAC&#10;7 A   8 B   9 C&#10;101 C 102 D 103 B …">${W.key}</textarea>`,
        { hint: `Dán khoá của sách hoặc giáo viên: “101 A”, “1B 2C”, “1-6: CBADAC”. Không có khoá thì bỏ trống: câu chưa có đáp án để trống (không đoán); điền sau khi có khoá.${hasTable() ? ' Bảng đề đã có cột answer thì không cần dán khoá; khoá dán vào mà khác đáp án trong bảng thì Nhịp báo lỗi, không ghi gì.' : ''}` })}
      <div class="row-wrap">
        <label class="dropzone dropzone--sm">${TA.icon('file')}<span>Hoặc chọn tệp khoá (.txt)</span><input type="file" class="sr-only" accept=".txt,.md,.csv" data-key-file></label>
        <button type="button" class="btn btn--sm" data-preview>Kiểm tra khoá</button>
      </div>
      <div data-preview-box aria-live="polite">${previewBlock(true)}</div>
      <div class="row-wrap"><button type="button" class="btn" data-goto="2">Quay lại</button><button type="button" class="btn btn--primary" data-goto="4">Tiếp tục: tạo đề</button></div>
    </div>`;
  }

  function cliText() {
    const q = (s) => (/^[\w./-]+$/.test(s) ? s : `"${String(s).replace(/"/g, '\\"')}"`);
    const by = (role) => sent().filter((f) => f.role === role).map((f) => q(f.path));
    const table = by('table')[0];
    const parts = table ? ['node tools/content.mjs mock import', table, `--date ${W.date}`, `--title ${q(W.title.trim())}`] : ['node tools/content.mjs mock new', `--date ${W.date}`, `--title ${q(W.title.trim())}`];
    const cau = W.cau.trim();
    if (table) { /* số câu, Part theo bảng */ } else if (cau) {
      if (W.scope === 'mini') parts.push('--parts mini');
      parts.push(`--cau ${q(cau)}`);
    } else if (W.scope !== 'full') parts.push(`--parts ${W.scope}`);
    if (W.docPhut.trim()) parts.push(`--doc-phut ${q(W.docPhut.trim())}`);
    if (W.into) parts.push(`--session ${W.into}`);
    if (by('audio').length) parts.push(`--audio ${by('audio').join(' ')}`);
    if (by('pdf').length) parts.push(`--pdf ${by('pdf')[0]}`);
    if (by('image').length) parts.push(`--image ${by('image').join(' ')}`);
    if (W.key.trim()) parts.push('--key <tệp khoá .txt>');
    return parts.join(' ');
  }

  function createView() {
    if (W.result) return resultView();
    const p = W.preview;
    const d = p && p.data;
    const files = sent();
    const n = (role) => files.filter((f) => f.role === role).length;
    const canCreate = !!d && !W.creating && !W.previewing && !(d.conflict && !W.into);
    const layout = arrangement().layout;
    return html`<div class="stack">
      <dl class="mock-sum">
        <div><dt>Tên đề</dt><dd>${W.title}</dd></div>
        <div><dt>Ngày</dt><dd>${U.fmtDate(W.date, 'long')}${W.into ? html` · thêm vào buổi ${sessionName(W.into)} <button type="button" class="link-btn" data-into="">bỏ chọn</button>` : ''}</dd></div>
        ${hasTable() ? html`<div><dt>Bảng đề</dt><dd>${sent().filter((f) => f.role === 'table').map((f) => f.name).join(', ') || 'đang gửi'}${d && d.format ? ` · ${tableLine(d)}` : ''}</dd></div>`
          : html`<div><dt>Phần thi</dt><dd>${W.cau.trim() ? html`Dải câu riêng: ${W.cau.trim()}${shape() ? ` · ${shape().total} câu (Listening ${shape().listening}, Reading ${shape().reading})` : ''}` : html`${scopeOf().label} · ${scopeOf().hint}`}</dd></div>`}
        ${d && d.hasReading && d.readingMinutes ? html`<div><dt>Phần Reading</dt><dd>${d.readingMinutes} phút, đồng hồ đếm ngược${W.docPhut.trim() ? '' : ' (mặc định theo đề; đổi ở bước 1)'}</dd></div>` : ''}
        <div><dt>Tệp nghe</dt><dd>${n('audio') ? `${n('audio')} tệp · ${LAYOUT[layout] || ''}` : LAYOUT.none}</dd></div>
        <div><dt>Đề in</dt><dd>${n('pdf') ? 'PDF đề in (hiện bên trái phòng thi)' : n('image') ? `${n('image')} ảnh` : 'Không có: bạn cầm sách, màn thi chỉ có phiếu trả lời'}</dd></div>
      </dl>
      <div data-preview-box aria-live="polite">${previewBlock(false)}</div>
      ${W.error ? errorBlock(W.error) : ''}
      ${W.creating ? html`<p class="small muted" role="status">Đang tạo đề và đóng gói…</p>` : ''}
      <div class="row-wrap">
        <button type="button" class="btn" data-goto="3"${attr('disabled', W.creating)}>Quay lại</button>
        <button type="button" class="btn btn--primary" data-create${attr('disabled', !canCreate)}>${TA.icon('check')}Tạo đề thi thử</button>
      </div>
      <details class="mock-help"><summary>Lệnh tương đương (cho trợ lý hoặc dòng lệnh)</summary><pre class="prompt-box">${cliText()}</pre></details>
    </div>`;
  }

  function resultView() {
    const r = W.result;
    const state = TA.store.get();
    const ex = (state.exercises || []).find((e) => e.contentKey === `e:${r.sessionId}:${r.exerciseId}`);
    const sess = (state.sessions || []).find((s) => s.contentId === r.sessionId);
    return html`<div class="stack">
      ${V.callout(html`<strong>${r.created ? 'Đã tạo đề' : 'Đã thêm đề vào buổi'}</strong> “${W.title}”: ${r.count} câu, đáp án ${r.answered}/${r.count}${r.missing.length ? `, thiếu ${r.missingText}` : ''}.`, { icon: 'check' })}
      ${r.built === false ? V.callout(html`Đề đã lưu nhưng chưa nạp vào ứng dụng: ${r.buildError || 'lỗi khi đóng gói'}. Chạy <code>npm run check</code> hoặc nhờ trợ lý sửa rồi đóng gói lại.`, { icon: 'alert', tone: 'warn' }) : ''}
      ${r.warnings.filter((w) => !/^thiếu đáp án/.test(w)).map((w) => V.callout(w, { icon: 'info', tone: 'warn' }))}
      <div class="row-wrap">
        ${ex ? html`<a class="btn btn--primary" href="#/exam/${ex.id}">${TA.icon('clock')}Vào phòng thi</a>`
          : r.built === false ? '' : html`<span class="small muted" role="status">Đang nạp đề vào ứng dụng…</span>`}
        ${sess ? html`<a class="btn" href="#/session/${sess.id}">Mở buổi học</a>` : ''}
        <button type="button" class="btn btn--ghost" data-again>Tạo đề khác</button>
      </div>
      <ul class="small muted" style="margin:0;padding-left:18px">
        ${r.missing.length ? html`<li>Khoá đến sau: nhờ trợ lý (Claude Code: <code>/them-bai-hoc</code>) hoặc <code>node tools/content.mjs answers ${r.sessionId} ${r.exerciseId} &lt;tệp khoá&gt;</code>; ứng dụng báo “Có đáp án mới”.</li>` : ''}
        <li>Chữ đề trong ứng dụng (tuỳ chọn): nhờ trợ lý điền từ PDF (docs/agent/de-thi.md). Phòng thi dùng được ngay với PDF làm đề in.</li>
      </ul>
    </div>`;
  }

  function wizard() {
    const body = W.step === 1 ? infoView() : W.step === 2 ? filesView() : W.step === 3 ? keyView() : createView();
    return html`<div class="grid-12">
      <section class="span-8 card">
        ${stepBar()}
        <div class="card__head"><h2 class="card__title">${W.step}. ${W.result ? 'Đã xong' : STEPS[W.step - 1]}</h2></div>
        ${body}
      </section>
      <aside class="span-4 card">
        <div class="card__head"><h2 class="card__title">${TA.icon('info')}Đề được tạo thế nào</h2></div>
        <ul class="small muted" style="margin:0;padding-left:18px">
          <li>Câu khung đúng Part (cả đề 200 câu, mini test 100 câu, hoặc đúng dải câu bạn chọn; Part 2 có 3 lựa chọn); câu chưa có đáp án để trống, không đoán.</li>
          <li>Có PDF thì đề in hiện bên trái, bạn tô đáp án trên phiếu bên phải; không có thì bạn cầm sách.</li>
          <li>Tệp được chép vào tài liệu của buổi trên máy này, không gửi lên mạng.</li>
          <li>Đề là DOCX, hoặc muốn có cả chữ đề trong ứng dụng: nhờ trợ lý (docs/agent/de-thi.md).</li>
        </ul>
      </aside>
    </div>`;
  }

  function offline() {
    return html`<div class="grid-12">
      <section class="span-8 card">
        <div class="card__head"><h2 class="card__title">${TA.icon('info')}Cần mở bằng biểu tượng Nhịp TOEIC</h2></div>
        <div class="stack">
          ${V.callout(html`Dựng đề cần máy chủ cục bộ để ghi tệp và đóng gói. Đang mở bằng <code>index.html</code>: mở Nhịp bằng biểu tượng <strong>Nhịp TOEIC</strong> để dùng trang này, hoặc chạy lệnh bên dưới trong thư mục Nhịp, hoặc nhờ trợ lý AI.`, { icon: 'info' })}
          <p class="small" style="margin:0">Chép tệp nghe, PDF đề và khoá đáp án vào <code>content/_inbox/&lt;ngày&gt;/</code> rồi chạy:</p>
          <pre class="prompt-box" data-mock-cmd>${EXAMPLE}</pre>
          <p class="small" style="margin:0">Đề tự soạn trong bảng tính (mẫu <code>docs/mau/de-thi.xlsx</code>)? Chép bảng vào hộp thư rồi chạy:</p>
          <pre class="prompt-box">${EXAMPLE_IMPORT}</pre>
          <div class="row-wrap"><button type="button" class="btn btn--primary btn--sm" data-copy-cmd>${TA.icon('copy')}Sao chép lệnh</button></div>
          <ul class="small muted" style="margin:0;padding-left:18px">${X.AUDIO_NAME_HELP.map((h) => html`<li>${h}</li>`)}</ul>
        </div>
      </section>
      <aside class="span-4 card">
        <div class="card__head"><h2 class="card__title">${TA.icon('spark')}Nhờ trợ lý</h2></div>
        <div class="stack">
          <p class="small" style="margin:0">Gửi tệp ở trang “Gửi tài liệu” rồi nhắn trợ lý: dựng đề thi thử từ các tệp mới trong hộp thư theo <code>docs/agent/de-thi.md</code>. Trợ lý dùng lệnh <code>mock new</code> hoặc công cụ MCP <code>nhip_create_mock</code>.</p>
          <div class="row-wrap"><a class="btn btn--sm" href="#/tai-len">${TA.icon('upload')}Gửi tài liệu</a></div>
        </div>
      </aside>
    </div>`;
  }

  // ---------- Trang ----------
  TA.registry.page({
    id: 'mock-new', path: '/mock/new', title: 'Tạo đề thi thử',
    render(ctx) {
      if (!W.date) W.date = U.todayISO();
      // Đến từ "+ Thêm → Bảng đề (Excel)" ở trang Đề & sách: nhắc bảng thả ở bước 2
      const bang = ctx && ctx.query && ctx.query.nguon === 'bang';
      return html`
        <header class="page-head">
          <div class="page-head__text">
            <h1 class="page-title">Tạo đề thi thử</h1>
            <p class="page-lede">Dựng một đề TOEIC đầy đủ cho phòng thi trên máy: tệp nghe, đề in, đáp án. Làm xong có điểm ước tính, lỗi sai vào sổ lỗi sai.</p>
          </div>
        </header>
        ${bang && server() && W.step <= 2 ? html`<div style="margin-bottom:16px">${V.callout(html`<strong>Đề từ bảng Excel:</strong> ghi tên đề ở bước 1, rồi thả tệp bảng (theo mẫu <code>docs/mau/de-thi.xlsx</code>) ở bước 2. Bảng quyết định số câu, Part và đáp án.`, { icon: 'grid' })}</div>` : ''}
        ${server() ? wizard() : offline()}`;
    },
    mount(root, ctx) {
      live = { root, ctx };
      ctx.cleanup(() => { clearTimeout(timer); if (live && live.root === root) live = null; });
      ctx.on('click', '[data-copy-cmd]', async () => {
        try { await navigator.clipboard.writeText(EXAMPLE); TA.ui.toast('Đã sao chép lệnh'); }
        catch { TA.ui.toast('Không sao chép được: hãy bôi đen lệnh và nhấn Ctrl C', { type: 'error' }); }
      });
      if (!server()) return;

      const go = (n) => {
        W.step = n;
        ctx.rerender();
        window.scrollTo(0, 0);
        if (n >= 3) preview();
      };
      ctx.on('click', '[data-goto]', (e, b) => { if (!b.disabled) go(Number(b.dataset.goto)); });

      // Bước 1
      ctx.on('input', '[data-info-form] input', (e, el) => {
        if (el.name === 'date' && el.value !== W.date) { W.into = ''; W.preview = null; }
        if (['title', 'date', 'source', 'cau', 'docPhut'].includes(el.name)) { W[el.name] = el.value; delete W.errors[el.name]; }
        if (el.name === 'cau' || el.name === 'docPhut') {
          W.preview = null;
          const note = root.querySelector('[data-cau-note]');
          if (note) note.textContent = cauNote();
        }
      });
      ctx.on('click', '[data-scope]', (e, b) => { W.scope = b.dataset.scope; W.preview = null; ctx.rerender(); });
      // toggle không nổi bọt: bắt ở pha chặn để mục "Cấu trúc riêng" giữ trạng thái mở qua các lần vẽ lại
      ctx.on('toggle', 'details[data-custom]', (e, el) => { W.customOpen = el.open; }, true);
      ctx.on('submit', '[data-info-form]', (e) => {
        e.preventDefault();
        W.errors = {};
        if (W.title.trim().length < 3) W.errors.title = 'Tên đề cần ít nhất 3 ký tự.';
        if (!U.isISODate(W.date)) W.errors.date = 'Chọn ngày hợp lệ.';
        const cau = W.cau.trim();
        if (cau) { const p = X.parseCau(cau); if (!p.ok) W.errors.cau = `Dải câu chưa đúng: ${p.error}`; }
        const minutes = W.docPhut.trim();
        if (minutes && !minutesOk(minutes)) W.errors.docPhut = 'Số phút là số nguyên từ 1 đến 180.';
        else if (minutes && shape() && !shape().reading) W.errors.docPhut = 'Đề này không có câu đọc: bỏ số phút Reading, hoặc đổi phần thi, dải câu.';
        if (Object.keys(W.errors).length) { if (W.errors.cau || W.errors.docPhut) W.customOpen = true; ctx.rerender(); return; }
        go(2);
      });

      // Bước 2
      const drop = root.querySelector('[data-drop]');
      const input = root.querySelector('[data-file-input]');
      if (input) input.addEventListener('change', () => { addFiles([...input.files]); input.value = ''; });
      if (drop) {
        drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); });
        drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
        drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('is-over'); addFiles([...e.dataTransfer.files]); });
      }
      ctx.on('click', '[data-drop-file]', (e, b) => {
        const f = W.files.find((x) => x.id === b.dataset.dropFile);
        if (!f) return;
        if (f.status === 'cho') { f.status = 'huy'; f.file = null; } else if (f.status === 'dang' && f.ctrl) f.ctrl.abort();
        else W.files = W.files.filter((x) => x !== f); // đã gửi, hoặc lỗi: bỏ khỏi đề (tệp vẫn nằm trong hộp thư)
        W.preview = null;
        repaintFiles();
      });

      // Bước 3
      ctx.on('input', '[data-key]', (e, el) => { W.key = el.value; schedulePreview(); });
      ctx.on('click', '[data-preview]', () => preview({ force: true }));
      const keyFile = root.querySelector('[data-key-file]');
      if (keyFile) {
        keyFile.addEventListener('change', async () => {
          const f = keyFile.files[0];
          keyFile.value = '';
          if (!f) return;
          try { W.key = await U.readFileAsText(f); W.preview = null; ctx.rerender(); preview({ force: true }); } catch { TA.ui.toast(`Không đọc được "${f.name}"`, { type: 'error' }); }
        });
      }

      // Bước 4
      ctx.on('click', '[data-into]', (e, b) => { W.into = b.dataset.into; W.preview = null; W.error = ''; ctx.rerender(); preview(); });
      ctx.on('click', '[data-create]', () => create());
      ctx.on('click', '[data-again]', () => { W = fresh(); ctx.rerender(); });
    },
    unmount() { if (W.result && !busy()) W = fresh(); }, // rời trang sau khi tạo xong: lần sau bắt đầu đề mới
  });

  TA.registry.command({
    id: 'mock-new', label: 'Tạo đề thi thử', icon: 'clipboard', group: 'Đi tới', keywords: 'de thi thu mock toeic tao de them de phong thi nghe pdf dap an',
    run() { location.hash = '#/mock/new'; },
  });
})(window.TA);
