import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSaySeeStore } from '../../store/useSaySeeStore';
import type { LocalDocumentFile, PhotoItem, VideoSceneItem } from '../../types/saysee';
import {
  clearAllRecentSearches,
  loadRecentSearches,
  pushRecentSearch,
  removeRecentSearch,
} from '../../services/recentSearchHistory';
import {
  getPhotoAutoRotationStyle,
  usePhotoAutoRotationVersion,
} from '../../services/ai/photoOrientationStore';
import {
  cleanVideoTimestampLabel,
  groupBurstSearchResults,
  resolveVideoCardThumbUrl,
} from '../../services/aiEngine';
import {
  buildDocPreviewSnippet,
  formatVideoCardOcrSummary,
  maskSensitiveDocText,
  renderDocTextWithInlineCredentialCopy,
  renderHighlightedDocText,
  resolveDocExtBadge,
} from '../../components/PricingModal';
import {
  isCapacitorNativeMobileRuntime,
  isIosMobileBrowserOrApp,
  openNativeAppPermissionSettings,
  shareMobileFileToKakaoOneTap,
} from '../../services/ghostiMobileCareBridge';
import { loadMobileImportedDocBinaryBase64 } from '../../services/mobileDocumentImportService';
import {
  SEARCH_STAGE_MOBILE_ROLLING_PLACEHOLDERS_10,
  PLACEHOLDER_ROLLING_INTERVAL_MS,
  getAndAdvanceSessionPlaceholderStartIndex,
} from '../../services/weeklyCareAndPlaceholderEngine';
import { SilentIndexingStatusBar } from '../../components/SilentIndexingStatusBar';

type ExplorerCategory = 'all' | 'photo' | 'video' | 'doc' | 'folder';
type SourceFilter = 'all' | 'phone' | 'pc';
type SortMode = 'latest' | 'name';

interface ExplorerFolderBucket {
  id: string;
  name: string;
  parentPath: string;
  source: 'phone' | 'pc';
  photos: PhotoItem[];
  videos: VideoSceneItem[];
  docs: LocalDocumentFile[];
  totalCount: number;
  latestMs: number;
}

const isPcSourcePath = (rawPath?: string, id?: string, deviceSource?: string): boolean => {
  const p = String(rawPath || '').trim();
  const ds = String(deviceSource || '').trim();
  if (id && id.startsWith('shadow-remote-')) return true;
  if (/^[a-zA-Z]:[\\/]/.test(p)) return true;
  if (ds && (ds.includes('PC') || ds.includes('드라이브') || ds.includes('G:'))) return true;
  return false;
};

const extractFolderMeta = (
  rawPath?: string,
  fallbackName = '내 폰 갤러리',
  isPc = false
): { key: string; name: string; parentPath: string } => {
  const clean = String(rawPath || '').trim().replace(/\//g, '\\');
  if (clean && clean.includes('\\')) {
    const parts = clean.split('\\').filter(Boolean);
    if (parts.length >= 2) {
      const folderParts = parts.slice(0, -1);
      const folderName = folderParts[folderParts.length - 1] || fallbackName;
      const parentPath =
        folderParts.length >= 2 ? folderParts.slice(0, -1).join(' \\ ') : folderParts[0];
      return {
        key: folderParts.join('\\').toLowerCase(),
        name: folderName,
        parentPath,
      };
    }
  }
  const safeName = fallbackName.trim() || (isPc ? '내 PC 폴더' : '내 폰 갤러리');
  return {
    key: `${isPc ? 'pc' : 'phone'}::${safeName.toLowerCase()}`,
    name: safeName,
    parentPath: isPc ? '내 PC' : '내 스마트폰',
  };
};

const parseDateMs = (dateStr?: string, fallbackMs = 0): number => {
  if (fallbackMs > 0) return fallbackMs;
  const s = String(dateStr || '').trim();
  if (!s) return 0;
  const norm = s.replace(/\./g, '-').replace(/\s+/g, 'T');
  const t = Date.parse(norm);
  return Number.isFinite(t) ? t : 0;
};

const resolveExtColorClasses = (extRaw?: string): string => {
  const ext = String(extRaw || '').replace('.', '').toUpperCase();
  if (ext === 'PDF') return 'bg-rose-50 text-rose-700 border-rose-200';
  if (['XLS', 'XLSX', 'CSV', 'GSHEET'].includes(ext)) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (['DOC', 'DOCX', 'GDOC', 'TXT', 'MD'].includes(ext)) return 'bg-blue-50 text-blue-700 border-blue-200';
  if (['HWP', 'HWPX'].includes(ext)) return 'bg-sky-50 text-sky-700 border-sky-200';
  if (['PPT', 'PPTX', 'GSLIDES'].includes(ext)) return 'bg-orange-50 text-orange-700 border-orange-200';
  if (['ZIP', '7Z', 'RAR', 'TAR', 'GZ', 'TGZ'].includes(ext)) return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-slate-100 text-slate-700 border-slate-200';
};

interface MobileExplorerSearchPaneProps {
  onImportDocsClick: () => void;
  importingMobileDocs: boolean;
  externalQuery?: string | null;
  onExternalQueryConsumed?: () => void;
}

export const MobileExplorerSearchPane: React.FC<MobileExplorerSearchPaneProps> = ({
  onImportDocsClick,
  importingMobileDocs,
  externalQuery,
  onExternalQueryConsumed,
}) => {
  usePhotoAutoRotationVersion();
  const {
    photos,
    localDocuments,
    videoSceneItems,
    hasExecutedUserSearch,
    searchResults,
    matchedLocalDocs,
    matchedVaultPhotos,
    matchedVideoScenes,
    groupBurstsInSearch,
    setGroupBurstsInSearch,
    toggleBookmark,
    runTextQuery,
    setSelectedPhoto,
    setSelectedVideoModal,
    setSelectedDocModal,
    mobileGalleryScanning,
    mobileGalleryPermissionDenied,
    mobileGalleryLimitedAccess,
    syncMobileNativeGalleryAuto,
  } = useSaySeeStore();

  const [category, setCategory] = useState<ExplorerCategory>('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('latest');
  // 탐색기 직접 진입 시 스토어 내부 라벨이 박히지 않도록 빈 검색창으로 시작하되, 비서 채팅창에서 점프한 검색어는 즉시 수용
  const [inputText, setInputText] = useState<string>('');
  const [isInputFocused, setIsInputFocused] = useState<boolean>(false);
  const [rollingIdx, setRollingIdx] = useState<number>(() =>
    getAndAdvanceSessionPlaceholderStartIndex(SEARCH_STAGE_MOBILE_ROLLING_PLACEHOLDERS_10.length)
  );
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const [selectedFolderKey, setSelectedFolderKey] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<string>('');
  const toastTimerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const resultsAnchorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isInputFocused || inputText.trim().length > 0) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setRollingIdx((prev) => (prev + 1) % SEARCH_STAGE_MOBILE_ROLLING_PLACEHOLDERS_10.length);
    }, PLACEHOLDER_ROLLING_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isInputFocused, inputText]);

  const showToast = (msg: string) => {
    setActionToast(msg);
    useSaySeeStore.setState({ lastQuarantineToast: msg });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setActionToast(''), 3200);
  };

  const executeSearch = (rawTerm: string, scrollToResults = false) => {
    const clean = String(rawTerm || '').trim();
    setInputText(clean);
    setSelectedFolderKey(null);
    if (!clean) {
      useSaySeeStore.setState({
        activeQuery: '',
        hasExecutedUserSearch: false,
      });
      return;
    }
    setRecentSearches(pushRecentSearch(clean));
    void runTextQuery(clean).then(() => {
      if (scrollToResults) {
        window.setTimeout(() => {
          resultsAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      }
    });
  };

  // [귀신비서 채팅창 -> 2. 귀신검색 링크 클릭 시 검색어 자동 주입 & 결과 즉시 오픈]
  useEffect(() => {
    let incoming = String(externalQuery || '').trim();
    if (!incoming && typeof window !== 'undefined') {
      try {
        incoming = String(sessionStorage.getItem('ghosti_pending_mobile_explorer_query') || '').trim();
        if (incoming) sessionStorage.removeItem('ghosti_pending_mobile_explorer_query');
      } catch {
        /* ignore */
      }
    } else if (incoming && typeof window !== 'undefined') {
      try {
        sessionStorage.removeItem('ghosti_pending_mobile_explorer_query');
      } catch {
        /* ignore */
      }
    }
    if (!incoming) return;
    setCategory('all');
    executeSearch(incoming, true);
    onExternalQueryConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalQuery]);

  const openOriginalDoc = async (doc: LocalDocumentFile) => {
    if (doc.id && doc.id.startsWith('mobile_doc_')) {
      try {
        const bin = await loadMobileImportedDocBinaryBase64(doc.id);
        if (bin?.blob) {
          const objUrl = URL.createObjectURL(bin.blob);
          const opened = window.open(objUrl, '_blank', 'noopener,noreferrer');
          if (!opened) {
            const a = document.createElement('a');
            a.href = objUrl;
            a.download = bin.fileName || doc.fileName || doc.title || 'document';
            document.body.appendChild(a);
            a.click();
            a.remove();
          }
          showToast(`[${doc.title || doc.fileName}] 원본 파일을 열었습니다.`);
          window.setTimeout(() => URL.revokeObjectURL(objUrl), 60000);
          return;
        }
      } catch {
        /* fallback to modal */
      }
    }
    setSelectedDocModal(doc);
  };

  const activeCleanQuery = inputText.trim();
  const isUserSearching = Boolean(activeCleanQuery) && hasExecutedUserSearch;
  const qLower = activeCleanQuery.toLowerCase();

  const visibleGalleryPhotos = useMemo(
    () => photos.filter((p) => !p.quarantined),
    [photos]
  );

  // 현재 검색어 기준 후보 풀 계산
  const basePhotos = useMemo<PhotoItem[]>(() => {
    const list = isUserSearching
      ? searchResults.map((r) => r.photo).filter((p) => !p.quarantined)
      : visibleGalleryPhotos;
    return list.filter((p) => {
      const isPc = isPcSourcePath(p.fullPath, p.id);
      if (sourceFilter === 'pc' && !isPc) return false;
      if (sourceFilter === 'phone' && isPc) return false;
      return true;
    });
  }, [isUserSearching, searchResults, visibleGalleryPhotos, sourceFilter]);

  // 카메라로 찍어둔 서류·영수증 사진(Vault Photos) — [문서] 탭 통합 노출
  const vaultDocPhotos = useMemo<PhotoItem[]>(() => {
    const rawVault = isUserSearching
      ? matchedVaultPhotos.map((m) => m.photo)
      : visibleGalleryPhotos.filter((p) => p.isVaultDocument);
    return rawVault.filter((p) => {
      const isPc = isPcSourcePath(p.fullPath, p.id);
      if (sourceFilter === 'pc' && !isPc) return false;
      if (sourceFilter === 'phone' && isPc) return false;
      return true;
    });
  }, [isUserSearching, matchedVaultPhotos, visibleGalleryPhotos, sourceFilter]);

  const baseVideos = useMemo<VideoSceneItem[]>(() => {
    const list = isUserSearching ? matchedVideoScenes : videoSceneItems;
    return list.filter((v) => {
      const isPc = isPcSourcePath(v.fullPath, v.id);
      if (sourceFilter === 'pc' && !isPc) return false;
      if (sourceFilter === 'phone' && isPc) return false;
      return true;
    });
  }, [isUserSearching, matchedVideoScenes, videoSceneItems, sourceFilter]);

  const baseDocs = useMemo<LocalDocumentFile[]>(() => {
    const list = isUserSearching ? matchedLocalDocs : localDocuments;
    return list.filter((d) => {
      const isPc = isPcSourcePath(d.path, d.id, d.deviceSource);
      if (sourceFilter === 'pc' && !isPc) return false;
      if (sourceFilter === 'phone' && isPc) return false;
      return true;
    });
  }, [isUserSearching, matchedLocalDocs, localDocuments, sourceFilter]);

  // 정렬 적용
  const sortedPhotos = useMemo(() => {
    const arr = [...basePhotos];
    if (sortMode === 'name') {
      arr.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko'));
    } else if (!isUserSearching) {
      arr.sort((a, b) => parseDateMs(b.date, b.mtimeMs) - parseDateMs(a.date, a.mtimeMs));
    }
    return arr;
  }, [basePhotos, sortMode, isUserSearching]);

  // 연사 묶기 반영 사진 그룹
  const photoGroups = useMemo(() => {
    if (!groupBurstsInSearch) {
      return sortedPhotos.map((photo) => ({
        representative: photo,
        burstPhotos: [photo],
        burstCount: 1,
      }));
    }
    const syntheticResults = sortedPhotos.map((photo) => ({
      photo,
      score: 1,
      matchPercentage: 100,
      matchedBy: 'text-direct' as const,
    }));
    return groupBurstSearchResults(syntheticResults, visibleGalleryPhotos).map((g) => ({
      representative: g.representative.photo,
      burstPhotos: g.burstPhotos,
      burstCount: g.burstCount,
    }));
  }, [sortedPhotos, groupBurstsInSearch, visibleGalleryPhotos]);

  const sortedVideos = useMemo(() => {
    const arr = [...baseVideos];
    if (sortMode === 'name') {
      arr.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'ko'));
    } else if (!isUserSearching) {
      arr.sort((a, b) => parseDateMs(b.date) - parseDateMs(a.date));
    }
    return arr;
  }, [baseVideos, sortMode, isUserSearching]);

  const sortedDocs = useMemo(() => {
    const arr = [...baseDocs];
    if (sortMode === 'name') {
      arr.sort((a, b) => (a.title || a.fileName).localeCompare(b.title || b.fileName, 'ko'));
    } else if (!isUserSearching) {
      arr.sort((a, b) => parseDateMs(b.date) - parseDateMs(a.date));
    }
    return arr;
  }, [baseDocs, sortMode, isUserSearching]);

  // 폴더 트리 버킷
  const folderBuckets = useMemo<ExplorerFolderBucket[]>(() => {
    const map = new Map<string, ExplorerFolderBucket>();
    const ensureBucket = (
      meta: { key: string; name: string; parentPath: string },
      source: 'phone' | 'pc'
    ) => {
      let b = map.get(meta.key);
      if (!b) {
        b = {
          id: meta.key,
          name: meta.name,
          parentPath: meta.parentPath,
          source,
          photos: [],
          videos: [],
          docs: [],
          totalCount: 0,
          latestMs: 0,
        };
        map.set(meta.key, b);
      }
      return b;
    };

    for (const p of visibleGalleryPhotos) {
      const isPc = isPcSourcePath(p.fullPath, p.id);
      if (sourceFilter === 'pc' && !isPc) continue;
      if (sourceFilter === 'phone' && isPc) continue;
      const fallback = p.vaultCategoryLabel || (isPc ? '내 PC 사진' : '내 폰 사진');
      const meta = extractFolderMeta(p.fullPath, fallback, isPc);
      const b = ensureBucket(meta, isPc ? 'pc' : 'phone');
      b.photos.push(p);
      b.totalCount += 1;
      b.latestMs = Math.max(b.latestMs, parseDateMs(p.date, p.mtimeMs));
    }

    for (const v of videoSceneItems) {
      const isPc = isPcSourcePath(v.fullPath, v.id);
      if (sourceFilter === 'pc' && !isPc) continue;
      if (sourceFilter === 'phone' && isPc) continue;
      const meta = extractFolderMeta(v.fullPath, isPc ? '내 PC 동영상' : '내 폰 동영상', isPc);
      const b = ensureBucket(meta, isPc ? 'pc' : 'phone');
      b.videos.push(v);
      b.totalCount += 1;
      b.latestMs = Math.max(b.latestMs, parseDateMs(v.date));
    }

    for (const d of localDocuments) {
      const isPc = isPcSourcePath(d.path, d.id, d.deviceSource);
      if (sourceFilter === 'pc' && !isPc) continue;
      if (sourceFilter === 'phone' && isPc) continue;
      const fallback = d.deviceSource || d.categoryBadge || (isPc ? '내 PC 문서' : '내 폰 문서');
      const meta = extractFolderMeta(d.path, fallback, isPc);
      const b = ensureBucket(meta, isPc ? 'pc' : 'phone');
      b.docs.push(d);
      b.totalCount += 1;
      b.latestMs = Math.max(b.latestMs, parseDateMs(d.date));
    }

    let list = Array.from(map.values());
    if (qLower) {
      list = list.filter(
        (f) =>
          f.name.toLowerCase().includes(qLower) ||
          f.parentPath.toLowerCase().includes(qLower)
      );
    }
    if (sortMode === 'name') {
      list.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    } else {
      list.sort((a, b) => b.totalCount - a.totalCount || b.latestMs - a.latestMs);
    }
    return list;
  }, [visibleGalleryPhotos, videoSceneItems, localDocuments, sourceFilter, qLower, sortMode]);

  const activeFolder = useMemo(
    () => (selectedFolderKey ? folderBuckets.find((f) => f.id === selectedFolderKey) || null : null),
    [selectedFolderKey, folderBuckets]
  );

  const totalDocAndVaultCount = sortedDocs.length + vaultDocPhotos.length;
  const totalAllCount = sortedPhotos.length + sortedVideos.length + sortedDocs.length;

  const renderPermissionNotice = () => {
    if (!isCapacitorNativeMobileRuntime() || mobileGalleryScanning) return null;
    if (!mobileGalleryPermissionDenied && !mobileGalleryLimitedAccess) return null;
    return (
      <div className="p-3.5 rounded-2xl bg-teal-50/80 border border-teal-200 flex flex-col gap-2">
        <p className="text-[12.5px] font-semibold text-slate-800 leading-relaxed m-0">
          {mobileGalleryPermissionDenied
            ? '📱 스마트폰 사진·동영상 접근 권한이 꺼져 있어요. 권한을 허용하면 갤러리 속 글자·인물까지 1초 만에 찾아드립니다.'
            : '📱 현재 일부 선택한 사진만 연결된 상태입니다. 더 많은 사진·동영상을 추가하거나 모두 허용할 수 있어요.'}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {mobileGalleryLimitedAccess && (
            <button
              type="button"
              onClick={() =>
                void syncMobileNativeGalleryAuto({
                  promptPermission: true,
                  forceExpandSelected: true,
                })
              }
              className="px-3 py-1.5 rounded-xl bg-teal-600 text-white text-[12px] font-bold cursor-pointer shadow-2xs"
            >
              ➕ 사진·동영상 추가 선택
            </button>
          )}
          <button
            type="button"
            onClick={() => void openNativeAppPermissionSettings()}
            className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-800 text-[12px] font-bold cursor-pointer"
          >
            ⚙️ 설정에서 모두 허용
          </button>
        </div>
      </div>
    );
  };

  const renderDocRow = (doc: LocalDocumentFile) => {
    const isPc = isPcSourcePath(doc.path, doc.id, doc.deviceSource);
    const extBadge = resolveDocExtBadge(doc);
    const extCls = resolveExtColorClasses(doc.ext || extBadge);
    const snippet = buildDocPreviewSnippet(
      maskSensitiveDocText(doc.extractedText || ''),
      isUserSearching ? activeCleanQuery : '',
      145,
      doc.matchedQueryTokens
    );
    return (
      <article
        key={doc.id}
        onClick={() => setSelectedDocModal(doc)}
        className="p-3.5 rounded-2xl bg-white border border-slate-200/95 hover:border-teal-400 shadow-[0_1px_3px_rgba(15,23,42,0.03)] transition-all flex flex-col gap-2 cursor-pointer active:scale-[0.99]"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-extrabold shrink-0 ${extCls}`}>
              {extBadge}
            </span>
            <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold shrink-0">
              {isPc ? '💻 PC' : '📱 폰'}
            </span>
            <h4 className="text-[13.5px] font-extrabold text-slate-900 truncate m-0">
              {renderHighlightedDocText(
                doc.title || doc.fileName,
                isUserSearching ? activeCleanQuery : '',
                doc.matchedQueryTokens
              )}
            </h4>
          </div>
          <span className="text-[10.5px] font-medium text-slate-400 shrink-0">{doc.date}</span>
        </div>
        {snippet && (
          <p className="text-[12px] text-slate-600 line-clamp-2 leading-relaxed m-0">
            {renderDocTextWithInlineCredentialCopy(
              snippet,
              isUserSearching ? activeCleanQuery : '',
              doc.matchedQueryTokens
            )}
          </p>
        )}
        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
          <span className="text-[10.5px] text-slate-400 truncate">
            {doc.deviceSource || doc.categoryBadge}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={async (e) => {
                e.stopPropagation();
                const res = await shareMobileFileToKakaoOneTap({
                  fileName: doc.fileName || doc.title,
                  docId: doc.id,
                  mediaId: doc.id.startsWith('photo_doc_') ? doc.id.slice('photo_doc_'.length) : undefined,
                  extractedText: doc.extractedText,
                  deviceSourceLabel: doc.deviceSource || doc.categoryBadge,
                });
                if (res.ok) {
                  showToast(`[${res.fileName}] 공유(카카오톡) 화면을 열었습니다.`);
                } else if (res.mode !== 'canceled') {
                  try {
                    await navigator.clipboard?.writeText(doc.extractedText || doc.title || doc.fileName);
                  } catch {
                    /* ignore */
                  }
                  showToast(
                    '현재 환경에서는 바로 카톡 열기가 제한돼 문서 내용을 복사했습니다. 카톡 방에 붙여넣기해 주세요.'
                  );
                }
              }}
              className="px-2.5 py-1 rounded-lg bg-[#FEE500] hover:bg-[#FDD800] text-[#191919] text-[11px] font-extrabold cursor-pointer"
            >
              💬 카톡
            </button>
            <button
              type="button"
              onClick={async (e) => {
                e.stopPropagation();
                const bodyTxt = String(doc.extractedText || '').trim();
                const textToCopy = bodyTxt || doc.title || doc.fileName;
                try {
                  await navigator.clipboard?.writeText(textToCopy);
                } catch {
                  /* ignore */
                }
                const isOnlyFallbackTitle =
                  !bodyTxt ||
                  bodyTxt.startsWith('내 폰에서 불러온 문서:') ||
                  bodyTxt === doc.title ||
                  bodyTxt === doc.fileName;
                showToast(
                  isOnlyFallbackTitle
                    ? `[${doc.title || doc.fileName}] 이미지·특수폰트 PDF라 파일명만 복사되었습니다. [원본 열기]로 확인해 주세요.`
                    : `[${doc.title || doc.fileName}] 본문 글자를 복사했습니다.`
                );
              }}
              className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-semibold cursor-pointer"
            >
              본문 복사
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void openOriginalDoc(doc);
              }}
              className="px-2.5 py-1 rounded-lg bg-teal-600 text-white text-[11px] font-bold cursor-pointer"
            >
              📄 원본 열기
            </button>
          </div>
        </div>
      </article>
    );
  };

  const renderVideoRow = (vid: VideoSceneItem) => {
    const isPc = isPcSourcePath(vid.fullPath, vid.id);
    const thumbSrc = resolveVideoCardThumbUrl(vid) || vid.thumbUrl;
    const isWholeClip = (vid.matchedSeekSec ?? 0) <= 0;
    const cleanTs = cleanVideoTimestampLabel(vid.matchedTimestamp);
    const ocrPreview =
      isUserSearching && vid.matchedFrameCaption
        ? vid.matchedFrameCaption
        : Array.isArray(vid.ocrLines) && vid.ocrLines.length > 0
        ? formatVideoCardOcrSummary(vid.ocrLines)
        : '';

    return (
      <article
        key={vid.id}
        onClick={() => setSelectedVideoModal(vid, vid.matchedSeekSec)}
        className="p-3 rounded-2xl bg-white border border-slate-200/95 hover:border-teal-400 shadow-[0_1px_3px_rgba(15,23,42,0.03)] transition-all flex items-center gap-3 cursor-pointer active:scale-[0.99]"
      >
        <div
          data-keep-dark="true"
          className="relative w-28 h-[70px] rounded-xl overflow-hidden bg-zinc-900 shrink-0 flex items-center justify-center"
        >
          {thumbSrc ? (
            <img
              src={thumbSrc}
              alt={vid.title}
              loading="lazy"
              onError={(e) => {
                (e.currentTarget as HTMLElement).style.display = 'none';
              }}
              className="w-full h-full object-cover"
            />
          ) : (
            <span className="text-zinc-400 text-lg">🎬</span>
          )}
          <div className="absolute inset-0 bg-black/15 flex items-center justify-center">
            <span className="w-7 h-7 rounded-full bg-black/70 border border-white/25 text-white text-[11px] flex items-center justify-center">
              ▶
            </span>
          </div>
          {isUserSearching && !isWholeClip && cleanTs && (
            <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-teal-600/95 text-white text-[9.5px] font-bold">
              {cleanTs} 구간
            </span>
          )}
          <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/80 text-white text-[9.5px] font-semibold tabular-nums">
            {vid.durationText}
          </span>
        </div>
        <div className="min-w-0 flex-1 flex flex-col gap-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="px-1.5 py-0.5 rounded-md bg-violet-50 text-violet-700 text-[10px] font-bold shrink-0">
              {isPc ? '💻 PC' : '📱 폰'}
            </span>
            {vid.hasScreenOcrText && (
              <span className="px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-800 text-[10px] font-bold shrink-0">
                ✨ 화면글자
              </span>
            )}
          </div>
          <h4 className="text-[13.5px] font-extrabold text-slate-900 truncate m-0">
            {renderHighlightedDocText(
              vid.title || vid.videoFileName,
              isUserSearching ? activeCleanQuery : ''
            )}
          </h4>
          {ocrPreview ? (
            <p className="text-[11.5px] text-slate-600 line-clamp-1 m-0">
              {renderHighlightedDocText(ocrPreview, isUserSearching ? activeCleanQuery : '')}
            </p>
          ) : (
            <span className="text-[11px] text-slate-500 truncate">
              {vid.locationKo || vid.date}
            </span>
          )}
        </div>
      </article>
    );
  };

  const renderPhotoCards = (
    groups: Array<{ representative: PhotoItem; burstPhotos: PhotoItem[]; burstCount: number }>,
    twoCols = false
  ) => (
    <div className={twoCols ? 'grid grid-cols-2 gap-2.5' : 'grid grid-cols-3 gap-1.5'}>
      {groups.map((group) => {
        const p = group.representative;
        const isBurst = group.burstCount >= 2;
        const isPc = isPcSourcePath(p.fullPath, p.id);
        const personNames = (p as PhotoItem & { face_person_names?: string[] }).face_person_names;
        const personBadge = Array.isArray(personNames) && personNames.length > 0 ? personNames[0] : '';

        return (
          <div
            key={p.id}
            onClick={() => setSelectedPhoto(p, isBurst ? group.burstPhotos : null)}
            className="group relative aspect-[4/5] rounded-xl overflow-hidden bg-slate-100 border border-slate-200 cursor-pointer active:scale-[0.98] transition-transform"
          >
            <img
              src={p.thumbUrl}
              alt={p.name}
              loading="lazy"
              style={getPhotoAutoRotationStyle(p, 'cover')}
              crossOrigin={p.thumbUrl?.startsWith('http://127.0.0.1') ? 'anonymous' : undefined}
              className="w-full h-full object-cover"
            />
            <div className="absolute top-1.5 left-1.5 flex items-center gap-1">
              <span className="px-1.5 py-0.5 rounded-md bg-black/65 text-white text-[9.5px] font-bold backdrop-blur-xs">
                {isPc ? 'PC' : '폰'}
              </span>
              {isBurst && (
                <span className="px-1.5 py-0.5 rounded-md bg-teal-600/90 text-white text-[9.5px] font-bold">
                  {group.burstCount}장 연사
                </span>
              )}
            </div>
            <button
              type="button"
              aria-label="즐겨찾기"
              onClick={(e) => {
                e.stopPropagation();
                toggleBookmark(p.id);
              }}
              className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/50 text-white text-[12px] flex items-center justify-center cursor-pointer"
            >
              {p.bookmarked ? '★' : '☆'}
            </button>
            <div className="absolute inset-x-0 bottom-0 px-2 py-1.5 bg-gradient-to-t from-black/80 via-black/35 to-transparent flex items-center justify-between gap-1">
              <span className="text-white text-[10px] font-medium truncate">
                {personBadge ? `👤 ${personBadge}` : (p.date || '').split(' ')[0]}
              </span>
              {p.isVaultDocument && (
                <span className="px-1 py-0.5 rounded bg-amber-400/90 text-slate-950 text-[8.5px] font-extrabold shrink-0">
                  서류
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  const currentPlaceholder =
    SEARCH_STAGE_MOBILE_ROLLING_PLACEHOLDERS_10[
      rollingIdx % SEARCH_STAGE_MOBILE_ROLLING_PLACEHOLDERS_10.length
    ] || '사진·동영상·문서 본문·인물 이름으로 바로 검색';

  return (
    <section id="ghosti-mobile-explorer" className="flex flex-col gap-3 w-full">
      {/* 1. 프리미엄 통합 검색 & 필터 카드 */}
      <div className="p-3.5 rounded-2xl bg-white border border-slate-200/95 shadow-xs flex flex-col gap-2.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            executeSearch(inputText);
          }}
          className="flex items-center gap-1.5"
        >
          <div className="relative flex-1 min-w-0">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-teal-600 pointer-events-none text-[14px]">
              🔍
            </span>
            <input
              ref={inputRef}
              type="text"
              value={inputText}
              onFocus={() => setIsInputFocused(true)}
              onBlur={() => setIsInputFocused(false)}
              onChange={(e) => {
                const v = e.target.value;
                setInputText(v);
                if (!v.trim() && hasExecutedUserSearch) {
                  useSaySeeStore.setState({
                    activeQuery: '',
                    hasExecutedUserSearch: false,
                  });
                }
              }}
              placeholder={currentPlaceholder}
              className="w-full pl-9 pr-8 py-2.5 rounded-xl bg-slate-50 border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15 focus:bg-white text-[13.5px] font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 outline-none transition-all"
            />
            {inputText && (
              <button
                type="button"
                aria-label="검색어 지우기"
                onClick={() => executeSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-slate-200/85 text-slate-600 text-[12px] font-bold flex items-center justify-center cursor-pointer"
              >
                ×
              </button>
            )}
          </div>
          <button
            type="submit"
            className="px-4 py-2.5 rounded-xl bg-gradient-to-br from-teal-500 to-teal-600 hover:from-teal-600 hover:to-teal-700 text-white text-[13px] font-extrabold shrink-0 shadow-2xs cursor-pointer active:scale-[0.98]"
          >
            검색
          </button>
        </form>

        {/* 최근 검색어 5개 슬림 알약 바 (개별 삭제 × & 전체 지우기 포함) */}
        {!inputText.trim() && recentSearches.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
            <span className="text-[11px] font-bold text-slate-400 shrink-0">🕒 최근</span>
            {recentSearches.map((term) => (
              <div
                key={term}
                className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-full bg-slate-100 border border-slate-200/80 text-slate-700 text-[11.5px] font-semibold shrink-0"
              >
                <button
                  type="button"
                  onClick={() => executeSearch(term)}
                  className="cursor-pointer"
                >
                  {term}
                </button>
                <button
                  type="button"
                  aria-label={`${term} 삭제`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setRecentSearches(removeRecentSearch(term));
                  }}
                  className="w-4 h-4 rounded-full text-slate-400 hover:text-slate-700 text-[10px] flex items-center justify-center cursor-pointer"
                >
                  ×
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setRecentSearches(clearAllRecentSearches())}
              className="ml-auto text-[11px] font-semibold text-slate-400 hover:text-slate-700 shrink-0 px-1 cursor-pointer"
            >
              지우기
            </button>
          </div>
        )}

        {/* 2. 5대 카테고리 필 탭 */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: '전체', count: totalAllCount },
              { id: 'photo', label: '🖼️ 사진', count: sortedPhotos.length },
              { id: 'video', label: '🎬 동영상', count: sortedVideos.length },
              { id: 'doc', label: '📄 문서', count: totalDocAndVaultCount },
              { id: 'folder', label: '📁 폴더', count: folderBuckets.length },
            ] as Array<{ id: ExplorerCategory; label: string; count: number }>
          ).map((t) => {
            const active = category === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setCategory(t.id);
                  setSelectedFolderKey(null);
                }}
                className={`px-3 py-1.5 rounded-xl text-[12px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                  active
                    ? 'bg-teal-600 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {t.label}{' '}
                <span className={active ? 'text-teal-100' : 'text-slate-400'}>
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* 3. 기기 출처 필터 + 정렬 + 연사 묶기 + 문서 추가 */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'all', label: '전체 기기' },
                { id: 'phone', label: '📱 내 폰' },
                { id: 'pc', label: '💻 내 PC' },
              ] as Array<{ id: SourceFilter; label: string }>
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSourceFilter(s.id);
                  setSelectedFolderKey(null);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                  sourceFilter === s.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-50 text-slate-600 border border-slate-200'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {category === 'photo' && (
              <button
                type="button"
                onClick={() => setGroupBurstsInSearch(!groupBurstsInSearch)}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                  groupBurstsInSearch
                    ? 'bg-teal-50 border-teal-200 text-teal-800'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                {groupBurstsInSearch ? '연사묶기 ON' : '연사펼침'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setSortMode((prev) => (prev === 'latest' ? 'name' : 'latest'))}
              className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
            >
              {sortMode === 'latest' ? '↓ 최신순' : '↓ 이름순'}
            </button>
            <button
              type="button"
              disabled={importingMobileDocs}
              onClick={onImportDocsClick}
              className="px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-extrabold cursor-pointer disabled:opacity-60"
            >
              {importingMobileDocs ? '불러오는 중...' : '📂 문서 추가'}
            </button>
          </div>
        </div>
      </div>

      {/* 권한 미허용/일부 허용 원클릭 액션 배너 */}
      {renderPermissionNotice()}

      <div ref={resultsAnchorRef} className="scroll-mt-28" />

      {/* 4. 탐색기 본문 */}
      {activeFolder ? (
        <div className="flex flex-col gap-3">
          <div className="px-3.5 py-2.5 rounded-2xl bg-amber-50/90 border border-amber-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setSelectedFolderKey(null)}
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 text-[11.5px] font-extrabold shrink-0 cursor-pointer"
              >
                ← 폴더 목록
              </button>
              <div className="min-w-0">
                <p className="text-[13.5px] font-extrabold text-slate-900 truncate m-0">
                  📁 {activeFolder.name}
                </p>
                <p className="text-[11px] text-slate-500 truncate m-0">
                  {activeFolder.parentPath} · 총 {activeFolder.totalCount}개
                </p>
              </div>
            </div>
          </div>

          {activeFolder.photos.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="text-[13px] font-extrabold text-slate-800 m-0 px-0.5">
                🖼️ 사진 ({activeFolder.photos.length})
              </h3>
              {renderPhotoCards(
                activeFolder.photos.slice(0, 60).map((p) => ({
                  representative: p,
                  burstPhotos: [p],
                  burstCount: 1,
                }))
              )}
            </div>
          )}

          {activeFolder.videos.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="text-[13px] font-extrabold text-slate-800 m-0 px-0.5">
                🎬 동영상 ({activeFolder.videos.length})
              </h3>
              <div className="flex flex-col gap-2">{activeFolder.videos.map(renderVideoRow)}</div>
            </div>
          )}

          {activeFolder.docs.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="text-[13px] font-extrabold text-slate-800 m-0 px-0.5">
                📄 문서 ({activeFolder.docs.length})
              </h3>
              <div className="flex flex-col gap-2">{activeFolder.docs.map(renderDocRow)}</div>
            </div>
          )}
        </div>
      ) : category === 'folder' ? (
        folderBuckets.length === 0 ? (
          <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-[13px] text-slate-500">
            {activeCleanQuery
              ? `“${activeCleanQuery}”와 일치하는 폴더가 없습니다.`
              : '표시할 폴더가 없습니다.'}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {folderBuckets.map((folder) => (
              <button
                key={folder.id}
                type="button"
                onClick={() => setSelectedFolderKey(folder.id)}
                className="w-full p-3 rounded-2xl bg-white border border-slate-200 hover:border-teal-400 flex items-center justify-between gap-3 text-left cursor-pointer active:scale-[0.99] transition-all"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-[20px] shrink-0">
                    📁
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[13.5px] font-extrabold text-slate-900 truncate">
                        {renderHighlightedDocText(
                          folder.name,
                          isUserSearching ? activeCleanQuery : ''
                        )}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold shrink-0">
                        {folder.source === 'pc' ? '💻 PC' : '📱 폰'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate m-0 mt-0.5">
                      {folder.parentPath}
                    </p>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 text-[11.5px] font-extrabold shrink-0">
                  {folder.totalCount}개 ›
                </span>
              </button>
            ))}
          </div>
        )
      ) : category === 'photo' ? (
        photoGroups.length === 0 ? (
          <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-[13px] text-slate-500">
            {mobileGalleryScanning
              ? '사진을 불러오는 중입니다...'
              : activeCleanQuery
              ? `“${activeCleanQuery}”와 일치하는 사진이 없습니다.`
              : '표시할 사진이 없습니다.'}
          </div>
        ) : (
          renderPhotoCards(photoGroups.slice(0, 120), true)
        )
      ) : category === 'video' ? (
        sortedVideos.length === 0 ? (
          <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-[13px] text-slate-500">
            {activeCleanQuery
              ? `“${activeCleanQuery}”와 일치하는 동영상이 없습니다.`
              : '표시할 동영상이 없습니다.'}
          </div>
        ) : (
          <div className="flex flex-col gap-2">{sortedVideos.map(renderVideoRow)}</div>
        )
      ) : category === 'doc' ? (
        totalDocAndVaultCount === 0 ? (
          <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col items-center gap-2.5 text-center">
            <p className="text-[13px] text-slate-600 leading-relaxed m-0">
              {activeCleanQuery
                ? `“${activeCleanQuery}”와 일치하는 문서가 없습니다.`
                : isIosMobileBrowserOrApp()
                ? "아이폰 보안 정책상 '파일' 앱 속 문서는 처음 1회 선택해 주시면 PDF·한글·워드·엑셀 본문까지 1초 검색됩니다."
                : '내 폰 문서를 불러오면 PDF·한글·엑셀·워드 본문까지 바로 검색할 수 있어요.'}
            </p>
            <button
              type="button"
              onClick={onImportDocsClick}
              className="px-4 py-2 rounded-xl bg-teal-600 text-white text-[12.5px] font-extrabold cursor-pointer"
            >
              {isIosMobileBrowserOrApp() ? '📂 아이폰 파일 앱에서 문서 불러오기' : '📂 내 폰 문서 불러오기'}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {isUserSearching &&
              sortedDocs.length > 0 &&
              sortedDocs.every((d) => d.matchType === 'SIMILAR') && (
                <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[12px] font-semibold">
                  {sortedDocs[0].similarityNoticeKo || '정확히 일치하는 문서가 없어 유사한 문서를 표시합니다.'}
                </div>
              )}
            {sortedDocs.length > 0 && (
              <div className="flex flex-col gap-2">{sortedDocs.map(renderDocRow)}</div>
            )}
            {vaultDocPhotos.length > 0 && (
              <div className="flex flex-col gap-2">
                <h3 className="text-[12.5px] font-extrabold text-slate-700 m-0 px-0.5">
                  📸 사진 속 서류 · 영수증 ({vaultDocPhotos.length})
                </h3>
                {renderPhotoCards(
                  vaultDocPhotos.slice(0, 40).map((p) => ({
                    representative: p,
                    burstPhotos: [p],
                    burstCount: 1,
                  })),
                  true
                )}
              </div>
            )}
          </div>
        )
      ) : (
        /* [전체] 통합 탐색기 홈 */
        <div className="flex flex-col gap-4">
          {!isUserSearching && folderBuckets.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-0.5">
                <h3 className="text-[13.5px] font-extrabold text-slate-900 m-0">
                  📁 폴더 ({folderBuckets.length})
                </h3>
                {folderBuckets.length > 4 && (
                  <button
                    type="button"
                    onClick={() => setCategory('folder')}
                    className="text-[11.5px] font-extrabold text-teal-700 cursor-pointer"
                  >
                    전체 보기 ›
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {folderBuckets.slice(0, 4).map((folder) => (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => setSelectedFolderKey(folder.id)}
                    className="p-2.5 rounded-2xl bg-white border border-slate-200 hover:border-teal-400 flex items-center gap-2.5 text-left cursor-pointer active:scale-[0.99]"
                  >
                    <span className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-[17px] shrink-0">
                      📁
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-extrabold text-slate-900 truncate m-0">
                        {folder.name}
                      </p>
                      <p className="text-[10.5px] text-slate-500 truncate m-0">
                        {folder.source === 'pc' ? '💻 PC' : '📱 폰'} · {folder.totalCount}개
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {sortedDocs.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-0.5">
                <h3 className="text-[13.5px] font-extrabold text-slate-900 m-0">
                  📄 문서 ({sortedDocs.length})
                </h3>
                {sortedDocs.length > 4 && (
                  <button
                    type="button"
                    onClick={() => setCategory('doc')}
                    className="text-[11.5px] font-extrabold text-teal-700 cursor-pointer"
                  >
                    전체 보기 ›
                  </button>
                )}
              </div>
              <div className="flex flex-col gap-2">
                {sortedDocs.slice(0, isUserSearching ? 8 : 4).map(renderDocRow)}
              </div>
            </div>
          )}

          {photoGroups.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-0.5">
                <h3 className="text-[13.5px] font-extrabold text-slate-900 m-0">
                  🖼️ 사진 ({sortedPhotos.length})
                </h3>
                {sortedPhotos.length > 9 && (
                  <button
                    type="button"
                    onClick={() => setCategory('photo')}
                    className="text-[11.5px] font-extrabold text-teal-700 cursor-pointer"
                  >
                    전체 보기 ›
                  </button>
                )}
              </div>
              {renderPhotoCards(photoGroups.slice(0, isUserSearching ? 18 : 9))}
            </div>
          )}

          {sortedVideos.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-0.5">
                <h3 className="text-[13.5px] font-extrabold text-slate-900 m-0">
                  🎬 동영상 ({sortedVideos.length})
                </h3>
                {sortedVideos.length > 4 && (
                  <button
                    type="button"
                    onClick={() => setCategory('video')}
                    className="text-[11.5px] font-extrabold text-teal-700 cursor-pointer"
                  >
                    전체 보기 ›
                  </button>
                )}
              </div>
              <div className="flex flex-col gap-2">
                {sortedVideos.slice(0, isUserSearching ? 6 : 4).map(renderVideoRow)}
              </div>
            </div>
          )}

          {isUserSearching && folderBuckets.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="text-[13.5px] font-extrabold text-slate-900 m-0 px-0.5">
                📁 일치하는 폴더 ({folderBuckets.length})
              </h3>
              <div className="grid grid-cols-2 gap-2">
                {folderBuckets.slice(0, 6).map((folder) => (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => setSelectedFolderKey(folder.id)}
                    className="p-2.5 rounded-2xl bg-white border border-slate-200 hover:border-teal-400 flex items-center gap-2 text-left cursor-pointer"
                  >
                    <span className="text-[18px] shrink-0">📁</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-extrabold text-slate-900 truncate m-0">
                        {renderHighlightedDocText(folder.name, activeCleanQuery)}
                      </p>
                      <p className="text-[10.5px] text-slate-500 truncate m-0">
                        {folder.source === 'pc' ? '💻 PC' : '📱 폰'} · {folder.totalCount}개
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {totalAllCount === 0 && folderBuckets.length === 0 && (
            <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-[13px] text-slate-500">
              {activeCleanQuery
                ? `“${activeCleanQuery}”와 일치하는 사진·동영상·문서가 없습니다.`
                : '표시할 파일이 없습니다. 사진 접근 권한을 허용하거나 문서를 불러와 주세요.'}
            </div>
          )}
        </div>
      )}

      {/* 백그라운드 사진·문서 분석 상태 바 */}
      <SilentIndexingStatusBar />

      {actionToast && (
        <div
          role="status"
          className="fixed bottom-5 inset-x-4 z-50 px-4 py-3 rounded-xl bg-slate-900/95 text-white text-[12.5px] font-semibold shadow-lg text-center leading-snug"
        >
          {actionToast}
        </div>
      )}
    </section>
  );
};
