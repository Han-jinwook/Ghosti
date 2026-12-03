'use client';

/**
 * Version: v1.0.0 (Merlin Hub SDK v2.27.0)
 * Last Updated: 2026-12-02
 * Description: 허브 중앙 구독·체험·팀 좌석 원장(family_subscriptions) 조회 및 결제/체험 훅
 */
import { useState, useEffect, useCallback } from 'react';
import { useHub } from '../HubProvider';
import { getConfig } from '../CoreLogic/config';

export type HubSeatRole = 'owner' | 'member' | null;
export type HubBadgeVariant = 'pro' | 'team' | 'trial' | null;
export type HubCancelPlanScope = 'pro' | 'work' | 'all';

export interface CancelHubSubscriptionResult {
  ok: boolean;
  status?: number;
  preview?: boolean;
  cancelledCount?: number;
  refundCoins?: number;
  remainingDays?: number;
  balance?: number;
  message?: string;
  subscription?: HubSubscriptionSummary | null;
  pendingHubBackend?: boolean;
}

export interface HubSubscriptionSummary {
  appId: string;
  userId: string;
  email: string;
  /** 무료 이용자는 null (배지 비노출) */
  badgeLabel: string | null;
  badgeVariant: HubBadgeVariant;
  proUnlocked: boolean;
  isPaidPro: boolean;
  proTrialActive: boolean;
  proTrialDaysLeft: number;
  proPaidDaysLeft: number;
  workUnlocked: boolean;
  workSeatRole: HubSeatRole;
  workTrialActive: boolean;
  workTrialDaysLeft: number;
  evaluatedAt: string;
}

/**
 * 구독·체험·팀 좌석 변경 직후 우상단 프로필 배지를 쓰로틀 없이 즉시 갱신합니다. (SDK v2.27.1 표준)
 */
export function notifyHubSubscriptionUpdated(appId?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('merlin:subscription-updated', { detail: { appId } }));
  if (appId) {
    window.dispatchEvent(new Event(`${appId.toLowerCase()}:subscription-updated`));
  }
}

/**
 * 허브 중앙 원장(family_subscriptions)에서 현재 앱 구독·체험을 1클릭 해지(또는 preview 사전 계산)합니다.
 * 백엔드 표준 엔드포인트: POST /api/subscriptions/cancel (merlin-hub-sdk v2.27.3)
 */
export async function cancelHubSubscription(params: {
  token: string;
  appId?: string;
  planScope?: HubCancelPlanScope;
  preview?: boolean;
  reason?: string;
}): Promise<CancelHubSubscriptionResult> {
  const targetAppId = (params.appId || 'ghosti').toLowerCase();
  const baseUrl = getConfig()?.hubUrl || 'https://os.sundreamer.app';
  const isPreview = Boolean(params.preview);
  try {
    const res = await fetch(`${baseUrl}/api/subscriptions/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.token}`,
      },
      body: JSON.stringify({
        app_id: targetAppId,
        plan_scope: params.planScope || 'all',
        preview: isPreview,
        reason: params.reason || 'user_self_cancel',
      }),
    });
    if (res.status === 404 || res.status === 405) {
      return {
        ok: false,
        status: res.status,
        pendingHubBackend: true,
        message: '중앙 구독 해지 서버 연동 준비 중입니다. 아래 [1:1 고객문의]로 요청해 주시면 즉시 처리해 드립니다.',
      };
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return {
        ok: false,
        status: res.status,
        message: json?.message || json?.error || '구독 해지 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
      };
    }
    if (!isPreview) {
      notifyHubSubscriptionUpdated(targetAppId);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('creditsUpdated'));
      }
    }
    return {
      ok: true,
      status: res.status,
      preview: Boolean(json?.preview ?? isPreview),
      cancelledCount: typeof json?.cancelledCount === 'number' ? json.cancelledCount : undefined,
      refundCoins: typeof json?.refundCoins === 'number' ? json.refundCoins : 0,
      remainingDays: typeof json?.remainingDays === 'number' ? json.remainingDays : 0,
      balance: typeof json?.balance === 'number' ? json.balance : undefined,
      message: json?.message || '구독 해지가 완료되었습니다. 무료 기능과 내 파일은 그대로 유지됩니다.',
      subscription: (json?.subscription || null) as HubSubscriptionSummary | null,
    };
  } catch {
    return {
      ok: false,
      message: '네트워크 연결을 확인한 뒤 다시 시도해 주세요.',
    };
  }
}

export function useHubSubscription(appId?: string, enabled = true) {
  const { isLoggedIn, token, user, appId: hubAppId } = useHub() as any;
  const targetAppId = (appId || hubAppId || 'ghosti').toLowerCase();
  const accountKey = String(user?.id || user?.email || token || '').trim().toLowerCase();
  const scopeKey = enabled && isLoggedIn && token && accountKey ? `${targetAppId}:${accountKey}` : '';
  const [subscription, setSubscription] = useState<HubSubscriptionSummary | null>(null);
  const [boundScopeKey, setBoundScopeKey] = useState<string>('');
  const [loading, setLoading] = useState(false);

  // 계정 전환(user 변경) 또는 로그아웃 즉시 네트워크 응답 전에도 이전 계정 배지 잔상을 0ms 동기 차단 (동일 계정 토큰 롤링 시 깜빡임 방지)
  if (boundScopeKey !== scopeKey) {
    setBoundScopeKey(scopeKey);
    if (subscription !== null) {
      setSubscription(null);
    }
  }

  const refresh = useCallback(async () => {
    if (!enabled || !isLoggedIn || !token || !accountKey) {
      setSubscription(null);
      return null;
    }
    const reqScopeKey = `${targetAppId}:${accountKey}`;
    setLoading(true);
    try {
      const baseUrl = getConfig()?.hubUrl || 'https://os.sundreamer.app';
      const res = await fetch(
        `${baseUrl}/api/subscriptions/me?app_id=${encodeURIComponent(targetAppId)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok) return null;
      const json = await res.json();
      if (json?.success && json?.subscription) {
        setBoundScopeKey((cur) => {
          if (cur === reqScopeKey) {
            setSubscription(json.subscription);
          }
          return cur;
        });
        return json.subscription as HubSubscriptionSummary;
      }
      return null;
    } catch {
      return null;
    } finally {
      setLoading(false);
    }
  }, [enabled, isLoggedIn, token, accountKey, targetAppId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!enabled || !isLoggedIn || !token || typeof window === 'undefined') return;
    let lastFocusRefreshMs = 0;
    const onFocusOrVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastFocusRefreshMs < 5000) return;
      lastFocusRefreshMs = now;
      refresh();
    };
    const onSubUpdated = () => {
      refresh();
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    window.addEventListener('ghosti:subscription-updated', onSubUpdated);
    window.addEventListener('merlin:subscription-updated', onSubUpdated);
    window.addEventListener('creditsUpdated', onSubUpdated);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.removeEventListener('ghosti:subscription-updated', onSubUpdated);
      window.removeEventListener('merlin:subscription-updated', onSubUpdated);
      window.removeEventListener('creditsUpdated', onSubUpdated);
    };
  }, [enabled, isLoggedIn, token, refresh]);

  return {
    subscription,
    loading,
    refresh,
    badgeLabel: subscription?.badgeLabel ?? null,
    badgeVariant: subscription?.badgeVariant ?? null,
    proUnlocked: !!subscription?.proUnlocked,
    workUnlocked: !!subscription?.workUnlocked,
    workSeatRole: subscription?.workSeatRole ?? null,
  };
}
