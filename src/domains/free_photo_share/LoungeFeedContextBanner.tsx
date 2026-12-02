import React, { useEffect, useRef, useState } from 'react';
import {
  verifyHybridP2PBridgeConnection,
  type P2PHybridConnectionDiagnostics,
} from '../../services/p2pHybridBridge';
import { getActivePersonaForCluster, useSaySeeStore } from '../../store/useSaySeeStore';
import {
  filterPhotosByClubFeedTrack,
  filterVisibleGalleryPhotos,
  resolveInvitedHostLoungeAndRoom,
  resolveLoungePhotoCorpus,
} from '../../store/slices/storeSharedRefs';
import type { ClubSizeTier, FamilyRoomId, LoungeType, PricingPlanId } from '../../types/saysee';
import { FaceMemberInlineBar } from '../../components/FaceMemberRegistryModal';
import { PcMasterQuickSendPanel } from '../../components/PricingModal';
import { GhostiBrandLogo } from '../../components/GhostiBrandLogo';
import { GhostCastLiveToolbar } from '../../components/GhostCastAndLiveSystem';
import { SilentIndexingStatusBar } from '../../components/SilentIndexingStatusBar';
import { getZCoreUrl, zCoreBridge } from '../../services/zCoreBridge';
import { hasAuthenticatedHubAccountSession } from '../../services/supabaseClient';
import {
  isAndroidMobileBrowserOrApp,
  isCapacitorNativeMobileRuntime,
} from '../../services/ghostiMobileCareBridge';
import {
  buildAndroidSafeAppProbeIntentUrl,
  buildShareRoomInviteHttpsUrl,
  buildShareRoomNativeSchemeUrl,
  copyInviteTextReliably,
  readCurrentInviteDisplayMeta,
  resolveDefaultRoomTitle,
} from '../../services/shareInviteDeepLinkBridge';
import {
  ensureMyRoomAndInviteToken,
  fetchSharedPhotoRoomTunnel,
  getPrewarmedRoomInviteTokenSync,
  kickMemberFromSupabaseSharedPhotoRoom,
  registerSharedPhotoRoomTunnel,
  reseedRoomPhotosForInvite,
} from '../../services/sharedPhotoRoomSupabase';
import { resolveAccountScopedNickname } from '../../services/ghostSecretaryEngine';
import { loadPassportFlowState } from '../../services/passportRegistrationFlow';
import { LOUNGE_TABS, PLAN_BADGE_LABELS, HostThreeBodyControlPanel } from '../shared/loungeHelpers';
import { WorkLoungeB2BHub } from '../paid_work_share/WorkLoungeB2BHub';
import { QrCodeSvg } from '../../utils/qrCodeSvg';
import { CrossDeviceClipboardAndPairingBar } from '../paid_device_sync/CrossDeviceClipboardAndPairingBar';
import { getThisDeviceIdentity } from '../../services/deviceIntegrationService';

import {
  HOST_HIDE_PERMISSION_STORAGE_KEY,
  KICKED_ROOM_MEMBERS_STORAGE_KEY,
  readHostRetainsHidePermission,
  writeHostRetainsHidePermission,
  resolveCurrentUserIdentityTokens,
  evaluateSharedPhotoDeletePermission,
  copyAuthenticatedRoomInviteFlow,
} from './loungeRoomPermissions';
import { AlumniRetroBannerAndTwoTrackBar } from './AlumniRetroBannerAndTwoTrackBar';
import { useCustomFamilyRoomSlots } from './customFamilyRoomSlots';

export const LoungeFeedContextBanner: React.FC = () => {
  const {
    activeLoungeType,
    setActiveLoungeType,
    activeFamilyRoom,
    setActiveFamilyRoom,
    activeSharedRoomId,
    activeJoinedRoomMeta,
    selectOwnSharedRoom,
    leaveJoinedSharedRoom,
    faceClusters,
    runTextQuery,
    findMySchoolDaysPhotosFast,
    photos,
    sharedRoomHostPhotos,
    sharedRoomAddedPhotos,
    setShowFaceRegistryModal,
    setDoorplatePickerClusterId,
    setDesktopTab,
    setMobileTab,
    clubFeedTrack,
    clubBannerTitle,
    setClubBannerTitle,
    alumniBannerTitle,
    isGuestPreviewMode,
    setIsGuestPreviewMode,
    triggerGuestJoinWall,
  } = useSaySeeStore();

  const { getDisplayName: getFamilyRoomDisplayName } = useCustomFamilyRoomSlots();
  const customFamilyRoomLabel = getFamilyRoomDisplayName(activeFamilyRoom || '우리집');
  const stableRoomKeySuffix =
    activeJoinedRoomMeta?.roomId ||
    activeSharedRoomId ||
    getPrewarmedRoomInviteTokenSync(activeLoungeType, activeFamilyRoom)?.roomId ||
    (activeLoungeType === 'family' ? activeFamilyRoom || '우리집' : 'main');
  const legacyRoomSyncStorageKey = `ghosti_room_original_sync_v1::${activeLoungeType}::${
    activeLoungeType === 'family' ? activeFamilyRoom || '우리집' : 'main'
  }`;
  const roomSyncStorageKey = `ghosti_room_original_sync_v1::${activeLoungeType}::${stableRoomKeySuffix}`;
  const defaultRoomFolderLabel =
    activeJoinedRoomMeta?.roomTitle ||
    (activeLoungeType === 'family'
      ? `${customFamilyRoomLabel}_가족방`
      : activeLoungeType === 'club'
      ? '동호회_모임방'
      : '동창회_추억방');

  const [p2pOriginalSummoned, setP2pOriginalSummoned] = useState(false);
  const [showStorageCheckBanner, setShowStorageCheckBanner] = useState(false);
  const [estimatedFreeStorageGb, setEstimatedFreeStorageGb] = useState<string | null>(null);
  const [downloadDirPath, setDownloadDirPath] = useState(
    `내 PC [사진]\\Ghosti_Shared_Rooms\\${defaultRoomFolderLabel}`
  );
  const [openingOriginalDir, setOpeningOriginalDir] = useState(false);
  const [pendingHostOriginalCount, setPendingHostOriginalCount] = useState(0);
  const [waitingForHostPcNotice, setWaitingForHostPcNotice] = useState(false);
  const [hostTunnelOnlineState, setHostTunnelOnlineState] = useState<boolean>(true);
  const [syncedOriginalFileCount, setSyncedOriginalFileCount] = useState(0);
  const [hasCheckedOriginalSyncForRoom, setHasCheckedOriginalSyncForRoom] = useState(false);
  const activeRoomSyncKeyRef = React.useRef(roomSyncStorageKey);
  activeRoomSyncKeyRef.current = roomSyncStorageKey;
  const [showClubCover, setShowClubCover] = useState(false);
  const [clubBannerBgTheme, setClubBannerBgTheme] = useState<'forest' | 'sunset'>('forest');
  const [editingClubTitle, setEditingClubTitle] = useState(false);
  const [clubTitleDraft, setClubTitleDraft] = useState(clubBannerTitle);
  const [clubInviteCopied, setClubInviteCopied] = useState(false);

  useEffect(() => {
    const fallbackDisplay = `내 PC [사진]\\Ghosti_Shared_Rooms\\${defaultRoomFolderLabel}`;
    // 방 전환 시 이전 방의 동기화 완료/대기 카운트와 배지 상태를 즉시 초기화하여 타 방 배지 누수 차단
    setPendingHostOriginalCount(0);
    setWaitingForHostPcNotice(false);
    setSyncedOriginalFileCount(0);
    setHasCheckedOriginalSyncForRoom(false);
    try {
      const raw =
        localStorage.getItem(roomSyncStorageKey) ||
        (!activeJoinedRoomMeta ? localStorage.getItem(legacyRoomSyncStorageKey) : null);
      if (raw) {
        const parsed = JSON.parse(raw) as { enabled?: boolean; customDir?: string };
        const savedDir = String(parsed.customDir || '').trim();
        const isLegacyPlaceholder =
          savedDir.toLowerCase() === 'd:\\ghosti\\다운로드_원본' ||
          savedDir.toLowerCase() === 'd:/ghosti/다운로드_원본';
        setP2pOriginalSummoned(Boolean(parsed.enabled));
        setDownloadDirPath(savedDir && !isLegacyPlaceholder ? savedDir : fallbackDisplay);
        return;
      }
    } catch {
      /* ignore */
    }
    // 사용자가 원본 동기화를 켜지 않은 공유방은 기본 OFF 유지 (꺼둔 방에 폴더 강제 생성·대기 배지 표시 원천 차단)
    setP2pOriginalSummoned(false);
    setDownloadDirPath(fallbackDisplay);
  }, [roomSyncStorageKey, legacyRoomSyncStorageKey, activeJoinedRoomMeta, defaultRoomFolderLabel]);

  const persistRoomSyncSetting = (nextEnabled: boolean, nextDir: string) => {
    try {
      const payload = JSON.stringify({ enabled: nextEnabled, customDir: nextDir.trim() });
      localStorage.setItem(roomSyncStorageKey, payload);
      if (!activeJoinedRoomMeta && legacyRoomSyncStorageKey !== roomSyncStorageKey) {
        localStorage.setItem(legacyRoomSyncStorageKey, payload);
      }
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    if (!showStorageCheckBanner || typeof navigator === 'undefined' || !navigator.storage?.estimate) {
      return;
    }
    let cancelled = false;
    void navigator.storage
      .estimate()
      .then((est) => {
        if (cancelled) return;
        const quota = typeof est.quota === 'number' ? est.quota : 0;
        const usage = typeof est.usage === 'number' ? est.usage : 0;
        if (quota > usage && quota > 0) {
          const freeGb = (quota - usage) / (1024 * 1024 * 1024);
          if (freeGb >= 0.1) {
            setEstimatedFreeStorageGb(`${freeGb.toFixed(1)}GB`);
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [showStorageCheckBanner]);

  const handleCopyClubInviteHook = async () => {
    const ok = await copyAuthenticatedRoomInviteFlow({
      loungeType: 'club',
      familyRoom: '우리집',
      defaultHostLabel: '모임총무',
      roomTitle: `${clubBannerTitle}`,
      promptLabel: '모임방 초대 링크를 복사해 공유하세요:',
      formatCopyText: (clubInviteUrl) =>
        `[${clubBannerTitle}] 이번 모임·라운딩 고화질 원본 사진과 영상이 모두 올라왔습니다! 설치·로그인 없이 바로 구경하세요 \n${clubInviteUrl}`,
    });
    if (!ok) return;
    setClubInviteCopied(true);
    setTimeout(() => setClubInviteCopied(false), 2600);
  };

  const visibleRoomPhotos = filterPhotosByClubFeedTrack(
    filterVisibleGalleryPhotos(
      resolveLoungePhotoCorpus({
        activeLoungeType,
        activeFamilyRoom,
        activeSharedRoomId,
        photos,
        sharedRoomHostPhotos,
        sharedRoomAddedPhotos,
      })
    ),
    activeLoungeType,
    clubFeedTrack
  );
  const activeRoomPhotoCount = visibleRoomPhotos.length;
  const estimatedOriginalSizeLabel =
    activeRoomPhotoCount === 0
      ? '0장 (0MB)'
      : `${activeRoomPhotoCount}장 (약 ${(activeRoomPhotoCount * 3.2).toFixed(1)}MB)`;

  const activeTargetRoomId =
    activeJoinedRoomMeta?.roomId ||
    activeSharedRoomId ||
    getPrewarmedRoomInviteTokenSync(activeLoungeType, activeFamilyRoom)?.roomId ||
    '';

  // 방장/업로더 PC에서 사진 공유방 진입 및 Z-코어 연결 복귀 시 아웃바운드 HTTPS 직통 터널을 자동 등록·유지
  // (타 멤버 스마트폰 원본 직통 업로드 및 고화질 다운로드 100% 보장)
  useEffect(() => {
    if (!activeTargetRoomId || isGuestPreviewMode || !hasAuthenticatedHubAccountSession()) {
      return;
    }
    let cancelled = false;
    let retryTimer: number | null = null;
    let keepAliveTimer: number | null = null;

    const pushHostPhotoTunnelNow = async (attempt = 0) => {
      if (cancelled || !zCoreBridge.isConnected || !hasAuthenticatedHubAccountSession()) return;
      try {
        const resp = await fetch(getZCoreUrl('/__club/tunnel'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roomId: activeTargetRoomId }),
        });
        if (!resp.ok || cancelled) return;
        const data = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          tunnelUrl?: string;
          photoTunnelKey?: string;
        } | null;
        if (!cancelled && data?.ok && data.tunnelUrl && data.photoTunnelKey) {
          await registerSharedPhotoRoomTunnel({
            roomId: activeTargetRoomId,
            tunnelUrl: data.tunnelUrl,
            photoTunnelKey: data.photoTunnelKey,
          });
          return;
        }
        // Z-코어 터널 초기 기동(1~3초) 중이면 2.5초 간격으로 최대 4회 자동 재시도
        if (!cancelled && attempt < 4) {
          retryTimer = window.setTimeout(() => {
            void pushHostPhotoTunnelNow(attempt + 1);
          }, 2500);
        }
      } catch {
        if (!cancelled && attempt < 3) {
          retryTimer = window.setTimeout(() => {
            void pushHostPhotoTunnelNow(attempt + 1);
          }, 3000);
        }
      }
    };

    if (zCoreBridge.isConnected) {
      void pushHostPhotoTunnelNow(0);
    }
    const unsubZCore = zCoreBridge.subscribe((connected) => {
      if (connected && !cancelled) {
        void pushHostPhotoTunnelNow(0);
      }
    });
    keepAliveTimer = window.setInterval(() => {
      if (zCoreBridge.isConnected && !cancelled) {
        void pushHostPhotoTunnelNow(0);
      }
    }, 45_000);

    return () => {
      cancelled = true;
      unsubZCore();
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (keepAliveTimer !== null) window.clearInterval(keepAliveTimer);
    };
  }, [activeTargetRoomId, isGuestPreviewMode]);

  const callZCoreSharedRoomOriginals = async (opts: {
    openExplorer: boolean;
    customDirOverride?: string;
  }): Promise<{ ok: boolean; downloadDir?: string; pendingHostCount?: number }> => {
    const reqSyncKey = roomSyncStorageKey;
    const rawDir = (opts.customDirOverride ?? downloadDirPath).trim();
    const effectiveCustomDir = rawDir.startsWith('내 PC [사진]') ? '' : rawDir;
    const itemsPayload = visibleRoomPhotos.slice(0, 300).map((p) => ({
      id: p.id,
      name: p.name,
      originalName: p.name,
      originalByteSize: p.size || 0,
      fullPath: p.fullPath || '',
      fullUrl: p.fullUrl || '',
      thumbUrl: p.thumbUrl || '',
    }));

    // 서버에서 방장/업로더 PC의 활성 듀얼 엔진 직통 HTTPS 터널 정보 조회 (정식 멤버 인증 통과 시에만 반환)
    const tunnelInfo = activeTargetRoomId
      ? await fetchSharedPhotoRoomTunnel(activeTargetRoomId)
      : { ok: false, tunnelUrl: '', photoTunnelKey: '', hostOnline: false, peers: [] };
    if (activeRoomSyncKeyRef.current === reqSyncKey) {
      setHostTunnelOnlineState(
        Boolean((!activeJoinedRoomMeta && zCoreBridge.isConnected) || tunnelInfo.hostOnline)
      );
    }

    try {
      const resp = await fetch(getZCoreUrl('/__club/download-originals'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          openExplorer: opts.openExplorer,
          roomLabel: defaultRoomFolderLabel,
          customDir: effectiveCustomDir,
          tunnelUrl: tunnelInfo.tunnelUrl,
          photoTunnelKey: tunnelInfo.photoTunnelKey,
          peers: tunnelInfo.peers,
          items: itemsPayload,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          downloadDir?: string;
          fileCount?: number;
          savedCount?: number;
          alreadySyncedCount?: number;
          pendingHostCount?: number;
          waitingForHostPc?: boolean;
        } | null;
        if (data?.ok) {
          // 비동기 응답 도착 시 이미 다른 방으로 이동했다면 이전 방 상태 덮어쓰기 차단
          if (activeRoomSyncKeyRef.current !== reqSyncKey) {
            return { ok: true, downloadDir: data.downloadDir };
          }
          if (data.downloadDir) {
            setDownloadDirPath(data.downloadDir);
            persistRoomSyncSetting(true, data.downloadDir);
          }
          const pend = Number(data.pendingHostCount || 0);
          const syncedCnt = Number(data.savedCount || 0) + Number(data.alreadySyncedCount || 0);
          setPendingHostOriginalCount(pend);
          setWaitingForHostPcNotice(pend > 0);
          setSyncedOriginalFileCount(syncedCnt || Number(data.fileCount || 0));
          setHasCheckedOriginalSyncForRoom(true);
          return { ok: true, downloadDir: data.downloadDir, pendingHostCount: pend };
        }
      }
    } catch {
      /* fallback below */
    }

    // 구버전 Z-코어 자동 업데이트 완료 전 과도기 호환 폴백: 기본 사진 폴더 즉시 오픈 보장
    if (opts.openExplorer) {
      try {
        const fb = await fetch(getZCoreUrl('/__quarantine/open-folder'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            target: 'photos',
            ...(effectiveCustomDir ? { targetPath: effectiveCustomDir } : {}),
          }),
        });
        if (fb.ok) {
          const fbj = (await fb.json().catch(() => null)) as {
            ok?: boolean;
            opened?: string;
          } | null;
          if (fbj?.ok) {
            if (fbj.opened) setDownloadDirPath(fbj.opened);
            return { ok: true, downloadDir: fbj.opened };
          }
        }
      } catch {
        /* ignore */
      }
    }
    return { ok: false };
  };

  // [원본 동기화 ON 상태 자동 실행 — "며칠 지나도 동기화 안 됨" 근본 해결]:
  // 1) 원본 동기화가 켜진 방에 진입하거나 새 사진(activeRoomPhotoCount 증가)이 감지되면 즉시 누락 원본 자동 동기화 실행
  // 2) 방장 PC 대기 중이거나 새 사진이 들어올 수 있으므로 탭 가시 상태에서 60초마다 자동 이어받기 재시도
  const lastAutoSyncedSigRef = React.useRef('');
  useEffect(() => {
    if (!p2pOriginalSummoned || !activeTargetRoomId || !zCoreBridge.isConnected || activeRoomPhotoCount === 0) {
      return;
    }
    const sig = `${activeTargetRoomId}|${activeRoomPhotoCount}|${visibleRoomPhotos[0]?.id || ''}`;
    if (lastAutoSyncedSigRef.current !== sig) {
      lastAutoSyncedSigRef.current = sig;
      void callZCoreSharedRoomOriginals({ openExplorer: false });
    }
    const intervalMs = waitingForHostPcNotice ? 45_000 : 60_000;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void callZCoreSharedRoomOriginals({ openExplorer: false });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [
    p2pOriginalSummoned,
    waitingForHostPcNotice,
    activeTargetRoomId,
    activeRoomPhotoCount,
    visibleRoomPhotos,
  ]);

  const renderOriginalAutoSyncControl = () => (
    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0 max-w-full">
      {/* 실제 공유 사진이 있고 사용자가 원본 동기화를 켰을 때: 첫 실측 확인 완료 전에는 거짓 완료 깜빡임 차단 */}
      {p2pOriginalSummoned && activeRoomPhotoCount > 0 && hasCheckedOriginalSyncForRoom && (
        waitingForHostPcNotice && pendingHostOriginalCount > 0 ? (
          <span
            title="방장 PC가 꺼져 있어 13KB 미리보기 대신 고화질 원본 자동 다운로드를 대기 중입니다"
            className="px-2 sm:px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/60 text-amber-200 font-label-sm text-[11px] font-extrabold flex items-center gap-1 shadow-xs shrink-0"
          >
            <span className="sm:hidden">원본 대기 ({pendingHostOriginalCount}장)</span>
            <span className="hidden sm:inline">
              방장 PC 연결 시 고화질 원본 자동 다운로드 대기 ({pendingHostOriginalCount}장)
            </span>
          </span>
        ) : (
          <span className="px-2 sm:px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/60 text-emerald-300 font-label-sm text-[11px] font-extrabold flex items-center gap-1 shadow-xs shrink-0">
            <span className="sm:hidden">동기화 ({syncedOriginalFileCount || activeRoomPhotoCount}장)</span>
            <span className="hidden sm:inline">
              고화질 원본 동기화 완료 ({syncedOriginalFileCount || activeRoomPhotoCount}장)
            </span>
          </span>
        )
      )}

      <button
        type="button"
        onClick={() => {
          if (isGuestPreviewMode) {
            triggerGuestJoinWall('고화질 원본 내 폰에 일괄 저장');
            return;
          }
          setShowStorageCheckBanner(true);
          const next = !p2pOriginalSummoned;
          setP2pOriginalSummoned(next);
          persistRoomSyncSetting(next, downloadDirPath);
          if (next) {
            void callZCoreSharedRoomOriginals({ openExplorer: false });
          }
        }}
        className={`w-full sm:w-auto h-9 px-2.5 rounded-lg font-label-sm text-[11.5px] font-bold transition-all border flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shadow-2xs ${
          p2pOriginalSummoned
            ? 'bg-teal-600 text-white border-teal-700'
            : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
        }`}
        style={
          p2pOriginalSummoned
            ? { backgroundColor: '#0d9488', color: '#ffffff', borderColor: '#0f766e' }
            : undefined
        }
        title="공유방의 고화질 원본 사진을 내 기기 폴더에 자동 동기화합니다"
      >
        <span
          className={`inline-block w-2 h-2 rounded-full shrink-0 ${
            p2pOriginalSummoned ? 'bg-emerald-300' : 'bg-slate-300'
          }`}
          aria-hidden="true"
        />
        <span>{p2pOriginalSummoned ? '원본 동기화 ON' : '원본 동기화 OFF'}</span>
      </button>
    </div>
  );

  const renderStorageCheckAndSyncDetail = () => {
    if (!showStorageCheckBanner) return null;
    return (
      <div className="px-4 py-3.5 rounded-2xl bg-[#18181B] border border-slate-200/50 shadow-sm flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
            <span className="px-2.5 py-1 rounded-lg font-extrabold text-[11px] bg-teal-600 text-white">
              {p2pOriginalSummoned
                ? '✓ 내 기기 원본 자동 동기화 ON'
                : 'ℹ️ 내 기기 원본 동기화 안내'}
            </span>
            <span className="text-white font-bold">
              현재 공유방 사진 <strong className="text-emerald-300">{estimatedOriginalSizeLabel}</strong>
              {estimatedFreeStorageGb ? (
                <>
                  {' '}· 내 기기 가용 여유 공간{' '}
                  <strong className="text-emerald-300">{estimatedFreeStorageGb}</strong>
                </>
              ) : null}{' '}
              — {waitingForHostPcNotice && pendingHostOriginalCount > 0
                ? !activeJoinedRoomMeta && zCoreBridge.isConnected
                  ? `내 PC 폴더에 아직 도착하지 않은 타 기기 원본 ${pendingHostOriginalCount}장이 있습니다. 해당 스마트폰에서 공유방을 열면 고화질 원본이 자동으로 이어 저장됩니다.`
                  : hostTunnelOnlineState
                  ? `업로더 기기에서 전송 대기 중인 원본 ${pendingHostOriginalCount}장이 있습니다. 해당 기기가 연결되면 고화질 원본이 자동으로 이어 저장됩니다.`
                  : `방장 PC가 현재 오프라인입니다. 13KB 미리보기는 원본 폴더에 저장하지 않으며, 방장 PC 연결 시 고화질 원본 ${pendingHostOriginalCount}장을 자동으로 이어받습니다.`
                : activeRoomPhotoCount === 0
                ? '새 사진이 올라오면 내 기기 원본 동기화 폴더에 고화질 원본이 자동으로 저장됩니다.'
                : '방장 PC 직통 터널을 통해 내 기기 동기화 폴더에 고화질 원본 사진을 안전하게 자동 보관합니다.'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowStorageCheckBanner(false)}
              className="px-2.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white text-[11.5px] font-bold cursor-pointer"
            >
              ✕ 닫기
            </button>
          </div>
        </div>

        {/* 원본 동기화 저장 경로 지정 */}
        <div className="p-3 rounded-xl bg-zinc-950 border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-2.5 text-[12px]">
          <span className="text-emerald-300 font-extrabold">
            원본 동기화 저장 경로
          </span>
          <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
            <input
              type="text"
              value={downloadDirPath}
              onChange={(e) => setDownloadDirPath(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-zinc-900 border border-white/15 text-white font-mono text-[11.5px] font-bold w-full sm:w-60 min-w-0"
              aria-label="원본 동기화 저장 경로"
            />
            <button
              type="button"
              onClick={async () => {
                setP2pOriginalSummoned(true);
                persistRoomSyncSetting(true, downloadDirPath);
                const res = await callZCoreSharedRoomOriginals({
                  openExplorer: false,
                  customDirOverride: downloadDirPath,
                });
                const confirmedDir = res.downloadDir || downloadDirPath;
                useSaySeeStore
                  .getState()
                  .showToast(
                    `[원본 동기화 경로 저장 완료] 앞으로 이 방의 원본 사진은 '${confirmedDir}' 폴더에 자동 동기화됩니다.`
                  );
              }}
              className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-white/15 text-zinc-200 font-label-sm text-[11.5px] font-bold cursor-pointer"
            >
              경로 지정 확인
            </button>
            {!isNativeAppRuntime && (
              <button
                type="button"
                disabled={openingOriginalDir}
                onClick={async () => {
                  setOpeningOriginalDir(true);
                  try {
                    const res = await callZCoreSharedRoomOriginals({
                      openExplorer: true,
                      customDirOverride: downloadDirPath,
                    });
                    if (!res.ok) {
                      useSaySeeStore
                        .getState()
                        .showToast(
                          zCoreBridge.isConnected
                            ? '원본 동기화 폴더를 여는 중 오류가 발생했습니다. 경로를 확인해 주세요.'
                            : '윈도우 탐색기 폴더 열기는 귀신같이 PC 엔진(Z-Core) 실행 시 바로 작동합니다.'
                        );
                    }
                  } finally {
                    setOpeningOriginalDir(false);
                  }
                }}
                className="inline-flex px-3 py-1.5 rounded-xl bg-primary-container text-zinc-950 hover:opacity-90 font-label-sm text-[11.5px] font-extrabold cursor-pointer disabled:opacity-60"
              >
                {openingOriginalDir ? '열기 중...' : '내 기기 원본 폴더 열기'}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  const currentRoomPhotos = resolveLoungePhotoCorpus({
    activeLoungeType,
    activeFamilyRoom,
    activeSharedRoomId,
    photos,
    sharedRoomHostPhotos,
    sharedRoomAddedPhotos,
  });
  const namedClusters =
    currentRoomPhotos.length > 0
      ? faceClusters.filter((c) => !c.excludedAsPasserby && c.registeredName)
      : [];
  const FAMILY_ROOMS: FamilyRoomId[] = ['우리집', '본가(친가)', '처가(친정)'];

  if (activeLoungeType === 'personal') {
    return null;
  }

  const renderMemberPersonaPills = (_labelText: string) => {
    // [멀린님 확정 지시 — 2026-11-17]: 얼굴 인식키 칩은 외부 화면에 노출하지 않고 필요할 때 뒤에서 자동으로 잡아주며, 설정방 안에 '내 얼굴 인식키'만 보관합니다.
    return null;
  };

  const inviteMeta = readCurrentInviteDisplayMeta(activeLoungeType, activeFamilyRoom);
  const isNativeAppRuntime = isCapacitorNativeMobileRuntime();

  const renderMobileGuestPreviewBanner = () => {
    if (!isGuestPreviewMode) return null;
    return (
      <div className="md:hidden px-3.5 py-2.5 rounded-2xl border flex flex-col gap-2 transition-all bg-gradient-to-r from-amber-500/15 via-emerald-500/10 to-zinc-900 border-amber-400/50">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="px-2.5 py-1 rounded-lg bg-[#FEE500] text-[#191919] font-label-sm text-[11px] font-extrabold shadow-xs break-keep">
            {inviteMeta.inviteToken && !inviteMeta.isHostVerified
              ? `[${inviteMeta.roomTitle}] 초대장 불러오는 중...`
              : `${inviteMeta.hostName}님이 초대한 [${inviteMeta.roomTitle}] · 로그인 없이 구경 중`}
          </span>

          {!isNativeAppRuntime && (
            <button
              type="button"
              onClick={() => {
                if (isAndroidMobileBrowserOrApp()) {
                  const safeIntentUrl = buildAndroidSafeAppProbeIntentUrl(window.location.href);
                  if (safeIntentUrl) {
                    window.location.href = safeIntentUrl;
                    return;
                  }
                }
                window.location.href = buildShareRoomNativeSchemeUrl({
                  loungeType: activeLoungeType,
                  familyRoom: activeFamilyRoom,
                  inviteToken: inviteMeta.inviteToken,
                  hostName: inviteMeta.hostName,
                  roomTitle: inviteMeta.roomTitle,
                });
              }}
              className="px-2.5 py-1 rounded-lg bg-teal-500/20 hover:bg-teal-500/30 border border-teal-400/50 text-teal-200 font-label-sm text-[10.5px] font-extrabold cursor-pointer shrink-0"
            >
              이미 앱이 있다면 앱으로 열기
            </button>
          )}

          {!inviteMeta.hasExplicitUrlInvite && hasAuthenticatedHubAccountSession() && (
            <button
              type="button"
              onClick={() => setIsGuestPreviewMode(false)}
              className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10.5px] font-bold cursor-pointer"
            >
              ↩️ 방장 화면 복귀
            </button>
          )}
        </div>
        <span className="text-[11px] text-zinc-300 leading-snug break-keep">
          설치·가입 없이 공유 사진방을 자유롭게 구경하고 검색해 보세요! 아래 기능을 누르면 무료 모바일 앱 설치 후 이 방으로 자동 입장됩니다.
        </span>
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {[
            { label: '내 폰 사진도 이 방에 올리기', reason: '내 폰 사진도 이 방에 올리기' },
            { label: '고화질 원본 내 폰에 일괄 저장', reason: '고화질 원본 내 폰에 일괄 저장' },
            { label: '새 사진 올라오면 알림 받기', reason: '새 사진 올라오면 카톡·푸시 알림 받기' },
          ].map((trig) => (
            <button
              key={trig.label}
              type="button"
              onClick={() => triggerGuestJoinWall(trig.reason)}
              className="px-2.5 py-1 rounded-lg bg-zinc-950/90 hover:bg-zinc-800 border border-amber-400/40 text-amber-200 text-[10.5px] font-bold cursor-pointer"
            >
              {trig.label}
            </button>
          ))}
        </div>
      </div>
    );
  };

  const renderJoinedRoomContextBanner = () => {
    if (!activeJoinedRoomMeta || isGuestPreviewMode) return null;
    return (
      <div
        className={`px-3.5 py-2.5 rounded-2xl border flex flex-wrap items-center justify-between gap-2 transition-all ${
          'bg-amber-50/95 border-amber-300 text-amber-950'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="px-2.5 py-0.5 rounded-full bg-teal-600 text-white font-label-sm text-[11px] font-semibold shrink-0">
            초대받은 공유방
          </span>
          <span className="font-label-sm text-[12.5px] font-extrabold break-keep">
            {activeJoinedRoomMeta.masterNickname}님이 초대한 『{activeJoinedRoomMeta.roomTitle}』
          </span>
          <span
            className={`text-[11px] font-bold break-keep ${
              'text-amber-800/85'
            }`}
          >
            · 내 공유방과 100% 분리 보관 중
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() =>
              selectOwnSharedRoom(
                activeJoinedRoomMeta.loungeType,
                activeJoinedRoomMeta.familyRoom
              )
            }
            className={`px-2.5 py-1 rounded-lg border text-[11.5px] font-extrabold cursor-pointer shrink-0 transition-all ${
              'bg-white border-amber-300 text-amber-900 hover:bg-amber-100'
            }`}
          >
            ↩️ 내 공유방으로 돌아가기
          </button>
          <button
            type="button"
            onClick={() => void leaveJoinedSharedRoom(activeJoinedRoomMeta.roomId)}
            title="이 초대받은 공유방에서 나가며 내 기기의 이 방 로컬 캐시 사진을 즉시 삭제합니다 (내 개인 얼굴 인식키와 내 사진은 100% 보존)"
            className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 text-rose-200 text-[11.5px] font-extrabold cursor-pointer shrink-0 transition-all"
          >
            이 공유방 나가기
          </button>
        </div>
      </div>
    );
  };

  const renderSharedRoomActionBar = (opts: {
    personaLabel: string;
    uploadLabel: string;
    inviteLabel: string;
    castLoungeLabel: string;
    onCopyInvite: () => void | Promise<void>;
  }) => (
    <div className="px-1 py-1 flex flex-col gap-2">
      {renderMemberPersonaPills(opts.personaLabel)}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        {/* 1단: 핵심 액션 (사진 올리기 · 초대 링크 복사) */}
        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2">
          <button
            type="button"
            onClick={() => useSaySeeStore.getState().requestAddMyPhotosToSharedRoom()}
            className="px-3.5 py-2.5 sm:py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-label-sm text-[12.5px] sm:text-[12px] font-bold shadow-xs flex items-center justify-center gap-1.5 cursor-pointer transition-all whitespace-nowrap"
          >
            <span>📤</span>
            <span>{opts.uploadLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => void opts.onCopyInvite()}
            className="px-3 py-2.5 sm:py-2 rounded-xl bg-white hover:bg-amber-50 border-2 border-amber-500/75 text-amber-900 font-label-sm text-[12px] sm:text-[11.5px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-all whitespace-nowrap"
          >
            <span>🔗</span>
            <span>{opts.inviteLabel}</span>
          </button>
        </div>

        {/* 2단: 보조 도구 3열 균등 세그먼트 바 (원본 동기화 · 크게 보기 · 다 같이 보기) */}
        <div className="p-1.5 rounded-xl bg-slate-100/90 border border-slate-200/90 grid grid-cols-3 sm:flex sm:items-center gap-1.5">
          <div className="min-w-0">{renderOriginalAutoSyncControl()}</div>
          <GhostCastLiveToolbar loungeLabel={opts.castLoungeLabel} compactGrid={true} />
        </div>
      </div>
    </div>
  );

  if (activeLoungeType === 'family') {
    return (
      <div className="flex flex-col gap-2.5">
        {renderMobileGuestPreviewBanner()}
        {renderJoinedRoomContextBanner()}
        {!activeJoinedRoomMeta && !isGuestPreviewMode && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[17px] md:text-[18px] text-slate-900 font-bold tracking-tight">
                {customFamilyRoomLabel}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-700 text-[11px] font-semibold">
                가족 공유방
              </span>
              <button
                type="button"
                onClick={() => useSaySeeStore.getState().setShowRenameSharedRoomModal(true)}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-teal-50 border border-slate-200 hover:border-teal-400 text-slate-700 hover:text-teal-800 text-[12px] font-medium cursor-pointer transition-colors"
              >
                방 이름 변경
              </button>
            </div>
          </div>
        )}
        {renderSharedRoomActionBar({
          personaLabel: `[${activeFamilyRoom}] 인물:`,
          uploadLabel: '가족 사진 올리기',
          inviteLabel: activeJoinedRoomMeta ? '초대방 링크 복사' : '가족방 초대 복사',
          castLoungeLabel: `패밀리 [${customFamilyRoomLabel}]`,
          onCopyInvite: async () => {
            const customTitle = customFamilyRoomLabel.endsWith('방')
              ? customFamilyRoomLabel
              : `${customFamilyRoomLabel} 가족 사진방`;
            const ok = await copyAuthenticatedRoomInviteFlow({
              loungeType: 'family',
              familyRoom: activeFamilyRoom,
              defaultHostLabel: '가족방장',
              roomTitle: customTitle,
              promptLabel: `『${customTitle}』 초대 링크를 복사해 공유하세요:`,
            });
            if (!ok) return;
            const targetLabel = activeJoinedRoomMeta
              ? `${activeJoinedRoomMeta.masterNickname} · ${activeJoinedRoomMeta.roomTitle}`
              : customTitle;
            useSaySeeStore
              .getState()
              .showToast(`『${targetLabel}』 초대 링크가 복사되었습니다! (발급 후 14일간 유효 · 카톡방에 바로 붙여넣어 공유하세요)`);
          },
        })}
        {renderStorageCheckAndSyncDetail()}
      </div>
    );
  }

  if (activeLoungeType === 'club') {
    const isForestTheme = clubBannerBgTheme === 'forest';
    return (
      <div className="flex flex-col gap-2.5">
        {renderMobileGuestPreviewBanner()}
        {renderJoinedRoomContextBanner()}
        {/* 동호회·모임 전용 헤더 바 (동창회와 동일한 간판·초대장 열기/접기 및 후원 문구 통일) */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-headline-sm text-[18px] md:text-[20px] text-white font-extrabold tracking-tight">
              {clubBannerTitle}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-400/15 border border-emerald-300/30 text-emerald-300 text-[11px] font-bold">
              모임 사진 공유
            </span>
            {!activeJoinedRoomMeta && !isGuestPreviewMode && (
              <button
                type="button"
                onClick={() => useSaySeeStore.getState().setShowRenameSharedRoomModal(true)}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-400 text-slate-700 hover:text-blue-800 text-[12px] font-medium cursor-pointer transition-colors"
              >
                방 이름 변경
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowClubCover((v) => !v)}
              className="px-3 py-1.5 rounded-xl bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 text-[12.5px] font-extrabold select-none shadow-sm cursor-pointer transition-all"
            >
              {showClubCover ? '간판 접기 ▴' : '간판·초대장 열기 ▾'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (isGuestPreviewMode) {
                  triggerGuestJoinWall('내 얼굴이 나온 모임 사진만 다 찾기');
                  return;
                }
                void findMySchoolDaysPhotosFast();
              }}
              className="px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 font-label-sm text-[11.5px] font-semibold cursor-pointer whitespace-nowrap"
            >
              내 모임 사진 1초 찾기
            </button>
          </div>
        </div>

        {/* 사용자가 [🏕️ 간판·초대장 열기 ▾]를 눌렀을 때 펼쳐지는 동호회·모임 간판 */}
        {showClubCover && (
          <div
            data-keep-dark="true"
            className={`relative rounded-xl overflow-hidden border px-5 py-4 transition-all ${
              isForestTheme
                ? 'bg-gradient-to-r from-[#163325] via-[#1E4432] to-[#142B1F] border-[#6A9E82]/60 shadow-[inset_0_0_32px_rgba(0,0,0,0.45)]'
                : 'bg-gradient-to-r from-[#4A221D] via-[#7A3522] to-[#361D33] border-amber-300/50 shadow-[inset_0_0_32px_rgba(0,0,0,0.4)]'
            }`}
          >
            <div className="relative z-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3.5">
              <div className="flex flex-wrap items-center gap-3 text-[12px] text-white/85">
                <button
                  type="button"
                  onClick={() => setClubBannerBgTheme(isForestTheme ? 'sunset' : 'forest')}
                  className="underline hover:text-white cursor-pointer font-bold whitespace-nowrap"
                >
                  {isForestTheme ? '노을 캠핑 배경으로 변경' : '숲속 필드 배경으로 변경'}
                </button>

                <span className="text-white/40">|</span>

                {editingClubTitle ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const trimmed = clubTitleDraft.trim();
                      if (trimmed) setClubBannerTitle(trimmed);
                      setEditingClubTitle(false);
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={clubTitleDraft}
                      onChange={(e) => setClubTitleDraft(e.target.value)}
                      placeholder="예: 주말 산악 · 골프 모임방"
                      className="px-2.5 py-1 rounded bg-black/60 border border-amber-300/70 text-white text-[12px] font-bold w-44 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1 rounded bg-slate-900 text-white text-[11.5px] font-extrabold whitespace-nowrap cursor-pointer"
                    >
                      적용
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setClubTitleDraft(clubBannerTitle);
                      setEditingClubTitle(true);
                    }}
                    className="underline text-amber-200 hover:text-amber-100 cursor-pointer font-bold whitespace-nowrap"
                  >
                    모임 이름 변경
                  </button>
                )}
              </div>

              <div className="flex flex-col items-start lg:items-center text-left lg:text-center gap-0.5 min-w-0">
                <h2 className="font-headline-md text-[19px] sm:text-[22px] md:text-[25px] text-white font-semibold tracking-tight drop-shadow-[0_2px_8px_rgba(0,0,0,0.5)] break-keep">
                  {clubBannerTitle}
                </h2>
                <span className="text-[12px] text-amber-200/95 font-medium">
                  모임 사진 공유방
                </span>
              </div>

              <button
                type="button"
                onClick={() => void handleCopyClubInviteHook()}
                className={`px-4 py-2 rounded-xl font-label-sm text-[12px] font-extrabold transition-all shadow-md shrink-0 whitespace-nowrap cursor-pointer ${
                  clubInviteCopied
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-900 hover:bg-slate-800 text-white'
                }`}
              >
                {clubInviteCopied ? '✓ 단톡방 초대장 복사됨!' : '단톡방 초대 문구 복사'}
              </button>
            </div>
          </div>
        )}

        {/* 하단 2단 액션·도구 바 */}
        {renderSharedRoomActionBar({
          personaLabel: '회원별 사진 찾기:',
          uploadLabel: '모임 사진 올리기',
          inviteLabel: '모임방 초대 복사',
          castLoungeLabel: '동호회·모임 사진 공유방',
          onCopyInvite: async () => {
            const ok = await copyAuthenticatedRoomInviteFlow({
              loungeType: 'club',
              familyRoom: '우리집',
              defaultHostLabel: '모임방장',
              roomTitle: `${clubBannerTitle}`,
              promptLabel: `『${clubBannerTitle}』 초대 링크를 복사해 공유하세요:`,
            });
            if (!ok) return;
            useSaySeeStore
              .getState()
              .showToast(`『${clubBannerTitle}』 초대 링크가 복사되었습니다! (발급 후 14일간 유효 · 카톡방에 바로 붙여넣어 공유하세요)`);
          },
        })}

        {/* 남은 용량 대비 가능/불가능 안내 및 내 기기 저장 폴더 열기 */}
        {renderStorageCheckAndSyncDetail()}
      </div>
    );
  }

  if (activeLoungeType === 'work') {
    return <WorkLoungeB2BHub />;
  }

  // student ('🎓 동창회 (사진 공유)')
  return (
    <div className="flex flex-col gap-2.5">
      {renderMobileGuestPreviewBanner()}
      {renderJoinedRoomContextBanner()}
      <AlumniRetroBannerAndTwoTrackBar
        onOpenWaitingRoom={() => {
          setDesktopTab('trash');
          setMobileTab('trash');
        }}
      />

      {renderSharedRoomActionBar({
        personaLabel: '동창 이름 검색:',
        uploadLabel: '동창회 사진 올리기',
        inviteLabel: '동창회 초대 복사',
        castLoungeLabel: '동창회 사진 공유방',
        onCopyInvite: async () => {
          const ok = await copyAuthenticatedRoomInviteFlow({
            loungeType: 'student',
            familyRoom: '우리집',
            defaultHostLabel: '동기회장',
            roomTitle: `${alumniBannerTitle}`,
            promptLabel: `『${alumniBannerTitle}』 초대 링크를 복사해 공유하세요:`,
          });
          if (!ok) return;
          useSaySeeStore
            .getState()
            .showToast(`『${alumniBannerTitle}』 초대 링크가 복사되었습니다! (발급 후 14일간 유효 · 카톡방에 바로 붙여넣어 공유하세요)`);
        },
      })}

      {renderStorageCheckAndSyncDetail()}
    </div>
  );
};
