# ConveyorIQ Installation, Administration & Recovery Manual

## 1. Central Server Deployment (Private LAN)

1. Copy [infrastructure/docker/.env.example](file:///C:/Users/RENie/OneDrive/Desktop/conveyor%20IQ/infrastructure/docker/.env.example) to `infrastructure/docker/.env` and set strong `POSTGRES_PASSWORD`, `JWT_SECRET_KEY` (32+ characters recommended), and `BOOTSTRAP_ADMIN_PASSWORD`.
2. Start PostgreSQL, Redis, and FastAPI from `infrastructure/docker/`:
   ```powershell
   docker compose up -d --build
   ```
   *(If Docker BuildKit encounters local TLS proxy issues, build with `$env:DOCKER_BUILDKIT='0'; $env:COMPOSE_DOCKER_CLI_BUILD='0'`.)*
3. Verify server health: `http://localhost:8000/api/v1/health`.

## 2. Local AI (`qwen3.5:2b` via Ollama) & FreeCAD 26.3

- **Ollama**: Ensure Ollama is running (`ollama serve`) with `qwen3.5:2b` pulled (`ollama pull qwen3.5:2b`). Inside Docker, `conveyoriq-api` connects via `http://host.docker.internal:11434`.
- **FreeCAD**: Install FreeCAD (`winget install --id FreeCAD.FreeCAD --exact`). ConveyorIQ auto-detects `freecadcmd.exe` in `%LOCALAPPDATA%\Programs\FreeCAD*\bin\` and `C:\Program Files\FreeCAD*\bin\` for verified `.step` export.

## 3. Desktop Client (Development & Windows NSIS Installer)

```powershell
pnpm install
pnpm run desktop:typecheck
pnpm run desktop:build
pnpm run desktop:dev
```

To build a distributable Windows `.exe` installer into `installers/output/`:
```powershell
pnpm --filter @conveyoriq/desktop pack:win
```

## 4. Database Backup & Recovery

- **Backup**: Run `infrastructure/backups/backup-postgres.ps1` (creates a timestamped `.sql` dump + `.sha256` checksum under `infrastructure/backups/archives/`).
- **Restore**: Run `infrastructure/backups/restore-postgres.ps1 -BackupFile <path-to-dump.sql>` (verifies SHA-256 before restoring).
