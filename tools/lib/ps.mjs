/**
 * Một chỗ duy nhất để chạy Windows PowerShell 5.1 (powershell.exe) từ Node: trình cài, trình gỡ, hộp thoại, OCR và cắt trang
 * (tools/lib/win.mjs), giọng đọc Windows (tools/lib/audio.mjs), kiểm tra chính tả (tools/lib/spell.mjs).
 *
 *   psArgs(script)                    → tham số dòng lệnh: -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand <base64>
 *   psEnv(extra, base)                → biến môi trường cho powershell.exe: base + extra, BỎ PSModulePath (mọi kiểu hoa thường)
 *   runPs(script, { env, timeout, spawn, …tuỳ chọn spawnSync }) → kết quả spawnSync (mặc định encoding utf8, windowsHide, 60 giây)
 *   startPs(script, { env, spawn, …tuỳ chọn spawn })            → tiến trình con (spawn bất đồng bộ: tiến trình sống lâu)
 *
 * Vì sao bỏ PSModulePath (2.4.0): mở Nhịp, trình cài hay lệnh từ một cửa sổ PowerShell 7 thì biến này trỏ sang thư mục module
 * của bản 7; Windows PowerShell 5.1 thừa hưởng nó và nạp nhầm module (Microsoft.PowerShell.Utility, Security…) rồi báo lỗi
 * ngay ở lệnh đầu tiên. Bỏ biến thì powershell.exe tự dựng lại đường dẫn module mặc định của chính nó.
 * Mã lệnh đi qua -EncodedCommand (UTF-16LE, base64): không phải thoát ký tự cho cmd.exe, giữ đúng chữ có dấu trong mã.
 * Dữ liệu (đường dẫn, chữ) nên đi qua biến môi trường hay tệp JSON, không ghép vào mã lệnh.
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
