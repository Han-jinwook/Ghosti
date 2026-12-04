'use client';

/**
 * Version: v2.27.3 (Merlin Hub SDK 공식 규격 동기화)
 * Description: [내 프로필 · 계정 설정] 공용 [구독 관리 · 1클릭 해지] 카드
 * - 2중 정산 정책: preview: true 예상 환급 코인 사전 조회 ➔ preview: false 즉시 해지 & 일할 코인 자동 환급
 * - 현금/카드 환불은 [현금 환불 요청(1:1 고객센터)]으로 스튜디오 고객센터 별도 접수
 */
import React, { useState } from 'react';
import { useHub } from '../HubProvider';
import { getConfig } from '../CoreLogic/config';
import {
  useHubSubscription,
  cancelHubSubscription,
  type HubCancelPlanScope,
  type CancelHubSubscriptionResult,
  type HubSubscriptionSummary,
} from './useHubSubscription';

export interface HubSubscriptionCardProps {
  /** 앱 식별자 (예: 'ghosti') */
  appId?: string;
  /** 사용자 표시용 앱 이름 (예: '귀신같이') */
  appName?: string;
  /** 모바일 스토어 심사 모드 등 외부 결제/업그레이드 버튼 숨김 여부 */
  hideUpgradeCta?: boolean;
  /** 허브 중앙 원장 응답이 지연되거나 미반영일 때 앱 측 확정 권한(deviceEntitlement 등)과 일치시키기 위한 폴백 */
  fallbackSubscription?: Partial<HubSubscriptionSummary> | null;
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
  fallbackSubscription = null,
  onOpenPricing,
  onCancelled,
}) => {
  const { isLoggedIn, token, refreshBalance } = useHub() as any;
  const { subscription: rawSubscription, loading, refresh } = useHubSubscription(appId, Boolean(isLoggedIn));

  const [confirmScope, setConfirmScope] = useState<HubCancelPlanScope | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<CancelHubSubscriptionResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'info' | 'error'; text: string } | null>(null);

  if (!isLoggedIn) return null;

  const hasLiveActivePlan = Boolean(
    rawSubscription?.workUnlocked ||
      rawSubscription?.workTrialActive ||
      rawSubscription?.proUnlocked ||
      rawSubscription?.isPaidPro ||
      rawSubscription?.proTrialActive
  );
  const subscription: Partial<HubSubscriptionSummary> | null = hasLiveActivePlan
    ? rawSubscription
    : fallbackSubscription
      ? { ...(rawSubscription || {}), ...fallbackSubscription }
      : rawSubscription;

  const isTeamMemberOnly =
    Boolean(subscription?.workUnlocked) &&
    subscription?.workSeatRole === 'member' &&
    !subscription?.isPaidPro &&
    !subscription?.proTrialActive;

  const isTeamOwnerActive =
    Boolean(subscription?.workUnlocked || subscription?.workTrialActive) &&
    subscription?.workSeatRole !== 'member';
  const isProActive = Boolean(
    subscription?.isPaidPro || subscription?.proTrialActive || subscription?.proUnlocked
  );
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
      const days = subscription.workTrialActive
        ? Number(subscription.workTrialDaysLeft || 0)
        : Number(subscription.proPaidDaysLeft || 0);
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
    if (subscription.isPaidPro || (subscription.proUnlocked && !subscription.proTrialActive)) {
      const proDays = Number(subscription.proPaidDaysLeft || 0);
      return {
        badge: 'Pro',
        detail:
          proDays > 0
            ? `${appName} Pro 이용 중 (남은 기간 ${proDays}일)`
            : `${appName} Pro 이용 중`,
        tone: 'paid',
      };
    }
    if (subscription.proTrialActive) {
      const trialDays = Number(subscription.proTrialDaysLeft || 0);
      return {
        badge: 'Pro 무료체험',
        detail:
          trialDays > 0
            ? `${appName} Pro 무료체험 중 (남은 기간 ${trialDays}일)`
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

  const openCashRefundSupport = () => {
    const normalizedApp = appId.toLowerCase() === 'ghosti' ? 'Ghosti' : appId;
    const supportUrl = `https://studio.sundreamer.app/support?app=${encodeURIComponent(normalizedApp)}&category=refund`;
    if (typeof window !== 'undefined') {
      window.open(supportUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const handleOpenCancelConfirm = async () => {
    const scope: HubCancelPlanScope =
      isTeamOwnerActive && !isProActive
        ? 'work'
        : isProActive && !isTeamOwnerActive
          ? 'pro'
          : 'all';
    setFeedback(null);
    setConfirmScope(scope);
    setPreviewData(null);
    if (!token) return;
    setPreviewLoading(true);
    try {
      const pv = await cancelHubSubscription({
        token,
        appId,
        planScope: scope,
        preview: true,
      });
      setPreviewData(pv);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!token || !confirmScope || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await cancelHubSubscription({
        token,
        appId,
        planScope: confirmScope,
        preview: false,
      });
      if (res.ok) {
        setConfirmScope(null);
        setPreviewData(null);
        setFeedback({
          kind: 'success',
          text:
            res.message ||
            '구독 해지가 완료되었습니다. 무료 기능과 내 파일은 그대로 유지됩니다.',
        });
        await Promise.all([
          refresh(),
          typeof refreshBalance === 'function' ? refreshBalance().catch(() => {}) : Promise.resolve(),
        ]);
        onCancelled?.();
      } else {
        setConfirmScope(null);
        setPreviewData(null);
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
            onClick={handleOpenCancelConfirm}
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
          {previewLoading ? (
            <p className="text-[11px] text-rose-800/80">예상 환급 코인을 계산하고 있습니다...</p>
          ) : (
            <div className="space-y-1">
              {previewData?.ok && typeof previewData.refundCoins === 'number' && previewData.refundCoins > 0 && (
                <p className="text-[12px] font-bold text-indigo-700 bg-white/90 border border-indigo-200 rounded-md px-2.5 py-1.5">
                  💰 즉시 지갑 환급 예정: {previewData.refundCoins.toLocaleString()}코인
                  {typeof previewData.remainingDays === 'number' && previewData.remainingDays > 0
                    ? ` (잔여 ${previewData.remainingDays}일 일할 계산)`
                    : ''}
                </p>
              )}
              <p className="text-[11px] text-rose-800/90 leading-relaxed">
                {previewData?.ok && previewData.message
                  ? previewData.message
                  : '위약금 없이 바로 해지되며, 해지 후에도 내 PC·폰 파일과 무료 기능(귀신검색·귀신비서)은 그대로 유지됩니다.'}
              </p>
            </div>
          )}
          <div className="flex items-center justify-end gap-1.5 pt-0.5">
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setConfirmScope(null);
                setPreviewData(null);
              }}
              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
            >
              취소
            </button>
            <button
              type="button"
              disabled={submitting || previewLoading}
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

      {!hideUpgradeCta && (
        <div className="flex items-center justify-between gap-2 pt-0.5 border-t border-slate-200/70">
          <span className="text-[11px] text-slate-500">
            현금·카드 환불이 필요하신가요?
          </span>
          <button
            type="button"
            onClick={openCashRefundSupport}
            className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 underline underline-offset-2 cursor-pointer shrink-0"
          >
            현금 환불 요청(1:1 고객센터)
          </button>
        </div>
      )}
    </div>
  );
};
