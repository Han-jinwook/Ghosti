import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
import { jumpToGhostSecretary } from '../../components/GhostSecretaryFirstGuard';
import { LoungeDoorBanner } from './LoungeDoorBanner';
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
  BROWSER_STORAGE_ESTIMATE_MIN_QUOTA_BYTES,
  SHARED_ROOM_MIN_FREE_BYTES,
  getRoomOriginalSyncStorageKey,
  hasPhotoShareProAccess,
  requestPhotoShareProOrPrompt,
} from './loungeRoomPermissions';
import {
  buildAndroidSafeAppProbeIntentUrl,
  buildShareRoomInviteHttpsUrl,
  buildShareRoomNativeSchemeUrl,
  copyInviteTextReliably,
  readCurrentInviteDisplayMeta,
  resolveDefaultRoomTitle,
} from '../../services/shareInviteDeepLinkBridge';
import {
  backfillMyUploadedRoomOriginalsToPeerTunnels,
  collectActiveRoomTunnelTargets,
  deleteSharedPhotoRoomAsHost,
  dismissDeletedPhotoRoomNotice,
  ensureMyRoomAndInviteToken,
  fetchDeletedPhotoRoomNotices,
  fetchSharedPhotoRoomTunnel,
  flushPendingRoomTunnelOriginals,
  getPrewarmedRoomInviteTokenSync,
  kickMemberFromSupabaseSharedPhotoRoom,
  notifyZCoreRoomDeletedSafe,
  registerSharedPhotoRoomTunnel,
  reseedRoomPhotosForInvite,
  type DeletedPhotoRoomNotice,
} from '../../services/sharedPhotoRoomSupabase';
import { removeSharedRoomSlot } from './customFamilyRoomSlots';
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
    isLoadingSharedRoomPhotos,
  } = useSaySeeStore();

  const { getDisplayName: getFamilyRoomDisplayName } = useCustomFamilyRoomSlots();
  const customFamilyRoomLabel = getFamilyRoomDisplayName(activeFamilyRoom || '우리집');
  const { primaryKey: roomSyncStorageKey, legacyKey: legacyRoomSyncStorageKey } =
    getRoomOriginalSyncStorageKey({
      activeLoungeType,
      activeFamilyRoom,
      activeJoinedRoomId: activeJoinedRoomMeta?.roomId,
      activeSharedRoomId,
    });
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
  const [diskSpaceLowNotice, setDiskSpaceLowNotice] = useState<string | null>(null);
  const hasRealZCoreFreeBytesRef = useRef<boolean>(false);
  const [downloadDirPath, setDownloadDirPath] = useState(
    `내 PC [사진]\\Ghosti_Shared_Rooms\\${defaultRoomFolderLabel}`
  );
  const [openingOriginalDir, setOpeningOriginalDir] = useState(false);
  const [pickingOriginalDir, setPickingOriginalDir] = useState(false);
  const [showDeleteRoomModal, setShowDeleteRoomModal] = useState(false);
  const [deleteFarewellDraft, setDeleteFarewellDraft] = useState('');
  const [deletingRoom, setDeletingRoom] = useState(false);
  const [deleteRoomError, setDeleteRoomError] = useState('');
  const [deletedRoomNotices, setDeletedRoomNotices] = useState<DeletedPhotoRoomNotice[]>([]);

  // 방원 1회 작별 안내 조회 + 삭제된 방 PC 동기화 자동 해제(원본 100% 보존 · 기본 폴더 _(방 삭제됨))
  useEffect(() => {
    if (isGuestPreviewMode || !hasAuthenticatedHubAccountSession()) {
      setDeletedRoomNotices([]);
      return;
    }
    let cancelled = false;
    void fetchDeletedPhotoRoomNotices().then((notices) => {
      if (cancelled) return;
      setDeletedRoomNotices(notices);
      if (notices.length > 0) {
        const deletedIds = new Set(notices.map((n) => n.roomId));
        for (const n of notices) {
          void notifyZCoreRoomDeletedSafe(n.roomId, n.roomTitle);
        }
        const stNow = useSaySeeStore.getState();
        if (stNow.activeJoinedRoomMeta && deletedIds.has(stNow.activeJoinedRoomMeta.roomId)) {
          useSaySeeStore.setState({ activeJoinedRoomMeta: null, activeSharedRoomId: null });
        }
        const filteredJoined = (stNow.joinedSharedRooms || []).filter(
          (jr) => !deletedIds.has(jr.roomId)
        );
        if (filteredJoined.length !== (stNow.joinedSharedRooms || []).length) {
          useSaySeeStore.setState({ joinedSharedRooms: filteredJoined });
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isGuestPreviewMode, activeLoungeType]);

  const currentHostRoomTitleForDelete =
    activeLoungeType === 'family'
      ? customFamilyRoomLabel
      : activeLoungeType === 'club'
      ? clubBannerTitle
      : alumniBannerTitle;

  const handleConfirmDeleteMyRoom = async () => {
    if (deletingRoom || activeJoinedRoomMeta || isGuestPreviewMode) return;
    setDeletingRoom(true);
    setDeleteRoomError('');
    try {
      const targetId = activeTargetRoomId;
      let notifiedCount = 0;
      if (targetId) {
        const res = await deleteSharedPhotoRoomAsHost({
          roomId: targetId,
          roomTitle: currentHostRoomTitleForDelete,
          farewellMessage: deleteFarewellDraft.trim(),
        });
        if (!res.ok) {
          const errMsg =
            res.reason === 'ONLY_HOST_CAN_DELETE_ROOM'
              ? '방장 계정에서만 이 공유방을 삭제할 수 있습니다.'
              : '공유방을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.';
          setDeleteRoomError(errMsg);
          useSaySeeStore.getState().showToast(errMsg);
          return;
        }
        notifiedCount = res.notifiedMemberCount || 0;
      }
      // 로컬 슬롯 제거 (5칸 중 1칸 즉시 복구) + 동기화 설정 OFF
      const remainingSlots = removeSharedRoomSlot(activeLoungeType, activeFamilyRoom);
      persistRoomSyncSetting(false, downloadDirPath);
      setP2pOriginalSummoned(false);
      setShowStorageCheckBanner(false);
      setShowDeleteRoomModal(false);
      setDeleteFarewellDraft('');

      const st = useSaySeeStore.getState();
      const cleanedAdded = (st.sharedRoomAddedPhotos || []).filter(
        (p) => !targetId || p.sharedRoomId !== targetId
      );
      useSaySeeStore.setState({
        sharedRoomAddedPhotos: cleanedAdded,
        activeSharedRoomId: null,
        ...(remainingSlots.length > 0 ? { activeFamilyRoom: remainingSlots[0].id } : {}),
      });
      void useSaySeeStore.getState().syncActiveSharedRoomFromSupabase();

      const memberMsg =
        notifiedCount > 0 ? ` (참여 멤버 ${notifiedCount}명에게 작별 안내 전달)` : '';
      useSaySeeStore
        .getState()
        .showToast(
          `『${currentHostRoomTitleForDelete}』 공유방을 삭제했습니다.${memberMsg} 내 PC/폰 원본 사진은 안전하게 보관되어 있습니다.`
        );
    } finally {
      setDeletingRoom(false);
    }
  };

  const renderDeletedRoomNoticesBanner = () => {
    if (deletedRoomNotices.length === 0) return null;
    return (
      <div className="flex flex-col gap-2">
        {deletedRoomNotices.map((notice) => (
          <div
            key={notice.roomId}
            className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 flex flex-wrap items-center justify-between gap-2 shadow-2xs"
          >
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[12.5px] font-bold break-keep">
                📢 {notice.ownerNickname || '방장님'}이 『{notice.roomTitle}』 사진 공유방을 종료(삭제)했습니다.
              </span>
              {notice.farewellMessage && (
                <span className="text-[12px] text-amber-900 font-medium break-keep">
                  💬 방장 메시지: &ldquo;{notice.farewellMessage}&rdquo;
                </span>
              )}
              <span className="text-[11.5px] text-amber-800/90 break-keep">
                내 PC·스마트폰에 저장 및 동기화된 원본 사진은 그대로 안전하게 보관되어 있습니다.
              </span>
            </div>
            <button
              type="button"
              onClick={async () => {
                setDeletedRoomNotices((prev) => prev.filter((n) => n.roomId !== notice.roomId));
                await dismissDeletedPhotoRoomNotice(notice.roomId);
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[12px] font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              확인
            </button>
          </div>
        ))}
      </div>
    );
  };

  const renderDeleteRoomConfirmModal = () => {
    if (!showDeleteRoomModal || typeof document === 'undefined') return null;
    const photoCountNow = activeRoomPhotoCount;
    return createPortal(
      <div
        className="fixed inset-0 z-[9999] bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4"
        onClick={() => {
          if (!deletingRoom) {
            setDeleteRoomError('');
            setShowDeleteRoomModal(false);
          }
        }}
      >
        <div
          className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 flex flex-col gap-3.5 text-slate-900"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-[16px] font-extrabold text-slate-900">
              『{currentHostRoomTitleForDelete}』 공유방을 삭제할까요?
            </h3>
            <button
              type="button"
              disabled={deletingRoom}
              onClick={() => {
                setDeleteRoomError('');
                setShowDeleteRoomModal(false);
              }}
              className="text-slate-400 hover:text-slate-700 text-[18px] leading-none cursor-pointer"
              aria-label="닫기"
            >
              ✕
            </button>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[12.5px] text-slate-700 leading-relaxed flex flex-col gap-1">
            <span>• 공유방 목록과 초대 링크가 종료되며, 방 안의 공유 사진({photoCountNow}장)이 정리됩니다.</span>
            <span className="font-bold text-teal-800">
              • 방장과 멤버 각자의 PC·스마트폰에 저장·동기화된 원본 사진은 절대 삭제되지 않고 그대로 유지됩니다.
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] font-bold text-slate-700">
              방원들에게 전달할 한마디 (선택 입력)
            </label>
            <textarea
              rows={2}
              maxLength={200}
              value={deleteFarewellDraft}
              onChange={(e) => setDeleteFarewellDraft(e.target.value)}
              placeholder="예: 사진 모두 잘 보관해서 이 방은 정리합니다. 새 방으로 다시 초대할게요!"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-[12.5px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-500 resize-none"
            />
          </div>
          {deleteRoomError && (
            <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[12px] font-semibold">
              {deleteRoomError}
            </div>
          )}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={deletingRoom}
              onClick={() => {
                setDeleteRoomError('');
                setShowDeleteRoomModal(false);
              }}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[12.5px] font-bold cursor-pointer"
            >
              취소
            </button>
            <button
              type="button"
              disabled={deletingRoom}
              onClick={() => void handleConfirmDeleteMyRoom()}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[12.5px] font-bold cursor-pointer disabled:opacity-50"
            >
              {deletingRoom ? '삭제 중...' : '방 삭제하기'}
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  };
  const [zCoreConnected, setZCoreConnected] = useState(() => zCoreBridge.isConnected);
  const [pendingHostOriginalCount, setPendingHostOriginalCount] = useState(0);
  const [waitingForHostPcNotice, setWaitingForHostPcNotice] = useState(false);
  const [hostTunnelOnlineState, setHostTunnelOnlineState] = useState<boolean>(true);
  const [syncedOriginalFileCount, setSyncedOriginalFileCount] = useState(0);
  const [hasCheckedOriginalSyncForRoom, setHasCheckedOriginalSyncForRoom] = useState(false);
  const [loadedRoomSyncKey, setLoadedRoomSyncKey] = useState('');
  const activeRoomSyncKeyRef = React.useRef(roomSyncStorageKey);
  activeRoomSyncKeyRef.current = roomSyncStorageKey;
  const [showClubCover, setShowClubCover] = useState(false);
  const [clubBannerBgTheme, setClubBannerBgTheme] = useState<'forest' | 'sunset'>('forest');
  const [editingClubTitle, setEditingClubTitle] = useState(false);
  const [clubTitleDraft, setClubTitleDraft] = useState(clubBannerTitle);
  const [clubInviteCopied, setClubInviteCopied] = useState(false);

  useEffect(() => {
    setZCoreConnected(zCoreBridge.isConnected);
    return zCoreBridge.subscribe((connected) => {
      setZCoreConnected(connected);
    });
  }, []);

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
        const enabled = Boolean(parsed.enabled);
        setP2pOriginalSummoned(enabled);
        // 원본 동기화 ON 상태인 공유방은 새로고침(F5) 후에도 저장 경로 안내창이 사라지지 않도록 유지
        setShowStorageCheckBanner(enabled);
        setDownloadDirPath(savedDir && !isLegacyPlaceholder ? savedDir : fallbackDisplay);
        setLoadedRoomSyncKey(roomSyncStorageKey);
        return;
      }
    } catch {
      /* ignore */
    }
    setP2pOriginalSummoned(false);
    setShowStorageCheckBanner(false);
    setDownloadDirPath(fallbackDisplay);
    setLoadedRoomSyncKey(roomSyncStorageKey);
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
    if (
      !showStorageCheckBanner ||
      hasRealZCoreFreeBytesRef.current ||
      typeof navigator === 'undefined' ||
      !navigator.storage?.estimate
    ) {
      return;
    }
    let cancelled = false;
    void navigator.storage
      .estimate()
      .then((est) => {
        if (cancelled || hasRealZCoreFreeBytesRef.current) return;
        const quota = typeof est.quota === 'number' ? est.quota : 0;
        const usage = typeof est.usage === 'number' ? est.usage : 0;
        if (quota > usage && quota > 0) {
          const freeBytes = quota - usage;
          const freeGb = freeBytes / (1024 * 1024 * 1024);
          if (freeGb >= 0.1) {
            setEstimatedFreeStorageGb(`${freeGb.toFixed(1)}GB`);
          }
          // iOS Safari / 시크릿 모드(quota <= 1~2GB 샌드박스 제한) 오탐 차단을 위해 quota > 8GB일 때만 3GB 가드 작동
          if (
            quota > BROWSER_STORAGE_ESTIMATE_MIN_QUOTA_BYTES &&
            freeBytes < SHARED_ROOM_MIN_FREE_BYTES &&
            p2pOriginalSummoned
          ) {
            setP2pOriginalSummoned(false);
            persistRoomSyncSetting(false, downloadDirPath);
            setDiskSpaceLowNotice(
              `저장 드라이브 여유 공간이 부족해(${freeGb.toFixed(1)}GB 남음) 원본 동기화를 잠시 멈췄어요. 여유 공간을 확보하거나 [저장 폴더 변경]으로 다른 드라이브를 지정해 주세요.`
            );
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [showStorageCheckBanner, p2pOriginalSummoned]);

  // PhotoDetailModal 오프라인 배너의 [방장 PC 켜지면 자동 받기(원본 동기화) 켜기] 버튼과 스위치 즉시 동기화
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onExternalEnableSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{ storageKey?: string }>).detail;
      if (detail?.storageKey && detail.storageKey !== roomSyncStorageKey && detail.storageKey !== legacyRoomSyncStorageKey) {
        return;
      }
      if (!hasPhotoShareProAccess()) return;
      setP2pOriginalSummoned(true);
      setShowStorageCheckBanner(true);
      persistRoomSyncSetting(true, downloadDirPath);
      void callZCoreSharedRoomOriginals({ openExplorer: false, syncEnabledOverride: true });
    };
    window.addEventListener('ghosti:enable-room-original-sync', onExternalEnableSync);
    return () => {
      window.removeEventListener('ghosti:enable-room-original-sync', onExternalEnableSync);
    };
  }, [roomSyncStorageKey, legacyRoomSyncStorageKey, downloadDirPath]);

  const handleCopyClubInviteHook = async () => {
    const ok = await copyAuthenticatedRoomInviteFlow({
      loungeType: 'club',
      familyRoom: '우리집',
      defaultHostLabel: '모임총무',
      roomTitle: `${clubBannerTitle}`,
      promptLabel: '모임방 초대 링크를 복사해 공유하세요:',
      formatCopyText: (clubInviteUrl) =>
        `[${clubBannerTitle}] 이번 모임 사진이 올라왔습니다! 만료 없는 평생 무료 앨범 구경·1초 검색을 설치·로그인 없이 바로 체험해 보세요 \n${clubInviteUrl}`,
    });
    if (!ok) return;
    setClubInviteCopied(true);
    setTimeout(() => setClubInviteCopied(false), 2600);
  };

  const merlinAuthEmail = useSaySeeStore((s) => s.merlinAuth?.email || '');
  const currentUserEmailLower = (
    merlinAuthEmail ||
    (typeof window !== 'undefined' ? localStorage.getItem('ghosti_hub_user_email') || '' : '')
  )
    .trim()
    .toLowerCase();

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
  // [원본 동기화 대상 범위 — 타 멤버 사진 전용]:
  // 내가 올린 사진(본인 계정)은 제외하고, 다른 멤버가 올린 사진만 내 지정 폴더에 원본 동기화합니다.
  const otherMembersRoomPhotos = visibleRoomPhotos.filter((p) => {
    const upEmail = (p.sharedUploaderEmail || '').trim().toLowerCase();
    if (!currentUserEmailLower) return true;
    return Boolean(upEmail) && upEmail !== currentUserEmailLower;
  });
  const myUploadedRoomPhotos = visibleRoomPhotos.filter((p) => {
    const upEmail = (p.sharedUploaderEmail || '').trim().toLowerCase();
    return Boolean(currentUserEmailLower && upEmail && upEmail === currentUserEmailLower);
  });
  const activeRoomPhotoCount = otherMembersRoomPhotos.length;
  const firstOtherMemberPhotoId = otherMembersRoomPhotos[0]?.id || '';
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
    syncEnabledOverride?: boolean;
  }): Promise<{ ok: boolean; downloadDir?: string; pendingHostCount?: number }> => {
    const reqSyncKey = roomSyncStorageKey;
    const effectiveSyncEnabled = opts.syncEnabledOverride ?? p2pOriginalSummoned;
    const rawDir = (opts.customDirOverride ?? downloadDirPath).trim();
    const effectiveCustomDir = rawDir.startsWith('내 PC [사진]') ? '' : rawDir;

    // [타 멤버 사진 전용 동기화]: 내가 올린 사진(본인 계정)은 제외하고, 다른 멤버가 올린 사진만 지정 폴더에 동기화
    const itemsPayload = otherMembersRoomPhotos.slice(0, 300).map((p) => ({
      id: p.id,
      name: p.name,
      originalName: p.name,
      originalByteSize: p.size || 0,
      fullPath: '',
      fullUrl: p.fullUrl || '',
      thumbUrl: p.thumbUrl || '',
    }));

    // 서버에서 방장/업로더 PC의 활성 듀얼 엔진 직통 HTTPS 터널 정보 조회 (정식 멤버 인증 통과 시에만 반환)
    const tunnelInfo =
      activeTargetRoomId && (effectiveSyncEnabled || opts.openExplorer)
        ? await fetchSharedPhotoRoomTunnel(activeTargetRoomId)
        : { ok: false, tunnelUrl: '', photoTunnelKey: '', hostOnline: false, peers: [] };
    if (activeRoomSyncKeyRef.current === reqSyncKey && (effectiveSyncEnabled || opts.openExplorer)) {
      setHostTunnelOnlineState(
        Boolean((!activeJoinedRoomMeta && zCoreBridge.isConnected) || tunnelInfo.hostOnline)
      );
    }

    // 자기 자신(내 계정) PC 터널을 제외하고 오직 타 멤버의 온라인 PC 터널만 전달해 셀프 루프백 타임아웃(1장당 40~80초 블로킹) 원천 차단
    const remotePeerTargets = collectActiveRoomTunnelTargets(tunnelInfo, currentUserEmailLower);
    const primaryRemote = remotePeerTargets[0];

    try {
      const resp = await fetch(getZCoreUrl('/__club/download-originals'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: activeTargetRoomId,
          syncEnabled: effectiveSyncEnabled,
          mirrorCleanup: !isLoadingSharedRoomPhotos && itemsPayload.length > 0,
          openExplorer: opts.openExplorer,
          roomLabel: defaultRoomFolderLabel,
          customDir: effectiveCustomDir,
          tunnelUrl: primaryRemote?.tunnelUrl || '',
          photoTunnelKey: primaryRemote?.photoTunnelKey || '',
          peers: remotePeerTargets,
          items: itemsPayload,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          reason?: string;
          downloadDir?: string;
          freeBytes?: number;
          freeGb?: number;
          fileCount?: number;
          savedCount?: number;
          alreadySyncedCount?: number;
          pendingHostCount?: number;
          waitingForHostPc?: boolean;
        } | null;
        if (data && typeof data.freeBytes === 'number' && data.freeBytes >= 0) {
          hasRealZCoreFreeBytesRef.current = true;
          const realGb =
            typeof data.freeGb === 'number' && data.freeGb >= 0
              ? data.freeGb
              : Number((data.freeBytes / (1024 * 1024 * 1024)).toFixed(1));
          setEstimatedFreeStorageGb(`${realGb.toFixed(1)}GB`);
          if (data.reason === 'DISK_SPACE_LOW' || data.freeBytes < SHARED_ROOM_MIN_FREE_BYTES) {
            if (activeRoomSyncKeyRef.current === reqSyncKey) {
              setP2pOriginalSummoned(false);
              setShowStorageCheckBanner(true);
              persistRoomSyncSetting(false, data.downloadDir || downloadDirPath);
              setDiskSpaceLowNotice(
                `저장 드라이브 여유 공간이 부족해(${realGb.toFixed(1)}GB 남음) 원본 동기화를 잠시 멈췄어요. 여유 공간을 확보하거나 [저장 폴더 변경]으로 다른 드라이브를 지정해 주세요.`
              );
            }
            return { ok: false, downloadDir: data.downloadDir };
          }
          setDiskSpaceLowNotice(null);
        }
        if (data?.ok) {
          if (activeRoomSyncKeyRef.current !== reqSyncKey) {
            return { ok: true, downloadDir: data.downloadDir };
          }
          if (data.downloadDir) {
            setDownloadDirPath(data.downloadDir);
            persistRoomSyncSetting(effectiveSyncEnabled, data.downloadDir);
          }
          if (effectiveSyncEnabled && !opts.openExplorer) {
            const pend = Number(data.pendingHostCount || 0);
            const syncedCnt = Number(data.savedCount || 0) + Number(data.alreadySyncedCount || 0);
            setPendingHostOriginalCount(pend);
            setWaitingForHostPcNotice(pend > 0);
            setSyncedOriginalFileCount(syncedCnt);
            setHasCheckedOriginalSyncForRoom(true);
            return { ok: true, downloadDir: data.downloadDir, pendingHostCount: pend };
          }
          if (!effectiveSyncEnabled) {
            setPendingHostOriginalCount(0);
            setWaitingForHostPcNotice(false);
            setSyncedOriginalFileCount(0);
          }
          return { ok: true, downloadDir: data.downloadDir, pendingHostCount: pendingHostOriginalCount };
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

  const handleToggleOriginalSyncPower = (nextEnabled?: boolean) => {
    if (isGuestPreviewMode) {
      triggerGuestJoinWall('📸 내 폰 사진도 이 방에 올리기');
      return;
    }
    const next = typeof nextEnabled === 'boolean' ? nextEnabled : !p2pOriginalSummoned;
    // [SSOT v5.3] 원본 자동 동기화 ON 전환은 👑 귀신 Pro 전용 (끄기 OFF 및 기저장 원본 폴더 열기는 해지 후에도 항상 무료 보존)
    if (next && !requestPhotoShareProOrPrompt('내 PC/폰 폴더 전체 원본 자동 동기화')) {
      return;
    }
    setP2pOriginalSummoned(next);
    if (next) {
      setShowStorageCheckBanner(true);
      // 원본 동기화 ON 즉시 방장/수신 PC의 활성 직통 터널을 서버에 즉시 등록해 타 멤버 스마트폰 직송 수신을 0초 만에 보장
      if (activeTargetRoomId && zCoreBridge.isConnected && hasAuthenticatedHubAccountSession()) {
        void fetch(getZCoreUrl('/__club/tunnel'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roomId: activeTargetRoomId }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((d: { ok?: boolean; tunnelUrl?: string; photoTunnelKey?: string } | null) => {
            if (d?.ok && d.tunnelUrl && d.photoTunnelKey) {
              return registerSharedPhotoRoomTunnel({
                roomId: activeTargetRoomId,
                tunnelUrl: d.tunnelUrl,
                photoTunnelKey: d.photoTunnelKey,
              });
            }
            return false;
          })
          .catch(() => {});
      }
    }
    persistRoomSyncSetting(next, downloadDirPath);
    void callZCoreSharedRoomOriginals({ openExplorer: false, syncEnabledOverride: next });
  };

  const handlePickSyncFolderDialog = async () => {
    if (pickingOriginalDir) return;
    if (!zCoreBridge.isConnected) {
      useSaySeeStore
        .getState()
        .showToast('저장 폴더 선택은 귀신같이 PC 엔진(Z-Core) 연결 상태에서 바로 사용할 수 있습니다.');
      return;
    }
    setPickingOriginalDir(true);
    try {
      const rawCur = downloadDirPath.trim().startsWith('내 PC [사진]') ? '' : downloadDirPath.trim();
      const resp = await fetch(getZCoreUrl('/__club/pick-sync-folder'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: activeTargetRoomId,
          roomLabel: defaultRoomFolderLabel,
          currentDir: rawCur,
          syncEnabled: p2pOriginalSummoned,
        }),
      });
      if (!resp.ok) {
        useSaySeeStore
          .getState()
          .showToast('폴더 선택 기능을 사용하려면 최신 귀신같이 PC 엔진 업데이트가 필요합니다.');
        return;
      }
      const data = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        cancelled?: boolean;
        selectedDir?: string;
        freeBytes?: number;
        freeGb?: number;
        error?: string;
      } | null;
      if (data?.cancelled) return;
      if (data?.ok && data.selectedDir) {
        if (typeof data.freeBytes === 'number' && data.freeBytes >= 0) {
          hasRealZCoreFreeBytesRef.current = true;
          const pickedGb =
            typeof data.freeGb === 'number' && data.freeGb >= 0
              ? data.freeGb
              : Number((data.freeBytes / (1024 * 1024 * 1024)).toFixed(1));
          setEstimatedFreeStorageGb(`${pickedGb.toFixed(1)}GB`);
          if (data.freeBytes >= SHARED_ROOM_MIN_FREE_BYTES) {
            setDiskSpaceLowNotice(null);
          } else {
            setDiskSpaceLowNotice(
              `선택한 드라이브의 여유 공간이 부족합니다(${pickedGb.toFixed(1)}GB 남음 · 최소 3GB 필요). 다른 드라이브를 선택해 주세요.`
            );
          }
        }
        setDownloadDirPath(data.selectedDir);
        persistRoomSyncSetting(p2pOriginalSummoned, data.selectedDir);
        if (p2pOriginalSummoned) {
          await callZCoreSharedRoomOriginals({
            openExplorer: false,
            customDirOverride: data.selectedDir,
            syncEnabledOverride: true,
          });
        }
        useSaySeeStore
          .getState()
          .showToast(
            `[원본 저장 폴더 변경 완료] '${data.selectedDir}' 폴더가 지정되었습니다.`
          );
      } else if (data?.error) {
        useSaySeeStore.getState().showToast(data.error);
      }
    } catch {
      useSaySeeStore
        .getState()
        .showToast('폴더 선택창을 여는 중 일시적인 오류가 발생했습니다.');
    } finally {
      setPickingOriginalDir(false);
    }
  };

  // 공유방 진입 시 및 30초 주기로 ① 대기 중인 업로드 원본 직송 플러시 + ② 내가 올린 기존 사진 원본을 타 멤버 온라인 PC 터널로 자동 보충
  const myUploadedCount = myUploadedRoomPhotos.length;
  const hasLocalPhotosReady = photos.length > 0;
  useEffect(() => {
    if (!activeTargetRoomId || isGuestPreviewMode || !hasAuthenticatedHubAccountSession()) return;
    const runPeerBackfillOnce = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void flushPendingRoomTunnelOriginals(activeTargetRoomId).catch(() => {});
      if (myUploadedCount > 0 && hasLocalPhotosReady && !isLoadingSharedRoomPhotos) {
        void backfillMyUploadedRoomOriginalsToPeerTunnels({
          roomId: activeTargetRoomId,
          roomLabel: defaultRoomFolderLabel,
          myUploadedRoomPhotos,
          localPhotos: photos,
        }).catch(() => {});
      }
    };
    runPeerBackfillOnce();
    const timer = window.setInterval(runPeerBackfillOnce, 30_000);
    return () => window.clearInterval(timer);
  }, [activeTargetRoomId, isGuestPreviewMode, myUploadedCount, hasLocalPhotosReady, isLoadingSharedRoomPhotos]);

  // [원본 동기화 ON 상태 자동 실행 — 방 전환 시 새 방 경로(loadedRoomSyncKey) 복원 완료 후에만 실행해 타 방 폴더 오염·오삭제 0% 차단]:
  const lastAutoSyncedSigRef = React.useRef('');
  useEffect(() => {
    if (
      !p2pOriginalSummoned ||
      !activeTargetRoomId ||
      !zCoreConnected ||
      isLoadingSharedRoomPhotos ||
      loadedRoomSyncKey !== roomSyncStorageKey
    ) {
      return;
    }
    const sig = `${activeTargetRoomId}|${activeRoomPhotoCount}|${firstOtherMemberPhotoId}|${downloadDirPath}`;
    if (lastAutoSyncedSigRef.current !== sig) {
      lastAutoSyncedSigRef.current = sig;
      void callZCoreSharedRoomOriginals({ openExplorer: false, syncEnabledOverride: true });
    }
    const intervalMs = waitingForHostPcNotice ? 45_000 : 60_000;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void callZCoreSharedRoomOriginals({ openExplorer: false, syncEnabledOverride: true });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [
    p2pOriginalSummoned,
    zCoreConnected,
    isLoadingSharedRoomPhotos,
    waitingForHostPcNotice,
    activeTargetRoomId,
    activeRoomPhotoCount,
    firstOtherMemberPhotoId,
    downloadDirPath,
    loadedRoomSyncKey,
    roomSyncStorageKey,
  ]);

  const renderOriginalAutoSyncControl = () => (
    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0 max-w-full">
      {p2pOriginalSummoned && activeRoomPhotoCount > 0 && hasCheckedOriginalSyncForRoom && (
        pendingHostOriginalCount > 0 ? (
          <span
            title="업로더 기기 연결 시 대기 중인 고화질 원본을 자동으로 이어받습니다"
            className="px-2 sm:px-2.5 py-1 rounded-full bg-amber-50 border border-amber-300 text-amber-800 font-label-sm text-[11px] font-extrabold flex items-center gap-1 shadow-2xs shrink-0"
          >
            {syncedOriginalFileCount > 0 ? (
              <>
                <span className="sm:hidden">완료 {syncedOriginalFileCount} · 대기 {pendingHostOriginalCount}</span>
                <span className="hidden sm:inline">
                  동기화 완료 {syncedOriginalFileCount}장 · 수신 대기 {pendingHostOriginalCount}장
                </span>
              </>
            ) : (
              <>
                <span className="sm:hidden">원본 대기 ({pendingHostOriginalCount}장)</span>
                <span className="hidden sm:inline">
                  원본 수신 대기 ({pendingHostOriginalCount}장)
                </span>
              </>
            )}
          </span>
        ) : syncedOriginalFileCount > 0 ? (
          <span className="px-2 sm:px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-300 text-emerald-800 font-label-sm text-[11px] font-extrabold flex items-center gap-1 shadow-2xs shrink-0">
            <span className="sm:hidden">완료 ({syncedOriginalFileCount}장)</span>
            <span className="hidden sm:inline">
              원본 동기화 완료 ({syncedOriginalFileCount}장)
            </span>
          </span>
        ) : null
      )}

      {/* 상태 표시 영역(클릭 시 경로 설정창 열기/닫기)과 전원 스위치(ON/OFF 조작)를 명확히 분리 */}
      <div className="inline-flex items-center h-9 rounded-lg border border-slate-300 bg-white shadow-2xs overflow-hidden shrink-0">
        <button
          type="button"
          onClick={() => {
            if (isGuestPreviewMode) {
              triggerGuestJoinWall('고화질 원본 내 기기에 자동 저장');
              return;
            }
            setShowStorageCheckBanner((prev) => !prev);
          }}
          className="h-full px-2.5 flex items-center gap-1.5 hover:bg-slate-50 transition-colors cursor-pointer border-r border-slate-200"
          title="클릭하여 원본 동기화 저장 경로를 확인하거나 변경합니다"
        >
          <span
            className={`inline-block w-2 h-2 rounded-full shrink-0 ${
              p2pOriginalSummoned ? 'bg-emerald-500' : 'bg-slate-400'
            }`}
            aria-hidden="true"
          />
          <span className="text-[11.5px] font-bold text-slate-700 whitespace-nowrap">
            원본 동기화
          </span>
          {!hasPhotoShareProAccess() && !useSaySeeStore.getState().isStoreAppMode && (
            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-extrabold whitespace-nowrap">
              Pro
            </span>
          )}
          <span
            className={`px-1.5 py-0.5 rounded text-[10.5px] font-extrabold whitespace-nowrap ${
              p2pOriginalSummoned
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            {p2pOriginalSummoned ? '상태: ON' : '상태: OFF'}
          </span>
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={p2pOriginalSummoned}
          aria-label="원본 자동 동기화 전원 스위치"
          onClick={() => handleToggleOriginalSyncPower()}
          className="h-full px-2.5 flex items-center gap-1.5 hover:bg-slate-50 transition-colors cursor-pointer"
          title={p2pOriginalSummoned ? '원본 자동 동기화 끄기' : '원본 자동 동기화 켜기'}
        >
          <span className="text-[10.5px] font-bold text-slate-500 whitespace-nowrap">전원</span>
          <span
            className="relative inline-flex h-5 w-9 items-center rounded-full transition-colors shrink-0"
            style={{ backgroundColor: p2pOriginalSummoned ? '#0d9488' : '#cbd5e1' }}
          >
            <span
              className="inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform duration-150"
              style={{
                transform: p2pOriginalSummoned ? 'translateX(18px)' : 'translateX(2px)',
              }}
            />
          </span>
        </button>
      </div>
    </div>
  );

  const renderStorageCheckAndSyncDetail = () => {
    if (!showStorageCheckBanner) return null;
    return (
      <div className="px-4 py-3.5 rounded-2xl bg-slate-50 border border-slate-200 shadow-xs flex flex-col gap-3">
        {diskSpaceLowNotice && (
          <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-[12px] font-semibold flex flex-wrap items-center justify-between gap-2">
            <span className="break-keep">⚠️ {diskSpaceLowNotice}</span>
            {!isNativeAppRuntime && (
              <button
                type="button"
                disabled={pickingOriginalDir}
                onClick={handlePickSyncFolderDialog}
                className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11.5px] font-bold cursor-pointer shrink-0 disabled:opacity-60"
              >
                저장 폴더 변경
              </button>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
            <span
              className="px-2.5 py-1 rounded-lg font-extrabold text-[11px]"
              style={
                p2pOriginalSummoned
                  ? { backgroundColor: '#0d9488', color: '#ffffff' }
                  : { backgroundColor: '#e2e8f0', color: '#334155' }
              }
            >
              {p2pOriginalSummoned ? '● 현재 상태: 켜짐 (ON)' : '○ 현재 상태: 꺼짐 (OFF)'}
            </span>
            <span className="text-slate-700 font-bold">
              다른 멤버가 올린 사진 <strong className="text-teal-700">{estimatedOriginalSizeLabel}</strong>
              {estimatedFreeStorageGb ? (
                <>
                  {' '}· 여유 공간 <strong className="text-teal-700">{estimatedFreeStorageGb}</strong>
                </>
              ) : null}{' '}
              —{' '}
              {!p2pOriginalSummoned
                ? '우측 전원 스위치를 켜면 내가 올린 사진은 제외하고, 다른 멤버가 올린 원본 사진만 아래 지정 폴더에 자동으로 저장됩니다.'
                : waitingForHostPcNotice && pendingHostOriginalCount > 0
                ? hostTunnelOnlineState
                  ? `다른 멤버 기기에서 전송 대기 중인 원본 ${pendingHostOriginalCount}장이 연결 시 자동으로 이어 저장됩니다. (내가 올린 사진은 제외)`
                  : `업로더 기기가 현재 오프라인입니다. 연결 시 다른 멤버 원본 ${pendingHostOriginalCount}장을 자동으로 이어받습니다. (내가 올린 사진은 제외)`
                : activeRoomPhotoCount === 0
                ? '내가 올린 사진은 제외하고, 다른 멤버가 사진을 올리면 아래 지정 폴더에 원본이 자동 저장됩니다.'
                : '내가 올린 사진은 제외하고, 다른 멤버가 올린 원본 사진만 아래 지정 폴더에 자동 보관합니다.'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={p2pOriginalSummoned}
              onClick={() => handleToggleOriginalSyncPower()}
              className="px-3 py-1.5 rounded-xl border text-[11.5px] font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors"
              style={
                p2pOriginalSummoned
                  ? { backgroundColor: '#f0fdfa', borderColor: '#14b8a6', color: '#0f766e' }
                  : { backgroundColor: '#ffffff', borderColor: '#cbd5e1', color: '#334155' }
              }
            >
              <span>{p2pOriginalSummoned ? '전원 끄기 (OFF 전환)' : '전원 켜기 (ON 전환)'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowStorageCheckBanner(false)}
              className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-500 hover:text-slate-800 text-[11.5px] font-bold cursor-pointer"
              title="안내 접기"
            >
              접기
            </button>
          </div>
        </div>

        {/* 원본 동기화 저장 경로 (수기 텍스트 입력칸 대신 읽기 전용 경로 표시 + 탐색기 폴더 선택창) */}
        <div className="p-3 rounded-xl bg-white border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-2.5 text-[12px]">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <span className="text-slate-700 font-extrabold shrink-0">
              원본 동기화 저장 경로
            </span>
            <div
              className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-mono text-[11.5px] font-bold truncate max-w-full flex-1 min-w-[200px]"
              title={downloadDirPath}
            >
              📁 {downloadDirPath}
            </div>
          </div>
          {!isNativeAppRuntime && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={pickingOriginalDir}
                onClick={handlePickSyncFolderDialog}
                className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-label-sm text-[11.5px] font-bold cursor-pointer disabled:opacity-60"
              >
                {pickingOriginalDir ? '폴더 선택 중...' : '저장 폴더 변경'}
              </button>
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
                            ? '원본 동기화 폴더를 여는 중 오류가 발생했습니다.'
                            : '윈도우 탐색기 폴더 열기는 귀신같이 PC 엔진(Z-Core) 실행 시 바로 작동합니다.'
                        );
                    }
                  } finally {
                    setOpeningOriginalDir(false);
                  }
                }}
                className="inline-flex px-3 py-1.5 rounded-xl text-white hover:opacity-90 font-label-sm text-[11.5px] font-extrabold cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: '#0d9488' }}
              >
                {openingOriginalDir ? '열기 중...' : '폴더 열기'}
              </button>
            </div>
          )}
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
            { label: '📸 내 폰 사진도 이 방에 올리기', reason: '📸 내 폰 사진도 이 방에 올리기' },
            { label: '🔍 이름·장소로 1초 만에 찾기', reason: '🔍 이름·장소로 1초 만에 찾기' },
            { label: '🔔 새 사진 올라오면 알림 받기', reason: '🔔 새 사진 올라오면 알림 받기' },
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

        {/* 2단: 보조 도구 바 — 모바일은 2열 균등(크게 보기 · 다 같이 보기), PC는 원본 동기화 + 크게 보기 · 다 같이 보기 */}
        <div className="p-1.5 rounded-xl bg-slate-100/90 border border-slate-200/90 grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-1.5">
          <div className="hidden sm:block min-w-0">{renderOriginalAutoSyncControl()}</div>
          <GhostCastLiveToolbar loungeLabel={opts.castLoungeLabel} compactGrid={true} />
        </div>
      </div>
    </div>
  );

  if (activeLoungeType === 'family') {
    return (
      <div className="flex flex-col gap-2.5">
        {renderDeletedRoomNoticesBanner()}
        {renderMobileGuestPreviewBanner()}
        {renderJoinedRoomContextBanner()}
        <LoungeDoorBanner
          loungeType="family"
          roomSlotId={activeFamilyRoom || '우리집'}
          roomTitle={activeJoinedRoomMeta?.roomTitle || customFamilyRoomLabel}
          isHost={!activeJoinedRoomMeta && !isGuestPreviewMode}
          onOpenFacePassport={() => {
            jumpToGhostSecretary();
          }}
        />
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
              <button
                type="button"
                onClick={() => setShowDeleteRoomModal(true)}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 text-slate-500 hover:text-rose-700 text-[12px] font-medium cursor-pointer transition-colors"
              >
                방 삭제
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
        {renderDeleteRoomConfirmModal()}
      </div>
    );
  }

  if (activeLoungeType === 'club') {
    const isForestTheme = clubBannerBgTheme === 'forest';
    return (
      <div className="flex flex-col gap-2.5">
        {renderDeletedRoomNoticesBanner()}
        {renderMobileGuestPreviewBanner()}
        {renderJoinedRoomContextBanner()}
        <LoungeDoorBanner
          loungeType="club"
          roomSlotId={activeFamilyRoom || '우리집'}
          roomTitle={activeJoinedRoomMeta?.roomTitle || clubBannerTitle}
          isHost={!activeJoinedRoomMeta && !isGuestPreviewMode}
        />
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
              <>
                <button
                  type="button"
                  onClick={() => useSaySeeStore.getState().setShowRenameSharedRoomModal(true)}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-400 text-slate-700 hover:text-blue-800 text-[12px] font-medium cursor-pointer transition-colors"
                >
                  방 이름 변경
                </button>
                <button
                  type="button"
                  onClick={() => setShowDeleteRoomModal(true)}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 text-slate-500 hover:text-rose-700 text-[12px] font-medium cursor-pointer transition-colors"
                >
                  방 삭제
                </button>
              </>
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
        {renderDeleteRoomConfirmModal()}
      </div>
    );
  }

  if (activeLoungeType === 'work') {
    return <WorkLoungeB2BHub />;
  }

  // student ('🎓 동창회 (사진 공유)')
  return (
    <div className="flex flex-col gap-2.5">
      {renderDeletedRoomNoticesBanner()}
      {renderMobileGuestPreviewBanner()}
      {renderJoinedRoomContextBanner()}
      {!activeJoinedRoomMeta && !isGuestPreviewMode && (
        <div className="flex flex-wrap items-center justify-end gap-2 px-1">
          <button
            type="button"
            onClick={() => setShowDeleteRoomModal(true)}
            className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 text-slate-500 hover:text-rose-700 text-[12px] font-medium cursor-pointer transition-colors"
          >
            방 삭제
          </button>
        </div>
      )}
      <LoungeDoorBanner
        loungeType="student"
        roomSlotId={activeFamilyRoom || '우리집'}
        roomTitle={activeJoinedRoomMeta?.roomTitle || alumniBannerTitle}
        isHost={!activeJoinedRoomMeta && !isGuestPreviewMode}
      />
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
      {renderDeleteRoomConfirmModal()}
    </div>
  );
};
