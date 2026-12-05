import React, { useEffect, useState } from 'react';
import { useSaySeeStore } from '../../store/useSaySeeStore';
import type { PhotoItem, TrashCategory } from '../../types/saysee';
import {
  PC_OPTICAL_AUDIT_EVENT,
  PHOTO_CLEANUP_KEPT_EVENT,
  auditRealPcPhotosAndCluster,
  computeLocalPhotoCleanupSummary,
  formatPhotoElapsedFactKo,
  isPcOpticalAuditInProgress,
  isRecentWithin30Days,
  isRemoteOrSharedPhotoItem,
  isShowroomSamplePhotoName,
  matchesPhotoTrashTab,
  shouldAutoSelectTrashPhoto,
  type MemoAgeFilter,
} from '../../services/mobilePhotoPicker';
import {
  PHOTO_CLEANUP_LEDGER_EVENT,
  collectCrossDeviceTierATrashPhotoIds,
  loadLocalPhotoCleanupLedger,
  loadRemotePhotoCleanupLedger,
  setMobilePostSyncMode,
  type MobilePostSyncMode,
} from '../../services/photoCleanupLedger';
import {
  zCoreBridge,
  getZCoreUrl,
  hasActiveGhostiLoginSession,
} from '../../services/zCoreBridge';
import {
  classifyVideoCleanupCandidates,
  clearAllKeptVideoIds,
  countKeptVideoCandidates,
  markVideosAsKept,
  unmarkVideosFromKept,
  type VideoCleanupCandidate,
} from '../../services/videoCleanupClassifier';
import {
  classifyDocumentCleanupCandidates,
  clearAllKeptDocIds,
  countKeptDocCandidates,
  markDocsAsKept,
  unmarkDocsFromKept,
  type DocumentCleanupCandidate,
} from '../../services/documentCleanupClassifier';
import { getEffectiveProAccessStatus } from '../../services/proFeatureGate';
import {
  clearAllPhotoCleanupKeptKeys,
  countCleanupKeptPhotos,
} from '../../services/mobilePhotoPicker';
import { requestQuarantineOp } from '../../store/slices/storeSharedRefs';
import { wasLastPhotoDatasetFetchOk } from '../../services/aiEngine';
import { BrowserSpeedBoostCard } from './BrowserSpeedBoostCard';
import {
  isCapacitorIosRuntime,
  isCapacitorNativeMobileRuntime,
  openNativeAppPermissionSettings,
} from '../../services/ghostiMobileCareBridge';
import { MonsterStandardChatColumn } from '../MonsterStandardChatColumn';
import { MonsterInteractiveCardView } from '../MonsterInteractiveCards';
import { SilentIndexingStatusBar } from '../SilentIndexingStatusBar';
import { silentIndexingBrake } from '../../services/silentIndexingBrake';
import { PassportRegistrationPanel } from '../PassportRegistrationPanel';
import { GhostSecretaryFirstGuard } from '../GhostSecretaryFirstGuard';
import { openRealGhostSearchWindowViaDaemon } from '../ghostDojo/GhostSearchTrainingPage';
import {
  getSharedMonsterChatState,
  subscribeSharedMonsterChat,
  setSharedMonsterMessages,
  setSharedMonsterLiteracyLevel,
  type MonsterChatMessage,
  type MonsterLiteracyLevel,
} from '../../services/monsterChatRouter';
import {
  PASSPORT_REG_OPEN_EVENT,
  PASSPORT_REG_STATE_EVENT,
  SECRETARY_SUBTAB_EVENT,
  SECRETARY_PROJECTED_CARD_EVENT,
  consumePendingPassportOpen,
  getConfirmedFamilyPassportViews,
  getConfirmedSelfPassportView,
  getSavedSecretarySubTab,
  loadPassportRegState,
  resolveStageProjectionSubTab,
  savePassportPanelMode,
  switchSecretarySubTab,
  type SecretaryWorkspaceSubTab,
} from '../../services/passportRegistrationFlow';

class SecretarySubPanelErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render(): React.ReactNode {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

type PcCareSubCategory = 'speed' | 'security' | 'storage' | 'desktop';

const PC_CARE_SUB_TABS_4: Array<{
  key: PcCareSubCategory;
  title: string;
  subtitle: string;
}> = [
  { key: 'speed', title: '① 속도 높이기', subtitle: '메모리 · CPU · 자동실행' },
  { key: 'security', title: '② 광고 · 보안앱', subtitle: '보안앱 절전 · 기본 백신' },
  { key: 'storage', title: '③ 용량 · 묵은 앱', subtitle: '임시캐시 · 안 쓰는 앱' },
  { key: 'desktop', title: '④ 바탕화면 정돈', subtitle: '방치 파일 체크 정리' },
];

function resolvePcCareSubCategory(
  cardKind?: string | null,
  hasHealthRecord = false
): PcCareSubCategory {
  if (
    cardKind === 'SECURITY_SLEEP_RESULT_CARD' ||
    cardKind === 'BOOT_CARE_PREVIEW_GATE' ||
    cardKind === 'DEFENDER_GUARD_CARD'
  ) {
    return 'security';
  }
  if (
    cardKind === 'DEEP_UNINSTALL_GATE' ||
    cardKind === 'INSTALLED_APPS_CARD' ||
    cardKind === 'AGENT_CARE_BATCH_CARD'
  ) {
    return 'storage';
  }
  if (cardKind === 'CLEANUP_PREVIEW_GATE' || cardKind === 'DESKTOP_SHORTCUT_GATE') {
    return 'desktop';
  }
  if (hasHealthRecord && !cardKind) {
    return 'security';
  }
  return 'speed';
}

const PcCareFourSubTabsSection: React.FC<{
  isDesktopWebMode: boolean;
  zConnected: boolean;
  sharedMessages: MonsterChatMessage[];
  projectedPcCareMsg: MonsterChatMessage | null;
  dismissedProjectedIds: Set<string>;
  externalSelectedCat: PcCareSubCategory | null;
  externalCatTick: number;
  renderProjectedStagePanel: (msg: MonsterChatMessage, badgeTitle: string) => React.ReactNode;
}> = React.memo(
  ({
    isDesktopWebMode,
    zConnected,
    sharedMessages,
    projectedPcCareMsg,
    dismissedProjectedIds,
    externalSelectedCat,
    externalCatTick,
    renderProjectedStagePanel,
  }) => {
    const [activePcCareCat, setActivePcCareCat] = useState<PcCareSubCategory>('speed');

    useEffect(() => {
      if (externalSelectedCat) {
        setActivePcCareCat(externalSelectedCat);
      }
    }, [externalSelectedCat, externalCatTick]);

    useEffect(() => {
      const onSelectCat = (e: Event) => {
        const cat = (e as CustomEvent<{ cat?: PcCareSubCategory }>).detail?.cat;
        if (cat) setActivePcCareCat(cat);
      };
      window.addEventListener('ghosti_select_pc_care_cat', onSelectCat);
      return () => window.removeEventListener('ghosti_select_pc_care_cat', onSelectCat);
    }, []);

    const catProjectedMsg = React.useMemo(() => {
      // [전체 한 번에 점검](AGENT_CARE_BATCH_CARD)이 방금 실행된 경우 어느 폴더 탭에 있든 즉시 'PC 4대 종합 점검' 결과 투사
      if (
        projectedPcCareMsg &&
        !dismissedProjectedIds.has(projectedPcCareMsg.id) &&
        (projectedPcCareMsg.cardKind === 'AGENT_CARE_BATCH_CARD' ||
          resolvePcCareSubCategory(
            projectedPcCareMsg.cardKind,
            Boolean(projectedPcCareMsg.healthRecordIssued)
          ) === activePcCareCat)
      ) {
        return projectedPcCareMsg;
      }
      for (let i = sharedMessages.length - 1; i >= 0; i--) {
        const m = sharedMessages[i];
        if (!m || m.role === 'user') continue;
        if (resolveStageProjectionSubTab(m.cardKind, Boolean(m.healthRecordIssued)) !== 'pc_care') {
          continue;
        }
        if (resolvePcCareSubCategory(m.cardKind, Boolean(m.healthRecordIssued)) === activePcCareCat) {
          return dismissedProjectedIds.has(m.id) ? null : m;
        }
      }
      return null;
    }, [projectedPcCareMsg, sharedMessages, activePcCareCat, dismissedProjectedIds]);

    const hasResultByCat = React.useMemo(() => {
      const map: Record<PcCareSubCategory, boolean> = {
        speed: false,
        security: false,
        storage: false,
        desktop: false,
      };
      for (const m of sharedMessages) {
        if (!m || m.role === 'user' || dismissedProjectedIds.has(m.id)) continue;
        if (resolveStageProjectionSubTab(m.cardKind, Boolean(m.healthRecordIssued)) !== 'pc_care') {
          continue;
        }
        map[resolvePcCareSubCategory(m.cardKind, Boolean(m.healthRecordIssued))] = true;
      }
      return map;
    }, [sharedMessages, dismissedProjectedIds]);

    const activeMeta =
      PC_CARE_SUB_TABS_4.find((t) => t.key === activePcCareCat) || PC_CARE_SUB_TABS_4[0];

    const tossToChat = React.useCallback((query: string) => {
      window.dispatchEvent(new CustomEvent('ghosti_toss_to_monster_chat', { detail: { query } }));
    }, []);

    return (
      <section
        data-allow-secretary-jump="true"
        aria-label="PC 손보기 4대 점검"
        className="flex flex-col"
      >
        {/* 온보딩 쇼룸과 동일한 4대 폴더형 하위 탭 */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {PC_CARE_SUB_TABS_4.map((tab) => {
            const isSelected = activePcCareCat === tab.key;
            const hasResult = hasResultByCat[tab.key];
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActivePcCareCat(tab.key)}
                className={`relative text-left px-3.5 py-2.5 rounded-t-xl border transition-colors cursor-pointer focus:outline-none ${
                  isSelected
                    ? 'bg-white border-2 border-orange-500 border-b-white z-10 -mb-[2px] shadow-2xs'
                    : 'bg-slate-50/90 hover:bg-white border-slate-200 text-slate-600 rounded-xl mb-1.5'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`text-[13px] font-bold truncate ${
                      isSelected ? 'text-orange-600' : 'text-slate-800'
                    }`}
                  >
                    {tab.title}
                  </span>
                  {hasResult && (
                    <span className="px-1.5 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-[10px] font-bold shrink-0">
                      결과
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 truncate">{tab.subtitle}</div>
              </button>
            );
          })}
        </div>

        {/* 선택된 하위 탭 본문 박스 (온보딩 폴더 연결 스타일) */}
        <div className="p-4 sm:p-5 rounded-b-xl rounded-tr-xl bg-white border-2 border-orange-500/85 shadow-xs flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" />
              <span className="text-[14px] font-bold text-slate-900">{activeMeta.title}</span>
              <span className="text-[12px] text-slate-500">{activeMeta.subtitle}</span>
            </div>
            <button
              type="button"
              data-keep-dark="true"
              onClick={() => {
                const allQuery =
                  activePcCareCat === 'speed'
                    ? '내 PC 속도 원인이랑 시작프로그램 전체 점검해줘'
                    : activePcCareCat === 'security'
                    ? '은행·관공서 보안프로그램 자동 절전 설정하고 기본 백신 상태도 확인해줘'
                    : activePcCareCat === 'storage'
                    ? '설치된 프로그램이랑 안 쓰는 백신·묵은 앱 전체 점검해줘'
                    : '어지러운 바탕화면에 쌓인 임시·설치파일 전체 정돈 후보 보여줘';
                tossToChat(allQuery);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0f1b33] hover:bg-[#172848] border border-teal-400/55 text-white text-[11.5px] font-semibold transition cursor-pointer shrink-0 shadow-xs"
            >
              <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-full bg-teal-400/25 text-teal-100 text-[10px] font-extrabold shrink-0">
                전체
              </span>
              <span className="text-white">전체 한 번에 점검</span>
            </button>
          </div>

          {isDesktopWebMode && !zConnected && (
            <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[12.5px] text-amber-900 font-medium break-keep">
              오른쪽 고스티 대화창에서 내 컴퓨터를 연결하면 실제 PC 상태 진단과 손보기를 바로 실행할 수 있습니다.
            </div>
          )}

          {/* 해당 카테고리의 고스티 실행 결과 카드 */}
          {catProjectedMsg &&
            renderProjectedStagePanel(
              catProjectedMsg,
              catProjectedMsg.cardKind === 'AGENT_CARE_BATCH_CARD' ? 'PC 4대 종합 점검' : activeMeta.title
            )}

          {/* 카테고리별 빠른 실행 액션 (작업·결과 화면이 열려 있을 때는 숨겨 화면 집중도 유지) */}
          {!catProjectedMsg && activePcCareCat === 'speed' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12.5px]">
              <BrowserSpeedBoostCard zConnected={zConnected} />

              <div className="text-left p-4 rounded-xl bg-indigo-50/45 border border-indigo-200/75 flex flex-col justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <span className="font-bold text-indigo-950 text-[13.5px]">
                    ⚡ CPU · 메모리 속도 원인 진단
                  </span>
                  <span className="text-slate-600 leading-relaxed text-[12px]">
                    현재 CPU·메모리 점유율과 속도를 잡아먹는 상주 앱을 실측 분석합니다.
                  </span>
                </div>
                <button
                  type="button"
                  data-keep-dark="true"
                  onClick={() =>
                    tossToChat('요즘 컴퓨터가 좀 느린데 내 사양이랑 누가 속도 잡아먹는지 분석해줘')
                  }
                  className="inline-flex self-start items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0f1b33] hover:bg-[#172848] border border-teal-400/50 text-white font-semibold text-[11.5px] transition cursor-pointer shadow-xs"
                >
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-teal-400/25 text-teal-100 text-[10px] font-extrabold shrink-0">
                    1
                  </span>
                  <span>속도 원인 진단하기</span>
                </button>
              </div>

              <div className="text-left p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <span className="font-bold text-slate-900 text-[13.5px]">
                    🚀 부팅 시작프로그램 관리
                  </span>
                  <span className="text-slate-600 leading-relaxed text-[12px]">
                    컴퓨터를 켤 때 자동으로 실행되는 프로그램을 스위치로 켜고 끕니다.
                  </span>
                </div>
                <button
                  type="button"
                  data-keep-dark="true"
                  onClick={() => tossToChat('부팅할 때 켜지는 시작프로그램 목록 보여줘')}
                  className="inline-flex self-start items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0f1b33] hover:bg-[#172848] border border-teal-400/50 text-white font-semibold text-[11.5px] transition cursor-pointer shadow-xs"
                >
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-teal-400/25 text-teal-100 text-[10px] font-extrabold shrink-0">
                    2
                  </span>
                  <span>시작프로그램 보기</span>
                </button>
              </div>
            </div>
          )}

          {!catProjectedMsg && activePcCareCat === 'security' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12.5px]">
              <div className="p-4 rounded-xl bg-teal-50/45 border border-teal-200/75 flex flex-col justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <span className="font-bold text-teal-950 text-[13.5px]">
                    🏦 은행·관공서 보안앱 절전
                  </span>
                  <span className="text-slate-600 leading-relaxed text-[12px]">
                    평소에는 보안모듈을 절전 상태로 두고, 은행·관공서 이용 시에만 즉시 다시 깨웁니다.
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-keep-dark="true"
                    onClick={() =>
                      tossToChat('안 쓰는 은행·관공서 보안프로그램 자동 절전 설정해줘')
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0f1b33] hover:bg-[#172848] border border-teal-400/50 text-white font-semibold text-[11.5px] transition cursor-pointer shadow-xs"
                  >
                    <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-teal-400/25 text-teal-100 text-[10px] font-extrabold shrink-0">
                      1
                    </span>
                    <span>보안앱 절전</span>
                  </button>
                  <button
                    type="button"
                    data-keep-dark="true"
                    onClick={() => tossToChat('절전해 둔 보안프로그램 다시 깨워줘')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0f1b33] hover:bg-[#172848] border border-teal-400/50 text-white font-semibold text-[11.5px] transition cursor-pointer shadow-xs"
                  >
                    <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-teal-400/25 text-teal-100 text-[10px] font-extrabold shrink-0">
                      2
                    </span>
                    <span>다시 깨우기</span>
                  </button>
                </div>
              </div>

              <div className="text-left p-4 rounded-xl bg-sky-50/45 border border-sky-200/75 flex flex-col justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <span className="font-bold text-sky-950 text-[13.5px]">
                    🛡️ Windows 기본 백신 점검
                  </span>
                  <span className="text-slate-600 leading-relaxed text-[12px]">
                    별도 광고형 백신 없이 Windows 기본 보안 엔진으로 시스템 상태를 점검합니다.
                  </span>
                </div>
                <button
                  type="button"
                  data-keep-dark="true"
                  onClick={() => tossToChat('윈도우 순정 백신으로 빠른 바이러스 검사 실행해줘')}
                  className="inline-flex self-start items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0f1b33] hover:bg-[#172848] border border-teal-400/50 text-white font-semibold text-[11.5px] transition cursor-pointer shadow-xs"
                >
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-teal-400/25 text-teal-100 text-[10px] font-extrabold shrink-0">
                    3
                  </span>
                  <span>빠른 백신 검사</span>
                </button>
              </div>
            </div>
          )}

          {!catProjectedMsg && activePcCareCat === 'storage' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12.5px]">
              <div className="text-left p-4 rounded-xl bg-rose-50/45 border border-rose-200/75 flex flex-col justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <span className="font-bold text-rose-950 text-[13.5px]">
                    🧹 안 쓰는 프로그램 · 백신 심층 제거
                  </span>
                  <span className="text-slate-600 leading-relaxed text-[12px]">
                    V3·알약 등 안 쓰는 백신이나 묵은 프로그램을 공식 제거창과 잔여 파일 점검으로 정리합니다.
                  </span>
                </div>
                <button
                  type="button"
                  data-keep-dark="true"
                  onClick={() => tossToChat('안 쓰는 프로그램이나 백신 심층 제거 점검해줘')}
                  className="inline-flex self-start items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0f1b33] hover:bg-[#172848] border border-teal-400/50 text-white font-semibold text-[11.5px] transition cursor-pointer shadow-xs"
                >
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-teal-400/25 text-teal-100 text-[10px] font-extrabold shrink-0">
                    1
                  </span>
                  <span>프로그램 정리 확인하기</span>
                </button>
              </div>

              <div className="text-left p-4 rounded-xl bg-amber-50/45 border border-amber-200/75 flex flex-col justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <span className="font-bold text-amber-950 text-[13.5px]">
                    📦 설치된 프로그램 · 용량 확인
                  </span>
                  <span className="text-slate-600 leading-relaxed text-[12px]">
                    내 PC에 설치된 전체 앱 목록과 오래 안 쓴 프로그램을 한눈에 점검합니다.
                  </span>
                </div>
                <button
                  type="button"
                  data-keep-dark="true"
                  onClick={() => tossToChat('설치된 프로그램 목록 보여줘')}
                  className="inline-flex self-start items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0f1b33] hover:bg-[#172848] border border-teal-400/50 text-white font-semibold text-[11.5px] transition cursor-pointer shadow-xs"
                >
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-teal-400/25 text-teal-100 text-[10px] font-extrabold shrink-0">
                    2
                  </span>
                  <span>설치 앱 목록 보기</span>
                </button>
              </div>
            </div>
          )}

          {!catProjectedMsg && activePcCareCat === 'desktop' && (
            <div className="grid grid-cols-1 gap-3 text-[12.5px]">
              <div className="text-left p-4 rounded-xl bg-emerald-50/45 border border-emerald-200/75 flex flex-col justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <span className="font-bold text-emerald-950 text-[13.5px]">
                    🗂️ 바탕화면 · 임시파일 정돈
                  </span>
                  <span className="text-slate-600 leading-relaxed text-[12px]">
                    바탕화면에 어지럽게 흩어진 설치파일·임시파일과 브라우저 캐시 정리 대상을 찾아 체크 후 정리합니다.
                  </span>
                </div>
                <button
                  type="button"
                  data-keep-dark="true"
                  onClick={() =>
                    tossToChat('어지러운 바탕화면에 쌓인 임시·설치파일 깔끔하게 정돈해줘')
                  }
                  className="inline-flex self-start items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0f1b33] hover:bg-[#172848] border border-teal-400/50 text-white font-semibold text-[11.5px] transition cursor-pointer shadow-xs"
                >
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-teal-400/25 text-teal-100 text-[10px] font-extrabold shrink-0">
                    1
                  </span>
                  <span>정돈 후보 확인하기</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    );
  }
);

const TRASH_TABS_6: {
  key: 'screenshot' | 'memo' | 'blurry' | 'duplicate' | 'video' | 'doc_clean';
  stepNum: string;
  title: string;
  shortTitle: string;
  shortBadge: string;
  subtitle: string;
  isProExecution?: boolean;
}[] = [
  {
    key: 'screenshot',
    stepNum: '1',
    title: '스크린샷',
    shortTitle: '스크린샷',
    shortBadge: '스크린샷',
    subtitle: '문자·쇼핑·화면 캡처 정리',
  },
  {
    key: 'memo',
    stepNum: '2',
    title: '오래된 메모 · 임시사진',
    shortTitle: '오래된 메모 · 임시사진',
    shortBadge: '임시사진',
    subtitle: '주차·송장·영수증 1년+ 기본',
  },
  {
    key: 'blurry',
    stepNum: '3',
    title: '흔들림 · 오촬영',
    shortTitle: '흔들림 · 오촬영',
    shortBadge: '흔들림·오촬영',
    subtitle: '초점 나감·흔들림·검은 화면',
  },
  {
    key: 'duplicate',
    stepNum: '4',
    title: '중복 · 연사',
    shortTitle: '중복 · 연사',
    shortBadge: '중복·연사',
    subtitle: '연사 중 베스트 1장만 보존',
  },
  {
    key: 'video',
    stepNum: '5',
    title: '대용량·불량 동영상',
    shortTitle: '대용량·불량 동영상',
    shortBadge: '동영상 정리',
    subtitle: '2초↓·480p↓·500MB↑·손상',
    isProExecution: true,
  },
  {
    key: 'doc_clean',
    stepNum: '6',
    title: '중복·구버전·깨진 문서',
    shortTitle: '중복·구버전·깨진 문서',
    shortBadge: '문서 정리',
    subtitle: '중복·0바이트·최종 구버전',
    isProExecution: true,
  },
];

const FALLBACK_SAMPLE_TRASH_ITEMS: Record<
  'duplicate' | 'memo' | 'screenshot' | 'blurry',
  PhotoItem[]
> = {
  duplicate: [],
  memo: [],
  screenshot: [],
  blurry: [],
};

const fmtMB = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function matchesTrashTab(photo: PhotoItem, tabKey: string): boolean {
  return matchesPhotoTrashTab(photo, tabKey);
}

export const Stage1MinimalCarePreview: React.FC = () => {
  const {
    layout,
    photos,
    videoSceneItems,
    localDocuments,
    deviceEntitlement,
    duplicateGroups,
    selectedTrashIds,
    activeTrashCategoryFilter,
    setActiveTrashCategoryFilter,
    toggleTrashSelection,
    selectAllTrashInFilter,
    clearTrashSelection,
    pickBestInDuplicateGroup,
    moveSelectedToQuarantine,
    restoreFromQuarantine,
    quarantineMoving,
    quarantineOpKind,
    quarantineRestoreScope,
    quarantineRestoringIds,
    setSelectedPhoto,
    lastUndoBatch,
    lastQuarantineToast,
    undoLastQuarantine,
    dismissUndoBatch,
    setDesktopTab,
    setMobileTab,
    runTextQuery,
    initialized,
    initializing,
    isStoreAppMode,
    mobileGalleryScanning,
    mobileGalleryPermissionDenied,
    mobileGalleryLimitedAccess,
    syncMobileNativeGalleryAuto,
    pendingReturnShareRoom,
    returnToSharedRoomAndOpenUpload,
  } = useSaySeeStore();

  const faceClusters = useSaySeeStore((s) => s.faceClusters);
  const isMobileOrStoreView = Boolean(isStoreAppMode || layout === 'mobile');
  const [activeSubTab, setActiveSubTab] = useState<SecretaryWorkspaceSubTab>(() => {
    const pendingPassport = consumePendingPassportOpen();
    if (pendingPassport) {
      savePassportPanelMode(pendingPassport);
      return 'face_keys';
    }
    return getSavedSecretarySubTab(isMobileOrStoreView);
  });
  const [faceRegTick, setFaceRegTick] = useState<number>(0);
  const [sharedChatSnap, setSharedChatSnap] = useState<{
    messages: MonsterChatMessage[];
    literacyLevel: MonsterLiteracyLevel;
  }>(() => {
    const s = getSharedMonsterChatState();
    return { messages: s.messages, literacyLevel: s.literacyLevel };
  });
  const [focusedProjectedByTab, setFocusedProjectedByTab] = useState<{
    pc_care?: string;
    restore?: string;
  }>({});
  const [externalPcCareCat, setExternalPcCareCat] = useState<{
    cat: PcCareSubCategory | null;
    tick: number;
  }>({ cat: null, tick: 0 });
  const [dismissedProjectedIds, setDismissedProjectedIds] = useState<Set<string>>(() => new Set());
  const [stageActionToast, setStageActionToast] = useState<string | null>(null);
  const lastStageTikiRef = React.useRef<{ text: string; at: number }>({ text: '', at: 0 });

  useEffect(() => {
    return subscribeSharedMonsterChat(() => {
      const s = getSharedMonsterChatState();
      setSharedChatSnap({ messages: s.messages, literacyLevel: s.literacyLevel });
    });
  }, []);

  useEffect(() => {
    const onProjectedCard = (e: Event) => {
      const detail = (e as CustomEvent<{ messageId?: string; tab?: 'pc_care' | 'restore' }>).detail;
      if (!detail?.messageId || !detail?.tab) return;
      setFocusedProjectedByTab((prev) => ({ ...prev, [detail.tab!]: detail.messageId }));
      if (detail.tab === 'pc_care') {
        const targetMsg = getSharedMonsterChatState().messages.find(
          (m) => m.id === detail.messageId
        );
        if (targetMsg) {
          setExternalPcCareCat((prev) => ({
            cat: resolvePcCareSubCategory(targetMsg.cardKind, Boolean(targetMsg.healthRecordIssued)),
            tick: prev.tick + 1,
          }));
        }
      }
      setDismissedProjectedIds((prev) => {
        if (!prev.has(detail.messageId!)) return prev;
        const next = new Set(prev);
        next.delete(detail.messageId!);
        return next;
      });
    };
    window.addEventListener(SECRETARY_PROJECTED_CARD_EVENT, onProjectedCard);
    return () => window.removeEventListener(SECRETARY_PROJECTED_CARD_EVENT, onProjectedCard);
  }, []);

  useEffect(() => {
    if (!stageActionToast) return;
    const t = window.setTimeout(() => setStageActionToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [stageActionToast]);

  const resolveActiveProjectedMessage = React.useCallback(
    (tab: 'pc_care' | 'restore'): MonsterChatMessage | null => {
      if (isMobileOrStoreView) return null;
      const focusedId = focusedProjectedByTab[tab];
      if (focusedId && !dismissedProjectedIds.has(focusedId)) {
        const found = sharedChatSnap.messages.find(
          (m) =>
            m.id === focusedId &&
            resolveStageProjectionSubTab(m.cardKind, Boolean(m.healthRecordIssued)) === tab
        );
        if (found) return found;
      }
      for (let i = sharedChatSnap.messages.length - 1; i >= 0; i--) {
        const m = sharedChatSnap.messages[i];
        if (!m || m.role === 'user') continue;
        if (resolveStageProjectionSubTab(m.cardKind, Boolean(m.healthRecordIssued)) === tab) {
          return dismissedProjectedIds.has(m.id) ? null : m;
        }
      }
      return null;
    },
    [isMobileOrStoreView, focusedProjectedByTab, dismissedProjectedIds, sharedChatSnap.messages]
  );

  const projectedPcCareMsg = React.useMemo(
    () => resolveActiveProjectedMessage('pc_care'),
    [resolveActiveProjectedMessage]
  );
  const projectedRestoreMsg = React.useMemo(
    () => resolveActiveProjectedMessage('restore'),
    [resolveActiveProjectedMessage]
  );

  const renderProjectedStagePanel = (msg: MonsterChatMessage, badgeTitle: string) => (
    <section
      data-allow-secretary-jump="true"
      className="p-4 sm:p-5 rounded-xl bg-white border-2 border-teal-500/40 shadow-sm flex flex-col gap-3"
    >
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-2 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-bold whitespace-nowrap">
            고스티 실행 결과
          </span>
          <span className="text-[13.5px] font-bold text-slate-900 truncate">{badgeTitle}</span>
        </div>
        <button
          type="button"
          onClick={() =>
            setDismissedProjectedIds((prev) => {
              const next = new Set(prev);
              next.add(msg.id);
              return next;
            })
          }
          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11.5px] font-semibold transition cursor-pointer shrink-0"
        >
          ✕ 닫기
        </button>
      </div>
      {stageActionToast && (
        <div className="px-3 py-2 rounded-lg bg-teal-50 border border-teal-200 text-teal-900 text-[12px] font-medium">
          {stageActionToast}
        </div>
      )}
      {msg.healthRecordIssued && !msg.cardKind && msg.text && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-[12.5px] leading-relaxed text-slate-800 whitespace-pre-line">
          {String(msg.text).replace(/\*\*/g, '')}
        </div>
      )}
      <SecretarySubPanelErrorBoundary>
        <MonsterInteractiveCardView
          message={msg}
          literacyLevel={sharedChatSnap.literacyLevel}
          onChangeLiteracyLevel={setSharedMonsterLiteracyLevel}
          onUpdateMessage={(updated) =>
            setSharedMonsterMessages((prev) =>
              prev.map((m) => (m.id === updated.id ? updated : m))
            )
          }
          onHealthRecordAdded={() => {}}
          onJumpToSearch={(q) => {
            const cleanKw = (q || '').trim();
            if (isMobileOrStoreView || layout === 'mobile') {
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
            if (cleanKw) {
              void openRealGhostSearchWindowViaDaemon('large', cleanKw);
            }
          }}
          onToast={(t) => {
            setStageActionToast(t);
            const cleanText = String(t || '').trim();
            if (!cleanText || isMobileOrStoreView) return;
            const nowMs = Date.now();
            if (
              lastStageTikiRef.current.text === cleanText &&
              nowMs - lastStageTikiRef.current.at < 2500
            ) {
              return;
            }
            lastStageTikiRef.current = { text: cleanText, at: nowMs };
            const timeStr = new Date().toLocaleTimeString('ko-KR', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            });
            setSharedMonsterMessages((prev) => [
              ...prev,
              {
                id: `stage_tiki_${nowMs}`,
                role: 'assistant',
                text: cleanText,
                timestamp: timeStr,
                sourceTab: 'trash',
              },
            ]);
          }}
        />
      </SecretarySubPanelErrorBoundary>
    </section>
  );

  const selectSubTab = React.useCallback((nextTab: SecretaryWorkspaceSubTab) => {
    setActiveSubTab(nextTab);
    switchSecretarySubTab(nextTab);
  }, []);

  useEffect(() => {
    if (isMobileOrStoreView && activeSubTab === 'pc_care') {
      setActiveSubTab('photo_clean');
    }
  }, [isMobileOrStoreView, activeSubTab]);

  useEffect(() => {
    const onSubTabEvent = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          tab?: SecretaryWorkspaceSubTab;
          trashFilter?: 'duplicate' | 'memo' | 'screenshot' | 'blurry' | 'all';
        }>
      ).detail;
      if (!detail?.tab) return;
      const resolvedTab = isMobileOrStoreView && detail.tab === 'pc_care' ? 'photo_clean' : detail.tab;
      setActiveSubTab(resolvedTab);
      if (detail.trashFilter) {
        setIsCleanupPaused(false);
        setPausedSnapshot(null);
        setActiveTrashCategoryFilter(detail.trashFilter);
      }
      if (resolvedTab === 'restore') {
        setShowQuarantineDrawer(true);
      }
    };
    const onPassportOpen = () => {
      setActiveSubTab('face_keys');
    };
    const onPassportState = () => setFaceRegTick((n) => n + 1);
    window.addEventListener(SECRETARY_SUBTAB_EVENT, onSubTabEvent);
    window.addEventListener(PASSPORT_REG_OPEN_EVENT, onPassportOpen);
    window.addEventListener(PASSPORT_REG_STATE_EVENT, onPassportState);
    return () => {
      window.removeEventListener(SECRETARY_SUBTAB_EVENT, onSubTabEvent);
      window.removeEventListener(PASSPORT_REG_OPEN_EVENT, onPassportOpen);
      window.removeEventListener(PASSPORT_REG_STATE_EVENT, onPassportState);
    };
  }, [isMobileOrStoreView, setActiveTrashCategoryFilter]);

  const registeredPersonCount = React.useMemo(() => {
    const selfView = getConfirmedSelfPassportView();
    const famViews = getConfirmedFamilyPassportViews(loadPassportRegState());
    return (selfView.cuts.length > 0 ? 1 : 0) + famViews.length;
  }, [faceRegTick, faceClusters, activeSubTab]);

  const [pcAuditBusy, setPcAuditBusy] = useState(() => isPcOpticalAuditInProgress());
  const [excludedDevFolders, setExcludedDevFolders] = useState<string[]>(
    () => silentIndexingBrake.getSnapshot().excludedDevFolders || []
  );
  useEffect(() => {
    return silentIndexingBrake.subscribe((snap) => {
      const next = Array.isArray(snap.excludedDevFolders) ? snap.excludedDevFolders : [];
      setExcludedDevFolders((prev) =>
        prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next
      );
    });
  }, []);
  useEffect(() => {
    const syncAudit = () => setPcAuditBusy(isPcOpticalAuditInProgress());
    window.addEventListener(PC_OPTICAL_AUDIT_EVENT, syncAudit);
    return () => window.removeEventListener(PC_OPTICAL_AUDIT_EVENT, syncAudit);
  }, []);
  const isPcBootLoading = !(isStoreAppMode || layout === 'mobile') && (!initialized || initializing || pcAuditBusy);

  const [externalQueryTrigger] = useState<{
    id: number;
    query: string;
  } | null>(null);
  const [zConnected, setZConnected] = useState<boolean>(zCoreBridge.isConnected);
  const [zVersion, setZVersion] = useState<string | null>(zCoreBridge.version);
  const [isCleanupPaused, setIsCleanupPaused] = useState<boolean>(false);
  const [showQuarantineDrawer, setShowQuarantineDrawer] = useState<boolean>(false);
  const [showScrollTop, setShowScrollTop] = useState<boolean>(false);
  const [activeDupSetIdx, setActiveDupSetIdx] = useState<number>(0);
  const [showAllDupSets, setShowAllDupSets] = useState<boolean>(false);
  const [setJumpInput, setSetJumpInput] = useState<string>('1');
  const [skippedGroupIds, setSkippedGroupIds] = useState<Set<string>>(() => new Set());
  const [memoAgeFilter, setMemoAgeFilter] = useState<MemoAgeFilter>('1y');
  const [keptVersion, setKeptVersion] = useState<number>(0);
  const [ledgerVersion, setLedgerVersion] = useState<number>(0);
  const [pausedSnapshot, setPausedSnapshot] = useState<{
    activeTrash: PhotoItem[];
    duplicateGroups: typeof duplicateGroups;
  } | null>(null);

  useEffect(() => {
    const onKeptChanged = () => setKeptVersion((v) => v + 1);
    const onLedgerChanged = () => setLedgerVersion((v) => v + 1);
    window.addEventListener(PHOTO_CLEANUP_KEPT_EVENT, onKeptChanged);
    window.addEventListener(PHOTO_CLEANUP_LEDGER_EVENT, onLedgerChanged);
    return () => {
      window.removeEventListener(PHOTO_CLEANUP_KEPT_EVENT, onKeptChanged);
      window.removeEventListener(PHOTO_CLEANUP_LEDGER_EVENT, onLedgerChanged);
    };
  }, []);

  React.useEffect(() => {
    setZConnected(zCoreBridge.isConnected);
    setZVersion(zCoreBridge.version);
    return zCoreBridge.subscribe((c) => {
      setZConnected(c);
      setZVersion(zCoreBridge.version);
    });
  }, []);

  React.useEffect(() => {
    const onTriggerMobilePicker = () => {
      void useSaySeeStore.getState().syncMobileNativeGalleryAuto({ promptPermission: true });
    };
    const onOpenMobileQuarantine = () => {
      selectSubTab('restore');
      setShowQuarantineDrawer(true);
      window.setTimeout(() => {
        document
          .getElementById('ghosti-quarantine-restore-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 80);
    };
    window.addEventListener('ghosti_trigger_mobile_photo_picker', onTriggerMobilePicker);
    window.addEventListener('ghosti_open_mobile_quarantine_drawer', onOpenMobileQuarantine);
    const onScroll = () => {
      setShowScrollTop(window.scrollY > 360);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('ghosti_trigger_mobile_photo_picker', onTriggerMobilePicker);
      window.removeEventListener('ghosti_open_mobile_quarantine_drawer', onOpenMobileQuarantine);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  const isDesktopWebMode = !isCapacitorNativeMobileRuntime() && !isStoreAppMode && layout !== 'mobile';
  // [엔진 미연결·재연결 시 타 기기/잔존 사진 혼입 0% 차단 & 좌·우측 수치 100% 단일 SSOT]:
  // 1) 1. 귀신비서 사진 정리는 현재 내 기기 로컬 실물 사진만 대상이므로, 4. 내 기기 통합 원격 썸네일(shadow-remote-*)과 공유방 사진은 절대 섞지 않는다.
  // 2) PC 웹에서는 Z-코어 엔진이 실제로 연결(zConnected === true)된 상태에서만 로컬 PC 정리 후보를 표시한다.
  const localOnlyPhotos = photos.filter((p) => !isRemoteOrSharedPhotoItem(p));
  const hasAnyRealUserPhoto = localOnlyPhotos.some((p) => !isShowroomSamplePhotoName(p.name));
  const isRealDeviceMode = isDesktopWebMode
    ? zConnected
    : zConnected || Boolean(isStoreAppMode) || layout === 'mobile' || hasAnyRealUserPhoto;

  // [엔진 연결 직후 왼쪽 0장 고착 원천 차단]:
  // PC에서 엔진이 연결되었으나 초기 로그인/헬스체크 타이밍 차이나 첫 폴더 스캔 지연으로 아직 /__photos/list 실측이 완료되지 않았다면,
  // 성급하게 '정리할 사진 후보가 없습니다'로 굳히지 않고 로딩 안내를 유지하며 즉시 재동기화(initApp(true))합니다.
  const zeroPhotoSyncAttemptRef = React.useRef(0);
  React.useEffect(() => {
    if (!zConnected || localOnlyPhotos.length > 0) {
      zeroPhotoSyncAttemptRef.current = 0;
    }
  }, [zConnected, localOnlyPhotos.length]);

  const isAwaitingConnectedPcPhotoSync =
    isDesktopWebMode &&
    zConnected &&
    hasActiveGhostiLoginSession() &&
    localOnlyPhotos.length === 0 &&
    !wasLastPhotoDatasetFetchOk() &&
    zeroPhotoSyncAttemptRef.current < 2;

  React.useEffect(() => {
    if (
      !isDesktopWebMode ||
      !zConnected ||
      !hasActiveGhostiLoginSession() ||
      !initialized ||
      initializing ||
      localOnlyPhotos.length > 0 ||
      wasLastPhotoDatasetFetchOk() ||
      zeroPhotoSyncAttemptRef.current >= 2
    ) {
      return;
    }
    const tid = window.setTimeout(() => {
      zeroPhotoSyncAttemptRef.current += 1;
      void useSaySeeStore.getState().initApp(true);
    }, 550);
    return () => window.clearTimeout(tid);
  }, [isDesktopWebMode, zConnected, initialized, initializing, localOnlyPhotos.length]);

  const liveCleanupSummary = React.useMemo(
    () =>
      computeLocalPhotoCleanupSummary(photos, duplicateGroups, {
        skippedGroupIds,
        isDesktopWebMode,
        zConnected,
        isRealDeviceModeOverride: isRealDeviceMode,
        memoAgeFilter,
      }),
    [photos, duplicateGroups, skippedGroupIds, isDesktopWebMode, zConnected, isRealDeviceMode, memoAgeFilter, keptVersion]
  );

  const displayPhotos = liveCleanupSummary.displayPhotos;
  const activeLocalPhotoCount = liveCleanupSummary.totalLocalPhotoCount;
  const liveActiveTrash = liveCleanupSummary.activeTrash;
  const activeTrash =
    isCleanupPaused && pausedSnapshot ? pausedSnapshot.activeTrash : liveActiveTrash;
  const quarantinedPhotos = liveCleanupSummary.quarantinedPhotos;
  const totalTrashBytes = activeTrash.reduce((a, p) => a + p.size, 0);

  // [기기 통합 1단계 상단 1줄 배너 SSOT — 레드팀 패치 1·2 적용]:
  // 별도 팝업 없이 반대쪽 기기 원장에서 Tier A(100% 동일 확정 + kept Veto 통과)로 이미 비운 사진만 1줄 배너로 제안합니다.
  const remoteLedgerSnapshot = React.useMemo(() => {
    void ledgerVersion;
    return loadRemotePhotoCleanupLedger();
  }, [ledgerVersion]);

  const localPostSyncMode: MobilePostSyncMode = React.useMemo(() => {
    void ledgerVersion;
    const origin = isCapacitorNativeMobileRuntime() ? 'mobile' : 'pc';
    return loadLocalPhotoCleanupLedger(origin).mobilePostSyncMode;
  }, [ledgerVersion]);

  const crossDeviceTierATrashIds = React.useMemo(() => {
    if (!remoteLedgerSnapshot) return [] as string[];
    const remoteEntries = Object.values(remoteLedgerSnapshot.entries || {});
    const origin = isCapacitorNativeMobileRuntime() ? 'mobile' : 'pc';
    return collectCrossDeviceTierATrashPhotoIds(
      liveCleanupSummary.activeLocalPhotos,
      remoteEntries,
      origin
    );
  }, [remoteLedgerSnapshot, liveCleanupSummary.activeLocalPhotos]);

  const handleTrashCrossDeviceMatched = React.useCallback(async () => {
    if (crossDeviceTierATrashIds.length === 0 || quarantineMoving) return;
    useSaySeeStore.setState({ selectedTrashIds: new Set(crossDeviceTierATrashIds) });
    await moveSelectedToQuarantine(crossDeviceTierATrashIds);
  }, [crossDeviceTierATrashIds, quarantineMoving, moveSelectedToQuarantine]);

  const dupCount = activeTrash.filter((p) => matchesPhotoTrashTab(p, 'duplicate')).length;
  const memoCount = activeTrash.filter((p) => matchesPhotoTrashTab(p, 'memo')).length;
  const screenshotCount = activeTrash.filter((p) => matchesPhotoTrashTab(p, 'screenshot')).length;
  const blurryCount = activeTrash.filter((p) => matchesPhotoTrashTab(p, 'blurry')).length;
  const memoAndScreenCount = memoCount + screenshotCount;

  React.useEffect(() => {
    if (liveActiveTrash.length === 0 && (isCleanupPaused || pausedSnapshot)) {
      setIsCleanupPaused(false);
      setPausedSnapshot(null);
    }
  }, [liveActiveTrash.length, isCleanupPaused, pausedSnapshot]);

  React.useEffect(() => {
    const onPauseCleanupPaneOnly = () => {
      setPausedSnapshot({
        activeTrash: liveActiveTrash,
        duplicateGroups,
      });
      setIsCleanupPaused(true);
      setActiveTrashCategoryFilter('none');
      clearTrashSelection();
    };
    const onPhotoRestored = () => {
      setIsCleanupPaused(false);
      setPausedSnapshot(null);
      setSkippedGroupIds(new Set());
    };
    const onPhotoMovedToQuarantine = () => {
      setIsCleanupPaused(false);
      setPausedSnapshot(null);
    };
    const onFocusPhotoCareTab = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tab?: 'duplicate' | 'memo' | 'screenshot' | 'blurry' | 'restore' | 'auto' }>).detail;
      const requestedTab = detail?.tab || 'auto';
      setIsCleanupPaused(false);
      setPausedSnapshot(null);

      if (requestedTab === 'restore') {
        window.setTimeout(() => {
          const restoreEl = document.getElementById('ghosti-quarantine-restore-section');
          restoreEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
        return;
      }

      let targetTab: TrashCategory = 'screenshot';
      if (requestedTab === 'auto') {
        const curState = useSaySeeStore.getState();
        const curActiveTrash = (curState.photos || []).filter((p) => p.trashCategory && !p.quarantined);
        const hasDup = (curState.duplicateGroups || []).some((g) =>
          g.photoIds.some((id) => {
            const ph = (curState.photos || []).find((p) => p.id === id);
            return ph && !ph.quarantined && id !== g.bestPhotoId;
          })
        );
        if (curActiveTrash.some((p) => matchesTrashTab(p, 'screenshot'))) {
          targetTab = 'screenshot';
        } else if (curActiveTrash.some((p) => matchesTrashTab(p, 'memo'))) {
          targetTab = 'memo';
        } else if (curActiveTrash.some((p) => matchesTrashTab(p, 'blurry'))) {
          targetTab = 'blurry';
        } else if (hasDup) {
          targetTab = 'duplicate';
        } else {
          targetTab = 'screenshot';
        }
      } else {
        targetTab = requestedTab;
      }

      setActiveTrashCategoryFilter(targetTab);
      window.setTimeout(() => {
        const sectionEl = document.getElementById('ghosti-photo-care-tabs-section');
        sectionEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 90);
    };
    window.addEventListener('ghosti_pause_cleanup_pane_only', onPauseCleanupPaneOnly);
    window.addEventListener('ghosti_photo_restored_from_quarantine', onPhotoRestored);
    window.addEventListener('ghosti_photo_moved_to_quarantine', onPhotoMovedToQuarantine);
    window.addEventListener('ghosti_focus_photo_care_tab', onFocusPhotoCareTab);
    return () => {
      window.removeEventListener('ghosti_pause_cleanup_pane_only', onPauseCleanupPaneOnly);
      window.removeEventListener('ghosti_photo_restored_from_quarantine', onPhotoRestored);
      window.removeEventListener('ghosti_photo_moved_to_quarantine', onPhotoMovedToQuarantine);
      window.removeEventListener('ghosti_focus_photo_care_tab', onFocusPhotoCareTab);
    };
  }, [liveActiveTrash, duplicateGroups, clearTrashSelection, setActiveTrashCategoryFilter]);

  const [quarantinedVideoKeys, setQuarantinedVideoKeys] = useState<Set<string>>(() => new Set());
  const [keptVideoRev, setKeptVideoRev] = useState(0);
  const [keptPhotoRev, setKeptPhotoRev] = useState(0);
  const keptVideoCount = React.useMemo(
    () => countKeptVideoCandidates(videoSceneItems || []),
    [videoSceneItems, keptVideoRev]
  );
  const keptPhotoCount = React.useMemo(
    () => countCleanupKeptPhotos(photos || []),
    [photos, keptPhotoRev]
  );
  const handleResetKeptVideos = () => {
    clearAllKeptVideoIds();
    setKeptVideoRev((n) => n + 1);
    setVideoCleanupToast('남겨둔 영상을 모두 정리 후보 목록으로 다시 불러왔습니다.');
  };
  const handleResetKeptPhotos = () => {
    clearAllPhotoCleanupKeptKeys();
    setSkippedGroupIds(new Set());
    useSaySeeStore.setState((st) => ({
      photos: (st.photos || []).map((p) => (p.userKeptAsBest ? { ...p, userKeptAsBest: false } : p)),
    }));
    setKeptPhotoRev((n) => n + 1);
  };
  const [videoCleanupMoving, setVideoCleanupMoving] = useState(false);
  const [videoCleanupToast, setVideoCleanupToast] = useState<string | null>(null);
  const [lastVideoUndoBatch, setLastVideoUndoBatch] = useState<{
    keys: string[];
    count: number;
    savedBytes: number;
  } | null>(null);
  const videoCleanupCandidates: VideoCleanupCandidate[] = React.useMemo(
    () => classifyVideoCleanupCandidates(videoSceneItems || [], quarantinedVideoKeys),
    [videoSceneItems, quarantinedVideoKeys, keptVideoRev]
  );
  const videoCleanupTotalBytes = React.useMemo(
    () => videoCleanupCandidates.reduce((acc, item) => acc + item.sizeBytes, 0),
    [videoCleanupCandidates]
  );
  const [selectedVideoCleanupKeys, setSelectedVideoCleanupKeys] = useState<Set<string>>(() => new Set());
  const videoAutoFetchAttemptedRef = React.useRef(false);

  // [1귀신-114 근본 보강]: 2. 귀신검색을 거치지 않고 바로 [사진·영상 정리 > 05 영상 정리]에 들어와도
  // Z-코어 연결 상태이면 즉시 /__videos/list를 동기화해 깨진·초단기·저화질 영상 후보를 바로 표시합니다.
  useEffect(() => {
    if (!zCoreBridge.isConnected) return;
    if ((videoSceneItems || []).length > 0) return;
    if (videoAutoFetchAttemptedRef.current) return;
    videoAutoFetchAttemptedRef.current = true;
    let cancelled = false;
    void import('../../services/ai/aiVideoEngine')
      .then(({ _fetchIndexedVideosMerged }) => _fetchIndexedVideosMerged())
      .then((fetched) => {
        if (!cancelled && Array.isArray(fetched) && fetched.length > 0) {
          useSaySeeStore.setState({ videoSceneItems: fetched });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [videoSceneItems]);

  useEffect(() => {
    setSelectedVideoCleanupKeys((prev) => {
      const validKeys = new Set(videoCleanupCandidates.map((c) => c.quarantineKey));
      const next = new Set<string>();
      for (const k of prev) {
        if (validKeys.has(k)) next.add(k);
      }
      if (next.size === 0 && prev.size === 0) {
        for (const c of videoCleanupCandidates) {
          if (c.defaultSelected) next.add(c.quarantineKey);
        }
      }
      return next;
    });
  }, [videoCleanupCandidates]);

  const toggleVideoCleanupKey = (qKey: string) => {
    setSelectedVideoCleanupKeys((prev) => {
      const next = new Set(prev);
      if (next.has(qKey)) next.delete(qKey);
      else next.add(qKey);
      return next;
    });
  };

  const [entitlementRev, setEntitlementRev] = useState(0);
  useEffect(() => {
    const onEntUpdated = () => setEntitlementRev((n) => n + 1);
    window.addEventListener('ghosti_pro_entitlement_updated', onEntUpdated);
    return () => window.removeEventListener('ghosti_pro_entitlement_updated', onEntUpdated);
  }, []);

  const effectiveProStatus = React.useMemo(
    () => getEffectiveProAccessStatus(),
    [deviceEntitlement, entitlementRev]
  );

  const handleMoveSelectedVideosToTrash = async () => {
    if (videoCleanupMoving) return;
    const selectedItems = videoCleanupCandidates.filter((c) =>
      selectedVideoCleanupKeys.has(c.quarantineKey)
    );
    if (selectedItems.length === 0) return;

    // [SSOT v5.3] 5탭 대용량·불량 동영상: 발견 건수·용량 진단은 무료 노출, 휴지통 실행만 귀신 Pro 게이팅
    if (!effectiveProStatus.isPro) {
      if (isStoreAppMode) {
        setVideoCleanupToast(
          '이 기능은 계정 권한 활성화 후 이용할 수 있습니다. 진단과 미리보기는 언제든 무료로 확인하실 수 있어요.'
        );
      } else {
        setVideoCleanupToast(
          '👑 대용량·불량 동영상 휴지통 정리는 귀신 Pro(월 4,900원 / 연 49,000원) 전용 기능입니다. 요금제 안내 창을 열었어요.'
        );
        window.dispatchEvent(new CustomEvent('openPricingModal'));
      }
      return;
    }

    const keptItems = videoCleanupCandidates.filter(
      (c) => !selectedVideoCleanupKeys.has(c.quarantineKey)
    );
    setVideoCleanupMoving(true);
    setVideoCleanupToast(null);
    try {
      const targetKeys = selectedItems.map((c) => c.quarantineKey);
      const res = await requestQuarantineOp('move', targetKeys);
      const movedKeys = res.done.length > 0 ? res.done : [];
      if (movedKeys.length === 0 && res.errors.length > 0) {
        setVideoCleanupToast(`영상을 휴지통으로 옮기지 못했습니다: ${res.errors[0]?.error || '오류'}`);
        return;
      }
      const effectiveMoved = movedKeys.length > 0 ? movedKeys : targetKeys;
      const movedSet = new Set(effectiveMoved);
      const savedBytes = selectedItems
        .filter((c) => movedSet.has(c.quarantineKey))
        .reduce((a, b) => a + b.sizeBytes, 0);
      setQuarantinedVideoKeys((prev) => {
        const next = new Set(prev);
        for (const k of effectiveMoved) next.add(k);
        return next;
      });
      if (keptItems.length > 0) {
        markVideosAsKept(keptItems.map((c) => c.quarantineKey));
        setKeptVideoRev((n) => n + 1);
      }
      setLastVideoUndoBatch({ keys: effectiveMoved, count: effectiveMoved.length, savedBytes });
      setVideoCleanupToast(
        `영상 ${effectiveMoved.length}개(${fmtMB(savedBytes)})를 휴지통으로 이동했습니다.${
          keptItems.length > 0 ? ` (체크 해제한 ${keptItems.length}개는 영구 보존)` : ''
        }`
      );
    } finally {
      setVideoCleanupMoving(false);
    }
  };

  const handleUndoLastVideoTrash = async () => {
    if (!lastVideoUndoBatch || videoCleanupMoving) return;
    setVideoCleanupMoving(true);
    try {
      const res = await requestQuarantineOp('restore', lastVideoUndoBatch.keys);
      const restored = res.done.length > 0 ? res.done : lastVideoUndoBatch.keys;
      unmarkVideosFromKept(restored);
      setQuarantinedVideoKeys((prev) => {
        const next = new Set(prev);
        for (const k of restored) next.delete(k);
        return next;
      });
      setKeptVideoRev((n) => n + 1);
      setVideoCleanupToast(`방금 정리한 영상 ${restored.length}개를 원래 위치로 되돌렸습니다.`);
      setLastVideoUndoBatch(null);
    } finally {
      setVideoCleanupMoving(false);
    }
  };

  const handlePreviewVideoCandidate = async (cand: VideoCleanupCandidate) => {
    if (zCoreBridge.isConnected && cand.quarantineKey) {
      try {
        await fetch(getZCoreUrl('/__quarantine/open-folder'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetPath: cand.quarantineKey,
            openNativePlayer: true,
          }),
        });
        return;
      } catch {
        /* fallback */
      }
    }
    setVideoCleanupToast('PC 엔진이 연결되어 있으면 기본 동영상 플레이어로 즉시 재생됩니다.');
  };

  // [06 중복·구버전·깨진 문서 정리] 상태 및 핸들러
  const [quarantinedDocKeys, setQuarantinedDocKeys] = useState<Set<string>>(() => new Set());
  const [keptDocRev, setKeptDocRev] = useState(0);
  const [docCleanupMoving, setDocCleanupMoving] = useState(false);
  const [docCleanupToast, setDocCleanupToast] = useState<string | null>(null);
  const [lastDocUndoBatch, setLastDocUndoBatch] = useState<{
    keys: string[];
    count: number;
    savedBytes: number;
  } | null>(null);

  const keptDocCount = React.useMemo(
    () => countKeptDocCandidates(localDocuments || []),
    [localDocuments, keptDocRev]
  );

  const docCleanupCandidates: DocumentCleanupCandidate[] = React.useMemo(
    () => classifyDocumentCleanupCandidates(localDocuments || [], quarantinedDocKeys),
    [localDocuments, quarantinedDocKeys, keptDocRev]
  );

  const docCleanupTotalBytes = React.useMemo(
    () => docCleanupCandidates.reduce((acc, item) => acc + item.sizeBytes, 0),
    [docCleanupCandidates]
  );

  const [selectedDocCleanupKeys, setSelectedDocCleanupKeys] = useState<Set<string>>(() => new Set());
  const docAutoFetchAttemptedRef = React.useRef(false);

  useEffect(() => {
    if (!zCoreBridge.isConnected) return;
    const hasRealLocalDocs = (localDocuments || []).some((d) =>
      String(d.id || '').startsWith('local_doc_')
    );
    if (hasRealLocalDocs) return;
    if (docAutoFetchAttemptedRef.current) return;
    docAutoFetchAttemptedRef.current = true;
    let cancelled = false;
    void import('../../services/ai/aiDocumentEngine')
      .then(({ fetchIndexedDocumentsSafe }) => fetchIndexedDocumentsSafe())
      .then((res) => {
        if (!cancelled && res.ok && res.docs.length > 0) {
          useSaySeeStore.setState({ localDocuments: res.docs });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [localDocuments]);

  useEffect(() => {
    setSelectedDocCleanupKeys((prev) => {
      const validKeys = new Set(docCleanupCandidates.map((c) => c.quarantineKey));
      const next = new Set<string>();
      for (const k of prev) {
        if (validKeys.has(k)) next.add(k);
      }
      if (next.size === 0 && prev.size === 0) {
        for (const c of docCleanupCandidates) {
          if (c.defaultSelected) next.add(c.quarantineKey);
        }
      }
      return next;
    });
  }, [docCleanupCandidates]);

  const toggleDocCleanupKey = (qKey: string) => {
    setSelectedDocCleanupKeys((prev) => {
      const next = new Set(prev);
      if (next.has(qKey)) next.delete(qKey);
      else next.add(qKey);
      return next;
    });
  };

  const handleResetKeptDocs = () => {
    clearAllKeptDocIds();
    setKeptDocRev((n) => n + 1);
    setDocCleanupToast('남겨둔 문서를 모두 정리 후보 목록으로 다시 불러왔습니다.');
  };

  const handleMoveSelectedDocsToTrash = async () => {
    if (docCleanupMoving) return;
    const selectedItems = docCleanupCandidates.filter((c) =>
      selectedDocCleanupKeys.has(c.quarantineKey)
    );
    if (selectedItems.length === 0) return;

    // [SSOT v5.3] 6탭 중복·구버전·깨진 문서: 발견 건수·용량 진단은 무료 노출, 휴지통 실행만 귀신 Pro 게이팅
    if (!effectiveProStatus.isPro) {
      if (isStoreAppMode) {
        setDocCleanupToast(
          '이 기능은 계정 권한 활성화 후 이용할 수 있습니다. 진단과 미리보기는 언제든 무료로 확인하실 수 있어요.'
        );
      } else {
        setDocCleanupToast(
          '👑 중복·구버전·깨진 문서 휴지통 정리는 귀신 Pro(월 4,900원 / 연 49,000원) 전용 기능입니다. 요금제 안내 창을 열었어요.'
        );
        window.dispatchEvent(new CustomEvent('openPricingModal'));
      }
      return;
    }

    const keptItems = docCleanupCandidates.filter(
      (c) => !selectedDocCleanupKeys.has(c.quarantineKey)
    );
    setDocCleanupMoving(true);
    setDocCleanupToast(null);
    try {
      const targetKeys = selectedItems.map((c) => c.quarantineKey);
      const res = await requestQuarantineOp('move', targetKeys);
      const movedKeys = res.done.length > 0 ? res.done : [];
      if (movedKeys.length === 0 && res.errors.length > 0) {
        setDocCleanupToast(`문서를 휴지통으로 옮기지 못했습니다: ${res.errors[0]?.error || '오류'}`);
        return;
      }
      const effectiveMoved = movedKeys.length > 0 ? movedKeys : targetKeys;
      const movedSet = new Set(effectiveMoved);
      const savedBytes = selectedItems
        .filter((c) => movedSet.has(c.quarantineKey))
        .reduce((a, b) => a + b.sizeBytes, 0);
      setQuarantinedDocKeys((prev) => {
        const next = new Set(prev);
        for (const k of effectiveMoved) next.add(k);
        return next;
      });
      if (keptItems.length > 0) {
        markDocsAsKept(keptItems.map((c) => c.quarantineKey));
        setKeptDocRev((n) => n + 1);
      }
      setLastDocUndoBatch({ keys: effectiveMoved, count: effectiveMoved.length, savedBytes });
      setDocCleanupToast(
        `문서 ${effectiveMoved.length}개(${fmtMB(savedBytes)})를 휴지통으로 이동했습니다.${
          keptItems.length > 0 ? ` (체크 해제한 ${keptItems.length}개는 영구 보존)` : ''
        }`
      );
    } finally {
      setDocCleanupMoving(false);
    }
  };

  const handleUndoLastDocTrash = async () => {
    if (!lastDocUndoBatch || docCleanupMoving) return;
    setDocCleanupMoving(true);
    try {
      const res = await requestQuarantineOp('restore', lastDocUndoBatch.keys);
      const restored = res.done.length > 0 ? res.done : lastDocUndoBatch.keys;
      unmarkDocsFromKept(restored);
      setQuarantinedDocKeys((prev) => {
        const next = new Set(prev);
        for (const k of restored) next.delete(k);
        return next;
      });
      setKeptDocRev((n) => n + 1);
      setDocCleanupToast(`방금 정리한 문서 ${restored.length}개를 원래 위치로 되돌렸습니다.`);
      setLastDocUndoBatch(null);
    } finally {
      setDocCleanupMoving(false);
    }
  };

  const handleOpenDocCandidateFolder = async (cand: DocumentCleanupCandidate) => {
    if (zCoreBridge.isConnected && cand.quarantineKey) {
      try {
        await fetch(getZCoreUrl('/__quarantine/open-folder'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetPath: cand.quarantineKey,
          }),
        });
        return;
      } catch {
        /* fallback */
      }
    }
    setDocCleanupToast('PC 엔진이 연결되어 있으면 해당 문서가 있는 폴더를 바로 열어줍니다.');
  };

  const currentTab =
    activeTrashCategoryFilter === 'object' ||
    activeTrashCategoryFilter === 'document' ||
    activeTrashCategoryFilter === 'receipt'
      ? 'memo'
      : activeTrashCategoryFilter;

  const realFilteredCandidates =
    currentTab === 'none' ? [] : activeTrash.filter((p) => matchesTrashTab(p, currentTab));
  const fallbackSamplesForCurrentTab: PhotoItem[] =
    currentTab === 'all'
      ? [
          ...FALLBACK_SAMPLE_TRASH_ITEMS.duplicate,
          ...FALLBACK_SAMPLE_TRASH_ITEMS.memo,
          ...FALLBACK_SAMPLE_TRASH_ITEMS.screenshot,
          ...FALLBACK_SAMPLE_TRASH_ITEMS.blurry,
        ]
      : currentTab === 'duplicate' ||
        currentTab === 'memo' ||
        currentTab === 'screenshot' ||
        currentTab === 'blurry'
      ? FALLBACK_SAMPLE_TRASH_ITEMS[currentTab]
      : [];
  const isShowingSamplePreview =
    !isRealDeviceMode &&
    currentTab !== 'none' &&
    realFilteredCandidates.length === 0 &&
    fallbackSamplesForCurrentTab.length > 0;
  const filteredCandidates = isShowingSamplePreview
    ? fallbackSamplesForCurrentTab
    : realFilteredCandidates;

  const activeSelectedPhotos = realFilteredCandidates.filter((p) => selectedTrashIds.has(p.id));
  const selectedBytes = activeSelectedPhotos.reduce((a, p) => a + p.size, 0);

  const photoById = new Map(displayPhotos.map((p) => [p.id, p]));
  const sourceDuplicateGroups =
    isCleanupPaused && pausedSnapshot ? pausedSnapshot.duplicateGroups : duplicateGroups;
  const activeDuplicateGroups = sourceDuplicateGroups.filter(
    (g) =>
      !skippedGroupIds.has(g.groupId) &&
      g.photoIds.some((id) => {
        const ph = photoById.get(id);
        return ph && !ph.quarantined && id !== g.bestPhotoId;
      })
  );

  React.useEffect(() => {
    if (activeDupSetIdx >= activeDuplicateGroups.length && activeDuplicateGroups.length > 0) {
      setActiveDupSetIdx(0);
      setSetJumpInput('1');
      return;
    }
    const clamped = Math.min(activeDupSetIdx, Math.max(0, activeDuplicateGroups.length - 1));
    setSetJumpInput(String(clamped + 1));
  }, [activeDupSetIdx, activeDuplicateGroups.length]);

  React.useEffect(() => {
    if (
      !zConnected ||
      isStoreAppMode ||
      layout === 'mobile' ||
      pcAuditBusy ||
      skippedGroupIds.size > 0 ||
      dupCount === 0 ||
      activeDuplicateGroups.length > 0
    ) {
      return;
    }
    const tid = window.setTimeout(() => {
      if (isPcOpticalAuditInProgress()) return;
      const cur = useSaySeeStore.getState();
      void auditRealPcPhotosAndCluster(cur.photos).then(({ updatedPhotos, duplicateGroups: nextGroups }) => {
        const nextTrash = new Set<string>();
        updatedPhotos.forEach((p) => {
          if (shouldAutoSelectTrashPhoto(p)) nextTrash.add(p.id);
        });
        useSaySeeStore.setState({
          photos: updatedPhotos,
          duplicateGroups: nextGroups,
          selectedTrashIds: nextTrash,
        });
      });
    }, 180);
    return () => window.clearTimeout(tid);
  }, [zConnected, isStoreAppMode, layout, pcAuditBusy, skippedGroupIds.size, dupCount, activeDuplicateGroups.length]);

  const showDuplicatePickSection = currentTab === 'duplicate';

  return (
    <div
      className={
        layout === 'mobile'
          ? 'w-full flex flex-col gap-3.5'
          : 'w-full px-4 sm:px-[18px] pt-[18px] pb-16 flex flex-col gap-4'
      }
    >
      {pendingReturnShareRoom && (
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <span className="text-[14px] font-bold text-slate-900">
              ‘{pendingReturnShareRoom.roomTitle}’에 사진 추가하기
            </span>
            <span className="text-[12.5px] text-slate-600">
              {zConnected
                ? '내 컴퓨터 연결이 완료되었습니다. 공유방으로 돌아가 사진을 선택해 올릴 수 있습니다.'
                : '오른쪽 귀신비서 대화창에서 내 컴퓨터를 연결하면 바로 공유방으로 돌아갈 수 있습니다.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void returnToSharedRoomAndOpenUpload()}
            className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            {zConnected
              ? `‘${pendingReturnShareRoom.roomTitle}’으로 이동해 사진 올리기`
              : `‘${pendingReturnShareRoom.roomTitle}’으로 돌아가기`}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px] 2xl:grid-cols-[minmax(0,1fr)_410px] gap-4 items-start">
        {/* 좌측(중앙 본문): 4대 서브메뉴 워크스페이스 (우측 비서 채팅창 대화 주제와 실시간 연동) */}
        <GhostSecretaryFirstGuard
          context="secretary_left"
          className="flex flex-col gap-4 min-w-0"
        >
          <section className="p-4 sm:p-5 rounded-xl bg-white border border-slate-200 flex flex-col gap-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex flex-col gap-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-[18px] sm:text-[20px] text-slate-900 font-bold tracking-tight">
                    귀신비서
                  </h1>
                  <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200/80 text-emerald-700 text-[11px] font-semibold">
                    확인 후 승인 시에만 정리 · 복원 지원
                  </span>
                </div>
                <p className="text-[12.5px] sm:text-[13px] text-slate-500 break-keep leading-relaxed">
                  {isStoreAppMode || layout === 'mobile'
                    ? '사진·영상 정리, 나와 가족·지인 얼굴 인식키, 정리한 사진 복원을 원하는 탭이나 오른쪽 대화로 바로 이용할 수 있습니다.'
                    : 'PC 손보기, 사진·영상 정리, 나와 가족·지인 얼굴 인식키, 복원·되돌리기를 탭으로 고르거나 오른쪽 비서에게 말하면 해당 화면이 바로 열립니다.'}
                </p>

                {isCapacitorNativeMobileRuntime() && mobileGalleryScanning && (
                  <span className="text-[12px] text-slate-600 font-medium pt-0.5">
                    사진첩을 확인하고 있습니다...
                  </span>
                )}
                {isCapacitorNativeMobileRuntime() && mobileGalleryPermissionDenied && (
                  <button
                    type="button"
                    onClick={() => void openNativeAppPermissionSettings()}
                    className="self-start mt-1 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer"
                  >
                    사진 접근 권한 허용하기
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0" data-allow-secretary-jump="true">
                {!(isStoreAppMode || layout === 'mobile') && (
                  <button
                    type="button"
                    data-allow-secretary-jump="true"
                    onClick={() => window.dispatchEvent(new CustomEvent('ghosti_navigate_showroom'))}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium text-[12px] cursor-pointer"
                  >
                    서비스 소개 보기
                  </button>
                )}
                {activeSubTab === 'photo_clean' &&
                  liveActiveTrash.length > 0 &&
                  (isCleanupPaused ? (
                    <button
                      type="button"
                      disabled={quarantineMoving}
                      onClick={() => {
                        setIsCleanupPaused(false);
                        setPausedSnapshot(null);
                        setActiveTrashCategoryFilter(
                          duplicateGroups.length > 0 ? 'duplicate' : 'all'
                        );
                      }}
                      className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      남은 사진 정리 펼치기 ({liveActiveTrash.length}장)
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={quarantineMoving && liveActiveTrash.length <= 10}
                      onClick={() => {
                        if (quarantineMoving) {
                          window.dispatchEvent(new CustomEvent('ghosti_cancel_inflight_quarantine'));
                        }
                        setPausedSnapshot(
                          quarantineMoving
                            ? null
                            : {
                                activeTrash: liveActiveTrash,
                                duplicateGroups,
                              }
                        );
                        setIsCleanupPaused(true);
                        setActiveTrashCategoryFilter('none');
                        clearTrashSelection();
                        window.dispatchEvent(
                          new CustomEvent('ghosti_defer_photo_cleanup_and_continue')
                        );
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 text-[12px] font-medium disabled:opacity-40 cursor-pointer"
                    >
                      {quarantineMoving && liveActiveTrash.length > 10
                        ? '정리 일시 중지'
                        : '나중에 정리'}
                    </button>
                  ))}
              </div>
            </div>

            {/* 중앙 본문 서브메뉴 탭 바 */}
            <div
              role="tablist"
              aria-label="귀신비서 주요 기능 메뉴"
              data-allow-secretary-jump="true"
              className="flex flex-wrap items-center gap-2"
            >
              {!(isStoreAppMode || layout === 'mobile') && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeSubTab === 'pc_care'}
                  onClick={() => selectSubTab('pc_care')}
                  className={`px-3.5 py-2 rounded-lg text-[13px] font-bold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                    activeSubTab === 'pc_care'
                      ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  <span>🛠️ PC 손보기</span>
                </button>
              )}

              <button
                type="button"
                role="tab"
                aria-selected={activeSubTab === 'photo_clean'}
                onClick={() => selectSubTab('photo_clean')}
                className={`px-3.5 py-2 rounded-lg text-[13px] font-bold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                  activeSubTab === 'photo_clean'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                <span>🧹 사진·영상·문서 정리</span>
                {(activeTrash.length + videoCleanupCandidates.length + docCleanupCandidates.length) > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[11px] font-semibold tabular-nums ${
                      activeSubTab === 'photo_clean'
                        ? 'bg-white/20 text-white'
                        : 'bg-teal-100 text-teal-800'
                    }`}
                  >
                    {activeTrash.length + videoCleanupCandidates.length + docCleanupCandidates.length}건
                  </span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeSubTab === 'face_keys'}
                onClick={() => selectSubTab('face_keys')}
                className={`px-3.5 py-2 rounded-lg text-[13px] font-bold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                  activeSubTab === 'face_keys'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                <span>🪪 나와 가족·지인 얼굴 인식키</span>
                {registeredPersonCount > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[11px] font-semibold tabular-nums ${
                      activeSubTab === 'face_keys'
                        ? 'bg-white/20 text-white'
                        : 'bg-teal-100 text-teal-800'
                    }`}
                  >
                    {registeredPersonCount}명
                  </span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeSubTab === 'restore'}
                onClick={() => {
                  selectSubTab('restore');
                  setShowQuarantineDrawer(true);
                }}
                className={`px-3.5 py-2 rounded-lg text-[13px] font-bold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                  activeSubTab === 'restore'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                <span>🕰️ 복원 · 되돌리기</span>
                {quarantinedPhotos.length > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[11px] font-semibold tabular-nums ${
                      activeSubTab === 'restore'
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {quarantinedPhotos.length}장
                  </span>
                )}
              </button>
            </div>

            {activeSubTab === 'photo_clean' && (
              <div className="text-[14.5px] sm:text-[15.5px] text-slate-900 font-semibold leading-snug break-keep pt-1 border-t border-slate-100">
                {activeTrash.length > 0 ? (
                  <>
                    정리 후보 <span className="font-bold text-teal-700">{activeTrash.length}장</span>{' '}
                    <span className="text-slate-400 font-normal text-[13.5px]">
                      ({fmtMB(totalTrashBytes)}
                      {activeLocalPhotoCount > 0 ? ` · 전체 ${activeLocalPhotoCount}장 중` : ''})
                    </span>{' '}
                    <span className="text-slate-500 font-normal text-[13.5px]">
                      · 중복·연사 {dupCount}장 · 메모·캡처 {memoAndScreenCount}장 · 흔들림 {blurryCount}장
                    </span>
                  </>
                ) : (isStoreAppMode || layout === 'mobile') &&
                  displayPhotos.length === 0 &&
                  quarantinedPhotos.length === 0 ? (
                  <span className="text-slate-600 font-medium text-[13.5px]">
                    {mobileGalleryScanning
                      ? '사진첩에서 중복·연사·흔들린 사진을 확인하고 있습니다...'
                      : mobileGalleryPermissionDenied
                      ? '사진 접근 권한을 허용하면 사진 정리와 검색을 시작할 수 있습니다.'
                      : isCapacitorNativeMobileRuntime()
                      ? '표시할 사진이 없습니다.'
                      : '스마트폰 앱에서 사진첩 접근을 허용하면 자동으로 분류됩니다.'}
                  </span>
                ) : isDesktopWebMode && !zConnected ? (
                  <span className="text-slate-600 font-medium text-[13.5px]">
                    오른쪽 귀신비서에서 내 컴퓨터를 연결하면 내 PC의 정리 후보 사진을 확인할 수 있습니다.
                  </span>
                ) : (isPcBootLoading || isAwaitingConnectedPcPhotoSync) && quarantinedPhotos.length === 0 ? (
                  <span className="text-slate-600 font-medium text-[13.5px]">
                    내 PC의 정리 후보 사진(중복·연사·캡처·흔들림)을 불러오고 있습니다...
                  </span>
                ) : (
                  <span className="text-slate-700 font-medium text-[14px]">
                    정리할 사진 후보가 없습니다 (정리 완료 {quarantinedPhotos.length}장)
                  </span>
                )}
              </div>
            )}
          </section>

          {activeSubTab === 'face_keys' && (
            <SecretarySubPanelErrorBoundary>
              <PassportRegistrationPanel embedded />
            </SecretarySubPanelErrorBoundary>
          )}

          {activeSubTab === 'pc_care' && !(isStoreAppMode || layout === 'mobile') && (
            <PcCareFourSubTabsSection
              isDesktopWebMode={isDesktopWebMode}
              zConnected={zConnected}
              sharedMessages={sharedChatSnap.messages}
              projectedPcCareMsg={projectedPcCareMsg}
              dismissedProjectedIds={dismissedProjectedIds}
              externalSelectedCat={externalPcCareCat.cat}
              externalCatTick={externalPcCareCat.tick}
              renderProjectedStagePanel={renderProjectedStagePanel}
            />
          )}

          {activeSubTab === 'restore' && !(isStoreAppMode || layout === 'mobile') && (
            <>
              {projectedRestoreMsg &&
                renderProjectedStagePanel(projectedRestoreMsg, '복원 기록 · 문서 구출')}
              <section
                data-allow-secretary-jump="true"
                aria-label="PC 복원 및 되돌리기"
                className="p-4 sm:p-5 rounded-xl bg-white border border-slate-200 flex flex-col gap-3"
              >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-[14px] font-bold text-slate-900">
                  문서 구출 · PC 손보기 되돌리기
                </span>
                <span className="text-[12px] text-slate-500">
                  언제든 오른쪽 비서에게 ‘원래대로 돌려줘’라고 입력해도 되돌릴 수 있습니다
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12.5px]">
                <div className="text-left p-4 rounded-xl bg-amber-50/45 border border-amber-200/75 flex flex-col justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <span className="font-bold text-amber-950 text-[13.5px]">
                      📄 미저장 문서 · 휴지통 복원
                    </span>
                    <span className="text-slate-600 leading-relaxed text-[12px]">
                      저장하지 않고 닫은 한글·엑셀·워드 임시본이나 최근 삭제한 파일을 찾아 복원합니다.
                    </span>
                  </div>
                  <button
                    type="button"
                    data-keep-dark="true"
                    onClick={() =>
                      window.dispatchEvent(
                        new CustomEvent('ghosti_toss_to_monster_chat', {
                          detail: { query: '저장 안 하고 닫은 문서나 휴지통 파일 찾아줘' },
                        })
                      )
                    }
                    className="inline-flex self-start items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0f1b33] hover:bg-[#172848] border border-teal-400/50 text-white font-semibold text-[11.5px] transition cursor-pointer shadow-xs"
                  >
                    <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-teal-400/25 text-teal-100 text-[10px] font-extrabold shrink-0">
                      1
                    </span>
                    <span>파일 복원 찾기</span>
                  </button>
                </div>

                <div className="text-left p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <span className="font-bold text-slate-900 text-[13.5px]">
                      🕰️ 최근 손보기 · 정리 복원 기록
                    </span>
                    <span className="text-slate-600 leading-relaxed text-[12px]">
                      최근 귀신비서가 실행한 보안앱 절전·정돈·정리 내역을 시간순으로 조회하고 원클릭으로 되돌립니다.
                    </span>
                  </div>
                  <button
                    type="button"
                    data-keep-dark="true"
                    onClick={() =>
                      window.dispatchEvent(
                        new CustomEvent('ghosti_toss_to_monster_chat', {
                          detail: { query: '최근 복원 기록 보여줘' },
                        })
                      )
                    }
                    className="inline-flex self-start items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0f1b33] hover:bg-[#172848] border border-teal-400/50 text-white font-semibold text-[11.5px] transition cursor-pointer shadow-xs"
                  >
                    <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-teal-400/25 text-teal-100 text-[10px] font-extrabold shrink-0">
                      2
                    </span>
                    <span>복원 기록 조회하기</span>
                  </button>
                </div>
              </div>
            </section>
            </>
          )}

          {activeSubTab === 'photo_clean' && (
            <>

          {excludedDevFolders.length > 0 && (
            <div className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[12px] text-slate-600 flex items-center gap-2">
              <span className="shrink-0">💻</span>
              <span className="break-keep">
                개발 프로젝트 폴더 <strong className="text-slate-800">{excludedDevFolders.length}개</strong> 사진 스캔 자동 제외 (
                {excludedDevFolders.slice(0, 3).join(', ')}
                {excludedDevFolders.length > 3 ? ` 외 ${excludedDevFolders.length - 3}개` : ''})
              </span>
            </div>
          )}

          {mobileGalleryLimitedAccess && isCapacitorNativeMobileRuntime() && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div className="flex flex-col gap-0.5 w-full md:flex-1 min-w-0">
                <span className="text-[13px] font-bold text-amber-950 break-keep">
                  현재 사진 접근 권한이 ‘선택한 사진만 허용’으로 설정되어 있습니다 ({displayPhotos.length}장 허용됨)
                </span>
                <span className="text-[12px] text-amber-900 break-keep">
                  전체 사진을 정리하려면 설정에서 전체 허용으로 변경하거나 사진을 추가 선택해 주세요.
                </span>
              </div>
              <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full md:w-auto shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    void syncMobileNativeGalleryAuto({
                      promptPermission: true,
                      forceExpandSelected: true,
                    })
                  }
                  className="py-2 px-3 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer whitespace-nowrap"
                >
                  사진 추가 선택
                </button>
                <button
                  type="button"
                  onClick={() => void openNativeAppPermissionSettings()}
                  className="py-2 px-3 rounded-lg bg-white hover:bg-slate-50 border border-amber-300 text-amber-950 text-[12px] font-medium cursor-pointer whitespace-nowrap"
                >
                  설정에서 전체 허용
                </button>
              </div>
            </div>
          )}

          {isDesktopWebMode && !zConnected && (
            <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[12.5px] text-amber-900 font-medium break-keep">
              내 PC 엔진 연결을 확인하고 있어요. 연결되기 전에는 다른 기기 사진이나 이전 캐시 사진을 섞어 띄우지 않으며, 연결 즉시 내 PC 사진만 정확히 불러옵니다.
            </div>
          )}

          {crossDeviceTierATrashIds.length > 0 && (
            <div className="px-3.5 py-2.5 rounded-xl bg-cyan-50 border border-cyan-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12.5px] text-cyan-950 font-semibold break-keep">
                💻 다른 기기에서 이미 비운 100% 동일 사진 {crossDeviceTierATrashIds.length}장이 남아 있습니다. (살려둔 베스트 컷은 자동 보호됨)
              </span>
              <button
                type="button"
                disabled={quarantineMoving}
                onClick={() => void handleTrashCrossDeviceMatched()}
                className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                {crossDeviceTierATrashIds.length}장 함께 비우기
              </button>
            </div>
          )}

          {remoteLedgerSnapshot && (
            <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="text-[12px] text-slate-700 break-keep">
                <strong className="text-slate-900">PC 원본 집결 완료 후 모바일 관리:</strong>{' '}
                충전을 기다리지 않고 폰 배터리·Wi-Fi 상태에 맞춰 터치에 방해 없이 자동 조절해 진행합니다. (배터리 20% 미만·LTE 구간만 자동 보호 대기)
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setMobilePostSyncMode(
                      'free_mobile_keep_thumb',
                      isCapacitorNativeMobileRuntime() ? 'mobile' : 'pc'
                    )
                  }
                  className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold border cursor-pointer ${
                    localPostSyncMode === 'free_mobile_keep_thumb'
                      ? 'bg-teal-600 text-white border-teal-600'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  PC 보관 완료본 폰 비우기 (가볍게)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setMobilePostSyncMode(
                      'mirror_originals_when_idle',
                      isCapacitorNativeMobileRuntime() ? 'mobile' : 'pc'
                    )
                  }
                  className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold border cursor-pointer ${
                    localPostSyncMode === 'mirror_originals_when_idle'
                      ? 'bg-teal-600 text-white border-teal-600'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  모바일도 원본으로 통일 (자동 조절)
                </button>
              </div>
            </div>
          )}

          {/* 6대 정리 탭 (무료 사진 4대 탭 + Pro 대용량·불량 동영상 + Pro 중복·구버전·깨진 문서) */}
          <div id="ghosti-photo-care-tabs-section" className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 scroll-mt-4">
            {TRASH_TABS_6.map((tab) => {
              const isVideoTab = tab.key === 'video';
              const isDocTab = tab.key === 'doc_clean';
              const isNonPhotoTab = isVideoTab || isDocTab;
              const items = isNonPhotoTab ? [] : activeTrash.filter((p) => matchesTrashTab(p, tab.key));
              const countVal = isVideoTab
                ? videoCleanupCandidates.length
                : isDocTab
                ? docCleanupCandidates.length
                : items.length;
              const bytes = isVideoTab
                ? videoCleanupTotalBytes
                : isDocTab
                ? docCleanupTotalBytes
                : items.reduce((a, p) => a + p.size, 0);
              const isSelected = currentTab === tab.key;
              const sampleThumbs =
                !isNonPhotoTab
                  ? items.length > 0
                    ? items.slice(0, 2)
                    : !isRealDeviceMode
                    ? FALLBACK_SAMPLE_TRASH_ITEMS[tab.key as 'screenshot' | 'memo' | 'blurry' | 'duplicate'].slice(0, 2)
                    : []
                  : [];

              const palette =
                tab.key === 'doc_clean'
                  ? {
                      active: 'bg-indigo-600 border-indigo-600 text-white shadow-xs',
                      idle: 'bg-white hover:bg-indigo-50/40 border-slate-200 hover:border-indigo-300 text-slate-900',
                      step: isSelected ? 'text-indigo-100' : 'text-indigo-600',
                      sub: isSelected ? 'text-indigo-100' : 'text-slate-500',
                      borderTop: isSelected ? 'border-indigo-500/70' : 'border-slate-100',
                    }
                  : tab.key === 'video'
                  ? {
                      active: 'bg-violet-600 border-violet-600 text-white shadow-xs',
                      idle: 'bg-white hover:bg-violet-50/40 border-slate-200 hover:border-violet-300 text-slate-900',
                      step: isSelected ? 'text-violet-100' : 'text-violet-600',
                      sub: isSelected ? 'text-violet-100' : 'text-slate-500',
                      borderTop: isSelected ? 'border-violet-500/70' : 'border-slate-100',
                    }
                  : tab.key === 'duplicate'
                  ? {
                      active: 'bg-teal-600 border-teal-600 text-white shadow-xs',
                      idle: 'bg-white hover:bg-teal-50/40 border-slate-200 hover:border-teal-300 text-slate-900',
                      step: isSelected ? 'text-teal-100' : 'text-teal-600',
                      sub: isSelected ? 'text-teal-100' : 'text-slate-500',
                      borderTop: isSelected ? 'border-teal-500/70' : 'border-slate-100',
                    }
                  : tab.key === 'memo'
                  ? {
                      active: 'bg-amber-600 border-amber-600 text-white shadow-xs',
                      idle: 'bg-white hover:bg-amber-50/40 border-slate-200 hover:border-amber-300 text-slate-900',
                      step: isSelected ? 'text-amber-100' : 'text-amber-600',
                      sub: isSelected ? 'text-amber-100' : 'text-slate-500',
                      borderTop: isSelected ? 'border-amber-500/70' : 'border-slate-100',
                    }
                  : tab.key === 'screenshot'
                  ? {
                      active: 'bg-sky-600 border-sky-600 text-white shadow-xs',
                      idle: 'bg-white hover:bg-sky-50/40 border-slate-200 hover:border-sky-300 text-slate-900',
                      step: isSelected ? 'text-sky-100' : 'text-sky-600',
                      sub: isSelected ? 'text-sky-100' : 'text-slate-500',
                      borderTop: isSelected ? 'border-sky-500/70' : 'border-slate-100',
                    }
                  : {
                      active: 'bg-rose-600 border-rose-600 text-white shadow-xs',
                      idle: 'bg-white hover:bg-rose-50/40 border-slate-200 hover:border-rose-300 text-slate-900',
                      step: isSelected ? 'text-rose-100' : 'text-rose-600',
                      sub: isSelected ? 'text-rose-100' : 'text-slate-500',
                      borderTop: isSelected ? 'border-rose-500/70' : 'border-slate-100',
                    };

              return (
                <button
                  key={tab.key}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    if (isCleanupPaused) {
                      setIsCleanupPaused(false);
                      setPausedSnapshot(null);
                      setActiveTrashCategoryFilter(tab.key as TrashCategory);
                      return;
                    }
                    if (currentTab === tab.key) {
                      setActiveTrashCategoryFilter('none');
                    } else {
                      setActiveTrashCategoryFilter(tab.key as TrashCategory);
                    }
                  }}
                  className={`text-left cursor-pointer rounded-xl p-3 transition-colors flex flex-col justify-between gap-2 border min-w-0 overflow-hidden ${
                    isSelected ? palette.active : palette.idle
                  }`}
                >
                  <div className="flex flex-col gap-1 w-full min-w-0">
                    <div className="flex items-center justify-between gap-1 w-full min-w-0">
                      <span className={`text-[11.5px] font-bold flex items-center gap-1 ${palette.step}`}>
                        <span>0{tab.stepNum}</span>
                        {tab.isProExecution && !isStoreAppMode && (
                          <span
                            className={`px-1 py-0.2 rounded text-[9.5px] font-bold leading-tight ${
                              isSelected
                                ? 'bg-white/20 text-white'
                                : 'bg-amber-100 text-amber-800 border border-amber-200'
                            }`}
                          >
                            Pro
                          </span>
                        )}
                      </span>
                      <span
                        className={`text-[10.5px] font-medium ${
                          isSelected ? 'text-white/90' : 'text-slate-400'
                        }`}
                      >
                        {isSelected ? '접기' : '보기'}
                      </span>
                    </div>

                    <span className="text-[13px] sm:text-[13.5px] font-bold tracking-tight break-keep leading-snug">
                      {tab.shortTitle}
                    </span>

                    <span className={`text-[11px] break-keep leading-snug ${palette.sub}`}>
                      {tab.subtitle}
                    </span>
                  </div>

                  {sampleThumbs.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5 min-w-0">
                      {sampleThumbs.map((sp) => (
                        <div
                          key={sp.id}
                          className="w-7 h-7 rounded overflow-hidden border border-slate-200 bg-slate-100 shrink-0"
                        >
                          <img
                            crossOrigin="anonymous"
                            src={sp.thumbUrl}
                            alt=""
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  <div className={`flex flex-wrap items-center justify-between gap-1 pt-2 border-t w-full min-w-0 ${palette.borderTop}`}>
                    <div className="flex items-baseline gap-1 whitespace-nowrap">
                      <span className="text-[14.5px] font-bold tabular-nums">
                        {countVal}
                      </span>
                      <span className={`text-[11px] ${isSelected ? 'text-white/80' : 'text-slate-500'}`}>
                        {isNonPhotoTab ? '개' : '장'}
                      </span>
                      {tab.key === 'duplicate' && activeDuplicateGroups.length > 0 && (
                        <span className={`text-[10.5px] font-medium ${isSelected ? 'text-white/80' : 'text-slate-500'}`}>
                          · {activeDuplicateGroups.length}세트
                        </span>
                      )}
                    </div>

                    <span className={`text-[10.5px] tabular-nums ${isSelected ? 'text-white/80' : 'text-slate-400'}`}>
                      {fmtMB(bytes)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {currentTab === 'none' && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[13px] text-slate-600 font-medium">
                {isCleanupPaused
                  ? '사진·영상 정리를 잠시 멈추었습니다. 위 항목을 누르면 언제든 다시 이어서 정리할 수 있습니다.'
                  : '위 5개 항목 중 하나를 선택하면 정리 후보 사진·영상을 확인할 수 있습니다.'}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsCleanupPaused(false);
                    setPausedSnapshot(null);
                    setActiveTrashCategoryFilter('duplicate');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[12px] font-medium cursor-pointer"
                >
                  중복·연사 보기 ({activeDuplicateGroups.length}세트)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsCleanupPaused(false);
                    setPausedSnapshot(null);
                    setActiveTrashCategoryFilter('all');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer"
                >
                    전체 후보 보기 ({liveActiveTrash.length}장)
                  </button>
                </div>
              </div>
            )}
            </>
          )}

          {/* 정리한 사진 복원 (복원·되돌리기 탭에서는 상시 노출, 사진 정리 탭에서도 직전 정리 토스트/Undo 배너 노출) */}
          {(activeSubTab === 'restore' || Boolean(lastQuarantineToast || lastUndoBatch)) &&
            (() => {
            const isIosNativeTrash = !zCoreBridge.isConnected && isCapacitorIosRuntime();
            const showFullRestoreList = activeSubTab === 'restore';
            return (
              <section
                id="ghosti-quarantine-restore-section"
                className="p-3.5 sm:p-4 rounded-xl bg-white border border-slate-200 flex flex-col gap-3"
              >
                {lastQuarantineToast && (
                  <div className="px-3.5 py-2.5 rounded-lg bg-teal-50/70 border border-teal-200/80 flex items-center justify-between gap-2 text-[12.5px] text-teal-900 font-medium">
                    <span className="whitespace-pre-line break-keep leading-relaxed">{lastQuarantineToast}</span>
                    <button
                      type="button"
                      onClick={() => useSaySeeStore.setState({ lastQuarantineToast: null })}
                      className="text-teal-700 hover:text-teal-950 text-[12px] font-semibold shrink-0 cursor-pointer"
                    >
                      닫기
                    </button>
                  </div>
                )}
                {lastUndoBatch && !isIosNativeTrash && (
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[13px] text-slate-800 font-medium break-keep">
                      방금 정리한 {lastUndoBatch.count}장({fmtMB(lastUndoBatch.savedBytes)})이 휴지통으로 이동되었습니다.
                    </span>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={quarantineMoving}
                        onClick={() => void undoLastQuarantine()}
                        className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer disabled:opacity-70 disabled:cursor-wait inline-flex items-center gap-1.5"
                      >
                        {quarantineMoving && quarantineOpKind === 'restore' && quarantineRestoreScope === 'undo' && (
                          <span className="inline-block w-3 h-3 rounded-full border-2 border-white border-t-transparent animate-spin" />
                        )}
                        {quarantineMoving && quarantineOpKind === 'restore' && quarantineRestoreScope === 'undo' ? '복원 중...' : '되돌리기'}
                      </button>
                      <button
                        type="button"
                        onClick={dismissUndoBatch}
                        className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                        title="닫기"
                      >
                        <span className="material-symbols-outlined text-[16px]">close</span>
                      </button>
                    </div>
                  </div>
                )}

                {showFullRestoreList && isIosNativeTrash && quarantinedPhotos.length > 0 && (
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="text-[12.5px] text-slate-700 leading-relaxed break-keep">
                      아이폰 보안 정책에 따라 ‘사진 → 최근 삭제된 항목’에 30일간 보관되며, 해당 메뉴에서 원본을 복원할 수 있습니다.
                    </p>
                  </div>
                )}

                {showFullRestoreList && (quarantinedPhotos.length > 0 ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowQuarantineDrawer((v) => !v)}
                        className="w-full sm:w-auto px-3.5 py-2 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 text-[12.5px] font-semibold flex items-center justify-between gap-2.5 cursor-pointer"
                      >
                        <span>
                          {isIosNativeTrash
                            ? `최근 정리 내역 (${quarantinedPhotos.length}장)`
                            : `휴지통 · 정리한 사진 복원 (${quarantinedPhotos.length}장)`}
                        </span>
                        <span className="text-slate-500 text-[11.5px]">
                          {showQuarantineDrawer ? '접기' : '목록 펼치기'}
                        </span>
                      </button>
                      {!isIosNativeTrash && (
                        <button
                          type="button"
                          disabled={quarantineMoving}
                          onClick={() =>
                            void restoreFromQuarantine(
                              quarantinedPhotos.map((p) => p.id),
                              'all'
                            )
                          }
                          className="px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer disabled:opacity-70 disabled:cursor-wait inline-flex items-center gap-1.5"
                        >
                          {quarantineMoving && quarantineOpKind === 'restore' && quarantineRestoreScope === 'all' && (
                            <span className="inline-block w-3 h-3 rounded-full border-2 border-white border-t-transparent animate-spin" />
                          )}
                          {quarantineMoving && quarantineOpKind === 'restore' && quarantineRestoreScope === 'all'
                            ? '전체 복원 중...'
                            : `전체 복원 (${quarantinedPhotos.length}장)`}
                        </button>
                      )}
                    </div>

                    {showQuarantineDrawer && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200 max-h-64 overflow-y-auto">
                        {quarantinedPhotos.map((qp) => {
                          const isThisRowRestoring =
                            quarantineMoving &&
                            quarantineOpKind === 'restore' &&
                            quarantineRestoreScope === 'single' &&
                            (quarantineRestoringIds.includes(qp.id) || quarantineRestoringIds.includes(qp.name));
                          return (
                            <div
                              key={qp.id}
                              className="p-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2.5"
                            >
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                <img
                                  crossOrigin="anonymous"
                                  src={qp.thumbUrl}
                                  alt=""
                                  loading="lazy"
                                  className="w-9 h-9 rounded object-cover border border-slate-200 shrink-0 bg-slate-100"
                                />
                                <span className="text-[11.5px] text-slate-800 font-medium break-all leading-snug">
                                  {qp.name}
                                </span>
                              </div>
                              {isIosNativeTrash ? (
                                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10.5px] font-medium shrink-0">
                                  30일 보관
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={quarantineMoving}
                                  onClick={() => void restoreFromQuarantine([qp.id], 'single')}
                                  className="px-2.5 py-1 rounded-md bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-wait inline-flex items-center gap-1"
                                >
                                  {isThisRowRestoring && (
                                    <span className="inline-block w-2.5 h-2.5 rounded-full border-2 border-white border-t-transparent animate-spin" />
                                  )}
                                  {isThisRowRestoring ? '복원 중...' : '복원'}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-slate-600">
                      <span className="font-semibold text-slate-700 inline-flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[16px] text-slate-500">delete</span>
                        {isIosNativeTrash ? '최근 정리 내역 (0장)' : '휴지통 · 정리한 사진 복원 (0장)'}
                      </span>
                      <span className="text-[12px] text-slate-400 break-keep">
                        정리한 사진이 생기면 여기서 1장씩 또는 전체 복원할 수 있어요.
                      </span>
                    </div>
                  ))}
              </section>
            );
          })()}

          {activeSubTab === 'photo_clean' && showDuplicatePickSection && (
            <div className="p-4 sm:p-5 rounded-xl bg-white border border-slate-200 flex flex-col gap-4">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
                <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[16px] md:text-[17px] text-slate-900 font-bold break-keep">
                      중복 · 연사 묶음 확인
                    </h2>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[12px] font-medium">
                      {activeDuplicateGroups.length > 0
                        ? `${activeDuplicateGroups.length}세트 · 정리 후보 ${dupCount}장`
                        : '0세트'}
                    </span>
                  </div>
                  {activeDuplicateGroups.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      {activeDuplicateGroups.length > 1 && (() => {
                        const totalSets = activeDuplicateGroups.length;
                        const clampedIdx = Math.min(activeDupSetIdx, Math.max(0, totalSets - 1));
                        const curGroup = activeDuplicateGroups[clampedIdx];
                        const curCnt = curGroup
                          ? curGroup.photoIds.filter((id) => {
                              const ph = photoById.get(id);
                              return ph && !ph.quarantined;
                            }).length
                          : 0;
                        const commitJump = (rawVal?: string) => {
                          const parsed = parseInt(String(rawVal ?? setJumpInput).replace(/[^0-9]/g, ''), 10);
                          if (!Number.isFinite(parsed)) {
                            setSetJumpInput(String(clampedIdx + 1));
                            return;
                          }
                          const targetNum = Math.min(totalSets, Math.max(1, parsed));
                          setShowAllDupSets(false);
                          setActiveDupSetIdx(targetNum - 1);
                          setSetJumpInput(String(targetNum));
                        };
                        const goToSet = (nextIdx: number) => {
                          const safeIdx = Math.min(totalSets - 1, Math.max(0, nextIdx));
                          setShowAllDupSets(false);
                          setActiveDupSetIdx(safeIdx);
                          setSetJumpInput(String(safeIdx + 1));
                        };
                        return (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={clampedIdx <= 0}
                              onClick={() => goToSet(clampedIdx - 1)}
                              className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 text-[12px] font-medium cursor-pointer whitespace-nowrap"
                            >
                              ‹ 이전
                            </button>
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                commitJump();
                              }}
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50"
                            >
                              <input
                                type="text"
                                inputMode="numeric"
                                aria-label="이동할 세트 번호"
                                value={setJumpInput}
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) => setSetJumpInput(e.target.value.replace(/[^0-9]/g, ''))}
                                onBlur={() => commitJump()}
                                className="w-11 px-1.5 py-0.5 rounded bg-white border border-slate-200 text-center text-[12px] font-semibold text-slate-900 focus:outline-none focus:border-slate-500"
                              />
                              <span className="text-[12px] text-slate-500 font-medium whitespace-nowrap">
                                / {totalSets} 세트
                              </span>
                              <button
                                type="submit"
                                className="px-2 py-0.5 rounded bg-teal-600 hover:bg-teal-700 text-white text-[11.5px] font-semibold cursor-pointer whitespace-nowrap"
                              >
                                이동
                              </button>
                            </form>
                            <button
                              type="button"
                              disabled={clampedIdx >= totalSets - 1}
                              onClick={() => goToSet(clampedIdx + 1)}
                              className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 text-[12px] font-medium cursor-pointer whitespace-nowrap"
                            >
                              다음 ›
                            </button>
                            <span className="text-[11.5px] text-slate-400 ml-1 whitespace-nowrap">
                              현재 세트 {curCnt}장
                            </span>
                          </div>
                        );
                      })()}
                      <p className="text-[12.5px] text-slate-500 leading-relaxed break-keep">
                        남길 대표 사진 1장을 확인한 뒤 [휴지통으로 이동]을 눌러 정리하세요. 다른 사진을 터치하면 대표 사진이 바뀝니다.
                      </p>
                    </div>
                  ) : (
                    <p className="text-[12.5px] text-slate-500">
                      {isPcBootLoading || dupCount > 0
                        ? '중복·연사 사진 묶음을 확인하고 있습니다...'
                        : '정리할 중복·연사 사진 묶음이 없습니다.'}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 shrink-0 self-start">
                  {activeDuplicateGroups.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setShowAllDupSets((v) => !v)}
                      className="px-3 py-1.5 rounded-lg text-[12px] font-medium border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer whitespace-nowrap"
                    >
                      {showAllDupSets ? '1세트씩 보기' : `전체 ${activeDuplicateGroups.length}세트 펼치기`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTrashCategoryFilter('none')}
                    className="px-3 py-1.5 rounded-lg text-[12px] font-medium border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer whitespace-nowrap"
                  >
                    접기
                  </button>
                </div>
              </div>

              {activeDuplicateGroups.length > 0 ? (
                <div className="flex flex-col gap-4">
                  {(showAllDupSets
                    ? activeDuplicateGroups.map((g, idx) => ({ group: g, gIdx: idx }))
                    : [
                        {
                          group:
                            activeDuplicateGroups[
                              Math.min(activeDupSetIdx, activeDuplicateGroups.length - 1)
                            ],
                          gIdx: Math.min(activeDupSetIdx, activeDuplicateGroups.length - 1),
                        },
                      ]
                  ).map(({ group, gIdx }) => {
                    const groupPhotos = group.photoIds
                      .map((id) => photoById.get(id))
                      .filter((p): p is NonNullable<typeof p> => Boolean(p && !p.quarantined));

                    const redundantCount = groupPhotos.filter((p) => p.id !== group.bestPhotoId).length;
                    const repPhoto = groupPhotos[0];
                    const sceneLabel =
                      repPhoto?.tags.find((t) => !t.includes('연사') && !t.includes('원본')) || '연사 묶음';

                    return (
                      <div
                        key={group.groupId}
                        className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col gap-3.5"
                      >
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                          <div className="flex flex-col gap-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-2 py-0.5 rounded bg-teal-600 text-white text-[11px] font-semibold">
                                세트 {gIdx + 1} / {activeDuplicateGroups.length} ({groupPhotos.length}장)
                              </span>
                              <span className="text-[11.5px] text-slate-500 font-medium">
                                {sceneLabel}
                              </span>
                            </div>
                            <p className="text-[13.5px] text-slate-900 font-semibold leading-snug break-keep">
                              선택된 대표 사진 1장만 남기고 나머지 {redundantCount}장을 휴지통으로 이동합니다.
                            </p>
                            <span className="text-[11.5px] text-slate-500 break-keep">
                              {isStoreAppMode || layout === 'mobile'
                                ? !zCoreBridge.isConnected && isCapacitorIosRuntime()
                                  ? '아이폰 ‘사진 → 최근 삭제된 항목’으로 이동하며 30일간 복원할 수 있습니다.'
                                  : '스마트폰 휴지통(30일 보관)으로 이동하며 아래 복원 목록에서 되돌릴 수 있습니다.'
                                : '시스템 휴지통으로 이동하며 아래 복원 목록에서 언제든 원래 위치로 되돌릴 수 있습니다.'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 w-full lg:w-auto">
                            {!showAllDupSets && activeDuplicateGroups.length > 1 && (
                              <div className="flex items-center gap-1 mr-1">
                                <button
                                  type="button"
                                  disabled={gIdx <= 0}
                                  onClick={() => setActiveDupSetIdx((prev) => Math.max(0, prev - 1))}
                                  className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11.5px] font-medium disabled:opacity-40 cursor-pointer"
                                >
                                  이전
                                </button>
                                <button
                                  type="button"
                                  disabled={gIdx >= activeDuplicateGroups.length - 1}
                                  onClick={() =>
                                    setActiveDupSetIdx((prev) =>
                                      Math.min(activeDuplicateGroups.length - 1, prev + 1)
                                    )
                                  }
                                  className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11.5px] font-medium disabled:opacity-40 cursor-pointer"
                                >
                                  다음
                                </button>
                              </div>
                            )}

                            <button
                              type="button"
                              disabled={quarantineMoving}
                              onClick={() =>
                                void pickBestInDuplicateGroup(group.groupId, group.bestPhotoId, true)
                              }
                              className="w-full sm:w-auto px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12.5px] font-semibold transition-colors cursor-pointer"
                            >
                              1장 남기고 {redundantCount}장 휴지통 이동
                            </button>

                            <button
                              type="button"
                              disabled={quarantineMoving}
                              onClick={() => {
                                setSkippedGroupIds((prev) => {
                                  const next = new Set(prev);
                                  next.add(group.groupId);
                                  return next;
                                });
                              }}
                              className="w-full sm:w-auto px-3 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 text-[12px] font-medium cursor-pointer"
                            >
                              건너뛰기
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                          {groupPhotos.map((ph, idx) => {
                            const isBestOriginal = ph.id === group.bestPhotoId;
                            return (
                              <div
                                key={ph.id}
                                data-keep-dark="true"
                                onClick={() =>
                                  void pickBestInDuplicateGroup(group.groupId, ph.id, false)
                                }
                                className={`group/card relative aspect-[4/5] rounded-lg overflow-hidden cursor-pointer bg-zinc-950 transition-all ${
                                  isBestOriginal
                                    ? 'ring-2 ring-slate-900 border-2 border-slate-900'
                                    : 'border border-slate-200 opacity-85 hover:opacity-100'
                                }`}
                              >
                                <img
                            crossOrigin="anonymous"
                                  src={ph.thumbUrl}
                                  alt={ph.name}
                                  loading="lazy"
                                  className="w-full h-full object-cover group-hover/card:scale-105 transition-transform duration-300"
                                />

                                <div
                                  className={`absolute top-2 left-2 px-2 py-0.5 rounded text-[10.5px] font-semibold ${
                                    isBestOriginal
                                      ? 'bg-white text-slate-900 shadow-xs'
                                      : 'bg-black/70 text-white'
                                  }`}
                                >
                                  {isBestOriginal ? '보존 (대표 1장)' : `정리 후보 #${idx + 1}`}
                                </div>

                                <div className="absolute inset-x-0 bottom-0 px-2.5 py-1.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-center justify-between">
                                  <span className="text-[10.5px] text-zinc-200 truncate pr-6">
                                    {ph.name}
                                  </span>
                                </div>

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedPhoto(ph, groupPhotos);
                                  }}
                                  title="크게 보기"
                                  className="absolute bottom-2 right-2 w-7 h-7 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center transition-colors z-10 cursor-pointer"
                                >
                                  <span className="material-symbols-outlined text-[15px]">zoom_in</span>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-8 rounded-xl bg-slate-50 border border-slate-200 text-center flex flex-col items-center gap-2">
                  <span className="material-symbols-outlined text-slate-400 text-[30px]">
                    {displayPhotos.length === 0 && (isStoreAppMode || layout === 'mobile')
                      ? 'add_photo_alternate'
                      : isPcBootLoading || dupCount > 0
                      ? 'hourglass_top'
                      : 'verified'}
                  </span>
                  <span className="text-[14.5px] text-slate-800 font-semibold break-keep">
                    {displayPhotos.length === 0 && (isStoreAppMode || layout === 'mobile')
                      ? mobileGalleryScanning
                        ? '사진첩을 확인하고 있습니다...'
                        : mobileGalleryPermissionDenied
                        ? '사진 접근 권한 허용이 필요합니다.'
                        : '표시할 사진이 없습니다.'
                      : isPcBootLoading || dupCount > 0
                      ? '내 PC의 중복·연사 사진 묶음을 확인하고 있습니다...'
                      : '중복되거나 연속으로 찍힌 사진 묶음이 없습니다.'}
                  </span>
                  {displayPhotos.length === 0 &&
                    isCapacitorNativeMobileRuntime() &&
                    !mobileGalleryScanning && (
                      <button
                        type="button"
                        onClick={() =>
                          mobileGalleryPermissionDenied
                            ? void openNativeAppPermissionSettings()
                            : void syncMobileNativeGalleryAuto({ promptPermission: true })
                        }
                        className="mt-1 px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12.5px] font-semibold cursor-pointer"
                      >
                        {mobileGalleryPermissionDenied ? '사진 접근 권한 허용' : '사진첩 다시 확인'}
                      </button>
                    )}
                  {skippedGroupIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setSkippedGroupIds(new Set())}
                      className="mt-1 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[12px] font-medium cursor-pointer"
                    >
                      건너뛴 세트({skippedGroupIds.size}개) 다시 보기
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 05 대용량·불량 동영상 정리 전용 패널 (깨진·검은 화면·2초↓ 오촬영·500MB↑ 대용량·480p↓ 저화질) */}
          {activeSubTab === 'photo_clean' && currentTab === 'video' && (
            <section className="p-4 sm:p-5 rounded-xl bg-white border border-slate-200 flex flex-col gap-4">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
                <div className="flex flex-col gap-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[16px] md:text-[17px] text-slate-900 font-bold break-keep">
                      🎬 대용량·불량 동영상 정리
                    </h2>
                    <span className="px-2 py-0.5 rounded bg-violet-50 text-violet-700 text-[12px] font-semibold border border-violet-200">
                      {videoCleanupCandidates.length}개 · {fmtMB(videoCleanupTotalBytes)}
                    </span>
                    {!isStoreAppMode && (
                      <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 text-[11px] font-bold border border-amber-200">
                        진단 무료 · 정리 실행 {effectiveProStatus.isPro ? effectiveProStatus.badge : '👑 Pro'}
                      </span>
                    )}
                  </div>
                  <p className="text-[12px] text-slate-500 leading-relaxed break-keep">
                    깨진 파일·검은 화면·2초 이하 오촬영은 기본 체크되며, <strong>500MB 이상 대용량 및 저화질(480p 이하) 영상은 중요 추억 오삭제 방지를 위해 기본 체크 해제</strong>되어 있습니다. 발견 건수·용량 진단은 평생 무료로 확인하실 수 있습니다.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {keptVideoCount > 0 && (
                    <button
                      type="button"
                      onClick={handleResetKeptVideos}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[12px] font-semibold cursor-pointer"
                    >
                      🔄 남겨둔 {keptVideoCount}개 다시 검토하기
                    </button>
                  )}
                  {videoCleanupCandidates.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedVideoCleanupKeys.size === videoCleanupCandidates.length) {
                            setSelectedVideoCleanupKeys(new Set());
                          } else {
                            setSelectedVideoCleanupKeys(
                              new Set(videoCleanupCandidates.map((c) => c.quarantineKey))
                            );
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[12px] font-semibold cursor-pointer"
                      >
                        {selectedVideoCleanupKeys.size === videoCleanupCandidates.length ? '전체 해제' : '전체 선택'}
                      </button>
                      <button
                        type="button"
                        disabled={videoCleanupMoving || selectedVideoCleanupKeys.size === 0}
                        onClick={() => void handleMoveSelectedVideosToTrash()}
                        className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-[12.5px] font-bold cursor-pointer"
                      >
                        {videoCleanupMoving
                          ? '휴지통 이동 중...'
                          : effectiveProStatus.isPro || isStoreAppMode
                          ? `선택한 ${selectedVideoCleanupKeys.size}개 휴지통으로 정리하기`
                          : `👑 선택한 ${selectedVideoCleanupKeys.size}개 휴지통으로 정리하기 (Pro)`}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {videoCleanupToast && (
                <div className="px-3.5 py-2.5 rounded-lg bg-violet-50 border border-violet-200 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-violet-900 font-medium">
                  <span>{videoCleanupToast}</span>
                  <div className="flex items-center gap-2">
                    {lastVideoUndoBatch && (
                      <button
                        type="button"
                        disabled={videoCleanupMoving}
                        onClick={() => void handleUndoLastVideoTrash()}
                        className="px-2.5 py-1 rounded-md bg-violet-600 hover:bg-violet-700 text-white text-[11.5px] font-bold cursor-pointer"
                      >
                        ↩️ 방금 정리한 {lastVideoUndoBatch.count}개 되돌리기
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setVideoCleanupToast(null)}
                      className="text-violet-600 hover:text-violet-900 text-[11.5px] font-semibold cursor-pointer"
                    >
                      닫기
                    </button>
                  </div>
                </div>
              )}

              {videoCleanupCandidates.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {videoCleanupCandidates.map((cand) => {
                    const checked = selectedVideoCleanupKeys.has(cand.quarantineKey);
                    const badgeClass =
                      cand.reasonTone === 'rose'
                        ? 'bg-rose-100 text-rose-700 border-rose-200'
                        : cand.reasonTone === 'amber'
                        ? 'bg-amber-100 text-amber-800 border-amber-200'
                        : cand.reasonTone === 'indigo'
                        ? 'bg-indigo-100 text-indigo-700 border-indigo-200'
                        : 'bg-violet-100 text-violet-700 border-violet-200';
                    const durSec = Math.max(0, Math.round(cand.video.durationSec || 0));
                    const durLabel =
                      durSec >= 60
                        ? `${Math.floor(durSec / 60)}분 ${durSec % 60}초`
                        : `${durSec}초`;
                    return (
                      <div
                        key={cand.quarantineKey}
                        onClick={() => toggleVideoCleanupKey(cand.quarantineKey)}
                        className={`rounded-xl border p-3 flex flex-col gap-2.5 cursor-pointer transition-colors ${
                          checked
                            ? 'border-violet-500 bg-violet-50/40 ring-1 ring-violet-400/40'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleVideoCleanupKey(cand.quarantineKey)}
                              onClick={(e) => e.stopPropagation()}
                              className="w-4 h-4 accent-violet-600 cursor-pointer shrink-0"
                            />
                            <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold shrink-0 ${badgeClass}`}>
                              {cand.reasonLabel}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handlePreviewVideoCandidate(cand);
                            }}
                            className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer shrink-0"
                          >
                            ▶ 미리보기
                          </button>
                        </div>

                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-16 h-12 rounded-lg overflow-hidden bg-slate-900 border border-slate-200 shrink-0 flex items-center justify-center">
                            {cand.video.thumbUrl ? (
                              <img
                                crossOrigin="anonymous"
                                src={cand.video.thumbUrl}
                                alt=""
                                loading="lazy"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-lg">🎬</span>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] font-semibold text-slate-900 truncate" title={cand.video.title || cand.quarantineKey}>
                              {cand.video.title || cand.quarantineKey}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span>{cand.video.resolution || '해상도 미상'}</span>
                              <span>·</span>
                              <span>{durLabel}</span>
                              <span>·</span>
                              <span>{fmtMB(cand.sizeBytes)}</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-8 rounded-xl bg-slate-50 border border-slate-200 text-center flex flex-col items-center gap-2">
                  <span className="text-2xl">✨</span>
                  <span className="text-[14px] text-slate-800 font-semibold">
                    정리가 필요한 대용량·불량 동영상이 없습니다!
                  </span>
                  <span className="text-[12px] text-slate-500">
                    현재 내 기기 동영상({(videoSceneItems || []).length}개) 중 손상 파일·검은 화면·2초↓ 오촬영·500MB↑ 대용량·480p↓ 저화질 후보가 발견되지 않았어요.
                  </span>
                  {keptVideoCount > 0 && (
                    <button
                      type="button"
                      onClick={handleResetKeptVideos}
                      className="mt-2 px-3.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[12px] font-semibold cursor-pointer"
                    >
                      🔄 남겨둔 영상 {keptVideoCount}개 다시 검토하기
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {/* 06 중복·구버전·깨진 문서 정리 전용 패널 (0바이트 / 해시 동일 중복 / 같은 폴더 최종·진짜최종 구버전 최신 1개 자동 보호) */}
          {activeSubTab === 'photo_clean' && currentTab === 'doc_clean' && (
            <section className="p-4 sm:p-5 rounded-xl bg-white border border-slate-200 flex flex-col gap-4">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
                <div className="flex flex-col gap-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[16px] md:text-[17px] text-slate-900 font-bold break-keep">
                      📄 중복·구버전·깨진 문서 정리
                    </h2>
                    <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[12px] font-semibold border border-indigo-200">
                      {docCleanupCandidates.length}개 · {fmtMB(docCleanupTotalBytes)}
                    </span>
                    {!isStoreAppMode && (
                      <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 text-[11px] font-bold border border-amber-200">
                        진단 무료 · 정리 실행 {effectiveProStatus.isPro ? effectiveProStatus.badge : '👑 Pro'}
                      </span>
                    )}
                  </div>
                  <p className="text-[12px] text-slate-500 leading-relaxed break-keep">
                    0바이트 깨진 문서와 <strong>같은 폴더 내 100% 중복 복제본</strong>만 기본 체크되며, <strong>다른 폴더 간 중복(백업본 보호) 및 ‘최종·진짜최종·v1/v2’ 이전 버전은 오삭제 방지를 위해 기본 체크 해제</strong>되어 있습니다. (완전 삭제가 아닌 휴지통 이동 · 즉시 되돌리기 지원)
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {keptDocCount > 0 && (
                    <button
                      type="button"
                      onClick={handleResetKeptDocs}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[12px] font-semibold cursor-pointer"
                    >
                      🔄 남겨둔 {keptDocCount}개 다시 검토하기
                    </button>
                  )}
                  {docCleanupCandidates.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedDocCleanupKeys.size === docCleanupCandidates.length) {
                            setSelectedDocCleanupKeys(new Set());
                          } else {
                            setSelectedDocCleanupKeys(
                              new Set(docCleanupCandidates.map((c) => c.quarantineKey))
                            );
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[12px] font-semibold cursor-pointer"
                      >
                        {selectedDocCleanupKeys.size === docCleanupCandidates.length ? '전체 해제' : '전체 선택'}
                      </button>
                      <button
                        type="button"
                        disabled={docCleanupMoving || selectedDocCleanupKeys.size === 0}
                        onClick={() => void handleMoveSelectedDocsToTrash()}
                        className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-[12.5px] font-bold cursor-pointer"
                      >
                        {docCleanupMoving
                          ? '휴지통 이동 중...'
                          : effectiveProStatus.isPro || isStoreAppMode
                          ? `선택한 ${selectedDocCleanupKeys.size}개 휴지통으로 정리하기`
                          : `👑 선택한 ${selectedDocCleanupKeys.size}개 휴지통으로 정리하기 (Pro)`}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {docCleanupToast && (
                <div className="px-3.5 py-2.5 rounded-lg bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-indigo-900 font-medium">
                  <span>{docCleanupToast}</span>
                  <div className="flex items-center gap-2">
                    {lastDocUndoBatch && (
                      <button
                        type="button"
                        disabled={docCleanupMoving}
                        onClick={() => void handleUndoLastDocTrash()}
                        className="px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-[11.5px] font-bold cursor-pointer"
                      >
                        ↩️ 방금 정리한 {lastDocUndoBatch.count}개 되돌리기
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDocCleanupToast(null)}
                      className="text-indigo-600 hover:text-indigo-900 text-[11.5px] font-semibold cursor-pointer"
                    >
                      닫기
                    </button>
                  </div>
                </div>
              )}

              {docCleanupCandidates.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {docCleanupCandidates.map((cand) => {
                    const checked = selectedDocCleanupKeys.has(cand.quarantineKey);
                    const badgeClass =
                      cand.reasonTone === 'rose'
                        ? 'bg-rose-100 text-rose-700 border-rose-200'
                        : cand.reasonTone === 'amber'
                        ? 'bg-amber-100 text-amber-800 border-amber-200'
                        : 'bg-indigo-100 text-indigo-700 border-indigo-200';
                    const sizeText =
                      cand.sizeBytes === 0
                        ? '0 B'
                        : cand.sizeBytes < 1024 * 1024
                        ? `${Math.max(1, Math.round(cand.sizeBytes / 1024))} KB`
                        : fmtMB(cand.sizeBytes);
                    return (
                      <div
                        key={cand.quarantineKey}
                        onClick={() => toggleDocCleanupKey(cand.quarantineKey)}
                        className={`rounded-xl border p-3 flex flex-col gap-2 cursor-pointer transition-colors ${
                          checked
                            ? 'border-indigo-500 bg-indigo-50/40 ring-1 ring-indigo-400/40'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleDocCleanupKey(cand.quarantineKey)}
                              onClick={(e) => e.stopPropagation()}
                              className="w-4 h-4 accent-indigo-600 cursor-pointer shrink-0"
                            />
                            <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold shrink-0 ${badgeClass}`}>
                              {cand.reasonLabel}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10.5px] font-bold uppercase shrink-0">
                              {cand.doc.ext || 'DOC'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleOpenDocCandidateFolder(cand);
                            }}
                            className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer shrink-0"
                          >
                            📂 폴더 열기
                          </button>
                        </div>

                        <div className="min-w-0">
                          <div className="text-[12.5px] font-semibold text-slate-900 truncate" title={cand.doc.path || cand.doc.fileName}>
                            {cand.doc.fileName}
                          </div>
                          <div className="text-[11px] text-indigo-700/90 mt-0.5 truncate" title={cand.reasonDetail}>
                            {cand.reasonDetail}
                          </div>
                          {cand.reason === 'duplicate_hash' && cand.keptPeerFolder && cand.candidateFolder && (
                            <div
                              className="text-[10.5px] text-amber-800 bg-amber-50/90 border border-amber-200/80 rounded px-1.5 py-0.5 mt-1 truncate"
                              title={`보존: ${cand.keptPeerFolder} ⇄ 정리 후보: ${cand.candidateFolder}`}
                            >
                              보존 {cand.keptPeerFolder} ⇄ 후보 {cand.candidateFolder}
                            </div>
                          )}
                          <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span>{cand.doc.modified || cand.doc.date}</span>
                            <span>·</span>
                            <span>{sizeText}</span>
                            <span>·</span>
                            <span className="truncate max-w-[140px]">{cand.doc.deviceSource}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-8 rounded-xl bg-slate-50 border border-slate-200 text-center flex flex-col items-center gap-2">
                  <span className="text-2xl">✨</span>
                  <span className="text-[14px] text-slate-800 font-semibold">
                    정리가 필요한 중복·구버전·깨진 문서가 없습니다!
                  </span>
                  <span className="text-[12px] text-slate-500">
                    현재 색인된 내 PC 문서({(localDocuments || []).length}개) 중 0바이트 손상 파일·내용 중복·같은 폴더 구버전 후보가 발견되지 않았어요.
                  </span>
                  {keptDocCount > 0 && (
                    <button
                      type="button"
                      onClick={handleResetKeptDocs}
                      className="mt-2 px-3.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[12px] font-semibold cursor-pointer"
                    >
                      🔄 남겨둔 문서 {keptDocCount}개 다시 검토하기
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {/* 메모·영수증 / 스크린샷 / 흔들림 탭 */}
          {activeSubTab === 'photo_clean' && currentTab !== 'duplicate' && currentTab !== 'video' && currentTab !== 'doc_clean' && currentTab !== 'none' && (
            <section className="p-4 sm:p-5 rounded-xl bg-white border border-slate-200 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[16px] text-slate-900 font-bold">
                      {TRASH_TABS_6.find((t) => t.key === currentTab)?.title || '전체 정리 후보'}
                    </h2>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[12px] font-medium">
                      {isShowingSamplePreview
                        ? `샘플 ${filteredCandidates.length}장`
                        : `${filteredCandidates.length}장`}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-slate-500">
                    체크를 푼 사진은 <strong>'남겨둘 항목'으로 저장되어 다음부터 정리 목록에 안 뜹니다.</strong>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {keptPhotoCount > 0 && (
                    <button
                      type="button"
                      onClick={handleResetKeptPhotos}
                      className="px-3 py-1.5 rounded-lg text-[12px] font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                    >
                      🔄 남겨둔 {keptPhotoCount}장 다시 검토하기
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTrashCategoryFilter('duplicate')}
                    className="px-3 py-1.5 rounded-lg text-[12px] font-medium border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                  >
                    중복·연사 ({activeDuplicateGroups.length}세트)
                  </button>
                  {!isShowingSamplePreview && realFilteredCandidates.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => selectAllTrashInFilter(realFilteredCandidates.map((p) => p.id))}
                        className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[12px] font-medium cursor-pointer"
                      >
                        전체 선택
                      </button>
                      <button
                        type="button"
                        onClick={clearTrashSelection}
                        className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-500 text-[12px] cursor-pointer"
                      >
                        선택 해제
                      </button>
                      <button
                        type="button"
                        disabled={activeSelectedPhotos.length === 0 || quarantineMoving}
                        onClick={() => void moveSelectedToQuarantine(realFilteredCandidates.map((p) => p.id))}
                        className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        선택한 {activeSelectedPhotos.length}장 ({fmtMB(selectedBytes)}) 휴지통 이동
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTrashCategoryFilter('none')}
                    className="px-3 py-1.5 rounded-lg text-[12px] font-medium border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                  >
                    접기
                  </button>
                </div>
              </div>

              {currentTab === 'memo' && (
                <div className="flex flex-col gap-2 pb-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { key: '1y' as MemoAgeFilter, label: '1년 이상 경과 (기본)', count: liveCleanupSummary.memoCount1y },
                        { key: '3m' as MemoAgeFilter, label: '3개월 이상 경과', count: liveCleanupSummary.memoCount3m },
                        { key: 'all' as MemoAgeFilter, label: '전체 보기', count: liveCleanupSummary.memoCountAll },
                      ] as const
                    ).map((opt) => {
                      const active = memoAgeFilter === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setMemoAgeFilter(opt.key)}
                          className={`px-3 py-1 rounded-full text-[12px] font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-teal-600 text-white border-teal-600'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label} · {opt.count}장
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[12px] text-slate-500 break-keep">
                    {memoAgeFilter === 'all'
                      ? '최근 30일 이내 촬영분은 실수 방지를 위해 기본 체크 해제 상태로 표시됩니다. 체크 해제해 살려둔 사진은 다음 스캔에서 자동 제외됩니다.'
                      : '신분증·계약서·사업자등록증 등 중요 서류는 자동 보호되며, 체크 해제해 살려둔 사진은 다음 스캔에서 자동 제외됩니다.'}
                  </p>
                </div>
              )}

              {filteredCandidates.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {filteredCandidates.map((photo) => {
                    const isChecked = selectedTrashIds.has(photo.id);
                    const tabMeta =
                      TRASH_TABS_6.find((t) => matchesTrashTab(photo, t.key)) || TRASH_TABS_6[1];

                    return (
                      <div
                        key={photo.id}
                        data-keep-dark="true"
                        onClick={() => setSelectedPhoto(photo, filteredCandidates)}
                        className={`group relative rounded-lg overflow-hidden bg-zinc-950 transition-all cursor-pointer border ${
                          isChecked
                            ? 'border-slate-900 ring-2 ring-slate-900'
                            : 'border-slate-200 opacity-90 hover:opacity-100'
                        }`}
                      >
                        <div className="relative aspect-[4/5] w-full overflow-hidden bg-zinc-950">
                          <img
                            crossOrigin="anonymous"
                            src={photo.thumbUrl}
                            alt={photo.name}
                            loading="lazy"
                            onError={(e) => {
                              const imgEl = e.currentTarget;
                              const retryCount = Number(imgEl.dataset.retry || '0');
                              if (retryCount >= 2) return;
                              imgEl.dataset.retry = String(retryCount + 1);
                              const baseUrl =
                                retryCount === 0 && photo.thumbUrl
                                  ? photo.thumbUrl
                                  : photo.fullUrl || photo.thumbUrl;
                              if (!baseUrl) return;
                              const sep = baseUrl.includes('?') ? '&' : '?';
                              window.setTimeout(() => {
                                imgEl.src = `${baseUrl}${sep}_r=${retryCount + 1}`;
                              }, 600 * (retryCount + 1));
                            }}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />

                          <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75">
                            <span className="text-[10.5px] font-medium text-white">
                              {currentTab === 'memo'
                                ? formatPhotoElapsedFactKo(photo)
                                : tabMeta.shortBadge}
                            </span>
                          </div>
                          {currentTab === 'memo' && isRecentWithin30Days(photo) && (
                            <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-amber-500/90">
                              <span className="text-[10px] font-semibold text-white">
                                최근 30일 이내 · 기본 해제
                              </span>
                            </div>
                          )}

                          {!isShowingSamplePreview && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleTrashSelection(photo.id);
                              }}
                              title={isChecked ? '선택 해제' : '선택'}
                              className={`absolute top-2 right-2 w-7 h-7 rounded-md flex items-center justify-center transition-colors z-10 cursor-pointer ${
                                isChecked
                                  ? 'bg-white text-slate-900 font-bold shadow-xs'
                                  : 'bg-black/65 hover:bg-black/85 border border-white/25 text-white/60 hover:text-white'
                              }`}
                            >
                              <span className="material-symbols-outlined text-[16px]">check</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedPhoto(photo, filteredCandidates);
                            }}
                            title="크게 보기"
                            className="absolute bottom-2 right-2 w-7 h-7 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center transition-colors z-10 cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[15px]">zoom_in</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-8 rounded-xl bg-slate-50 border border-slate-200 text-center flex flex-col items-center gap-2">
                  <span className="material-symbols-outlined text-slate-400 text-[30px]">verified</span>
                  <span className="text-[14.5px] text-slate-800 font-semibold break-keep">
                    이 항목에 정리할 사진이 없습니다.
                  </span>
                </div>
              )}
            </section>
          )}
          <SilentIndexingStatusBar variant="search-bar" />
        </GhostSecretaryFirstGuard>

        {/* 우측: 귀신비서 대화창 */}
        <div className="order-first xl:order-none xl:sticky xl:top-[74px]">
          <MonsterStandardChatColumn
            sourceTab="trash"
            externalQueryTrigger={externalQueryTrigger}
            showWelcomeQuickCareActions={true}
            onHealthRecordAdded={() => {}}
            onTriggerOsRepair={(symptomQuery) => {
              void useSaySeeStore.getState().submitSetupMonsterQuery(symptomQuery);
              useSaySeeStore.getState().setShowSetupMonsterModal(true, layout === 'mobile' ? 'mobile' : 'pc');
            }}
            onJumpToSearch={(kw) => {
              const cleanKw = (kw || '').trim();
              if (layout === 'mobile' || isMobileOrStoreView) {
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
              if (zCoreBridge.isConnected && cleanKw) {
                void openRealGhostSearchWindowViaDaemon('medium', cleanKw);
                return;
              }
              try {
                sessionStorage.setItem('ghosti_pending_ghost_search_query', cleanKw);
              } catch {
                /* ignore */
              }
              setDesktopTab('dashboard');
              void runTextQuery(cleanKw);
            }}
            onToast={(msg) => useSaySeeStore.setState({ lastQuarantineToast: msg })}
          />
        </div>
      </div>

      {showScrollTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="맨 위로 이동"
          title="맨 위로 올라가기"
          className={`fixed right-5 ${
            layout === 'mobile' ? 'bottom-24' : 'bottom-6'
          } z-[95] inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-slate-900/90 hover:bg-slate-800 text-white text-[12px] font-semibold shadow-lg border border-white/15 backdrop-blur-xs cursor-pointer transition-all`}
        >
          <span className="material-symbols-outlined text-[16px]">arrow_upward</span>
          <span>맨 위로</span>
        </button>
      )}
    </div>
  );
};
