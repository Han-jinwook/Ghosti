import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  callGhostiServerBridge,
  ensureGhostiAuthedSupabaseClient,
  hasAuthenticatedHubAccountSession,
  supabase,
} from './supabaseClient';
import {
  isAndroidMobileBrowserOrApp,
  isCapacitorAndroidRuntime,
  isCapacitorIosRuntime,
  isIosMobileBrowserOrApp,
} from './ghostiMobileCareBridge';
import { getZCoreUrl, zCoreBridge } from './zCoreBridge';
import { fetchViaWebRtcOrHttpFallback } from './webrtcP2pTransport';

export interface WorkLoungeDocDto {
  id: string;
  relPath: string;
  folderId: string;
  folderPath: string;
  fileName: string;
  ext: string;
  byteSize: number;
  sizeLabel: string;
  updatedAt: string;
  fileMtimeIso: string;
  author: string;
  lockedBy: string | null;
  sha256: string;
  cacheSizeLabel: string;
  summaryTitle: string;
  matchedSnippet: string;
  tableHeaders: string[];
  tableRows: string[][];
  fullTextPreview: string;
  isImage?: boolean;
  imageBase64?: string;
  inlineSyncBase64?: string;
  hasCloudBlob?: boolean;
}

export interface WorkRoomInviteMeta {
  hasWorkInvite: boolean;
  roomId: string;
  inviteToken: string;
  hostNickname: string;
  roomTitle: string;
}

export interface WorkRoomPresenceMember {
  peerId: string;
  email?: string;
  nickname: string;
  role: 'host' | 'editor' | 'viewer';
  sDriveConnected: boolean;
  onlineAt: string;
}

export interface WorkBackupServerNodeDto {
  id: string;
  slot?: number;
  memberEmail?: string;
  label: string;
  role: string;
  status: string;
  freeGb?: number;
  lowSpace?: boolean;
  lastMirroredAt?: string;
  mirroredCount?: number;
  updatedAt?: string;
}

export interface WorkBackupVersionItemDto {
  versionId: string;
  relPath: string;
  fileName: string;
  savedAtIso: string;
  savedAtFormatted: string;
  size: number;
  sizeFormatted: string;
}

export interface WorkHostTunnelEndpointDto {
  tunnelUrl: string;
  accessKey: string;
  updatedAt?: string | null;
  masterServerName?: string;
  promotedMasterEmail?: string;
  backupServers?: WorkBackupServerNodeDto[];
}

export interface WorkRoomServerMemberDto {
  email: string;
  nickname: string;
  realName?: string;
  jobTitle?: string;
  approvalStatus?: 'approved' | 'pending';
  requestedAt?: string;
  role: 'master' | 'editor' | 'viewer';
  joinedAt?: string | null;
}

const GENERIC_WORK_PLACEHOLDER_NICKS = new Set([
  '초대 팀원',
  '초대팀원',
  '팀원',
  '방장(나)',
  '방장',
  '게스트',
  '익명',
  'anonymous',
  'guest',
  'member',
]);

export function isGenericWorkPlaceholderNickname(raw?: string | null): boolean {
  const clean = String(raw || '').trim();
  if (!clean) return true;
  return (
    GENERIC_WORK_PLACEHOLDER_NICKS.has(clean) ||
    GENERIC_WORK_PLACEHOLDER_NICKS.has(clean.toLowerCase())
  );
}

export function resolveCleanWorkClientNickname(
  explicitNick?: string | null,
  explicitEmail?: string | null
): string {
  const cand = String(explicitNick || '').trim();
  if (cand && !isGenericWorkPlaceholderNickname(cand)) {
    return cand.slice(0, 32);
  }
  const resolvedEmail = String(
    explicitEmail ||
      (typeof window !== 'undefined'
        ? localStorage.getItem('merlin_hub_user_email') ||
          localStorage.getItem('ghosti_hub_user_email') ||
          localStorage.getItem('userEmail') ||
          ''
        : '')
  )
    .trim()
    .toLowerCase();
  if (typeof window !== 'undefined') {
    try {
      // 1순위: 귀신비서(ghost_secretary_state_v1)에 현재 로그인 이메일 소유로 저장된 최신 별명
      const rawSec = localStorage.getItem('ghosti_ghost_secretary_state_v1');
      if (rawSec) {
        const parsedSec = JSON.parse(rawSec) as { ownerEmail?: string; nickname?: string };
        const secOwner = String(parsedSec?.ownerEmail || '').trim().toLowerCase();
        const secNick = String(parsedSec?.nickname || '').trim();
        if (
          secNick &&
          !isGenericWorkPlaceholderNickname(secNick) &&
          (!resolvedEmail || !secOwner || secOwner === resolvedEmail)
        ) {
          return secNick.slice(0, 32);
        }
      }
      // 2순위: 현재 계정의 프로필/허브 닉네임
      const savedHubEmail = (localStorage.getItem('ghosti_hub_user_email') || '').trim().toLowerCase();
      const savedHubNick = (localStorage.getItem('ghosti_hub_user_nickname') || '').trim();
      if (
        savedHubNick &&
        !isGenericWorkPlaceholderNickname(savedHubNick) &&
        (!resolvedEmail || !savedHubEmail || savedHubEmail === resolvedEmail)
      ) {
        return savedHubNick.slice(0, 32);
      }
      const rawUser =
        localStorage.getItem('merlin_hub_user') || localStorage.getItem('merlin_cached_user');
      if (rawUser) {
        const parsed = JSON.parse(rawUser) as { nickname?: string; email?: string };
        const cachedEmail = String(parsed?.email || '').trim().toLowerCase();
        const userNick = String(parsed?.nickname || '').trim();
        if (
          userNick &&
          !isGenericWorkPlaceholderNickname(userNick) &&
          (!resolvedEmail || !cachedEmail || cachedEmail === resolvedEmail)
        ) {
          return userNick.slice(0, 32);
        }
      }
    } catch {
      /* ignore */
    }
  }
  if (resolvedEmail && resolvedEmail.includes('@') && resolvedEmail !== 'anonymous') {
    return resolvedEmail.split('@')[0].slice(0, 32);
  }
  return '';
}

/**
 * 팀원 권한 및 S: 드라이브 연결 관리 카드 순서 고정 정렬 (F5·권한 변경 시 순서 변동 0%):
 * 1순위: 방장(role === 'master') 1번 고정
 * 2순위: 합류 시각(joinedAt) 오름차순
 * 3순위: 이메일(email) 사전순 오름차순
 */
export function sortWorkRoomServerMembers(
  members?: WorkRoomServerMemberDto[] | null
): WorkRoomServerMemberDto[] {
  if (!Array.isArray(members) || members.length === 0) return [];
  const dedup = new Map<string, WorkRoomServerMemberDto>();
  for (const m of members) {
    const cleanEmail = String(m?.email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) continue;
    const cleanReal = String(m.realName || '').trim().slice(0, 20);
    const cleanJob = String(m.jobTitle || '').trim().slice(0, 20);
    const cleanNick =
      cleanReal && cleanJob
        ? `${cleanReal} ${cleanJob}`
        : !isGenericWorkPlaceholderNickname(m.nickname)
        ? String(m.nickname).trim()
        : cleanEmail.split('@')[0];
    dedup.set(cleanEmail, {
      email: cleanEmail,
      nickname: cleanNick,
      ...(cleanReal ? { realName: cleanReal } : {}),
      ...(cleanJob ? { jobTitle: cleanJob } : {}),
      approvalStatus: m.approvalStatus === 'pending' ? 'pending' : 'approved',
      ...(m.requestedAt ? { requestedAt: m.requestedAt } : {}),
      role: m.role === 'master' ? 'master' : m.role === 'viewer' ? 'viewer' : 'editor',
      joinedAt: m.joinedAt || null,
    });
  }
  return Array.from(dedup.values()).sort((a, b) => {
    const aHost = a.role === 'master' ? 0 : 1;
    const bHost = b.role === 'master' ? 0 : 1;
    if (aHost !== bHost) return aHost - bHost;
    const aTs = a.joinedAt ? Date.parse(a.joinedAt) : NaN;
    const bTs = b.joinedAt ? Date.parse(b.joinedAt) : NaN;
    const aValid = Number.isFinite(aTs);
    const bValid = Number.isFinite(bTs);
    if (aValid && bValid && aTs !== bTs) return aTs - bTs;
    if (aValid !== bValid) return aValid ? -1 : 1;
    return a.email.localeCompare(b.email);
  });
}

export type WorkDeletedTombstoneMap = Record<string, { deletedAt: string; deletedBy?: string; relPath?: string }>;

const WORK_INVITE_SESSION_KEY = 'ghosti_active_work_room_invite_v1';
const MY_WORK_ROOM_CACHE_PREFIX = 'ghosti_my_work_room_meta_v2::';
const JOINED_WORK_ROOM_CACHE_PREFIX = 'ghosti_joined_work_room_meta_v1::';
const LOCAL_WORK_TOMBSTONES_PREFIX = 'ghosti_work_tombstones_v2::';
const PENDING_INVITED_VAULT_PURGE_PREFIX = 'ghosti_pending_invited_vault_purge_v1::';
const HOST_TUNNEL_ENDPOINT_CACHE_PREFIX = 'ghosti_work_tunnel_ep_v1::';
const LOCAL_WORK_MOUNT_META_PREFIX = 'ghosti_work_sdrive_mount_meta_v1::';

export interface CachedLocalWorkMountMeta {
  mounted: boolean;
  driveLetter?: string;
  targetDir: string;
}

export function readCachedLocalWorkMountMetaSync(
  accountEmail?: string
): CachedLocalWorkMountMeta | null {
  if (typeof window === 'undefined') return null;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (!scopeEmail || scopeEmail === 'anonymous') return null;
    const raw = localStorage.getItem(`${LOCAL_WORK_MOUNT_META_PREFIX}${scopeEmail}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedLocalWorkMountMeta>;
    if (typeof parsed?.mounted !== 'boolean') return null;
    return {
      mounted: parsed.mounted,
      driveLetter: parsed.driveLetter ? String(parsed.driveLetter).trim() : undefined,
      targetDir: String(parsed.targetDir || '').trim(),
    };
  } catch {
    return null;
  }
}

export function saveCachedLocalWorkMountMeta(
  meta: CachedLocalWorkMountMeta | null,
  accountEmail?: string
): void {
  if (typeof window === 'undefined') return;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (!scopeEmail || scopeEmail === 'anonymous') return;
    const key = `${LOCAL_WORK_MOUNT_META_PREFIX}${scopeEmail}`;
    if (!meta) {
      localStorage.removeItem(key);
      return;
    }
    localStorage.setItem(
      key,
      JSON.stringify({
        mounted: Boolean(meta.mounted),
        ...(meta.driveLetter ? { driveLetter: String(meta.driveLetter).trim() } : {}),
        targetDir: String(meta.targetDir || '').trim(),
      })
    );
  } catch {
    /* ignore */
  }
}

export function readCachedHostTunnelEndpointSync(
  roomId: string,
  accountEmail?: string
): WorkHostTunnelEndpointDto | null {
  if (typeof window === 'undefined' || !roomId) return null;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (!scopeEmail || scopeEmail === 'anonymous') return null;
    const raw = localStorage.getItem(`${HOST_TUNNEL_ENDPOINT_CACHE_PREFIX}${scopeEmail}::${roomId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WorkHostTunnelEndpointDto>;
    const cleanUrl = String(parsed?.tunnelUrl || '').trim().replace(/\/+$/, '');
    if (!cleanUrl) return null;
    return {
      tunnelUrl: cleanUrl,
      accessKey: String(parsed?.accessKey || '').trim(),
      masterServerName: parsed?.masterServerName,
      backupServers: Array.isArray(parsed?.backupServers) ? parsed.backupServers : undefined,
    };
  } catch {
    return null;
  }
}

export function clearCachedHostTunnelEndpoint(roomId: string, accountEmail?: string): void {
  if (typeof window === 'undefined' || !roomId) return;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (!scopeEmail || scopeEmail === 'anonymous') return;
    localStorage.removeItem(`${HOST_TUNNEL_ENDPOINT_CACHE_PREFIX}${scopeEmail}::${roomId}`);
  } catch {
    /* ignore */
  }
}

export interface HostTunnelSession {
  roomId: string;
  tunnelUrl: string;
  accessKey: string;
  masterServerName?: string;
  backupServers?: WorkBackupServerNodeDto[];
}

let activeHostTunnelSession: HostTunnelSession | null = null;

export function getActiveHostTunnelSession(): HostTunnelSession | null {
  return activeHostTunnelSession;
}

export function clearActiveHostTunnelSession(): void {
  activeHostTunnelSession = null;
}

export function markPendingInvitedVaultPurge(accountEmail?: string, roomId?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (!scopeEmail || scopeEmail === 'anonymous') return;
    localStorage.setItem(
      `${PENDING_INVITED_VAULT_PURGE_PREFIX}${scopeEmail}`,
      JSON.stringify({ roomId: roomId || '', markedAt: new Date().toISOString() })
    );
  } catch {
    /* ignore */
  }
}

export function consumePendingInvitedVaultPurge(accountEmail?: string): { pending: boolean; roomId: string } {
  if (typeof window === 'undefined') return { pending: false, roomId: '' };
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (!scopeEmail || scopeEmail === 'anonymous') return { pending: false, roomId: '' };
    const key = `${PENDING_INVITED_VAULT_PURGE_PREFIX}${scopeEmail}`;
    const raw = localStorage.getItem(key);
    if (!raw) return { pending: false, roomId: '' };
    localStorage.removeItem(key);
    const parsed = JSON.parse(raw) as { roomId?: string };
    return { pending: true, roomId: String(parsed?.roomId || '') };
  } catch {
    return { pending: false, roomId: '' };
  }
}

export function setActiveHostTunnelSession(
  roomId: string,
  tunnel?: Partial<WorkHostTunnelEndpointDto> | null
): void {
  const cleanRoom = (roomId || '').trim();
  const cleanUrl = (tunnel?.tunnelUrl || '').trim().replace(/\/+$/, '');
  const cleanKey = (tunnel?.accessKey || '').trim();
  if (!cleanRoom || !cleanUrl) {
    if (activeHostTunnelSession?.roomId === cleanRoom && !cleanUrl) {
      activeHostTunnelSession = null;
    }
    return;
  }
  activeHostTunnelSession = {
    roomId: cleanRoom,
    tunnelUrl: cleanUrl,
    accessKey: cleanKey,
    masterServerName: tunnel?.masterServerName,
    backupServers: tunnel?.backupServers,
  };
  if (typeof window !== 'undefined') {
    try {
      const scopeEmail = resolveCurrentWorkAccountEmail();
      if (scopeEmail && scopeEmail !== 'anonymous') {
        localStorage.setItem(
          `${HOST_TUNNEL_ENDPOINT_CACHE_PREFIX}${scopeEmail}::${cleanRoom}`,
          JSON.stringify({
            tunnelUrl: cleanUrl,
            accessKey: cleanKey,
            masterServerName: tunnel?.masterServerName,
            backupServers: tunnel?.backupServers,
          })
        );
      }
    } catch {
      /* ignore */
    }
  }
}

/**
 * [방 번호 필수 원칙 · 1 PC = 1 업무공유방]
 * 여러 업무방(방장 1 + 초대받은 방 N) 목록을 받을 때 '마지막 방'이 현재 방 터널을 덮어쓰지 않도록,
 * 현재 방과 다른 방의 터널 주소는 방 번호별 캐시에만 기록합니다.
 */
export function rememberHostTunnelForRoom(
  roomId: string,
  tunnel?: Partial<WorkHostTunnelEndpointDto> | null
): void {
  const cleanRoom = (roomId || '').trim();
  const cleanUrl = (tunnel?.tunnelUrl || '').trim().replace(/\/+$/, '');
  if (!cleanRoom || !cleanUrl) return;
  if (!activeHostTunnelSession || activeHostTunnelSession.roomId === cleanRoom) {
    setActiveHostTunnelSession(cleanRoom, tunnel);
    return;
  }
  if (typeof window === 'undefined') return;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail();
    if (scopeEmail && scopeEmail !== 'anonymous') {
      localStorage.setItem(
        `${HOST_TUNNEL_ENDPOINT_CACHE_PREFIX}${scopeEmail}::${cleanRoom}`,
        JSON.stringify({
          tunnelUrl: cleanUrl,
          accessKey: (tunnel?.accessKey || '').trim(),
          masterServerName: tunnel?.masterServerName,
          backupServers: tunnel?.backupServers,
        })
      );
    }
  } catch {
    /* ignore */
  }
}

/**
 * [SSOT] 방 번호로만 방장 PC 직통 터널을 찾습니다. 다른 방의 터널로 절대 대체하지 않습니다.
 * 1) 현재 세션(같은 방) → 2) 방 번호별 캐시 → 3) 서버 최신 상태(work_get_room_state)
 * forceRefresh=true 이면 1·2를 건너뛰고 서버에서 최신 주소를 다시 받습니다(터널 재기동·주소 회전 대응).
 */
export async function resolveHostTunnelForRoom(
  roomId: string | undefined,
  opts?: { forceRefresh?: boolean; preferServerFirst?: boolean }
): Promise<{ session: HostTunnelSession | null; source: string; reason?: string }> {
  const cleanRoom = (roomId || '').trim();
  if (!cleanRoom) {
    return { session: null, source: 'none', reason: 'ROOM_ID_MISSING' };
  }
  if (!opts?.forceRefresh && !opts?.preferServerFirst) {
    const cur = getActiveHostTunnelSession();
    if (cur?.roomId === cleanRoom && cur.tunnelUrl) {
      return { session: cur, source: 'active' };
    }
    const cachedEp = readCachedHostTunnelEndpointSync(cleanRoom);
    if (cachedEp?.tunnelUrl) {
      setActiveHostTunnelSession(cleanRoom, cachedEp);
      const afterCache = getActiveHostTunnelSession();
      if (afterCache?.roomId === cleanRoom) {
        return { session: afterCache, source: 'cache' };
      }
    }
  }
  if (hasAuthenticatedHubAccountSession()) {
    try {
      const fresh = await callGhostiServerBridge<{ hostTunnel?: WorkHostTunnelEndpointDto; reason?: string }>(
        'work_get_room_state',
        { roomId: cleanRoom }
      );
      if (fresh.ok && fresh.hostTunnel?.tunnelUrl) {
        setActiveHostTunnelSession(cleanRoom, fresh.hostTunnel);
        const afterServer = getActiveHostTunnelSession();
        if (afterServer?.roomId === cleanRoom) {
          return { session: afterServer, source: 'server' };
        }
      }
      if (!opts?.preferServerFirst) {
        return {
          session: null,
          source: 'server',
          reason: fresh.ok ? 'HOST_TUNNEL_NOT_REGISTERED' : fresh.reason || 'ROOM_STATE_FAILED',
        };
      }
    } catch (err) {
      if (!opts?.preferServerFirst) {
        return {
          session: null,
          source: 'server',
          reason: `ROOM_STATE_ERROR:${err instanceof Error ? err.message : String(err)}`.slice(0, 120),
        };
      }
    }
  }
  if (opts?.preferServerFirst && !opts?.forceRefresh) {
    const cur = getActiveHostTunnelSession();
    if (cur?.roomId === cleanRoom && cur.tunnelUrl) {
      return { session: cur, source: 'active-fallback' };
    }
    const cachedEp = readCachedHostTunnelEndpointSync(cleanRoom);
    if (cachedEp?.tunnelUrl) {
      setActiveHostTunnelSession(cleanRoom, cachedEp);
      const afterCache = getActiveHostTunnelSession();
      if (afterCache?.roomId === cleanRoom) {
        return { session: afterCache, source: 'cache-fallback' };
      }
    }
  }
  return {
    session: null,
    source: hasAuthenticatedHubAccountSession() ? 'server' : 'none',
    reason: hasAuthenticatedHubAccountSession() ? 'HOST_TUNNEL_NOT_REGISTERED' : 'NOT_AUTHENTICATED',
  };
}

/** 방장 PC Z-코어가 '자기 방 번호'와 대조할 수 있도록 모든 터널 요청 URL에 방 번호를 붙입니다(CORS 프리플라이트 영향 0). */
export function withWorkRoomQuery(url: string, roomId?: string | null): string {
  const cleanRoom = (roomId || '').trim();
  if (!cleanRoom) return url;
  return `${url}${url.includes('?') ? '&' : '?'}workRoom=${encodeURIComponent(cleanRoom)}`;
}

/** 로컬 Z-코어에 현재 사용자의 업무방 표시 이름·터널 정보·원격 팀원 잠금표를 전달해 탐색기(S:\)/귀신검색창 열기 충돌 안내창이 즉시 작동하도록 동기화합니다. */
export async function syncPeerWorkLocksToLocalEngine(opts: {
  roomId?: string;
  actorNickname?: string;
  isHost?: boolean;
  remoteLocks?: Record<string, string | null>;
}): Promise<void> {
  if (!zCoreBridge.isConnected) return;
  try {
    const cleanRoom = (opts.roomId || '').trim();
    const ep =
      cleanRoom && activeHostTunnelSession?.roomId === cleanRoom
        ? activeHostTunnelSession
        : cleanRoom
        ? readCachedHostTunnelEndpointSync(cleanRoom)
        : null;
    await fetchWithTimeout(
      getZCoreUrl('/__work/peer-locks'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          localSync: true,
          roomId: cleanRoom,
          ownerNickname: (opts.actorNickname || '').trim(),
          isHost: Boolean(opts.isHost),
          peerTunnelUrl: ep?.tunnelUrl || '',
          peerTunnelAccessKey: ep?.accessKey || '',
          remoteLocks: opts.remoteLocks || {},
        }),
      },
      3000
    );
  } catch {
    /* ignore */
  }
}

/** [디버그 원인 확인용] 업로드 등 터널 작업 실패 시 정확한 실패 지점을 서버에 기록합니다(화면 표시 X). */
export function reportWorkClientDiag(diag: Record<string, unknown>): void {
  try {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const cap = (typeof window !== 'undefined'
      ? (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } }).Capacitor
      : undefined);
    const platform =
      typeof cap?.getPlatform === 'function'
        ? cap.getPlatform()
        : /Android/i.test(ua)
        ? 'android-web'
        : /iPhone|iPad|iPod/i.test(ua)
        ? 'ios-web'
        : 'desktop-web';
    const payload = JSON.stringify({
      roomId: String(diag.roomId || ''),
      diag: {
        ...diag,
        platform,
        native: typeof cap?.isNativePlatform === 'function' ? cap.isNativePlatform() : false,
        authed: hasAuthenticatedHubAccountSession(),
        online: typeof navigator !== 'undefined' ? navigator.onLine : null,
        connection:
          typeof navigator !== 'undefined'
            ? (navigator as unknown as { connection?: { effectiveType?: string } }).connection?.effectiveType || ''
            : '',
      },
    });
    void fetch('https://ghosti.sundreamer.app/api/work-client-diag', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    }).catch(() => null);
  } catch {
    /* ignore */
  }
}

export function resolveCurrentWorkAccountEmail(explicitEmail?: string): string {
  const clean = (explicitEmail || '').trim().toLowerCase();
  if (clean && clean !== 'anonymous') return clean;
  if (typeof window !== 'undefined') {
    try {
      const directKeys = ['ghosti_hub_user_email', 'userEmail', 'merlin_hub_user_email'];
      for (const k of directKeys) {
        const v = (localStorage.getItem(k) || '').trim().toLowerCase();
        if (v && v.includes('@') && v !== 'anonymous') return v;
      }
      const rawUser =
        localStorage.getItem('merlin_cached_user') || localStorage.getItem('merlin_hub_user');
      if (rawUser) {
        const parsed = JSON.parse(rawUser) as { email?: string };
        const ce = String(parsed?.email || '').trim().toLowerCase();
        if (ce && ce.includes('@') && ce !== 'anonymous') return ce;
      }
    } catch {
      /* ignore */
    }
  }
  return 'anonymous';
}

export function normalizeWorkTombstoneMap(
  raw?: WorkDeletedTombstoneMap | null
): WorkDeletedTombstoneMap {
  const out: WorkDeletedTombstoneMap = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    const cleanRel = String(v?.relPath || k || '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .trim();
    if (!cleanRel || !v?.deletedAt) continue;
    const low = cleanRel.toLowerCase();
    const prevMs = Date.parse(out[low]?.deletedAt || '') || 0;
    const nextMs = Date.parse(v.deletedAt || '') || 0;
    if (!out[low] || nextMs >= prevMs) {
      out[low] = {
        relPath: cleanRel,
        deletedAt: v.deletedAt,
        deletedBy: v.deletedBy,
      };
    }
  }
  return out;
}

export function lookupWorkTombstone(
  tombstones: WorkDeletedTombstoneMap | null | undefined,
  relPath: string
): { deletedAt: string; deletedBy?: string } | undefined {
  if (!tombstones || !relPath) return undefined;
  const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '').trim();
  return tombstones[clean] || tombstones[clean.toLowerCase()];
}

const INVALID_WORK_LOCK_OWNER_RE =
  /(hcell|hwpshare|hshowshare|sharefileinfo|hancom|libreoffice|soffice|microsoft|msoffice|lockfile|winword|powerpnt)/i;

export function sanitizeWorkLockOwner(
  rawOwner: string | null | undefined,
  fallbackName = '팀원'
): string | null {
  const s = String(rawOwner || '').trim();
  if (!s) return null;
  if (INVALID_WORK_LOCK_OWNER_RE.test(s)) {
    const cleanFallback = String(fallbackName || '').trim();
    return cleanFallback && !INVALID_WORK_LOCK_OWNER_RE.test(cleanFallback) ? cleanFallback : '팀원';
  }
  return s.slice(0, 32);
}

export function loadCachedWorkTombstones(
  roomId: string,
  accountEmail?: string
): WorkDeletedTombstoneMap {
  if (typeof window === 'undefined' || !roomId) return {};
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    const raw = localStorage.getItem(`${LOCAL_WORK_TOMBSTONES_PREFIX}${scopeEmail}::${roomId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? normalizeWorkTombstoneMap(parsed as WorkDeletedTombstoneMap)
      : {};
  } catch {
    return {};
  }
}

export function saveCachedWorkTombstones(
  roomId: string,
  tombstones: WorkDeletedTombstoneMap,
  accountEmail?: string
): void {
  if (typeof window === 'undefined' || !roomId) return;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    localStorage.setItem(
      `${LOCAL_WORK_TOMBSTONES_PREFIX}${scopeEmail}::${roomId}`,
      JSON.stringify(normalizeWorkTombstoneMap(tombstones))
    );
  } catch {
    /* ignore */
  }
}

function formatBytesLabel(bytes: number): string {
  if (!bytes || bytes <= 0) return '0.1 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(0.1, bytes / 1024).toFixed(1)} KB`;
}

function formatMtimeKo(isoOrText?: string): string {
  if (!isoOrText) return '최근';
  const parsed = Date.parse(isoOrText);
  if (Number.isNaN(parsed)) return isoOrText;
  const d = new Date(parsed);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${hh}:${mm}`;
}

function isLocalDevServerAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  // Capacitor 모바일 앱(Android https://localhost, iOS capacitor://localhost)은 로컬 Vite 개발 서버가 아님
  if (window.location.protocol === 'capacitor:' || window.location.protocol === 'ionic:') {
    return false;
  }
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (typeof cap?.isNativePlatform === 'function' && cap.isNativePlatform()) {
    return false;
  }
  const isLocalHost =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  // 로컬 Vite 개발 서버는 항상 명시적 포트(예: 5173)를 사용하며, 모바일 WebView(https://localhost)는 포트가 비어 있음
  return isLocalHost && Boolean(window.location.port);
}

function resolveWorkApiUrl(path: string): string | null {
  if (zCoreBridge.isConnected) {
    return getZCoreUrl(path);
  }
  if (isLocalDevServerAvailable()) {
    return path;
  }
  return null;
}

export function parseWorkInviteInput(
  rawInput: string | null | undefined
): WorkRoomInviteMeta | null {
  if (!rawInput) return null;
  let text = rawInput.trim();
  if (!text) return null;

  const clipMatch = text.match(/GHOSTI_WORK_INVITE_V1:([A-Za-z0-9+/=%._?&=-]+)/i);
  if (clipMatch && clipMatch[1]) {
    try {
      text = `ghosti://work?${decodeURIComponent(clipMatch[1])}`;
    } catch {
      text = `ghosti://work?${clipMatch[1]}`;
    }
  } else {
    const urlMatch = text.match(/(https?:\/\/[^\s]+|ghosti:\/\/[^\s]+)/i);
    if (urlMatch && urlMatch[1]) {
      text = urlMatch[1];
    }
  }

  let params: URLSearchParams | null = null;
  let isWorkSchemeHost = false;
  try {
    if (text.startsWith('http://') || text.startsWith('https://') || text.startsWith('ghosti://')) {
      isWorkSchemeHost = /^ghosti:\/\/work(?:\b|\/|\?|$)/i.test(text);
      const normalized = text.startsWith('ghosti://')
        ? text.replace(/^ghosti:\/\//i, 'https://ghosti.local/')
        : text;
      const u = new URL(normalized);
      params = u.searchParams;
    } else if (text.includes('workRoom=')) {
      params = new URLSearchParams(text.startsWith('?') ? text.slice(1) : text);
    }
  } catch {
    const qIdx = text.indexOf('?');
    if (qIdx >= 0) {
      params = new URLSearchParams(text.slice(qIdx + 1));
    }
  }

  if (!params) return null;
  const roomId = (params.get('workRoom') || '').trim();
  if (!roomId && !isWorkSchemeHost) return null;
  if (!roomId) return null;

  const rawToken = (params.get('inviteToken') || params.get('token') || '').trim();
  const inviteToken =
    rawToken.startsWith('eyJ') && rawToken.split('.').length === 3 ? '' : rawToken;
  const hostNickname = (params.get('host') || '').trim() || '방장';
  const roomTitle = (params.get('title') || '').trim() || '우리팀 업무 공유방 (S:)';

  return {
    hasWorkInvite: true,
    roomId,
    inviteToken,
    hostNickname,
    roomTitle,
  };
}

export function saveActiveWorkRoomInviteMeta(meta: WorkRoomInviteMeta): void {
  if (typeof window === 'undefined' || !meta.roomId) return;
  const resolved: WorkRoomInviteMeta = {
    hasWorkInvite: true,
    roomId: meta.roomId.trim(),
    inviteToken: (meta.inviteToken || '').trim(),
    hostNickname: (meta.hostNickname || '').trim() || '방장',
    roomTitle: (meta.roomTitle || '').trim() || '우리팀 업무 공유방 (S:)',
  };
  try {
    sessionStorage.setItem(WORK_INVITE_SESSION_KEY, JSON.stringify(resolved));
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(new CustomEvent('ghostiWorkInviteApplied', { detail: resolved }));
  } catch {
    /* ignore */
  }
}

/**
 * 초대 링크 수락 완료 직후 또는 방장에게 내보내진(Kicked) 경우,
 * URL 쿼리스트링(?workRoom=...&inviteToken=...) 및 sessionStorage 초대 잔상을 깨끗이 소거합니다.
 * (내보내진 팀원 화면에 옛 초대 배너·가짜 방장 카드가 남거나 F5 시 구 토큰으로 재입장하는 현상을 100% 차단)
 */
export function clearActiveWorkRoomInviteMeta(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(WORK_INVITE_SESSION_KEY);
  } catch {
    /* ignore */
  }
  try {
    const u = new URL(window.location.href);
    let mutated = false;
    for (const key of ['workRoom', 'inviteToken', 'token', 'host', 'title']) {
      if (u.searchParams.has(key)) {
        u.searchParams.delete(key);
        mutated = true;
      }
    }
    if (mutated) {
      const nextRel = `${u.pathname}${u.search ? u.search : ''}${u.hash || ''}`;
      window.history.replaceState(window.history.state, '', nextRel);
    }
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(new CustomEvent('ghostiWorkInviteCleared'));
  } catch {
    /* ignore */
  }
}

export function buildWorkRoomNativeSchemeUrl(meta: {
  roomId: string;
  inviteToken?: string;
  hostNickname?: string;
  roomTitle?: string;
}): string {
  const qs = new URLSearchParams();
  qs.set('lounge', 'work');
  qs.set('tab', 'dashboard');
  qs.set('workRoom', meta.roomId.trim());
  if (meta.inviteToken?.trim()) {
    qs.set('inviteToken', meta.inviteToken.trim());
  }
  if (meta.hostNickname?.trim()) {
    qs.set('host', meta.hostNickname.trim());
  }
  if (meta.roomTitle?.trim()) {
    qs.set('title', meta.roomTitle.trim());
  }
  return `ghosti://work?${qs.toString()}`;
}

export function buildDeferredWorkInviteClipboardToken(meta: {
  roomId: string;
  inviteToken?: string;
  hostNickname?: string;
  roomTitle?: string;
}): string {
  const qs = new URLSearchParams();
  qs.set('workRoom', meta.roomId.trim());
  if (meta.inviteToken?.trim()) qs.set('inviteToken', meta.inviteToken.trim());
  if (meta.hostNickname?.trim()) qs.set('host', meta.hostNickname.trim());
  if (meta.roomTitle?.trim()) qs.set('title', meta.roomTitle.trim());
  return `GHOSTI_WORK_INVITE_V1:${encodeURIComponent(qs.toString())}`;
}

export function buildAndroidPlayStoreWorkInviteUrl(meta: {
  roomId: string;
  inviteToken?: string;
  hostNickname?: string;
  roomTitle?: string;
}): string {
  const qs = new URLSearchParams();
  qs.set('workRoom', meta.roomId.trim());
  if (meta.inviteToken?.trim()) qs.set('inviteToken', meta.inviteToken.trim());
  if (meta.hostNickname?.trim()) qs.set('host', meta.hostNickname.trim());
  if (meta.roomTitle?.trim()) qs.set('title', meta.roomTitle.trim());
  return `https://play.google.com/store/apps/details?id=app.sundreamer.ghosti&referrer=${encodeURIComponent(
    qs.toString()
  )}`;
}

export function readActiveWorkRoomInviteMeta(): WorkRoomInviteMeta {
  const empty: WorkRoomInviteMeta = {
    hasWorkInvite: false,
    roomId: '',
    inviteToken: '',
    hostNickname: '방장',
    roomTitle: '우리팀 업무 공유방 (S:)',
  };
  if (typeof window === 'undefined') return empty;

  try {
    const params = new URLSearchParams(window.location.search);
    const urlRoomId = (params.get('workRoom') || '').trim();
    const rawUrlToken = (params.get('inviteToken') || params.get('token') || '').trim();
    const urlToken =
      rawUrlToken.startsWith('eyJ') && rawUrlToken.split('.').length === 3 ? '' : rawUrlToken;
    const urlHost = (params.get('host') || '').trim();
    const urlTitle = (params.get('title') || '').trim();

    let savedParsed: Partial<WorkRoomInviteMeta> | null = null;
    try {
      const rawSaved = sessionStorage.getItem(WORK_INVITE_SESSION_KEY);
      if (rawSaved) {
        savedParsed = JSON.parse(rawSaved) as Partial<WorkRoomInviteMeta>;
      }
    } catch {
      savedParsed = null;
    }

    if (urlRoomId) {
      const preservedToken =
        urlToken ||
        (savedParsed?.roomId === urlRoomId ? (savedParsed.inviteToken || '').trim() : '');
      const resolved: WorkRoomInviteMeta = {
        hasWorkInvite: true,
        roomId: urlRoomId,
        inviteToken: preservedToken,
        hostNickname: urlHost || savedParsed?.hostNickname || '방장',
        roomTitle: urlTitle || savedParsed?.roomTitle || '우리팀 업무 공유방 (S:)',
      };
      try {
        sessionStorage.setItem(WORK_INVITE_SESSION_KEY, JSON.stringify(resolved));
      } catch {
        /* ignore */
      }
      return resolved;
    }

    if (savedParsed?.roomId) {
      const cleanSavedTok = String(savedParsed.inviteToken || '').trim();
      return {
        hasWorkInvite: true,
        roomId: savedParsed.roomId,
        inviteToken:
          cleanSavedTok.startsWith('eyJ') && cleanSavedTok.split('.').length === 3
            ? ''
            : cleanSavedTok,
        hostNickname: savedParsed.hostNickname || '방장',
        roomTitle: savedParsed.roomTitle || '우리팀 업무 공유방 (S:)',
      };
    }
  } catch {
    /* ignore */
  }
  return empty;
}

export interface WorkRoomHeaderTabDto {
  roomId: string;
  roomTitle: string;
  isMaster: boolean;
  role: 'host' | 'editor' | 'viewer';
  ownerUnlocked: boolean;
}

const WORK_HEADER_TABS_CACHE_PREFIX = 'ghosti_work_room_tabs_v1::';

let cachedWorkRoomHeaderTabs: { email: string; tabs: WorkRoomHeaderTabDto[]; activeRoomId: string } = {
  email: '',
  tabs: [],
  activeRoomId: '',
};

export function getCachedWorkRoomHeaderTabs(accountEmail?: string): {
  tabs: WorkRoomHeaderTabDto[];
  activeRoomId: string;
} {
  const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
  if (!scopeEmail) return { tabs: [], activeRoomId: '' };
  if (cachedWorkRoomHeaderTabs.email === scopeEmail && cachedWorkRoomHeaderTabs.tabs.length > 0) {
    return {
      tabs: cachedWorkRoomHeaderTabs.tabs,
      activeRoomId: cachedWorkRoomHeaderTabs.activeRoomId,
    };
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(`${WORK_HEADER_TABS_CACHE_PREFIX}${scopeEmail}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { tabs?: WorkRoomHeaderTabDto[]; activeRoomId?: string };
        if (Array.isArray(parsed?.tabs)) {
          cachedWorkRoomHeaderTabs = {
            email: scopeEmail,
            tabs: parsed.tabs,
            activeRoomId: String(parsed.activeRoomId || '').trim(),
          };
          return {
            tabs: cachedWorkRoomHeaderTabs.tabs,
            activeRoomId: cachedWorkRoomHeaderTabs.activeRoomId,
          };
        }
      }
    } catch {
      /* ignore */
    }
  }
  return { tabs: [], activeRoomId: '' };
}

export function publishWorkRoomHeaderTabs(
  tabs: WorkRoomHeaderTabDto[],
  activeRoomId: string,
  accountEmail?: string
): void {
  const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
  const nextActive = (activeRoomId || '').trim();
  cachedWorkRoomHeaderTabs = { email: scopeEmail, tabs: [...tabs], activeRoomId: nextActive };
  if (typeof window !== 'undefined') {
    if (scopeEmail) {
      try {
        localStorage.setItem(
          `${WORK_HEADER_TABS_CACHE_PREFIX}${scopeEmail}`,
          JSON.stringify({ tabs: cachedWorkRoomHeaderTabs.tabs, activeRoomId: nextActive })
        );
      } catch {
        /* ignore */
      }
    }
    window.dispatchEvent(
      new CustomEvent('ghosti:work-room-tabs-changed', {
        detail: { tabs: cachedWorkRoomHeaderTabs.tabs, activeRoomId: nextActive },
      })
    );
  }
}

export function requestSelectWorkRoomTab(roomId: string): void {
  if (typeof window !== 'undefined' && roomId) {
    window.dispatchEvent(
      new CustomEvent('ghosti:work-room-select-tab', {
        detail: { roomId: roomId.trim() },
      })
    );
  }
}

export function requestOpenCreateWorkRoomModal(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ghosti:work-room-open-create-modal'));
  }
}

export interface DeletedWorkRoomNoticeDto {
  roomId: string;
  roomTitle: string;
  ownerNickname: string;
  farewellMessage: string;
  deletedAt: string;
}

export async function deleteWorkRoomOnServer(opts: {
  roomId: string;
  roomTitle?: string;
  farewellMessage?: string;
}): Promise<{ ok: boolean; notifiedMemberCount?: number; message?: string }> {
  if (!opts.roomId || !hasAuthenticatedHubAccountSession()) {
    return { ok: false, message: '로그인이 필요합니다.' };
  }
  const res = await callGhostiServerBridge<{
    notifiedMemberCount?: number;
    message?: string;
  }>('work_delete_room', {
    roomId: opts.roomId,
    roomTitle: opts.roomTitle || '',
    farewellMessage: (opts.farewellMessage || '').trim().slice(0, 200),
  });
  return {
    ok: Boolean(res.ok),
    notifiedMemberCount: res.notifiedMemberCount,
    message: res.message,
  };
}

export async function fetchDeletedWorkRoomNoticesOnServer(): Promise<DeletedWorkRoomNoticeDto[]> {
  if (!hasAuthenticatedHubAccountSession()) return [];
  const res = await callGhostiServerBridge<{ notices?: DeletedWorkRoomNoticeDto[] }>(
    'work_get_deleted_notices',
    {}
  );
  return res.ok && Array.isArray(res.notices) ? res.notices : [];
}

export async function dismissDeletedWorkRoomNoticeOnServer(roomId: string): Promise<boolean> {
  if (!hasAuthenticatedHubAccountSession()) return false;
  const res = await callGhostiServerBridge('work_dismiss_deleted_notice', { roomId });
  return Boolean(res.ok);
}

export async function ensureMyWorkRoomAndInvite(opts: {
  roomTitle?: string;
  hostNickname?: string;
  accountEmail?: string;
  createNew?: boolean;
  roomId?: string;
}): Promise<{
  ok: boolean;
  roomId?: string;
  inviteToken?: string;
  inviteUrl?: string;
  seatLimit?: number;
  reason?: string;
  message?: string;
}> {
  if (!hasAuthenticatedHubAccountSession()) {
    return { ok: false, reason: 'AUTH_REQUIRED' };
  }
  const roomTitle = (opts.roomTitle || '우리팀 업무 공유방 (S:)').trim();
  const hostNickname = (opts.hostNickname || '방장').trim();

  const bridgeRes = await callGhostiServerBridge<{
    roomId?: string;
    inviteToken?: string;
    seatLimit?: number;
    reason?: string;
    message?: string;
  }>('work_ensure_room', {
    roomTitle,
    hostNickname,
    ...(opts.createNew ? { createNew: true } : {}),
    ...(opts.roomId ? { roomId: opts.roomId } : {}),
  });

  if (!bridgeRes.ok || !bridgeRes.roomId || !bridgeRes.inviteToken) {
    return {
      ok: false,
      roomId: bridgeRes.roomId,
      reason: bridgeRes.reason || 'BRIDGE_ENSURE_ROOM_FAILED',
      message: bridgeRes.message,
    };
  }

  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(opts.accountEmail);
    localStorage.setItem(
      `${MY_WORK_ROOM_CACHE_PREFIX}${scopeEmail}`,
      JSON.stringify({
        roomId: bridgeRes.roomId,
        inviteToken: bridgeRes.inviteToken,
        roomTitle,
        hostNickname,
      })
    );
  } catch {
    /* ignore */
  }

  const origin =
    typeof window !== 'undefined' &&
    window.location.origin.startsWith('http') &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
      ? window.location.origin
      : 'https://ghosti.sundreamer.app';
  const shortCode = bridgeRes.inviteToken.slice(0, 10);
  const inviteUrl = `${origin}/w/${encodeURIComponent(shortCode)}`;

  return {
    ok: true,
    roomId: bridgeRes.roomId,
    inviteToken: bridgeRes.inviteToken,
    seatLimit: bridgeRes.seatLimit,
    inviteUrl,
  };
}

/**
 * 초대받은 팀원(?workRoom=...&inviteToken=...)이 로그인 완료 시 정식 DB 멤버(ghosti_lounge_members)로 자동 편입합니다.
 * 정원(5인/20인/50인) 초과 시 reason: 'WORK_SEAT_LIMIT_EXCEEDED'를 반환합니다.
 */
export async function acceptWorkRoomInvite(opts: {
  inviteToken: string;
  roomId?: string;
  nickname: string;
  realName?: string;
  jobTitle?: string;
}): Promise<{
  ok: boolean;
  roomId?: string;
  roomTitle?: string;
  hostNickname?: string;
  role?: 'host' | 'editor' | 'viewer';
  seatLimit?: number;
  currentMemberCount?: number;
  requireHostApproval?: boolean;
  myApprovalStatus?: 'approved' | 'pending';
  isNewMemberJoin?: boolean;
  members?: WorkRoomServerMemberDto[];
  deletedTombstones?: WorkDeletedTombstoneMap;
  hostTunnel?: WorkHostTunnelEndpointDto;
  reason?: string;
  message?: string;
}> {
  const cleanTok = (opts.inviteToken || '').trim();
  const cleanRoomId = (opts.roomId || '').trim();
  if ((!cleanTok && !cleanRoomId) || !hasAuthenticatedHubAccountSession()) {
    return { ok: false };
  }
  const cleanRealName = (opts.realName || '').trim().slice(0, 20);
  const cleanJobTitle = (opts.jobTitle || '').trim().slice(0, 20);
  const res = await callGhostiServerBridge<{
    roomId?: string;
    roomTitle?: string;
    hostNickname?: string;
    role?: 'host' | 'editor' | 'viewer';
    seatLimit?: number;
    currentMemberCount?: number;
    requireHostApproval?: boolean;
    myApprovalStatus?: 'approved' | 'pending';
    isNewMemberJoin?: boolean;
    members?: WorkRoomServerMemberDto[];
    deletedTombstones?: WorkDeletedTombstoneMap;
    hostTunnel?: WorkHostTunnelEndpointDto;
    reason?: string;
    message?: string;
  }>('work_accept_invite', {
    inviteToken: cleanTok,
    ...(cleanRoomId ? { roomId: cleanRoomId } : {}),
    nickname:
      cleanRealName && cleanJobTitle
        ? `${cleanRealName} ${cleanJobTitle}`
        : resolveCleanWorkClientNickname(opts.nickname),
    ...(cleanRealName ? { realName: cleanRealName } : {}),
    ...(cleanJobTitle ? { jobTitle: cleanJobTitle } : {}),
  });
  if (res.ok && res.roomId && res.hostTunnel?.tunnelUrl && res.myApprovalStatus !== 'pending') {
    setActiveHostTunnelSession(res.roomId, res.hostTunnel);
  }
  if (res.ok && res.myApprovalStatus !== 'pending' && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('ghosti:subscription-updated'));
  }
  const sortedMembers = Array.isArray(res.members)
    ? sortWorkRoomServerMembers(res.members)
    : undefined;
  return {
    ok: Boolean(res.ok && res.roomId),
    roomId: res.roomId,
    roomTitle: res.roomTitle,
    hostNickname: res.hostNickname,
    role: res.role,
    seatLimit: res.seatLimit,
    currentMemberCount: res.currentMemberCount,
    requireHostApproval: Boolean(res.requireHostApproval),
    myApprovalStatus: res.myApprovalStatus === 'pending' ? 'pending' : 'approved',
    isNewMemberJoin: Boolean(res.isNewMemberJoin),
    members: sortedMembers,
    deletedTombstones: normalizeWorkTombstoneMap(res.deletedTombstones),
    hostTunnel: res.hostTunnel,
    reason: res.reason,
    message: res.message,
  };
}

export interface JoinedWorkRoomSummary {
  roomId: string;
  roomTitle: string;
  hostEmail: string;
  hostNickname?: string;
  isHost: boolean;
  role: 'host' | 'editor' | 'viewer';
  ownerUnlocked: boolean;
  seatLimit: number;
  lockReason: string | null;
  requireHostApproval?: boolean;
  myApprovalStatus?: 'approved' | 'pending';
  members?: WorkRoomServerMemberDto[];
  deletedTombstones?: WorkDeletedTombstoneMap;
  hostTunnel?: WorkHostTunnelEndpointDto;
}

/**
 * 로그인한 계정이 DB(ghosti_lounge_members)에 소속된 모든 업무 공유방(방장 + 초대받은 팀원방)을 조회합니다.
 * 재로그인·F5 새로고침·모바일 웹 수락 후 모바일 앱 재접속 시에도 초대 링크 없이 소속 업무방과 전체 팀원 목록을 단일 왕복으로 즉시 복원합니다.
 */
export async function fetchMyJoinedWorkRooms(): Promise<{
  ok: boolean;
  rooms: JoinedWorkRoomSummary[];
}> {
  if (!hasAuthenticatedHubAccountSession()) {
    return { ok: false, rooms: [] };
  }
  const res = await callGhostiServerBridge<{
    rooms?: JoinedWorkRoomSummary[];
  }>('work_list_my_rooms', {
    nickname: resolveCleanWorkClientNickname(),
  });
  if (!res.ok || !Array.isArray(res.rooms)) {
    return { ok: false, rooms: [] };
  }
  const normalizedRooms = res.rooms.map((r) => {
    if (r.roomId && r.hostTunnel?.tunnelUrl) {
      rememberHostTunnelForRoom(r.roomId, r.hostTunnel);
    }
    return {
      ...r,
      members: Array.isArray(r.members) ? sortWorkRoomServerMembers(r.members) : undefined,
      deletedTombstones: r.deletedTombstones
        ? normalizeWorkTombstoneMap(r.deletedTombstones)
        : undefined,
    };
  });
  return { ok: true, rooms: normalizedRooms };
}

export function readCachedJoinedWorkRoomMeta(accountEmail?: string): JoinedWorkRoomSummary | null {
  if (typeof window === 'undefined') return null;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (scopeEmail === 'anonymous') return null;
    const raw = localStorage.getItem(`${JOINED_WORK_ROOM_CACHE_PREFIX}${scopeEmail}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<JoinedWorkRoomSummary>;
    if (!parsed?.roomId) return null;
    return {
      roomId: parsed.roomId,
      roomTitle: parsed.roomTitle || '우리팀 업무 공유방 (S:)',
      hostEmail: parsed.hostEmail || '',
      hostNickname: parsed.hostNickname || '방장',
      isHost: Boolean(parsed.isHost),
      role: parsed.role === 'viewer' ? 'viewer' : parsed.role === 'host' ? 'host' : 'editor',
      ownerUnlocked: parsed.ownerUnlocked !== false,
      seatLimit: Number(parsed.seatLimit || 5),
      lockReason: parsed.lockReason || null,
      requireHostApproval: Boolean(parsed.requireHostApproval),
      myApprovalStatus: parsed.myApprovalStatus === 'pending' ? 'pending' : 'approved',
    };
  } catch {
    return null;
  }
}

export function saveCachedJoinedWorkRoomMeta(
  summary: JoinedWorkRoomSummary,
  accountEmail?: string
): void {
  if (typeof window === 'undefined' || !summary?.roomId) return;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (scopeEmail === 'anonymous') return;
    localStorage.setItem(
      `${JOINED_WORK_ROOM_CACHE_PREFIX}${scopeEmail}`,
      JSON.stringify({
        roomId: summary.roomId,
        roomTitle: summary.roomTitle,
        hostEmail: summary.hostEmail,
        hostNickname: summary.hostNickname,
        isHost: summary.isHost,
        role: summary.role,
        ownerUnlocked: summary.ownerUnlocked,
        seatLimit: summary.seatLimit,
        lockReason: summary.lockReason,
        requireHostApproval: Boolean(summary.requireHostApproval),
        myApprovalStatus: summary.myApprovalStatus === 'pending' ? 'pending' : 'approved',
      })
    );
  } catch {
    /* ignore */
  }
}

export function clearCachedJoinedWorkRoomMeta(accountEmail?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (scopeEmail !== 'anonymous') {
      localStorage.removeItem(`${JOINED_WORK_ROOM_CACHE_PREFIX}${scopeEmail}`);
    }
  } catch {
    /* ignore */
  }
}

export function clearCachedMyWorkRoomMeta(accountEmail?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (scopeEmail !== 'anonymous') {
      localStorage.removeItem(`${MY_WORK_ROOM_CACHE_PREFIX}${scopeEmail}`);
    }
  } catch {
    /* ignore */
  }
}

export function readCachedMyWorkRoomMeta(accountEmail?: string): {
  roomId: string;
  inviteToken: string;
  roomTitle: string;
  hostNickname: string;
} | null {
  if (typeof window === 'undefined') return null;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (scopeEmail === 'anonymous') return null;
    const raw = localStorage.getItem(`${MY_WORK_ROOM_CACHE_PREFIX}${scopeEmail}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      roomId?: string;
      inviteToken?: string;
      roomTitle?: string;
      hostNickname?: string;
    };
    if (parsed?.roomId) {
      return {
        roomId: parsed.roomId,
        inviteToken: parsed.inviteToken || '',
        roomTitle: parsed.roomTitle || '우리팀 업무 공유방 (S:)',
        hostNickname: parsed.hostNickname || '방장',
      };
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function syncCachedMyWorkRoomMetaFromServer(
  meta: { roomId: string; roomTitle?: string; hostNickname?: string },
  accountEmail?: string
): void {
  if (typeof window === 'undefined' || !meta.roomId) return;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (scopeEmail === 'anonymous') return;
    const key = `${MY_WORK_ROOM_CACHE_PREFIX}${scopeEmail}`;
    const prevRaw = localStorage.getItem(key);
    const prev = prevRaw ? (JSON.parse(prevRaw) as { roomId?: string; inviteToken?: string }) : null;
    localStorage.setItem(
      key,
      JSON.stringify({
        roomId: meta.roomId,
        inviteToken: prev?.roomId === meta.roomId ? prev.inviteToken || '' : '',
        roomTitle: meta.roomTitle || '우리팀 업무 공유방 (S:)',
        hostNickname: meta.hostNickname || '방장',
      })
    );
  } catch {
    /* ignore */
  }
}

const KICKED_WORK_ROOM_NOTICE_PREFIX = 'ghosti_kicked_work_room_notice_v1::';
const SEAT_LIMIT_WORK_ROOM_NOTICE_PREFIX = 'ghosti_seat_limit_work_room_notice_v1::';

export interface WorkSeatLimitExceededNotice {
  roomTitle: string;
  hostNickname: string;
  seatLimit: number;
  currentMemberCount?: number;
  message: string;
}

export function readPendingWorkSeatLimitNotice(
  accountEmail?: string
): WorkSeatLimitExceededNotice | null {
  if (typeof window === 'undefined') return null;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (!scopeEmail || scopeEmail === 'anonymous') return null;
    const raw = sessionStorage.getItem(`${SEAT_LIMIT_WORK_ROOM_NOTICE_PREFIX}${scopeEmail}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WorkSeatLimitExceededNotice>;
    if (!parsed?.roomTitle) return null;
    return {
      roomTitle: String(parsed.roomTitle).trim(),
      hostNickname: String(parsed.hostNickname || '방장').trim(),
      seatLimit: Number(parsed.seatLimit || 5),
      currentMemberCount: parsed.currentMemberCount ? Number(parsed.currentMemberCount) : undefined,
      message: String(parsed.message || '').trim(),
    };
  } catch {
    return null;
  }
}

export function savePendingWorkSeatLimitNotice(
  notice: WorkSeatLimitExceededNotice,
  accountEmail?: string
): void {
  if (typeof window === 'undefined' || !notice?.roomTitle) return;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (!scopeEmail || scopeEmail === 'anonymous') return;
    sessionStorage.setItem(
      `${SEAT_LIMIT_WORK_ROOM_NOTICE_PREFIX}${scopeEmail}`,
      JSON.stringify({ ...notice, savedAt: new Date().toISOString() })
    );
  } catch {
    /* ignore */
  }
}

export function clearPendingWorkSeatLimitNotice(accountEmail?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (scopeEmail && scopeEmail !== 'anonymous') {
      sessionStorage.removeItem(`${SEAT_LIMIT_WORK_ROOM_NOTICE_PREFIX}${scopeEmail}`);
    }
  } catch {
    /* ignore */
  }
}

export function readPendingKickedWorkRoomNotice(accountEmail?: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (!scopeEmail || scopeEmail === 'anonymous') return null;
    const raw = localStorage.getItem(`${KICKED_WORK_ROOM_NOTICE_PREFIX}${scopeEmail}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { roomTitle?: string };
    const title = (parsed?.roomTitle || '').trim();
    return title || null;
  } catch {
    return null;
  }
}

export function savePendingKickedWorkRoomNotice(roomTitle: string, accountEmail?: string): void {
  if (typeof window === 'undefined') return;
  const cleanTitle = (roomTitle || '').trim();
  if (!cleanTitle) return;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (!scopeEmail || scopeEmail === 'anonymous') return;
    localStorage.setItem(
      `${KICKED_WORK_ROOM_NOTICE_PREFIX}${scopeEmail}`,
      JSON.stringify({ roomTitle: cleanTitle, kickedAt: new Date().toISOString() })
    );
  } catch {
    /* ignore */
  }
}

export function clearPendingKickedWorkRoomNotice(accountEmail?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (scopeEmail && scopeEmail !== 'anonymous') {
      localStorage.removeItem(`${KICKED_WORK_ROOM_NOTICE_PREFIX}${scopeEmail}`);
    }
  } catch {
    /* ignore */
  }
}

import {
  isLocalPcBlockedByOtherAccount,
  releaseLocalPcAccountOwner,
} from './pcSingleAccountGuard';

export function clearWorkRoomLocalCachesOnLogout(explicitPrevEmail?: string): void {
  const cleanExplicit = (explicitPrevEmail || '').trim().toLowerCase();
  const prevEmail = cleanExplicit || resolveCurrentWorkAccountEmail();
  const wasBlocked = isLocalPcBlockedByOtherAccount();
  activeHostTunnelSession = null;
  if (typeof window === 'undefined') return;
  if (prevEmail && prevEmail !== 'anonymous' && !wasBlocked) {
    void releaseLocalPcAccountOwner(prevEmail);
  }
  try {
    localStorage.removeItem('ghosti_my_work_room_meta_v1');
    sessionStorage.removeItem(WORK_INVITE_SESSION_KEY);
  } catch {
    /* ignore */
  }
}

export async function mountWorkSDriveNative(opts?: {
  action?:
    | 'mount'
    | 'unmount'
    | 'pick_folder'
    | 'reset_default'
    | 'migrate_to_local'
    | 'import_from_cloud';
  openExplorer?: boolean;
  targetDir?: string;
  sourceDir?: string;
  accountEmail?: string;
  purgeInvitedVault?: boolean;
  roomId?: string;
}): Promise<{
  ok: boolean;
  cancelled?: boolean;
  mounted?: boolean;
  driveLetter?: string;
  targetDir?: string;
  isCustomTarget?: boolean;
  copiedCount?: number;
  gdocCopiedCount?: number;
  copiedRelPaths?: string[];
  message?: string;
}> {
  if (isLocalPcBlockedByOtherAccount()) {
    return {
      ok: false,
      mounted: false,
      message: '현재 이 PC는 다른 계정에 연결되어 있습니다. 한 PC에서는 한 번에 하나의 계정만 사용할 수 있습니다.',
    };
  }
  const url = resolveWorkApiUrl('/__work/s-drive');
  if (!url) return { ok: false };
  const resolvedEmail = resolveCurrentWorkAccountEmail(opts?.accountEmail);
  const action = opts?.action || 'mount';
  const usesPicker =
    action === 'pick_folder' || action === 'migrate_to_local' || action === 'import_from_cloud';
  const timeoutMs = usesPicker ? 185_000 : 20_000;
  try {
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          openExplorer: Boolean(opts?.openExplorer),
          ...(opts?.purgeInvitedVault ? { purgeInvitedVault: true } : {}),
          ...(opts?.roomId ? { roomId: opts.roomId } : {}),
          ...(resolvedEmail && resolvedEmail !== 'anonymous' ? { email: resolvedEmail } : {}),
          ...(opts?.targetDir ? { targetDir: opts.targetDir } : {}),
          ...(opts?.sourceDir ? { sourceDir: opts.sourceDir } : {}),
        }),
      },
      timeoutMs
    );
    const parsed = (await res.json().catch(() => null)) as {
      ok?: boolean;
      cancelled?: boolean;
      mounted?: boolean;
      driveLetter?: string;
      targetDir?: string;
      isCustomTarget?: boolean;
      copiedCount?: number;
      gdocCopiedCount?: number;
      copiedRelPaths?: string[];
      message?: string;
    } | null;
    if (parsed && typeof parsed === 'object') {
      return {
        ok: Boolean(res.ok && parsed.ok),
        cancelled: parsed.cancelled,
        mounted: parsed.mounted,
        driveLetter: parsed.driveLetter,
        targetDir: parsed.targetDir,
        isCustomTarget: parsed.isCustomTarget,
        copiedCount: parsed.copiedCount,
        gdocCopiedCount: parsed.gdocCopiedCount,
        copiedRelPaths: Array.isArray(parsed.copiedRelPaths) ? parsed.copiedRelPaths : undefined,
        message: parsed.message,
      };
    }
    return {
      ok: false,
      message: 'PC 엔진과 통신하지 못했습니다. 트레이의 귀신같이(Merlin Z-Core) 엔진 상태를 확인해 주세요.',
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      ...(isAbort && usesPicker ? { cancelled: true } : {}),
      message: isAbort
        ? '폴더 선택 대기 시간이 초과되었습니다. 다시 버튼을 눌러 폴더를 선택해 주세요.'
        : 'PC 엔진 연결이 일시 중단되었습니다. 잠시 후 다시 눌러 주세요.',
    };
  }
}

export function mapRawWorkFileToDto(rf: Record<string, unknown>, idx: number): WorkLoungeDocDto {
  const name = String(rf.name || rf.fileName || `업무파일_${idx + 1}`);
  const relPath = String(rf.relPath || name).replace(/\\/g, '/').replace(/^\/+/, '');
  const ext = String(rf.ext || name.split('.').pop() || 'FILE').toUpperCase();
  const byteSize = Number(rf.size ?? rf.byteSize ?? 0);
  const sizeLabel = String(rf.sizeFormatted || rf.sizeLabel || formatBytesLabel(byteSize));
  const mtimeIso = String(rf.mtime || rf.fileMtimeIso || rf.fileMtime || new Date().toISOString());
  const updatedAt = String(rf.mtimeFormatted || formatMtimeKo(mtimeIso));
  const folderId = String(rf.folderId || 'root');
  const folderPath = String(rf.folderPath || 'S:\\');
  const author = String(rf.author || rf.uploaderNickname || '팀원');
  const lockedBy = sanitizeWorkLockOwner(rf.lockedBy ? String(rf.lockedBy) : null, author);
  const isImage = Boolean(rf.isImage);
  const previewText = String(rf.previewText || rf.fullTextPreview || '').trim();
  const rawHeaders = Array.isArray(rf.tableHeaders) ? (rf.tableHeaders as string[]) : [];
  const rawRows = Array.isArray(rf.tableRows) ? (rf.tableRows as string[][]) : [];

  const defaultSnippet = isImage
    ? `현장·증빙 이미지: ${name} (${sizeLabel}) — 실시간 미리보기 지원`
    : previewText
    ? previewText.slice(0, 160).replace(/\s+/g, ' ')
    : `S: 드라이브 공유 문서 — ${relPath}`;

  return {
    id: `work-${relPath}`,
    relPath,
    folderId,
    folderPath,
    fileName: name,
    ext,
    byteSize,
    sizeLabel,
    updatedAt,
    fileMtimeIso: mtimeIso,
    author,
    lockedBy,
    sha256: typeof rf.sha256 === 'string' ? rf.sha256.trim() : '',
    cacheSizeLabel: zCoreBridge.isConnected ? 'S:\\ 실시간 직결' : '웹 미리보기 동기화됨',
    summaryTitle: String(
      rf.summaryTitle || (isImage ? `[이미지 미리보기] ${name}` : `[문서 미리보기] ${name}`)
    ),
    matchedSnippet: String(rf.matchedSnippet || defaultSnippet),
    tableHeaders: rawHeaders.length > 0 ? rawHeaders : ['속성', '상세 정보'],
    tableRows:
      rawRows.length > 0
        ? rawRows
        : [            ['파일명', name],
            ['경로', `${folderPath}\\${name}`],
            ['용량', sizeLabel],
            ['최근 수정일', updatedAt],
          ],
    fullTextPreview:
      previewText ||
      (isImage
        ? `[현장·증빙 이미지 미리보기 지원] ${name}`
        : `S: 드라이브에 보관된 ${name} 원본 문서입니다.`),
    isImage,
    imageBase64: rf.imageBase64 ? String(rf.imageBase64) : undefined,
    inlineSyncBase64: rf.syncBase64
      ? String(rf.syncBase64)
      : rf.inlineSyncBase64
      ? String(rf.inlineSyncBase64)
      : undefined,
    hasCloudBlob: Boolean(rf.hasCloudBlob),
  };
}

export async function fetchLocalWorkFilesNative(opts?: {
  includeSyncBase64?: boolean;
  author?: string;
  knownSig?: string;
  allowOptimisticLocalLoopback?: boolean;
}): Promise<{
  ok: boolean;
  unchanged?: boolean;
  listSig?: string;
  mounted: boolean;
  driveLetter?: string;
  targetDir?: string;
  previewPendingCount?: number;
  docs: WorkLoungeDocDto[];
  locallyDeletedRelPaths: string[];
  localDeletedTombstones: WorkDeletedTombstoneMap;
}> {
  const base =
    resolveWorkApiUrl('/__work/files') ||
    (opts?.allowOptimisticLocalLoopback ? getZCoreUrl('/__work/files') : null);
  if (!base) {
    return {
      ok: false,
      mounted: false,
      docs: [],
      locallyDeletedRelPaths: [],
      localDeletedTombstones: {},
    };
  }
  const ctrl =
    opts?.allowOptimisticLocalLoopback && !zCoreBridge.isConnected && typeof AbortController !== 'undefined'
      ? new AbortController()
      : null;
  const fastTimer = ctrl ? setTimeout(() => ctrl.abort(), 1400) : null;
  try {
    const qs = new URLSearchParams();
    if (opts?.includeSyncBase64) qs.set('includeSyncBase64', '1');
    if (opts?.author) qs.set('author', opts.author);
    if (opts?.knownSig) qs.set('knownSig', opts.knownSig);
    const fullUrl = qs.toString() ? `${base}?${qs.toString()}` : base;
    const res = await fetch(fullUrl, ctrl ? { signal: ctrl.signal } : undefined);
    if (!res.ok) {
      return {
        ok: false,
        mounted: false,
        docs: [],
        locallyDeletedRelPaths: [],
        localDeletedTombstones: {},
      };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      unchanged?: boolean;
      listSig?: string;
      mounted?: boolean;
      driveLetter?: string;
      targetDir?: string;
      previewPendingCount?: number;
      files?: Array<Record<string, unknown>>;
      locallyDeletedRelPaths?: string[];
      localDeletedTombstones?: WorkDeletedTombstoneMap;
    };
    if (data?.ok && data.unchanged === true) {
      return {
        ok: true,
        unchanged: true,
        listSig: typeof data.listSig === 'string' ? data.listSig : opts?.knownSig,
        mounted: Boolean(data.mounted),
        driveLetter: data.driveLetter,
        targetDir: data.targetDir,
        previewPendingCount: Number(data.previewPendingCount || 0),
        docs: [],
        locallyDeletedRelPaths: [],
        localDeletedTombstones:
          data.localDeletedTombstones && typeof data.localDeletedTombstones === 'object'
            ? data.localDeletedTombstones
            : {},
      };
    }
    if (!data?.ok || !Array.isArray(data.files)) {
      return {
        ok: false,
        mounted: false,
        docs: [],
        locallyDeletedRelPaths: [],
        localDeletedTombstones: {},
      };
    }
    return {
      ok: true,
      unchanged: false,
      listSig: typeof data.listSig === 'string' ? data.listSig : '',
      mounted: Boolean(data.mounted),
      driveLetter: data.driveLetter,
      targetDir: data.targetDir,
      previewPendingCount: Number(data.previewPendingCount || 0),
      docs: data.files.map((rf, i) => mapRawWorkFileToDto(rf, i)),
      locallyDeletedRelPaths: Array.isArray(data.locallyDeletedRelPaths)
        ? data.locallyDeletedRelPaths
        : [],
      localDeletedTombstones:
        data.localDeletedTombstones && typeof data.localDeletedTombstones === 'object'
          ? data.localDeletedTombstones
          : {},
    };
  } catch {
    return {
      ok: false,
      mounted: false,
      docs: [],
      locallyDeletedRelPaths: [],
      localDeletedTombstones: {},
    };
  } finally {
    if (fastTimer) clearTimeout(fastTimer);
  }
}

export async function fetchLocalWorkLocksFast(author?: string): Promise<{
  ok: boolean;
  locks: Record<string, string | null>;
  fileCount: number;
  unsupported?: boolean;
}> {
  const base = resolveWorkApiUrl('/__work/locks');
  if (!base) return { ok: false, locks: {}, fileCount: 0 };
  try {
    const qs = new URLSearchParams();
    if (author) qs.set('author', author);
    const fullUrl = qs.toString() ? `${base}?${qs.toString()}` : base;
    const res = await fetch(fullUrl);
    if (res.status === 404) {
      return { ok: false, locks: {}, fileCount: 0, unsupported: true };
    }
    if (!res.ok) return { ok: false, locks: {}, fileCount: 0 };
    const data = (await res.json()) as {
      ok?: boolean;
      locks?: Record<string, string | null>;
      fileCount?: number;
    };
    if (!data?.ok || !data.locks || typeof data.locks !== 'object') {
      return { ok: false, locks: {}, fileCount: 0 };
    }
    const cleanLocks: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(data.locks)) {
      const sanitized = sanitizeWorkLockOwner(v, author || '팀원');
      if (sanitized) cleanLocks[k] = sanitized;
    }
    return {
      ok: true,
      locks: cleanLocks,
      fileCount: Number(data.fileCount || 0),
    };
  } catch {
    return { ok: false, locks: {}, fileCount: 0 };
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    return await fetch(url, {
      ...init,
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function compressMobilePhotoForWorkUploadIfNeeded(file: File): Promise<File> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return file;
  const isCompressibleImg = /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name) || /^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type);
  if (!isCompressibleImg || file.size <= 1.8 * 1024 * 1024) {
    return file;
  }
  return new Promise<File>((resolve) => {
    const timer = window.setTimeout(() => resolve(file), 3500);
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(objUrl);
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(file);
          return;
        }
        const maxSide = 2560;
        const scale = Math.min(1, maxSide / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const outMime = /\.png$/i.test(file.name) && file.size <= 3.5 * 1024 * 1024 ? 'image/png' : 'image/jpeg';
        canvas.toBlob(
          (blob) => {
            if (!blob || blob.size >= file.size) {
              resolve(file);
              return;
            }
            const nextName =
              outMime === 'image/jpeg' && /\.(heic|heif)$/i.test(file.name)
                ? file.name.replace(/\.(heic|heif)$/i, '.jpg')
                : file.name;
            resolve(new File([blob], nextName, { type: outMime, lastModified: file.lastModified || Date.now() }));
          },
          outMime,
          0.88
        );
      } catch {
        resolve(file);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(objUrl);
      resolve(file);
    };
    img.src = objUrl;
  });
}

export async function uploadWorkFileToNativeSDrive(opts: {
  file: File;
  folderId?: string;
  author?: string;
  roomId?: string;
  isHost?: boolean;
  onProgress?: (percent: number) => void;
}): Promise<{
  ok: boolean;
  relPath?: string;
  sDrivePath?: string;
  relayed?: boolean;
  stagedDoc?: WorkLoungeDocDto;
  error?: string;
}> {
  if (opts.file.size > 50 * 1024 * 1024) {
    return { ok: false, error: 'EXCEEDS_50MB_LIMIT' };
  }
  const roomId = (opts.roomId || '').trim();
  const localUrl = resolveWorkApiUrl('/__work/upload');
  // 로컬 PC 엔진(localUrl)이 없는 스마트폰·외부망 브라우저에서는 방장 본인 계정이든 초대 팀원이든
  // 반드시 '이 방 번호'에 등록된 방장 PC 직통 터널로만 S:\ 폴더에 업로드합니다 (다른 방 터널 대체 금지).
  const shouldUseTunnel = !localUrl || !opts.isHost;

  const diagBase = {
    op: 'upload',
    roomId,
    isHost: Boolean(opts.isHost),
    hasLocalEngine: Boolean(localUrl),
    fileSize: opts.file.size,
    fileExt: (opts.file.name.split('.').pop() || '').toLowerCase().slice(0, 8),
    activeSessionRoomId: activeHostTunnelSession?.roomId || '',
  };

  // 모바일 WebView(iOS WKFileUploadPanel · Android content://)에서 네트워크 await 도중 임시 파일 권한이 소멸되지 않도록
  // 함수 진입 첫 틱에 즉시 FileReader 읽기를 시작하고, 터널 업로드 시에는 서버 최신 터널 주소(preferServerFirst)를 병렬 조회합니다.
  let fileReadErrName = '';
  const readAsDataUrlImmediate = (targetFile: File) =>
    new Promise<string>((resolve) => {
      try {
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => {
          fileReadErrName = reader.error?.name || 'FileReaderError';
          resolve('');
        };
        reader.readAsDataURL(targetFile);
      } catch (err) {
        fileReadErrName = err instanceof Error ? err.name : 'FileReaderThrow';
        resolve('');
      }
    });

  const rawBase64Promise = readAsDataUrlImmediate(opts.file);
  const preparedFilePromise = shouldUseTunnel
    ? compressMobilePhotoForWorkUploadIfNeeded(opts.file)
    : Promise.resolve(opts.file);

  let tunnel: HostTunnelSession | null = null;
  let tunnelSource = '';
  let tunnelReason = '';
  if (shouldUseTunnel) {
    // 첫 시도에서 구 캐시 터널 주소에 60초 동안 매달리는 현상을 원천 차단하기 위해 서버 최신 터널 주소를 최우선 조회
    const resolved = await resolveHostTunnelForRoom(roomId, { preferServerFirst: true });
    tunnel = resolved.session;
    tunnelSource = resolved.source;
    tunnelReason = resolved.reason || '';
  }

  if (!localUrl && !tunnel && !roomId) {
    reportWorkClientDiag({ ...diagBase, stage: 'resolve_tunnel', reason: tunnelReason || 'TUNNEL_NOT_FOUND' });
    return { ok: false, error: tunnelReason || 'PC_ENGINE_OR_TUNNEL_NOT_CONNECTED' };
  }
  const effectiveFile = await preparedFilePromise;
  const base64Data =
    effectiveFile !== opts.file
      ? (await readAsDataUrlImmediate(effectiveFile)) || (await rawBase64Promise)
      : await rawBase64Promise;
  if (!base64Data) {
    reportWorkClientDiag({
      ...diagBase,
      stage: 'read_file',
      reason: fileReadErrName ? `READ_FILE_FAILED:${fileReadErrName}` : 'READ_FILE_FAILED',
    });
    return { ok: false, error: 'READ_FILE_FAILED' };
  }

  const rawFolderId = (opts.folderId || '').trim();
  const safeFileName = effectiveFile.name.replace(/[\\/]+/g, '_').trim() || 'upload_file';
  const presetSubfolderMap: Record<string, string> = {
    contracts: '01_계약서_법무문서',
    quotes: '02_견적서_엑셀문서',
    tax: '03_세금계산서_회계증빙',
    site: '04_현장시공_도면_미디어',
  };
  let resolvedRelPath = safeFileName;
  if (rawFolderId.startsWith('dir:') && rawFolderId.slice(4).trim()) {
    resolvedRelPath = `${rawFolderId.slice(4).trim()}/${safeFileName}`;
  } else if (rawFolderId in presetSubfolderMap) {
    resolvedRelPath = `${presetSubfolderMap[rawFolderId]}/${safeFileName}`;
  }

  const cleanFolderId = rawFolderId && rawFolderId !== 'all' ? rawFolderId : '';
  const buildFullBodyPayload = () =>
    JSON.stringify({
      fileName: safeFileName,
      relPath: resolvedRelPath,
      folderId: cleanFolderId,
      base64Data,
      author: opts.author || '',
      ...(roomId ? { workRoom: roomId } : {}),
    });

  const buildOptimisticUploadedDoc = (): WorkLoungeDocDto =>
    mapRawWorkFileToDto(
      {
        id: `up_${Date.now()}_${safeFileName}`,
        fileName: safeFileName,
        relPath: resolvedRelPath,
        folderId: cleanFolderId || 'root',
        byteSize: effectiveFile.size,
        author: opts.author || '팀원',
        updatedAt: new Date().toISOString(),
        ...(base64Data.startsWith('data:image/') && base64Data.length <= 450_000
          ? { imageBase64: base64Data }
          : {}),
      },
      0
    );

  // 1) 내 PC 엔진 연결 시 로컬 S:\에 즉시 기록 (20초 타임아웃으로 무한 대기 원천 차단)
  let localResult: { ok: boolean; relPath?: string; sDrivePath?: string; error?: string } | null =
    null;
  if (localUrl) {
    try {
      const res = await fetchWithTimeout(
        localUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: buildFullBodyPayload(),
        },
        20000
      );
      localResult = (await res.json()) as {
        ok: boolean;
        relPath?: string;
        sDrivePath?: string;
        error?: string;
      };
    } catch (err) {
      localResult = { ok: false, error: String(err) };
    }
  }

  // 2) 이 방 번호의 방장 PC 직통 HTTPS 터널로 전송 (Zero-Cloud · 서버 파일 저장 0 Byte 100% 준수)
  if (shouldUseTunnel) {
    const attempts: Array<Record<string, unknown>> = [];
    const pushToTunnel = async (ep: HostTunnelSession, attemptTag: string, timeoutMs = 22000) => {
      const t0 = Date.now();
      let tunnelHost = '';
      try {
        tunnelHost = new URL(ep.tunnelUrl).host;
      } catch {
        tunnelHost = ep.tunnelUrl.slice(0, 60);
      }
      try {
        // 500KB 초과 파일은 실내 LTE 약전계(2~4Mbps)에서도 타임아웃 없이 진행률이 매 2~3초마다 부드럽게 올라가도록
        // 525KB(Base64 700,000자, 4의 배수 무손실 슬라이스) 단위 + 2병렬(지연 시 1직렬 자동 감속) + 35초/55초 타임아웃으로 전송합니다!
        const pureB64 =
          base64Data.startsWith('data:') && base64Data.includes(',')
            ? base64Data.slice(base64Data.indexOf(',') + 1)
            : base64Data;
        const CHUNK_B64_CHARS = 700_000;
        if (pureB64.length > CHUNK_B64_CHARS) {
          const totalChunks = Math.ceil(pureB64.length / CHUNK_B64_CHARS);
          const uploadId = `up_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
          const chunkPath = withWorkRoomQuery('/__work/upload-chunk', ep.roomId);
          const cleanTunnelBase = ep.tunnelUrl.replace(/\/+$/, '');
          const chunkUrl = `${cleanTunnelBase}${chunkPath.startsWith('/') ? chunkPath : `/${chunkPath}`}`;
          let chunkUnsupported = false;
          const uploadState: {
            finalResp: { ok?: boolean; relPath?: string; sDrivePath?: string; error?: string } | null;
            abortReason: { ci: number; status: number; err: string } | null;
          } = { finalResp: null, abortReason: null };
          let completedChunks = 0;

          const sendOneChunk = async (ci: number): Promise<boolean> => {
            if (chunkUnsupported || uploadState.abortReason) return false;
            const isLast = ci === totalChunks - 1;
            const chunkBase64 = pureB64.slice(ci * CHUNK_B64_CHARS, (ci + 1) * CHUNK_B64_CHARS);
            const chunkBody = JSON.stringify({
              uploadId,
              fileName: safeFileName,
              relPath: resolvedRelPath,
              folderId: cleanFolderId,
              chunkIndex: ci,
              totalChunks,
              chunkBase64,
              author: opts.author || '',
              ...(roomId ? { workRoom: roomId } : {}),
            });
            let lastChunkStatus = 0;
            let lastChunkErr = '';
            const maxTries = isLast ? 3 : 3;
            const perChunkTimeoutMs = isLast ? 55000 : 35000;
            for (let cTry = 0; cTry < maxTries; cTry += 1) {
              if (chunkUnsupported || uploadState.abortReason) return false;
              const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
              const timer = ctrl ? setTimeout(() => ctrl.abort(), perChunkTimeoutMs) : null;
              try {
                const cRes = await fetch(chunkUrl, {
                  method: 'POST',
                  cache: 'no-store',
                  headers: {
                    'Content-Type': 'application/json',
                    ...(ep.accessKey ? { 'X-Ghosti-Work-Key': ep.accessKey } : {}),
                  },
                  body: chunkBody,
                  ...(ctrl ? { signal: ctrl.signal } : {}),
                });
                lastChunkStatus = cRes.status;
                if (cRes.status === 404 || cRes.status === 405) {
                  chunkUnsupported = true;
                  return false;
                }
                if (cRes.status === 530 || (cRes.status === 502 && ci === 0)) {
                  lastChunkErr = `DEAD_TUNNEL_HTTP_${cRes.status}`;
                  break;
                }
                const cText = await cRes.text().catch(() => '');
                let cj: { ok?: boolean; relPath?: string; sDrivePath?: string; error?: string } = {};
                try {
                  cj = JSON.parse(cText);
                } catch {
                  /* non-json */
                }
                if (cRes.ok && cj?.ok) {
                  completedChunks += 1;
                  opts.onProgress?.(
                    isLast ? 100 : Math.min(97, Math.max(3, Math.round((completedChunks / totalChunks) * 97)))
                  );
                  if (isLast) uploadState.finalResp = cj;
                  return true;
                }
                lastChunkErr = cj?.error || `HTTP_${cRes.status}`;
                if (cTry < maxTries - 1) await new Promise((r) => setTimeout(r, 500 * (cTry + 1)));
              } catch (err) {
                lastChunkErr = err instanceof Error ? err.message.slice(0, 120) : String(err).slice(0, 120);
                if (cTry < maxTries - 1) await new Promise((r) => setTimeout(r, 500 * (cTry + 1)));
              } finally {
                if (timer) clearTimeout(timer);
              }
            }
            if (!uploadState.abortReason) {
              uploadState.abortReason = { ci, status: lastChunkStatus || 502, err: lastChunkErr || 'CHUNK_UPLOAD_FAILED' };
            }
            return false;
          };

          // 0번 청크로 터널 생존 및 LTE 응답 속도 측정 후 2병렬(느리면 1직렬 자동 전환) ➔ 마지막 청크로 원자적 커밋
          opts.onProgress?.(2);
          const tFirst = Date.now();
          const firstOk = await sendOneChunk(0);
          const firstMs = Date.now() - tFirst;
          if (firstOk && totalChunks > 2 && !chunkUnsupported && !uploadState.abortReason) {
            let nextIdx = 1;
            const lastNonFinal = totalChunks - 2;
            const workerCount = firstMs > 4500 ? 1 : Math.min(2, lastNonFinal);
            await Promise.all(
              Array.from({ length: workerCount }, async () => {
                while (!chunkUnsupported && !uploadState.abortReason) {
                  const cur = nextIdx;
                  if (cur > lastNonFinal) break;
                  nextIdx += 1;
                  const ok = await sendOneChunk(cur);
                  if (!ok) break;
                }
              })
            );
          }
          if (firstOk && totalChunks > 1 && !chunkUnsupported && !uploadState.abortReason) {
            await sendOneChunk(totalChunks - 1);
          }

          if (uploadState.abortReason && !chunkUnsupported) {
            attempts.push({
              attempt: `${attemptTag}:chunk_${uploadState.abortReason.ci}/${totalChunks}`,
              tunnelHost,
              sessionRoomId: ep.roomId,
              httpStatus: uploadState.abortReason.status,
              serverError: uploadState.abortReason.err,
              ms: Date.now() - t0,
            });
            return null;
          }
          if (!chunkUnsupported && uploadState.finalResp?.ok) {
            return uploadState.finalResp as { ok: boolean; relPath?: string; sDrivePath?: string; error?: string };
          }
        }

        const uploadPath = withWorkRoomQuery('/__work/upload', ep.roomId);
        const tRes = await fetchViaWebRtcOrHttpFallback(
          ep.tunnelUrl,
          uploadPath,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(ep.accessKey ? { 'X-Ghosti-Work-Key': ep.accessKey } : {}),
            },
            body: buildFullBodyPayload(),
          },
          timeoutMs
        );
        const text = await tRes.text().catch(() => '');
        let tj: { ok?: boolean; relPath?: string; sDrivePath?: string; error?: string } = {};
        try {
          tj = JSON.parse(text);
        } catch {
          /* non-json */
        }
        if (tRes.ok && tj?.ok) {
          return tj as { ok: boolean; relPath?: string; sDrivePath?: string; error?: string };
        }
        attempts.push({
          attempt: attemptTag,
          tunnelHost,
          sessionRoomId: ep.roomId,
          httpStatus: tRes.status,
          serverError: tj?.error || '',
          bodyHead: tj?.error ? '' : text.slice(0, 120),
          ms: Date.now() - t0,
        });
        return null;
      } catch (err) {
        attempts.push({
          attempt: attemptTag,
          tunnelHost,
          sessionRoomId: ep.roomId,
          httpStatus: 0,
          networkError: err instanceof Error ? `${err.name}: ${err.message}`.slice(0, 160) : String(err).slice(0, 160),
          ms: Date.now() - t0,
        });
        return null;
      }
    };

    const activeEp: HostTunnelSession | null = tunnel;
    if (activeEp) {
      const pushed = await pushToTunnel(activeEp, `first:${tunnelSource}`, 22000);
      if (pushed) {
        if (roomId) void notifyWorkRoomSyncSignal(roomId, 'file_uploaded', pushed.relPath || resolvedRelPath);
        return {
          ...(localResult?.ok ? localResult : pushed),
          stagedDoc: buildOptimisticUploadedDoc(),
        };
      }
    }

    // 일시적 네트워크 전환 또는 방장 PC 재접속 찰나일 때 0 Byte 신호로 최신 직통 터널·파이프 상태를 즉시 조회한 뒤 재전송
    if (roomId) {
      const signaled = await notifyWorkRoomSyncSignal(roomId, 'request_fresh_tunnel');
      if (signaled.hostTunnel?.tunnelUrl) {
        setActiveHostTunnelSession(roomId, signaled.hostTunnel);
      }
    }
    for (let retryIdx = 1; retryIdx <= 3; retryIdx += 1) {
      await new Promise((r) => setTimeout(r, retryIdx === 1 ? 700 : 1200));
      const refreshed = await resolveHostTunnelForRoom(roomId, { forceRefresh: true });
      const freshEp = refreshed.session || activeEp;
      if (freshEp) {
        const retried = await pushToTunnel(freshEp, `retry_${retryIdx}:server`, 22000);
        if (retried) {
          if (roomId) void notifyWorkRoomSyncSignal(roomId, 'file_uploaded', retried.relPath || resolvedRelPath);
          return {
            ...(localResult?.ok ? localResult : retried),
            stagedDoc: buildOptimisticUploadedDoc(),
          };
        }
      }
    }

    const last = attempts[attempts.length - 1] || {};
    const lastErr =
      String(last.serverError || '') ||
      (last.httpStatus ? `HTTP_${last.httpStatus}` : '') ||
      String(last.networkError || last.reason || tunnelReason || 'TUNNEL_UPLOAD_FAILED');
    reportWorkClientDiag({ ...diagBase, stage: 'tunnel_upload', attempts, finalError: lastErr });
    if (!localResult?.ok) {
      return { ok: false, error: lastErr };
    }
  }

  if (localResult?.ok && roomId) {
    void notifyWorkRoomSyncSignal(roomId, 'file_uploaded', localResult.relPath || resolvedRelPath);
  }

  if (!localResult?.ok) {
    reportWorkClientDiag({
      ...diagBase,
      stage: 'local_upload',
      finalError: localResult?.error || 'UPLOAD_FAILED',
    });
  }
  return localResult || { ok: false, error: 'UPLOAD_FAILED' };
}

/**
 * [Zero-Cloud 직통 터널 조회] 외부 팀원(집·현장·LTE·모바일)이 방장 PC의 상시 아웃바운드 HTTPS 터널에서
 * S:\ 파일 목록과 본문·표 미리보기를 대기시간 0초로 직접 가져옵니다 (서버 파일 저장 0 Byte).
 */
export async function fetchWorkFilesFromHostTunnel(
  tunnelUrl?: string,
  accessKey?: string,
  timeoutMs = 8000
): Promise<{
  ok: boolean;
  docs: WorkLoungeDocDto[];
  deletedTombstones: WorkDeletedTombstoneMap;
}> {
  const cleanUrl = (tunnelUrl || activeHostTunnelSession?.tunnelUrl || '').trim().replace(/\/+$/, '');
  const cleanKey = (accessKey ?? activeHostTunnelSession?.accessKey ?? '').trim();
  if (!cleanUrl) {
    return { ok: false, docs: [], deletedTombstones: {} };
  }
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    // ?lite=1: 첫 진입 목록 JSON에서 무거운 인라인 이미지 Base64를 제외해 터널 응답을 5초 -> 0.15초로 단축 (우측 미리보기 클릭 시 직통 스트리밍)
    const res = await fetch(`${cleanUrl}/__work/files?lite=1&_ts=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: cleanKey ? { 'X-Ghosti-Work-Key': cleanKey } : {},
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });
    if (!res.ok) {
      return { ok: false, docs: [], deletedTombstones: {} };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      files?: Array<Record<string, unknown>>;
      localDeletedTombstones?: WorkDeletedTombstoneMap;
    };
    if (!data?.ok || !Array.isArray(data.files)) {
      return { ok: false, docs: [], deletedTombstones: {} };
    }
    const mappedDocs = data.files.map((rf, idx) => mapRawWorkFileToDto(rf, idx));
    const liveRelLowSet = new Set(
      mappedDocs.map((d) => d.relPath.replace(/\\/g, '/').replace(/^\/+/, '').trim().toLowerCase())
    );
    const cleanedTombs = normalizeWorkTombstoneMap(data.localDeletedTombstones);
    for (const k of Object.keys(cleanedTombs)) {
      if (liveRelLowSet.has(k.toLowerCase())) {
        delete cleanedTombs[k];
      }
    }
    return {
      ok: true,
      docs: mappedDocs,
      deletedTombstones: cleanedTombs,
    };
  } catch {
    return { ok: false, docs: [], deletedTombstones: {} };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function fetchWorkLocksFromHostTunnel(
  tunnelUrl?: string,
  accessKey?: string
): Promise<{
  ok: boolean;
  locks: Record<string, string | null>;
}> {
  const cleanUrl = (tunnelUrl || activeHostTunnelSession?.tunnelUrl || '').trim().replace(/\/+$/, '');
  const cleanKey = (accessKey ?? activeHostTunnelSession?.accessKey ?? '').trim();
  if (!cleanUrl) return { ok: false, locks: {} };
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 2500) : null;
  try {
    const res = await fetch(`${cleanUrl}/__work/locks`, {
      method: 'GET',
      headers: cleanKey ? { 'X-Ghosti-Work-Key': cleanKey } : {},
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });
    if (!res.ok) return { ok: false, locks: {} };
    const data = (await res.json()) as {
      ok?: boolean;
      locks?: Record<string, string | null>;
    };
    if (!data?.ok || !data.locks || typeof data.locks !== 'object') {
      return { ok: false, locks: {} };
    }
    const cleanLocks: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(data.locks)) {
      const sanitized = sanitizeWorkLockOwner(v, '팀원');
      if (sanitized) cleanLocks[k] = sanitized;
    }
    return { ok: true, locks: cleanLocks };
  } catch {
    return { ok: false, locks: {} };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

let lastRegisteredHostTunnelSig = '';
let lastHostTunnelAliveVerifyAtMs = 0;

export async function notifyWorkRoomSyncSignal(
  roomId: string,
  reason: 'file_uploaded' | 'request_fresh_tunnel' = 'file_uploaded',
  relPath = ''
): Promise<{ ok: boolean; hostTunnel?: WorkHostTunnelEndpointDto }> {
  const cleanRoomId = (roomId || '').trim();
  if (!cleanRoomId || !hasAuthenticatedHubAccountSession()) {
    return { ok: false };
  }
  try {
    const res = await callGhostiServerBridge<{
      hostTunnel?: WorkHostTunnelEndpointDto;
    }>('work_notify_room_sync', {
      roomId: cleanRoomId,
      reason,
      ...(relPath ? { relPath } : {}),
    });
    return { ok: Boolean(res.ok), hostTunnel: res.hostTunnel };
  } catch {
    return { ok: false };
  }
}

export async function ensureLocalHostOutboundTunnelAndRegister(
  roomId: string,
  extra?: {
    masterServerName?: string;
    backupServers?: WorkBackupServerNodeDto[];
    forceRegister?: boolean;
    verifyAlive?: boolean;
  }
): Promise<{
  ok: boolean;
  status: string;
  tunnelUrl: string;
  accessKey: string;
}> {
  const cleanRoomId = (roomId || '').trim();
  if (!zCoreBridge.isConnected || !cleanRoomId) {
    return { ok: false, status: 'disconnected', tunnelUrl: '', accessKey: '' };
  }
  try {
    const startPayload = {
      action: 'start',
      roomId: cleanRoomId,
      ...(extra?.masterServerName ? { masterServerName: extra.masterServerName } : {}),
      ...(extra?.backupServers ? { backupServers: extra.backupServers } : {}),
      ...(extra?.verifyAlive ? { verifyAlive: true } : {}),
    };
    const res = await fetch(getZCoreUrl('/__work/tunnel'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(startPayload),
    });
    if (!res.ok) {
      return { ok: false, status: 'error', tunnelUrl: '', accessKey: '' };
    }
    let data = (await res.json()) as {
      ok?: boolean;
      status?: string;
      tunnelUrl?: string;
      accessKey?: string;
    };
    let tunnelUrl = (data.tunnelUrl || '').trim().replace(/\/+$/, '');
    let accessKey = (data.accessKey || '').trim();
    let status = data.status || (tunnelUrl ? 'connected' : 'starting');

    const pollLocalTunnelUntilReady = async (maxTicks = 15) => {
      for (let attempt = 0; attempt < maxTicks; attempt += 1) {
        await new Promise((r) => setTimeout(r, 1000));
        if (!zCoreBridge.isConnected) break;
        try {
          const pollRes = await fetch(getZCoreUrl('/__work/tunnel'), { method: 'GET' });
          if (!pollRes.ok) break;
          data = (await pollRes.json()) as typeof data;
          tunnelUrl = (data.tunnelUrl || '').trim().replace(/\/+$/, '');
          accessKey = (data.accessKey || accessKey).trim();
          status = data.status || (tunnelUrl ? 'connected' : 'starting');
          if (tunnelUrl || (status !== 'starting' && status !== 'downloading_binary')) {
            break;
          }
        } catch {
          break;
        }
      }
    };

    // cloudflared/ssh 최초 기동(starting / downloading_binary) 시 20초 주기까지 방치하지 않고 1초 간격으로 즉시 대기 후 서버에 터널 등록!
    if (!tunnelUrl && (status === 'starting' || status === 'downloading_binary')) {
      await pollLocalTunnelUntilReady(15);
    }

    // 외부 직통 터널·무저장 파이프 불응(502 Bad Gateway 등) 시 방장 브라우저가 즉시 감지해 새 연결로 자가 복구
    const nowMs = Date.now();
    if (
      tunnelUrl &&
      (extra?.verifyAlive || extra?.forceRegister || nowMs - lastHostTunnelAliveVerifyAtMs >= 18000)
    ) {
      lastHostTunnelAliveVerifyAtMs = nowMs;
      let isExternalAlive = false;
      try {
        const pRes = await fetchWithTimeout(
          withWorkRoomQuery(`${tunnelUrl}/__work/locks`, cleanRoomId),
          {
            method: 'GET',
            headers: accessKey ? { 'X-Ghosti-Work-Key': accessKey } : {},
          },
          2200
        );
        isExternalAlive = pRes.ok;
      } catch {
        isExternalAlive = false;
      }
      if (!isExternalAlive && zCoreBridge.isConnected) {
        try {
          await fetch(getZCoreUrl('/__work/tunnel'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'stop' }),
          });
          const restartRes = await fetch(getZCoreUrl('/__work/tunnel'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(startPayload),
          });
          if (restartRes.ok) {
            data = (await restartRes.json()) as typeof data;
            tunnelUrl = (data.tunnelUrl || '').trim().replace(/\/+$/, '');
            accessKey = (data.accessKey || accessKey).trim();
            status = data.status || (tunnelUrl ? 'connected' : 'starting');
            if (!tunnelUrl) {
              await pollLocalTunnelUntilReady(10);
            }
          }
        } catch {
          /* ignore restart error */
        }
      }
    }

    if (tunnelUrl && hasAuthenticatedHubAccountSession()) {
      const regSig = `${cleanRoomId}::${tunnelUrl}::${accessKey}::${extra?.masterServerName || ''}::${JSON.stringify(extra?.backupServers || [])}`;
      if (extra?.forceRegister || regSig !== lastRegisteredHostTunnelSig) {
        const regRes = await callGhostiServerBridge('work_register_tunnel', {
          roomId: cleanRoomId,
          tunnelUrl,
          accessKey,
          ...(extra?.masterServerName ? { masterServerName: extra.masterServerName } : {}),
          ...(extra?.backupServers ? { backupServers: extra.backupServers } : {}),
        });
        if (!regRes.ok) {
          return { ok: false, status: 'forbidden_not_host', tunnelUrl: '', accessKey: '' };
        }
        lastRegisteredHostTunnelSig = regSig;
      }
      setActiveHostTunnelSession(cleanRoomId, {
        tunnelUrl,
        accessKey,
        masterServerName: extra?.masterServerName,
        backupServers: extra?.backupServers,
      });
    }
    return {
      ok: Boolean(data.ok && tunnelUrl),
      status: tunnelUrl ? 'connected' : status,
      tunnelUrl,
      accessKey,
    };
  } catch {
    return { ok: false, status: 'error', tunnelUrl: '', accessKey: '' };
  }
}

export async function pullSyncRemoteWorkFilesToLocalSDrive(
  remoteDocs: WorkLoungeDocDto[],
  opts?: {
    roomId?: string;
    inviteToken?: string;
    deletedTombstones?: WorkDeletedTombstoneMap;
    mirrorAuthoritative?: boolean;
  }
): Promise<{ ok: boolean; syncedCount: number; removedCount: number }> {
  if (!zCoreBridge.isConnected) {
    return { ok: false, syncedCount: 0, removedCount: 0 };
  }
  const tombstones = normalizeWorkTombstoneMap(opts?.deletedTombstones);
  const inlineItems = remoteDocs
    .filter((d) => Boolean(d.inlineSyncBase64) && !lookupWorkTombstone(tombstones, d.relPath))
    .map((d) => ({
      relPath: d.relPath,
      sha256: d.sha256,
      byteSize: d.byteSize,
      fileMtimeIso: d.fileMtimeIso,
      uploaderNickname: d.author,
      base64Data: d.inlineSyncBase64,
    }));

  // 방 번호(roomId)로 결속된 방장 PC 직통 터널/무저장 파이프 주소를 확보해 Z-코어 네이티브 4병렬 바이너리 엔진으로 위임 (Base64 부풀림·순차 병목 0%)
  const tunnel = opts?.roomId
    ? (await resolveHostTunnelForRoom(opts.roomId, { preferServerFirst: true })).session
    : activeHostTunnelSession;
  const remoteCatalog = remoteDocs
    .filter(
      (d) =>
        !d.inlineSyncBase64 &&
        !lookupWorkTombstone(tombstones, d.relPath) &&
        d.byteSize >= 0 &&
        d.byteSize <= 50 * 1024 * 1024
    )
    .map((d) => ({
      relPath: d.relPath,
      sha256: d.sha256,
      byteSize: d.byteSize,
      fileMtimeIso: d.fileMtimeIso,
      uploaderNickname: d.author,
    }));

  let syncedTotal = 0;
  let removedTotal = 0;
  let pullHttpOk = true;

  const canMirrorAuthoritative =
    Boolean(opts?.mirrorAuthoritative) && (remoteCatalog.length === 0 || Boolean(tunnel?.tunnelUrl));

  if (
    inlineItems.length > 0 ||
    remoteCatalog.length > 0 ||
    Object.keys(tombstones).length > 0 ||
    canMirrorAuthoritative
  ) {
    try {
      const res = await fetchWithTimeout(
        getZCoreUrl('/__work/pull-sync'),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            files: inlineItems,
            remoteCatalog,
            deletedTombstones: tombstones,
            mirrorAuthoritative: canMirrorAuthoritative,
            authoritativeRelPaths: remoteDocs
              .filter((d) => !lookupWorkTombstone(tombstones, d.relPath))
              .map((d) => d.relPath),
            ...(tunnel?.tunnelUrl
              ? {
                  peerTunnelUrl: tunnel.tunnelUrl,
                  peerTunnelAccessKey: tunnel.accessKey || '',
                }
              : {}),
          }),
        },
        35000
      );
      if (res.ok) {
        const json = (await res.json()) as {
          ok?: boolean;
          syncedCount?: number;
          removedByTombstoneCount?: number;
        };
        syncedTotal += Number(json?.syncedCount || 0);
        removedTotal += Number(json?.removedByTombstoneCount || 0);
      } else {
        pullHttpOk = false;
      }
    } catch {
      pullHttpOk = false;
    }
  }

  return {
    ok: pullHttpOk && (remoteCatalog.length === 0 || Boolean(tunnel?.tunnelUrl)),
    syncedCount: syncedTotal,
    removedCount: removedTotal,
  };
}

export interface WorkFileDownloadProgressInfo {
  percent: number;
  loadedBytes: number;
  totalBytes: number;
  loadedLabel: string;
  totalLabel: string;
}

export interface WorkFileDownloadResult {
  ok: boolean;
  saveLocationLabel: string;
  sizeLabel: string;
  sharedFile?: File;
  directDownloadUrl?: string;
}

function resolveSaveLocationGuideLabel(): string {
  if (isIosMobileBrowserOrApp()) {
    return '아이폰 [파일 앱 > 다운로드( 또는 나의 iPhone )] 폴더';
  }
  if (isAndroidMobileBrowserOrApp()) {
    return '스마트폰 [내 파일(파일 앱) > 다운로드(Download)] 폴더 및 상단 알림창';
  }
  return '내 PC [다운로드(Downloads)] 폴더';
}

async function readResponseBlobWithProgress(
  res: Response,
  fallbackTotalBytes: number,
  onProgress?: (info: WorkFileDownloadProgressInfo) => void
): Promise<Blob> {
  const headerLen = Number(res.headers.get('Content-Length') || 0);
  const expectedTotal = headerLen > 0 ? headerLen : Math.max(0, fallbackTotalBytes || 0);
  if (!res.body || typeof res.body.getReader !== 'function') {
    const blob = await res.blob();
    const finalSize = blob.size || expectedTotal;
    onProgress?.({
      percent: 100,
      loadedBytes: finalSize,
      totalBytes: finalSize,
      loadedLabel: formatBytesLabel(finalSize),
      totalLabel: formatBytesLabel(finalSize),
    });
    return blob;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  onProgress?.({
    percent: 5,
    loadedBytes: 0,
    totalBytes: expectedTotal,
    loadedLabel: '0.0 KB',
    totalLabel: expectedTotal > 0 ? formatBytesLabel(expectedTotal) : '계산 중',
  });

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(value);
      loaded += value.byteLength;
      const pct =
        expectedTotal > 0
          ? Math.min(99, Math.max(8, Math.round((loaded / expectedTotal) * 100)))
          : 70;
      onProgress?.({
        percent: pct,
        loadedBytes: loaded,
        totalBytes: expectedTotal || loaded,
        loadedLabel: formatBytesLabel(loaded),
        totalLabel: formatBytesLabel(expectedTotal || loaded),
      });
    }
  }

  const mime = res.headers.get('Content-Type') || 'application/octet-stream';
  const blob = new Blob(chunks as BlobPart[], { type: mime });
  const finalTotal = blob.size || loaded || expectedTotal;
  onProgress?.({
    percent: 100,
    loadedBytes: finalTotal,
    totalBytes: finalTotal,
    loadedLabel: formatBytesLabel(finalTotal),
    totalLabel: formatBytesLabel(finalTotal),
  });
  return blob;
}

async function deliverDownloadedWorkBlobToDevice(
  blob: Blob,
  doc: WorkLoungeDocDto,
  directTunnelAttachmentUrl?: string
): Promise<WorkFileDownloadResult> {
  const mime = blob.type || 'application/octet-stream';
  const safeFile = new File([blob], doc.fileName, { type: mime });
  const finalSizeLabel = formatBytesLabel(blob.size || doc.byteSize || 0);
  const saveLocationLabel = resolveSaveLocationGuideLabel();

  // 1) Capacitor Android 네이티브 앱: WebView 내부 blob: 링크는 시스템 DownloadManager가 무시하므로,
  //    인증된 직통 첨부 URL(allowNavigation 외부 도메인 -> 시스템 브라우저 DownloadManager 자동 이관)로
  //    [내 파일 > 다운로드(Download)] 폴더 저장 + 상단바 다운로드 완료 알림을 즉시 실행합니다.
  if (isCapacitorAndroidRuntime() && directTunnelAttachmentUrl) {
    try {
      const extLink = document.createElement('a');
      extLink.href = directTunnelAttachmentUrl;
      extLink.target = '_blank';
      extLink.rel = 'noopener noreferrer';
      document.body.appendChild(extLink);
      extLink.click();
      extLink.remove();
      return {
        ok: true,
        saveLocationLabel,
        sizeLabel: finalSizeLabel,
        sharedFile: safeFile,
        directDownloadUrl: directTunnelAttachmentUrl,
      };
    } catch {
      /* fallback below */
    }
  }

  // 2) Capacitor iOS 네이티브 앱(또는 Android 오프라인 인라인 폴백): 공식 OS 파일 공유 시트([파일에 저장]) 즉시 호출
  if (isCapacitorIosRuntime() || (isCapacitorAndroidRuntime() && !directTunnelAttachmentUrl)) {
    const nav = navigator as Navigator & {
      canShare?: (data?: ShareData) => boolean;
    };
    if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [safeFile] }))) {
      try {
        await nav.share({
          files: [safeFile],
          title: doc.fileName,
        });
      } catch {
        /* 사용자가 시트를 닫아도 아래 재저장 버튼(sharedFile)으로 언제든 다시 저장 가능 */
      }
      return {
        ok: true,
        saveLocationLabel,
        sizeLabel: finalSizeLabel,
        sharedFile: safeFile,
        directDownloadUrl: directTunnelAttachmentUrl,
      };
    }
  }

  // 3) 데스크톱 브라우저 & 모바일 웹 브라우저(Chrome / Safari / Samsung Internet): 표준 다운로드 트리거
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = doc.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(objUrl), 8000);

  return {
    ok: true,
    saveLocationLabel,
    sizeLabel: finalSizeLabel,
    sharedFile: safeFile,
    directDownloadUrl: directTunnelAttachmentUrl,
  };
}

export async function downloadWorkFileOriginalWithMeta(
  doc: WorkLoungeDocDto,
  opts?: {
    roomId?: string;
    inviteToken?: string;
    onProgress?: (info: WorkFileDownloadProgressInfo) => void;
  }
): Promise<WorkFileDownloadResult> {
  const failResult: WorkFileDownloadResult = {
    ok: false,
    saveLocationLabel: resolveSaveLocationGuideLabel(),
    sizeLabel: doc.sizeLabel || formatBytesLabel(doc.byteSize || 0),
  };

  // 1순위: 내 PC 엔진 연결 시 로컬 S:\에서 즉시 스트리밍 다운로드
  if (zCoreBridge.isConnected) {
    try {
      const res = await fetch(
        getZCoreUrl(`/__work/download?relPath=${encodeURIComponent(doc.relPath)}`)
      );
      if (res.ok) {
        const blob = await readResponseBlobWithProgress(res, doc.byteSize, opts?.onProgress);
        return deliverDownloadedWorkBlobToDevice(blob, doc);
      }
    } catch {
      /* fallback below */
    }
  }

  // 2순위: '이 방 번호'에 등록된 방장 PC 직통 터널에서 직접 스트리밍 다운로드 (서버 저장 0 Byte · 다른 방 터널 대체 금지)
  const tryTunnelDownload = async (ep: HostTunnelSession): Promise<WorkFileDownloadResult | null> => {
    const baseUrl = withWorkRoomQuery(
      `${ep.tunnelUrl}/__work/download?relPath=${encodeURIComponent(doc.relPath)}`,
      ep.roomId
    );
    const directUrl = `${baseUrl}${ep.accessKey ? `&workKey=${encodeURIComponent(ep.accessKey)}` : ''}`;
    const res = await fetch(baseUrl, {
      method: 'GET',
      headers: ep.accessKey ? { 'X-Ghosti-Work-Key': ep.accessKey } : {},
    });
    if (!res.ok) return null;
    const blob = await readResponseBlobWithProgress(res, doc.byteSize, opts?.onProgress);
    return deliverDownloadedWorkBlobToDevice(blob, doc, directUrl);
  };

  const dlRoomId = (opts?.roomId || '').trim();
  const firstEp = dlRoomId
    ? (await resolveHostTunnelForRoom(dlRoomId)).session
    : activeHostTunnelSession?.tunnelUrl
    ? activeHostTunnelSession
    : null;
  if (firstEp) {
    try {
      const firstTry = await tryTunnelDownload(firstEp);
      if (firstTry?.ok) return firstTry;
    } catch {
      /* refresh tunnel below */
    }
    if (dlRoomId) {
      const refreshed = await resolveHostTunnelForRoom(dlRoomId, { forceRefresh: true });
      if (refreshed.session) {
        const secondTry = await tryTunnelDownload(refreshed.session).catch(() => null);
        if (secondTry?.ok) return secondTry;
      }
    }
  }

  // 3순위: Realtime Broadcast로 이미 수신된 경량 인라인 데이터
  if (doc.inlineSyncBase64) {
    try {
      const raw = doc.inlineSyncBase64.includes(',')
        ? doc.inlineSyncBase64.split(',', 2)[1]
        : doc.inlineSyncBase64;
      const bin = atob(raw);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        bytes[i] = bin.charCodeAt(i);
      }
      const blob = new Blob([bytes]);
      opts?.onProgress?.({
        percent: 100,
        loadedBytes: blob.size,
        totalBytes: blob.size,
        loadedLabel: formatBytesLabel(blob.size),
        totalLabel: formatBytesLabel(blob.size),
      });
      return deliverDownloadedWorkBlobToDevice(blob, doc);
    } catch {
      return failResult;
    }
  }
  return failResult;
}

export async function downloadWorkFileOriginal(
  doc: WorkLoungeDocDto,
  opts?: {
    roomId?: string;
    inviteToken?: string;
    onProgress?: (info: WorkFileDownloadProgressInfo) => void;
  }
): Promise<boolean> {
  const res = await downloadWorkFileOriginalWithMeta(doc, opts);
  return res.ok;
}

export async function deleteWorkFileShared(opts: {
  roomId?: string;
  relPath: string;
  actorNickname?: string;
  deletedAt?: string;
}): Promise<{ ok: boolean; deletedTombstones?: WorkDeletedTombstoneMap; message?: string }> {
  const cleanRel = (opts.relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!cleanRel) return { ok: false };
  const deletedAt = opts.deletedAt || new Date().toISOString();
  const actor = opts.actorNickname || '팀원';

  const effectiveRoomId =
    (opts.roomId || '').trim() || readCachedMyWorkRoomMeta()?.roomId || '';

  let localTombstones: WorkDeletedTombstoneMap | undefined;
  if (zCoreBridge.isConnected) {
    try {
      const lRes = await fetch(getZCoreUrl('/__work/delete-file'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          relPath: cleanRel,
          actorNickname: actor,
          deletedAt,
        }),
      });
      if (lRes.ok) {
        const lj = (await lRes.json().catch(() => ({}))) as {
          ok?: boolean;
          localDeletedTombstones?: WorkDeletedTombstoneMap;
          message?: string;
        };
        if (lj?.ok === false) {
          return { ok: false, message: lj.message };
        }
        if (lj?.localDeletedTombstones) {
          localTombstones = normalizeWorkTombstoneMap(lj.localDeletedTombstones);
        }
      }
    } catch {
      /* ignore */
    }
  } else {
    // 외부 팀원/모바일 삭제 시 방장 PC 직통 터널(만료·실패 시 1회 강제 재조회)로 방장 PC OS [휴지통] 안전 이동 보장
    const tryRemoteDelete = async (session: WorkHostTunnelEndpointDto | null) => {
      const base = (session?.tunnelUrl || '').trim().replace(/\/+$/, '');
      if (!base) return false;
      try {
        const r = await fetch(`${base}/__work/delete-file`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(session?.accessKey ? { 'X-Ghosti-Work-Key': session.accessKey } : {}),
          },
          body: JSON.stringify({
            relPath: cleanRel,
            actorNickname: actor,
            deletedAt,
          }),
        });
        if (r.ok) {
          const j = (await r.json().catch(() => ({}))) as { ok?: boolean };
          if (j?.ok !== false) return true;
        }
      } catch {
        /* ignore */
      }
      return false;
    };

    let sess: WorkHostTunnelEndpointDto | null =
      activeHostTunnelSession && (!effectiveRoomId || activeHostTunnelSession.roomId === effectiveRoomId)
        ? activeHostTunnelSession
        : null;
    if (!sess && effectiveRoomId) {
      sess = (await resolveHostTunnelForRoom(effectiveRoomId)).session;
    }
    const delOk = await tryRemoteDelete(sess);
    if (!delOk && effectiveRoomId) {
      const refreshed = (await resolveHostTunnelForRoom(effectiveRoomId, { forceRefresh: true })).session;
      await tryRemoteDelete(refreshed);
    }
  }

  if (effectiveRoomId && hasAuthenticatedHubAccountSession()) {
    const srv = await callGhostiServerBridge<{
      deletedTombstones?: WorkDeletedTombstoneMap;
      message?: string;
    }>('work_delete_file', {
      roomId: effectiveRoomId,
      relPath: cleanRel,
      actorNickname: actor,
    });
    return {
      ok: Boolean(srv.ok),
      message: srv.message,
      deletedTombstones: normalizeWorkTombstoneMap({
        ...(localTombstones || {}),
        ...(srv.deletedTombstones || {}),
      }),
    };
  }
  return { ok: true, deletedTombstones: localTombstones };
}

export async function toggleHideWorkFileNative(relPath: string): Promise<boolean> {
  if (!zCoreBridge.isConnected) return false;
  try {
    const res = await fetch(getZCoreUrl('/__work/toggle-hide'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ relPath }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function setWorkNightPowerSaveNative(
  enabled: boolean,
  turnOffMonitor = true
): Promise<{
  ok: boolean;
  enabled: boolean;
  monitorTurnedOff?: boolean;
  message?: string;
}> {
  if (!zCoreBridge.isConnected) {
    return {
      ok: false,
      enabled: false,
      message: 'PC 엔진을 연결하면 퇴근 시 모니터만 끄고 S: 드라이브 직통 연결을 24시간 유지합니다.',
    };
  }
  try {
    const res = await fetch(getZCoreUrl('/__work/night-power-save'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled, turnOffMonitor }),
    });
    if (!res.ok) return { ok: false, enabled: false };
    return (await res.json()) as {
      ok: boolean;
      enabled: boolean;
      monitorTurnedOff?: boolean;
      message?: string;
    };
  } catch {
    return { ok: false, enabled: false };
  }
}

export async function manageWorkBackupServersNative(opts: {
  subAction:
    | 'get'
    | 'save'
    | 'sync-now'
    | 'promote-master'
    | 'mirror-from-tunnel'
    | 'list-versions'
    | 'restore-version';
  masterServerName?: string;
  newMasterServerName?: string;
  backupServers?: WorkBackupServerNodeDto[];
  localBackupServerDir?: string;
  secondaryBackupServerDir?: string;
  tunnelUrl?: string;
  accessKey?: string;
  versionId?: string;
  relPath?: string;
  roomId?: string;
  email?: string;
}): Promise<{
  ok: boolean;
  masterServerName?: string;
  isPromotedMaster?: boolean;
  targetDir?: string;
  mounted?: boolean;
  driveLetter?: string;
  tunnel?: { ok?: boolean; status?: string; tunnelUrl?: string; accessKey?: string };
  backupServers?: WorkBackupServerNodeDto[];
  localBackupServerDir?: string;
  secondaryBackupServerDir?: string;
  lastActiveBackupDir?: string;
  lastBackupSyncedAt?: string;
  lastBackupSyncedCount?: number;
  newlyCopiedCount?: number;
  primaryFreeGb?: number;
  warningLowDisk?: boolean;
  warningDiskMsg?: string;
  targetSlotUsed?: number;
  versions?: WorkBackupVersionItemDto[];
  relPath?: string;
  fileName?: string;
  message?: string;
}> {
  if (!zCoreBridge.isConnected) {
    return { ok: false };
  }
  try {
    const res = await fetch(getZCoreUrl('/__work/backup-servers'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts),
    });
    if (!res.ok) return { ok: false };
    return (await res.json()) as {
      ok: boolean;
      masterServerName?: string;
      isPromotedMaster?: boolean;
      targetDir?: string;
      mounted?: boolean;
      driveLetter?: string;
      tunnel?: { ok?: boolean; status?: string; tunnelUrl?: string; accessKey?: string };
      backupServers?: WorkBackupServerNodeDto[];
      localBackupServerDir?: string;
      secondaryBackupServerDir?: string;
      lastActiveBackupDir?: string;
      lastBackupSyncedAt?: string;
      lastBackupSyncedCount?: number;
      newlyCopiedCount?: number;
      primaryFreeGb?: number;
      warningLowDisk?: boolean;
      warningDiskMsg?: string;
      targetSlotUsed?: number;
      versions?: WorkBackupVersionItemDto[];
      relPath?: string;
      fileName?: string;
      message?: string;
    };
  } catch {
    return { ok: false };
  }
}

export async function promoteBackupPcToMasterOnServer(opts: {
  roomId: string;
  tunnelUrl: string;
  accessKey: string;
  masterServerName: string;
}): Promise<{
  ok: boolean;
  hostTunnel?: WorkHostTunnelEndpointDto;
  message?: string;
}> {
  if (!opts.roomId || !opts.tunnelUrl || !hasAuthenticatedHubAccountSession()) {
    return { ok: false };
  }
  const res = await callGhostiServerBridge<{
    hostTunnel?: WorkHostTunnelEndpointDto;
    message?: string;
  }>('work_promote_backup_to_master', opts);
  if (res.ok && res.hostTunnel?.tunnelUrl) {
    setActiveHostTunnelSession(opts.roomId, res.hostTunnel);
  }
  return {
    ok: Boolean(res.ok),
    hostTunnel: res.hostTunnel,
    message: res.message,
  };
}

export async function reportBackupNodeMirrorStatusOnServer(opts: {
  roomId: string;
  freeGb?: number;
  lowSpace?: boolean;
  mirroredCount?: number;
  lastMirroredAt?: string;
}): Promise<{ ok: boolean; backupServers?: WorkBackupServerNodeDto[] }> {
  if (!opts.roomId || !hasAuthenticatedHubAccountSession()) {
    return { ok: false };
  }
  const res = await callGhostiServerBridge<{ backupServers?: WorkBackupServerNodeDto[] }>(
    'work_report_backup_node_status',
    opts
  );
  return {
    ok: Boolean(res.ok),
    backupServers: Array.isArray(res.backupServers) ? res.backupServers : undefined,
  };
}

export async function restoreDeletedWorkFileShared(opts: {
  roomId?: string;
  relPath: string;
}): Promise<{
  ok: boolean;
  restoredRealFile?: boolean;
  localDeletedTombstones?: WorkDeletedTombstoneMap;
  message?: string;
}> {
  const cleanRel = (opts.relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!cleanRel) return { ok: false };

  let restoredRes: {
    ok: boolean;
    restoredRealFile?: boolean;
    localDeletedTombstones?: WorkDeletedTombstoneMap;
    message?: string;
  } | null = null;

  // 1) 로컬 Z-코어 직결 복원 시도
  if (zCoreBridge.isConnected) {
    try {
      const res = await fetch(getZCoreUrl('/__work/restore-deleted'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relPath: cleanRel }),
      });
      if (res.ok) {
        const parsed = (await res.json()) as {
          ok: boolean;
          restoredRealFile?: boolean;
          localDeletedTombstones?: WorkDeletedTombstoneMap;
          message?: string;
        };
        if (parsed?.ok) {
          restoredRes = parsed;
        }
      }
    } catch {
      /* fallback to tunnel below */
    }
  }

  const effectiveRoomId =
    (opts.roomId || '').trim() || readCachedMyWorkRoomMeta()?.roomId || '';

  // 2) 원격 팀원/모바일(또는 방장 PC 터널 경유 삭제 건)인 경우 방장 PC 직통 터널(만료·실패 시 1회 강제 재조회)로 실물 원복
  if (!restoredRes) {
    const tryRemoteRestore = async (session: WorkHostTunnelEndpointDto | null) => {
      const base = (session?.tunnelUrl || '').trim().replace(/\/+$/, '');
      if (!base) return null;
      try {
        const res = await fetch(`${base}/__work/restore-deleted`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(session?.accessKey ? { 'X-Ghosti-Work-Key': session.accessKey } : {}),
          },
          body: JSON.stringify({ relPath: cleanRel }),
        });
        if (res.ok) {
          const parsed = (await res.json()) as {
            ok: boolean;
            restoredRealFile?: boolean;
            localDeletedTombstones?: WorkDeletedTombstoneMap;
            message?: string;
          };
          if (parsed?.ok) {
            return parsed;
          }
        }
      } catch {
        /* ignore */
      }
      return null;
    };

    let sess: WorkHostTunnelEndpointDto | null =
      activeHostTunnelSession && (!effectiveRoomId || activeHostTunnelSession.roomId === effectiveRoomId)
        ? activeHostTunnelSession
        : null;
    if (!sess && effectiveRoomId) {
      sess = (await resolveHostTunnelForRoom(effectiveRoomId)).session;
    }
    restoredRes = await tryRemoteRestore(sess);
    if (!restoredRes && effectiveRoomId) {
      const refreshed = (await resolveHostTunnelForRoom(effectiveRoomId, { forceRefresh: true })).session;
      restoredRes = await tryRemoteRestore(refreshed);
    }
  }

  // 3) 실물 복원이 확인된 경우 서버 공유 Tombstone 즉시 해제 (15초 주기 조회 시 구 Tombstone으로 재삭제되는 현상 100% 차단)
  if (restoredRes?.ok && effectiveRoomId && hasAuthenticatedHubAccountSession()) {
    try {
      const srv = await callGhostiServerBridge<{
        deletedTombstones?: WorkDeletedTombstoneMap;
      }>('work_restore_deleted_file', {
        roomId: effectiveRoomId,
        relPath: cleanRel,
      });
      if (srv.ok && srv.deletedTombstones) {
        restoredRes.localDeletedTombstones = normalizeWorkTombstoneMap(srv.deletedTombstones);
      }
    } catch {
      /* ignore */
    }
  }

  return restoredRes || { ok: false, message: '방장 PC와 연결되지 않아 실물 파일을 복원하지 못했습니다. 잠시 후 다시 시도하거나 PC 휴지통을 확인해 주세요.' };
}

export async function updateWorkRoomMemberRoleOnServer(opts: {
  roomId: string;
  memberEmail: string;
  role: 'editor' | 'viewer';
}): Promise<{ ok: boolean; members?: WorkRoomServerMemberDto[] }> {
  if (!opts.roomId || !opts.memberEmail || !hasAuthenticatedHubAccountSession()) {
    return { ok: false };
  }
  // 권한 변경 직후 즉시 F5를 눌러도 브라우저 커널이 DB PATCH 요청을 끝까지 완수하도록 keepalive 활성화
  const res = await callGhostiServerBridge<{ members?: WorkRoomServerMemberDto[] }>(
    'work_set_member_role',
    opts,
    { keepalive: true }
  );
  return {
    ok: Boolean(res.ok),
    members: Array.isArray(res.members) ? sortWorkRoomServerMembers(res.members) : undefined,
  };
}

export async function removeWorkRoomMemberOnServer(opts: {
  roomId: string;
  memberEmail?: string;
}): Promise<{ ok: boolean; members?: WorkRoomServerMemberDto[]; inviteToken?: string }> {
  if (!opts.roomId || !hasAuthenticatedHubAccountSession()) return { ok: false };
  const res = await callGhostiServerBridge<{
    members?: WorkRoomServerMemberDto[];
    inviteToken?: string;
    rotatedHostAccessKey?: string;
  }>('work_remove_member', opts, { keepalive: true });
  if (res.ok && typeof window !== 'undefined') {
    if (res.rotatedHostAccessKey && res.rotatedHostAccessKey.length >= 24) {
      fetch('http://127.0.0.1:5199/__work/tunnel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'rotate-key', accessKey: res.rotatedHostAccessKey }),
      }).catch(() => null);
    }
    window.dispatchEvent(new Event('ghosti:subscription-updated'));
  }
  if (res.ok && res.inviteToken && typeof window !== 'undefined') {
    try {
      const scopeEmail = resolveCurrentWorkAccountEmail();
      const prevRaw = localStorage.getItem(`${MY_WORK_ROOM_CACHE_PREFIX}${scopeEmail}`);
      if (prevRaw) {
        const prevObj = JSON.parse(prevRaw) as Record<string, unknown>;
        if (prevObj?.roomId === opts.roomId) {
          localStorage.setItem(
            `${MY_WORK_ROOM_CACHE_PREFIX}${scopeEmail}`,
            JSON.stringify({ ...prevObj, inviteToken: res.inviteToken })
          );
        }
      }
    } catch {
      /* ignore */
    }
  }
  return {
    ok: Boolean(res.ok),
    members: Array.isArray(res.members) ? sortWorkRoomServerMembers(res.members) : undefined,
    inviteToken: res.inviteToken,
  };
}

export async function revokeAndRotateWorkInviteOnServer(roomId: string): Promise<{
  ok: boolean;
  inviteToken?: string;
}> {
  if (!roomId || !hasAuthenticatedHubAccountSession()) return { ok: false };
  const res = await callGhostiServerBridge<{ inviteToken?: string }>('work_revoke_invite', {
    roomId,
  });
  return { ok: Boolean(res.ok && res.inviteToken), inviteToken: res.inviteToken };
}

export async function openGhostSearchForWorkSDrive(query?: string): Promise<boolean> {
  if (!zCoreBridge.isConnected) return false;
  const cleanQ = (query || '').trim();
  try {
    const res = await fetch(getZCoreUrl('/__merlin/open-ghost-search'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stage: cleanQ ? 'medium' : 'small',
        query: cleanQ,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const LOCAL_WORK_PREVIEW_PREFIX = 'ghosti_work_preview_cache_v3::';

export async function cacheWorkRoomPreviewLocally(
  roomId: string,
  docs: WorkLoungeDocDto[],
  accountEmail?: string
): Promise<void> {
  if (typeof window === 'undefined' || !roomId) return;
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    const slim = docs.slice(0, 120).map((d) => ({
      ...d,
      inlineSyncBase64: undefined,
      imageBase64: d.imageBase64 && d.imageBase64.length <= 45_000 ? d.imageBase64 : undefined,
    }));
    localStorage.setItem(
      `${LOCAL_WORK_PREVIEW_PREFIX}${scopeEmail}::${roomId}`,
      JSON.stringify(slim)
    );
  } catch {
    /* ignore quota */
  }
}

export function loadCachedWorkRoomPreviewSync(
  roomId: string,
  accountEmail?: string
): WorkLoungeDocDto[] {
  if (typeof window === 'undefined' || !roomId) return [];
  try {
    const scopeEmail = resolveCurrentWorkAccountEmail(accountEmail);
    if (!scopeEmail || scopeEmail === 'anonymous') return [];
    const raw = localStorage.getItem(`${LOCAL_WORK_PREVIEW_PREFIX}${scopeEmail}::${roomId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WorkLoungeDocDto[]) : [];
  } catch {
    return [];
  }
}

export async function loadCachedWorkRoomPreview(
  roomId: string,
  accountEmail?: string
): Promise<WorkLoungeDocDto[]> {
  return loadCachedWorkRoomPreviewSync(roomId, accountEmail);
}

export async function fetchWorkRoomCloudPreview(inviteToken: string): Promise<{
  ok: boolean;
  roomTitle?: string;
  hostNickname?: string;
  requiresLoginForDirectTunnel?: boolean;
  docs: WorkLoungeDocDto[];
  deletedTombstones: WorkDeletedTombstoneMap;
}> {
  const cleanToken = (inviteToken || '').trim();
  if (!cleanToken) return { ok: false, docs: [], deletedTombstones: {} };
  const res = await callGhostiServerBridge<{
    requiresLoginForDirectTunnel?: boolean;
    room?: { roomTitle?: string; hostNickname?: string };
    files?: Array<Record<string, unknown>>;
    deletedTombstones?: WorkDeletedTombstoneMap;
  }>('work_get_preview', { inviteToken: cleanToken }, { allowAnonymous: true });

  if (!res.ok) {
    return { ok: false, docs: [], deletedTombstones: {} };
  }
  return {
    ok: true,
    roomTitle: res.room?.roomTitle,
    hostNickname: res.room?.hostNickname,
    requiresLoginForDirectTunnel: Boolean(res.requiresLoginForDirectTunnel),
    docs: Array.isArray(res.files) ? res.files.map((f, idx) => mapRawWorkFileToDto(f, idx)) : [],
    deletedTombstones: normalizeWorkTombstoneMap(res.deletedTombstones),
  };
}

export async function fetchWorkRoomAuthedState(
  roomId: string,
  inviteToken?: string,
  opts?: { skipBlockingTunnelFetch?: boolean }
): Promise<{
  ok: boolean;
  role?: 'host' | 'editor' | 'viewer';
  seatLimit?: number;
  requireHostApproval?: boolean;
  myApprovalStatus?: 'approved' | 'pending';
  members?: WorkRoomServerMemberDto[];
  hostTunnel?: WorkHostTunnelEndpointDto;
  docs: WorkLoungeDocDto[];
  deletedTombstones: WorkDeletedTombstoneMap;
  reason?: string;
  message?: string;
}> {
  if (!roomId || !hasAuthenticatedHubAccountSession()) {
    return { ok: false, docs: [], deletedTombstones: {} };
  }
  const res = await callGhostiServerBridge<{
    role?: 'host' | 'editor' | 'viewer';
    seatLimit?: number;
    requireHostApproval?: boolean;
    myApprovalStatus?: 'approved' | 'pending';
    members?: WorkRoomServerMemberDto[];
    hostTunnel?: WorkHostTunnelEndpointDto;
    files?: Array<Record<string, unknown>>;
    pendingUploads?: Array<Record<string, unknown>>;
    deletedTombstones?: WorkDeletedTombstoneMap;
    reason?: string;
    message?: string;
  }>('work_get_room_state', {
    roomId,
    inviteToken: inviteToken || '',
    nickname: resolveCleanWorkClientNickname(),
  });

  if (!res.ok) {
    return {
      ok: false,
      docs: [],
      deletedTombstones: {},
      reason: res.reason,
      message: res.message,
    };
  }

  const tombstones = normalizeWorkTombstoneMap(res.deletedTombstones);
  const sortedMembers = Array.isArray(res.members)
    ? sortWorkRoomServerMembers(res.members)
    : undefined;
  let tunnelDocs: WorkLoungeDocDto[] = [];
  if (res.hostTunnel?.tunnelUrl && res.myApprovalStatus !== 'pending') {
    setActiveHostTunnelSession(roomId, res.hostTunnel);
    // skipBlockingTunnelFetch 활성화 시 팀원 목록(members)·권한을 0ms 먼저 반환하고 터널 파일 조회는 비동기로 분리
    if (!opts?.skipBlockingTunnelFetch && (!zCoreBridge.isConnected || res.role !== 'host')) {
      const fromTunnel = await fetchWorkFilesFromHostTunnel(
        res.hostTunnel.tunnelUrl,
        res.hostTunnel.accessKey
      );
      if (fromTunnel.ok) {
        tunnelDocs = fromTunnel.docs;
      }
    }
  }

  return {
    ok: true,
    role: res.role,
    seatLimit: res.seatLimit,
    requireHostApproval: Boolean(res.requireHostApproval),
    myApprovalStatus: res.myApprovalStatus === 'pending' ? 'pending' : 'approved',
    members: sortedMembers,
    hostTunnel: res.hostTunnel,
    docs: tunnelDocs,
    deletedTombstones: tombstones,
  };
}

export async function updateWorkRoomSettingsOnServer(opts: {
  roomId: string;
  requireHostApproval: boolean;
}): Promise<{ ok: boolean; requireHostApproval?: boolean; reason?: string }> {
  if (!opts.roomId || !hasAuthenticatedHubAccountSession()) return { ok: false };
  const res = await callGhostiServerBridge<{
    requireHostApproval?: boolean;
    reason?: string;
  }>('work_set_room_settings', {
    roomId: opts.roomId,
    requireHostApproval: Boolean(opts.requireHostApproval),
  });
  return {
    ok: Boolean(res.ok),
    requireHostApproval: Boolean(res.requireHostApproval),
    reason: res.reason,
  };
}

export async function updateWorkRoomTitleOnServer(opts: {
  roomId: string;
  roomTitle: string;
}): Promise<{ ok: boolean; roomId?: string; roomTitle?: string; reason?: string }> {
  const roomTitle = (opts.roomTitle || '').trim().slice(0, 40);
  if (!opts.roomId || !roomTitle || !hasAuthenticatedHubAccountSession()) {
    return { ok: false, reason: 'ROOM_TITLE_REQUIRED' };
  }
  const res = await callGhostiServerBridge<{
    roomId?: string;
    roomTitle?: string;
    reason?: string;
  }>('work_update_room_title', {
    roomId: opts.roomId,
    roomTitle,
  });
  return {
    ok: Boolean(res.ok),
    roomId: res.roomId || opts.roomId,
    roomTitle: res.roomTitle || roomTitle,
    reason: res.reason,
  };
}

export async function updateWorkRoomMemberProfileOnServer(opts: {
  roomId: string;
  realName: string;
  jobTitle: string;
}): Promise<{
  ok: boolean;
  realName?: string;
  jobTitle?: string;
  nickname?: string;
  members?: WorkRoomServerMemberDto[];
  reason?: string;
}> {
  const realName = (opts.realName || '').trim().slice(0, 20);
  const jobTitle = (opts.jobTitle || '').trim().slice(0, 20);
  if (!opts.roomId || !realName || !jobTitle || !hasAuthenticatedHubAccountSession()) {
    return { ok: false, reason: 'REAL_NAME_AND_JOB_TITLE_REQUIRED' };
  }
  const res = await callGhostiServerBridge<{
    realName?: string;
    jobTitle?: string;
    nickname?: string;
    members?: WorkRoomServerMemberDto[];
    reason?: string;
  }>('work_update_member_profile', {
    roomId: opts.roomId,
    realName,
    jobTitle,
  });
  return {
    ok: Boolean(res.ok),
    realName: res.realName,
    jobTitle: res.jobTitle,
    nickname: res.nickname,
    members: Array.isArray(res.members) ? sortWorkRoomServerMembers(res.members) : undefined,
    reason: res.reason,
  };
}

export async function reviewWorkRoomMemberApprovalOnServer(opts: {
  roomId: string;
  memberEmail: string;
  decision: 'approve' | 'reject';
}): Promise<{
  ok: boolean;
  decision?: 'approve' | 'reject';
  members?: WorkRoomServerMemberDto[];
  reason?: string;
}> {
  if (!opts.roomId || !opts.memberEmail || !hasAuthenticatedHubAccountSession()) {
    return { ok: false };
  }
  const res = await callGhostiServerBridge<{
    decision?: 'approve' | 'reject';
    members?: WorkRoomServerMemberDto[];
    reason?: string;
  }>('work_review_member_approval', {
    roomId: opts.roomId,
    memberEmail: opts.memberEmail.trim().toLowerCase(),
    decision: opts.decision,
  });
  return {
    ok: Boolean(res.ok),
    decision: res.decision,
    members: Array.isArray(res.members) ? sortWorkRoomServerMembers(res.members) : undefined,
    reason: res.reason,
  };
}

export async function upsertWorkFilesToSupabase(opts: {
  roomId: string;
  docs: WorkLoungeDocDto[];
  actorNickname: string;
  isHost?: boolean;
}): Promise<{
  ok: boolean;
  mergedDocs?: WorkLoungeDocDto[];
  deletedTombstones?: WorkDeletedTombstoneMap;
  uploadedLargeBlob?: boolean;
}> {
  // [Zero-Cloud 원칙]: 서버에는 파일·본문을 업로드하지 않으며, 방장 PC(방장 전용)의 상시 HTTPS 직통 터널과 Tombstone 상태만 동기화합니다.
  if (!opts.roomId || !hasAuthenticatedHubAccountSession()) {
    return { ok: false };
  }
  if (opts.isHost) {
    await ensureLocalHostOutboundTunnelAndRegister(opts.roomId);
  }
  const res = await callGhostiServerBridge<{
    deletedTombstones?: WorkDeletedTombstoneMap;
    hostTunnel?: WorkHostTunnelEndpointDto;
  }>('work_get_room_state', {
    roomId: opts.roomId,
  });
  if (res.ok && res.hostTunnel?.tunnelUrl) {
    setActiveHostTunnelSession(opts.roomId, res.hostTunnel);
  }
  return {
    ok: Boolean(res.ok),
    deletedTombstones: normalizeWorkTombstoneMap(res.deletedTombstones),
    uploadedLargeBlob: false,
  };
}

export function connectWorkRoomRealtimeChannel(opts: {
  roomId: string;
  peerId: string;
  email?: string;
  nickname: string;
  role: 'host' | 'editor' | 'viewer';
  getLocalDocs: () => WorkLoungeDocDto[];
  getLocalMembers?: () => WorkRoomServerMemberDto[];
  onSubscribed?: () => void;
  onRemoteSnapshot: (docs: WorkLoungeDocDto[]) => void;
  onRemoteFileDeleted: (relPath: string, deletedAt: string) => void;
  onRemoteLockMap: (locksByRelPath: Record<string, string | null>) => void;
  onPresenceMembers: (members: WorkRoomPresenceMember[]) => void;
  onRemoteTunnelEndpoint?: (tunnel: WorkHostTunnelEndpointDto) => void;
  onRemoteMembersUpdated?: (members: WorkRoomServerMemberDto[]) => void;
  onRemotePendingUploadStaged?: (payload: Record<string, unknown>) => void;
}): {
  broadcastSnapshot: (docs: WorkLoungeDocDto[]) => void;
  broadcastFileDeleted: (relPath: string, deletedAt: string) => void;
  broadcastLocks: (locksByRelPath: Record<string, string | null>) => void;
  broadcastTunnelEndpoint: (tunnel: WorkHostTunnelEndpointDto) => void;
  broadcastMembersUpdated: (members: WorkRoomServerMemberDto[]) => void;
  broadcastPendingUploadStaged: (payload?: Record<string, unknown>) => void;
  dispose: () => void;
} {
  let channel: RealtimeChannel | null = null;
  let activeSbClient: typeof supabase = null;
  let disposed = false;

  const stripHeavyPayload = (docs: WorkLoungeDocDto[]) => {
    // Supabase Realtime WebSocket 프레임 한도(~250KB) 초과로 전체 브로드캐스트가 드롭되는 현상 원천 차단:
    // 본문 요약·썸네일을 경량화하고 inlineSyncBase64 총합을 140KB 이내로 제한 (원본·전체 미리보기는 방장 PC HTTPS 직통 터널에서 무손실 수신)
    let inlineBudgetRemaining = 140_000;
    return docs.slice(0, 120).map((d) => {
      let safeInline: string | undefined;
      if (
        d.inlineSyncBase64 &&
        d.inlineSyncBase64.length <= 60_000 &&
        d.inlineSyncBase64.length <= inlineBudgetRemaining
      ) {
        safeInline = d.inlineSyncBase64;
        inlineBudgetRemaining -= d.inlineSyncBase64.length;
      }
      return {
        ...d,
        fullTextPreview: d.fullTextPreview ? d.fullTextPreview.slice(0, 900) : d.fullTextPreview,
        imageBase64: d.imageBase64 && d.imageBase64.length <= 18_000 ? d.imageBase64 : undefined,
        inlineSyncBase64: safeInline,
      };
    });
  };

  const start = async () => {
    // 비로그인 상태에서는 업무방 Realtime 채널 연결을 허용하지 않음 (Fail-Closed)
    if (!hasAuthenticatedHubAccountSession()) return;
    // RLS 보호 Realtime 채널(ghosti:room:<roomId>, to authenticated) 통과를 위해 반드시 인증 JWT가 탑재된 authedSb 사용!
    const authedSb = await ensureGhostiAuthedSupabaseClient();
    if (disposed) return;
    const sbClient = authedSb || supabase;
    if (!sbClient) return;
    activeSbClient = sbClient;

    channel = sbClient.channel(`ghosti:room:${opts.roomId}`, {
      config: {
        broadcast: { self: false },
        presence: { key: opts.peerId },
      },
    });

    channel
      .on('presence', { event: 'sync' }, () => {
        if (!channel || disposed) return;
        const state = channel.presenceState<WorkRoomPresenceMember>();
        const list: WorkRoomPresenceMember[] = [];
        for (const entries of Object.values(state)) {
          if (Array.isArray(entries) && entries[0]) {
            list.push(entries[0]);
          }
        }
        opts.onPresenceMembers(list);
      })
      .on('broadcast', { event: 'REQUEST_WORK_SNAPSHOT' }, () => {
        if (!channel || disposed || opts.role !== 'host') return;
        const curDocs = opts.getLocalDocs();
        if (curDocs.length > 0) {
          void channel.send({
            type: 'broadcast',
            event: 'WORK_SNAPSHOT',
            payload: {
              sender: opts.peerId,
              senderRole: 'host',
              docs: stripHeavyPayload(curDocs),
            },
          });
        }
        if (
          activeHostTunnelSession &&
          activeHostTunnelSession.roomId === opts.roomId &&
          activeHostTunnelSession.tunnelUrl
        ) {
          void channel.send({
            type: 'broadcast',
            event: 'WORK_TUNNEL_ENDPOINT',
            payload: activeHostTunnelSession,
          });
        }
      })
      .on('broadcast', { event: 'WORK_SNAPSHOT' }, ({ payload }) => {
        if (
          disposed ||
          !payload?.docs ||
          !Array.isArray(payload.docs) ||
          payload.sender === opts.peerId ||
          (payload.senderRole && payload.senderRole !== 'host')
        ) {
          return;
        }
        opts.onRemoteSnapshot(payload.docs as WorkLoungeDocDto[]);
      })
      .on('broadcast', { event: 'WORK_FILE_DELETED' }, ({ payload }) => {
        if (disposed || !payload?.relPath) return;
        opts.onRemoteFileDeleted(
          String(payload.relPath),
          String(payload.deletedAt || new Date().toISOString())
        );
      })
      .on('broadcast', { event: 'WORK_LOCK_UPDATE' }, ({ payload }) => {
        if (disposed || !payload?.locks) return;
        opts.onRemoteLockMap(payload.locks as Record<string, string | null>);
      })
      .on('broadcast', { event: 'WORK_TUNNEL_ENDPOINT' }, ({ payload }) => {
        if (disposed || !payload?.tunnelUrl) return;
        const ep: WorkHostTunnelEndpointDto = {
          tunnelUrl: String(payload.tunnelUrl),
          accessKey: String(payload.accessKey || ''),
          updatedAt: new Date().toISOString(),
          masterServerName: payload.masterServerName,
          backupServers: payload.backupServers,
        };
        setActiveHostTunnelSession(opts.roomId, ep);
        opts.onRemoteTunnelEndpoint?.(ep);
      })
      .on('broadcast', { event: 'WORK_MEMBERS_UPDATED' }, ({ payload }) => {
        if (disposed || !Array.isArray(payload?.members)) return;
        opts.onRemoteMembersUpdated?.(
          sortWorkRoomServerMembers(payload.members as WorkRoomServerMemberDto[])
        );
      })
      .on('broadcast', { event: 'WORK_PENDING_UPLOAD_STAGED' }, ({ payload }) => {
        if (disposed) return;
        opts.onRemotePendingUploadStaged?.((payload || {}) as Record<string, unknown>);
      })
      .on('broadcast', { event: 'WORK_ROOM_SYNC_SIGNAL' }, ({ payload }) => {
        if (disposed) return;
        opts.onRemotePendingUploadStaged?.((payload || {}) as Record<string, unknown>);
      })
      .subscribe(async (status) => {
        if (status !== 'SUBSCRIBED' || !channel || disposed) return;
        await channel.track({
          peerId: opts.peerId,
          email: (opts.email || '').trim().toLowerCase() || undefined,
          nickname: opts.nickname,
          role: opts.role,
          sDriveConnected: zCoreBridge.isConnected,
          onlineAt: new Date().toISOString(),
        });
        opts.onSubscribed?.();
        void channel.send({
          type: 'broadcast',
          event: 'REQUEST_WORK_SNAPSHOT',
          payload: { requester: opts.peerId },
        });
        if (opts.role === 'host') {
          const curDocs = opts.getLocalDocs();
          if (curDocs.length > 0) {
            void channel.send({
              type: 'broadcast',
              event: 'WORK_SNAPSHOT',
              payload: {
                sender: opts.peerId,
                senderRole: 'host',
                docs: stripHeavyPayload(curDocs),
              },
            });
          }
        }
      });
  };

  void start();

  return {
    broadcastSnapshot: (docs: WorkLoungeDocDto[]) => {
      if (!channel || disposed || opts.role !== 'host') return;
      void channel.send({
        type: 'broadcast',
        event: 'WORK_SNAPSHOT',
        payload: {
          sender: opts.peerId,
          senderRole: 'host',
          docs: stripHeavyPayload(docs),
        },
      });
    },
    broadcastFileDeleted: (relPath: string, deletedAt: string) => {
      if (!channel || disposed) return;
      void channel.send({
        type: 'broadcast',
        event: 'WORK_FILE_DELETED',
        payload: { sender: opts.peerId, relPath, deletedAt },
      });
    },
    broadcastLocks: (locksByRelPath: Record<string, string | null>) => {
      if (!channel || disposed) return;
      void channel.send({
        type: 'broadcast',
        event: 'WORK_LOCK_UPDATE',
        payload: { sender: opts.peerId, locks: locksByRelPath },
      });
    },
    broadcastTunnelEndpoint: (tunnel: WorkHostTunnelEndpointDto) => {
      if (!channel || disposed) return;
      void channel.send({
        type: 'broadcast',
        event: 'WORK_TUNNEL_ENDPOINT',
        payload: tunnel,
      });
    },
    broadcastMembersUpdated: (members: WorkRoomServerMemberDto[]) => {
      if (!channel || disposed) return;
      void channel.send({
        type: 'broadcast',
        event: 'WORK_MEMBERS_UPDATED',
        payload: { sender: opts.peerId, members: sortWorkRoomServerMembers(members) },
      });
    },
    broadcastPendingUploadStaged: (payload?: Record<string, unknown>) => {
      if (!channel || disposed) return;
      void channel.send({
        type: 'broadcast',
        event: 'WORK_PENDING_UPLOAD_STAGED',
        payload: { sender: opts.peerId, ...(payload || {}) },
      });
    },
    dispose: () => {
      disposed = true;
      if (channel && activeSbClient) {
        void activeSbClient.removeChannel(channel);
        channel = null;
      }
    },
  };
}
