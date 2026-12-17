param(
    [Parameter(Mandatory = $true)]
    [string]$BackupFile,
    [string]$ContainerName = "conveyoriq-postgres",
    [string]$DatabaseName = "conveyoriq",
    [string]$DatabaseUser = "conveyoriq"
)

$ErrorActionPreference = "Stop"
if (-not (Test-Path $BackupFile)) {
    throw "Backup file not found: $BackupFile"
}

$shaFile = "$BackupFile.sha256"
if (Test-Path $shaFile) {
    $expected = (Get-Content $shaFile -Raw).Split(" ")[0].Trim()
    $actual = (Get-FileHash -Path $BackupFile -Algorithm SHA256).Hash
    if ($expected -ne $actual) {
        throw "Checksum mismatch! Expected $expected, got $actual"
    }
    Write-Host "Checksum verified."
}

Write-Host "Restoring $BackupFile into $DatabaseName ..."
Get-Content $BackupFile -Raw | docker exec -i $ContainerName psql -U $DatabaseUser -d $DatabaseName
Write-Host "Restore complete."
