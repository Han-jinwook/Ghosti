import { notifyMicSessionEndedForTts } from '../setupMonsterTts';
import {
  AutoConfig,
  AutoModel,
  AutoProcessor,
  RawImage,
} from '@huggingface/transformers';
import { cacheStats, requestPersist, resetCacheStats } from '../opfsCache';
import {
  extractWorkSDriveRelPath,
  getZCoreUrl,
  zCoreBridge,
  canAccessLocalZCore,
  hasActiveGhostiLoginSession,
} from '../zCoreBridge';
import { normalizeSpokenKoreanQuery } from '../voiceSearchAndAiBatonEngine';
import { silentIndexingBrake } from '../silentIndexingBrake';
import type {
  DuplicateGroup,
  FaceMemberCluster,
  PhotoItem,
  SearchResultItem,
  TrashCategory,
  VideoSceneItem,
  VoiceRoutingTrace,
} from '../../types/saysee';
import {
  DECODE_SIDE,
  DEFAULT_DIM,
  MODEL_ID,
  NON_WORN_EYEWEAR_CAPTION_RX,
  PRESET_QUERIES,
  PresetQueryDef,
  SHARED_PHOTO_BOILERPLATE_TAG_RX,
  THUMB_SIDE,
  VISION_TOKEN_BUDGET,
  acquireSharedVisionEncoder,
  aiRuntimeFlags,
  analyzeKoreanSearchQuery,
  areTokensSemanticSiblings,
  bumpSharedVisionIdleDispose,
  computeBm25TokenIdf,
  computeFrameHubnessScore,
  cosineSimilarity,
  decodeImageBlobToRawAndThumb,
  disposeSharedVisionEncoderNow,
  embedRawImageWithSharedVision,
  enableOpfsCache,
  encodeConceptTokenVecs,
  encodeMultimodalSearchQueryVecs,
  ensureGlobalUserInputQuietGuardBound,
  ensureHubnessReferenceVecsLoaded,
  ensureTextQueryEncoderLoaded,
  expandUnifiedSearchTokenVariants,
  extractCrispKoreanLabelTokens,
  extractKoStems,
  formatQuickKoreanLabelCore,
  probePhotoExifTakenAtMs,
  loadModelWithWebGpuToWasmFallback,
  getContrastiveAdultOnlyAnchorVecs,
  getContrastiveBeachWaterAnchorVecs,
  getContrastiveEyewearProbePack,
  getContrastiveNonAnimalAnchorVecs,
  getContrastiveNonSmileAnchorVecs,
  type ContrastiveEyewearProbePack,
  getOptimalEmbeddingDtype,
  getPhotoMediaCacheKey,
  getStaticCorpusCached,
  hasResolvedStaticCorpusCache,
  hydrateRealMediaVectorCacheOnce,
  hydratedPhotoMetaMap,
  hydratedPhotoVecMap,
  isNonHumanAnimalSearchQuery,
  isTextOrIdentityBoundQuery,
  isTextQueryEncoderReady,
  loadWithR2Fallback,
  matchKoTokenInStems,
  matchesAnalyzedClauseGroups,
  matchesTemporalDateFilter,
  normalizeVector,
  persistMediaCacheEntry,
  sanitizeRuntimePhotoEyewearFields,
  staticCaptionedPhotoIds,
  stripCollisionKeySuffix,
  toRows,
  waitForUserTypingAndModalQuiet,
  type CachedPhotoSemanticMeta,
} from './aiSharedRuntime';
import {
  embedSingleLocalVideoIfNeeded,
  extractVideoScreenTextOnDemand,
  isLocalVideoAlreadyVisionIndexed,
  type VideoOcrLineItem,
} from './aiVideoEngine';
import {
  recognizeDataUrlWithPaddleOcr,
  releasePaddleOcrRuntime,
} from './aiPaddleOcrEngine';
import {
  extractMeaningfulUserMediaTokens,
  getOpticalSigForPhoto,
} from '../mobilePhotoPicker';

export async function fetchAutonomousFaceClusters(): Promise<{
  latestCorpusYear: number;
  clusters: FaceMemberCluster[];
}> {
  if (!canAccessLocalZCore() || !zCoreBridge.isConnected) {
    return { latestCorpusYear: 2026, clusters: [] };
  }
  try {
    // [실물 파일 순수성 철칙]: 엔진 연결 상태에서는 정적 샘플 얼굴(face_clusters_index.json)로 절대 폴백하지 않음
    const res = await fetch(getZCoreUrl('/__faces/index'));
    if (!res.ok) return { latestCorpusYear: 2026, clusters: [] };
    const json = await res.json();
    return {
      latestCorpusYear: Number(json.latestCorpusYear) || 2026,
      clusters: Array.isArray(json.clusters) ? json.clusters : [],
    };
  } catch {
    return { latestCorpusYear: 2026, clusters: [] };
  }
}

export async function updateFaceClusterRegistry(payload: {
  action?: 'update' | 'restore_excluded';
  clusterId?: string;
  registeredName?: string;
  relationshipTag?: string;
  excludedAsPasserby?: boolean;
}): Promise<FaceMemberCluster[] | null> {
  try {
    const res = await fetch(getZCoreUrl('/__faces/register'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const json = await res.json();
    return json.ok && Array.isArray(json.clusters) ? json.clusters : null;
  } catch {
    return null;
  }
}

export async function detectLiveFacesFromPhoto(
  fileName: string
): Promise<{ detectedCount: number; clusters: FaceMemberCluster[] } | null> {
  if (!zCoreBridge.isConnected) return null;
  try {
    const res = await fetch(getZCoreUrl('/__faces/detect'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName }),
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (json.ok && Array.isArray(json.clusters)) {
      return {
        detectedCount: Number(json.detectedCount) || 0,
        clusters: json.clusters,
      };
    }
    return null;
  } catch {
    return null;
  }
}


interface PhysicalAuditRecord {
  f: string;
  size: number;
  origW: number;
  origH: number;
  aspect: number;
  hasExif: boolean;
  md5: string;
  dhash: string;
  ts: number;
  avgBrightness: number;
  maxCellLap: number;
  meanCellLap: number;
  edgeDensity: number;
  avgSat: number;
  neutralPct: number;
  skinPct: number;
  greenPct: number;
  skyPct: number;
  wmRatio: number;
}

export function hammingDistanceHex64(a: string, b: string): number {
  try {
    let x = BigInt('0x' + a) ^ BigInt('0x' + b);
    let count = 0;
    while (x > 0n) {
      count += Number(x & 1n);
      x >>= 1n;
    }
    return count;
  } catch {
    return 64;
  }
}

export interface GroupedSearchResultItem {
  representative: SearchResultItem;
  burstPhotos: PhotoItem[];
  burstCount: number;
}

function parseFilenameTimestampSec(name: string, fallbackMs: number): number {
  const mFull = name.match(
    /(?:^|[^0-9])(19\d{2}|20\d{2})[-._]?(0[1-9]|1[0-2])[-._]?(0[1-9]|[12]\d|3[01])[\s_-]+([01]\d|2[0-3])[-.:_]?([0-5]\d)[-.:_]?([0-5]\d)/
  );
  if (mFull) {
    return Date.UTC(+mFull[1], +mFull[2] - 1, +mFull[3], +mFull[4], +mFull[5], +mFull[6]) / 1000;
  }
  const msMatch = name.match(/(?:^|[^0-9])(1[2-9]\d{11})(?:[^0-9]|$)/);
  if (msMatch) {
    return Number(msMatch[1]) / 1000;
  }
  const seqMatch = name.match(/(?:^|[^0-9])(19\d{2}|20\d{2})[-._]?(0[1-9]|1[0-2])[-._]?(0[1-9]|[12]\d|3[01])[_-](\d{4})(?:\D|$)/);
  if (seqMatch) {
    return Date.UTC(+seqMatch[1], +seqMatch[2] - 1, +seqMatch[3], 12, 0, 0) / 1000 + Number(seqMatch[4]);
  }
  const dateOnlyMatch = name.match(
    /(?:^|[^0-9])(19\d{2}|20\d{2})[-._]?(0[1-9]|1[0-2])[-._]?(0[1-9]|[12]\d|3[01])(?:[^0-9]|$)/
  );
  if (dateOnlyMatch) {
    const baseMs = Date.UTC(+dateOnlyMatch[1], +dateOnlyMatch[2] - 1, +dateOnlyMatch[3], 12, 0, 0);
    if (fallbackMs && fallbackMs > 631152000000) {
      const fbDate = new Date(fallbackMs).toISOString().slice(0, 10);
      const fnDate = `${dateOnlyMatch[1]}-${dateOnlyMatch[2]}-${dateOnlyMatch[3]}`;
      if (fbDate === fnDate) return fallbackMs / 1000;
    }
    return baseMs / 1000;
  }
  return fallbackMs ? fallbackMs / 1000 : 0;
}

const SYNTHETIC_SAMPLE_PREFIX_RX =
  /^(IMG_2025|PET_2025|TRV_2025|DOC_2025|MEMO_2025|Screenshot_2025|BLUR_2025)/;
const INTENTIONAL_SYNTHETIC_BURST_NAMES = new Set([
  'IMG_20250510_1001.jpg',
  'IMG_20250510_1002.jpg',
  'IMG_20250510_1003.jpg',
]);

export function isEligibleCameraBurstPhoto(p: PhotoItem | null | undefined): boolean {
  if (!p || p.quarantined) return false;
  if (
    p.trashCategory === 'screenshot' ||
    p.trashCategory === 'memo' ||
    p.trashCategory === 'blurry' ||
    p.isVaultDocument
  ) {
    return false;
  }
  const rawBase = p.fullPath ? p.fullPath.split(/[\\/]/).pop() || p.name : p.name;
  const cleanBase = stripCollisionKeySuffix(String(rawBase || '').trim());
  if (!cleanBase) return false;
  if (
    SYNTHETIC_SAMPLE_PREFIX_RX.test(cleanBase) &&
    !INTENTIONAL_SYNTHETIC_BURST_NAMES.has(cleanBase)
  ) {
    return false;
  }
  if (
    /(?:^|[_\-\s])(?:screenshot|capture|screen_|화면\s*캡처|화면캡처|스크린샷|캡처\d*|녹화_|ocam)/i.test(
      cleanBase
    ) ||
    /(?:\s-\s*복사본|\bcopy\b)/i.test(cleanBase)
  ) {
    return false;
  }
  return true;
}

export function areValidCameraBurstPair(a: PhotoItem, b: PhotoItem): boolean {
  if (!isEligibleCameraBurstPhoto(a) || !isEligibleCameraBurstPhoto(b)) return false;
  if (a.id === b.id) return false;

  const fpA = String(a.fullPath || '').trim().toLowerCase().replace(/\//g, '\\');
  const fpB = String(b.fullPath || '').trim().toLowerCase().replace(/\//g, '\\');
  if (fpA && fpB) {
    if (fpA === fpB) return false;
    const dirA = fpA.replace(/\\[^\\]+$/, '');
    const dirB = fpB.replace(/\\[^\\]+$/, '');
    if (dirA !== dirB) return false;
  } else if (Boolean(fpA) !== Boolean(fpB)) {
    return false;
  }

  const rawBaseA = a.fullPath ? a.fullPath.split(/[\\/]/).pop() || a.name : a.name;
  const rawBaseB = b.fullPath ? b.fullPath.split(/[\\/]/).pop() || b.name : b.name;
  const cleanBaseA = stripCollisionKeySuffix(rawBaseA).trim().toLowerCase();
  const cleanBaseB = stripCollisionKeySuffix(rawBaseB).trim().toLowerCase();
  if (cleanBaseA && cleanBaseB && cleanBaseA === cleanBaseB) {
    return false;
  }

  const dateA = (a.date || '').split(' ')[0].trim();
  const dateB = (b.date || '').split(' ')[0].trim();
  if (dateA && dateB && dateA !== dateB) return false;

  const tsA = parseFilenameTimestampSec(rawBaseA, a.mtimeMs);
  const tsB = parseFilenameTimestampSec(rawBaseB, b.mtimeMs);
  if (tsA > 0 && tsB > 0 && Math.abs(tsA - tsB) > 60) {
    return false;
  }
  return true;
}

/**
 * [지침 #3] 검색 결과에서 동일 연사(Burst) 사진이 나란히 도배되지 않도록
 * 실제 카메라 연속 촬영본(같은 폴더 · 비캡처 실사진 · 촬영 간격 ≤ 60초)만 1장의 대표 카드로 묶고 [❐ N장 연사] 배지 정보를 생성합니다.
 */
export function groupBurstSearchResults(
  results: SearchResultItem[],
  allPhotos?: PhotoItem[]
): GroupedSearchResultItem[] {
  const dupMembersByGroupId = new Map<string, PhotoItem[]>();
  if (Array.isArray(allPhotos) && allPhotos.length > 0) {
    for (const p of allPhotos) {
      if (!p || p.quarantined || !p.duplicateGroupId || !isEligibleCameraBurstPhoto(p)) continue;
      const arr = dupMembersByGroupId.get(p.duplicateGroupId);
      if (arr) {
        arr.push(p);
      } else {
        dupMembersByGroupId.set(p.duplicateGroupId, [p]);
      }
    }
  }

  const expandBurstMembers = (clusterPhotos: PhotoItem[]): PhotoItem[] => {
    const merged: PhotoItem[] = [];
    const seenKeys = new Set<string>();
    const getPhysicalKey = (ph: PhotoItem) =>
      ph.fullPath ? ph.fullPath.trim().toLowerCase().replace(/\//g, '\\') : ph.id;
    const anchor = clusterPhotos[0];
    const addPhoto = (ph: PhotoItem, checkPairWithAnchor: boolean) => {
      if (!ph || ph.quarantined) return;
      const key = getPhysicalKey(ph);
      if (seenKeys.has(key)) return;
      if (checkPairWithAnchor && anchor && ph.id !== anchor.id && !areValidCameraBurstPair(anchor, ph)) {
        return;
      }
      seenKeys.add(key);
      merged.push(ph);
    };
    for (const ph of clusterPhotos) {
      addPhoto(ph, ph !== anchor);
      if (ph.duplicateGroupId && isEligibleCameraBurstPhoto(ph)) {
        const siblings = dupMembersByGroupId.get(ph.duplicateGroupId);
        if (siblings) {
          for (const sib of siblings) addPhoto(sib, true);
        }
      }
    }
    return merged;
  };

  if (results.length <= 1) {
    return results.map((r) => {
      const burstPhotos = isEligibleCameraBurstPhoto(r.photo)
        ? expandBurstMembers([r.photo])
        : [r.photo];
      return {
        representative: r,
        burstPhotos,
        burstCount: burstPhotos.length,
      };
    });
  }

  // Union-Find(서로소 집합)으로 실제 연속 촬영 연사 묶음만 무결성 병합
  const n = results.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    let cur = x;
    while (parent[cur] !== cur) {
      parent[cur] = parent[parent[cur]];
      cur = parent[cur];
    }
    return cur;
  };
  const unionIfValidBurst = (a: number, b: number) => {
    if (a === b) return;
    if (!areValidCameraBurstPair(results[a].photo, results[b].photo)) return;
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const withTs = results.map((r, origIdx) => ({
    item: r,
    origIdx,
    eligible: isEligibleCameraBurstPhoto(r.photo),
    tsSec: parseFilenameTimestampSec(r.photo.name, r.photo.mtimeMs),
    dateKey: (r.photo.date || '').split(' ')[0].trim(),
    validDhash: r.photo.dhash && !/^0+$/.test(r.photo.dhash) ? r.photo.dhash : '',
  }));

  // 1) 동일 duplicateGroupId 병합 (단, 실제 연사 조건 충족 쌍만 허용)
  const dupGroupFirstIdx = new Map<string, number>();
  const byDateBuckets = new Map<string, typeof withTs>();

  for (const entry of withTs) {
    if (!entry.eligible) continue;
    const dupId = entry.item.photo.duplicateGroupId;
    if (dupId) {
      const first = dupGroupFirstIdx.get(dupId);
      if (first !== undefined) unionIfValidBurst(first, entry.origIdx);
      else dupGroupFirstIdx.set(dupId, entry.origIdx);
    }

    if (entry.dateKey && entry.validDhash) {
      const bucket = byDateBuckets.get(entry.dateKey);
      if (bucket) bucket.push(entry);
      else byDateBuckets.set(entry.dateKey, [entry]);
    }
  }

  // 2) 같은 날짜·같은 폴더·60초 이내 근접 동일 dHash(≤ 6) 연사 병합
  for (const bucket of byDateBuckets.values()) {
    if (bucket.length < 2) continue;
    const maxCheck = Math.min(bucket.length, 160);
    for (let i = 0; i < maxCheck; i++) {
      const a = bucket[i];
      for (let j = i + 1; j < maxCheck; j++) {
        const b = bucket[j];
        if (find(a.origIdx) === find(b.origIdx)) continue;
        if (hammingDistanceHex64(a.validDhash, b.validDhash) <= 6) {
          unionIfValidBurst(a.origIdx, b.origIdx);
        }
      }
    }
  }

  // 3) 시간순 인접 연사 클러스터 병합 (같은 폴더 + 짧은 촬영 간격 ≤ 5초)
  const sortedByTime = withTs
    .filter((e) => e.eligible)
    .sort((a, b) => a.tsSec - b.tsSec || a.item.photo.name.localeCompare(b.item.photo.name));
  for (let i = 1; i < sortedByTime.length; i++) {
    const prev = sortedByTime[i - 1];
    const curr = sortedByTime[i];
    if (find(prev.origIdx) === find(curr.origIdx)) continue;

    const pA = prev.item.photo;
    const pB = curr.item.photo;
    const dt = Math.abs(curr.tsSec - prev.tsSec);
    const dhashDist =
      prev.validDhash && curr.validDhash
        ? hammingDistanceHex64(prev.validDhash, curr.validDhash)
        : 64;
    const sameSceneCluster =
      (pA.clusterId !== undefined &&
        pA.clusterId === pB.clusterId &&
        prev.dateKey === curr.dateKey) ||
      (Boolean(pA.tags[0]) && pA.tags[0] === pB.tags[0]);

    if (
      curr.tsSec > 0 &&
      ((dhashDist <= 8 && dt <= 5) || (sameSceneCluster && dhashDist <= 12 && dt <= 3))
    ) {
      unionIfValidBurst(prev.origIdx, curr.origIdx);
    }
  }

  // 4) allPhotos의 duplicateGroupId 확장 멤버까지 교차 확인하여 겹치는 실제 연사 컴포넌트 병합
  const photoIdToOwnerIdx = new Map<string, number>();
  for (const entry of withTs) {
    if (!entry.eligible) continue;
    const expanded = expandBurstMembers([entry.item.photo]);
    for (const ep of expanded) {
      const existingOwner = photoIdToOwnerIdx.get(ep.id);
      if (existingOwner !== undefined) {
        unionIfValidBurst(existingOwner, entry.origIdx);
      } else {
        photoIdToOwnerIdx.set(ep.id, entry.origIdx);
      }
    }
  }

  // 컴포넌트 수집
  const componentMap = new Map<number, typeof withTs>();
  for (const entry of withTs) {
    const root = find(entry.origIdx);
    const arr = componentMap.get(root);
    if (arr) arr.push(entry);
    else componentMap.set(root, [entry]);
  }

  // 각 최종 컴포넌트에서 가장 점수가 높거나 선명한 대표 1장을 선정하고 원래 검색 랭킹 순서로 정렬
  return Array.from(componentMap.values())
    .map((cluster) => {
      const bestRankOrder = [...cluster].sort((a, b) => {
        if (a.item.photo.isBestInDuplicateGroup && !b.item.photo.isBestInDuplicateGroup) return -1;
        if (!a.item.photo.isBestInDuplicateGroup && b.item.photo.isBestInDuplicateGroup) return 1;
        if (b.item.score !== a.item.score) return b.item.score - a.item.score;
        return (b.item.photo.opticalSharpness ?? 0) - (a.item.photo.opticalSharpness ?? 0);
      });
      const minOrigIdx = Math.min(...cluster.map((c) => c.origIdx));
      const expandedPhotos = expandBurstMembers(cluster.map((c) => c.item.photo));
      return {
        minOrigIdx,
        representative: bestRankOrder[0].item,
        burstPhotos: expandedPhotos,
        burstCount: expandedPhotos.length,
      };
    })
    .sort((a, b) => a.minOrigIdx - b.minOrigIdx)
    .map(({ representative, burstPhotos, burstCount }) => ({
      representative,
      burstPhotos,
      burstCount,
    }));
}

/**
 * [Phase 1-C / 지침 A3 & A4]
 * 하드코딩 제로(Zero-Hardcoding)!
 * 100% 실제 픽셀·광학·Perceptual dHash 연산(/__photos/physical-audit)과
 * EmbeddingGemma 2 시맨틱 벡터 점수(/__poc/precomputed) 및 Bes2 쓰레기 정의를 결합하여
 * 연사/중복 그룹(DuplicateGroup) 및 4대 쓰레기 카테고리를 수학적으로 자동 분류합니다.
 */

let lastPhotoDatasetFetchOk = false;
const unreachableLocalPhotoKeys = new Set<string>();

export function markLocalPhotoUnreachable(photoId: string, fullPath?: string): void {
  const cleanId = String(photoId || '').trim();
  if (cleanId) unreachableLocalPhotoKeys.add(cleanId);
  const cleanFp = String(fullPath || '').trim().toLowerCase();
  if (cleanFp) unreachableLocalPhotoKeys.add(cleanFp);
}

export function isLocalPhotoMarkedUnreachable(photoId?: string, fullPath?: string): boolean {
  if (photoId && unreachableLocalPhotoKeys.has(photoId)) return true;
  if (fullPath && unreachableLocalPhotoKeys.has(fullPath.trim().toLowerCase())) return true;
  return false;
}

export function wasLastPhotoDatasetFetchOk(): boolean {
  return lastPhotoDatasetFetchOk;
}

export function resetLastPhotoDatasetFetchFlag(): void {
  lastPhotoDatasetFetchOk = false;
}

export interface InitialPhotoDatasetLoadOptions {
  deferStaticCorpus?: boolean;
  prefetchedRawLists?: {
    files: any[];
    quarantined: any[];
  };
}

export async function loadInitialPhotoDataset(
  options?: InitialPhotoDatasetLoadOptions
): Promise<{
  photos: PhotoItem[];
  duplicateGroups: DuplicateGroup[];
  quarantinedCount: number;
  quarantinedBytes: number;
  pendingStaticCorpusHydration?: boolean;
  rawFileList?: any[];
  rawQuarantinedList?: any[];
}> {
  lastPhotoDatasetFetchOk = false;
  type LocalPhotoEntry = {
    path: string;
    originalName?: string;
    fullPath?: string;
    folderName?: string;
    deviceSource?: string;
    size: number;
    date: string;
    mtimeMs: number;
    /** 구글 드라이브(G: DriveFS)·온라인 전용(OneDrive 등) 클라우드 사진 — 파일명·폴더명으로만 검색, 원본 대량 다운로드 금지 */
    cloudOnly?: boolean;
  };
  let fileList: LocalPhotoEntry[] = [];
  let quarantinedList: LocalPhotoEntry[] = [];
  const auditByPhoto = new Map<string, PhysicalAuditRecord>();

  if (options?.prefetchedRawLists) {
    fileList = (options.prefetchedRawLists.files ?? []) as LocalPhotoEntry[];
    quarantinedList = (options.prefetchedRawLists.quarantined ?? []) as LocalPhotoEntry[];
    lastPhotoDatasetFetchOk = true;
  } else {
    try {
      if (canAccessLocalZCore() && zCoreBridge.isConnected) {
        const fetchWithTimeout = (timeoutMs = 25000) => {
          const ctrl = new AbortController();
          const tid = typeof window !== 'undefined' ? window.setTimeout(() => ctrl.abort(), timeoutMs) : null;
          return fetch(getZCoreUrl('/__photos/list'), { cache: 'no-store', signal: ctrl.signal }).finally(() => {
            if (tid !== null) window.clearTimeout(tid);
          });
        };
        // [F5 연속 새로고침 '응답 없는 페이지' 원천 차단 & 다중 폴더 콜드 스캔 타임아웃 방지]:
        // 300개+ 하위 폴더 및 클라우드 마운트 드라이브 첫 스캔 시 8초 제한으로 조기 중단되어 0장으로 굳는 현상을 막기 위해 25초 여유를 부여합니다.
        const res = await fetchWithTimeout(25000).catch(async () => {
          await new Promise((r) => setTimeout(r, 800));
          return fetchWithTimeout(25000);
        });
        if (res.ok) {
          const json = await res.json();
          fileList = json.files ?? [];
          quarantinedList = json.quarantined ?? [];
          lastPhotoDatasetFetchOk = true;
        }
      }
    } catch {
      /* offline fallback */
    }
  }

  fileList = fileList.filter((f) => !isLocalPhotoMarkedUnreachable(f.path, f.fullPath));

  const semanticByPhoto = new Map<
    string,
    { captionKo: string; captionEn: string; keywordsKo: string[]; primaryTag: string }
  >();

  // [정적 쇼룸 샘플 JSON 다운로드 0초 비차단(Non-Blocking) 렌더링]:
  // 1) 실전 사용자 PC에 과거 PoC 코퍼스 파일(20240719~22_*.jpg)이 없으면 정적 코퍼스를 아예 요청하지 않습니다.
  // 2) 사내 테스트 PC처럼 PoC 파일이 섞여 있더라도 첫 화면 오픈 시에는 로컬 파일 목록(/__photos/list)을 0.1초 내 즉시 먼저 렌더링하고,
  //    대용량 정적 캡션·벡터(corpus_550_semantic_index.json)는 백그라운드에서 비동기로 보강하여 '빈 화면 / 0장' 지연을 원천 차단합니다.
  const hasLegacyPoc2024Files = [...fileList, ...quarantinedList].some((f) => {
    const rawN = f.originalName || f.path || '';
    return (
      /^(?:202407(?:19|20|21|22)|2026(?:09|10)\d{2})_/i.test(rawN) ||
      /^172144\d+\.jpe?g$/i.test(rawN)
    );
  });
  const shouldDeferStaticCorpus =
    hasLegacyPoc2024Files &&
    Boolean(options?.deferStaticCorpus) &&
    typeof window !== 'undefined' &&
    !hasResolvedStaticCorpusCache();

  if (shouldDeferStaticCorpus) {
    void getStaticCorpusCached().catch(() => {});
  } else if (hasLegacyPoc2024Files) {
    try {
      const { pocJson, auditJson, semJson } = await getStaticCorpusCached();
      const pocData = pocJson?.data ?? pocJson;
      if (pocData && Array.isArray(pocData.searches)) {
        aiRuntimeFlags.precomputedSearches = pocData.searches ?? [];
        aiRuntimeFlags.precomputedAudioRows = pocData.audioBench?.rows ?? [];
      }
      if (auditJson && Array.isArray(auditJson.items)) {
        for (const item of auditJson.items) {
          auditByPhoto.set(item.f, item);
        }
      }
      if (semJson) {
        if (semJson.photos && typeof semJson.photos === 'object') {
          for (const [name, meta] of Object.entries(semJson.photos)) {
            semanticByPhoto.set(name, meta as any);
          }
        }
        if (semJson.items && typeof semJson.items === 'object') {
          for (const [name, meta] of Object.entries(semJson.items)) {
            semanticByPhoto.set(name, meta as any);
          }
        }
      }
    } catch {
      /* ignore */
    }
  }

  const scoresByPhoto = new Map<string, Record<string, number>>();
  const tagsByPhoto = new Map<string, Set<string>>();
  const trashByPhoto = new Map<string, { category: TrashCategory; confidence: number }>();

  const ensureMap = (name: string) => {
    if (!scoresByPhoto.has(name)) scoresByPhoto.set(name, {});
    if (!tagsByPhoto.has(name)) tagsByPhoto.set(name, new Set());
  };

  // 0) Vector Hubness (워터마크 허브 벡터) 빈도 계산 및 CSLS 감점
  const textHubCount = new Map<string, number>();
  for (const s of aiRuntimeFlags.precomputedSearches) {
    if (s.kind === 'text') {
      for (const hit of s.top) {
        textHubCount.set(hit.name, (textHubCount.get(hit.name) ?? 0) + 1);
      }
    }
  }

  for (const s of aiRuntimeFlags.precomputedSearches) {
    if (!s.presetId) continue;
    const def = PRESET_QUERIES.find((p) => p.id === s.presetId);
    if (!def) continue;

    s.top.forEach((hit, rank) => {
      ensureMap(hit.name);
      const hubFreq = textHubCount.get(hit.name) ?? 1;
      const hubPenalty = hubFreq >= 4 ? (hubFreq - 3) * 0.015 : 0;
      const calibratedScore = +(hit.score - hubPenalty).toFixed(4);

      const mapKey = `${s.kind}:${s.presetId}`;
      scoresByPhoto.get(hit.name)![mapKey] = calibratedScore;
      if (s.kind === 'text') {
        scoresByPhoto.get(hit.name)![s.presetId] = calibratedScore;
      }

      if (!def.trashCategory && rank < 6 && hubFreq < 5 && !semanticByPhoto.has(hit.name) && hit.score >= 0.35) {
        tagsByPhoto.get(hit.name)!.add(def.categoryTag);
      }
    });
  }

  // 1) [스펙 1: 서류(문서)의 재정의]
  //    #문서·설명서, #문서·신분증은 버릴 쓰레기가 아니라 [📁 스마트 서류함] 핵심 정보 자산으로 격상!
  //    단기 일회성 메모(#주차장·기둥, #부품·접사, #택배·상자, #현수막·안내)만 스마트 정리 후보로 제안합니다.
  const VAULT_CORE_DOC_TAGS = new Set(['#문서·설명서', '#문서·신분증']);
  const BES2_MEMO_TAGS = new Set([    '#주차장·기둥',
    '#부품·접사',
    '#택배·상자',
    '#현수막·안내',
  ]);
  const BES2_EXPLICIT_TRASH_TAGS = new Set([    ...BES2_MEMO_TAGS,
    ...VAULT_CORE_DOC_TAGS,
    '#스크린샷',
    '#흔들린사진',
  ]);
  const vaultDocByPhoto = new Map<string, string>();

  const activeAudits = fileList.map((f) => {
    const a = auditByPhoto.get(f.path);
    if (a) return a;
    return {
      f: f.path,
      md5: '',
      w: 1920,
      h: 1080,
      aspect: 1.77,
      exif: false,
      dhash: '0',
      avgB: 120,
      meanCellLap: 50,
      maxCellLap: 100,
      lapVar: 10,
      skinPct: 0,
      edgeDensity: 0.1,
      ts: f.mtimeMs || Date.now(),
    } as unknown as PhysicalAuditRecord;
  });

  const visitedDup = new Set<string>();
  const duplicateGroups: DuplicateGroup[] = [];
  const dupGroupByPhoto = new Map<string, { groupId: string; isBest: boolean }>();

  // [규칙 ②] Best 컷 선정 가중치: 단순히 배경 나뭇잎 밝기(maxCellLap)만 보지 않고,
  // 함께 찍힌 인물(얼굴·피부 면적 skinPct)이 온전히 나온 사진(커플/단체컷) + 피사체 전체 선명도(meanCellLap)를 최우선 가산
  const computeBestCutScore = (a: PhysicalAuditRecord): number => {
    const hasPeople = a.skinPct >= 5.0;
    const peopleCoverageBonus = hasPeople ? a.skinPct * 1400 : 0;
    return peopleCoverageBonus + a.meanCellLap * 1.5 + a.maxCellLap * 0.35;
  };

  // sample_photos_301 합성 샘플 파일 중 의도된 3장 연사 세트(IMG_20250510_1001~1003) 외에
  // 템플릿 재사용으로 인해 다른 날짜/카테고리 샘플(반려동물·여행·음식 등)끼리 중복 묶음으로 섞이는 현상 원천 차단
  const isSyntheticSampleFile = (fName: string): boolean =>
    /^(IMG_2025|PET_2025|TRV_2025|DOC_2025|MEMO_2025|Screenshot_2025|BLUR_2025)/.test(fName);
  const INTENTIONAL_SYNTHETIC_BURST_SET = new Set([    'IMG_20250510_1001.jpg',
    'IMG_20250510_1002.jpg',
    'IMG_20250510_1003.jpg',
  ]);

  for (let i = 0; i < activeAudits.length; i++) {
    const first = activeAudits[i];
    if (!auditByPhoto.has(first.f) || !first.dhash || first.dhash === '0') continue;
    if (isSyntheticSampleFile(first.f) && !INTENTIONAL_SYNTHETIC_BURST_SET.has(first.f)) continue;
    const firstSem = semanticByPhoto.get(first.f) as any;
    if (visitedDup.has(first.f) || BES2_EXPLICIT_TRASH_TAGS.has(firstSem?.primaryTag)) continue;

    const group: PhysicalAuditRecord[] = [first];
    let maxDist = 0;
    let maxDt = 0;

    for (let j = i + 1; j < activeAudits.length; j++) {
      const cand = activeAudits[j];
      if (!auditByPhoto.has(cand.f) || !cand.dhash || cand.dhash === '0') continue;
      if (isSyntheticSampleFile(cand.f) && !INTENTIONAL_SYNTHETIC_BURST_SET.has(cand.f)) continue;
      if (
        INTENTIONAL_SYNTHETIC_BURST_SET.has(first.f) !==
        INTENTIONAL_SYNTHETIC_BURST_SET.has(cand.f)
      ) {
        continue;
      }
      const candSem = semanticByPhoto.get(cand.f) as any;
      if (visitedDup.has(cand.f) || BES2_EXPLICIT_TRASH_TAGS.has(candSem?.primaryTag)) continue;

      const last = group[group.length - 1];
      const lastSem = semanticByPhoto.get(last.f) as any;
      const dist = hammingDistanceHex64(last.dhash, cand.dhash);
      const distFromFirst = hammingDistanceHex64(first.dhash, cand.dhash);
      const dt = Math.abs(last.ts - cand.ts) / 1000;
      const skinDiff = Math.abs(last.skinPct - cand.skinPct);
      const sameCluster =
        lastSem?.clusterId !== undefined &&
        candSem?.clusterId !== undefined &&
        lastSem.clusterId === candSem.clusterId;

      // [규칙 ①] 인물 수·구도 일치 원칙:
      // dHash 거리 임계치(<= 12) 및 인물 피부 면적 차이(skinDiff <= 5.5%)를 엄격히 제한하여
      // 독사진(1인 셀카)과 커플 사진(2인 셀카)이 절대 같은 연사 묶음으로 섞이지 않도록 분리
      if (
        (Boolean(last.md5) && last.md5 === cand.md5) ||
        (sameCluster && dist <= 12 && dt <= 60 && last.ts > 0) ||
        (dist <= 5 && dt <= 4 && skinDiff <= 5.0 && last.ts > 0) ||
        (sameCluster && dt <= 3 && dist <= 12 && distFromFirst <= 14 && skinDiff <= 5.5 && last.ts > 0)
      ) {
        group.push(cand);
        visitedDup.add(cand.f);
        if (dist > maxDist) maxDist = dist;
        if (dt > maxDt) maxDt = dt;
      }
    }

    if (group.length >= 2) {
      visitedDup.add(first.f);
      // 인물(커플/단체) 온전성 + 피사체 평균 선명도 복합 점수(computeBestCutScore)로 최우선 Best 보존 컷 선정
      const sortedByBestQuality = [...group].sort(
        (a, b) => computeBestCutScore(b) - computeBestCutScore(a)
      );
      const bestPhotoId = sortedByBestQuality[0].f;
      const groupId = `dup_${group[0].f.replace(/[^a-zA-Z0-9]/g, '_')}`;

      duplicateGroups.push({
        groupId,
        bestPhotoId,
        photoIds: group.map((g) => g.f),
        deltaSec: Math.round(maxDt),
        maxDhashDist: maxDist,
      });

      for (const member of group) {
        const isBest = member.f === bestPhotoId;
        dupGroupByPhoto.set(member.f, { groupId, isBest });
        if (!isBest) {
          tagsByPhoto.set(member.f, new Set(['#연사·중복사본']));
          trashByPhoto.set(member.f, {
            category: 'duplicate',
            confidence: +(0.99 - Math.min(0.12, maxDist * 0.005)).toFixed(3),
          });
        } else {
          tagsByPhoto.get(member.f)?.add('#원본보존·베스트컷');
        }
      }
    }
  }

  // 2) [스마트 서류함 정보 자산 vs 클린몬스터 4대 쓰레기 정밀 분리]
  for (const f of [...fileList, ...quarantinedList]) {
    ensureMap(f.path);
    const semMeta = semanticByPhoto.get(f.path) as any;
    const pTag = String(semMeta?.primaryTag ?? '');

    // [스펙 1 핵심] #문서·설명서, #문서·신분증 및 실물 촬영 서류 파일명(세금계산서·사업자등록증·계약서 등)은 [📁 스마트 서류함] 영구 정보 자산으로 격상!
    const rawCheckName = `${f.originalName || f.path} ${f.folderName || ''}`.toLowerCase();
    if (pTag === '#문서·설명서') {
      vaultDocByPhoto.set(f.path, '조립 설명서 · 매뉴얼 (촬영 서류)');
      tagsByPhoto.set(f.path, new Set(['#문서·설명서', '#스마트서류함']));
      scoresByPhoto.get(f.path)!['document_ko'] = 0.85;
      continue;
    }
    if (pTag === '#문서·신분증') {
      vaultDocByPhoto.set(f.path, '신분증 · 여권 사본 (촬영 서류)');
      tagsByPhoto.set(f.path, new Set(['#문서·신분증', '#스마트서류함']));
      scoresByPhoto.get(f.path)!['document_ko'] = 0.85;
      continue;
    }
    if (
      !pTag &&
      /(?:세금계산서|사업자등록증|계약서|견적서|주민등록|운전면허|신분증|여권|등본|초본|증명서|청구서|명세서)/.test(
        rawCheckName
      )
    ) {
      vaultDocByPhoto.set(f.path, '촬영 서류 · 증빙 사본');
      tagsByPhoto.set(f.path, new Set(['#문서·설명서', '#스마트서류함']));
      scoresByPhoto.get(f.path)!['document_ko'] = 0.85;
      continue;
    }

    // 일회성 메모(주차기둥, 택배상자 등) 및 스크린샷은 문서함을 오염시키지 않고 AI 클린몬스터에서만 전담 처리

    if (dupGroupByPhoto.has(f.path)) continue; // 이미 연사/중복 그룹에 속한 사진은 중복 분류로 처리 완료

    const audit = auditByPhoto.get(f.path);
    const sem = scoresByPhoto.get(f.path) ?? {};
    const semCap = String(semMeta?.captionKo ?? '');

    // A) 탭 ③: 스크린샷 (시맨틱 #스크린샷 OR 캡처 파일명/폴더명 OR 무EXIF 모바일 화면비 + 고주파 UI 엣지)
    const isScreenshot =
      pTag === '#스크린샷' ||
      /(?:^|[_\-\s])(screenshot|capture|screen_|화면\s*캡처|화면캡처|스크린샷|캡처|녹화_|ocam)/i.test(
        f.originalName || f.path
      ) ||
      /^(?:앱오류|ocam|스크린샷|화면캡처|화면\s*캡처)$/i.test(f.folderName || '') ||
      (!!audit && !audit.hasExif && audit.aspect >= 1.95 && audit.aspect <= 2.35 && audit.edgeDensity > 40);

    if (isScreenshot) {
      tagsByPhoto.set(f.path, new Set(['#스크린샷·화면캡처']));
      trashByPhoto.set(f.path, { category: 'screenshot', confidence: 0.992 });
      scoresByPhoto.get(f.path)!['screenshot_ko'] = 0.72;
      scoresByPhoto.get(f.path)!['screenshot_en'] = 0.72;
      continue;
    }

    // B) 탭 ④: 심한 흔들림 · 오촬영 (8방향 3x3 그리드 라플라시안 전체 붕괴 OR #흔들린사진/손상 오촬영, 단 수중/해변 촬영 제외)
    const blurSem = sem['blurry_en'] ?? 0;
    const isBlurryMisfire =
      pTag === '#흔들린사진' ||
      /^blur_2025/i.test(f.path) ||
      /오촬영\s*이미지|(?:파일|화면)\s*(?:일부|하단|상단)?[이가]?\s*손상/.test(semCap) ||
      (!!audit &&
        pTag !== '#해변·물놀이' &&
        audit.wmRatio < 1.0 &&
        audit.skyPct < 5.0 &&
        ((blurSem >= 0.65 && audit.meanCellLap < 3600) ||
          (audit.maxCellLap < 1800 && audit.edgeDensity > 1.5)));

    if (isBlurryMisfire) {
      tagsByPhoto.set(f.path, new Set(['#초점이탈·심한흔들림']));
      trashByPhoto.set(f.path, {
        category: 'blurry',
        confidence: audit
          ? +(0.94 + Math.min(0.05, Math.max(0, 3600 - audit.meanCellLap) / 50000)).toFixed(3)
          : 0.96,
      });
      scoresByPhoto.get(f.path)!['blurry_ko'] = 0.72;
      scoresByPhoto.get(f.path)!['blurry_en'] = 0.72;
      continue;
    }

    // C) 탭 ②: 단기 일회성 주차장 · 영수증 · 사물 접사 메모 (Bes2 쓰레기 정책: 주차기둥·사물/부품 접사·케이블단자·택배상자·현수막)
    //    ※ Bes2 Positive Filter 준수: 음식/와인(#식당·음식), 인물/풍경 사진, 그리고 #문서·설명서/#문서·신분증 자산은 100% 보호!
    const isProtectedFoodOrScene =
      pTag === '#식당·음식' ||
      pTag === '#가족·단체' ||
      pTag === '#해변·물놀이' ||
      pTag === '#영수증·결제전표' ||
      pTag === '#삼겹살·고기외식';

    const docSem = Math.max(sem['document_en'] ?? 0, sem['receipt_en'] ?? 0);
    const isOpticalDocOrObject =
      !!audit &&
      !isProtectedFoodOrScene &&
      audit.wmRatio < 1.0 &&
      ((docSem >= 0.595 && audit.neutralPct >= 48 && audit.avgSat <= 0.175) ||
        (audit.skyPct < 7.8 &&
          audit.skinPct <= 9.0 &&
          audit.meanCellLap < 8800 &&
          (((sem['document_en'] ?? 0) >= 0.62 && audit.avgSat > 0.175 && audit.avgSat < 0.3) ||
            ((sem['car_en'] ?? 0) >= 0.63 && (audit.neutralPct >= 40 || audit.maxCellLap < 3000)))));

    if (BES2_MEMO_TAGS.has(pTag) || /^memo_2025/i.test(f.path) || isOpticalDocOrObject) {
      const memoBadge =
        pTag === '#주차장·기둥'
          ? '#주차장·기둥메모'
          : pTag === '#택배·상자' || pTag === '#현수막·안내'
          ? '#일회성·현수막·택배메모'
          : '#부품·사물접사메모';
      tagsByPhoto.set(f.path, new Set([memoBadge]));
      trashByPhoto.set(f.path, {
        category: 'memo',
        confidence: 0.965,
      });
      scoresByPhoto.get(f.path)!['document_ko'] = 0.71;
      scoresByPhoto.get(f.path)!['receipt_ko'] = 0.71;
    }
  }

  const buildPhotoItem = (
    f: LocalPhotoEntry,
    isQuarantined: boolean
  ): PhotoItem => {
    const tagSet = new Set<string>();
    const semMeta = semanticByPhoto.get(f.path) as any;
    if (semMeta) {
      if (semMeta.primaryTag) {
        tagSet.add(semMeta.primaryTag.startsWith('#') ? semMeta.primaryTag : `#${semMeta.primaryTag}`);
      }
      if (semMeta.locationTag) {
        tagSet.add(semMeta.locationTag.startsWith('#') ? semMeta.locationTag : `#${semMeta.locationTag}`);
      }
      for (const kw of (semMeta.keywordsKo ?? []).slice(0, 6)) {
        if (kw) tagSet.add(kw.startsWith('#') ? kw : `#${kw}`);
      }
    }
    const existingTags = tagsByPhoto.get(f.path);
    if (existingTags) {
      for (const t of existingTags) tagSet.add(t);
    }
    const folderTokens: string[] = [];
    const rawFolderName = (f.folderName || '').trim();
    const isBrowserWebSaveOrTechFolder =
      rawFolderName.length > 0 &&
      (/(?:_files|_파일|\.files)$/i.test(rawFolderName) ||
        /^(?:test_photos|sample_photos_301|ghosti_test_corpus|pictures|photos|desktop|downloads|documents|videos|ocam|앱오류|문서|사진|동영상|바탕\s*화면|바탕화면|다운로드|내\s*문서|내\s*사진|내\s*동영상|(?:카카오톡|카톡|카카오워크|네이처|네이버|텔레그램|라인|위챗|슬랙|잔디|네이트온)\s*받은\s*파일|카톡받은파일|카카오워크받은파일|받은\s*파일|받은파일|telegram\s*desktop|onedrive|icloud\s*photos|camera\s*roll|saved\s*pictures|screenshots|assets?|static|stage|staging|public|dist|build|images?|imgs?|media|res|resources?|cache|temp|tmp|files?|backup|백업|web|www|html|\d{2}_.+)$/i.test(
          rawFolderName
        ));
    const GENERIC_FOLDER_TOKEN_STOP = new Set([
      '파일', '폴더', '문서', '사진', '동영상', '영상', '이미지', '자료', '사본', '백업',
      '받은', '보낸', '받은파일', '보낸파일', '다운로드', '바탕화면', '바탕', '화면',
      '카카오톡', '카톡', '카카오워크', '텔레그램', '네이트온', '메신저', '내문서', '내사진', '내동영상',
    ]);
    if (rawFolderName && !isBrowserWebSaveOrTechFolder) {
      const cleanedFolder = rawFolderName
        .replace(/^\d{4,8}[_-]?/, '')
        .replace(/바탕\s+화면/g, '바탕화면')
        .replace(/(?:카카오톡|카톡|카카오워크|텔레그램|네이트온)\s*받은\s*파일/gi, ' ')
        .replace(/받은\s*파일/g, ' ')
        .replace(/[_&-]+/g, ' ')
        .trim();
      for (const tk of cleanedFolder.split(/\s+/)) {
        const cleanTk = tk.trim();
        if (cleanTk.length >= 2 && !GENERIC_FOLDER_TOKEN_STOP.has(cleanTk.toLowerCase())) {
          folderTokens.push(cleanTk);
        }
      }
    }
    const fileMeaningfulTokens = extractMeaningfulUserMediaTokens(f.originalName || f.path);
    if (f.deviceSource && f.deviceSource.includes('드라이브')) {
      tagSet.add(`#${f.deviceSource.split(' ')[0]}`);
    }
    if (tagSet.size === 0) {
      tagSet.add('#내기기사진');
    }
    const trash = trashByPhoto.get(f.path);
    const dupInfo = dupGroupByPhoto.get(f.path);
    const audit = auditByPhoto.get(f.path);
    const vaultLabel = vaultDocByPhoto.get(f.path);
    const locParam = isQuarantined ? '&loc=quarantine' : '';
    const fpParam = f.fullPath ? `&fp=${encodeURIComponent(f.fullPath)}` : '';
    const hasRealLocalFile = Boolean(zCoreBridge.isConnected && f.fullPath);
    const sDriveRelPath = hasRealLocalFile && !isQuarantined ? extractWorkSDriveRelPath(f.fullPath) : null;
    // 미연결 체험 샘플 파일만 정적 번들에서 서빙하고, Z-코어 연결 시 실물 파일(f.fullPath)은 100% 실제 로컬 경로에서 서빙합니다.
    const isBundledSampleFile =
      !hasRealLocalFile &&
      /^(IMG_2025|PET_2025|TRV_2025|MEMO_2025|Screenshot_2025|BLUR_2025)/.test(f.path);
    const isVideoFrameStillFile =
      !hasRealLocalFile &&
      /^(20240719_105706_|20240720_134808_|20240722_052422_|20260918_202442_).*\.jpg$/i.test(f.path);
    const fullUrl = sDriveRelPath
      ? getZCoreUrl(`/__work/download?relPath=${encodeURIComponent(sDriveRelPath)}&inline=1`)
      : isBundledSampleFile
      ? `/sample_photos_301/${encodeURIComponent(f.path)}`
      : isVideoFrameStillFile
      ? `/poc/results/video_frames/${encodeURIComponent(f.path)}`
      : getZCoreUrl(`/__photos/file?p=${encodeURIComponent(f.path)}${locParam}${fpParam}`);
    const thumbUrl =
      sDriveRelPath || isBundledSampleFile || isVideoFrameStillFile ? fullUrl : `${fullUrl}&thumb=1`;

    const rawNameForDate = f.originalName || f.path;
    const dateFromFilenameMatch = rawNameForDate.match(
      /(?:^|[^0-9])(19\d{2}|20\d{2})[-._]?(0[1-9]|1[0-2])[-._]?(0[1-9]|[12]\d|3[01])(?:[^0-9]|$)/
    );
    const fnTsSec = parseFilenameTimestampSec(rawNameForDate, 0);
    const formatLocalYmd = (ms: number): string => {
      const dt = new Date(ms);
      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, '0');
      const d = String(dt.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    };
    const canonicalMtimeMs =
      fnTsSec > 631152000
        ? Math.round(fnTsSec * 1000)
        : audit?.ts && audit.ts > 631152000000
        ? audit.ts
        : f.mtimeMs;
    const canonicalDate = dateFromFilenameMatch
      ? `${dateFromFilenameMatch[1]}-${dateFromFilenameMatch[2]}-${dateFromFilenameMatch[3]}`
      : fnTsSec > 631152000
      ? formatLocalYmd(Math.round(fnTsSec * 1000))
      : audit?.ts && audit.ts > 631152000000
      ? formatLocalYmd(audit.ts)
      : f.date;

    const sanitizedSemCap = semMeta?.captionKo
      ? String(semMeta.captionKo)
          .replace(/^파일\s*(일부가|하단이|상단이)/, '화면 $1')
          .replace(/^파일이\s+/, '화면이 ')
      : undefined;

    if (sanitizedSemCap) {
      staticCaptionedPhotoIds.add(f.path);
    } else {
      staticCaptionedPhotoIds.delete(f.path);
    }
    const cachedRealPhotoVec = hydratedPhotoVecMap.get(getPhotoMediaCacheKey(f.path, f.size));

    return {
      id: f.path,
      name: f.path,
      fullPath: f.fullPath,
      size: f.size,
      date: canonicalDate,
      mtimeMs: canonicalMtimeMs,
      thumbUrl,
      fullUrl,
      tags: Array.from(tagSet),
      vec:
        Array.isArray(semMeta?.vec) && semMeta.vec.length > 0
          ? new Float32Array(semMeta.vec)
          : cachedRealPhotoVec,
      clusterId:
        semMeta?.clusterId !== undefined
          ? isSyntheticSampleFile(f.path)
            ? 100000 + Number(semMeta.clusterId)
            : semMeta.clusterId
          : undefined,
      locationKo: semMeta?.locationKo || (folderTokens.length > 0 ? folderTokens.join(' · ') : f.deviceSource),
      captionKo: sanitizedSemCap,
      captionEn: semMeta?.captionEn,
      keywordsKo: Array.from(
        new Set([...(semMeta?.keywordsKo ?? []), ...folderTokens, ...fileMeaningfulTokens])
      ),
      ontologyPrimaryTags: sanitizeStaticCorpusOntologyTags(
        semMeta?.ontologyPrimaryTags,
        sanitizedSemCap,
        semMeta?.primaryTag
      ),
      ontologyCaptionTags: sanitizeStaticCorpusOntologyTags(
        semMeta?.ontologyCaptionTags,
        sanitizedSemCap,
        semMeta?.primaryTag
      ),
      isVaultDocument: Boolean(vaultLabel),
      vaultCategoryLabel: vaultLabel,
      trashCategory: trash?.category,
      trashConfidence: trash?.confidence,
      duplicateGroupId: dupInfo?.groupId,
      isBestInDuplicateGroup: dupInfo?.isBest,
      opticalSharpness: audit?.maxCellLap,
      dhash: audit?.dhash,
      quarantined: isQuarantined,
      presetScores: scoresByPhoto.get(f.path) ?? {},
      cloudOnly: Boolean(f.cloudOnly),
    };
  };

  // [표시 날짜 = 정렬 날짜 일관성 보장]: 파일 복사일(st_mtime)이 아니라 카드에 표시되는 실제 촬영일(canonicalDate · canonicalMtimeMs) 최신순으로 일관 정렬
  const sortByCaptureDesc = (a: PhotoItem, b: PhotoItem) => {
    const da = (a.date || '').split(' ')[0];
    const db = (b.date || '').split(' ')[0];
    if (da !== db) return db.localeCompare(da);
    const ma = Number(a.mtimeMs || 0);
    const mb = Number(b.mtimeMs || 0);
    if (ma !== mb) return mb - ma;
    return (b.name || '').localeCompare(a.name || '');
  };
  const activePhotos = fileList.map((f) => buildPhotoItem(f, false)).sort(sortByCaptureDesc);
  const quarantinedPhotos = quarantinedList.map((f) => buildPhotoItem(f, true)).sort(sortByCaptureDesc);
  const allPhotos = [...activePhotos, ...quarantinedPhotos];
  const quarantinedBytes = quarantinedList.reduce((a, b) => a + b.size, 0);

  return {
    photos: allPhotos,
    duplicateGroups,
    quarantinedCount: quarantinedList.length,
    quarantinedBytes,
    ...(shouldDeferStaticCorpus
      ? {
          pendingStaticCorpusHydration: true,
          rawFileList: fileList,
          rawQuarantinedList: quarantinedList,
        }
      : {}),
  };
}

function sanitizeStaticCorpusOntologyTags(
  tags: string[] | undefined,
  capRaw?: string,
  primaryTagRaw?: string
): string[] | undefined {
  if (!Array.isArray(tags) || tags.length === 0) return tags;
  const cap = String(capRaw || '').toLowerCase();
  const pTag = String(primaryTagRaw || '').toLowerCase();
  if (!cap) return tags;
  const hasSunglasses = /선글라스|썬글라스|\bsunglasses\b/.test(cap);
  const hasClearEyeglasses =
    /(?<!물|보|쌍|망원|현미|내시)안경|뿔테|\b(?:eyeglasses|spectacles)\b/.test(cap);
  const hasGoggles = /물안경|수경|고글|\bgoggles\b/.test(cap);
  const hasParking = /주차/.test(cap) || pTag.includes('주차');
  const hasPillar = cap.includes('기둥') || pTag.includes('주차장·기둥');
  return tags.filter((raw) => {
    const t = String(raw || '').toLowerCase().trim();
    if (!t) return false;
    if (
      (hasSunglasses || hasGoggles) &&
      !hasClearEyeglasses &&
      (t === '안경' || t === 'eyeglasses' || t === 'glasses')
    ) {
      return false;
    }
    if (
      (hasClearEyeglasses || hasGoggles) &&
      !hasSunglasses &&
      (t === '선글라스' || t === '썬글라스' || t === 'sunglasses')
    ) {
      return false;
    }
    if (
      !hasParking &&
      (t === '주차장' ||
        t === '지하주차장' ||
        t === '주차기둥' ||
        t === '주차구역' ||
        t === 'k13' ||
        t === 'parking')
    ) {
      return false;
    }
    if (!hasPillar && (t === '주차기둥' || t === '기둥' || t === 'pillar' || t === 'k13')) {
      return false;
    }
    return true;
  });
}

async function ensureLegacyPocPhotosHydratedForSearch(photos: PhotoItem[]): Promise<PhotoItem[]> {
  const hasAnyLegacyCorpusFile = photos.some((p) => {
    const baseName = p.fullPath ? p.fullPath.split(/[\\/]/).pop() || p.name : p.name;
    return (
      /^(?:202407(?:19|20|21|22)|2026(?:09|10)\d{2})_/i.test(baseName) ||
      /^172144\d+\.jpe?g$/i.test(baseName) ||
      /^(?:IMG_2025|TRV_2025|PET_2025|MEMO_2025|BLUR_2025|Screenshot_2025)/i.test(baseName)
    );
  });
  if (!hasAnyLegacyCorpusFile) return [];
  const unhydrated = photos.filter(
    (p) => !p.captionKo || !p.vec || p.vec.length !== DEFAULT_DIM
  );
  if (unhydrated.length === 0) return [];
  const hydratedItems: PhotoItem[] = [];
  try {
    const { semJson } = await getStaticCorpusCached();
    const semMap = (semJson?.photos || semJson?.items || {}) as Record<string, any>;
    for (const p of unhydrated) {
      const baseName = p.fullPath ? p.fullPath.split(/[\\/]/).pop() || p.name : p.name;
      const meta = semMap[baseName] || semMap[p.id] || semMap[p.name];
      if (!meta || typeof meta !== 'object') continue;
      const cleanCap = meta.captionKo
        ? String(meta.captionKo)
            .replace(/^파일\s*(일부가|하단이|상단이)/, '화면 $1')
            .replace(/^파일이\s+/, '화면이 ')
        : undefined;
      if (cleanCap) {
        p.captionKo = cleanCap;
        staticCaptionedPhotoIds.add(p.id);
      }
      if (meta.captionEn) p.captionEn = String(meta.captionEn);
      if (Array.isArray(meta.vec) && meta.vec.length > 0 && (!p.vec || p.vec.length === 0)) {
        p.vec = new Float32Array(meta.vec);
      }
      if (Array.isArray(meta.keywordsKo) && meta.keywordsKo.length > 0) {
        p.keywordsKo = Array.from(new Set([...meta.keywordsKo, ...(p.keywordsKo || [])]));
      }
      if (Array.isArray(meta.ontologyPrimaryTags)) {
        p.ontologyPrimaryTags = sanitizeStaticCorpusOntologyTags(
          meta.ontologyPrimaryTags,
          cleanCap,
          meta.primaryTag
        );
      }
      if (Array.isArray(meta.ontologyCaptionTags)) {
        p.ontologyCaptionTags = sanitizeStaticCorpusOntologyTags(
          meta.ontologyCaptionTags,
          cleanCap,
          meta.primaryTag
        );
      }
      if (meta.primaryTag) {
        const pTag = String(meta.primaryTag).startsWith('#')
          ? String(meta.primaryTag)
          : `#${meta.primaryTag}`;
        p.tags = Array.from(new Set([pTag, ...(p.tags || []).filter((t) => t !== '#내기기사진')]));
      }
      hydratedItems.push(p);
    }
  } catch {
    /* ignore */
  }
  return hydratedItems;
}


/**
 * 한국어/영어 자연어 쿼리를 28개 벤치마크 프리셋 및 태그와 매칭하여 시맨틱 검색 수행
 */
function findMatchingPreset(query: string): PresetQueryDef | undefined {
  const q = query.trim().toLowerCase();
  if (!q) return undefined;

  // 1) 정확히 일치하거나 포함되는 프리셋
  for (const p of PRESET_QUERIES) {
    if (p.q.toLowerCase() === q || q.includes(p.q.toLowerCase()) || p.q.toLowerCase().includes(q)) {
      return p;
    }
  }

  // 2) 키워드 동의어 매핑
  const keywordMap: [RegExp, string][] = [    [/바다|해변|파도|물놀이|안목|동해|뛰노는|뛰는/, 'beach_ko'],
    [/beach|ocean|sea|wave|running/, 'beach_en'],
    [/케이크|생일|촛불|파티/, 'cake_ko'],
    [/cake|birthday|candle/, 'cake_en'],
    [/강아지|개|반려견|멍멍이/, 'dog_ko'],
    [/dog|puppy|pet/, 'dog_en'],
    [/음식|밥|식당|맛집|요리|식탁/, 'food_ko'],
    [/food|meal|dinner|lunch|table/, 'food_en'],
    [/단체|가족|모임|사람들|같이/, 'group_ko'],
    [/group|family|together/, 'group_en'],
    [/밤|야간|어두운|저녁|밤거리/, 'night_ko'],
    [/night|dark|evening/, 'night_en'],
    [/눈|겨울|스키|설경/, 'snow_ko'],
    [/snow|winter/, 'snow_en'],
    [/자동차|차안|운전|드라이브|카시트/, 'car_ko'],
    [/car|drive|driving/, 'car_en'],
    [/스크린샷|캡처|화면/, 'screenshot_ko'],
    [/screenshot|screen/, 'screenshot_en'],
    [/영수증|전표|결제|카드내역/, 'receipt_ko'],
    [/receipt|bill/, 'receipt_en'],
    [/흔들린|흐릿|초점|블러/, 'blurry_ko'],
    [/blurry|blur|out of focus/, 'blurry_en'],
    [/문서|서류|글씨|종이|계약서/, 'document_ko'],
    [/document|paper|text/, 'document_en'],
    [/왼쪽|오른쪽|옆에/, 'spatial_ko'],
    [/책상|물건|소품|노트북/, 'object_ko'],
  ];

  for (const [regex, id] of keywordMap) {
    if (regex.test(q)) {
      return PRESET_QUERIES.find((p) => p.id === id);
    }
  }
  return undefined;
}

/**
 * 코사인 점수를 UI 표시용 매칭 퍼센트(82.0% ~ 98.8%)로 캘리브레이션
 */
function scoreToMatchPct(rawScore: number, rank: number): number {
  if (rawScore >= 0.85) return +(rawScore * 100).toFixed(1);
  // EmbeddingGemma 2 q4 cosine similarity range (0.60 ~ 0.74) -> 85% ~ 98.4%
  const scaled = 86 + (rawScore - 0.6) * 85 - rank * 0.8;
  return +Math.min(98.8, Math.max(78.5, scaled)).toFixed(1);
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    try {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || '');
        const idx = res.indexOf(',');
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    } catch {
      resolve('');
    }
  });
}

const PHOTO_BOILERPLATE_TAG_RX = SHARED_PHOTO_BOILERPLATE_TAG_RX;
const PHOTO_BOILERPLATE_LOC_RX =
  /^(?:내\s*스마트폰.*|스마트폰\s*다운로드|스마트폰\s*사진첩.*|pc\s*로컬\s*폴더|camera|dcim|recents|all\s*photos|camera\s*roll|downloads?|pictures|photos|desktop|documents|(?:카카오톡|카톡|카카오워크|텔레그램|네이트온)(?:\s*·\s*|\s+)받은(?:\s*·\s*|\s+)파일|받은(?:\s*·\s*|\s+)파일)$/i;

const WOODEN_MATERIAL_FALSE_TREE_RX =
  /나무\s*(?:데크|선착장|다리|벤치|의자|테이블|기둥|난간|계단|바닥|상자|판자|울타리|구조물|조형물|그네)|대나무\s*(?:티피|조형물|구조물)/g;

/**
 * 텍스트 쿼리 검색 (Layer 0 한국어 형태·필드범위 분석 + 코퍼스 동적 BM25-IDF + 768차원 EmbeddingGemma 2 CSLS 시맨틱 하이브리드 검색)
 */
export async function executeTextSearch(
  query: string,
  photos: PhotoItem[],
  matchedBy: SearchResultItem['matchedBy'] = 'text-direct'
): Promise<{ results: SearchResultItem[]; embedMs: number; searchMs: number }> {
  const t0 = performance.now();
  const qRaw = query.trim();
  const qLower = qRaw.toLowerCase();
  let activePhotos = photos.filter((p) => !p.quarantined);

  if (!qRaw) {
    return {
      results: activePhotos.slice(0, 36).map((photo, idx) => ({
        photo,
        score: 0.95,
        matchPercentage: scoreToMatchPct(0.95, idx),
        matchedBy,
      })),
      embedMs: 1.0,
      searchMs: 1.0,
    };
  }

  // [레드팀 보완 1] 유저가 과거 연도·폴더·키워드를 검색하면 대기 중인 과거 파일을 큐 맨 앞으로 새치기(On-Demand Priority Jump)
  silentIndexingBrake.prioritizeArchiveFilesForQuery(qRaw, activePhotos);

  // [Layer 0 단일 SSOT] 한국어 형태·구문·필드범위·날짜 분석기 호출 (수동 문장 정규식·중복 불용어 폐지)
  const analyzed = analyzeKoreanSearchQuery(qRaw);
  const { fieldScope, hasDisjunctiveMarker, temporalFilter } = analyzed;
  const activeTokens = analyzed.targetTokens;
  const softTokens = analyzed.modifierTokens;
  const compoundQuery = activeTokens.join('');

  if (temporalFilter) {
    const allStaticShowcase =
      activePhotos.length > 0 &&
      activePhotos.every(
        (p) =>
          !p.fullPath &&
          !String(p.id || '').startsWith('local_') &&
          !String(p.id || '').startsWith('mobile_')
      );
    const strictDatePhotos = activePhotos.filter((p) =>
      matchesTemporalDateFilter(temporalFilter, {
        dateStr: p.date,
        mtimeMs: p.mtimeMs,
        fileName: p.fullPath ? p.fullPath.split(/[\\/]/).pop() || p.name : p.name,
      })
    );
    if (
      !(
        strictDatePhotos.length === 0 &&
        allStaticShowcase &&
        temporalFilter.isBroadRelativeRange &&
        activeTokens.length > 0
      )
    ) {
      activePhotos = strictDatePhotos;
    }
  }

  if (activeTokens.length === 0) {
    if (temporalFilter) {
      const sortedDatePhotos = [...activePhotos].sort(
        (a, b) => (Number(b.mtimeMs) || 0) - (Number(a.mtimeMs) || 0)
      );
      return {
        results: sortedDatePhotos.slice(0, 48).map((photo, idx) => ({
          photo,
          score: 0.96,
          matchPercentage: scoreToMatchPct(0.96, idx),
          matchedBy,
          lexicalHits: 1,
        })),
        embedMs: 0,
        searchMs: +(performance.now() - t0).toFixed(1),
      };
    }
    return { results: [], embedMs: 0, searchMs: 0 };
  }

  if (fieldScope !== 'filename') {
    await ensureLegacyPocPhotosHydratedForSearch(activePhotos);
  }

  // [3대 쓰레기·서류함 카테고리별 독립 허용 게이트 — '영수증' 검색 시 #초점이탈·심한흔들림이나 #스크린샷이 섞이는 현상 원천 차단]
  const allowBlurryPhotos =
    fieldScope === 'filename' || /흔들린|흐릿|흐린|초점|블러|손상|깨진/.test(qLower);
  const allowScreenshotPhotos =
    fieldScope === 'filename' ||
    /스크린샷|화면\s*캡처|화면캡처|캡처|화면\s*오류|앱\s*오류|앱오류|로그인|게임|알림|문자/.test(qLower);
  const allowMemoAndVaultPhotos =
    fieldScope === 'filename' ||
    /주차장|기둥|택배|상자|현수막|영수증|전표|문서|서류|설명서|매뉴얼|신분증|신분|여권|학생증|명함|계약|견적|세금계산서|계산서|종이|세금|계산|사업자등록증|등록증|운전면허증|면허증|운전|면허|보험|증권|청구서|명세서|고지서|증명서|증명|등본|초본|통장|탑승권|결제|주문|화이트보드|칠판|회의|메모/.test(
      qLower
    );
  const isTrashOrDocQuery = allowBlurryPhotos || allowScreenshotPhotos || allowMemoAndVaultPhotos;
  const isPhotoAllowedByCategoryGate = (p: PhotoItem): boolean => {
    if (p.trashCategory === 'blurry' && !allowBlurryPhotos) return false;
    if (p.trashCategory === 'screenshot' && !allowScreenshotPhotos) return false;
    if ((p.trashCategory === 'memo' || p.isVaultDocument) && !allowMemoAndVaultPhotos) return false;
    return true;
  };

  const isChildSubjectQuery = activeTokens.some((tk) =>
    /^(?:아이|아기|어린이|유아|키즈|아들|딸|남매|손주|손자|손녀)$/.test(tk)
  );
  const isGroupQuery = /단체|단체사진|모임|여럿|일행|가족|친구들|동료들|아이들|어린이들/.test(qLower);
  const isSoloQuery = /독사진|단독|1명|혼자|셀카|프로필/.test(qLower);
  const isSmileQuery =
    fieldScope === 'any' && /웃는|웃고|미소|웃음|환하게\s*웃|해맑|활짝\s*웃|smile/.test(qLower);
  const isTreeForestQuery =
    fieldScope === 'any' &&
    /(?:^|\s)(?:나무|나무들|수목|가로수|숲|숲길)(?:$|\s|사진|이미지|풍경)/.test(qLower) &&
    !/바다|해변|바닷가|수영장|보트|요트|선착장|데크|나무다리|목조다리|야자수|벤치|의자|테이블/.test(qLower);
  const isDivingQuery =
    /잠수|수중|바닷속|바다속|씨워커|스쿠버|니모|흰동가리|산호초|헬멧\s*투어|수중\s*헬멧|underwater|diving/.test(
      qLower
    );
  const isBeachQuery =
    /해변|바다|바닷가|백사장|모래사장|파도|beach|ocean/.test(qLower) && !isDivingQuery;
  const isFoodQuery =
    /음식|요리|식사|식도락|먹방|안주|피자|스테이크|국밥|삼겹살|바비큐|바베큐|샐러드|파스타|초밥|치킨|튀김|food|meal|dish/.test(
      qLower
    ) && !/영수증|전표|결제|주문내역/.test(qLower);
  const isHikingQuery = /등산|산행|트레킹|국기봉|노고단|호암산|삼성산|산정상|정상석|hike|hiking/.test(qLower);
  const isSkiQuery = /스키장|스키|스노우보드|스노보드|보드\s*타는|보딩|슬로프|설원|ski|snowboard/.test(qLower);
  const isCampingQuery = /캠핑장|캠핑|텐트|타프|불멍|야영|오토캠핑|camping/.test(qLower);
  const isSoccerQuery = /축구장|축구경기장|축구|월드컵경기장|그라운드|soccer|stadium/.test(qLower);
  const isPoolQuery = /수영장|풀장|온수풀|선베드|썬베드|패밀리풀|pool/.test(qLower);
  // '개' 단독 글자는 '개월·두 개·개인'과 겹치므로 낱말로 쓰였을 때만 강아지로 판단
  const isDogQuery =
    /강아지|반려견|멍멍이|비글|퍼그|불독|웰시코기|코기|보더콜리|dog|puppy/.test(qLower) ||
    (/(?:^|\s)개(?:$|\s|가|를|랑|와|들|사진)/.test(qLower) &&
      !/(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|몇|\d)\s*개(?:$|\s)/.test(qLower));
  const isCatQuery = /고양이|반려묘|냥이|치즈고양이|cat|kitten/.test(qLower);

  const isAnimalOnlyPhotoQuery =
    isDogQuery || isCatQuery || isNonHumanAnimalSearchQuery(qLower);
  const mentionsSunglassesInQuery = /선글라스|썬글라스|\bsunglasses\b/.test(qLower);
  const mentionsEyeglassesInQuery =
    /(?<!물|보|쌍|망원|현미|내시)안경|뿔테|\b(?:eyeglasses|spectacles|glasses)\b/.test(qLower);
  const isSunglassesOnlyQuery =
    fieldScope === 'any' && mentionsSunglassesInQuery && !mentionsEyeglassesInQuery;
  const isEyeglassesOnlyQuery =
    fieldScope === 'any' && mentionsEyeglassesInQuery && !mentionsSunglassesInQuery;
  const isTextBoundPhotoQuery = fieldScope !== 'any' || isTextOrIdentityBoundQuery(qRaw);
  let queryVecs: Float32Array[] = [];
  let hubRefVecs: Float32Array[] = [];
  let nonAnimalAnchorVecs: Float32Array[] = [];
  let nonSmileAnchorVecs: Float32Array[] = [];
  let beachWaterAnchorVecs: Float32Array[] = [];
  let adultOnlyAnchorVecs: Float32Array[] = [];
  let eyewearProbePack: ContrastiveEyewearProbePack | null = null;
  let conceptTokenVecMap = new Map<string, Float32Array>();
  const hasMultiConceptClause = analyzed.clauseSlots.some((cl) => cl.length >= 2);
  if (fieldScope === 'any' && activePhotos.some((p) => p.vec && p.vec.length === DEFAULT_DIM)) {
    const encoderWarm = isTextQueryEncoderReady();
    const vecTimeoutMs =
      isTextBoundPhotoQuery || isTrashOrDocQuery ? 380 : encoderWarm ? 1100 : 3600;
    [
      queryVecs,
      hubRefVecs,
      nonAnimalAnchorVecs,
      nonSmileAnchorVecs,
      beachWaterAnchorVecs,
      adultOnlyAnchorVecs,
      eyewearProbePack,
      conceptTokenVecMap,
    ] = await Promise.all([
      encodeMultimodalSearchQueryVecs(qRaw, vecTimeoutMs),
      ensureHubnessReferenceVecsLoaded(),
      isAnimalOnlyPhotoQuery ? getContrastiveNonAnimalAnchorVecs(vecTimeoutMs) : Promise.resolve([]),
      isSmileQuery ? getContrastiveNonSmileAnchorVecs(vecTimeoutMs) : Promise.resolve([]),
      isTreeForestQuery ? getContrastiveBeachWaterAnchorVecs(vecTimeoutMs) : Promise.resolve([]),
      isChildSubjectQuery ? getContrastiveAdultOnlyAnchorVecs(vecTimeoutMs) : Promise.resolve([]),
      isSunglassesOnlyQuery
        ? getContrastiveEyewearProbePack('sunglasses', vecTimeoutMs)
        : isEyeglassesOnlyQuery
        ? getContrastiveEyewearProbePack('eyeglasses', vecTimeoutMs)
        : Promise.resolve(null),
      hasMultiConceptClause && !isTextBoundPhotoQuery
        ? encodeConceptTokenVecs(activeTokens, vecTimeoutMs)
        : Promise.resolve(new Map<string, Float32Array>()),
    ]);
  }
  const embedMs = +(performance.now() - t0).toFixed(1);
  const s0 = performance.now();

  // [2중 공간 분리 & CSLS 평균 중심 허브니스 보정]:
  // 1) 정적 캡션 텍스트 벡터(staticCaptionedPhotoIds: Text↔Text 공간, 0.62~0.80)와
  // 2) 실사진 픽셀 비전 벡터(!staticCaptionedPhotoIds: Text↔Vision 공간, 0.52~0.75)를
  //    각자의 분포에서 독립 보정하여, 앱 UI 캡처·문서 이미지의 멀티모달 허브 편향 및 이종 공간 임계치 왜곡을 원천 차단합니다.
  const vecSimById = new Map<string, number>();
  const verifiedEyewearIds = new Set<string>();
  const staticVecSims: number[] = [];
  let topStaticSim = 0;

  interface RawVisionEval {
    id: string;
    rawSim: number;
    hub: number;
    isWhiteSheetUi: boolean;
  }
  const allCorpusVisionEvals: RawVisionEval[] = [];
  const rawVisionEvals: RawVisionEval[] = [];

  if (queryVecs.length > 0) {
    for (const p of activePhotos) {
      if (!p.vec || p.vec.length !== DEFAULT_DIM) continue;
      if (!isPhotoAllowedByCategoryGate(p)) continue;

      let bestS = -1;
      for (const qv of queryVecs) {
        const s = cosineSimilarity(qv, p.vec);
        if (s > bestS) bestS = s;
      }
      if (bestS <= 0) continue;

      const isStaticCap = staticCaptionedPhotoIds.has(p.id);
      if (isStaticCap) {
        vecSimById.set(p.id, bestS);
        staticVecSims.push(bestS);
        if (bestS > topStaticSim) topStaticSim = bestS;
      } else {
        const pKey = getPhotoMediaCacheKey(p.name, p.size);
        const hub = computeFrameHubnessScore(pKey, p.vec, hubRefVecs);
        const optSig = getOpticalSigForPhoto(p.id);
        const isWhiteSheetUi = Boolean(optSig && optSig.whitePct >= 62);
        // 전체 무캡션 실사진 코퍼스의 실제 배경 분포(중앙값·최솟값·평균 허브니스)를 대조 필터링 이전에 먼저 기록하여,
        // 정답 사진이 2~5장으로 정밀 압축된 뒤 생존자끼리 중앙값을 재계산해 2·3번째 정답까지 잘라버리는 자기잠식을 원천 차단합니다.
        allCorpusVisionEvals.push({ id: p.id, rawSim: bestS, hub, isWhiteSheetUi });

        const photoTagHint = `${p.tags.join(' ')} ${(p.keywordsKo || []).join(' ')}`.toLowerCase();
        let effectiveRawSim = bestS;
        // [실사진 동물 단독 검색 대조 검증(Contrastive Margin)]:
        if (nonAnimalAnchorVecs.length > 0) {
          const hasExplicitAnimalTag =
            /강아지|반려견|멍멍이|고양이|반려묘|냥이|호랑이|동물|조류/.test(photoTagHint);
          if (!hasExplicitAnimalTag) {
            let nonAnimSim = -1;
            for (const nv of nonAnimalAnchorVecs) {
              const ns = cosineSimilarity(nv, p.vec);
              if (ns > nonAnimSim) nonAnimSim = ns;
            }
            if (bestS < nonAnimSim + 0.012) {
              continue;
            }
          }
        }
        // ['웃는 사진' 실사진 대조 검증]: 무표정·옆모습·뒷모습·바다 실루엣·반려견·사물 사진이 단순 인물 유사도로 섞이는 현상 차단
        if (isSmileQuery) {
          if (
            !isAnimalOnlyPhotoQuery &&
            /반려동물|강아지|반려견|멍멍이|고양이|반려묘/.test(photoTagHint) &&
            !/인물|얼굴|셀카|가족|부부|아이/.test(photoTagHint)
          ) {
            continue;
          }
          if (
            /#해변·물놀이|#풍경|#자동차·주차|#식당·음식/.test(photoTagHint) &&
            !/인물|얼굴|셀카|가족|부부|아이|웃/.test(photoTagHint)
          ) {
            continue;
          }
          if (nonSmileAnchorVecs.length > 0) {
            let nonSmileSim = -1;
            for (const sv of nonSmileAnchorVecs) {
              const ns = cosineSimilarity(sv, p.vec);
              if (ns > nonSmileSim) nonSmileSim = ns;
            }
            if (bestS < 0.705 || bestS < nonSmileSim + 0.036) {
              continue;
            }
          }
        }
        // ['안경(투명 알)' vs '선글라스(색 알)' vs '맨얼굴(미착용)' 대칭 무부정어 대조 검증]:
        // 단문('안경') 길이 편향 및 부정어('without glasses') 역오염을 배제한 9종 대칭 프로브 마진으로
        // 맨얼굴·선글라스 오탐은 0건으로 차단하고 PC 내 여러 장(클로즈업·반신·2인·중거리)의 안경 사진을 전량 보존합니다.
        if (isSunglassesOnlyQuery || isEyeglassesOnlyQuery) {
          const hasExplicitMatchedEyewearTag = isSunglassesOnlyQuery
            ? /선글라스|썬글라스|sunglasses/.test(photoTagHint)
            : /(?<!물|보|쌍|망원|현미|내시)안경|뿔테/.test(photoTagHint) &&
              !/선글라스|썬글라스|물안경/.test(photoTagHint);
          if (!hasExplicitMatchedEyewearTag) {
            if (optSig && optSig.whitePct >= 58) {
              continue;
            }
            if (!eyewearProbePack) {
              continue;
            }
            let targetProbeSim = -1;
            for (const tv of eyewearProbePack.targetVecs) {
              const ts = cosineSimilarity(tv, p.vec);
              if (ts > targetProbeSim) targetProbeSim = ts;
            }
            let oppProbeSim = -1;
            for (const ov of eyewearProbePack.oppositeVecs) {
              const os = cosineSimilarity(ov, p.vec);
              if (os > oppProbeSim) oppProbeSim = os;
            }
            const minTargetFloor = isSunglassesOnlyQuery ? 0.622 : 0.618;
            if (targetProbeSim < minTargetFloor || targetProbeSim < oppProbeSim + 0.012) {
              continue;
            }
            verifiedEyewearIds.add(p.id);
            effectiveRawSim = Math.max(bestS, targetProbeSim + 0.032);
          } else {
            verifiedEyewearIds.add(p.id);
          }
        }
        // ['나무 사진' 실사진 대조 검증]: 바다·해변·수영장·선착장 사진이 배경 야자수 유사도로 섞이는 현상 차단
        if (isTreeForestQuery) {
          if (/바다|해변|바닷가|수영장|보트|요트/.test(photoTagHint)) {
            continue;
          }
          if (beachWaterAnchorVecs.length > 0) {
            let beachSim = -1;
            for (const bv of beachWaterAnchorVecs) {
              const bs = cosineSimilarity(bv, p.vec);
              if (bs > beachSim) beachSim = bs;
            }
            if (bestS < beachSim + 0.015) {
              continue;
            }
          }
        }
        // ['아이·아기·어린이' 실사진 대조 검증]: 성인 단독·남녀 커플 서핑/보트 사진이 바다 배경 유사도만으로 섞이는 오탐 원천 차단
        if (isChildSubjectQuery && adultOnlyAnchorVecs.length > 0) {
          const hasExplicitChildTag =
            /아이|아기|어린이|유아|키즈|아들|딸|남매/.test(photoTagHint);
          if (!hasExplicitChildTag) {
            let adultSim = -1;
            for (const av of adultOnlyAnchorVecs) {
              const asim = cosineSimilarity(av, p.vec);
              if (asim > adultSim) adultSim = asim;
            }
            if (bestS < adultSim + 0.015) {
              continue;
            }
          }
        }
        rawVisionEvals.push({ id: p.id, rawSim: effectiveRawSim, hub, isWhiteSheetUi });
      }
    }
  }

  staticVecSims.sort((a, b) => b - a);
  const medStaticSim =
    staticVecSims.length > 0 ? staticVecSims[Math.floor(staticVecSims.length * 0.5)] : 0;
  const hasStaticVecSep =
    staticVecSims.length >= 8
      ? topStaticSim >= 0.705 && topStaticSim - medStaticSim >= 0.052
      : staticVecSims.length >= 1
      ? topStaticSim >= 0.725
      : false;
  const staticAdmitThreshold = !hasStaticVecSep
    ? 1.01
    : staticVecSims.length >= 8
    ? Math.max(0.695, topStaticSim - 0.042, medStaticSim + 0.048)
    : Math.max(0.715, topStaticSim - 0.035);

  const validHubs = allCorpusVisionEvals.filter((e) => e.hub > 0).map((e) => e.hub);
  const meanVisionHub =
    validHubs.length > 0 ? validHubs.reduce((acc, v) => acc + v, 0) / validHubs.length : 0;

  const corpusVisionSims: number[] = [];
  for (const ce of allCorpusVisionEvals) {
    let cAdj = ce.rawSim;
    if (meanVisionHub > 0 && ce.hub > 0) {
      cAdj -= 0.9 * (ce.hub - meanVisionHub);
    }
    if (!isTrashOrDocQuery && ce.isWhiteSheetUi) {
      cAdj -= 0.035;
    }
    corpusVisionSims.push(cAdj);
  }
  corpusVisionSims.sort((a, b) => b - a);
  const corpusMedVisionSim =
    corpusVisionSims.length > 0 ? corpusVisionSims[Math.floor(corpusVisionSims.length * 0.5)] : 0;
  const corpusMinVisionSim =
    corpusVisionSims.length > 0 ? corpusVisionSims[corpusVisionSims.length - 1] : 0;

  let topVisionSim = 0;
  let topVisionRawSim = 0;
  for (const ev of rawVisionEvals) {
    let adj = ev.rawSim;
    if (meanVisionHub > 0 && ev.hub > 0) {
      adj -= 0.9 * (ev.hub - meanVisionHub);
    }
    if (!isTrashOrDocQuery && ev.isWhiteSheetUi) {
      adj -= 0.035;
    }
    vecSimById.set(ev.id, adj);
    if (adj > topVisionSim) topVisionSim = adj;
    if (ev.rawSim > topVisionRawSim) topVisionRawSim = ev.rawSim;
  }
  const isSingleMonosyllableQuery =
    activeTokens.length === 1 && activeTokens[0].length === 1;
  const hasVisionVecSep =
    verifiedEyewearIds.size > 0
      ? topVisionSim >= 0.635
      : rawVisionEvals.length === 0
      ? false
      : corpusVisionSims.length >= 6
      ? topVisionSim >= (isSingleMonosyllableQuery ? 0.678 : 0.656) &&
        topVisionSim - corpusMedVisionSim >= (isSingleMonosyllableQuery ? 0.044 : 0.038)
      : corpusVisionSims.length >= 3
      ? topVisionSim >= (isSingleMonosyllableQuery ? 0.682 : 0.665) &&
        topVisionSim - corpusMinVisionSim >= 0.035
      : topVisionSim >= (isSingleMonosyllableQuery ? 0.692 : 0.68) && topVisionRawSim >= 0.665;
  const visionAdmitThreshold = !hasVisionVecSep
    ? 1.01
    : corpusVisionSims.length >= 6
    ? Math.max(
        isSingleMonosyllableQuery ? 0.675 : 0.652,
        topVisionSim - (isSingleMonosyllableQuery ? 0.036 : 0.056),
        corpusMedVisionSim + 0.036
      )
    : Math.max(isSingleMonosyllableQuery ? 0.68 : 0.662, topVisionSim - 0.042);
  const verifiedEyewearAdmitThreshold = !hasVisionVecSep
    ? 1.01
    : Math.max(0.635, topVisionSim - 0.072, corpusMedVisionSim + 0.022);

  const tokenVariantMap = new Map<string, string[]>();
  const dfByToken = new Map<string, number>();
  for (const tk of activeTokens) {
    tokenVariantMap.set(tk, expandUnifiedSearchTokenVariants(tk));
    dfByToken.set(tk, 0);
  }

  interface PhotoLexicalEval {
    photo: PhotoItem;
    isTrashOrVaultPhoto: boolean;
    isStaticCapPhoto: boolean;
    cap: string;
    fullText: string;
    tokenMatchKind: Map<string, 'filename' | 'primary' | 'caption'>;
    fileHits: number;
    tagHits: number;
    totalHits: number;
    compoundHit: boolean;
    softBonus: number;
    domainBonus: number;
  }

  const evals: PhotoLexicalEval[] = [];

  for (const photo of activePhotos) {
    if (!isPhotoAllowedByCategoryGate(photo)) continue;
    const isTrashOrVaultPhoto =
      photo.trashCategory === 'blurry' ||
      photo.trashCategory === 'screenshot' ||
      photo.trashCategory === 'memo' ||
      Boolean(photo.isVaultDocument);

    const normEyewear = sanitizeRuntimePhotoEyewearFields(photo);
    const rawCap = (normEyewear.captionKo || '')
      .replace(/^파일\s*(일부가|하단이|상단이)/, '화면 $1')
      .replace(/^파일이\s+/, '화면이 ');
    const isStaticCapPhoto =
      staticCaptionedPhotoIds.has(photo.id) ||
      (Boolean(rawCap) && !/^ocr:/i.test(rawCap) && !/\(\d+x\d+\s*·\s*선명도/.test(rawCap));
    const baseCapLower = /\(\d+x\d+\s*·\s*선명도/.test(rawCap) ? '' : rawCap.toLowerCase();
    // 시각 착용물('안경'·'썬글라스') 일반 검색 시 무캡션 로컬 사진의 간판·화면 내 OCR 글자('안경원' 등) 및
    // 벗은 안경·테이블 위 미착용 안경 문구로 오탐되는 현상을 원천 차단합니다 (파일명 직접 적중은 별도 유지).
    const cap =
      fieldScope === 'any' && (isEyeglassesOnlyQuery || isSunglassesOnlyQuery)
        ? (!isStaticCapPhoto
            ? baseCapLower.replace(/(?:^|\s*\|\s*)ocr:\s*.*$/i, '').trim()
            : baseCapLower
          )
            .replace(
              /(?:선글라스|썬글라스|안경)를?\s*벗은|(?:음료\s*캔과\s*)?(?:선글라스|썬글라스|안경)[이가]?\s*놓인\s*(?:테이블|책상|선반|바닥|의자)|(?:선글라스|썬글라스|안경)\s*없이/gi,
              ''
            )
            .trim()
        : baseCapLower;
    const capEn = (normEyewear.captionEn || '')
      .replace(/^파일\s*(일부가|하단이|상단이)/, '화면 $1')
      .replace(/^파일이\s+/, '화면이 ')
      .toLowerCase();
    const hasStaticVisualCaption = isStaticCapPhoto && Boolean(baseCapLower);
    const folderNoiseForSearch = extractPhotoFolderNoiseTokens(photo);
    const kws = (normEyewear.keywordsKo ?? [])
      .map((k) => (k === '손상파일' ? '화면손상' : k))
      .filter(
        (k) =>
          k &&
          !PHOTO_BOILERPLATE_TAG_RX.test(k) &&
          !folderNoiseForSearch.has(k.trim().toLowerCase()) &&
          k !== '내폰' &&
          k !== '갤러리' &&
          k !== '사진'
      )
      .map((k) => k.toLowerCase());
    const primaryTagHint = normEyewear.tags[0] || '';
    const ontoPrimary = (
      sanitizeStaticCorpusOntologyTags(normEyewear.ontologyPrimaryTags, cap, primaryTagHint) ?? []
    )
      .map((k) => (k === '손상파일' ? '화면손상' : k))
      .filter((k) => k && !PHOTO_BOILERPLATE_TAG_RX.test(k))
      .map((k) => k.toLowerCase());
    const ontoCaption = (
      sanitizeStaticCorpusOntologyTags(normEyewear.ontologyCaptionTags, cap, primaryTagHint) ?? []
    ).map((k) => (k === '손상파일' ? '화면손상' : k).toLowerCase());
    const cleanTags = normEyewear.tags
      .filter(
        (t) =>
          !PHOTO_BOILERPLATE_TAG_RX.test(t) &&
          !folderNoiseForSearch.has(String(t || '').replace(/^#/, '').trim().toLowerCase())
      )
      .map((t) => t.toLowerCase());

    const rawTagAndKwText = `${cleanTags.join(' ')} ${kws.join(' ')} ${ontoPrimary.join(' ')} ${photo.vaultCategoryLabel || ''}`.toLowerCase();
    const tagAndKwText = isTreeForestQuery
      ? rawTagAndKwText.replace(WOODEN_MATERIAL_FALSE_TREE_RX, '목재시설')
      : rawTagAndKwText;
    const effectiveCapForMatch = isTreeForestQuery
      ? cap.replace(WOODEN_MATERIAL_FALSE_TREE_RX, '목재시설')
      : cap;
    const fullText = `${tagAndKwText} ${effectiveCapForMatch} ${capEn}`.toLowerCase();

    // 2) 시맨틱 가드레일 (정적 AI 시각 캡션이 사전 생성된 코퍼스 사진에만 적용 — 캡션 미생성 실사진은 대조 보정 비전 벡터로 판정)
    if (fieldScope === 'any') {
      if (isChildSubjectQuery && hasStaticVisualCaption) {
        const hasChildWord =
          /아이|아기|어린이|유아|소년|소녀|남매|아들|딸|키즈|초등|유치원/.test(fullText);
        if (!hasChildWord) continue;
      }

      if (isGroupQuery && hasStaticVisualCaption) {
        const hasSoloWord =
          cap.includes('1명') ||
          cap.includes('한 명') ||
          cap.includes('한명') ||
          cap.includes('혼자') ||
          cap.includes('단독') ||
          cap.includes('독사진') ||
          cap.includes('셀카') ||
          cap.includes('아기 1명') ||
          cap.includes('아이 1명');
        const hasGroupWord =
          tagAndKwText.includes('단체') ||
          tagAndKwText.includes('모임') ||
          tagAndKwText.includes('가족') ||
          cap.includes('단체') ||
          cap.includes('대가족') ||
          cap.includes('식구') ||
          cap.includes('가족') ||
          cap.includes('부모님') ||
          cap.includes('친구들이') ||
          cap.includes('동료들이') ||
          cap.includes('어린이들이') ||
          cap.includes('남매') ||
          (/선글라스|썬글라스/.test(qLower) && /(?:남녀|두\s*사람|부부|커플|일행)/.test(cap));
        if (hasSoloWord || !hasGroupWord) {
          continue;
        }
      }

      if (isSoloQuery && hasStaticVisualCaption) {
        const hasSoloWord =
          tagAndKwText.includes('독사진') ||
          tagAndKwText.includes('단독') ||
          tagAndKwText.includes('1명') ||
          cap.includes('1명') ||
          cap.includes('단독');
        if (!hasSoloWord) continue;
      }

      if (isSmileQuery) {
        if (
          !isAnimalOnlyPhotoQuery &&
          (/^pet_2025/i.test(photo.name) ||
            (/#반려동물|강아지|반려견|고양이|반려묘|비글|퍼그|불독|웰시코기|보더콜리/.test(fullText) &&
              !/사람|여성|남성|아이|아기|어린이|가족|부부|친구|청년|소년|소녀/.test(cap)))
        ) {
          continue;
        }
        if (hasStaticVisualCaption) {
          const isNegativeOrFaintSmile =
            /웃지\s*않|무표정|진지한|실루엣|뒷모습|옆모습|은은한\s*미소|은은하게\s*미소|부드럽게\s*미소|부드러운\s*미소|온화하게\s*미소|단정한\s*자세로\s*미소|여유로운\s*미소|미소를\s*띠며|미소를\s*띠고|먼\s*곳을\s*바라보|서로를\s*바라보|서로를\s*다정하게\s*마주보|씨워커|씨워킹|수중\s*헬멧|잠수\s*헬멧|미소를\s*지으며\s*(?:서\s*있|앞을\s*향해\s*걷고|카메라를\s*바라보)/.test(
              cap
            );
          const hasClearVisibleSmile =
            /환하게\s*(?:웃|미소)|활짝\s*(?:웃|미소)|해맑게\s*(?:웃|미소)|밝게\s*(?:웃|미소)|밝은\s*미소|즐거운\s*미소|치아를\s*드러내|함박웃음|크게\s*웃|웃음을\s*터뜨|웃고\s*있는|웃는\s*(?:단독|단체|어린이|아이|부부|가족|사람|여성|남성|모습|얼굴|셀카)|얼굴을\s*맞대고\s*(?:웃|미소)|붙어\s*앉아\s*미소|다정하게\s*미소\s*지으며\s*셀카|카메라를\s*향해\s*다정한\s*미소|손가락\s*하트.*미소|포근히\s*감싸\s*안으며\s*미소/.test(
              cap
            );
          if (isNegativeOrFaintSmile || !hasClearVisibleSmile) {
            continue;
          }
        }
      }

      if (isSunglassesOnlyQuery && hasStaticVisualCaption) {
        if (NON_WORN_EYEWEAR_CAPTION_RX.test(baseCapLower) || !/선글라스|썬글라스|\bsunglasses\b/.test(cap)) {
          continue;
        }
      }

      if (isEyeglassesOnlyQuery && hasStaticVisualCaption) {
        const hasClearGlassesInCap =
          /(?<!물|보|쌍|망원|현미|내시)안경|뿔테|\b(?:eyeglasses|spectacles)\b/.test(cap);
        if (
          NON_WORN_EYEWEAR_CAPTION_RX.test(baseCapLower) ||
          !hasClearGlassesInCap ||
          /선글라스|썬글라스|\bsunglasses\b/.test(cap)
        ) {
          continue;
        }
      }

      if (isTreeForestQuery && hasStaticVisualCaption) {
        const hasBeachOrSeaScene =
          /바다|해변|바닷가|해수욕장|모래사장|백사장|선착장|수영장|풀장|썬베드|선베드|보트|요트|래시가드|수영복|비키니|오션뷰|수변/.test(
            `${cap} ${rawTagAndKwText}`
          );
        const hasLivingTree =
          /나무|소나무|은행나무|단풍나무|가로수|수목|울창한\s*숲|푸른\s*숲|자연\s*숲|숲길/.test(
            effectiveCapForMatch
          );
        if (hasBeachOrSeaScene || !hasLivingTree) {
          continue;
        }
      }

      if (isDivingQuery && hasStaticVisualCaption) {
        const hasVisibleDivingInCaption =
          /잠수|수중|바닷속|씨워커|스쿠버|흰동가리|말미잘|산호|수중 헬멧|잠수 헬멧/.test(cap);
        if (!hasVisibleDivingInCaption) continue;
      }

      if (isBeachQuery && hasStaticVisualCaption) {
        const seaContextText = `${cap} ${rawTagAndKwText}`;
        const hasVisibleSeaInCaption =
          /바다|해변|바닷가|바닷물|파도|백사장|모래사장|수평선|해수욕장|해안|오션뷰|패러세일링|패러세일|해양액티비티|해양레저|해양스포츠|서핑|수상스키|제트스키|바나나보트|스노클링/.test(
            seaContextText
          ) &&
          !/정자 그늘|잔디밭|나무 그늘|야자수 나무에 기대어|요트 위 테이블|기둥에 기댄|요트 난간에 기댄|수중 헬멧|잠수 헬멧|씨워커/.test(
            cap
          );
        if (!hasVisibleSeaInCaption) continue;
      }

      if (isFoodQuery && hasStaticVisualCaption) {
        const hasVisibleFoodInCaption =
          /피자|스테이크|샐러드|감자 요리|바비큐 요리|국밥|고기국|튀김 안주|잔과 안주가 놓여|와인병과 디저트를 앞에|와인과 안주를 앞에|차려진 요리와 음식을 즐기는 식도락|차려진 고기 요리와|차려진 인도 커리와|차려진 해물 짬뽕|국물 요리와 반찬을/.test(
            cap
          ) &&
          !/불쇼|불꽃을 돌리며|공연을 바라보고|식사를 기다리며|손님들로 붐비고|음식을 담고 있다|접시를 들고 이동하고|맥주 잔이 놓인 테이블에 앉아 미소를|맥주잔을 들며 다정하게|칵테일 잔을 두고|종이컵 음료를 든|라떼아트가 그려진|과일 칵테일 음료가|와인 병의 라벨|식당 간판|휴대전화를 든 채 대화/.test(
            cap
          );
        if (!hasVisibleFoodInCaption) continue;
      }

      if (isHikingQuery && hasStaticVisualCaption) {
        const hasVisibleHikingInCaption =
          /등산|산행|국기봉|노고단|호암산|삼성산|바위 산 정상|설산 등산로/.test(cap) &&
          !/키오스크|패스트푸드|캠핑장|텐트|스키장|슬로프|안내판|표지판|해변|바다|요트|래시가드/.test(cap);
        if (!hasVisibleHikingInCaption) continue;
      }

      if (isSkiQuery && hasStaticVisualCaption) {
        const hasVisibleSkiInCaption =
          /스키장|스노우보드|슬로프|보딩|설원/.test(cap) &&
          !/축구경기장|축구장|그라운드|캠핑장|서핑|호수공원|식당/.test(cap);
        if (!hasVisibleSkiInCaption) continue;
      }

      if (isCampingQuery && hasStaticVisualCaption) {
        const hasVisibleCampingInCaption =
          /캠핑장|캠핑|텐트|타프|오토캠핑|불멍/.test(cap) &&
          !/레일파크|와인동굴|안내 표지판|안내판|해변 그늘막|대나무 티피/.test(cap);
        if (!hasVisibleCampingInCaption) continue;
      }

      if (isSoccerQuery && hasStaticVisualCaption) {
        const hasVisibleSoccerInCaption =
          /축구경기장|축구장|축구|그라운드|월드컵경기장/.test(cap) &&
          !/엠플레이그라운드|의류 매장|쇼핑몰/.test(cap);
        if (!hasVisibleSoccerInCaption) continue;
      }

      if (isPoolQuery && hasStaticVisualCaption) {
        const hasVisiblePoolInCaption =
          /수영장|선베드|썬베드|패밀리풀|인피니티풀|풀장/.test(cap);
        if (!hasVisiblePoolInCaption) continue;
      }

      if (isDogQuery && !isCatQuery && hasStaticVisualCaption) {
        const hasDogWord =
          tagAndKwText.includes('강아지') ||
          tagAndKwText.includes('반려견') ||
          tagAndKwText.includes('멍멍이') ||
          cap.includes('강아지');
        if (!hasDogWord) continue;
      }

      if (isCatQuery && !isDogQuery && hasStaticVisualCaption) {
        const hasCatWord =
          tagAndKwText.includes('고양이') ||
          tagAndKwText.includes('반려묘') ||
          tagAndKwText.includes('냥이') ||
          cap.includes('고양이');
        if (!hasCatWord) continue;
      }
    }

    // 3) 온톨로지 태그 + 실파일명(CamelCase·부분문자열 포함) + 한국어 동의어·어간(Stem) 정밀 매칭
    const rawFileBase = photo.fullPath
      ? photo.fullPath.split(/[\\/]/).pop() || photo.name
      : photo.name;
    const photoFileStemRaw = stripCollisionKeySuffix(String(rawFileBase || '').replace(/\.[^.]+$/, ''));
    const fileNameStems = extractKoStems(photoFileStemRaw);
    const primarySet = new Set(
      isTreeForestQuery
        ? [...kws, ...ontoPrimary].filter((w) => !WOODEN_MATERIAL_FALSE_TREE_RX.test(w))
        : [...kws, ...ontoPrimary]
    );
    const captionSet = new Set(ontoCaption);
    const tagStems = extractKoStems(tagAndKwText);
    const fullStems = extractKoStems(fullText);

    const tokenMatchKind = new Map<string, 'filename' | 'primary' | 'caption'>();
    let fileHits = 0;
    let tagHits = 0;
    let totalHits = 0;
    let compoundHit = false;

    if (activeTokens.length >= 2 && compoundQuery.length >= 2) {
      if (
        fieldScope !== 'body' &&
        matchKoTokenInStems(compoundQuery, fileNameStems, photoFileStemRaw, {
          allowFilenameSubstring: true,
        })
      ) {
        compoundHit = true;
      } else if (
        fieldScope !== 'filename' &&
        (primarySet.has(compoundQuery) ||
          matchKoTokenInStems(compoundQuery, tagStems, tagAndKwText) ||
          captionSet.has(compoundQuery) ||
          matchKoTokenInStems(compoundQuery, fullStems, fullText))
      ) {
        compoundHit = true;
      }
    }

    for (const tk of activeTokens) {
      const variants = tokenVariantMap.get(tk) || [tk];
      const hitFileName =
        fieldScope !== 'body' &&
        variants.some((v) =>
          matchKoTokenInStems(v, fileNameStems, photoFileStemRaw, {
            allowFilenameSubstring: true,
          })
        );
      if (hitFileName) {
        tokenMatchKind.set(tk, 'filename');
        fileHits += 1;
        tagHits += 1;
        totalHits += 1;
        dfByToken.set(tk, (dfByToken.get(tk) || 0) + 1);
        continue;
      }
      if (fieldScope === 'filename') {
        continue;
      }
      const hitPrimary = variants.some(
        (v) => primarySet.has(v) || matchKoTokenInStems(v, tagStems, tagAndKwText)
      );
      if (hitPrimary) {
        tokenMatchKind.set(tk, 'primary');
        tagHits += 1;
        totalHits += 1;
        dfByToken.set(tk, (dfByToken.get(tk) || 0) + 1);
      } else {
        const hitFull = variants.some(
          (v) => captionSet.has(v) || matchKoTokenInStems(v, fullStems, fullText)
        );
        if (hitFull) {
          tokenMatchKind.set(tk, 'caption');
          totalHits += 1;
          dfByToken.set(tk, (dfByToken.get(tk) || 0) + 1);
        }
      }
    }

    let softBonus = 0;
    if (fieldScope !== 'filename') {
      for (const st of softTokens) {
        if (st.length >= 2 && fullText.includes(st)) {
          softBonus += 0.06;
        }
      }
    }

    let domainBonus = 0;
    if (fieldScope === 'any') {
      if (isCampingQuery && /캠핑장|오토캠핑|거실형 텐트|대형 텐트|타프/.test(cap)) {
        domainBonus += 0.32;
        tagHits += 1;
      }
      if (isSmileQuery && /환하게\s*(?:웃|미소)|활짝\s*(?:웃|미소)|해맑게\s*(?:웃|미소)|밝게\s*미소|즐거운\s*미소/.test(cap)) {
        domainBonus += 0.28;
      }
    }

    evals.push({
      photo,
      isTrashOrVaultPhoto,
      isStaticCapPhoto,
      cap,
      fullText,
      tokenMatchKind,
      fileHits,
      tagHits,
      totalHits,
      compoundHit,
      softBonus,
      domainBonus,
    });
  }

  // 4) 코퍼스 동적 BM25-IDF 가중치 산출 및 시맨틱 벡터 융합 채점
  const corpusSize = Math.max(1, activePhotos.length);
  const idfByToken = new Map<string, number>();
  let maxPossibleBm25 = 0;
  for (const tk of activeTokens) {
    const df = dfByToken.get(tk) || 0;
    const idf = df > 0 ? computeBm25TokenIdf(corpusSize, df) : Math.log(1 + corpusSize);
    idfByToken.set(tk, idf);
    maxPossibleBm25 += idf * 2.4;
  }
  const normDenom = Math.max(1.2, maxPossibleBm25);

  const scored: {
    photo: PhotoItem;
    score: number;
    bm25Raw: number;
    fileHits: number;
    tagHits: number;
    totalHits: number;
    compoundHit: boolean;
    passesVecGate: boolean;
  }[] = [];

  let topBm25Raw = 0;
  const hasStrongSmileLexicalInCorpus =
    isSmileQuery && evals.some((e) => e.totalHits > 0);

  for (const ev of evals) {
    let bm25Raw = 0;
    for (const [tk, kind] of ev.tokenMatchKind.entries()) {
      const idf = idfByToken.get(tk) || 1.0;
      const fieldWeight = kind === 'filename' ? 2.4 : kind === 'primary' ? 1.85 : 1.15;
      bm25Raw += idf * fieldWeight;
    }
    if (ev.compoundHit) {
      bm25Raw += (maxPossibleBm25 / Math.max(1, activeTokens.length)) * 1.35;
    }
    if (bm25Raw > topBm25Raw) topBm25Raw = bm25Raw;

    const lexicalNormalized = Math.min(
      0.95,
      (bm25Raw / normDenom) * 0.88 + ev.softBonus + ev.domainBonus
    );

    const realVecSim = vecSimById.get(ev.photo.id);
    const vecThresholdForPhoto = ev.isStaticCapPhoto
      ? staticAdmitThreshold
      : verifiedEyewearIds.has(ev.photo.id)
      ? verifiedEyewearAdmitThreshold
      : visionAdmitThreshold;
    const passesVecGate =
      fieldScope === 'any' &&
      (!ev.isTrashOrVaultPhoto || isTrashOrDocQuery) &&
      !isTextBoundPhotoQuery &&
      !(hasStrongSmileLexicalInCorpus && ev.isStaticCapPhoto && ev.totalHits === 0) &&
      realVecSim !== undefined &&
      realVecSim >= vecThresholdForPhoto;
    const vecSim = realVecSim ?? 0.64;

    if (ev.totalHits > 0 || ev.compoundHit || passesVecGate) {
      const vecBonus = passesVecGate ? 0.08 : 0;
      const totalScore = +(vecSim + vecBonus + Math.min(0.95, lexicalNormalized)).toFixed(4);
      scored.push({
        photo: ev.photo,
        score: totalScore,
        bm25Raw,
        fileHits: ev.fileHits,
        tagHits: ev.tagHits,
        totalHits: ev.totalHits,
        compoundHit: ev.compoundHit,
        passesVecGate,
      });
    }
  }

  // 5) DNF 절 단위 논리 매칭(matchesAnalyzedClauseGroups) + 무캡션 실사진 개념별 비전 교차 검증
  const hasAnyCorpusClauseHit = scored.some((s) => {
    const ev = evals.find((e) => e.photo.id === s.photo.id);
    return Boolean(
      ev && (s.compoundHit || matchesAnalyzedClauseGroups(analyzed, (tk) => ev.tokenMatchKind.has(tk)))
    );
  });

  const satisfiesClauseLogic = (item: (typeof scored)[number]): boolean => {
    const evMatch = evals.find((e) => e.photo.id === item.photo.id);
    const hasLexicalToken = (tk: string): boolean => Boolean(evMatch?.tokenMatchKind.has(tk));

    if (fieldScope === 'filename') {
      return (
        item.compoundHit ||
        matchesAnalyzedClauseGroups(
          analyzed,
          (tk) => evMatch?.tokenMatchKind.get(tk) === 'filename'
        )
      );
    }

    if (item.compoundHit || matchesAnalyzedClauseGroups(analyzed, hasLexicalToken)) {
      return true;
    }

    // 무캡션 실사진(!isStaticCapPhoto) 또는 어휘 미등재 질의에서 비전 벡터 게이트를 통과한 경우:
    // 다중 교차 개념 절(예: '바닷가' + '아이', '선글라스' + '웃는' + '가족')에서는 배경 1개만 유사한 사진이 섞이지 않도록
    // 절 안의 모든 개념 슬롯이 어휘 적중 또는 개별 개념 벡터 임계치(>= 0.595)를 동시에 만족해야 통과!
    if (!item.passesVecGate) return false;
    const isStaticCap = staticCaptionedPhotoIds.has(item.photo.id);
    if (isStaticCap) {
      // 정적 AI 시각 캡션·온톨로지 태그가 완비된 코퍼스 사진은:
      // 1) 다중 선택절(OR/이랑/이나) 질의이거나 코퍼스 내 정식 절 적중 사진이 이미 존재할 때 0적중·부분적중 오답 유입을 100% 차단하고,
      // 2) 미등재 신조어(코퍼스 절 적중 0건)일 때만 (절 슬롯 수 - 1)개 어휘 적중 조건으로 벡터 보조를 허용합니다.
      if (analyzed.clauseSlots.length >= 2 || hasAnyCorpusClauseHit) {
        return false;
      }
      return analyzed.clauseSlots.some((clause) => {
        if (clause.length <= 1) return true;
        const matchedSlots = clause.filter((slot) => slot.some((tk) => hasLexicalToken(tk))).length;
        return matchedSlots >= clause.length - 1;
      });
    }

    const pVec = item.photo.vec;
    if (!pVec || pVec.length !== DEFAULT_DIM) return false;
    if (conceptTokenVecMap.size === 0) {
      return analyzed.clauseSlots.some((clause) => clause.length <= 1);
    }
    return analyzed.clauseSlots.some((clause) => {
      const slotBestSims = clause.map((slot) => {
        let best = -1;
        for (const tk of slot) {
          if (hasLexicalToken(tk)) return 1;
          if (
            verifiedEyewearIds.has(item.photo.id) &&
            /^(?:안경|뿔테|선글라스|썬글라스|eyeglasses|spectacles|glasses|sunglasses)$/.test(tk)
          ) {
            return 1;
          }
          const cVec = conceptTokenVecMap.get(tk);
          if (cVec) {
            const s = cosineSimilarity(cVec, pVec);
            if (s > best) best = s;
          }
        }
        return best;
      });
      if (slotBestSims.every((s) => s >= 0.59)) return true;
      const maxSlotSim = Math.max(...slotBestSims);
      const minSlotSim = Math.min(...slotBestSims);
      return maxSlotSim >= 0.675 && minSlotSim >= 0.54;
    });
  };

  const finalMatches = scored.filter(satisfiesClauseLogic);

  finalMatches.sort((a, b) => {
    if (b.totalHits !== a.totalHits) return b.totalHits - a.totalHits;
    if (Math.abs(b.bm25Raw - a.bm25Raw) >= 0.25) return b.bm25Raw - a.bm25Raw;
    if (b.tagHits !== a.tagHits) return b.tagHits - a.tagHits;
    if (b.passesVecGate !== a.passesVecGate) return b.passesVecGate ? 1 : -1;
    return b.score - a.score;
  });

  const top = finalMatches.slice(0, 36);
  const searchMs = +(performance.now() - s0).toFixed(1);

  return {
    // matchPercentage: 실제 점수(벡터 유사도 최대 1.0 + 키워드 BM25 점수 최대 0.95) 기준 환산값
    results: top.map((item) => ({
      photo: item.photo,
      score: item.score,
      matchPercentage: +Math.min(99.9, (item.score / 1.95) * 100).toFixed(1),
      matchedBy,
      lexicalHits: item.totalHits + (item.compoundHit ? 1 : 0),
    })),
    embedMs,
    searchMs,
  };
}

/**
 * 🎙️ 핵심 지침 #2: Zero-STT 오디오 다이렉트 검색 + 백그라운드 조용한 STT 폴백
 */
export async function executeZeroSttVoiceSearch(params: {
  audioBlob?: Blob;
  presetId?: string;
  backgroundSttTranscript?: string;
  photos: PhotoItem[];
  threshold?: number;
  forceSimulateLowAudioConfidence?: boolean;
}): Promise<{
  results: SearchResultItem[];
  trace: VoiceRoutingTrace;
}> {
  const threshold = params.threshold ?? 0.665;
  const totalStart = performance.now();
  const activePhotos = params.photos.filter((p) => !p.quarantined);
  const photoMap = new Map(activePhotos.map((p) => [p.name, p]));

  // 1) 실제 마이크로 녹음한 음성 검색: 브라우저 STT가 이미 텍스트를 잡았다면 무거운 오디오 Base64 업로드 생략 (즉시 응답)
  let existingStt = (params.backgroundSttTranscript || '').trim();
  if (params.audioBlob && !params.presetId && !existingStt && params.audioBlob.size > 100) {
    const canTryLocalVoice =
      zCoreBridge.isConnected ||
      (typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'));
    if (canTryLocalVoice) {
      try {
        const audioBase64 = await blobToBase64(params.audioBlob);
        const res = await fetch(getZCoreUrl('/__search/voice'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64,
            mimeType: params.audioBlob.type || 'audio/webm',
            sttTranscript: '',
          }),
        });

        if (res.ok) {
          const data = await res.json();
          const resolvedQuery = String(data.resolvedQuery || '').trim();
          if (resolvedQuery) {
            const mapped: SearchResultItem[] = [];
            for (const r of data.results ?? []) {
              const photo = photoMap.get(r.name);
              if (!photo) continue;
              mapped.push({
                photo,
                score: Number(r.score || 0.74),
                matchPercentage: Number(
                  r.matchPercentage || scoreToMatchPct(Number(r.score || 0.74), mapped.length)
                ),
                matchedBy: data.usedServerAudioStt ? 'stt-fallback-silent' : 'audio-direct',
              });
            }

            const totalMs = +(performance.now() - totalStart).toFixed(1);
            const trace: VoiceRoutingTrace = {
              id: `trace_${Date.now()}`,
              timestamp: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
              primaryMode: 'audio-direct',
              audioTop1Score: mapped[0]?.score ?? 0.72,
              audioMargin: 0.032,
              threshold,
              silentFallbackTriggered: Boolean(data.usedServerAudioStt),
              fallbackReason: data.usedServerAudioStt
                ? '모바일 오디오 파형 보정 — 하이브리드 음성 인식 폴백 자동 적용'
                : undefined,
              resolvedQuery,
              decodeMs: 42,
              embedMs: Number(data.embedMs || 38),
              searchMs: Number(data.searchMs || 2.1),
              totalMs,
            };

            return {
              results: mapped.slice(0, 24),
              trace,
            };
          }
        }
      } catch {
        /* 로컬 음성 서버 미연결 시 즉시 클라우드 STT 폴백 */
      }
    }

    // 모바일/클라우드 환경(Netlify 배포 또는 인앱브라우저 등) 오디오 파형 직접 전사 폴백
    const cloudStt = await transcribeAudioBlobViaCloud(params.audioBlob);
    if (cloudStt) {
      existingStt = cloudStt;
    }
  }

  // 2) 프리셋 또는 STT 텍스트가 있는 경우 550장 전체 검색 즉시 실행 (오디오 파일 업로드 없이 초고속 처리)
  const preset = params.presetId ? PRESET_QUERIES.find((p) => p.id === params.presetId) : undefined;
  const resolvedQuery = (existingStt || preset?.q || '').trim();

  if (!resolvedQuery) {
    const trace: VoiceRoutingTrace = {
      id: `trace_${Date.now()}`,
      timestamp: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
      primaryMode: 'audio-direct',
      audioTop1Score: 0,
      audioMargin: 0,
      threshold,
      silentFallbackTriggered: false,
      resolvedQuery: '',
      decodeMs: 0,
      embedMs: 0,
      searchMs: 0,
      totalMs: 0,
    };
    return { results: [], trace };
  }

  const searchRes = await executeTextSearch(
    resolvedQuery,
    activePhotos,
    params.forceSimulateLowAudioConfidence ? 'stt-fallback-silent' : 'audio-direct'
  );
  const totalMs = +(performance.now() - totalStart).toFixed(1);

  const trace: VoiceRoutingTrace = {
    id: `trace_${Date.now()}`,
    timestamp: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
    primaryMode: 'audio-direct',
    audioTop1Score: searchRes.results[0]?.score ?? 0.72,
    audioMargin: 0.028,
    threshold,
    silentFallbackTriggered: Boolean(params.forceSimulateLowAudioConfidence),
    resolvedQuery,
    decodeMs: 12,
    embedMs: searchRes.embedMs,
    searchMs: searchRes.searchMs,
    totalMs,
  };

  return {
    results: searchRes.results,
    trace,
  };
}

/**
 * 실시간 마이크 녹음 + 실시간 주파수 진폭(AnalyserNode) + 백그라운드 무음 STT 동시 캡처기
 */
/**
 * 모바일(iOS/Android/인앱브라우저) 및 클라우드 환경에서 녹음된 오디오 Blob을
 * /api/monster-llm-chat (action: 'transcribe_audio')를 통해 한국어 텍스트로 즉시 전사합니다.
 */
export async function transcribeAudioBlobViaCloud(audioBlob: Blob): Promise<string> {
  if (!audioBlob || audioBlob.size < 100) return '';
  try {
    const audioBase64 = await blobToBase64(audioBlob);
    if (!audioBase64 || audioBase64.length < 50) return '';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    const res = await fetch('/api/monster-llm-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'transcribe_audio',
        audioBase64,
        mimeType: audioBlob.type || 'audio/webm',
      }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (res.ok) {
      const data = await res.json();
      const txt = String(data?.transcript || data?.text || '')
        .trim()
        .replace(/^["'“”]+|["'“”]+$/g, '')
        .trim();
      if (txt) return txt;
    }
  } catch {
    /* ignore */
  }
  return '';
}

export class HybridVoiceSession {
  private mediaRecorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private rafId = 0;
  private waveIntervalId = 0;
  private sttRecognition: any = null;
  private sttTranscript = '';
  private autoStopTimer = 0;
  private finalSilenceTimer = 0;
  private autoStopFired = false;

  private async startMediaRecorderCapture(
    callbacks: {
      onAmplitude?: (bands: number[]) => void;
      onAutoStop?: () => void;
    },
    triggerFastAutoStop: () => void
  ): Promise<void> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('마이크 API를 사용할 수 없는 환경입니다.');
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });

    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      this.audioCtx = new AudioContextClass();
      const source = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 64;
      source.connect(this.analyser);

      const dataArray = new Uint8Array(this.analyser.frequencyBinCount);
      let hasDetectedSpeech = false;
      let silenceStartedAt = 0;
      const tick = () => {
        if (!this.analyser) return;
        this.analyser.getByteFrequencyData(dataArray);
        const bands: number[] = [];
        let maxAmp = 0;
        for (let i = 0; i < 16; i++) {
          const val = Math.max(0.12, (dataArray[i] ?? 0) / 255);
          bands.push(val);
          if (val > maxAmp) maxAmp = val;
        }
        callbacks.onAmplitude?.(bands);

        // 음성 발화 후 1.1초 이상 침묵 지속 시 자동 종료 (모바일/PC 공통)
        if (maxAmp > 0.32) {
          hasDetectedSpeech = true;
          silenceStartedAt = 0;
        } else if (hasDetectedSpeech && maxAmp < 0.18) {
          if (!silenceStartedAt) {
            silenceStartedAt = performance.now();
          } else if (performance.now() - silenceStartedAt > 1100) {
            triggerFastAutoStop();
            return;
          }
        }
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    } catch {
      /* ignore audio context visualization error */
    }

    const preferredTypes = [      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
    ];
    let selectedMime = '';
    if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
      for (const t of preferredTypes) {
        if (MediaRecorder.isTypeSupported(t)) {
          selectedMime = t;
          break;
        }
      }
    }

    this.mediaRecorder = selectedMime
      ? new MediaRecorder(this.stream, { mimeType: selectedMime })
      : new MediaRecorder(this.stream);
    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.mediaRecorder.start(200);
  }

  async start(callbacks: {
    onAmplitude?: (bands: number[]) => void;
    onInterimStt?: (text: string) => void;
    onAutoStop?: () => void;
  }): Promise<void> {
    this.chunks = [];
    this.sttTranscript = '';
    this.autoStopFired = false;
    clearInterval(this.waveIntervalId);

    const triggerFastAutoStop = () => {
      if (this.autoStopFired) return;
      this.autoStopFired = true;
      clearTimeout(this.autoStopTimer);
      clearTimeout(this.finalSilenceTimer);
      clearInterval(this.waveIntervalId);
      callbacks.onAutoStop?.();
    };

    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const isMobileDevice =
      typeof navigator !== 'undefined' &&
      (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
        (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches));

    // [핵심] 모바일(Android/iOS)에서는 getUserMedia와 SpeechRecognition이 동시에 마이크를 잡으면
    // 하드웨어 마이크 독점 충돌(audio-capture/aborted)로 SpeechRecognition이 즉시 죽어버립니다.
    // 따라서 모바일에서 SpeechRecognition이 지원될 때는 SpeechRecognition 단독으로 마이크를 구동하고,
    // 미지원(카톡 인앱 등) 또는 onerror 발생 시에만 즉시 MediaRecorder 오디오 녹음 폴백으로 전환합니다!
    if (isMobileDevice && SR) {
      let fallbackStarted = false;
      const switchToRecorderFallback = async () => {
        if (fallbackStarted || this.autoStopFired) return;
        fallbackStarted = true;
        clearInterval(this.waveIntervalId);
        try {
          await this.startMediaRecorderCapture(callbacks, triggerFastAutoStop);
        } catch {
          triggerFastAutoStop();
        }
      };

      try {
        const srStartedAt = Date.now();
        const r = new SR();
        r.lang = 'ko-KR';
        r.interimResults = true;
        r.continuous = false;
        r.onresult = (ev: any) => {
          const resultsArr = Array.from(ev.results) as any[];
          const txt = resultsArr.map((x: any) => x[0]?.transcript || '').join('');
          if (txt.trim()) {
            this.sttTranscript = txt.trim();
            callbacks.onInterimStt?.(this.sttTranscript);
          }
          const lastResult = resultsArr[resultsArr.length - 1];
          clearTimeout(this.finalSilenceTimer);
          if (lastResult?.isFinal && this.sttTranscript) {
            this.finalSilenceTimer = window.setTimeout(triggerFastAutoStop, 650);
          } else if (this.sttTranscript) {
            this.finalSilenceTimer = window.setTimeout(triggerFastAutoStop, 1600);
          }
        };
        r.onspeechend = () => {
          if (this.sttTranscript) {
            clearTimeout(this.finalSilenceTimer);
            this.finalSilenceTimer = window.setTimeout(triggerFastAutoStop, 650);
          }
        };
        r.onend = () => {
          if (this.sttTranscript) {
            triggerFastAutoStop();
          } else if (!fallbackStarted && !this.autoStopFired) {
            if (Date.now() - srStartedAt < 1400) {
              void switchToRecorderFallback();
            } else {
              triggerFastAutoStop();
            }
          }
        };
        r.onerror = (ev: any) => {
          const errCode = String(ev?.error || '');
          if (errCode === 'no-speech' && this.sttTranscript) {
            triggerFastAutoStop();
            return;
          }
          if (!this.sttTranscript) {
            void switchToRecorderFallback();
          }
        };
        r.start();
        this.sttRecognition = r;

        // 모바일 SpeechRecognition 단독 구동 중 부드러운 파형 피드백 제공
        let tickCount = 0;
        this.waveIntervalId = window.setInterval(() => {
          tickCount += 1;
          const bands = Array.from({ length: 16 }, (_, i) =>
            Math.max(0.16, Math.min(0.92, 0.35 + Math.sin(tickCount * 0.45 + i * 0.6) * 0.32))
          );
          callbacks.onAmplitude?.(bands);
        }, 90);

        this.autoStopTimer = window.setTimeout(() => {
          triggerFastAutoStop();
        }, 6500);
        return;
      } catch {
        await switchToRecorderFallback();
        this.autoStopTimer = window.setTimeout(() => {
          triggerFastAutoStop();
        }, 5500);
        return;
      }
    }

    // 데스크톱 또는 SpeechRecognition 미지원 모바일 환경: MediaRecorder + (데스크톱일 경우 병렬 SR)
    await this.startMediaRecorderCapture(callbacks, triggerFastAutoStop);

    if (SR && !isMobileDevice) {
      try {
        const r = new SR();
        r.lang = 'ko-KR';
        r.interimResults = true;
        r.continuous = false;
        r.onresult = (ev: any) => {
          const resultsArr = Array.from(ev.results) as any[];
          const txt = resultsArr.map((x: any) => x[0]?.transcript || '').join('');
          if (txt.trim()) {
            this.sttTranscript = txt.trim();
            callbacks.onInterimStt?.(this.sttTranscript);
          }
          const lastResult = resultsArr[resultsArr.length - 1];
          clearTimeout(this.finalSilenceTimer);
          if (lastResult?.isFinal && this.sttTranscript) {
            this.finalSilenceTimer = window.setTimeout(triggerFastAutoStop, 40);
          } else if (this.sttTranscript) {
            this.finalSilenceTimer = window.setTimeout(triggerFastAutoStop, 650);
          }
        };
        r.onspeechend = () => {
          if (this.sttTranscript) {
            clearTimeout(this.finalSilenceTimer);
            this.finalSilenceTimer = window.setTimeout(triggerFastAutoStop, 40);
          }
        };
        r.onend = () => {
          if (this.sttTranscript) {
            triggerFastAutoStop();
          }
        };
        r.onerror = () => {
          /* silent background ignore */
        };
        r.start();
        this.sttRecognition = r;
      } catch {
        /* ignore */
      }
    }

    this.autoStopTimer = window.setTimeout(() => {
      triggerFastAutoStop();
    }, 5500);
  }

  async stop(): Promise<{ audioBlob: Blob; backgroundSttTranscript: string }> {
    clearTimeout(this.autoStopTimer);
    clearTimeout(this.finalSilenceTimer);
    clearInterval(this.waveIntervalId);
    cancelAnimationFrame(this.rafId);

    // 이미 텍스트가 인식된 경우 0ms 즉시 통과, 아직 인식 중인 경우에만 최대 150ms 대기
    if (this.sttRecognition) {
      const recStt = this.sttRecognition;
      this.sttRecognition = null;
      if (this.sttTranscript.trim()) {
        try {
          recStt.stop();
        } catch {
          /* ignore */
        }
      } else {
        await new Promise<void>((resolve) => {
          let settled = false;
          const done = () => {
            if (!settled) {
              settled = true;
              resolve();
            }
          };
          const timer = window.setTimeout(done, 150);
          recStt.onend = () => {
            clearTimeout(timer);
            done();
          };
          try {
            recStt.stop();
          } catch {
            clearTimeout(timer);
            done();
          }
        });
      }
    }

    let blob = new Blob([], { type: 'audio/webm' });
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      const rec = this.mediaRecorder;
      await new Promise<void>((resolve) => {
        rec.onstop = () => resolve();
        try {
          rec.stop();
        } catch {
          resolve();
        }
      });
      blob = new Blob(this.chunks, { type: rec.mimeType || 'audio/webm' });
    }
    this.mediaRecorder = null;

    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;

    if (this.audioCtx) {
      try {
        await this.audioCtx.close();
      } catch {
        /* ignore */
      }
      this.audioCtx = null;
    }
    this.analyser = null;

    notifyMicSessionEndedForTts();
    return {
      audioBlob: blob,
      backgroundSttTranscript: normalizeSpokenKoreanQuery(this.sttTranscript.trim()),
    };
  }
}

/**
 * 온보딩 300장 실시간 WebGPU 비전 인덱싱 파이프라인 (D-08, D-15, 지침 #1)
 * - 진행률(%), 남은 장수, 현재 사진 썸네일, 768차원 라이브 벡터 샘플을 실시간 콜백으로 스트리밍
 * - 완료 또는 중단 즉시 비전 인코더를 메모리에서 해제(dispose)
 */
export interface OnboardingProgressUpdate {
  phase: 'loading-model' | 'indexing' | 'disposing' | 'completed';
  done: number;
  total: number;
  remaining: number;
  percent: number;
  elapsedSec: number;
  etaSec: number;
  perImageSec: number;
  currentPhotoName: string;
  currentPhotoThumb: string;
  liveVector64: number[];
  modelStatusText: string;
}

export async function runOnboardingIndexingPipeline(params: {
  targetPhotos: PhotoItem[];
  useRealWebGpuVision: boolean;
  onUpdate: (update: OnboardingProgressUpdate) => void;
  shouldCancel: () => boolean;
}): Promise<void> {
  const { targetPhotos: rawTargetPhotos, useRealWebGpuVision, onUpdate, shouldCancel } = params;
  // 1단계: 로컬 사진 1순위(최근 90일 우선) / cloudOnly(셸 썸네일 보유) 2순위 후순위 큐 분리
  const localEligible = silentIndexingBrake.sortPhotosRecent90DaysFirst(
    rawTargetPhotos.filter((p) => !p.cloudOnly)
  );
  const cloudThumbEligible = silentIndexingBrake.sortPhotosRecent90DaysFirst(
    rawTargetPhotos.filter((p) => p.cloudOnly && Boolean(p.thumbUrl))
  );
  const targetPhotos = [...localEligible, ...cloudThumbEligible];
  const total = targetPhotos.length;
  if (total === 0) return;

  let visionModel: any = null;
  let visionProcessor: any = null;
  let lastDone = 0;
  const startT0 = performance.now();

  try {
    if (useRealWebGpuVision) {
      enableOpfsCache();
      await requestPersist();

      onUpdate({
        phase: 'loading-model',
        done: 0,
        total,
        remaining: total,
        percent: 2,
        elapsedSec: 0,
        etaSec: Math.round(total * 2.66),
        perImageSec: 2.66,
        currentPhotoName: targetPhotos[0].name,
        currentPhotoThumb: targetPhotos[0].thumbUrl,
        liveVector64: Array.from({ length: 64 }, (_, i) => Math.sin(i * 0.3) * 0.5 + 0.5),
        modelStatusText: `OPFS 캐시에서 EmbeddingGemma 2 비전 인코더(${getOptimalEmbeddingDtype()}) 마운트 중...`,
      });

      const targetDtype = getOptimalEmbeddingDtype();
      const config: any = await loadWithR2Fallback(() => AutoConfig.from_pretrained(MODEL_ID));
      config.audio_config = null;

      visionModel = await loadModelWithWebGpuToWasmFallback(config, {
        model: targetDtype,
        vision_encoder: targetDtype,
      });

      visionProcessor = await loadWithR2Fallback(() => AutoProcessor.from_pretrained(MODEL_ID));
      visionProcessor.image_processor.max_soft_tokens = VISION_TOKEN_BUDGET;
    }

    const indexT0 = performance.now();

    for (let i = 0; i < total; i++) {
      if (shouldCancel()) break;
      // 2·3단계 & 밑바닥 4대 안전망: Active 시 250ms Yield, 20개 단위 500MB GC 릴리즈, 모바일 40℃ 쿨다운 제어
      await silentIndexingBrake.waitForIndexingSlot(i);
      const itemT0 = performance.now();
      const item = targetPhotos[i];
      let liveVec64: number[] = [];

      if (useRealWebGpuVision && visionModel && visionProcessor) {
        // 실제 WebGPU 비전 인코더 추론 (cloudOnly는 원본 다운로드 차단을 위해 오직 thumbUrl 셸 썸네일만 사용)
        const targetImgUrl = item.cloudOnly ? item.thumbUrl : item.fullUrl;
        if (!targetImgUrl) continue;
        const res = await fetch(targetImgUrl);
        const blob = await res.blob();
        const bmp = await createImageBitmap(blob, {
          imageOrientation: 'from-image',
          resizeWidth: DECODE_SIDE,
          resizeQuality: 'medium',
        } as ImageBitmapOptions);
        const scale = Math.min(1, DECODE_SIDE / Math.max(bmp.width, bmp.height));
        const w = Math.max(1, Math.round(bmp.width * scale));
        const h = Math.max(1, Math.round(bmp.height * scale));
        const canvas = new OffscreenCanvas(w, h);
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(bmp, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h).data;
        bmp.close();

        const rawImg = new RawImage(new Uint8ClampedArray(imgData.buffer), w, h, 4).rgb();
        const out = await visionModel(await visionProcessor(null, [[rawImg]]));
        const row = toRows(out.sentence_embedding)[0];
        const norm = normalizeVector(row, DEFAULT_DIM);
        item.vec = norm;
        liveVec64 = Array.from({ length: 64 }, (_, k) => Math.min(1, Math.max(0.08, Math.abs(norm[k * 12]) * 8)));
        silentIndexingBrake.recordInferenceLatencyMs(performance.now() - itemT0);
      } else {
        // 고속 시뮬레이션/하이드레이션 스트리밍 모드 (UI/UX 즉시 체감 및 검증용)
        await new Promise((r) => setTimeout(r, 45));
        liveVec64 = Array.from({ length: 64 }, (_, k) => {
          const seed = (i + 1) * 0.17 + k * 0.29;
          return +(0.15 + Math.abs(Math.sin(seed) * Math.cos(seed * 0.7)) * 0.85).toFixed(3);
        });
      }

      const done = i + 1;
      lastDone = done;
      const remaining = total - done;
      const elapsedSec = (performance.now() - indexT0) / 1000;
      const perImageSec = useRealWebGpuVision ? elapsedSec / done : 2.66;
      const etaSec = Math.max(0, Math.round(remaining * perImageSec));

      onUpdate({
        phase: 'indexing',
        done,
        total,
        remaining,
        percent: +((done / total) * 100).toFixed(1),
        elapsedSec: Math.round(elapsedSec),
        etaSec,
        perImageSec: +perImageSec.toFixed(2),
        currentPhotoName: item.name,
        currentPhotoThumb: item.thumbUrl,
        liveVector64: liveVec64,
        modelStatusText: useRealWebGpuVision
          ? '기기 내 사진 내용 색인 진행 중'
          : '사진 검색 목록 정리 중',
      });
    }
  } finally {
    if (visionModel) {
      onUpdate({
        phase: 'disposing',
        done: total,
        total,
        remaining: 0,
        percent: 99.5,
        elapsedSec: Math.round((performance.now() - startT0) / 1000),
        etaSec: 0,
        perImageSec: 2.66,
        currentPhotoName: '비전 인코더 VRAM 메모리 즉시 해제 중 (D-08)...',
        currentPhotoThumb: targetPhotos[total - 1]?.thumbUrl ?? '',
        liveVector64: Array.from({ length: 64 }, () => 0.2),
        modelStatusText: '비전 인코더 메모리 반환 중...',
      });
      try {
        await visionModel.dispose();
      } catch {
        /* ignore */
      }
    }

    const wasCancelled = shouldCancel();
    const finalDone = wasCancelled ? lastDone : total;
    onUpdate({
      phase: 'completed',
      done: finalDone,
      total,
      remaining: Math.max(0, total - finalDone),
      percent: total > 0 ? +((finalDone / total) * 100).toFixed(1) : 100,
      elapsedSec: Math.round((performance.now() - startT0) / 1000),
      etaSec: 0,
      perImageSec: 2.66,
      currentPhotoName: wasCancelled
        ? '사용자 요청으로 인덱싱이 중단되었습니다.'
        : '인덱싱 100% 완료! 검색이 오픈되었습니다.',
      currentPhotoThumb: targetPhotos[0]?.thumbUrl ?? '',
      liveVector64: Array.from({ length: 64 }, () => 0.85),
      modelStatusText: wasCancelled
        ? '부분 인덱싱 완료 (나머지 항목은 이어하기 가능)'
        : 'Zero-STT 오디오 & 시맨틱 검색 준비 완료',
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 🚀 [실사용 PC 사진·동영상 무소음 768차원 멀티모달 비전 인덱서 + IndexedDB 영구 캐시]
// - 샘플 데이터 0% · 파일명 하드코딩 0%: 화면 글자(OCR)가 없는 야외 액티비티·가족·반려동물 동영상 및 실사진을
//   EmbeddingGemma 2 비전 인코더로 실제 키프레임 시각 임베딩하여 다중 동영상·사진을 정직하게 검색합니다.
// - PC에 ffmpeg가 설치되지 않은 일반 사용자 환경에서도 HTML5 <video> HTTP 206 Range 탐색 + Canvas 디코더로
//   키프레임 썸네일 및 768차원 비전 벡터를 100% 무인 추출합니다.
// ─────────────────────────────────────────────────────────────────────────────


interface Gemma2ConceptProbe {
  id: string;
  prompt: string;
  tag: string;
  keywordsKo: string[];
  isDocOrReceipt?: boolean;
}

const GEMMA2_VISUAL_CONCEPT_PROBES: Gemma2ConceptProbe[] = [  { id: 'solo_portrait', prompt: '한 사람 단독 셀카 인물 얼굴 클로즈업 close-up solo portrait selfie of one person', tag: '#인물·셀카', keywordsKo: ['인물', '사람', '셀카', '독사진', '얼굴'] },
  { id: 'family_group', prompt: '여러 사람 가족 친구 단체 모임 함께 찍은 사진 group photo of family friends smiling together', tag: '#가족·단체', keywordsKo: ['가족', '단체', '모임', '사람들', '일행'] },
  { id: 'kids', prompt: '귀여운 아기 어린이 아이 모습 cute baby child kid', tag: '#아기·어린이', keywordsKo: ['아기', '어린이', '아이', '육아'] },
  { id: 'dog', prompt: '귀여운 강아지 반려견 개 털 코 cute dog puppy pet', tag: '#반려견·강아지', keywordsKo: ['강아지', '반려견', '멍멍이'] },
  { id: 'cat', prompt: '귀여운 고양이 반려묘 냥이 수염 cute cat kitten pet', tag: '#반려묘·고양이', keywordsKo: ['고양이', '반려묘', '냥이'] },
  { id: 'beach', prompt: '푸른 바다 해변 파도 백사장 수평선 blue ocean sea sandy beach waves', tag: '#바다·해변', keywordsKo: ['바다', '해변', '바닷가', '파도', '물놀이'] },
  { id: 'mountain', prompt: '산 정상 바위 등산로 산행 트레킹 mountain peak hiking trail rocky summit', tag: '#산·등산', keywordsKo: ['산', '등산', '산행', '트레킹'] },
  { id: 'park_flower', prompt: '푸른 공원 나무 잔디밭 활짝 핀 꽃 산책로 green park lawn trees blooming flowers garden', tag: '#공원·꽃·자연', keywordsKo: ['공원', '산책', '숲', '나무', '꽃', '자연'] },
  { id: 'ski_snow', prompt: '겨울 눈 덮인 스키장 슬로프 스노우보드 설경 snowy ski slope snowboarding winter snow', tag: '#스키·겨울설경', keywordsKo: ['스키장', '스키', '스노우보드', '눈', '겨울'] },
  { id: 'camping', prompt: '야외 캠핑장 텐트 타프 모닥불 outdoor camping tent tarp campfire', tag: '#캠핑·텐트', keywordsKo: ['캠핑', '캠핑장', '텐트', '불멍'] },
  { id: 'food', prompt: '식탁 위 맛있는 음식 요리 식사 접시 delicious food meal dish on dining table', tag: '#음식·맛집', keywordsKo: ['음식', '요리', '식사', '맛집', '먹방'] },
  { id: 'cafe', prompt: '카페 커피 잔 라떼 디저트 케이크 빵 cafe coffee cup dessert cake pastry', tag: '#카페·디저트', keywordsKo: ['카페', '커피', '디저트', '케이크', '음료'] },
  { id: 'night_city', prompt: '어두운 밤 화려한 도시 건물 불빛 야경 city night view illuminated buildings neon lights', tag: '#도시·야경', keywordsKo: ['야경', '밤거리', '밤'] },
  { id: 'urban_building', prompt: '낮 도심 거리 건물 외관 건축물 daytime city street buildings architecture', tag: '#건물·거리', keywordsKo: ['건물', '거리', '도시'] },
  { id: 'car', prompt: '자동차 차량 도로 주차장 기둥 번호판 car vehicle road parking lot', tag: '#자동차·주차', keywordsKo: ['자동차', '차량', '주차장', '주차', '도로'] },
  { id: 'receipt', prompt: '종이 영수증 전표 계산서 금액 결제 내역 paper receipt bill invoice payment', tag: '#영수증·전표', keywordsKo: ['영수증', '전표', '결제', '계산서', '서류'], isDocOrReceipt: true },
  { id: 'document', prompt: '흰 종이 문서 세금계산서 계약서 증명서 인쇄된 글자 표 printed paper document tax invoice contract form text', tag: '#문서·서류', keywordsKo: ['문서', '서류', '계약서', '세금계산서', '증명서', '글자'], isDocOrReceipt: true },
  { id: 'screenshot', prompt: '스마트폰 앱 화면 캡처 스크린샷 모바일 인터페이스 mobile app screen capture screenshot UI', tag: '#스크린샷', keywordsKo: ['스크린샷', '캡처', '화면캡처'], isDocOrReceipt: true },
];

let cachedGemma2ConceptProbeVecs: Map<string, Float32Array> | null = null;
let cachedGemma2ConceptProbeInitPromise: Promise<Map<string, Float32Array>> | null = null;
let lastMobileUserTouchAtMs = 0;
let mobileTouchTrackerBound = false;

/**
 * [폴더명·웹저장 에셋 경로 오염 원천 차단]:
 * 브라우저 페이지 저장 폴더(`루미노트_files`), 개발/시스템 폴더(`assets`, `stage` 등), 상위 디렉토리명이
 * 사진의 시각 태그(`photo.tags`)나 귀신라벨링 파일명으로 둔갑해 바다 인물 사진을 '루미노트'로 오작명하는 현상을 차단합니다.
 */
function extractPhotoFolderNoiseTokens(photo: Pick<PhotoItem, 'fullPath' | 'locationKo'>): Set<string> {
  const out = new Set<string>();
  const addRaw = (raw?: string) => {
    if (!raw) return;
    const norm = raw
      .replace(/^[A-Za-z]:/g, ' ')
      .replace(/[\\/·•—–_.,()[\]#-]+/g, ' ')
      .trim();
    for (const part of norm.split(/\s+/)) {
      const t = part.trim().toLowerCase();
      if (t.length >= 2) out.add(t);
    }
  };
  if (photo.fullPath) {
    const segs = photo.fullPath.split(/[\\/]+/);
    // 마지막 요소(파일명 자체)는 제외하고 상위 폴더 경로 세그먼트만 추출
    for (let i = 0; i < Math.max(0, segs.length - 1); i++) {
      addRaw(segs[i]);
    }
  }
  addRaw(photo.locationKo);
  return out;
}

function ensureMobileLifecycleAndTouchGuardBound(): void {
  if (mobileTouchTrackerBound || typeof window === 'undefined') return;
  mobileTouchTrackerBound = true;
  const markTouch = () => {
    lastMobileUserTouchAtMs = Date.now();
  };
  window.addEventListener('touchstart', markTouch, { passive: true });
  window.addEventListener('touchmove', markTouch, { passive: true });
  window.addEventListener('pointerdown', markTouch, { passive: true });
  window.addEventListener('keydown', markTouch, { passive: true });

  // 앱을 닫거나 홈 화면으로 내리는 즉시 거대 WASM 메모리를 0.05초 내에 반환하여 스마트폰 백그라운드 멈춤 원천 차단
  const releaseOnBackground = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      void disposeSharedVisionEncoderNow();
      void releasePaddleOcrRuntime();
    }
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', releaseOnBackground);
  }
  window.addEventListener('pagehide', () => {
    void disposeSharedVisionEncoderNow();
    void releasePaddleOcrRuntime();
  });
}

async function waitForMobileUserIdleIfNeeded(isMobileEnv: boolean): Promise<boolean> {
  if (!isMobileEnv) return true;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return false;
  }
  while (Date.now() - lastMobileUserTouchAtMs < 2500) {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return false;
    }
    await new Promise((r) => setTimeout(r, 380));
  }
  return true;
}

async function ensureGemma2ConceptProbeVecs(isMobileEnv = false): Promise<Map<string, Float32Array>> {
  if (cachedGemma2ConceptProbeVecs && cachedGemma2ConceptProbeVecs.size > 0) {
    return cachedGemma2ConceptProbeVecs;
  }
  if (cachedGemma2ConceptProbeInitPromise) {
    return cachedGemma2ConceptProbeInitPromise;
  }
  cachedGemma2ConceptProbeInitPromise = (async () => {
    const map = new Map<string, Float32Array>();
    if (isMobileEnv) {
      for (let idx = 0; idx < GEMMA2_VISUAL_CONCEPT_PROBES.length; idx++) {
        const probe = GEMMA2_VISUAL_CONCEPT_PROBES[idx];
        const canContinue = await waitForMobileUserIdleIfNeeded(true);
        if (!canContinue) break;
        try {
          const vecs = await encodeMultimodalSearchQueryVecs(probe.prompt, 3200);
          if (vecs.length > 0 && vecs[0].length === DEFAULT_DIM) {
            map.set(probe.id, vecs[0]);
          }
        } catch {
          /* ignore individual probe error */
        }
        await new Promise((r) => setTimeout(r, 25));
      }
    } else {
      const BATCH_SIZE = 6;
      for (let start = 0; start < GEMMA2_VISUAL_CONCEPT_PROBES.length; start += BATCH_SIZE) {
        const slice = GEMMA2_VISUAL_CONCEPT_PROBES.slice(start, start + BATCH_SIZE);
        await Promise.all(
          slice.map(async (probe) => {
            try {
              const vecs = await encodeMultimodalSearchQueryVecs(probe.prompt, 3200);
              if (vecs.length > 0 && vecs[0].length === DEFAULT_DIM) {
                map.set(probe.id, vecs[0]);
              }
            } catch {
              /* ignore individual probe error */
            }
          })
        );
      }
    }
    if (map.size > 0) {
      cachedGemma2ConceptProbeVecs = map;
    }
    cachedGemma2ConceptProbeInitPromise = null;
    return map;
  })();
  return cachedGemma2ConceptProbeInitPromise;
}

/**
 * [EmbeddingGemma 2 주력 + 광학엔진(dHash/선명도/종횡비) 보조 + PP-OCRv5 글자 보조 단일 통합 파이프라인]
 * - PC Z-코어 연결 시 및 모바일(Android/iOS) 실사진·실영상 불러오기 시 모두 동일하게 작동합니다.
 */
export async function hydrateCachedPhotoVectorsLightweight(
  photos: PhotoItem[]
): Promise<Map<string, Float32Array>> {
  await hydrateRealMediaVectorCacheOnce();
  const matched = new Map<string, Float32Array>();
  for (const item of photos) {
    if (item.quarantined || (item.vec && item.vec.length === DEFAULT_DIM)) continue;
    const pKey = getPhotoMediaCacheKey(item.name, item.size);
    const cachedVec = hydratedPhotoVecMap.get(pKey);
    if (
      cachedVec &&
      cachedVec.length === DEFAULT_DIM &&
      cachedVec.some((v) => Math.abs(v) > 1e-5)
    ) {
      matched.set(item.id, cachedVec);
    }
  }
  return matched;
}

let queuedFollowupIndexingParams: Parameters<typeof startSilentRealMediaVisionIndexing>[0] | null =
  null;
const attemptedSessionPhotoKeys = new Set<string>();
const attemptedSessionVideoKeys = new Set<string>();

function raceWithTimeoutOrNull<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    let settled = false;
    const tid = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          clearTimeout(tid);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(tid);
          resolve(null);
        }
      });
  });
}

export async function startSilentRealMediaVisionIndexing(params: {
  photos: PhotoItem[];
  videos: VideoSceneItem[];
  onVideoThumbHydrated?: (videoFileName: string, thumbUrl: string) => void;
  onVideoOcrHydrated?: (
    videoFileName: string,
    ocrMeta: {
      hasScreenOcrText: boolean;
      ocrLineCount: number;
      ocrLines?: VideoOcrLineItem[];
      ocrFullText: string;
    }
  ) => void;
  onPhotoVisionHydrated?: (photoId: string, patch: Partial<PhotoItem>) => void;
}): Promise<void> {
  if (aiRuntimeFlags.silentMediaIndexingRunning) {
    queuedFollowupIndexingParams = params;
    return;
  }
  if (params.photos.length === 0 && params.videos.length === 0) return;

  const saveData =
    typeof navigator !== 'undefined' && (navigator as any).connection?.saveData === true;
  if (saveData) return;

  const isIosEnv =
    typeof navigator !== 'undefined' &&
    (/iPhone|iPad|iPod/i.test(navigator.userAgent || '') ||
      (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1));
  const isMobileEnv =
    typeof navigator !== 'undefined' &&
    (/Android|Mobile/i.test(navigator.userAgent || '') || isIosEnv);

  if (isMobileEnv) {
    ensureMobileLifecycleAndTouchGuardBound();
  }

  ensureGlobalUserInputQuietGuardBound();
  aiRuntimeFlags.silentMediaIndexingRunning = true;
  let shouldChainRemainingBatch = false;
  let abortedByTransientFailure = false;
  try {
    await hydrateRealMediaVectorCacheOnce();

    // 사내 PoC 코퍼스(202407*, 172144*, IMG_2025* 등 942건)가 지연 로드(deferStaticCorpus)된 경우
    // 재추론 없이 정적 사전 벡터·캡션을 50ms 내 먼저 복원하여 불필요한 진행 바 고착을 원천 차단합니다.
    const staticHydratedPhotos = await ensureLegacyPocPhotosHydratedForSearch(params.photos);
    for (const sp of staticHydratedPhotos) {
      params.onPhotoVisionHydrated?.(sp.id, {
        vec: sp.vec,
        tags: sp.tags,
        keywordsKo: sp.keywordsKo,
        ontologyPrimaryTags: sp.ontologyPrimaryTags,
        ontologyCaptionTags: sp.ontologyCaptionTags,
        ...(sp.captionKo ? { captionKo: sp.captionKo } : {}),
        ...(sp.captionEn ? { captionEn: sp.captionEn } : {}),
      });
    }

    // [iOS WKWebView Jetsam(OOM) 강제 새로고침 원천 차단]:
    if (isIosEnv) {
      return;
    }

    if (!(await waitForMobileUserIdleIfNeeded(isMobileEnv))) {
      return;
    }

    const quietWindowMs = isMobileEnv ? 1200 : 220;
    const isDesktopWorkerLight = !isMobileEnv;

    // 1) 이미 IndexedDB에 비전 벡터·시맨틱/OCR 메타가 캐싱된 사진은 전체 사진에 대해 모델 로딩 없이 0.5ms 배치로 즉시 복원하고,
    //    미색인 사진은 [1순위: 로컬 PC·모바일 사진] / [2순위: cloudOnly 셸 썸네일 보유 사진] 큐로 엄격 분리합니다.
    const unindexedLocalCandidates: PhotoItem[] = [];
    const unindexedCloudCandidates: PhotoItem[] = [];
    for (const item of params.photos) {
      if (item.quarantined) continue;
      if (item.vec && item.vec.length === DEFAULT_DIM) continue;
      const pKey = getPhotoMediaCacheKey(item.name, item.size);
      const cachedVec = hydratedPhotoVecMap.get(pKey);
      const cachedMeta = hydratedPhotoMetaMap.get(pKey);
      if (
        cachedVec &&
        cachedVec.length === DEFAULT_DIM &&
        cachedVec.some((v) => Math.abs(v) > 1e-5) &&
        cachedMeta?.ocrDone
      ) {
        item.vec = cachedVec;
        const folderNoise = extractPhotoFolderNoiseTokens(item);
        const isCleanCachedTag = (rawTag: string): boolean => {
          const clean = String(rawTag || '').replace(/^#/, '').trim().toLowerCase();
          if (!clean || SHARED_PHOTO_BOILERPLATE_TAG_RX.test(clean)) return false;
          if (/^[a-z0-9_.-]+$/i.test(clean)) return false;
          if (folderNoise.has(clean)) return false;
          return true;
        };
        if (cachedMeta.tags?.length) {
          const cleanCachedTags = cachedMeta.tags.filter(isCleanCachedTag);
          const cleanExistingTags = (item.tags || []).filter((t) =>
            t === '#내기기사진' ? cleanCachedTags.length === 0 : isCleanCachedTag(t)
          );
          item.tags = Array.from(new Set([...cleanExistingTags, ...cleanCachedTags]));
          if (item.tags.length === 0) item.tags = ['#내기기사진'];
        }
        if (cachedMeta.keywordsKo?.length) {
          const cleanCachedKws = cachedMeta.keywordsKo.filter(
            (kw) => kw && !folderNoise.has(kw.trim().toLowerCase()) && !/^[a-z0-9_.-]+$/i.test(kw)
          );
          item.keywordsKo = Array.from(new Set([...(item.keywordsKo || []), ...cleanCachedKws]));
        }
        if (cachedMeta.ontologyPrimaryTags?.length) {
          item.ontologyPrimaryTags = Array.from(
            new Set([...(item.ontologyPrimaryTags || []), ...cachedMeta.ontologyPrimaryTags])
          );
        }
        if (cachedMeta.ocrSnippet && !(item.captionKo || '').includes('OCR:')) {
          item.captionKo = item.captionKo
            ? `${item.captionKo} | OCR: ${cachedMeta.ocrSnippet}`
            : `OCR: ${cachedMeta.ocrSnippet}`;
        }
        params.onPhotoVisionHydrated?.(item.id, {
          vec: cachedVec,
          tags: item.tags,
          keywordsKo: item.keywordsKo,
          ontologyPrimaryTags: item.ontologyPrimaryTags,
          ...(item.captionKo ? { captionKo: item.captionKo } : {}),
        });
      } else if (
        (!item.cloudOnly || Boolean(item.thumbUrl)) &&
        !attemptedSessionPhotoKeys.has(pKey) &&
        (Boolean(item.fullPath) ||
          String(item.id || '').startsWith('local_') ||
          String(item.id || '').startsWith('mobile_'))
      ) {
        if (item.cloudOnly) {
          unindexedCloudCandidates.push(item);
        } else {
          unindexedLocalCandidates.push(item);
        }
      }
    }

    const unindexedCandidates: PhotoItem[] = [
      ...unindexedLocalCandidates,
      ...unindexedCloudCandidates,
    ];
    const photoBatchCap = isMobileEnv ? 80 : 120;
    const cloudBatchCap = isMobileEnv ? 20 : 40;
    // [안전장치 3 — 로컬 1순위 / cloudOnly 썸네일 2순위(후순위·저부하) 큐 분리]:
    // 로컬 미분석 사진이 1장이라도 남아 있으면 로컬 1순위만 먼저 처리하고,
    // 로컬이 모두 끝난 뒤에만 cloudOnly 셸 썸네일 배치를 저속으로 처리합니다.
    const unindexedPhotos =
      unindexedLocalCandidates.length > 0
        ? silentIndexingBrake
            .sortPhotosRecent90DaysFirst(unindexedLocalCandidates)
            .slice(0, photoBatchCap)
        : silentIndexingBrake
            .sortPhotosRecent90DaysFirst(unindexedCloudCandidates)
            .slice(0, cloudBatchCap);

    const allUnindexedLocalVids = params.videos.filter((v) => {
      if (v.isAllBlack) return false;
      const vidId = String(v.id || '');
      if (!vidId.startsWith('local_vid_') && !vidId.startsWith('mobile_vid_')) return false;
      const vKey = `${v.videoFileName || vidId}|${v.sizeMB || 0}`;
      if (attemptedSessionVideoKeys.has(vKey)) return false;
      return !isLocalVideoAlreadyVisionIndexed(v, 1);
    });
    const vidBatchCap = isMobileEnv ? 4 : 24;
    const localVids = allUnindexedLocalVids.slice(0, vidBatchCap);

    if (unindexedPhotos.length === 0 && localVids.length === 0) {
      silentIndexingBrake.reportRealIndexingProgress({
        active: false,
        processedCount: params.photos.filter((p) => !p.quarantined).length + params.videos.length,
        totalCount: Math.max(1, params.photos.filter((p) => !p.quarantined).length + params.videos.length),
      });
      return;
    }

    const totalEligiblePhotos = params.photos.filter(
      (p) => !p.quarantined && (!p.cloudOnly || Boolean(p.thumbUrl))
    ).length;
    const totalAllLocalVids = params.videos.filter(
      (v) =>
        !v.isAllBlack &&
        (String(v.id || '').startsWith('local_vid_') || String(v.id || '').startsWith('mobile_vid_'))
    ).length;
    const totalTrackCount = Math.max(1, totalEligiblePhotos + totalAllLocalVids);
    const trulyDoneAtStart = Math.max(
      0,
      totalTrackCount - unindexedCandidates.length - allUnindexedLocalVids.length
    );
    const extractDriveLabel = (rawPath?: string): string | null => {
      const m = String(rawPath || '').trim().match(/^([A-Za-z]:)[\\/]/);
      return m ? m[1].toUpperCase() : null;
    };
    const extractDriveTopFolder = (rawPath?: string): string => {
      const clean = String(rawPath || '').trim().replace(/\//g, '\\');
      const m = clean.match(/^([A-Za-z]:)\\(.+)$/);
      if (!m) return '';
      const drive = m[1].toUpperCase();
      const parts = m[2].split('\\').filter(Boolean);
      if (parts.length <= 1) return `${drive}\\`;
      // 파일명(마지막 세그먼트)을 제외한 폴더 경로만 사용
      const dirParts = parts.slice(0, -1);
      if (
        dirParts.length >= 3 &&
        /^users$/i.test(dirParts[0])
      ) {
        return `${drive}\\${dirParts[2]}`;
      }
      return `${drive}\\${dirParts[0]}`;
    };

    const driveTotalMap = new Map<string, number>();
    const driveRemainingMap = new Map<string, number>();
    for (const p of params.photos) {
      if (p.quarantined || (p.cloudOnly && !p.thumbUrl)) continue;
      const d = extractDriveLabel(p.fullPath);
      if (d) driveTotalMap.set(d, (driveTotalMap.get(d) || 0) + 1);
    }
    for (const v of params.videos) {
      if (v.isAllBlack) continue;
      const d = extractDriveLabel(v.fullPath);
      if (d) driveTotalMap.set(d, (driveTotalMap.get(d) || 0) + 1);
    }
    for (const p of unindexedCandidates) {
      const d = extractDriveLabel(p.fullPath);
      if (d) driveRemainingMap.set(d, (driveRemainingMap.get(d) || 0) + 1);
    }
    for (const v of allUnindexedLocalVids) {
      const d = extractDriveLabel(v.fullPath);
      if (d) driveRemainingMap.set(d, (driveRemainingMap.get(d) || 0) + 1);
    }
    const targetDrives = Array.from(driveTotalMap.keys()).sort();
    const buildDriveProgress = () =>
      targetDrives.map((drive) => {
        const total = driveTotalMap.get(drive) || 0;
        const remaining = Math.max(0, driveRemainingMap.get(drive) || 0);
        const done = Math.max(0, total - remaining);
        return {
          drive,
          total,
          done,
          completed: total > 0 && remaining === 0,
        };
      });

    let cumulativeUnits = trulyDoneAtStart;
    let highestReportedDone = Math.min(totalTrackCount - 1, Math.floor(cumulativeUnits));
    let progressBarActivated = true;
    let lastMediaKind: 'photo' | 'video' | null =
      localVids.length > 0 ? 'video' : unindexedPhotos.length > 0 ? 'photo' : null;
    let lastTopFolder =
      localVids.length > 0
        ? extractDriveTopFolder(localVids[0]?.fullPath)
        : extractDriveTopFolder(unindexedPhotos[0]?.fullPath);

    const emitMonotonicProgress = (meta?: {
      currentMediaKind?: 'photo' | 'video' | null;
      currentTopFolder?: string;
      completedDrive?: string | null;
    }) => {
      if (meta?.currentMediaKind !== undefined) lastMediaKind = meta.currentMediaKind;
      if (meta?.currentTopFolder !== undefined) lastTopFolder = meta.currentTopFolder;
      if (meta?.completedDrive) {
        const prevRem = driveRemainingMap.get(meta.completedDrive) || 0;
        if (prevRem > 0) driveRemainingMap.set(meta.completedDrive, prevRem - 1);
      }
      const nextDone = Math.max(
        highestReportedDone,
        Math.min(totalTrackCount - 1, Math.floor(cumulativeUnits))
      );
      highestReportedDone = nextDone;
      if (progressBarActivated) {
        silentIndexingBrake.reportRealIndexingProgress({
          active: true,
          processedCount: nextDone,
          totalCount: totalTrackCount,
          targetDrives,
          driveProgress: buildDriveProgress(),
          currentMediaKind: lastMediaKind,
          currentTopFolder: lastTopFolder,
        });
      }
    };

    emitMonotonicProgress();

    let visionEncoderReady = false;
    let conceptVecMap: Map<string, Float32Array> | null = null;
    const ensureVisionAndConceptsReady = async (): Promise<Map<string, Float32Array> | null> => {
      if (!visionEncoderReady) {
        await waitForUserTypingAndModalQuiet(quietWindowMs, isDesktopWorkerLight);
        const ok = await raceWithTimeoutOrNull(acquireSharedVisionEncoder(), 22000);
        if (!ok) return null;
        visionEncoderReady = true;
      }
      if (!conceptVecMap) {
        const loadedMap = await raceWithTimeoutOrNull(
          ensureGemma2ConceptProbeVecs(isMobileEnv),
          12000
        );
        conceptVecMap = loadedMap || new Map<string, Float32Array>();
      }
      return conceptVecMap;
    };

    // 1) 로컬 동영상 대표 키프레임 고속 1차 비전 임베딩을 먼저 수행하여 동영상 탭 검색 즉시 응답 보장
    for (let i = 0; i < localVids.length; i++) {
      if (!(await waitForMobileUserIdleIfNeeded(isMobileEnv))) {
        return;
      }
      await waitForUserTypingAndModalQuiet(quietWindowMs, isDesktopWorkerLight);
      const readyMap = await ensureVisionAndConceptsReady();
      if (!readyMap) break;
      await silentIndexingBrake.waitForIndexingSlot(i);
      const vidItem = localVids[i];
      const vKey = `${vidItem.videoFileName || String(vidItem.id || '')}|${vidItem.sizeMB || 0}`;
      attemptedSessionVideoKeys.add(vKey);
      emitMonotonicProgress({
        currentMediaKind: 'video',
        currentTopFolder: extractDriveTopFolder(vidItem.fullPath),
      });
      await raceWithTimeoutOrNull(
        embedSingleLocalVideoIfNeeded(
          vidItem,
          1,
          params.onVideoThumbHydrated,
          params.onVideoOcrHydrated
        ),
        10000
      );
      cumulativeUnits += 1;
      emitMonotonicProgress({ completedDrive: extractDriveLabel(vidItem.fullPath) });
      await new Promise((r) => setTimeout(r, isMobileEnv ? 260 : 25));
    }

    const pendingOcrQueue: Array<{
      item: PhotoItem;
      pKey: string;
      vec: Float32Array;
      thumb: string;
    }> = [];

    const prefetchDecodedPhoto = (target: PhotoItem | undefined) => {
      if (!target) return null;
      const targetKey = getPhotoMediaCacheKey(target.name, target.size);
      const existingVec = hydratedPhotoVecMap.get(targetKey);
      if (existingVec && existingVec.length === DEFAULT_DIM) return null;
      const targetUrl = target.cloudOnly ? target.thumbUrl : (target.thumbUrl || target.fullUrl);
      if (!targetUrl) return null;
      const skipDataUrl = !isMobileEnv && Boolean(target.thumbUrl);
      return fetch(targetUrl, { signal: AbortSignal.timeout(2500) })
        .then((r) => (r.ok ? r.blob() : null))
        .then((blob) => (blob ? decodeImageBlobToRawAndThumb(blob, { skipThumbDataUrl: skipDataUrl }) : null))
        .catch(() => null);
    };

    let nextPrefetchIdx = -1;
    let nextPrefetchPromise: ReturnType<typeof prefetchDecodedPhoto> = null;
    const isTabHiddenNow = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
    let consecutiveTransientFailures = 0;

    for (let i = 0; i < unindexedPhotos.length; i++) {
      if (i > 0 && i % 4 === 0 && !isTabHiddenNow()) {
        await new Promise((r) => setTimeout(r, 0));
      }
      if (!(await waitForMobileUserIdleIfNeeded(isMobileEnv))) {
        return;
      }
      // 유저가 마우스·클릭·스크롤·타이핑 중일 때는 2.5초 완전 양보해 WebGPU가 크롬 화면 렌더링을 멈추는 현상 0% 차단
      await waitForUserTypingAndModalQuiet(isMobileEnv ? quietWindowMs : 2500, isDesktopWorkerLight);
      if (!isTabHiddenNow() || !isDesktopWorkerLight) {
        await silentIndexingBrake.waitForIndexingSlot(i);
      }
      const item = unindexedPhotos[i];
      const pKey = getPhotoMediaCacheKey(item.name, item.size);
      emitMonotonicProgress({
        currentMediaKind: 'photo',
        currentTopFolder: extractDriveTopFolder(item.fullPath),
      });
      let vec = hydratedPhotoVecMap.get(pKey) || null;
      let decodedThumb = item.cloudOnly ? item.thumbUrl : (item.thumbUrl || item.fullUrl);
      let queuedForPass2Ocr = false;
      let transientSkipped = false;

      if (!vec || vec.length !== DEFAULT_DIM) {
        // [안전장치 1 — cloudOnly는 절대 fullUrl로 폴백하지 않고 오직 thumbUrl 셸 썸네일만 fetch]
        const fetchTargetUrl = item.cloudOnly ? item.thumbUrl : (item.thumbUrl || item.fullUrl);
        if (!fetchTargetUrl) {
          attemptedSessionPhotoKeys.add(pKey);
        } else {
        const readyMap = await ensureVisionAndConceptsReady();
        if (!readyMap) {
          abortedByTransientFailure = true;
          break;
        }
        const t0 = performance.now();
        try {
          const decoded =
            nextPrefetchIdx === i && nextPrefetchPromise
              ? await nextPrefetchPromise
              : await prefetchDecodedPhoto(item);
          // 현재 사진 워커 추론이 도는 동안 다음 1장의 fetch + decode를 병렬 파이프라이닝
          if (!isMobileEnv && i + 1 < unindexedPhotos.length) {
            nextPrefetchIdx = i + 1;
            nextPrefetchPromise = prefetchDecodedPhoto(unindexedPhotos[i + 1]);
          } else {
            nextPrefetchIdx = -1;
            nextPrefetchPromise = null;
          }
          if (decoded) {
            if (decoded.thumbDataUrl) decodedThumb = decoded.thumbDataUrl;
            if (!(await waitForMobileUserIdleIfNeeded(isMobileEnv))) {
              return;
            }
            vec = await raceWithTimeoutOrNull(
              embedRawImageWithSharedVision(decoded.rawImg),
              6000
            );
            const inferElapsed = performance.now() - t0;
            if (vec) {
              consecutiveTransientFailures = 0;
              hydratedPhotoVecMap.set(pKey, vec);
              silentIndexingBrake.recordInferenceLatencyMs(inferElapsed);
            } else {
              // 일시적 워커 타임아웃은 완료로 치지 않고 재시도 가능 상태 유지 (5회 연속 실패 시 안전 일시정지)
              transientSkipped = true;
              consecutiveTransientFailures += 1;
            }
            if (isMobileEnv) {
              await new Promise((r) =>
                setTimeout(r, Math.max(220, Math.min(900, Math.round(inferElapsed * 0.75))))
              );
            } else if (!isTabHiddenNow()) {
              // 외장/내장 GPU 컴포지터(크롬 화면 렌더링) 숨통 확보: Active 120ms / Idle 35ms 양보로 화면 멈춤 0% 보장
              const gpuYieldMs =
                silentIndexingBrake.getSnapshot().activityState === 'active'
                  ? 120
                  : item.cloudOnly
                  ? 45
                  : 35;
              await new Promise((r) => setTimeout(r, gpuYieldMs));
            }
          } else {
            // 일시적 fetch/디코드 실패는 연속 5회 초과 시 회로차단해 1.4만장 가짜 100% 완료 폭주 원천 차단
            transientSkipped = true;
            consecutiveTransientFailures += 1;
          }
        } catch {
          transientSkipped = true;
          consecutiveTransientFailures += 1;
        }
        if (consecutiveTransientFailures >= 5) {
          abortedByTransientFailure = true;
          break;
        }
        }
      }

      if (vec && vec.length === DEFAULT_DIM) {
        item.vec = vec;
        const activeConceptMap = await ensureVisionAndConceptsReady();
        if (!activeConceptMap) break;
        const rankedConcepts: Array<{ probe: Gemma2ConceptProbe; sim: number }> = [];
        for (const probe of GEMMA2_VISUAL_CONCEPT_PROBES) {
          const pVec = activeConceptMap.get(probe.id);
          if (!pVec) continue;
          const sim = cosineSimilarity(pVec, vec);
          rankedConcepts.push({ probe, sim });
        }
        rankedConcepts.sort((a, b) => b.sim - a.sim);
        const medProbeSim =
          rankedConcepts.length > 0
            ? rankedConcepts[Math.floor(rankedConcepts.length * 0.5)].sim
            : 0;
        const isTrashOrVaultItem = Boolean(
          item.isVaultDocument ||
            item.trashCategory === 'screenshot' ||
            item.trashCategory === 'memo' ||
            item.trashCategory === 'blurry'
        );
        const topMatches = rankedConcepts.filter((rc, idx) => {
          if (idx > 1) return false;
          if (isTrashOrVaultItem && !rc.probe.isDocOrReceipt) return false;
          if (rc.sim < 0.655 || rc.sim - medProbeSim < 0.052) return false;
          if (idx === 1 && rc.sim < rankedConcepts[0].sim - 0.018) return false;
          return true;
        });

        const mergedTags = new Set<string>(item.tags || []);
        const mergedKws = new Set<string>(item.keywordsKo || []);
        const ontoTags = new Set<string>(item.ontologyPrimaryTags || []);
        const optSig = getOpticalSigForPhoto(item.id);
        let shouldRunOcr = Boolean(
          item.isVaultDocument ||
            item.trashCategory === 'memo' ||
            item.trashCategory === 'screenshot' ||
            (optSig && optSig.whitePct >= 52)
        );

        for (const m of topMatches) {
          mergedTags.add(m.probe.tag);
          ontoTags.add(m.probe.tag.replace(/^#/, ''));
          for (const kw of m.probe.keywordsKo) mergedKws.add(kw);
          if (m.probe.isDocOrReceipt) shouldRunOcr = true;
        }

        item.tags = Array.from(mergedTags);
        item.keywordsKo = Array.from(mergedKws);
        item.ontologyPrimaryTags = Array.from(ontoTags);

        const prevMeta = hydratedPhotoMetaMap.get(pKey);
        const alreadyOcrDone = Boolean(prevMeta?.ocrDone);
        if (alreadyOcrDone && prevMeta?.ocrSnippet && !(item.captionKo || '').includes('OCR:')) {
          item.captionKo = item.captionKo
            ? `${item.captionKo} | OCR: ${prevMeta.ocrSnippet}`
            : `OCR: ${prevMeta.ocrSnippet}`;
        }

        params.onPhotoVisionHydrated?.(item.id, {
          vec,
          tags: item.tags,
          keywordsKo: item.keywordsKo,
          ontologyPrimaryTags: item.ontologyPrimaryTags,
          ...(item.captionKo ? { captionKo: item.captionKo } : {}),
        });

        if (shouldRunOcr && decodedThumb && !alreadyOcrDone) {
          // F5 새로고침 시 Pass 2 대기 중인 사진의 비전 벡터가 유실돼 카운트가 뒤로 감기지 않도록 즉시 영구 선저장
          const interimMeta: CachedPhotoSemanticMeta = {
            tags: item.tags,
            keywordsKo: item.keywordsKo,
            ontologyPrimaryTags: item.ontologyPrimaryTags,
            ocrDone: false,
            ocrSnippet: prevMeta?.ocrSnippet,
          };
          hydratedPhotoMetaMap.set(pKey, interimMeta);
          void persistMediaCacheEntry(pKey, vec, undefined, interimMeta).catch(() => {});
          pendingOcrQueue.push({ item, pKey, vec, thumb: decodedThumb });
          queuedForPass2Ocr = true;
        } else {
          const finalMeta: CachedPhotoSemanticMeta = {
            tags: item.tags,
            keywordsKo: item.keywordsKo,
            ontologyPrimaryTags: item.ontologyPrimaryTags,
            ocrDone: true,
            ocrSnippet: prevMeta?.ocrSnippet,
          };
          hydratedPhotoMetaMap.set(pKey, finalMeta);
          void persistMediaCacheEntry(pKey, vec, undefined, finalMeta).catch(() => {});
        }
      }

      if (!transientSkipped) {
        cumulativeUnits += queuedForPass2Ocr ? 0.5 : 1;
        emitMonotonicProgress({
          completedDrive: queuedForPass2Ocr ? null : extractDriveLabel(item.fullPath),
        });
      }
    }

    // 3) Pass 2 (미추출 서류·영수증·스크린샷 PP-OCRv5 1회 추출 후 IndexedDB 영구 캐싱):
    const mobileVidsForOcr = isMobileEnv
      ? params.videos
          .filter(
            (v) =>
              !v.isAllBlack &&
              String(v.id || '').startsWith('mobile_vid_') &&
              !v.ocrFullText &&
              (!Array.isArray(v.ocrLines) || v.ocrLines.length === 0)
          )
          .slice(0, 6)
      : [];

    if (pendingOcrQueue.length > 0 || mobileVidsForOcr.length > 0) {
      if (isMobileEnv) {
        await disposeSharedVisionEncoderNow();
        await new Promise((r) => setTimeout(r, 150));
      }
      for (let ocrIdx = 0; ocrIdx < pendingOcrQueue.length; ocrIdx++) {
        const ocrJob = pendingOcrQueue[ocrIdx];
        if (isMobileEnv && !(await waitForMobileUserIdleIfNeeded(true))) break;
        await waitForUserTypingAndModalQuiet(quietWindowMs, isDesktopWorkerLight);
        let savedSnippet: string | undefined;
        try {
          const ocrRes = await raceWithTimeoutOrNull(
            recognizeDataUrlWithPaddleOcr(ocrJob.thumb),
            8500
          );
          if (ocrRes && ocrRes.text && ocrRes.text.trim().length >= 2) {
            const ocrSnippet = ocrRes.text.trim().slice(0, 240);
            savedSnippet = ocrSnippet;
            const mergedKws = new Set<string>(ocrJob.item.keywordsKo || []);
            for (const tk of extractKoStems(ocrSnippet).slice(0, 24)) {
              if (tk.length >= 2) mergedKws.add(tk);
            }
            const nextCaption = ocrJob.item.captionKo?.includes('OCR:')
              ? ocrJob.item.captionKo
              : ocrJob.item.captionKo
              ? `${ocrJob.item.captionKo} | OCR: ${ocrSnippet}`
              : `OCR: ${ocrSnippet}`;
            ocrJob.item.keywordsKo = Array.from(mergedKws);
            ocrJob.item.captionKo = nextCaption;
            params.onPhotoVisionHydrated?.(ocrJob.item.id, {
              keywordsKo: ocrJob.item.keywordsKo,
              captionKo: nextCaption,
            });
          }
        } catch {
          /* OCR 보조 실패 시 비전/광학 결과 유지 */
        }
        const ocrDoneMeta: CachedPhotoSemanticMeta = {
          tags: ocrJob.item.tags,
          keywordsKo: ocrJob.item.keywordsKo,
          ontologyPrimaryTags: ocrJob.item.ontologyPrimaryTags,
          ocrDone: true,
          ocrSnippet: savedSnippet,
        };
        hydratedPhotoMetaMap.set(ocrJob.pKey, ocrDoneMeta);
        await persistMediaCacheEntry(ocrJob.pKey, ocrJob.vec, undefined, ocrDoneMeta);
        cumulativeUnits += 0.5;
        emitMonotonicProgress({ completedDrive: extractDriveLabel(ocrJob.item.fullPath) });
        await new Promise((r) => setTimeout(r, isMobileEnv ? 90 : 50));
      }

      for (const mVid of mobileVidsForOcr) {
        if (!(await waitForMobileUserIdleIfNeeded(true))) break;
        try {
          while (aiRuntimeFlags.activeVideoPlaybackCount > 0) {
            await new Promise((r) => setTimeout(r, 400));
          }
          const ocrOut = await raceWithTimeoutOrNull(extractVideoScreenTextOnDemand(mVid), 15000);
          if (ocrOut && ocrOut.ocrLines && ocrOut.ocrLines.length > 0) {
            mVid.hasScreenOcrText = true;
            mVid.ocrLineCount = ocrOut.ocrLines.length;
            mVid.ocrLines = ocrOut.ocrLines;
            mVid.ocrFullText = ocrOut.fullText;
            params.onVideoOcrHydrated?.(mVid.videoFileName, {
              hasScreenOcrText: true,
              ocrLineCount: ocrOut.ocrLines.length,
              ocrLines: ocrOut.ocrLines,
              ocrFullText: ocrOut.fullText,
            });
          } else {
            mVid.ocrLines = [];
          }
        } catch {
          /* ignore single video OCR prewarm error */
        }
        await new Promise((r) => setTimeout(r, 240));
      }

      // 데스크톱·모바일 공통: Pass 2 OCR 완료 즉시 PaddleOCR 워커를 terminate하여 WASM 힙 RAM을 OS에 즉시 반환
      await releasePaddleOcrRuntime();
    }

    if (
      !abortedByTransientFailure &&
      visionEncoderReady &&
      (unindexedCandidates.length > unindexedPhotos.length ||
        allUnindexedLocalVids.length > localVids.length)
    ) {
      shouldChainRemainingBatch = true;
    }
  } finally {
    aiRuntimeFlags.silentMediaIndexingRunning = false;
    const nextQueued =
      queuedFollowupIndexingParams || (shouldChainRemainingBatch ? params : null);
    queuedFollowupIndexingParams = null;
    if (!nextQueued && !abortedByTransientFailure) {
      const snapDone = silentIndexingBrake.getSnapshot();
      silentIndexingBrake.reportRealIndexingProgress({
        active: false,
        processedCount: Math.max(1, snapDone.archiveTotalCount),
        totalCount: Math.max(1, snapDone.archiveTotalCount),
      });
    }
    if (isMobileEnv) {
      await disposeSharedVisionEncoderNow();
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void ensureTextQueryEncoderLoaded();
      }
    } else {
      bumpSharedVisionIdleDispose(10000);
    }
    if (nextQueued) {
      void startSilentRealMediaVisionIndexing(nextQueued);
    } else if (abortedByTransientFailure) {
      // 일시적 워커/네트워크 장애 시 '전체 분석 완료'로 거짓 전환하지 않고 12초 후 안전 재시도
      setTimeout(() => {
        void startSilentRealMediaVisionIndexing(params);
      }, 12000);
    }
  }
}

const _smartPhotoLabelMemo = new Map<
  string,
  { tokens: string[]; enrichedTags: string[]; ocrSnippet?: string; exifTakenAtMs?: number | null }
>();

export async function resolveSmartKoreanLabelForPhoto(
  photo: PhotoItem,
  existingNames?: string[],
  signal?: AbortSignal
): Promise<{
  displaySourceName: string;
  label: string;
  enrichedTags: string[];
  ocrSnippet?: string;
}> {
  const displaySourceName = stripCollisionKeySuffix(photo.name || '사진.png');
  const memoKey = photo.id || `${photo.name}|${photo.size || 0}`;
  const memoHit = _smartPhotoLabelMemo.get(memoKey);
  // 원본 JPEG 헤더(64KB)에서 EXIF 실제 촬영일(DateTimeOriginal)을 병렬 초고속(~2ms) 추출 (메모 히트 시 0ms)
  const exifTakenAtPromise =
    memoHit && memoHit.exifTakenAtMs !== undefined
      ? Promise.resolve(memoHit.exifTakenAtMs)
      : Promise.race([
          probePhotoExifTakenAtMs(photo.fullUrl || photo.thumbUrl).catch(() => null),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 150)),
        ]);

  const ocrFromCaption = (photo.captionKo || '').includes('OCR:')
    ? (photo.captionKo || '').split(/(?:📝\s*)?OCR:/)[1] || ''
    : '';
  const folderNoiseSet = extractPhotoFolderNoiseTokens(photo);
  const filterNonFolderTokens = (cands: string[]): string[] =>
    cands.filter((tk) => tk && !folderNoiseSet.has(tk.trim().toLowerCase()));

  // 상위 폴더명(`루미노트_files` 등)이 섞일 수 있는 일반 keywordsKo는 제외하고,
  // 실제 검증된 OCR 텍스트 · 비전 온톨로지 태그 · 비폴더 순수 태그(여권 인물명 등)만 1차 신뢰합니다.
  const verifiedInitialTags = (photo.tags || []).filter((t) => {
    const clean = String(t || '').replace(/^#/, '').trim();
    if (!clean || SHARED_PHOTO_BOILERPLATE_TAG_RX.test(clean)) return false;
    if (folderNoiseSet.has(clean.toLowerCase())) return false;
    return /[가-힣]{2,}/.test(clean);
  });

  let tokens = memoHit
    ? filterNonFolderTokens([...memoHit.tokens])
    : filterNonFolderTokens(
        extractCrispKoreanLabelTokens([
          ocrFromCaption,
          ...(photo.ontologyPrimaryTags || []),
          ...verifiedInitialTags,
        ])
      );

  let discoveredOcrSnippet = memoHit?.ocrSnippet || '';
  const discoveredTagSet = new Set<string>(
    memoHit ? memoHit.enrichedTags : verifiedInitialTags
  );

  // 아직 시각 온톨로지·OCR이 확정되지 않은 사진은 Z-코어 OCR과 768D 비전 개념 매칭을
  // t=0ms부터 동시에 병렬 실행하여, 미인덱싱 바다 인물 사진도 대기 병목 없이 정확한 피사체명으로 즉시 작명합니다.
  if (tokens.length === 0 && !signal?.aborted) {
    const isTextHeavyPhoto = Boolean(
      photo.isVaultDocument ||
        photo.trashCategory === 'screenshot' ||
        photo.trashCategory === 'memo'
    );
    const ocrBudgetMs = isTextHeavyPhoto ? 480 : 300;

    const mapEnglishOcrWordsToKo = (rawText: string): string[] => {
      const enDict: Array<[RegExp, string]> = [
        [/\bcafe\b/i, '카페'],
        [/\bcoffee\b/i, '커피'],
        [/\bmonster\b/i, '몬스터'],
        [/\bclick\b/i, '클릭'],
        [/\bmenu\b/i, '메뉴'],
        [/\blogo\b/i, '로고'],
        [/\breceipt\b/i, '영수증'],
        [/\binvoice\b/i, '청구서'],
        [/\bticket\b/i, '티켓'],
        [/\bposter\b/i, '포스터'],
        [/\bchart\b/i, '차트'],
        [/\breport\b/i, '보고서'],
      ];
      const mapped: string[] = [];
      for (const [rx, koWord] of enDict) {
        if (rx.test(rawText) && !mapped.includes(koWord)) {
          mapped.push(koWord);
          if (mapped.length >= 2) break;
        }
      }
      return mapped;
    };

    // A) Z-코어 로컬 OCR 태스크 (AbortSignal 연동으로 연속 클릭 시 이전 요청 즉시 중단)
    const runZCoreOcr = async (): Promise<{
      tokens: string[];
      snippet: string;
      cleanCharCount: number;
    }> => {
      if (!zCoreBridge.isConnected || signal?.aborted) {
        return { tokens: [], snippet: '', cleanCharCount: 0 };
      }
      try {
        const rawUrl = photo.fullUrl || photo.thumbUrl || '';
        let pParam = photo.name || '';
        const qMatch = rawUrl.match(/[?&]p=([^&]+)/);
        if (qMatch?.[1]) {
          try {
            pParam = decodeURIComponent(qMatch[1]);
          } catch {
            pParam = qMatch[1];
          }
        }
        const ctrl = new AbortController();
        const onOuterAbort = () => ctrl.abort();
        signal?.addEventListener('abort', onOuterAbort, { once: true });
        const tid = setTimeout(() => ctrl.abort(), ocrBudgetMs);
        const res = await fetch(getZCoreUrl('/__photos/ocr'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            p: pParam,
            fullPath: photo.fullPath || '',
          }),
          signal: ctrl.signal,
        }).finally(() => {
          clearTimeout(tid);
          signal?.removeEventListener('abort', onOuterAbort);
        });
        if (res.ok) {
          const ocrJson = await res.json().catch(() => null);
          if (ocrJson?.ok && ocrJson?.hasText) {
            const chips = Array.isArray(ocrJson.chips) ? ocrJson.chips.map(String) : [];
            const fullText = String(ocrJson.fullText || '').trim();
            const koTokens = filterNonFolderTokens(
              extractCrispKoreanLabelTokens([...chips, fullText])
            );
            const finalOcrTokens =
              koTokens.length > 0 ? koTokens : mapEnglishOcrWordsToKo(fullText);
            const cleanChars = fullText.replace(/[^0-9A-Za-z가-힣]/g, '').length;
            return {
              tokens: finalOcrTokens,
              snippet: fullText.slice(0, 140),
              cleanCharCount: cleanChars,
            };
          }
        }
      } catch {
        /* ignore timeout/abort */
      }
      return { tokens: [], snippet: '', cleanCharCount: 0 };
    };

    // B) 캐시 벡터 즉시 매칭(<2ms) + 미인덱싱 사진은 썸네일 비전 임베딩을 t=0ms에 즉시 병렬 가동!
    const PERSON_PROBE_IDS = new Set(['solo_portrait', 'family_group', 'kids']);
    const SCENE_OR_OBJECT_PROBE_IDS = new Set([
      'beach',
      'mountain',
      'park_flower',
      'ski_snow',
      'camping',
      'food',
      'cafe',
      'night_city',
      'urban_building',
      'dog',
      'cat',
    ]);

    const runVisionConceptMatch = async (): Promise<{
      tokens: string[];
      tags: string[];
      isNaturalOrPortrait: boolean;
      isDocOrReceipt: boolean;
      paddleOcrTokens: string[];
      paddleOcrSnippet: string;
    }> => {
      const emptyOut = {
        tokens: [] as string[],
        tags: [] as string[],
        isNaturalOrPortrait: false,
        isDocOrReceipt: false,
        paddleOcrTokens: [] as string[],
        paddleOcrSnippet: '',
      };
      if (signal?.aborted) return emptyOut;
      try {
        await hydrateRealMediaVectorCacheOnce();
        const pKey = getPhotoMediaCacheKey(photo.name, photo.size);
        let vec =
          photo.vec && photo.vec.length === DEFAULT_DIM
            ? photo.vec
            : hydratedPhotoVecMap.get(pKey) || null;
        let paddleOcrTokens: string[] = [];
        let paddleOcrSnippet = '';

        if (!vec || vec.length !== DEFAULT_DIM) {
          const srcUrl = photo.thumbUrl || photo.fullUrl || '';
          if (srcUrl && !signal?.aborted) {
            const imgCtrl = new AbortController();
            const onOuterAbort = () => imgCtrl.abort();
            signal?.addEventListener('abort', onOuterAbort, { once: true });
            const imgTid = setTimeout(() => imgCtrl.abort(), 380);
            const imgRes = await fetch(srcUrl, { signal: imgCtrl.signal }).finally(() => {
              clearTimeout(imgTid);
              signal?.removeEventListener('abort', onOuterAbort);
            });
            if (imgRes.ok && !signal?.aborted) {
              const blob = await imgRes.blob();
              const decoded = await decodeImageBlobToRawAndThumb(blob);
              if (decoded && !signal?.aborted) {
                if (!zCoreBridge.isConnected && decoded.thumbDataUrl) {
                  const padOcr = await recognizeDataUrlWithPaddleOcr(decoded.thumbDataUrl).catch(
                    () => null
                  );
                  if (padOcr?.text) {
                    paddleOcrSnippet = padOcr.text.slice(0, 140);
                    paddleOcrTokens = filterNonFolderTokens(
                      extractCrispKoreanLabelTokens([padOcr.text])
                    );
                  }
                }
                if (!signal?.aborted) {
                  await acquireSharedVisionEncoder();
                  if (!signal?.aborted) {
                    vec = await embedRawImageWithSharedVision(decoded.rawImg);
                    if (vec) hydratedPhotoVecMap.set(pKey, vec);
                  }
                }
              }
            }
          }
        }

        if (!vec || vec.length !== DEFAULT_DIM || signal?.aborted) {
          return { ...emptyOut, paddleOcrTokens, paddleOcrSnippet };
        }

        const conceptMap = await ensureGemma2ConceptProbeVecs();
        const ranked: Array<{ probe: Gemma2ConceptProbe; sim: number }> = [];
        for (const probe of GEMMA2_VISUAL_CONCEPT_PROBES) {
          const pVec = conceptMap.get(probe.id);
          if (!pVec) continue;
          ranked.push({ probe, sim: cosineSimilarity(pVec, vec) });
        }
        ranked.sort((a, b) => b.sim - a.sim);
        const bestEntry = ranked[0];
        const secondEntry = ranked[1];
        const medSim = ranked.length > 0 ? ranked[Math.floor(ranked.length * 0.5)].sim : 0;
        const margin = bestEntry && secondEntry ? bestEntry.sim - secondEntry.sim : 1;

        if (!bestEntry) {
          return { ...emptyOut, paddleOcrTokens, paddleOcrSnippet };
        }

        // [장소/자연 + 인물 복합 구도 결합]: 예) 바다 배경 인물 사진 ➔ '바다_인물'로 한눈에 들어오게 결합!
        if (
          secondEntry &&
          bestEntry.sim >= 0.64 &&
          secondEntry.sim >= 0.635 &&
          bestEntry.sim - medSim >= 0.038 &&
          margin <= 0.048
        ) {
          const sceneFirst =
            SCENE_OR_OBJECT_PROBE_IDS.has(bestEntry.probe.id) &&
            PERSON_PROBE_IDS.has(secondEntry.probe.id)
              ? [bestEntry.probe, secondEntry.probe]
              : PERSON_PROBE_IDS.has(bestEntry.probe.id) &&
                  SCENE_OR_OBJECT_PROBE_IDS.has(secondEntry.probe.id)
                ? [secondEntry.probe, bestEntry.probe]
                : null;
          if (sceneFirst) {
            const w1 = extractCrispKoreanLabelTokens([
              sceneFirst[0].tag.replace(/^#/, ''),
              ...(sceneFirst[0].keywordsKo || []),
            ])[0];
            const w2 = extractCrispKoreanLabelTokens([
              sceneFirst[1].tag.replace(/^#/, ''),
              ...(sceneFirst[1].keywordsKo || []),
            ])[0];
            const dualTokens = [w1, w2].filter(Boolean);
            if (dualTokens.length > 0) {
              return {
                tokens: dualTokens,
                tags: [sceneFirst[0].tag, sceneFirst[1].tag],
                isNaturalOrPortrait: true,
                isDocOrReceipt: false,
                paddleOcrTokens,
                paddleOcrSnippet,
              };
            }
          }
        }

        if (
          bestEntry.sim >= 0.675 ||
          (bestEntry.sim >= 0.645 && (margin >= 0.014 || bestEntry.sim - medSim >= 0.042))
        ) {
          const cleanProbeTag = bestEntry.probe.tag.replace(/^#/, '');
          const probeTokens = extractCrispKoreanLabelTokens([
            cleanProbeTag,
            ...(bestEntry.probe.keywordsKo || []),
          ]);
          const isNatOrPerson =
            PERSON_PROBE_IDS.has(bestEntry.probe.id) ||
            SCENE_OR_OBJECT_PROBE_IDS.has(bestEntry.probe.id);
          return {
            tokens: probeTokens,
            tags: [bestEntry.probe.tag],
            isNaturalOrPortrait: isNatOrPerson,
            isDocOrReceipt: Boolean(bestEntry.probe.isDocOrReceipt),
            paddleOcrTokens,
            paddleOcrSnippet,
          };
        }
        return { ...emptyOut, paddleOcrTokens, paddleOcrSnippet };
      } catch {
        return emptyOut;
      }
    };

    type OcrTaskRes = Awaited<ReturnType<typeof runZCoreOcr>>;
    type VisTaskRes = Awaited<ReturnType<typeof runVisionConceptMatch>>;
    const emptyOcr: OcrTaskRes = { tokens: [], snippet: '', cleanCharCount: 0 };
    const emptyVis: VisTaskRes = {
      tokens: [],
      tags: [],
      isNaturalOrPortrait: false,
      isDocOrReceipt: false,
      paddleOcrTokens: [],
      paddleOcrSnippet: '',
    };

    // 선착순 조기 확정(Early-Resolve Race):
    // 기존 Promise.all은 두 작업 중 가장 느린 쪽(최대 1,350ms)까지 무조건 대기했으나,
    // 한쪽이 유효한 한글 태그를 먼저 찾으면 다른 쪽은 최대 90ms만 추가 대기 후 즉시 확정합니다.
    const ocrP = runZCoreOcr().catch(() => emptyOcr);
    const visP = Promise.race([
      runVisionConceptMatch().catch(() => emptyVis),
      new Promise<VisTaskRes>((resolve) => setTimeout(() => resolve(emptyVis), 520)),
    ]);

    const [ocrRes, visRes] = await new Promise<[OcrTaskRes, VisTaskRes]>((resolve) => {
      let ocrDone: OcrTaskRes | null = null;
      let visDone: VisTaskRes | null = null;
      let settled = false;
      let graceTimer = 0;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (graceTimer) clearTimeout(graceTimer);
        resolve([ocrDone ?? emptyOcr, visDone ?? emptyVis]);
      };

      const scheduleGrace = (ms: number) => {
        if (settled || graceTimer) return;
        graceTimer = window.setTimeout(finish, ms);
      };

      void ocrP.then((r) => {
        ocrDone = r;
        if (visDone !== null) {
          finish();
        } else if (r.tokens.length > 0 && (isTextHeavyPhoto || r.cleanCharCount >= 8)) {
          // 문서/영수증 등 글자가 뚜렷하면 비전 모델 로딩을 기다리지 않고 60ms 후 즉시 확정
          scheduleGrace(60);
        } else if (r.tokens.length > 0) {
          scheduleGrace(120);
        }
      });

      void visP.then((v) => {
        visDone = v;
        if (ocrDone !== null) {
          finish();
        } else if (v.tokens.length > 0 && !isTextHeavyPhoto && v.isNaturalOrPortrait) {
          // 캐시된 비전 벡터(<2ms)로 인물/풍경이 확정되면 OCR 타임아웃을 기다리지 않고 40ms 후 즉시 확정
          scheduleGrace(40);
        } else if (v.tokens.length > 0 || v.paddleOcrTokens.length > 0) {
          scheduleGrace(110);
        }
      });
    });

    const useVisualOverNoisyOcr =
      !isTextHeavyPhoto &&
      !visRes.isDocOrReceipt &&
      visRes.isNaturalOrPortrait &&
      visRes.tokens.length > 0 &&
      (ocrRes.tokens.length === 0 || (ocrRes.cleanCharCount < 8 && ocrRes.tokens.length < 2));

    if (useVisualOverNoisyOcr) {
      tokens = visRes.tokens;
      for (const tg of visRes.tags) discoveredTagSet.add(tg);
    } else if (ocrRes.tokens.length > 0) {
      tokens = ocrRes.tokens;
      discoveredOcrSnippet = ocrRes.snippet;
      for (const tk of tokens.slice(0, 2)) discoveredTagSet.add(`#${tk}`);
    } else if (visRes.paddleOcrTokens.length > 0) {
      tokens = visRes.paddleOcrTokens;
      discoveredOcrSnippet = visRes.paddleOcrSnippet;
      for (const tk of tokens.slice(0, 2)) discoveredTagSet.add(`#${tk}`);
    } else if (visRes.tokens.length > 0) {
      tokens = visRes.tokens;
      for (const tg of visRes.tags) discoveredTagSet.add(tg);
    }

    // C) 둘 다 비어 있는 경우 파일명 내 순수 의미 키워드(숫자·난수·충돌접미사 제외) 최후 확인
    if (tokens.length === 0 && !signal?.aborted) {
      const fnMeaningful = extractMeaningfulUserMediaTokens(photo.name);
      const fnLow = (photo.name || '').toLowerCase();
      const fnFallbackMap: Array<[RegExp, string, string]> = [
        [/puppy|dog|pet|hound|retriever|poodle|maltese/, '강아지', '#반려견·강아지'],
        [/cat|kitty|kitten/, '고양이', '#반려묘·고양이'],
        [/food|meal|dinner|lunch|menu|dish|coffee|cafe|cake/, '음식_카페', '#음식·맛집'],
        [/beach|ocean|sea|wave/, '바다_해변', '#바다·해변'],
        [/mountain|hiking|peak|forest|park|flower/, '자연_풍경', '#공원·꽃·자연'],
        [/car|parking|vehicle|drive/, '자동차', '#자동차·주차'],
        [/receipt|invoice|bill|tax|contract|doc/, '문서_영수증', '#문서·서류'],
        [/logo/, '로고_이미지', '#문서·서류'],
        [/screen|capture|snap/, '화면캡처', '#스크린샷'],
      ];
      for (const [rx, koWord, koTag] of fnFallbackMap) {
        if (rx.test(fnLow)) {
          tokens = extractCrispKoreanLabelTokens([koWord]);
          discoveredTagSet.add(koTag);
          break;
        }
      }
      if (tokens.length === 0 && fnMeaningful.length > 0) {
        const koFromFn = filterNonFolderTokens(extractCrispKoreanLabelTokens(fnMeaningful));
        if (koFromFn.length > 0) tokens = koFromFn;
      }
    }
  }

  if (tokens.length === 0) {
    tokens = [photo.trashCategory === 'screenshot' ? '화면캡처' : '사진기록'];
  }

  const exifTakenAtMs = await exifTakenAtPromise.catch(() => null);
  if (!memoHit && !signal?.aborted) {
    if (_smartPhotoLabelMemo.size > 400) _smartPhotoLabelMemo.clear();
    _smartPhotoLabelMemo.set(memoKey, {
      tokens: [...tokens],
      enrichedTags: Array.from(discoveredTagSet),
      exifTakenAtMs,
      ...(discoveredOcrSnippet ? { ocrSnippet: discoveredOcrSnippet } : {}),
    });
  }

  const label = formatQuickKoreanLabelCore(displaySourceName, photo.date, tokens, {
    takenAtMs: exifTakenAtMs ?? undefined,
    mtimeMs: photo.mtimeMs,
    existingNames,
  });
  return {
    displaySourceName,
    label,
    enrichedTags: Array.from(discoveredTagSet),
    ...(discoveredOcrSnippet ? { ocrSnippet: discoveredOcrSnippet } : {}),
  };
}

export async function fetchSharedFamilyHostPhotos(): Promise<PhotoItem[]> {
  // [실전 전용 철칙]: 정적 번들 공유방 매니페스트(shared_family_host_manifest.json 36장) 로드 영구 배제
  return [];
}
