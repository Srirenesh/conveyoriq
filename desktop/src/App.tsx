import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';

import { DesktopShell } from '@/components/layout/DesktopShell';
import { LaunchSplash } from '@/components/ui/LaunchSplash';
import { UpdateNotifier } from '@/components/ui/UpdateNotifier';
import { AiAssistantPage } from '@/pages/AiAssistantPage';
import { ApprovalsPage } from '@/pages/ApprovalsPage';
import { BomPage } from '@/pages/BomPage';
import { CadStudioPage } from '@/pages/CadStudioPage';
import { CataloguePage } from '@/pages/CataloguePage';
import { CostingPage } from '@/pages/CostingPage';
import { CustomersPage } from '@/pages/CustomersPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { EngineeringCalculatorPage } from '@/pages/EngineeringCalculatorPage';
import { EnquiriesPage } from '@/pages/EnquiriesPage';
import { InventoryPage } from '@/pages/InventoryPage';
import { LoginPage } from '@/pages/LoginPage';
import { ProductionPage } from '@/pages/ProductionPage';
import { ProjectsPage } from '@/pages/ProjectsPage';
import { QuotationsPage } from '@/pages/QuotationsPage';
import { ReportsPage } from '@/pages/ReportsPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { SuppliersPage } from '@/pages/SuppliersPage';
import { UsersPage } from '@/pages/UsersPage';
import { apiClient, ApiError } from '@/services/apiClient';
import {
  clearPlatformSession,
  loadPlatformConfig,
  loadPlatformSession,
  savePlatformSession,
} from '@/services/platformStorage';
import { useAppStore } from '@/stores/useAppStore';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 10_000,
    },
  },
});

function RequireAuth({ children }: { children: React.ReactNode }) {
  const user = useAppStore((s) => s.user);
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

export function App() {
  const [bootstrapped, setBootstrapped] = useState(false);
  const [splashMinElapsed, setSplashMinElapsed] = useState(false);
  const [splashFading, setSplashFading] = useState(false);
  const [splashDismissed, setSplashDismissed] = useState(false);
  const { setServerUrl, setAuth, clearAuth, setConnectionState } = useAppStore();

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const minTimer = window.setTimeout(() => {
      setSplashMinElapsed(true);
    }, reduced ? 200 : 1150);
    return () => window.clearTimeout(minTimer);
  }, []);

  useEffect(() => {
    if (!bootstrapped || !splashMinElapsed || splashDismissed) return;
    setSplashFading(true);
    const hideTimer = window.setTimeout(() => {
      setSplashDismissed(true);
    }, 300);
    return () => window.clearTimeout(hideTimer);
  }, [bootstrapped, splashMinElapsed, splashDismissed]);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const cfg = await loadPlatformConfig();
        if (active && cfg.serverUrl) setServerUrl(cfg.serverUrl);

        const saved = await loadPlatformSession();
        if (saved && active) {
          useAppStore.setState({
            accessToken: saved.accessToken,
            refreshToken: saved.refreshToken,
          });
          try {
            const user = await apiClient.me();
            if (active) {
              setAuth({
                accessToken: saved.accessToken,
                refreshToken: saved.refreshToken,
                user,
              });
              await savePlatformSession({
                accessToken: saved.accessToken,
                refreshToken: saved.refreshToken,
                username: user.username,
                user,
              });
            }
          } catch (meErr) {
            const isAuthReject =
              meErr instanceof ApiError && (meErr.status === 401 || meErr.status === 403);
            if (isAuthReject) {
              try {
                const refreshed = await apiClient.refresh(saved.refreshToken);
                if (active) {
                  setAuth({
                    accessToken: refreshed.access_token,
                    refreshToken: refreshed.refresh_token,
                    user: refreshed.user,
                  });
                  await savePlatformSession({
                    accessToken: refreshed.access_token,
                    refreshToken: refreshed.refresh_token,
                    username: refreshed.user.username,
                    user: refreshed.user,
                  });
                }
              } catch (refreshErr) {
                const refreshRejected =
                  refreshErr instanceof ApiError &&
                  (refreshErr.status === 401 || refreshErr.status === 403);
                if (refreshRejected) {
                  await clearPlatformSession();
                  if (active) clearAuth();
                } else if (active) {
                  if (saved.user) {
                    useAppStore.setState({
                      accessToken: saved.accessToken,
                      refreshToken: saved.refreshToken,
                      user: saved.user,
                    });
                  }
                  setConnectionState('offline');
                }
              }
            } else if (active) {
              // Transient network error (Wi-Fi waking up / server restarting): do NOT log out
              if (saved.user) {
                useAppStore.setState({
                  accessToken: saved.accessToken,
                  refreshToken: saved.refreshToken,
                  user: saved.user,
                });
              }
              setConnectionState('offline');
            }
          }
        }
      } catch {
        if (active) setConnectionState('offline');
      } finally {
        if (active) setBootstrapped(true);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [clearAuth, setAuth, setConnectionState, setServerUrl]);

  if (!bootstrapped) {
    return <LaunchSplash fadingOut={false} />;
  }

  return (
    <QueryClientProvider client={queryClient}>
      {!splashDismissed && <LaunchSplash fadingOut={splashFading} />}
      <UpdateNotifier />
      <HashRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/"
            element={
              <RequireAuth>
                <DesktopShell />
              </RequireAuth>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="customers" element={<CustomersPage />} />
            <Route path="enquiries" element={<EnquiriesPage />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route path="ai-assistant" element={<AiAssistantPage />} />
            <Route path="calculator" element={<EngineeringCalculatorPage />} />
            <Route path="cad-studio" element={<CadStudioPage />} />
            <Route path="catalogue" element={<CataloguePage />} />
            <Route path="bom" element={<BomPage />} />
            <Route path="inventory" element={<InventoryPage />} />
            <Route path="suppliers" element={<SuppliersPage />} />
            <Route path="costing" element={<CostingPage />} />
            <Route path="quotations" element={<QuotationsPage />} />
            <Route path="approvals" element={<ApprovalsPage />} />
            <Route path="production" element={<ProductionPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="users" element={<UsersPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </HashRouter>
    </QueryClientProvider>
  );
}

export default App;
