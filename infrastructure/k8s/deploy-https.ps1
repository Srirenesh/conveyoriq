param(
    [Parameter(Mandatory = $true)]
    [string]$Domain,

    [Parameter(Mandatory = $true)]
    [string]$Email,

    [Parameter(Mandatory = $true)]
    [string]$Image,

    [string]$CorsOrigins = '["https://app.conveyoriq.example.com","app://conveyoriq","null"]'
)

$ErrorActionPreference = 'Stop'
$K8sDir = $PSScriptRoot

# 1. Verify active Kubernetes cluster connection
kubectl cluster-info *> $null
if ($LASTEXITCODE -ne 0) {
    throw "No active Kubernetes cluster context. Configure kubectl (AKS/EKS/GKE/k3s) first."
}

Write-Host "Deploying ConveyorIQ HTTPS stack to domain: https://$Domain"

# 2. Ensure ingress-nginx and cert-manager are installed
$hasIngress = kubectl get namespace ingress-nginx --ignore-not-found -o name
if (-not $hasIngress) {
    Write-Host "Installing ingress-nginx controller..."
    kubectl apply -f https://raw.githubusercontent.com/kubernetes/ingress-nginx/controller-v1.12.0/deploy/static/provider/cloud/deploy.yaml
    if ($LASTEXITCODE -ne 0) { throw "Failed to install ingress-nginx" }
    kubectl wait --namespace ingress-nginx --for=condition=ready pod --selector=app.kubernetes.io/component=controller --timeout=180s
}

$hasCertMgr = kubectl get namespace cert-manager --ignore-not-found -o name
if (-not $hasCertMgr) {
    Write-Host "Installing cert-manager for automatic Let's Encrypt HTTPS..."
    kubectl apply -f https://github.com/cert-manager/cert-manager/releases/download/v1.16.3/cert-manager.yaml
    if ($LASTEXITCODE -ne 0) { throw "Failed to install cert-manager" }
    kubectl wait --namespace cert-manager --for=condition=available deployment --all --timeout=180s
}

# 3. Create namespace & generate cluster secrets if missing (never printed or committed)
kubectl apply -f (Join-Path $K8sDir "namespace.yaml")
$existingSecret = kubectl -n conveyoriq get secret conveyoriq-secrets --ignore-not-found -o name
if (-not $existingSecret) {
    Write-Host "Generating strong random secrets in conveyoriq namespace..."
    function New-RandomSecret([int]$Bytes = 32) {
        $buf = New-Object byte[] $Bytes
        [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buf)
        return [Convert]::ToBase64String($buf).Replace('/', 'A').Replace('+', 'B').Replace('=', '')
    }
    $pgPass = New-RandomSecret 24
    $jwtSecret = New-RandomSecret 36
    $adminPass = "Ciq!" + (New-RandomSecret 12)
    $dbUrl = "postgresql+psycopg://conveyoriq:${pgPass}@postgres:5432/conveyoriq"

    kubectl -n conveyoriq create secret generic conveyoriq-secrets `
        --from-literal="POSTGRES_DB=conveyoriq" `
        --from-literal="POSTGRES_USER=conveyoriq" `
        --from-literal="POSTGRES_PASSWORD=$pgPass" `
        --from-literal="DATABASE_URL=$dbUrl" `
        --from-literal="JWT_SECRET_KEY=$jwtSecret" `
        --from-literal="BOOTSTRAP_ADMIN_USERNAME=admin" `
        --from-literal="BOOTSTRAP_ADMIN_EMAIL=$Email" `
        --from-literal="BOOTSTRAP_ADMIN_PASSWORD=$adminPass"
    if ($LASTEXITCODE -ne 0) { throw "Failed to create conveyoriq-secrets" }
    Write-Host "Created Kubernetes secret 'conveyoriq-secrets' (retrieve admin password securely via kubectl)."
}

# 4. Render manifests with your domain, email, and container image into a temp folder
$TempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("ciq-k8s-" + [Guid]::NewGuid().ToString("N"))
Copy-Item -Recurse -Path $K8sDir -Destination $TempDir
try {
    foreach ($f in @("ingress.yaml", "cluster-issuer.yaml", "configmap.yaml", "api-deployment.yaml", "migration-job.yaml")) {
        $p = Join-Path $TempDir $f
        $txt = Get-Content $p -Raw
        $txt = $txt.Replace("api.conveyoriq.example.com", $Domain)
        $txt = $txt.Replace("admin@conveyoriq.example.com", $Email)
        $txt = $txt.Replace("conveyoriq-api:latest", $Image)
        $txt = $txt.Replace('["https://app.conveyoriq.example.com","app://conveyoriq","null"]', $CorsOrigins)
        [System.IO.File]::WriteAllText($p, $txt, [System.Text.UTF8Encoding]::new($false))
    }

    kubectl apply -k $TempDir
    if ($LASTEXITCODE -ne 0) { throw "kubectl apply -k failed" }

    kubectl -n conveyoriq wait --for=condition=complete job/conveyoriq-migrate --timeout=180s
    kubectl -n conveyoriq rollout status deployment/conveyoriq-api --timeout=180s

    Write-Host "Deployment applied. Point DNS A/AAAA record for $Domain to:"
    kubectl -n ingress-nginx get service ingress-nginx-controller -o wide
    Write-Host "Once DNS propagates, cert-manager will automatically issue the HTTPS certificate for https://$Domain"
}
finally {
    Remove-Item -Recurse -Force $TempDir -ErrorAction SilentlyContinue
}
