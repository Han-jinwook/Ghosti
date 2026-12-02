import React, { useEffect, useState } from 'react';
import { getZCoreUrl, zCoreBridge } from '../services/zCoreBridge';
import { computeGhostSearchWindowRect, DEFAULT_WORK_AREA } from '../services/ghostSearchWindowGeometry';
import { useSaySeeStore } from '../store/useSaySeeStore';
import { markGhostDojoStep } from './ghostDojo/ghostSearchDojoShared';
import { GhostPhotoOcrTeleportModal } from './GhostPhotoOcrTeleportModal';
import { DockedMiniGhostiPanel } from './DockedMiniGhostiPanel';
import {
  scrollAppToTop,
  useDashboardNavStore,
} from '../domains/shared/dashboardNavState';
import { isSharedPhotoLounge } from '../store/slices/storeSharedRefs';
import {
  DesktopSidebarContainer,
  DesktopTopHeaderAndLoungeBar,
} from '../domains/shared/DesktopSidebarAndHeader';
import { GhostAssistantPane } from '../domains/assistant/GhostAssistantPane';
import { GhostSearchPane } from '../domains/search/GhostSearchPane';
import { PaidDeviceSyncPane } from '../domains/paid_device_sync/PaidDeviceSyncPane';
import { PaidWorkSharePane } from '../domains/paid_work_share/PaidWorkSharePane';

declare const __GHOSTI_BUILD_ID__: string | undefined;
const CURRENT_DASHBOARD_BUILD_ID =
  typeof __GHOSTI_BUILD_ID__ !== 'undefined' ? __GHOSTI_BUILD_ID__ : '';

export const DesktopDashboard: React.FC = () => {
  const {
    desktopTab,
    setDesktopTab,
    activeLoungeType,
    setActiveLoungeType,
    activeFamilyRoom,
    initialized,
  } = useSaySeeStore();

  const {
    isMobileDrawerOpen,
    ocrModalPhoto,
    setOcrModalPhoto,
  } = useDashboardNavStore();

  useEffect(() => {
    const unsub = zCoreBridge.subscribe(() => {});
    void zCoreBridge.checkHealth();
    return () => {
      unsub();
    };
  }, []);

  const [ghostSearchWindowStage] = useState<'small' | 'medium' | 'large' | null>(() => {
    if (typeof window === 'undefined') return null;
    const v = new URLSearchParams(window.location.search).get('ghostSearchWindow');
    if (!v) return null;
    return v === 'small' || v === 'large' ? v : 'medium';
  });

  const [isInsideIframe] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  });

  const consumedUrlQueryRef = React.useRef<string>('');
  const [isGalleryViewport, setIsGalleryViewport] = useState<boolean>(() => {
    if (typeof window === 'undefined') return ghostSearchWindowStage === 'large';
    const v = new URLSearchParams(window.location.search).get('ghostSearchWindow');
    if (v === 'large') return true;
    return (window.innerWidth || 0) >= 1180;
  });

  useEffect(() => {
    if (!ghostSearchWindowStage || isInsideIframe) return;
    // Z-코어(v2.7.53~v2.7.61) OS 창 복원/전면 소환 매칭('👻 귀신검색창' / '귀신검색창') 100% 호환 유지
    document.title = '👻 귀신검색창 — 귀신같이';
    const onPassiveResize = () => {
      const wide = (window.innerWidth || 0) >= 1180;
      setIsGalleryViewport((prev) => (prev === wide ? prev : wide));
    };
    window.addEventListener('resize', onPassiveResize, { passive: true });

    let bc: BroadcastChannel | null = null;
    const bornAt = Date.now() + Math.random();
    const winId = `gsw_${Math.floor(bornAt)}_${Math.random().toString(36).slice(2, 7)}`;
    const HB_KEY = 'ghosti_search_win_hb_v1';

    const writeLocalHeartbeat = () => {
      try {
        localStorage.setItem(HB_KEY, JSON.stringify({ winId, ts: Date.now() }));
      } catch {
        /* ignore */
      }
    };
    const clearLocalHeartbeat = () => {
      try {
        const raw = localStorage.getItem(HB_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { winId?: string } | null;
          if (!parsed?.winId || parsed.winId === winId) {
            localStorage.removeItem(HB_KEY);
          }
        }
      } catch {
        /* ignore */
      }
    };
    // [무한 창 열림 원천 차단]: 구버전 Z-코어(<v2.7.53) 설치파일에서 /api/superpower/open_search_window로
    // heartbeat/closing을 보내면 매 2.5초마다 새 귀신검색창을 무한 기동하는 치명적 역호환 버그를 원천 제거합니다.
    // 싱글톤 방어는 localStorage 1초 하트비트 + BroadcastChannel + Z-코어 HWND 추적으로 100% 완결됩니다.
    writeLocalHeartbeat();
    const localHbTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      writeLocalHeartbeat();
    }, 1000);
    const onUnloadCleanup = () => {
      clearLocalHeartbeat();
    };
    window.addEventListener('beforeunload', onUnloadCleanup);
    window.addEventListener('pagehide', onUnloadCleanup);
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('ghosti_search_window_singleton_v1');
        bc.onmessage = (ev: MessageEvent) => {
          const msg = ev.data as {
            type?: string;
            bornAt?: number;
            query?: string;
          } | null;
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'PROBE_EXISTING' && typeof msg.bornAt === 'number' && msg.bornAt > bornAt) {
            bc?.postMessage({ type: 'EXISTING_ALIVE', bornAt });
            try {
              window.focus();
            } catch {
              /* ignore */
            }
          } else if (
            msg.type === 'EXISTING_ALIVE' &&
            typeof msg.bornAt === 'number' &&
            msg.bornAt < bornAt
          ) {
            try {
              window.close();
            } catch {
              /* ignore */
            }
          } else if (msg.type === 'FOCUS_AND_QUERY') {
            const incomingBuildId = typeof (msg as { buildId?: string }).buildId === 'string'
              ? (msg as { buildId?: string }).buildId || ''
              : '';
            if (
              incomingBuildId &&
              CURRENT_DASHBOARD_BUILD_ID &&
              incomingBuildId !== CURRENT_DASHBOARD_BUILD_ID
            ) {
              const nextQ = (msg.query || '').trim();
              if (nextQ) {
                const u = new URL(window.location.href);
                u.searchParams.set('q', nextQ);
                window.location.replace(u.toString());
              } else {
                window.location.reload();
              }
              return;
            }
            try {
              window.focus();
            } catch {
              /* ignore */
            }
            const st = useSaySeeStore.getState();
            const nextQ = (msg.query || '').trim();
            if (nextQ) {
              consumedUrlQueryRef.current = nextQ;
              window.dispatchEvent(
                new CustomEvent('ghosti_external_force_query', { detail: { query: nextQ } })
              );
              if (!st.initialized) {
                const u = new URL(window.location.href);
                u.searchParams.set('q', nextQ);
                window.history.replaceState(null, '', u.toString());
              } else {
                void st.runTextQuery(nextQ);
              }
            } else {
              void st.refreshLiveLocalFilesInSearchWindow();
            }
          }
        };
        bc.postMessage({ type: 'PROBE_EXISTING', bornAt });
      }
    } catch {
      /* ignore */
    }

    return () => {
      window.removeEventListener('resize', onPassiveResize);
      window.removeEventListener('beforeunload', onUnloadCleanup);
      window.removeEventListener('pagehide', onUnloadCleanup);
      window.clearInterval(localHbTimer);
      clearLocalHeartbeat();
      try {
        bc?.close();
      } catch {
        /* ignore */
      }
    };
  }, [ghostSearchWindowStage, isInsideIframe]);

  const switchStandaloneWindowSize = (targetMode: 'compact' | 'large') => {
    const nextIsLarge = targetMode === 'large';
    setIsGalleryViewport(nextIsLarge);
    const stNow = useSaySeeStore.getState();
    const hasQ = Boolean(stNow.hasExecutedUserSearch && stNow.activeQuery?.trim());
    const compactStage = hasQ ? 'medium' : 'small';
    const nextStage = nextIsLarge ? 'large' : compactStage;
    markGhostDojoStep(nextIsLarge ? 'large' : 'summon');
    try {
      const availW = window.screen?.availWidth || DEFAULT_WORK_AREA.right;
      const availH = window.screen?.availHeight || DEFAULT_WORK_AREA.bottom;
      const rect = computeGhostSearchWindowRect(
        nextStage,
        window.screenX || 120,
        window.screenY || 80,
        { left: 0, top: 0, right: availW, bottom: availH },
        nextStage === 'small' ? 340 : 20
      );
      window.resizeTo(rect.width, rect.height);
      window.moveTo(rect.x, rect.y);
    } catch {
      /* ignore */
    }
    const daemonStage = nextIsLarge ? 'gallery' : compactStage;
    if (zCoreBridge.isConnected) {
      void fetch(getZCoreUrl('/api/superpower/open_search_window'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage: daemonStage, ui_mode: 'web_monitor', resize_existing: true }),
        signal: AbortSignal.timeout(2000),
      }).catch(() => {});
    }
  };

  useEffect(() => {
    if (!ghostSearchWindowStage) return;
    try {
      localStorage.setItem('ghosti_dojo_last_summon_ts', String(Date.now()));
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel('ghosti_search_window_singleton_v1');
        bc.postMessage({ type: 'DOJO_SUMMON_OBSERVED', ts: Date.now() });
        bc.close();
      }
    } catch {
      /* ignore */
    }
    setActiveLoungeType('personal');
    setDesktopTab('dashboard');
    if (!initialized) return;
    const q = (new URLSearchParams(window.location.search).get('q') || '').trim();
    if (q && consumedUrlQueryRef.current !== q) {
      consumedUrlQueryRef.current = q;
      const st = useSaySeeStore.getState();
      if (!st.hasExecutedUserSearch || st.activeQuery !== q) {
        void st.runTextQuery(q);
      }
    }
  }, [ghostSearchWindowStage, initialized, setActiveLoungeType, setDesktopTab]);

  const prevLoungeRef = React.useRef(activeLoungeType);
  const prevTabRef = React.useRef(desktopTab);
  const prevRoomRef = React.useRef(activeFamilyRoom);

  useEffect(() => {
    if (isMobileDrawerOpen) return;
    const prevLounge = prevLoungeRef.current;
    const prevTab = prevTabRef.current;
    const prevRoom = prevRoomRef.current;

    prevLoungeRef.current = activeLoungeType;
    prevTabRef.current = desktopTab;
    prevRoomRef.current = activeFamilyRoom;

    // 사진 공유 화면 내에서 가족 ↔ 동호회 ↔ 동창회 서브메뉴 전환 시 스크롤 위치 유지
    if (
      desktopTab === 'dashboard' &&
      prevTab === 'dashboard' &&
      isSharedPhotoLounge(activeLoungeType) &&
      isSharedPhotoLounge(prevLounge) &&
      activeFamilyRoom === prevRoom
    ) {
      return;
    }

    scrollAppToTop();
  }, [activeLoungeType, desktopTab, activeFamilyRoom, isMobileDrawerOpen]);

  return (
    <div className="min-h-screen flex bg-white text-slate-900">
      <DesktopSidebarContainer ghostSearchWindowStage={ghostSearchWindowStage} />

      <div className="flex-1 min-w-0 flex flex-col">
        {ghostSearchWindowStage && !isInsideIframe && (
          <div className="sticky top-0 z-40 h-9 px-3.5 flex items-center justify-between gap-2 bg-slate-50 border-b border-slate-200 text-slate-800 text-[12px] font-semibold">
            <span className="font-bold text-slate-900 whitespace-nowrap">
              귀신검색창
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void switchStandaloneWindowSize('compact')}
                className={`px-2.5 py-0.5 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                  !isGalleryViewport
                    ? 'bg-slate-900 text-white'
                    : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
                }`}
              >
                ⤡ 작게
              </button>
              <button
                type="button"
                onClick={() => void switchStandaloneWindowSize('large')}
                className={`px-2.5 py-0.5 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                  isGalleryViewport
                    ? 'bg-slate-900 text-white'
                    : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
                }`}
              >
                ⤢ 크게(갤러리)
              </button>
            </div>
          </div>
        )}

        <DesktopTopHeaderAndLoungeBar ghostSearchWindowStage={ghostSearchWindowStage} />

        {ghostSearchWindowStage ? (
          <GhostSearchPane ghostSearchWindowStage={ghostSearchWindowStage} />
        ) : activeLoungeType === 'work' ? (
          <PaidWorkSharePane />
        ) : desktopTab === 'sync' ? (
          <PaidDeviceSyncPane />
        ) : (
          <>
            <GhostSearchPane ghostSearchWindowStage={ghostSearchWindowStage} />
            <GhostAssistantPane />
          </>
        )}
      </div>

      <DockedMiniGhostiPanel ghostSearchWindowStage={ghostSearchWindowStage} />

      <GhostPhotoOcrTeleportModal
        photo={ocrModalPhoto}
        onClose={() => setOcrModalPhoto(null)}
      />
    </div>
  );
};
