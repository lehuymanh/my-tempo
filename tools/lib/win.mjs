/**
 * Việc chỉ Windows làm được, gọi qua Windows PowerShell 5.1 (có sẵn, không cài gì), không phụ thuộc thư viện.
 *
 *   renderPages({ pdf | image, outDir, pages, dpi, ocr })  → { ok, pages: [{ page, png, width, height, ocr? }], scale, pageCount } | { ok: false, code, error }
 *       PDF → PNG bằng Windows.Data.Pdf, ảnh → PNG; OCR tiếng Anh bằng Windows.Media.Ocr (từng từ có toạ độ, góc chữ).
 *       DestinationWidth của Windows.Data.Pdf tính theo DIP và bị nhân với tỉ lệ màn hình (150% trên máy này):
 *       trang đầu được đo lại rồi bù, để ảnh ra đúng ~dpi yêu cầu.
 *   officeConvert({ src, dest, app })  → { ok, pid? } | { ok: false, code: 'NO_OFFICE' | 'PPT_RUNNING' | 'TIMEOUT' | 'FAILED', error }
 *       .doc/.xls/.ppt → .docx/.xlsx/.pptx qua Office COM trong tiến trình con, giới hạn 60 giây. PowerPoint không chạy
 *       ẩn được và chỉ có một phiên: từ chối khi POWERPNT.EXE đang chạy. Chỉ đóng/tắt tiến trình Office do lệnh mở.
 *   isRunning(tên.exe) → boolean
 *
 * Kết quả trao qua tệp JSON UTF-8 trong thư mục tạm của máy (PowerShell 5.1 in tiếng Việt ra màn hình bị hỏng).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const isWindows = process.platform === 'win32';

/** Biến môi trường cho powershell.exe: bỏ PSModulePath (thừa hưởng từ PowerShell 7 thì Windows PowerShell nạp nhầm module của bản 7). */
export const psEnv = (extra = {}) => Object.fromEntries(Object.entries({ ...process.env, ...extra }).filter(([k]) => k.toLowerCase() !== 'psmodulepath'));

const psQuote = (s) => `'${String(s).replace(/'/g, "''")}'`;

// Bộ mã JSON tối giản cho PowerShell 5.1 (ConvertTo-Json biến mảng một phần tử thành đối tượng, và in số theo máy)
const PS_JSON = String.raw`
function J($v) {
  if ($null -eq $v) { return 'null' }
  if ($v -is [bool]) { if ($v) { return 'true' } else { return 'false' } }
  if ($v -is [string] -or $v -is [char]) {
    $sb = New-Object Text.StringBuilder
    [void]$sb.Append('"')
    foreach ($ch in ([string]$v).ToCharArray()) {
      $c = [int]$ch
      if ($ch -eq '"') { [void]$sb.Append('\"') } elseif ($ch -eq '\') { [void]$sb.Append('\\') } elseif ($c -lt 32) { [void]$sb.Append('\u' + $c.ToString('x4')) } else { [void]$sb.Append($ch) }
    }
    [void]$sb.Append('"')
    return $sb.ToString()
  }
  if ($v -is [int] -or $v -is [long] -or $v -is [uint32] -or $v -is [uint64] -or $v -is [double] -or $v -is [single] -or $v -is [decimal] -or $v -is [int16] -or $v -is [byte]) {
    return ([double]$v).ToString('R', [Globalization.CultureInfo]::InvariantCulture)
  }
  if ($v -is [System.Collections.IDictionary]) {
    $parts = New-Object System.Collections.Generic.List[string]
    foreach ($k in $v.Keys) { $parts.Add((J ([string]$k)) + ':' + (J $v[$k])) }
    return '{' + ($parts -join ',') + '}'
  }
  if ($v -is [System.Collections.IEnumerable]) {
    $parts = New-Object System.Collections.Generic.List[string]
    foreach ($x in $v) { $parts.Add((J $x)) }
    return '[' + ($parts -join ',') + ']'
  }
  return (J ([string]$v))
}
`;

const PS_WINRT = String.raw`
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.StorageFolder, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapEncoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapTransform, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfPageRenderOptions, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]
$ext = [System.WindowsRuntimeSystemExtensions].GetMethods()
$asTaskOp = ($ext | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation${'`'}1' })[0]
$asTaskAct = ($ext | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
function Await($op, [Type]$t) { $task = $asTaskOp.MakeGenericMethod($t).Invoke($null, @($op)); [void]$task.Wait(-1); $task.Result }
function AwaitAction($op) { $task = $asTaskAct.Invoke($null, @($op)); [void]$task.Wait(-1) }
$inv = [Globalization.CultureInfo]::InvariantCulture
function R1($x) { [math]::Round([double]$x, 1) }

function OpenBitmap($path) {
  $f = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($path)) ([Windows.Storage.StorageFile])
  $s = Await ($f.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $tf = New-Object Windows.Graphics.Imaging.BitmapTransform
  $long = [math]::Max($dec.PixelWidth, $dec.PixelHeight)
  if ($long -gt $Job.maxSide) {
    $k = $Job.maxSide / $long
    $tf.ScaledWidth = [uint32][math]::Round($dec.PixelWidth * $k)
    $tf.ScaledHeight = [uint32][math]::Round($dec.PixelHeight * $k)
  }
  $bmp = Await ($dec.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $tf, [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $s.Dispose()
  return $bmp
}

function SavePng($bmp, $folder, $name) {
  $o = Await ($folder.CreateFileAsync($name, [Windows.Storage.CreationCollisionOption]::ReplaceExisting)) ([Windows.Storage.StorageFile])
  $st = Await ($o.OpenAsync([Windows.Storage.FileAccessMode]::ReadWrite)) ([Windows.Storage.Streams.IRandomAccessStream])
  $enc = Await ([Windows.Graphics.Imaging.BitmapEncoder]::CreateAsync([Windows.Graphics.Imaging.BitmapEncoder]::PngEncoderId, $st)) ([Windows.Graphics.Imaging.BitmapEncoder])
  $enc.SetSoftwareBitmap($bmp)
  AwaitAction ($enc.FlushAsync())
  $st.Dispose()
}

function RenderPage($page, $width) {
  $ms = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  $opts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
  $opts.DestinationWidth = [uint32]$width
  $opts.BitmapEncoderId = [Windows.Graphics.Imaging.BitmapEncoder]::PngEncoderId
  AwaitAction ($page.RenderToStreamAsync($ms, $opts))
  return $ms
}

function DecodeStream($ms) {
  $ms.Seek(0)
  $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ms)) ([Windows.Graphics.Imaging.BitmapDecoder])
  return (Await ($dec.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied)) ([Windows.Graphics.Imaging.SoftwareBitmap]))
}

function StreamToFile($ms, $path) {
  $ms.Seek(0)
  $src = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($ms)
  $fs = [IO.File]::Create($path)
  try { $src.CopyTo($fs) } finally { $fs.Dispose() }
}
function Ocr($engine, $bmp, $name, $page) {
  $r = Await ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
  $lines = New-Object System.Collections.Generic.List[string]
  foreach ($ln in $r.Lines) {
    $ws = New-Object System.Collections.Generic.List[string]
    foreach ($w in $ln.Words) {
      $b = $w.BoundingRect
      $ws.Add('{"t":' + (J $w.Text) + ',"x":' + (R1 $b.X).ToString($inv) + ',"y":' + (R1 $b.Y).ToString($inv) + ',"w":' + (R1 $b.Width).ToString($inv) + ',"h":' + (R1 $b.Height).ToString($inv) + '}')
    }
    $lines.Add('{"text":' + (J $ln.Text) + ',"words":[' + ($ws -join ',') + ']}')
  }
  $angle = if ($null -eq $r.TextAngle) { 'null' } else { (R1 $r.TextAngle).ToString($inv) }
  return '{"file":' + (J $name) + ',"page":' + $page + ',"engine":"Windows.Media.Ocr ' + $engine.RecognizerLanguage.LanguageTag + '","width":' + $bmp.PixelWidth + ',"height":' + $bmp.PixelHeight + ',"textAngle":' + $angle + ',"lines":[' + ($lines -join ',') + ']}'
}
`;

const PS_RENDER = String.raw`
$folder = Await ([Windows.Storage.StorageFolder]::GetFolderFromPathAsync($Job.outDir)) ([Windows.Storage.StorageFolder])
$engine = $null
if ($Job.ocr) {
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language 'en-US'))
  if ($null -eq $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
}
$out = @{ pages = @(); scale = 1.0; ocrLanguage = $(if ($engine) { $engine.RecognizerLanguage.LanguageTag } else { '' }) }
$utf8 = New-Object Text.UTF8Encoding $false
if ($Job.pdf) {
  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Job.pdf)) ([Windows.Storage.StorageFile])
  $doc = Await ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
  $out.pageCount = [int]$doc.PageCount
  $factor = 0.0
  $pages = if ($Job.pages -and $Job.pages.Count) { $Job.pages } else { 1..$doc.PageCount }
  foreach ($n in $pages) {
    if ($n -lt 1 -or $n -gt $doc.PageCount) { continue }
    $page = $doc.GetPage([uint32]($n - 1))
    $want = [math]::Round($page.Size.Width / 96.0 * $Job.dpi)
    $name = 'p' + $n + '.png'
    # Ti le man hinh: DestinationWidth tinh theo DIP nen anh ra rong hon (x1.5 khi 150%). Do mot lan o trang dau
    if ($factor -eq 0) {
      $probe = RenderPage $page $want
      $pdec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($probe)) ([Windows.Graphics.Imaging.BitmapDecoder])
      $factor = $pdec.PixelWidth / [double]$want
      $probe.Dispose()
      if ($factor -le 0) { $factor = 1.0 }
    }
    $ms = RenderPage $page ([math]::Max(1, [math]::Round($want / $factor)))
    $bmp = DecodeStream $ms
    StreamToFile $ms (Join-Path $Job.outDir $name)
    $ms.Dispose()
    $out.scale = $factor
    $entry = @{ page = [int]$n; png = $name; width = [int]$bmp.PixelWidth; height = [int]$bmp.PixelHeight }
    if ($engine) {
      $json = Ocr $engine $bmp $name $n
      [IO.File]::WriteAllText((Join-Path $Job.outDir ('p' + $n + '.ocr.json')), $json, $utf8)
      $entry.ocr = 'p' + $n + '.ocr.json'
    }
    $bmp.Dispose()
    $page.Dispose()
    $out.pages += $entry
  }
} else {
  $n = 0
  foreach ($img in $Job.images) {
    $n++
    $bmp = OpenBitmap $img
    $name = 'p' + $n + '.png'
    SavePng $bmp $folder $name
    $entry = @{ page = [int]$n; png = $name; width = [int]$bmp.PixelWidth; height = [int]$bmp.PixelHeight }
    if ($engine) {
      $json = Ocr $engine $bmp $name $n
      [IO.File]::WriteAllText((Join-Path $Job.outDir ('p' + $n + '.ocr.json')), $json, $utf8)
      $entry.ocr = 'p' + $n + '.ocr.json'
    }
    $bmp.Dispose()
    $out.pages += $entry
  }
}
$out.ok = $true
$out
`;

const PS_OFFICE = String.raw`
$procName = @{ word = 'WINWORD'; excel = 'EXCEL'; powerpoint = 'POWERPNT' }[$Job.app]
$progId = @{ word = 'Word.Application'; excel = 'Excel.Application'; powerpoint = 'PowerPoint.Application' }[$Job.app]
$before = @(Get-Process -Name $procName -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
if ($Job.app -eq 'powerpoint' -and $before.Count -gt 0) { return @{ ok = $false; code = 'PPT_RUNNING' } }
$app = $null
try { $app = New-Object -ComObject $progId } catch { return @{ ok = $false; code = 'NO_OFFICE'; error = $_.Exception.Message } }
Start-Sleep -Milliseconds 300
$mine = @(Get-Process -Name $procName -ErrorAction SilentlyContinue | ForEach-Object { $_.Id } | Where-Object { $before -notcontains $_ })
[IO.File]::WriteAllText($Job.pidFile, ($mine -join ','))
$pw = 'nhip-khong-co-mat-khau'
$res = @{ ok = $false; pid = ($mine -join ',') }
try {
  if ($Job.app -eq 'word') {
    if ($mine.Count) { $app.Visible = $false }
    $oldAlerts = $app.DisplayAlerts
    $app.DisplayAlerts = 0
    try { $app.AutomationSecurity = 3 } catch {}
    $doc = $app.Documents.Open($Job.src, $false, $true, $false, $pw, $pw)
    try { $doc.SaveAs2($Job.dest, 16) } finally { $doc.Close([ref]0) }
    if (-not $mine.Count) { $app.DisplayAlerts = $oldAlerts }
  } elseif ($Job.app -eq 'excel') {
    if ($mine.Count) { $app.Visible = $false }
    $oldAlerts = $app.DisplayAlerts
    $app.DisplayAlerts = $false
    try { $app.AutomationSecurity = 3 } catch {}
    $wb = $app.Workbooks.Open($Job.src, 0, $true, [Type]::Missing, $pw)
    try { $wb.SaveAs($Job.dest, 51) } finally { $wb.Close($false) }
    if (-not $mine.Count) { $app.DisplayAlerts = $oldAlerts }
  } else {
    try { $app.DisplayAlerts = 1 } catch {}
    try { $app.AutomationSecurity = 3 } catch {}
    $pres = $app.Presentations.Open($Job.src, -1, 0, 0)
    try { $pres.SaveAs($Job.dest, 24) } finally { $pres.Close() }
  }
  $res.ok = $true
} catch {
  $res.code = 'FAILED'
  $res.error = $_.Exception.Message
} finally {
  if ($mine.Count) {
    try { if ($Job.app -eq 'word') { $app.Quit([ref]0) } else { $app.Quit() } } catch {}
  }
  try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app) } catch {}
  [GC]::Collect()
  # Cho Office tu thoat toi 8 giay roi moi buoc tat (tat ngang lam PowerPoint hoi "che do an toan?" o lan sau)
  for ($i = 0; $i -lt 40 -and @($mine | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue }).Count; $i++) { Start-Sleep -Milliseconds 200 }
  foreach ($id in $mine) { if (Get-Process -Id $id -ErrorAction SilentlyContinue) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue } }
}
$res
`;

/**
 * Chạy một đoạn PowerShell với $Job (đọc từ JSON), lấy kết quả (giá trị cuối của đoạn, qua hàm J) từ tệp.
 * { ok, result } hoặc { ok: false, code: 'NOT_WINDOWS' | 'TIMEOUT' | 'PS_FAILED', error, pids }
 */
export function runPowerShell(body, job = {}, { timeout = 60000, prelude = '' } = {}) {
  if (!isWindows) return { ok: false, code: 'NOT_WINDOWS', error: 'chỉ chạy trên Windows' };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-ps-'));
  const jobFile = path.join(dir, 'job.json'), resultFile = path.join(dir, 'result.json'), pidFile = path.join(dir, 'pid.txt');
  fs.writeFileSync(jobFile, JSON.stringify({ ...job, pidFile }), 'utf8');
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    PS_JSON,
    `$Job = [IO.File]::ReadAllText(${psQuote(jobFile)}, [Text.Encoding]::UTF8) | ConvertFrom-Json`,
    `$ResultPath = ${psQuote(resultFile)}`,
    '$utf8NoBom = New-Object Text.UTF8Encoding $false',
    'try {',
    prelude,
    `  $r = & { ${body} }`,
    '  if ($r -is [array]) { $r = @($r | Where-Object { $_ -is [System.Collections.IDictionary] })[-1] }',
    '  [IO.File]::WriteAllText($ResultPath, (J $r), $utf8NoBom)',
    '} catch {',
    "  [IO.File]::WriteAllText($ResultPath, (J @{ ok = $false; code = 'PS_FAILED'; error = $_.Exception.Message }), $utf8NoBom)",
    '}',
  ].join('\n');
  const enc = Buffer.from(script, 'utf16le').toString('base64');
  // Kết quả đi qua tệp, không qua ống stdout/stderr: tiến trình cháu (Office) mà giữ ống thì spawnSync chờ tới khi nó thoát
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], { stdio: 'ignore', timeout, windowsHide: true, env: psEnv() });
  let out;
  try {
    if (r.error && r.error.code === 'ETIMEDOUT') {
      const pids = readPids(pidFile);
      for (const pid of pids) killPid(pid);
      out = { ok: false, code: 'TIMEOUT', error: `quá ${Math.round(timeout / 1000)} giây`, pids };
    } else if (r.error) {
      out = { ok: false, code: 'PS_FAILED', error: r.error.code === 'ENOENT' ? 'không có powershell.exe' : r.error.message };
    } else {
      let res = null;
      try { res = JSON.parse(fs.readFileSync(resultFile, 'utf8')); } catch { /* không có kết quả */ }
      if (Array.isArray(res)) res = res.filter((x) => x && typeof x === 'object' && !Array.isArray(x)).pop() || null;
      out = res && typeof res === 'object' ? { ...res, ok: res.ok !== false } : { ok: false, code: 'PS_FAILED', error: `PowerShell thoát mã ${r.status} mà không ghi kết quả` };
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return out;
}

function readPids(file) {
  try { return fs.readFileSync(file, 'utf8').split(',').map((x) => Number(x.trim())).filter((x) => x > 0); } catch { return []; }
}

/** Tắt đúng một tiến trình (và con của nó) theo PID. Chỉ dùng cho tiến trình Office do lệnh mở. */
function killPid(pid) {
  spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 15000 });
}

/** Có tiến trình tên này đang chạy (vd. POWERPNT.EXE)? */
export function isRunning(image) {
  if (!isWindows) return false;
  const r = spawnSync('tasklist', ['/FI', `IMAGENAME eq ${image}`, '/NH', '/FO', 'CSV'], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
  return new RegExp(`"${image.replace('.', '\\.')}"`, 'i').test(r.stdout || '');
}

/**
 * Cắt trang PDF (hoặc ảnh) thành PNG ~dpi, kèm OCR tiếng Anh. outDir phải có sẵn.
 * pages: số trang (1…) cần cắt (bỏ trống = mọi trang). Trả về { ok, pages, scale, pageCount, ocrLanguage }.
 */
export function renderPages({ pdf = '', images = [], outDir, pages = [], dpi = 200, ocr = true, timeout } = {}) {
  const n = pdf ? Math.max(pages.length || 20, 1) : images.length;
  return runPowerShell(PS_RENDER, { pdf: pdf ? path.resolve(pdf) : '', images: images.map((x) => path.resolve(x)), outDir: path.resolve(outDir), pages, dpi, ocr, maxSide: pdf ? 10000 : 4000 },
    { timeout: timeout || 30000 + 8000 * n, prelude: PS_WINRT });
}

/** Đổi .doc/.xls/.ppt sang .docx/.xlsx/.pptx bằng Office (app: 'word' | 'excel' | 'powerpoint'). */
export function officeConvert({ src, dest, app, timeout = 60000 }) {
  if (!isWindows) return { ok: false, code: 'NOT_WINDOWS', error: 'Office COM chỉ có trên Windows' };
  if (app === 'powerpoint' && isRunning('POWERPNT.EXE')) return { ok: false, code: 'PPT_RUNNING' };
  const since = Date.now();
  const r = runPowerShell(PS_OFFICE, { src: path.resolve(src), dest: path.resolve(dest), app }, { timeout });
  // Hết giờ trước khi kịp ghi PID (Office treo ngay lúc khởi động, vd. đang hỏi "chế độ an toàn?"): chỉ tắt tiến trình
  // Office do COM mở (dòng lệnh có -Embedding) và bắt đầu sau khi lệnh chạy; cửa sổ Office người học tự mở không bị đụng
  if (r.code === 'TIMEOUT' && !(r.pids && r.pids.length)) {
    const image = { word: 'WINWORD.EXE', excel: 'EXCEL.EXE', powerpoint: 'POWERPNT.EXE' }[app];
    const q = runPowerShell(String.raw`
$t = [DateTime]::Now.AddMilliseconds(-[double]$Job.ageMs)
$ids = @(Get-CimInstance Win32_Process -Filter ("Name='" + $Job.image + "'") | Where-Object { $_.CommandLine -match '(?i)[-/]embedding' -and $_.CreationDate -ge $t } | ForEach-Object { [int]$_.ProcessId })
foreach ($id in $ids) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
@{ ok = $true; killed = ($ids -join ',') }`, { image, ageMs: Date.now() - since + 2000 }, { timeout: 30000 });
    if (q.ok && q.killed) r.pids = String(q.killed).split(',').map(Number);
  }
  return r;
}

export const OFFICE_APP = { '.doc': 'word', '.dot': 'word', '.rtf': 'word', '.odt': 'word', '.xls': 'excel', '.xlt': 'excel', '.ods': 'excel', '.ppt': 'powerpoint', '.pps': 'powerpoint', '.pot': 'powerpoint', '.odp': 'powerpoint' };
export const OFFICE_EXT = { word: '.docx', excel: '.xlsx', powerpoint: '.pptx' };
