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
}

const CONFIG_STORAGE_KEY = 'conveyoriq.config.v1';
const SESSION_STORAGE_KEY = 'conveyoriq.session.v1';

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

export async function savePlatformConfig(partial: Partial<PlatformConfig>): Promise<Partial<PlatformConfig>> {
  const cleaned: Partial<PlatformConfig> = { ...partial };
  if (cleaned.serverUrl !== undefined) {
    const parsed = new URL(cleaned.serverUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Server URL must use http:// or https://.');
    }
    cleaned.serverUrl = parsed.toString().replace(/\/+$/, '');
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
  if (window.conveyorAPI) {
    return window.conveyorAPI.loadSession();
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
    };
  } catch {
    return null;
  }
}

export async function savePlatformSession(session: PlatformSession): Promise<void> {
  if (window.conveyorAPI) {
    await window.conveyorAPI.saveSession(session);
    return;
  }
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore storage quota errors on restricted WebViews
  }
}

export async function clearPlatformSession(): Promise<void> {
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
