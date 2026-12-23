import { useCallback, useEffect, useState } from 'react';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Menu, PanelLeftClose, PanelLeftOpen, RefreshCw, X } from 'lucide-react';

import { NAVIGATION_ITEMS } from '@/features/navigation';
import { apiClient } from '@/services/apiClient';
import { clearPlatformSession } from '@/services/platformStorage';
import { useAppStore } from '@/stores/useAppStore';
import { Button, cn } from '@/components/ui/primitives';

export function DesktopShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const isFetching = useIsFetching();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const {
    user,
    accessToken,
    refreshToken,
    sidebarCollapsed,
    setAuth,
    setServerUrl,
    toggleSidebar,
    clearAuth,
  } = useAppStore();

  const handleRefreshAll = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const configPromise = window.conveyorAPI
        ? window.conveyorAPI.getConfig().then((cfg) => {
            setServerUrl(cfg.serverUrl);
            return cfg;
          })
        : Promise.resolve(null);

      const healthPromise = apiClient.health().catch(() => null);
      const mePromise =
        accessToken && refreshToken
          ? apiClient
              .me()
              .then((freshUser) => {
                setAuth({ accessToken, refreshToken, user: freshUser });
              })
              .catch(() => null)
          : Promise.resolve(null);

      window.dispatchEvent(new CustomEvent('conveyoriq:refresh'));
      await queryClient.invalidateQueries();
      await Promise.all([
        configPromise,
        healthPromise,
        mePromise,
        queryClient.refetchQueries({ type: 'active' }),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  }, [accessToken, queryClient, refreshToken, setAuth, setServerUrl]);

  useEffect(() => {
    const checkHealth = () => {
      apiClient.health().catch(() => {
        // apiClient automatically marks connectionState offline
      });
    };
    checkHealth();
    const timer = setInterval(checkHealth, 20_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.key.toLowerCase() === 'b') {
        event.preventDefault();
        toggleSidebar();
      } else if ((event.ctrlKey && event.key.toLowerCase() === 'r') || event.key === 'F5') {
        event.preventDefault();
        void handleRefreshAll();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRefreshAll, toggleSidebar]);

  const handleLogout = async () => {
    await clearPlatformSession();
    clearAuth();
    navigate('/login');
  };

  const groups: Array<{ key: 'workspace' | 'engineering' | 'operations' | 'admin'; title: string }> = [
    { key: 'workspace', title: 'Projects & Intake' },
    { key: 'engineering', title: 'Engineering & CAD' },
    { key: 'operations', title: 'Supply, Costing & Ops' },
    { key: 'admin', title: 'Administration' },
  ];

  return (
    <div className="flex h-screen w-full flex-col bg-steel-100 text-steel-900">
      <div className="relative flex flex-1 overflow-hidden">
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-40 bg-navy-950/60 md:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}
        <aside
          className={cn(
            'flex flex-col border-r border-navy-800 bg-navy-900 text-steel-200 transition-all duration-150',
            mobileMenuOpen
              ? 'fixed inset-y-0 left-0 z-50 w-64 shadow-2xl md:static md:z-auto md:shadow-none'
              : 'hidden md:flex',
            !mobileMenuOpen && (sidebarCollapsed ? 'md:w-14' : 'md:w-60'),
          )}
        >
          <div className="flex h-11 items-center justify-between border-b border-navy-800 px-3">
            {(!sidebarCollapsed || mobileMenuOpen) && (
              <div className="flex items-center gap-2">
                <div className="flex h-6 w-6 items-center justify-center rounded bg-accent-600 text-xs font-bold text-white">
                  CIQ
                </div>
                <div className="leading-tight">
                  <div className="text-xs font-semibold tracking-wide text-white">ConveyorIQ</div>
                  <div className="text-[10px] text-steel-400">Engineering Suite</div>
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={() => (mobileMenuOpen ? setMobileMenuOpen(false) : toggleSidebar())}
              title={mobileMenuOpen ? 'Close navigation menu' : 'Toggle sidebar (Ctrl+B)'}
              className="rounded p-1 text-steel-400 hover:bg-navy-800 hover:text-white"
            >
              {mobileMenuOpen ? (
                <X className="h-4 w-4" />
              ) : sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-2 py-2">
            {groups.map((group) => {
              const items = NAVIGATION_ITEMS.filter((i) => i.section === group.key);
              return (
                <div key={group.key} className="mb-3">
                  {(!sidebarCollapsed || mobileMenuOpen) && (
                    <div className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-steel-500">
                      {group.title}
                    </div>
                  )}
                  <div className="space-y-0.5">
                    {items.map((item) => {
                      const Icon = item.icon;
                      const active = location.pathname === item.path;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            navigate(item.path);
                            setMobileMenuOpen(false);
                          }}
                          title={item.label}
                          className={cn(
                            'flex w-full items-center gap-2.5 rounded px-2 py-1.5 text-left text-xs font-medium transition-colors',
                            active
                              ? 'bg-accent-600 text-white'
                              : 'text-steel-300 hover:bg-navy-800 hover:text-white',
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          {(!sidebarCollapsed || mobileMenuOpen) && (
                            <span className="truncate">{item.label}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </nav>

          <div className="border-t border-navy-800 p-2">
            {(!sidebarCollapsed || mobileMenuOpen) && user && (
              <div className="mb-2 rounded bg-navy-850 px-2.5 py-2">
                <div className="truncate text-xs font-semibold text-white">{user.full_name}</div>
                <div className="truncate text-[11px] text-steel-300">{user.role}</div>
                {user.specialization && (
                  <div className="truncate text-[10px] text-accent-400">{user.specialization}</div>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs text-steel-300 hover:bg-navy-800 hover:text-white"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              {(!sidebarCollapsed || mobileMenuOpen) && <span>Sign Out</span>}
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <header className="flex h-11 shrink-0 items-center justify-between border-b border-steel-300 bg-white px-3 md:justify-end">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex items-center gap-1.5 rounded border border-steel-300 px-2 py-1 text-xs font-medium text-steel-800 hover:bg-steel-100 md:hidden"
            >
              <Menu className="h-4 w-4" />
              <span>Menu</span>
            </button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleRefreshAll()}
              disabled={isRefreshing}
              title="Refresh all active data (Ctrl+R / F5)"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', (isFetching > 0 || isRefreshing) && 'animate-spin')} />
              {isRefreshing ? 'Refreshing...' : 'Refresh'}
            </Button>
          </header>

          <main className="flex-1 overflow-y-auto p-3 sm:p-4">
            <Outlet />
          </main>
        </div>
      </div>

      <footer className="flex h-6 items-center justify-between border-t border-navy-800 bg-navy-950 px-3 text-[11px] text-steel-400">
        <div className="hidden items-center gap-3 sm:flex">
          <span>Shortcuts: Ctrl+B Sidebar • Ctrl+R Refresh</span>
        </div>
        <div className="tabular-nums">ConveyorIQ v0.1.0</div>
      </footer>
    </div>
  );
}
