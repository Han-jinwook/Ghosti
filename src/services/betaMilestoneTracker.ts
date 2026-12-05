/**
 * 🎯 VIP 베타 참여자 자동 로그 집계 로거 (`2026-12-14 ~ 2026-12-31` Pro 1년 무료 자동 판별용)
 * - 판별 조건 (총 6개 마일스톤 — SSOT v5.3 확정):
 *   1) login: 귀신같이 로그인 완료
 *   2) zcore_connected: PC 엔진(Merlin_Z_Core) 설치 및 연결 완료
 *   3) free1_secretary: [1. 귀신비서] 1회 이상 실행
 *   4) free2_search: [2. 귀신검색] 1회 이상 실행
 *   5) device_integration: [3. 내 기기 통합] 1회 이상 진입·연결
 *   6) free3_photo_share: [4. 사진 공유] 1회 이상 실행
 * - 계정별 1회성 로컬 락으로 중복 전송 0%, 완전 비차단(UI 영향 0ms).
 * - 1순위: MerlinHub 중앙 API (POST https://os.sundreamer.app/api/beta/ghosti-milestone)
 */
import { zCoreBridge } from './zCoreBridge';

export type GhostiBetaMilestoneStep =
  | 'login'
  | 'zcore_connected'
  | 'free1_secretary'
  | 'free2_search'
  | 'device_integration'
  | 'free3_photo_share';

const HUB_BETA_MILESTONE_URL = 'https://os.sundreamer.app/api/beta/ghosti-milestone';
const SENT_STORAGE_PREFIX = 'ghosti_beta_ms_sent_v1::';
const ALL_STEPS: GhostiBetaMilestoneStep[] = [
  'login',
  'zcore_connected',
  'free1_secretary',
  'free2_search',
  'device_integration',
  'free3_photo_share',
];

function getCleanLoggedInEmail(explicitEmail?: string | null): string {
  try {
    const raw =
      explicitEmail ||
      (typeof window !== 'undefined'
        ? window.localStorage.getItem('ghosti_hub_user_email') ||
          window.localStorage.getItem('userEmail') ||
          ''
        : '');
    const clean = String(raw || '').trim().toLowerCase();
    return clean && clean.includes('@') ? clean : '';
  } catch {
    return '';
  }
}

function getSentKey(email: string, step: GhostiBetaMilestoneStep): string {
  return `${SENT_STORAGE_PREFIX}${email}::${step}`;
}

export function hasCompletedBetaMilestoneLocally(
  email: string,
  step: GhostiBetaMilestoneStep
): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(getSentKey(email, step)) === '1';
  } catch {
    return false;
  }
}

export function getLocalBetaMilestoneProgress(explicitEmail?: string | null): {
  email: string;
  completed: GhostiBetaMilestoneStep[];
  allCompleted: boolean;
} {
  const email = getCleanLoggedInEmail(explicitEmail);
  if (!email) return { email: '', completed: [], allCompleted: false };
  const completed = ALL_STEPS.filter((s) => hasCompletedBetaMilestoneLocally(email, s));
  return {
    email,
    completed,
    allCompleted: completed.length === ALL_STEPS.length,
  };
}

/**
 * 비차단 VIP 베타 마일스톤 기록 (계정당 스텝별 1회 전송)
 */
export async function recordGhostiBetaMilestone(
  step: GhostiBetaMilestoneStep,
  options?: { email?: string | null; meta?: Record<string, string | number | boolean> }
): Promise<boolean> {
  try {
    if (typeof window === 'undefined') return false;
    const email = getCleanLoggedInEmail(options?.email);
    if (!email) return false;

    if (hasCompletedBetaMilestoneLocally(email, step)) {
      return true;
    }

    const token = (window.localStorage.getItem('merlin_session_token') || '').trim();
    const payload = {
      appId: 'ghosti',
      campaign: 'vip_beta_202612',
      email,
      step,
      completedAt: new Date().toISOString(),
      zcoreVersion: zCoreBridge.version || undefined,
      meta: options?.meta || {},
    };

    // 선마킹(동시 다발 호출 중복 방지) — 실패 시 롤백
    window.localStorage.setItem(getSentKey(email, step), '1');

    // [2026-12-04 멀린님 확정] VIP 베타 마일스톤 수집·저장은 MerlinHub 단일 API/DB(public.ghosti_beta_milestones) 1곳으로 100% 통일
    let delivered = false;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(HUB_BETA_MILESTONE_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-client-id': 'ghosti',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        delivered = true;
      }
    } catch {
      /* retry next time */
    }

    if (!delivered) {
      // 전송 실패 시 다음 기회에 자동 재전송되도록 로컬 마킹 롤백
      window.localStorage.removeItem(getSentKey(email, step));
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
