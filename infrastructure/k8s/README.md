# ConveyorIQ Load Balancing & Kubernetes Deployment

## Why One Load-Balanced URL (Not Different Ports Per User)?
Giving each user a separate port breaks firewalls, HTTPS certificates, mobile `network_security_config`, and wastes server resources. Instead, **every desktop and mobile user connects to ONE stable address** (e.g., `http://192.168.1.7:8000` on LAN or `https://api.yourcompany.com` in production), and a load balancer distributes traffic automatically across multiple stateless FastAPI replicas sharing PostgreSQL and Redis.

## Option A — Multi-Replica Docker Compose (Office LAN / Single Host)
Included in [infrastructure/docker/docker-compose.yml](../docker/docker-compose.yml):
- **`lb` (Nginx 1.27)** on port `8000` with dynamic DNS discovery (`127.0.0.11`), automatic failover, WebSocket upgrades, and `60m` upload limit for STEP CAD files.
- **`api`** scaled to **3 replicas × 2 uvicorn workers = 6 concurrent workers** with tuned SQLAlchemy connection pooling and pooled Redis rate limiting.
- **`migrate`** one-shot job running Alembic migrations & seeding once before replicas start (prevents multi-replica startup races).

Start or scale:
```powershell
powershell -ExecutionPolicy Bypass -File "infrastructure\docker\start-server.ps1" -Build -Replicas 3
```
Scale even higher on demand:
```powershell
docker compose -f infrastructure/docker/docker-compose.yml up -d --scale api=5
```

## Option B — Production Kubernetes (24/7 Cloud / Multi-Node HA)
Use Kubernetes when serving many concurrent employees and customers over the internet (AKS, EKS, GKE, or k3s) so the app stays online 24/7 with HTTPS and autoscaling:
1. Build and push the backend image to your container registry and update `image:` in `migration-job.yaml` and `api-deployment.yaml`.
2. Copy `secret.example.yaml` to a private file outside git (or manage via External Secrets / Vault), replace placeholders, and apply it:
   ```bash
   kubectl apply -f namespace.yaml
   kubectl apply -f /path/outside-git/conveyoriq-secrets.yaml
   ```
3. **One-command HTTPS deployment (installs `ingress-nginx` + `cert-manager` Let's Encrypt TLS + generates secrets):**
   ```powershell
   powershell -ExecutionPolicy Bypass -File "infrastructure\k8s\deploy-https.ps1" `
     -Domain "api.yourcompany.com" `
     -Email "ops@yourcompany.com" `
     -Image "ghcr.io/srirenesh/conveyoriq-api:0.3.2"
   ```
   Or apply manually after updating `cluster-issuer.yaml`, `ingress.yaml`, `configmap.yaml`, `api-deployment.yaml`, and `migration-job.yaml`:
   ```bash
   kubectl apply -k infrastructure/k8s
   ```
4. Mount a shared `ReadWriteMany` PVC (e.g., EFS/Azure Files) or object storage (S3/GCS) for `/data/storage` and `/releases` when scaling beyond a single node.
5. For `maxReplicas: 15` (30 worker processes), put **PgBouncer** in front of PostgreSQL so total client connections stay well below `max_connections`.

## Option C — Instant Trusted HTTPS Over Existing Office Server (No Cluster Needed)
To get a **publicly trusted HTTPS certificate with zero browser/Android warnings** on your office server (`localhost:8000`):
- **Cloudflare Tunnel (`cloudflared`)**: `cloudflared tunnel --url http://localhost:8000` (or bind a named tunnel to your domain).
- **Tailscale Serve/Funnel**: Expose `http://localhost:8000` over automatic HTTPS with zero router port-forwarding.

## Local LAN HTTPS (Nginx Port `8443`)
`infrastructure/docker/start-server.ps1` automatically creates an RSA-2048 TLS certificate (SAN: `localhost`, `127.0.0.1`, LAN IP) outside git at `%USERPROFILE%\.conveyoriq-keys\tls\` and enables **TLS 1.2/1.3 + HSTS** on `https://<LAN-IP>:8443` while keeping `http://<LAN-IP>:8000` for backward compatibility. Note that self-signed certificates require trusting the local CA on client devices; for warning-free Android/customer HTTPS, use Option B (Let's Encrypt) or Option C (Cloudflare Tunnel / Tailscale).
