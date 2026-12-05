# Windows.Data.Pdf (render PDF pages to PNG) + Windows.Media.Ocr (en-US) from Windows PowerShell 5.1, no installs.
# Usage (from PowerShell): $args mode set via $Mode = 'render' | 'ocr' before invoking this script block.
#   render: renders $Pdf pages at each DPI in $Dpis into img\<prefix>-p<N>-<dpi>dpi.png   → out\render-<prefix>.json
#   ocr:    OCRs every PNG in $Images                                                   → out\ocr\<name>.json (+ summary)
$ErrorActionPreference = 'Stop'
$base = if ($Base) { $Base } else { (Get-Location).Path }  # thư mục làm việc, chứa img và out
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.StorageFolder, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapEncoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfPageRenderOptions, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]

$ext = [System.WindowsRuntimeSystemExtensions].GetMethods()
$asTaskOp = ($ext | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
$asTaskAct = ($ext | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
function Await($op, [Type]$t) { $task = $asTaskOp.MakeGenericMethod($t).Invoke($null, @($op)); [void]$task.Wait(-1); $task.Result }
function AwaitAction($op) { $task = $asTaskAct.Invoke($null, @($op)); [void]$task.Wait(-1) }
$utf8 = New-Object Text.UTF8Encoding $false

if ($Mode -eq 'render') {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Pdf)) ([Windows.Storage.StorageFile])
  $pdfDoc = Await ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
  $folder = Await ([Windows.Storage.StorageFolder]::GetFolderFromPathAsync("$base\img")) ([Windows.Storage.StorageFolder])
  $res = @(); $res += [ordered]@{ load_ms = $sw.ElapsedMilliseconds; pages = $pdfDoc.PageCount }
  for ($i = 0; $i -lt $pdfDoc.PageCount; $i++) {
    $page = $pdfDoc.GetPage($i)
    foreach ($dpi in $Dpis) {
      $t0 = $sw.ElapsedMilliseconds
      $opts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
      $opts.DestinationWidth = [uint32][math]::Round($page.Size.Width * $dpi / 96)
      $opts.BitmapEncoderId = [Windows.Graphics.Imaging.BitmapEncoder]::PngEncoderId
      $name = "$Prefix-p$($i + 1)-$($dpi)dpi.png"
      $out = Await ($folder.CreateFileAsync($name, [Windows.Storage.CreationCollisionOption]::ReplaceExisting)) ([Windows.Storage.StorageFile])
      $stream = Await ($out.OpenAsync([Windows.Storage.FileAccessMode]::ReadWrite)) ([Windows.Storage.Streams.IRandomAccessStream])
      AwaitAction ($page.RenderToStreamAsync($stream, $opts))
      $stream.Dispose()
      $res += [ordered]@{ file = $name; page = $i + 1; dpi = $dpi; sizeDip = "$($page.Size.Width)x$($page.Size.Height)"; width = $opts.DestinationWidth; ms = $sw.ElapsedMilliseconds - $t0 }
    }
    $page.Dispose()
  }
  [IO.File]::WriteAllText("$base\out\render-$Prefix.json", ($res | ConvertTo-Json -Depth 4), $utf8)
}

if ($Mode -eq 'ocr') {
  New-Item -ItemType Directory -Force "$base\out\ocr" | Out-Null
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language 'en-US'))
  $summary = @(); $summary += [ordered]@{ engine_ms = $sw.ElapsedMilliseconds; language = $engine.RecognizerLanguage.LanguageTag }
  foreach ($img in $Images) {
    $t0 = $sw.ElapsedMilliseconds
    $f = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($img)) ([Windows.Storage.StorageFile])
    $s = Await ($f.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bmp = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $t1 = $sw.ElapsedMilliseconds
    $r = Await ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
    $t2 = $sw.ElapsedMilliseconds
    $lines = @()
    foreach ($ln in $r.Lines) {
      $ws = @(); foreach ($w in $ln.Words) { $b = $w.BoundingRect; $ws += [ordered]@{ t = $w.Text; x = [math]::Round($b.X, 1); y = [math]::Round($b.Y, 1); w = [math]::Round($b.Width, 1); h = [math]::Round($b.Height, 1) } }
      $lines += [ordered]@{ text = $ln.Text; words = $ws }
    }
    $name = [IO.Path]::GetFileNameWithoutExtension($img)
    $o = [ordered]@{ file = $name; width = $bmp.PixelWidth; height = $bmp.PixelHeight; format = "$($bmp.BitmapPixelFormat)"; textAngle = $r.TextAngle; decode_ms = $t1 - $t0; ocr_ms = $t2 - $t1; lines = $lines }
    [IO.File]::WriteAllText("$base\out\ocr\$name.json", ($o | ConvertTo-Json -Depth 6 -Compress), $utf8)
    $summary += [ordered]@{ file = $name; width = $bmp.PixelWidth; height = $bmp.PixelHeight; decode_ms = $t1 - $t0; ocr_ms = $t2 - $t1; lines = $r.Lines.Count; textAngle = $r.TextAngle }
    $bmp.Dispose(); $s.Dispose()
  }
  [IO.File]::WriteAllText("$base\out\ocr\summary.json", ($summary | ConvertTo-Json -Depth 4), $utf8)
}
