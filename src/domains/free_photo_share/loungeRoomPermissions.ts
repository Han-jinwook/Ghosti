import { useSaySeeStore } from '../../store/useSaySeeStore';
import type { FamilyRoomId, LoungeType } from '../../types/saysee';
import { hasAuthenticatedHubAccountSession } from '../../services/supabaseClient';
import {
  buildShareRoomInviteHttpsUrl,
  copyInviteTextReliably,
  resolveDefaultRoomTitle,
} from '../../services/shareInviteDeepLinkBridge';
import {
  ensureMyRoomAndInviteToken,
  getPrewarmedRoomInviteTokenSync,
  reseedRoomPhotosForInvite,
} from '../../services/sharedPhotoRoomSupabase';
import {
  loadGhostPassportBook,
  resolveAccountScopedNickname,
} from '../../services/ghostSecretaryEngine';
import { loadPassportFlowState } from '../../services/passportRegistrationFlow';
import { getEffectiveProAccessStatus } from '../../services/proFeatureGate';

export const HOST_HIDE_PERMISSION_STORAGE_KEY = 'ghosti_room_host_hide_perm_v1';
export const KICKED_ROOM_MEMBERS_STORAGE_KEY = 'ghosti_kicked_room_members_v1';

export function readHostRetainsHidePermission(roomId?: string | null): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const cleanRoomId = (roomId || '').trim();
    if (cleanRoomId) {
      const scoped = localStorage.getItem(`${HOST_HIDE_PERMISSION_STORAGE_KEY}::${cleanRoomId}`);
      if (scoped === 'true') return true;
      if (scoped === 'false') return false;
    }
    return localStorage.getItem(HOST_HIDE_PERMISSION_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function writeHostRetainsHidePermission(enabled: boolean, roomId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const val = enabled ? 'true' : 'false';
    const cleanRoomId = (roomId || '').trim();
    if (cleanRoomId) {
      localStorage.setItem(`${HOST_HIDE_PERMISSION_STORAGE_KEY}::${cleanRoomId}`, val);
    }
    localStorage.setItem(HOST_HIDE_PERMISSION_STORAGE_KEY, val);
  } catch {
    /* ignore */
  }
}

export function resolveCurrentUserIdentityTokens(email?: string | null): string[] {
  const flow = loadPassportFlowState();
  const passportBook = loadGhostPassportBook();
  const cleanEmail = (email || '').trim().toLowerCase();
  const emailPrefix = cleanEmail.includes('@') ? cleanEmail.split('@')[0] : cleanEmail;
  const nick = resolveAccountScopedNickname(cleanEmail, '');
  const extraStoredNames: string[] = [];
  if (typeof window !== 'undefined') {
    try {
      const hubNick = (localStorage.getItem('ghosti_hub_user_nickname') || '').trim();
      const userNick = (localStorage.getItem('userNickname') || '').trim();
      if (hubNick) extraStoredNames.push(hubNick);
      if (userNick) extraStoredNames.push(userNick);
      const cachedRaw = localStorage.getItem('merlin_cached_user');
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw) as { nickname?: string; name?: string } | null;
        if (parsed?.nickname?.trim()) extraStoredNames.push(parsed.nickname.trim());
        if (parsed?.name?.trim()) extraStoredNames.push(parsed.name.trim());
      }
    } catch {
      /* ignore */
    }
  }
  return Array.from(
    new Set(
      [
        flow.userRealName,
        ...(flow.userAliases || []),
        passportBook.self?.realName,
        passportBook.self?.nickname,
        nick,
        ...extraStoredNames,
        cleanEmail,
        emailPrefix,
        '나',
        '방장',
      ]
        .map((s) => String(s || '').trim())
        .filter(Boolean)
    )
  );
}

export function evaluateSharedPhotoDeletePermission(opts: {
  photoId: string;
  uploaderLabel?: string;
  mtimeMs?: number;
  isJoinedOtherRoom: boolean;
  hostRetainsHidePermission?: boolean;
  currentIdentityTokens: string[];
}): { allowed: boolean; mode: 'host_hide' | 'owner_24h' | 'none' } {
  const hostPerm = opts.hostRetainsHidePermission ?? readHostRetainsHidePermission();
  const rawUploader = String(opts.uploaderLabel || '').trim();
  const cleanUploader = rawUploader.replace(/^[^\w가-힣]+/u, '').trim();
  const isLocalAdded = String(opts.photoId || '').startsWith('shared_added_');
  const isMyUpload =
    isLocalAdded ||
    !cleanUploader ||
    opts.currentIdentityTokens.some(
      (tok) =>
        tok &&
        (cleanUploader.toLowerCase() === tok.toLowerCase() ||
          cleanUploader.toLowerCase().includes(tok.toLowerCase()))
    );
  const ageMs =
    typeof opts.mtimeMs === 'number' && opts.mtimeMs > 0 ? Date.now() - opts.mtimeMs : 0;
  const within24h = ageMs <= 24 * 60 * 60 * 1000;

  if (isMyUpload && (within24h || (!opts.isJoinedOtherRoom && hostPerm))) {
    return { allowed: true, mode: 'owner_24h' };
  }
  if (!opts.isJoinedOtherRoom && hostPerm) {
    return { allowed: true, mode: 'host_hide' };
  }
  return { allowed: false, mode: 'none' };
}

export async function copyAuthenticatedRoomInviteFlow(opts: {
  loungeType: LoungeType;
  familyRoom: FamilyRoomId;
  defaultHostLabel: string;
  roomTitle?: string;
  promptLabel: string;
  formatCopyText?: (inviteUrl: string) => string;
}): Promise<boolean> {
  if (!hasAuthenticatedHubAccountSession()) {
    useSaySeeStore
      .getState()
      .showToast('공유방 초대 링크를 발급하려면 먼저 이메일로 로그인해 주세요.');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('openLoginModal'));
    }
    return false;
  }
  const st = useSaySeeStore.getState();
  const authedEmail =
    st.merlinAuth.email ||
    (typeof window !== 'undefined' ? localStorage.getItem('ghosti_hub_user_email') || '' : '');
  const hostNick = resolveAccountScopedNickname(authedEmail, opts.defaultHostLabel);
  const resolvedTitle =
    opts.roomTitle || resolveDefaultRoomTitle(opts.loungeType, opts.familyRoom);

  const activeJoined = st.activeJoinedRoomMeta;
  if (
    activeJoined &&
    activeJoined.inviteToken &&
    activeJoined.loungeType === opts.loungeType &&
    (opts.loungeType !== 'family' || activeJoined.familyRoom === opts.familyRoom)
  ) {
    const joinedUrl = buildShareRoomInviteHttpsUrl({
      loungeType: activeJoined.loungeType,
      familyRoom: activeJoined.familyRoom,
      inviteToken: activeJoined.inviteToken,
      hostName: activeJoined.masterNickname || hostNick,
      roomTitle: activeJoined.roomTitle || resolvedTitle,
    });
    const textToCopy = opts.formatCopyText ? opts.formatCopyText(joinedUrl) : joinedUrl;
    const copied = await copyInviteTextReliably(textToCopy);
    if (!copied && typeof window !== 'undefined') {
      window.prompt(opts.promptLabel, joinedUrl);
    }
    if (activeJoined.roomId) {
      void reseedRoomPhotosForInvite({
        roomId: activeJoined.roomId,
        loungeType: activeJoined.loungeType,
        familyRoom: activeJoined.familyRoom,
        uploaderNickname: hostNick,
      });
    }
    return true;
  }

  const prewarmed = getPrewarmedRoomInviteTokenSync(opts.loungeType, opts.familyRoom);
  if (prewarmed?.inviteToken) {
    const verifiedHostNick = prewarmed.masterNickname || hostNick;
    const instantUrl = buildShareRoomInviteHttpsUrl({
      loungeType: opts.loungeType,
      familyRoom: opts.familyRoom,
      inviteToken: prewarmed.inviteToken,
      hostName: verifiedHostNick,
      roomTitle: resolvedTitle,
    });
    const textToCopy = opts.formatCopyText ? opts.formatCopyText(instantUrl) : instantUrl;
    const copied = await copyInviteTextReliably(textToCopy);
    if (!copied && typeof window !== 'undefined') {
      window.prompt(opts.promptLabel, instantUrl);
    }
    if (prewarmed.roomId) {
      void reseedRoomPhotosForInvite({
        roomId: prewarmed.roomId,
        loungeType: opts.loungeType,
        familyRoom: opts.familyRoom,
        uploaderNickname: verifiedHostNick,
      });
    }
    void ensureMyRoomAndInviteToken({
      loungeType: opts.loungeType,
      familyRoom: opts.familyRoom,
      roomTitle: resolvedTitle,
      masterNickname: hostNick,
    });
    return true;
  }

  void copyInviteTextReliably(' ');

  const ensured = await ensureMyRoomAndInviteToken({
    loungeType: opts.loungeType,
    familyRoom: opts.familyRoom,
    roomTitle: resolvedTitle,
    masterNickname: hostNick,
  });
  if (!ensured.ok || !ensured.inviteToken) {
    useSaySeeStore
      .getState()
      .showToast('초대 링크 발급 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    return false;
  }
  const verifiedHostNick = ensured.masterNickname || hostNick;
  if (ensured.roomId) {
    void reseedRoomPhotosForInvite({
      roomId: ensured.roomId,
      loungeType: opts.loungeType,
      familyRoom: opts.familyRoom,
      uploaderNickname: verifiedHostNick,
    });
  }
  const inviteUrl = buildShareRoomInviteHttpsUrl({
    loungeType: opts.loungeType,
    familyRoom: opts.familyRoom,
    inviteToken: ensured.inviteToken,
    hostName: verifiedHostNick,
    roomTitle: resolvedTitle,
  });
  const textToCopy = opts.formatCopyText ? opts.formatCopyText(inviteUrl) : inviteUrl;
  const copied = await copyInviteTextReliably(textToCopy);
  if (!copied && typeof window !== 'undefined') {
    window.prompt(opts.promptLabel, inviteUrl);
  }
  return true;
}

/**
 * [4귀신 SSOT v5.3] 사진 공유방 Pro 권한 단일 판별 (1귀신 proFeatureGate SSOT 연동)
 * - 유료 귀신 Pro / 오프라인 Ed25519 인증키 / VIP 베타(12/14~12/31) 통합 판별
 */
export function hasPhotoShareProAccess(): boolean {
  return getEffectiveProAccessStatus().isPro;
}

/**
 * [4귀신 SSOT v5.3] 공유방 사진이 '본인 직접 업로드' 또는 '이미 내 로컬 기기에 원본 파일 보유' 상태인지 판별
 * - 본인이 올린 사진·이미 로컬에 보유한 원본은 Pro 게이팅 없이 무료로 보기/저장 허용
 * - 타 멤버가 올린 고화질 원본을 내 폴더/폰으로 새로 저장·동기화할 때만 귀신 Pro 적용
 */
export function isMyOwnOrLocalOriginalSharedPhoto(opts: {
  photo: {
    id?: string;
    fullPath?: string;
    sharedUploaderEmail?: string;
    uploaderLabel?: string;
  };
  myEmail?: string | null;
  resolvedLocalPath?: string;
}): boolean {
  const { photo, myEmail, resolvedLocalPath } = opts;
  if ((resolvedLocalPath && resolvedLocalPath.trim()) || (photo.fullPath && photo.fullPath.trim())) {
    return true;
  }
  if (String(photo.id || '').startsWith('shared_added_')) {
    return true;
  }
  const cleanMyEmail = String(myEmail || '').trim().toLowerCase();
  const cleanUploaderEmail = String(photo.sharedUploaderEmail || '').trim().toLowerCase();
  if (cleanMyEmail && cleanUploaderEmail && cleanMyEmail === cleanUploaderEmail) {
    return true;
  }
  const rawUploader = String(photo.uploaderLabel || '').trim();
  const cleanUploader = rawUploader.replace(/^[^\w가-힣]+/u, '').trim();
  if (cleanUploader && cleanMyEmail) {
    const myTokens = resolveCurrentUserIdentityTokens(cleanMyEmail).filter(
      (t) => t !== '방장' && t !== '나'
    );
    if (myTokens.some((tok) => tok.toLowerCase() === cleanUploader.toLowerCase())) {
      return true;
    }
  }
  return false;
}

/**
 * [4귀신 SSOT v5.3] 사진 공유방 Pro 전용 기능(고화질 원본 저장 · 원본 자동 동기화) 게이팅
 * - 모바일 스토어 앱(isStoreAppMode)에서는 가격·결제·외부 Pro 유도 문구 0글자(Anti-Steering) 엄수
 * - 해지 후에도 기저장 원본은 100% 로컬 보존
 */
export function requestPhotoShareProOrPrompt(featureLabel: string): boolean {
  if (hasPhotoShareProAccess()) return true;
  const st = useSaySeeStore.getState();
  if (st.isStoreAppMode) {
    st.showToast(
      `${featureLabel} 기능은 계정 권한 활성화 후 이용할 수 있습니다. 지금 바로 무료 [💬 카톡·썸네일 전달]로 공유하실 수 있어요.`
    );
    return false;
  }
  st.showToast(
    `[👑 귀신 Pro 전용] ${featureLabel}은(는) 귀신 Pro에서 이용하실 수 있습니다. (해지 후에도 이미 저장한 원본은 100% 보존)`
  );
  st.setShowProModal(true);
  return false;
}

/**
 * [4귀신 SSOT v5.3] 사진 공유방 방장/원본 기기 오프라인 시 영상 정직 안내 문구 단일 SSOT
 * - 즉시 재생 기만 문구 엄금 · 모바일 스토어 앱(isStoreAppMode)에서는 Pro 언급 0글자(Anti-Steering) 준수
 */
export function getSharedVideoOfflineNotice(isStoreAppMode?: boolean): string {
  const syncLabel = isStoreAppMode ? '[원본 동기화]' : '[Pro 원본 동기화]';
  return `원본 기기(PC)가 꺼져 있어 지금은 영상을 재생할 수 없어요. 원본 기기가 켜지면 바로 재생되며, 평소 ${syncLabel}를 켜두면 새 영상이 올라올 때 내 기기에 미리 저장해 두어 언제든 볼 수 있어요.`;
}

export function isVideoFileName(name?: string | null): boolean {
  return /\.(mp4|mov|m4v|webm|avi|mkv|wmv|3gp)$/i.test(String(name || '').trim());
}

/**
 * [4귀신 SSOT] 공유방 원본 자동 동기화 localStorage 키 단일화
 * - LoungeFeedContextBanner.tsx ⇄ PhotoDetailModal.tsx 양쪽 스위치가 100% 동일 키를 공유합니다.
 */
export function getRoomOriginalSyncStorageKey(opts: {
  activeLoungeType: LoungeType;
  activeFamilyRoom?: FamilyRoomId | string | null;
  activeJoinedRoomId?: string | null;
  activeSharedRoomId?: string | null;
}): { primaryKey: string; legacyKey: string } {
  const familyKey = (opts.activeFamilyRoom || '우리집') as FamilyRoomId;
  const stableSuffix =
    String(opts.activeJoinedRoomId || '').trim() ||
    String(opts.activeSharedRoomId || '').trim() ||
    getPrewarmedRoomInviteTokenSync(opts.activeLoungeType, familyKey)?.roomId ||
    (opts.activeLoungeType === 'family' ? familyKey : 'main');
  return {
    primaryKey: `ghosti_room_original_sync_v1::${opts.activeLoungeType}::${stableSuffix}`,
    legacyKey: `ghosti_room_original_sync_v1::${opts.activeLoungeType}::${
      opts.activeLoungeType === 'family' ? familyKey : 'main'
    }`,
  };
}

export function readRoomOriginalSyncEnabled(opts: {
  activeLoungeType: LoungeType;
  activeFamilyRoom?: FamilyRoomId | string | null;
  activeJoinedRoomId?: string | null;
  activeSharedRoomId?: string | null;
}): boolean {
  if (typeof window === 'undefined') return false;
  const { primaryKey, legacyKey } = getRoomOriginalSyncStorageKey(opts);
  for (const k of [primaryKey, legacyKey]) {
    try {
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      if (raw === 'true') return true;
      const parsed = JSON.parse(raw) as { enabled?: boolean } | null;
      if (parsed && typeof parsed.enabled === 'boolean') return parsed.enabled;
    } catch {
      /* ignore */
    }
  }
  return false;
}

export const SHARED_ROOM_MIN_FREE_BYTES = 3 * 1024 * 1024 * 1024; // 3GB 마지노선 (Windows OS 안정성 기준)
export const BROWSER_STORAGE_ESTIMATE_MIN_QUOTA_BYTES = 8 * 1024 * 1024 * 1024; // 샌드박스 오탐 방지 최소 쿼터 기준(8GB)

export function isMobileShareCapableDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true;
  if (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1) return true;
  return false;
}

export function supportsNativeFileShare(): boolean {
  if (typeof navigator === 'undefined') return false;
  // Windows 10/11 Chrome·Edge에서도 navigator.canShare({ files })가 true를 반환해 Nearby Share 트레이가 열리는 함정 방지
  if (!isMobileShareCapableDevice()) return false;
  const navAny = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean;
    share?: (data?: ShareData) => Promise<void>;
  };
  if (!navAny?.share || !navAny?.canShare) return false;
  try {
    const dummy = new File([new Uint8Array([1])], 't.jpg', { type: 'image/jpeg' });
    return Boolean(navAny.canShare({ files: [dummy] }));
  } catch {
    return false;
  }
}

/**
 * [4귀신 SSOT v5.3] 썸네일 낱장 카톡 전달 무료 유틸
 * - 모바일(Web Share API 파일 공유 지원): 경량 JPG 변환 후 네이티브 공유 시트(카톡 등) 직결
 * - PC 웹 브라우저: 720~800px 이미지를 PC 클립보드(image/png)에 즉시 복사하여 카톡 Ctrl+V 바로 전송
 *   (클립보드 이미지 API 미지원 환경에서만 조용히 경량 JPG 폴백)
 */
export async function shareOrDownloadThumbnailAsJpg(
  srcUrl: string,
  originalName: string
): Promise<{
  ok: boolean;
  mode: 'share' | 'clipboard' | 'download' | 'cancelled' | 'error';
  message: string;
}> {
  const cleanSrc = String(srcUrl || '').trim();
  if (!cleanSrc || typeof document === 'undefined' || typeof Image === 'undefined') {
    return { ok: false, mode: 'error', message: '전달할 썸네일 이미지를 불러올 수 없습니다.' };
  }
  const baseName =
    String(originalName || 'ghosti_photo')
      .replace(/\.[a-z0-9]{2,5}$/i, '')
      .replace(/[\\/:*?"<>|]/g, '_')
      .slice(0, 60) || 'ghosti_photo';
  const jpgFileName = `${baseName}_share.jpg`;

  const rendered = await new Promise<{ jpgBlob: Blob | null; pngBlob: Blob | null }>((resolve) => {
    const img = new Image();
    if (!cleanSrc.startsWith('data:') && !cleanSrc.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width || 760;
        const h = img.naturalHeight || img.height || 760;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ jpgBlob: null, pngBlob: null });
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          (jpgB) => {
            canvas.toBlob(
              (pngB) => resolve({ jpgBlob: jpgB, pngBlob: pngB }),
              'image/png'
            );
          },
          'image/jpeg',
          0.86
        );
      } catch {
        resolve({ jpgBlob: null, pngBlob: null });
      }
    };
    img.onerror = () => resolve({ jpgBlob: null, pngBlob: null });
    img.src = cleanSrc;
  });

  const blob = rendered.jpgBlob;
  if (!blob || blob.size === 0) {
    return { ok: false, mode: 'error', message: '썸네일 이미지 변환 중 오류가 발생했습니다.' };
  }

  if (isMobileShareCapableDevice()) {
    try {
      const jpgFile = new File([blob], jpgFileName, { type: 'image/jpeg' });
      const navAny = navigator as Navigator & {
        canShare?: (data?: ShareData) => boolean;
        share?: (data?: ShareData) => Promise<void>;
      };
      if (navAny?.share && navAny?.canShare && navAny.canShare({ files: [jpgFile] })) {
        await navAny.share({
          files: [jpgFile],
          title: baseName,
        });
        return {
          ok: true,
          mode: 'share',
          message: `'${jpgFileName}' 경량 JPG 썸네일 공유 창을 열었습니다. (무료 낱장 전달)`,
        };
      }
    } catch (err) {
      const errName = (err as { name?: string } | null)?.name || '';
      if (errName === 'AbortError') {
        return { ok: true, mode: 'cancelled', message: '사진 공유를 취소했습니다.' };
      }
    }
  }

  // PC 웹 브라우저: 클립보드 이미지 복사(Ctrl+V로 PC 카톡 즉시 전송) 최우선
  try {
    if (
      rendered.pngBlob &&
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === 'function' &&
      typeof ClipboardItem !== 'undefined'
    ) {
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': rendered.pngBlob }),
      ]);
      return {
        ok: true,
        mode: 'clipboard',
        message:
          '📋 클립보드에 복사되었습니다! PC 카카오톡 대화창에서 Ctrl+V로 바로 전송하세요.',
      };
    }
  } catch {
    /* 클립보드 이미지 API 미지원·권한 거부 시 아래 경량 JPG 폴백 */
  }

  try {
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = jpgFileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(objUrl), 4000);
    return {
      ok: true,
      mode: 'download',
      message: `'${jpgFileName}' 경량 JPG(${Math.max(1, Math.round(blob.size / 1024))}KB)를 준비했습니다. 카톡·메신저에 바로 첨부해 보세요!`,
    };
  } catch {
    return { ok: false, mode: 'error', message: '경량 JPG 준비에 실패했습니다.' };
  }
}
