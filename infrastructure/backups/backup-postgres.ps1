param(
    [string]$ContainerName = "conveyoriq-postgres",
    [string]$DatabaseName = "conveyoriq",
    [string]$DatabaseUser = "conveyoriq",
    [string]$BackupDir = "$PSScriptRoot\archives"
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$backupFile = Join-Path $BackupDir "conveyoriq_${timestamp}.sql"

Write-Host "Creating PostgreSQL backup at $backupFile ..."
docker exec $ContainerName pg_dump -U $DatabaseUser -d $DatabaseName --clean --if-exists > $backupFile

if (-not (Test-Path $backupFile) -or ((Get-Item $backupFile).Length -eq 0)) {
    throw "Backup verification failed: output file is missing or empty."
}

$hash = (Get-FileHash -Path $backupFile -Algorithm SHA256).Hash
"$hash  $(Split-Path -Leaf $backupFile)" | Out-File -FilePath "$backupFile.sha256" -Encoding ascii
Write-Host "Backup verified (SHA-256: $hash)"
