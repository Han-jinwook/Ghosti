import React, { useEffect, useRef, useState } from 'react';
import { GhostiBrandLogo } from '../GhostiBrandLogo';
import { InstitutionalCertModal } from './InstitutionalCertModal';
import {
  SHOWROOM_BEFORE_AFTER_MENU_CASES,
  type ShortsItem,
} from './showroomDataAndUtils';

export interface ShowroomLowerSectionsProps {
  activeMainTab: 'home' | 'secretary' | 'search' | 'share' | 'paid';
  paidEntryType: 'pro' | 'b2b' | null;
  shortsList: ShortsItem[];
  activeShortsModal: ShortsItem | null;
  setActiveShortsModal: React.Dispatch<React.SetStateAction<ShortsItem | null>>;
  certModalOpen: boolean;
  setCertModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  institutionalCertOpen?: boolean;
  setInstitutionalCertOpen?: React.Dispatch<React.SetStateAction<boolean>>;
  isStoreAppMode: boolean;
  verifiedUserEmail: string;
  scrollToEmailBox: () => void;
  onSelectFreeTab: (tab: 'secretary' | 'search' | 'share') => void;
  launchAlertSlot?: React.ReactNode;
}

export const ShowroomLowerSections: React.FC<ShowroomLowerSectionsProps> = ({
  activeMainTab,
  paidEntryType,
  shortsList,
  activeShortsModal,
  setActiveShortsModal,
  certModalOpen,
  setCertModalOpen,
  institutionalCertOpen: externalInstitutionalCertOpen,
  setInstitutionalCertOpen: externalSetInstitutionalCertOpen,
  isStoreAppMode,
  verifiedUserEmail,
  scrollToEmailBox,
  onSelectFreeTab,
  launchAlertSlot,
}) => {
  // 마우스 뒤로가기(브라우저 Back) 및 ESC 키로 확인서/쇼츠 모달 즉시 닫기
  const [certCardExpanded, setCertCardExpanded] = useState(false);
  const [localInstitutionalCertOpen, setLocalInstitutionalCertOpen] = useState(false);
  const isInstOpen = externalInstitutionalCertOpen ?? localInstitutionalCertOpen;
  const setInstOpen = externalSetInstitutionalCertOpen ?? setLocalInstitutionalCertOpen;
  const pushedModalHistoryRef = useRef(false);
  const anyModalOpen = Boolean(certModalOpen || activeShortsModal);

  useEffect(() => {
    if (!anyModalOpen) return;
    if (!pushedModalHistoryRef.current) {
      try {
        window.history.pushState({ ...(window.history.state || {}), ghostiShowroomModal: true }, '');
        pushedModalHistoryRef.current = true;
      } catch {
        // ignore
      }
    }

    const handlePopState = () => {
      pushedModalHistoryRef.current = false;
      setCertModalOpen(false);
      setActiveShortsModal(null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pushedModalHistoryRef.current) {
          pushedModalHistoryRef.current = false;
          window.history.back();
        } else {
          setCertModalOpen(false);
          setActiveShortsModal(null);
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [anyModalOpen, setCertModalOpen, setActiveShortsModal]);

  const closeActiveModals = () => {
    if (pushedModalHistoryRef.current) {
      pushedModalHistoryRef.current = false;
      window.history.back();
    } else {
      setCertModalOpen(false);
      setActiveShortsModal(null);
    }
  };
  const paidMenuCases = SHOWROOM_BEFORE_AFTER_MENU_CASES.filter(
    (c) => c.id === 'device-pro' || c.id === 'work-share-s'
  );

  return (
    <>
      {/* 1) 유료 홍보 링크(?from=pro / ?from=b2b)로 유입된 경우에만 표시되는 확장 플랜 전용 탭 (무료 3대 탭의 체험·사례·영상은 상단 클리어파일 바인더로 통합 완료) */}
      {activeMainTab === 'paid' && !isStoreAppMode && (
        <section id="extensions" className="pb-7 px-4 sm:px-6 max-w-6xl mx-auto space-y-6">
          <div className="rounded-2xl bg-white border border-slate-300 shadow-md p-6 sm:p-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
              <div className="space-y-1">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[12px] font-semibold">
                  🔥 1차 선착순 100명 한정 — 1년 가격(39,000원)으로 10년(120개월) 귀신 Pro 보장
                </span>
                <h3 className="font-display text-xl sm:text-2xl font-bold text-slate-900 tracking-tight break-keep">
                  핵심 기능은 평생 무료 · 더 깊은 정리와 원본 통합이 필요할 때만 귀신 Pro
                </h3>
                <p className="text-[13px] text-slate-500 break-keep">
                  체험판 종료나 자동 결제 걱정 없이 1. 귀신비서 · 2. 귀신검색 · 3. 내 기기 통합 기본 · 4. 사진 공유를 평생 무료로 이용하세요.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectFreeTab('secretary')}
                className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-[12.5px] font-semibold cursor-pointer whitespace-nowrap"
              >
                무료 핵심 기능 먼저 체험하기 →
              </button>
            </div>

            <div className="grid grid-cols-1 gap-5">
              <div
                className="rounded-xl p-5 space-y-3 bg-blue-50/40 border-2 border-blue-600 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[15px] font-bold text-slate-900">👑 귀신 Pro (단일 구독 · 전 메뉴 Pro 해금)</span>
                  <span className="px-2.5 py-0.5 rounded-md bg-blue-600 text-white text-[12px] font-semibold whitespace-nowrap">
                    월 3,900원 · 연 39,000원 (1차 100명 10년 보장)
                  </span>
                </div>
                <div className="text-[16px] font-bold text-slate-900 break-keep">
                  대용량 영상·문서 정리, 사진·표 OCR 복사, 다기기 원본 백업·공유방 원본 동기화까지 한 번에
                </div>
                <p className="text-[13px] text-slate-600 leading-relaxed break-keep">
                  ① 1. 귀신비서 대용량·불량 동영상 &amp; 중복·구버전·깨진 문서 일괄 정리 · ② 2. 귀신검색 사진·표 OCR 복사/주입, 스캔 PDF 전수 OCR, 동영상 구간 자르기/자동 모자이크, 클라우드·NAS 통합 검색 · ③ 3. 내 기기 통합 다기기 무제한 연결, 타 기기 원본 끌어오기, 사진/4K 영상 직송, 오프라인 Ed25519 인증키 · ④ 4. 사진 공유 고화질 원본 저장 &amp; 자동 동기화를 모두 포함합니다. (텍스트 클립보드 7일 동기화는 평생 무료)
                </p>
                <p className="text-[12px] text-slate-500 break-keep">
                  구독을 해지해도 이미 정리·저장된 내 PC·폰 원본 파일과 변경된 파일명은 100% 그대로 보존됩니다.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
              {paidMenuCases.map((mc) => (
                <div key={mc.id} className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2">
                  <div className="text-[13.5px] font-bold text-slate-900 break-keep">{mc.title}</div>
                  <p className="text-[12.5px] text-slate-600 break-keep">{mc.hookLine}</p>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex flex-wrap gap-1.5 text-[11.5px] font-semibold text-slate-700">
                {['종단간 암호화 전송', '휴지통 복원 지원', '법인 세금계산서 발행', '(주)썬드림 고객지원'].map((badge) => (
                  <span key={badge} className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-300 whitespace-nowrap">
                    {badge}
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={scrollToEmailBox}
                className="px-5 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold text-[13.5px] cursor-pointer transition-colors"
              >
                {verifiedUserEmail ? '출시 알림 예약 완료' : '출시 알림 신청하고 30일 체험 받기'}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* 3) 공통 하단 좌·우 2분할 고정 배너: 푸터와 동일한 흰색(bg-white) 구역으로 본문 회색 영역과 완전 분리 */}
      <section id="security" className="mt-2 pt-8 pb-8 border-t border-slate-300 bg-white">
        <div className="px-4 sm:px-6 max-w-6xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* 좌측: 출시 알림 신청 (은은한 소프트 민트 틴트 카드) */}
            <div className="lg:col-span-6 rounded-2xl bg-gradient-to-br from-[#EFFBF8] to-[#E3F6F2] border border-[#9CDAD0] shadow-sm p-5 sm:p-6">
              {launchAlertSlot}
            </div>

            {/* 우측: 개인 · 기업 · 공공기관 무료 사용 확인서 (C: 맑은 시트러스 오렌지·피치 틴트 카드) */}
            <div className="lg:col-span-6 rounded-2xl bg-gradient-to-br from-[#FFF7ED] to-[#FFEDD5] border border-[#FDBA74] shadow-sm p-5 sm:p-6 flex flex-col space-y-3">
              <button
                type="button"
                onClick={() => setCertCardExpanded((prev) => !prev)}
                aria-expanded={certCardExpanded}
                className="w-full text-left flex items-start gap-2.5 cursor-pointer group"
              >
                <span className="mt-1 w-5 h-5 rounded-md bg-white/80 border border-[#FDBA74] text-[#9A3412] flex items-center justify-center text-[11px] font-bold shrink-0 group-hover:bg-white transition-colors">
                  {certCardExpanded ? '▾' : '▸'}
                </span>
                <div className="space-y-1.5 min-w-0 flex-1">
                  <span className="inline-flex items-center px-3 py-1 rounded-full bg-white/90 border border-[#FDBA74] text-[#9A3412] text-[12px] font-bold">
                    무료 사용 확인서
                  </span>
                  <h3 className="font-display text-lg sm:text-xl font-bold text-slate-900 leading-snug break-keep group-hover:text-[#9A3412] transition-colors">
                    개인 · 기업 · 공공기관 누구나 평생 무료
                  </h3>
                </div>
              </button>

              {certCardExpanded && (
                <div className="pl-7 space-y-4 pt-1">
                  <div className="flex items-start justify-between gap-4">
                    <p className="text-[12.5px] text-slate-700 break-keep leading-relaxed flex-1">
                      귀신비서·귀신검색·사진 공유는 내 기기 안에서만 직접 처리되어 일부 AI 처리 외 별도 서버 유지비가 많이 들지 않으므로, 개인·기업·공공기관 모두에게 평생 무료로 제공합니다.
                    </p>
                    <div
                      onClick={() => setCertModalOpen(true)}
                      className="hidden sm:block w-24 md:w-28 rounded-xl overflow-hidden border-2 border-[#FDBA74] shadow-xs cursor-pointer hover:border-[#FB923C] transition-all bg-white shrink-0"
                    >
                      <img
                        src="/showroom/certificates/ghosti_b2b_free_certificate.png?v=20261128"
                        alt="귀신같이 개인·기업·공공기관 무료 사용 확인서"
                        className="w-full h-auto object-contain"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setInstOpen(true)}
                      className="px-4 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold text-[13px] cursor-pointer transition-colors whitespace-nowrap shadow-xs"
                    >
                      🏢 기관·기업 무료 보증서 즉시 발급 (PDF)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCertModalOpen(true)}
                      className="px-4 py-2.5 rounded-lg bg-[#FED7AA] hover:bg-[#FDBA74] border border-[#FB923C] text-[#9A3412] font-semibold text-[13px] cursor-pointer transition-colors whitespace-nowrap shadow-2xs"
                    >
                      무료 사용 확인서 크게 보기
                    </button>
                    <a
                      href="/showroom/certificates/ghosti_b2b_free_certificate.html"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2.5 rounded-lg bg-white/95 hover:bg-white border border-[#FDBA74] text-slate-800 font-semibold text-[13px] transition-colors whitespace-nowrap"
                    >
                      인쇄 · PDF 저장 ↗
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-white py-6 px-4 sm:px-6 text-[12.5px] text-slate-600">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row items-center gap-3 text-center sm:text-left">
            <GhostiBrandLogo size="mobile" />
            <p className="text-slate-600 break-keep">
              (주)썬드림 · 상표출원 제40-2026-0229386호 · 기기 내 로컬 파일 보호 설계
            </p>
          </div>
          <span className="select-none text-slate-500">© 2026 (주)썬드림 · Sundreamer Studio. All rights reserved.</span>
        </div>
      </footer>

      {activeShortsModal && (
        <div
          className="fixed inset-0 z-[100] bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 pt-safe pb-safe"
          onClick={closeActiveModals}
        >
          <div
            className="relative flex flex-col gap-3 max-h-[94dvh] w-full max-w-[360px] sm:max-w-[448px] rounded-2xl bg-white border border-slate-300 p-3.5 sm:p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 상단 헤더 (영상 바깥 — 영상 화면 가림 0%) */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                {activeShortsModal.publishedAt && (
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold">
                    {activeShortsModal.publishedAt}
                  </span>
                )}
                {typeof activeShortsModal.views === 'number' && activeShortsModal.views > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-red-600 text-white text-[11px] font-bold">
                    🔥 {activeShortsModal.views.toLocaleString()}회 시청
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={closeActiveModals}
                aria-label="닫기"
                className="w-8 h-8 shrink-0 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center text-sm font-bold cursor-pointer transition-colors"
              >
                ✕
              </button>
            </div>

            {/* 중앙: 순수 영상 영역(오버레이 0%) + PC 전용 우측 액션 레일(유튜브 PC 쇼츠 스타일) */}
            <div className="flex items-end justify-center gap-3">
              <div
                data-keep-dark="true"
                className="relative aspect-[9/16] h-[66dvh] sm:h-[70dvh] max-h-[600px] w-full max-w-[340px] rounded-xl overflow-hidden bg-black border border-slate-200 shrink-0"
              >
                {activeShortsModal.youtubeId ? (
                  <iframe
                    src={`https://www.youtube.com/embed/${activeShortsModal.youtubeId}?autoplay=1&mute=0&loop=1&playlist=${activeShortsModal.youtubeId}&playsinline=1&rel=0&modestbranding=1`}
                    title={activeShortsModal.title}
                    className="w-full h-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                  />
                ) : activeShortsModal.videoUrl ? (
                  <video
                    src={activeShortsModal.videoUrl}
                    controls
                    autoPlay
                    playsInline
                    loop
                    className="w-full h-full object-cover"
                  />
                ) : null}
              </div>

              {/* PC 전용 우측 외부 액션 레일 (모바일에서는 hidden으로 순수 쇼츠 조회만 제공) */}
              {activeShortsModal.youtubeId && (
                <div className="hidden sm:flex flex-col items-center gap-3.5 pb-2 shrink-0">
                  <a
                    href={`https://www.youtube.com/shorts/${activeShortsModal.youtubeId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="유튜브에서 좋아요 누르기"
                    className="flex flex-col items-center gap-1 text-slate-700 hover:text-slate-950 transition-colors"
                  >
                    <span className="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200 flex items-center justify-center text-[18px]">
                      👍
                    </span>
                    <span className="text-[11.5px] font-semibold">
                      {(activeShortsModal.likes ?? 0).toLocaleString()}
                    </span>
                  </a>
                  <a
                    href={`https://www.youtube.com/shorts/${activeShortsModal.youtubeId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="유튜브에서 댓글 보기"
                    className="flex flex-col items-center gap-1 text-slate-700 hover:text-slate-950 transition-colors"
                  >
                    <span className="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200 flex items-center justify-center text-[17px]">
                      💬
                    </span>
                    <span className="text-[11.5px] font-semibold">
                      {(activeShortsModal.comments ?? 0).toLocaleString()}
                    </span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      const shareUrl = `https://www.youtube.com/shorts/${activeShortsModal.youtubeId}`;
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(shareUrl);
                      }
                      const el = document.getElementById('ghosti-shorts-share-label');
                      if (el) {
                        el.textContent = '복사됨!';
                        window.setTimeout(() => {
                          if (el) el.textContent = '공유';
                        }, 1800);
                      }
                    }}
                    title="유튜브 쇼츠 링크 복사"
                    className="flex flex-col items-center gap-1 text-slate-700 hover:text-slate-950 cursor-pointer transition-colors"
                  >
                    <span className="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200 flex items-center justify-center text-[17px]">
                      🔗
                    </span>
                    <span id="ghosti-shorts-share-label" className="text-[11.5px] font-semibold">
                      공유
                    </span>
                  </button>
                  <a
                    href={`https://www.youtube.com/shorts/${activeShortsModal.youtubeId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="유튜브 쇼츠에서 직접 보기"
                    className="flex flex-col items-center gap-1 text-slate-700 hover:text-red-600 transition-colors"
                  >
                    <span className="w-11 h-11 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center text-[14px] font-bold shadow-xs">
                      ▶
                    </span>
                    <span className="text-[10.5px] font-semibold">YouTube</span>
                  </a>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                closeActiveModals();
                setTimeout(() => scrollToEmailBox(), 80);
              }}
              className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-[13.5px] cursor-pointer transition-colors"
            >
              {verifiedUserEmail ? '✓ 출시 알림 예약됨 (다른 기능 둘러보기)' : '출시 알림 신청하기'}
            </button>
          </div>
        </div>
      )}

      {certModalOpen && (
        <div
          className="fixed inset-0 z-[110] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 pt-safe pb-safe"
          onClick={closeActiveModals}
        >
          <div
            className="relative max-w-2xl w-full max-h-[92dvh] overflow-y-auto rounded-2xl bg-white border border-slate-300 p-4 sm:p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-900 font-semibold text-sm sm:text-base min-w-0 break-keep">
                개인 · 기업 · 공공기관 무료 사용 확인서
              </span>
              <button
                type="button"
                onClick={closeActiveModals}
                className="w-8 h-8 shrink-0 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="rounded-xl overflow-hidden border border-slate-200 bg-white">
              <img
                src="/showroom/certificates/ghosti_b2b_free_certificate.png?v=20261128"
                alt="귀신같이 개인·기업·공공기관 무료 사용 확인서"
                className="w-full h-auto object-contain"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <a
                href="/showroom/certificates/ghosti_b2b_free_certificate.html"
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold text-[13px] transition-colors"
              >
                인쇄 · PDF 저장용 페이지 열기 ↗
              </a>
              <button
                type="button"
                onClick={closeActiveModals}
                className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-medium text-[13px] cursor-pointer transition-colors"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      <InstitutionalCertModal isOpen={isInstOpen} onClose={() => setInstOpen(false)} />
    </>
  );
};
