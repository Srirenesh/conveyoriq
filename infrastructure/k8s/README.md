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
3. Apply the full stack (Postgres, Redis, Migration Job, 3 API replicas, PodDisruptionBudget, HPA 3–15 pods, Ingress):
   ```bash
   kubectl apply -k infrastructure/k8s
   ```
4. Mount a shared `ReadWriteMany` PVC (e.g., EFS/Azure Files) or object storage (S3/GCS) for `/data/storage` and `/releases` when scaling beyond a single node.
5. For `maxReplicas: 15` (30 worker processes), put **PgBouncer** in front of PostgreSQL so total client connections stay well below `max_connections`.
