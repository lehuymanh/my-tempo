/**
 * Tóm tắt chép chính tả trong nhip_learner_insights (tools/lib/db.mjs learnerInsights, tools/mcp-server.mjs);
 * docs/luu-tru/ke-hoach-v3.md mục 0.2, dòng 10. Dữ liệu từ bảng `dictations` của một nhip.db TẠM (không bao giờ đọc du-lieu/ thật):
 * số bài, số bài đã chép, câu đến hạn hôm nay, điểm trung bình gần đây, câu khó nhất. "Đến hạn" là hàm của chính ứng dụng
 * (TA.dictations.dueSegments, nạp bằng tools/lib/domain-loader.mjs): test canh ngưỡng "xong" 0,95 của db.mjs khớp với nó.
 * Cả đường qua máy chủ MCP thật (stdio): ngày theo NHIP_TODAY, js/ đổi thì thấy ngay (không khởi động lại), thiếu js/ thì dueToday null.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { loadDomain, plain } from '../lib/domain-loader.mjs';
import { tmpProject } from './mock-env.mjs';

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const db = sqliteOk ? await import('../lib/db.mjs') : null;

const TA = loadDomain(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/dictations.js']);
const D = TA.dictations;
const TODAY = '2026-10-01';
const at = (iso) => `${iso}T09:30:00`; // giờ máy: ngày của lastAt là ngày địa phương (như test dueSegments trong tools/test.mjs)
const dueSegments = (state, today) => D.dueSegments(state, today);

const tmp = () => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-insights-'));
const opened = [];
const openDb = async (...a) => { const h = await db.openDb(...a); opened.push(h); return h; };
function cleanup(...dirs) {
  for (const h of opened.splice(0)) { try { h.db.close(); } catch { /* đã đóng */ } }
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

const blankState = () => ({ version: 4, meta: {}, settings: {}, sessions: [], vocab: [], exercises: [], dictations: [], reviewLog: [], daily: {}, contentSync: null, contentIgnore: [] });
const seg = (k, text, extra = {}) => ({ start: k * 3, end: k * 3 + 2.5, text, ...extra });

/** Ba bài chép: hai bài đã chép (có câu khó, câu xong, câu cũ), một bài chưa chép. Hôm nay = TODAY. */
function sampleState() {
  const s = blankState();
  const a = D.add(s, {
    title: 'Hội thoại 1', media: { path: 'tai-lieu/b/h1.mp3' },
    segments: [
      seg(0, 'Did you get the catering quotes?', { speaker: 'W', note: 'ghi chú riêng của trợ lý' }), seg(1, 'I did. Harbor Kitchen is the lowest.'),
      seg(2, 'Great, let us book them.'), seg(3, 'Please send the contract.'), seg(4, 'The deadline is Friday afternoon.'),
    ],
  });
  const b = D.add(s, { title: 'Video TED', media: { path: 'tai-lieu/b/video/ted.mp4' }, segments: [seg(0, 'Thank you all for coming tonight.'), seg(1, 'Let me begin with a story.')] });
  D.add(s, { title: 'Chưa làm', segments: [{ text: 'The shipment was delayed.' }] });
  D.setProgress(s, a.id, 0, { score: 0.5, wrong: ['catering', 'quotes'], hints: 1, at: at('2026-09-30') });
  D.setProgress(s, a.id, 1, { score: 0.9, wrong: ['Harbor'], at: at('2026-09-25') });
  D.setProgress(s, a.id, 2, { score: 1, at: at('2026-09-29') });
  D.setProgress(s, a.id, 4, { score: 0.2, at: at('2026-08-01') });
  D.setProgress(s, a.id, 4, { score: 0.6, wrong: ['deadline'], at: at('2026-09-20') });
  D.setProgress(s, b.id, 0, { score: 0.3, wrong: ['tonight'], at: at('2026-07-01') });
  D.setOverride(s, a.id, 0, { text: 'Did you get the catering quotes today?' }); // chữ người học đã sửa: được chấm theo chữ này
  return s;
}

/** Điều mong đợi từ sampleState() ở ngày TODAY (tính tay, không từ mã đang kiểm). */
const EXPECTED = {
  total: 3, practiced: 2, segments: 8, practicedSegments: 5, dueToday: 4,
  // Từ 2026-09-02: a0 (0,5), a1 (0,9), a2 (1), a4 (0,6); b0 (chép 1/7) đã quá cũ → trung bình 3,0 / 4
  recent: { days: 30, segments: 4, avgScore: 0.75 },
  hardest: [
    { dictation: 'Video TED', segment: 0, text: 'Thank you all for coming tonight.', best: 0.3, last: 0.3, tries: 1, wrong: ['tonight'] },
    { dictation: 'Hội thoại 1', segment: 0, text: 'Did you get the catering quotes today?', best: 0.5, last: 0.5, tries: 1, wrong: ['catering', 'quotes'] },
    { dictation: 'Hội thoại 1', segment: 4, text: 'The deadline is Friday afternoon.', best: 0.6, last: 0.6, tries: 2, wrong: ['deadline'] },
    { dictation: 'Hội thoại 1', segment: 1, text: 'I did. Harbor Kitchen is the lowest.', best: 0.9, last: 0.9, tries: 1, wrong: ['Harbor'] },
  ],
};

async function dbWith(dir, state) {
  const h = await openDb(path.join(dir, 'nhip.db'));
  db.importState(h, plain(state));
  return h;
}

test('learnerInsights: tóm tắt chép chính tả (số bài, bài đã chép, đến hạn, điểm gần đây, câu khó nhất) từ bảng dictations', { skip }, async () => {
  const dir = tmp();
  try {
    const h = await dbWith(dir, sampleState());
    const ins = db.learnerInsights(h, { today: TODAY, dueSegments });
    assert.deepEqual(ins.dictations, EXPECTED);
    // Các khoá cũ giữ nguyên
    assert.deepEqual([ins.mistakesByType, ins.recentMistakes, ins.hardCards, ins.reviews30d, ins.dueToday], [[], [], [], { total: 0, remembered: 0 }, 0]);
    // Không lộ ghi chú, người nói, mốc, đường dẫn tệp
    const text = JSON.stringify(ins.dictations);
    for (const bad of ['ghi chú riêng', '"speaker"', '"note"', '"start"', '"end"', 'tai-lieu', '.mp3', '.mp4', '"media"', '"id"']) assert.ok(!text.includes(bad), `không có ${bad}`);
    // limit: số câu khó nhất ≤ min(limit, 5)
    assert.deepEqual(db.learnerInsights(h, { today: TODAY, dueSegments, limit: 2 }).dictations.hardest, EXPECTED.hardest.slice(0, 2));
    assert.equal(db.learnerInsights(h, { today: TODAY, dueSegments, limit: 50 }).dictations.hardest.length, 4);
    // Ngày khác: cửa sổ 30 ngày trượt theo `today` (đến 2026-10-20: a4 chép 09-20 ra khỏi cửa sổ từ 09-21)
    const later = db.learnerInsights(h, { today: '2026-10-20', dueSegments }).dictations;
    assert.deepEqual(later.recent, { days: 30, segments: 3, avgScore: 0.8 });
    // Không có hàm dueSegments (nơi gọi không nạp được mã ứng dụng): dueToday null, phần còn lại vẫn đủ
    const noFn = db.learnerInsights(h, { today: TODAY }).dictations;
    assert.equal(noFn.dueToday, null);
    assert.deepEqual({ ...noFn, dueToday: 4 }, EXPECTED);
    // Hàm dueSegments ném lỗi: cũng null, không làm hỏng cả tổng hợp
    assert.equal(db.learnerInsights(h, { today: TODAY, dueSegments: () => { throw new Error('mã hỏng'); } }).dictations.dueToday, null);
    // Mặc định today = hôm nay theo giờ máy (không phải UTC): không ném lỗi, kiểu đúng
    assert.equal(typeof db.learnerInsights(h, { dueSegments }).dictations.dueToday, 'number');
  } finally { cleanup(dir); }
});

test('learnerInsights: ngưỡng "xong" của câu chép khớp TA.dictations.dueSegments (0,95); chưa có bài nào thì toàn số 0', { skip }, async () => {
  const dir = tmp();
  try {
    const s = blankState();
    const d = D.add(s, { title: 'Ngưỡng', media: { path: 'tai-lieu/b/n.mp3' }, segments: [seg(0, 'Exactly at the threshold.'), seg(1, 'Just below the threshold.')] });
    D.setProgress(s, d.id, 0, { score: 0.95, at: at('2026-08-01') });
    D.setProgress(s, d.id, 1, { score: 0.94, at: at('2026-08-01') });
    const h = await dbWith(dir, s);
    const ins = db.learnerInsights(h, { today: TODAY, dueSegments }).dictations;
    // Cùng quyết định ở hai nơi: câu 0,95 là xong (không khó, không đến hạn), câu 0,94 vừa khó vừa đến hạn
    assert.deepEqual(plain(D.dueSegments(s, TODAY)).map((x) => x.i), [1], 'ứng dụng: chỉ câu 1 đến hạn');
    assert.deepEqual(ins.hardest.map((x) => x.segment), [1], 'db.mjs: chỉ câu 1 là câu khó');
    assert.equal(ins.dueToday, 1);

    const h2 = await openDb(path.join(dir, 'trong.db'));
    db.importState(h2, blankState());
    assert.deepEqual(db.learnerInsights(h2, { today: TODAY, dueSegments }).dictations,
      { total: 0, practiced: 0, segments: 0, practicedSegments: 0, dueToday: 0, recent: { days: 30, segments: 0, avgScore: null }, hardest: [] });
    assert.equal(db.learnerInsights(h2, { today: TODAY }).dictations.dueToday, 0, 'không có bài thì chẳng có gì đến hạn, kể cả khi không có hàm dueSegments');
  } finally { cleanup(dir); }
});

test('learnerInsights: nhip.db cũ chưa có bảng dictations (mở chỉ đọc) và bản ghi hình dạng lạ không làm vỡ tổng hợp', { skip }, async () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'nhip.db');
    const h = await openDb(file);
    db.importState(h, blankState());
    h.db.close();
    const { DatabaseSync } = await db.loadSqlite();
    const raw = new DatabaseSync(file);
    raw.exec('DROP TABLE dictations; DROP INDEX IF EXISTS dictations_session;'); // như nhip.db tạo trước bản 4
    raw.close();
    const ro = await openDb(file, { readOnly: true });
    assert.deepEqual(db.learnerInsights(ro, { today: TODAY, dueSegments }).dictations.total, 0);
    assert.equal(db.learnerInsights(ro, { today: TODAY, dueSegments }).dictations.dueToday, 0);
    ro.db.close();

    const rw = await openDb(file); // mở để ghi: bảng được thêm lại
    db.applyOps(rw, [
      { op: 'put', coll: 'dictations', id: 'x1', value: { id: 'x1', title: 'Hỏng 1', segments: 'không phải mảng', progress: [] } },
      { op: 'put', coll: 'dictations', id: 'x2', value: { id: 'x2', segments: [{ i: 0, text: 'a' }, null, 3], progress: { 0: { tries: 'nhiều', best: 'cao', lastAt: 5 } } } },
      { op: 'put', coll: 'dictations', id: 'x3', value: { id: 'x3', title: 'Chữ lạ', segments: [{ i: 0, text: 'Odd   spacing\n  here.' }], progress: { 0: { tries: 1, best: 0.1, last: 0.1, lastAt: 'không phải ngày', wrong: [1, 'từ', null] } } } },
      { op: 'put', coll: 'dictations', id: 'x4', value: { id: 'x4', title: 'Dài', segments: [{ i: 0, text: `Câu ${'rất '.repeat(100)}dài.` }], progress: { 0: { tries: 2, best: 0.05, last: 0.05, lastAt: at('2026-09-30') } } } },
      { op: 'put', coll: 'dictations', id: 'x5', value: { id: 'x5', segments: [{ i: 0, text: 'Number as date.' }], progress: { 0: { tries: 1, best: 0.2, last: 0.2, lastAt: 5 } } } }, // lastAt số: không phải ngày
    ]);
    const ins = db.learnerInsights(rw, { today: TODAY, dueSegments }).dictations;
    assert.deepEqual([ins.total, ins.practiced, ins.segments, ins.practicedSegments], [5, 3, 4, 3], 'x1 không có câu nào, x2 chỉ 1 câu hợp lệ (null, 3 bị bỏ)');
    assert.deepEqual(ins.hardest.map((x) => [x.dictation, x.best, x.wrong]), [['Dài', 0.05, []], ['Chữ lạ', 0.1, ['từ']], ['x5', 0.2, []]], 'điểm thấp nhất trước; wrong chỉ giữ chuỗi; bài không tên thì dùng id');
    assert.equal(ins.hardest[1].text, 'Odd spacing here.', 'khoảng trắng gọn lại');
    assert.ok(ins.hardest[0].text.length <= 200 && ins.hardest[0].text.endsWith('…'), 'câu dài bị cắt');
    assert.deepEqual(ins.recent, { days: 30, segments: 1, avgScore: 0.05 }, 'lastAt không đọc được hoặc không phải chuỗi thì không tính là gần đây');
  } finally { cleanup(dir); }
});

// ---------- Qua máy chủ MCP thật (stdio) ----------
function client(root, env = {}) {
  const p = spawn(process.execPath, [path.join(root, 'tools', 'mcp-server.mjs')], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, NHIP_TODAY: TODAY, ...env } });
  let buf = '', id = 0;
  const pend = new Map();
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      assert.ok(/^[\x00-\x7f]*$/.test(line), 'đầu ra chỉ gồm ASCII');
      const m = JSON.parse(line);
      if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    }
  });
  const req = (method, params = {}) => new Promise((res) => { const n = ++id; pend.set(n, res); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
  const call = async (name, args = {}) => (await req('tools/call', { name, arguments: args })).result;
  return { req, call, close: () => new Promise((r) => { p.on('exit', r); p.stdin.end(); }) };
}

test('MCP nhip_learner_insights: có tóm tắt chép chính tả; ngày theo NHIP_TODAY; mô tả công cụ nêu chép chính tả; vẫn chỉ đọc', { skip, timeout: 120000 }, async () => {
  const proj = tmpProject('nhip-ins-');
  try {
    const h = await openDb(path.join(proj.root, 'du-lieu', 'nhip.db'));
    db.importState(h, plain(sampleState()));
    h.db.close();
    opened.length = 0;
    const c = client(proj.root);
    try {
      await c.req('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
      const tools = (await c.req('tools/list')).result.tools;
      assert.equal(tools.length, 13, 'không thêm hay bớt công cụ (13 công cụ, danh sách đủ ở tools/tests/mcp.test.mjs)');
      const t = tools.find((x) => x.name === 'nhip_learner_insights');
      assert.match(t.description, /chép chính tả/);
      assert.equal(t.annotations.readOnlyHint, true);

      let r = await c.call('nhip_learner_insights');
      assert.ok(!r.isError, r.content[0].text);
      const sc = r.structuredContent;
      assert.equal(sc.available, true);
      assert.deepEqual(sc.dictations, EXPECTED);
      assert.match(sc.message, /Chép chính tả: 2\/3 bài đã chép, 4 câu đến hạn chép lại, điểm 30 ngày gần đây 75%\./);
      assert.ok(sc.next.some((n) => /dictations\.hardest/.test(n) && /không đổi text, mốc/.test(n)));
      assert.equal(JSON.parse(r.content[0].text).dictations.total, 3, 'text là đúng JSON của structuredContent');

      r = await c.call('nhip_learner_insights', { limit: 1 });
      assert.deepEqual(r.structuredContent.dictations.hardest, EXPECTED.hardest.slice(0, 1));

      // js/ của ứng dụng đổi giữa hai lần gọi: máy chủ (chạy lâu) thấy ngay, không cần khởi động lại (loadDomain đệm theo mtime, cỡ)
      fs.appendFileSync(path.join(proj.root, 'js', 'domain', 'dictations.js'), '\nwindow.TA.dictations.dueSegments = function () { return [{}]; };\n');
      r = await c.call('nhip_learner_insights');
      assert.equal(r.structuredContent.dictations.dueToday, 1, 'dùng mã mới của js/domain/dictations.js');
      assert.match(r.structuredContent.message, /1 câu đến hạn chép lại/);

      // Thiếu mã ứng dụng (bản sao rút gọn chỉ có tools/): dueToday null, phần còn lại vẫn đủ, không lỗi
      fs.rmSync(path.join(proj.root, 'js'), { recursive: true, force: true });
      r = await c.call('nhip_learner_insights');
      assert.ok(!r.isError, r.content[0].text);
      assert.equal(r.structuredContent.dictations.dueToday, null);
      assert.deepEqual({ ...r.structuredContent.dictations, dueToday: 4 }, EXPECTED);
      assert.doesNotMatch(r.structuredContent.message, /đến hạn chép lại/);
      assert.match(r.structuredContent.message, /Chép chính tả: 2\/3 bài đã chép, điểm 30 ngày gần đây 75%\./);
    } finally { await c.close(); }
  } finally { proj.rm(); }
});

test('MCP nhip_learner_insights: hôm nay lấy từ NHIP_TODAY (cửa sổ 30 ngày và "đến hạn" tính theo ngày đó)', { skip, timeout: 120000 }, async () => {
  const proj = tmpProject('nhip-ins2-');
  try {
    const h = await openDb(path.join(proj.root, 'du-lieu', 'nhip.db'));
    db.importState(h, plain(sampleState()));
    h.db.close();
    opened.length = 0;
    const c = client(proj.root, { NHIP_TODAY: '2026-10-20' });
    try {
      await c.req('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
      const r = await c.call('nhip_learner_insights');
      assert.ok(!r.isError, r.content[0].text);
      assert.deepEqual(r.structuredContent.dictations.recent, { days: 30, segments: 3, avgScore: 0.8 });
      assert.equal(r.structuredContent.dictations.dueToday, 4);
    } finally { await c.close(); }
  } finally { proj.rm(); }
});
