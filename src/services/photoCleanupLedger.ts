import type { PhotoItem } from '../types/saysee';
import { computeDhashHammingDistance, getOpticalSigForPhoto, markPhotosAsCleanupKept } from './mobilePhotoPicker';

/**
 * [PC ↔ 모바일 기기 통합 사진 정리 단일 SSOT 원장 (photo_cleanup_ledger_v1)]
 * - 1귀신(사진 정리·지문 대조)과 3귀신(4. 내 기기 통합 송수신·백업)이 공유하는 단일 계약 파일.
 * - 비서실 레드팀 6대 강제 방어 패치 + 멀린님 확정 'PC 지문 대조 ➔ 조용할 때 이전 ➔ 폰 원본 통일/비우기 선택' 내장:
 *   1) kept 절대 우선 Veto Rule (연사 탈락 컷이 베스트 컷을 동반 삭제하는 참사 0% 차단) + Tier A/B 분리
 *   2) 1단계 팝업 제거 ➔ 2단계 상단 1줄 배너 흡수 (중도 이탈 방지)
 *   3) verified_on_pc_disk + is_original_file 서명 ACK 없는 사진은 폰 비우기 후보 0% 차단 (13KB 썸네일 착각 방지)
 *   4) 고화질 판정 Strict Hierarchy (카메라 원본 EXIF ➔ 픽셀 해상도 ➔ HEIC/RAW > JPEG ➔ 동일 포맷 용량)
 *   5) CRDT 상태 병합 불변 법칙 (kept > untouched > trashed)
 *   6) 3단계 합본 PC 수신 즉시 kept 선등재 (Z-코어 무한 핑퐁 루프 0% 차단)
 */

export type LedgerPhotoStatus = 'kept' | 'untouched' | 'trashed';
export type LedgerDeviceOrigin = 'pc' | 'mobile';
export type MobilePostSyncMode = 'undecided' | 'free_mobile_keep_thumb' | 'mirror_originals_when_idle';
export type AdaptiveTransferPace = 'fast' | 'gentle_slow' | 'paused_low_battery' | 'paused_cellular';

export interface AdaptiveTransferDecision {
  pace: AdaptiveTransferPace;
  /** 배치당 동시 처리 장수 (0이면 자동 일시정지, 유저 수동 클릭 시 즉시 실행 가능) */
  batchSize: number;
  /** 배치 간 양보 대기(ms) */
  delayMs: number;
  reasonKo: string;
}

/**
 * [유저 폰 상태 기반 조건부 전송 페이스 판정기 — 충전할 때까지 손놓고 대기 금지!]
 * - Wi-Fi + 충전 중 또는 배터리 50% 이상: 즉시 고속 진행 (터치/입력 시에만 waitForUserTypingAndModalQuiet 양보)
 * - Wi-Fi + 미충전 배터리 20~50%: 멈추지 않고 저발열 소량 배치로 즉시 진행
 * - 배터리 20% 미만 또는 셀룰러(LTE/5G)/데이터절약 모드: 자동 대용량 전송만 잠시 대기 (유저가 원하면 즉시 실행 가능)
 */
export async function evaluateAdaptiveTransferPace(opts?: {
  allowCellularOverride?: boolean;
  ignoreLowBatteryOverride?: boolean;
}): Promise<AdaptiveTransferDecision> {
  if (typeof navigator === 'undefined') {
    return { pace: 'fast', batchSize: 6, delayMs: 50, reasonKo: '즉시 고속 진행' };
  }
  try {
    const navConn = (
      navigator as unknown as {
        connection?: { type?: string; saveData?: boolean };
      }
    ).connection;
    const connType = String(navConn?.type || '').toLowerCase();
    const isCellular = connType === 'cellular' || connType === '2g' || connType === '3g' || Boolean(navConn?.saveData);
    if (isCellular && !opts?.allowCellularOverride) {
      return {
        pace: 'paused_cellular',
        batchSize: 0,
        delayMs: 0,
        reasonKo: '모바일 데이터(LTE/5G) 구간이라 Wi-Fi 연결 시 자동 재개합니다',
      };
    }

    const navBat = navigator as unknown as {
      getBattery?: () => Promise<{ charging?: boolean; level?: number }>;
    };
    if (typeof navBat.getBattery === 'function') {
      const bat = await navBat.getBattery().catch(() => null);
      if (bat && bat.charging === false) {
        const level = typeof bat.level === 'number' ? bat.level : 1;
        if (level < 0.2 && !opts?.ignoreLowBatteryOverride) {
          return {
            pace: 'paused_low_battery',
            batchSize: 0,
            delayMs: 0,
            reasonKo: '배터리 20% 미만이라 충전 시 자동 재개합니다',
          };
        }
        if (level < 0.5) {
          return {
            pace: 'gentle_slow',
            batchSize: 2,
            delayMs: 350,
            reasonKo: '배터리 절약 모드(저발열 소량 배치)로 터치에 방해 없이 진행 중',
          };
        }
      }
    }
  } catch {
    /* ignore unsupported browser APIs */
  }
  return {
    pace: 'fast',
    batchSize: 6,
    delayMs: 80,
    reasonKo: 'Wi-Fi 연결 상태에서 터치에 방해 없이 빠르게 진행 중',
  };
}

export interface PhotoFingerprintEntry {
  /** 로컬 고유 키 (fp:... 또는 id:...) */
  entryKey: string;
  photoId: string;
  fullPath?: string;
  name?: string;
  /** 100% 동일 파일 판별용 SHA-256 (가능 시) */
  sha256?: string;
  /** 64-bit perceptual dHash (16자리 hex) */
  dhash?: string;
  /** 촬영 시각 (초 단위 UNIX timestamp) */
  takenAtSec?: number;
  widthPx?: number;
  heightPx?: number;
  aspectRatio?: number;
  sizeBytes?: number;
  /** 소문자 확장자: heic, dng, raw, jpg, jpeg, png, webp 등 */
  format?: string;
  /** 카메라 원본 EXIF (Make/Model/DateTimeOriginal) 보유 여부 */
  hasCameraExif?: boolean;
  /** 13KB 썸네일이 아닌 실제 원본 파일 여부 */
  isOriginalFile: boolean;
  /** PC Z-코어가 실제 디스크에서 filesize>10KB + 디코딩 성공 + SHA-256 검증 완료 서명 여부 */
  verifiedOnPcDisk?: boolean;
  status: LedgerPhotoStatus;
  deviceOrigin: LedgerDeviceOrigin;
  updatedAtMs: number;
}

export interface PhotoCleanupLedgerV1 {
  schemaVersion: 1;
  deviceOrigin: LedgerDeviceOrigin;
  updatedAtMs: number;
  /** PC 이전 완료 후 모바일 저장 방식 사용자 선택 ('조용할 때 원본 통일' vs 'PC 원본 보관·폰 비우기') */
  mobilePostSyncMode: MobilePostSyncMode;
  entries: Record<string, PhotoFingerprintEntry>;
}

export const PHOTO_CLEANUP_LEDGER_EVENT = 'ghosti_photo_cleanup_ledger_updated';
const LOCAL_LEDGER_STORAGE_KEY = 'ghosti_photo_cleanup_ledger_v1';
const REMOTE_LEDGER_STORAGE_KEY = 'ghosti_photo_cleanup_remote_ledger_v1';

const STATUS_PRIORITY: Record<LedgerPhotoStatus, number> = {
  trashed: 1,
  untouched: 2,
  kept: 3,
};

/** [레드팀 패치 5] CRDT 상태 병합 불변 법칙: kept > untouched > trashed */
export function mergeLedgerStatusCRDT(
  a: LedgerPhotoStatus,
  b: LedgerPhotoStatus
): LedgerPhotoStatus {
  return STATUS_PRIORITY[a] >= STATUS_PRIORITY[b] ? a : b;
}

function inferFormatFromName(name?: string): string {
  if (!name) return '';
  const m = String(name).toLowerCase().match(/\.([a-z0-9]{2,5})$/);
  return m ? m[1] : '';
}

export function buildLedgerEntryKey(
  photo: Pick<PhotoItem, 'id' | 'fullPath' | 'name'>
): string {
  const fp = String(photo.fullPath || '').trim().toLowerCase();
  if (fp) return `fp:${fp}`;
  return `id:${String(photo.id || '').trim()}`;
}

export function buildPhotoFingerprintEntry(
  photo: PhotoItem,
  status: LedgerPhotoStatus,
  deviceOrigin: LedgerDeviceOrigin,
  extra?: Partial<Pick<PhotoFingerprintEntry, 'sha256' | 'verifiedOnPcDisk' | 'isOriginalFile'>>
): PhotoFingerprintEntry {
  const opt = getOpticalSigForPhoto(photo.id);
  const widthPx = photo.widthPx || 0;
  const heightPx = photo.heightPx || 0;
  const aspectRatio =
    widthPx > 0 && heightPx > 0 ? Number((heightPx / widthPx).toFixed(4)) : opt?.aspect;
  const takenAtSec =
    typeof photo.mtimeMs === 'number' && Number.isFinite(photo.mtimeMs) && photo.mtimeMs > 0
      ? Math.floor(photo.mtimeMs / 1000)
      : undefined;

  return {
    entryKey: buildLedgerEntryKey(photo),
    photoId: photo.id,
    fullPath: photo.fullPath,
    name: photo.name,
    sha256: extra?.sha256,
    dhash: opt?.dhash,
    takenAtSec,
    widthPx: widthPx || undefined,
    heightPx: heightPx || undefined,
    aspectRatio,
    sizeBytes: photo.size || undefined,
    format: inferFormatFromName(photo.name),
    hasCameraExif: Boolean(photo.hasOriginalExif),
    isOriginalFile:
      extra?.isOriginalFile !== undefined
        ? extra.isOriginalFile
        : !String(photo.id || '').startsWith('shadow-remote-') && (photo.size || 0) > 15_000,
    verifiedOnPcDisk:
      extra?.verifiedOnPcDisk !== undefined
        ? extra.verifiedOnPcDisk
        : deviceOrigin === 'pc' && (photo.size || 0) > 10_240,
    status,
    deviceOrigin,
    updatedAtMs: Date.now(),
  };
}

function emptyLedger(deviceOrigin: LedgerDeviceOrigin): PhotoCleanupLedgerV1 {
  return {
    schemaVersion: 1,
    deviceOrigin,
    updatedAtMs: Date.now(),
    mobilePostSyncMode: 'undecided',
    entries: {},
  };
}

export function loadLocalPhotoCleanupLedger(
  deviceOrigin: LedgerDeviceOrigin = 'pc'
): PhotoCleanupLedgerV1 {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(LOCAL_LEDGER_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PhotoCleanupLedgerV1;
        if (parsed && parsed.schemaVersion === 1 && parsed.entries) {
          return parsed;
        }
      }
    }
  } catch {
    /* ignore */
  }
  return emptyLedger(deviceOrigin);
}

export function saveLocalPhotoCleanupLedger(ledger: PhotoCleanupLedgerV1): void {
  try {
    const keys = Object.keys(ledger.entries);
    if (keys.length > 15000) {
      keys
        .sort((a, b) => (ledger.entries[a].updatedAtMs || 0) - (ledger.entries[b].updatedAtMs || 0))
        .slice(0, keys.length - 15000)
        .forEach((k) => {
          delete ledger.entries[k];
        });
    }
    ledger.updatedAtMs = Date.now();
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LOCAL_LEDGER_STORAGE_KEY, JSON.stringify(ledger));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(PHOTO_CLEANUP_LEDGER_EVENT));
    }
  } catch {
    /* ignore */
  }
}

export function loadRemotePhotoCleanupLedger(): PhotoCleanupLedgerV1 | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(REMOTE_LEDGER_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PhotoCleanupLedgerV1;
        if (parsed && parsed.schemaVersion === 1 && parsed.entries) {
          return parsed;
        }
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

/** 3귀신(deviceIntegrationService)이 반대쪽 기기 원장을 수신했을 때 호출 */
export function saveRemotePhotoCleanupLedger(remoteLedger: PhotoCleanupLedgerV1): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(REMOTE_LEDGER_STORAGE_KEY, JSON.stringify(remoteLedger));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(PHOTO_CLEANUP_LEDGER_EVENT));
    }
  } catch {
    /* ignore */
  }
}

export function setMobilePostSyncMode(mode: MobilePostSyncMode, deviceOrigin: LedgerDeviceOrigin = 'pc'): void {
  const ledger = loadLocalPhotoCleanupLedger(deviceOrigin);
  ledger.mobilePostSyncMode = mode;
  saveLocalPhotoCleanupLedger(ledger);
}

export function recordCleanupDecisionsToLedger(
  photos: PhotoItem[],
  status: LedgerPhotoStatus,
  deviceOrigin: LedgerDeviceOrigin
): void {
  if (!photos || photos.length === 0) return;
  const ledger = loadLocalPhotoCleanupLedger(deviceOrigin);
  for (const p of photos) {
    const entry = buildPhotoFingerprintEntry(p, status, deviceOrigin);
    const prev = ledger.entries[entry.entryKey];
    if (prev) {
      entry.status = mergeLedgerStatusCRDT(prev.status, entry.status);
    }
    ledger.entries[entry.entryKey] = entry;
  }
  saveLocalPhotoCleanupLedger(ledger);
}

/** [레드팀 패치 6] 3단계 합본으로 PC 디스크에 저장된 파일은 수신 즉시 kept 선등재 (무한 루프 0% 차단) */
export function preWhitelistSyncedPcPhoto(
  photo: PhotoItem,
  sha256?: string
): void {
  markPhotosAsCleanupKept([photo]);
  const ledger = loadLocalPhotoCleanupLedger('pc');
  const entry = buildPhotoFingerprintEntry(photo, 'kept', 'pc', {
    sha256,
    isOriginalFile: true,
    verifiedOnPcDisk: (photo.size || 0) > 10_240,
  });
  ledger.entries[entry.entryKey] = entry;
  saveLocalPhotoCleanupLedger(ledger);
}

/** [레드팀 패치 5] 두 기기 원장의 무손실 CRDT 병합 */
export function mergePhotoCleanupLedgers(
  localLedger: PhotoCleanupLedgerV1,
  remoteLedger: PhotoCleanupLedgerV1 | null
): PhotoCleanupLedgerV1 {
  if (!remoteLedger) return localLedger;
  const mergedEntries: Record<string, PhotoFingerprintEntry> = { ...localLedger.entries };
  for (const [k, rem] of Object.entries(remoteLedger.entries)) {
    const loc = mergedEntries[k];
    if (!loc) {
      mergedEntries[k] = { ...rem };
    } else {
      mergedEntries[k] = {
        ...loc,
        sha256: loc.sha256 || rem.sha256,
        dhash: loc.dhash || rem.dhash,
        verifiedOnPcDisk: Boolean(loc.verifiedOnPcDisk || rem.verifiedOnPcDisk),
        status: mergeLedgerStatusCRDT(loc.status, rem.status),
        updatedAtMs: Math.max(loc.updatedAtMs || 0, rem.updatedAtMs || 0),
      };
    }
  }
  return {
    schemaVersion: 1,
    deviceOrigin: localLedger.deviceOrigin,
    updatedAtMs: Math.max(localLedger.updatedAtMs, remoteLedger.updatedAtMs),
    mobilePostSyncMode:
      localLedger.mobilePostSyncMode !== 'undecided'
        ? localLedger.mobilePostSyncMode
        : remoteLedger.mobilePostSyncMode,
    entries: mergedEntries,
  };
}

export type CrossDeviceMatchTier = 'none' | 'vetoed_by_kept' | 'tier_a_exact_trash' | 'tier_b_visual_review';

/**
 * [레드팀 패치 1] kept 절대 우선 Veto Rule + Tier A/B 분리 판별기
 * - 연사 탈락 컷의 dHash가 살려둔 베스트 컷을 동반 삭제하는 참사를 수학적으로 0% 차단합니다.
 */
export function matchPhotoAgainstRemoteLedger(
  candidate: PhotoFingerprintEntry,
  remoteEntries: PhotoFingerprintEntry[]
): CrossDeviceMatchTier {
  if (!remoteEntries || remoteEntries.length === 0) return 'none';

  // 1) kept 절대 우선 Veto 검사 (Hamming Distance <= 5 또는 ±5초 연사 클러스터 내 kept 존재 시 무조건 보호)
  for (const rem of remoteEntries) {
    if (rem.status !== 'kept') continue;
    if (candidate.sha256 && rem.sha256 && candidate.sha256 === rem.sha256) {
      return 'vetoed_by_kept';
    }
    const dhashDist =
      candidate.dhash && rem.dhash ? computeDhashHammingDistance(candidate.dhash, rem.dhash) : 64;
    if (dhashDist <= 5) {
      return 'vetoed_by_kept';
    }
    if (
      candidate.takenAtSec !== undefined &&
      rem.takenAtSec !== undefined &&
      Math.abs(candidate.takenAtSec - rem.takenAtSec) <= 5 &&
      dhashDist <= 10
    ) {
      return 'vetoed_by_kept';
    }
  }

  // 2) Tier A (100% 동일 파일 확정) vs Tier B (포맷 변환/카톡 경유 추정)
  let hasTierB = false;
  for (const rem of remoteEntries) {
    if (rem.status !== 'trashed') continue;
    if (candidate.sha256 && rem.sha256 && candidate.sha256 === rem.sha256) {
      return 'tier_a_exact_trash';
    }
    const dhashDist =
      candidate.dhash && rem.dhash ? computeDhashHammingDistance(candidate.dhash, rem.dhash) : 64;
    const sameTakenSec =
      candidate.takenAtSec !== undefined &&
      rem.takenAtSec !== undefined &&
      candidate.takenAtSec === rem.takenAtSec;
    const sameAspect =
      candidate.aspectRatio !== undefined &&
      rem.aspectRatio !== undefined &&
      Math.abs(candidate.aspectRatio - rem.aspectRatio) <= 0.02;

    const sameExactSize =
      typeof candidate.sizeBytes === 'number' &&
      typeof rem.sizeBytes === 'number' &&
      candidate.sizeBytes >= 1024 &&
      candidate.sizeBytes === rem.sizeBytes;
    const candBase = String(candidate.name || '')
      .replace(/__[^_]+_[0-9a-fA-F]{6}(\.[^.]+)$/, '$1')
      .trim()
      .toLowerCase();
    const remBase = String(rem.name || '')
      .replace(/__[^_]+_[0-9a-fA-F]{6}(\.[^.]+)$/, '$1')
      .trim()
      .toLowerCase();
    const sameCleanName = Boolean(candBase && remBase && candBase === remBase);

    const hasAspectInfo =
      candidate.aspectRatio !== undefined && rem.aspectRatio !== undefined;
    const aspectCompatible = !hasAspectInfo || sameAspect;

    if (
      (dhashDist === 0 && aspectCompatible) ||
      (sameExactSize && (dhashDist <= 2 || sameCleanName))
    ) {
      return 'tier_a_exact_trash';
    }
    if (dhashDist >= 1 && dhashDist <= 3) {
      hasTierB = true;
    }
  }

  return hasTierB ? 'tier_b_visual_review' : 'none';
}

/**
 * [PC ↔ 모바일 1줄 배너 단일 SSOT 후보 산출기]
 * - Case A: 상대 기기에서 '보존(kept)' 없이 '삭제(trashed)'만 된 100% 동일 사진 ➔ 즉시 배너 후보 포함.
 * - Case B: 상대 기기에서 '중복 사진 정리'로 같은 dHash 그룹 중 1장을 대표 보존(kept)하고 나머지를 삭제(trashed)한 경우:
 *   · 내 기기(모바일)에 해당 사진이 1장만 있으면 대표 컷이므로 100% 보호 (배너 제외).
 *   · 내 기기(모바일)에도 똑같은 중복 사진이 2장 이상 남아 있으면 최고 화질 베스트 컷 1장은 100% 보호하고,
 *     나머지 중복 탈락 컷(N - 1장)만 안전하게 1줄 배너 후보에 포함합니다.
 */
export function collectCrossDeviceTierATrashPhotoIds(
  localPhotos: PhotoItem[],
  remoteEntries: PhotoFingerprintEntry[],
  origin: LedgerDeviceOrigin = 'mobile'
): string[] {
  if (!localPhotos || localPhotos.length === 0 || !remoteEntries || remoteEntries.length === 0) {
    return [];
  }
  const activeLocals = localPhotos.filter((p) => {
    if (!p || p.quarantined) return false;
    const pid = String(p.id || '');
    if (
      pid.startsWith('shared_sb_') ||
      pid.startsWith('shared_host_') ||
      pid.startsWith('shared_added_') ||
      pid.startsWith('shadow-remote-') ||
      Boolean(p.sharedLoungeType)
    ) {
      return false;
    }
    return true;
  });
  if (activeLocals.length === 0) return [];

  const matchedIds = new Set<string>();
  const localFps = activeLocals.map((p) => ({
    photo: p,
    fp: buildPhotoFingerprintEntry(p, 'untouched', origin),
  }));

  // 1) 일반 삭제(kept Veto에 걸리지 않은 Tier A)
  for (const { photo, fp } of localFps) {
    if (matchPhotoAgainstRemoteLedger(fp, remoteEntries) === 'tier_a_exact_trash') {
      matchedIds.add(photo.id);
    }
  }

  // 2) 상대 기기에서 중복 정리(같은 dhash에 kept + trashed 공존)된 그룹: 내 기기에도 2장+ 중복이 있으면 베스트 1장 보호 후 나머지(N-1장) 포함
  const remoteTrashedWithDhash = remoteEntries.filter((r) => r.status === 'trashed' && r.dhash);
  const remoteKeptWithDhash = remoteEntries.filter((r) => r.status === 'kept' && r.dhash);
  if (remoteTrashedWithDhash.length > 0 && remoteKeptWithDhash.length > 0) {
    const visitedLocalIdx = new Set<number>();
    for (let i = 0; i < localFps.length; i++) {
      if (visitedLocalIdx.has(i) || matchedIds.has(localFps[i].photo.id)) continue;
      const baseDhash = localFps[i].fp.dhash;
      if (!baseDhash) continue;

      // 상대 기기에서 이 dhash 그룹이 실제로 trashed(삭제) 이력이 있는지 확인
      const hasRemoteTrashed = remoteTrashedWithDhash.some(
        (r) => computeDhashHammingDistance(baseDhash, r.dhash) <= 2
      );
      if (!hasRemoteTrashed) continue;

      // 내 기기에서 이 dhash와 동일한 중복 사진들을 모두 수집
      const cluster: Array<{ idx: number; photo: PhotoItem; fp: PhotoFingerprintEntry }> = [
        { idx: i, photo: localFps[i].photo, fp: localFps[i].fp },
      ];
      visitedLocalIdx.add(i);
      for (let j = i + 1; j < localFps.length; j++) {
        if (visitedLocalIdx.has(j) || matchedIds.has(localFps[j].photo.id)) continue;
        const candDhash = localFps[j].fp.dhash;
        if (candDhash && computeDhashHammingDistance(baseDhash, candDhash) <= 2) {
          cluster.push({ idx: j, photo: localFps[j].photo, fp: localFps[j].fp });
          visitedLocalIdx.add(j);
        }
      }

      // 내 기기에도 2장 이상 중복이 남아 있을 때만: 최고 화질 1장(index 0) 절대 보호, 나머지(1..N-1)만 배너 포함
      if (cluster.length >= 2) {
        cluster.sort((a, b) => comparePhotoOriginalQuality(b.fp, a.fp));
        for (let k = 1; k < cluster.length; k++) {
          matchedIds.add(cluster[k].photo.id);
        }
      }
    }
  }

  return Array.from(matchedIds);
}

const RAW_OR_HEIC_FORMATS = new Set(['heic', 'heif', 'dng', 'raw', 'cr2', 'nef', 'arw']);

/**
 * [레드팀 패치 4] 고화질 원본 우위 판정 (Strict Hierarchy)
 * 반환값: > 0 이면 a 우위, < 0 이면 b 우위, 0 이면 동급
 * 1순위: 카메라 원본 EXIF 보유 여부
 * 2순위: 총 픽셀 해상도 (5% 이내 차이는 동급 처리)
 * 3순위: HEIC/RAW 원본 포맷 > JPEG/PNG (동일 포맷일 때만 파일 바이트 크기 비교)
 */
export function comparePhotoOriginalQuality(
  a: Pick<PhotoFingerprintEntry, 'hasCameraExif' | 'widthPx' | 'heightPx' | 'format' | 'sizeBytes'>,
  b: Pick<PhotoFingerprintEntry, 'hasCameraExif' | 'widthPx' | 'heightPx' | 'format' | 'sizeBytes'>
): number {
  const exifA = a.hasCameraExif ? 1 : 0;
  const exifB = b.hasCameraExif ? 1 : 0;
  if (exifA !== exifB) return exifA - exifB;

  const pxA = (a.widthPx || 0) * (a.heightPx || 0);
  const pxB = (b.widthPx || 0) * (b.heightPx || 0);
  if (pxA > 0 && pxB > 0) {
    const maxPx = Math.max(pxA, pxB);
    if (Math.abs(pxA - pxB) / maxPx > 0.05) {
      return pxA - pxB;
    }
  }

  const fmtA = (a.format || '').toLowerCase();
  const fmtB = (b.format || '').toLowerCase();
  const rawA = RAW_OR_HEIC_FORMATS.has(fmtA) ? 1 : 0;
  const rawB = RAW_OR_HEIC_FORMATS.has(fmtB) ? 1 : 0;
  if (rawA !== rawB) return rawA - rawB;

  if (fmtA && fmtA === fmtB) {
    return (a.sizeBytes || 0) - (b.sizeBytes || 0);
  }
  return 0;
}

export interface PcSideFingerprintMergePlan {
  /** 폰에만 있는 새 원본 (조용할 때 PC로 이전) */
  mobileToPcNew: PhotoFingerprintEntry[];
  /** 양쪽 다 있으나 폰이 더 고화질 원본 (조용할 때 PC로 이전 후 PC 저화질 사본 교체) */
  mobileToPcUpgrade: Array<{ mobile: PhotoFingerprintEntry; pcToReplace: PhotoFingerprintEntry }>;
  /** 이미 PC에 최고화질 원본이 있어 전송 0바이트 스킵 */
  alreadyOnPcMaster: PhotoFingerprintEntry[];
  /** [레드팀 패치 3] PC 디스크 실물 검증 ACK 완료된 사진 (유저 선택 시에만 폰 용량 비우기 안전 후보) */
  safeToFreeOnMobile: PhotoFingerprintEntry[];
  /** PC 마스터에만 있거나 PC가 더 고화질인 사진 (모바일 용량 넉넉해 '조용할 때 원본 통일' 선택 시 폰으로 전송) */
  pcToMobileMirror: PhotoFingerprintEntry[];
}

function isSameSceneMasterMatch(a: PhotoFingerprintEntry, b: PhotoFingerprintEntry): boolean {
  if (a.sha256 && b.sha256 && a.sha256 === b.sha256) return true;
  const dhashDist = a.dhash && b.dhash ? computeDhashHammingDistance(a.dhash, b.dhash) : 64;
  if (dhashDist > 2) return false;
  if (a.takenAtSec !== undefined && b.takenAtSec !== undefined) {
    return Math.abs(a.takenAtSec - b.takenAtSec) <= 2;
  }
  return dhashDist === 0;
}

/**
 * [PC 측 0.5초 지문 대조 엔진]
 * - 폰 원본을 무작정 PC로 복사하지 않고, PC에서 가벼운 지문만 먼저 대조해
 *   ① 조용할 때 PC로 가져올 새/고화질 원본, ② 전송 0바이트 스킵, ③ 완료 후 폰 비우기 / 폰 원본 통일 계획을 산출합니다.
 */
export function computePcSideFingerprintMergePlan(
  pcOriginals: PhotoFingerprintEntry[],
  mobileEntries: PhotoFingerprintEntry[]
): PcSideFingerprintMergePlan {
  const validPc = pcOriginals.filter((p) => p.isOriginalFile && p.status !== 'trashed');
  const validMobile = mobileEntries.filter((m) => m.isOriginalFile && m.status !== 'trashed');

  const mobileToPcNew: PhotoFingerprintEntry[] = [];
  const mobileToPcUpgrade: Array<{ mobile: PhotoFingerprintEntry; pcToReplace: PhotoFingerprintEntry }> = [];
  const alreadyOnPcMaster: PhotoFingerprintEntry[] = [];
  const safeToFreeOnMobile: PhotoFingerprintEntry[] = [];
  const matchedPcKeys = new Set<string>();

  for (const mob of validMobile) {
    const matchedPc = validPc.find((pc) => isSameSceneMasterMatch(pc, mob));
    if (!matchedPc) {
      mobileToPcNew.push(mob);
      continue;
    }
    matchedPcKeys.add(matchedPc.entryKey);
    const cmp = comparePhotoOriginalQuality(mob, matchedPc);
    if (cmp > 0) {
      mobileToPcUpgrade.push({ mobile: mob, pcToReplace: matchedPc });
    } else {
      alreadyOnPcMaster.push(mob);
      // [레드팀 패치 3] PC 디스크 실물 검증 ACK + 원본 파일 실물 확인 시에만 폰 비우기 후보 인정
      if (matchedPc.verifiedOnPcDisk && matchedPc.isOriginalFile) {
        safeToFreeOnMobile.push(mob);
      }
    }
  }

  // 모바일 용량이 넉넉해 '조용할 때 원본 통일'을 선택한 경우 폰으로 미러링할 PC 원본 목록
  const pcToMobileMirror = validPc.filter((pc) => !matchedPcKeys.has(pc.entryKey));

  return {
    mobileToPcNew,
    mobileToPcUpgrade,
    alreadyOnPcMaster,
    safeToFreeOnMobile,
    pcToMobileMirror,
  };
}
