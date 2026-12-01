import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  buildExpiredLossAversionSummary,
  primeOsProFeatureUsageBaseline,
  syncProFeatureUsageWithZCore,
  type ProFeatureActionType,
} from '../services/proFeatureGate';
import { useSaySeeStore } from '../store/useSaySeeStore';

// 앱 로드 시 OS Ctrl+0 사용량 베이스라인 초기화 (이번 세션 실행분만 증분 반영)
if (typeof window !== 'undefined') {
  window.setTimeout(() => {
    primeOsProFeatureUsageBaseline();
  }, 600);
}

export const ExpiredTrialScorecardBox: React.FC<{
  targetAction: ProFeatureActionType;
  fallbackMessage?: string;
  compact?: boolean;
}> = ({ targetAction, fallbackMessage, compact = false }) => {
  const [, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    void syncProFeatureUsageWithZCore().then(() => {
      if (alive) setTick((t) => t + 1);
    });
    const onUpdated = () => setTick((t) => t + 1);
    window.addEventListener('ghosti_pro_usage_updated', onUpdated);
    return () => {
      alive = false;
      window.removeEventListener('ghosti_pro_usage_updated', onUpdated);
    };
  }, []);

  const scorecard = buildExpiredLossAversionSummary(targetAction);

  if (!scorecard.hasScorecard) {
    if (compact) return null;
    return (
      <div className="w-full max-w-lg flex flex-col items-center text-center gap-2">
        <span className="px-2.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 text-[11.5px] font-semibold">
          무료체험 종료 안내
        </span>
        <h3 className="text-[15.5px] font-bold text-slate-900 leading-snug">
          {fallbackMessage || scorecard.headline}
        </h3>
        {scorecard.detailLine && (
          <p className="text-[12.5px] text-slate-500 leading-relaxed">{scorecard.detailLine}</p>
        )}
      </div>
    );
  }

  return (
    <div
      className={`w-full ${
        compact ? '' : 'max-w-lg'
      } rounded-xl bg-white border border-teal-200 shadow-xs p-4 sm:p-5 text-left flex flex-col gap-3`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="flex items-center gap-2">
          <span className="px-2.5 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 text-[11.5px] font-bold">
            📊 무료체험 종료 · 나의 절약 성적표
          </span>
        </div>
        <span className="text-[12px] font-bold text-teal-700">
          총 아낀 시간: {scorecard.totalSavedTimeText}
        </span>
      </div>

      <div className="flex flex-col gap-2">
        {scorecard.items.map((item) => (
          <div
            key={item.key}
            className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[15px] shrink-0">{item.icon}</span>
              <span className="text-[13px] font-semibold text-slate-800 truncate">
                {item.label}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0 text-right">
              <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-800 text-[12px] font-bold">
                {item.count}회 사용
              </span>
              <span className="text-[12.5px] font-bold text-teal-700">
                {item.savedTimeText} 절약
              </span>
            </div>
          </div>
        ))}
      </div>

      <p className="text-[13px] font-semibold text-slate-900 leading-snug pt-0.5">
        {scorecard.headline}
      </p>
      {scorecard.detailLine && (
        <p className="text-[12px] text-slate-500 leading-relaxed">{scorecard.detailLine}</p>
      )}
    </div>
  );
};

export const ExpiredTrialScorecardModal: React.FC<{
  open: boolean;
  actionType: ProFeatureActionType;
  fallbackMessage?: string;
  onClose: () => void;
}> = ({ open, actionType, fallbackMessage, onClose }) => {
  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[145] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl bg-slate-50 border border-slate-200 p-5 sm:p-6 shadow-2xl flex flex-col items-center gap-4 my-auto text-slate-900"
      >
        <div className="w-full flex items-center justify-between border-b border-slate-200/80 pb-2.5">
          <span className="text-[14px] font-bold text-slate-900">
            30일 무료체험 종료 안내
          </span>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg hover:bg-slate-200/70 text-slate-400 hover:text-slate-700 flex items-center justify-center cursor-pointer"
          >
            ✕
          </button>
        </div>

        <ExpiredTrialScorecardBox
          targetAction={actionType}
          fallbackMessage={fallbackMessage}
        />

        <div className="flex flex-wrap items-center justify-center gap-2 pt-1 w-full">
          <button
            type="button"
            onClick={() => {
              onClose();
              useSaySeeStore.getState().setShowProModal(true);
            }}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[13px] font-semibold cursor-pointer"
          >
            내 기기 통합 Pro 안내 보기
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[12.5px] font-medium cursor-pointer"
          >
            닫기
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
