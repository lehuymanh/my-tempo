/**
 * Nhập gói .zip (đề, sách): đọc phần mô tả ngay trong trình duyệt, hỏi máy chủ gói này mới hay cũ hơn bản đang có, rồi gửi kèm thẻ tiến độ
 * nổi (đổi trang vẫn còn). Dùng chung cho trang Đề & sách và Từ điển Hình ảnh: TA.packs.
 */
(function (TA) {
  'use strict';

  const { html, toElement } = TA.h;
  const U = TA.util;

  const EXAM = 'nhip-goi-de.json';   // tools/lib/exam-pack.mjs MANIFEST
  const BOOK = 'nhip-goi-sach.json'; // tools/lib/visual-dict-pack.mjs MANIFEST
  const BOOK_NAME = { 4800: '4800 Visual TOEIC Words', oxford: 'The Oxford Picture Dictionary' };
  const MANIFEST_MAX = 1048576;

  const num = (n) => Number(n || 0).toLocaleString('vi-VN');
  const mb = (n) => `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0).replace('.', ',')} MB`;
  const day = (iso) => U.fmtDate(U.toISO(new Date(iso)), 'numeric');

  // ---------- Đọc zip trong trình duyệt ----------
  const notZip = () => new Error('Tệp này không phải tệp .zip, hoặc tệp bị hỏng, chép chưa hết.');

  /** Các mục trong zip, đọc thư mục ở cuối tệp (không giải nén, không đọc cả tệp): [{ name, size, csize, crc, method, offset }]. */
  async function zipEntries(blob) {
    const size = Number(blob && blob.size) || 0;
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
    const out = [];
    let p = 0;
    for (let k = 0; k < count && p + 46 <= cd.byteLength; k++) {
      if (cd.getUint32(p, true) !== 0x02014b50) throw notZip();
      const n = cd.getUint16(p + 28, true), extra = cd.getUint16(p + 30, true), note = cd.getUint16(p + 32, true);
      const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, Math.min(n, cd.byteLength - p - 46)));
      if (!name.endsWith('/')) out.push({ name, method: cd.getUint16(p + 10, true), crc: cd.getUint32(p + 16, true), csize: cd.getUint32(p + 20, true), size: cd.getUint32(p + 24, true), offset: cd.getUint32(p + 42, true) });
      p += 46 + n + extra + note;
    }
    return out;
  }
  const zipNames = async (blob) => (await zipEntries(blob)).map((e) => e.name);

  /** Chữ của một mục nhỏ (tệp mô tả); null khi không đọc được. */
  async function readText(blob, e) {
    if (!e || e.size > MANIFEST_MAX || e.csize > MANIFEST_MAX) return null;
    const head = new DataView(await blob.slice(e.offset, e.offset + 30).arrayBuffer());
    if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) return null;
    const from = e.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const raw = blob.slice(from, from + e.csize);
    if (e.method === 0) return raw.text();
    if (e.method !== 8 || typeof DecompressionStream !== 'function') return null;
    return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  }

  /** Mô tả gói và kết quả so với bản đang có (null khi máy chủ không so được: vẫn nhập được, chỉ là hỏi chung chung). */
  async function check(file) {
    const entries = await zipEntries(file);
    const e = entries.find((x) => x.name === EXAM) || entries.find((x) => x.name === BOOK);
    let manifest = null;
    try { manifest = JSON.parse(await readText(file, e)); } catch { manifest = null; }
    let info = null;
    if (manifest) {
      try {
        const res = await fetch('/api/packs/check', {
          method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' },
          body: JSON.stringify({ manifest, entries: entries.map((x) => [x.name, x.size, x.crc]) }),
        });
        if (res.ok) info = await res.json();
      } catch { info = null; }
    }
    return { manifest, info };
  }

  // ---------- Hộp hỏi trước khi nhập ----------
  const isBook = (info) => info.kind === 'sach';
  const nameOf = (info) => (isBook(info) ? BOOK_NAME[info.pack.book] || 'Từ điển Hình ảnh' : info.pack.title);
  const counts = (info, x) => (isBook(info) ? `${num(x.words)} từ, ${num(x.files)} ảnh` : `${num(x.exercises)} đề, ${num(x.questions)} câu, ${num(x.files)} tệp`);
  const madeOn = (x) => (x.createdAt ? `tạo ngày ${day(x.createdAt)}` : 'không ghi ngày tạo');

  function diffText(info) {
    const d = info.diff;
    if (!d) return '';
    const parts = [d.changed ? `${num(d.changed)} tệp đổi` : '', d.added ? `${num(d.added)} tệp mới` : '', d.removed ? `${num(d.removed)} tệp không còn trong gói` : '', d.text ? (isBook(info) ? 'chữ, vị trí từ có sửa' : 'chữ của đề có sửa') : ''].filter(Boolean);
    return parts.length ? `Khác nhau: ${parts.join(', ')}.` : '';
  }

  /** Lời hỏi theo từng tình huống: { title, message, confirmLabel, cancelLabel, focusCancel, danger }. */
  function question(info, file) {
    const name = nameOf(info), noun = isBook(info) ? 'sách' : 'đề';
    const lines = (...xs) => html`${xs.filter(Boolean).map((x, i) => html`${i ? html`<br>` : ''}${x}`)}`;
    const pack = html`<b>Trong gói:</b> ${madeOn(info.pack)}, ${counts(info, info.pack)} (${mb(file.size)}).`;
    const keeps = (info.keeps || []).length ? `Sách ${info.keeps.map((b) => BOOK_NAME[b] || b).join(', ')} đang có được giữ nguyên.` : '';
    const loses = (info.loses || []).length ? html`<b>Chú ý:</b> gói này thay cả bộ và không có ${info.loses.map((b) => BOOK_NAME[b] || b).join(', ')}, nên sách đó sẽ không còn trong Từ điển Hình ảnh.` : '';
    if (info.state === 'new') {
      return { title: `Nhập ${noun} “${name}”?`, message: lines(html`${counts(info, info.pack)} (${mb(file.size)}), ${madeOn(info.pack)}. Máy này chưa có ${noun} này.`, keeps, loses), confirmLabel: `Nhập ${noun}` };
    }
    const have = html`<b>Trên máy:</b> ${madeOn(info.have)}${info.have.importedAt ? `, nhập ngày ${day(info.have.importedAt)}` : ''}, ${counts(info, info.have)}.`;
    const safe = `Điểm, lượt làm, thẻ ôn và sổ lỗi sai giữ nguyên. Bản đang có được cất lại trên máy, không bị xoá.`;
    const back = { cancelLabel: 'Không nhập', focusCancel: true };
    switch (info.state) {
      case 'same': return { title: `Máy đã có đúng bản này`, message: lines(html`“${name}” trong gói giống hệt bản đang dùng (${madeOn(info.pack)}). Không cần nhập lại.`), confirmLabel: 'Vẫn nhập lại', ...back };
      case 'repair': return { title: `Nhập lại để chữa “${name}”?`, message: lines(html`Gói này đúng là bản đang dùng, nhưng trên máy ${diffText(info).replace('Khác nhau: ', 'có ').replace('tệp mới', 'tệp bị thiếu')}`, 'Nhập lại sẽ đưa các tệp đó về đúng như trong gói.', safe), confirmLabel: 'Nhập lại để chữa' };
      case 'newer': return { title: `Có bản mới hơn của “${name}”`, message: lines(have, pack, diffText(info), keeps, loses, safe), confirmLabel: 'Cập nhật' };
      case 'older': return { title: `Gói này cũ hơn bản trên máy`, message: lines(html`“${name}”`, have, pack, diffText(info), 'Nhập vào là quay về bản cũ, mất các chỗ đã sửa ở bản mới.', loses, safe), confirmLabel: 'Vẫn quay về bản cũ', danger: true, ...back };
      default: return { title: `Gói này khác bản trên máy`, message: lines(html`“${name}”`, have, pack, diffText(info), 'Nhịp không chắc bản nào mới hơn vì bản trên máy không ghi ngày tạo.', keeps, loses, safe), confirmLabel: 'Thay bằng bản trong gói', cancelLabel: 'Không nhập' };
    }
  }

  /** Hỏi trước khi nhập. fallback: lời hỏi chung khi không so được. → { ok, info }. */
  async function ask(file, fallback) {
    const { info } = await check(file);
    const ok = await TA.ui.confirm(info ? question(info, file) : fallback);
    return { ok: !!ok, info };
  }

  // ---------- Bản cũ giữ lại sau mỗi lần cập nhật ----------
  async function oldList() {
    const r = await fetch('/api/packs/old', { credentials: 'same-origin', cache: 'no-store' });
    return r.ok ? (await r.json()).rows || [] : [];
  }
  /** Hỏi rồi xoá một bản cũ; → danh sách còn lại, null khi không xoá. */
  async function removeOld(row) {
    const ok = await TA.ui.confirm({
      title: `Xoá bản cũ của “${row.title}”?`,
      message: `Bản được cất lúc cập nhật ngày ${day(row.at)}, chiếm ${mb(row.bytes)}. Xoá rồi thì không quay về bản đó được nữa; bản đang dùng không bị ảnh hưởng.`,
      confirmLabel: `Xoá bản cũ`, cancelLabel: 'Giữ lại', danger: true,
    });
    if (!ok) return null;
    try {
      const r = await fetch('/api/packs/old', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' }, body: JSON.stringify({ name: row.name }) });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error((j && j.error) || `Lỗi máy chủ (HTTP ${r.status})`);
      TA.ui.toast(`Đã xoá bản cũ, lấy lại ${mb(j.bytes)}`);
      return j.rows;
    } catch (e) { TA.ui.toast(`Chưa xoá được bản cũ: ${e.message}`, { type: 'error', timeout: 8000 }); return null; }
  }

  // ---------- Thẻ tiến độ ----------
  // Phần trăm chung: gửi gói 0–45, giải nén 45–92, nạp vào sổ 92–100
  const STEP = { send: { n: 1, from: 0, to: 45, text: 'Chép gói vào Nhịp' }, unpack: { n: 2, from: 45, to: 92, text: 'Kiểm tra và giải nén' }, build: { n: 3, from: 92, to: 99, text: 'Nạp vào sổ' } };
  let job = null;

  function card(title) {
    if (typeof document === 'undefined' || !document.body) return { set() {}, done() {}, fail() {}, close() {} };
    document.querySelectorAll('.pack-job').forEach((x) => x.remove());
    const el = toElement(html`<section class="pack-job" data-state="run" aria-label="Tiến độ nhập gói">
      <div class="pack-job__head"><span class="pack-job__icon" aria-hidden="true">${TA.icon('upload')}</span><strong data-pack-title>${title}</strong>
        <button type="button" class="btn btn--ghost btn--sm" data-pack-cancel>Huỷ</button></div>
      <div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="${title}"><span style="--pct:0"></span></div>
      <p class="pack-job__step num" data-pack-step></p>
      <div class="pack-job__end" data-pack-end hidden></div>
    </section>`);
    document.body.appendChild(el);
    const $ = (s) => el.querySelector(s);
    const bar = $('.meter');
    let step = '';
    const paint = (pct, text) => {
      bar.setAttribute('aria-valuenow', String(Math.round(pct)));
      bar.setAttribute('aria-valuetext', text);
      bar.firstElementChild.style.setProperty('--pct', (pct / 100).toFixed(4));
      $('[data-pack-step]').textContent = text;
    };
    const end = (state, icon, head, body, actions) => {
      el.dataset.state = state;
      $('.pack-job__icon').innerHTML = String(TA.icon(icon));
      $('[data-pack-title]').textContent = head;
      $('[data-pack-cancel]').hidden = true;
      const box = $('[data-pack-end]');
      box.hidden = false;
      box.innerHTML = String(html`${body.filter(Boolean).map((t) => html`<p>${t}</p>`)}<div class="row-wrap">${actions}<button type="button" class="btn btn--sm" data-pack-close>Đóng</button></div>`);
      box.querySelectorAll('[data-pack-close], a').forEach((b) => b.addEventListener('click', () => el.remove()));
      if (TA.ui.announce) TA.ui.announce([head, ...body.filter(Boolean)].join('. '));
    };
    return {
      set(phase, done, total, text = '') {
        const s = STEP[phase] || STEP.build;
        const r = total ? Math.min(1, done / total) : 0;
        paint(s.from + (s.to - s.from) * r, `Bước ${s.n}/3: ${s.text}${text ? ` · ${text}` : ''}`);
        $('[data-pack-cancel]').hidden = phase !== 'send';   // gửi xong là máy chủ đang thay dữ liệu: không dừng ngang
        if (step !== phase && TA.ui.announce) TA.ui.announce(`Bước ${s.n} trên 3: ${s.text}`);   // chỉ đọc khi sang bước mới, không đọc từng phần trăm
        step = phase;
      },
      done(head, body, link, old) {
        paint(100, 'Đã xong cả 3 bước');
        end('done', 'check', head, body, html`${link ? html`<a class="btn btn--sm btn--primary" href="${link.href}">${link.label}</a>` : ''}${old ? html`<button type="button" class="btn btn--sm" data-pack-old>Xoá bản cũ (${mb(old.bytes)})</button>` : ''}`);
        if (old) $('[data-pack-old]').addEventListener('click', async (e) => { const b = e.currentTarget; if (await removeOld(old)) b.remove(); });
      },
      fail(head, body) { end('fail', 'alert', head, body, ''); },
      close() { el.remove(); },
      onCancel(fn) { $('[data-pack-cancel]').addEventListener('click', fn); },
    };
  }

  const BUSY = 'Một cửa sổ Nhịp khác đang nhập gói. Chờ cửa sổ đó xong rồi nhập lại.';
  const progress = async () => { try { return await (await fetch('/api/packs/progress', { credentials: 'same-origin', cache: 'no-store' })).json(); } catch { return null; } };

  const busy = () => !!job;
  /** Đang gửi dở mà đóng cửa sổ là phải gửi lại từ đầu; gửi xong thì máy chủ tự làm nốt nên không cần hỏi. */
  const onLeave = (e) => { if (job && job.sending) e.preventDefault(); };

  function post(url, file, ui) {
    return new Promise((resolve, reject) => {
      const x = new window.XMLHttpRequest();
      const err = (msg, extra) => reject(Object.assign(new Error(msg), extra));
      x.open('POST', url, true);
      x.setRequestHeader('X-Nhip', '1');
      x.setRequestHeader('Content-Type', 'application/zip');
      let timer = 0;
      const poll = async () => {
        const p = await progress();
        if (timer && p && p.running && p.phase !== 'send') ui.set(p.phase, p.done, p.total, p.phase === 'unpack' ? `${num(p.done)}/${num(p.total)} tệp` : '');
        if (timer) timer = setTimeout(poll, 250);
      };
      const stop = () => { clearTimeout(timer); timer = 0; if (job) job.sending = false; };
      if (x.upload) {
        x.upload.onprogress = (e) => ui.set('send', e.loaded, e.total || file.size, `${Math.round((e.loaded / (e.total || file.size || 1)) * 100)}% (${mb(e.loaded)} / ${mb(file.size)})`);
        x.upload.onload = () => { if (job) job.sending = false; ui.set('unpack', 0, 1, 'đang mở gói'); timer = setTimeout(poll, 120); };
      }
      x.onload = () => {
        stop();
        let j = null;
        try { j = JSON.parse(x.responseText); } catch { /* không phải JSON */ }
        if (x.status >= 200 && x.status < 300 && j && j.ok) resolve(j);
        else err(x.status === 401 ? 'Máy chủ Nhịp vừa khởi động lại: hãy tải lại trang (F5).' : (j && j.error) || `Lỗi máy chủ (HTTP ${x.status})`, { status: x.status, code: (j && j.code) || '' });
      };
      x.onerror = async () => {
        const wasSending = !!(job && job.sending);
        stop();
        const p = wasSending ? await progress() : null;
        if (p && p.running) { err(BUSY, { code: 'busy' }); return; }
        err('Mất kết nối với Nhịp giữa lúc nhập. Mở lại bằng biểu tượng Nhịp TOEIC, xem dữ liệu đã đổi chưa, rồi nhập lại nếu cần.', { code: 'lost' });
      };
      x.onabort = () => { stop(); err('Đã huỷ. Dữ liệu trên máy chưa đổi gì.', { code: 'cancelled' }); };
      if (ui.onCancel) ui.onCancel(() => x.abort());
      x.send(file);
    });
  }

  /**
   * Gửi gói và theo dõi tới lúc xong. finish(kết quả) chạy ở bước 3 (nạp lại dữ liệu), trả { head, body: [câu], link: { href, label } }.
   * Lỗi được hiện trong thẻ (explain(err) → [câu]) và trả về null.
   */
  async function run({ url, file, title, finish, explain = (e) => [e.message] }) {
    if (job) { TA.ui.toast('Đang nhập một gói khác. Chờ xong rồi nhập tiếp.', { type: 'info' }); return null; }
    job = { sending: true };
    const now = await progress();
    if (now && now.running) { job = null; TA.ui.toast(BUSY, { type: 'info', timeout: 8000 }); return null; }
    const ui = card(title);
    if (window.addEventListener) window.addEventListener('beforeunload', onLeave);
    try {
      ui.set('send', 0, 1, '0%');
      let r;
      try { r = await post(url, file, ui); } catch (e) {
        // Máy chủ vừa khởi động lại: xin lại phiên rồi gửi lại một lần
        if (e.status !== 401 || !TA.remote || typeof TA.remote.reauth !== 'function' || !(await TA.remote.reauth())) throw e;
        job.sending = true;
        r = await post(url, file, ui);
      }
      ui.set('build', 1, 2);
      const end = await finish(r);
      const name = String(r.backup || '').split('/').pop();
      const old = name ? (await oldList().catch(() => [])).find((x) => x.name === name) : null;
      ui.done(end.head, [...(end.body || []), old ? 'Bản cũ vẫn được cất trên máy. Dùng bản mới vài hôm thấy ổn thì xoá để lấy lại chỗ trống, ở đây hoặc trong Cài đặt → Dữ liệu.' : ''], end.link, old);
      return r;
    } catch (e) {
      if (e.code === 'cancelled') { ui.close(); TA.ui.toast(e.message, { type: 'info' }); } else ui.fail('Chưa nhập được gói', explain(e));
      return null;
    } finally {
      job = null;
      if (window.removeEventListener) window.removeEventListener('beforeunload', onLeave);
    }
  }

  TA.packs = { oldList, removeOld, zipEntries, zipNames, check, question, ask, run, busy, nameOf };
})(window.TA);
