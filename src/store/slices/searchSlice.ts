import type { StateCreator } from 'zustand';
import { getZCoreUrl, zCoreBridge, ensureLoginAndZCoreReady } from '../../services/zCoreBridge';
import { submitExternalMonsterChatQuery } from '../../services/monsterChatRouter';
import {
  isMobileVoiceEnvironment,
  speakSetupMonsterTts,
  stopSetupMonsterTts,
  triggerSetupMonsterTtsPrewarm,
} from '../../services/setupMonsterTts';
import {
  analyzeMobilePickedPhotoFiles,
  saveCachedMobileGalleryIndex,
  saveSessionCachedPcCleanupSnapshot,
} from '../../services/mobilePhotoPicker';
import { markLocalPhotoUnreachable } from '../../services/ai/aiPhotoFaceEngine';
import { isNonPortraitOrAiPhoto } from '../../services/ai/onDeviceFacePassportEngine';
import {
  NON_WORN_EYEWEAR_CAPTION_RX,
  sanitizeRuntimePhotoEyewearFields,
  staticCaptionedPhotoIds,
} from '../../services/ai/aiSharedRuntime';
import {
  isCapacitorNativeMobileRuntime,
  openNativeMobileVideoPlayerModal,
  shareMobileFileToKakaoOneTap,
  type MobileKakaoSharePayload,
} from '../../services/ghostiMobileCareBridge';
import {
  extractKeywordSentencesZeroLlm,
  isMonsterCareIntentFromSearch,
  parseZeroLlmVoiceDocCommand,
  resolveTargetDocAndBuildFactAnswer,
  speakWithHyunsuOrSunhi,
  triggerUserFavoriteAiLiveVoiceBatonTouch,
} from '../../services/voiceSearchAndAiBatonEngine';
import type {
  AlumniStickChip,
  AnalogScannedPhotoItem,
  AnalogYearProposalItem,
  ClubFeedTrackId,
  ClubSizeTier,
  DuplicateGroup,
  FaceMemberCluster,
  FamilyRoomId,
  GlobalSwarmFaceCandidate,
  GpuHelperTierId,
  HardwareTelemetry,
  LocalDocumentFile,
  LoungeType,
  MerlinAuthState,
  MerlinCoinTopupBridgeState,
  OnboardingAhaItem,
  OnboardingTrackMode,
  PhotoItem,
  PricingPlanId,
  PrivateSyncStrategy,
  RoomPersonaMap,
  SearchResultItem,
  SearchSpaceMode,
  SetupAuditLogEntry,
  SetupChatTurn,
  SetupDiagnosisPlan,
  SetupFailureTelemetryEntry,
  SetupMonsterPlatform,
  SetupPreTriageQuestion,
  SetupProactiveHint,
  SetupSelfHealingOtaEntry,
  SwarmRetroScanReport,
  SyncMode,
  SyncState,
  TrashCategory,
  TrialScanPermissions,
  UndoQuarantineBatch,
  VideoSceneItem,
  VoiceRoutingTrace,
} from '../../types/saysee';
import {
  INITIAL_PROACTIVE_HINTS,
  buildSetupDiagnosisPlan,
  buildSetupPreTriageQuestion,
  executeRealOsAction,
  fetchRealPcOsInspection,
} from '../../services/setupMonsterEngine';
import { evaluateTrajectoryAndBuildSelfHealingOta } from '../../services/selfHealingEngine';
import {
  LOCAL_DOCUMENT_FILES,
  OnboardingProgressUpdate,
  PRESET_QUERIES,
  VIDEO_SCENE_ITEMS,
  analyzeKoreanSearchQuery,
  areTokensSemanticSiblings,
  detectHardwareTelemetry,
  detectLiveFacesFromPhoto,
  ensureTextQueryEncoderLoaded,
  ensureVideoKeyframesEmbeddedForSearch,
  executeTextSearch,
  executeZeroSttVoiceSearch,
  expandUnifiedSearchTokenVariants,
  extractKoStems,
  fetchAutonomousFaceClusters,
  fetchIndexedDocumentsSafe,
  fetchIndexedVideosSafe,
  fetchSharedFamilyHostPhotos,
  hasUnindexedLocalVideos,
  isLocalVideosOcrIndexingPending,
  isTextQueryEncoderReady,
  matchKoTokenInStems,
  matchesAnalyzedClauseGroups,
  matchesTemporalDateFilter,
  normalizeLocalVideoSceneItem,
  loadInitialPhotoDataset,
  wasLastPhotoDatasetFetchOk,
  runOnboardingIndexingPipeline,
  searchLocalDocumentFiles,
  searchLocalDocumentFilesAsync,
  searchVideoSceneItems,
  searchVideoSceneItemsAsync,
  startSilentRealMediaVisionIndexing,
  stripKoSearchParticle,
  updateFaceClusterRegistry,
} from '../../services/aiEngine';
import {
  LocalSentenceChip,
  TOTAL_CONCEPT_ANCHOR_COUNT,
  buildLocalSentenceSamplesFromCorpus,
} from '../../services/conceptLexicon';
import { loadMerlinAuth, toggleMerlinTier } from '../../services/merlinAuth';
import { loadSyncState, saveSyncPrefs } from '../../services/syncEngine';
import {
  executeMobileSteppingStoneScan,
  loadGhostPassportBook,
  loadGhostSecretaryState,
  saveGhostSecretaryState,
} from '../../services/ghostSecretaryEngine';
import {
  loadPassportRegState,
  resolveActivePassportOwnerEmail,
  syncCloudPassportsAndReconcileStore,
} from '../../services/passportRegistrationFlow';
import {
  DesktopTab,
  INITIAL_ONBOARDING_PROGRESS,
  MobileTab,
  SEASON_TO_MONTH_SYNONYM_INDEX,
  ViewportLayout,
  buildAutoMultiConditionSeedClusters,
  buildBidirectionalStickKeywords,
  buildYearEquivalenceTokens,
  deriveLoungeProperNounTokens,
  getActivePersonaForCluster,
  isMobileOrStoreRuntime,
  isSharedPhotoLounge,
  quarantineFailureToast,
  quarantineResultNote,
  requestQuarantineOp,
  filterPhotosByClubFeedTrack,
  filterVisibleGalleryPhotos,
  resolveLoungePhotoCorpus,
  restoreAllExcludedCustomFaceRegistrations,
  saveCustomFaceRegistration,
  storeSharedRefs,
  voiceSession,
} from './storeSharedRefs';
import type { SaySeeStore } from '../useSaySeeStore';


/**
 * [2번 창: 🎯 [2귀신] 전담 스토어 Slice]
 * - 귀신검색(사진·동영상·문서 3-Track 시맨틱/음성/문장 검색 · 모달 · 연사 그룹핑) 상태
 */
export interface SearchSlice {
  // [스펙 1 & 체험판 타겟팅] 파워 검색 공간 3-Track 필터 ([🎬 동영상] | [🖼️ 사진] | [📁 문서])
  searchSpace: SearchSpaceMode;
  hasExecutedUserSearch: boolean;
  hasUserSelectedSearchTab: boolean;
  localDocuments: LocalDocumentFile[];
  matchedLocalDocs: LocalDocumentFile[];
  matchedVaultPhotos: SearchResultItem[];
  selectedDocModal: LocalDocumentFile | null;
  videoSceneItems: VideoSceneItem[];
  matchedVideoScenes: VideoSceneItem[];
  selectedVideoModal: VideoSceneItem | null;
  trialScanPermissions: TrialScanPermissions;
  setSearchSpace: (space: SearchSpaceMode) => void;
  resetSearchSpaceToAll: (space: SearchSpaceMode) => void;
  setSelectedDocModal: (doc: LocalDocumentFile | null) => void;
  setSelectedVideoModal: (vid: VideoSceneItem | null, seekSec?: number) => void;
  syncRealVideoDuration: (videoId: string, realDurationSec: number) => void;
  setTrialScanPermission: (folder: keyof TrialScanPermissions, allowed: boolean) => void;
  runBriefingHintChip: (target: 'doc' | 'video', query: string) => Promise<void>;
  refreshLiveLocalFilesInSearchWindow: () => Promise<boolean>;


  // 음성 & 자연어 문장 검색 상태 + 검색 결과 연사 묶기 ([❐ N장 연사])
  activeQuery: string;
  isSearchPending?: boolean;
  matchedTags: string[];
  searchResults: SearchResultItem[];
  groupBurstsInSearch: boolean;
  isListening: boolean;
  isSlimCapsule: boolean;
  liveWaveBands: number[];
  interimSttPreview: string;
  voiceThreshold: number;
  lastVoiceTrace: VoiceRoutingTrace | null;
  voiceTraceHistory: VoiceRoutingTrace[];
  setGroupBurstsInSearch: (group: boolean) => void;
  setIsSlimCapsule: (slim: boolean) => void;
  setVoiceThreshold: (t: number) => void;
  runTextQuery: (
    q: string,
    options?: { fromVoice?: boolean; preserveCurrentSpace?: boolean }
  ) => Promise<void>;
  toggleMicRecording: () => Promise<void>;
  runPresetVoiceQuery: (presetId: string, forceFallbackDemo?: boolean) => Promise<void>;
  toggleBookmark: (photoId: string) => void;

  // 사진 상세 모달 & 연사 묶음 상세 탐색
  selectedPhoto: PhotoItem | null;
  selectedBurstGroup: PhotoItem[] | null;
  setSelectedPhoto: (photo: PhotoItem | null, burstGroup?: PhotoItem[] | null) => void;
  pruneUnreachableLocalPhoto: (photoId: string) => void;
}

const RAW_GPS_COORD_PAIR_RX =
  /(?:gps[_\s]*(?:lat|lng|lon)\s*[:=]\s*[-+]?\d{1,3}\.\d{3,}|[-+]?\b\d{1,2}\.\d{4,}\s*[,/]\s*[-+]?\d{2,3}\.\d{4,}\b)/gi;

function sanitizeSharedPhotoPrivacy(photo: PhotoItem): PhotoItem {
  const cleanLoc = photo.locationKo
    ? photo.locationKo.replace(RAW_GPS_COORD_PAIR_RX, '').replace(/\s{2,}/g, ' ').trim()
    : photo.locationKo;
  const cleanCap = photo.captionKo
    ? photo.captionKo.replace(RAW_GPS_COORD_PAIR_RX, '').replace(/\s{2,}/g, ' ').trim()
    : photo.captionKo;
  if (cleanLoc === photo.locationKo && cleanCap === photo.captionKo) {
    return photo;
  }
  return {
    ...photo,
    locationKo: cleanLoc || '공유 앨범 촬영지',
    captionKo: cleanCap,
  };
}

function isolatePersonalPhotos(items: PhotoItem[]): PhotoItem[] {
  const base = items.filter(
    (p) =>
      !String(p.id || '').startsWith('shared_host_') &&
      !String(p.id || '').startsWith('shared_added_') &&
      !p.sharedLoungeType
  );
  // 공유방 원본 동기화 폴더(Ghosti_Shared_Rooms) 내 사진 중:
  // 1) 타인이 올려 받아둔 사진은 2. 귀신검색(Ctrl+0)에서 100% 검색 노출하고,
  // 2) 내 개인 폴더 사진이 0 Byte 하드링크로 함께 들어 있는 경우에만 개인 폴더 원본 1장으로 병합(중복 카드 방지)
  const personalNonRoomDhashes = new Set<string>();
  const personalNonRoomNameSizes = new Set<string>();
  for (const p of base) {
    const fp = String(p.fullPath || '');
    if (/[\\/]ghosti_shared_rooms(?:[\\/]|$)/i.test(fp)) continue;
    if (p.dhash && p.dhash !== '0') personalNonRoomDhashes.add(String(p.dhash));
    if (p.size > 35_000) personalNonRoomNameSizes.add(`${p.name.toLowerCase()}__${p.size}`);
  }
  return base.filter((p) => {
    const fp = String(p.fullPath || '');
    if (!/[\\/]ghosti_shared_rooms(?:[\\/]|$)/i.test(fp)) return true;
    if (p.dhash && p.dhash !== '0' && personalNonRoomDhashes.has(String(p.dhash))) {
      return false;
    }
    if (p.size > 35_000 && personalNonRoomNameSizes.has(`${p.name.toLowerCase()}__${p.size}`)) {
      return false;
    }
    return true;
  });
}

export const createSearchSlice: StateCreator<
  SaySeeStore,
  [],
  [],
  SearchSlice
> = (set, get) => ({
  searchSpace: 'gallery',
  hasExecutedUserSearch: false,
  hasUserSelectedSearchTab: false,
  localDocuments: LOCAL_DOCUMENT_FILES,
  matchedLocalDocs: LOCAL_DOCUMENT_FILES,
  matchedVaultPhotos: [],
  selectedDocModal: null,
  videoSceneItems: VIDEO_SCENE_ITEMS,
  matchedVideoScenes: VIDEO_SCENE_ITEMS,
  selectedVideoModal: null,
  trialScanPermissions: {
    gallery: true,
    downloads: true,
    desktop: true,
  },
  setSelectedDocModal: (selectedDocModal) => {
    if (!selectedDocModal) {
      stopSetupMonsterTts();
    }
    set({ selectedDocModal });
  },
  setSelectedVideoModal: (selectedVideoModal, seekSec) => {
    if (!selectedVideoModal) {
      set({ selectedVideoModal: null });
      return;
    }
    if (
      isCapacitorNativeMobileRuntime() &&
      String(selectedVideoModal.id || '').startsWith('mobile_vid_')
    ) {
      const stateSnap = get();
      const targetSeek =
        seekSec !== undefined
          ? seekSec
          : stateSnap.hasExecutedUserSearch && stateSnap.activeQuery
          ? selectedVideoModal.matchedSeekSec ?? 0
          : 0;
      const baseNavSource =
        stateSnap.matchedVideoScenes.length > 0 &&
        stateSnap.matchedVideoScenes.some((v) => v.id === selectedVideoModal.id)
          ? stateSnap.matchedVideoScenes
          : stateSnap.videoSceneItems;
      const mobileNavList = baseNavSource.filter((v) =>
        String(v?.id || '').startsWith('mobile_vid_')
      );
      const playlistSource =
        mobileNavList.some((v) => v.id === selectedVideoModal.id)
          ? mobileNavList
          : [selectedVideoModal];
      const initialIndex = Math.max(
        0,
        playlistSource.findIndex((v) => v.id === selectedVideoModal.id)
      );
      const playlistPayload = playlistSource.map((v) => ({
        id: v.id,
        title: v.title,
        durationText: v.durationText,
        seekSec:
          v.id === selectedVideoModal.id
            ? targetSeek
            : stateSnap.hasExecutedUserSearch && stateSnap.activeQuery
            ? v.matchedSeekSec ?? 0
            : 0,
        ocrLines: v.ocrLines,
      }));
      void (async () => {
        const res = await openNativeMobileVideoPlayerModal({
          id: selectedVideoModal.id,
          title: selectedVideoModal.title,
          durationText: selectedVideoModal.durationText,
          seekSec: targetSeek,
          ocrLines: selectedVideoModal.ocrLines,
          playlist: playlistPayload,
          initialIndex,
        });
        if (!res.supported) {
          // 구버전 네이티브 래퍼 미지원 시 기존 WebView 모달로 자연 폴백
          set({
            selectedVideoModal:
              seekSec !== undefined
                ? { ...selectedVideoModal, matchedSeekSec: seekSec }
                : selectedVideoModal,
          });
          return;
        }
        const syncedVideoId = res.activeId || selectedVideoModal.id;
        if (res.hasText && res.ocrLines.length > 0) {
          const summaryLine = res.ocrLines
            .map((l) => l.text.trim())
            .filter(Boolean)
            .slice(0, 2)
            .join(' · ');
          const extraTokens = String(res.fullText || '')
            .replace(/\[\d{2}:\d{2}\]/g, ' ')
            .split(/\s+/)
            .map((t) => t.trim())
            .filter((t) => t.length >= 2)
            .slice(0, 40);
          set((st) => ({
            videoSceneItems: st.videoSceneItems.map((v) =>
              v.id === syncedVideoId
                ? {
                    ...v,
                    hasScreenOcrText: true,
                    ocrLineCount: res.ocrLines.length,
                    ocrLines: res.ocrLines,
                    ocrFullText: res.fullText,
                    matchedFrameCaption: summaryLine ? ` ${summaryLine}` : v.matchedFrameCaption,
                    keywords: Array.from(new Set([...(v.keywords || []), ...extraTokens])),
                  }
                : v
            ),
            matchedVideoScenes: st.matchedVideoScenes.map((v) =>
              v.id === syncedVideoId
                ? {
                    ...v,
                    hasScreenOcrText: true,
                    ocrLineCount: res.ocrLines.length,
                    ocrLines: res.ocrLines,
                    ocrFullText: res.fullText,
                    matchedFrameCaption: summaryLine ? ` ${summaryLine}` : v.matchedFrameCaption,
                    keywords: Array.from(new Set([...(v.keywords || []), ...extraTokens])),
                  }
                : v
            ),
          }));
          const afterSt = get();
          void saveCachedMobileGalleryIndex(afterSt.photos, afterSt.videoSceneItems);
        }
      })();
      return;
    }
    if (seekSec !== undefined) {
      const matchedFrame = selectedVideoModal.timelineFrames.find((f) => f.timeSec === seekSec);
      set({
        selectedVideoModal: {
          ...selectedVideoModal,
          matchedSeekSec: seekSec,
          thumbUrl: matchedFrame?.thumbUrl || selectedVideoModal.thumbUrl,
          matchedTimestamp: matchedFrame
            ? ` ${matchedFrame.timestampText} 구간 포착`
            : selectedVideoModal.matchedTimestamp,
          matchedFrameCaption: matchedFrame
            ? `[${matchedFrame.timestampText} · ${matchedFrame.phaseLabel}] ${matchedFrame.sceneCaption}`
            : selectedVideoModal.matchedFrameCaption,
        },
      });
      return;
    }
    set({ selectedVideoModal });
  },
  syncRealVideoDuration: (videoId, realDurationSec) => {
    const dur = Math.floor(realDurationSec);
    if (!Number.isFinite(dur) || dur < 1) return;
    const { videoSceneItems, matchedVideoScenes, selectedVideoModal } = get();
    const target = videoSceneItems.find((v) => v.id === videoId);
    if (
      target &&
      target.durationSec === dur &&
      !target.timelineFrames.some((f) => f.timeSec === 5 && (f.phaseLabel || '').includes('중반'))
    ) {
      return;
    }
    const updateItem = (v: VideoSceneItem): VideoSceneItem =>
      v.id === videoId ? normalizeLocalVideoSceneItem(v, dur) : v;
    set({
      videoSceneItems: videoSceneItems.map(updateItem),
      matchedVideoScenes: matchedVideoScenes.map(updateItem),
      selectedVideoModal:
        selectedVideoModal && selectedVideoModal.id === videoId
          ? normalizeLocalVideoSceneItem(selectedVideoModal, dur)
          : selectedVideoModal,
    });
  },
  setTrialScanPermission: (folder, allowed) =>
    set((state) => ({
      trialScanPermissions: {
        ...state.trialScanPermissions,
        [folder]: allowed,
      },
    })),

  setSearchSpace: (searchSpace) => {
    if (typeof window !== 'undefined' && !isTextQueryEncoderReady()) {
      window.setTimeout(() => {
        void ensureTextQueryEncoderLoaded();
      }, 120);
    }
    const stateNow = get();
    if (
      (searchSpace === 'vault' || searchSpace === 'video') &&
      !isSharedPhotoLounge(stateNow.activeLoungeType) &&
      (stateNow.localDocuments.length === 0 || stateNow.videoSceneItems.length === 0)
    ) {
      void get().ensureLocalDocsAndVideosLoaded();
    }
    const { hasExecutedUserSearch, photos, videoSceneItems, localDocuments, activeLoungeType } =
      stateNow;
    const sharedMode = isSharedPhotoLounge(activeLoungeType);
    // 이미 검색을 실행한 상태라면 검색어와 3개 탭의 매칭 결과(배지 숫자 및 목록)를 그대로 유지한 채 선택한 탭만 즉시 열어줌
    if (hasExecutedUserSearch) {
      set({
        searchSpace,
        hasUserSelectedSearchTab: true,
      });
      return;
    }

    // 아직 첫 검색 전인 상태에서 탭을 눌러 둘러보는 경우
    if (searchSpace === 'video') {
      const scopedVideos = sharedMode ? [] : videoSceneItems;
      const totalFrames = scopedVideos.reduce((a, v) => a + v.timelineFrames.length, 0);
      set({
        searchSpace: 'video',
        hasUserSelectedSearchTab: true,
        activeQuery: `동영상 ${scopedVideos.length}개 전 구간(총 ${totalFrames}개 타임라인 프레임) 자동 해부`,
        matchedTags: ['#동영상전구간해부', '#타임라인점프재생', '#자율비전인덱싱'],
        matchedVideoScenes: scopedVideos,
      });
    } else if (searchSpace === 'vault') {
      const scopedDocs = sharedMode ? [] : localDocuments;
      const vaultPhotos = sharedMode
        ? []
        : photos
            .filter((p) => !p.quarantined && p.isVaultDocument)
            .map((photo) => ({
              photo,
              score: 0.96,
              matchPercentage: 98,
              matchedBy: 'text-direct'as const,
            }));
      set({
        searchSpace: 'vault',
        hasUserSelectedSearchTab: true,
        activeQuery: `최근 서류 ${scopedDocs.length + vaultPhotos.length}건 통합 (로컬 문서 ${scopedDocs.length}건 + 촬영 서류 ${vaultPhotos.length}장)`,
        matchedTags: ['#스마트서류함', '#문서·설명서', '#문서·신분증', '#PDF통합검색'],
        matchedVaultPhotos: vaultPhotos,
        matchedLocalDocs: scopedDocs,
      });
    } else {
      const rawSourcePhotos = resolveLoungePhotoCorpus({
        activeLoungeType: stateNow.activeLoungeType,
        activeFamilyRoom: stateNow.activeFamilyRoom,
        photos,
        sharedRoomHostPhotos: stateNow.sharedRoomHostPhotos,
        sharedRoomAddedPhotos: stateNow.sharedRoomAddedPhotos,
      });
      const sourcePhotos = sharedMode
        ? filterPhotosByClubFeedTrack(
            rawSourcePhotos.map(sanitizeSharedPhotoPrivacy),
            stateNow.activeLoungeType,
            stateNow.clubFeedTrack
          )
        : isolatePersonalPhotos(rawSourcePhotos);
      const galleryPhotos = filterVisibleGalleryPhotos(sourcePhotos).map((photo) => ({
        photo,
        score: 0.95,
        matchPercentage: 97,
        matchedBy: 'text-direct'as const,
      }));
      set({
        searchSpace: 'gallery',
        hasUserSelectedSearchTab: true,
        activeQuery:
          stateNow.activeLoungeType === 'family'
            ? `${stateNow.activeFamilyRoom} 패밀리 앨범 (${galleryPhotos.length}장)`
            : stateNow.activeLoungeType === 'club'
            ? `동호회·모임 앨범 (${galleryPhotos.length}장)`
            : stateNow.activeLoungeType === 'student'
            ? `동창회 앨범 (${galleryPhotos.length}장)`
            : `전체 갤러리 사진 (${galleryPhotos.length}장)`,
        matchedTags: ['#전체갤러리', '#자율얼굴검출', '#의미검색'],
        searchResults: galleryPhotos,
      });
    }
  },

  resetSearchSpaceToAll: (searchSpace) => {
    storeSharedRefs.latestRunTextQuerySeq += 1;
    const {
      photos,
      videoSceneItems,
      localDocuments,
      activeLoungeType,
      activeFamilyRoom,
      sharedRoomAddedPhotos,
      sharedRoomHostPhotos,
    } = get();
    const sharedMode = isSharedPhotoLounge(activeLoungeType);
    const rawSourcePhotos = resolveLoungePhotoCorpus({
      activeLoungeType,
      activeFamilyRoom,
      photos,
      sharedRoomHostPhotos,
      sharedRoomAddedPhotos,
    });
    const sourcePhotos = sharedMode
      ? filterPhotosByClubFeedTrack(
          rawSourcePhotos.map(sanitizeSharedPhotoPrivacy),
          activeLoungeType,
          get().clubFeedTrack
        )
      : isolatePersonalPhotos(rawSourcePhotos);
    const scopedDocs = sharedMode ? [] : localDocuments;
    const scopedVideos = sharedMode ? [] : videoSceneItems;
    const vaultPhotos = sharedMode
      ? []
      : photos
          .filter((p) => !p.quarantined && p.isVaultDocument)
          .map((photo) => ({
            photo,
            score: 0.96,
            matchPercentage: 98,
            matchedBy: 'text-direct'as const,
          }));
    const galleryPhotos = filterVisibleGalleryPhotos(sourcePhotos).map((photo) => ({
      photo,
      score: 0.95,
      matchPercentage: 97,
      matchedBy: 'text-direct'as const,
    }));
    const totalFrames = scopedVideos.reduce((a, v) => a + v.timelineFrames.length, 0);

    set({
      searchSpace,
      hasExecutedUserSearch: false,
      isSearchPending: false,
      hasUserSelectedSearchTab: true,
      activeQuery:
        searchSpace === 'video'
          ? `동영상 ${scopedVideos.length}개 전 구간(총 ${totalFrames}개 타임라인 프레임) 자동 해부`
          : searchSpace === 'vault'
          ? `최근 서류 ${scopedDocs.length + vaultPhotos.length}건 통합 (로컬 문서 ${scopedDocs.length}건 + 촬영 서류 ${vaultPhotos.length}장)`
          : activeLoungeType === 'family'
          ? `${activeFamilyRoom} 패밀리 앨범 (${galleryPhotos.length}장)`
          : activeLoungeType === 'club'
          ? `동호회·모임 앨범 (${galleryPhotos.length}장)`
          : activeLoungeType === 'student'
          ? `동창회 앨범 (${galleryPhotos.length}장)`
          : `전체 갤러리 사진 (${galleryPhotos.length}장)`,
      matchedVideoScenes: scopedVideos,
      matchedLocalDocs: scopedDocs,
      matchedVaultPhotos: vaultPhotos,
      searchResults: galleryPhotos,
    });
  },

  runBriefingHintChip: async (target, query) => {
    set({
      searchSpace: target === 'doc' ? 'vault' : 'video',
      hasUserSelectedSearchTab: true,
    });
    await get().runTextQuery(query);
    if (target === 'video') {
      const matched = get().matchedVideoScenes;
      if (matched.length > 0) {
        get().setSelectedVideoModal(matched[0], matched[0].matchedSeekSec);
      }
    } else if (typeof document !== 'undefined') {
      window.setTimeout(() => {
        document.getElementById('ghosti-search-results')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 60);
    }
  },

  refreshLiveLocalFilesInSearchWindow: async () => {
    if (!zCoreBridge.isConnected) return false;
    const stBefore = get();
    if (isSharedPhotoLounge(stBefore.activeLoungeType)) return true;

    const videosPromise = Promise.race([
      fetchIndexedVideosSafe(),
      new Promise<{ ok: boolean; videos: VideoSceneItem[] } | null>((resolve) =>
        setTimeout(() => resolve(null), 4500)
      ),
    ]);

    const [freshPhotoDataset, docsRes, videosRes] = await Promise.all([
      loadInitialPhotoDataset(),
      fetchIndexedDocumentsSafe(),
      videosPromise,
    ]);
    const photoFetchOk = wasLastPhotoDatasetFetchOk();
    const docsFetchOk = docsRes.ok;

    const cur = get();
    const newlyAddedPhotos: PhotoItem[] = [];
    let mergedPersonalPhotos: PhotoItem[];
    let nextPhotos: PhotoItem[];

    if (photoFetchOk) {
      const freshPhotos = freshPhotoDataset.photos;
      const existingPhotoByName = new Map<string, PhotoItem>();
      for (const p of cur.photos) {
        if (String(p.id || '').startsWith('shared_')) continue;
        existingPhotoByName.set(p.name, p);
      }

      mergedPersonalPhotos = freshPhotos.map((fp) => {
        const prev = existingPhotoByName.get(fp.name);
        if (!prev) {
          newlyAddedPhotos.push(fp);
          return fp;
        }
        return {
          ...fp,
          id: prev.id,
          vec: prev.vec || fp.vec,
          tags: prev.tags?.length ? prev.tags : fp.tags,
          keywordsKo: prev.keywordsKo?.length ? prev.keywordsKo : fp.keywordsKo,
          ontologyPrimaryTags: prev.ontologyPrimaryTags ?? fp.ontologyPrimaryTags,
          ontologyCaptionTags: prev.ontologyCaptionTags ?? fp.ontologyCaptionTags,
          captionKo: prev.captionKo || fp.captionKo,
          trashCategory: prev.trashCategory ?? fp.trashCategory,
          duplicateGroupId: prev.duplicateGroupId ?? fp.duplicateGroupId,
          isBestInDuplicateGroup: prev.isBestInDuplicateGroup ?? fp.isBestInDuplicateGroup,
          dhash: prev.dhash && prev.dhash !== '0' ? prev.dhash : fp.dhash,
          clusterId: prev.clusterId ?? fp.clusterId,
          opticalSharpness: prev.opticalSharpness ?? fp.opticalSharpness,
          isVaultDocument: prev.isVaultDocument ?? fp.isVaultDocument,
          vaultCategoryLabel: prev.vaultCategoryLabel ?? fp.vaultCategoryLabel,
          quarantined: prev.quarantined ?? fp.quarantined,
          bookmarked: prev.bookmarked ?? fp.bookmarked,
        };
      });

      const sharedAndRemoteKeptPhotos = cur.photos.filter(
        (p) =>
          String(p.id || '').startsWith('shared_host_') ||
          String(p.id || '').startsWith('shared_added_') ||
          String(p.id || '').startsWith('shadow-remote-') ||
          Boolean(p.sharedLoungeType)
      );
      nextPhotos = [...mergedPersonalPhotos, ...sharedAndRemoteKeptPhotos];
    } else {
      mergedPersonalPhotos = isolatePersonalPhotos(cur.photos);
      nextPhotos = cur.photos;
    }

    // 일시적 통신 지연/재시작으로 docsFetchOk === false일 때는 기존 문서 목록을 0건으로 덮어쓰지 않고 그대로 유지
    // (docsFetchOk === true여도 4. 내 기기 통합으로 동기화된 타 PC·스마트폰 원격 문서 shadow-remote-doc-* 100% 보존)
    const remoteKeptDocs = cur.localDocuments.filter((d) =>
      String(d.id || '').startsWith('shadow-remote-doc-')
    );
    const effectiveDocs = docsFetchOk
      ? [
          ...docsRes.docs,
          ...remoteKeptDocs.filter((rd) => !docsRes.docs.some((ld) => ld.id === rd.id)),
        ]
      : cur.localDocuments;

    let shouldCloseStaleDocModal = false;
    let deletedOpenFileToast: string | null = null;
    if (docsFetchOk && cur.selectedDocModal) {
      const openDoc = cur.selectedDocModal;
      const openDocPath = (openDoc.path || '').trim().toLowerCase();
      const openDocId = String(openDoc.id || '');
      const stillExists = effectiveDocs.some((d) => {
        const dp = (d.path || '').trim().toLowerCase();
        if (openDocPath && dp) return dp === openDocPath;
        return openDocId.startsWith('local_doc_') && d.id === openDocId;
      });
      if (!stillExists && (openDocPath || openDocId.startsWith('local_doc_'))) {
        shouldCloseStaleDocModal = true;
        deletedOpenFileToast = `[${openDoc.fileName || openDoc.title}] 파일이 삭제되어 상세 창을 닫고 목록을 갱신했습니다.`;
      }
    }

    let shouldCloseStalePhotoModal = false;
    if (photoFetchOk && cur.selectedPhoto && !String(cur.selectedPhoto.id || '').startsWith('shared_')) {
      const openPhoto = cur.selectedPhoto;
      const openPhotoPath = (openPhoto.fullPath || '').trim().toLowerCase();
      const stillExists = mergedPersonalPhotos.some((p) => {
        const pp = (p.fullPath || '').trim().toLowerCase();
        if (openPhotoPath && pp) return pp === openPhotoPath;
        return p.name === openPhoto.name;
      });
      if (!stillExists) {
        shouldCloseStalePhotoModal = true;
        deletedOpenFileToast = `[${openPhoto.name}] 파일이 삭제되어 상세 창을 닫고 목록을 갱신했습니다.`;
      }
    }

    const newlyAddedVideos: VideoSceneItem[] = [];
    let nextVideos = cur.videoSceneItems;
    let shouldCloseStaleVideoModal = false;
    let deletedVideoToast: string | null = null;

    if (videosRes && videosRes.ok && Array.isArray(videosRes.videos)) {
      const freshVideos = videosRes.videos;
      const existingVideoByName = new Map<string, VideoSceneItem>();
      for (const v of cur.videoSceneItems) {
        if (v.videoFileName) {
          existingVideoByName.set(v.videoFileName, v);
        }
      }
      nextVideos = freshVideos.map((fv) => {
        const prevV = existingVideoByName.get(fv.videoFileName);
        if (!prevV) {
          newlyAddedVideos.push(fv);
          return fv;
        }
        const hasFreshOcr = Array.isArray(fv.ocrLines) && fv.ocrLines.length > 0;
        return {
          ...fv,
          id: prevV.id,
          thumbUrl: fv.thumbUrl || prevV.thumbUrl,
          hasScreenOcrText: hasFreshOcr ? fv.hasScreenOcrText : (prevV.hasScreenOcrText ?? fv.hasScreenOcrText),
          ocrLineCount: hasFreshOcr ? fv.ocrLineCount : (prevV.ocrLineCount ?? fv.ocrLineCount),
          ocrLines: hasFreshOcr ? fv.ocrLines : (prevV.ocrLines?.length ? prevV.ocrLines : fv.ocrLines),
          ocrFullText: hasFreshOcr ? fv.ocrFullText : (prevV.ocrFullText || fv.ocrFullText),
          keywords: Array.from(new Set([...(fv.keywords || []), ...(prevV.keywords || [])])),
        };
      });
      if (cur.selectedVideoModal) {
        const openVid = cur.selectedVideoModal;
        const openVPath = (openVid.fullPath || '').trim().toLowerCase();
        const stillHasVid = nextVideos.some((v) => {
          const vp = (v.fullPath || '').trim().toLowerCase();
          if (openVPath && vp) return vp === openVPath;
          return v.videoFileName === openVid.videoFileName;
        });
        if (!stillHasVid) {
          shouldCloseStaleVideoModal = true;
          deletedVideoToast = `[${openVid.videoFileName || openVid.title}] 영상이 삭제되어 상세 창을 닫고 목록을 갱신했습니다.`;
        }
      }
    }

    const prevPersonalCount = isolatePersonalPhotos(cur.photos).length;
    const removedPhotoCount = photoFetchOk
      ? Math.max(0, prevPersonalCount - (mergedPersonalPhotos.length - newlyAddedPhotos.length))
      : 0;
    const prevDocKeySig = cur.localDocuments.map((d) => `${d.id}::${d.extractedText?.length || 0}`).join('|');
    const nextDocKeySig = effectiveDocs.map((d) => `${d.id}::${d.extractedText?.length || 0}`).join('|');
    const docsChanged = docsFetchOk && prevDocKeySig !== nextDocKeySig;
    const removedVideoCount =
      videosRes && videosRes.ok && Array.isArray(videosRes.videos)
        ? Math.max(0, cur.videoSceneItems.length - (nextVideos.length - newlyAddedVideos.length))
        : 0;

    const hasAnyFileDelta =
      newlyAddedPhotos.length > 0 ||
      removedPhotoCount > 0 ||
      newlyAddedVideos.length > 0 ||
      removedVideoCount > 0 ||
      docsChanged ||
      shouldCloseStaleDocModal ||
      shouldCloseStalePhotoModal ||
      shouldCloseStaleVideoModal;

    if (!hasAnyFileDelta) {
      return true;
    }

    const effectiveToast = deletedOpenFileToast || deletedVideoToast;
    set({
      photos: nextPhotos,
      localDocuments: effectiveDocs,
      videoSceneItems: nextVideos,
      ...(shouldCloseStaleDocModal ? { selectedDocModal: null } : {}),
      ...(shouldCloseStalePhotoModal ? { selectedPhoto: null, selectedBurstGroup: null } : {}),
      ...(shouldCloseStaleVideoModal ? { selectedVideoModal: null } : {}),
      ...(effectiveToast ? { lastQuarantineToast: effectiveToast } : {}),
    });

    const afterDocsSet = get();
    if (afterDocsSet.hasExecutedUserSearch && afterDocsSet.activeQuery.trim()) {
      await get().runTextQuery(afterDocsSet.activeQuery, { preserveCurrentSpace: true });
    } else {
      const galleryPhotos = filterVisibleGalleryPhotos(mergedPersonalPhotos).map((photo) => ({
        photo,
        score: 0.95,
        matchPercentage: 97,
        matchedBy: 'text-direct' as const,
      }));
      const vaultPhotos = mergedPersonalPhotos
        .filter((p) => !p.quarantined && p.isVaultDocument)
        .map((photo) => ({
          photo,
          score: 0.96,
          matchPercentage: 98,
          matchedBy: 'text-direct' as const,
        }));
      const totalFramesNow = nextVideos.reduce((a, v) => a + v.timelineFrames.length, 0);
      set({
        searchResults: galleryPhotos,
        matchedLocalDocs: effectiveDocs,
        matchedVaultPhotos: vaultPhotos,
        matchedVideoScenes: nextVideos,
        activeQuery:
          afterDocsSet.searchSpace === 'video'
            ? `동영상 ${nextVideos.length}개 전 구간(총 ${totalFramesNow}개 타임라인 프레임) 자동 해부`
            : afterDocsSet.searchSpace === 'vault'
            ? `최근 서류 ${effectiveDocs.length + vaultPhotos.length}건 통합 (로컬 문서 ${effectiveDocs.length}건 + 촬영 서류 ${vaultPhotos.length}장)`
            : `전체 갤러리 사진 (${galleryPhotos.length}장)`,
      });
    }

    if (newlyAddedPhotos.length > 0 || newlyAddedVideos.length > 0) {
      void startSilentRealMediaVisionIndexing({
        photos: mergedPersonalPhotos,
        videos: nextVideos,
        onPhotoVisionHydrated: (photoId, patch) => {
          set((s) => ({
            photos: s.photos.map((p) => (p.id === photoId ? { ...p, ...patch } : p)),
            searchResults: s.searchResults.map((sr) =>
              sr.photo.id === photoId ? { ...sr, photo: { ...sr.photo, ...patch } } : sr
            ),
          }));
        },
        onVideoThumbHydrated: (videoFileName, thumbUrl) => {
          set((s) => ({
            videoSceneItems: s.videoSceneItems.map((v) =>
              v.videoFileName === videoFileName ? { ...v, thumbUrl: v.thumbUrl || thumbUrl } : v
            ),
            matchedVideoScenes: s.matchedVideoScenes.map((v) =>
              v.videoFileName === videoFileName ? { ...v, thumbUrl: v.thumbUrl || thumbUrl } : v
            ),
          }));
        },
        onVideoOcrHydrated: (videoFileName, ocrMeta) => {
          set((s) => ({
            videoSceneItems: s.videoSceneItems.map((v) =>
              v.videoFileName === videoFileName ? { ...v, ...ocrMeta } : v
            ),
            matchedVideoScenes: s.matchedVideoScenes.map((v) =>
              v.videoFileName === videoFileName ? { ...v, ...ocrMeta } : v
            ),
          }));
        },
      });
    }

    return Boolean(photoFetchOk && docsFetchOk);
  },


  activeQuery: '동영상 전 구간 타임라인 자동 해부',
  matchedTags: ['#동영상전구간해부', '#타임라인점프재생', '#자율비전인덱싱'],
  searchResults: [],
  groupBurstsInSearch: true,
  isListening: false,
  isSlimCapsule: false,
  liveWaveBands: Array.from({ length: 16 }, (_, i) => 0.2 + (i % 3) * 0.15),
  interimSttPreview: '',
  voiceThreshold: 0.665,
  lastVoiceTrace: null,
  voiceTraceHistory: [],

  setGroupBurstsInSearch: (groupBurstsInSearch) => set({ groupBurstsInSearch }),
  setIsSlimCapsule: (isSlimCapsule) => set({ isSlimCapsule }),
  setVoiceThreshold: (voiceThreshold) => set({ voiceThreshold }),

  runTextQuery: async (
    q: string,
    options?: { fromVoice?: boolean; preserveCurrentSpace?: boolean }
  ) => {
    const fromVoice = Boolean(options?.fromVoice);
    const preserveCurrentSpace = Boolean(options?.preserveCurrentSpace);
    const query = q.trim();
    if (!query) return;
    const reqSeq = ++storeSharedRefs.latestRunTextQuerySeq;
    const sharedModePreCheck = isSharedPhotoLounge(get().activeLoungeType);

    // [모바일·타 기기 첫 검색 직전 얼굴 인식키 온디맨드 동기화 보장]:
    // 로그인 직후 백그라운드 얼굴 스캔/클라우드 동기화가 끝나기 전에 곧바로 내 이름·가족 이름을 검색한 경우에도
    // 즉시 클라우드 여권 대조 및 로컬 얼굴 매칭을 먼저 마친 뒤 검색해 첫 검색부터 100% 적중시킨다.
    if (!sharedModePreCheck && resolveActivePassportOwnerEmail()) {
      const preSt = get();
      const preBook = loadGhostPassportBook();
      const preSec = loadGhostSecretaryState();
      const candidatePassportNames = [
        preBook.self?.realName,
        preBook.self?.nickname,
        preSec.nickname,
        ...preBook.members.map((m) => m.realName),
      ]
        .map((s) => String(s || '').trim().toLowerCase())
        .filter((s) => s.length >= 2);
      const qLowPre = query.toLowerCase();
      const mentionsKnownPassportName = candidatePassportNames.some((nm) => qLowPre.includes(nm));
      const hasUnscannedMobilePhotos =
        preSt.photos.length > 0 && preSt.faceClusters.length === 0;
      const missingClusterForMentionedName =
        mentionsKnownPassportName &&
        !preSt.faceClusters.some((fc) => {
          const fcNames = [fc.registeredName, ...Object.values(fc.roomPersonas || {})]
            .map((s) => String(s || '').trim().toLowerCase())
            .filter(Boolean);
          return fcNames.some((fn) => qLowPre.includes(fn));
        });
      if (hasUnscannedMobilePhotos || missingClusterForMentionedName) {
        await syncCloudPassportsAndReconcileStore({
          scanPhotosIfEmpty: true,
          skipSearchRefresh: true,
        });
        if (reqSeq !== storeSharedRefs.latestRunTextQuerySeq) return;
      }
    }

    const {
      activeLoungeType,
      photos,
      telemetry,
      searchSpace,
      hasUserSelectedSearchTab,
      faceClusters,
      alumniSchoolName,
      alumniGradYear,
      analogScannedPhotos,
      analogYearProposals,
    } = get();
    let localDocuments = get().localDocuments;
    let videoSceneItems = get().videoSceneItems;

    const sharedModeEarly = isSharedPhotoLounge(activeLoungeType);

    // [F5 부팅 시 26.8MB /__docs/list 지연 로딩 보완]: 1. 귀신비서에서 바로 검색창으로 검색 시 문서·동영상 인덱스를 즉시 1회 적재
    if (
      !sharedModeEarly &&
      zCoreBridge.isConnected &&
      (localDocuments.length === 0 || videoSceneItems.length === 0)
    ) {
      await get().ensureLocalDocsAndVideosLoaded();
      if (reqSeq !== storeSharedRefs.latestRunTextQuerySeq) return;
      localDocuments = get().localDocuments;
      videoSceneItems = get().videoSceneItems;
    }

    // [0) 무설정 채팅·검색 직결 드라이브 스캔] (내 기기/업무 라운지 전용 · 공유방에서는 내 로컬 드라이브 스캔 완전 차단)
    if (
      !sharedModeEarly &&
      !(/\bs\s*드라이브\b/i.test(query) && /고쳐|오류|끊김|안\s*열려/i.test(query)) &&
      /(?:[c-zC-Z]\s*드라이브|\b[d-zD-Z]\s*에\s*(?:있는\s*)?(?:사진|영상|동영상|문서|파일|폴더)|외장\s*하드|마이박스|mybox)/i.test(
        query
      )
    ) {
      try {
        const res = await fetch(getZCoreUrl('/__zcore/scan-drive'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ drive: query, query }),
        });
        const scanData = await res.json();
        if (scanData?.ok) {
          await get().initApp(true);
          if (reqSeq !== storeSharedRefs.latestRunTextQuerySeq) return;
          const label = scanData.driveLabel || '추가 드라이브';
          const toastMsg = `별도 설정 없이 [${label}]를 즉시 스캔하여 연결했습니다! (사진 ${
            scanData.drivePhotoCount ?? 0
          }장 · 동영상 ${scanData.driveVideoCount ?? 0}개 · 문서 ${scanData.driveDocCount ?? 0}건)`;
          if (fromVoice) {
            void speakWithHyunsuOrSunhi(toastMsg, 'hyunsu_briefing');
          }

          const strippedKw = query
            .replace(/[c-zC-Z]\s*드라이브(?:는|은|도|에서|에)?/gi, ' ')
            .replace(/\b[d-zD-Z]\s*에(?:서)?\b/gi, ' ')
            .replace(/외장\s*하드(?:는|은|도|에서|에)?|마이박스(?:는|은|도|에서|에)?|mybox/gi, ' ')
            .replace(/왜\s*검색\s*안\s*(?:돼|되나요|되니|됨)|검색\s*안\s*돼|있는데|있는\s*거|스캔해\s*줘|연결해\s*줘|찾아\s*줘|보여\s*줘|검색해\s*줘/gi, ' ')
            .replace(/[?!.~,]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

          if (strippedKw && !/^(사진|영상|동영상|문서|파일|폴더)$/.test(strippedKw)) {
            await get().runTextQuery(strippedKw);
            set({ lastQuarantineToast: toastMsg });
            return;
          }

          set({
            hasExecutedUserSearch: true,
            activeQuery: `${label} 전체 연결 완료 (${scanData.drivePhotoCount ?? 0}장)`,
            matchedTags: [`#${label.replace(/\s+/g, '')}`, '#무설정즉시스캔', '#전체검색연결'],
            lastQuarantineToast: toastMsg,
          });
          return;
        }
      } catch {
        /* ignore and continue */
      }
    }

    // [양방향 0토큰 통합 음성/텍스트 자동 라우터 (Zero-LLM Bidirectional Voice Toss)]
    // 1) [🎯 찾기]에서 치우기·고치기·복원 의도("중복 사진 치워줘", "글씨 크기 키워줘", "원래대로 돌려줘")를 말하거나 입력하면
    //    즉시 [✋ 손보기] 탭으로 화면을 전환하고 [✋ 손보기 대화창]에 전달하여 원스톱 실행! (내 기기 personal 전용 · 공유방 이탈 차단)
    if (!sharedModeEarly && activeLoungeType === 'personal' && isMonsterCareIntentFromSearch(query)) {
      set({
        desktopTab: 'trash',
        mobileTab: 'trash',
        lastQuarantineToast: `[양방향 0토큰 자동 실행] "${query}"음성·텍스트 명령을 [손보기 대화창]에서 즉시 실행했습니다!`,
      });
      void submitExternalMonsterChatQuery(query, 'trash');
      return;
    }

    // 2) [🎯 찾기]에서 카톡 전달 / 문서 수치 즉답("보증금 얼마야?") / 키워드 문장 발췌 / 요약 낭독 / 단골 AI 바톤터치 의도 처리
    //    (공유 사진방에서는 내 기기 로컬 문서 localDocuments 참조·누출을 100% 원천 차단!)
    const voiceDocCmd = sharedModeEarly
      ? { intentType: 'NONE'as const, targetDocKeyword: '', extractKeywords: [], kakaoRecipientName: '' }
      : parseZeroLlmVoiceDocCommand(query);
    if (voiceDocCmd.intentType === 'KAKAO_REAL_CHATROOM_SEND') {
      const effectiveKw =
        voiceDocCmd.targetDocKeyword === '__CONTEXT_LAST_DOC__'
          ? (get().activeQuery || '').trim()
          : (voiceDocCmd.targetDocKeyword || '').trim();

      if (!isMobileVoiceEnvironment()) {
        if (!effectiveKw) {
          set({
            lastQuarantineToast:
              '카카오톡 원터치 파일 보내기는 운전·이동 중 스마트폰 전용 기능입니다. PC에서는 파일 이름을 검색해 폴더에서 전달하실 수 있습니다.',
          });
          return;
        }
        const docMatchesPc = await searchLocalDocumentFilesAsync(effectiveKw, localDocuments);
        if (reqSeq !== storeSharedRefs.latestRunTextQuerySeq) return;
        set({
          searchSpace: 'vault',
          hasExecutedUserSearch: true,
          activeQuery: effectiveKw,
          matchedTags: ['#스마트폰전용카톡전송안내', '#PC폴더확인'],
          matchedLocalDocs: docMatchesPc,
          lastQuarantineToast:
            '카카오톡 원터치 파일 보내기는 스마트폰 전용 기능입니다. PC에서는 검색된 파일의 [폴더 열기]로 바로 전달하실 수 있습니다.',
        });
        return;
      }

      if (!effectiveKw) {
        const askMsg = '어떤 사진이나 문서를 카카오톡으로 보내드릴까요? 파일 이름을 함께 말씀해 주세요.';
        void speakWithHyunsuOrSunhi(askMsg, 'hyunsu_briefing');
        set({ lastQuarantineToast: askMsg });
        return;
      }

      const combinedMobileDocs: LocalDocumentFile[] = [...localDocuments];
      const seenMobileNames = new Set(
        combinedMobileDocs.map((d) => (d.fileName || d.title || '').toLowerCase()).filter(Boolean)
      );
      for (const p of get().photos || []) {
        if (p.quarantined) continue;
        const pName = (p.name || '').trim();
        if (!pName || seenMobileNames.has(pName.toLowerCase())) continue;
        seenMobileNames.add(pName.toLowerCase());
        const baseTitle = pName.replace(/\.[^.]+$/, '');
        combinedMobileDocs.push({
          id: `photo_doc_${p.id}`,
          title: baseTitle,
          fileName: pName,
          path: p.fullPath || pName,
          ext: (pName.split('.').pop() || 'JPG').toUpperCase(),
          categoryBadge: '스마트폰 갤러리 사진',
          deviceSource: p.id.startsWith('shadow-remote-') ? '연결된 내 PC 사진' : '스마트폰 갤러리',
          date: p.date || '',
          sizeKB: Math.max(1, Math.round((p.size || 102400) / 1024)),
          extractedText: [
            baseTitle,
            p.captionKo || '',
            p.vaultCategoryLabel || '',
            ...(p.tags || []),
            ...(p.keywordsKo || []),
            ...(p.ontologyPrimaryTags || []),
          ]
            .filter(Boolean)
            .join(' '),
          keywords: [...(p.tags || []), ...(p.keywordsKo || []), baseTitle],
        });
      }

      const { matchedDoc } = resolveTargetDocAndBuildFactAnswer(combinedMobileDocs, effectiveKw);
      const docMatches = await searchLocalDocumentFilesAsync(effectiveKw, localDocuments);
      if (reqSeq !== storeSharedRefs.latestRunTextQuerySeq) return;

      if (!matchedDoc && docMatches.length === 0) {
        const missMsg = `'${effectiveKw}' 파일을 찾지 못했어요. 파일 이름을 다시 확인해 주세요.`;
        void speakWithHyunsuOrSunhi(missMsg, 'hyunsu_briefing');
        set({
          searchSpace: 'vault',
          hasExecutedUserSearch: true,
          activeQuery: effectiveKw,
          matchedLocalDocs: [],
          lastQuarantineToast: missMsg,
        });
        return;
      }

      const targetDoc = matchedDoc || docMatches[0];
      const targetTitle = targetDoc.fileName || targetDoc.title || `${effectiveKw}.pdf`;
      let mediaId: string | undefined;
      let dataUrl: string | undefined;
      if (targetDoc.id.startsWith('photo_doc_')) {
        mediaId = targetDoc.id.slice('photo_doc_'.length);
        const matchedPhoto = (get().photos || []).find((p) => p.id === mediaId);
        const candidateUrl = matchedPhoto?.fullUrl || matchedPhoto?.thumbUrl || '';
        if (candidateUrl.startsWith('data:')) {
          dataUrl = candidateUrl;
        }
      }
      const mobilePayload: MobileKakaoSharePayload = {
        fileName: targetTitle,
        docId: targetDoc.id,
        mediaId,
        dataUrl,
        extractedText: targetDoc.extractedText,
        recipientHint:
          voiceDocCmd.kakaoRecipientName && voiceDocCmd.kakaoRecipientName !== '나'
            ? voiceDocCmd.kakaoRecipientName
            : undefined,
        deviceSourceLabel: targetDoc.deviceSource || targetDoc.categoryBadge,
      };
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent<MobileKakaoSharePayload>('ghosti_mobile_kakao_one_tap_ready', {
            detail: mobilePayload,
          })
        );
      }
      const voiceNotice = mobilePayload.recipientHint
        ? `찾으신 '${targetTitle}' 파일을 카카오톡에 바로 올려두었습니다. '${mobilePayload.recipientHint}' 이름도 복사해 두었으니 대화방 선택 후 전송해 주세요.`
        : `찾으신 '${targetTitle}' 파일을 카카오톡에 바로 올려두었습니다. 카카오톡에서 대화방 선택 후 전송해 주세요.`;
      void speakWithHyunsuOrSunhi(voiceNotice, 'hyunsu_briefing');
      // [멀린님 확정 플로우] 비서가 파일을 찾자마자 중간 버튼 대기 없이 곧바로 카카오톡 전송 화면을 자동 오픈해 파일을 올려둠
      void shareMobileFileToKakaoOneTap(mobilePayload);
      set({
        searchSpace: 'vault',
        hasExecutedUserSearch: true,
        activeQuery: effectiveKw,
        matchedTags: ['#모바일카톡자동올리기', '#마지막전송버튼만'],
        matchedLocalDocs: docMatches.length > 0 ? docMatches : [targetDoc],
        lastQuarantineToast: voiceNotice,
      });
      return;
    }

    if (voiceDocCmd.intentType === 'DOC_FACT_QA_READ') {
      const { matchedDoc, rankedDocs, factAnswerKo } = resolveTargetDocAndBuildFactAnswer(
        localDocuments,
        voiceDocCmd.targetDocKeyword,
        voiceDocCmd.extractKeywords,
        'DOC_FACT_QA_READ'
      );
      if (fromVoice || /읽어|낭독|말해|들려/.test(query)) {
        void speakWithHyunsuOrSunhi(factAnswerKo, 'hyunsu_briefing');
      }
      const docMatches = await searchLocalDocumentFilesAsync(voiceDocCmd.targetDocKeyword, localDocuments);
      if (reqSeq !== storeSharedRefs.latestRunTextQuerySeq) return;
      const finalDocs =
        rankedDocs.length > 0
          ? rankedDocs
          : docMatches.length > 0
          ? docMatches
          : matchedDoc
          ? [matchedDoc]
          : localDocuments;
      const isMobileVoice = isMobileVoiceEnvironment();
      set({
        searchSpace: 'vault',
        hasExecutedUserSearch: true,
        activeQuery: query,
        matchedTags: isMobileVoice
          ? [              `#${voiceDocCmd.extractKeywords[0] || '핵심수치'}즉답`,
              '#무토큰로컬브리핑',
              '#현수남성성우안내',
            ]
          : [              `#${voiceDocCmd.extractKeywords[0] || '핵심수치'}즉답`,
              '#무토큰문서즉답',
            ],
        matchedLocalDocs: finalDocs,
        selectedDocModal: matchedDoc || finalDocs[0] || null,
        lastQuarantineToast: isMobileVoice
          ? `[0토큰 문서 즉답 브리핑 · 현수 성우] ${factAnswerKo}`
          : `[0토큰 문서 즉답 요약] ${factAnswerKo}`,
      });
      return;
    }

    if (voiceDocCmd.intentType === 'DOC_KEYWORD_SENTENCE_READ') {
      const { matchedDoc, rankedDocs, factAnswerKo } = resolveTargetDocAndBuildFactAnswer(
        localDocuments,
        voiceDocCmd.targetDocKeyword,
        voiceDocCmd.extractKeywords,
        'DOC_KEYWORD_SENTENCE_READ'
      );
      const fullText = matchedDoc?.extractedText || '';
      const extracted = extractKeywordSentencesZeroLlm(fullText, voiceDocCmd.extractKeywords);
      const simPrefix =
        matchedDoc?.matchType === 'SIMILAR'
          ? '검색어와 100% 일치하는 문서는 없지만 유사한 문서를 찾았습니다! '
          : '';
      const readScript =
        extracted.matchedCount > 0
          ? `${simPrefix}${extracted.hyunsuIntroText} ${extracted.sunhiReadScript}`
          : `${simPrefix}찾으신 '${matchedDoc?.title || '문서'}'내용입니다. ${fullText || factAnswerKo}`;

      const isMobileVoice = isMobileVoiceEnvironment();
      if (isMobileVoice) {
        void speakWithHyunsuOrSunhi(readScript, 'sunhi_doc_reader');
      }
      set({
        searchSpace: 'vault',
        hasExecutedUserSearch: true,
        activeQuery: query,
        matchedTags: isMobileVoice
          ? ['#키워드문장발췌낭독', '#선희아나운서낭독', '#0토큰무료']
          : ['#키워드문장발췌', '#0토큰무료'],
        matchedLocalDocs: rankedDocs.length > 0 ? rankedDocs : matchedDoc ? [matchedDoc] : localDocuments,
        selectedDocModal: matchedDoc || null,
        lastQuarantineToast: isMobileVoice
          ? `[선희 아나운서 조항·문장 낭독] ${extracted.matchedCount > 0 ? extracted.hyunsuIntroText : (matchedDoc?.title || '문서 낭독')}`
          : `[문서 핵심 조항 발췌] ${extracted.matchedCount > 0 ? extracted.hyunsuIntroText : (matchedDoc?.title || '문서 요약')}`,
      });
      return;
    }

    if (voiceDocCmd.intentType === 'DOC_SUMMARY_READ') {
      const { matchedDoc, rankedDocs, factAnswerKo } = resolveTargetDocAndBuildFactAnswer(
        localDocuments,
        voiceDocCmd.targetDocKeyword,
        [],
        'DOC_SUMMARY_READ'
      );
      const isMobileVoice = isMobileVoiceEnvironment();
      if (isMobileVoice) {
        void speakWithHyunsuOrSunhi(factAnswerKo, 'sunhi_doc_reader');
      }
      set({
        searchSpace: 'vault',
        hasExecutedUserSearch: true,
        activeQuery: query,
        matchedTags: isMobileVoice
          ? ['#사전요약본즉시낭독', '#선희아나운서', '#0토큰무료']
          : ['#사전요약본즉답', '#0토큰무료'],
        matchedLocalDocs: rankedDocs.length > 0 ? rankedDocs : matchedDoc ? [matchedDoc] : localDocuments,
        selectedDocModal: matchedDoc || null,
        lastQuarantineToast: isMobileVoice
          ? `[선희 아나운서 문서 요약 낭독] ${factAnswerKo}`
          : `[문서 핵심 요약] ${factAnswerKo}`,
      });
      return;
    }

    if (voiceDocCmd.intentType === 'HIGH_DIFFICULTY_AI_BATON_TOUCH') {
      const { matchedDoc } = resolveTargetDocAndBuildFactAnswer(
        localDocuments,
        voiceDocCmd.targetDocKeyword
      );
      const batonRes = await triggerUserFavoriteAiLiveVoiceBatonTouch({
        docTitle: matchedDoc?.title || voiceDocCmd.targetDocKeyword,
        docText: matchedDoc?.extractedText || '',
        userQuestion: query,
      });
      if (reqSeq !== storeSharedRefs.latestRunTextQuerySeq) return;
      const isMobileVoice = isMobileVoiceEnvironment();
      set({
        searchSpace: 'vault',
        hasExecutedUserSearch: true,
        activeQuery: query,
        matchedTags: isMobileVoice
          ? [`#${batonRes.detectedAiLabel}바톤터치`, '#라이브음성상담', '#0토큰무료']
          : [`#${batonRes.detectedAiLabel}바톤터치`, '#심층문서분석', '#0토큰무료'],
        matchedLocalDocs: matchedDoc ? [matchedDoc] : localDocuments,
        lastQuarantineToast: isMobileVoice
          ? `[${batonRes.detectedAiLabel} 라이브 음성 바톤터치] ${batonRes.ttsBriefingKo}`
          : `[${batonRes.detectedAiLabel} 심층 상담 바톤터치] ${batonRes.ttsBriefingKo}`,
      });
      return;
    }

    const isWorkLounge = activeLoungeType === 'work';

    // 업무 공유(work)에서는 얼굴 인식키 발동 및 여권 인물 검색 매칭을 제외하고, 일반 사진(현장·자재·제품·서류) 시각 분석만 수행
    const passportTagSet = new Set<string>();
    for (const fc of faceClusters) {
      if (fc.registeredName?.trim()) {
        passportTagSet.add(`#${fc.registeredName.trim()}`);
      }
      for (const pVal of Object.values(fc.roomPersonas ?? {})) {
        const cleanP = (pVal || '').trim();
        if (cleanP) {
          passportTagSet.add(`#${cleanP}`);
          const shortP = cleanP.replace(/\([^)]*\)/g, '').trim();
          if (shortP.length >= 2) passportTagSet.add(`#${shortP}`);
        }
      }
    }

    // [1단계: 각 방에서 입력한 실명·별명(Room Persona) 그대로 매칭 (호칭 자동 번역 배제 · 업무 공유 제외)]
    let resolvedQuery = query;
    if (!isWorkLounge) {
      for (const fc of faceClusters) {
        if (fc.excludedAsPasserby || !fc.registeredName) continue;
        const baseName = fc.registeredName.trim();
        const personas = Object.values(fc.roomPersonas ?? {})
          .map((v) => (v || '').trim())
          .filter((v) => v && v !== baseName);
        for (const persona of personas) {
          const shortPersona = persona.replace(/\([^)]*\)/g, '').trim();
          if (resolvedQuery.includes(persona)) {
            resolvedQuery = resolvedQuery.split(persona).join(baseName);
          } else if (shortPersona.length >= 2 && resolvedQuery.includes(shortPersona)) {
            resolvedQuery = resolvedQuery.split(shortPersona).join(baseName);
          }
        }
      }
    }

    // [2단계: 느슨한 타임라인 ↔ 구체적 월(1~12월)·계절 양방향 확장 인덱싱 & 연도 축약어(1989↔89년↔89) 동치화 & 라운지 고유명사(성동고·성동) 기본 상속]
    const inheritedSchoolNouns = deriveLoungeProperNounTokens(alumniSchoolName);
    const matchedSchoolNouns = inheritedSchoolNouns.filter((noun) => query.includes(noun));

    // 연도 축약어 추출 (예: "89년 2월 성동", "89년 5월", "89", "1989년")
    const yearRegexMatch = query.match(/(19\d{2}|20\d{2}|\b\d{2}(?=년|\s|$))/);
    const queryYearTokens = yearRegexMatch ? buildYearEquivalenceTokens(yearRegexMatch[1]) : [];

    // 쿼리 내 월(1~12월) 또는 계절/학사 키워드 감지 ➔ 양방향 계절('봄'|'여름'|'가을'|'겨울') 확장
    const matchedSeasons = new Set<'봄' | '여름' | '가을' | '겨울'>();
    const matchedMonthOrEventTokens: string[] = [];
    (Object.keys(SEASON_TO_MONTH_SYNONYM_INDEX) as Array<'봄' | '여름' | '가을' | '겨울'>).forEach(
      (seasonKey) => {
        const synList = SEASON_TO_MONTH_SYNONYM_INDEX[seasonKey];
        for (const syn of synList) {
          // '1월', '2월' 등이 '11월', '12월'의 부분 문자열로 오매칭되지 않도록 경계 체크
          const isMonthToken = /^\d{1,2}월$/.test(syn);
          const hit = isMonthToken
            ? new RegExp(`(^|\\D)${syn}`).test(query)
            : query.includes(syn);
          if (hit) {
            matchedSeasons.add(seasonKey);
            if (!matchedMonthOrEventTokens.includes(syn)) {
              matchedMonthOrEventTokens.push(syn);
            }
          }
        }
      }
    );

    const isTimeRangeOrAlumniQuery =
      !isWorkLounge &&
      (queryYearTokens.length > 0 || matchedSeasons.size > 0 || matchedSchoolNouns.length > 0);

    // 개별 사진에 '성동', '89년', '2월' 등이 직접 적혀 있지 않아도 기본 검색 엔진이 오작동하지 않도록 정제된 쿼리 전달
    let cleanedSearchQuery = resolvedQuery;
    if (!isWorkLounge) {
      for (const noun of matchedSchoolNouns) {
        cleanedSearchQuery = cleanedSearchQuery.split(noun).join(' ');
      }
    } else {
      // 업무 공유(work)에서는 얼굴 인식키 인물명/별명을 검색 대상에서 완전 제외
      for (const tag of passportTagSet) {
        const rawName = tag.slice(1);
        if (rawName && cleanedSearchQuery.includes(rawName)) {
          cleanedSearchQuery = cleanedSearchQuery.split(rawName).join(' ');
        }
      }
    }
    cleanedSearchQuery = cleanedSearchQuery.replace(/\s+/g, ' ').trim();

    // 가족/동호회/동창회 공유방에서는 해당 방 전용 사진 코퍼스만 검색하고(타 방/내 로컬 PC 사진·문서·동영상 누출 차단 · 정밀 GPS 원문 제거), 업무 공유(work)에서는 여권 인물 태그를 제외
    const stateNow = get();
    const sharedMode = isSharedPhotoLounge(activeLoungeType);
    const rawBasePhotosForSearch = resolveLoungePhotoCorpus({
      activeLoungeType,
      activeFamilyRoom: stateNow.activeFamilyRoom,
      photos,
      sharedRoomHostPhotos: stateNow.sharedRoomHostPhotos,
      sharedRoomAddedPhotos: stateNow.sharedRoomAddedPhotos,
    });
    const basePhotosForSearch = sharedMode
      ? filterPhotosByClubFeedTrack(
          rawBasePhotosForSearch.map(sanitizeSharedPhotoPrivacy),
          activeLoungeType,
          stateNow.clubFeedTrack
        )
      : isolatePersonalPhotos(rawBasePhotosForSearch);
    const photosForSearch = isWorkLounge
      ? basePhotosForSearch.map((p) => ({
          ...p,
          tags: p.tags.filter((t) => !passportTagSet.has(t)),
        }))
      : basePhotosForSearch;

    // [Layer 0 단일 SSOT] 1ms 즉시 어휘 프리뷰도 사진·동영상·문서 본 검색과 100% 동일한 형태·필드범위·매체범위·DNF 논리절 공유
    const analyzedInstant = analyzeKoreanSearchQuery(cleanedSearchQuery || query);
    const {
      fieldScope: instantFieldScope,
      mediaScope: instantMediaScope,
      fileExtScope: instantFileExtScope,
    } = analyzedInstant;
    const rawTokens = analyzedInstant.targetTokens;

    // [매체 범위 1:1 정합]: 사용자가 명시적으로 '사진' / '동영상' / '문서(엑셀·PDF·한글)'를 지정한 경우
    // 요청하지 않은 타 매체 탭을 억지로 뒤지거나 무관한 타 탭으로 강제 점프하지 않고 해당 매체에만 집중!
    const isExplicitPhotoOnlyQuery = !sharedMode && instantMediaScope === 'photo';
    const isExplicitVideoOnlyQuery = !sharedMode && instantMediaScope === 'video';
    const isExplicitDocOnlyQuery = !sharedMode && instantMediaScope === 'doc';
    const hasOfficeOnlyExtScope = instantFileExtScope.some((ext) =>
      ['xlsx', 'xls', 'csv', 'gsheet', 'docx', 'doc', 'hwp', 'hwpx', 'pptx', 'ppt', 'gslides'].includes(ext)
    );

    const isPureBrowseVideoIntent =
      /^(?:내\s*컴퓨터\s*|내\s*폰\s*|전체\s*|모든\s*|샘플\s*)?(?:동영상|영상)(?:들)?(?:\s*(?:찾아\s*줘|보여\s*줘|열어\s*줘|틀어\s*줘|목록|보기))?[!?.~]*$/i.test(
        query.trim()
      );
    const isPureBrowseDocIntent =
      /^(?:내\s*컴퓨터\s*|내\s*폰\s*|전체\s*|모든\s*|샘플\s*)?(?:문서|서류)(?:들)?(?:\s*(?:찾아\s*줘|보여\s*줘|열어\s*줘|목록|보기))?[!?.~]*$/i.test(
        query.trim()
      );

    const encoderReadyBeforeQuery = isTextQueryEncoderReady();

    const isExplicitVideoIntent =
      !sharedMode &&
      (isExplicitVideoOnlyQuery ||
        (!isExplicitPhotoOnlyQuery &&
          !isExplicitDocOnlyQuery &&
          /영상|동영상|장면|구간|순간|말하는\s*부분|외치는|화이트보드|판서/.test(query)));
    const isExplicitDocIntent =
      !sharedMode &&
      (isExplicitDocOnlyQuery ||
        (!isExplicitPhotoOnlyQuery &&
          !isExplicitVideoOnlyQuery &&
          /문서|서류|파일|계약|견적|영수증|전표|엑셀|시트|한글|워드|피디에프|pdf|xlsx|xls|docx|hwp|txt/i.test(query)));

    const instantTokenVariantMap = new Map<string, string[]>();
    for (const tk of rawTokens) {
      instantTokenVariantMap.set(tk, expandUnifiedSearchTokenVariants(tk));
    }
    const qLowerInstant = query.toLowerCase();
    const allowInstantBlurry =
      instantFieldScope === 'filename' || /흔들린|흐릿|흐린|초점|블러|손상|깨진/.test(qLowerInstant);
    const allowInstantScreenshot =
      instantFieldScope === 'filename' ||
      /스크린샷|화면\s*캡처|화면캡처|캡처|화면\s*오류|앱\s*오류|앱오류|로그인|게임|알림|문자/.test(qLowerInstant);
    const allowInstantMemoVault =
      instantFieldScope === 'filename' ||
      /주차장|기둥|택배|상자|현수막|영수증|전표|문서|서류|설명서|매뉴얼|신분증|신분|여권|학생증|명함|계약|견적|세금계산서|계산서|종이|세금|계산|사업자등록증|등록증|운전면허증|면허증|운전|면허|보험|증권|청구서|명세서|고지서|증명서|증명|등본|초본|통장|탑승권|결제|주문|화이트보드|칠판|회의|메모/.test(
        qLowerInstant
      );
    const isInstantTreeOnly =
      instantFieldScope === 'any' &&
      /(?:^|\s)(?:나무|나무들|수목|가로수|숲|숲길)(?:$|\s|사진|이미지|풍경)/.test(qLowerInstant) &&
      !/바다|해변|바닷가|수영장|보트|요트|선착장|데크|나무다리|목조다리|야자수|벤치|의자|테이블/.test(
        qLowerInstant
      );
    const isInstantSmileOnly =
      instantFieldScope === 'any' &&
      /웃는|웃고|미소|웃음|환하게\s*웃|해맑|활짝\s*웃|smile/i.test(query);
    const instantMentionsSunglasses = /선글라스|썬글라스|\bsunglasses\b/i.test(qLowerInstant);
    const instantMentionsEyeglasses =
      /(?<!물|보|쌍|망원|현미|내시)안경|뿔테|\b(?:eyeglasses|spectacles|glasses)\b/i.test(
        qLowerInstant
      );
    const isInstantSunglassesOnly =
      instantFieldScope === 'any' && instantMentionsSunglasses && !instantMentionsEyeglasses;
    const isInstantEyeglassesOnly =
      instantFieldScope === 'any' && instantMentionsEyeglasses && !instantMentionsSunglasses;

    const instantDocMatches =
      isExplicitPhotoOnlyQuery || isExplicitVideoOnlyQuery || sharedMode
        ? []
        : isPureBrowseDocIntent
        ? localDocuments
        : searchLocalDocumentFiles(cleanedSearchQuery || query, localDocuments);

    const extractFolderSetForInstant = (p: PhotoItem): Set<string> => {
      const out = new Set<string>();
      const addSeg = (raw?: string) => {
        if (!raw) return;
        const norm = raw
          .replace(/^[A-Za-z]:/g, ' ')
          .replace(/[\\/·•—–_.,()[\]#-]+/g, ' ')
          .trim();
        for (const part of norm.split(/\s+/)) {
          const tk = part.trim().toLowerCase();
          if (tk.length >= 2) out.add(tk);
        }
      };
      if (p.fullPath) {
        const segs = p.fullPath.split(/[\\/]+/);
        for (let i = 0; i < Math.max(0, segs.length - 1); i++) addSeg(segs[i]);
      }
      addSeg(p.locationKo);
      return out;
    };

    const sanitizeCapForInstant = (capRaw?: string): string =>
      String(capRaw || '')
        .replace(/^파일\s*(일부가|하단이|상단이)/, '화면 $1')
        .replace(/^파일이\s+/, '화면이 ');

    const instantTemporal = analyzedInstant.temporalFilter;
    const allInstantPhotosStaticShowcase =
      photosForSearch.length > 0 &&
      photosForSearch.every(
        (p) =>
          !p.fullPath &&
          !String(p.id || '').startsWith('local_') &&
          !String(p.id || '').startsWith('mobile_')
      );
    const bypassStaticBroadTemporalForPhotos =
      Boolean(instantTemporal?.isBroadRelativeRange) &&
      allInstantPhotosStaticShowcase &&
      rawTokens.length > 0 &&
      !photosForSearch.some(
        (p) =>
          !p.quarantined &&
          matchesTemporalDateFilter(instantTemporal, {
            dateStr: p.date,
            mtimeMs: p.mtimeMs,
            fileName: p.fullPath ? p.fullPath.split(/[\\/]/).pop() || p.name : p.name,
          })
      );

    const instantVaultMap = new Map<string, SearchResultItem>();
    if (
      !sharedMode &&
      !isExplicitPhotoOnlyQuery &&
      !isExplicitVideoOnlyQuery &&
      !hasOfficeOnlyExtScope &&
      (rawTokens.length > 0 || Boolean(instantTemporal))
    ) {
      for (const p of photosForSearch) {
        if (p.quarantined || !p.isVaultDocument) continue;
        const rawBaseName = p.fullPath ? p.fullPath.split(/[\\/]/).pop() || p.name : p.name;
        if (
          instantTemporal &&
          !bypassStaticBroadTemporalForPhotos &&
          !matchesTemporalDateFilter(instantTemporal, {
            dateStr: p.date,
            mtimeMs: p.mtimeMs,
            fileName: rawBaseName,
          })
        ) {
          continue;
        }
        const folderNoise = extractFolderSetForInstant(p);
        const cleanFileStem = rawBaseName
          .replace(/__[0-9A-Za-z가-힣_-]{1,18}_[0-9a-f]{6}(?=\.[^.]+$|$)/gi, '')
          .replace(/\.[^.]+$/, '')
          .toLowerCase();
        const cleanTags = p.tags.filter(
          (t) => !folderNoise.has(String(t || '').replace(/^#/, '').trim().toLowerCase())
        );
        const cleanKws = (p.keywordsKo || []).filter(
          (k) => k && !folderNoise.has(k.trim().toLowerCase())
        );
        const bodyCorpus = `${cleanTags.join(' ')} ${cleanKws.join(' ')} ${sanitizeCapForInstant(p.captionKo)} ${p.vaultCategoryLabel ?? ''}`.toLowerCase();
        const vaultFileStems = instantFieldScope !== 'body' ? extractKoStems(cleanFileStem) : [];
        const vaultBodyStems = instantFieldScope !== 'filename' ? extractKoStems(bodyCorpus) : [];
        const matchInstantVaultVariant = (v: string): boolean => {
          if (instantFieldScope === 'filename') {
            return matchKoTokenInStems(v, vaultFileStems, cleanFileStem, {
              allowFilenameSubstring: true,
            });
          }
          if (instantFieldScope === 'body') {
            return matchKoTokenInStems(v, vaultBodyStems, bodyCorpus);
          }
          return (
            matchKoTokenInStems(v, vaultFileStems, cleanFileStem, {
              allowFilenameSubstring: true,
            }) || matchKoTokenInStems(v, vaultBodyStems, bodyCorpus)
          );
        };
        const hitVault =
          rawTokens.length === 0
            ? Boolean(instantTemporal)
            : matchesAnalyzedClauseGroups(analyzedInstant, (tk) =>
                (instantTokenVariantMap.get(tk) || [tk]).some(matchInstantVaultVariant)
              );
        if (hitVault) {
          instantVaultMap.set(p.id, {
            photo: p,
            score: 0.91,
            matchPercentage: 95,
            matchedBy: 'text-direct',
          });
        }
      }
    }
    const instantVaultPhotos = Array.from(instantVaultMap.values());

    // 사진(searchResults) 개수도 동영상·문서와 똑같이 0.001초 만에 즉시 반영되도록 1차 어휘 매칭 즉시 계산
    const instantPhotoResults: SearchResultItem[] = [];
    if (
      !isPureBrowseVideoIntent &&
      !isPureBrowseDocIntent &&
      !isExplicitVideoOnlyQuery &&
      !isExplicitDocOnlyQuery &&
      (rawTokens.length > 0 || Boolean(instantTemporal))
    ) {
      for (const p of photosForSearch) {
        if (p.quarantined) continue;
        if (p.trashCategory === 'blurry' && !allowInstantBlurry && rawTokens.length > 0) continue;
        if (p.trashCategory === 'screenshot' && !allowInstantScreenshot && rawTokens.length > 0) continue;
        if ((p.trashCategory === 'memo' || p.isVaultDocument) && !allowInstantMemoVault && rawTokens.length > 0) continue;
        const rawBaseName = p.fullPath ? p.fullPath.split(/[\\/]/).pop() || p.name : p.name;
        if (
          instantTemporal &&
          !bypassStaticBroadTemporalForPhotos &&
          !matchesTemporalDateFilter(instantTemporal, {
            dateStr: p.date,
            mtimeMs: p.mtimeMs,
            fileName: rawBaseName,
          })
        ) {
          continue;
        }
        const folderNoise = extractFolderSetForInstant(p);
        const cleanFileStem = rawBaseName
          .replace(/__[0-9A-Za-z가-힣_-]{1,18}_[0-9a-f]{6}(?=\.[^.]+$|$)/gi, '')
          .replace(/\.[^.]+$/, '')
          .toLowerCase();
        const normEyewear = sanitizeRuntimePhotoEyewearFields(p);
        const cleanTags = normEyewear.tags.filter(
          (t) => !folderNoise.has(String(t || '').replace(/^#/, '').trim().toLowerCase())
        );
        const cleanKws = (normEyewear.keywordsKo || []).filter(
          (k) => k && !folderNoise.has(k.trim().toLowerCase())
        );
        const cleanOnPrimary = normEyewear.ontologyPrimaryTags || [];
        const isLocalOrMobilePhoto =
          Boolean(p.fullPath) ||
          String(p.id || '').startsWith('local_') ||
          String(p.id || '').startsWith('mobile_');
        const rawNormCapLower = sanitizeCapForInstant(normEyewear.captionKo).toLowerCase();
        const isStaticVisualCapForInstant =
          staticCaptionedPhotoIds.has(p.id) ||
          (Boolean(rawNormCapLower) &&
            !/^ocr:/i.test(rawNormCapLower) &&
            !/\(\d+x\d+\s*·\s*선명도/.test(rawNormCapLower));
        let cleanCap = rawNormCapLower;
        if (
          !isStaticVisualCapForInstant &&
          isLocalOrMobilePhoto &&
          (isInstantSunglassesOnly || isInstantEyeglassesOnly)
        ) {
          cleanCap = cleanCap.replace(/(?:^|\s*\|\s*)ocr:\s*.*$/i, '').trim();
        }
        if (isInstantSunglassesOnly || isInstantEyeglassesOnly) {
          cleanCap = cleanCap
            .replace(
              /(?:선글라스|썬글라스|안경)를?\s*벗은|(?:음료\s*캔과\s*)?(?:선글라스|썬글라스|안경)[이가]?\s*놓인\s*(?:테이블|책상|선반|바닥|의자)|(?:선글라스|썬글라스|안경)\s*없이/gi,
              ''
            )
            .trim();
        }
        if (isStaticVisualCapForInstant && rawNormCapLower) {
          if (isInstantSunglassesOnly) {
            if (
              NON_WORN_EYEWEAR_CAPTION_RX.test(rawNormCapLower) ||
              !/선글라스|썬글라스|\bsunglasses\b/.test(cleanCap)
            ) {
              continue;
            }
          }
          if (isInstantEyeglassesOnly) {
            const hasInstantClearGlasses =
              /(?<!물|보|쌍|망원|현미|내시)안경|뿔테|\b(?:eyeglasses|spectacles)\b/.test(cleanCap);
            if (
              NON_WORN_EYEWEAR_CAPTION_RX.test(rawNormCapLower) ||
              !hasInstantClearGlasses ||
              /선글라스|썬글라스|\bsunglasses\b/.test(cleanCap)
            ) {
              continue;
            }
          }
        }
        let bodyCorpus = `${cleanTags.join(' ')} ${cleanKws.join(' ')} ${cleanOnPrimary.join(' ')} ${cleanCap}`.toLowerCase();

        if (isInstantTreeOnly && cleanCap) {
          if (
            /바다|해변|바닷가|해수욕장|모래사장|백사장|선착장|수영장|풀장|썬베드|선베드|보트|요트|래시가드|수영복|비키니|오션뷰|수변/.test(
              bodyCorpus
            )
          ) {
            continue;
          }
          cleanCap = cleanCap.replace(
            /나무\s*(?:데크|선착장|다리|벤치|의자|테이블|기둥|난간|계단|바닥|상자|판자|울타리|구조물|조형물|그네)|대나무\s*티피/g,
            '목재시설'
          );
          bodyCorpus = `${cleanTags.join(' ')} ${cleanKws.join(' ')} ${cleanOnPrimary.join(' ')} ${cleanCap}`
            .toLowerCase()
            .replace(
              /나무\s*(?:데크|선착장|다리|벤치|의자|테이블|기둥|난간|계단|바닥|상자|판자|울타리|구조물|조형물|그네)|대나무\s*티피/g,
              '목재시설'
            );
        }
        if (isInstantSmileOnly) {
          const isInstantAnimalOnly =
            !/강아지|반려견|멍멍이|고양이|반려묘|동물|비글|보더콜리/i.test(query) &&
            (/^pet_2025/i.test(p.name) ||
              (/#반려동물|강아지|반려견|고양이|반려묘|비글|퍼그|불독|웰시코기|보더콜리/.test(bodyCorpus) &&
                !/사람|여성|남성|아이|아기|어린이|가족|부부|친구|청년|소년|소녀/.test(cleanCap)));
          if (isInstantAnimalOnly) continue;
          if (cleanCap) {
            const isInstantFaintOrNonSmile =
              /웃지\s*않|무표정|진지한|실루엣|뒷모습|옆모습|은은한\s*미소|은은하게\s*미소|부드럽게\s*미소|부드러운\s*미소|온화하게\s*미소|단정한\s*자세로\s*미소|여유로운\s*미소|미소를\s*띠며|미소를\s*띠고|먼\s*곳을\s*바라보|서로를\s*바라보|서로를\s*다정하게\s*마주보|씨워커|씨워킹|수중\s*헬멧|잠수\s*헬멧|미소를\s*지으며\s*(?:서\s*있|앞을\s*향해\s*걷고|카메라를\s*바라보)/.test(
                cleanCap
              );
            const hasInstantClearSmile =
              /환하게\s*(?:웃|미소)|활짝\s*(?:웃|미소)|해맑게\s*(?:웃|미소)|밝게\s*(?:웃|미소)|밝은\s*미소|즐거운\s*미소|치아를\s*드러내|함박웃음|크게\s*웃|웃음을\s*터뜨|웃고\s*있는|웃는\s*(?:단독|단체|어린이|아이|부부|가족|사람|여성|남성|모습|얼굴|셀카)|얼굴을\s*맞대고\s*(?:웃|미소)|붙어\s*앉아\s*미소|다정하게\s*미소\s*지으며\s*셀카|카메라를\s*향해\s*다정한\s*미소|손가락\s*하트.*미소|포근히\s*감싸\s*안으며\s*미소/.test(
                cleanCap
              );
            if (isInstantFaintOrNonSmile || !hasInstantClearSmile) {
              continue;
            }
          }
        }

        const photoFileStems = instantFieldScope !== 'body' ? extractKoStems(cleanFileStem) : [];
        const photoBodyStems = instantFieldScope !== 'filename' ? extractKoStems(bodyCorpus) : [];
        const matchesInstantTokenVariant = (v: string): boolean => {
          if (v === '안경' && instantFieldScope !== 'filename') {
            if (!/(?<!물|보|쌍|망원|현미|내시)안경/.test(`${cleanFileStem} ${bodyCorpus}`)) {
              return false;
            }
          }
          if (instantFieldScope === 'filename') {
            return matchKoTokenInStems(v, photoFileStems, cleanFileStem, {
              allowFilenameSubstring: true,
            });
          }
          if (instantFieldScope === 'body') {
            return matchKoTokenInStems(v, photoBodyStems, bodyCorpus);
          }
          return (
            matchKoTokenInStems(v, photoFileStems, cleanFileStem, {
              allowFilenameSubstring: true,
            }) || matchKoTokenInStems(v, photoBodyStems, bodyCorpus)
          );
        };
        const matchesInstantPhoto =
          rawTokens.length === 0
            ? Boolean(instantTemporal)
            : matchesAnalyzedClauseGroups(analyzedInstant, (tk) =>
                (instantTokenVariantMap.get(tk) || [tk]).some(matchesInstantTokenVariant)
              );
        if (matchesInstantPhoto) {
          instantPhotoResults.push({
            photo: p,
            score: 0.94,
            matchPercentage: 96,
            matchedBy: 'text-direct',
          });
        }
      }
      if (instantPhotoResults.length > 36) {
        instantPhotoResults.length = 36;
      }
    }
    // [얼굴 인식키 등록 인물 정밀 분리 게이트 (타 가족 사진 혼입 0% 보장)]:
    // 검색어에 등록된 본인(실명·별명)이나 가족 이름이 포함된 경우,
    // 폴더명·캡션·비전 벡터 유사도로 다른 가족의 독사진이 섞여 들어오지 않도록 오직 해당 인물의 얼굴 클러스터(또는 #이름 태그)가 검증된 사진만 통과시킨다!
    const applyRegisteredPersonPurityGate = (
      candidateResults: SearchResultItem[],
      clustersNow: FaceMemberCluster[]
    ): SearchResultItem[] => {
      if (isWorkLounge) return candidateResults;
      const secGuard = loadGhostSecretaryState();
      const bookGuard = loadGhostPassportBook();
      const regGuard = loadPassportRegState();
      const selfNames = [bookGuard.self?.realName, bookGuard.self?.nickname, secGuard.nickname]
        .map((v) => String(v || '').trim().toLowerCase())
        .filter((v) => v.length >= 2);

      const qTokensLow = rawTokens.map((t) => t.toLowerCase());
      const qCompacted = cleanedSearchQuery.replace(/\s+/g, '').toLowerCase();

      const matchedRegisteredClusters = (clustersNow || []).filter((c) => {
        if (!c || c.excludedAsPasserby) return false;
        const isSelfC = Boolean(regGuard.selfClusterId && c.clusterId === regGuard.selfClusterId);
        const cNames = Array.from(
          new Set(
            [
              c.registeredName,
              ...Object.values(c.roomPersonas || {}),
              ...(isSelfC ? selfNames : []),
            ]
              .map((v) => String(v || '').trim().toLowerCase())
              .filter((v) => v.length >= 2)
          )
        );
        if (cNames.length === 0) return false;
        return cNames.some(
          (nm) =>
            qTokensLow.includes(nm) ||
            qCompacted === nm ||
            qCompacted === `${nm}사진` ||
            qCompacted.startsWith(`${nm}사진`)
        );
      });

      if (matchedRegisteredClusters.length > 0) {
        // [근본 수정]: 동일 인물(예: '은호')이 여러 날짜·각도의 분할 서브 클러스터로 나뉘어 있을 때
        // 기존 `.every()`는 서브 클러스터 간 교집합(AND)을 강제해 다른 날짜·각도 사진을 서로 탈락시켰음.
        // 인물 이름별 그룹을 묶어 서로 다른 인물 간에는 every(AND), 같은 인물의 서브 클러스터 간에는 some(OR 합집합)으로 판정!
        const personClusterGroups = new Map<string, FaceMemberCluster[]>();
        for (const mc of matchedRegisteredClusters) {
          const isSelfMc = Boolean(regGuard.selfClusterId && mc.clusterId === regGuard.selfClusterId);
          const groupKey =
            String(mc.registeredName || '').trim().toLowerCase() ||
            (isSelfMc ? '__self__' : mc.clusterId);
          const bucket = personClusterGroups.get(groupKey) || [];
          bucket.push(mc);
          personClusterGroups.set(groupKey, bucket);
        }
        const groupedClusterLists = Array.from(personClusterGroups.values());

        // [인물 검색 Recall 100% 보강]: 순수 인물명 단독 검색("은호", "백은숙", "백은숙 사진" 등)일 때,
        // photo.tags에 #이름이 아직 박히지 않아 candidateResults에 누락된 동일 인물 클러스터 매칭 사진들을
        // 보유 갤러리 전체에서 직접 끌어올려 합집합으로 100% 빠짐없이 노출합니다.
        const matchedNameSet = new Set<string>();
        for (const mc of matchedRegisteredClusters) {
          const isSelfMc = Boolean(regGuard.selfClusterId && mc.clusterId === regGuard.selfClusterId);
          for (const v of [mc.registeredName, ...Object.values(mc.roomPersonas || {}), ...(isSelfMc ? selfNames : [])]) {
            const cleanV = String(v || '').trim().toLowerCase();
            if (cleanV.length >= 2) matchedNameSet.add(cleanV);
          }
        }
        const isPurePersonNameOnlyQuery =
          rawTokens.length > 0 &&
          rawTokens.every((t) => {
            const tl = t.toLowerCase();
            return matchedNameSet.has(tl) || /^(사진|얼굴|모습|인물|전부|다|보여줘|찾아줘)$/.test(tl);
          });

        let poolResults = candidateResults;
        if (isPurePersonNameOnlyQuery) {
          const allGalleryPhotos = filterVisibleGalleryPhotos(get().photos || []);
          const existingIds = new Set(candidateResults.map((r) => r.photo.id));
          const extraHits: SearchResultItem[] = [];
          for (const p of allGalleryPhotos) {
            if (!p || existingIds.has(p.id)) continue;
            extraHits.push({
              photo: p,
              score: 0.96,
              matchPercentage: 98,
              matchedBy: 'text-direct' as const,
            });
          }
          if (extraHits.length > 0) {
            poolResults = [...candidateResults, ...extraHits];
          }
        }

        return poolResults.filter((item) => {
          const p = item.photo;
          if (isNonPortraitOrAiPhoto(p.name, p.fullPath)) return false;
          const pTagsLow = new Set((p.tags || []).map((t) => String(t || '').trim().toLowerCase()));
          const isMobileP = !p.fullPath && String(p.id || '').startsWith('mobile_');
          const pDedup = !isMobileP
            ? String(p.name || '')
                .split(/[\\/]/)
                .pop()!
                .replace(/__[0-9A-Za-z가-힣_-]{1,18}_[0-9a-f]{6}(?=\.[^.]+$)/i, '')
                .trim()
                .toLowerCase()
            : '';

          return groupedClusterLists.every((groupClusters) =>
            groupClusters.some((mc) => {
              const isSelfMc = Boolean(regGuard.selfClusterId && mc.clusterId === regGuard.selfClusterId);
              const mcNames = Array.from(
                new Set(
                  [
                    mc.registeredName,
                    ...Object.values(mc.roomPersonas || {}),
                    ...(isSelfMc ? selfNames : []),
                  ]
                    .map((v) => String(v || '').trim().toLowerCase())
                    .filter((v) => v.length >= 2)
                )
              );
              if (mcNames.some((nm) => pTagsLow.has(`#${nm}`))) return true;

              const rejForMc = new Set(
                (regGuard.rejectedKeys || [])
                  .filter((k) => k.startsWith(`${mc.clusterId}::`))
                  .map((k) => k.split('::')[1])
                  .filter(Boolean)
              );
              const refFiles = new Set(
                [
                  ...(mc.matchedPhotoFiles || []),
                  ...(mc.yearlyBestCuts || []).map((yc) => yc.representativePhoto).filter(Boolean),
                ].filter((f) => f && !rejForMc.has(f))
              );
              if (p.id && refFiles.has(p.id)) return true;
              if (!isMobileP && refFiles.has(p.name)) return true;
              if (pDedup) {
                for (const rf of refFiles) {
                  const rfDedup = String(rf || '')
                    .split(/[\\/]/)
                    .pop()!
                    .replace(/__[0-9A-Za-z가-힣_-]{1,18}_[0-9a-f]{6}(?=\.[^.]+$)/i, '')
                    .trim()
                    .toLowerCase();
                  if (rfDedup && rfDedup === pDedup) return true;
                }
              }
              return false;
            })
          );
        });
      }

      // 아직 얼굴 클러스터가 등록되지 않은 본인 닉네임·여권 이름 단독 검색 시 무관한 벡터 폴백 차단
      const knownUnregisteredPersonNames = new Set<string>(
        [
          ...selfNames,
          ...bookGuard.members.map((m) => String(m.realName || '').trim().toLowerCase()),
          ...Array.from(passportTagSet).map((t) => t.replace(/^#/, '').toLowerCase()),
        ].filter((v) => v.length >= 2)
      );
      const isDirectUnregPersonQuery =
        Boolean(qCompacted) &&
        Array.from(knownUnregisteredPersonNames).some(
          (pn) => qCompacted === pn || qCompacted === `${pn}사진`
        );
      if (isDirectUnregPersonQuery) {
        return candidateResults.filter((item) => {
          const pTagsLow = new Set((item.photo.tags || []).map((t) => String(t || '').trim().toLowerCase()));
          return Array.from(knownUnregisteredPersonNames).some(
            (pn) => (qCompacted === pn || qCompacted === `${pn}사진`) && pTagsLow.has(`#${pn}`)
          );
        });
      }
      return candidateResults;
    };

    const gatedInstantPhotoResults = applyRegisteredPersonPurityGate(instantPhotoResults, faceClusters);
    instantPhotoResults.length = 0;
    instantPhotoResults.push(...gatedInstantPhotoResults);

    const prevStateForInstant = get();
    const keepPrevPhotoResultsDuringRefresh =
      preserveCurrentSpace &&
      prevStateForInstant.hasExecutedUserSearch &&
      prevStateForInstant.activeQuery.trim() === query &&
      prevStateForInstant.searchResults.length > 0 &&
      instantPhotoResults.length === 0;

    const instantVideoLexical =
      isExplicitPhotoOnlyQuery || isExplicitDocOnlyQuery || sharedMode
        ? []
        : isPureBrowseVideoIntent
        ? videoSceneItems.map((v) => ({
            ...v,
            matchedSeekSec: 0,
            matchedTimestamp: '00:00',
          }))
        : searchVideoSceneItems(cleanedSearchQuery || query, videoSceneItems);

    const instantHasDirectDocFileHit = instantDocMatches.some((d) => Boolean(d.matchedInFileName));
    const immediateSpace: SearchSpaceMode = preserveCurrentSpace
      ? searchSpace
      : sharedMode || isExplicitPhotoOnlyQuery
      ? 'gallery'
      : isExplicitVideoOnlyQuery
      ? 'video'
      : isExplicitDocOnlyQuery
      ? 'vault'
      : isExplicitVideoIntent && instantVideoLexical.length > 0
      ? 'video'
      : isExplicitDocIntent && (instantDocMatches.length > 0 || instantVaultPhotos.length > 0)
      ? 'vault'
      : hasUserSelectedSearchTab
      ? searchSpace
      : isTimeRangeOrAlumniQuery
      ? 'gallery'
      : instantHasDirectDocFileHit
      ? 'vault'
      : searchSpace;
    set({
      searchSpace: immediateSpace,
      hasExecutedUserSearch: true,
      isSearchPending: true,
      activeQuery: query,
      searchResults: keepPrevPhotoResultsDuringRefresh
        ? prevStateForInstant.searchResults
        : instantPhotoResults,
      matchedLocalDocs: instantDocMatches,
      matchedVaultPhotos: instantVaultPhotos,
      matchedVideoScenes: instantVideoLexical,
    });

    // [통합 3-Track 고속 병렬 검색] 매체 범위(mediaScope)에 맞춰 정밀 병렬 평가
    const [docMatches, photoSearchOut] = await Promise.all([
      localDocuments.length > 0 ||
      isExplicitPhotoOnlyQuery ||
      isExplicitVideoOnlyQuery ||
      sharedMode ||
      isPureBrowseDocIntent
        ? Promise.resolve(instantDocMatches)
        : searchLocalDocumentFilesAsync(cleanedSearchQuery || query, localDocuments),
      cleanedSearchQuery &&
      !isPureBrowseVideoIntent &&
      !isPureBrowseDocIntent &&
      !isExplicitVideoOnlyQuery &&
      !isExplicitDocOnlyQuery
        ? executeTextSearch(cleanedSearchQuery, photosForSearch, 'text-direct')
        : Promise.resolve({ results: [], embedMs: 0, searchMs: 0 }),
    ]);
    if (reqSeq !== storeSharedRefs.latestRunTextQuerySeq) return;

    const videoMatches =
      isExplicitPhotoOnlyQuery || isExplicitDocOnlyQuery || sharedMode
        ? []
        : isPureBrowseVideoIntent
        ? instantVideoLexical
        : await searchVideoSceneItemsAsync(
            cleanedSearchQuery || query,
            videoSceneItems,
            photosForSearch,
            photoSearchOut.results
          );
    if (reqSeq !== storeSharedRefs.latestRunTextQuerySeq) return;

    let { results } = photoSearchOut;
    const { embedMs, searchMs } = photoSearchOut;

    results = applyRegisteredPersonPurityGate(results, faceClusters);

    const expansionBadges: string[] = [];

    if (isTimeRangeOrAlumniQuery) {
      if (queryYearTokens.length > 0) {
        expansionBadges.push(`#${queryYearTokens[0]}년사진`);
      }
      if (matchedSeasons.size > 0) {
        const seasonNames = Array.from(matchedSeasons).join('·');
        expansionBadges.push(`#${seasonNames}계절사진`);
      }
      if (matchedSchoolNouns.length > 0) {
        expansionBadges.push(`#${alumniSchoolName}`);
      }

      // 아날로그 스캔 사진(느슨한 타임라인: '1989년 봄', '1989년 가을' 등) 양방향 매칭 검사
      const matchedAnalogFiles = new Map<
        string,
        { analogItem: AnalogScannedPhotoItem; reasonTags: string[] }
      >();

      for (const item of analogScannedPhotos) {
        const relatedProposals = analogYearProposals.filter(
          (p) => p.targetAnalogPhotoId === item.id
        );
        const effectiveGroup =
          !item.unknownDatePlace
            ? item.looseTimelineGroup
            : relatedProposals[0]?.proposedTimelineGroup || `${alumniGradYear}년 가을`;
        const effectivePlace =
          item.appliedSticks.join(' ') || relatedProposals[0]?.proposedPlaceTag || '';

        const itemKeywords = new Set<string>([          ...(item.expandedSearchKeywords ?? []),
          ...buildBidirectionalStickKeywords({
            year: alumniGradYear,
            looseTimelineGroup: effectiveGroup,
            place: effectivePlace,
            schoolName: alumniSchoolName,
          }),
        ]);

        // 2월 검색 시 '1989년 봄'(입학/신학기)과 '1989년 겨울'(졸업식) 모두 매칭!
        const yearOk =
          queryYearTokens.length === 0 ||
          queryYearTokens.some((yt) => itemKeywords.has(yt));
        const seasonOk =
          matchedSeasons.size === 0 ||
          Array.from(matchedSeasons).some(
            (sk) =>
              effectiveGroup.includes(sk) ||
              itemKeywords.has(sk) ||
              // '2월'은 졸업/입학 시즌이므로 1989년 봄 스캔본과 100% 매칭
              (matchedMonthOrEventTokens.includes('2월') && effectiveGroup.includes('봄'))
          );
        const schoolOk =
          matchedSchoolNouns.length === 0 ||
          matchedSchoolNouns.some((sn) => itemKeywords.has(sn));

        if (yearOk && seasonOk && schoolOk) {
          const reasonTags = [            `#${effectiveGroup.replace(/\s+/g, '')}`,
            ...(matchedMonthOrEventTokens.length > 0
              ? [`#${matchedMonthOrEventTokens[0]}사진`]
              : []),
            ...(matchedSchoolNouns.length > 0 ? [`#${alumniSchoolName}`] : []),
          ];
          matchedAnalogFiles.set(item.photoFile, { analogItem: item, reasonTags });
        }
      }

      // 매칭된 아날로그/동창회 사진들을 최상단(99% 일치)으로 소환
      if (matchedAnalogFiles.size > 0) {
        const boostedResults: SearchResultItem[] = [];
        const seenIds = new Set<string>();

        for (const [fileName, info] of matchedAnalogFiles.entries()) {
          const foundPhoto = photosForSearch.find((p) => !p.quarantined && p.name === fileName);
          if (foundPhoto) {
            seenIds.add(foundPhoto.id);
            const enrichedPhoto: PhotoItem = {
              ...foundPhoto,
              tags: Array.from(
                new Set([...info.reasonTags, ...expansionBadges, ...foundPhoto.tags])
              ),
              captionKo: `${info.analogItem.captionKo} (${alumniSchoolName} 기본 상속 · ${info.analogItem.looseTimelineGroup})`,
            };
            boostedResults.push({
              photo: enrichedPhoto,
              score: 0.99,
              matchPercentage: 99,
              matchedBy: 'text-direct',
            });
          }
        }

        // 만약 라운지 고유 명사('성동', '성동고')나 연도('89년')가 포함된 동창회 검색이면 방 안의 다른 추억 사진들도 후순위로 함께 상속 소환
        const remainingResults = results.filter((r) => !seenIds.has(r.photo.id));
        results = [...boostedResults, ...remainingResults];
      }
    }

    // 촬영 서류(isVaultDocument) 매칭 계산 (공유 사진방에서는 내 기기 서류함 누출 완전 차단)
    const vaultMap = new Map<string, SearchResultItem>(instantVaultMap);
    if (!sharedMode) {
      for (const r of results) {
        if (r.photo.isVaultDocument) {
          vaultMap.set(r.photo.id, r);
        }
      }
    }
    const vaultPhotoMatches =
      sharedMode || isExplicitPhotoOnlyQuery || isExplicitVideoOnlyQuery || hasOfficeOnlyExtScope
        ? []
        : Array.from(vaultMap.values());

    const hasDirectDocFileNameMatch = docMatches.some((d) => Boolean(d.matchedInFileName));
    const hasDirectPhotoLexicalMatch = results.some((r) => (r.lexicalHits ?? 0) > 0);
    const hasExplicitMediaLock =
      isExplicitPhotoOnlyQuery || isExplicitVideoOnlyQuery || isExplicitDocOnlyQuery;

    let targetSpace: SearchSpaceMode = preserveCurrentSpace
      ? searchSpace
      : sharedMode || isExplicitPhotoOnlyQuery
      ? 'gallery'
      : isExplicitVideoOnlyQuery
      ? 'video'
      : isExplicitDocOnlyQuery
      ? 'vault'
      : isExplicitVideoIntent && videoMatches.length > 0
      ? 'video'
      : isExplicitDocIntent && (docMatches.length > 0 || vaultPhotoMatches.length > 0)
      ? 'vault'
      : hasUserSelectedSearchTab
      ? searchSpace
      : isTimeRangeOrAlumniQuery
      ? 'gallery'
      : hasDirectDocFileNameMatch && !hasDirectPhotoLexicalMatch
      ? 'vault'
      : 'gallery';

    // 사용자가 명시적으로 매체('사진' / '동영상' / '문서')를 지정하지 않은 일반 검색어(!hasExplicitMediaLock)일 때만
    // 현재 탭 결과가 0건이면 결과가 존재하는 탭으로 자동 안내합니다.
    if (!hasUserSelectedSearchTab && !preserveCurrentSpace && !hasExplicitMediaLock) {
      if (targetSpace === 'gallery' && results.length === 0) {
        if (videoMatches.length > 0) targetSpace = 'video';
        else if (docMatches.length > 0 || vaultPhotoMatches.length > 0) targetSpace = 'vault';
      } else if (targetSpace === 'video' && videoMatches.length === 0) {
        if (results.length > 0) targetSpace = 'gallery';
        else if (docMatches.length > 0 || vaultPhotoMatches.length > 0) targetSpace = 'vault';
      } else if (
        targetSpace === 'vault' &&
        docMatches.length === 0 &&
        vaultPhotoMatches.length === 0
      ) {
        if (results.length > 0) targetSpace = 'gallery';
        else if (videoMatches.length > 0) targetSpace = 'video';
      }
    }

    const topTags =
      expansionBadges.length > 0
        ? Array.from(
            new Set([              ...expansionBadges,
              ...results.slice(0, 3).flatMap((r) => r.photo.tags),
            ])
          ).slice(0, 4)
        : Array.from(new Set(results.slice(0, 4).flatMap((r) => r.photo.tags))).slice(0, 3);

    // [성우 브리핑 (현수 / 선희) — 검색 결과 군더더기 배제 표준 안내]
    // 1) 결과 없음: "검색 결과가 없습니다."로 간단하게 읽기
    // 2) 결과 있음: "요청하신 ~ 검색 결과" 군더더기 제외하고 "사진 0장을 찾았습니다."로 간결하게 브리핑
    const searchBriefingKo =
      targetSpace === 'video' && videoMatches.length > 0
        ? `일치하는 동영상 장면 ${videoMatches.length}건을 찾았습니다.`
        : targetSpace === 'vault' && (docMatches.length > 0 || vaultPhotoMatches.length > 0)
        ? `관련 서류 ${docMatches.length + vaultPhotoMatches.length}건을 찾았습니다.`
        : results.length > 0
        ? `사진 ${results.length}장을 찾았습니다.`
        : '검색 결과가 없습니다.';
    if (fromVoice) {
      void speakWithHyunsuOrSunhi(searchBriefingKo, 'hyunsu_briefing');
    }

    const hasAnyMatchedResult =
      results.length > 0 ||
      videoMatches.length > 0 ||
      docMatches.length > 0 ||
      vaultPhotoMatches.length > 0;

    set({
      searchSpace: targetSpace,
      hasExecutedUserSearch: true,
      isSearchPending: false,
      activeQuery: query,
      matchedTags: topTags.length ? topTags : results.length > 0 ? ['#AI내용검색'] : [],
      searchResults: results,
      matchedVaultPhotos: vaultPhotoMatches,
      matchedLocalDocs: docMatches,
      matchedVideoScenes: videoMatches,
      telemetry: telemetry ? { ...telemetry, lastQueryMs: +(embedMs + searchMs).toFixed(1) } : null,
      lastQuarantineToast:
        isTimeRangeOrAlumniQuery && results.length > 0
          ? ` “${query}” 관련 계절·시기 사진 ${results.length}장을 찾았어요!`
          : fromVoice && isMobileVoiceEnvironment() && hasAnyMatchedResult
          ? `[현수 성우 브리핑] ${searchBriefingKo}`
          : null,
    });

    // [무블로킹 2단계 백그라운드 전수 보강]: 첫 검색 결과는 즉시 표시한 뒤,
    // 쿼리 인코더 콜드스타트 직후(PC·모바일 공통) 또는 미임베딩 로컬 동영상이 있을 때 전체 영상을 끝까지 순차 임베딩하며 결과를 실시간 갱신
    const needsVideoKeyframeWarmup =
      !isExplicitPhotoOnlyQuery &&
      zCoreBridge.isConnected &&
      hasUnindexedLocalVideos(videoSceneItems, 1);
    if (!sharedMode && (!encoderReadyBeforeQuery || needsVideoKeyframeWarmup)) {
      void (async () => {
        await ensureTextQueryEncoderLoaded();
        if (reqSeq !== storeSharedRefs.latestRunTextQuerySeq) return;

        const refreshSearchWithLatestEmbedded = async (
          cachedPhotoOut?: { results: SearchResultItem[]; embedMs: number; searchMs: number }
        ) => {
          const cur = get();
          if (!cur.hasExecutedUserSearch || cur.activeQuery !== query) return null;
          const latestRawPhotos = resolveLoungePhotoCorpus({
            activeLoungeType: cur.activeLoungeType,
            activeFamilyRoom: cur.activeFamilyRoom,
            photos: cur.photos,
            sharedRoomHostPhotos: cur.sharedRoomHostPhotos,
            sharedRoomAddedPhotos: cur.sharedRoomAddedPhotos,
          });
          const latestPersonalPhotos = isolatePersonalPhotos(latestRawPhotos);
          const latestPhotosForSearch = isWorkLounge
            ? latestPersonalPhotos.map((p) => ({
                ...p,
                tags: p.tags.filter((t) => !passportTagSet.has(t)),
              }))
            : latestPersonalPhotos;

          const refreshedPhotoOut =
            cachedPhotoOut ||
            (cleanedSearchQuery && !isPureBrowseVideoIntent && !isPureBrowseDocIntent
              ? await executeTextSearch(cleanedSearchQuery, latestPhotosForSearch, 'text-direct')
              : photoSearchOut);
          if (reqSeq !== storeSharedRefs.latestRunTextQuerySeq) return null;
          const refreshedVideos =
            isExplicitPhotoOnlyQuery || isPureBrowseDocIntent || sharedMode
              ? videoMatches
              : await searchVideoSceneItemsAsync(
                  cleanedSearchQuery || query,
                  cur.videoSceneItems,
                  latestPhotosForSearch,
                  refreshedPhotoOut.results
                );
          if (reqSeq !== storeSharedRefs.latestRunTextQuerySeq) return null;
          const latest = get();
          if (!latest.hasExecutedUserSearch || latest.activeQuery !== query) return null;
          const refreshedResults = applyRegisteredPersonPurityGate(
            refreshedPhotoOut.results,
            latest.faceClusters
          );
          const nextResults = !isTimeRangeOrAlumniQuery ? refreshedResults : latest.searchResults;
          const nextVaultMap = new Map<string, SearchResultItem>();
          if (!sharedMode && !isExplicitPhotoOnlyQuery) {
            for (const vr of nextResults) {
              if (vr.photo.isVaultDocument) {
                nextVaultMap.set(vr.photo.id, vr);
              }
            }
          }
          set({
            matchedVideoScenes: refreshedVideos,
            ...(!isTimeRangeOrAlumniQuery
              ? {
                  searchResults: refreshedResults,
                  matchedVaultPhotos: Array.from(nextVaultMap.values()),
                }
              : {}),
            ...(isExplicitVideoIntent && refreshedVideos.length > 0
              ? { searchSpace: 'video' }
              : !hasUserSelectedSearchTab &&
                !isExplicitVideoIntent &&
                !isExplicitDocIntent &&
                refreshedPhotoOut.results.length > 0
              ? { searchSpace: 'gallery' }
              : {}),
          });
          return refreshedPhotoOut;
        };

        if (!needsVideoKeyframeWarmup) {
          await refreshSearchWithLatestEmbedded();
          return;
        }

        const matchedDatePrefixes = new Set<string>();
        for (const r of results.slice(0, 24)) {
          const dm = String(r.photo.name || '').match(/(20\d{6})/);
          if (dm) matchedDatePrefixes.add(dm[1]);
        }
        const prioritized = [
          ...videoMatches,
          ...videoSceneItems
            .filter((v) => !videoMatches.some((m) => m.id === v.id))
            .sort((a, b) => {
              const aHit = Array.from(matchedDatePrefixes).some((d) =>
                String(a.videoFileName || '').includes(d)
              )
                ? 0
                : 1;
              const bHit = Array.from(matchedDatePrefixes).some((d) =>
                String(b.videoFileName || '').includes(d)
              )
                ? 0
                : 1;
              return aHit - bHit;
            }),
        ];

        let cachedRefreshPhotoOut:
          | { results: SearchResultItem[]; embedMs: number; searchMs: number }
          | undefined = encoderReadyBeforeQuery ? photoSearchOut : undefined;
        const maxChunks = Math.max(1, Math.ceil(prioritized.length / 24) + 1);
        for (let chunkIdx = 0; chunkIdx < maxChunks; chunkIdx++) {
          if (reqSeq !== storeSharedRefs.latestRunTextQuerySeq) return;
          if (!hasUnindexedLocalVideos(get().videoSceneItems, 1)) break;
          const didEmbed = await ensureVideoKeyframesEmbeddedForSearch(
            prioritized,
            24,
            () => reqSeq !== storeSharedRefs.latestRunTextQuerySeq,
            1
          );
          if (reqSeq !== storeSharedRefs.latestRunTextQuerySeq) return;
          const out = await refreshSearchWithLatestEmbedded(cachedRefreshPhotoOut);
          if (!out) return;
          cachedRefreshPhotoOut = out;
          if (!didEmbed) break;
        }
      })();
    }
  },

  toggleMicRecording: async () => {
    const {
      isListening,
      photos,
      voiceThreshold,
      telemetry,
      localDocuments,
      videoSceneItems,
      searchSpace,
      hasUserSelectedSearchTab,
    } = get();
    if (!isListening) {
      try {
        set({ isListening: true, isSlimCapsule: false, interimSttPreview: '' });
        await voiceSession.start({
          onAmplitude: (bands) => set({ liveWaveBands: bands }),
          onInterimStt: (text) => set({ interimSttPreview: text }),
          onAutoStop: () => {
            if (get().isListening) {
              void get().toggleMicRecording();
            }
          },
        });
      } catch {
        set({
          isListening: false,
          lastQuarantineToast:
            '연결된 마이크가 없거나 마이크 권한이 거부되었습니다. PC에서는 검색창에 텍스트로 입력해 주세요.',
        });
      }
    } else {
      const previewBeforeStop = (get().interimSttPreview || '').trim();
      set({ isListening: false });
      const { audioBlob, backgroundSttTranscript } = await voiceSession.stop();
      const effectiveStt = (
        backgroundSttTranscript ||
        previewBeforeStop ||
        get().interimSttPreview ||
        ''
      ).trim();
      const stNow = get();
      const sharedNow = isSharedPhotoLounge(stNow.activeLoungeType);
      const voiceCorpus = sharedNow
        ? resolveLoungePhotoCorpus({
            activeLoungeType: stNow.activeLoungeType,
            activeFamilyRoom: stNow.activeFamilyRoom,
            photos,
            sharedRoomHostPhotos: stNow.sharedRoomHostPhotos,
            sharedRoomAddedPhotos: stNow.sharedRoomAddedPhotos,
          }).map(sanitizeSharedPhotoPrivacy)
        : isolatePersonalPhotos(photos);
      const { trace } = await executeZeroSttVoiceSearch({
        audioBlob,
        backgroundSttTranscript: effectiveStt,
        photos: voiceCorpus,
        threshold: voiceThreshold,
      });

      const resolvedSpoken = (effectiveStt || trace.resolvedQuery || '').trim();
      if (!resolvedSpoken) {
        set({
          lastQuarantineToast: '음성이 인식되지 않았습니다. 마이크에 대고 다시 말씀해 주세요.',
        });
        return;
      }

      // [마이크 음성 인식 직후 통합 실행 + 현수/선희 성우 100% 자동 발화]
      const spokenUtterance = resolvedSpoken;
      set((state) => ({
        lastVoiceTrace: trace,
        voiceTraceHistory: [trace, ...state.voiceTraceHistory].slice(0, 12),
        isSlimCapsule: true,
      }));
      await get().runTextQuery(spokenUtterance, { fromVoice: true });
    }
  },

  runPresetVoiceQuery: async (presetId: string, forceFallbackDemo = false) => {
    const {
      photos,
      voiceThreshold,
      telemetry,
      localDocuments,
      videoSceneItems,
      searchSpace,
      hasUserSelectedSearchTab,
    } = get();
    const def = PRESET_QUERIES.find((p) => p.id === presetId);

    if (def?.wavFile) {
      try {
        const audio = new Audio(`/__poc/audio/file?f=${encodeURIComponent(def.wavFile)}`);
        audio.volume = 0.26;
        void audio.play().catch(() => {});
      } catch {
        /* ignore */
      }
    }

    const { results, trace } = await executeZeroSttVoiceSearch({
      presetId,
      photos,
      threshold: voiceThreshold,
      forceSimulateLowAudioConfidence: forceFallbackDemo,
    });

    const [docMatches, videoMatches] = await Promise.all([      searchLocalDocumentFilesAsync(trace.resolvedQuery, localDocuments),
      searchVideoSceneItemsAsync(trace.resolvedQuery, videoSceneItems, photos, results),
    ]);
    const vaultPhotoMatches = results.filter((r) => r.photo.isVaultDocument);
    const targetSpace: SearchSpaceMode = hasUserSelectedSearchTab ? searchSpace : 'video';
    const topTags = Array.from(new Set(results.slice(0, 4).flatMap((r) => r.photo.tags))).slice(0, 3);

    set((state) => ({
      searchSpace: targetSpace,
      hasExecutedUserSearch: true,
      activeQuery: trace.resolvedQuery,
      matchedTags: topTags.length ? topTags : [def?.categoryTag || '#오디오매칭'],
      searchResults: results,
      matchedVaultPhotos: vaultPhotoMatches,
      matchedLocalDocs: docMatches,
      matchedVideoScenes: videoMatches,
      lastVoiceTrace: trace,
      voiceTraceHistory: [trace, ...state.voiceTraceHistory].slice(0, 12),
      telemetry: telemetry ? { ...telemetry, lastQueryMs: trace.totalMs } : null,
    }));
  },

  toggleBookmark: (photoId: string) => {
    set((state) => ({
      photos: state.photos.map((p) => (p.id === photoId ? { ...p, bookmarked: !p.bookmarked } : p)),
      searchResults: state.searchResults.map((r) =>
        r.photo.id === photoId ? { ...r, photo: { ...r.photo, bookmarked: !r.photo.bookmarked } } : r
      ),
      selectedPhoto:
        state.selectedPhoto?.id === photoId
          ? { ...state.selectedPhoto, bookmarked: !state.selectedPhoto.bookmarked }
          : state.selectedPhoto,
    }));
  },

  // ─────────────── 사진 상세 & 연사 묶음 탐색 ───────────────
  selectedPhoto: null,
  selectedBurstGroup: null,
  setSelectedPhoto: (selectedPhoto, selectedBurstGroup = null) => {
    const sharedMode = isSharedPhotoLounge(get().activeLoungeType);
    const safePhoto =
      selectedPhoto && sharedMode ? sanitizeSharedPhotoPrivacy(selectedPhoto) : selectedPhoto;
    const rawBurst =
      selectedPhoto &&
      Array.isArray(selectedBurstGroup) &&
      selectedBurstGroup.length >= 2 &&
      selectedBurstGroup.some((p) => p.id === selectedPhoto.id)
        ? selectedBurstGroup
        : null;
    const safeBurst =
      rawBurst && sharedMode ? rawBurst.map(sanitizeSharedPhotoPrivacy) : rawBurst;
    set({
      selectedPhoto: safePhoto,
      selectedBurstGroup: safeBurst,
    });
  },
  pruneUnreachableLocalPhoto: (photoId) => {
    if (!photoId || !zCoreBridge.isConnected || zCoreBridge.isInSelfUpdateGrace()) {
      return;
    }
    const cur = get();
    const target = cur.photos.find((p) => p.id === photoId);
    if (!target) return;
    const isLocalZCoreItem =
      Boolean(target.fullPath) ||
      String(target.fullUrl || '').includes('127.0.0.1') ||
      String(target.thumbUrl || '').includes('127.0.0.1');
    if (!isLocalZCoreItem) return;

    markLocalPhotoUnreachable(photoId, target.fullPath);

    set((state) => {
      if (!state.photos.some((p) => p.id === photoId)) return {};
      const nextDupGroups: DuplicateGroup[] = [];
      const singletonReleasedIds = new Set<string>();
      const newBestIds = new Set<string>();
      for (const grp of state.duplicateGroups) {
        const remainingIds = grp.photoIds.filter((id) => id !== photoId);
        if (remainingIds.length >= 2) {
          const nextBest = remainingIds.includes(grp.bestPhotoId) ? grp.bestPhotoId : remainingIds[0];
          if (nextBest !== grp.bestPhotoId) newBestIds.add(nextBest);
          nextDupGroups.push({ ...grp, photoIds: remainingIds, bestPhotoId: nextBest });
        } else if (remainingIds.length === 1) {
          singletonReleasedIds.add(remainingIds[0]);
        }
      }

      const nextPhotos = state.photos
        .filter((p) => p.id !== photoId)
        .map((p) => {
          if (singletonReleasedIds.has(p.id)) {
            return {
              ...p,
              duplicateGroupId: undefined,
              isBestInDuplicateGroup: false,
              trashCategory: p.trashCategory === 'duplicate' ? undefined : p.trashCategory,
              tags: (p.tags || []).filter((t) => t !== '#연사·중복사본'),
            };
          }
          if (newBestIds.has(p.id)) {
            return {
              ...p,
              isBestInDuplicateGroup: true,
              trashCategory: p.trashCategory === 'duplicate' ? undefined : p.trashCategory,
              tags: (p.tags || []).filter((t) => t !== '#연사·중복사본'),
            };
          }
          return p;
        });

      saveSessionCachedPcCleanupSnapshot(nextPhotos, nextDupGroups);

      const nextBurst = state.selectedBurstGroup
        ? state.selectedBurstGroup.filter((p) => p.id !== photoId)
        : null;
      const validNextBurst = nextBurst && nextBurst.length >= 2 ? nextBurst : null;

      let nextSelected = state.selectedPhoto;
      if (state.selectedPhoto?.id === photoId) {
        nextSelected =
          validNextBurst?.[0] ||
          nextBurst?.[0] ||
          state.searchResults.find((r) => r.photo.id !== photoId)?.photo ||
          nextPhotos.find((p) => !p.quarantined) ||
          null;
      }

      return {
        photos: nextPhotos,
        duplicateGroups: nextDupGroups,
        searchResults: state.searchResults.filter((r) => r.photo.id !== photoId),
        matchedVaultPhotos: state.matchedVaultPhotos.filter((r) => r.photo.id !== photoId),
        selectedBurstGroup: validNextBurst,
        selectedPhoto: nextSelected,
      };
    });
  },

  // ─────────────── [스펙 2] Z몬스터 정리 4대 탭 & 바둑판 Pick & 3중 타임머신 안전망 (Undo) ───────────────
});
