/**
 * Gói đề thi thử: zip stored, chỉ tệp session đang trỏ tới, nhập vào một thư mục gốc tạm.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { packExam, installExamPack, mergeLocalSession } from '../lib/exam-pack.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(8)]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

function tree(root) {
  const id = '2026-12-12-de-thi-mau';
  const sessionDir = path.join(root, 'content', 'sessions', id);
  const mediaDir = path.join(root, 'tai-lieu', id);
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.mkdirSync(mediaDir, { recursive: true });
  fs.writeFileSync(path.join(mediaDir, 'q01.wav'), wav);
  fs.writeFileSync(path.join(mediaDir, 'q01.png'), png);
  const session = {
    date: '2026-12-12', title: 'Đề mẫu gói',
    exercises: [{ id: 'de-1', title: 'Đề 1', kind: 'mock', scope: '1', questions: [
      { id: 'q1', no: 1, part: '1', choices: 4, audio: `tai-lieu/${id}/q01.wav`, image: `tai-lieu/${id}/q01.png` },
    ] }],
  };
  fs.writeFileSync(path.join(sessionDir, 'session.json'), JSON.stringify(session));
  fs.writeFileSync(path.join(sessionDir, 'lesson.md'), '# Đề mẫu\n');
  return { id, sessionDir, mediaDir };
}

test('Gói đề rồi nhập vào thư mục khác; tệp lạ và đường dẫn sai bị từ chối', async () => {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-de-src-'));
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-de-dst-'));
  const badDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-de-bad-'));
  try {
    const zip = path.join(src, 'goi.zip');
    const built = tree(src);
    const packed = await packExam({ sessionDir: built.sessionDir, mediaDir: built.mediaDir, out: zip });
    assert.equal(packed.files, 2);
    assert.equal(packed.questions, 1);
    const installed = await installExamPack(zip, { root: dst });
    assert.equal(installed.id, built.id);
    assert.equal(fs.readFileSync(path.join(dst, 'tai-lieu', built.id, 'q01.wav')).equals(wav), true);
    assert.ok(fs.existsSync(path.join(dst, 'content', 'sessions', built.id, 'lesson.md')));
    const again = await installExamPack(zip, { root: dst });
    assert.ok(again.backup && again.backup.startsWith('_cu-'));
    assert.ok(fs.existsSync(path.join(dst, 'content', 'sessions', again.backup, 'session.json')));
    const bad = tree(badDir);
    const json = JSON.parse(fs.readFileSync(path.join(bad.sessionDir, 'session.json'), 'utf8'));
    json.exercises[0].questions[0].audio = 'tai-lieu/khac/q01.wav';
    fs.writeFileSync(path.join(bad.sessionDir, 'session.json'), JSON.stringify(json));
    await assert.rejects(() => packExam({ sessionDir: bad.sessionDir, mediaDir: bad.mediaDir, out: path.join(badDir, 'x.zip') }), /không thuộc buổi/);
  } finally {
    fs.rmSync(src, { recursive: true, force: true });
    fs.rmSync(dst, { recursive: true, force: true });
    fs.rmSync(badDir, { recursive: true, force: true });
  }
});

test('Đề làm trên đề in PDF: gói mang theo PDF bài đang dùng, bỏ tệp chỉ để tham khảo, nhập lại được', async () => {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-de-pdf-'));
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-de-pdf2-'));
  try {
    const { id, sessionDir, mediaDir } = tree(src);
    const pdf = Buffer.from('%PDF-1.4\n%%EOF\n');
    for (const f of ['de.pdf', 'ca-cuon.pdf']) fs.writeFileSync(path.join(mediaDir, f), pdf);
    fs.copyFileSync(path.join(mediaDir, 'q01.wav'), path.join(mediaDir, 'chep.wav'));
    fs.writeFileSync(path.join(mediaDir, 'khoa.txt'), '101. A');
    const file = path.join(sessionDir, 'session.json');
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    json.exercises[0].exam = { paper: `tai-lieu/${id}/de.pdf` };
    json.dictations = [{ id: 'chep', title: 'Chép', media: { audio: `tai-lieu/${id}/chep.wav` } }];
    json.resources = ['de.pdf', 'chep.wav', 'ca-cuon.pdf', 'khoa.txt'].map((f) => ({ label: f, url: `tai-lieu/${id}/${f}` })).concat({ label: 'web', url: 'https://example.com/a.pdf' });
    fs.writeFileSync(file, JSON.stringify(json));
    const zip = path.join(src, 'goi.zip');
    const r = await packExam({ sessionDir, mediaDir, out: zip });
    assert.equal(r.files, 4);
    assert.deepEqual(r.skipped, ['ca-cuon.pdf', 'khoa.txt']);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).resources.length, 5, 'buổi trên máy giữ nguyên');
    await installExamPack(zip, { root: dst });
    assert.ok(fs.readFileSync(path.join(dst, 'tai-lieu', id, 'de.pdf')).equals(pdf));
    assert.ok(!fs.existsSync(path.join(dst, 'tai-lieu', id, 'ca-cuon.pdf')));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dst, 'content', 'sessions', id, 'session.json'), 'utf8')).resources.map((x) => x.label), ['de.pdf', 'chep.wav', 'web']);
    // Tệp đội lốt PDF vẫn bị từ chối
    fs.writeFileSync(path.join(mediaDir, 'de.pdf'), '<html>');
    await assert.rejects(() => packExam({ sessionDir, mediaDir, out: zip }), /de\.pdf không đúng loại/);
  } finally {
    fs.rmSync(src, { recursive: true, force: true });
    fs.rmSync(dst, { recursive: true, force: true });
  }
});

test('Nhập lại gói vào buổi đã có: giữ lời giải, lời thoại, đáp án máy có mà gói để trống; gói khác đáp án thì gói thắng và có đếm', async () => {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-de-src-'));
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-de-dst-'));
  try {
    const built = tree(src);
    const zip = path.join(src, 'goi.zip');
    await packExam({ sessionDir: built.sessionDir, mediaDir: built.mediaDir, out: zip });
    await installExamPack(zip, { root: dst });
    // Trên máy nhận: AI viết thêm lời giải, lời thoại; người học điền đáp án; thêm một bài riêng
    const file = path.join(dst, 'content', 'sessions', built.id, 'session.json');
    const local = JSON.parse(fs.readFileSync(file, 'utf8'));
    Object.assign(local.exercises[0].questions[0], { answer: 'B', answerSource: 'nguoi-hoc', explain: 'Tranh có người *đứng*.', transcript: '(A) a\n(B) b\n(C) c\n(D) d' });
    local.exercises.push({ id: 'bai-rieng', title: 'Riêng', questions: [] });
    fs.writeFileSync(file, JSON.stringify(local));
    const r = await installExamPack(zip, { root: dst });
    assert.deepEqual(r.kept, { explain: 1, transcript: 1, answer: 1 });
    assert.equal(r.answersChanged, 0);
    assert.deepEqual(r.localOnly, ['bai-rieng'], 'bài chỉ có trên máy: báo lại, vẫn nằm trong bản _cu-');
    const now = JSON.parse(fs.readFileSync(file, 'utf8')).exercises[0].questions[0];
    assert.equal(now.answer, 'B');
    assert.equal(now.answerSource, 'nguoi-hoc');
    assert.equal(now.explain, 'Tranh có người *đứng*.');
    assert.ok(r.backup && fs.existsSync(path.join(dst, 'content', 'sessions', r.backup, 'session.json')));
  } finally {
    fs.rmSync(src, { recursive: true, force: true });
    fs.rmSync(dst, { recursive: true, force: true });
  }
  // Gói có đáp án khác máy: gói thắng (bản chính), đếm để báo; gói có lời giải thì không bị thay bằng của máy
  const pack = { exercises: [{ id: 'e', questions: [{ id: 'q', answer: 'C', explain: 'Mới.' }] }] };
  const m = mergeLocalSession(pack, { exercises: [{ id: 'e', questions: [{ id: 'q', answer: 'A', explain: 'Cũ.' }] }] });
  assert.equal(m.answersChanged, 1);
  assert.deepEqual(m.kept, { explain: 0, transcript: 0, answer: 0 });
  assert.equal(pack.exercises[0].questions[0].answer, 'C');
  assert.equal(pack.exercises[0].questions[0].explain, 'Mới.');
});

/** Trang Đề & sách, đủ để vẽ nút "+ Thêm → Nhập gói .zip" và gọi đúng hàm bấm nút. */
function loadPractice(document) {
  const window = { addEventListener() {}, document };
  const ctx = vm.createContext({
    window, document, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, TextDecoder,
    fetch: (...a) => window.fetch(...a),
    localStorage: { getItem: () => null, setItem() {} },
  });
  for (const f of [
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js',
    'js/domain/toeic.js', 'js/domain/exercises.js', 'js/domain/exam.js', 'js/features/shared/views.js', 'js/features/shared/pack-import.js', 'js/features/practice.js',
  ]) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return { TA: window.TA, window };
}

function practicePage(TA, mode) {
  TA.storage = mode ? { mode } : {};
  TA.viz = { bindTips() {} };
  const page = TA.registry.pages().find((p) => p.id === 'practice');
  const handlers = [];
  const ctx = {
    state: { exercises: [], sessions: [] }, query: {},
    on(type, sel, fn) { handlers.push({ type, sel, fn }); },
    setQuery() {},
  };
  const html = String(page.render(ctx));
  page.mount({}, ctx);
  return { html, click: () => handlers.find((h) => h.sel === '[data-add]').fn({}, { dataset: { add: 'zip' } }) };
}

test('Nút Thêm → Nhập gói .zip luôn hiện; mở thẳng index.html thì giải thích; mở bằng máy chủ thì nhận ra gói đề, gửi gói và máy chủ cài được', async () => {
  const inputs = [];
  const doc = {
    body: null,
    querySelector: () => null,
    createElement(tag) {
      const el = {
        tag, clicked: false, files: null, _l: {},
        addEventListener(ev, fn) { (this._l[ev] = this._l[ev] || []).push(fn); },
        click() { this.clicked = true; },
      };
      if (tag === 'input') inputs.push(el);
      return el;
    },
  };
  const { TA, window } = loadPractice(doc);
  const off = practicePage(TA, '');
  assert.match(off.html, /data-add="zip"/);
  assert.match(off.html, /Nhập gói \.zip/);
  assert.match(off.html, /Cần mở Nhịp bằng biểu tượng Nhịp TOEIC/);
  const explained = [];
  TA.ui = { confirm: async (o) => { explained.push(o); return false; }, toast() {} };
  off.click();
  assert.equal(inputs.length, 0, 'mở thẳng index.html: không mở hộp chọn tệp');
  assert.equal(explained.length, 1);
  assert.match(explained[0].title, /Nhập gói \.zip: cần mở Nhịp bằng biểu tượng Nhịp TOEIC/);
  const on = practicePage(TA, 'server');
  assert.match(on.html, /data-add="zip"/);
  assert.doesNotMatch(on.html, /Cần mở Nhịp bằng biểu tượng/);

  let sqliteOk = true;
  try { await import('node:sqlite'); } catch { sqliteOk = false; }
  if (!sqliteOk) return;
  const { tmpProject } = await import('./mock-env.mjs');
  const { createServer } = await import('../server.mjs');
  const p = tmpProject('nhip-de-srv-');
  const src = tree(p.root);
  const zip = path.join(p.dir, 'goi.zip');
  await packExam({ sessionDir: src.sessionDir, mediaDir: src.mediaDir, out: zip });
  fs.rmSync(path.join(p.root, 'content', 'sessions', src.id), { recursive: true, force: true });
  fs.rmSync(path.join(p.root, 'tai-lieu', src.id), { recursive: true, force: true });
  fs.writeFileSync(path.join(p.root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  const probe = (await import('node:net')).createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => { const x = probe.address().port; probe.close(() => r(x)); }));
  let app;
  try {
    app = await createServer({ root: p.root, dataDir: path.join(p.dir, 'du-lieu'), port, log: () => {} });
    await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
    const base = `http://127.0.0.1:${port}`;
    const home = await fetch(`${base}/`);
    const homeHtml = await home.text();
    assert.match(homeHtml, /nhip-server/);
    const cookie = (home.headers.get('set-cookie') || '').split(';')[0];
    const file = new File([fs.readFileSync(zip)], 'goi.zip', { type: 'application/zip' });
    const posts = [];
    const toasts = [];
    const events = [];
    let allow = false;
    const asked = [];
    window.fetch = (url, o = {}) => fetch(`${base}${url}`, { ...o, headers: { ...(o.headers || {}), Cookie: cookie, Origin: base } });
    TA.ui = {
      confirm: async (o) => { asked.push(o); return allow; },
      toast: (m) => toasts.push(String(m)),
    };
    TA.bus = { emit: (name, payload) => events.push({ name, payload }) };
    function XHR() { this.headers = {}; this.upload = {}; }
    XHR.prototype.open = function open(method, url) { this.method = method; this.url = url; };
    XHR.prototype.setRequestHeader = function setRequestHeader(k, v) { this.headers[k] = v; };
    XHR.prototype.send = function send(body) {
      posts.push({ url: this.url, headers: { ...this.headers }, name: body && body.name });
      const target = this.url.startsWith('http') ? this.url : `${base}${this.url}`;
      // Cookie do trình duyệt gắn cùng nguồn; mã nút không tự ghi Cookie. Stub thêm để máy chủ nhận đúng như trang thật.
      fetch(target, { method: 'POST', headers: { ...this.headers, Cookie: cookie, Origin: base }, body }).then(async (r) => {
        this.status = r.status;
        this.responseText = await r.text();
        this.onload();
      }).catch(() => { if (this.onerror) this.onerror(); });
    };
    window.XMLHttpRequest = XHR;

    on.click();
    const cancelInput = inputs.at(-1);
    assert.equal(cancelInput.clicked, true);
    assert.equal(cancelInput.accept, '.zip,application/zip');
    cancelInput.files = [file];
    await cancelInput._l.change[0]();
    assert.equal(posts.length, 0, 'huỷ hộp xác nhận thì không gửi');
    assert.equal(asked[0].title, 'Nhập đề “Đề mẫu gói”?');
    assert.match(String(asked[0].message), /Máy này chưa có đề này/);

    allow = true;
    on.click();
    const input = inputs.at(-1);
    input.files = [file];
    await input._l.change[0]();
    assert.equal(posts.length, 1);
    assert.equal(posts[0].url, '/api/exam-pack/import');
    assert.equal(posts[0].headers['X-Nhip'], '1');
    assert.equal(posts[0].headers['Content-Type'], 'application/zip');
    assert.equal(posts[0].headers.Cookie, undefined);
    assert.equal(posts[0].name, 'goi.zip');
    assert.equal(events[0].name, 'content:changed');
    assert.deepEqual(toasts, [], 'kết quả hiện ở thẻ tiến độ, không phải thông báo tự tắt');
    assert.ok(fs.existsSync(path.join(p.root, 'content', 'sessions', src.id, 'session.json')));
    assert.ok(fs.existsSync(path.join(p.root, 'tai-lieu', src.id, 'q01.wav')));
    assert.ok(fs.existsSync(path.join(p.root, 'data', 'content.js')));
    const bare = await fetch(`${base}/api/exam-pack/import`, { method: 'POST', headers: { Origin: base }, body: file });
    assert.equal(bare.status, 401);

    // Xuất gói từ ứng dụng: đóng gói, tải về đúng tệp zip nhập lại được; tắt máy chủ thì không để lại tệp tạm
    const ask = (body, headers = {}) => fetch(`${base}/api/exam-pack/export`, { method: 'POST', headers: { Origin: base, Cookie: cookie, 'X-Nhip': '1', 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    const made = await (await ask({ session: src.id })).json();
    assert.equal(made.name, `goi-de-${src.id}.zip`);
    const got = await fetch(`${base}${made.url}`, { headers: { Cookie: cookie } });
    assert.equal(got.status, 200);
    assert.match(got.headers.get('content-disposition'), /^attachment; filename="goi-de-/);
    const bytes = Buffer.from(await got.arrayBuffer());
    assert.equal(bytes.length, made.bytes);
    const back = path.join(p.dir, 'tai-ve.zip');
    fs.writeFileSync(back, bytes);
    const other = path.join(p.dir, 'may-khac');
    fs.mkdirSync(other);
    assert.equal((await installExamPack(back, { root: other })).id, src.id);
    assert.equal((await fetch(`${base}${made.url}`)).status, 401, 'không có cookie thì không tải được');
    assert.equal((await fetch(`${base}/api/exam-pack/export?t=sai`, { headers: { Cookie: cookie } })).status, 404);
    for (const session of ['../../etc', '2026-01-01-khong-co', '', src.id.toUpperCase()]) assert.equal((await ask({ session })).status, 404, session);
    assert.equal((await ask({ session: src.id }, { 'X-Nhip': '0' })).status, 403);
    fs.rmSync(path.join(p.root, 'tai-lieu', src.id, 'q01.wav'));
    const gone = await ask({ session: src.id });
    assert.equal(gone.status, 400);
    assert.match((await gone.json()).error, /thiếu tệp q01\.wav trong tai-lieu\//, 'lời báo không lộ đường dẫn máy');
    await app.close();
    app = null;
    assert.deepEqual(fs.readdirSync(path.join(p.dir, 'du-lieu', 'tep')).filter((f) => /\.(part|tmp)$/.test(f)), []);
  } finally {
    if (app) await app.close();
    p.rm();
  }
});
