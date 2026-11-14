[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

try {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class QalamNativePerf {
  [DllImport("user32.dll")]
  public static extern bool SetProcessDPIAware();

  [DllImport("kernel32.dll")]
  public static extern bool SetProcessWorkingSetSize(IntPtr proc, IntPtr minSize, IntPtr maxSize);

  public static void TrimMemory() {
    GC.Collect();
    GC.WaitForPendingFinalizers();
    SetProcessWorkingSetSize(System.Diagnostics.Process.GetCurrentProcess().Handle, (IntPtr)(-1), (IntPtr)(-1));
  }
}
'@
  [QalamNativePerf]::SetProcessDPIAware() | Out-Null
} catch {}

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Runtime.WindowsRuntime

[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.DataWriter, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
[Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null

$asTaskMethods = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1
}
$asTaskGeneric = $asTaskMethods | Where-Object {
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1

function Await-WinRtOp($WinRtTask, [Type]$ResultType) {
  $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
  $netTask.Wait() | Out-Null
  return $netTask.Result
}

$engineCache = @{}
$opCounter = 0

function Get-OcrEngine([string]$langTag) {
  $cacheKey = if ([string]::IsNullOrWhiteSpace($langTag)) { 'auto' } else { $langTag }
  if ($engineCache.ContainsKey($cacheKey)) {
    return $engineCache[$cacheKey]
  }

  $eng = $null
  if ($cacheKey -eq 'auto') {
    foreach ($candidate in @('en-US', 'fr-FR')) {
      $candLang = New-Object Windows.Globalization.Language($candidate)
      if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($candLang)) {
        $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($candLang)
        if ($null -ne $eng) { break }
      }
    }
  } else {
    $lang = New-Object Windows.Globalization.Language($cacheKey)
    if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($lang)) {
      $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
    }
  }

  if ($null -eq $eng) {
    $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  }

  $engineCache[$cacheKey] = $eng
  return $eng
}

function Invoke-WinRtOcrFromBytes([byte[]]$imgBytes, [string]$langTag) {
  $stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  $writer = New-Object Windows.Storage.Streams.DataWriter($stream.GetOutputStreamAt(0))
  $writer.WriteBytes($imgBytes)
  $null = Await-WinRtOp ($writer.StoreAsync()) ([uint32])
  $null = Await-WinRtOp ($writer.FlushAsync()) ([bool])
  $writer.DetachStream() | Out-Null
  $writer.Dispose()
  $stream.Seek(0)

  $decoder = Await-WinRtOp ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $softwareBitmap = Await-WinRtOp ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $bmpWidth = [int]$softwareBitmap.PixelWidth
  $bmpHeight = [int]$softwareBitmap.PixelHeight

  $engine = Get-OcrEngine $langTag
  $ocrResult = Await-WinRtOp ($engine.RecognizeAsync($softwareBitmap)) ([Windows.Media.Ocr.OcrResult])

  $linesText = @()
  $linesMeta = @()

  foreach ($ocrLine in $ocrResult.Lines) {
    $txt = [string]$ocrLine.Text
    $linesText += $txt

    $minX = 999999.0
    $minY = 999999.0
    $maxR = 0.0
    $maxB = 0.0
    foreach ($w in $ocrLine.Words) {
      $r = $w.BoundingRect
      if ($r.X -lt $minX) { $minX = $r.X }
      if ($r.Y -lt $minY) { $minY = $r.Y }
      if (($r.X + $r.Width) -gt $maxR) { $maxR = $r.X + $r.Width }
      if (($r.Y + $r.Height) -gt $maxB) { $maxB = $r.Y + $r.Height }
    }
    if ($minX -gt 900000) { $minX = 0; $minY = 0 }

    $linesMeta += @{
      text = $txt
      x = [int][Math]::Round($minX)
      y = [int][Math]::Round($minY)
      w = [int][Math]::Max(0, [Math]::Round($maxR - $minX))
      h = [int][Math]::Max(0, [Math]::Round($maxB - $minY))
    }
  }

  $softwareBitmap.Dispose()
  $stream.Dispose()

  return @{
    text = ($linesText -join "`n")
    bitmapWidth = $bmpWidth
    bitmapHeight = $bmpHeight
    lines = $linesMeta
  }
}

$jpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
$jpegEncoderParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
$jpegEncoderParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, 58L)

function Convert-BitmapToOcrBytes([System.Drawing.Bitmap]$srcBmp) {
  $cw = $srcBmp.Width
  $ch = $srcBmp.Height
  $scale = 1.0
  if ($ch -lt 95 -and $cw -lt 1050) {
    $scale = 2.0
  } elseif ($ch -lt 260 -and $cw -lt 1550) {
    $scale = 1.5
  }

  $scaledW = [Math]::Max(20, [int][Math]::Round($cw * $scale))
  $scaledH = [Math]::Max(20, [int][Math]::Round($ch * $scale))

  # 16px edge-matched padding guarantees WinRT OCR never clips edge letters or top/bottom lines
  $pad = 16
  $outW = $scaledW + ($pad * 2)
  $outH = $scaledH + ($pad * 2)

  $sampleColor = $srcBmp.GetPixel(0, 0)
  $fillColor = [System.Drawing.Color]::FromArgb(255, $sampleColor.R, $sampleColor.G, $sampleColor.B)

  $ocrBmp = $null
  $gu = $null
  $msOcr = $null
  try {
    $ocrBmp = New-Object System.Drawing.Bitmap($outW, $outH, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $gu = [System.Drawing.Graphics]::FromImage($ocrBmp)
    $gu.Clear($fillColor)
    $gu.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $gu.DrawImage($srcBmp, $pad, $pad, $scaledW, $scaledH)
    $gu.Dispose()
    $gu = $null

    $msOcr = New-Object System.IO.MemoryStream
    $ocrBmp.Save($msOcr, [System.Drawing.Imaging.ImageFormat]::Bmp)
    [byte[]]$bmpBytes = $msOcr.ToArray()
    return ,$bmpBytes
  } finally {
    if ($null -ne $gu) { try { $gu.Dispose() } catch {} }
    if ($null -ne $msOcr) { try { $msOcr.Dispose() } catch {} }
    if ($null -ne $ocrBmp) { try { $ocrBmp.Dispose() } catch {} }
  }
}

# Pre-warm default English/Latin OCR dictionary immediately so the first game line takes ~30ms
try { $null = Get-OcrEngine 'auto' } catch {}
try { [QalamNativePerf]::TrimMemory() } catch {}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  $req = $null
  try {
    $opCounter++
    $req = $line | ConvertFrom-Json
    $cmd = if ($req.PSObject.Properties['cmd'] -and $req.cmd) { [string]$req.cmd } else { 'ocr' }

    if ($cmd -eq 'ocr_region') {
      $cx = [int]$req.x
      $cy = [int]$req.y
      $cw = [Math]::Max(20, [int]$req.width)
      $ch = [Math]::Max(20, [int]$req.height)
      $wantPreview = ($req.PSObject.Properties['includePreview'] -and [bool]$req.includePreview)

      $bmp = $null
      $g = $null
      $thumb = $null
      $gt = $null
      $msThumb = $null
      $bmpBytes = $null
      $previewB64 = $null

      try {
        $bmp = New-Object System.Drawing.Bitmap($cw, $ch, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.CopyFromScreen($cx, $cy, 0, 0, (New-Object System.Drawing.Size($cw, $ch)), [System.Drawing.CopyPixelOperation]::SourceCopy)
        $g.Dispose()
        $g = $null

        if ($wantPreview) {
          $tw = [Math]::Min(360, $cw)
          $th = [Math]::Max(20, [int][Math]::Round(($ch * $tw) / [double]$cw))
          $thumb = New-Object System.Drawing.Bitmap($tw, $th, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
          $gt = [System.Drawing.Graphics]::FromImage($thumb)
          $gt.DrawImage($bmp, 0, 0, $tw, $th)
          $gt.Dispose()
          $gt = $null
          $msThumb = New-Object System.IO.MemoryStream
          if ($null -ne $jpegCodec) {
            $thumb.Save($msThumb, $jpegCodec, $jpegEncoderParams)
          } else {
            $thumb.Save($msThumb, [System.Drawing.Imaging.ImageFormat]::Jpeg)
          }
          $previewB64 = [Convert]::ToBase64String($msThumb.ToArray())
        }

        $bmpBytes = Convert-BitmapToOcrBytes $bmp
      } finally {
        if ($null -ne $gt) { try { $gt.Dispose() } catch {} }
        if ($null -ne $msThumb) { try { $msThumb.Dispose() } catch {} }
        if ($null -ne $thumb) { try { $thumb.Dispose() } catch {} }
        if ($null -ne $g) { try { $g.Dispose() } catch {} }
        if ($null -ne $bmp) { try { $bmp.Dispose() } catch {} }
      }

      $ocrOut = Invoke-WinRtOcrFromBytes $bmpBytes ([string]$req.lang)
      $bmpBytes = $null

      $respDirect = @{
        id = $req.id
        ok = $true
        text = $ocrOut.text
        bitmapWidth = $ocrOut.bitmapWidth
        bitmapHeight = $ocrOut.bitmapHeight
        lines = $ocrOut.lines
        previewBase64 = $previewB64
      } | ConvertTo-Json -Compress -Depth 4
      [Console]::Out.WriteLine($respDirect)

      if (($opCounter % 16) -eq 0) {
        try { [QalamNativePerf]::TrimMemory() } catch {}
      }
      continue
    }

    if ($cmd -eq 'capture') {
      $cx = [int]$req.x
      $cy = [int]$req.y
      $cw = [Math]::Max(20, [int]$req.width)
      $ch = [Math]::Max(20, [int]$req.height)

      $bmp = $null
      $g = $null
      $ms = $null
      $b64Out = $null
      try {
        $bmp = New-Object System.Drawing.Bitmap($cw, $ch, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.CopyFromScreen($cx, $cy, 0, 0, (New-Object System.Drawing.Size($cw, $ch)), [System.Drawing.CopyPixelOperation]::SourceCopy)
        $g.Dispose()
        $g = $null

        $ms = New-Object System.IO.MemoryStream
        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $b64Out = [Convert]::ToBase64String($ms.ToArray())
      } finally {
        if ($null -ne $ms) { try { $ms.Dispose() } catch {} }
        if ($null -ne $g) { try { $g.Dispose() } catch {} }
        if ($null -ne $bmp) { try { $bmp.Dispose() } catch {} }
      }

      $respCap = @{
        id = $req.id
        ok = $true
        width = $cw
        height = $ch
        base64 = $b64Out
      } | ConvertTo-Json -Compress
      [Console]::Out.WriteLine($respCap)
      if (($opCounter % 16) -eq 0) {
        try { [QalamNativePerf]::TrimMemory() } catch {}
      }
      continue
    }

    $inBytes = [Convert]::FromBase64String([string]$req.base64)
    $msIn = $null
    $inBmp = $null
    try {
      $msIn = New-Object System.IO.MemoryStream(, $inBytes)
      $inBmp = [System.Drawing.Bitmap]::FromStream($msIn)
      $paddedBytes = Convert-BitmapToOcrBytes $inBmp
    } finally {
      if ($null -ne $inBmp) { try { $inBmp.Dispose() } catch {} }
      if ($null -ne $msIn) { try { $msIn.Dispose() } catch {} }
    }
    $inBytes = $null

    $ocrOut = Invoke-WinRtOcrFromBytes $paddedBytes ([string]$req.lang)
    $paddedBytes = $null

    $resp = @{
      id = $req.id
      ok = $true
      text = $ocrOut.text
      bitmapWidth = $ocrOut.bitmapWidth
      bitmapHeight = $ocrOut.bitmapHeight
      lines = $ocrOut.lines
    } | ConvertTo-Json -Compress -Depth 4
    [Console]::Out.WriteLine($resp)

    if (($opCounter % 16) -eq 0) {
      try { [QalamNativePerf]::TrimMemory() } catch {}
    }
  } catch {
    $errId = if ($req -and $req.id) { $req.id } else { "unknown" }
    $errResp = @{
      id = $errId
      ok = $false
      error = $_.Exception.Message
    } | ConvertTo-Json -Compress
    [Console]::Out.WriteLine($errResp)
  }
}
