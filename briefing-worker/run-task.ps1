param(
  [Parameter(Mandatory=$true)][ValidateSet('prepare','notify','recover','probe')][string]$Mode,
  [Parameter(Mandatory=$true)][string]$NodePath,
  [string]$EvidenceDirectory = (Join-Path $PSScriptRoot 'data\launcher-logs')
)
$ErrorActionPreference = 'Stop'
$utf8 = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = $utf8
$OutputEncoding = $utf8
if (-not (Test-Path -LiteralPath $NodePath -PathType Leaf)) { throw 'Configured Node executable is missing.' }
$nodeExecutable = (Resolve-Path -LiteralPath $NodePath).Path
$projectDirectory = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if ((Get-Item -LiteralPath $PSScriptRoot).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Worker directory must not be a link.' }
New-Item -ItemType Directory -Force -Path $EvidenceDirectory | Out-Null
if ((Get-Item -LiteralPath $EvidenceDirectory).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Evidence directory must not be a link.' }
$started = [DateTimeOffset]::Now
$logPath = Join-Path $EvidenceDirectory ("{0}-{1}-{2}.log" -f $started.ToString('yyyyMMdd-HHmmss'),$Mode,$PID)
$result = [ordered]@{ mode=$Mode; startedAt=$started.ToString('o'); ok=$false; exitCode=1 }
Push-Location -LiteralPath $projectDirectory
try {
  if ($Mode -eq 'probe') {
    $version = & $nodeExecutable --version
    $result.exitCode = $LASTEXITCODE
    $result.nodeVersion = "$version".Trim()
  } elseif ($Mode -eq 'notify') {
    & $nodeExecutable (Join-Path $PSScriptRoot 'notify.mjs') 2>&1 | Out-File -LiteralPath $logPath -Encoding utf8
    $result.exitCode = $LASTEXITCODE
  } else {
    & $nodeExecutable (Join-Path $PSScriptRoot 'cli.mjs') $Mode 2>&1 | Out-File -LiteralPath $logPath -Encoding utf8
    $result.exitCode = $LASTEXITCODE
    if ($Mode -eq 'recover') {
      # Retry notification independently even when collection or publication failed.
      & $nodeExecutable (Join-Path $PSScriptRoot 'notify.mjs') 2>&1 | Out-File -LiteralPath $logPath -Encoding utf8 -Append
      $notifyExitCode = $LASTEXITCODE
      if ($result.exitCode -eq 0) { $result.exitCode = $notifyExitCode }
    }
  }
  $result.ok = $result.exitCode -eq 0
} catch {
  $result.code = 'LAUNCHER_EXECUTION_FAILED'
} finally {
  Pop-Location
  $result.finishedAt = [DateTimeOffset]::Now.ToString('o')
  $result.durationSeconds = [math]::Round(([DateTimeOffset]::Now - $started).TotalSeconds,3)
  $receiptPath = Join-Path $EvidenceDirectory ($Mode + '.latest.json')
  $temporaryPath = $receiptPath + "." + $PID + '.tmp'
  [IO.File]::WriteAllText($temporaryPath,($result | ConvertTo-Json -Depth 6),$utf8)
  Move-Item -LiteralPath $temporaryPath -Destination $receiptPath -Force
}
Write-Output ($result | ConvertTo-Json -Compress)
exit $result.exitCode
