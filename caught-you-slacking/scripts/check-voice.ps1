# Run with Windows PowerShell after the desktop build. All audio stays in memory.
param(
    [string]$Helper = (Join-Path $PSScriptRoot '..\resources\windows-monitor\ScoutVoice.exe'),
    [ValidateRange(1, 30)][int]$Runs = 1
)
$ErrorActionPreference = 'Stop'
$Helper = (Resolve-Path -LiteralPath $Helper).Path
Add-Type -AssemblyName System.Speech

function Invoke-ScoutRecognition {
    param([byte[]]$Pcm, [string]$Id, [int]$ExpectedExit = 0)
    if ($Id -match '["\r\n]') { throw 'Invalid recognizer ID.' }
    $info = [Diagnostics.ProcessStartInfo]::new($Helper, ('listen "' + $Id + '"'))
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardInput = $true
    $info.RedirectStandardOutput = $true
    $info.StandardOutputEncoding = [Text.Encoding]::UTF8
    # .NET Framework initializes the stdin writer from the console encoding.
    # A UTF-8 preamble here would add three non-audio bytes to the PCM stream.
    $previous = [Console]::InputEncoding
    try {
        [Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
        $process = [Diagnostics.Process]::Start($info)
    } finally { [Console]::InputEncoding = $previous }
    try {
        $process.StandardInput.BaseStream.Write($Pcm, 0, $Pcm.Length)
        $process.StandardInput.Close()
        if (-not $process.WaitForExit(25000)) {
            $process.Kill()
            throw 'Speech helper timed out.'
        }
        $text = $process.StandardOutput.ReadToEnd().Trim()
        if ($process.ExitCode -ne $ExpectedExit) { throw "Expected exit $ExpectedExit, got $($process.ExitCode)." }
        if ($ExpectedExit -and $text) { throw 'A failed job returned a partial transcript.' }
        return $text
    } finally { $process.Dispose() }
}

$entries = & $Helper recognizers
if ($LASTEXITCODE -ne 0) { throw 'Could not enumerate recognizers.' }
# Windows PowerShell 5.1 returns a JSON array as one pipeline item. Unwrap
# it before testing for zero installed engines or selecting a locale.
$available = @((ConvertFrom-Json -InputObject $entries))
foreach ($entry in $available) {
    if (-not $entry.id -or -not $entry.name -or $entry.locale -notmatch '^en(-|$)') {
        throw 'Malformed English recognizer entry.'
    }
}
$null = Invoke-ScoutRecognition -Pcm ([byte[]]::new(2)) -Id 'missing-scout-test-engine' -ExpectedExit 3
if (-not $available.Count) {
    Write-Output 'SKIP two-phrase recognition. This machine has no Windows English recognizer.'
    exit 0
}
$id = $available[0].id
foreach ($invalid in 0, 1, 3, 640002) {
    $null = Invoke-ScoutRecognition -Pcm ([byte[]]::new($invalid)) -Id $id -ExpectedExit 1
}
if (Invoke-ScoutRecognition -Pcm ([byte[]]::new(32000)) -Id $id) { throw 'Silence produced a transcript.' }

$synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
$audio = [IO.MemoryStream]::new()
try {
    $voice = $synth.GetInstalledVoices() | Where-Object {
        $_.Enabled -and $available.locale -contains $_.VoiceInfo.Culture.Name
    } | Select-Object -First 1
    if (-not $voice) {
        Write-Output 'SKIP two-phrase recognition. No installed synthesis voice matches a recognizer locale.'
        exit 0
    }
    $synth.SelectVoice($voice.VoiceInfo.Name)
    $engine = $available | Where-Object { $_.locale -eq $voice.VoiceInfo.Culture.Name } | Select-Object -First 1
    $format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,
        [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
        [System.Speech.AudioFormat.AudioChannel]::Mono)
    foreach ($phrase in 'Add a task', 'Read chapter three') {
        $chunk = [IO.MemoryStream]::new()
        try {
            $synth.SetOutputToAudioStream($chunk, $format)
            $synth.Speak($phrase)
            $synth.SetOutputToNull()
            $chunk.WriteTo($audio)
        } finally { $chunk.Dispose() }
        $audio.Write([byte[]]::new(48000), 0, 48000) # 1.5 seconds of silence
    }
    $clip = $audio.ToArray()
} finally {
    $audio.Dispose()
    $synth.Dispose()
}

function Test-ScoutPhrases([byte[]]$Pcm) {
    # Include helper launch, pipe I/O, recognition through stream end and exit.
    # Synthesis, microphone startup and rendering the draft are outside this timer.
    $elapsed = for ($i = 0; $i -lt $Runs; ++$i) {
        $timer = [Diagnostics.Stopwatch]::StartNew()
        $result = Invoke-ScoutRecognition -Pcm $Pcm -Id $engine.id
        $timer.Stop()
        if ($result -notmatch '\btask\b.*\bchapter\b') {
            throw "Expected both synthetic phrases in order, got '$result'."
        }
        $timer.ElapsedMilliseconds
    }
    $sorted = @($elapsed | Sort-Object)
    $median = ($sorted[[Math]::Floor(($Runs - 1) / 2)] + $sorted[[Math]::Floor($Runs / 2)]) / 2
    $p95 = $sorted[[Math]::Ceiling(0.95 * $Runs) - 1]
    Write-Output "PASS $($engine.locale) synthetic two-phrase check ($($Pcm.Length) bytes). $result"
    if ($Runs -gt 1) {
        Write-Output "Helper samples in launch order (ms) $($elapsed -join ', ')"
        Write-Output "Helper only, $Runs launches. Median $median ms, p95 $p95 ms."
    }
}

Test-ScoutPhrases $clip
$full = [byte[]]::new(640000)
# Check the 20 second limit including a long initial pause.
[Array]::Copy($clip, 0, $full, 7 * 32000, $clip.Length)
Test-ScoutPhrases $full
