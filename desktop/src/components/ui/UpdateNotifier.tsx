import { useCallback, useEffect, useState } from 'react';
import { ArrowDownToLine, CheckCircle2, Sparkles, X } from 'lucide-react';

import {
  checkForAppUpdate,
  installAppUpdate,
  type UpdateCheckResult,
  type UpdateProgressEvent,
} from '@/services/appUpdater';
import { useAppStore } from '@/stores/useAppStore';
import { Button } from '@/components/ui/primitives';

export function UpdateNotifier() {
  const serverUrl = useAppStore((s) => s.serverUrl);
  const [update, setUpdate] = useState<UpdateCheckResult | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<UpdateProgressEvent | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showNotes, setShowNotes] = useState(false);

  const runCheck = useCallback(async () => {
    if (!serverUrl) return;
    try {
      const result = await checkForAppUpdate(serverUrl);
      if (result.updateAvailable) {
        setUpdate(result);
      } else {
        setUpdate(null);
      }
    } catch {
      // Offline or unreachable server — fail silently for background update checks
    }
  }, [serverUrl]);

  useEffect(() => {
    void runCheck();
    const interval = window.setInterval(() => {
      void runCheck();
    }, 5 * 60_000);
    const onRefresh = () => {
      void runCheck();
    };
    window.addEventListener('conveyoriq:refresh', onRefresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('conveyoriq:refresh', onRefresh);
    };
  }, [runCheck]);

  if (!update || !update.updateAvailable || dismissedVersion === update.latest.version) {
    return null;
  }

  const sizeMb = update.artifact.size_bytes
    ? `${(update.artifact.size_bytes / (1024 * 1024)).toFixed(1)} MB`
    : '';

  const handleUpdateNow = async () => {
    setInstalling(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setProgress({ stage: 'downloading', percent: 0, receivedBytes: 0, totalBytes: update.artifact.size_bytes });
    try {
      const res = await installAppUpdate(serverUrl, update, (ev) => {
        setProgress(ev);
      });
      setStatusMsg(res.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to download update.');
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="ConveyorIQ app update available"
      className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] z-[90] mx-auto max-w-md rounded-lg border border-accent-500/40 bg-navy-900 p-3.5 text-white shadow-2xl md:inset-x-auto md:bottom-8 md:right-4 md:w-96"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent-600/20 text-accent-400">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <div className="text-xs font-semibold text-white">
              Update Available: v{update.latest.version}
            </div>
            <div className="text-[11px] text-steel-300">
              Installed v{update.installedVersion} → v{update.latest.version}
              {sizeMb ? ` • ${sizeMb}` : ''}
            </div>
          </div>
        </div>
        <button
          type="button"
          disabled={installing}
          aria-label="Dismiss update notification"
          onClick={() => setDismissedVersion(update.latest.version)}
          className="rounded p-1 text-steel-400 hover:bg-navy-800 hover:text-white disabled:opacity-40"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {update.latest.release_notes.length > 0 && (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setShowNotes((v) => !v)}
            className="text-[11px] font-medium text-accent-400 hover:underline"
          >
            {showNotes ? 'Hide what’s new' : 'View what’s new'}
          </button>
          {showNotes && (
            <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] text-steel-200">
              {update.latest.release_notes.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {update.artifact.sha256 && (
        <div className="mt-1.5 font-mono text-[10px] text-steel-400">
          SHA-256: {update.artifact.sha256.slice(0, 16)}…
        </div>
      )}

      {installing && progress && (
        <div className="mt-2.5">
          <div className="mb-1 flex items-center justify-between text-[11px] text-steel-300">
            <span className="capitalize">
              {progress.stage === 'verifying'
                ? 'Verifying SHA-256 checksum...'
                : progress.stage === 'installing'
                  ? 'Opening Android installer...'
                  : 'Downloading update...'}
            </span>
            <span className="tabular-nums">{progress.percent}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-navy-800">
            <div
              className="h-full rounded-full bg-accent-500 transition-all duration-150"
              style={{ width: `${Math.max(5, progress.percent)}%` }}
            />
          </div>
        </div>
      )}

      {statusMsg && (
        <div className="mt-2 flex items-start gap-1.5 rounded bg-emerald-950/60 px-2.5 py-1.5 text-[11px] text-emerald-300">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="mt-2 rounded bg-red-950/70 px-2.5 py-1.5 text-[11px] text-red-300">
          {errorMsg}
        </div>
      )}

      <div className="mt-3 flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          disabled={installing}
          onClick={() => void handleUpdateNow()}
          className="flex-1 bg-accent-600 text-white hover:bg-accent-700"
        >
          <ArrowDownToLine className="h-3.5 w-3.5" />
          {installing ? 'Updating...' : 'Update Now'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={installing}
          onClick={() => setDismissedVersion(update.latest.version)}
          className="border-navy-700 bg-navy-800 text-steel-200 hover:bg-navy-700"
        >
          Later
        </Button>
      </div>
    </div>
  );
}
