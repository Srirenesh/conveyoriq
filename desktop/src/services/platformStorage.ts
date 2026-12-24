import type { UserSummary } from '@conveyoriq/shared';

export interface PlatformConfig {
  serverUrl: string;
  pythonPath: string;
  freecadPath: string;
  ollamaUrl: string;
  ollamaModel: string;
  companyName: string;
  defaultCurrency: string;
  measurementSystem: 'metric' | 'imperial';
  confirmBeforeDelete: boolean;
}

export interface PlatformSession {
  accessToken: string;
  refreshToken: string;
  username: string;
  user?: UserSummary;
}

const CONFIG_STORAGE_KEY = 'conveyoriq.config.v1';
const SESSION_STORAGE_KEY = 'conveyoriq.session.v1';
const SESSION_USER_CACHE_KEY = 'conveyoriq.session_user.v1';

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) return true;
  return window.location.protocol === 'capacitor:';
}

export function getConfiguredLanServerUrl(): string | null {
  const raw = import.meta.env.VITE_LAN_SERVER_URL?.trim();
  return raw ? raw.replace(/\/+$/, '') : null;
}

export function inferDefaultServerUrl(): string {
  const lanUrl = getConfiguredLanServerUrl();
  if (isCapacitorNative() && lanUrl) {
    return lanUrl;
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host && host !== 'localhost' && host !== '127.0.0.1' && window.location.protocol.startsWith('http')) {
      return `http://${host}:8000`;
    }
    if (/android/i.test(navigator.userAgent) && lanUrl) {
      return lanUrl;
    }
  }
  return 'http://localhost:8000';
}

export async function loadPlatformConfig(): Promise<Partial<PlatformConfig>> {
  if (window.conveyorAPI) {
    return window.conveyorAPI.getConfig();
  }
  const fallbackUrl = inferDefaultServerUrl();
  try {
    const raw = window.localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) {
      return { serverUrl: fallbackUrl };
    }
    const parsed = JSON.parse(raw) as Partial<PlatformConfig>;
    // Inside Android APK, localhost points to the phone itself; auto-upgrade old default to PC LAN URL
    if (
      isCapacitorNative() &&
      fallbackUrl !== 'http://localhost:8000' &&
      (!parsed.serverUrl || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/i.test(parsed.serverUrl))
    ) {
      parsed.serverUrl = fallbackUrl;
    }
    return parsed;
  } catch {
    return { serverUrl: fallbackUrl };
  }
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  const parsed = new URL(withScheme);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Server URL must use http:// or https://.');
  }
  return parsed.toString().replace(/\/+$/, '');
}

export async function savePlatformConfig(partial: Partial<PlatformConfig>): Promise<Partial<PlatformConfig>> {
  const cleaned: Partial<PlatformConfig> = { ...partial };
  if (cleaned.serverUrl !== undefined) {
    cleaned.serverUrl = normalizeServerUrl(cleaned.serverUrl);
  }
  if (window.conveyorAPI) {
    return window.conveyorAPI.updateConfig(cleaned);
  }
  try {
    const current = await loadPlatformConfig();
    const merged = { ...current, ...cleaned };
    window.localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(merged));
    return merged;
  } catch {
    return cleaned;
  }
}

export async function loadPlatformSession(): Promise<PlatformSession | null> {
  let cachedUser: UserSummary | undefined;
  try {
    const rawUser = window.localStorage.getItem(SESSION_USER_CACHE_KEY);
    if (rawUser) cachedUser = JSON.parse(rawUser) as UserSummary;
  } catch {
    cachedUser = undefined;
  }

  if (window.conveyorAPI) {
    const session = await window.conveyorAPI.loadSession();
    if (!session) return null;
    return { ...session, user: cachedUser };
  }
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PlatformSession>;
    if (!parsed.accessToken || !parsed.refreshToken) return null;
    return {
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken,
      username: parsed.username ?? '',
      user: parsed.user ?? cachedUser,
    };
  } catch {
    return null;
  }
}

export async function savePlatformSession(session: PlatformSession): Promise<void> {
  try {
    if (session.user) {
      window.localStorage.setItem(SESSION_USER_CACHE_KEY, JSON.stringify(session.user));
    }
  } catch {
    // ignore storage quota errors on restricted WebViews
  }
  if (window.conveyorAPI) {
    await window.conveyorAPI.saveSession({
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      username: session.username,
    });
    return;
  }
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore storage quota errors on restricted WebViews
  }
}

export async function clearPlatformSession(): Promise<void> {
  try {
    window.localStorage.removeItem(SESSION_USER_CACHE_KEY);
  } catch {
    // ignore storage errors
  }
  if (window.conveyorAPI) {
    await window.conveyorAPI.clearSession();
    return;
  }
  try {
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export interface OfflineDraftItem {
  id: string;
  entityType: string;
  title: string;
  payload: Record<string, unknown>;
  updatedAt: string;
}

const OFFLINE_DRAFTS_KEY = 'conveyoriq.offline_drafts.v1';

export async function listOfflineDrafts(): Promise<OfflineDraftItem[]> {
  if (window.conveyorAPI) {
    return window.conveyorAPI.listDrafts();
  }
  try {
    const raw = window.localStorage.getItem(OFFLINE_DRAFTS_KEY);
    return raw ? (JSON.parse(raw) as OfflineDraftItem[]) : [];
  } catch {
    return [];
  }
}

export async function saveOfflineDraft(draft: {
  id: string;
  entityType: string;
  title: string;
  payload: Record<string, unknown>;
}): Promise<OfflineDraftItem> {
  if (window.conveyorAPI) {
    return window.conveyorAPI.saveDraft(draft);
  }
  const entry: OfflineDraftItem = { ...draft, updatedAt: new Date().toISOString() };
  try {
    const existing = (await listOfflineDrafts()).filter((d) => d.id !== entry.id);
    const next = [entry, ...existing];
    window.localStorage.setItem(OFFLINE_DRAFTS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota error
  }
  return entry;
}

export async function deleteOfflineDraft(draftId: string): Promise<void> {
  if (window.conveyorAPI) {
    await window.conveyorAPI.deleteDraft(draftId);
    return;
  }
  try {
    const next = (await listOfflineDrafts()).filter((d) => d.id !== draftId);
    window.localStorage.setItem(OFFLINE_DRAFTS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage error
  }
}
