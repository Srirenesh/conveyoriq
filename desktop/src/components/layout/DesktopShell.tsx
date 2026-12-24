import { useCallback, useEffect, useRef, useState } from 'react';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowDown,
  Bot,
  Box,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  WifiOff,
  X,
} from 'lucide-react';

import { NAVIGATION_ITEMS } from '@/features/navigation';
import { apiClient, ApiError } from '@/services/apiClient';
import { clearPlatformSession, savePlatformSession } from '@/services/platformStorage';
import { useAppStore } from '@/stores/useAppStore';
import { Button, cn } from '@/components/ui/primitives';

export function DesktopShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const isFetching = useIsFetching();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [drawerDragX, setDrawerDragX] = useState(0);
  const [pullDistance, setPullDistance] = useState(0);

  const mainScrollRef = useRef<HTMLElement | null>(null);
  const touchGestureRef = useRef<{
    startX: number;
    startY: number;
    mode: 'idle' | 'edge-open' | 'drawer-close' | 'pull-refresh';
    pullPx: number;
    drawerDeltaX: number;
  }>({ startX: 0, startY: 0, mode: 'idle', pullPx: 0, drawerDeltaX: 0 });

  const {
    user,
    accessToken,
    refreshToken,
    connectionState,
    serverUrl,
    sidebarCollapsed,
    setAuth,
    setServerUrl,
    setConnectionState,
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
              .then(async (freshUser) => {
                setAuth({ accessToken, refreshToken, user: freshUser });
                await savePlatformSession({
                  accessToken,
                  refreshToken,
                  username: freshUser.username,
                  user: freshUser,
                });
              })
              .catch(async (err) => {
                if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
                  await clearPlatformSession();
                  clearAuth();
                  navigate('/login');
                }
              })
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
  }, [accessToken, clearAuth, navigate, queryClient, refreshToken, setAuth, setServerUrl]);

  useEffect(() => {
    let wasOffline = useAppStore.getState().connectionState === 'offline';

    const checkHealth = async () => {
      try {
        await apiClient.health();
        setConnectionState('online');
        if (wasOffline) {
          wasOffline = false;
          void queryClient.refetchQueries({ type: 'active' });
          window.dispatchEvent(new CustomEvent('conveyoriq:refresh'));
        }
      } catch {
        wasOffline = true;
        setConnectionState('offline');
      }
    };

    void checkHealth();
    const intervalMs = connectionState === 'offline' ? 5_000 : 20_000;
    const timer = window.setInterval(() => {
      void checkHealth();
    }, intervalMs);

    const onOnline = () => {
      void checkHealth();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkHealth();
      }
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [connectionState, queryClient, setConnectionState]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false);
        return;
      }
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
  }, [handleRefreshAll, mobileMenuOpen, toggleSidebar]);

  const handleLogout = async () => {
    await clearPlatformSession();
    clearAuth();
    navigate('/login');
  };

  const handleWorkspaceTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    const target = e.target as HTMLElement | null;
    const inHorizontalScroller = Boolean(target?.closest('.overflow-x-auto'));

    touchGestureRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      mode: !mobileMenuOpen && touch.clientX <= 36 && !inHorizontalScroller ? 'edge-open' : 'idle',
      pullPx: 0,
      drawerDeltaX: 0,
    };
  };

  const handleWorkspaceTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    const state = touchGestureRef.current;
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;

    if (state.mode === 'edge-open') {
      if (dx > 24 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        setDrawerDragX(Math.min(264, dx));
      }
      return;
    }

    if (!mobileMenuOpen && mainScrollRef.current && mainScrollRef.current.scrollTop <= 2) {
      if (dy > 14 && dy > Math.abs(dx) * 1.5 && state.mode !== 'pull-refresh') {
        state.mode = 'pull-refresh';
      }
      if (state.mode === 'pull-refresh') {
        const damped = Math.min(84, Math.max(0, dy * 0.55));
        state.pullPx = damped;
        setPullDistance(damped);
      }
    }
  };

  const handleWorkspaceTouchEnd = () => {
    const state = touchGestureRef.current;
    if (state.mode === 'edge-open' && drawerDragX > 64) {
      setMobileMenuOpen(true);
    } else if (state.mode === 'pull-refresh' && state.pullPx >= 56 && !isRefreshing) {
      void handleRefreshAll();
    }
    setDrawerDragX(0);
    setPullDistance(0);
    touchGestureRef.current.mode = 'idle';
  };

  const handleDrawerTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (!mobileMenuOpen || e.touches.length !== 1) return;
    touchGestureRef.current = {
      startX: e.touches[0].clientX,
      startY: e.touches[0].clientY,
      mode: 'drawer-close',
      pullPx: 0,
      drawerDeltaX: 0,
    };
  };

  const handleDrawerTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    if (!mobileMenuOpen || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - touchGestureRef.current.startX;
    const dy = e.touches[0].clientY - touchGestureRef.current.startY;
    if (dx < 0 && Math.abs(dx) > Math.abs(dy)) {
      touchGestureRef.current.drawerDeltaX = dx;
      setDrawerDragX(Math.max(-264, dx));
    }
  };

  const handleDrawerTouchEnd = () => {
    if (touchGestureRef.current.drawerDeltaX < -56) {
      setMobileMenuOpen(false);
    }
    setDrawerDragX(0);
    touchGestureRef.current.mode = 'idle';
  };

  const currentNavItem = NAVIGATION_ITEMS.find((item) => item.path === location.pathname);

  const mobileQuickTabs = [
    { id: 'dashboard', label: 'Home', path: '/', icon: LayoutDashboard },
    { id: 'projects', label: 'Projects', path: '/projects', icon: FolderKanban },
    { id: 'ai-assistant', label: 'AI', path: '/ai-assistant', icon: Bot },
    { id: 'cad-studio', label: 'CAD', path: '/cad-studio', icon: Box },
  ];

  const groups: Array<{ key: 'workspace' | 'engineering' | 'operations' | 'admin'; title: string }> = [
    { key: 'workspace', title: 'Projects & Intake' },
    { key: 'engineering', title: 'Engineering & CAD' },
    { key: 'operations', title: 'Supply, Costing & Ops' },
    { key: 'admin', title: 'Administration' },
  ];

  return (
    <div
      className="flex h-full w-full flex-col bg-steel-100 text-steel-900"
      onTouchStart={handleWorkspaceTouchStart}
      onTouchMove={handleWorkspaceTouchMove}
      onTouchEnd={handleWorkspaceTouchEnd}
    >
      <div className="relative flex flex-1 overflow-hidden">
        {(mobileMenuOpen || drawerDragX > 0) && (
          <div
            className="fixed inset-0 z-40 bg-navy-950/60 transition-opacity md:hidden"
            onClick={() => {
              setMobileMenuOpen(false);
              setDrawerDragX(0);
            }}
          />
        )}
        <aside
          onTouchStart={handleDrawerTouchStart}
          onTouchMove={handleDrawerTouchMove}
          onTouchEnd={handleDrawerTouchEnd}
          style={
            mobileMenuOpen && drawerDragX < 0
              ? { transform: `translateX(${drawerDragX}px)` }
              : !mobileMenuOpen && drawerDragX > 0
                ? { transform: `translateX(${drawerDragX - 264}px)` }
                : undefined
          }
          className={cn(
            'flex flex-col border-r border-navy-800 bg-navy-900 text-steel-200 transition-transform duration-200 md:transition-all md:duration-150',
            mobileMenuOpen || drawerDragX > 0
              ? 'fixed inset-y-0 left-0 z-50 w-64 pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] shadow-2xl md:static md:z-auto md:pt-0 md:pb-0 md:shadow-none'
              : 'hidden md:flex',
            !mobileMenuOpen && drawerDragX === 0 && (sidebarCollapsed ? 'md:w-14' : 'md:w-60'),
          )}
        >
          <div className="flex h-12 items-center justify-between border-b border-navy-800 px-3 md:h-11">
            {(!sidebarCollapsed || mobileMenuOpen || drawerDragX > 0) && (
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded bg-accent-600 text-xs font-bold text-white md:h-6 md:w-6">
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
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Toggle sidebar'}
              className="flex h-9 w-9 items-center justify-center rounded text-steel-300 hover:bg-navy-800 hover:text-white md:h-7 md:w-7"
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
                  {(!sidebarCollapsed || mobileMenuOpen || drawerDragX > 0) && (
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
                            'flex w-full items-center gap-2.5 rounded px-2.5 py-2 text-left text-xs font-medium transition-colors md:px-2 md:py-1.5',
                            active
                              ? 'bg-accent-600 text-white'
                              : 'text-steel-300 hover:bg-navy-800 hover:text-white',
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          {(!sidebarCollapsed || mobileMenuOpen || drawerDragX > 0) && (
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
            {(!sidebarCollapsed || mobileMenuOpen || drawerDragX > 0) && user && (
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
              className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-xs text-steel-300 hover:bg-navy-800 hover:text-white md:px-2 md:py-1.5"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              {(!sidebarCollapsed || mobileMenuOpen || drawerDragX > 0) && <span>Sign Out</span>}
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <header className="flex shrink-0 items-center justify-between border-b border-navy-800 bg-navy-900 px-3 pt-[env(safe-area-inset-top,0px)] text-white md:h-11 md:justify-end md:border-steel-300 md:bg-white md:pt-0 md:text-steel-900">
            <div className="flex h-12 w-full items-center justify-between gap-2 md:hidden">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  aria-label="Open navigation menu"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-navy-700 bg-navy-800 text-steel-100 active:bg-navy-700"
                >
                  <Menu className="h-5 w-5" />
                </button>
                <div className="min-w-0 leading-tight">
                  <div className="truncate text-sm font-semibold text-white">
                    {currentNavItem?.label ?? 'ConveyorIQ'}
                  </div>
                  <div className="truncate text-[10px] text-steel-400">
                    Swipe right from edge • Pull to refresh
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleRefreshAll()}
                disabled={isRefreshing}
                aria-label="Refresh workspace"
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-navy-700 bg-navy-800 px-3 text-xs font-medium text-steel-100 active:bg-navy-700 disabled:opacity-50"
              >
                <RefreshCw
                  className={cn('h-4 w-4', (isFetching > 0 || isRefreshing) && 'animate-spin')}
                />
                <span>{isRefreshing ? 'Sync' : 'Refresh'}</span>
              </button>
            </div>

            <div className="hidden md:flex">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleRefreshAll()}
                disabled={isRefreshing}
                title="Refresh all active data (Ctrl+R / F5)"
              >
                <RefreshCw
                  className={cn('h-3.5 w-3.5', (isFetching > 0 || isRefreshing) && 'animate-spin')}
                />
                {isRefreshing ? 'Refreshing...' : 'Refresh'}
              </Button>
            </div>
          </header>

          {connectionState === 'offline' && (
            <div
              role="status"
              aria-live="polite"
              className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            >
              <div className="flex min-w-0 items-center gap-2">
                <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                <span className="truncate">
                  Server unreachable ({serverUrl}). Reconnecting automatically…
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isRefreshing}
                onClick={() => void handleRefreshAll()}
                className="h-7 border-amber-400 bg-white px-2.5 text-[11px] text-amber-900 hover:bg-amber-100"
              >
                <RefreshCw className={cn('h-3 w-3', isRefreshing && 'animate-spin')} />
                {isRefreshing ? 'Retrying...' : 'Retry Now'}
              </Button>
            </div>
          )}

          {pullDistance > 6 && (
            <div
              className="flex shrink-0 items-center justify-center gap-1.5 overflow-hidden bg-navy-900/5 text-xs font-medium text-navy-900 md:hidden"
              style={{ height: `${Math.round(pullDistance)}px` }}
            >
              <ArrowDown
                className={cn(
                  'h-3.5 w-3.5 transition-transform',
                  pullDistance >= 56 ? 'rotate-180 text-accent-600' : 'text-steel-500',
                )}
              />
              <span>{pullDistance >= 56 ? 'Release to refresh' : 'Pull down to refresh'}</span>
            </div>
          )}

          <main ref={mainScrollRef} className="flex-1 touch-pan-y overflow-y-auto p-3 sm:p-4">
            <Outlet />
          </main>

          <nav
            aria-label="Mobile quick navigation"
            className="grid shrink-0 grid-cols-5 border-t border-steel-300 bg-white pb-[env(safe-area-inset-bottom,0px)] shadow-[0_-2px_8px_rgba(15,23,42,0.06)] md:hidden"
          >
            {mobileQuickTabs.map((tab) => {
              const Icon = tab.icon;
              const active = location.pathname === tab.path;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    navigate(tab.path);
                    setMobileMenuOpen(false);
                  }}
                  className={cn(
                    'flex min-h-[52px] flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium transition-colors active:bg-steel-100',
                    active ? 'text-accent-600' : 'text-steel-600',
                  )}
                >
                  <Icon className="h-4 w-4" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="All modules menu"
              className={cn(
                'flex min-h-[52px] flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium transition-colors active:bg-steel-100',
                mobileMenuOpen ? 'text-accent-600' : 'text-steel-600',
              )}
            >
              <MoreHorizontal className="h-4 w-4" />
              <span>Modules</span>
            </button>
          </nav>
        </div>
      </div>

      <footer className="hidden h-6 items-center justify-between border-t border-navy-800 bg-navy-950 px-3 text-[11px] text-steel-400 md:flex">
        <div className="flex items-center gap-3">
          <span>Shortcuts: Ctrl+B Sidebar • Ctrl+R Refresh</span>
        </div>
        <div className="tabular-nums">ConveyorIQ v0.3.2</div>
      </footer>
    </div>
  );
}
