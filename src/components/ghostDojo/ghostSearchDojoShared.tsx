import React, { useEffect, useState } from 'react';
import { copyTextSafeToClipboard } from '../../services/proFeatureGate';

export const GHOST_DOJO_STORAGE_KEY = 'ghosti_search_game_v2';
export const GHOST_DOJO_EVENT_NAME = 'ghosti_dojo_progress_updated';

export type GhostDojoStepId =
  | 'doc_search'
  | 'photo_natural'
  | 'photo_text'
  | 'video_text'
  | 'archive_extract'
  | 'archive_zip'
  | 'summon'
  | 'medium'
  | 'large'
  | 'ocr'
  | 'labeler';

export interface GhostDojoStepDef {
  id: 'doc_search' | 'photo_natural' | 'photo_text' | 'video_text';
  shortTitle: string;
  sampleQuery: string;
  targetSpace: 'vault' | 'gallery' | 'video';
  description: string;
}

export const GHOST_DOJO_STEPS: GhostDojoStepDef[] = [
  {
    id: 'doc_search',
    shortTitle: '문서 속 문장 검색',
    sampleQuery: '한일 LED 단가',
    targetSpace: 'vault',
    description: '정확한 명칭을 몰라도 "한일 LED 단가" 3단어만 치면 한일건재 공급단가 문서를 콕 집어냅니다.',
  },
  {
    id: 'photo_natural',
    shortTitle: '사진 자연어·인물 검색',
    sampleQuery: '아기 이유식 턱받이',
    targetSpace: 'gallery',
    description: '파일명을 몰라도 "아기 이유식 턱받이" 3단어만 치면 여러 아기 사진 중 그 순간 1장을 바로 찾습니다.',
  },
  {
    id: 'photo_text',
    shortTitle: '사진 속 글자 검색',
    sampleQuery: '버거 영수증 카드',
    targetSpace: 'gallery',
    description: '정확한 상호나 금액을 몰라도 "버거 영수증 카드"만 치면 수제버거 결제 영수증을 콕 찾아냅니다.',
  },
  {
    id: 'video_text',
    shortTitle: '동영상 속 텍스트 검색',
    sampleQuery: '프로그램 사용법 엑셀',
    targetSpace: 'video',
    description: '긴 영상을 돌려보지 않아도 "프로그램 사용법 엑셀"이 나오는 설명 장면(00:08)을 바로 찾아냅니다.',
  },
];

export type GhostDojoProgress = Partial<Record<GhostDojoStepId, boolean>>;

export function loadGhostDojoProgress(): GhostDojoProgress {
  try {
    if (typeof localStorage === 'undefined') return {};
    return JSON.parse(localStorage.getItem(GHOST_DOJO_STORAGE_KEY) || '{}') as GhostDojoProgress;
  } catch {
    return {};
  }
}

export function markGhostDojoStep(id: GhostDojoStepId): GhostDojoProgress {
  const prev = loadGhostDojoProgress();
  if (prev[id]) return prev;
  const next: GhostDojoProgress = { ...prev, [id]: true };
  try {
    localStorage.setItem(GHOST_DOJO_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(GHOST_DOJO_EVENT_NAME, { detail: { stepId: id } }));
    }
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel('ghosti_search_window_singleton_v1');
      bc.postMessage({ type: 'DOJO_STEP_DONE', stepId: id, ts: Date.now() });
      bc.close();
    }
  } catch {
    /* ignore */
  }
  return next;
}

export function resetGhostDojoProgress(): void {
  try {
    localStorage.removeItem(GHOST_DOJO_STORAGE_KEY);
  } catch {
    /* ignore */
  }
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(GHOST_DOJO_EVENT_NAME, { detail: { reset: true } }));
    }
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel('ghosti_search_window_singleton_v1');
      bc.postMessage({ type: 'DOJO_RESET', ts: Date.now() });
      bc.close();
    }
  } catch {
    /* ignore */
  }
}

interface GhostSearchDojoStampBoardProps {
  variant?: 'full' | 'compact';
  embeddedInCard?: boolean;
  locked?: boolean;
  collapsed?: boolean;
  onHeaderClick?: () => void;
  onRequestStagePreview?: (stage: 'small' | 'large') => void;
  onJumpToSearchTab?: () => void;
}

export const GhostSearchDojoStampBoard: React.FC<GhostSearchDojoStampBoardProps> = ({
  variant = 'full',
  embeddedInCard = false,
  locked = false,
  collapsed = false,
  onHeaderClick,
  onJumpToSearchTab,
}) => {
  const [progress, setProgress] = useState<GhostDojoProgress>(() => loadGhostDojoProgress());
  const [activeStepId, setActiveStepId] = useState<GhostDojoStepDef['id'] | null>(null);
  const [demoNotice, setDemoNotice] = useState<string | null>(null);

  useEffect(() => {
    if (locked) {
      setActiveStepId(null);
      setDemoNotice(null);
      setProgress({});
    } else {
      setProgress(loadGhostDojoProgress());
    }
  }, [locked]);

  useEffect(() => {
    const sync = () => setProgress(loadGhostDojoProgress());
    const onStorage = (e: StorageEvent) => {
      if (e.key === GHOST_DOJO_STORAGE_KEY || e.key === null) sync();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(GHOST_DOJO_EVENT_NAME, sync);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('ghosti_search_window_singleton_v1');
        bc.onmessage = (ev: MessageEvent) => {
          const msg = ev.data as { type?: string; stepId?: GhostDojoStepId } | null;
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'DOJO_STEP_DONE' && msg.stepId) {
            const prev = loadGhostDojoProgress();
            if (!prev[msg.stepId]) {
              const next = { ...prev, [msg.stepId]: true };
              try {
                localStorage.setItem(GHOST_DOJO_STORAGE_KEY, JSON.stringify(next));
              } catch {
                /* ignore */
              }
              setProgress(next);
            } else {
              sync();
            }
          } else if (msg.type === 'DOJO_RESET') {
            sync();
          }
        };
      }
    } catch {
      /* ignore */
    }

    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(GHOST_DOJO_EVENT_NAME, sync);
      try {
        bc?.close();
      } catch {
        /* ignore */
      }
    };
  }, []);

  const completedCount = GHOST_DOJO_STEPS.filter((s) => Boolean(progress[s.id])).length;
  const hasAnyCompleted = completedCount > 0;

  const handleStepClick = async (step: GhostDojoStepDef) => {
    if (locked) return;
    setActiveStepId(step.id);
    const next = markGhostDojoStep(step.id);
    setProgress(next);

    if (variant === 'full' && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ghosti_dojo_preview_search', {
          detail: {
            space: step.targetSpace,
            query: step.sampleQuery,
          },
        })
      );
      if (step.id === 'doc_search') {
        setDemoNotice('일부 단어만 친 "한일 LED 단가" 검색만으로 여러 견적서 중 한일건재 LED 모듈 공급단가(145,000원) 1건을 정확히 찾아냈습니다.');
      } else if (step.id === 'photo_natural') {
        setDemoNotice('여러 장의 아기 사진(걸음마·낮잠 등) 중에서도 "아기 + 이유식 + 턱받이"가 함께 담긴 순간 1장만 정확히 찾아냈습니다.');
      } else if (step.id === 'photo_text') {
        setDemoNotice('정확한 상호명("수제버거")이나 금액을 몰라도 "버거 + 영수증 + 카드"만으로 결제 영수증(38,500원) 1장을 정확히 찾아냈습니다.');
      } else if (step.id === 'video_text') {
        setDemoNotice('긴 업무 교육 영상 속에서 "프로그램 + 사용법 + 엑셀"이 나오는 00:08 시연 구간을 바로 찾아냈습니다.');
      }
      return;
    }

    await copyTextSafeToClipboard(step.sampleQuery);
    setDemoNotice(`"${step.sampleQuery}" 검색 예시를 체험했습니다. [귀신검색 열기]에서 직접 확인해 보세요!`);
  };

  const containerCls = embeddedInCard
    ? 'flex flex-col gap-3'
    : 'flex flex-col gap-3 p-5 rounded-2xl bg-white border border-slate-300 shadow-sm';

  return (
    <div className={containerCls}>
      <div
        role={onHeaderClick ? 'button' : undefined}
        tabIndex={onHeaderClick ? 0 : undefined}
        onClick={() => onHeaderClick?.()}
        onKeyDown={(e) => {
          if (onHeaderClick && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onHeaderClick();
          }
        }}
        className={`flex flex-wrap items-center justify-between gap-2 ${
          collapsed ? '' : 'pb-2.5 border-b border-slate-100'
        } ${onHeaderClick ? 'cursor-pointer select-none group' : ''}`}
      >
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            {onHeaderClick && (
              <span
                aria-hidden="true"
                className="text-[12px] text-slate-400 group-hover:text-teal-700 font-bold select-none transition-colors"
              >
                {collapsed ? '▸' : '▾'}
              </span>
            )}
            {variant !== 'compact' && (
              <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-900 text-white text-[11px] font-bold tracking-tight select-none">
                2단계
              </span>
            )}
            <h2
              className={
                variant === 'compact'
                  ? 'text-[14px] font-extrabold text-slate-900'
                  : 'text-[15.5px] font-extrabold text-slate-900 tracking-tight group-hover:text-teal-700 transition-colors'
              }
            >
              {variant === 'compact'
                ? '귀신검색창 핵심 기능 4단계 체험'
                : '귀신검색창 핵심 기능 4가지 직접 써보기'}
            </h2>
          </div>
          {variant === 'compact' && !collapsed && (
            <span className="text-[12.5px] text-slate-600">
              버튼을 눌러 각 기능을 바로 체험해 보세요.
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {locked ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-[11.5px] font-bold text-slate-500 select-none">
              <span>🔒</span>
              <span>1단계 완료 후 열림</span>
            </span>
          ) : (
            <span
              className={`text-[12px] font-bold select-none ${
                completedCount === 4 ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              {completedCount === 4 ? '✓ 4가지 모두 완료!' : `진행 ${completedCount}/4 완료`}
            </span>
          )}
          {onJumpToSearchTab && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onJumpToSearchTab();
              }}
              className="px-3 py-1.5 rounded-lg text-[12px] font-bold bg-teal-600 hover:bg-teal-500 text-white border-b-2 border-teal-800 shadow-2xs hover:-translate-y-0.5 active:translate-y-0 cursor-pointer transition-all"
            >
              귀신검색 열기 →
            </button>
          )}
          {!collapsed && !locked && hasAnyCompleted && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                resetGhostDojoProgress();
                setProgress({});
                setActiveStepId(null);
                setDemoNotice(null);
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(
                    new CustomEvent('ghosti_dojo_preview_search', {
                      detail: { space: 'gallery', query: '', reset: true },
                    })
                  );
                }
              }}
              className="px-2.5 py-1 rounded-md text-[11.5px] font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 hover:border-slate-400 shadow-2xs active:scale-95 transition-all cursor-pointer"
            >
              초기화
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {GHOST_DOJO_STEPS.map((s, idx) => {
              const done = !locked && Boolean(progress[s.id]);
              const isActive = !locked && activeStepId === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={locked}
                  aria-pressed={isActive}
                  onClick={() => void handleStepClick(s)}
                  className={`group text-left px-3.5 py-3 rounded-xl transition-all duration-150 flex flex-col justify-between gap-1.5 ${
                    locked
                      ? 'bg-slate-50/90 text-slate-400 border border-slate-200 cursor-not-allowed select-none opacity-65'
                      : isActive
                        ? 'bg-slate-900 text-white border-2 border-slate-900 shadow-md cursor-pointer'
                        : 'bg-white text-slate-800 border border-slate-300 border-b-[3px] border-b-slate-300 shadow-2xs hover:-translate-y-0.5 hover:shadow-md hover:border-teal-500 hover:border-b-teal-600 hover:bg-teal-50/70 active:translate-y-0 active:scale-[0.98] cursor-pointer'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 w-full">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold transition-colors ${
                          locked
                            ? 'bg-slate-200/80 text-slate-400'
                            : done
                              ? 'bg-emerald-500 text-white shadow-2xs'
                              : isActive
                                ? 'bg-teal-400 text-slate-950'
                                : 'bg-slate-100 border border-slate-300 text-slate-600 group-hover:border-teal-500 group-hover:bg-teal-100 group-hover:text-teal-900'
                        }`}
                      >
                        {done ? '✓' : idx + 1}
                      </span>
                      <span className="text-[13px] font-bold truncate">{s.shortTitle}</span>
                    </div>
                    {!locked && !isActive && (
                      <span
                        aria-hidden="true"
                        className="text-[14px] leading-none text-slate-400 group-hover:text-teal-600 group-hover:translate-x-0.5 transition-all shrink-0"
                      >
                        ›
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-[11.5px] leading-snug ${
                      locked
                        ? 'text-slate-400'
                        : isActive
                          ? 'text-slate-300'
                          : 'text-slate-500 group-hover:text-slate-700'
                    }`}
                  >
                    {s.description}
                  </span>
                </button>
              );
            })}
          </div>

          {demoNotice && (
            <div className="px-3.5 py-2.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-950 text-[12.5px] font-semibold flex items-center justify-between gap-2 cursor-default">
              <span>✓ {demoNotice}</span>
              <button
                type="button"
                onClick={() => setDemoNotice(null)}
                className="px-2 py-0.5 rounded bg-white/80 hover:bg-white border border-teal-200 text-[11px] text-teal-800 font-bold shrink-0 cursor-pointer"
              >
                닫기
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
