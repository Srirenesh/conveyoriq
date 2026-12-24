param(
    [switch]$SkipWebBuild,
    [string]$LanIp,
    [string[]]$ReleaseNotes = @(
        "Added automatic request retries, timeouts, and background reconnect on phone wake/Wi-Fi switch.",
        "Preserved signed-in sessions across transient network interruptions (only explicit 401/403 logs out).",
        "Added live offline auto-reconnect banner with Retry Now and expandable Server Address recovery on Login errors.",
        "Added infrastructure/docker/start-server.ps1 launcher to start Docker Desktop and verify LAN port 8000 health."
    )
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot

if (-not $LanIp) {
    $wifiLine = (ipconfig | Select-String -Pattern "IPv4 Address.*:\s*(192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)" | Select-Object -First 1)
    if ($wifiLine -and $wifiLine.Matches.Count -gt 0) {
        $LanIp = $wifiLine.Matches[0].Groups[1].Value
    } else {
        $LanIp = '192.168.1.7'
    }
}

# Keep private release signing keystore strictly OUTSIDE the git repository
$KeyDir = Join-Path $env:USERPROFILE ".conveyoriq-keys"
New-Item -ItemType Directory -Force -Path $KeyDir | Out-Null
$KeystoreFile = Join-Path $KeyDir "conveyoriq-release.jks"
$CredsFile = Join-Path $KeyDir "signing.json"

if (-not (Test-Path $KeystoreFile) -or -not (Test-Path $CredsFile)) {
    Write-Host "Generating private ConveyorIQ release signing keystore in $KeyDir..."
    $rngBytes = New-Object byte[] 24
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($rngBytes)
    $storePass = [Convert]::ToBase64String($rngBytes).Replace('/', 'A').Replace('+', 'B').Replace('=', '')
    $alias = "conveyoriq-release"

    $KeyGenCmd = "keytool -genkeypair -v -keystore /keys/conveyoriq-release.jks -alias $alias -keyalg RSA -keysize 2048 -validity 10000 -storepass '$storePass' -keypass '$storePass' -dname 'CN=ConveyorIQ Engineering, OU=Manufacturing Software, O=ConveyorIQ, L=Chennai, ST=TN, C=IN'"
    docker run --rm -v "${KeyDir}:/keys" ghcr.io/cirruslabs/android-sdk:35 bash -lc $KeyGenCmd
    if ($LASTEXITCODE -ne 0) { throw "Failed to generate release keystore" }

    $credsObj = [ordered]@{
        alias = $alias
        storePassword = $storePass
        keyPassword = $storePass
    }
    [System.IO.File]::WriteAllText($CredsFile, ($credsObj | ConvertTo-Json), [System.Text.UTF8Encoding]::new($false))
}

$Creds = Get-Content $CredsFile -Raw | ConvertFrom-Json

Push-Location $RepoRoot
try {
    # Update network_security_config.xml with the detected LAN IP while keeping HTTPS mandatory globally
    $NetSecPath = Join-Path $RepoRoot "mobile\android\app\src\main\res\xml\network_security_config.xml"
    $NetSecXml = @"
<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <!-- Require HTTPS for all external internet destinations to block MITM and phishing -->
    <base-config cleartextTrafficPermitted="false">
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </base-config>

    <!-- Permit plain HTTP strictly for local private LAN / emulator server endpoints -->
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">localhost</domain>
        <domain includeSubdomains="false">127.0.0.1</domain>
        <domain includeSubdomains="false">10.0.2.2</domain>
        <domain includeSubdomains="false">$LanIp</domain>
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </domain-config>
</network-security-config>
"@
    [System.IO.File]::WriteAllText($NetSecPath, $NetSecXml, [System.Text.UTF8Encoding]::new($false))

    $env:VITE_LAN_SERVER_URL = "http://${LanIp}:8000"
    Write-Host "Building hardened release-signed Android APK with LAN server URL: $($env:VITE_LAN_SERVER_URL)"

    if (-not $SkipWebBuild) {
        pnpm --filter @conveyoriq/desktop run build
        if ($LASTEXITCODE -ne 0) { throw "Desktop web build failed" }
    }

    pnpm --filter @conveyoriq/mobile exec cap sync android
    if ($LASTEXITCODE -ne 0) { throw "Capacitor Android sync failed" }

    New-Item -ItemType Directory -Force -Path "$RepoRoot\installers\output" | Out-Null

    $BuildCmd = @'
set -e
rm -rf /tmp/ciq-android && mkdir -p /tmp/ciq-android/mobile /tmp/ciq-android/node_modules/.pnpm
cp -a /workspace/mobile/android /tmp/ciq-android/mobile/android
cp -a /workspace/node_modules/.pnpm/@capacitor+android* /tmp/ciq-android/node_modules/.pnpm/
cd /tmp/ciq-android/mobile/android
sed -i 's/\r$//' gradlew
chmod +x gradlew
./gradlew :app:assembleRelease --no-daemon
cp -f app/build/outputs/apk/release/app-release.apk /workspace/installers/output/ConveyorIQ-mobile.apk
'@

    docker run --rm `
        -e "CIQ_KEYSTORE_PATH=/keys/conveyoriq-release.jks" `
        -e "CIQ_KEYSTORE_PASSWORD=$($Creds.storePassword)" `
        -e "CIQ_KEY_ALIAS=$($Creds.alias)" `
        -e "CIQ_KEY_PASSWORD=$($Creds.keyPassword)" `
        -v "${KeyDir}:/keys:ro" `
        -v "${RepoRoot}:/workspace" `
        -v "conveyoriq-gradle-cache:/root/.gradle" `
        ghcr.io/cirruslabs/android-sdk:35 `
        bash -lc $BuildCmd
    if ($LASTEXITCODE -ne 0) { throw "Gradle release APK build failed" }

    $MobilePkg = Get-Content (Join-Path $RepoRoot "mobile\package.json") -Raw | ConvertFrom-Json
    $Version = $MobilePkg.version
    $GradleText = Get-Content (Join-Path $RepoRoot "mobile\android\app\build.gradle") -Raw
    $VersionCode = 0
    if ($GradleText -match 'versionCode\s+(\d+)') {
        $VersionCode = [int]$Matches[1]
    }

    $OutputDir = Join-Path $RepoRoot "installers\output"
    $ApkDst = Join-Path $OutputDir "ConveyorIQ-mobile.apk"
    $ApkVersionedDst = Join-Path $OutputDir "ConveyorIQ-mobile-$Version.apk"
    Copy-Item -Force $ApkDst $ApkVersionedDst
    $ApkHash = (Get-FileHash -Algorithm SHA256 $ApkVersionedDst).Hash.ToLowerInvariant()
    $ApkSize = (Get-Item $ApkVersionedDst).Length

    $ExePath = Join-Path $OutputDir "ConveyorIQ Setup $Version.exe"
    $ExeName = $null
    $ExeHash = $null
    $ExeSize = 0
    if (Test-Path $ExePath) {
        $ExeName = (Get-Item $ExePath).Name
        $ExeHash = (Get-FileHash -Algorithm SHA256 $ExePath).Hash.ToLowerInvariant()
        $ExeSize = (Get-Item $ExePath).Length
    }

    $Manifest = [ordered]@{
        version = $Version
        version_code = $VersionCode
        released_at = (Get-Date).ToUniversalTime().ToString("o")
        release_notes = $ReleaseNotes
        apk_file = "ConveyorIQ-mobile-$Version.apk"
        apk_sha256 = $ApkHash
        apk_size_bytes = $ApkSize
        windows_file = $ExeName
        windows_sha256 = $ExeHash
        windows_size_bytes = $ExeSize
    }
    $ManifestPath = Join-Path $OutputDir "latest.json"
    $ManifestJson = $Manifest | ConvertTo-Json -Depth 4
    [System.IO.File]::WriteAllText($ManifestPath, $ManifestJson, [System.Text.UTF8Encoding]::new($false))

    Write-Host "Built release-signed APK: $ApkVersionedDst ($ApkSize bytes, sha256=$ApkHash)"
    Write-Host "Updated manifest: $ManifestPath"
}
finally {
    Remove-Item Env:\VITE_LAN_SERVER_URL -ErrorAction SilentlyContinue
    Pop-Location
}
