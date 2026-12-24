import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router-dom';
import { Lock, RefreshCw, Settings2, WifiOff } from 'lucide-react';

import { apiClient, ApiError, probeServerHealth } from '@/services/apiClient';
import {
  normalizeServerUrl,
  savePlatformConfig,
  savePlatformSession,
} from '@/services/platformStorage';
import { useAppStore } from '@/stores/useAppStore';
import { ConveyorLogo } from '@/components/ui/ConveyorLogo';
import { Button, Card, Input } from '@/components/ui/primitives';

const loginSchema = z.object({
  username: z.string().min(2, 'Username is required'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const { serverUrl, setServerUrl, setAuth, setConnectionState } = useAppStore();
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverUnreachable, setServerUnreachable] = useState(false);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [urlDraft, setUrlDraft] = useState(serverUrl);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      username: '',
      password: '',
    },
  });

  useEffect(() => {
    setUrlDraft(serverUrl);
  }, [serverUrl]);

  useEffect(() => {
    if (!serverUnreachable) return;
    let active = true;
    const check = async () => {
      const ok = await probeServerHealth(serverUrl, 4_000);
      if (ok && active) {
        setServerUnreachable(false);
        setServerError(null);
        setConnectionState('online');
      }
    };
    const timer = window.setInterval(() => {
      void check();
    }, 5_000);
    const onOnline = () => void check();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void check();
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [serverUnreachable, serverUrl, setConnectionState]);

  const handleRetryConnection = async (targetUrl?: string) => {
    setRetrying(true);
    setUrlError(null);
    const urlToTest = targetUrl ?? serverUrl;
    try {
      const ok = await probeServerHealth(urlToTest, 5_000);
      if (ok) {
        setServerUnreachable(false);
        setServerError(null);
        setShowServerConfig(false);
        setConnectionState('online');
      } else {
        setServerUnreachable(true);
        setConnectionState('offline');
        setServerError(`Cannot reach central server at ${urlToTest}.`);
      }
    } finally {
      setRetrying(false);
    }
  };

  const handleSaveServerUrl = async () => {
    setUrlError(null);
    try {
      const normalized = normalizeServerUrl(urlDraft);
      await savePlatformConfig({ serverUrl: normalized });
      setServerUrl(normalized);
      setUrlDraft(normalized);
      await handleRetryConnection(normalized);
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : 'Enter a valid http:// or https:// URL.');
    }
  };

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    setServerUnreachable(false);
    try {
      const result = await apiClient.login(values.username, values.password);
      setAuth({
        accessToken: result.access_token,
        refreshToken: result.refresh_token,
        user: result.user,
      });
      await savePlatformSession({
        accessToken: result.access_token,
        refreshToken: result.refresh_token,
        username: result.user.username,
        user: result.user,
      });
      navigate('/');
    } catch (err) {
      if (err instanceof ApiError) {
        setServerError(err.message);
        if (err.status === 0) {
          setServerUnreachable(true);
        }
      } else {
        setServerError('Authentication failed.');
      }
    }
  };

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-navy-950 p-4 sm:p-6">
      <Card className="w-full max-w-md border-navy-800 bg-white p-5 shadow-xl sm:p-6">
        <div className="mb-5 flex items-center gap-3 border-b border-steel-200 pb-4">
          <ConveyorLogo className="h-11 w-11 shrink-0 rounded-lg shadow-sm" />
          <div>
            <h1 className="text-base font-semibold text-steel-900">ConveyorIQ</h1>
            <p className="text-xs text-steel-500">
              Industrial Conveyor Engineering, CAD & Quotation Platform
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-steel-700">Employee Username</label>
            <Input {...register('username')} placeholder="e.g. admin" autoComplete="username" />
            {errors.username && (
              <p className="mt-1 text-xs text-red-600">{errors.username.message}</p>
            )}
          </div>

          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-steel-700">
              <Lock className="h-3.5 w-3.5 text-steel-500" />
              Password
            </label>
            <Input
              type="password"
              {...register('password')}
              placeholder="••••••••"
              autoComplete="current-password"
            />
            {errors.password && (
              <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>
            )}
          </div>

          {serverError && (
            <div className="space-y-2 rounded border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
              <div className="flex items-start gap-2">
                {serverUnreachable && <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                <div className="min-w-0">
                  <div>{serverError}</div>
                  {serverUnreachable && (
                    <div className="mt-1 text-[11px] text-red-600">
                      Make sure the ConveyorIQ server is running on your PC and your phone is on the same Wi-Fi.
                    </div>
                  )}
                </div>
              </div>
              {serverUnreachable && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={retrying}
                    onClick={() => void handleRetryConnection()}
                    className="h-7 border-red-300 bg-white px-2.5 text-[11px] text-red-700 hover:bg-red-100"
                  >
                    <RefreshCw className={`h-3 w-3 ${retrying ? 'animate-spin' : ''}`} />
                    {retrying ? 'Checking...' : 'Retry Connection'}
                  </Button>
                  <button
                    type="button"
                    onClick={() => setShowServerConfig((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-red-700 underline hover:text-red-900"
                  >
                    <Settings2 className="h-3 w-3" />
                    {showServerConfig ? 'Hide server address' : 'Change server address'}
                  </button>
                </div>
              )}
            </div>
          )}

          {showServerConfig && (
            <div className="space-y-2 rounded border border-steel-200 bg-steel-50 p-3 text-xs">
              <label className="block font-medium text-steel-700">Central Server URL</label>
              <div className="flex gap-2">
                <Input
                  name="serverUrl"
                  value={urlDraft}
                  onChange={(e) => setUrlDraft(e.target.value)}
                  placeholder="http://192.168.1.7:8000"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={retrying}
                  onClick={() => void handleSaveServerUrl()}
                >
                  Save
                </Button>
              </div>
              {urlError && <p className="text-[11px] text-red-600">{urlError}</p>}
            </div>
          )}

          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Authenticating...' : 'Sign In'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
