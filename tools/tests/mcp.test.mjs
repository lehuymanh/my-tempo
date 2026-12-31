/**
 * Máy chủ MCP (tools/mcp-server.mjs) qua stdio, trên một bản sao tạm của dự án: giao thức, luồng thêm bài học,
 * và các luật nằm trong mã (đáp án bị ép null khi lưu nháp, không ghi đè đáp án, không đọc tệp ngoài inbox/tai-lieu).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, PATHS } from '../lib/content.mjs';

function tmpProject() {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-mcp-'));
  const root = path.join(dir, 'app');
  fs.cpSync(path.join(ROOT, 'tools'), path.join(root, 'tools'), { recursive: true, filter: (p) => !/(^|[\\/])(evals|tests)([\\/]|$)/.test(path.relative(ROOT, p)) });
  fs.mkdirSync(path.join(root, 'content', 'schema'), { recursive: true });
  fs.copyFileSync(PATHS.schema, path.join(root, 'content', 'schema', 'session.schema.json'));
  fs.mkdirSync(path.join(root, 'content', 'sessions'), { recursive: true });
  fs.cpSync(PATHS.examples, path.join(root, 'content', 'examples'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'js'), path.join(root, 'js'), { recursive: true }); // nhip_lookup_word xếp hạng bằng TA.dictRank
  fs.mkdirSync(path.join(root, 'docs', 'agent'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'docs', 'agent', 'them-bai-hoc.md'), path.join(root, 'docs', 'agent', 'them-bai-hoc.md'));
  return { dir, root };
}

function client(root, env = {}, args = []) {
  const p = spawn(process.execPath, [path.join(root, 'tools', 'mcp-server.mjs'), ...args], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, NHIP_TODAY: '2026-10-01', ...env } });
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
  // Gửi nguyên văn (params: null…); quá 5 giây không trả lời thì trả 'treo' thay vì chờ mãi
  const raw = (method, params) => new Promise((res) => {
    const n = ++id;
    const t = setTimeout(() => { pend.delete(n); res('treo'); }, 5000);
    pend.set(n, (m) => { clearTimeout(t); res(m); });
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n');
  });
  return { req, call, raw, close: () => new Promise((r) => { p.on('exit', r); p.stdin.end(); }) };
}

test('MCP: giao thức, luồng thêm bài học và luật trong mã', { timeout: 120000 }, async () => {
  const { dir, root } = tmpProject();
  const c = client(root);
  try {
    const init = await c.req('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(init.result.serverInfo.name, 'nhip');
    assert.equal(init.result.protocolVersion, '2025-06-18');
    const tools = (await c.req('tools/list')).result.tools.map((t) => t.name);
    assert.deepEqual(tools, ['nhip_status', 'nhip_list_sessions', 'nhip_get_session', 'nhip_read_material', 'nhip_create_session', 'nhip_save_draft', 'nhip_set_answers', 'nhip_set_explain', 'nhip_publish', 'nhip_learner_insights', 'nhip_lookup_word', 'nhip_create_dictation', 'nhip_create_mock', 'nhip_fill_mock']);
    assert.ok(!tools.some((t) => /delete|xoa|remove/.test(t)), 'không có công cụ xoá');
    assert.equal((await c.req('prompts/list')).result.prompts.length, 3);
    assert.match((await c.req('resources/read', { uri: 'nhip://schema/session' })).result.contents[0].text, /"properties"/);
    assert.equal((await c.req('nope/x')).error.code, -32601);

    // Người học tải tệp lên (như POST /api/inbox): tệp + _meta.json có ghi chú
    const inbox = path.join(root, 'content', '_inbox', '2026-10-01');
    fs.mkdirSync(inbox, { recursive: true });
    fs.writeFileSync(path.join(inbox, 'btvn.txt'), '101. The report is due ___ Friday.\n(A) by (B) until (C) within (D) since\n');
    fs.writeFileSync(path.join(inbox, '_meta.json'), JSON.stringify({ date: '2026-10-01', files: [{ name: 'btvn.txt', note: 'Bài về nhà buổi 1/10' }] }));
    let r = await c.call('nhip_status');
    assert.ok(!r.isError, r.content[0].text);
    assert.equal(r.structuredContent.inbox.total, 1, '_meta.json không bị tính là tài liệu');
    assert.equal(r.structuredContent.inbox.files[0].learnerNote, 'Bài về nhà buổi 1/10');
    assert.equal(JSON.parse(r.content[0].text).message, r.structuredContent.message, 'text là đúng JSON của structuredContent');

    r = await c.call('nhip_read_material', { file: 'content/_inbox/2026-10-01/btvn.txt' });
    assert.ok(!r.isError, r.content[0].text);
    assert.match(r.structuredContent.message, /due ___ Friday/);
    for (const bad of ['tools/content.mjs', '../x.txt', 'C:/Windows/win.ini', 'du-lieu/nhip.db']) {
      r = await c.call('nhip_read_material', { file: bad });
      assert.ok(r.isError, `từ chối ${bad}`);
    }

    r = await c.call('nhip_create_session', { date: '2026-10-01', title: 'Part 5: Giới từ', parts: [5], files: [{ path: 'content/_inbox/2026-10-01/btvn.txt', label: 'Bài về nhà' }] });
    assert.ok(!r.isError, r.content[0].text);
    const id = r.structuredContent.id;
    assert.match(id, /^2026-10-01-/);
    assert.ok(fs.readdirSync(path.join(root, 'tai-lieu', id)).length >= 1, 'đã chép tệp gốc');
    assert.ok(fs.existsSync(path.join(inbox, 'btvn.txt')), 'không di chuyển tệp của người học');
    r = await c.call('nhip_create_session', { date: '2026-10-01', title: 'Trùng ngày' });
    assert.equal(r.structuredContent.created, false);
    assert.equal(r.structuredContent.id, id);

    // Lưu nháp: đáp án bịa bị ép null
    const ex = { id: 'p5-btvn', title: 'Part 5: Bài về nhà', kind: 'homework', scope: '5', questions: [
      { id: 'q1', no: 101, prompt: 'The report is due ___ Friday.', options: ['by', 'until', 'within', 'since'], answer: 'A', answerSource: 'tai-lieu' },
      { id: 'q2', no: 102, prompt: 'She has worked here ___ 2019.', options: ['for', 'since', 'during', 'from'] },
    ] };
    r = await c.call('nhip_save_draft', { sessionId: id, mau: 7, lessonAppend: '## Tóm tắt\nby + mốc thời gian.\n\n## Trọng tâm\nGiới từ chỉ thời gian.\n\n## Tự kiểm tra\n1. Khi nào dùng since?', vocab: [{ word: 'quarterly', meaning: 'hằng quý', pos: 'adj' }], exercises: [ex] });
    assert.ok(!r.isError, r.content[0].text);
    assert.equal(r.structuredContent.answersNulled, 1);
    const sj = () => JSON.parse(fs.readFileSync(path.join(root, 'content', 'sessions', id, 'session.json'), 'utf8'));
    assert.equal(sj().exercises[0].questions[0].answer, null);
    assert.equal(sj().exercises[0].questions[0].answerSource, undefined);
    const lessonBefore = fs.readFileSync(path.join(root, 'content', 'sessions', id, 'lesson.md'), 'utf8');
    assert.match(lessonBefore, /## Tóm tắt/);

    // Lưu nháp sai cấu trúc: không ghi gì
    const jsonBefore = fs.readFileSync(path.join(root, 'content', 'sessions', id, 'session.json'), 'utf8');
    r = await c.call('nhip_save_draft', { sessionId: id, lessonAppend: 'thêm', exercises: [{ id: 'hong', title: 'x', kind: 'homework', scope: '5', questions: [{ id: 'q1', no: 1, prompt: 'x', options: ['a'] }] }] });
    assert.ok(r.isError, 'bài hỏng bị từ chối');
    assert.equal(fs.readFileSync(path.join(root, 'content', 'sessions', id, 'session.json'), 'utf8'), jsonBefore, 'session.json giữ nguyên');
    assert.equal(fs.readFileSync(path.join(root, 'content', 'sessions', id, 'lesson.md'), 'utf8'), lessonBefore, 'lesson.md giữ nguyên');

    // Từ đã có bị bỏ qua
    r = await c.call('nhip_save_draft', { sessionId: id, vocab: [{ word: 'Quarterly', meaning: 'khác' }] });
    assert.deepEqual(r.structuredContent.vocabSkipped, ['Quarterly']);

    // Đáp án: từ khoá, rồi không ghi đè
    r = await c.call('nhip_set_answers', { sessionId: id, exerciseId: 'p5-btvn', key: '101 A 102 B', source: 'tai-lieu' });
    assert.ok(!r.isError, r.content[0].text);
    assert.equal(sj().exercises[0].questions[1].answer, 'B');
    assert.equal(sj().exercises[0].questions[1].answerSource, 'tai-lieu');
    r = await c.call('nhip_set_answers', { sessionId: id, exerciseId: 'p5-btvn', key: '102 C', source: 'nguoi-hoc' });
    assert.ok(r.isError, 'không ghi đè đáp án tài liệu');
    assert.equal(sj().exercises[0].questions[1].answer, 'B');

    r = await c.call('nhip_publish');
    assert.ok(!r.isError, r.content[0].text);
    assert.ok(fs.existsSync(path.join(root, 'data', 'content.js')));

    r = await c.call('nhip_get_session', { id });
    assert.equal(r.structuredContent.errors.length, 0, JSON.stringify(r.structuredContent.errors));
    assert.equal(r.structuredContent.mau, 7);

    r = await c.call('nhip_learner_insights');
    assert.equal(r.structuredContent.available, false, 'chưa có du-lieu/nhip.db');
  } finally {
    await c.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('MCP: đáp án đến sau thì viết được lời giải cho câu đã lưu (không ghi đè lời giải có sẵn, không viết cho câu chưa có đáp án)', { timeout: 120000 }, async () => {
  const { dir, root } = tmpProject();
  const c = client(root);
  try {
    // Lưu nháp bài 3 câu chưa có đáp án (tài liệu không kèm khoá), đáp án đến sau cho 2 câu
    let r = await c.call('nhip_create_session', { date: '2026-10-01', title: 'Part 5: Giới từ', parts: [5] });
    const id = r.structuredContent.id;
    const qs = [
      { id: 'q1', no: 101, prompt: 'The report is due ___ Friday.', options: ['by', 'until', 'within', 'since'], answer: null },
      { id: 'q2', no: 102, prompt: 'She has worked here ___ 2019.', options: ['for', 'since', 'during', 'from'], answer: null },
      { id: 'q3', no: 103, prompt: 'The shop opens ___ 9 a.m.', options: ['in', 'on', 'at', 'to'], answer: null },
    ];
    r = await c.call('nhip_save_draft', { sessionId: id, exercises: [{ id: 'p5', title: 'Part 5', kind: 'homework', scope: '5', questions: qs }] });
    assert.ok(!r.isError, r.content[0].text);
    const file = path.join(root, 'content', 'sessions', id, 'session.json');
    const sj = () => JSON.parse(fs.readFileSync(file, 'utf8'));
    r = await c.call('nhip_set_answers', { sessionId: id, exerciseId: 'p5', key: '101 A 102 B', source: 'nguoi-hoc' });
    assert.ok(!r.isError, r.content[0].text);

    // Buổi báo câu nào có đáp án mà thiếu lời giải (câu 103 chưa có đáp án thì chưa tính)
    r = await c.call('nhip_get_session', { id });
    assert.deepEqual(r.structuredContent.exercises[0].missingExplain, [101, 102]);
    assert.deepEqual(r.structuredContent.exercises[0].missingAnswers, [103]);
    assert.match(r.structuredContent.message, /thiếu lời giải: 101, 102/);

    // nhip_save_draft cố ý chỉ thêm câu mới: gửi lại câu cũ kèm explain thì không đổi gì
    const before = fs.readFileSync(file, 'utf8');
    r = await c.call('nhip_save_draft', { sessionId: id, exercises: [{ id: 'p5', title: 'Part 5', kind: 'homework', scope: '5', questions: [{ ...qs[0], explain: 'Viết qua save_draft.' }] }] });
    assert.ok(!r.isError, r.content[0].text);
    assert.equal(fs.readFileSync(file, 'utf8'), before, 'save_draft không đổi câu đã lưu');

    // Danh sách việc: chỉ câu có đáp án, kèm đề, lựa chọn và đáp án; lọc được theo Part
    r = await c.call('nhip_get_session', { id, view: 'explain', exerciseId: 'p5' });
    assert.ok(!r.isError, r.content[0].text);
    const work = r.structuredContent.message;
    assert.match(work, /### 101 \(Part 5\)/);
    assert.match(work, /Đáp án: A/);
    assert.match(work, /### 102 \(Part 5\)/);
    assert.doesNotMatch(work, /### 103/);
    r = await c.call('nhip_get_session', { id, view: 'explain', exerciseId: 'p5', parts: '6-7' });
    assert.doesNotMatch(r.structuredContent.message, /### 10\d/, 'lọc theo Part');
    r = await c.call('nhip_get_session', { id, view: 'explain' });
    assert.ok(r.isError, 'view explain cần exerciseId');

    // Viết lời giải: câu có đáp án ghi được, câu chưa có đáp án bị từ chối nhưng không cản các câu khác
    const text101 = 'Chọn **by** vì chỉ hạn chót; *until* chỉ việc kéo dài đến mốc đó.';
    r = await c.call('nhip_set_explain', { sessionId: id, exerciseId: 'p5', explains: [{ no: 101, text: text101 }, { no: 103, text: 'Lời giải cho câu chưa có đáp án.' }, { no: 999, text: 'Không có câu này.' }] });
    assert.ok(!r.isError, r.content[0].text);
    assert.deepEqual([r.structuredContent.added, r.structuredContent.noAnswer, r.structuredContent.unmatched, r.structuredContent.missing], [[101], [103], [999], [102]]);
    assert.equal(sj().exercises[0].questions[0].explain, text101);
    assert.equal(sj().exercises[0].questions[2].explain, undefined, 'câu chưa có đáp án không có lời giải');
    assert.match(r.structuredContent.next.join(' '), /còn thiếu: 102/);

    // Gọi lại: lời giải đã có luôn được giữ, kể cả khi nội dung khác
    r = await c.call('nhip_set_explain', { sessionId: id, exerciseId: 'p5', explains: [{ no: 101, text: 'Lời giải khác.' }, { no: 102, text: 'Có mốc bắt đầu (2019) nên dùng **since**.' }] });
    assert.deepEqual([r.structuredContent.kept, r.structuredContent.added, r.structuredContent.missing], [[101], [102], []]);
    assert.equal(sj().exercises[0].questions[0].explain, text101);
    assert.match(r.structuredContent.next.join(' '), /nhip_publish/);

    // Sai định dạng hoặc quá dài: không ghi gì
    const keep = fs.readFileSync(file, 'utf8');
    r = await c.call('nhip_set_explain', { sessionId: id, exerciseId: 'p5', explains: [{ no: 103, text: 'x'.repeat(2001) }] });
    assert.ok(r.isError, 'lời giải quá 2000 ký tự bị từ chối');
    r = await c.call('nhip_set_explain', { sessionId: id, exerciseId: 'khong-co', explains: [{ no: 101, text: 'x' }] });
    assert.ok(r.isError, 'bài không có');
    assert.equal(fs.readFileSync(file, 'utf8'), keep, 'session.json giữ nguyên');

    // Đóng gói được, không còn lưu ý thiếu lời giải (câu 103 chưa có đáp án: chờ giáo viên)
    r = await c.call('nhip_publish');
    assert.ok(!r.isError, r.content[0].text);
    r = await c.call('nhip_get_session', { id });
    assert.equal(r.structuredContent.errors.length, 0);
    assert.ok(!r.structuredContent.warnings.some((w) => /chưa có "explain"/.test(w)), JSON.stringify(r.structuredContent.warnings));

    // Đáp án trợ lý tự mang tiền tố trợ lý trước lời giải
    r = await c.call('nhip_set_answers', { sessionId: id, exerciseId: 'p5', key: '103 C', source: 'tro-ly' });
    assert.ok(!r.isError, r.content[0].text);
    r = await c.call('nhip_set_explain', { sessionId: id, exerciseId: 'p5', explains: [{ no: 103, text: 'Giờ giấc dùng **at**.' }] });
    assert.match(sj().exercises[0].questions[2].explain, /^\(Đáp án do trợ lý đề xuất.*Giờ giấc dùng \*\*at\*\*\./s);
  } finally {
    await c.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('MCP: nhip_lookup_word tra lõi offline (chỉ đọc), trả khối dict đúng schema; online: true chỉ khi được gọi rõ (mạng giả)', { timeout: 60000 }, async () => {
  const { dir, root } = tmpProject();
  const { serializeCore } = await import('../lib/dict-core.mjs');
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'data', 'tu-dien-loi.js'), serializeCore({ v: 1, w: {
    record: { p: ['n', 'v'], f: { pl: 'records', pa: 'recorded', ing: 'recording', s: 'records' }, g: { n: ['anything providing permanent evidence'], v: ['make a record of'] }, l: { c: 'A2', gb: 1089 }, pr: { us: ['ˈrekərd'] } },
  } }));
  const fixture = path.join(dir, 'mang.json');
  fs.writeFileSync(fixture, JSON.stringify({ en: { record: '==English==\n===Noun===\n{{en-noun}}\n# An item of [[information]].\n' }, vi: { record: '{{-eng-}}\n{{-noun-}}\n# [[hồ sơ]]\n' }, datamuse: {} }));
  const c = client(root, { NHIP_NET_FIXTURE: fixture });
  try {
    const tool = (await c.req('tools/list')).result.tools.find((t) => t.name === 'nhip_lookup_word');
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.match(tool.description, /CHỈ dùng khi người học đã đồng ý/);
    let r = await c.call('nhip_lookup_word', { word: 'records', pos: 'n' });
    assert.ok(!r.isError, r.content[0].text);
    const s = r.structuredContent;
    assert.deepEqual([s.lemma, s.online, s.dict.senses[0], s.dict.forms.source, s.dict.level], ['record', false, { pos: 'n', en: 'anything providing permanent evidence', source: 'oewn' }, 'agid', { cefr: 'A2', gb: 1089 }]);
    assert.match(s.message, /dạng của "record"/);
    assert.ok(!fs.existsSync(path.join(root, '.tmp', 'dict-cache.json')), 'offline: không gọi mạng, không ghi gì');
    r = await c.call('nhip_lookup_word', { word: 'record', pos: 'n', online: true });
    assert.ok(r.structuredContent.online);
    assert.ok(r.structuredContent.dict.senses.some((x) => x.source === 'vi-wiktionary' && x.vi === 'hồ sơ'));
    r = await c.call('nhip_lookup_word', { word: 'zzzz' });
    assert.match(r.structuredContent.message, /Không có "zzzz"/);
    // pos rõ: chỉ nghĩa đúng từ loại; không có nghĩa nào đúng thì trả tất cả kèm lời nhắc; pos rỗng: mọi từ loại
    r = await c.call('nhip_lookup_word', { word: 'record', pos: 'v' });
    assert.deepEqual(r.structuredContent.dict.senses.map((x) => x.pos), ['v']);
    assert.ok(!r.structuredContent.next.some((x) => /không có nghĩa nào/.test(x)));
    r = await c.call('nhip_lookup_word', { word: 'record', pos: 'adj' });
    assert.deepEqual(r.structuredContent.dict.senses.map((x) => x.pos), ['n', 'v']);
    assert.ok(r.structuredContent.next.some((x) => /pos "adj" không có nghĩa nào trong từ điển \(chỉ có n, v\)/.test(x)), r.structuredContent.next.join(' | '));
    r = await c.call('nhip_lookup_word', { word: 'record' });
    assert.deepEqual(r.structuredContent.dict.senses.map((x) => x.pos), ['n', 'v']);
    assert.ok(r.structuredContent.next.some((x) => /nhiều từ loại/.test(x)));
    // Tệp khoá Datamuse (du-lieu/.datamuse-key của bản sao) sai dạng: nhắc cách ghi, không bao giờ in nội dung tệp
    fs.mkdirSync(path.join(root, 'du-lieu'), { recursive: true });
    fs.writeFileSync(path.join(root, 'du-lieu', '.datamuse-key'), 'BI-MAT-SECRET có dấu cách\n');
    r = await c.call('nhip_lookup_word', { word: 'record', pos: 'n', online: true });
    assert.match(r.structuredContent.message, /tệp khoá Datamuse \(du-lieu\/\.datamuse-key\) sai dạng/);
    assert.ok(!JSON.stringify(r).includes('BI-MAT-SECRET'));
  } finally {
    await c.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('MCP: "params": null không làm initialize, prompts/get, resources/read treo; mọi yêu cầu đều được trả lời', { timeout: 60000 }, async () => {
  const { dir, root } = tmpProject();
  const c = client(root);
  try {
    const init = await c.raw('initialize', null);
    assert.notEqual(init, 'treo', 'initialize với params null phải có trả lời');
    assert.equal(init.result.serverInfo.name, 'nhip');
    const pr = await c.raw('prompts/get', null);
    assert.notEqual(pr, 'treo');
    assert.equal(pr.error.code, -32602);
    const rr = await c.raw('resources/read', null);
    assert.notEqual(rr, 'treo');
    assert.equal(rr.error.code, -32002);
    const tc = await c.raw('tools/call', null);
    assert.notEqual(tc, 'treo');
    assert.equal(tc.error.code, -32602);
    assert.ok((await c.raw('ping', null)).result, 'máy chủ vẫn chạy');
  } finally {
    await c.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('MCP --chi-doc (Claude Code trong dự án): chỉ còn tool được phép sẵn và nhip_learner_insights; mọi chỉ dẫn trỏ tới lệnh, không nhắc tool ghi', { timeout: 60000 }, async () => {
  const { dir, root } = tmpProject();
  const c = client(root, {}, ['--chi-doc']);
  try {
    const init = await c.req('initialize', { protocolVersion: '2025-06-18' });
    assert.match(init.result.instructions, /node tools\/content\.mjs/);
    const tools = (await c.req('tools/list')).result.tools;
    assert.deepEqual(tools.map((t) => t.name), ['nhip_status', 'nhip_list_sessions', 'nhip_get_session', 'nhip_learner_insights']);
    assert.ok(tools.every((t) => t.annotations.readOnlyHint === true));

    // Tool bị ẩn mà vẫn gọi: không ghi gì, lỗi nêu đúng lệnh thay thế
    const r = await c.call('nhip_create_session', { date: '2026-10-01', title: 'Thử' });
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /node tools\/content\.mjs new/);
    const ex = await c.call('nhip_set_explain', { sessionId: '2026-10-01-thu', exerciseId: 'p5', explains: [{ no: 101, text: 'x' }] });
    assert.equal(ex.isError, true, 'tool ghi lời giải cũng ẩn ở --chi-doc');
    assert.match(ex.content[0].text, /node tools\/content\.mjs explain/);
    assert.deepEqual(fs.readdirSync(path.join(root, 'content', 'sessions')), []);

    // Gợi ý bước tiếp và prompt không dẫn tới tool đã ẩn
    const inbox = path.join(root, 'content', '_inbox', '2026-10-01');
    fs.mkdirSync(inbox, { recursive: true });
    fs.writeFileSync(path.join(inbox, 'btvn.txt'), '101. The report is due ___ Friday.\n');
    const st = await c.call('nhip_status');
    assert.ok(st.structuredContent.next.length);
    assert.deepEqual(JSON.parse(st.content[0].text), st.structuredContent, 'text vẫn là đúng JSON của structuredContent');
    const texts = [init.result.instructions, st.structuredContent.next.join(' ')];
    for (const p of (await c.req('prompts/list')).result.prompts) texts.push((await c.req('prompts/get', { name: p.name })).result.messages[0].content.text);
    for (const t of tools) texts.push(t.description);
    const hidden = /nhip_(read_material|create_session|save_draft|set_answers|set_explain|publish|lookup_word|create_dictation|create_mock|fill_mock)/;
    for (const t of texts) assert.doesNotMatch(t, hidden);
  } finally {
    await c.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('.mcp.json của dự án chạy nhip với --chi-doc, và mọi tool nó đưa ra đều được phép sẵn (trừ nhip_learner_insights: đọc dữ liệu học, phải hỏi)', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, '.mcp.json'), 'utf8')).mcpServers.nhip;
  assert.deepEqual(cfg.args, ['tools/mcp-server.mjs', '--chi-doc']);
  const allow = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude', 'settings.json'), 'utf8')).permissions.allow;
  assert.deepEqual(allow.filter((x) => x.startsWith('mcp__nhip__')).sort(), ['mcp__nhip__nhip_get_session', 'mcp__nhip__nhip_list_sessions', 'mcp__nhip__nhip_status']);
});

test('MCP thường (không phải lượt soạn của ứng dụng): từ mới có ví dụ lấy từ câu bài tập thì bỏ ví dụ; chỉ dẫn nhắc viết explain ngay khi lưu', { timeout: 60000 }, async () => {
  const { dir, root } = tmpProject();
  const c = client(root);
  try {
    const save = (await c.req('tools/list')).result.tools.find((t) => t.name === 'nhip_save_draft');
    assert.match(save.description, /"explain" tiếng Việt cho từng câu NGAY trong lần lưu này/);
    const made = await c.call('nhip_create_session', { date: '2026-10-01', title: 'Part 5' });
    const r = await c.call('nhip_save_draft', {
      sessionId: made.structuredContent.id,
      vocab: [{ word: 'report', meaning: 'báo cáo', example: 'The report is due by Friday.' }, { word: 'friday', meaning: 'thứ Sáu', example: 'We meet every Friday.' }],
      exercises: [{ id: 'p5', title: 'Bài', kind: 'homework', scope: '5', passages: [{ id: 'pb', text: 'x' }], questions: [{ id: 'q1', no: 101, prompt: 'The report is due ___ Friday.', options: ['by', 'until', 'within', 'since'], answer: null }] }],
    });
    assert.ok(!r.isError, r.content[0].text);
    assert.deepEqual(r.structuredContent.examplesDropped, ['report']);
    const s = JSON.parse(fs.readFileSync(path.join(root, 'content', 'sessions', made.structuredContent.id, 'session.json'), 'utf8'));
    assert.deepEqual(s.vocab.map((v) => v.example), [undefined, 'We meet every Friday.']);
  } finally { await c.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('MCP: view "explain" và nhip_set_explain chịu được đoạn văn có tiêu đề ###, tiền tố trợ lý tự gõ, đề thiếu, parts ngược, lô quá lớn', { timeout: 120000 }, async () => {
  const { dir, root } = tmpProject();
  const c = client(root);
  try {
    let r = await c.call('nhip_create_session', { date: '2026-10-02', title: 'Part 7 và phiếu', parts: [7] });
    const id = r.structuredContent.id;
    const file = path.join(root, 'content', 'sessions', id, 'session.json');
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    const PRE = '(Đáp án do trợ lý đề xuất, hãy đối chiếu với giáo viên.) ';
    j.exercises = [
      { id: 'p7', title: 'Part 7', kind: 'homework', scope: '7',
        passages: [{ id: 'pa', text: '### Văn bản 1: E-mail\nHello.\n### Văn bản 2: Lịch trình\n9 a.m.' }],
        questions: [
          { id: 'a', no: 176, part: '7', passage: 'pa', prompt: 'Why?', options: ['x', 'y', 'z', 'w'], answer: 'A', answerSource: 'nguoi-hoc' },
          { id: 'b', no: 177, part: '7', passage: 'pa', prompt: 'When?', options: ['x', 'y', 'z', 'w'], answer: 'B', answerSource: 'tro-ly', explain: PRE.trim() },
        ] },
      { id: 'phieu', title: 'Phiếu', kind: 'homework', scope: '5', passages: [{ id: 'pb', text: 'x' }], questions: [{ id: 'q1', no: 101, part: '5', choices: 4, passage: 'pb', answer: 'B', answerSource: 'nguoi-hoc' }] },
    ];
    fs.writeFileSync(file, JSON.stringify(j, null, 2));
    r = await c.call('nhip_get_session', { id, view: 'explain', exerciseId: 'p7' });
    assert.ok(!r.isError, r.content[0].text);
    assert.deepEqual([r.structuredContent.missing, r.structuredContent.shown], [[176, 177], [176, 177]], 'tiêu đề ### trong đoạn văn không phải câu');
    assert.match(r.structuredContent.message, /### Văn bản 2: Lịch trình/);
    r = await c.call('nhip_get_session', { id, view: 'explain', exerciseId: 'p7', parts: '7-5' });
    assert.ok(r.isError, 'parts ngược bị từ chối');
    // Câu không có đề và lựa chọn: cảnh báo đề nằm trong PDF/ảnh
    r = await c.call('nhip_get_session', { id, view: 'explain', exerciseId: 'phieu' });
    assert.match(r.structuredContent.message, /không có đề/);
    assert.match(r.structuredContent.next.join(' '), /nhip_read_material|nhip_fill_mock/);
    // Tiền tố trợ lý tự gõ không thành tiền tố kép; chỉ có tiền tố thì là trống
    r = await c.call('nhip_set_explain', { sessionId: id, exerciseId: 'p7', explains: [{ no: 177, text: PRE.trim() }] });
    assert.ok(r.isError, 'chỉ có tiền tố = lời giải trống');
    r = await c.call('nhip_set_explain', { sessionId: id, exerciseId: 'p7', explains: [{ no: 177, text: PRE + 'Chọn B vì …' }] });
    assert.ok(!r.isError, r.content[0].text);
    const ex = JSON.parse(fs.readFileSync(file, 'utf8')).exercises[0].questions[1].explain;
    assert.equal(ex.split('Đáp án do trợ lý').length, 2, ex);
    // Lô trùng số câu: thông báo gọn
    r = await c.call('nhip_set_explain', { sessionId: id, exerciseId: 'p7', explains: Array.from({ length: 300 }, () => ({ no: 176, text: 'x' })) });
    assert.ok(r.isError);
    assert.ok(r.content[0].text.length < 1500, `thông báo dài ${r.content[0].text.length}`);
  } finally {
    await c.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('MCP --chi-doc: chỉ dẫn của view "explain" nói viết tệp .txt rồi chạy lệnh explain, không nhắc explains', { timeout: 60000 }, async () => {
  const { dir, root } = tmpProject();
  const c = client(root, {}, ['--chi-doc']);
  try {
    const sid = '2026-10-03-chi-doc';
    fs.mkdirSync(path.join(root, 'content', 'sessions', sid), { recursive: true });
    fs.writeFileSync(path.join(root, 'content', 'sessions', sid, 'lesson.md'), '# t\n');
    fs.writeFileSync(path.join(root, 'content', 'sessions', sid, 'session.json'), JSON.stringify({ id: sid, date: '2026-10-03', title: 't', exercises: [{ id: 'p5', title: 'P5', kind: 'homework', scope: '5', questions: [{ id: 'q1', no: 101, part: 5, prompt: 'p ___', options: ['a', 'b', 'c', 'd'], answer: 'A', answerSource: 'nguoi-hoc' }] }] }));
    const r = await c.call('nhip_get_session', { id: sid, view: 'explain', exerciseId: 'p5' });
    assert.ok(!r.isError, r.content[0].text);
    const next = r.structuredContent.next.join(' ');
    assert.match(next, /node tools\/content\.mjs explain/);
    assert.doesNotMatch(next, /explains/);
  } finally {
    await c.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
