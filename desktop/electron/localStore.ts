import { safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

export interface DesktopConfig {
  serverUrl: string;
  pythonPath: string;
  freecadPath: string;
  ollamaUrl?: string;
  ollamaModel?: string;
  companyName?: string;
  defaultCurrency?: string;
  measurementSystem?: 'metric' | 'imperial';
  confirmBeforeDelete?: boolean;
}

export interface StoredSession {
  accessToken: string;
  refreshToken: string;
  username: string;
}

export interface LocalDraft {
  id: string;
  entityType: string;
  title: string;
  payload: Record<string, unknown>;
  updatedAt: string;
}

const DEFAULT_CONFIG: DesktopConfig = {
  serverUrl: 'http://localhost:8000',
  pythonPath: 'python',
  freecadPath: '',
  ollamaUrl: '',
  ollamaModel: 'qwen3.5:2b',
  companyName: 'ConveyorIQ Engineering',
  defaultCurrency: 'INR',
  measurementSystem: 'metric',
  confirmBeforeDelete: true,
};

export class LocalStore {
  private readonly baseDir: string;
  private readonly configPath: string;
  private readonly sessionPath: string;
  private readonly draftsDir: string;

  constructor(userDataDir: string) {
    this.baseDir = userDataDir;
    this.configPath = path.join(this.baseDir, 'config.json');
    this.sessionPath = path.join(this.baseDir, 'session.bin');
    this.draftsDir = path.join(this.baseDir, 'drafts');
    fs.mkdirSync(this.baseDir, { recursive: true });
    fs.mkdirSync(this.draftsDir, { recursive: true });
  }

  getConfig(): DesktopConfig {
    if (!fs.existsSync(this.configPath)) {
      return { ...DEFAULT_CONFIG };
    }
    try {
      const raw = JSON.parse(fs.readFileSync(this.configPath, 'utf-8')) as Partial<DesktopConfig>;
      return { ...DEFAULT_CONFIG, ...raw };
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  }

  updateConfig(partial: Partial<DesktopConfig>): DesktopConfig {
    const cleanedPartial: Partial<DesktopConfig> = { ...partial };
    if (cleanedPartial.serverUrl !== undefined) {
      let parsed: URL;
      try {
        parsed = new URL(cleanedPartial.serverUrl.trim());
      } catch {
        throw new Error('Invalid central server URL.');
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Central server URL must use http:// or https://.');
      }
      cleanedPartial.serverUrl = parsed.toString().replace(/\/+$/, '');
    }
    const next = { ...this.getConfig(), ...cleanedPartial };
    fs.writeFileSync(this.configPath, JSON.stringify(next, null, 2), { encoding: 'utf-8', mode: 0o600 });
    return next;
  }

  saveSession(session: StoredSession): void {
    const serialized = JSON.stringify(session);
    if (safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(serialized);
      fs.writeFileSync(this.sessionPath, encrypted, { mode: 0o600 });
      return;
    }
    fs.writeFileSync(this.sessionPath, Buffer.from(serialized, 'utf-8'), { mode: 0o600 });
  }

  loadSession(): StoredSession | null {
    if (!fs.existsSync(this.sessionPath)) {
      return null;
    }
    try {
      const rawBuffer = fs.readFileSync(this.sessionPath);
      const text = safeStorage.isEncryptionAvailable()
        ? safeStorage.decryptString(rawBuffer)
        : rawBuffer.toString('utf-8');
      return JSON.parse(text) as StoredSession;
    } catch {
      return null;
    }
  }

  clearSession(): void {
    if (fs.existsSync(this.sessionPath)) {
      fs.unlinkSync(this.sessionPath);
    }
  }

  listDrafts(): LocalDraft[] {
    const files = fs.readdirSync(this.draftsDir).filter((f) => f.endsWith('.json'));
    const drafts: LocalDraft[] = [];
    for (const file of files) {
      try {
        const parsed = JSON.parse(
          fs.readFileSync(path.join(this.draftsDir, file), 'utf-8'),
        ) as LocalDraft;
        drafts.push(parsed);
      } catch {
        // Ignore corrupted draft files rather than crashing startup
      }
    }
    return drafts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  saveDraft(draft: LocalDraft): LocalDraft {
    const safeId = draft.id.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) {
      throw new Error('Invalid draft id');
    }
    const target = path.join(this.draftsDir, `${safeId}.json`);
    const record: LocalDraft = { ...draft, id: safeId, updatedAt: new Date().toISOString() };
    fs.writeFileSync(target, JSON.stringify(record, null, 2), 'utf-8');
    return record;
  }

  deleteDraft(draftId: string): void {
    const safeId = draftId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) return;
    const target = path.join(this.draftsDir, `${safeId}.json`);
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  }
}
