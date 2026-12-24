param(
    [switch]$Build,
    [int]$Replicas = 3,
    [int]$DockerWaitSeconds = 120
)

$ErrorActionPreference = 'Stop'
$ComposeDir = $PSScriptRoot
$DockerExe = Join-Path $env:LOCALAPPDATA "Programs\DockerDesktop\Docker Desktop.exe"
if (-not (Test-Path $DockerExe)) {
    $DockerExe = "C:\Program Files\Docker\Docker\Docker Desktop.exe"
}

function Test-DockerReady {
    try {
        docker info *> $null
        return ($LASTEXITCODE -eq 0)
    } catch {
        return $false
    }
}

if (-not (Test-DockerReady)) {
    if (Test-Path $DockerExe) {
        Write-Host "Starting Docker Desktop..."
        Start-Process -FilePath $DockerExe
    } else {
        throw "Docker Desktop executable not found. Start Docker Desktop manually."
    }

    $deadline = (Get-Date).AddSeconds($DockerWaitSeconds)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Seconds 3
        if (Test-DockerReady) { break }
    }
    if (-not (Test-DockerReady)) {
        throw "Docker engine did not become ready within $DockerWaitSeconds seconds."
    }
}

$lanLine = (ipconfig | Select-String -Pattern "IPv4 Address.*:\s*(192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)" | Select-Object -First 1)
$lanIp = if ($lanLine -and $lanLine.Matches.Count -gt 0) { $lanLine.Matches[0].Groups[1].Value } else { "192.168.1.7" }

# Ensure local TLS certificate exists outside git before starting Nginx HTTPS
$TlsGenScript = Join-Path $ComposeDir "generate-tls-cert.ps1"
if (Test-Path $TlsGenScript) {
    & $TlsGenScript -LanIp $lanIp
}
$env:CIQ_TLS_DIR = (Join-Path $env:USERPROFILE ".conveyoriq-keys\tls")

Push-Location $ComposeDir
try {
    $env:DOCKER_BUILDKIT = '0'
    $env:COMPOSE_DOCKER_CLI_BUILD = '0'
    if ($Build) {
        docker compose up -d --build --scale api=$Replicas --remove-orphans
    } else {
        docker compose up -d --scale api=$Replicas --remove-orphans
    }
    if ($LASTEXITCODE -ne 0) { throw "docker compose up failed" }
} finally {
    Pop-Location
}

$healthDeadline = (Get-Date).AddSeconds(90)
$healthy = $false
while ((Get-Date) -lt $healthDeadline) {
    try {
        $resp = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/v1/health/ready" -TimeoutSec 3
        if ($resp.status -eq 'ready') {
            $healthy = $true
            break
        }
    } catch {
        Start-Sleep -Seconds 2
    }
}

if (-not $healthy) {
    throw "ConveyorIQ load-balanced API did not report ready on port 8000 within 90 seconds."
}

Write-Host "ConveyorIQ load-balanced server is ONLINE ($Replicas API replicas behind Nginx)."
Write-Host "Local HTTP  : http://localhost:8000/api/v1/health"
Write-Host "Local HTTPS : https://localhost:8443/api/v1/health"
Write-Host "Phone LAN   : https://${lanIp}:8443/api/v1/health  (HTTP fallback: http://${lanIp}:8000)"
