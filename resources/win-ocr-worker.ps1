[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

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
$asTaskAction = $asTaskMethods | Where-Object {
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
} | Select-Object -First 1

function Await-WinRtOp($WinRtTask, [Type]$ResultType) {
  $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
  $netTask.Wait() | Out-Null
  return $netTask.Result
}

function Await-WinRtAction($WinRtAction) {
  $netTask = $asTaskAction.Invoke($null, @($WinRtAction))
  $netTask.Wait() | Out-Null
}

$engineCache = @{}

function Get-OcrEngine([string]$langTag) {
  if ($langTag -eq 'auto' -or [string]::IsNullOrWhiteSpace($langTag)) {
    $langTag = 'en-US'
  }
  if ($engineCache.ContainsKey($langTag)) {
    return $engineCache[$langTag]
  }
  $lang = New-Object Windows.Globalization.Language($langTag)
  if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($lang)) {
    $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
  } else {
    $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  }
  $engineCache[$langTag] = $eng
  return $eng
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  try {
    $req = $line | ConvertFrom-Json
    $bytes = [Convert]::FromBase64String([string]$req.base64)

    $stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
    $writer = New-Object Windows.Storage.Streams.DataWriter($stream.GetOutputStreamAt(0))
    $writer.WriteBytes($bytes)
    $null = Await-WinRtOp ($writer.StoreAsync()) ([uint32])
    $null = Await-WinRtOp ($writer.FlushAsync()) ([bool])
    $writer.DetachStream() | Out-Null
    $writer.Dispose()
    $stream.Seek(0)

    $decoder = Await-WinRtOp ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $softwareBitmap = Await-WinRtOp ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])

    $engine = Get-OcrEngine ([string]$req.lang)
    $ocrResult = Await-WinRtOp ($engine.RecognizeAsync($softwareBitmap)) ([Windows.Media.Ocr.OcrResult])

    $linesOut = @()
    foreach ($ocrLine in $ocrResult.Lines) {
      $linesOut += $ocrLine.Text
    }

    $softwareBitmap.Dispose()
    $stream.Dispose()

    $resp = @{
      id = $req.id
      ok = $true
      text = ($linesOut -join "`n")
    } | ConvertTo-Json -Compress
    [Console]::Out.WriteLine($resp)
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
