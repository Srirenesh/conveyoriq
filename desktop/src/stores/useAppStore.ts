import { create } from 'zustand';
import type { UserSummary } from '@conveyoriq/shared';

export interface WorkspaceTab {
  id: string;
  title: string;
  path: string;
}

interface AppState {
  serverUrl: string;
  accessToken: string | null;
  refreshToken: string | null;
  user: UserSummary | null;
  connectionState: 'online' | 'connecting' | 'offline';
  sidebarCollapsed: boolean;
  tabs: WorkspaceTab[];
  activeTabId: string;
  activeProjectId: string;
  activeConfigId: string;
  setServerUrl: (url: string) => void;
  setAuth: (payload: { accessToken: string; refreshToken: string; user: UserSummary }) => void;
  clearAuth: () => void;
  setConnectionState: (state: 'online' | 'connecting' | 'offline') => void;
  toggleSidebar: () => void;
  openTab: (tab: WorkspaceTab) => void;
  closeTab: (id: string) => void;
  setActiveProjectId: (id: string) => void;
  setActiveConfigId: (id: string) => void;
}

const DEFAULT_TAB: WorkspaceTab = {
  id: 'dashboard',
  title: 'Dashboard',
  path: '/',
};

export const useAppStore = create<AppState>((set) => ({
  serverUrl: 'http://localhost:8000',
  accessToken: null,
  refreshToken: null,
  user: null,
  connectionState: 'connecting',
  sidebarCollapsed: false,
  tabs: [DEFAULT_TAB],
  activeTabId: DEFAULT_TAB.id,
  activeProjectId: '',
  activeConfigId: '',

  setServerUrl: (serverUrl) => set({ serverUrl }),
  setAuth: ({ accessToken, refreshToken, user }) =>
    set({ accessToken, refreshToken, user, connectionState: 'online' }),
  clearAuth: () => set({ accessToken: null, refreshToken: null, user: null }),
  setConnectionState: (connectionState) => set({ connectionState }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setActiveProjectId: (activeProjectId) => set({ activeProjectId }),
  setActiveConfigId: (activeConfigId) => set({ activeConfigId }),
  openTab: (tab) =>
    set((s) => {
      const exists = s.tabs.some((t) => t.id === tab.id);
      return {
        tabs: exists ? s.tabs : [...s.tabs, tab],
        activeTabId: tab.id,
      };
    }),
  closeTab: (id) =>
    set((s) => {
      if (id === DEFAULT_TAB.id) return s;
      const filtered = s.tabs.filter((t) => t.id !== id);
      const nextActive =
        s.activeTabId === id ? (filtered[filtered.length - 1]?.id ?? DEFAULT_TAB.id) : s.activeTabId;
      return { tabs: filtered, activeTabId: nextActive };
    }),
}));
