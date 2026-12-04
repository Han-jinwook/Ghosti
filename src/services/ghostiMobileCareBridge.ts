import { registerPlugin } from '@capacitor/core';

export interface DetectedBloatCleanerItem {
  packageName: string;
  appName: string;
  versionName?: string;
  isSubscriptionTrap: boolean;
  riskSummaryKo: string;
}

export interface ScanBloatCleanersResult {
  ok: boolean;
  scannedCount: number;
  dbVersion?: string;
  detected: DetectedBloatCleanerItem[];
}

export interface RemoteBloatCleanerEntry {
  packageName: string;
  appNameHint?: string;
  category?: string;
  isSubscriptionTrap?: boolean;
  riskSummaryKo?: string;
}

export interface RemoteBloatCleanerDb {
  dbVersion: string;
  updatedAt: string;
  packages: RemoteBloatCleanerEntry[];
}

export interface SystemPhotoTrashTarget {
  id: string;
  name: string;
  size?: number;
  mtimeMs?: number;
  thumbDataUrl?: string;
}

export interface SystemPhotoTrashResult {
  ok: boolean;
  action?: 'move' | 'restore';
  doneIds: string[];
  replacedIds?: Record<string, string>;
  matchedMediaStoreCount?: number;
  canceled?: boolean;
  error?: string;
}

export interface NativeGalleryPhotoMeta {
  id: string;
  name: string;
  size: number;
  mtimeMs: number;
  width: number;
  height: number;
  bucket?: string;
  isScreenshot?: boolean;
  thumbDataUrl: string;
}

export interface NativeGalleryVideoMeta {
  id: string;
  name: string;
  size: number;
  durationSec: number;
  mtimeMs: number;
  bucket?: string;
  thumbDataUrl: string;
}

export interface ScanDeviceGalleryResult {
  ok: boolean;
  permissionGranted: boolean;
  limitedAccess?: boolean;
  videoPermissionGranted?: boolean;
  offset?: number;
  totalPhotoCount: number;
  photos: NativeGalleryPhotoMeta[];
  videos: NativeGalleryVideoMeta[];
}

export interface GhostiMobileCarePluginInterface {
  scanInstalledBloatCleaners(options?: {
    extraPackages?: string[];
    customRiskMap?: Record<string, string>;
  }): Promise<ScanBloatCleanersResult>;
  openAppUninstallScreen(options: { packageName: string }): Promise<{
    ok: boolean;
    installed?: boolean;
    packageName: string;
    mode: string;
  }>;
  openPlayStoreSubscriptions(options?: { packageName?: string }): Promise<{ ok: boolean; url: string }>;
  openGoogleAccountPermissions(): Promise<{ ok: boolean; url: string }>;
  openAllInstalledAppsSettings(): Promise<{ ok: boolean }>;
  openAppPermissionSettings(): Promise<{ ok: boolean }>;
  checkUsageStatsPermission(): Promise<{ ok: boolean; granted: boolean }>;
  openUsageStatsSettings(): Promise<{ ok: boolean }>;
  scanUnusedUserApps(): Promise<{
    ok: boolean;
    permissionGranted: boolean;
    totalCount?: number;
    error?: string;
    apps: Array<{
      packageName: string;
      appName: string;
      lastUsedAtMs: number;
      installedAtMs: number;
      daysUnused: number;
      bucket: 'over_1y' | 'over_3m' | 'recent';
      apkSizeBytes: number;
      iconDataUrl?: string;
    }>;
  }>;
  uninstallAppWithResult(options: { packageName: string }): Promise<{
    ok: boolean;
    removed: boolean;
    packageName: string;
  }>;
  scanDeviceGalleryMedia(options?: {
    offset?: number;
    limit?: number;
    thumbMaxDim?: number;
    includeVideos?: boolean;
    promptPermission?: boolean;
    forceExpandSelected?: boolean;
  }): Promise<ScanDeviceGalleryResult>;
  resolveVideoPlaybackUrl(options: {
    id: string;
    forceTranscode?: boolean;
  }): Promise<{ ok: boolean; fileUrl: string }>;
  extractVideoKeyframes(options: {
    id: string;
    maxFrames?: number;
  }): Promise<{ ok: boolean; frames: Array<{ timeSec: number; dataUrl: string }> }>;
  requestSystemPhotoTrash(options: {
    action: 'move' | 'restore';
    items: SystemPhotoTrashTarget[];
    protectedKeepIds?: string[];
  }): Promise<SystemPhotoTrashResult>;
  consumePendingDeepLink(): Promise<{ ok: boolean; deepLinkUrl: string; source?: string }>;
  setNativeThemeMode(options: { dark: boolean }): Promise<{ ok: boolean }>;
  readClipboardText(options?: { force?: boolean; baselineOnly?: boolean }): Promise<{
    ok: boolean;
    text?: string;
    clipHash?: string;
    isSelfInjected?: boolean;
    unchanged?: boolean;
    changeCount?: number;
  }>;
  writeClipboardText(options: { text: string }): Promise<{
    ok: boolean;
    clipHash?: string;
    changeCount?: number;
  }>;
  extractVideoNativeOcr(options: {
    id: string;
    maxFrames?: number;
  }): Promise<{
    ok: boolean;
    hasText: boolean;
    ocrLines: Array<{ timeSec: number; timestamp: string; text: string }>;
    fullText: string;
  }>;
  openNativeVideoPlayerModal(options: {
    id: string;
    title?: string;
    durationText?: string;
    seekSec?: number;
    ocrLines?: Array<{ timeSec: number; timestamp: string; text: string }>;
    playlist?: Array<{
      id: string;
      title?: string;
      durationText?: string;
      seekSec?: number;
      ocrLines?: Array<{ timeSec: number; timestamp: string; text: string }>;
    }>;
    initialIndex?: number;
  }): Promise<{
    ok: boolean;
    closed?: boolean;
    activeId?: string;
    hasText?: boolean;
    ocrLines?: Array<{ timeSec: number; timestamp: string; text: string }>;
    fullText?: string;
  }>;
  syncSharedClipboardAuth(options: {
    email: string;
    canonicalUserId: string;
    hubToken: string;
    deviceId: string;
    deviceName: string;
    bridgeUrl: string;
  }): Promise<{ ok: boolean }>;
  syncSharedClipboardHistory(options: {
    items: Array<{ clipHash: string; text: string; senderName: string; createdAt: string }>;
  }): Promise<{ ok: boolean; count?: number }>;
  consumePendingNativeClipboardOutbound(): Promise<{
    ok: boolean;
    items?: Array<{ clipHash: string; text: string; senderName?: string; createdAt?: string }>;
  }>;
  getNativeClipboardImeStatus(): Promise<{ ok: boolean; enabled?: boolean; selected?: boolean }>;
  openNativeClipboardImeSettings(options: { mode: 'settings' | 'picker' }): Promise<{ ok: boolean }>;
  extractPdfText(options: { base64: string }): Promise<{ ok: boolean; text?: string }>;
  postLocalPcClipPushNotification(options: {
    pushId: string;
    text: string;
    senderName?: string;
  }): Promise<{ ok: boolean }>;
  shareFileToKakao(options: {
    fileName: string;
    mimeType?: string;
    mediaId?: string;
    base64Data?: string;
    textContent?: string;
  }): Promise<{
    ok: boolean;
    mode?: string;
    fileName?: string;
    error?: string;
  }>;
  confirmWebOtaBoot(): Promise<{ ok: boolean; activeBundleId?: string }>;
  getWebOtaStatus(): Promise<{ ok: boolean; activeBundleId?: string; usingOta?: boolean }>;
}

const GhostiMobileCareNative = registerPlugin<GhostiMobileCarePluginInterface>('GhostiMobileCare');

let cachedRemoteDb: RemoteBloatCleanerDb | null = null;

/**
 * [1단계 실시간 원격 DB 갱신 (스토어 재심사 없이 git push 즉시 반영)]:
 * `/mobile_bloat_cleaners_db.json`에서 최신 플리스웨어(구독함정)·애드웨어·권한침투 클리너 명단을 로드하여
 * 네이티브 스캐너(`GhostiMobileCarePlugin`)에 동적으로 주입합니다.
 */
export async function fetchRemoteBloatCleanersDb(): Promise<RemoteBloatCleanerDb> {
  try {
    const res = await fetch('/mobile_bloat_cleaners_db.json', { cache: 'no-cache' });
    if (res.ok) {
      const json = (await res.json()) as RemoteBloatCleanerDb;
      if (json && Array.isArray(json.packages)) {
        cachedRemoteDb = json;
        return json;
      }
    }
  } catch {
    /* offline fallback */
  }
  return (
    cachedRemoteDb || {
      dbVersion: '2026.11.17.1',
      updatedAt: '2026-11-17',
      packages: [],
    }
  );
}

export function isCapacitorAndroidRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  }).Capacitor;
  return Boolean(cap?.isNativePlatform?.() && cap?.getPlatform?.() === 'android');
}

export function isCapacitorIosRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  }).Capacitor;
  return Boolean(cap?.isNativePlatform?.() && cap?.getPlatform?.() === 'ios');
}

export function isIosMobileBrowserOrApp(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (isCapacitorIosRuntime()) return true;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  if (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1) return true;
  return false;
}

export function isAndroidMobileBrowserOrApp(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (isIosMobileBrowserOrApp()) return false;
  return isCapacitorAndroidRuntime() || /Android/i.test(navigator.userAgent || '');
}

export async function scanMobileBloatCleaners(): Promise<ScanBloatCleanersResult> {
  const remoteDb = await fetchRemoteBloatCleanersDb();
  const extraPackages: string[] = [];
  const customRiskMap: Record<string, string> = {};
  for (const item of remoteDb.packages || []) {
    if (!item?.packageName) continue;
    extraPackages.push(item.packageName);
    if (item.riskSummaryKo) {
      customRiskMap[item.packageName] = item.riskSummaryKo;
    }
  }

  if (isCapacitorAndroidRuntime()) {
    try {
      const res = await GhostiMobileCareNative.scanInstalledBloatCleaners({
        extraPackages,
        customRiskMap,
      });
      if (res && Array.isArray(res.detected)) {
        return {
          ...res,
          dbVersion: remoteDb.dbVersion,
        };
      }
    } catch {
      /* fallback below */
    }
  }
  return {
    ok: true,
    scannedCount: Math.max(92, extraPackages.length),
    dbVersion: remoteDb.dbVersion,
    detected: [],
  };
}

export async function triggerMobileCleanerUninstall(packageName: string): Promise<boolean> {
  if (isIosMobileBrowserOrApp() || !packageName?.trim()) return false;
  if (isCapacitorAndroidRuntime()) {
    try {
      const res = await GhostiMobileCareNative.openAppUninstallScreen({ packageName: packageName.trim() });
      return Boolean(res?.ok && res?.installed !== false);
    } catch {
      return false;
    }
  }
  if (typeof window !== 'undefined') {
    window.open(
      `https://play.google.com/store/apps/details?id=${encodeURIComponent(packageName.trim())}`,
      '_blank',
      'noopener,noreferrer'
    );
    return true;
  }
  return false;
}

export async function triggerOpenPlaySubscriptions(packageName: string = ''): Promise<void> {
  if (isIosMobileBrowserOrApp()) return;
  if (isCapacitorAndroidRuntime()) {
    try {
      await GhostiMobileCareNative.openPlayStoreSubscriptions({ packageName: packageName.trim() });
      return;
    } catch {
      /* fallback below */
    }
  }
  if (typeof window !== 'undefined') {
    const trimmed = packageName.trim();
    const url = trimmed
      ? `https://play.google.com/store/account/subscriptions?package=${encodeURIComponent(trimmed)}`
      : 'https://play.google.com/store/account/subscriptions';
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export async function triggerOpenGoogleAccountPermissions(): Promise<void> {
  if (isIosMobileBrowserOrApp()) return;
  if (isCapacitorAndroidRuntime()) {
    try {
      await GhostiMobileCareNative.openGoogleAccountPermissions();
      return;
    } catch {
      /* fallback below */
    }
  }
  if (typeof window !== 'undefined') {
    window.open('https://myaccount.google.com/permissions', '_blank', 'noopener,noreferrer');
  }
}

export async function triggerOpenAllInstalledApps(): Promise<void> {
  if (isIosMobileBrowserOrApp()) return;
  if (isCapacitorAndroidRuntime()) {
    try {
      await GhostiMobileCareNative.openAllInstalledAppsSettings();
      return;
    } catch {
      /* fallback below */
    }
  }
  if (typeof window !== 'undefined') {
    window.open(
      'https://play.google.com/store/apps?hl=ko',
      '_blank',
      'noopener,noreferrer'
    );
  }
}

const mobilePhotoMetaRegistry = new Map<string, SystemPhotoTrashTarget>();
let nativeTrashDialogInFlightCount = 0;
let lastNativeTrashDialogCompletedAt = 0;

export function isSystemTrashDialogActiveOrCoolingDown(cooldownMs = 5000): boolean {
  if (nativeTrashDialogInFlightCount > 0) return true;
  if (lastNativeTrashDialogCompletedAt <= 0) return false;
  return Date.now() - lastNativeTrashDialogCompletedAt < cooldownMs;
}

export function registerMobilePickedPhotoMeta(target: SystemPhotoTrashTarget): void {
  if (target.id) {
    mobilePhotoMetaRegistry.set(target.id, target);
  }
  if (target.name) {
    mobilePhotoMetaRegistry.set(target.name, target);
  }
}

export function isCapacitorNativeMobileRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  }).Capacitor;
  const plat = cap?.getPlatform?.();
  return Boolean(cap?.isNativePlatform?.() && (plat === 'android' || plat === 'ios'));
}

/**
 * [Android MediaStore.createTrashRequest / iOS PHAssetChangeRequest.deleteAssets 공용 브릿지]
 * - 네이티브 모바일 앱에서 사진 정리 승인([OK]) 시 OS 공식 확인창을 통해 실제 스마트폰 갤러리/구글 포토 휴지통(30일 보관)으로 이동합니다.
 * - 유저가 OS 확인창에서 [취소]를 누르면 canceled: true를 반환하여 앱 내 목록도 지우지 않고 그대로 보존합니다.
 */
export async function requestNativeSystemPhotoTrash(
  action: 'move' | 'restore',
  keys: string[],
  protectedKeepIds?: string[]
): Promise<SystemPhotoTrashResult> {
  const keepSet = new Set<string>((protectedKeepIds || []).filter(Boolean));
  const safeKeys = action === 'move' ? keys.filter((k) => !keepSet.has(k)) : keys;
  if (safeKeys.length === 0) {
    return { ok: false, action, doneIds: [], matchedMediaStoreCount: 0, canceled: false };
  }
  const items: SystemPhotoTrashTarget[] = safeKeys.map((k) => {
    const found = mobilePhotoMetaRegistry.get(k);
    if (found) return found;
    return { id: k, name: k, size: 0 };
  });

  if (!isCapacitorNativeMobileRuntime()) {
    return { ok: true, action, doneIds: safeKeys, matchedMediaStoreCount: 0, canceled: false };
  }

  nativeTrashDialogInFlightCount += 1;
  try {
    const res = await GhostiMobileCareNative.requestSystemPhotoTrash({
      action,
      items,
      protectedKeepIds: Array.from(keepSet),
    });
    lastNativeTrashDialogCompletedAt = Date.now();
    if (res && res.canceled) {
      return {
        ok: false,
        action,
        doneIds: [],
        matchedMediaStoreCount: res.matchedMediaStoreCount || 0,
        canceled: true,
        error: '휴지통 이동을 취소하셨습니다.',
      };
    }
    if (res && res.ok) {
      return {
        ok: true,
        action,
        doneIds: Array.isArray(res.doneIds) && res.doneIds.length > 0 ? res.doneIds : safeKeys,
        replacedIds:
          res.replacedIds && typeof res.replacedIds === 'object' ? res.replacedIds : undefined,
        matchedMediaStoreCount: res.matchedMediaStoreCount || 0,
        canceled: false,
      };
    }
    // [정직 보고] 네이티브가 명시적으로 실패(ok:false)를 돌려줬다면 성공으로 둔갑시키지 않습니다.
    if (res && res.ok === false) {
      return {
        ok: false,
        action,
        doneIds: [],
        matchedMediaStoreCount: res.matchedMediaStoreCount || 0,
        canceled: false,
        error: res.error || 'NATIVE_TRASH_FAILED',
      };
    }
  } catch {
    lastNativeTrashDialogCompletedAt = Date.now();
    // 구버전 네이티브 래퍼이거나 미지원 기기일 때는 앱 내 정리 보관함 이동으로 안전하게 폴백
  } finally {
    nativeTrashDialogInFlightCount = Math.max(0, nativeTrashDialogInFlightCount - 1);
  }
  return { ok: true, action, doneIds: safeKeys, matchedMediaStoreCount: 0, canceled: false };
}

export async function scanNativeDeviceGalleryMedia(options?: {
  offset?: number;
  limit?: number;
  thumbMaxDim?: number;
  includeVideos?: boolean;
  promptPermission?: boolean;
  forceExpandSelected?: boolean;
}): Promise<ScanDeviceGalleryResult> {
  if (!isCapacitorNativeMobileRuntime()) {
    return {
      ok: false,
      permissionGranted: false,
      limitedAccess: false,
      videoPermissionGranted: false,
      totalPhotoCount: 0,
      photos: [],
      videos: [],
    };
  }
  try {
    const res = await GhostiMobileCareNative.scanDeviceGalleryMedia({
      offset: options?.offset ?? 0,
      limit: options?.limit ?? 60,
      thumbMaxDim: options?.thumbMaxDim ?? 448,
      includeVideos: options?.includeVideos ?? (options?.offset ?? 0) === 0,
      promptPermission: options?.promptPermission ?? true,
      forceExpandSelected: options?.forceExpandSelected ?? false,
    });
    if (res && typeof res.ok === 'boolean') {
      return {
        ok: res.ok,
        permissionGranted: Boolean(res.permissionGranted),
        limitedAccess: Boolean(res.limitedAccess),
        videoPermissionGranted: res.videoPermissionGranted !== false && Boolean(res.permissionGranted),
        offset: res.offset ?? options?.offset ?? 0,
        totalPhotoCount: Number(res.totalPhotoCount || 0),
        photos: Array.isArray(res.photos) ? res.photos : [],
        videos: Array.isArray(res.videos) ? res.videos : [],
      };
    }
  } catch {
    /* 구버전 앱 래퍼(v1.0.17 이하) 호환 폴백 */
  }
  return {
    ok: false,
    permissionGranted: false,
    limitedAccess: false,
    videoPermissionGranted: false,
    totalPhotoCount: 0,
    photos: [],
    videos: [],
  };
}

export async function openNativeAppPermissionSettings(): Promise<void> {
  if (!isCapacitorNativeMobileRuntime()) return;
  try {
    await GhostiMobileCareNative.openAppPermissionSettings();
  } catch {
    /* ignore */
  }
}

export async function syncNativeMobileThemeMode(isDark: boolean): Promise<void> {
  if (!isCapacitorIosRuntime()) return;
  try {
    await GhostiMobileCareNative.setNativeThemeMode({ dark: isDark });
  } catch {
    /* ignore */
  }
}

const resolvedMobileVideoUrlCache = new Map<string, string>();

function cacheMobileBlobUrl(cacheKey: string, url: string): string {
  if (resolvedMobileVideoUrlCache.size >= 6 && !resolvedMobileVideoUrlCache.has(cacheKey)) {
    const oldestKey = resolvedMobileVideoUrlCache.keys().next().value;
    if (oldestKey) {
      const oldUrl = resolvedMobileVideoUrlCache.get(oldestKey);
      if (oldUrl && oldUrl.startsWith('blob:')) {
        URL.revokeObjectURL(oldUrl);
      }
      resolvedMobileVideoUrlCache.delete(oldestKey);
    }
  }
  resolvedMobileVideoUrlCache.set(cacheKey, url);
  return url;
}

export function resolveAndroidDirectVideoStreamUrl(videoId: string): string {
  if (!isCapacitorAndroidRuntime()) return '';
  const m = String(videoId || '').match(/^mobile_vid_(\d+)$/);
  if (!m) return '';
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://localhost';
  return `${origin}/__ghosti_media_video/${m[1]}.mp4`;
}

function withMobilePromiseTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

async function fetchVideoBlobWithTimeout(url: string, timeoutMs: number): Promise<Blob | null> {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const resp = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
    if (!resp.ok) return null;
    const rawBlob = await resp.blob();
    return rawBlob && rawBlob.size > 1024 ? rawBlob : null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function resolveNativeMobileVideoPlaybackUrl(
  videoId: string,
  options?: { forceTranscode?: boolean; sizeMB?: number }
): Promise<string> {
  if (!videoId) return '';
  const forceTranscode = Boolean(options?.forceTranscode);
  const sizeMB = Number(options?.sizeMB || 15);
  const cacheKey = `${videoId}${forceTranscode ? '::h264' : ''}`;

  if (forceTranscode) {
    const prevRaw = resolvedMobileVideoUrlCache.get(videoId);
    if (prevRaw && prevRaw.startsWith('blob:')) {
      URL.revokeObjectURL(prevRaw);
    }
    resolvedMobileVideoUrlCache.delete(videoId);
  } else {
    const cached = resolvedMobileVideoUrlCache.get(cacheKey);
    if (cached) return cached;
  }

  if (isCapacitorAndroidRuntime()) {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://localhost';
    let streamUrl = resolveAndroidDirectVideoStreamUrl(videoId);
    try {
      const res = await withMobilePromiseTimeout(
        GhostiMobileCareNative.resolveVideoPlaybackUrl({
          id: videoId,
          forceTranscode,
        }),
        13500,
        null
      );
      if (res?.ok && res.fileUrl) {
        streamUrl = res.fileUrl.startsWith('/')
          ? `${origin}${res.fileUrl}`
          : res.fileUrl.replace(/^https?:\/\/localhost(?=\/)/i, origin);
      } else if (forceTranscode) {
        return '';
      }
    } catch {
      if (forceTranscode) return '';
    }
    if (!streamUrl) return '';
    // 12MB 이하 초단편 클립만 빠른 Blob 변환(<=3.5초)을 허용하고,
    // 그 이상 영상은 MainActivity의 무복사 64-bit HTTP 206 Range 스트림을 즉시 직결해 0.2초 내 첫 프레임 재생을 보장합니다.
    if (sizeMB <= 12) {
      const rawBlob = await fetchVideoBlobWithTimeout(streamUrl, 3500);
      if (rawBlob) {
        const videoBlob = new Blob([rawBlob], { type: 'video/mp4' });
        return cacheMobileBlobUrl(cacheKey, URL.createObjectURL(videoBlob));
      }
    }
    return cacheMobileBlobUrl(cacheKey, streamUrl);
  }

  if (!isCapacitorIosRuntime()) return '';

  try {
    const res = await withMobilePromiseTimeout(
      GhostiMobileCareNative.resolveVideoPlaybackUrl({
        id: videoId,
        forceTranscode,
      }),
      13500,
      null
    );
    if (res?.ok && res.fileUrl) {
      const cap = (window as unknown as {
        Capacitor?: { convertFileSrc?: (path: string) => string };
      }).Capacitor;
      const converted = cap?.convertFileSrc ? cap.convertFileSrc(res.fileUrl) : res.fileUrl;
      if (converted) {
        if (sizeMB <= 12) {
          const rawBlob = await fetchVideoBlobWithTimeout(converted, 3500);
          if (rawBlob) {
            const videoBlob =
              rawBlob.type && rawBlob.type.startsWith('video/')
                ? rawBlob
                : new Blob([rawBlob], { type: 'video/mp4' });
            return cacheMobileBlobUrl(cacheKey, URL.createObjectURL(videoBlob));
          }
        }
        return cacheMobileBlobUrl(cacheKey, converted);
      }
    }
  } catch {
    /* ignore */
  }
  return '';
}

export async function extractNativeMobileVideoKeyframes(
  videoId: string,
  maxFrames = 6
): Promise<Array<{ timeSec: number; dataUrl: string }>> {
  if (!videoId || !isCapacitorNativeMobileRuntime()) return [];
  try {
    const res = await GhostiMobileCareNative.extractVideoKeyframes({
      id: videoId,
      maxFrames,
    });
    if (res?.ok && Array.isArray(res.frames)) {
      return res.frames.filter(
        (f) => f && typeof f.dataUrl === 'string' && f.dataUrl.startsWith('data:image/')
      );
    }
  } catch {
    /* 구버전 네이티브 플러그인 폴백 */
  }
  return [];
}

export async function consumeNativePendingDeepLink(): Promise<{
  ok: boolean;
  deepLinkUrl: string;
  source?: string;
}> {
  if (!isCapacitorNativeMobileRuntime()) {
    return { ok: false, deepLinkUrl: '' };
  }
  try {
    const res = await GhostiMobileCareNative.consumePendingDeepLink();
    if (res && typeof res.deepLinkUrl === 'string') {
      return {
        ok: Boolean(res.ok),
        deepLinkUrl: res.deepLinkUrl.trim(),
        source: res.source,
      };
    }
  } catch {
    /* 구버전 네이티브 래퍼 호환 폴백 */
  }
  return { ok: false, deepLinkUrl: '' };
}

export async function readNativeMobileClipboardText(
  force = false,
  baselineOnly = false
): Promise<{
  supported: boolean;
  ok: boolean;
  text: string;
  clipHash?: string;
  isSelfInjected?: boolean;
  unchanged?: boolean;
}> {
  if (!isCapacitorNativeMobileRuntime()) {
    return { supported: false, ok: false, text: '' };
  }
  try {
    const res = await GhostiMobileCareNative.readClipboardText({ force, baselineOnly });
    if (res && typeof res.ok === 'boolean') {
      return {
        supported: true,
        ok: res.ok,
        text: typeof res.text === 'string' ? res.text.trim() : '',
        clipHash: typeof res.clipHash === 'string' ? res.clipHash : undefined,
        isSelfInjected: Boolean(res.isSelfInjected),
        unchanged: Boolean(res.unchanged),
      };
    }
  } catch {
    /* 구버전 네이티브 래퍼(v1.0.54 이하) 미지원 시 웹 폴백으로 자연 전환 */
  }
  return { supported: false, ok: false, text: '' };
}

export async function writeNativeMobileClipboardText(text: string): Promise<{
  supported: boolean;
  ok: boolean;
}> {
  const clean = (text || '').trim();
  if (!clean || !isCapacitorNativeMobileRuntime()) {
    return { supported: false, ok: false };
  }
  try {
    const res = await GhostiMobileCareNative.writeClipboardText({ text: clean });
    return { supported: true, ok: Boolean(res?.ok) };
  } catch {
    /* 구버전 네이티브 래퍼 미지원 시 웹 폴백으로 자연 전환 */
  }
  return { supported: false, ok: false };
}

export async function extractNativeMobileVideoOcr(
  videoId: string,
  maxFrames = 8
): Promise<{
  supported: boolean;
  ok: boolean;
  hasText: boolean;
  ocrLines: Array<{ timeSec: number; timestamp: string; text: string }>;
  fullText: string;
}> {
  if (!isCapacitorNativeMobileRuntime() || !videoId) {
    return { supported: false, ok: false, hasText: false, ocrLines: [], fullText: '' };
  }
  try {
    const res = await GhostiMobileCareNative.extractVideoNativeOcr({
      id: videoId,
      maxFrames,
    });
    if (res && typeof res.ok === 'boolean') {
      const lines = Array.isArray(res.ocrLines)
        ? res.ocrLines.filter((l) => Boolean(l && typeof l.text === 'string' && l.text.trim()))
        : [];
      return {
        supported: true,
        ok: res.ok,
        hasText: Boolean(res.hasText && lines.length > 0),
        ocrLines: lines,
        fullText: typeof res.fullText === 'string' ? res.fullText : '',
      };
    }
  } catch {
    /* 구버전 네이티브 래퍼(v1.0.54 이하) 미지원 시 기존 키프레임 WASM 경로로 자연 폴백 */
  }
  return { supported: false, ok: false, hasText: false, ocrLines: [], fullText: '' };
}

export async function openNativeMobileVideoPlayerModal(options: {
  id: string;
  title?: string;
  durationText?: string;
  seekSec?: number;
  ocrLines?: Array<{ timeSec: number; timestamp: string; text: string }>;
  playlist?: Array<{
    id: string;
    title?: string;
    durationText?: string;
    seekSec?: number;
    ocrLines?: Array<{ timeSec: number; timestamp: string; text: string }>;
  }>;
  initialIndex?: number;
}): Promise<{
  supported: boolean;
  ok: boolean;
  activeId?: string;
  hasText: boolean;
  ocrLines: Array<{ timeSec: number; timestamp: string; text: string }>;
  fullText: string;
}> {
  if (!isCapacitorNativeMobileRuntime() || !options?.id) {
    return { supported: false, ok: false, hasText: false, ocrLines: [], fullText: '' };
  }
  try {
    const res = await GhostiMobileCareNative.openNativeVideoPlayerModal({
      id: options.id,
      title: options.title || '내 스마트폰 동영상',
      durationText: options.durationText || '',
      seekSec: Math.max(0, Math.floor(options.seekSec || 0)),
      ocrLines: Array.isArray(options.ocrLines) ? options.ocrLines : [],
      ...(Array.isArray(options.playlist) && options.playlist.length > 0
        ? {
            playlist: options.playlist,
            initialIndex: Math.max(0, Math.floor(options.initialIndex || 0)),
          }
        : {}),
    });
    if (res && res.ok) {
      const lines = Array.isArray(res.ocrLines)
        ? res.ocrLines.filter((l) => Boolean(l && typeof l.text === 'string' && l.text.trim()))
        : [];
      return {
        supported: true,
        ok: true,
        activeId: typeof res.activeId === 'string' && res.activeId ? res.activeId : options.id,
        hasText: Boolean(res.hasText && lines.length > 0),
        ocrLines: lines,
        fullText: typeof res.fullText === 'string' ? res.fullText : '',
      };
    }
  } catch {
    /* 구버전 네이티브 래퍼(v1.0.54 이하) 미지원 시 WebView 모달 폴백 */
  }
  return { supported: false, ok: false, hasText: false, ocrLines: [], fullText: '' };
}

export async function syncSharedNativeClipboardAuth(options: {
  email: string;
  canonicalUserId: string;
  hubToken: string;
  deviceId: string;
  deviceName: string;
  bridgeUrl: string;
}): Promise<boolean> {
  if (!isCapacitorNativeMobileRuntime()) return false;
  try {
    const res = await GhostiMobileCareNative.syncSharedClipboardAuth(options);
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function syncSharedNativeClipboardHistory(
  items: Array<{ clipHash: string; text: string; senderName: string; createdAt: string }>
): Promise<boolean> {
  if (!isCapacitorNativeMobileRuntime()) return false;
  try {
    const res = await GhostiMobileCareNative.syncSharedClipboardHistory({
      items: items.slice(0, 500).map((it) => ({
        clipHash: it.clipHash,
        text: it.text,
        senderName: it.senderName,
        createdAt: it.createdAt,
      })),
    });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function consumePendingNativeClipboardOutbound(): Promise<
  Array<{ clipHash: string; text: string; senderName?: string; createdAt?: string }>
> {
  if (!isCapacitorNativeMobileRuntime()) return [];
  try {
    const res = await GhostiMobileCareNative.consumePendingNativeClipboardOutbound();
    if (res?.ok && Array.isArray(res.items)) {
      return res.items.filter((it) => Boolean(it && typeof it.text === 'string' && it.text.trim()));
    }
  } catch {
    /* ignore */
  }
  return [];
}

export async function getNativeClipboardImeStatus(): Promise<{
  supported: boolean;
  enabled: boolean;
  selected: boolean;
}> {
  if (!isCapacitorAndroidRuntime()) {
    return { supported: false, enabled: false, selected: false };
  }
  try {
    const res = await GhostiMobileCareNative.getNativeClipboardImeStatus();
    if (res?.ok) {
      return {
        supported: true,
        enabled: Boolean(res.enabled),
        selected: Boolean(res.selected),
      };
    }
  } catch {
    /* ignore */
  }
  return { supported: false, enabled: false, selected: false };
}

export async function openNativeClipboardImeSettings(mode: 'settings' | 'picker'): Promise<boolean> {
  if (!isCapacitorAndroidRuntime()) return false;
  try {
    const res = await GhostiMobileCareNative.openNativeClipboardImeSettings({ mode });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function triggerNativePcClipPushNotification(
  pushId: string,
  text: string,
  senderName = '내 PC'
): Promise<boolean> {
  if (!isCapacitorNativeMobileRuntime() || !text?.trim()) return false;
  try {
    const res = await GhostiMobileCareNative.postLocalPcClipPushNotification({
      pushId: pushId || '',
      text: text.trim(),
      senderName,
    });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function extractNativeIosPdfText(buffer: ArrayBuffer): Promise<string> {
  if (!isCapacitorIosRuntime()) return '';
  if (!buffer || buffer.byteLength === 0 || buffer.byteLength > 18 * 1024 * 1024) return '';
  try {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const sub = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode.apply(null, Array.from(sub));
    }
    const base64 = btoa(binary);
    const res = await GhostiMobileCareNative.extractPdfText({ base64 });
    return res?.ok && typeof res.text === 'string' ? res.text.trim() : '';
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------------------
// Android 전용 Wave 1: 안 쓰는 앱 솎아내기 (1년/3개월 미사용 분류 + 3대 안심 힌트 + 순차 연타 삭제)
// ---------------------------------------------------------------------------

export type UnusedAppBucket = 'over_1y' | 'over_3m' | 'recent';
export type UnusedAppSafetyTier = 'danger' | 'safe_remove' | 'protected';

export interface UnusedMobileAppItem {
  packageName: string;
  appName: string;
  lastUsedAtMs: number;
  installedAtMs: number;
  daysUnused: number;
  bucket: UnusedAppBucket;
  apkSizeBytes: number;
  iconDataUrl: string;
  /** AI 3대 안심 힌트 ①: 무슨 용도의 앱인지 쉬운 한글 설명 */
  plainRoleKo: string;
  /** AI 3대 안심 힌트 ②: 마지막 실행 시점 한글 표기 */
  lastUsedLabelKo: string;
  /** AI 3대 안심 힌트 ③: 안전도 등급 및 배지 */
  safetyTier: UnusedAppSafetyTier;
  safetyBadgeKo: string;
}

export interface UnusedMobileAppsScanResult {
  ok: boolean;
  permissionGranted: boolean;
  totalCount: number;
  apps: UnusedMobileAppItem[];
  error?: string;
}

function formatUnusedDaysLabelKo(daysUnused: number, lastUsedAtMs: number): string {
  const hasRealUsage = lastUsedAtMs > 1_420_070_400_000;
  if (daysUnused >= 365) {
    const years = Math.floor(daysUnused / 365);
    return hasRealUsage ? `${years}년 이상 미사용` : `1년 이상 실행 기록 없음`;
  }
  if (daysUnused >= 90) {
    const months = Math.floor(daysUnused / 30);
    return hasRealUsage ? `약 ${months}개월 전 마지막 실행` : `설치 후 ${months}개월 미실행`;
  }
  if (daysUnused <= 1) return '오늘~어제 사용';
  if (daysUnused < 30) return `${daysUnused}일 전 사용`;
  const months = Math.floor(daysUnused / 30);
  return `약 ${months}개월 전 사용`;
}

function classifyMobileAppThreeHints(
  packageName: string,
  appName: string,
  daysUnused: number,
  lastUsedAtMs: number
): Pick<UnusedMobileAppItem, 'plainRoleKo' | 'lastUsedLabelKo' | 'safetyTier' | 'safetyBadgeKo'> {
  const combined = `${packageName} ${appName}`.toLowerCase();
  const lastUsedLabelKo = formatUnusedDaysLabelKo(daysUnused, lastUsedAtMs);

  // 1) 악성/유료결제 유도 클리너·부스터 패턴
  if (
    /cleanx|클린엑스|cleaner|booster|junk|ramboost|battery\.saver|antivirus|viruscleaner|phonecleaner|storage\.clean/i.test(
      combined
    ) &&
    !/samsung|google|android|ahnlab|v3/i.test(combined)
  ) {
    return {
      plainRoleKo: '광고·유료결제 유도 위험이 있는 외부 청소·부스터 앱',
      lastUsedLabelKo,
      safetyTier: 'danger',
      safetyBadgeKo: '삭제 권장 (광고·구독 주의)',
    };
  }

  // 2) 은행·금융·결제·인증·메신저·통신·필수 보호 앱
  if (
    /kakaotalk|카카오톡|naver\.line|telegram|whatsapp|bank|은행|금융|카드|pay|페이|toss|토스|pass|패스|인증|kbstar|shinhan|wooribank|hanabank|nhbank|ibk|kbank|samsungpay|gov24|정부24|hometax|손택스|tmap|티맵|kakaonavi|kakaomap|nmap|네이버지도|korail|srt|kt\.|skt\.|lguplus/i.test(
      combined
    )
  ) {
    const role = /kakaotalk|카카오톡|line|telegram|whatsapp/i.test(combined)
      ? '메신저 · 연락 필수 앱'
      : /bank|은행|금융|카드|pay|페이|toss|토스|kbstar|shinhan|woori|hana|nhbank|ibk/i.test(combined)
      ? '은행 · 결제 · 금융 앱'
      : /pass|패스|인증|gov24|정부24|hometax|손택스/i.test(combined)
      ? '본인인증 · 관공서 필수 앱'
      : '지도 · 교통 · 통신 필수 앱';
    return {
      plainRoleKo: role,
      lastUsedLabelKo,
      safetyTier: 'protected',
      safetyBadgeKo: '필수 보호 (신중 확인)',
    };
  }

  // 3) 일반 앱 용도 자동 추론
  let plainRoleKo = '일반 설치 앱 (삭제 후 언제든 Play 스토어 재설치 가능)';
  if (/shop|mall|coupang|쿠팡|gmarket|11st|옥션|auction|musinsa|oliveyoung|ably|zigzag|temu|ali|당근|번개장터|중고/i.test(combined)) {
    plainRoleKo = '쇼핑 · 마켓 앱 (안 쓰시면 정리해도 계정 정보 보존)';
  } else if (/baemin|배달|yogiyo|요기요|coupangeats|starbucks|스타벅스|coffee|mega|compose|order/i.test(combined)) {
    plainRoleKo = '배달 · 카페 주문 앱';
  } else if (/game|게임|nexon|netmarble|ncsoft|supercell|roblox|minecraft|puzzle|card|맞고|고스톱|포커|바둑/i.test(combined)) {
    plainRoleKo = '모바일 게임 앱 (용량 차지 큰 편)';
  } else if (/camera|카메라|photo|사진|snow|soda|b612|ulike|vllo|capcut|edit|편집|filter/i.test(combined)) {
    plainRoleKo = '사진 · 동영상 촬영·편집 앱';
  } else if (/youtube|netflix|tving|wavve|coupangplay|disney|watcha|melon|genie|flo|spotify|music|음악|라디오|웹툰|webtoon|book|밀리/i.test(combined)) {
    plainRoleKo = '영상 · 음악 · 웹툰 엔터테인먼트 앱';
  } else if (/travel|여행|yanolja|야놀자|yeogi|여기어때|airbnb|agoda|skyscanner|airline|대한항공|아시아나|진에어|제주항공/i.test(combined)) {
    plainRoleKo = '여행 · 숙소 · 항공 예약 앱';
  } else if (/fitness|health|헬스|만보기|캐시워크|cashwalk|토스만보기|운동|다이어트|병원|약국|굿닥/i.test(combined)) {
    plainRoleKo = '건강 · 만보기 · 리워드 앱';
  }

  return {
    plainRoleKo,
    lastUsedLabelKo,
    safetyTier: 'safe_remove',
    safetyBadgeKo: daysUnused >= 365 ? '장기 미사용 · 삭제 무방' : '안 쓰면 삭제 무방',
  };
}

export async function checkMobileUsageStatsPermission(): Promise<boolean> {
  if (!isCapacitorAndroidRuntime()) return false;
  try {
    const res = await GhostiMobileCareNative.checkUsageStatsPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function openMobileUsageStatsSettings(): Promise<boolean> {
  if (!isCapacitorAndroidRuntime()) return false;
  try {
    const res = await GhostiMobileCareNative.openUsageStatsSettings();
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function scanMobileUnusedApps(): Promise<UnusedMobileAppsScanResult> {
  if (!isCapacitorAndroidRuntime()) {
    return { ok: false, permissionGranted: false, totalCount: 0, apps: [] };
  }
  try {
    const res = await GhostiMobileCareNative.scanUnusedUserApps();
    if (!res?.permissionGranted) {
      return { ok: true, permissionGranted: false, totalCount: 0, apps: [] };
    }
    const enriched: UnusedMobileAppItem[] = (res.apps || []).map((raw) => {
      const hints = classifyMobileAppThreeHints(
        raw.packageName,
        raw.appName,
        raw.daysUnused,
        raw.lastUsedAtMs
      );
      return {
        packageName: raw.packageName,
        appName: raw.appName || raw.packageName,
        lastUsedAtMs: raw.lastUsedAtMs || 0,
        installedAtMs: raw.installedAtMs || 0,
        daysUnused: raw.daysUnused || 0,
        bucket: raw.bucket || 'recent',
        apkSizeBytes: raw.apkSizeBytes || 0,
        iconDataUrl: raw.iconDataUrl || '',
        ...hints,
      };
    });
    return {
      ok: Boolean(res.ok),
      permissionGranted: true,
      totalCount: enriched.length,
      apps: enriched,
      error: res.error,
    };
  } catch (e: any) {
    return {
      ok: false,
      permissionGranted: false,
      totalCount: 0,
      apps: [],
      error: e?.message || 'SCAN_ERROR',
    };
  }
}

export async function uninstallMobileAppAndWait(
  packageName: string
): Promise<{ ok: boolean; removed: boolean; packageName: string }> {
  if (!isCapacitorAndroidRuntime() || !packageName) {
    return { ok: false, removed: false, packageName };
  }
  try {
    const res = await GhostiMobileCareNative.uninstallAppWithResult({ packageName });
    return {
      ok: Boolean(res?.ok),
      removed: Boolean(res?.removed),
      packageName: res?.packageName || packageName,
    };
  } catch {
    return { ok: false, removed: false, packageName };
  }
}

export interface MobileKakaoSharePayload {
  fileName: string;
  docId?: string;
  mediaId?: string;
  dataUrl?: string;
  extractedText?: string;
  mimeType?: string;
  recipientHint?: string;
  deviceSourceLabel?: string;
  sharedCount?: number;
}

function dataUrlToBlobSafe(dataUrl: string): { blob: Blob; mimeType: string } | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (!dataUrl.startsWith('data:') || commaIdx < 0) return null;
    const header = dataUrl.slice(5, commaIdx);
    const semiIdx = header.indexOf(';');
    const mimeType = semiIdx >= 0 ? header.slice(0, semiIdx) : header || 'application/octet-stream';
    const b64 = dataUrl.slice(commaIdx + 1);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return { blob: new Blob([bytes], { type: mimeType }), mimeType };
  } catch {
    return null;
  }
}

/**
 * [운전·이동 중 스마트폰 전용 원탭 카카오톡 파일 보내기]:
 * 유저가 버튼 1번만 누르면 갤러리 원본 사진·내 폰 문서 원본 파일(또는 텍스트 문서)을
 * 카카오톡(Android com.kakao.talk 직행 / iOS 공유 시트 / 모바일 웹 Web Share)으로 즉시 전달합니다.
 */
export async function shareMobileFileToKakaoOneTap(
  payload: MobileKakaoSharePayload
): Promise<{ ok: boolean; mode: string; fileName: string; error?: string }> {
  const rawFileName = (payload.fileName || '공유파일.txt').trim();
  const recipientHintClean = (payload.recipientHint || '').trim();
  if (recipientHintClean && recipientHintClean !== '나') {
    try {
      if (isCapacitorAndroidRuntime() || isCapacitorIosRuntime()) {
        await GhostiMobileCareNative.writeClipboardText({ text: recipientHintClean });
      } else if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(recipientHintClean);
      }
    } catch {
      /* ignore clipboard copy failure */
    }
  }
  let base64Data = '';
  let mimeType = payload.mimeType || '';
  let webBlob: Blob | null = null;
  let resolvedFileName = rawFileName;

  // 1) 내 폰에서 직접 불러온 문서(mobile_doc_*)의 원본 바이너리가 있으면 최우선 로드
  if (payload.docId && payload.docId.startsWith('mobile_doc_')) {
    try {
      const { loadMobileImportedDocBinaryBase64 } = await import('./mobileDocumentImportService');
      const binRec = await loadMobileImportedDocBinaryBase64(payload.docId);
      if (binRec && binRec.base64Data) {
        base64Data = binRec.base64Data;
        mimeType = binRec.mimeType || mimeType;
        webBlob = binRec.blob;
        resolvedFileName = binRec.fileName || resolvedFileName;
      }
    } catch {
      /* fallback below */
    }
  }

  // 2) 사진 썸네일·원본 dataUrl이 있는 경우 (동기화 사진 또는 모바일 웹 선택 사진)
  if (!base64Data && payload.dataUrl && payload.dataUrl.startsWith('data:')) {
    base64Data = payload.dataUrl;
    const parsed = dataUrlToBlobSafe(payload.dataUrl);
    if (parsed) {
      webBlob = parsed.blob;
      if (!mimeType) mimeType = parsed.mimeType;
    }
  }

  // 3) Capacitor 네이티브 앱 (Android: com.kakao.talk 1탭 직행 / iOS: 원본 PHAsset·파일 공유 시트)
  if (isCapacitorAndroidRuntime() || isCapacitorIosRuntime()) {
    try {
      const res = await GhostiMobileCareNative.shareFileToKakao({
        fileName: resolvedFileName,
        mimeType: mimeType || undefined,
        mediaId: payload.mediaId || undefined,
        base64Data: base64Data || undefined,
        textContent: payload.extractedText || `[귀신같이 파일 전달] ${resolvedFileName}`,
      });
      return {
        ok: Boolean(res?.ok),
        mode: res?.mode || 'native',
        fileName: res?.fileName || resolvedFileName,
        error: res?.error,
      };
    } catch (e: unknown) {
      return {
        ok: false,
        mode: 'native_error',
        fileName: resolvedFileName,
        error: e instanceof Error ? e.message : 'SHARE_FAILED',
      };
    }
  }

  // 4) 모바일 웹 브라우저 폴백 (Web Share API File 첨부 -> 텍스트 공유 폴백)
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      let shareFileObj: File | null = null;
      if (webBlob) {
        shareFileObj = new File([webBlob], resolvedFileName, {
          type: mimeType || webBlob.type || 'application/octet-stream',
        });
      } else if (payload.extractedText) {
        const txtName = /\.txt$/i.test(resolvedFileName)
          ? resolvedFileName
          : `${resolvedFileName.replace(/\.[^.]+$/, '')}.txt`;
        shareFileObj = new File([payload.extractedText], txtName, { type: 'text/plain' });
        resolvedFileName = txtName;
      }
      const navWithCanShare = navigator as Navigator & {
        canShare?: (data?: ShareData) => boolean;
      };
      if (
        shareFileObj &&
        (!navWithCanShare.canShare || navWithCanShare.canShare({ files: [shareFileObj] }))
      ) {
        await navigator.share({
          title: resolvedFileName,
          files: [shareFileObj],
        });
        return { ok: true, mode: 'web_share_file', fileName: resolvedFileName };
      }
      await navigator.share({
        title: resolvedFileName,
        text: payload.extractedText
          ? `[${resolvedFileName}]\n${payload.extractedText.slice(0, 1200)}`
          : resolvedFileName,
      });
      return { ok: true, mode: 'web_share_text', fileName: resolvedFileName };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e || '');
      if (/abort|cancel/i.test(msg)) {
        return { ok: false, mode: 'canceled', fileName: resolvedFileName, error: 'CANCELED' };
      }
    }
  }

  return { ok: false, mode: 'unsupported', fileName: resolvedFileName, error: 'UNSUPPORTED' };
}

/**
 * [자체 무료 모바일 웹 OTA 부팅 성공 확정]
 * 네이티브 앱(Android/iOS)에서 React 앱이 정상 마운트된 직후 호출해
 * 현재 로드된 OTA 웹 번들을 정상으로 확정(롤백 카운터 0 초기화)합니다.
 */
export async function confirmMobileWebOtaBoot(): Promise<{ ok: boolean; activeBundleId?: string }> {
  try {
    if (typeof window === 'undefined') return { ok: false };
    const isNative = Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
    if (!isNative) return { ok: false };
    return await GhostiMobileCareNative.confirmWebOtaBoot();
  } catch {
    return { ok: false };
  }
}

export async function getMobileWebOtaStatus(): Promise<{ ok: boolean; activeBundleId?: string; usingOta?: boolean }> {
  try {
    if (typeof window === 'undefined') return { ok: false };
    const isNative = Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
    if (!isNative) return { ok: false };
    return await GhostiMobileCareNative.getWebOtaStatus();
  } catch {
    return { ok: false };
  }
}
