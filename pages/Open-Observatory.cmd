@echo off
powershell.exe -NoProfile -Command "$file=Join-Path $env:LOCALAPPDATA 'AShareSite\pages-private\login.clixml'; $password=([Net.NetworkCredential]::new('',(Import-Clixml -LiteralPath $file))).Password; Set-Clipboard -Value $password; Start-Process 'https://ashare-cycle-observatory.pages.dev/admin'"
