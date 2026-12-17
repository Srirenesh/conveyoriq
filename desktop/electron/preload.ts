import { contextBridge, ipcRenderer } from 'electron';

export interface ConveyorDesktopAPI {
  getAppInfo: () => Promise<{ version: string; platform: string; userDataPath: string }>;
  getConfig: () => Promise<{
    serverUrl: string;
    pythonPath: string;
    freecadPath: string;
    ollamaUrl?: string;
    ollamaModel?: string;
    companyName?: string;
    defaultCurrency?: string;
    measurementSystem?: 'metric' | 'imperial';
    confirmBeforeDelete?: boolean;
  }>;
  updateConfig: (partial: {
    serverUrl?: string;
    pythonPath?: string;
    freecadPath?: string;
    ollamaUrl?: string;
    ollamaModel?: string;
    companyName?: string;
    defaultCurrency?: string;
    measurementSystem?: 'metric' | 'imperial';
    confirmBeforeDelete?: boolean;
  }) => Promise<{
    serverUrl: string;
    pythonPath: string;
    freecadPath: string;
    ollamaUrl?: string;
    ollamaModel?: string;
    companyName?: string;
    defaultCurrency?: string;
    measurementSystem?: 'metric' | 'imperial';
    confirmBeforeDelete?: boolean;
  }>;
  saveSession: (session: { accessToken: string; refreshToken: string; username: string }) => Promise<void>;
  loadSession: () => Promise<{ accessToken: string; refreshToken: string; username: string } | null>;
  clearSession: () => Promise<void>;
  openFileDialog: (options?: { title?: string; filters?: { name: string; extensions: string[] }[] }) => Promise<string[]>;
  pingLocalWorker: () => Promise<{
    ok: boolean;
    service?: string;
    python_version?: string;
    platform?: string;
    freecad?: { available: boolean; executable: string | null };
    error?: string;
  }>;
  exportStepLocal: (
    scene: Record<string, unknown>,
    filenameHint?: string,
  ) => Promise<{
    ok: boolean;
    file_name?: string;
    base64_data?: string;
    size_bytes?: number;
    sha256?: string;
    engine?: string;
    error?: string;
  }>;
  listDrafts: () => Promise<Array<{ id: string; entityType: string; title: string; payload: Record<string, unknown>; updatedAt: string }>>;
  saveDraft: (draft: { id: string; entityType: string; title: string; payload: Record<string, unknown> }) => Promise<{ id: string; entityType: string; title: string; payload: Record<string, unknown>; updatedAt: string }>;
  deleteDraft: (draftId: string) => Promise<void>;
}

const api: ConveyorDesktopAPI = {
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  getConfig: () => ipcRenderer.invoke('config:get'),
  updateConfig: (partial) => ipcRenderer.invoke('config:update', partial),
  saveSession: (session) => ipcRenderer.invoke('auth:save-session', session),
  loadSession: () => ipcRenderer.invoke('auth:load-session'),
  clearSession: () => ipcRenderer.invoke('auth:clear-session'),
  openFileDialog: (options) => ipcRenderer.invoke('dialog:open-file', options),
  pingLocalWorker: () => ipcRenderer.invoke('worker:ping'),
  exportStepLocal: (scene, filenameHint) =>
    ipcRenderer.invoke('worker:export-step', { scene, filenameHint }),
  listDrafts: () => ipcRenderer.invoke('drafts:list'),
  saveDraft: (draft) => ipcRenderer.invoke('drafts:save', draft),
  deleteDraft: (draftId) => ipcRenderer.invoke('drafts:delete', draftId),
};

contextBridge.exposeInMainWorld('conveyorAPI', api);
