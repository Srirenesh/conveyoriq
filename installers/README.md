# ConveyorIQ Windows Installers

Run from the repository root to package the Windows NSIS `.exe` installer into `installers/output/`:

```powershell
pnpm --filter @conveyoriq/desktop pack:win
```

The installer bundles the hardened Electron desktop app, React frontend, local Python engineering worker scripts (`backend/engineering/`), and parametric FreeCAD worker (`cad-worker/`).
