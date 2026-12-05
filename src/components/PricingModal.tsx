import React, { useEffect, useState } from 'react';
import { useSaySeeStore } from '../store/useSaySeeStore';
import type { PricingPlanId } from '../types/saysee';
import { GhostiBrandLogo } from './GhostiBrandLogo';
import { PcMasterQuickSendPanel } from './pricing/PricingAuxiliaryPanels';
import { getEffectiveProAccessStatus } from '../services/proFeatureGate';
import {
  activateOfflineLicenseKeyOnZCore,
  deactivateOfflineLicenseOnZCore,
  fetchOfflineLicenseStatusFromZCore,
  type OfflineLicenseApiResponse,
} from '../services/offlineLicenseService';

export {
  MASTER_PASS_AUTO_SWITCH_TIERS,
  validateClubSignboardName,
  FoundingMemberFomoBar,
  PcMasterQuickSendPanel,
  MobileMasterPcIntroModal,
} from './pricing/PricingAuxiliaryPanels';
export {
  resolveDocExtBadge,
  formatVideoCardOcrSummary,
  buildDocPreviewSnippet,
  renderDocTextWithInlineCredentialCopy,
  renderHighlightedDocText,
  maskSensitiveDocText,
  hasSensitiveDocInfo,
  formatQuickKoreanLabelForFile,
} from './searchModals/docAndVideoFormatUtils';
export { LocalDocPreviewModal } from './searchModals/LocalDocPreviewModal';
export { VideoScenePreviewModal } from './searchModals/VideoScenePreviewModal';

const PLAN_LABELS: Record<PricingPlanId, string> = {
  free_trial: '무료 기본 (귀신비서 · 귀신검색 · 사진 공유)',
  personal_single_2900: '무료 기본 (내 기기)',
  personal_sub_3900: '👑 귀신 Pro (월 4,900원)',
  personal_year_35000: '👑 귀신 Pro (연 49,000원)',
  personal_year_39000: '👑 귀신 Pro (연 49,000원)',
  family_home_5900: '사진 공유 · 가족 (무료)',
  family_home_year_59000: '사진 공유 · 가족 (무료)',
  family_three_8900: '사진 공유 · 가족 (무료)',
  family_three_year_89000: '사진 공유 · 가족 (무료)',
  club_mini_free_300: '사진 공유 · 동호회 (무료)',
  club_mini_2900: '사진 공유 · 동호회 (무료)',
  club_small_4900: '사진 공유 · 동호회·동창회 (무료)',
  club_small_year_49000: '사진 공유 · 동호회·동창회 (무료)',
  club_medium_7900: '사진 공유 · 동호회·동창회 (무료)',
  club_medium_year_79000: '사진 공유 · 동호회·동창회 (무료)',
  club_large_14900: '사진 공유 · 동호회·동창회 (무료)',
  club_large_year_149000: '사진 공유 · 동호회·동창회 (무료)',
  student_sub_900: '사진 공유 · 동창회 (무료)',
  student_year_9000: '사진 공유 · 동창회 (무료)',
  work_soho_9900: '업무 공유 Team · 소호 ~5인 (월 9,900원)',
  work_soho_year_99000: '업무 공유 Team · 소호 ~5인 (연 99,000원)',
  work_biz_19000: '업무 공유 Team · 소기업 ~20인 (월 19,000원)',
  work_biz_year_190000: '업무 공유 Team · 소기업 ~20인 (연 190,000원)',
  work_biz_19900: '업무 공유 Team · 소기업 ~20인 (월 19,000원)',
  work_biz_year_199000: '업무 공유 Team · 소기업 ~20인 (연 190,000원)',
  work_pro_29000: '업무 공유 Team · 중소기업 ~50인 (월 29,000원)',
  work_pro_year_290000: '업무 공유 Team · 중소기업 ~50인 (연 290,000원)',
};

export const PricingModal: React.FC = () => {
  const {
    showProModal,
    setShowProModal,
    activePricingPlan,
    activatePricingPlan,
    setDesktopTab,
    isStoreAppMode,
    merlinAuth,
    deviceEntitlement,
  } = useSaySeeStore();

  const [offlineOpen, setOfflineOpen] = useState(false);
  const [offlineStatus, setOfflineStatus] = useState<OfflineLicenseApiResponse | null>(null);
  const [offlineKeyInput, setOfflineKeyInput] = useState('');
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [offlineNotice, setOfflineNotice] = useState('');

  useEffect(() => {
    if (!showProModal || isStoreAppMode) return;
    let cancelled = false;
    void fetchOfflineLicenseStatusFromZCore().then((res) => {
      if (!cancelled) setOfflineStatus(res);
    });
    return () => {
      cancelled = true;
    };
  }, [showProModal, isStoreAppMode]);

  if (!showProModal) return null;

  const effectivePro = getEffectiveProAccessStatus();

  const handleActivateOfflineKey = async () => {
    const clean = offlineKeyInput.trim();
    if (!clean) {
      setOfflineNotice('발급받은 Ed25519 오프라인 인증키(GHOSTI-PRO-v1....)를 붙여넣어 주세요.');
      return;
    }
    setOfflineBusy(true);
    setOfflineNotice('');
    try {
      const res = await activateOfflineLicenseKeyOnZCore(clean);
      setOfflineStatus(res);
      setOfflineNotice(res.message || (res.active ? '오프라인 Pro 인증키가 활성화되었습니다.' : '인증키 검증에 실패했습니다.'));
      if (res.active) setOfflineKeyInput('');
    } finally {
      setOfflineBusy(false);
    }
  };

  const handleDeactivateOfflineKey = async () => {
    setOfflineBusy(true);
    setOfflineNotice('');
    try {
      const res = await deactivateOfflineLicenseOnZCore();
      setOfflineStatus(res);
      setOfflineNotice(res.message || '오프라인 Pro 인증키를 해제했습니다.');
    } finally {
      setOfflineBusy(false);
    }
  };

  if (isStoreAppMode) {
    return (
      <div
        onClick={() => setShowProModal(false)}
        className="fixed inset-0 z-[105] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-xl rounded-2xl bg-white border border-slate-200 p-6 shadow-xl flex flex-col gap-4 my-auto text-slate-900"
        >
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-[18px] text-slate-900 font-bold tracking-tight">
                데스크톱(PC) 연결 안내
              </h2>
              <p className="text-[12.5px] text-slate-500 mt-0.5">
                대용량 원본 사진 정리와 폴더 관리는 PC 환경에서 설정할 수 있습니다.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowProModal(false)}
              className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-700 shrink-0 cursor-pointer"
            >
              ✕
            </button>
          </div>

          <PcMasterQuickSendPanel />
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={() => setShowProModal(false)}
      className="fixed inset-0 z-[105] bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 pt-safe pb-safe overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90dvh] overflow-y-auto rounded-2xl bg-white border border-slate-200 p-5 sm:p-7 shadow-2xl flex flex-col gap-6 my-auto text-slate-900"
      >
        {/* 헤더 */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <GhostiBrandLogo size="desktop" />
              <span className="px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11.5px] font-medium">
                현재 이용 중:{' '}
                {effectivePro.source === 'vip_beta'
                  ? '🎁 VIP 베타 Pro (12/14~12/31 자동 개방)'
                  : effectivePro.source === 'offline_license'
                  ? effectivePro.badge
                  : PLAN_LABELS[activePricingPlan]}
              </span>
              {activePricingPlan !== 'free_trial' && (
                <button
                  type="button"
                  onClick={() => {
                    activatePricingPlan('free_trial');
                    setDesktopTab('trial');
                  }}
                  className="text-[12px] text-slate-500 hover:text-slate-900 underline cursor-pointer"
                >
                  무료 기본 모드로 전환
                </button>
              )}
            </div>
            <h2 className="text-[20px] md:text-[22px] text-slate-900 font-bold tracking-tight mt-1">
              귀신같이 요금제 안내 · 4대 메뉴 한눈 비교
            </h2>
            <p className="text-[13px] text-slate-500">
              핵심 3대장(귀신비서 · 귀신검색 · 사진 공유)은 체험판 없이 평생 무료입니다. 원본 추출·대용량 정리·클라우드·기기 통합이 필요할 때만 👑 귀신 Pro를 선택하세요.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowProModal(false)}
            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-700 shrink-0 cursor-pointer"
            aria-label="닫기"
          >
            ✕
          </button>
        </div>

        {/* 🔥 1차 선착순 100명 한정 — 10년(120개월) Pro 보장 특판 배너 */}
        <div className="rounded-xl bg-gradient-to-r from-amber-50 via-orange-50 to-amber-50 border border-amber-300/90 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 shadow-xs">
          <div className="flex flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[11px] font-bold tracking-tight">
                🔥 1차 선착순 100명 한정 특판
              </span>
              <span className="text-[14px] font-extrabold text-amber-950">
                1년 가격(49,000원)으로 10년(120개월) 귀신 Pro 보장
              </span>
            </div>
            <p className="text-[12px] text-amber-900/80">
              100명 마감 이후 창립 멤버는 <strong>월 4,900원 평생 요금 동결</strong> 혜택이 자동 적용됩니다. (VIP 베타 테스터 12/14~12/31 전 기능 오픈)
            </p>
          </div>
          <button
            type="button"
            onClick={() => activatePricingPlan('personal_year_39000')}
            className="shrink-0 px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[12.5px] font-bold cursor-pointer transition-colors"
          >
            연 49,000원 특판 선택 →
          </button>
        </div>

        {/* 📊 4대 메뉴 좌/우(평생 무료 vs 👑 귀신 Pro) 한눈 비교 도표 */}
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left border-collapse min-w-[640px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90">
                <th className="py-3 px-4 text-[12.5px] font-bold text-slate-700 w-[18%]">
                  메뉴 영역
                </th>
                <th className="py-3 px-4 text-[12.5px] font-bold text-slate-800 w-[39%] border-l border-slate-200">
                  🆓 평생 무료 <span className="font-normal text-slate-500">(발견 · 보기 · 함께 감상 · 기본 케어)</span>
                </th>
                <th className="py-3 px-4 text-[12.5px] font-bold text-teal-900 w-[43%] border-l border-slate-200 bg-teal-50/50">
                  👑 귀신 Pro — 월 4,900원 / 연 49,000원 <span className="font-normal text-teal-700">(원본 추출 · 대용량/과거 정리 · 통합)</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-[12.5px] leading-relaxed">
              <tr>
                <td className="py-3.5 px-4 font-bold text-slate-900 align-top bg-slate-50/40">
                  1. 👻 귀신비서
                </td>
                <td className="py-3.5 px-4 text-slate-700 align-top border-l border-slate-200 space-y-1">
                  <div>• 보안프로그램 자동 절전·기상 · PC 4+1 케어</div>
                  <div>• 방금 지운 파일·휴지통 3초 복원 · 1초 스마트 압축</div>
                  <div>• <strong>사진 4대 정리 탭</strong> · Android 악성앱 구출</div>
                  <div>• <strong>얼굴 인식키</strong> 인원 무제한 무료</div>
                </td>
                <td className="py-3.5 px-4 text-slate-800 align-top border-l border-slate-200 bg-teal-50/20 space-y-1">
                  <div className="text-[11.5px] text-teal-800 font-medium">
                    (발견 용량·건수 진단은 무료 노출 ➔ 정리 실행만 Pro)
                  </div>
                  <div>• <strong>🎬 대용량·불량 동영상 정리</strong> (중복·오촬영·4K 용량 도둑)</div>
                  <div>• <strong>📄 중복·구버전·깨진 문서 정리</strong> (최종_진짜최종·0바이트 정리)</div>
                </td>
              </tr>
              <tr>
                <td className="py-3.5 px-4 font-bold text-slate-900 align-top bg-slate-50/40">
                  2. 👻 귀신검색
                </td>
                <td className="py-3.5 px-4 text-slate-700 align-top border-l border-slate-200 space-y-1">
                  <div>• 내 PC(로컬 OneDrive 포함) + <strong>외장하드·USB·SD카드</strong> 무제한 1초 검색</div>
                  <div>• <strong>사진 OCR·문서 미리보기 100% 선명 노출</strong> · 원본 열기</div>
                  <div>• 동영상 00:17 장면 1초 점프 &amp; 재생 무제한</div>
                  <div>• <strong>설치 이후 새로 들어오는 이미지 자동 라벨링</strong></div>
                </td>
                <td className="py-3.5 px-4 text-slate-800 align-top border-l border-slate-200 bg-teal-50/20 space-y-1">
                  <div>• <strong>OCR·표 원클릭 복사 &amp; 커서 바로 꽂기</strong> · 📝 사진·표 OCR 창</div>
                  <div>• <strong>다페이지 스캔 PDF 전체 오프라인 OCR 검색·추출</strong></div>
                  <div>• <strong>동영상 3종</strong>: ±10~30초 무인코딩 자르기(MP4) · 증거 리포트 · 얼굴/번호판 자동 모자이크</div>
                  <div>• <strong>클라우드(G: · MYBOX · OneDrive 온라인 전용) · 사내 NAS</strong> 1초 통합 검색</div>
                  <div>• <strong>과거 누적 파일 일괄 라벨링</strong> + 신규 문서·영상 라벨링 · 호버 3줄 말풍선</div>
                </td>
              </tr>
              <tr>
                <td className="py-3.5 px-4 font-bold text-slate-900 align-top bg-slate-50/40">
                  3. 📱 내 기기 통합
                </td>
                <td className="py-3.5 px-4 text-slate-700 align-top border-l border-slate-200 space-y-1">
                  <div>• <strong>폰 + PC 2대 기본 연결 · 텍스트 클립보드 동기화(7일) 무료</strong></div>
                  <div>• <strong>타 기기 35~50KB 썸네일 1초 통합 검색·열람 &amp; 낱장 전달 무료</strong></div>
                </td>
                <td className="py-3.5 px-4 text-slate-800 align-top border-l border-slate-200 bg-teal-50/20 space-y-1">
                  <div>• <strong>타 기기 고화질 원본 끌어오기 · 사진/4K 영상 무화면 직송(Ctrl+V)</strong></div>
                  <div>• <strong>폰 원본 사진 PC 자동 백업 &amp; 폰 비우기 · 3대+ 다기기 무제한 연결</strong></div>
                  <div>• <strong>오프라인 업무 PC 무통신 인증키 + 🎁 향후 Wave 2 신규 Pro 특전 자동 포함</strong></div>
                </td>
              </tr>
              <tr>
                <td className="py-3.5 px-4 font-bold text-slate-900 align-top bg-slate-50/40">
                  4. 📸 사진 공유
                </td>
                <td className="py-3.5 px-4 text-slate-700 align-top border-l border-slate-200 space-y-1">
                  <div>• <strong>가족 1 · 모임 1 · 동창회 1 무료 개설 + 남의 방 참여·인원·장수 무제한 무료</strong></div>
                  <div>• <strong>35~50KB 선명 열람 &amp; 썸네일 낱장 카톡 전달 무료</strong> · 방장 온라인 영상 재생</div>
                  <div>• <strong>고스트 캐스트(모니터 크게 보기)</strong> &amp; <strong>다 같이 보기(앨범 싱크)</strong> 무료</div>
                </td>
                <td className="py-3.5 px-4 text-slate-800 align-top border-l border-slate-200 bg-teal-50/20 space-y-1">
                  <div>• <strong>다중 방 추가 개설 (친가+처가 · 여러 모임 총무권, 최대 15개)</strong></div>
                  <div>• <strong>고화질 원본 저장(낱장·일괄) 및 [🔄 내 PC/폰 폴더 전체 원본 자동 동기화·백업]</strong></div>
                  <div className="text-[11.5px] text-slate-500">
                    (미리 받아두면 방장 PC가 꺼져 있어도 사진·영상 상시 열람·재생 · 해지 후 기저장 원본 100% 보존)
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* 👑 귀신 Pro 선택 액션 카드 */}
        <div className="p-5 rounded-xl bg-white border border-teal-300/90 flex flex-col gap-3.5 shadow-xs">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-[16.5px] text-slate-900 font-bold">👑 귀신 Pro (단일 구독)</h3>
                <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 text-[11px] font-semibold">
                  단일 PC 1대 + 다기기 통합 + 전 메뉴 Pro 해금
                </span>
              </div>
              <p className="text-[12.5px] text-slate-500 mt-0.5">
                신용카드 자동 체험 유도 없이, 필요하실 때 원클릭으로 선택·해지할 수 있습니다.
              </p>
            </div>
            <div className="text-right">
              <span className="text-[20px] font-bold text-slate-900">월 4,900원</span>
              <span className="text-[12px] text-slate-500 ml-1.5">(연 49,000원 · 2개월 할인)</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => activatePricingPlan('personal_sub_3900')}
              className="py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[13px] font-semibold cursor-pointer transition-colors"
            >
              👑 귀신 Pro 월간 선택 (4,900원)
            </button>
            <button
              type="button"
              onClick={() => activatePricingPlan('personal_year_39000')}
              className="py-2.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-900 text-[13px] font-semibold cursor-pointer transition-colors"
            >
              👑 귀신 Pro 연간 선택 (49,000원 · 10년 특판 대상)
            </button>
          </div>
        </div>

        {/* 3. 팀·기업 유료 확장: 업무 공유 Team (S:) — Wave 3 이연 (Wave 1 UI 비노출 · 코드 보존) */}
        {false && (
        <div className="p-5 rounded-xl bg-white border border-slate-200 flex flex-col gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-[16.5px] text-slate-900 font-bold">업무 공유 Team (공용 폴더 S:)</h3>
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-medium">
                30일 무료체험 · 팀원 무료
              </span>
            </div>
            <p className="text-[12.5px] text-slate-500 mt-0.5">
              사내 문서·계약서·현장 사진을 윈도우 탐색기 공용 드라이브(S:)로 연결하고 본문 검색을 지원합니다.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-200 flex flex-col justify-between gap-3">
              <div>
                <span className="text-[12px] text-slate-600 font-semibold">소호 팀 (~5인)</span>
                <div className="text-[19px] text-slate-900 font-bold mt-0.5">월 9,900원</div>
                <span className="text-[11.5px] text-slate-500">연 99,000원 (월 8,250원꼴)</span>
                <p className="text-[12px] text-slate-600 mt-2">
                  5인 이하 팀 · S: 드라이브 · 문서 본문 검색 · 예비 서버 지원
                </p>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => activatePricingPlan('work_soho_9900')}
                  className="py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer"
                >
                  월 9,900원
                </button>
                <button
                  type="button"
                  onClick={() => activatePricingPlan('work_soho_year_99000')}
                  className="py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-[11.5px] font-medium cursor-pointer"
                >
                  연 99,000원
                </button>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-200 flex flex-col justify-between gap-3">
              <div>
                <span className="text-[12px] text-slate-600 font-semibold">소기업 (~20인)</span>
                <div className="text-[19px] text-slate-900 font-bold mt-0.5">월 19,000원</div>
                <span className="text-[11.5px] text-slate-500">연 190,000원 (월 15,833원꼴)</span>
                <p className="text-[12px] text-slate-600 mt-2">
                  20인 이하 기업 · 부서별 권한 관리 · 예비 서버 이중화
                </p>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => activatePricingPlan('work_biz_19000')}
                  className="py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer"
                >
                  월 19,000원
                </button>
                <button
                  type="button"
                  onClick={() => activatePricingPlan('work_biz_year_190000')}
                  className="py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-[11.5px] font-medium cursor-pointer"
                >
                  연 190,000원
                </button>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-200 flex flex-col justify-between gap-3">
              <div>
                <span className="text-[12px] text-slate-600 font-semibold">중소기업 (~50인)</span>
                <div className="text-[19px] text-slate-900 font-bold mt-0.5">월 29,000원</div>
                <span className="text-[11.5px] text-slate-500">연 290,000원 (월 24,166원꼴)</span>
                <p className="text-[12px] text-slate-600 mt-2">
                  50인 이하 전사 문서·도면 통합 관리 (50인 초과 별도 문의)
                </p>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => activatePricingPlan('work_pro_29000')}
                  className="py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer"
                >
                  월 29,000원
                </button>
                <button
                  type="button"
                  onClick={() => activatePricingPlan('work_pro_year_290000')}
                  className="py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-[11.5px] font-medium cursor-pointer"
                >
                  연 290,000원
                </button>
              </div>
            </div>
          </div>
        </div>
        )}

        {/* 3.5. 오프라인·폐쇄망 업무 PC용 Ed25519 Pro 인증키 (PC 웹 전용 · 무통신 로컬 검증) */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[13.5px] font-bold text-slate-900">
                🔑 오프라인 업무 PC용 Ed25519 Pro 인증키
              </span>
              {offlineStatus?.active ? (
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
                  {offlineStatus.inGrace ? '유예 기간 활성' : '로컬 Pro 활성'}
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full bg-slate-200/80 text-slate-600 text-[11px] font-semibold">
                  인터넷 무통신 · 최대 2대 · 만료+7일 유예
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setOfflineOpen((v) => !v)}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11.5px] font-semibold cursor-pointer"
            >
              {offlineOpen ? '접기' : offlineStatus?.active ? '인증키 관리' : '인증키 등록'}
            </button>
          </div>

          {offlineOpen && (
            <div className="pt-2 border-t border-slate-200 flex flex-col gap-2.5 text-[12px]">
              <p className="text-slate-600 leading-relaxed break-keep">
                오프라인 업무 PC에서도 <strong>서버 통신 0 bytes</strong>로 Ed25519 전자서명 인증키를 검증해 귀신 Pro 전 기능을 사용할 수 있습니다.
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-slate-200">
                <span className="text-slate-600">
                  이 PC 기기 코드:{' '}
                  <code className="font-mono font-bold text-slate-900">
                    {offlineStatus?.machineId || 'PC 엔진 연결 후 자동 표시'}
                  </code>
                </span>
                {offlineStatus?.machineId && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(offlineStatus.machineId || '');
                      setOfflineNotice('현재 PC 기기 코드를 복사했습니다. 발급 신청 시 이 코드를 전달해 주세요.');
                    }}
                    className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                  >
                    기기 코드 복사
                  </button>
                )}
              </div>

              {offlineStatus?.active ? (
                <div className="px-3 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-emerald-900 space-y-0.5">
                    <div className="font-bold">
                      ✅ 오프라인 Pro 활성 ({offlineStatus.holder || offlineStatus.licenseId || '정식 라이선스'})
                    </div>
                    <div className="text-[11px] text-emerald-700">
                      만료일: {offlineStatus.expiresAt ? offlineStatus.expiresAt.slice(0, 10) : '-'} · 최대 {offlineStatus.maxDevices || 2}대 · 만료 후 7일 유예
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={offlineBusy}
                    onClick={() => void handleDeactivateOfflineKey()}
                    className="px-2.5 py-1 rounded-md bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-[11.5px] font-semibold cursor-pointer"
                  >
                    인증키 해제
                  </button>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={offlineKeyInput}
                    onChange={(e) => setOfflineKeyInput(e.target.value)}
                    placeholder="GHOSTI-PRO-v1.eyJ... 형태의 오프라인 인증키 붙여넣기"
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-[12px] font-mono text-slate-900 outline-none focus:border-teal-600"
                  />
                  <button
                    type="button"
                    disabled={offlineBusy}
                    onClick={() => void handleActivateOfflineKey()}
                    className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-[12px] font-bold cursor-pointer whitespace-nowrap"
                  >
                    {offlineBusy ? '검증 중...' : '로컬 검증 · 등록'}
                  </button>
                </div>
              )}

              {offlineNotice && (
                <div className="text-[11.5px] font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg px-3 py-1.5">
                  {offlineNotice}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 4.5. 전자상거래법 대응 중도 해지·환불·원본 보존 투명 안내 */}
        <div className="px-4 py-3 rounded-xl bg-slate-50/90 border border-slate-200 text-[11.5px] text-slate-600 leading-relaxed space-y-1 break-keep">
          <div className="font-bold text-slate-800">🛡️ 안심 구독 · 환불 및 데이터 보존 안내</div>
          <div>
            • <strong>결제 후 7일 이내 미사용 시</strong> 원결제 수단으로 100% 즉시 취소·환불이 가능합니다.
          </div>
          <div>
            • <strong>사용 후 중도 해지 시</strong> 잔여 기간을 일할 계산해 환불해 드리며, <strong>원결제 수단 환불</strong> 또는 <strong>패밀리 코인 즉시 전환</strong> 중 원하시는 방식을 선택하실 수 있습니다.
          </div>
          <div>
            • 구독을 해지해도 핵심 평생 무료 기능과 내 PC·폰에 이미 저장된 원본 파일·변경 파일명은 <strong>100% 영구 보존</strong>됩니다.
          </div>
        </div>

        {/* 4. 하단 코인 지갑 요약 */}
        <div className="px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
          <div className="flex flex-wrap items-center gap-2 text-slate-600">
            <span className="font-semibold text-slate-900">
              보유 코인:{' '}
              {merlinAuth?.userId && merlinAuth.userId !== 'guest'
                ? `${(merlinAuth.coinBalance ?? 0).toLocaleString()} C`
                : '로그인 후 확인'}
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-slate-500">패밀리 앱 공통 결제 코인</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (!merlinAuth?.userId || merlinAuth.userId === 'guest') {
                  window.dispatchEvent(new CustomEvent('openLoginModal'));
                  return;
                }
                window.dispatchEvent(new CustomEvent('openPurchaseModal'));
              }}
              className="px-3 py-1.5 rounded-lg text-[12px] font-semibold bg-teal-600 hover:bg-teal-700 text-white cursor-pointer"
            >
              코인 충전
            </button>
            <button
              type="button"
              onClick={() => {
                if (!merlinAuth?.userId || merlinAuth.userId === 'guest') {
                  window.dispatchEvent(new CustomEvent('openLoginModal'));
                  return;
                }
                window.dispatchEvent(new CustomEvent('openGiftBoxModal'));
              }}
              className="px-3 py-1.5 rounded-lg text-[12px] font-medium border bg-white hover:bg-slate-100 border-slate-200 text-slate-700 cursor-pointer"
            >
              선물함
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
