/**
 * Nhịp 1 Chặng 1 v8 — Bộ test ĐỎ cho tools/ và .github/workflows/:
 *   - Lỗi 1: XSS .ttml/.dfxp qua ACTIVE_MIME (public.mjs, server.mjs, serve.mjs, engine.mjs)
 *   - Lỗi 2: exam-pack.mjs (ZIP 22 byte OOM, tổng dung lượng giải nén, trùng tên không phân biệt hoa/thường, rollback mediaBak)
 *   - Lỗi 5: mcp-server.mjs projectFile(rel, tmpRoot) chặn symlink/junction thoát gốc
 *   - Lỗi 8: cloud-backup.mjs + server.mjs không bỏ qua noi-viet-YYYY-MM-DD.sqlite3 và người chỉ dùng Nói & Viết
 *   - Lỗi 9-server: server.mjs POST /api/reset đang chạy → POST /api/sw-youtube-setup trả 409
 *   - Lỗi 11: Windows & CI (renameAtomicSync, psEnv, spell.mjs recovery, wikimedia.mjs NetError,
 *             setup-ai.mjs inspectToml, docx/pptx mediaName, VD_ZIP_MAX <= 300 MB, workflow checks)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT } from '../lib/content.mjs';
import { installExamPack, packExam } from '../lib/exam-pack.mjs';
import { writeZip } from '../lib/zip.mjs';
import { createEngine } from '../lib/engine.mjs';
import * as pub from '../lib/public.mjs';
import * as ps from '../lib/ps.mjs';
import * as cloud from '../lib/cloud-backup.mjs';
import { createStaticServer } from '../serve.mjs';
import { windowsSapi } from '../lib/audio.mjs';
import { createSpellWorker } from '../lib/spell.mjs';
import { createClient, NetError, WIKTIONARY_API } from '../lib/wikimedia.mjs';
import * as setupAi from '../lib/setup-ai.mjs';
import { docxToMarkdown } from '../lib/docx.mjs';
import { pptxToMarkdown } from '../lib/pptx.mjs';

let sqliteOk = true;
let DatabaseSync = null;
try {
  ({ DatabaseSync } = await import('node:sqlite'));
} catch {
  sqliteOk = false;
}
const skipSqlite = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite`;
const db = sqliteOk ? await import('../lib/db.mjs') : null;
const srv = sqliteOk ? await import('../server.mjs') : null;

const mkTmp = (prefix = 'nhip-v8-c1-') => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), prefix));
const rmTmp = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

let CRC_TABLE = null;
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Tạo tệp ZIP stored tùy chỉnh để kiểm tra các trường hợp biên (size khai báo, trùng tên hoa/thường). */
function buildStoredZip(entries) {
  const parts = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const data = e.data || Buffer.alloc(0);
    const crc = e.crc ?? crc32(data);
    const compSize = e.compSize ?? data.length;
    const usize = e.usize ?? data.length;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compSize, 18);
    local.writeUInt32LE(usize, 22);
    local.writeUInt16LE(nameBuf.length, 26);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compSize, 20);
    central.writeUInt32LE(usize, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);

    parts.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(8)]);

function makeExamTree(root, id = '2026-12-14-de-c1') {
  const sessionDir = path.join(root, 'content', 'sessions', id);
  const mediaDir = path.join(root, 'tai-lieu', id);
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.mkdirSync(mediaDir, { recursive: true });
  fs.writeFileSync(path.join(mediaDir, 'q01.wav'), WAV);
  fs.writeFileSync(path.join(mediaDir, 'q01.png'), PNG);
  const session = {
    date: '2026-12-14',
    title: 'Đề kiểm thử Chặng 1',
    exercises: [{
      id: 'de-1', title: 'Đề 1', kind: 'mock', scope: '1',
      questions: [{ id: 'q1', no: 1, part: '1', choices: 4, audio: `tai-lieu/${id}/q01.wav`, image: `tai-lieu/${id}/q01.png` }],
    }],
  };
  fs.writeFileSync(path.join(sessionDir, 'session.json'), JSON.stringify(session));
  fs.writeFileSync(path.join(sessionDir, 'lesson.md'), '# Đề C1\n');
  return { id, sessionDir, mediaDir };
}

function makeSqliteFile(filePath, sql = 'CREATE TABLE IF NOT EXISTS sw_t (id INTEGER PRIMARY KEY, val TEXT); INSERT INTO sw_t (val) VALUES (\'ok\');') {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const conn = new DatabaseSync(filePath);
  try {
    conn.exec(sql);
  } finally {
    conn.close();
  }
}

// ============================================================================
// Lỗi 1: XSS .ttml / .dfxp qua ACTIVE_MIME (public.mjs, server.mjs, serve.mjs, engine.mjs)
// ============================================================================

test('Lỗi 1a: ACTIVE_MIME được export từ tools/lib/public.mjs và khớp đủ các MIME hoạt động', () => {
  assert.ok(pub.ACTIVE_MIME instanceof RegExp, 'public.mjs phải export ACTIVE_MIME dạng RegExp');
  for (const mime of [
    'application/ttml+xml',
    'application/ttml+xml; charset=utf-8',
    'text/html',
    'text/html; charset=utf-8',
    'image/svg+xml',
    'application/xhtml+xml',
    'text/xml',
    'application/xml',
  ]) {
    assert.equal(pub.ACTIVE_MIME.test(mime), true, `ACTIVE_MIME phải khớp ${mime}`);
  }
  for (const safeMime of ['text/plain; charset=utf-8', 'application/pdf', 'video/mp4', 'image/png']) {
    assert.equal(pub.ACTIVE_MIME.test(safeMime), false, `ACTIVE_MIME không chặn ${safeMime}`);
  }
});

test('Lỗi 1b: tools/serve.mjs đặt Content-Security-Policy: sandbox cho .ttml và .dfxp trong tai-lieu/', async () => {
  const dir = mkTmp('nhip-l1-serve-');
  const tl = path.join(dir, 'tai-lieu', 'sub');
  fs.mkdirSync(tl, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
  fs.writeFileSync(path.join(tl, 'cap.ttml'), '<tt xmlns="http://www.w3.org/ns/ttml"><body/></tt>');
  fs.writeFileSync(path.join(tl, 'cap.dfxp'), '<tt xmlns="http://www.w3.org/ns/ttml"><body/></tt>');

  const port = await freePort();
  const s = createStaticServer({ root: dir, port });
  await new Promise((r) => s.listen(port, '127.0.0.1', r));
  try {
    for (const ext of ['ttml', 'dfxp']) {
      const res = await fetch(`http://127.0.0.1:${port}/tai-lieu/sub/cap.${ext}`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') || '', /application\/ttml\+xml/i);
      assert.equal(res.headers.get('content-security-policy'), 'sandbox', `serve.mjs thiếu CSP sandbox cho .${ext}`);
    }
  } finally {
    await new Promise((r) => s.close(r));
    rmTmp(dir);
  }
});

test('Lỗi 1c: tools/server.mjs đặt Content-Security-Policy: sandbox cho .ttml và .dfxp trong tai-lieu/', { skip: skipSqlite }, async () => {
  const dir = mkTmp('nhip-l1-srv-');
  const root = path.join(dir, 'app');
  const dataDir = path.join(dir, 'du-lieu');
  const tl = path.join(root, 'tai-lieu', 'sub');
  fs.mkdirSync(tl, { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
  fs.writeFileSync(path.join(tl, 'cap.ttml'), '<tt xmlns="http://www.w3.org/ns/ttml"><body/></tt>');
  fs.writeFileSync(path.join(tl, 'cap.dfxp'), '<tt xmlns="http://www.w3.org/ns/ttml"><body/></tt>');

  const port = await freePort();
  const app = await srv.createServer({ root, dataDir, port, log: () => {} });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  try {
    for (const ext of ['ttml', 'dfxp']) {
      const res = await fetch(`http://127.0.0.1:${port}/tai-lieu/sub/cap.${ext}`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') || '', /application\/ttml\+xml/i);
      assert.equal(res.headers.get('content-security-policy'), 'sandbox', `server.mjs thiếu CSP sandbox cho .${ext}`);
    }
  } finally {
    try { app.db?.db?.close(); } catch { /* đã đóng */ }
    await app.close();
    rmTmp(dir);
  }
});

test('Lỗi 1d: tools/lib/engine.mjs proxy đặt Content-Security-Policy: sandbox cho application/ttml+xml', { timeout: 15000 }, async () => {
  const inlineEngine = `
    const http = require('node:http');
    process.stdin.on('end', () => process.exit(0));
    process.stdin.resume();
    const s = http.createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'application/ttml+xml; charset=utf-8' });
      res.end('<tt xmlns="http://www.w3.org/ns/ttml"><body/></tt>');
    });
    s.listen(0, '127.0.0.1', () => process.stdout.write(JSON.stringify({ engine: 'ready', port: s.address().port, version: '1.0' }) + '\\n'));
  `;
  const eng = createEngine({ command: process.execPath, args: ['-e', inlineEngine] });
  eng.start();
  const front = http.createServer((req, res) => { eng.proxy(req, res, '/ttml'); });
  try {
    const end = Date.now() + 10000;
    while (!eng.ready()) {
      if (Date.now() > end) throw new Error('bộ máy giả không sẵn sàng');
      await new Promise((r) => setTimeout(r, 30));
    }
    await new Promise((r) => front.listen(0, '127.0.0.1', r));
    const port = front.address().port;
    const res = await fetch(`http://127.0.0.1:${port}/ttml`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /application\/ttml\+xml/i);
    assert.equal(res.headers.get('content-security-policy'), 'sandbox', 'engine proxy thiếu CSP sandbox cho application/ttml+xml');
  } finally {
    front.close();
    await eng.stop();
  }
});

// ============================================================================
// Lỗi 2: tools/lib/exam-pack.mjs (OOM 22B ZIP, tổng dung lượng, trùng tên hoa/thường, rollback)
// ============================================================================

test('Lỗi 2a: tệp ZIP 22 byte khai cdSize = 0xFFFFFFFF và cdOff vượt cỡ tệp bị từ chối với status 400 (không OOM/RangeError)', async () => {
  const dir = mkTmp('nhip-l2a-');
  try {
    const zipPath = path.join(dir, 'oom.zip');
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(0xffffffff, 12); // cdSize = 4GB
    eocd.writeUInt32LE(0x10000000, 16); // cdOff vượt cỡ tệp 22 byte
    fs.writeFileSync(zipPath, eocd);

    const dst = path.join(dir, 'dst');
    await assert.rejects(
      () => installExamPack(zipPath, { root: dst }),
      (e) => e && e.status === 400 && !(e instanceof RangeError),
      'phải ném lỗi HTTP 400 thay vì OOM/RangeError',
    );
  } finally {
    rmTmp(dir);
  }
});

test('Lỗi 2b: gói ZIP khai tổng dung lượng giải nén vượt trần bị từ chối với status 400', async () => {
  const dir = mkTmp('nhip-l2b-');
  try {
    const id = '2026-12-14-zip-bom';
    const man = Buffer.from(JSON.stringify({ kind: 'nhip-goi-de', version: 1, id, title: 'Bom' }));
    const ses = Buffer.from(JSON.stringify({
      date: '2026-12-14', title: 'Bom',
      exercises: [{
        id: 'e1', title: 'E1', kind: 'mock', scope: '1',
        questions: [
          { id: 'q1', no: 1, part: '1', audio: `tai-lieu/${id}/a.wav` },
          { id: 'q2', no: 2, part: '1', audio: `tai-lieu/${id}/b.wav` },
          { id: 'q3', no: 3, part: '1', audio: `tai-lieu/${id}/c.wav` },
        ],
      }],
    }));
    const BIG = 1500 * 1024 * 1024; // 3 × 1.5 GB = 4.5 GB > trần 2 GB
    const zipBuf = buildStoredZip([
      { name: 'nhip-goi-de.json', data: man },
      { name: 'session.json', data: ses },
      { name: 'media/a.wav', data: WAV, usize: BIG, compSize: WAV.length },
      { name: 'media/b.wav', data: WAV, usize: BIG, compSize: WAV.length },
      { name: 'media/c.wav', data: WAV, usize: BIG, compSize: WAV.length },
    ]);
    const zipPath = path.join(dir, 'bom.zip');
    fs.writeFileSync(zipPath, zipBuf);

    await assert.rejects(
      () => installExamPack(zipPath, { root: path.join(dir, 'dst') }),
      (e) => e && e.status === 400 && !/ngắn hơn khai báo/i.test(e.message),
      'tổng dung lượng giải nén vượt trần phải bị từ chối 400 trước khi giải nén từng mục',
    );
  } finally {
    rmTmp(dir);
  }
});

test('Lỗi 2c: gói ZIP chứa hai mục trùng tên không phân biệt hoa/thường (media/A.png và media/a.png) bị từ chối 400', async () => {
  const dir = mkTmp('nhip-l2c-');
  try {
    const id = '2026-12-14-dup-case';
    const man = Buffer.from(JSON.stringify({ kind: 'nhip-goi-de', version: 1, id, title: 'Dup' }));
    const ses = Buffer.from(JSON.stringify({
      date: '2026-12-14', title: 'Dup',
      exercises: [{
        id: 'e1', title: 'E1', kind: 'mock', scope: '1',
        questions: [
          { id: 'q1', no: 1, part: '1', image: `tai-lieu/${id}/A.png` },
          { id: 'q2', no: 2, part: '1', image: `tai-lieu/${id}/a.png` },
        ],
      }],
    }));
    const zipBuf = buildStoredZip([
      { name: 'nhip-goi-de.json', data: man },
      { name: 'session.json', data: ses },
      { name: 'media/A.png', data: PNG },
      { name: 'media/a.png', data: PNG },
    ]);
    const zipPath = path.join(dir, 'dup.zip');
    fs.writeFileSync(zipPath, zipBuf);

    await assert.rejects(
      () => installExamPack(zipPath, { root: path.join(dir, 'dst') }),
      (e) => e && e.status === 400,
      'trùng tên không phân biệt hoa/thường phải bị từ chối 400',
    );
  } finally {
    rmTmp(dir);
  }
});

test('Lỗi 2d: rollback khôi phục cả sessionDest và mediaDest khi build() lỗi, và vẫn khôi phục mediaBak nếu sessionBak lỗi', async () => {
  const dir = mkTmp('nhip-l2d-');
  let holder = null;
  const dst = path.join(dir, 'dst');
  try {
    const src = path.join(dir, 'src');
    const built = makeExamTree(src);
    const zip = path.join(dir, 'pack.zip');
    await packExam({ sessionDir: built.sessionDir, mediaDir: built.mediaDir, out: zip });

    const sessionDest = path.join(dst, 'content', 'sessions', built.id);
    const mediaDest = path.join(dst, 'tai-lieu', built.id);
    fs.mkdirSync(sessionDest, { recursive: true });
    fs.mkdirSync(mediaDest, { recursive: true });
    fs.writeFileSync(path.join(sessionDest, 'marker.txt'), 'OLD-SESSION');
    fs.writeFileSync(path.join(mediaDest, 'marker.txt'), 'OLD-MEDIA');

    // Phần 1: build() lỗi bình thường -> cả sessionDest & mediaDest được khôi phục
    await assert.rejects(
      () => installExamPack(zip, { root: dst, build: async () => ({ ok: false, message: 'build fail' }) }),
      /build fail/,
    );
    assert.equal(fs.readFileSync(path.join(sessionDest, 'marker.txt'), 'utf8'), 'OLD-SESSION');
    assert.equal(fs.readFileSync(path.join(mediaDest, 'marker.txt'), 'utf8'), 'OLD-MEDIA');

    // Phần 2: khi dọn/khôi phục sessionDest gặp lỗi trong build(), mediaBak vẫn phải được khôi phục về mediaDest
    await assert.rejects(
      () => installExamPack(zip, {
        root: dst,
        build: async () => {
          if (process.platform === 'win32') {
            holder = spawn(process.execPath, ['-e', 'process.stdout.write("1"); process.stdin.resume()'], {
              cwd: sessionDest, stdio: ['pipe', 'pipe', 'ignore'],
            });
            await new Promise((r) => holder.stdout.once('data', r));
          } else {
            fs.chmodSync(path.dirname(sessionDest), 0o555);
          }
          throw new Error('forced build error');
        },
      }),
    );
    if (holder) {
      await new Promise((r) => { holder.once('exit', r); holder.stdin.end(); });
      holder = null;
    }
    if (process.platform !== 'win32') fs.chmodSync(path.dirname(sessionDest), 0o755);

    assert.equal(
      fs.existsSync(path.join(mediaDest, 'marker.txt')),
      true,
      'khi khôi phục sessionBak lỗi thì mediaBak vẫn phải được khôi phục về mediaDest',
    );
    assert.equal(fs.readFileSync(path.join(mediaDest, 'marker.txt'), 'utf8'), 'OLD-MEDIA');
  } finally {
    if (holder) { try { holder.kill(); } catch { /* bỏ qua */ } }
    if (process.platform !== 'win32') {
      try { fs.chmodSync(path.join(dst, 'content', 'sessions'), 0o755); } catch { /* bỏ qua */ }
    }
    rmTmp(dir);
  }
});

// ============================================================================
// Lỗi 5: tools/mcp-server.mjs projectFile(rel, tmpRoot) chặn symlink/junction thoát gốc
// ============================================================================

test('Lỗi 5: mcp-server.mjs export projectFile(rel, tmpRoot), import không treo stdio loop, chặn symlink/junction thoát gốc', async () => {
  const mcp = await import('../mcp-server.mjs');
  assert.equal(typeof mcp.projectFile, 'function', 'mcp-server.mjs phải export projectFile');

  const dir = mkTmp('nhip-l5-');
  try {
    const outside = path.join(dir, 'outside');
    const root = path.join(dir, 'app');
    const inbox = path.join(root, 'content', '_inbox', '2026-12-14');
    fs.mkdirSync(outside, { recursive: true });
    fs.mkdirSync(inbox, { recursive: true });
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'SECRET');
    fs.writeFileSync(path.join(inbox, 'ok.txt'), 'OK');
    fs.symlinkSync(outside, path.join(root, 'content', '_inbox', 'escape'), process.platform === 'win32' ? 'junction' : 'dir');

    const good = mcp.projectFile('content/_inbox/2026-12-14/ok.txt', root);
    assert.ok(!good.error && good.abs, `tệp hợp lệ trong _inbox phải được phép: ${good.error}`);

    const bad = mcp.projectFile('content/_inbox/escape/secret.txt', root);
    assert.ok(bad.error, 'projectFile phải từ chối tệp đi qua symlink/junction trỏ ra ngoài gốc');
  } finally {
    rmTmp(dir);
  }
});

// ============================================================================
// Lỗi 8: cloud-backup.mjs & server.mjs với noi-viet/toeic.sqlite3 và nhip.db rỗng
// ============================================================================

test('Lỗi 8a: runCloudBackup(force:false) vẫn ghi noi-viet-YYYY-MM-DD.sqlite3 khi mới xuất hiện hoặc mới hơn bản trong ngày', { skip: skipSqlite }, async () => {
  const dir = mkTmp('nhip-l8a-');
  let h = null;
  try {
    const root = path.join(dir, 'app');
    const dataDir = path.join(dir, 'du-lieu');
    const syncDir = path.join(dir, 'cloud-sync');
    fs.mkdirSync(root, { recursive: true });
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(syncDir, { recursive: true });

    h = await db.openDb(path.join(dataDir, 'nhip.db'));
    const cfg = { dir: syncDir, autoDaily: true, keep: 14 };
    const day = '2026-12-14';

    // Lần 1: chưa có toeic.sqlite3 → tạo nhip-YYYY-MM-DD.json (và .db nếu có dữ liệu)
    const r1 = cloud.runCloudBackup({ h, dataDir, root, config: cfg, force: true, day, log: () => {} });
    assert.equal(r1.ok, true);
    assert.equal(fs.existsSync(path.join(syncDir, `nhip-${day}.json`)), true);

    // Lần 2: toeic.sqlite3 mới xuất hiện → force:false KHÔNG được bỏ qua
    const swSrc = path.join(dataDir, 'noi-viet', 'toeic.sqlite3');
    makeSqliteFile(swSrc, "CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('v1');");
    const r2 = cloud.runCloudBackup({ h, dataDir, root, config: cfg, force: false, day, log: () => {} });
    assert.equal(r2.ok, true);
    assert.equal(r2.skipped, false, 'không được bỏ qua khi noi-viet/toeic.sqlite3 mới xuất hiện');
    const swDest = path.join(syncDir, `noi-viet-${day}.sqlite3`);
    assert.equal(fs.existsSync(swDest), true, 'phải ghi noi-viet-YYYY-MM-DD.sqlite3');

    // Lần 3: toeic.sqlite3 được cập nhật (mtime mới hơn swDest) → force:false vẫn phải cập nhật
    makeSqliteFile(swSrc, "INSERT INTO t VALUES ('v2');");
    const future = new Date(Date.now() + 10_000);
    fs.utimesSync(swSrc, future, future);
    const r3 = cloud.runCloudBackup({ h, dataDir, root, config: cfg, force: false, day, log: () => {} });
    assert.equal(r3.ok, true);
    assert.equal(r3.skipped, false, 'không được bỏ qua khi toeic.sqlite3 mới hơn bản đã sao lưu');

    const checkConn = new DatabaseSync(swDest, { readOnly: true });
    try {
      const rows = checkConn.prepare('SELECT v FROM t ORDER BY rowid').all().map((x) => x.v);
      assert.deepEqual(rows, ['v1', 'v2']);
    } finally {
      checkConn.close();
    }
  } finally {
    try { h?.db?.close(); } catch { /* đã đóng */ }
    rmTmp(dir);
  }
});

test('Lỗi 8b: server.mjs vẫn chạy sao lưu đồng bộ khi nhip.db rỗng nhưng có noi-viet/toeic.sqlite3', { skip: skipSqlite }, async () => {
  const dir = mkTmp('nhip-l8b-');
  let app = null;
  try {
    const root = path.join(dir, 'app');
    const dataDir = path.join(dir, 'du-lieu');
    const syncDir = path.join(dir, 'cloud-sync');
    fs.mkdirSync(root, { recursive: true });
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(syncDir, { recursive: true });
    fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head></head><body></body></html>');

    makeSqliteFile(path.join(dataDir, 'noi-viet', 'toeic.sqlite3'));
    cloud.writeSyncConfig(dataDir, { dir: syncDir, autoDaily: true, keep: 14 });

    const port = await freePort();
    app = await srv.createServer({ root, dataDir, port, log: () => {} });
    assert.equal(db.isEmpty(app.db), true);
    const swBackup = path.join(syncDir, `noi-viet-${db.localISO()}.sqlite3`);
    assert.equal(fs.existsSync(swBackup), true, 'server phải chạy sao lưu đồng bộ cho người chỉ dùng Nói & Viết');
  } finally {
    try { app?.db?.db?.close(); } catch { /* đã đóng */ }
    if (app) await app.close();
    rmTmp(dir);
  }
});

// ============================================================================
// Lỗi 9-server: server.mjs resetting=true chặn POST /api/sw-youtube-setup với 409
// ============================================================================

test('Lỗi 9-server: khi POST /api/reset đang chạy (resetting = true), POST /api/sw-youtube-setup trả 409', { skip: skipSqlite }, async () => {
  const dir = mkTmp('nhip-l9s-');
  let app = null;
  let releaseStop = null;
  try {
    const root = path.join(dir, 'app');
    const dataDir = path.join(dir, 'du-lieu');
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head></head><body></body></html>');

    let signalStopEntered;
    const stopEntered = new Promise((r) => { signalStopEntered = r; });
    let pausedOnce = false;
    const mockEngine = {
      start() {},
      status: () => ({ state: 'ready', message: '', version: '1.0' }),
      ready: () => true,
      busy: async () => false,
      stop: () => {
        if (pausedOnce) return Promise.resolve();
        pausedOnce = true;
        signalStopEntered();
        return new Promise((r) => { releaseStop = r; });
      },
      probe: () => false,
    };

    const port = await freePort();
    app = await srv.createServer({
      root, dataDir, port, log: () => {},
      engine: mockEngine,
      youtubeSetup: { findUv: () => 'fake-uv', run: async () => ({ code: 0, out: '' }) },
    });
    await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
    const base = `http://127.0.0.1:${port}`;
    const cookie = ((await fetch(`${base}/`)).headers.get('set-cookie') || '').split(';')[0];
    const headers = { Cookie: cookie, 'X-Nhip': '1', 'Content-Type': 'application/json' };

    const resetReq = fetch(`${base}/api/reset`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ data: { version: 4, sessions: [], vocab: [] }, sw: true, backups: true }),
    });
    await stopEntered;

    const ytRes = await fetch(`${base}/api/sw-youtube-setup`, {
      method: 'POST',
      headers: { Cookie: cookie, 'X-Nhip': '1' },
    });
    assert.equal(ytRes.status, 409, 'POST /api/sw-youtube-setup phải trả 409 khi POST /api/reset đang chạy');

    releaseStop();
    const resetRes = await resetReq;
    assert.equal(resetRes.status, 200);
  } finally {
    if (releaseStop) releaseStop();
    try { app?.db?.db?.close(); } catch { /* đã đóng */ }
    if (app) await app.close();
    rmTmp(dir);
  }
});

// ============================================================================
// Lỗi 11: Windows & CI
// ============================================================================

test('Lỗi 11a: renameAtomicSync được export từ tools/lib/fs-atomic.mjs và cloud-backup.mjs, retry khi EBUSY/EPERM', async () => {
  const fsAtomic = await import('../lib/fs-atomic.mjs');
  assert.equal(typeof fsAtomic.renameAtomicSync, 'function', 'fs-atomic.mjs phải export renameAtomicSync');
  assert.equal(cloud.renameAtomicSync, fsAtomic.renameAtomicSync, 'cloud-backup.mjs phải re-export renameAtomicSync từ fs-atomic.mjs');

  const dir = mkTmp('nhip-l11a-');
  const origRename = fs.renameSync;
  try {
    const src = path.join(dir, 'a.tmp');
    const dst = path.join(dir, 'a.txt');
    fs.writeFileSync(src, 'ok');
    let tries = 0;
    fs.renameSync = (a, b) => {
      tries++;
      if (tries === 1) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      if (tries === 2) throw Object.assign(new Error('perm'), { code: 'EPERM' });
      return origRename(a, b);
    };
    fsAtomic.renameAtomicSync(src, dst, { retries: 4, delayMs: 1 });
    assert.equal(tries, 3);
    assert.equal(fs.readFileSync(dst, 'utf8'), 'ok');
  } finally {
    fs.renameSync = origRename;
    rmTmp(dir);
  }
});

test('Lỗi 11b: psEnv gỡ PSModulePath không phân biệt hoa/thường; win, audio, spell, dialog đi qua ps.mjs; nhip-setup.ps1 xử lý PSModulePath thuần ASCII', () => {
  assert.equal(typeof ps.psEnv, 'function', 'ps.mjs phải export psEnv');

  const savedKeys = Object.keys(process.env).filter((k) => k.toLowerCase() === 'psmodulepath');
  const savedVals = Object.fromEntries(savedKeys.map((k) => [k, process.env[k]]));
  for (const k of savedKeys) delete process.env[k];
  process.env.PSModulePath = 'C:\\ps7\\Modules';
  process.env.psmodulepath = 'C:\\ps7\\Lower';
  try {
    const cleaned = ps.psEnv({ CUSTOM_VAR: '1', PsModulePath: 'C:\\ps7\\Extra' });
    assert.equal(cleaned.CUSTOM_VAR, '1');
    for (const k of Object.keys(cleaned)) {
      assert.notEqual(k.toLowerCase(), 'psmodulepath', `psEnv không được giữ ${k}`);
    }

    // audio.mjs windowsSapi phải lọc PSModulePath khỏi env khi spawn powershell.exe
    let audioEnv = null;
    const sapi = windowsSapi({
      platform: 'win32',
      spawn: (_cmd, _args, opts) => {
        audioEnv = opts.env;
        return { status: 0, stdout: 'Voice1\ten-US\n', stderr: '' };
      },
    });
    sapi.voices();
    assert.ok(audioEnv, 'audio.mjs phải gọi spawn với env');
    for (const k of Object.keys(audioEnv)) {
      assert.notEqual(k.toLowerCase(), 'psmodulepath', `audio.mjs không được truyền ${k}`);
    }
  } finally {
    delete process.env.PSModulePath;
    delete process.env.psmodulepath;
    for (const [k, v] of Object.entries(savedVals)) process.env[k] = v;
  }

  // Bốn mô-đun gọi powershell.exe đều qua tools/lib/ps.mjs (2.7.2: psEnv chỉ còn ở một chỗ, xem thêm ps.test.mjs)
  for (const [name, call] of [['win', 'runPs'], ['audio', 'runPs'], ['dialog', 'runPs'], ['spell', 'startPs']]) {
    const src = fs.readFileSync(path.join(ROOT, 'tools', 'lib', `${name}.mjs`), 'utf8');
    assert.match(src, new RegExp(`import \\{[^}]*\\b${call}\\b[^}]*\\} from '\\./ps\\.mjs'`), `${name}.mjs phải nạp ${call} từ ps.mjs`);
    assert.match(src, new RegExp(`\\b${call}\\(`), `${name}.mjs phải gọi ${call}`);
  }

  const ps1 = fs.readFileSync(path.join(ROOT, 'tools', 'setup', 'nhip-setup.ps1'), 'utf8');
  assert.match(ps1, /PSModulePath/i, 'nhip-setup.ps1 phải xử lý PSModulePath');
  assert.ok(/^[\x00-\x7f]*$/.test(ps1), 'nhip-setup.ps1 phải thuần ASCII');
});

test('Lỗi 11c: spell.mjs phục hồi sau lỗi spawn error ở lần gọi thứ nhất', { skip: process.platform !== 'win32' ? 'spell worker chỉ chạy trên Windows' : false }, async () => {
  let spawns = 0;
  const fakeSpawn = () => {
    spawns++;
    const c = new EventEmitter();
    c.stdout = new PassThrough();
    c.stdin = new Writable({
      write(chunk, _enc, cb) {
        try {
          const q = JSON.parse(String(chunk).trim());
          setImmediate(() => {
            c.stdout.write(`${JSON.stringify({ id: q.id, supported: true, rows: [['recieve', 'recieve', ['receive']]] })}\n`);
          });
        } catch { /* bỏ qua */ }
        cb();
      },
    });
    c.kill = () => {};
    if (spawns === 1) {
      setImmediate(() => c.emit('error', Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })));
    } else {
      setImmediate(() => c.stdout.write('{"ready":true}\n'));
    }
    return c;
  };

  const w = createSpellWorker({ spawn: fakeSpawn });
  try {
    const r1 = await w.check(['recieve']);
    assert.equal(r1.available, false);
    const r2 = await w.check(['recieve']);
    assert.equal(spawns, 2, 'lần gọi thứ hai phải khởi động lại worker mới');
    assert.equal(r2.available, true, 'spell.mjs phải phục hồi sau lỗi spawn ở lần đầu');
    assert.deepEqual(r2.results.get('recieve'), [{ word: 'recieve', suggestions: ['receive'] }]);
  } finally {
    w.stop();
  }
});

test('Lỗi 11d: wikimedia.mjs ném NetError (không ném TypeError thô) khi Location redirect là URL hỏng', async () => {
  const client = createClient({
    fetch: async () => new Response(null, { status: 302, headers: { location: 'http://[' } }),
    minIntervalMs: 0,
  });
  await assert.rejects(
    () => client.getJSON(WIKTIONARY_API),
    (e) => e instanceof NetError,
    'redirect URL hỏng phải ném NetError thay vì TypeError thô',
  );
});

test('Lỗi 11e: setup-ai.mjs inspectToml đọc đúng [mcp_servers.\'nhip\'] theo TOML_HEAD', () => {
  const home = mkTmp('nhip-l11e-');
  try {
    const codex = path.join(home, '.codex');
    fs.mkdirSync(codex, { recursive: true });
    const fakeRoot = path.join(home, 'Nhip');
    const want = setupAi.serverCommand(fakeRoot, 'node', { PATH: '' });
    const toml = `[mcp_servers.'nhip']\ncommand = ${JSON.stringify(want.command)}\nargs = [${want.args.map((a) => JSON.stringify(a)).join(', ')}]\n`;
    fs.writeFileSync(path.join(codex, 'config.toml'), toml, 'utf8');

    const rows = setupAi.plan({ root: fakeRoot, home, nodePath: 'node', env: { PATH: '' } });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, 'codex');
    assert.equal(rows[0].status, 'ok', "inspectToml phải nhận diện [mcp_servers.'nhip'] khớp với TOML_HEAD");
  } finally {
    rmTmp(home);
  }
});

test('Lỗi 11f: docx.mjs và pptx.mjs mediaName không lặp vô hạn khi gặp lỗi khác ENOENT', () => {
  const dir = mkTmp('nhip-l11f-');
  const origRead = fs.readFileSync;
  try {
    const mediaDir = path.join(dir, 'media');
    fs.mkdirSync(mediaDir, { recursive: true });

    const docxBuf = writeZip([
      { name: 'word/document.xml', data: Buffer.from('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><w:body><w:p><w:r><w:drawing><a:blip r:embed="rId1"/></w:drawing></w:r></w:p></w:body></w:document>') },
      { name: 'word/_rels/document.xml.rels', data: Buffer.from('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/></Relationships>') },
      { name: 'word/media/image1.png', data: PNG },
    ]);
    const pptxBuf = writeZip([
      { name: 'ppt/presentation.xml', data: Buffer.from('<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>') },
      { name: 'ppt/_rels/presentation.xml.rels', data: Buffer.from('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>') },
      { name: 'ppt/slides/slide1.xml', data: Buffer.from('<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:cSld><p:spTree><p:pic><p:blipFill><a:blip r:embed="rId2"/></p:blipFill></p:pic></p:spTree></p:cSld></p:sld>') },
      { name: 'ppt/slides/_rels/slide1.xml.rels', data: Buffer.from('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>') },
      { name: 'ppt/media/image1.png', data: PNG },
    ]);

    for (const [label, fn, buf] of [['docx', docxToMarkdown, docxBuf], ['pptx', pptxToMarkdown, pptxBuf]]) {
      let calls = 0;
      fs.readFileSync = (p, ...rest) => {
        if (String(p).startsWith(mediaDir)) {
          calls++;
          if (calls <= 20000) throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
          throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); // van an toàn tránh treo tiến trình test
        }
        return origRead.call(fs, p, ...rest);
      };
      try {
        fn(buf, { mediaDir });
      } catch { /* chấp nhận ném lỗi khi đích không đọc được */ }
      assert.ok(calls < 20000, `${label} mediaName lặp vô hạn (${calls} lần) khi gặp lỗi khác ENOENT`);
    }
  } finally {
    fs.readFileSync = origRead;
    rmTmp(dir);
  }
});

test('Lỗi 11g: server.mjs VD_ZIP_MAX <= 300 MB và từ chối 413 với gói 301 MB', { skip: skipSqlite }, async () => {
  const srvSrc = fs.readFileSync(path.join(ROOT, 'tools', 'server.mjs'), 'utf8');
  assert.doesNotMatch(srvSrc, /VD_ZIP_MAX\s*=\s*1024\s*\*\s*1024\s*\*\s*1024/, 'VD_ZIP_MAX không được là 1 GB');

  const dir = mkTmp('nhip-l11g-');
  let app = null;
  try {
    const root = path.join(dir, 'app');
    const dataDir = path.join(dir, 'du-lieu');
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
    const port = await freePort();
    app = await srv.createServer({
      root, dataDir, port, log: () => {},
      upload: { freeSpace: () => 10 * 1024 * 1024 * 1024 },
    });
    await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
    const base = `http://127.0.0.1:${port}`;
    const cookie = ((await fetch(`${base}/`)).headers.get('set-cookie') || '').split(';')[0];

    const status = await new Promise((resolve) => {
      const req = http.request({
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: '/api/visual-dict/import',
        headers: {
          Cookie: cookie,
          'X-Nhip': '1',
          'Content-Length': String(301 * 1024 * 1024),
        },
      }, (res) => {
        res.resume();
        req.destroy();
        resolve(res.statusCode);
      });
      req.setTimeout(300, () => { req.destroy(); resolve(0); });
      req.on('error', () => resolve(0));
      req.flushHeaders();
    });
    assert.equal(status, 413, 'VD_ZIP_MAX phải <= 300 MB và trả 413 cho Content-Length 301 MB');
  } finally {
    try { app?.db?.db?.close(); } catch { /* đã đóng */ }
    if (app) await app.close();
    rmTmp(dir);
  }
});

test('Lỗi 11h: workflow CI kiểm tra $LASTEXITCODE và lọc tools/lib/**', () => {
  const pkgWf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'dong-goi-windows.yml'), 'utf8');
  assert.match(
    pkgWf,
    /npm run package[\s\S]*\$LASTEXITCODE[\s\S]*node tools\/package\.mjs --mac[\s\S]*\$LASTEXITCODE/,
    'dong-goi-windows.yml phải kiểm tra $LASTEXITCODE sau cả npm run package và node tools/package.mjs --mac',
  );
  const instWf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'kiem-thu-cai-dat.yml'), 'utf8');
  assert.match(instWf, /'tools\/lib\/\*\*'/, 'kiem-thu-cai-dat.yml phải có tools/lib/** trong paths');
});
