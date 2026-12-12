$ErrorActionPreference='Stop'
$rootPath=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$interpreter=Join-Path $env:LOCALAPPDATA 'AShareSite\pages-private\runtime\Scripts\pythonw.exe'
if (!(Test-Path -LiteralPath $interpreter)) { throw '请先在 pages-private\runtime 安装采集专用 Python 环境。' }
$nodePath=(Get-Command node.exe).Source
# Pin the Node runtime available to this installation for non-interactive task runs.
$envFile=Join-Path $env:LOCALAPPDATA 'AShareSite\pages-private\node-path.txt'
[IO.File]::WriteAllText($envFile,$nodePath)
$action=New-ScheduledTaskAction -Execute $interpreter -Argument ('"'+(Join-Path $PSScriptRoot 'collector.py')+'"') -WorkingDirectory $rootPath
$repeat=New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1)) -RepetitionInterval (New-TimeSpan -Minutes 1)
$logon=New-ScheduledTaskTrigger -AtLogOn -User ([Security.Principal.WindowsIdentity]::GetCurrent().Name)
$options=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 50)
Register-ScheduledTask -TaskName 'AShare-Pages-Collector' -Action $action -Trigger @($repeat,$logon) -Settings $options -User ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -RunLevel Limited -Description 'Private A-share market collection and scheduled Cloudflare Pages updates' -Force | Select-Object TaskName,State
