import { isCapacitorNative } from '@/services/platformStorage';

export interface UpdateArtifactInfo {
  available: boolean;
  filename: string | null;
  size_bytes: number;
  sha256: string | null;
  download_path: string;
}

export interface LatestUpdateInfo {
  version: string;
  version_code: number;
  released_at?: string | null;
  release_notes: string[];
  android: UpdateArtifactInfo;
  windows: UpdateArtifactInfo;
}

export interface UpdateProgressEvent {
  stage: 'downloading' | 'verifying' | 'installing';
  percent: number;
  receivedBytes: number;
  totalBytes: number;
}

export interface UpdateCheckResult {
  installedVersion: string;
  latest: LatestUpdateInfo;
  updateAvailable: boolean;
  platform: 'android' | 'windows' | 'web';
  artifact: UpdateArtifactInfo;
}

interface NativeAppUpdaterPlugin {
  getAppVersion: () => Promise<{ versionName: string; versionCode: number; packageName: string }>;
  openUpdateUrl: (options: {
    url: string;
    expectedOrigin?: string;
  }) => Promise<{ status: string; message: string }>;
}

function getNativeUpdater(): NativeAppUpdaterPlugin | null {
  if (!isCapacitorNative() || typeof window === 'undefined') return null;
  const cap = (
    window as unknown as {
      Capacitor?: { Plugins?: { AppUpdater?: NativeAppUpdaterPlugin } };
    }
  ).Capacitor;
  return cap?.Plugins?.AppUpdater ?? null;
}

export function parseSemver(version: string): [number, number, number] {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(version || '');
  if (!match) return [0, 0, 0];
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const a = parseSemver(candidate);
  const b = parseSemver(current);
  for (let i = 0; i < 3; i += 1) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

export async function getInstalledVersion(): Promise<string> {
  const native = getNativeUpdater();
  if (native) {
    try {
      const info = await native.getAppVersion();
      if (info?.versionName) return info.versionName;
    } catch {
      // fall through to bundled constant
    }
  }
  if (window.conveyorAPI) {
    try {
      const info = await window.conveyorAPI.getAppInfo();
      if (info?.version) return info.version;
    } catch {
      // fall through to bundled constant
    }
  }
  return typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.3.2';
}

export async function checkForAppUpdate(serverUrl: string): Promise<UpdateCheckResult> {
  const base = serverUrl.replace(/\/+$/, '');
  const [installedVersion, response] = await Promise.all([
    getInstalledVersion(),
    fetch(`${base}/api/v1/updates/latest`, { cache: 'no-store' }),
  ]);

  if (!response.ok) {
    throw new Error(`Update server responded with HTTP ${response.status}`);
  }

  const latest = (await response.json()) as LatestUpdateInfo;
  const isAndroid = isCapacitorNative() || /android/i.test(navigator.userAgent);
  const platform: UpdateCheckResult['platform'] = isAndroid
    ? 'android'
    : window.conveyorAPI
      ? 'windows'
      : 'web';
  const artifact = platform === 'windows' ? latest.windows : latest.android;
  const safePath =
    typeof artifact.download_path === 'string' &&
    artifact.download_path.startsWith('/api/v1/updates/') &&
    !artifact.download_path.includes('..');
  const updateAvailable =
    artifact.available && safePath && isNewerVersion(latest.version, installedVersion);

  return {
    installedVersion,
    latest,
    updateAvailable,
    platform,
    artifact,
  };
}

export async function installAppUpdate(
  serverUrl: string,
  check: UpdateCheckResult,
  _onProgress?: (event: UpdateProgressEvent) => void,
): Promise<{ status: string; message: string }> {
  if (
    !check.artifact.download_path.startsWith('/api/v1/updates/') ||
    check.artifact.download_path.includes('..')
  ) {
    throw new Error('Blocked untrusted update download path.');
  }

  const baseUrl = new URL(serverUrl.trim());
  if (baseUrl.protocol !== 'http:' && baseUrl.protocol !== 'https:') {
    throw new Error('Invalid server protocol for update download.');
  }
  const downloadUrl = new URL(check.artifact.download_path, baseUrl.origin).toString();

  const native = getNativeUpdater();
  if (native && check.platform === 'android') {
    return native.openUpdateUrl({
      url: downloadUrl,
      expectedOrigin: baseUrl.origin,
    });
  }

  // Browser / desktop: trigger direct download from verified same-origin server URL
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = check.artifact.filename || 'ConveyorIQ-update';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  link.remove();

  return {
    status: 'download_started',
    message: `Downloading ${check.artifact.filename || 'update installer'} from verified server.`,
  };
}
