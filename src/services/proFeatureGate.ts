import { useSaySeeStore } from '../store/useSaySeeStore';
import { getZCoreUrl, zCoreBridge } from './zCoreBridge';

export type ProFeatureActionType =
  | 'feat_6_screen_ocr'
  | 'feat_ghost_labeler'
  | 'feat_video_cleanup_exec'
  | 'feat_doc_cleanup_exec';

export type EffectiveProSource = 'paid_pro' | 'offline_license' | 'vip_beta' | 'free';

export interface EffectiveProAccessStatus {
  isPro: boolean;
  source: EffectiveProSource;
  badge: string;
  detail: string;
}

export interface OfflineEd25519LicenseState {
  active: boolean;
  inGrace?: boolean;
  licenseId?: string;
  holder?: string;
  expiresAt?: string;
  graceUntil?: string;
  verifiedAt?: number;
}

/**
 * [2026-12-05 멀린님 확정 SSOT v5.3]
 * - 개발 중(2026-12-13 이전): 기본 Pro 잠금 유지
 * - VIP 베타 기간(2026-12-14 00:00 ~ 2026-12-31 23:59 KST): 링크 진입 유저 전원 자동 Pro 개방 (별도 계정 플래그 불필요)
 */
export const VIP_BETA_OPEN_START_MS = Date.parse('2026-12-14T00:00:00+09:00');
export const VIP_BETA_OPEN_END_MS = Date.parse('2026-12-31T23:59:59+09:00');

const OFFLINE_LICENSE_CACHE_KEY = 'ghosti_offline_ed25519_license_v1';

export function isWithinVipBetaOpenWindow(nowMs: number = Date.now()): boolean {
  return nowMs >= VIP_BETA_OPEN_START_MS && nowMs <= VIP_BETA_OPEN_END_MS;
}

export function getCachedOfflineEd25519License(): OfflineEd25519LicenseState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(OFFLINE_LICENSE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineEd25519LicenseState;
    if (!parsed || !parsed.active) return null;
    // 만료일 + 7일 유예 기간이 지나지 않았는지 로컬 재검증
    const limitIso = parsed.graceUntil || parsed.expiresAt;
    if (limitIso) {
      const limitMs = Date.parse(limitIso);
      if (Number.isFinite(limitMs) && Date.now() > limitMs) {
        return null;
      }
    }
    return parsed;
  } catch {
    return null;
  }
}

export function setCachedOfflineEd25519License(state: OfflineEd25519LicenseState | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!state || !state.active) {
      window.localStorage.removeItem(OFFLINE_LICENSE_CACHE_KEY);
    } else {
      window.localStorage.setItem(
        OFFLINE_LICENSE_CACHE_KEY,
        JSON.stringify({ ...state, verifiedAt: Date.now() })
      );
    }
    window.dispatchEvent(new CustomEvent('ghosti_pro_entitlement_updated'));
  } catch {
    /* ignore */
  }
}

/**
 * [1귀신 구독·권한 단일 SSOT]
 * 1) 유료 Pro 구독 (`deviceEntitlement.isPaidUnlimited`)
 * 2) 오프라인·폐쇄망 업무 PC용 `Ed25519` 로컬 인증키 (`getCachedOfflineEd25519License`)
 * 3) `2026-12-14 ~ 12-31` VIP 베타 기간 진입 유저 전원 자동 Pro 개방
 * 4) 그 외 평생 무료 (기본 Pro 잠금 유지)
 */
export function getEffectiveProAccessStatus(nowMs: number = Date.now()): EffectiveProAccessStatus {
  try {
    const ent = useSaySeeStore.getState().deviceEntitlement;
    if (ent?.isPaidUnlimited) {
      return {
        isPro: true,
        source: 'paid_pro',
        badge: '👑 귀신 Pro',
        detail: '귀신 Pro 구독이 활성화되어 있습니다.',
      };
    }
  } catch {
    /* ignore */
  }

  const offlineLic = getCachedOfflineEd25519License();
  if (offlineLic?.active) {
    return {
      isPro: true,
      source: 'offline_license',
      badge: offlineLic.inGrace ? '🔑 오프라인 Pro (유예)' : '🔑 오프라인 Pro',
      detail: offlineLic.holder
        ? `오프라인 Ed25519 Pro 인증키 활성 (${offlineLic.holder})`
        : '오프라인 Ed25519 Pro 인증키가 활성화되어 있습니다.',
    };
  }

  if (isWithinVipBetaOpenWindow(nowMs)) {
    return {
      isPro: true,
      source: 'vip_beta',
      badge: '🎁 VIP 베타 Pro',
      detail: 'VIP 베타 기간(12/14~12/31) 동안 귀신 Pro 전 기능이 자동 개방됩니다.',
    };
  }

  return {
    isPro: false,
    source: 'free',
    badge: '평생 무료',
    detail: '기본 귀신비서·귀신검색·사진 공유는 평생 무료, Pro 고급 기능은 귀신 Pro 구독 시 이용할 수 있습니다.',
  };
}

export interface ProFeatureUsageStats {
  ocrCount: number;
  labelerCount: number;
}

export interface ExpiredScorecardItem {
  key: ProFeatureActionType;
  icon: string;
  label: string;
  count: number;
  savedMinutes: number;
  savedTimeText: string;
}

export interface ExpiredLossAversionSummary {
  hasScorecard: boolean;
  items: ExpiredScorecardItem[];
  totalCount: number;
  totalSavedMinutes: number;
  totalSavedTimeText: string;
  headline: string;
  detailLine: string;
}

const PRO_FEATURE_USAGE_KEY = 'ghosti_pro_feature_usage_v1';
const PRO_FEATURE_ACCOUNT_USAGE_PREFIX = 'ghosti_pro_feature_usage_v2::';

let osTelemetryBaseline: { ocr: number; labeler: number } | null = null;
let osTelemetryBaselineAccount = '';
let lastAppliedOsDelta = { ocr: 0, labeler: 0 };

function getActiveUsageAccountKey(): string {
  try {
    const email = (useSaySeeStore.getState().merlinAuth?.email || '').trim().toLowerCase();
    return email && email !== 'guest' ? email : 'local_user';
  } catch {
    return 'local_user';
  }
}

function readRawUsageStatsByKey(storageKey: string): ProFeatureUsageStats {
  if (typeof window === 'undefined') return { ocrCount: 0, labelerCount: 0 };
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { ocrCount: 0, labelerCount: 0 };
    const parsed = JSON.parse(raw) as Partial<ProFeatureUsageStats>;
    return {
      ocrCount: Math.max(0, Number(parsed?.ocrCount || 0) || 0),
      labelerCount: Math.max(0, Number(parsed?.labelerCount || 0) || 0),
    };
  } catch {
    return { ocrCount: 0, labelerCount: 0 };
  }
}

function writeRawUsageStatsByKey(storageKey: string, next: ProFeatureUsageStats): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

export function formatSavedDurationKo(savedMinutes: number): string {
  const safeMins = Math.max(1, Math.round(savedMinutes));
  const hours = Math.floor(safeMins / 60);
  const mins = safeMins % 60;
  if (hours > 0) {
    return mins > 0 ? `약 ${hours}시간 ${mins}분` : `약 ${hours}시간`;
  }
  return `약 ${mins}분`;
}

export function getProFeatureUsageStats(): ProFeatureUsageStats {
  const acct = getActiveUsageAccountKey();
  if (acct !== 'local_user') {
    const perAcct = readRawUsageStatsByKey(`${PRO_FEATURE_ACCOUNT_USAGE_PREFIX}${acct}`);
    if (perAcct.ocrCount > 0 || perAcct.labelerCount > 0) {
      return perAcct;
    }
  }
  return readRawUsageStatsByKey(PRO_FEATURE_USAGE_KEY);
}

export function recordProFeatureUsage(actionType: ProFeatureActionType): ProFeatureUsageStats {
  const acct = getActiveUsageAccountKey();
  const baseCur = readRawUsageStatsByKey(PRO_FEATURE_USAGE_KEY);
  const nextGlobal: ProFeatureUsageStats = {
    ocrCount: baseCur.ocrCount + (actionType === 'feat_6_screen_ocr' ? 1 : 0),
    labelerCount: baseCur.labelerCount + (actionType === 'feat_ghost_labeler' ? 1 : 0),
  };
  writeRawUsageStatsByKey(PRO_FEATURE_USAGE_KEY, nextGlobal);

  let effective = nextGlobal;
  if (acct !== 'local_user') {
    const acctKey = `${PRO_FEATURE_ACCOUNT_USAGE_PREFIX}${acct}`;
    const acctCur = readRawUsageStatsByKey(acctKey);
    const nextAcct: ProFeatureUsageStats = {
      ocrCount: acctCur.ocrCount + (actionType === 'feat_6_screen_ocr' ? 1 : 0),
      labelerCount: acctCur.labelerCount + (actionType === 'feat_ghost_labeler' ? 1 : 0),
    };
    writeRawUsageStatsByKey(acctKey, nextAcct);
    effective = nextAcct;
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ghosti_pro_usage_updated'));
  }
  return effective;
}

/**
 * OS 네이티브 Ctrl+0 창(`[🏷️ 이 파일 귀신라벨링]` 등)에서 이번 세션 동안 실행된 횟수 증분만 안전 동기화합니다.
 * (과거 누적 전체 카운트를 통째로 합산하지 않아 이번 테스트에서 안 써 본 기능은 정확히 0회로 숨김 유지)
 */
export async function syncProFeatureUsageWithZCore(): Promise<void> {
  if (!zCoreBridge.isConnected || typeof window === 'undefined') return;
  try {
    const res = await fetch(getZCoreUrl('/api/superpower/telemetry'), {
      signal: AbortSignal.timeout(700),
    });
    if (!res.ok) return;
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      total?: Record<string, number>;
    } | null;
    if (!data?.ok || !data.total) return;
    const tot = data.total;
    const curOcr =
      Math.max(0, Number(tot.feat_6_screen_ocr || 0)) +
      Math.max(0, Number(tot.ui3_photo_ocr || 0)) +
      Math.max(0, Number(tot.screen_ocr || 0));
    const curLabeler =
      Math.max(0, Number(tot.feat_ghost_labeler || 0)) +
      Math.max(0, Number(tot.ghost_labeler || 0)) +
      Math.max(0, Number(tot.labeler || 0));

    const acct = getActiveUsageAccountKey();
    if (!osTelemetryBaseline || osTelemetryBaselineAccount !== acct) {
      osTelemetryBaseline = { ocr: curOcr, labeler: curLabeler };
      osTelemetryBaselineAccount = acct;
      lastAppliedOsDelta = { ocr: 0, labeler: 0 };
      return;
    }

    const deltaOcr = Math.max(0, curOcr - osTelemetryBaseline.ocr);
    const deltaLabeler = Math.max(0, curLabeler - osTelemetryBaseline.labeler);
    const addOcr = Math.max(0, deltaOcr - lastAppliedOsDelta.ocr);
    const addLabeler = Math.max(0, deltaLabeler - lastAppliedOsDelta.labeler);
    if (addOcr > 0 || addLabeler > 0) {
      lastAppliedOsDelta = { ocr: deltaOcr, labeler: deltaLabeler };
      for (let i = 0; i < addOcr; i += 1) recordProFeatureUsage('feat_6_screen_ocr');
      for (let i = 0; i < addLabeler; i += 1) recordProFeatureUsage('feat_ghost_labeler');
    }
  } catch {
    /* ignore */
  }
}

export function primeOsProFeatureUsageBaseline(): void {
  void syncProFeatureUsageWithZCore();
}

export function buildExpiredLossAversionSummary(
  targetAction: ProFeatureActionType
): ExpiredLossAversionSummary {
  const { ocrCount, labelerCount } = getProFeatureUsageStats();
  const items: ExpiredScorecardItem[] = [];
  const usedParts: string[] = [];

  if (ocrCount > 0) {
    const ocrSaved = ocrCount * 2; // 사진·표 OCR 1회당 수작업 타이핑 약 2분 절약
    items.push({
      key: 'feat_6_screen_ocr',
      icon: '📝',
      label: '사진·표 글자 뽑기 (OCR)',
      count: ocrCount,
      savedMinutes: ocrSaved,
      savedTimeText: formatSavedDurationKo(ocrSaved),
    });
    usedParts.push(`📝 사진·표 OCR ${ocrCount}회`);
  }
  if (labelerCount > 0) {
    const labelerSaved = labelerCount * 3; // 귀신 라벨링 1회당 내용 확인·이름 변경 약 3분 절약
    items.push({
      key: 'feat_ghost_labeler',
      icon: '🏷️',
      label: '귀신 라벨링 (파일명 정리)',
      count: labelerCount,
      savedMinutes: labelerSaved,
      savedTimeText: formatSavedDurationKo(labelerSaved),
    });
    usedParts.push(`🏷️ 귀신 라벨링 ${labelerCount}회`);
  }

  const isStoreAppMode = (() => {
    try {
      return Boolean(useSaySeeStore.getState().isStoreAppMode);
    } catch {
      return false;
    }
  })();

  const totalCount = ocrCount + labelerCount;
  if (items.length === 0 || totalCount <= 0) {
    const featureLabel =
      targetAction === 'feat_6_screen_ocr'
        ? '사진·표 OCR 복사·주입'
        : targetAction === 'feat_video_cleanup_exec'
        ? '대용량·불량 동영상 일괄 정리'
        : targetAction === 'feat_doc_cleanup_exec'
        ? '중복·구버전·깨진 문서 일괄 정리'
        : '귀신 라벨링';
    return {
      hasScorecard: false,
      items: [],
      totalCount: 0,
      totalSavedMinutes: 0,
      totalSavedTimeText: '',
      headline: isStoreAppMode
        ? '이 기능은 계정 권한 활성화 후 이용할 수 있습니다.'
        : `${featureLabel}은 귀신 Pro(월 4,900원 / 연 49,000원) 구독 시 이용할 수 있습니다.`,
      detailLine: '기본 사진·동영상·문서 내용 검색과 귀신비서 사진 4대 정리는 평생 무료로 이용하실 수 있습니다.',
    };
  }

  const totalSavedMinutes = items.reduce((acc, it) => acc + it.savedMinutes, 0);
  const totalSavedTimeText = formatSavedDurationKo(totalSavedMinutes);

  return {
    hasScorecard: true,
    items,
    totalCount,
    totalSavedMinutes,
    totalSavedTimeText,
    headline: isStoreAppMode
      ? '이 기능은 계정 권한 활성화 후 이용할 수 있습니다.'
      : `귀신 Pro(월 4,900원 / 연 49,000원)로 사진·표 OCR과 귀신 라벨링을 무제한 이용하세요.`,
    detailLine:
      '기본 검색·미리보기·사진 4대 정리·사진 공유는 평생 무료로 계속 이용하실 수 있습니다.',
  };
}

export interface ProFeatureGateResult {
  allowed: boolean;
  state: 'allowed' | 'need_opt_in' | 'expired';
  message: string;
  trialBadge: string;
}

export function isWorkShareDriveExempt(filePath?: string): boolean {
  const fp = String(filePath || '').trim();
  if (!fp) return false;
  const normFp = fp.replace(/\\/g, '/').toLowerCase();

  // 1) 기본 S: 드라이브 매칭
  if (/^[sS]:/.test(fp) || normFp.includes('/s:/')) return true;

  // 2) S: 점유 충돌로 인한 폴백 드라이브(Y:~P:) 및 실제 업무 공유 타겟 폴더(driveTargetPath) SSOT 매칭
  if (typeof window !== 'undefined') {
    try {
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key && key.startsWith('ghosti_work_sdrive_mount_meta_v1::')) {
          const raw = localStorage.getItem(key);
          if (raw) {
            const meta = JSON.parse(raw) as {
              mounted?: boolean;
              driveLetter?: string;
              targetDir?: string;
            };
            if (meta?.mounted) {
              const cleanLetter = String(meta.driveLetter || '')
                .replace(/[:\\/]+$/g, '')
                .trim()
                .toLowerCase();
              if (
                cleanLetter.length === 1 &&
                (normFp === `${cleanLetter}:` || normFp.startsWith(`${cleanLetter}:/`))
              ) {
                return true;
              }
              const cleanTargetDir = String(meta.targetDir || '')
                .replace(/\\/g, '/')
                .replace(/\/+$/, '')
                .trim()
                .toLowerCase();
              if (
                cleanTargetDir &&
                (normFp === cleanTargetDir || normFp.startsWith(`${cleanTargetDir}/`))
              ) {
                return true;
              }
            }
          }
        }
      }
    } catch {
      /* ignore */
    }
  }

  // 3) 기본 업무공유폴더 경로 포함 시 예외 인정
  if (normFp.includes('업무공유폴더_s') || normFp.includes('merlin/업무공유폴더')) return true;

  return false;
}

export function isNotStartedTrialResponse(gj: Record<string, unknown> | null): boolean {
  if (!gj || gj.allowed !== false) return false;
  if (Boolean(gj.trialOptInRequired)) return true;
  const codeCandidates = [
    gj.reason,
    gj.status,
    gj.feature_status,
    gj.error,
    gj.message,
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  return codeCandidates.some(
    (c) =>
      c === 'NOT_STARTED' ||
      c === 'UNOPENED' ||
      c === 'TRIAL_NOT_STARTED' ||
      c === 'TRIAL_OPT_IN_REQUIRED' ||
      c.includes('무료체험 시작') ||
      c.includes('동의 후')
  );
}

const VERIFIED_GATE_FAST_TTL_MS = 60_000;
const VERIFIED_GATE_FALLBACK_TTL_MS = 5 * 60_000;
const verifiedGateCache = new Map<string, { at: number; trialBadge: string }>();

export async function evaluateProFeatureGate(options: {
  actionType: ProFeatureActionType;
  filePath?: string;
  forceSampleOnly?: boolean;
  allowSDriveFree?: boolean;
}): Promise<ProFeatureGateResult> {
  const {
    actionType,
    filePath = '',
    forceSampleOnly = false,
    allowSDriveFree = true,
  } = options;

  if (forceSampleOnly) {
    return { allowed: true, state: 'allowed', message: '', trialBadge: '' };
  }

  // 업무 공유(S: 및 폴백 드라이브·지정 업무 폴더) 무료 예외는 '🏷️ 귀신 라벨러'에만 적용되며, '📝 사진·표 OCR'은 Pro 전용 게이트를 통과해야 함
  if (allowSDriveFree && actionType === 'feat_ghost_labeler' && isWorkShareDriveExempt(filePath)) {
    return {
      allowed: true,
      state: 'allowed',
      message: '',
      trialBadge: '업무 공유(S:) 무료 적용',
    };
  }

  const featureNameKo =
    actionType === 'feat_6_screen_ocr'
      ? '사진·표 OCR'
      : actionType === 'feat_video_cleanup_exec'
      ? '대용량·불량 동영상 일괄 정리'
      : actionType === 'feat_doc_cleanup_exec'
      ? '중복·구버전·깨진 문서 일괄 정리'
      : '귀신 라벨러';
  const sDriveNote =
    actionType === 'feat_ghost_labeler' ? ' (업무 공유 S: 드라이브 파일은 무료)' : '';

  const effectivePro = getEffectiveProAccessStatus();
  if (effectivePro.isPro) {
    return {
      allowed: true,
      state: 'allowed',
      message: '',
      trialBadge: effectivePro.badge,
    };
  }

  const storeState = useSaySeeStore.getState();
  const ent = storeState.deviceEntitlement;
  const hubToken = storeState.merlinAuth?.token || '';
  const accountId = storeState.merlinAuth?.email || 'local_user';
  const isSubFromStore = Boolean(ent?.isPaidUnlimited);
  const cacheKey = `${accountId}:${actionType}`;
  const cachedGate = verifiedGateCache.get(cacheKey);
  const nowMs = Date.now();

  // 로그인된 계정이 명시적으로 '무료체험 종료(trialExpired)' 상태인 경우, 로컬 PC 기기 원장의 잔여일 캐시로 우회되지 않도록
  // 즉시 Z-코어 세션 사용량 증분을 반영한 뒤 '무료체험 종료 성적표(expired)' 상태를 반환합니다.
  if (!ent?.isPaidUnlimited && ent?.trialExpired) {
    await syncProFeatureUsageWithZCore();
    const expiredSummary = buildExpiredLossAversionSummary(actionType);
    return {
      allowed: false,
      state: 'expired',
      message: expiredSummary.headline,
      trialBadge: '',
    };
  }

  // 직전 60초 이내에 이미 권한 통과가 검증된 경우 Z-코어가 썸네일/OCR로 바쁘더라도 즉시 통과시켜 지연 오류 원천 차단
  if (cachedGate && nowMs - cachedGate.at < VERIFIED_GATE_FAST_TTL_MS) {
    return {
      allowed: true,
      state: 'allowed',
      message: '',
      trialBadge: cachedGate.trialBadge,
    };
  }

  // 이미 스토어에서 활성 유료 Pro 구독이 확정된 경우 네트워크 왕복 없이 0ms 즉시 통과
  // (개인 30일 무료체험 전면 폐지 ➔ 과거 DB 좀비 trialActive 우회 원천 차단)
  if (ent?.isPaidUnlimited) {
    const fastBadge = 'Pro';
    verifiedGateCache.set(cacheKey, { at: nowMs, trialBadge: fastBadge });
    if (zCoreBridge.isConnected) {
      void fetch(getZCoreUrl('/api/superpower/consume-action'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actionType,
          ...(filePath ? { filePath } : {}),
          isSubscribed: isSubFromStore,
          hubToken,
          accountId,
        }),
        signal: AbortSignal.timeout(2000),
      }).catch(() => {});
    }
    return {
      allowed: true,
      state: 'allowed',
      message: '',
      trialBadge: fastBadge,
    };
  }

  const resolveGracefulEntitlementFallback = (): ProFeatureGateResult | null => {
    if (ent?.isPaidUnlimited) {
      return {
        allowed: true,
        state: 'allowed',
        message: '',
        trialBadge: 'Pro',
      };
    }
    if (cachedGate && Date.now() - cachedGate.at < VERIFIED_GATE_FALLBACK_TTL_MS) {
      return {
        allowed: true,
        state: 'allowed',
        message: '',
        trialBadge: cachedGate.trialBadge,
      };
    }
    return null;
  };

  if (zCoreBridge.isConnected) {
    try {
      const requestConsume = () =>
        fetch(getZCoreUrl('/api/superpower/consume-action'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actionType,
            ...(filePath ? { filePath } : {}),
            isSubscribed: isSubFromStore,
            hubToken,
            accountId,
          }),
          signal: AbortSignal.timeout(5000),
        });

      let gateRes = await requestConsume();
      if (!gateRes.ok && actionType === 'feat_ghost_labeler') {
        const fb = resolveGracefulEntitlementFallback();
        if (fb) return fb;
        return {
          allowed: false,
          state: 'expired',
          message: '잠시 후 다시 시도해 주세요. (권한 확인 일시 지연)',
          trialBadge: '',
        };
      }

      let gateJson = gateRes.ok
        ? ((await gateRes.json().catch(() => null)) as Record<string, unknown> | null)
        : null;

      if (ent?.trialActive && isNotStartedTrialResponse(gateJson)) {
        await fetch(getZCoreUrl('/api/superpower/start-trial'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            agreed: true,
            optIn: true,
            hubToken,
            accountId,
          }),
          signal: AbortSignal.timeout(4000),
        }).catch(() => null);

        gateRes = await requestConsume();
        gateJson = gateRes.ok
          ? ((await gateRes.json().catch(() => null)) as Record<string, unknown> | null)
          : null;
      }

      if (!gateJson || gateJson.allowed === false) {
        if (!gateJson) {
          const fb = resolveGracefulEntitlementFallback();
          if (fb) return fb;
        }
        const rawMsg = String(gateJson?.message || '').trim();
        const isMachineCodeMsg = !rawMsg || /^[A-Z0-9_]+$/.test(rawMsg);

        if (gateJson && isNotStartedTrialResponse(gateJson)) {
          return {
            allowed: false,
            state: 'need_opt_in',
            message: isMachineCodeMsg
              ? `${featureNameKo} 기능은 30일 무료체험을 시작하면 바로 사용할 수 있습니다${sDriveNote}.`
              : rawMsg,
            trialBadge: '',
          };
        }

        await syncProFeatureUsageWithZCore();
        const expiredSummary = buildExpiredLossAversionSummary(actionType);
        return {
          allowed: false,
          state: 'expired',
          message: expiredSummary.headline,
          trialBadge: '',
        };
      }

      const resolvedDays = gateJson.daysLeft ?? gateJson.days_left;
      const featStatus = String(gateJson.status || gateJson.feature_status || '');
      const isSub = Boolean(
        gateJson.isSubscribed || gateJson.is_subscribed || featStatus === 'SUBSCRIBED'
      );
      let trialBadge = '';
      if (isSub) {
        trialBadge = 'Pro';
      } else if (resolvedDays !== undefined && featStatus !== 'FREE_FOREVER') {
        trialBadge = `체험 ${resolvedDays}일 남음`;
      }

      verifiedGateCache.set(cacheKey, { at: Date.now(), trialBadge });
      return {
        allowed: true,
        state: 'allowed',
        message: '',
        trialBadge,
      };
    } catch {
      // Z-코어가 썸네일·OCR 작업으로 일시 지연될 때 이미 활성화된 구독/30일 체험 권한이 있으면 차단하지 않고 즉시 실행 허용
      const fb = resolveGracefulEntitlementFallback();
      if (fb) return fb;
    }
  }

  if (!ent?.isPaidUnlimited) {
    if (storeState.isStoreAppMode) {
      return {
        allowed: false,
        state: 'expired',
        message: '이 기능은 계정 권한 활성화 후 이용할 수 있습니다.',
        trialBadge: '',
      };
    }
    return {
      allowed: false,
      state: 'expired',
      message:
        actionType === 'feat_6_screen_ocr'
          ? '사진·표 OCR 복사·주입은 귀신 Pro(월 4,900원 / 연 49,000원) 전용 기능입니다.'
          : actionType === 'feat_video_cleanup_exec'
          ? '대용량·불량 동영상 휴지통 정리는 귀신 Pro(월 4,900원 / 연 49,000원) 전용 기능입니다. (진단·미리보기는 평생 무료)'
          : actionType === 'feat_doc_cleanup_exec'
          ? '중복·구버전·깨진 문서 휴지통 정리는 귀신 Pro(월 4,900원 / 연 49,000원) 전용 기능입니다. (진단·미리보기는 평생 무료)'
          : '귀신 라벨러는 귀신 Pro(월 4,900원 / 연 49,000원) 전용 기능입니다.',
      trialBadge: '',
    };
  }

  return {
    allowed: true,
    state: 'allowed',
    message: '',
    trialBadge: 'Pro',
  };
}

let _latestClipboardWriteSeq = 0;
let _activeZCoreClipboardAbort: AbortController | null = null;

export async function copyTextSafeToClipboard(text: string): Promise<boolean> {
  const payload = String(text ?? '');
  if (!payload) return false;
  const mySeq = ++_latestClipboardWriteSeq;
  try {
    _activeZCoreClipboardAbort?.abort();
  } catch {
    /* ignore */
  }
  _activeZCoreClipboardAbort = null;

  // 1) 브라우저 표준 Clipboard API 최우선 (1ms 즉시 완료 — 성공 시 Z-코어 지연 덮어쓰기 원천 차단)
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(payload);
      return true;
    }
  } catch {
    /* 브라우저 제스처 만료 등으로 거부 시 Z-코어 OS 네이티브 클립보드 폴백 */
  }

  // 2) PC Z-코어 OS 네이티브 클립보드 API(/__merlin/clipboard) 폴백 (최신 요청 seq만 허용)
  if (zCoreBridge.isConnected && mySeq === _latestClipboardWriteSeq) {
    try {
      const ctrl = new AbortController();
      _activeZCoreClipboardAbort = ctrl;
      const tid = setTimeout(() => ctrl.abort(), 700);
      const res = await fetch(getZCoreUrl('/__merlin/clipboard'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: payload }),
        signal: ctrl.signal,
      }).finally(() => {
        clearTimeout(tid);
        if (_activeZCoreClipboardAbort === ctrl) _activeZCoreClipboardAbort = null;
      });
      if (res.ok) return true;
    } catch {
      /* fallback below */
    }
  }

  if (mySeq !== _latestClipboardWriteSeq) return false;

  // 3) 구형/비활성화 폴백 execCommand
  if (typeof document !== 'undefined') {
    try {
      const ta = document.createElement('textarea');
      ta.value = payload;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      /* ignore */
    }
  }
  return false;
}
