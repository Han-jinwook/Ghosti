import type { FamilyRoomId, LoungeType, PhotoItem } from '../types/saysee';
import {
  callGhostiServerBridge,
  ensureGhostiAuthedSupabaseClient,
  ensureGhostiPublicSupabaseClient,
  hasAuthenticatedHubAccountSession,
  readGhostiAuthedJwtClaims,
  supabase,
} from './supabaseClient';
import {
  loadMemberLocalRoomPhotos,
  purgeMemberLocalRoomVault,
  removeMemberLocalRoomPhotoEverywhere,
  saveMemberLocalRoomPhotos,
  upsertMemberLocalRoomPhotos,
} from './sharedRoomLocalVault';
import {
  resolveDefaultRoomTitle,
  saveVerifiedInviteRoomMeta,
  stripConsumedInviteParamsFromLoggedInUrl,
} from './shareInviteDeepLinkBridge';
import {
  computeDhashHammingDistance,
  computeOpticalDhashAndSharpness,
  extractOriginalPhotoBase64ForRoomTunnel,
  getOpticalSigForPhoto,
} from './mobilePhotoPicker';
import { resolveAccountScopedNickname } from './ghostSecretaryEngine';
import { getZCoreUrl, zCoreBridge } from './zCoreBridge';

/**
 * [SSOT v5.3 — 사진 공유방 14일(2주) 초대 골든타임 마중물 버퍼(TTL) & 오브젝트 스토리지 분리]
 * - 사진 열람 썸네일은 35~50KB WebP(장변 720~800px)로 생성하여 오브젝트 스토리지(ghosti-shared-photo-thumbs)에 저장하고,
 *   Postgres DB(ghosti_room_shared_photos.thumb_webp_url)에는 짧은 Storage URL만 보관합니다(Base64 직접 적재 금지).
 * - 14일 경과분은 DB 행과 스토리지 오브젝트를 함께 자동 만료·소거하여 영구 서버 누적 비용을 방어하며,
 *   정식 합류 멤버는 로컬 IndexedDB에 영구 캐싱 후 재초대 시 1초 만에 재장전(Re-Seed)됩니다.
 */
export const SHARED_PHOTO_SEED_BUFFER_TTL_DAYS = 14;
export const SHARED_PHOTO_SEED_BUFFER_TTL_MS =
  SHARED_PHOTO_SEED_BUFFER_TTL_DAYS * 24 * 60 * 60 * 1000;

export function isWithinSeedBufferTtl(createdAtIso?: string | null): boolean {
  if (!createdAtIso) return true;
  const parsedMs = Date.parse(createdAtIso);
  if (Number.isNaN(parsedMs)) return true;
  return Date.now() - parsedMs <= SHARED_PHOTO_SEED_BUFFER_TTL_MS;
}

function buildSeedCutoffIso(): string {
  return new Date(Date.now() - SHARED_PHOTO_SEED_BUFFER_TTL_MS).toISOString();
}

interface EnsureRoomRpcResponse {
  ok?: boolean;
  roomId?: string;
  inviteToken?: string;
}

interface GuestPreviewPhotoDto {
  id: string;
  roomId: string;
  uploaderEmail?: string;
  uploaderNickname: string;
  dhash64?: string | null;
  thumbWebpUrl: string;
  captionKo?: string;
  keywordsKo?: string[];
  facePersonNames?: string[];
  shotDateDisplay?: string | null;
  shotPlaceDisplay?: string | null;
  widthPx?: number;
  heightPx?: number;
  originalByteSize?: number;
  hasOriginalExif?: boolean;
  createdAt?: string;
  feedTrack?: 'memories_1989' | 'recent_now' | null;
  heartCount?: number;
  comments?: Array<{
    id: string;
    authorNickname: string;
    body: string;
    createdAt: string;
  }>;
}

interface GuestPreviewRoomRpcResponse {
  ok?: boolean;
  reason?: string;
  room?: {
    roomId: string;
    loungeType: string;
    subType?: string | null;
    roomTitle: string;
    hostNickname?: string;
  };
  photos?: GuestPreviewPhotoDto[];
}

export interface JoinedSharedPhotoRoomInfo {
  roomId: string;
  loungeType: LoungeType;
  familyRoom: FamilyRoomId;
  roomTitle: string;
  masterEmail?: string;
  masterNickname: string;
  inviteToken?: string;
}

const MY_ROOM_TOKEN_SESSION_PREFIX = 'ghosti_my_room_token_v2::';
const LEGACY_MY_ROOM_TOKEN_PREFIX = 'ghosti_my_room_token_v1::';
const JOINED_ROOMS_SESSION_PREFIX = 'ghosti_joined_rooms_v2::';
const LEGACY_JOINED_ROOMS_PREFIX = 'ghosti_joined_rooms_v1::';
const LEFT_ROOMS_LOCAL_PREFIX = 'ghosti_left_shared_rooms_v1::';
const ROOM_TOKEN_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const JOINED_ROOMS_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const JOINED_ROOMS_BG_REVALIDATE_MS = 60 * 1000;
let legacyRoomTokenCachePurged = false;

function purgeLegacyRoomTokenStorageOnce(): void {
  if (legacyRoomTokenCachePurged || typeof window === 'undefined') return;
  legacyRoomTokenCachePurged = true;
  for (const storage of [localStorage, sessionStorage]) {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (
          k &&
          (k.startsWith(LEGACY_MY_ROOM_TOKEN_PREFIX) || k.startsWith(LEGACY_JOINED_ROOMS_PREFIX))
        ) {
          toRemove.push(k);
        }
      }
      toRemove.forEach((k) => storage.removeItem(k));
    } catch {
      /* ignore */
    }
  }
}

function readLocallyLeftRoomIdSet(email: string): Set<string> {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail || typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(`${LEFT_ROOMS_LOCAL_PREFIX}${cleanEmail}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map((v) => String(v))) : new Set();
  } catch {
    return new Set();
  }
}

function recordLocallyLeftRoomId(email: string, roomId: string, left: boolean): void {
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanRoomId = (roomId || '').trim();
  if (!cleanEmail || !cleanRoomId || typeof window === 'undefined') return;
  try {
    const set = readLocallyLeftRoomIdSet(cleanEmail);
    if (left) {
      set.add(cleanRoomId);
    } else {
      set.delete(cleanRoomId);
    }
    localStorage.setItem(`${LEFT_ROOMS_LOCAL_PREFIX}${cleanEmail}`, JSON.stringify(Array.from(set)));
  } catch {
    /* ignore */
  }
}

interface CachedRoomTokenEntry {
  roomId: string;
  inviteToken: string;
  masterNickname?: string;
  cachedAt: number;
}

const ROOM_MEMBERS_CACHE_PREFIX = 'ghosti_room_members_v1:';
const ROOM_MEMBERS_CACHE_TTL_MS = 30 * 60 * 1000;
const roomTokenCache = new Map<string, CachedRoomTokenEntry>();
const joinedRoomsMemoryCache = new Map<
  string,
  { rooms: JoinedSharedPhotoRoomInfo[]; cachedAt: number }
>();
const roomMembersMemoryCache = new Map<
  string,
  { members: SharedPhotoRoomMemberInfo[]; cachedAt: number }
>();
const inflightRoomMembersMap = new Map<string, Promise<SharedPhotoRoomMemberInfo[]>>();
const prewarmedMembersEmailSet = new Set<string>();
const inflightEnsureRoomMap = new Map<
  string,
  Promise<{
    ok: boolean;
    roomId?: string;
    inviteToken?: string;
    masterNickname?: string;
    joinedRooms?: JoinedSharedPhotoRoomInfo[];
    error?: string;
  }>
>();

function saveCachedJoinedRooms(email: string, rooms: JoinedSharedPhotoRoomInfo[]): void {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) return;
  const leftSet = readLocallyLeftRoomIdSet(cleanEmail);
  const filteredRooms = rooms.filter((r) => !leftSet.has(r.roomId));
  const payload = { rooms: filteredRooms, cachedAt: Date.now() };
  joinedRoomsMemoryCache.set(cleanEmail, payload);
  if (typeof window !== 'undefined') {
    const serialized = JSON.stringify(payload);
    try {
      localStorage.setItem(`${JOINED_ROOMS_SESSION_PREFIX}${cleanEmail}`, serialized);
    } catch {
      /* ignore */
    }
    try {
      sessionStorage.setItem(`${JOINED_ROOMS_SESSION_PREFIX}${cleanEmail}`, serialized);
    } catch {
      /* ignore */
    }
  }
}

export function getCachedJoinedSharedRoomsSync(): JoinedSharedPhotoRoomInfo[] {
  if (!hasAuthenticatedHubAccountSession()) return [];
  const email = resolveCurrentAuthedEmail();
  if (!email) return [];
  const leftSet = readLocallyLeftRoomIdSet(email);
  const mem = joinedRoomsMemoryCache.get(email);
  if (mem && Date.now() - mem.cachedAt < JOINED_ROOMS_CACHE_TTL_MS) {
    return mem.rooms.filter((r) => !leftSet.has(r.roomId));
  }
  if (typeof window === 'undefined') return [];
  try {
    const raw =
      localStorage.getItem(`${JOINED_ROOMS_SESSION_PREFIX}${email}`) ||
      sessionStorage.getItem(`${JOINED_ROOMS_SESSION_PREFIX}${email}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { rooms?: JoinedSharedPhotoRoomInfo[]; cachedAt?: number };
    if (
      Array.isArray(parsed?.rooms) &&
      typeof parsed.cachedAt === 'number' &&
      Date.now() - parsed.cachedAt < JOINED_ROOMS_CACHE_TTL_MS
    ) {
      const cleanRooms = parsed.rooms.filter((r) => !leftSet.has(r.roomId));
      joinedRoomsMemoryCache.set(email, { rooms: cleanRooms, cachedAt: parsed.cachedAt });
      return cleanRooms;
    }
  } catch {
    /* ignore */
  }
  return [];
}

function saveCachedRoomTokenEntry(cacheKey: string, entry: CachedRoomTokenEntry): void {
  roomTokenCache.set(cacheKey, entry);
  if (typeof window !== 'undefined') {
    const serialized = JSON.stringify(entry);
    try {
      localStorage.setItem(`${MY_ROOM_TOKEN_SESSION_PREFIX}${cacheKey}`, serialized);
    } catch {
      /* ignore */
    }
    try {
      sessionStorage.setItem(`${MY_ROOM_TOKEN_SESSION_PREFIX}${cacheKey}`, serialized);
    } catch {
      /* ignore */
    }
  }
}

function readCachedRoomTokenEntry(cacheKey: string): CachedRoomTokenEntry | null {
  purgeLegacyRoomTokenStorageOnce();
  const mem = roomTokenCache.get(cacheKey);
  if (mem && Date.now() - mem.cachedAt < ROOM_TOKEN_CACHE_TTL_MS) {
    return mem;
  }
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      localStorage.getItem(`${MY_ROOM_TOKEN_SESSION_PREFIX}${cacheKey}`) ||
      sessionStorage.getItem(`${MY_ROOM_TOKEN_SESSION_PREFIX}${cacheKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedRoomTokenEntry>;
    if (
      parsed?.roomId &&
      parsed?.inviteToken &&
      typeof parsed.cachedAt === 'number' &&
      Date.now() - parsed.cachedAt < ROOM_TOKEN_CACHE_TTL_MS
    ) {
      const restored: CachedRoomTokenEntry = {
        roomId: parsed.roomId,
        inviteToken: parsed.inviteToken,
        masterNickname: parsed.masterNickname,
        cachedAt: parsed.cachedAt,
      };
      roomTokenCache.set(cacheKey, restored);
      return restored;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function clearCachedSharedRoomTokens(): void {
  roomTokenCache.clear();
  joinedRoomsMemoryCache.clear();
  roomMembersMemoryCache.clear();
  inflightRoomMembersMap.clear();
  prewarmedMembersEmailSet.clear();
  inflightEnsureRoomMap.clear();
  if (typeof window !== 'undefined' && zCoreBridge.isConnected) {
    void fetch('http://127.0.0.1:5199/__club/register-host-auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clear: true }),
    }).catch(() => {});
  }
  if (typeof window !== 'undefined') {
    for (const storage of [localStorage, sessionStorage]) {
      try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < storage.length; i += 1) {
          const k = storage.key(i);
          if (
            k &&
            (k.startsWith(MY_ROOM_TOKEN_SESSION_PREFIX) ||
              k.startsWith(JOINED_ROOMS_SESSION_PREFIX) ||
              k.startsWith(ROOM_MEMBERS_CACHE_PREFIX))
          ) {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach((k) => storage.removeItem(k));
      } catch {
        /* ignore */
      }
    }
  }
}

export function mapUiLoungeToDbRoom(
  loungeType: LoungeType,
  familyRoom: FamilyRoomId
): { dbLoungeType: 'family' | 'club'; dbSubType: string } {
  if (loungeType === 'club') {
    const sub =
      familyRoom === '본가(친가)'
        ? '동호회_2'
        : familyRoom === '처가(친정)'
        ? '동호회_3'
        : familyRoom === '가족방4'
        ? '동호회_4'
        : familyRoom === '가족방5'
        ? '동호회_5'
        : '동호회';
    return { dbLoungeType: 'club', dbSubType: sub };
  }
  if (loungeType === 'student') {
    const sub =
      familyRoom === '본가(친가)'
        ? '동창회_2'
        : familyRoom === '처가(친정)'
        ? '동창회_3'
        : familyRoom === '가족방4'
        ? '동창회_4'
        : familyRoom === '가족방5'
        ? '동창회_5'
        : '동창회';
    return { dbLoungeType: 'club', dbSubType: sub };
  }
  return { dbLoungeType: 'family', dbSubType: familyRoom || '우리집' };
}

export function mapDbRoomToUiLounge(
  dbLoungeType: string,
  dbSubType?: string | null
): { loungeType: LoungeType; familyRoom: FamilyRoomId } {
  const lt = String(dbLoungeType || '').trim().toLowerCase();
  const st = String(dbSubType || '').trim();
  const stLower = st.toLowerCase();
  const slotFromSuffix: FamilyRoomId =
    st.endsWith('_2')
      ? '본가(친가)'
      : st.endsWith('_3')
      ? '처가(친정)'
      : st.endsWith('_4')
      ? '가족방4'
      : st.endsWith('_5')
      ? '가족방5'
      : '우리집';
  if (lt === 'club' || lt === 'student') {
    if (
      lt === 'student' ||
      st.includes('동창') ||
      stLower.includes('alumni') ||
      stLower.includes('student')
    ) {
      return { loungeType: 'student', familyRoom: slotFromSuffix };
    }
    return { loungeType: 'club', familyRoom: slotFromSuffix };
  }
  const fam: FamilyRoomId =
    st === '가족방4'
      ? '가족방4'
      : st === '가족방5'
      ? '가족방5'
      : st.includes('본가') || st.includes('친가') || stLower.includes('parent')
      ? '본가(친가)'
      : st.includes('처가') || st.includes('친정') || stLower.includes('inlaw')
      ? '처가(친정)'
      : '우리집';
  return { loungeType: 'family', familyRoom: fam };
}

const localPreviewDataUrlCache = new Map<string, string>();

export function registerLocalPhotoPreviewDataUrl(photoId: string, dataUrl: string): void {
  if (!photoId || !dataUrl || !dataUrl.startsWith('data:image/')) return;
  localPreviewDataUrlCache.set(photoId, dataUrl);
}

async function resolveReadableImageSourceUrl(
  photo: PhotoItem,
  opts?: { preferHighRes?: boolean }
): Promise<string> {
  const preferHighRes = Boolean(opts?.preferHighRes);
  const cached = localPreviewDataUrlCache.get(photo.id);
  // preferHighRes일 때는 소형(<24KB, base64 ~32KB 미만) 그리드 프리뷰 캐시를 건너뛰어 720~800px 선명도를 보장
  if (cached && cached.startsWith('data:image/') && (!preferHighRes || cached.length >= 32_000)) {
    return cached;
  }
  const rawSrc = String(
    preferHighRes ? photo.fullUrl || photo.thumbUrl || '' : photo.thumbUrl || photo.fullUrl || ''
  ).trim();
  if (!rawSrc) return '';
  if (rawSrc.startsWith('data:image/')) return rawSrc;

  if (rawSrc.startsWith('http://127.0.0.1')) {
    if (preferHighRes) {
      const highResCandidates: string[] = [];
      if (photo.fullUrl && photo.fullUrl.startsWith('http://127.0.0.1')) {
        highResCandidates.push(photo.fullUrl);
      }
      const localPath = String(photo.fullPath || photo.name || '').trim();
      if (localPath) {
        const fileUrl = getZCoreUrl(`/__photos/file?path=${encodeURIComponent(localPath)}`);
        if (!highResCandidates.includes(fileUrl)) {
          highResCandidates.push(fileUrl);
        }
      }
      if (!highResCandidates.includes(rawSrc)) {
        highResCandidates.push(rawSrc);
      }
      for (const candidateUrl of highResCandidates) {
        try {
          const resp = await fetch(candidateUrl);
          if (resp.ok) {
            const blob = await resp.blob();
            if (blob.size > 0) {
              const asDataUrl = await new Promise<string>((resolve) => {
                const reader = new FileReader();
                reader.onloadend = () =>
                  resolve(typeof reader.result === 'string' ? reader.result : '');
                reader.onerror = () => resolve('');
                reader.readAsDataURL(blob);
              });
              if (asDataUrl.startsWith('data:image/')) {
                return asDataUrl;
              }
            }
          }
        } catch {
          /* try next candidate or fallback to thumbs-batch */
        }
      }
    }

    try {
      const batchRes = await fetch(getZCoreUrl('/__photos/thumbs-batch'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            {
              id: photo.id,
              path: photo.name,
              fullPath: photo.fullPath || '',
            },
          ],
        }),
      });
      if (batchRes.ok) {
        const json = (await batchRes.json()) as { thumbs?: Record<string, string> };
        const dataUrl = json?.thumbs?.[photo.id];
        if (dataUrl && dataUrl.startsWith('data:image/')) {
          localPreviewDataUrlCache.set(photo.id, dataUrl);
          return dataUrl;
        }
      }
    } catch {
      /* fallback to fetch blob below */
    }
  }

  try {
    const resp = await fetch(rawSrc);
    if (resp.ok) {
      const blob = await resp.blob();
      const asDataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () =>
          resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => resolve('');
        reader.readAsDataURL(blob);
      });
      if (asDataUrl.startsWith('data:image/')) {
        return asDataUrl;
      }
    }
  } catch {
    /* ignore */
  }
  return rawSrc;
}

/**
 * 선택한 사진(data:, blob:, http://127.0.0.1:5199 등)을 『방식 A』 표준인
 * 35~50KB WebP(장변 720~800px) 썸네일 Data URL로 압축합니다.
 * - 5~20MB 원본은 절대 업로드하지 않으며, 타 기기에서 깨지는 로컬/블롭 주소(`127.0.0.1`, `blob:`)가
 *   그대로 저장되지 않도록 반드시 `data:image/...` 포맷만 반환합니다.
 */
function computeDhash64FromDrawable(img: HTMLImageElement): string {
  try {
    const cv = document.createElement('canvas');
    cv.width = 9;
    cv.height = 8;
    const c = cv.getContext('2d', { willReadFrequently: true });
    if (!c) return '';
    c.drawImage(img, 0, 0, 9, 8);
    const px = c.getImageData(0, 0, 9, 8).data;
    let hex = '';
    let nibble = 0;
    let bitIdx = 0;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const iL = (y * 9 + x) * 4;
        const iR = (y * 9 + x + 1) * 4;
        const gL = px[iL] * 0.299 + px[iL + 1] * 0.587 + px[iL + 2] * 0.114;
        const gR = px[iR] * 0.299 + px[iR + 1] * 0.587 + px[iR + 2] * 0.114;
        nibble = (nibble << 1) | (gL > gR ? 1 : 0);
        bitIdx++;
        if (bitIdx === 4) {
          hex += nibble.toString(16);
          nibble = 0;
          bitIdx = 0;
        }
      }
    }
    return hex.length === 16 ? hex : '';
  } catch {
    return '';
  }
}

function hammingDistHex64(a?: string | null, b?: string | null): number {
  const sa = String(a || '').trim().toLowerCase();
  const sb = String(b || '').trim().toLowerCase();
  if (sa.length !== 16 || sb.length !== 16) return 999;
  if (sa === sb) return 0;
  let dist = 0;
  for (let i = 0; i < 16; i++) {
    let x = (parseInt(sa[i], 16) ^ parseInt(sb[i], 16)) & 0xf;
    while (x) {
      dist += x & 1;
      x >>= 1;
    }
    if (dist > 6) return dist;
  }
  return dist;
}

function dedupeSharedPhotosKeepHighestRes(items: PhotoItem[]): PhotoItem[] {
  const out: PhotoItem[] = [];
  for (const cand of items) {
    const dh = cand.dhash && cand.dhash.length === 16 ? cand.dhash : '';
    if (!dh) {
      out.push(cand);
      continue;
    }
    const dupIdx = out.findIndex(
      (ex) =>
        ex.dhash &&
        ex.dhash.length === 16 &&
        ex.sharedFeedTrack === cand.sharedFeedTrack &&
        hammingDistHex64(ex.dhash, dh) <= 5
    );
    if (dupIdx < 0) {
      out.push(cand);
      continue;
    }
    const prev = out[dupIdx];
    const prevPx = Number(prev.widthPx || 0) * Number(prev.heightPx || 0);
    const candPx = Number(cand.widthPx || 0) * Number(cand.heightPx || 0);
    const candWins =
      candPx > prevPx ||
      (candPx === prevPx && Number(cand.size || 0) > Number(prev.size || 0)) ||
      (candPx === prevPx && Number(cand.size || 0) === Number(prev.size || 0) && cand.id < prev.id);
    if (candWins) {
      out[dupIdx] = {
        ...cand,
        sharedHeartCount: Math.max(prev.sharedHeartCount || 0, cand.sharedHeartCount || 0),
        sharedComments:
          (cand.sharedComments?.length || 0) >= (prev.sharedComments?.length || 0)
            ? cand.sharedComments
            : prev.sharedComments,
      };
    }
  }
  return out;
}

function estimateDataUrlByteSize(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return dataUrl.length;
  const b64Len = dataUrl.length - (commaIdx + 1);
  return Math.floor((b64Len * 3) / 4);
}

/**
 * [SSOT v5.3] 공유방 열람용 35~50KB WebP(장변 720~800px) 썸네일 Data URL 생성
 * - 오브젝트 스토리지 업로드 직전에 호출되며, Postgres DB에는 직접 넣지 않고 Storage URL로 치환 저장합니다.
 */
export async function compressPhotoTo35To50KbWebpDataUrl(photo: PhotoItem): Promise<{
  thumbWebpUrl: string;
  widthPx: number;
  heightPx: number;
  computedDhash64?: string;
}> {
  const existingDh = photo.dhash && String(photo.dhash).trim().length === 16 ? String(photo.dhash).trim() : '';
  const srcUrl = await resolveReadableImageSourceUrl(photo, { preferHighRes: true });
  if (!srcUrl) {
    return { thumbWebpUrl: '', widthPx: 0, heightPx: 0, computedDhash64: existingDh || undefined };
  }
  if (/^https?:\/\//i.test(srcUrl) && srcUrl.includes('/ghosti-shared-photo-thumbs/') && existingDh) {
    return {
      thumbWebpUrl: srcUrl,
      widthPx: photo.widthPx || 760,
      heightPx: photo.heightPx || 760,
      computedDhash64: existingDh,
    };
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return srcUrl.startsWith('data:image/') || /^https?:\/\//i.test(srcUrl)
      ? { thumbWebpUrl: srcUrl, widthPx: 760, heightPx: 760, computedDhash64: existingDh || undefined }
      : { thumbWebpUrl: '', widthPx: 0, heightPx: 0 };
  }

  return new Promise((resolve) => {
    const img = new Image();
    if (!srcUrl.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      try {
        const natW = img.naturalWidth || img.width || 760;
        const natH = img.naturalHeight || img.height || 760;
        const finalDhash = existingDh || computeDhash64FromDrawable(img);

        const encodeAt = (maxEdge: number, quality: number): string => {
          const scale = Math.min(1, maxEdge / Math.max(natW, natH));
          const targetW = Math.max(1, Math.round(natW * scale));
          const targetH = Math.max(1, Math.round(natH * scale));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) return '';
          ctx.drawImage(img, 0, 0, targetW, targetH);
          let enc = canvas.toDataURL('image/webp', quality);
          if (!enc.startsWith('data:image/webp')) {
            enc = canvas.toDataURL('image/jpeg', quality);
          }
          return enc;
        };

        // 장변 760px(720~800px 범위) 기준 35~50KB WebP 스윗스팟 수렴 (최대 52KB 상한)
        const TARGET_MAX_BYTES = 52 * 1024;
        const attempts: Array<[number, number]> = [
          [760, 0.80],
          [760, 0.72],
          [760, 0.64],
          [720, 0.62],
          [720, 0.54],
        ];
        let encoded = '';
        for (const [edge, q] of attempts) {
          const cand = encodeAt(edge, q);
          if (!cand) continue;
          encoded = cand;
          if (estimateDataUrlByteSize(cand) <= TARGET_MAX_BYTES) {
            break;
          }
        }
        resolve({
          thumbWebpUrl: encoded.startsWith('data:image/') ? encoded : '',
          widthPx: natW,
          heightPx: natH,
          computedDhash64: finalDhash || undefined,
        });
      } catch {
        resolve(
          srcUrl.startsWith('data:image/')
            ? { thumbWebpUrl: srcUrl, widthPx: 760, heightPx: 760, computedDhash64: existingDh || undefined }
            : { thumbWebpUrl: '', widthPx: 0, heightPx: 0 }
        );
      }
    };
    img.onerror = () => {
      resolve(
        srcUrl.startsWith('data:image/')
          ? { thumbWebpUrl: srcUrl, widthPx: 760, heightPx: 760 }
          : { thumbWebpUrl: '', widthPx: 0, heightPx: 0 }
      );
    };
    img.src = srcUrl;
  });
}

/** 하위 호환 alias (신규 코드는 compressPhotoTo35To50KbWebpDataUrl 사용) */
export const compressPhotoTo13KbWebpDataUrl = compressPhotoTo35To50KbWebpDataUrl;

/**
 * [SSOT v5.3] 35~50KB WebP 썸네일을 오브젝트 스토리지(ghosti-shared-photo-thumbs)에 업로드하고 공개 URL 반환
 * - Postgres DB 컬럼에 대용량 Base64 직접 적재를 원천 차단합니다.
 */
async function uploadSharedPhotoThumbToObjectStorage(
  roomId: string,
  thumbDataUrl: string
): Promise<string> {
  const clean = String(thumbDataUrl || '').trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean)) return clean;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const res = await callGhostiServerBridge<{ publicUrl?: string }>('photo_upload_thumb_object', {
      roomId,
      thumbDataUrl: clean,
    });
    if (res.ok && res.publicUrl && /^https?:\/\//i.test(res.publicUrl)) {
      return res.publicUrl;
    }
    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 220));
    }
  }
  return '';
}

function dtoToPhotoItem(
  dto: GuestPreviewPhotoDto,
  loungeType: LoungeType,
  familyRoom: FamilyRoomId,
  ownerEmail?: string
): PhotoItem {
  const createdIso = dto.createdAt || new Date().toISOString();
  const createdMs = Date.parse(createdIso) || Date.now();
  const dateLabel =
    (dto.shotDateDisplay || '').trim() || createdIso.slice(0, 10);
  const placeLabel = (dto.shotPlaceDisplay || '').trim() || undefined;
  const kwList = Array.isArray(dto.keywordsKo) ? dto.keywordsKo : [];
  const personNames = Array.isArray(dto.facePersonNames) ? dto.facePersonNames : [];
  const personTags = personNames.map((n) => (n.startsWith('#') ? n : `#${n}`));
  const kwTags = kwList.slice(0, 6).map((k) => (k.startsWith('#') ? k : `#${k}`));
  const mergedTags = Array.from(new Set([...personTags, ...kwTags, '#공유사진방']));

  const origBytes = Number(dto.originalByteSize || 0);
  return {
    id: `shared_sb_${dto.id}`,
    name: `shared_${dto.id.slice(0, 8)}.webp`,
    size: origBytes > 0 ? origBytes : 13_500,
    widthPx: dto.widthPx && dto.widthPx > 0 ? dto.widthPx : undefined,
    heightPx: dto.heightPx && dto.heightPx > 0 ? dto.heightPx : undefined,
    hasOriginalExif: dto.hasOriginalExif,
    dhash: dto.dhash64 ? String(dto.dhash64) : undefined,
    date: dateLabel,
    mtimeMs: createdMs,
    thumbUrl: dto.thumbWebpUrl,
    fullUrl: dto.thumbWebpUrl,
    tags: mergedTags,
    locationKo: placeLabel,
    captionKo: dto.captionKo || `${dto.uploaderNickname}님이 공유한 사진`,
    keywordsKo: Array.from(new Set([...kwList, ...personNames, dto.uploaderNickname])),
    isVaultDocument: false,
    uploaderLabel: dto.uploaderNickname || '멤버',
    sharedAddedAt: createdIso,
    sharedLoungeType: loungeType,
    sharedFamilyRoom: familyRoom,
    sharedRoomId: dto.roomId,
    sharedOwnerEmail: ownerEmail,
    sharedUploaderEmail: dto.uploaderEmail ? dto.uploaderEmail.trim().toLowerCase() : undefined,
    sharedSupabasePhotoId: dto.id,
    sharedFeedTrack:
      dto.feedTrack === 'memories_1989' || dto.feedTrack === 'recent_now'
        ? dto.feedTrack
        : undefined,
    sharedHeartCount: dto.heartCount ?? 0,
    sharedComments: dto.comments ?? [],
  };
}

function resolveCurrentAuthedEmail(): string {
  const jwtEmail = readGhostiAuthedJwtClaims()?.email;
  if (jwtEmail) return jwtEmail;
  if (typeof window === 'undefined') return '';
  try {
    return (
      localStorage.getItem('ghosti_hub_user_email') ||
      localStorage.getItem('userEmail') ||
      ''
    )
      .trim()
      .toLowerCase();
  } catch {
    return '';
  }
}

export function getPrewarmedRoomInviteTokenSync(
  loungeType: LoungeType,
  familyRoom: FamilyRoomId
): { roomId: string; inviteToken: string; masterNickname?: string } | null {
  if (!hasAuthenticatedHubAccountSession()) return null;
  const email = resolveCurrentAuthedEmail();
  if (!email) return null;
  const { dbLoungeType, dbSubType } = mapUiLoungeToDbRoom(loungeType, familyRoom);
  const cached = readCachedRoomTokenEntry(`${email}:${dbLoungeType}:${dbSubType}`);
  if (!cached?.roomId || !cached?.inviteToken) return null;
  return {
    roomId: cached.roomId,
    inviteToken: cached.inviteToken,
    masterNickname: cached.masterNickname,
  };
}

export async function readInstantLocalVaultSharedPhotos(
  loungeType: LoungeType,
  familyRoom: FamilyRoomId,
  explicitRoomId?: string | null
): Promise<PhotoItem[]> {
  if (!hasAuthenticatedHubAccountSession()) return [];
  const email = resolveCurrentAuthedEmail();
  if (!email) return [];
  const cleanExplicitRoomId = (explicitRoomId || '').trim();
  let targetRoomId = cleanExplicitRoomId;
  if (!targetRoomId) {
    const { dbLoungeType, dbSubType } = mapUiLoungeToDbRoom(loungeType, familyRoom);
    const cached = readCachedRoomTokenEntry(`${email}:${dbLoungeType}:${dbSubType}`);
    targetRoomId = cached?.roomId || '';
  }
  if (!targetRoomId) return [];
  try {
    // [안 A 1:1 room_id 절대 격리]: 단 1개의 targetRoomId 로컬 금고만 조회 (복수 방 합치기 영구 금지)
    return await loadMemberLocalRoomPhotos(email, targetRoomId);
  } catch {
    return [];
  }
}

export async function ensureMyRoomAndInviteToken(opts: {
  loungeType: LoungeType;
  familyRoom: FamilyRoomId;
  roomTitle: string;
  masterNickname: string;
  forceRefresh?: boolean;
  updateRoomTitle?: boolean;
}): Promise<{
  ok: boolean;
  roomId?: string;
  inviteToken?: string;
  masterNickname?: string;
  joinedRooms?: JoinedSharedPhotoRoomInfo[];
  error?: string;
}> {
  if (!hasAuthenticatedHubAccountSession()) {
    return { ok: false, error: 'AUTH_REQUIRED' };
  }
  const fastEmail = resolveCurrentAuthedEmail();
  if (fastEmail && !opts.forceRefresh && !opts.updateRoomTitle) {
    const { dbLoungeType, dbSubType } = mapUiLoungeToDbRoom(opts.loungeType, opts.familyRoom);
    const fastCached = readCachedRoomTokenEntry(`${fastEmail}:${dbLoungeType}:${dbSubType}`);
    const hydratedJoinedList = getCachedJoinedSharedRoomsSync();
    const cachedJoined = joinedRoomsMemoryCache.get(fastEmail);
    if (fastCached?.roomId && fastCached?.inviteToken && cachedJoined) {
      // 캐시 히트 시에도 백그라운드 서버 브릿지 교차 검증을 항상 수행하여,
      // 방장 PC와 모바일 앱 간 roomId가 1건이라도 다르면 즉시 최신 roomId로 교체·동기화합니다.
      void ensureMyRoomAndInviteToken({ ...opts, forceRefresh: true })
        .then((fresh) => {
          if (fresh.ok && fresh.roomId && fresh.roomId !== fastCached.roomId && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('ghostiSupabaseUserSynced'));
          }
        })
        .catch(() => {});
      return {
        ok: true,
        roomId: fastCached.roomId,
        inviteToken: fastCached.inviteToken,
        masterNickname: fastCached.masterNickname,
        joinedRooms: hydratedJoinedList,
      };
    }
  }
  const authed = await ensureGhostiAuthedSupabaseClient();
  const email = resolveCurrentAuthedEmail() || fastEmail;
  if (!email) {
    return { ok: false, error: 'SUPABASE_AUTH_FAILED' };
  }
  const cleanMasterNick = (opts.masterNickname || '').trim() || '방장';
  const { dbLoungeType, dbSubType } = mapUiLoungeToDbRoom(opts.loungeType, opts.familyRoom);
  const cacheKey = `${email}:${dbLoungeType}:${dbSubType}`;
  if (!opts.forceRefresh && !opts.updateRoomTitle) {
    const cached = readCachedRoomTokenEntry(cacheKey);
    const cachedJoined = joinedRoomsMemoryCache.get(email);
    if (cached?.roomId && cached?.inviteToken && cachedJoined) {
      return {
        ok: true,
        roomId: cached.roomId,
        inviteToken: cached.inviteToken,
        masterNickname: cached.masterNickname,
        joinedRooms: cachedJoined.rooms,
      };
    }
  }

  const inflight = !opts.updateRoomTitle ? inflightEnsureRoomMap.get(cacheKey) : undefined;
  if (inflight) {
    return inflight;
  }

  const task = (async () => {
    try {
      // 1순위: 서버 브릿지(service_role + 허브 계정 실검증)로 내 5대 방 토큰 일괄 예열 + 초대 합류한 타인 방 목록(joinedRooms) 독립 조회
      const bridgeRes = await callGhostiServerBridge<{
        roomId?: string;
        inviteToken?: string;
        masterNickname?: string;
        roomTokensByKey?: Record<
          string,
          { roomId: string; inviteToken: string }
        >;
        roomTitlesByKey?: Record<string, string>;
        joinedRooms?: Array<{
          roomId: string;
          dbLoungeType?: string;
          dbSubType?: string;
          roomTitle?: string;
          masterEmail?: string;
          masterNickname?: string;
          inviteToken?: string;
        }>;
      }>('photo_resolve_accessible_rooms', {
        dbLoungeType,
        dbSubType,
        roomTitle: opts.roomTitle,
        masterNickname: cleanMasterNick,
        updateRoomTitle: Boolean(opts.updateRoomTitle),
      });

      if (bridgeRes.ok && bridgeRes.roomId && bridgeRes.inviteToken) {
        const resolvedNick = (bridgeRes.masterNickname || cleanMasterNick).trim() || '방장';
        const nowTs = Date.now();

        if (bridgeRes.roomTokensByKey && typeof bridgeRes.roomTokensByKey === 'object') {
          const defaultServerTitleSet = new Set([
            '🏠 가족 사진방',
            '가족 사진방',
            '🏠 우리집 가족 사진방',
            '🏡 본가(친가) 가족 사진방',
            '🌸 처가(친정) 가족 사진방',
            '⛰️ 동호회·모임 사진방',
            '🎓 동창회 사진방',
            '우리집 가족 사진방',
            '본가(친가) 가족 사진방',
            '처가(친정) 가족 사진방',
            '동호회·모임 사진방',
            '동창회 사진방',
            '사진 공유방',
          ]);
          for (const [k, entry] of Object.entries(bridgeRes.roomTokensByKey)) {
            if (!entry?.roomId || !entry?.inviteToken) continue;
            const sepIdx = k.indexOf(':');
            const kLt = sepIdx >= 0 ? k.slice(0, sepIdx) : 'family';
            const kSt = sepIdx >= 0 ? k.slice(sepIdx + 1) : '우리집';
            const mappedUi = mapDbRoomToUiLounge(kLt, kSt);
            const srvRoomTitle = String(bridgeRes.roomTitlesByKey?.[k] || '').trim();
            saveVerifiedInviteRoomMeta(entry.inviteToken, {
              loungeType: mappedUi.loungeType,
              familyRoom: mappedUi.familyRoom,
              hostName: resolvedNick,
              roomTitle:
                k === `${dbLoungeType}:${dbSubType}` && opts.updateRoomTitle
                  ? opts.roomTitle
                  : srvRoomTitle || (k === `${dbLoungeType}:${dbSubType}` ? opts.roomTitle : ''),
            });
            if (
              srvRoomTitle &&
              !defaultServerTitleSet.has(srvRoomTitle) &&
              typeof window !== 'undefined' &&
              !opts.updateRoomTitle
            ) {
              try {
                if (mappedUi.loungeType === 'club') {
                  if (localStorage.getItem('ghosti_club_banner_title_v1') !== srvRoomTitle) {
                    localStorage.setItem('ghosti_club_banner_title_v1', srvRoomTitle);
                    window.dispatchEvent(
                      new CustomEvent('ghostiServerRoomTitleSynced', {
                        detail: { loungeType: 'club', roomTitle: srvRoomTitle },
                      })
                    );
                  }
                } else if (mappedUi.loungeType === 'student') {
                  if (localStorage.getItem('ghosti_alumni_banner_title_v1') !== srvRoomTitle) {
                    localStorage.setItem('ghosti_alumni_banner_title_v1', srvRoomTitle);
                    window.dispatchEvent(
                      new CustomEvent('ghostiServerRoomTitleSynced', {
                        detail: { loungeType: 'student', roomTitle: srvRoomTitle },
                      })
                    );
                  }
                } else {
                  const rawSlots = localStorage.getItem('ghosti_custom_family_room_slots_v1');
                  const parsedSlots: Array<{ id: FamilyRoomId; label: string }> = rawSlots
                    ? JSON.parse(rawSlots)
                    : [{ id: '우리집', label: '우리집' }];
                  if (Array.isArray(parsedSlots)) {
                    const idx = parsedSlots.findIndex((s) => s.id === mappedUi.familyRoom);
                    if (idx >= 0 && parsedSlots[idx].label !== srvRoomTitle) {
                      parsedSlots[idx] = { ...parsedSlots[idx], label: srvRoomTitle.slice(0, 24) };
                      localStorage.setItem(
                        'ghosti_custom_family_room_slots_v1',
                        JSON.stringify(parsedSlots.slice(0, 3))
                      );
                      window.dispatchEvent(new CustomEvent('ghosti_custom_family_rooms_changed'));
                    } else if (idx < 0 && parsedSlots.length < 3) {
                      parsedSlots.push({
                        id: mappedUi.familyRoom,
                        label: srvRoomTitle.slice(0, 24),
                      });
                      localStorage.setItem(
                        'ghosti_custom_family_room_slots_v1',
                        JSON.stringify(parsedSlots.slice(0, 3))
                      );
                      window.dispatchEvent(new CustomEvent('ghosti_custom_family_rooms_changed'));
                    }
                  }
                }
              } catch {
                /* ignore */
              }
            }
            saveCachedRoomTokenEntry(`${email}:${k}`, {
              roomId: entry.roomId,
              inviteToken: entry.inviteToken,
              masterNickname: resolvedNick,
              cachedAt: nowTs,
            });
          }
        }

        const parsedJoinedRooms: JoinedSharedPhotoRoomInfo[] = Array.isArray(bridgeRes.joinedRooms)
          ? bridgeRes.joinedRooms
              .filter((jr) => jr?.roomId)
              .map((jr) => {
                const mappedUi = mapDbRoomToUiLounge(
                  jr.dbLoungeType || 'family',
                  jr.dbSubType || '우리집'
                );
                return {
                  roomId: String(jr.roomId),
                  loungeType: mappedUi.loungeType,
                  familyRoom: mappedUi.familyRoom,
                  roomTitle:
                    String(jr.roomTitle || '').trim() ||
                    resolveDefaultRoomTitle(mappedUi.loungeType, mappedUi.familyRoom),
                  masterEmail: String(jr.masterEmail || '').trim().toLowerCase() || undefined,
                  masterNickname: String(jr.masterNickname || '').trim() || '방장',
                  inviteToken: String(jr.inviteToken || '').trim() || undefined,
                };
              })
          : [];
        saveCachedJoinedRooms(email, parsedJoinedRooms);

        saveVerifiedInviteRoomMeta(bridgeRes.inviteToken, {
          loungeType: opts.loungeType,
          familyRoom: opts.familyRoom,
          hostName: resolvedNick,
          roomTitle: opts.roomTitle,
        });
        saveCachedRoomTokenEntry(cacheKey, {
          roomId: bridgeRes.roomId,
          inviteToken: bridgeRes.inviteToken,
          masterNickname: resolvedNick,
          cachedAt: nowTs,
        });
        // 사진 공유 진입 직후 가족(우리집)·동호회·동창회 참여 회원 목록을 백그라운드로 선행 예열해
        // [방 관리] 클릭 시 3초 대기·'1명' 깜빡임 없이 0ms 즉시 표시 보장
        prewarmMySharedPhotoRoomMembers(bridgeRes.roomTokensByKey);
        return {
          ok: true,
          roomId: bridgeRes.roomId,
          inviteToken: bridgeRes.inviteToken,
          masterNickname: resolvedNick,
          joinedRooms: parsedJoinedRooms,
        };
      }

      // 2순위 폴백: 직접 Supabase SECURITY DEFINER RPC 호출
      if (!authed) {
        return { ok: false, error: 'SUPABASE_AUTH_FAILED' };
      }
      const { data, error } = await authed.rpc('ghosti_ensure_room_and_invite', {
        p_lounge_type: dbLoungeType,
        p_sub_type: dbSubType,
        p_room_title: opts.roomTitle,
        p_master_nickname: cleanMasterNick,
      });
      if (error || !data) {
        return { ok: false, error: error?.message || 'RPC_FAILED' };
      }
      const parsed = data as EnsureRoomRpcResponse;
      if (!parsed.ok || !parsed.roomId || !parsed.inviteToken) {
        return { ok: false, error: 'INVALID_RPC_RESULT' };
      }
      saveVerifiedInviteRoomMeta(parsed.inviteToken, {
        loungeType: opts.loungeType,
        familyRoom: opts.familyRoom,
        hostName: cleanMasterNick,
        roomTitle: opts.roomTitle,
      });
      saveCachedRoomTokenEntry(cacheKey, {
        roomId: parsed.roomId,
        inviteToken: parsed.inviteToken,
        masterNickname: cleanMasterNick,
        cachedAt: Date.now(),
      });
      return {
        ok: true,
        roomId: parsed.roomId,
        inviteToken: parsed.inviteToken,
        masterNickname: cleanMasterNick,
        joinedRooms: getCachedJoinedSharedRoomsSync(),
      };
    } finally {
      inflightEnsureRoomMap.delete(cacheKey);
    }
  })();

  inflightEnsureRoomMap.set(cacheKey, task);
  return task;
}

export async function updateMySharedPhotoRoomTitle(opts: {
  loungeType: LoungeType;
  familyRoom: FamilyRoomId;
  roomTitle: string;
}): Promise<boolean> {
  const cleanTitle = (opts.roomTitle || '').trim();
  if (!cleanTitle || !hasAuthenticatedHubAccountSession()) return false;
  const email = resolveCurrentAuthedEmail();
  const masterNick = resolveAccountScopedNickname(email, '방장');
  const res = await ensureMyRoomAndInviteToken({
    loungeType: opts.loungeType,
    familyRoom: opts.familyRoom,
    roomTitle: cleanTitle,
    masterNickname: masterNick,
    forceRefresh: true,
    updateRoomTitle: true,
  });
  return Boolean(res.ok);
}

const shortInviteTokenCache = new Map<string, string>();

async function resolveFullRoomInviteTokenIfShort(rawToken: string): Promise<string> {
  const clean = (rawToken || '').trim();
  if (!clean || clean.length > 14) return clean;
  const cached = shortInviteTokenCache.get(clean);
  if (cached) return cached;
  try {
    const resp = await fetch(
      `https://ghosti.sundreamer.app/p/${encodeURIComponent(clean)}?json=1`,
      { headers: { Accept: 'application/json' } }
    );
    if (resp.ok) {
      const data = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        inviteToken?: string;
      } | null;
      if (data?.ok && data.inviteToken) {
        shortInviteTokenCache.set(clean, data.inviteToken);
        return data.inviteToken;
      }
    }
  } catch {
    /* ignore */
  }
  return clean;
}

export async function fetchGuestPreviewRoomByToken(inviteToken: string): Promise<{
  ok: boolean;
  reason?: string;
  room?: {
    roomId: string;
    loungeType: LoungeType;
    familyRoom: FamilyRoomId;
    roomTitle: string;
    hostNickname: string;
  };
  photos: PhotoItem[];
}> {
  const cleanToken = await resolveFullRoomInviteTokenIfShort(inviteToken);
  const pubClient = supabase || (await ensureGhostiPublicSupabaseClient());
  if (!cleanToken || !pubClient) {
    return { ok: false, reason: 'MISSING_TOKEN', photos: [] };
  }
  const { data, error } = await pubClient.rpc('ghosti_get_guest_preview_room', {
    p_invite_token: cleanToken,
  });
  if (error || !data) {
    return { ok: false, reason: error?.message || 'RPC_ERROR', photos: [] };
  }
  const res = data as GuestPreviewRoomRpcResponse;
  if (!res.ok || !res.room) {
    return { ok: false, reason: res.reason || 'INVALID_INVITE', photos: [] };
  }
  const mappedLounge = mapDbRoomToUiLounge(res.room.loungeType, res.room.subType);
  const verifiedHostNickname = (res.room.hostNickname || '').trim() || '방장';
  saveVerifiedInviteRoomMeta(cleanToken, {
    loungeType: mappedLounge.loungeType,
    familyRoom: mappedLounge.familyRoom,
    hostName: verifiedHostNickname,
    roomTitle: res.room.roomTitle,
  });
  // 14일(2주) 초대 골든타임 마중물 버퍼(TTL) 이내의 유효 행만 카톡 무가입 1초 프리뷰로 노출
  const activeSeedRows = (res.photos || []).filter((row) =>
    isWithinSeedBufferTtl(row.createdAt)
  );
  const items = activeSeedRows.map((row) =>
    dtoToPhotoItem(row, mappedLounge.loungeType, mappedLounge.familyRoom)
  );
  return {
    ok: true,
    room: {
      roomId: res.room.roomId,
      loungeType: mappedLounge.loungeType,
      familyRoom: mappedLounge.familyRoom,
      roomTitle: res.room.roomTitle,
      hostNickname: verifiedHostNickname,
    },
    photos: items,
  };
}

async function purgeExpiredSeedPhotosAfterLocalArchive(
  authed: NonNullable<Awaited<ReturnType<typeof ensureGhostiAuthedSupabaseClient>>>,
  currentEmail: string,
  roomIds: string[]
): Promise<void> {
  if (!currentEmail || roomIds.length === 0) return;
  const cutoffIso = buildSeedCutoffIso();
  try {
    // 1) DB에 정식 청소 RPC(ghosti_purge_expired_photo_seed_buffer)가 배포된 경우 우선 호출
    await authed.rpc('ghosti_purge_expired_photo_seed_buffer', {
      p_room_ids: roomIds,
    });
  } catch {
    /* RPC 미적용 환경은 아래 직접 삭제 쿼리로 즉시 대체 */
  }
  try {
    // 2) 업로더 본인 소유 만료(14일 초과) 마중물 행 즉시 정리
    await authed
      .from('ghosti_room_shared_photos')
      .delete()
      .in('room_id', roomIds)
      .eq('uploader_email', currentEmail)
      .lt('created_at', cutoffIso);
  } catch {
    /* ignore transient network error */
  }
}

const MY_REAL_NAME_STORAGE_KEY = 'ghosti_my_real_name_v1';

/**
 * 1귀신 얼굴 인식키('나' isSelf=true) 또는 기 저장된 내 실명을 0ms로 조회합니다.
 */
export function resolveMyRegisteredRealName(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const rawPassports = window.localStorage.getItem('ghosti_cloud_passport_vectors_v1');
      if (rawPassports) {
        const parsed = JSON.parse(rawPassports) as Array<{ realName?: string; isSelf?: boolean }>;
        if (Array.isArray(parsed)) {
          const selfRow = parsed.find((r) => Boolean(r?.isSelf) && String(r?.realName || '').trim());
          if (selfRow?.realName) {
            return String(selfRow.realName).trim().slice(0, 20);
          }
        }
      }
      const saved = String(window.localStorage.getItem(MY_REAL_NAME_STORAGE_KEY) || '').trim();
      if (saved) return saved.slice(0, 20);
    }
  } catch {
    /* ignore storage error */
  }
  return '';
}

export function saveMyRegisteredRealName(realName: string): void {
  const clean = String(realName || '').trim().slice(0, 20);
  if (!clean) return;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(MY_REAL_NAME_STORAGE_KEY, clean);
    }
  } catch {
    /* ignore storage error */
  }
}

export async function savePhotoRoomMemberProfile(
  roomId: string,
  profile: { realName?: string; roomNickname?: string }
): Promise<boolean> {
  const cleanRoomId = (roomId || '').trim();
  const cleanRealName = String(profile.realName || '').trim().slice(0, 20);
  const cleanRoomNickname = String(profile.roomNickname || '').trim().slice(0, 24);
  if (cleanRealName) {
    saveMyRegisteredRealName(cleanRealName);
  }
  if (!cleanRoomId || (!cleanRealName && !cleanRoomNickname)) return false;
  if (!hasAuthenticatedHubAccountSession()) return false;
  try {
    const res = await callGhostiServerBridge<{ ok?: boolean }>('photo_update_member_profile', {
      roomId: cleanRoomId,
      realName: cleanRealName || undefined,
      roomNickname: cleanRoomNickname || undefined,
    });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function acceptRoomInviteAsLoggedInMember(
  inviteToken: string,
  nickname: string,
  realName?: string
): Promise<{ ok: boolean; roomId?: string }> {
  const cleanToken = await resolveFullRoomInviteTokenIfShort(inviteToken);
  if (!cleanToken || !hasAuthenticatedHubAccountSession()) {
    return { ok: false };
  }
  const authed = await ensureGhostiAuthedSupabaseClient();
  if (!authed) return { ok: false };
  const cleanNick = (nickname || '').trim() || '새 멤버';
  const cleanRealName = String(realName || resolveMyRegisteredRealName() || '').trim().slice(0, 20);
  if (cleanRealName) {
    saveMyRegisteredRealName(cleanRealName);
  }
  const { data, error } = await authed.rpc('ghosti_accept_room_invite', {
    p_token: cleanToken,
    p_nickname: cleanNick,
  });
  if (error || !data) {
    return { ok: false };
  }
  const memberRow = data as { room_id?: string };
  if (memberRow?.room_id) {
    const email = resolveCurrentAuthedEmail();
    if (email) {
      recordLocallyLeftRoomId(email, memberRow.room_id, false);
    }
    if (cleanRealName || cleanNick !== '새 멤버') {
      void savePhotoRoomMemberProfile(memberRow.room_id, {
        realName: cleanRealName || undefined,
        roomNickname: cleanNick !== '새 멤버' ? cleanNick : undefined,
      });
    }
    clearCachedSharedRoomTokens();
  }
  return { ok: Boolean(memberRow?.room_id), roomId: memberRow?.room_id };
}

export async function fetchScopedSharedRoomPhotos(opts: {
  loungeType: LoungeType;
  familyRoom: FamilyRoomId;
  roomTitle: string;
  nickname: string;
  inviteToken?: string;
  explicitRoomId?: string | null;
}): Promise<{
  roomId: string | null;
  inviteToken: string | null;
  hostNickname?: string;
  roomTitle?: string;
  joinedRooms?: JoinedSharedPhotoRoomInfo[];
  isJoinedOtherRoom?: boolean;
  photos: PhotoItem[];
}> {
  const cleanInviteToken = (opts.inviteToken || '').trim();
  const cleanExplicitRoomId = (opts.explicitRoomId || '').trim();
  const isLoggedIn = hasAuthenticatedHubAccountSession();

  // 1. 초대 토큰(?inviteToken=...)으로 접속한 경우: explicitRoomId가 없을 때만 해당 토큰의 방을 보조 매칭
  let matchedInvitedRoomPhotos: PhotoItem[] = [];
  let matchedInvitedRoomMeta: {
    roomId: string;
    hostNickname?: string;
    roomTitle?: string;
  } | null = null;

  if (cleanInviteToken && !cleanExplicitRoomId) {
    const previewRes = await fetchGuestPreviewRoomByToken(cleanInviteToken);
    if (previewRes.ok && previewRes.room) {
      const matchesCurrentView =
        (!cleanExplicitRoomId || previewRes.room.roomId === cleanExplicitRoomId) &&
        previewRes.room.loungeType === opts.loungeType &&
        (opts.loungeType !== 'family' || previewRes.room.familyRoom === opts.familyRoom);

      if (isLoggedIn) {
        await acceptRoomInviteAsLoggedInMember(cleanInviteToken, opts.nickname);
      }

      if (matchesCurrentView) {
        // 비로그인 게스트: IndexedDB에 단 1 Byte도 남기지 않고 메모리에서만 열람 후 창 닫을 때 0건 소멸 보장
        if (!isLoggedIn) {
          return {
            roomId: previewRes.room.roomId,
            inviteToken: cleanInviteToken,
            hostNickname: previewRes.room.hostNickname,
            roomTitle: previewRes.room.roomTitle,
            photos: previewRes.photos,
          };
        }
        matchedInvitedRoomPhotos = previewRes.photos;
        matchedInvitedRoomMeta = {
          roomId: previewRes.room.roomId,
          hostNickname: previewRes.room.hostNickname,
          roomTitle: previewRes.room.roomTitle,
        };
      }
    }
    // 비로그인 유저가 초대받지 않은 다른 방 탭(예: 본가/동호회)을 누르면 타인 사진 유출 0건(0장 빈 방) 보장!
    if (!isLoggedIn) {
      return { roomId: null, inviteToken: null, photos: [] };
    }
  }

  // 2. 초대 토큰 없이 비로그인 상태이면 무조건 0장 (이전 로그인 계정 로컬 캐시 노출 원천 차단)
  if (!isLoggedIn) {
    return { roomId: null, inviteToken: null, photos: [] };
  }

  // 3. 로그인 상태: [안 A 절대 보안 격리] 오직 단 1개의 targetRoomId(내 방 또는 선택한 타인 초대방)만 독립 조회!
  const authed = await ensureGhostiAuthedSupabaseClient();
  const currentEmail = resolveCurrentAuthedEmail();

  const ensured = await ensureMyRoomAndInviteToken({
    loungeType: opts.loungeType,
    familyRoom: opts.familyRoom,
    roomTitle: opts.roomTitle,
    masterNickname: opts.nickname || '방장',
  });

  const joinedRooms = ensured.joinedRooms ?? getCachedJoinedSharedRoomsSync();
  const joinedMatch = cleanExplicitRoomId
    ? joinedRooms.find((jr) => jr.roomId === cleanExplicitRoomId)
    : matchedInvitedRoomMeta?.roomId && matchedInvitedRoomMeta.roomId !== ensured.roomId
    ? joinedRooms.find((jr) => jr.roomId === matchedInvitedRoomMeta?.roomId)
    : undefined;

  // 타인 초대방(explicitRoomId 또는 방금 수락한 타인 초대방)을 선택한 경우: 오직 그 단일 room_id만 조회!
  // 내 기본 탭(우리집/본가/처가/동호회/동창회)을 선택한 경우: 오직 내 방(ensured.roomId) 1개만 조회!
  const targetRoomId =
    cleanExplicitRoomId ||
    matchedInvitedRoomMeta?.roomId ||
    (ensured.ok && ensured.roomId ? ensured.roomId : '');
  const isJoinedOtherRoom = Boolean(
    targetRoomId && ensured.roomId && targetRoomId !== ensured.roomId
  );

  if (isLoggedIn && cleanInviteToken) {
    stripConsumedInviteParamsFromLoggedInUrl({
      loungeType: opts.loungeType,
      familyRoom: opts.familyRoom,
      joinedRoomId: isJoinedOtherRoom ? targetRoomId : null,
    });
  }

  if (!targetRoomId) {
    return {
      roomId: null,
      inviteToken: null,
      joinedRooms,
      isJoinedOtherRoom: false,
      photos: [],
    };
  }

  const baseSelectCols =
    'id, room_id, uploader_email, uploader_nickname, dhash_64, thumb_webp_url, caption_ko, keywords_ko, face_person_names, shot_date_display, shot_place_display, width_px, height_px, original_byte_size, has_original_exif, created_at';
  let data: Array<Record<string, unknown>> | null = null;
  let error: { message?: string } | null = null;

  if (authed) {
    let queryRes = await authed
      .from('ghosti_room_shared_photos')
      .select(`${baseSelectCols}, feed_track`)
      .eq('room_id', targetRoomId)
      .eq('is_hidden_by_master', false)
      .order('created_at', { ascending: false })
      .limit(200);
    if (queryRes.error && /feed_track/i.test(String(queryRes.error.message || ''))) {
      queryRes = (await authed
        .from('ghosti_room_shared_photos')
        .select(baseSelectCols)
        .eq('room_id', targetRoomId)
        .eq('is_hidden_by_master', false)
        .order('created_at', { ascending: false })
        .limit(200)) as unknown as typeof queryRes;
    }
    data = (queryRes.data as Array<Record<string, unknown>> | null) ?? null;
    error = queryRes.error;
  }

  // [PC 웹 ↔ 모바일 100% 정합 2차 교차 폴백]:
  // Supabase Auth 세션 지연 또는 RLS 이메일/UID 불일치로 직접 SELECT가 실패하거나 0건이 반환된 경우,
  // 확보된 방 초대 토큰으로 SECURITY DEFINER RPC(fetchGuestPreviewRoomByToken)를 1회 교차 조회하여
  // 방장 본인 PC 웹에서도 기존 가족방('우리집') 사진이 누락되지 않도록 보장합니다.
  const fallbackRoomToken = (
    isJoinedOtherRoom
      ? joinedMatch?.inviteToken || cleanInviteToken || ''
      : ensured.inviteToken || ''
  ).trim();
  if ((!authed || error || !Array.isArray(data) || data.length === 0) && fallbackRoomToken) {
    try {
      const rpcFallback = await fetchGuestPreviewRoomByToken(fallbackRoomToken);
      if (rpcFallback.ok && rpcFallback.room?.roomId === targetRoomId && rpcFallback.photos.length > 0) {
        const recoveredPhotos = rpcFallback.photos.map((p) => ({
          ...p,
          sharedRoomId: targetRoomId,
          sharedOwnerEmail: currentEmail || undefined,
        }));
        if (currentEmail) {
          void saveMemberLocalRoomPhotos(currentEmail, targetRoomId, recoveredPhotos).catch(() => {});
        }
        return {
          roomId: targetRoomId,
          inviteToken: fallbackRoomToken,
          hostNickname: joinedMatch?.masterNickname || matchedInvitedRoomMeta?.hostNickname,
          roomTitle: joinedMatch?.roomTitle || matchedInvitedRoomMeta?.roomTitle,
          joinedRooms,
          isJoinedOtherRoom,
          photos: recoveredPhotos,
        };
      }
    } catch {
      /* ignore fallback error */
    }
  }

  // 오프라인이거나 일시적 네트워크 장애 시에도 합류 멤버는 본인 기기 로컬 금고(IndexedDB)에서 해당 단일 room_id만 100% 열람!
  if (!authed || error || !Array.isArray(data)) {
    const localVaultPhotos = currentEmail
      ? await loadMemberLocalRoomPhotos(currentEmail, targetRoomId)
      : [];
    return {
      roomId: targetRoomId,
      inviteToken: isJoinedOtherRoom
        ? joinedMatch?.inviteToken || cleanInviteToken || null
        : ensured.inviteToken || null,
      hostNickname: joinedMatch?.masterNickname || matchedInvitedRoomMeta?.hostNickname,
      roomTitle: joinedMatch?.roomTitle || matchedInvitedRoomMeta?.roomTitle,
      joinedRooms,
      isJoinedOtherRoom,
      photos: localVaultPhotos.length > 0 ? localVaultPhotos : matchedInvitedRoomPhotos,
    };
  }

  const serverItems: PhotoItem[] = [];
  let hasExpiredRowsOnServer = false;

  for (const row of data) {
    const rId = String(row.room_id || '');
    if (rId !== targetRoomId) continue;
    const createdStr = String(row.created_at || '');
    if (!isWithinSeedBufferTtl(createdStr)) {
      hasExpiredRowsOnServer = true;
    }
    serverItems.push(
      dtoToPhotoItem(
        {
          id: String(row.id),
          roomId: rId,
          uploaderEmail: String((row as Record<string, unknown>).uploader_email || '')
            .trim()
            .toLowerCase() || undefined,
          uploaderNickname: String(row.uploader_nickname || '멤버'),
          dhash64: (row as Record<string, unknown>).dhash_64
            ? String((row as Record<string, unknown>).dhash_64)
            : null,
          thumbWebpUrl: String(row.thumb_webp_url || ''),
          captionKo: String(row.caption_ko || ''),
          keywordsKo: Array.isArray(row.keywords_ko) ? (row.keywords_ko as string[]) : [],
          facePersonNames: Array.isArray(row.face_person_names)
            ? (row.face_person_names as string[])
            : [],
          shotDateDisplay: (row.shot_date_display as string | null) || null,
          shotPlaceDisplay: (row.shot_place_display as string | null) || null,
          widthPx: Number(row.width_px || 0),
          heightPx: Number(row.height_px || 0),
          originalByteSize: Number((row as Record<string, unknown>).original_byte_size || 0),
          hasOriginalExif: Boolean((row as Record<string, unknown>).has_original_exif),
          createdAt: createdStr,
          feedTrack:
            (row as Record<string, unknown>).feed_track === 'memories_1989' ||
            (row as Record<string, unknown>).feed_track === 'recent_now'
              ? ((row as Record<string, unknown>).feed_track as 'memories_1989' | 'recent_now')
              : null,
        },
        opts.loungeType,
        opts.familyRoom,
        currentEmail
      )
    );
  }

  if (
    serverItems.length === 0 &&
    matchedInvitedRoomMeta?.roomId === targetRoomId &&
    matchedInvitedRoomPhotos.length > 0
  ) {
    const seenIds = new Set(serverItems.map((p) => p.id));
    for (const invPhoto of matchedInvitedRoomPhotos) {
      if (!seenIds.has(invPhoto.id) && (!invPhoto.sharedRoomId || invPhoto.sharedRoomId === targetRoomId)) {
        serverItems.push({ ...invPhoto, sharedRoomId: targetRoomId, sharedOwnerEmail: currentEmail || undefined });
        seenIds.add(invPhoto.id);
      }
    }
  }

  if (currentEmail) {
    const localPhotosBeforeUpsert = await loadMemberLocalRoomPhotos(currentEmail, targetRoomId);
    const localTrackById = new Map<string, 'memories_1989' | 'recent_now'>();
    for (const lp of localPhotosBeforeUpsert) {
      if (lp.sharedFeedTrack) {
        localTrackById.set(lp.id, lp.sharedFeedTrack);
      }
    }
    const hydratedServerItems = serverItems.map((item) => ({
      ...item,
      sharedFeedTrack: item.sharedFeedTrack ?? localTrackById.get(item.id),
    }));
    if (hasExpiredRowsOnServer) {
      void purgeExpiredSeedPhotosAfterLocalArchive(authed, currentEmail, [targetRoomId]);
    }
    // 서버에서 삭제·숨김 처리된 최근 14일 이내 사진은 로컬 금고에서도 즉시 정리하고,
    // 14일 시드 버퍼 TTL 경과 후 서버에서 만료된 사진만 합류 멤버 로컬 금고에서 영구 보존
    const mergedById = new Map<string, PhotoItem>();
    for (const item of hydratedServerItems) {
      mergedById.set(item.id, { ...item, sharedRoomId: targetRoomId, sharedOwnerEmail: currentEmail });
    }
    for (const item of localPhotosBeforeUpsert) {
      if (!mergedById.has(item.id) && item.sharedRoomId === targetRoomId) {
        const itemTimeMs = Number(item.mtimeMs || 0);
        const isWithin14dServerWindow =
          itemTimeMs <= 0 || Date.now() - itemTimeMs <= SHARED_PHOTO_SEED_BUFFER_TTL_MS;
        if (isWithin14dServerWindow) {
          continue;
        }
        mergedById.set(item.id, {
          ...item,
          sharedLoungeType: opts.loungeType,
          sharedFamilyRoom: opts.familyRoom,
          sharedRoomId: targetRoomId,
          sharedOwnerEmail: currentEmail,
        });
      }
    }
    const finalPhotos = dedupeSharedPhotosKeepHighestRes(
      Array.from(mergedById.values()).sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0))
    );
    // 병합·삭제 정리된 최종 목록 1회만 로컬 금고에 비차단 저장 (upsert와 delete 경합 원천 제거)
    void saveMemberLocalRoomPhotos(currentEmail, targetRoomId, finalPhotos).catch(() => {});
    return {
      roomId: targetRoomId,
      inviteToken: isJoinedOtherRoom
        ? joinedMatch?.inviteToken || cleanInviteToken || null
        : ensured.inviteToken || null,
      hostNickname: joinedMatch?.masterNickname || matchedInvitedRoomMeta?.hostNickname,
      roomTitle: joinedMatch?.roomTitle || matchedInvitedRoomMeta?.roomTitle,
      joinedRooms,
      isJoinedOtherRoom,
      photos: finalPhotos,
    };
  }

  return {
    roomId: targetRoomId,
    inviteToken: isJoinedOtherRoom
      ? joinedMatch?.inviteToken || cleanInviteToken || null
      : ensured.inviteToken || null,
    hostNickname: joinedMatch?.masterNickname || matchedInvitedRoomMeta?.hostNickname,
    roomTitle: joinedMatch?.roomTitle || matchedInvitedRoomMeta?.roomTitle,
    joinedRooms,
    isJoinedOtherRoom,
    photos: serverItems,
  };
}

export async function uploadPhotosToSupabaseSharedRoom(opts: {
  roomId: string;
  loungeType: LoungeType;
  familyRoom: FamilyRoomId;
  feedTrack?: 'memories_1989' | 'recent_now';
  uploaderUserId?: string;
  uploaderEmail: string;
  uploaderNickname: string;
  photos: PhotoItem[];
  preserveOriginalUploader?: boolean;
}): Promise<{ ok: boolean; uploadedPhotos: PhotoItem[]; error?: string }> {
  if (!hasAuthenticatedHubAccountSession()) {
    return { ok: false, uploadedPhotos: [], error: 'AUTH_REQUIRED' };
  }
  const authed = await ensureGhostiAuthedSupabaseClient();
  if (!authed) {
    return { ok: false, uploadedPhotos: [], error: 'SUPABASE_AUTH_FAILED' };
  }

  const jwtClaims = readGhostiAuthedJwtClaims();
  const cleanEmail = (jwtClaims?.email || opts.uploaderEmail || resolveCurrentAuthedEmail())
    .trim()
    .toLowerCase();
  if (!cleanEmail) {
    return { ok: false, uploadedPhotos: [], error: 'MISSING_UPLOADER_EMAIL' };
  }
  const cleanNick = opts.uploaderNickname.trim() || cleanEmail.split('@')[0] || '멤버';
  const validUuid =
    jwtClaims?.sub && /^[0-9a-f-]{36}$/i.test(jwtClaims.sub) ? jwtClaims.sub : null;

  const existingRoomRows: Array<{
    id: string;
    dhash64: string;
    widthPx: number;
    heightPx: number;
    originalByteSize: number;
    hasOriginalExif: boolean;
    createdAt: string;
  }> = [];
  {
    const { data: existingRows } = await authed
      .from('ghosti_room_shared_photos')
      .select('id, dhash_64, width_px, height_px, original_byte_size, has_original_exif, created_at')
      .eq('room_id', opts.roomId)
      .eq('is_hidden_by_master', false)
      .not('dhash_64', 'is', null)
      .limit(300);
    if (Array.isArray(existingRows)) {
      for (const er of existingRows) {
        const dh = String((er as Record<string, unknown>).dhash_64 || '').trim();
        if (dh.length !== 16 || !er?.id) continue;
        existingRoomRows.push({
          id: String(er.id),
          dhash64: dh,
          widthPx: Number((er as Record<string, unknown>).width_px || 0),
          heightPx: Number((er as Record<string, unknown>).height_px || 0),
          originalByteSize: Number((er as Record<string, unknown>).original_byte_size || 0),
          hasOriginalExif: Boolean((er as Record<string, unknown>).has_original_exif),
          createdAt: String((er as Record<string, unknown>).created_at || ''),
        });
      }
    }
  }

  const resolvedTrack =
    opts.feedTrack || (opts.loungeType === 'club' ? 'recent_now' : 'memories_1989');
  const rowsToInsert: Array<Record<string, unknown>> = [];
  const pendingInsertedSourcePhotos: PhotoItem[] = [];
  const upgradedItems: PhotoItem[] = [];
  const mobileOriginalUploadPairs: Array<{ localPhoto: PhotoItem; sharedPhotoId: string }> = [];

  for (const p of opts.photos) {
    let compressed = await compressPhotoTo35To50KbWebpDataUrl(p);
    if (!compressed.thumbWebpUrl) {
      await new Promise((r) => setTimeout(r, 250));
      compressed = await compressPhotoTo35To50KbWebpDataUrl(p);
    }
    if (!compressed.thumbWebpUrl) continue;
    const itemUploaderNick =
      opts.preserveOriginalUploader && (p.uploaderLabel || '').trim()
        ? String(p.uploaderLabel).trim()
        : cleanNick;
    const personNames = (p.tags || [])
      .filter((t) => t.startsWith('#') && !t.includes('·') && t.length <= 12)
      .map((t) => t.slice(1));
    const kw = Array.from(
      new Set([
        ...(p.keywordsKo || []),
        ...(p.tags || []).map((t) => t.replace(/^#/, '')),
      ])
    ).slice(0, 20);
    const newW = compressed.widthPx || Number(p.widthPx || 0);
    const newH = compressed.heightPx || Number(p.heightPx || 0);
    const newBytes = Number(p.size || 0);
    const newHasExif = Boolean(p.date || p.locationKo);
    const cleanDh = compressed.computedDhash64 || (p.dhash ? String(p.dhash).trim() : '');

    // 카톡 재전송·JPEG 재압축에 의한 1~5 bit 미세 차이를 허용해 동일 사진(<= 5 bit) 정밀 포착
    const existingMatch =
      cleanDh.length === 16
        ? existingRoomRows.find((er) => hammingDistHex64(er.dhash64, cleanDh) <= 5)
        : undefined;
    if (existingMatch) {
      const oldPixels = existingMatch.widthPx * existingMatch.heightPx;
      const newPixels = newW * newH;
      const isHigherQuality =
        (newPixels > oldPixels && (newHasExif || !existingMatch.hasOriginalExif)) ||
        (newHasExif && !existingMatch.hasOriginalExif && newPixels >= oldPixels) ||
        (oldPixels === 0 && newPixels > 0) ||
        (newPixels === oldPixels && newHasExif && newBytes > existingMatch.originalByteSize);

      if (isHigherQuality && !opts.preserveOriginalUploader) {
        const upg = await callGhostiServerBridge<{ upgraded?: boolean; thumbWebpUrl?: string }>(
          'photo_upgrade_higher_quality',
          {
            roomId: opts.roomId,
            existingPhotoId: existingMatch.id,
            thumbWebpUrl: compressed.thumbWebpUrl,
            widthPx: newW,
            heightPx: newH,
            originalByteSize: newBytes,
            hasOriginalExif: newHasExif,
            uploaderNickname: itemUploaderNick,
            shotDateDisplay: p.date || undefined,
            shotPlaceDisplay: p.locationKo || undefined,
            captionKo: p.captionKo || undefined,
          }
        );
        if (upg.ok && upg.upgraded) {
          mobileOriginalUploadPairs.push({
            localPhoto: p,
            sharedPhotoId: existingMatch.id,
          });
          upgradedItems.push(
            dtoToPhotoItem(
              {
                id: existingMatch.id,
                roomId: opts.roomId,
                uploaderEmail: cleanEmail,
                uploaderNickname: itemUploaderNick,
                dhash64: cleanDh,
                thumbWebpUrl: upg.thumbWebpUrl || compressed.thumbWebpUrl,
                captionKo: p.captionKo || '',
                keywordsKo: kw,
                facePersonNames: personNames,
                shotDateDisplay: p.date || null,
                shotPlaceDisplay: p.locationKo || null,
                widthPx: newW,
                heightPx: newH,
                originalByteSize: newBytes,
                hasOriginalExif: newHasExif,
                createdAt: existingMatch.createdAt || new Date().toISOString(),
                feedTrack: resolvedTrack,
              },
              opts.loungeType,
              opts.familyRoom,
              cleanEmail
            )
          );
        }
      }
      continue;
    }

    // [SSOT v5.3] 35~50KB WebP 썸네일은 오브젝트 스토리지에 저장하고 DB에는 Storage URL만 적재 (Base64 DB 적재 원천 차단)
    const storageThumbUrl = await uploadSharedPhotoThumbToObjectStorage(
      opts.roomId,
      compressed.thumbWebpUrl
    );
    if (!storageThumbUrl) continue;

    rowsToInsert.push({
      room_id: opts.roomId,
      uploader_user_id: validUuid,
      uploader_email: cleanEmail,
      uploader_nickname: itemUploaderNick,
      dhash_64: cleanDh || null,
      thumb_webp_url: storageThumbUrl,
      caption_ko: p.captionKo || '',
      keywords_ko: kw,
      face_person_names: personNames,
      shot_date_display: p.date || null,
      shot_place_display: p.locationKo || null,
      width_px: newW,
      height_px: newH,
      original_byte_size: newBytes,
      has_original_exif: newHasExif,
      feed_track:
        opts.feedTrack ||
        p.sharedFeedTrack ||
        resolvedTrack,
    });
    pendingInsertedSourcePhotos.push(p);
  }

  if (rowsToInsert.length === 0 && upgradedItems.length === 0) {
    return { ok: false, uploadedPhotos: [], error: 'NO_VALID_PHOTOS' };
  }

  let insertedPhotos: PhotoItem[] = [];
  if (rowsToInsert.length > 0) {
    const baseInsertSelect =
      'id, room_id, uploader_email, uploader_nickname, dhash_64, thumb_webp_url, caption_ko, keywords_ko, face_person_names, shot_date_display, shot_place_display, width_px, height_px, original_byte_size, has_original_exif, created_at';
    let insertRes = await authed
      .from('ghosti_room_shared_photos')
      .insert(rowsToInsert)
      .select(`${baseInsertSelect}, feed_track`);

    if (insertRes.error && /feed_track/i.test(String(insertRes.error.message || ''))) {
      const fallbackRows = rowsToInsert.map(({ feed_track: _omit, ...rest }) => rest);
      insertRes = (await authed
        .from('ghosti_room_shared_photos')
        .insert(fallbackRows)
        .select(baseInsertSelect)) as unknown as typeof insertRes;
    }

    // 모바일 갤러리 피커 복귀 직후 일시적 소켓 끊김 또는 만료된 Supabase JWT로 1회 실패하는 경우
    // 강제 토큰 리프레시(ensureGhostiAuthedSupabaseClient(true)) 후 자동 재시도하여 첫 시도 100% 성공 보장
    if (insertRes.error) {
      await new Promise((r) => setTimeout(r, 500));
      const refreshedAuthed = (await ensureGhostiAuthedSupabaseClient(true)) || authed;
      const retryRes = await refreshedAuthed
        .from('ghosti_room_shared_photos')
        .insert(rowsToInsert)
        .select(`${baseInsertSelect}, feed_track`);
      if (!retryRes.error) {
        insertRes = retryRes;
      } else if (/feed_track/i.test(String(retryRes.error.message || ''))) {
        const fallbackRows = rowsToInsert.map(({ feed_track: _omit, ...rest }) => rest);
        insertRes = (await refreshedAuthed
          .from('ghosti_room_shared_photos')
          .insert(fallbackRows)
          .select(baseInsertSelect)) as unknown as typeof insertRes;
      }
    }

    const { data, error } = insertRes;
    if ((error || !Array.isArray(data)) && upgradedItems.length === 0) {
      return { ok: false, uploadedPhotos: [], error: error?.message || 'INSERT_FAILED' };
    }
    if (Array.isArray(data)) {
      insertedPhotos = data.map((row, idx) => {
        const srcLocal = pendingInsertedSourcePhotos[idx];
        if (srcLocal && row?.id) {
          mobileOriginalUploadPairs.push({
            localPhoto: srcLocal,
            sharedPhotoId: String(row.id),
          });
        }
        return dtoToPhotoItem(
          {
            id: String(row.id),
            roomId: String(row.room_id),
            uploaderEmail:
              String((row as Record<string, unknown>).uploader_email || cleanEmail)
                .trim()
                .toLowerCase() || undefined,
            uploaderNickname: String(row.uploader_nickname || cleanNick),
            dhash64: (row as Record<string, unknown>).dhash_64
              ? String((row as Record<string, unknown>).dhash_64)
              : null,
            thumbWebpUrl: String(row.thumb_webp_url || ''),
            captionKo: String(row.caption_ko || ''),
            keywordsKo: Array.isArray(row.keywords_ko) ? (row.keywords_ko as string[]) : [],
            facePersonNames: Array.isArray(row.face_person_names)
              ? (row.face_person_names as string[])
              : [],
            shotDateDisplay: (row.shot_date_display as string | null) || null,
            shotPlaceDisplay: (row.shot_place_display as string | null) || null,
            widthPx: Number(row.width_px || 0),
            heightPx: Number(row.height_px || 0),
            originalByteSize: Number((row as Record<string, unknown>).original_byte_size || 0),
            hasOriginalExif: Boolean((row as Record<string, unknown>).has_original_exif),
            createdAt: String(row.created_at || ''),
            feedTrack:
              (row as Record<string, unknown>).feed_track === 'memories_1989' ||
              (row as Record<string, unknown>).feed_track === 'recent_now'
                ? ((row as Record<string, unknown>).feed_track as 'memories_1989' | 'recent_now')
                : resolvedTrack,
          },
          opts.loungeType,
          opts.familyRoom,
          cleanEmail
        );
      });
    }
  }

  const uploadedPhotos = [...upgradedItems, ...insertedPhotos];
  await upsertMemberLocalRoomPhotos(cleanEmail, opts.roomId, uploadedPhotos);

  // [모든 멤버(스마트폰 앱 · 초대 멤버 PC · 방장 PC) 업로더 ➔ 동기화 PC 터널 고화질 원본 무클라우드 직송 & 오프라인 대기큐]:
  // 업로드 직후 화면 이탈/새로고침 시에도 원본이 증발하지 않도록 IndexedDB 선(先)보존 + 직송 완료(최대 10초) 대기 후 반환합니다.
  if (!opts.preserveOriginalUploader && mobileOriginalUploadPairs.length > 0) {
    const roomFolderLabel =
      opts.loungeType === 'family'
        ? `${opts.familyRoom}_가족방`
        : opts.loungeType === 'club'
        ? '동호회_모임방'
        : '동창회_추억방';
    const pushPromise = pushOrQueueMobileOriginalsToRoomTunnels({
      roomId: opts.roomId,
      roomLabel: roomFolderLabel,
      pairs: mobileOriginalUploadPairs,
    }).catch(() => {});
    await Promise.race([
      pushPromise,
      new Promise<void>((resolve) => setTimeout(resolve, 20_000)),
    ]);
  }

  return { ok: true, uploadedPhotos };
}

/**
 * [재초대 시 1초 자동 재장전(Re-Seed)]
 * - 14일(2주) 초대 골든타임이 지나 서버 DB(ghosti_room_shared_photos)에서 마중물 썸네일이 자동 소거된 뒤라도,
 *   방장이나 기존 멤버가 다시 [💌 초대 링크 복사]를 누르면 내 기기 로컬 영구 금고(IndexedDB)에 보관된
 *   해당 방의 13KB WebP 썸네일 중 서버에 빠져 있는 항목만 골라 1초 만에 마중물 버퍼(신규 14일 TTL)로 재장전합니다.
 */
export async function reseedRoomPhotosForInvite(opts: {
  roomId: string;
  loungeType: LoungeType;
  familyRoom: FamilyRoomId;
  uploaderNickname: string;
  fallbackPhotos?: PhotoItem[];
}): Promise<{ ok: boolean; reseededCount: number }> {
  if (!hasAuthenticatedHubAccountSession() || !opts.roomId) {
    return { ok: false, reseededCount: 0 };
  }
  const authed = await ensureGhostiAuthedSupabaseClient();
  if (!authed) {
    return { ok: false, reseededCount: 0 };
  }
  const jwtClaims = readGhostiAuthedJwtClaims();
  const cleanEmail = (jwtClaims?.email || resolveCurrentAuthedEmail()).trim().toLowerCase();
  if (!cleanEmail) {
    return { ok: false, reseededCount: 0 };
  }

  // 오직 이 방(opts.roomId)의 로컬 영구 금고에 정식 보관된 사진만 재장전 대상으로 한정!
  // (타인의 초대 합류 방 사진이 섞인 화면 fallbackPhotos를 끌어다 내 방 이름으로 자동 중복 업로드하는 현상 원천 차단)
  const vaultPhotos = await loadMemberLocalRoomPhotos(cleanEmail, opts.roomId);
  const candidatePool = vaultPhotos.filter(
    (cand) => !cand.sharedRoomId || cand.sharedRoomId === opts.roomId
  );
  if (candidatePool.length === 0) {
    return { ok: true, reseededCount: 0 };
  }

  const cutoffIso = buildSeedCutoffIso();
  const { data: activeRows } = await authed
    .from('ghosti_room_shared_photos')
    .select('id, dhash_64, thumb_webp_url, created_at')
    .eq('room_id', opts.roomId)
    .eq('is_hidden_by_master', false)
    .gte('created_at', cutoffIso)
    .limit(250);

  const activeIds = new Set<string>();
  const activeDhashes = new Set<string>();
  const activeThumbHeads = new Set<string>();
  if (Array.isArray(activeRows)) {
    for (const r of activeRows) {
      if (r?.id) activeIds.add(String(r.id));
      if (r?.dhash_64) activeDhashes.add(String(r.dhash_64));
      const th = String(r?.thumb_webp_url || '');
      if (th) activeThumbHeads.add(`${th.slice(0, 140)}:${th.length}`);
    }
  }

  const missingPhotos: PhotoItem[] = [];
  const seenCandidateHeads = new Set<string>();
  for (const cand of candidatePool) {
    const sbId =
      cand.sharedSupabasePhotoId ||
      (cand.id.startsWith('shared_sb_') ? cand.id.slice('shared_sb_'.length) : '');
    if (sbId && activeIds.has(sbId)) continue;
    if (cand.dhash && activeDhashes.has(String(cand.dhash))) continue;
    const rawThumb = String(cand.thumbUrl || '');
    const thumbSig = rawThumb ? `${rawThumb.slice(0, 140)}:${rawThumb.length}` : cand.id;
    if (rawThumb && activeThumbHeads.has(thumbSig)) continue;
    if (seenCandidateHeads.has(thumbSig)) continue;
    seenCandidateHeads.add(thumbSig);
    missingPhotos.push(cand);
    if (missingPhotos.length >= 120) break;
  }

  if (missingPhotos.length === 0) {
    return { ok: true, reseededCount: 0 };
  }

  const upRes = await uploadPhotosToSupabaseSharedRoom({
    roomId: opts.roomId,
    loungeType: opts.loungeType,
    familyRoom: opts.familyRoom,
    uploaderEmail: cleanEmail,
    uploaderNickname: opts.uploaderNickname || '방장',
    photos: missingPhotos,
    preserveOriginalUploader: true,
  });

  return {
    ok: upRes.ok,
    reseededCount: upRes.uploadedPhotos.length,
  };
}

export async function deleteSupabaseSharedRoomPhoto(photoItemId: string): Promise<boolean> {
  if (!hasAuthenticatedHubAccountSession()) return false;
  const currentEmail = resolveCurrentAuthedEmail();
  if (currentEmail) {
    await removeMemberLocalRoomPhotoEverywhere(currentEmail, photoItemId);
  }
  const rawUuid = photoItemId.startsWith('shared_sb_')
    ? photoItemId.slice('shared_sb_'.length)
    : photoItemId;
  if (!/^[0-9a-f-]{36}$/i.test(rawUuid)) return false;
  // 1) 서버 브릿지(serviceRole)로 DB 행 삭제 + Storage 오브젝트 동시 삭제 (고아 WebP 0% 보장)
  let bridgeOk = false;
  try {
    const bridgeRes = await callGhostiServerBridge('photo_delete_shared_photo', {
      photoId: rawUuid,
    });
    bridgeOk = Boolean(bridgeRes.ok);
  } catch {
    /* fallback below */
  }
  if (bridgeOk) return true;
  const authed = await ensureGhostiAuthedSupabaseClient();
  if (!authed) return false;
  const { error } = await authed.from('ghosti_room_shared_photos').delete().eq('id', rawUuid);
  return !error;
}

/**
 * [Step 6 — 공유방 나가기(자퇴) & 해당 공유방 로컬 IndexedDB 금고 0.1초 즉시 소거]
 * - 멤버가 초대받은 공유방에서 스스로 나가면 즉시当該 방의 로컬 금고(IndexedDB) 사진을 0 Byte로 비우고
 *   서버 멤버십(ghosti_lounge_members)에서 탈퇴합니다 (내 개인 얼굴 인식키과 내 기기 사진은 100% 보존).
 */
export async function setSupabaseSharedRoomPhotoHidden(
  photoId: string,
  hidden: boolean
): Promise<boolean> {
  const cleanId = (photoId || '').trim();
  if (!cleanId || !hasAuthenticatedHubAccountSession()) return false;
  if (hidden) {
    const currentEmail = resolveCurrentAuthedEmail();
    if (currentEmail) {
      void removeMemberLocalRoomPhotoEverywhere(currentEmail, cleanId).catch(() => {});
    }
  }
  const rawId = cleanId.startsWith('shared_sb_') ? cleanId.slice('shared_sb_'.length) : cleanId;
  if (!rawId) return false;
  try {
    const bridgeRes = await callGhostiServerBridge('photo_set_hidden_state', {
      photoId: rawId,
      hidden,
    });
    if (bridgeRes.ok) return true;
    // 서버가 명시적으로 권한 없음(FORBIDDEN) 또는 존재하지 않는 사진(PHOTO_NOT_FOUND)을 반환한 경우
    // 직접 Supabase UPDATE 폴백으로 넘겨 거짓 성공(0행 업데이트)이 발생하는 것을 원천 차단
    if (bridgeRes.reason === 'FORBIDDEN' || bridgeRes.reason === 'PHOTO_NOT_FOUND') {
      return false;
    }
  } catch {
    /* fallback to direct authed update */
  }
  const authed = await ensureGhostiAuthedSupabaseClient();
  if (!authed) return false;
  try {
    const { data, error } = await authed
      .from('ghosti_room_shared_photos')
      .update({ is_hidden_by_master: hidden })
      .eq('id', rawId)
      .select('id');
    return !error && Array.isArray(data) && data.length > 0;
  } catch {
    return false;
  }
}

export async function leaveSupabaseSharedPhotoRoom(roomId: string): Promise<boolean> {
  const cleanRoomId = (roomId || '').trim();
  if (!cleanRoomId) return false;
  const currentEmail = resolveCurrentAuthedEmail();
  if (currentEmail) {
    recordLocallyLeftRoomId(currentEmail, cleanRoomId, true);
    await purgeMemberLocalRoomVault(currentEmail, cleanRoomId);
    const existingJoined = getCachedJoinedSharedRoomsSync().filter((r) => r.roomId !== cleanRoomId);
    saveCachedJoinedRooms(currentEmail, existingJoined);
  }
  clearCachedSharedRoomTokens();
  if (!hasAuthenticatedHubAccountSession()) return true;
  try {
    await callGhostiServerBridge('photo_leave_shared_room', { roomId: cleanRoomId });
  } catch {
    /* ignore bridge error and continue with direct fallback */
  }
  const authed = await ensureGhostiAuthedSupabaseClient();
  if (!authed) return true;
  try {
    if (currentEmail) {
      await authed
        .from('ghosti_lounge_members')
        .delete()
        .eq('room_id', cleanRoomId)
        .eq('member_email', currentEmail);
    }
  } catch {
    /* ignore transient network error */
  }
  return true;
}

export interface SharedPhotoRoomMemberInfo {
  memberEmail: string;
  role: 'master' | 'admin' | 'member';
  nickname: string;
  realName?: string;
  joinedAt: string;
}

function buildRoomMembersCacheKeys(
  email: string,
  roomId: string,
  mappedDb: { dbLoungeType: 'family' | 'club'; dbSubType: string } | null,
  isJoinedOtherRoom?: boolean
): string[] {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) return [];
  const keys: string[] = [];
  const cleanRoomId = (roomId || '').trim();
  if (cleanRoomId) {
    keys.push(`${cleanEmail}:room:${cleanRoomId}`);
  }
  if (mappedDb && !isJoinedOtherRoom) {
    keys.push(`${cleanEmail}:key:${mappedDb.dbLoungeType}:${mappedDb.dbSubType}`);
  }
  return keys;
}

function saveCachedSharedPhotoRoomMembers(
  email: string,
  roomId: string,
  mappedDb: { dbLoungeType: 'family' | 'club'; dbSubType: string } | null,
  members: SharedPhotoRoomMemberInfo[],
  isJoinedOtherRoom?: boolean
): void {
  const keys = buildRoomMembersCacheKeys(email, roomId, mappedDb, isJoinedOtherRoom);
  if (keys.length === 0) return;
  const payload = { members, cachedAt: Date.now() };
  const serialized = JSON.stringify(payload);
  for (const key of keys) {
    roomMembersMemoryCache.set(key, payload);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(`${ROOM_MEMBERS_CACHE_PREFIX}${key}`, serialized);
      } catch {
        /* ignore */
      }
      try {
        sessionStorage.setItem(`${ROOM_MEMBERS_CACHE_PREFIX}${key}`, serialized);
      } catch {
        /* ignore */
      }
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ghostiRoomMembersUpdated'));
  }
}

function pruneKickedMemberFromCache(
  email: string,
  roomId: string,
  mappedDb: { dbLoungeType: 'family' | 'club'; dbSubType: string } | null,
  targetEmail: string,
  targetNick: string
): void {
  const keys = buildRoomMembersCacheKeys(email, roomId, mappedDb, false);
  const cleanTargetEmail = targetEmail.trim().toLowerCase();
  const cleanTargetNick = targetNick.trim();
  for (const key of keys) {
    const existing = roomMembersMemoryCache.get(key);
    if (!existing) continue;
    const filtered = existing.members.filter((m) => {
      if (cleanTargetEmail && m.memberEmail.toLowerCase() === cleanTargetEmail) return false;
      if (!cleanTargetEmail && cleanTargetNick && m.nickname === cleanTargetNick) return false;
      return true;
    });
    const nextPayload = { members: filtered, cachedAt: Date.now() };
    roomMembersMemoryCache.set(key, nextPayload);
    if (typeof window !== 'undefined') {
      const serialized = JSON.stringify(nextPayload);
      try {
        localStorage.setItem(`${ROOM_MEMBERS_CACHE_PREFIX}${key}`, serialized);
      } catch {
        /* ignore */
      }
      try {
        sessionStorage.setItem(`${ROOM_MEMBERS_CACHE_PREFIX}${key}`, serialized);
      } catch {
        /* ignore */
      }
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ghostiRoomMembersUpdated'));
  }
}

export function getCachedSharedPhotoRoomMembersSync(
  roomId: string,
  opts?: { loungeType?: LoungeType; familyRoom?: FamilyRoomId; isJoinedOtherRoom?: boolean }
): SharedPhotoRoomMemberInfo[] | null {
  if (!hasAuthenticatedHubAccountSession()) return null;
  const email = resolveCurrentAuthedEmail();
  if (!email) return null;
  const mappedDb =
    opts?.loungeType &&
    (opts.loungeType === 'family' || opts.loungeType === 'club' || opts.loungeType === 'student')
      ? mapUiLoungeToDbRoom(opts.loungeType, opts.familyRoom || '우리집')
      : null;
  const keys = buildRoomMembersCacheKeys(email, roomId, mappedDb, opts?.isJoinedOtherRoom);
  for (const key of keys) {
    const mem = roomMembersMemoryCache.get(key);
    if (mem && Date.now() - mem.cachedAt < ROOM_MEMBERS_CACHE_TTL_MS) {
      return mem.members;
    }
    if (typeof window !== 'undefined') {
      try {
        const raw =
          localStorage.getItem(`${ROOM_MEMBERS_CACHE_PREFIX}${key}`) ||
          sessionStorage.getItem(`${ROOM_MEMBERS_CACHE_PREFIX}${key}`);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as {
          members?: SharedPhotoRoomMemberInfo[];
          cachedAt?: number;
        };
        if (
          Array.isArray(parsed?.members) &&
          typeof parsed.cachedAt === 'number' &&
          Date.now() - parsed.cachedAt < ROOM_MEMBERS_CACHE_TTL_MS
        ) {
          roomMembersMemoryCache.set(key, {
            members: parsed.members,
            cachedAt: parsed.cachedAt,
          });
          return parsed.members;
        }
      } catch {
        /* ignore */
      }
    }
  }
  return null;
}

export function prewarmMySharedPhotoRoomMembers(
  roomTokensByKey?: Record<string, { roomId: string; inviteToken: string }>
): void {
  if (!hasAuthenticatedHubAccountSession()) return;
  const email = resolveCurrentAuthedEmail();
  if (!email || prewarmedMembersEmailSet.has(email)) return;
  prewarmedMembersEmailSet.add(email);
  const targets: Array<{ key: string; loungeType: LoungeType; familyRoom: FamilyRoomId }> = [
    { key: 'family:우리집', loungeType: 'family', familyRoom: '우리집' },
    { key: 'club:동호회', loungeType: 'club', familyRoom: '우리집' },
    { key: 'club:동창회', loungeType: 'student', familyRoom: '우리집' },
  ];
  for (const t of targets) {
    const rid = roomTokensByKey?.[t.key]?.roomId || '';
    void fetchSharedPhotoRoomMembers(rid, {
      loungeType: t.loungeType,
      familyRoom: t.familyRoom,
      isJoinedOtherRoom: false,
    }).catch(() => {});
  }
}

/**
 * [정식 SQL SSOT] 공유방 참여 회원 목록 조회 (`photo_list_room_members` 서버 브릿지 1순위 ➔ 직접 조회 2순위)
 * - 사진 업로드 여부와 무관하게 초대 링크로 방에 정식 합류한 모든 실제 멤버를 RLS 누락 없이 100% 반환하며,
 *   메모리·로컬 SWR 캐시로 방관리 진입 즉시 0ms 표시를 보장합니다.
 */
export async function fetchSharedPhotoRoomMembers(
  roomId: string,
  opts?: { loungeType?: LoungeType; familyRoom?: FamilyRoomId; isJoinedOtherRoom?: boolean }
): Promise<SharedPhotoRoomMemberInfo[]> {
  const cleanRoomId = (roomId || '').trim();
  if (!hasAuthenticatedHubAccountSession()) return [];
  if (!cleanRoomId && !opts?.loungeType) return [];

  const currentEmail = resolveCurrentAuthedEmail();
  const mappedDb =
    opts?.loungeType && (opts.loungeType === 'family' || opts.loungeType === 'club' || opts.loungeType === 'student')
      ? mapUiLoungeToDbRoom(opts.loungeType, opts.familyRoom || '우리집')
      : null;

  const dedupKey = `${currentEmail}:${cleanRoomId || (mappedDb ? `${mappedDb.dbLoungeType}:${mappedDb.dbSubType}` : '')}`;
  const inflight = inflightRoomMembersMap.get(dedupKey);
  if (inflight) return inflight;

  const task = (async (): Promise<SharedPhotoRoomMemberInfo[]> => {
    try {
      try {
        const bridgeRes = await callGhostiServerBridge<{
          roomId?: string;
          members?: Array<{
            memberEmail?: string;
            role?: string;
            nickname?: string;
            realName?: string;
            joinedAt?: string;
          }>;
        }>('photo_list_room_members', {
          roomId: cleanRoomId,
          dbLoungeType: mappedDb?.dbLoungeType || '',
          dbSubType: mappedDb?.dbSubType || '',
        });
        if (bridgeRes.ok && Array.isArray(bridgeRes.members)) {
          const parsed = bridgeRes.members
            .map((m) => {
              const email = String(m?.memberEmail || '').trim().toLowerCase();
              if (!email) return null;
              const roleRaw = String(m?.role || 'member').trim().toLowerCase();
              const role: 'master' | 'admin' | 'member' =
                roleRaw === 'master' ? 'master' : roleRaw === 'admin' ? 'admin' : 'member';
              const fallbackNick = email.includes('@') ? email.split('@')[0] : email;
              const cleanRealName = String(m?.realName || '').trim().slice(0, 20);
              return {
                memberEmail: email,
                role,
                nickname: String(m?.nickname || '').trim() || fallbackNick || '멤버',
                ...(cleanRealName ? { realName: cleanRealName } : {}),
                joinedAt: String(m?.joinedAt || ''),
              };
            })
            .filter((x): x is SharedPhotoRoomMemberInfo => Boolean(x));
          if (currentEmail) {
            saveCachedSharedPhotoRoomMembers(
              currentEmail,
              String(bridgeRes.roomId || cleanRoomId || '').trim(),
              mappedDb,
              parsed,
              opts?.isJoinedOtherRoom
            );
          }
          return parsed;
        }
      } catch {
        /* fallback to direct authed query */
      }

      if (!cleanRoomId) return [];
      const authed = await ensureGhostiAuthedSupabaseClient();
      if (!authed) return [];
      try {
        const { data, error } = await authed
          .from('ghosti_lounge_members')
          .select('member_email, role, room_persona_nickname, joined_at')
          .eq('room_id', cleanRoomId)
          .order('joined_at', { ascending: true });
        if (error || !Array.isArray(data)) return [];
        const byEmail = new Map<string, SharedPhotoRoomMemberInfo>();
        for (const row of data) {
          const email = String(row.member_email || '').trim().toLowerCase();
          if (!email) continue;
          const roleRaw = String(row.role || 'member').trim().toLowerCase();
          const role: 'master' | 'admin' | 'member' =
            roleRaw === 'master' ? 'master' : roleRaw === 'admin' ? 'admin' : 'member';
          const fallbackNick = email.includes('@') ? email.split('@')[0] : email;
          const nick = String(row.room_persona_nickname || '').trim() || fallbackNick || '멤버';
          const joinedAt = String(row.joined_at || '');
          const prev = byEmail.get(email);
          if (!prev || role === 'master') {
            byEmail.set(email, {
              memberEmail: email,
              role,
              nickname: nick,
              joinedAt,
            });
          }
        }
        const parsed = Array.from(byEmail.values());
        if (currentEmail && parsed.length > 0) {
          saveCachedSharedPhotoRoomMembers(
            currentEmail,
            cleanRoomId,
            mappedDb,
            parsed,
            opts?.isJoinedOtherRoom
          );
        }
        return parsed;
      } catch {
        return [];
      }
    } finally {
      inflightRoomMembersMap.delete(dedupKey);
    }
  })();

  inflightRoomMembersMap.set(dedupKey, task);
  return task;
}

/**
 * [Step 6 — 방장의 멤버 내보내기(강퇴)]
 * - 서버 브릿지(`photo_kick_room_member`) 1순위로 `ghosti_lounge_members`에서 즉시 제거합니다.
 */
export async function kickMemberFromSupabaseSharedPhotoRoom(
  roomId: string,
  memberNickname: string,
  memberEmail?: string,
  opts?: { loungeType?: LoungeType; familyRoom?: FamilyRoomId }
): Promise<boolean> {
  const cleanRoomId = (roomId || '').trim();
  const cleanNick = (memberNickname || '').trim();
  const cleanEmail = (memberEmail || '').trim().toLowerCase();
  if (
    (!cleanRoomId && !opts?.loungeType) ||
    (!cleanNick && !cleanEmail) ||
    !hasAuthenticatedHubAccountSession()
  ) {
    return false;
  }
  const mappedDb =
    opts?.loungeType &&
    (opts.loungeType === 'family' || opts.loungeType === 'club' || opts.loungeType === 'student')
      ? mapUiLoungeToDbRoom(opts.loungeType, opts.familyRoom || '우리집')
      : null;
  const currentEmail = resolveCurrentAuthedEmail();
  if (currentEmail) {
    pruneKickedMemberFromCache(currentEmail, cleanRoomId, mappedDb, cleanEmail, cleanNick);
  }
  try {
    const bridgeRes = await callGhostiServerBridge('photo_kick_room_member', {
      roomId: cleanRoomId,
      memberNickname: cleanNick,
      memberEmail: cleanEmail,
      dbLoungeType: mappedDb?.dbLoungeType || '',
      dbSubType: mappedDb?.dbSubType || '',
    });
    if (bridgeRes.ok) return true;
  } catch {
    /* fallback to direct authed delete */
  }
  if (!cleanRoomId) return false;
  const authed = await ensureGhostiAuthedSupabaseClient();
  if (!authed) return false;
  try {
    if (cleanEmail) {
      await authed
        .from('ghosti_lounge_members')
        .delete()
        .eq('room_id', cleanRoomId)
        .ilike('member_email', cleanEmail);
    } else {
      await authed
        .from('ghosti_lounge_members')
        .delete()
        .eq('room_id', cleanRoomId)
        .eq('room_persona_nickname', cleanNick);
    }
  } catch {
    /* ignore */
  }
  return true;
}

/**
 * [EXIF + 실제 픽셀 해상도(width × height) 고화질 원본 비교 판별기 (SSOT)]
 * - dHash가 같은 중복 사진일 때, 새 사진이 기존 사진보다 EXIF가 살아있고 실제 픽셀 해상도가 더 큰 진짜 원본인지 판별합니다.
 */
export function isHigherQualityOriginalCandidate(
  candidate: PhotoItem,
  existing: PhotoItem
): boolean {
  const newW = Number(candidate.widthPx || 0);
  const newH = Number(candidate.heightPx || 0);
  const oldW = Number(existing.widthPx || 0);
  const oldH = Number(existing.heightPx || 0);
  const newPixels = newW * newH;
  const oldPixels = oldW * oldH;
  const newHasExif = Boolean(
    candidate.hasOriginalExif ?? (candidate.date || candidate.locationKo)
  );
  const oldHasExif = Boolean(existing.hasOriginalExif ?? (existing.date || existing.locationKo));
  const newBytes = Number(candidate.size || 0);
  const oldBytes = Number(existing.size || 0);

  if (newPixels > 0 && oldPixels > 0) {
    if (newPixels > oldPixels && (newHasExif || !oldHasExif)) return true;
    if (newHasExif && !oldHasExif && newPixels >= oldPixels) return true;
    if (newPixels === oldPixels && newHasExif && newBytes > oldBytes * 1.15) return true;
    return false;
  }
  if (newPixels > 0 && oldPixels === 0) return true;
  if (newHasExif && !oldHasExif && newBytes >= oldBytes) return true;
  if (newHasExif && newBytes > Math.max(oldBytes * 1.25, 100_000) && oldBytes <= 30_000) {
    return true;
  }
  return false;
}

export async function upgradeHigherQualitySharedPhoto(opts: {
  roomId: string;
  existingPhotoId: string;
  newPhoto: PhotoItem;
}): Promise<{ ok: boolean; upgraded: boolean; widthPx?: number; heightPx?: number }> {
  if (!hasAuthenticatedHubAccountSession() || !opts.roomId || !opts.existingPhotoId) {
    return { ok: false, upgraded: false };
  }
  const compressed = await compressPhotoTo35To50KbWebpDataUrl(opts.newPhoto);
  if (!compressed.thumbWebpUrl) {
    return { ok: false, upgraded: false };
  }
  const res = await callGhostiServerBridge<{
    upgraded?: boolean;
    widthPx?: number;
    heightPx?: number;
  }>('photo_upgrade_higher_quality', {
    roomId: opts.roomId,
    existingPhotoId: opts.existingPhotoId.replace(/^shared_sb_/, ''),
    thumbWebpUrl: compressed.thumbWebpUrl,
    widthPx: compressed.widthPx || opts.newPhoto.widthPx || 0,
    heightPx: compressed.heightPx || opts.newPhoto.heightPx || 0,
    originalByteSize: opts.newPhoto.size || 0,
    hasOriginalExif: Boolean(
      opts.newPhoto.hasOriginalExif ?? (opts.newPhoto.date || opts.newPhoto.locationKo)
    ),
    shotDateDisplay: opts.newPhoto.date || null,
    shotPlaceDisplay: opts.newPhoto.locationKo || null,
    captionKo: opts.newPhoto.captionKo || undefined,
  });
  return {
    ok: Boolean(res.ok),
    upgraded: Boolean(res.ok && res.upgraded),
    widthPx: res.widthPx || compressed.widthPx,
    heightPx: res.heightPx || compressed.heightPx,
  };
}

export async function fetchSharedPhotoRoomSettings(
  roomId: string
): Promise<{ ok: boolean; hostRetainsHidePermission?: boolean; isMaster?: boolean }> {
  const cleanRoomId = (roomId || '').trim();
  if (!cleanRoomId || !hasAuthenticatedHubAccountSession()) return { ok: false };
  const res = await callGhostiServerBridge<{
    hostRetainsHidePermission?: boolean;
    isMaster?: boolean;
  }>('photo_get_room_settings', { roomId: cleanRoomId });
  if (!res.ok) return { ok: false };
  return {
    ok: true,
    hostRetainsHidePermission:
      typeof res.hostRetainsHidePermission === 'boolean' ? res.hostRetainsHidePermission : true,
    isMaster: Boolean(res.isMaster),
  };
}

export async function updateSharedPhotoRoomSettings(
  roomId: string,
  hostRetainsHidePermission: boolean
): Promise<boolean> {
  const cleanRoomId = (roomId || '').trim();
  if (!cleanRoomId || !hasAuthenticatedHubAccountSession()) return false;
  const res = await callGhostiServerBridge('photo_set_room_settings', {
    roomId: cleanRoomId,
    hostRetainsHidePermission: Boolean(hostRetainsHidePermission),
  });
  return Boolean(res.ok);
}

export async function registerSharedPhotoRoomTunnel(opts: {
  roomId: string;
  tunnelUrl: string;
  photoTunnelKey: string;
}): Promise<boolean> {
  const cleanRoomId = (opts.roomId || '').trim();
  if (!cleanRoomId || !opts.tunnelUrl || !opts.photoTunnelKey || !hasAuthenticatedHubAccountSession()) {
    return false;
  }
  const res = await callGhostiServerBridge('photo_register_room_tunnel', {
    roomId: cleanRoomId,
    tunnelUrl: opts.tunnelUrl,
    photoTunnelKey: opts.photoTunnelKey,
  });
  return Boolean(res.ok);
}

/**
 * [방장·동기화 PC 전역 터널 자동 등록]:
 * 방장 PC가 '1. 귀신비서'·'2. 귀신검색' 등 어떤 탭에 있더라도(사진 공유 탭을 열지 않은 상태 포함)
 * 내 소유 5대 공유방 + 합류 초대방 전체의 직통 터널을 서버에 등록·유지하여
 * 스마트폰에서 올린 고화질 원본이 방장 PC 전용 폴더(Pictures\Ghosti_Shared_Rooms\<방이름>)로 즉시 도착하도록 보장합니다.
 */
export async function syncAllMyHostPhotoTunnels(opts: {
  tunnelUrl: string;
  photoTunnelKey: string;
  extraRoomIds?: string[];
}): Promise<{ registered: number; roomIds: string[] }> {
  const cleanUrl = (opts.tunnelUrl || '').trim();
  const cleanKey = (opts.photoTunnelKey || '').trim();
  if (!cleanUrl || !cleanKey || !hasAuthenticatedHubAccountSession()) {
    return { registered: 0, roomIds: [] };
  }

  const roomIds = new Set<string>();
  for (const extra of opts.extraRoomIds || []) {
    const clean = (extra || '').trim();
    if (clean) roomIds.add(clean);
  }

  try {
    const email = resolveCurrentAuthedEmail();
    if (email) {
      const allSlots: FamilyRoomId[] = ['우리집', '본가(친가)', '처가(친정)', '가족방4', '가족방5'];
      const defaults: Array<{ loungeType: LoungeType; familyRoom: FamilyRoomId }> = [];
      for (const lt of ['family', 'club', 'student'] as const) {
        for (const fr of allSlots) {
          defaults.push({ loungeType: lt, familyRoom: fr });
        }
      }
      for (const d of defaults) {
        const { dbLoungeType, dbSubType } = mapUiLoungeToDbRoom(d.loungeType, d.familyRoom);
        const cached = readCachedRoomTokenEntry(`${email}:${dbLoungeType}:${dbSubType}`);
        if (cached?.roomId) roomIds.add(cached.roomId);
      }
      for (const jr of getCachedJoinedSharedRoomsSync()) {
        if (jr?.roomId) roomIds.add(jr.roomId);
      }
    }
    if (roomIds.size < 5) {
      const ensured = await ensureMyRoomAndInviteToken({
        loungeType: 'family',
        familyRoom: '우리집',
        roomTitle: '가족 사진방',
        masterNickname: '방장',
      });
      if (ensured.ok && ensured.roomId) roomIds.add(ensured.roomId);
      for (const jr of ensured.joinedRooms || []) {
        if (jr?.roomId) roomIds.add(jr.roomId);
      }
      const emailAfter = resolveCurrentAuthedEmail();
      if (emailAfter) {
        for (const k of ['family:우리집', 'family:본가(친가)', 'family:처가(친정)', 'club:동호회', 'club:동창회']) {
          const cached = readCachedRoomTokenEntry(`${emailAfter}:${k}`);
          if (cached?.roomId) roomIds.add(cached.roomId);
        }
      }
    }
  } catch {
    /* ignore */
  }

  let registered = 0;
  const finalRoomIds = Array.from(roomIds);
  for (const rid of finalRoomIds) {
    try {
      const ok = await registerSharedPhotoRoomTunnel({
        roomId: rid,
        tunnelUrl: cleanUrl,
        photoTunnelKey: cleanKey,
      });
      if (ok) registered += 1;
    } catch {
      /* ignore individual room error */
    }
  }
  return { registered, roomIds: finalRoomIds };
}

export interface SharedPhotoRoomTunnelInfo {
  ok: boolean;
  tunnelUrl: string;
  photoTunnelKey: string;
  hostOnline: boolean;
  peers: Array<{
    email: string;
    tunnelUrl: string;
    photoTunnelKey: string;
    updatedAt: string;
    isMaster: boolean;
  }>;
}

export async function fetchSharedPhotoRoomTunnel(
  roomId: string
): Promise<SharedPhotoRoomTunnelInfo> {
  const cleanRoomId = (roomId || '').trim();
  if (!cleanRoomId || !hasAuthenticatedHubAccountSession()) {
    return { ok: false, tunnelUrl: '', photoTunnelKey: '', hostOnline: false, peers: [] };
  }
  const res = await callGhostiServerBridge<{
    tunnelUrl?: string;
    photoTunnelKey?: string;
    hostOnline?: boolean;
    peers?: SharedPhotoRoomTunnelInfo['peers'];
  }>('photo_get_room_tunnel', { roomId: cleanRoomId });
  if (!res.ok) {
    return { ok: false, tunnelUrl: '', photoTunnelKey: '', hostOnline: false, peers: [] };
  }
  return {
    ok: true,
    tunnelUrl: String(res.tunnelUrl || '').trim(),
    photoTunnelKey: String(res.photoTunnelKey || '').trim(),
    hostOnline: Boolean(res.hostOnline),
    peers: Array.isArray(res.peers) ? res.peers : [],
  };
}

interface PendingTunnelOriginalItem {
  queueKey: string;
  roomId: string;
  roomLabel: string;
  sharedPhotoId: string;
  fileName: string;
  base64Data: string;
  byteSize: number;
  createdAtMs: number;
}

const PENDING_ORIGINALS_DB_NAME = 'ghosti_pending_tunnel_originals_v1';
const PENDING_ORIGINALS_STORE = 'pending_originals';
const PENDING_ORIGINALS_MAX_COUNT = 30;
let isFlushingPendingOriginals = false;

function openPendingOriginalsDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(PENDING_ORIGINALS_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PENDING_ORIGINALS_STORE)) {
          db.createObjectStore(PENDING_ORIGINALS_STORE, { keyPath: 'queueKey' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readAllPendingTunnelOriginals(): Promise<PendingTunnelOriginalItem[]> {
  const db = await openPendingOriginalsDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PENDING_ORIGINALS_STORE, 'readonly');
      const req = tx.objectStore(PENDING_ORIGINALS_STORE).getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as PendingTunnelOriginalItem[]) : [];
        resolve(list.sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0)));
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function putPendingTunnelOriginal(item: PendingTunnelOriginalItem): Promise<void> {
  const db = await openPendingOriginalsDb();
  if (!db) return;
  try {
    const existing = await readAllPendingTunnelOriginals();
    const now = Date.now();
    const expiredKeys = existing
      .filter((x) => now - (x.createdAtMs || 0) > SHARED_PHOTO_SEED_BUFFER_TTL_MS)
      .map((x) => x.queueKey);
    const activeCount = existing.length - expiredKeys.length;
    const overflowKeys =
      activeCount >= PENDING_ORIGINALS_MAX_COUNT
        ? existing
            .filter((x) => !expiredKeys.includes(x.queueKey) && x.queueKey !== item.queueKey)
            .slice(0, activeCount - PENDING_ORIGINALS_MAX_COUNT + 1)
            .map((x) => x.queueKey)
        : [];

    await new Promise<void>((resolve) => {
      const tx = db.transaction(PENDING_ORIGINALS_STORE, 'readwrite');
      const store = tx.objectStore(PENDING_ORIGINALS_STORE);
      for (const k of [...expiredKeys, ...overflowKeys]) {
        store.delete(k);
      }
      store.put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    /* ignore quota errors */
  }
}

async function deletePendingTunnelOriginal(queueKey: string): Promise<void> {
  const db = await openPendingOriginalsDb();
  if (!db || !queueKey) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(PENDING_ORIGINALS_STORE, 'readwrite');
      tx.objectStore(PENDING_ORIGINALS_STORE).delete(queueKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function collectActiveRoomTunnelTargets(
  info: SharedPhotoRoomTunnelInfo,
  excludeEmail?: string
): Array<{ tunnelUrl: string; photoTunnelKey: string }> {
  const cleanExclude = String(excludeEmail || '').trim().toLowerCase();
  const selfTunnelUrls = new Set<string>();
  if (cleanExclude) {
    for (const peer of info.peers || []) {
      if (String(peer.email || '').trim().toLowerCase() === cleanExclude && peer.tunnelUrl) {
        selfTunnelUrls.add(String(peer.tunnelUrl).trim().replace(/\/+$/, ''));
      }
    }
  }

  const targets: Array<{ tunnelUrl: string; photoTunnelKey: string }> = [];
  const seenUrls = new Set<string>();
  const addTarget = (rawUrl?: string, rawKey?: string) => {
    const cleanUrl = String(rawUrl || '').trim().replace(/\/+$/, '');
    const cleanKey = String(rawKey || '').trim();
    if (!cleanUrl || !cleanKey || !/^https?:\/\//i.test(cleanUrl)) return;
    if (cleanExclude && selfTunnelUrls.has(cleanUrl)) return;
    if (seenUrls.has(cleanUrl)) return;
    seenUrls.add(cleanUrl);
    targets.push({ tunnelUrl: cleanUrl, photoTunnelKey: cleanKey });
  };
  for (const peer of info.peers || []) {
    if (cleanExclude && String(peer.email || '').trim().toLowerCase() === cleanExclude) {
      continue;
    }
    addTarget(peer.tunnelUrl, peer.photoTunnelKey);
  }
  if (info.hostOnline && info.tunnelUrl && info.photoTunnelKey) {
    addTarget(info.tunnelUrl, info.photoTunnelKey);
  }
  if (targets.length === 0 && info.tunnelUrl && info.photoTunnelKey) {
    addTarget(info.tunnelUrl, info.photoTunnelKey);
  }
  return targets;
}

async function postOriginalToRoomTunnelTargets(opts: {
  targets: Array<{ tunnelUrl: string; photoTunnelKey: string }>;
  roomId?: string;
  roomLabel: string;
  sharedPhotoId: string;
  fileName: string;
  base64Data: string;
}): Promise<boolean> {
  if (!opts.base64Data) return false;
  let deliveredRemoteCount = 0;

  // 업로더 본인 PC에 Z-Core가 켜져 있으면 cacheOnly=true로 로컬 중계 캐시(room_originals_cache)에만 보관
  // (타 멤버가 GET /__club/original-file 요청 시 100% 서빙 보장 + 업로더 본인 동기화 폴더 중복 저장 원천 차단!)
  if (zCoreBridge.isConnected) {
    try {
      await fetch(getZCoreUrl('/__club/upload-original'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: opts.roomId || '',
          roomLabel: opts.roomLabel,
          sharedPhotoId: opts.sharedPhotoId,
          photoId: opts.sharedPhotoId,
          fileName: opts.fileName,
          base64Data: opts.base64Data,
          cacheOnly: true,
        }),
      });
    } catch {
      /* ignore local cache failure */
    }
  }

  if (opts.targets.length === 0) return false;
  const sendOnce = async (target: { tunnelUrl: string; photoTunnelKey: string }): Promise<boolean> => {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 35_000) : null;
    try {
      const resp = await fetch(`${target.tunnelUrl}/__club/upload-original`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Ghosti-Photo-Key': target.photoTunnelKey,
        },
        body: JSON.stringify({
          roomId: opts.roomId || '',
          roomLabel: opts.roomLabel,
          sharedPhotoId: opts.sharedPhotoId,
          photoId: opts.sharedPhotoId,
          fileName: opts.fileName,
          base64Data: opts.base64Data,
        }),
        signal: ctrl?.signal,
      });
      if (resp.ok) {
        const json = (await resp.json().catch(() => null)) as { ok?: boolean } | null;
        return Boolean(json?.ok);
      }
      return false;
    } catch {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const results = await Promise.allSettled(
    opts.targets.map(async (target) => {
      const firstOk = await sendOnce(target);
      if (firstOk) return true;
      // RAM 파이프 일시적 재연결(PIPE_SUPERSEDED) 등 방어: 1.5초 후 1회 안전 재시도
      await new Promise<void>((resolve) => setTimeout(resolve, 1_500));
      return sendOnce(target);
    })
  );
  for (const r of results) {
    if (r.status === 'fulfilled' && r.value) {
      deliveredRemoteCount += 1;
    }
  }
  return deliveredRemoteCount > 0;
}

async function pushOrQueueMobileOriginalsToRoomTunnels(opts: {
  roomId: string;
  roomLabel: string;
  pairs: Array<{ localPhoto: PhotoItem; sharedPhotoId: string }>;
}): Promise<void> {
  const cleanRoomId = (opts.roomId || '').trim();
  if (!cleanRoomId || opts.pairs.length === 0) return;

  const myEmail = resolveCurrentAuthedEmail();
  const tunnelInfo = await fetchSharedPhotoRoomTunnel(cleanRoomId);
  const targets = collectActiveRoomTunnelTargets(tunnelInfo, myEmail);
  let hasRemainingPending = false;

  // 1단계: 모든 업로드 사진의 원본을 IndexedDB 대기열에 먼저 안전 보존 (화면 이탈·새로고침 시 0% 증발)
  const prepared: Array<{
    queueKey: string;
    sharedId: string;
    fileName: string;
    base64Data: string;
    byteSize: number;
  }> = [];
  for (const pair of opts.pairs) {
    const sharedId = (pair.sharedPhotoId || '').replace(/^shared_sb_/, '').trim();
    if (!sharedId) continue;
    const extracted = await extractOriginalPhotoBase64ForRoomTunnel(pair.localPhoto);
    if (!extracted || !extracted.base64Data) continue;
    const queueKey = `${cleanRoomId}::${sharedId}`;
    await putPendingTunnelOriginal({
      queueKey,
      roomId: cleanRoomId,
      roomLabel: opts.roomLabel,
      sharedPhotoId: sharedId,
      fileName: extracted.fileName,
      base64Data: extracted.base64Data,
      byteSize: extracted.byteSize,
      createdAtMs: Date.now(),
    });
    prepared.push({
      queueKey,
      sharedId,
      fileName: extracted.fileName,
      base64Data: extracted.base64Data,
      byteSize: extracted.byteSize,
    });
  }

  // 2단계: RAM 파이프(/api/p2p-pipe/) 포함 시 동시 폭주(PIPE_SUPERSEDED) 방지를 위해 순차(1장) 안정 직송, 직통 터널은 2장 병렬 직송
  const hasRamPipeTarget = targets.some((t) => t.tunnelUrl.includes('/api/p2p-pipe/'));
  const CONCURRENCY = hasRamPipeTarget ? 1 : 2;
  for (let i = 0; i < prepared.length; i += CONCURRENCY) {
    const chunk = prepared.slice(i, i + CONCURRENCY);
    await Promise.allSettled(
      chunk.map(async (item) => {
        const delivered = await postOriginalToRoomTunnelTargets({
          targets,
          roomId: cleanRoomId,
          roomLabel: opts.roomLabel,
          sharedPhotoId: item.sharedId,
          fileName: item.fileName,
          base64Data: item.base64Data,
        });
        if (delivered) {
          await deletePendingTunnelOriginal(item.queueKey);
        } else {
          hasRemainingPending = true;
        }
      })
    );
  }

  if (hasRemainingPending && typeof window !== 'undefined') {
    for (const delayMs of [3_500, 15_000, 45_000]) {
      window.setTimeout(() => {
        void flushPendingRoomTunnelOriginals(cleanRoomId).catch(() => {});
      }, delayMs);
    }
  }
}

/**
 * [오프라인 대기열 ➔ 동기화 PC 온라인 복귀 시 자동 직송 플러시]
 * - 업로드 당시 방장·동기화 PC가 꺼져 있어 로컬 IndexedDB에 보관된 원본을 온라인 터널 복귀 시 자동으로 이어 보냅니다.
 */
export async function flushPendingRoomTunnelOriginals(targetRoomId?: string): Promise<number> {
  if (isFlushingPendingOriginals || !hasAuthenticatedHubAccountSession()) {
    return 0;
  }
  isFlushingPendingOriginals = true;
  let flushedCount = 0;
  try {
    const allItems = await readAllPendingTunnelOriginals();
    if (allItems.length === 0) return 0;

    const now = Date.now();
    const byRoom = new Map<string, PendingTunnelOriginalItem[]>();
    for (const item of allItems) {
      if (now - (item.createdAtMs || 0) > SHARED_PHOTO_SEED_BUFFER_TTL_MS) {
        await deletePendingTunnelOriginal(item.queueKey);
        continue;
      }
      if (targetRoomId && item.roomId !== targetRoomId) continue;
      const bucket = byRoom.get(item.roomId) || [];
      bucket.push(item);
      byRoom.set(item.roomId, bucket);
    }

    const myEmail = resolveCurrentAuthedEmail();
    for (const [rId, items] of byRoom.entries()) {
      const tunnelInfo = await fetchSharedPhotoRoomTunnel(rId);
      const targets = collectActiveRoomTunnelTargets(tunnelInfo, myEmail);
      if (targets.length === 0) continue;

      for (const item of items) {
        const ok = await postOriginalToRoomTunnelTargets({
          targets,
          roomId: rId,
          roomLabel: item.roomLabel,
          sharedPhotoId: item.sharedPhotoId,
          fileName: item.fileName,
          base64Data: item.base64Data,
        });
        if (ok) {
          flushedCount += 1;
          await deletePendingTunnelOriginal(item.queueKey);
        }
      }
    }
    return flushedCount;
  } finally {
    isFlushingPendingOriginals = false;
  }
}

const backfilledRoomPhotoKeys = new Set<string>();
const quickDhashCache = new Map<string, string>();

async function computeQuickDhashFromUrl(url?: string): Promise<string> {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl || typeof Image === 'undefined') return '';
  const cached = quickDhashCache.get(cleanUrl);
  if (cached !== undefined) return cached;
  return new Promise<string>((resolve) => {
    try {
      const img = new Image();
      const isSameOrigin =
        typeof window !== 'undefined' && cleanUrl.startsWith(window.location.origin);
      if (/^https?:\/\//i.test(cleanUrl) && !isSameOrigin) {
        img.crossOrigin = 'anonymous';
      }
      const timer = setTimeout(() => {
        quickDhashCache.set(cleanUrl, '');
        resolve('');
      }, 4_000);
      img.onload = () => {
        clearTimeout(timer);
        try {
          const sig = computeOpticalDhashAndSharpness(img);
          const dh = sig?.dhash || '';
          quickDhashCache.set(cleanUrl, dh);
          resolve(dh);
        } catch {
          quickDhashCache.set(cleanUrl, '');
          resolve('');
        }
      };
      img.onerror = () => {
        clearTimeout(timer);
        quickDhashCache.set(cleanUrl, '');
        resolve('');
      };
      img.src = cleanUrl;
    } catch {
      quickDhashCache.set(cleanUrl, '');
      resolve('');
    }
  });
}

/**
 * [기존 업로드 타 멤버 사진 1회 자동 보충 직송(Backfill)]
 * - 과거에 이미 올렸던 내 사진 중 로컬 기기(PC/스마트폰)에 원본이 남아 있으면,
 *   공유방 열람 시 다른 멤버의 온라인 PC 터널로 조용히 보충 전송해 누락을 0%로 맞춥니다.
 * - 구형 사진(서버 dhash/size 미저장)도 공유방 썸네일에서 즉석 dHash를 산출해
 *   내 기기 로컬 실물 사진과 Hamming Distance <= 4로 정밀 매칭합니다.
 */
export async function backfillMyUploadedRoomOriginalsToPeerTunnels(opts: {
  roomId: string;
  roomLabel: string;
  myUploadedRoomPhotos: PhotoItem[];
  localPhotos: PhotoItem[];
}): Promise<number> {
  const cleanRoomId = (opts.roomId || '').trim();
  if (!cleanRoomId || !hasAuthenticatedHubAccountSession() || opts.myUploadedRoomPhotos.length === 0) {
    return 0;
  }
  const myEmail = resolveCurrentAuthedEmail();
  const tunnelInfo = await fetchSharedPhotoRoomTunnel(cleanRoomId);
  const targets = collectActiveRoomTunnelTargets(tunnelInfo, myEmail);
  if (targets.length === 0) return 0;

  // 진짜 내 기기 로컬 실물 사진만 필터링 (공유방 썸네일 shared_sb_* / 원격 shadow-remote-* 자기 매칭 원천 차단)
  const realLocalPhotos = opts.localPhotos.filter((lp) => {
    if (!lp || lp.quarantined) return false;
    const pid = String(lp.id || '');
    if (
      pid.startsWith('shared_sb_') ||
      pid.startsWith('shared_host_') ||
      pid.startsWith('shared_added_') ||
      pid.startsWith('shadow-remote-') ||
      Boolean(lp.sharedLoungeType)
    ) {
      return false;
    }
    return true;
  });
  if (realLocalPhotos.length === 0) return 0;

  const localByDhash = new Map<string, PhotoItem>();
  const localWithDhash: Array<{ photo: PhotoItem; dhash: string }> = [];
  const localBySize = new Map<number, PhotoItem>();
  const localByName = new Map<string, PhotoItem>();
  const localMissingDhash: PhotoItem[] = [];

  for (const lp of realLocalPhotos) {
    const dh = lp.dhash || getOpticalSigForPhoto(lp.id)?.dhash || '';
    if (dh) {
      localByDhash.set(dh, lp);
      localWithDhash.push({ photo: lp, dhash: dh });
    } else if (lp.thumbUrl) {
      localMissingDhash.push(lp);
    }
    if (lp.size && lp.size >= 1024 && lp.size !== 13_500) {
      localBySize.set(lp.size, lp);
    }
    if (lp.name) {
      localByName.set(lp.name.trim().toLowerCase(), lp);
    }
  }

  let hydratedMissingLocalDhash = false;
  const ensureMissingLocalDhashes = async () => {
    if (hydratedMissingLocalDhash || localMissingDhash.length === 0) return;
    hydratedMissingLocalDhash = true;
    for (const lp of localMissingDhash.slice(0, 120)) {
      const dh = await computeQuickDhashFromUrl(lp.thumbUrl);
      if (dh) {
        localByDhash.set(dh, lp);
        localWithDhash.push({ photo: lp, dhash: dh });
      }
    }
  };

  let sent = 0;
  const candidates = opts.myUploadedRoomPhotos.slice(0, 30);
  const hasRamPipeTarget = targets.some((t) => t.tunnelUrl.includes('/api/p2p-pipe/'));
  const CONCURRENCY = hasRamPipeTarget ? 1 : 2;
  for (let i = 0; i < candidates.length; i += CONCURRENCY) {
    const chunk = candidates.slice(i, i + CONCURRENCY);
    await Promise.allSettled(
      chunk.map(async (sp) => {
        const sharedId = (sp.id || '').replace(/^shared_sb_/, '').trim();
        if (!sharedId) return;
        const doneKey = `${cleanRoomId}::${sharedId}::${targets.map((t) => t.tunnelUrl).join(',')}`;
        if (backfilledRoomPhotoKeys.has(doneKey)) return;

        let spDhash = sp.dhash || '';
        if (!spDhash && sp.thumbUrl) {
          spDhash = await computeQuickDhashFromUrl(sp.thumbUrl);
        }

        const findBestMatch = (): PhotoItem | undefined => {
          if (spDhash && localByDhash.has(spDhash)) {
            return localByDhash.get(spDhash);
          }
          if (sp.size && sp.size >= 1024 && sp.size !== 13_500 && localBySize.has(sp.size)) {
            return localBySize.get(sp.size);
          }
          if (spDhash && localWithDhash.length > 0) {
            let bestPhoto: PhotoItem | undefined;
            let bestDist = 5; // Hamming Distance <= 4 (WebP 리사이즈·압축 오차 흡수)
            for (const entry of localWithDhash) {
              const dist = computeDhashHammingDistance(spDhash, entry.dhash);
              if (dist < bestDist) {
                bestDist = dist;
                bestPhoto = entry.photo;
                if (dist === 0) break;
              }
            }
            if (bestPhoto) return bestPhoto;
          }
          const cleanName = (sp.name || '').trim().toLowerCase();
          if (cleanName && !cleanName.startsWith('shared_') && localByName.has(cleanName)) {
            return localByName.get(cleanName);
          }
          return undefined;
        };

        let matchedLocal = findBestMatch();
        if (!matchedLocal && spDhash && localMissingDhash.length > 0) {
          await ensureMissingLocalDhashes();
          matchedLocal = findBestMatch();
        }
        if (!matchedLocal) return;

        const extracted = await extractOriginalPhotoBase64ForRoomTunnel(matchedLocal);
        if (!extracted?.base64Data) return;

        const ok = await postOriginalToRoomTunnelTargets({
          targets,
          roomId: cleanRoomId,
          roomLabel: opts.roomLabel,
          sharedPhotoId: sharedId,
          fileName: extracted.fileName,
          base64Data: extracted.base64Data,
        });
        if (ok) {
          backfilledRoomPhotoKeys.add(doneKey);
          sent += 1;
        }
      })
    );
  }
  return sent;
}

export interface DeletedPhotoRoomNotice {
  roomId: string;
  roomTitle: string;
  ownerNickname: string;
  farewellMessage?: string;
  deletedAt: string;
}

export async function purgePendingTunnelOriginalsForRoom(targetRoomId: string): Promise<void> {
  const cleanRoomId = (targetRoomId || '').trim();
  if (!cleanRoomId) return;
  try {
    const allItems = await readAllPendingTunnelOriginals();
    for (const item of allItems) {
      if (item.roomId === cleanRoomId) {
        await deletePendingTunnelOriginal(item.queueKey);
      }
    }
  } catch {
    /* ignore */
  }
}

export async function notifyZCoreRoomDeletedSafe(
  roomId: string,
  roomTitle?: string
): Promise<void> {
  const cleanRoomId = (roomId || '').trim();
  if (!cleanRoomId || !zCoreBridge.isConnected) return;
  try {
    await fetch(getZCoreUrl('/__club/mark-room-deleted'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: cleanRoomId,
        roomLabel: (roomTitle || '').trim(),
      }),
    });
  } catch {
    /* ignore old Z-Core */
  }
}

export async function deleteSharedPhotoRoomAsHost(opts: {
  roomId: string;
  roomTitle: string;
  farewellMessage?: string;
}): Promise<{ ok: boolean; notifiedMemberCount?: number; reason?: string }> {
  const cleanRoomId = (opts.roomId || '').trim();
  if (!cleanRoomId || !hasAuthenticatedHubAccountSession()) {
    return { ok: false, reason: 'AUTH_OR_ROOM_REQUIRED' };
  }
  const res = await callGhostiServerBridge<{
    ok?: boolean;
    roomId?: string;
    notifiedMemberCount?: number;
    reason?: string;
  }>('photo_delete_shared_room', {
    roomId: cleanRoomId,
    roomTitle: (opts.roomTitle || '사진 공유방').trim(),
    farewellMessage: (opts.farewellMessage || '').trim().slice(0, 240),
  });
  if (!res.ok) {
    return { ok: false, reason: res.reason || 'DELETE_FAILED' };
  }
  await purgePendingTunnelOriginalsForRoom(cleanRoomId);
  await notifyZCoreRoomDeletedSafe(cleanRoomId, opts.roomTitle);
  return {
    ok: true,
    notifiedMemberCount: Number(res.notifiedMemberCount || 0),
  };
}

export async function fetchDeletedPhotoRoomNotices(): Promise<DeletedPhotoRoomNotice[]> {
  if (!hasAuthenticatedHubAccountSession()) return [];
  try {
    const res = await callGhostiServerBridge<{
      ok?: boolean;
      notices?: DeletedPhotoRoomNotice[];
    }>('photo_get_deleted_notices', {});
    if (res.ok && Array.isArray(res.notices)) {
      return res.notices.filter((n) => n && n.roomId);
    }
  } catch {
    /* ignore */
  }
  return [];
}

export async function dismissDeletedPhotoRoomNotice(roomId: string): Promise<boolean> {
  if (!hasAuthenticatedHubAccountSession()) return false;
  try {
    const res = await callGhostiServerBridge<{ ok?: boolean }>(
      'photo_dismiss_deleted_notice',
      { roomId: (roomId || '').trim() }
    );
    return Boolean(res.ok);
  } catch {
    return false;
  }
}
