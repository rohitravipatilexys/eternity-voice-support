# Restart the Node support console after a reboot or sleep.
#
#   .\start-local.ps1
#
# Starts the Node server and a cloudflared tunnel, then prints the URLs you
# must paste into the two Plivo Applications. Quick tunnels get a NEW hostname
# every time, so that step is unavoidable until this runs on a real host.
#
# This is the Node twin of voice-support\start-local.ps1. It uses port 8090,
# so the PHP console on 8080 can keep running alongside it — but only ONE of
# them can own the Plivo Applications at a time, because an Application points
# at a single Answer URL.

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$cloudflared = 'C:\Program Files (x86)\cloudflared\cloudflared.exe'
$port = 8090

Write-Host ''
Write-Host 'Eternity support console (Node) - local startup' -ForegroundColor Cyan
Write-Host ''

if (-not (Test-Path $cloudflared)) {
    Write-Host "  MISSING: $cloudflared" -ForegroundColor Red
    exit 1
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host '  MISSING: node is not on PATH' -ForegroundColor Red
    exit 1
}

# --- dependencies and build ----------------------------------------------
if (-not (Test-Path (Join-Path $root 'node_modules\tsx\package.json'))) {
    Write-Host '  Installing server dependencies...' -ForegroundColor Yellow
    npm --prefix $root install --no-audit --no-fund | Out-Null
}
if (-not (Test-Path (Join-Path $root 'client\node_modules'))) {
    Write-Host '  Installing client dependencies...' -ForegroundColor Yellow
    npm --prefix (Join-Path $root 'client') install --no-audit --no-fund | Out-Null
}
if (-not (Test-Path (Join-Path $root 'client\dist\index.html'))) {
    Write-Host '  Building the client...' -ForegroundColor Yellow
    npm --prefix $root run build | Out-Null
}

# --- clear anything stale -------------------------------------------------
# Dead quick tunnels retry forever and never recover, so always start clean.
Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force

# Only kill a node process that is actually serving this app, never every
# node on the machine.
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like "*$root*server\index.*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

Start-Sleep -Seconds 1

# --- node server ----------------------------------------------------------
Start-Process -FilePath 'node' -ArgumentList "--import tsx `"$root\server\index.ts`"" `
    -WorkingDirectory $root -WindowStyle Minimized
Start-Sleep -Seconds 3

try {
    $null = Invoke-WebRequest "http://127.0.0.1:$port/api/health" -UseBasicParsing -TimeoutSec 5
    Write-Host "  Node server  : running on port $port" -ForegroundColor Green
} catch {
    Write-Host '  Node server  : FAILED to start' -ForegroundColor Red
    exit 1
}

# --- tunnel ---------------------------------------------------------------
$log = Join-Path $env:TEMP 'voice-console-node-tunnel.log'
if (Test-Path $log) { Remove-Item $log -Force }
Start-Process -FilePath $cloudflared `
    -ArgumentList "tunnel --url http://localhost:$port --no-autoupdate --logfile `"$log`"" `
    -WindowStyle Minimized

$url = $null
foreach ($i in 1..30) {
    Start-Sleep -Seconds 2
    if (Test-Path $log) {
        $m = Select-String -Path $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue
        if ($m) { $url = $m.Matches[0].Value; break }
    }
}

if (-not $url) {
    Write-Host '  Tunnel       : no URL after 60s - check' $log -ForegroundColor Red
    exit 1
}

Write-Host "  Tunnel       : $url" -ForegroundColor Green

try {
    $null = Invoke-WebRequest "$url/api/health" -UseBasicParsing -TimeoutSec 25
    Write-Host '  Reachable    : yes' -ForegroundColor Green
} catch {
    Write-Host '  Reachable    : not yet - give it a few seconds' -ForegroundColor Yellow
}

Write-Host ''
Write-Host 'Update BOTH Plivo Applications (cx.plivo.com -> Applications):' -ForegroundColor Yellow
Write-Host '  NOTE: these point Plivo at the NODE app. The PHP console stops' -ForegroundColor Yellow
Write-Host '        receiving calls until you point them back at its URLs.' -ForegroundColor Yellow
Write-Host ''
Write-Host "  eternity-inbound  Answer : $url/plivo/answer"
Write-Host "  eternity-outbound Answer : $url/plivo/outbound"
Write-Host "  both              Hangup : $url/plivo/hangup"
Write-Host ''
Write-Host "  Console: http://127.0.0.1:$port/"
Write-Host ''
