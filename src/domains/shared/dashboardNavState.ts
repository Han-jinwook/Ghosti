import { create } from 'zustand';
import type { PhotoItem } from '../../types/saysee';
import { useSaySeeStore } from '../../store/useSaySeeStore';

let savedPhotoShareScrollPos = 0;

export function capturePhotoShareScroll(): void {
  if (typeof window !== 'undefined') {
    savedPhotoShareScrollPos =
      window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
  }
}

export function restorePhotoShareScroll(): void {
  if (typeof window !== 'undefined' && savedPhotoShareScrollPos > 0) {
    const pos = savedPhotoShareScrollPos;
    // 0ms + rAF + 20ms 3중으로 렌더링 후 스크롤 위치 강제 보존
    window.scrollTo({ top: pos, left: 0, behavior: 'auto' });
    document.documentElement.scrollTop = pos;
    document.body.scrollTop = pos;
    requestAnimationFrame(() => {
      window.scrollTo({ top: pos, left: 0, behavior: 'auto' });
      document.documentElement.scrollTop = pos;
      document.body.scrollTop = pos;
    });
    setTimeout(() => {
      window.scrollTo({ top: pos, left: 0, behavior: 'auto' });
      document.documentElement.scrollTop = pos;
      document.body.scrollTop = pos;
    }, 25);
  }
}

export function scrollAppToTop(): void {
  if (typeof window !== 'undefined') {
    const resetTop = () => {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      const scrollContainers = document.querySelectorAll<HTMLElement>(
        '[data-app-scroll-container], main'
      );
      scrollContainers.forEach((el) => {
        if (el.scrollTop > 0) el.scrollTop = 0;
      });
    };
    resetTop();
    requestAnimationFrame(resetTop);
    setTimeout(resetTop, 30);
  }
}

export function resetToZenCanvas(): void {
  useSaySeeStore.setState({
    hasExecutedUserSearch: false,
    hasUserSelectedSearchTab: false,
  });
}

interface DashboardNavState {
  isSidebarCollapsed: boolean;
  setIsSidebarCollapsed: (v: boolean) => void;
  isMobileDrawerOpen: boolean;
  setIsMobileDrawerOpen: (v: boolean) => void;
  isDeviceIntegrationOpen: boolean;
  setIsDeviceIntegrationOpen: (v: boolean) => void;
  ocrModalPhoto: PhotoItem | null;
  setOcrModalPhoto: (v: PhotoItem | null) => void;
}

const NAV_STATE_STORAGE_KEY = 'ghosti_dashboard_nav_state_v1';

interface PersistedDashboardNavSlice {
  isDeviceIntegrationOpen: boolean;
}

function loadPersistedNavSlice(): PersistedDashboardNavSlice {
  if (typeof window !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(NAV_STATE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedDashboardNavSlice>;
        return {
          isDeviceIntegrationOpen: Boolean(parsed.isDeviceIntegrationOpen),
        };
      }
    } catch {
      /* ignore */
    }
  }
  return {
    isDeviceIntegrationOpen: false,
  };
}

function savePersistedNavSlice(next: Partial<PersistedDashboardNavSlice>): void {
  if (typeof window === 'undefined') return;
  try {
    const cur = loadPersistedNavSlice();
    sessionStorage.setItem(NAV_STATE_STORAGE_KEY, JSON.stringify({ ...cur, ...next }));
  } catch {
    /* ignore */
  }
}

const initialPersistedNav = loadPersistedNavSlice();

export const useDashboardNavStore = create<DashboardNavState>((set) => ({
  isSidebarCollapsed: false,
  setIsSidebarCollapsed: (v) => set({ isSidebarCollapsed: v }),
  isMobileDrawerOpen: false,
  setIsMobileDrawerOpen: (v) => set({ isMobileDrawerOpen: v }),
  isDeviceIntegrationOpen: initialPersistedNav.isDeviceIntegrationOpen,
  setIsDeviceIntegrationOpen: (v) => {
    savePersistedNavSlice({ isDeviceIntegrationOpen: v });
    set({ isDeviceIntegrationOpen: v });
  },
  ocrModalPhoto: null,
  setOcrModalPhoto: (v) => set({ ocrModalPhoto: v }),
}));
