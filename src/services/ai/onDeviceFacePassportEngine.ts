/**
 * [온디바이스 얼굴 인식키 엔진 (PC · 모바일 · 웹 공통)]
 * - YuNet(232KB) 전용 Web Worker로 실사진에서 얼굴 좌표·정면도를 자동 검출
 * - 검출된 얼굴을 128x128 여권 아바타로 크롭하고, 조명정규화 구조+색감+그래디언트 벡터로
 *   동일 인물 클러스터링 및 연도별 베스트 컷(yearlyBestCuts)을 자동 구성합니다.
 * - 스캔 완료 즉시 워커를 종료해 백그라운드 RAM 점유를 0으로 유지합니다.
 */
import type { FaceMemberCluster, PersonTimelineBucketInfo, PhotoItem, YearlyFaceBestCut } from '../../types/saysee';
import type { WorkerDetectedFace } from './facePassportWorker';
import { recordPhotoAutoRotation, type AutoPhotoRotationDeg } from './photoOrientationStore';

export type PassportStyleSlotTag = NonNullable<YearlyFaceBestCut['conditionTag']>;

export const ONDEVICE_FACE_CACHE_KEY = 'ghosti_ondevice_face_clusters_v21';

function cosineSimNum128(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = Math.min(a.length, b.length);
  if (n < 64) return 0;
  let dotVal = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    const va = a[i] || 0;
    const vb = b[i] || 0;
    dotVal += va * vb;
    na += va * va;
    nb += vb * vb;
  }
  if (na <= 1e-8 || nb <= 1e-8) return 0;
  return dotVal / (Math.sqrt(na) * Math.sqrt(nb));
}

/**
 * [특허 핵심 SSOT — 다중 대표 벡터(Multi-Prototype) 추출]:
 * 인물의 확정 베스트 컷(정면·측면·선글라스·성장기 등) 각각의 128D 벡터를 평균으로 뭉개지 않고 모두 수집합니다.
 */
export function extractClusterPrototypes(
  c: Pick<FaceMemberCluster, 'yearlyBestCuts' | 'prototypeVectors' | 'seedVecPreview'> | undefined | null,
  maxCount = 20
): number[][] {
  if (!c) return [];
  const raw: number[][] = [];
  if (Array.isArray(c.yearlyBestCuts)) {
    for (const yc of c.yearlyBestCuts) {
      if (Array.isArray(yc?.embedding128) && yc.embedding128.length === 128) {
        raw.push(yc.embedding128);
      }
    }
  }
  if (Array.isArray(c.prototypeVectors)) {
    for (const pv of c.prototypeVectors) {
      if (Array.isArray(pv) && pv.length === 128) {
        raw.push(pv);
      }
    }
  }
  if (Array.isArray(c.seedVecPreview) && c.seedVecPreview.length === 128) {
    raw.push(c.seedVecPreview);
  }
  const unique: number[][] = [];
  for (const vec of raw) {
    if (unique.length >= maxCount) break;
    if (unique.some((u) => cosineSimNum128(u, vec) >= 0.992)) continue;
    unique.push(vec);
  }
  return unique;
}

/** 다중 대표 벡터 세트 A와 B 사이의 최대 코사인 유사도 (다각도·다시점 중 가장 닮은 기준컷 기준 매칭) */
export function maxPrototypeCosineSim(
  protosA: ReadonlyArray<ArrayLike<number>>,
  protosB: ReadonlyArray<ArrayLike<number>>
): number {
  let best = -1;
  for (let i = 0; i < protosA.length; i++) {
    const va = protosA[i];
    if (!va || va.length < 64) continue;
    for (let j = 0; j < protosB.length; j++) {
      const vb = protosB[j];
      if (!vb || vb.length < 64) continue;
      const sim = cosineSimNum128(va, vb);
      if (sim > best) best = sim;
    }
  }
  return best < 0 ? 0 : best;
}

/** 기존 다중 대표 벡터 배열에 새 128D 벡터들을 뭉개지 않고 중복 제거 후 누적 추가 */
export function appendUniquePrototypes(
  existing: number[][] | undefined,
  incoming: Array<number[] | undefined>,
  maxCount = 20
): number[][] {
  const out: number[][] = [];
  const all = [...(Array.isArray(existing) ? existing : []), ...incoming];
  for (const vec of all) {
    if (!Array.isArray(vec) || vec.length !== 128) continue;
    if (out.length >= maxCount) break;
    if (out.some((u) => cosineSimNum128(u, vec) >= 0.992)) continue;
    out.push(vec.map((v) => +v.toFixed(5)));
  }
  return out;
}

let activeFaceAccountScopeOverride = '';

export function setActiveFaceAccountScope(emailOrGuest: string): void {
  const norm = String(emailOrGuest || '').trim().toLowerCase();
  activeFaceAccountScopeOverride = norm && norm !== 'guest' ? norm : '__guest__';
  invalidateOnDeviceFaceClusterMemoryCache();
}

export function resolveActiveFaceAccountScope(): string {
  if (typeof window === 'undefined') return '__guest__';
  try {
    const tok = (localStorage.getItem('merlin_session_token') || '').trim();
    if (!tok) {
      return '__guest__';
    }
    if (activeFaceAccountScopeOverride && activeFaceAccountScopeOverride !== '__guest__') {
      return activeFaceAccountScopeOverride;
    }
    const directEmail = (
      localStorage.getItem('ghosti_hub_user_email') ||
      localStorage.getItem('userEmail') ||
      ''
    )
      .trim()
      .toLowerCase();
    if (directEmail) return directEmail;
    const rawCached =
      localStorage.getItem('merlin_hub_user') || localStorage.getItem('merlin_cached_user') || '';
    if (rawCached) {
      try {
        const parsed = JSON.parse(rawCached) as { email?: string };
        const cachedEmail = String(parsed?.email || '').trim().toLowerCase();
        if (cachedEmail) return cachedEmail;
      } catch {
        /* ignore */
      }
    }
    return '__guest__';
  } catch {
    return '__guest__';
  }
}

export function getScopedFaceStorageKey(baseKey: string): string {
  return `${baseKey}::${resolveActiveFaceAccountScope()}`;
}
const MAX_SCAN_PHOTOS_MOBILE = 260;
/** 인물별 시기 바구니(성인 10년 / 미성년 5년) 1개당 5대 스타일 슬롯 최대 선별 장수 (전 생애 누적 장수·인물 수는 무제한) */
const MAX_CUTS_PER_TIMELINE_BUCKET = 5;
/** 1~2장 등장 인물 보조 클러스터 상한 — 소수 등장·다른 각도 사진 누락 방지를 위해 무제한 보존 */
const MAX_SUB_THRESHOLD_FALLBACK_CLUSTERS = Number.MAX_SAFE_INTEGER;
/** OpenCV SFace 공식 5점 정렬(ArcFace 112x112) 기준 초기 시드 결합 임계치 (혈연 가족·타인 혼입 원천 차단을 위해 0.45 정밀 기준 적용) */
const SIMILARITY_THRESHOLD = 0.45;
/** 동일인 다각도·연도별 서브클러스터 1차 순수 벡터 재병합 임계치 */
const MERGE_CENTROID_THRESHOLD = 0.46;
const MERGE_TOP3_PAIR_THRESHOLD = 0.48;
/**
 * [특허 제3호 — 시공간 연속성(동일 촬영일) + 동반 등장 가족(Companion) 맥락 족쇄]
 * 선글라스·챙모자·역광으로 눈이 가려진 서브 묶음에 한해서만(맨얼굴 혈연 가족끼리의 오병합 원천 차단!),
 * ① 두 묶음이 같은 사진에 동시 등장한 적이 없고(Cannot-Link 통과),
 * ② 같은 날 촬영되었거나 동일한 제3의 가족과 나란히 커플·단체 컷에 동반 등장한 맥락이 입증되고,
 * ③ 중심 유사도(>= 0.36) 및 상위 3쌍 평균 유사도(>= 0.39)까지 충족할 때만 동일 인물('선글라스·역광' 슬롯)로 결합합니다.
 */
const CONTEXT_LOCK_CENTROID_THRESHOLD = 0.36;
const CONTEXT_LOCK_SUNGLASSES_TOP3_THRESHOLD = 0.39;
/** 얼굴 인식키 사진 정체성 변별 및 4~10인 가족 단체사진(280px 썸네일 내 자녀·어르신 얼굴 19~25px) 동시 포착 최소 기준 — 18px 이하 원경 노이즈 차단 */
const MIN_PASSPORT_FACE_PX = 19;
const MIN_PASSPORT_EYE_SPAN_PX = 5.8;
/** ArcFace / OpenCV SFace 112x112 공식 5점 기준 랜드마크 (우안, 좌안, 코, 우입꼬리, 좌입꼬리) */
const ARCFACE_REF_112: ReadonlyArray<readonly [number, number]> = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];
const SCREENSHOT_NAME_RX = /(screenshot|스크린샷|캡처|캡쳐|capture|화면\s*캡처|영수증|receipt|memo|메모|오류|배너|로고|favicon|포스터|워터마크)/i;
/** AI 생성·스톡·유튜브 커버/썸네일·웹 작업 이미지 판별 */
const AI_OR_STOCK_IMAGE_NAME_RX =
  /(gemini[\s_-]*generated|chatgpt[\s_-]*image|chatgpt|midjourney|dall[-_]?e|stable[-_]?diffusion|comfyui|flux[-_]|stock_photo|unsplash|pexels|pixabay|freepik|shutterstock|gettyimages|ai[\s_-]*generated|generated[\s_-]*image|_remix_|썸네일|thumbnail|-cover\.(?:jpe?g|png|webp)$|오일요법|ai[\s_-]*캐릭터)/i;
/** 시스템 임시폴더·앱 리소스·유튜브/AI/전자책/마케팅/음식전용 폴더 및 정적 쇼룸 샘플 파일명 배제 (실제 2025년 스마트폰 촬영본 IMG_20250720... 은 통과!) */
const NON_PORTRAIT_WORK_OR_TEMP_PATH_RX =
  /(?:[\\/](?:appdata[\\/]local[\\/]temp|tmp|jetski_recording_[^\\/]*|merlin_vid_fullocr_[^\\/]*|merlin_pdf_ppocr_[^\\/]*|crisp_thumbs|accountpictures|[^\\/]*google\s*ai\s*studio[^\\/]*|[^\\/]*g_youtube[^\\/]*|[^\\/]*youtube[^\\/]*|[^\\/]*ai[\s_-]*캐릭터[^\\/]*|[^\\/]*오일요법[^\\/]*|캘리버 서재|calibre|의료기라벨|amd-catalyst|merlintools[\\/]assets|[^\\/]+_files|brandmark|ocam|급식앱\(캡쳐\)|급식|식판|앱오류|뭐먹지 로고|증빙서류|node_modules|03_맛집_음식_고기_카페_디저트|맛집_음식)[\\/]|^(?:(?:IMG|PET|TRV|DOC|MEMO|Screenshot|BLUR)_2025_\d{2,4}\.|귀신같이_캡처_))/i;

/** AI 생성 이미지·유튜브 썸네일/커버·작업/임시 폴더 비인물 사진 여부를 단일 기준(SSOT)으로 판별 */
export function isNonPortraitOrAiPhoto(name?: string, fullPath?: string): boolean {
  const n = String(name || '');
  const fp = String(fullPath || '');
  return (
    AI_OR_STOCK_IMAGE_NAME_RX.test(n) ||
    AI_OR_STOCK_IMAGE_NAME_RX.test(fp) ||
    NON_PORTRAIT_WORK_OR_TEMP_PATH_RX.test(n) ||
    NON_PORTRAIT_WORK_OR_TEMP_PATH_RX.test(fp)
  );
}
/** 스마트폰·디지털카메라·클라우드 앨범 표준 촬영 파일명 패턴 (예: 20240720_182301.jpg, 제주대가족여행_20200622_..., 1721441387443.jpg, IMG_1234.jpg, KakaoTalk_...) */
const REAL_CAMERA_PHOTO_NAME_RX =
  /(?:(?:^|_)(?:19|20)\d{6}[_-]\d{4,6}|^1[5-8]\d{11}(?:\(\d+\))?\.jpe?g$|^(?:IMG[_-]|DSC[_N0-9]|DCIM|PXL[_-]|SAM[_-]|GOPR|DJI[_-]|KakaoTalk_\d{8}|사진))/i;
/** 가족·인물·여행 폴더/파일명 우선 가중치 힌트 */
const PORTRAIT_FOLDER_OR_NAME_HINT_RX =
  /(가족|인물|커플|모임|스냅|여행|제주|스키|생일|돌잔치|결혼|휴가|아이|아들|딸|부모|엄마|아빠|할머니|할아버지)/i;
/** 실제 사람 피부톤 최소 비율 (카툰·초록/파란 캐릭터·음식·국그릇 오탐 차단, 그늘·역광·실내 인물 사진은 100% 통과) */
const MIN_HUMAN_SKIN_RATIO = 0.12;

interface CachedFaceStore {
  fingerprint: string;
  updatedAt: number;
  latestCorpusYear: number;
  clusters: FaceMemberCluster[];
}

interface ExtractedFaceSample {
  photo: PhotoItem;
  baseKey: string;
  year: number;
  dateStr: string;
  score: number;
  frontalScore: number;
  facePxW: number;
  sharpness: number;
  hasSunglasses: boolean;
  styleSlot: PassportStyleSlotTag;
  styleShortKo: string;
  boundingBox: [number, number, number, number];
  avatarDataUrl: string;
  embedding: Float32Array;
}

function isMobileOrRemotePhotoAsset(photo: PhotoItem): boolean {
  const pid = String(photo.id || '');
  return !photo.fullPath && (pid.startsWith('mobile_') || pid.startsWith('shadow-remote-') || pid.includes('/'));
}

function getPhotoFaceRefKey(photo: PhotoItem): string {
  return isMobileOrRemotePhotoAsset(photo) ? String(photo.id || photo.name) : String(photo.name || photo.id);
}

function normalizePhotoBaseKey(photoName: string): string {
  return String(photoName || '')
    .replace(/__[0-9A-Za-z가-힣_-]{1,18}_[0-9a-f]{6}(?=\.[^.]+$)/i, '')
    .toLowerCase();
}

let activeScanPromise: Promise<FaceMemberCluster[]> | null = null;
let lastScannedFingerprint = '';

export function isOnDeviceFaceScanRunning(): boolean {
  return activeScanPromise !== null;
}

function buildPhotosFingerprint(photos: PhotoItem[]): string {
  const real = photos.filter(
    (p) =>
      p &&
      !p.quarantined &&
      !NON_PORTRAIT_WORK_OR_TEMP_PATH_RX.test(p.fullPath || '') &&
      !NON_PORTRAIT_WORK_OR_TEMP_PATH_RX.test(p.name || '') &&
      !AI_OR_STOCK_IMAGE_NAME_RX.test(p.name || '')
  );
  if (real.length === 0) return '';
  const head = real.slice(0, 8).map((p) => getPhotoFaceRefKey(p)).join('|');
  const tail = real.slice(-4).map((p) => getPhotoFaceRefKey(p)).join('|');
  return `v15:${real.length}:${head}:${tail}`;
}

let cachedFaceClustersMem: {
  latestCorpusYear: number;
  clusters: FaceMemberCluster[];
  fingerprint: string;
} | null = null;
let cachedFaceClustersMemScope = '';
let activeFacePassportWorker: Worker | null = null;
let isFacePassportPageUnloading = false;

export function invalidateOnDeviceFaceClusterMemoryCache(): void {
  cachedFaceClustersMem = null;
  cachedFaceClustersMemScope = '';
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (ev) => {
    if (!ev.key || ev.key.startsWith(ONDEVICE_FACE_CACHE_KEY)) {
      cachedFaceClustersMem = null;
      cachedFaceClustersMemScope = '';
    }
  });
  const onFacePassportUnload = () => {
    isFacePassportPageUnloading = true;
    if (activeFacePassportWorker) {
      try {
        activeFacePassportWorker.terminate();
      } catch {
        /* ignore */
      }
      activeFacePassportWorker = null;
    }
  };
  window.addEventListener('pagehide', onFacePassportUnload);
  window.addEventListener('beforeunload', onFacePassportUnload);
}

export function loadCachedOnDeviceFaceClusters(): {
  latestCorpusYear: number;
  clusters: FaceMemberCluster[];
  fingerprint: string;
} {
  const scope = resolveActiveFaceAccountScope();
  if (cachedFaceClustersMem && cachedFaceClustersMemScope === scope) {
    return cachedFaceClustersMem;
  }
  try {
    const scopedKey = getScopedFaceStorageKey(ONDEVICE_FACE_CACHE_KEY);
    const raw = localStorage.getItem(scopedKey);
    if (!raw) {
      // 구버전 캐시(v17/v16/v15/v14) 업그레이드 시 유저가 이미 직접 이름을 등록한 얼굴 인식키 시드(대표 얼굴 + 128D 벡터)만 안전 이관하고,
      // 4각도 정방향 복원·정밀 임계치가 반영되도록 fingerprint=''로 즉시 재스캔을 유도합니다.
      const legacyRaw =
        localStorage.getItem(getScopedFaceStorageKey('ghosti_ondevice_face_clusters_v17')) ||
        localStorage.getItem(getScopedFaceStorageKey('ghosti_ondevice_face_clusters_v16')) ||
        localStorage.getItem(getScopedFaceStorageKey('ghosti_ondevice_face_clusters_v15')) ||
        localStorage.getItem(getScopedFaceStorageKey('ghosti_ondevice_face_clusters_v14'));
      if (legacyRaw) {
        try {
          const parsedLegacy = JSON.parse(legacyRaw) as CachedFaceStore;
          if (parsedLegacy && Array.isArray(parsedLegacy.clusters)) {
            const migratedRegistered = parsedLegacy.clusters
              .filter((c) => c && !c.excludedAsPasserby && Boolean(c.registeredName?.trim()))
              .map((c) => {
                const repOnly = c.representativePhoto ? [c.representativePhoto] : [];
                return {
                  ...c,
                  matchedPhotoFiles: repOnly,
                  matchedPhotoCount: Math.max(1, repOnly.length),
                };
              });
            if (migratedRegistered.length > 0) {
              cachedFaceClustersMemScope = scope;
              cachedFaceClustersMem = {
                latestCorpusYear: Number(parsedLegacy.latestCorpusYear) || new Date().getFullYear(),
                clusters: migratedRegistered,
                fingerprint: '',
              };
              return cachedFaceClustersMem;
            }
          }
        } catch {
          /* ignore legacy v14 parse error */
        }
      }
      cachedFaceClustersMemScope = scope;
      cachedFaceClustersMem = { latestCorpusYear: new Date().getFullYear(), clusters: [], fingerprint: '' };
      return cachedFaceClustersMem;
    }
    const parsed = JSON.parse(raw) as CachedFaceStore;
    if (!parsed || !Array.isArray(parsed.clusters)) {
      cachedFaceClustersMemScope = scope;
      cachedFaceClustersMem = { latestCorpusYear: new Date().getFullYear(), clusters: [], fingerprint: '' };
      return cachedFaceClustersMem;
    }
    // 중복 clusterId 오염 캐시 방어 검증
    const seenIds = new Set<string>();
    for (const c of parsed.clusters) {
      if (!c?.clusterId || seenIds.has(c.clusterId)) {
        cachedFaceClustersMemScope = scope;
        cachedFaceClustersMem = { latestCorpusYear: new Date().getFullYear(), clusters: [], fingerprint: '' };
        return cachedFaceClustersMem;
      }
      seenIds.add(c.clusterId);
    }
    cachedFaceClustersMemScope = scope;
    cachedFaceClustersMem = {
      latestCorpusYear: Number(parsed.latestCorpusYear) || new Date().getFullYear(),
      clusters: parsed.clusters,
      fingerprint: String(parsed.fingerprint || ''),
    };
    return cachedFaceClustersMem;
  } catch {
    return { latestCorpusYear: new Date().getFullYear(), clusters: [], fingerprint: '' };
  }
}

export function saveCachedOnDeviceFaceClusters(
  clusters: FaceMemberCluster[],
  latestCorpusYear: number,
  fingerprint?: string
): void {
  try {
    const scope = resolveActiveFaceAccountScope();
    const scopedKey = getScopedFaceStorageKey(ONDEVICE_FACE_CACHE_KEY);
    const prev = loadCachedOnDeviceFaceClusters();
    const nextFp = fingerprint ?? prev.fingerprint;
    const payload: CachedFaceStore = {
      fingerprint: nextFp,
      updatedAt: Date.now(),
      latestCorpusYear,
      clusters,
    };
    cachedFaceClustersMemScope = scope;
    cachedFaceClustersMem = {
      latestCorpusYear,
      clusters,
      fingerprint: nextFp,
    };
    localStorage.setItem(scopedKey, JSON.stringify(payload));
  } catch {
    /* ignore quota errors */
  }
}

function parsePhotoYearAndDate(photo: PhotoItem): { year: number; dateStr: string } {
  const nowYear = new Date().getFullYear();
  const cleanName = normalizePhotoBaseKey(photo.name || '');

  // 1순위: 파일명에 명시된 실제 촬영일자(예: 제주대가족여행_20200622_..., 20240720_182301.jpg) — 폴더 복사일(st_mtime=2026) 오염 방지
  const nm = cleanName.match(/(?:^|\D)(19[89]\d|20[0-3]\d)[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?:\D|$)/);
  if (nm) {
    const y = Math.min(nowYear, Math.max(1980, Number(nm[1])));
    return { year: y, dateStr: `${y}-${nm[2]}-${nm[3]}` };
  }

  // 2순위: 13자리 밀리초 타임스탬프 파일명(예: 1721441387443.jpg)
  const epochMatch = cleanName.match(/^(1[4-9]\d{11})(?:\(\d+\))?\.[a-z0-9]+$/i);
  if (epochMatch) {
    const dt = new Date(Number(epochMatch[1]));
    const y = dt.getFullYear();
    if (y >= 2014 && y <= nowYear) {
      const m = String(dt.getMonth() + 1).padStart(2, '0');
      const d = String(dt.getDate()).padStart(2, '0');
      return { year: y, dateStr: `${y}-${m}-${d}` };
    }
  }

  // 3순위: EXIF / 메타데이터 촬영일(photo.date)
  const dateRaw = String(photo.date || '').trim();
  const dm = dateRaw.match(/(19\d{2}|20\d{2})[-./]?(\d{2})?[-./]?(\d{2})?/);
  if (dm) {
    const y = Math.min(nowYear, Math.max(1980, Number(dm[1])));
    const m = dm[2] || '01';
    const d = dm[3] || '01';
    return { year: y, dateStr: `${y}-${m}-${d}` };
  }

  if (photo.mtimeMs && photo.mtimeMs > 946684800000) {
    const dt = new Date(photo.mtimeMs);
    const y = Math.min(nowYear, Math.max(1980, dt.getFullYear()));
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return { year: y, dateStr: `${y}-${m}-${d}` };
  }
  return { year: nowYear, dateStr: `${nowYear}-01-01` };
}

/**
 * 연도별 균등 층화 표집(Stratified Multi-Year Portrait-First Sampling)
 * - 최신 특정 연도(예: 2024 커플 여행 170장)가 스캔 쿼터를 독점해 과거 가족 여행 폴더(2017~2020 자녀·부모님 사진)가
 *   통째로 누락되는 현상을 원천 차단합니다.
 * - 동명 중복 사본을 먼저 걸러낸 뒤 촬영 연도별로 버킷을 나누고, 각 연도 안에서는 가족·인물·여행 폴더 및 카메라 원본 JPEG를
 *   우선 정렬하여 모든 연도에서 라운드로빈으로 고르게 추출합니다.
 */
function selectStratifiedFaceScanCandidates(basePool: PhotoItem[], maxCount: number): PhotoItem[] {
  const byBaseKey = new Map<string, PhotoItem>();
  for (const p of basePool) {
    const key = isMobileOrRemotePhotoAsset(p)
      ? String(p.id || p.name).toLowerCase()
      : normalizePhotoBaseKey(p.name);
    const prev = byBaseKey.get(key);
    if (!prev) {
      byBaseKey.set(key, p);
    } else {
      const prevHasHashSuffix = /__[0-9A-Za-z가-힣_-]{1,18}_[0-9a-f]{6}(?=\.[^.]+$)/i.test(prev.name);
      const curHasHashSuffix = /__[0-9A-Za-z가-힣_-]{1,18}_[0-9a-f]{6}(?=\.[^.]+$)/i.test(p.name);
      if (prevHasHashSuffix && !curHasHashSuffix) {
        byBaseKey.set(key, p);
      }
    }
  }

  const deduped = Array.from(byBaseKey.values());
  const byYear = new Map<number, PhotoItem[]>();
  for (const p of deduped) {
    const { year } = parsePhotoYearAndDate(p);
    const list = byYear.get(year);
    if (list) list.push(p);
    else byYear.set(year, [p]);
  }

  const scoreCandidatePriority = (p: PhotoItem): number => {
    const pathAndName = `${p.fullPath || ''} ${p.name || ''}`;
    let rank = 0;
    if (!PORTRAIT_FOLDER_OR_NAME_HINT_RX.test(pathAndName)) rank += 10;
    if (!(REAL_CAMERA_PHOTO_NAME_RX.test(p.name) && /\.jpe?g$/i.test(p.name))) rank += 4;
    if (SCREENSHOT_NAME_RX.test(p.name) || /\.png$/i.test(p.name)) rank += 20;
    return rank;
  };

  const yearsDesc = Array.from(byYear.keys()).sort((a, b) => b - a);
  for (const y of yearsDesc) {
    const arr = byYear.get(y)!;
    arr.sort((a, b) => {
      const pa = scoreCandidatePriority(a);
      const pb = scoreCandidatePriority(b);
      if (pa !== pb) return pa - pb;
      return (b.mtimeMs || 0) - (a.mtimeMs || 0);
    });
  }

  const selected: PhotoItem[] = [];
  const cursors = new Map<number, number>(yearsDesc.map((y) => [y, 0]));
  while (selected.length < maxCount) {
    let pickedInRound = false;
    for (const y of yearsDesc) {
      const arr = byYear.get(y)!;
      const idx = cursors.get(y) || 0;
      if (idx < arr.length) {
        selected.push(arr[idx]);
        cursors.set(y, idx + 1);
        pickedInRound = true;
        if (selected.length >= maxCount) break;
      }
    }
    if (!pickedInRound) break;
  }
  return selected;
}

function loadImageForFaceScan(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!url) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      resolve(null);
    }, 4500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img.naturalWidth > 16 && img.naturalHeight > 16 ? img : null);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

type ScanImageSource = HTMLImageElement | HTMLCanvasElement;

function getSourceSize(src: ScanImageSource): { ow: number; oh: number } {
  if (src instanceof HTMLCanvasElement) {
    return { ow: src.width, oh: src.height };
  }
  return { ow: src.naturalWidth, oh: src.naturalHeight };
}

/**
 * 무EXIF 상하반전(180°)·측면회전(90°/270°) 촬영 사진을 정방향(0°) 캔버스로 복원
 * - degCw = 90(시계 90°), 180(상하반전), 270(반시계 90°)
 */
function drawRotatedSource(
  img: HTMLImageElement,
  degCw: 90 | 180 | 270,
  rotCanvas: HTMLCanvasElement,
  rotCtx: CanvasRenderingContext2D
): HTMLCanvasElement {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  rotCtx.setTransform(1, 0, 0, 1, 0, 0);
  if (degCw === 180) {
    rotCanvas.width = iw;
    rotCanvas.height = ih;
    rotCtx.clearRect(0, 0, iw, ih);
    rotCtx.translate(iw, ih);
    rotCtx.rotate(Math.PI);
    rotCtx.drawImage(img, 0, 0);
  } else if (degCw === 90) {
    rotCanvas.width = ih;
    rotCanvas.height = iw;
    rotCtx.clearRect(0, 0, ih, iw);
    rotCtx.translate(ih, 0);
    rotCtx.rotate(Math.PI / 2);
    rotCtx.drawImage(img, 0, 0);
  } else {
    rotCanvas.width = ih;
    rotCanvas.height = iw;
    rotCtx.clearRect(0, 0, ih, iw);
    rotCtx.translate(0, iw);
    rotCtx.rotate(-Math.PI / 2);
    rotCtx.drawImage(img, 0, 0);
  }
  rotCtx.setTransform(1, 0, 0, 1, 0, 0);
  return rotCanvas;
}

/**
 * YuNet 5점 랜드마크에서 양안 평균 Y가 입꼬리 평균 Y보다 아래에 있는 상하반전(180°) 오검출 여부 판별
 */
function hasInvertedFaceLandmarks(faces: WorkerDetectedFace[]): boolean {
  for (const f of faces) {
    if (!f.landmarks || f.landmarks.length < 10) continue;
    const eyeY = (f.landmarks[1] + f.landmarks[3]) * 0.5;
    const mouthY = (f.landmarks[7] + f.landmarks[9]) * 0.5;
    if (eyeY > mouthY + 0.004) return true;
  }
  return false;
}

/**
 * [4각도(0°/180°/90°/270°) 온디바이스 정방향 자동 복원 검출기 (단일 SSOT)]
 * - 정상 정방향(0°) 사진에서 고신뢰(>=0.95) 정방향 얼굴이 잡히면 추가 회전 없이 0ms 즉시 통과
 * - 0°에서 0명이거나 신뢰도가 애매(<0.95)하거나 눈·입이 뒤집힌 경우에만 180° 정방향을 검증
 * - 0°·180° 모두 0명이거나 신뢰도가 낮으면(<0.86) 옆으로 찍힌 90°(시계)/270°(반시계)도 자동 복원
 */
async function detectFacesWithAutoUpright(
  img: HTMLImageElement,
  inputCanvas: HTMLCanvasElement,
  inputCtx: CanvasRenderingContext2D,
  rotCanvas: HTMLCanvasElement,
  rotCtx: CanvasRenderingContext2D,
  detectInWorker: (
    bgr: Float32Array,
    origW: number,
    origH: number,
    scale: number,
    scoreThreshold?: number
  ) => Promise<WorkerDetectedFace[]>,
  opts?: { baseThreshold?: number; acceptRotThreshold?: number }
): Promise<{
  activeSource: ScanImageSource;
  faces: WorkerDetectedFace[];
  rotationDeg: AutoPhotoRotationDeg;
}> {
  const baseTh = opts?.baseThreshold ?? 0.80;
  const acceptRotTh = opts?.acceptRotThreshold ?? 0.81;

  let activeSource: ScanImageSource = img;
  let rotationDeg: AutoPhotoRotationDeg = 0;

  const in0 = prepareYuNetInput(img, inputCanvas, inputCtx);
  let faces = await detectInWorker(in0.bgr, in0.origW, in0.origH, in0.scale, baseTh);
  const maxScore0 = faces.length > 0 ? faces[0].score : 0;
  const inverted0 = hasInvertedFaceLandmarks(faces);

  // 정상 정방향(0°) 고신뢰 사진은 0ms 즉시 통과
  if (faces.length > 0 && maxScore0 >= 0.95 && !inverted0) {
    return { activeSource, faces, rotationDeg };
  }

  // 1) 상하반전(180°) 검증: 0° 미검출·저신뢰(<0.95)·랜드마크 역전 시에만 수행
  const src180 = drawRotatedSource(img, 180, rotCanvas, rotCtx);
  const in180 = prepareYuNetInput(src180, inputCanvas, inputCtx);
  const faces180 = await detectInWorker(in180.bgr, in180.origW, in180.origH, in180.scale, baseTh);
  const maxScore180 = faces180.length > 0 ? faces180[0].score : 0;
  const inverted180 = hasInvertedFaceLandmarks(faces180);

  const shouldAdopt180 =
    faces180.length > 0 &&
    !inverted180 &&
    ((faces.length === 0 && maxScore180 >= acceptRotTh) ||
      (inverted0 && maxScore180 >= acceptRotTh) ||
      (faces180.length > faces.length && maxScore180 >= Math.max(acceptRotTh + 0.02, maxScore0 - 0.01)) ||
      (maxScore180 >= acceptRotTh + 0.02 && maxScore180 > maxScore0 + 0.012));

  if (shouldAdopt180) {
    activeSource = src180;
    faces = faces180;
    rotationDeg = 180;
  }

  // 2) 옆으로 돌려 찍힌 사진(시계 90° / 반시계 270°) 검증:
  //    0°·180° 모두 얼굴이 없거나 최고 신뢰도가 낮을 때(<0.86)만 수행
  const bestSoFar = faces.length > 0 ? faces[0].score : 0;
  if (faces.length === 0 || bestSoFar < 0.86) {
    const sideTh = Math.max(baseTh, 0.80);
    const sideAccept = Math.max(acceptRotTh + 0.02, 0.83);

    const src90 = drawRotatedSource(img, 90, rotCanvas, rotCtx);
    const in90 = prepareYuNetInput(src90, inputCanvas, inputCtx);
    const faces90 = await detectInWorker(in90.bgr, in90.origW, in90.origH, in90.scale, sideTh);
    const maxScore90 = faces90.length > 0 && !hasInvertedFaceLandmarks(faces90) ? faces90[0].score : 0;

    const src270 = drawRotatedSource(img, 270, rotCanvas, rotCtx);
    const in270 = prepareYuNetInput(src270, inputCanvas, inputCtx);
    const faces270 = await detectInWorker(in270.bgr, in270.origW, in270.origH, in270.scale, sideTh);
    const maxScore270 = faces270.length > 0 && !hasInvertedFaceLandmarks(faces270) ? faces270[0].score : 0;

    if (
      maxScore90 >= sideAccept &&
      maxScore90 >= maxScore270 &&
      (faces.length === 0 || maxScore90 > bestSoFar + 0.02)
    ) {
      activeSource = drawRotatedSource(img, 90, rotCanvas, rotCtx);
      faces = faces90;
      rotationDeg = 90;
    } else if (
      maxScore270 >= sideAccept &&
      (faces.length === 0 || maxScore270 > bestSoFar + 0.02)
    ) {
      activeSource = src270;
      faces = faces270;
      rotationDeg = 270;
    }
  }

  return { activeSource, faces, rotationDeg };
}

function prepareYuNetInput(
  src: ScanImageSource,
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D
): { bgr: Float32Array; origW: number; origH: number; scale: number } {
  const { ow: origW, oh: origH } = getSourceSize(src);
  const scale = Math.min(640 / origW, 640 / origH);
  const nw = Math.max(1, Math.round(origW * scale));
  const nh = Math.max(1, Math.round(origH * scale));

  canvas.width = 640;
  canvas.height = 640;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 640, 640);
  ctx.drawImage(src, 0, 0, nw, nh);

  const rgba = ctx.getImageData(0, 0, 640, 640).data;
  const planeSize = 640 * 640;
  const bgr = new Float32Array(3 * planeSize);
  for (let i = 0, p = 0; i < planeSize; i++, p += 4) {
    bgr[i] = rgba[p + 2]; // B
    bgr[planeSize + i] = rgba[p + 1]; // G
    bgr[2 * planeSize + i] = rgba[p]; // R
  }
  return { bgr, origW, origH, scale };
}

function prepareFaceCropAndBgr112(
  src: ScanImageSource,
  face: WorkerDetectedFace,
  cropCanvas: HTMLCanvasElement,
  cropCtx: CanvasRenderingContext2D,
  sfaceCanvas: HTMLCanvasElement,
  sfaceCtx: CanvasRenderingContext2D
): {
  avatarDataUrl: string;
  faceBgr112: Float32Array;
  sharpness: number;
  facePxW: number;
  hasSunglasses: boolean;
  styleSlot: PassportStyleSlotTag;
  styleShortKo: string;
  isRealHumanFace: boolean;
} {
  const { ow, oh } = getSourceSize(src);
  const fx1 = face.x1 * ow;
  const fy1 = face.y1 * oh;
  const fw = Math.max(8, (face.x2 - face.x1) * ow);
  const fh = Math.max(8, (face.y2 - face.y1) * oh);
  const eyeSpanPx =
    face.landmarks && face.landmarks.length === 10
      ? Math.hypot((face.landmarks[2] - face.landmarks[0]) * ow, (face.landmarks[3] - face.landmarks[1]) * oh)
      : fw * 0.35;

  // 초소형 원경 배경 얼굴(19px 미만 또는 양안 간격 5.8px 미만)은 112x112 확대 시 이목구비가 뭉개져 타인과 오병합되므로 여권 후보에서 배제
  if (Math.min(fw, fh) < MIN_PASSPORT_FACE_PX || eyeSpanPx < MIN_PASSPORT_EYE_SPAN_PX) {
    return {
      avatarDataUrl: '',
      faceBgr112: new Float32Array(0),
      sharpness: 0,
      facePxW: fw,
      hasSunglasses: false,
      styleSlot: '정면·선명',
      styleShortKo: '정면',
      isRealHumanFace: false,
    };
  }

  // 여권 아바타용 정사각형 크롭 (상하좌우 28% 여백)
  const side = Math.max(fw, fh) * 1.56;
  const cx = fx1 + fw * 0.5;
  const cy = fy1 + fh * 0.46;
  const sx = Math.max(0, Math.min(ow - 1, cx - side * 0.5));
  const sy = Math.max(0, Math.min(oh - 1, cy - side * 0.5));
  const sw = Math.max(8, Math.min(ow - sx, side));
  const sh = Math.max(8, Math.min(oh - sy, side));

  cropCanvas.width = 128;
  cropCanvas.height = 128;
  cropCtx.clearRect(0, 0, 128, 128);
  cropCtx.drawImage(src, sx, sy, sw, sh, 0, 0, 128, 128);
  const avatarDataUrl = cropCanvas.toDataURL('image/jpeg', 0.72);

  // SFace int8 112x112 공식 5점 랜드마크 2D 유사변환(ArcFace alignCrop)
  // (비정렬 단순 크롭 시 고개 기울기·크기 차이로 동일인이 여러 칸에 분리되거나 타인이 섞이는 문제를 근본 해결)
  sfaceCanvas.width = 112;
  sfaceCanvas.height = 112;
  sfaceCtx.setTransform(1, 0, 0, 1, 0, 0);
  sfaceCtx.clearRect(0, 0, 112, 112);

  let alignedOk = false;
  if (face.landmarks && face.landmarks.length === 10) {
    let meanSx = 0;
    let meanSy = 0;
    let meanDx = 0;
    let meanDy = 0;
    const pts: Array<[number, number]> = [];
    for (let k = 0; k < 5; k++) {
      const sxPt = face.landmarks[k * 2] * ow;
      const syPt = face.landmarks[k * 2 + 1] * oh;
      pts.push([sxPt, syPt]);
      meanSx += sxPt;
      meanSy += syPt;
      meanDx += ARCFACE_REF_112[k][0];
      meanDy += ARCFACE_REF_112[k][1];
    }
    meanSx /= 5;
    meanSy /= 5;
    meanDx /= 5;
    meanDy /= 5;

    let denom = 0;
    let numA = 0;
    let numB = 0;
    for (let k = 0; k < 5; k++) {
      const dsx = pts[k][0] - meanSx;
      const dsy = pts[k][1] - meanSy;
      const ddx = ARCFACE_REF_112[k][0] - meanDx;
      const ddy = ARCFACE_REF_112[k][1] - meanDy;
      denom += dsx * dsx + dsy * dsy;
      numA += dsx * ddx + dsy * ddy;
      numB += dsx * ddy - dsy * ddx;
    }
    if (denom > 16) {
      const a = numA / denom;
      const b = numB / denom;
      const sc = Math.hypot(a, b);
      if (sc > 0.05 && sc < 20) {
        const tx = meanDx - (a * meanSx - b * meanSy);
        const ty = meanDy - (b * meanSx + a * meanSy);
        sfaceCtx.setTransform(a, b, -b, a, tx, ty);
        sfaceCtx.drawImage(src, 0, 0);
        sfaceCtx.setTransform(1, 0, 0, 1, 0, 0);
        alignedOk = true;
      }
    }
  }
  if (!alignedOk) {
    const sSide = Math.max(fw, fh) * 1.15;
    const ssx = Math.max(0, Math.min(ow - 1, cx - sSide * 0.5));
    const ssy = Math.max(0, Math.min(oh - 1, cy - sSide * 0.5));
    const ssw = Math.max(8, Math.min(ow - ssx, sSide));
    const ssh = Math.max(8, Math.min(oh - ssy, sSide));
    sfaceCtx.drawImage(src, ssx, ssy, ssw, ssh, 0, 0, 112, 112);
  }
  const rgba = sfaceCtx.getImageData(0, 0, 112, 112).data;

  const plane = 112 * 112;
  const faceBgr112 = new Float32Array(3 * plane);
  let gradSum = 0;
  let coreTotal = 0;
  let skinPixels = 0;
  let nonHumanColorPixels = 0;
  let foodSatPixels = 0;
  let eyeLumaSum = 0;
  let eyeCount = 0;
  let cheekLumaSum = 0;
  let cheekCount = 0;
  let warmOutdoorPixels = 0;

  for (let i = 0, p = 0; i < plane; i++, p += 4) {
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    faceBgr112[i] = b; // B
    faceBgr112[plane + i] = g; // G
    faceBgr112[2 * plane + i] = r; // R
    if (i > 112 && (i & 3) === 0) {
      const gCur = g;
      const gLeft = rgba[p - 3];
      const gUp = rgba[p - 112 * 4 + 1];
      gradSum += Math.abs(gCur - gLeft) + Math.abs(gCur - gUp);
    }

    const row = Math.floor(i / 112);
    const col = i - row * 112;
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;

    // ArcFace 112x112 정렬 기준 양안(y=51.6, x=38.3·73.5) vs 양볼(y=64..84) 휘도 비교로 선글라스·챙모자 그늘 광학 판별
    if (row >= 42 && row <= 60 && col >= 26 && col <= 86) {
      eyeLumaSum += luma;
      eyeCount++;
    } else if (row >= 64 && row <= 84 && col >= 30 && col <= 82) {
      cheekLumaSum += luma;
      cheekCount++;
    }

    // 얼굴 중심 영역(볼·코·입 주변 60% 코어) 피부색 vs 캐릭터·음식(국/찌개/식판) 색감 검증
    if (row >= 22 && row <= 92 && col >= 22 && col <= 90) {
      coreTotal++;
      // YCbCr 변환 (ITU-R BT.601)
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      if (luma >= 132 && r > b + 28) {
        warmOutdoorPixels++;
      }
      // 고채도 주황·노랑·빨강 국물/찌개/음식 색감 판별 (실제 사람 피부에는 나타나지 않는 극단 채도)
      const isHighSatFoodOrSauce =
        (r > 135 && g > 65 && b < 48 && r - b > 95) ||
        (cr > 172 && cb < 86);
      if (isHighSatFoodOrSauce) {
        foodSatPixels++;
      }
      // 자연 조명·실내외·선글라스·역광·그늘을 포괄하는 표준 사람 피부색 범위 (Chai & Ngan YCbCr)
      const isNaturalSkin =
        !isHighSatFoodOrSauce &&
        r > 42 &&
        g > 26 &&
        b > 14 &&
        r >= g - 8 &&
        r > b + 6 &&
        cr >= 131 &&
        cr <= 170 &&
        cb >= 78 &&
        cb <= 130;
      if (isNaturalSkin) {
        skinPixels++;
      } else if (
        // 초록/연두/파랑/보라/원색 노랑 등 사람 얼굴 중심부에 나타날 수 없는 캐릭터·사물 색상
        (g > r + 12 && g > b + 15) ||
        (b > r + 18 && b > g + 10) ||
        (r > 150 && g > 155 && b < 75 && cr < 134)
      ) {
        nonHumanColorPixels++;
      }
    }
  }

  const skinRatio = coreTotal > 0 ? skinPixels / coreTotal : 0;
  const nonHumanRatio = coreTotal > 0 ? nonHumanColorPixels / coreTotal : 0;
  const foodSatRatio = coreTotal > 0 ? foodSatPixels / coreTotal : 0;
  const isRealHumanFace =
    skinRatio >= MIN_HUMAN_SKIN_RATIO &&
    nonHumanRatio < 0.25 &&
    foodSatRatio < 0.22 &&
    skinRatio > nonHumanRatio;
  const sharpness = Math.min(99, Math.max(55, Math.round(55 + (gradSum / 35000) * 44)));

  // [5대 스타일 슬롯 광학 분류]: ① 선글라스·역광 ② 야간·실내 ③ 측면·미소 ④ 야외·노을 ⑤ 정면·선명
  const eyeLuma = eyeCount > 0 ? eyeLumaSum / eyeCount : 120;
  const cheekLuma = cheekCount > 0 ? cheekLumaSum / cheekCount : 120;
  const warmRatio = coreTotal > 0 ? warmOutdoorPixels / coreTotal : 0;
  const hasSunglasses = eyeLuma < 75 && eyeLuma < cheekLuma * 0.72;

  let styleSlot: PassportStyleSlotTag = '정면·선명';
  let styleShortKo = '정면';
  if (hasSunglasses) {
    styleSlot = '선글라스·역광';
    styleShortKo = '선글라스';
  } else if (cheekLuma < 86) {
    styleSlot = '야간·실내';
    styleShortKo = '야간';
  } else if (face.frontalScore < 0.87) {
    styleSlot = '측면·미소';
    styleShortKo = '측면';
  } else if (warmRatio >= 0.32 || cheekLuma >= 146) {
    styleSlot = '야외·노을';
    styleShortKo = '야외';
  }

  return { avatarDataUrl, faceBgr112, sharpness, facePxW: fw, hasSunglasses, styleSlot, styleShortKo, isRealHumanFace };
}

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) s += a[i] * b[i];
  return s;
}

function hasPhotoOverlap(aKeys: Set<string>, bKeys: Set<string>): boolean {
  const [smaller, larger] = aKeys.size <= bKeys.size ? [aKeys, bKeys] : [bKeys, aKeys];
  for (const k of smaller) {
    if (larger.has(k)) return true;
  }
  return false;
}

function computeTop3CrossPairMean(a: ExtractedFaceSample[], b: ExtractedFaceSample[]): number {
  let t1 = -1;
  let t2 = -1;
  let t3 = -1;
  let count = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      const s = dot(a[i].embedding, b[j].embedding);
      count++;
      if (s > t1) {
        t3 = t2;
        t2 = t1;
        t1 = s;
      } else if (s > t2) {
        t3 = t2;
        t2 = s;
      } else if (s > t3) {
        t3 = s;
      }
    }
  }
  if (count === 0) return -1;
  if (count === 1) return t1;
  if (count === 2) return (t1 + t2) / 2;
  return (t1 + t2 + t3) / 3;
}

function clusterExtractedFaces(
  samples: ExtractedFaceSample[],
  existingClusters: FaceMemberCluster[]
): { clusters: FaceMemberCluster[]; latestCorpusYear: number } {
  interface WorkingCluster {
    centroid: Float32Array;
    members: ExtractedFaceSample[];
    photoKeys: Set<string>;
  }
  const working: WorkingCluster[] = [];

  // 가장 크고 정면인 선명한 얼굴이 각 인물 클러스터의 기준 시드(members[0])가 되도록 품질순 정렬
  const orderedSamples = samples
    .slice()
    .sort((a, b) => b.frontalScore * Math.min(80, b.facePxW) - a.frontalScore * Math.min(80, a.facePxW));

  for (const s of orderedSamples) {
    let bestIdx = -1;
    let bestSim = SIMILARITY_THRESHOLD;
    for (let i = 0; i < working.length; i++) {
      // [동일 사진 동반 등장 분리(Cannot-Link)]: 한 사진에서 동시에 검출된 두 얼굴은 서로 다른 인물이므로 절대 같은 칸에 넣지 않음
      if (working[i].photoKeys.has(s.baseKey)) continue;
      const sim = dot(s.embedding, working[i].centroid);
      // 클러스터 대표(첫 번째) 샘플과의 최소 유사도도 함께 검증해 점진적 평균 이동(drift)에 의한 혈연 타 가족 합류 원천 차단
      const seedSim = dot(s.embedding, working[i].members[0].embedding);
      if (sim > bestSim && seedSim >= SIMILARITY_THRESHOLD - 0.02) {
        bestSim = sim;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      const wc = working[bestIdx];
      wc.members.push(s);
      wc.photoKeys.add(s.baseKey);
      const n = wc.members.length;
      const next = new Float32Array(wc.centroid.length);
      let norm = 0;
      for (let d = 0; d < next.length; d++) {
        next[d] = (wc.centroid[d] * (n - 1) + s.embedding[d]) / n;
        norm += next[d] * next[d];
      }
      norm = Math.sqrt(norm) + 1e-6;
      for (let d = 0; d < next.length; d++) next[d] /= norm;
      wc.centroid = next;
    } else {
      working.push({
        centroid: new Float32Array(s.embedding),
        members: [s],
        photoKeys: new Set([s.baseKey]),
      });
    }
  }

  // [1단계 — 순수 고순도 벡터 재병합]: Cannot-Link 통과 + 중심 유사도(0.42) + 상위 3쌍 평균 유사도(0.45)
  const mergeClusterPair = (idxA: number, idxB: number) => {
    const a = working[idxA];
    const b = working[idxB];
    const combinedMembers = [...a.members, ...b.members];
    const next = new Float32Array(a.centroid.length);
    let norm = 0;
    for (let d = 0; d < next.length; d++) {
      next[d] = (a.centroid[d] * a.members.length + b.centroid[d] * b.members.length) / combinedMembers.length;
      norm += next[d] * next[d];
    }
    norm = Math.sqrt(norm) + 1e-6;
    for (let d = 0; d < next.length; d++) next[d] /= norm;
    a.members = combinedMembers;
    for (const k of b.photoKeys) a.photoKeys.add(k);
    a.centroid = next;
    working.splice(idxB, 1);
  };

  let mergedAny = true;
  while (mergedAny && working.length > 1) {
    mergedAny = false;
    let bestI = -1;
    let bestJ = -1;
    let bestPairSim = MERGE_CENTROID_THRESHOLD;
    for (let i = 0; i < working.length; i++) {
      for (let j = i + 1; j < working.length; j++) {
        if (hasPhotoOverlap(working[i].photoKeys, working[j].photoKeys)) continue;
        const pairSim = dot(working[i].centroid, working[j].centroid);
        if (pairSim <= bestPairSim) continue;
        const top3Mean = computeTop3CrossPairMean(working[i].members, working[j].members);
        if (top3Mean >= MERGE_TOP3_PAIR_THRESHOLD) {
          bestPairSim = pairSim;
          bestI = i;
          bestJ = j;
        }
      }
    }
    if (bestI >= 0 && bestJ >= 0) {
      mergeClusterPair(bestI, bestJ);
      mergedAny = true;
    }
  }

  // [2단계 — 특허 제3호 시공간 연속성(동일 촬영일) + 동반 등장 가족(Companion) 맥락 족쇄 재병합]:
  // 챙모자·짙은 선글라스로 눈이 가려져 중심 유사도가 0.34~0.41로 내려간 경우에도,
  // ① 한 사진에 동시에 찍힌 적이 없고(Cannot-Link 통과),
  // ② 제3의 주요 가족 묶음(3장 이상 등장)과 양쪽 모두 커플·단체 사진으로 동반 등장했거나 같은 날짜에 촬영되었으며,
  // ③ 상위 3쌍 코사인 유사도가 0.44 이상이면 묻지 않고 동일 인물('선글라스·역광' 슬롯)로 자동 흡수합니다.
  let contextMerged = true;
  while (contextMerged && working.length > 1) {
    contextMerged = false;
    let bestI = -1;
    let bestJ = -1;
    let bestScore = -1;
    for (let i = 0; i < working.length; i++) {
      for (let j = i + 1; j < working.length; j++) {
        const wi = working[i];
        const wj = working[j];
        if (hasPhotoOverlap(wi.photoKeys, wj.photoKeys)) continue;
        const pairSim = dot(wi.centroid, wj.centroid);
        if (pairSim < CONTEXT_LOCK_CENTROID_THRESHOLD) continue;

        const sgRatioI = wi.members.filter((m) => m.hasSunglasses).length / Math.max(1, wi.members.length);
        const sgRatioJ = wj.members.filter((m) => m.hasSunglasses).length / Math.max(1, wj.members.length);
        const eitherSunglasses = sgRatioI >= 0.35 || sgRatioJ >= 0.35;
        // 맨얼굴 사진끼리는 1단계 고순도 임계치(0.46/0.48)만 허용하며, 선글라스·역광 서브 묶음에만 맥락 족쇄를 적용해 형제·부모자녀 오병합을 차단!
        if (!eitherSunglasses) continue;

        const top3Mean = computeTop3CrossPairMean(wi.members, wj.members);
        if (top3Mean < CONTEXT_LOCK_SUNGLASSES_TOP3_THRESHOLD) continue;

        const datesI = new Set(wi.members.map((m) => m.dateStr));
        const hasSharedDate = wj.members.some((m) => datesI.has(m.dateStr));

        let hasSharedCompanion = false;
        for (let k = 0; k < working.length; k++) {
          if (k === i || k === j) continue;
          if (working[k].photoKeys.size < 3) continue;
          if (hasPhotoOverlap(wi.photoKeys, working[k].photoKeys) && hasPhotoOverlap(wj.photoKeys, working[k].photoKeys)) {
            hasSharedCompanion = true;
            break;
          }
        }

        const contextLocked = hasSharedDate && (hasSharedCompanion || top3Mean >= 0.46);
        if (!contextLocked) continue;

        const combinedScore = top3Mean + pairSim * 0.5;
        if (combinedScore > bestScore) {
          bestScore = combinedScore;
          bestI = i;
          bestJ = j;
        }
      }
    }
    if (bestI >= 0 && bestJ >= 0) {
      mergeClusterPair(bestI, bestJ);
      contextMerged = true;
    }
  }

  // [3단계 — 특허 핵심: 등록 인물 다중 대표 벡터(Multi-Prototype) 기반 배타 경쟁(Winner-Takes-All + Cannot-Link) 정밀 재배정]:
  // 이미 등록된 본인·가족 인물이 1명 이상 존재할 때, 각 인물이 보유한 모든 각도·시기 대표 벡터(prototypeVectors)와
  // 스캔된 전체 개별 얼굴 샘플(samples)을 1:1 배타 경쟁으로 대조합니다.
  // - 1등 인물과의 최대 유사도 >= 0.40 (등록 1명일 때 >= 0.42) AND 2등 인물 대비 배타 마진 >= 0.05 통과 시에만 귀속!
  // - 같은 사진(baseKey)에 동일 인물이 2번 배정되지 않도록 최고 유사도 얼굴 1개만 배정(Cannot-Link 물리 제약)!
  const registeredAnchors = existingClusters
    .filter((ec) => ec && !ec.excludedAsPasserby && Boolean((ec.registeredName || '').trim()))
    .map((ec) => ({
      cluster: ec,
      nameKey: (ec.registeredName || '').trim().toLowerCase(),
      protos: extractClusterPrototypes(ec, 20),
    }))
    .filter((a) => a.protos.length > 0);

  if (registeredAnchors.length > 0 && samples.length > 0) {
    // 같은 이름의 등록 클러스터가 여러 개면 대표 벡터를 1개 앵커로 통합해 배타 경쟁
    const anchorByName = new Map<
      string,
      { cluster: FaceMemberCluster; nameKey: string; protos: number[][]; members: ExtractedFaceSample[]; photoBest: Map<string, { sim: number; sample: ExtractedFaceSample }> }
    >();
    for (const a of registeredAnchors) {
      const prev = anchorByName.get(a.nameKey);
      if (prev) {
        prev.protos = appendUniquePrototypes(prev.protos, a.protos, 20);
      } else {
        anchorByName.set(a.nameKey, {
          cluster: a.cluster,
          nameKey: a.nameKey,
          protos: [...a.protos],
          members: [],
          photoBest: new Map(),
        });
      }
    }
    const anchorList = Array.from(anchorByName.values()).map((a) => {
      // [자가 정화(Self-Purify)]: 과거 구버전에서 혈연 타인(형제 등) 벡터가 섞여 들어간 경우,
      // 기준 1번 대표 벡터와 코사인 유사도 0.36 미만인 이질적 벡터를 제거해 다중 대표 벡터 오염을 원천 차단한다.
      if (a.protos.length >= 2) {
        const primary = a.protos[0];
        const purified = a.protos.filter((v, idx) => idx === 0 || cosineSimNum128(primary, v) >= 0.36);
        return { ...a, protos: purified };
      }
      return a;
    });
    // 다른 형제·가족이 아직 미등록(등록 1명)일 때는 혈연 오혼입 차단을 위해 0.48 고순도 기준 적용,
    // 2명 이상 등록되어 배타 경쟁(Winner-Takes-All)이 작동할 때는 0.42 + 2등 대비 +0.05 마진 적용!
    const minAnchorSim = anchorList.length >= 2 ? 0.42 : 0.48;
    const minWinnerMargin = 0.05;
    const claimedSampleRefs = new Set<ExtractedFaceSample>();

    for (const s of samples) {
      let bestIdx = -1;
      let bestSim = -1;
      let secondSim = -1;
      for (let ai = 0; ai < anchorList.length; ai++) {
        const sim = maxPrototypeCosineSim([s.embedding], anchorList[ai].protos);
        if (sim > bestSim) {
          secondSim = bestSim;
          bestSim = sim;
          bestIdx = ai;
        } else if (sim > secondSim) {
          secondSim = sim;
        }
      }
      if (bestIdx < 0 || bestSim < minAnchorSim) continue;
      if (anchorList.length >= 2 && bestSim - secondSim < minWinnerMargin) continue;

      const winner = anchorList[bestIdx];
      const existingInPhoto = winner.photoBest.get(s.baseKey);
      if (!existingInPhoto || bestSim > existingInPhoto.sim) {
        winner.photoBest.set(s.baseKey, { sim: bestSim, sample: s });
      }
    }

    const rebuiltAnchorWorking: WorkingCluster[] = [];
    for (const anchor of anchorList) {
      const assigned = Array.from(anchor.photoBest.values()).map((v) => v.sample);
      if (assigned.length === 0) continue;
      for (const s of assigned) claimedSampleRefs.add(s);
      const centroid = new Float32Array(assigned[0].embedding.length);
      let norm = 0;
      for (const s of assigned) {
        for (let d = 0; d < centroid.length; d++) centroid[d] += s.embedding[d];
      }
      for (let d = 0; d < centroid.length; d++) {
        centroid[d] /= assigned.length;
        norm += centroid[d] * centroid[d];
      }
      norm = Math.sqrt(norm) + 1e-6;
      for (let d = 0; d < centroid.length; d++) centroid[d] /= norm;
      rebuiltAnchorWorking.push({
        centroid,
        members: assigned,
        photoKeys: new Set(assigned.map((s) => s.baseKey)),
        forcedExistingCluster: anchor.cluster,
        forcedPrototypes: anchor.protos,
      } as WorkingCluster & { forcedExistingCluster?: FaceMemberCluster; forcedPrototypes?: number[][] });
    }

    if (rebuiltAnchorWorking.length > 0) {
      // 등록 인물에게 귀속된 얼굴 샘플은 기존 미등록 working 클러스터에서 제거해 타인 혼입 원천 차단
      const cleanedUnregistered: WorkingCluster[] = [];
      for (const wc of working) {
        const rem = wc.members.filter((m) => !claimedSampleRefs.has(m));
        if (rem.length === 0) continue;
        cleanedUnregistered.push({
          centroid: wc.centroid,
          members: rem,
          photoKeys: new Set(rem.map((m) => m.baseKey)),
        });
      }
      working.length = 0;
      working.push(...rebuiltAnchorWorking, ...cleanedUnregistered);
    }
  }

  working.sort((a, b) => b.members.length - a.members.length);
  // [기획서 정공법 — 등록 인물 수 무제한]: 동일 인물이 3장 이상 등장한 클러스터는 인원 제한 없이 전원 보존하고,
  // 1~2장 미만 보조 묶음만 캐시 비대화 방지를 위해 소수 보존한다.
  const qualifiedWorking = working.filter((w) => w.photoKeys.size >= 3 || w.members.length >= 3);
  const subThresholdWorking = working
    .filter((w) => w.photoKeys.size < 3 && w.members.length < 3)
    .slice(0, MAX_SUB_THRESHOLD_FALLBACK_CLUSTERS);
  const topWorking = [...qualifiedWorking, ...subThresholdWorking];
  const usedClusterIds = new Set<string>();

  let latestCorpusYear = new Date().getFullYear();
  const allYears = samples.map((s) => s.year).filter((y) => y >= 1980);
  if (allYears.length > 0) latestCorpusYear = Math.max(...allYears);

  const clusters: FaceMemberCluster[] = topWorking.map((wc, idx) => {
    // 같은 사진 및 동명 파일(다른 폴더의 복사본) 중복 제거 후 정면·선명도 순 정렬
    const byPhoto = new Map<string, ExtractedFaceSample>();
    for (const m of wc.members) {
      const prev = byPhoto.get(m.baseKey);
      if (!prev || m.frontalScore > prev.frontalScore) {
        byPhoto.set(m.baseKey, m);
      }
    }
    const uniqueSamples = Array.from(byPhoto.values()).sort(
      (a, b) => b.frontalScore * 100 + b.sharpness - (a.frontalScore * 100 + a.sharpness)
    );
    const rep = uniqueSamples[0];

    // [인물별 고유 타임라인 바구니(성인 10년 / 미성년 5년) 먼저 확정]
    const sampleYears = uniqueSamples.map((u) => u.year).filter((y) => y >= 1980);
    const anchorYear = sampleYears.length > 0 ? Math.max(...sampleYears) : latestCorpusYear;
    const avgFaceRatio =
      uniqueSamples.reduce((acc, u) => acc + Math.max(0.04, (u.boundingBox[2] - u.boundingBox[0]) / 1000), 0) /
      Math.max(1, uniqueSamples.length);
    const isLikelyMinor = idx >= 2 && avgFaceRatio < 0.14;
    const spanYears: 10 | 5 = isLikelyMinor ? 5 : 10;

    // [기획서 제3장 정공법 — 인물별 시기 바구니(10년/5년) × 5대 스타일 슬롯(정면·측면·야외·선글라스·야간) 분산 선별]:
    // 전 생애를 임의 6장으로 자르지 않고, 각 시기 바구니마다 서로 다른 스타일 슬롯을 우선 배분하여 바구니당 최대 5장씩 선별한다.
    // 세월이 쌓여 여러 시기 바구니가 존재하면 바구니별로 자동 누적된다.
    const samplesByBucket = new Map<number, ExtractedFaceSample[]>();
    for (const u of uniqueSamples) {
      const bucketIdx = Math.max(0, Math.floor((anchorYear - u.year) / spanYears));
      const arr = samplesByBucket.get(bucketIdx) || [];
      arr.push(u);
      samplesByBucket.set(bucketIdx, arr);
    }

    const selectedCutSamples: ExtractedFaceSample[] = [];
    const sortedBucketIndices = Array.from(samplesByBucket.keys()).sort((a, b) => a - b);
    for (const bIdx of sortedBucketIndices) {
      const bucketSamples = samplesByBucket.get(bIdx) || [];
      const bucketSelected: ExtractedFaceSample[] = [];
      const filledSlots = new Set<PassportStyleSlotTag>();
      const yearsInBucket = new Set<number>();

      const canPickInBucket = (u: ExtractedFaceSample) => {
        if (bucketSelected.includes(u)) return false;
        if (bucketSelected.length >= MAX_CUTS_PER_TIMELINE_BUCKET) return false;
        if (bucketSelected.some((prev) => dot(u.embedding, prev.embedding) > 0.86)) return false;
        return true;
      };
      const pushInBucket = (u: ExtractedFaceSample) => {
        bucketSelected.push(u);
        filledSlots.add(u.styleSlot);
        yearsInBucket.add(u.year);
      };

      // 1차: 바구니 안에서 아직 채워지지 않은 5대 스타일 슬롯별 베스트 1장씩 우선 선별
      for (const u of bucketSamples) {
        if (bucketSelected.length >= MAX_CUTS_PER_TIMELINE_BUCKET) break;
        if (filledSlots.has(u.styleSlot)) continue;
        if (!canPickInBucket(u)) continue;
        pushInBucket(u);
      }
      // 2차: 남은 슬롯은 바구니 안의 다른 연도 사진으로 보충
      if (bucketSelected.length < MAX_CUTS_PER_TIMELINE_BUCKET) {
        for (const u of bucketSamples) {
          if (bucketSelected.length >= MAX_CUTS_PER_TIMELINE_BUCKET) break;
          if (yearsInBucket.has(u.year)) continue;
          if (!canPickInBucket(u)) continue;
          pushInBucket(u);
        }
      }
      // 3차: 그래도 여유가 있으면 서로 다른 컷(dot <= 0.86)으로 바구니 최대 5장까지 보충
      if (bucketSelected.length < MAX_CUTS_PER_TIMELINE_BUCKET) {
        for (const u of bucketSamples) {
          if (bucketSelected.length >= MAX_CUTS_PER_TIMELINE_BUCKET) break;
          if (!canPickInBucket(u)) continue;
          pushInBucket(u);
        }
      }
      selectedCutSamples.push(...bucketSelected);
    }

    const yearlyBestCuts: YearlyFaceBestCut[] = selectedCutSamples
      .sort((a, b) => b.year - a.year || b.frontalScore - a.frontalScore)
      .map((u) => ({
        year: u.year,
        representativePhoto: getPhotoFaceRefKey(u.photo),
        representativeDate: u.dateStr,
        frontalScore: u.frontalScore,
        opticalSharpness: u.sharpness,
        avatarUrl: u.avatarDataUrl,
        cropUrl: u.avatarDataUrl,
        boundingBox: u.boundingBox,
        conditionTag: u.styleSlot,
        conditionShortKo: u.styleShortKo,
        embedding128: Array.from(u.embedding).map((v) => +v.toFixed(5)),
      }));

    const timelineBucket: PersonTimelineBucketInfo = {
      anchorCreationYear: anchorYear,
      bucketSpanYears: spanYears,
      ageCategoryLabel: spanYears === 5 ? '미성년 5년 주기' : '성인 10년 주기',
      primaryBucketRange: `${anchorYear}~${anchorYear - spanYears + 1}`,
      forwardBucketRange: `${anchorYear + 1}~${anchorYear + spanYears}`,
      forwardBucketActive: true,
      filledStyleSlots: Array.from(new Set(yearlyBestCuts.map((yc) => yc.conditionTag || '정면·선명'))),
    };

    // 기존 등록 정보 보존 (등록 인물 다중 대표 벡터 재배정 앵커 우선 + 좌표 일치 승계)
    const wcExt = wc as WorkingCluster & { forcedExistingCluster?: FaceMemberCluster; forcedPrototypes?: number[][] };
    const matchedExisting =
      (wcExt.forcedExistingCluster && !usedClusterIds.has(wcExt.forcedExistingCluster.clusterId)
        ? wcExt.forcedExistingCluster
        : undefined) ||
      existingClusters.find((ec) => {
        if (!ec?.clusterId || usedClusterIds.has(ec.clusterId)) return false;
        if (!ec.representativePhoto || !ec.boundingBox) return false;
        const ecCy = (ec.boundingBox[0] + ec.boundingBox[2]) * 0.5;
        const ecCx = (ec.boundingBox[1] + ec.boundingBox[3]) * 0.5;
        return uniqueSamples.some((u) => {
          if (getPhotoFaceRefKey(u.photo) !== ec.representativePhoto && u.photo.name !== ec.representativePhoto) return false;
          const uCy = (u.boundingBox[0] + u.boundingBox[2]) * 0.5;
          const uCx = (u.boundingBox[1] + u.boundingBox[3]) * 0.5;
          return Math.abs(uCx - ecCx) < 120 && Math.abs(uCy - ecCy) < 120;
        });
      });

    const matchedPhotoFiles = uniqueSamples.map((u) => getPhotoFaceRefKey(u.photo));
    const seedDates = Array.from(new Set(uniqueSamples.map((u) => u.dateStr))).slice(0, 8);
    // 부부·가족이 같은 사진에 함께 찍혀 있어도 100% 서로 다른 고유 clusterId를 갖도록 대표 사진 + 대표 얼굴 좌표 조합 및 중복 방지 보장
    const repPhotoKey = getPhotoFaceRefKey(rep.photo);
    const repPhotoClean = String(repPhotoKey || `face${idx}`)
      .replace(/[^0-9A-Za-z가-힣_-]/g, '')
      .slice(0, 20);
    const repBy = Math.round((rep.boundingBox[0] + rep.boundingBox[2]) / 40);
    const repBx = Math.round((rep.boundingBox[1] + rep.boundingBox[3]) / 40);
    let candidateId = matchedExisting?.clusterId || `ondevice_face_${repPhotoClean}_b${repBy}_${repBx}`;
    if (usedClusterIds.has(candidateId)) {
      candidateId = `ondevice_face_${repPhotoClean}_b${repBy}_${repBx}_p${idx + 1}`;
    }
    usedClusterIds.add(candidateId);
    const clusterId = candidateId;

    return {
      clusterId,
      personKey: matchedExisting?.personKey || `person_${idx + 1}`,
      registeredName: matchedExisting?.registeredName || '',
      relationshipTag: matchedExisting?.relationshipTag || '',
      suggestedChip: idx === 0 ? '나' : `인물 ${idx + 1}`,
      roleHintKo: idx === 0 ? '가장 많이 등장한 얼굴' : `함께 자주 등장한 얼굴 ${idx + 1}`,
      appearanceLabelKo: `${matchedPhotoFiles.length}장 등장`,
      isPasserbyCandidate: matchedPhotoFiles.length === 1 && idx >= 4,
      excludedAsPasserby: Boolean(matchedExisting?.excludedAsPasserby),
      representativePhoto: repPhotoKey,
      representativeYear: rep.year,
      representativeDate: rep.dateStr,
      frontalScore: rep.frontalScore,
      opticalSharpness: rep.sharpness,
      avatarUrl: rep.avatarDataUrl,
      cropUrl: rep.avatarDataUrl,
      boundingBox: rep.boundingBox,
      yearlyBestCuts,
      timelineBucket,
      detectedSampleCount: wc.members.length,
      matchedPhotoCount: matchedPhotoFiles.length,
      matchedPhotoFiles,
      matchedVideoSegmentCount: 0,
      matchedVideoSegments: [],
      seedDates,
      // Supabase ghost_passports.face_vector_128d 무료 계정 동기화 및 타 기기(PC↔모바일) 자동 매칭을 위해 128차원 전체 벡터 보존
      seedVecPreview: Array.from(wc.centroid).map((v) => +v.toFixed(5)),
      // [특허 핵심] 다각도·다조건·다시점 베스트 컷 각각의 128차원 다중 대표 벡터(Multi-Prototype) 원형 보존
      prototypeVectors: appendUniquePrototypes(
        wcExt.forcedPrototypes || matchedExisting?.prototypeVectors,
        yearlyBestCuts.map((yc) => yc.embedding128),
        20
      ),
    };
  });

  return { clusters, latestCorpusYear };
}

/**
 * 실사진 배열에서 온디바이스 YuNet(232KB) Web Worker로 얼굴을 추출·클러스터링합니다.
 */
export async function runOnDeviceFacePassportScan(
  photos: PhotoItem[],
  existingClusters: FaceMemberCluster[] = [],
  forceRescan = false,
  onInterimClusters?: (clusters: FaceMemberCluster[], latestCorpusYear: number) => void
): Promise<{ clusters: FaceMemberCluster[]; latestCorpusYear: number }> {
  if (typeof window === 'undefined' || typeof Worker === 'undefined' || photos.length === 0) {
    return { clusters: existingClusters, latestCorpusYear: new Date().getFullYear() };
  }

  const fp = buildPhotosFingerprint(photos);
  if (!forceRescan && fp && fp === lastScannedFingerprint && existingClusters.length > 0) {
    return { clusters: existingClusters, latestCorpusYear: new Date().getFullYear() };
  }

  const cached = loadCachedOnDeviceFaceClusters();
  const hasQualifiedCache = cached.clusters.some((c) => !c.excludedAsPasserby && (c.matchedPhotoCount || 0) >= 3);
  if (!forceRescan && hasQualifiedCache && cached.fingerprint === fp) {
    lastScannedFingerprint = fp;
    return { clusters: cached.clusters, latestCorpusYear: cached.latestCorpusYear };
  }

  if (activeScanPromise) {
    const res = await activeScanPromise;
    return { clusters: res, latestCorpusYear: new Date().getFullYear() };
  }

  // 비격리 + 비스크린샷 + 비영수증 + 비흐림 + 비시스템임시/AI작업 실사진 우선 선별
  const realUserPhotos = photos.filter(
    (p) =>
      p &&
      !p.quarantined &&
      p.thumbUrl &&
      p.trashCategory !== 'memo' &&
      p.trashCategory !== 'receipt' &&
      p.trashCategory !== 'document' &&
      p.trashCategory !== 'blurry' &&
      p.trashCategory !== 'screenshot' &&
      !p.isVaultDocument &&
      !NON_PORTRAIT_WORK_OR_TEMP_PATH_RX.test(p.fullPath || '') &&
      !NON_PORTRAIT_WORK_OR_TEMP_PATH_RX.test(p.name || '') &&
      !AI_OR_STOCK_IMAGE_NAME_RX.test(p.name || '') &&
      !SCREENSHOT_NAME_RX.test(p.name || '')
  );
  const basePool =
    realUserPhotos.length > 0
      ? realUserPhotos
      : photos.filter(
          (p) =>
            p &&
            !p.quarantined &&
            p.thumbUrl &&
            p.trashCategory !== 'memo' &&
            p.trashCategory !== 'receipt' &&
            p.trashCategory !== 'document' &&
            p.trashCategory !== 'blurry' &&
            !p.isVaultDocument &&
            !AI_OR_STOCK_IMAGE_NAME_RX.test(p.name || '')
        );
  // [안전장치 3 — 로컬 사진 1순위 / cloudOnly 썸네일 2순위(후순위) 정렬]
  const prioritizedBasePool = [
    ...basePool.filter((p) => !p.cloudOnly),
    ...basePool.filter((p) => p.cloudOnly),
  ];
  const isMobileRuntime =
    typeof window !== 'undefined' &&
    (/android|iphone|ipad|ipod/i.test(navigator.userAgent || '') || Boolean((window as unknown as { Capacitor?: unknown }).Capacitor));
  // [멀린님 확정 대원칙]: PC 데스크톱은 인위적 상한 없이 수만 장이라도 전수 스캔(IndexedDB 벡터 캐시 히트 시 0ms 스킵)
  const candidates = isMobileRuntime
    ? selectStratifiedFaceScanCandidates(prioritizedBasePool, MAX_SCAN_PHOTOS_MOBILE)
    : prioritizedBasePool;

  if (candidates.length === 0) {
    return { clusters: existingClusters, latestCorpusYear: new Date().getFullYear() };
  }

  if (isFacePassportPageUnloading) {
    return { clusters: existingClusters, latestCorpusYear: new Date().getFullYear() };
  }

  let latestYearOut = new Date().getFullYear();

  activeScanPromise = (async () => {
    const worker = new Worker(new URL('./facePassportWorker.ts', import.meta.url), {
      type: 'module',
    });
    activeFacePassportWorker = worker;
    let reqSeq = 1;
    const pending = new Map<
      number,
      { resolve: (payload: { faces?: WorkerDetectedFace[]; embeddingBuffer?: ArrayBuffer; ok: boolean }) => void; timer: number }
    >();

    worker.onmessage = (
      ev: MessageEvent<{ id: number; ok: boolean; faces?: WorkerDetectedFace[]; embeddingBuffer?: ArrayBuffer; error?: string }>
    ) => {
      const msg = ev.data;
      if (!msg || typeof msg.id !== 'number') return;
      if (!msg.ok && msg.error) {
        console.warn('[GhostiFacePassport] worker error:', msg.error);
      }
      const entry = pending.get(msg.id);
      if (!entry) return;
      window.clearTimeout(entry.timer);
      pending.delete(msg.id);
      entry.resolve(msg);
    };

    const detectInWorker = (
      bgr: Float32Array,
      origW: number,
      origH: number,
      scale: number,
      scoreThreshold = 0.82
    ): Promise<WorkerDetectedFace[]> =>
      new Promise((resolve) => {
        const id = reqSeq++;
        const timer = window.setTimeout(() => {
          pending.delete(id);
          resolve([]);
        }, 12000);
        pending.set(id, {
          resolve: (res) => resolve(Array.isArray(res.faces) ? res.faces : []),
          timer,
        });
        worker.postMessage(
          { id, type: 'detect', bgrBuffer: bgr.buffer, origW, origH, scale, scoreThreshold },
          [bgr.buffer]
        );
      });

    const embedInWorker = (faceBgr112: Float32Array): Promise<Float32Array | null> =>
      new Promise((resolve) => {
        const id = reqSeq++;
        const timer = window.setTimeout(() => {
          pending.delete(id);
          resolve(null);
        }, 12000);
        pending.set(id, {
          resolve: (res) =>
            resolve(res.ok && res.embeddingBuffer ? new Float32Array(res.embeddingBuffer) : null),
          timer,
        });
        worker.postMessage({ id, type: 'embed', faceBgrBuffer: faceBgr112.buffer }, [faceBgr112.buffer]);
      });

    const inputCanvas = document.createElement('canvas');
    const inputCtx = inputCanvas.getContext('2d', { willReadFrequently: true });
    const rotCanvas = document.createElement('canvas');
    const rotCtx = rotCanvas.getContext('2d');
    const cropCanvas = document.createElement('canvas');
    const cropCtx = cropCanvas.getContext('2d');
    const featCanvas = document.createElement('canvas');
    const featCtx = featCanvas.getContext('2d', { willReadFrequently: true });

    const extracted: ExtractedFaceSample[] = [];
    try {
      if (!inputCtx || !rotCtx || !cropCtx || !featCtx) return existingClusters;

      for (let i = 0; i < candidates.length; i++) {
        if (isFacePassportPageUnloading) break;
        // 백그라운드 탭에서도 스캔이 중단되지 않고 저부하로 끝까지 완주되도록 짧은 슬립만 부여
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          await new Promise<void>((r) => window.setTimeout(r, 40));
        }

        const photo = candidates[i];
        const img = await loadImageForFaceScan(photo.thumbUrl);
        if (!img) continue;

        const iw = img.naturalWidth;
        const ih = img.naturalHeight;
        // 세로로 극단적으로 긴 스마트폰 화면 캡처(9:19 비율 등) 배제
        if (Math.min(iw, ih) / Math.max(1, Math.max(iw, ih)) < 0.52) {
          continue;
        }

        const { activeSource, faces, rotationDeg } = await detectFacesWithAutoUpright(
          img,
          inputCanvas,
          inputCtx,
          rotCanvas,
          rotCtx,
          detectInWorker,
          { baseThreshold: 0.80, acceptRotThreshold: 0.81 }
        );

        if (faces.length === 0) continue;
        recordPhotoAutoRotation(photo, rotationDeg);

        const { year, dateStr } = parsePhotoYearAndDate(photo);
        const baseKey = isMobileOrRemotePhotoAsset(photo)
          ? String(photo.id || photo.name).toLowerCase()
          : normalizePhotoBaseKey(photo.name);
        for (const f of faces) {
          const {
            avatarDataUrl,
            faceBgr112,
            sharpness,
            facePxW,
            hasSunglasses,
            styleSlot,
            styleShortKo,
            isRealHumanFace,
          } = prepareFaceCropAndBgr112(
            activeSource,
            f,
            cropCanvas,
            cropCtx,
            featCanvas,
            featCtx
          );
          if (!isRealHumanFace) continue;
          // [안전장치 2 — 클라우드 256px급 셸 썸네일 얼굴 인식 최소 크기·품질 컷오프 (오매칭 원천 방지)]:
          // 단체사진·원거리 사진의 뭉개진 작은 얼굴이 타인으로 오매칭되지 않도록
          // 선명한 독사진·중거리(최소 56px 이상, 프레임 대비 16% 이상, 신뢰도 0.88 이상)만 얼굴 인식키에 등록합니다.
          if (photo.cloudOnly) {
            const faceRatioW = Math.max(0, f.x2 - f.x1);
            const faceRatioH = Math.max(0, f.y2 - f.y1);
            const srcH =
              activeSource instanceof HTMLImageElement
                ? activeSource.naturalHeight
                : activeSource.height;
            const facePxH = Math.round(faceRatioH * Math.max(1, srcH));
            const minFacePx = Math.min(facePxW, facePxH);
            if (minFacePx < 56 || Math.max(faceRatioW, faceRatioH) < 0.16 || f.score < 0.88) {
              continue;
            }
          }
          const embedding = await embedInWorker(faceBgr112);
          if (!embedding) continue;
          extracted.push({
            photo,
            baseKey,
            year,
            dateStr,
            score: f.score,
            frontalScore: f.frontalScore,
            facePxW,
            sharpness,
            hasSunglasses,
            styleSlot,
            styleShortKo,
            boundingBox: [
              Math.round(f.y1 * 1000),
              Math.round(f.x1 * 1000),
              Math.round(f.y2 * 1000),
              Math.round(f.x2 * 1000),
            ],
            avatarDataUrl,
            embedding,
          });
        }

        // UI 반응성을 위해 매 4장마다 1프레임 양보
        if (i % 4 === 3) {
          await new Promise<void>((r) => window.setTimeout(r, 8));
        }

        // 중간 스트리밍 반영: 초기 20~40장 부분 결과로 여권 패널이 성급히 열려 가족 일부만 노출되는 레이스를 막기 위해
        // 충분한 다년도 표본(180장 이상)이 누적되었을 때만 1회 선반영
        if (onInterimClusters && i === 179 && candidates.length > 200 && extracted.length >= 6) {
          const interim = clusterExtractedFaces(extracted, existingClusters);
          if (interim.clusters.some((c) => (c.matchedPhotoCount || 0) >= 3)) {
            onInterimClusters(interim.clusters, interim.latestCorpusYear);
          }
        }
      }

      if (extracted.length === 0) {
        return existingClusters;
      }

      const { clusters, latestCorpusYear } = clusterExtractedFaces(extracted, existingClusters);
      latestYearOut = latestCorpusYear;
      lastScannedFingerprint = fp;
      saveCachedOnDeviceFaceClusters(clusters, latestCorpusYear, fp);
      return clusters;
    } finally {
      try {
        worker.postMessage({ id: reqSeq++, type: 'dispose' });
      } catch {
        /* ignore */
      }
      window.setTimeout(() => {
        try {
          worker.terminate();
        } catch {
          /* ignore */
        }
      }, 150);
    }
  })().finally(() => {
    activeScanPromise = null;
  });

  const clusters = await activeScanPromise;
  return { clusters, latestCorpusYear: latestYearOut };
}

export type SinglePassportFaceExtractResult =
  | {
      ok: true;
      fileName: string;
      avatarDataUrl: string;
      previewDataUrl: string;
      embedding128: number[];
      boundingBox: [number, number, number, number];
      sharpness: number;
      frontalScore: number;
      styleSlot: PassportStyleSlotTag;
      styleShortKo: string;
      year: number;
      dateStr: string;
    }
  | {
      ok: false;
      reason: 'NOT_IMAGE' | 'NO_FACE' | 'MULTIPLE_FACES' | 'WORKER_UNAVAILABLE';
      faceCount?: number;
    };

/**
 * 유저가 직접 선택한 사진 1장(File)에서 온디바이스 YuNet + SFace(128D)로 본인 얼굴 아바타와 특징 벡터를 즉시 추출합니다.
 * - 원본 파일은 외부 서버로 절대 전송되지 않으며 브라우저 메모리 안에서만 처리 후 즉시 해제됩니다.
 */
export async function extractSingleFaceFromFileForPassport(
  file: File
): Promise<SinglePassportFaceExtractResult> {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return { ok: false, reason: 'WORKER_UNAVAILABLE' };
  }
  if (!file || (file.type && !file.type.startsWith('image/') && !/\.(jpe?g|png|webp|bmp|gif|heic|heif)$/i.test(file.name))) {
    return { ok: false, reason: 'NOT_IMAGE' };
  }

  const blobUrl = URL.createObjectURL(file);
  const worker = new Worker(new URL('./facePassportWorker.ts', import.meta.url), {
    type: 'module',
  });
  let reqSeq = 1;
  const pending = new Map<
    number,
    {
      resolve: (payload: { faces?: WorkerDetectedFace[]; embeddingBuffer?: ArrayBuffer; ok: boolean }) => void;
      timer: number;
    }
  >();

  worker.onmessage = (
    ev: MessageEvent<{ id: number; ok: boolean; faces?: WorkerDetectedFace[]; embeddingBuffer?: ArrayBuffer }>
  ) => {
    const msg = ev.data;
    if (!msg || typeof msg.id !== 'number') return;
    const entry = pending.get(msg.id);
    if (!entry) return;
    window.clearTimeout(entry.timer);
    pending.delete(msg.id);
    entry.resolve(msg);
  };

  worker.onerror = () => {
    for (const [id, entry] of pending.entries()) {
      window.clearTimeout(entry.timer);
      pending.delete(id);
      entry.resolve({ ok: false, faces: [] });
    }
  };

  let workerFailed = false;
  const detectInWorker = (
    bgr: Float32Array,
    origW: number,
    origH: number,
    scale: number,
    scoreThreshold = 0.75
  ): Promise<WorkerDetectedFace[]> =>
    new Promise((resolve) => {
      if (workerFailed) {
        resolve([]);
        return;
      }
      const id = reqSeq++;
      const timer = window.setTimeout(() => {
        pending.delete(id);
        workerFailed = true;
        resolve([]);
      }, 30000);
      pending.set(id, {
        resolve: (res) => {
          if (!res.ok) workerFailed = true;
          resolve(Array.isArray(res.faces) ? res.faces : []);
        },
        timer,
      });
      worker.postMessage(
        { id, type: 'detect', bgrBuffer: bgr.buffer, origW, origH, scale, scoreThreshold },
        [bgr.buffer]
      );
    });

  const embedInWorker = (faceBgr112: Float32Array): Promise<Float32Array | null> =>
    new Promise((resolve) => {
      if (workerFailed) {
        resolve(null);
        return;
      }
      const id = reqSeq++;
      const timer = window.setTimeout(() => {
        pending.delete(id);
        workerFailed = true;
        resolve(null);
      }, 30000);
      pending.set(id, {
        resolve: (res) =>
          resolve(res.ok && res.embeddingBuffer ? new Float32Array(res.embeddingBuffer) : null),
        timer,
      });
      worker.postMessage({ id, type: 'embed', faceBgrBuffer: faceBgr112.buffer }, [faceBgr112.buffer]);
    });

  try {
    const img = await loadImageForFaceScan(blobUrl);
    if (!img) {
      return { ok: false, reason: 'NOT_IMAGE' };
    }

    const inputCanvas = document.createElement('canvas');
    const inputCtx = inputCanvas.getContext('2d', { willReadFrequently: true });
    const rotCanvas = document.createElement('canvas');
    const rotCtx = rotCanvas.getContext('2d');
    const cropCanvas = document.createElement('canvas');
    const cropCtx = cropCanvas.getContext('2d');
    const featCanvas = document.createElement('canvas');
    const featCtx = featCanvas.getContext('2d', { willReadFrequently: true });
    if (!inputCtx || !rotCtx || !cropCtx || !featCtx) {
      return { ok: false, reason: 'WORKER_UNAVAILABLE' };
    }

    const { activeSource, faces } = await detectFacesWithAutoUpright(
      img,
      inputCanvas,
      inputCtx,
      rotCanvas,
      rotCtx,
      detectInWorker,
      { baseThreshold: 0.75, acceptRotThreshold: 0.78 }
    );

    if (faces.length === 0) {
      return { ok: false, reason: 'NO_FACE' };
    }

    // 얼굴 인식키 수동 등록 원칙: 오인식·타인 혼입을 원천 차단하기 위해 반드시 1명만 단독으로 나온 독사진만 허용!
    const rankedFaces = faces.slice().sort((a, b) => {
      const areaA = Math.max(1e-5, (a.y2 - a.y1) * (a.x2 - a.x1));
      const areaB = Math.max(1e-5, (b.y2 - b.y1) * (b.x2 - b.x1));
      return areaB * b.frontalScore - areaA * a.frontalScore;
    });

    const validHumanCandidates: Array<{
      face: WorkerDetectedFace;
      cropped: ReturnType<typeof prepareFaceCropAndBgr112>;
    }> = [];

    for (const f of rankedFaces) {
      const cropped = prepareFaceCropAndBgr112(
        activeSource,
        f,
        cropCanvas,
        cropCtx,
        featCanvas,
        featCtx
      );
      // 유저가 직접 고른 사진(흑백 증명사진·스튜디오 조명 포함)은 고신뢰 YuNet 검출(>= 0.85) 시 허용
      if (!cropped.isRealHumanFace && f.score < 0.85) continue;
      validHumanCandidates.push({ face: f, cropped });
    }

    if (validHumanCandidates.length === 0) {
      return { ok: false, reason: 'NO_FACE' };
    }

    if (validHumanCandidates.length >= 2) {
      return { ok: false, reason: 'MULTIPLE_FACES', faceCount: validHumanCandidates.length };
    }

    const { face: f, cropped } = validHumanCandidates[0];
    const emb = await embedInWorker(cropped.faceBgr112);
    if (!emb || emb.length < 64) {
      return { ok: false, reason: 'NO_FACE' };
    }

    const lastModDate = file.lastModified ? new Date(file.lastModified) : new Date();
    const fallbackDateStr = `${lastModDate.getFullYear()}-${String(lastModDate.getMonth() + 1).padStart(2, '0')}-${String(lastModDate.getDate()).padStart(2, '0')}`;
    const pseudoPhoto = {
      name: file.name || 'manual_passport.jpg',
      date: fallbackDateStr,
    } as PhotoItem;
    const { year, dateStr } = parsePhotoYearAndDate(pseudoPhoto);

    let previewDataUrl = cropped.avatarDataUrl;
    try {
      const { ow: srcW, oh: srcH } = getSourceSize(activeSource);
      const maxPrev = 840;
      const prevScale = Math.min(1, maxPrev / Math.max(1, Math.max(srcW, srcH)));
      const pw = Math.max(1, Math.round(srcW * prevScale));
      const ph = Math.max(1, Math.round(srcH * prevScale));
      const prevCanvas = document.createElement('canvas');
      prevCanvas.width = pw;
      prevCanvas.height = ph;
      const prevCtx = prevCanvas.getContext('2d');
      if (prevCtx) {
        prevCtx.drawImage(activeSource, 0, 0, pw, ph);
        previewDataUrl = prevCanvas.toDataURL('image/jpeg', 0.84);
      }
    } catch {
      /* fallback to avatarDataUrl */
    }

    return {
      ok: true,
      fileName: file.name || 'manual_passport.jpg',
      avatarDataUrl: cropped.avatarDataUrl,
      previewDataUrl,
      embedding128: Array.from(emb).map((v) => +v.toFixed(5)),
      boundingBox: [
        Math.round(f.y1 * 1000),
        Math.round(f.x1 * 1000),
        Math.round(f.y2 * 1000),
        Math.round(f.x2 * 1000),
      ],
      sharpness: cropped.sharpness,
      frontalScore: f.frontalScore,
      styleSlot: cropped.styleSlot,
      styleShortKo: cropped.styleShortKo,
      year,
      dateStr,
    };
  } catch {
    return { ok: false, reason: 'NOT_IMAGE' };
  } finally {
    URL.revokeObjectURL(blobUrl);
    try {
      worker.postMessage({ id: reqSeq++, type: 'dispose' });
    } catch {
      /* ignore */
    }
    window.setTimeout(() => {
      try {
        worker.terminate();
      } catch {
        /* ignore */
      }
    }, 100);
  }
}
