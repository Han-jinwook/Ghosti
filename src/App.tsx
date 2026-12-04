import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useSaySeeStore, type DesktopTab, type MobileTab } from './store/useSaySeeStore';
import type { FamilyRoomId, LoungeType } from './types/saysee';
import { playAppEnterGiggleSound } from './services/babyGhostSound';
import { hasActiveGhostiLoginSession, zCoreBridge } from './services/zCoreBridge';
import { hasAuthenticatedHubAccountSession } from './services/supabaseClient';
import {
  clearPendingQrPairCode,
  savePendingQrPairCode,
} from './services/deviceIntegrationService';
import { DesktopDashboard } from './components/DesktopDashboard';
import { GhostiHubRootProvider } from './components/GhostiHubInfraBridge';
import { OFFICIAL_LAUNCH_LIVE } from './components/showroom/showroomDataAndUtils';
import { MobileWebSmartAppBanner } from './components/MobileWebSmartAppBanner';
import { recordGhostiBetaMilestone } from './services/betaMilestoneTracker';
import { startPassportPhotoActivityWatcher } from './services/passportRegistrationFlow';
import {
  parseWorkInviteInput,
  saveActiveWorkRoomInviteMeta,
} from './services/workRoomSyncService';
import {
  isCapacitorNativeMobileRuntime,
  readNativeMobileClipboardText,
} from './services/ghostiMobileCareBridge';
import { GhostSecretaryFirstModal } from './components/GhostSecretaryFirstGuard';
import { useDashboardNavStore } from './domains/shared/dashboardNavState';
import { resolveViewportLayout, storeSharedRefs } from './store/slices/storeSharedRefs';

// [F5 초기 번들 경량화 + 백그라운드 배포 시 구 해시 청크 로드 실패(ChunkLoadError) 원천 방어]:
// 귀신검색창(?ghostSearchWindow=...)을 열어 둔 상태에서 새 버전이 배포되어 구 지연 청크가 교체되었을 때
// '일시적인 화면 표시 오류' 화면으로 튕기지 않고 1회 재시도 후 최신 번들로 즉시 무소음 전환합니다.
const EMPTY_FALLBACK_COMPONENT: React.FC<any> = () => null;

class SilentOverlayErrorBoundary extends React.Component<
  { children: React.ReactNode; resetKey?: string | number | boolean },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode; resetKey?: string | number | boolean }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: { resetKey?: string | number | boolean }): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render(): React.ReactNode {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

function isDynamicChunkLoadError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message || err || '').toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('unable to preload css') ||
    msg.includes('loading css chunk') ||
    msg.includes('loading chunk') ||
    msg.includes('chunkloaderror') ||
    msg.includes("unexpected token '<'") ||
    msg.includes('mime type') ||
    msg.includes('resolved empty export')
  );
}

function lazyWithChunkRecovery<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T | undefined }>,
  options?: { fallbackToEmptyOnFailure?: boolean }
): React.LazyExoticComponent<T> {
  const runValidatedLoader = async (): Promise<{ default: T }> => {
    const mod = await loader();
    if (
      !mod ||
      !mod.default ||
      (typeof mod.default !== 'function' && typeof mod.default !== 'object')
    ) {
      throw new Error('Failed to fetch dynamically imported module: resolved empty export');
    }
    return { default: mod.default };
  };

  return lazy(async () => {
    try {
      return await runValidatedLoader();
    } catch (firstErr) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      try {
        return await runValidatedLoader();
      } catch (secondErr) {
        if (typeof window !== 'undefined' && isDynamicChunkLoadError(secondErr)) {
          try {
            const guardKey = 'ghosti_chunk_reload_ts_v1';
            const lastTs = Number(sessionStorage.getItem(guardKey) || 0);
            if (Date.now() - lastTs > 8_000) {
              sessionStorage.setItem(guardKey, String(Date.now()));
              window.location.reload();
              return { default: EMPTY_FALLBACK_COMPONENT as unknown as T };
            }
          } catch {
            window.location.reload();
            return { default: EMPTY_FALLBACK_COMPONENT as unknown as T };
          }
        }
        if (options?.fallbackToEmptyOnFailure) {
          return { default: EMPTY_FALLBACK_COMPONENT as unknown as T };
        }
        throw secondErr;
      }
    }
  });
}

const GhostiShowroomLanding = lazyWithChunkRecovery(() =>
  import('./components/GhostiShowroomLanding').then((m) => ({ default: m?.GhostiShowroomLanding }))
);
const GhostiAdminBetaDashboard = lazyWithChunkRecovery(() =>
  import('./components/GhostiAdminBetaDashboard').then((m) => ({ default: m?.GhostiAdminBetaDashboard }))
);
const MobileAppView = lazyWithChunkRecovery(() =>
  import('./components/MobileAppView').then((m) => ({ default: m?.MobileAppView }))
);
const OnboardingModal = lazyWithChunkRecovery(
  () => import('./components/OnboardingModal').then((m) => ({ default: m?.OnboardingModal })),
  { fallbackToEmptyOnFailure: true }
);
const PhotoDetailModal = lazyWithChunkRecovery(
  () => import('./components/PhotoDetailModal').then((m) => ({ default: m?.PhotoDetailModal })),
  { fallbackToEmptyOnFailure: true }
);
if (typeof window !== 'undefined') {
  window.setTimeout(() => {
    void import('./components/PhotoDetailModal').catch(() => {});
  }, 900);
}
const PricingModal = lazyWithChunkRecovery(
  () => import('./components/PricingModal').then((m) => ({ default: m?.PricingModal })),
  { fallbackToEmptyOnFailure: true }
);
const MobileMasterPcIntroModal = lazyWithChunkRecovery(
  () => import('./components/PricingModal').then((m) => ({ default: m?.MobileMasterPcIntroModal })),
  { fallbackToEmptyOnFailure: true }
);
const LocalDocPreviewModal = lazyWithChunkRecovery(
  () => import('./components/PricingModal').then((m) => ({ default: m?.LocalDocPreviewModal })),
  { fallbackToEmptyOnFailure: true }
);
const VideoScenePreviewModal = lazyWithChunkRecovery(
  () => import('./components/PricingModal').then((m) => ({ default: m?.VideoScenePreviewModal })),
  { fallbackToEmptyOnFailure: true }
);
const FaceMemberRegistryModal = lazyWithChunkRecovery(
  () =>
    import('./components/FaceMemberRegistryModal').then((m) => ({
      default: m?.FaceMemberRegistryModal,
    })),
  { fallbackToEmptyOnFailure: true }
);
const PassportDoorplateStyleModal = lazyWithChunkRecovery(
  () =>
    import('./components/FaceMemberRegistryModal').then((m) => ({
      default: m?.PassportDoorplateStyleModal,
    })),
  { fallbackToEmptyOnFailure: true }
);
const SetupFloatingOverlayGuide = lazyWithChunkRecovery(
  () =>
    import('./components/SetupMonsterModal').then((m) => ({
      default: m?.SetupFloatingOverlayGuide,
    })),
  { fallbackToEmptyOnFailure: true }
);
const GhostCastAndLiveGlobalOverlay = lazyWithChunkRecovery(
  () =>
    import('./components/GhostCastAndLiveSystem').then((m) => ({
      default: m?.GhostCastAndLiveGlobalOverlay,
    })),
  { fallbackToEmptyOnFailure: true }
);
const FreePhotoShareOverlays = lazyWithChunkRecovery(
  () =>
    import('./domains/free_photo_share/FreePhotoShareOverlays').then((m) => ({
      default: m?.FreePhotoShareOverlays,
    })),
  { fallbackToEmptyOnFailure: true }
);
const MobileShareInviteBridgeOverlay = lazyWithChunkRecovery(
  () =>
    import('./domains/free_photo_share/MobileShareInviteBridgeOverlay').then((m) => ({
      default: m?.MobileShareInviteBridgeOverlay,
    })),
  { fallbackToEmptyOnFailure: true }
);
const MobileQrPairBridgeOverlay = lazyWithChunkRecovery(
  () =>
    import('./domains/paid_device_sync/MobileQrPairBridgeOverlay').then((m) => ({
      default: m?.MobileQrPairBridgeOverlay,
    })),
  { fallbackToEmptyOnFailure: true }
);
const MobileWorkInviteBridgeOverlay = lazyWithChunkRecovery(
  () =>
    import('./domains/paid_work_share/MobileWorkInviteBridgeOverlay').then((m) => ({
      default: m?.MobileWorkInviteBridgeOverlay,
    })),
  { fallbackToEmptyOnFailure: true }
);
const GhostPhotoOcrTeleportModal = lazyWithChunkRecovery(
  () =>
    import('./components/GhostPhotoOcrTeleportModal').then((m) => ({
      default: m?.GhostPhotoOcrTeleportModal,
    })),
  { fallbackToEmptyOnFailure: true }
);

export const App: React.FC = () => {
  const {
    layout,
    setLayout,
    initApp,
    activeLoungeType,
    desktopTab,
    mobileTab,
    activeFamilyRoom,
    activeSharedRoomId,
    activeJoinedRoomMeta,
    lastQuarantineToast,
    dismissQuarantineToast,
    lastUndoBatch,
    quarantineMoving,
    quarantineOpKind,
    quarantineRestoreScope,
    undoLastQuarantine,
    dismissUndoBatch,
    selectedPhoto,
    setSelectedPhoto,
    selectedVideoModal,
    setSelectedVideoModal,
    selectedDocModal,
    setSelectedDocModal,
    showProModal,
    setShowProModal,
    showSetupMonsterModal,
    setShowSetupMonsterModal,
    showOnboarding,
    setShowOnboarding,
    showFaceRegistryModal,
    setShowFaceRegistryModal,
    doorplatePickerClusterId,
    setDoorplatePickerClusterId,
    showSharedPhotoUploadModal,
    showRenameSharedRoomModal,
    showAddFamilyRoomModal,
    guestJoinWallReason,
  } = useSaySeeStore();
  const { ocrModalPhoto, setOcrModalPhoto } = useDashboardNavStore();

  // [3귀신 시크릿 창 초대 링크 0.5초 초고속 진입]:
  // lazy 청크(<FreePhotoShareOverlays />) 다운로드 완료를 기다리지 않고 App 마운트 직후 0ms에
  // 공유방 초대 RPC(applyShareInviteDeepLink)를 최우선 발사합니다.
  useEffect(() => {
    if (typeof window === 'undefined' || isCapacitorNativeMobileRuntime()) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const isShortPhotoInvitePath = /^\/p\/[A-Za-z0-9_-]{8,64}/i.test(window.location.pathname);
      const urlHasInviteParam =
        isShortPhotoInvitePath || params.has('invite') || params.has('inviteToken') || params.has('token');
      if (!urlHasInviteParam || params.has('workRoom')) return;
      const hasRealToken = Boolean(
        isShortPhotoInvitePath || (params.get('inviteToken') || params.get('token') || '').trim()
      );
      if (hasRealToken || !hasAuthenticatedHubAccountSession()) {
        const w = window as unknown as { __GHOSTI_BOOT_INVITE_HREF__?: string };
        if (w.__GHOSTI_BOOT_INVITE_HREF__ !== window.location.href) {
          w.__GHOSTI_BOOT_INVITE_HREF__ = window.location.href;
          void useSaySeeStore
            .getState()
            .applyShareInviteDeepLink(window.location.href, { fromNativeApp: false });
        }
      }
    } catch {
      /* ignore */
    }
  }, []);

  // [D-35] 🪪 여권 조용한 등록: 사진 활동(검색·사진 추가) 감지기 1회 기동 (날짜 고정 없이 활동 직후 1번만 질문)
  useEffect(() => {
    startPassportPhotoActivityWatcher();
  }, []);

  // [자체 무료 모바일 웹 OTA 부팅 확정]: 네이티브 앱에서 React UI가 정상 마운트되면 현재 OTA 번들을 정상 확정(자동 롤백 방지)
  useEffect(() => {
    if (!isCapacitorNativeMobileRuntime()) return;
    void import('./services/ghostiMobileCareBridge')
      .then((m) => m.confirmMobileWebOtaBoot())
      .catch(() => {});
  }, []);

  // 뷰포트 크기·회전 변경 시 PC ↔ 모바일 레이아웃 실시간 반응형 동기화 (?ghostSearchWindow 제외)
  const [isLandscapeCompact, setIsLandscapeCompact] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.innerWidth > window.innerHeight && window.innerHeight <= 540
      : false
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncViewportLayout = () => {
      const next = resolveViewportLayout();
      if (useSaySeeStore.getState().layout !== next) {
        setLayout(next);
      }
      setIsLandscapeCompact(window.innerWidth > window.innerHeight && window.innerHeight <= 540);
    };
    syncViewportLayout();
    window.addEventListener('resize', syncViewportLayout, { passive: true });
    window.addEventListener('orientationchange', syncViewportLayout, { passive: true });
    return () => {
      window.removeEventListener('resize', syncViewportLayout);
      window.removeEventListener('orientationchange', syncViewportLayout);
    };
  }, [setLayout]);

  // 모바일 뒤로가기(Hardware Back Button / History PopState) 시 앱 자체가 꺼지지 않고 열려 있는 상세보기 모달만 닫히도록 방어
  const hasAnyModalOpen = Boolean(
    selectedPhoto ||
      selectedVideoModal ||
      selectedDocModal ||
      showProModal ||
      showSetupMonsterModal ||
      showOnboarding ||
      showFaceRegistryModal ||
      doorplatePickerClusterId ||
      showSharedPhotoUploadModal ||
      showRenameSharedRoomModal ||
      showAddFamilyRoomModal ||
      guestJoinWallReason ||
      ocrModalPhoto
  );

  // 안드로이드 네이티브(MainActivity OnBackPressedCallback)에서 직접 호출하는 전역 뒤로가기 핸들러
  // (@capacitor/app 미설치 환경에서도 하드웨어/제스처 뒤로가기 시 앱 종료 대신 모달 닫기 -> 탭 복귀 순으로 안전하게 처리)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleNativeBack = (): boolean => {
      const st = useSaySeeStore.getState();
      const navSt = useDashboardNavStore.getState();
      let closedModal = false;
      if (navSt.ocrModalPhoto) {
        navSt.setOcrModalPhoto(null);
        closedModal = true;
      } else if (st.selectedPhoto) {
        st.setSelectedPhoto(null);
        closedModal = true;
      } else if (st.selectedVideoModal) {
        st.setSelectedVideoModal(null);
        closedModal = true;
      } else if (st.selectedDocModal) {
        st.setSelectedDocModal(null);
        closedModal = true;
      } else if (st.showSharedPhotoUploadModal) {
        st.setShowSharedPhotoUploadModal(false);
        closedModal = true;
      } else if (st.showRenameSharedRoomModal) {
        st.setShowRenameSharedRoomModal(false);
        closedModal = true;
      } else if (st.showAddFamilyRoomModal) {
        st.setShowAddFamilyRoomModal(false);
        closedModal = true;
      } else if (st.showFaceRegistryModal) {
        st.setShowFaceRegistryModal(false);
        closedModal = true;
      } else if (st.doorplatePickerClusterId) {
        st.setDoorplatePickerClusterId(null);
        closedModal = true;
      } else if (st.showProModal) {
        st.setShowProModal(false);
        closedModal = true;
      } else if (st.showSetupMonsterModal) {
        st.setShowSetupMonsterModal(false);
        closedModal = true;
      } else if (st.showOnboarding) {
        st.setShowOnboarding(false);
        closedModal = true;
      } else if (st.guestJoinWallReason) {
        useSaySeeStore.setState({ guestJoinWallReason: null });
        closedModal = true;
      }
      if (closedModal) {
        try {
          if (window.history.state?.ghostiModalOpen) {
            window.history.replaceState(
              { ...(window.history.state || {}), ghostiModalOpen: false },
              ''
            );
          }
        } catch {
          /* ignore */
        }
        return true;
      }
      if (st.activeLoungeType !== 'personal' || st.mobileTab !== 'trash') {
        useSaySeeStore.setState({
          activeLoungeType: 'personal',
          desktopTab: 'trash',
          mobileTab: 'trash',
        });
        return true;
      }
      return false;
    };
    (window as unknown as { __ghostiHandleNativeBack?: () => boolean }).__ghostiHandleNativeBack =
      handleNativeBack;
    return () => {
      delete (window as unknown as { __ghostiHandleNativeBack?: () => boolean })
        .__ghostiHandleNativeBack;
    };
  }, []);

  // [2귀신] 웹 화면(사진·동영상·문서 카드 포함) 어디서든 Ctrl+우클릭 시 브라우저 기본 우클릭 메뉴가 먼저 뜨지 않도록 전역 선차단
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const blockCtrlContextMenu = (e: MouseEvent) => {
      if (e.ctrlKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
      }
    };
    window.addEventListener('contextmenu', blockCtrlContextMenu, { capture: true });
    return () => {
      window.removeEventListener('contextmenu', blockCtrlContextMenu, { capture: true });
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !hasAnyModalOpen) return;
    let pushedByEffect = false;
    try {
      if (!window.history.state?.ghostiModalOpen) {
        window.history.pushState({ ...(window.history.state || {}), ghostiModalOpen: true }, '');
        pushedByEffect = true;
      }
    } catch {
      // ignore
    }

    const handlePopState = () => {
      const st = useSaySeeStore.getState();
      const navSt = useDashboardNavStore.getState();
      if (navSt.ocrModalPhoto) navSt.setOcrModalPhoto(null);
      if (st.selectedPhoto) st.setSelectedPhoto(null);
      if (st.selectedVideoModal) st.setSelectedVideoModal(null);
      if (st.selectedDocModal) st.setSelectedDocModal(null);
      if (st.showProModal) st.setShowProModal(false);
      if (st.showSetupMonsterModal) st.setShowSetupMonsterModal(false);
      if (st.showOnboarding) st.setShowOnboarding(false);
      if (st.showFaceRegistryModal) st.setShowFaceRegistryModal(false);
      if (st.doorplatePickerClusterId) st.setDoorplatePickerClusterId(null);
      if (st.showSharedPhotoUploadModal) st.setShowSharedPhotoUploadModal(false);
      if (st.showRenameSharedRoomModal) st.setShowRenameSharedRoomModal(false);
      if (st.showAddFamilyRoomModal) st.setShowAddFamilyRoomModal(false);
      if (st.guestJoinWallReason) useSaySeeStore.setState({ guestJoinWallReason: null });
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (pushedByEffect && window.history.state?.ghostiModalOpen) {
        try {
          window.history.replaceState(
            { ...(window.history.state || {}), ghostiModalOpen: false },
            ''
          );
        } catch {
          // ignore
        }
      }
    };
  }, [hasAnyModalOpen]);

  // 오직 현재 URL 뒤에 `?dev=true`가 붙어 있거나 로컬호스트이거나 Capacitor 네이티브 스토어 앱일 때 워크스페이스 권한 부여
  const [isDevAuthorized] = useState<boolean>(() => {
    try {
      const isNative = Boolean(
        (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
      );
      if (isNative) {
        return true;
      }
      const params = new URLSearchParams(window.location.search);
      if (
        params.get('dev') === 'true' ||
        params.get('storeApp') === '1' ||
        Boolean(params.get('ghostSearchWindow')) ||
        params.get('preview') === 'legacy' ||
        params.get('preview') === 'guest' ||
        params.has('invite') ||
        params.has('inviteToken') ||
        params.has('workRoom') ||
        params.has('pairCode')
      ) {
        return true;
      }
      if (
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1'
      ) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  });

  // [라우팅 잠금 철칙]:
  // 1) `https://ghosti.sundreamer.app/` (일반 루트 접속) ➔ 무조건 온보딩 대문('showroom')만 노출
  // 2) `https://ghosti.sundreamer.app/?dev=true`, 로컬 개발 환경, 또는 Capacitor 네이티브 앱 ➔ 내부 워크스페이스('workspace') 진입
  const [viewMode, setViewMode] = useState<'showroom' | 'workspace'>(() => {
    try {
      const isNative = Boolean(
        (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
      );
      if (isNative) {
        return 'workspace';
      }
      const params = new URLSearchParams(window.location.search);
      const isShortPhotoInvitePath = /^\/p\/[A-Za-z0-9_-]{8,64}/i.test(window.location.pathname);
      const hasWorkRoomOrInvite =
        isShortPhotoInvitePath ||
        params.has('workRoom') ||
        params.has('inviteToken') ||
        params.has('invite') ||
        params.has('pairCode');
      const fromParam = (params.get('from') || '').toLowerCase();
      const isPaidLandingEntry =
        !hasWorkRoomOrInvite &&
        (fromParam === 'b2b' ||
          fromParam === 'pro' ||
          /[?&]from=(b2b|pro)\b/i.test(window.location.href) ||
          window.location.hash === '#work-share');
      if (params.get('view') === 'showroom' || isPaidLandingEntry) {
        return 'showroom';
      }
      if (
        isShortPhotoInvitePath ||
        params.get('dev') === 'true' ||
        params.get('storeApp') === '1' ||
        Boolean(params.get('ghostSearchWindow')) ||
        params.get('preview') === 'legacy' ||
        params.get('preview') === 'guest' ||
        params.has('invite') ||
        params.has('inviteToken') ||
        params.has('workRoom') ||
        params.has('pairCode')
      ) {
        return 'workspace';
      }
      const hasWorkspaceRouteParams = Boolean(params.get('lounge')) || Boolean(params.get('tab'));
      if (
        hasWorkspaceRouteParams &&
        (OFFICIAL_LAUNCH_LIVE ||
          isDevAuthorized ||
          Boolean(sessionStorage.getItem('ghosti_active_invite_token')) ||
          sessionStorage.getItem('ghosti_entered_from_showroom') === '1' ||
          localStorage.getItem('ghosti_onboarding_completed') === 'true')
      ) {
        return 'workspace';
      }
      if (
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1'
      ) {
        return 'workspace';
      }
      if (!OFFICIAL_LAUNCH_LIVE) {
        return 'showroom';
      }
      // [기능명세 1030-1032 · Seamless Auto-Bypass] 정식 출시 후 로그인 세션이 있거나 온보딩을 마친 재방문자는
      // 순수 루트 접속이어도 쇼룸을 건너뛰고 첫 렌더부터 본진 워크스페이스로 직행 (쇼룸 깜빡임 0)
      // — 명시적 ?view=showroom / B2B 유입(?from=b2b, #work-share)일 때만 쇼룸을 보여준다
      const wantsShowroomExplicitly =
        params.get('view') === 'showroom' ||
        params.get('from') === 'b2b' ||
        params.get('from') === 'pro' ||
        window.location.hash === '#work-share';
      if (
        !wantsShowroomExplicitly &&
        (hasActiveGhostiLoginSession() || localStorage.getItem('ghosti_onboarding_completed') === 'true')
      ) {
        return 'workspace';
      }
      // [라우팅 잠금 철칙 1 준수 — 출시 전]:
      // ?lounge=... 또는 ?tab=... 파라미터가 없는 순수 루트 접속 시, 재방문 조건이 아니면 온보딩 첫 화면('showroom')을 먼저 노출합니다.
    } catch {
      // ignore
    }
    return 'showroom';
  });

  // ─────────────────────────────────────────────────────────────
  // 🧭 [PC·안드로이드·아이폰 통합 브라우저 히스토리(뒤로가기/앞으로가기) 라우터]
  // - 메뉴/탭 전환 시 window.history.pushState 및 URL(?lounge=...&tab=...) 동기화
  // - 뒤로가기 시 구글 첫 화면으로 튕기거나 안드로이드에서 창이 닫히는 현상 원천 차단
  // - 아이폰 Safari에서 뒤로가기(<)·앞으로가기(>) 버튼 즉시 활성화 및 페이지 복원 보장
  // ─────────────────────────────────────────────────────────────
  const isApplyingPopStateRef = useRef(false);
  const isHistoryInitializedRef = useRef(false);
  const lastPushedNavKeyRef = useRef('');

  const buildNavUrl = (nav: {
    viewMode: 'showroom' | 'workspace';
    lounge: LoungeType;
    desktopTab: DesktopTab;
    familyRoom: FamilyRoomId;
    joinedRoomId?: string | null;
  }): string => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (nav.viewMode === 'showroom') {
        params.delete('view');
        params.delete('lounge');
        params.delete('tab');
        params.delete('room');
        params.delete('roomId');
      } else {
        params.delete('view');
        params.set('lounge', nav.lounge);
        params.set('tab', nav.desktopTab);
        if (nav.lounge === 'family') {
          params.set('room', nav.familyRoom);
        } else {
          params.delete('room');
        }
        const isSharedPhoto =
          nav.lounge === 'family' || nav.lounge === 'club' || nav.lounge === 'student';
        const cleanJoinedRoomId = (nav.joinedRoomId || '').trim();
        if (isSharedPhoto && cleanJoinedRoomId) {
          params.set('roomId', cleanJoinedRoomId);
        } else {
          params.delete('roomId');
        }
        // 정식 로그인 세션에서 토큰 없는 구형 ?invite=... 또는 ?preview=guest가 URL에 잔류해 새로고침 시 내 방을 가리는 현상 방지
        const hasRealInviteToken = Boolean(
          (params.get('inviteToken') || params.get('token') || '').trim()
        );
        const hasWorkRoomInvite = Boolean((params.get('workRoom') || '').trim());
        if (nav.lounge !== 'work' && hasWorkRoomInvite) {
          params.delete('workRoom');
          params.delete('host');
          params.delete('title');
          if (!params.has('invite')) {
            params.delete('inviteToken');
            params.delete('token');
          }
        }
        const isAuthedSession = hasAuthenticatedHubAccountSession();
        if (
          (isAuthedSession && nav.lounge === 'personal') ||
          (isAuthedSession && nav.lounge === 'work' && !hasWorkRoomInvite) ||
          (isAuthedSession && !hasRealInviteToken) ||
          (!isAuthedSession && !hasRealInviteToken && nav.lounge === 'personal')
        ) {
          params.delete('invite');
          params.delete('host');
          if (nav.lounge === 'personal') {
            params.delete('inviteToken');
          }
          if (params.get('preview') === 'guest') {
            params.delete('preview');
          }
        }
      }
      const qs = params.toString();
      return `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash || ''}`;
    } catch {
      return window.location.href;
    }
  };

  const desktopTabToMobileTab = (dt: DesktopTab): MobileTab =>
    dt === 'trial'
      ? 'trial'
      : dt === 'dashboard'
      ? 'search'
      : dt === 'trash'
      ? 'trash'
      : dt === 'share'
      ? 'share'
      : 'settings';

  const normalizeFamilyRoomParam = (raw: string | null | undefined): FamilyRoomId | null => {
    if (!raw) return null;
    const v = raw.trim();
    if (v === '본가(친가)' || v === 'parents' || v === 'family_parents' || v.includes('본가') || v.includes('친가')) return '본가(친가)';
    if (v === '처가(친정)' || v === 'inlaws' || v === 'family_inlaws' || v.includes('처가') || v.includes('친정')) return '처가(친정)';
    if (v === '우리집' || v === 'home' || v === 'family_home' || v.startsWith('family')) return '우리집';
    return null;
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // 1) 초기 진입 또는 외부 페이지(구글 등)에서 앞으로가기/뒤로가기로 복귀 시 URL·history.state에서 정확한 페이지 복원
    try {
      const savedNav = window.history.state?.ghostiNav;
      const params = new URLSearchParams(window.location.search);
      const hasInviteLink = params.has('invite') || params.has('inviteToken');
      const hasWorkRoomLink = params.has('workRoom');
      const rawPairCode = (params.get('pairCode') || '').replace(/\D/g, '').slice(0, 6);
      const hasPairCodeLink = rawPairCode.length === 6 || params.has('pairCode');
      if (rawPairCode.length === 6) {
        savePendingQrPairCode(rawPairCode);
        try {
          sessionStorage.setItem('ghosti_expand_device_sync_once', '1');
          sessionStorage.setItem('ghosti_entered_from_showroom', '1');
        } catch {
          /* ignore */
        }
      }
      const inviteVal = params.get('invite') || '';
      const urlLounge = params.get('lounge') as LoungeType | null;
      const urlTab = params.get('tab') as DesktopTab | null;
      const urlRoom = normalizeFamilyRoomParam(params.get('room') || inviteVal);
      const urlView = params.get('view') as 'showroom' | 'workspace' | null;

      const defaultInviteLounge: LoungeType = hasWorkRoomLink
        ? 'work'
        : inviteVal.startsWith('club')
        ? 'club'
        : inviteVal.startsWith('student') || inviteVal.startsWith('alumni')
        ? 'student'
        : 'family';

      const isNativeBoot = Boolean(
        (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
      );
      const isCleanNativeBoot =
        isNativeBoot && !hasInviteLink && !hasWorkRoomLink && !hasPairCodeLink && !urlLounge && !urlTab;
      if (isCleanNativeBoot) {
        try {
          sessionStorage.removeItem('ghosti_active_invite_room');
          sessionStorage.removeItem('ghosti_active_invite_token');
          localStorage.removeItem('ghosti_joined_invite_room_v1');
        } catch {
          /* ignore */
        }
      }

      const targetLounge: LoungeType =
        hasInviteLink || hasWorkRoomLink
          ? defaultInviteLounge
          : hasPairCodeLink || isCleanNativeBoot
          ? 'personal'
          : urlLounge && ['personal', 'family', 'club', 'student', 'work'].includes(urlLounge)
            ? urlLounge
            : savedNav?.lounge || useSaySeeStore.getState().activeLoungeType;
      const targetDesktopTab: DesktopTab =
        hasInviteLink || hasWorkRoomLink
          ? 'dashboard'
          : hasPairCodeLink
          ? 'sync'
          : isCleanNativeBoot
          ? 'trash'
          : urlTab &&
              ['trial', 'dashboard', 'trash', 'share', 'settings', 'sync', 'superpower_dojo', 'search_dojo'].includes(urlTab)
            ? urlTab
            : savedNav?.desktopTab || useSaySeeStore.getState().desktopTab;
      const targetMobileTab: MobileTab =
        hasInviteLink || hasWorkRoomLink || hasPairCodeLink
          ? 'search'
          : isCleanNativeBoot
          ? 'trash'
          : savedNav?.mobileTab || desktopTabToMobileTab(targetDesktopTab);
      const urlRoomId =
        (params.get('roomId') || '').trim() ||
        (typeof savedNav?.joinedRoomId === 'string' ? savedNav.joinedRoomId.trim() : '') ||
        null;
      const targetRoom: FamilyRoomId =
        urlRoom ||
        normalizeFamilyRoomParam(savedNav?.familyRoom) ||
        useSaySeeStore.getState().activeFamilyRoom ||
        '우리집';
      const isB2bUrl =
        !hasWorkRoomLink &&
        !hasInviteLink &&
        !hasPairCodeLink &&
        (params.get('from') === 'b2b' ||
          /[?&]from=b2b\b/i.test(window.location.href) ||
          window.location.hash === '#work-share');
      const isNativeRuntime = Boolean(
        (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
      );
      const isLocalhostRuntime =
        window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      const canAutoBypassToWorkspace =
        OFFICIAL_LAUNCH_LIVE &&
        (hasActiveGhostiLoginSession() ||
          localStorage.getItem('ghosti_onboarding_completed') === 'true');
      const hasExplicitWorkspaceUrl = Boolean(
        isNativeRuntime ||
          isLocalhostRuntime ||
          params.get('storeApp') === '1' ||
          params.get('ghostSearchWindow') ||
          params.get('preview') === 'legacy' ||
          params.get('preview') === 'guest' ||
          urlLounge ||
          urlTab ||
          hasInviteLink ||
          hasWorkRoomLink ||
          hasPairCodeLink ||
          params.get('dev') === 'true' ||
          canAutoBypassToWorkspace
      );
      const targetView: 'showroom' | 'workspace' =
        !isNativeRuntime &&
        params.get('storeApp') !== '1' &&
        !hasPairCodeLink &&
        (urlView === 'showroom' || isB2bUrl || !hasExplicitWorkspaceUrl)
          ? 'showroom'
          : hasPairCodeLink
          ? 'workspace'
          : savedNav?.viewMode || (canAutoBypassToWorkspace ? 'workspace' : viewMode);

      if (rawPairCode.length === 6 && !hasAuthenticatedHubAccountSession()) {
        useSaySeeStore.setState({
          lastQuarantineToast:
            'QR 연결 준비가 완료되었습니다. PC와 같은 이메일로 로그인하면 기기 연결이 완료됩니다.',
        });
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('openLoginModal'));
        }, 250);
      }

      isApplyingPopStateRef.current = true;
      if (targetView !== viewMode) {
        setViewMode(targetView);
      }
      if (urlRoomId) {
        storeSharedRefs.activeSharedRoomId = urlRoomId;
      }
      const curStore = useSaySeeStore.getState();
      const restoredJoinedMeta = urlRoomId
        ? curStore.activeJoinedRoomMeta?.roomId === urlRoomId
          ? curStore.activeJoinedRoomMeta
          : curStore.joinedSharedRooms.find((r) => r.roomId === urlRoomId) || null
        : null;
      useSaySeeStore.setState({
        activeLoungeType: targetLounge,
        desktopTab: targetDesktopTab,
        mobileTab: targetMobileTab,
        activeFamilyRoom: targetRoom,
        ...(urlRoomId
          ? {
              activeSharedRoomId: urlRoomId,
              ...(restoredJoinedMeta ? { activeJoinedRoomMeta: restoredJoinedMeta } : {}),
            }
          : {}),
      });

      const initialNav = {
        viewMode: targetView,
        lounge: targetLounge,
        desktopTab: targetDesktopTab,
        mobileTab: targetMobileTab,
        familyRoom: targetRoom,
        joinedRoomId: urlRoomId,
      };
      const initKey = `${initialNav.viewMode}:${initialNav.lounge}:${initialNav.desktopTab}:${initialNav.familyRoom}:${initialNav.joinedRoomId || ''}`;
      lastPushedNavKeyRef.current = initKey;

      // 루트 가드 엔트리(ghostiRootGuard) + 현재 엔트리(ghostiActiveEntry) 이중 구성:
      // - 초대 링크 진입 시 replaceState가 초대 파라미터/처가 방을 덮어쓰지 않도록 루트 가드 URL을 순수 홈 URL로 분리
      const initUrl = buildNavUrl(initialNav);
      if (!window.history.state?.ghostiNav) {
        const rootHomeNav = {
          viewMode: (targetView === 'showroom' ? 'showroom' : 'workspace') as 'showroom' | 'workspace',
          lounge: 'personal' as LoungeType,
          desktopTab: 'trash' as DesktopTab,
          mobileTab: 'trash' as MobileTab,
          familyRoom: '우리집' as FamilyRoomId,
          joinedRoomId: null as string | null,
        };
        const cleanRootGuardUrl =
          rootHomeNav.viewMode === 'showroom'
            ? window.location.pathname
            : `${window.location.pathname}?lounge=personal&tab=trash`;
        window.history.replaceState(
          { ...(window.history.state || {}), ghostiRootGuard: true, ghostiNav: rootHomeNav },
          '',
          cleanRootGuardUrl
        );
        window.history.pushState(
          { ...(window.history.state || {}), ghostiRootGuard: false, ghostiActiveEntry: true, ghostiNav: initialNav },
          '',
          initUrl
        );
      } else {
        window.history.replaceState(
          { ...(window.history.state || {}), ghostiNav: initialNav },
          '',
          initUrl
        );
      }
    } catch {
      // ignore
    } finally {
      isHistoryInitializedRef.current = true;
      window.setTimeout(() => {
        isApplyingPopStateRef.current = false;
      }, 0);
    }

    const onNavPopState = (event: PopStateEvent) => {
      const st = useSaySeeStore.getState();
      const navSt = useDashboardNavStore.getState();
      const modalWasOpen = Boolean(
        st.selectedPhoto ||
          st.selectedVideoModal ||
          st.selectedDocModal ||
          st.showProModal ||
          st.showSetupMonsterModal ||
          st.showOnboarding ||
          st.showFaceRegistryModal ||
          st.doorplatePickerClusterId ||
          st.showSharedPhotoUploadModal ||
          st.showRenameSharedRoomModal ||
          st.showAddFamilyRoomModal ||
          st.guestJoinWallReason ||
          navSt.ocrModalPhoto
      );
      if (modalWasOpen) {
        return;
      }

      const stateObj = event.state || {};
      const nav = stateObj.ghostiNav;
      const params = new URLSearchParams(window.location.search);
      const fallbackLounge = (params.get('lounge') as LoungeType) || 'personal';
      const fallbackTab = (params.get('tab') as DesktopTab) || 'trash';
      const fallbackRoom = normalizeFamilyRoomParam(params.get('room') || params.get('invite')) || '우리집';
      const fallbackView =
        params.get('view') === 'showroom' || (!OFFICIAL_LAUNCH_LIVE && !isDevAuthorized)
          ? 'showroom'
          : 'workspace';

      const targetNav = nav || {
        viewMode: fallbackView,
        lounge: fallbackLounge,
        desktopTab: fallbackTab,
        mobileTab: desktopTabToMobileTab(fallbackTab),
        familyRoom: fallbackRoom,
      };

      isApplyingPopStateRef.current = true;
      if (targetNav.viewMode === 'showroom') {
        try {
          sessionStorage.setItem('ghosti_entered_showroom_from_app', '1');
        } catch {}
      }
      setViewMode(targetNav.viewMode === 'showroom' ? 'showroom' : 'workspace');
      useSaySeeStore.setState({
        activeLoungeType: targetNav.lounge,
        desktopTab: targetNav.desktopTab,
        mobileTab: targetNav.mobileTab || desktopTabToMobileTab(targetNav.desktopTab),
        activeFamilyRoom: normalizeFamilyRoomParam(targetNav.familyRoom) || '우리집',
      });
      lastPushedNavKeyRef.current = `${targetNav.viewMode}:${targetNav.lounge}:${targetNav.desktopTab}:${targetNav.familyRoom}`;

      // 만약 루트 가드(ghostiRootGuard)까지 뒤로 왔다면, 구글 첫 화면으로 나가거나 안드로이드 창이 닫히지 않도록 안전하게 루트 엔트리를 재장전
      if (stateObj.ghostiRootGuard) {
        try {
          window.history.pushState(
            { ghostiRootGuard: false, ghostiActiveEntry: true, ghostiNav: targetNav },
            '',
            buildNavUrl(targetNav)
          );
        } catch {
          // ignore
        }
      }

      window.setTimeout(() => {
        isApplyingPopStateRef.current = false;
      }, 0);
    };

    window.addEventListener('popstate', onNavPopState);
    return () => window.removeEventListener('popstate', onNavPopState);
  }, []);

  const merlinAuthEmail = useSaySeeStore((s) => s.merlinAuth?.email || '');
  const activeSearchQuery = useSaySeeStore((s) => s.activeQuery || '');

  // [VIP 베타 참여자 자동 로그 집계]: 로그인 + PC 엔진 연결 + 무료 3대장(귀신비서·귀신검색·사진공유) 각 1회 완료 자동 기록
  useEffect(() => {
    if (!merlinAuthEmail) return;
    void recordGhostiBetaMilestone('login', { email: merlinAuthEmail });
    if (zCoreBridge.isConnected) {
      void recordGhostiBetaMilestone('zcore_connected', { email: merlinAuthEmail });
    }
    const onZCoreConnected = () => {
      void recordGhostiBetaMilestone('zcore_connected', { email: merlinAuthEmail });
    };
    window.addEventListener('zCoreConnected', onZCoreConnected);
    return () => window.removeEventListener('zCoreConnected', onZCoreConnected);
  }, [merlinAuthEmail]);

  useEffect(() => {
    if (!merlinAuthEmail || viewMode !== 'workspace') return;
    if (activeLoungeType === 'family' || activeLoungeType === 'club' || activeLoungeType === 'student') {
      void recordGhostiBetaMilestone('free3_photo_share', {
        email: merlinAuthEmail,
        meta: { lounge: activeLoungeType },
      });
    }
  }, [merlinAuthEmail, viewMode, activeLoungeType]);

  useEffect(() => {
    if (!merlinAuthEmail || viewMode !== 'workspace') return;
    if (desktopTab === 'dashboard' && activeSearchQuery.trim().length > 0) {
      void recordGhostiBetaMilestone('free2_search', { email: merlinAuthEmail });
    }
  }, [merlinAuthEmail, viewMode, desktopTab, activeSearchQuery]);

  // 2) 유저가 앱 내 탭/라운지/대문을 전환할 때마다 히스토리 스택에 pushState 기록 + Z-코어 전역 라우트 스냅샷 동기화
  useEffect(() => {
    if (typeof window === 'undefined') return;
    (window as unknown as { __GHOSTI_ACTIVE_ROUTE__?: unknown }).__GHOSTI_ACTIVE_ROUTE__ = {
      viewMode,
      lounge: activeLoungeType,
      desktopTab,
      mobileTab,
    };
    if (!isHistoryInitializedRef.current) return;
    if (isApplyingPopStateRef.current) return;

    const currentUrlRoomId = (new URLSearchParams(window.location.search).get('roomId') || '').trim();
    const nextJoinedRoomId =
      activeJoinedRoomMeta?.roomId ||
      (activeSharedRoomId && currentUrlRoomId && activeSharedRoomId === currentUrlRoomId
        ? activeSharedRoomId
        : null);
    const nextNav = {
      viewMode,
      lounge: activeLoungeType,
      desktopTab,
      mobileTab,
      familyRoom: activeFamilyRoom,
      joinedRoomId: nextJoinedRoomId,
    };
    const nextKey = `${nextNav.viewMode}:${nextNav.lounge}:${nextNav.desktopTab}:${nextNav.familyRoom}:${nextNav.joinedRoomId || ''}`;
    if (nextKey === lastPushedNavKeyRef.current) return;
    lastPushedNavKeyRef.current = nextKey;

    try {
      window.history.pushState(
        {
          ...(window.history.state || {}),
          ghostiRootGuard: false,
          ghostiActiveEntry: true,
          ghostiNav: nextNav,
        },
        '',
        buildNavUrl(nextNav)
      );
    } catch {
      // ignore
    }
  }, [viewMode, activeLoungeType, desktopTab, mobileTab, activeFamilyRoom, activeSharedRoomId, activeJoinedRoomMeta]);

  const handleEnterWorkspace = (forceAllow = false) => {
    if (!OFFICIAL_LAUNCH_LIVE && !isDevAuthorized && !forceAllow) {
      return;
    }
    playAppEnterGiggleSound(true);
    try {
      localStorage.setItem('ghosti_onboarding_completed', 'true');
      localStorage.setItem('ghosti_view_mode', 'workspace');
      sessionStorage.setItem('ghosti_entered_from_showroom', '1');
      sessionStorage.removeItem('ghosti_entered_showroom_from_app');
    } catch {}
    setViewMode('workspace');
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  };

  // 워크스페이스 내부 상단 헤더의 [🏠 공식 쇼룸 대문] 또는 귀신비서 [온보딩 체험관 구경하기]를 눌렀을 때 해당 세션에서 대문 열람
  // (단, ghosti_onboarding_completed는 유지되므로 다음 날 앱에 재접속할 때는 다시 자동으로 워크스페이스로 직행)
  const handleEnterShowroom = () => {
    // 모바일 스토어 심사 클린 모드(Capacitor 네이티브 / ?storeApp=1)에서는 요금표·PC .zip 다운로드가 있는 웹 쇼룸으로 이탈 차단(Anti-Steering)
    if (useSaySeeStore.getState().isStoreAppMode) {
      return;
    }
    try {
      sessionStorage.setItem('ghosti_entered_showroom_from_app', '1');
    } catch {}
    setViewMode('showroom');
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  };

  useEffect(() => {
    const onGoShowroom = () => handleEnterShowroom();
    const onGoWorkspace = () => handleEnterWorkspace();
    const onMerlinLoggedIn = () => {
      // ⚠️ [온보딩 자동 이탈 원천 차단]:
      // HubProvider.refreshSession()은 초기 진입 비동기 세션 확인, 5분 경과 후 창 포커스 복귀(focus/visibilitychange),
      // 타 탭 로컬스토리지 동기화(storage) 때마다 백그라운드에서 'merlinLoggedIn' 이벤트를 발행합니다.
      // 여기서 setViewMode('workspace')를 호출하면 온보딩 페이지를 가만히 보고 있던 유저가 아무것도 누르지 않았는데
      // 본 웹 귀신비서(tab=trash) 페이지로 강제 pushState 이동되므로, 워크스페이스 진입은 오직 명시적 버튼 클릭(handleEnterWorkspace)으로만 전환합니다.
      if (hasActiveGhostiLoginSession()) {
        void zCoreBridge.checkHealth(false);
      }
    };
    window.addEventListener('ghosti_navigate_showroom', onGoShowroom);
    window.addEventListener('ghosti_navigate_workspace', onGoWorkspace);
    window.addEventListener('merlinLoggedIn', onMerlinLoggedIn);

    // [네이티브 Android/iOS 앱 QR 스캔 · 업무 공유방(S:) 초대 App Links / Universal Links 딥링크 즉시 바인딩]
    let capUrlOpenHandle: { remove?: () => Promise<void> | void } | null = null;
    const handleIncomingNativeWorkUrl = (rawUrl?: string | null): boolean => {
      if (!rawUrl) return false;
      const parsedWork = parseWorkInviteInput(rawUrl);
      if (!parsedWork) return false;
      saveActiveWorkRoomInviteMeta(parsedWork);
      setViewMode('workspace');
      useSaySeeStore.setState({
        activeLoungeType: 'work',
        desktopTab: 'dashboard',
        mobileTab: 'search',
      });
      return true;
    };
    const handleIncomingNativePairUrl = (rawUrl?: string | null) => {
      if (!rawUrl) return;
      if (handleIncomingNativeWorkUrl(rawUrl)) return;
      try {
        const parsed = new URL(rawUrl);
        const code = (parsed.searchParams.get('pairCode') || '').replace(/\D/g, '').slice(0, 6);
        if (code.length !== 6) return;
        try {
          sessionStorage.setItem('ghosti_explicit_reconnect_once', '1');
        } catch {
          /* ignore */
        }
        savePendingQrPairCode(code);
        setViewMode('workspace');
        useSaySeeStore.setState({
          activeLoungeType: 'personal',
          desktopTab: 'sync',
          mobileTab: 'search',
        });
        window.dispatchEvent(new CustomEvent('ghosti_open_device_sync_section'));
        if (hasAuthenticatedHubAccountSession()) {
          clearPendingQrPairCode();
          void useSaySeeStore.getState().pairWithSixDigitCode(code);
        } else {
          useSaySeeStore.setState({
            lastQuarantineToast:
              'QR 연결 준비가 완료되었습니다. PC와 같은 이메일로 로그인하면 기기 연결이 완료됩니다.',
          });
          window.dispatchEvent(new CustomEvent('openLoginModal'));
        }
      } catch {
        /* ignore malformed url */
      }
    };
    try {
      const capApp = (
        window as unknown as {
          Capacitor?: {
            Plugins?: {
              App?: {
                getLaunchUrl?: () => Promise<{ url?: string } | null>;
                addListener?: (
                  ev: string,
                  cb: (data: { url?: string }) => void
                ) => Promise<{ remove?: () => Promise<void> | void }> | { remove?: () => void };
              };
            };
          };
        }
      ).Capacitor?.Plugins?.App;
      if (capApp?.getLaunchUrl) {
        void Promise.resolve(capApp.getLaunchUrl())
          .then((launch) => handleIncomingNativePairUrl(launch?.url))
          .catch(() => {});
      }
      if (capApp?.addListener) {
        void Promise.resolve(
          capApp.addListener('appUrlOpen', (data) => handleIncomingNativePairUrl(data?.url))
        )
          .then((handle) => {
            capUrlOpenHandle = handle || null;
          })
          .catch(() => {});
      }
    } catch {
      /* ignore */
    }

    const onNativePairDeepLink = (ev: Event) => {
      const detail = (ev as CustomEvent<{ url?: string }>).detail;
      if (detail?.url) {
        handleIncomingNativePairUrl(detail.url);
      }
    };
    const onNativeWorkDeepLink = (ev: Event) => {
      const detail = (ev as CustomEvent<{ url?: string }>).detail;
      if (detail?.url) {
        handleIncomingNativeWorkUrl(detail.url);
      }
    };
    window.addEventListener('ghostiNativePairDeepLink', onNativePairDeepLink);
    window.addEventListener('ghostiNativeWorkDeepLink', onNativeWorkDeepLink);

    // [iOS/Android 스토어 설치 후 최초 실행 시 클립보드 Deferred QR(GHOSTI_PAIR_V1) · 업무방(GHOSTI_WORK_INVITE_V1) · 사진방(GHOSTI_INVITE_V1) 자동 복구]
    if (isCapacitorNativeMobileRuntime()) {
      void readNativeMobileClipboardText(false)
        .then((clipRes) => {
          const text = String(clipRes?.text || '').trim();
          const m = text.match(/GHOSTI_PAIR_V1:(\d{6})/);
          if (m && m[1]) {
            const consumedKey = `ghosti_consumed_clip_pair_${m[1]}`;
            try {
              if (sessionStorage.getItem(consumedKey) === '1') return;
              sessionStorage.setItem(consumedKey, '1');
            } catch {
              /* ignore */
            }
            handleIncomingNativePairUrl(`ghosti://pair?pairCode=${m[1]}`);
            return;
          }
          if (/GHOSTI_WORK_INVITE_V1:/i.test(text)) {
            const consumedKey = `ghosti_consumed_clip_work_${text.slice(0, 56)}`;
            try {
              if (sessionStorage.getItem(consumedKey) === '1') return;
              sessionStorage.setItem(consumedKey, '1');
            } catch {
              /* ignore */
            }
            handleIncomingNativeWorkUrl(text);
            return;
          }
          if (/GHOSTI_INVITE_V1:/i.test(text)) {
            const consumedKey = `ghosti_consumed_clip_invite_${text.slice(0, 48)}`;
            try {
              if (sessionStorage.getItem(consumedKey) === '1') return;
              sessionStorage.setItem(consumedKey, '1');
            } catch {
              /* ignore */
            }
            void useSaySeeStore.getState().applyShareInviteDeepLink(text, { fromNativeApp: true });
          }
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('ghosti_navigate_showroom', onGoShowroom);
      window.removeEventListener('ghosti_navigate_workspace', onGoWorkspace);
      window.removeEventListener('merlinLoggedIn', onMerlinLoggedIn);
      window.removeEventListener('ghostiNativePairDeepLink', onNativePairDeepLink);
      window.removeEventListener('ghostiNativeWorkDeepLink', onNativeWorkDeepLink);
      if (capUrlOpenHandle?.remove) {
        try {
          void capUrlOpenHandle.remove();
        } catch {
          /* ignore */
        }
      }
    };
  }, [isDevAuthorized]);

  useEffect(() => {
    const isStandaloneSearchWin =
      typeof window !== 'undefined' &&
      Boolean(new URLSearchParams(window.location.search).get('ghostSearchWindow'));
    if (!isStandaloneSearchWin) {
      playAppEnterGiggleSound();
    }
    let didInitWithZCore = zCoreBridge.isConnected;
    let cancelled = false;
    void (async () => {
      const isNative = Boolean(
        (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
      );
      if (!isNative && !zCoreBridge.isConnected) {
        await Promise.race([
          zCoreBridge.checkHealth(isStandaloneSearchWin),
          new Promise<boolean>((resolve) =>
            window.setTimeout(() => resolve(false), isStandaloneSearchWin ? 1200 : 260)
          ),
        ]);
      }
      if (cancelled) return;
      didInitWithZCore = zCoreBridge.isConnected;
      await initApp();
    })();
    const handleZCoreDisconnected = () => {
      // Z-코어를 강제 종료했다가 다시 실행했을 때 handleZCoreConnected가 생략되지 않고 실시간 파일·연사 세트를 100% 재동기화하도록 플래그 초기화
      didInitWithZCore = false;
    };
    const handleZCoreConnected = () => {
      // 세션당 최초 1회만 연결 완료 토스트를 노출하여 반복 팝업 원천 차단
      let shouldShowToast = false;
      try {
        if (
          !isStandaloneSearchWin &&
          sessionStorage.getItem('ghosti_zcore_connected_toast_shown') !== '1'
        ) {
          sessionStorage.setItem('ghosti_zcore_connected_toast_shown', '1');
          shouldShowToast = true;
        }
      } catch {
        // ignore
      }
      if (shouldShowToast) {
        useSaySeeStore.setState({
          lastQuarantineToast: '내 컴퓨터 연결이 완료되어 PC 파일을 사용할 수 있습니다.',
        });
      }
      if (didInitWithZCore && useSaySeeStore.getState().initialized) {
        return;
      }
      didInitWithZCore = true;
      void initApp(true);
    };
    window.addEventListener('zCoreDisconnected', handleZCoreDisconnected);
    window.addEventListener('zCoreConnected', handleZCoreConnected);

    // [모바일 앱 백그라운드 복귀 자동 인덱싱]:
    // 카메라 촬영·텔레그램/카톡 영상 저장·OS 권한 설정 허용 직후 앱으로 돌아오면 수동 버튼 없이 자동으로 갤러리를 재스캔합니다.
    let lastResumeSyncAt = 0;
    const handleMobileForegroundResume = () => {
      const isNative = Boolean(
        (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
      );
      if (!isNative) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastResumeSyncAt < 1500) return;
      lastResumeSyncAt = now;
      window.setTimeout(() => {
        void useSaySeeStore.getState().syncMobileNativeGalleryAuto({ promptPermission: false });
      }, 220);
    };
    document.addEventListener('visibilitychange', handleMobileForegroundResume);
    window.addEventListener('focus', handleMobileForegroundResume);

    return () => {
      cancelled = true;
      window.removeEventListener('zCoreDisconnected', handleZCoreDisconnected);
      window.removeEventListener('zCoreConnected', handleZCoreConnected);
      document.removeEventListener('visibilitychange', handleMobileForegroundResume);
      window.removeEventListener('focus', handleMobileForegroundResume);
    };
  }, [initApp]);

  // 모바일(iOS Safari/Chrome/인앱 · Android Chrome/삼성인터넷/인앱 · PWA) 전 화면 공통 Pull-to-refresh 핸들러
  const [ptrPullDist, setPtrPullDist] = useState(0);
  const [isPtrRefreshing, setIsPtrRefreshing] = useState(false);
  const isPtrRefreshingRef = useRef(false);
  const ptrStartRef = useRef<{ x: number; y: number } | null>(null);
  const ptrDistRef = useRef(0);
  const ptrActivePullRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const getRootScrollTop = () => {
      const se = document.scrollingElement;
      if (se) return se.scrollTop;
      return window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
    };

    const hasInnerScrolledOrBlockedAncestor = (target: EventTarget | null): boolean => {
      if (hasAnyModalOpen || document.body.style.overflow === 'hidden') return true;
      let el = target instanceof HTMLElement ? target : null;
      while (el && el !== document.body && el !== document.documentElement) {
        const tag = el.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) {
          return true;
        }
        if (el.getAttribute('role') === 'dialog' || el.classList.contains('overscroll-contain')) {
          return true;
        }
        const style = window.getComputedStyle(el);
        const oy = style.overflowY;
        if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 2 && el.scrollTop > 0) {
          return true;
        }
        el = el.parentElement;
      }
      return false;
    };

    const resetPtr = () => {
      ptrStartRef.current = null;
      ptrDistRef.current = 0;
      ptrActivePullRef.current = false;
      setPtrPullDist(0);
    };

    const triggerPtrRefresh = () => {
      if (isPtrRefreshingRef.current) return;
      isPtrRefreshingRef.current = true;
      ptrStartRef.current = null;
      ptrActivePullRef.current = false;
      setIsPtrRefreshing(true);
      setPtrPullDist(58);

      const isNativeCapacitorApp = Boolean(
        (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
      );
      if (isNativeCapacitorApp) {
        // 네이티브 스토어 앱에서 화면을 아래로 당기면 내 폰 갤러리·공유방·내 기기 통합 최신 상태를 함께 동기화
        const minSpin = new Promise<void>((resolve) => window.setTimeout(resolve, 1100));
        const maxWait = new Promise<void>((resolve) => window.setTimeout(resolve, 8000));
        const stNow = useSaySeeStore.getState();
        const isSharedLounge =
          stNow.activeLoungeType === 'family' ||
          stNow.activeLoungeType === 'club' ||
          stNow.activeLoungeType === 'student';
        const syncWork = Promise.allSettled([
          stNow.syncMobileNativeGalleryAuto({ promptPermission: true }),
          isSharedLounge
            ? stNow.syncActiveSharedRoomFromSupabase()
            : Promise.resolve(),
          stNow.refreshDeviceIntegrationState(),
        ]).then(() => undefined);

        void Promise.all([minSpin, Promise.race([syncWork, maxWait])]).finally(() => {
          ptrDistRef.current = 0;
          isPtrRefreshingRef.current = false;
          setIsPtrRefreshing(false);
          setPtrPullDist(0);
          useSaySeeStore.setState({
            lastQuarantineToast: '최신 사진·데이터로 새로고침을 완료했습니다.',
          });
        });
      } else {
        window.setTimeout(() => {
          window.location.reload();
        }, 420);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (isPtrRefreshingRef.current || e.touches.length !== 1) {
        ptrStartRef.current = null;
        return;
      }
      if (getRootScrollTop() <= 2 && !hasInnerScrolledOrBlockedAncestor(e.target)) {
        ptrStartRef.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
        };
        ptrDistRef.current = 0;
        ptrActivePullRef.current = false;
      } else {
        ptrStartRef.current = null;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!ptrStartRef.current || isPtrRefreshingRef.current || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - ptrStartRef.current.x;
      const dy = e.touches[0].clientY - ptrStartRef.current.y;

      // 위로 올리는 일반 스크롤(dy <= 0) 또는 좌우 가로 스와이프는 즉시 네이티브 스크롤에 양보
      if (!ptrActivePullRef.current) {
        if (dy < -4 || (Math.abs(dx) > 8 && Math.abs(dx) >= Math.abs(dy))) {
          resetPtr();
          return;
        }
      }

      const curScrollTop = getRootScrollTop();
      if (curScrollTop > 2) {
        resetPtr();
        return;
      }

      if (dy > 16 && dy > Math.abs(dx) * 1.35) {
        ptrActivePullRef.current = true;
        // 최상단(scrollTop <= 0)에서 의도적으로 아래로 당길 때만 preventDefault 적용
        if (curScrollTop <= 0 && e.cancelable) {
          e.preventDefault();
        }
        const damped = Math.min(104, Math.round((dy - 16) * 0.52));
        ptrDistRef.current = damped;
        setPtrPullDist(damped);
      } else if (ptrActivePullRef.current && dy <= 8) {
        ptrDistRef.current = 0;
        setPtrPullDist(0);
      }
    };

    const onTouchEnd = () => {
      if (!ptrStartRef.current) return;
      const finalDist = ptrDistRef.current;
      if (ptrActivePullRef.current && finalDist >= 72 && !isPtrRefreshingRef.current) {
        triggerPtrRefresh();
      } else {
        resetPtr();
      }
    };

    const onTouchCancel = () => {
      if (isPtrRefreshingRef.current) return;
      // iOS WKWebView 바운스 중 touchcancel이 들어와도 사용자가 충분히(72px 이상) 직접 당긴 경우에만 새로고침 실행
      const finalDist = ptrDistRef.current;
      if (ptrActivePullRef.current && finalDist >= 72) {
        triggerPtrRefresh();
      } else {
        resetPtr();
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [hasAnyModalOpen]);

  // 모바일 및 데스크톱 전 페이지 공통 '맨 위로 가기 (Scroll to Top)' 플로팅 버튼 노출 상태 (모바일 키보드 입력 포커스 중에는 가림 방지를 위해 자동 숨김)
  const [showScrollTopBtn, setShowScrollTopBtn] = useState(false);
  const [isMobileInputFocused, setIsMobileInputFocused] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let kbTouchStart: { x: number; y: number } | null = null;

    const blurFocusedTextControl = () => {
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.isContentEditable)
      ) {
        active.blur();
        setIsMobileInputFocused(false);
      }
    };

    const handleScroll = () => {
      const y =
        window.scrollY ||
        document.documentElement.scrollTop ||
        document.body.scrollTop ||
        0;
      setShowScrollTopBtn(y > 160);
      if (kbTouchStart) {
        blurFocusedTextControl();
        kbTouchStart = null;
      }
    };
    const onKbTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        kbTouchStart = null;
        return;
      }
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.isContentEditable)
      ) {
        kbTouchStart = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
        };
      } else {
        kbTouchStart = null;
      }
    };
    const onKbTouchMove = (e: TouchEvent) => {
      if (!kbTouchStart || e.touches.length !== 1) return;
      const dx = Math.abs(e.touches[0].clientX - kbTouchStart.x);
      const dy = Math.abs(e.touches[0].clientY - kbTouchStart.y);
      if (dy > 10 && dy > dx) {
        blurFocusedTextControl();
        kbTouchStart = null;
      }
    };
    const onKbTouchEnd = () => {
      kbTouchStart = null;
    };
    const onFocusIn = (e: FocusEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
        setIsMobileInputFocused(true);
      }
    };
    const onFocusOut = () => {
      window.setTimeout(() => {
        const active = document.activeElement as HTMLElement | null;
        setIsMobileInputFocused(Boolean(active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')));
      }, 120);
    };
    const onNativeKb = (ev: Event) => {
      const detail = (ev as CustomEvent<{ open?: boolean }>).detail;
      if (typeof detail?.open === 'boolean') {
        setIsMobileInputFocused(detail.open);
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('touchstart', onKbTouchStart, { passive: true });
    window.addEventListener('touchmove', onKbTouchMove, { passive: true });
    window.addEventListener('touchend', onKbTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onKbTouchEnd, { passive: true });
    window.addEventListener('focusin', onFocusIn);
    window.addEventListener('focusout', onFocusOut);
    window.addEventListener('ghostiKeyboardState', onNativeKb);
    handleScroll();
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('touchstart', onKbTouchStart);
      window.removeEventListener('touchmove', onKbTouchMove);
      window.removeEventListener('touchend', onKbTouchEnd);
      window.removeEventListener('touchcancel', onKbTouchEnd);
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('ghostiKeyboardState', onNativeKb);
    };
  }, []);

  const handleScrollToTop = () => {
    if (typeof window === 'undefined') return;
    window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  };

  useEffect(() => {
    if (!lastQuarantineToast) return;
    const t = window.setTimeout(() => dismissQuarantineToast(), 4500);
    return () => clearTimeout(t);
  }, [lastQuarantineToast, dismissQuarantineToast]);

  // [귀신같이 전용 어드민 — VIP 베타 완주 현황 (?admin=beta 또는 ?view=admin)]
  const isAdminBetaRoute =
    typeof window !== 'undefined' &&
    (() => {
      const p = new URLSearchParams(window.location.search);
      return p.get('admin') === 'beta' || p.get('view') === 'admin';
    })();
  if (isAdminBetaRoute) {
    return (
      <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-sm text-slate-500">어드민 현황 불러오는 중...</div>}>
        <GhostiAdminBetaDashboard />
      </Suspense>
    );
  }

  return (
    <GhostiHubRootProvider>
      {/* 모바일 웹 브라우저 상단 [귀신같이 앱에서 열기] 스마트 배너 (PC 및 정식 앱 내부에서는 0px 비노출) */}
      <MobileWebSmartAppBanner />
      <SilentOverlayErrorBoundary resetKey={doorplatePickerClusterId || 'idle'}>
        <Suspense fallback={null}>
          {/* [프로필 내 본인 여권 단독 보관함 — D-35] 쇼룸·워크스페이스·모바일 전 화면 어디서든 프로필 [🛂 여권] 클릭 시 즉시 오픈 */}
          <PassportDoorplateStyleModal />
          {/* [모바일 웹 전용 PC QR 기기 연결 브릿지] 쇼룸·워크스페이스 무관 최상단 노출 (앱 열기·스토어 이동·계정 선택) */}
          <MobileQrPairBridgeOverlay />
          {/* [모바일 웹 전용 사진 공유방 초대 브릿지] 초대 링크 접속 시 앱 열기·스토어 설치 이동 안내 */}
          <MobileShareInviteBridgeOverlay />
          {/* [모바일 웹 전용 업무 공유방(S:) 초대 브릿지] 업무방 초대 링크 접속 시 앱 열기·스토어 설치 이동 안내 */}
          <MobileWorkInviteBridgeOverlay />
        </Suspense>
      </SilentOverlayErrorBoundary>

      {/* 모바일(iOS/AOS) 전 화면 공통 상단 당겨서 새로고침(Pull-to-refresh) 플로팅 인디케이터 — iOS 상단 상태바(topSafeAreaShieldView) 차폐 영역 아래에 배치하여 상단 잘림 원천 차단 */}
      {(ptrPullDist > 0 || isPtrRefreshing) && (
        <div
          style={{
            top: 'calc(var(--ghosti-safe-top, env(safe-area-inset-top, 0px)) + 16px)',
            transform: `translate3d(-50%, ${
              isPtrRefreshing
                ? 12
                : Math.min(54, Math.max(8, Math.round(ptrPullDist * 0.6)))
            }px, 0)`,
          }}
          className="fixed left-1/2 z-[250] pointer-events-none transition-transform duration-100"
        >
          <div className="px-4 py-2 rounded-full bg-white border border-slate-200 text-slate-800 text-[12.5px] font-medium shadow-md flex items-center gap-2 whitespace-nowrap">
            <span
              className={`inline-block w-3.5 h-3.5 rounded-full border-2 border-teal-600 border-t-transparent ${
                isPtrRefreshing || ptrPullDist >= 72 ? 'animate-spin' : ''
              }`}
            />
            <span>
              {isPtrRefreshing
                ? '새로고침 중...'
                : ptrPullDist >= 72
                ? '손을 떼면 새로고침됩니다'
                : '아래로 당겨서 새로고침'}
            </span>
          </div>
        </div>
      )}

      {/* 공식 쇼룸 & 하이브리드 온보딩 대문 vs 내부 개발 워크스페이스 분기 */}
      {viewMode === 'showroom' ? (
        <Suspense fallback={<div className="min-h-screen bg-[#F8F7F4]" />}>
          <GhostiShowroomLanding
            onEnterWorkspace={handleEnterWorkspace}
            isDevAuthorized={isDevAuthorized}
          />
          {selectedPhoto && <PhotoDetailModal />}
          {selectedDocModal && <LocalDocPreviewModal />}
          {selectedVideoModal && <VideoScenePreviewModal />}
          {ocrModalPhoto && (
            <GhostPhotoOcrTeleportModal photo={ocrModalPhoto} onClose={() => setOcrModalPhoto(null)} />
          )}
        </Suspense>
      ) : (
        <>
          {layout === 'desktop' ? (
            <DesktopDashboard />
          ) : (
            <Suspense fallback={<div className="min-h-screen bg-[#F8F7F4]" />}>
              <MobileAppView />
            </Suspense>
          )}

          {/* [직렬 Lazy Suspense 워터폴 박멸]: 열려 있지 않은 대형 모달은 실제 오픈 시에만 로드하고, 상시 오버레이는 각자 독립 Suspense + SilentOverlayErrorBoundary로 격리 */}
          <SilentOverlayErrorBoundary resetKey={activeLoungeType}>
            <Suspense fallback={null}>
              <FreePhotoShareOverlays />
            </Suspense>
          </SilentOverlayErrorBoundary>
          <SilentOverlayErrorBoundary resetKey={desktopTab}>
            <Suspense fallback={null}>
              <GhostCastAndLiveGlobalOverlay />
            </Suspense>
          </SilentOverlayErrorBoundary>
          <SilentOverlayErrorBoundary resetKey={showOnboarding}>
            <Suspense fallback={null}>
              <OnboardingModal />
            </Suspense>
          </SilentOverlayErrorBoundary>
          <SilentOverlayErrorBoundary resetKey={showSetupMonsterModal}>
            <Suspense fallback={null}>
              <SetupFloatingOverlayGuide />
            </Suspense>
          </SilentOverlayErrorBoundary>
          <SilentOverlayErrorBoundary resetKey={mobileTab}>
            <Suspense fallback={null}>
              <MobileMasterPcIntroModal />
            </Suspense>
          </SilentOverlayErrorBoundary>
          {selectedPhoto && (
            <SilentOverlayErrorBoundary resetKey={selectedPhoto.id}>
              <Suspense fallback={null}>
                <PhotoDetailModal />
              </Suspense>
            </SilentOverlayErrorBoundary>
          )}
          {showProModal && (
            <SilentOverlayErrorBoundary resetKey={showProModal}>
              <Suspense fallback={null}>
                <PricingModal />
              </Suspense>
            </SilentOverlayErrorBoundary>
          )}
          {selectedDocModal && (
            <SilentOverlayErrorBoundary resetKey={selectedDocModal.path || 'doc'}>
              <Suspense fallback={null}>
                <LocalDocPreviewModal />
              </Suspense>
            </SilentOverlayErrorBoundary>
          )}
          {selectedVideoModal && (
            <SilentOverlayErrorBoundary resetKey={selectedVideoModal.videoFileName}>
              <Suspense fallback={null}>
                <VideoScenePreviewModal />
              </Suspense>
            </SilentOverlayErrorBoundary>
          )}
          {showFaceRegistryModal && (
            <SilentOverlayErrorBoundary resetKey={showFaceRegistryModal}>
              <Suspense fallback={null}>
                <FaceMemberRegistryModal />
              </Suspense>
            </SilentOverlayErrorBoundary>
          )}
          {ocrModalPhoto && (
            <SilentOverlayErrorBoundary resetKey={ocrModalPhoto.id}>
              <Suspense fallback={null}>
                <GhostPhotoOcrTeleportModal photo={ocrModalPhoto} onClose={() => setOcrModalPhoto(null)} />
              </Suspense>
            </SilentOverlayErrorBoundary>
          )}
          <GhostSecretaryFirstModal />

          {/* [스펙 2] 글로벌 플로팅 3중 타임머신 안전망 (즉시 되돌리기 Undo 바) */}
          {lastUndoBatch && (
            <div
              className={`fixed ${
                layout === 'mobile' && activeLoungeType !== 'personal' && !isLandscapeCompact
                  ? 'bottom-20'
                  : 'bottom-6'
              } mb-safe left-1/2 -translate-x-1/2 z-[115] w-[94%] max-w-xl px-4 sm:px-5 py-3 rounded-xl bg-slate-900 border border-slate-800 text-white shadow-lg flex flex-wrap items-center justify-between gap-2.5 sm:gap-3`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {quarantineMoving && quarantineOpKind === 'restore' && quarantineRestoreScope === 'undo' && (
                  <span className="inline-block w-3.5 h-3.5 rounded-full border-2 border-teal-400 border-t-transparent animate-spin shrink-0" />
                )}
                <span className="text-[13px] font-medium break-keep">
                  {quarantineMoving && quarantineOpKind === 'restore' && quarantineRestoreScope === 'undo'
                    ? `사진 ${lastUndoBatch.count}장을 원래 위치로 복원하고 있습니다...`
                    : `방금 정리한 ${lastUndoBatch.count}장이 휴지통으로 이동되었습니다.`}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0 ml-auto">
                <button
                  type="button"
                  disabled={quarantineMoving}
                  onClick={() => void undoLastQuarantine()}
                  className="px-3.5 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 disabled:bg-teal-600/80 disabled:cursor-wait text-white text-[12px] font-semibold transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5"
                >
                  {quarantineMoving && quarantineOpKind === 'restore' && quarantineRestoreScope === 'undo' && (
                    <span className="inline-block w-3 h-3 rounded-full border-2 border-white border-t-transparent animate-spin" />
                  )}
                  {quarantineMoving && quarantineOpKind === 'restore' && quarantineRestoreScope === 'undo' ? '복원 중...' : '실행 취소'}
                </button>
                <button
                  type="button"
                  disabled={quarantineMoving}
                  onClick={dismissUndoBatch}
                  className="text-slate-400 hover:text-white disabled:opacity-30 p-1.5 cursor-pointer"
                  title="닫기"
                >
                  <span className="material-symbols-outlined text-[16px]">close</span>
                </button>
              </div>
            </div>
          )}

          {/* 글로벌 액션 피드백 토스트 (100% 불투명 솔리드 배경으로 어두운 사진 위에서도 선명한 가독성 보장) */}
          {lastQuarantineToast && !lastUndoBatch && (
            <div
              className={`fixed ${
                layout === 'mobile' && activeLoungeType !== 'personal' && !isLandscapeCompact
                  ? 'bottom-20'
                  : 'bottom-6'
              } mb-safe left-1/2 -translate-x-1/2 z-[110] w-[92vw] max-w-xl px-4 sm:px-5 py-3 rounded-xl bg-white border border-slate-200 text-slate-900 text-[13px] font-medium shadow-lg flex items-start justify-between gap-2.5`}
            >
              <span className="whitespace-pre-line break-keep leading-relaxed flex-1">
                {lastQuarantineToast}
              </span>
              <button
                onClick={dismissQuarantineToast}
                className="text-slate-400 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-white p-1 shrink-0 cursor-pointer"
                aria-label="닫기"
              >
                ✕
              </button>
            </div>
          )}
        </>
      )}

      {/* [R3 해결] 전사 정밀 안심 배지 */}
      <div className="sr-only" data-privacy-guarantee="true">
        내 파일 원본과 문서 본문은 외부 서버로 전송되지 않고 내 기기 안에서 처리됩니다.
      </div>

      {/* 모든 페이지(쇼룸 대문, 모바일, 데스크톱 전 메뉴) 공통 맨 위로 가기 플로팅 버튼 (하단 안내창/실행 취소 바가 떠 있을 때는 닫기(X) 버튼 가림 방지를 위해 일시 숨김) */}
      {showScrollTopBtn &&
        !(layout === 'mobile' && isMobileInputFocused) &&
        !(viewMode === 'workspace' && (lastUndoBatch || lastQuarantineToast)) && (
        <button
          type="button"
          onClick={handleScrollToTop}
          aria-label="맨 위로 가기"
          title="맨 위로 가기"
          className={`fixed ${
            viewMode === 'workspace' &&
            layout === 'mobile' &&
            activeLoungeType !== 'personal' &&
            !isLandscapeCompact
              ? 'bottom-20'
              : 'bottom-4 sm:bottom-6'
          } mb-safe right-4 sm:right-5 z-[120] w-11 h-11 rounded-full bg-white hover:bg-slate-50 active:scale-95 text-slate-700 border border-slate-200/80 shadow-[0_6px_20px_rgba(15,23,42,0.16)] flex items-center justify-center transition-all cursor-pointer`}
        >
          <svg
            className="w-5 h-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M18 15l-6-6-6 6" />
          </svg>
        </button>
      )}
    </GhostiHubRootProvider>
  );
};

export default App;
