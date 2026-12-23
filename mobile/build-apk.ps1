param(
    [switch]$SkipWebBuild,
    [string]$LanIp,
    [string[]]$ReleaseNotes = @(
        "In-app update notification banner with live download progress and Update Now button.",
        "SHA-256 verified APK download and native Android package installer launch.",
        "Manual Check for Updates card in Settings for mobile and desktop."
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

Push-Location $RepoRoot
try {
    $env:VITE_LAN_SERVER_URL = "http://${LanIp}:8000"
    Write-Host "Building Android APK with default LAN server URL: $($env:VITE_LAN_SERVER_URL)"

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
./gradlew :app:assembleDebug --no-daemon
cp -f app/build/outputs/apk/debug/app-debug.apk /workspace/installers/output/ConveyorIQ-mobile.apk
'@

    docker run --rm `
        -v "${RepoRoot}:/workspace" `
        -v "conveyoriq-gradle-cache:/root/.gradle" `
        ghcr.io/cirruslabs/android-sdk:35 `
        bash -lc $BuildCmd
    if ($LASTEXITCODE -ne 0) { throw "Gradle APK build failed" }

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

    Write-Host "Built APK: $ApkVersionedDst ($ApkSize bytes, sha256=$ApkHash)"
    Write-Host "Updated manifest: $ManifestPath"
}
finally {
    Remove-Item Env:\VITE_LAN_SERVER_URL -ErrorAction SilentlyContinue
    Pop-Location
}
