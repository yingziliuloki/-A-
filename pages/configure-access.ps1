param([Parameter(Mandatory=$true)][string]$Wrangler)
$ErrorActionPreference = 'Stop'
$rootPath = Join-Path $env:LOCALAPPDATA 'AShareSite\pages-private'
[void](New-Item -Type Directory -Path $rootPath -Force)
$secrets = @{}
foreach($pair in @(@('login','LOGIN_DIGEST'),@('collector','SYNC_DIGEST'))) {
    $file = Join-Path $rootPath ($pair[0] + '.clixml')
    if (!(Test-Path -LiteralPath $file)) {
        $raw = [byte[]]::new(30)
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        $rng.GetBytes($raw)
        $rng.Dispose()
        $value = [Convert]::ToBase64String($raw).Replace('+','-').Replace('/','_')
        ConvertTo-SecureString $value -AsPlainText -Force | Export-Clixml -LiteralPath $file
    } else {
        $value = ([Net.NetworkCredential]::new('', (Import-Clixml -LiteralPath $file))).Password
    }
    $hasher=[Security.Cryptography.SHA256]::Create()
    $hash=$hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes($value))
    $secrets[$pair[1]]=([BitConverter]::ToString($hash)).Replace('-','').ToLowerInvariant()
    $hasher.Dispose()
}
$secrets | ConvertTo-Json -Compress | node $Wrangler pages secret bulk --project-name ashare-cycle-observatory
if($LASTEXITCODE -ne 0){throw 'Pages 私人凭据配置失败'}
