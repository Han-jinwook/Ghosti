import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useSaySeeStore } from '../store/useSaySeeStore';
import { useDashboardNavStore } from '../domains/shared/dashboardNavState';
import { MonsterStandardChatColumn } from './MonsterStandardChatColumn';

interface DockedMiniGhostiPanelProps {
  ghostSearchWindowStage?: string | null;
  mode?: 'workspace' | 'showroom';
  isPreLaunchView?: boolean;
  onEnterWorkspace?: () => void;
}

function resolveCurrentPageKey(
  activeLoungeType: string,
  desktopTab: string,
  mode: 'workspace' | 'showroom'
): 'showroom' | 'search' | 'shared' | 'sync' | 'work' {
  if (mode === 'showroom') return 'showroom';
  if (activeLoungeType === 'work') return 'work';
  if (desktopTab === 'sync') return 'sync';
  if (activeLoungeType === 'family' || activeLoungeType === 'club' || activeLoungeType === 'student') {
    return 'shared';
  }
  return 'search';
}

function resolveCurrentPageBadge(
  activeLoungeType: string,
  desktopTab: string,
  mode: 'workspace' | 'showroom'
): string {
  if (mode === 'showroom') return '👻 온보딩 체험관 도우미';
  if (activeLoungeType === 'work') return '💼 업무 공유 (S:) 도우미';
  if (desktopTab === 'sync') return '📱 내 기기 통합 도우미';
  if (activeLoungeType === 'family' || activeLoungeType === 'club' || activeLoungeType === 'student') {
    return '📸 사진 공유 도우미';
  }
  return '🔍 귀신검색 도우미';
}

export const DockedMiniGhostiPanel: React.FC<DockedMiniGhostiPanelProps> = ({
  ghostSearchWindowStage,
  mode = 'workspace',
  isPreLaunchView = false,
  onEnterWorkspace,
}) => {
  const {
    activeLoungeType,
    desktopTab,
    setActiveLoungeType,
    setDesktopTab,
    runTextQuery,
    setMobileTab,
  } = useSaySeeStore();
  const [isOpen, setIsOpen] = useState(false);

  // 1. 귀신비서 메인 탭 또는 독립 Ctrl+0 귀신검색창에서는 이미 본 채팅이 있거나 미니창이므로 비노출
  const isShowroom = mode === 'showroom';
  const isSecretaryMainTab = !isShowroom && activeLoungeType === 'personal' && desktopTab === 'trash';
  const shouldHideCompletely = Boolean(ghostSearchWindowStage) || isSecretaryMainTab;

  const handleOpen = () => {
    // [멀린님 확정]: 2~5페이지에서 도킹 고스티를 열어도 본문 가로 폭이 자동 조절되므로
    // 좌측 사이드 메뉴를 강제로 닫지 않고 그대로 유지한다.
    setIsOpen(true);
  };

  const handleClose = () => {
    setIsOpen(false);
  };

  // 귀신비서 메인 탭으로 이동 시 도킹 패널 자동 닫기
  useEffect(() => {
    if (shouldHideCompletely && isOpen) {
      setIsOpen(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldHideCompletely]);

  // 고스티가 대화를 통해 유저를 본 앱(귀신비서 등)으로 순간이동시킬 때 온보딩에서 자동 입장
  useEffect(() => {
    if (!isShowroom || !onEnterWorkspace) return;
    const onTeleport = () => {
      setIsOpen(false);
      onEnterWorkspace();
    };
    window.addEventListener('ghosti:teleport-to-workspace', onTeleport);
    return () => window.removeEventListener('ghosti:teleport-to-workspace', onTeleport);
  }, [isShowroom, onEnterWorkspace]);

  // ESC 키로 슬림 도킹 패널 빠르게 닫기
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (shouldHideCompletely) return null;

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={handleOpen}
        data-keep-dark="true"
        data-allow-secretary-jump="true"
        title="현재 화면에서 궁금한 점을 아기귀신 고스티에게 바로 물어보세요"
        className={`fixed bottom-5 right-5 z-50 ${
          isShowroom ? 'inline-flex' : 'hidden lg:inline-flex'
        } items-center gap-2.5 pl-2.5 pr-4 py-2 rounded-full bg-[#0F1B24]/95 hover:bg-[#132634] !text-white border border-teal-400/45 shadow-[0_8px_28px_rgba(13,148,136,0.28)] hover:shadow-[0_10px_32px_rgba(45,212,191,0.42)] transition-all duration-200 cursor-pointer group`}
      >
        <span className="relative flex h-8 w-8 items-center justify-center rounded-full bg-teal-400/20 border border-teal-300/40 shrink-0">
          <img
            src="/logo-symbol.png"
            alt="고스티"
            className="h-6 w-6 object-contain group-hover:scale-110 transition-transform"
          />
          <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-teal-400 ring-2 ring-[#0F1B24]" />
        </span>
        <span className="flex flex-col items-start leading-tight text-left">
          <span className="text-[11px] font-semibold !text-teal-300">아기귀신 고스티</span>
          <span className="text-[12.5px] font-bold !text-white">궁금한 점 물어보세요</span>
        </span>
      </button>
    );
  }

  const pageBadge = resolveCurrentPageBadge(activeLoungeType, desktopTab, mode);

  // 온보딩 쇼룸: 1280px+(xl)에서는 우측 336px 도킹, 1280px 미만에서는 찌그러짐 없는 우측 슬라이드 드로어(fixed)
  const panelPositionClass = isShowroom
    ? 'flex flex-col w-[336px] max-w-[92vw] shrink-0 h-screen fixed right-0 top-0 z-50 xl:sticky xl:right-auto xl:z-40 bg-[#0B141B] border-l border-teal-500/25 shadow-[-8px_0_24px_rgba(0,0,0,0.28)]'
    : 'hidden lg:flex flex-col w-[336px] shrink-0 h-screen sticky top-0 z-30 bg-[#0B141B] border-l border-teal-500/25 shadow-[-8px_0_24px_rgba(0,0,0,0.22)]';

  return (
    <aside
      data-keep-dark="true"
      data-allow-secretary-jump="true"
      aria-label="아기귀신 고스티 도킹 도우미"
      className={panelPositionClass}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0F1C26] border-b border-white/10 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-teal-500/15 border border-teal-400/30 text-[11px] font-bold text-teal-200 truncate">
            {pageBadge}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleClose}
            title="고스티 닫기 (ESC)"
            className="p-1 rounded-md text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <MonsterStandardChatColumn
          sourceTab="trash"
          ghostScope={isShowroom ? 'showroom' : 'page_dock'}
          currentPageKey={resolveCurrentPageKey(activeLoungeType, desktopTab, mode)}
          isPreLaunchView={isPreLaunchView}
          onEnterWorkspace={onEnterWorkspace}
          onHealthRecordAdded={() => {}}
          onJumpToSearch={(keyword) => {
            const cleanKw = (keyword || '').trim();
            setActiveLoungeType('personal');
            if (typeof window !== 'undefined' && window.innerWidth < 1024) {
              try {
                sessionStorage.setItem('ghosti_pending_mobile_explorer_query', cleanKw);
              } catch {
                /* ignore */
              }
              window.dispatchEvent(
                new CustomEvent('ghosti:open-mobile-explorer', {
                  detail: { query: cleanKw },
                })
              );
              return;
            }
            void runTextQuery(cleanKw);
            setDesktopTab('dashboard');
            setMobileTab('search');
          }}
        />
      </div>
    </aside>
  );
};
