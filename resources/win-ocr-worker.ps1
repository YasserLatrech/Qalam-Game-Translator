[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Runtime.WindowsRuntime

try {
  Add-Type -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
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

public static class QalamOcrPrep {
  public static byte[] BuildRawUpscaledBmp(Bitmap src) {
    int sw = src.Width;
    int sh = src.Height;
    double scale = (sh < 140 && sw < 1400) ? 2.2 : (sh < 280 && sw < 1800) ? 2.0 : 1.5;
    int tw = Math.Max(40, (int)Math.Round(sw * scale));
    int th = Math.Max(40, (int)Math.Round(sh * scale));
    int pad = 20;
    Color fill = src.GetPixel(0, 0);

    using (var outBmp = new Bitmap(tw + pad * 2, th + pad * 2, PixelFormat.Format24bppRgb))
    using (var g = Graphics.FromImage(outBmp))
    using (var ms = new MemoryStream()) {
      g.Clear(Color.FromArgb(255, fill.R, fill.G, fill.B));
      g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
      g.DrawImage(src, pad, pad, tw, th);
      outBmp.Save(ms, ImageFormat.Bmp);
      return ms.ToArray();
    }
  }

  public static byte[] BuildAdaptiveContrastBmp(Bitmap src) {
    int sw = src.Width;
    int sh = src.Height;
    double scale = (sh < 140 && sw < 1400) ? 2.2 : (sh < 280 && sw < 1800) ? 2.0 : 1.5;
    int tw = Math.Max(40, (int)Math.Round(sw * scale));
    int th = Math.Max(40, (int)Math.Round(sh * scale));

    using (var up = new Bitmap(tw, th, PixelFormat.Format24bppRgb))
    using (var g = Graphics.FromImage(up)) {
      g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
      g.DrawImage(src, 0, 0, tw, th);

      var rect = new Rectangle(0, 0, tw, th);
      var bd = up.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format24bppRgb);
      int stride = bd.Stride;
      byte[] buf = new byte[stride * th];
      Marshal.Copy(bd.Scan0, buf, 0, buf.Length);

      int samples = 0, veryLight = 0, veryDark = 0;
      for (int y = 0; y < th; y += 3) {
        int row = y * stride;
        for (int x = 0; x < tw; x += 3) {
          int idx = row + x * 3;
          int lum = (buf[idx] * 29 + buf[idx + 1] * 150 + buf[idx + 2] * 77) >> 8;
          samples++;
          if (lum >= 200) veryLight++;
          else if (lum <= 70) veryDark++;
        }
      }

      // Light-parchment VN dialogue box (dark ink on bright paper): preserve dark ink cleanly
      if (samples > 0 && ((double)veryLight / samples >= 0.52) && ((double)veryDark / samples >= 0.005)) {
        up.UnlockBits(bd);
        int padL = 20;
        using (var paddedLight = new Bitmap(tw + padL * 2, th + padL * 2, PixelFormat.Format24bppRgb))
        using (var gl = Graphics.FromImage(paddedLight))
        using (var msl = new MemoryStream()) {
          gl.Clear(Color.White);
          gl.DrawImage(up, padL, padL, tw, th);
          paddedLight.Save(msl, ImageFormat.Bmp);
          return msl.ToArray();
        }
      }

      // 3D / translucent game subtitles: isolate bright white strokes & halo-backed pale gold speaker badges
      byte[] lumGrid = new byte[tw * th];
      for (int y = 0; y < th; y++) {
        int row = y * stride;
        int lRow = y * tw;
        for (int x = 0; x < tw; x++) {
          int idx = row + x * 3;
          lumGrid[lRow + x] = (byte)((buf[idx] * 29 + buf[idx + 1] * 150 + buf[idx + 2] * 77) >> 8);
        }
      }

      for (int y = 0; y < th; y++) {
        int row = y * stride;
        int lRow = y * tw;
        for (int x = 0; x < tw; x++) {
          int idx = row + x * 3;
          int b = buf[idx], gr = buf[idx + 1], r = buf[idx + 2];
          int sat = Math.Max(r, Math.Max(gr, b)) - Math.Min(r, Math.Min(gr, b));
          int lum = lumGrid[lRow + x];

          bool keep = (lum >= 206 && sat <= 56);
          if (!keep && lum >= 175 && r >= 195 && sat <= 120) {
            int x0 = Math.Max(0, x - 5), x1 = Math.Min(tw - 1, x + 5);
            int y0 = Math.Max(0, y - 5), y1 = Math.Min(th - 1, y + 5);
            int minNeighbor = 255;
            for (int ny = y0; ny <= y1; ny += 2) {
              int nRow = ny * tw;
              for (int nx = x0; nx <= x1; nx += 2) {
                int nl = lumGrid[nRow + nx];
                if (nl < minNeighbor) minNeighbor = nl;
              }
            }
            if (lum - minNeighbor >= 95 && minNeighbor <= 95) {
              keep = true;
            }
          }

          byte outVal = keep ? (byte)0 : (byte)255;
          buf[idx] = outVal; buf[idx + 1] = outVal; buf[idx + 2] = outVal;
        }
      }

      Marshal.Copy(buf, 0, bd.Scan0, buf.Length);
      up.UnlockBits(bd);

      int pad = 20;
      using (var padded = new Bitmap(tw + pad * 2, th + pad * 2, PixelFormat.Format24bppRgb))
      using (var gp = Graphics.FromImage(padded))
      using (var ms = new MemoryStream()) {
        gp.Clear(Color.White);
        gp.DrawImage(up, pad, pad, tw, th);
        padded.Save(ms, ImageFormat.Bmp);
        return ms.ToArray();
      }
    }
  }
}
'@ -ReferencedAssemblies System.Drawing
  [QalamNativePerf]::SetProcessDPIAware() | Out-Null
} catch {}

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

function Invoke-SmartBitmapOcr([System.Drawing.Bitmap]$srcBmp, [string]$langTag) {
  $adaptiveBytes = [QalamOcrPrep]::BuildAdaptiveContrastBmp($srcBmp)
  $res = Invoke-WinRtOcrFromBytes $adaptiveBytes $langTag
  $adaptiveBytes = $null
  if ([string]::IsNullOrWhiteSpace($res.text)) {
    $rawBytes = [QalamOcrPrep]::BuildRawUpscaledBmp($srcBmp)
    $res = Invoke-WinRtOcrFromBytes $rawBytes $langTag
    $rawBytes = $null
  }
  return $res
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

        $ocrOut = Invoke-SmartBitmapOcr $bmp ([string]$req.lang)
      } finally {
        if ($null -ne $gt) { try { $gt.Dispose() } catch {} }
        if ($null -ne $msThumb) { try { $msThumb.Dispose() } catch {} }
        if ($null -ne $thumb) { try { $thumb.Dispose() } catch {} }
        if ($null -ne $g) { try { $g.Dispose() } catch {} }
        if ($null -ne $bmp) { try { $bmp.Dispose() } catch {} }
      }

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
      $ocrOut = Invoke-SmartBitmapOcr $inBmp ([string]$req.lang)
    } finally {
      if ($null -ne $inBmp) { try { $inBmp.Dispose() } catch {} }
      if ($null -ne $msIn) { try { $msIn.Dispose() } catch {} }
    }
    $inBytes = $null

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
