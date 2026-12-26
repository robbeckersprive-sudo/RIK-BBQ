# Alleen voor de reeds ingerichte proef op deze Windows-computer.
# Start uitsluitend de lokale diensten. Maakt geen gegevens of accounts aan.
param([switch]$Stop)
$ErrorActionPreference = 'Stop'
$root = if (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'preload-ideal.mjs')) {
    [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
} else { Split-Path -Parent $PSScriptRoot }
$work = Join-Path $root 'work\phase12'
$commerce = Join-Path $root 'work\RIK-BBQ-ideal\commerce'
$node = Join-Path $root 'work\phase10\runtime\node_modules\node-win-arm64\bin\node.exe'
$pgBin = 'C:\Program Files\PostgreSQL\17\bin'
$cluster = Join-Path $root 'work\phase10\pgdata'
$compiled = Join-Path $commerce '.medusa\server'
foreach ($file in @($node, "$compiled\medusa-config.js", "$cluster\PG_VERSION", "$commerce\.publishable.private", "$commerce\.env")) {
    if (!(Test-Path -LiteralPath $file)) { throw 'De lokale proefbestanden zijn niet compleet. Gebruik de beheerhandleiding.' }
}
function Test-RookgoedHttp([string]$Url,[string]$Contains) {
    try {
        $r = Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 3 -MaximumRedirection 0
        return ($r.StatusCode -eq 200 -and ([string]$r.Content).Contains($Contains))
    } catch { return $false }
}
function Wait-RookgoedHttp([string]$Url,[string]$Contains,[System.Diagnostics.Process]$Process) {
    for ($i=0; $i -lt 100; $i++) {
        if (Test-RookgoedHttp $Url $Contains) { return }
        if ($Process.HasExited) { break }
        Start-Sleep -Seconds 2
    }
    throw "De testdienst op $Url kwam niet beschikbaar. Controleer het lokale logboek in work\phase12."
}

$tunnel = Join-Path $work 'cloudflared.exe'
function Get-RookgoedTunnel {
    return Get-Process -Name cloudflared -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $tunnel }
}
function Get-RookgoedService([int]$Port,[string]$Marker) {
    $tcp = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    if (!$tcp) { return }
    if (@($tcp).Count -ne 1 -or $tcp.LocalAddress -ne '127.0.0.1') { throw "Controleer welke dienst op poort $Port luistert." }
    $item = Get-CimInstance Win32_Process -Filter "ProcessId=$($tcp.OwningProcess)"
    if (!$item -or $item.ExecutablePath -ne $node -or $item.CommandLine -notmatch $Marker) {
        throw "Poort $Port is bezet. Er zijn geen wijzigingen aan dat proces gedaan."
    }
    return Get-Process -Id $tcp.OwningProcess
}
$gateway = Get-RookgoedService 4496 'webhook-gateway\.mjs'
$medusa = Get-RookgoedService 9083 '(start-test|preload-ideal)\.mjs'
$panel = Get-RookgoedService 4497 '(start-test|preload-ideal)\.mjs'
$store = Get-RookgoedService 4495 'preview\.mjs'
if ($Stop) {
    Get-RookgoedTunnel | Stop-Process
    foreach ($item in @($gateway,$store,$medusa,$panel)) {
        if ($item -and !$item.HasExited) { $item.Kill(); $item.WaitForExit(5000) | Out-Null }
    }
    Write-Output 'De iDEAL-proef is gestopt. De gedeelde lokale PostgreSQL-server en de simulator blijven aan.'
    return
}
if (!(Select-String -LiteralPath "$commerce\.env" -Pattern '^ROOK_PAY_MODE=mollie-test$' -Quiet) -or
    !(Select-String -LiteralPath "$commerce\.env" -Pattern '^ROOK_LOCAL_PANEL=1$' -Quiet)) { throw 'Deze starter vereist de lokale Mollie-testconfiguratie.' }
if ((Get-FileHash -LiteralPath $tunnel -Algorithm SHA256).Hash -ne '6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264') { throw 'Controleer de lokale cloudflared-installatie.' }
& "$pgBin\pg_isready.exe" -h 127.0.0.1 -p 55481 -d rookgoed_ideal -U rookgoed -q
if ($LASTEXITCODE -ne 0) {
    & "$pgBin\pg_ctl.exe" start -D $cluster -o '-h 127.0.0.1 -p 55481' -l "$work\postgres.log" -w -t 45
    if ($LASTEXITCODE -ne 0) { throw 'De proefdatabase kon niet starten.' }
}
$old = $env:NODE_ENV
try {
    if (!(Test-RookgoedHttp 'http://127.0.0.1:9083/health' 'OK')) {
        Write-Output 'Medusa start. Dit kan enkele minuten duren.'
        $env:NODE_ENV = 'production'
        $backend = Start-Process -FilePath $node -WorkingDirectory $compiled -ArgumentList '--import=../../preload-ideal.mjs','--env-file=../../.env','../../node_modules/@medusajs/cli/cli.js','start','--host','127.0.0.1','--port','9083' -WindowStyle Hidden -PassThru -RedirectStandardOutput "$work\medusa.out.log" -RedirectStandardError "$work\medusa.err.log"
        Wait-RookgoedHttp 'http://127.0.0.1:9083/health' 'OK' $backend
    }
} finally { $env:NODE_ENV = $old }
if (!(Test-RookgoedHttp 'http://127.0.0.1:4495/checkout-mode.js' 'pay')) {
    $preview = Start-Process -FilePath $node -WorkingDirectory $commerce -ArgumentList 'preview.mjs' -WindowStyle Hidden -PassThru -RedirectStandardOutput "$work\preview.out.log" -RedirectStandardError "$work\preview.err.log"
    Wait-RookgoedHttp 'http://127.0.0.1:4495/checkout-mode.js' 'pay' $preview
}

if (!(Test-RookgoedHttp 'http://127.0.0.1:4497/' 'Koppel iDEAL')) { throw 'Sleutelpaneel nog niet gereed. Probeer het over een minuut opnieuw.' }
if (!$gateway) {
    $gateway = Start-Process -FilePath $node -WorkingDirectory $commerce -ArgumentList '--env-file=.env','webhook-gateway.mjs' -WindowStyle Hidden -PassThru -RedirectStandardOutput "$work\gateway.out.log" -RedirectStandardError "$work\gateway.err.log"
    Start-Sleep -Seconds 2
    $listener = Get-RookgoedService 4496 'webhook-gateway\.mjs'
    if ($gateway.HasExited -or !$listener -or $listener.Id -ne $gateway.Id) { throw 'De webhookgateway is niet gestart.' }
}
if (!(Get-RookgoedTunnel)) {
    $out = Join-Path $work 'cloudflared.out.log'
    $err = Join-Path $work 'cloudflared.err.log'
    $proxy = Start-Process -FilePath $tunnel -WorkingDirectory $work -ArgumentList 'tunnel','--no-autoupdate','--protocol','http2','--url','http://127.0.0.1:4496' -WindowStyle Hidden -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
    for ($i=0; $i -lt 50; $i++) {
        Start-Sleep -Seconds 1
        if ($proxy.HasExited) { throw 'De tijdelijke HTTPS-verbinding kon niet starten.' }
        $log = [string](Get-Content -LiteralPath $err -Raw) + [string](Get-Content -LiteralPath $out -Raw)
        $url = [regex]::Match($log,'https://[a-z0-9-]+\.trycloudflare\.com').Value
        if ($url) { break }
    }
    if (!$url) { throw 'De tijdelijke HTTPS-verbinding is niet gereed. Stop de proef en start opnieuw.' }
    Set-Content -LiteralPath "$commerce\.tunnel.private" -Value $url -Encoding ASCII
}
Write-Output 'Open http://127.0.0.1:4497/ om de testsleutel in te voeren en de verbinding te controleren.'
Write-Output 'Gebruik in de testwinkel op http://127.0.0.1:4495/ alleen fictieve gegevens.'
