import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import type { LocalDocumentFile, PhotoItem, PrivateSyncStrategy } from '../types/saysee';
import {
  callGhostiServerBridge,
  ensureGhostiPublicSupabaseClient,
  hasAuthenticatedHubAccountSession,
  readGhostiAuthedJwtClaims,
  resolveHubSupabaseBridgeEndpoint,
  supabase,
} from './supabaseClient';
import { getSessionToken } from './merlin-hub-sdk/CoreLogic/client';
import { registerPushToken as registerHubPushToken } from './merlin-hub-sdk/Notification/push';
import {
  consumePendingNativeClipboardOutbound,
  isCapacitorNativeMobileRuntime,
  readNativeMobileClipboardText,
  syncSharedNativeClipboardAuth,
  syncSharedNativeClipboardHistory,
  triggerNativePcClipPushNotification,
  writeNativeMobileClipboardText,
} from './ghostiMobileCareBridge';
import { getZCoreUrl, zCoreBridge } from './zCoreBridge';
import { loadMobileImportedDocBinaryBase64 } from './mobileDocumentImportService';
import { waitForUserTypingAndModalQuiet } from './ai/aiSharedRuntime';
import {
  PHOTO_CLEANUP_LEDGER_EVENT,
  buildPhotoFingerprintEntry,
  computePcSideFingerprintMergePlan,
  evaluateAdaptiveTransferPace,
  loadLocalPhotoCleanupLedger,
  loadRemotePhotoCleanupLedger,
  preWhitelistSyncedPcPhoto,
  saveLocalPhotoCleanupLedger,
  saveRemotePhotoCleanupLedger,
  type AdaptiveTransferDecision,
  type PcSideFingerprintMergePlan,
  type PhotoCleanupLedgerV1,
  type PhotoFingerprintEntry,
} from './photoCleanupLedger';

export interface GhostiConnectedDeviceDto {
  device_id: string;
  owner_email: string;
  device_kind: 'pc_master' | 'mobile';
  display_name: string;
  platform: 'windows' | 'macos' | 'android' | 'ios' | 'web';
  app_version?: string;
  last_seen_at: string;
}

export interface GhostiDeviceEntitlementView {
  planId: string;
  trialOptInStartedAt: string | null;
  activatedAt: string | null;
  paidExpiresAt?: string | null;
  lastOrderId?: string | null;
  activeDeviceCount: number;
  trialActive: boolean;
  trialDaysLeft: number;
  trialExpired?: boolean;
  isPaidUnlimited: boolean;
  paidDaysLeft?: number;
  workPlanId?: string | null;
  workTrialOptInStartedAt?: string | null;
  workTrialActive?: boolean;
  workTrialDaysLeft?: number;
  workTrialExpired?: boolean;
  workPaidExpiresAt?: string | null;
  workPaidActive?: boolean;
  workPaidDaysLeft?: number;
  workSubscriptionUnlocked?: boolean;
  workSeatLimit?: number;
  ghostkeyPlanId?: string | null;
  ghostkeyTrialOptInStartedAt?: string | null;
  ghostkeyTrialActive?: boolean;
  ghostkeyTrialDaysLeft?: number;
  ghostkeyTrialExpired?: boolean;
  ghostkeyPaidExpiresAt?: string | null;
  ghostkeyPaidActive?: boolean;
  ghostkeyPaidDaysLeft?: number;
  ghostkeySubscriptionUnlocked?: boolean;
  ocrAndLabelerUnlocked?: boolean;
  unlimitedBindingUnlocked: boolean;
}

export interface GhostiSyncedClipItem {
  clipHash: string;
  text: string;
  senderDeviceId: string;
  senderName: string;
  createdAt: string;
  encryptedE2ee: true;
}

export interface GhostiShadowCatalogItem {
  id: string;
  kind: 'photo' | 'doc';
  title: string;
  thumbWebp?: string;
  keywords: string[];
  ocrSnippet: string;
  shotDate: string;
  sourceDeviceId: string;
  sourceDeviceName: string;
  byteSize: number;
  sha256: string;
  hasMirrorBlob: boolean;
  syncedAt: string;
}

export interface RemoteMonitorCastPacket {
  active: boolean;
  photoIndex: number;
  zoom: number;
  rotation: number;
  isPlaying: boolean;
  updatedAt: number;
  senderDevice: string;
  photoId?: string;
  photoTitle?: string;
  photoThumbUrl?: string;
}

const THIS_DEVICE_ID_KEY = 'ghosti_this_device_uuid_v1';
const SCOPED_DEVICE_ID_PREFIX = 'ghosti_this_device_uuid_v2::';
const LEGACY_DEVICE_ID_OWNER_KEY = 'ghosti_legacy_device_uuid_owner_v1';
const DELIVERED_ENVELOPES_PREFIX = 'ghosti_delivered_clip_envelopes_v1::';
const CACHED_RECEIVED_CLIPS_PREFIX = 'ghosti_received_e2ee_clips_v2::';
const CACHED_DEVICE_SNAPSHOT_PREFIX = 'ghosti_device_integration_cache_v1::';
const CANONICAL_E2EE_UID_PREFIX = 'ghosti_e2ee_canonical_uid_v1::';
const LAST_SYNCED_OS_CLIP_HASH_PREFIX = 'ghosti_last_synced_os_clip_hash_v1::';
const PENDING_PAIR_CODE_SESSION_KEY = 'ghosti_pending_pair_code_v1';
const DEVICE_SYNC_BROADCAST_CHANNEL = 'ghosti_device_sync_bus_v1';
const PHOTO_CLEANUP_LEDGER_CATALOG_ID_PREFIX = '__ghosti_photo_cleanup_ledger_v1__::';

export async function isQuietIdleTransferCondition(opts?: {
  requireWifi?: boolean;
  requireCharging?: boolean;
  allowCellularOverride?: boolean;
  ignoreLowBatteryOverride?: boolean;
}): Promise<boolean> {
  const decision = await evaluateAdaptiveTransferPace({
    allowCellularOverride: opts?.allowCellularOverride,
    ignoreLowBatteryOverride: opts?.ignoreLowBatteryOverride,
  });
  if (decision.pace === 'paused_cellular' || decision.pace === 'paused_low_battery') {
    return false;
  }
  return true;
}

const canonicalUidMemoryCache = new Map<string, string>();
let thisDeviceRevokedLocally = false;

export function isThisDeviceRevokedLocally(): boolean {
  return thisDeviceRevokedLocally;
}

export function setThisDeviceRevokedLocally(revoked: boolean): void {
  thisDeviceRevokedLocally = Boolean(revoked);
}

export function savePendingQrPairCode(code: string): void {
  const clean = (code || '').replace(/\D/g, '').slice(0, 6);
  if (clean.length !== 6 || typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(PENDING_PAIR_CODE_SESSION_KEY, clean);
  } catch {
    /* ignore */
  }
}

export function readPendingQrPairCode(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = (sessionStorage.getItem(PENDING_PAIR_CODE_SESSION_KEY) || '').replace(/\D/g, '').slice(0, 6);
    return raw.length === 6 ? raw : null;
  } catch {
    return null;
  }
}

const LAST_QR_PAIR_RESULT_KEY = 'ghosti_last_qr_pair_result_v1';

export interface StoredQrPairResult {
  code: string;
  ok: boolean;
  reason?: string;
  expectedEmailHint?: string;
  ts: number;
}

export function saveLastQrPairResult(result: Omit<StoredQrPairResult, 'ts'>): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(
      LAST_QR_PAIR_RESULT_KEY,
      JSON.stringify({ ...result, ts: Date.now() })
    );
  } catch {
    /* ignore */
  }
}

export function readLastQrPairResult(expectedCode?: string): StoredQrPairResult | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(LAST_QR_PAIR_RESULT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredQrPairResult>;
    if (!parsed || typeof parsed.ts !== 'number' || Date.now() - parsed.ts > 120_000) {
      sessionStorage.removeItem(LAST_QR_PAIR_RESULT_KEY);
      return null;
    }
    if (expectedCode && parsed.code && parsed.code !== expectedCode) return null;
    return {
      code: String(parsed.code || ''),
      ok: Boolean(parsed.ok),
      reason: parsed.reason,
      expectedEmailHint: parsed.expectedEmailHint,
      ts: parsed.ts,
    };
  } catch {
    return null;
  }
}

export function clearLastQrPairResult(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(LAST_QR_PAIR_RESULT_KEY);
  } catch {
    /* ignore */
  }
}

export function clearPendingQrPairCode(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(PENDING_PAIR_CODE_SESSION_KEY);
  } catch {
    /* ignore */
  }
}

function saveCanonicalE2eeUid(email: string, uid: string): void {
  const normEmail = (email || '').trim().toLowerCase();
  const normUid = (uid || '').trim();
  if (!normEmail || !normUid) return;
  canonicalUidMemoryCache.set(normEmail, normUid);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(`${CANONICAL_E2EE_UID_PREFIX}${normEmail}`, normUid);
    } catch {
      /* ignore */
    }
  }
}

function loadCanonicalE2eeUid(email?: string): string {
  const normEmail = (
    email ||
    (typeof window !== 'undefined'
      ? localStorage.getItem('ghosti_hub_user_email') || localStorage.getItem('userEmail') || ''
      : '')
  )
    .trim()
    .toLowerCase();
  if (!normEmail) return '';
  const mem = canonicalUidMemoryCache.get(normEmail);
  if (mem) return mem;
  if (typeof window !== 'undefined') {
    try {
      const saved = (localStorage.getItem(`${CANONICAL_E2EE_UID_PREFIX}${normEmail}`) || '').trim();
      if (saved) {
        canonicalUidMemoryCache.set(normEmail, saved);
        return saved;
      }
    } catch {
      /* ignore */
    }
  }
  return '';
}

export interface CachedDeviceIntegrationSnapshot {
  devices: GhostiConnectedDeviceDto[];
  pairingCode: string | null;
  entitlement: GhostiDeviceEntitlementView | null;
  updatedAt: number;
}

function resolveScopedDeviceSnapshotKey(explicitEmail?: string): string | null {
  if (typeof window === 'undefined') return null;
  if (!explicitEmail && !hasAuthenticatedHubAccountSession()) return null;
  try {
    const email = (
      explicitEmail ||
      localStorage.getItem('ghosti_hub_user_email') ||
      localStorage.getItem('userEmail') ||
      ''
    )
      .trim()
      .toLowerCase();
    return email ? `${CACHED_DEVICE_SNAPSHOT_PREFIX}${email}` : null;
  } catch {
    return null;
  }
}

export function loadCachedDeviceIntegrationSnapshot(
  explicitEmail?: string
): CachedDeviceIntegrationSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const key = resolveScopedDeviceSnapshotKey(explicitEmail);
    if (!key) return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedDeviceIntegrationSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      devices: Array.isArray(parsed.devices) ? parsed.devices : [],
      pairingCode: typeof parsed.pairingCode === 'string' ? parsed.pairingCode : null,
      entitlement: parsed.entitlement ?? null,
      updatedAt: Number(parsed.updatedAt || 0),
    };
  } catch {
    return null;
  }
}

export function saveCachedDeviceIntegrationSnapshot(
  patch: Partial<CachedDeviceIntegrationSnapshot>,
  explicitEmail?: string
): void {
  if (typeof window === 'undefined') return;
  try {
    const key = resolveScopedDeviceSnapshotKey(explicitEmail);
    if (!key) return;
    const prev = loadCachedDeviceIntegrationSnapshot(explicitEmail);
    const next: CachedDeviceIntegrationSnapshot = {
      devices: patch.devices !== undefined ? patch.devices : prev?.devices || [],
      pairingCode: patch.pairingCode !== undefined ? patch.pairingCode : prev?.pairingCode ?? null,
      entitlement: patch.entitlement !== undefined ? patch.entitlement : prev?.entitlement ?? null,
      updatedAt: Date.now(),
    };
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

export function buildOptimisticTrialEntitlement(
  prev: GhostiDeviceEntitlementView | null | undefined,
  activeDeviceCount: number
): GhostiDeviceEntitlementView {
  const nowIso = new Date().toISOString();
  const isPaidUnlimited = Boolean(prev?.isPaidUnlimited);
  const trialDaysLeft =
    prev?.trialActive && typeof prev.trialDaysLeft === 'number' && prev.trialDaysLeft > 0
      ? prev.trialDaysLeft
      : 30;
  return {
    planId: prev?.planId || 'free_trial',
    trialOptInStartedAt: prev?.trialOptInStartedAt || nowIso,
    activatedAt: prev?.activatedAt ?? null,
    activeDeviceCount: Math.max(1, activeDeviceCount),
    trialActive: !isPaidUnlimited,
    trialDaysLeft: isPaidUnlimited ? 0 : trialDaysLeft,
    isPaidUnlimited,
    unlimitedBindingUnlocked: true,
  };
}

const uploadedMirrorHashes = new Set<string>();
const loadedUploadedMirrorEmails = new Set<string>();
const packedThumbCache = new Map<string, string>();
const UPLOADED_MIRROR_CACHE_PREFIX = 'ghosti_uploaded_mirror_hashes_v1::';
const SYNCED_CATALOG_SIGS_PREFIX = 'ghosti_synced_catalog_sigs_v1::';
const syncedCatalogSigsByEmail = new Map<string, Set<string>>();

function getSyncedCatalogSigSet(email?: string): Set<string> {
  const normEmail = (
    email ||
    (typeof window !== 'undefined'
      ? localStorage.getItem('ghosti_hub_user_email') || localStorage.getItem('userEmail') || ''
      : '')
  )
    .trim()
    .toLowerCase();
  if (!normEmail) return new Set<string>();
  const existing = syncedCatalogSigsByEmail.get(normEmail);
  if (existing) return existing;
  const loaded = new Set<string>();
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(`${SYNCED_CATALOG_SIGS_PREFIX}${normEmail}`);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          for (const s of arr.slice(-4000)) {
            if (typeof s === 'string' && s) loaded.add(s);
          }
        }
      }
    } catch {
      /* ignore */
    }
  }
  syncedCatalogSigsByEmail.set(normEmail, loaded);
  return loaded;
}

function persistSyncedCatalogSigSet(email?: string): void {
  if (typeof window === 'undefined') return;
  const normEmail = (
    email ||
    localStorage.getItem('ghosti_hub_user_email') ||
    localStorage.getItem('userEmail') ||
    ''
  )
    .trim()
    .toLowerCase();
  if (!normEmail) return;
  const set = syncedCatalogSigsByEmail.get(normEmail);
  if (!set) return;
  try {
    const recent = Array.from(set).slice(-4000);
    localStorage.setItem(`${SYNCED_CATALOG_SIGS_PREFIX}${normEmail}`, JSON.stringify(recent));
  } catch {
    /* ignore */
  }
}
const pulledMirrorHashes = new Set<string>();
const loadedEnvelopeEmails = new Set<string>();
const osInjectedEnvelopeKeys = new Set<string>();

function loadPersistedUploadedMirrorHashes(email?: string): void {
  if (typeof window === 'undefined') return;
  const normEmail = (
    email ||
    localStorage.getItem('ghosti_hub_user_email') ||
    localStorage.getItem('userEmail') ||
    ''
  )
    .trim()
    .toLowerCase();
  if (!normEmail || loadedUploadedMirrorEmails.has(normEmail)) return;
  loadedUploadedMirrorEmails.add(normEmail);
  try {
    const raw = localStorage.getItem(`${UPLOADED_MIRROR_CACHE_PREFIX}${normEmail}`);
    if (!raw) return;
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) {
      for (const h of arr.slice(-5000)) {
        if (typeof h === 'string' && h) uploadedMirrorHashes.add(h);
      }
    }
  } catch {
    /* ignore */
  }
}

function persistUploadedMirrorHashes(email?: string): void {
  if (typeof window === 'undefined') return;
  const normEmail = (
    email ||
    localStorage.getItem('ghosti_hub_user_email') ||
    localStorage.getItem('userEmail') ||
    ''
  )
    .trim()
    .toLowerCase();
  if (!normEmail) return;
  try {
    const recent = Array.from(uploadedMirrorHashes).slice(-5000);
    localStorage.setItem(`${UPLOADED_MIRROR_CACHE_PREFIX}${normEmail}`, JSON.stringify(recent));
  } catch {
    /* ignore */
  }
}

function resolveScopedClipStorageKey(explicitEmail?: string): string | null {
  if (typeof window === 'undefined' || !hasAuthenticatedHubAccountSession()) return null;
  try {
    const email = (
      explicitEmail ||
      localStorage.getItem('ghosti_hub_user_email') ||
      localStorage.getItem('userEmail') ||
      ''
    )
      .trim()
      .toLowerCase();
    return email ? `${CACHED_RECEIVED_CLIPS_PREFIX}${email}` : null;
  } catch {
    return null;
  }
}

function loadDeliveredEnvelopesOnce(email?: string): void {
  if (typeof window === 'undefined') return;
  const normEmail = (
    email ||
    localStorage.getItem('ghosti_hub_user_email') ||
    localStorage.getItem('userEmail') ||
    ''
  )
    .trim()
    .toLowerCase();
  if (!normEmail || loadedEnvelopeEmails.has(normEmail)) return;
  loadedEnvelopeEmails.add(normEmail);
  try {
    // 구형 해시 영구 차단 키는 동일 문구 재복사 시 OS 주입을 막던 결함 원인이므로 소거
    localStorage.removeItem('ghosti_seen_clip_hashes_v1');
    const raw = localStorage.getItem(`${DELIVERED_ENVELOPES_PREFIX}${normEmail}`);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        for (const k of arr.slice(-80)) {
          if (typeof k === 'string' && k) {
            deliveredRemoteEnvelopeKeys.add(k);
          }
        }
      }
    }
  } catch {
    /* ignore */
  }
}

function rememberDeliveredEnvelope(envKey: string, email?: string): void {
  if (!envKey) return;
  deliveredRemoteEnvelopeKeys.add(envKey);
  if (typeof window === 'undefined') return;
  const normEmail = (
    email ||
    localStorage.getItem('ghosti_hub_user_email') ||
    localStorage.getItem('userEmail') ||
    ''
  )
    .trim()
    .toLowerCase();
  if (!normEmail) return;
  try {
    const recent = Array.from(deliveredRemoteEnvelopeKeys).slice(-80);
    localStorage.setItem(`${DELIVERED_ENVELOPES_PREFIX}${normEmail}`, JSON.stringify(recent));
  } catch {
    /* ignore */
  }
}

export const SYNCED_CLIPBOARD_RETENTION_MS = 7 * 24 * 3600 * 1000; // 7일(168시간) 보관 통일
export const SYNCED_CLIPBOARD_MAX_ITEMS = 500;

export function pruneSyncedClipsToSevenDays(items: GhostiSyncedClipItem[]): GhostiSyncedClipItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const cutoffMs = Date.now() - SYNCED_CLIPBOARD_RETENTION_MS;
  const seen = new Set<string>();
  const out: GhostiSyncedClipItem[] = [];
  for (const it of items) {
    if (!it || typeof it.text !== 'string' || !it.text.trim()) continue;
    const ts = Date.parse(it.createdAt || '');
    if (Number.isFinite(ts) && ts > 0 && ts < cutoffMs) continue;
    const key = it.clipHash || it.text;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(it);
    if (out.length >= SYNCED_CLIPBOARD_MAX_ITEMS) break;
  }
  return out;
}

export function loadCachedSyncedClips(explicitEmail?: string): GhostiSyncedClipItem[] {
  if (typeof window === 'undefined') return [];
  try {
    // 구형 무격리 전역 키 즉시 소거 (계정 간 클립보드 혼입 방지)
    localStorage.removeItem('ghosti_received_e2ee_clips_v1');
    const scopedKey = resolveScopedClipStorageKey(explicitEmail);
    if (!scopedKey) return [];
    const raw = localStorage.getItem(scopedKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? pruneSyncedClipsToSevenDays(parsed as GhostiSyncedClipItem[]) : [];
  } catch {
    return [];
  }
}

function saveCachedSyncedClips(items: GhostiSyncedClipItem[], explicitEmail?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const scopedKey = resolveScopedClipStorageKey(explicitEmail);
    if (!scopedKey) return;
    const pruned = pruneSyncedClipsToSevenDays(items);
    localStorage.setItem(scopedKey, JSON.stringify(pruned));
    if (isCapacitorNativeMobileRuntime()) {
      void syncSharedNativeClipboardHistory(pruned);
    }
  } catch {
    /* ignore */
  }
}

function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const tpl = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx';
  return tpl.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getThisDeviceIdentity(explicitEmail?: string): {
  deviceId: string;
  deviceKind: 'pc_master' | 'mobile';
  platform: 'windows' | 'macos' | 'android' | 'ios' | 'web';
  displayName: string;
} {
  const uuidRx = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let deviceId = '';
  if (typeof window !== 'undefined') {
    try {
      const normEmail = (
        explicitEmail ||
        localStorage.getItem('ghosti_hub_user_email') ||
        localStorage.getItem('userEmail') ||
        ''
      )
        .trim()
        .toLowerCase();
      if (normEmail) {
        const scopedKey = `${SCOPED_DEVICE_ID_PREFIX}${normEmail}`;
        deviceId = (localStorage.getItem(scopedKey) || '').trim();
        if (!uuidRx.test(deviceId)) {
          // 기존 단일 계정 사용자 기기 ID는 최초 1개 계정에만 승계하고,
          // 동일 PC/브라우저에서 다른 계정(B계정 등)으로 로그인 시 전용 UUID를 분리 발급하여 서로의 기기 행을 덮어쓰지 못하게 격리
          const legacyId = (localStorage.getItem(THIS_DEVICE_ID_KEY) || '').trim();
          const legacyOwner = (localStorage.getItem(LEGACY_DEVICE_ID_OWNER_KEY) || '').trim().toLowerCase();
          if (uuidRx.test(legacyId) && (!legacyOwner || legacyOwner === normEmail)) {
            deviceId = legacyId;
            localStorage.setItem(LEGACY_DEVICE_ID_OWNER_KEY, normEmail);
          } else {
            deviceId = generateUuidV4();
          }
          localStorage.setItem(scopedKey, deviceId);
        }
      } else {
        deviceId = (localStorage.getItem(THIS_DEVICE_ID_KEY) || '').trim();
      }
    } catch {
      deviceId = '';
    }
  }
  if (!uuidRx.test(deviceId)) {
    deviceId = generateUuidV4();
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(THIS_DEVICE_ID_KEY, deviceId);
      } catch {
        /* ignore */
      }
    }
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isAndroid = /Android/i.test(ua);
  const isIpadDesktopUa =
    /Macintosh/i.test(ua) &&
    typeof navigator !== 'undefined' &&
    (navigator.maxTouchPoints || 0) > 1;
  const isIos = /iPhone|iPad|iPod/i.test(ua) || isIpadDesktopUa;
  const isMac = /Macintosh|Mac OS X/i.test(ua) && !isIos;
  const isMobile = isAndroid || isIos || /Mobile/i.test(ua) || isCapacitorNativeMobileRuntime();

  const platform: 'windows' | 'macos' | 'android' | 'ios' | 'web' = isAndroid
    ? 'android'
    : isIos
    ? 'ios'
    : isMac
    ? 'macos'
    : 'windows';

  const isNativeCap = isCapacitorNativeMobileRuntime();
  const shortSuffix = deviceId.slice(0, 4).toUpperCase();
  const displayName = isAndroid
    ? isNativeCap
      ? `갤럭시·안드로이드 앱 (${shortSuffix})`
      : `안드로이드·웹 (${shortSuffix})`
    : isIos
    ? isNativeCap
      ? `아이폰·iOS 앱 (${shortSuffix})`
      : `아이폰·웹 (${shortSuffix})`
    : isMac
    ? `Mac 데스크톱 (${shortSuffix})`
    : zCoreBridge.isConnected
    ? `Windows PC · Z코어 (${shortSuffix})`
    : `Windows PC (${shortSuffix})`;

  return {
    deviceId,
    deviceKind: isMobile ? 'mobile' : 'pc_master',
    platform,
    displayName,
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function sha256HexBrowser(text: string): Promise<string> {
  const encoded = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const e2eeKeyCache = new Map<string, CryptoKey>();

function resolveCanonicalE2eeUserId(fallbackUserId: string, email?: string): string {
  const cachedServerUid = loadCanonicalE2eeUid(email);
  if (cachedServerUid) return cachedServerUid;
  const jwtSub = readGhostiAuthedJwtClaims()?.sub?.trim() || '';
  if (jwtSub) return jwtSub;
  return (fallbackUserId || '').trim();
}

export async function prewarmAccountE2eeKey(email: string, userId: string): Promise<void> {
  const normEmail = (email || '').trim().toLowerCase();
  if (!normEmail) return;
  const candidates = new Set<string>();
  const primary = resolveCanonicalE2eeUserId(userId, normEmail);
  if (primary) candidates.add(primary);
  const jwtSub = readGhostiAuthedJwtClaims()?.sub?.trim() || '';
  if (jwtSub) candidates.add(jwtSub);
  if (userId && userId.trim()) candidates.add(userId.trim());
  for (const uid of candidates) {
    try {
      await deriveAccountAesGcmKey(normEmail, uid);
    } catch {
      /* ignore */
    }
  }
}

async function deriveAccountAesGcmKey(email: string, userId: string): Promise<CryptoKey> {
  const normEmail = (email || '').trim().toLowerCase();
  const normUid = (userId || '').trim();
  const cacheTag = `${normEmail}::${normUid}`;
  const cached = e2eeKeyCache.get(cacheTag);
  if (cached) {
    return cached;
  }
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(`ghosti-e2ee-clip-v1::${normEmail}::${normUid}`),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  const derived = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: enc.encode(`ghosti-salt-v1::${normEmail}`),
      iterations: 60000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  if (e2eeKeyCache.size > 12) {
    e2eeKeyCache.clear();
  }
  e2eeKeyCache.set(cacheTag, derived);
  return derived;
}

export async function encryptClipboardE2ee(
  plainText: string,
  email: string,
  userId: string
): Promise<{ cipherB64: string; ivB64: string; clipHash: string }> {
  const canonicalUid = resolveCanonicalE2eeUserId(userId, email);
  const key = await deriveAccountAesGcmKey(email, canonicalUid);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plainBytes = new TextEncoder().encode(plainText);
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBytes);
  const clipHash = await sha256HexBrowser(plainText);
  return {
    cipherB64: bytesToBase64(new Uint8Array(cipherBuf)),
    ivB64: bytesToBase64(iv),
    clipHash,
  };
}

export async function decryptClipboardE2ee(
  cipherB64: string,
  ivB64: string,
  email: string,
  userId: string,
  extraCandidateUserIds?: string[]
): Promise<string | null> {
  const iv = base64ToBytes(ivB64);
  const cipherBytes = base64ToBytes(cipherB64);
  const candidateSet = new Set<string>();
  const primaryUid = resolveCanonicalE2eeUserId(userId, email);
  if (primaryUid) candidateSet.add(primaryUid);
  const jwtSub = readGhostiAuthedJwtClaims()?.sub?.trim() || '';
  if (jwtSub) candidateSet.add(jwtSub);
  if (userId && userId.trim()) {
    candidateSet.add(userId.trim());
    candidateSet.add(userId.trim().toLowerCase());
  }
  if (Array.isArray(extraCandidateUserIds)) {
    for (const c of extraCandidateUserIds) {
      if (c && c.trim()) {
        candidateSet.add(c.trim());
        candidateSet.add(c.trim().toLowerCase());
      }
    }
  }
  for (const uidCandidate of candidateSet) {
    try {
      const key = await deriveAccountAesGcmKey(email, uidCandidate);
      const plainBuf = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv as BufferSource },
        key,
        cipherBytes as BufferSource
      );
      return new TextDecoder().decode(plainBuf);
    } catch {
      /* try next canonical userId candidate */
    }
  }
  return null;
}

export async function syncDeviceHeartbeatAndList(opts?: {
  explicitTrialOptIn?: boolean;
  explicitReconnect?: boolean;
  forceRefreshPairingCode?: boolean;
}): Promise<{
  ok: boolean;
  thisDeviceId: string;
  revokedSelf: boolean;
  deviceLimitExceeded?: boolean;
  freeDeviceLimit?: number;
  devices: GhostiConnectedDeviceDto[];
  pairingCode: string | null;
  entitlement: GhostiDeviceEntitlementView | null;
}> {
  const ident = getThisDeviceIdentity();
  if (!hasAuthenticatedHubAccountSession()) {
    return {
      ok: false,
      thisDeviceId: ident.deviceId,
      revokedSelf: false,
      devices: [],
      pairingCode: null,
      entitlement: null,
    };
  }
  let consumeExplicitReconnect = Boolean(opts?.explicitReconnect);
  if (!consumeExplicitReconnect && typeof window !== 'undefined') {
    try {
      if (sessionStorage.getItem('ghosti_explicit_reconnect_once') === '1') {
        sessionStorage.removeItem('ghosti_explicit_reconnect_once');
        consumeExplicitReconnect = true;
      }
      if (localStorage.getItem('ghosti_revoked_by_own_logout') === '1') {
        localStorage.removeItem('ghosti_revoked_by_own_logout');
        consumeExplicitReconnect = true;
      }
    } catch {
      /* ignore */
    }
  }

  const isMobileWeb = ident.deviceKind === 'mobile' && !isCapacitorNativeMobileRuntime();
  const res = await callGhostiServerBridge<{
    deviceId?: string;
    revokedSelf?: boolean;
    deviceLimitExceeded?: boolean;
    freeDeviceLimit?: number;
    devices?: GhostiConnectedDeviceDto[];
    pairingCode?: string | null;
    entitlement?: GhostiDeviceEntitlementView;
    canonicalUserId?: string;
  }>('device_heartbeat_and_list', {
    deviceId: ident.deviceId,
    deviceKind: ident.deviceKind,
    platform: ident.platform,
    displayName: ident.displayName,
    appVersion: '1.0.130',
    mobileWebSkipRegister: isMobileWeb,
    explicitTrialOptIn: Boolean(opts?.explicitTrialOptIn),
    explicitReconnect: consumeExplicitReconnect,
    forceRefreshPairingCode: Boolean(opts?.forceRefreshPairingCode),
  });

  if (isCapacitorNativeMobileRuntime() && typeof window !== 'undefined') {
    try {
      const storedPushTok = (localStorage.getItem('ghosti_native_push_token') || '').trim();
      if (storedPushTok) {
        void registerNativeMobilePushToken(storedPushTok);
      }
    } catch {
      /* ignore */
    }
  }

  if (!res.ok) {
    return {
      ok: false,
      thisDeviceId: ident.deviceId,
      revokedSelf: false,
      devices: [],
      pairingCode: null,
      entitlement: null,
    };
  }
  const safeDevices = Array.isArray(res.devices) ? res.devices : [];
  const safePairingCode = res.pairingCode || null;
  const safeEntitlement = res.entitlement || null;
  const revokedSelf = Boolean(res.revokedSelf);
  thisDeviceRevokedLocally = revokedSelf;
  if (res.canonicalUserId) {
    const emailFromStorage =
      typeof window !== 'undefined'
        ? localStorage.getItem('ghosti_hub_user_email') || localStorage.getItem('userEmail') || ''
        : '';
    if (emailFromStorage) {
      saveCanonicalE2eeUid(emailFromStorage, res.canonicalUserId);
    }
  }
  saveCachedDeviceIntegrationSnapshot({
    devices: safeDevices,
    ...(safePairingCode ? { pairingCode: safePairingCode } : {}),
    entitlement: safeEntitlement,
  });
  if (opts?.explicitTrialOptIn || opts?.explicitReconnect || safeDevices.length >= 2) {
    broadcastDeviceIntegrationStateUpdate({
      devices: safeDevices,
      entitlement: safeEntitlement,
    });
  }
  return {
    ok: true,
    thisDeviceId: res.deviceId || ident.deviceId,
    revokedSelf,
    deviceLimitExceeded: Boolean(res.deviceLimitExceeded),
    freeDeviceLimit: Number(res.freeDeviceLimit || 2),
    devices: safeDevices,
    pairingCode: safePairingCode,
    entitlement: safeEntitlement,
  };
}

export async function consumeDevicePairingCode6(code: string): Promise<{
  ok: boolean;
  alreadyPaired?: boolean;
  reason?: string;
  expectedEmailHint?: string;
  devices: GhostiConnectedDeviceDto[];
  entitlement: GhostiDeviceEntitlementView | null;
}> {
  const ident = getThisDeviceIdentity();
  const clean = (code || '').replace(/\D/g, '').slice(0, 6);
  if (clean.length !== 6) {
    return { ok: false, reason: 'INVALID_CODE_FORMAT', devices: [], entitlement: null };
  }
  if (!hasAuthenticatedHubAccountSession()) {
    return { ok: false, reason: 'AUTH_REQUIRED', devices: [], entitlement: null };
  }
  const isMobileWeb = ident.deviceKind === 'mobile' && !isCapacitorNativeMobileRuntime();
  const res = await callGhostiServerBridge<{
    alreadyPaired?: boolean;
    mobileWebBridgeOnly?: boolean;
    expectedEmailHint?: string;
    devices?: GhostiConnectedDeviceDto[];
    entitlement?: GhostiDeviceEntitlementView;
    canonicalUserId?: string;
  }>('device_consume_pairing_code', {
    code: clean,
    deviceId: ident.deviceId,
    deviceKind: ident.deviceKind,
    displayName: ident.displayName,
    platform: ident.platform,
    mobileWebBridgeOnly: isMobileWeb,
  });
  const safeDevices = Array.isArray(res.devices) ? res.devices : [];
  const safeEntitlement = res.entitlement || null;
  if (res.ok && res.mobileWebBridgeOnly) {
    return {
      ok: true,
      alreadyPaired: false,
      devices: [],
      entitlement: safeEntitlement,
    };
  }
  if (res.ok) {
    thisDeviceRevokedLocally = false;
    if (res.canonicalUserId && typeof window !== 'undefined') {
      const emailFromStorage =
        localStorage.getItem('ghosti_hub_user_email') || localStorage.getItem('userEmail') || '';
      if (emailFromStorage) {
        saveCanonicalE2eeUid(emailFromStorage, res.canonicalUserId);
      }
    }
    saveCachedDeviceIntegrationSnapshot({
      devices: safeDevices,
      entitlement: safeEntitlement,
    });
    broadcastDeviceIntegrationStateUpdate({
      devices: safeDevices,
      entitlement: safeEntitlement,
    });
  }
  return {
    ok: Boolean(res.ok),
    alreadyPaired: Boolean(res.alreadyPaired),
    reason: res.reason,
    expectedEmailHint: res.expectedEmailHint,
    devices: safeDevices,
    entitlement: safeEntitlement,
  };
}

export async function revokeConnectedDevice(targetDeviceId: string): Promise<{
  ok: boolean;
  revokedDeviceId: string;
  revokedSelf: boolean;
  devices: GhostiConnectedDeviceDto[];
  entitlement: GhostiDeviceEntitlementView | null;
}> {
  const cleanId = (targetDeviceId || '').trim();
  const ident = getThisDeviceIdentity();
  if (!cleanId || !hasAuthenticatedHubAccountSession()) {
    return {
      ok: false,
      revokedDeviceId: cleanId,
      revokedSelf: false,
      devices: [],
      entitlement: null,
    };
  }
  const res = await callGhostiServerBridge<{
    revokedDeviceId?: string;
    devices?: GhostiConnectedDeviceDto[];
    entitlement?: GhostiDeviceEntitlementView;
    canonicalUserId?: string;
  }>('device_revoke_device', { targetDeviceId: cleanId });
  if (!res.ok) {
    return {
      ok: false,
      revokedDeviceId: cleanId,
      revokedSelf: false,
      devices: [],
      entitlement: null,
    };
  }
  const safeDevices = Array.isArray(res.devices) ? res.devices : [];
  const safeEntitlement = res.entitlement || null;
  const revokedSelf = cleanId === ident.deviceId;
  if (revokedSelf) {
    thisDeviceRevokedLocally = true;
  }
  saveCachedDeviceIntegrationSnapshot({
    devices: safeDevices,
    entitlement: safeEntitlement,
  });
  broadcastDeviceIntegrationStateUpdate({
    devices: safeDevices,
    entitlement: safeEntitlement,
    revokedDeviceId: cleanId,
  });
  return {
    ok: true,
    revokedDeviceId: cleanId,
    revokedSelf,
    devices: safeDevices,
    entitlement: safeEntitlement,
  };
}

export async function reconnectConnectedDevice(targetDeviceId: string): Promise<{
  ok: boolean;
  reconnectedDeviceId: string;
  devices: GhostiConnectedDeviceDto[];
  entitlement: GhostiDeviceEntitlementView | null;
}> {
  const cleanId = (targetDeviceId || '').trim();
  const ident = getThisDeviceIdentity();
  if (!cleanId || !hasAuthenticatedHubAccountSession()) {
    return {
      ok: false,
      reconnectedDeviceId: cleanId,
      devices: [],
      entitlement: null,
    };
  }
  const res = await callGhostiServerBridge<{
    reconnectedDeviceId?: string;
    devices?: GhostiConnectedDeviceDto[];
    entitlement?: GhostiDeviceEntitlementView;
    canonicalUserId?: string;
  }>('device_reconnect_device', { targetDeviceId: cleanId });
  if (!res.ok) {
    return {
      ok: false,
      reconnectedDeviceId: cleanId,
      devices: [],
      entitlement: null,
    };
  }
  const safeDevices = Array.isArray(res.devices) ? res.devices : [];
  const safeEntitlement = res.entitlement || null;
  if (cleanId === ident.deviceId) {
    thisDeviceRevokedLocally = false;
  }
  saveCachedDeviceIntegrationSnapshot({
    devices: safeDevices,
    entitlement: safeEntitlement,
  });
  broadcastDeviceIntegrationStateUpdate({
    devices: safeDevices,
    entitlement: safeEntitlement,
  });
  return {
    ok: true,
    reconnectedDeviceId: cleanId,
    devices: safeDevices,
    entitlement: safeEntitlement,
  };
}

import {
  getCachedOfflineEd25519License,
  isWithinVipBetaOpenWindow,
} from './proFeatureGate';

export function isCurrentAccountSyncUnlocked(email?: string): boolean {
  // [2026-12-05 멀린님 확정 SSOT v5.3]
  // 개인 30일 무료체험 전면 폐지 ➔ 과거 DB 좀비 trialActive 참조 제거!
  // 오직 1) 유료 Pro 구독(isPaidUnlimited), 2) 오프라인 Ed25519 인증키, 3) 2026-12-14~12-31 VIP 베타 자동 개방 3가지로만 판정
  if (isWithinVipBetaOpenWindow() || getCachedOfflineEd25519License()?.active) {
    return true;
  }
  const snap = loadCachedDeviceIntegrationSnapshot(email);
  const ent = snap?.entitlement;
  if (!ent) return false;
  if (ent.isPaidUnlimited) {
    if (ent.paidExpiresAt) {
      const expMs = Date.parse(ent.paidExpiresAt);
      if (Number.isFinite(expMs) && expMs <= Date.now()) return false;
    }
    return true;
  }
  return false;
}

export function isCurrentAccountWorkShareUnlocked(email?: string): boolean {
  const snap = loadCachedDeviceIntegrationSnapshot(email);
  const ent = snap?.entitlement;
  if (!ent) return false;
  if (ent.workPaidActive) {
    if (ent.workPaidExpiresAt) {
      const expMs = Date.parse(ent.workPaidExpiresAt);
      if (Number.isFinite(expMs) && expMs <= Date.now()) return false;
    }
    return true;
  }
  if (ent.workTrialActive && Number(ent.workTrialDaysLeft || 0) > 0) return true;
  return Boolean(ent.workSubscriptionUnlocked);
}

import { isLocalPcBlockedByOtherAccount } from './pcSingleAccountGuard';
import {
  readCachedJoinedWorkRoomMeta,
  readCachedMyWorkRoomMeta,
  resolveCurrentWorkAccountEmail,
} from './workRoomSyncService';

let lastSyncedPcEngineSubFlag: string | null = null;
let lastSyncedPcEngineAtMs = 0;
export async function syncEntitlementToLocalPcEngine(
  entitlement: GhostiDeviceEntitlementView | null,
  accountEmail?: string,
  workOverride?: {
    unlocked?: boolean;
    roomId?: string;
    isHost?: boolean;
    planId?: string;
    purgeInvitedVault?: boolean;
    force?: boolean;
  }
): Promise<void> {
  if (typeof window === 'undefined' || !zCoreBridge.isConnected || isLocalPcBlockedByOtherAccount()) {
    return;
  }
  const isVipBetaOpen = isWithinVipBetaOpenWindow();
  const isOfflineLicActive = Boolean(getCachedOfflineEd25519License()?.active);
  const isSub = Boolean(entitlement?.isPaidUnlimited) || isVipBetaOpen || isOfflineLicActive;
  // [SSOT v5.3] 개인 30일 무료체험 전면 폐지 ➔ 과거 DB 좀비 trialActive로 PC 엔진이 Pro 해금되는 착시 차단
  const isProTrial = false;
  const hubToken = (getSessionToken() || localStorage.getItem('merlin_session_token') || '').trim();
  const resolvedWorkEmail = resolveCurrentWorkAccountEmail(accountEmail);
  const cleanEmail = resolvedWorkEmail !== 'anonymous' ? resolvedWorkEmail : '';

  // 업무 공유 탭 밖(내 기기 통합·구독 결제창 등)에서 호출되더라도 기존 소속 업무방(방장방·정식 합류 팀원방) 권한·roomId가 덮어써지지 않게 보호
  // (주의: 미검증 URL 초대 파라미터 activeInvite.hasWorkInvite만으로는 절대 선해금하지 않으며, 서버 work_accept_invite/work_list_my_rooms 검증 후 저장된 cachedJoinedRoom만 신뢰!)
  const cachedHostRoom = readCachedMyWorkRoomMeta(cleanEmail || undefined);
  const cachedJoinedRoom = readCachedJoinedWorkRoomMeta(cleanEmail || undefined);
  const ownWorkUnlocked = Boolean(
    entitlement?.workSubscriptionUnlocked ||
      entitlement?.workPaidActive ||
      entitlement?.workTrialActive
  );
  const invitedWorkUnlocked = Boolean(
    cachedJoinedRoom && !cachedJoinedRoom.isHost && cachedJoinedRoom.ownerUnlocked !== false
  );
  const isWorkUnlocked =
    workOverride?.unlocked !== undefined
      ? Boolean(workOverride.unlocked)
      : Boolean(ownWorkUnlocked || invitedWorkUnlocked);

  const fallbackRoomId =
    ownWorkUnlocked && cachedHostRoom?.roomId
      ? cachedHostRoom.roomId
      : cachedJoinedRoom?.roomId || cachedHostRoom?.roomId || '';
  const roomId = (workOverride?.roomId ?? fallbackRoomId).trim();

  const fallbackIsHost =
    cachedJoinedRoom && !cachedJoinedRoom.isHost && roomId === cachedJoinedRoom.roomId
      ? false
      : Boolean(ownWorkUnlocked);
  const isHost =
    workOverride?.isHost !== undefined ? Boolean(workOverride.isHost) : fallbackIsHost;

  const devCnt = Math.max(1, Number(entitlement?.activeDeviceCount || 1));
  const sig = `${cleanEmail}::${isSub ? '1' : '0'}::${isProTrial ? '1' : '0'}::${hubToken ? '1' : '0'}::${isWorkUnlocked ? '1' : '0'}::${devCnt}::${roomId}::${isHost ? '1' : '0'}`;
  const nowMs = Date.now();
  if (
    !workOverride?.force &&
    lastSyncedPcEngineSubFlag === sig &&
    (!isWorkUnlocked || nowMs - lastSyncedPcEngineAtMs < 12_000)
  ) {
    return;
  }
  lastSyncedPcEngineSubFlag = sig;
  lastSyncedPcEngineAtMs = nowMs;
  try {
    const qs = new URLSearchParams({
      accountId: cleanEmail || 'local_user',
      isSubscribed: isSub ? 'true' : 'false',
      trialActive: isProTrial ? 'true' : 'false',
      linkedDeviceCount: String(devCnt),
      ...(hubToken ? { hubToken } : {}),
    });

    await Promise.all([
      fetch(getZCoreUrl(`/api/superpower/status?${qs.toString()}`), { method: 'GET' }),
      fetch(getZCoreUrl('/__work/entitlement'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          unlocked: isWorkUnlocked,
          email: cleanEmail,
          roomId,
          isHost,
          ...(workOverride?.purgeInvitedVault ? { purgeInvitedVault: true } : {}),
          planId:
            workOverride?.planId ||
            (!isHost && invitedWorkUnlocked
              ? 'work_invited_member'
              : entitlement?.workPlanId || (entitlement?.workTrialActive ? 'work_trial_30d' : '')),
          reason: entitlement?.workTrialExpired ? 'WORK_TRIAL_EXPIRED' : 'WORK_SUBSCRIPTION_REQUIRED',
        }),
      }).catch(() => null),
    ]);
  } catch {
    lastSyncedPcEngineSubFlag = null;
  }
}

export async function activateDevicePlanPersistent(
  planId: string
): Promise<{
  ok: boolean;
  entitlement: GhostiDeviceEntitlementView | null;
  reason?: string;
  message?: string;
}> {
  if (!hasAuthenticatedHubAccountSession()) {
    return { ok: false, entitlement: null, reason: 'AUTH_REQUIRED', message: '로그인이 필요합니다.' };
  }
  const res = await callGhostiServerBridge<{
    entitlement?: GhostiDeviceEntitlementView;
    reason?: string;
    message?: string;
  }>('device_activate_plan', { planId });
  if (res.ok && res.entitlement) {
    saveCachedDeviceIntegrationSnapshot({ entitlement: res.entitlement });
    broadcastDeviceIntegrationStateUpdate({ entitlement: res.entitlement });
    void syncEntitlementToLocalPcEngine(res.entitlement);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('ghosti:subscription-updated'));
    }
    return { ok: true, entitlement: res.entitlement };
  }
  if (res.entitlement) {
    saveCachedDeviceIntegrationSnapshot({ entitlement: res.entitlement });
  }
  return {
    ok: false,
    entitlement: res.entitlement || null,
    reason: res.reason,
    message: res.message,
  };
}

export interface PurchaseDevicePlanResult {
  ok: boolean;
  reason?: string;
  message?: string;
  orderId?: string;
  planId?: string;
  category?: 'personal' | 'work';
  paidCoins?: number;
  remainingBalance?: number;
  currentBalance?: number;
  requiredCoins?: number;
  shortfall?: number;
  expiresAt?: string;
  entitlement?: GhostiDeviceEntitlementView | null;
}

export async function purchaseDeviceSubscriptionPlan(
  planId: string,
  requestId?: string
): Promise<PurchaseDevicePlanResult> {
  if (!hasAuthenticatedHubAccountSession()) {
    return { ok: false, reason: 'AUTH_REQUIRED', message: '먼저 이메일로 로그인해 주세요.' };
  }
  const safeReqId =
    requestId || `ghosti_sub_${planId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const res = await callGhostiServerBridge<PurchaseDevicePlanResult>('device_purchase_plan', {
    planId,
    requestId: safeReqId,
  });
  if (res.ok && res.entitlement) {
    saveCachedDeviceIntegrationSnapshot({ entitlement: res.entitlement });
    broadcastDeviceIntegrationStateUpdate({ entitlement: res.entitlement });
    void syncEntitlementToLocalPcEngine(res.entitlement);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('ghosti:subscription-updated'));
    }
  }
  return res;
}

// ============================================================================
// [타 기기 섀도우 영구 IndexedDB 캐시] — 새로고침(F5) 증발 방지 + 만료 시 원격만 깔끔 숨김
// ============================================================================
const REMOTE_SHADOW_DB_NAME = 'ghosti_remote_shadow_cache_v1';
const REMOTE_SHADOW_STORE = 'snapshots';

interface RemoteShadowCachePayload {
  email: string;
  updatedAt: string;
  photos: PhotoItem[];
  docs: LocalDocumentFile[];
}

function openRemoteShadowDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(REMOTE_SHADOW_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(REMOTE_SHADOW_STORE)) {
          db.createObjectStore(REMOTE_SHADOW_STORE, { keyPath: 'email' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveRemoteShadowCache(
  email: string,
  photos: PhotoItem[],
  docs: LocalDocumentFile[]
): Promise<void> {
  const norm = String(email || '').trim().toLowerCase();
  if (!norm) return;
  const db = await openRemoteShadowDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(REMOTE_SHADOW_STORE, 'readwrite');
      const payload: RemoteShadowCachePayload = {
        email: norm,
        updatedAt: new Date().toISOString(),
        photos: photos.filter((p) => p.id.startsWith('shadow-remote-')).slice(0, 1500),
        docs: docs.filter((d) => d.id.startsWith('shadow-remote-doc-')).slice(0, 1500),
      };
      tx.objectStore(REMOTE_SHADOW_STORE).put(payload);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadRemoteShadowCache(
  email: string
): Promise<{ photos: PhotoItem[]; docs: LocalDocumentFile[] }> {
  const norm = String(email || '').trim().toLowerCase();
  if (!norm) return { photos: [], docs: [] };
  const db = await openRemoteShadowDb();
  if (!db) return { photos: [], docs: [] };
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(REMOTE_SHADOW_STORE, 'readonly');
      const req = tx.objectStore(REMOTE_SHADOW_STORE).get(norm);
      req.onsuccess = () => {
        const row = req.result as RemoteShadowCachePayload | undefined;
        const cleanPhotos = (Array.isArray(row?.photos) ? row.photos : []).map((p) => {
          const t = String(p.thumbUrl || '').trim();
          const f = String(p.fullUrl || '').trim();
          const safeThumb = /^blob:/i.test(t) ? '' : t;
          const safeFull = /^blob:/i.test(f) ? safeThumb : f;
          return safeThumb === t && safeFull === f ? p : { ...p, thumbUrl: safeThumb, fullUrl: safeFull };
        });
        resolve({
          photos: cleanPhotos,
          docs: Array.isArray(row?.docs) ? row.docs : [],
        });
      };
      req.onerror = () => resolve({ photos: [], docs: [] });
    } catch {
      resolve({ photos: [], docs: [] });
    }
  });
}

export async function clearRemoteShadowCache(email: string): Promise<void> {
  const norm = String(email || '').trim().toLowerCase();
  if (!norm) return;
  const db = await openRemoteShadowDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(REMOTE_SHADOW_STORE, 'readwrite');
      tx.objectStore(REMOTE_SHADOW_STORE).delete(norm);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}


// ============================================================================
// 실시간 기기 페어링 채널 (ghosti:pair:<emailHash>) + 클립보드·모니터캐스트·공간이동·기기상태 즉시전파
// ============================================================================
let activePairChannel: RealtimeChannel | null = null;
let activePairClient: SupabaseClient | null = null;
let activePairSubscribed = false;
let activePairTopic = '';
let activePairReconnectTrigger: (() => void) | null = null;
let activeClipboardPollTimer: number | null = null;
let activeClipboardWorker: Worker | null = null;
let lastObservedOsClipHash = '';
let lastAutoPushedClipHash = '';
let lastAutoPushedAtMs = 0;
const recentRemoteInjectedHashes = new Map<string, number>();
const deliveredRemoteEnvelopeKeys = new Set<string>();
const lastDeliveredRemoteHashBySender = new Map<string, { hash: string; atMs: number }>();
const inflightMailboxPullByEmail = new Map<
  string,
  Promise<{
    ok?: boolean;
    canonicalUserId?: string;
    unchanged?: boolean;
    items?: Array<{
      clipHash: string;
      cipherB64: string;
      ivB64: string;
      senderDeviceId: string;
      senderName: string;
      createdAt: string;
    }>;
  }>
>();
let pendingOsInjectClip: {
  envKey: string;
  item: GhostiSyncedClipItem;
  createdAtMs: number;
} | null = null;
let lastLocalPushTimestampMs = 0;

function buildCanonicalEnvelopeKey(
  senderDeviceId?: string,
  clipHash?: string,
  createdAt?: string
): string {
  const parsedMs = createdAt ? Date.parse(createdAt) : NaN;
  const secTag = Number.isFinite(parsedMs) && parsedMs > 0 ? String(Math.floor(parsedMs / 1000)) : String(createdAt || '');
  return `${senderDeviceId || ''}:${clipHash || ''}:${secTag}`;
}

function isDuplicateBurstFromSameSender(senderDeviceId: string, clipHash: string): boolean {
  if (!senderDeviceId || !clipHash) return false;
  const prev = lastDeliveredRemoteHashBySender.get(senderDeviceId);
  if (!prev) return false;
  return prev.hash === clipHash && Date.now() - prev.atMs < 4000;
}

function recordDeliveredSenderClipHash(senderDeviceId: string, clipHash: string): void {
  if (!senderDeviceId || !clipHash) return;
  if (lastDeliveredRemoteHashBySender.size > 40) {
    lastDeliveredRemoteHashBySender.clear();
  }
  lastDeliveredRemoteHashBySender.set(senderDeviceId, { hash: clipHash, atMs: Date.now() });
}

function isRealtimeChannelActuallyHealthy(): boolean {
  if (!activePairChannel || !activePairSubscribed) return false;
  try {
    const chState = (activePairChannel as unknown as { state?: string }).state;
    if (chState && chState !== 'joined') return false;
    const rt = (activePairClient as unknown as {
      realtime?: { isConnected?: () => boolean; connectionState?: () => string };
    })?.realtime;
    if (typeof rt?.isConnected === 'function' && !rt.isConnected()) return false;
    if (typeof rt?.connectionState === 'function') {
      const conn = rt.connectionState();
      if (conn && conn !== 'open') return false;
    }
  } catch {
    /* ignore */
  }
  return true;
}
let pendingDeviceStatePacket: {
  devices?: GhostiConnectedDeviceDto[];
  entitlement?: GhostiDeviceEntitlementView | null;
  revokedDeviceId?: string;
  senderDeviceId: string;
  updatedAt: number;
} | null = null;
let pendingTeleportPacket: Record<string, unknown> | null = null;
let pendingClipBroadcastPacket: {
  clipHash: string;
  cipherB64: string;
  ivB64: string;
  senderDeviceId: string;
  senderName: string;
  createdAt: string;
} | null = null;
let pendingPhonePushBroadcastPacket: {
  pushId: string;
  clipHash: string;
  cipherB64: string;
  ivB64: string;
  senderDeviceId: string;
  senderName: string;
  createdAt: string;
  createdAtMs: number;
} | null = null;
const SEEN_PHONE_PUSH_IDS_PREFIX = 'ghosti_seen_phone_push_ids_web_v1::';
const deliveredPhonePushIdsMemory = new Set<string>();

function hasPhonePushIdBeenDelivered(pushId: string, email?: string): boolean {
  const clean = (pushId || '').trim();
  if (!clean) return false;
  if (deliveredPhonePushIdsMemory.has(clean)) return true;
  if (typeof window === 'undefined') return false;
  const normEmail = (email || '').trim().toLowerCase();
  if (!normEmail) return false;
  try {
    const raw = localStorage.getItem(`${SEEN_PHONE_PUSH_IDS_PREFIX}${normEmail}`);
    if (!raw) return false;
    const arr = JSON.parse(raw);
    if (Array.isArray(arr) && arr.includes(clean)) {
      deliveredPhonePushIdsMemory.add(clean);
      return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}

function rememberDeliveredPhonePushId(pushId: string, email?: string): void {
  const clean = (pushId || '').trim();
  if (!clean) return;
  deliveredPhonePushIdsMemory.add(clean);
  if (typeof window === 'undefined') return;
  const normEmail = (email || '').trim().toLowerCase();
  if (!normEmail) return;
  try {
    const key = `${SEEN_PHONE_PUSH_IDS_PREFIX}${normEmail}`;
    const prevRaw = localStorage.getItem(key);
    const prevArr = prevRaw ? JSON.parse(prevRaw) : [];
    const merged = Array.from(
      new Set([...(Array.isArray(prevArr) ? prevArr.filter((x) => typeof x === 'string') : []), clean])
    ).slice(-60);
    localStorage.setItem(key, JSON.stringify(merged));
  } catch {
    /* ignore */
  }
}

function saveLastSyncedOsClipHash(hash: string, email?: string): void {
  if (!hash || typeof window === 'undefined') return;
  const normEmail = (
    email ||
    localStorage.getItem('ghosti_hub_user_email') ||
    localStorage.getItem('userEmail') ||
    ''
  )
    .trim()
    .toLowerCase();
  if (!normEmail) return;
  try {
    localStorage.setItem(`${LAST_SYNCED_OS_CLIP_HASH_PREFIX}${normEmail}`, hash);
  } catch {
    /* ignore */
  }
}

function loadLastSyncedOsClipHash(email?: string): string {
  if (typeof window === 'undefined') return '';
  const normEmail = (
    email ||
    localStorage.getItem('ghosti_hub_user_email') ||
    localStorage.getItem('userEmail') ||
    ''
  )
    .trim()
    .toLowerCase();
  if (!normEmail) return '';
  try {
    return (localStorage.getItem(`${LAST_SYNCED_OS_CLIP_HASH_PREFIX}${normEmail}`) || '').trim();
  } catch {
    return '';
  }
}

export function formatAccountBackupSubfolder(explicitEmail?: string): string {
  const raw = (
    explicitEmail ||
    (typeof window !== 'undefined'
      ? localStorage.getItem('ghosti_hub_user_email') || localStorage.getItem('userEmail') || ''
      : '')
  )
    .trim()
    .toLowerCase();
  if (!raw) return '';
  return raw
    .replace(/@/g, '_')
    .replace(/[^a-z0-9._-]+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 64);
}

export function markLocalClipboardSelfInjected(clipHash: string): void {
  if (!clipHash) return;
  recentRemoteInjectedHashes.set(clipHash, Date.now());
  lastObservedOsClipHash = clipHash;
  saveLastSyncedOsClipHash(clipHash);
}

export async function writeTextToLocalOsClipboard(
  text: string,
  clipHash?: string
): Promise<boolean> {
  const clean = (text || '').trim();
  if (!clean) return false;
  const resolvedHash = clipHash || (await sha256HexBrowser(clean));
  // OS 클립보드 쓰기 직전에 Echo-Loop 가드 해시를 먼저 각인하여 역전송 원천 차단
  markLocalClipboardSelfInjected(resolvedHash);

  const ident = getThisDeviceIdentity();
  if (ident.deviceKind === 'pc_master') {
    if (isLocalPcBlockedByOtherAccount()) return false;
    const ownerEmail = (
      typeof window !== 'undefined'
        ? localStorage.getItem('ghosti_hub_user_email') || localStorage.getItem('userEmail') || ''
        : ''
    )
      .trim()
      .toLowerCase();
    if (zCoreBridge.isConnected) {
      try {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const tid = ctrl ? window.setTimeout(() => ctrl.abort(), 2500) : null;
        const res = await fetch(getZCoreUrl('/__sync/clipboard'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: clean, accountEmail: ownerEmail }),
          ...(ctrl ? { signal: ctrl.signal } : {}),
        });
        if (tid !== null) window.clearTimeout(tid);
        if (res.ok) {
          const data = (await res.json().catch(() => ({}))) as { ok?: boolean };
          if (data?.ok !== false) return true;
          return false;
        }
      } catch {
        /* fallback to navigator.clipboard */
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(clean);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  // 모바일(안드로이드·아이폰 네이티브 래퍼 우선 ➔ 모바일 웹 폴백)
  // 네이티브 앱 런타임은 Swift(UIApplication.applicationState == .active)·Android(Activity 활성)에서
  // 직접 정확히 검증하므로 WKWebView의 지연된 document.visibilityState로 조기 차단하지 않습니다.
  if (isCapacitorNativeMobileRuntime()) {
    const nat = await writeNativeMobileClipboardText(clean);
    if (nat.supported) return Boolean(nat.ok);
  }
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
    return false;
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(clean);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

function createVisibilityAwareInterval(intervalMs: number, onTick: () => void): {
  stop: () => void;
} {
  if (typeof window === 'undefined') {
    return { stop: () => {} };
  }
  const safeMs = Math.max(500, intervalMs);
  const timerId = window.setInterval(() => {
    // 크롬 백그라운드 탭 절전(Throttling)을 방해하지 않도록 hidden 상태에서는 깨우지 않음
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    onTick();
  }, safeMs);
  const onWake = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    onTick();
  };
  document.addEventListener('visibilitychange', onWake, { passive: true });
  window.addEventListener('focus', onWake, { passive: true });
  return {
    stop: () => {
      window.clearInterval(timerId);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    },
  };
}

export function broadcastDeviceIntegrationStateUpdate(payload: {
  devices?: GhostiConnectedDeviceDto[];
  entitlement?: GhostiDeviceEntitlementView | null;
  revokedDeviceId?: string;
  mirrorBackupReadyCount?: number;
  mobileSyncCompletedAtMs?: number;
  mobileSyncUploadedCount?: number;
  mobileSyncProgressPct?: number;
  mobileSyncDoneCount?: number;
  mobileSyncTotalCount?: number;
  pcSyncCompletedAtMs?: number;
  p2pSyncTunnelReady?: boolean;
  requestedStrategy?: PrivateSyncStrategy;
  triggerRemoteBackupAtMs?: number;
  photoCleanupLedger?: PhotoCleanupLedgerV1;
}): void {
  const ident = getThisDeviceIdentity();
  const packet = {
    devices: payload.devices,
    entitlement: payload.entitlement,
    ...(payload.revokedDeviceId ? { revokedDeviceId: payload.revokedDeviceId } : {}),
    ...(typeof payload.mirrorBackupReadyCount === 'number'
      ? { mirrorBackupReadyCount: payload.mirrorBackupReadyCount }
      : {}),
    ...(typeof payload.mobileSyncCompletedAtMs === 'number'
      ? { mobileSyncCompletedAtMs: payload.mobileSyncCompletedAtMs }
      : {}),
    ...(typeof payload.mobileSyncUploadedCount === 'number'
      ? { mobileSyncUploadedCount: payload.mobileSyncUploadedCount }
      : {}),
    ...(typeof payload.mobileSyncProgressPct === 'number'
      ? { mobileSyncProgressPct: payload.mobileSyncProgressPct }
      : {}),
    ...(typeof payload.mobileSyncDoneCount === 'number'
      ? { mobileSyncDoneCount: payload.mobileSyncDoneCount }
      : {}),
    ...(typeof payload.mobileSyncTotalCount === 'number'
      ? { mobileSyncTotalCount: payload.mobileSyncTotalCount }
      : {}),
    ...(typeof payload.pcSyncCompletedAtMs === 'number'
      ? { pcSyncCompletedAtMs: payload.pcSyncCompletedAtMs }
      : {}),
    ...(payload.p2pSyncTunnelReady ? { p2pSyncTunnelReady: true } : {}),
    ...(payload.requestedStrategy ? { requestedStrategy: payload.requestedStrategy } : {}),
    ...(typeof payload.triggerRemoteBackupAtMs === 'number'
      ? { triggerRemoteBackupAtMs: payload.triggerRemoteBackupAtMs }
      : {}),
    ...(payload.photoCleanupLedger ? { photoCleanupLedger: payload.photoCleanupLedger } : {}),
    senderDeviceId: ident.deviceId,
    updatedAt: Date.now(),
  };
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(DEVICE_SYNC_BROADCAST_CHANNEL);
      bc.postMessage({ type: 'DEVICE_STATE_UPDATED', payload: packet });
      bc.close();
    }
  } catch {
    /* ignore */
  }
  if (activePairChannel && activePairSubscribed) {
    pendingDeviceStatePacket = null;
    void activePairChannel.send({
      type: 'broadcast',
      event: 'DEVICE_STATE_UPDATED',
      payload: packet,
    });
  } else {
    pendingDeviceStatePacket = packet;
  }
}

export async function pushCrossDeviceClipboardText(opts: {
  text: string;
  email: string;
  userId: string;
  isAutoOsCapture?: boolean;
  allowBypassEchoGuard?: boolean;
}): Promise<{ ok: boolean; item?: GhostiSyncedClipItem; skippedDuplicate?: boolean }> {
  const cleanText = (opts.text || '').trim();
  const normEmail = (opts.email || '').trim().toLowerCase();
  if (!cleanText || !normEmail || !opts.userId || !hasAuthenticatedHubAccountSession()) {
    return { ok: false };
  }
  if (thisDeviceRevokedLocally) {
    return { ok: false };
  }
  loadDeliveredEnvelopesOnce(normEmail);
  const clipHash = await sha256HexBrowser(cleanText);
  const nowMs = Date.now();

  // 타 기기에서 방금 수신해 내 OS 클립보드에 주입한 텍스트는 절대 역전송(Echo-Loop)하지 않음 (사용자가 수동 버튼/입력으로 명시 전송한 경우만 예외)
  if (!opts.allowBypassEchoGuard) {
    const injectedAt = recentRemoteInjectedHashes.get(clipHash);
    if (injectedAt && nowMs - injectedAt < 60_000) {
      lastObservedOsClipHash = clipHash;
      return { ok: true, skippedDuplicate: true };
    }
  }

  // 단일 Ctrl+C 시 copy 이벤트와 백그라운드 워커 폴링이 동시에 감지할 때 1.5초 중복 발송만 방지 (사용자가 재복사한 경우는 정상 전송 허용)
  if (opts.isAutoOsCapture && clipHash === lastAutoPushedClipHash && nowMs - lastAutoPushedAtMs < 1500) {
    return { ok: true, skippedDuplicate: true };
  }
  lastAutoPushedClipHash = clipHash;
  lastAutoPushedAtMs = nowMs;
  lastObservedOsClipHash = clipHash;
  saveLastSyncedOsClipHash(clipHash, normEmail);
  lastLocalPushTimestampMs = nowMs;

  const ident = getThisDeviceIdentity(normEmail);
  const encrypted = await encryptClipboardE2ee(cleanText, normEmail, opts.userId);
  const nowIso = new Date(nowMs).toISOString();
  const broadcastPayload = {
    clipHash: encrypted.clipHash,
    cipherB64: encrypted.cipherB64,
    ivB64: encrypted.ivB64,
    senderDeviceId: ident.deviceId,
    senderName: ident.displayName,
    createdAt: nowIso,
  };

  const item: GhostiSyncedClipItem = {
    clipHash: encrypted.clipHash,
    text: cleanText,
    senderDeviceId: ident.deviceId,
    senderName: `${ident.displayName} (발신)`,
    createdAt: nowIso,
    encryptedE2ee: true,
  };
  const nextList = pruneSyncedClipsToSevenDays([
    item,
    ...loadCachedSyncedClips(normEmail).filter((c) => c.clipHash !== item.clipHash),
  ]);
  saveCachedSyncedClips(nextList, normEmail);
  if (isCapacitorNativeMobileRuntime()) {
    void syncSharedNativeClipboardHistory(nextList);
  }

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(DEVICE_SYNC_BROADCAST_CHANNEL);
      bc.postMessage({ type: 'LOCAL_CLIP_SYNCED', payload: item });
      bc.close();
    }
  } catch {
    /* ignore */
  }

  // 1) 온라인 기기로 0.05초 즉시 Realtime 브로드캐스트 (실제 소켓 연결 상태를 확인하고 끊겼으면 즉시 재연결)
  const isRealtimeReady = isRealtimeChannelActuallyHealthy();
  const realtimeSendPromise = isRealtimeReady
    ? activePairChannel!.send({
        type: 'broadcast',
        event: 'E2EE_CLIPBOARD_PUSH',
        payload: broadcastPayload,
      })
    : (() => {
        activePairSubscribed = false;
        pendingClipBroadcastPacket = broadcastPayload;
        if (activePairReconnectTrigger) {
          activePairReconnectTrigger();
        }
        return Promise.resolve('queued');
      })();

  // 2) 오프라인/백그라운드 기기를 위한 7일(168시간) 지연 E2EE 암호화 우체통 병렬 보관 (서버 평문 열람 0% 불가)
  const mailboxPersistPromise = callGhostiServerBridge<{
    count?: number;
    canonicalUserId?: string;
  }>('device_push_e2ee_clip', broadcastPayload, { keepalive: true })
    .then((res) => {
      if (res?.ok && res.canonicalUserId) {
        saveCanonicalE2eeUid(normEmail, res.canonicalUserId);
      }
      return res;
    })
    .catch(() => ({ ok: false }));

  // PC에서 Realtime이 실제 정상 연결이면 ~50ms 브로드캐스트 확인 즉시 반환하고 우체통은 비차단 저장.
  // 모바일은 사용자가 바로 다른 앱으로 전환할 수 있어 우체통 저장 완료까지 보장하고, Realtime 전송 실패 시 즉시 재연결 트리거.
  if (isRealtimeReady) {
    const rtStatus = await Promise.race([
      realtimeSendPromise.catch(() => 'error'),
      new Promise<string>((resolve) => window.setTimeout(() => resolve('timeout'), 650)),
    ]);
    if (rtStatus === 'ok') {
      if (ident.deviceKind === 'mobile') {
        await Promise.race([
          mailboxPersistPromise,
          new Promise((resolve) => window.setTimeout(resolve, 1800)),
        ]);
      } else {
        void mailboxPersistPromise;
      }
      return { ok: true, item };
    }
    // 실제 소켓이 백그라운드에서 죽어있었던 경우 즉시 상태 리셋 + 재연결
    activePairSubscribed = false;
    pendingClipBroadcastPacket = broadcastPayload;
    if (activePairReconnectTrigger) {
      activePairReconnectTrigger();
    }
  }

  const [, bridgeRes] = await Promise.all([
    realtimeSendPromise.catch(() => 'error'),
    mailboxPersistPromise,
  ]);

  return { ok: Boolean(bridgeRes?.ok || isRealtimeReady), item };
}

export interface GhostiDirectPhotoDropItem {
  dropId: string;
  fileName: string;
  mimeType?: string;
  signedDownloadUrl: string;
  senderDeviceId?: string;
  senderName?: string;
  createdAtMs?: number;
}

export async function pullRecentDirectPhotoToPc(): Promise<GhostiDirectPhotoDropItem | null> {
  if (!hasAuthenticatedHubAccountSession() || thisDeviceRevokedLocally) return null;
  const ident = getThisDeviceIdentity();
  if (ident.deviceKind !== 'pc_master') return null;
  const res = await callGhostiServerBridge<{ item?: GhostiDirectPhotoDropItem | null }>(
    'device_pull_photo_to_pc',
    {
      sinceMs: Date.now() - 10 * 60 * 1000,
      callerDeviceId: ident.deviceId,
    }
  );
  if (!res.ok || !res.item || !res.item.dropId || !res.item.signedDownloadUrl) {
    return null;
  }
  return res.item;
}

/**
 * [PC ➔ 폰 명시적 선택 전송 (`4. 내 기기 통합` 웹 화면 `[📱 폰으로 보내기]` 1클릭 ➔ 폰 푸시 알림 1건 + `[📋 복사]` 1탭)]
 * - 평소 PC Ctrl+C 시에는 폰 알림을 전혀 울리지 않으며(0건), 사용자가 `4. 내 기기 통합` 화면에서 `[📱 폰으로 보내기]`를 눌렀을 때만
 *   단 1건의 암호화 푸시 알림을 발송하여 앱을 열지 않고 `[📋 복사]` 1탭으로 즉시 붙여넣기하게 합니다.
 */
let lastRegisteredNativePushKey = '';

export async function registerNativeMobilePushToken(rawToken: string): Promise<boolean> {
  if (!isCapacitorNativeMobileRuntime()) return false;
  const cleanToken = (rawToken || '').trim();
  if (!cleanToken || !hasAuthenticatedHubAccountSession() || thisDeviceRevokedLocally) {
    return false;
  }
  const ident = getThisDeviceIdentity();
  const plat = ident.platform === 'ios' ? 'ios' : ident.platform === 'android' ? 'android' : '';
  if (!plat) return false;
  const dedupeKey = `${plat}:${ident.deviceId}:${cleanToken}`;
  if (lastRegisteredNativePushKey === dedupeKey) return true;

  const res = await callGhostiServerBridge<{ tokenCount?: number }>('device_register_push_token', {
    pushToken: cleanToken,
    platform: plat,
    deviceId: ident.deviceId,
    apnsEnv: 'production',
    appVersion: '1.0.130',
  });
  if (res.ok) {
    lastRegisteredNativePushKey = dedupeKey;
    // [MerlinHub 중앙 관제 연동] 전사 모바일 백그라운드 푸시 허브 게이트웨이 동시 비동기 등록
    void registerHubPushToken({
      pushToken: cleanToken,
      platform: plat,
      deviceId: ident.deviceId,
      apnsEnv: 'production',
      appVersion: '1.0.130',
    }).catch(() => {
      /* non-blocking hub registration */
    });
    return true;
  }
  return false;
}

if (typeof window !== 'undefined') {
  window.addEventListener('ghostiNativePushToken', (ev) => {
    const detail = (ev as CustomEvent<{ token?: string }>)?.detail;
    const tok = (detail?.token || '').trim();
    if (tok) {
      void registerNativeMobilePushToken(tok);
    }
  });
}

export async function sendClipToPhonePush(opts: {
  text: string;
  email: string;
  userId: string;
}): Promise<{ ok: boolean; pushId?: string; item?: GhostiSyncedClipItem }> {
  const cleanText = (opts.text || '').trim();
  const normEmail = (opts.email || '').trim().toLowerCase();
  if (!cleanText || !normEmail || !opts.userId || !hasAuthenticatedHubAccountSession()) {
    return { ok: false };
  }
  if (thisDeviceRevokedLocally) {
    return { ok: false };
  }
  const ident = getThisDeviceIdentity(normEmail);
  const encrypted = await encryptClipboardE2ee(cleanText, normEmail, opts.userId);
  const nowIso = new Date().toISOString();

  const previewText = cleanText.replace(/\s+/g, ' ').slice(0, 72);
  const res = await callGhostiServerBridge<{
    pushId?: string;
    createdAt?: string;
    canonicalUserId?: string;
  }>('device_send_clip_to_phone_push', {
    clipHash: encrypted.clipHash,
    cipherB64: encrypted.cipherB64,
    ivB64: encrypted.ivB64,
    previewText,
    senderDeviceId: ident.deviceId,
    senderName: ident.displayName,
    createdAt: nowIso,
  });

  if (!res.ok) {
    return { ok: false };
  }
  if (res.canonicalUserId) {
    saveCanonicalE2eeUid(normEmail, res.canonicalUserId);
  }
  const effectivePushId = String(res.pushId || `pp_${Date.now()}`);
  const effectiveCreatedAt = res.createdAt || nowIso;
  const directPushPacket = {
    pushId: effectivePushId,
    clipHash: encrypted.clipHash,
    cipherB64: encrypted.cipherB64,
    ivB64: encrypted.ivB64,
    senderDeviceId: ident.deviceId,
    senderName: ident.displayName,
    createdAt: effectiveCreatedAt,
    createdAtMs: Date.parse(effectiveCreatedAt) || Date.now(),
  };

  // PC에서 이미 열려 있는 Supabase Realtime WebSocket으로도 35ms 내 직통 브로드캐스트 병행 (서버 우체통 pushId와 100% 동일하여 중복 알림 0건)
  if (isRealtimeChannelActuallyHealthy() && activePairChannel) {
    void activePairChannel
      .send({
        type: 'broadcast',
        event: 'PC_TO_PHONE_CLIP_PUSH',
        payload: directPushPacket,
      })
      .catch(() => {
        pendingPhonePushBroadcastPacket = directPushPacket;
        activePairReconnectTrigger?.();
      });
  } else {
    pendingPhonePushBroadcastPacket = directPushPacket;
    activePairReconnectTrigger?.();
  }

  const item: GhostiSyncedClipItem = {
    clipHash: encrypted.clipHash,
    text: cleanText,
    senderDeviceId: ident.deviceId,
    senderName: `${ident.displayName} (폰 전송)`,
    createdAt: effectiveCreatedAt,
    encryptedE2ee: true,
  };
  const nextList = pruneSyncedClipsToSevenDays([
    item,
    ...loadCachedSyncedClips(normEmail).filter((c) => c.clipHash !== item.clipHash),
  ]);
  saveCachedSyncedClips(nextList, normEmail);
  return { ok: true, pushId: effectivePushId, item };
}

let inflightPhonePushInboxPull = false;

export async function pullPendingPhonePushInboxToMobile(opts: {
  email: string;
  userId: string;
}): Promise<void> {
  if (!isCapacitorNativeMobileRuntime() || inflightPhonePushInboxPull || thisDeviceRevokedLocally) {
    return;
  }
  const normEmail = (opts.email || '').trim().toLowerCase();
  if (!normEmail || !opts.userId || !hasAuthenticatedHubAccountSession()) return;
  const ident = getThisDeviceIdentity(normEmail);
  if (ident.deviceKind !== 'mobile') return;

  inflightPhonePushInboxPull = true;
  try {
    const res = await callGhostiServerBridge<{
      canonicalUserId?: string;
      items?: Array<{
        pushId: string;
        cipherB64: string;
        ivB64: string;
        senderDeviceId?: string;
        senderName?: string;
        createdAtMs?: number;
      }>;
    }>('device_pull_phone_push_inbox', {
      sinceMs: Date.now() - 10 * 60 * 1000,
      callerDeviceId: ident.deviceId,
    });
    if (!res.ok || !Array.isArray(res.items) || res.items.length === 0) return;
    if (res.canonicalUserId) {
      saveCanonicalE2eeUid(normEmail, res.canonicalUserId);
    }
    const extraUids = res.canonicalUserId ? [res.canonicalUserId] : undefined;
    for (const entry of [...res.items].reverse()) {
      const pushId = String(entry?.pushId || '').trim();
      if (!pushId || hasPhonePushIdBeenDelivered(pushId, normEmail)) continue;
      if (entry.senderDeviceId && entry.senderDeviceId === ident.deviceId) continue;
      const plain = await decryptClipboardE2ee(
        String(entry.cipherB64 || ''),
        String(entry.ivB64 || ''),
        normEmail,
        opts.userId,
        extraUids
      );
      if (!plain || !plain.trim()) continue;
      rememberDeliveredPhonePushId(pushId, normEmail);
      await triggerNativePcClipPushNotification(
        pushId,
        plain.trim(),
        String(entry.senderName || '내 PC')
      );
    }
  } catch {
    /* native poller also handles fallback */
  } finally {
    inflightPhonePushInboxPull = false;
  }
}

export async function pullDelayedE2eeClipboardMailbox(opts: {
  email: string;
  userId: string;
  injectToOsClipboard?: boolean;
}): Promise<{ items: GhostiSyncedClipItem[]; newlyDeliveredExternal: GhostiSyncedClipItem | null }> {
  const normEmail = (opts.email || '').trim().toLowerCase();
  if (!normEmail || !opts.userId || !hasAuthenticatedHubAccountSession()) {
    return { items: loadCachedSyncedClips(normEmail), newlyDeliveredExternal: null };
  }
  loadDeliveredEnvelopesOnce(normEmail);
  const ident = getThisDeviceIdentity(normEmail);
  const cachedClips = loadCachedSyncedClips(normEmail);
  let inflight = inflightMailboxPullByEmail.get(normEmail);
  if (!inflight) {
    inflight = callGhostiServerBridge<{
      canonicalUserId?: string;
      unchanged?: boolean;
      items?: Array<{
        clipHash: string;
        cipherB64: string;
        ivB64: string;
        senderDeviceId: string;
        senderName: string;
        createdAt: string;
      }>;
    }>('device_pull_e2ee_clips', {
      knownTopClipHash: cachedClips[0]?.clipHash || '',
      knownCount: cachedClips.length,
    }).finally(() => {
      inflightMailboxPullByEmail.delete(normEmail);
    });
    inflightMailboxPullByEmail.set(normEmail, inflight);
  }
  const res = await inflight;

  if (res.ok && res.unchanged) {
    if (res.canonicalUserId) {
      saveCanonicalE2eeUid(normEmail, res.canonicalUserId);
    }
    return { items: cachedClips, newlyDeliveredExternal: null };
  }

  if (!res.ok || !Array.isArray(res.items)) {
    return { items: cachedClips, newlyDeliveredExternal: null };
  }

  if (res.canonicalUserId) {
    saveCanonicalE2eeUid(normEmail, res.canonicalUserId);
  }
  const extraUids = res.canonicalUserId ? [res.canonicalUserId] : undefined;
  const decryptedList: GhostiSyncedClipItem[] = [];
  let newestExternalItem: GhostiSyncedClipItem | null = null;
  let newestExternalEnvKey = '';

  for (const env of res.items) {
    if (!env?.cipherB64 || !env?.ivB64) continue;
    const plain = await decryptClipboardE2ee(
      env.cipherB64,
      env.ivB64,
      normEmail,
      opts.userId,
      extraUids
    );
    if (!plain) continue;
    const resolvedHash = env.clipHash || (await sha256HexBrowser(plain));
    const isFromOtherDevice = Boolean(env.senderDeviceId && env.senderDeviceId !== ident.deviceId);
    const itemObj: GhostiSyncedClipItem = {
      clipHash: resolvedHash,
      text: plain,
      senderDeviceId: env.senderDeviceId,
      senderName: isFromOtherDevice
        ? env.senderName || '연결된 내 기기'
        : `${env.senderName || ident.displayName} (발신)`,
      createdAt: env.createdAt,
      encryptedE2ee: true,
    };
    const envKey = buildCanonicalEnvelopeKey(env.senderDeviceId, resolvedHash, env.createdAt);
    if (isFromOtherDevice && !deliveredRemoteEnvelopeKeys.has(envKey)) {
      if (isDuplicateBurstFromSameSender(env.senderDeviceId, resolvedHash)) {
        rememberDeliveredEnvelope(envKey, normEmail);
      } else if (!newestExternalItem) {
        newestExternalItem = itemObj;
        newestExternalEnvKey = envKey;
      } else {
        rememberDeliveredEnvelope(envKey, normEmail);
      }
    }
    decryptedList.push(itemObj);
  }

  // 타 기기에서 새로 도착한 최신 클립보드를 내 OS 클립보드에 1회 자동 주입 (Echo-Loop 원천 차단)
  // 주의: 모바일(Android 포커스 직전·iOS .inactive 전환 애니메이션 중)에서 OS 주입이 실패한 경우에는
  // 절대 봉투를 완료 각인하거나 도착 토스트를 조기 소진하지 않고 pendingOsInjectClip에 보관하여 포커스 확보 즉시 주입+토스트를 함께 실행합니다!
  let confirmedDeliveredExternal: GhostiSyncedClipItem | null = null;
  if (newestExternalItem && newestExternalEnvKey) {
    const createdMs = Date.parse(newestExternalItem.createdAt || '') || Date.now();
    const isFresh = Date.now() - createdMs <= 10 * 60 * 1000;
    const justPushedLocallyNow =
      lastLocalPushTimestampMs > 0 && Date.now() - lastLocalPushTimestampMs < 2200;
    if (!isFresh || justPushedLocallyNow) {
      rememberDeliveredEnvelope(newestExternalEnvKey, normEmail);
    } else if (opts.injectToOsClipboard) {
      if (!osInjectedEnvelopeKeys.has(newestExternalEnvKey)) {
        const injected = await writeTextToLocalOsClipboard(
          newestExternalItem.text,
          newestExternalItem.clipHash
        );
        if (injected) {
          osInjectedEnvelopeKeys.add(newestExternalEnvKey);
          rememberDeliveredEnvelope(newestExternalEnvKey, normEmail);
          recordDeliveredSenderClipHash(
            newestExternalItem.senderDeviceId,
            newestExternalItem.clipHash
          );
          if (pendingOsInjectClip?.envKey === newestExternalEnvKey) {
            pendingOsInjectClip = null;
          }
          confirmedDeliveredExternal = newestExternalItem;
        } else {
          pendingOsInjectClip = {
            envKey: newestExternalEnvKey,
            item: newestExternalItem,
            createdAtMs: createdMs,
          };
          if (ident.deviceKind === 'pc_master') {
            confirmedDeliveredExternal = newestExternalItem;
          }
        }
      } else {
        rememberDeliveredEnvelope(newestExternalEnvKey, normEmail);
      }
    } else if (!osInjectedEnvelopeKeys.has(newestExternalEnvKey)) {
      pendingOsInjectClip = {
        envKey: newestExternalEnvKey,
        item: newestExternalItem,
        createdAtMs: createdMs,
      };
    }
  }

  if (decryptedList.length > 0) {
    saveCachedSyncedClips(decryptedList, normEmail);
    if (isCapacitorNativeMobileRuntime()) {
      void syncSharedNativeClipboardHistory(decryptedList);
    }
  }
  return { items: decryptedList, newlyDeliveredExternal: confirmedDeliveredExternal };
}

export function clearPcZCoreClipboardAuthContext(): void {
  if (typeof window === 'undefined') return;
  try {
    void fetch(getZCoreUrl('/__sync/auth-context'), {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clear: true }),
    }).catch(() => {});
  } catch {
    /* ignore */
  }
}

export async function readCurrentOsClipboardForDevice(opts?: {
  isUserGesture?: boolean;
  isBaselineOnly?: boolean;
}): Promise<{
  text: string;
  clipHash?: string;
  isSelfInjected?: boolean;
  unchanged?: boolean;
  seqNum?: number;
  nativeDirectActive?: boolean;
  lastNativePushedHash?: string;
  recentNativePushed?: Array<{
    clipHash: string;
    text: string;
    senderDeviceId?: string;
    senderName?: string;
    createdAt?: string;
  }>;
  source: 'zcore' | 'native_mobile' | 'web_clipboard' | 'none';
}> {
  const ident = getThisDeviceIdentity();

  if (ident.deviceKind === 'pc_master') {
    if (isLocalPcBlockedByOtherAccount()) {
      return { text: '', source: 'none' };
    }
    const ownerEmail = (
      typeof window !== 'undefined'
        ? localStorage.getItem('ghosti_hub_user_email') || localStorage.getItem('userEmail') || ''
        : ''
    )
      .trim()
      .toLowerCase();
    if (zCoreBridge.isConnected) {
      try {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const tid = ctrl ? window.setTimeout(() => ctrl.abort(), 2200) : null;
        const clipUrl = ownerEmail
          ? `${getZCoreUrl('/__sync/clipboard')}?email=${encodeURIComponent(ownerEmail)}`
          : getZCoreUrl('/__sync/clipboard');
        const res = await fetch(
          clipUrl,
          ctrl ? { signal: ctrl.signal } : undefined
        );
        if (tid !== null) window.clearTimeout(tid);
        if (res.ok) {
          const data = (await res.json()) as {
            ok?: boolean;
            text?: string;
            clipHash?: string;
            sha256?: string;
            isSelfInjected?: boolean;
            seqNum?: number;
            nativeDirectActive?: boolean;
            lastNativePushedHash?: string;
            recentNativePushed?: Array<{
              clipHash: string;
              text: string;
              senderDeviceId?: string;
              senderName?: string;
              createdAt?: string;
            }>;
          };
          if (data?.ok) {
            return {
              text: (data.text || '').trim(),
              clipHash: data.clipHash || data.sha256 || undefined,
              isSelfInjected: Boolean(data.isSelfInjected),
              seqNum: typeof data.seqNum === 'number' ? data.seqNum : undefined,
              nativeDirectActive: Boolean(data.nativeDirectActive),
              lastNativePushedHash: data.lastNativePushedHash || undefined,
              recentNativePushed: Array.isArray(data.recentNativePushed)
                ? data.recentNativePushed
                : undefined,
              source: 'zcore',
            };
          }
        }
      } catch {
        /* fallback to web clipboard below */
      }
    }

    // Z-코어 미연결 PC에서도 브라우저 포커스·복사·수동 버튼 시 navigator.clipboard.readText() 폴백 지원
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard?.readText &&
      (opts?.isUserGesture || (typeof document !== 'undefined' && document.hasFocus()))
    ) {
      try {
        const raw = (await navigator.clipboard.readText()).trim();
        return { text: raw, source: 'web_clipboard' };
      } catch {
        /* permission not granted */
      }
    }
    return { text: '', source: 'none' };
  }

  // 모바일(안드로이드·아이폰 네이티브 래퍼 우선 ➔ 모바일 웹 폴백)
  // iOS는 UIPasteboard.general.string / navigator.clipboard.readText() 호출 시
  // OS가 "'귀신같이'이(가) 다른 앱에서 붙여넣으려고 함" 권한 팝업을 띄우므로 iOS에서는 자동 클립보드 읽기를 영구 차단합니다.
  if (ident.platform === 'ios') {
    return { text: '', source: 'none' };
  }
  if (isCapacitorNativeMobileRuntime()) {
    const nat = await readNativeMobileClipboardText(
      Boolean(opts?.isUserGesture),
      Boolean(opts?.isBaselineOnly)
    );
    if (nat.supported && nat.ok) {
      return {
        text: nat.text,
        clipHash: nat.clipHash,
        isSelfInjected: Boolean(nat.isSelfInjected),
        unchanged: Boolean(nat.unchanged),
        source: 'native_mobile',
      };
    }
  }

  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard?.readText &&
    (opts?.isUserGesture || (typeof document !== 'undefined' && document.hasFocus()))
  ) {
    try {
      const raw = (await navigator.clipboard.readText()).trim();
      return { text: raw, source: 'web_clipboard' };
    } catch {
      /* browser requires explicit user gesture */
    }
  }
  return { text: '', source: 'none' };
}

export async function captureAndPushCurrentOsClipboard(opts: {
  email: string;
  userId: string;
  isUserGesture?: boolean;
  isBaselineOnly?: boolean;
}): Promise<{
  ok: boolean;
  item?: GhostiSyncedClipItem;
  reason?: 'EMPTY' | 'UNCHANGED' | 'SELF_INJECTED' | 'PERMISSION_NEEDED' | 'FAILED';
}> {
  const normEmail = (opts.email || '').trim().toLowerCase();
  if (!normEmail || !opts.userId || !hasAuthenticatedHubAccountSession()) {
    return { ok: false, reason: 'FAILED' };
  }
  const read = await readCurrentOsClipboardForDevice({
    isUserGesture: opts.isUserGesture,
    isBaselineOnly: opts.isBaselineOnly,
  });
  if (read.source === 'none') {
    return { ok: false, reason: 'PERMISSION_NEEDED' };
  }
  if (read.unchanged) {
    return { ok: false, reason: 'UNCHANGED' };
  }
  const clean = (read.text || '').trim();
  if (!clean || clean.length > 32000) {
    if (opts.isBaselineOnly) lastObservedOsClipHash = '';
    return { ok: false, reason: 'EMPTY' };
  }
  const h = read.clipHash || (await sha256HexBrowser(clean));
  if (opts.isBaselineOnly) {
    if (!lastObservedOsClipHash) {
      lastObservedOsClipHash = h;
    }
    return { ok: false, reason: 'UNCHANGED' };
  }

  if (!opts.isUserGesture) {
    const injectedAt = recentRemoteInjectedHashes.get(h);
    const isWithinEchoWindow = Boolean(injectedAt && Date.now() - injectedAt < 60_000);
    if (isWithinEchoWindow) {
      lastObservedOsClipHash = h;
      return { ok: false, reason: 'SELF_INJECTED' };
    }
    if (read.isSelfInjected) {
      // 신형 Z-코어(seqNum 포함) 및 네이티브 모바일은 시퀀스/60초 가드가 정확하므로 즉시 Echo 차단.
      // 구형 Z-코어(seqNum 미포함)는 60초 경과 후 사용자가 다른 글을 복사했다가 재복사한 경우 허용.
      const isLegacyLatched = read.source === 'zcore' && read.seqNum === undefined;
      if (!isLegacyLatched || !lastObservedOsClipHash || h === lastObservedOsClipHash) {
        lastObservedOsClipHash = h;
        return { ok: false, reason: 'SELF_INJECTED' };
      }
    }
    if (h === lastObservedOsClipHash) {
      return { ok: false, reason: 'UNCHANGED' };
    }
  }

  if (read.source === 'zcore' && Array.isArray(read.recentNativePushed) && read.recentNativePushed.length > 0) {
    const existing = loadCachedSyncedClips(normEmail);
    const existingHashes = new Set(existing.map((c) => c.clipHash));
    const newlyAdded: GhostiSyncedClipItem[] = [];
    for (const np of read.recentNativePushed) {
      const npText = (np?.text || '').trim();
      const npHash = (np?.clipHash || '').trim();
      if (!npText || !npHash || existingHashes.has(npHash)) continue;
      existingHashes.add(npHash);
      newlyAdded.push({
        clipHash: npHash,
        text: npText,
        senderDeviceId: np.senderDeviceId || getThisDeviceIdentity(normEmail).deviceId,
        senderName: np.senderName || `${getThisDeviceIdentity(normEmail).displayName} (발신)`,
        createdAt: np.createdAt || new Date().toISOString(),
        encryptedE2ee: true,
      });
    }
    if (newlyAdded.length > 0) {
      saveCachedSyncedClips(pruneSyncedClipsToSevenDays([...newlyAdded, ...existing]), normEmail);
    }
  }

  lastObservedOsClipHash = h;

  // [PC Z-코어 v2.9.20+ 직통 배치 발송 단일화 & Realtime 보조]:
  // Z-코어 네이티브 데몬(nativeDirectActive=true)이 이미 0.12초 주기로 OS 클립보드를 배치 직통 발송하고 있으므로,
  // 크롬 워커가 Z-코어보다 수 ms 먼저 읽더라도 중복 HTTP 쓰기 경쟁(덮어쓰기 레이스)을 일으키지 않고 WebSocket 즉시 전파만 보조합니다.
  if (
    !opts.isUserGesture &&
    read.source === 'zcore' &&
    read.nativeDirectActive
  ) {
    saveLastSyncedOsClipHash(h, normEmail);
    lastLocalPushTimestampMs = Date.now();
    const ident = getThisDeviceIdentity(normEmail);
    const matchedNative = read.recentNativePushed?.find((x) => x.clipHash === h);
    const createdIso = matchedNative?.createdAt || new Date().toISOString();
    const item: GhostiSyncedClipItem = {
      clipHash: h,
      text: clean,
      senderDeviceId: ident.deviceId,
      senderName: `${ident.displayName} (발신)`,
      createdAt: createdIso,
      encryptedE2ee: true,
    };
    if (isRealtimeChannelActuallyHealthy() && activePairChannel) {
      void encryptClipboardE2ee(clean, normEmail, opts.userId)
        .then((enc) => {
          void activePairChannel?.send({
            type: 'broadcast',
            event: 'E2EE_CLIPBOARD_PUSH',
            payload: {
              clipHash: enc.clipHash,
              cipherB64: enc.cipherB64,
              ivB64: enc.ivB64,
              senderDeviceId: ident.deviceId,
              senderName: ident.displayName,
              createdAt: createdIso,
            },
          });
        })
        .catch(() => {});
    }
    return { ok: true, item };
  }

  const pushed = await pushCrossDeviceClipboardText({
    text: clean,
    email: normEmail,
    userId: opts.userId,
    isAutoOsCapture: !opts.isUserGesture,
    allowBypassEchoGuard: Boolean(opts.isUserGesture),
  });
  if (!pushed.ok || !pushed.item) {
    return { ok: false, reason: 'FAILED' };
  }
  return { ok: true, item: pushed.item };
}

export function broadcastRemoteMonitorCast(packet: RemoteMonitorCastPacket): void {
  // [SSOT v5.3] 고스트 캐스트는 평생 무료 마중물 개방
  if (!activePairChannel || thisDeviceRevokedLocally) return;
  void activePairChannel.send({
    type: 'broadcast',
    event: 'MONITOR_CAST_REMOTE',
    payload: packet,
  });
}

export function pushTeleportPhotoToPcVanguard(opts: {
  fileName: string;
  ocrText: string;
  summary?: string;
  thumbWebpBase64?: string;
  chips?: string[];
}): boolean {
  if (!isCurrentAccountSyncUnlocked()) return false;
  const ident = getThisDeviceIdentity();
  const cleanFileName = (opts.fileName || '스마트폰 사진').trim();
  const cleanOcr = (opts.ocrText || '').trim();
  const cleanSummary = (opts.summary || `[모바일 전송] ${cleanFileName}`).trim();
  const fullText = cleanOcr || cleanSummary;
  const payload: Record<string, unknown> = {
    file_name: cleanFileName,
    fileName: cleanFileName,
    ocr_text: fullText,
    fullText,
    summary: cleanSummary,
    source_device: ident.displayName,
    sourceDevice: ident.displayName,
    senderDeviceId: ident.deviceId,
    ...(opts.thumbWebpBase64 ? { thumbWebpBase64: opts.thumbWebpBase64 } : {}),
    ...(Array.isArray(opts.chips) && opts.chips.length > 0 ? { chips: opts.chips.slice(0, 24) } : {}),
    sent_at: new Date().toISOString(),
  };
  if (activePairChannel && activePairSubscribed) {
    pendingTeleportPacket = null;
    void activePairChannel.send({
      type: 'broadcast',
      event: 'TELEPORT_OCR_VANGUARD',
      payload,
    });
    return true;
  }
  pendingTeleportPacket = payload;
  if (activePairReconnectTrigger) {
    activePairReconnectTrigger();
  }
  return Boolean(activePairChannel);
}

function encodeCanvasShadowViewThumb(img: HTMLImageElement): string | undefined {
  // [SSOT v5.3] 35~50KB WebP (장변 720~800px) — 모바일/PC 전체화면 열람 시 카톡 압축본 수준 선명도 확보
  // Base64 Data URL 길이 <= 72,000자 ≈ 바이너리 약 52KB 이하
  const MAX_DATA_URL_LEN = 72_000;
  const attempts: Array<{ maxSide: number; quality: number }> = [
    { maxSide: 780, quality: 0.76 },
    { maxSide: 720, quality: 0.66 },
    { maxSide: 640, quality: 0.56 },
    { maxSide: 520, quality: 0.48 },
  ];
  for (const { maxSide, quality } of attempts) {
    const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round((img.width || 720) * scale));
    const h = Math.max(1, Math.round((img.height || 540) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(img, 0, 0, w, h);
    try {
      const webp = canvas.toDataURL('image/webp', quality);
      if (webp.startsWith('data:image/webp') && webp.length <= MAX_DATA_URL_LEN) {
        return webp;
      }
    } catch {
      /* fallback to jpeg */
    }
    try {
      // iOS Safari/WKWebView WebP 인코딩 미지원 폴백
      const jpeg = canvas.toDataURL('image/jpeg', quality);
      if (jpeg.startsWith('data:image/jpeg') && jpeg.length <= MAX_DATA_URL_LEN) {
        return jpeg;
      }
    } catch {
      /* try smaller dimensions */
    }
  }
  return undefined;
}

export async function tryMakeShadowViewThumbDataUrl(srcUrl?: string): Promise<string | undefined> {
  if (!srcUrl || typeof document === 'undefined') return undefined;
  // 이미 720~800px 급 선명 섀도우 Data URL(24KB~72KB)이라면 재인코딩 없이 그대로 재사용
  if (srcUrl.startsWith('data:image/') && srcUrl.length >= 24_000 && srcUrl.length <= 72_000) {
    return srcUrl;
  }
  const loadOnce = (useCors: boolean) =>
    new Promise<string | undefined>((resolve) => {
      const img = new Image();
      if (useCors && !srcUrl.startsWith('data:') && !srcUrl.startsWith('blob:')) {
        img.crossOrigin = 'anonymous';
      }
      const timeout = window.setTimeout(() => resolve(undefined), 2800);
      img.onload = () => {
        window.clearTimeout(timeout);
        try {
          resolve(encodeCanvasShadowViewThumb(img));
        } catch {
          resolve(undefined);
        }
      };
      img.onerror = () => {
        window.clearTimeout(timeout);
        resolve(undefined);
      };
      img.src = srcUrl;
    });

  const first = await loadOnce(true);
  if (first) return first;
  if (!srcUrl.startsWith('data:') && !srcUrl.startsWith('blob:')) {
    return loadOnce(false);
  }
  return undefined;
}

function encodeCanvasCompactThumb(img: HTMLImageElement): string | undefined {
  const attempts: Array<{ maxSide: number; quality: number }> = [
    { maxSide: 220, quality: 0.66 },
    { maxSide: 176, quality: 0.56 },
    { maxSide: 136, quality: 0.46 },
  ];
  for (const { maxSide, quality } of attempts) {
    const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round((img.width || 160) * scale));
    const h = Math.max(1, Math.round((img.height || 120) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(img, 0, 0, w, h);
    try {
      const webp = canvas.toDataURL('image/webp', quality);
      if (webp.startsWith('data:image/webp') && webp.length <= 32000) {
        return webp;
      }
    } catch {
      /* fallback to jpeg */
    }
    try {
      // iOS Safari/WKWebView는 image/webp 인코딩 미지원(image/png 폴백으로 용량 폭증)이므로 표준 JPEG 폴백 적용
      const jpeg = canvas.toDataURL('image/jpeg', quality);
      if (jpeg.startsWith('data:image/jpeg') && jpeg.length <= 32000) {
        return jpeg;
      }
    } catch {
      /* try smaller dimensions */
    }
  }
  return undefined;
}

export async function tryMakeCompactThumbDataUrl(srcUrl?: string): Promise<string | undefined> {
  if (!srcUrl || typeof document === 'undefined') return undefined;
  if (srcUrl.startsWith('data:image/') && srcUrl.length <= 30000) {
    return srcUrl;
  }
  const loadOnce = (useCors: boolean) =>
    new Promise<string | undefined>((resolve) => {
      const img = new Image();
      if (useCors && !srcUrl.startsWith('data:') && !srcUrl.startsWith('blob:')) {
        img.crossOrigin = 'anonymous';
      }
      const timeout = window.setTimeout(() => resolve(undefined), 1800);
      img.onload = () => {
        window.clearTimeout(timeout);
        try {
          resolve(encodeCanvasCompactThumb(img));
        } catch {
          resolve(undefined);
        }
      };
      img.onerror = () => {
        window.clearTimeout(timeout);
        resolve(undefined);
      };
      img.src = srcUrl;
    });

  const first = await loadOnce(true);
  if (first) return first;
  if (!srcUrl.startsWith('data:') && !srcUrl.startsWith('blob:')) {
    return loadOnce(false);
  }
  return undefined;
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let nextIdx = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const cur = nextIdx++;
        if (cur >= items.length) break;
        await worker(items[cur], cur);
      }
    })
  );
}

/**
 * PC 마스터(Z-코어 실행 중)가 모바일에서 업로드된 미수신 원본 백업 파일들을
 * 내 PC [사진/Ghosti_Phone_Backup] 폴더로 병렬(4x) 자동 저장합니다.
 */
/**
 * [Zero-Cloud 내 기기 통합] PC 마스터(Z-코어 실행 중)가 계정 전용 백업 폴더(Pictures\Ghosti_Phone_Backup\<계정폴더>)를
 * 즉시 실물 확보하고 아웃바운드 HTTPS 직통 터널을 중매 등록합니다. (클라우드 mirror_blobs 저장·다운로드 0 Byte)
 */
export async function ensureAndRegisterLocalPcSyncTunnel(
  ownerEmailArg?: string,
  opts?: {
    requestedStrategy?: PrivateSyncStrategy;
    triggerRemoteBackupNow?: boolean;
  }
): Promise<{
  ok: boolean;
  tunnelUrl: string;
  deviceTunnelKey: string;
  backupDirPath: string | null;
  backedUpShas: string[];
}> {
  const ident = getThisDeviceIdentity(ownerEmailArg);
  if (
    ident.deviceKind !== 'pc_master' ||
    !zCoreBridge.isConnected ||
    !hasAuthenticatedHubAccountSession() ||
    isLocalPcBlockedByOtherAccount()
  ) {
    return { ok: false, tunnelUrl: '', deviceTunnelKey: '', backupDirPath: null, backedUpShas: [] };
  }
  const ownerEmail = (
    ownerEmailArg ||
    (typeof window !== 'undefined'
      ? localStorage.getItem('ghosti_hub_user_email') || localStorage.getItem('userEmail') || ''
      : '')
  )
    .trim()
    .toLowerCase();

  try {
    const res = await fetch(getZCoreUrl('/__sync/tunnel'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountEmail: ownerEmail }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      tunnelUrl?: string;
      deviceTunnelKey?: string;
      backupDir?: string;
      backedUpShas?: string[];
    };
    const tunnelUrl = String(data.tunnelUrl || '').trim().replace(/\/+$/, '');
    const deviceTunnelKey = String(data.deviceTunnelKey || '').trim();
    const backupDirPath = data.backupDir ? String(data.backupDir) : null;
    const backedUpShas = Array.isArray(data.backedUpShas) ? data.backedUpShas.map(String) : [];

    if (tunnelUrl && deviceTunnelKey) {
      await callGhostiServerBridge('device_register_sync_tunnel', {
        tunnelUrl,
        deviceTunnelKey,
        deviceId: ident.deviceId,
        deviceName: ident.displayName,
        ...(opts?.requestedStrategy ? { requestedStrategy: opts.requestedStrategy } : {}),
        ...(opts?.triggerRemoteBackupNow ? { triggerRemoteBackupAtMs: Date.now() } : {}),
      }).catch(() => null);
    }
    return {
      ok: Boolean(data.ok),
      tunnelUrl,
      deviceTunnelKey,
      backupDirPath,
      backedUpShas,
    };
  } catch {
    return { ok: false, tunnelUrl: '', deviceTunnelKey: '', backupDirPath: null, backedUpShas: [] };
  }
}

export async function pullPendingMirrorOriginalsToPcBackupFolder(): Promise<{
  pulledCount: number;
  backupDirPath: string | null;
}> {
  const res = await ensureAndRegisterLocalPcSyncTunnel();
  return { pulledCount: 0, backupDirPath: res.backupDirPath };
}

function resolveCloudDriveHint(rawPathOrSource: string): {
  badgeSuffix: string;
  extraKeywords: string[];
} {
  const probe = (rawPathOrSource || '').toLowerCase();
  if (!probe) return { badgeSuffix: '', extraKeywords: [] };
  if (probe.includes('mybox') || probe.includes('마이박스') || probe.includes('ndrive')) {
    return {
      badgeSuffix: '네이버 MYBOX',
      extraKeywords: ['네이버마이박스', '마이박스', 'MYBOX'],
    };
  }
  if (
    probe.startsWith('g:\\') ||
    probe.startsWith('g:/') ||
    probe.includes('내 드라이브') ||
    probe.includes('my drive') ||
    probe.includes('google sheets') ||
    probe.includes('google drive') ||
    /\.(gsheet|gdoc|gslides)$/i.test(probe)
  ) {
    return {
      badgeSuffix: '구글 드라이브(G:)',
      extraKeywords: ['구글드라이브', 'G드라이브', 'GoogleDrive'],
    };
  }
  if (probe.includes('onedrive') || probe.includes('원드라이브')) {
    return {
      badgeSuffix: 'OneDrive',
      extraKeywords: ['원드라이브', 'OneDrive'],
    };
  }
  return { badgeSuffix: '', extraKeywords: [] };
}

export async function executeRealDeviceSyncNow(opts: {
  strategy: PrivateSyncStrategy;
  photos: PhotoItem[];
  localDocuments: LocalDocumentFile[];
  email?: string;
  onProgress?: (progress: { phase: string; current: number; total: number }) => void;
}): Promise<{
  ok: boolean;
  reason?: string;
  message?: string;
  mergedCatalog: GhostiShadowCatalogItem[];
  totalCatalogCount: number;
  remotePhotosToMerge: PhotoItem[];
  remoteDocsToMerge: LocalDocumentFile[];
  mirroredUploadCount: number;
  mirroredPullCount: number;
  mobileSyncAcked?: boolean;
  mobileSyncedCount?: number;
  backupDirPath: string | null;
  packSizeMB: number;
  cleanupMergePlan?: PcSideFingerprintMergePlan;
}> {
  if (!hasAuthenticatedHubAccountSession()) {
    return {
      ok: false,
      reason: 'AUTH_REQUIRED',
      mergedCatalog: [],
      totalCatalogCount: 0,
      remotePhotosToMerge: [],
      remoteDocsToMerge: [],
      mirroredUploadCount: 0,
      mirroredPullCount: 0,
      backupDirPath: null,
      packSizeMB: 0,
    };
  }

  const ident = getThisDeviceIdentity(opts.email);
  const ledgerOrigin = ident.deviceKind === 'mobile' ? 'mobile' : 'pc';
  loadPersistedUploadedMirrorHashes(opts.email);
  const activeLocalPhotos = opts.photos.filter(
    (p) => !p.quarantined && !p.id.startsWith('shadow-remote-')
  );
  const activeLocalDocs = opts.localDocuments
    .filter((d) => {
      if (d.id.startsWith('shadow-remote-doc-')) return false;
      if (ident.deviceKind === 'pc_master') {
        return String(d.id || '').startsWith('local_doc_') || Boolean(d.path);
      }
      return true;
    })
    .slice(0, 1200);

  // 0) 로컬 사진 정리 원장(PhotoCleanupLedgerV1)에 현재 기기 원본 사진 지문 최신화 및 실시간 브로드캐스트 송신
  const localCleanupLedger = loadLocalPhotoCleanupLedger(ledgerOrigin);
  const photoShaMap = new Map<string, string>();
  let localLedgerTouched = false;
  for (const p of activeLocalPhotos) {
    const hashSeed = await sha256HexBrowser(`${p.id}::${p.name}::${p.size}`);
    const shaKey = `${hashSeed.slice(0, 40)}.jpg`;
    photoShaMap.set(p.id, shaKey);
    const fpEntry = buildPhotoFingerprintEntry(p, 'untouched', ledgerOrigin, {
      sha256: shaKey,
      isOriginalFile: true,
      verifiedOnPcDisk: ledgerOrigin === 'pc' && (p.size || 0) > 10_240,
    });
    const existingEntry = localCleanupLedger.entries[fpEntry.entryKey];
    if (!existingEntry) {
      localCleanupLedger.entries[fpEntry.entryKey] = fpEntry;
      localLedgerTouched = true;
    } else if (!existingEntry.sha256 || !existingEntry.dhash) {
      localCleanupLedger.entries[fpEntry.entryKey] = {
        ...existingEntry,
        sha256: existingEntry.sha256 || shaKey,
        dhash: existingEntry.dhash || fpEntry.dhash,
        verifiedOnPcDisk: Boolean(existingEntry.verifiedOnPcDisk || fpEntry.verifiedOnPcDisk),
      };
      localLedgerTouched = true;
    }
  }
  if (localLedgerTouched) {
    saveLocalPhotoCleanupLedger(localCleanupLedger);
  }
  broadcastDeviceIntegrationStateUpdate({
    photoCleanupLedger: localCleanupLedger,
  });

  // [단일 단조 증가(Monotonic 0% -> 100%) 진행률 고정 — 단계 전환 시 100%->3% 역행 영구 차단]
  let monotonicPct = 5;
  const emitMonotonic = (pct: number, phase: string) => {
    monotonicPct = Math.max(monotonicPct, Math.min(99, Math.round(pct)));
    opts.onProgress?.({
      phase,
      current: monotonicPct,
      total: 100,
    });
  };
  emitMonotonic(8, '연결 기기 직통 터널 확인 중');

  const remoteCleanupLedgerBeforeSync = loadRemotePhotoCleanupLedger();
  const quietIdleReady = await isQuietIdleTransferCondition({
    requireWifi: true,
    requireCharging: false,
  });
  let precomputedMergePlan: PcSideFingerprintMergePlan | undefined;
  if (remoteCleanupLedgerBeforeSync) {
    const localEntriesList = Object.values(localCleanupLedger.entries);
    const remoteEntriesList = Object.values(remoteCleanupLedgerBeforeSync.entries);
    precomputedMergePlan =
      ledgerOrigin === 'pc'
        ? computePcSideFingerprintMergePlan(localEntriesList, remoteEntriesList)
        : computePcSideFingerprintMergePlan(remoteEntriesList, localEntriesList);
  }

  // [Zero-Cloud 원칙 강제 — 클라우드(mirror_blobs / 서버 카탈로그) 저장 0 Byte]:
  // 모든 경량 썸네일·문서 카탈로그 교환 및 스마트폰 원본 백업은 오직 내 PC Z-코어 직통 엔드포인트로만 직접 오갑니다.
  const normOwnerEmail = (opts.email || '').trim().toLowerCase();
  let p2pBaseUrl = '';
  let p2pHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
  let backupDirPath: string | null = null;
  const pcBackedUpShaSet = new Set<string>();
  let pcMobileAckPromise: Promise<{ acked: boolean; uploadedCount: number }> | null = null;
  const pcMobileAckCancelRef: { fn: (() => void) | null } = { fn: null };

  if (ident.deviceKind === 'pc_master') {
    if (!zCoreBridge.isConnected) {
      return {
        ok: false,
        reason: 'ZCORE_REQUIRED',
        message: '내 PC 멀린 Z-코어 엔진이 실행 중이어야 기기 간 직통 동기화 및 백업 폴더 격리가 작동합니다.',
        mergedCatalog: [],
        totalCatalogCount: 0,
        remotePhotosToMerge: [],
        remoteDocsToMerge: [],
        mirroredUploadCount: 0,
        mirroredPullCount: 0,
        backupDirPath: null,
        packSizeMB: 0,
      };
    }
    emitMonotonic(18, '계정 전용 백업 폴더 및 직통 터널 준비 중');
    const triggerRemoteBackupAtMs = Date.now();
    // 연결된 기기 중 실제 스마트폰(device_kind === 'mobile')이 있을 때만 모바일 백업 ACK 대기 (PC↔PC 단독 연동 시 '스마트폰 사진 백업 연결 중' 오표시·45초 대기 원천 차단)
    let hasConnectedMobileNow = false;
    try {
      const preHb = await syncDeviceHeartbeatAndList();
      if (preHb.ok && Array.isArray(preHb.devices)) {
        hasConnectedMobileNow = preHb.devices.some((d) => d.device_kind === 'mobile');
      }
    } catch {
      hasConnectedMobileNow = false;
    }
    // [PC ↔ 모바일 완료 시점 일치]: 신호 발사 직전에 미리 완료 ACK 리스너를 걸어 race condition을 0%로 차단합니다.
    if (hasConnectedMobileNow && typeof window !== 'undefined') {
      pcMobileAckPromise = new Promise<{ acked: boolean; uploadedCount: number }>((resolve) => {
        let settled = false;
        const finish = (res: { acked: boolean; uploadedCount: number }) => {
          if (settled) return;
          settled = true;
          window.removeEventListener('ghosti_mobile_mirror_backup_completed', onAck as EventListener);
          window.clearTimeout(timerId);
          resolve(res);
        };
        const onAck = (ev: CustomEvent<{ count?: number; completedAtMs?: number }>) => {
          const completedAt = Number(ev.detail?.completedAtMs || Date.now());
          if (completedAt >= triggerRemoteBackupAtMs - 3000) {
            finish({ acked: true, uploadedCount: Number(ev.detail?.count || 0) });
          }
        };
        const timerId = window.setTimeout(() => {
          finish({ acked: false, uploadedCount: 0 });
        }, 45_000);
        pcMobileAckCancelRef.fn = () => finish({ acked: false, uploadedCount: 0 });
        window.addEventListener('ghosti_mobile_mirror_backup_completed', onAck as EventListener);
      });
    }
    const tun = await ensureAndRegisterLocalPcSyncTunnel(normOwnerEmail, {
      requestedStrategy: opts.strategy,
      triggerRemoteBackupNow: hasConnectedMobileNow,
    });
    backupDirPath = tun.backupDirPath;
    for (const s of tun.backedUpShas) pcBackedUpShaSet.add(s);
    p2pBaseUrl = getZCoreUrl('');
    // 연결된 스마트폰이 켜져 있으면 즉시 내 PC 직통 터널로 새 원본을 쏘도록 실시간 신호 발사
    if (tun.tunnelUrl && hasConnectedMobileNow) {
      broadcastDeviceIntegrationStateUpdate({
        p2pSyncTunnelReady: true,
        requestedStrategy: opts.strategy,
        triggerRemoteBackupAtMs,
      });
    } else if (pcMobileAckCancelRef.fn) {
      pcMobileAckCancelRef.fn();
      pcMobileAckPromise = null;
    }
  } else {
    const tunInfo = await callGhostiServerBridge<{
      tunnelUrl?: string;
      deviceTunnelKey?: string;
      requestedStrategy?: PrivateSyncStrategy;
      triggerRemoteBackupAtMs?: number;
      reason?: string;
      message?: string;
    }>('device_get_sync_tunnel', {});
    if (
      tunInfo.ok &&
      tunInfo.requestedStrategy === 'mirror' &&
      opts.strategy !== 'mirror'
    ) {
      opts = { ...opts, strategy: 'mirror' };
    }
    if (!tunInfo.ok) {
      return {
        ok: false,
        reason: tunInfo.reason,
        message: tunInfo.message,
        mergedCatalog: [],
        totalCatalogCount: 0,
        remotePhotosToMerge: [],
        remoteDocsToMerge: [],
        mirroredUploadCount: 0,
        mirroredPullCount: 0,
        backupDirPath: null,
        packSizeMB: 0,
      };
    }
    const remoteTunnelUrl = String(tunInfo.tunnelUrl || '').trim().replace(/\/+$/, '');
    const remoteDeviceKey = String(tunInfo.deviceTunnelKey || '').trim();
    if (!remoteTunnelUrl || !remoteDeviceKey) {
      return {
        ok: false,
        reason: 'PC_TUNNEL_OFFLINE',
        message:
          '연결된 PC가 꺼져 있거나 절전 중입니다. PC를 켜면 자동으로 이어집니다. (보안을 위해 서버에 원본을 올리지 않고 직통 연결합니다)',
        mergedCatalog: [],
        totalCatalogCount: 0,
        remotePhotosToMerge: [],
        remoteDocsToMerge: [],
        mirroredUploadCount: 0,
        mirroredPullCount: 0,
        backupDirPath: null,
        packSizeMB: 0,
      };
    }
    p2pBaseUrl = remoteTunnelUrl;
    p2pHeaders = {
      'Content-Type': 'application/json',
      'X-Ghosti-Device-Key': remoteDeviceKey,
    };
  }

  const fetchWithTimeout = async (
    url: string,
    init?: RequestInit,
    timeoutMs = 15_000
  ): Promise<Response> => {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tid = ctrl ? window.setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      return await fetch(url, { ...(init || {}), ...(ctrl ? { signal: ctrl.signal } : {}) });
    } finally {
      if (tid !== null) window.clearTimeout(tid);
    }
  };

  // 이미 로컬 UI에 반영된 타 기기 카탈로그 ID 목록
  const knownRemoteIds: string[] = [];
  for (const p of opts.photos) {
    if (p.id.startsWith('shadow-remote-')) {
      knownRemoteIds.push(p.id.slice('shadow-remote-'.length));
    }
  }
  for (const d of opts.localDocuments) {
    if (d.id.startsWith('shadow-remote-doc-')) {
      const rawId = d.id.slice('shadow-remote-doc-'.length);
      knownRemoteIds.push(`doc-${rawId}`);
      knownRemoteIds.push(rawId);
    }
  }

  // 1) 경량 썸네일(13KB) + 문서 키워드 증분(Delta) 패킹 후 내 PC Z-코어로 직통 교환 (클라우드 저장 0 Byte)
  const syncedCatalogSigs = getSyncedCatalogSigSet(opts.email);
  const deltaPhotos: Array<{ photo: PhotoItem; shaKey: string; sig: string }> = [];
  for (const p of activeLocalPhotos) {
    const shaKey =
      photoShaMap.get(p.id) ||
      `${(await sha256HexBrowser(`${p.id}::${p.name}::${p.size}`)).slice(0, 40)}.jpg`;
    const sig = `p::${p.id}::${shaKey}`;
    if (!syncedCatalogSigs.has(sig)) {
      deltaPhotos.push({ photo: p, shaKey, sig });
    }
  }

  const deltaDocs: Array<{ doc: LocalDocumentFile; shaShort: string; sig: string }> = [];
  for (const doc of activeLocalDocs) {
    const shaShort = (await sha256HexBrowser(`doc::${doc.id}::${doc.fileName}`)).slice(0, 40);
    const sig = `d::${doc.id}::${shaShort}`;
    if (!syncedCatalogSigs.has(sig)) {
      deltaDocs.push({ doc, shaShort, sig });
    }
  }

  const exchangeCatalogDirect = async (
    photosToPack: Array<{ photo: PhotoItem; shaKey: string; sig: string }>,
    docsToPack: Array<{ doc: LocalDocumentFile; shaShort: string; sig: string }>,
    pctStart: number,
    pctEnd: number
  ): Promise<{
    ok: boolean;
    items: GhostiShadowCatalogItem[];
    totalCatalogCount?: number;
    hasCallerDeviceItems?: boolean;
    message?: string;
  }> => {
    const outgoing: Array<{ payload: Record<string, unknown>; sig: string }> = new Array(
      photosToPack.length
    );
    const totalToPack = photosToPack.length + docsToPack.length;
    const packSpan = Math.max(4, Math.round((pctEnd - pctStart) * 0.55));
    let packedCount = 0;

    if (photosToPack.length > 0) {
      emitMonotonic(pctStart, '사진·문서 검색 미리보기 준비 중');
      // [5분 43% 병목 근본 해결]: PC에 수천 장의 로컬 사진이 있을 때 전부를 <canvas>로 디코딩·재압축하면 수 분간 프리징되므로,
      // 최신 120장만 즉시 경량 썸네일 생성하고 나머지는 메타데이터·키워드·OCR만 0.01초로 즉시 포함해 1~2초 내 100% 완료!
      const MAX_INLINE_THUMB_ENCODE = ident.deviceKind === 'pc_master' ? 120 : 240;
      await runWithConcurrency(photosToPack, 16, async ({ photo: p, shaKey, sig }, i) => {
        // [SSOT v5.3] 고화질 원본(fullUrl)을 최우선 입력으로 사용해 720~800px / 35~50KB WebP 선명 썸네일 생성
        const preferredHighResSrc = (p.fullUrl || p.thumbUrl || '').trim();
        const fallbackThumbSrc = (p.thumbUrl || '').trim();
        let thumbWebp = packedThumbCache.get(shaKey);
        if (!thumbWebp) {
          if (
            preferredHighResSrc.startsWith('data:image/') &&
            preferredHighResSrc.length >= 24_000 &&
            preferredHighResSrc.length <= 72_000
          ) {
            thumbWebp = preferredHighResSrc;
          } else if (i < MAX_INLINE_THUMB_ENCODE) {
            thumbWebp =
              (await tryMakeShadowViewThumbDataUrl(preferredHighResSrc)) ||
              (fallbackThumbSrc && fallbackThumbSrc !== preferredHighResSrc
                ? await tryMakeShadowViewThumbDataUrl(fallbackThumbSrc)
                : undefined);
          }
          if (thumbWebp) {
            if (packedThumbCache.size > 600) packedThumbCache.clear();
            packedThumbCache.set(shaKey, thumbWebp);
          }
        }
        const photoCloud = resolveCloudDriveHint(
          `${p.fullPath || ''} ${p.locationKo || ''} ${p.name || ''}`
        );
        const photoSourceLabel = photoCloud.badgeSuffix
          ? `${ident.displayName} · ${photoCloud.badgeSuffix}`
          : ident.displayName;
        outgoing[i] = {
          sig,
          payload: {
            id: p.id,
            kind: 'photo',
            title: p.name,
            thumbWebp,
            keywords: Array.from(
              new Set([...(p.tags || []), ...photoCloud.extraKeywords])
            ).slice(0, 14),
            ocrSnippet: p.captionKo || (p.keywordsKo || []).join(' ') || '',
            shotDate: p.date || '',
            sourceDeviceId: ident.deviceId,
            sourceDeviceName: photoSourceLabel,
            byteSize: p.size || 512000,
            sha256: shaKey,
            hasMirrorBlob: ident.deviceKind !== 'pc_master',
          },
        };
        packedCount += 1;
        if (packedCount % 8 === 0 || packedCount === photosToPack.length) {
          emitMonotonic(
            pctStart + (packedCount / Math.max(1, totalToPack)) * packSpan,
            '사진·문서 검색 미리보기 준비 중'
          );
        }
      });
    }

    for (const { doc, shaShort, sig } of docsToPack) {
      const docCloud = resolveCloudDriveHint(
        `${doc.path || ''} ${doc.deviceSource || ''} ${doc.fileName || ''}`
      );
      const docSourceLabel = docCloud.badgeSuffix
        ? `${ident.displayName} · ${docCloud.badgeSuffix}`
        : ident.displayName;
      const fullDocText = (doc.extractedText || doc.title || '').trim();
      const gUrlMatch = fullDocText.match(
        /https:\/\/(?:docs|drive)\.google\.com\/[^\s"'<>]+/
      );
      let compactDocSnippet = fullDocText.slice(0, 1100);
      if (gUrlMatch && !compactDocSnippet.includes(gUrlMatch[0])) {
        compactDocSnippet = `${gUrlMatch[0]}\n${fullDocText.slice(0, 950)}`;
      }
      outgoing.push({
        sig,
        payload: {
          id: `doc-${doc.id}`,
          kind: 'doc',
          title: doc.fileName,
          keywords: Array.from(
            new Set([...(doc.keywords || []), ...docCloud.extraKeywords])
          ).slice(0, 16),
          ocrSnippet: compactDocSnippet,
          shotDate: doc.date || '',
          sourceDeviceId: ident.deviceId,
          sourceDeviceName: docSourceLabel,
          byteSize: Math.round((doc.sizeKB || 120) * 1024),
          sha256: shaShort,
          hasMirrorBlob: false,
        },
      });
    }

    try {
      const latestLocalLedger = loadLocalPhotoCleanupLedger(ledgerOrigin);
      const sortedLedgerKeys = Object.keys(latestLocalLedger.entries).sort(
        (a, b) =>
          (latestLocalLedger.entries[b]?.updatedAtMs || 0) -
          (latestLocalLedger.entries[a]?.updatedAtMs || 0)
      );
      const compactEntries: Record<string, PhotoFingerprintEntry> = {};
      for (const k of sortedLedgerKeys.slice(0, 400)) {
        compactEntries[k] = latestLocalLedger.entries[k];
      }
      const compactLedger: PhotoCleanupLedgerV1 = {
        ...latestLocalLedger,
        entries: compactEntries,
      };
      const ledgerJson = JSON.stringify(compactLedger);
      const ledgerSha = (await sha256HexBrowser(ledgerJson)).slice(0, 40);
      const ledgerSig = `ledger::${ident.deviceId}::${ledgerSha}`;
      if (!syncedCatalogSigs.has(ledgerSig)) {
        outgoing.push({
          sig: ledgerSig,
          payload: {
            id: `${PHOTO_CLEANUP_LEDGER_CATALOG_ID_PREFIX}${ident.deviceId}`,
            kind: 'doc',
            title: '__GHOSTI_PHOTO_CLEANUP_LEDGER_V1__',
            keywords: ['__photo_cleanup_ledger_v1__'],
            ocrSnippet: ledgerJson,
            shotDate: new Date().toISOString().slice(0, 10),
            sourceDeviceId: ident.deviceId,
            sourceDeviceName: ident.displayName,
            byteSize: ledgerJson.length,
            sha256: ledgerSha,
            hasMirrorBlob: false,
          },
        });
      }
    } catch {
      /* ignore ledger serialization error */
    }

    const BATCH_SIZE = 30;
    const totalBatches = Math.max(1, Math.ceil(outgoing.length / BATCH_SIZE));
    const sendStart = pctStart + packSpan;
    const sendSpan = Math.max(4, pctEnd - sendStart);
    let latestCatalog: GhostiShadowCatalogItem[] = [];
    let latestTotalCount: number | undefined;
    let latestHasCallerItems: boolean | undefined;

    for (let b = 0; b < totalBatches; b++) {
      const isFinalBatch = b === totalBatches - 1;
      emitMonotonic(
        sendStart + (b / totalBatches) * sendSpan,
        '내 기기 간 직통 목록 동기화 중'
      );
      const slice = outgoing.slice(b * BATCH_SIZE, (b + 1) * BATCH_SIZE);
      let batchResp: Response | null = null;
      let batchData: {
        ok?: boolean;
        items?: GhostiShadowCatalogItem[];
        totalCatalogCount?: number;
        hasCallerDeviceItems?: boolean;
        backupDir?: string;
        backedUpShas?: string[];
        error?: string;
      } = {};
      const maxAttempts = ident.deviceKind === 'pc_master' ? 1 : 3;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (attempt > 0) {
          await new Promise((r) => window.setTimeout(r, attempt * 1500));
          // 재시도 시 최신 PC 터널 주소가 갱신됐을 수 있으므로 서버에서 1회 재조회
          const refreshedTun = await callGhostiServerBridge<{
            tunnelUrl?: string;
            deviceTunnelKey?: string;
          }>('device_get_sync_tunnel', {}).catch(() => null);
          const freshUrl = String(refreshedTun?.tunnelUrl || '').trim().replace(/\/+$/, '');
          const freshKey = String(refreshedTun?.deviceTunnelKey || '').trim();
          if (freshUrl && freshKey) {
            p2pBaseUrl = freshUrl;
            p2pHeaders = {
              'Content-Type': 'application/json',
              'X-Ghosti-Device-Key': freshKey,
            };
          }
        }
        try {
          const exchangeUrl =
            ident.deviceKind === 'pc_master'
              ? getZCoreUrl('/__sync/catalog-exchange')
              : `${p2pBaseUrl.replace(/\/+$/, '')}/__sync/catalog-exchange`;
          const resp = await fetchWithTimeout(
            exchangeUrl,
            {
              method: 'POST',
              headers: p2pHeaders,
              body: JSON.stringify({
                accountEmail: normOwnerEmail,
                items: slice.map((x) => x.payload),
                returnItems: isFinalBatch,
                callerDeviceId: ident.deviceId,
                knownRemoteIds: isFinalBatch ? knownRemoteIds : undefined,
              }),
            },
            15_000
          );
          const parsed = (await resp.json().catch(() => ({}))) as typeof batchData;
          batchResp = resp;
          batchData = parsed;
          if (resp.ok && parsed.ok) break;
        } catch {
          batchResp = null;
          batchData = {};
        }
      }
      if (!batchResp) {
        return {
          ok: false,
          items: [],
          message:
            ident.deviceKind === 'pc_master'
              ? '내 PC Z-코어 연결을 확인해 주세요.'
              : '연결된 내 PC에 닿지 않습니다. PC에서 귀신같이를 실행해 주세요.',
        };
      }
      if (!batchResp.ok || !batchData.ok) {
        return {
          ok: false,
          items: [],
          message:
            ident.deviceKind === 'pc_master'
              ? batchResp.status === 404
                ? 'PC 엔진이 백그라운드에서 최신 기능으로 준비 중입니다. 잠시 후 다시 시도해 주세요.'
                : `내 PC Z-코어 응답 오류(${batchResp.status || batchData.error || 'unknown'}). 잠시 후 다시 시도해 주세요.`
              : '연결된 내 PC와의 직통 연결이 끊어졌습니다. PC에서 귀신같이가 켜져 있는지 확인해 주세요.',
        };
      }
      const data = batchData;
      if (data.backupDir) backupDirPath = String(data.backupDir);
      if (Array.isArray(data.backedUpShas)) {
        for (const s of data.backedUpShas) pcBackedUpShaSet.add(String(s));
      }
      for (const x of slice) {
        if (x?.sig) syncedCatalogSigs.add(x.sig);
      }
      if (slice.length > 0) {
        persistSyncedCatalogSigSet(opts.email);
      }
      if (typeof data.totalCatalogCount === 'number') {
        latestTotalCount = data.totalCatalogCount;
      }
      if (typeof data.hasCallerDeviceItems === 'boolean') {
        latestHasCallerItems = data.hasCallerDeviceItems;
      }
      if (isFinalBatch && Array.isArray(data.items)) {
        latestCatalog = data.items;
      }
      emitMonotonic(
        sendStart + ((b + 1) / totalBatches) * sendSpan,
        '내 기기 간 직통 목록 동기화 중'
      );
    }
    return {
      ok: true,
      items: latestCatalog,
      totalCatalogCount: latestTotalCount,
      hasCallerDeviceItems: latestHasCallerItems,
    };
  };

  const catalogEndPct = ident.deviceKind !== 'pc_master' && opts.strategy === 'mirror' ? 50 : 92;
  let syncAttempt = await exchangeCatalogDirect(deltaPhotos, deltaDocs, 22, catalogEndPct);
  const pcHasOwnItems =
    typeof syncAttempt.hasCallerDeviceItems === 'boolean'
      ? syncAttempt.hasCallerDeviceItems
      : syncAttempt.items.some((it) => it && it.sourceDeviceId === ident.deviceId);
  const pcHasOwnDocs = syncAttempt.items.some(
    (it) =>
      it &&
      it.sourceDeviceId === ident.deviceId &&
      it.kind === 'doc' &&
      !String(it.id || '').startsWith(PHOTO_CLEANUP_LEDGER_CATALOG_ID_PREFIX)
  );
  const missingOwnPhotos =
    deltaPhotos.length === 0 && activeLocalPhotos.length > 0 && !pcHasOwnItems;
  const missingOwnDocs =
    deltaDocs.length === 0 && activeLocalDocs.length > 0 && !pcHasOwnDocs;
  if (syncAttempt.ok && (missingOwnPhotos || missingOwnDocs)) {
    syncedCatalogSigs.clear();
    persistSyncedCatalogSigSet(opts.email);
    const allPhotosToPack = activeLocalPhotos.map((p) => {
      const shaKey = photoShaMap.get(p.id)!;
      return { photo: p, shaKey, sig: `p::${p.id}::${shaKey}` };
    });
    const allDocsToPack = [];
    for (const doc of activeLocalDocs) {
      const shaShort = (await sha256HexBrowser(`doc::${doc.id}::${doc.fileName}`)).slice(0, 40);
      allDocsToPack.push({ doc, shaShort, sig: `d::${doc.id}::${shaShort}` });
    }
    syncAttempt = await exchangeCatalogDirect(
      allPhotosToPack,
      allDocsToPack,
      monotonicPct,
      catalogEndPct
    );
  }

  if (!syncAttempt.ok) {
    return {
      ok: false,
      reason: 'P2P_SYNC_FAILED',
      message: syncAttempt.message,
      mergedCatalog: [],
      totalCatalogCount: 0,
      remotePhotosToMerge: [],
      remoteDocsToMerge: [],
      mirroredUploadCount: 0,
      mirroredPullCount: 0,
      backupDirPath,
      packSizeMB: 0,
    };
  }

  // 2) [스마트폰 -> 내 PC 직통 원본 백업]: 클라우드 저장 0 Byte!
  // PC에 이미 있는 파일(pcBackedUpShaSet)은 0 Byte 즉시 스킵하고, 새 스마트폰 원본만 내 PC Ghosti_Phone_Backup\<계정폴더>로 직송합니다.
  let mirroredUploadCount = 0;
  const mirroredPullCount = 0;
  const shouldPushMobileOriginalsDirect =
    ident.deviceKind !== 'pc_master' &&
    (opts.strategy === 'mirror' || (quietIdleReady && Boolean(remoteCleanupLedgerBeforeSync)));

  if (shouldPushMobileOriginalsDirect) {
    const blobToBase64Fast = (blob: Blob): Promise<string> =>
      new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const res = typeof reader.result === 'string' ? reader.result : '';
          const comma = res.indexOf(',');
          resolve(comma >= 0 ? res.slice(comma + 1) : res);
        };
        reader.onerror = () => resolve('');
        reader.readAsDataURL(blob);
      });

    const pendingDirectOriginals: Array<{ photo: PhotoItem; shaKey: string }> = [];
    for (const p of activeLocalPhotos) {
      const shaKey = photoShaMap.get(p.id)!;
      const baseName = (p.name || shaKey).trim();
      if (
        uploadedMirrorHashes.has(shaKey) ||
        pcBackedUpShaSet.has(shaKey) ||
        pcBackedUpShaSet.has(baseName)
      ) {
        uploadedMirrorHashes.add(shaKey);
        continue;
      }
      pendingDirectOriginals.push({ photo: p, shaKey });
    }

    if (pendingDirectOriginals.length > 0) {
      let directDone = 0;
      let lastProgressBroadcastAt = 0;
      await runWithConcurrency(pendingDirectOriginals, 6, async ({ photo: p, shaKey }) => {
        const candidates = Array.from(
          new Set([p.fullUrl, p.thumbUrl].filter((u): u is string => Boolean(u && u.trim())))
        );
        let b64Payload = '';
        for (const src of candidates) {
          if (src.startsWith('data:')) {
            const comma = src.indexOf(',');
            if (comma >= 0 && src.length > comma + 24) {
              b64Payload = src.slice(comma + 1);
              break;
            }
          }
          try {
            const blobRes = await fetchWithTimeout(src, undefined, 10_000);
            if (!blobRes.ok) continue;
            const b = await blobRes.blob();
            if (b.size > 0 && b.size <= 35 * 1024 * 1024) {
              b64Payload = await blobToBase64Fast(b);
              if (b64Payload) break;
            }
          } catch {
            /* next candidate */
          }
        }
        if (b64Payload) {
          try {
            const safeName = (p.name || shaKey).replace(/[\\/:*?"<>|]/g, '_');
            const pushRes = await fetchWithTimeout(
              `${p2pBaseUrl.replace(/\/+$/, '')}/__sync/push-original`,
              {
                method: 'POST',
                headers: p2pHeaders,
                body: JSON.stringify({
                  accountEmail: normOwnerEmail,
                  fileName: safeName,
                  sha256: shaKey,
                  category: /\.(mp4|mov|avi|mkv|webm|m4v|3gp)$/i.test(safeName) ? 'video' : 'photo',
                  base64Data: b64Payload,
                }),
              },
              25_000
            );
            const pj = (await pushRes.json().catch(() => ({}))) as { ok?: boolean };
            if (pushRes.ok && pj.ok) {
              uploadedMirrorHashes.add(shaKey);
              mirroredUploadCount += 1;
            }
          } catch {
            /* continue */
          }
        }
        directDone += 1;
        const pctNow = Math.round(52 + (directDone / pendingDirectOriginals.length) * 42);
        emitMonotonic(
          pctNow,
          `내 PC 백업 폴더로 원본 직통 전송 중 (${directDone}/${pendingDirectOriginals.length})`
        );
        const nowMs = Date.now();
        if (directDone === pendingDirectOriginals.length || nowMs - lastProgressBroadcastAt >= 450) {
          lastProgressBroadcastAt = nowMs;
          broadcastDeviceIntegrationStateUpdate({
            mobileSyncProgressPct: pctNow,
            mobileSyncDoneCount: directDone,
            mobileSyncTotalCount: pendingDirectOriginals.length,
          });
        }
      });
    }

    // [스마트폰 PDF·문서 원본 직통 백업]: 스마트폰에 가져온 PDF·문서도 내 PC 백업 폴더의 [문서\] 하위 폴더로 직송
    if (activeLocalDocs.length > 0) {
      const pendingDirectDocs: Array<{ doc: LocalDocumentFile; shaKey: string }> = [];
      for (const doc of activeLocalDocs) {
        const docShaKey = `doc-${(await sha256HexBrowser(`doc::${doc.id}::${doc.fileName}`)).slice(0, 36)}`;
        const baseDocName = (doc.fileName || docShaKey).trim();
        if (
          uploadedMirrorHashes.has(docShaKey) ||
          pcBackedUpShaSet.has(docShaKey) ||
          pcBackedUpShaSet.has(baseDocName)
        ) {
          uploadedMirrorHashes.add(docShaKey);
          continue;
        }
        pendingDirectDocs.push({ doc, shaKey: docShaKey });
      }
      if (pendingDirectDocs.length > 0) {
        await runWithConcurrency(pendingDirectDocs, 3, async ({ doc, shaKey }) => {
          try {
            const bin = await loadMobileImportedDocBinaryBase64(doc.id);
            if (!bin || !bin.base64Data || bin.blob.size > 35 * 1024 * 1024) return;
            const safeDocName = (doc.fileName || bin.fileName || `${shaKey}.pdf`).replace(
              /[\\/:*?"<>|]/g,
              '_'
            );
            const pushRes = await fetchWithTimeout(
              `${p2pBaseUrl.replace(/\/+$/, '')}/__sync/push-original`,
              {
                method: 'POST',
                headers: p2pHeaders,
                body: JSON.stringify({
                  accountEmail: normOwnerEmail,
                  fileName: safeDocName,
                  sha256: shaKey,
                  category: 'doc',
                  base64Data: bin.base64Data,
                }),
              },
              25_000
            );
            const pj = (await pushRes.json().catch(() => ({}))) as { ok?: boolean };
            if (pushRes.ok && pj.ok) {
              uploadedMirrorHashes.add(shaKey);
              mirroredUploadCount += 1;
            }
          } catch {
            /* continue */
          }
        });
      }
    }

    if (mirroredUploadCount > 0) {
      persistUploadedMirrorHashes(opts.email);
    }
    // [PC ↔ 모바일 완료 시점 100% 동시 일치]:
    // 모바일이 업로드를 마친 뒤 PC가 백업 폴더 최종 반영·카탈로그 정리를 끝내고 보내는 pcSyncCompletedAtMs ACK를 대기하여,
    // PC 진행 바가 아직 끝나지 않았는데 완료 안내가 먼저 뜨는 현상을 원천 차단합니다.
    const mobileAckSentAt = Date.now();
    const waitPcFinalizePromise =
      typeof window !== 'undefined'
        ? new Promise<boolean>((resolve) => {
            let settled = false;
            const done = (ok: boolean) => {
              if (settled) return;
              settled = true;
              window.removeEventListener('ghosti_pc_sync_completed', onPcDone);
              window.clearTimeout(timeoutId);
              resolve(ok);
            };
            const onPcDone = (ev: Event) => {
              const detail = (ev as CustomEvent<{ completedAtMs?: number }>).detail;
              if (!detail?.completedAtMs || detail.completedAtMs >= mobileAckSentAt - 2000) {
                done(true);
              }
            };
            const timeoutId = window.setTimeout(() => done(false), 18_000);
            window.addEventListener('ghosti_pc_sync_completed', onPcDone);
          })
        : Promise.resolve(true);

    emitMonotonic(95, 'PC 백업 폴더 최종 반영 확인 중');
    broadcastDeviceIntegrationStateUpdate({
      mirrorBackupReadyCount: mirroredUploadCount,
      mobileSyncCompletedAtMs: mobileAckSentAt,
      mobileSyncUploadedCount: mirroredUploadCount,
    });
    await waitPcFinalizePromise;
  }

  let mobileSyncAcked = false;
  let mobileSyncedCount = 0;
  if (ident.deviceKind === 'pc_master' && pcMobileAckPromise) {
    emitMonotonic(52, '스마트폰 사진 백업 연결 중');
    const onMobileProgress = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{ pct?: number; done?: number; total?: number }>
      ).detail;
      if (typeof detail?.pct === 'number' && detail.pct > 0) {
        const label =
          typeof detail.total === 'number' && detail.total > 0
            ? `스마트폰 원본 사진 백업 받는 중 (${detail.done ?? 0}/${detail.total})`
            : '스마트폰 원본 사진 백업 받는 중';
        emitMonotonic(Math.min(94, Math.max(52, detail.pct)), label);
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('ghosti_mobile_sync_progress', onMobileProgress);
    }
    try {
      const ackRes = await pcMobileAckPromise;
      mobileSyncAcked = ackRes.acked;
      mobileSyncedCount = ackRes.uploadedCount;
      if (ackRes.acked && ackRes.uploadedCount > 0) {
        emitMonotonic(95, 'PC 백업 폴더 최종 저장 반영 중');
        await pullPendingMirrorOriginalsToPcBackupFolder().catch(() => {});
      }
    } finally {
      if (typeof window !== 'undefined') {
        window.removeEventListener('ghosti_mobile_sync_progress', onMobileProgress);
      }
    }
  }

  emitMonotonic(95, '연결된 다른 PC 목록 확인 중');
  let mergedCatalog: GhostiShadowCatalogItem[] = [...syncAttempt.items];
  const livePeerItemKeys = new Set<string>();
  const activeDeviceIdSet = new Set<string>();
  try {
    const hbRes = await syncDeviceHeartbeatAndList();
    if (hbRes.ok && Array.isArray(hbRes.devices)) {
      for (const dev of hbRes.devices) {
        if (dev?.device_id) activeDeviceIdSet.add(String(dev.device_id).trim());
      }
    }
  } catch {
    /* ignore heartbeat check error */
  }

  // [다중 PC (PC ↔ PC) 직통 카탈로그 교환]:
  // pc_master끼리는 자기 로컬 Z-Core(127.0.0.1)만 조회하면 상대 PC(예: 2호컴)의 사진·문서를 못 받으므로,
  // 서버 중매 peers 목록의 다른 온라인 PC 터널로 직접 catalog-exchange를 수행해 양방향 통합합니다.
  if (ident.deviceKind === 'pc_master') {
    try {
      const tunInfo = await callGhostiServerBridge<{
        tunnelUrl?: string;
        deviceTunnelKey?: string;
        hostDeviceId?: string;
        peers?: Array<{
          deviceId?: string;
          deviceName?: string;
          tunnelUrl?: string;
          deviceTunnelKey?: string;
        }>;
      }>('device_get_sync_tunnel', {}).catch(() => null);

      const peerPcTargets: Array<{ deviceId: string; tunnelUrl: string; deviceTunnelKey: string }> = [];
      const seenPeerUrls = new Set<string>();
      const pushPeer = (did?: string, url?: string, key?: string) => {
        const cleanId = String(did || '').trim();
        const cleanUrl = String(url || '').trim().replace(/\/+$/, '');
        const cleanKey = String(key || '').trim();
        if (!cleanUrl || !cleanKey || !/^https?:\/\//i.test(cleanUrl)) return;
        if (cleanId && cleanId === ident.deviceId) return;
        if (seenPeerUrls.has(cleanUrl)) return;
        seenPeerUrls.add(cleanUrl);
        peerPcTargets.push({ deviceId: cleanId, tunnelUrl: cleanUrl, deviceTunnelKey: cleanKey });
      };
      if (Array.isArray(tunInfo?.peers)) {
        for (const p of tunInfo.peers) {
          pushPeer(p?.deviceId, p?.tunnelUrl, p?.deviceTunnelKey);
        }
      }
      if (tunInfo?.hostDeviceId && tunInfo.hostDeviceId !== ident.deviceId) {
        pushPeer(tunInfo.hostDeviceId, tunInfo.tunnelUrl, tunInfo.deviceTunnelKey);
      }

      if (peerPcTargets.length > 0) {
        emitMonotonic(96, '연결된 다른 PC와 사진·문서 직통 교환 중');
        const seenMergedKey = new Set(
          mergedCatalog.map((it) => `${it?.sourceDeviceId || ''}::${it?.id || ''}`)
        );
        const pulledPeerItemsForLocalDisk: GhostiShadowCatalogItem[] = [];
        for (const peer of peerPcTargets.slice(0, 3)) {
          try {
            const peerResp = await fetchWithTimeout(
              `${peer.tunnelUrl}/__sync/catalog-exchange`,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'X-Ghosti-Device-Key': peer.deviceTunnelKey,
                },
                body: JSON.stringify({
                  accountEmail: normOwnerEmail,
                  items: [],
                  returnItems: true,
                  callerDeviceId: ident.deviceId,
                  knownRemoteIds: [],
                }),
              },
              22_000
            );
            if (peerResp.ok) {
              const peerJson = (await peerResp.json().catch(() => null)) as {
                ok?: boolean;
                items?: GhostiShadowCatalogItem[];
              } | null;
              if (peerJson?.ok && Array.isArray(peerJson.items)) {
                for (const pit of peerJson.items) {
                  if (!pit || pit.sourceDeviceId === ident.deviceId) continue;
                  const mKey = `${pit.sourceDeviceId || ''}::${pit.id || ''}`;
                  livePeerItemKeys.add(mKey);
                  if (!seenMergedKey.has(mKey)) {
                    seenMergedKey.add(mKey);
                    mergedCatalog.push(pit);
                    pulledPeerItemsForLocalDisk.push(pit);
                  }
                }
              }
            }
          } catch {
            /* ignore offline peer PC */
          }
        }
        // [Ctrl+0 / Ctrl+우클릭 귀신검색창(UI2) 원격 PC 통합 검색 직결]:
        // 온라인 상대 PC에서 받아온 사진·문서 카탈로그를 내 PC 로컬 Z-코어 카탈로그 JSON에도 함께 저장해
        // UI2(ghost_search_window_ui2.py)가 0.1ms 만에 상대 PC 파일도 함께 검색할 수 있게 합니다.
        if (pulledPeerItemsForLocalDisk.length > 0 && zCoreBridge.isConnected) {
          const toPersist = pulledPeerItemsForLocalDisk.slice(0, 1250);
          for (let i = 0; i < toPersist.length; i += 250) {
            const chunk = toPersist.slice(i, i + 250);
            try {
              await fetchWithTimeout(
                getZCoreUrl('/__sync/catalog-exchange'),
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    accountEmail: normOwnerEmail,
                    items: chunk,
                    returnItems: false,
                    callerDeviceId: ident.deviceId,
                  }),
                },
                10_000
              );
            } catch {
              /* ignore local cache persist error */
            }
          }
        }
      }
    } catch {
      /* ignore peer PC exchange error */
    }
  }

  emitMonotonic(98, '동기화 마무리 중');
  const existingPhotoIds = new Set(opts.photos.map((p) => p.id));
  const existingDocIds = new Set(opts.localDocuments.map((d) => d.id));
  const remotePhotosToMerge: PhotoItem[] = [];
  const remoteDocsToMerge: LocalDocumentFile[] = [];

  for (const item of mergedCatalog) {
    if (!item || item.sourceDeviceId === ident.deviceId) continue;
    const itemKey = `${item.sourceDeviceId || ''}::${item.id || ''}`;
    const isLivePeerItem = livePeerItemKeys.has(itemKey);
    // 로컬 캐시(syncAttempt)에 남은 연동 해제된 기기(예: 해제된 스마트폰)의 구 잔상만 차단
    // (방금 온라인 상대 PC 터널에서 실시간 수신한 항목은 100% 통과)
    if (
      !isLivePeerItem &&
      activeDeviceIdSet.size > 0 &&
      item.sourceDeviceId &&
      !activeDeviceIdSet.has(String(item.sourceDeviceId).trim())
    ) {
      continue;
    }

    // [반대쪽 기기에서 보낸 PhotoCleanupLedgerV1 수신 및 저장]:
    // 수신 즉시 saveRemotePhotoCleanupLedger(remoteLedger)를 호출하여 1. 귀신비서 상단 1줄 배너가 자동 반응하도록 연결합니다.
    if (
      item.id.startsWith(PHOTO_CLEANUP_LEDGER_CATALOG_ID_PREFIX) ||
      item.id.startsWith(`doc-${PHOTO_CLEANUP_LEDGER_CATALOG_ID_PREFIX}`) ||
      item.title === '__GHOSTI_PHOTO_CLEANUP_LEDGER_V1__'
    ) {
      try {
        const parsedLedger = JSON.parse(item.ocrSnippet || '') as PhotoCleanupLedgerV1;
        if (parsedLedger && parsedLedger.schemaVersion === 1 && parsedLedger.entries) {
          saveRemotePhotoCleanupLedger(parsedLedger);
        }
      } catch {
        /* ignore malformed remote ledger */
      }
      continue;
    }

    if (item.kind === 'photo') {
      const remoteId = `shadow-remote-${item.id}`;
      if (!existingPhotoIds.has(remoteId) && !existingPhotoIds.has(item.id)) {
        const remoteThumb = item.thumbWebp || '';
        remotePhotosToMerge.push({
          id: remoteId,
          name: item.title || '연결 기기 사진',
          size: item.byteSize || 512000,
          date: item.shotDate || item.syncedAt.slice(0, 10),
          mtimeMs: Date.parse(item.syncedAt) || Date.now(),
          locationKo: `${item.sourceDeviceName}`,
          tags: Array.from(new Set([...(item.keywords || []), item.sourceDeviceName])),
          captionKo:
            item.ocrSnippet || `${item.sourceDeviceName}에서 동기화된 미리보기 항목`,
          keywordsKo: item.keywords || [],
          thumbUrl: remoteThumb,
          fullUrl: remoteThumb,
          bookmarked: false,
          quarantined: false,
        });
      }
    } else if (item.kind === 'doc') {
      const rawDocId = item.id.startsWith('doc-') ? item.id.slice(4) : item.id;
      const remoteDocId = `shadow-remote-doc-${rawDocId}`;
      if (!existingDocIds.has(remoteDocId) && !existingDocIds.has(rawDocId)) {
        const cleanFileName = item.title || '연결된 PC 문서';
        const extRaw = cleanFileName.includes('.')
          ? cleanFileName.slice(cleanFileName.lastIndexOf('.') + 1).toUpperCase()
          : 'DOC';
        remoteDocsToMerge.push({
          id: remoteDocId,
          fileName: cleanFileName,
          ext: extRaw || 'DOC',
          title: cleanFileName,
          categoryBadge: `${item.sourceDeviceName}`,
          extractedText: item.ocrSnippet || cleanFileName,
          keywords: Array.from(new Set([...(item.keywords || []), item.sourceDeviceName])),
          date: item.shotDate || item.syncedAt.slice(0, 10),
          sizeKB: Math.max(1, Math.round((item.byteSize || 122880) / 1024)),
          deviceSource: `${item.sourceDeviceName}`,
        });
      }
    }
  }

  // 4) 동기화 직후 PC 측 0.5초 지문 대조 결과(computePcSideFingerprintMergePlan) 산출 및 PC 이전 완료 후 모바일 저장 방식(mobilePostSyncMode) 실행
  const latestLocalLedgerAfter = loadLocalPhotoCleanupLedger(ledgerOrigin);
  const latestRemoteLedgerAfter = loadRemotePhotoCleanupLedger();
  let cleanupMergePlan: PcSideFingerprintMergePlan | undefined = precomputedMergePlan;
  if (latestRemoteLedgerAfter) {
    const locList = Object.values(latestLocalLedgerAfter.entries);
    const remList = Object.values(latestRemoteLedgerAfter.entries);
    cleanupMergePlan =
      ledgerOrigin === 'pc'
        ? computePcSideFingerprintMergePlan(locList, remList)
        : computePcSideFingerprintMergePlan(remList, locList);

    // PC 디스크 검증 ACK가 새롭게 갱신된 항목이 있으면 반대쪽 기기(모바일)에도 최신 원장을 브로드캐스트하여
    // safeToFreeOnMobile(verifiedOnPcDisk === true)을 즉시 인식하도록 전달
    if (ledgerOrigin === 'pc' && mirroredPullCount > 0) {
      broadcastDeviceIntegrationStateUpdate({
        photoCleanupLedger: latestLocalLedgerAfter,
      });
    }

    const postMode =
      latestLocalLedgerAfter.mobilePostSyncMode !== 'undecided'
        ? latestLocalLedgerAfter.mobilePostSyncMode
        : latestRemoteLedgerAfter.mobilePostSyncMode;

    if (
      ledgerOrigin === 'mobile' &&
      postMode === 'free_mobile_keep_thumb' &&
      cleanupMergePlan.safeToFreeOnMobile.length > 0 &&
      typeof window !== 'undefined'
    ) {
      // [레드팀 패치 3] verifiedOnPcDisk === true & isOriginalFile === true 검증을 통과한 safeToFreeOnMobile만 폰 비우기 후보로 통지
      window.dispatchEvent(
        new CustomEvent('ghosti_mobile_safe_to_free_ready', {
          detail: {
            safeToFreePhotoIds: cleanupMergePlan.safeToFreeOnMobile.map((e) => e.photoId),
            count: cleanupMergePlan.safeToFreeOnMobile.length,
          },
        })
      );
    }
  }

  const totalCatalogCount = Math.max(
    syncAttempt.totalCatalogCount ?? 0,
    mergedCatalog.length,
    activeLocalPhotos.length + activeLocalDocs.length
  );
  const packSizeMB = Number(Math.max(0.1, (totalCatalogCount * 13) / 1024).toFixed(2));
  emitMonotonic(100, '일치화 완료');
  if (ident.deviceKind === 'pc_master') {
    broadcastDeviceIntegrationStateUpdate({
      pcSyncCompletedAtMs: Date.now(),
      mirrorBackupReadyCount: mobileSyncedCount,
    });
  }
  await new Promise((r) => setTimeout(r, 180));
  return {
    ok: true,
    mergedCatalog,
    totalCatalogCount,
    remotePhotosToMerge,
    remoteDocsToMerge,
    mirroredUploadCount,
    mirroredPullCount,
    mobileSyncAcked,
    mobileSyncedCount,
    backupDirPath,
    packSizeMB,
    cleanupMergePlan,
  };
}

export function startDeviceIntegrationRealtimeRuntime(opts: {
  email: string;
  userId: string;
  onIncomingClip: (clip: GhostiSyncedClipItem, meta?: { isLocalAutoCapture?: boolean }) => void;
  onClipsSynced?: (clips: GhostiSyncedClipItem[]) => void;
  onRemoteMonitorCast?: (packet: RemoteMonitorCastPacket) => void;
  onDevicesUpdated?: (payload: {
    devices: GhostiConnectedDeviceDto[];
    pairingCode: string | null;
    entitlement: GhostiDeviceEntitlementView | null;
    revokedSelf?: boolean;
  }) => void;
  onPairingCompleted?: (info: {
    ok: boolean;
    alreadyPaired?: boolean;
    deviceCount: number;
    reason?: string;
    expectedEmailHint?: string;
  }) => void;
  onSelfRevoked?: (devices: GhostiConnectedDeviceDto[]) => void;
  onTeleportReceived?: (info: {
    fileName: string;
    fullText: string;
    sourceDevice: string;
  }) => void;
}): () => void {
  let disposed = false;
  const normEmail = (opts.email || '').trim().toLowerCase();
  const ident = getThisDeviceIdentity(normEmail);

  let localBus: BroadcastChannel | null = null;
  let osClipTicker: {
    stop: () => void;
    pauseForBackground?: () => void;
    resumeForForeground?: () => void;
  } | null = null;
  let mobileMailboxTicker: { stop: () => void } | null = null;
  let checkingOsClip = false;

  const cleanup = () => {
    disposed = true;
    if (osClipTicker) {
      osClipTicker.stop();
      osClipTicker = null;
    }
    if (mobileMailboxTicker) {
      mobileMailboxTicker.stop();
      mobileMailboxTicker = null;
    }
    if (activeClipboardWorker) {
      try {
        activeClipboardWorker.terminate();
      } catch {
        /* ignore */
      }
      activeClipboardWorker = null;
    }
    if (localBus) {
      try {
        localBus.close();
      } catch {
        /* ignore */
      }
      localBus = null;
    }
    if (activeClipboardPollTimer !== null) {
      window.clearInterval(activeClipboardPollTimer);
      activeClipboardPollTimer = null;
    }
    if (activePairChannel && (activePairClient || supabase)) {
      void (activePairClient || supabase)?.removeChannel(activePairChannel);
      activePairChannel = null;
      activePairClient = null;
      activePairSubscribed = false;
      activePairTopic = '';
    }
  };

  if (!normEmail || !opts.userId || opts.userId === 'guest' || !hasAuthenticatedHubAccountSession()) {
    cleanup();
    return cleanup;
  }

  // 0.00ms 계정 격리 로컬 캐시 즉시 복원 (새로고침·탭 이동 시 2초 대기 없이 D-30 및 연결 기기 상태 즉시 표시)
  const cachedSnap = loadCachedDeviceIntegrationSnapshot(normEmail);
  if (cachedSnap && opts.onDevicesUpdated) {
    opts.onDevicesUpdated({
      devices: cachedSnap.devices,
      pairingCode: cachedSnap.pairingCode,
      entitlement: cachedSnap.entitlement,
    });
  }

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      localBus = new BroadcastChannel(DEVICE_SYNC_BROADCAST_CHANNEL);
      localBus.onmessage = (ev) => {
        if (disposed || !opts.onDevicesUpdated) return;
        const msg = ev.data as {
          type?: string;
          payload?: {
            devices?: GhostiConnectedDeviceDto[];
            entitlement?: GhostiDeviceEntitlementView | null;
          };
        };
        if (msg?.type === 'DEVICE_STATE_UPDATED' && msg.payload) {
          const hasMut =
            Array.isArray(msg.payload.devices) || msg.payload.entitlement !== undefined;
          if (!hasMut) return;
          saveCachedDeviceIntegrationSnapshot(
            {
              ...(msg.payload.devices ? { devices: msg.payload.devices } : {}),
              ...(msg.payload.entitlement !== undefined
                ? { entitlement: msg.payload.entitlement }
                : {}),
            },
            normEmail
          );
          opts.onDevicesUpdated({
            devices: msg.payload.devices || loadCachedDeviceIntegrationSnapshot(normEmail)?.devices || [],
            pairingCode: loadCachedDeviceIntegrationSnapshot(normEmail)?.pairingCode ?? null,
            entitlement:
              msg.payload.entitlement !== undefined
                ? msg.payload.entitlement
                : loadCachedDeviceIntegrationSnapshot(normEmail)?.entitlement ?? null,
          });
        } else if (
          (ev.data as { type?: string })?.type === 'LOCAL_CLIP_SYNCED' &&
          (ev.data as { payload?: GhostiSyncedClipItem })?.payload
        ) {
          const clip = (ev.data as { payload: GhostiSyncedClipItem }).payload;
          opts.onIncomingClip(clip, { isLocalAutoCapture: true });
        }
      };
    }
  } catch {
    /* ignore */
  }

  let realtimeReconnectTimer: number | null = null;
  let realtimeWatchdogTimer: number | null = null;
  let mobileResumeCaptureTimer: number | null = null;
  let settingUpRealtime = false;
  let zCoreUnsubscribe: (() => void) | null = null;
  let capAppStateHandle: { remove?: () => Promise<void> | void } | null = null;

  const clearRealtimeTimers = () => {
    if (realtimeReconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(realtimeReconnectTimer);
      realtimeReconnectTimer = null;
    }
    if (realtimeWatchdogTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(realtimeWatchdogTimer);
      realtimeWatchdogTimer = null;
    }
  };

  const scheduleRealtimeReconnect = (delayMs = 800) => {
    if (disposed || typeof window === 'undefined') return;
    if (realtimeReconnectTimer !== null) return;
    realtimeReconnectTimer = window.setTimeout(() => {
      realtimeReconnectTimer = null;
      if (!disposed && !activePairSubscribed) {
        void setupRealtimeChannel();
      }
    }, delayMs);
  };

  const setupRealtimeChannel = async (forceReconnect = false) => {
    if (disposed || settingUpRealtime) return;
    settingUpRealtime = true;
    try {
      // 모든 클립보드 페이로드가 클라이언트에서 AES-256-GCM 종단간 암호화되며 채널 토픽도 SHA-256 해시로 격리되므로
      // hub-supabase-bridge 왕복·5초 JWT 워치독 대기 없이 공개 Realtime 클라이언트로 0.1초 만에 즉시 직결합니다.
      const sbClient: SupabaseClient | null =
        (await ensureGhostiPublicSupabaseClient()) || supabase;
      if (disposed || !sbClient) {
        scheduleRealtimeReconnect(1200);
        return;
      }

      const emailHash = (await sha256HexBrowser(normEmail)).slice(0, 24);
      const topic = `ghosti:pair:${emailHash}`;
      if (
        !forceReconnect &&
        isRealtimeChannelActuallyHealthy() &&
        activePairTopic === topic &&
        activePairClient === sbClient
      ) {
        return;
      }
      if (activePairChannel && (activePairClient || supabase)) {
        try {
          void (activePairClient || supabase)?.removeChannel(activePairChannel);
        } catch {
          /* ignore */
        }
        activePairChannel = null;
        activePairClient = null;
        activePairSubscribed = false;
      }

      clearRealtimeTimers();
      activePairTopic = topic;
      activePairClient = sbClient;
      const ch = sbClient.channel(topic, {
        config: { broadcast: { self: false } },
      });

      ch.on('broadcast', { event: 'DEVICE_STATE_UPDATED' }, ({ payload }) => {
        if (disposed || !payload || !opts.onDevicesUpdated) return;
        const incomingDevices = Array.isArray(payload.devices)
          ? (payload.devices as GhostiConnectedDeviceDto[])
          : undefined;
        const incomingEnt =
          payload.entitlement !== undefined
            ? (payload.entitlement as GhostiDeviceEntitlementView | null)
            : undefined;
        const revokedDevId =
          typeof payload.revokedDeviceId === 'string' ? payload.revokedDeviceId.trim() : '';
        const prevSnap = loadCachedDeviceIntegrationSnapshot(normEmail);
        // [연동 끊김 버그 근본 차단]: photoCleanupLedger · p2pSyncTunnelReady 등 devices/entitlement가 없는
        // 제어 신호 패킷을 수신했을 때 빈 배열([])로 connectedDevices를 덮어써 연동이 끊기는 현상을 원천 방지합니다.
        const hasDeviceOrEntMutation =
          incomingDevices !== undefined || incomingEnt !== undefined || Boolean(revokedDevId);
        if (hasDeviceOrEntMutation) {
          const rawBaseDevices = incomingDevices ?? prevSnap?.devices ?? [];
          const mergedDevices = revokedDevId
            ? rawBaseDevices.filter((d) => d.device_id !== revokedDevId)
            : rawBaseDevices;
          const mergedEnt = incomingEnt !== undefined ? incomingEnt : prevSnap?.entitlement ?? null;
          const isSelfNowRevoked = Boolean(revokedDevId && revokedDevId === ident.deviceId);
          const isSelfActiveInBroadcast = Boolean(
            !isSelfNowRevoked && mergedDevices.some((d) => d.device_id === ident.deviceId)
          );
          if (isSelfNowRevoked) {
            thisDeviceRevokedLocally = true;
          } else if (isSelfActiveInBroadcast) {
            thisDeviceRevokedLocally = false;
          }
          saveCachedDeviceIntegrationSnapshot(
            {
              ...(incomingDevices !== undefined || Boolean(revokedDevId)
                ? { devices: mergedDevices }
                : {}),
              ...(incomingEnt !== undefined ? { entitlement: mergedEnt } : {}),
            },
            normEmail
          );
          opts.onDevicesUpdated({
            devices:
              incomingDevices !== undefined || Boolean(revokedDevId)
                ? mergedDevices
                : prevSnap?.devices ?? [],
            pairingCode: prevSnap?.pairingCode ?? null,
            entitlement: mergedEnt,
            revokedSelf: isSelfNowRevoked ? true : isSelfActiveInBroadcast ? false : undefined,
          });
          if (isSelfNowRevoked && opts.onSelfRevoked) {
            opts.onSelfRevoked(mergedDevices);
          }
        }
        const mirrorReadyCount = Number(
          payload.mobileSyncUploadedCount ?? payload.mirrorBackupReadyCount ?? 0
        );
        const mobileCompletedAtMs = Number(payload.mobileSyncCompletedAtMs || 0);
        if (
          (mobileCompletedAtMs > 0 || mirrorReadyCount > 0) &&
          payload.senderDeviceId !== ident.deviceId &&
          ident.deviceKind === 'pc_master' &&
          zCoreBridge.isConnected
        ) {
          if (mirrorReadyCount > 0) {
            void pullPendingMirrorOriginalsToPcBackupFolder();
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('ghosti_mobile_mirror_backup_completed', {
                detail: {
                  count: mirrorReadyCount,
                  completedAtMs: mobileCompletedAtMs || Date.now(),
                },
              })
            );
          }
        }
        const mobileProgressPct = Number(payload.mobileSyncProgressPct || 0);
        if (
          mobileProgressPct > 0 &&
          payload.senderDeviceId !== ident.deviceId &&
          ident.deviceKind === 'pc_master' &&
          typeof window !== 'undefined'
        ) {
          window.dispatchEvent(
            new CustomEvent('ghosti_mobile_sync_progress', {
              detail: {
                pct: mobileProgressPct,
                done: Number(payload.mobileSyncDoneCount || 0),
                total: Number(payload.mobileSyncTotalCount || 0),
              },
            })
          );
        }
        const pcCompletedAtMs = Number(payload.pcSyncCompletedAtMs || 0);
        if (
          pcCompletedAtMs > 0 &&
          payload.senderDeviceId !== ident.deviceId &&
          ident.deviceKind === 'mobile' &&
          typeof window !== 'undefined'
        ) {
          window.dispatchEvent(
            new CustomEvent('ghosti_pc_sync_completed', {
              detail: { completedAtMs: pcCompletedAtMs },
            })
          );
        }
        if (
          payload.p2pSyncTunnelReady &&
          payload.senderDeviceId !== ident.deviceId &&
          ident.deviceKind === 'mobile' &&
          typeof window !== 'undefined'
        ) {
          const reqTs = Number(payload.triggerRemoteBackupAtMs || Date.now());
          try {
            localStorage.setItem('ghosti_last_handled_pc_backup_req_ts_v1', String(reqTs));
          } catch {
            /* ignore */
          }
          window.dispatchEvent(
            new CustomEvent('ghosti_pc_p2p_tunnel_ready', {
              detail: {
                requestedStrategy: payload.requestedStrategy,
                triggerRemoteBackupAtMs: reqTs,
              },
            })
          );
        }
        if (
          payload.photoCleanupLedger &&
          payload.senderDeviceId !== ident.deviceId &&
          (payload.photoCleanupLedger as PhotoCleanupLedgerV1).schemaVersion === 1
        ) {
          saveRemotePhotoCleanupLedger(payload.photoCleanupLedger as PhotoCleanupLedgerV1);
        }
      })
        .on('broadcast', { event: 'E2EE_CLIPBOARD_PUSH' }, async ({ payload }) => {
          // [SSOT v5.3] 단발 텍스트 1:1 직송 실시간 수신은 평생 무료 마중물 개방
          if (disposed || thisDeviceRevokedLocally || !payload?.cipherB64 || !payload?.ivB64) return;
          const senderId = String(payload.senderDeviceId || '');
          if (senderId === ident.deviceId) return;
          const hash = String(payload.clipHash || '');
          const createdAtStr = String(payload.createdAt || new Date().toISOString());
          const envKey = buildCanonicalEnvelopeKey(senderId, hash, createdAtStr);
          if (deliveredRemoteEnvelopeKeys.has(envKey)) return;
          if (hash && isDuplicateBurstFromSameSender(senderId, hash)) {
            rememberDeliveredEnvelope(envKey, normEmail);
            return;
          }

          const cachedUid = loadCanonicalE2eeUid(normEmail);
          const plain = await decryptClipboardE2ee(
            String(payload.cipherB64),
            String(payload.ivB64),
            normEmail,
            opts.userId,
            cachedUid ? [cachedUid] : undefined
          );
          if (!plain) return;
          const resolvedHash = hash || (await sha256HexBrowser(plain));
          const resolvedEnvKey = buildCanonicalEnvelopeKey(senderId, resolvedHash, createdAtStr);
          if (deliveredRemoteEnvelopeKeys.has(resolvedEnvKey)) return;
          if (isDuplicateBurstFromSameSender(senderId, resolvedHash)) {
            rememberDeliveredEnvelope(resolvedEnvKey, normEmail);
            return;
          }

          const createdAtMs = Date.parse(createdAtStr) || Date.now();
          const justPushedLocallyNow =
            lastLocalPushTimestampMs > 0 && Date.now() - lastLocalPushTimestampMs < 2200;

          const clipItem: GhostiSyncedClipItem = {
            clipHash: resolvedHash,
            text: plain,
            senderDeviceId: senderId,
            senderName: String(payload.senderName || '연결된 내 기기'),
            createdAt: createdAtStr,
            encryptedE2ee: true,
          };
          const nextClips = pruneSyncedClipsToSevenDays([
            clipItem,
            ...loadCachedSyncedClips(normEmail).filter((c) => c.clipHash !== clipItem.clipHash),
          ]);
          saveCachedSyncedClips(nextClips, normEmail);
          if (opts.onClipsSynced) {
            opts.onClipsSynced(nextClips);
          }

          if (justPushedLocallyNow) {
            rememberDeliveredEnvelope(resolvedEnvKey, normEmail);
            return;
          }

          // 모바일은 일반 PC Ctrl+C 수신 시 7일 보관함 목록만 조용히 갱신하고(알림·자동 클립보드 덮어쓰기 0건),
          // 오직 PC↔PC 및 폰➔PC 수신(pc_master)일 때만 OS 클립보드(Ctrl+V)에 자동 장전합니다.
          if (ident.deviceKind !== 'pc_master') {
            rememberDeliveredEnvelope(resolvedEnvKey, normEmail);
            return;
          }

          const injected = await writeTextToLocalOsClipboard(plain, resolvedHash);
          if (injected) {
            osInjectedEnvelopeKeys.add(resolvedEnvKey);
            rememberDeliveredEnvelope(resolvedEnvKey, normEmail);
            recordDeliveredSenderClipHash(senderId, resolvedHash);
            if (pendingOsInjectClip?.envKey === resolvedEnvKey) {
              pendingOsInjectClip = null;
            }
            opts.onIncomingClip(clipItem, { isLocalAutoCapture: false });
          } else {
            pendingOsInjectClip = { envKey: resolvedEnvKey, item: clipItem, createdAtMs };
            opts.onIncomingClip(clipItem, { isLocalAutoCapture: false });
          }
        })
        .on('broadcast', { event: 'PC_TO_PHONE_CLIP_PUSH' }, async ({ payload }) => {
          if (disposed || thisDeviceRevokedLocally || !payload?.cipherB64 || !payload?.ivB64) return;
          if (ident.deviceKind !== 'mobile') return;
          const senderId = String(payload.senderDeviceId || '');
          if (senderId && senderId === ident.deviceId) return;
          const pushId = String(payload.pushId || '').trim();
          if (pushId && hasPhonePushIdBeenDelivered(pushId, normEmail)) return;
          const cachedUid = loadCanonicalE2eeUid(normEmail);
          const plain = await decryptClipboardE2ee(
            String(payload.cipherB64),
            String(payload.ivB64),
            normEmail,
            opts.userId,
            cachedUid ? [cachedUid] : undefined
          );
          if (!plain || !plain.trim()) return;
          if (pushId) {
            rememberDeliveredPhonePushId(pushId, normEmail);
          }
          const senderName = String(payload.senderName || '내 PC');
          await triggerNativePcClipPushNotification(pushId, plain.trim(), senderName);
        })
        .on('broadcast', { event: 'DIRECT_PHOTO_TO_PC' }, async ({ payload }) => {
          if (disposed || thisDeviceRevokedLocally || !payload) return;
          if (ident.deviceKind !== 'pc_master') return;
          if (!isCurrentAccountSyncUnlocked(normEmail)) return;
          if (payload.senderDeviceId && payload.senderDeviceId === ident.deviceId) return;
          if (typeof window !== 'undefined' && payload.dropId && payload.signedDownloadUrl) {
            window.dispatchEvent(
              new CustomEvent('ghosti_direct_photo_arrived', { detail: payload })
            );
          }
          if (!zCoreBridge.isConnected) return;
          try {
            await fetch(getZCoreUrl('/__sync/direct-photo-drop'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                ...payload,
                accountEmail: normEmail,
              }),
            });
          } catch {
            /* Z-Core background poller handles fallback */
          }
        })
        .on('broadcast', { event: 'MONITOR_CAST_REMOTE' }, ({ payload }) => {
          // [SSOT v5.3] 고스트 캐스트는 평생 무료 마중물 개방
          if (disposed || thisDeviceRevokedLocally || !payload) return;
          const pkt = payload as RemoteMonitorCastPacket;
          if (opts.onRemoteMonitorCast) {
            opts.onRemoteMonitorCast(pkt);
          }
          window.dispatchEvent(new CustomEvent('ghosti_remote_monitor_cast', { detail: pkt }));
        })
        .on('broadcast', { event: 'TELEPORT_OCR_VANGUARD' }, async ({ payload }) => {
          if (disposed || thisDeviceRevokedLocally || !payload) return;
          if (!isCurrentAccountSyncUnlocked(normEmail)) return;
          if (payload.senderDeviceId && payload.senderDeviceId === ident.deviceId) return;
          const fileName = String(payload.fileName || payload.file_name || '스마트폰 사진').trim();
          const sourceDevice = String(payload.sourceDevice || payload.source_device || '내 스마트폰').trim();
          const fullText = String(
            payload.fullText || payload.ocr_text || payload.summary || fileName
          ).trim();
          if (!fullText) return;

          // 1) PC 엔진(/api/teleport/ocr-vanguard)에 선발대 패킷 저장 ➔ Ctrl+0 귀신창 헤더 표시 + Windows OS 클립보드 자동 장전
          if (zCoreBridge.isConnected) {
            try {
              await fetch(getZCoreUrl('/api/teleport/ocr-vanguard'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  ...payload,
                  fileName,
                  file_name: fileName,
                  fullText,
                  ocr_text: fullText,
                  sourceDevice,
                  source_device: sourceDevice,
                }),
              });
            } catch {
              /* ignore */
            }
          }

          // 2) PC OS 클립보드에도 이중 안전 장전 (구버전 엔진·브라우저 환경에서도 메모장 Ctrl+V 즉시 붙여넣기 보장)
          const clipHash = await sha256HexBrowser(fullText);
          await writeTextToLocalOsClipboard(fullText, clipHash);

          // 3) 웹 화면 클립보드 목록 및 도착 토스트 즉시 갱신
          const clipItem: GhostiSyncedClipItem = {
            clipHash,
            text: fullText,
            senderDeviceId: String(payload.senderDeviceId || 'mobile-teleport'),
            senderName: `${sourceDevice} · ${fileName}`,
            createdAt: String(payload.sent_at || new Date().toISOString()),
            encryptedE2ee: true,
          };
          const nextClips = pruneSyncedClipsToSevenDays([
            clipItem,
            ...loadCachedSyncedClips(normEmail).filter((c) => c.clipHash !== clipItem.clipHash),
          ]);
          saveCachedSyncedClips(nextClips, normEmail);
          opts.onIncomingClip(clipItem, { isLocalAutoCapture: false });
          if (opts.onTeleportReceived) {
            opts.onTeleportReceived({ fileName, fullText, sourceDevice });
          }
        })
        .subscribe((status) => {
          if (disposed || activePairChannel !== ch) return;
          if (status === 'SUBSCRIBED') {
            activePairSubscribed = true;
            clearRealtimeTimers();
            if (pendingDeviceStatePacket) {
              const pkt = pendingDeviceStatePacket;
              pendingDeviceStatePacket = null;
              void ch.send({
                type: 'broadcast',
                event: 'DEVICE_STATE_UPDATED',
                payload: pkt,
              });
            }
            if (pendingClipBroadcastPacket) {
              const clipPkt = pendingClipBroadcastPacket;
              pendingClipBroadcastPacket = null;
              void ch.send({
                type: 'broadcast',
                event: 'E2EE_CLIPBOARD_PUSH',
                payload: clipPkt,
              });
            }
            if (pendingPhonePushBroadcastPacket) {
              const phonePkt = pendingPhonePushBroadcastPacket;
              pendingPhonePushBroadcastPacket = null;
              void ch.send({
                type: 'broadcast',
                event: 'PC_TO_PHONE_CLIP_PUSH',
                payload: phonePkt,
              });
            }
            if (pendingTeleportPacket) {
              const tpPkt = pendingTeleportPacket;
              pendingTeleportPacket = null;
              void ch.send({
                type: 'broadcast',
                event: 'TELEPORT_OCR_VANGUARD',
                payload: tpPkt,
              });
            }
          } else if (
            status === 'CHANNEL_ERROR' ||
            status === 'TIMED_OUT' ||
            status === 'CLOSED'
          ) {
            activePairSubscribed = false;
            scheduleRealtimeReconnect(800);
          }
        });

      activePairChannel = ch;
    } finally {
      settingUpRealtime = false;
    }
  };

  activePairReconnectTrigger = () => {
    if (!disposed && !isRealtimeChannelActuallyHealthy()) {
      void setupRealtimeChannel(true);
    }
  };

  const inspectAndPushLocalOsClipboard = async (
    isBaselineOnly = false,
    isUserGesture = false
  ): Promise<'PUSHED' | 'EMPTY' | 'SKIPPED'> => {
    // [SSOT v5.3] 단발 텍스트 1:1 직송은 평생 무료 마중물 개방
    if (disposed || checkingOsClip || thisDeviceRevokedLocally || !hasAuthenticatedHubAccountSession()) {
      return 'SKIPPED';
    }
    checkingOsClip = true;
    try {
      const res = await captureAndPushCurrentOsClipboard({
        email: normEmail,
        userId: opts.userId,
        isBaselineOnly,
        isUserGesture,
      });
      if (!disposed && res.ok && res.item) {
        opts.onIncomingClip(res.item, { isLocalAutoCapture: true });
        return 'PUSHED';
      }
      return res.reason === 'EMPTY' ? 'EMPTY' : 'SKIPPED';
    } catch {
      return 'SKIPPED';
    } finally {
      checkingOsClip = false;
    }
  };

  const syncRemoteMailboxToUi = async (injectToOs: boolean): Promise<void> => {
    // [SSOT v5.3] 단발 텍스트 1:1 직송 수신은 평생 무료 개방 (백엔드가 무료=최신 1건, Pro=7일 500건 자동 분기)
    if (disposed || thisDeviceRevokedLocally || !hasAuthenticatedHubAccountSession()) return;
    const pulled = await pullDelayedE2eeClipboardMailbox({
      email: normEmail,
      userId: opts.userId,
      injectToOsClipboard: injectToOs,
    });
    if (disposed) return;
    if (pulled.items.length > 0 && opts.onClipsSynced) {
      opts.onClipsSynced(pulled.items);
    }
    if (pulled.newlyDeliveredExternal) {
      opts.onIncomingClip(pulled.newlyDeliveredExternal, { isLocalAutoCapture: false });
    } else if (injectToOs && pendingOsInjectClip && ident.deviceKind === 'mobile') {
      schedulePendingOsInjectFlush();
    }
  };

  let pendingInjectFlushTimer: number | null = null;
  let pendingInjectAttempts = 0;

  const tryFlushPendingOsInjectClip = async (): Promise<boolean> => {
    if (disposed || !pendingOsInjectClip) return false;
    const pending = pendingOsInjectClip;
    if (Date.now() - pending.createdAtMs > 10 * 60 * 1000) {
      rememberDeliveredEnvelope(pending.envKey, normEmail);
      pendingOsInjectClip = null;
      return false;
    }
    const justPushedLocallyNow =
      lastLocalPushTimestampMs > 0 && Date.now() - lastLocalPushTimestampMs < 2200;
    if (justPushedLocallyNow) {
      rememberDeliveredEnvelope(pending.envKey, normEmail);
      pendingOsInjectClip = null;
      return false;
    }
    const ok = await writeTextToLocalOsClipboard(pending.item.text, pending.item.clipHash);
    if (!ok) return false;

    osInjectedEnvelopeKeys.add(pending.envKey);
    rememberDeliveredEnvelope(pending.envKey, normEmail);
    recordDeliveredSenderClipHash(pending.item.senderDeviceId, pending.item.clipHash);
    if (pendingOsInjectClip?.envKey === pending.envKey) {
      pendingOsInjectClip = null;
    }
    opts.onIncomingClip(pending.item, { isLocalAutoCapture: false });
    return true;
  };

  function schedulePendingOsInjectFlush(resetAttempts = true): void {
    if (disposed || typeof window === 'undefined' || !pendingOsInjectClip) return;
    if (resetAttempts) {
      pendingInjectAttempts = 0;
    }
    if (pendingInjectFlushTimer !== null) {
      window.clearTimeout(pendingInjectFlushTimer);
      pendingInjectFlushTimer = null;
    }
    const delays = [75, 180, 380, 750];
    const delayMs = delays[Math.min(pendingInjectAttempts, delays.length - 1)];
    pendingInjectFlushTimer = window.setTimeout(async () => {
      pendingInjectFlushTimer = null;
      if (disposed || !pendingOsInjectClip) return;
      const flushed = await tryFlushPendingOsInjectClip();
      if (!flushed && pendingOsInjectClip && pendingInjectAttempts < delays.length - 1) {
        pendingInjectAttempts += 1;
        schedulePendingOsInjectFlush(false);
      }
    }, delayMs);
  }

  const flushPendingNativeMobileClips = async (): Promise<void> => {
    // [SSOT v5.3] 모바일 상단바/공유 시트 단발 텍스트 PC 직송은 평생 무료 마중물 개방
    if (
      disposed ||
      thisDeviceRevokedLocally ||
      !isCapacitorNativeMobileRuntime() ||
      !hasAuthenticatedHubAccountSession()
    ) {
      return;
    }
    try {
      const pending = await consumePendingNativeClipboardOutbound();
      if (disposed || pending.length === 0) return;
      for (const entry of pending.reverse()) {
        if (disposed) break;
        const cleanTxt = String(entry.text || '').trim();
        if (!cleanTxt) continue;
        const pushed = await pushCrossDeviceClipboardText({
          text: cleanTxt,
          email: normEmail,
          userId: opts.userId,
          isAutoOsCapture: true,
        });
        if (!disposed && pushed.ok && pushed.item) {
          opts.onIncomingClip(pushed.item, { isLocalAutoCapture: true });
        }
      }
    } catch {
      /* ignore */
    }
  };

  const isMobileRuntimeVisibleOrNativeActive = (bypassVisibilityGuard: boolean): boolean => {
    if (bypassVisibilityGuard || isCapacitorNativeMobileRuntime()) return true;
    return typeof document === 'undefined' || document.visibilityState === 'visible';
  };

  const triggerMobileForegroundCapture = (
    alsoSyncRemoteAfter = false,
    _initialDelayMs = 25,
    bypassVisibilityGuard = false
  ) => {
    // [전면 재정립 — "앱 열었다 닫기 / iOS [붙여넣기 허용]" 동선 영구 폐기]:
    // 모바일 앱을 열거나 복귀할 때 OS 클립보드를 자동으로 읽거나 덮어쓰지 않으므로
    // 아이폰 [붙여넣기 허용] 팝업과 안드로이드 클립보드 읽기 알림이 0회로 완전 소멸됩니다.
    if (disposed || thisDeviceRevokedLocally || ident.deviceKind !== 'mobile' || typeof window === 'undefined') return;
    if (!isMobileRuntimeVisibleOrNativeActive(bypassVisibilityGuard)) return;
    void flushPendingNativeMobileClips();
    void pullPendingPhonePushInboxToMobile({ email: normEmail, userId: opts.userId });
    if (alsoSyncRemoteAfter) {
      void syncRemoteMailboxToUi(false);
    }
  };

  const pushNativeClipboardAuthContext = () => {
    if (typeof window === 'undefined') return;
    const hubToken = (getSessionToken() || localStorage.getItem('merlin_session_token') || '').trim();
    const canonicalUid = resolveCanonicalE2eeUserId(opts.userId, normEmail);
    const bridgeUrl = resolveHubSupabaseBridgeEndpoint();
    if (!hubToken || !canonicalUid || !normEmail) return;

    if (isCapacitorNativeMobileRuntime()) {
      void syncSharedNativeClipboardAuth({
        email: normEmail,
        canonicalUserId: canonicalUid,
        hubToken,
        deviceId: ident.deviceId,
        deviceName: ident.displayName,
        bridgeUrl,
      });
      return;
    }

    if (ident.deviceKind === 'pc_master' && zCoreBridge.isConnected && !isLocalPcBlockedByOtherAccount()) {
      void fetch(getZCoreUrl('/__sync/auth-context'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: normEmail,
          canonicalUserId: canonicalUid,
          hubToken,
          deviceId: ident.deviceId,
          deviceName: ident.displayName,
          bridgeUrl,
          syncUnlocked: isCurrentAccountSyncUnlocked(normEmail),
        }),
      }).catch(() => {});
    }
  };

  const boot = async () => {
    loadDeliveredEnvelopesOnce(normEmail);
    if (isCapacitorNativeMobileRuntime()) {
      const existingCached = loadCachedSyncedClips(normEmail);
      if (existingCached.length > 0) {
        void syncSharedNativeClipboardHistory(existingCached);
      }
      pushNativeClipboardAuthContext();
      void flushPendingNativeMobileClips();
    }

    // 0) PBKDF2 AES-256-GCM 암호화 키를 백그라운드에서 선행 예열 (첫 Ctrl+C 시 ~400ms 지연 제거)
    void prewarmAccountE2eeKey(normEmail, opts.userId);

    // 1) 실시간 채널 구독을 최우선 0ms 즉시 병렬 착수
    const realtimePromise = setupRealtimeChannel();

    // 2) 초기 클립보드 기준점 비차단 기록 (iOS는 baselineOnly로 changeCount만 기록하여 불필요한 OS 붙여넣기 배너 0회)
    if (ident.deviceKind === 'pc_master') {
      if (zCoreBridge.isConnected) {
        pushNativeClipboardAuthContext();
        void inspectAndPushLocalOsClipboard(true, false);
      }
      zCoreUnsubscribe = zCoreBridge.subscribe((connected) => {
        if (disposed || !connected) return;
        pushNativeClipboardAuthContext();
        if (pendingOsInjectClip) {
          void tryFlushPendingOsInjectClip();
        } else if (!lastObservedOsClipHash) {
          void inspectAndPushLocalOsClipboard(true, false);
        }
      });
    } else {
      // 모바일은 앱 열기 시 OS 클립보드 자동 읽기/덮어쓰기를 수행하지 않음 ([붙여넣기 허용] 팝업 원천 제거)
      const persistedHash = loadLastSyncedOsClipHash(normEmail);
      if (persistedHash && !lastObservedOsClipHash) {
        lastObservedOsClipHash = persistedHash;
      }
      // Capacitor 네이티브 앱(Android/iOS) 백그라운드 복귀 시 7일 보관함 목록만 조용히 동기화
      try {
        const capApp = (
          window as unknown as {
            Capacitor?: {
              Plugins?: {
                App?: {
                  addListener?: (
                    ev: string,
                    cb: (st: { isActive?: boolean }) => void
                  ) => Promise<{ remove?: () => Promise<void> | void }> | { remove?: () => void };
                };
              };
            };
          }
        ).Capacitor?.Plugins?.App;
        if (capApp?.addListener) {
          Promise.resolve(
            capApp.addListener('appStateChange', (st) => {
              if (disposed || !st?.isActive) return;
              if (!isRealtimeChannelActuallyHealthy()) void setupRealtimeChannel(true);
              // 모바일 복귀 시 로컬 복사본을 먼저 PC로 올린 뒤 원격 우체통 수신 (원격 주입이 방금 복사한 글자를 덮어쓰는 레이스 차단)
              triggerMobileForegroundCapture(true);
            })
          )
            .then((handle) => {
              if (disposed) {
                void handle?.remove?.();
              } else {
                capAppStateHandle = handle || null;
              }
            })
            .catch(() => {});
        }
      } catch {
        /* ignore */
      }
    }

    // URL ?pairCode=XXXXXX 또는 로그인 전 보관된 sessionStorage pendingPairCode 소비 즉시 UI 및 상대 기기에 전파
    let pairedViaUrl = false;
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const urlRawCode = (params.get('pairCode') || '').replace(/\D/g, '').slice(0, 6);
      const pendingSessionCode = readPendingQrPairCode() || '';
      const effectivePairCode = urlRawCode.length === 6 ? urlRawCode : pendingSessionCode;
      if (effectivePairCode.length === 6) {
        clearPendingQrPairCode();
        if (params.has('pairCode')) {
          params.delete('pairCode');
          const nextQs = params.toString();
          const cleanUrl = `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}${window.location.hash}`;
          window.history.replaceState(window.history.state, '', cleanUrl);
        }
        const pairRes = await consumeDevicePairingCode6(effectivePairCode);
        if (!disposed) {
          if (pairRes.ok) {
            pairedViaUrl = true;
            saveLastQrPairResult({ code: effectivePairCode, ok: true });
            if (opts.onDevicesUpdated) {
              opts.onDevicesUpdated({
                devices: pairRes.devices,
                pairingCode: loadCachedDeviceIntegrationSnapshot(normEmail)?.pairingCode ?? null,
                entitlement: pairRes.entitlement,
                revokedSelf: false,
              });
            }
            if (opts.onPairingCompleted) {
              opts.onPairingCompleted({
                ok: true,
                alreadyPaired: pairRes.alreadyPaired,
                deviceCount: pairRes.devices.length,
              });
            }
          } else {
            saveLastQrPairResult({
              code: effectivePairCode,
              ok: false,
              reason: pairRes.reason,
              expectedEmailHint: pairRes.expectedEmailHint,
            });
            if (pairRes.reason === 'ACCOUNT_MISMATCH' || pairRes.reason === 'AUTH_REQUIRED') {
              savePendingQrPairCode(effectivePairCode);
            }
            if (opts.onPairingCompleted) {
              opts.onPairingCompleted({
                ok: false,
                deviceCount: loadCachedDeviceIntegrationSnapshot(normEmail)?.devices.length || 0,
                reason: pairRes.reason,
                expectedEmailHint: pairRes.expectedEmailHint,
              });
            }
          }
        }
      }
    }

    const wasUnlockedBeforeBootHb = isCurrentAccountSyncUnlocked(normEmail);
    const shouldInjectOnMailboxPull = ident.deviceKind === 'pc_master';
    const [hb] = await Promise.all([
      pairedViaUrl ? Promise.resolve(null) : syncDeviceHeartbeatAndList(),
      syncRemoteMailboxToUi(shouldInjectOnMailboxPull),
      ident.deviceKind === 'mobile'
        ? pullPendingPhonePushInboxToMobile({ email: normEmail, userId: opts.userId })
        : Promise.resolve(),
      realtimePromise,
    ]);

    if (!disposed && hb?.ok && opts.onDevicesUpdated) {
      const hasPendingPair = Boolean(readPendingQrPairCode());
      const effectiveRevoked = hasPendingPair ? false : hb.revokedSelf;
      opts.onDevicesUpdated({
        devices: effectiveRevoked ? [] : hb.devices,
        pairingCode: hb.pairingCode,
        entitlement: hb.entitlement,
        revokedSelf: effectiveRevoked,
      });
      // 앱 진입/QR 스캔 중에는 이미 해제 상태였던 기기에 대해 중복 '연결 끊김' 토스트를 띄우지 않음
      // (실시간 브로드캐스트 또는 활성 연결 -> 해제 전환 시에만 1회 안내)
      void prewarmAccountE2eeKey(normEmail, opts.userId);
      pushNativeClipboardAuthContext();
      // [SSOT v5.3] 타 기기 35~50KB WebP 썸네일 1초 통합 검색용 PC 직통 터널은 평생 무료 개방
      if (ident.deviceKind === 'pc_master' && !effectiveRevoked) {
        void ensureAndRegisterLocalPcSyncTunnel(normEmail);
      }
      if (!wasUnlockedBeforeBootHb && isCurrentAccountSyncUnlocked(normEmail)) {
        void syncRemoteMailboxToUi(shouldInjectOnMailboxPull);
      }
    }

    // PC 마스터: 탭이 포그라운드(visible)일 때는 Web Worker 800ms 타이머로 UI와 OS 클립보드를 즉각 동기화하고,
    // 다른 크롬 탭(유튜브 등)을 볼 때(hidden)는 로컬 Z-코어 네이티브 데몬(0.12s/1.2s)이 백그라운드 Ctrl+C/Ctrl+V를 100% 독립 전담하므로
    // Web Worker를 즉시 일시정지(terminate)하여 크롬의 '브라우저 속도를 저하시키는 탭' 오탐 경고를 원천 차단합니다!
    let mailboxTickCounter = 0;
    if (osClipTicker) osClipTicker.stop();
    if (mobileMailboxTicker) mobileMailboxTicker.stop();
    if (ident.deviceKind === 'pc_master') {
      let pcWorkerTickCount = 0;
      const onPcWorkerTick = () => {
        if (disposed || thisDeviceRevokedLocally) return;
        const isHiddenNow = typeof document !== 'undefined' && document.visibilityState === 'hidden';
        if (isHiddenNow && zCoreBridge.isConnected) {
          return;
        }
        pcWorkerTickCount += 1;
        if (zCoreBridge.isConnected) {
          void inspectAndPushLocalOsClipboard(false, false);
        }
        // 매 3틱(약 2.4초)마다 원격 우체통·Realtime 건강성 점검
        if (pcWorkerTickCount % 3 === 0) {
          mailboxTickCounter += 1;
          const rtHealthy = isRealtimeChannelActuallyHealthy();
          if (!rtHealthy) {
            void setupRealtimeChannel(true);
            void syncRemoteMailboxToUi(true);
          } else if (mailboxTickCounter % 15 === 0) {
            void syncRemoteMailboxToUi(true);
          }
          if (!isHiddenNow) {
            const cachedDevCount = loadCachedDeviceIntegrationSnapshot(normEmail)?.devices?.length || 0;
            const shouldSyncDevicesNow = cachedDevCount <= 1 ? true : mailboxTickCounter % 125 === 0;
            if (shouldSyncDevicesNow) {
              void syncDeviceHeartbeatAndList().then((hbNext) => {
                if (!disposed && hbNext.ok && opts.onDevicesUpdated) {
                  opts.onDevicesUpdated({
                    devices: hbNext.devices,
                    pairingCode: hbNext.pairingCode,
                    entitlement: hbNext.entitlement,
                    revokedSelf: hbNext.revokedSelf,
                  });
                }
              });
            }
          }
        }
      };

      let lastWorkerHeartbeatMs = 0;
      let workerInstance: Worker | null = null;
      let pendingBlobUrlToRevoke: string | null = null;
      let backupTimerId: number | null = null;

      const terminateClipboardWorker = () => {
        if (pendingBlobUrlToRevoke) {
          try {
            URL.revokeObjectURL(pendingBlobUrlToRevoke);
          } catch {
            /* ignore */
          }
          pendingBlobUrlToRevoke = null;
        }
        if (workerInstance) {
          try {
            workerInstance.terminate();
          } catch {
            /* ignore */
          }
          if (activeClipboardWorker === workerInstance) {
            activeClipboardWorker = null;
          }
          workerInstance = null;
        }
        lastWorkerHeartbeatMs = 0;
      };

      const ensureClipboardWorkerStarted = () => {
        if (disposed || workerInstance) return;
        const isHiddenNow = typeof document !== 'undefined' && document.visibilityState === 'hidden';
        if (isHiddenNow && zCoreBridge.isConnected) return;
        if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
          try {
            const workerCode = 'postMessage(0); setInterval(function(){ postMessage(1); }, 800);';
            const blob = new Blob([workerCode], { type: 'application/javascript' });
            const blobUrl = URL.createObjectURL(blob);
            pendingBlobUrlToRevoke = blobUrl;
            const w = new Worker(blobUrl);
            w.onmessage = (ev) => {
              lastWorkerHeartbeatMs = Date.now();
              if (pendingBlobUrlToRevoke) {
                const urlToFree = pendingBlobUrlToRevoke;
                pendingBlobUrlToRevoke = null;
                try {
                  URL.revokeObjectURL(urlToFree);
                } catch {
                  /* ignore */
                }
              }
              if (ev.data === 1) {
                onPcWorkerTick();
              }
            };
            w.onerror = () => {
              lastWorkerHeartbeatMs = 0;
              if (pendingBlobUrlToRevoke) {
                const urlToFree = pendingBlobUrlToRevoke;
                pendingBlobUrlToRevoke = null;
                try {
                  URL.revokeObjectURL(urlToFree);
                } catch {
                  /* ignore */
                }
              }
            };
            workerInstance = w;
            activeClipboardWorker = w;
          } catch {
            workerInstance = null;
          }
        }
      };

      const startBackupTimerIfNeeded = () => {
        if (disposed || backupTimerId !== null) return;
        const isHiddenNow = typeof document !== 'undefined' && document.visibilityState === 'hidden';
        if (isHiddenNow && zCoreBridge.isConnected) return;
        backupTimerId = window.setInterval(() => {
          const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
          if (hidden && zCoreBridge.isConnected) return;
          if (lastWorkerHeartbeatMs > 0 && Date.now() - lastWorkerHeartbeatMs < 1800) {
            return;
          }
          onPcWorkerTick();
        }, 900);
      };

      const stopBackupTimer = () => {
        if (backupTimerId !== null) {
          window.clearInterval(backupTimerId);
          backupTimerId = null;
        }
      };

      ensureClipboardWorkerStarted();
      startBackupTimerIfNeeded();

      osClipTicker = {
        stop: () => {
          stopBackupTimer();
          terminateClipboardWorker();
        },
        pauseForBackground: () => {
          if (zCoreBridge.isConnected) {
            pushNativeClipboardAuthContext();
            stopBackupTimer();
            terminateClipboardWorker();
          }
        },
        resumeForForeground: () => {
          ensureClipboardWorkerStarted();
          startBackupTimerIfNeeded();
        },
      };
    } else {
      // 모바일: 포그라운드 체류 중에는 OS 클립보드를 건드리지 않고 7일 보관함 UI 목록만 조용히 동기화
      // + PC에서 [지금 일치시키기] 요청 시 WebSocket 브로드캐스트가 지연되더라도 5초 이내 100% 감지하도록 보조 폴링
      let checkingRemoteTunnelReq = false;
      const checkPendingPcRemoteBackupRequest = async () => {
        // [SSOT v5.3] PC 원격 섀도우 동기화 요청 감지는 평생 무료 개방 (mirror 요청은 triggerSyncNow·서버에서 Pro 게이팅)
        if (disposed || thisDeviceRevokedLocally || checkingRemoteTunnelReq) return;
        if (!hasAuthenticatedHubAccountSession()) return;
        checkingRemoteTunnelReq = true;
        try {
          const tunInfo = await callGhostiServerBridge<{
            tunnelUrl?: string;
            deviceTunnelKey?: string;
            requestedStrategy?: PrivateSyncStrategy;
            triggerRemoteBackupAtMs?: number;
          }>('device_get_sync_tunnel', {});
          const reqTs = Number(tunInfo?.triggerRemoteBackupAtMs || 0);
          if (tunInfo?.ok && tunInfo.tunnelUrl && reqTs > 0 && Date.now() - reqTs <= 90_000) {
            const lastHandled = Number(
              localStorage.getItem('ghosti_last_handled_pc_backup_req_ts_v1') || 0
            );
            if (reqTs > lastHandled) {
              localStorage.setItem('ghosti_last_handled_pc_backup_req_ts_v1', String(reqTs));
              if (typeof window !== 'undefined') {
                window.dispatchEvent(
                  new CustomEvent('ghosti_pc_p2p_tunnel_ready', {
                    detail: {
                      requestedStrategy: tunInfo.requestedStrategy,
                      triggerRemoteBackupAtMs: reqTs,
                    },
                  })
                );
              }
            }
          }
        } catch {
          /* ignore */
        } finally {
          checkingRemoteTunnelReq = false;
        }
      };

      const mobileTimerId = window.setInterval(() => {
        if (disposed || thisDeviceRevokedLocally) return;
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
        mailboxTickCounter += 1;
        if (mailboxTickCounter % 2 === 0) {
          void checkPendingPcRemoteBackupRequest();
        }
        const rtHealthy = isRealtimeChannelActuallyHealthy();
        if (!rtHealthy) {
          void setupRealtimeChannel(true);
          void pullPendingPhonePushInboxToMobile({ email: normEmail, userId: opts.userId });
          if (mailboxTickCounter % 2 === 0) {
            void syncRemoteMailboxToUi(false);
          }
        } else if (mailboxTickCounter % 6 === 0) {
          void pullPendingPhonePushInboxToMobile({ email: normEmail, userId: opts.userId });
          void syncRemoteMailboxToUi(false);
        }
      }, 2500);
      mobileMailboxTicker = {
        stop: () => window.clearInterval(mobileTimerId),
      };
    }
  };

  void boot();

  const onBrowserCopy = () => {
    if (disposed) return;
    // 브라우저/앱 내부에서 직접 복사 시 선택 텍스트를 0.06초 내 즉시 감지·암호화 전송 (PC Z-코어 미실행·모바일 모두 작동)
    window.setTimeout(() => {
      if (disposed) return;
      const sel =
        typeof window !== 'undefined' && window.getSelection
          ? window.getSelection()?.toString().trim() || ''
          : '';
      if (ident.deviceKind === 'pc_master' && zCoreBridge.isConnected) {
        void inspectAndPushLocalOsClipboard(false, false);
        return;
      }
      if (sel && sel.length <= 32000) {
        void pushCrossDeviceClipboardText({
          text: sel,
          email: normEmail,
          userId: opts.userId,
          isAutoOsCapture: true,
        }).then((pushed) => {
          if (!disposed && pushed.ok && pushed.item) {
            opts.onIncomingClip(pushed.item, { isLocalAutoCapture: true });
          }
        });
      } else {
        void inspectAndPushLocalOsClipboard(false, false);
      }
    }, 60);
  };

  const onWindowFocus = () => {
    if (disposed) return;
    if (!isRealtimeChannelActuallyHealthy()) {
      void setupRealtimeChannel(true);
    }
    if (ident.deviceKind === 'pc_master') {
      void inspectAndPushLocalOsClipboard(false, false);
      void syncRemoteMailboxToUi(true);
    } else {
      triggerMobileForegroundCapture(true);
    }
  };

  const onVisibility = () => {
    if (disposed) return;
    if (document.visibilityState === 'hidden') {
      osClipTicker?.pauseForBackground?.();
      return;
    }
    if (document.visibilityState === 'visible') {
      osClipTicker?.resumeForForeground?.();
      if (!isRealtimeChannelActuallyHealthy()) {
        void setupRealtimeChannel(true);
      }
      if (ident.deviceKind === 'pc_master') {
        pushNativeClipboardAuthContext();
        void inspectAndPushLocalOsClipboard(false, false);
        void syncRemoteMailboxToUi(true);
      } else {
        triggerMobileForegroundCapture(true);
      }
      const wasAlreadyRevoked = thisDeviceRevokedLocally;
      void syncDeviceHeartbeatAndList().then((hb) => {
        if (!disposed && hb.ok && opts.onDevicesUpdated) {
          opts.onDevicesUpdated({
            devices: hb.revokedSelf ? [] : hb.devices,
            pairingCode: hb.pairingCode,
            entitlement: hb.entitlement,
            revokedSelf: hb.revokedSelf,
          });
          if (hb.revokedSelf && !wasAlreadyRevoked && opts.onSelfRevoked) {
            opts.onSelfRevoked(hb.devices);
          }
        }
      });
    }
  };

  const onOnline = () => {
    if (disposed) return;
    if (!activePairSubscribed) {
      void setupRealtimeChannel();
    }
    void syncRemoteMailboxToUi(ident.deviceKind === 'pc_master');
  };

  const onNativeClipCaptured = () => {
    if (disposed) return;
    void flushPendingNativeMobileClips();
  };

  // Android MainActivity(onWindowFocusChanged/onResume) & iOS SceneDelegate(sceneDidBecomeActive)에서
  // 직접 발사되는 네이티브 포그라운드 복귀 이벤트 — 새로고침 없이 0.1초 만에 양방향 클립보드 즉시 동기화!
  const onNativeAppResumed = (ev: Event) => {
    if (disposed) return;
    const detail = (ev as CustomEvent<{ hasWindowFocus?: boolean }>).detail;
    if (!isRealtimeChannelActuallyHealthy()) {
      void setupRealtimeChannel(true);
    }
    if (ident.deviceKind === 'mobile') {
      triggerMobileForegroundCapture(true, detail?.hasWindowFocus ? 20 : 85, true);
    } else {
      void inspectAndPushLocalOsClipboard(false, false);
      void syncRemoteMailboxToUi(true);
    }
  };

  const onNativePairDeepLink = (ev: Event) => {
    if (disposed) return;
    const rawUrl = String((ev as CustomEvent<{ url?: string }>).detail?.url || '').trim();
    const m = rawUrl.match(/pairCode=(\d{6})/i);
    if (!m || !m[1]) return;
    const code = m[1];
    clearPendingQrPairCode();
    void consumeDevicePairingCode6(code).then((pairRes) => {
      if (disposed) return;
      if (pairRes.ok) {
        saveLastQrPairResult({ code, ok: true });
        if (opts.onDevicesUpdated) {
          opts.onDevicesUpdated({
            devices: pairRes.devices,
            pairingCode: loadCachedDeviceIntegrationSnapshot(normEmail)?.pairingCode ?? null,
            entitlement: pairRes.entitlement,
            revokedSelf: false,
          });
        }
        if (opts.onPairingCompleted) {
          opts.onPairingCompleted({
            ok: true,
            alreadyPaired: pairRes.alreadyPaired,
            deviceCount: pairRes.devices.length,
          });
        }
      } else {
        saveLastQrPairResult({
          code,
          ok: false,
          reason: pairRes.reason,
          expectedEmailHint: pairRes.expectedEmailHint,
        });
        if (pairRes.reason === 'ACCOUNT_MISMATCH' || pairRes.reason === 'AUTH_REQUIRED') {
          savePendingQrPairCode(code);
        }
        if (opts.onPairingCompleted) {
          opts.onPairingCompleted({
            ok: false,
            deviceCount: loadCachedDeviceIntegrationSnapshot(normEmail)?.devices.length || 0,
            reason: pairRes.reason,
            expectedEmailHint: pairRes.expectedEmailHint,
          });
        }
      }
    });
  };

  let lastBroadcastedLedgerTs = 0;
  let lastPulledRemoteLedgerAtMs = 0;
  const pullRemoteCleanupLedgerFromServer = (force = false) => {
    if (disposed || thisDeviceRevokedLocally || !hasAuthenticatedHubAccountSession()) return;
    const now = Date.now();
    if (!force && now - lastPulledRemoteLedgerAtMs < 12_000) return;
    lastPulledRemoteLedgerAtMs = now;
    void callGhostiServerBridge<{ remoteLedger?: PhotoCleanupLedgerV1 | null }>(
      'device_get_cleanup_ledger',
      { deviceId: ident.deviceId }
    )
      .then((res) => {
        if (
          !disposed &&
          res?.ok &&
          res.remoteLedger &&
          res.remoteLedger.schemaVersion === 1 &&
          res.remoteLedger.entries
        ) {
          saveRemotePhotoCleanupLedger(res.remoteLedger);
        }
      })
      .catch(() => {});
  };

  const onLocalCleanupLedgerUpdated = () => {
    if (disposed || thisDeviceRevokedLocally || !hasAuthenticatedHubAccountSession()) return;
    const origin = ident.deviceKind === 'mobile' ? 'mobile' : 'pc';
    const localLedger = loadLocalPhotoCleanupLedger(origin);
    if (localLedger.updatedAtMs <= lastBroadcastedLedgerTs) return;
    lastBroadcastedLedgerTs = localLedger.updatedAtMs;
    broadcastDeviceIntegrationStateUpdate({
      photoCleanupLedger: localLedger,
    });
    void callGhostiServerBridge('device_save_cleanup_ledger', {
      deviceId: ident.deviceId,
      ledger: localLedger,
    }).catch(() => {});
  };

  // 브릿지 시작 즉시 ① 상대 기기가 먼저 정리한 원장을 서버에서 복원 + ② 내 로컬 원장이 있으면 서버에 선행 동기화
  pullRemoteCleanupLedgerFromServer(true);
  {
    const origin = ident.deviceKind === 'mobile' ? 'mobile' : 'pc';
    const initLocal = loadLocalPhotoCleanupLedger(origin);
    if (Object.keys(initLocal.entries || {}).length > 0) {
      lastBroadcastedLedgerTs = initLocal.updatedAtMs;
      void callGhostiServerBridge('device_save_cleanup_ledger', {
        deviceId: ident.deviceId,
        ledger: initLocal,
      }).catch(() => {});
    }
  }

  const onWindowFocusWithLedger = () => {
    onWindowFocus();
    pullRemoteCleanupLedgerFromServer(false);
  };
  const onOnlineWithLedger = () => {
    onOnline();
    pullRemoteCleanupLedgerFromServer(true);
  };
  const onNativeAppResumedWithLedger = (ev: Event) => {
    onNativeAppResumed(ev);
    pullRemoteCleanupLedgerFromServer(true);
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('copy', onBrowserCopy);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', onWindowFocusWithLedger);
    window.addEventListener('online', onOnlineWithLedger);
    window.addEventListener('ghostiNativeClipCaptured', onNativeClipCaptured);
    window.addEventListener('ghostiNativeAppResumed', onNativeAppResumedWithLedger);
    window.addEventListener('ghostiNativePairDeepLink', onNativePairDeepLink);
    window.addEventListener(PHOTO_CLEANUP_LEDGER_EVENT, onLocalCleanupLedgerUpdated);
  }

  return () => {
    clearRealtimeTimers();
    if (mobileResumeCaptureTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(mobileResumeCaptureTimer);
      mobileResumeCaptureTimer = null;
    }
    if (pendingInjectFlushTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(pendingInjectFlushTimer);
      pendingInjectFlushTimer = null;
    }
    if (zCoreUnsubscribe) {
      zCoreUnsubscribe();
      zCoreUnsubscribe = null;
    }
    if (capAppStateHandle?.remove) {
      try {
        void capAppStateHandle.remove();
      } catch {
        /* ignore */
      }
      capAppStateHandle = null;
    }
    activePairReconnectTrigger = null;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('copy', onBrowserCopy);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', onWindowFocusWithLedger);
      window.removeEventListener('online', onOnlineWithLedger);
      window.removeEventListener('ghostiNativeClipCaptured', onNativeClipCaptured);
      window.removeEventListener('ghostiNativeAppResumed', onNativeAppResumedWithLedger);
      window.removeEventListener('ghostiNativePairDeepLink', onNativePairDeepLink);
      window.removeEventListener(PHOTO_CLEANUP_LEDGER_EVENT, onLocalCleanupLedgerUpdated);
    }
    cleanup();
  };
}
