import React, { useEffect, useMemo, useState } from 'react';
import { useSaySeeStore, type DesktopTab } from '../../store/useSaySeeStore';
import type { FamilyRoomId, LoungeType } from '../../types/saysee';
import { GhostiBrandLogo } from '../../components/GhostiBrandLogo';
import {
  GhostiHeaderQuickShareButton,
  GhostiSidebarBottomFamilyLauncher,
  GhostiTopRightHubAnchor,
} from '../../components/GhostiHubInfraBridge';
import {
  fetchSuperpowerStatus,
  type SuperpowerTrialStatus,
} from '../../components/OnboardingModal';
import {
  resetToZenCanvas,
  scrollAppToTop,
  useDashboardNavStore,
} from './dashboardNavState';
import { readCurrentInviteDisplayMeta } from '../../services/shareInviteDeepLinkBridge';
import { getCachedSharedPhotoRoomMembersSync } from '../../services/sharedPhotoRoomSupabase';
import { hasAuthenticatedHubAccountSession } from '../../services/supabaseClient';
import { useCustomSharedRoomSlots } from '../free_photo_share/customFamilyRoomSlots';
import {
  getPhotoShareTheme,
  PHOTO_SHARE_THEMES,
} from '../free_photo_share/photoShareTheme';
import {
  getCachedWorkRoomHeaderTabs,
  requestOpenCreateWorkRoomModal,
  requestSelectWorkRoomTab,
  type WorkRoomHeaderTabDto,
} from '../../services/workRoomSyncService';
import {
  getEffectiveLatestZCoreVersion,
  isVersionNewer,
  isZCoreOutdated,
  zCoreBridge,
} from '../../services/zCoreBridge';

const ZCoreManualUpdateHeaderButton: React.FC = () => {
  const [snap, setSnap] = useState(() => ({
    connected: zCoreBridge.isConnected,
    version: zCoreBridge.version,
    isTesterMachine: zCoreBridge.isTesterManualUpdateMachine,
    stagedVersion: zCoreBridge.stagedUpdateVersion,
    supportsPrestaging: zCoreBridge.supportsPrestaging,
    latestVersion: getEffectiveLatestZCoreVersion(),
  }));
  const [isUpdating, setIsUpdating] = useState(false);
  const [updateStatusLabel, setUpdateStatusLabel] = useState('1초 교체 중...');

  useEffect(() => {
    const syncSnap = () => {
      setSnap({
        connected: zCoreBridge.isConnected,
        version: zCoreBridge.version,
        isTesterMachine: zCoreBridge.isTesterManualUpdateMachine,
        stagedVersion: zCoreBridge.stagedUpdateVersion,
        supportsPrestaging: zCoreBridge.supportsPrestaging,
        latestVersion: getEffectiveLatestZCoreVersion(),
      });
    };
    syncSnap();
    const unsub = zCoreBridge.subscribe(() => syncSnap());
    return unsub;
  }, []);

  const isEligibleAudience = useMemo(() => {
    // 멀린님 확정: 수동 엔진 업데이트 버튼은 1~5호컴(isTesterMachine) 또는 ?dev=true 에서만 노출
    if (snap.isTesterMachine) return true;
    if (typeof window !== 'undefined') {
      try {
        if (new URLSearchParams(window.location.search).get('dev') === 'true') {
          return true;
        }
      } catch {
        /* ignore */
      }
    }
    return false;
  }, [snap.isTesterMachine]);

  // [근본 수정]: 원격 최신 버전이 더 올라갔더라도 이미 로컬에 현재 실행 버전보다 높은
  // 사전 스테이징 버전(stagedVersion > version)이 준비되어 있으면 버튼을 절대 숨기지 않고 유지합니다!
  // (새로고침 1초 뒤 /z_core_version.json 도착 시 버튼이 깜빡 사라졌다가 5분 뒤 다시 뜨던 현상 원천 차단)
  const isPreStaged = Boolean(
    snap.stagedVersion && isVersionNewer(snap.stagedVersion, snap.version)
  );
  const hasReadyUpdate = isPreStaged || (!snap.supportsPrestaging && isZCoreOutdated(snap.version));

  if (
    !isUpdating &&
    (!isEligibleAudience || !snap.connected || !hasReadyUpdate)
  ) {
    return null;
  }

  const handleManualUpdateClick = async () => {
    if (isUpdating) return;
    setIsUpdating(true);
    setUpdateStatusLabel('업데이트 중...');
    try {
      const res = await zCoreBridge.triggerManualSelfUpdate((label) => {
        setUpdateStatusLabel(label);
      });
      if (res.ok) {
        useSaySeeStore
          .getState()
          .showToast(`엔진이 v${res.newVersion || snap.latestVersion}로 업데이트되었습니다!`);
      } else {
        useSaySeeStore
          .getState()
          .showToast('엔진 업데이트 응답이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.');
      }
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <button
      type="button"
      disabled={isUpdating}
      onClick={() => void handleManualUpdateClick()}
      title={
        isPreStaged
          ? `현재 v${snap.version || '?'} → v${snap.stagedVersion || snap.latestVersion} (사전 다운로드 완료 · 클릭 시 1~2초 즉시 교체)`
          : `현재 v${snap.version || '?'} → 최신 v${snap.latestVersion} 수동 업데이트`
      }
      className={`px-2.5 py-1 rounded-lg text-[12px] font-bold whitespace-nowrap transition-all shrink-0 inline-flex items-center gap-1.5 border shadow-xs ${
        isUpdating
          ? 'bg-amber-100 border-amber-300 text-amber-800 cursor-wait'
          : 'bg-gradient-to-r from-[#EA580C] to-[#F59E0B] hover:from-[#C2410C] hover:to-[#D97706] border-orange-600/30 text-white cursor-pointer'
      }`}
    >
      <span className={isUpdating ? 'inline-block animate-spin' : ''}>🔄</span>
      <span>
        {isUpdating ? updateStatusLabel : `엔진 업데이트 v${snap.stagedVersion || snap.latestVersion}`}
      </span>
    </button>
  );
};

const SidebarLineIcon: React.FC<{
  kind: 'secretary' | 'search' | 'photo' | 'sync' | 'work';
  className?: string;
}> = ({ kind, className = 'w-[16px] h-[16px] shrink-0' }) => {
  switch (kind) {
    case 'secretary':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      );
    case 'search':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      );
    case 'photo':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
          <circle cx="9" cy="9" r="2" />
          <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
        </svg>
      );
    case 'sync':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect width="14" height="10" x="2" y="4" rx="2" />
          <rect width="7" height="12" x="15" y="8" rx="1.5" />
          <path d="M6 18h4" />
        </svg>
      );
    case 'work':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z" />
        </svg>
      );
  }
};

type QuickMenuId = 'personal' | 'photo_share' | 'work';

const MOBILE_QUICK_MENUS: Array<{
  id: QuickMenuId;
  label: string;
  iconKind: 'secretary' | 'photo' | 'work';
  defaultLounge: LoungeType;
}> = [
  { id: 'personal', label: '내 기기', iconKind: 'secretary', defaultLounge: 'personal' },
  { id: 'photo_share', label: '사진 공유', iconKind: 'photo', defaultLounge: 'family' },
];

const PHOTO_SHARE_GROUPS: Array<{ id: LoungeType; label: string }> = [
  { id: 'family', label: '가족' },
  { id: 'club', label: '동호회·모임' },
  { id: 'student', label: '동창회' },
];

const resolveQuickMenuId = (lounge: LoungeType): QuickMenuId =>
  lounge === 'family' || lounge === 'club' || lounge === 'student'
    ? 'photo_share'
    : lounge === 'work'
    ? 'work'
    : 'personal';

const LOUNGE_SUBMENU_CONFIG: Record<
  LoungeType,
  Array<{ id: DesktopTab; label: string }>
> = {
  personal: [
    { id: 'trash', label: '귀신비서' },
    { id: 'dashboard', label: '귀신검색' },
  ],
  family: [
    { id: 'dashboard', label: '앨범' },
    { id: 'trash', label: '정리 대기실' },
    { id: 'sync', label: '방 관리' },
  ],
  club: [
    { id: 'dashboard', label: '앨범' },
    { id: 'trash', label: '정리 대기실' },
    { id: 'sync', label: '방 관리' },
  ],
  student: [
    { id: 'dashboard', label: '앨범' },
    { id: 'trash', label: '정리 대기실' },
    { id: 'sync', label: '방 관리' },
  ],
  work: [
    { id: 'dashboard', label: '문서 검색' },
    { id: 'trash', label: '폴더 보기 (S:)' },
    { id: 'sync', label: '팀 권한 및 서버' },
  ],
};

export const DesktopSidebarContainer: React.FC<{
  ghostSearchWindowStage: 'small' | 'medium' | 'large' | null;
}> = ({ ghostSearchWindowStage }) => {
  const {
    desktopTab,
    setDesktopTab,
    activeLoungeType,
    setActiveLoungeType,
    pcAgentPairedMobile,
    activePricingPlan,
    subscribedLounges,
    merlinAuth,
    isStoreAppMode,
  } = useSaySeeStore();

  const {
    isSidebarCollapsed,
    setIsSidebarCollapsed,
    isMobileDrawerOpen,
    setIsMobileDrawerOpen,
    isDeviceIntegrationOpen,
    setIsDeviceIntegrationOpen,
  } = useDashboardNavStore();

  const [showFamilyAppsInSidebar, setShowFamilyAppsInSidebar] = useState(false);
  const [superpowerStatus, setSuperpowerStatus] = useState<SuperpowerTrialStatus | null>(null);
  const [isDeviceIntegrationManuallyExpanded, setIsDeviceIntegrationManuallyExpanded] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('ghosti_device_integration_expanded') === 'true';
    } catch {
      return false;
    }
  });
  const [isWorkShareManuallyExpanded, setIsWorkShareManuallyExpanded] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('ghosti_work_share_expanded') === 'true';
    } catch {
      return false;
    }
  });

  const isAuthenticatedUser = Boolean(
    merlinAuth?.email && merlinAuth.userId && merlinAuth.userId !== 'guest'
  );

  const isDeviceIntegrationAutoExpanded = useMemo(() => {
    const isProOrTrial =
      isAuthenticatedUser &&
      (activePricingPlan !== 'free_trial' ||
        Boolean(superpowerStatus?.is_subscribed) ||
        (superpowerStatus?.trial_status && superpowerStatus.trial_status !== 'NOT_STARTED'));
    const isDevicePaired = isAuthenticatedUser && Boolean(pcAgentPairedMobile);
    return Boolean(isProOrTrial || isDevicePaired || isDeviceIntegrationManuallyExpanded);
  }, [
    isAuthenticatedUser,
    activePricingPlan,
    superpowerStatus,
    pcAgentPairedMobile,
    isDeviceIntegrationManuallyExpanded,
  ]);

  const isWorkShareAutoExpanded = useMemo(() => {
    const isTeamSubscribed =
      isAuthenticatedUser &&
      (activePricingPlan.startsWith('work_') || Boolean(subscribedLounges.work));
    return Boolean(isTeamSubscribed || isWorkShareManuallyExpanded);
  }, [
    isAuthenticatedUser,
    activePricingPlan,
    subscribedLounges.work,
    isWorkShareManuallyExpanded,
  ]);

  const [isDeviceIntegrationCollapsed, setIsDeviceIntegrationCollapsed] = useState(false);
  const [isWorkShareCollapsed, setIsWorkShareCollapsed] = useState(false);

  const toggleDeviceIntegrationExpanded = (force?: boolean) => {
    const next = typeof force === 'boolean' ? force : !isDeviceIntegrationAutoExpanded;
    setIsDeviceIntegrationManuallyExpanded(next);
    try {
      localStorage.setItem('ghosti_device_integration_expanded', String(next));
    } catch {}
  };

  const toggleWorkShareExpanded = (force?: boolean) => {
    const next = typeof force === 'boolean' ? force : !isWorkShareAutoExpanded;
    setIsWorkShareManuallyExpanded(next);
    try {
      localStorage.setItem('ghosti_work_share_expanded', String(next));
    } catch {}
  };

  useEffect(() => {
    const onAutoOpenIntegration = () => {
      toggleDeviceIntegrationExpanded(true);
      setIsDeviceIntegrationOpen(true);
    };
    const onJumpToSecretary = () => {
      setIsDeviceIntegrationOpen(false);
      setActiveLoungeType('personal');
      setDesktopTab('trash');
      setIsMobileDrawerOpen(false);
      scrollAppToTop();
    };
    window.addEventListener('ghosti_expand_device_integration', onAutoOpenIntegration);
    window.addEventListener('ghosti_superpower_limit_reached', onAutoOpenIntegration);
    window.addEventListener('ghosti_jump_to_secretary', onJumpToSecretary);
    return () => {
      window.removeEventListener('ghosti_expand_device_integration', onAutoOpenIntegration);
      window.removeEventListener('ghosti_superpower_limit_reached', onAutoOpenIntegration);
      window.removeEventListener('ghosti_jump_to_secretary', onJumpToSecretary);
    };
  }, []);

  useEffect(() => {
    const accountId = merlinAuth?.email || merlinAuth?.userId || 'local_user';
    const subFlag = activePricingPlan !== 'free_trial' || Object.values(subscribedLounges).some(Boolean);
    void fetchSuperpowerStatus(accountId, subFlag).then(setSuperpowerStatus);
    const onUpdated = (e: Event) => {
      const custom = e as CustomEvent<SuperpowerTrialStatus>;
      if (custom.detail) setSuperpowerStatus(custom.detail);
    };
    window.addEventListener('ghosti_superpower_status_updated', onUpdated);
    return () => window.removeEventListener('ghosti_superpower_status_updated', onUpdated);
  }, [merlinAuth?.email, merlinAuth?.userId, activePricingPlan, subscribedLounges]);

  useEffect(() => {
    if (typeof document === 'undefined' || !isMobileDrawerOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'contain';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overscrollBehavior = prevBodyOverscroll;
    };
  }, [isMobileDrawerOpen]);

  const renderSidebarNavigationContent = (isMobileDrawer = false) => (
    <div className="h-full flex flex-col justify-between px-2.5 py-3 select-none overscroll-contain bg-[#F3F6FA] border-r border-slate-200/90 text-slate-700">
      <div className="flex flex-col gap-3 overflow-y-auto overscroll-contain no-scrollbar">
        {/* 1. 로고 & 접기 */}
        <div className="flex items-center justify-between px-2 py-1 gap-1.5">
          <GhostiBrandLogo
            size="desktop"
            onClick={() => {
              setIsDeviceIntegrationOpen(false);
              setActiveLoungeType('personal');
              setDesktopTab('trash');
              resetToZenCanvas();
              if (isMobileDrawer) setIsMobileDrawerOpen(false);
              else scrollAppToTop();
            }}
          />

          <button
            type="button"
            onClick={() =>
              isMobileDrawer ? setIsMobileDrawerOpen(false) : setIsSidebarCollapsed(true)
            }
            title={isMobileDrawer ? '메뉴 닫기' : '사이드바 접기'}
            className="w-7 h-7 rounded-md hover:bg-black/5 text-slate-400 hover:text-slate-700 flex items-center justify-center text-[13px] cursor-pointer"
          >
            {isMobileDrawer ? '✕' : '«'}
          </button>
        </div>

        {/* 2. 온보딩 클리어파일 감성 5단 엣지 메뉴 */}
        {(() => {
          const isMyDeviceActive =
            activeLoungeType === 'personal' && desktopTab !== 'sync' && !isDeviceIntegrationOpen;
          const isGhostSecretaryActive = isMyDeviceActive && desktopTab === 'trash';
          const isGhostSearchActive = isMyDeviceActive && desktopTab === 'dashboard';
          const isPhotoShareActive =
            !isDeviceIntegrationOpen &&
            (activeLoungeType === 'family' ||
              activeLoungeType === 'club' ||
              activeLoungeType === 'student');
          const isWorkShareActive = !isDeviceIntegrationOpen && activeLoungeType === 'work';
          const isPhonePcIntegrationActive =
            (activeLoungeType === 'personal' && desktopTab === 'sync') || isDeviceIntegrationOpen;

          const mainBtnClass = (active: boolean) =>
            `group w-full px-3 py-2 rounded-xl text-[13.5px] flex items-center justify-between gap-2 transition-all cursor-pointer border ${
              active
                ? 'bg-white text-slate-900 border-slate-300 border-l-[4px] border-l-[#EA580C] font-extrabold shadow-[0_2px_8px_rgba(15,23,42,0.06)]'
                : 'bg-transparent border-transparent text-slate-600 hover:text-slate-900 hover:bg-white/75 hover:border-slate-200/80 font-semibold'
            }`;

          const iconWrapClass = (active: boolean) =>
            `transition-colors ${
              active ? 'text-[#EA580C]' : 'text-slate-400 group-hover:text-slate-700'
            }`;

          const dotClass = (active: boolean) =>
            `w-1.5 h-1.5 rounded-full shrink-0 transition-colors ${
              active ? 'bg-[#EA580C]' : 'bg-slate-300 group-hover:bg-slate-400'
            }`;

          const subWrapClass =
            'ml-4 pl-2.5 border-l-2 border-slate-200/90 flex flex-col gap-1 py-1 mt-0.5';

          const isTrialActive =
            superpowerStatus?.trial_status &&
            superpowerStatus.trial_status !== 'NOT_STARTED' &&
            superpowerStatus.trial_status !== 'EXPIRED' &&
            superpowerStatus.trial_status !== 'EXPIRED_LOCKED';

          return (
            <div className="flex flex-col gap-1">
              <div className="px-2.5 pb-1 pt-1 flex items-center justify-between gap-1.5">
                <span className="text-[11px] font-bold text-slate-500 tracking-tight">기본 메뉴</span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-white border border-teal-300/90 text-teal-800 text-[10px] font-extrabold whitespace-nowrap shadow-2xs">
                  광고 팝업 0% · 평생 무료
                </span>
              </div>

              {/* 1. 귀신비서 */}
              <button
                type="button"
                onClick={() => {
                  setIsDeviceIntegrationOpen(false);
                  setActiveLoungeType('personal');
                  setDesktopTab('trash');
                  if (isMobileDrawer) setIsMobileDrawerOpen(false);
                  else scrollAppToTop();
                }}
                className={mainBtnClass(isGhostSecretaryActive)}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className={dotClass(isGhostSecretaryActive)} />
                  <span className={iconWrapClass(isGhostSecretaryActive)}>
                    <SidebarLineIcon kind="secretary" />
                  </span>
                  <span className="truncate">귀신비서</span>
                </span>
              </button>

              {/* 2. 귀신검색 */}
              <button
                type="button"
                onClick={() => {
                  setIsDeviceIntegrationOpen(false);
                  setActiveLoungeType('personal');
                  setDesktopTab('dashboard');
                  resetToZenCanvas();
                  if (isMobileDrawer) setIsMobileDrawerOpen(false);
                  else scrollAppToTop();
                }}
                className={mainBtnClass(isGhostSearchActive)}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className={dotClass(isGhostSearchActive)} />
                  <span className={iconWrapClass(isGhostSearchActive)}>
                    <SidebarLineIcon kind="search" />
                  </span>
                  <span className="truncate">귀신검색</span>
                </span>
                <span
                  className={`text-[10.5px] font-mono px-1.5 py-0.5 rounded-md border ${
                    isGhostSearchActive
                      ? 'bg-[#FFF3E6] text-[#EA580C] border-[#FDBA74] font-bold'
                      : 'bg-white/80 text-slate-500 border-slate-200/80 font-medium'
                  }`}
                >
                  Ctrl+0
                </span>
              </button>

              {/* 3. 내 기기 통합 */}
              <button
                type="button"
                onClick={() => {
                  setIsDeviceIntegrationOpen(true);
                  setActiveLoungeType('personal');
                  setDesktopTab('sync');
                  if (isMobileDrawer) setIsMobileDrawerOpen(false);
                  else scrollAppToTop();
                }}
                className={mainBtnClass(isPhonePcIntegrationActive)}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className={dotClass(isPhonePcIntegrationActive)} />
                  <span className={iconWrapClass(isPhonePcIntegrationActive)}>
                    <SidebarLineIcon kind="sync" />
                  </span>
                  <span className="truncate">내 기기 통합</span>
                </span>
              </button>

              {/* 4. 사진 공유 */}
              <div className="flex flex-col gap-0.5 mt-1 pt-2 border-t border-slate-200/80">
                <div className="px-2.5 pb-1 text-[11px] font-bold text-slate-500 tracking-tight">
                  공유 앨범
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsDeviceIntegrationOpen(false);
                    if (
                      activeLoungeType !== 'family' &&
                      activeLoungeType !== 'club' &&
                      activeLoungeType !== 'student'
                    ) {
                      setActiveLoungeType('family');
                    }
                    setDesktopTab('dashboard');
                    resetToZenCanvas();
                    if (isMobileDrawer) setIsMobileDrawerOpen(false);
                    scrollAppToTop();
                  }}
                  className={mainBtnClass(isPhotoShareActive)}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className={dotClass(isPhotoShareActive)} />
                    <span className={iconWrapClass(isPhotoShareActive)}>
                      <SidebarLineIcon kind="photo" />
                    </span>
                    <span className="truncate">사진 공유</span>
                  </span>
                  <span
                    className={`text-[11px] shrink-0 font-bold ${
                      isPhotoShareActive ? 'text-[#EA580C]' : 'text-slate-400'
                    }`}
                  >
                    {isPhotoShareActive ? '▾' : '▸'}
                  </span>
                </button>

                {isPhotoShareActive && (
                  <div className={subWrapClass}>
                    {(
                      [
                        { id: 'family' as const, label: '가족' },
                        { id: 'club' as const, label: '동호회·모임' },
                        { id: 'student' as const, label: '동창회' },
                      ] as const
                    ).map((sub) => {
                      const subActive = activeLoungeType === sub.id;
                      const subTheme = PHOTO_SHARE_THEMES[sub.id];
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => {
                            setIsDeviceIntegrationOpen(false);
                            setActiveLoungeType(sub.id);
                            setDesktopTab('dashboard');
                            resetToZenCanvas();
                            if (isMobileDrawer) setIsMobileDrawerOpen(false);
                            scrollAppToTop();
                          }}
                          className={`group w-full px-2.5 py-1.5 rounded-lg text-left text-[12.5px] flex items-center justify-between gap-1.5 transition-all cursor-pointer ${
                            subActive
                              ? subTheme.sidebarActiveText
                              : 'text-slate-500 hover:text-slate-800 hover:bg-white/60 font-semibold'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 transition-all ${
                                subActive ? subTheme.sidebarActiveDot : 'bg-slate-300 group-hover:bg-slate-400'
                              }`}
                            />
                            <span
                              className={
                                subActive
                                  ? subTheme.sidebarActiveUnderline
                                  : 'border-b-[2.5px] border-transparent pb-0.5'
                              }
                            >
                              {sub.label}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 5. 업무 공유 — Wave 3 이연 (동면 보관 · UI 완전 비노출) */}
              {false && (
              <div className="mt-3 pt-3 border-t border-slate-200/90 flex flex-col gap-1" aria-label="확장 메뉴">
                <button
                  type="button"
                  onClick={() => {
                    setIsDeviceIntegrationOpen(false);
                    setActiveLoungeType('work');
                    setDesktopTab('dashboard');
                    resetToZenCanvas();
                    if (isMobileDrawer) setIsMobileDrawerOpen(false);
                    else scrollAppToTop();
                  }}
                  className={mainBtnClass(isWorkShareActive)}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className={dotClass(isWorkShareActive)} />
                    <span className={iconWrapClass(isWorkShareActive)}>
                      <SidebarLineIcon kind="work" />
                    </span>
                    <span className="truncate">업무 공유 (S:)</span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {!isStoreAppMode && isTrialActive ? null : !isStoreAppMode ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-md border font-bold bg-white/80 text-slate-500 border-slate-200/80">
                        Team
                      </span>
                    ) : null}
                  </span>
                </button>
              </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* 3. 패밀리 앱 런처 */}
      <GhostiSidebarBottomFamilyLauncher
        isOpen={showFamilyAppsInSidebar}
        onToggle={() => setShowFamilyAppsInSidebar((v) => !v)}
      />
    </div>
  );

  return (
    <>
      {!isSidebarCollapsed && !ghostSearchWindowStage && (
        <>
          <div className="hidden lg:block w-[240px] shrink-0" aria-hidden="true" />
          <aside className="hidden lg:block fixed inset-y-0 left-0 w-[240px] h-screen z-40">
            {renderSidebarNavigationContent(false)}
          </aside>
        </>
      )}
      {isMobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex overscroll-contain">
          <div
            onClick={() => setIsMobileDrawerOpen(false)}
            onTouchMove={(e) => e.preventDefault()}
            className="fixed inset-0 bg-black/45 backdrop-blur-xs touch-none"
          />
          <aside className="relative w-[264px] max-w-[85vw] h-full z-10 shadow-xl overscroll-contain">
            {renderSidebarNavigationContent(true)}
          </aside>
        </div>
      )}
    </>
  );
};

export const DesktopTopHeaderAndLoungeBar: React.FC<{
  ghostSearchWindowStage: 'small' | 'medium' | 'large' | null;
}> = ({ ghostSearchWindowStage }) => {
  const {
    desktopTab,
    setDesktopTab,
    activeLoungeType,
    setActiveLoungeType,
    subscribedLounges,
    activeFamilyRoom,
    activeSharedRoomId,
    activeJoinedRoomMeta,
    isLoadingSharedRoomPhotos,
    joinedSharedRooms,
    searchResults,
    sharedRoomAddedPhotos,
    sharedRoomHostPhotos,
    sharedRoomSoftDeletedMap,
    selectOwnSharedRoom,
    selectJoinedSharedRoom,
    isGuestPreviewMode,
    setIsGuestPreviewMode,
    triggerGuestJoinWall,
  } = useSaySeeStore();

  const {
    isSidebarCollapsed,
    setIsSidebarCollapsed,
    setIsMobileDrawerOpen,
    setIsDeviceIntegrationOpen,
  } = useDashboardNavStore();

  const currentSubmenus = LOUNGE_SUBMENU_CONFIG[activeLoungeType] || LOUNGE_SUBMENU_CONFIG.personal;
  const isCurrentLoungeSubscribed = Boolean(subscribedLounges[activeLoungeType]);
  const {
    slots: activeOwnRoomSlots,
    canAddMore: canAddMoreOwnRooms,
  } = useCustomSharedRoomSlots(activeLoungeType);
  const setShowAddFamilyRoomModal = useSaySeeStore((s) => s.setShowAddFamilyRoomModal);
  const [roomMembersTick, setRoomMembersTick] = useState(0);
  const merlinAuthEmail = useSaySeeStore((s) => s.merlinAuth?.email || '');
  const [workRoomTabsState, setWorkRoomTabsState] = useState<{
    tabs: WorkRoomHeaderTabDto[];
    activeRoomId: string;
  }>(() => getCachedWorkRoomHeaderTabs(merlinAuthEmail || undefined));
  useEffect(() => {
    setWorkRoomTabsState(getCachedWorkRoomHeaderTabs(merlinAuthEmail || undefined));
  }, [merlinAuthEmail]);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onMembersUpdated = () => setRoomMembersTick((t) => t + 1);
    const onWorkTabsChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tabs: WorkRoomHeaderTabDto[]; activeRoomId: string }>).detail;
      if (detail && Array.isArray(detail.tabs)) {
        setWorkRoomTabsState(detail);
      } else {
        setWorkRoomTabsState(getCachedWorkRoomHeaderTabs(merlinAuthEmail || undefined));
      }
    };
    window.addEventListener('ghostiRoomMembersUpdated', onMembersUpdated);
    window.addEventListener('ghosti:work-room-tabs-changed', onWorkTabsChanged);
    return () => {
      window.removeEventListener('ghostiRoomMembersUpdated', onMembersUpdated);
      window.removeEventListener('ghosti:work-room-tabs-changed', onWorkTabsChanged);
    };
  }, [merlinAuthEmail]);
  const isSharedPhotoLoungeHeader =
    activeLoungeType === 'family' ||
    activeLoungeType === 'club' ||
    activeLoungeType === 'student';
  const hasInvitedMembersInOwnRoom = useMemo(() => {
    if (!isSharedPhotoLoungeHeader || activeJoinedRoomMeta) return false;
    void roomMembersTick;
    const cachedMembers = getCachedSharedPhotoRoomMembersSync(activeSharedRoomId || '', {
      loungeType: activeLoungeType,
      familyRoom: activeFamilyRoom || '우리집',
      isJoinedOtherRoom: false,
    });
    return Boolean(cachedMembers && cachedMembers.length > 1);
  }, [
    isSharedPhotoLoungeHeader,
    activeJoinedRoomMeta,
    activeSharedRoomId,
    activeLoungeType,
    activeFamilyRoom,
    roomMembersTick,
  ]);
  const hasOwnRoomPhotosInStore =
    isSharedPhotoLoungeHeader &&
    !activeJoinedRoomMeta &&
    sharedRoomAddedPhotos.some(
      (p) =>
        !p.quarantined &&
        (p.sharedLoungeType ?? 'family') === activeLoungeType &&
        (p.sharedFamilyRoom ?? '우리집') === (activeFamilyRoom || '우리집')
    );
  const hasAnySharedRoomActivity =
    !isSharedPhotoLoungeHeader ||
    searchResults.length > 0 ||
    hasInvitedMembersInOwnRoom ||
    hasOwnRoomPhotosInStore ||
    activeOwnRoomSlots.length > 1 ||
    Boolean(activeJoinedRoomMeta) ||
    isGuestPreviewMode ||
    desktopTab !== 'dashboard' ||
    Object.keys(sharedRoomSoftDeletedMap || {}).some(
      (pid) =>
        sharedRoomAddedPhotos.some((p) => p.id === pid) ||
        sharedRoomHostPhotos.some((p) => p.id === pid)
    );

  const [showZeroBytesInfo, setShowZeroBytesInfo] = useState(false);
  const [zCoreConnected, setZCoreConnected] = useState<boolean>(() => zCoreBridge.isConnected);
  useEffect(() => {
    const sync = () => setZCoreConnected(zCoreBridge.isConnected);
    sync();
    return zCoreBridge.subscribe(sync);
  }, []);

  return (
    <>
      <header className={`sticky top-0 z-30 backdrop-blur-md ${ghostSearchWindowStage ? 'hidden' : ''}`}>
        <div className="px-3 sm:px-5 md:px-7 py-2 flex flex-col gap-2 border-b bg-white/95 border-slate-200/80">
          <div className="flex items-center justify-between gap-2 flex-nowrap min-w-0">
            {/* 좌측 */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(true)}
                title="메뉴 열기"
                className="lg:hidden w-8 h-8 rounded-lg border bg-white border-slate-200 text-slate-700 hover:bg-slate-50 flex items-center justify-center cursor-pointer shrink-0"
              >
                ☰
              </button>

              {isSidebarCollapsed && (
                <>
                  <button
                    type="button"
                    onClick={() => setIsSidebarCollapsed(false)}
                    title="사이드바 펼치기"
                    className="hidden lg:flex px-2.5 py-1 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 text-[12px] font-medium items-center gap-1 cursor-pointer shrink-0"
                  >
                    <span>☰</span>
                    <span>메뉴</span>
                  </button>
                  <GhostiBrandLogo
                    size="desktop"
                    onClick={() => {
                      setIsDeviceIntegrationOpen(false);
                      setActiveLoungeType('personal');
                      setDesktopTab('trash');
                      resetToZenCanvas();
                      scrollAppToTop();
                    }}
                    className="hidden lg:inline-flex mr-1"
                  />
                </>
              )}
              <GhostiBrandLogo
                size="mobile"
                onClick={() => {
                  setIsDeviceIntegrationOpen(false);
                  setActiveLoungeType('personal');
                  setDesktopTab('trash');
                  resetToZenCanvas();
                  scrollAppToTop();
                }}
                className="lg:hidden"
              />
            </div>

            {/* 우측 */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 ml-auto" aria-label="상단 도구 영역">
              <ZCoreManualUpdateHeaderButton />

              {zCoreConnected && (
                <div className="relative hidden md:inline-flex">
                  <button
                    type="button"
                    onClick={() => setShowZeroBytesInfo((v) => !v)}
                    title="모든 문서·사진·영상 분석은 내 PC 안에서만 처리되며 외부 서버로 파일이 단 1바이트도 전송되지 않습니다."
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0"
                  >
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                    <span>로컬 실행 중 · 파일 외부 전송: 0 bytes</span>
                  </button>
                  {showZeroBytesInfo && (
                    <div className="absolute right-0 top-full mt-2 w-80 p-3.5 rounded-xl bg-white border border-slate-200 shadow-xl z-50 text-left space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[12px] font-extrabold text-emerald-800">
                          🔒 Zero-Cloud 로컬 실행 보증
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowZeroBytesInfo(false)}
                          className="text-slate-400 hover:text-slate-700 text-xs cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                      <div className="text-[11.5px] text-slate-700 leading-relaxed space-y-1.5 break-keep">
                        <div>
                          <strong className="text-emerald-800">① 무통신 0 bytes 보장 영역</strong>
                          <p className="text-slate-600 mt-0.5">
                            내 PC 문서·사진·동영상 색인, <code>Ctrl+0</code> 귀신검색, 6대 정리 진단·실행 시 원본 파일·본문은 외부 서버로 단 1바이트도 전송되지 않습니다.
                          </p>
                        </div>
                        <div>
                          <strong className="text-slate-800">② 사용자 직접 요청 시 최소 암호화 통신</strong>
                          <p className="text-slate-600 mt-0.5">
                            AI 자유 질문 텍스트, 사진 공유방 썸네일 직접 업로드, 로그인·구독 상태 확인 시에만 해당 요청 데이터에 한해 암호화 통신합니다.
                          </p>
                        </div>
                      </div>
                      <p className="text-[11px] font-semibold text-emerald-700 leading-relaxed break-keep pt-1.5 border-t border-slate-100">
                        직접 인터넷 랜선을 뽑거나 비행기 모드를 켜고 1초 검색·보안 절전을 테스트해 보세요.
                      </p>
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('ghosti_navigate_showroom'));
                }}
                title="온보딩 가이드 보기"
                className="px-2.5 py-1 rounded-md text-[12px] font-medium text-slate-600 hover:text-slate-900 hover:bg-black/5 whitespace-nowrap transition-colors cursor-pointer shrink-0"
              >
                가이드
              </button>

              <GhostiHeaderQuickShareButton />

              <GhostiTopRightHubAnchor />
            </div>
          </div>

          {/* 모바일 빠른 전환 */}
          <nav className="grid grid-cols-2 lg:hidden gap-1">
            {MOBILE_QUICK_MENUS.map((menu) => {
              const active = resolveQuickMenuId(activeLoungeType) === menu.id;
              return (
                <button
                  key={menu.id}
                  type="button"
                  onClick={() => {
                    if (!active) setActiveLoungeType(menu.defaultLounge);
                    setIsDeviceIntegrationOpen(false);
                    setDesktopTab(menu.id === 'personal' ? 'trash' : 'dashboard');
                    resetToZenCanvas();
                  }}
                  className={`py-1.5 px-1 rounded-lg text-[12px] flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-teal-600 text-white font-semibold'
                      : 'bg-slate-100 text-slate-600 font-medium'
                  }`}
                >
                  <SidebarLineIcon kind={menu.iconKind} className="w-[13px] h-[13px] shrink-0" />
                  <span>{menu.label}</span>
                </button>
              );
            })}
          </nav>

          {resolveQuickMenuId(activeLoungeType) === 'photo_share' && (
            <div className="flex lg:hidden items-center gap-1.5 overflow-x-auto no-scrollbar">
              {PHOTO_SHARE_GROUPS.map((group) => {
                const groupActive = !activeJoinedRoomMeta && activeLoungeType === group.id;
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => {
                      if (groupActive) return;
                      selectOwnSharedRoom(group.id);
                      resetToZenCanvas();
                    }}
                    className={`px-2.5 py-1 rounded-md border text-[11.5px] shrink-0 whitespace-nowrap transition-colors cursor-pointer ${
                      groupActive
                        ? 'bg-teal-600 border-teal-600 text-white font-semibold'
                        : 'bg-white border-slate-200 text-slate-600 font-medium'
                    }`}
                  >
                    {group.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </header>

      {/* 공유 라운지 본문 상단 서브탭 (2귀신 UI와 동일한 본문 바탕색 #D8E1EC 일체화) */}
      {activeLoungeType !== 'personal' && (
        <div className="w-full bg-[#D8E1EC]">
          <div className="w-full max-w-[1320px] mx-auto px-4 sm:px-6 md:px-10 pt-3.5 pb-0 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {isSharedPhotoLoungeHeader ? (() => {
                  const activeTheme = getPhotoShareTheme(activeLoungeType);
                  if (!hasAnySharedRoomActivity) {
                    return (
                      <button
                        type="button"
                        data-create-shared-room={activeLoungeType}
                        onClick={() => useSaySeeStore.getState().requestAddMyPhotosToSharedRoom()}
                        className={`px-3.5 py-1.5 rounded-xl text-[12.5px] font-extrabold transition-all shrink-0 whitespace-nowrap cursor-pointer inline-flex items-center gap-2 active:scale-[0.98] ${activeTheme.createBtn}`}
                      >
                        <span>{activeTheme.addLabel}</span>
                        <span
                          className={`w-4.5 h-4.5 rounded-full flex items-center justify-center text-[13px] font-extrabold leading-none ${activeTheme.createBtnPlusBadge}`}
                        >
                          +
                        </span>
                      </button>
                    );
                  }
                  return (
                    <>
                      {activeOwnRoomSlots.map((slot) => {
                        const roomActive =
                          !activeJoinedRoomMeta &&
                          activeFamilyRoom === slot.id &&
                          desktopTab === 'dashboard';
                        return (
                          <button
                            key={slot.id}
                            type="button"
                            data-own-room={slot.id}
                            onClick={() => {
                              selectOwnSharedRoom(activeLoungeType, slot.id);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-[12.5px] border transition-colors shrink-0 whitespace-nowrap cursor-pointer shadow-2xs inline-flex items-center gap-1.5 ${
                              roomActive
                                ? activeTheme.activeTab
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 font-medium'
                            }`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                roomActive
                                  ? activeTheme.sidebarActiveDot
                                  : 'bg-slate-300'
                              }`}
                            />
                            <span>{slot.label}</span>
                          </button>
                        );
                      })}
                      {canAddMoreOwnRooms && !isGuestPreviewMode && (
                        <button
                          type="button"
                          onClick={() => setShowAddFamilyRoomModal(true)}
                          title={`${activeTheme.addLabel} (최대 5개)`}
                          aria-label={activeTheme.addLabel}
                          className={`px-3 py-1.5 rounded-xl text-[12px] font-extrabold transition-all shrink-0 whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 active:scale-[0.98] ${activeTheme.createBtn}`}
                        >
                          <span>{activeTheme.addLabel}</span>
                          <span
                            className={`w-4 h-4 rounded-full flex items-center justify-center text-[12px] font-extrabold leading-none ${activeTheme.createBtnPlusBadge}`}
                          >
                            +
                          </span>
                        </button>
                      )}
                    </>
                  );
                })() : (() => {
                  const workTabs = workRoomTabsState.tabs;
                  const activeWorkId = workRoomTabsState.activeRoomId;
                  const ownedWorkCount = workTabs.filter((t) => t.isMaster).length;
                  const canAddMoreWorkTeams =
                    !isGuestPreviewMode && hasAuthenticatedHubAccountSession() && ownedWorkCount < 5;
                  return (
                    <>
                      {workTabs.length > 0 ? (
                        workTabs.map((tab) => {
                          const isTabActive = tab.roomId === activeWorkId && desktopTab === 'dashboard';
                          return (
                            <button
                              key={tab.roomId}
                              type="button"
                              data-work-room-tab={tab.roomId}
                              onClick={() => {
                                setDesktopTab('dashboard');
                                requestSelectWorkRoomTab(tab.roomId);
                              }}
                              title={tab.isMaster ? '내가 방장(팀장)인 업무 공유방' : '초대받아 팀원으로 참여 중인 업무 공유방'}
                              className={`px-3 py-1.5 rounded-lg text-[12.5px] border transition-colors shrink-0 whitespace-nowrap cursor-pointer shadow-2xs inline-flex items-center gap-1.5 ${
                                isTabActive
                                  ? 'bg-teal-600 text-white border-teal-700 font-semibold'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 font-medium'
                              }`}
                            >
                              <span aria-hidden="true">{tab.isMaster ? '👑' : '🤝'}</span>
                              <span>{tab.roomTitle}</span>
                            </button>
                          );
                        })
                      ) : (
                        <button
                          type="button"
                          data-own-lounge={activeLoungeType}
                          onClick={() => {
                            setDesktopTab('dashboard');
                          }}
                          className={`px-3 py-1.5 rounded-lg text-[12.5px] border transition-colors cursor-pointer shadow-2xs inline-flex items-center gap-1.5 ${
                            !activeJoinedRoomMeta && desktopTab === 'dashboard'
                              ? 'bg-teal-600 text-white border-teal-700 font-semibold'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 font-medium'
                          }`}
                        >
                          <span>업무 공유 (S:)</span>
                        </button>
                      )}
                      {canAddMoreWorkTeams && (
                        <button
                          type="button"
                          onClick={() => {
                            setDesktopTab('dashboard');
                            requestOpenCreateWorkRoomModal();
                          }}
                          title="새 업무 공유 팀방 추가 (최대 5개)"
                          aria-label="팀 추가"
                          className="px-3 py-1.5 rounded-xl text-[12px] font-extrabold transition-all shrink-0 whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 active:scale-[0.98] bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-300 shadow-2xs"
                        >
                          <span>팀 추가</span>
                          <span className="w-4 h-4 rounded-full flex items-center justify-center text-[12px] font-extrabold leading-none bg-teal-600 text-white">
                            +
                          </span>
                        </button>
                      )}
                    </>
                  );
                })()}
              </div>

              {hasAnySharedRoomActivity && (
                <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                  {currentSubmenus
                    .filter((sub) => !(sub.id === 'trial' && isCurrentLoungeSubscribed))
                    .map((sub) => {
                      const isSubActive =
                        desktopTab === sub.id ||
                        (sub.id === 'dashboard' && desktopTab === 'trial');
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => setDesktopTab(sub.id)}
                          className={`px-3 py-1.5 rounded-lg text-[12.5px] font-medium border transition-colors whitespace-nowrap cursor-pointer shadow-2xs ${
                            isSubActive
                              ? 'bg-teal-600 text-white border-teal-700 font-semibold'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {sub.label}
                        </button>
                      );
                    })}
                </div>
              )}
            </div>

            {activeLoungeType !== 'work' && joinedSharedRooms.length > 0 && (
              <div
                aria-label="초대받은 공유방 목록"
                className="flex flex-wrap items-center gap-1.5 px-3 py-2 rounded-xl border bg-white/95 border-slate-300 shadow-2xs"
              >
                <span className="text-[12px] font-semibold text-slate-600 shrink-0 whitespace-nowrap mr-1">
                  참여 중인 초대방 ({joinedSharedRooms.length})
                </span>
                {joinedSharedRooms.map((jr) => {
                  const isJoinedActive =
                    activeJoinedRoomMeta?.roomId === jr.roomId && desktopTab === 'dashboard';
                  const shortRoomLabel =
                    jr.roomTitle.replace(/^[⛰️🎓🏠🏡🌸\s]+/u, '').trim() ||
                    (jr.loungeType === 'family'
                      ? jr.familyRoom
                      : jr.loungeType === 'club'
                      ? '동호회·모임'
                      : '동창회');
                  const jrTheme = getPhotoShareTheme(jr.loungeType);
                  return (
                    <button
                      key={jr.roomId}
                      type="button"
                      data-joined-room-id={jr.roomId}
                      onClick={() => selectJoinedSharedRoom(jr)}
                      className={`px-2.5 py-1 rounded-md text-[12px] border transition-colors shrink-0 whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
                        isJoinedActive
                          ? jrTheme.activeTab
                          : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100 font-medium'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full shrink-0 ${jrTheme.sidebarActiveDot}`} />
                      <span>
                        {jr.masterNickname} · {shortRoomLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 비로그인 초대 링크 열람 배너 */}
      {(activeLoungeType === 'family' || activeLoungeType === 'club' || activeLoungeType === 'student') &&
        isGuestPreviewMode &&
        (() => {
          const inviteMeta = readCurrentInviteDisplayMeta(activeLoungeType, activeFamilyRoom);
          return (
            <div className="w-full bg-[#D8E1EC]">
              <div className="w-full max-w-[1320px] mx-auto px-4 sm:px-6 md:px-10 pt-2">
                <div className="px-4 py-2.5 rounded-xl border bg-white border-slate-300 shadow-xs flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[12.5px] font-semibold text-slate-900">
                      {inviteMeta.inviteToken && !inviteMeta.isHostVerified && isLoadingSharedRoomPhotos && !activeSharedRoomId
                        ? `${inviteMeta.roomTitle} 불러오는 중...`
                        : `${inviteMeta.hostName} 님의 공유방 (${inviteMeta.roomTitle})`}
                    </span>
                    <span className="text-[12px] text-slate-500">
                      로그인 없이 사진을 둘러볼 수 있습니다.
                    </span>
                    {!inviteMeta.hasExplicitUrlInvite && hasAuthenticatedHubAccountSession() && (
                      <button
                        type="button"
                        onClick={() => setIsGuestPreviewMode(false)}
                        className="px-2.5 py-1 rounded-md bg-slate-50 hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11.5px] font-medium cursor-pointer"
                      >
                        내 방으로 돌아가기
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { label: '내 사진 올리기', reason: '내 사진 올리기' },
                      { label: '원본 일괄 저장', reason: '원본 일괄 저장' },
                      { label: '새 사진 알림', reason: '새 사진 알림 받기' },
                    ].map((trig) => (
                      <button
                        key={trig.label}
                        type="button"
                        onClick={() => triggerGuestJoinWall(trig.reason)}
                        className="px-2.5 py-1 rounded-md bg-slate-50 hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11.5px] font-medium cursor-pointer"
                      >
                        {trig.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
    </>
  );
};
