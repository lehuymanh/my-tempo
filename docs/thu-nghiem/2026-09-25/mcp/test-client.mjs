#!/usr/bin/env node
/**
 * Client MCP tối thiểu (0 thư viện) để kiểm tra nhip-mcp-spike.mjs qua stdio:
 * initialize → notifications/initialized → tools/list → prompts/list → prompts/get → tools/call (…) → resources/…
 * Không đăng ký máy chủ vào client nào. Chỉ đọc dự án.
 *   node test-client.mjs [thư-mục-dự-án]   (mặc định: gốc dự án chứa thư mục này)
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.argv[2] || path.resolve(here, '../../../..');
const t0 = performance.now();
const srv = spawn(process.execPath, [path.join(here, 'nhip-mcp-spike.mjs')], { env: { ...process.env, NHIP_ROOT: ROOT }, stdio: ['pipe', 'pipe', 'pipe'] });

let stderr = '';
srv.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
const pending = new Map();
const unsolicited = [];
let buf = '', bytesIn = 0, nonAscii = 0;
srv.stdout.setEncoding('utf8').on('data', (chunk) => {
  bytesIn += Buffer.byteLength(chunk);
  nonAscii += (chunk.match(/[^\x00-\x7f]/g) || []).length;
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    const p = pending.get(msg.id);
    if (p) { pending.delete(msg.id); p({ msg, bytes: Buffer.byteLength(line) }); } else unsolicited.push(msg);
  }
});

let nextId = 1;
const request = (method, params) => new Promise((resolve, reject) => {
  const id = nextId++;
  const start = performance.now();
  const timer = setTimeout(() => reject(new Error(`timeout ${method}`)), 30000);
  pending.set(id, ({ msg, bytes }) => { clearTimeout(timer); resolve({ ...msg, ms: +(performance.now() - start).toFixed(1), bytes }); });
  srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }) + '\n');
});
const notify = (method, params) => srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, ...(params ? { params } : {}) }) + '\n');
const raw = (line) => new Promise((resolve) => { pending.set(null, ({ msg }) => resolve(msg)); srv.stdin.write(line + '\n'); });

const results = [];
const check = (name, cond, detail = '') => { results.push({ name, pass: !!cond, detail }); };
const approxTokens = (s) => Math.ceil(s.length / 3.5); // ước lượng thô, không phải bộ đếm token thật

try {
  const init = await request('initialize', { protocolVersion: '2025-11-25', capabilities: { roots: { listChanged: false } }, clientInfo: { name: 'nhip-test-client', version: '0.1.0' } });
  check('initialize: phiên bản 2025-11-25', init.result?.protocolVersion === '2025-11-25', `${init.ms} ms (gồm khởi động tiến trình: ${(performance.now() - t0).toFixed(0)} ms)`);
  check('initialize: có tools, prompts, resources', init.result?.capabilities?.tools && init.result?.capabilities?.prompts && init.result?.capabilities?.resources);
  check('initialize: có instructions', typeof init.result?.instructions === 'string', `${init.result?.instructions?.length} ký tự`);
  notify('notifications/initialized');

  const old = await request('initialize', { protocolVersion: '2024-01-01', capabilities: {}, clientInfo: { name: 'x', version: '0' } });
  check('initialize: phiên bản lạ → server đề xuất bản mới nhất', old.result?.protocolVersion === '2025-11-25');

  const tl = await request('tools/list');
  const tools = tl.result?.tools || [];
  const tlJson = JSON.stringify(tl.result);
  check('tools/list: 3 công cụ', tools.length === 3, tools.map((t) => t.name).join(', '));
  check('tools/list: mọi công cụ readOnlyHint=true, destructiveHint=false', tools.every((t) => t.annotations?.readOnlyHint === true && t.annotations?.destructiveHint === false));
  check('tools/list: kích thước định nghĩa', true, `${tlJson.length} ký tự JSON ≈ ${approxTokens(tlJson)} token (ước lượng)`);

  const pl = await request('prompts/list');
  check('prompts/list: them_bai_hoc', pl.result?.prompts?.[0]?.name === 'them_bai_hoc', `${pl.result?.prompts?.[0]?.arguments?.length} đối số`);

  const pg = await request('prompts/get', { name: 'them_bai_hoc', arguments: { ngay: '02/10' } });
  const ptext = pg.result?.messages?.[0]?.content?.text || '';
  check('prompts/get: thông điệp user có quy trình và ngày', pg.result?.messages?.[0]?.role === 'user' && ptext.includes('02/10') && ptext.includes('nhip_status'), `${ptext.length} ký tự`);

  const st = await request('tools/call', { name: 'nhip_status', arguments: {} });
  const sc = st.result?.structuredContent;
  check('tools/call nhip_status: structuredContent khớp outputSchema (trường bắt buộc)', sc && ['today', 'inbox', 'sessions', 'validation', 'next'].every((k) => k in sc), `${st.ms} ms (chạy node tools/content.mjs status --json)`);
  check('tools/call nhip_status: tiếng Việt nguyên vẹn sau khi thoát ASCII', /Thứ|Chủ nhật/.test(sc?.weekday || ''), `weekday = ${sc?.weekday}`);
  check('tools/call nhip_status: có gợi ý bước tiếp theo', Array.isArray(sc?.next) && sc.next.length > 0, sc?.next?.[0]);
  let same = false;
  try { same = JSON.stringify(JSON.parse(st.result.content[0].text)) === JSON.stringify(sc); } catch { /* không phải JSON */ }
  check('khối text = đúng JSON của structuredContent (client chỉ đọc một trong hai vẫn đủ dữ liệu)', same, `${st.result.content[0].text.length} ký tự`);

  const p1 = await request('tools/call', { name: 'nhip_list_sessions', arguments: { scope: 'examples', limit: 2 } });
  const p1s = p1.result?.structuredContent;
  check('nhip_list_sessions trang 1 (examples, limit 2)', p1s?.items?.length === 2 && p1s?.nextCursor, `total ${p1s?.total}, ${p1.ms} ms, ids: ${p1s?.items?.map((x) => x.id).join(', ')}`);
  const p2 = await request('tools/call', { name: 'nhip_list_sessions', arguments: { scope: 'examples', limit: 2, cursor: p1s?.nextCursor } });
  const p2s = p2.result?.structuredContent;
  check('nhip_list_sessions trang 2 hết dữ liệu', p2s?.items?.length === (p1s?.total - 2) && p2s?.nextCursor === null, p2s?.items?.map((x) => x.id).join(', '));
  const sEmpty = await request('tools/call', { name: 'nhip_list_sessions', arguments: {} });
  check('nhip_list_sessions (sessions): dự án chưa có buổi → gợi ý bước tiếp', sEmpty.result?.content?.[0]?.text?.includes('Bước tiếp theo') || sEmpty.result?.structuredContent?.total > 0, sEmpty.result?.content?.[0]?.text?.slice(0, 90));

  const exId = p1s?.items?.[0]?.id;
  const gs = await request('tools/call', { name: 'nhip_get_session', arguments: { id: exId, scope: 'examples' } });
  check('nhip_get_session (bài mẫu): 0 lỗi, 0 lưu ý như quy định cho content/examples', gs.result?.structuredContent?.errors?.length === 0 && gs.result?.structuredContent?.warnings?.length === 0, `${exId}: ${gs.result?.structuredContent?.exercises?.length} bài, ${gs.ms} ms`);
  check('mọi kết quả có structuredContent đều có message và next[]', [st, p1, p2, sEmpty, gs].every((r) => typeof r.result?.structuredContent?.message === 'string' && Array.isArray(r.result?.structuredContent?.next)), gs.result?.structuredContent?.next?.join(' '));

  const bad = await request('tools/call', { name: 'nhip_get_session', arguments: { id: exId.slice(0, 10) + '-sai-ten', scope: 'examples' } });
  check('nhip_get_session id sai → isError kèm cách sửa (để agent tự sửa)', bad.result?.isError === true && /Cách sửa/.test(bad.result?.content?.[0]?.text), bad.result?.content?.[0]?.text?.replace(/\n/g, ' ').slice(0, 140));

  const badArg = await request('tools/call', { name: 'nhip_list_sessions', arguments: { limit: 99 } });
  check('đối số sai (limit 99) → isError, không phải lỗi giao thức', badArg.result?.isError === true && !badArg.error, badArg.result?.content?.[0]?.text?.replace(/\n/g, ' '));

  const unk = await request('tools/call', { name: 'nhip_xoa_buoi', arguments: {} });
  check('công cụ không tồn tại → lỗi giao thức -32602', unk.error?.code === -32602, unk.error?.message);

  const rl = await request('resources/list');
  check('resources/list: 3 tài nguyên', rl.result?.resources?.length === 3, rl.result?.resources?.map((r) => r.uri).join(', '));
  const rr = await request('resources/read', { uri: 'nhip://quy-trinh/them-bai-hoc' });
  const rtext = rr.result?.contents?.[0]?.text || '';
  check('resources/read quy trình', rtext.startsWith('# Thêm bài học'), `${rtext.length} ký tự ≈ ${approxTokens(rtext)} token (ước lượng)`);
  const rx = await request('resources/read', { uri: 'nhip://../../secret' });
  check('resources/read URI lạ → lỗi -32002, không đọc tệp tuỳ ý', rx.error?.code === -32002);

  const mm = await request('sampling/createMessage', {});
  check('phương thức không hỗ trợ → -32601', mm.error?.code === -32601);
  const pe = await raw('{bad json');
  check('JSON hỏng → -32700', pe.error?.code === -32700);
  const ping = await request('ping');
  check('ping', ping.result && Object.keys(ping.result).length === 0, `${ping.ms} ms`);

  check('stdout chỉ có ASCII (an toàn với trang mã Windows)', nonAscii === 0, `${bytesIn} byte nhận, ${nonAscii} ký tự ngoài ASCII`);
  check('không có thông điệp tự phát ngoài phản hồi', unsolicited.length === 0);
} catch (e) {
  check('không lỗi bất ngờ', false, e.message);
} finally {
  srv.stdin.end();
}

await new Promise((r) => srv.on('exit', r));
const pass = results.filter((r) => r.pass).length;
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  — ${r.detail}` : ''}`);
console.log(`\n${pass}/${results.length} kiểm tra đạt · tổng ${(performance.now() - t0).toFixed(0)} ms · Node ${process.version} · ${new Date().toISOString()}`);
console.log(`stderr của server: ${stderr.trim().replace(/\n/g, ' | ')}`);
process.exitCode = pass === results.length ? 0 : 1;
