'use client';

/**
 * Version: v1.0.0 (Merlin Hub SDK v2.27.3 제안 표준 컴포넌트)
 * Description: [내 프로필 · 계정 설정] 모달 공용 [구독 관리 · 1클릭 해지] 카드
 * - MerlinHub 중앙 원장(family_subscriptions) 조회 및 POST /api/subscriptions/cancel 1클릭 해지 지원
 * - 향후 MerlinHub 공식 SDK로 승격해 전 패밀리 앱 공통 관리 가능하도록 독립 규격으로 설계
 */
import React, { useState } from 'react';
import { useHub } from '../HubProvider';
import {
  useHubSubscription,
  cancelHubSubscription,
  type HubCancelPlanScope,
} from './useHubSubscription';

export interface HubSubscriptionCardProps {
  /** 앱 식별자 (예: 'ghosti') */
  appId?: string;
  /** 사용자 표시용 앱 이름 (예: '귀신같이') */
  appName?: string;
  /** 모바일 스토어 심사 모드 등 외부 결제/업그레이드 버튼 숨김 여부 */
  hideUpgradeCta?: boolean;
  /** 무료 이용자가 [요금제 보기] 클릭 시 호출 */
  onOpenPricing?: () => void;
  /** 해지 완료 후 앱 측 추가 동기화가 필요할 때 호출 */
  onCancelled?: () => void;
}

function detectMobileStorePlatform(): 'ios' | 'android' | 'web' {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'web';
}

export const HubSubscriptionCard: React.FC<HubSubscriptionCardProps> = ({
  appId = 'ghosti',
  appName = '귀신같이',
  hideUpgradeCta = false,
  onOpenPricing,
  onCancelled,
}) => {
  const { isLoggedIn, token } = useHub() as any;
  const { subscription, loading, refresh } = useHubSubscription(appId, Boolean(isLoggedIn));

  const [confirmScope, setConfirmScope] = useState<HubCancelPlanScope | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'info' | 'error'; text: string } | null>(null);

  if (!isLoggedIn) return null;

  const isTeamMemberOnly =
    Boolean(subscription?.workUnlocked) &&
    subscription?.workSeatRole === 'member' &&
    !subscription?.isPaidPro &&
    !subscription?.proTrialActive;

  const isTeamOwnerActive =
    Boolean(subscription?.workUnlocked) && subscription?.workSeatRole === 'owner';
  const isProActive = Boolean(subscription?.isPaidPro || subscription?.proTrialActive);
  const hasSelfCancelablePlan = isTeamOwnerActive || isProActive;

  const getStatusLabel = (): { badge: string; detail: string; tone: 'free' | 'trial' | 'paid' } => {
    if (!subscription) {
      return {
        badge: loading ? '확인 중...' : '무료',
        detail: '현재 무료 버전을 이용 중입니다.',
        tone: 'free',
      };
    }
    if (isTeamOwnerActive) {
      const days = subscription.workTrialActive ? subscription.workTrialDaysLeft : subscription.proPaidDaysLeft;
      return {
        badge: subscription.workTrialActive ? 'Team 무료체험' : 'Team 방장',
        detail:
          days > 0
            ? `업무 공유 Team 이용 중 (남은 기간 ${days}일)`
            : '업무 공유 Team 구독 이용 중',
        tone: subscription.workTrialActive ? 'trial' : 'paid',
      };
    }
    if (isTeamMemberOnly) {
      return {
        badge: 'Team 팀원',
        detail: '팀 방장님의 업무 공유 Team 구독으로 이용 중입니다.',
        tone: 'paid',
      };
    }
    if (subscription.isPaidPro) {
      return {
        badge: 'Pro',
        detail:
          subscription.proPaidDaysLeft > 0
            ? `${appName} Pro 이용 중 (남은 기간 ${subscription.proPaidDaysLeft}일)`
            : `${appName} Pro 이용 중`,
        tone: 'paid',
      };
    }
    if (subscription.proTrialActive) {
      return {
        badge: 'Pro 무료체험',
        detail:
          subscription.proTrialDaysLeft > 0
            ? `${appName} Pro 무료체험 중 (남은 기간 ${subscription.proTrialDaysLeft}일)`
            : `${appName} Pro 무료체험 중`,
        tone: 'trial',
      };
    }
    return {
      badge: '무료',
      detail: '현재 무료 버전을 이용 중입니다. (귀신검색·귀신비서 무료)',
      tone: 'free',
    };
  };

  const statusInfo = getStatusLabel();
  const storePlatform = hideUpgradeCta ? detectMobileStorePlatform() : 'web';

  const handleConfirmCancel = async () => {
    if (!token || !confirmScope || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await cancelHubSubscription({
        token,
        appId,
        planScope: confirmScope,
      });
      if (res.ok) {
        setConfirmScope(null);
        setFeedback({
          kind: 'success',
          text: res.message || '구독 해지가 완료되었습니다. 무료 기능과 내 파일은 그대로 유지됩니다.',
        });
        await refresh();
        onCancelled?.();
      } else {
        setConfirmScope(null);
        setFeedback({
          kind: res.pendingHubBackend ? 'info' : 'error',
          text: res.message || '구독 해지 처리에 실패했습니다.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const badgeToneClass =
    statusInfo.tone === 'paid'
      ? 'bg-indigo-100 text-indigo-700 border-indigo-200'
      : statusInfo.tone === 'trial'
        ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
        : 'bg-slate-100 text-slate-600 border-slate-200';

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5 text-slate-900">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[13px] font-bold text-slate-900">구독 관리</span>
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${badgeToneClass}`}
          >
            {statusInfo.badge}
          </span>
        </div>

        {!hideUpgradeCta && !hasSelfCancelablePlan && !isTeamMemberOnly && onOpenPricing && (
          <button
            type="button"
            onClick={onOpenPricing}
            className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition cursor-pointer shrink-0"
          >
            요금제 보기
          </button>
        )}

        {!hideUpgradeCta && hasSelfCancelablePlan && !confirmScope && (
          <button
            type="button"
            onClick={() => {
              setFeedback(null);
              setConfirmScope(isTeamOwnerActive && !isProActive ? 'work' : isProActive && !isTeamOwnerActive ? 'pro' : 'all');
            }}
            className="text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-600 transition cursor-pointer shrink-0"
          >
            구독 해지하기
          </button>
        )}
      </div>

      <p className="text-[12px] text-slate-600 leading-relaxed">{statusInfo.detail}</p>

      {hideUpgradeCta && hasSelfCancelablePlan && (
        <p className="text-[11px] text-slate-500 bg-white border border-slate-200 rounded-lg px-2.5 py-2 leading-relaxed">
          {storePlatform === 'ios'
            ? '앱 스토어 정기구독 해지는 [아이폰 설정 > 내 이름(Apple 계정) > 구독]에서 언제든 1클릭으로 가능합니다.'
            : '스토어 정기구독 해지는 [Google Play > 프로필 > 결제 및 정기 결제]에서 언제든 1클릭으로 가능합니다.'}
        </p>
      )}

      {confirmScope && (
        <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 space-y-2">
          <p className="text-[12px] font-semibold text-rose-900">
            정말 구독을 해지할까요?
          </p>
          <p className="text-[11px] text-rose-800/90 leading-relaxed">
            위약금 없이 바로 해지되며, 해지 후에도 내 PC·폰 파일과 무료 기능(귀신검색·귀신비서)은 그대로 유지됩니다.
          </p>
          <div className="flex items-center justify-end gap-1.5 pt-0.5">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmScope(null)}
              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
            >
              취소
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleConfirmCancel}
              className="px-3 py-1 rounded-lg text-[11px] font-semibold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-50"
            >
              {submitting ? '해지 처리 중...' : '1클릭 해지 확정'}
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-lg px-2.5 py-2 text-[11px] leading-relaxed border ${
            feedback.kind === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedback.kind === 'info'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <p className="text-[11px] text-slate-400">
        결제 후 7일 이내 미사용 전액 환불은 아래 [1:1 고객문의]에서 접수할 수 있습니다.
      </p>
    </div>
  );
};
