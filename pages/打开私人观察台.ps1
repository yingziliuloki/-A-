$ErrorActionPreference = 'Stop'
$file=Join-Path $env:LOCALAPPDATA 'AShareSite\pages-private\login.clixml'
$password=([Net.NetworkCredential]::new('',(Import-Clixml -LiteralPath $file))).Password
Set-Clipboard -Value $password
Start-Process 'https://ashare-cycle-observatory.pages.dev/admin'
Write-Host '口令已复制，可粘贴到登录框。'
