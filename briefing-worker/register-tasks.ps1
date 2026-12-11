param([switch]$Enable)
$ErrorActionPreference = 'Stop'
$workerDirectory = (Resolve-Path -LiteralPath $PSScriptRoot).Path
$projectDirectory = [IO.Path]::GetFullPath((Join-Path $workerDirectory '..'))
$nodeExecutable = Join-Path $projectDirectory 'runtime\node\node.exe'
$powershellExecutable = Join-Path $projectDirectory 'runtime\powershell\pwsh.exe'
$hiddenLauncher = Join-Path $workerDirectory 'run-hidden.vbs'
$taskScript = Join-Path $workerDirectory 'run-task.ps1'
$wscriptExecutable = Join-Path ([Environment]::GetFolderPath('System')) 'wscript.exe'
foreach ($file in @($nodeExecutable,$powershellExecutable,$hiddenLauncher,$taskScript,$wscriptExecutable)) {
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw 'Required launcher component missing.' }
  if ((Get-Item -LiteralPath $file).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Launcher component must not be a link.' }
}
if ((Get-TimeZone).Id -ne 'Korea Standard Time') { throw 'Task registration requires the configured Korean time zone.' }
$principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
$specs = @(@{Name='DailyBriefing-Prepare';Mode='prepare';Time='05:50'},@{Name='DailyBriefing-Notify';Mode='notify';Time='07:00'},@{Name='DailyBriefing-Recover';Mode='recover';Time='07:15'})
foreach ($spec in $specs) {
  $existing = Get-ScheduledTask -TaskName $spec.Name -ErrorAction SilentlyContinue
  if ($existing -and ($existing.Actions.Execute -ne $wscriptExecutable -or $existing.Actions.Arguments -notlike ('*' + $hiddenLauncher + '*'))) { throw 'Existing task ownership mismatch.' }
  $arguments = '"' + $hiddenLauncher + '" "' + $powershellExecutable + '" "' + $taskScript + '" ' + $spec.Mode + ' "' + $nodeExecutable + '"'
  $action = New-ScheduledTaskAction -Execute $wscriptExecutable -Argument $arguments -WorkingDirectory $projectDirectory
  $trigger = New-ScheduledTaskTrigger -Daily -At $spec.Time
  if ($spec.Mode -eq 'recover') {
    $repetition = New-ScheduledTaskTrigger -Once -At $spec.Time -RepetitionInterval (New-TimeSpan -Minutes 15) -RepetitionDuration (New-TimeSpan -Hours 4 -Minutes 45)
    $trigger.Repetition = $repetition.Repetition
  }
  $taskSettings = New-ScheduledTaskSettingsSet -Hidden -WakeToRun -StartWhenAvailable -RunOnlyIfNetworkAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 55)
  if ($spec.Mode -eq 'notify') { $taskSettings.ExecutionTimeLimit = 'PT3M' }
  if ($spec.Mode -eq 'recover') { $taskSettings.ExecutionTimeLimit = 'PT13M' }
  Register-ScheduledTask -TaskName $spec.Name -Action $action -Trigger $trigger -Principal $principal -Settings $taskSettings -Description 'Local title-first briefing; no cloud AI; independent morning notification.' -Force | Out-Null
  Disable-ScheduledTask -TaskName $spec.Name | Out-Null
  if ($Enable) { Enable-ScheduledTask -TaskName $spec.Name | Out-Null }
  Get-ScheduledTask -TaskName $spec.Name | Select-Object TaskName,State
}
