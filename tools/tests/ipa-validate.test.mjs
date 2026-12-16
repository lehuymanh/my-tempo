/**
 * Validator nội dung gọi validateIpa (docs/luu-tru/ke-hoach-v3.md mục 0.2, tồn đọng 5): phiên âm của từ vựng ("ipa", "ipa2") sai ký
 * hiệu hoặc thiếu trọng âm thành lưu ý ▲, không bao giờ thành lỗi ✖, và không bao giờ bị sửa (phiên âm của tài liệu là của
 * giáo viên: chỉ báo). Hàm kiểm tra chạy trực tiếp; lệnh validate, build và hook chạy trên bản sao tạm của dự án
 * (tools/tests/mock-env.mjs). Không gọi mạng.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { check, loadAll, ROOT, PATHS } from '../lib/content.mjs';
import { validateIpa } from '../lib/ipa.mjs';
import { tmpProject, cliAt } from './mock-env.mjs';

const clone = (o) => JSON.parse(JSON.stringify(o));
const entryOf = (vocab, id = '2026-10-02-tu-vung') => ({
  id, dir: path.join(ROOT, 'content', 'sessions', id), json: { date: '2026-10-02', title: 'Từ vựng cuộc họp', vocab }, lesson: 'Nội dung', errors: [], warnings: [],
});
const run = (vocab) => check([entryOf(vocab)])[0];
/** Lưu ý về phiên âm của một mục (lời nhắn bắt đầu bằng vị trí /vocab/N/ipa hoặc ipa2). */
const ipaWarnings = (e) => e.warnings.filter((w) => /^\/vocab\/\d+\/ipa2?: phiên âm "/.test(w.msg));
const where = (w) => w.msg.slice(0, w.msg.indexOf(':'));

test('Validator phiên âm: ký hiệu sai thành lưu ý ▲ (không bao giờ lỗi ✖), kèm cách sửa và "chỉ báo, không tự sửa"', () => {
  const e = run([
    { word: 'record', meaning: 'hồ sơ', ipa: '/ˈrɛkərd/' },          // ɛ không có trong bảng (quy ước: e)
    { word: 'hotel', meaning: 'khách sạn', ipa: "/hoʊ'tel/" },        // ' thay cho ˈ
    { word: 'agenda', meaning: 'chương trình', ipa: '/əˈdʒendə/' },    // đúng
    { word: 'vase', meaning: 'bình', ipa: '/vɑːz/' },                  // đúng (một âm tiết)
    { word: 'budget', meaning: 'ngân sách', ipa: '/ˈbʌdʒɪt:/' },       // : thay cho ː
  ]);
  assert.deepEqual(e.errors, [], 'phiên âm sai chỉ là lưu ý, không chặn build');
  const w = ipaWarnings(e);
  assert.deepEqual(w.map(where), ['/vocab/0/ipa', '/vocab/1/ipa', '/vocab/4/ipa']);
  assert.match(w[0].msg, /^\/vocab\/0\/ipa: phiên âm "\/ˈrɛkərd\/": ký hiệu ngoài bảng phiên âm: ɛ\./);
  assert.match(w[1].msg, /ký tự không dùng trong phiên âm: ' \(trọng âm viết ˈ ˌ, dấu dài viết ː\)/);
  assert.match(w[2].msg, /ký tự không dùng trong phiên âm: :/);
  for (const x of w) {
    assert.match(x.msg, /Sửa "ipa" theo quy ước kiểu Oxford Learner's, hoặc xoá nếu không chắc/, 'có cách sửa');
    assert.match(x.msg, /chỉ báo, không tự sửa phiên âm của tài liệu\)$/, 'ghi rõ chỉ báo');
    assert.ok(x.file && /session\.json$/.test(x.file), 'lưu ý có tên tệp');
  }
});

test('Validator phiên âm: thiếu trọng âm ở từ nhiều âm tiết, hai trọng âm chính, dấu trọng âm cuối từ đều là lưu ý ▲', () => {
  const e = run([
    { word: 'invoice', meaning: 'hoá đơn', ipa: '/ɪnvɔɪs/' },
    { word: 'reimburse', meaning: 'hoàn tiền', ipa: '/ˈriːˈɪmbɜːs/' },
    { word: 'deadline', meaning: 'hạn chót', ipa: '/dedˈ/' },
    { word: 'despite', meaning: 'mặc dù', ipa: '/dɪˈspaɪt/' },
    { word: 'take into account', meaning: 'xem xét', ipa: '/teɪk ɪntuː əˈkaʊnt/' },
  ]);
  assert.deepEqual(e.errors, []);
  const w = ipaWarnings(e);
  assert.deepEqual(w.map(where), ['/vocab/0/ipa', '/vocab/1/ipa', '/vocab/2/ipa']);
  assert.match(w[0].msg, /từ nhiều âm tiết cần đúng một trọng âm chính ˈ/);
  assert.match(w[1].msg, /có hơn một trọng âm chính ˈ trong một từ/);
  assert.match(w[2].msg, /dấu trọng âm phải đứng trước một nguyên âm/);
});

test('Validator phiên âm: lỗi ký hiệu lẫn lỗi trọng âm của cùng một phiên âm gộp thành một lưu ý; ipa2 kiểm riêng, ghi đúng "ipa2"', () => {
  const e = run([
    { word: 'conference', meaning: 'hội nghị', ipa: "/'kɒnfərəns/", ipa2: '/ˈkɒnfərəns/' },
    { word: 'agenda', meaning: 'chương trình', ipa: '/əˈdʒendə/', ipa2: '/əˈdʒɛndə/' },
  ]);
  assert.deepEqual(e.errors, []);
  const w = ipaWarnings(e);
  assert.deepEqual(w.map(where), ['/vocab/0/ipa', '/vocab/1/ipa2']);
  assert.match(w[0].msg, /ký tự không dùng trong phiên âm: '.*; từ nhiều âm tiết cần đúng một trọng âm chính ˈ/);
  assert.match(w[1].msg, /ký hiệu ngoài bảng phiên âm: ɛ\. Sửa "ipa2" theo quy ước/);
});

test('Validator phiên âm: phiên âm đúng (giọng Mỹ, giọng Anh, cụm từ, ipa2) không bị ▲; phiên âm trống hoặc không có thì bỏ qua', () => {
  const e = run([
    { word: 'quarterly', meaning: 'hằng quý', ipa: '/ˈkwɔːrtərli/', ipa2: '/ˈkwɔːtəli/' },
    { word: 'despite', meaning: 'mặc dù', ipa: '/dɪˈspaɪt/' },
    { word: 'host', meaning: 'chủ trì', ipa: '/hoʊst/', ipa2: '/həʊst/' },
    { word: 'reimburse', meaning: 'hoàn tiền', ipa: '/ˌriːɪmˈbɜːs/' },
    { word: 'renovation', meaning: 'cải tạo', ipa: '/ˌrenəˈveɪʃn/', ipaSource: 'wiktionary' },
    { word: 'take into account', meaning: 'xem xét', ipa: '/teɪk ɪntuː əˈkaʊnt/' },
    { word: 'itinerary', meaning: 'lịch trình', ipa: '' },
    { word: 'venue', meaning: 'địa điểm' },
  ]);
  assert.deepEqual(e.errors, []);
  assert.deepEqual(ipaWarnings(e), []);
  assert.deepEqual(e.warnings.filter((w) => /phiên âm/.test(w.msg)), []);
});

test('Validator phiên âm: phiên âm tự lấy (ipaSource wiktionary) được gợi ý chạy lại lệnh ipa; phiên âm của tài liệu thì chỉ báo', () => {
  const e = run([
    { word: 'invoice', meaning: 'hoá đơn', ipa: '/ɪnvɔɪs/', ipaSource: 'wiktionary' },
    { word: 'invoice2', meaning: 'hoá đơn', ipa: '/ˈɪnvɔɪs/', ipa2: '/ɪnvɔɪs/', ipa2Source: 'wiktionary' },
    { word: 'budget', meaning: 'ngân sách', ipa: '/bʌdʒɪt/' },
  ]);
  const w = ipaWarnings(e);
  assert.deepEqual(w.map(where), ['/vocab/0/ipa', '/vocab/1/ipa2', '/vocab/2/ipa']);
  assert.match(w[0].msg, /\(phiên âm tự lấy: chạy lại lệnh ipa với --overwrite, hoặc sửa tay\)$/);
  assert.match(w[1].msg, /\(phiên âm tự lấy: chạy lại lệnh ipa với --overwrite, hoặc sửa tay\)$/);
  assert.match(w[2].msg, /\(chỉ báo, không tự sửa phiên âm của tài liệu\)$/);
});

test('Validator phiên âm: chỉ báo, không bao giờ sửa phiên âm (từ vựng, nguồn, ipa2 giữ nguyên từng ký tự)', () => {
  const vocab = [
    { word: 'record', meaning: 'hồ sơ', ipa: '/ˈrɛkərd/', ipaSource: 'wiktionary', ipa2: "/'rekɔːd/", ipa2Source: 'wiktionary' },
    { word: 'invoice', meaning: 'hoá đơn', ipa: ' /ɪnvɔɪs/ ' },
  ];
  const before = clone(vocab);
  const entry = entryOf(vocab);
  const jsonBefore = clone(entry.json);
  const [e] = check([entry]);
  assert.equal(ipaWarnings(e).length, 3, 'cả ba phiên âm sai đều được báo');
  assert.deepEqual(vocab, before);
  assert.deepEqual(entry.json, jsonBefore);
  assert.equal(entry.json.vocab[1].ipa, ' /ɪnvɔɪs/ ', 'cả khoảng trắng thừa giữ nguyên');
});

test('Validator phiên âm: bài mẫu content/examples/ giữ 0 lỗi, 0 lưu ý; mọi phiên âm của mẫu qua validateIpa không vấn đề', () => {
  const entries = check(loadAll(PATHS.examples));
  assert.ok(entries.length >= 5);
  assert.deepEqual(entries.flatMap((e) => e.errors), []);
  assert.deepEqual(entries.flatMap((e) => e.warnings), []);
  const ipas = entries.flatMap((e) => (e.json.vocab || []).flatMap((v) => [v.ipa, v.ipa2].filter(Boolean).map((x) => [v.word, x])));
  assert.ok(ipas.length >= 4, `mẫu có phiên âm để kiểm (${ipas.length})`);
  for (const [word, ipa] of ipas) assert.deepEqual(validateIpa(ipa, '', { word }), [], `${word} ${ipa}`);
});

// Bản sao eval (tools/evals/grade.mjs setup) cố ý không có tools/evals/ (golden, fixtures): test quét chúng thì bỏ qua
const NO_EVALS = !fs.existsSync(path.join(ROOT, 'tools', 'evals', 'grade.mjs')) && 'bản sao eval không có tools/evals/';

test('Validator phiên âm: mọi buổi trong tools/evals/golden/ và tools/evals/fixtures/sessions/ không có lưu ý phiên âm (selftest chấm validate 0 lưu ý)', { skip: NO_EVALS }, () => {
  const bases = [path.join(ROOT, 'tools', 'evals', 'fixtures', 'sessions')];
  const golden = path.join(ROOT, 'tools', 'evals', 'golden');
  for (const d of fs.readdirSync(golden, { withFileTypes: true })) if (d.isDirectory()) bases.push(path.join(golden, d.name, 'content', 'sessions'));
  let seen = 0, sessions = 0;
  for (const base of bases) {
    const entries = loadAll(base);
    sessions += entries.length;
    for (const e of check(entries)) {
      seen += (e.json.vocab || []).reduce((n, v) => n + [v.ipa, v.ipa2].filter(Boolean).length, 0);
      assert.deepEqual(ipaWarnings(e), [], `${path.relative(ROOT, e.dir)}`);
    }
  }
  assert.ok(sessions >= 10, `đã quét ${sessions} buổi`);
  assert.ok(seen >= 9, `đã kiểm ${seen} phiên âm của golden và fixtures (bộ chấm không bị lưu ý phiên âm nào)`);
});

test('CLI validate, build, hook: in ▲ về phiên âm sai trên bản sao tạm, mã thoát 0 (lưu ý không chặn), không sửa session.json', { timeout: 120000 }, () => {
  const p = tmpProject('nhip-ipa-val-');
  try {
    const id = '2026-10-03-tu-vung-cuoc-hop';
    const dir = path.join(p.root, 'content', 'sessions', id);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'session.json');
    fs.writeFileSync(file, `${JSON.stringify({ date: '2026-10-03', title: 'Từ vựng cuộc họp', vocab: [
      { word: 'record', meaning: 'hồ sơ', ipa: '/ˈrɛkərd/' },
      { word: 'agenda', meaning: 'chương trình', ipa: '/əˈdʒendə/' },
      { word: 'invoice', meaning: 'hoá đơn', ipa: '/ɪnvɔɪs/' },
    ] }, null, 2)}\n`);
    fs.writeFileSync(path.join(dir, 'lesson.md'), '# Từ vựng cuộc họp\n\nGhi chú của lớp.\n');
    const before = fs.readFileSync(file, 'utf8');
    const cli = cliAt(p.root);

    let r = cli(['validate']);
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /▲ lưu ý .*session\.json {2}\/vocab\/0\/ipa: phiên âm "\/ˈrɛkərd\/": ký hiệu ngoài bảng phiên âm: ɛ\./);
    assert.match(r.stdout, /▲ lưu ý .*session\.json {2}\/vocab\/2\/ipa: phiên âm "\/ɪnvɔɪs\/": từ nhiều âm tiết cần đúng một trọng âm chính ˈ\./);
    assert.doesNotMatch(r.stdout, /\/vocab\/1\//, 'phiên âm đúng không bị báo');
    assert.match(r.stdout, /1 buổi · 0 lỗi · 2 lưu ý/);

    r = cli(['build']);
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /▲ lưu ý .*\/vocab\/0\/ipa: phiên âm/);
    assert.match(r.stdout, /✔ data\/content\.js · 1 buổi · 3 từ/);

    // Hook sau khi sửa tệp trong content/: ngữ cảnh một dòng, kèm lưu ý đầu tiên
    const h = spawnSync(process.execPath, [path.join(p.root, 'tools', 'content.mjs'), 'hook'], {
      cwd: p.root, encoding: 'utf8', input: JSON.stringify({ tool_input: { file_path: file } }), env: { ...process.env, NHIP_TODAY: '2026-10-02', NO_COLOR: '1' },
    });
    assert.equal(h.status, 0, `${h.stdout}${h.stderr}`);
    const ctx = JSON.parse(h.stdout).hookSpecificOutput.additionalContext;
    assert.match(ctx, /^✔ build · 1 buổi · 3 từ · 0 bài · 0 câu · 2 lưu ý: /);
    assert.match(ctx, /phiên âm "\/ˈrɛkərd\/"/);

    assert.equal(fs.readFileSync(file, 'utf8'), before, 'không lệnh nào sửa session.json');
  } finally { p.rm(); }
});
