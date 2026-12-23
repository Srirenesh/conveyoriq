import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownToLine,
  FolderOpen,
  RefreshCw,
  Save,
  Settings2,
  Terminal,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';

import { apiClient, ApiError } from '@/services/apiClient';
import {
  checkForAppUpdate,
  installAppUpdate,
  type UpdateCheckResult,
  type UpdateProgressEvent,
} from '@/services/appUpdater';
import {
  deleteOfflineDraft,
  listOfflineDrafts,
  loadPlatformConfig,
  savePlatformConfig,
} from '@/services/platformStorage';
import { useAppStore } from '@/stores/useAppStore';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';

export function SettingsPage() {
  const queryClient = useQueryClient();
  const { serverUrl, setServerUrl, connectionState, user } = useAppStore();

  // Basic Software Settings
  const [companyName, setCompanyName] = useState('ConveyorIQ Engineering');
  const [defaultCurrency, setDefaultCurrency] = useState('INR');
  const [measurementSystem, setMeasurementSystem] = useState<'metric' | 'imperial'>('metric');
  const [confirmBeforeDelete, setConfirmBeforeDelete] = useState(true);

  // Server, CAD & AI Engine Settings
  const [urlInput, setUrlInput] = useState(serverUrl);
  const [pythonPath, setPythonPath] = useState('python');
  const [freecadPath, setFreecadPath] = useState('');
  const [ollamaUrl, setOllamaUrl] = useState('');
  const [ollamaModel, setOllamaModel] = useState('qwen3.5:2b');

  const [showWorkerDetails, setShowWorkerDetails] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [updateCheck, setUpdateCheck] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressEvent | null>(null);
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);
  const [updateErr, setUpdateErr] = useState<string | null>(null);

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    setUpdateErr(null);
    setUpdateMsg(null);
    try {
      const result = await checkForAppUpdate(serverUrl);
      setUpdateCheck(result);
      if (!result.updateAvailable) {
        setUpdateMsg(`You are on the latest version (v${result.installedVersion}).`);
      }
    } catch (err) {
      setUpdateErr(err instanceof Error ? err.message : 'Unable to check for updates.');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateCheck) return;
    setInstallingUpdate(true);
    setUpdateErr(null);
    setUpdateMsg(null);
    setUpdateProgress({
      stage: 'downloading',
      percent: 0,
      receivedBytes: 0,
      totalBytes: updateCheck.artifact.size_bytes,
    });
    try {
      const res = await installAppUpdate(serverUrl, updateCheck, (ev) => setUpdateProgress(ev));
      setUpdateMsg(res.message);
    } catch (err) {
      setUpdateErr(err instanceof Error ? err.message : 'Failed to install update.');
    } finally {
      setInstallingUpdate(false);
    }
  };

  const canViewAudit = user?.role === 'Administrator' || user?.role === 'Management';
  const canEditCentralSettings = user?.role === 'Administrator' || user?.role === 'Management';

  const appInfoQuery = useQuery({
    queryKey: ['app-info'],
    queryFn: async () => (window.conveyorAPI ? window.conveyorAPI.getAppInfo() : null),
  });

  const configQuery = useQuery({
    queryKey: ['desktop-config'],
    queryFn: () => loadPlatformConfig(),
  });

  const centralSettingsQuery = useQuery({
    queryKey: ['workspace-settings'],
    queryFn: () => apiClient.getWorkspaceSettings(),
  });

  const healthQuery = useQuery({
    queryKey: ['server-health'],
    queryFn: () => apiClient.health(),
  });

  const workerQuery = useQuery({
    queryKey: ['local-worker-ping'],
    queryFn: async () => (window.conveyorAPI ? window.conveyorAPI.pingLocalWorker() : null),
    enabled: showWorkerDetails,
  });

  const draftsQuery = useQuery({
    queryKey: ['workspace-drafts'],
    queryFn: async () => {
      const [remote, local] = await Promise.all([
        apiClient.listDrafts().catch(() => []),
        listOfflineDrafts(),
      ]);
      const seen = new Set(remote.map((d) => d.id));
      return [
        ...remote.map((d) => ({
          id: d.id,
          entityType: d.entity_type,
          title: d.title,
          updatedAt: d.updated_at,
          source: 'PostgreSQL' as const,
        })),
        ...local
          .filter((d) => !seen.has(d.id))
          .map((d) => ({
            id: d.id,
            entityType: d.entityType,
            title: d.title,
            updatedAt: d.updatedAt,
            source: 'Offline Cache' as const,
          })),
      ];
    },
  });

  const auditQuery = useQuery({
    queryKey: ['audit-logs'],
    queryFn: () => apiClient.listAuditLogs(25),
    enabled: canViewAudit,
  });

  useEffect(() => {
    const cfg = configQuery.data;
    if (cfg) {
      if (cfg.serverUrl) setUrlInput(cfg.serverUrl);
      if (cfg.pythonPath) setPythonPath(cfg.pythonPath);
      if (cfg.freecadPath !== undefined) setFreecadPath(cfg.freecadPath);
      setOllamaUrl(cfg.ollamaUrl || '');
      setOllamaModel(cfg.ollamaModel || 'qwen3.5:2b');
      if (cfg.companyName) setCompanyName(cfg.companyName);
      if (cfg.defaultCurrency) setDefaultCurrency(cfg.defaultCurrency);
      if (cfg.measurementSystem) setMeasurementSystem(cfg.measurementSystem);
      if (typeof cfg.confirmBeforeDelete === 'boolean') {
        setConfirmBeforeDelete(cfg.confirmBeforeDelete);
      }
    }
  }, [configQuery.data]);

  useEffect(() => {
    const remote = centralSettingsQuery.data;
    if (remote) {
      setCompanyName(remote.company_name);
      setDefaultCurrency(remote.default_currency);
      setMeasurementSystem(remote.measurement_system);
      setConfirmBeforeDelete(remote.confirm_before_delete);
      if (remote.default_ollama_model) setOllamaModel(remote.default_ollama_model);
    }
  }, [centralSettingsQuery.data]);

  const handleSave = async () => {
    setSaveError(null);
    setSavedNotice(null);
    const cleanedUrl = urlInput.trim().replace(/\/+$/, '');
    setServerUrl(cleanedUrl);
    await savePlatformConfig({
      serverUrl: cleanedUrl,
      pythonPath,
      freecadPath,
      ollamaUrl,
      ollamaModel,
      companyName: companyName.trim() || 'ConveyorIQ Engineering',
      defaultCurrency,
      measurementSystem,
      confirmBeforeDelete,
    });
    if (canEditCentralSettings) {
      try {
        await apiClient.updateWorkspaceSettings({
          company_name: companyName.trim() || 'ConveyorIQ Engineering',
          default_currency: defaultCurrency,
          measurement_system: measurementSystem,
          confirm_before_delete: confirmBeforeDelete,
          default_ollama_model: ollamaModel.trim() || 'qwen3.5:2b',
        });
        await queryClient.invalidateQueries({ queryKey: ['workspace-settings'] });
        setSavedNotice('Settings saved to PostgreSQL & workstation.');
      } catch (err) {
        setSaveError(
          err instanceof ApiError
            ? `Saved locally, but database sync failed: ${err.message}`
            : 'Saved locally, but central database sync failed.',
        );
      }
    } else {
      setSavedNotice('Workstation settings saved.');
    }
    await queryClient.invalidateQueries({ queryKey: ['desktop-config'] });
  };

  const handleBrowseFreeCAD = async () => {
    const files = await window.conveyorAPI?.openFileDialog({
      title: 'Locate freecadcmd.exe',
      filters: [{ name: 'Executable', extensions: ['exe'] }],
    });
    if (files && files.length > 0) {
      setFreecadPath(files[0]);
    }
  };

  const handleTestWorker = async () => {
    setShowWorkerDetails(true);
    await workerQuery.refetch();
  };

  const handleDeleteDraft = async (id: string) => {
    await Promise.all([
      apiClient.deleteDraft(id).catch(() => undefined),
      deleteOfflineDraft(id),
    ]);
    queryClient.invalidateQueries({ queryKey: ['workspace-drafts'] });
  };

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      <div className="space-y-4 xl:col-span-6">
        <Card className="p-4 text-xs">
          <div className="mb-3 flex items-center justify-between border-b border-steel-200 pb-2">
            <div className="flex items-center gap-2">
              <Settings2 className="h-4 w-4 text-accent-600" />
              <h1 className="text-sm font-semibold text-steel-900">General Software Settings</h1>
            </div>
            <span className="font-mono text-[11px] text-steel-500">
              v{appInfoQuery.data?.version ?? '0.3.0'} ({appInfoQuery.data?.platform ?? 'win32'})
            </span>
          </div>

          <div className="space-y-3">
            <div>
              <label className="mb-1 block font-medium text-steel-700">
                Company / Engineering Department Name
              </label>
              <Input value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-steel-700">Default Currency</label>
                <select
                  value={defaultCurrency}
                  onChange={(e) => setDefaultCurrency(e.target.value)}
                  className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-xs text-steel-900"
                >
                  <option value="INR">INR (Indian Rupee)</option>
                  <option value="USD">USD (US Dollar)</option>
                  <option value="EUR">EUR (Euro)</option>
                  <option value="GBP">GBP (British Pound)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium text-steel-700">Engineering Units</label>
                <select
                  value={measurementSystem}
                  onChange={(e) => setMeasurementSystem(e.target.value as 'metric' | 'imperial')}
                  className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-xs text-steel-900"
                >
                  <option value="metric">Metric (mm, kg, m/min)</option>
                  <option value="imperial">Imperial (in, lb, ft/min)</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 rounded border border-steel-200 bg-steel-50 px-2.5 py-2 text-xs text-steel-800">
              <input
                type="checkbox"
                checked={confirmBeforeDelete}
                onChange={(e) => setConfirmBeforeDelete(e.target.checked)}
              />
              Ask confirmation before deleting records
            </label>

            <div className="rounded border border-steel-200 bg-steel-50 p-2.5">
              <div className="text-[11px] font-medium text-steel-700">Signed-In Workstation Profile</div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-steel-800">
                <span className="font-semibold">{user?.full_name}</span>
                <Badge tone="blue">{user?.role ?? 'User'}</Badge>
                {user?.specialization && <span className="text-[11px] text-steel-600">{user.specialization}</span>}
              </div>
              {appInfoQuery.data?.userDataPath && (
                <div className="mt-1 truncate font-mono text-[10px] text-steel-500">
                  Data folder: {appInfoQuery.data.userDataPath}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Button type="button" onClick={handleSave}>
                <Save className="h-3.5 w-3.5" />
                Save Software Settings
              </Button>
              {savedNotice && <span className="text-xs text-emerald-700">{savedNotice}</span>}
              {saveError && <span className="text-xs text-red-600">{saveError}</span>}
            </div>
          </div>
        </Card>

        <Card className="p-4 text-xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-steel-200 pb-2">
            <h2 className="text-sm font-semibold text-steel-900">
              Server Connection, CAD & AI Engine Settings
            </h2>
            <div className="flex items-center gap-1.5">
              <Badge tone={connectionState === 'online' ? 'green' : connectionState === 'offline' ? 'red' : 'amber'}>
                <span className="inline-flex items-center gap-1">
                  {connectionState === 'online' ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
                  {connectionState === 'online'
                    ? 'LAN Connected'
                    : connectionState === 'offline'
                      ? 'Offline Draft Mode'
                      : 'Connecting'}
                </span>
              </Badge>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => healthQuery.refetch()}
                title="Check server connection"
              >
                <RefreshCw className="h-3 w-3" />
              </Button>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="mb-1 block font-medium text-steel-700">
                Central Server URL (Private LAN)
              </label>
              <Input value={urlInput} onChange={(e) => setUrlInput(e.target.value)} />
              {healthQuery.data && (
                <p className="mt-1 text-[11px] text-steel-500">
                  Database: {healthQuery.data.database} • Cache: {healthQuery.data.redis}
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block font-medium text-steel-700">
                Local Python Executable
              </label>
              <Input value={pythonPath} onChange={(e) => setPythonPath(e.target.value)} />
            </div>

            <div>
              <label className="mb-1 block font-medium text-steel-700">
                FreeCAD CLI Path (freecadcmd.exe)
              </label>
              <div className="flex gap-2">
                <Input
                  value={freecadPath}
                  onChange={(e) => setFreecadPath(e.target.value)}
                  placeholder="Auto-detected or browse to freecadcmd.exe"
                />
                <Button type="button" variant="outline" onClick={handleBrowseFreeCAD}>
                  <FolderOpen className="h-3.5 w-3.5" />
                  Browse
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-steel-700">
                  Ollama URL (Optional override)
                </label>
                <Input
                  value={ollamaUrl}
                  onChange={(e) => setOllamaUrl(e.target.value)}
                  placeholder="http://host.docker.internal:11434"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-steel-700">
                  Local Ollama Model
                </label>
                <Input
                  value={ollamaModel}
                  onChange={(e) => setOllamaModel(e.target.value)}
                  placeholder="qwen3.5:2b"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="button" onClick={handleSave}>
                <Save className="h-3.5 w-3.5" />
                Save All Settings
              </Button>
              <Button type="button" variant="outline" onClick={handleTestWorker}>
                <Terminal className="h-3.5 w-3.5" />
                Test Local Python & FreeCAD Worker
              </Button>
            </div>

            {savedNotice && <p className="text-xs text-emerald-700">{savedNotice}</p>}
            {showWorkerDetails && workerQuery.data && (
              <pre className="overflow-x-auto rounded border border-steel-200 bg-navy-950 p-3 font-mono text-[11px] text-steel-100">
                {JSON.stringify(workerQuery.data, null, 2)}
              </pre>
            )}
          </div>
        </Card>
      </div>

      <div className="space-y-4 xl:col-span-6">
        <Card className="p-4 text-xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-steel-200 pb-2">
            <h2 className="text-sm font-semibold text-steel-900">App Updates</h2>
            <Badge tone={updateCheck?.updateAvailable ? 'green' : 'blue'}>
              Installed: v{updateCheck?.installedVersion ?? (appInfoQuery.data?.version ?? __APP_VERSION__)}
            </Badge>
          </div>
          <p className="text-steel-600">
            Check your central server for newer ConveyorIQ mobile APK or desktop updates and install them directly.
          </p>
          {updateCheck && (
            <div className="mt-2.5 rounded border border-steel-200 bg-steel-50 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-steel-900">
                  Latest Server Version: v{updateCheck.latest.version}
                </span>
                <Badge tone={updateCheck.updateAvailable ? 'green' : 'neutral'}>
                  {updateCheck.updateAvailable ? 'Update Available' : 'Up to Date'}
                </Badge>
              </div>
              {updateCheck.latest.release_notes.length > 0 && (
                <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] text-steel-700">
                  {updateCheck.latest.release_notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {installingUpdate && updateProgress && (
            <div className="mt-2.5">
              <div className="mb-1 flex items-center justify-between text-[11px] text-steel-700">
                <span>
                  {updateProgress.stage === 'verifying'
                    ? 'Verifying SHA-256...'
                    : updateProgress.stage === 'installing'
                      ? 'Opening installer...'
                      : 'Downloading...'}
                </span>
                <span className="tabular-nums">{updateProgress.percent}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-steel-200">
                <div
                  className="h-full rounded-full bg-accent-600 transition-all duration-150"
                  style={{ width: `${Math.max(5, updateProgress.percent)}%` }}
                />
              </div>
            </div>
          )}
          {updateMsg && <p className="mt-2 text-xs text-emerald-700">{updateMsg}</p>}
          {updateErr && <p className="mt-2 text-xs text-red-600">{updateErr}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={checkingUpdate || installingUpdate}
              onClick={() => void handleCheckUpdates()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
              {checkingUpdate ? 'Checking...' : 'Check for Updates'}
            </Button>
            {updateCheck?.updateAvailable && (
              <Button
                type="button"
                disabled={installingUpdate}
                onClick={() => void handleInstallUpdate()}
              >
                <ArrowDownToLine className="h-3.5 w-3.5" />
                {installingUpdate ? 'Updating...' : `Update to v${updateCheck.latest.version}`}
              </Button>
            )}
          </div>
        </Card>

        <Card className="p-4 text-xs">
          <h2 className="mb-2 border-b border-steel-200 pb-2 text-sm font-semibold text-steel-900">
            Saved Workspace Drafts ({draftsQuery.data?.length ?? 0})
          </h2>
          <div className="max-h-52 space-y-1.5 overflow-y-auto">
            {(draftsQuery.data ?? []).map((d) => (
              <div key={d.id} className="flex items-center justify-between rounded bg-steel-50 px-2.5 py-1.5">
                <div>
                  <div className="font-medium text-steel-900">{d.title}</div>
                  <div className="text-[10px] text-steel-500">
                    {d.entityType} • {d.source} • {d.updatedAt.slice(0, 19).replace('T', ' ')}
                  </div>
                </div>
                <Button size="sm" variant="outline" onClick={() => handleDeleteDraft(d.id)}>
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            ))}
            {(draftsQuery.data?.length ?? 0) === 0 && (
              <p className="text-steel-500">No workspace drafts saved in PostgreSQL.</p>
            )}
          </div>
        </Card>

        {canViewAudit && (
          <Card className="p-4 text-xs">
            <h2 className="mb-2 border-b border-steel-200 pb-2 text-sm font-semibold text-steel-900">
              Security & System Audit Log
            </h2>
            <div className="max-h-64 space-y-1.5 overflow-y-auto">
              {(auditQuery.data ?? []).map((entry) => (
                <div key={entry.id} className="flex items-center justify-between rounded bg-steel-50 px-2.5 py-1.5">
                  <span>
                    <Badge tone="blue">{entry.action}</Badge>{' '}
                    <span className="ml-1 text-steel-700">{entry.entity_type}</span>
                  </span>
                  <span className="text-[11px] text-steel-500">
                    {entry.actor_username || 'system'} • {entry.created_at.slice(0, 19).replace('T', ' ')}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
