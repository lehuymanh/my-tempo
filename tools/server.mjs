#!/usr/bin/env node
/**
 * Máy chủ cục bộ của Nhịp: phục vụ ứng dụng ở http://127.0.0.1:<cổng>/ và lưu dữ liệu học vào SQLite
 * (du-lieu/nhip.db, node:sqlite có sẵn trong Node 24). 0 thư viện. Mở bằng Nhip.cmd (nhấp đúp) hoặc:
 *
 *   node tools/server.mjs [--port 5180] [--data du-lieu] [--open]
 *
 * Chỉ nghe 127.0.0.1. Bảo vệ: Host phải là 127.0.0.1/localhost đúng cổng (421); /api/* từ chối Origin lạ và
 * Origin: null (403); cần cookie nhip_token_<cổng> (HttpOnly, SameSite=Strict; tên cũ nhip_token vẫn nhận) do chính trang của
 * máy chủ nhận (401);
 * yêu cầu ghi phải có header X-Nhip: 1 (trang lạ không gửi được nếu không qua preflight, mà máy chủ không trả CORS).
 *
 * API (JSON): GET /api/health · GET /api/state · POST /api/tx {client, ops} · POST /api/import (tệp "Xuất sao lưu")
 * GET /api/export · GET /api/backup (tình trạng sao lưu tự động) · POST /api/backup · GET /api/events (SSE: change, content) · /api/files[/id] (GET, PUT, DELETE)
 * POST /api/inbox?date=YYYY-MM-DD&name=…&note=…[&kind=dictation&title=…] (tệp tải lên → content/_inbox/<ngày>/, ghi chú, loại gói tệp, tên gọi vào _meta.json);
 * GET /api/inbox (tệp trong hộp thư, đã chép vào tai-lieu/ chưa: lấy từ `node tools/content.mjs status --json`).
 * GET|POST /api/ai-soan (trạng thái | nhờ Claude Code của người học soạn bài từ tệp trong hộp thư, cần consent: true), POST
 *   /api/ai-soan/dung (dừng): tools/lib/ai-compose.mjs.
 * GET|POST /api/ai-tim (trạng thái | nhờ Claude Code tìm đề trên web: {need, level, consent: true}), POST /api/ai-tim/dung (dừng):
 *   tools/lib/ai-find.mjs.
 * GET|POST /api/setup-ai (xem | cài máy chủ MCP nhip cho Claude Desktop, Codex: tools/lib/setup-ai.mjs).
 * GET /api/spell?w= (chính tả, bộ kiểm tra của Windows, offline) · GET /api/ipa?w=&pos=&accent= (phiên âm Wiktionary, GỌI MẠNG:
 *   ứng dụng chỉ gọi khi người học bấm "Tìm phiên âm" hoặc bật tự tìm; trả thêm ipa2 (giọng còn lại) và check: kiểm chéo
 *   với lõi từ điển data/tu-dien-loi.js, tools/lib/ipa.mjs crossCheck).
 * GET /api/dict?w=&pos=&online=0|1 → { word, core, online, merged } (docs/luu-tru/ke-hoach-v3.md §A1): core = tra lõi offline
 *   data/tu-dien-loi.js; online = Wiktionary, vi.wiktionary, Datamuse (GỌI MẠNG, chỉ khi online=1: người học bấm "Tra trực
 *   tuyến" hoặc bật trong Cài đặt; đệm trong bảng SQLite dict_cache 180 ngày); merged = khối "dict" đúng schema.
 * POST /api/mock/fill {sessionId, exerciseId, text, dryRun?} → điền chữ đề, lời đọc Part 1–2, lời thoại Part 3–4, đoạn văn Part 6–7 từ chữ dán
 *   vào đề thi thử đã dựng (tools/lib/mock.mjs fillMock, cùng lõi với `mock fill`); chỉ chữ (không tệp), không ghi đè, không đụng đáp án; trần 2 MB.
 * POST /api/mock/transcribe {sessionId, exerciseId, questionId} (C3-12, "Nhờ máy chép lời thoại" ở Xem lại) → { ok, text, seconds, model, qids, no }:
 *   máy chủ tự tra tệp nghe và khoảng giây của câu từ NỘI DUNG của đề (tools/lib/mock-transcribe.mjs; trình duyệt không gửi đường dẫn hay giây,
 *   tệp phải nằm trong tai-lieu/), gọi bộ máy Nói & Viết trên 127.0.0.1 (POST /api/exam/transcribe-clip; không bao giờ tải mô hình: thiếu thì 409
 *   code model_missing). Một việc một lúc (hàng đợi tối đa 4), ngắt kết nối thì dừng. Không ghi gì vào content/ hay data/: chữ chép là bản nháp,
 *   trang lưu ở lớp phủ trong bản ghi bài của người học. Lỗi: { ok:false, code, error } (engine_missing|engine_starting 503, model_missing 409, too_long 413…).
 * POST /api/mock {date, title, parts?, cau?, docPhut?, source?, time?, key?, sessionId?, dryRun?, files: [{path: 'content/_inbox/<ngày>/<tên>',
 *   role: audio|pdf|image|key, name?}]} → dựng đề thi thử (docs/luu-tru/ke-hoach-v3.md §C2; tools/lib/mock.mjs createMock, cùng lõi với
 *   `node tools/content.mjs mock new`; parts: full|L|R|mini, cau: dải số câu của đề gốc "1-4,7-19,101-115", docPhut: số phút phần Đọc: mini
 *   test và đề có cấu trúc riêng): tệp phải nằm trong content/_inbox/ (trang gửi tệp lên bằng /api/upload trước), `name` là tên
 *   gốc để xếp tệp nghe, ảnh theo tên (hộp thư thêm -2 khi trùng tên); xong thì chạy build để SSE `content` báo trang nạp lại.
 *   → {sessionId, exerciseId, missing, warnings, …, built}; lỗi 400, 409 (ngày đã có buổi: kèm sessions) bằng tiếng Việt;
 *   dryRun: true chỉ tính (lưới đáp án, cảnh báo), không ghi, không build; ngày đã có buổi thì không lỗi mà có `conflict`.
 *   role "table": bảng đề (.csv, .tsv, .xlsx theo mẫu docs/mau/de-thi.csv, Aiken, GIFT; một bảng, tối đa 8 MB) → importMock, cùng lõi với
 *   `node tools/content.mjs mock import`: số câu, Part, đáp án, chữ đề theo bảng (không kèm parts, cau); kết quả thêm format, sheet; lỗi của bảng
 *   (từng hàng) trả 400 và không ghi gì; tệp cột audio, image của bảng cũng chỉ nhận trong content/_inbox/.
 * Tệp lớn theo luồng (tools/lib/stream.mjs, docs/luu-tru/ke-hoach-v3.md §2.1): tệp tĩnh và GET|HEAD /api/files/:id hỗ trợ Range
 * (206, 416); PUT /api/files/:id và POST /api/inbox ghi luồng vào tệp tạm ẩn rồi đổi tên, trần 4 GB cho âm thanh, video,
 * 200 MB cho tệp khác (413), ổ đĩa còn dưới 2 × cỡ tệp thì 507. Tải lên chia khúc kiểu tus, tiếp tục được:
 *   POST /api/upload {name, size, type, target: 'files'|'inbox', date?, note?, kind?, title?, id?, addedAt?} → 201 {id, offset}, Location
 *   PATCH /api/upload/:id (Upload-Offset, Content-Type: application/offset+octet-stream) → 204, Upload-Offset mới (409: lệch)
 *   HEAD /api/upload/:id → Upload-Offset, Upload-Length · POST /api/upload/:id/finish → như PUT /api/files hoặc POST /api/inbox
 *   DELETE /api/upload/:id huỷ. Tối đa 2 phiên cùng nhận khúc (503); phiên dở quá 24 giờ bị dọn.
 * Nói & Viết (tools/lib/engine.mjs, docs/ADR-006-gop-noi-viet.md): GET /api/sw-status → { state, message, version } (kèm header X-Nhip-Server: 1);
 *   POST /api/sw-restart khởi động lại bộ máy (đủ kiểm tra ghi, 409 khi đang cài YouTube/xoá dữ liệu);
 *   /api/sw/<x> (mọi phương thức) chuyển tiếp tới /api/<x> của bộ máy Python sau các kiểm tra ở trên (503 khi chưa sẵn sàng).
 * POST /api/exam-pack/import (thân thô = gói đề .zip) · POST /api/exam-pack/export {session} → { url, name, bytes, files, skipped }, GET url: tải gói về
 *   (tools/lib/exam-pack.mjs; docs/agent/de-thi.md mục 9).
 * POST /api/visual-dict/import (thân thô = tệp .zip do `node tools/visual-dict.mjs pack` xuất, ghi luồng vào tệp tạm, trần 1 GB; cần X-Nhip như mọi
 *   yêu cầu ghi) → { ok, stages, words, files, backup, missing }: kiểm chặt gói (tools/lib/visual-dict-pack.mjs), dựng lại catalog.js từ JSON, giải vào
 *   tai-lieu/.vd-nhap-*, rồi đổi tên: tai-lieu/visual-toeic cũ → tai-lieu/visual-toeic.cu-<YYYYMMDD-HHMMSS> (giữ, không xoá), mới → visual-toeic.
 *   Lỗi: 400 (gói sai), 409 (đang nhập), 413, 507; không đổi gì.
 * Báo thức học (tools/lib/alarm.mjs, docs/ADR-009-bao-thuc.md): GET /api/alarm[?check=1] → { ok, supported, reason, config, next, recent };
 *   POST /api/alarm (phần cấu hình đổi; redo: true đặt lại lịch), /api/alarm/test (reo thử), /api/alarm/skip { day | null },
 *   /api/alarm/today { day, done, busy, active, theme, motion } (tin từ trang). Chỉ main() truyền `alarm` (bộ đặt lịch Windows).
 * GET|POST /api/exit (nút "Thoát Nhịp", tools/lib/exit.mjs; 404 khi máy chủ không nhận lệnh tắt): GET → { busy: { engine, ai }, exiting };
 *   POST {force?} → sao lưu bắt buộc (CSDL Nhịp, CSDL Nói & Viết nếu có, thư mục đồng bộ nếu đã đặt) rồi mới tắt bằng đường onShutdown;
 *   một lượt duy nhất cho mọi lời gọi. Sao lưu trên máy hỏng → 500 { failed } và KHÔNG tắt (force: true thì vẫn tắt); chỉ phần đồng bộ hỏng thì vẫn tắt.
 *   SSE: exiting, exit-failed, bye { at, files, cloud, title } để mọi cửa sổ Nhịp hiện màn "Nhịp đã tắt".
 * Thiết kế và số đo: docs/ADR-003-nhip-v2.md (quyết định 3).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openDb, importState, applyOps, assembleState, isEmpty, currentRev, backupTo, exportState, localISO as dayOf } from './lib/db.mjs';
import * as setupAi from './lib/setup-ai.mjs';
import { createSpellWorker } from './lib/spell.mjs';
import { lookupIpa } from './lib/ipa.mjs';
import { loadCore, lookupCore } from './lib/dict-core.mjs';
import { mergeDict } from './lib/dict.mjs';
import { onlineClients, lookupOnline, readDatamuseKey, CACHE_DAYS } from './lib/dict-online.mjs';
import { createClient, NetError, wikidataSearch, wikidataEntities, commonsFiles, commonsImageSearch, openverseSearch, openverseImage, fileTitle, imageKind, THUMB_WIDTH, OPENVERSE_ID } from './lib/wikimedia.mjs';
import { resolveConcept, rankCandidates, autoChoice, cleanImage, assessVisualizability, meaningParts } from './lib/image-pick.mjs';
import { creditText } from './lib/audio.mjs';
import { createEngine, defaultCommand } from './lib/engine.mjs';
import { createYoutubeSetup } from './lib/youtube-setup.mjs';
import { createAiFind } from './lib/ai-find.mjs';
import { findClaude } from './lib/claude-code.mjs';
import { createAiCompose, COMPOSE_EXT, IMAGE_EXT as COMPOSE_IMAGE_EXT, MAX_FILES as COMPOSE_MAX_FILES, MAX_IMAGE_BYTES } from './lib/ai-compose.mjs';
import { LIMITS, HttpError, limitFor, sizeText, declaredLength, freeSpace, sendFile, receive, moveInto, writeJsonAtomic, cleanTemp, createUploads, tempName, DAY_MS } from './lib/stream.mjs';
import { TYPES, isPublicPath, SECURITY_HEADERS, APP_CSP, allowedHosts, ACTIVE_MIME } from './lib/public.mjs';
import { renameAtomicSync } from './lib/fs-atomic.mjs';
import { tokenCookie, cookieHeaderFor, LEGACY_COOKIE } from './lib/cookie.mjs';
import { installPackage, sweepStale } from './lib/visual-dict-pack.mjs';
import { createAlarmService } from './lib/alarm.mjs';
import { readSyncConfig, writeSyncConfig, validateSyncDir, detectCloudDirs, runCloudBackup, backupErrorReason } from './lib/cloud-backup.mjs';
import { createExit } from './lib/exit.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_PORT = 5180;
export const APP_ID = 'nhip-toeic';
/** --tu-tat: không còn trang Nhịp nào mở (kết nối /api/events) trong chừng này giây thì máy chủ tự tắt. */
export const AUTO_EXIT_S = 120;
/** Tệp ghi cổng đang nghe trong thư mục dữ liệu (tools/launch.mjs, trình cài, trình gỡ đọc để tìm và tắt Nhịp đang chạy). */
export const PORT_FILE = '.cong';

// Trần thân JSON. /api/import nhận bản "Xuất sao lưu" kèm tệp: tệp tối đa 100 MB (js/domain/backup.js TOTAL_LIMIT) thành
// ~134 MB base64 cộng dữ liệu học, nên giữ 256 MB. /api/tx chỉ mang thao tác theo bản ghi (dữ liệu học không kèm tệp):
// 32 MB là dư cho cả nghìn thẻ một lần; trần nhỏ hơn để một yêu cầu lạ không chiếm vài trăm MB bộ nhớ.
const MAX_JSON = 256 * 1024 * 1024;
const MAX_TX_JSON = 32 * 1024 * 1024;
// /api/reset chỉ mang trạng thái mặc định (TA.store.defaults()): vài KB
const MAX_RESET_JSON = 1024 * 1024;
// /api/mock chỉ nhận chữ (khoá dán vào, danh sách đường dẫn): thân vài chục KB là nhiều
const MAX_MOCK_JSON = 1024 * 1024;
// /api/mock/fill nhận chữ dán của cả đề (đề, lời đọc, lời thoại, đoạn văn: vài trăm KB nhiều nhất); chỉ chữ, không tệp
const MAX_FILL_JSON = 2 * 1024 * 1024;
// Lỗi trả trước khi đọc hết thân yêu cầu: thân còn lại lớn hơn mức này (hoặc không rõ cỡ) thì đóng kết nối thay vì đọc bỏ
const DRAIN_MAX = 64 * 1024 * 1024;
// Gói sách Từ điển Hình ảnh (.zip, vài chục MB; ảnh webp đã nén nên zip ≈ dữ liệu): ghi luồng vào tệp tạm, trần 300 MB
const VD_ZIP_MAX = 300 * 1024 * 1024;
const EXAM_ZIP_MAX = 2 * 1024 * 1024 * 1024;
const FILE_ID_RE = /^[\w.-]{1,80}$/;

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    // --tu-tat [giây]: số giây là tuỳ chọn (mặc định AUTO_EXIT_S)
    if (k === 'tu-tat') { out[k] = /^\d+$/.test(argv[i + 1] || '') ? Number(argv[++i]) : true; continue; }
    if (k === 'open') out[k] = true;
    else out[k] = argv[++i];
  }
  return out;
}

/**
 * Nguyên nhân lỗi 500 nói được cho trang mà không lộ đường dẫn, tên bảng hay câu SQL (F-12). node:sqlite gắn errcode
 * (mã SQLite gốc: 5 BUSY, 6 LOCKED, 8 READONLY, 10 IOERR, 13 FULL, 14 CANTOPEN); lỗi tệp có code (EPERM…).
 */
export function publicReason(err) {
  const code = String((err && err.code) || '');
  const msg = String((err && err.message) || '');
  const ec = Number(err && err.errcode) & 0xff;
  if (ec === 8 || /readonly database/i.test(msg)) return 'không ghi được vào du-lieu/nhip.db (tệp hoặc thư mục đang ở chế độ chỉ đọc)';
  if (ec === 13 || code === 'ENOSPC' || /disk is full/i.test(msg)) return 'ổ đĩa đã đầy';
  if (ec === 5 || ec === 6 || /database is locked|database table is locked/i.test(msg) || code === 'EBUSY') return 'dữ liệu đang bị chương trình khác khoá (ứng dụng đồng bộ, phần mềm diệt virus); thử lại sau ít giây';
  if (ec === 10 || /disk I\/O error/i.test(msg)) return 'lỗi đọc ghi ổ đĩa';
  if (ec === 14 || code === 'EPERM' || code === 'EACCES') return 'không có quyền mở tệp trong du-lieu/';
  return 'lỗi không lường trước';
}

// Tên tệp an toàn trên mọi hệ điều hành (F-10): bỏ ký tự cấm của Windows, dấu chấm đầu (tệp ẩn, ".."), dấu chấm và dấu
// cách cuối (Windows tự cắt: "a." trùng "a"), thêm "_" trước tên thiết bị (CON, NUL, COM1…, kể cả "nul.txt").
export const safeName = (s) => {
  let n = String(s || 'tep').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^[. ]+/, '').slice(0, 120).replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(\..*)?$/i.test(n)) n = `_${n}`;
  return n || 'tep';
};

/**
 * Tạo máy chủ (chưa nghe). Trả về { server, close, handle } để dùng trong test.
 * opts: { root, dataDir, port, log }
 */
// setupEnv: { env, home } cho test (nơi tìm cấu hình Claude Desktop, Codex); mặc định là máy thật
// words: { spell(texts) → Promise<{ available, results }>, ipa(word, pos, accent) → Promise<kết quả>,
//   dict(word, pos) → Promise<{ wikt, vi, datamuse }> (phần tra trực tuyến) } thay cho mặc định (test)
// upload: { limits: { file, media }, freeSpace(dir) → byte, ttl, maxActive } thay cho mặc định (test; tools/lib/stream.mjs)
// dictNet: { fetch, minIntervalMs } thay cho fetch thật của phần tra từ điển trực tuyến mặc định (test: không ra mạng); khoá Datamuse
//   của người học đọc từ <dataDir>/.datamuse-key mỗi lần tra (tools/lib/dict-online.mjs readDatamuseKey)
// engine: { command, args, cwd, env, … } của bộ máy Nói & Viết (tools/lib/engine.mjs createEngine); không có thì không chạy bộ máy
//   (test), main() truyền defaultCommand(ROOT)
// youtubeSetup: { findUv, run } thay cho dò uv và chạy uv thật của POST /api/sw-youtube-setup (test; tools/lib/youtube-setup.mjs)
// aiCompose: { find, check, timeoutMs, model } thay cho Claude Code thật của nút "Nhờ AI soạn bài" (test; tools/lib/ai-compose.mjs)
// onShutdown(): có thì POST /api/shutdown (đủ kiểm tra như mọi /api/*) gọi nó sau khi trả lời; main() truyền hàm tắt máy chủ.
// exitOpts: { closeWindows(title), delayMs, graceMs } thay cho đóng cửa sổ ứng dụng thật và độ trễ trước khi tắt của /api/exit (test)
// closeGraceMs: close() chờ các kết nối đang mở tự xong chừng này, quá thì cắt hết (server.closeAllConnections)
export async function createServer({ root = ROOT, dataDir = path.join(ROOT, 'du-lieu'), port = DEFAULT_PORT, log = console.log, setupEnv = {}, words = null, upload = {}, dictNet = {}, engine: engineOpts = null, aiCompose: aiOpts = {}, onShutdown = null, youtubeSetup: ytOpts = {}, alarm = null, closeGraceMs = 5000, exitOpts = {} } = {}) {
  fs.mkdirSync(path.join(dataDir, 'tep'), { recursive: true });
  const limits = { ...LIMITS, ...(upload.limits || {}) };
  const free = upload.freeSpace || freeSpace;
  const ttl = upload.ttl || DAY_MS;
  const h = await openDb(path.join(dataDir, 'nhip.db'));
  // Bộ đệm tra từ điển trực tuyến (không phải dữ liệu học: không vào sao lưu JSON, xoá được bất cứ lúc nào)
  h.db.exec('CREATE TABLE IF NOT EXISTS dict_cache (word TEXT NOT NULL, pos TEXT NOT NULL, json TEXT NOT NULL CHECK (json_valid(json)), fetched_at TEXT NOT NULL, PRIMARY KEY (word, pos))');
  const tokenFile = path.join(dataDir, '.token');
  let token = '';
  try { token = fs.readFileSync(tokenFile, 'utf8').trim(); } catch { /* chưa có */ }
  if (!/^[0-9a-f]{64}$/.test(token)) { token = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(tokenFile, token, { mode: 0o600 }); }
  const hosts = allowedHosts(port);
  let rootReal = root;
  try { rootReal = fs.realpathSync.native(root); } catch { /* giữ root */ }
  const clients = new Set();

  // ---------- Bộ máy Nói & Viết: dữ liệu, cấu hình riêng ở <dataDir>/noi-viet (kế hoạch v4, Q9) ----------
  const swDir = path.join(dataDir, 'noi-viet');
  const engine = engineOpts && typeof engineOpts.status === 'function' && typeof engineOpts.start === 'function'
    ? engineOpts
    : createEngine({ ...(engineOpts || {}), log, env: { TOEIC_DATA_DIR: swDir, TOEIC_CONFIG: path.join(swDir, 'config.toml'), NHIP_MEDIA_ROOT: path.join(root, 'tai-lieu'), ...((engineOpts && engineOpts.env) || {}) } });
  engine.start();
  const rawYoutubeSetup = createYoutubeSetup({ root, engine, log, ...(ytOpts.findUv ? { find: ytOpts.findUv } : {}), ...(ytOpts.run ? { run: ytOpts.run } : {}) });
  let ytSetupRunning = false;
  const youtubeSetup = {
    status: () => ({ running: ytSetupRunning || !!ytOpts.status?.()?.running }),
    async run() {
      if (ytSetupRunning) return { status: 409, body: { ok: false, error: 'Đang cài trình tải YouTube, chờ một chút.' } };
      ytSetupRunning = true;
      try { return await rawYoutubeSetup.run(); } finally { ytSetupRunning = false; }
    },
  };

  const aiCompose = createAiCompose({ root, log, ...aiOpts });
  const aiFind = createAiFind({ log, find: aiOpts.find || findClaude, status: aiCompose.claude, ...(aiOpts.timeoutMs ? { timeoutMs: aiOpts.timeoutMs } : {}), model: aiOpts.model || null });

  // ---------- Sao lưu hằng ngày: du-lieu/sao-luu/nhip-YYYY-MM-DD.db, giữ 14 bản ----------
  const backupDir = path.join(dataDir, 'sao-luu');
  function maybeCloudBackup() {
    try {
      const cfg = readSyncConfig(dataDir);
      if (cfg.dir && cfg.autoDaily) runCloudBackup({ h, dataDir, root, config: cfg, force: false, log });
    } catch (err) { log(`[nhip] không sao lưu đồng bộ được: ${err.message}`); }
  }
  let backupError = null; // lỗi sao lưu gần nhất { message, reason } cho Cài đặt (GET /api/backup); ghi được thì xoá
  /** Ghi bản sao lưu vào `dest` (tệp tạm rồi đổi tên: lỗi thì bản cũ cùng tên còn nguyên). Trả dest hoặc null. */
  function writeBackup(dest) {
    try {
      backupTo(h, dest);
      backupError = null;
      return dest;
    } catch (err) {
      log(`[nhip] không sao lưu được: ${err.message}`);
      const reason = backupErrorReason(err);
      backupError = { message: `Không ghi được bản sao lưu vào du-lieu/sao-luu/: ${reason}.`, reason };
      return null;
    }
  }
  /** Giữ `keep` bản mới nhất khớp `re` (tên xếp theo thời gian). Dọn lỗi không làm bản vừa ghi bị coi là hỏng. */
  function rotateLocal(re, keep) {
    try {
      const old = fs.readdirSync(backupDir).filter((f) => re.test(f)).sort();
      for (const f of old.slice(0, Math.max(0, old.length - keep))) fs.rmSync(path.join(backupDir, f), { force: true });
    } catch (err) { log(`[nhip] không dọn được bản sao lưu cũ: ${err.message}`); }
  }
  function dailyBackup(force = false) {
    const hasMain = !isEmpty(h);
    const hasSw = fs.existsSync(path.join(dataDir, 'noi-viet', 'toeic.sqlite3'));
    if (!hasMain && !hasSw) return null;
    let saved = null;
    if (hasMain) {
      const dest = path.join(backupDir, `nhip-${dayOf()}.db`);
      if (force || !fs.existsSync(dest)) {
        saved = writeBackup(dest);
        if (saved) rotateLocal(/^nhip-\d{4}-\d{2}-\d{2}\.db$/, 14);
      }
    }
    maybeCloudBackup();
    return saved;
  }
  /**
   * Bản riêng trước mỗi lần "Khôi phục từ tệp" (kind 'nhap') hay "Xoá dữ liệu" giữ sao lưu (kind 'xoa'): lần sau hay bản
   * hằng ngày không ghi đè được. Giữ 14 bản mỗi loại.
   */
  function preImportBackup(kind = 'nhap') {
    const name = `nhip-truoc-khi-${kind}-${dayOf()}-${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}`;
    let dest = path.join(backupDir, `${name}.db`);
    for (let i = 2; fs.existsSync(dest); i++) dest = path.join(backupDir, `${name}-${i}.db`);
    const saved = writeBackup(dest);
    if (saved) rotateLocal(new RegExp(`^nhip-truoc-khi-${kind}-\\d{4}-\\d{2}-\\d{2}-\\d{6}(?:-\\d+)?\\.db$`), 14);
    return saved;
  }
  dailyBackup();

  // ---------- SSE ----------
  function broadcast(event, data) {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) { try { res.write(msg); } catch { clients.delete(res); } }
  }
  const ping = setInterval(() => { for (const res of clients) { try { res.write(': ping\n\n'); } catch { clients.delete(res); } } }, 25000);
  ping.unref();
  // data/content.js đổi (npm run build, MCP publish) → báo trang nạp lại nội dung lớp
  const contentFile = path.join(root, 'data', 'content.js');
  let contentMtime = 0;
  try { contentMtime = fs.statSync(contentFile).mtimeMs; } catch { /* chưa build */ }
  const watcher = setInterval(() => {
    let m = 0;
    try { m = fs.statSync(contentFile).mtimeMs; } catch { return; }
    if (m !== contentMtime) { contentMtime = m; broadcast('content', { at: Date.now() }); }
  }, 1000);
  watcher.unref();

  // ---------- Báo thức học (tools/lib/alarm.mjs): chỉ main() truyền `alarm`; không có thì supported: false, không đụng lịch thật ----------
  const alarmSvc = createAlarmService({ alarm, dataDir, root, log });
  alarmSvc.start().catch((e) => log(`[nhip] báo thức: ${e && e.message}`));
  const exiter = createExit({
    h, dataDir, root, engine, aiCompose, aiFind, log, broadcast,
    endClients: () => { for (const res of clients) { try { res.end(); } catch { /* bỏ qua */ } } clients.clear(); },
    onShutdown: typeof onShutdown === 'function' ? () => onShutdown('thoat') : null, ...exitOpts,
  });

  // ---------- Tiện ích HTTP ----------
  const send = (res, status, body, headers = {}) => {
    const buf = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
    res.writeHead(status, { 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...(typeof body === 'object' && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json; charset=utf-8' } : {}), ...headers });
    res.end(buf);
  };
  const fail = (res, status, error) => send(res, status, { ok: false, error });
  // Thân vượt trần: trả 413 có lý do thay vì cắt ngang socket. Không ép đóng kết nối: trình xử lý lỗi bên dưới chỉ đóng khi
  // phần thân còn lại lớn hơn DRAIN_MAX, còn lại thì đọc bỏ; đóng khi client còn đang gửi làm Linux trả RST, trang mất lời báo.
  const tooBig = (limit) => new HttpError(413, `thân yêu cầu lớn hơn ${sizeText(limit)}`);
  function readBody(req, limit) {
    return new Promise((resolve, reject) => {
      const chunks = []; let n = 0, over = false;
      req.on('data', (c) => {
        if (over) return;
        n += c.length;
        if (n > limit) { over = true; chunks.length = 0; reject(tooBig(limit)); } else chunks.push(c);
      });
      req.on('end', () => { if (!over) resolve(Buffer.concat(chunks)); });
      req.on('error', reject);
    });
  }
  async function readJson(req, limit = MAX_JSON) {
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) throw Object.assign(new Error('cần Content-Type: application/json'), { status: 415 });
    const len = declaredLength(req);
    if (len != null && len > limit) throw tooBig(limit);
    const buf = await readBody(req, limit);
    try { return JSON.parse(buf.toString('utf8')); } catch { throw Object.assign(new Error('JSON hỏng'), { status: 400 }); }
  }
  const cookies = (req) => Object.fromEntries(String(req.headers.cookie || '').split(';').map((x) => x.trim().split('=')).filter((x) => x[0]).map(([k, ...v]) => [k, v.join('=')]));
  // Tên cookie theo cổng (tools/lib/cookie.mjs): hai Nhịp ở hai cổng không ghi đè mã của nhau. Tên cũ nhip_token vẫn được nhận
  // (trang mở từ bản trước chưa tải lại); tải lại trang thì nhận cookie tên mới
  const cookieName = tokenCookie(port);
  const cookieHeader = `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/`;
  // So mã thông báo trong thời gian không đổi (timingSafeEqual cần hai bộ đệm cùng độ dài)
  const tokenBuf = Buffer.from(token);
  const tokenOk = (v) => { const b = Buffer.from(String(v ?? '')); return b.length === tokenBuf.length && crypto.timingSafeEqual(b, tokenBuf); };

  /** Kết quả `status --json` (hộp thư, ghi chú người học); null khi lệnh lỗi. */
  async function inboxStatus() {
    const out = await new Promise((resolve) => execFile(process.execPath, [path.join(root, 'tools', 'content.mjs'), 'status', '--json'],
      { cwd: root, timeout: 30000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => resolve(err ? null : stdout)));
    try { return JSON.parse(out); } catch { return null; }
  }

  // ---------- Tệp đính kèm: byte ở du-lieu/tep/<sha256>, thông tin trong bảng files ----------
  const tepDir = path.join(dataDir, 'tep');
  const fileMeta = (id) => h.db.prepare('SELECT id, name, type, size, sha256, added_at AS addedAt FROM files WHERE id = ?').get(id);
  function removeFile(id) {
    const m = fileMeta(id);
    if (!m) return false;
    h.db.prepare('DELETE FROM files WHERE id = ?').run(id);
    const still = h.db.prepare('SELECT 1 FROM files WHERE sha256 = ? LIMIT 1').get(m.sha256);
    if (!still) fs.rmSync(path.join(tepDir, m.sha256), { force: true });
    return true;
  }
  function upsertFile(meta, size, sha) {
    h.db.prepare(`INSERT INTO files (id, name, type, size, sha256, added_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, type = excluded.type, size = excluded.size, sha256 = excluded.sha256, added_at = excluded.added_at`)
      .run(String(meta.id), safeName(meta.name), String(meta.type || 'application/octet-stream').slice(0, 100), size, sha, String(meta.addedAt || new Date().toISOString()));
    return fileMeta(String(meta.id));
  }
  // Tệp trong sao lưu JSON (base64, đã ở trong bộ nhớ): ghi qua tệp tạm rồi đổi tên
  function putFile(meta, buf) {
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    const dest = path.join(tepDir, sha);
    if (!fs.existsSync(dest)) {
      const tmp = path.join(tepDir, tempName());
      try {
        fs.writeFileSync(tmp, buf, { flag: 'wx' });
        renameAtomicSync(tmp, dest);
      } catch (e) {
        fs.rmSync(tmp, { force: true });
        throw e;
      }
    }
    return upsertFile(meta, buf.length, sha);
  }
  // Tệp đã nhận đủ (tệp tạm trong du-lieu/tep/, cùng ổ) → du-lieu/tep/<sha256>, trùng nội dung thì bỏ bản mới. Chạy liền
  // một mạch (không await) nên không xen được với DELETE: không có tệp mồ côi, không có bản ghi trỏ vào tệp vừa bị xoá.
  function storeFile(meta, src, size, sha) {
    const dest = path.join(tepDir, sha);
    if (fs.existsSync(dest)) fs.rmSync(src, { force: true });
    else renameAtomicSync(src, dest);
    return upsertFile(meta, size, sha);
  }

  // ---------- Xoá dữ liệu (Cài đặt → Dữ liệu → Xoá dữ liệu…) ----------
  // Xoá tệp con của dir (tên khớp keep thì giữ); lỗi từng tệp gom vào miss, không dừng giữa chừng.
  function emptyDir(dir, miss, keep = null) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch (err) { if (err.code !== 'ENOENT') miss.push(path.relative(dataDir, dir) || dir); return; }
    for (const n of names) {
      if (keep && keep.test(n)) continue;
      try { fs.rmSync(path.join(dir, n), { recursive: true, force: true, maxRetries: 3 }); } catch { miss.push(path.relative(dataDir, path.join(dir, n)).split(path.sep).join('/')); }
    }
  }
  let resetting = false;
  const lieuDir = path.join(root, 'tai-lieu');
  const sessionsDir = path.join(root, 'content', 'sessions');
  const BOOK_DIR = /^(visual-toeic(\.cu-[\w-]+)?|\.vd-nhap-[0-9a-f]+)$/;
  /** Xoá các mục con của dir khớp pick; mục không xoá được ghi vào miss (đường dẫn tính từ gốc dự án). */
  function removeIn(dir, pick, miss) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch (err) { if (err.code !== 'ENOENT') miss.push(path.relative(root, dir).split(path.sep).join('/')); return 0; }
    let n = 0;
    for (const name of names) {
      if (!pick(name)) continue;
      try { fs.rmSync(path.join(dir, name), { recursive: true, force: true, maxRetries: 3 }); n += 1; } catch { miss.push(path.relative(root, path.join(dir, name)).split(path.sep).join('/')); }
    }
    return n;
  }
  /**
   * POST /api/reset {client, data, sw?, backups?, books?, content?}: data là trạng thái mặc định của ứng dụng (TA.store.defaults()).
   * Luôn xoá: dữ liệu học trong nhip.db, tệp đính kèm, ảnh từ vựng (du-lieu/tep/), bộ đệm tra từ điển.
   * sw: thêm bài Nói & Viết (du-lieu/noi-viet/: bản ghi âm, bài viết, điểm, đề tự thêm; giữ config.toml và model; đề mẫu được
   *   bộ máy cài lại khi khởi động). backups: thêm bản sao lưu trong du-lieu/sao-luu/. Giữ sao lưu thì ghi trước một bản
   *   nhip-truoc-khi-xoa-…db để lỡ tay còn khôi phục được; không ghi được bản đó thì không xoá gì (500).
   * books: thêm sách Từ điển Hình ảnh đã nhập (tai-lieu/visual-toeic, các bản cũ visual-toeic.cu-*, thư mục nhập dở .vd-nhap-*).
   * content: thêm bài học, bộ đề đã thêm vào sổ (content/sessions/*, tai-lieu/* trừ README.md và sách), rồi dựng lại data/content.js.
   *   Bản mã nguồn (có .git) từ chối content (400): nội dung lớp ở đó là của dự án.
   * Bản sao lưu trong thư mục đồng bộ (OneDrive…) và bản xuất .json người học đã tải về không bị đụng tới.
   */
  async function resetAll(req, res) {
    const j = await readJson(req, MAX_RESET_JSON);
    const data = j && j.data;
    if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.sessions) || !Array.isArray(data.vocab)) return fail(res, 400, 'cần {data} là trạng thái trống của Nhịp');
    const wantSw = j.sw === true, wantBackups = j.backups === true, wantBooks = j.books === true, wantContent = j.content === true;
    if (resetting) return fail(res, 409, 'Đang xoá dữ liệu, chờ xong.');
    if (wantContent && fs.existsSync(path.join(root, '.git'))) return fail(res, 400, 'Đây là bản mã nguồn (có .git): bài học, bộ đề trong content/ là của dự án nên không xoá từ ứng dụng. Bỏ ô đó rồi xoá lại.');
    if ((wantBooks && vdBusy) || (wantContent && examPackBusy)) return fail(res, 409, 'Đang nhập một gói sách hoặc gói đề. Chờ xong rồi xoá.');
    if (youtubeSetup.status().running) return fail(res, 409, 'Đang cài trình tải YouTube. Chờ xong rồi xoá dữ liệu.');
    if (wantContent && aiCompose.busy()) return fail(res, 409, 'AI đang soạn bài. Chờ xong hoặc bấm Dừng rồi xoá.');
    if (wantSw && engine.ready() && await engine.busy()) return fail(res, 409, 'Bộ máy Nói & Viết đang phân tích hoặc chấm bài. Chờ xong rồi xoá.');
    resetting = true;
    try {
      let safety = null;
      if (!wantBackups && !isEmpty(h)) {
        safety = preImportBackup('xoa');
        if (!safety) return fail(res, 500, `Không sao lưu được dữ liệu hiện có vào du-lieu/sao-luu/ nên chưa xoá gì: ${backupError.reason}. Hãy xử lý rồi thử lại.`);
      }
      const miss = [];
      importState(h, data, { client: String(j.client || 'reset').slice(0, 64) });
      h.db.exec('DELETE FROM files; DELETE FROM dict_cache');
      emptyDir(tepDir, miss, /^\.upload$/);
      const removed = { learning: true, files: true, sw: false, backups: false };
      if (wantSw) {
        const wasOn = engine.status().state !== 'missing';
        await engine.stop();
        for (const n of ['sessions', 'writing_sessions', 'exams', 'toeic.sqlite3', 'toeic.sqlite3-wal', 'toeic.sqlite3-shm', 'mcp_last_call.json']) {
          const f = path.join(swDir, n);
          try { fs.rmSync(f, { recursive: true, force: true, maxRetries: 3 }); } catch { miss.push(`noi-viet/${n}`); }
        }
        if (wasOn) engine.start();
        removed.sw = true;
      }
      if (wantBackups) { emptyDir(backupDir, miss); removed.backups = true; backupError = null; }
      if (wantBooks) { removeIn(lieuDir, (n) => BOOK_DIR.test(n), miss); removed.books = true; }
      if (wantContent) {
        removeIn(sessionsDir, (n) => n !== 'README.md', miss);
        removeIn(lieuDir, (n) => n !== 'README.md' && !BOOK_DIR.test(n), miss);
        const built = await buildContent();
        if (!built.ok) miss.push('data/content.js (dựng lại không được)');
        removed.content = true;
      }
      const rev = currentRev(h);
      broadcast('change', { rev, client: j.client || null, full: true });
      log(`[nhip] đã xoá dữ liệu (Nói & Viết: ${wantSw ? 'có' : 'không'}, sao lưu: ${wantBackups ? 'có' : 'không'}, sách: ${wantBooks ? 'có' : 'không'}, bài học & bộ đề: ${wantContent ? 'có' : 'không'})${miss.length ? `; chưa xoá được: ${miss.join(', ')}` : ''}`);
      return send(res, 200, { ok: true, rev, removed, safetyBackup: safety ? path.relative(root, safety).split(path.sep).join('/') : null, notRemoved: miss });
    } finally { resetting = false; }
  }

  // ---------- Hộp thư: content/_inbox/<ngày>/<tên>, ghi chú của người học trong _meta.json ----------
  const inboxDir = path.join(root, 'content', '_inbox');
  // Chuyển tệp đã nhận đủ vào hộp thư (tên trùng thì thêm -2, -3…, không ghi đè) rồi ghi chú vào _meta.json
  // kind, title (tuỳ chọn): loại gói tệp người học gửi ("dictation": video + phụ đề cần làm giàu thành bài chép chính tả) và tên gọi
  async function saveInbox({ date, name, note, kind, title }, src, size) {
    const dir = path.join(inboxDir, date);
    fs.mkdirSync(dir, { recursive: true });
    // _meta.json là tệp ghi chú của ngày: tệp người học tên như vậy (Windows: không phân biệt hoa thường, bỏ dấu chấm,
    // dấu cách cuối) đổi thành tep-_meta.json, không thì bị ghi chú ghi đè ngay sau khi chuyển vào
    const dest = await moveInto(src, dir, /^_meta\.json[. ]*$/i.test(name) ? `tep-${name.replace(/[. ]+$/, '')}` : name);
    const metaFile = path.join(dir, '_meta.json');
    let meta = {};
    try { meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch { /* chưa có */ }
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) meta = {};
    meta.date = date;
    const entry = { name: path.basename(dest), size, note: String(note || '').slice(0, 500), at: new Date().toISOString() };
    if (/^[a-z][a-z-]{0,19}$/.test(String(kind || ''))) entry.kind = String(kind);
    if (String(title || '').trim()) entry.title = String(title).replace(/\s+/g, ' ').trim().slice(0, 200);
    meta.files = [...(Array.isArray(meta.files) ? meta.files : []), entry];
    writeJsonAtomic(metaFile, meta, 2);
    return { ok: true, file: path.relative(root, dest).split(path.sep).join('/') };
  }

  // ---------- Nhận tệp theo luồng ----------
  // Trước khi đọc thân: Content-Length vượt trần → 413; ổ còn dưới 2 × cỡ tệp → 507. Trả về trần cho receive().
  function admit(req, name, type, dir) {
    const limit = limitFor(name, type, limits);
    const len = declaredLength(req);
    if (len != null && len > limit) throw new HttpError(413, `tệp lớn hơn ${sizeText(limit)} (âm thanh, video tối đa ${sizeText(limits.media)}, tệp khác ${sizeText(limits.file)})`, { close: true });
    if (len != null && free(dir) < 2 * len) throw new HttpError(507, 'ổ đĩa không đủ chỗ trống (cần ít nhất gấp đôi cỡ tệp)', { close: true });
    return limit;
  }
  // Phiên tải lên chia khúc: du-lieu/tep/.upload/<id>.json + <id>.part
  const uploads = createUploads({
    dir: path.join(tepDir, '.upload'), ttl, maxActive: upload.maxActive || 2, free,
    finish: (s, part, sha) => (s.target === 'inbox'
      ? saveInbox(s, part, s.size)
      : { ok: true, ...storeFile({ id: s.fileId, name: s.name, type: s.type, addedAt: s.addedAt }, part, s.size, sha) }),
  });
  // Khởi động: dọn phiên dở quá 24 giờ và tệp tạm còn sót khi máy chủ bị dừng giữa lúc nhận tệp
  uploads.clean();
  cleanTemp(tepDir, ttl);
  try {
    for (const d of fs.readdirSync(inboxDir, { withFileTypes: true })) if (d.isDirectory()) cleanTemp(path.join(inboxDir, d.name), ttl);
  } catch { /* chưa có hộp thư */ }

  // ---------- API ----------
  async function api(req, res, url) {
    const p = url.pathname, m = req.method;
    const write = m !== 'GET' && m !== 'HEAD';
    if (write && req.headers['x-nhip'] !== '1') return fail(res, 403, 'thiếu X-Nhip');
    if (p === '/api/sw-status' && m === 'GET') {
      // Không bật lại bộ máy khi đang xoá dữ liệu (tệp CSDL đang bị xoá) hay khi máy chủ đang tắt
      if (!youtubeSetup.status().running && !resetting && !closing) engine.probe?.();
      return send(res, 200, engine.status(), { 'X-Nhip-Server': '1' });
    }
    if (p === '/api/sw-restart' && m === 'POST') {
      if (youtubeSetup.status().running) return fail(res, 409, 'Đang cài trình tải YouTube. Chờ xong rồi khởi động lại bộ máy.');
      if (resetting) return fail(res, 409, 'Đang xoá dữ liệu. Chờ xong rồi khởi động lại bộ máy.');
      if (engine.ready() && await engine.busy()) return fail(res, 409, 'Bộ máy Nói & Viết đang phân tích hoặc chấm bài. Chờ xong rồi khởi động lại.');
      await engine.restart();
      return send(res, 200, { ok: true, ...engine.status() });
    }
    // Cài/cập nhật trình tải YouTube của bộ máy (P6.1): chỉ khi người học bấm; tools/lib/youtube-setup.mjs
    if (p === '/api/sw-youtube-setup' && m === 'POST') {
      if (resetting) return fail(res, 409, 'Đang xoá dữ liệu, thử lại sau');
      const r = await youtubeSetup.run();
      return send(res, r.status, r.body);
    }
    if (p === '/api/sw' || p.startsWith('/api/sw/')) {
      // Đường chép đoạn nghe nhận đường dẫn tệp: chỉ máy chủ này được gọi (qua /api/mock/transcribe, tự tra tệp từ nội dung của đề)
      // So sau khi giải mã %xx: bộ máy cũng giải mã trước khi tìm đường, nên "transcribe-cli%70" vẫn tới đúng chỗ đó.
      let plain;
      try { plain = decodeURIComponent(p); } catch { return fail(res, 400, 'địa chỉ không hợp lệ'); }
      if (/^\/api\/sw\/+exam\/+transcribe-clip\/*$/i.test(plain)) return fail(res, 404, 'không có đường này');
      if (!engine.ready()) {
        const st = engine.status();
        throw new HttpError(503, st.state === 'starting' ? 'Bộ máy Nói & Viết đang khởi động' : st.message || 'Bộ máy Nói & Viết chưa chạy', { body: { engine: st } });
      }
      return engine.proxy(req, res, p.slice('/api/sw'.length) + url.search);
    }
    if (p === '/api/health' && m === 'GET' && exiter.sealed()) return send(res, 503, { ok: false, exiting: true, error: 'Nhịp đang tắt' });
    if (p === '/api/health' && m === 'GET') return send(res, 200, { ok: true, app: APP_ID, rev: currentRev(h), empty: isEmpty(h), node: process.version });
    // Trình cài, trình gỡ, trình mở tắt Nhịp đang chạy ẩn (không còn cửa sổ để đóng): trả lời trước, rồi tắt như Ctrl+C
    if (p === '/api/shutdown' && m === 'POST') {
      if (typeof onShutdown !== 'function') return fail(res, 404, 'máy chủ này không nhận lệnh tắt');
      send(res, 200, { ok: true });
      setImmediate(() => onShutdown('api'));
      return undefined;
    }
    if (p === '/api/exit' && (m === 'GET' || m === 'POST')) {
      if (typeof onShutdown !== 'function') return fail(res, 404, 'máy chủ này không nhận lệnh tắt');
      if (m === 'GET') return send(res, 200, await exiter.status());
      const j = await readJson(req, 64 * 1024);
      const out = await exiter.run({ force: !!(j && j.force === true) });
      return send(res, out.status, out.body);
    }
    if (p === '/api/state' && m === 'GET') {
      if (isEmpty(h)) return send(res, 200, { empty: true }, { 'X-Rev': String(currentRev(h)) });
      const t0 = performance.now();
      const { rev, body } = assembleState(h);
      return send(res, 200, body, { 'Content-Type': 'application/json; charset=utf-8', 'X-Rev': String(rev), 'Server-Timing': `db;dur=${(performance.now() - t0).toFixed(1)}` });
    }
    if ((p === '/api/tx' || p === '/api/import') && m === 'POST' && exiter.sealed()) return fail(res, 503, 'Nhịp đang tắt, bản sao lưu đã chốt');
    if (p === '/api/tx' && m === 'POST') {
      const j = await readJson(req, MAX_TX_JSON);
      if (!j || typeof j !== 'object' || Array.isArray(j)) return fail(res, 400, 'thân yêu cầu phải là đối tượng {client, ops}');
      const t0 = performance.now();
      const ops = j.ops || [];
      const rev = applyOps(h, ops, String(j.client || '').slice(0, 64) || null);
      if (ops.length) broadcast('change', { rev, client: j.client || null }); // không thao tác nào: không báo tab khác
      dailyBackup();
      return send(res, 200, { ok: true, rev, ms: +(performance.now() - t0).toFixed(2) });
    }
    if (p === '/api/import' && m === 'POST') {
      const j = await readJson(req);
      const data = j && j.app === APP_ID && j.data ? j.data : j && j.data ? j.data : j;
      if (!data || typeof data !== 'object' || !Array.isArray(data.sessions) || !Array.isArray(data.vocab)) return fail(res, 400, 'không phải dữ liệu Nhịp');
      // Nhập thay TOÀN BỘ dữ liệu: không có bản sao lưu của dữ liệu hiện có thì không nhập (không có đường lui)
      if (!isEmpty(h) && !preImportBackup()) {
        return fail(res, 500, `Không sao lưu được dữ liệu hiện có vào du-lieu/sao-luu/ nên chưa nhập gì: ${backupError.reason}. Hãy xử lý rồi thử lại.`);
      }
      const n = importState(h, data, { client: String(j.client || 'import') });
      let files = 0;
      for (const f of Array.isArray(j.files) ? j.files : []) {
        if (f && f.id != null && FILE_ID_RE.test(String(f.id)) && typeof f.data === 'string') { putFile(f, Buffer.from(f.data.replace(/^data:[^,]*,/, ''), 'base64')); files++; }
      }
      const rev = currentRev(h);
      broadcast('change', { rev, client: j.client || null, full: true });
      return send(res, 200, { ok: true, rev, records: n, files });
    }
    if (p === '/api/reset' && m === 'POST') return resetAll(req, res);
    if (p === '/api/export' && m === 'GET') {
      return send(res, 200, exportState(h), { 'Content-Disposition': `attachment; filename="nhip-sao-luu-${dayOf()}.json"` });
    }
    if (p === '/api/backup' && m === 'GET') {
      return send(res, 200, { ok: true, error: backupError });
    }
    if (p === '/api/backup' && m === 'POST') {
      const dest = dailyBackup(true);
      const error = dest ? null : isEmpty(h) ? 'Chưa có dữ liệu để sao lưu.' : backupError.message;
      return send(res, 200, { ok: !!dest, file: dest ? path.relative(root, dest).split(path.sep).join('/') : null, error });
    }
    if (p === '/api/backup-sync' && m === 'GET') {
      return send(res, 200, { ok: true, config: readSyncConfig(dataDir), suggestions: detectCloudDirs() });
    }
    if (p === '/api/backup-sync' && m === 'POST') {
      const j = await readJson(req, 64 * 1024);
      if (!j || typeof j !== 'object' || Array.isArray(j)) return fail(res, 400, 'cần JSON cấu hình');
      const v = validateSyncDir(j.dir ?? '', { root, dataDir });
      if (!v.ok) return fail(res, 400, v.error);
      const cur = readSyncConfig(dataDir);
      const next = { ...cur, dir: v.dir, autoDaily: !!j.autoDaily, keep: j.keep ?? cur.keep };
      try { writeSyncConfig(dataDir, next); } catch (err) {
        log(`[nhip] không lưu được cấu hình sao lưu đồng bộ: ${err.message}`);
        return fail(res, 503, `Không lưu được cấu hình sao lưu đồng bộ (du-lieu/.backup-sync.json): ${backupErrorReason(err)}. Thử lại sau ít giây.`);
      }
      return send(res, 200, { ok: true, config: readSyncConfig(dataDir), suggestions: detectCloudDirs() });
    }
    if (p === '/api/backup-sync/run' && m === 'POST') {
      const j = await readJson(req, 64 * 1024);
      // runCloudBackup chạy đồng bộ từ đầu tới cuối (không await): hai lần bấm cùng lúc chạy nối tiếp, không ghi đè tệp tạm
      // của nhau (test F-15). Đổi nó sang bất đồng bộ thì phải thêm khoá ở đây (409 "Đang sao lưu").
      const out = runCloudBackup({ h, dataDir, root, force: j?.force !== false, log });
      const config = readSyncConfig(dataDir);
      if (!out.ok) return send(res, 400, { ok: false, error: out.error, config });
      return send(res, 200, { ...out, config });
    }
    if (p === '/api/alarm' && m === 'GET') return send(res, 200, await alarmSvc.get({ check: url.searchParams.get('check') === '1' }));
    if (p === '/api/alarm' && m === 'POST') return send(res, 200, await alarmSvc.post(await readJson(req, 64 * 1024)));
    if (p === '/api/alarm/test' && m === 'POST') return send(res, 200, await alarmSvc.test());
    if (p === '/api/alarm/skip' && m === 'POST') return send(res, 200, await alarmSvc.skip(await readJson(req, 4 * 1024)));
    if (p === '/api/alarm/today' && m === 'POST') return send(res, 200, alarmSvc.today(await readJson(req, 4 * 1024)));
    if (p === '/api/events' && m === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`retry: 2000\nevent: hello\ndata: ${JSON.stringify({ rev: currentRev(h) })}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return undefined;
    }
    if (p === '/api/files' && m === 'GET') {
      return send(res, 200, h.db.prepare('SELECT id, name, type, size, added_at AS addedAt FROM files ORDER BY added_at').all());
    }
    const fm = p.match(/^\/api\/files\/([\w.-]{1,80})$/);
    if (fm) {
      const id = fm[1];
      if (m === 'GET' || m === 'HEAD') {
        const meta = fileMeta(id);
        if (!meta) return fail(res, 404, 'không có tệp');
        // Chỉ loại "trơ" mới mở thẳng; HTML, SVG… tải về, và mọi tệp chạy trong sandbox (không đọc được cookie, API)
        const viewable = /^(application\/pdf|image\/(png|jpeg|gif|webp|avif|bmp)|audio\/[\w.+-]+|video\/[\w.+-]+|text\/plain)(;|$)/i.test(meta.type || '');
        // Theo luồng, có Range: video lớn tua được (trình duyệt cần 206), máy chủ không nạp cả tệp vào bộ nhớ
        const sent = await sendFile(req, res, path.join(tepDir, meta.sha256), { 'Content-Type': viewable ? meta.type : 'application/octet-stream', 'Content-Disposition': `${viewable ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(meta.name)}`, 'Content-Security-Policy': 'sandbox', ...SECURITY_HEADERS });
        return sent ? undefined : fail(res, 404, 'không có tệp');
      }
      if (m === 'PUT') {
        let name = 'tep';
        try { name = decodeURIComponent(String(req.headers['x-file-name'] || 'tep')); } catch { /* giữ mặc định */ }
        const type = req.headers['content-type'];
        const got = await receive(req, tepDir, admit(req, name, type, tepDir));
        let meta;
        try { meta = storeFile({ id, name, type, addedAt: req.headers['x-added-at'] }, got.tmp, got.size, got.sha256); }
        catch (e) { fs.rmSync(got.tmp, { force: true }); throw e; }
        return send(res, 200, { ok: true, ...meta });
      }
      if (m === 'DELETE') return send(res, 200, { ok: removeFile(id) });
    }
    if (p === '/api/files' && m === 'DELETE') {
      for (const r of h.db.prepare('SELECT id FROM files').all()) removeFile(r.id);
      return send(res, 200, { ok: true });
    }
    // Cài máy chủ MCP nhip cho Claude Desktop, Codex (Cài đặt → Trợ lý AI → Tự cài): GET xem, POST ghi (gộp, sao lưu tệp cũ)
    // Chính tả và phiên âm cho ô nhập từ vựng
    if (p === '/api/spell' && m === 'GET') {
      const w = String(url.searchParams.get('w') || '').trim().slice(0, 100);
      if (!w) return send(res, 200, { available: true, errors: [] });
      const r = await wordTools().spell([w]);
      return send(res, 200, { available: !!r.available, errors: (r.results && r.results.get(w)) || [], error: r.error || '' });
    }
    if (p === '/api/ipa' && m === 'GET') {
      const w = String(url.searchParams.get('w') || '').trim().slice(0, 80);
      const pos = String(url.searchParams.get('pos') || '').slice(0, 5);
      const accent = url.searchParams.get('accent') === 'uk' ? 'uk' : 'us';
      if (!w) return fail(res, 400, 'thiếu từ');
      try {
        const r = await wordTools().ipa(w, pos, accent);
        return send(res, 200, r ? { ...r, source: 'wiktionary' } : { ipa: null });
      } catch (e) {
        return fail(res, 502, e instanceof NetError ? e.message : `không tìm được: ${e.message}`);
      }
    }
    if (p === '/api/dict' && m === 'GET') return apiDict(res, url);
    if (p === '/api/word-image' && m === 'GET') return apiWordImage(res, url);
    if (p === '/api/word-image/pick' && m === 'POST') return apiWordImagePick(req, res);
    if (p === '/api/mock' && m === 'POST') return apiMock(req, res);
    if (p === '/api/mock/fill' && m === 'POST') return apiMockFill(req, res);
    if (p === '/api/mock/transcribe' && m === 'POST') return apiMockTranscribe(req, res);
    if (p === '/api/visual-dict/import' && m === 'POST') return apiVisualDictImport(req, res);
    if (p === '/api/exam-pack/import' && m === 'POST') return apiExamPackImport(req, res);
    if (p === '/api/exam-pack/export' && m === 'POST') return apiExamPackExport(req, res);
    if (p === '/api/exam-pack/export' && m === 'GET') return apiExamPackFile(req, res, url);
    if (p === '/api/setup-ai' && m === 'GET') return send(res, 200, { rows: setupAi.plan({ root, ...setupEnv }) });
    if (p === '/api/setup-ai' && m === 'POST') {
      await readJson(req);
      const rows = setupAi.apply({ root, ...setupEnv });
      log(`Trợ lý AI: ${rows.map((r) => `${r.label} ${r.changed ? 'đã cài' : r.status}`).join(', ') || 'không thấy trợ lý nào'}`);
      return send(res, 200, { rows });
    }
    if (p === '/api/ai-soan' && m === 'GET') return send(res, 200, { claude: await aiCompose.claude(url.searchParams.get('moi') === '1'), job: aiCompose.job() });
    if (p === '/api/ai-soan' && m === 'POST') {
      const j = await readJson(req);
      if (!j || typeof j !== 'object' || !/^\d{4}-\d{2}-\d{2}$/.test(String(j.date || '')) || !Array.isArray(j.files)) return fail(res, 400, 'cần JSON {date: YYYY-MM-DD, files: [tên trong hộp thư], consent: true}');
      if (resetting) return fail(res, 409, 'Đang xoá dữ liệu, thử lại sau');
      const names = [...new Set(j.files.map(String))];
      if (!names.length) return fail(res, 400, 'Chọn ít nhất một tệp.');
      if (names.length > COMPOSE_MAX_FILES) return fail(res, 400, `Mỗi lượt tối đa ${COMPOSE_MAX_FILES} tệp.`);
      // Chỉ nhận đúng tên đang có trong hộp thư: không có đường dẫn nào khác lọt vào danh sách AI được đọc
      const st = await inboxStatus();
      if (!st) return fail(res, 500, 'không đọc được hộp thư (node tools/content.mjs status)');
      const files = [];
      for (const n of names) {
        const f = st.inbox.files.find((x) => x.name === n);
        if (!f) return fail(res, 404, `Không thấy "${n.slice(0, 120)}" trong hộp thư. Bấm Làm mới.`);
        if (!COMPOSE_EXT.includes(path.extname(n).toLowerCase())) return fail(res, 400, `"${n}": chưa hỗ trợ loại tệp này.`);
        if (COMPOSE_IMAGE_EXT.includes(path.extname(n).toLowerCase()) && f.size > MAX_IMAGE_BYTES) return fail(res, 400, `"${n}": ảnh lớn hơn ${sizeText(MAX_IMAGE_BYTES)}. Thu nhỏ rồi gửi lại.`);
        files.push({ path: `content/_inbox/${n}`, note: f.learnerNote || '' });
      }
      const r = await aiCompose.start({ date: j.date, files, consent: j.consent });
      return send(res, r.status, r.body);
    }
    if (p === '/api/ai-tim' && m === 'GET') return send(res, 200, { claude: await aiCompose.claude(url.searchParams.get('moi') === '1'), job: aiFind.job() });
    if (p === '/api/ai-tim' && m === 'POST') {
      const j = await readJson(req);
      const r = await aiFind.start(j && typeof j === 'object' ? j : {});
      return send(res, r.status, r.body);
    }
    if (p === '/api/ai-tim/dung' && m === 'POST') return send(res, 200, { ok: aiFind.stop(), job: aiFind.job() });
    if (p === '/api/ai-soan/dung' && m === 'POST') return send(res, 200, { ok: aiCompose.stop(), job: aiCompose.job() });
    if (p === '/api/inbox' && m === 'GET') {
      const st = await inboxStatus();
      if (!st) return fail(res, 500, 'không đọc được hộp thư (node tools/content.mjs status)');
      return send(res, 200, { today: st.today, files: st.inbox.files.map((x) => ({ name: x.name, size: x.size, date: x.date, note: x.learnerNote || '', kind: x.kind || '', title: x.learnerTitle || '', done: (x.attached || []).length > 0 })), skipped: st.inbox.skipped });
    }
    if (p === '/api/inbox' && m === 'POST') {
      const date = url.searchParams.get('date') || dayOf();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail(res, 400, 'ngày phải dạng YYYY-MM-DD');
      const name = safeName(url.searchParams.get('name'));
      const dir = path.join(inboxDir, date);
      // Ghi luồng vào tệp tạm ẩn ngay trong thư mục ngày (status không liệt kê tệp ẩn), đổi tên khi nhận đủ
      const got = await receive(req, dir, admit(req, name, req.headers['content-type'], dir), name);
      let out;
      try { out = await saveInbox({ date, name, note: url.searchParams.get('note'), kind: url.searchParams.get('kind'), title: url.searchParams.get('title') }, got.tmp, got.size); }
      catch (e) { fs.rmSync(got.tmp, { force: true }); throw e; }
      return send(res, 200, out);
    }

    // ---------- Tải lên chia khúc kiểu tus cho tệp lớn (TA.upload, js/core/upload.js): tiếp tục được sau khi ngắt ----------
    if (p === '/api/upload' && m === 'POST') {
      const j = await readJson(req);
      if (!j || typeof j !== 'object') return fail(res, 400, 'cần JSON {name, size, type, target}');
      const target = j.target === 'inbox' || j.target === 'files' ? j.target : null;
      if (!target) return fail(res, 400, 'target phải là "files" hoặc "inbox"');
      if (!Number.isSafeInteger(j.size) || j.size < 0) return fail(res, 400, 'size phải là số byte');
      const name = safeName(j.name);
      const type = String(j.type || 'application/octet-stream').slice(0, 100);
      const meta = { name, size: j.size, type, target };
      if (target === 'inbox') {
        meta.date = j.date || dayOf();
        if (typeof meta.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(meta.date)) return fail(res, 400, 'ngày phải dạng YYYY-MM-DD');
        meta.note = String(j.note || '').slice(0, 500);
        if (typeof j.kind === 'string') meta.kind = j.kind.slice(0, 20);
        if (typeof j.title === 'string') meta.title = j.title.slice(0, 200);
      } else {
        meta.fileId = j.id == null ? `file_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}` : String(j.id);
        if (!FILE_ID_RE.test(meta.fileId)) return fail(res, 400, 'id tệp không hợp lệ');
        meta.addedAt = String(j.addedAt || new Date().toISOString()).slice(0, 40);
      }
      const limit = limitFor(name, type, limits);
      if (j.size > limit) return fail(res, 413, `tệp lớn hơn ${sizeText(limit)} (âm thanh, video tối đa ${sizeText(limits.media)}, tệp khác ${sizeText(limits.file)})`);
      if (free(uploads.dir) < 2 * j.size) return fail(res, 507, 'ổ đĩa không đủ chỗ trống (cần ít nhất gấp đôi cỡ tệp)');
      const s = uploads.create(meta);
      return send(res, 201, { ok: true, id: s.id, offset: 0 }, { Location: `/api/upload/${s.id}`, 'Upload-Offset': '0', 'Upload-Length': String(s.size) });
    }
    const um = p.match(/^\/api\/upload\/([0-9a-f]{32})(\/finish)?$/);
    if (um) {
      const id = um[1];
      if (um[2]) {
        if (m === 'POST') return send(res, 200, await uploads.complete(id));
      } else if (m === 'HEAD') {
        const s = uploads.info(id);
        return send(res, 200, '', { 'Upload-Offset': String(s.offset), 'Upload-Length': String(s.size) });
      } else if (m === 'PATCH') {
        if (!/^application\/offset\+octet-stream\b/i.test(req.headers['content-type'] || '')) return fail(res, 415, 'cần Content-Type: application/offset+octet-stream');
        const raw = String(req.headers['upload-offset'] ?? '');
        if (!/^\d+$/.test(raw)) return fail(res, 400, 'thiếu Upload-Offset');
        const offset = await uploads.append(req, id, Number(raw));
        return send(res, 204, '', { 'Upload-Offset': String(offset) });
      } else if (m === 'DELETE') {
        return send(res, 200, { ok: uploads.cancel(id) });
      }
    }
    return fail(res, 404, 'không có đường dẫn này');
  }

  // ---------- Nhập gói sách Từ điển Hình ảnh (tools/lib/visual-dict-pack.mjs) ----------
  const vdMax = upload.visualDictMax || VD_ZIP_MAX;
  let vdBusy = false;
  try { sweepStale(root, { maxAgeMs: 0 }); } catch { /* không dọn được thì để lần nhập sau */ } // khởi động: chưa có lần nhập nào chạy
  async function apiVisualDictImport(req, res) {
    if (vdBusy) throw new HttpError(409, 'đang nhập một gói sách khác, chờ xong rồi thử lại', { close: true });
    vdBusy = true;
    let got = null;
    try {
      const len = declaredLength(req);
      if (len != null && len > vdMax) throw new HttpError(413, `gói sách lớn hơn ${sizeText(vdMax)}`, { close: true });
      if (len != null && free(tepDir) < 2 * len) throw new HttpError(507, 'ổ đĩa không đủ chỗ trống (cần ít nhất gấp đôi cỡ gói)', { close: true });
      got = await receive(req, tepDir, vdMax, 'sach');
      let out;
      // Một lần nhập một lúc (vdBusy): thư mục .vd-nhap-* còn lại là của lần chạy dở trước, dọn hết. Chỗ trống kiểm theo cỡ GIẢI NÉN
      // sau khi nhận (kể cả khi không có Content-Length), vì tệp tạm đã nằm trên ổ.
      try { out = await installPackage(fs.readFileSync(got.tmp), { root, free, sweepAgeMs: 0 }); } catch (e) {
        if (e.status === 400) throw new HttpError(400, `gói sách không dùng được: ${e.message}`);
        if (e.status === 507) throw new HttpError(507, e.message);
        if (e.code === 'VD_RESTORE_FAILED') {
          log(`[nhip] nhập gói sách: ${e.message}`);
          throw new HttpError(500, e.message, { body: { backup: `tai-lieu/${e.backup}` } });
        }
        log(`[nhip] nhập gói sách lỗi: ${e.message}`);
        throw new HttpError(500, 'không ghi được dữ liệu sách vào thư mục tai-lieu/ (đóng chương trình đang mở thư mục đó rồi thử lại); dữ liệu cũ vẫn nguyên');
      }
      log(`Nhập gói sách: ${out.words} từ, ${out.files} ảnh${out.backup ? `; bản cũ giữ ở ${out.backup}` : ''}`);
      return send(res, 200, { ok: true, ...out });
    } finally {
      if (got) fs.rmSync(got.tmp, { force: true });
      vdBusy = false;
    }
  }

  // ---------- Nhập gói đề thi thử (tools/lib/exam-pack.mjs) ----------
  let examPackBusy = false;
  async function apiExamPackImport(req, res) {
    if (examPackBusy) throw new HttpError(409, 'đang nhập một gói đề khác, chờ xong rồi thử lại', { close: true });
    examPackBusy = true;
    let got = null;
    try {
      const len = declaredLength(req);
      if (len != null && len > EXAM_ZIP_MAX) throw new HttpError(413, `gói đề lớn hơn ${sizeText(EXAM_ZIP_MAX)}`, { close: true });
      if (len != null && free(tepDir) < 2 * len) throw new HttpError(507, 'ổ đĩa không đủ chỗ trống (cần ít nhất gấp đôi cỡ gói)', { close: true });
      got = await receive(req, tepDir, EXAM_ZIP_MAX, 'de');
      const { installExamPack } = await import('./lib/exam-pack.mjs');
      let out;
      try {
        out = await installExamPack(got.tmp, { root, build: buildContent });
      } catch (e) {
        if (e.status === 400) throw new HttpError(400, `gói đề không dùng được: ${e.message}`, e.code === 'BUILD_FAILED' ? { body: { code: 'build' } } : {});
        log(`[nhip] nhập gói đề lỗi: ${e.message}`);
        throw new HttpError(500, 'không ghi được đề vào sổ (đóng chương trình đang mở thư mục đó rồi thử lại); dữ liệu cũ vẫn nguyên nếu chưa thay');
      }
      log(`Nhập gói đề: ${out.title} · ${out.exercises} bài · ${out.questions} câu · ${out.files} tệp`);
      return send(res, 200, { ok: true, ...out });
    } finally {
      if (got) fs.rmSync(got.tmp, { force: true });
      examPackBusy = false;
    }
  }

  /**
   * Xuất gói đề: POST đóng gói một buổi ra tệp tạm và trả { url, name, bytes, files, skipped }; GET url tải tệp đó về (luồng, có Range).
   * Chỉ giữ một gói gần nhất: gói sau thay gói trước, tắt máy chủ thì xoá.
   */
  let examOut = null;   // { token, file, name }
  const dropExamOut = () => { if (examOut) fs.rmSync(examOut.file, { force: true }); examOut = null; };
  async function apiExamPackExport(req, res) {
    const j = await readJson(req, 4096);
    const id = String((j && j.session) || '');
    if (!/^\d{4}-\d{2}-\d{2}-[a-z0-9][a-z0-9-]{0,60}$/.test(id) || !fs.existsSync(path.join(root, 'content', 'sessions', id, 'session.json'))) return fail(res, 404, 'không thấy buổi chứa đề này trên máy');
    if (examPackBusy) return fail(res, 409, 'đang xử lý một gói đề khác, chờ xong rồi thử lại');
    examPackBusy = true;
    try {
      dropExamOut();
      const { packExam } = await import('./lib/exam-pack.mjs');
      const mediaDir = path.join(root, 'tai-lieu', id);
      const file = path.join(tepDir, tempName());
      let r;
      try {
        r = await packExam({ sessionDir: path.join(root, 'content', 'sessions', id), mediaDir, out: file });
      } catch (e) {
        if (e.status === 400) return fail(res, 400, e.message.replace(mediaDir, `tai-lieu/${id}`));
        throw e;
      }
      examOut = { token: crypto.randomBytes(16).toString('hex'), file, name: `goi-de-${id}.zip` };
      return send(res, 200, { ok: true, url: `/api/exam-pack/export?t=${examOut.token}`, name: examOut.name, bytes: r.bytes, files: r.files, skipped: r.skipped });
    } finally { examPackBusy = false; }
  }
  async function apiExamPackFile(req, res, url) {
    if (!examOut || url.searchParams.get('t') !== examOut.token) return fail(res, 404, 'gói này không còn, hãy bấm Xuất gói lại');
    const sent = await sendFile(req, res, examOut.file, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${examOut.name}"`, ...SECURITY_HEADERS });
    return sent ? undefined : fail(res, 404, 'gói này không còn, hãy bấm Xuất gói lại');
  }

  // ---------- Từ điển: lõi offline, tra trực tuyến khi được phép (docs/luu-tru/ke-hoach-v3.md §A1) ----------
  const cacheGet = h.db.prepare('SELECT json, fetched_at AS at FROM dict_cache WHERE word = ? AND pos = ?');
  const cachePut = h.db.prepare('INSERT INTO dict_cache (word, pos, json, fetched_at) VALUES (?, ?, ?, ?) ON CONFLICT(word, pos) DO UPDATE SET json = excluded.json, fetched_at = excluded.fetched_at');
  async function dictOnline(w, pos) {
    const key = w.toLowerCase();
    const hit = cacheGet.get(key, pos);
    if (hit && Date.now() - Date.parse(hit.at) < CACHE_DAYS * DAY_MS) return { data: JSON.parse(hit.json), cached: true };
    const data = await wordTools().dict(w, pos);
    cachePut.run(key, pos, JSON.stringify(data), new Date().toISOString());
    return { data, cached: false };
  }
  async function apiDict(res, url) {
    const w = String(url.searchParams.get('w') || '').normalize('NFC').trim().slice(0, 80);
    const pos = String(url.searchParams.get('pos') || '').slice(0, 5);
    if (!w) return fail(res, 400, 'thiếu từ');
    const t0 = performance.now();
    const core = loadCore(path.join(root, 'data', 'tu-dien-loi.js'));
    const c = core ? lookupCore(core, w, pos) : null;
    const t1 = performance.now();
    let on = null, cached = false;
    // Gọi mạng chỉ khi trang hỏi rõ online=1 (người học bấm "Tra trực tuyến" hoặc bật trong Cài đặt)
    if (url.searchParams.get('online') === '1') {
      try { ({ data: on, cached } = await dictOnline(w, pos)); } catch (e) {
        return fail(res, 502, e instanceof NetError ? e.message : `không tra trực tuyến được: ${e.message}`);
      }
    }
    const t2 = performance.now();
    const merged = mergeDict({ core: c, wikt: on && on.wikt, vi: on && on.vi, datamuse: on && on.datamuse, pos, retrieved: dayOf() });
    return send(res, 200, { word: w, coreAvailable: !!core, core: c, online: on, cached, merged }, {
      // Đầu mục HTTP chỉ nhận ASCII: none (không gọi mạng) · cache (bộ đệm SQLite) · network
      'Server-Timing': `core;dur=${(t1 - t0).toFixed(1)}, online;desc="${on ? (cached ? 'cache' : 'network') : 'none'}";dur=${(t2 - t1).toFixed(1)}`,
    });
  }

  // ---------- Gợi ý ảnh khớp nghĩa song ngữ cho từ người dùng tự thêm (dùng ALLOWED_HOSTS sẵn có: Wikidata, Commons, Openverse) ----------
  const imgNet = () => createClient({ minIntervalMs: 600 });
  const viShort = (m) => String(m || '').replace(/\([^)]*\)/g, ' ').split(/[,;/|]/)[0].replace(/\s+/g, ' ').trim();
  const softNet = (e) => e instanceof NetError && (e.code === 'http' || e.code === 'api');

  async function apiWordImage(res, url) {
    const w = String(url.searchParams.get('w') || '').normalize('NFC').trim().slice(0, 80);
    const meaning = String(url.searchParams.get('meaning') || '').normalize('NFC').trim().slice(0, 160);
    const pos = String(url.searchParams.get('pos') || '').trim().slice(0, 8);
    const force = url.searchParams.get('force') === '1';
    if (!w) return fail(res, 400, 'thiếu từ tiếng Anh');

    const vis = assessVisualizability({ word: w, meaning, pos });
    if (!vis.visualizable && !force) {
      return send(res, 200, { ok: true, skip: true, abstract: true, reason: vis.reason, concept: null, auto: null, candidates: [] });
    }
    const net = imgNet();
    try {
      let enIds = [], viIds = [], entities = new Map();
      try {
        enIds = await wikidataSearch(net, w, 'en');
        if (meaningParts(meaning).length) viIds = await wikidataSearch(net, viShort(meaning), 'vi');
        const ids = [...new Set([...enIds, ...viIds])];
        if (ids.length) entities = await wikidataEntities(net, ids);
      } catch (e) { if (!softNet(e)) throw e; }

      const concept = resolveConcept({ word: w, meaning }, enIds, viIds, entities);
      const head = [];
      if (concept && concept.p18) {
        try {
          const info = (await commonsFiles(net, [concept.p18], { thumbWidth: THUMB_WIDTH })).get(concept.p18);
          if (info && info.thumbUrl) {
            head.push({
              source: 'commons', title: info.title, license: info.license, author: info.author, thumbUrl: info.thumbUrl,
              pageUrl: info.descriptionUrl, pick: info.title, categories: info.categories, description: info.description,
              width: info.width, height: info.height, mime: info.mime, fromP18: true,
            });
          }
        } catch (e) { if (!softNet(e)) throw e; }
      }
      if (concept && !concept.p18 && !force) {
        return send(res, 200, {
          ok: true, skip: true, abstract: true, concept, auto: null, candidates: [],
          reason: `“${w}” (${concept.vi || meaning}) là khái niệm trừu tượng trên Wikidata (không có ảnh đại diện) — nên học qua câu ví dụ thay vì gắn ảnh.`,
        });
      }
      const found = await commonsImageSearch(net, w, { limit: 6 });
      let list = [...head, ...found.accepted];
      if (new Set(list.map((c) => String(c.pick || c.title).toLowerCase())).size < 3) {
        try { list = [...list, ...(await openverseSearch(net, w, { limit: 5 }))]; } catch (e) { if (!softNet(e)) throw e; }
      }
      const r = rankCandidates(list, { concept, word: w });
      const top = r.ranked.slice(0, 4).map((c) => ({
        source: c.source,
        pick: c.pick,
        title: c.title,
        thumbUrl: c.thumbUrl,
        pageUrl: c.pageUrl || '',
        author: c.author || '',
        license: c.license ? c.license.short : '',
        fromP18: !!c.fromP18,
        score: c.score,
        why: c.why || [],
      }));
      const auto = autoChoice(concept, r.ranked);
      return send(res, 200, {
        ok: true, skip: false, abstract: false, concept,
        autoPick: auto ? auto.pick : '',
        candidates: top,
      });
    } catch (e) {
      return fail(res, 502, e instanceof NetError ? e.message : `không tìm được ảnh: ${e.message}`);
    }
  }

  async function apiWordImagePick(req, res) {
    const j = await readJson(req, 64 * 1024);
    const word = String((j && j.word) || '').normalize('NFC').trim().slice(0, 80);
    const source = j && j.source === 'openverse' ? 'openverse' : 'commons';
    const pick = String((j && j.pick) || '').trim().slice(0, 300);
    if (!word || !pick) return fail(res, 400, 'thiếu từ hoặc mã ảnh');
    const net = imgNet();
    try {
      let info;
      if (source === 'openverse') {
        const id = pick.replace(/^openverse:/i, '');
        if (!OPENVERSE_ID.test(id)) return fail(res, 400, 'mã ảnh Openverse không hợp lệ');
        info = await openverseImage(net, id);
      } else {
        const title = fileTitle(pick);
        if (!title) return fail(res, 400, 'tên tệp Wikimedia Commons không hợp lệ');
        info = (await commonsFiles(net, [title], { thumbWidth: THUMB_WIDTH })).get(title);
      }
      if (!info || !info.thumbUrl) return fail(res, 404, 'không tìm thấy ảnh thu nhỏ');
      if (!info.license || !info.license.ok) return fail(res, 400, 'giấy phép ảnh không phù hợp (chỉ nhận PD, CC0, CC BY, CC BY-SA)');
      const raw = await net.getBinary(info.thumbUrl, { maxBytes: 150 * 1024 });
      if (!imageKind(raw)) return fail(res, 400, 'tệp tải về không phải ảnh hợp lệ');
      const cleaned = cleanImage(raw);
      const mime = cleaned.kind === 'png' ? 'image/png' : 'image/jpeg';
      const entry = {
        term: word, kind: 'image', source, sourceTitle: source === 'commons' ? info.title : pick,
        author: info.author || '', license: info.license.short, pageUrl: info.descriptionUrl || info.pageUrl || '',
      };
      return send(res, 200, {
        ok: true,
        mime,
        dataUrl: `data:${mime};base64,${cleaned.buf.toString('base64')}`,
        credit: creditText(entry),
        removed: cleaned.removed,
      });
    } catch (e) {
      return fail(res, 502, e instanceof NetError ? e.message : `không tải được ảnh: ${e.message}`);
    }
  }

  // ---------- Đề thi thử: POST /api/mock (docs/luu-tru/ke-hoach-v3.md §C2; lõi tools/lib/mock.mjs, cùng lệnh `mock new` của CLI) ----------
  const MOCK_ROLES = ['audio', 'pdf', 'image', 'key', 'table'];
  let mockChain = Promise.resolve(); // mỗi lần một yêu cầu: hai lần "Tạo" cùng lúc không giẫm lên nhau
  /** Đường dẫn trong hộp thư → tệp thật đã qua realpath: nằm trong content/_inbox/, không phải tệp ẩn, tệp tạm hay _meta.json. */
  function inboxFile(M, item) {
    const rel = item && typeof item.path === 'string' ? item.path.replace(/\\/g, '/') : '';
    const parts = rel.split('/');
    if (!rel || rel.includes('\0') || parts.length < 3 || parts[0] !== 'content' || parts[1] !== '_inbox' || parts.some((x) => !x || x === '.' || x === '..')) {
      throw new M.MockError(`"${rel.slice(0, 120)}" không nằm trong content/_inbox/: chỉ nhận tệp đã gửi vào hộp thư (đường dẫn dạng content/_inbox/<ngày>/<tên>)`);
    }
    let real, base;
    try { real = fs.realpathSync.native(path.join(root, ...parts)); } catch { throw new M.MockError(`không có tệp "${rel}" trong hộp thư`); }
    try { base = fs.realpathSync.native(inboxDir); } catch { throw new M.MockError('chưa có hộp thư content/_inbox/'); }
    if (!real.startsWith(base + path.sep)) throw new M.MockError(`"${rel}" trỏ ra ngoài content/_inbox/`);
    const file = parts[parts.length - 1];
    if (!fs.statSync(real).isFile() || file.startsWith('.') || file === '_meta.json') throw new M.MockError(`"${rel}" không phải tệp tài liệu trong hộp thư`);
    const name = typeof item.name === 'string' && item.name.trim() ? path.basename(item.name.replace(/\\/g, '/')).slice(0, 200) : file;
    return { path: real, name };
  }
  /** build của dự án (data/content.js) bằng tiến trình con: bộ biên dịch dùng đường dẫn của chính dự án chứa nó. */
  function buildContent() {
    return new Promise((resolve) => execFile(process.execPath, [path.join(root, 'tools', 'content.mjs'), 'build'],
      { cwd: root, timeout: 120000, windowsHide: true, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, NO_COLOR: '1' } },
      (err, stdout, stderr) => resolve({ ok: !err, message: `${stdout || ''}${stderr || ''}`.trim().split(/\r?\n/).filter(Boolean).slice(-8).join('\n').slice(0, 1500) })));
  }
  async function apiMock(req, res) {
    const M = await import('./lib/mock.mjs');
    // Cỡ khai báo vượt trần thì trả 413 ngay (readBody ngắt kết nối khi vượt trần nên không kịp trả lời)
    const len = declaredLength(req);
    if (len != null && len > MAX_MOCK_JSON) throw new HttpError(413, `thân yêu cầu quá lớn (tối đa ${sizeText(MAX_MOCK_JSON)}): tệp gửi qua hộp thư, không nhúng vào JSON`);
    const j = await readJson(req, MAX_MOCK_JSON);
    if (!j || typeof j !== 'object' || Array.isArray(j)) return fail(res, 400, 'cần JSON {date, title, parts, key, files}');
    const text = (v, what) => {
      if (v == null) return undefined;
      if (typeof v !== 'string') throw new M.MockError(`${what} phải là chữ`);
      return v;
    };
    const run = async () => {
      const list = j.files == null ? [] : j.files;
      if (!Array.isArray(list)) throw new M.MockError('files phải là mảng {path, role}');
      if (list.length > 400) throw new M.MockError('tối đa 400 tệp mỗi đề');
      const by = { audio: [], pdf: [], image: [], key: [], table: [] };
      for (const item of list) {
        const role = item && typeof item === 'object' ? item.role : undefined;
        if (!MOCK_ROLES.includes(role)) throw new M.MockError(`files[].role phải là ${MOCK_ROLES.join(', ')} (nhận ${JSON.stringify(role)})`);
        by[role].push(inboxFile(M, item));
      }
      if (by.pdf.length > 1) throw new M.MockError('chỉ một PDF đề (role "pdf")');
      if (by.key.length > 1) throw new M.MockError('chỉ một tệp khoá (role "key")');
      if (by.table.length > 1) throw new M.MockError('chỉ một bảng đề (role "table")');
      const table = by.table[0] || null;
      const parts = text(j.parts, 'parts'), cau = text(j.cau, 'cau');
      // Có bảng đề (mock import): số câu, Part, đáp án lấy từ bảng (cột no, part, answer); parts, cau là của mock new
      if (table && ((parts && parts.trim()) || (cau && cau.trim()))) throw new M.MockError('đã có bảng đề: số câu, Part và đáp án theo bảng (cột no, part, answer); bỏ parts, cau');
      let key = text(j.key, 'key') || '';
      if (key.length > 200000) throw new M.MockError('khoá đáp án quá dài');
      let keyFile;
      if (by.key.length) {
        if (key.trim()) throw new M.MockError('chọn một: dán khoá (key) hoặc tệp khoá (role "key"), không dùng cả hai');
        const k = M.readKeyInput(by.key[0].path, { root, ngoaiDuAn: false });
        key = k.text;
        keyFile = k.abs;
      }
      // docPhut: số phút phần Đọc (số nguyên, hoặc chữ số); kiểu khác là lỗi, không đoán
      if (j.docPhut != null && !(typeof j.docPhut === 'number' || typeof j.docPhut === 'string')) throw new M.MockError('docPhut phải là số phút');
      // inputWithin: mọi tệp (cả tệp mà cột audio, image của bảng đề trỏ tới) phải nằm trong content/_inbox/
      const common = {
        root, date: text(j.date, 'date') || '', title: text(j.title, 'title') || '', source: text(j.source, 'source'), time: text(j.time, 'time'),
        docPhut: j.docPhut == null ? undefined : j.docPhut, sessionId: text(j.sessionId, 'sessionId'), dryRun: j.dryRun === true,
        audio: by.audio, pdf: by.pdf[0] || null, images: by.image, key, keyFile, inputWithin: inboxDir, rejectOrphans: true,
      };
      // Bảng đề (CSV, XLSX, Aiken, GIFT): đúng importMock của lệnh `mock import`; không thì khung 200 câu hoặc mini test (createMock)
      const r = table ? M.importMock(table.path, common) : M.createMock({ ...common, parts, cau });
      const built = r.dryRun ? null : await buildContent();
      return {
        ok: true, sessionId: r.sessionId, exerciseId: r.exerciseId, folder: r.folder, created: r.created, dryRun: r.dryRun, scope: r.scope,
        layout: r.layout, count: r.count, answered: r.answered, missing: r.missing, missingText: M.ranges(r.missing), warnings: r.warnings,
        hasListening: r.hasListening, hasReading: r.hasReading, readingMinutes: r.readingMinutes, readingSource: r.readingSource,
        ...(table ? { format: r.format, ...(r.sheet ? { sheet: r.sheet } : {}) } : {}),
        partRows: r.partRows, answers: r.answers, conflict: r.conflict,
        paper: r.paper, files: r.files.map(({ role, name, url, copied }) => ({ role, name, url, copied })),
        built: built ? built.ok : null, ...(built && !built.ok ? { buildError: built.message } : {}),
      };
    };
    const job = mockChain.then(run);
    mockChain = job.then(() => {}, () => {});
    try { return send(res, 200, await job); } catch (e) {
      if (e instanceof M.MockError) return send(res, e.status || 400, { ok: false, error: e.message, ...(e.code ? { code: e.code } : {}), ...(e.data || {}) });
      throw e;
    }
  }

  /**
   * POST /api/mock/fill {sessionId, exerciseId, text, dryRun?} (C3-11): dán chữ của đề vào đề thi thử đã dựng, cùng lõi với
   * `node tools/content.mjs mock fill` (fillMock). Khác lệnh ở ba chỗ, đều để người học không lỡ tay mất dữ liệu: chỉ nhận chữ dán vào
   * (không đọc tệp: không có file, ngoaiDuAn), không có overwrite (chữ đã có luôn giữ nguyên; thay chữ là việc của lệnh, khi người học
   * yêu cầu), đáp án không bao giờ bị đụng (lõi fillMock không sửa đáp án). Cùng hàng đợi với /api/mock; ghi xong thì build để trang nạp lại.
   */
  async function apiMockFill(req, res) {
    const M = await import('./lib/mock.mjs');
    const len = declaredLength(req);
    if (len != null && len > MAX_FILL_JSON) throw new HttpError(413, `thân yêu cầu quá lớn (tối đa ${sizeText(MAX_FILL_JSON)})`);
    const j = await readJson(req, MAX_FILL_JSON);
    if (!j || typeof j !== 'object' || Array.isArray(j)) return fail(res, 400, 'cần JSON {sessionId, exerciseId, text}');
    const run = async () => {
      if (j.overwrite != null) throw new M.MockError('không nhận overwrite: chữ đã có luôn được giữ nguyên (thay chữ bằng lệnh `node tools/content.mjs mock fill --overwrite`)');
      if (j.file != null || j.ngoaiDuAn != null) throw new M.MockError('chỉ nhận chữ dán vào (text), không nhận tệp');
      for (const k of ['sessionId', 'exerciseId']) if (typeof j[k] !== 'string') throw new M.MockError(typeof j[k] === 'undefined' ? `thiếu ${k}${k === 'sessionId' ? ' (mã buổi không hợp lệ)' : ''}` : `${k} phải là chữ${k === 'sessionId' ? ' (mã buổi không hợp lệ)' : ''}`);
      if (typeof j.text !== 'string') throw new M.MockError('text phải là chữ (dán chữ của đề)');
      if (!j.text.trim()) throw new M.MockError('hãy dán chữ của đề (đề, lời đọc, lời thoại hoặc đoạn văn)');
      if (j.dryRun !== undefined && typeof j.dryRun !== 'boolean') throw new M.MockError('dryRun phải là true hoặc false');
      const args = { root, sessionId: j.sessionId, exerciseId: j.exerciseId, text: j.text };
      // Tính trước: điền dở chữ đề vào đề không có PDF làm dựng nội dung báo lỗi cho cả kho, nên không ghi
      const plan = M.fillMock({ ...args, dryRun: true });
      if (plan.breaksBuild && j.dryRun !== true) throw new M.MockError('Đề này chưa có bản in (PDF) nên phải dán đủ chữ của mọi câu trong một lần; dán thiếu thì Nhịp không dựng lại được. Chưa ghi gì vào đề.');
      const r = j.dryRun === true ? plan : M.fillMock({ ...args, dryRun: false });
      const built = r.dryRun ? null : await buildContent();
      return {
        ok: true, dryRun: r.dryRun, filled: r.filled, transcribed: r.transcribed, scripted: r.scripted, assigned: r.assigned,
        skipped: r.skipped, unmatched: r.unmatched, notes: r.notes, breaksBuild: r.breaksBuild,
        built: built ? built.ok : null, ...(built && !built.ok ? { buildError: built.message } : {}),
      };
    };
    const job = mockChain.then(run);
    mockChain = job.then(() => {}, () => {});
    try { return send(res, 200, await job); } catch (e) {
      if (e instanceof M.MockError) return send(res, e.status || 400, { ok: false, error: e.message, ...(e.code ? { code: e.code } : {}) });
      throw e;
    }
  }

  /**
   * POST /api/mock/transcribe {sessionId, exerciseId, questionId} (C3-12): máy chép lời thoại cho một câu nghe CÓ tệp nghe, CHƯA có lời thoại.
   * Khác /api/mock/fill: không ghi vào content/, không build, không hàng đợi chung với /api/mock. Chỉ ba mã trong thân yêu cầu; tệp và giây
   * máy chủ tự tra (mock-transcribe.mjs). Một việc một lúc (Whisper chạy trên CPU của người học); quá TRANSCRIBE_QUEUE_MAX việc chờ thì 429.
   * Ngắt kết nối (người học rời trang): việc đang chờ bị bỏ, việc đang chạy bị ngắt ở bộ máy.
   */
  const TRANSCRIBE_QUEUE_MAX = 4;
  let transcribeChain = Promise.resolve();
  let transcribeQueued = 0;
  async function apiMockTranscribe(req, res) {
    const M = await import('./lib/mock.mjs');
    const T = await import('./lib/mock-transcribe.mjs');
    const j = await readJson(req, 8 * 1024);
    const reply = (status, code, error) => send(res, status, { ok: false, code, error });
    if (!j || typeof j !== 'object' || Array.isArray(j)) return reply(400, 'bad_request', 'cần JSON {sessionId, exerciseId, questionId}');
    const extra = Object.keys(j).filter((k) => !['sessionId', 'exerciseId', 'questionId'].includes(k));
    if (extra.length) return reply(400, 'bad_request', `không nhận ${extra.map((k) => `"${k.slice(0, 40)}"`).join(', ')}: máy chủ tự tra tệp nghe và thời gian từ nội dung của đề`);
    if (resetting) return reply(409, 'busy', 'Đang xoá dữ liệu, thử lại sau.');
    let clip;
    try { clip = T.resolveClip({ root, sessionId: j.sessionId, exerciseId: j.exerciseId, questionId: j.questionId }); } catch (e) {
      if (e instanceof M.MockError) return reply(e.status || 400, e.code || 'bad_request', e.message);
      throw e;
    }
    const st = engine.status();
    if (!engine.ready() || typeof engine.request !== 'function') {
      if (st.state === 'starting') return reply(503, 'engine_starting', 'Bộ máy Nói & Viết đang khởi động. Chờ một chút rồi bấm lại.');
      if (st.state === 'missing') return reply(503, 'engine_missing', 'Chưa cài Nói & Viết nên máy chưa chép được. Cài Nói & Viết rồi mở lại Nhịp.');
      return reply(503, 'engine_down', st.message || 'Bộ máy Nói & Viết chưa chạy. Mở Nói & Viết để khởi động lại.');
    }
    if (transcribeQueued >= TRANSCRIBE_QUEUE_MAX) return reply(429, 'queue_full', 'Máy đang chép nhiều đoạn. Chờ xong rồi bấm lại.');
    const ac = new AbortController();
    res.once('close', () => { if (!res.writableFinished) ac.abort(); });
    transcribeQueued += 1;
    const run = async () => {
      try {
        if (ac.signal.aborted) return null;
        return await engine.request('POST', '/exam/transcribe-clip', { path: clip.file, start: clip.start, ...(clip.end == null ? {} : { end: clip.end }) }, { signal: ac.signal });
      } finally { transcribeQueued -= 1; }
    };
    const job = transcribeChain.then(run);
    transcribeChain = job.then(() => {}, () => {});
    let r;
    try { r = await job; } catch (e) {
      if (ac.signal.aborted || e.code === 'ABORTED') return undefined;
      log(`[nhip] chép lời thoại: ${e.code || e.message}`);
      if (e.code === 'NOT_READY') return reply(503, 'engine_starting', 'Bộ máy Nói & Viết đang khởi động lại. Chờ một chút rồi bấm lại.');
      return reply(502, 'engine_error', 'Bộ máy Nói & Viết không trả lời. Thử lại sau, hoặc mở Nói & Viết để khởi động lại.');
    }
    if (!r || ac.signal.aborted) return undefined;
    if (r.status === 200 && r.json && typeof r.json.text === 'string') {
      return send(res, 200, { ok: true, text: r.json.text, seconds: Number(r.json.seconds) || 0, model: String(r.json.model || ''), qids: clip.qids, no: clip.no });
    }
    const d = r.json && r.json.detail;
    if (r.status >= 400 && r.status < 500 && d && typeof d === 'object' && typeof d.code === 'string' && typeof d.message === 'string') return reply(r.status === 499 ? 409 : r.status, d.code, d.message);
    // Tuyến chưa có: bộ máy đang chạy là bản cũ hơn máy chủ (tiến trình còn lại từ trước khi cập nhật)
    if (r.status === 404 || r.status === 405) return reply(502, 'engine_outdated', 'Bộ máy Nói & Viết đang chạy là bản cũ. Đóng Nhịp rồi mở lại.');
    if (r.status >= 400 && r.status < 500) return reply(400, 'bad_request', 'Yêu cầu chép lời thoại không hợp lệ.');
    log(`[nhip] chép lời thoại: bộ máy trả ${r.status}`);
    return reply(502, 'engine_error', 'Bộ máy Nói & Viết gặp lỗi khi chép. Thử lại sau.');
  }

  // ---------- Tệp tĩnh ----------
  async function serveStatic(req, res, url) {
    let rel;
    // % lẻ (%E0%A4%A): decodeURIComponent ném URIError, là lỗi của yêu cầu (400) chứ không phải của máy chủ
    try { rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html'; } catch { return send(res, 400, '400', { 'Content-Type': 'text/plain; charset=utf-8' }); }
    if (rel.endsWith('/')) rel += 'index.html';
    // Chỉ phần công khai của dự án; không "..", ".", tệp ẩn, "\", ":", \0 (tools/lib/public.mjs isPublicPath)
    if (!isPublicPath(rel)) return send(res, 404, '404', { 'Content-Type': 'text/plain; charset=utf-8' });
    let file = path.resolve(root, rel);
    if (!file.startsWith(root + path.sep)) return send(res, 403, '403', { 'Content-Type': 'text/plain; charset=utf-8' });
    // Liên kết tượng trưng, junction trong tai-lieu/… trỏ ra ngoài dự án (vd. tới du-lieu/nhip.db qua đường khác) thì không
    // phục vụ (F-07): so đường dẫn thật với thư mục dự án thật, rồi đọc đúng tệp thật đó
    try {
      const real = fs.realpathSync.native(file);
      if (!real.startsWith(rootReal + path.sep) || !isPublicPath(path.relative(rootReal, real).split(path.sep).join('/'))) return send(res, 404, '404', { 'Content-Type': 'text/plain; charset=utf-8' });
      file = real;
    } catch { /* chưa có tệp: các nhánh dưới trả 404 (hoặc catalog rỗng) */ }
    const headers = { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', ...SECURITY_HEADERS };
    if (rel === 'index.html') {
      let buf;
      try { buf = fs.readFileSync(file); } catch { return send(res, 404, '404', { 'Content-Type': 'text/plain; charset=utf-8' }); }
      // Đánh dấu chế độ máy chủ cho ứng dụng; cookie mã thông báo chỉ trang này nhận được
      // nhip-root: thư mục dự án, để Cài đặt → Trợ lý AI in cấu hình MCP đúng đường dẫn (chỉ trang cục bộ này thấy)
      const esc = (x) => x.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      buf = Buffer.from(buf.toString('utf8').replace(/<head>/i, `<head>\n  <meta name="nhip-server" content="1">\n  <meta name="nhip-root" content="${esc(root)}">${typeof onShutdown === 'function' ? '\n  <meta name="nhip-exit" content="1">' : ''}`), 'utf8');
      headers['Set-Cookie'] = cookieHeader;
      headers['Content-Security-Policy'] = APP_CSP;
      headers['X-Nhip-Server'] = '1';
      headers['Content-Length'] = buf.length; // HEAD cũng biết cỡ (Node không tự thêm khi bỏ thân)
      return send(res, 200, buf, headers);
    }
    // tai-lieu/ chứa tệp người khác soạn: SVG, HTML mở thẳng thì script chạy cùng nguồn với ứng dụng (gọi /api/* kèm cookie).
    // sandbox: vẫn xem được, nhưng không chạy script, nguồn riêng. Không đặt cho PDF (trình xem PDF trong iframe phòng thi).
    if (rel.startsWith('tai-lieu/') && ACTIVE_MIME.test(headers['Content-Type'])) headers['Content-Security-Policy'] = 'sandbox';
    // Chỉ mục Từ điển Hình ảnh cục bộ là tuỳ chọn (không đóng gói sẵn): máy chưa nhập PDF trả script rỗng 200 để tránh lỗi 404/MIME trên bảng điều khiển
    if (rel === 'tai-lieu/visual-toeic/catalog.js' && !fs.existsSync(file)) {
      return send(res, 200, '/* Chưa nhập sách 4800 Visual TOEIC trên máy này */\nwindow.TA_VISUAL_DICT = null;\n', headers);
    }
    // Mọi tệp khác: theo luồng, có Range (audio, video trong tai-lieu/ tua được)
    if (!(await sendFile(req, res, file, headers))) return send(res, 404, '404', { 'Content-Type': 'text/plain; charset=utf-8' });
    return undefined;
  }

  // requestTimeout: một khúc 16 MB hay một tệp gửi một lần trên ổ đĩa chậm không bị cắt ngang (mặc định của Node: 5 phút)
  // Yêu cầu đang xử lý (trừ /api/events, kết nối mở suốt lúc trang mở): --tu-tat không tắt giữa lúc đang nhận tệp, ghi dữ liệu
  let inflight = 0;
  const server = http.createServer({ requestTimeout: 30 * 60 * 1000, headersTimeout: 60 * 1000 }, async (req, res) => {
    if (!String(req.url || '').startsWith('/api/events')) { inflight++; res.once('close', () => { inflight--; }); }
    try {
      if (!hosts.has(String(req.headers.host || '').toLowerCase())) return fail(res, 421, 'Host không hợp lệ');
      let url;
      try { url = new URL(req.url, `http://${req.headers.host}`); } catch { return fail(res, 400, 'đường dẫn không hợp lệ'); }
      if (url.pathname.startsWith('/api/')) {
        const origin = req.headers.origin;
        // Origin của trang mình luôn là "http://" + máy:cổng (trình duyệt không bao giờ gửi thiếu scheme)
        if (origin !== undefined && !(String(origin).startsWith('http://') && hosts.has(String(origin).slice(7).toLowerCase()))) return fail(res, 403, 'Origin không được phép');
        const jar = cookies(req);
        if (!(tokenOk(jar[cookieName]) || tokenOk(jar[LEGACY_COOKIE]))) return fail(res, 401, 'thiếu mã thông báo: tải lại trang');
        return await api(req, res, url);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'chỉ GET');
      return await serveStatic(req, res, url);
    } catch (err) {
      // Đã gửi đầu mục, hoặc client đã ngắt (tải lên bị huỷ giữa chừng): không còn gì để trả lời
      if (res.headersSent || res.destroyed || !req.socket || req.socket.destroyed) { res.destroy(); return; }
      // Thân yêu cầu chưa đọc hết mà còn lớn (hoặc không rõ cỡ): đóng kết nối, khỏi đọc bỏ hàng trăm MB
      const len = declaredLength(req);
      const close = err.close || (!req.complete && (len == null ? !!req.headers['transfer-encoding'] : len > DRAIN_MAX));
      const headers = { ...(err.headers || {}), ...(close ? { Connection: 'close' } : {}) };
      if (err.status) send(res, err.status, { ok: false, error: err.message, ...(err.body || {}) }, headers);
      else {
        // Chi tiết (đường dẫn tuyệt đối, câu SQL, mã SQLite) chỉ vào nhật ký; trang nhận nguyên nhân đã phân loại
        log(`[nhip] lỗi máy chủ: ${err.stack || err.message}`);
        send(res, 500, { ok: false, error: `lỗi máy chủ: ${publicReason(err)} (chi tiết trong nhật ký máy chủ du-lieu/nhat-ky/may-chu.log hoặc cửa sổ Nhịp)` }, headers);
      }
    }
  });

  // Công cụ từ vựng: tạo khi cần (tiến trình chính tả, client Wikimedia giữ giới hạn 10 yêu cầu/phút), đệm kết quả phiên âm
  let tools = null;
  function wordTools() {
    if (words) return words;
    if (tools) return tools;
    const worker = createSpellWorker();
    const client = createClient();
    const cache = new Map();
    let dictClients = null;
    tools = {
      async dict(w, pos) {
        dictClients ||= onlineClients({ ...dictNet, datamuseKey: () => readDatamuseKey(fs, path.join(dataDir, '.datamuse-key')) });
        return (await lookupOnline(dictClients, [{ word: w, pos }])).get(w) || null;
      },
      spell: (texts) => worker.check(texts),
      async ipa(w, pos, accent) {
        const key = `${w.toLowerCase()}|${pos}|${accent}`;
        const core = loadCore(path.join(root, 'data', 'tu-dien-loi.js'));
        if (!cache.has(key)) cache.set(key, (await lookupIpa(client, [{ word: w, pos }], { accent, core })).get(w) || null);
        return cache.get(key);
      },
      stop: () => worker.stop(),
    };
    return tools;
  }

  let closing = false;
  function close() {
    closing = true;
    clearInterval(ping); clearInterval(watcher);
    try { dropExamOut(); } catch { /* tệp đang mở: lần khởi động sau dọn */ }
    try { tools && tools.stop(); } catch { /* bỏ qua */ }
    for (const res of clients) { try { res.end(); } catch { /* bỏ qua */ } }
    clients.clear();
    // server.close() chờ mọi kết nối xong: một yêu cầu gửi dở, một lượt chuyển tiếp tới bộ máy treo giữ máy chủ mãi.
    // Quá closeGraceMs thì cắt hết (closeAllConnections có từ Node 18.2).
    const stopHttp = server.listening ? new Promise((resolve) => {
      const cut = setTimeout(() => { if (typeof server.closeAllConnections === 'function') server.closeAllConnections(); }, closeGraceMs);
      cut.unref();
      server.close(() => { clearTimeout(cut); resolve(); });
    }) : Promise.resolve();
    return Promise.all([engine.stop(), aiCompose.close(), aiFind.close(), stopHttp]).then(() => {
      try { dailyBackup(); } catch { /* bỏ qua */ }
      try { h.db.close(); } catch { /* bỏ qua */ }
    });
  }
  /** Trang Nhịp đang mở (kết nối /api/events) và yêu cầu đang xử lý: --tu-tat dựa vào đây. */
  const activity = () => ({ pages: clients.size, inflight });
  return { server, close, token, db: h, engine, aiCompose, aiFind, activity };
}

/**
 * --tu-tat: theo dõi máy chủ; không còn trang nào mở, không còn yêu cầu nào đang xử lý suốt idleMs, và bộ máy Nói & Viết rảnh
 * (không đang phân tích, chấm bài) thì gọi stop(). Bộ máy bận: chờ thêm, hỏi lại sau 30 giây. Trả hàm huỷ theo dõi.
 */
export function watchIdle(app, { idleMs = AUTO_EXIT_S * 1000, everyMs = 2000, busyRetryMs = 30000, stop, now = Date.now } = {}) {
  let since = now(), checking = false;
  const timer = setInterval(async () => {
    if (checking) return;
    const a = app.activity();
    if (a.pages > 0 || a.inflight > 0) { since = now(); return; }
    if (now() - since < idleMs) return;
    checking = true;
    try {
      if ([app.aiCompose, app.aiFind].some((x) => x && x.busy())) { since = now() - idleMs + busyRetryMs; return; }
      if (app.engine && typeof app.engine.busy === 'function' && await app.engine.busy()) { since = now() - idleMs + busyRetryMs; return; }
      if (app.activity().pages > 0) { since = now(); return; } // trang vừa mở lại trong lúc hỏi bộ máy
      clearInterval(timer);
      stop();
    } finally { checking = false; }
  }, everyMs);
  return () => clearInterval(timer);
}

/**
 * Tắt một lần: stop(why) gọi close() rồi exit(0); gọi lại (lệnh tắt, tự tắt, tín hiệu) trả cùng lời hứa, không đóng hai lần.
 * signal(): cho SIGINT, SIGTERM, SIGHUP; đến lần hai khi close() còn treo thì force() (đóng CSDL) rồi exit(1) ngay, vì
 * máy chủ đã bắt tín hiệu nên Ctrl+C mặc định của Node không còn giết được tiến trình.
 */
export function createStopper({ close, force = () => {}, exit = (code) => process.exit(code), log = console.log }) {
  let stopping = null;
  const stop = (why) => (stopping ||= (async () => {
    if (why) log(why);
    try { await close(); } catch { /* bỏ qua */ }
    exit(0);
  })());
  const signal = () => {
    if (!stopping) return stop();
    log('Nhận tín hiệu tắt lần nữa: tắt ngay.');
    try { force(); } catch { /* bỏ qua */ }
    exit(1);
    return stopping;
  };
  return { stop, signal };
}

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch { /* bỏ qua */ }
}

/** Kiểm chữ ký Nhịp tại `url` (header X-Nhip-Server: 1 hoặc <meta name="nhip-server" content="1"> trên `/`). */
export async function isNhipRunning(url, { fetchImpl = fetch, timeoutMs = 800 } = {}) {
  try {
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) { try { await r.body?.cancel?.(); } catch { /* bỏ qua */ } return false; }
    if (r.headers?.get?.('x-nhip-server') === '1') {
      try { await r.body?.cancel?.(); } catch { /* bỏ qua */ }
      return true;
    }
    const html = typeof r.text === 'function' ? await r.text().catch(() => '') : '';
    return /<meta\s+name=["']nhip-server["']\s+content=["']1["']\s*\/?>/i.test(html);
  } catch {
    return false;
  }
}

/**
 * Nhịp đang nghe ở cổng này có phải của thư mục dữ liệu này không: nó nhận mã thông báo trong <dataDir>/.token (mỗi thư mục dữ
 * liệu một mã riêng). Không có mã (thư mục dữ liệu mới) thì chắc chắn không phải.
 */
export async function servesDataDir(port, dataDir, { fetchImpl = fetch, timeoutMs = 1500 } = {}) {
  let token = '';
  try { token = fs.readFileSync(path.join(dataDir, '.token'), 'utf8').trim(); } catch { return false; }
  if (!/^[0-9a-f]{64}$/.test(token)) return false;
  try {
    const r = await fetchImpl(`http://127.0.0.1:${port}/api/health`, { headers: { cookie: cookieHeaderFor(port, token), connection: 'close' }, signal: AbortSignal.timeout(timeoutMs) });
    const j = r.status === 200 ? await r.json().catch(() => ({})) : (await r.body?.cancel?.().catch(() => {}), {});
    return j.app === APP_ID;
  } catch { return false; }
}

/**
 * Việc cần làm khi cổng đã có Nhịp chạy: 'mo' (đúng Nhịp của thư mục dữ liệu này: chỉ mở trình duyệt), 'khac' (Nhịp của thư mục
 * dữ liệu khác, vd. bản cài ở 5180 khi chạy thử với --data .tmp/du-lieu: không nhận nó là mình), null (cổng chưa có Nhịp).
 */
export async function runningInstance(port, dataDir, { fetchImpl = fetch } = {}) {
  const url = `http://127.0.0.1:${port}/`;
  if (!(await isNhipRunning(url, { fetchImpl }))) return null;
  return (await servesDataDir(port, dataDir, { fetchImpl })) ? 'mo' : 'khac';
}

/**
 * Mã thoát khi cổng không dùng được: đã có chương trình khác (kể cả Nhịp của thư mục dữ liệu khác) hay hệ điều hành không cho mở
 * (EACCES: cổng nằm trong dải Windows giữ riêng cho Hyper-V, WSL, Docker). Trình mở (tools/launch.mjs) gặp mã này thì thử cổng kế.
 */
export const PORT_TAKEN_EXIT = 3;

/** Lời báo khi mở cổng lỗi, kèm mã thoát: cổng bận hay bị chặn thì PORT_TAKEN_EXIT, lỗi khác thì 1. Hàm thuần. */
export function listenFailure(err, port) {
  const code = err && err.code;
  if (code === 'EADDRINUSE') return { exit: PORT_TAKEN_EXIT, text: `Cổng ${port} đang bị chương trình khác dùng. Chạy với --port <cổng khác>.` };
  if (code === 'EACCES') return { exit: PORT_TAKEN_EXIT, text: `Hệ điều hành không cho mở cổng ${port} (cổng được giữ riêng cho chương trình khác). Chạy với --port <cổng khác>.` };
  return { exit: 1, text: (err && err.message) || String(err) };
}

async function main() {
  const a = args(process.argv.slice(2));
  const port = Number(a.port || process.env.NHIP_PORT || DEFAULT_PORT);
  const url = `http://127.0.0.1:${port}/`;
  const dataDir = path.resolve(a.data || path.join(ROOT, 'du-lieu'));
  // Đã có Nhịp chạy ở cổng này (đúng chữ ký Nhịp, không nhận nhầm dịch vụ lạ). Của chính thư mục dữ liệu này thì chỉ mở trình
  // duyệt; của thư mục dữ liệu khác thì báo, không mở trang của nó như thể là mình
  const running = await runningInstance(port, dataDir);
  if (running === 'mo') {
    console.log(`Nhịp đã chạy tại ${url}`);
    if (a.open) openBrowser(url);
    return;
  }
  if (running === 'khac') {
    console.error(`Cổng ${port} đang có một Nhịp khác chạy (dùng thư mục dữ liệu khác, không phải ${dataDir}). Chạy với --port <cổng khác>.`);
    process.exitCode = PORT_TAKEN_EXIT;
    return;
  }
  let app;
  const portFile = path.join(dataDir, PORT_FILE);
  // Tắt một lần (Ctrl+C, đóng cửa sổ, lệnh tắt, tự tắt): đóng máy chủ, bộ máy, sao lưu hằng ngày, CSDL; xoá tệp cổng của mình.
  // Ctrl+C lần nữa khi đang tắt dở: đóng CSDL, xoá tệp cổng rồi thoát ngay.
  const dropPortFile = () => { try { if (fs.readFileSync(portFile, 'utf8').trim() === String(port)) fs.rmSync(portFile, { force: true }); } catch { /* bỏ qua */ } };
  const { stop, signal } = createStopper({
    close: async () => { try { await app.close(); } finally { dropPortFile(); } },
    force: () => { try { app?.db.db.close(); } catch { /* đã đóng */ } dropPortFile(); },
  });
  try {
    // Bộ đặt lịch Windows (tools/lib/alarm-task.mjs): không nạp được (bản chưa có tệp, lỗi cú pháp) thì Nhịp vẫn chạy, báo thức "chưa dùng được"
    let alarm = null;
    try { alarm = await import('./lib/alarm-task.mjs'); } catch (err) { if (err && err.code !== 'ERR_MODULE_NOT_FOUND') console.error(`Không nạp được bộ đặt lịch báo thức: ${err.message}`); }
    app = await createServer({ dataDir, port, alarm, engine: defaultCommand(ROOT) || { resolveCommand: () => defaultCommand(ROOT) }, onShutdown: () => stop('Nhận lệnh tắt: tắt Nhịp.') });
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
    return;
  }
  app.server.on('error', (err) => {
    const f = listenFailure(err, port);
    console.error(f.text);
    // Chưa mở được cổng: đóng CSDL vừa mở rồi thoát (trình mở thử cổng kế với cùng thư mục dữ liệu)
    try { app.db.db.close(); } catch { /* đã đóng */ }
    process.exit(f.exit);
  });
  app.server.listen(port, '127.0.0.1', () => {
    console.log(`Nhịp đang chạy tại ${url}  (dữ liệu: ${path.relative(ROOT, app.db.file) || app.db.file}; Ctrl+C để dừng)`);
    try { fs.writeFileSync(portFile, String(port)); } catch { /* bỏ qua: chỉ để trình cài, trình gỡ tìm thấy */ }
    if (a['tu-tat']) {
      const s = a['tu-tat'] === true ? AUTO_EXIT_S : Math.max(5, Number(a['tu-tat']));
      console.log(`Tự tắt khi không còn trang Nhịp nào mở trong ${s} giây.`);
      watchIdle(app, { idleMs: s * 1000, stop: () => stop('Không còn trang Nhịp nào mở: tự tắt.') });
    }
    if (a.open) openBrowser(url);
  });
  process.on('SIGINT', signal);
  process.on('SIGTERM', signal);
  process.on('SIGHUP', signal); // Windows: đóng cửa sổ dòng lệnh
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]).toLowerCase() === real(fileURLToPath(import.meta.url)).toLowerCase()) main();
