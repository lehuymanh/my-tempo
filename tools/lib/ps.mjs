/**
 * Chạy Windows PowerShell 5.1 qua `-EncodedCommand` (UTF-16LE base64); `psEnv` gỡ `PSModulePath` để tránh nạp nhầm module của PS7.
 * Dữ liệu (đường dẫn, chữ) truyền qua biến môi trường hoặc tệp JSON, không ghép vào mã lệnh.
 */
import { spawn as spawnAsync, spawnSync } from 'node:child_process';

export const PS_EXE = 'powershell.exe';

/** Tham số dòng lệnh cho powershell.exe chạy đoạn mã `script`. */
export function psArgs(script) {
  return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(String(script), 'utf16le').toString('base64')];
}

/** Đoạn mã trong tham số -EncodedCommand (kiểm thử, chẩn đoán). '' khi không có. */
export function psScriptOf(args) {
  const i = (args || []).indexOf('-EncodedCommand');
  return i >= 0 && args[i + 1] ? Buffer.from(args[i + 1], 'base64').toString('utf16le') : '';
}

/** Biến môi trường cho powershell.exe: base (mặc định process.env) thêm extra, bỏ PSModulePath. Giá trị undefined bị bỏ. */
export function psEnv(extra = {}, base = process.env) {
  return Object.fromEntries(Object.entries({ ...base, ...extra }).filter(([k, v]) => v !== undefined && k.toLowerCase() !== 'psmodulepath'));
}

/** Chạy đoạn mã PowerShell đồng bộ. spawn: thay spawnSync (kiểm thử). Các tuỳ chọn khác chuyển nguyên cho spawnSync. */
export function runPs(script, { env = {}, timeout = 60000, spawn = spawnSync, ...opts } = {}) {
  return spawn(PS_EXE, psArgs(script), { encoding: 'utf8', windowsHide: true, timeout, ...opts, env: psEnv(env) });
}

/** Khởi động powershell.exe chạy đoạn mã, trả tiến trình con. spawn: thay child_process.spawn (kiểm thử). */
export function startPs(script, { env = {}, spawn = spawnAsync, ...opts } = {}) {
  return spawn(PS_EXE, psArgs(script), { windowsHide: true, ...opts, env: psEnv(env) });
}
