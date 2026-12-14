/**
 * Kiểm tra chính tả từ tiếng Anh bằng bộ kiểm tra có sẵn của Windows (Spell Checking API, ISpellCheckerFactory, có từ
 * Windows 8): offline, không cần Office, không gửi gì ra ngoài. Máy khác Windows: available=false, lệnh bỏ qua.
 *
 * - checkWords(texts): chạy một lần (CLI: vocab, spell, verify); phần C# được biên dịch một lần rồi giữ trong thư mục tạm.
 * - createSpellWorker(): một tiến trình PowerShell sống lâu cho máy chủ Nhịp (GET /api/spell), mỗi lần hỏi ~vài chục ms;
 *   tự tắt sau khi rảnh.
 * Kết quả: Map text → [{ word, suggestions: [...] }] (mảng rỗng: không có lỗi).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { runPowerShell, isWindows, psEnv } from './win.mjs';

export const SPELL_CS = String.raw`
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
namespace NhipSpell {
  [ComImport, Guid("8E018A9D-2415-4677-BF08-794EA61F94BB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface ISpellCheckerFactory {
    [return: MarshalAs(UnmanagedType.Interface)] object get_SupportedLanguages();
    int IsSupported([MarshalAs(UnmanagedType.LPWStr)] string languageTag);
    ISpellChecker CreateSpellChecker([MarshalAs(UnmanagedType.LPWStr)] string languageTag);
  }
  [ComImport, Guid("B6FD0B71-E2BC-4653-8D05-F197E412770B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface ISpellChecker {
    [return: MarshalAs(UnmanagedType.LPWStr)] string get_LanguageTag();
    IEnumSpellingError Check([MarshalAs(UnmanagedType.LPWStr)] string text);
    IEnumString Suggest([MarshalAs(UnmanagedType.LPWStr)] string word);
  }
  [ComImport, Guid("803E3BD4-2828-4410-8290-418D1D73C762"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IEnumSpellingError { [PreserveSig] int Next(out ISpellingError value); }
  [ComImport, Guid("B7C82D61-FBE8-4B47-9B27-6C0D2E0DE0A3"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface ISpellingError {
    uint get_StartIndex(); uint get_Length(); int get_CorrectiveAction();
    [return: MarshalAs(UnmanagedType.LPWStr)] string get_Replacement();
  }
  [ComImport, Guid("00000101-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IEnumString {
    [PreserveSig] int Next(int celt, [MarshalAs(UnmanagedType.LPArray, ArraySubType = UnmanagedType.LPWStr, SizeParamIndex = 0), Out] string[] rgelt, IntPtr pceltFetched);
    [PreserveSig] int Skip(int celt); void Reset(); void Clone(out IEnumString ppenum);
  }
  [ComImport, Guid("7AB36653-1796-484B-BDFA-E74F1DB7C1DC")] public class SpellCheckerFactoryClass {}
  public static class Checker {
    static ISpellChecker cached; static string cachedLang;
    static ISpellChecker Get(string lang) {
      if (cached != null && cachedLang == lang) return cached;
      var f = (ISpellCheckerFactory)new SpellCheckerFactoryClass();
      if (f.IsSupported(lang) == 0) return null;
      cached = f.CreateSpellChecker(lang); cachedLang = lang;
      return cached;
    }
    // Mỗi dòng kết quả: [văn bản, từ sai, gợi ý cách nhau bởi |]; null khi Windows không có bộ kiểm tra cho ngôn ngữ này
    public static List<string[]> Run(string lang, string[] texts) {
      var c = Get(lang);
      if (c == null) return null;
      var all = new List<string[]>();
      foreach (var t in texts) {
        var en = c.Check(t);
        ISpellingError e;
        while (en.Next(out e) == 0 && e != null) {
          string w = t.Substring((int)e.get_StartIndex(), (int)e.get_Length());
          var sug = new List<string>();
          var es = c.Suggest(w);
          var buf = new string[1];
          while (sug.Count < 5 && es.Next(1, buf, IntPtr.Zero) == 0) sug.Add(buf[0]);
          all.Add(new string[] { t, w, string.Join("|", sug) });
        }
      }
      return all;
    }
  }
}`;

const hash = crypto.createHash('sha256').update(SPELL_CS).digest('hex').slice(0, 12);
/** DLL đã biên dịch (thư mục tạm của máy): lần sau khỏi biên dịch lại (~1 giây). */
const DLL = path.join(os.tmpdir(), `nhip-spell-${hash}.dll`);
const LOAD = `
$dll = $Job.dll
if (-not (Test-Path -LiteralPath $dll)) {
  try { Add-Type -TypeDefinition $Job.cs -Language CSharp -OutputAssembly $dll -OutputType Library } catch { }
}
if (Test-Path -LiteralPath $dll) { Add-Type -LiteralPath $dll } else { Add-Type -TypeDefinition $Job.cs -Language CSharp }
`;

/** Chữ cần kiểm tra trong một mục từ vựng: bỏ sb/sth, số, chữ viết tắt toàn hoa (TOEIC, HR). */
export function spellTokens(text) {
  return String(text || '').split(/[^A-Za-z'’-]+/).filter((w) => w && !/^(sb|sth|sb's|one's)$/i.test(w) && !/^[A-Z]{2,6}$/.test(w) && /[a-z]/i.test(w));
}

function toMap(texts, rows) {
  const out = new Map(texts.map((t) => [t, []]));
  for (const [t, w, sug] of rows || []) {
    if (!spellTokens(w).length) continue;
    out.get(t)?.push({ word: w, suggestions: Array.isArray(sug) ? sug.filter(Boolean) : sug ? String(sug).split('|').filter(Boolean) : [] });
  }
  return out;
}

/** Kiểm tra một lượt: { available, results: Map, error? }. */
export function checkWords(texts, { lang = 'en-US', run = runPowerShell } = {}) {
  const list = [...new Set(texts.map((t) => String(t || '').trim()).filter(Boolean))];
  if (!list.length) return { available: isWindows, results: new Map() };
  if (!isWindows && run === runPowerShell) return { available: false, results: new Map(), error: 'chỉ có trên Windows' };
  const r = run(`${LOAD}
$rows = [NhipSpell.Checker]::Run($Job.lang, [string[]]$Job.texts)
if ($rows -eq $null) { return @{ ok = $true; supported = $false } }
@{ ok = $true; supported = $true; rows = @(foreach ($x in $rows) { ,@($x[0], $x[1], $x[2]) }) }
`, { cs: SPELL_CS, dll: DLL, lang, texts: list }, { timeout: 60000 });
  if (!r.ok) return { available: false, results: new Map(), error: r.error || r.code };
  if (!r.supported) return { available: false, results: new Map(), error: `Windows chưa có bộ kiểm tra chính tả ${lang}` };
  return { available: true, results: toMap(list, r.rows) };
}

/**
 * Tiến trình kiểm tra chính tả sống lâu cho máy chủ (GET /api/spell). check(texts) → Promise<{ available, results }>.
 * Tự tắt sau idleMs không dùng; lỗi thì lần sau khởi động lại. spawn: thay child_process.spawn (test).
 */
export function createSpellWorker({ lang = 'en-US', idleMs = 5 * 60 * 1000, spawn: spawnFn = spawn } = {}) {
  let child = null, buf = '', seq = 0, idle = null, ready = null, starts = 0;
  const pend = new Map();
  const failAll = (msg) => { for (const [, p] of pend) p.resolve({ available: false, results: new Map(), error: msg }); pend.clear(); };
  const stop = () => {
    if (child) { try { child.stdin.end(); child.kill(); } catch { /* đã tắt */ } failAll('bộ kiểm tra chính tả đã dừng'); }
    child = null; ready = null; buf = '';
  };
  function start() {
    if (!isWindows) return null;
    const job = path.join(os.tmpdir(), `nhip-spell-job-${process.pid}-${++starts}.json`);
    fs.writeFileSync(job, JSON.stringify({ cs: SPELL_CS, dll: DLL }), 'utf8');
    const script = [
      "$ErrorActionPreference = 'Stop'",
      '$utf8 = New-Object Text.UTF8Encoding $false',
      '[Console]::InputEncoding = $utf8; [Console]::OutputEncoding = $utf8',
      `$Job = [IO.File]::ReadAllText('${job.replace(/'/g, "''")}', [Text.Encoding]::UTF8) | ConvertFrom-Json`,
      LOAD,
      "[Console]::Out.WriteLine('{\"ready\":true}'); [Console]::Out.Flush()",
      'while ($true) {',
      '  $line = [Console]::In.ReadLine(); if ($line -eq $null) { break }',
      '  try {',
      '    $q = $line | ConvertFrom-Json',
      '    $rows = [NhipSpell.Checker]::Run($q.lang, [string[]]@($q.texts))',
      '    if ($rows -eq $null) { $o = @{ id = $q.id; supported = $false } } else { $o = @{ id = $q.id; supported = $true; rows = @(foreach ($x in $rows) { ,@($x[0], $x[1], $x[2]) }) } }',
      '  } catch { $o = @{ id = $q.id; error = $_.Exception.Message } }',
      '  [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 5)); [Console]::Out.Flush()',
      '}',
    ].join('\n');
    const c = spawnFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env: psEnv() });
    c.stdout.setEncoding('utf8');
    // PowerShell chết giữa chừng: ghi vào stdin lỗi EPIPE. Không bắt thì 'error' không ai nghe làm sập cả máy chủ;
    // bắt rồi thì huỷ các yêu cầu đang chờ, bỏ tiến trình này (lần sau khởi động lại)
    c.stdin.on('error', () => {
      if (child !== c) return;
      failAll('bộ kiểm tra chính tả đã dừng');
      child = null; ready = null; buf = '';
      try { c.kill(); } catch { /* đã tắt */ }
    });
    ready = new Promise((resolve) => {
      c.stdout.on('data', (d) => {
        if (child !== c) return;
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line) continue;
          let m;
          try { m = JSON.parse(line); } catch { continue; }
          if (m.ready) { resolve(true); continue; }
          const p = pend.get(m.id);
          if (!p) continue;
          pend.delete(m.id);
          if (m.error) p.resolve({ available: false, results: new Map(), error: m.error });
          else if (!m.supported) p.resolve({ available: false, results: new Map(), error: `Windows chưa có bộ kiểm tra chính tả ${lang}` });
          else {
            // ConvertTo-Json gộp mảng một phần tử: chuẩn hoá lại thành [[t, w, sug], …]
            const rows = Array.isArray(m.rows) ? (m.rows.length && !Array.isArray(m.rows[0]) ? [m.rows] : m.rows) : [];
            p.resolve({ available: true, results: toMap(p.texts, rows) });
          }
        }
      });
      // Chỉ tiến trình hiện hành mới được huỷ các yêu cầu đang chờ (tiến trình cũ đã dừng thoát muộn thì bỏ qua)
      c.on('exit', () => { resolve(false); if (child === c) { failAll('bộ kiểm tra chính tả đã dừng'); child = null; ready = null; buf = ''; } fs.rmSync(job, { force: true }); });
      c.on('error', () => { resolve(false); if (child === c) { failAll('không khởi động được bộ kiểm tra chính tả'); child = null; ready = null; buf = ''; } fs.rmSync(job, { force: true }); });
    });
    return c;
  }
  async function check(texts) {
    const list = [...new Set(texts.map((t) => String(t || '').trim()).filter(Boolean))];
    if (!list.length) return { available: isWindows, results: new Map() };
    if (!isWindows) return { available: false, results: new Map(), error: 'chỉ có trên Windows' };
    if (!child) child = start();
    if (!(await ready) || !child) return { available: false, results: new Map(), error: 'không khởi động được bộ kiểm tra chính tả' };
    clearTimeout(idle);
    idle = setTimeout(stop, idleMs);
    idle.unref?.();
    const id = ++seq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { pend.delete(id); resolve({ available: false, results: new Map(), error: 'quá thời gian' }); }, 15000);
      pend.set(id, { texts: list, resolve: (v) => { clearTimeout(timer); resolve(v); } });
      child.stdin.write(`${JSON.stringify({ id, lang, texts: list })}\n`);
    });
  }
  return { check, stop };
}
