/**
 * Bộ kiểm thử hồi quy Chặng P4 (Nhịp TOEIC v2.0.0):
 *   1. P4.1 — TA.swMarker (lõi thuần đánh mốc video: add/edge/nudge/remove, countdownPlan,
 *      questionSegments, applySuggestion, mergeSplit, validateDraft, buildTimingPayload, HistoryStack);
 *   2. P4.2 — tools/lib/cloud-backup.mjs (kiểm đường dẫn an toàn, gợi ý thư mục, ghi nguyên tử
 *      nhip-*.db / .json / noi-viet-*.sqlite3, xoay vòng không đụng tệp lạ) + API /api/backup-sync*
 *      trên tools/server.mjs (giữ chặt Host/Origin/cookie/X-Nhip) + TA.backup.saveToDirectoryHandle;
 *   3. P4.3 — migrateLegacyGraderData (ADR-006 Q9), gỡ web/static & toeic-coach-skill, gói v2.0.0.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { collect } from '../package.mjs';
import { migrateLegacyGraderData } from '../install.mjs';
import {
  CONFIG_NAME,
  BACKUP_FILE_RE,
  validateSyncDir,
  detectCloudDirs,
  rotateBackups,
  readSyncConfig,
  writeSyncConfig,
  runCloudBackup,
} from '../lib/cloud-backup.mjs';

let sqliteMod = null;
try { sqliteMod = await import('node:sqlite'); } catch { sqliteMod = null; }
const skipSqlite = sqliteMod ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const dbMod = sqliteMod ? await import('../lib/db.mjs') : null;
const srvMod = sqliteMod ? await import('../server.mjs') : null;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmpDir = (prefix) => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), prefix));
const rmSafe = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
const clone = (v) => JSON.parse(JSON.stringify(v));

function loadVm(files) {
  const window = { addEventListener() {}, removeEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window,
    console,
    Intl,
    Date,
    Math,
    JSON,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    Blob: class {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { hash: '', protocol: 'file:' },
  });
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  return window.TA;
}

// =============================================================================
// 1. P4.1 — TA.swMarker (pure domain)
// =============================================================================
test('P4.1 TA.swMarker: tạo draft 11 câu, thêm/chỉnh/nhích/xoá đoạn và kiểm chồng chéo', () => {
  const TA = loadVm(['js/core/namespace.js', 'js/domain/sw-marker.js']);
  const M = TA.swMarker;
  assert.ok(M, 'TA.swMarker phải được xuất');
  assert.equal(M.fmtTime(65.24), '1:05.2');
  assert.equal(M.fmtTime(-4), '0:00.0');

  let d = M.createDraft(M.DEFAULT_STRUCTURE, null, 'Đề thử 1');
  assert.equal(d.title, 'Đề thử 1');
  assert.equal(Object.keys(d.items).length, 11);
  assert.equal(M.questionStatus(d.items['1']), 'missing');

  // Từ chối đoạn ngắn hơn 0.1s hoặc kết thúc <= bắt đầu
  assert.equal(M.addSegment(d, 1, 'play', 10, 10).ok, false);
  assert.equal(M.addSegment(d, 1, 'play', 10, 10.05).ok, false);

  let r = M.addSegment(d, 1, 'play', 20, 35);
  assert.equal(r.ok, true);
  d = r.draft;
  r = M.addSegment(d, 1, 'play', 5, 15);
  assert.equal(r.ok, true);
  d = r.draft;
  assert.deepEqual(clone(d.items['1'].play), [[5, 15], [20, 35]], 'tự sắp xếp tăng dần theo start');

  // Nhích cạnh +0.5s và kiểm từ chối co nhỏ < 0.1s
  r = M.nudgeSegment(d, 1, 'play', 0, 1, 0.5);
  assert.equal(r.ok, true);
  d = r.draft;
  assert.deepEqual(clone(d.items['1'].play[0]), [5, 15.5]);
  assert.equal(M.setSegmentEdge(d, 1, 'play', 0, 1, 5.05).ok, false);

  // Xoá đoạn
  r = M.removeSegment(d, 1, 'play', 1);
  assert.equal(r.ok, true);
  d = r.draft;
  assert.deepEqual(clone(d.items['1'].play), [[5, 15.5]]);
  assert.equal(M.questionStatus(d.items['1']), 'ok');
});

test('P4.1 TA.swMarker: countdownPlan, questionSegments, applySuggestion, mergeSplit, validate & History', () => {
  const TA = loadVm(['js/core/namespace.js', 'js/domain/sw-marker.js']);
  const M = TA.swMarker;

  let d = M.createDraft(M.DEFAULT_STRUCTURE, null, 'ETS Video');
  // reading_video_start chỉ cho câu 8
  assert.equal(M.setCountdown(d, 1, 'reading_video_start', 10).ok, false);

  for (let q = 1; q <= 11; q++) {
    const base = (q - 1) * 40 + 5;
    d = M.addSegment(d, q, 'play', base, base + 25).draft;
  }
  d = M.setCountdown(d, 8, 'reading_video_start', 286).draft;
  d = M.setCountdown(d, 1, 'prep_video_start', 15).draft;

  const plan = M.countdownPlan([[5, 30]], 15, 45);
  assert.ok(plan);
  assert.equal(plan.shownS, 15);
  assert.equal(plan.topupS, 30);
  assert.equal(plan.cutAt, null);

  const cut = M.countdownPlan([[5, 70]], 15, 45);
  assert.equal(cut.cutAt, 60);

  // questionSegments cắt đuôi sau prep_video_start
  assert.deepEqual(clone(M.questionSegments(d.items['1'])), [[5, 15]]);

  // validateDraft hợp lệ với đủ 11 câu không chồng chéo
  d.timer_mask = { x: 0.4, y: 0.8, w: 0.2, h: 0.1 };
  const val = M.validateDraft(d);
  assert.equal(val.ok, true, JSON.stringify(val.errors));
  assert.equal(val.readyCount, 11);

  const payload = M.buildTimingPayload(d);
  assert.equal(payload.items.length, 11);
  assert.equal(payload.items[0].prep_video_start, 15);
  assert.equal(payload.items[7].reading_video_start, 286);
  assert.deepEqual(clone(payload.timer_mask), { x: 0.4, y: 0.8, w: 0.2, h: 0.1 });

  // applySuggestion giữ nguyên text, image và teacher_review người học đã có
  d.items['3'].image = 'assets/q3.png';
  d.items['3'].text = { question_text: 'Giữ nguyên chữ cũ' };
  d.items['3'].teacher_review = [[120, 130]];
  const suggested = M.applySuggestion(d, {
    items: [{ q: 3, play: [[85, 100]], sample_answer: [[102, 118]], prep_s: 45, resp_s: 30 }],
  }, M.DEFAULT_STRUCTURE);
  assert.equal(suggested.count, 1);
  assert.equal(suggested.draft.items['3'].image, 'assets/q3.png');
  assert.equal(suggested.draft.items['3'].text.question_text, 'Giữ nguyên chữ cũ');
  assert.deepEqual(clone(suggested.draft.items['3'].teacher_review), [[120, 130]]);
  assert.deepEqual(clone(suggested.draft.items['3'].play), [[85, 100]]);

  // mergeSplit chỉ điền chỗ còn trống
  const merged = M.mergeSplit(suggested.draft, [
    { q: 3, image: 'assets/other.png', text: { question_text: 'Không ghi đè', sample_answer_text: 'Mẫu mới' } },
  ]);
  assert.equal(merged.filled, 1);
  assert.equal(merged.draft.items['3'].text.question_text, 'Giữ nguyên chữ cũ');
  assert.equal(merged.draft.items['3'].text.sample_answer_text, 'Mẫu mới');

  // History stack undo / redo
  const hist = M.createHistory(3);
  assert.equal(hist.canUndo(), false);
  hist.push({ step: 1 });
  hist.push({ step: 2 });
  assert.equal(hist.canUndo(), true);
  assert.deepEqual(clone(hist.undo({ step: 3 })), { step: 2 });
  assert.equal(hist.canRedo(), true);
  assert.deepEqual(clone(hist.redo({ step: 2 })), { step: 3 });
});

// =============================================================================
// 2. P4.2 — Cloud-sync local folder backup & API
// =============================================================================
test('P4.2 validateSyncDir & detectCloudDirs: chặn đường dẫn nguy hiểm, chấp nhận thư mục an toàn', () => {
  const base = tmpDir('nhip-cloud-val-');
  const projRoot = path.join(base, 'repo');
  const dataDir = path.join(projRoot, 'du-lieu');
  const safeParent = path.join(base, 'OneDrive');
  const safeExisting = path.join(safeParent, 'Nhip-Sao-Luu');
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(safeExisting, { recursive: true });

    // Chuỗi rỗng -> hợp lệ (tắt sao lưu đồng bộ)
    assert.equal(validateSyncDir('', { root: projRoot, dataDir }).ok, true);

    // Chặn đường dẫn tương đối, UNC, .., ký tự điều khiển, .git/.ssh, thư mục hệ thống, root/dataDir
    const bads = [
      'relative/path',
      '\\\\server\\share\\backup',
      '//server/share/backup',
      `${safeParent}${path.sep}..${path.sep}escape`,
      `${safeExisting}\x00bad`,
      path.parse(safeExisting).root,
      path.join(safeParent, '.git'),
      path.join(safeParent, '.ssh'),
      projRoot,
      dataDir,
      path.join(dataDir, 'sub'),
      base, // thư mục cha trực tiếp chứa repo
      path.join(safeParent, 'khong-ton-tai-1', 'khong-ton-tai-2'),
    ];
    if (process.platform === 'win32') {
      bads.push('C:\\Windows', 'C:\\Windows\\Temp', 'C:\\Program Files\\Test');
    } else {
      bads.push('/etc', '/usr/local');
    }
    for (const b of bads) {
      const r = validateSyncDir(b, { root: projRoot, dataDir });
      assert.equal(r.ok, false, `phải từ chối đường dẫn: ${JSON.stringify(b)}`);
    }

    // Chấp nhận thư mục đã tồn tại hoặc thư mục con lá 1 cấp của thư mục cha đã tồn tại
    assert.equal(validateSyncDir(safeExisting, { root: projRoot, dataDir }).ok, true);
    const leaf = path.join(safeParent, 'Thu-Muc-Moi');
    assert.equal(validateSyncDir(leaf, { root: projRoot, dataDir }).ok, true);

    // detectCloudDirs chỉ đọc, khử trùng lặp
    const found = detectCloudDirs({
      env: { OneDrive: safeParent, OneDriveConsumer: safeParent },
      home: base,
    });
    assert.equal(found.length, 1);
    assert.equal(found[0].label, 'OneDrive');
    assert.equal(found[0].suggested, path.join(safeParent, 'Nhip-Sao-Luu'));
  } finally {
    rmSafe(base);
  }
});

test('P4.2 runCloudBackup & rotateBackups: ghi nguyên tử .db/.json/noi-viet.sqlite3 và giữ tệp lạ', { skip: skipSqlite }, async () => {
  const base = tmpDir('nhip-cloud-run-');
  const projRoot = path.join(base, 'repo');
  const dataDir = path.join(projRoot, 'du-lieu');
  const syncDir = path.join(base, 'OneDrive', 'Nhip-Sao-Luu');
  let h = null;
  try {
    fs.mkdirSync(path.join(dataDir, 'noi-viet'), { recursive: true });
    fs.mkdirSync(syncDir, { recursive: true });
    fs.writeFileSync(path.join(syncDir, 'ghi-chu-rieng.txt'), 'KHONG XOA');

    // Tạo DB Nhịp có dữ liệu + DB noi-viet/toeic.sqlite3 thật
    h = await dbMod.openDb(path.join(dataDir, 'nhip.db'));
    dbMod.importState(h, {
      version: 4,
      settings: { name: 'Minh' },
      sessions: [{ id: 's1', date: '2026-12-08', title: 'Buổi 1' }],
      vocab: [{ id: 'v1', word: 'agenda', meaning: 'chương trình' }],
      exercises: [],
      dictations: [],
      notes: [],
      daily: {},
      reviewLog: [],
    });

    const swPath = path.join(dataDir, 'noi-viet', 'toeic.sqlite3');
    const swDb = new sqliteMod.DatabaseSync(swPath);
    try {
      swDb.exec('CREATE TABLE demo (id INTEGER PRIMARY KEY, val TEXT); INSERT INTO demo (val) VALUES (\'ok\');');
    } finally {
      swDb.close();
    }

    writeSyncConfig(dataDir, { dir: syncDir, autoDaily: true, keep: 3 });
    assert.ok(fs.existsSync(path.join(dataDir, CONFIG_NAME)));

    // Ghi 4 ngày để kiểm xoay vòng giữ 3 bản
    for (const day of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']) {
      const out = runCloudBackup({ h, dataDir, root: projRoot, day, force: true, log: () => {} });
      assert.equal(out.ok, true, out.error);
      assert.equal(out.skipped, false);
    }

    // Chạy lại cùng ngày với force: false -> bỏ qua
    const skipOut = runCloudBackup({ h, dataDir, root: projRoot, day: '2026-12-04', force: false, log: () => {} });
    assert.equal(skipOut.ok, true);
    assert.equal(skipOut.skipped, true);

    const files = fs.readdirSync(syncDir).sort();
    assert.ok(files.includes('ghi-chu-rieng.txt'), 'tuyệt đối không xoá tệp không phải của Nhịp');
    assert.ok(!files.includes('nhip-2026-12-01.db'), 'đã xoay vòng xoá bản cũ vượt keep=3');
    assert.ok(files.includes('nhip-2026-12-04.db'));
    assert.ok(files.includes('nhip-2026-12-04.json'));
    assert.ok(files.includes('noi-viet-2026-12-04.sqlite3'));
    assert.ok(files.filter((f) => BACKUP_FILE_RE.test(f)).length === 9, '3 loại × 3 bản = 9 tệp');

    // Kiểm nội dung bản JSON và tệp cấu hình trạng thái
    const snap = JSON.parse(fs.readFileSync(path.join(syncDir, 'nhip-2026-12-04.json'), 'utf8'));
    assert.equal(snap.app, 'nhip-toeic');
    assert.equal(snap.data.vocab[0].word, 'agenda');
    const savedCfg = readSyncConfig(dataDir);
    assert.equal(savedCfg.lastStatus, 'ok');
    assert.ok(savedCfg.lastFiles.includes('noi-viet-2026-12-04.sqlite3'));

    // Xác minh rotateBackups trực tiếp không xoá tệp lạ
    assert.deepEqual(rotateBackups(syncDir, 3), []);
  } finally {
    try { h?.db?.close(); } catch { /* đã đóng */ }
    rmSafe(base);
  }
});

test('P4.2 server.mjs API /api/backup-sync*: bảo vệ cookie/Origin/X-Nhip và chạy sao lưu thật', { skip: skipSqlite }, async () => {
  const base = tmpDir('nhip-cloud-srv-');
  const projRoot = path.join(base, 'repo');
  const dataDir = path.join(projRoot, 'du-lieu');
  const syncDir = path.join(base, 'DriveBackup');
  fs.mkdirSync(projRoot, { recursive: true });
  fs.mkdirSync(syncDir, { recursive: true });
  fs.writeFileSync(path.join(projRoot, 'index.html'), '<!doctype html><head></head><body>ok</body>');

  const port = await new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
  const app = await srvMod.createServer({ root: projRoot, dataDir, port, log: () => {} });
  await new Promise((resolve) => app.server.listen(port, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${port}`;
  try {
    // Lấy cookie nhip_token_<cổng> từ GET /
    const home = await fetch(`${origin}/`);
    const cookie = String(home.headers.get('set-cookie') || '').split(';')[0];
    assert.match(cookie, new RegExp(`^nhip_token_${port}=`));

    const authHeaders = { Cookie: cookie, Origin: origin };
    // Thiếu cookie -> 401
    assert.equal((await fetch(`${origin}/api/backup-sync`)).status, 401);
    // Thiếu X-Nhip khi POST -> 403
    assert.equal((await fetch(`${origin}/api/backup-sync`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ dir: syncDir, autoDaily: true }),
    })).status, 403);
    // Origin lạ -> 403
    assert.equal((await fetch(`${origin}/api/backup-sync`, {
      method: 'POST',
      headers: { Cookie: cookie, Origin: 'https://evil.example', 'X-Nhip': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ dir: syncDir }),
    })).status, 403);

    // GET mặc định
    const get1 = await fetch(`${origin}/api/backup-sync`, { headers: authHeaders });
    assert.equal(get1.status, 200);
    const j1 = await get1.json();
    assert.equal(j1.ok, true);
    assert.equal(j1.config.dir, '');

    // POST đường dẫn cấm -> 400
    const badRes = await fetch(`${origin}/api/backup-sync`, {
      method: 'POST',
      headers: { ...authHeaders, 'X-Nhip': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ dir: '\\\\unc\\share\\bad', autoDaily: false }),
    });
    assert.equal(badRes.status, 400);

    // POST hợp lệ -> 200
    const okRes = await fetch(`${origin}/api/backup-sync`, {
      method: 'POST',
      headers: { ...authHeaders, 'X-Nhip': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ dir: syncDir, autoDaily: true }),
    });
    assert.equal(okRes.status, 200);
    assert.equal((await okRes.json()).config.dir, path.resolve(syncDir));

    // Nhập ít dữ liệu rồi chạy POST /api/backup-sync/run
    await fetch(`${origin}/api/import`, {
      method: 'POST',
      headers: { ...authHeaders, 'X-Nhip': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        app: 'nhip-toeic',
        data: { version: 4, settings: {}, sessions: [], vocab: [{ id: 'v1', word: 'budget', meaning: 'ngân sách' }], exercises: [] },
      }),
    });
    const runRes = await fetch(`${origin}/api/backup-sync/run`, {
      method: 'POST',
      headers: { ...authHeaders, 'X-Nhip': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ force: true }),
    });
    assert.equal(runRes.status, 200);
    const runJson = await runRes.json();
    assert.equal(runJson.ok, true);
    assert.equal(runJson.config.lastStatus, 'ok');
    assert.ok(fs.readdirSync(syncDir).some((f) => /^nhip-\d{4}-\d{2}-\d{2}\.json$/.test(f)));
  } finally {
    await app.close();
    rmSafe(base);
  }
});

test('P4.2 TA.backup.saveToDirectoryHandle: ghi JSON sao lưu bằng File System Access API trên file://', async () => {
  const TA = loadVm([
    'js/core/namespace.js',
    'js/core/utils.js',
    'js/core/events.js',
    'js/core/storage.js',
    'js/core/store.js',
    'js/domain/backup.js',
  ]);
  await TA.store.init();
  let writtenName = '';
  let writtenText = '';
  let closed = false;
  const fakeHandle = {
    name: 'OneDrive-Mock',
    async getFileHandle(name, opts) {
      assert.equal(opts.create, true);
      writtenName = name;
      return {
        async createWritable() {
          return {
            async write(chunk) { writtenText += String(chunk); },
            async close() { closed = true; },
          };
        },
      };
    },
  };
  const out = await TA.backup.saveToDirectoryHandle(fakeHandle, { includeFiles: false });
  assert.ok(out);
  assert.equal(closed, true);
  assert.match(writtenName, /^nhip-toeic-sao-luu-\d{4}-\d{2}-\d{2}\.json$/);
  const parsed = JSON.parse(writtenText);
  assert.equal(parsed.app, 'nhip-toeic');
  assert.equal(parsed.schema, 4);
  assert.ok(TA.store.get().settings.lastBackupAt);
});

// =============================================================================
// 3. P4.3 — migrateLegacyGraderData (Q9) & v2.0.0 Release Packaging
// =============================================================================
test('P4.3 migrateLegacyGraderData: chép một chiều không ghi đè, bỏ qua .tmp và giữ nguyên nguồn cũ', () => {
  const base = tmpDir('nhip-migrate-q9-');
  const legacy = path.join(base, 'legacy-grader');
  const target = path.join(base, 'Nhip');
  try {
    // 1. Chưa có dữ liệu cũ
    assert.deepEqual(migrateLegacyGraderData(target, { legacyDir: legacy }), {
      migrated: false, reason: 'no-legacy', copied: 0,
    });

    // 2. Tạo dữ liệu Grader cũ gồm DB, thư mục sessions & tệp .tmp cần bỏ qua
    fs.mkdirSync(path.join(legacy, 'sessions', 'sess-1'), { recursive: true });
    fs.writeFileSync(path.join(legacy, 'toeic.sqlite3'), 'LEGACY_DB');
    fs.writeFileSync(path.join(legacy, 'sessions', 'sess-1', 'q1.wav'), 'RIFF');
    fs.writeFileSync(path.join(legacy, 'ignore.tmp'), 'TEMP');

    const res = migrateLegacyGraderData(target, { legacyDir: legacy });
    assert.equal(res.migrated, true);
    assert.equal(res.copied, 2);
    assert.equal(fs.readFileSync(path.join(target, 'du-lieu', 'noi-viet', 'toeic.sqlite3'), 'utf8'), 'LEGACY_DB');
    assert.equal(fs.readFileSync(path.join(target, 'du-lieu', 'noi-viet', 'sessions', 'sess-1', 'q1.wav'), 'utf8'), 'RIFF');
    assert.equal(fs.existsSync(path.join(target, 'du-lieu', 'noi-viet', 'ignore.tmp')), false);
    assert.equal(fs.readFileSync(path.join(legacy, 'toeic.sqlite3'), 'utf8'), 'LEGACY_DB', 'giữ nguyên bản gốc');

    // 3. Đã có DB đích -> không bao giờ ghi đè
    fs.writeFileSync(path.join(target, 'du-lieu', 'noi-viet', 'toeic.sqlite3'), 'NHIP_NEW_DB');
    const res2 = migrateLegacyGraderData(target, { legacyDir: legacy });
    assert.equal(res2.migrated, false);
    assert.equal(res2.reason, 'already-exists');
    assert.equal(fs.readFileSync(path.join(target, 'du-lieu', 'noi-viet', 'toeic.sqlite3'), 'utf8'), 'NHIP_NEW_DB');
  } finally {
    rmSafe(base);
  }
});

test('P4.3 phát hành: gỡ sạch web/static & toeic-coach-skill, phiên bản package.json có mục CHANGELOG.md và CHANGELOG vào gói', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  // Từ 2.0.0 trở lên, dạng MAJOR.MINOR.PATCH (có thể kèm -rc.N); mỗi bản phát hành có mục riêng trong CHANGELOG.md
  assert.match(pkg.version, /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.]+)?$/);
  assert.ok(Number(pkg.version.split('.')[0]) >= 2, `phiên bản ${pkg.version} phải từ 2.0.0 trở lên`);

  const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  assert.equal(changelog, changelog.normalize('NFC'));
  const esc = pkg.version.replace(/[.]/g, '\\.');
  assert.match(changelog, new RegExp(`^## \\[${esc}\\] — \\d{4}-\\d{2}-\\d{2}$`, 'm'), `CHANGELOG.md thiếu mục "## [${pkg.version}] — <ngày>"`);
  assert.match(changelog, /^## \[2\.0\.0\]/m);

  assert.equal(fs.existsSync(path.join(ROOT, 'engine', 'src', 'toeic_grader', 'web', 'static')), false, 'web/static cũ phải bị gỡ');
  assert.equal(fs.existsSync(path.join(ROOT, 'engine', 'toeic-coach-skill')), false, 'engine/toeic-coach-skill trùng phải bị gỡ');

  const names = collect(ROOT);
  assert.ok(names.includes('CHANGELOG.md'));
  assert.ok(names.includes('js/domain/sw-marker.js'));
  assert.ok(names.includes('js/features/sw-marker.js'));
  assert.ok(names.includes('tools/lib/cloud-backup.mjs'));
  assert.equal(names.some((n) => n.startsWith('engine/src/toeic_grader/web/static/')), false);
  assert.equal(names.some((n) => n.startsWith('engine/toeic-coach-skill/')), false);
});
