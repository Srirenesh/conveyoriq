import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router-dom';
import { Lock, Server } from 'lucide-react';

import { apiClient, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/stores/useAppStore';
import { Button, Card, Input } from '@/components/ui/primitives';

const loginSchema = z.object({
  serverUrl: z.string().url('Enter a valid central server URL (e.g. http://192.168.1.10:8000)'),
  username: z.string().min(2, 'Username is required'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const { serverUrl, setServerUrl, setAuth } = useAppStore();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      serverUrl,
      username: '',
      password: '',
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    setServerUrl(values.serverUrl);
    await window.conveyorAPI?.updateConfig({ serverUrl: values.serverUrl });

    try {
      const result = await apiClient.login(values.username, values.password);
      setAuth({
        accessToken: result.access_token,
        refreshToken: result.refresh_token,
        user: result.user,
      });
      await window.conveyorAPI?.saveSession({
        accessToken: result.access_token,
        refreshToken: result.refresh_token,
        username: result.user.username,
      });
      navigate('/');
    } catch (err) {
      if (err instanceof ApiError) {
        setServerError(err.message);
      } else {
        setServerError('Authentication failed.');
      }
    }
  };

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-navy-950 p-6">
      <Card className="w-full max-w-md border-navy-800 bg-white p-6 shadow-xl">
        <div className="mb-5 flex items-center gap-3 border-b border-steel-200 pb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded bg-navy-900 text-sm font-bold text-white">
            CIQ
          </div>
          <div>
            <h1 className="text-base font-semibold text-steel-900">ConveyorIQ Desktop</h1>
            <p className="text-xs text-steel-500">
              Industrial Conveyor Engineering, CAD & Quotation Platform
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5">
          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-steel-700">
              <Server className="h-3.5 w-3.5 text-steel-500" />
              Central Server URL
            </label>
            <Input {...register('serverUrl')} placeholder="http://192.168.1.10:8000" />
            {errors.serverUrl && (
              <p className="mt-1 text-xs text-red-600">{errors.serverUrl.message}</p>
            )}
          </div>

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
            <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {serverError}
            </div>
          )}

          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Authenticating...' : 'Sign In to Central Server'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
