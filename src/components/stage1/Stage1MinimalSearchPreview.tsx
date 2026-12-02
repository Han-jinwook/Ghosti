import React, { useEffect, useMemo, useState } from 'react';
import { useSaySeeStore } from '../../store/useSaySeeStore';
import {
  getPhotoAutoRotationStyle,
  usePhotoAutoRotationVersion,
} from '../../services/ai/photoOrientationStore';
import type { PhotoItem } from '../../types/saysee';
import {
  analyzeKoreanSearchQuery,
  cleanVideoTimestampLabel,
  ensureTextQueryEncoderLoaded,
  expandUnifiedSearchTokenVariants,
  extractKoStems,
  groupBurstSearchResults,
  matchKoTokenInStems,
  resolveVideoCardThumbUrl,
  stripCollisionKeySuffix,
} from '../../services/aiEngine';
import {
  buildDocPreviewSnippet,
  extractLocalArchiveOneClick,
  formatVideoCardOcrSummary,
  isSmartArchiveDoc,
  openLocalDocWithMissingGuard,
  renderDocTextWithInlineCredentialCopy,
  renderHighlightedDocText,
  resolveDocExtBadge,
  maskSensitiveDocText,
} from '../searchModals/docAndVideoFormatUtils';
import {
  loadRecentSearches,
  pushRecentSearch,
} from '../../services/recentSearchHistory';
import {
  handleLocalPhotoImgError,
  requestConnectMyComputer,
  zCoreBridge,
} from '../../services/zCoreBridge';
import {
  silentIndexingBrake,
  type SilentIndexingBrakeSnapshot,
} from '../../services/silentIndexingBrake';
import { SilentIndexingStatusBar } from '../SilentIndexingStatusBar';
import { isCapacitorNativeMobileRuntime } from '../../services/ghostiMobileCareBridge';
import { VoiceActorControlPill } from '../VoiceActorControlPill';
import { isMobileVoiceEnvironment, unlockMobileAudioOnUserGesture } from '../../services/setupMonsterTts';
import {
  SEARCH_STAGE_PC_ROLLING_PLACEHOLDERS_10,
  SEARCH_STAGE_MOBILE_ROLLING_PLACEHOLDERS_10,
  getAndAdvanceSessionPlaceholderStartIndex,
} from '../../services/weeklyCareAndPlaceholderEngine';
import { GhostPhotoOcrTeleportModal } from '../GhostPhotoOcrTeleportModal';
import { jumpToGhostSecretary } from '../GhostSecretaryFirstGuard';
import { GhostLabelerActionButton } from '../GhostLabelerActionButton';
import {
  DEMO_SEARCH_SAMPLE_DOCS_2,
  DEMO_SEARCH_SAMPLE_PHOTOS_2,
  DEMO_SEARCH_SAMPLE_VIDEOS_2,
} from './stage1DemoSamples';
import { ExternalDrivePromptBanner } from './ExternalDrivePromptBanner';

const STAGE1_ROLLING_INTERVAL_MS = 180_000;

function extractItemDriveLetter(item: unknown): string {
  if (!item || typeof item !== 'object') return 'C';
  const rec = item as Record<string, unknown>;
  const pathCandidates = [
    rec.fullPath,
    rec.filePath,
    rec.localPath,
    rec.path,
    rec.deviceSource,
    rec.locationKo,
  ];
  for (const cand of pathCandidates) {
    const s = String(cand || '').trim();
    if (!s) continue;
    const mPath = s.match(/^([A-Za-z]):[\\/]/);
    if (mPath) return mPath[1].toUpperCase();
    const mBadge = s.match(/(?:^|[\s🔌])([A-Za-z]):(?:\s|\\|$)/);
    if (mBadge) return mBadge[1].toUpperCase();
    const mKor = s.match(/\b([A-Za-z])\s*드라이브/i);
    if (mKor) return mKor[1].toUpperCase();
    if (/구글\s*드라이브|google\s*drive/i.test(s)) return 'G';
  }
  return 'C';
}

function formatDriveFilterOptionLabel(letter: string): string {
  const up = letter.toUpperCase();
  if (up === 'ALL') return '전체 드라이브';
  if (up === 'C') return 'C: 내 PC';
  if (up === 'G') return 'G: 구글 드라이브';
  if (up === 'S') return 'S: 업무 공유';
  return `${up}: 드라이브`;
}

function parseNaturalDrivePrefixFromQuery(rawQuery: string): {
  driveLetter: string | null;
  cleanedQuery: string;
} {
  const q = rawQuery.trim();
  if (!q) return { driveLetter: null, cleanedQuery: '' };
  const mGoogle = q.match(/^(?:g\s*드라이브|g:|구글\s*드라이브)(?:\s+에서|\s*에서|\s+)(.*)$/i);
  if (mGoogle) {
    return { driveLetter: 'G', cleanedQuery: (mGoogle[1] || '').trim() };
  }
  if (/^(?:g\s*드라이브|g:|구글\s*드라이브)$/i.test(q)) {
    return { driveLetter: 'G', cleanedQuery: '' };
  }
  const mDrive = q.match(/^([A-Za-z])(?:\s*드라이브|:)(?:\s+에서|\s*에서|\s+)(.*)$/i);
  if (mDrive) {
    return {
      driveLetter: mDrive[1].toUpperCase(),
      cleanedQuery: (mDrive[2] || '').trim(),
    };
  }
  const mDriveOnly = q.match(/^([A-Za-z])(?:\s*드라이브|:)$/i);
  if (mDriveOnly) {
    return { driveLetter: mDriveOnly[1].toUpperCase(), cleanedQuery: '' };
  }
  return { driveLetter: null, cleanedQuery: q };
}

const Stage1IsolatedSearchInputForm: React.FC<{
  initialQuery: string;
  initialized: boolean;
  hasExecutedUserSearch: boolean;
  activeQuery: string;
  searchSpace: 'gallery' | 'video' | 'vault';
  searchPlaceholderPool: readonly string[];
  allowMobileVoice: boolean;
  isListening: boolean;
  clearSignal: number;
  onExecuteQuery: (q: string) => Promise<void>;
  onToggleMic: () => void;
}> = React.memo(
  ({
    initialQuery,
    initialized,
    hasExecutedUserSearch,
    activeQuery,
    searchSpace,
    searchPlaceholderPool,
    allowMobileVoice,
    isListening,
    clearSignal,
    onExecuteQuery,
    onToggleMic,
  }) => {
    const [textInput, setTextInput] = useState(() => {
      if (initialQuery && initialQuery.trim()) return initialQuery.trim();
      if (typeof window !== 'undefined') {
        const qParam = new URLSearchParams(window.location.search).get('q');
        if (qParam && qParam.trim()) return qParam.trim();
      }
      if (
        hasExecutedUserSearch &&
        activeQuery &&
        !activeQuery.startsWith('전체 갤러리 사진') &&
        !activeQuery.startsWith('동영상 ') &&
        !activeQuery.startsWith('최근 서류 ')
      ) {
        return activeQuery;
      }
      return '';
    });
    const [isInputFocused, setIsInputFocused] = useState(false);
    const consumedInitialQueryRef = React.useRef<string>('');
    const lastClearSignalRef = React.useRef<number>(clearSignal);

    useEffect(() => {
      const onExternalForceQuery = (e: Event) => {
        const qExt = String((e as CustomEvent<{ query?: string }>).detail?.query || '').trim();
        if (!qExt) return;
        setIsInputFocused(false);
        setTextInput(qExt);
      };
      window.addEventListener('ghosti_external_force_query', onExternalForceQuery);
      return () => window.removeEventListener('ghosti_external_force_query', onExternalForceQuery);
    }, []);

    useEffect(() => {
      if (clearSignal !== lastClearSignalRef.current) {
        lastClearSignalRef.current = clearSignal;
        setTextInput('');
      }
    }, [clearSignal]);

    useEffect(() => {
      const q = (initialQuery || '').trim();
      if (q && initialized && consumedInitialQueryRef.current !== q) {
        consumedInitialQueryRef.current = q;
        setTextInput(q);
        if (!hasExecutedUserSearch || activeQuery !== q) {
          void onExecuteQuery(q);
        }
        return;
      }
      if (
        !isInputFocused &&
        hasExecutedUserSearch &&
        activeQuery &&
        !activeQuery.startsWith('전체 갤러리 사진') &&
        !activeQuery.startsWith('동영상 ') &&
        !activeQuery.startsWith('최근 서류 ')
      ) {
        setTextInput(activeQuery);
      }
    }, [initialQuery, initialized, hasExecutedUserSearch, activeQuery, isInputFocused, onExecuteQuery]);

    const [rollingSearchIdx, setRollingSearchIdx] = useState<number>(() =>
      getAndAdvanceSessionPlaceholderStartIndex(10)
    );

    useEffect(() => {
      if (isInputFocused || textInput.trim().length > 0) return;
      const timer = window.setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        setRollingSearchIdx((prev) => (prev + 1) % searchPlaceholderPool.length);
      }, STAGE1_ROLLING_INTERVAL_MS);
      return () => window.clearInterval(timer);
    }, [isInputFocused, textInput, searchPlaceholderPool.length]);

    const currentExampleSentence = useMemo(() => {
      return searchPlaceholderPool[rollingSearchIdx % searchPlaceholderPool.length];
    }, [searchPlaceholderPool, rollingSearchIdx]);

    const handleStepPlaceholder = (delta: -1 | 1) => {
      setRollingSearchIdx(
        (prev) => (prev + delta + searchPlaceholderPool.length) % searchPlaceholderPool.length
      );
    };

    const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
    const [autoSaveRecent, setAutoSaveRecent] = useState<boolean>(() => {
      if (typeof window === 'undefined') return true;
      try {
        return window.localStorage.getItem('ghosti_recent_search_autosave_v1') !== 'off';
      } catch {
        return true;
      }
    });

    const persistRecentList = (nextList: string[]) => {
      setRecentSearches(nextList);
      try {
        window.localStorage.setItem('ghosti_recent_searches_v1', JSON.stringify(nextList));
      } catch {
        // ignore storage quota errors
      }
    };

    const handleRemoveRecentTerm = (term: string) => {
      persistRecentList(recentSearches.filter((t) => t !== term));
    };

    const handleClearAllRecent = () => {
      persistRecentList([]);
    };

    const handleToggleAutoSaveRecent = () => {
      const nextVal = !autoSaveRecent;
      setAutoSaveRecent(nextVal);
      try {
        window.localStorage.setItem('ghosti_recent_search_autosave_v1', nextVal ? 'on' : 'off');
      } catch {
        // ignore
      }
    };

    const handleTextSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      unlockMobileAudioOnUserGesture();
      const fallbackExample = searchSpace === 'video' ? '바다 패러세일링' : currentExampleSentence;
      const q = (textInput.trim() || fallbackExample).trim();
      if (!q) return;
      setTextInput(q);
      if (autoSaveRecent) {
        setRecentSearches(pushRecentSearch(q));
      }
      setIsInputFocused(false);
      await onExecuteQuery(q);
    };

    const handleRunExampleInstant = async () => {
      unlockMobileAudioOnUserGesture();
      const fallbackExample = searchSpace === 'video' ? '바다 패러세일링' : currentExampleSentence;
      const q = fallbackExample.trim();
      if (!q) return;
      setTextInput(q);
      if (autoSaveRecent) {
        setRecentSearches(pushRecentSearch(q));
      }
      setIsInputFocused(false);
      await onExecuteQuery(q);
    };

    return (
      <form onSubmit={handleTextSubmit} className="w-full flex flex-wrap items-center gap-1.5 sm:gap-2">
        <div className="relative flex-1 min-w-[200px] flex items-center">
          <span className="material-symbols-outlined text-[19px] absolute left-3.5 pointer-events-none text-slate-400">
            {searchSpace === 'vault'
              ? 'folder_managed'
              : searchSpace === 'video'
              ? 'smart_display'
              : 'search'}
          </span>
          <input
            type="text"
            value={textInput}
            onFocus={() => {
              setRecentSearches(loadRecentSearches());
              setIsInputFocused(true);
              void ensureTextQueryEncoderLoaded();
            }}
            onBlur={() => {
              window.setTimeout(() => setIsInputFocused(false), 120);
            }}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder={
              searchSpace === 'video'
                ? '영상 속 장면이나 화면 글자를 입력해 보세요'
                : `예) ${currentExampleSentence}`
            }
            className="w-full h-11 md:h-12 pl-10 pr-[92px] sm:pr-[240px] rounded-xl bg-white border border-slate-300 focus:border-slate-600 shadow-xs outline-none text-[13.5px] md:text-[14.5px] text-slate-900 placeholder:text-slate-400 transition-colors"
          />
          {isInputFocused && !textInput.trim() && (recentSearches.length > 0 || !autoSaveRecent) && (
            <div className="absolute left-0 right-0 top-full mt-1 z-30 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 shadow-md flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0">
                <span className="text-[11px] text-slate-400 shrink-0 select-none">⏱️</span>
                {recentSearches.length > 0 ? (
                  recentSearches.map((term) => (
                    <span
                      key={term}
                      className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 rounded-full bg-slate-100 hover:bg-teal-50 text-slate-700 text-[11.5px] font-medium whitespace-nowrap shrink-0 transition-colors"
                    >
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setTextInput(term);
                          if (autoSaveRecent) {
                            setRecentSearches(pushRecentSearch(term));
                          }
                          setIsInputFocused(false);
                          void onExecuteQuery(term);
                        }}
                        className="hover:text-teal-700 cursor-pointer"
                      >
                        {term}
                      </button>
                      <button
                        type="button"
                        title={`"${term}" 기록 삭제`}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleRemoveRecentTerm(term);
                        }}
                        className="w-4 h-4 rounded-full hover:bg-slate-200 text-slate-400 hover:text-slate-700 flex items-center justify-center text-[11px] leading-none cursor-pointer"
                      >
                        ×
                      </button>
                    </span>
                  ))
                ) : (
                  <span className="text-[11.5px] text-slate-400 whitespace-nowrap">
                    검색어 자동저장이 꺼져 있습니다.
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0 pl-2 border-l border-slate-200">
                {recentSearches.length > 0 && (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleClearAllRecent();
                    }}
                    className="text-[11px] font-medium text-slate-500 hover:text-rose-600 whitespace-nowrap cursor-pointer"
                  >
                    전체 삭제
                  </button>
                )}
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleToggleAutoSaveRecent();
                  }}
                  className={`text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                    autoSaveRecent
                      ? 'text-slate-500 hover:text-slate-800'
                      : 'text-teal-600 hover:text-teal-700'
                  }`}
                >
                  {autoSaveRecent ? '자동저장 끄기' : '자동저장 켜기'}
                </button>
              </div>
            </div>
          )}

          <div className="absolute right-1.5 inset-y-0 flex items-center gap-1">
            {!textInput.trim() ? (
              <div className="hidden sm:flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleStepPlaceholder(-1)}
                  title="이전 예시"
                  className="w-7 h-7 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-semibold flex items-center justify-center transition-colors cursor-pointer"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => handleStepPlaceholder(1)}
                  title="다음 예시"
                  className="w-7 h-7 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-semibold flex items-center justify-center transition-colors cursor-pointer"
                >
                  ›
                </button>
                <button
                  type="button"
                  onClick={() => void handleRunExampleInstant()}
                  title="보이는 예시로 검색"
                  className="inline-flex items-center h-7.5 px-2.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11.5px] font-medium transition-colors whitespace-nowrap cursor-pointer"
                >
                  예시 검색
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setTextInput('')}
                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                title="지우기"
              >
                <span className="material-symbols-outlined text-[17px]">close</span>
              </button>
            )}
            <button
              type="submit"
              className="h-8.5 md:h-9 px-3.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              검색
            </button>
          </div>
        </div>

        {allowMobileVoice && (
          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            <button
              type="button"
              onClick={onToggleMic}
              title="마이크로 말해서 검색"
              className={`h-10 px-3 rounded-xl border flex items-center gap-1 text-[12px] font-semibold shrink-0 whitespace-nowrap transition-colors cursor-pointer ${
                isListening
                  ? 'bg-teal-600 text-white border-teal-600'
                  : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">
                {isListening ? 'stop_circle' : 'mic'}
              </span>
              <span>{isListening ? '듣는 중' : '말하기'}</span>
            </button>
            <VoiceActorControlPill />
          </div>
        )}
      </form>
    );
  }
);

export const Stage1MinimalSearchPreview: React.FC<{
  initialQuery?: string;
  forceSampleOnly?: boolean;
  compactWindow?: boolean;
}> = ({
  initialQuery = '',
  forceSampleOnly = false,
  compactWindow = false,
}) => {
  usePhotoAutoRotationVersion();
  const store = useSaySeeStore();
  const {
    layout,
    searchSpace,
    setSearchSpace,
    resetSearchSpaceToAll,
    isListening,
    liveWaveBands,
    interimSttPreview,
    toggleMicRecording,
    runTextQuery,
    openLocalFolder,
    isStoreAppMode,
    setSelectedPhoto,
    pruneUnreachableLocalPhoto,
    setSelectedVideoModal,
    setSelectedDocModal,
    toggleBookmark,
  } = store;

  const [demoQuery, setDemoQuery] = useState<string>('');
  const [demoExecuted, setDemoExecuted] = useState<boolean>(false);
  const [excludedDrives, setExcludedDrives] = useState<string[]>([]);
  const [isDriveMenuOpen, setIsDriveMenuOpen] = useState<boolean>(false);
  const driveMenuRef = React.useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isDriveMenuOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (driveMenuRef.current && !driveMenuRef.current.contains(e.target as Node)) {
        setIsDriveMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [isDriveMenuOpen]);

  const rawPhotos = forceSampleOnly ? DEMO_SEARCH_SAMPLE_PHOTOS_2 : store.photos;
  const rawVideos = forceSampleOnly ? DEMO_SEARCH_SAMPLE_VIDEOS_2 : store.videoSceneItems;
  const rawDocs = forceSampleOnly ? DEMO_SEARCH_SAMPLE_DOCS_2 : store.localDocuments;

  const availableDriveLetters = useMemo(() => {
    const set = new Set<string>(['C']);
    for (const p of rawPhotos) {
      if (!p.quarantined) set.add(extractItemDriveLetter(p));
    }
    for (const v of rawVideos) {
      set.add(extractItemDriveLetter(v));
    }
    for (const d of rawDocs) {
      set.add(extractItemDriveLetter(d));
    }
    return Array.from(set).sort((a, b) => {
      if (a === 'C') return -1;
      if (b === 'C') return 1;
      return a.localeCompare(b);
    });
  }, [rawPhotos, rawVideos, rawDocs]);

  const isDriveFiltered = excludedDrives.length > 0;
  const includedDriveLetters = useMemo(
    () => availableDriveLetters.filter((d) => !excludedDrives.includes(d)),
    [availableDriveLetters, excludedDrives]
  );

  const driveFilterButtonLabel = useMemo(() => {
    if (!isDriveFiltered || includedDriveLetters.length === availableDriveLetters.length) {
      return '전체 드라이브';
    }
    if (excludedDrives.length === 1 && availableDriveLetters.length >= 3) {
      return `${excludedDrives[0]}: 제외`;
    }
    if (includedDriveLetters.length === 1) {
      return formatDriveFilterOptionLabel(includedDriveLetters[0]);
    }
    return `${includedDriveLetters.map((d) => `${d}:`).join(', ')} 선택`;
  }, [isDriveFiltered, includedDriveLetters, availableDriveLetters.length, excludedDrives]);

  const isItemAllowedByDrive = React.useCallback(
    (item: unknown) => {
      if (excludedDrives.length === 0) return true;
      return !excludedDrives.includes(extractItemDriveLetter(item));
    },
    [excludedDrives]
  );

  const photos = useMemo(
    () => (!isDriveFiltered ? rawPhotos : rawPhotos.filter(isItemAllowedByDrive)),
    [rawPhotos, isDriveFiltered, isItemAllowedByDrive]
  );
  const videoSceneItems = useMemo(
    () => (!isDriveFiltered ? rawVideos : rawVideos.filter(isItemAllowedByDrive)),
    [rawVideos, isDriveFiltered, isItemAllowedByDrive]
  );
  const localDocuments = useMemo(
    () => (!isDriveFiltered ? rawDocs : rawDocs.filter(isItemAllowedByDrive)),
    [rawDocs, isDriveFiltered, isItemAllowedByDrive]
  );
  const initialized = forceSampleOnly ? true : store.initialized;
  const hasExecutedUserSearch = forceSampleOnly ? demoExecuted : store.hasExecutedUserSearch;

  const activeQuery = forceSampleOnly ? demoQuery : store.activeQuery;
  const matchedVaultPhotos = useMemo(() => {
    if (forceSampleOnly) return [];
    return !isDriveFiltered
      ? store.matchedVaultPhotos
      : store.matchedVaultPhotos.filter(isItemAllowedByDrive);
  }, [forceSampleOnly, store.matchedVaultPhotos, isDriveFiltered, isItemAllowedByDrive]);
  const isInitialCorpusLoading =
    !forceSampleOnly && (!initialized || store.initializing) && !hasExecutedUserSearch;

  const isSearchPending = !forceSampleOnly && Boolean(store.isSearchPending);

  const scoreSampleItems = React.useCallback(
    <T,>(items: T[], getHaystack: (item: T) => string, tokens: string[]) => {
      return items
        .map((item) => {
          const hay = getHaystack(item).toLowerCase();
          const stems = extractKoStems(hay);
          const hitCount = tokens.filter((tok) => {
            const variants = expandUnifiedSearchTokenVariants(tok);
            return variants.some((v) => matchKoTokenInStems(v, stems, hay));
          }).length;
          return { item, hitCount };
        })
        .filter((x) => x.hitCount > 0)
        .sort((a, b) => b.hitCount - a.hitCount);
    },
    [],
  );

  const sampleNarrowedAll = useMemo(() => {
    if (!forceSampleOnly) return null;
    const analyzed = analyzeKoreanSearchQuery(demoQuery);
    const tokens = analyzed.targetTokens;
    if (tokens.length === 0) {
      return {
        photos: DEMO_SEARCH_SAMPLE_PHOTOS_2,
        videos: DEMO_SEARCH_SAMPLE_VIDEOS_2,
        docs: DEMO_SEARCH_SAMPLE_DOCS_2,
      };
    }
    const scope = analyzed.fieldScope;
    const pScored = scoreSampleItems(
      DEMO_SEARCH_SAMPLE_PHOTOS_2,
      (p) =>
        scope === 'filename'
          ? p.name
          : [p.name, p.captionKo || '', ...(p.tags || []), ...(p.keywordsKo || [])].join(' '),
      tokens,
    );
    const vScored = scoreSampleItems(
      DEMO_SEARCH_SAMPLE_VIDEOS_2,
      (v) =>
        scope === 'filename'
          ? `${v.title} ${v.videoFileName || ''}`
          : [v.title, v.sceneDescription || '', v.ocrFullText || '', ...(v.keywords || [])].join(' '),
      tokens,
    );
    const dScored = scoreSampleItems(
      DEMO_SEARCH_SAMPLE_DOCS_2,
      (d) =>
        scope === 'filename'
          ? `${d.title} ${d.fileName}`
          : scope === 'body'
          ? d.extractedText
          : [d.title, d.fileName, d.extractedText, ...(d.keywords || [])].join(' '),
      tokens,
    );
    const globalMaxHits = Math.max(
      pScored[0]?.hitCount ?? 0,
      vScored[0]?.hitCount ?? 0,
      dScored[0]?.hitCount ?? 0,
    );
    if (globalMaxHits <= 0) {
      return { photos: [], videos: [], docs: [] };
    }
    const threshold = analyzed.hasDisjunctiveMarker
      ? 1
      : tokens.length >= 2
      ? Math.max(2, globalMaxHits)
      : 1;
    return {
      photos: pScored.filter((x) => x.hitCount >= threshold).map((x) => x.item),
      videos: vScored.filter((x) => x.hitCount >= threshold).map((x) => x.item),
      docs: dScored.filter((x) => x.hitCount >= threshold).map((x) => x.item),
    };
  }, [forceSampleOnly, demoQuery, scoreSampleItems]);

  const searchResults = useMemo(() => {
    const base = !forceSampleOnly
      ? store.searchResults
      : (sampleNarrowedAll?.photos ?? []).map((photo) => ({
          photo,
          score: 0.98,
          matchPercentage: 98,
          matchedBy: 'text-direct' as const,
        }));
    return !isDriveFiltered
      ? base
      : base.filter((r) => isItemAllowedByDrive(r.photo));
  }, [forceSampleOnly, store.searchResults, sampleNarrowedAll, isDriveFiltered, isItemAllowedByDrive]);
  const matchedVideoScenes = useMemo(() => {
    const base = !forceSampleOnly ? store.matchedVideoScenes : sampleNarrowedAll?.videos ?? [];
    return !isDriveFiltered
      ? base
      : base.filter(isItemAllowedByDrive);
  }, [forceSampleOnly, store.matchedVideoScenes, sampleNarrowedAll, isDriveFiltered, isItemAllowedByDrive]);
  const matchedLocalDocs = useMemo(() => {
    const base = !forceSampleOnly ? store.matchedLocalDocs : sampleNarrowedAll?.docs ?? [];
    return !isDriveFiltered
      ? base
      : base.filter(isItemAllowedByDrive);
  }, [forceSampleOnly, store.matchedLocalDocs, sampleNarrowedAll, isDriveFiltered, isItemAllowedByDrive]);

  const [ocrModalPhoto, setOcrModalPhoto] = useState<PhotoItem | null>(null);
  const [clearInputSignal, setClearInputSignal] = useState<number>(0);
  const [isZCoreConnected, setIsZCoreConnected] = useState(zCoreBridge.isConnected);
  const [indexingSnap, setIndexingSnap] = useState<SilentIndexingBrakeSnapshot>(() =>
    silentIndexingBrake.getSnapshot()
  );

  useEffect(() => {
    if (forceSampleOnly) return;
    return silentIndexingBrake.subscribe(setIndexingSnap);
  }, [forceSampleOnly]);

  const isIndexingInProgress =
    !forceSampleOnly &&
    indexingSnap.isIndexingActive &&
    indexingSnap.archiveProgressPercent >= 1 &&
    indexingSnap.archiveProgressPercent < 100;
  const indexingPct = isIndexingInProgress
    ? Math.min(99, Math.max(1, indexingSnap.archiveProgressPercent))
    : 100;

  // [미완료 인덱싱 중 검색 결과 실시간 자동 갱신]:
  // 백그라운드 파일·사진·영상 글자 읽기가 진행되거나 100% 완료될 때,
  // 사용자가 입력해 둔 검색어(특히 0건 대기 상태)가 있으면 자동으로 재검색해 결과를 즉시 띄워줍니다.
  const prevProcessedRef = React.useRef<number>(indexingSnap.archiveProcessedCount);
  const prevIndexingActiveRef = React.useRef<boolean>(indexingSnap.isIndexingActive);
  useEffect(() => {
    if (forceSampleOnly) return;
    const prevCnt = prevProcessedRef.current;
    const prevAct = prevIndexingActiveRef.current;
    prevProcessedRef.current = indexingSnap.archiveProcessedCount;
    prevIndexingActiveRef.current = indexingSnap.isIndexingActive;

    const qTrim = (activeQuery || '').trim();
    const isRealUserQuery =
      hasExecutedUserSearch &&
      qTrim.length > 0 &&
      !qTrim.startsWith('전체 갤러리 사진') &&
      !qTrim.startsWith('동영상 ') &&
      !qTrim.startsWith('최근 서류 ');
    if (!isRealUserQuery) return;

    const justFinished = prevAct && !indexingSnap.isIndexingActive;
    const stepDelta = indexingSnap.archiveProcessedCount - prevCnt;
    const currentTabEmpty =
      (searchSpace === 'gallery' && searchResults.length === 0) ||
      (searchSpace === 'video' && matchedVideoScenes.length === 0) ||
      (searchSpace === 'vault' && matchedLocalDocs.length === 0 && matchedVaultPhotos.length === 0);

    if (justFinished || (currentTabEmpty && stepDelta >= 4) || stepDelta >= 16) {
      void runTextQuery(qTrim, { preserveCurrentSpace: true });
    }
  }, [
    forceSampleOnly,
    indexingSnap.archiveProcessedCount,
    indexingSnap.isIndexingActive,
    hasExecutedUserSearch,
    activeQuery,
    searchSpace,
    searchResults.length,
    matchedVideoScenes.length,
    matchedLocalDocs.length,
    matchedVaultPhotos.length,
    runTextQuery,
  ]);

  useEffect(() => {
    if (!forceSampleOnly || typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('ghosti_dojo_sample_active_query', {
        detail: { query: demoQuery },
      })
    );
  }, [forceSampleOnly, demoQuery]);

  useEffect(() => {
    if (!forceSampleOnly) return;
    const onDojoPreviewSearch = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          space?: 'gallery' | 'video' | 'vault';
          query?: string;
          reset?: boolean;
        }>
      ).detail;
      if (!detail) return;
      if (detail.space) {
        useSaySeeStore.getState().setSearchSpace(detail.space);
      }
      if (detail.reset || !detail.query) {
        setDemoQuery('');
        setDemoExecuted(false);
        setClearInputSignal((c) => c + 1);
        return;
      }
      setDemoQuery(detail.query);
      setDemoExecuted(true);
    };
    window.addEventListener('ghosti_dojo_preview_search', onDojoPreviewSearch as EventListener);
    return () =>
      window.removeEventListener('ghosti_dojo_preview_search', onDojoPreviewSearch as EventListener);
  }, [forceSampleOnly]);

  useEffect(() => {
    setIsZCoreConnected(zCoreBridge.isConnected);
    const unsub = zCoreBridge.subscribe((connected) => setIsZCoreConnected(connected));
    if (!zCoreBridge.isConnected) {
      void zCoreBridge.checkHealth(true).then((ok) => {
        if (ok) setIsZCoreConnected(true);
      });
    }
    return unsub;
  }, []);

  const isGhostSearchWindowMode = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(new URLSearchParams(window.location.search).get('ghostSearchWindow'));
  }, []);

  // [실시간 새 사진·문서·영상 추가 자동 감지 & 쿼리 인코더 선로딩]:
  // 1) 귀신검색창 오픈 후 유휴 시점에 텍스트 쿼리 인코더를 미리 워밍업하여 첫 검색 시 '0건으로 보였다가 뒤늦게 뜨는' 지연을 제거합니다.
  // 2) 탐색기에서 새 사진·문서를 추가한 뒤 검색창을 보거나 창에 포커스가 돌아오면 새로고침 없이 자동으로 새 파일을 감지하고 1줄 읽기 진행 바(1~99%)를 가동합니다.
  useEffect(() => {
    if (forceSampleOnly || typeof window === 'undefined') return;
    const prewarmTimer = window.setTimeout(() => {
      void ensureTextQueryEncoderLoaded();
    }, 650);
    return () => window.clearTimeout(prewarmTimer);
  }, [forceSampleOnly]);

  useEffect(() => {
    if (forceSampleOnly || typeof window === 'undefined') return;
    if (!isZCoreConnected && !isGhostSearchWindowMode) return;
    let lastCheckAt = 0;
    let inflight = false;
    const triggerLiveRefresh = () => {
      if (inflight) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastCheckAt < 1800) return;
      const st = useSaySeeStore.getState();
      if (!st.initialized || st.initializing) return;
      lastCheckAt = now;
      inflight = true;
      void st.refreshLiveLocalFilesInSearchWindow().finally(() => {
        inflight = false;
      });
    };
    const onVisChange = () => {
      if (document.visibilityState === 'visible') triggerLiveRefresh();
    };
    window.addEventListener('focus', triggerLiveRefresh);
    document.addEventListener('visibilitychange', onVisChange);
    const pollId = window.setInterval(triggerLiveRefresh, 3500);
    return () => {
      window.removeEventListener('focus', triggerLiveRefresh);
      document.removeEventListener('visibilitychange', onVisChange);
      window.clearInterval(pollId);
    };
  }, [forceSampleOnly, isZCoreConnected, isGhostSearchWindowMode]);

  // 실제 내 컴퓨터 파일이 이미 로드되었거나(사진·영상·문서 중 로컬 경로 존재 또는 샘플 상한 초과),
  // 엔진이 띄워준 귀신검색창(?ghostSearchWindow=1) 모드라면 '샘플 미리보기' 거짓 배너를 절대 노출하지 않음!
  const hasRealLocalFiles = useMemo(() => {
    if (forceSampleOnly) return false;
    if (
      photos.some((p) => Boolean((p as any).localPath || (p as any).filePath) || String((p as any).thumbnailUrl || (p as any).url || (p as any).src || '').includes(':5199')) ||
      localDocuments.some((d) => Boolean((d as any).filePath || (d as any).localPath) || String((d as any).url || '').includes(':5199')) ||
      videoSceneItems.some((v) => Boolean((v as any).filePath || (v as any).localPath) || String((v as any).videoUrl || '').includes(':5199'))
    ) {
      return true;
    }
    return photos.length > 10 || localDocuments.length > 5 || videoSceneItems.length > 5;
  }, [forceSampleOnly, photos, localDocuments, videoSceneItems]);

  const isMobile = layout === 'mobile';
  const isMobileOrStore = isMobile || Boolean(isStoreAppMode);
  const allowMobileVoice = isMobileVoiceEnvironment() || Boolean(isStoreAppMode);
  const searchPlaceholderPool = useMemo(
    () =>
      isMobileOrStore
        ? SEARCH_STAGE_MOBILE_ROLLING_PLACEHOLDERS_10
        : SEARCH_STAGE_PC_ROLLING_PLACEHOLDERS_10,
    [isMobileOrStore]
  );

  const activePhotos = useMemo(() => photos.filter((p) => !p.quarantined), [photos]);
  const gallerySceneCount = useMemo(
    () => activePhotos.length,
    [activePhotos]
  );
  const vaultPhotoCount = useMemo(
    () => activePhotos.filter((p) => p.isVaultDocument).length,
    [activePhotos]
  );
  const totalIndexedDocs = localDocuments.length + vaultPhotoCount;
  const matchedTotalDocsCount = matchedLocalDocs.length + matchedVaultPhotos.length;

  const groupedResults = useMemo(() => {
    const orderedGroups = groupBurstSearchResults(searchResults, photos);
    if (searchSpace === 'vault') {
      return orderedGroups.flatMap((g) =>
        g.burstPhotos.map((photo) => ({
          representative: {
            photo,
            score: g.representative.score,
            matchPercentage: g.representative.matchPercentage,
            matchedBy: g.representative.matchedBy,
          },
          burstPhotos: [photo],
          burstCount: 1,
        }))
      );
    }
    return orderedGroups;
  }, [searchResults, photos, searchSpace]);

  const isStandaloneSearchWin = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(new URLSearchParams(window.location.search).get('ghostSearchWindow'));
  }, []);
  const initialPhotoBatchSize = isStandaloneSearchWin ? 20 : 48;
  const [visiblePhotoLimit, setVisiblePhotoLimit] = useState<number>(initialPhotoBatchSize);
  const photoLoadMoreRef = React.useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setVisiblePhotoLimit(initialPhotoBatchSize);
  }, [activeQuery, searchSpace, initialPhotoBatchSize]);

  useEffect(() => {
    const el = photoLoadMoreRef.current;
    if (!el || visiblePhotoLimit >= groupedResults.length) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisiblePhotoLimit((prev) => Math.min(groupedResults.length, prev + 36));
        }
      },
      { rootMargin: '320px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [visiblePhotoLimit, groupedResults.length]);

  const visibleGroupedResults = useMemo(
    () => groupedResults.slice(0, visiblePhotoLimit),
    [groupedResults, visiblePhotoLimit]
  );

  const initialDocBatchSize = isStandaloneSearchWin ? 18 : 36;
  const [visibleDocLimit, setVisibleDocLimit] = useState<number>(initialDocBatchSize);
  const docLoadMoreRef = React.useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setVisibleDocLimit(initialDocBatchSize);
  }, [activeQuery, searchSpace, initialDocBatchSize]);

  useEffect(() => {
    const el = docLoadMoreRef.current;
    if (!el || visibleDocLimit >= matchedLocalDocs.length) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleDocLimit((prev) => Math.min(matchedLocalDocs.length, prev + 36));
        }
      },
      { rootMargin: '320px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [visibleDocLimit, matchedLocalDocs.length]);

  const visibleMatchedDocs = useMemo(
    () => matchedLocalDocs.slice(0, visibleDocLimit),
    [matchedLocalDocs, visibleDocLimit]
  );

  const mainRef = React.useRef<HTMLElement | null>(null);

  const scrollToResults = React.useCallback(() => {
    if (typeof document === 'undefined') return;
    window.setTimeout(() => {
      if (forceSampleOnly || isGhostSearchWindowMode) {
        const scroller = mainRef.current?.parentElement;
        if (scroller && scroller.scrollTop > 0) {
          scroller.scrollTo({ top: 0, behavior: 'smooth' });
        }
        return;
      }
      document.getElementById('ghosti-search-results')?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }, 60);
  }, [forceSampleOnly, isGhostSearchWindowMode]);

  const handleExecuteQuery = React.useCallback(
    async (q: string) => {
      const { driveLetter, cleanedQuery } = parseNaturalDrivePrefixFromQuery(q);
      if (driveLetter) {
        setExcludedDrives(availableDriveLetters.filter((d) => d !== driveLetter));
      }
      const effectiveQ = driveLetter ? cleanedQuery : q;
      if (driveLetter && !effectiveQ) {
        resetSearchSpaceToAll(searchSpace);
        scrollToResults();
        return;
      }
      if (forceSampleOnly) {
        setDemoQuery(effectiveQ);
        setDemoExecuted(true);
      } else {
        await runTextQuery(effectiveQ);
      }
      scrollToResults();
    },
    [availableDriveLetters, forceSampleOnly, runTextQuery, resetSearchSpaceToAll, searchSpace, scrollToResults]
  );

  // 검색 실행 또는 드라이브 필터 변경 후 현재 탭 결과가 0건이고 다른 탭(문서·사진·동영상)에 결과가 있으면 자동으로 해당 탭으로 1회 즉시 전환
  const lastAutoSwitchedQueryRef = React.useRef<string>('');
  const excludedDriveKey = excludedDrives.join(',');
  React.useEffect(() => {
    const qNorm = String(activeQuery || '').trim();
    const switchKey = `${excludedDriveKey}::${hasExecutedUserSearch ? qNorm : '__ALL__'}`;
    if (!hasExecutedUserSearch && !isDriveFiltered) {
      lastAutoSwitchedQueryRef.current = '';
      return;
    }
    if (isSearchPending) return;
    if (lastAutoSwitchedQueryRef.current === switchKey) return;
    const gCnt = hasExecutedUserSearch ? searchResults.length : gallerySceneCount;
    const vCnt = hasExecutedUserSearch ? matchedVideoScenes.length : videoSceneItems.length;
    const dCnt = hasExecutedUserSearch ? matchedTotalDocsCount : totalIndexedDocs;
    const curCnt =
      searchSpace === 'gallery' ? gCnt : searchSpace === 'video' ? vCnt : dCnt;
    if (curCnt > 0) {
      lastAutoSwitchedQueryRef.current = switchKey;
      return;
    }
    if (dCnt > 0) {
      lastAutoSwitchedQueryRef.current = switchKey;
      setSearchSpace('vault');
    } else if (gCnt > 0) {
      lastAutoSwitchedQueryRef.current = switchKey;
      setSearchSpace('gallery');
    } else if (vCnt > 0) {
      lastAutoSwitchedQueryRef.current = switchKey;
      setSearchSpace('video');
    }
  }, [
    activeQuery,
    excludedDriveKey,
    isDriveFiltered,
    isSearchPending,
    hasExecutedUserSearch,
    searchSpace,
    searchResults.length,
    matchedVideoScenes.length,
    matchedTotalDocsCount,
    gallerySceneCount,
    videoSceneItems.length,
    totalIndexedDocs,
    setSearchSpace,
  ]);

  const handleToggleMic = React.useCallback(() => {
    unlockMobileAudioOnUserGesture();
    void toggleMicRecording();
  }, [toggleMicRecording]);

  return (
    <main
      ref={mainRef}
      className={`flex-1 w-full ${
        compactWindow ? 'px-3.5 py-3 gap-2.5' : 'px-4 sm:px-6 py-4 sm:py-5 gap-4'
      } flex flex-col bg-white text-slate-900`}
    >
      <div className="w-full flex flex-col gap-2.5">
        {!forceSampleOnly && (
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5">
            <h1 className="text-[18px] md:text-[20px] text-slate-900 font-bold tracking-tight">
              내 기기 검색
            </h1>
          </div>
        )}

        <ExternalDrivePromptBanner forceSampleOnly={forceSampleOnly} />

        <section className="w-full flex flex-col gap-2.5">
          <Stage1IsolatedSearchInputForm
            initialQuery={initialQuery}
            initialized={initialized}
            hasExecutedUserSearch={hasExecutedUserSearch}
            activeQuery={activeQuery}
            searchSpace={searchSpace}
            searchPlaceholderPool={searchPlaceholderPool}
            allowMobileVoice={allowMobileVoice}
            isListening={isListening}
            clearSignal={clearInputSignal}
            onExecuteQuery={handleExecuteQuery}
            onToggleMic={handleToggleMic}
          />

          {allowMobileVoice && isListening && (
            <div className="px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <div className="flex items-center gap-0.5 h-4 shrink-0">
                  {liveWaveBands.slice(0, 8).map((amp, i) => (
                    <span
                      key={i}
                      style={{ height: `${Math.max(4, Math.round(amp * 16))}px` }}
                      className="w-1 rounded-full bg-slate-700 transition-all duration-100"
                    />
                  ))}
                </div>
                <span className="text-[12.5px] text-slate-700 font-medium truncate">
                  {interimSttPreview
                    ? `“${interimSttPreview}”`
                    : '말씀해 주세요. 말씀이 끝나면 바로 검색됩니다.'}
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pb-0.5">
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {!forceSampleOnly && (
                <div ref={driveMenuRef} className="relative shrink-0">
                  <button
                    type="button"
                    aria-label="드라이브 선택·제외 필터"
                    onClick={() => setIsDriveMenuOpen((o) => !o)}
                    className={`px-3 py-1.5 rounded-lg text-[12.5px] font-semibold flex items-center gap-1.5 transition-colors border shrink-0 whitespace-nowrap outline-none cursor-pointer ${
                      isDriveFiltered
                        ? 'bg-teal-50 text-teal-800 border-teal-500'
                        : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    <span>{driveFilterButtonLabel}</span>
                    <span className="text-[10px] text-slate-400">{isDriveMenuOpen ? '▴' : '▾'}</span>
                  </button>

                  {isDriveMenuOpen && (
                    <div className="absolute left-0 top-full mt-1 z-40 w-60 rounded-xl bg-white border border-slate-200 shadow-lg p-2.5 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                        <span className="text-[11.5px] font-semibold text-slate-600">
                          검색할 드라이브 선택·제외
                        </span>
                        <button
                          type="button"
                          onClick={() => setExcludedDrives([])}
                          className="text-[11px] font-semibold text-teal-600 hover:text-teal-700 cursor-pointer"
                        >
                          전체 선택
                        </button>
                      </div>

                      {availableDriveLetters.map((drv) => {
                        const isChecked = !excludedDrives.includes(drv);
                        return (
                          <label
                            key={drv}
                            className="flex items-center gap-2 px-1.5 py-1 rounded-lg hover:bg-slate-50 text-[12.5px] font-medium text-slate-800 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {
                                if (isChecked) {
                                  if (includedDriveLetters.length <= 1) return;
                                  setExcludedDrives((prev) => [...prev, drv]);
                                } else {
                                  setExcludedDrives((prev) => prev.filter((x) => x !== drv));
                                }
                              }}
                              className="w-3.5 h-3.5 accent-teal-600 rounded cursor-pointer"
                            />
                            <span className="truncate">{formatDriveFilterOptionLabel(drv)}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => setSearchSpace('gallery')}
                className={`px-3.5 py-1.5 rounded-lg text-[13px] font-semibold flex items-center gap-1.5 transition-colors border shrink-0 whitespace-nowrap outline-none cursor-pointer ${
                  searchSpace === 'gallery'
                    ? 'bg-teal-600 text-white border-teal-600'
                    : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                <span>사진</span>
                <span className={`text-[11.5px] tabular-nums ${searchSpace === 'gallery' ? 'text-slate-300' : 'text-slate-400'}`}>
                  {!initialized || (isSearchPending && searchResults.length === 0)
                    ? '…'
                    : hasExecutedUserSearch
                    ? searchResults.length
                    : gallerySceneCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSearchSpace('video')}
                className={`px-3.5 py-1.5 rounded-lg text-[13px] font-semibold flex items-center gap-1.5 transition-colors border shrink-0 whitespace-nowrap outline-none cursor-pointer ${
                  searchSpace === 'video'
                    ? 'bg-teal-600 text-white border-teal-600'
                    : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                <span>동영상</span>
                <span className={`text-[11.5px] tabular-nums ${searchSpace === 'video' ? 'text-slate-300' : 'text-slate-400'}`}>
                  {!initialized || (isSearchPending && matchedVideoScenes.length === 0)
                    ? '…'
                    : hasExecutedUserSearch
                    ? matchedVideoScenes.length
                    : videoSceneItems.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSearchSpace('vault')}
                className={`px-3.5 py-1.5 rounded-lg text-[13px] font-semibold flex items-center gap-1.5 transition-colors border shrink-0 whitespace-nowrap outline-none cursor-pointer ${
                  searchSpace === 'vault'
                    ? 'bg-teal-600 text-white border-teal-600'
                    : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                <span>문서</span>
                <span className={`text-[11.5px] tabular-nums ${searchSpace === 'vault' ? 'text-slate-300' : 'text-slate-400'}`}>
                  {!initialized || (isSearchPending && matchedTotalDocsCount === 0)
                    ? '…'
                    : hasExecutedUserSearch
                    ? matchedTotalDocsCount
                    : totalIndexedDocs}
                </span>
              </button>

              {!forceSampleOnly && (
                <button
                  type="button"
                  onClick={() => {
                    const targetPhoto =
                      searchResults[0]?.photo ||
                      photos.find((p) => !p.quarantined) ||
                      photos[0] ||
                      null;
                    if (targetPhoto) {
                      setOcrModalPhoto(targetPhoto);
                    }
                  }}
                  title="사진에서 글자·표 추출"
                  className="px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-[12.5px] font-medium flex items-center gap-1 shrink-0 whitespace-nowrap transition-colors cursor-pointer"
                >
                  <span>글자 추출 (OCR)</span>
                </button>
              )}
            </div>

            {(hasExecutedUserSearch || isDriveFiltered) && (
              <button
                type="button"
                onClick={() => {
                  setExcludedDrives([]);
                  setIsDriveMenuOpen(false);
                  setClearInputSignal((c) => c + 1);
                  if (forceSampleOnly) {
                    setDemoQuery('');
                    setDemoExecuted(false);
                  } else {
                    resetSearchSpaceToAll(searchSpace);
                  }
                }}
                className="px-2.5 py-1 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 hover:text-slate-900 text-[12px] whitespace-nowrap cursor-pointer shrink-0"
              >
                검색 해제
              </button>
            )}
          </div>

          {forceSampleOnly ? (
            !compactWindow ? (
              <div className="w-full px-3 py-1.5 rounded-lg bg-slate-100/80 text-[12px] text-slate-600 cursor-default">
                체험용 샘플 파일이 들어 있습니다 (사진 {DEMO_SEARCH_SAMPLE_PHOTOS_2.length} · 동영상 {DEMO_SEARCH_SAMPLE_VIDEOS_2.length} · 문서 {DEMO_SEARCH_SAMPLE_DOCS_2.length}) — 검색어를 입력하거나 항목을 눌러 체험해 보세요.
              </div>
            ) : null
          ) : isZCoreConnected || isGhostSearchWindowMode || hasRealLocalFiles ? (
            <SilentIndexingStatusBar variant="search-bar" />
          ) : isMobile || isStoreAppMode ? (
            <div className="w-full px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[12.5px] font-medium text-slate-700">
                스마트폰 사진첩을 연동하면 사진과 영상을 바로 찾고 정리할 수 있습니다.
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {isCapacitorNativeMobileRuntime() && (
                  <button
                    type="button"
                    onClick={() =>
                      void useSaySeeStore
                        .getState()
                        .syncMobileNativeGalleryAuto({ promptPermission: true })
                    }
                    className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold text-xs whitespace-nowrap transition-colors cursor-pointer shrink-0"
                  >
                    사진첩 동기화
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => requestConnectMyComputer()}
                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-medium text-xs whitespace-nowrap transition-colors cursor-pointer shrink-0"
                >
                  PC 연결 안내
                </button>
              </div>
            </div>
          ) : (
            <div className="w-full px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
              <span className="text-[12.5px] font-medium text-slate-700">
                현재 샘플 미리보기 화면입니다. 실제 내 컴퓨터 파일을 찾으려면 귀신비서에서 내 컴퓨터를 연결해 주세요.
              </span>
              <button
                type="button"
                data-allow-secretary-jump="true"
                onClick={jumpToGhostSecretary}
                className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold text-xs whitespace-nowrap transition-colors cursor-pointer shrink-0"
              >
                귀신비서로 이동
              </button>
            </div>
          )}
        </section>
      </div>

      <div id="ghosti-search-results" className="scroll-mt-20">
        {searchSpace === 'video' ? (
          <section className="flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[16px] text-slate-900 font-bold">
                  {hasExecutedUserSearch && activeQuery
                    ? `“${activeQuery}” 동영상 검색 결과`
                    : '동영상'}
                </h2>
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[12px] font-medium">
                  {isInitialCorpusLoading && matchedVideoScenes.length === 0
                    ? '불러오는 중…'
                    : `${matchedVideoScenes.length}건`}
                </span>
              </div>

              {matchedVideoScenes.length < videoSceneItems.length && (
                <button
                  onClick={() => {
                    setClearInputSignal((c) => c + 1);
                    if (forceSampleOnly) {
                      setDemoQuery('');
                      setDemoExecuted(false);
                      setSearchSpace('video');
                    } else {
                      resetSearchSpaceToAll('video');
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-[12px] font-medium border border-slate-200 cursor-pointer"
                >
                  전체 {videoSceneItems.length}개 보기
                </button>
              )}
            </div>

            {matchedVideoScenes.length === 0 ? (
              <div className="w-full py-12 px-6 rounded-xl bg-slate-50 border border-slate-200 flex flex-col items-center justify-center text-center gap-2">
                <span className="material-symbols-outlined text-3xl text-slate-400">
                  {isInitialCorpusLoading || isSearchPending ? 'hourglass_top' : 'videocam_off'}
                </span>
                <p className="text-[14.5px] font-semibold text-slate-700">
                  {isInitialCorpusLoading
                    ? '내 기기의 동영상 파일을 불러오는 중입니다…'
                    : isSearchPending
                    ? '검색 결과를 확인하는 중입니다…'
                    : hasExecutedUserSearch && activeQuery
                    ? `“${activeQuery}”와 일치하는 동영상이 없습니다.`
                    : '표시할 동영상이 없습니다.'}
                </p>
                {!isSearchPending &&
                  hasExecutedUserSearch &&
                  activeQuery &&
                  isIndexingInProgress && (
                    <p className="px-3.5 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-[12.5px] text-teal-800 font-semibold">
                      ⏳ 아직 내 파일을 {indexingPct}%까지 읽었어요! 나머지 파일도 읽는 중이며, 완료되면 일치 영상이 자동으로 표시됩니다.
                    </p>
                  )}
                {videoSceneItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setClearInputSignal((c) => c + 1);
                      if (forceSampleOnly) {
                        setDemoQuery('');
                        setDemoExecuted(false);
                        setSearchSpace('video');
                      } else {
                        resetSearchSpaceToAll('video');
                      }
                    }}
                    className="mt-1 px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer"
                  >
                    검색 해제하고 전체 동영상 보기 ({videoSceneItems.length})
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4 pb-1">
                {matchedVideoScenes.map((vid, vIdx) => {
                  const cardThumbUrl = resolveVideoCardThumbUrl(vid);
                  const isWholeClip = (vid.matchedSeekSec ?? 0) <= 0;
                  const cleanTs = cleanVideoTimestampLabel(vid.matchedTimestamp);
                  return (
                    <article
                      key={vid.id}
                      onClick={() => setSelectedVideoModal(vid, vid.matchedSeekSec)}
                      className="min-w-0 group rounded-xl overflow-hidden bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 flex flex-col cursor-pointer transition-colors"
                    >
                      <div data-keep-dark="true" className="relative aspect-video w-full overflow-hidden bg-black">
                        {cardThumbUrl ? (
                          <img
                            crossOrigin={cardThumbUrl.startsWith('http://127.0.0.1') ? 'anonymous' : undefined}
                            src={cardThumbUrl}
                            alt={vid.title}
                            loading={vIdx < 8 ? 'eager' : 'lazy'}
                            fetchPriority={vIdx < 4 ? 'high' : 'auto'}
                            decoding="async"
                            onError={(e) => {
                              const imgEl = e.currentTarget;
                              if (!imgEl.dataset.retried && cardThumbUrl) {
                                imgEl.dataset.retried = '1';
                                const sep = cardThumbUrl.includes('?') ? '&' : '?';
                                imgEl.src = `${cardThumbUrl}${sep}r=${Date.now()}`;
                                return;
                              }
                              imgEl.style.display = 'none';
                            }}
                            className="w-full h-full object-cover pointer-events-none group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center bg-zinc-900 text-zinc-400 gap-1.5 p-4 text-center">
                            <span className="material-symbols-outlined text-3xl text-zinc-400">movie</span>
                            <span className="text-[11.5px] font-medium text-zinc-300 truncate max-w-[85%]">{vid.title}</span>
                          </div>
                        )}
                        <div className="absolute inset-0 bg-black/20 group-hover:bg-black/10 transition-colors flex items-center justify-center">
                          <div className="w-10 h-10 rounded-full bg-black/70 border border-white/25 text-white flex items-center justify-center">
                            <span className="material-symbols-outlined text-[24px]">play_arrow</span>
                          </div>
                        </div>
                        {hasExecutedUserSearch && activeQuery && (
                          <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-black/80 text-white text-[11px] font-semibold">
                            {isWholeClip ? '00:00~' : `${cleanTs} 구간`}
                          </div>
                        )}
                        <div className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded bg-black/80 text-white text-[11px] font-medium tabular-nums">
                          {vid.durationText}
                        </div>
                        {vid.hasScreenOcrText && (
                          <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/75 text-white text-[10.5px] font-medium">
                            화면 글자 포함
                          </div>
                        )}
                      </div>
                      <div className="p-3.5 flex flex-col gap-2 flex-1 justify-between min-w-0 max-w-full overflow-hidden">
                        <div className="flex flex-col gap-1.5 min-w-0 max-w-full">
                          <h3 className="text-[14.5px] text-slate-900 font-semibold truncate">
                            {renderHighlightedDocText(vid.title, hasExecutedUserSearch ? activeQuery : '')}
                          </h3>
                          {Array.isArray(vid.ocrLines) && vid.ocrLines.length > 0 && (
                            <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 min-w-0 max-w-full overflow-hidden">
                              <p className="text-[11.5px] text-slate-600 line-clamp-2 break-words m-0 p-0">
                                {renderHighlightedDocText(
                                  formatVideoCardOcrSummary(
                                    vid.ocrLines,
                                    hasExecutedUserSearch ? activeQuery : ''
                                  ),
                                  hasExecutedUserSearch ? activeQuery : ''
                                )}
                              </p>
                            </div>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11.5px] text-slate-500">
                          <span>{vid.date}</span>
                          <span className="text-slate-800 font-semibold">
                            {hasExecutedUserSearch && activeQuery
                              ? isWholeClip
                                ? '처음부터 재생'
                                : `${cleanTs}부터 재생`
                              : '재생'}
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : searchSpace === 'vault' ? (
          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[16px] text-slate-900 font-bold">
                  {hasExecutedUserSearch && activeQuery
                    ? `“${activeQuery}” 문서 검색 결과`
                    : '문서'}
                </h2>
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[12px] font-medium">
                  {(isInitialCorpusLoading || isSearchPending) && matchedTotalDocsCount === 0
                    ? '확인 중…'
                    : `${matchedTotalDocsCount}건`}
                </span>
                {!forceSampleOnly && (
                  <span className="text-[11.5px] text-slate-500 font-medium">
                    · <strong className="text-teal-700 font-semibold">귀신라벨링</strong>: 클릭하면 날짜·내용 기반 한글 파일명을 바로 복사합니다
                  </span>
                )}
              </div>

              {!isMobileOrStore && !forceSampleOnly && (
                <button
                  onClick={() => void openLocalFolder('docs')}
                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-[12px] font-medium border border-slate-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[15px]">folder_open</span>
                  <span>문서 폴더 열기</span>
                </button>
              )}
            </div>

            {matchedLocalDocs.length === 0 && matchedVaultPhotos.length === 0 ? (
              <div className="w-full py-12 px-6 rounded-xl bg-slate-50 border border-slate-200 flex flex-col items-center justify-center text-center gap-2">
                <span className="material-symbols-outlined text-3xl text-slate-400">
                  {isInitialCorpusLoading || isSearchPending ? 'hourglass_top' : 'description'}
                </span>
                <p className="text-[14.5px] font-semibold text-slate-700">
                  {isInitialCorpusLoading
                    ? '내 기기의 문서 파일을 불러오는 중입니다…'
                    : isSearchPending
                    ? '검색 결과를 확인하는 중입니다…'
                    : hasExecutedUserSearch && activeQuery
                    ? `“${activeQuery}”와 일치하는 문서가 없습니다.`
                    : '표시할 문서가 없습니다.'}
                </p>
                {!isSearchPending &&
                  hasExecutedUserSearch &&
                  activeQuery &&
                  isIndexingInProgress && (
                    <p className="px-3.5 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-[12.5px] text-teal-800 font-semibold">
                      ⏳ 아직 내 파일을 {indexingPct}%까지 읽었어요! 나머지 파일도 읽는 중이며, 완료되면 일치 문서가 자동으로 표시됩니다.
                    </p>
                  )}
                {totalIndexedDocs > 0 && hasExecutedUserSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setClearInputSignal((c) => c + 1);
                      if (forceSampleOnly) {
                        setDemoQuery('');
                        setDemoExecuted(false);
                        setSearchSpace('vault');
                      } else {
                        resetSearchSpaceToAll('vault');
                      }
                    }}
                    className="mt-1 px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[12px] font-semibold cursor-pointer"
                  >
                    검색 해제하고 전체 문서 보기 ({totalIndexedDocs})
                  </button>
                )}
              </div>
            ) : null}

            {matchedLocalDocs.length > 0 && (
              <>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3.5 pb-1">
                  {visibleMatchedDocs.map((doc) => (
                    <article
                      key={doc.id}
                      onClick={() => setSelectedDocModal(doc)}
                      className="p-4 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 flex flex-col justify-between gap-3 cursor-pointer transition-colors"
                    >
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 text-[10.5px] font-semibold">
                              {resolveDocExtBadge(doc)}
                            </span>
                            <span className="text-slate-500 text-[11.5px]">
                              {doc.categoryBadge}
                            </span>
                          </div>
                          <span className="text-[11px] text-slate-400">
                            {doc.deviceSource}
                          </span>
                        </div>

                        <h4 className="text-[14.5px] text-slate-900 font-semibold break-all leading-snug">
                          {renderHighlightedDocText(
                            String(doc.id || '').startsWith('local_doc_') && doc.fileName
                              ? stripCollisionKeySuffix(doc.fileName)
                              : doc.title,
                            hasExecutedUserSearch ? activeQuery : '',
                            doc.matchedQueryTokens
                          )}
                        </h4>

                        <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                          <p className="text-[12px] text-slate-600 line-clamp-3 leading-relaxed m-0 p-0">
                            {renderDocTextWithInlineCredentialCopy(
                              maskSensitiveDocText(
                                hasExecutedUserSearch && activeQuery
                                  ? buildDocPreviewSnippet(
                                      doc.extractedText || '',
                                      activeQuery,
                                      180,
                                      doc.matchedQueryTokens
                                    )
                                  : String(doc.extractedText || '').slice(0, 220)
                              ),
                              hasExecutedUserSearch ? activeQuery : '',
                              doc.matchedQueryTokens
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11.5px] text-slate-500 gap-2">
                        <span>{doc.date}</span>
                        <div className="flex items-center gap-1.5 flex-wrap justify-end">
                          {!forceSampleOnly && (
                            <GhostLabelerActionButton variant="doc" doc={doc} forceSampleOnly={forceSampleOnly} />
                          )}
                          {!forceSampleOnly && isZCoreConnected && isSmartArchiveDoc(doc) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void extractLocalArchiveOneClick(doc);
                              }}
                              className="px-2.5 py-1 rounded-md bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11.5px] font-bold transition-colors cursor-pointer"
                            >
                              📦 1초 압축 풀기
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void navigator.clipboard?.writeText(doc.extractedText);
                              useSaySeeStore.setState({
                                lastQuarantineToast: `[${doc.title}] 본문이 클립보드에 복사되었습니다.`,
                              });
                            }}
                            className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11.5px] font-medium transition-colors cursor-pointer"
                          >
                            복사
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isMobileOrStore || !isZCoreConnected) {
                                setSelectedDocModal(doc);
                                return;
                              }
                              void openLocalDocWithMissingGuard(doc);
                            }}
                            className="px-2.5 py-1 rounded-md bg-teal-600 hover:bg-teal-700 text-white text-[11.5px] font-medium transition-colors cursor-pointer"
                          >
                            {isMobileOrStore || !isZCoreConnected ? '본문 보기' : '파일 열기'}
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
                {visibleDocLimit < matchedLocalDocs.length && (
                  <div ref={docLoadMoreRef} className="h-4 w-full" aria-hidden="true" />
                )}
              </>
            )}

            {matchedVaultPhotos.length > 0 && (
              <div className="flex flex-col gap-2.5 pt-2">
                <h3 className="text-[14px] font-semibold text-slate-800">
                  촬영 · 스캔 서류 사진 ({matchedVaultPhotos.length}건)
                </h3>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
                  {matchedVaultPhotos.map((vItem) => {
                    const vp = vItem.photo;
                    return (
                      <article
                        key={vp.id}
                        onClick={() => setSelectedPhoto(vp, null)}
                        className="p-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 flex flex-col gap-2.5 cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-2.5">
                          <img
                            crossOrigin={
                              vp.thumbUrl?.startsWith('http://127.0.0.1') &&
                              !vp.thumbUrl?.includes('/__work/download')
                                ? 'anonymous'
                                : undefined
                            }
                            src={vp.thumbUrl}
                            alt={vp.name}
                            style={getPhotoAutoRotationStyle(vp, 'cover')}
                            loading="lazy"
                            onError={(e) =>
                              handleLocalPhotoImgError(e.currentTarget, vp, pruneUnreachableLocalPhoto)
                            }
                            className="w-14 h-14 rounded-lg object-cover bg-slate-100 border border-slate-200 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-semibold text-slate-900 truncate">{vp.name}</p>
                            <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">
                              {maskSensitiveDocText(vp.captionKo || (vp.tags || []).join(' '))}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-slate-100">
                          <span className="text-[11px] text-slate-400">
                            {String(vp.date || '').split(' ')[0]}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {!forceSampleOnly && (
                              <GhostLabelerActionButton variant="vault_photo" photo={vp} forceSampleOnly={forceSampleOnly} />
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOcrModalPhoto(vp);
                              }}
                              className="px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium cursor-pointer"
                            >
                              OCR
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        ) : (
          <section className="flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[16px] text-slate-900 font-bold">
                  {hasExecutedUserSearch && activeQuery
                    ? `“${activeQuery}” 검색 결과`
                    : '사진'}
                </h2>
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[12px] font-medium">
                  {(isInitialCorpusLoading || isSearchPending) && groupedResults.length === 0
                    ? '확인 중…'
                    : `${hasExecutedUserSearch ? searchResults.length : gallerySceneCount}장`}
                </span>
                {hasExecutedUserSearch &&
                  activeQuery &&
                  !forceSampleOnly &&
                  searchResults.length > 0 &&
                  (() => {
                    const qLower = activeQuery.trim().toLowerCase();
                    const isPersonQuery = searchResults.some((r) => {
                      const tags = r.photo.tags || [];
                      return tags.some((t) => {
                        const cleanTag = String(t || '').replace(/^#/, '').trim().toLowerCase();
                        return cleanTag.length >= 2 && (qLower === cleanTag || qLower.includes(cleanTag));
                      }) && tags.some((t) => /인물|가족|인식키|여권|얼굴/.test(String(t || '')));
                    });
                    if (!isPersonQuery) return null;
                    const rawFamilyRoom = String(store.activeFamilyRoom || '').trim();
                    const customRoomPrefix =
                      rawFamilyRoom && rawFamilyRoom !== '우리집' ? `'${rawFamilyRoom}' ` : '';
                    const existingFamilyPhotos = [
                      ...(store.sharedRoomAddedPhotos || []),
                      ...(store.sharedRoomHostPhotos || []),
                    ].filter((p) => p && !p.sharedDeletedAt);
                    const hasExistingFamilyRoom = existingFamilyPhotos.length > 0;
                    const btnLabel = hasExistingFamilyRoom
                      ? `👨‍👩‍👧‍👦 ${customRoomPrefix}사진방에 담기`
                      : '👨‍👩‍👧‍👦 이 사진들로 사진방 만들기';
                    return (
                      <button
                        type="button"
                        onClick={async () => {
                          const existingHashes = new Set(
                            existingFamilyPhotos.map((p) => String(p.dhash || '').trim()).filter(Boolean)
                          );
                          const existingNames = new Set(
                            existingFamilyPhotos
                              .map((p) => `${String(p.name || '').trim().toLowerCase()}::${Number(p.size || 0)}`)
                          );
                          const existingIds = new Set(existingFamilyPhotos.map((p) => p.id));
                          const candidates = searchResults.map((r) => r.photo);
                          const toAddIds: string[] = [];
                          let skippedDup = 0;
                          for (const c of candidates) {
                            const dh = String(c.dhash || '').trim();
                            const nameSig = `${String(c.name || '').trim().toLowerCase()}::${Number(c.size || 0)}`;
                            if (
                              existingIds.has(c.id) ||
                              (dh && existingHashes.has(dh)) ||
                              existingNames.has(nameSig)
                            ) {
                              skippedDup += 1;
                            } else {
                              toAddIds.push(c.id);
                            }
                          }
                          if (toAddIds.length === 0) {
                            useSaySeeStore.setState({
                              lastQuarantineToast: `새 사진 0장 추가 · 이미 있는 ${skippedDup}장 자동 제외`,
                            });
                            store.setActiveLoungeType('family');
                            store.setDesktopTab('dashboard');
                            return;
                          }
                          store.setActiveLoungeType('family');
                          store.setDesktopTab('dashboard');
                          await store.addLocalPhotosToSharedRoom(toAddIds);
                          useSaySeeStore.setState({
                            lastQuarantineToast:
                              skippedDup > 0
                                ? `새 사진 ${toAddIds.length}장 추가 · 이미 있는 ${skippedDup}장 자동 제외`
                                : `새 사진 ${toAddIds.length}장을 ${customRoomPrefix}사진방에 담았습니다.`,
                          });
                        }}
                        className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 text-[12px] font-semibold whitespace-nowrap transition-colors cursor-pointer"
                      >
                        {btnLabel}
                      </button>
                    );
                  })()}
              </div>
              {!forceSampleOnly && (
                <span className="text-[11.5px] text-slate-500 font-medium">
                  <strong className="text-teal-700 font-semibold">귀신라벨링</strong>: 클릭하면 촬영일·사진 내용으로 정리된 한글 파일명을 바로 복사합니다
                </span>
              )}
            </div>

            {groupedResults.length > 0 ? (
              <>
                <div
                  className={
                    groupedResults.length <= 16
                      ? 'grid grid-cols-[repeat(auto-fill,minmax(175px,1fr))] gap-3.5'
                      : 'grid grid-cols-[repeat(auto-fill,minmax(145px,1fr))] gap-2.5'
                  }
                >
                  {visibleGroupedResults.map((group, gIdx) => {
                    const item = group.representative;
                    const isBurst = group.burstCount >= 2;
                    return (
                      <article
                        key={item.photo.id}
                        onClick={() =>
                          setSelectedPhoto(item.photo, isBurst ? group.burstPhotos : null)
                        }
                        className="group relative rounded-xl overflow-hidden bg-slate-100 border border-slate-200 hover:border-slate-300 transition-colors cursor-pointer flex flex-col"
                      >
                        <div
                          data-keep-dark="true"
                          className={`relative ${
                            groupedResults.length <= 16 ? 'aspect-[4/3]' : 'aspect-[4/5]'
                          } w-full overflow-hidden bg-zinc-950`}
                        >
                          <img
                            crossOrigin={
                              item.photo.thumbUrl?.startsWith('http://127.0.0.1') &&
                              !item.photo.thumbUrl?.includes('/__work/download')
                                ? 'anonymous'
                                : undefined
                            }
                            src={item.photo.thumbUrl}
                            alt={item.photo.name}
                            style={getPhotoAutoRotationStyle(item.photo, 'cover')}
                            loading={gIdx < 16 ? 'eager' : 'lazy'}
                            fetchPriority={gIdx < 8 ? 'high' : 'auto'}
                            decoding="async"
                            onError={(e) =>
                              handleLocalPhotoImgError(
                                e.currentTarget,
                                item.photo,
                                pruneUnreachableLocalPhoto
                              )
                            }
                            className="w-full h-full object-cover"
                          />

                          {isBurst && (
                            <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 text-white text-[10.5px] font-semibold">
                              ❐ {group.burstCount}장 연사
                            </div>
                          )}

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleBookmark(item.photo.id);
                            }}
                            aria-label="즐겨찾기"
                            className={`absolute top-2 right-2 w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                              item.photo.bookmarked
                                ? 'bg-rose-600 text-white'
                                : 'bg-black/60 text-white/85 hover:bg-black/80'
                            }`}
                          >
                            <span
                              className="material-symbols-outlined text-[15px]"
                              style={
                                item.photo.bookmarked
                                  ? { fontVariationSettings: "'FILL' 1, 'wght' 600" }
                                  : undefined
                              }
                            >
                              favorite
                            </span>
                          </button>

                          {!forceSampleOnly && (
                            <div className="absolute bottom-9 right-2 z-10 flex items-center gap-1">
                              <GhostLabelerActionButton variant="gallery_photo" photo={item.photo} forceSampleOnly={forceSampleOnly} />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOcrModalPhoto(item.photo);
                                }}
                                title="사진에서 글자·표 추출 (OCR)"
                                className="px-2 py-0.5 rounded bg-black/75 hover:bg-black text-white text-[10.5px] font-semibold transition-colors cursor-pointer"
                              >
                                OCR
                              </button>
                            </div>
                          )}

                          <div className="absolute inset-x-0 bottom-0 min-h-[42px] px-2.5 pb-2 pt-5 bg-gradient-to-t from-black/90 via-black/55 to-transparent flex items-end justify-between gap-2 pointer-events-none">
                            <span className="text-[11px] font-medium text-white truncate">
                              {item.photo.name}
                            </span>
                            {(item.photo.tags || [])[0] && (
                              <span className="text-[11px] text-zinc-200 truncate shrink-0">
                                {(item.photo.tags || [])[0]}
                              </span>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
                {visiblePhotoLimit < groupedResults.length && (
                  <div ref={photoLoadMoreRef} className="py-4 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setVisiblePhotoLimit((prev) => Math.min(groupedResults.length, prev + 72))}
                      className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[12.5px] font-medium cursor-pointer"
                    >
                      더 보기 ({visiblePhotoLimit} / {groupedResults.length}장)
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="py-14 px-6 rounded-xl bg-slate-50 border border-slate-200 text-center flex flex-col items-center gap-2">
                <span className="material-symbols-outlined text-slate-400 text-[34px]">
                  {isInitialCorpusLoading || isSearchPending ? 'hourglass_top' : 'image_search'}
                </span>
                <p className="text-[14.5px] text-slate-600 font-medium">
                  {isInitialCorpusLoading
                    ? '내 기기의 사진 파일을 불러오는 중입니다…'
                    : isSearchPending
                    ? '검색 결과를 확인하는 중입니다…'
                    : hasExecutedUserSearch && activeQuery
                    ? '일치하는 사진을 찾지 못했습니다. 다른 단어로 검색해 보세요.'
                    : '표시할 사진이 없습니다.'}
                </p>
                {!isSearchPending &&
                  hasExecutedUserSearch &&
                  activeQuery &&
                  isIndexingInProgress && (
                    <p className="px-3.5 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-[12.5px] text-teal-800 font-semibold">
                      ⏳ 아직 내 파일을 {indexingPct}%까지 읽었어요! 나머지 새 파일도 읽는 중이며, 완료되면 일치 사진이 자동으로 표시됩니다.
                    </p>
                  )}
              </div>
            )}
          </section>
        )}
      </div>

      <GhostPhotoOcrTeleportModal
        photo={ocrModalPhoto}
        onClose={() => setOcrModalPhoto(null)}
      />
    </main>
  );
};
