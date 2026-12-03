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

  [DllImport("user32.dll")]
  private static extern bool SetProcessDpiAwarenessContext(IntPtr dpiFlag);

  [DllImport("kernel32.dll")]
  public static extern bool SetProcessWorkingSetSize(IntPtr proc, IntPtr minSize, IntPtr maxSize);

  public static void EnablePerMonitorDpi() {
    try {
      // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 (-4) for mixed-DPI multi-monitor virtual coordinates
      if (SetProcessDpiAwarenessContext((IntPtr)(-4))) return;
    } catch {}
    try { SetProcessDPIAware(); } catch {}
  }

  public static void TrimMemory() {
    if (GC.GetTotalMemory(false) > 96L * 1024L * 1024L) {
      GC.Collect(2, GCCollectionMode.Optimized, false);
    } else {
      GC.Collect(0, GCCollectionMode.Optimized, false);
    }
    SetProcessWorkingSetSize(System.Diagnostics.Process.GetCurrentProcess().Handle, (IntPtr)(-1), (IntPtr)(-1));
  }
}

public static class QalamNativeGdi {
  private const int SRCCOPY = 0x00CC0020;

  [StructLayout(LayoutKind.Sequential)]
  private struct BITMAPINFOHEADER {
    public int biSize;
    public int biWidth;
    public int biHeight;
    public short biPlanes;
    public short biBitCount;
    public int biCompression;
    public int biSizeImage;
    public int biXPelsPerMeter;
    public int biYPelsPerMeter;
    public int biClrUsed;
    public int biClrImportant;
  }

  [StructLayout(LayoutKind.Sequential)]
  private struct BITMAPINFO {
    public BITMAPINFOHEADER bmiHeader;
  }

  [DllImport("user32.dll")]
  private static extern IntPtr GetDC(IntPtr hWnd);

  [DllImport("user32.dll")]
  private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

  [DllImport("gdi32.dll")]
  private static extern IntPtr CreateCompatibleDC(IntPtr hdc);

  [DllImport("gdi32.dll")]
  private static extern bool DeleteDC(IntPtr hdc);

  [DllImport("gdi32.dll")]
  private static extern IntPtr CreateDIBSection(
    IntPtr hdc,
    ref BITMAPINFO pbmi,
    uint iUsage,
    out IntPtr ppvBits,
    IntPtr hSection,
    uint dwOffset
  );

  [DllImport("gdi32.dll")]
  private static extern IntPtr SelectObject(IntPtr hdc, IntPtr h);

  [DllImport("gdi32.dll")]
  private static extern bool DeleteObject(IntPtr hObject);

  [DllImport("gdi32.dll")]
  private static extern bool BitBlt(
    IntPtr hdcDest,
    int nXDest,
    int nYDest,
    int nWidth,
    int nHeight,
    IntPtr hdcSrc,
    int nXSrc,
    int nYSrc,
    int dwRop
  );

  [DllImport("gdi32.dll")]
  private static extern bool GdiFlush();

  private static IntPtr _memDc = IntPtr.Zero;
  private static IntPtr _dib = IntPtr.Zero;
  private static IntPtr _oldObj = IntPtr.Zero;
  private static IntPtr _bits = IntPtr.Zero;
  private static int _dibW = 0;
  private static int _dibH = 0;
  private static byte[] _pixelScratch = null;
  private static readonly byte[] _gridOut = new byte[32 * 12];

  private static void ReleaseDib() {
    if (_memDc != IntPtr.Zero && _oldObj != IntPtr.Zero) {
      SelectObject(_memDc, _oldObj);
      _oldObj = IntPtr.Zero;
    }
    if (_dib != IntPtr.Zero) {
      DeleteObject(_dib);
      _dib = IntPtr.Zero;
    }
    if (_memDc != IntPtr.Zero) {
      DeleteDC(_memDc);
      _memDc = IntPtr.Zero;
    }
    _bits = IntPtr.Zero;
    _dibW = 0;
    _dibH = 0;
  }

  public static void DisposeCached() {
    ReleaseDib();
    _pixelScratch = null;
  }

  private static bool EnsureDib(IntPtr hdcScreen, int w, int h) {
    if (_dib != IntPtr.Zero && _memDc != IntPtr.Zero && _dibW == w && _dibH == h && _bits != IntPtr.Zero) {
      return true;
    }
    ReleaseDib();
    _memDc = CreateCompatibleDC(hdcScreen);
    if (_memDc == IntPtr.Zero) return false;

    BITMAPINFO bmi = new BITMAPINFO();
    bmi.bmiHeader.biSize = Marshal.SizeOf(typeof(BITMAPINFOHEADER));
    bmi.bmiHeader.biWidth = w;
    bmi.bmiHeader.biHeight = -h; // top-down DIB
    bmi.bmiHeader.biPlanes = 1;
    bmi.bmiHeader.biBitCount = 32;
    bmi.bmiHeader.biCompression = 0; // BI_RGB

    _dib = CreateDIBSection(_memDc, ref bmi, 0, out _bits, IntPtr.Zero, 0);
    if (_dib == IntPtr.Zero || _bits == IntPtr.Zero) {
      ReleaseDib();
      return false;
    }
    _oldObj = SelectObject(_memDc, _dib);
    _dibW = w;
    _dibH = h;

    int needed = w * h * 4;
    if (_pixelScratch == null || _pixelScratch.Length < needed) {
      _pixelScratch = new byte[needed];
    }
    return true;
  }

  public static string ProbeRegionGridBase64(int x, int y, int width, int height, out bool isBlank) {
    isBlank = true;
    int w = Math.Max(20, width);
    int h = Math.Max(20, height);
    IntPtr hdcScreen = GetDC(IntPtr.Zero);
    if (hdcScreen == IntPtr.Zero) return null;

    try {
      if (!EnsureDib(hdcScreen, w, h)) return null;
      if (!BitBlt(_memDc, 0, 0, w, h, hdcScreen, x, y, SRCCOPY)) return null;
      GdiFlush();

      int totalBytes = w * h * 4;
      Marshal.Copy(_bits, _pixelScratch, 0, totalBytes);

      const int cols = 32;
      const int rows = 12;
      double cellW = (double)w / cols;
      double cellH = (double)h / rows;
      bool anyNonBlack = false;

      for (int gy = 0; gy < rows; gy++) {
        int yStart = (int)Math.Floor(gy * cellH);
        int yEnd = Math.Max(yStart + 1, Math.Min(h, (int)Math.Floor((gy + 1) * cellH)));
        int yStep = Math.Max(1, (yEnd - yStart) / 4);

        for (int gx = 0; gx < cols; gx++) {
          int xStart = (int)Math.Floor(gx * cellW);
          int xEnd = Math.Max(xStart + 1, Math.Min(w, (int)Math.Floor((gx + 1) * cellW)));
          int xStep = Math.Max(1, (xEnd - xStart) / 4);

          int sumLum = 0;
          int count = 0;

          for (int py = yStart; py < yEnd; py += yStep) {
            int rowOff = py * w;
            for (int px = xStart; px < xEnd; px += xStep) {
              int off = (rowOff + px) * 4;
              byte b = _pixelScratch[off];
              byte g = _pixelScratch[off + 1];
              byte r = _pixelScratch[off + 2];
              if (!anyNonBlack && (b != 0 || g != 0 || r != 0)) {
                anyNonBlack = true;
              }
              sumLum += (b * 54 + g * 183 + r * 19) >> 8;
              count++;
            }
          }

          _gridOut[gy * cols + gx] = count > 0 ? (byte)Math.Round((double)sumLum / count) : (byte)0;
        }
      }

      if (!anyNonBlack) {
        isBlank = true;
        return null;
      }

      isBlank = false;
      return Convert.ToBase64String(_gridOut);
    } finally {
      ReleaseDC(IntPtr.Zero, hdcScreen);
    }
  }

  public static Bitmap CaptureRegionBitmap(int x, int y, int width, int height, out bool isBlank) {
    isBlank = true;
    int w = Math.Max(20, width);
    int h = Math.Max(20, height);
    IntPtr hdcScreen = GetDC(IntPtr.Zero);
    if (hdcScreen == IntPtr.Zero) return null;

    try {
      if (!EnsureDib(hdcScreen, w, h)) return null;
      if (!BitBlt(_memDc, 0, 0, w, h, hdcScreen, x, y, SRCCOPY)) return null;
      GdiFlush();

      int totalBytes = w * h * 4;
      Marshal.Copy(_bits, _pixelScratch, 0, totalBytes);

      int step = Math.Max(1, (w * h) / 400);
      bool anyNonBlack = false;
      for (int p = 0; p < w * h; p += step) {
        int off = p * 4;
        if (_pixelScratch[off] != 0 || _pixelScratch[off + 1] != 0 || _pixelScratch[off + 2] != 0) {
          anyNonBlack = true;
          break;
        }
      }
      if (!anyNonBlack) {
        isBlank = true;
        return null;
      }

      isBlank = false;
      Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppRgb);
      var rect = new Rectangle(0, 0, w, h);
      var bd = bmp.LockBits(rect, ImageLockMode.WriteOnly, PixelFormat.Format32bppRgb);
      try {
        int rowBytes = w * 4;
        if (bd.Stride == rowBytes) {
          Marshal.Copy(_pixelScratch, 0, bd.Scan0, totalBytes);
        } else {
          for (int row = 0; row < h; row++) {
            Marshal.Copy(_pixelScratch, row * rowBytes, new IntPtr(bd.Scan0.ToInt64() + row * bd.Stride), rowBytes);
          }
        }
      } finally {
        bmp.UnlockBits(bd);
      }
      return bmp;
    } finally {
      ReleaseDC(IntPtr.Zero, hdcScreen);
    }
  }
}

public static class QalamOcrPrep {
  private static byte[] _bufScratch = null;
  private static byte[] _lumGrid = null;
  private static byte[] _maxGrid = null;
  private static byte[] _rowMinLum = null;
  private static byte[] _rowMinMax = null;

  private static void EnsureScratch(int bufLen, int pixelCount) {
    if (_bufScratch == null || _bufScratch.Length < bufLen) {
      _bufScratch = new byte[bufLen];
    }
    if (_lumGrid == null || _lumGrid.Length < pixelCount) {
      _lumGrid = new byte[pixelCount];
      _maxGrid = new byte[pixelCount];
      _rowMinLum = new byte[pixelCount];
      _rowMinMax = new byte[pixelCount];
    }
  }

  private static void ComputeScaledTarget(int sw, int sh, out int tw, out int th) {
    double scale = (sh < 140 && sw < 1400) ? 2.25 : (sh < 260 && sw < 1600) ? 2.0 : 1.5;
    if (sw * scale > 2048.0) {
      scale = Math.Max(1.0, 2048.0 / Math.Max(1, sw));
    }
    if (sh * scale > 1024.0) {
      scale = Math.Min(scale, Math.Max(1.0, 1024.0 / Math.Max(1, sh)));
    }
    tw = Math.Max(40, (int)Math.Round(sw * scale));
    th = Math.Max(40, (int)Math.Round(sh * scale));
  }

  public static byte[] BuildRawUpscaledBmp(Bitmap src) {
    int tw, th;
    ComputeScaledTarget(src.Width, src.Height, out tw, out th);
    int pad = 16;
    int pw = tw + pad * 2;
    int ph = th + pad * 2;

    using (var outBmp = new Bitmap(pw, ph, PixelFormat.Format24bppRgb))
    using (var g = Graphics.FromImage(outBmp))
    using (var ms = new MemoryStream()) {
      g.Clear(Color.Black);
      g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
      g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
      g.DrawImage(src, pad, pad, tw, th);
      outBmp.Save(ms, ImageFormat.Bmp);
      return ms.ToArray();
    }
  }

  public static byte[] BuildBrightWhiteTextBmp(Bitmap src) {
    int tw, th;
    ComputeScaledTarget(src.Width, src.Height, out tw, out th);
    int pad = 16;
    int pw = tw + pad * 2;
    int ph = th + pad * 2;

    using (var canvas = new Bitmap(pw, ph, PixelFormat.Format24bppRgb))
    using (var g = Graphics.FromImage(canvas))
    using (var ms = new MemoryStream()) {
      g.Clear(Color.White);
      g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
      g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
      g.DrawImage(src, pad, pad, tw, th);

      var rect = new Rectangle(pad, pad, tw, th);
      var bd = canvas.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format24bppRgb);
      try {
        int stride = bd.Stride;
        int bufLen = stride * th;
        EnsureScratch(bufLen, tw * th);
        Marshal.Copy(bd.Scan0, _bufScratch, 0, bufLen);

        for (int y = 0; y < th; y++) {
          int row = y * stride;
          for (int x = 0; x < tw; x++) {
            int idx = row + x * 3;
            int b = _bufScratch[idx], gr = _bufScratch[idx + 1], r = _bufScratch[idx + 2];
            int maxC = Math.Max(r, Math.Max(gr, b));
            int minC = Math.Min(r, Math.Min(gr, b));
            int sat = maxC - minC;
            int lum = (b * 29 + gr * 150 + r * 77) >> 8;

            int ink = 0;
            // Pure white / crisp light-cream subtitle core (rejects bright blue sky, pastel UI, and dark shadows)
            if (lum >= 196 && sat <= 48) {
              ink = (int)Math.Round((lum - 188) * 4.6);
            } else if (r >= 205 && gr >= 165 && (r - b) >= 45 && lum >= 165 && sat <= 175) {
              // Bright gold / amber RPG speaker nameplates & highlighted terms
              ink = (int)Math.Round((lum - 158) * 3.8);
            }

            if (ink > 255) ink = 255;
            if (ink < 0) ink = 0;
            byte outVal = (byte)(255 - ink);
            _bufScratch[idx] = outVal;
            _bufScratch[idx + 1] = outVal;
            _bufScratch[idx + 2] = outVal;
          }
        }

        Marshal.Copy(_bufScratch, 0, bd.Scan0, bufLen);
      } finally {
        canvas.UnlockBits(bd);
      }

      canvas.Save(ms, ImageFormat.Bmp);
      return ms.ToArray();
    }
  }

  public static byte[] BuildAdaptiveContrastBmp(Bitmap src) {
    int tw, th;
    ComputeScaledTarget(src.Width, src.Height, out tw, out th);
    int pad = 16;
    int pw = tw + pad * 2;
    int ph = th + pad * 2;

    using (var canvas = new Bitmap(pw, ph, PixelFormat.Format24bppRgb))
    using (var g = Graphics.FromImage(canvas))
    using (var ms = new MemoryStream()) {
      g.Clear(Color.White);
      g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear;
      g.DrawImage(src, pad, pad, tw, th);

      var rect = new Rectangle(pad, pad, tw, th);
      var bd = canvas.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format24bppRgb);
      try {
        int stride = bd.Stride;
        int bufLen = stride * th;
        int pixelCount = tw * th;
        EnsureScratch(bufLen, pixelCount);
        Marshal.Copy(bd.Scan0, _bufScratch, 0, bufLen);

        int samples = 0, veryLight = 0, brightPaper = 0, veryDark = 0;
        for (int y = 0; y < th; y += 3) {
          int row = y * stride;
          for (int x = 0; x < tw; x += 3) {
            int idx = row + x * 3;
            int lum = (_bufScratch[idx] * 29 + _bufScratch[idx + 1] * 150 + _bufScratch[idx + 2] * 77) >> 8;
            samples++;
            if (lum >= 200) veryLight++;
            if (lum >= 152) brightPaper++;
            else if (lum <= 85) veryDark++;
          }
        }

        // White/bright sky with dark-outlined white text OR bright paper VN box: keep crisp upscaled dark borders/ink
        if (samples > 0 && ((double)veryLight / samples >= 0.48) && ((double)veryDark / samples >= 0.005)) {
          canvas.UnlockBits(bd);
          bd = null;
          canvas.Save(ms, ImageFormat.Bmp);
          return ms.ToArray();
        }

        // Medium-parchment VN dialogue box (dark ink on beige/tan paper 152..199): stretch dark ink cleanly to black on white
        if (samples > 0 && ((double)brightPaper / samples >= 0.52) && ((double)veryDark / samples >= 0.004) && ((double)veryLight / samples < 0.35)) {
          for (int y = 0; y < th; y++) {
            int row = y * stride;
            for (int x = 0; x < tw; x++) {
              int idx = row + x * 3;
              int lum = (_bufScratch[idx] * 29 + _bufScratch[idx + 1] * 150 + _bufScratch[idx + 2] * 77) >> 8;
              byte outVal = 255;
              if (lum < 140) {
                int v = (int)Math.Round((lum - 35) * 2.5);
                if (v < 0) v = 0;
                if (v > 255) v = 255;
                outVal = (byte)v;
              }
              _bufScratch[idx] = outVal;
              _bufScratch[idx + 1] = outVal;
              _bufScratch[idx + 2] = outVal;
            }
          }
          Marshal.Copy(_bufScratch, 0, bd.Scan0, bufLen);
          canvas.UnlockBits(bd);
          bd = null;
          canvas.Save(ms, ImageFormat.Bmp);
          return ms.ToArray();
        }

        // Dark / translucent / 3D subtitles: compute luminance + maxRGB channel grids
        for (int y = 0; y < th; y++) {
          int row = y * stride;
          int gRow = y * tw;
          for (int x = 0; x < tw; x++) {
            int idx = row + x * 3;
            int b = _bufScratch[idx], gr = _bufScratch[idx + 1], r = _bufScratch[idx + 2];
            _lumGrid[gRow + x] = (byte)((b * 29 + gr * 150 + r * 77) >> 8);
            _maxGrid[gRow + x] = (byte)Math.Max(r, Math.Max(gr, b));
          }
        }

        // Separable O(1) horizontal box-mean (radius 6) -> local backdrop estimator immune to 1px drop-shadow halos
        const int rad = 6;
        for (int y = 0; y < th; y++) {
          int gRow = y * tw;
          int sumL = 0;
          int sumM = 0;
          int initEnd = Math.Min(tw - 1, rad);
          for (int ix = 0; ix <= initEnd; ix++) {
            sumL += _lumGrid[gRow + ix];
            sumM += _maxGrid[gRow + ix];
          }
          for (int x = 0; x < tw; x++) {
            int left = x - rad;
            int right = x + rad;
            if (left > 0) {
              sumL -= _lumGrid[gRow + left - 1];
              sumM -= _maxGrid[gRow + left - 1];
            }
            if (right < tw && x > 0) {
              sumL += _lumGrid[gRow + right];
              sumM += _maxGrid[gRow + right];
            }
            int winLeft = Math.Max(0, left);
            int winRight = Math.Min(tw - 1, right);
            int cnt = winRight - winLeft + 1;
            _rowMinLum[gRow + x] = (byte)(sumL / cnt);
            _rowMinMax[gRow + x] = (byte)(sumM / cnt);
          }
        }

        // Separable O(1) vertical box-mean + smooth anti-aliased ink mapping
        for (int x = 0; x < tw; x++) {
          int sumL = 0;
          int sumM = 0;
          int initEnd = Math.Min(th - 1, rad);
          for (int iy = 0; iy <= initEnd; iy++) {
            int idx = iy * tw + x;
            sumL += _rowMinLum[idx];
            sumM += _rowMinMax[idx];
          }
          for (int y = 0; y < th; y++) {
            int top = y - rad;
            int bot = y + rad;
            if (top > 0) {
              int prevIdx = (top - 1) * tw + x;
              sumL -= _rowMinLum[prevIdx];
              sumM -= _rowMinMax[prevIdx];
            }
            if (bot < th && y > 0) {
              int nextIdx = bot * tw + x;
              sumL += _rowMinLum[nextIdx];
              sumM += _rowMinMax[nextIdx];
            }
            int winTop = Math.Max(0, top);
            int winBot = Math.Min(th - 1, bot);
            int cnt = winBot - winTop + 1;
            int meanLum = sumL / cnt;
            int meanMax = sumM / cnt;

            int row = y * stride;
            int gRow = y * tw;
            int idx = row + x * 3;
            int b = _bufScratch[idx], gr = _bufScratch[idx + 1], r = _bufScratch[idx + 2];
            int lum = _lumGrid[gRow + x];
            int maxC = _maxGrid[gRow + x];
            int sat = maxC - Math.Min(r, Math.Min(gr, b));

            int contrast = Math.Max(lum - meanLum, maxC - meanMax);
            int ink = 0;
            if (contrast >= 20 && (maxC >= 112 || lum >= 108)) {
              ink = (int)Math.Round((contrast - 14) * 3.1);
            } else if (lum >= 186 && sat <= 72) {
              ink = (int)Math.Round((lum - 148) * 2.8);
            }

            if (ink > 255) ink = 255;
            if (ink < 0) ink = 0;
            byte outVal = (byte)(255 - ink);
            _bufScratch[idx] = outVal;
            _bufScratch[idx + 1] = outVal;
            _bufScratch[idx + 2] = outVal;
          }
        }

        Marshal.Copy(_bufScratch, 0, bd.Scan0, bufLen);
      } finally {
        if (bd != null) {
          canvas.UnlockBits(bd);
        }
      }

      canvas.Save(ms, ImageFormat.Bmp);
      return ms.ToArray();
    }
  }
}
'@ -ReferencedAssemblies System.Drawing
  [QalamNativePerf]::EnablePerMonitorDpi() | Out-Null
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
  $writer = $null
  $softwareBitmap = $null
  try {
    $writer = New-Object Windows.Storage.Streams.DataWriter($stream.GetOutputStreamAt(0))
    $writer.WriteBytes($imgBytes)
    $null = Await-WinRtOp ($writer.StoreAsync()) ([uint32])
    $null = Await-WinRtOp ($writer.FlushAsync()) ([bool])
    $writer.DetachStream() | Out-Null
    $writer.Dispose()
    $writer = $null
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

    return @{
      text = ($linesText -join "`n")
      bitmapWidth = $bmpWidth
      bitmapHeight = $bmpHeight
      lines = $linesMeta
    }
  } finally {
    if ($null -ne $writer) { try { $writer.Dispose() } catch {} }
    if ($null -ne $softwareBitmap) { try { $softwareBitmap.Dispose() } catch {} }
    if ($null -ne $stream) { try { $stream.Dispose() } catch {} }
  }
}

$jpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
$jpegEncoderParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
$jpegEncoderParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, 58L)

function Count-AlnumChars([string]$s) {
  if ([string]::IsNullOrWhiteSpace($s)) { return 0 }
  return ([regex]::Matches($s, '[A-Za-z0-9\u00C0-\u024F]')).Count
}

function Get-OcrQualityStats([string]$text) {
  if ([string]::IsNullOrWhiteSpace($text)) {
    return @{ score = -100; cleanWords = 0; cleanChars = 0; garbled = 0; isHighConfidence = $false }
  }
  $tokens = ($text -split '\s+') | Where-Object { $_ -ne '' }
  $cleanWords = 0
  $cleanChars = 0
  $garbled = 0
  $isolatedSingle = 0

  foreach ($tok in $tokens) {
    # Allow game button prompts like [RB], [X], [L1], (A)
    if ($tok -match '^\[[A-Za-z0-9+/\-]{1,6}\][.,!?:;]?$') {
      $cleanWords++
      $cleanChars += 2
      continue
    }
    # Flag unmatched brackets inside OCR tokens (e.g. "[RBI" or "silve(blade")
    if (($tok.Contains('[') -and -not $tok.Contains(']')) -or ($tok.Contains(']') -and -not $tok.Contains('['))) {
      $garbled++
      continue
    }
    # Allow standalone numbers / percentages / currency like 2,500 or +30%
    if ($tok -match '^[+\-]?\d[\d,.]*%?[.,!?:;]?$') {
      $cleanWords++
      $cleanChars += 2
      continue
    }
    # Strip normal outer punctuation using pure ASCII + \uXXXX escapes (safe on PS 5.1 without BOM)
    $core = $tok -replace '^["''\u201C\u2018\u00AB(\[\-\u2014\u2013]+|["''\u201D\u2019\u00BB)\]\.,!?;:\u2026\-\u2014\u2013]+$', ''
    if ($core.Length -eq 0) {
      if ($tok -match '[\u00B1\u00A7\u00A4\u00A6\u00AC\u00A8\u00AF\u00B4\u00B8\^~\\|`]' -or $tok.Length -ge 4) { $garbled++ }
      continue
    }
    # Detect obvious OCR corruption: non-letter symbols inside words, mixed digits inside letters, or bizarre camel-case noise
    if ($core -match '[^A-Za-z\u00C0-\u024F''\u2019\-]' -or $core -cmatch '[a-z][A-Z]{2,}' -or $core -cmatch '[A-Z][a-z]+[A-Z][a-z]*[A-Z]' -or $tok -match '[\u00B1\u00A7\u00A4\u00A6\u00AC\u00A8\u00AF\u00B4\u00B8]' -or ($core.Length -ge 3 -and $core -notmatch '[aeiouyAEIOUY\u00C0-\u024F]')) {
      $garbled++
      continue
    }
    if ($core.Length -eq 1) {
      if ($core -cmatch '^(?:I|a|A|\u00E0|\u00C0|y|Y|\u00F4|\u00D4)$') {
        $cleanWords++
        $cleanChars += 1
      } else {
        $isolatedSingle++
      }
      continue
    }
    $cleanWords++
    $cleanChars += $core.Length
  }

  $score = ($cleanChars * 3) + ($cleanWords * 5) - ($garbled * 30) - ($isolatedSingle * 10)
  $isHighConfidence = ($cleanWords -ge 3 -and $cleanChars -ge 12 -and $garbled -eq 0 -and $isolatedSingle -eq 0)
  return @{
    score = $score
    cleanWords = $cleanWords
    cleanChars = $cleanChars
    garbled = $garbled
    isHighConfidence = $isHighConfidence
  }
}

function Test-LooksFrenchText([string]$text) {
  if ([string]::IsNullOrWhiteSpace($text)) { return $false }
  return ($text -match "(?i)\b(?:c'est|qu'|l'|d'|n'|vous|nous|cette|mais|avec|pour|dans|tr[e\u00E8]s|[e\u00EA]tre|avant|toujours|jamais|vraiment|crois|r[e\u00E9]ussir)\b") -or ($text -match '[\u00E9\u00E8\u00EA\u00E0\u00F9\u00E7\u0153\u00EE\u00F4\u00C9\u00C8\u00CA\u00C0\u00D9\u00C7\u0152\u00CE\u00D4]')
}

function Invoke-SmartBitmapOcr([System.Drawing.Bitmap]$srcBmp, [string]$langTag) {
  # Pass 1: Clean bicubic raw upscaling (sharpest for solid/translucent dark & light boxes, preserves thin 12-14pt strokes)
  $bestBytes = [QalamOcrPrep]::BuildRawUpscaledBmp($srcBmp)
  $bestRes = Invoke-WinRtOcrFromBytes $bestBytes $langTag
  $bestStats = Get-OcrQualityStats $bestRes.text
  $maybeMissingLine = ($srcBmp.Height -ge 110 -and $bestRes.lines.Count -le 1)

  if (-not $bestStats.isHighConfidence -or $maybeMissingLine) {
    # Pass 2: Bright white/gold subtitle isolation (excels on bright skies, snow, and busy colorful 3D backgrounds)
    $whiteBytes = [QalamOcrPrep]::BuildBrightWhiteTextBmp($srcBmp)
    $whiteRes = Invoke-WinRtOcrFromBytes $whiteBytes $langTag
    $whiteStats = Get-OcrQualityStats $whiteRes.text
    if ($whiteStats.score -gt $bestStats.score) {
      $bestRes = $whiteRes
      $bestStats = $whiteStats
      $bestBytes = $whiteBytes
    }
    $whiteBytes = $null

    if (-not $bestStats.isHighConfidence) {
      # Pass 3: Adaptive local-backdrop contrast extraction (handles mid-contrast, parchment, and multi-line busy 3D boxes)
      $adaptBytes = [QalamOcrPrep]::BuildAdaptiveContrastBmp($srcBmp)
      $adaptRes = Invoke-WinRtOcrFromBytes $adaptBytes $langTag
      $adaptStats = Get-OcrQualityStats $adaptRes.text
      if ($adaptStats.score -gt $bestStats.score) {
        $bestRes = $adaptRes
        $bestStats = $adaptStats
        $bestBytes = $adaptBytes
      }
      $adaptBytes = $null
    }
  }

  # In auto mode, if recognized dialogue is clearly French and fr-FR OCR is installed, re-read with fr-FR to preserve accents (à, é, è, ç)
  if (([string]::IsNullOrWhiteSpace($langTag) -or $langTag -eq 'auto') -and (Test-LooksFrenchText $bestRes.text)) {
    try {
      $frLang = New-Object Windows.Globalization.Language('fr-FR')
      if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($frLang)) {
        $frRes = Invoke-WinRtOcrFromBytes $bestBytes 'fr-FR'
        $frStats = Get-OcrQualityStats $frRes.text
        if ($frStats.score -ge $bestStats.score) {
          $bestRes = $frRes
        }
      }
    } catch {}
  }

  $bestBytes = $null
  return $bestRes
}

# Pre-warm default English/Latin OCR dictionary immediately so the first game line takes ~30ms
try { $null = Get-OcrEngine 'auto' } catch {}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  $req = $null
  try {
    $opCounter++
    $req = $line | ConvertFrom-Json
    $cmd = if ($req.PSObject.Properties['cmd'] -and $req.cmd) { [string]$req.cmd } else { 'ocr' }

    if ($cmd -eq 'probe_grid') {
      $px = [int]$req.x
      $py = [int]$req.y
      $pw = [Math]::Max(20, [int]$req.width)
      $ph = [Math]::Max(20, [int]$req.height)
      $isBlank = $true
      $gridB64 = [QalamNativeGdi]::ProbeRegionGridBase64($px, $py, $pw, $ph, [ref]$isBlank)

      $respProbe = @{
        id = $req.id
        ok = $true
        blank = [bool]$isBlank
        gridBase64 = $gridB64
      } | ConvertTo-Json -Compress
      [Console]::Out.WriteLine($respProbe)
      continue
    }

    if ($cmd -eq 'ocr_region') {
      $cx = [int]$req.x
      $cy = [int]$req.y
      $cw = [Math]::Max(20, [int]$req.width)
      $ch = [Math]::Max(20, [int]$req.height)
      $wantPreview = ($req.PSObject.Properties['includePreview'] -and [bool]$req.includePreview)

      $bmp = $null
      $thumb = $null
      $gt = $null
      $msThumb = $null
      $previewB64 = $null
      $isBlank = $true
      $ocrOut = $null

      try {
        $bmp = [QalamNativeGdi]::CaptureRegionBitmap($cx, $cy, $cw, $ch, [ref]$isBlank)
        if ($null -eq $bmp) {
          $respBlank = @{
            id = $req.id
            ok = $true
            blank = $true
            text = ''
            bitmapWidth = $cw
            bitmapHeight = $ch
            lines = @()
            previewBase64 = $null
          } | ConvertTo-Json -Compress -Depth 3
          [Console]::Out.WriteLine($respBlank)
          continue
        }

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
        if ($null -ne $bmp) { try { $bmp.Dispose() } catch {} }
      }

      $respDirect = @{
        id = $req.id
        ok = $true
        blank = $false
        text = $ocrOut.text
        bitmapWidth = $ocrOut.bitmapWidth
        bitmapHeight = $ocrOut.bitmapHeight
        lines = $ocrOut.lines
        previewBase64 = $previewB64
      } | ConvertTo-Json -Compress -Depth 4
      [Console]::Out.WriteLine($respDirect)

      if (($opCounter % 120) -eq 0) {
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
      $ms = $null
      $b64Out = $null
      $isBlank = $true
      try {
        $bmp = [QalamNativeGdi]::CaptureRegionBitmap($cx, $cy, $cw, $ch, [ref]$isBlank)
        if ($null -eq $bmp) {
          $bmp = New-Object System.Drawing.Bitmap($cw, $ch, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
        }
        $ms = New-Object System.IO.MemoryStream
        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $b64Out = [Convert]::ToBase64String($ms.ToArray())
      } finally {
        if ($null -ne $ms) { try { $ms.Dispose() } catch {} }
        if ($null -ne $bmp) { try { $bmp.Dispose() } catch {} }
      }

      $respCap = @{
        id = $req.id
        ok = $true
        blank = [bool]$isBlank
        width = $cw
        height = $ch
        base64 = $b64Out
      } | ConvertTo-Json -Compress
      [Console]::Out.WriteLine($respCap)
      if (($opCounter % 120) -eq 0) {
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

    if (($opCounter % 120) -eq 0) {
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

try { [QalamNativeGdi]::DisposeCached() } catch {}
