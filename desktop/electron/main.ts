import { app, BrowserWindow, dialog, ipcMain, session } from 'electron';
import path from 'node:path';

import { LocalStore, type DesktopConfig, type LocalDraft, type StoredSession } from './localStore';
import { runLocalWorkerCommand } from './pythonBridge';

let mainWindow: BrowserWindow | null = null;
let store: LocalStore;

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1180,
    minHeight: 740,
    backgroundColor: '#0F172A',
    title: 'ConveyorIQ',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (app.isPackaged) {
      if (!targetUrl.startsWith('file://')) {
        event.preventDefault();
      }
      return;
    }
    if (
      !targetUrl.startsWith('http://localhost:5173') &&
      !targetUrl.startsWith('http://127.0.0.1:5173') &&
      !targetUrl.startsWith('file://')
    ) {
      event.preventDefault();
    }
  });

  if (process.env.VITE_DEV_SERVER_URL || !app.isPackaged) {
    const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173';
    mainWindow.loadURL(devUrl).catch(() => {
      mainWindow?.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
    });
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('app:get-info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    userDataPath: app.getPath('userData'),
  }));

  ipcMain.handle('config:get', () => store.getConfig());
  ipcMain.handle('config:update', (_, partial: Partial<DesktopConfig>) => store.updateConfig(partial));

  ipcMain.handle('auth:save-session', (_, session: StoredSession) => {
    store.saveSession(session);
  });
  ipcMain.handle('auth:load-session', () => store.loadSession());
  ipcMain.handle('auth:clear-session', () => {
    store.clearSession();
  });

  ipcMain.handle(
    'dialog:open-file',
    async (_, options?: { title?: string; filters?: { name: string; extensions: string[] }[] }) => {
      if (!mainWindow) return [];
      const result = await dialog.showOpenDialog(mainWindow, {
        title: options?.title || 'Select Engineering File',
        properties: ['openFile'],
        filters: options?.filters || [
          { name: 'CAD & Documents', extensions: ['step', 'stp', 'dxf', 'stl', 'pdf', 'xlsx'] },
          { name: 'All Files', extensions: ['*'] },
        ],
      });
      return result.canceled ? [] : result.filePaths;
    },
  );

  ipcMain.handle('worker:ping', async () => {
    try {
      const cfg = store.getConfig();
      return await runLocalWorkerCommand(cfg.pythonPath, app.getAppPath(), {
        command: 'ping',
        freecad_path: cfg.freecadPath || undefined,
      });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(
    'worker:export-step',
    async (_, args: { scene: Record<string, unknown>; filenameHint?: string }) => {
      const cfg = store.getConfig();
      const os = await import('node:os');
      const fs = await import('node:fs');
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'conveyoriq-step-'));
      const fileName = (args.filenameHint || 'conveyor_assembly.step').replace(/[^a-zA-Z0-9._-]/g, '_');
      const outPath = path.join(tmpDir, fileName);
      try {
        const res = await runLocalWorkerCommand(cfg.pythonPath, app.getAppPath(), {
          command: 'export_step',
          freecad_path: cfg.freecadPath || undefined,
          scene: args.scene,
          output_path: outPath,
        });
        if (!res.ok || !fs.existsSync(outPath)) {
          return { ok: false, error: res.error || 'STEP generation failed.' };
        }
        const buf = fs.readFileSync(outPath);
        const resultMeta = (res as unknown as { result?: { sha256?: string; engine?: string } }).result;
        return {
          ok: true,
          file_name: fileName,
          base64_data: buf.toString('base64'),
          size_bytes: buf.length,
          sha256: resultMeta?.sha256,
          engine: resultMeta?.engine,
        };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    },
  );

  ipcMain.handle('drafts:list', () => store.listDrafts());
  ipcMain.handle('drafts:save', (_, draft: Omit<LocalDraft, 'updatedAt'>) =>
    store.saveDraft({ ...draft, updatedAt: new Date().toISOString() }),
  );
  ipcMain.handle('drafts:delete', (_, draftId: string) => {
    store.deleteDraft(draftId);
  });
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.setPermissionRequestHandler((_, __, callback) => {
    callback(false);
  });
  store = new LocalStore(app.getPath('userData'));
  registerIpcHandlers();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
