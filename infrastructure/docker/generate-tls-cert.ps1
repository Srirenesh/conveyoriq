param(
    [string]$LanIp
)

$ErrorActionPreference = 'Stop'

if (-not $LanIp) {
    $wifiLine = (ipconfig | Select-String -Pattern "IPv4 Address.*:\s*(192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)" | Select-Object -First 1)
    if ($wifiLine -and $wifiLine.Matches.Count -gt 0) {
        $LanIp = $wifiLine.Matches[0].Groups[1].Value
    } else {
        $LanIp = '192.168.1.7'
    }
}

# Store private TLS key strictly outside the git repository
$TlsDir = Join-Path $env:USERPROFILE ".conveyoriq-keys\tls"
New-Item -ItemType Directory -Force -Path $TlsDir | Out-Null
$CertFile = Join-Path $TlsDir "fullchain.pem"
$KeyFile = Join-Path $TlsDir "privkey.pem"

if ((Test-Path $CertFile) -and (Test-Path $KeyFile)) {
    Write-Host "Existing local TLS certificate found at $TlsDir"
    exit 0
}

Write-Host "Generating local RSA-2048 TLS certificate (SAN: localhost, 127.0.0.1, $LanIp) in $TlsDir..."

$GenCmd = @"
apk add --no-cache openssl >/dev/null && \
openssl req -x509 -nodes -newkey rsa:2048 -days 825 \
  -keyout /tls/privkey.pem \
  -out /tls/fullchain.pem \
  -subj '/CN=ConveyorIQ Local LAN/O=ConveyorIQ' \
  -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1,IP:$LanIp' \
  -addext 'basicConstraints=critical,CA:TRUE' && \
chmod 644 /tls/fullchain.pem && chmod 600 /tls/privkey.pem
"@

docker run --rm -v "${TlsDir}:/tls" alpine:3.20 sh -c $GenCmd
if ($LASTEXITCODE -ne 0) {
    throw "Failed to generate local TLS certificate."
}

Write-Host "Generated TLS certificate:"
Write-Host "  Cert: $CertFile"
Write-Host "  Key : $KeyFile"
