/**
 * 🪪 여권(얼굴 인식키) 조용한 등록 흐름 — 2026-11-21 멀린님 확정 (D-35)
 *
 * 철학: 유저는 여권의 용어·규칙을 몰라도 된다. 뒤에서 조용히 찾고, 필요할 때만 짧게 묻는다.
 *  1) 첫날엔 '내 사진'만 등록 (이름은 실명, 별명은 내부적으로 함께 묶어 검색)
 *  2) 내 사진 등록이 끝나면, 가족으로 보이는 얼굴이 있을 때만 "가족 사진도 등록할까요?"를 따로 묻는다
 *  3) 이후에는 날짜 고정 없이 '사진 활동(검색·추가)'이 있을 때만, 활동 1회당 1번, 내 것 → 가족 순으로 묻는다
 *  4) 등록에서 뺀 사진 / 프로필에서 지운 사진은 다시 추천하지 않는다
 *  5) 비서에게 "얼굴 인식키 등록", "가족 얼굴 등록하자" 등으로 말하면 즉시 왼쪽 등록 화면을 연다
 *
 * 화면 용어: 유저 화면에는 '여권' / '시기별 다양한 얼굴 인식키 사진 등록'만 쓴다 (슬롯·바구니 등 내부 용어 0건).
 */
import { useSaySeeStore } from '../store/useSaySeeStore';
import { hasActiveGhostiLoginSession } from './zCoreBridge';
import type { FaceMemberCluster, PhotoItem, YearlyFaceBestCut } from '../types/saysee';
import {
  loadGhostPassportBook,
  saveGhostPassportBook,
  loadGhostSecretaryState,
  upsertPassportMember,
  isRelationTagOnly,
} from './ghostSecretaryEngine';
import {
  buildPassportExtrasFromClusters,
  deleteGhostPassportMemberFromCloud,
  pullGhostPassportsFromCloud,
  pushGhostPassportsToCloud,
  reconcileCloudPassportsWithFaceClusters,
  removeCachedCloudPassportByName,
} from './ghostPassportSync';
import {
  appendUniquePrototypes,
  extractClusterPrototypes,
  extractSingleFaceFromFileForPassport,
  getScopedFaceStorageKey,
  isNonPortraitOrAiPhoto,
  isOnDeviceFaceScanRunning,
  maxPrototypeCosineSim,
  runOnDeviceFacePassportScan,
  saveCachedOnDeviceFaceClusters,
} from './ai/onDeviceFacePassportEngine';
import {
  buildAutoMultiConditionSeedClusters,
  saveCustomFaceRegistration,
} from '../store/slices/storeSharedRefs';

export type PassportRegMode = 'self' | 'family';

export const PASSPORT_REG_STATE_KEY = 'ghosti_passport_registration_v1';
export const PASSPORT_REG_PENDING_OPEN_KEY = 'ghosti_passport_reg_pending_open';
export const PASSPORT_REG_OPEN_EVENT = 'ghosti_passport_reg_open';
export const PASSPORT_REG_DONE_EVENT = 'ghosti_passport_reg_completed';
export const PASSPORT_REG_STATE_EVENT = 'ghosti_passport_reg_state_updated';
export const PASSPORT_SCAN_FINISHED_EVENT = 'ghosti_passport_scan_finished';

interface QueuedUserPassportWait {
  mode: PassportRegMode;
  nickname: string;
  requestedAt: number;
}

let queuedUserPassportWait: QueuedUserPassportWait | null = null;

export function queueUserPassportWait(mode: PassportRegMode, nickname: string): void {
  queuedUserPassportWait = { mode, nickname, requestedAt: Date.now() };
}

export function peekQueuedUserPassportWait(): QueuedUserPassportWait | null {
  if (!queuedUserPassportWait) return null;
  if (Date.now() - queuedUserPassportWait.requestedAt > 5 * 60 * 1000) {
    queuedUserPassportWait = null;
    return null;
  }
  return queuedUserPassportWait;
}

export function consumeQueuedUserPassportWait(): QueuedUserPassportWait | null {
  const cur = peekQueuedUserPassportWait();
  queuedUserPassportWait = null;
  return cur;
}

export function notifyPassportFaceScanFinished(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new Event(PASSPORT_REG_STATE_EVENT));
    window.dispatchEvent(new Event(PASSPORT_SCAN_FINISHED_EVENT));
  } catch {
    /* ignore */
  }
}

/** 사진이 거의 없는 업무용 PC는 여권 질문 자체를 생략 (기존 기준 유지) */
/** 본인('나')·가족 공통 단일 기준: 동일 인물이 최소 3장 이상 등장할 때만 제안 (1~2장 행인·오탐 배제) */
export const PASSPORT_MIN_FACE_PHOTOS_FOR_ASK = 3;
/** '가족으로 보이는 얼굴' 최소 등장 사진 수 (본인과 동일하게 3장 이상) */
export const FAMILY_MIN_PHOTOS = 3;
/** 한 화면에 순차 표시할 최대 후보 인원 수 (등록 인물 총량 자체는 무제한 — 등록·제외 시 남은 인원이 자동 순차 노출) */
export const MAX_PASSPORT_CANDIDATE_FACES = 12;
const MAX_FACES = MAX_PASSPORT_CANDIDATE_FACES;

export interface PassportRegState {
  /** 유저가 '이게 나'라고 고른 얼굴 묶음 */
  selfClusterId?: string;
  /** 여권에 등록된 사진 키 (`clusterId::photoFile`) */
  confirmedKeys: string[];
  /** 본인 여권에 확정 저장된 시기별 사진 영구 스냅샷 (클러스터 재스캔·ID 변경 시에도 내 프로필 여권이 절대 비지 않도록 보존) */
  confirmedSelfCuts?: YearlyFaceBestCut[];
  /** 등록에서 뺐거나 프로필에서 지운 사진 키 → 다시 추천 금지 */
  rejectedKeys: string[];
  /** 가족 등록 화면에서 '이분은 아님'으로 뺀 얼굴 묶음 */
  dismissedClusterIds: string[];
  /** 재스캔으로 clusterId가 바뀌어도 제외한 인물이 다시 뜨지 않도록 대표 사진 + 얼굴 좌표 버킷 서명 보관 */
  dismissedSignatures?: string[];
  /** 첫 등록 제안을 한 번이라도 보여줬는지 */
  firstOfferShown?: boolean;
  /** 사진 활동 카운터 (검색·사진 추가 시 증가) */
  activitySeq: number;
  /** 마지막으로 질문(카드·칩)을 보여준 활동 번호 → 활동 1회당 1번만 */
  lastPromptedSeq?: number;
  /** 마지막 질문 시각(ms) — 같은 활동 흐름(30분) 안 중복 질문 차단 */
  lastPromptedAt?: number;
}

/** 하나의 '사진 활동' 흐름으로 묶는 시간 */
export const ACTIVITY_SESSION_MS = 30 * 60 * 1000;

const EMPTY_STATE: PassportRegState = {
  confirmedKeys: [],
  confirmedSelfCuts: [],
  rejectedKeys: [],
  dismissedClusterIds: [],
  dismissedSignatures: [],
  activitySeq: 0,
};

export function loadPassportRegState(): PassportRegState {
  try {
    const raw = localStorage.getItem(getScopedFaceStorageKey(PASSPORT_REG_STATE_KEY));
    if (!raw) return { ...EMPTY_STATE };
    const parsed = JSON.parse(raw) as Partial<PassportRegState> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...EMPTY_STATE };
    }
    return {
      ...EMPTY_STATE,
      ...parsed,
      confirmedKeys: Array.isArray(parsed.confirmedKeys) ? parsed.confirmedKeys : [],
      confirmedSelfCuts: Array.isArray(parsed.confirmedSelfCuts) ? parsed.confirmedSelfCuts : [],
      rejectedKeys: Array.isArray(parsed.rejectedKeys) ? parsed.rejectedKeys : [],
      dismissedClusterIds: Array.isArray(parsed.dismissedClusterIds) ? parsed.dismissedClusterIds : [],
      dismissedSignatures: Array.isArray(parsed.dismissedSignatures) ? parsed.dismissedSignatures : [],
      activitySeq: typeof parsed.activitySeq === 'number' ? parsed.activitySeq : 0,
    };
  } catch {
    return { ...EMPTY_STATE };
  }
}

export function loadPassportFlowState(): {
  userRealName: string;
  userAliases: string[];
  myClusterId?: string;
  familyClusterIds: string[];
} {
  const reg = loadPassportRegState();
  const book = loadGhostPassportBook();
  const sec = loadGhostSecretaryState();
  const userRealName = (book.self?.realName || book.self?.nickname || sec.nickname || '').trim();
  const userAliases = Array.from(
    new Set([book.self?.nickname, sec.nickname].map((s) => String(s || '').trim()).filter(Boolean))
  );
  const confirmedClusterIds = Array.from(
    new Set(
      (reg.confirmedKeys || [])
        .map((k) => String(k || '').split('::')[0])
        .filter((cid) => cid && cid !== reg.selfClusterId)
    )
  );
  return {
    userRealName,
    userAliases,
    myClusterId: reg.selfClusterId,
    familyClusterIds: confirmedClusterIds,
  };
}

export function savePassportRegState(next: PassportRegState): void {
  try {
    localStorage.setItem(getScopedFaceStorageKey(PASSPORT_REG_STATE_KEY), JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(PASSPORT_REG_STATE_EVENT, { detail: next }));
  } catch {
    /* ignore */
  }
}

export function cutKey(clusterId: string, cut: Pick<YearlyFaceBestCut, 'representativePhoto' | 'year'>): string {
  return `${clusterId}::${cut.representativePhoto || `y${cut.year}`}`;
}

function liveClusters(): FaceMemberCluster[] {
  return (useSaySeeStore.getState().faceClusters || []).filter((c) => !c.excludedAsPasserby);
}

/** 사진 수 기준 얼굴 묶음 순위 (동일 인물 3장 이상 등장한 묶음만 최다 등장 순으로 정렬) */
export function rankFaceClusters(
  clusters: FaceMemberCluster[],
  limit = MAX_FACES,
  minPhotos = PASSPORT_MIN_FACE_PHOTOS_FOR_ASK
): FaceMemberCluster[] {
  return clusters
    .filter((c) => !c.excludedAsPasserby && (c.matchedPhotoCount || 0) >= minPhotos)
    .slice()
    .sort((a, b) => (b.matchedPhotoCount || 0) - (a.matchedPhotoCount || 0))
    .slice(0, limit);
}

/** 인물 사진 수 (중복 파일 제거) — 업무용 PC 판별 */
export function countFacePhotos(clusters: FaceMemberCluster[]): number {
  const set = new Set<string>();
  clusters.filter((c) => !c.excludedAsPasserby).forEach((c) => (c.matchedPhotoFiles || []).forEach((f) => set.add(f)));
  const fallback = clusters.reduce((a, c) => a + (c.excludedAsPasserby ? 0 : c.matchedPhotoCount || 0), 0);
  return set.size || fallback;
}

/** 파일 경로에서 폴더 경로·귀신 접미사(__폴더_해시6)만 제거한 순수 원본 파일명 키 — (1)/(2) 번호가 붙은 서로 다른 사진(예: 다운로드 (1).jpg vs 다운로드 (2).jpg)은 별개 사진으로 보존 */
function normalizeCutPhotoDedupKey(rawPhoto?: string): string {
  const raw = (rawPhoto || '').trim();
  if (!raw) return '';
  const baseName = raw.split(/[\\/]/).pop() || raw;
  return baseName
    .replace(/__[0-9A-Za-z가-힣_-]{1,18}_[0-9a-f]{6}(?=\.[^.]+$)/i, '')
    .trim()
    .toLowerCase();
}

/** 얼굴 묶음의 시기별 사진 (없으면 대표 사진 1장, 타 폴더·복사본·동일 썸네일 중복 제거 — 기획서 원안대로 임의 장수 잘라내기 없이 전량 보존) */
export function clusterCuts(c: FaceMemberCluster): YearlyFaceBestCut[] {
  const cuts = Array.isArray(c.yearlyBestCuts) && c.yearlyBestCuts.length > 0
    ? c.yearlyBestCuts
    : [
        {
          year: c.representativeYear || new Date().getFullYear(),
          representativePhoto: c.representativePhoto,
          representativeDate: c.representativeDate,
          frontalScore: c.frontalScore,
          opticalSharpness: c.opticalSharpness,
          avatarUrl: c.avatarUrl,
          cropUrl: c.cropUrl,
          boundingBox: c.boundingBox,
        } as YearlyFaceBestCut,
      ];
  const seenPhotoKeys = new Set<string>();
  const seenCropUrls = new Set<string>();
  return cuts
    .filter((cut) => {
      const photoKey = normalizeCutPhotoDedupKey(cut.representativePhoto) || `y${cut.year}`;
      if (seenPhotoKeys.has(photoKey)) return false;
      const cropSig = (cut.cropUrl || cut.avatarUrl || '').trim();
      if (cropSig && cropSig.length > 32 && seenCropUrls.has(cropSig)) return false;
      seenPhotoKeys.add(photoKey);
      if (cropSig && cropSig.length > 32) seenCropUrls.add(cropSig);
      return true;
    })
    .sort((a, b) => b.year - a.year);
}

function clusterDismissSignature(c: Pick<FaceMemberCluster, 'representativePhoto' | 'boundingBox'>): string {
  const photo = (c.representativePhoto || '')
    .replace(/__[0-9A-Za-z가-힣_-]{1,18}_[0-9a-f]{6}(?=\.[^.]+$)/i, '')
    .trim()
    .toLowerCase();
  const box =
    Array.isArray(c.boundingBox) && c.boundingBox.length >= 4
      ? `${Math.round(c.boundingBox[0] / 40)}_${Math.round(c.boundingBox[1] / 40)}`
      : 'nobox';
  return photo ? `${photo}::${box}` : '';
}

/** 아직 묻지 않은(등록·거절 안 된) 시기별 사진 (이미 5장이 채워진 시기 바구니는 자동 재추천 생략) */
export function pendingCutsFor(c: FaceMemberCluster, st: PassportRegState): YearlyFaceBestCut[] {
  const confirmed = new Set(st.confirmedKeys);
  const rejected = new Set(st.rejectedKeys);
  const isSelf = c.clusterId === st.selfClusterId;
  const selfSavedPhotos = isSelf
    ? new Set((st.confirmedSelfCuts || []).map((yc) => yc.representativePhoto).filter(Boolean))
    : new Set<string>();
  const rejectedPhotosForCluster = new Set(
    st.rejectedKeys
      .filter((k) => k.startsWith(`${c.clusterId}::`) || (isSelf && Boolean(st.selfClusterId) && k.startsWith(`${st.selfClusterId}::`)))
      .map((k) => k.split('::')[1])
      .filter(Boolean)
  );

  // [근본 수정]: 이미 이름이 등록된 가족 클러스터 중 클라우드 동기화·자동 매칭으로 confirmedKeys 없이
  // 상단 '현재 등록된 가족 얼굴 인식키'에 표시 중인 경우, 이미 등록된 동일 사진을 하단 후보로 중복 노출하지 않는다.
  const isRegisteredFamily = !isSelf && Boolean((c.registeredName || '').trim());
  const hasExplicitConfirmedForCluster = st.confirmedKeys.some((k) => k.startsWith(`${c.clusterId}::`));
  if (isRegisteredFamily && !hasExplicitConfirmedForCluster) {
    return [];
  }

  // 인물별 고유 시기 바구니(성인 10년 / 미성년 5년)별 이미 등록된 장수를 계산하여,
  // 빈 자리(< 5장)가 남은 바구니나 새 시기의 사진만 조용히 채워주고 이미 5장이 찬 바구니는 중복 재안내하지 않는다.
  const spanYears = c.timelineBucket?.bucketSpanYears === 5 ? 5 : 10;
  const anchorYear = c.timelineBucket?.anchorCreationYear || c.representativeYear || new Date().getFullYear();
  const bucketIndexOf = (year: number) => Math.floor((anchorYear - (year || anchorYear)) / spanYears);
  const confirmedCountByBucket = new Map<number, number>();
  const confirmedDedupPhotos = new Set<string>();
  const confirmedCropSigs = new Set<string>();
  for (const cc of confirmedCutsFor(c, st)) {
    const bIdx = bucketIndexOf(cc.year);
    confirmedCountByBucket.set(bIdx, (confirmedCountByBucket.get(bIdx) || 0) + 1);
    const dk = normalizeCutPhotoDedupKey(cc.representativePhoto);
    if (dk) confirmedDedupPhotos.add(dk);
    const cs = (cc.cropUrl || cc.avatarUrl || '').trim();
    if (cs && cs.length > 32) confirmedCropSigs.add(cs);
  }

  const pendingCountByBucket = new Map<number, number>();
  const out: YearlyFaceBestCut[] = [];
  for (const cut of clusterCuts(c)) {
    const k = cutKey(c.clusterId, cut);
    if (cut.representativePhoto && selfSavedPhotos.has(cut.representativePhoto)) continue;
    if (cut.representativePhoto && rejectedPhotosForCluster.has(cut.representativePhoto)) continue;
    if (confirmed.has(k) || rejected.has(k)) continue;
    const dk = normalizeCutPhotoDedupKey(cut.representativePhoto);
    if (dk && confirmedDedupPhotos.has(dk)) continue;
    const cs = (cut.cropUrl || cut.avatarUrl || '').trim();
    if (cs && cs.length > 32 && confirmedCropSigs.has(cs)) continue;
    const bIdx = bucketIndexOf(cut.year);
    const alreadyInBucket = (confirmedCountByBucket.get(bIdx) || 0) + (pendingCountByBucket.get(bIdx) || 0);
    if (alreadyInBucket >= 5) continue;
    pendingCountByBucket.set(bIdx, (pendingCountByBucket.get(bIdx) || 0) + 1);
    out.push(cut);
  }
  return out;
}

/** 여권에 등록된 시기별 사진 (프로필 표시용 — 클러스터 컷 + 영구 보존된 확정 스냅샷 통합 · 시기 바구니당 최대 5장 상한 보장) */
export function enforceTimelineBucketCap(
  cuts: YearlyFaceBestCut[],
  spanYears: 10 | 5 = 10,
  anchorYearHint?: number
): YearlyFaceBestCut[] {
  if (cuts.length <= 5) return cuts;
  const anchorYear = anchorYearHint || cuts[0]?.year || new Date().getFullYear();
  const countByBucket = new Map<number, number>();
  const out: YearlyFaceBestCut[] = [];
  for (const cut of cuts) {
    const bIdx = Math.max(0, Math.floor((anchorYear - (cut.year || anchorYear)) / spanYears));
    const cur = countByBucket.get(bIdx) || 0;
    if (cur >= 5) continue;
    countByBucket.set(bIdx, cur + 1);
    out.push(cut);
  }
  return out;
}

export function confirmedCutsFor(c: FaceMemberCluster, st: PassportRegState): YearlyFaceBestCut[] {
  const confirmed = new Set(st.confirmedKeys);
  const rejected = new Set(st.rejectedKeys);
  const isSelf = Boolean(st.selfClusterId && c.clusterId === st.selfClusterId);
  const rejectedPhotosForCluster = new Set(
    st.rejectedKeys
      .filter((k) => k.startsWith(`${c.clusterId}::`) || (isSelf && k.startsWith(`${st.selfClusterId}::`)))
      .map((k) => k.split('::')[1])
      .filter(Boolean)
  );
  const fromCluster = clusterCuts(c).filter((cut) => {
    const k = cutKey(c.clusterId, cut);
    const pName = cut.representativePhoto || '';
    if (pName && rejectedPhotosForCluster.has(pName)) return false;
    return confirmed.has(k) && !rejected.has(k);
  });
  const spanYears: 10 | 5 = c.timelineBucket?.bucketSpanYears === 5 ? 5 : 10;
  const anchorYear = c.timelineBucket?.anchorCreationYear || c.representativeYear || new Date().getFullYear();
  if (c.clusterId !== st.selfClusterId || !Array.isArray(st.confirmedSelfCuts) || st.confirmedSelfCuts.length === 0) {
    return enforceTimelineBucketCap(fromCluster, spanYears, anchorYear);
  }
  const seen = new Set(fromCluster.map((cut) => cut.representativePhoto).filter(Boolean));
  const merged = [...fromCluster];
  for (const snap of st.confirmedSelfCuts) {
    const pName = snap.representativePhoto || '';
    const snapKey = cutKey(c.clusterId, snap);
    if (!pName || seen.has(pName) || rejectedPhotosForCluster.has(pName) || rejected.has(snapKey)) continue;
    seen.add(pName);
    merged.push(snap);
  }
  const capped = enforceTimelineBucketCap(
    merged.sort((a, b) => b.year - a.year),
    spanYears,
    anchorYear
  );
  // ⭐️ [핵심 방어]: 구버전에서 6장 이상(예: 15장)이 confirmedKeys / confirmedSelfCuts에 잘못 누적되어 있을 때,
  // 화면에 보이는 5장 중 1장을 지웠는데 뒤에 숨어 있던 6~15번째 사진(다른 인물 사진)이 5장으로 자동 재채움되는 현상을 원천 차단!
  // 시기 바구니 상한(5장) 밖의 초과 잉여 컷이 감지되면 즉시 스토리지에서도 화면 표시분(capped)과 1:1 일치하도록 자동 정화합니다.
  if (merged.length > capped.length) {
    const allowedPhotoSet = new Set(capped.map((cut) => cut.representativePhoto).filter(Boolean));
    const allowedKeySet = new Set(capped.map((cut) => cutKey(c.clusterId, cut)));
    const cleanedConfirmedKeys = st.confirmedKeys.filter((k) => {
      if (!k.startsWith(`${c.clusterId}::`)) return true;
      const pPart = k.split('::')[1] || '';
      return allowedKeySet.has(k) || (Boolean(pPart) && allowedPhotoSet.has(pPart));
    });
    const cleanedSelfCuts = (st.confirmedSelfCuts || []).filter(
      (yc) => Boolean(yc.representativePhoto) && allowedPhotoSet.has(yc.representativePhoto)
    );
    try {
      localStorage.setItem(
        PASSPORT_REG_STATE_KEY,
        JSON.stringify({
          ...st,
          confirmedKeys: cleanedConfirmedKeys,
          confirmedSelfCuts: cleanedSelfCuts,
        })
      );
    } catch {
      /* ignore */
    }
  }
  return capped;
}

export function findSelfCluster(st = loadPassportRegState()): FaceMemberCluster | null {
  if (!st.selfClusterId) return null;
  const clusters = liveClusters();
  let found = clusters.find((c) => c.clusterId === st.selfClusterId) || null;
  if (!found && (st.confirmedKeys.length > 0 || (st.confirmedSelfCuts?.length || 0) > 0)) {
    // 새로고침·재스캔 후 클러스터 ID가 갱신된 경우 확정 등록했던 사진 목록과의 일치 점수로 정확히 복원하고,
    // 같은 함수 내에서도 즉시 갱신된 st(nextSt)로 검사해 구 ID 참조로 빈 배열이 되는 버그를 원천 차단
    const confirmedPhotos = new Set<string>([
      ...st.confirmedKeys
        .filter((k) => k.startsWith(`${st.selfClusterId}::`))
        .map((k) => k.split('::')[1])
        .filter(Boolean),
      ...(st.confirmedSelfCuts || []).map((yc) => yc.representativePhoto).filter(Boolean),
    ]);
    if (confirmedPhotos.size > 0) {
      let bestCluster: FaceMemberCluster | null = null;
      let bestScore = 0;
      for (const c of clusters) {
        let score = 0;
        if (confirmedPhotos.has(c.representativePhoto)) score += 4;
        for (const yc of c.yearlyBestCuts || []) {
          if (confirmedPhotos.has(yc.representativePhoto)) score += 3;
        }
        for (const f of c.matchedPhotoFiles || []) {
          if (confirmedPhotos.has(f)) score += 1;
        }
        if (score > bestScore) {
          bestScore = score;
          bestCluster = c;
        }
      }
      found = bestScore > 0 ? bestCluster : null;
      if (found) {
        const oldId = st.selfClusterId;
        const migratedConfirmed = st.confirmedKeys.map((k) =>
          k.startsWith(`${oldId}::`) ? `${found!.clusterId}::${k.split('::')[1]}` : k
        );
        const migratedRejected = st.rejectedKeys.map((k) =>
          k.startsWith(`${oldId}::`) ? `${found!.clusterId}::${k.split('::')[1]}` : k
        );
        const nextSt: PassportRegState = {
          ...st,
          selfClusterId: found.clusterId,
          confirmedKeys: Array.from(new Set(migratedConfirmed)),
          rejectedKeys: Array.from(new Set(migratedRejected)),
        };
        savePassportRegState(nextSt);
        st = nextSt;
      }
    }
  }
  if (!found) return null;
  const hasConfirmed = confirmedCutsFor(found, st).length > 0;
  const hasPending = pendingCutsFor(found, st).length > 0;
  // 아직 확정 등록 전(confirmedKeys=0)에 유저가 방금 본인 얼굴 후보로 클릭해 둔 초기 선택 상태만 대기 컷(hasPending)으로 유지하고,
  // 이미 등록된 사진을 유저가 휴지통 버튼으로 지워서 확정 컷(hasConfirmed)이 0장이 된 경우에는 미등록 대기 컷 때문에 클러스터가 부활하지 않도록 null 반환!
  if (hasConfirmed) return found;
  const hasAnyEverConfirmedOrRejectedForSelf =
    st.confirmedKeys.some((k) => k.startsWith(`${found!.clusterId}::`)) ||
    st.rejectedKeys.some((k) => k.startsWith(`${found!.clusterId}::`));
  if (!hasAnyEverConfirmedOrRejectedForSelf && hasPending) return found;
  return null;
}

/**
 * [내 프로필 ➔ 여권] 및 채팅 완료 판정이 100% 동일한 단일 진실 공급원(SSOT)을 바라보도록 통합 조회
 * - 클러스터 ID 마이그레이션 전후 불일치나 백그라운드 재스캔 중에도 이미 등록한 내 얼굴 인식키 사진은 절대 비지 않고 그대로 표시됩니다.
 */
export function getConfirmedSelfPassportView(): {
  selfCluster: FaceMemberCluster | null;
  cuts: YearlyFaceBestCut[];
  regState: PassportRegState;
} {
  const initialSt = loadPassportRegState();
  const selfCluster = findSelfCluster(initialSt);
  const freshSt = loadPassportRegState();
  let cuts = selfCluster ? confirmedCutsFor(selfCluster, freshSt) : [];

  if (cuts.length === 0 && Array.isArray(freshSt.confirmedSelfCuts) && freshSt.confirmedSelfCuts.length > 0) {
    cuts = enforceTimelineBucketCap([...freshSt.confirmedSelfCuts].sort((a, b) => b.year - a.year), 10);
  }

  // 구버전(confirmedSelfCuts 도입 직전)에 등록해 confirmedKeys만 남아 있는 경우 자동 복구 및 영구 백필
  if (cuts.length === 0 && freshSt.selfClusterId && freshSt.confirmedKeys.length > 0) {
    const targetPhotos = new Set(
      freshSt.confirmedKeys
        .filter((k) => k.startsWith(`${freshSt.selfClusterId}::`))
        .map((k) => k.split('::')[1])
        .filter(Boolean)
    );
    if (targetPhotos.size > 0) {
      const recovered: YearlyFaceBestCut[] = [];
      const seen = new Set<string>();
      for (const c of liveClusters()) {
        for (const yc of clusterCuts(c)) {
          if (yc.representativePhoto && targetPhotos.has(yc.representativePhoto) && !seen.has(yc.representativePhoto)) {
            seen.add(yc.representativePhoto);
            recovered.push(yc);
          }
        }
      }
      if (recovered.length > 0) {
        cuts = recovered.sort((a, b) => b.year - a.year);
        savePassportRegState({ ...freshSt, confirmedSelfCuts: cuts });
      }
    }
  }

  return { selfCluster, cuts, regState: freshSt };
}

export interface ConfirmedFamilyPassportView {
  cluster: FaceMemberCluster;
  name: string;
  cuts: YearlyFaceBestCut[];
  matchedPhotoCount: number;
}

/** 이미 등록 완료된 가족 얼굴 인식키 목록 (수동 1장 등록 및 클라우드 연동 가족 모두 포함 · 단일 진실 공급원) */
export function getConfirmedFamilyPassportViews(
  st = loadPassportRegState()
): ConfirmedFamilyPassportView[] {
  const self = findSelfCluster(st);
  const freshSt = self ? loadPassportRegState() : st;
  const selfId = self?.clusterId || freshSt.selfClusterId;
  const dismissed = new Set(freshSt.dismissedClusterIds);
  const out: ConfirmedFamilyPassportView[] = [];
  const byNameIndex = new Map<string, { idx: number; matchedFiles: Set<string>; cutKeys: Set<string> }>();
  const seenIds = new Set<string>();

  for (const c of rankFaceClusters(liveClusters(), Number.MAX_SAFE_INTEGER, 1)) {
    if (!c?.clusterId || c.clusterId === selfId || seenIds.has(c.clusterId) || dismissed.has(c.clusterId)) {
      continue;
    }
    const name = (c.registeredName || '').trim();
    if (!name) continue;
    let cuts = confirmedCutsFor(c, freshSt);
    if (cuts.length === 0) {
      const hasAnyEverRejectedAll =
        freshSt.rejectedKeys.some((k) => k.startsWith(`${c.clusterId}::`)) &&
        !freshSt.confirmedKeys.some((k) => k.startsWith(`${c.clusterId}::`));
      if (!hasAnyEverRejectedAll) {
        const spanYears: 10 | 5 = c.timelineBucket?.bucketSpanYears === 5 ? 5 : 10;
        const anchorYear = c.timelineBucket?.anchorCreationYear || c.representativeYear || new Date().getFullYear();
        const rejectedSet = new Set(freshSt.rejectedKeys);
        const rejectedPhotos = new Set(
          freshSt.rejectedKeys
            .filter((k) => k.startsWith(`${c.clusterId}::`))
            .map((k) => k.split('::')[1])
            .filter(Boolean)
        );
        const filteredFallback = clusterCuts(c).filter((ct) => {
          const ck = cutKey(c.clusterId, ct);
          if (rejectedSet.has(ck)) return false;
          if (ct.representativePhoto && rejectedPhotos.has(ct.representativePhoto)) return false;
          return true;
        });
        cuts = enforceTimelineBucketCap(filteredFallback, spanYears, anchorYear);
      }
    }
    if (cuts.length === 0) continue;
    seenIds.add(c.clusterId);

    const nameKey = name.toLowerCase();
    const curFiles = [
      ...(c.matchedPhotoFiles || []),
      ...cuts.map((ct) => ct.representativePhoto).filter(Boolean),
    ];
    const existing = byNameIndex.get(nameKey);
    if (existing) {
      const target = out[existing.idx];
      for (const ct of cuts) {
        const ck = `${ct.representativePhoto || ''}::${ct.year}`;
        if (!existing.cutKeys.has(ck)) {
          existing.cutKeys.add(ck);
          target.cuts.push(ct);
        }
      }
      for (const f of curFiles) {
        if (f) existing.matchedFiles.add(f);
      }
      target.matchedPhotoCount = Math.max(target.cuts.length, existing.matchedFiles.size);
    } else {
      const mfSet = new Set<string>(curFiles.filter(Boolean));
      const ckSet = new Set<string>(cuts.map((ct) => `${ct.representativePhoto || ''}::${ct.year}`));
      byNameIndex.set(nameKey, { idx: out.length, matchedFiles: mfSet, cutKeys: ckSet });
      out.push({
        cluster: c,
        name,
        cuts: [...cuts],
        matchedPhotoCount: Math.max(cuts.length, mfSet.size, c.matchedPhotoCount || 0),
      });
    }
  }
  out.sort((a, b) => a.name.localeCompare(b.name, 'ko-KR', { numeric: true, sensitivity: 'base' }));
  return out;
}

export interface ClusterMergeValidationResult {
  ok: boolean;
  message: string;
}

/**
 * [타인 얼굴 오병합 원천 차단 SSOT 가드]:
 * 1) Cannot-Link 동시 등장 검증: 같은 사진에 두 얼굴이 함께 찍힌 적이 1장이라도 있으면 물리적으로 동일인일 수 없으므로 즉시 차단
 * 2) SFace 128D 특징 벡터 유사도 검증: 선글라스·정면 상호 보완(동일 촬영일 + 한쪽만 선글라스) 시 >= 0.38, 일반 시 >= 0.42 미만이면 타인으로 판정해 차단
 */
export function validateClusterMergeCompatibility(
  sourceCluster: FaceMemberCluster | undefined | null,
  targetCluster: FaceMemberCluster | undefined | null,
  isSelfTarget: boolean,
  targetLabel: string,
  st = loadPassportRegState()
): ClusterMergeValidationResult {
  if (!sourceCluster || !targetCluster) {
    return { ok: false, message: '합칠 대상 얼굴 인식키를 찾지 못했어요.' };
  }
  if (sourceCluster.clusterId === targetCluster.clusterId) {
    return { ok: true, message: '' };
  }

  const label = (targetLabel || targetCluster.registeredName || '선택한 분').trim();
  const collectPhotoDedupKeys = (cl: FaceMemberCluster, includeConfirmed: boolean): Set<string> => {
    const keys = new Set<string>();
    for (const f of cl.matchedPhotoFiles || []) {
      const k = normalizeCutPhotoDedupKey(f);
      if (k && !k.startsWith('manual_')) keys.add(k);
    }
    for (const yc of cl.yearlyBestCuts || []) {
      const k = normalizeCutPhotoDedupKey(yc.representativePhoto);
      if (k && !k.startsWith('manual_')) keys.add(k);
    }
    if (includeConfirmed) {
      for (const yc of confirmedCutsFor(cl, st)) {
        const k = normalizeCutPhotoDedupKey(yc.representativePhoto);
        if (k && !k.startsWith('manual_')) keys.add(k);
      }
    }
    return keys;
  };

  const srcPhotoKeys = collectPhotoDedupKeys(sourceCluster, false);
  const tgtPhotoKeys = collectPhotoDedupKeys(targetCluster, true);
  for (const sk of srcPhotoKeys) {
    if (tgtPhotoKeys.has(sk)) {
      return {
        ok: false,
        message: isSelfTarget
          ? '선택하신 얼굴은 내 얼굴과 같은 사진에 나란히 함께 찍힌 다른 인물이어서 내 얼굴 인식키에 합칠 수 없어요! 가족이라면 실제 이름을 입력해 별도 가족 얼굴 인식키로 등록해 주세요.'
          : `선택하신 얼굴은 '${label}'님과 같은 사진에 함께 찍힌 다른 인물이어서 하나로 합칠 수 없어요! 다른 가족이라면 새 이름을 입력해 등록해 주세요.`,
      };
    }
  }

  if (
    Array.isArray(sourceCluster.seedVecPreview) &&
    sourceCluster.seedVecPreview.length >= 64 &&
    Array.isArray(targetCluster.seedVecPreview) &&
    targetCluster.seedVecPreview.length >= 64
  ) {
    const sim = cosineSim128(sourceCluster.seedVecPreview, targetCluster.seedVecPreview);
    const srcCuts = sourceCluster.yearlyBestCuts || [];
    const tgtCuts = confirmedCutsFor(targetCluster, st).length > 0 ? confirmedCutsFor(targetCluster, st) : targetCluster.yearlyBestCuts || [];
    const srcHasSg = srcCuts.some((yc) => yc.conditionTag === '선글라스·역광');
    const srcHasNormal = srcCuts.some((yc) => yc.conditionTag !== '선글라스·역광');
    const tgtHasSg = tgtCuts.some((yc) => yc.conditionTag === '선글라스·역광');
    const tgtHasNormal = tgtCuts.some((yc) => yc.conditionTag !== '선글라스·역광');
    const tgtDates = new Set(targetCluster.seedDates || []);
    const hasSharedDate = (sourceCluster.seedDates || []).some((d) => tgtDates.has(d));
    const isGenuineSunglassesComplement =
      hasSharedDate && ((srcHasSg && tgtHasNormal) || (tgtHasSg && srcHasNormal));
    const minRequiredSim = isGenuineSunglassesComplement ? 0.38 : 0.42;

    if (sim < minRequiredSim) {
      return {
        ok: false,
        message: isSelfTarget
          ? '선택하신 사진의 얼굴이 현재 등록된 내 얼굴 인식키와 다른 인물로 인식되어 합칠 수 없어요! 가족이나 다른 분이라면 이름을 입력해 별도 가족 얼굴 인식키로 등록해 주세요.'
          : `선택하신 사진의 얼굴이 이미 등록된 '${label}'님 얼굴 인식키와 다른 인물로 인식되어 합칠 수 없어요! 다른 가족이라면 새 이름을 입력해 등록해 주세요.`,
      };
    }
  }

  return { ok: true, message: '' };
}

export interface PassportMergeTarget {
  clusterId: string;
  label: string;
  isSelf: boolean;
}

/** 가족 등록 화면에서 기존에 이미 등록된 여권(내 얼굴 인식키 · 기존 가족 얼굴 인식키)으로 합칠 수 있는 대상 목록 */
export function registeredMergeTargets(st = loadPassportRegState()): PassportMergeTarget[] {
  const targets: PassportMergeTarget[] = [];
  const seenIds = new Set<string>();
  const book = loadGhostPassportBook();
  const nickname = (loadGhostSecretaryState().nickname || book.self?.nickname || '').trim();
  const selfRealName = (book.self?.realName || '').trim();
  const self = findSelfCluster(st);
  const freshSt = self ? loadPassportRegState() : st;

  if (self) {
    seenIds.add(self.clusterId);
    targets.push({
      clusterId: self.clusterId,
      label: selfRealName || nickname || '나',
      isSelf: true,
    });
  }

  for (const fv of getConfirmedFamilyPassportViews(freshSt)) {
    const cid = fv.cluster.clusterId;
    if (!cid || seenIds.has(cid)) continue;
    seenIds.add(cid);
    targets.push({
      clusterId: cid,
      label: fv.name,
      isSelf: false,
    });
  }

  targets.sort((a, b) => {
    if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
    return a.label.localeCompare(b.label, 'ko-KR', { numeric: true, sensitivity: 'base' });
  });
  return targets;
}

/** 가족으로 보이는 얼굴 묶음 (본인·뺀 얼굴 제외, 일정 사진 수 이상, 아직 물을 사진이 있는 경우) */
export function familyCandidates(st = loadPassportRegState()): FaceMemberCluster[] {
  const self = findSelfCluster(st);
  const freshSt = self ? loadPassportRegState() : st;
  const selfId = self?.clusterId || freshSt.selfClusterId;
  const dismissed = new Set(freshSt.dismissedClusterIds);
  const dismissedSigs = new Set(freshSt.dismissedSignatures || []);
  // [근본 수정]: 이미 상단 '현재 등록된 가족 얼굴 인식키'에 등록·표시된 동일 사진(파일명 중복키·크롭 시그니처)은
  // 다른 서브 클러스터에 있더라도 맨 아래쪽 후보 목록에 같은 사진이 또 뜨지 않도록 원천 차단한다.
  const registeredFamilyPhotoKeys = new Set<string>();
  const registeredFamilyCropSigs = new Set<string>();
  for (const fv of getConfirmedFamilyPassportViews(freshSt)) {
    for (const ct of fv.cuts) {
      const dk = normalizeCutPhotoDedupKey(ct.representativePhoto);
      if (dk) registeredFamilyPhotoKeys.add(dk);
      const cs = (ct.cropUrl || ct.avatarUrl || '').trim();
      if (cs && cs.length > 32) registeredFamilyCropSigs.add(cs);
    }
  }
  const rawList = rankFaceClusters(liveClusters(), Number.MAX_SAFE_INTEGER).filter((c) => {
    if (c.clusterId === selfId || dismissed.has(c.clusterId)) return false;
    const sig = clusterDismissSignature(c);
    if (sig && dismissedSigs.has(sig)) return false;
    if ((c.matchedPhotoCount || 0) < FAMILY_MIN_PHOTOS) return false;
    const pending = pendingCutsFor(c, freshSt).filter((cut) => {
      const dk = normalizeCutPhotoDedupKey(cut.representativePhoto);
      if (dk && registeredFamilyPhotoKeys.has(dk)) return false;
      const cs = (cut.cropUrl || cut.avatarUrl || '').trim();
      if (cs && cs.length > 32 && registeredFamilyCropSigs.has(cs)) return false;
      return true;
    });
    return pending.length > 0;
  });

  // [가족 후보 서브 묶음 고순도 병합 가드]:
  // 형제·부모자녀 등 혈연 가족은 OpenCV SFace 유사도가 0.36~0.44 구간에 걸쳐 나타나므로,
  // 동반 등장(sharedCompanion)만으로 0.36에서 합치면 서로 다른 가족 사진이 한 인물 묶음에 뒤섞인다!
  // 오직 같은 사진 동시 등장이 0건이고 중심 유사도가 0.47 이상인 확실한 동일인 서브 묶음만 통합한다.
  const mergedList: FaceMemberCluster[] = [];
  const absorbedIds = new Set<string>();

  for (let i = 0; i < rawList.length; i++) {
    const primary = rawList[i];
    if (absorbedIds.has(primary.clusterId)) continue;
    let cur = primary;
    let curPhotos = new Set((cur.matchedPhotoFiles || []).map((f) => f.toLowerCase()));

    for (let j = i + 1; j < rawList.length; j++) {
      const sub = rawList[j];
      if (absorbedIds.has(sub.clusterId)) continue;
      if (cur.registeredName && sub.registeredName && cur.registeredName !== sub.registeredName) continue;

      const subPhotos = new Set((sub.matchedPhotoFiles || []).map((f) => f.toLowerCase()));
      let hasOverlap = false;
      for (const p of subPhotos) {
        if (curPhotos.has(p)) {
          hasOverlap = true;
          break;
        }
      }
      if (hasOverlap) continue;

      const cSim = cosineSim128(cur.seedVecPreview, sub.seedVecPreview);
      if (cSim >= 0.40) {
        absorbedIds.add(sub.clusterId);
        const combinedFiles = Array.from(new Set([...(cur.matchedPhotoFiles || []), ...(sub.matchedPhotoFiles || [])]));
        const seenCutPhotos = new Set((cur.yearlyBestCuts || []).map((yc) => yc.representativePhoto).filter(Boolean));
        const combinedCuts = [...(cur.yearlyBestCuts || [])];
        for (const yc of sub.yearlyBestCuts || []) {
          if (yc.representativePhoto && !seenCutPhotos.has(yc.representativePhoto)) {
            seenCutPhotos.add(yc.representativePhoto);
            combinedCuts.push(yc);
          }
        }
        combinedCuts.sort((a, b) => b.year - a.year || (b.frontalScore || 0) - (a.frontalScore || 0));
        cur = {
          ...cur,
          yearlyBestCuts: combinedCuts,
          matchedPhotoFiles: combinedFiles,
          matchedPhotoCount: combinedFiles.length,
          appearanceLabelKo: `${combinedFiles.length}장 등장`,
          seedDates: Array.from(new Set([...(cur.seedDates || []), ...(sub.seedDates || [])])).slice(0, 8),
        };
        curPhotos = new Set(combinedFiles.map((f) => f.toLowerCase()));
      }
    }
    mergedList.push(cur);
  }

  if (absorbedIds.size > 0) {
    const curStore = useSaySeeStore.getState();
    const mergedById = new Map(mergedList.map((m) => [m.clusterId, m]));
    const nextClusters = curStore.faceClusters
      .filter((c) => !absorbedIds.has(c.clusterId))
      .map((c) => mergedById.get(c.clusterId) || c);
    useSaySeeStore.setState({ faceClusters: nextClusters });
    saveCachedOnDeviceFaceClusters(nextClusters, curStore.latestCorpusYear);
  }

  return mergedList.slice(0, MAX_FACES);
}

export interface PassportPendingSummary {
  /** 본인을 아직 고르지 않았고 고를 얼굴 후보가 있음 */
  needsSelfPick: boolean;
  selfPendingCount: number;
  familyPersonCount: number;
  familyPendingCount: number;
  /** 질문할 다음 단계 (내 것 우선) */
  nextMode: PassportRegMode | null;
}

export function summarizePassportPending(st = loadPassportRegState()): PassportPendingSummary {
  const clusters = liveClusters();
  // 본인·가족 공통 단일 기준: 동일 인물이 3장 이상 등장한 얼굴 묶음이 최소 1명 이상일 때
  const qualifiedClusters = rankFaceClusters(clusters, Number.MAX_SAFE_INTEGER, PASSPORT_MIN_FACE_PHOTOS_FOR_ASK);
  const enoughFaces = qualifiedClusters.length > 0;
  const self = findSelfCluster(st);
  const needsSelfPick = !self && enoughFaces;
  const selfPendingCount = self ? pendingCutsFor(self, st).length : 0;
  const fam = self ? familyCandidates(st) : [];
  const familyPendingCount = fam.reduce((a, c) => a + pendingCutsFor(c, st).length, 0);
  const nextMode: PassportRegMode | null =
    needsSelfPick || selfPendingCount > 0 ? 'self' : fam.length > 0 ? 'family' : null;
  return {
    needsSelfPick,
    selfPendingCount,
    familyPersonCount: fam.length,
    familyPendingCount,
    nextMode,
  };
}

// ─────────────────────────────────────────────────────────────
// 사진 활동 트리거 (날짜 고정 없음)
// ─────────────────────────────────────────────────────────────
export function notePassportPhotoActivity(): void {
  const st = loadPassportRegState();
  // 첫 제안 이전(온보딩 중)에는 활동을 세지 않는다 — 첫날 흐름은 비서 대화가 직접 이끈다
  if (!st.firstOfferShown) return;
  if (st.lastPromptedSeq !== undefined && st.activitySeq > st.lastPromptedSeq) return; // 이미 대기 중인 활동이 있음
  // 같은 사진 활동 흐름(30분) 안에서는 한 번만 묻는다 — 인덱싱 중 사진 수 증가로 연달아 묻는 일 차단
  if (st.lastPromptedAt && Date.now() - st.lastPromptedAt < ACTIVITY_SESSION_MS) return;
  savePassportRegState({ ...st, activitySeq: st.activitySeq + 1 });
}

/** 이번 사진 활동에서 아직 묻지 않았고 물을 거리가 있으면 다음 단계 반환 */
export function passportPromptForActivity(): PassportRegMode | null {
  const st = loadPassportRegState();
  if (!st.firstOfferShown) return null;
  if (st.activitySeq <= (st.lastPromptedSeq ?? 0)) return null;
  return summarizePassportPending(st).nextMode;
}

let _activityWatcherStarted = false;
/**
 * 사진 활동 감지기 (앱 1회 기동)
 *  - 유저가 직접 검색을 실행했을 때(activeQuery 변경, 전체 갤러리 기본 표시 제외)
 *  - 새 사진이 들어왔을 때(photos 수 증가, 앱 기동 직후 첫 로딩 60초는 제외)
 *  - 연속 이벤트는 20초 단위로 묶어 '활동 1회'로 센다
 */
export function startPassportPhotoActivityWatcher(): void {
  if (_activityWatcherStarted || typeof window === 'undefined') return;
  _activityWatcherStarted = true;
  const bootAt = Date.now();
  let lastNoteAt = 0;
  let prevQuery = useSaySeeStore.getState().activeQuery;
  let prevPhotoCount = (useSaySeeStore.getState().photos || []).length;
  const note = () => {
    const now = Date.now();
    if (now - lastNoteAt < 20_000) return;
    lastNoteAt = now;
    notePassportPhotoActivity();
  };
  useSaySeeStore.subscribe((s) => {
    const q = s.activeQuery;
    if (q !== prevQuery) {
      prevQuery = q;
      if (typeof q === 'string' && q.trim() && !q.startsWith('전체 갤러리') && (s.searchResults || []).length > 0) {
        note();
      }
    }
    const count = (s.photos || []).length;
    if (count !== prevPhotoCount) {
      const increased = count > prevPhotoCount;
      prevPhotoCount = count;
      if (increased && Date.now() - bootAt > 60_000) note();
    }
  });
}

export function markPassportPrompted(): void {
  const st = loadPassportRegState();
  savePassportRegState({ ...st, lastPromptedSeq: st.activitySeq, lastPromptedAt: Date.now(), firstOfferShown: true });
}

export function markFirstOfferShown(): void {
  const st = loadPassportRegState();
  if (st.firstOfferShown) return;
  savePassportRegState({ ...st, firstOfferShown: true, lastPromptedSeq: st.activitySeq, lastPromptedAt: Date.now() });
}

export const PASSPORT_CHIP_PICK_FILE = '📁 내 기기에서 사진 1장 고르기';
export const PASSPORT_FORCE_MANUAL_OPEN_KEY = 'ghosti_passport_force_manual_open';
export const PASSPORT_MANUAL_UPLOAD_EVENT = 'ghosti_passport_manual_upload_status';

export interface PassportManualUploadEventDetail {
  phase: 'busy' | 'done' | 'error';
  ok?: boolean;
  matchedHiddenPhotoCount?: number;
  message?: string;
}

function cosineSim128(a?: number[], b?: number[]): number {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length < 64 || b.length < 64) return -1;
  const len = Math.min(a.length, b.length);
  let dotVal = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i] || 0;
    const vb = b[i] || 0;
    dotVal += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 1e-6 ? dotVal / denom : -1;
}

const GENERIC_MOBILE_DUP_FILENAME_RX = /^(?:image|img|photo|picture|temp|download|fullsizeoutput)(?:[_-]?\d{0,4})?\.[a-z0-9]+$/i;

function isSafeForFilenameDedupMatch(rawFile: string, photo?: PhotoItem): boolean {
  if (photo && !photo.fullPath && String(photo.id || '').startsWith('mobile_')) {
    return false;
  }
  const base = (rawFile || '').split(/[\\/]/).pop() || rawFile;
  if (!base || base.startsWith('mobile_') || base.startsWith('shadow-remote-') || base.startsWith('manual_')) {
    return false;
  }
  return !GENERIC_MOBILE_DUP_FILENAME_RX.test(base);
}

/**
 * 등록된 모든 얼굴 인식키(본인 실명·별명 + 가족 실명)의 #이름 태그를 photos 배열에 정밀 동기화하고,
 * 이전에 잘못 붙었던 타 가족 태그나 거절(rejectedKeys)된 컷의 잔류 태그를 깨끗이 제거합니다.
 */
export function syncRegisteredClusterTagsToPhotos(
  clusters: FaceMemberCluster[],
  photos: PhotoItem[]
): PhotoItem[] {
  if (!Array.isArray(clusters) || clusters.length === 0 || !Array.isArray(photos) || photos.length === 0) {
    return photos;
  }
  const book = loadGhostPassportBook();
  const sec = loadGhostSecretaryState();
  const regSt = loadPassportRegState();
  const selfAlias = (sec.nickname || book.self?.nickname || '').trim();
  const selfReal = (book.self?.realName || '').trim();

  const exactTagMap = new Map<string, Set<string>>();
  const dedupTagMap = new Map<string, Set<string>>();
  const allManagedTags = new Set<string>();
  const allManagedBareNames = new Set<string>();

  const addFileTag = (rawFile: string, tag: string) => {
    if (!rawFile || !tag) return;
    let ex = exactTagMap.get(rawFile);
    if (!ex) {
      ex = new Set<string>();
      exactTagMap.set(rawFile, ex);
    }
    ex.add(tag);
    if (isSafeForFilenameDedupMatch(rawFile)) {
      const dk = normalizeCutPhotoDedupKey(rawFile);
      if (dk) {
        let ds = dedupTagMap.get(dk);
        if (!ds) {
          ds = new Set<string>();
          dedupTagMap.set(dk, ds);
        }
        ds.add(tag);
      }
    }
  };

  for (const fc of clusters) {
    if (!fc || fc.excludedAsPasserby) continue;
    const isSelf = Boolean(regSt.selfClusterId && fc.clusterId === regSt.selfClusterId);
    const names = Array.from(
      new Set(
        [
          fc.registeredName,
          ...Object.values(fc.roomPersonas || {}),
          ...(isSelf ? [selfReal, selfAlias] : []),
        ]
          .map((s) => String(s || '').trim())
          .filter(Boolean)
      )
    );
    if (names.length === 0) continue;
    const tags = names.map((n) => (n.startsWith('#') ? n : `#${n}`));
    for (const tg of tags) {
      allManagedTags.add(tg);
      allManagedBareNames.add(tg.replace(/^#/, '').trim());
    }
    const rejectedForThisCluster = new Set(
      (regSt.rejectedKeys || [])
        .filter((k) => k.startsWith(`${fc.clusterId}::`))
        .map((k) => k.split('::')[1])
        .filter(Boolean)
    );
    const files = new Set<string>(
      [
        ...(fc.matchedPhotoFiles || []),
        ...(fc.yearlyBestCuts || []).map((yc) => yc.representativePhoto).filter(Boolean),
      ].filter((f) => f && !rejectedForThisCluster.has(f))
    );
    for (const f of files) {
      for (const tg of tags) addFileTag(f, tg);
    }
  }

  if (allManagedTags.size === 0) return photos;

  let changed = false;
  const nextPhotos = photos.map((p) => {
    if (!p || p.quarantined) return p;
    const matchedTags = new Set<string>();
    const byId = p.id ? exactTagMap.get(p.id) : undefined;
    if (byId) byId.forEach((t) => matchedTags.add(t));
    // 모바일 네이티브 에셋은 서로 다른 인물 사진이 'IMG_0001.JPG' / 'image.jpg' 같은 동명 파일명을 가질 수 있으므로
    // 에셋 고유 ID 매칭을 최우선으로 하고, 일반 파일명 dedup 매칭은 데스크톱/고유 파일명에서만 허용!
    const isMobileNativeItem = !p.fullPath && String(p.id || '').startsWith('mobile_');
    if (!isMobileNativeItem) {
      const byExactName = exactTagMap.get(p.name);
      if (byExactName) byExactName.forEach((t) => matchedTags.add(t));
      if (isSafeForFilenameDedupMatch(p.name, p)) {
        const dkName = normalizeCutPhotoDedupKey(p.name);
        if (dkName && dedupTagMap.has(dkName)) {
          dedupTagMap.get(dkName)!.forEach((t) => matchedTags.add(t));
        }
      }
      const dkFull = p.fullPath ? normalizeCutPhotoDedupKey(p.fullPath) : '';
      if (dkFull && dedupTagMap.has(dkFull)) {
        dedupTagMap.get(dkFull)!.forEach((t) => matchedTags.add(t));
      }
    } else if (!byId && !GENERIC_MOBILE_DUP_FILENAME_RX.test(p.name || '')) {
      const byExactMobileName = exactTagMap.get(p.name);
      if (byExactMobileName) byExactMobileName.forEach((t) => matchedTags.add(t));
    }

    const curTags = Array.isArray(p.tags) ? p.tags : [];
    const curOnto = Array.isArray(p.ontologyPrimaryTags) ? p.ontologyPrimaryTags : [];

    // 이 사진의 실제 얼굴 매칭 목록(matchedTags)에 없는 다른 등록 가족의 잔류 태그가 붙어 있으면 즉시 제거!
    const cleanedCurTags = curTags.filter((t) => !allManagedTags.has(t) || matchedTags.has(t));
    const matchedBareSet = new Set(Array.from(matchedTags).map((t) => t.replace(/^#/, '').trim()).filter(Boolean));
    const cleanedCurOnto = curOnto.filter((ot) => !allManagedBareNames.has(ot) || matchedBareSet.has(ot));

    const missingTags = Array.from(matchedTags).filter((t) => !cleanedCurTags.includes(t));
    const missingOnto = Array.from(matchedBareSet).filter((bn) => !cleanedCurOnto.includes(bn));

    if (
      cleanedCurTags.length === curTags.length &&
      cleanedCurOnto.length === curOnto.length &&
      missingTags.length === 0 &&
      missingOnto.length === 0
    ) {
      return p;
    }
    changed = true;
    return {
      ...p,
      tags: [...cleanedCurTags, ...missingTags],
      ontologyPrimaryTags: [...cleanedCurOnto, ...missingOnto],
    };
  });

  return changed ? nextPhotos : photos;
}

export function resolveActivePassportOwnerEmail(): string {
  const fromStore = (useSaySeeStore.getState().merlinAuth?.email || '').trim().toLowerCase();
  if (fromStore) return fromStore;
  if (typeof window === 'undefined') return '';
  try {
    return (
      localStorage.getItem('ghosti_hub_user_email') ||
      localStorage.getItem('userEmail') ||
      loadGhostSecretaryState().ownerEmail ||
      ''
    )
      .trim()
      .toLowerCase();
  } catch {
    return '';
  }
}

export async function pushAllRegisteredClustersToCloud(
  deviceOverride?: 'pc' | 'mobile'
): Promise<void> {
  const ownerEmail = resolveActivePassportOwnerEmail();
  if (!ownerEmail) return;
  const st = useSaySeeStore.getState();
  const book = loadGhostPassportBook();
  const sec = loadGhostSecretaryState();
  const regSt = loadPassportRegState();
  const selfCluster = findSelfCluster(regSt);
  const selfReal = (book.self?.realName || '').trim();
  const selfNick = (book.self?.nickname || sec.nickname || '').trim();

  const namedList: Array<{ name: string; seedVecPreview?: number[]; avatarUrl?: string; cropUrl?: string }> = [];
  for (const c of st.faceClusters || []) {
    if (!c || c.excludedAsPasserby) continue;
    const isSelf = Boolean(selfCluster && c.clusterId === selfCluster.clusterId);
    const primaryName = (c.registeredName || (isSelf ? selfReal || selfNick : '') || '').trim();
    if (!primaryName) continue;
    namedList.push({
      name: primaryName,
      seedVecPreview: c.seedVecPreview,
      avatarUrl: c.avatarUrl,
      cropUrl: c.cropUrl,
    });
    if (isSelf && selfNick && selfNick !== primaryName) {
      namedList.push({
        name: selfNick,
        seedVecPreview: c.seedVecPreview,
        avatarUrl: c.avatarUrl,
        cropUrl: c.cropUrl,
      });
    }
  }
  const device: 'pc' | 'mobile' =
    deviceOverride ||
    (st.layout === 'mobile' ||
    (typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''))
      ? 'mobile'
      : 'pc');
  await pushGhostPassportsToCloud(ownerEmail, device, buildPassportExtrasFromClusters(namedList));
}

let inflightCloudPassportSync: Promise<void> | null = null;

/**
 * [PC ↔ 모바일 전 기기 얼굴 인식키 무질문 양방향 동기화 단일 SSOT]
 * 1) 현재 기기에 이미 등록된 본인·가족 128D 벡터가 있으면 Supabase `ghost_passports`에 먼저 반영
 * 2) 같은 이메일 계정의 클라우드 얼굴 인식키(실명·별명·128D 벡터)를 내려받아 여권 원장 동기화
 * 3) 사진이 있는데 아직 얼굴 스캔이 안 된 기기(특히 스마트폰 앱 첫 진입·갤러리 로드 직후)는 온디바이스 얼굴 스캔 수행
 * 4) 128D 코사인 유사도(>= 0.45)로 동일 인물 클러스터를 자동 매칭하고 #실명·#별명 태그를 사진첩에 즉시 결합
 */
export async function syncCloudPassportsAndReconcileStore(options?: {
  scanPhotosIfEmpty?: boolean;
  forceRescan?: boolean;
  skipSearchRefresh?: boolean;
}): Promise<void> {
  if (inflightCloudPassportSync) {
    return inflightCloudPassportSync;
  }
  inflightCloudPassportSync = (async () => {
    try {
      const ownerEmail = resolveActivePassportOwnerEmail();
      if (!ownerEmail) return;

      const initialStore = useSaySeeStore.getState();
      if (
        (initialStore.faceClusters || []).some(
          (c) => !c.excludedAsPasserby && Boolean(c.registeredName?.trim()) && Array.isArray(c.seedVecPreview) && c.seedVecPreview.length === 128
        )
      ) {
        await pushAllRegisteredClustersToCloud();
      }

      await pullGhostPassportsFromCloud(ownerEmail);

      let curStore = useSaySeeStore.getState();
      let workingClusters = curStore.faceClusters || [];
      let latestYear = curStore.latestCorpusYear || new Date().getFullYear();

      if (
        (options?.scanPhotosIfEmpty || options?.forceRescan) &&
        (curStore.photos || []).length > 0 &&
        (workingClusters.length === 0 || options?.forceRescan) &&
        !isOnDeviceFaceScanRunning()
      ) {
        const scanned = await runOnDeviceFacePassportScan(
          curStore.photos,
          workingClusters,
          Boolean(options?.forceRescan)
        );
        if (scanned.clusters.length > 0) {
          workingClusters = reconcileLiveRegisteredClustersWithScan(
            buildAutoMultiConditionSeedClusters(scanned.clusters),
            useSaySeeStore.getState().faceClusters || []
          );
          latestYear = scanned.latestCorpusYear;
        }
      }

      if (workingClusters.length === 0) return;

      const reconciled = reconcileCloudPassportsWithFaceClusters(workingClusters);
      const bookNow = loadGhostPassportBook();
      const regNow = loadPassportRegState();
      const selfAlias = (bookNow.self?.nickname || loadGhostSecretaryState().nickname || '').trim();
      const selfReal = (bookNow.self?.realName || '').trim();
      const effectiveSelfId = reconciled.matchedSelfClusterId || regNow.selfClusterId;
      if (reconciled.matchedSelfClusterId && !regNow.selfClusterId) {
        savePassportRegState({ ...regNow, selfClusterId: reconciled.matchedSelfClusterId });
      }

      const finalClusters = reconciled.clusters.map((fc) => {
        if (effectiveSelfId && fc.clusterId === effectiveSelfId && (selfReal || selfAlias)) {
          return {
            ...fc,
            registeredName: fc.registeredName || selfReal || selfAlias,
            roomPersonas: {
              ...(fc.roomPersonas || {}),
              ...(selfReal ? { 우리집: selfReal } : {}),
              ...(selfAlias ? { personal: selfAlias } : {}),
            },
          };
        }
        return fc;
      });

      curStore = useSaySeeStore.getState();
      const syncedPhotos = syncRegisteredClusterTagsToPhotos(finalClusters, curStore.photos || []);
      saveCachedOnDeviceFaceClusters(finalClusters, latestYear);
      useSaySeeStore.setState({
        faceClusters: finalClusters,
        photos: syncedPhotos,
        latestCorpusYear: latestYear,
      });

      const afterStore = useSaySeeStore.getState();
      if (!options?.skipSearchRefresh && afterStore.hasExecutedUserSearch && afterStore.activeQuery.trim()) {
        void afterStore.runTextQuery(afterStore.activeQuery, { preserveCurrentSpace: true });
      }
    } catch {
      /* ignore background cloud passport sync error */
    } finally {
      inflightCloudPassportSync = null;
    }
  })();
  return inflightCloudPassportSync;
}

/**
 * [동일 인물 다른 사진 누락 방지 + 타 가족 오혼입 0% 배타 흡수 SSOT]:
 * OpenCV SFace 128D 공식 동일인 기준(0.363)을 반영해 0.38 이상이면서,
 * ① Cannot-Link(같은 사진에 동시 등장한 적 없음)를 통과하고,
 * ② 다른 등록 인물들과의 최고 유사도보다 최소 +0.04 이상 명확히 가까울 때만 해당 인물의 사진으로 흡수합니다.
 */
function matchesExclusiveRegisteredPerson(
  targetClusterId: string,
  targetVecOrProtos: number[] | number[][] | undefined,
  targetPhotoFiles: string[] | undefined,
  candidate: FaceMemberCluster,
  allRegisteredClusters: FaceMemberCluster[],
  minSim = 0.41,
  minMargin = 0.05
): boolean {
  const targetProtos: number[][] = Array.isArray(targetVecOrProtos)
    ? Array.isArray(targetVecOrProtos[0])
      ? (targetVecOrProtos as number[][]).filter((v) => Array.isArray(v) && v.length === 128)
      : targetVecOrProtos.length === 128
        ? [targetVecOrProtos as number[]]
        : []
    : [];
  if (targetProtos.length === 0) return false;
  const candidateProtos = extractClusterPrototypes(candidate, 12);
  if (candidateProtos.length === 0) return false;
  const sim = maxPrototypeCosineSim(targetProtos, candidateProtos);
  if (sim < minSim) return false;

  // 1) Cannot-Link: 같은 사진 파일에 동시 등장한 얼굴은 절대 같은 인물로 합치지 않음
  if (targetPhotoFiles && targetPhotoFiles.length > 0 && candidate.matchedPhotoFiles?.length) {
    const targetSet = new Set(targetPhotoFiles);
    if (candidate.matchedPhotoFiles.some((f) => targetSet.has(f))) {
      return false;
    }
  }

  // 2) Nearest-Registered-Passport Margin (다중 대표 벡터 배타 경쟁): 다른 등록 인물의 모든 대표 벡터보다 최소 +0.05 이상 명확히 가까울 때만 귀속
  for (const other of allRegisteredClusters) {
    if (!other || other.clusterId === targetClusterId) continue;
    const otherProtos = extractClusterPrototypes(other, 16);
    if (otherProtos.length === 0) continue;
    const otherSim = maxPrototypeCosineSim(otherProtos, candidateProtos);
    if (otherSim > sim - minMargin) {
      return false;
    }
  }
  return true;
}

/**
 * 백그라운드 전체 사진 스캔이 뒤늦게 완료되었을 때, 스캔 도중 유저가 수동 1장 업로드 등으로 먼저 등록한
 * 본인·가족 얼굴 인식키가 덮어써져 유실되지 않도록 보존하고, 새로 스캔된 동일 얼굴 클러스터(>= 0.38 + 배타 마진)의 사진들을 자동 흡수합니다.
 */
export function reconcileLiveRegisteredClustersWithScan(
  scannedClusters: FaceMemberCluster[],
  liveClustersNow: FaceMemberCluster[]
): FaceMemberCluster[] {
  if (!Array.isArray(liveClustersNow) || liveClustersNow.length === 0) {
    return scannedClusters;
  }
  const regSt = loadPassportRegState();
  const liveRegistered = liveClustersNow.filter(
    (c) =>
      c &&
      !c.excludedAsPasserby &&
      (Boolean(c.registeredName?.trim()) || (regSt.selfClusterId && c.clusterId === regSt.selfClusterId))
  );
  if (liveRegistered.length === 0) return scannedClusters;

  const workingScanned = scannedClusters.map((c) => ({ ...c }));
  const absorbedScannedIds = new Set<string>();
  const preservedFront: FaceMemberCluster[] = [];

  const regSubClusterMinSim = liveRegistered.length <= 1 ? 0.48 : 0.44;
  for (const regC of liveRegistered) {
    const exactIdx = workingScanned.findIndex((sc) => sc.clusterId === regC.clusterId);
    const matchingUnregistered = workingScanned.filter((sc) => {
      if (sc.clusterId === regC.clusterId || absorbedScannedIds.has(sc.clusterId)) return false;
      if (sc.registeredName && sc.registeredName.trim() && sc.registeredName.trim() !== (regC.registeredName || '').trim()) {
        return false;
      }
      return matchesExclusiveRegisteredPerson(
        regC.clusterId,
        extractClusterPrototypes(regC, 20),
        regC.matchedPhotoFiles,
        sc,
        liveRegistered,
        regSubClusterMinSim,
        0.05
      );
    });

    const extraFiles = matchingUnregistered.flatMap((mc) => mc.matchedPhotoFiles || []);
    matchingUnregistered.forEach((mc) => absorbedScannedIds.add(mc.clusterId));

    // 사용자가 직접 확정/수동 등록한 컷만 항상 보존하고, 최신 스캔 클러스터가 있으면 구버전 오매칭(형제·AI썸네일)을 정리!
    const confirmedOwnFiles = [
      ...(regC.yearlyBestCuts || []).map((yc) => yc.representativePhoto).filter(Boolean),
      ...(regSt.confirmedKeys || [])
        .filter((k) => k.startsWith(`${regC.clusterId}::`))
        .map((k) => k.split('::')[1])
        .filter(Boolean),
    ];

    if (exactIdx >= 0) {
      const targetSc = workingScanned[exactIdx];
      const mergedFiles = Array.from(
        new Set([...confirmedOwnFiles, ...(targetSc.matchedPhotoFiles || []), ...extraFiles])
      ).filter((f) => f && !isNonPortraitOrAiPhoto(f, f));
      workingScanned[exactIdx] = {
        ...targetSc,
        registeredName: regC.registeredName || targetSc.registeredName,
        relationshipTag: regC.relationshipTag || targetSc.relationshipTag,
        roomPersonas: { ...(targetSc.roomPersonas || {}), ...(regC.roomPersonas || {}) },
        matchedPhotoFiles: mergedFiles,
        matchedPhotoCount: Math.max(1, mergedFiles.length),
      };
    } else if (extraFiles.length > 0) {
      const mergedFiles = Array.from(new Set([...confirmedOwnFiles, ...extraFiles])).filter(
        (f) => f && !isNonPortraitOrAiPhoto(f, f)
      );
      preservedFront.push({
        ...regC,
        matchedPhotoFiles: mergedFiles,
        matchedPhotoCount: Math.max(1, mergedFiles.length),
      });
    } else {
      const mergedFiles = Array.from(new Set([...(regC.matchedPhotoFiles || []), ...confirmedOwnFiles])).filter(
        (f) => f && !isNonPortraitOrAiPhoto(f, f)
      );
      preservedFront.push({
        ...regC,
        matchedPhotoFiles: mergedFiles,
        matchedPhotoCount: Math.max(1, mergedFiles.length),
      });
    }
  }

  const combinedOut = [
    ...preservedFront,
    ...workingScanned.filter((sc) => !absorbedScannedIds.has(sc.clusterId)),
  ];

  // [등록 가족 간 배타 정화]: 다른 등록 가족의 확정 컷(yearlyBestCuts)이면서 내 확정 컷은 아닌 사진은 구버전 혼입이므로 내 matchedPhotoFiles에서 제거
  const registeredOut = combinedOut.filter((c) => Boolean(c.registeredName?.trim()) && !c.excludedAsPasserby);
  if (registeredOut.length >= 2) {
    const confirmedOwnMap = new Map<string, Set<string>>();
    for (const rc of registeredOut) {
      confirmedOwnMap.set(
        rc.clusterId,
        new Set(
          (rc.yearlyBestCuts || [])
            .map((yc) => normalizeCutPhotoDedupKey(yc.representativePhoto))
            .filter(Boolean)
        )
      );
    }
    return combinedOut.map((c) => {
      if (!c.registeredName?.trim() || c.excludedAsPasserby) return c;
      const myOwn = confirmedOwnMap.get(c.clusterId) || new Set<string>();
      const othersOwn = new Set<string>();
      for (const [otherId, otherSet] of confirmedOwnMap.entries()) {
        if (otherId === c.clusterId) continue;
        otherSet.forEach((dk) => othersOwn.add(dk));
      }
      const cleanedFiles = (c.matchedPhotoFiles || []).filter((f) => {
        const dk = normalizeCutPhotoDedupKey(f);
        if (!dk) return true;
        if (othersOwn.has(dk) && !myOwn.has(dk)) return false;
        return true;
      });
      if (cleanedFiles.length === (c.matchedPhotoFiles || []).length) return c;
      return {
        ...c,
        matchedPhotoFiles: cleanedFiles,
        matchedPhotoCount: Math.max(1, cleanedFiles.length),
      };
    });
  }

  return combinedOut;
}

/**
 * 유저가 직접 선택한 사진 1장(File)으로 내 얼굴 인식키(targetMode='self') 또는 가족 얼굴 인식키(targetMode='family')를 즉시 생성·변경하고,
 * 기존에 '3장 미만'이라 자동 후보에서 빠졌던 내 기기 속 1~2장짜리 동일 인물 사진까지 자동으로 찾아 합칩니다.
 */
export async function registerManualSelfPassportPhotoFile(
  file: File,
  optionalRealName?: string,
  targetMode: PassportRegMode = 'self'
): Promise<{ ok: boolean; matchedHiddenPhotoCount: number; message: string }> {
  const dispatchStatus = (detail: PassportManualUploadEventDetail) => {
    if (typeof window === 'undefined') return;
    try {
      window.dispatchEvent(new CustomEvent(PASSPORT_MANUAL_UPLOAD_EVENT, { detail }));
    } catch {
      /* ignore */
    }
  };

  dispatchStatus({ phase: 'busy' });

  let extracted: Awaited<ReturnType<typeof extractSingleFaceFromFileForPassport>>;
  try {
    extracted = await extractSingleFaceFromFileForPassport(file);
  } catch {
    const fatalMsg = '사진을 확인하는 중 문제가 발생했어요. 1명만 단독으로 나온 다른 사진을 골라 주세요.';
    dispatchStatus({ phase: 'error', ok: false, message: fatalMsg });
    return { ok: false, matchedHiddenPhotoCount: 0, message: fatalMsg };
  }
  if (!extracted.ok) {
    const errMsg =
      extracted.reason === 'NOT_IMAGE'
        ? '이미지 파일(JPG, PNG, WEBP 등)을 선택해 주세요.'
        : extracted.reason === 'MULTIPLE_FACES'
        ? `선택하신 사진에 ${extracted.faceCount || 2}명의 얼굴이 함께 나와 있어요! 정확한 얼굴 인식을 위해 등록할 분 1명만 단독으로 나온 사진(독사진)을 골라 주세요.`
        : '선택하신 사진에서 선명한 인물 얼굴을 찾지 못했어요. 얼굴이 잘 보이는 독사진 1장을 골라 주세요.';
    dispatchStatus({ phase: 'error', ok: false, message: errMsg });
    return { ok: false, matchedHiddenPhotoCount: 0, message: errMsg };
  }

  const st = loadPassportRegState();
  const book = loadGhostPassportBook();
  const secSt = loadGhostSecretaryState();
  const nickname = (secSt.nickname || book.self?.nickname || '').trim();
  const cleanInputName = (optionalRealName || '').trim();
  if (cleanInputName && isRelationTagOnly(cleanInputName)) {
    const relErr = `'${cleanInputName}' 같은 관계·호칭 대신 실제 이름(실명, 예: 홍길동)으로 입력해 주세요!`;
    dispatchStatus({ phase: 'error', ok: false, message: relErr });
    return { ok: false, matchedHiddenPhotoCount: 0, message: relErr };
  }
  const safeRealName =
    cleanInputName && !isRelationTagOnly(cleanInputName)
      ? cleanInputName
      : targetMode === 'self'
      ? (book.self?.realName || '').trim()
      : '';

  if (targetMode === 'family' && !safeRealName) {
    const emptyFamErr = '등록할 가족의 실제 이름(실명, 예: 홍길동)을 먼저 입력한 뒤 독사진 1장을 골라 주세요!';
    dispatchStatus({ phase: 'error', ok: false, message: emptyFamErr });
    return { ok: false, matchedHiddenPhotoCount: 0, message: emptyFamErr };
  }

  const curStore = useSaySeeStore.getState();
  // 🚨 로컬 사진이 수백~수천 장일 때 여기서 동기 await로 전체 스캔을 기다리면 수 분간 '얼굴 확인 중...'에 멈추므로,
  //    선택한 독사진 1장은 0.3초 만에 즉시 등록하고 전체 사진 스캔은 백그라운드 비블로킹으로만 조용히 기동합니다!
  if (
    (curStore.photos || []).length > 0 &&
    (curStore.faceClusters || []).length === 0 &&
    !isOnDeviceFaceScanRunning()
  ) {
    void runOnDeviceFacePassportScan(curStore.photos, [], true)
      .then((scanned) => {
        if (scanned.clusters.length > 0) {
          const latestSt = useSaySeeStore.getState();
          const reconciled = reconcileLiveRegisteredClustersWithScan(
            buildAutoMultiConditionSeedClusters(scanned.clusters),
            latestSt.faceClusters || []
          );
          const syncedPhotos = syncRegisteredClusterTagsToPhotos(reconciled, latestSt.photos || []);
          useSaySeeStore.setState({
            faceClusters: reconciled,
            photos: syncedPhotos,
            latestCorpusYear: scanned.latestCorpusYear,
          });
          saveCachedOnDeviceFaceClusters(reconciled, scanned.latestCorpusYear);
        }
      })
      .catch(() => {});
  }

  const targetFileDedupKey = normalizeCutPhotoDedupKey(extracted.fileName);
  const matchedLocalPhotos = (curStore.photos || []).filter((p) => {
    if (!p || p.quarantined) return false;
    if (p.name.toLowerCase() === extracted.fileName.toLowerCase()) return true;
    if (!targetFileDedupKey) return false;
    return (
      normalizeCutPhotoDedupKey(p.name) === targetFileDedupKey ||
      (Boolean(p.fullPath) && normalizeCutPhotoDedupKey(p.fullPath) === targetFileDedupKey)
    );
  });
  const matchedLocalByName = matchedLocalPhotos[0];

  const ensureUploadedPhotoInStore = (repKey: string, initialTags: string[]) => {
    if (matchedLocalPhotos.length > 0) return;
    const latest = useSaySeeStore.getState();
    if ((latest.photos || []).some((p) => p.name === repKey)) return;
    const cleanTags = Array.from(new Set(initialTags.filter(Boolean)));
    const syntheticItem: PhotoItem = {
      id: repKey,
      name: repKey,
      thumbUrl: extracted.previewDataUrl || extracted.avatarDataUrl,
      fullUrl: extracted.previewDataUrl || extracted.avatarDataUrl,
      size: file.size || 64_000,
      date: extracted.dateStr,
      mtimeMs: file.lastModified || Date.now(),
      tags: cleanTags.length > 0 ? cleanTags : ['#인물사진'],
      keywordsKo: cleanTags.map((t) => t.replace(/^#/, '')),
      ontologyPrimaryTags: cleanTags.map((t) => t.replace(/^#/, '')),
      locationKo: '직접 등록한 얼굴 인식키 사진',
      quarantined: false,
      bookmarked: false,
    };
    useSaySeeStore.setState({ photos: [syntheticItem, ...(latest.photos || [])] });
  };

  if (targetMode === 'family') {
    const familyName = safeRealName;
    const existingSelf = findSelfCluster(st);
    const savedSelfRealLower = (book.self?.realName || '').trim().toLowerCase();
    const nickLower = nickname.toLowerCase();
    if (
      (savedSelfRealLower && familyName.toLowerCase() === savedSelfRealLower) ||
      (nickLower && familyName.toLowerCase() === nickLower)
    ) {
      const selfNameConflictErr = `'${familyName}'은(는) 내 얼굴 인식키 이름(또는 닉네임)이에요! 내 사진 추가는 [내 얼굴 인식키] 화면에서 등록해 주세요.`;
      dispatchStatus({ phase: 'error', ok: false, message: selfNameConflictErr });
      return { ok: false, matchedHiddenPhotoCount: 0, message: selfNameConflictErr };
    }
    const dismissedFamSet = new Set(st.dismissedClusterIds || []);
    const allClusters = (curStore.faceClusters || []).filter(
      (c) => !c.excludedAsPasserby && c.clusterId !== existingSelf?.clusterId && !dismissedFamSet.has(c.clusterId)
    );
    const confirmedViewsNow = getConfirmedFamilyPassportViews(st);
    const confirmedViewForName = confirmedViewsNow.find(
      (fv) => fv.name.trim().toLowerCase() === familyName.toLowerCase()
    );
    const sameNameFamilyClusters = confirmedViewForName
      ? allClusters.filter(
          (c) => (c.registeredName || '').trim().toLowerCase() === familyName.toLowerCase()
        )
      : [];
    const existingFamilyByName = confirmedViewForName?.cluster || sameNameFamilyClusters[0];
    // [SSOT 단일화]: 상단 '현재 등록된 가족·지인 얼굴 인식키'에 실제로 등록·표시 중인 컷만 기존 컷으로 인정!
    // (이전에 모두 삭제되어 상단 목록에 없는 인물의 유령 클러스터 컷 5장을 가져와 '슬롯 5장 가득 참' 오류를 내는 버그 원천 차단)
    const existingFamilyCuts: YearlyFaceBestCut[] = confirmedViewForName ? [...confirmedViewForName.cuts] : [];
    const existingFamilyProtos = extractClusterPrototypes(existingFamilyByName, 20);
    if (existingFamilyByName && existingFamilyCuts.length > 0 && existingFamilyProtos.length > 0) {
      const simWithExistingFamily = maxPrototypeCosineSim([extracted.embedding128], existingFamilyProtos);
      if (simWithExistingFamily < 0.34) {
        const diffFaceErr = `선택하신 사진의 얼굴이 이미 등록된 '${familyName}'님 얼굴과 다르게 인식되었어요. 같은 가족 사진인지 확인하시거나, 다른 가족이라면 다른 이름을 입력해 등록해 주세요!`;
        dispatchStatus({ phase: 'error', ok: false, message: diffFaceErr });
        return { ok: false, matchedHiddenPhotoCount: 0, message: diffFaceErr };
      }
    }

    const uploadedCropSigFam = (extracted.avatarDataUrl || '').trim();
    const isExactDuplicateFamPhoto =
      uploadedCropSigFam.length > 32 &&
      existingFamilyCuts.some(
        (c) => (c.cropUrl || c.avatarUrl || '').trim() === uploadedCropSigFam
      );
    if (isExactDuplicateFamPhoto) {
      const dupPhotoErr = `이미 '${familyName}'님의 얼굴 인식키에 등록되어 있는 똑같은 사진이에요! (파일명만 달라도 같은 사진은 중복 등록되지 않아요) 다른 각도나 다른 날 찍은 독사진을 골라 추가해 주세요.`;
      dispatchStatus({ phase: 'error', ok: false, message: dupPhotoErr });
      return { ok: false, matchedHiddenPhotoCount: 0, message: dupPhotoErr };
    }

    const spanYearsFam = existingFamilyByName?.timelineBucket?.bucketSpanYears === 5 ? 5 : 10;
    const anchorYearFam =
      existingFamilyByName?.timelineBucket?.anchorCreationYear ||
      existingFamilyByName?.representativeYear ||
      extracted.year ||
      new Date().getFullYear();
    const bucketIdxOfFam = (yr: number) => Math.max(0, Math.floor((anchorYearFam - (yr || anchorYearFam)) / spanYearsFam));
    const uploadBucketIdxFam = bucketIdxOfFam(extracted.year);
    const currentBucketCutsFam = existingFamilyCuts.filter((c) => bucketIdxOfFam(c.year) === uploadBucketIdxFam);
    if (currentBucketCutsFam.length >= 5) {
      const limitErrFam = `'${familyName}'님의 해당 시기(${spanYearsFam}년 주기 바구니) 얼굴 인식키 슬롯 5장이 이미 모두 채워져 있어요. 기존 사진 중 1장을 먼저 휴지통 버튼으로 지운 뒤 새 사진을 추가해 주세요!`;
      dispatchStatus({ phase: 'error', ok: false, message: limitErrFam });
      return { ok: false, matchedHiddenPhotoCount: 0, message: limitErrFam };
    }

    // 동일 인물 클러스터(>= 0.38 + Cannot-Link + 타 등록 인물 배타 마진)의 사진 파일들은 모두 연결하여 귀신검색창에서 즉시 검색되게 하고, 인식키 슬롯에는 유저가 선택한 독사진 1장만 추가!
    const allRegisteredForFamily = allClusters.filter(
      (c) => Boolean(c.registeredName?.trim()) && c.clusterId !== existingFamilyByName?.clusterId
    );
    const matchedSubClusters = allClusters.filter((c) => {
      if (sameNameFamilyClusters.some((sc) => sc.clusterId === c.clusterId)) return true;
      if (c.registeredName && c.registeredName.trim()) return false;
      return matchesExclusiveRegisteredPerson(
        existingFamilyByName?.clusterId || '__new_family__',
        extracted.embedding128,
        existingFamilyByName?.matchedPhotoFiles,
        c,
        allRegisteredForFamily,
        0.44,
        0.04
      );
    });
    const existingFamCutDedupKeys = new Set(
      existingFamilyCuts.map((c) => normalizeCutPhotoDedupKey(c.representativePhoto)).filter(Boolean)
    );
    const candidateLocalKey = matchedLocalByName?.name || '';
    const candidateLocalCollidesWithExisting =
      Boolean(candidateLocalKey) &&
      existingFamCutDedupKeys.has(normalizeCutPhotoDedupKey(candidateLocalKey)) &&
      existingFamilyCuts.every(
        (c) => (c.cropUrl || c.avatarUrl || '').trim() !== (extracted.avatarDataUrl || '').trim()
      );
    const representativePhotoKey =
      candidateLocalKey && !candidateLocalCollidesWithExisting
        ? candidateLocalKey
        : `manual_family_${Date.now()}_${extracted.fileName.replace(/[^0-9A-Za-z가-힣._-]/g, '_')}`;
    ensureUploadedPhotoInStore(representativePhotoKey, [`#${familyName}`]);
    const uploadedCut: YearlyFaceBestCut = {
      year: extracted.year,
      representativePhoto: representativePhotoKey,
      representativeDate: extracted.dateStr,
      frontalScore: extracted.frontalScore,
      opticalSharpness: extracted.sharpness,
      avatarUrl: extracted.avatarDataUrl,
      cropUrl: extracted.avatarDataUrl,
      boundingBox: extracted.boundingBox,
      conditionTag: extracted.styleSlot,
      conditionShortKo: extracted.styleShortKo,
    };
    const absorbedPhotoFiles = new Set<string>(existingFamilyByName?.matchedPhotoFiles || []);
    absorbedPhotoFiles.add(representativePhotoKey);
    for (const lp of matchedLocalPhotos) {
      if (lp.name) absorbedPhotoFiles.add(lp.name);
    }
    const absorbedCuts: YearlyFaceBestCut[] = [uploadedCut];
    const seenCutReps = new Set<string>([representativePhotoKey]);
    for (const prevCut of existingFamilyCuts) {
      const rk = prevCut.representativePhoto || `y${prevCut.year}`;
      if (!seenCutReps.has(rk)) {
        seenCutReps.add(rk);
        absorbedCuts.push(prevCut);
      }
    }
    let hiddenMatchedNewPhotos = 0;
    const prevFamFiles = new Set(existingFamilyByName?.matchedPhotoFiles || []);
    for (const mc of matchedSubClusters) {
      for (const f of mc.matchedPhotoFiles || []) {
        if (f) {
          if (!prevFamFiles.has(f)) hiddenMatchedNewPhotos += 1;
          absorbedPhotoFiles.add(f);
        }
      }
    }
    const cappedFamCuts = enforceTimelineBucketCap(
      absorbedCuts.sort((a, b) => b.year - a.year),
      spanYearsFam === 5 ? 5 : 10,
      anchorYearFam
    );
    const targetClusterId =
      existingFamilyByName?.clusterId ||
      matchedSubClusters[0]?.clusterId ||
      `manual_family_${Date.now().toString(36)}`;
    const absorbedClusterIds = new Set(matchedSubClusters.map((c) => c.clusterId));
    absorbedClusterIds.add(targetClusterId);
    const mergedMatchedFilesList = Array.from(absorbedPhotoFiles);
    // [특허 핵심 — 다중 대표 벡터 원형 보존]:
    // 기존 정면 벡터를 새 각도/시기 사진과 0.65:0.35로 뭉개지 않고, 최초 기준 seedVecPreview는 보존하면서
    // 모든 각도·시기 128D 벡터를 prototypeVectors 배열에 독립 보존하여 본인 전수 적중 + 타인 오혼입 원천 차단!
    const finalVec = existingFamilyByName?.seedVecPreview?.length === 128
      ? existingFamilyByName.seedVecPreview
      : extracted.embedding128;
    const mergedFamilyPrototypes = appendUniquePrototypes(
      extractClusterPrototypes(existingFamilyByName, 20),
      [extracted.embedding128, ...matchedSubClusters.flatMap((mc) => extractClusterPrototypes(mc, 8))],
      20
    );
    const updatedFamilyCluster: FaceMemberCluster = {
      ...(existingFamilyByName || matchedSubClusters[0] || {
        personKey: `person_${targetClusterId}`,
        relationshipTag: '',
        suggestedChip: familyName,
        roleHintKo: '직접 등록한 가족 얼굴',
        isPasserbyCandidate: false,
        excludedAsPasserby: false,
        detectedSampleCount: Math.max(1, mergedMatchedFilesList.length),
        matchedVideoSegmentCount: 0,
        matchedVideoSegments: [],
        seedDates: [extracted.dateStr],
      }),
      clusterId: targetClusterId,
      registeredName: familyName,
      roomPersonas: {
        ...(existingFamilyByName?.roomPersonas || {}),
        우리집: familyName,
      },
      appearanceLabelKo:
        mergedMatchedFilesList.length > 0 ? `${mergedMatchedFilesList.length}장 연결됨` : `${familyName} 얼굴 인식키 등록됨`,
      excludedAsPasserby: false,
      representativePhoto: representativePhotoKey,
      representativeYear: extracted.year,
      representativeDate: extracted.dateStr,
      frontalScore: extracted.frontalScore,
      opticalSharpness: extracted.sharpness,
      avatarUrl: extracted.avatarDataUrl,
      cropUrl: extracted.avatarDataUrl,
      boundingBox: extracted.boundingBox,
      yearlyBestCuts: cappedFamCuts.map((yc) =>
        yc.representativePhoto === representativePhotoKey && !yc.embedding128
          ? { ...yc, embedding128: extracted.embedding128 }
          : yc
      ),
      matchedPhotoCount: Math.max(1, mergedMatchedFilesList.length),
      matchedPhotoFiles: mergedMatchedFilesList,
      seedVecPreview: finalVec,
      prototypeVectors: mergedFamilyPrototypes,
    };
    const remainingOtherClusters = (curStore.faceClusters || []).filter(
      (c) => !absorbedClusterIds.has(c.clusterId)
    );
    const nextClusters = [updatedFamilyCluster, ...remainingOtherClusters];
    useSaySeeStore.setState({ faceClusters: nextClusters });
    saveCustomFaceRegistration(targetClusterId, {
      registeredName: familyName,
      excludedAsPasserby: false,
    });
    saveCachedOnDeviceFaceClusters(nextClusters, Math.max(curStore.latestCorpusYear || 2026, extracted.year));
    if (mergedMatchedFilesList.length > 0) {
      addTagToPhotos(mergedMatchedFilesList, `#${familyName}`);
    }
    const nextConfirmedKeys = new Set(
      (st.confirmedKeys || []).filter((k) => {
        const cid = k.split('::')[0];
        return !absorbedClusterIds.has(cid);
      })
    );
    for (const cut of cappedFamCuts) {
      nextConfirmedKeys.add(cutKey(targetClusterId, cut));
    }
    const uploadedFamPhotoSet = new Set(
      cappedFamCuts.map((c) => c.representativePhoto).filter(Boolean)
    );
    const nextFamRejectedKeys = (st.rejectedKeys || []).filter((k) => {
      if (nextConfirmedKeys.has(k)) return false;
      const [cid, pPart] = k.split('::');
      if (pPart && uploadedFamPhotoSet.has(pPart) && (cid === targetClusterId || absorbedClusterIds.has(cid))) {
        return false;
      }
      return true;
    });
    saveGhostPassportBook(upsertPassportMember(book, familyName));
    savePassportRegState({
      ...st,
      firstOfferShown: true,
      confirmedKeys: Array.from(nextConfirmedKeys),
      rejectedKeys: nextFamRejectedKeys,
      dismissedClusterIds: (st.dismissedClusterIds || []).filter((id) => !absorbedClusterIds.has(id)),
      lastPromptedSeq: st.activitySeq,
      lastPromptedAt: Date.now(),
    });
    void pushAllRegisteredClustersToCloud();
    const famDoneMsg =
      hiddenMatchedNewPhotos > 0
        ? `선택한 사진으로 '${familyName}'님 가족 얼굴 인식키를 등록했어요! 내 기기에 있던 같은 얼굴 사진 ${hiddenMatchedNewPhotos}장도 자동으로 찾아 함께 연결했습니다.`
        : `선택한 사진으로 '${familyName}'님 가족 얼굴 인식키 등록을 완료했어요! 이제 귀신검색에서 '${familyName}' 이름으로 바로 찾아보실 수 있습니다.`;
    dispatchStatus({
      phase: 'done',
      ok: true,
      matchedHiddenPhotoCount: hiddenMatchedNewPhotos,
      message: famDoneMsg,
    });
    return {
      ok: true,
      matchedHiddenPhotoCount: hiddenMatchedNewPhotos,
      message: famDoneMsg,
    };
  }

  const existingSelf = findSelfCluster(st);
  const existingSelfConfirmedCuts = existingSelf ? confirmedCutsFor(existingSelf, st) : st.confirmedSelfCuts || [];
  const allClusters = (curStore.faceClusters || []).filter((c) => !c.excludedAsPasserby);

  // 1) 이미 내 얼굴 인식키가 등록되어 있는 상태에서 [+ 내 기기에서 사진 1장 추가·변경]을 눌렀는데,
  //    전혀 다른 사람의 얼굴(코사인 유사도 < 0.42)을 올렸다면 타인 얼굴 혼입 및 타인 사진 줄줄이 흡수를 원천 차단!
  if (existingSelf && existingSelfConfirmedCuts.length > 0 && existingSelf.seedVecPreview?.length) {
    const simWithSelf = cosineSim128(extracted.embedding128, existingSelf.seedVecPreview);
    if (simWithSelf < 0.42) {
      const mismatchErr =
        '선택하신 사진의 얼굴이 현재 등록된 내 얼굴 인식키와 다른 인물로 인식되었어요! 가족이나 다른 분의 사진이라면 [가족 얼굴 인식키 등록]에서 추가해 주시고, 내 얼굴을 완전히 다른 사람으로 새로 바꾸시려면 기존에 등록된 내 얼굴 사진들을 휴지통 버튼으로 먼저 비운 뒤 등록해 주세요.';
      dispatchStatus({ phase: 'error', ok: false, message: mismatchErr });
      return { ok: false, matchedHiddenPhotoCount: 0, message: mismatchErr };
    }
  }

  const uploadedCropSigSelf = (extracted.avatarDataUrl || '').trim();
  const isExactDuplicateSelfPhoto =
    uploadedCropSigSelf.length > 32 &&
    existingSelfConfirmedCuts.some(
      (c) => (c.cropUrl || c.avatarUrl || '').trim() === uploadedCropSigSelf
    );
  if (isExactDuplicateSelfPhoto) {
    const dupSelfErr =
      '이미 내 얼굴 인식키에 등록되어 있는 똑같은 사진이에요! (파일명만 달라도 같은 사진은 중복 등록되지 않아요) 다른 각도나 다른 날 찍은 독사진을 골라 추가해 주세요.';
    dispatchStatus({ phase: 'error', ok: false, message: dupSelfErr });
    return { ok: false, matchedHiddenPhotoCount: 0, message: dupSelfErr };
  }

  // 2) 시기 바구니(성인 10년 / 미성년 5년 주기)당 최대 5장(5대 스타일 슬롯) 상한 엄격 준수:
  //    해당 시기에 이미 5장이 꽉 차 있으면 수동 추가 시에도 6장째가 무제한으로 쌓이지 않도록 안내!
  const spanYearsSelf = existingSelf?.timelineBucket?.bucketSpanYears === 5 ? 5 : 10;
  const anchorYearSelf =
    existingSelf?.timelineBucket?.anchorCreationYear ||
    existingSelf?.representativeYear ||
    extracted.year ||
    new Date().getFullYear();
  const bucketIdxOfSelf = (yr: number) => Math.max(0, Math.floor((anchorYearSelf - (yr || anchorYearSelf)) / spanYearsSelf));
  const uploadBucketIdxSelf = bucketIdxOfSelf(extracted.year);
  const currentBucketCutsSelf = existingSelfConfirmedCuts.filter((c) => bucketIdxOfSelf(c.year) === uploadBucketIdxSelf);
  if (currentBucketCutsSelf.length >= 5) {
    const limitErrSelf = `해당 시기(${spanYearsSelf}년 주기 바구니)의 내 얼굴 인식키 슬롯 5장이 이미 모두 등록되어 있어요! (성인 10년 주기당 최대 5장 · 미성년 5년 주기당 최대 5장) 같은 시기의 새 사진으로 바꾸시려면 기존 사진 우측 상단 휴지통(🗑️) 버튼을 눌러 1장을 비운 뒤 추가해 주세요.`;
    dispatchStatus({ phase: 'error', ok: false, message: limitErrSelf });
    return { ok: false, matchedHiddenPhotoCount: 0, message: limitErrSelf };
  }

  // 3) 업로드한 내 얼굴 128D 벡터와 일치(>= 0.38 + Cannot-Link + 타 등록 인물 배타 마진)하는 미등록 동일 인물 사진 파일들을 모두 연결하되,
  //    슬롯(absorbedCuts)에는 다른 클러스터의 컷들을 한꺼번에 쏟아붓지 않고 유저가 직접 고른 독사진 1장만 정확히 추가!
  const allRegisteredForSelf = allClusters.filter(
    (c) => Boolean(c.registeredName?.trim()) && c.clusterId !== existingSelf?.clusterId
  );
  const matchedSubClusters = allClusters.filter((c) => {
    if (existingSelf && c.clusterId === existingSelf.clusterId) return true;
    if (c.registeredName && c.registeredName.trim()) return false;
    return matchesExclusiveRegisteredPerson(
      existingSelf?.clusterId || '__new_self__',
      extracted.embedding128,
      existingSelf?.matchedPhotoFiles,
      c,
      allRegisteredForSelf,
      0.38,
      0.04
    );
  });

  const representativePhotoKey =
    matchedLocalByName?.name || `manual_passport_${Date.now()}_${extracted.fileName.replace(/[^0-9A-Za-z가-힣._-]/g, '_')}`;
  ensureUploadedPhotoInStore(
    representativePhotoKey,
    [safeRealName ? `#${safeRealName}` : '', nickname ? `#${nickname}` : ''].filter(Boolean)
  );

  const uploadedCut: YearlyFaceBestCut = {
    year: extracted.year,
    representativePhoto: representativePhotoKey,
    representativeDate: extracted.dateStr,
    frontalScore: extracted.frontalScore,
    opticalSharpness: extracted.sharpness,
    avatarUrl: extracted.avatarDataUrl,
    cropUrl: extracted.avatarDataUrl,
    boundingBox: extracted.boundingBox,
    conditionTag: extracted.styleSlot,
    conditionShortKo: extracted.styleShortKo,
  };

  const absorbedPhotoFiles = new Set<string>(existingSelf?.matchedPhotoFiles || []);
  absorbedPhotoFiles.add(representativePhotoKey);
  for (const lp of matchedLocalPhotos) {
    if (lp.name) absorbedPhotoFiles.add(lp.name);
  }
  const absorbedCuts: YearlyFaceBestCut[] = [uploadedCut];
  const seenCutReps = new Set<string>([representativePhotoKey]);

  // 기존 확정 내 얼굴 인식키 사진만 보존 (선택하지 않은 다른 클러스터의 yearlyBestCuts가 여러 장 한꺼번에 딸려 들어오는 버그 원천 차단!)
  for (const prevCut of existingSelfConfirmedCuts) {
    const rk = prevCut.representativePhoto || `y${prevCut.year}`;
    if (!seenCutReps.has(rk)) {
      seenCutReps.add(rk);
      absorbedCuts.push(prevCut);
    }
  }

  let hiddenMatchedNewPhotos = 0;
  const prevSelfFiles = new Set(existingSelf?.matchedPhotoFiles || []);
  for (const mc of matchedSubClusters) {
    for (const f of mc.matchedPhotoFiles || []) {
      if (f) {
        if (!prevSelfFiles.has(f)) hiddenMatchedNewPhotos += 1;
        absorbedPhotoFiles.add(f);
      }
    }
  }
  const cappedAbsorbedCuts = enforceTimelineBucketCap(
    absorbedCuts.sort((a, b) => b.year - a.year),
    spanYearsSelf === 5 ? 5 : 10,
    anchorYearSelf
  );

  const targetClusterId =
    existingSelf?.clusterId ||
    matchedSubClusters[0]?.clusterId ||
    `manual_self_${Date.now().toString(36)}`;

  const absorbedClusterIds = new Set(matchedSubClusters.map((c) => c.clusterId));
  absorbedClusterIds.add(targetClusterId);

  const mergedMatchedFilesList = Array.from(absorbedPhotoFiles);
  const displayName = safeRealName || nickname || '나';

  // [특허 핵심 — 다중 대표 벡터 원형 보존]:
  // 기존 정면 벡터를 0.65:0.35로 뭉개지 않고, 최초 기준 seedVecPreview는 보존하면서 prototypeVectors에 독립 누적
  const finalVec = existingSelf?.seedVecPreview?.length === 128
    ? existingSelf.seedVecPreview
    : extracted.embedding128;
  const mergedSelfPrototypes = appendUniquePrototypes(
    extractClusterPrototypes(existingSelf, 20),
    [extracted.embedding128, ...matchedSubClusters.flatMap((mc) => extractClusterPrototypes(mc, 8))],
    20
  );

  const updatedSelfCluster: FaceMemberCluster = {
    ...(existingSelf || matchedSubClusters[0] || {
      personKey: 'person_self',
      relationshipTag: '',
      suggestedChip: '나',
      roleHintKo: '직접 등록한 내 얼굴',
      isPasserbyCandidate: false,
      excludedAsPasserby: false,
      detectedSampleCount: Math.max(1, mergedMatchedFilesList.length),
      matchedVideoSegmentCount: 0,
      matchedVideoSegments: [],
      seedDates: [extracted.dateStr],
    }),
    clusterId: targetClusterId,
    registeredName: safeRealName || existingSelf?.registeredName || nickname || '',
    roomPersonas: {
      ...(existingSelf?.roomPersonas || {}),
      ...(safeRealName ? { 우리집: safeRealName } : {}),
      ...(nickname ? { personal: nickname } : {}),
    },
    appearanceLabelKo:
      mergedMatchedFilesList.length > 0 ? `${mergedMatchedFilesList.length}장 연결됨` : '내 얼굴 인식키 등록됨',
    excludedAsPasserby: false,
    representativePhoto: representativePhotoKey,
    representativeYear: extracted.year,
    representativeDate: extracted.dateStr,
    frontalScore: extracted.frontalScore,
    opticalSharpness: extracted.sharpness,
    avatarUrl: extracted.avatarDataUrl,
    cropUrl: extracted.avatarDataUrl,
    boundingBox: extracted.boundingBox,
    yearlyBestCuts: cappedAbsorbedCuts.map((yc) =>
      yc.representativePhoto === representativePhotoKey && !yc.embedding128
        ? { ...yc, embedding128: extracted.embedding128 }
        : yc
    ),
    matchedPhotoCount: Math.max(1, mergedMatchedFilesList.length),
    matchedPhotoFiles: mergedMatchedFilesList,
    seedVecPreview: finalVec,
    prototypeVectors: mergedSelfPrototypes,
  };

  const remainingOtherClusters = (curStore.faceClusters || []).filter(
    (c) => !absorbedClusterIds.has(c.clusterId)
  );
  const nextClusters = [updatedSelfCluster, ...remainingOtherClusters];
  useSaySeeStore.setState({ faceClusters: nextClusters });
  saveCustomFaceRegistration(targetClusterId, {
    registeredName: updatedSelfCluster.registeredName,
    excludedAsPasserby: false,
  });
  saveCachedOnDeviceFaceClusters(nextClusters, Math.max(curStore.latestCorpusYear || 2026, extracted.year));

  if (mergedMatchedFilesList.length > 0) {
    if (safeRealName) addTagToPhotos(mergedMatchedFilesList, `#${safeRealName}`);
    if (nickname && nickname !== safeRealName) addTagToPhotos(mergedMatchedFilesList, `#${nickname}`);
  }

  const nextConfirmedKeys = new Set(
    (st.confirmedKeys || []).filter((k) => {
      const cid = k.split('::')[0];
      return !absorbedClusterIds.has(cid);
    })
  );
  for (const cut of cappedAbsorbedCuts) {
    nextConfirmedKeys.add(cutKey(targetClusterId, cut));
  }
  const uploadedSelfPhotoSet = new Set(
    cappedAbsorbedCuts.map((c) => c.representativePhoto).filter(Boolean)
  );
  const nextRejectedKeys = (st.rejectedKeys || []).filter((k) => {
    if (k === cutKey(targetClusterId, uploadedCut) || nextConfirmedKeys.has(k)) return false;
    const [cid, pPart] = k.split('::');
    if (pPart && uploadedSelfPhotoSet.has(pPart) && (cid === targetClusterId || cid === st.selfClusterId || absorbedClusterIds.has(cid))) {
      return false;
    }
    return true;
  });

  const nextPassportBook = {
    ...book,
    self: {
      isSelf: true as const,
      nickname: nickname || displayName,
      realName: safeRealName || book.self?.realName,
    },
  };
  saveGhostPassportBook(nextPassportBook);

  savePassportRegState({
    ...st,
    selfClusterId: targetClusterId,
    firstOfferShown: true,
    confirmedKeys: Array.from(nextConfirmedKeys),
    confirmedSelfCuts: cappedAbsorbedCuts,
    rejectedKeys: nextRejectedKeys,
    dismissedClusterIds: (st.dismissedClusterIds || []).filter((id) => !absorbedClusterIds.has(id)),
    lastPromptedSeq: st.activitySeq,
    lastPromptedAt: Date.now(),
  });

  void pushAllRegisteredClustersToCloud();

  const doneMsg =
    hiddenMatchedNewPhotos > 0
      ? `선택한 사진으로 내 얼굴 인식키를 등록·변경했어요! 내 기기에 있던 같은 얼굴 사진 ${hiddenMatchedNewPhotos}장도 자동으로 찾아 함께 연결했습니다.`
      : '선택한 사진으로 내 얼굴 인식키 등록·변경을 완료했어요! 귀신비서의 [나와 가족·지인 얼굴 인식키] 탭에서 언제든 확인하실 수 있습니다.';

  dispatchStatus({
    phase: 'done',
    ok: true,
    matchedHiddenPhotoCount: hiddenMatchedNewPhotos,
    message: doneMsg,
  });

  return {
    ok: true,
    matchedHiddenPhotoCount: hiddenMatchedNewPhotos,
    message: doneMsg,
  };
}

let globalPassportFileInput: HTMLInputElement | null = null;
let pendingManualRealNameHint = '';
let pendingManualTargetMode: PassportRegMode = 'self';

/**
 * 어디서든(귀신비서 [나와 가족·지인 얼굴 인식키] 탭 · 우측 비서 채팅 버튼) 클릭 즉시
 * OS 파일 탐색기 / 스마트폰 사진첩을 열어 본인 또는 가족·지인 사진 1장을 고를 수 있게 하는 공용 파일 선택기.
 */
export function triggerGlobalPassportFileInputClick(
  realNameHint?: string,
  targetMode: PassportRegMode = 'self'
): boolean {
  if (typeof document === 'undefined') return false;
  pendingManualRealNameHint = (realNameHint || '').trim();
  pendingManualTargetMode = targetMode;
  try {
    if (!globalPassportFileInput || !document.body.contains(globalPassportFileInput)) {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = 'image/*';
      inp.style.display = 'none';
      inp.setAttribute('aria-hidden', 'true');
      inp.addEventListener('change', () => {
        const picked = inp.files?.[0];
        const nameHint = pendingManualRealNameHint;
        const modeHint = pendingManualTargetMode;
        pendingManualRealNameHint = '';
        pendingManualTargetMode = 'self';
        inp.value = '';
        if (picked) {
          void registerManualSelfPassportPhotoFile(picked, nameHint, modeHint);
        }
      });
      document.body.appendChild(inp);
      globalPassportFileInput = inp;
    }
    globalPassportFileInput.value = '';
    globalPassportFileInput.click();
    return true;
  } catch {
    return false;
  }
}

// ─────────────────────────────────────────────────────────────
// 귀신비서 중앙 본문 4대 서브메뉴 전환 SSOT & 얼굴 인식키 열기 공용 제어
// ─────────────────────────────────────────────────────────────
export type SecretaryWorkspaceSubTab = 'pc_care' | 'photo_clean' | 'face_keys' | 'restore';
export const SECRETARY_SUBTAB_EVENT = 'ghosti_secretary_subtab_change';
export const SECRETARY_SUBTAB_STORAGE_KEY = 'ghosti_secretary_active_subtab_v1';
export const SECRETARY_PROJECTED_CARD_EVENT = 'ghosti_secretary_projected_card';
const PASSPORT_LAST_MODE_STORAGE_KEY = 'ghosti_passport_last_active_mode_v1';

const STAGE_PROJECTED_RESTORE_CARDS = new Set<string>([
  'RESTORE_POINTS_LIST',
  'MISSING_FILE_EXONERATION',
]);

const STAGE_PROJECTED_PC_CARE_CARDS = new Set<string>([
  'STARTUP_MANAGER_CARD',
  'INSTALLED_APPS_CARD',
  'DEEP_UNINSTALL_GATE',
  'BOOT_CARE_PREVIEW_GATE',
  'SECURITY_SLEEP_RESULT_CARD',
  'DEFENDER_GUARD_CARD',
  'CLEANUP_PREVIEW_GATE',
  'DESKTOP_SHORTCUT_GATE',
  'PC_SPEC_CONSULTATION',
  'DEVICE_REPAIR_GATE',
  'AGENT_CARE_BATCH_CARD',
  'WEEKLY_CARE_BRIEFING',
]);

/**
 * PC 넓은 화면에서 우측 좁은 채팅창 대신 중앙 본문 해당 서브메뉴(PC 손보기 / 복원·되돌리기)로
 * 넓게 투사할 인터랙티브 카드 종류를 판별하는 단일 SSOT입니다.
 */
export function resolveStageProjectionSubTab(
  cardKind?: string | null,
  hasHealthRecordIssued = false
): 'pc_care' | 'restore' | null {
  if (cardKind) {
    if (STAGE_PROJECTED_RESTORE_CARDS.has(cardKind)) return 'restore';
    if (STAGE_PROJECTED_PC_CARE_CARDS.has(cardKind)) return 'pc_care';
  }
  if (hasHealthRecordIssued) return 'pc_care';
  return null;
}

export function focusProjectedSecretaryCard(
  messageId: string,
  tab: 'pc_care' | 'restore'
): void {
  switchSecretarySubTab(tab);
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(SECRETARY_PROJECTED_CARD_EVENT, {
          detail: { messageId, tab },
        })
      );
    }
  } catch {
    /* ignore */
  }
}

export function getSavedSecretarySubTab(isMobileOrStore: boolean): SecretaryWorkspaceSubTab {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const saved = sessionStorage.getItem(SECRETARY_SUBTAB_STORAGE_KEY);
      if (saved === 'photo_clean' || saved === 'face_keys' || saved === 'restore') {
        return saved;
      }
      if (saved === 'pc_care' && !isMobileOrStore) {
        return 'pc_care';
      }
    }
  } catch {
    /* ignore */
  }
  return isMobileOrStore ? 'photo_clean' : 'pc_care';
}

export function switchSecretarySubTab(
  tab: SecretaryWorkspaceSubTab,
  options?: { trashFilter?: 'duplicate' | 'memo' | 'screenshot' | 'blurry' | 'all' }
): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(SECRETARY_SUBTAB_STORAGE_KEY, tab);
    }
  } catch {
    /* ignore */
  }
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(SECRETARY_SUBTAB_EVENT, {
          detail: { tab, trashFilter: options?.trashFilter },
        })
      );
    }
  } catch {
    /* ignore */
  }
}

export function getSavedPassportPanelMode(): PassportRegMode | null {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const m = sessionStorage.getItem(PASSPORT_LAST_MODE_STORAGE_KEY);
      if (m === 'self' || m === 'family') return m;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function savePassportPanelMode(mode: PassportRegMode | null): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (mode) sessionStorage.setItem(PASSPORT_LAST_MODE_STORAGE_KEY, mode);
      else sessionStorage.removeItem(PASSPORT_LAST_MODE_STORAGE_KEY);
    }
  } catch {
    /* ignore */
  }
}

/**
 * 우측 귀신비서 채팅창에서 입력한 발화 주제에 맞춰 중앙 본문 서브메뉴 탭을 자동 전환합니다.
 */
export function routeSecretarySubTabByUtterance(
  rawText: string,
  isMobileOrStore: boolean
): void {
  const t = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!t) return;
  if (
    /얼굴\s*인식키|인식키|(?:내|본인|가족|친구|지인)\s*(?:얼굴|슬롯)|얼굴\s*(?:등록|확인|슬롯|추가|변경)|독사진\s*1장/i.test(
      t
    )
  ) {
    const targetMode: PassportRegMode = /가족|친구|지인/.test(t) ? 'family' : 'self';
    savePassportPanelMode(targetMode);
    switchSecretarySubTab('face_keys');
    return;
  }
  if (
    /복원\s*기록|원래대로\s*돌려|되돌리|되돌려|미저장|저장\s*안\s*하|사라진\s*문서|휴지통|복구|구출|살려\s*줘|방금\s*정리한\s*사진\s*복원/i.test(
      t
    )
  ) {
    switchSecretarySubTab('restore');
    return;
  }
  if (
    /(?:중복|연사|흔들린|흔들림|블러|오촬영|스크린샷|화면\s*캡처|캡처|영수증|메모|임시)\s*(?:사진|정리|비우|지워|지우|청소|삭제|모아)|사진\s*(?:정리|비우|청소|후보)|갤러리\s*정리/i.test(
      t
    )
  ) {
    const trashFilter = /중복|연사/.test(t)
      ? 'duplicate'
      : /스크린샷|캡처/.test(t)
      ? 'screenshot'
      : /영수증|메모|임시/.test(t)
      ? 'memo'
      : /흔들|블러|오촬영/.test(t)
      ? 'blurry'
      : undefined;
    switchSecretarySubTab('photo_clean', { trashFilter });
    return;
  }
  if (
    isMobileOrStore &&
    /악성\s*(?:클리너|앱)|광고\s*앱|안\s*쓰는\s*앱|클리너\s*(?:점검|확인|검사|구출)/i.test(t)
  ) {
    switchSecretarySubTab('photo_clean');
    return;
  }
  if (
    !isMobileOrStore &&
    /느려|느린|버벅|속도|부팅|켜질\s*때|시작\s*프로그램|유령\s*앱|좀비\s*프로세스|팬이?\s*굉음|비행기\s*이륙|cpu|메모리|램\b|ram\b|보안\s*프로그램|보안\s*앱|보안\s*모듈|보안\s*절전|깨우기|백신|바이러스|바탕\s*화면.*?(?:정돈|정리)|임시\s*파일|설치\s*파일|묵은\s*앱|용량\s*확보|디스크\s*(?:정리|용량)|프로그램\s*(?:삭제|제거|지워|지우|언인스톨)|(?:삭제|제거|언인스톨)\s*해\s*줘|\bv3\b|알약|안랩|(?:pc|컴퓨터|내\s*컴)\s*사양|사양\s*(?:알려|확인|진단)/i.test(
      t
    )
  ) {
    switchSecretarySubTab('pc_care');
  }
}

export function openPassportRegistration(
  mode: PassportRegMode,
  options?: { forceManualOpen?: boolean }
): void {
  savePassportPanelMode(mode);
  switchSecretarySubTab('face_keys');
  try {
    sessionStorage.setItem(PASSPORT_REG_PENDING_OPEN_KEY, mode);
    if (options?.forceManualOpen) {
      sessionStorage.setItem(PASSPORT_FORCE_MANUAL_OPEN_KEY, '1');
    }
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(
      new CustomEvent(PASSPORT_REG_OPEN_EVENT, {
        detail: { mode, forceManualOpen: Boolean(options?.forceManualOpen) },
      })
    );
  } catch {
    /* ignore */
  }
}

export function consumePendingPassportOpen(): PassportRegMode | null {
  try {
    const v = sessionStorage.getItem(PASSPORT_REG_PENDING_OPEN_KEY);
    sessionStorage.removeItem(PASSPORT_REG_PENDING_OPEN_KEY);
    return v === 'self' || v === 'family' ? v : null;
  } catch {
    return null;
  }
}

export function consumeForceManualPassportOpen(): boolean {
  try {
    const v = sessionStorage.getItem(PASSPORT_FORCE_MANUAL_OPEN_KEY) === '1';
    sessionStorage.removeItem(PASSPORT_FORCE_MANUAL_OPEN_KEY);
    return v;
  } catch {
    return false;
  }
}

/** 비서 명령어 인식: "얼굴 인식키 등록", "얼굴 슬롯 보여줘", "얼굴 인식키 변경하고 싶어", "내 사진 등록", "가족 얼굴 등록하자" */
export function matchPassportRegCommand(text: string): PassportRegMode | null {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 56) return null;
  if (
    /몇\s*장|장수|몇\s*명|인원|제한|무제한|규칙|가능|불가|되나|되나요|돼\?|할\s*수\s*있|캐릭터|2d|3d|만화|애니|동물|강아지|고양이|반려|실제\s*인물|어떻게\s*(?:등록|돼|되)|이름.*?바꿔|닉네임.*?바꿔|별명.*?바꿔/i.test(
      t
    )
  ) {
    return null;
  }
  if (
    /(?:가족|친구|지인)\s*(얼굴\s*인식키|인식키|얼굴\s*슬롯|슬롯|얼굴|사진|여권)도?\s*(등록|추가|변경|바꾸|교체|만들|하자|할래|해\s*줘|보여\s*줘|보여|확인|열어)|(?:가족|친구|지인)\s*(얼굴\s*인식키|인식키|여권)|(?:가족|친구|지인)도\s*등록|^(가족|친구|지인|인물)\s*(추가|등록|슬롯)/.test(t)
  ) {
    return 'family';
  }
  if (
    /(?:등록된\s*)?(?:얼굴\s*인식키|인식키|얼굴\s*슬롯|인물\s*슬롯|여권)\s*(?:사진|얼굴|슬롯|목록)?\s*(?:등록|추가|수정|변경|바꾸|바꿔|바꿀|교체|다시|새로|만들|하자|할래|해\s*줘|올릴|업로드|선택|고를|고를래|싶어|보여\s*줘|보여|확인|열어\s*줘|열어)|(?:내|본인)\s*(?:얼굴\s*인식키|인식키|얼굴\s*슬롯|얼굴|사진|여권)\s*(?:등록|추가|변경|바꾸|바꿔|교체|만들|올릴|업로드|보여\s*줘|확인)|^얼굴\s*(?:등록|변경|다시|슬롯)|시기별\s*(?:다양한\s*)?(?:얼굴\s*인식키|여권)|(?:새로운|다른|새)\s*사진으로\s*(?:얼굴\s*인식키|인식키|여권)/.test(
      t
    )
  ) {
    return 'self';
  }
  return null;
}

/** 직전 비서 안내가 얼굴 인식키 관련일 때 "새로운 사진으로 변경할래", "갤러리에서 고를래", "사진 선택할게" 등 후속 파일 선택 의사 판별 */
export function isPassportDirectPickFollowUp(text: string, lastAssistantText?: string): boolean {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 44) return false;
  if (t === PASSPORT_CHIP_PICK_FILE) return true;
  if (
    /(?:얼굴\s*인식키|인식키|여권|내\s*얼굴)\s*(?:사진\s*)?(?:직접\s*)?(?:고르기|선택|올리기|업로드|불러오기)/i.test(t)
  ) {
    return true;
  }
  const lastHadPassportContext = Boolean(
    lastAssistantText && /얼굴\s*인식키|인식키|여권|내\s*얼굴.*?(?:선택|고르|등록)|사진\s*1장/i.test(lastAssistantText)
  );
  if (!lastHadPassportContext) return false;
  return /(?:새로운|새|다른)?\s*사진(?:으로)?\s*(?:변경|바꾸|바꿔|교체|선택|고를|고르|올릴|업로드)|(?:갤러리|폴더|파일|컴퓨터|내\s*기기)(?:에서)?\s*(?:고를|고르|선택|열어|찾을|불러)|직접\s*(?:고를|고르|선택|올릴)/i.test(
    t
  );
}

/** 등록 화면을 열 수 없는 상황 판별 — 본인('self') 여권은 자동 후보가 0명(0~2장 PC)이어도 왼쪽 화면에서 1장 직접 업로드가 가능하므로 항상 열어준다 */
export function passportUnavailableReason(mode: PassportRegMode, nickname: string, engineConnected: boolean): string | null {
  const nick = nickname ? `${nickname}님, ` : '';
  const store = useSaySeeStore.getState();
  if (store.layout !== 'mobile') {
    if (!engineConnected) {
      return `${nick}먼저 PC 엔진(멀린 Z-코어)을 설치·연결해 주셔야 나와 가족·지인 얼굴 인식키를 등록할 수 있습니다.`;
    }
    if (!hasActiveGhostiLoginSession()) {
      return `${nick}로그인 후 나와 가족·지인 얼굴 인식키를 등록할 수 있습니다.`;
    }
  }
  const clusters = liveClusters();
  const qualifiedSelfCandidates = rankFaceClusters(clusters, MAX_FACES, PASSPORT_MIN_FACE_PHOTOS_FOR_ASK);

  if (clusters.length === 0 || qualifiedSelfCandidates.length === 0) {
    if ((store.photos || []).length > 0 && !isOnDeviceFaceScanRunning()) {
      void (async () => {
        try {
          const cur = useSaySeeStore.getState();
          const applyInterim = (nextClusters: FaceMemberCluster[], latestYear: number) => {
            if (nextClusters.length === 0) return;
            useSaySeeStore.setState({
              faceClusters: buildAutoMultiConditionSeedClusters(nextClusters),
              latestCorpusYear: latestYear,
            });
            window.dispatchEvent(new Event(PASSPORT_REG_STATE_EVENT));
          };
          const scanned = await runOnDeviceFacePassportScan(
            cur.photos,
            cur.faceClusters,
            true,
            applyInterim
          );
          applyInterim(scanned.clusters, scanned.latestCorpusYear);
        } catch {
          /* ignore */
        } finally {
          notifyPassportFaceScanFinished();
        }
      })();
    }
    // 본인('self') 및 가족('family') 얼굴 인식키 모두 자동 후보가 0명이어도 왼쪽 패널을 열어 [사진 1장 직접 고르기]를 항상 허용한다!
    return null;
  }
  if (mode === 'family') {
    // 자동 가족 후보가 0명이어도 차단하지 않고 왼쪽 화면을 열어 가족 사진 1장 직접 골라 등록하거나 기존 후보를 볼 수 있게 허용!
    return null;
  }
  return null;
}

// ─────────────────────────────────────────────────────────────
// 실제 등록 (왼쪽 화면 [등록] 버튼)
// ─────────────────────────────────────────────────────────────
function stripTagFromPhotos(files: string[], tag: string): void {
  if (!tag || files.length === 0) return;
  const bare = tag.replace(/^#/, '').trim();
  const set = new Set(files);
  const dedupSet = new Set(
    files
      .filter((f) => isSafeForFilenameDedupMatch(f))
      .map((f) => normalizeCutPhotoDedupKey(f))
      .filter(Boolean)
  );
  const matchesTargetFile = (p: PhotoItem) => {
    if (p.id && set.has(p.id)) return true;
    const isMobileNativeItem = !p.fullPath && String(p.id || '').startsWith('mobile_');
    if (isMobileNativeItem) {
      return !GENERIC_MOBILE_DUP_FILENAME_RX.test(p.name || '') && set.has(p.name);
    }
    if (set.has(p.name)) return true;
    if (isSafeForFilenameDedupMatch(p.name, p)) {
      const dk = normalizeCutPhotoDedupKey(p.name);
      if (dk && dedupSet.has(dk)) return true;
    }
    const dkFull = p.fullPath ? normalizeCutPhotoDedupKey(p.fullPath) : '';
    return Boolean(dkFull && dedupSet.has(dkFull));
  };
  const store = useSaySeeStore.getState();
  useSaySeeStore.setState({
    photos: store.photos.map((p) =>
      matchesTargetFile(p)
        ? {
            ...p,
            tags: (p.tags || []).filter((t) => t !== tag),
            ontologyPrimaryTags: bare
              ? (p.ontologyPrimaryTags || []).filter((ot) => ot !== bare)
              : p.ontologyPrimaryTags,
          }
        : p
    ),
  });
}

function addTagToPhotos(files: string[], tag: string): void {
  if (!tag || files.length === 0) return;
  const bare = tag.replace(/^#/, '').trim();
  const set = new Set(files);
  const dedupSet = new Set(
    files
      .filter((f) => isSafeForFilenameDedupMatch(f))
      .map((f) => normalizeCutPhotoDedupKey(f))
      .filter(Boolean)
  );
  const matchesTargetFile = (p: PhotoItem) => {
    if (p.id && set.has(p.id)) return true;
    const isMobileNativeItem = !p.fullPath && String(p.id || '').startsWith('mobile_');
    if (isMobileNativeItem) {
      return !GENERIC_MOBILE_DUP_FILENAME_RX.test(p.name || '') && set.has(p.name);
    }
    if (set.has(p.name)) return true;
    if (isSafeForFilenameDedupMatch(p.name, p)) {
      const dk = normalizeCutPhotoDedupKey(p.name);
      if (dk && dedupSet.has(dk)) return true;
    }
    const dkFull = p.fullPath ? normalizeCutPhotoDedupKey(p.fullPath) : '';
    return Boolean(dkFull && dedupSet.has(dkFull));
  };
  const store = useSaySeeStore.getState();
  useSaySeeStore.setState({
    photos: store.photos.map((p) => {
      if (!matchesTargetFile(p)) return p;
      const curTags = p.tags || [];
      const curOnto = p.ontologyPrimaryTags || [];
      const nextTags = curTags.includes(tag) ? curTags : [...curTags, tag];
      const nextOnto = bare && !curOnto.includes(bare) ? [...curOnto, bare] : curOnto;
      if (nextTags === curTags && nextOnto === curOnto) return p;
      return { ...p, tags: nextTags, ontologyPrimaryTags: nextOnto };
    }),
  });
}

/** 뺀 사진을 얼굴 묶음에서도 제거해 검색 오인식을 막는다 */
function removeCutsFromCluster(clusterId: string, rejectedFiles: string[]): void {
  if (rejectedFiles.length === 0) return;
  const rej = new Set(rejectedFiles);
  const store = useSaySeeStore.getState();
  const target = store.faceClusters.find((c) => c.clusterId === clusterId);
  useSaySeeStore.setState({
    faceClusters: store.faceClusters.map((c) =>
      c.clusterId !== clusterId
        ? c
        : {
            ...c,
            yearlyBestCuts: (c.yearlyBestCuts || []).filter((cut) => !rej.has(cut.representativePhoto)),
            matchedPhotoFiles: (c.matchedPhotoFiles || []).filter((f) => !rej.has(f)),
            matchedPhotoCount: Math.max(
              0,
              (c.matchedPhotoCount || 0) - (c.matchedPhotoFiles || []).filter((f) => rej.has(f)).length
            ),
          }
    ),
  });
  if (target?.registeredName) {
    stripTagFromPhotos(rejectedFiles, `#${target.registeredName.trim()}`);
  }
  const latestStore = useSaySeeStore.getState();
  saveCachedOnDeviceFaceClusters(latestStore.faceClusters, latestStore.latestCorpusYear);
}

/** 선글라스·모자 등으로 별도 묶인 얼굴 후보를 기존 등록 여권(내 얼굴 인식키·기존 가족 얼굴 인식키)으로 통합한다 */
function mergeClusterIntoTarget(
  sourceClusterId: string,
  targetClusterId: string,
  acceptedCuts: YearlyFaceBestCut[],
  rejectedFiles: string[],
  tagsToAdd: string[]
): void {
  if (!sourceClusterId || !targetClusterId || sourceClusterId === targetClusterId) return;
  const rej = new Set(rejectedFiles);
  const store = useSaySeeStore.getState();
  const source = store.faceClusters.find((c) => c.clusterId === sourceClusterId);
  const target = store.faceClusters.find((c) => c.clusterId === targetClusterId);
  if (!target) return;

  const absorbedFiles = Array.from(
    new Set([
      ...(source?.matchedPhotoFiles || []).filter((f) => f && !rej.has(f)),
      ...acceptedCuts.map((c) => c.representativePhoto).filter((f) => Boolean(f) && !rej.has(f)),
    ])
  );

  const mergedMatchedFiles = Array.from(new Set([...(target.matchedPhotoFiles || []), ...absorbedFiles]));
  const seenCutPhotos = new Set((target.yearlyBestCuts || []).map((c) => c.representativePhoto).filter(Boolean));
  const mergedYearlyCuts: YearlyFaceBestCut[] = [...(target.yearlyBestCuts || [])];
  for (const cut of acceptedCuts) {
    if (!cut.representativePhoto || seenCutPhotos.has(cut.representativePhoto) || rej.has(cut.representativePhoto)) {
      continue;
    }
    seenCutPhotos.add(cut.representativePhoto);
    mergedYearlyCuts.push(cut);
  }
  mergedYearlyCuts.sort((a, b) => b.year - a.year);

  const nextClusters = store.faceClusters
    .filter((c) => c.clusterId !== sourceClusterId)
    .map((c) =>
      c.clusterId !== targetClusterId
        ? c
        : {
            ...c,
            yearlyBestCuts: mergedYearlyCuts,
            matchedPhotoFiles: mergedMatchedFiles,
            matchedPhotoCount: Math.max(c.matchedPhotoCount || 0, mergedMatchedFiles.length),
            prototypeVectors: appendUniquePrototypes(
              extractClusterPrototypes(c, 20),
              [...extractClusterPrototypes(source, 10), ...acceptedCuts.map((ac) => ac.embedding128)],
              20
            ),
          }
    );

  useSaySeeStore.setState({ faceClusters: nextClusters });
  for (const tag of tagsToAdd) {
    const cleanTag = tag.trim();
    if (cleanTag) addTagToPhotos(absorbedFiles, cleanTag.startsWith('#') ? cleanTag : `#${cleanTag}`);
  }
  const latestStore = useSaySeeStore.getState();
  saveCachedOnDeviceFaceClusters(latestStore.faceClusters, latestStore.latestCorpusYear);
}

/** 가족 후보 카드에서 [제외]를 누른 즉시 영구 제외를 저장한다 (되돌리기 전까지 새로고침·재질문 시에도 절대 재노출 안 됨) */
export function dismissFamilyCandidateImmediately(
  cluster: FaceMemberCluster,
  cuts: YearlyFaceBestCut[]
): void {
  const st = loadPassportRegState();
  const confirmedKeys = new Set(st.confirmedKeys);
  const rejectedKeys = new Set(st.rejectedKeys);
  cuts.forEach((cut) => {
    const k = cutKey(cluster.clusterId, cut);
    rejectedKeys.add(k);
    confirmedKeys.delete(k);
  });
  const sig = clusterDismissSignature(cluster);
  const nextSigs = sig
    ? Array.from(new Set([...(st.dismissedSignatures || []), sig]))
    : st.dismissedSignatures || [];
  const nextSt: PassportRegState = {
    ...st,
    firstOfferShown: true,
    confirmedKeys: Array.from(confirmedKeys),
    rejectedKeys: Array.from(rejectedKeys),
    dismissedClusterIds: Array.from(new Set([...st.dismissedClusterIds, cluster.clusterId])),
    dismissedSignatures: nextSigs,
  };

  saveCustomFaceRegistration(cluster.clusterId, { excludedAsPasserby: true });
  const curStore = useSaySeeStore.getState();
  const nextClusters = curStore.faceClusters.map((c) =>
    c.clusterId === cluster.clusterId ? { ...c, excludedAsPasserby: true } : c
  );
  useSaySeeStore.setState({ faceClusters: nextClusters });
  saveCachedOnDeviceFaceClusters(nextClusters, curStore.latestCorpusYear);
  savePassportRegState(nextSt);
}

/** 같은 세션 화면 안에서 방금 [제외]한 카드를 [되돌리기]로 즉시 원복한다 */
export function undoDismissFamilyCandidate(
  cluster: FaceMemberCluster,
  cuts: YearlyFaceBestCut[]
): void {
  const st = loadPassportRegState();
  const undoKeys = new Set(cuts.map((cut) => cutKey(cluster.clusterId, cut)));
  const sig = clusterDismissSignature(cluster);
  const nextSt: PassportRegState = {
    ...st,
    rejectedKeys: st.rejectedKeys.filter((k) => !undoKeys.has(k)),
    dismissedClusterIds: st.dismissedClusterIds.filter((id) => id !== cluster.clusterId),
    dismissedSignatures: sig
      ? (st.dismissedSignatures || []).filter((s) => s !== sig)
      : st.dismissedSignatures || [],
  };

  saveCustomFaceRegistration(cluster.clusterId, { excludedAsPasserby: false });
  const curStore = useSaySeeStore.getState();
  const exists = curStore.faceClusters.some((c) => c.clusterId === cluster.clusterId);
  const nextClusters = exists
    ? curStore.faceClusters.map((c) =>
        c.clusterId === cluster.clusterId ? { ...c, excludedAsPasserby: false } : c
      )
    : [...curStore.faceClusters, { ...cluster, excludedAsPasserby: false }];
  useSaySeeStore.setState({ faceClusters: nextClusters });
  saveCachedOnDeviceFaceClusters(nextClusters, curStore.latestCorpusYear);
  savePassportRegState(nextSt);
}

/** 가족 후보 카드 1건만 즉시 기존 여권(내 얼굴 인식키 · 이미 등록한 가족 얼굴 인식키)에 합쳐서 저장한다 */
export async function mergeFamilyCandidateImmediately(
  sourceCluster: FaceMemberCluster,
  targetClusterId: string,
  acceptedCuts: YearlyFaceBestCut[],
  rejectedCuts: YearlyFaceBestCut[]
): Promise<{ merged: number; targetLabel: string; isSelf: boolean; blockedMessage?: string }> {
  if (!sourceCluster?.clusterId || !targetClusterId || acceptedCuts.length === 0) {
    return { merged: 0, targetLabel: '', isSelf: false };
  }
  const normalizedAccepted: YearlyFaceBestCut[] = acceptedCuts.map((cut) => ({
    ...cut,
    representativePhoto: cut.representativePhoto || sourceCluster.representativePhoto || '',
    boundingBox: cut.boundingBox || sourceCluster.boundingBox,
    cropUrl: cut.cropUrl || cut.avatarUrl || sourceCluster.cropUrl || sourceCluster.avatarUrl || '',
    avatarUrl: cut.avatarUrl || cut.cropUrl || sourceCluster.avatarUrl || sourceCluster.cropUrl || '',
  }));
  const book = loadGhostPassportBook();
  const secSt = loadGhostSecretaryState();
  const nickname = (secSt.nickname || book.self?.nickname || '').trim();
  const savedSelfRealName = (book.self?.realName || '').trim();
  const st = loadPassportRegState();
  const activeSelf = findSelfCluster(st);
  const selfClusterId = activeSelf?.clusterId || st.selfClusterId;
  const isSelf = Boolean(selfClusterId && targetClusterId === selfClusterId);
  const targetCluster = useSaySeeStore
    .getState()
    .faceClusters.find((c) => c.clusterId === targetClusterId);
  const targetLabel = isSelf
    ? savedSelfRealName || nickname || '나'
    : (targetCluster?.registeredName || '').trim();

  const compat = validateClusterMergeCompatibility(sourceCluster, targetCluster, isSelf, targetLabel, st);
  if (!compat.ok) {
    return { merged: 0, targetLabel, isSelf, blockedMessage: compat.message };
  }

  const res = await submitPassportRegistration('family', [
    {
      clusterId: sourceCluster.clusterId,
      acceptedCuts: normalizedAccepted,
      rejectedCuts,
      realName: targetLabel,
      mergeIntoClusterId: targetClusterId,
    },
  ]);
  return { merged: res.merged, targetLabel, isSelf, blockedMessage: res.blockedMessage };
}

export interface PassportPersonSubmission {
  clusterId: string;
  /** 체크된(맞는) 사진 */
  acceptedCuts: YearlyFaceBestCut[];
  /** 체크 해제된(아닌) 사진 */
  rejectedCuts: YearlyFaceBestCut[];
  /** 이름 (본인은 실명 · 가족은 실명, 비워도 됨) */
  realName: string;
  /** 가족 화면에서 '이분 아님'으로 통째로 뺀 경우 */
  dismissPerson?: boolean;
  /** 가족 화면에서 이미 등록된 내 얼굴 인식키 또는 기존 가족 얼굴 인식키으로 합치는 대상 clusterId */
  mergeIntoClusterId?: string;
}

export async function submitPassportRegistration(
  mode: PassportRegMode,
  people: PassportPersonSubmission[]
): Promise<{ registered: number; merged: number; blockedMessage?: string }> {
  const store = useSaySeeStore.getState();
  let st = loadPassportRegState();
  let book = loadGhostPassportBook();
  const secSt = loadGhostSecretaryState();
  const nickname = (secSt.nickname || book.self?.nickname || '').trim();
  const savedSelfRealName = (book.self?.realName || '').trim();
  const activeSelfCluster = findSelfCluster(st);
  if (activeSelfCluster) {
    st = loadPassportRegState();
  }
  const selfClusterId = activeSelfCluster?.clusterId || st.selfClusterId;
  let registered = 0;
  let mergedCount = 0;
  let dismissedCount = 0;
  const registeredNames: string[] = [];
  const mergedNames: string[] = [];

  // 사전 검증: 관계 호칭('엄마·아빠·아드님' 등) 입력 또는 타인 얼굴 오병합 시도가 있으면 스토리지를 오염시키지 않고 즉시 안내 반환!
  for (const p of people) {
    if (p.dismissPerson) continue;
    const rawTrimmed = p.realName.trim();
    if (!p.mergeIntoClusterId && rawTrimmed && isRelationTagOnly(rawTrimmed)) {
      return {
        registered: 0,
        merged: 0,
        blockedMessage: `'${rawTrimmed}' 같은 관계·호칭 대신 실제 이름(실명, 예: 홍길동)으로 입력해 주세요!`,
      };
    }
    if (mode === 'family' && p.acceptedCuts.length > 0) {
      let checkTargetId = (p.mergeIntoClusterId || '').trim();
      if (!checkTargetId && rawTrimmed && !isRelationTagOnly(rawTrimmed)) {
        const lower = rawTrimmed.toLowerCase();
        if (
          selfClusterId &&
          selfClusterId !== p.clusterId &&
          ((savedSelfRealName && savedSelfRealName.toLowerCase() === lower) ||
            (nickname && nickname.toLowerCase() === lower))
        ) {
          checkTargetId = selfClusterId;
        } else {
          const existingFamily = store.faceClusters.find(
            (c) =>
              c.clusterId !== p.clusterId &&
              c.clusterId !== selfClusterId &&
              (c.registeredName || '').trim().toLowerCase() === lower
          );
          if (existingFamily) checkTargetId = existingFamily.clusterId;
        }
      }
      if (checkTargetId && checkTargetId !== p.clusterId) {
        const srcCluster = store.faceClusters.find((c) => c.clusterId === p.clusterId);
        const tgtCluster = store.faceClusters.find((c) => c.clusterId === checkTargetId);
        const isSelfTgt = Boolean(selfClusterId && checkTargetId === selfClusterId);
        const tgtLabel = isSelfTgt
          ? savedSelfRealName || nickname || '나'
          : (tgtCluster?.registeredName || rawTrimmed || '').trim();
        const compat = validateClusterMergeCompatibility(srcCluster, tgtCluster, isSelfTgt, tgtLabel, st);
        if (!compat.ok) {
          return { registered: 0, merged: 0, blockedMessage: compat.message };
        }
      }
    }
  }

  for (const p of people) {
    const confirmedKeys = new Set(st.confirmedKeys);
    const rejectedKeys = new Set(st.rejectedKeys);
    p.rejectedCuts.forEach((cut) => {
      rejectedKeys.add(cutKey(p.clusterId, cut));
      confirmedKeys.delete(cutKey(p.clusterId, cut));
    });
    if (p.dismissPerson) {
      dismissedCount += 1;
      const sourceCluster = useSaySeeStore.getState().faceClusters.find((c) => c.clusterId === p.clusterId);
      const sig = sourceCluster ? clusterDismissSignature(sourceCluster) : '';
      saveCustomFaceRegistration(p.clusterId, { excludedAsPasserby: true });
      const curStore = useSaySeeStore.getState();
      const nextClusters = curStore.faceClusters.map((c) =>
        c.clusterId === p.clusterId ? { ...c, excludedAsPasserby: true } : c
      );
      useSaySeeStore.setState({ faceClusters: nextClusters });
      saveCachedOnDeviceFaceClusters(nextClusters, curStore.latestCorpusYear);
      st = {
        ...st,
        rejectedKeys: Array.from(rejectedKeys),
        dismissedClusterIds: Array.from(new Set([...st.dismissedClusterIds, p.clusterId])),
        dismissedSignatures: sig
          ? Array.from(new Set([...(st.dismissedSignatures || []), sig]))
          : st.dismissedSignatures || [],
      };
      continue;
    }

    const realName = p.realName.trim();
    const safeRealName = realName && !isRelationTagOnly(realName) ? realName : '';

    // 가족 화면에서 [내 얼굴 인식키에 합치기] / [기존 가족 얼굴 인식키에 합치기]를 눌렀거나,
    // 본인(실명·별명) 또는 이미 등록된 가족과 동일한 이름을 직접 입력한 경우 기존 여권으로 통합
    let effectiveMergeTargetId = mode === 'family' ? (p.mergeIntoClusterId || '').trim() : '';
    if (mode === 'family' && !effectiveMergeTargetId && safeRealName) {
      const lower = safeRealName.toLowerCase();
      if (
        selfClusterId &&
        selfClusterId !== p.clusterId &&
        ((savedSelfRealName && savedSelfRealName.toLowerCase() === lower) ||
          (nickname && nickname.toLowerCase() === lower))
      ) {
        effectiveMergeTargetId = selfClusterId;
      } else {
        const existingFamily = useSaySeeStore
          .getState()
          .faceClusters.find(
            (c) =>
              c.clusterId !== p.clusterId &&
              c.clusterId !== selfClusterId &&
              (c.registeredName || '').trim().toLowerCase() === lower
          );
        if (existingFamily) {
          effectiveMergeTargetId = existingFamily.clusterId;
        }
      }
    }

    if (mode === 'family' && effectiveMergeTargetId && effectiveMergeTargetId !== p.clusterId) {
      if (p.acceptedCuts.length === 0) {
        st = {
          ...st,
          confirmedKeys: Array.from(confirmedKeys),
          rejectedKeys: Array.from(rejectedKeys),
        };
        removeCutsFromCluster(
          p.clusterId,
          p.rejectedCuts.map((c) => c.representativePhoto).filter(Boolean)
        );
        continue;
      }

      const isSelfTarget = Boolean(selfClusterId && effectiveMergeTargetId === selfClusterId);
      const targetCluster = useSaySeeStore
        .getState()
        .faceClusters.find((c) => c.clusterId === effectiveMergeTargetId);
      const targetDisplayName = isSelfTarget
        ? savedSelfRealName || nickname || '나'
        : (targetCluster?.registeredName || safeRealName || '').trim();

      const sourceClusterBeforeMerge = useSaySeeStore
        .getState()
        .faceClusters.find((c) => c.clusterId === p.clusterId);
      const sourceSig = sourceClusterBeforeMerge ? clusterDismissSignature(sourceClusterBeforeMerge) : '';
      const normalizedAcceptedCuts: YearlyFaceBestCut[] = p.acceptedCuts.map((ac) => ({
        ...ac,
        representativePhoto: ac.representativePhoto || sourceClusterBeforeMerge?.representativePhoto || '',
        boundingBox: ac.boundingBox || sourceClusterBeforeMerge?.boundingBox,
        cropUrl: ac.cropUrl || ac.avatarUrl || sourceClusterBeforeMerge?.cropUrl || sourceClusterBeforeMerge?.avatarUrl || '',
        avatarUrl: ac.avatarUrl || ac.cropUrl || sourceClusterBeforeMerge?.avatarUrl || sourceClusterBeforeMerge?.cropUrl || '',
      }));

      normalizedAcceptedCuts.forEach((cut) => {
        confirmedKeys.add(cutKey(effectiveMergeTargetId, cut));
        rejectedKeys.delete(cutKey(effectiveMergeTargetId, cut));
      });
      p.rejectedCuts.forEach((cut) => {
        rejectedKeys.add(cutKey(effectiveMergeTargetId, cut));
      });

      const tagsToAdd = isSelfTarget
        ? Array.from(new Set([savedSelfRealName, nickname].filter(Boolean)))
        : targetDisplayName
        ? [targetDisplayName]
        : [];

      const existingSelfCutsBeforeMerge =
        isSelfTarget && targetCluster
          ? confirmedCutsFor(targetCluster, st)
          : Array.isArray(st.confirmedSelfCuts)
          ? st.confirmedSelfCuts
          : [];

      mergeClusterIntoTarget(
        p.clusterId,
        effectiveMergeTargetId,
        normalizedAcceptedCuts,
        p.rejectedCuts.map((c) => c.representativePhoto).filter(Boolean),
        tagsToAdd
      );
      saveCustomFaceRegistration(p.clusterId, { excludedAsPasserby: true });

      let nextConfirmedSelfCuts = st.confirmedSelfCuts;
      if (isSelfTarget) {
        const rejPhotoSet = new Set(p.rejectedCuts.map((c) => c.representativePhoto).filter(Boolean));
        const baseSelfCuts = [
          ...existingSelfCutsBeforeMerge,
          ...(Array.isArray(st.confirmedSelfCuts) ? st.confirmedSelfCuts : []),
        ].filter((c) => c.representativePhoto && !rejPhotoSet.has(c.representativePhoto));
        const seenSelfPhotos = new Set<string>();
        const mergedSelfCuts: YearlyFaceBestCut[] = [];
        for (const c of baseSelfCuts) {
          if (seenSelfPhotos.has(c.representativePhoto)) continue;
          seenSelfPhotos.add(c.representativePhoto);
          mergedSelfCuts.push(c);
        }
        for (const ac of normalizedAcceptedCuts) {
          if (!ac.representativePhoto || seenSelfPhotos.has(ac.representativePhoto)) continue;
          seenSelfPhotos.add(ac.representativePhoto);
          mergedSelfCuts.push(ac);
        }
        const targetSpanYears: 10 | 5 = targetCluster?.timelineBucket?.bucketSpanYears === 5 ? 5 : 10;
        const targetAnchorYear =
          targetCluster?.timelineBucket?.anchorCreationYear ||
          targetCluster?.representativeYear ||
          new Date().getFullYear();
        nextConfirmedSelfCuts = enforceTimelineBucketCap(
          mergedSelfCuts.sort((a, b) => b.year - a.year),
          targetSpanYears,
          targetAnchorYear
        );
      }

      st = {
        ...st,
        selfClusterId: isSelfTarget ? effectiveMergeTargetId : st.selfClusterId,
        confirmedKeys: Array.from(confirmedKeys),
        rejectedKeys: Array.from(rejectedKeys),
        confirmedSelfCuts: nextConfirmedSelfCuts,
        dismissedClusterIds: Array.from(new Set([...st.dismissedClusterIds, p.clusterId])),
        dismissedSignatures: sourceSig
          ? Array.from(new Set([...(st.dismissedSignatures || []), sourceSig]))
          : st.dismissedSignatures || [],
      };
      mergedCount += normalizedAcceptedCuts.length;
      registered += normalizedAcceptedCuts.length;
      if (targetDisplayName && !mergedNames.includes(targetDisplayName)) {
        mergedNames.push(targetDisplayName);
      }
      continue;
    }

    const existingConfirmedForCluster = Array.from(confirmedKeys).filter((k) => k.startsWith(`${p.clusterId}::`));

    // 사진을 모두 체크 해제해 선택된 사진이 0장이고 기존 확정 컷도 0장인 경우: 빈 여권으로 잘못 등록하지 않고 선택 해제만 반영
    if (p.acceptedCuts.length === 0 && existingConfirmedForCluster.length === 0) {
      st = {
        ...st,
        selfClusterId: mode === 'self' && st.selfClusterId === p.clusterId ? undefined : st.selfClusterId,
        confirmedKeys: Array.from(confirmedKeys),
        rejectedKeys: Array.from(rejectedKeys),
      };
      removeCutsFromCluster(
        p.clusterId,
        p.rejectedCuts.map((c) => c.representativePhoto).filter(Boolean)
      );
      continue;
    }

    // 가족 모드에서 이름을 비워 둔 카드는 '이번에는 건너뛰기'로 처리하여 이름 없는 유령 확정(검색 불가·후보 증발)을 원천 차단!
    if (mode === 'family' && !safeRealName) {
      if (p.rejectedCuts.length > 0) {
        st = {
          ...st,
          confirmedKeys: Array.from(confirmedKeys),
          rejectedKeys: Array.from(rejectedKeys),
        };
        removeCutsFromCluster(
          p.clusterId,
          p.rejectedCuts.map((c) => c.representativePhoto).filter(Boolean)
        );
      }
      continue;
    }

    p.acceptedCuts.forEach((cut) => confirmedKeys.add(cutKey(p.clusterId, cut)));
    st = { ...st, confirmedKeys: Array.from(confirmedKeys), rejectedKeys: Array.from(rejectedKeys) };

    // 체크 해제(거절)한 사진을 등록 전에 먼저 얼굴 묶음에서 제외해야 #이름 태그가 잘못 붙지 않는다!
    removeCutsFromCluster(
      p.clusterId,
      p.rejectedCuts.map((c) => c.representativePhoto).filter(Boolean)
    );

    if (mode === 'self') {
      // 공식 여권 이름 = 실명. 실명이 비어 있으면 검색용으로 별명을 임시 키로 쓰되 여권 이름은 비워 둔다.
      const searchKey = safeRealName || nickname;
      if (searchKey) {
        await store.registerFaceMember(p.clusterId, searchKey, '', { silent: true });
      }
      if (nickname && safeRealName && nickname !== safeRealName) {
        // 별명도 roomPersonas.personal 및 사진 태그에 함께 결속하여 실명·별명 어느 쪽으로 검색해도 동일하게 적중 보장
        const curState = useSaySeeStore.getState();
        const nextClustersWithAlias = curState.faceClusters.map((c) =>
          c.clusterId !== p.clusterId
            ? c
            : { ...c, roomPersonas: { ...(c.roomPersonas || {}), 우리집: safeRealName, personal: nickname } }
        );
        useSaySeeStore.setState({ faceClusters: nextClustersWithAlias });
        const cluster = nextClustersWithAlias.find((c) => c.clusterId === p.clusterId);
        addTagToPhotos(cluster?.matchedPhotoFiles || [], `#${nickname}`);
      }
      book = {
        ...book,
        self: {
          isSelf: true,
          nickname: nickname || book.self?.nickname || safeRealName,
          realName: safeRealName || book.self?.realName,
        },
      };
      const rejPhotoSet = new Set(p.rejectedCuts.map((c) => c.representativePhoto).filter(Boolean));
      const prevSelfCuts =
        st.selfClusterId === p.clusterId && Array.isArray(st.confirmedSelfCuts)
          ? st.confirmedSelfCuts.filter((c) => !rejPhotoSet.has(c.representativePhoto))
          : [];
      const seenSelfPhotos = new Set(prevSelfCuts.map((c) => c.representativePhoto).filter(Boolean));
      const mergedSelfCuts = [...prevSelfCuts];
      for (const ac of p.acceptedCuts) {
        if (!ac.representativePhoto || seenSelfPhotos.has(ac.representativePhoto)) continue;
        seenSelfPhotos.add(ac.representativePhoto);
        mergedSelfCuts.push(ac);
      }
      const selfClusterObj = useSaySeeStore.getState().faceClusters.find((c) => c.clusterId === p.clusterId);
      const selfSpanYears: 10 | 5 = selfClusterObj?.timelineBucket?.bucketSpanYears === 5 ? 5 : 10;
      const selfAnchorYear =
        selfClusterObj?.timelineBucket?.anchorCreationYear ||
        selfClusterObj?.representativeYear ||
        new Date().getFullYear();
      const cappedSelfCuts = enforceTimelineBucketCap(
        mergedSelfCuts.sort((a, b) => b.year - a.year),
        selfSpanYears,
        selfAnchorYear
      );
      const allowedSelfKeys = new Set(cappedSelfCuts.map((c) => cutKey(p.clusterId, c)));
      const allowedSelfPhotos = new Set(cappedSelfCuts.map((c) => c.representativePhoto).filter(Boolean));
      st = {
        ...st,
        selfClusterId: p.clusterId,
        confirmedKeys: Array.from(confirmedKeys).filter((k) => {
          if (!k.startsWith(`${p.clusterId}::`)) return true;
          const pPart = k.split('::')[1] || '';
          return allowedSelfKeys.has(k) || (Boolean(pPart) && allowedSelfPhotos.has(pPart));
        }),
        confirmedSelfCuts: cappedSelfCuts,
      };
      registered += p.acceptedCuts.length || (safeRealName ? 1 : 0);
    } else if (p.acceptedCuts.length > 0) {
      if (safeRealName) {
        await store.registerFaceMember(p.clusterId, safeRealName, '', { silent: true });
        book = upsertPassportMember(book, safeRealName);
        if (!registeredNames.includes(safeRealName)) {
          registeredNames.push(safeRealName);
        }
      }
      registered += p.acceptedCuts.length;
    }

    // 등록(서버 재동기화) 이후에도 거절 컷이 다시 살아나지 않도록 한 번 더 클러스터에서 정리
    removeCutsFromCluster(
      p.clusterId,
      p.rejectedCuts.map((c) => c.representativePhoto).filter(Boolean)
    );
  }

  saveGhostPassportBook(book);
  savePassportRegState({ ...st, firstOfferShown: registered > 0 || dismissedCount > 0 ? true : st.firstOfferShown });
  const postRegStore = useSaySeeStore.getState();
  const postSyncedPhotos = syncRegisteredClusterTagsToPhotos(
    postRegStore.faceClusters || [],
    postRegStore.photos || []
  );
  if (postSyncedPhotos !== postRegStore.photos) {
    useSaySeeStore.setState({ photos: postSyncedPhotos });
  }
  saveCachedOnDeviceFaceClusters(postRegStore.faceClusters || [], postRegStore.latestCorpusYear);
  if (registered > 0 || mergedCount > 0) {
    void pushAllRegisteredClustersToCloud();
  }
  if (registered > 0 || dismissedCount > 0) {
    try {
      window.dispatchEvent(
        new CustomEvent(PASSPORT_REG_DONE_EVENT, {
          detail: {
            mode,
            registered,
            mergedCount,
            mergedNames,
            dismissedCount,
            names: registeredNames,
          },
        })
      );
    } catch {
      /* ignore */
    }
  }
  return { registered, merged: mergedCount };
}

/** 본인 얼굴 고르기 (등록 화면 1단계) — 가장 많은 얼굴 외 다른 인물을 골라도 이전 제외/거절 이력에 막히지 않고 즉시 사진 선택 화면으로 진입 */
export function pickSelfCluster(clusterId: string): void {
  const st = loadPassportRegState();
  const nextDismissed = st.dismissedClusterIds.filter((id) => id !== clusterId);
  const target = liveClusters().find((c) => c.clusterId === clusterId);
  let nextRejected = st.rejectedKeys;
  let nextConfirmed = st.confirmedKeys;
  // 이전에 가족 후보에서 [제외]하거나 컷을 모두 빼서 대기 컷이 0장이 된 인물이라도,
  // 유저가 직접 '내 얼굴'로 선택했다면 해당 인물의 거절/이전 가족 등록 키를 풀어 즉시 선택 화면에 띄운다.
  if (target) {
    const tempSt: PassportRegState = { ...st, selfClusterId: clusterId, dismissedClusterIds: nextDismissed };
    if (pendingCutsFor(target, tempSt).length === 0) {
      const prefix = `${clusterId}::`;
      nextRejected = st.rejectedKeys.filter((k) => !k.startsWith(prefix));
      nextConfirmed = st.confirmedKeys.filter((k) => !k.startsWith(prefix));
    }
  }
  savePassportRegState({
    ...st,
    selfClusterId: clusterId,
    dismissedClusterIds: nextDismissed,
    rejectedKeys: nextRejected,
    confirmedKeys: nextConfirmed,
  });
}

/** 본인 얼굴 등록 확정 전 다른 얼굴 후보로 되돌리기 */
export function clearSelfClusterPick(): void {
  const st = loadPassportRegState();
  savePassportRegState({ ...st, selfClusterId: undefined });
}

/** [나와 가족·지인 얼굴 인식키] 탭: 사진 1장 지우기 (지운 사진은 다시 추천하지 않음, 만약 내 얼굴 인식키의 모든 사진을 지웠다면 다시 얼굴을 고를 수 있도록 본인 선택 상태를 초기화) */
export function deletePassportCut(clusterId: string, cut: YearlyFaceBestCut): void {
  const st = loadPassportRegState();
  const selfCluster = findSelfCluster(st);
  const isDeletingSelf =
    clusterId === st.selfClusterId ||
    clusterId === 'self' ||
    (selfCluster !== null && clusterId === selfCluster.clusterId);

  // ⭐️ 삭제 직전 현재 화면에 실제로 표시되고 있던 확정 사진 목록(최대 5장/시기)만 기준으로 삼고,
  //    구버전 스토리지에 숨어 있던 6~15번째 초과/타인 컷이 빈자리를 타고 자동으로 기어 올라오는 버그를 100% 원천 차단!
  const visibleSelfCutsBefore = isDeletingSelf
    ? selfCluster
      ? confirmedCutsFor(selfCluster, st)
      : enforceTimelineBucketCap([...(st.confirmedSelfCuts || [])].sort((a, b) => b.year - a.year), 10)
    : [];

  const k = cutKey(clusterId, cut);
  const photoName = cut.representativePhoto || '';
  const deletedKeySet = new Set<string>([
    k,
    ...(photoName && st.selfClusterId ? [`${st.selfClusterId}::${photoName}`] : []),
    ...(photoName && selfCluster ? [`${selfCluster.clusterId}::${photoName}`] : []),
  ]);

  let nextSelfCuts: YearlyFaceBestCut[];
  let nextConfirmed: string[];
  const extraHiddenRejected: string[] = [];

  if (isDeletingSelf) {
    nextSelfCuts = visibleSelfCutsBefore.filter(
      (yc) => yc.representativePhoto !== photoName && (!photoName ? yc.year !== cut.year : true)
    );
    const remainingAllowedPhotos = new Set(nextSelfCuts.map((yc) => yc.representativePhoto).filter(Boolean));
    const remainingAllowedSuffixes = new Set(
      nextSelfCuts.map((yc) => yc.representativePhoto || `y${yc.year}`).filter(Boolean)
    );
    const selfIdPrefixes = new Set(
      [clusterId, st.selfClusterId, selfCluster?.clusterId].filter(Boolean) as string[]
    );
    nextConfirmed = [];
    for (const x of st.confirmedKeys) {
      const [cid, pPart] = x.split('::');
      if (selfIdPrefixes.has(cid)) {
        if (!deletedKeySet.has(x) && pPart && (remainingAllowedPhotos.has(pPart) || remainingAllowedSuffixes.has(pPart))) {
          nextConfirmed.push(x);
        } else if (pPart) {
          extraHiddenRejected.push(x);
        }
      } else if (!deletedKeySet.has(x)) {
        nextConfirmed.push(x);
      }
    }
  } else {
    // [근본 수정 — 1장 삭제 시 미확정 숨은 컷 2장이 튀어나오거나 가족 전체가 사라지는 버그 동시 차단]:
    // 삭제 직전 화면에 실제로 보이고 있던 확정 컷(visibleFamView.cuts)만 SSOT 기준으로 삼고,
    // 화면에 없던 미확정 서브클러스터 컷(clusterCuts)이 삭제 도중 survivingFamKeys로 강제 승격되는 현상을 100% 차단합니다.
    const curStoreFam = useSaySeeStore.getState();
    const targetFamCluster = (curStoreFam.faceClusters || []).find((c) => c.clusterId === clusterId);
    const targetFamNameKey = (targetFamCluster?.registeredName || '').trim().toLowerCase();
    const sameNameFamClusters = targetFamNameKey
      ? (curStoreFam.faceClusters || []).filter(
          (c) =>
            c.clusterId !== st.selfClusterId &&
            (c.registeredName || '').trim().toLowerCase() === targetFamNameKey
        )
      : targetFamCluster
        ? [targetFamCluster]
        : [];
    const sameNameFamIdSet = new Set<string>(sameNameFamClusters.map((fc) => fc.clusterId));
    sameNameFamIdSet.add(clusterId);

    const visibleFamView = getConfirmedFamilyPassportViews(st).find(
      (v) =>
        v.cluster.clusterId === clusterId ||
        (targetFamNameKey && (v.cluster.registeredName || '').trim().toLowerCase() === targetFamNameKey)
    );
    const visibleFamPhotoSet = new Set<string>(
      (visibleFamView?.cuts || []).map((vc) => vc.representativePhoto).filter(Boolean)
    );

    const survivingFamKeys: string[] = [];
    for (const fc of sameNameFamClusters) {
      const baseCuts = confirmedCutsFor(fc, st);
      // 이미 confirmedKeys가 있는 경우 그 확정 컷만 사용, 비어 있는 경우에도 삭제 직전 화면에 실제로 보이던 사진(visibleFamPhotoSet)에 속한 컷만 인정!
      const effectiveCuts =
        baseCuts.length > 0
          ? baseCuts
          : visibleFamPhotoSet.size > 0
            ? clusterCuts(fc).filter((yc) => Boolean(yc.representativePhoto) && visibleFamPhotoSet.has(yc.representativePhoto))
            : [];
      for (const yc of effectiveCuts) {
        const isDeletedOne = photoName
          ? yc.representativePhoto === photoName
          : yc.year === cut.year &&
            (cut.avatarUrl ? yc.avatarUrl === cut.avatarUrl : true) &&
            (cut.cropUrl ? yc.cropUrl === cut.cropUrl : true);
        if (isDeletedOne) {
          deletedKeySet.add(cutKey(fc.clusterId, yc));
        } else {
          survivingFamKeys.push(cutKey(fc.clusterId, yc));
        }
      }
      if (photoName) {
        deletedKeySet.add(`${fc.clusterId}::${photoName}`);
      }
    }
    const survivingFamKeySet = new Set(survivingFamKeys);
    const otherConfirmed = st.confirmedKeys.filter((x) => {
      if (deletedKeySet.has(x)) return false;
      const cid = x.split('::')[0];
      if (sameNameFamIdSet.has(cid)) {
        return survivingFamKeySet.has(x);
      }
      return true;
    });
    nextConfirmed = Array.from(new Set([...otherConfirmed, ...survivingFamKeys]));
    nextSelfCuts = (st.confirmedSelfCuts || []).filter(
      (yc) => yc.representativePhoto !== photoName || (!photoName && yc.year !== cut.year)
    );
  }

  const nextRejected = Array.from(
    new Set([
      ...st.rejectedKeys,
      ...Array.from(deletedKeySet),
      ...extraHiddenRejected,
    ])
  );

  const remainingSelfConfirmed = isDeletingSelf
    ? nextSelfCuts.length
    : nextConfirmed.filter((x) => st.selfClusterId && x.startsWith(`${st.selfClusterId}::`)).length +
      nextSelfCuts.length;
  const shouldResetSelfPick = isDeletingSelf && remainingSelfConfirmed === 0;
  if (shouldResetSelfPick) {
    try {
      sessionStorage.removeItem('ghosti_passport_offered_this_session');
    } catch {
      /* ignore */
    }
  }
  savePassportRegState({
    ...st,
    selfClusterId: shouldResetSelfPick ? undefined : st.selfClusterId,
    firstOfferShown: shouldResetSelfPick ? false : st.firstOfferShown,
    confirmedKeys: nextConfirmed,
    confirmedSelfCuts: shouldResetSelfPick ? [] : nextSelfCuts,
    rejectedKeys: nextRejected,
  });
  if (cut.representativePhoto) {
    removeCutsFromCluster(clusterId, [cut.representativePhoto]);
    if (isDeletingSelf && selfCluster && selfCluster.clusterId !== clusterId) {
      removeCutsFromCluster(selfCluster.clusterId, [cut.representativePhoto]);
    }
    // 같은 이름으로 병합된 가족 서브 클러스터에 해당 사진이 있는 경우 그 1장만 함께 제거
    if (!isDeletingSelf) {
      const curStoreNow = useSaySeeStore.getState();
      const baseFam = (curStoreNow.faceClusters || []).find((c) => c.clusterId === clusterId);
      const baseFamName = (baseFam?.registeredName || '').trim().toLowerCase();
      if (baseFamName) {
        for (const fc of curStoreNow.faceClusters || []) {
          if (
            fc.clusterId !== clusterId &&
            (fc.registeredName || '').trim().toLowerCase() === baseFamName
          ) {
            removeCutsFromCluster(fc.clusterId, [cut.representativePhoto]);
          }
        }
      }
    }
    // 숨어 있던 초과 잉여 컷들도 클러스터에서 함께 정리하여 재등장 원천 차단 (본인 삭제 시에만 본인 클러스터에 적용)
    if (isDeletingSelf && extraHiddenRejected.length > 0) {
      const hiddenPhotos = extraHiddenRejected.map((rk) => rk.split('::')[1]).filter(Boolean);
      removeCutsFromCluster(selfCluster?.clusterId || clusterId, hiddenPhotos);
    }
  }
  if (!isDeletingSelf) {
    const curStore = useSaySeeStore.getState();
    const famTarget = curStore.faceClusters.find((c) => c.clusterId === clusterId);
    const oldFamName = (famTarget?.registeredName || '').trim();
    const oldFamNameKey = oldFamName.toLowerCase();
    const targetFamClusterIds = new Set<string>(
      oldFamNameKey
        ? (curStore.faceClusters || [])
            .filter(
              (c) =>
                c.clusterId !== st.selfClusterId &&
                (c.registeredName || '').trim().toLowerCase() === oldFamNameKey
            )
            .map((c) => c.clusterId)
        : [clusterId]
    );
    const remainingFamConfirmed = nextConfirmed.filter((x) => {
      const cid = x.split('::')[0];
      return targetFamClusterIds.has(cid);
    }).length;
    // [근본 수정]: clusterCuts()는 yearlyBestCuts가 0장이어도 representativePhoto로 1장을 fallback 반환하므로
    // remainingClusterCuts === 0 조건에 의존하면 1장짜리 가족 삭제가 영구 실패함!
    // 화면에 남아있는 확정 컷(remainingFamConfirmed)이 0장이 되면 즉시 해당 가족 등록을 완전 해제한다.
    if (remainingFamConfirmed === 0) {
      const clearedClusters = curStore.faceClusters.map((c) => {
        if (!targetFamClusterIds.has(c.clusterId)) return c;
        if (oldFamName) {
          stripTagFromPhotos(c.matchedPhotoFiles || [], `#${oldFamName}`);
        }
        saveCustomFaceRegistration(c.clusterId, { registeredName: '', excludedAsPasserby: false });
        return { ...c, registeredName: '', roomPersonas: {}, yearlyBestCuts: [] };
      });
      useSaySeeStore.setState({ faceClusters: clearedClusters });
      saveCachedOnDeviceFaceClusters(clearedClusters, curStore.latestCorpusYear);
      // [근본 수정]: 삭제된 가족 이름의 태그(#이름 / ontologyPrimaryTags)가 전체 사진 배열에 단 1건도 남지 않도록 전수 소거
      if (oldFamName) {
        const hashTag = `#${oldFamName}`;
        const curPhotosAll = useSaySeeStore.getState().photos || [];
        const cleanedPhotos = curPhotosAll.map((p) => {
          const hasTag = (p.tags || []).includes(hashTag);
          const hasOnt = (p.ontologyPrimaryTags || []).includes(oldFamName);
          if (!hasTag && !hasOnt) return p;
          return {
            ...p,
            tags: (p.tags || []).filter((t) => t !== hashTag),
            ontologyPrimaryTags: (p.ontologyPrimaryTags || []).filter((t) => t !== oldFamName),
          };
        });
        useSaySeeStore.setState({ photos: cleanedPhotos });
      }
      if (oldFamNameKey) {
        const book = loadGhostPassportBook();
        const nextMembers = (book.members || []).filter(
          (m) => (m.realName || '').trim().toLowerCase() !== oldFamNameKey
        );
        if (nextMembers.length !== (book.members || []).length) {
          saveGhostPassportBook({ ...book, members: nextMembers });
        }
      }
      // [근본 수정]: 독립 귀신검색창(Ctrl+0)이나 새로고침 시 로컬 캐시(CLOUD_PASSPORT_VECTOR_CACHE_KEY) 및
      // 클라우드(Supabase ghost_passports)에서 삭제된 가족이 부활하지 않도록 즉시 DELETE 동기화한다.
      const ownerEmailDel = useSaySeeStore.getState().merlinAuth?.email || '';
      if (oldFamName) {
        removeCachedCloudPassportByName(oldFamName);
        void deleteGhostPassportMemberFromCloud(ownerEmailDel, oldFamName);
      }
      if (ownerEmailDel) {
        const remainingNamed = clearedClusters
          .filter((c) => !c.excludedAsPasserby && Boolean((c.registeredName || '').trim()))
          .map((c) => ({
            name: (c.registeredName || '').trim(),
            seedVecPreview: c.seedVecPreview,
            avatarUrl: c.avatarUrl,
            cropUrl: c.cropUrl,
          }));
        void pushGhostPassportsToCloud(
          ownerEmailDel,
          useSaySeeStore.getState().layout === 'mobile' ? 'mobile' : 'pc',
          buildPassportExtrasFromClusters(remainingNamed)
        );
      }
    }
  }
  const latestAfterDel = useSaySeeStore.getState();
  const syncedAfterDel = syncRegisteredClusterTagsToPhotos(latestAfterDel.faceClusters || [], latestAfterDel.photos || []);
  if (syncedAfterDel !== latestAfterDel.photos) {
    useSaySeeStore.setState({ photos: syncedAfterDel });
  }
}

/** 프로필 ➔ 여권: 이름(실명) 수정 — 별명은 그대로 함께 묶임 */
export async function updateSelfPassportRealName(realName: string): Promise<void> {
  const clean = realName.trim();
  if (!clean || isRelationTagOnly(clean)) return;
  const book = loadGhostPassportBook();
  const nickname = (loadGhostSecretaryState().nickname || book.self?.nickname || clean).trim();
  saveGhostPassportBook({ ...book, self: { isSelf: true, nickname, realName: clean } });
  const st = loadPassportRegState();
  if (st.selfClusterId) {
    await useSaySeeStore.getState().registerFaceMember(st.selfClusterId, clean, '', { silent: true });
    if (nickname && nickname !== clean) {
      const curState = useSaySeeStore.getState();
      const nextClustersWithAlias = curState.faceClusters.map((c) =>
        c.clusterId !== st.selfClusterId
          ? c
          : { ...c, roomPersonas: { ...(c.roomPersonas || {}), 우리집: clean, personal: nickname } }
      );
      useSaySeeStore.setState({ faceClusters: nextClustersWithAlias });
      const cluster = nextClustersWithAlias.find((c) => c.clusterId === st.selfClusterId);
      addTagToPhotos(cluster?.matchedPhotoFiles || [], `#${nickname}`);
    }
  }
  const ownerEmail = useSaySeeStore.getState().merlinAuth?.email || '';
  if (ownerEmail) {
    const selfCluster = st.selfClusterId
      ? useSaySeeStore.getState().faceClusters.find((c) => c.clusterId === st.selfClusterId)
      : undefined;
    void pushGhostPassportsToCloud(
      ownerEmail,
      useSaySeeStore.getState().layout === 'mobile' ? 'mobile' : 'pc',
      selfCluster
        ? buildPassportExtrasFromClusters([
            {
              name: clean,
              seedVecPreview: selfCluster.seedVecPreview,
              avatarUrl: selfCluster.avatarUrl,
              cropUrl: selfCluster.cropUrl,
            },
          ])
        : {}
    );
  }
}
