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

export function useHubSubscription(appId?: string, enabled = true) {
  const { isLoggedIn, token, appId: hubAppId } = useHub() as any;
  const targetAppId = (appId || hubAppId || 'ghosti').toLowerCase();
  const [subscription, setSubscription] = useState<HubSubscriptionSummary | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!enabled || !isLoggedIn || !token) {
      setSubscription(null);
      return null;
    }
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
        setSubscription(json.subscription);
        return json.subscription as HubSubscriptionSummary;
      }
      return null;
    } catch {
      return null;
    } finally {
      setLoading(false);
    }
  }, [enabled, isLoggedIn, token, targetAppId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!enabled || !isLoggedIn || !token || typeof window === 'undefined') return;
    let lastFocusRefreshMs = 0;
    const onFocus = () => {
      const now = Date.now();
      if (now - lastFocusRefreshMs < 5000) return;
      lastFocusRefreshMs = now;
      refresh();
    };
    const onSubUpdated = () => {
      refresh();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('ghosti:subscription-updated', onSubUpdated);
    window.addEventListener('merlin:subscription-updated', onSubUpdated);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('ghosti:subscription-updated', onSubUpdated);
      window.removeEventListener('merlin:subscription-updated', onSubUpdated);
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
