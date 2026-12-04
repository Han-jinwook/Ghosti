import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
// [2웨이브 예정] 삼체 P2P 원격 GPU 분산 연산 브릿지 — 2웨이브 출시 시 주석 해제
// import { verifyHybridP2PBridgeConnection } from '../../services/p2pHybridBridge';
// import { HostThreeBodyControlPanel } from '../shared/loungeHelpers';
import { useSaySeeStore } from '../../store/useSaySeeStore';
import { isMobileOrStoreRuntime } from '../../store/slices/storeSharedRefs';
import { hasAuthenticatedHubAccountSession } from '../../services/supabaseClient';
import { useHubSubscription } from '../../services/merlin-hub-sdk/Session/useHubSubscription';
import { zCoreBridge } from '../../services/zCoreBridge';
import {
  activateDevicePlanPersistent,
  syncEntitlementToLocalPcEngine,
} from '../../services/deviceIntegrationService';
import { isLocalPcBlockedByOtherAccount } from '../../services/pcSingleAccountGuard';
import {
  loadRecentSearches,
  pushRecentSearch,
} from '../../services/recentSearchHistory';
import {
  acceptWorkRoomInvite,
  cacheWorkRoomPreviewLocally,
  clearActiveHostTunnelSession,
  clearActiveWorkRoomInviteMeta,
  clearCachedHostTunnelEndpoint,
  clearCachedJoinedWorkRoomMeta,
  clearCachedMyWorkRoomMeta,
  clearPendingKickedWorkRoomNotice,
  clearPendingWorkSeatLimitNotice,
  connectWorkRoomRealtimeChannel,
  consumePendingInvitedVaultPurge,
  deleteWorkFileShared,
  deleteWorkRoomOnServer,
  dismissDeletedWorkRoomNoticeOnServer,
  fetchDeletedWorkRoomNoticesOnServer,
  type DeletedWorkRoomNoticeDto,
  downloadWorkFileOriginal,
  ensureLocalHostOutboundTunnelAndRegister,
  ensureMyWorkRoomAndInvite,
  fetchLocalWorkFilesNative,
  fetchLocalWorkLocksFast,
  fetchMyJoinedWorkRooms,
  fetchWorkFilesFromHostTunnel,
  fetchWorkLocksFromHostTunnel,
  fetchWorkRoomAuthedState,
  fetchWorkRoomCloudPreview,
  getActiveHostTunnelSession,
  isGenericWorkPlaceholderNickname,
  loadCachedWorkRoomPreview,
  loadCachedWorkRoomPreviewSync,
  loadCachedWorkTombstones,
  lookupWorkTombstone,
  manageWorkBackupServersNative,
  markPendingInvitedVaultPurge,
  mountWorkSDriveNative,
  normalizeWorkTombstoneMap,
  notifyWorkRoomSyncSignal,
  openGhostSearchForWorkSDrive,
  promoteBackupPcToMasterOnServer,
  publishWorkRoomHeaderTabs,
  pullSyncRemoteWorkFilesToLocalSDrive,
  readActiveWorkRoomInviteMeta,
  readCachedHostTunnelEndpointSync,
  readCachedJoinedWorkRoomMeta,
  readCachedLocalWorkMountMetaSync,
  readCachedMyWorkRoomMeta,
  restoreDeletedWorkFileShared,
  reportBackupNodeMirrorStatusOnServer,
  readPendingKickedWorkRoomNotice,
  readPendingWorkSeatLimitNotice,
  removeWorkRoomMemberOnServer,
  resolveCleanWorkClientNickname,
  resolveCurrentWorkAccountEmail,
  sanitizeWorkLockOwner,
  saveCachedJoinedWorkRoomMeta,
  saveCachedLocalWorkMountMeta,
  saveCachedWorkTombstones,
  savePendingKickedWorkRoomNotice,
  savePendingWorkSeatLimitNotice,
  setActiveHostTunnelSession,
  setWorkNightPowerSaveNative,
  sortWorkRoomServerMembers,
  syncCachedMyWorkRoomMetaFromServer,
  syncPeerWorkLocksToLocalEngine,
  updateWorkRoomMemberProfileOnServer,
  updateWorkRoomTitleOnServer,
  updateWorkRoomMemberRoleOnServer,
  updateWorkRoomSettingsOnServer,
  uploadWorkFileToNativeSDrive,
  upsertWorkFilesToSupabase,
  type JoinedWorkRoomSummary,
  type WorkBackupServerNodeDto,
  type WorkBackupVersionItemDto,
  type WorkDeletedTombstoneMap,
  type WorkLoungeDocDto,
  type WorkRoomPresenceMember,
  type WorkRoomServerMemberDto,
  type WorkSeatLimitExceededNotice,
} from '../../services/workRoomSyncService';
import { PLAN_BADGE_LABELS } from '../shared/loungeHelpers';
import { purgeLocalWorkRoomDocs } from '../../services/sharedRoomLocalVault';
import { WorkLoungeBillingGateBanner } from './WorkLoungeBillingGateBanner';
import { WorkLoungeBeforeAfterShowcase } from './WorkLoungeBeforeAfterShowcase';
import { WorkLoungeHostAdminPanels } from './WorkLoungeHostAdminPanels';
import { WorkLoungeDocListAndSidePeek } from './WorkLoungeDocListAndSidePeek';

const DEFAULT_WORK_SUBFOLDERS = [
  { id: 'contracts', name: '01_계약서_법무문서', path: 'S:\\01_계약서_법무문서' },
  { id: 'quotes', name: '02_견적서_엑셀문서', path: 'S:\\02_견적서_엑셀문서' },
  { id: 'tax', name: '03_세금계산서_회계증빙', path: 'S:\\03_세금계산서_회계증빙' },
  { id: 'site', name: '04_현장시공_도면_미디어', path: 'S:\\04_현장시공_도면_미디어' },
] as const;

interface WorkFolderFilterItem {
  id: string;
  name: string;
  count: number;
  path: string;
}

function resolveWorkDocFolderBucket(doc: WorkLoungeDocDto): {
  id: string;
  name: string;
  path: string;
} {
  const normRel = (doc.relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const slashIdx = normRel.indexOf('/');
  if (slashIdx <= 0) {
    return { id: 'root', name: 'S:\\ 최상단', path: 'S:\\' };
  }
  const topDir = normRel.slice(0, slashIdx).trim();
  if (!topDir || topDir === '.') {
    return { id: 'root', name: 'S:\\ 최상단', path: 'S:\\' };
  }
  const matchedDefault = DEFAULT_WORK_SUBFOLDERS.find(
    (sf) => topDir === sf.name || doc.folderId === sf.id
  );
  if (matchedDefault) {
    return { id: matchedDefault.id, name: matchedDefault.name, path: matchedDefault.path };
  }
  return {
    id: `dir:${topDir}`,
    name: topDir,
    path: `S:\\${topDir}`,
  };
}

function areWorkServerMembersEqual(
  a: WorkRoomServerMemberDto[],
  b: WorkRoomServerMemberDto[]
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      a[i].email !== b[i].email ||
      a[i].nickname !== b[i].nickname ||
      (a[i].realName || '') !== (b[i].realName || '') ||
      (a[i].jobTitle || '') !== (b[i].jobTitle || '') ||
      (a[i].approvalStatus || 'approved') !== (b[i].approvalStatus || 'approved') ||
      a[i].role !== b[i].role ||
      (a[i].joinedAt || '') !== (b[i].joinedAt || '')
    ) {
      return false;
    }
  }
  return true;
}

function areWorkDocsEqual(a: WorkLoungeDocDto[], b: WorkLoungeDocDto[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      a[i].relPath !== b[i].relPath ||
      a[i].byteSize !== b[i].byteSize ||
      a[i].fileMtimeIso !== b[i].fileMtimeIso ||
      a[i].sha256 !== b[i].sha256 ||
      (a[i].lockedBy || '') !== (b[i].lockedBy || '')
    ) {
      return false;
    }
  }
  return true;
}

function isSameJoinedWorkRoomSummary(
  a: JoinedWorkRoomSummary | null,
  b: JoinedWorkRoomSummary | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.roomId === b.roomId &&
    a.roomTitle === b.roomTitle &&
    a.hostEmail === b.hostEmail &&
    (a.hostNickname || '') === (b.hostNickname || '') &&
    a.isHost === b.isHost &&
    a.role === b.role &&
    a.ownerUnlocked === b.ownerUnlocked &&
    a.seatLimit === b.seatLimit &&
    (a.lockReason || '') === (b.lockReason || '')
  );
}

export const WorkLoungeB2BHub: React.FC = () => {
  const {
    layout,
    desktopTab,
    mobileTab,
    isStoreAppMode,
    setShowProModal,
    activatePricingPlan,
    subscribedLounges,
    deviceEntitlement,
    setDeviceIntegrationSnapshot,
    faceClusters,
    merlinAuth,
    showToast,
  } = useSaySeeStore();
  const isMobileOrStore = layout === 'mobile' || Boolean(isStoreAppMode) || isMobileOrStoreRuntime();
  const isMobileLayout = layout === 'mobile';
  const isMobileSettingsTab = isMobileLayout && mobileTab === 'settings';

  const [isZCoreConnected, setIsZCoreConnected] = useState<boolean>(zCoreBridge.isConnected);
  const [sDriveMounted, setSDriveMounted] = useState<boolean>(() => {
    if (isMobileOrStore || isLocalPcBlockedByOtherAccount()) return false;
    return Boolean(readCachedLocalWorkMountMetaSync(merlinAuth?.email || undefined)?.mounted);
  });
  const [viewMode, setViewMode] = useState<'semantic' | 'explorer'>(() =>
    desktopTab === 'trash' ? 'explorer' : 'semantic'
  );
  const [driveTargetPath, setDriveTargetPath] = useState(() => {
    if (!isMobileOrStore && !isLocalPcBlockedByOtherAccount()) {
      const cachedTarget = readCachedLocalWorkMountMetaSync(merlinAuth?.email || undefined)?.targetDir;
      if (cachedTarget) return cachedTarget;
    }
    return 'S:\\ (내 PC 업무공유폴더_S)';
  });
  const isGoogleDriveTargetPath = Boolean(
    driveTargetPath &&
      /(내 드라이브|My Drive|Google Drive|공유 드라이브|Shared drives)/i.test(driveTargetPath)
  );
  const googleDriveWebOpenUrl = useMemo(() => {
    if (!isGoogleDriveTargetPath || !driveTargetPath) return '';
    const parts = driveTargetPath
      .replace(/\//g, '\\')
      .split('\\')
      .map((p) => p.trim())
      .filter(Boolean);
    const leaf = parts[parts.length - 1] || '';
    if (
      leaf &&
      !/^(?:[A-Za-z]:|내 드라이브|My Drive|Google Drive|공유 드라이브|Shared drives)$/i.test(leaf)
    ) {
      return `https://drive.google.com/drive/search?q=${encodeURIComponent(
        `type:folder "${leaf}"`
      )}`;
    }
    return 'https://drive.google.com/drive/my-drive';
  }, [driveTargetPath, isGoogleDriveTargetPath]);
  const [searchQuery, setSearchQuery] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    const timer = window.setTimeout(() => {
      setRecentSearches(pushRecentSearch(trimmed));
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);
  const [selectedFolderId, setSelectedFolderId] = useState<string>('all');
  const [localDocs, setLocalDocs] = useState<WorkLoungeDocDto[]>([]);
  const [remoteDocs, setRemoteDocs] = useState<WorkLoungeDocDto[]>(() => {
    const inv = readActiveWorkRoomInviteMeta();
    const cachedHost = readCachedMyWorkRoomMeta(merlinAuth?.email || undefined)?.roomId || '';
    const cachedJoined = readCachedJoinedWorkRoomMeta(merlinAuth?.email || undefined)?.roomId || '';
    const initRoom =
      inv.hasWorkInvite && inv.roomId
        ? cachedJoined === inv.roomId || cachedHost === inv.roomId
          ? inv.roomId
          : ''
        : cachedHost || cachedJoined || '';
    if (!initRoom) return [];
    const tombs = loadCachedWorkTombstones(initRoom, merlinAuth?.email || undefined);
    return loadCachedWorkRoomPreviewSync(initRoom, merlinAuth?.email || undefined).filter(
      (d) => !lookupWorkTombstone(tombs, d.relPath)
    );
  });
  const [hasCompletedFirstDocsFetch, setHasCompletedFirstDocsFetch] = useState<boolean>(false);
  const [remoteLocksByRelPath, setRemoteLocksByRelPath] = useState<Record<string, string | null>>({});
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [isSidePeekOpen, setIsSidePeekOpen] = useState<boolean>(false);
  const [showBackupManager, setShowBackupManager] = useState<boolean>(() => desktopTab === 'sync');
  const [masterWorkPcName, setMasterWorkPcName] = useState<string>('사내 방장 PC (S: 드라이브)');
  const [backupServers, setBackupServers] = useState<WorkBackupServerNodeDto[]>([]);
  const [localBackupDir, setLocalBackupDir] = useState<string>('');
  const [lastBackupSyncedAt, setLastBackupSyncedAt] = useState<string>('');
  const [lastBackupSyncedCount, setLastBackupSyncedCount] = useState<number>(0);
  const [newBackupServerName, setNewBackupServerName] = useState<string>('');
  const [syncingBackupNow, setSyncingBackupNow] = useState<boolean>(false);
  const [backupVersions, setBackupVersions] = useState<WorkBackupVersionItemDto[]>([]);
  const [backupLowDiskMsg, setBackupLowDiskMsg] = useState<string>('');
  const lastBackupMirrorSigRef = useRef<string>('');
  const [nightPowerSaveEnabled, setNightPowerSaveEnabled] = useState<boolean>(false);
  const [uploadSuccessBanner, setUploadSuccessBanner] = useState<string>('');
  const uploadBannerTimerRef = useRef<number | null>(null);
  const [nightSleepBannerPhase, setNightSleepBannerPhase] = useState<'hidden' | 'visible' | 'fading'>('hidden');
  const [showMemberPermissions, setShowMemberPermissions] = useState<boolean>(
    () => desktopTab === 'sync' || mobileTab === 'settings' || !isMobileOrStoreRuntime()
  );
  const [activeWorkRoomId, setActiveWorkRoomId] = useState<string>(() => {
    const inv = readActiveWorkRoomInviteMeta();
    const cachedHost = readCachedMyWorkRoomMeta(merlinAuth?.email || undefined)?.roomId || '';
    const cachedJoined = readCachedJoinedWorkRoomMeta(merlinAuth?.email || undefined)?.roomId || '';
    if (inv.hasWorkInvite && inv.roomId) {
      return cachedJoined === inv.roomId || cachedHost === inv.roomId ? inv.roomId : '';
    }
    return cachedHost || cachedJoined || '';
  });
  const [deletedTombstones, setDeletedTombstones] = useState<WorkDeletedTombstoneMap>(() => {
    const inv = readActiveWorkRoomInviteMeta();
    const cachedHost = readCachedMyWorkRoomMeta(merlinAuth?.email || undefined)?.roomId || '';
    const cachedJoined = readCachedJoinedWorkRoomMeta(merlinAuth?.email || undefined)?.roomId || '';
    const initRoom =
      inv.hasWorkInvite && inv.roomId
        ? cachedJoined === inv.roomId || cachedHost === inv.roomId
          ? inv.roomId
          : ''
        : cachedHost || cachedJoined || '';
    return initRoom ? loadCachedWorkTombstones(initRoom, merlinAuth?.email || undefined) : {};
  });
  const [hasAuthoritativeRemoteState, setHasAuthoritativeRemoteState] = useState<boolean>(false);
  const [hasLiveTunnelSnapshot, setHasLiveTunnelSnapshotRaw] = useState<boolean>(false);
  const [localDocsUpdatedAt, setLocalDocsUpdatedAt] = useState<number>(0);
  const [remoteDocsUpdatedAt, setRemoteDocsUpdatedAt] = useState<number>(0);
  const setHasLiveTunnelSnapshot = useCallback((live: boolean) => {
    setHasLiveTunnelSnapshotRaw(live);
    setRemoteDocsUpdatedAt(live ? Date.now() : 0);
  }, []);
  const [docActionNotice, setDocActionNotice] = useState<string | null>(null);
  const [inviteCopied, setInviteCopied] = useState<boolean>(false);
  const [uploadingFiles, setUploadingFiles] = useState<boolean>(false);
  const [uploadProgressPct, setUploadProgressPct] = useState<number>(0);
  const [allServerWorkRooms, setAllServerWorkRooms] = useState<JoinedWorkRoomSummary[]>([]);
  const [hasLoadedServerWorkRooms, setHasLoadedServerWorkRooms] = useState<boolean>(false);
  const selectedWorkRoomIdRef = useRef<string>('');
  const [showCreateWorkRoomModal, setShowCreateWorkRoomModal] = useState<boolean>(false);
  const [newTeamTitleInput, setNewTeamTitleInput] = useState<string>('');
  const [creatingNewTeam, setCreatingNewTeam] = useState<boolean>(false);
  const [deletedWorkNotices, setDeletedWorkNotices] = useState<DeletedWorkRoomNoticeDto[]>([]);
  const [showDeleteWorkRoomModal, setShowDeleteWorkRoomModal] = useState<boolean>(false);
  const [deleteFarewellInput, setDeleteFarewellInput] = useState<string>('');
  const [deletingWorkRoom, setDeletingWorkRoom] = useState<boolean>(false);

  useEffect(() => {
    if (!merlinAuth?.email || !hasAuthenticatedHubAccountSession()) {
      setDeletedWorkNotices([]);
      return;
    }
    let cancelled = false;
    void fetchDeletedWorkRoomNoticesOnServer().then((notices) => {
      if (!cancelled) setDeletedWorkNotices(notices);
    });
    return () => {
      cancelled = true;
    };
  }, [merlinAuth?.email]);
  const [lastSyncedToLocalCount, setLastSyncedToLocalCount] = useState<number>(0);
  const [presencePeers, setPresencePeers] = useState<WorkRoomPresenceMember[]>([]);
  const readCachedServerMembers = useCallback((roomId: string, email?: string): WorkRoomServerMemberDto[] => {
    if (typeof window === 'undefined' || !roomId) return [];
    const scopeEmail = resolveCurrentWorkAccountEmail(email);
    if (!scopeEmail || scopeEmail === 'anonymous') return [];
    try {
      const key = `ghosti_work_members_v1::${scopeEmail}::${roomId}`;
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? sortWorkRoomServerMembers(parsed as WorkRoomServerMemberDto[])
        : [];
    } catch {
      return [];
    }
  }, []);
  const saveCachedServerMembers = useCallback((roomId: string, members: WorkRoomServerMemberDto[], email?: string) => {
    if (typeof window === 'undefined' || !roomId) return;
    const scopeEmail = resolveCurrentWorkAccountEmail(email);
    if (!scopeEmail || scopeEmail === 'anonymous') return;
    try {
      const key = `ghosti_work_members_v1::${scopeEmail}::${roomId}`;
      localStorage.setItem(key, JSON.stringify(sortWorkRoomServerMembers(members)));
    } catch {
      /* ignore */
    }
  }, []);
  const [serverMembers, setServerMembers] = useState<WorkRoomServerMemberDto[]>(() => {
    const inv = readActiveWorkRoomInviteMeta();
    const cachedHost = readCachedMyWorkRoomMeta(merlinAuth?.email || undefined)?.roomId || '';
    const cachedJoined = readCachedJoinedWorkRoomMeta(merlinAuth?.email || undefined)?.roomId || '';
    const initRoom =
      inv.hasWorkInvite && inv.roomId
        ? cachedJoined === inv.roomId || cachedHost === inv.roomId
          ? inv.roomId
          : ''
        : cachedHost || cachedJoined || '';
    const scopeEmail = resolveCurrentWorkAccountEmail(merlinAuth?.email || undefined);
    if (typeof window === 'undefined' || !initRoom || scopeEmail === 'anonymous') return [];
    try {
      const raw = localStorage.getItem(`ghosti_work_members_v1::${scopeEmail}::${initRoom}`);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? sortWorkRoomServerMembers(parsed as WorkRoomServerMemberDto[])
        : [];
    } catch {
      return [];
    }
  });
  const [myRoomRole, setMyRoomRole] = useState<'host' | 'editor' | 'viewer'>(() => {
    const cachedJoined = readCachedJoinedWorkRoomMeta(merlinAuth?.email || undefined);
    return cachedJoined && !cachedJoined.isHost ? cachedJoined.role : 'host';
  });
  const [roomSeatLimit, setRoomSeatLimit] = useState<number>(() => {
    const cachedJoined = readCachedJoinedWorkRoomMeta(merlinAuth?.email || undefined);
    return cachedJoined?.seatLimit || 5;
  });
  const [remoteRoomLockReason, setRemoteRoomLockReason] = useState<string | null>(() => {
    const cachedJoined = readCachedJoinedWorkRoomMeta(merlinAuth?.email || undefined);
    return cachedJoined && !cachedJoined.ownerUnlocked ? cachedJoined.lockReason : null;
  });
  const [joinedInvitedRoom, setJoinedInvitedRoom] = useState<JoinedWorkRoomSummary | null>(() => {
    const cachedJoined = readCachedJoinedWorkRoomMeta(merlinAuth?.email || undefined);
    return cachedJoined && !cachedJoined.isHost ? cachedJoined : null;
  });
  const [authSyncTick, setAuthSyncTick] = useState<number>(0);
  const [workInviteTick, setWorkInviteTick] = useState<number>(0);
  const [isCheckingJoinedRooms, setIsCheckingJoinedRooms] = useState<boolean>(() =>
    Boolean(hasAuthenticatedHubAccountSession())
  );
  const [hasCheckedJoinedRoomsOnce, setHasCheckedJoinedRoomsOnce] = useState<boolean>(false);
  const [serverHostedRoomUnlocked, setServerHostedRoomUnlocked] = useState<boolean>(false);
  const [startingWorkTrial, setStartingWorkTrial] = useState<boolean>(false);
  const [hostTunnelStatus, setHostTunnelStatus] = useState<string>('idle');
  const [lastDeletedUndoItem, setLastDeletedUndoItem] = useState<{
    doc: WorkLoungeDocDto;
    deletedAt: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const localDocsRef = useRef<WorkLoungeDocDto[]>([]);
  const remoteDocsRef = useRef<WorkLoungeDocDto[]>([]);
  remoteDocsRef.current = remoteDocs;
  const backupServersRef = useRef<WorkBackupServerNodeDto[]>(backupServers);
  backupServersRef.current = backupServers;
  const lastWorkFilesSigRef = useRef<string>('');
  const deletedTombstonesRef = useRef<WorkDeletedTombstoneMap>(deletedTombstones);
  deletedTombstonesRef.current = deletedTombstones;
  const inFlightDeletesRef = useRef<Set<string>>(new Set());
  const fastLocksUnsupportedRef = useRef<boolean>(false);
  const prevLockSignatureRef = useRef<string>('');
  const prevCloudUpsertSigRef = useRef<string>('');
  const inFlightInviteKeyRef = useRef<string>('');
  const completedInviteKeyRef = useRef<string>('');
  const authoritativeMembersRoomRef = useRef<string>('');
  const activeWorkRoomIdRef = useRef<string>(activeWorkRoomId);
  activeWorkRoomIdRef.current = activeWorkRoomId;
  const isZCoreConnectedRef = useRef<boolean>(isZCoreConnected);
  isZCoreConnectedRef.current = isZCoreConnected;
  const unmountedRef = useRef<boolean>(false);
  const realtimeRef = useRef<ReturnType<typeof connectWorkRoomRealtimeChannel> | null>(null);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  // 상단 서브메뉴(desktopTab / mobileTab) 전환과 뷰 모드·설정 패널 연동
  useEffect(() => {
    if (desktopTab === 'trash') {
      setViewMode('explorer');
    } else if (desktopTab === 'dashboard') {
      setViewMode('semantic');
    } else if (desktopTab === 'sync') {
      setShowMemberPermissions(true);
      setShowBackupManager(true);
    }
  }, [desktopTab]);

  useEffect(() => {
    if (mobileTab === 'settings') {
      setShowMemberPermissions(true);
      setShowBackupManager(true);
    }
  }, [mobileTab]);

  const [kickedFromRoomTitle, setKickedFromRoomTitle] = useState<string | null>(() => {
    if (readActiveWorkRoomInviteMeta().hasWorkInvite) {
      clearPendingKickedWorkRoomNotice(merlinAuth?.email || undefined);
      return null;
    }
    return readPendingKickedWorkRoomNotice(merlinAuth?.email || undefined);
  });
  const [kickedNoticeKind, setKickedNoticeKind] = useState<'kicked' | 'rejected'>('kicked');
  const [seatLimitExceededNotice, setSeatLimitExceededNotice] =
    useState<WorkSeatLimitExceededNotice | null>(() => {
      if (readActiveWorkRoomInviteMeta().hasWorkInvite) {
        clearPendingWorkSeatLimitNotice(merlinAuth?.email || undefined);
        return null;
      }
      return readPendingWorkSeatLimitNotice(merlinAuth?.email || undefined);
    });
  const isAcceptingInviteRef = useRef<boolean>(false);
  const memberMutationEpochRef = useRef<number>(0);
  const roomCleanupEpochRef = useRef<number>(0);
  const recentlyKickedEmailsRef = useRef<Map<string, number>>(new Map());
  const pendingMembersBroadcastRef = useRef<WorkRoomServerMemberDto[] | null>(null);
  const lastPullSyncSigRef = useRef<string>('');

  const handleConfirmKickedNotice = useCallback(() => {
    clearPendingKickedWorkRoomNotice(merlinAuth?.email || undefined);
    setKickedFromRoomTitle(null);
    setKickedNoticeKind('kicked');
  }, [merlinAuth?.email]);

  const handleConfirmSeatLimitNotice = useCallback(() => {
    clearPendingWorkSeatLimitNotice(merlinAuth?.email || undefined);
    setSeatLimitExceededNotice(null);
  }, [merlinAuth?.email]);

  const inviteMeta = useMemo(
    () => readActiveWorkRoomInviteMeta(),
    [activeWorkRoomId, workInviteTick]
  );

  // 모바일 앱 실행 중(Warm/Cold) 업무 공유방 초대 딥링크 수신 및 추방/수락 후 초대 메타 정리 즉시 반영
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onWorkInviteApplied = (ev: Event) => {
      const detail = (ev as CustomEvent<{ roomId?: string }>).detail;
      inFlightInviteKeyRef.current = '';
      completedInviteKeyRef.current = '';
      authoritativeMembersRoomRef.current = '';
      clearPendingKickedWorkRoomNotice(merlinAuth?.email || undefined);
      setKickedFromRoomTitle(null);
      clearPendingWorkSeatLimitNotice(merlinAuth?.email || undefined);
      setSeatLimitExceededNotice(null);
      setWorkInviteTick((v) => v + 1);
      const cachedJoined = readCachedJoinedWorkRoomMeta(merlinAuth?.email || undefined);
      const cachedHost = readCachedMyWorkRoomMeta(merlinAuth?.email || undefined);
      if (
        detail?.roomId &&
        (cachedJoined?.roomId === detail.roomId || cachedHost?.roomId === detail.roomId)
      ) {
        setActiveWorkRoomId(detail.roomId);
      }
    };
    const onWorkInviteCleared = () => {
      setWorkInviteTick((v) => v + 1);
    };
    window.addEventListener('ghostiWorkInviteApplied', onWorkInviteApplied);
    window.addEventListener('ghostiWorkInviteCleared', onWorkInviteCleared);
    return () => {
      window.removeEventListener('ghostiWorkInviteApplied', onWorkInviteApplied);
      window.removeEventListener('ghostiWorkInviteCleared', onWorkInviteCleared);
    };
  }, [merlinAuth?.email]);

  // ── 과금·30일 무료체험·만료 잠금·정원(5/20/50인) 판정 (Fail-Closed 3중 게이트 · 미검증 초대 URL 선해금 금지) ──
  const isAuthenticated = Boolean(merlinAuth?.email && hasAuthenticatedHubAccountSession());
  // 업무 공유(Team · ghosti_work)는 내 기기 통합(Pro · ghosti_pro)과 완전 별개 상품이므로
  // 기기 통합 하트비트(deviceEntitlement)에 의존하지 않고 MerlinHub 중앙 원장에서 독립 직결 조회합니다.
  const { subscription: hubWorkSub } = useHubSubscription('ghosti', isAuthenticated);
  const isGuestInvitePending = inviteMeta.hasWorkInvite && !isAuthenticated;
  const isPendingWorkInviteVerification = Boolean(
    isAuthenticated &&
      inviteMeta.hasWorkInvite &&
      (inviteMeta.inviteToken || inviteMeta.roomId) &&
      (!joinedInvitedRoom || joinedInvitedRoom.roomId !== inviteMeta.roomId)
  );
  const isWorkPaidActive = Boolean(
    hubWorkSub
      ? hubWorkSub.workUnlocked && !hubWorkSub.workTrialActive && hubWorkSub.workSeatRole !== 'member'
      : deviceEntitlement?.workPaidActive
  );
  const isWorkTrialActive = Boolean(
    hubWorkSub ? hubWorkSub.workTrialActive : deviceEntitlement?.workTrialActive
  );
  const resolvedWorkTrialDaysLeft =
    hubWorkSub?.workTrialActive && hubWorkSub.workTrialDaysLeft > 0
      ? hubWorkSub.workTrialDaysLeft
      : (deviceEntitlement?.workTrialDaysLeft ?? 30);
  const isWorkTrialExpired = Boolean(
    !isWorkTrialActive && !isWorkPaidActive && deviceEntitlement?.workTrialExpired
  );
  const hasUsedWorkTrial = Boolean(
    isWorkTrialActive || deviceEntitlement?.workTrialOptInStartedAt
  );
  const isOwnWorkUnlocked = Boolean(
    isWorkPaidActive ||
      isWorkTrialActive ||
      Boolean(hubWorkSub?.workUnlocked && hubWorkSub.workSeatRole !== 'member') ||
      deviceEntitlement?.workSubscriptionUnlocked ||
      (serverHostedRoomUnlocked && !isWorkTrialExpired)
  );

  // 상단 팀 문패(👑 방장 / 🤝 팀원) 실시간 동기화 발행 (서버 응답 전 빈 배열로 캐시 덮어쓰기 차단)
  useEffect(() => {
    if (!hasLoadedServerWorkRooms && allServerWorkRooms.length === 0) return;
    const visibleTabs = allServerWorkRooms
      .filter((r) => !r.isHost || r.ownerUnlocked || isOwnWorkUnlocked)
      .map((r) => ({
        roomId: r.roomId,
        roomTitle: (r.roomTitle || '우리팀 업무 공유방').replace(/^💼\s*/, '').trim(),
        isMaster: Boolean(r.isHost),
        role: r.role,
        ownerUnlocked: Boolean(r.ownerUnlocked),
      }));
    publishWorkRoomHeaderTabs(visibleTabs, activeWorkRoomId, merlinAuth?.email || undefined);
  }, [allServerWorkRooms, hasLoadedServerWorkRooms, activeWorkRoomId, isOwnWorkUnlocked, merlinAuth?.email]);

  // 상단 팀 문패 클릭(1클릭 S: 전환) 및 [팀 추가 +] 클릭 수신
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOpenCreateModal = () => {
      setNewTeamTitleInput('');
      setShowCreateWorkRoomModal(true);
    };
    const onSelectWorkTab = (ev: Event) => {
      const targetId = String((ev as CustomEvent<{ roomId?: string }>).detail?.roomId || '').trim();
      if (!targetId) return;
      const targetRoom = allServerWorkRooms.find((r) => r.roomId === targetId);
      if (!targetRoom) return;
      selectedWorkRoomIdRef.current = targetId;
      // 탭 전환 시 이전 팀의 멤버 목록이 새 팀의 합류 알림으로 오인되지 않도록 즉시 상태 초기화
      setHostJoinAlert(null);
      knownHostMemberRoomRef.current = targetId;
      knownHostMemberEmailsRef.current = null;
      if (Array.isArray(targetRoom.members) && targetRoom.members.length > 0) {
        const sortedTargetMembers = sortWorkRoomServerMembers(targetRoom.members);
        authoritativeMembersRoomRef.current = targetId;
        knownHostMemberEmailsRef.current = new Set(
          sortedTargetMembers.map((m) => m.email.toLowerCase())
        );
        setServerMembers(sortedTargetMembers);
      } else {
        authoritativeMembersRoomRef.current = '';
        setServerMembers([]);
      }
      setActiveWorkRoomId(targetId);
      setHostRoomTitle(targetRoom.roomTitle || '우리팀 업무 공유방 (S:)');
      if (targetRoom.isHost) {
        setJoinedInvitedRoom(null);
        setMyRoomRole('host');
        if (isZCoreConnected) {
          void mountWorkSDriveNative({
            action: 'mount',
            roomId: targetId,
            openExplorer: false,
            accountEmail: merlinAuth?.email || undefined,
          }).then((m) => {
            if (m.ok && m.targetDir) setDriveTargetPath(m.targetDir);
            lastWorkFilesSigRef.current = '';
            void syncRealWorkFiles(true);
          });
        }
        showToast(`👑 '${targetRoom.roomTitle}' 방장 팀으로 전환했습니다. (S: 드라이브 자동 연결)`);
      } else {
        setJoinedInvitedRoom(targetRoom);
        setMyRoomRole(targetRoom.role);
        if (targetRoom.hostTunnel?.tunnelUrl) {
          setActiveHostTunnelSession(targetRoom.roomId, targetRoom.hostTunnel);
          void fetchWorkFilesFromHostTunnel(
            targetRoom.hostTunnel.tunnelUrl,
            targetRoom.hostTunnel.accessKey
          ).then((fromTunnel) => {
            if (fromTunnel.ok) {
              setHasLiveTunnelSnapshot(true);
              setRemoteDocs(fromTunnel.docs);
            }
          });
        }
        showToast(`🤝 '${targetRoom.roomTitle}' 팀원 방으로 전환했습니다.`);
      }
    };
    window.addEventListener('ghosti:work-room-open-create-modal', onOpenCreateModal);
    window.addEventListener('ghosti:work-room-select-tab', onSelectWorkTab);
    return () => {
      window.removeEventListener('ghosti:work-room-open-create-modal', onOpenCreateModal);
      window.removeEventListener('ghosti:work-room-select-tab', onSelectWorkTab);
    };
  }, [allServerWorkRooms, isZCoreConnected, merlinAuth?.email]);
  const isJoinedInvitedMember = isAuthenticated && Boolean(joinedInvitedRoom);
  const [requireHostApproval, setRequireHostApproval] = useState<boolean>(false);
  const [togglingHostApproval, setTogglingHostApproval] = useState<boolean>(false);
  const [myApprovalStatus, setMyApprovalStatus] = useState<'approved' | 'pending'>(() =>
    readCachedJoinedWorkRoomMeta(merlinAuth?.email || undefined)?.myApprovalStatus === 'pending'
      ? 'pending'
      : 'approved'
  );
  const [inviteRealNameInput, setInviteRealNameInput] = useState<string>('');
  const [inviteJobTitleInput, setInviteJobTitleInput] = useState<string>('');
  const [submittedInviteProfile, setSubmittedInviteProfile] = useState<{
    inviteKey: string;
    realName: string;
    jobTitle: string;
  } | null>(null);
  const [existingRealNameInput, setExistingRealNameInput] = useState<string>('');
  const [existingJobTitleInput, setExistingJobTitleInput] = useState<string>('');
  const [savingExistingProfile, setSavingExistingProfile] = useState<boolean>(false);
  const [hostRoomTitle, setHostRoomTitle] = useState<string>(
    () => readCachedMyWorkRoomMeta(merlinAuth?.email || undefined)?.roomTitle || '우리팀 업무 공유방 (S:)'
  );
  const [roomTitleDraft, setRoomTitleDraft] = useState<string>('');
  const [isEditingRoomTitle, setIsEditingRoomTitle] = useState<boolean>(false);
  const [savingRoomTitle, setSavingRoomTitle] = useState<boolean>(false);
  const [hostJoinAlert, setHostJoinAlert] = useState<{
    email: string;
    name: string;
    approvalStatus: 'approved' | 'pending';
  } | null>(null);
  const knownHostMemberEmailsRef = useRef<Set<string> | null>(null);
  const knownHostMemberRoomRef = useRef<string>('');

  const myServerMemberRow = useMemo(() => {
    const scope = resolveCurrentWorkAccountEmail(merlinAuth?.email || undefined);
    if (!scope || scope === 'anonymous') return null;
    return serverMembers.find((m) => m.email.toLowerCase() === scope) || null;
  }, [merlinAuth?.email, serverMembers]);

  const effectiveMyApprovalStatus: 'approved' | 'pending' =
    !isJoinedInvitedMember
      ? 'approved'
      : myServerMemberRow?.approvalStatus === 'pending'
      ? 'pending'
      : myServerMemberRow?.approvalStatus === 'approved'
      ? 'approved'
      : myApprovalStatus;

  const isMyApprovalPending = Boolean(isJoinedInvitedMember && effectiveMyApprovalStatus === 'pending');
  const isOwnHostInviteClick = Boolean(
    inviteMeta.hasWorkInvite &&
      inviteMeta.roomId &&
      readCachedMyWorkRoomMeta(merlinAuth?.email || undefined)?.roomId === inviteMeta.roomId
  );
  const activeInviteKey = `${inviteMeta.roomId}::${inviteMeta.inviteToken}`;
  const needsInviteProfileInput = Boolean(
    isPendingWorkInviteVerification &&
      !isOwnHostInviteClick &&
      (!submittedInviteProfile || submittedInviteProfile.inviteKey !== activeInviteKey)
  );

  const isWorkUnlocked =
    isAuthenticated &&
    !isPendingWorkInviteVerification &&
    !isMyApprovalPending &&
    (isJoinedInvitedMember ? !remoteRoomLockReason : isOwnWorkUnlocked);

  const needsExistingMemberProfile = Boolean(
    isWorkUnlocked &&
      isJoinedInvitedMember &&
      myServerMemberRow &&
      (!myServerMemberRow.realName || !myServerMemberRow.jobTitle)
  );
  const hasOwnExpiredHostVault = Boolean(
    isAuthenticated &&
      !isJoinedInvitedMember &&
      !kickedFromRoomTitle &&
      readCachedMyWorkRoomMeta(merlinAuth?.email || undefined)?.roomId &&
      isWorkTrialExpired &&
      !isOwnWorkUnlocked
  );

  const markMemberMutation = useCallback(
    (kickedEmail?: string) => {
      memberMutationEpochRef.current += 1;
      if (kickedEmail) {
        recentlyKickedEmailsRef.current.set(kickedEmail.trim().toLowerCase(), Date.now() + 12_000);
        // 방장 PC에서 팀원을 내보낼 때 동일 PC의 다른 브라우저 세션 간섭이 있더라도 방장 S: 드라이브를 항상 유지
        if (zCoreBridge.isConnected && !isJoinedInvitedMember && myRoomRole === 'host' && isWorkUnlocked) {
          void mountWorkSDriveNative({ action: 'mount', openExplorer: false }).then((m) => {
            if (m.ok && m.mounted) setSDriveMounted(true);
          });
        }
      }
    },
    [isJoinedInvitedMember, isWorkUnlocked, myRoomRole]
  );

  const filterOutRecentlyKicked = useCallback(
    (list: WorkRoomServerMemberDto[]): WorkRoomServerMemberDto[] => {
      if (recentlyKickedEmailsRef.current.size === 0) return list;
      const now = Date.now();
      return list.filter((m) => {
        const exp = recentlyKickedEmailsRef.current.get(m.email.toLowerCase());
        if (!exp) return true;
        if (exp <= now) {
          recentlyKickedEmailsRef.current.delete(m.email.toLowerCase());
          return true;
        }
        return false;
      });
    },
    []
  );

  const performKickedOrRemovedCleanup = useCallback(
    (
      roomIdToClear: string,
      roomTitleHint?: string,
      notifyToast = true,
      noticeKind: 'kicked' | 'rejected' = 'kicked'
    ) => {
      roomCleanupEpochRef.current += 1;
      memberMutationEpochRef.current += 1;
      const resolvedScope = resolveCurrentWorkAccountEmail(merlinAuth?.email || undefined);
      const cleanEmail = resolvedScope !== 'anonymous' ? resolvedScope : '';
      authoritativeMembersRoomRef.current = '';
      inFlightInviteKeyRef.current = '';
      completedInviteKeyRef.current = '';
      lastWorkFilesSigRef.current = '';
      lastPullSyncSigRef.current = '';
      realtimeRef.current?.dispose();
      realtimeRef.current = null;
      clearActiveHostTunnelSession();
      clearActiveWorkRoomInviteMeta();
      clearCachedJoinedWorkRoomMeta(cleanEmail || undefined);
      saveCachedLocalWorkMountMeta(null, cleanEmail || undefined);
      if (roomIdToClear) {
        clearCachedHostTunnelEndpoint(roomIdToClear, cleanEmail || undefined);
        void purgeLocalWorkRoomDocs(roomIdToClear, cleanEmail || undefined);
        if (cleanEmail && typeof window !== 'undefined') {
          try {
            localStorage.removeItem(`ghosti_work_members_v1::${cleanEmail}::${roomIdToClear}`);
            localStorage.removeItem(`ghosti_work_preview_cache_v3::${cleanEmail}::${roomIdToClear}`);
            localStorage.removeItem(`ghosti_work_tombstones_v2::${cleanEmail}::${roomIdToClear}`);
          } catch {
            /* ignore */
          }
        }
      }
      localDocsRef.current = [];
      remoteDocsRef.current = [];
      setJoinedInvitedRoom(null);
      setServerMembers([]);
      setPresencePeers([]);
      setRemoteLocksByRelPath({});
      setHasLiveTunnelSnapshot(false);
      setRemoteDocs([]);
      setLocalDocs([]);
      setLastSyncedToLocalCount(0);
      setSelectedFolderId('all');
      setSelectedDocId('');
      setIsSidePeekOpen(false);
      setSearchQuery('');
      setActiveWorkRoomId('');
      setMyRoomRole('host');
      setSDriveMounted(false);
      if (roomTitleHint) {
        if (noticeKind === 'kicked') {
          savePendingKickedWorkRoomNotice(roomTitleHint, cleanEmail || undefined);
        } else {
          clearPendingKickedWorkRoomNotice(cleanEmail || undefined);
        }
        setKickedNoticeKind(noticeKind);
        setKickedFromRoomTitle(roomTitleHint);
      }

      const ownHostRoomId = isOwnWorkUnlocked
        ? readCachedMyWorkRoomMeta(cleanEmail || undefined)?.roomId || ''
        : '';
      const keepOwnHostActive = Boolean(isOwnWorkUnlocked && ownHostRoomId && ownHostRoomId !== roomIdToClear);

      if (zCoreBridge.isConnected && !isLocalPcBlockedByOtherAccount()) {
        void syncEntitlementToLocalPcEngine(deviceEntitlement || null, cleanEmail || undefined, {
          unlocked: keepOwnHostActive,
          roomId: keepOwnHostActive ? ownHostRoomId : '',
          isHost: keepOwnHostActive,
          purgeInvitedVault: true,
          force: true,
        });
        if (!keepOwnHostActive) {
          void mountWorkSDriveNative({
            action: 'unmount',
            openExplorer: false,
            accountEmail: cleanEmail || undefined,
            purgeInvitedVault: true,
            roomId: roomIdToClear,
          });
        }
      } else {
        // Z-코어가 일시 종료된 상태에서 방을 나간 경우, 엔진 재기동 즉시 S: 드라이브 해제 및 이전 방 동기화 폴더 자동 격리
        markPendingInvitedVaultPurge(cleanEmail || undefined, roomIdToClear);
      }
      if (notifyToast && !roomTitleHint) {
        showToast(
          noticeKind === 'rejected'
            ? '방장님이 업무 공유방 입장 요청을 거절했습니다.'
            : '참여 중이던 업무 공유방에서 연결이 해제되었습니다.'
        );
      }
    },
    [deviceEntitlement, isOwnWorkUnlocked, merlinAuth?.email, showToast]
  );

  // 로그인 직후 허브 토큰·Supabase 세션·프로필/귀신비서 별명 동기화 완료 시 지연 없이 소속 방·팀원 목록 즉시 조회 트리거
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onAuthSynced = () => setAuthSyncTick((v) => v + 1);
    window.addEventListener('ghostiSupabaseUserSynced', onAuthSynced);
    window.addEventListener('merlinLoggedIn', onAuthSynced);
    window.addEventListener('profileUpdated', onAuthSynced);
    window.addEventListener('ghosti_ghost_secretary_state_updated', onAuthSynced);
    return () => {
      window.removeEventListener('ghostiSupabaseUserSynced', onAuthSynced);
      window.removeEventListener('merlinLoggedIn', onAuthSynced);
      window.removeEventListener('profileUpdated', onAuthSynced);
      window.removeEventListener('ghosti_ghost_secretary_state_updated', onAuthSynced);
    };
  }, []);

  // 계정 전환 시 이전 계정 업무방 ID·문서 잔상 즉시 초기화 및 새 계정 캐시 선복원 (C9 계정 격리)
  const prevHandledAccountEmailRef = useRef<string>(
    resolveCurrentWorkAccountEmail(merlinAuth?.email || undefined)
  );
  useEffect(() => {
    const resolvedEmail = resolveCurrentWorkAccountEmail(merlinAuth?.email || undefined);
    // 동일 계정의 초기 하이드레이션('' -> 이메일 확정) 도중에 방금 수신한 초대 수락·팀원 상태를 초기화하지 않도록 보호
    if (
      prevHandledAccountEmailRef.current !== 'anonymous' &&
      resolvedEmail === prevHandledAccountEmailRef.current
    ) {
      return;
    }
    prevHandledAccountEmailRef.current = resolvedEmail;
    inFlightInviteKeyRef.current = '';
    completedInviteKeyRef.current = '';
    authoritativeMembersRoomRef.current = '';
    lastPullSyncSigRef.current = '';
    setHasLiveTunnelSnapshot(false);
    pendingMembersBroadcastRef.current = null;
    const effectiveEmail = resolvedEmail !== 'anonymous' ? resolvedEmail : undefined;
    const inv = readActiveWorkRoomInviteMeta();
    if (inv.hasWorkInvite && inv.roomId) {
      clearPendingKickedWorkRoomNotice(effectiveEmail);
      setKickedFromRoomTitle(null);
      clearPendingWorkSeatLimitNotice(effectiveEmail);
      setSeatLimitExceededNotice(null);
      const cachedJoinedForInv = readCachedJoinedWorkRoomMeta(effectiveEmail);
      if (cachedJoinedForInv && !cachedJoinedForInv.isHost && cachedJoinedForInv.roomId === inv.roomId) {
        setJoinedInvitedRoom(cachedJoinedForInv);
        setActiveWorkRoomId(inv.roomId);
        setServerMembers(effectiveEmail ? readCachedServerMembers(inv.roomId, effectiveEmail) : []);
      } else {
        setJoinedInvitedRoom(null);
        setActiveWorkRoomId('');
        setServerMembers([]);
      }
      return;
    }
    setKickedFromRoomTitle(readPendingKickedWorkRoomNotice(effectiveEmail));
    setSeatLimitExceededNotice(readPendingWorkSeatLimitNotice(effectiveEmail));
    const cachedHostMeta = readCachedMyWorkRoomMeta(effectiveEmail);
    const cachedJoinedMeta = readCachedJoinedWorkRoomMeta(effectiveEmail);
    if (cachedJoinedMeta && !cachedJoinedMeta.isHost) {
      setJoinedInvitedRoom(cachedJoinedMeta);
      setMyRoomRole(cachedJoinedMeta.role);
      setRoomSeatLimit(cachedJoinedMeta.seatLimit || 5);
      setRemoteRoomLockReason(
        cachedJoinedMeta.ownerUnlocked
          ? null
          : cachedJoinedMeta.lockReason || 'WORK_SUBSCRIPTION_REQUIRED'
      );
    } else {
      setJoinedInvitedRoom(null);
      setMyRoomRole('host');
      setRemoteRoomLockReason(null);
    }
    const nextRoomId =
      (cachedJoinedMeta && !cachedJoinedMeta.isHost ? cachedJoinedMeta.roomId : '') ||
      cachedHostMeta?.roomId ||
      '';
    setActiveWorkRoomId(nextRoomId);
    setServerMembers(
      nextRoomId && effectiveEmail ? readCachedServerMembers(nextRoomId, effectiveEmail) : []
    );
    const cachedMountMeta = !isMobileOrStore
      ? readCachedLocalWorkMountMetaSync(effectiveEmail)
      : null;
    setSDriveMounted(Boolean(cachedMountMeta?.mounted));
    setDriveTargetPath(cachedMountMeta?.targetDir || 'S:\\ (내 PC 업무공유폴더_S)');
    lastWorkFilesSigRef.current = '';
    setHasCompletedFirstDocsFetch(false);
    setLocalDocs([]);
    const nextTombs = nextRoomId ? loadCachedWorkTombstones(nextRoomId, effectiveEmail) : {};
    setDeletedTombstones(nextTombs);
    setRemoteDocs(
      nextRoomId
        ? loadCachedWorkRoomPreviewSync(nextRoomId, effectiveEmail).filter(
            (d) => !lookupWorkTombstone(nextTombs, d.relPath)
          )
        : []
    );
  }, [isMobileOrStore, merlinAuth?.email, readCachedServerMembers]);

  const mergeAndPersistTombstones = useCallback(
    (patch: WorkDeletedTombstoneMap, clearRelPaths?: string[]) => {
      setDeletedTombstones((prev) => {
        const next: WorkDeletedTombstoneMap = normalizeWorkTombstoneMap({ ...prev, ...patch });
        if (clearRelPaths && clearRelPaths.length > 0) {
          for (const rp of clearRelPaths) {
            delete next[rp];
            delete next[rp.toLowerCase()];
          }
        }
        const prevKeys = Object.keys(prev).sort();
        const nextKeys = Object.keys(next).sort();
        if (
          prevKeys.length === nextKeys.length &&
          prevKeys.every(
            (k, idx) =>
              k === nextKeys[idx] && prev[k]?.deletedAt === next[k]?.deletedAt
          )
        ) {
          return prev;
        }
        deletedTombstonesRef.current = next;
        if (activeWorkRoomId) {
          saveCachedWorkTombstones(activeWorkRoomId, next, merlinAuth?.email || undefined);
        }
        return next;
      });
    },
    [activeWorkRoomId, merlinAuth?.email]
  );

  // 로그인한 계정이 DB(ghosti_lounge_members)에 소속된 초대 업무방 및 전체 팀원 목록을 단일 왕복으로 즉시 복원
  // (PC 재로그인/F5·모바일 웹 초대 수락 후 모바일 앱 재접속 시 초대 링크 재클릭 및 2단 대기 불필요)
  useEffect(() => {
    const resolvedEmail = resolveCurrentWorkAccountEmail(merlinAuth?.email || undefined);
    if (resolvedEmail === 'anonymous' || !hasAuthenticatedHubAccountSession()) {
      setIsCheckingJoinedRooms(false);
      setHasCheckedJoinedRoomsOnce(false);
      setServerHostedRoomUnlocked(false);
      return undefined;
    }
    if (inviteMeta.hasWorkInvite && Boolean(inviteMeta.inviteToken)) {
      setIsCheckingJoinedRooms(false);
      return undefined;
    }
    let cancelled = false;
    const epochAtStart = memberMutationEpochRef.current;
    setIsCheckingJoinedRooms(true);
    void fetchMyJoinedWorkRooms()
      .then((res) => {
        if (cancelled || !res.ok) return;
        const curRoomId = activeWorkRoomIdRef.current;
        if (res.rooms.length === 0) {
          setServerHostedRoomUnlocked(false);
          const prevJoined = readCachedJoinedWorkRoomMeta(resolvedEmail);
          clearCachedJoinedWorkRoomMeta(resolvedEmail);
          setRemoteRoomLockReason(null);
          if (prevJoined && !prevJoined.isHost) {
            performKickedOrRemovedCleanup(
              prevJoined.roomId,
              prevJoined.roomTitle,
              false,
              prevJoined.myApprovalStatus === 'pending' ? 'rejected' : 'kicked'
            );
            return;
          }
          if (!isOwnWorkUnlocked) {
            if (curRoomId) {
              void purgeLocalWorkRoomDocs(curRoomId, resolvedEmail);
            }
            authoritativeMembersRoomRef.current = '';
            setJoinedInvitedRoom(null);
            setServerMembers([]);
            setRemoteDocs([]);
            setLocalDocs([]);
            setActiveWorkRoomId('');
          }
          return;
        }
        setAllServerWorkRooms(res.rooms);
        setHasLoadedServerWorkRooms(true);
        const manualSelectedId = selectedWorkRoomIdRef.current;
        const manualSelectedRoom = manualSelectedId
          ? res.rooms.find((r) => r.roomId === manualSelectedId) || null
          : null;
        const nonHostRooms = res.rooms.filter((r) => !r.isHost);
        const invitedRoom =
          (manualSelectedRoom && !manualSelectedRoom.isHost ? manualSelectedRoom : null) ||
          (inviteMeta.hasWorkInvite && inviteMeta.roomId
            ? nonHostRooms.find((r) => r.roomId === inviteMeta.roomId)
            : null) ||
          nonHostRooms.find((r) => r.ownerUnlocked && Boolean(r.hostTunnel?.tunnelUrl)) ||
          nonHostRooms.find((r) => r.ownerUnlocked) ||
          nonHostRooms[0] ||
          null;
        const hostedRoom =
          (manualSelectedRoom && manualSelectedRoom.isHost ? manualSelectedRoom : null) ||
          res.rooms.find((r) => r.isHost && r.roomId === curRoomId) ||
          res.rooms.find((r) => r.isHost) ||
          null;
        if (!invitedRoom) {
          const prevJoined = readCachedJoinedWorkRoomMeta(resolvedEmail);
          clearCachedJoinedWorkRoomMeta(resolvedEmail);
          setJoinedInvitedRoom(null);
          if (prevJoined && !prevJoined.isHost && (!hostedRoom || !hostedRoom.ownerUnlocked)) {
            performKickedOrRemovedCleanup(
              prevJoined.roomId,
              prevJoined.roomTitle,
              false,
              prevJoined.myApprovalStatus === 'pending' ? 'rejected' : 'kicked'
            );
            return;
          }
        }
        const hasOwnUnlockedHostedRoom = Boolean(
          hostedRoom && (hostedRoom.ownerUnlocked || isOwnWorkUnlocked)
        );
        const cachedJoinedNow = readCachedJoinedWorkRoomMeta(resolvedEmail);
        const preferInvitedRoom = Boolean(
          invitedRoom &&
            (manualSelectedRoom
              ? !manualSelectedRoom.isHost
              : (inviteMeta.hasWorkInvite && inviteMeta.roomId === invitedRoom.roomId) ||
                !hasOwnUnlockedHostedRoom ||
                curRoomId === invitedRoom.roomId ||
                cachedJoinedNow?.roomId === invitedRoom.roomId)
        );
        // 초대 수락 이력이 명시된 팀원 PC는 방장방에 고정하고, 본인 해금 업무방을 가진 방장 PC(3호컴·방장 모바일 앱)는 과거 초대방에 절대 납치되지 않음!
        if (preferInvitedRoom && invitedRoom) {
          setJoinedInvitedRoom((prev) =>
            isSameJoinedWorkRoomSummary(prev, invitedRoom) ? prev : invitedRoom
          );
          saveCachedJoinedWorkRoomMeta(invitedRoom, resolvedEmail);
          clearCachedMyWorkRoomMeta(resolvedEmail);
          if (inviteMeta.hasWorkInvite && inviteMeta.roomId === invitedRoom.roomId) {
            clearActiveWorkRoomInviteMeta();
          }
          if (curRoomId !== invitedRoom.roomId) {
            setActiveWorkRoomId(invitedRoom.roomId);
            const cachedPreview = loadCachedWorkRoomPreviewSync(invitedRoom.roomId, resolvedEmail);
            if (cachedPreview.length > 0) {
              setRemoteDocs((prev) => (prev.length > 0 ? prev : cachedPreview));
            }
          }
          setMyRoomRole(invitedRoom.role);
          setRoomSeatLimit(invitedRoom.seatLimit || 5);
          setRequireHostApproval(Boolean(invitedRoom.requireHostApproval));
          setMyApprovalStatus(invitedRoom.myApprovalStatus === 'pending' ? 'pending' : 'approved');
          setRemoteRoomLockReason(
            invitedRoom.ownerUnlocked
              ? null
              : invitedRoom.lockReason || 'WORK_SUBSCRIPTION_REQUIRED'
          );
          if (
            epochAtStart === memberMutationEpochRef.current &&
            Array.isArray(invitedRoom.members) &&
            invitedRoom.members.length > 0
          ) {
            const sorted = filterOutRecentlyKicked(sortWorkRoomServerMembers(invitedRoom.members));
            authoritativeMembersRoomRef.current = invitedRoom.roomId;
            setServerMembers((prev) => (areWorkServerMembersEqual(prev, sorted) ? prev : sorted));
            saveCachedServerMembers(invitedRoom.roomId, sorted, resolvedEmail);
          }
          if (invitedRoom.deletedTombstones && Object.keys(invitedRoom.deletedTombstones).length > 0) {
            mergeAndPersistTombstones(invitedRoom.deletedTombstones);
          }
          setHasAuthoritativeRemoteState(true);
          if (invitedRoom.hostTunnel?.masterServerName) {
            setMasterWorkPcName(invitedRoom.hostTunnel.masterServerName);
          }
          if (Array.isArray(invitedRoom.hostTunnel?.backupServers)) {
            setBackupServers(invitedRoom.hostTunnel.backupServers);
          }
          if (invitedRoom.hostTunnel?.tunnelUrl) {
            setActiveHostTunnelSession(invitedRoom.roomId, invitedRoom.hostTunnel);
            void fetchWorkFilesFromHostTunnel(
              invitedRoom.hostTunnel.tunnelUrl,
              invitedRoom.hostTunnel.accessKey
            ).then((fromTunnel) => {
              if (cancelled) return;
              if (fromTunnel.ok) {
                setHasLiveTunnelSnapshot(true);
                setHasCompletedFirstDocsFetch(true);
                setRemoteDocs((prev) => (areWorkDocsEqual(prev, fromTunnel.docs) ? prev : fromTunnel.docs));
                mergeAndPersistTombstones(fromTunnel.deletedTombstones);
                void cacheWorkRoomPreviewLocally(
                  invitedRoom.roomId,
                  fromTunnel.docs,
                  resolvedEmail
                );
              } else {
                void notifyWorkRoomSyncSignal(invitedRoom.roomId, 'request_fresh_tunnel');
                window.setTimeout(() => {
                  if (!cancelled) void resolveCleanHostTunnelRefresh(invitedRoom.roomId);
                }, 1300);
              }
            });
          }
          return;
        }
        if (hostedRoom) {
          setJoinedInvitedRoom(null);
          setServerHostedRoomUnlocked(Boolean(hostedRoom.ownerUnlocked));
          // 미개통(WORK_SUBSCRIPTION_REQUIRED) 또는 모바일 비활성 방장 껍데기 방은 복원하지 않고 '참여 중인 업무 공유방 없음'으로 유지
          if (!hostedRoom.ownerUnlocked && (hostedRoom.lockReason !== 'WORK_TRIAL_EXPIRED' || isMobileOrStore)) {
            setRemoteRoomLockReason(null);
            if (!isOwnWorkUnlocked) {
              authoritativeMembersRoomRef.current = '';
              setServerMembers([]);
              setRemoteDocs([]);
              setActiveWorkRoomId('');
            }
            return;
          }
          // PC와 모바일이 과거 로컬 캐시로 서로 다른 방 ID를 들고 있었더라도 서버 정본(hostedRoom.roomId) 하나로 100% 자동 수렴
          syncCachedMyWorkRoomMetaFromServer(
            {
              roomId: hostedRoom.roomId,
              roomTitle: hostedRoom.roomTitle,
              hostNickname: hostedRoom.hostNickname,
            },
            resolvedEmail
          );
          if (hostedRoom.roomTitle) {
            setHostRoomTitle(hostedRoom.roomTitle);
          }
          if (curRoomId !== hostedRoom.roomId) {
            setActiveWorkRoomId(hostedRoom.roomId);
            const cachedPreview = loadCachedWorkRoomPreviewSync(hostedRoom.roomId, resolvedEmail);
            if (cachedPreview.length > 0) {
              setRemoteDocs((prev) => (prev.length > 0 ? prev : cachedPreview));
            }
          }
          setMyRoomRole('host');
          setRoomSeatLimit(hostedRoom.seatLimit || 5);
          setRequireHostApproval(Boolean(hostedRoom.requireHostApproval));
          setMyApprovalStatus('approved');
          setRemoteRoomLockReason(
            hostedRoom.ownerUnlocked
              ? null
              : hostedRoom.lockReason || 'WORK_SUBSCRIPTION_REQUIRED'
          );
          if (
            epochAtStart === memberMutationEpochRef.current &&
            Array.isArray(hostedRoom.members) &&
            hostedRoom.members.length > 0
          ) {
            const sorted = filterOutRecentlyKicked(sortWorkRoomServerMembers(hostedRoom.members));
            authoritativeMembersRoomRef.current = hostedRoom.roomId;
            setServerMembers((prev) => (areWorkServerMembersEqual(prev, sorted) ? prev : sorted));
            saveCachedServerMembers(hostedRoom.roomId, sorted, resolvedEmail);
          }
          if (hostedRoom.deletedTombstones && Object.keys(hostedRoom.deletedTombstones).length > 0) {
            mergeAndPersistTombstones(hostedRoom.deletedTombstones);
          }
          setHasAuthoritativeRemoteState(true);
          if (hostedRoom.hostTunnel?.masterServerName) {
            setMasterWorkPcName(hostedRoom.hostTunnel.masterServerName);
          }
          if (Array.isArray(hostedRoom.hostTunnel?.backupServers)) {
            setBackupServers(hostedRoom.hostTunnel.backupServers);
          }
          // 서버관리자(방장) 본인 계정으로 모바일 앱이나 외부 브라우저(!zCoreBridge.isConnected)에서 접속할 때도
          // 사내 방장 PC의 상시 아웃바운드 HTTPS 직통 터널에서 S:\ 공용 문서를 즉시 불러와 PC와 100% 일치시킴!
          if (hostedRoom.hostTunnel?.tunnelUrl) {
            setActiveHostTunnelSession(hostedRoom.roomId, hostedRoom.hostTunnel);
          }
          if (hostedRoom.hostTunnel?.tunnelUrl && !zCoreBridge.isConnected) {
            void fetchWorkFilesFromHostTunnel(
              hostedRoom.hostTunnel.tunnelUrl,
              hostedRoom.hostTunnel.accessKey
            ).then((fromTunnel) => {
              if (cancelled) return;
              if (fromTunnel.ok) {
                setHasLiveTunnelSnapshot(true);
                setHasCompletedFirstDocsFetch(true);
                setRemoteDocs((prev) => (areWorkDocsEqual(prev, fromTunnel.docs) ? prev : fromTunnel.docs));
                mergeAndPersistTombstones(fromTunnel.deletedTombstones);
                void cacheWorkRoomPreviewLocally(
                  hostedRoom.roomId,
                  fromTunnel.docs,
                  resolvedEmail
                );
              } else {
                void notifyWorkRoomSyncSignal(hostedRoom.roomId, 'request_fresh_tunnel');
                window.setTimeout(() => {
                  if (!cancelled) void resolveCleanHostTunnelRefresh(hostedRoom.roomId);
                }, 1300);
              }
            });
          }
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsCheckingJoinedRooms(false);
          setHasCheckedJoinedRoomsOnce(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    merlinAuth?.email,
    merlinAuth?.userId,
    authSyncTick,
    inviteMeta.hasWorkInvite,
    inviteMeta.inviteToken,
    inviteMeta.roomId,
    isOwnWorkUnlocked,
    isMobileOrStore,
    filterOutRecentlyKicked,
    performKickedOrRemovedCleanup,
    saveCachedServerMembers,
    mergeAndPersistTombstones,
  ]);

  useEffect(() => {
    if (!activeWorkRoomId) return;
    setHasAuthoritativeRemoteState(false);
    const cachedTombs = loadCachedWorkTombstones(activeWorkRoomId, merlinAuth?.email || undefined);
    if (Object.keys(cachedTombs).length > 0) {
      setDeletedTombstones((prev) => {
        const merged = normalizeWorkTombstoneMap({ ...cachedTombs, ...prev });
        deletedTombstonesRef.current = merged;
        return merged;
      });
    }
  }, [activeWorkRoomId, merlinAuth?.email]);

  const [workDisplayName, setWorkDisplayName] = useState<string>(() => {
    try {
      return (localStorage.getItem('ghosti_work_display_name_v1') || '').trim();
    } catch {
      return '';
    }
  });
  const [editingDisplayName, setEditingDisplayName] = useState<boolean>(false);
  const [displayNameDraft, setDisplayNameDraft] = useState<string>('');

  const actorNickname = useMemo(() => {
    const serverProfileName =
      myServerMemberRow?.realName && myServerMemberRow?.jobTitle
        ? `${myServerMemberRow.realName.trim()} ${myServerMemberRow.jobTitle.trim()}`
        : '';
    if (serverProfileName) return serverProfileName;
    if (workDisplayName.trim()) return workDisplayName.trim();
    if (myServerMemberRow?.nickname && !isGenericWorkPlaceholderNickname(myServerMemberRow.nickname)) {
      return myServerMemberRow.nickname.trim();
    }
    const clean = resolveCleanWorkClientNickname(undefined, merlinAuth?.email || undefined);
    if (clean) return clean;
    return inviteMeta.hasWorkInvite ? '팀원' : '방장';
  }, [
    myServerMemberRow?.realName,
    myServerMemberRow?.jobTitle,
    myServerMemberRow?.nickname,
    workDisplayName,
    merlinAuth?.email,
    authSyncTick,
    inviteMeta.hasWorkInvite,
  ]);

  useEffect(() => {
    const serverComposed =
      myServerMemberRow?.realName && myServerMemberRow?.jobTitle
        ? `${myServerMemberRow.realName.trim()} ${myServerMemberRow.jobTitle.trim()}`
        : '';
    if (serverComposed && serverComposed !== workDisplayName) {
      setWorkDisplayName(serverComposed);
      try {
        localStorage.setItem('ghosti_work_display_name_v1', serverComposed);
      } catch {
        /* ignore */
      }
    }
  }, [myServerMemberRow?.realName, myServerMemberRow?.jobTitle, workDisplayName]);

  const handleSaveWorkDisplayName = () => {
    const trimmed = displayNameDraft.trim().slice(0, 24);
    setWorkDisplayName(trimmed);
    setEditingDisplayName(false);
    try {
      if (trimmed) {
        localStorage.setItem('ghosti_work_display_name_v1', trimmed);
      } else {
        localStorage.removeItem('ghosti_work_display_name_v1');
      }
    } catch {
      /* ignore */
    }
    showToast(
      trimmed
        ? `✅ 업무 공유방 표시 이름이 '${trimmed}'(으)로 설정되었습니다.`
        : '✅ 업무 공유방 표시 이름을 기본 닉네임으로 되돌렸습니다.'
    );
  };

  const handleToggleRequireHostApproval = useCallback(
    async (nextEnabled: boolean) => {
      if (!activeWorkRoomId || togglingHostApproval) return;
      setTogglingHostApproval(true);
      try {
        const res = await updateWorkRoomSettingsOnServer({
          roomId: activeWorkRoomId,
          requireHostApproval: nextEnabled,
        });
        if (res.ok) {
          setRequireHostApproval(Boolean(res.requireHostApproval));
          showToast(
            nextEnabled
              ? '🔒 [방장 승인 후 열람]이 켜졌습니다. 신규 초대 팀원은 방장 승인 후 문서함이 열립니다.'
              : '🔓 [방장 승인 후 열람]이 꺼졌습니다. 신규 초대 팀원은 실명·직책 입력 후 즉시 합류합니다.'
          );
        } else {
          showToast('방 설정 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.');
        }
      } finally {
        setTogglingHostApproval(false);
      }
    },
    [activeWorkRoomId, showToast, togglingHostApproval]
  );

  const handleSaveHostRoomTitle = useCallback(
    async (rawTitle: string): Promise<boolean> => {
      const cleanTitle = rawTitle.trim().slice(0, 40);
      if (!activeWorkRoomId || !cleanTitle) {
        showToast('팀 이름을 입력해 주세요.');
        return false;
      }
      setSavingRoomTitle(true);
      try {
        const res = await updateWorkRoomTitleOnServer({
          roomId: activeWorkRoomId,
          roomTitle: cleanTitle,
        });
        if (!res.ok) {
          showToast('팀 이름 변경에 실패했습니다. 잠시 후 다시 시도해 주세요.');
          return false;
        }
        const finalTitle = res.roomTitle || cleanTitle;
        setHostRoomTitle(finalTitle);
        setRoomTitleDraft(finalTitle);
        setIsEditingRoomTitle(false);
        const prevMeta = readCachedMyWorkRoomMeta(merlinAuth?.email || undefined);
        if (prevMeta && prevMeta.roomId === activeWorkRoomId) {
          syncCachedMyWorkRoomMetaFromServer(
            {
              roomId: prevMeta.roomId,
              roomTitle: finalTitle,
              hostNickname: prevMeta.hostNickname,
            },
            merlinAuth?.email || undefined
          );
        }
        showToast(`✅ 업무 공유방 팀 이름이 '${finalTitle}'(으)로 변경되었습니다.`);
        return true;
      } finally {
        setSavingRoomTitle(false);
      }
    },
    [activeWorkRoomId, merlinAuth?.email, showToast]
  );

  const handleSaveWorkMemberProfile = useCallback(
    async (realName: string, jobTitle: string): Promise<boolean> => {
      const cleanReal = realName.trim().slice(0, 20);
      const cleanTitle = jobTitle.trim().slice(0, 20);
      if (!activeWorkRoomId || !cleanReal || !cleanTitle) {
        showToast('실명과 직책을 모두 입력해 주세요.');
        return false;
      }
      const res = await updateWorkRoomMemberProfileOnServer({
        roomId: activeWorkRoomId,
        realName: cleanReal,
        jobTitle: cleanTitle,
      });
      if (!res.ok) {
        showToast('실명·직책 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.');
        return false;
      }
      const composed = res.nickname || `${cleanReal} ${cleanTitle}`;
      markMemberMutation();
      setWorkDisplayName(composed);
      try {
        localStorage.setItem('ghosti_work_display_name_v1', composed);
      } catch {
        /* ignore */
      }
      if (Array.isArray(res.members) && res.members.length > 0) {
        setServerMembers(res.members);
        saveCachedServerMembers(activeWorkRoomId, res.members, merlinAuth?.email || undefined);
        realtimeRef.current?.broadcastMembersUpdated(res.members);
      } else {
        const myLow = resolveCurrentWorkAccountEmail(merlinAuth?.email || undefined);
        if (myLow) {
          setServerMembers((prev) =>
            prev.map((m) =>
              m.email.toLowerCase() === myLow
                ? { ...m, nickname: composed, realName: cleanReal, jobTitle: cleanTitle }
                : m
            )
          );
        }
      }
      showToast(`✅ 표시 이름이 '${composed}'(으)로 저장되었습니다.`);
      return true;
    },
    [activeWorkRoomId, markMemberMutation, merlinAuth?.email, saveCachedServerMembers, showToast]
  );

  // 방장 화면: 신규 멤버 즉시 합류 시 상단 배너 + 토스트, 승인 대기 요청 시 중복 상단 배너 없이 토스트 + 목록 패널 펼침
  useEffect(() => {
    if (!activeWorkRoomId || myRoomRole !== 'host' || isJoinedInvitedMember) {
      setHostJoinAlert(null);
      return;
    }
    if (knownHostMemberRoomRef.current !== activeWorkRoomId) {
      knownHostMemberRoomRef.current = activeWorkRoomId;
      knownHostMemberEmailsRef.current = null;
      setHostJoinAlert(null);
    }
    // 다른 팀 탭에서 방금 전환된 직후 아직 이전 팀 멤버 잔상이 남아있는 동안에는 베이스라인/알림 판정 전면 보류
    if (authoritativeMembersRoomRef.current !== activeWorkRoomId) return;
    if (serverMembers.length === 0) return;

    const myLow = resolveCurrentWorkAccountEmail(merlinAuth?.email || undefined);
    if (knownHostMemberEmailsRef.current === null) {
      knownHostMemberEmailsRef.current = new Set(
        serverMembers.map((m) => m.email.toLowerCase())
      );
      return;
    }

    const prevSet = knownHostMemberEmailsRef.current;
    const newlyArrived = serverMembers.filter(
      (m) =>
        m.role !== 'master' &&
        m.email.toLowerCase() !== myLow &&
        !prevSet.has(m.email.toLowerCase())
    );
    knownHostMemberEmailsRef.current = new Set(serverMembers.map((m) => m.email.toLowerCase()));
    if (newlyArrived.length > 0) {
      const latest = newlyArrived[newlyArrived.length - 1];
      const status: 'approved' | 'pending' =
        latest.approvalStatus === 'pending' ? 'pending' : 'approved';
      if (status === 'pending') {
        setShowMemberPermissions(true);
        showToast(`🔔 [${latest.nickname} (${latest.email})]님이 입장 승인을 요청했습니다. 아래 승인 대기 목록에서 처리해 주세요.`);
      } else {
        setHostJoinAlert({
          email: latest.email,
          name: latest.nickname,
          approvalStatus: 'approved',
        });
        showToast(`🔔 [${latest.nickname} (${latest.email})]님이 업무 공유방에 합류했습니다.`);
      }
    }
  }, [activeWorkRoomId, isJoinedInvitedMember, merlinAuth?.email, myRoomRole, serverMembers, showToast]);

  // 승인 대기 중인 신규 팀원: 방장이 [승인] 또는 [거절]을 누르면 F5 없이 5초 내 자동 반영
  useEffect(() => {
    if (!isMyApprovalPending || !activeWorkRoomId || !isAuthenticated) return undefined;
    let cancelled = false;
    const pollApproval = async () => {
      const st = await fetchWorkRoomAuthedState(activeWorkRoomId, '', {
        skipBlockingTunnelFetch: true,
      });
      if (cancelled) return;
      if (!st.ok) {
        if (st.reason === 'NOT_A_WORK_ROOM_MEMBER') {
          performKickedOrRemovedCleanup(
            activeWorkRoomId,
            joinedInvitedRoom?.roomTitle || '업무 공유방',
            false,
            'rejected'
          );
          showToast('방장님이 입장 승인 요청을 거절했습니다.');
        }
        return;
      }
      if (Array.isArray(st.members)) {
        setServerMembers(st.members);
      }
      if (st.myApprovalStatus === 'approved') {
        setMyApprovalStatus('approved');
        if (joinedInvitedRoom) {
          const updated: JoinedWorkRoomSummary = {
            ...joinedInvitedRoom,
            myApprovalStatus: 'approved',
          };
          setJoinedInvitedRoom(updated);
          saveCachedJoinedWorkRoomMeta(updated, merlinAuth?.email || undefined);
        }
        showToast('🎉 방장님이 입장을 승인했습니다! 이제 업무 공유방(S:)을 바로 이용할 수 있습니다.');
      }
    };
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void pollApproval();
    }, 5000);
    const onWakeApproval = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void pollApproval();
      }
    };
    window.addEventListener('focus', onWakeApproval);
    document.addEventListener('visibilitychange', onWakeApproval);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', onWakeApproval);
      document.removeEventListener('visibilitychange', onWakeApproval);
    };
  }, [
    activeWorkRoomId,
    isAuthenticated,
    isMyApprovalPending,
    joinedInvitedRoom,
    merlinAuth?.email,
    performKickedOrRemovedCleanup,
    showToast,
  ]);

  const peerIdRef = useRef<string>(`peer_${Math.random().toString(36).slice(2, 10)}`);

  useEffect(() => {
    setIsZCoreConnected(zCoreBridge.isConnected);
    const unsub = zCoreBridge.subscribe((conn) => setIsZCoreConnected(conn));
    void zCoreBridge.checkHealth();
    return () => {
      unsub();
    };
  }, []);

  // PC 엔진 연결 시 예비 서버 설정 로드 (권한·S: 마운트 순차 동기화는 아래 마운트 이펙트에서 단일 직렬 처리)
  useEffect(() => {
    if (!isZCoreConnected || isMobileOrStore) return;
    void manageWorkBackupServersNative({ subAction: 'get' }).then((res) => {
      if (res.ok) {
        if (res.masterServerName) setMasterWorkPcName(res.masterServerName);
        if (Array.isArray(res.backupServers)) setBackupServers(res.backupServers);
        if (res.localBackupServerDir) setLocalBackupDir(res.localBackupServerDir);
        if (res.lastBackupSyncedAt) setLastBackupSyncedAt(res.lastBackupSyncedAt);
        if (typeof res.lastBackupSyncedCount === 'number') {
          setLastBackupSyncedCount(res.lastBackupSyncedCount);
        }
      }
    });
  }, [isZCoreConnected, isMobileOrStore]);

  const openZCoreConnectModal = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ghosti_jump_to_secretary'));
    }
  };

  const openLoginModal = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('openLoginModal'));
    }
  };

  const handleStart30DayWorkTrial = async () => {
    if (!hasAuthenticatedHubAccountSession()) {
      showToast('30일 무료체험을 시작하려면 먼저 이메일 로그인을 완료해 주세요!');
      openLoginModal();
      return;
    }
    if (startingWorkTrial) return;
    setStartingWorkTrial(true);
    try {
      const res = await activateDevicePlanPersistent('work_trial_opt_in_30d');
      if (res.ok && res.entitlement) {
        setDeviceIntegrationSnapshot({ entitlement: res.entitlement });
        showToast('업무 공유(S: 드라이브) 30일 무료체험이 시작되었습니다! 소호(~5인) 직통 연결이 열렸습니다.');
      } else {
        showToast(res.message || '이미 30일 무료체험을 사용 완료했습니다. 이용권 구독으로 계속 이용하실 수 있습니다.');
        activatePricingPlan('work_soho_9900');
      }
    } finally {
      setStartingWorkTrial(false);
    }
  };

  const handleToggleNightPowerSave = async () => {
    if (isJoinedInvitedMember || myRoomRole !== 'host') {
      showToast('야간·퇴근 초절전 모드는 방장 PC에서만 사용할 수 있습니다.');
      return;
    }
    if (!isZCoreConnected) {
      showToast('PC 엔진을 연결하면 퇴근 시 모니터만 끄고 S: 드라이브 직통 연결을 24시간 유지합니다.');
      openZCoreConnectModal();
      return;
    }
    const nextEnable = !nightPowerSaveEnabled;
    if (nextEnable) {
      setNightSleepBannerPhase('visible');
      window.setTimeout(() => setNightSleepBannerPhase('hidden'), 1500);
    } else {
      setNightSleepBannerPhase('hidden');
    }
    const res = await setWorkNightPowerSaveNative(nextEnable, nextEnable);
    if (res.ok) {
      setNightPowerSaveEnabled(res.enabled);
      showToast(
        res.message ||
          (res.enabled
            ? '🌙 2초 뒤 모니터가 꺼집니다. 마우스에서 손을 떼고 퇴근하세요. (본체 24시간 유지)'
            : '야간·퇴근 초절전 모드를 해제했습니다.')
      );
    }
  };

  const syncRealWorkFiles = useCallback(async (forceRefresh = false) => {
    const cleanupEpochAtStart = roomCleanupEpochRef.current;
    if (!isWorkUnlocked) {
      if (!hasOwnExpiredHostVault || Boolean(kickedFromRoomTitle)) {
        if (localDocsRef.current.length > 0) {
          localDocsRef.current = [];
          setLocalDocs([]);
        }
        return;
      }
    }
    const res = await fetchLocalWorkFilesNative({
      includeSyncBase64: Boolean(activeWorkRoomId && isWorkUnlocked),
      author: actorNickname,
      knownSig: forceRefresh ? undefined : lastWorkFilesSigRef.current || undefined,
      allowOptimisticLocalLoopback: !isMobileOrStore && !isLocalPcBlockedByOtherAccount(),
    });
    if (!res.ok || cleanupEpochAtStart !== roomCleanupEpochRef.current) return;
    if (!isZCoreConnected) {
      setIsZCoreConnected(true);
    }
    setHasCompletedFirstDocsFetch(true);
    saveCachedLocalWorkMountMeta(
      {
        mounted: Boolean(res.mounted),
        driveLetter: res.driveLetter,
        targetDir: res.targetDir || '',
      },
      merlinAuth?.email || undefined
    );
    if (
      !res.mounted &&
      isWorkUnlocked &&
      isZCoreConnected &&
      !isLocalPcBlockedByOtherAccount()
    ) {
      const amHost = !isJoinedInvitedMember && myRoomRole === 'host';
      void syncEntitlementToLocalPcEngine(
        deviceEntitlement || null,
        merlinAuth?.email || undefined,
        {
          unlocked: true,
          roomId: activeWorkRoomId || undefined,
          isHost: amHost,
          planId: isJoinedInvitedMember
            ? 'work_invited_member'
            : deviceEntitlement?.workPlanId || (isWorkTrialActive ? 'work_trial_30d' : ''),
        }
      ).then(() =>
        mountWorkSDriveNative({
          action: 'mount',
          openExplorer: false,
          accountEmail: merlinAuth?.email || undefined,
        }).then((m) => {
          if (m.ok && m.mounted) setSDriveMounted(true);
        })
      );
    } else {
      setSDriveMounted((prev) => (prev === res.mounted ? prev : res.mounted));
    }
    if (res.targetDir) {
      setDriveTargetPath((prev) => (prev === res.targetDir ? prev : res.targetDir!));
    }
    const amAuthoritativeHost = !isJoinedInvitedMember && myRoomRole === 'host';
    const liveLocalRelSet = new Set(
      (res.docs || [])
        .filter((d) => !inFlightDeletesRef.current.has(d.relPath))
        .map((d) => d.relPath.replace(/\\/g, '/').replace(/^\/+/, '').trim().toLowerCase())
    );
    if (res.localDeletedTombstones && Object.keys(res.localDeletedTombstones).length > 0) {
      const filteredLocalTombs: WorkDeletedTombstoneMap = {};
      for (const [k, v] of Object.entries(res.localDeletedTombstones)) {
        const low = k.replace(/\\/g, '/').replace(/^\/+/, '').trim().toLowerCase();
        // 방장 PC 정본 폴더에 실제로 존재하는 파일(예: 휴지통 복원)은 낡은 삭제 기록을 무시
        if (amAuthoritativeHost && liveLocalRelSet.has(low)) continue;
        filteredLocalTombs[low] = v;
      }
      const curTombs = deletedTombstonesRef.current;
      const hasTombDiff = Object.entries(filteredLocalTombs).some(([low, v]) => {
        return !curTombs[low] || curTombs[low]?.deletedAt !== v?.deletedAt;
      });
      if (hasTombDiff) {
        mergeAndPersistTombstones(filteredLocalTombs);
      }
    }
    if (res.unchanged) {
      return;
    }
    if (res.listSig) {
      lastWorkFilesSigRef.current = res.listSig;
    }

    const activeLocalDocs = res.docs.filter((d) => !inFlightDeletesRef.current.has(d.relPath));
    localDocsRef.current = activeLocalDocs;
    setLocalDocs((prev) => {
      if (areWorkDocsEqual(prev, activeLocalDocs)) return prev;
      setLocalDocsUpdatedAt(Date.now());
      return activeLocalDocs;
    });

    // 방장 PC에서 윈도우 [휴지통] 복원 등으로 실제 파일이 S:\에 돌아왔는데 낡은 삭제 기록(Tombstone)이 남아 있는 경우
    // (휴지통 복원은 파일의 예전 수정 시각 mtime을 유지하므로 mtime 비교 없이 실물 존재만으로 즉시 부활 처리)
    if (amAuthoritativeHost && activeLocalDocs.length > 0) {
      const nowMs = Date.now();
      const revivedRelPaths: string[] = [];
      for (const d of activeLocalDocs) {
        const curTomb =
          lookupWorkTombstone(deletedTombstonesRef.current, d.relPath) ||
          lookupWorkTombstone(res.localDeletedTombstones || {}, d.relPath);
        if (curTomb?.deletedAt) {
          const delTs = Date.parse(curTomb.deletedAt) || 0;
          if (delTs <= 0 || nowMs - delTs > 4000) {
            revivedRelPaths.push(d.relPath);
          }
        }
      }
      if (revivedRelPaths.length > 0) {
        mergeAndPersistTombstones({}, revivedRelPaths);
        for (const revRel of revivedRelPaths) {
          void restoreDeletedWorkFileShared({
            roomId: activeWorkRoomId || undefined,
            relPath: revRel,
          });
        }
      }
    }

    setRemoteDocs((prev) => {
      if (prev.length === 0) return prev;
      const localLockByRel = new Map<string, string | null>();
      for (const d of activeLocalDocs) {
        localLockByRel.set(d.relPath, d.lockedBy);
      }
      let changed = false;
      const next = prev.map((rd) => {
        if (!localLockByRel.has(rd.relPath)) return rd;
        const locLock = localLockByRel.get(rd.relPath) ?? null;
        if (locLock === null && rd.lockedBy !== null) {
          changed = true;
          return { ...rd, lockedBy: null };
        }
        return rd;
      });
      return changed ? next : prev;
    });

    // 정본 S:\ 폴더를 보유한 방장 PC에서만 로컬 스캔 삭제를 원격 전파 (초대 팀원 PC 미러 초기화·재합류 시 방장 원본 오삭제 원천 차단)
    if (res.locallyDeletedRelPaths.length > 0 && isWorkUnlocked && amAuthoritativeHost) {
      const nowIso = new Date().toISOString();
      const delPatch: WorkDeletedTombstoneMap = {};
      for (const rel of res.locallyDeletedRelPaths) {
        delPatch[rel.toLowerCase()] = { relPath: rel, deletedAt: nowIso, deletedBy: actorNickname };
      }
      mergeAndPersistTombstones(delPatch);
      const nextRemoteFiltered = remoteDocsRef.current.filter(
        (rd) => !res.locallyDeletedRelPaths.includes(rd.relPath)
      );
      setRemoteDocs(nextRemoteFiltered);
      if (activeWorkRoomId) {
        void cacheWorkRoomPreviewLocally(
          activeWorkRoomId,
          nextRemoteFiltered,
          merlinAuth?.email || undefined
        );
      }
      for (const rel of res.locallyDeletedRelPaths) {
        realtimeRef.current?.broadcastFileDeleted(rel, nowIso);
        if (activeWorkRoomId) {
          void deleteWorkFileShared({
            roomId: activeWorkRoomId,
            relPath: rel,
            actorNickname,
            deletedAt: nowIso,
          }).then((delRes) => {
            if (delRes.deletedTombstones) {
              mergeAndPersistTombstones(delRes.deletedTombstones);
            }
          });
        }
      }
    }

    if (!isWorkUnlocked) return;

    const lockMap: Record<string, string | null> = {};
    for (const d of activeLocalDocs) {
      if (d.lockedBy) lockMap[d.relPath] = d.lockedBy;
    }
    const lockSig = JSON.stringify(lockMap);
    if (lockSig !== prevLockSignatureRef.current) {
      prevLockSignatureRef.current = lockSig;
      realtimeRef.current?.broadcastLocks(lockMap);
    }

    const uploadableDocs = activeLocalDocs.filter((d) => {
      if (inFlightDeletesRef.current.has(d.relPath)) return false;
      if (amAuthoritativeHost) return true;
      const tomb = lookupWorkTombstone(deletedTombstonesRef.current, d.relPath);
      if (tomb?.deletedAt) {
        const delTs = Date.parse(tomb.deletedAt) || 0;
        const locTs = Date.parse(d.fileMtimeIso) || 0;
        if (delTs <= 0 || locTs <= delTs + 5000) return false;
      }
      return true;
    });

    if (activeWorkRoomId && uploadableDocs.length > 0 && amAuthoritativeHost) {
      const cloudSig = uploadableDocs
        .map((d) => `${d.relPath}:${d.byteSize}:${d.fileMtimeIso}:${d.sha256}:${d.lockedBy || ''}`)
        .join('|');
      if (cloudSig !== prevCloudUpsertSigRef.current) {
        prevCloudUpsertSigRef.current = cloudSig;
        realtimeRef.current?.broadcastSnapshot(uploadableDocs);
        void cacheWorkRoomPreviewLocally(
          activeWorkRoomId,
          uploadableDocs,
          merlinAuth?.email || undefined
        );
        void upsertWorkFilesToSupabase({
          roomId: activeWorkRoomId,
          docs: uploadableDocs,
          actorNickname,
          isHost: true,
        }).then((upRes) => {
          if (!upRes.ok) {
            prevCloudUpsertSigRef.current = '';
          }
          if (upRes.deletedTombstones) {
            mergeAndPersistTombstones(upRes.deletedTombstones);
          }
        });
      }
    }
  }, [
    activeWorkRoomId,
    actorNickname,
    hasOwnExpiredHostVault,
    isJoinedInvitedMember,
    isOwnWorkUnlocked,
    isWorkUnlocked,
    isZCoreConnected,
    kickedFromRoomTitle,
    merlinAuth?.email,
    mergeAndPersistTombstones,
    myRoomRole,
  ]);

  const pollLocalLocksFast = useCallback(async () => {
    if (!isWorkUnlocked && !hasOwnExpiredHostVault) {
      return;
    }
    if (isZCoreConnected) {
      if (fastLocksUnsupportedRef.current) {
        await syncRealWorkFiles();
        return;
      }
      const fast = await fetchLocalWorkLocksFast(actorNickname);
      if (fast.unsupported) {
        fastLocksUnsupportedRef.current = true;
        await syncRealWorkFiles();
        return;
      }
      if (!fast.ok) return;

      if (fast.fileCount !== localDocsRef.current.length) {
        await syncRealWorkFiles(true);
        return;
      }

      const lockSig = JSON.stringify(fast.locks);
      if (lockSig !== prevLockSignatureRef.current) {
        prevLockSignatureRef.current = lockSig;
        const updatedLocal = localDocsRef.current.map((d) => {
          const nextLock = fast.locks[d.relPath] || null;
          return d.lockedBy === nextLock ? d : { ...d, lockedBy: nextLock };
        });
        localDocsRef.current = updatedLocal;
        setLocalDocs((prev) => (areWorkDocsEqual(prev, updatedLocal) ? prev : updatedLocal));
        setRemoteDocs((prev) => {
          let changed = false;
          const next = prev.map((rd) => {
            const nextLock = fast.locks[rd.relPath] ?? null;
            if (
              rd.lockedBy !== nextLock &&
              localDocsRef.current.some((l) => l.relPath === rd.relPath)
            ) {
              changed = true;
              return { ...rd, lockedBy: nextLock };
            }
            return rd;
          });
          return changed ? next : prev;
        });
        if (isWorkUnlocked) {
          realtimeRef.current?.broadcastLocks(fast.locks);
        }
      }
      return;
    }

    // 외부 팀원/모바일: 방장 PC 상시 아웃바운드 HTTPS 직통 터널에서 잠금 상태 직접 조회 (Realtime 팀원 잠금 보존 병합)
    const tunnel = getActiveHostTunnelSession();
    if (tunnel?.tunnelUrl && isWorkUnlocked) {
      const tLocks = await fetchWorkLocksFromHostTunnel(tunnel.tunnelUrl, tunnel.accessKey);
      if (tLocks.ok) {
        setRemoteLocksByRelPath((prev) => {
          const merged: Record<string, string | null> = { ...prev };
          for (const [rp, owner] of Object.entries(tLocks.locks)) {
            if (owner) merged[rp] = owner;
          }
          return JSON.stringify(prev) === JSON.stringify(merged) ? prev : merged;
        });
      }
    }
  }, [isZCoreConnected, actorNickname, isWorkUnlocked, hasOwnExpiredHostVault, syncRealWorkFiles]);

  // [모바일 및 외부 브라우저 전용]: Z-코어 미연결 환경에서도 방장 PC 터널 또는 잠금 폴링을 주기적으로 실행해 [열람 중] 상태 유지
  useEffect(() => {
    if (!isWorkUnlocked && !hasOwnExpiredHostVault) return undefined;
    if (isZCoreConnected && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      return undefined;
    }
    const mobileLockInterval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void pollLocalLocksFast();
    }, 3000);
    return () => {
      window.clearInterval(mobileLockInterval);
    };
  }, [isWorkUnlocked, hasOwnExpiredHostVault, isZCoreConnected, pollLocalLocksFast]);

  // PC 엔진 연결 시: 로컬 S:\ 파일·원본 폴더 즉시 병렬 선조회 + 권한 동기화 ➔ S: 마운트/해제 순차 실행
  useEffect(() => {
    if (isMobileOrStore) return undefined;

    let cancelled = false;
    const syncAndMount = async () => {
      if (isLocalPcBlockedByOtherAccount()) {
        setSDriveMounted(false);
        localDocsRef.current = [];
        setLocalDocs([]);
        return;
      }
      // 이미 마운트된 로컬 Z-코어가 켜져 있으면 권한/마운트 왕복(2~3초)을 기다리지 않고 0ms 병렬로 즉시 S:\ 문서·원본 폴더부터 화면에 표시!
      if (isWorkUnlocked) {
        void syncRealWorkFiles();
      }
      if (
        !isZCoreConnected &&
        window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1'
      ) {
        return;
      }
      // Z-코어가 꺼져 있던 중 [이 업무방 나가기]·[내보내기]가 발생했던 경우, 엔진 연결 즉시 이전 방 동기화 폴더·S: 드라이브 선격리
      const pendingPurge = isZCoreConnected
        ? consumePendingInvitedVaultPurge(merlinAuth?.email || undefined)
        : { pending: false, roomId: '' };
      if (pendingPurge.pending && !isJoinedInvitedMember) {
        await mountWorkSDriveNative({
          action: 'unmount',
          openExplorer: false,
          accountEmail: merlinAuth?.email || undefined,
          purgeInvitedVault: true,
          roomId: pendingPurge.roomId || undefined,
        });
      }
      // 로그인된 방장·초대 팀원이 첫 진입(F5)·초대 링크 검증·서버 소속방/이용권 조회 완료 전에 S: 드라이브가 조기 해제(unmount)되는 레이스 원천 차단
      if (
        isPendingWorkInviteVerification ||
        (!isWorkUnlocked &&
          isAuthenticated &&
          (isCheckingJoinedRooms || !hasCheckedJoinedRoomsOnce || deviceEntitlement === null))
      ) {
        return;
      }
      if (isZCoreConnected) {
        await syncEntitlementToLocalPcEngine(
          deviceEntitlement || null,
          merlinAuth?.email || undefined,
          {
            unlocked: isWorkUnlocked,
            roomId: activeWorkRoomId || undefined,
            isHost: !isJoinedInvitedMember && myRoomRole === 'host',
            ...(pendingPurge.pending ? { purgeInvitedVault: true, force: true } : {}),
            planId: isJoinedInvitedMember
              ? 'work_invited_member'
              : deviceEntitlement?.workPlanId || (isWorkTrialActive ? 'work_trial_30d' : ''),
          }
        );
      }
      if (cancelled || isLocalPcBlockedByOtherAccount()) return;
      if (isWorkUnlocked) {
        const mRes = await mountWorkSDriveNative({
          action: 'mount',
          openExplorer: false,
          accountEmail: merlinAuth?.email || undefined,
        });
        if (cancelled) return;
        if (mRes.ok) {
          setSDriveMounted(Boolean(mRes.mounted));
          if (mRes.targetDir) setDriveTargetPath(mRes.targetDir);
          saveCachedLocalWorkMountMeta(
            {
              mounted: Boolean(mRes.mounted),
              driveLetter: mRes.driveLetter,
              targetDir: mRes.targetDir || '',
            },
            merlinAuth?.email || undefined
          );
        }
        void syncRealWorkFiles();
      } else {
        // 만료/미개통 상태: 현재 단독 점유 계정의 S: 드라이브 연결 해제(폴더 내 원본 목록은 본인 만료 시에만 열람·보존)
        const mRes = await mountWorkSDriveNative({
          action: 'unmount',
          openExplorer: false,
          accountEmail: merlinAuth?.email || undefined,
        });
        if (cancelled) return;
        setSDriveMounted(false);
        if (mRes.targetDir) setDriveTargetPath(mRes.targetDir);
        saveCachedLocalWorkMountMeta(
          { mounted: false, targetDir: mRes.targetDir || '' },
          merlinAuth?.email || undefined
        );
        if (hasOwnExpiredHostVault && !kickedFromRoomTitle) {
          void syncRealWorkFiles();
        } else {
          localDocsRef.current = [];
          setLocalDocs([]);
        }
      }
    };
    void syncAndMount();

    if (
      isZCoreConnected ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1'
    ) {

      const fastLockInterval = window.setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        void pollLocalLocksFast();
      }, 2000);
      const fullSyncInterval = window.setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        void syncRealWorkFiles();
      }, 10000);
      const onFocusOrVisible = () => {
        if (document.visibilityState === 'visible') {
          void pollLocalLocksFast();
          void syncRealWorkFiles();
        }
      };
      window.addEventListener('focus', onFocusOrVisible);
      document.addEventListener('visibilitychange', onFocusOrVisible);
      return () => {
        cancelled = true;
        window.clearInterval(fastLockInterval);
        window.clearInterval(fullSyncInterval);
        window.removeEventListener('focus', onFocusOrVisible);
        document.removeEventListener('visibilitychange', onFocusOrVisible);
      };
    }
    return () => {
      cancelled = true;
    };
  }, [
    isZCoreConnected,
    isMobileOrStore,
    isAuthenticated,
    isPendingWorkInviteVerification,
    isCheckingJoinedRooms,
    hasCheckedJoinedRoomsOnce,
    isWorkUnlocked,
    isWorkTrialActive,
    isJoinedInvitedMember,
    myRoomRole,
    inviteMeta.hasWorkInvite,
    deviceEntitlement,
    merlinAuth?.email,
    activeWorkRoomId,
    syncRealWorkFiles,
    pollLocalLocksFast,
  ]);

  // 방장 PC(방장 전용)에서 업무 공유가 해금되어 있으면 상시 아웃바운드 HTTPS 직통 터널을 자동 가동·등록 (초대 팀원 PC는 등록 금지!)
  useEffect(() => {
    if (
      isJoinedInvitedMember ||
      myRoomRole !== 'host' ||
      inviteMeta.hasWorkInvite ||
      !isZCoreConnected ||
      !isWorkUnlocked ||
      !activeWorkRoomId ||
      !hasAuthenticatedHubAccountSession()
    ) {
      return undefined;
    }
    let cancelled = false;
    const ensureTunnel = async () => {
      const tRes = await ensureLocalHostOutboundTunnelAndRegister(activeWorkRoomId, {
        masterServerName: masterWorkPcName,
        backupServers,
      });
      if (cancelled) return;
      setHostTunnelStatus(tRes.status);
      if (tRes.tunnelUrl) {
        realtimeRef.current?.broadcastTunnelEndpoint({
          tunnelUrl: tRes.tunnelUrl,
          accessKey: tRes.accessKey,
          masterServerName: masterWorkPcName,
          backupServers,
        });
      }
    };
    void ensureTunnel();
    const timer = window.setInterval(() => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden' &&
        Boolean(getActiveHostTunnelSession()?.tunnelUrl)
      ) {
        return;
      }
      void ensureTunnel();
    }, 20000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [
    isJoinedInvitedMember,
    myRoomRole,
    inviteMeta.hasWorkInvite,
    isZCoreConnected,
    isWorkUnlocked,
    activeWorkRoomId,
    masterWorkPcName,
    backupServers,
  ]);

  // 로그인한 방장이 업무방(해금 상태) 진입 시 내 고유 업무방 ID 자동 확보 (fetchMyJoinedWorkRooms 완료 후에만 실행해 이중 경합 원천 차단)
  useEffect(() => {
    if (
      isCheckingJoinedRooms ||
      inviteMeta.hasWorkInvite ||
      activeWorkRoomId ||
      !isOwnWorkUnlocked ||
      !hasAuthenticatedHubAccountSession()
    ) {
      return;
    }
    void ensureMyWorkRoomAndInvite({
      roomTitle: (roomTitleDraft.trim() || hostRoomTitle.trim() || '우리팀 업무 공유방 (S:)'),
      hostNickname: actorNickname,
      accountEmail: merlinAuth?.email || undefined,
    }).then((ensured) => {
      if (unmountedRef.current) return;
      if (ensured.ok && ensured.roomId) {
        setActiveWorkRoomId((prev) => prev || ensured.roomId!);
        if (ensured.seatLimit) setRoomSeatLimit(ensured.seatLimit);
      }
    });
  }, [
    isCheckingJoinedRooms,
    inviteMeta.hasWorkInvite,
    activeWorkRoomId,
    isOwnWorkUnlocked,
    actorNickname,
    merlinAuth?.email,
  ]);

  // 초대 링크(?workRoom=...&inviteToken=...)로 들어온 팀원이 로그인 완료 시 DB 정식 멤버로 자동 편입 및 본인 포함 전체 팀원 즉시 표시
  // [근본 수정]: Z-코어 헬스체크(isZCoreConnected)나 프로필 동기화(authSyncTick)로 인한 리렌더링이 진행 중인 acceptWorkRoomInvite 응답을 취소(cancelled=true)시켜
  // 초대 수락은 DB에 반영됐는데 클라이언트 화면이 '방장 1명' 초기 상태로 고착되던 자기취소 레이스를 Single-Flight 구조로 완전 제거!
  useEffect(() => {
    if (
      !inviteMeta.hasWorkInvite ||
      (!inviteMeta.inviteToken && !inviteMeta.roomId) ||
      !hasAuthenticatedHubAccountSession()
    ) {
      return;
    }
    const inviteKey = `${inviteMeta.roomId}::${inviteMeta.inviteToken}`;
    // 첫 입장(합류) 시 방장이 팀원을 한눈에 식별할 수 있도록 실명 + 직책 2칸 필수 입력을 먼저 받습니다
    if (
      !isOwnHostInviteClick &&
      (!submittedInviteProfile || submittedInviteProfile.inviteKey !== inviteKey)
    ) {
      return;
    }
    if (
      inFlightInviteKeyRef.current === inviteKey ||
      completedInviteKeyRef.current === inviteKey
    ) {
      return;
    }
    inFlightInviteKeyRef.current = inviteKey;
    isAcceptingInviteRef.current = true;
    const resolvedEmailAtCall = resolveCurrentWorkAccountEmail(merlinAuth?.email || undefined);
    const effectiveEmailAtCall =
      resolvedEmailAtCall !== 'anonymous' ? resolvedEmailAtCall : undefined;
    clearPendingKickedWorkRoomNotice(effectiveEmailAtCall);
    setKickedFromRoomTitle(null);
    clearPendingWorkSeatLimitNotice(effectiveEmailAtCall);
    setSeatLimitExceededNotice(null);

    const reqInviteToken = inviteMeta.inviteToken;
    const reqRoomId = inviteMeta.roomId;
    const reqRoomTitle = inviteMeta.roomTitle;
    const reqHostNickname = inviteMeta.hostNickname;
    const profileRealName = submittedInviteProfile?.realName || '';
    const profileJobTitle = submittedInviteProfile?.jobTitle || '';

    void acceptWorkRoomInvite({
      inviteToken: reqInviteToken,
      roomId: reqRoomId,
      nickname:
        profileRealName && profileJobTitle
          ? `${profileRealName} ${profileJobTitle}`
          : resolveCleanWorkClientNickname(undefined, effectiveEmailAtCall),
      ...(profileRealName ? { realName: profileRealName } : {}),
      ...(profileJobTitle ? { jobTitle: profileJobTitle } : {}),
    })
      .then((accepted) => {
        if (unmountedRef.current) return;
        const latestResolved = resolveCurrentWorkAccountEmail(merlinAuth?.email || undefined);
        const saveEmail =
          latestResolved !== 'anonymous' ? latestResolved : effectiveEmailAtCall;
        if (!accepted.ok) {
          if (accepted.reason === 'WORK_SEAT_LIMIT_EXCEEDED') {
            completedInviteKeyRef.current = inviteKey;
            const limitNum = accepted.seatLimit || 5;
            const notice: WorkSeatLimitExceededNotice = {
              roomTitle: accepted.roomTitle || reqRoomTitle || '우리팀 업무 공유방 (S:)',
              hostNickname: accepted.hostNickname || reqHostNickname || '방장',
              seatLimit: limitNum,
              currentMemberCount: accepted.currentMemberCount || limitNum,
              message:
                accepted.message ||
                `이 업무 공유방의 이용권 정원(${limitNum}명)이 모두 찼습니다. 방장님이 상위 이용권으로 변경하거나 기존 팀원을 정리한 뒤 다시 합류할 수 있습니다.`,
            };
            savePendingWorkSeatLimitNotice(notice, saveEmail);
            setSeatLimitExceededNotice(notice);
            clearActiveWorkRoomInviteMeta();
            clearCachedJoinedWorkRoomMeta(saveEmail);
            setJoinedInvitedRoom(null);
            setServerMembers([]);
            setRemoteDocs([]);
            const ownHostRoomId = isOwnWorkUnlocked
              ? readCachedMyWorkRoomMeta(saveEmail)?.roomId || ''
              : '';
            if (!ownHostRoomId) {
              localDocsRef.current = [];
              setLocalDocs([]);
              setActiveWorkRoomId('');
              setMyRoomRole('host');
              setSDriveMounted(false);
              if (zCoreBridge.isConnected && !isLocalPcBlockedByOtherAccount()) {
                void syncEntitlementToLocalPcEngine(deviceEntitlement || null, saveEmail, {
                  unlocked: false,
                  roomId: '',
                  isHost: false,
                  purgeInvitedVault: true,
                  force: true,
                });
                void mountWorkSDriveNative({
                  action: 'unmount',
                  openExplorer: false,
                  accountEmail: saveEmail,
                  purgeInvitedVault: true,
                  roomId: reqRoomId || undefined,
                });
              }
            } else {
              setActiveWorkRoomId(ownHostRoomId);
            }
            showToast(notice.message);
          } else if (accepted.reason === 'WORK_ROOM_DELETED') {
            completedInviteKeyRef.current = inviteKey;
            clearActiveWorkRoomInviteMeta();
            showToast('이미 종료(삭제)된 업무 팀입니다.');
            void fetchMyJoinedWorkRooms().then((roomsRes) => {
              if (!unmountedRef.current && roomsRes.ok && roomsRes.rooms.length > 0) {
                setAllServerWorkRooms(roomsRes.rooms);
                setHasLoadedServerWorkRooms(true);
              }
            });
          } else if (
            accepted.reason === 'INVALID_OR_EXPIRED_INVITE' ||
            accepted.reason === 'NOT_A_WORK_ROOM_MEMBER'
          ) {
            completedInviteKeyRef.current = inviteKey;
            clearActiveWorkRoomInviteMeta();
            showToast(
              '만료되었거나 방장이 새로 발급한 초대 링크입니다. 방장님께 최신 초대 링크를 요청해 주세요.'
            );
            void fetchMyJoinedWorkRooms().then((roomsRes) => {
              if (!unmountedRef.current && roomsRes.ok && roomsRes.rooms.length > 0) {
                setAllServerWorkRooms(roomsRes.rooms);
                setHasLoadedServerWorkRooms(true);
              }
            });
          } else if (
            accepted.reason === 'WORK_TRIAL_EXPIRED' ||
            accepted.reason === 'WORK_SUBSCRIPTION_REQUIRED'
          ) {
            completedInviteKeyRef.current = inviteKey;
            clearActiveWorkRoomInviteMeta();
            setRemoteRoomLockReason(accepted.reason);
            showToast(
              '초대받은 업무 공유방의 이용 기간이 종료되어 현재 합류할 수 없습니다. 방장님께 이용권 갱신을 요청해 주세요.'
            );
            void fetchMyJoinedWorkRooms().then((roomsRes) => {
              if (!unmountedRef.current && roomsRes.ok && roomsRes.rooms.length > 0) {
                setAllServerWorkRooms(roomsRes.rooms);
                setHasLoadedServerWorkRooms(true);
              }
            });
          }
          return;
        }
        completedInviteKeyRef.current = inviteKey;
        clearPendingKickedWorkRoomNotice(saveEmail);
        setKickedFromRoomTitle(null);
        clearPendingWorkSeatLimitNotice(saveEmail);
        setSeatLimitExceededNotice(null);
        const targetRoomId = accepted.roomId || reqRoomId || activeWorkRoomIdRef.current;
        if (targetRoomId) {
          selectedWorkRoomIdRef.current = targetRoomId;
          if (targetRoomId !== activeWorkRoomIdRef.current) {
            setActiveWorkRoomId(targetRoomId);
          }
        }
        const nextRole = accepted.role || 'editor';
        setMyRoomRole(nextRole);
        if (accepted.seatLimit) setRoomSeatLimit(accepted.seatLimit);
        setRequireHostApproval(Boolean(accepted.requireHostApproval));
        const nextApproval: 'approved' | 'pending' =
          nextRole === 'host'
            ? 'approved'
            : accepted.myApprovalStatus === 'pending'
            ? 'pending'
            : 'approved';
        setMyApprovalStatus(nextApproval);
        setRemoteRoomLockReason(null);
        if (profileRealName && profileJobTitle) {
          const composed = `${profileRealName} ${profileJobTitle}`;
          setWorkDisplayName(composed);
          try {
            const key = `ghosti_work_display_name::${(saveEmail || 'default').toLowerCase()}`;
            localStorage.setItem(key, composed);
          } catch {
            /* ignore */
          }
        }

        if (targetRoomId && nextRole !== 'host') {
          const joinedSummary: JoinedWorkRoomSummary = {
            roomId: targetRoomId,
            roomTitle: accepted.roomTitle || reqRoomTitle,
            hostEmail: '',
            hostNickname: accepted.hostNickname || reqHostNickname,
            isHost: false,
            role: nextRole,
            ownerUnlocked: true,
            seatLimit: accepted.seatLimit || 5,
            lockReason: null,
            requireHostApproval: Boolean(accepted.requireHostApproval),
            myApprovalStatus: nextApproval,
          };
          setJoinedInvitedRoom(joinedSummary);
          saveCachedJoinedWorkRoomMeta(joinedSummary, saveEmail);
          setAllServerWorkRooms((prev) => [
            ...prev.filter((r) => r.roomId !== targetRoomId),
            joinedSummary,
          ]);
          setHasLoadedServerWorkRooms(true);
        }
        if (nextApproval === 'pending') {
          showToast('🔒 입장 승인 요청이 방장님께 전달되었습니다. 방장 승인 후 문서함이 열립니다.');
        }
        // 정식 DB 멤버(ghosti_lounge_members) 편입이 완료되는 즉시 일회성 초대 쿼리·sessionStorage 잔상을 소거
        // (이후 추방되더라도 옛 초대 배너·가짜 방장 카드가 남거나 F5로 재진입하는 현상 원천 차단)
        clearActiveWorkRoomInviteMeta();
        // 초대 링크로 진입했을 때 기존 소속 팀 목록(allServerWorkRooms)이 빠지지 않도록 서버 전체 팀 목록 즉시 재동기화
        void fetchMyJoinedWorkRooms().then((roomsRes) => {
          if (!unmountedRef.current && roomsRes.ok && roomsRes.rooms.length > 0) {
            setAllServerWorkRooms(roomsRes.rooms);
            setHasLoadedServerWorkRooms(true);
          }
        });

        if (Array.isArray(accepted.members) && accepted.members.length > 0 && targetRoomId) {
          const sorted = filterOutRecentlyKicked(sortWorkRoomServerMembers(accepted.members));
          authoritativeMembersRoomRef.current = targetRoomId;
          setServerMembers((prev) => (areWorkServerMembersEqual(prev, sorted) ? prev : sorted));
          saveCachedServerMembers(targetRoomId, sorted, saveEmail);
          pendingMembersBroadcastRef.current = sorted;
          realtimeRef.current?.broadcastMembersUpdated(sorted);
        } else if (targetRoomId) {
          void fetchWorkRoomAuthedState(targetRoomId, '', {
            skipBlockingTunnelFetch: true,
          }).then((fresh) => {
            if (!unmountedRef.current && fresh.ok && Array.isArray(fresh.members)) {
              const sorted = filterOutRecentlyKicked(sortWorkRoomServerMembers(fresh.members));
              authoritativeMembersRoomRef.current = targetRoomId;
              setServerMembers((prev) => (areWorkServerMembersEqual(prev, sorted) ? prev : sorted));
              saveCachedServerMembers(targetRoomId, sorted, saveEmail);
              pendingMembersBroadcastRef.current = sorted;
              realtimeRef.current?.broadcastMembersUpdated(sorted);
            }
          });
        }

        if (accepted.deletedTombstones && Object.keys(accepted.deletedTombstones).length > 0) {
          mergeAndPersistTombstones(accepted.deletedTombstones);
        }
        setHasAuthoritativeRemoteState(true);
        if (accepted.hostTunnel?.masterServerName) {
          setMasterWorkPcName(accepted.hostTunnel.masterServerName);
        }
        if (Array.isArray(accepted.hostTunnel?.backupServers)) {
          setBackupServers(accepted.hostTunnel.backupServers);
        }
        if (
          accepted.hostTunnel?.tunnelUrl &&
          (!isZCoreConnectedRef.current || nextRole !== 'host')
        ) {
          void fetchWorkFilesFromHostTunnel(
            accepted.hostTunnel.tunnelUrl,
            accepted.hostTunnel.accessKey
          ).then((fromTunnel) => {
            if (!unmountedRef.current && fromTunnel.ok && targetRoomId) {
              setHasLiveTunnelSnapshot(true);
              setRemoteDocs((prev) => (areWorkDocsEqual(prev, fromTunnel.docs) ? prev : fromTunnel.docs));
              mergeAndPersistTombstones(fromTunnel.deletedTombstones);
              void cacheWorkRoomPreviewLocally(targetRoomId, fromTunnel.docs, saveEmail);
            }
          });
        }
      })
      .finally(() => {
        if (inFlightInviteKeyRef.current === inviteKey) {
          inFlightInviteKeyRef.current = '';
        }
        isAcceptingInviteRef.current = false;
      });
  }, [
    inviteMeta.hasWorkInvite,
    inviteMeta.inviteToken,
    inviteMeta.roomId,
    inviteMeta.roomTitle,
    inviteMeta.hostNickname,
    merlinAuth?.userId,
    merlinAuth?.email,
    authSyncTick,
    deviceEntitlement,
    isOwnWorkUnlocked,
    isOwnHostInviteClick,
    submittedInviteProfile,
    filterOutRecentlyKicked,
    saveCachedServerMembers,
    mergeAndPersistTombstones,
    showToast,
  ]);

  const hasJoinedInvitedRoom = Boolean(joinedInvitedRoom);
  const joinedInvitedRoomTitle = joinedInvitedRoom?.roomTitle || '';

  // 계정별 로컬 캐시 복원 + 서버 DB 팀원 목록 즉시 반영(터널 대기 0ms) + 방장 PC 직통 터널 비동기 파일 동기화
  useEffect(() => {
    const resolvedScope = resolveCurrentWorkAccountEmail(merlinAuth?.email || undefined);
    const effectiveEmail = resolvedScope !== 'anonymous' ? resolvedScope : undefined;
    const cleanupEpochForEffect = roomCleanupEpochRef.current;
    let cancelled = false;
    if (activeWorkRoomId && (isAuthenticated || hasAuthenticatedHubAccountSession())) {
      const knownTombs = loadCachedWorkTombstones(activeWorkRoomId, effectiveEmail);
      const syncCached = loadCachedWorkRoomPreviewSync(activeWorkRoomId, effectiveEmail).filter(
        (d) => !lookupWorkTombstone(knownTombs, d.relPath)
      );
      if (syncCached.length > 0) {
        setRemoteDocs((prev) => (prev.length > 0 ? prev : syncCached));
      }
      // 직전 세션에 저장된 방장 PC 터널 주소가 있으면 Supabase Edge Function 응답(1.5초)을 기다리지 않고 0ms 병렬로 즉시 최신 파일 목록 선조회!
      const cachedEp = readCachedHostTunnelEndpointSync(activeWorkRoomId, effectiveEmail);
      if (
        cachedEp?.tunnelUrl &&
        (isJoinedInvitedMember || myRoomRole !== 'host' || !isZCoreConnected)
      ) {
        void fetchWorkFilesFromHostTunnel(cachedEp.tunnelUrl, cachedEp.accessKey, 1800).then(
          (fastTunnel) => {
            if (
              cancelled ||
              cleanupEpochForEffect !== roomCleanupEpochRef.current ||
              !fastTunnel.ok
            ) {
              return;
            }
            setHasLiveTunnelSnapshot(true);
            setHasCompletedFirstDocsFetch(true);
            setRemoteDocs((prev) =>
              areWorkDocsEqual(prev, fastTunnel.docs) ? prev : fastTunnel.docs
            );
            mergeAndPersistTombstones(fastTunnel.deletedTombstones);
            void cacheWorkRoomPreviewLocally(activeWorkRoomId, fastTunnel.docs, effectiveEmail);
          }
        );
      }
    }
    const loadRemoteState = async () => {
      if (!isAuthenticated && !hasAuthenticatedHubAccountSession()) return;
      if (activeWorkRoomId && hasAuthenticatedHubAccountSession()) {
        // 초대 수락 요청이 실제 네트워크 비행 중인 순간에만 잠깐 대기하고, 완료/해소 직후 즉시 정식 조회 허용 (영구 교착 원천 차단)
        if (isAcceptingInviteRef.current) {
          return;
        }
        const epochAtStart = memberMutationEpochRef.current;
        const cleanupEpochAtStart = roomCleanupEpochRef.current;
        const authed = await fetchWorkRoomAuthedState(activeWorkRoomId, inviteMeta.inviteToken, {
          skipBlockingTunnelFetch: true,
        });
        if (cancelled || cleanupEpochAtStart !== roomCleanupEpochRef.current) return;
        if (!authed.ok) {
          if (
            authed.reason === 'WORK_TRIAL_EXPIRED' ||
            authed.reason === 'WORK_SUBSCRIPTION_REQUIRED'
          ) {
            setRemoteRoomLockReason(authed.reason);
          } else if (
            authed.reason === 'NOT_A_WORK_ROOM_MEMBER' &&
            !isAcceptingInviteRef.current &&
            !inviteMeta.hasWorkInvite
          ) {
            performKickedOrRemovedCleanup(
              activeWorkRoomId,
              joinedInvitedRoomTitle || inviteMeta.roomTitle || '우리팀 업무 공유방 (S:)',
              true,
              isMyApprovalPending ? 'rejected' : 'kicked'
            );
          } else if (
            authed.reason === 'NOT_A_WORK_ROOM_MEMBER' &&
            inviteMeta.hasWorkInvite &&
            inviteMeta.inviteToken &&
            !isAcceptingInviteRef.current
          ) {
            inFlightInviteKeyRef.current = '';
            completedInviteKeyRef.current = '';
            setWorkInviteTick((v) => v + 1);
          }
          return;
        }
        setRemoteRoomLockReason(null);
        if (authed.seatLimit) setRoomSeatLimit(authed.seatLimit);
        if (typeof authed.requireHostApproval === 'boolean') {
          setRequireHostApproval(authed.requireHostApproval);
        }
        if (authed.myApprovalStatus) {
          setMyApprovalStatus(authed.myApprovalStatus);
        }
        if (inviteMeta.hasWorkInvite && inviteMeta.roomId === activeWorkRoomId) {
          clearActiveWorkRoomInviteMeta();
        }
        const cleanMyEmail = (effectiveEmail || merlinAuth?.email || '').trim().toLowerCase();
        if (Array.isArray(authed.members)) {
          // 내보내기/권한 변경 직후 이전 주기 조회가 늦게 도착한 경우 멤버 목록 덮어쓰기 차단
          if (epochAtStart === memberMutationEpochRef.current) {
            const sortedMembers = filterOutRecentlyKicked(sortWorkRoomServerMembers(authed.members));
            authoritativeMembersRoomRef.current = activeWorkRoomId;
            setServerMembers((prev) =>
              areWorkServerMembersEqual(prev, sortedMembers) ? prev : sortedMembers
            );
            saveCachedServerMembers(activeWorkRoomId, sortedMembers, effectiveEmail);
            const myRow = cleanMyEmail
              ? sortedMembers.find((m) => m.email.toLowerCase() === cleanMyEmail)
              : undefined;
            const resolvedRole: 'host' | 'editor' | 'viewer' | undefined = myRow
              ? myRow.role === 'master'
                ? 'host'
                : myRow.role
              : authed.role;
            if (resolvedRole) {
              setMyRoomRole(resolvedRole);
              if (resolvedRole !== 'host') {
                setJoinedInvitedRoom((prev) => {
                  const nextJoined: JoinedWorkRoomSummary = {
                    roomId: activeWorkRoomId,
                    roomTitle: prev?.roomTitle || inviteMeta.roomTitle || '우리팀 업무 공유방 (S:)',
                    hostEmail: prev?.hostEmail || '',
                    hostNickname: prev?.hostNickname || inviteMeta.hostNickname || '방장',
                    isHost: false,
                    role: resolvedRole,
                    ownerUnlocked: true,
                    seatLimit: authed.seatLimit || prev?.seatLimit || 5,
                    lockReason: null,
                  };
                  if (isSameJoinedWorkRoomSummary(prev, nextJoined)) {
                    return prev;
                  }
                  saveCachedJoinedWorkRoomMeta(nextJoined, effectiveEmail);
                  return nextJoined;
                });
              }
            }
          }
        } else if (authed.role && epochAtStart === memberMutationEpochRef.current) {
          setMyRoomRole(authed.role);
        }
        if (authed.hostTunnel?.masterServerName) {
          setMasterWorkPcName(authed.hostTunnel.masterServerName);
        }
        if (Array.isArray(authed.hostTunnel?.backupServers)) {
          const nextServers = authed.hostTunnel.backupServers;
          setBackupServers((prev) =>
            JSON.stringify(prev) === JSON.stringify(nextServers) ? prev : nextServers
          );
        }
        mergeAndPersistTombstones(authed.deletedTombstones);
        setHasAuthoritativeRemoteState(true);

        if (
          authed.hostTunnel?.tunnelUrl &&
          (isJoinedInvitedMember || myRoomRole !== 'host' || authed.role !== 'host' || !isZCoreConnected)
        ) {
          void fetchWorkFilesFromHostTunnel(
            authed.hostTunnel.tunnelUrl,
            authed.hostTunnel.accessKey
          ).then((fromTunnel) => {
            if (cancelled || cleanupEpochAtStart !== roomCleanupEpochRef.current || !fromTunnel.ok) {
              return;
            }
            setHasLiveTunnelSnapshot(true);
            setHasCompletedFirstDocsFetch(true);
            setRemoteDocs((prev) => (areWorkDocsEqual(prev, fromTunnel.docs) ? prev : fromTunnel.docs));
            const nowLiveMs = Date.now();
            const liveRelPathsToRevive = fromTunnel.docs
              .filter((d) => {
                const t = lookupWorkTombstone(deletedTombstonesRef.current, d.relPath);
                if (!t?.deletedAt) return false;
                const delTs = Date.parse(t.deletedAt) || 0;
                return delTs <= 0 || nowLiveMs - delTs >= 30_000;
              })
              .map((d) => d.relPath);
            mergeAndPersistTombstones(fromTunnel.deletedTombstones, liveRelPathsToRevive);
            void cacheWorkRoomPreviewLocally(
              activeWorkRoomId,
              fromTunnel.docs,
              effectiveEmail
            );
          });
        } else if (
          (!isZCoreConnected || authed.role !== 'host') &&
          remoteDocsRef.current.length === 0
        ) {
          // 방장 PC가 방금 터널 기동 중(starting, 3~5초 소요)일 때 주기까지 기다리지 않고 3.5초 뒤 즉시 1회 재확인
          window.setTimeout(() => {
            if (!cancelled && remoteDocsRef.current.length === 0) {
              void loadRemoteState();
            }
          }, 3500);
        }
        return;
      }
      if (inviteMeta.hasWorkInvite && inviteMeta.inviteToken) {
        const pub = await fetchWorkRoomCloudPreview(inviteMeta.inviteToken);
        if (!cancelled && pub.ok) {
          mergeAndPersistTombstones(pub.deletedTombstones);
          setHasAuthoritativeRemoteState(true);
        }
      }
    };

    void loadRemoteState();
    const pollId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadRemoteState();
    }, 6000);
    const onVisibleRemote = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void loadRemoteState();
      }
    };
    window.addEventListener('focus', onVisibleRemote);
    window.addEventListener('pageshow', onVisibleRemote);
    document.addEventListener('visibilitychange', onVisibleRemote);
    document.addEventListener('resume', onVisibleRemote);
    return () => {
      cancelled = true;
      window.clearInterval(pollId);
      window.removeEventListener('focus', onVisibleRemote);
      window.removeEventListener('pageshow', onVisibleRemote);
      document.removeEventListener('visibilitychange', onVisibleRemote);
      document.removeEventListener('resume', onVisibleRemote);
    };
  }, [
    activeWorkRoomId,
    hasJoinedInvitedRoom,
    joinedInvitedRoomTitle,
    inviteMeta.hasWorkInvite,
    inviteMeta.inviteToken,
    inviteMeta.roomId,
    inviteMeta.roomTitle,
    inviteMeta.hostNickname,
    isAuthenticated,
    isZCoreConnected,
    showMemberPermissions,
    mobileTab,
    merlinAuth?.userId,
    merlinAuth?.email,
    authSyncTick,
    filterOutRecentlyKicked,
    performKickedOrRemovedCleanup,
    saveCachedServerMembers,
    mergeAndPersistTombstones,
  ]);

  const serverMembersRef = useRef<WorkRoomServerMemberDto[]>(serverMembers);
  serverMembersRef.current = serverMembers;

  const resolveCleanHostTunnelRefresh = useCallback(
    async (roomId: string) => {
      const fromTunnel = await fetchWorkFilesFromHostTunnel();
      if (fromTunnel.ok) {
        setHasLiveTunnelSnapshot(true);
        setHasCompletedFirstDocsFetch(true);
        setRemoteDocs((prev) => (areWorkDocsEqual(prev, fromTunnel.docs) ? prev : fromTunnel.docs));
        mergeAndPersistTombstones(fromTunnel.deletedTombstones);
        if (roomId) {
          void cacheWorkRoomPreviewLocally(roomId, fromTunnel.docs, merlinAuth?.email || undefined);
        }
        return;
      }
      const authed = await fetchWorkRoomAuthedState(roomId);
      if (authed.ok && authed.docs.length > 0) {
        setHasLiveTunnelSnapshot(true);
        setHasCompletedFirstDocsFetch(true);
        setRemoteDocs((prev) => (areWorkDocsEqual(prev, authed.docs) ? prev : authed.docs));
        mergeAndPersistTombstones(authed.deletedTombstones);
        void cacheWorkRoomPreviewLocally(roomId, authed.docs, merlinAuth?.email || undefined);
      }
    },
    [merlinAuth?.email, mergeAndPersistTombstones]
  );

  const onWorkRoomEventsRef = useRef<{
    onRemoteSnapshot: (incomingDocs: WorkLoungeDocDto[]) => void;
    onRemoteFileDeleted: (relPath: string, deletedAt: string) => void;
    onRemoteLockMap: (locks: Record<string, string | null>) => void;
    onPresenceMembers: (members: WorkRoomPresenceMember[]) => void;
    onRemoteTunnelEndpoint: (ep: {
      tunnelUrl: string;
      accessKey: string;
      masterServerName?: string;
      backupServers?: WorkBackupServerNodeDto[];
    }) => void;
    onRemoteMembersUpdated: (incomingMembers: WorkRoomServerMemberDto[]) => void;
    onRemotePendingUploadStaged: (payload?: Record<string, unknown>) => void;
  }>({
    onRemoteSnapshot: () => {},
    onRemoteFileDeleted: () => {},
    onRemoteLockMap: () => {},
    onPresenceMembers: () => {},
    onRemoteTunnelEndpoint: () => {},
    onRemoteMembersUpdated: () => {},
    onRemotePendingUploadStaged: () => {},
  });

  onWorkRoomEventsRef.current = {
    onRemoteSnapshot: (incomingDocs) => {
      if (!isJoinedInvitedMember && myRoomRole === 'host' && isZCoreConnectedRef.current) {
        return;
      }
      const curTombs = deletedTombstonesRef.current;
      const nowSnapMs = Date.now();
      const cleaned = incomingDocs.filter((d) => {
        if (inFlightDeletesRef.current.has(d.relPath)) return false;
        const tomb = lookupWorkTombstone(curTombs, d.relPath);
        if (tomb?.deletedAt) {
          const delTs = Date.parse(tomb.deletedAt) || 0;
          const dTs = Date.parse(d.fileMtimeIso) || 0;
          // 30초 이내 방금 삭제된 전파 중인 파일만 숨기고, 방장 폴더(MYBOX 등)에 실존하는 기존 파일은 낡은 삭제기록으로 가리지 않음
          if (delTs > 0 && nowSnapMs - delTs < 30_000 && dTs <= delTs + 5000) return false;
        }
        return true;
      });
      setHasLiveTunnelSnapshot(true);
      setRemoteDocs((prev) => (areWorkDocsEqual(prev, cleaned) ? prev : cleaned));
      if (activeWorkRoomId && cleaned.length > 0) {
        void cacheWorkRoomPreviewLocally(
          activeWorkRoomId,
          cleaned,
          merlinAuth?.email || undefined
        );
      }
    },
    onRemoteFileDeleted: (relPath, deletedAt) => {
      mergeAndPersistTombstones({ [relPath.toLowerCase()]: { relPath, deletedAt } });
      const nextRemote = remoteDocsRef.current.filter(
        (d) => d.relPath.toLowerCase() !== relPath.toLowerCase()
      );
      setRemoteDocs(nextRemote);
      if (activeWorkRoomId) {
        void cacheWorkRoomPreviewLocally(
          activeWorkRoomId,
          nextRemote,
          merlinAuth?.email || undefined
        );
      }
      setLocalDocs((prev) =>
        prev.filter((d) => d.relPath.toLowerCase() !== relPath.toLowerCase())
      );
      if (zCoreBridge.isConnected && activeWorkRoomId) {
        void deleteWorkFileShared({
          roomId: activeWorkRoomId,
          relPath,
          deletedAt,
        });
      }
    },
    onRemoteLockMap: (locks) => {
      setRemoteLocksByRelPath((prev) => {
        const next: Record<string, string | null> = { ...prev };
        for (const [k, v] of Object.entries(locks || {})) {
          if (!v) {
            delete next[k];
          } else {
            next[k] = sanitizeWorkLockOwner(v, '팀원');
          }
        }
        return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
      });
    },
    onPresenceMembers: (members) => {
      setPresencePeers((prev) =>
        JSON.stringify(prev) === JSON.stringify(members) ? prev : members
      );
    },
    onRemoteTunnelEndpoint: (ep) => {
      if (ep.masterServerName) setMasterWorkPcName(ep.masterServerName);
      if (Array.isArray(ep.backupServers)) {
        setBackupServers((prev) =>
          JSON.stringify(prev) === JSON.stringify(ep.backupServers) ? prev : ep.backupServers!
        );
      }
      if (isZCoreConnected && activeWorkRoomId) {
        void syncPeerWorkLocksToLocalEngine({
          roomId: activeWorkRoomId,
          actorNickname,
          isHost: !isJoinedInvitedMember && myRoomRole === 'host',
          remoteLocks: remoteLocksByRelPath,
        });
      }
      if (!isZCoreConnected || myRoomRole !== 'host' || isJoinedInvitedMember) {
        void fetchWorkFilesFromHostTunnel(ep.tunnelUrl, ep.accessKey).then((fromTunnel) => {
          if (fromTunnel.ok) {
            setHasLiveTunnelSnapshot(true);
            setHasCompletedFirstDocsFetch(true);
            setRemoteDocs((prev) => (areWorkDocsEqual(prev, fromTunnel.docs) ? prev : fromTunnel.docs));
            const nowLiveMs = Date.now();
            const liveRelPathsToRevive = fromTunnel.docs
              .filter((d) => {
                const t = lookupWorkTombstone(deletedTombstonesRef.current, d.relPath);
                if (!t?.deletedAt) return false;
                const delTs = Date.parse(t.deletedAt) || 0;
                return delTs <= 0 || nowLiveMs - delTs >= 30_000;
              })
              .map((d) => d.relPath);
            mergeAndPersistTombstones(fromTunnel.deletedTombstones, liveRelPathsToRevive);
            if (activeWorkRoomId) {
              void cacheWorkRoomPreviewLocally(
                activeWorkRoomId,
                fromTunnel.docs,
                merlinAuth?.email || undefined
              );
            }
          }
        });
      }
    },
    onRemoteMembersUpdated: (incomingMembers) => {
      const sorted = filterOutRecentlyKicked(sortWorkRoomServerMembers(incomingMembers));
      const resolvedScope = resolveCurrentWorkAccountEmail(merlinAuth?.email || undefined);
      const cleanMyEmail = resolvedScope !== 'anonymous' ? resolvedScope : '';
      if (cleanMyEmail && sorted.length > 0) {
        const myRow = sorted.find((m) => m.email.toLowerCase() === cleanMyEmail);
        if (
          !myRow &&
          !isAcceptingInviteRef.current &&
          !inviteMeta.hasWorkInvite &&
          (myRoomRole !== 'host' || hasJoinedInvitedRoom || !isOwnWorkUnlocked)
        ) {
          // 방장이 나를 내보내거나 입장 승인을 거절한 경우 즉시 초대 세션·업무방 화면·S: 마운트·로컬 캐시 일괄 해제!
          performKickedOrRemovedCleanup(
            activeWorkRoomId,
            joinedInvitedRoomTitle || inviteMeta.roomTitle || '우리팀 업무 공유방 (S:)',
            true,
            isMyApprovalPending ? 'rejected' : 'kicked'
          );
          return;
        }
        if (myRow) {
          clearPendingKickedWorkRoomNotice(cleanMyEmail);
          setKickedFromRoomTitle(null);
          const nextRole: 'host' | 'editor' | 'viewer' =
            myRow.role === 'master' ? 'host' : myRow.role;
          setMyRoomRole(nextRole);
          if (nextRole !== 'host') {
            setJoinedInvitedRoom((prev) => {
              const nextJoined: JoinedWorkRoomSummary = {
                roomId: activeWorkRoomId,
                roomTitle: prev?.roomTitle || inviteMeta.roomTitle || '우리팀 업무 공유방 (S:)',
                hostEmail: prev?.hostEmail || '',
                hostNickname: prev?.hostNickname || inviteMeta.hostNickname || '방장',
                isHost: false,
                role: nextRole,
                ownerUnlocked: true,
                seatLimit: prev?.seatLimit || roomSeatLimit || 5,
                lockReason: null,
              };
              if (isSameJoinedWorkRoomSummary(prev, nextJoined)) {
                return prev;
              }
              saveCachedJoinedWorkRoomMeta(nextJoined, cleanMyEmail);
              return nextJoined;
            });
          }
        }
      }
      if (activeWorkRoomId) {
        authoritativeMembersRoomRef.current = activeWorkRoomId;
      }
      setServerMembers((prev) => (areWorkServerMembersEqual(prev, sorted) ? prev : sorted));
      saveCachedServerMembers(activeWorkRoomId, sorted, cleanMyEmail || undefined);
    },
    onRemotePendingUploadStaged: (payload) => {
      const sigReason = String(payload?.reason || 'file_uploaded');
      if (isZCoreConnected && myRoomRole === 'host' && !isJoinedInvitedMember && activeWorkRoomId) {
        if (sigReason !== 'request_fresh_tunnel') {
          void syncRealWorkFiles(true);
        }
        if (sigReason === 'request_fresh_tunnel') {
          void ensureLocalHostOutboundTunnelAndRegister(activeWorkRoomId, {
            masterServerName: masterWorkPcName,
            backupServers,
            verifyAlive: true,
            forceRegister: true,
          }).then((tRes) => {
            if (tRes.tunnelUrl) {
              realtimeRef.current?.broadcastTunnelEndpoint({
                tunnelUrl: tRes.tunnelUrl,
                accessKey: tRes.accessKey,
                masterServerName: masterWorkPcName,
                backupServers,
              });
            }
          });
        }
      } else if (sigReason !== 'request_fresh_tunnel' && activeWorkRoomId) {
        void resolveCleanHostTunnelRefresh(activeWorkRoomId);
      }
    },
  };

  // 방장 ↔ 팀원 실시간 신호·잠금·삭제 Tombstone·터널 주소·팀원 권한 중매 채널 연결 (서버 파일 저장 0 Byte)
  useEffect(() => {
    if (!activeWorkRoomId || !isWorkUnlocked || !hasAuthenticatedHubAccountSession()) {
      return undefined;
    }
    const handle = connectWorkRoomRealtimeChannel({
      roomId: activeWorkRoomId,
      peerId: peerIdRef.current,
      email: merlinAuth?.email || undefined,
      nickname: actorNickname,
      role: myRoomRole,
      getLocalDocs: () => localDocsRef.current,
      getLocalMembers: () => serverMembersRef.current,
      onSubscribed: () => {
        if (pendingMembersBroadcastRef.current && pendingMembersBroadcastRef.current.length > 0) {
          handle.broadcastMembersUpdated(pendingMembersBroadcastRef.current);
          pendingMembersBroadcastRef.current = null;
        }
      },
      onRemoteSnapshot: (incomingDocs) => onWorkRoomEventsRef.current.onRemoteSnapshot(incomingDocs),
      onRemoteFileDeleted: (relPath, deletedAt) =>
        onWorkRoomEventsRef.current.onRemoteFileDeleted(relPath, deletedAt),
      onRemoteLockMap: (locks) => onWorkRoomEventsRef.current.onRemoteLockMap(locks),
      onPresenceMembers: (members) => onWorkRoomEventsRef.current.onPresenceMembers(members),
      onRemoteTunnelEndpoint: (ep) => onWorkRoomEventsRef.current.onRemoteTunnelEndpoint(ep),
      onRemoteMembersUpdated: (incomingMembers) =>
        onWorkRoomEventsRef.current.onRemoteMembersUpdated(incomingMembers),
      onRemotePendingUploadStaged: (payload) =>
        onWorkRoomEventsRef.current.onRemotePendingUploadStaged(payload),
    });
    realtimeRef.current = handle;
    return () => {
      handle.dispose();
      realtimeRef.current = null;
    };
  }, [
    activeWorkRoomId,
    isWorkUnlocked,
    actorNickname,
    myRoomRole,
    merlinAuth?.email,
  ]);

  // 방 전환 시 이전 방 터널 스냅샷 기준 플래그 초기화 + 신규 브라우저 초기 로딩 안전 타임아웃(2.5초)
  useEffect(() => {
    if (!isZCoreConnected || !activeWorkRoomId || !isWorkUnlocked) return undefined;
    const isHostNow = !isJoinedInvitedMember && myRoomRole === 'host';
    const pushLocks = () => {
      void syncPeerWorkLocksToLocalEngine({
        roomId: activeWorkRoomId,
        actorNickname,
        isHost: isHostNow,
        remoteLocks: remoteLocksByRelPath,
      });
    };
    pushLocks();
    const hasActiveRemoteLocks = Object.values(remoteLocksByRelPath).some(Boolean);
    if (!hasActiveRemoteLocks) return undefined;
    const keepAliveTimer = window.setInterval(() => {
      pushLocks();
    }, 8000);
    return () => window.clearInterval(keepAliveTimer);
  }, [
    isZCoreConnected,
    activeWorkRoomId,
    isWorkUnlocked,
    isJoinedInvitedMember,
    myRoomRole,
    actorNickname,
    remoteLocksByRelPath,
  ]);

  useEffect(() => {
    setHasLiveTunnelSnapshot(false);
    setLocalDocsUpdatedAt(0);
    setHasCompletedFirstDocsFetch(false);
    lastPullSyncSigRef.current = '';
    const t = window.setTimeout(() => {
      setHasCompletedFirstDocsFetch(true);
    }, 2500);
    return () => window.clearTimeout(t);
  }, [activeWorkRoomId]);

  const [pullRetryTick, setPullRetryTick] = useState<number>(0);

  // 초대받은 팀원 PC에서 PC 엔진이 켜져 있을 때 방장 연결 정보(터널 URL 등)를 전달합니다.
  // [운전대 1개 단일화 정공법]: 팀원 PC 로컬 S:\의 파일 다운로드·삭제 미러링의 유일한 운전대는
  // Z-코어 자율 미러링(_autonomous_peer_mirror_sync_tick, 방장 PC 1:1 직결) 단 1개로 통일하며,
  // 웹 브라우저는 불완전한 remoteDocs/과거 Tombstone으로 로컬 S:\ 파일을 절대 삭제하지 않습니다(mirrorAuthoritative=false 고정).
  useEffect(() => {
    const mirrorAuthoritative = false;
    if (
      !isJoinedInvitedMember ||
      !isZCoreConnected ||
      !isWorkUnlocked ||
      !hasAuthoritativeRemoteState ||
      inFlightDeletesRef.current.size > 0 ||
      remoteDocs.length === 0
    ) {
      return;
    }

    const pullSig =
      remoteDocs
        .map((d) => `${d.relPath}:${d.byteSize}:${d.fileMtimeIso}:${d.sha256}`)
        .sort()
        .join('|') + '::mirror=0';
    if (pullSig === lastPullSyncSigRef.current) {
      return;
    }
    lastPullSyncSigRef.current = pullSig;

    void pullSyncRemoteWorkFilesToLocalSDrive(remoteDocs, {
      roomId: activeWorkRoomId,
      inviteToken: inviteMeta.inviteToken,
      deletedTombstones: {},
      mirrorAuthoritative,
    }).then((pulled) => {
      if (!pulled.ok) {
        lastPullSyncSigRef.current = '';
        if (activeWorkRoomId) {
          void notifyWorkRoomSyncSignal(activeWorkRoomId, 'request_fresh_tunnel');
        }
        window.setTimeout(() => {
          setPullRetryTick((t) => t + 1);
        }, 2500);
        return;
      }
      if (pulled.syncedCount > 0 || pulled.removedCount > 0) {
        if (pulled.syncedCount > 0) {
          setLastSyncedToLocalCount(pulled.syncedCount);
          showToast(
            `공유 업무 문서 ${pulled.syncedCount}건이 내 컴퓨터 [S:\\ 드라이브]로 자동 동기화되었습니다!`
          );
        }
        // 새로 동기화·정리된 파일을 즉시 반영하기 위해 knownSig 캐시를 초기화하고 1회 갱신
        lastWorkFilesSigRef.current = '';
        void syncRealWorkFiles(false);
      }
    });
  }, [
    isZCoreConnected,
    isWorkUnlocked,
    hasAuthoritativeRemoteState,
    isJoinedInvitedMember,
    hasLiveTunnelSnapshot,
    remoteDocs,
    deletedTombstones,
    activeWorkRoomId,
    inviteMeta.inviteToken,
    pullRetryTick,
    showToast,
    syncRealWorkFiles,
  ]);

  // 예비 서버(1·2호)로 지정된 타 사내 PC에서 방장 PC 직통 터널로부터 단방향 자동 백업 미러링 + 5버전 타임머신 보관 + <10GB 용량 보고
  useEffect(() => {
    const myEmailLow = (merlinAuth?.email || '').trim().toLowerCase();
    const myBackupSlot = myEmailLow
      ? backupServers.find((b) => (b.memberEmail || '').trim().toLowerCase() === myEmailLow)
      : undefined;
    const ep = getActiveHostTunnelSession();
    if (
      !isZCoreConnected ||
      !isWorkUnlocked ||
      !activeWorkRoomId ||
      !myBackupSlot ||
      !ep?.tunnelUrl ||
      remoteDocs.length === 0
    ) {
      return;
    }
    const mirrorSig = `${ep.tunnelUrl}::${remoteDocs
      .map((d) => `${d.relPath}:${d.byteSize}:${d.fileMtimeIso}`)
      .sort()
      .join('|')}`;
    if (mirrorSig === lastBackupMirrorSigRef.current) return;
    lastBackupMirrorSigRef.current = mirrorSig;

    void manageWorkBackupServersNative({
      subAction: 'mirror-from-tunnel',
      tunnelUrl: ep.tunnelUrl,
      accessKey: ep.accessKey,
      localBackupServerDir: localBackupDir || undefined,
    }).then((mRes) => {
      if (!mRes.ok) {
        lastBackupMirrorSigRef.current = '';
        return;
      }
      if (mRes.lastBackupSyncedAt) setLastBackupSyncedAt(mRes.lastBackupSyncedAt);
      if (typeof mRes.lastBackupSyncedCount === 'number') {
        setLastBackupSyncedCount(mRes.lastBackupSyncedCount);
      }
      if (Array.isArray(mRes.versions)) setBackupVersions(mRes.versions);
      if (mRes.warningLowDisk && mRes.warningDiskMsg) {
        setBackupLowDiskMsg(mRes.warningDiskMsg);
      } else {
        setBackupLowDiskMsg('');
      }
      void reportBackupNodeMirrorStatusOnServer({
        roomId: activeWorkRoomId,
        freeGb: mRes.primaryFreeGb,
        lowSpace: Boolean(mRes.warningLowDisk),
        mirroredCount: mRes.lastBackupSyncedCount ?? remoteDocs.length,
        lastMirroredAt: mRes.lastBackupSyncedAt,
      }).then((rep) => {
        if (rep.ok && rep.backupServers) {
          setBackupServers(rep.backupServers);
        }
      });
    });
  }, [
    isZCoreConnected,
    isWorkUnlocked,
    activeWorkRoomId,
    merlinAuth?.email,
    backupServers,
    remoteDocs,
    localBackupDir,
  ]);

  // 로컬 S:\ 파일 + 방장 PC 터널 파일 통합 및 삭제 Tombstone · 실시간 잠금 상태 병합
  const docs = useMemo<WorkLoungeDocDto[]>(() => {
    if (!isWorkUnlocked && !hasOwnExpiredHostVault) {
      return [];
    }
    const liveRemoteRelSet =
      isJoinedInvitedMember &&
      hasLiveTunnelSnapshot &&
      (!isZCoreConnected || remoteDocsUpdatedAt > localDocsUpdatedAt)
        ? new Set(remoteDocs.map((r) => r.relPath.toLowerCase()))
        : null;
    const byRel = new Map<string, WorkLoungeDocDto>();
    const nowDocsMs = Date.now();
    for (const rd of remoteDocs) {
      if (inFlightDeletesRef.current.has(rd.relPath)) continue;
      const tomb = lookupWorkTombstone(deletedTombstones, rd.relPath);
      if (tomb?.deletedAt) {
        const delTs = Date.parse(tomb.deletedAt) || 0;
        const rTs = Date.parse(rd.fileMtimeIso) || 0;
        // 30초 이내 방금 삭제된 전파 중인 파일만 숨기고, 방장 폴더(MYBOX 등)에 실존하는 기존 파일은 낡은 삭제기록으로 가리지 않음
        if (delTs > 0 && nowDocsMs - delTs < 30_000 && rTs <= delTs + 5000) continue;
      }
      byRel.set(rd.relPath, {
        ...rd,
        lockedBy: sanitizeWorkLockOwner(rd.lockedBy, rd.author || '팀원'),
      });
    }
    const amAuthoritativeHost = !isJoinedInvitedMember && myRoomRole === 'host';
    for (const ld of localDocs) {
      if (inFlightDeletesRef.current.has(ld.relPath)) continue;
      if (liveRemoteRelSet && !liveRemoteRelSet.has(ld.relPath.toLowerCase())) continue;
      if (!amAuthoritativeHost) {
        const tomb = lookupWorkTombstone(deletedTombstones, ld.relPath);
        if (tomb?.deletedAt) {
          const delTs = Date.parse(tomb.deletedAt) || 0;
          const locTs = Date.parse(ld.fileMtimeIso) || 0;
          if (delTs > 0 && nowDocsMs - delTs < 30_000 && locTs <= delTs + 5000) continue;
        }
      }
      const prev = byRel.get(ld.relPath);
      const localOwner = sanitizeWorkLockOwner(ld.lockedBy, ld.author || actorNickname);
      const peerOwner = sanitizeWorkLockOwner(remoteLocksByRelPath[ld.relPath], '팀원');
      byRel.set(ld.relPath, {
        ...ld,
        fullTextPreview:
          ld.fullTextPreview && ld.fullTextPreview.length >= (prev?.fullTextPreview?.length || 0)
            ? ld.fullTextPreview
            : prev?.fullTextPreview || ld.fullTextPreview,
        tableHeaders:
          ld.tableHeaders && ld.tableHeaders.length > 0 ? ld.tableHeaders : prev?.tableHeaders || [],
        tableRows: ld.tableRows && ld.tableRows.length > 0 ? ld.tableRows : prev?.tableRows || [],
        author: ld.author || prev?.author || actorNickname,
        lockedBy: localOwner || peerOwner || null,
      });
    }
    return Array.from(byRel.values()).map((d) => ({
      ...d,
      lockedBy: sanitizeWorkLockOwner(
        d.lockedBy || remoteLocksByRelPath[d.relPath],
        d.author || '팀원'
      ),
    }));
  }, [
    isWorkUnlocked,
    hasOwnExpiredHostVault,
    isJoinedInvitedMember,
    myRoomRole,
    isZCoreConnected,
    hasLiveTunnelSnapshot,
    localDocsUpdatedAt,
    remoteDocsUpdatedAt,
    localDocs,
    remoteDocs,
    deletedTombstones,
    remoteLocksByRelPath,
    actorNickname,
  ]);

  const isUsingCustomOrMirrorFolder = useMemo(() => {
    if (isJoinedInvitedMember || !isZCoreConnected) return true;
    const norm = (driveTargetPath || '').replace(/\//g, '\\').trim();
    if (!norm) return false;
    return !norm.includes('업무공유폴더_S');
  }, [driveTargetPath, isJoinedInvitedMember, isZCoreConnected]);

  const dynamicWorkFolders = useMemo<WorkFolderFilterItem[]>(() => {
    const bucketMap = new Map<string, WorkFolderFilterItem>();
    let rootCount = 0;
    for (const d of docs) {
      const b = resolveWorkDocFolderBucket(d);
      if (b.id === 'root') {
        rootCount += 1;
        continue;
      }
      const existing = bucketMap.get(b.id);
      if (existing) {
        existing.count += 1;
      } else {
        bucketMap.set(b.id, { id: b.id, name: b.name, count: 1, path: b.path });
      }
    }

    const out: WorkFolderFilterItem[] = [
      { id: 'all', name: '전체 폴더', count: docs.length, path: 'S:\\' },
    ];

    if (rootCount > 0 || !isUsingCustomOrMirrorFolder) {
      if (!isMobileOrStore || rootCount > 0) {
        out.push({ id: 'root', name: 'S:\\ 최상단', count: rootCount, path: 'S:\\' });
      }
    }

    if (!isUsingCustomOrMirrorFolder) {
      // 기본 내장 폴더(업무공유폴더_S)일 때만 기본 4대 서브폴더를 노출 (모바일은 파일 있는 폴더만 노출)
      for (const sf of DEFAULT_WORK_SUBFOLDERS) {
        const cnt = bucketMap.get(sf.id)?.count ?? 0;
        bucketMap.delete(sf.id);
        if (isMobileOrStore && cnt === 0) continue;
        out.push({ id: sf.id, name: sf.name, count: cnt, path: sf.path });
      }
    } else {
      // 사용자 지정 폴더([업무 폴더 변경]) 또는 팀원 동기화 뷰일 때는 실제 존재하는 폴더만 순서대로 노출
      for (const sf of DEFAULT_WORK_SUBFOLDERS) {
        const hit = bucketMap.get(sf.id);
        if (hit && hit.count > 0) {
          out.push(hit);
          bucketMap.delete(sf.id);
        }
      }
    }

    const customDirs = Array.from(bucketMap.values())
      .filter((item) => item.count > 0)
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    out.push(...customDirs);
    return out;
  }, [docs, isMobileOrStore, isUsingCustomOrMirrorFolder]);

  // 업무 폴더 변경 등으로 선택되어 있던 하위 폴더가 사라진 경우 즉시 '전체 폴더'로 자동 복귀
  useEffect(() => {
    if (
      selectedFolderId !== 'all' &&
      !dynamicWorkFolders.some((f) => f.id === selectedFolderId)
    ) {
      setSelectedFolderId('all');
      setViewMode('semantic');
    }
  }, [dynamicWorkFolders, selectedFolderId]);

  // 실제 문서 목록에서 빠른 검색 키워드 동적 추출 (가짜 하드코딩 키워드 0건)
  const dynamicQuickQueries = useMemo<string[]>(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const d of docs) {
      const base = d.fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const token = base.split(/\s+/).find((w) => w.length >= 2 && !/^\d+$/.test(w));
      if (token && !seen.has(token.toLowerCase())) {
        seen.add(token.toLowerCase());
        out.push(token);
      }
      if (out.length >= 5) break;
    }
    return out;
  }, [docs]);

  // 방/계정 전환 시 해당 방의 캐시된 등록 팀원 목록 즉시 복원 (단, 이미 서버 정본을 수신한 방은 구 로컬 캐시로 덮어쓰기 금지!)
  useEffect(() => {
    const resolvedScope = resolveCurrentWorkAccountEmail(merlinAuth?.email || undefined);
    if (!activeWorkRoomId || resolvedScope === 'anonymous') {
      setServerMembers([]);
      return;
    }
    if (authoritativeMembersRoomRef.current === activeWorkRoomId) {
      return;
    }
    const cached = readCachedServerMembers(activeWorkRoomId, resolvedScope);
    if (cached.length > 0) {
      setServerMembers(cached);
    }
  }, [activeWorkRoomId, merlinAuth?.email, readCachedServerMembers]);

  // 권한 변경·팀원 내보내기 직후에도 즉시 캐시 동기화 (변경 직후 F5 시에도 최신 권한 유지)
  useEffect(() => {
    const resolvedScope = resolveCurrentWorkAccountEmail(merlinAuth?.email || undefined);
    if (!activeWorkRoomId || resolvedScope === 'anonymous' || serverMembers.length === 0) return;
    saveCachedServerMembers(activeWorkRoomId, serverMembers, resolvedScope);
  }, [activeWorkRoomId, merlinAuth?.email, serverMembers, saveCachedServerMembers]);

  const teamMembers = useMemo(() => {
    // 오직 서버 DB(ghosti_lounge_members) 정식 로그인 등록 멤버만 팀원으로 표시 (비로그인 게스트 presencePeers 팀원 혼입 0%)
    // 1순위 방장(master) ➔ 2순위 합류 시각 오름차순 ➔ 3순위 이메일 사전순 고정 정렬로 F5·권한 변경 시 카드 순서 불변 보장
    const validServerMembers = sortWorkRoomServerMembers(serverMembers);
    if (validServerMembers.length > 0) {
      const resolvedScope = resolveCurrentWorkAccountEmail(merlinAuth?.email || undefined);
      const cleanMyEmail = resolvedScope !== 'anonymous' ? resolvedScope : '';
      const nickCountMap = new Map<string, number>();
      for (const m of validServerMembers) {
        const isMeRow = Boolean(cleanMyEmail && m.email.toLowerCase() === cleanMyEmail);
        const serverComposed =
          m.realName && m.jobTitle ? `${m.realName.trim()} ${m.jobTitle.trim()}` : '';
        const effNick = (
          serverComposed ||
          m.nickname ||
          (isMeRow && actorNickname ? actorNickname : '')
        )
          .trim()
          .toLowerCase();
        nickCountMap.set(effNick, (nickCountMap.get(effNick) || 0) + 1);
      }
      return validServerMembers.map((m) => {
        const isHost = m.role === 'master';
        const isMe = Boolean(cleanMyEmail && m.email.toLowerCase() === cleanMyEmail);
        const serverComposed =
          m.realName && m.jobTitle ? `${m.realName.trim()} ${m.jobTitle.trim()}` : '';
        const baseNick =
          serverComposed ||
          (!isGenericWorkPlaceholderNickname(m.nickname) ? m.nickname : '') ||
          (isMe && actorNickname ? actorNickname : m.nickname);
        const isDuplicateNick = (nickCountMap.get(baseNick.trim().toLowerCase()) || 0) > 1;
        const emailPrefix = m.email.split('@')[0] || m.email;
        const disambiguatedNick =
          isDuplicateNick && baseNick.toLowerCase() !== emailPrefix.toLowerCase()
            ? `${baseNick} (${emailPrefix})`
            : baseNick;
        const isOnline = presencePeers.some((p) =>
          p.email
            ? p.email.toLowerCase() === m.email.toLowerCase()
            : p.nickname.toLowerCase() === m.nickname.toLowerCase()
        );
        return {
          id: m.email,
          email: m.email,
          name: isMe ? `${disambiguatedNick} (나)` : disambiguatedNick,
          realName: m.realName,
          jobTitle: m.jobTitle,
          approvalStatus: isHost ? ('approved' as const) : (m.approvalStatus || 'approved'),
          dept: isHost
            ? '방장 PC (S: 서버 관리자)'
            : m.approvalStatus === 'pending'
            ? '방장 승인 대기 중'
            : isOnline
            ? 'S:\\ 실시간 직결 중'
            : '등록된 팀원',
          role: isHost ? ('host' as const) : m.role,
          sDriveConnected: isHost ? isZCoreConnected : isOnline,
          statusText: isHost
            ? isZCoreConnected
              ? 'S:\\ 방장 PC 직통 터널 가동 중 (방장 1인 결제)'
              : 'PC 엔진 연결 시 S:\\ 드라이브가 자동 마운트됩니다'
            : m.role === 'viewer'
            ? 'S:\\ 읽기·다운로드 전용 (초대 팀원 추가 비용 없음)'
            : 'S:\\ 편집·업로드 허용 (초대 팀원 추가 비용 없음)',
        };
      });
    }
    if (!isWorkUnlocked && !hasOwnExpiredHostVault) {
      return [];
    }
    const hostDisplayName = isJoinedInvitedMember
      ? `${joinedInvitedRoom?.hostNickname || inviteMeta.hostNickname || '방장'} (방장)`
      : `${actorNickname} (방장)`;
    const baseHost = {
      id: merlinAuth?.email || 'm-self',
      email: merlinAuth?.email || '',
      name: hostDisplayName,
      dept: '방장 PC (S: 서버 관리자)',
      role: 'host' as const,
      sDriveConnected: isJoinedInvitedMember ? true : isZCoreConnected,
      statusText:
        !isJoinedInvitedMember && !isZCoreConnected
          ? 'PC 엔진 연결 시 S:\\ 드라이브가 자동 마운트됩니다'
          : 'S:\\ 방장 PC 직통 연결됨 (방장 1인 결제 · 전체 관리)',
    };
    return [baseHost];
  }, [
    serverMembers,
    presencePeers,
    merlinAuth?.email,
    isWorkUnlocked,
    activeWorkRoomId,
    isJoinedInvitedMember,
    joinedInvitedRoom?.hostNickname,
    inviteMeta.hostNickname,
    actorNickname,
    isZCoreConnected,
  ]);

  const workPlan = (deviceEntitlement?.workPaidActive
    ? deviceEntitlement.workPlanId
    : subscribedLounges.work) as keyof typeof PLAN_BADGE_LABELS | undefined;

  // 업무 공유에서는 얼굴 인식키(얼굴 클러스터링·인물 별명)이 발동하지 않으며 검색 대상에서도 제외됨
  const passportPersonTokens = useMemo(() => {
    const s = new Set<string>();
    for (const fc of faceClusters) {
      if (fc.registeredName?.trim()) s.add(fc.registeredName.trim().toLowerCase());
      for (const pv of Object.values(fc.roomPersonas ?? {})) {
        const clean = (pv || '').trim();
        if (clean) {
          s.add(clean.toLowerCase());
          const short = clean.replace(/\([^)]*\)/g, '').trim();
          if (short.length >= 2) s.add(short.toLowerCase());
        }
      }
    }
    return s;
  }, [faceClusters]);

  const filteredDocs = useMemo(() => {
    return docs.filter((doc) => {
      const docBucketId = resolveWorkDocFolderBucket(doc).id;
      const folderMatch =
        viewMode === 'semantic' && selectedFolderId === 'all'
          ? true
          : selectedFolderId === 'all' || docBucketId === selectedFolderId;
      if (!folderMatch) return false;
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      const rawTokens = q.split(/\s+/).filter(Boolean);
      const nonPassportTokens = rawTokens.filter((tk) => !passportPersonTokens.has(tk));
      if (nonPassportTokens.length === 0) return false;
      const combinedText = [
        doc.fileName,
        doc.summaryTitle,
        doc.matchedSnippet,
        doc.fullTextPreview,
        ...doc.tableHeaders,
        ...doc.tableRows.flat(),
      ]
        .join(' ')
        .toLowerCase();
      return nonPassportTokens.every((token) => combinedText.includes(token));
    });
  }, [docs, viewMode, selectedFolderId, searchQuery, passportPersonTokens]);

  const selectedDoc =
    filteredDocs.find((d) => d.id === selectedDocId) || filteredDocs[0] || docs[0];

  const prefetchedInviteRef = useRef<{
    accountEmail: string;
    roomId: string;
    inviteUrl: string;
    seatLimit?: number;
  } | null>(null);

  // 방장 진입·팀 전환 시 현재 활성 팀(activeWorkRoomId)의 초대 링크를 백그라운드에서 미리 준비해 클릭 즉시 0ms 복사 보장
  useEffect(() => {
    if (!isWorkUnlocked || isJoinedInvitedMember || !hasAuthenticatedHubAccountSession()) {
      return;
    }
    const cleanEmail = (merlinAuth?.email || '').trim().toLowerCase();
    // 활성 팀이 바뀌면 이전 팀의 프리페치 초대 링크를 즉시 무효화해 다른 팀 링크가 복사되는 사고 원천 차단
    if (
      prefetchedInviteRef.current &&
      activeWorkRoomId &&
      prefetchedInviteRef.current.roomId !== activeWorkRoomId
    ) {
      prefetchedInviteRef.current = null;
    }
    let cancelled = false;
    void ensureMyWorkRoomAndInvite({
      roomId: activeWorkRoomId || undefined,
      roomTitle: (roomTitleDraft.trim() || hostRoomTitle.trim() || '우리팀 업무 공유방 (S:)'),
      hostNickname: actorNickname,
      accountEmail: merlinAuth?.email || undefined,
    }).then((ensured) => {
      if (cancelled || !ensured.ok || !ensured.inviteUrl || !ensured.roomId) return;
      prefetchedInviteRef.current = {
        accountEmail: cleanEmail,
        roomId: ensured.roomId,
        inviteUrl: ensured.inviteUrl,
        seatLimit: ensured.seatLimit,
      };
    });
    return () => {
      cancelled = true;
    };
  }, [actorNickname, activeWorkRoomId, hostRoomTitle, isJoinedInvitedMember, isWorkUnlocked, merlinAuth?.email, serverMembers.length]);

  // 팀원 [내보내기]로 서버 초대 토큰이 회전된 즉시 프리페치 캐시를 폐기하고 새 토큰 링크로 재준비
  const handleInviteTokenRotated = useCallback(
    (_newToken?: string) => {
      prefetchedInviteRef.current = null;
      if (!isWorkUnlocked || isJoinedInvitedMember || !hasAuthenticatedHubAccountSession()) {
        return;
      }
      const cleanEmail = (merlinAuth?.email || '').trim().toLowerCase();
      void ensureMyWorkRoomAndInvite({
        roomId: activeWorkRoomId || undefined,
        roomTitle: (roomTitleDraft.trim() || hostRoomTitle.trim() || '우리팀 업무 공유방 (S:)'),
        hostNickname: actorNickname,
        accountEmail: merlinAuth?.email || undefined,
      }).then((ensured) => {
        if (!ensured.ok || !ensured.inviteUrl || !ensured.roomId) return;
        prefetchedInviteRef.current = {
          accountEmail: cleanEmail,
          roomId: ensured.roomId,
          inviteUrl: ensured.inviteUrl,
          seatLimit: ensured.seatLimit,
        };
      });
    },
    [actorNickname, activeWorkRoomId, hostRoomTitle, isJoinedInvitedMember, isWorkUnlocked, merlinAuth?.email, roomTitleDraft]
  );

  const copyTextReliably = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      /* fallback to execCommand below */
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const handleCopyWorkInviteLink = async () => {
    if (!hasAuthenticatedHubAccountSession()) {
      showToast('팀원 초대 링크를 발급하려면 먼저 이메일 로그인을 완료해 주세요!');
      openLoginModal();
      return;
    }
    if (!isWorkUnlocked) {
      showToast('30일 무료체험 시작 또는 이용권 구독 후 팀원 초대 링크를 발급할 수 있습니다.');
      activatePricingPlan('work_soho_9900');
      return;
    }

    // 방장이 새 초대 링크를 복사하는 시점에 직전 [내보내기] 임시 필터를 해제해 즉시 재초대·재합류한 팀원이 바로 보이도록 보장
    recentlyKickedEmailsRef.current.clear();

    const cleanEmail = (merlinAuth?.email || '').trim().toLowerCase();
    const prefetched =
      prefetchedInviteRef.current &&
      prefetchedInviteRef.current.accountEmail === cleanEmail &&
      prefetchedInviteRef.current.inviteUrl &&
      (!activeWorkRoomId || prefetchedInviteRef.current.roomId === activeWorkRoomId)
        ? prefetchedInviteRef.current
        : null;
    const instantUrl = prefetched?.inviteUrl || '';
    const instantRoomId = prefetched?.roomId || '';
    const instantSeatLimit = prefetched?.seatLimit || roomSeatLimit;

    // 1순위 (99%): 사전 준비된 링크가 있으면 await 0ms로 클릭 즉시 복사 (2초 텀 제거 + User Gesture 100% 유지)
    if (instantUrl && instantRoomId) {
      const copied = await copyTextReliably(instantUrl);
      if (copied) {
        setInviteCopied(true);
        window.setTimeout(() => setInviteCopied(false), 2800);
        showToast(
          `업무 공유방(S:) 초대 링크가 복사되었습니다! (정원 ${instantSeatLimit}인 · 발급 후 14일간 유효 · 초대 팀원은 추가 비용 없이 공용 드라이브를 함께 사용합니다)`
        );
      } else {
        showToast('브라우저 클립보드 권한이 차단되었습니다. 잠시 후 다시 한 번 눌러 주세요.');
      }
      // 백그라운드에서 최신 초대 메타·스냅샷 정합화 (UI 차단 0ms)
      void ensureMyWorkRoomAndInvite({
        roomId: activeWorkRoomId || undefined,
        roomTitle: (roomTitleDraft.trim() || hostRoomTitle.trim() || '우리팀 업무 공유방 (S:)'),
        hostNickname: actorNickname,
        accountEmail: merlinAuth?.email || undefined,
      }).then((ensured) => {
        if (!ensured.ok || !ensured.inviteUrl || !ensured.roomId) return;
        prefetchedInviteRef.current = {
          accountEmail: cleanEmail,
          roomId: ensured.roomId,
          inviteUrl: ensured.inviteUrl,
          seatLimit: ensured.seatLimit,
        };
        setActiveWorkRoomId(ensured.roomId);
        if (ensured.seatLimit) setRoomSeatLimit(ensured.seatLimit);
        if (localDocsRef.current.length > 0) {
          realtimeRef.current?.broadcastSnapshot(localDocsRef.current);
          void cacheWorkRoomPreviewLocally(
            ensured.roomId,
            localDocsRef.current,
            merlinAuth?.email || undefined
          );
          void upsertWorkFilesToSupabase({
            roomId: ensured.roomId,
            docs: localDocsRef.current,
            actorNickname,
          });
        }
      });
      return;
    }

    // 2순위 (첫 진입 직후 프리페치 완료 전 클릭):
    // 클릭 동기 시점에 ClipboardItem(Promise<Blob>)로 클립보드 쓰기를 즉시 예약하여 1~2초 뒤 응답이 와도 User Gesture 만료 없이 100% 복사!
    const ensurePromise = ensureMyWorkRoomAndInvite({
      roomId: activeWorkRoomId || undefined,
      roomTitle: (roomTitleDraft.trim() || hostRoomTitle.trim() || '우리팀 업무 공유방 (S:)'),
      hostNickname: actorNickname,
      accountEmail: merlinAuth?.email || undefined,
    });

    let copiedViaItem = false;
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      try {
        const blobPromise = ensurePromise.then((res) => {
          if (!res.ok || !res.inviteUrl) {
            throw new Error(res.message || 'INVITE_FETCH_FAILED');
          }
          return new Blob([res.inviteUrl], { type: 'text/plain' });
        });
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blobPromise })]);
        copiedViaItem = true;
      } catch {
        copiedViaItem = false;
      }
    }

    const ensured = await ensurePromise;
    if (!ensured.ok || !ensured.inviteUrl || !ensured.roomId) {
      showToast(ensured.message || '업무방 초대 링크 발급 중 오류가 발생했습니다.');
      return;
    }
    prefetchedInviteRef.current = {
      accountEmail: cleanEmail,
      roomId: ensured.roomId,
      inviteUrl: ensured.inviteUrl,
      seatLimit: ensured.seatLimit,
    };
    setActiveWorkRoomId(ensured.roomId);
    if (ensured.seatLimit) setRoomSeatLimit(ensured.seatLimit);
    if (localDocsRef.current.length > 0) {
      realtimeRef.current?.broadcastSnapshot(localDocsRef.current);
      void cacheWorkRoomPreviewLocally(
        ensured.roomId,
        localDocsRef.current,
        merlinAuth?.email || undefined
      );
      void upsertWorkFilesToSupabase({
        roomId: ensured.roomId,
        docs: localDocsRef.current,
        actorNickname,
      });
    }
    const copied = copiedViaItem || (await copyTextReliably(ensured.inviteUrl));
    if (copied) {
      setInviteCopied(true);
      window.setTimeout(() => setInviteCopied(false), 2800);
      showToast(
        `업무 공유방(S:) 초대 링크가 복사되었습니다! (정원 ${ensured.seatLimit || roomSeatLimit}인 · 발급 후 14일간 유효 · 초대 팀원은 추가 비용 없이 공용 드라이브를 함께 사용합니다)`
      );
    } else {
      showToast('초대 링크가 준비되었습니다! [팀원 초대 링크 복사] 버튼을 한 번 더 눌러 주세요.');
    }
  };

  const handleOpenGhostSearchWindow = async () => {
    if (!isZCoreConnected) {
      showToast('PC 엔진을 연결하면 S: 드라이브 문서 본문을 열지 않고 귀신검색창에서 바로 찾을 수 있습니다.');
      openZCoreConnectModal();
      return;
    }
    const opened = await openGhostSearchForWorkSDrive(searchQuery);
    if (opened) {
      showToast('S: 드라이브 문서·사진 본문이 직결된 [귀신검색창]을 화면 맨 앞에 띄웠습니다!');
    }
  };

  const handleOpenSDriveExplorer = async () => {
    if (!isWorkUnlocked) {
      showToast('업무 공유 이용 기간이 종료되어 S: 드라이브가 해제되었습니다. 구독 후 다시 연결할 수 있습니다.');
      activatePricingPlan('work_soho_9900');
      return;
    }
    if (!isZCoreConnected) {
      openZCoreConnectModal();
      return;
    }
    await syncEntitlementToLocalPcEngine(
      deviceEntitlement || null,
      merlinAuth?.email || undefined,
      {
        unlocked: true,
        roomId: activeWorkRoomId || undefined,
        isHost: !isJoinedInvitedMember && myRoomRole === 'host',
        planId: isJoinedInvitedMember
          ? 'work_invited_member'
          : deviceEntitlement?.workPlanId || (isWorkTrialActive ? 'work_trial_30d' : ''),
        force: true,
      }
    );
    const res = await mountWorkSDriveNative({ action: 'mount', openExplorer: true });
    if (res.ok) {
      setSDriveMounted(Boolean(res.mounted));
      if (res.targetDir) setDriveTargetPath(res.targetDir);
      showToast('윈도우 탐색기 [업무 드라이브 (S:\\)] 폴더를 열었습니다!');
    } else if (res.message) {
      showToast(res.message);
    }
  };

  const applyFolderSwitchResult = async (res: {
    ok: boolean;
    cancelled?: boolean;
    mounted?: boolean;
    targetDir?: string;
    message?: string;
  }) => {
    if (res.cancelled) return;
    if (!res.ok) {
      showToast(res.message || '업무 폴더를 변경하지 못했습니다. 하위 폴더 경로인지 확인해 주세요.');
      return;
    }
    setSDriveMounted(Boolean(res.mounted));
    if (res.targetDir) setDriveTargetPath(res.targetDir);
    setSelectedFolderId('all');
    setViewMode('semantic');
    lastWorkFilesSigRef.current = '';
    localDocsRef.current = [];
    setLocalDocs([]);
    setRemoteDocs([]);
    if (activeWorkRoomId) {
      void cacheWorkRoomPreviewLocally(activeWorkRoomId, [], merlinAuth?.email || undefined);
      realtimeRef.current?.broadcastSnapshot([]);
      void upsertWorkFilesToSupabase({
        roomId: activeWorkRoomId,
        docs: [],
        actorNickname,
      });
    }
    await syncRealWorkFiles(true);
    window.setTimeout(() => {
      if (!unmountedRef.current) {
        void syncRealWorkFiles(true);
      }
    }, 1200);
    showToast(`✓ S: 업무 폴더가 [${res.targetDir || '지정 폴더'}]로 연결되어 파일 인덱싱을 시작했습니다!`);
  };

  const handlePickCustomWorkFolder = async () => {
    if (!isZCoreConnected) {
      openZCoreConnectModal();
      return;
    }
    showToast('화면 맨 앞에 열린 윈도우 폴더 선택창에서 연결할 폴더(예: 네이버 MYBOX · 구글 드라이브 하위 폴더)를 선택해 주세요...');
    const res = await mountWorkSDriveNative({
      action: 'pick_folder',
      openExplorer: true,
      accountEmail: merlinAuth?.email || undefined,
    });
    await applyFolderSwitchResult(res);
  };

  const handleMigrateGoogleDriveToLocalFolder = async () => {
    if (!isZCoreConnected) {
      openZCoreConnectModal();
      return;
    }
    showToast(
      '파일을 통째 복사해 옮길 내 PC 로컬 폴더(예: D:\\업무공유_로컬)를 선택해 주세요. 구글 시트(.gsheet)·문서(.gdoc)까지 자동으로 함께 복사됩니다!'
    );
    const res = await mountWorkSDriveNative({
      action: 'migrate_to_local',
      openExplorer: true,
      accountEmail: merlinAuth?.email || undefined,
    });
    if (res.ok && res.copiedRelPaths && res.copiedRelPaths.length > 0) {
      mergeAndPersistTombstones({}, res.copiedRelPaths);
    }
    await applyFolderSwitchResult(res);
    if (res.ok && res.message) {
      showToast(res.message);
    }
  };

  const handleImportFromGoogleDriveFolder = async () => {
    if (!isZCoreConnected) {
      openZCoreConnectModal();
      return;
    }
    showToast(
      '열린 창에서 구글 드라이브 폴더로 들어가 .gsheet·.gdoc 파일을 눈으로 확인한 뒤 바로 [파일·시트 가져오기]를 누르거나 원하는 파일을 선택해 주세요!'
    );
    const res = await mountWorkSDriveNative({
      action: 'import_from_cloud',
      openExplorer: true,
      accountEmail: merlinAuth?.email || undefined,
    });
    if (res.cancelled) return;
    if (!res.ok) {
      showToast(res.message || '구글 드라이브 파일을 가져오지 못했습니다.');
      return;
    }
    if (res.copiedRelPaths && res.copiedRelPaths.length > 0) {
      mergeAndPersistTombstones({}, res.copiedRelPaths);
    }
    lastWorkFilesSigRef.current = '';
    await syncRealWorkFiles(true);
    window.setTimeout(() => {
      if (!unmountedRef.current) void syncRealWorkFiles(true);
    }, 1000);
    showToast(res.message || '✓ 구글 드라이브 파일과 시트 바로가기를 현재 로컬 폴더로 가져왔습니다!');
  };

  const handleApplyCustomWorkFolderPath = async (rawPath: string) => {
    const clean = rawPath.trim();
    if (!clean) return;
    if (!isZCoreConnected) {
      openZCoreConnectModal();
      return;
    }
    const res = await mountWorkSDriveNative({
      action: 'mount',
      targetDir: clean,
      openExplorer: true,
      accountEmail: merlinAuth?.email || undefined,
    });
    await applyFolderSwitchResult(res);
  };

  const handleResetDefaultWorkFolder = async () => {
    if (!isZCoreConnected) {
      openZCoreConnectModal();
      return;
    }
    const res = await mountWorkSDriveNative({
      action: 'reset_default',
      openExplorer: false,
      accountEmail: merlinAuth?.email || undefined,
    });
    await applyFolderSwitchResult(res);
  };

  const handleUploadFiles = async (fileList: FileList | File[] | null) => {
    const files = fileList ? (Array.isArray(fileList) ? fileList : Array.from(fileList)) : [];
    if (files.length === 0) return;
    if (!isWorkUnlocked) {
      showToast('30일 무료체험 시작 또는 이용권 구독 후 업무 파일을 추가할 수 있습니다.');
      activatePricingPlan('work_soho_9900');
      return;
    }
    if (myRoomRole === 'viewer') {
      showToast('읽기 전용 팀원은 파일을 추가할 수 없습니다. 방장님께 편집 권한을 요청해 주세요.');
      return;
    }
    const effectiveRoomIdForUpload =
      activeWorkRoomId ||
      (isJoinedInvitedMember
        ? readCachedJoinedWorkRoomMeta(merlinAuth?.email || undefined)?.roomId
        : readCachedMyWorkRoomMeta(merlinAuth?.email || undefined)?.roomId) ||
      readCachedJoinedWorkRoomMeta(merlinAuth?.email || undefined)?.roomId ||
      inviteMeta.roomId ||
      '';
    const hasTunnelOrRoom =
      Boolean(getActiveHostTunnelSession()?.tunnelUrl) || Boolean(effectiveRoomIdForUpload);
    const isDesktopLocalDev =
      !isMobileOrStore &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
      Boolean(window.location.port);
    if (!isZCoreConnected && !hasTunnelOrRoom && !isDesktopLocalDev) {
      showToast('업무 파일을 S:\\ 드라이브에 넣으려면 내 컴퓨터 연결(PC 엔진) 또는 방장 PC 직통 연결이 필요합니다!');
      if (!isMobileOrStore) openZCoreConnectModal();
      return;
    }
    setUploadingFiles(true);
    setUploadProgressPct(0);
    if (!isZCoreConnected && files.length > 0) {
      showToast(
        `⏳ '${files[0].name}'${
          files.length > 1 ? ` 외 ${files.length - 1}건` : ''
        } 파일을 방장 PC S:\\ 공유 폴더로 전송 중입니다...`
      );
    }
    let okCount = 0;
    let lastError = '';
    const uploadedRelPaths: string[] = [];
    const stagedDocs: WorkLoungeDocDto[] = [];
    const amHost = !isJoinedInvitedMember && myRoomRole === 'host';
    try {
      for (const file of files) {
        const uploaded = await uploadWorkFileToNativeSDrive({
          file,
          folderId: selectedFolderId,
          author: actorNickname,
          roomId: effectiveRoomIdForUpload,
          isHost: amHost,
          onProgress: (pct) => setUploadProgressPct(pct),
        });
        if (uploaded.ok) {
          okCount += 1;
          if (uploaded.relPath) uploadedRelPaths.push(uploaded.relPath);
          if (uploaded.stagedDoc) stagedDocs.push(uploaded.stagedDoc);
        } else if (uploaded.error) {
          lastError = uploaded.error;
        }
      }
      if (okCount > 0) {
        if (uploadedRelPaths.length > 0) {
          mergeAndPersistTombstones({}, uploadedRelPaths);
        }
        const firstName = files[0]?.name || '파일';
        const doneBannerMsg = `✅ '${firstName}'${
          okCount > 1 ? ` 외 ${okCount - 1}건` : ''
        } 업로드 완료! 방장 PC S:\\ 폴더와 공유 목록에 반영되었습니다.`;
        setUploadSuccessBanner(doneBannerMsg);
        if (uploadBannerTimerRef.current) {
          window.clearTimeout(uploadBannerTimerRef.current);
        }
        uploadBannerTimerRef.current = window.setTimeout(() => {
          setUploadSuccessBanner('');
        }, 6500);
        showToast(doneBannerMsg);
        if (stagedDocs.length > 0 && !isZCoreConnected) {
          setHasLiveTunnelSnapshot(true);
          setRemoteDocs((prev) => {
            const stagedRels = new Set(stagedDocs.map((d) => d.relPath));
            const next = [...stagedDocs, ...prev.filter((d) => !stagedRels.has(d.relPath))];
            if (effectiveRoomIdForUpload) {
              void cacheWorkRoomPreviewLocally(
                effectiveRoomIdForUpload,
                next,
                merlinAuth?.email || undefined
              );
            }
            realtimeRef.current?.broadcastSnapshot(next);
            return next;
          });
        }
        if (effectiveRoomIdForUpload) {
          realtimeRef.current?.broadcastPendingUploadStaged({
            roomId: effectiveRoomIdForUpload,
            reason: 'file_uploaded',
          });
        }
        if (isZCoreConnected) {
          await syncRealWorkFiles(true);
        } else if (getActiveHostTunnelSession()?.tunnelUrl) {
          const fromTunnel = await fetchWorkFilesFromHostTunnel();
          if (fromTunnel.ok) {
            setHasLiveTunnelSnapshot(true);
            const tunnelRels = new Set(fromTunnel.docs.map((d) => d.relPath));
            const mergedDocs = [
              ...stagedDocs.filter((d) => !tunnelRels.has(d.relPath)),
              ...fromTunnel.docs,
            ];
            setRemoteDocs(mergedDocs);
            if (effectiveRoomIdForUpload) {
              void cacheWorkRoomPreviewLocally(
                effectiveRoomIdForUpload,
                mergedDocs,
                merlinAuth?.email || undefined
              );
            }
            realtimeRef.current?.broadcastSnapshot(mergedDocs);
          }
        }
      } else {
        showToast(
          lastError === 'EXCEEDS_50MB_LIMIT'
            ? '한 번에 50MB 이하 파일만 추가할 수 있습니다.'
            : '방장 PC 직통 연결을 확인 중입니다. 방장 PC가 켜져 있는지 확인 후 다시 시도해 주세요.'
        );
      }
    } finally {
      setUploadingFiles(false);
      setUploadProgressPct(0);
    }
  };

  const handleUndoLastDeletedFile = async () => {
    if (!lastDeletedUndoItem) return;
    const undoSnapshot = lastDeletedUndoItem;
    const { doc } = undoSnapshot;
    setLastDeletedUndoItem(null);

    // Z-코어·방장 PC 직통(LAN/터널)·서버 Tombstone을 동시에 복원해 512KB 초과 대용량 및 원격 파일까지 100% 실물 원복 보장
    const restoreRes = await restoreDeletedWorkFileShared({
      roomId: activeWorkRoomId,
      relPath: doc.relPath,
    });

    let recovered = Boolean(restoreRes.ok);
    if (!recovered && doc.inlineSyncBase64 && isZCoreConnected) {
      await pullSyncRemoteWorkFilesToLocalSDrive([doc], {
        roomId: activeWorkRoomId,
        deletedTombstones: {},
      });
      recovered = true;
    }

    if (!recovered) {
      setLastDeletedUndoItem(undoSnapshot);
      showToast(
        restoreRes.message ||
          `'${doc.fileName}' 파일을 방장 PC에서 복원하지 못했습니다. 잠시 후 다시 시도하거나 PC 윈도우 [휴지통]을 확인해 주세요.`
      );
      return;
    }

    mergeAndPersistTombstones({}, [doc.relPath]);
    if (isZCoreConnected) {
      lastWorkFilesSigRef.current = '';
      await syncRealWorkFiles(true);
    } else {
      const nextRemote = [doc, ...remoteDocsRef.current.filter((d) => d.relPath !== doc.relPath)];
      setRemoteDocs(nextRemote);
      setLocalDocs((prev) => [doc, ...prev.filter((d) => d.relPath !== doc.relPath)]);
    }
    showToast(`↩️ '${doc.fileName}' 파일 삭제를 취소하고 공유 폴더(S:\\)에 100% 정상 복원했습니다.`);
  };

  const handleRefreshBackupVersions = useCallback(async () => {
    if (!isZCoreConnected) return;
    const res = await manageWorkBackupServersNative({ subAction: 'list-versions' });
    if (res.ok && Array.isArray(res.versions)) {
      setBackupVersions(res.versions);
    }
  }, [isZCoreConnected]);

  const handleRestoreBackupVersion = async (versionId: string, fileName: string) => {
    if (!isZCoreConnected) {
      openZCoreConnectModal();
      return;
    }
    const res = await manageWorkBackupServersNative({
      subAction: 'restore-version',
      versionId,
    });
    if (res.ok) {
      if (res.relPath) {
        mergeAndPersistTombstones({}, [res.relPath]);
      }
      lastWorkFilesSigRef.current = '';
      await syncRealWorkFiles(true);
      await handleRefreshBackupVersions();
      showToast(`🕰️ '${fileName}' 파일을 선택한 백업 버전으로 S:\\ 폴더에 복원했습니다!`);
    } else {
      showToast('선택한 파일이 현재 열려 있거나 버전 파일을 찾지 못했습니다.');
    }
  };

  const handlePromoteBackupPcToMaster = async (preferredLabel?: string) => {
    if (!isZCoreConnected) {
      showToast('방장 PC 승격은 PC 엔진이 연결된 컴퓨터에서 실행할 수 있습니다.');
      openZCoreConnectModal();
      return;
    }
    const nextLabel = preferredLabel || '승격된 사내 방장 PC (S:)';
    const localPromoted = await manageWorkBackupServersNative({
      subAction: 'promote-master',
      newMasterServerName: nextLabel,
      roomId: activeWorkRoomId || undefined,
      email: merlinAuth?.email || undefined,
    });
    if (!localPromoted.ok) {
      showToast('로컬 백업 폴더 마운트 및 터널 전환에 실패했습니다.');
      return;
    }
    const finalMasterName = localPromoted.masterServerName || nextLabel;
    setMasterWorkPcName(finalMasterName);
    setBackupServers((prev) =>
      prev.map((b) =>
        (b.memberEmail || '').trim().toLowerCase() === (merlinAuth?.email || '').trim().toLowerCase() ||
        finalMasterName.includes(b.label)
          ? { ...b, status: '⚡ 방장 PC로 수동 승격 가동 중' }
          : b
      )
    );
    if (localPromoted.targetDir) setDriveTargetPath(localPromoted.targetDir);
    if (localPromoted.mounted) {
      setSDriveMounted(true);
      saveCachedLocalWorkMountMeta(
        {
          mounted: true,
          driveLetter: localPromoted.driveLetter,
          targetDir: localPromoted.targetDir || '',
        },
        merlinAuth?.email || undefined
      );
    }
    const tUrl = localPromoted.tunnel?.tunnelUrl || '';
    const tKey = localPromoted.tunnel?.accessKey || '';
    if (activeWorkRoomId && tUrl) {
      const srvPromoted = await promoteBackupPcToMasterOnServer({
        roomId: activeWorkRoomId,
        tunnelUrl: tUrl,
        accessKey: tKey,
        masterServerName: finalMasterName,
      });
      if (srvPromoted.ok && srvPromoted.hostTunnel) {
        setHostTunnelStatus('connected');
        if (srvPromoted.hostTunnel.masterServerName) {
          setMasterWorkPcName(srvPromoted.hostTunnel.masterServerName);
        }
        if (srvPromoted.hostTunnel.backupServers) {
          setBackupServers(srvPromoted.hostTunnel.backupServers);
        }
        realtimeRef.current?.broadcastTunnelEndpoint(srvPromoted.hostTunnel);
      } else if (!srvPromoted.ok && srvPromoted.message) {
        showToast(srvPromoted.message);
      }
    }
    lastWorkFilesSigRef.current = '';
    await syncRealWorkFiles(true);
    showToast(`⚡ '${finalMasterName}'가 사내 방장 PC(S:)로 1클릭 수동 승격되어 팀원 직통 연결을 이어받았습니다!`);
  };

  const handleSaveBackupServerConfig = async (
    nextMasterName: string,
    nextNodes: WorkBackupServerNodeDto[],
    nextLocalDir?: string
  ) => {
    setMasterWorkPcName(nextMasterName);
    setBackupServers(nextNodes);
    if (typeof nextLocalDir === 'string') setLocalBackupDir(nextLocalDir);
    if (isZCoreConnected) {
      await manageWorkBackupServersNative({
        subAction: 'save',
        masterServerName: nextMasterName,
        backupServers: nextNodes,
        ...(typeof nextLocalDir === 'string' ? { localBackupServerDir: nextLocalDir } : {}),
      });
    }
    if (activeWorkRoomId && isWorkUnlocked) {
      await ensureLocalHostOutboundTunnelAndRegister(activeWorkRoomId, {
        masterServerName: nextMasterName,
        backupServers: nextNodes,
      });
    }
  };

  const handleRunBackupSyncNow = async () => {
    if (!isZCoreConnected) {
      showToast('예비 서버 백업은 PC 엔진이 연결된 컴퓨터에서 실행할 수 있습니다.');
      openZCoreConnectModal();
      return;
    }
    setSyncingBackupNow(true);
    try {
      const res = await manageWorkBackupServersNative({
        subAction: 'sync-now',
        localBackupServerDir: localBackupDir || undefined,
      });
      if (res.ok) {
        if (res.localBackupServerDir) setLocalBackupDir(res.localBackupServerDir);
        if (res.lastBackupSyncedAt) setLastBackupSyncedAt(res.lastBackupSyncedAt);
        if (typeof res.lastBackupSyncedCount === 'number') {
          setLastBackupSyncedCount(res.lastBackupSyncedCount);
        }
        if (Array.isArray(res.versions)) {
          setBackupVersions(res.versions);
        }
        if (res.warningLowDisk && res.warningDiskMsg) {
          setBackupLowDiskMsg(res.warningDiskMsg);
          showToast(res.warningDiskMsg);
        } else {
          setBackupLowDiskMsg('');
          showToast(
            `예비 서버 폴더로 업무 파일 ${res.lastBackupSyncedCount ?? docs.length}건 이중화 백업이 완료되었습니다! (최근 5버전 타임머신 자동 보관)`
          );
        }
      } else {
        showToast('예비 서버 백업 폴더 경로를 확인해 주세요. (시스템 폴더나 S: 원본 폴더와 같은 경로는 제외)');
      }
    } finally {
      setSyncingBackupNow(false);
    }
  };

  return (
    <section
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDrop={(e) => {
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          void handleUploadFiles(e.dataTransfer.files);
        }
      }}
      className="flex flex-col gap-5"
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const inputEl = e.currentTarget;
          const pickedFiles = inputEl.files ? Array.from(inputEl.files) : [];
          void handleUploadFiles(pickedFiles).finally(() => {
            inputEl.value = '';
          });
        }}
      />

      {/* 정원 초과(5/20/50인) 합류 제한 확인 안내 창 — 사용자가 직접 [확인] 버튼을 누르기 전까지 자동 소멸·덮어쓰기 금지 */}
      {seatLimitExceededNotice && !inviteMeta.hasWorkInvite && (
        <div
          data-testid="work-room-seat-limit-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="work-room-seat-limit-modal-title"
          className="fixed inset-0 z-[125] bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-zinc-950 border border-amber-300 dark:border-amber-400/55 shadow-2xl p-6 flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <span className="inline-flex self-start px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/90 border border-amber-200 dark:border-amber-400/50 text-amber-800 dark:text-amber-200 text-[11.5px] font-extrabold">
                정원 초과 · 업무 공유방 합류 제한 ({seatLimitExceededNotice.currentMemberCount ?? seatLimitExceededNotice.seatLimit}/{seatLimitExceededNotice.seatLimit}명)
              </span>
              <h3
                id="work-room-seat-limit-modal-title"
                className="text-[17px] text-slate-900 dark:text-white font-extrabold leading-snug break-keep"
              >
                [{seatLimitExceededNotice.roomTitle}] 업무 공유방의 정원({seatLimitExceededNotice.seatLimit}명)이 모두 찼습니다
              </h3>
              <p className="text-[13px] text-slate-600 dark:text-zinc-300 leading-relaxed break-keep">
                현재 방장({seatLimitExceededNotice.hostNickname})님 포함 최대 {seatLimitExceededNotice.seatLimit}명이 모두 등록되어 있어 추가 계정으로 입장할 수 없습니다. 방장님이 상위 이용권(소기업 20인 · 중소기업 50인)으로 변경하거나 기존 팀원을 정리한 뒤 다시 초대 링크로 합류해 주세요.
              </p>
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                data-testid="work-room-seat-limit-confirm-btn"
                onClick={handleConfirmSeatLimitNotice}
                className="w-full sm:w-auto min-w-[110px] px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-[13.5px] font-extrabold cursor-pointer shadow-sm transition-colors"
              >
                확인
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 공유방 연결 해제(내보내기) 확인 안내 창 — 사용자가 직접 [확인] 버튼을 누르기 전까지 자동 소멸 금지 */}
      {kickedFromRoomTitle && !inviteMeta.hasWorkInvite && (
        <div
          data-testid="work-room-kicked-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="work-room-kicked-modal-title"
          className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-zinc-950 border border-rose-300 dark:border-rose-400/55 shadow-2xl p-6 flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <span className="inline-flex self-start px-2.5 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/90 border border-rose-200 dark:border-rose-400/50 text-rose-700 dark:text-rose-200 text-[11.5px] font-extrabold">
                공유방 연결 해제 안내
              </span>
              <h3
                id="work-room-kicked-modal-title"
                className="text-[17px] text-slate-900 dark:text-white font-extrabold leading-snug break-keep"
              >
                참여 중이던 [{kickedFromRoomTitle}] 업무 공유방에서 연결이 해제되었습니다
              </h3>
              <p className="text-[13px] text-slate-600 dark:text-zinc-300 leading-relaxed break-keep">
                방장님이 팀원 연결을 해제하여 이 계정의 공유 문서함 화면이 정리되었습니다. 다시 참여하려면 방장님께 새 초대 링크를 요청해 주세요.
              </p>
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                data-testid="work-room-kicked-confirm-btn"
                onClick={handleConfirmKickedNotice}
                className="w-full sm:w-auto min-w-[110px] px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-[13.5px] font-extrabold cursor-pointer shadow-sm transition-colors"
              >
                확인
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 모바일 브라우저에서 업무 공유 초대 링크 접속 시 귀신같이 앱으로 바로 연결 + 자동 계정 연동 안내 */}
      {inviteMeta.hasWorkInvite &&
        layout === 'mobile' &&
        !isStoreAppMode &&
        typeof window !== 'undefined' &&
        !(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() && (
          <div className="p-3.5 rounded-xl bg-teal-50 border border-teal-200 flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-bold text-teal-900">
                귀신같이 모바일 앱에서 이 업무 공유방 바로 열기
              </div>
              <p className="text-[11.5px] text-teal-700 mt-0.5 leading-snug">
                웹에서 이메일 로그인을 완료하면 모바일 앱에 같은 계정으로 접속할 때도 이 업무방이 자동으로 유지됩니다.
              </p>
            </div>
            <a
              href={`ghosti://work?workRoom=${encodeURIComponent(inviteMeta.roomId)}&inviteToken=${encodeURIComponent(inviteMeta.inviteToken)}&host=${encodeURIComponent(inviteMeta.hostNickname)}`}
              className="px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold shrink-0"
            >
              앱에서 열기
            </a>
          </div>
        )}

      {!isGuestInvitePending && !isPendingWorkInviteVerification && !isMobileLayout && (
        <div className="flex flex-wrap items-center justify-between gap-3 cursor-default px-0.5">
          <div className="flex flex-col gap-1">
            <h1 className="text-[22px] sm:text-[25px] font-extrabold tracking-tight text-slate-900">
              업무 공유 (S:)
            </h1>
            <p className="text-[14.5px] sm:text-[15.5px] font-bold text-slate-800 leading-snug break-keep">
              사내 메인 PC나 기존 클라우드 폴더를 팀 공용 드라이브(S:)로 연결 — 계약서·견적서·도면 본문을 열지 않고 1초 만에 함께 찾습니다.
            </p>
          </div>
        </div>
      )}

      {deletedWorkNotices.length > 0 && (
        <div className="space-y-2">
          {deletedWorkNotices.map((notice) => (
            <div
              key={notice.roomId}
              className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-amber-950 shadow-2xs"
            >
              <div className="space-y-0.5 min-w-0 flex-1">
                <div className="text-[13px] font-bold">
                  📢 {notice.ownerNickname}님이 &lsquo;{notice.roomTitle}&rsquo; 업무 팀을 종료(삭제)했습니다.
                </div>
                {notice.farewellMessage && (
                  <p className="text-[12.5px] text-amber-900 bg-white/70 border border-amber-200/80 rounded-lg px-2.5 py-1.5 mt-1 break-keep">
                    💬 &ldquo;{notice.farewellMessage}&rdquo;
                  </p>
                )}
                <p className="text-[11.5px] text-amber-800 break-keep">
                  내 PC·기기에 이미 저장·보관된 원본 파일은 그대로 안전하게 남아 있습니다.
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  setDeletedWorkNotices((prev) => prev.filter((n) => n.roomId !== notice.roomId));
                  await dismissDeletedWorkRoomNoticeOnServer(notice.roomId);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[12px] font-bold shrink-0 cursor-pointer"
              >
                확인
              </button>
            </div>
          ))}
        </div>
      )}

      {!isGuestInvitePending && !isPendingWorkInviteVerification && !isMobileSettingsTab && (
        <WorkLoungeBeforeAfterShowcase isStoreAppMode={isStoreAppMode} />
      )}

      {isGuestInvitePending ? (
        <div
          data-testid="work-invite-login-gate-card"
          className="p-6 rounded-2xl bg-white border border-slate-200 shadow-sm flex flex-col gap-4 max-w-2xl"
        >
          <div className="flex flex-col gap-1.5">
            <span className="inline-flex items-center self-start px-2.5 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-700 text-[11.5px] font-bold">
              팀원 초대 링크 · 로그인 필요 (초대 팀원 무료)
            </span>
            <h3 className="text-[18px] text-slate-900 font-extrabold tracking-tight">
              {inviteMeta.hostNickname}님이 초대한 [{inviteMeta.roomTitle}] 업무 공유방
            </h3>
            <p className="text-[13px] text-slate-600 leading-relaxed break-keep">
              회사 업무 문서 보안과 팀원별 권한(편집 / 읽기 전용) 확인을 위해 로그인한 계정으로만 입장할 수 있습니다.
              초대받은 팀원은 추가 결제 없이 무료(0원)로 이용하며, 이메일 로그인을 완료하는 즉시 이 업무 공유방에 자동 합류됩니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={openLoginModal}
              data-testid="work-invite-login-btn"
              className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-[13px] font-bold cursor-pointer shadow-sm transition-colors"
            >
              이메일 로그인하고 업무 공유방 합류 (무료)
            </button>
          </div>
        </div>
      ) : needsInviteProfileInput ? (
        <div
          data-testid="work-invite-profile-gate-card"
          className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-sm flex flex-col gap-4 max-w-xl"
        >
          <div className="flex flex-col gap-1.5">
            <span className="inline-flex items-center self-start px-2.5 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 text-[11.5px] font-bold">
              업무 공유방 첫 입장 · 실명·직책 필수 입력
            </span>
            <h3 className="text-[17.5px] text-slate-900 font-extrabold tracking-tight break-keep">
              {inviteMeta.hostNickname}님이 초대한 [{inviteMeta.roomTitle}] 업무 공유방
            </h3>
            <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
              방장님과 팀원이 서로를 한눈에 확인하고 안전하게 협업할 수 있도록 <b>실명</b>과 <b>직책</b>을 입력해 주세요.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-bold text-slate-700">실명 *</span>
              <input
                type="text"
                value={inviteRealNameInput}
                onChange={(e) => setInviteRealNameInput(e.target.value)}
                placeholder="예: 김민지"
                maxLength={16}
                autoFocus
                data-testid="work-invite-realname-input"
                className="px-3 py-2 rounded-lg bg-slate-50 focus:bg-white border border-slate-300 focus:border-teal-600 text-[13.5px] text-slate-900 outline-none"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-bold text-slate-700">직책 *</span>
              <input
                type="text"
                value={inviteJobTitleInput}
                onChange={(e) => setInviteJobTitleInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && inviteRealNameInput.trim() && inviteJobTitleInput.trim()) {
                    setSubmittedInviteProfile({
                      inviteKey: activeInviteKey,
                      realName: inviteRealNameInput.trim(),
                      jobTitle: inviteJobTitleInput.trim(),
                    });
                  }
                }}
                placeholder="예: 대리, 팀장, 부장"
                maxLength={16}
                data-testid="work-invite-jobtitle-input"
                className="px-3 py-2 rounded-lg bg-slate-50 focus:bg-white border border-slate-300 focus:border-teal-600 text-[13.5px] text-slate-900 outline-none"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[12px] text-slate-500">
              표시 이름:{' '}
              <strong className="text-slate-800">
                {inviteRealNameInput.trim() || '홍길동'} {inviteJobTitleInput.trim() || '대리'}
              </strong>
            </span>
            <button
              type="button"
              disabled={!inviteRealNameInput.trim() || !inviteJobTitleInput.trim()}
              data-testid="work-invite-profile-submit-btn"
              onClick={() => {
                const rName = inviteRealNameInput.trim();
                const jTitle = inviteJobTitleInput.trim();
                if (!rName || !jTitle) return;
                setSubmittedInviteProfile({
                  inviteKey: activeInviteKey,
                  realName: rName,
                  jobTitle: jTitle,
                });
              }}
              className="px-4 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-45 text-white text-[13px] font-bold cursor-pointer shadow-xs transition-colors"
            >
              실명·직책 등록하고 업무 공유방 합류
            </button>
          </div>
        </div>
      ) : isPendingWorkInviteVerification ? (
        <div
          data-testid="work-invite-verifying-card"
          className="p-6 rounded-2xl bg-white border border-slate-200 shadow-sm flex items-center gap-3 max-w-2xl"
        >
          <span className="inline-block w-4 h-4 rounded-full border-2 border-teal-600 border-t-transparent animate-spin shrink-0" />
          <span className="text-[13.5px] text-slate-700 font-semibold break-keep">
            초대받은 [{inviteMeta.roomTitle}] 업무 공유방의 정원 및 참여 권한을 확인하고 있습니다...
          </span>
        </div>
      ) : isMyApprovalPending ? (
        <div
          data-testid="work-pending-approval-card"
          className="p-5 sm:p-6 rounded-2xl bg-white border border-amber-300 shadow-sm flex flex-col gap-3.5 max-w-xl"
        >
          <div className="flex flex-col gap-1.5">
            <span className="inline-flex items-center self-start px-2.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11.5px] font-bold">
              🔒 방장 승인 대기 중
            </span>
            <h3 className="text-[17px] text-slate-900 font-extrabold tracking-tight break-keep">
              [{joinedInvitedRoom?.roomTitle || inviteMeta.roomTitle}] 방장님의 입장 승인을 기다리고 있습니다
            </h3>
            <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
              방장님이 <b>[승인]</b>을 누르는 즉시 이 화면이 자동으로 열리며 공용 폴더(S:) 문서를 함께 볼 수 있습니다.
              (승인 전까지는 보안상 문서 목록과 S: 드라이브 연결이 차단됩니다)
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[12px] text-slate-700 flex flex-wrap items-center justify-between gap-2">
            <span>
              신청 정보: <strong>{myServerMemberRow?.nickname || workDisplayName || actorNickname}</strong>{' '}
              ({merlinAuth?.email})
            </span>
            <button
              type="button"
              onClick={async () => {
                if (!activeWorkRoomId) return;
                const rmRes = await removeWorkRoomMemberOnServer({ roomId: activeWorkRoomId });
                if (rmRes.members) {
                  realtimeRef.current?.broadcastMembersUpdated(rmRes.members);
                }
                performKickedOrRemovedCleanup(activeWorkRoomId, undefined, false);
                showToast('입장 승인 요청을 취소했습니다.');
              }}
              className="px-3 py-1.5 rounded-lg bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 text-[11.5px] font-semibold cursor-pointer"
            >
              입장 요청 취소
            </button>
          </div>
        </div>
      ) : needsExistingMemberProfile ? (
        <div
          data-testid="work-existing-profile-gate-card"
          className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-sm flex flex-col gap-4 max-w-xl"
        >
          <div className="flex flex-col gap-1.5">
            <span className="inline-flex items-center self-start px-2.5 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 text-[11.5px] font-bold">
              필수 안내 · 실명·직책 등록
            </span>
            <h3 className="text-[17px] text-slate-900 font-extrabold tracking-tight break-keep">
              업무 공유방 이용을 위해 실명과 직책을 입력해 주세요
            </h3>
            <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
              한 번만 입력해 두시면 방장님과 팀원 목록에 <b>실명 + 직책</b>(예: 김민지 대리)으로 깔끔하게 표시됩니다.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-bold text-slate-700">실명 *</span>
              <input
                type="text"
                value={existingRealNameInput}
                onChange={(e) => setExistingRealNameInput(e.target.value)}
                placeholder="예: 김민지"
                maxLength={16}
                autoFocus
                className="px-3 py-2 rounded-lg bg-slate-50 focus:bg-white border border-slate-300 focus:border-teal-600 text-[13.5px] text-slate-900 outline-none"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-bold text-slate-700">직책 *</span>
              <input
                type="text"
                value={existingJobTitleInput}
                onChange={(e) => setExistingJobTitleInput(e.target.value)}
                placeholder="예: 대리, 팀장, 부장"
                maxLength={16}
                className="px-3 py-2 rounded-lg bg-slate-50 focus:bg-white border border-slate-300 focus:border-teal-600 text-[13.5px] text-slate-900 outline-none"
              />
            </label>
          </div>
          <div className="flex items-center justify-end">
            <button
              type="button"
              disabled={savingExistingProfile || !existingRealNameInput.trim() || !existingJobTitleInput.trim()}
              onClick={async () => {
                setSavingExistingProfile(true);
                try {
                  await handleSaveWorkMemberProfile(existingRealNameInput, existingJobTitleInput);
                } finally {
                  setSavingExistingProfile(false);
                }
              }}
              className="px-4 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-45 text-white text-[13px] font-bold cursor-pointer shadow-xs"
            >
              {savingExistingProfile ? '저장 중...' : '저장하고 문서함 열기'}
            </button>
          </div>
        </div>
      ) : isMobileOrStore && (!isAuthenticated || !activeWorkRoomId || !isWorkUnlocked) ? (
        <div
          data-testid="mobile-work-share-empty-guide"
          className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs flex flex-col gap-3"
        >
          {!isAuthenticated ? (
            <>
              <div className="flex flex-col gap-1">
                <span className="inline-flex self-start px-2.5 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-700 text-[11px] font-bold">
                  업무 공유 (S:) · 로그인 필요
                </span>
                <h3 className="text-[16px] text-slate-900 font-bold mt-0.5 break-keep">
                  참여 중인 업무 공유방을 불러오려면 로그인해 주세요
                </h3>
                <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
                  사내 PC에서 업무 공유방을 이용 중인 이메일로 로그인하거나, 방장님께 받은 업무 공유방 초대 링크를 열어 로그인하면 무료로 바로 연결됩니다.
                </p>
              </div>
              <div className="pt-0.5">
                <button
                  type="button"
                  onClick={openLoginModal}
                  className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-[12.5px] font-bold cursor-pointer"
                >
                  이메일 로그인
                </button>
              </div>
            </>
          ) : isCheckingJoinedRooms && !remoteRoomLockReason ? (
            <div className="py-4 flex items-center gap-2.5 text-[13px] text-slate-600 font-medium">
              <span className="inline-block w-4 h-4 rounded-full border-2 border-teal-600 border-t-transparent animate-spin shrink-0" />
              <span>참여 중인 업무 공유방을 확인하고 있습니다...</span>
            </div>
          ) : Boolean(joinedInvitedRoom) &&
            (remoteRoomLockReason === 'WORK_TRIAL_EXPIRED' ||
              remoteRoomLockReason === 'WORK_SUBSCRIPTION_REQUIRED') ? (
            <div className="flex flex-col gap-1.5">
              <span className="inline-flex self-start px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                업무 공유방 연결 일시 중지
              </span>
              <h3 className="text-[15.5px] text-slate-900 font-bold break-keep">
                현재 이 업무 공유방의 이용 기간이 종료되었습니다
              </h3>
              <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
                사내 메인 PC 업무 폴더 안의 원본 문서는 안전하게 그대로 보존되어 있습니다. 방장 PC에서 업무 공유 연결이 다시 활성화되면 이 스마트폰에서도 자동으로 다시 열립니다.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {seatLimitExceededNotice && (
                <div
                  data-testid="mobile-work-room-seat-limit-banner"
                  className="mb-1.5 p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start justify-between gap-2"
                >
                  <p className="text-[12px] text-amber-900 font-bold leading-relaxed break-keep">
                    [{seatLimitExceededNotice.roomTitle}] 업무 공유방의 정원({seatLimitExceededNotice.seatLimit}명)이 모두 차서 합류가 제한되었습니다. 방장({seatLimitExceededNotice.hostNickname})님께 이용권 업그레이드 또는 팀원 정리를 요청해 주세요.
                  </p>
                  <button
                    type="button"
                    onClick={handleConfirmSeatLimitNotice}
                    className="px-2 py-0.5 rounded-md bg-white border border-amber-200 text-amber-800 text-[11px] font-bold shrink-0 cursor-pointer"
                  >
                    확인
                  </button>
                </div>
              )}
              {kickedFromRoomTitle && (
                <div className="mb-1.5 p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-start justify-between gap-2">
                  <p className="text-[12px] text-rose-800 font-bold leading-relaxed break-keep">
                    {kickedNoticeKind === 'rejected'
                      ? `[${kickedFromRoomTitle}] 업무 공유방 입장 승인 요청이 거절되었습니다. 다시 입장을 원하시면 방장님께 문의해 주세요.`
                      : `참여 중이던 [${kickedFromRoomTitle}] 업무 공유방에서 연결이 해제되었습니다. 다시 참여하려면 방장님께 새 초대 링크를 요청해 주세요.`}
                  </p>
                  <button
                    type="button"
                    onClick={handleConfirmKickedNotice}
                    className="px-2 py-0.5 rounded-md bg-white border border-rose-200 text-rose-700 text-[11px] font-bold shrink-0 cursor-pointer"
                  >
                    확인
                  </button>
                </div>
              )}
              <span className="inline-flex self-start px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-bold">
                참여 중인 업무 공유방 없음
              </span>
              <h3 className="text-[16px] text-slate-900 font-bold break-keep">
                현재 연결된 업무 공유방이 없습니다
              </h3>
              <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
                방장님께 받은 <b>업무 공유방 초대 링크</b>를 눌러 합류하거나, 사내 메인 PC의 <b>[업무 공유 (S:)]</b> 메뉴에서 업무 공유방을 시작하면 이 스마트폰에서도 실시간으로 문서와 현장 사진을 함께 볼 수 있습니다.
              </p>
            </div>
          )}
        </div>
      ) : (
        <>
      {myRoomRole === 'host' && !isJoinedInvitedMember && hostJoinAlert && hostJoinAlert.approvalStatus === 'approved' && (
        <div
          data-testid="work-host-join-alert-banner"
          className="p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-2.5 shadow-xs bg-teal-50 border-teal-200 text-teal-950"
        >
          <span className="text-[13px] font-bold break-keep">
            {`🔔 [${hostJoinAlert.name} (${hostJoinAlert.email})]님이 업무 공유방에 합류했습니다.`}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setHostJoinAlert(null)}
              className="px-3 py-1 rounded-lg bg-white hover:bg-teal-100 border border-teal-200 text-teal-900 text-[11.5px] font-bold cursor-pointer"
            >
              확인
            </button>
          </div>
        </div>
      )}
      {seatLimitExceededNotice && (
        <div
          data-testid="work-room-seat-limit-banner"
          className="p-4 rounded-2xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-3 shadow-xs"
        >
          <div className="flex flex-col gap-1">
            <span className="text-[13.5px] text-amber-950 font-extrabold break-keep">
              [{seatLimitExceededNotice.roomTitle}] 업무 공유방 정원({seatLimitExceededNotice.seatLimit}명) 초과로 입장이 차단되었습니다.
            </span>
            <span className="text-[12px] text-amber-800 break-keep">
              현재 방장({seatLimitExceededNotice.hostNickname})님 포함 최대 {seatLimitExceededNotice.seatLimit}명이 모두 등록되어 있습니다. 방장님이 상위 이용권으로 변경하거나 기존 팀원을 정리한 뒤 다시 초대 링크로 합류해 주세요.
            </span>
          </div>
          <button
            type="button"
            onClick={handleConfirmSeatLimitNotice}
            className="px-3 py-1.5 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-amber-900 text-[11.5px] font-bold cursor-pointer shrink-0"
          >
            확인
          </button>
        </div>
      )}
      {kickedFromRoomTitle && (
        <div
          data-testid="work-room-kicked-banner"
          className="p-4 rounded-2xl bg-rose-50 border border-rose-300 flex flex-wrap items-center justify-between gap-3 shadow-xs"
        >
          <div className="flex flex-col gap-1">
            <span className="text-[13.5px] text-rose-950 font-extrabold break-keep">
              {kickedNoticeKind === 'rejected'
                ? `[${kickedFromRoomTitle}] 업무 공유방 입장 요청이 거절되었습니다.`
                : `참여 중이던 [${kickedFromRoomTitle}] 업무 공유방에서 연결이 해제되었습니다.`}
            </span>
            <span className="text-[12px] text-rose-800 break-keep">
              {kickedNoticeKind === 'rejected'
                ? '방장님이 입장 승인 요청을 거절하여 입장이 취소되었습니다. 다시 입장을 원하시면 방장님께 문의해 주세요.'
                : '이 계정의 공유 문서함 화면이 안전하게 정리되었습니다. 다시 합류하려면 방장님께 새 초대 링크를 요청해 주세요.'}
            </span>
          </div>
          <button
            type="button"
            onClick={handleConfirmKickedNotice}
            className="px-3 py-1.5 rounded-lg bg-white hover:bg-rose-100 border border-rose-300 text-rose-800 text-[11.5px] font-bold cursor-pointer shrink-0"
          >
            확인
          </button>
        </div>
      )}

      <WorkLoungeBillingGateBanner
        isStoreAppMode={isStoreAppMode}
        isWorkUnlocked={isWorkUnlocked}
        isWorkTrialExpired={isWorkTrialExpired}
        remoteRoomLockReason={remoteRoomLockReason}
        hasUsedWorkTrial={hasUsedWorkTrial}
        hasWorkInvite={isJoinedInvitedMember}
        startingWorkTrial={startingWorkTrial}
        roomTitleInput={roomTitleDraft}
        onChangeRoomTitleInput={setRoomTitleDraft}
        onStart30DayWorkTrial={handleStart30DayWorkTrial}
        onActivatePricingPlan={activatePricingPlan}
      />

      {/* ↩️ 삭제 직후 1초 실행 취소(Undo) 토스트 배너 (명세 8.3-2-③) */}
      {lastDeletedUndoItem && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <span className="text-[12.5px] text-amber-950 font-bold break-keep">
            &lsquo;{lastDeletedUndoItem.doc.fileName}&rsquo; 파일을 윈도우 [휴지통]으로 옮겼습니다.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleUndoLastDeletedFile()}
              className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-label-sm text-[12px] font-semibold cursor-pointer"
            >
              ↩️ 1초 실행 취소(Undo)
            </button>
            <button
              type="button"
              onClick={() => setLastDeletedUndoItem(null)}
              className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11.5px] font-semibold cursor-pointer"
            >
              닫기
            </button>
          </div>
        </div>
      )}

      {/* 초대받아 참여 중인 업무 공유방 안내 배너 (모바일 문서 탭은 1줄 슬림 바, PC는 정돈된 라이트 카드) */}
      {isJoinedInvitedMember && Boolean(activeWorkRoomId) && isWorkUnlocked && !isMobileSettingsTab && (
        isMobileLayout ? (
          <div className="px-3.5 py-2.5 rounded-xl bg-teal-50/90 border border-teal-200 flex items-center justify-between gap-2">
            <div className="min-w-0 flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-teal-600 text-white text-[10.5px] font-bold shrink-0">
                초대 참여
              </span>
              <span className="text-[12px] text-slate-800 font-semibold truncate">
                {joinedInvitedRoom?.hostNickname || inviteMeta.hostNickname}님의 [{joinedInvitedRoom?.roomTitle || inviteMeta.roomTitle}]
              </span>
            </div>
            <button
              type="button"
              onClick={() => useSaySeeStore.getState().setMobileTab('settings')}
              className="text-[11.5px] text-teal-800 hover:text-teal-950 font-semibold shrink-0 cursor-pointer"
            >
              권한·방 설정 →
            </button>
          </div>
        ) : (
          <div className="p-4 rounded-2xl bg-teal-50/75 border border-teal-200 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="flex flex-col gap-1 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-md bg-teal-600 text-white text-[11px] font-bold">
                  초대 참여 중
                </span>
                <span className="text-[13px] text-slate-900 font-bold break-keep">
                  {joinedInvitedRoom?.hostNickname || inviteMeta.hostNickname}님이 초대한 [{joinedInvitedRoom?.roomTitle || inviteMeta.roomTitle}]
                </span>
                <span className="text-[12px] text-teal-800 font-semibold">
                  {isZCoreConnected
                    ? `· 내 컴퓨터 연결됨 (탐색기 S:\\ 동기화 가동 중${(localDocs.length || lastSyncedToLocalCount) > 0 ? ` · ${localDocs.length || lastSyncedToLocalCount}건` : ''})`
                    : '· 방장 PC 직통 연결됨 (문서·표 즉시 미리보기)'}
                </span>
              </div>
              <p className="text-[12px] text-slate-600 break-keep">
                {isZCoreConnected
                  ? '방장과 팀원이 올린 업무 파일이 내 컴퓨터 [탐색기 S:\\] 폴더로 자동 동기화되며, 바탕화면·탐색기 빈 공간에서 Ctrl+0 단축키로 문서 본문을 바로 검색할 수 있습니다.'
                  : '브라우저에서 공유 문서·표를 바로 미리볼 수 있으며, 우측 버튼으로 PC 엔진을 켜면 내 윈도우 [탐색기 S:\\]로 파일이 자동 동기화됩니다.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!isMobileOrStore && (
                <button
                  type="button"
                  onClick={() => {
                    if (isZCoreConnected) {
                      void handleOpenSDriveExplorer();
                    } else {
                      openZCoreConnectModal();
                    }
                  }}
                  className="px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer shrink-0 shadow-xs"
                >
                  {isZCoreConnected
                    ? '동기화된 내 탐색기 S:\\ 바로 열기'
                    : 'PC 엔진 켜고 내 탐색기 S:\\로 동기화'}
                </button>
              )}
              {activeWorkRoomId && hasAuthenticatedHubAccountSession() && (
                <button
                  type="button"
                  onClick={async () => {
                    const targetRoomId = activeWorkRoomId;
                    const rmRes = await removeWorkRoomMemberOnServer({ roomId: targetRoomId });
                    if (rmRes.members) {
                      realtimeRef.current?.broadcastMembersUpdated(rmRes.members);
                    }
                    performKickedOrRemovedCleanup(targetRoomId, undefined, false);
                    showToast('초대받은 업무 공유방에서 나왔으며 내 기기의 해당 방 연결과 임시 캐시를 정리했습니다.');
                  }}
                  className="px-3 py-2 rounded-lg bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 text-[12px] font-semibold cursor-pointer shrink-0"
                >
                  이 업무방 나가기
                </button>
              )}
            </div>
          </div>
        )
      )}

      {(isWorkUnlocked || hasOwnExpiredHostVault) && (
        isMobileSettingsTab ? (
          /* 모바일 2번 탭 전용: [팀원 권한 · 드라이브 설정] — 문서 목록과 100% 분리된 전용 관리 화면 */
          <div className="flex flex-col gap-3.5">
            <div className="p-4 rounded-2xl bg-white border border-slate-300 shadow-sm flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[16.5px] text-slate-900 font-extrabold tracking-tight">
                  업무 공유방 연결 및 초대 관리
                </h2>
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-teal-800">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      docs.length > 0 || Boolean(getActiveHostTunnelSession()?.tunnelUrl) || isJoinedInvitedMember
                        ? 'bg-emerald-500'
                        : 'bg-slate-400'
                    }`}
                  />
                  {docs.length > 0 || Boolean(getActiveHostTunnelSession()?.tunnelUrl) || isJoinedInvitedMember
                    ? '직통 연결됨'
                    : '연결 확인 중'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col gap-1.5 text-[12px] text-slate-600 leading-relaxed">
                <div className="font-semibold text-slate-800 break-keep flex flex-wrap items-center justify-between gap-2">
                  {isJoinedInvitedMember ? (
                    <span>
                      {`${joinedInvitedRoom?.hostNickname || inviteMeta.hostNickname}님이 초대한 [${joinedInvitedRoom?.roomTitle || inviteMeta.roomTitle}]`}
                    </span>
                  ) : isEditingRoomTitle ? (
                    <div className="flex flex-wrap items-center gap-1.5 w-full">
                      <input
                        type="text"
                        maxLength={40}
                        value={roomTitleDraft}
                        onChange={(e) => setRoomTitleDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !savingRoomTitle) {
                            void handleSaveHostRoomTitle(roomTitleDraft);
                          } else if (e.key === 'Escape') {
                            setIsEditingRoomTitle(false);
                          }
                        }}
                        placeholder="예: 썬드림 디자인팀"
                        className="flex-1 min-w-[160px] px-2.5 py-1 rounded-md bg-white border border-teal-400 text-[12.5px] text-slate-900 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={savingRoomTitle || !roomTitleDraft.trim()}
                        onClick={() => void handleSaveHostRoomTitle(roomTitleDraft)}
                        className="px-2.5 py-1 rounded-md bg-teal-600 hover:bg-teal-700 disabled:opacity-45 text-white text-[11.5px] font-bold cursor-pointer"
                      >
                        {savingRoomTitle ? '저장 중' : '저장'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsEditingRoomTitle(false)}
                        className="px-2 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-300 text-slate-600 text-[11.5px] font-semibold cursor-pointer"
                      >
                        취소
                      </button>
                    </div>
                  ) : (
                    <>
                      <span>{hostRoomTitle || masterWorkPcName}</span>
                      {myRoomRole === 'host' && Boolean(activeWorkRoomId) && (
                        <button
                          type="button"
                          data-testid="edit-work-room-title-btn"
                          onClick={() => {
                            setRoomTitleDraft(hostRoomTitle || '우리팀 업무 공유방 (S:)');
                            setIsEditingRoomTitle(true);
                          }}
                          className="px-2 py-0.5 rounded-md bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-semibold cursor-pointer shrink-0"
                        >
                          ✏️ 팀 이름 변경
                        </button>
                      )}
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  {workPlan && PLAN_BADGE_LABELS[workPlan] ? (
                    <span className="text-teal-800 font-semibold">✓ {PLAN_BADGE_LABELS[workPlan]}</span>
                  ) : isWorkTrialActive && !isWorkPaidActive ? (
                    <span className="text-teal-800 font-semibold">
                      Team 무료체험 중 ({resolvedWorkTrialDaysLeft}일 남음)
                    </span>
                  ) : null}
                  <span>
                    · 팀원 {teamMembers.length}/{roomSeatLimit}명 · 공유 문서 {docs.length}건
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  {myRoomRole !== 'host' && isWorkUnlocked ? (
                    <span
                      data-testid="work-my-role-live-badge"
                      className="font-semibold text-slate-800"
                    >
                      내 권한: {myRoomRole === 'viewer' ? '읽기·다운로드 전용' : '편집·업로드 허용'}
                    </span>
                  ) : (
                    <span className="font-semibold text-slate-800">내 역할: 방장 (관리자)</span>
                  )}
                  <span className="text-slate-500">· 현장·증빙 사진 AI 분석 (얼굴 인식키 제외)</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {myRoomRole === 'host' && !isJoinedInvitedMember && (
                  <button
                    type="button"
                    onClick={() => void handleCopyWorkInviteLink()}
                    className={`flex-1 min-w-[160px] py-2.5 px-3.5 rounded-lg text-[12.5px] font-bold cursor-pointer text-center transition-colors ${
                      inviteCopied
                        ? 'bg-slate-900 text-white'
                        : 'bg-teal-600 hover:bg-teal-700 text-white shadow-xs'
                    }`}
                  >
                    {inviteCopied ? '✓ 업무방 초대 링크 복사됨!' : '팀원 초대 링크 복사'}
                  </button>
                )}
                {isJoinedInvitedMember && activeWorkRoomId && hasAuthenticatedHubAccountSession() && (
                  <button
                    type="button"
                    onClick={async () => {
                      const targetRoomId = activeWorkRoomId;
                      const rmRes = await removeWorkRoomMemberOnServer({ roomId: targetRoomId });
                      if (rmRes.members) {
                        realtimeRef.current?.broadcastMembersUpdated(rmRes.members);
                      }
                      performKickedOrRemovedCleanup(targetRoomId, undefined, false);
                      showToast('초대받은 업무 공유방에서 나왔으며 내 기기의 해당 방 연결과 임시 캐시를 정리했습니다.');
                    }}
                    className="py-2.5 px-3.5 rounded-lg bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 text-[12px] font-semibold cursor-pointer shrink-0"
                  >
                    이 업무방 나가기
                  </button>
                )}
              </div>
            </div>

            <div className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-300 shadow-sm flex flex-col gap-3.5">
              <WorkLoungeHostAdminPanels
                showBackupManager={isWorkUnlocked}
                hostTunnelStatus={hostTunnelStatus}
                masterWorkPcName={masterWorkPcName}
                driveTargetPath={driveTargetPath}
                onPickCustomWorkFolder={handlePickCustomWorkFolder}
                onMigrateGoogleDriveToLocalFolder={handleMigrateGoogleDriveToLocalFolder}
                onImportFromGoogleDriveFolder={handleImportFromGoogleDriveFolder}
                onApplyCustomWorkFolderPath={handleApplyCustomWorkFolderPath}
                onResetDefaultWorkFolder={handleResetDefaultWorkFolder}
                backupServers={backupServers}
                backupVersions={backupVersions}
                backupLowDiskMsg={backupLowDiskMsg}
                currentUserEmail={merlinAuth?.email || ''}
                lastBackupSyncedAt={lastBackupSyncedAt}
                lastBackupSyncedCount={lastBackupSyncedCount}
                newBackupServerName={newBackupServerName}
                setNewBackupServerName={setNewBackupServerName}
                localBackupDir={localBackupDir}
                setLocalBackupDir={setLocalBackupDir}
                isMobileOrStore={isMobileOrStore}
                syncingBackupNow={syncingBackupNow}
                handleSaveBackupServerConfig={handleSaveBackupServerConfig}
                handleRunBackupSyncNow={handleRunBackupSyncNow}
                onPromoteBackupPcToMaster={handlePromoteBackupPcToMaster}
                onRestoreBackupVersion={handleRestoreBackupVersion}
                onRefreshBackupVersions={handleRefreshBackupVersions}
                showMemberPermissions={isWorkUnlocked}
                teamMembers={teamMembers}
                roomSeatLimit={roomSeatLimit}
                isStoreAppMode={isStoreAppMode}
                myRoomRole={myRoomRole}
                activeWorkRoomId={activeWorkRoomId}
                setServerMembers={setServerMembers}
                onMarkMemberMutation={markMemberMutation}
                onInviteTokenRotated={handleInviteTokenRotated}
                onPersistMembersCache={(nextMembers) => {
                  if (activeWorkRoomId && merlinAuth?.email) {
                    saveCachedServerMembers(activeWorkRoomId, nextMembers, merlinAuth.email);
                  }
                }}
                onBroadcastMembersUpdated={(nextMembers) => {
                  realtimeRef.current?.broadcastMembersUpdated(nextMembers);
                }}
                showToast={showToast}
                workDisplayName={workDisplayName}
                actorNickname={actorNickname}
                editingDisplayName={editingDisplayName}
                setEditingDisplayName={setEditingDisplayName}
                displayNameDraft={displayNameDraft}
                setDisplayNameDraft={setDisplayNameDraft}
                handleSaveWorkDisplayName={handleSaveWorkDisplayName}
                requireHostApproval={requireHostApproval}
                togglingHostApproval={togglingHostApproval}
                onToggleRequireHostApproval={handleToggleRequireHostApproval}
                onSaveWorkMemberProfile={handleSaveWorkMemberProfile}
              />
            </div>
          </div>
        ) : (
        <>
      {/* 1. 헤더 + 읽기 전용 평면 상태 바 + 명확한 직사각 액션 버튼 + 검색창 + 폴더 필터 */}
      <div className="p-3.5 sm:p-5 rounded-2xl bg-white border border-slate-300 shadow-sm flex flex-col gap-3">
        {/* Zone 1: 제목(팀 이름 + 방장 인라인 팀 이름 변경) + 평면 상태 정보 바 */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {!isJoinedInvitedMember && isEditingRoomTitle ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="text"
                  maxLength={40}
                  value={roomTitleDraft}
                  onChange={(e) => setRoomTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !savingRoomTitle) {
                      void handleSaveHostRoomTitle(roomTitleDraft);
                    } else if (e.key === 'Escape') {
                      setIsEditingRoomTitle(false);
                    }
                  }}
                  placeholder="예: 썬드림 디자인팀"
                  autoFocus
                  className="min-w-[200px] sm:min-w-[240px] px-3 py-1.5 rounded-lg bg-white border border-teal-500 text-[14px] font-bold text-slate-900 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={savingRoomTitle || !roomTitleDraft.trim()}
                  onClick={() => void handleSaveHostRoomTitle(roomTitleDraft)}
                  className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-45 text-white text-[12px] font-bold cursor-pointer"
                >
                  {savingRoomTitle ? '저장 중' : '저장'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditingRoomTitle(false)}
                  className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-600 text-[12px] font-semibold cursor-pointer"
                >
                  취소
                </button>
              </div>
            ) : (
              <>
                <h2 className="text-[17px] sm:text-[20px] md:text-[21px] text-slate-900 font-extrabold tracking-tight break-keep">
                  {isJoinedInvitedMember
                    ? joinedInvitedRoom?.roomTitle || inviteMeta.roomTitle || '사무실 업무 문서·현장사진함 (S:\\)'
                    : hostRoomTitle || '우리팀 업무 공유방 (S:)'}
                </h2>
                {!isJoinedInvitedMember && myRoomRole === 'host' && Boolean(activeWorkRoomId) && (
                  <button
                    type="button"
                    data-testid="pc-edit-work-room-title-btn"
                    onClick={() => {
                      setRoomTitleDraft(hostRoomTitle || '우리팀 업무 공유방 (S:)');
                      setIsEditingRoomTitle(true);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11.5px] font-semibold cursor-pointer shrink-0"
                  >
                    ✏️ 팀 이름 변경
                  </button>
                )}
              </>
            )}
          </div>

          <div className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200/90 text-[11.5px] sm:text-[12px] text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5 leading-snug">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isZCoreConnected && sDriveMounted
                    ? 'bg-emerald-500'
                    : docs.length > 0 || Boolean(getActiveHostTunnelSession()?.tunnelUrl) || isJoinedInvitedMember
                    ? 'bg-teal-500'
                    : 'bg-slate-400'
                }`}
              />
              {isZCoreConnected
                ? sDriveMounted
                  ? 'S:\\ 마운트 완료'
                  : 'S:\\ 미연결(원본 보존)'
                : docs.length > 0 || Boolean(getActiveHostTunnelSession()?.tunnelUrl) || isJoinedInvitedMember
                ? '방장 PC 직통 연결됨'
                : '방장 PC 연결 확인 중'}
            </span>
            {workPlan && PLAN_BADGE_LABELS[workPlan] && (
              <span className="text-teal-800 font-semibold">
                · ✓ {PLAN_BADGE_LABELS[workPlan]}
              </span>
            )}
            {isWorkTrialActive && !isWorkPaidActive && (
              <span className="text-teal-800 font-semibold">
                · Team 무료체험 ({resolvedWorkTrialDaysLeft}일 남음 · 정원 {roomSeatLimit}인)
              </span>
            )}
            <span>
              · 팀원 {teamMembers.length}/{roomSeatLimit}명 · 문서 {docs.length}건
            </span>
            {myRoomRole !== 'host' && isWorkUnlocked && (
              <span
                data-testid="work-my-role-live-badge"
                className="font-semibold text-slate-800"
              >
                · 내 권한: {myRoomRole === 'viewer' ? '읽기·다운로드 전용' : '편집·업로드 허용'}
              </span>
            )}
            {!isMobileLayout && (
              <span className="text-slate-500">
                · 현장·증빙 사진 AI 분석 (얼굴 인식키 제외)
              </span>
            )}
          </div>
        </div>

        {/* Zone 2: 핵심 작업 버튼 (모바일은 2열 핵심 버튼만 깔끔 배치 / PC는 핵심 작업 + 보조 관리 줄 분리) */}
        {isMobileLayout ? (
          <div className="flex flex-col gap-2">
            <div className={`grid gap-2 ${myRoomRole === 'host' && !isJoinedInvitedMember ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <button
                type="button"
                disabled={uploadingFiles}
                onClick={() => fileInputRef.current?.click()}
                className="py-2.5 px-3 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12.5px] font-bold cursor-pointer flex items-center justify-center gap-1.5 shadow-xs disabled:opacity-50 transition-colors"
              >
                <span>{uploadingFiles ? (uploadProgressPct > 0 ? `업로드 중... ${uploadProgressPct}%` : '업로드 중...') : '+ 업무 파일 추가'}</span>
              </button>
              {myRoomRole === 'host' && !isJoinedInvitedMember && (
                <button
                  type="button"
                  onClick={() => void handleCopyWorkInviteLink()}
                  className={`py-2.5 px-3 rounded-lg border text-[12.5px] font-semibold cursor-pointer flex items-center justify-center gap-1 transition-colors ${
                    inviteCopied
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-800'
                  }`}
                >
                  <span className="truncate">
                    {inviteCopied ? '✓ 초대 링크 복사됨!' : '팀원 초대 링크 복사'}
                  </span>
                </button>
              )}
            </div>
            {uploadSuccessBanner && (
              <div
                data-testid="work-upload-success-banner"
                className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-900 text-[12px] font-semibold flex items-center justify-between gap-2"
              >
                <span className="break-keep">{uploadSuccessBanner}</span>
                <button
                  type="button"
                  onClick={() => setUploadSuccessBanner('')}
                  className="text-emerald-700 hover:text-emerald-950 px-1 shrink-0 cursor-pointer"
                  aria-label="알림 닫기"
                >
                  ✕
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {!isMobileOrStore && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleOpenGhostSearchWindow()}
                    className="px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12.5px] font-bold cursor-pointer flex items-center gap-1.5 shadow-xs transition-colors"
                    title="독립 귀신검색창을 띄워 S: 드라이브 계약서·견적서·한글(HWP) 본문을 열지 않고 바로 검색합니다 (바탕화면·탐색기 빈 공간 Ctrl+0 1회와 동일)"
                  >
                    <span>귀신검색창으로 S: 문서 1초 검색</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenSDriveExplorer()}
                    className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[12.5px] font-semibold cursor-pointer flex items-center gap-1 transition-colors"
                  >
                    <span>탐색기 S:\ 열기</span>
                  </button>
                </>
              )}

              {(!isZCoreConnected || isMobileOrStore) && (
                <button
                  type="button"
                  disabled={uploadingFiles}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-lg bg-white hover:bg-teal-50 border border-teal-600 text-teal-800 text-[12.5px] font-bold cursor-pointer flex items-center gap-1 disabled:opacity-50 transition-colors"
                >
                  <span>{uploadingFiles ? (uploadProgressPct > 0 ? `⏳ 업로드 중... ${uploadProgressPct}%` : '⏳ 업로드 중...') : '+ 업무 파일 추가'}</span>
                </button>
              )}

              {myRoomRole === 'host' && !isJoinedInvitedMember && (
                <button
                  type="button"
                  onClick={() => void handleCopyWorkInviteLink()}
                  className={`px-3.5 py-2 rounded-lg border text-[12.5px] font-semibold cursor-pointer flex items-center gap-1 transition-colors ${
                    inviteCopied
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-800'
                  }`}
                >
                  <span>{inviteCopied ? '✓ 업무방 초대 링크 복사됨!' : '팀원 초대 링크 복사'}</span>
                </button>
              )}
            </div>
            {uploadSuccessBanner && (
              <div
                data-testid="work-upload-success-banner"
                className="px-3.5 py-2 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-900 text-[12.5px] font-semibold flex items-center justify-between gap-2"
              >
                <span className="break-keep">{uploadSuccessBanner}</span>
                <button
                  type="button"
                  onClick={() => setUploadSuccessBanner('')}
                  className="text-emerald-700 hover:text-emerald-950 px-1 shrink-0 cursor-pointer"
                  aria-label="알림 닫기"
                >
                  ✕
                </button>
              </div>
            )}

            <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
              <span className="text-[11.5px] font-semibold text-slate-400 mr-1 select-none">
                관리 · 폴더 설정
              </span>
              <button
                type="button"
                onClick={() => setShowMemberPermissions((v) => !v)}
                className={`px-2.5 py-1.5 rounded-md border text-[12px] font-semibold cursor-pointer flex items-center gap-1 transition-colors ${
                  showMemberPermissions
                    ? 'bg-slate-800 text-white border-slate-800'
                    : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                }`}
              >
                <span>팀원 관리 &amp; S: 연결 ({teamMembers.filter((m) => m.role === 'host' || m.approvalStatus !== 'pending').length}/{roomSeatLimit}명)</span>
                {myRoomRole === 'host' &&
                  teamMembers.some((m) => m.role !== 'host' && m.approvalStatus === 'pending') && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10.5px] font-extrabold leading-none">
                      대기 {teamMembers.filter((m) => m.role !== 'host' && m.approvalStatus === 'pending').length}
                    </span>
                  )}
                <span>{showMemberPermissions ? '▴' : '▾'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowBackupManager((v) => !v)}
                className={`px-2.5 py-1.5 rounded-md border text-[12px] font-semibold cursor-pointer flex items-center gap-1 transition-colors ${
                  showBackupManager
                    ? 'bg-slate-800 text-white border-slate-800'
                    : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                }`}
              >
                <span>백업 PC · 예비 서버 ({backupServers.length}/2대)</span>
                <span>{showBackupManager ? '▴' : '▾'}</span>
              </button>

              {!isMobileOrStore && myRoomRole === 'host' && !isJoinedInvitedMember && (
                <>
                  <button
                    type="button"
                    onClick={() => void handlePickCustomWorkFolder()}
                    title="네이버 MYBOX·구글 드라이브(G:\내 드라이브\...) 하위 폴더나 기존 회사 폴더를 선택해 S: 드라이브로 그대로 연결합니다"
                    className="px-2.5 py-1.5 rounded-md bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-[12px] font-medium cursor-pointer flex items-center gap-1 transition-colors"
                  >
                    <span>업무 폴더 변경 (G: 연결)</span>
                  </button>
                  {isGoogleDriveTargetPath ? (
                    <button
                      type="button"
                      onClick={() => void handleMigrateGoogleDriveToLocalFolder()}
                      title="윈도우 탐색기 복사 시 '잘못된 MS-DOS 함수'로 막히는 구글 시트(.gsheet)·문서(.gdoc)까지 내 PC 로컬 폴더로 통째 복사한 뒤 S: 드라이브를 무중단 전환합니다"
                      className="px-2.5 py-1.5 rounded-md bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 text-[12px] font-semibold cursor-pointer flex items-center gap-1 transition-colors"
                    >
                      <span>로컬 폴더로 통째 복사·전환 (.gsheet 포함)</span>
                    </button>
                  ) : !driveTargetPath.includes('업무공유폴더_S') ? (
                    <button
                      type="button"
                      onClick={() => void handleImportFromGoogleDriveFolder()}
                      title="윈도우 탐색기에서 복사가 안 되던 구글 드라이브의 .gsheet·.gdoc 파일과 문서를 현재 로컬 폴더(S:\)로 한 번에 가져옵니다"
                      className="px-2.5 py-1.5 rounded-md bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 text-[12px] font-semibold cursor-pointer flex items-center gap-1 transition-colors"
                    >
                      <span>구글 드라이브 파일·시트 가져오기 (.gsheet 포함)</span>
                    </button>
                  ) : null}
                </>
              )}

              {!isMobileOrStore && isGoogleDriveTargetPath && googleDriveWebOpenUrl && (
                <button
                  type="button"
                  onClick={() =>
                    window.open(googleDriveWebOpenUrl, '_blank', 'noopener,noreferrer')
                  }
                  title="구글 드라이브 프로그램 정책상 새 구글 시트(.gsheet)·문서(.gdoc)는 윈도우 탐색기 우클릭 대신 구글 드라이브 웹에서 [+ 신규]로 만들면 S:\ 폴더에 자동 반영됩니다"
                  className="px-2.5 py-1.5 rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[12px] font-semibold cursor-pointer flex items-center gap-1 transition-colors"
                >
                  <span>구글 드라이브 웹 폴더 열기 ↗</span>
                </button>
              )}

              {!isMobileOrStore && myRoomRole === 'host' && !isJoinedInvitedMember && (
                <button
                  type="button"
                  onClick={() => void handleToggleNightPowerSave()}
                  className={`px-2.5 py-1.5 rounded-md border text-[12px] font-medium cursor-pointer flex items-center gap-1 transition-colors ${
                    nightPowerSaveEnabled
                      ? 'bg-indigo-600 text-white border-indigo-600 font-semibold'
                      : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                  }`}
                  title="퇴근·취침 시 모니터 전원만 끄고 방장 PC 본체와 S: 드라이브 직통 터널은 24시간 깨어 있게 유지합니다"
                >
                  <span>
                    {nightPowerSaveEnabled
                      ? '야간·퇴근 초절전 가동 중 (해제)'
                      : '야간·퇴근 초절전 모드'}
                  </span>
                </button>
              )}

              {myRoomRole === 'host' && !isJoinedInvitedMember && activeWorkRoomId && (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteFarewellInput('');
                    setShowDeleteWorkRoomModal(true);
                  }}
                  className="px-2.5 py-1.5 rounded-md bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-[12px] font-semibold cursor-pointer flex items-center gap-1 transition-colors"
                  title="이 업무 공유 팀을 삭제합니다 (각자 PC·기기에 저장된 원본 파일은 절대 삭제되지 않습니다)"
                >
                  <span>🗑️ 팀 삭제</span>
                </button>
              )}
            </div>
          </div>
        )}

        {!isMobileOrStore && (isZCoreConnected || sDriveMounted) && sDriveMounted && driveTargetPath && (
          <div className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-slate-600">
            <span className="font-mono truncate max-w-full">
              현재 S:\ 연결 원본 폴더: <strong className="text-slate-800">{driveTargetPath}</strong>
            </span>
            {isGoogleDriveTargetPath && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-teal-700 font-medium break-keep">
                  탐색기 [내 PC]에서는 &lsquo;구글계정 - Google Drive (S:)&rsquo;로 표시되며, 새 구글 시트·문서는 탐색기 우클릭 대신 [구글 드라이브 웹 폴더 열기 ↗] → [+ 신규]에서 만들면 S:\에 자동 반영됩니다.
                </span>
                {googleDriveWebOpenUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      window.open(googleDriveWebOpenUrl, '_blank', 'noopener,noreferrer')
                    }
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer shrink-0"
                  >
                    구글 드라이브 웹 폴더 열기 ↗
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* 🌙 퇴근·취침 시 실행되는 야간 초절전 모드 안내 메시지 */}
        {nightSleepBannerPhase !== 'hidden' && (
          <div
            className={`p-4 rounded-xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-3 transition-opacity duration-[1800ms] ${
              nightSleepBannerPhase === 'fading' ? 'opacity-0' : 'opacity-100'
            }`}
          >
            <div className="flex flex-col gap-1">
              <span className="text-[14.5px] text-indigo-950 font-bold">
                야간·퇴근 초절전 모드가 켜졌습니다 — 편히 퇴근하세요!
              </span>
              <span className="text-[12px] text-indigo-900/90 break-keep">
                ✓ 본체 절전(수면) 방지 적용 완료 · ✓ S: 드라이브 24시간 직통 연결 유지(월 전기료 약 1,800원) ·{' '}
                <strong className="text-indigo-950">
                  모니터 전원만 절전으로 꺼지며 마우스를 움직이면 언제든 다시 켜집니다.
                </strong>
              </span>
            </div>
          </div>
        )}

        {!isMobileLayout && (
          <WorkLoungeHostAdminPanels
            showBackupManager={showBackupManager && isWorkUnlocked}
            hostTunnelStatus={hostTunnelStatus}
            masterWorkPcName={masterWorkPcName}
            driveTargetPath={driveTargetPath}
            onPickCustomWorkFolder={handlePickCustomWorkFolder}
            onMigrateGoogleDriveToLocalFolder={handleMigrateGoogleDriveToLocalFolder}
            onImportFromGoogleDriveFolder={handleImportFromGoogleDriveFolder}
            onApplyCustomWorkFolderPath={handleApplyCustomWorkFolderPath}
            onResetDefaultWorkFolder={handleResetDefaultWorkFolder}
            backupServers={backupServers}
            backupVersions={backupVersions}
            backupLowDiskMsg={backupLowDiskMsg}
            currentUserEmail={merlinAuth?.email || ''}
            lastBackupSyncedAt={lastBackupSyncedAt}
            lastBackupSyncedCount={lastBackupSyncedCount}
            newBackupServerName={newBackupServerName}
            setNewBackupServerName={setNewBackupServerName}
            localBackupDir={localBackupDir}
            setLocalBackupDir={setLocalBackupDir}
            isMobileOrStore={isMobileOrStore}
            syncingBackupNow={syncingBackupNow}
            handleSaveBackupServerConfig={handleSaveBackupServerConfig}
            handleRunBackupSyncNow={handleRunBackupSyncNow}
            onPromoteBackupPcToMaster={handlePromoteBackupPcToMaster}
            onRestoreBackupVersion={handleRestoreBackupVersion}
            onRefreshBackupVersions={handleRefreshBackupVersions}
            showMemberPermissions={showMemberPermissions && isWorkUnlocked}
            teamMembers={teamMembers}
            roomSeatLimit={roomSeatLimit}
            isStoreAppMode={isStoreAppMode}
            myRoomRole={myRoomRole}
            activeWorkRoomId={activeWorkRoomId}
            setServerMembers={setServerMembers}
            onMarkMemberMutation={markMemberMutation}
            onInviteTokenRotated={handleInviteTokenRotated}
            onPersistMembersCache={(nextMembers) => {
              if (activeWorkRoomId && merlinAuth?.email) {
                saveCachedServerMembers(activeWorkRoomId, nextMembers, merlinAuth.email);
              }
            }}
            onBroadcastMembersUpdated={(nextMembers) => {
              realtimeRef.current?.broadcastMembersUpdated(nextMembers);
            }}
            showToast={showToast}
            workDisplayName={workDisplayName}
            actorNickname={actorNickname}
            editingDisplayName={editingDisplayName}
            setEditingDisplayName={setEditingDisplayName}
            displayNameDraft={displayNameDraft}
            setDisplayNameDraft={setDisplayNameDraft}
            handleSaveWorkDisplayName={handleSaveWorkDisplayName}
            requireHostApproval={requireHostApproval}
            togglingHostApproval={togglingHostApproval}
            onToggleRequireHostApproval={handleToggleRequireHostApproval}
            onSaveWorkMemberProfile={handleSaveWorkMemberProfile}
          />
        )}

        {/* Zone 3: PC 엔진 연결 PC 웹은 관리·설정 전용 심플 안내 / 모바일(앱·웹) 및 외부 임시 PC는 마이박스형 검색·파일 목록 */}
        {!isMobileOrStore && isZCoreConnected ? (
          <div
            data-testid="work-pc-simple-management-card"
            className="mt-1 p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13.5px] font-bold text-slate-900">
                  PC에서는 탐색기(S:\)와 귀신검색창(Ctrl+0)에서 바로 작업하세요
                </span>
                <span className="px-2 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-semibold">
                  공유 문서 {docs.length}건 동기화 중
                </span>
              </div>
              <p className="text-[12px] text-slate-600 leading-relaxed break-keep">
                파일 열기·편집·삭제는 윈도우 탐색기 <strong className="font-mono text-slate-800">S:\</strong>에서, 본문 1초 검색은 어디서나 <strong className="font-mono text-slate-800">Ctrl+0</strong> 귀신검색창에서 바로 처리됩니다. 이 PC 웹 화면은 팀원 초대·권한·폴더·백업 설정 전용입니다.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleOpenSDriveExplorer()}
                className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[12px] font-semibold cursor-pointer transition-colors"
              >
                탐색기 S:\ 바로 열기
              </button>
              <button
                type="button"
                onClick={() => void handleOpenGhostSearchWindow()}
                className="px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer transition-colors"
              >
                귀신검색창 열기
              </button>
            </div>
          </div>
        ) : (
        <div className="flex flex-col gap-2.5 pt-0.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className={`${
                isMobileLayout ? 'w-full grid grid-cols-2' : 'inline-flex items-center'
              } p-1 rounded-lg bg-slate-100 border border-slate-200 gap-1`}
            >
              <button
                type="button"
                onClick={() => {
                  setViewMode('semantic');
                  setSelectedFolderId('all');
                }}
                className={`px-3 py-1.5 rounded-md text-[12px] cursor-pointer transition-colors text-center ${
                  viewMode === 'semantic'
                    ? 'bg-white text-slate-900 border border-slate-200/80 shadow-xs font-bold'
                    : 'text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                본문·표 내용 검색 ({docs.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('explorer')}
                className={`px-3 py-1.5 rounded-md text-[12px] cursor-pointer transition-colors text-center ${
                  viewMode === 'explorer'
                    ? 'bg-white text-slate-900 border border-slate-200/80 shadow-xs font-bold'
                    : 'text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                폴더별 보기 (S:\)
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = searchQuery.trim();
                if (trimmed) {
                  setRecentSearches(pushRecentSearch(trimmed));
                  setIsSidePeekOpen(true);
                }
              }}
              className="flex items-center gap-2 bg-slate-50 focus-within:bg-white border border-slate-300 focus-within:border-teal-600 rounded-xl px-3.5 py-2.5 transition-colors"
            >
              <span className="material-symbols-outlined text-slate-400 text-[18px] select-none shrink-0">
                search
              </span>
              <input
                type="search"
                enterKeyHint="search"
                value={searchQuery}
                onFocus={() => {
                  setRecentSearches(loadRecentSearches());
                }}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (e.target.value.trim()) setIsSidePeekOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (e.ctrlKey && !isMobileOrStore) {
                      e.preventDefault();
                      void handleOpenGhostSearchWindow();
                    } else if (searchQuery.trim()) {
                      setRecentSearches(pushRecentSearch(searchQuery.trim()));
                      setIsSidePeekOpen(true);
                    }
                  }
                }}
                placeholder={
                  isMobileOrStore
                    ? '계약서 조항, 견적서·엑셀 문서, 시공 사진 검색'
                    : '계약서 조항, 견적서·엑셀 문서, 한글(HWP), 현장 시공 사진 검색... (얼굴 인식키 제외 · 바탕화면/S: 탐색기 빈 곳 Ctrl+0 1회로도 즉시 검색)'
                }
                className="w-full bg-transparent text-slate-900 placeholder-slate-400 text-[13.5px] focus:outline-none"
              />
              {searchQuery && (
                <>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="text-slate-500 hover:text-slate-900 text-[11.5px] font-semibold shrink-0 cursor-pointer"
                  >
                    ✕
                  </button>
                  <button
                    type="submit"
                    className="px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11.5px] font-bold shrink-0 cursor-pointer"
                  >
                    검색
                  </button>
                </>
              )}
            </form>

            {recentSearches.length > 0 && (
              <div className="px-2.5 py-1.5 rounded-xl bg-slate-50/90 border border-slate-200/80 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <span className="text-[11px] font-semibold text-slate-400 shrink-0 select-none">
                  최근 검색
                </span>
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => {
                      setSearchQuery(term);
                      setRecentSearches(pushRecentSearch(term));
                      setIsSidePeekOpen(true);
                    }}
                    className="px-2.5 py-1 rounded-md bg-white hover:bg-teal-50 hover:text-teal-800 border border-slate-200/80 text-slate-700 text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    {term}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
            {(!isMobileOrStore || docs.length > 0) && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                {dynamicWorkFolders.map((folder) => {
                  const active = selectedFolderId === folder.id && viewMode === 'explorer';
                  const isAllActive =
                    folder.id === 'all' && (selectedFolderId === 'all' || viewMode === 'semantic');
                  const highlight = active || isAllActive;
                  const count = folder.count;
                  return (
                    <button
                      key={folder.id}
                      type="button"
                      onClick={() => {
                        setSelectedFolderId(folder.id);
                        setViewMode(folder.id === 'all' ? 'semantic' : 'explorer');
                      }}
                      className={`px-3 py-1.5 rounded-lg text-[11.5px] flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer border ${
                        highlight
                          ? 'bg-teal-600 text-white border-teal-600 font-bold'
                          : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200 font-medium'
                      }`}
                    >
                      <span>
                        {folder.id === 'all'
                          ? '전체 폴더'
                          : folder.id === 'root'
                          ? 'S:\\ 최상단'
                          : `${folder.name}`}
                      </span>
                      <span
                        className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                          highlight
                            ? 'bg-white/20 text-white font-semibold'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {dynamicQuickQueries.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-slate-500">
                <span>내 문서 키워드:</span>
                {dynamicQuickQueries.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      const nextQ = searchQuery === q ? '' : q;
                      setSearchQuery(nextQ);
                      if (nextQ) {
                        setViewMode('semantic');
                      }
                    }}
                    className={`underline cursor-pointer transition-colors ${
                      searchQuery === q
                        ? 'text-teal-700 font-bold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        )}
      </div>

      {(!isMobileOrStore && isZCoreConnected) ? null : (
      <WorkLoungeDocListAndSidePeek
        isSidePeekOpen={isSidePeekOpen}
        setIsSidePeekOpen={setIsSidePeekOpen}
        viewMode={viewMode}
        selectedFolderId={selectedFolderId}
        selectedFolderLabel={
          dynamicWorkFolders.find((f) => f.id === selectedFolderId)?.path || selectedFolderId
        }
        isInitialDocsLoading={docs.length === 0 && !hasCompletedFirstDocsFetch}
        filteredDocs={filteredDocs}
        selectedDoc={selectedDoc}
        setSelectedDocId={setSelectedDocId}
        isZCoreConnected={isZCoreConnected}
        isMobileOrStore={isMobileOrStore}
        fileInputRef={fileInputRef}
        handleOpenSDriveExplorer={handleOpenSDriveExplorer}
        openZCoreConnectModal={openZCoreConnectModal}
        searchQuery={searchQuery}
        activeWorkRoomId={activeWorkRoomId}
        inviteMeta={inviteMeta}
        myRoomRole={myRoomRole}
        actorNickname={actorNickname}
        merlinAuthEmail={merlinAuth?.email || undefined}
        inFlightDeletesRef={inFlightDeletesRef}
        mergeAndPersistTombstones={mergeAndPersistTombstones}
        remoteDocsRef={remoteDocsRef}
        localDocsRef={localDocsRef}
        setRemoteDocs={setRemoteDocs}
        setLocalDocs={setLocalDocs}
        setLastDeletedUndoItem={setLastDeletedUndoItem}
        realtimeRef={realtimeRef}
        showToast={showToast}
        docActionNotice={docActionNotice}
        setDocActionNotice={setDocActionNotice}
        isStoreAppMode={isStoreAppMode}
        isWorkPaidActive={isWorkPaidActive}
        activatePricingPlan={activatePricingPlan}
        setShowProModal={setShowProModal}
      />
      )}
        </>
        )
      )}
        </>
      )}
      {/* ➕ 상단 [팀 추가 +] 클릭 시 열리는 멀티 업무 공유 팀방 생성 모달 (최대 5개) */}
      {showCreateWorkRoomModal && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          onClick={() => {
            if (!creatingNewTeam) setShowCreateWorkRoomModal(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4 text-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="text-[18px]">👑</span>
                <h3 className="text-[16px] font-extrabold text-slate-900">새 업무 공유 팀방 추가</h3>
              </div>
              <button
                type="button"
                disabled={creatingNewTeam}
                onClick={() => setShowCreateWorkRoomModal(false)}
                className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[13px] font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
            <p className="text-[12.5px] text-slate-600 leading-relaxed break-keep">
              회사 팀·가족 문서·동창회 간부 등 용도별로 완전히 분리된 팀방을 최대 5개까지 만들 수 있습니다.
              팀 문패를 클릭하면 윈도우 탐색기 <strong className="text-slate-900">S: 드라이브</strong>가 선택한 팀 폴더로 0.5초 만에 자동 전환됩니다.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const cleanTitle = newTeamTitleInput.trim();
                if (!cleanTitle || creatingNewTeam) return;
                if (!isOwnWorkUnlocked) {
                  setShowCreateWorkRoomModal(false);
                  showToast('새 팀방을 만들려면 먼저 업무 공유 Team 구독 또는 30일 무료체험을 시작해 주세요.');
                  if (!isStoreAppMode) setShowProModal(true);
                  return;
                }
                setCreatingNewTeam(true);
                try {
                  const res = await ensureMyWorkRoomAndInvite({
                    roomTitle: cleanTitle,
                    hostNickname: actorNickname || '방장',
                    accountEmail: merlinAuth?.email || undefined,
                    createNew: true,
                  });
                  if (!res.ok || !res.roomId) {
                    showToast(res.message || '새 팀방 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.');
                    return;
                  }
                  const createdRoomId = res.roomId;
                  selectedWorkRoomIdRef.current = createdRoomId;
                  setJoinedInvitedRoom(null);
                  setMyRoomRole('host');
                  setHostRoomTitle(cleanTitle);
                  setActiveWorkRoomId(createdRoomId);
                  setAllServerWorkRooms((prev) => [
                    ...prev.filter((r) => r.roomId !== createdRoomId),
                    {
                      roomId: createdRoomId,
                      roomTitle: cleanTitle,
                      hostNickname: actorNickname || '방장',
                      hostEmail: merlinAuth?.email || '',
                      isHost: true,
                      role: 'host',
                      ownerUnlocked: true,
                      lockReason: null,
                      seatLimit: res.seatLimit || roomSeatLimit,
                    },
                  ]);
                  if (isZCoreConnected) {
                    const m = await mountWorkSDriveNative({
                      action: 'mount',
                      roomId: createdRoomId,
                      openExplorer: false,
                      accountEmail: merlinAuth?.email || undefined,
                    });
                    if (m.ok && m.targetDir) setDriveTargetPath(m.targetDir);
                    lastWorkFilesSigRef.current = '';
                    await syncRealWorkFiles(true);
                  }
                  setNewTeamTitleInput('');
                  setShowCreateWorkRoomModal(false);
                  showToast(`👑 '${cleanTitle}' 새 업무 공유 팀방이 생성되어 S: 드라이브에 연결되었습니다.`);
                } finally {
                  setCreatingNewTeam(false);
                }
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-[12px] font-bold text-slate-700 mb-1">
                  팀 이름 (상단 문패에 표시됩니다)
                </label>
                <input
                  type="text"
                  autoFocus
                  maxLength={40}
                  value={newTeamTitleInput}
                  onChange={(e) => setNewTeamTitleInput(e.target.value)}
                  placeholder="예: 영업팀, 동창회 간부, 우리집 가족문서"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 focus:bg-white border border-slate-300 focus:border-teal-600 text-[13.5px] text-slate-900 outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={creatingNewTeam}
                  onClick={() => setShowCreateWorkRoomModal(false)}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[12.5px] font-semibold cursor-pointer"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={creatingNewTeam || !newTeamTitleInput.trim()}
                  className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-[12.5px] font-bold cursor-pointer"
                >
                  {creatingNewTeam ? '생성 중...' : '팀방 만들기'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* 🗑️ 팀장 전용 [팀 삭제] 확인 모달 (6대 표준 룰: 원본 100% 보존 + 한마디 최대 200자 + 즉시 깔끔 삭제) */}
      {showDeleteWorkRoomModal && activeWorkRoomId && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          onClick={() => {
            if (!deletingWorkRoom) setShowDeleteWorkRoomModal(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4 text-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="text-[18px]">🗑️</span>
                <h3 className="text-[16px] font-extrabold text-slate-900">업무 공유 팀 삭제</h3>
              </div>
              <button
                type="button"
                disabled={deletingWorkRoom}
                onClick={() => setShowDeleteWorkRoomModal(false)}
                className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[13px] font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[12.5px] space-y-1">
              <div className="font-bold text-slate-900">
                대상 팀: {hostRoomTitle || '우리팀 업무 공유방'}
              </div>
              <div className="text-slate-600">
                참여 팀원 {teamMembers.length}명 · 공유 문서 {docs.length}건
              </div>
            </div>

            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-[12px] text-emerald-900 leading-relaxed break-keep">
              ✅ <strong>원본 파일 100% 안전 보존</strong>: 팀을 삭제하면 공유 연결과 S: 드라이브 마운트만 해제되며, <strong>각자 PC·기기에 저장된 원본 파일은 단 1개도 삭제되지 않습니다.</strong>
            </div>

            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">
                팀원들에게 남길 한마디 (선택 · 최대 200자)
              </label>
              <textarea
                rows={3}
                maxLength={200}
                value={deleteFarewellInput}
                onChange={(e) => setDeleteFarewellInput(e.target.value)}
                placeholder="예: 프로젝트가 마무리되어 공유방을 정리합니다. 모두 수고하셨습니다!"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 focus:bg-white border border-slate-300 focus:border-rose-500 text-[12.5px] text-slate-900 outline-none resize-none"
              />
              <div className="text-right text-[11px] text-slate-400 mt-0.5">
                {deleteFarewellInput.length}/200자
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingWorkRoom}
                onClick={() => setShowDeleteWorkRoomModal(false)}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[12.5px] font-semibold cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                disabled={deletingWorkRoom}
                onClick={async () => {
                  if (deletingWorkRoom) return;
                  const targetId = activeWorkRoomId;
                  const targetTitle = hostRoomTitle || '업무 공유 팀';
                  setDeletingWorkRoom(true);
                  try {
                    const res = await deleteWorkRoomOnServer({
                      roomId: targetId,
                      roomTitle: targetTitle,
                      farewellMessage: deleteFarewellInput,
                    });
                    if (!res.ok) {
                      showToast(res.message || '팀 삭제에 실패했습니다. 잠시 후 다시 시도해 주세요.');
                      return;
                    }
                    clearCachedMyWorkRoomMeta(merlinAuth?.email || undefined);
                    clearCachedHostTunnelEndpoint(targetId);
                    clearActiveHostTunnelSession();
                    const remaining = allServerWorkRooms.filter((r) => r.roomId !== targetId);
                    setAllServerWorkRooms(remaining);
                    setShowDeleteWorkRoomModal(false);
                    setDeleteFarewellInput('');

                    const nextRoom = remaining[0] || null;
                    if (nextRoom) {
                      selectedWorkRoomIdRef.current = nextRoom.roomId;
                      setActiveWorkRoomId(nextRoom.roomId);
                      setHostRoomTitle(nextRoom.roomTitle);
                      if (nextRoom.isHost) {
                        setJoinedInvitedRoom(null);
                        setMyRoomRole('host');
                        if (isZCoreConnected) {
                          const m = await mountWorkSDriveNative({
                            action: 'mount',
                            roomId: nextRoom.roomId,
                            openExplorer: false,
                            accountEmail: merlinAuth?.email || undefined,
                          });
                          if (m.ok && m.targetDir) setDriveTargetPath(m.targetDir);
                          lastWorkFilesSigRef.current = '';
                          await syncRealWorkFiles(true);
                        }
                      } else {
                        setJoinedInvitedRoom(nextRoom);
                        setMyRoomRole(nextRoom.role);
                      }
                    } else {
                      selectedWorkRoomIdRef.current = '';
                      setActiveWorkRoomId('');
                      setHostRoomTitle('');
                      setJoinedInvitedRoom(null);
                      setLocalDocs([]);
                      setRemoteDocs([]);
                      setServerMembers([]);
                      if (isZCoreConnected) {
                        await mountWorkSDriveNative({
                          action: 'unmount',
                          accountEmail: merlinAuth?.email || undefined,
                        });
                        setSDriveMounted(false);
                      }
                    }
                    showToast(`🗑️ '${targetTitle}' 팀을 삭제했습니다. 내 PC 원본 파일은 그대로 안전하게 보관됩니다.`);
                  } finally {
                    setDeletingWorkRoom(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-[12.5px] font-bold cursor-pointer"
              >
                {deletingWorkRoom ? '삭제 중...' : '팀 삭제 확정'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
