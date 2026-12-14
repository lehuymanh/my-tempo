/**
 * Tự cài máy chủ MCP `nhip` cho các trợ lý AI trên máy (Claude Desktop, Codex): tìm tệp cấu hình, GỘP thêm mục
 * "nhip" (giữ nguyên mọi mục khác), sao lưu tệp cũ cạnh nó trước khi ghi. Claude Code, Cursor, VS Code dùng cấu hình
 * có sẵn trong thư mục dự án (.mcp.json, .cursor/mcp.json, .vscode/mcp.json), không cần sửa gì ngoài dự án.
 *
 *   plan({ root })  → [{ id, label, file, status: 'missing'|'ok'|'stale'|'error', detail }]   (chỉ đọc)
 *   apply({ root }) → như plan, kèm { changed, backup } cho tệp đã ghi
 *
 * Tệp cấu hình hỏng (JSON sai) thì KHÔNG ghi, báo lỗi để người học tự xem.
 * Lệnh: node tools/content.mjs setup-ai [--apply]; trong ứng dụng: Cài đặt → Trợ lý AI → Tự cài (mở bằng Nhip.cmd).
 */
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { renameAtomicSync } from './fs-atomic.mjs';
import path from 'node:path';

const NAME = 'nhip';

/** Nơi các trợ lý lưu cấu hình; chỉ trả những trợ lý có vẻ đã cài (thư mục của nó tồn tại). */
export function targets({ env = process.env, home = os.homedir() } = {}) {
  const out = [];
  const appdata = env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const desktopDirs = [];
  if (process.platform === 'win32' || env.APPDATA) {
    desktopDirs.push(path.join(appdata, 'Claude'));
    // Bản Claude Desktop từ Microsoft Store (MSIX) đọc cấu hình trong thư mục ảo hoá của gói
    try {
      for (const d of fs.readdirSync(path.join(local, 'Packages'))) {
        if (/^Claude_/i.test(d)) desktopDirs.push(path.join(local, 'Packages', d, 'LocalCache', 'Roaming', 'Claude'));
      }
    } catch { /* không có */ }
  } else if (process.platform === 'darwin') desktopDirs.push(path.join(home, 'Library', 'Application Support', 'Claude'));
  else desktopDirs.push(path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Claude'));
  desktopDirs.filter((d) => fs.existsSync(d)).forEach((d, i, all) => out.push({
    id: `claude-desktop${i ? `-${i + 1}` : ''}`,
    label: all.length > 1 ? `Claude Desktop (${/Packages/.test(d) ? 'bản Microsoft Store' : 'bản cài đặt'})` : 'Claude Desktop',
    file: path.join(d, 'claude_desktop_config.json'), kind: 'json',
  }));
  const codex = path.join(env.CODEX_HOME || path.join(home, '.codex'));
  if (fs.existsSync(codex)) out.push({ id: 'codex', label: 'Codex', file: path.join(codex, 'config.toml'), kind: 'toml' });
  return out;
}

/** node có trên PATH không (khi đó ghi "node": không hỏng khi cập nhật Node, vì đường dẫn cài có thể chứa số phiên bản). */
function nodeOnPath(env = process.env) {
  const exe = process.platform === 'win32' ? ['node.exe', 'node.cmd'] : ['node'];
  return String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)
    .some((d) => exe.some((e) => { try { return fs.statSync(path.join(d, e)).isFile(); } catch { return false; } }));
}

/**
 * Lệnh chạy máy chủ MCP. "node" nếu node nằm trên PATH; không thì đường dẫn đầy đủ tới node đang chạy.
 * nodePath: ép một lệnh cụ thể (test).
 */
export function serverCommand(root, nodePath, env = process.env) {
  const command = nodePath || (nodeOnPath(env) ? 'node' : process.execPath);
  return { command, args: [path.join(root, 'tools', 'mcp-server.mjs')] };
}

/** Mục nhip đang có dùng được không: cùng tệp máy chủ, lệnh là node (trên PATH, hoặc đường dẫn node còn tồn tại). */
const isNode = (c) => /(^|[\\/])node(\.exe)?$/i.test(String(c || ''));
const alive = (c) => !path.isAbsolute(String(c || '')) || fs.existsSync(c);
const same = (cur, want) => !!(cur && want && isNode(cur.command) && alive(cur.command)
  && JSON.stringify(cur.args || []) === JSON.stringify(want.args || []));

function readText(file) {
  try { return fs.readFileSync(file, 'utf8').replace(/^﻿/, ''); } catch { return null; }
}

// ---------- JSON (Claude Desktop) ----------
function inspectJson(t, want) {
  const text = readText(t.file);
  if (text == null || !text.trim()) return { status: 'missing', data: {} };
  let data;
  try { data = JSON.parse(text); } catch (e) { return { status: 'error', detail: `tệp cấu hình không phải JSON hợp lệ (${e.message}); mở tệp để sửa, Nhịp không ghi đè` }; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { status: 'error', detail: 'tệp cấu hình không phải một đối tượng JSON' };
  const cur = data.mcpServers && data.mcpServers[NAME];
  if (!cur) return { status: 'missing', data };
  return { status: same(cur, want) ? 'ok' : 'stale', data, detail: same(cur, want) ? '' : `đang trỏ tới ${(cur.args || [])[0] || cur.command}` };
}

// ---------- TOML (Codex) ----------
const tomlStr = (s) => JSON.stringify(s); // chuỗi JSON (\\, \") cũng là chuỗi cơ bản hợp lệ của TOML
const TOML_HEAD = /^\s*\[\s*mcp_servers\.(?:nhip|"nhip"|'nhip')(?:\.[^\]]*)?\s*\]\s*$/;

/** Bỏ khối [mcp_servers.nhip] (và bảng con [mcp_servers.nhip.env]…) khỏi văn bản TOML. */
function stripToml(text) {
  const lines = text.split(/\r?\n/);
  const keep = [];
  let skipping = false;
  for (const l of lines) {
    if (/^\s*\[/.test(l)) skipping = TOML_HEAD.test(l);
    if (!skipping) keep.push(l);
  }
  return keep.join('\n').replace(/\n{3,}$/, '\n\n');
}

function tomlBlock(want) {
  return `[mcp_servers.${NAME}]\ncommand = ${tomlStr(want.command)}\nargs = [${want.args.map(tomlStr).join(', ')}]\n`;
}

function inspectToml(t, want) {
  const text = readText(t.file);
  if (text == null || !text.trim()) return { status: 'missing', text: '' };
  const has = text.split(/\r?\n/).some((l) => TOML_HEAD.test(l));
  if (!has) return { status: 'missing', text };
  const block = text.split(/\r?\n/);
  const i = block.findIndex((l) => TOML_HEAD.test(l));
  if (i < 0) return { status: 'missing', text };
  const body = [];
  for (let k = i + 1; k < block.length && !/^\s*\[/.test(block[k]); k++) body.push(block[k]);
  const cmd = (body.join('\n').match(/^\s*command\s*=\s*("(?:[^"\\]|\\.)*")/m) || [])[1];
  const args = (body.join('\n').match(/^\s*args\s*=\s*(\[[^\]]*\])/m) || [])[1];
  let cur = null;
  try { cur = { command: JSON.parse(cmd), args: JSON.parse(args) }; } catch { /* dạng khác: coi như cũ */ }
  return { status: same(cur, want) ? 'ok' : 'stale', text, detail: same(cur, want) ? '' : 'mục nhip khác đường dẫn hiện tại' };
}

export function plan({ root, env, home, nodePath } = {}) {
  const want = serverCommand(root, nodePath, env || process.env);
  return targets({ env, home }).map((t) => {
    const r = t.kind === 'json' ? inspectJson(t, want) : inspectToml(t, want);
    return { id: t.id, label: t.label, file: t.file, status: r.status, detail: r.detail || '' };
  });
}

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.nhip-tmp-${crypto.randomBytes(6).toString('hex')}`;
  try {
    fs.writeFileSync(tmp, text);
    renameAtomicSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

export function apply({ root, env, home, nodePath } = {}) {
  const want = serverCommand(root, nodePath, env || process.env);
  return targets({ env, home }).map((t) => {
    const r = t.kind === 'json' ? inspectJson(t, want) : inspectToml(t, want);
    const row = { id: t.id, label: t.label, file: t.file, status: r.status, detail: r.detail || '', changed: false, backup: null };
    if (r.status === 'ok' || r.status === 'error') return row;
    if (fs.existsSync(t.file)) {
      row.backup = `${t.file}.nhip-bak-${stamp()}`;
      fs.copyFileSync(t.file, row.backup);
    }
    if (t.kind === 'json') {
      const data = r.data || {};
      data.mcpServers = { ...(data.mcpServers && typeof data.mcpServers === 'object' ? data.mcpServers : {}), [NAME]: want };
      writeAtomic(t.file, JSON.stringify(data, null, 2) + '\n');
    } else {
      const base = stripToml(r.text || '').replace(/\s*$/, '');
      writeAtomic(t.file, `${base}${base ? '\n\n' : ''}${tomlBlock(want)}`);
    }
    row.changed = true;
    row.status = 'ok';
    row.detail = row.backup ? `đã thêm mục nhip; bản cũ: ${path.basename(row.backup)}` : 'đã tạo tệp cấu hình';
    return row;
  });
}
